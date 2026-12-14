/**
 * Verificador del prompt 18 — chat interno del equipo.
 *
 *   docker compose exec backend npx ts-node src/scripts/verificar_chat_18.ts
 *
 * SIN `--transpile-only` a propósito: con él, los errores de tipos no
 * aparecen y ya taparon cuatro defectos reales en esta serie.
 *
 * LO QUE ESTE VERIFICADOR TIENE QUE PROBAR, y no solo que las tablas
 * existan:
 *
 *   · LA PRIVACIDAD. Un administrador NO entra al hilo de otros dos. Es
 *     la regla que se adopta de NutriSmart y la que, si se rompe, hace
 *     que nadie use el chat.
 *   · EL SONDEO QUE NO SE REPITE. `desde` con microsegundos no puede
 *     devolver otra vez el último mensaje. Es el defecto que NutriSmart
 *     ya había sufrido —el autor veía su mensaje multiplicarse cada
 *     cinco segundos— y acá se prueba antes de que pase.
 *   · LA MENCIÓN ATRAVIESA EL SILENCIO, que es lo único que lo hace.
 *   · EL CIERRE BLOQUEADO por una receta transcrita sin confirmar, y
 *     desbloqueado al confirmarla.
 *   · EL ENLACE CON LOS PERMISOS DE QUIEN LEE: sin `expediente.ver`, el
 *     contexto llega sin etiqueta y sin enlace.
 */
import { readFileSync } from "fs";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  abrirDirecta,
  cambiarParticipantes,
  canalDeLaClinica,
  conversacionesDe,
  crearGrupo,
  detalleDeConversacion,
  noLeidosDe,
  participacion,
  personasParaChat,
  silenciar,
} from "../chat/conversaciones";
import {
  editar,
  eliminar,
  enviar,
  guardarRapido,
  marcarLeida,
  mensajesDe,
  rapidosDe,
} from "../chat/mensajes";
import { avisarAlMedicoDeLaAtencion } from "../chat/avisos";
import { abrirAtencion, agregarItem, cerrarAtencion } from "../expediente/atencion";
import {
  agregarLinea,
  confirmarLineasTranscritas,
  lineasSinConfirmar,
  verReceta,
} from "../expediente/receta";

const PREFIJO = "probe-chat18";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}
async function debeFallar(descripcion: string, fn: () => Promise<unknown>) {
  total += 1;
  try {
    await fn();
    console.log(`[FALLO] ${descripcion} — NO falló, y tenía que fallar`);
    ok = false;
  } catch (err) {
    console.log(`[OK] ${descripcion} — rechazado`, (err as Error).message.slice(0, 110));
  }
}

