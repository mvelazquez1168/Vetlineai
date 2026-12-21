// Verificador: VACUNAS Y DESPARASITACIONES POR ASIGNAR, Y LAS COLAS
// RESOLUBLES EN PANTALLA — secciones 1 a 4 del prompt de las colas.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_aplicaciones_por_asignar.ts
//
// SIN --transpile-only. Entra al conjunto que corre ANTES DE CADA
// DESPLIEGUE.
//
// ---------------------------------------------------------------------
// LOS DEFECTOS QUE CUBRE
// ---------------------------------------------------------------------
//
//   1. La cola más grande de la migración mostraba
//      `JSON.stringify(candidatos)` y **ningún control para asignar**.
//   2. Las aplicaciones de un cliente SIN NINGUNA MASCOTA no estaban en
//      ninguna cola. Y no es que se hubieran perdido: **nunca llegaron a
//      `mig_pendientes`**, porque la etapa 2 solo encola lo ambiguo. Eso
//      se midió contra producción y es lo que obligó a leerlas de las
//      ventas. La sección 9 de este verificador es la que lo prueba.
//   3. «Ya está resuelto» se leía como un estado: Miguel entendió que
//      las vacunas estaban resueltas. Ahora pide confirmación y guarda
//      el motivo.
//
// LAS ASERCIONES QUE MÁS IMPORTAN:
//
//   · asignar una aplicación **no manda ningún aviso** — la cola de
//     notificaciones queda igual que antes;
//   · una aplicación **no se puede asignar a la mascota de otro
//     cliente** (guarda vista fallar);
//   · el cliente sin mascotas, al crearle una, **recibe sus vacunas** y
//     desaparece de la lista;
//   · crear una segunda mascota a un cliente que YA tenía **no le copia
//     las vacunas de la primera** (guarda vista fallar);
//   · ningún candidato de ninguna cola llega a la pantalla como un id.
import { readFileSync } from "fs";
import { join } from "path";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  AsignacionInvalida,
  MESES_POR_OMISION,
  aplicacionesPorAsignar,
  asignarAplicacion,
  clientesConAplicacionesYSinMascota,
  crearMascotaYAsignar,
  cuantasAplicacionesPorAsignar,
  descartarAplicacion,
  marcarResueltoAMano,
} from "../migracion/aplicacionesPorAsignar";
import { resolverDocumentosDeLaCola } from "../migracion/documentoDeLaCola";
import { pendientesDeCola } from "../migracion/estado";

const PREFIJO = "probe-aplic";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

/** La fecha de hace N meses, en formato de la base. */
function haceMeses(n: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() - n);
  return d.toISOString().slice(0, 10);
}

/**
 * El archivo sin sus comentarios.
 *
 * Hace falta porque los comentarios de las dos pantallas CITAN el
 * defecto —«acá había `JSON.stringify(f.candidatos)`»— y esa cita es
 * justamente lo que explica por qué el código es como es. Buscar la
 * cadena en el archivo entero daría un falso positivo sobre el texto que
 * documenta el arreglo.
 */
