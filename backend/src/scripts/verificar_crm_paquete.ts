// Verificador: EL PAQUETE DE CRM — hallazgos 6, 7 y 8.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_crm_paquete.ts
//
// SIN --transpile-only. Entra al conjunto que corre ANTES DE CADA
// DESPLIEGUE.
//
// ---------------------------------------------------------------------
// LOS TRES DEFECTOS QUE CUBRE
// ---------------------------------------------------------------------
//
//   6. «Por recuperar» dibujaba los 234 clientes en una sola tabla, sin
//      paginación, sin búsqueda, sin exportación y **sin ningún lugar
//      donde anotar el resultado de la llamada**. Miguel creyó que
//      faltaban filas.
//   7. Un segmento de 248 clientes mostraba «los 100 de mayor gasto» y
//      no había forma de ver el resto; y desde el segmento no se podía
//      hacer nada con esos clientes.
//   8. **No había botón para crear un segmento**, aunque el backend
//      sabe guardarlos con reglas desde el prompt 14.
//
// LO QUE MÁS IMPORTA DE ESTAS ASERCIONES: que el total y las filas
// vengan de la MISMA consulta. Un total contado aparte es el defecto que
// hace que la pantalla diga «234 clientes» y muestre otra cantidad.
import { readFileSync } from "fs";
import { join } from "path";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { clientesPorRecuperar } from "../recordatorios/resumenPreventivos";
import {
  RESULTADOS_POR_RECUPERAR,
  SeguimientoInvalido,
  registrarSeguimiento,
} from "../crm/seguimientoPorRecuperar";
import { evaluar, listar } from "../crm/segmentos";

const PREFIJO = "probe-crm-paquete";
const HOY = "2026-12-04";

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