async function limpiar() {
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

/** Una persona de la clínica, con sus roles. */
async function crearPersona(
  tenantId: string,
  nombre: string,
  d: { medico?: boolean; admin?: boolean; roles: string[] }
): Promise<string> {
  const p = await pool.query<{ id: string }>(
    `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, es_admin_clinica,
                           colegiatura, estado)
     VALUES ($1,$2,$3,'x',$4,$5,$6,'activo') RETURNING id`,
    [
      tenantId,
      nombre,
      `${PREFIJO}-${nombre.toLowerCase().replace(/[^a-z]/g, "")}@probe.test`,
      d.medico ?? false,
      d.admin ?? false,
      d.medico ? `VET-${nombre.slice(0, 4).toUpperCase()}` : null,
    ]
  );
  for (const rol of d.roles) {
    await pool.query(
      `INSERT INTO persona_roles (persona_id, rol) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
      [p.rows[0].id, rol]
    );
  }
  return p.rows[0].id;
}

/** Los permisos efectivos de un rol, como los resuelve el backend. */
async function permisosDeRol(rol: string): Promise<Set<string>> {
  const r = await pool.query<{ permiso: string }>(
    `SELECT permiso FROM rol_permisos WHERE rol = $1`,
    [rol]
  );
  return new Set(r.rows.map((f) => f.permiso));
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_chat_18");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  const vecina = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-vecina`, `${PREFIJO}-vecina@probe.test`]
    )
  ).rows[0].id;
  for (const t of [tenantId, vecina]) {
    for (const m of ["expediente", "inventario", "ventas", "crm"]) {
      await pool.query(
        `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
         ON CONFLICT DO NOTHING`,
        [t, m]
      );
    }
  }

  try {
    const medico = await crearPersona(tenantId, "Doctora Solis", {
      medico: true,
      roles: ["medico"],
    });
    const recepcion = await crearPersona(tenantId, "Recepcion Ana", { roles: ["recepcion", "caja"] });
    const admin = await crearPersona(tenantId, "Direccion", {
      admin: true,
      roles: ["admin_clinica"],
    });
    const saliente = await crearPersona(tenantId, "Pasante Luis", { roles: ["asistente"] });

    const permisosMedico = await permisosDeRol("medico");
    const permisosRecepcion = await permisosDeRol("recepcion");

    // =================================================================
    console.log("\n=== 1. El canal de la clínica ===");

    const canal = await conAlcanceTenant(tenantId, (db) =>
      canalDeLaClinica(db, tenantId, medico)
    );
    const otraVez = await conAlcanceTenant(tenantId, (db) =>
      canalDeLaClinica(db, tenantId, recepcion)
    );
    assert(canal === otraVez, "hay UN canal por clínica, no uno por quien lo abre");

    const enElCanal = await conAlcanceTenant(tenantId, (db) =>
      detalleDeConversacion(db, tenantId, canal, medico)
    );
    assert(
      enElCanal?.participantes.length === 4,
      "y todo el personal activo está dentro",
      enElCanal?.participantes.length
    );

    // El que se va de la clínica sale del canal y sus mensajes quedan.
    await conAlcanceTenant(tenantId, (db) =>
      enviar(db, tenantId, saliente, { conversacionId: canal, contenido: "Me voy, gracias a todos." })
    );
    await pool.query(`UPDATE personas SET estado = 'inactivo' WHERE id = $1`, [saliente]);
    await conAlcanceTenant(tenantId, (db) => canalDeLaClinica(db, tenantId, medico));
    const trasLaBaja = await conAlcanceTenant(tenantId, (db) =>
      detalleDeConversacion(db, tenantId, canal, medico)
    );
    assert(
      trasLaBaja?.participantes.length === 3,
      "una persona desactivada deja de estar en el canal",
      trasLaBaja?.participantes.length
    );
    const mensajesCanal = await conAlcanceTenant(tenantId, (db) =>
      mensajesDe(db, tenantId, canal, medico, permisosMedico)
    );
    assert(
      mensajesCanal.some((m) => m.autor === "Pasante Luis"),
      "PERO SU MENSAJE QUEDA, con su nombre",
      mensajesCanal.map((m) => m.autor)
    );

    // =================================================================
    console.log("\n=== 2. La conversación directa es idempotente ===");

    const directa = await conAlcanceTenant(tenantId, (db) =>
      abrirDirecta(db, tenantId, recepcion, medico)
    );
    const directaDeNuevo = await conAlcanceTenant(tenantId, (db) =>
      // El OTRO la abre, y tiene que caer en la misma.
      abrirDirecta(db, tenantId, medico, recepcion)
    );
    assert(
      directa === directaDeNuevo,
      "abrirla de los dos lados da UN hilo: la clave es el par ordenado"
    );
    await debeFallar("una conversación con uno mismo", () =>
      conAlcanceTenant(tenantId, (db) => abrirDirecta(db, tenantId, medico, medico))
    );
    await debeFallar("una directa con alguien de otra clínica", () =>
      conAlcanceTenant(tenantId, (db) => abrirDirecta(db, tenantId, medico, admin + ""))
        .then(() => Promise.reject(new Error("no debería llegar acá")))
        .catch(async () => {
          // Con el admin sí se puede: lo que no se puede es con alguien
          // que no es de la clínica. Se prueba con un id inventado.
          return conAlcanceTenant(tenantId, (db) =>
            abrirDirecta(db, tenantId, medico, "00000000-0000-0000-0000-000000000000")
          );
        })
    );

    // =================================================================
    console.log("\n=== 3. La privacidad: el administrador no entra ===");

    await conAlcanceTenant(tenantId, (db) =>
      enviar(db, tenantId, recepcion, {
        conversacionId: directa,
        contenido: "Doctora, llegó la dueña de Toby.",
      })
    );
    const comoAdmin = await conAlcanceTenant(tenantId, (db) =>
      participacion(db, tenantId, directa, admin)
    );
    assert(
      comoAdmin === null,
      "EL ADMINISTRADOR NO ES PARTICIPANTE de la directa de otros dos",
      comoAdmin
    );
    await debeFallar("el administrador leyendo el hilo ajeno", () =>
      conAlcanceTenant(tenantId, (db) =>
        mensajesDe(db, tenantId, directa, admin, new Set(["expediente.ver"]))
      )
    );
    const listaAdmin = await conAlcanceTenant(tenantId, (db) =>
      conversacionesDe(db, tenantId, admin)
    );
    assert(
      !listaAdmin.some((c) => c.id === directa),
      "ni le aparece en su bandeja",
      listaAdmin.map((c) => c.titulo)
    );

    // =================================================================
    console.log("\n=== 4. Los contadores de no leídos ===");

    const paraElMedico = await conAlcanceTenant(tenantId, (db) =>
      noLeidosDe(db, tenantId, medico)
    );
    assert(paraElMedico.total >= 1, "lo que le mandaron le cuenta como no leído", paraElMedico);
    const paraQuienEscribio = await conAlcanceTenant(tenantId, (db) =>
      participacion(db, tenantId, directa, recepcion)
    );
    assert(
      paraQuienEscribio?.noLeidos === 0,
      "y a quien lo escribió NO: ya sabe lo que dijo",
      paraQuienEscribio?.noLeidos
    );

    await conAlcanceTenant(tenantId, (db) => marcarLeida(db, tenantId, directa, medico));
    const trasLeer = await conAlcanceTenant(tenantId, (db) => participacion(db, tenantId, directa, medico));
    assert(trasLeer?.noLeidos === 0, "abrir la conversación ES leerla", trasLeer?.noLeidos);

    // =================================================================
    console.log("\n=== 5. El sondeo no devuelve dos veces el mismo mensaje ===");

    const primero = await conAlcanceTenant(tenantId, (db) =>
      enviar(db, tenantId, medico, { conversacionId: directa, contenido: "Que pase, por favor." })
    );
    const hilo = await conAlcanceTenant(tenantId, (db) =>
      mensajesDe(db, tenantId, directa, recepcion, permisosRecepcion)
    );
    const marca = hilo[hilo.length - 1].creadoEn;
    assert(
      /\.\d{6}Z$/.test(marca),
      "LA MARCA DEL SONDEO VIAJA CON MICROSEGUNDOS (seis decimales)",
      marca
    );
    const sondeo = await conAlcanceTenant(tenantId, (db) =>
      mensajesDe(db, tenantId, directa, recepcion, permisosRecepcion, marca)
    );
    assert(
      sondeo.length === 0,
      "y con esa marca el sondeo no devuelve nada: el mensaje no se repite",
      sondeo.map((m) => m.contenido)
    );
    void primero;

    // =================================================================
    console.log("\n=== 6. Grupos ===");

    const grupo = await conAlcanceTenant(tenantId, (db) =>
      crearGrupo(db, tenantId, medico, {
        nombre: "Cirugía del jueves",
        participantes: [recepcion],
      })
    );
    const detalleGrupo = await conAlcanceTenant(tenantId, (db) =>
      detalleDeConversacion(db, tenantId, grupo, medico)
    );
    assert(
      detalleGrupo?.participantes.length === 2,
      "el grupo queda con quien lo creó y con quien se invitó",
      detalleGrupo?.participantes.length
    );
    const sumados = await conAlcanceTenant(tenantId, (db) =>
      cambiarParticipantes(db, tenantId, medico, { conversacionId: grupo, agregar: [admin] })
    );
    assert(sumados.agregados === 1, "se puede sumar a alguien", sumados);
    await debeFallar("sumar gente a una conversación DIRECTA", () =>
      conAlcanceTenant(tenantId, (db) =>
        cambiarParticipantes(db, tenantId, medico, { conversacionId: directa, agregar: [admin] })
      )
    );
    await debeFallar("sumar gente al canal de la clínica a mano", () =>
      conAlcanceTenant(tenantId, (db) =>
        cambiarParticipantes(db, tenantId, medico, { conversacionId: canal, agregar: [admin] })
      )
    );

    // =================================================================
    console.log("\n=== 7. La mención atraviesa el silencio ===");

    await conAlcanceTenant(tenantId, (db) => silenciar(db, tenantId, recepcion, grupo, true));
    await conAlcanceTenant(tenantId, (db) =>
      enviar(db, tenantId, medico, {
        conversacionId: grupo,
        contenido: "Preparen el quirófano para las 3.",
      })
    );
    const silenciado = await conAlcanceTenant(tenantId, (db) => noLeidosDe(db, tenantId, recepcion));
    const soloDirecta = silenciado.total;

    await conAlcanceTenant(tenantId, (db) =>
      enviar(db, tenantId, medico, {
        conversacionId: grupo,
        contenido: "@Ana, confirme el ayuno con la dueña.",
        menciones: [recepcion],
      })
    );
    const conMencion = await conAlcanceTenant(tenantId, (db) => noLeidosDe(db, tenantId, recepcion));
    assert(
      conMencion.menciones === 1 && conMencion.total > soloDirecta,
      "UNA MENCIÓN SÍ CUENTA aunque la conversación esté silenciada",
      { silenciado: soloDirecta, conMencion }
    );
    await conAlcanceTenant(tenantId, (db) => marcarLeida(db, tenantId, grupo, recepcion));
    const trasLeerMencion = await conAlcanceTenant(tenantId, (db) =>
      noLeidosDe(db, tenantId, recepcion)
    );
    assert(
      trasLeerMencion.menciones === 0,
      "y al abrirla, la mención deja de pedir atención",
      trasLeerMencion
    );

    // =================================================================
    console.log("\n=== 8. Editar y eliminar ===");

    const mio = await conAlcanceTenant(tenantId, (db) =>
      enviar(db, tenantId, medico, { conversacionId: grupo, contenido: "Traigan el ecografo." })
    );
    await conAlcanceTenant(tenantId, (db) =>
      editar(db, tenantId, medico, mio.id, "Traigan el ecógrafo.")
    );
    const editado = await conAlcanceTenant(tenantId, (db) =>
      mensajesDe(db, tenantId, grupo, medico, permisosMedico)
    );
    const esaLinea = editado.find((m) => m.id === mio.id);
    assert(
      esaLinea?.contenido === "Traigan el ecógrafo." && esaLinea?.editado === true,
      "el propio mensaje se corrige y queda marcado «editado»",
      { contenido: esaLinea?.contenido, editado: esaLinea?.editado }
    );
    await debeFallar("editar el mensaje de otra persona", () =>
      conAlcanceTenant(tenantId, (db) => editar(db, tenantId, recepcion, mio.id, "otra cosa"))
    );

    // La ventana de cinco minutos, moviendo la fecha del mensaje.
    await pool.query(`UPDATE chat_mensajes SET creado_en = now() - interval '10 minutes' WHERE id = $1`, [
      mio.id,
    ]);
    await debeFallar("editar un mensaje de hace diez minutos", () =>
      conAlcanceTenant(tenantId, (db) => editar(db, tenantId, medico, mio.id, "tarde"))
    );

    await conAlcanceTenant(tenantId, (db) => eliminar(db, tenantId, medico, mio.id));
    const trasEliminar = await conAlcanceTenant(tenantId, (db) =>
      mensajesDe(db, tenantId, grupo, medico, permisosMedico)
    );
    const borrado = trasEliminar.find((m) => m.id === mio.id);
    assert(
      borrado?.eliminado === true && borrado?.contenido === "",
      "eliminar es lógico: la burbuja queda y el texto no se devuelve",
      borrado
    );

    // =================================================================
    console.log("\n=== 9. El contexto ligado, con los permisos de quien lee ===");

    const propietario = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono) VALUES ($1,'Dueña de Toby','70001111')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const paciente = (
      await pool.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente,
                                fecha_nacimiento)
         VALUES ($1,$2,'Toby','Canino',91001,'2021-05-05') RETURNING id`,
        [tenantId, propietario]
      )
    ).rows[0].id;

    const conContexto = await conAlcanceTenant(tenantId, (db) =>
      enviar(db, tenantId, recepcion, {
        conversacionId: directa,
        contenido: "Sobre este paciente.",
        contextoTipo: "paciente",
        contextoId: paciente,
      })
    );
    const conPermiso = (
      await conAlcanceTenant(tenantId, (db) =>
        mensajesDe(db, tenantId, directa, medico, permisosMedico)
      )
    ).find((m) => m.id === conContexto.id);
    assert(
      conPermiso?.contexto?.etiqueta === "Toby",
      "quien puede ver el expediente ve el nombre del paciente y su enlace",
      conPermiso?.contexto
    );
    const sinPermiso = (
      await conAlcanceTenant(tenantId, (db) =>
        mensajesDe(db, tenantId, directa, medico, new Set<string>())
      )
    ).find((m) => m.id === conContexto.id);
    assert(
      sinPermiso?.contexto !== null &&
        sinPermiso?.contexto?.etiqueta === null &&
        sinPermiso?.contexto?.enlace === null,
      "QUIEN NO PUEDE VERLO recibe el mensaje y «sin acceso» en vez del enlace",
      sinPermiso?.contexto
    );

    // =================================================================
    console.log("\n=== 10. «Avisar al médico» desde la caja ===");

    const cita = await pool.query<{ id: string }>(
      `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                          duracion_minutos, motivo_consulta, estado)
       VALUES ($1,$2,$3,CURRENT_DATE,'09:00','09:30',30,'Control','en_consulta') RETURNING id`,
      [tenantId, paciente, medico]
    );
    const atencion = await conAlcanceTenant(tenantId, (db) =>
      abrirAtencion(db, tenantId, {
        citaId: cita.rows[0].id,
        medicoId: medico,
        tipoConsulta: "consulta_general",
      })
    );
    await pool.query(`UPDATE atenciones SET peso = 18 WHERE id = $1`, [atencion.id]);

    const aviso = await conAlcanceTenant(tenantId, (db) =>
      avisarAlMedicoDeLaAtencion(db, tenantId, recepcion, atencion.id)
    );
    assert(
      aviso.conversacionId === directa,
      "el aviso entra por la MISMA conversación directa, no por un canal nuevo",
      { aviso: aviso.conversacionId, directa }
    );
    const conAviso = (
      await conAlcanceTenant(tenantId, (db) =>
        mensajesDe(db, tenantId, directa, medico, permisosMedico)
      )
    ).find((m) => m.id === aviso.mensajeId);
    assert(
      conAviso?.contexto?.tipo === "atencion" &&
        (conAviso?.contexto?.etiqueta ?? "").includes("Toby"),
      "y llega con el enlace a la atención, para no tener que buscarla",
      conAviso?.contexto
    );
    await debeFallar("avisarse a uno mismo", () =>
      conAlcanceTenant(tenantId, (db) =>
        avisarAlMedicoDeLaAtencion(db, tenantId, medico, atencion.id)
      )
    );

    // =================================================================
    console.log("\n=== 11. «Cárgale esto»: ítems y receta transcrita ===");

    const servicio = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_servicios (tenant_id, codigo, nombre, linea_negocio, precio, duracion_min,
                                    codigo_cabys)
         VALUES ($1,'CONS','Consulta general','consulta',25000,30,'8512200000000') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;

    const item = await conAlcanceTenant(tenantId, (db) =>
      agregarItem(
        db,
        tenantId,
        atencion.id,
        { tipo: "servicio", servicioId: servicio, cantidad: 1 },
        recepcion
      )
    );
    assert(
      item.total === 25000,
      "la recepción carga lo que se cobra (con el permiso encendido)",
      item
    );
    const quienLoCargo = await pool.query<{ creado_por: string | null }>(
      `SELECT creado_por FROM exp_atencion_items WHERE id = $1`,
      [item.id]
    );
    assert(
      quienLoCargo.rows[0]?.creado_por === recepcion,
      "y el ítem queda con quién lo cargó",
      quienLoCargo.rows[0]
    );

    // LA RECETA: la recepción transcribe lo que el médico dictó.
    await conAlcanceTenant(tenantId, (db) =>
      agregarLinea(
        db,
        tenantId,
        atencion.id,
        {
          textoLibre: "Amoxicilina 250 mg",
          dosisCantidad: 1,
          dosisUnidad: "tableta",
          dosisPorKg: false,
          frecuenciaCodigo: "cada_12h",
          duracionCantidad: 7,
          duracionUnidad: "dias",
          viaCodigo: "oral",
        },
        recepcion,
        // Esto es lo que la ruta decide a partir del permiso.
        true
      )
    );
    const pendientes = await conAlcanceTenant(tenantId, (db) =>
      lineasSinConfirmar(db, atencion.id)
    );
    assert(
      pendientes.length === 1 && pendientes[0].transcritaPorNombre === "Recepcion Ana",
      "la línea queda «transcrita por Recepcion Ana, pendiente de confirmación»",
      pendientes
    );
    const receta = await conAlcanceTenant(tenantId, (db) =>
      verReceta(db, tenantId, atencion.id)
    );
    assert(
      receta.lineas[0]?.transcritaPor === recepcion && receta.lineas[0]?.confirmadaEn === null,
      "y la pantalla de receta lo puede mostrar línea por línea",
      { transcrita: receta.lineas[0]?.transcritaPorNombre, confirmada: receta.lineas[0]?.confirmadaEn }
    );

    await debeFallar("CERRAR LA ATENCIÓN con una receta transcrita sin confirmar", () =>
      conAlcanceTenant(tenantId, (db) =>
        cerrarAtencion(db, tenantId, atencion.id, { personaId: medico })
      )
    );
    await debeFallar("otro médico confirmando la receta de un colega", () =>
      conAlcanceTenant(tenantId, (db) =>
        confirmarLineasTranscritas(db, tenantId, atencion.id, admin)
      )
    );

    const confirmadas = await conAlcanceTenant(tenantId, (db) =>
      confirmarLineasTranscritas(db, tenantId, atencion.id, medico)
    );
    assert(confirmadas.confirmadas === 1, "el médico de la atención confirma con un clic", confirmadas);
    const yaNoHay = await conAlcanceTenant(tenantId, (db) => lineasSinConfirmar(db, atencion.id));
    assert(yaNoHay.length === 0, "y ya no queda nada pendiente", yaNoHay.length);

    // El cierre pide evaluación o nota médica (regla del 07c). Se
    // escribe acá para que lo que se mida sea LA RECETA y no esa regla.
    await pool.query(`UPDATE atenciones SET evaluacion = 'Cuadro leve, mejora esperada.' WHERE id = $1`, [
      atencion.id,
    ]);
    const cierre = await conAlcanceTenant(tenantId, (db) =>
      cerrarAtencion(db, tenantId, atencion.id, { personaId: medico })
    );
    assert(cierre.cuentaId !== null, "ahora la atención cierra", {
      cuenta: cierre.cuentaNumero,
      cargos: cierre.cargosEnLaCuenta,
    });

    // =================================================================
    console.log("\n=== 12. Los mensajes rápidos ===");

    const rapidos = await conAlcanceTenant(tenantId, (db) => rapidosDe(db, tenantId));
    assert(
      rapidos.length === 5 && rapidos.every((r) => r.deLaPlataforma),
      "los cinco de la semilla están y son de Vetline",
      rapidos.length
    );
    await conAlcanceTenant(tenantId, (db) =>
      guardarRapido(db, tenantId, { texto: "Falta el consentimiento firmado" })
    );
    const conPropio = await conAlcanceTenant(tenantId, (db) => rapidosDe(db, tenantId));
    assert(
      conPropio.length === 6 && conPropio.some((r) => !r.deLaPlataforma),
      "y la clínica puede agregar los suyos",
      conPropio.length
    );
    await debeFallar("editar un mensaje rápido de la plataforma", () =>
      conAlcanceTenant(tenantId, (db) =>
        guardarRapido(db, tenantId, { id: rapidos[0].id, texto: "otro texto" })
      )
    );

    // =================================================================
    console.log("\n=== 13. Con quién se puede hablar ===");

    const conQuien = await conAlcanceTenant(tenantId, (db) =>
      personasParaChat(db, tenantId, medico)
    );
    assert(
      conQuien.length === 2 && !conQuien.some((p) => p.id === medico),
      "el personal activo menos uno mismo (el inactivo no aparece)",
      conQuien.map((p) => p.nombre)
    );

    // =================================================================
    console.log("\n=== 14. Aislamiento entre clínicas ===");

    const medicoVecina = await crearPersona(vecina, "Vecino", { medico: true, roles: ["medico"] });
    const canalVecina = await conAlcanceTenant(vecina, (db) =>
      canalDeLaClinica(db, vecina, medicoVecina)
    );
    assert(canalVecina !== canal, "cada clínica tiene su canal");
    const bandejaVecina = await conAlcanceTenant(vecina, (db) =>
      conversacionesDe(db, vecina, medicoVecina)
    );
    assert(
      bandejaVecina.length === 1,
      "la vecina ve SOLO su canal, ninguna conversación de la otra clínica",
      bandejaVecina.map((c) => c.titulo)
    );
    const cruzado = await conAlcanceTenant(vecina, (db) =>
      participacion(db, vecina, directa, medicoVecina)
    );
    assert(cruzado === null, "y no es participante de un hilo de la otra clínica");
  } finally {
    await limpiar();
    await pool.end();
  }

  // -------------------------------------------------------------------
  // EL BOTON DICE LO QUE HACE (cola del 14/12, punto 3)
  // -------------------------------------------------------------------
  //
  // Se llamaba «Enviar mensaje sobre esto» y abre el CHAT INTERNO DEL
  // EQUIPO: el nombre hacia creer que le escribe al dueno, que es justo
  // lo que no hace. Ahora dice «Avisar al equipo», con el icono del chat.
  //
  // El boton para escribirle al dueno sera OTRO --«Escribir al dueno», con
  // el icono de WhatsApp-- y no es este cambio.
  const fichaPaciente = readFileSync(
    "/app/frontend-src/pages/pacientes/FichaPaciente.tsx",
    "utf8"
  );
  assert(
    fichaPaciente.includes("Avisar al equipo"),
    "la ficha del paciente dice «Avisar al equipo»"
  );
  assert(
    !/>\s*Enviar mensaje sobre esto\s*</.test(fichaPaciente),
    "y ya no dice «Enviar mensaje sobre esto», que prometia escribirle al dueno"
  );
  assert(
    /Avisar al equipo/.test(fichaPaciente) &&
      /nombre="chat"/.test(fichaPaciente.slice(0, fichaPaciente.indexOf("Avisar al equipo"))),
    "y lleva el icono del chat, para que se vea de que se trata antes de apretarlo"
  );

  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones.`);
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