function sinComentarios(fuente: string): string {
  return fuente.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_aplicaciones_por_asignar");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const modulo of ["expediente", "crm", "ventas"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, modulo]
    );
  }
  const persona = (
    await pool.query<{ id: string }>(
      // `es_medico` en false explícito: su valor por omisión es true y el
      // CHECK «colegiatura_medico_obligatoria» rechaza un médico sin
      // colegiatura. Esta persona es de recepción, que es quien resuelve
      // la cola.
      `INSERT INTO personas (tenant_id, nombre, email, es_medico, es_admin_clinica, password_hash)
       VALUES ($1,'Recepción Probe',$2,false,true,'sin-login-de-prueba') RETURNING id`,
      [tenantId, `${PREFIJO}-recep@probe.test`]
    )
  ).rows[0].id;

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      // =============================================================
      console.log("\n1. El escenario: la venta dice la vacuna, no la mascota");
      // =============================================================
      // El catálogo que la clínica ya validó en la etapa 2. Es de donde
      // sale el tipo, y por eso no hay que leer ninguna prosa.
      await db.query(
        `INSERT INTO mig_items_aplicacion
           (tenant_id, item_normalizado, item_origen, veces, tipo, subtipo, aplicaciones)
         VALUES ($1,'vacuna anual','VACUNA ANUAL',3,'vacunacion',NULL,1),
                ($1,'desparasitante interno','DESPARASITANTE INTERNO',2,'desparasitacion','interna',1),
                ($1,'hemograma','HEMOGRAMA',5,'estudio',NULL,1)`,
        [tenantId]
      );

      const ana = (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono) VALUES ($1,'Ana Jiménez','8888-1111')
           RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      const beto = (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono) VALUES ($1,'Beto Mora','8888-2222')
           RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      // El cliente de la sección 2: tiene vacunas y NINGUNA mascota.
      const carla = (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono) VALUES ($1,'Carla Soto','8888-3333')
           RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;

      const max = (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, edad_anios, numero_expediente)
           VALUES ($1,$2,'Max','canino',4,'7001') RETURNING id`,
          [tenantId, ana]
        )
      ).rows[0].id;
      const luna = (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, edad_anios, numero_expediente)
           VALUES ($1,$2,'Luna','felino',2,'7002') RETURNING id`,
          [tenantId, ana]
        )
      ).rows[0].id;
      const tobyDeBeto = (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
           VALUES ($1,$2,'Toby','canino','7003') RETURNING id`,
          [tenantId, beto]
        )
      ).rows[0].id;

      let numero = 0;
      const venta = async (
        propietarioId: string,
        producto: string,
        fecha: string,
        documento: string
      ) => {
        numero += 1;
        const cuenta = (
          await db.query<{ id: string }>(
            `INSERT INTO vta_cuentas
               (tenant_id, propietario_id, estado, abierta_en, cerrada_en, numero,
                origen_sistema, origen_id)
             VALUES ($1,$2,'cobrada',$3::date,$3::date,$4,'digital_vet',$5) RETURNING id`,
            [tenantId, propietarioId, fecha, numero, documento]
          )
        ).rows[0].id;
        await db.query(
          `INSERT INTO vta_cargos
             (tenant_id, cuenta_id, origen, descripcion, cantidad, precio_unitario,
              linea_negocio, creado_por, creado_en)
           VALUES ($1,$2,'manual',$3,1,15000,'farmacia',$4,$5::date)`,
          [tenantId, cuenta, producto, persona, fecha]
        );
        return cuenta;
      };

      const encolar = async (
        documento: string,
        detalle: string,
        candidatos: unknown[],
        cola = "aplicacion_por_asignar"
      ) =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO mig_pendientes
               (tenant_id, cola, entidad, origen_id, detalle, candidatos, estado)
             VALUES ($1,$5,'paciente',$2,$3,$4::jsonb,'pendiente')
             RETURNING id`,
            [tenantId, documento, detalle, JSON.stringify(candidatos), cola]
          )
        ).rows[0].id;

      const candidatasDeAna = [
        { nombre: "Max", especie: "canino", pacienteId: max },
        { nombre: "Luna", especie: "felino", pacienteId: luna },
      ];

      const fechaReciente = haceMeses(3);
      const fechaAntigua = haceMeses(30);

      await venta(ana, "VACUNA ANUAL", fechaReciente, "D-100");
      const pReciente = await encolar(
        "D-100",
        "«VACUNA ANUAL» de la venta D-100: el cliente tiene 2 mascotas.",
        candidatasDeAna
      );
      await venta(ana, "DESPARASITANTE INTERNO", fechaReciente, "D-101");
      const pSegunda = await encolar(
        "D-101",
        "«DESPARASITANTE INTERNO» de la venta D-101: el cliente tiene 2 mascotas.",
        candidatasDeAna
      );
      await venta(ana, "VACUNA ANUAL", fechaAntigua, "D-102");
      const pAntigua = await encolar(
        "D-102",
        "«VACUNA ANUAL» de la venta D-102: el cliente tiene 2 mascotas.",
        candidatasDeAna
      );
      // Un ESTUDIO, que desde el punto 16 va a SU PROPIA COLA. Se
      // siembra igual para comprobar lo que esta cola tiene que hacer con
      // él: nada. Antes compartían cola y este módulo lo distinguía
      // leyendo el texto del detalle.
      await venta(ana, "HEMOGRAMA", fechaReciente, "D-103");
      const pEstudio = await encolar(
        "D-103",
        "Estudio «HEMOGRAMA» del 2026-09-01: la muestra no dice de cuál mascota es.",
        candidatasDeAna,
        "estudio_por_asignar"
      );
      // Las ventas de Carla, que NO se encolan: es exactamente lo que
      // pasa en producción con un cliente sin mascotas.
      await venta(carla, "VACUNA ANUAL", fechaReciente, "D-200");
      await venta(carla, "DESPARASITANTE INTERNO", haceMeses(6), "D-201");

      // LA COLA SE ATA A SU VENTA, igual que al final de la carga de
      // verdad (D-023). Antes el cruce era por el texto del documento y
      // por eso esto no hacía falta; el 13/12 ese texto cambió de forma
      // y la pantalla quedó mostrando 0 con el contador en 2 456.
      await resolverDocumentosDeLaCola(db, tenantId);

      // =============================================================
      console.log("\n2. La cola, en lenguaje de pantalla");
      // =============================================================
      const cola = await aplicacionesPorAsignar(db, tenantId);
      assert(cola.filas.length === 2, "con el filtro de 18 meses se ven 2 aplicaciones", {
        filas: cola.filas.length,
      });
      assert(
        cola.recientes === 2 && cola.antiguas === 1,
        "el contador dice 2 recientes y 1 más antigua",
        { recientes: cola.recientes, antiguas: cola.antiguas }
      );
      assert(cola.mesesDelFiltro === MESES_POR_OMISION, "el filtro por omisión es de 18 meses");
      assert(
        !cola.filas.some((f) => f.pendienteId === pEstudio),
        "el estudio NO aparece en la cola de las aplicaciones: lo separa la columna «cola», " +
          "no el texto del detalle"
      );

      const vacuna = cola.filas.find((f) => f.pendienteId === pReciente)!;
      assert(!!vacuna, "la vacuna reciente está en la lista");
      assert(vacuna.tipo === "vacunacion", "el tipo sale del catálogo validado, no de la prosa", {
        tipo: vacuna.tipo,
      });
      assert(vacuna.producto === "VACUNA ANUAL", "el producto sale del cargo de la venta", {
        producto: vacuna.producto,
      });
      assert(vacuna.fecha === fechaReciente, "la fecha sale de la venta", { fecha: vacuna.fecha });
      assert(vacuna.cliente === "Ana Jiménez", "el cliente sale de la venta");
      assert(vacuna.candidatas.length === 2, "las dos mascotas del cliente son candidatas");
      assert(
        vacuna.candidatas.every((c) => c.especie !== null && c.edadAnios !== null),
        "cada candidata trae especie y edad, para poder elegir sin abrir la ficha",
        vacuna.candidatas
      );
      const desp = cola.filas.find((f) => f.pendienteId === pSegunda)!;
      assert(desp.tipo === "desparasitacion" && desp.subtipo === "interna", "el subtipo también");

      const todas = await aplicacionesPorAsignar(db, tenantId, { mesesDeAntiguedad: null });
      assert(todas.filas.length === 3, "«Todas» muestra también la de hace 30 meses", {
        filas: todas.filas.length,
      });
      assert(
        todas.filas[0].fecha >= todas.filas[todas.filas.length - 1].fecha,
        "el orden es de la más reciente a la más antigua"
      );

      // =============================================================
      console.log("\n3. Asignar: el expediente, el vencimiento y NINGÚN aviso");
      // =============================================================
      const avisosAntes = (
        await db.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM notificaciones WHERE tenant_id = $1`,
          [tenantId]
        )
      ).rows[0].n;

      const r = await asignarAplicacion(db, tenantId, {
        pendienteId: pReciente,
        pacienteId: max,
        personaId: persona,
      });
      assert(r.pacienteNombre === "Max", "la asignación dice a quién fue");
      assert(
        r.proximaRecomendada > fechaReciente,
        "queda con su próximo vencimiento calculado",
        r.proximaRecomendada
      );

      const escrita = await db.query<{
        tipo: string;
        vacuna: string | null;
        fecha_aplicacion: string;
        fecha_proxima_recomendada: string;
        origen_sistema: string;
        registrado_por: string | null;
      }>(
        `SELECT tipo, vacuna, fecha_aplicacion::text, fecha_proxima_recomendada::text,
                origen_sistema, registrado_por
           FROM cuidados_preventivos WHERE tenant_id = $1 AND paciente_id = $2`,
        [tenantId, max]
      );
      assert(escrita.rows.length === 1, "la aplicación quedó en el expediente de Max");
      assert(escrita.rows[0].vacuna === "VACUNA ANUAL", "con el producto de la venta");
      assert(
        escrita.rows[0].fecha_aplicacion === fechaReciente,
        "con la fecha del hecho, no la de hoy",
        escrita.rows[0].fecha_aplicacion
      );
      assert(escrita.rows[0].registrado_por === persona, "y con quién la asignó");

      const vigente = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM preventivos_vigentes
          WHERE tenant_id = $1 AND paciente_id = $2`,
        [tenantId, max]
      );
      assert(
        vigente.rows[0].n !== "0",
        "y la vista «preventivos_vigentes» ya la muestra, sin correr ningún job"
      );

      const evento = await db.query<{ tipo: string; ocurrido_en: string }>(
        `SELECT tipo, ocurrido_en::date::text AS ocurrido_en FROM crm_interacciones
          WHERE tenant_id = $1 AND paciente_id = $2 AND tipo = 'vacuna_aplicada'`,
        [tenantId, max]
      );
      assert(evento.rows.length === 1, "dejó su evento en la línea de tiempo");
      assert(
        evento.rows[0].ocurrido_en === fechaReciente,
        "con la fecha en que pasó, no la de hoy",
        evento.rows[0].ocurrido_en
      );

      const avisosDespues = (
        await db.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM notificaciones WHERE tenant_id = $1`,
          [tenantId]
        )
      ).rows[0].n;
      assert(
        avisosAntes === avisosDespues,
        "NO SE ENCOLÓ NINGÚN AVISO: asignar una vacuna de 2024 no le escribe al cliente",
        { antes: avisosAntes, despues: avisosDespues }
      );

      const filaResuelta = await db.query<{ estado: string; motivo_resolucion: string | null }>(
        `SELECT estado, motivo_resolucion FROM mig_pendientes WHERE id = $1`,
        [pReciente]
      );
      assert(filaResuelta.rows[0].estado === "resuelto", "la fila salió de la cola");
      assert(
        (filaResuelta.rows[0].motivo_resolucion ?? "").includes("Max"),
        "y dice a quién se le asignó",
        filaResuelta.rows[0].motivo_resolucion
      );

      // =============================================================
      console.log("\n4. La guarda: no se le puede asignar a la mascota de otro cliente");
      // =============================================================
      let saltoLaGuarda = false;
      try {
        await asignarAplicacion(db, tenantId, {
          pendienteId: pSegunda,
          pacienteId: tobyDeBeto,
          personaId: persona,
        });
      } catch (e) {
        saltoLaGuarda = e instanceof AsignacionInvalida;
      }
      assert(saltoLaGuarda, "GUARDA VISTA FALLAR: Toby es de Beto, la vacuna es de una venta de Ana");
      const nadaEnToby = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM cuidados_preventivos
          WHERE tenant_id = $1 AND paciente_id = $2`,
        [tenantId, tobyDeBeto]
      );
      assert(nadaEnToby.rows[0].n === "0", "y no escribió nada en el expediente de Toby");

      let dosVeces = false;
      try {
        await asignarAplicacion(db, tenantId, {
          pendienteId: pReciente,
          pacienteId: luna,
          personaId: persona,
        });
      } catch (e) {
        dosVeces = e instanceof AsignacionInvalida;
      }
      assert(dosVeces, "GUARDA VISTA FALLAR: una fila ya resuelta no se puede volver a asignar");

      // =============================================================
      console.log("\n5. «No aplica», con motivo y sin borrar nada");
      // =============================================================
      let sinMotivo = false;
      try {
        await descartarAplicacion(db, tenantId, {
          pendienteId: pSegunda,
          motivo: "no_existe" as never,
          nota: null,
          personaId: persona,
        });
      } catch (e) {
        sinMotivo = e instanceof AsignacionInvalida;
      }
      assert(sinMotivo, "GUARDA VISTA FALLAR: el motivo tiene que ser uno de la lista");

      await descartarAplicacion(db, tenantId, {
        pendienteId: pSegunda,
        motivo: "duplicada",
        nota: null,
        personaId: persona,
      });
      const descartada = await db.query<{ estado: string; motivo_resolucion: string | null }>(
        `SELECT estado, motivo_resolucion FROM mig_pendientes WHERE id = $1`,
        [pSegunda]
      );
      assert(descartada.rows[0].estado === "descartado", "queda en «no aplica»");
      assert(
        !!descartada.rows[0].motivo_resolucion,
        "con su motivo escrito",
        descartada.rows[0].motivo_resolucion
      );
      const ventaSigue = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM vta_cargos
          WHERE tenant_id = $1 AND descripcion = 'DESPARASITANTE INTERNO' AND anulado_en IS NULL`,
        [tenantId]
      );
      assert(
        ventaSigue.rows[0].n !== "0",
        "y la venta sigue registrada: descartar la fila no borra el dato"
      );

      // =============================================================
      console.log("\n6. Cuántas le quedan al cliente (sección 4)");
      // =============================================================
      const quedan = await cuantasAplicacionesPorAsignar(db, tenantId, ana);
      assert(
        quedan === 1,
        "le queda 1 —la de hace 30 meses—: el estudio no se cuenta como vacuna",
        { quedan }
      );
      assert(
        (await cuantasAplicacionesPorAsignar(db, tenantId, beto)) === 0,
        "y a Beto, ninguna"
      );

      // =============================================================
      console.log("\n7. «Marcar como resuelto» a mano, con su motivo (sección 3)");
      // =============================================================
      await marcarResueltoAMano(db, tenantId, {
        pendienteId: pEstudio,
        estado: "resuelto",
        nota: "La muestra era de Max, se cargó a mano en su expediente.",
        personaId: persona,
      });
      const marcada = await db.query<{
        estado: string;
        motivo_resolucion: string | null;
        resuelto_por: string | null;
        resuelto_en: string | null;
      }>(
        `SELECT estado, motivo_resolucion, resuelto_por, resuelto_en::text FROM mig_pendientes
          WHERE id = $1`,
        [pEstudio]
      );
      assert(marcada.rows[0].estado === "resuelto", "la fila queda resuelta");
      assert(
        marcada.rows[0].motivo_resolucion?.startsWith("La muestra") === true,
        "con el motivo que escribió la persona",
        marcada.rows[0].motivo_resolucion
      );
      assert(
        marcada.rows[0].resuelto_por === persona && !!marcada.rows[0].resuelto_en,
        "y con quién y cuándo: eso es lo que la pantalla muestra"
      );

      let yaEstaba = false;
      try {
        await marcarResueltoAMano(db, tenantId, {
          pendienteId: pEstudio,
          estado: "resuelto",
          nota: null,
          personaId: persona,
        });
      } catch (e) {
        yaEstaba = e instanceof AsignacionInvalida;
      }
      assert(yaEstaba, "GUARDA VISTA FALLAR: una fila ya resuelta no se vuelve a marcar");

      // =============================================================
      console.log("\n8. Ningún JSON crudo, y las últimas consultas (secciones 3 y 4)");
      // =============================================================
      // Una fila de «posible duplicado», que es la OTRA cola con
      // candidatos y la que no trae ningún nombre: solo ids.
      const duplicado = (
        await db.query<{ id: string }>(
          `INSERT INTO mig_pendientes
             (tenant_id, cola, entidad, destino_id, origen_id, detalle, candidatos, estado)
           VALUES ($1,'posible_duplicado','cliente',$2,'452',
                   'La identificación «701130716» ya la tenía otra ficha.',
                   $3::jsonb,'pendiente') RETURNING id`,
          [tenantId, beto, JSON.stringify([{ origenId: "452", vetlineId: ana }])]
        )
      ).rows[0].id;

      const filasDup = await pendientesDeCola(db, tenantId, "posible_duplicado", true);
      const fdup = filasDup.find((f) => f.id === duplicado)!;
      assert(fdup.candidatosLegibles.length === 1, "el candidato llega a la pantalla");
      assert(
        fdup.candidatosLegibles[0].texto === "Ana Jiménez",
        "CON EL NOMBRE DE LA FICHA, no con el id",
        fdup.candidatosLegibles[0]
      );
      assert(
        fdup.candidatosLegibles[0].id === ana && fdup.candidatosLegibles[0].origen === "452",
        "y con el id solo para enlazar, más el número del sistema anterior"
      );
      assert(
        !/[0-9a-f]{8}-[0-9a-f]{4}/.test(fdup.candidatosLegibles.map((c) => c.texto).join(" ")),
        "ningún texto de candidato contiene un uuid"
      );

      // Las últimas consultas de la mascota, para reconocerla.
      const pacienteCola = (
        await db.query<{ id: string }>(
          `INSERT INTO mig_pendientes
             (tenant_id, cola, entidad, destino_id, detalle, candidatos, estado)
           VALUES ($1,'paciente_sin_dueno','paciente',$2,
                   '«Max» no trae nombre de dueño en Digital Vet.','[]'::jsonb,'pendiente')
           RETURNING id`,
          [tenantId, max]
        )
      ).rows[0].id;
      await db.query(
        `INSERT INTO atenciones (tenant_id, paciente_id, estado, motivo_consulta, origen_sistema, creado_en)
         VALUES ($1,$2,'cerrada','Vómitos','digital_vet',$3::date)`,
        [tenantId, max, fechaReciente]
      );
      const filasPac = await pendientesDeCola(db, tenantId, "paciente_sin_dueno", true);
      const fpac = filasPac.find((f) => f.id === pacienteCola)!;
      assert(
        fpac.ultimasConsultas.length === 1 && fpac.ultimasConsultas[0].includes("Vómitos"),
        "la fila trae las últimas consultas, con fecha y motivo",
        fpac.ultimasConsultas
      );

      // =============================================================
      console.log("\n9. El cliente con vacunas y SIN NINGUNA MASCOTA (sección 2)");
      // =============================================================
      // ESTO ES LO QUE EL RELEVAMIENTO ENCONTRÓ: las ventas de Carla no
      // están en `mig_pendientes`. Se comprueba, porque si estuvieran,
      // el barrido de abajo sería código muerto.
      const deCarlaEnLaCola = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM mig_pendientes p
           JOIN vta_cuentas cu ON cu.origen_id = p.origen_id AND cu.tenant_id = p.tenant_id
          WHERE p.tenant_id = $1 AND cu.propietario_id = $2`,
        [tenantId, carla]
      );
      assert(
        deCarlaEnLaCola.rows[0].n === "0",
        "sus vacunas NO están en ninguna cola: por eso hay que leerlas de la venta"
      );

      const sinMascota = await clientesConAplicacionesYSinMascota(db, tenantId);
      assert(sinMascota.length === 1, "aparece 1 cliente con vacunas y sin mascota", {
        clientes: sinMascota.map((c) => c.cliente),
      });
      assert(sinMascota[0].cliente === "Carla Soto", "y es Carla");
      assert(
        sinMascota[0].aplicaciones === 2 && sinMascota[0].productos.length > 0,
        "con cuántas tiene y qué le vendieron",
        sinMascota[0]
      );

      const creada = await crearMascotaYAsignar(db, tenantId, {
        propietarioId: carla,
        nombre: "Nube",
        especie: "felino",
        sexo: "hembra",
        razaId: null,
        pendientes: [],
        personaId: persona,
      });
      assert(
        creada.asignadas === 2,
        "al crearle la mascota se le asignan sus 2 aplicaciones EN EL MISMO PASO",
        creada
      );
      const deNube = await db.query<{ tipo: string; fecha_aplicacion: string }>(
        `SELECT tipo, fecha_aplicacion::text FROM cuidados_preventivos
          WHERE tenant_id = $1 AND paciente_id = $2 ORDER BY fecha_aplicacion`,
        [tenantId, creada.pacienteId]
      );
      assert(deNube.rows.length === 2, "las dos quedaron en el expediente de Nube");
      assert(
        deNube.rows.some((f) => f.tipo === "vacunacion") &&
          deNube.rows.some((f) => f.tipo === "desparasitacion"),
        "una vacuna y una desparasitación, cada una con su tipo"
      );
      assert(
        (await clientesConAplicacionesYSinMascota(db, tenantId)).length === 0,
        "y Carla desaparece de la lista: ya no le falta nada"
      );

      // =============================================================
      console.log("\n10. La guarda del barrido: un cliente que YA tenía mascotas");
      // =============================================================
      // Si crear una segunda mascota barriera las ventas del cliente, a
      // la mascota nueva le caerían las vacunas de la vieja. Ana tiene
      // tres ventas de aplicaciones y dos mascotas.
      const segunda = await crearMascotaYAsignar(db, tenantId, {
        propietarioId: ana,
        nombre: "Pepa",
        especie: "canino",
        sexo: null,
        razaId: null,
        pendientes: [],
        personaId: persona,
      });
      assert(
        segunda.asignadas === 0,
        "GUARDA VISTA FALLAR: a Pepa no le cae ninguna vacuna de las ventas de Ana",
        segunda
      );
      const dePepa = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM cuidados_preventivos
          WHERE tenant_id = $1 AND paciente_id = $2`,
        [tenantId, segunda.pacienteId]
      );
      assert(dePepa.rows[0].n === "0", "su expediente nace vacío, que es la verdad");

      let sinNombre = false;
      try {
        await crearMascotaYAsignar(db, tenantId, {
          propietarioId: ana,
          nombre: "   ",
          especie: "canino",
          pendientes: [],
          personaId: persona,
        });
      } catch (e) {
        sinNombre = e instanceof AsignacionInvalida;
      }
      assert(sinNombre, "GUARDA VISTA FALLAR: una mascota sin nombre no se crea");

      // =============================================================
      console.log("\n11. Lo pendiente primero, con los resueltos incluidos");
      // =============================================================
      const mezcla = await pendientesDeCola(db, tenantId, "aplicacion_por_asignar", true);
      const primerResuelto = mezcla.findIndex((f) => f.estado !== "pendiente");
      const ultimoPendiente = mezcla.map((f) => f.estado).lastIndexOf("pendiente");
      assert(
        primerResuelto === -1 || ultimoPendiente < primerResuelto,
        "ninguna fila resuelta queda arriba de una pendiente: con el tope de 500 eso dejaba afuera trabajo real",
        { primerResuelto, ultimoPendiente }
      );
    });

    // =============================================================
    console.log("\n12. La pantalla: ni JSON, ni «Ya está resuelto»");
    // =============================================================
    // LAS FUENTES DEL FRONTEND, POR EL MONTAJE DE SOLO LECTURA que el
    // compose ya trae (`./frontend/src:/app/frontend-src:ro`). Es el
    // mismo camino que usan `verificar_estado_asignable` y
    // `verificar_pantallas_prometidas`: dentro del contenedor del
    // backend no existe `../../../frontend`.
    const FRONT = "/app/frontend-src/components/migracion";
    const pantalla = readFileSync(join(FRONT, "ColasDeMigracion.tsx"), "utf8");
    assert(
      !/JSON\.stringify\(\s*f\.candidatos/.test(sinComentarios(pantalla)),
      "el `JSON.stringify(f.candidatos)` ya no está en la pantalla"
    );
    assert(
      !pantalla.includes(">Ya está resuelto<"),
      "el botón «Ya está resuelto» —que se leía como un estado— ya no está"
    );
    assert(
      pantalla.includes("Marcar como resuelto"),
      "y en su lugar está «Marcar como resuelto»"
    );
    assert(
      pantalla.includes("¿Ya lo corrigió en la ficha?"),
      "con la pregunta de confirmación que pide el prompt, palabra por palabra"
    );
    assert(
      /SE_RESUELVEN_EN_PANTALLA\s*=\s*\[\s*"paciente_sin_dueno",\s*"aplicacion_por_asignar"/.test(
        pantalla
      ),
      "las dos colas que se resuelven en pantalla no ofrecen marcar a mano"
    );
    assert(
      pantalla.includes("<AplicacionesPorAsignar"),
      "y la cola de las aplicaciones se abre en su propia pantalla"
    );

    const nueva = readFileSync(join(FRONT, "AplicacionesPorAsignar.tsx"), "utf8");
    assert(
      !/JSON\.stringify/.test(sinComentarios(nueva)),
      "la pantalla nueva tampoco muestra ningún JSON"
    );
    assert(
      nueva.includes("Asignar a {c.nombre}") && nueva.includes("Asignar las {marcadas.length}"),
      "tiene un botón por mascota candidata y la asignación en bloque"
    );
    assert(
      /type="checkbox"/.test(nueva) && nueva.includes("Incluirla al asignar todas juntas"),
      "y una casilla por fila para dejar afuera la que no corresponde"
    );
    assert(
      /desmarcadas/.test(nueva) && !/const \[marcadas, setMarcadas\]/.test(nueva),
      "el estado guarda las DESMARCADAS, así que el vacío significa «todas»"
    );
    assert(
      nueva.includes("Últimos 18 meses") && nueva.includes("Todas"),
      "y el filtro por antigüedad con su valor por omisión"
    );
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(`\n${total} aserciones. ${ok ? "TODO BIEN." : "HAY FALLOS."}`);
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