async function main() {
  exigirEntornoDeDesarrollo("verificar_crm_paquete");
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
      `INSERT INTO personas (tenant_id, nombre, email, es_medico, es_admin_clinica, password_hash)
       VALUES ($1,'Recepción Probe',$2,false,true,'sin-login-de-prueba') RETURNING id`,
      [tenantId, `${PREFIJO}-recep@probe.test`]
    )
  ).rows[0].id;

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      // =============================================================
      console.log("\n1. Treinta clientes que el correo ya no alcanza");
      // =============================================================
      // TREINTA Y NO TRES: con 25 por página, la paginación solo se
      // puede probar con más de una página. Con tres, el `LIMIT` nunca
      // corta y la aserción pasaría con el defecto puesto.
      const ids: string[] = [];
      for (let i = 0; i < 30; i += 1) {
        const dueno = (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
             VALUES ($1,$2,$3,$4) RETURNING id`,
            [
              tenantId,
              i === 0 ? "Zoraida Peñaranda" : `Cliente Viejo ${String(i).padStart(2, "0")}`,
              `8800-${String(1000 + i).slice(0, 4)}`,
              `viejo${i}@probe.test`,
            ]
          )
        ).rows[0].id;
        ids.push(dueno);
        const paciente = (
          await db.query<{ id: string }>(
            `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
             VALUES ($1,$2,$3,'canino',$4) RETURNING id`,
            [tenantId, dueno, `Mascota ${i}`, String(90000 + i)]
          )
        ).rows[0].id;
        // Una vacuna vencida hace tres años: fuera del tope de 18 meses,
        // y ninguna señal de vida desde entonces.
        await db.query(
          `INSERT INTO cuidados_preventivos
             (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
              vacuna, historico, origen_sistema, origen_dato, confianza, creado_en)
           VALUES ($1,$2,'vacunacion','2022-01-10'::date,'2023-01-10'::date,
                   'Rabia',true,'digital_vet','venta','confirmada','2022-01-10'::timestamptz)`,
          [tenantId, paciente]
        );
      }

      const primera = await clientesPorRecuperar(db, tenantId, { hoy: HOY });
      assert(primera.total === 30, "el total dice 30, que es cuántos hay", primera.total);
      assert(
        primera.filas.length === 25 && primera.porPagina === 25,
        "y la página trae 25: ES EL DEFECTO DEL HALLAZGO, que dibujaba los 234 de una vez",
        { filas: primera.filas.length, porPagina: primera.porPagina }
      );

      const segunda = await clientesPorRecuperar(db, tenantId, { hoy: HOY, pagina: 2 });
      assert(segunda.filas.length === 5, "la segunda página trae los 5 que faltan", segunda.filas.length);
      assert(
        segunda.total === 30,
        "y el total sigue siendo 30 en la segunda página: viene de la MISMA consulta",
        segunda.total
      );
      const idsPrimera = new Set(primera.filas.map((f) => f.propietarioId));
      assert(
        segunda.filas.every((f) => !idsPrimera.has(f.propietarioId)),
        "ninguna fila se repite entre las dos páginas"
      );

      // =============================================================
      console.log("\n2. La búsqueda por nombre y por teléfono");
      // =============================================================
      const porNombre = await clientesPorRecuperar(db, tenantId, {
        hoy: HOY,
        texto: "Penaranda",
      });
      assert(
        porNombre.total === 1 && porNombre.filas[0].cliente === "Zoraida Peñaranda",
        "«Penaranda» sin la tilde encuentra a «Peñaranda»",
        porNombre.filas.map((f) => f.cliente)
      );
      const porTelefono = await clientesPorRecuperar(db, tenantId, { hoy: HOY, texto: "8800-1000" });
      assert(porTelefono.total === 1, "y el teléfono encuentra a uno", porTelefono.total);
      const sinNadie = await clientesPorRecuperar(db, tenantId, { hoy: HOY, texto: "Nadie" });
      assert(
        sinNadie.total === 0 && sinNadie.filas.length === 0,
        "una búsqueda sin resultados devuelve total 0 y ninguna fila"
      );

      // =============================================================
      console.log("\n3. El seguimiento de la llamada (hallazgo 6)");
      // =============================================================
      assert(
        primera.filas.every((f) => f.seguimiento === null),
        "antes de llamar, el seguimiento es null: «sin llamar» es distinto de «no contesta»"
      );

      const r1 = await registrarSeguimiento(db, tenantId, {
        propietarioId: ids[0],
        resultado: "no_contesta",
        personaId: persona,
      });
      assert(r1.ofrece === null, "«no contesta» no ofrece nada: hay que volver a llamar");
      const tarea = await db.query<{ estado: string; resultado: string; origen: string }>(
        `SELECT estado, resultado, origen FROM crm_tareas
          WHERE tenant_id = $1 AND propietario_id = $2`,
        [tenantId, ids[0]]
      );
      assert(tarea.rows.length === 1, "quedó UNA tarea, no una tabla nueva");
      assert(tarea.rows[0].origen === "por_recuperar", "con su origen, para distinguirla");
      assert(
        tarea.rows[0].estado === "abierta",
        "y ABIERTA: «no contesta» deja el pendiente vivo",
        tarea.rows[0].estado
      );

      // La segunda llamada al mismo cliente ACTUALIZA, no apila.
      const r2 = await registrarSeguimiento(db, tenantId, {
        propietarioId: ids[0],
        resultado: "agendo",
        nota: "Viene el jueves",
        personaId: persona,
      });
      assert(r2.ofrece === null, "«agendó» tampoco ofrece nada: es el final feliz");
      const tras = await db.query<{ n: string; estado: string; resultado: string }>(
        `SELECT count(*)::text AS n, max(estado) AS estado, max(resultado) AS resultado
           FROM crm_tareas WHERE tenant_id = $1 AND propietario_id = $2`,
        [tenantId, ids[0]]
      );
      assert(tras.rows[0].n === "1", "sigue habiendo UNA tarea: la segunda llamada la actualizó");
      assert(tras.rows[0].estado === "hecha", "ahora cerrada");
      assert(
        tras.rows[0].resultado.includes("Viene el jueves"),
        "con la nota de quien llamó",
        tras.rows[0].resultado
      );

      const interacciones = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM crm_interacciones
          WHERE tenant_id = $1 AND propietario_id = $2 AND tipo = 'llamada_registrada'`,
        [tenantId, ids[0]]
      );
      assert(
        interacciones.rows[0].n === "2",
        "LAS DOS LLAMADAS QUEDAN EN LA LÍNEA DE TIEMPO: la lista guarda en qué quedó, la historia guarda los intentos",
        interacciones.rows[0].n
      );

      const conSeguimiento = await clientesPorRecuperar(db, tenantId, {
        hoy: HOY,
        texto: "Penaranda",
      });
      assert(
        conSeguimiento.filas[0].seguimiento?.resultado.startsWith("Agendó") === true,
        "y la lista lo muestra",
        conSeguimiento.filas[0].seguimiento
      );
      assert(
        conSeguimiento.filas[0].seguimiento?.quien === "Recepción Probe",
        "con quién llamó"
      );

      // Los dos resultados que ofrecen algo.
      const r3 = await registrarSeguimiento(db, tenantId, {
        propietarioId: ids[1],
        resultado: "sin_mascota",
        personaId: persona,
      });
      assert(
        r3.ofrece === "baja_mascota",
        "«ya no tiene la mascota» ofrece darla de baja",
        r3.ofrece
      );
      const r4 = await registrarSeguimiento(db, tenantId, {
        propietarioId: ids[2],
        resultado: "no_quiere_avisos",
        personaId: persona,
      });
      assert(
        r4.ofrece === "cortar_avisos",
        "y «no quiere avisos» ofrece cortarle los avisos",
        r4.ofrece
      );
      // LAS DOS COSAS SE OFRECEN, NO SE HACEN. Es la aserción que
      // importa: una llamada de treinta segundos no puede dar de baja al
      // paciente equivocado de un cliente con cuatro.
      const pacienteSigue = await db.query<{ estado: string }>(
        `SELECT COALESCE(estado,'activo') AS estado FROM pacientes
          WHERE tenant_id = $1 AND propietario_id = $2`,
        [tenantId, ids[1]]
      );
      assert(
        pacienteSigue.rows[0].estado === "activo",
        "la mascota NO se dio de baja sola: la pantalla lo ofrece y una persona confirma"
      );

      let invalido = false;
      try {
        await registrarSeguimiento(db, tenantId, {
          propietarioId: ids[3],
          resultado: "lo_que_sea" as never,
          personaId: persona,
        });
      } catch (e) {
        invalido = e instanceof SeguimientoInvalido;
      }
      assert(invalido, "GUARDA VISTA FALLAR: un resultado que no está en la lista se rechaza");

      // =============================================================
      console.log("\n4. El segmento, paginado y buscable (hallazgo 7)");
      // =============================================================
      const regla = { campo: "preventivos_vencidos", op: "mayor", valor: 0 } as const;
      const evaluado = await evaluar(db, tenantId, regla, 0);
      assert(evaluado.total === 30, "el segmento tiene los 30", evaluado.total);

      const pag1 = await listar(db, tenantId, regla, 25, { pagina: 1 });
      assert(
        pag1.filas.length === 25 && pag1.total === 30,
        "la primera página trae 25 de 30: ANTES mostraba «los 100 de mayor gasto» y nada más",
        { filas: pag1.filas.length, total: pag1.total }
      );
      const pag2 = await listar(db, tenantId, regla, 25, { pagina: 2 });
      assert(pag2.filas.length === 5, "y la segunda, los 5 que faltaban", pag2.filas.length);

      const buscado = await listar(db, tenantId, regla, 25, { texto: "Penaranda" });
      assert(
        buscado.total === 1 && buscado.filas[0].nombre === "Zoraida Peñaranda",
        "la búsqueda dentro del segmento también ignora las tildes",
        buscado.filas.map((f) => f.nombre)
      );
      assert(
        (await evaluar(db, tenantId, regla, 0)).total === 30,
        "y buscar NO cambia el segmento: sigue teniendo 30"
      );
    });

    // =============================================================
    console.log("\n5. Las pantallas: que la puerta exista (hallazgo 8)");
    // =============================================================
    const front = (ruta: string) =>
      readFileSync(join("/app/frontend-src", ruta), "utf8");

    const crm = front("pages/crm/Crm.tsx");
    assert(
      crm.includes("Nuevo segmento"),
      "la pantalla de segmentos tiene «Nuevo segmento», que era lo único que faltaba"
    );
    assert(
      crm.includes("<ArmadorDeSegmento") && crm.includes("<SegmentoAbierto"),
      "y usa el armador y el panel del segmento abierto"
    );
    assert(
      crm.includes("Duplicar") && crm.includes("Borrar") && crm.includes("Editar"),
      "con duplicar, editar y borrar"
    );
    assert(
      !crm.includes("function PorRecuperar()"),
      "«Por recuperar» ya no vive dentro de la pantalla: salió a su componente"
    );

    const panel = front("components/crm/PorRecuperarPanel.tsx");
    assert(
      panel.includes("<Pagination") && panel.includes("<MenuExportar"),
      "«Por recuperar» tiene paginación y exportación"
    );
    assert(panel.includes("Llamado…"), "y el botón para anotar la llamada");
    assert(
      panel.includes("resultadosDeLlamada"),
      "los resultados vienen del backend, no copiados en la pantalla"
    );

    const abierto = front("components/crm/SegmentoAbierto.tsx");
    assert(
      abierto.includes("Crear campaña con este segmento") &&
        abierto.includes("Crear iniciativa de llamadas"),
      "el segmento abierto tiene las DOS acciones directas que pide el hallazgo"
    );
    assert(
      abierto.includes('type="checkbox"') && abierto.includes("Usar los"),
      "y se pueden marcar algunos o tomar el segmento entero"
    );

    const armador = front("components/crm/ArmadorDeSegmento.tsx");
    assert(
      armador.includes("evaluarSegmento"),
      "la vista previa del armador es el número REAL del backend, no una estimación"
    );
    assert(
      armador.includes("condiciones agrupadas"),
      "y un segmento con anidamiento se dice, no se aplana en silencio"
    );
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(`\n${total} aserciones. ${ok ? "TODO BIEN." : "HAY FALLOS."}`);
  console.log(
    `(los ${RESULTADOS_POR_RECUPERAR.length} resultados de llamada salen del backend)`
  );
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
