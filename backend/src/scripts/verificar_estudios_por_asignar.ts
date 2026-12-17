// Punto 16 de la cola — estudios de laboratorio por asignar y las
// consultas que no se pudieron cargar.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_estudios_por_asignar.ts
//
// SIN --transpile-only: con él se tapan los errores de tipo.
//
// ---------------------------------------------------------------------
// LO QUE TIENE QUE PODER VER FALLAR
// ---------------------------------------------------------------------
//
//   1. **El estudio no está en la cola de las vacunas.** Lo que los
//      separa es la columna `cola`, no el texto del detalle: era un
//      `LIKE 'Estudio %'` y de las 2 755 filas de Medicavet 2 456 eran
//      estudios.
//   2. **Asignar escribe el estudio y nada más.** En
//      `exp_estudios_lab`, sin valores, colgado de la consulta del mismo
//      día, y **sin una sola fila nueva en `cuidados_preventivos`**: un
//      estudio no vence y no puede entrar en ningún recordatorio.
//   3. **El cierre en bloque cuenta antes de cerrar** y respeta su piso
//      de seis meses.
//   4. **Las 168 consultas**: la migración 245 las mueve a su cola y las
//      cierra con su motivo, y el `UPDATE` que se prueba **se lee del
//      archivo de la migración**, no es una copia — una copia diría otra
//      cosa el día que alguien ajuste la condición.
//
// La clínica se borra al final.
// ---------------------------------------------------------------------

import fs from "fs";
import path from "path";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { fechaHoyEnZona } from "../fecha";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  EstudioInvalido,
  asignarEstudio,
  cerrarEstudiosViejos,
  cuantosEstudiosPorAsignar,
  descartarEstudio,
  estudiosPorAsignar,
} from "../migracion/estudiosPorAsignar";
import { aplicacionesPorAsignar, crearMascotaYAsignar } from "../migracion/aplicacionesPorAsignar";
import { resolverDocumentosDeLaCola } from "../migracion/documentoDeLaCola";
import { COLAS, colasDeMigracion } from "../migracion/estado";

const PREFIJO = "probe-estudios";
const HOY = fechaHoyEnZona("America/Costa_Rica");

let numeroDeCuenta = 970000;
const siguienteNumero = () => ++numeroDeCuenta;

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

function haceMeses(meses: number): string {
  const d = new Date(`${HOY}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - meses);
  return d.toISOString().slice(0, 10);
}

async function limpiar() {
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

interface Fixture {
  tenantId: string;
  personaId: string;
  ana: string;
  carla: string;
  otro: string;
  max: string;
  luna: string;
  deOtro: string;
  sesionId: string;
}

async function sembrar(tenantId: string): Promise<Fixture> {
  return conAlcanceTenant(tenantId, async (db) => {
    const persona = (
      await db.query<{ id: string }>(
        `INSERT INTO personas
           (tenant_id, nombre, email, es_medico, es_admin_clinica, colegiatura, password_hash)
         VALUES ($1,'Dra. del Laboratorio',$2,true,true,'VET-16','x') RETURNING id`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      )
    ).rows[0].id;

    const cliente = async (nombre: string, tel: string) =>
      (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
           VALUES ($1,$2,$3,$4) RETURNING id`,
          [tenantId, nombre, tel, `${tel}@probe.test`]
        )
      ).rows[0].id;

    // Ana tiene dos mascotas: es el caso de la cola. Carla no tiene
    // ninguna: es el caso de «Crear mascota». Otro cliente, para probar
    // que no se le puede asignar la mascota de otro.
    const ana = await cliente("Ana Solis", "70003001");
    const carla = await cliente("Carla Mora", "70003002");
    const otro = await cliente("Beto Vega", "70003003");

    const paciente = async (propietario: string, nombre: string, especie: string, exp: number) =>
      (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
           VALUES ($1,$2,$3,$4,$5) RETURNING id`,
          [tenantId, propietario, nombre, especie, exp]
        )
      ).rows[0].id;
    const max = await paciente(ana, "Max", "Canino", 1);
    const luna = await paciente(ana, "Luna", "Felino", 2);
    const deOtro = await paciente(otro, "Rocky", "Canino", 3);

    const bodega = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_bodegas (tenant_id, codigo, nombre) VALUES ($1,'PRI','Principal')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const caja = (
      await db.query<{ id: string }>(
        `INSERT INTO vta_cajas (tenant_id, nombre, bodega_id) VALUES ($1,'Caja 1',$2) RETURNING id`,
        [tenantId, bodega]
      )
    ).rows[0].id;
    const sesion = (
      await db.query<{ id: string }>(
        `INSERT INTO vta_sesiones_caja (tenant_id, caja_id, estado, abierta_por, fondo_crc)
         VALUES ($1,$2,'abierta',$3,0) RETURNING id`,
        [tenantId, caja, persona]
      )
    ).rows[0].id;

    return { tenantId, personaId: persona, ana, carla, otro, max, luna, deOtro, sesionId: sesion };
  });
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_estudios_por_asignar");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const modulo of ["expediente", "ventas", "inventario", "crm"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, modulo]
    );
  }

  try {
    const f = await sembrar(tenantId);

    // =================================================================
    console.log("\n1. Las dos colas nuevas existen y se cuentan solas");
    // =================================================================
    const claves = COLAS.map((c) => c.clave as string);
    assert(
      claves.includes("estudio_por_asignar") && claves.includes("consulta_sin_cargar"),
      "las dos colas del punto 16 están en el catálogo de colas",
      claves.filter((c) => c.includes("estudio") || c.includes("consulta"))
    );

    // Las ventas de los estudios, con su cuenta y su fila en la cola.
    const sembrarEstudio = async (
      propietarioId: string,
      item: string,
      fecha: string,
      documento: string,
      candidatos: unknown[]
    ): Promise<string> =>
      conAlcanceTenant(tenantId, async (db) => {
        const cuenta = await db.query<{ id: string }>(
          `INSERT INTO vta_cuentas
             (tenant_id, propietario_id, numero, estado, sesion_id, origen_sistema, origen_id,
              abierta_en, cerrada_en)
           VALUES ($1,$2,$3,'cobrada',$4,'digital_vet',$5,$6::date,$6::date) RETURNING id`,
          [tenantId, propietarioId, siguienteNumero(), f.sesionId, documento, fecha]
        );
        await db.query(
          `INSERT INTO vta_cargos
             (tenant_id, cuenta_id, origen, descripcion, cantidad, precio_unitario, creado_por,
              creado_en)
           VALUES ($1,$2,'mostrador',$3,1,15000,$4,$5::date)`,
          [tenantId, cuenta.rows[0].id, item, f.personaId, fecha]
        );
        const p = await db.query<{ id: string }>(
          `INSERT INTO mig_pendientes
             (tenant_id, cola, entidad, origen_id, detalle, candidatos, estado)
           VALUES ($1,'estudio_por_asignar','paciente',$2,$3,$4::jsonb,'pendiente')
           RETURNING id`,
          [
            tenantId,
            documento,
            `Estudio «${item}» del ${fecha}: no se pudo saber de cuál mascota es la muestra.`,
            JSON.stringify(candidatos),
          ]
        );
        return p.rows[0].id;
      });

    const candidatasDeAna = [
      { pacienteId: f.max, nombre: "Max" },
      { pacienteId: f.luna, nombre: "Luna" },
    ];
    const fechaReciente = haceMeses(2);
    const pHemograma = await sembrarEstudio(
      f.ana,
      "ALBEITAR HEMOGRAMA COMPLETO",
      fechaReciente,
      "L-100",
      candidatasDeAna
    );
    const pUrianalisis = await sembrarEstudio(
      f.ana,
      "URIANALISIS",
      fechaReciente,
      "L-101",
      candidatasDeAna
    );
    const pViejo = await sembrarEstudio(
      f.ana,
      "PERFIL RENAL",
      haceMeses(30),
      "L-102",
      candidatasDeAna
    );
    const pDeCarla = await sembrarEstudio(f.carla, "HECES COMPLETO", fechaReciente, "L-103", []);

    // LA COLA SE ATA A SU DOCUMENTO, que es lo que hace la carga de
    // verdad al terminar (D-023). Sin esto la lista sale vacia: ese fue
    // exactamente el defecto --2 456 filas en el contador, 0 en la
    // pantalla-- y por eso el paso esta aca y no escondido en el sembrado.
    await conAlcanceTenant(tenantId, (db) => resolverDocumentosDeLaCola(db, tenantId));

    // Una ATENCIÓN de Max ese mismo día: el estudio tiene que colgarse
    // de ahí, que es donde el médico lo busca.
    await conAlcanceTenant(tenantId, (db) =>
      db.query(
        `INSERT INTO atenciones (tenant_id, paciente_id, estado, creado_en, origen_sistema)
         VALUES ($1,$2,'cerrada',$3::date::timestamptz,'digital_vet')`,
        [tenantId, f.max, fechaReciente]
      )
    );

    // =================================================================
    console.log("\n2. La cola, agrupada por cliente y con sus candidatas");
    // =================================================================
    const cola = await conAlcanceTenant(tenantId, (db) => estudiosPorAsignar(db, tenantId));
    assert(
      cola.recientes === 3 && cola.antiguas === 1,
      "tres recientes y uno más viejo que 18 meses",
      { recientes: cola.recientes, antiguas: cola.antiguas }
    );
    assert(
      cola.filas.length === 3 && !cola.filas.some((x) => x.pendienteId === pViejo),
      "con el filtro por omisión, el de 30 meses no se muestra",
      cola.filas.length
    );
    const hemograma = cola.filas.find((x) => x.pendienteId === pHemograma);
    assert(
      hemograma?.candidatas.length === 2,
      "el estudio de Ana ofrece sus dos mascotas",
      hemograma?.candidatas.map((c) => c.nombre)
    );
    assert(
      hemograma?.tipo === "HEMOGRAMA COMPLETO",
      "el tipo sale limpio del nombre del laboratorio, que es como va al expediente",
      hemograma?.tipo
    );
    assert(
      cola.sinMascotas === 1 && cola.clientesSinMascotas === 1,
      "el de Carla se cuenta aparte: no tiene ninguna mascota donde elegir",
      { sinMascotas: cola.sinMascotas, clientes: cola.clientesSinMascotas }
    );

    const deLaOtraCola = await conAlcanceTenant(tenantId, (db) =>
      aplicacionesPorAsignar(db, tenantId, { mesesDeAntiguedad: null })
    );
    assert(
      deLaOtraCola.filas.length === 0,
      "NINGÚN estudio aparece en la cola de las vacunas: los separa la columna «cola»",
      deLaOtraCola.filas.length
    );

    assert(
      (await conAlcanceTenant(tenantId, (db) =>
        cuantosEstudiosPorAsignar(db, tenantId, f.ana)
      )) === 3,
      "y el conteo por cliente dice los tres de Ana",
    );

    // =================================================================
    console.log("\n3. Asignar escribe el estudio, y NADA MÁS");
    // =================================================================
    const preventivosAntes = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM cuidados_preventivos WHERE tenant_id = $1`,
        [tenantId]
      )
    );

    const asignado = await conAlcanceTenant(tenantId, (db) =>
      asignarEstudio(db, tenantId, {
        pendienteId: pHemograma,
        pacienteId: f.max,
        personaId: f.personaId,
      })
    );
    assert(
      asignado.pacienteNombre === "Max" && asignado.tipo === "HEMOGRAMA COMPLETO",
      "el estudio queda asignado a Max con su tipo limpio",
      asignado
    );
    assert(
      asignado.colgadoDeLaAtencion,
      "y colgado de la consulta de Max de ese mismo día",
      asignado.colgadoDeLaAtencion
    );

    const escrito = await conAlcanceTenant(tenantId, (db) =>
      db.query<{
        tipo_estudio: string;
        estado: string;
        laboratorio: string | null;
        observaciones: string;
        origen_sistema: string;
        confianza: string;
        fecha_solicitud: string;
        atencion_id: string | null;
      }>(
        `SELECT tipo_estudio, estado, laboratorio, observaciones, origen_sistema, confianza,
                fecha_solicitud::date::text AS fecha_solicitud, atencion_id
           FROM exp_estudios_lab WHERE tenant_id = $1 AND paciente_id = $2`,
        [tenantId, f.max]
      )
    );
    assert(escrito.rows.length === 1, "hay UNA fila en exp_estudios_lab", escrito.rows.length);
    const e = escrito.rows[0];
    assert(
      e.observaciones.includes("sin valores"),
      "la observación dice que viene sin valores: no se perdieron, nunca estuvieron",
      e.observaciones
    );
    assert(
      e.laboratorio === "Albeitar",
      "el laboratorio sale del nombre del ítem",
      e.laboratorio
    );
    assert(
      e.origen_sistema === "digital_vet" && e.confianza === "probable",
      "queda marcado como importado y con su confianza",
      { origen: e.origen_sistema, confianza: e.confianza }
    );
    assert(
      e.fecha_solicitud === fechaReciente,
      "con la fecha del hecho y no la de hoy",
      e.fecha_solicitud
    );
    assert(e.atencion_id !== null, "y con la atención de ese día", e.atencion_id);

    const preventivosDespues = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM cuidados_preventivos WHERE tenant_id = $1`,
        [tenantId]
      )
    );
    assert(
      preventivosAntes.rows[0].n === preventivosDespues.rows[0].n,
      "NO SE ESCRIBIÓ NINGÚN PREVENTIVO: un estudio no vence y no puede disparar un recordatorio",
      { antes: preventivosAntes.rows[0].n, despues: preventivosDespues.rows[0].n }
    );

    const evento = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ tipo: string; ocurrido_en: string }>(
        `SELECT i.tipo, i.ocurrido_en::date::text AS ocurrido_en
           FROM crm_interacciones i
          WHERE i.tenant_id = $1 AND i.origen_tabla = 'exp_estudios_lab'`,
        [tenantId]
      )
    );
    assert(
      evento.rows[0]?.tipo === "estudio_laboratorio" &&
        evento.rows[0]?.ocurrido_en === fechaReciente,
      "el evento de la línea de tiempo usa el tipo del catálogo y la fecha del hecho",
      evento.rows[0]
    );

    const fila = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ estado: string; motivo_resolucion: string | null }>(
        `SELECT estado, motivo_resolucion FROM mig_pendientes WHERE id = $1`,
        [pHemograma]
      )
    );
    assert(
      fila.rows[0].estado === "resuelto" && (fila.rows[0].motivo_resolucion ?? "").includes("Max"),
      "la fila sale de la cola como resuelta, diciendo a quién se asignó",
      fila.rows[0]
    );

    // =================================================================
    console.log("\n4. Lo que no se puede hacer");
    // =================================================================
    let deOtro = "";
    await conAlcanceTenant(tenantId, async (db) => {
      try {
        await asignarEstudio(db, tenantId, {
          pendienteId: pUrianalisis,
          pacienteId: f.deOtro,
          personaId: f.personaId,
        });
      } catch (err) {
        if (err instanceof EstudioInvalido) deOtro = err.message;
        else throw err;
      }
    });
    assert(
      deOtro.includes("no es de este cliente"),
      "la mascota de otro cliente se rechaza, y lo dice",
      deOtro
    );

    let dosVeces = "";
    await conAlcanceTenant(tenantId, async (db) => {
      try {
        await asignarEstudio(db, tenantId, {
          pendienteId: pHemograma,
          pacienteId: f.max,
          personaId: f.personaId,
        });
      } catch (err) {
        if (err instanceof EstudioInvalido) dosVeces = err.message;
        else throw err;
      }
    });
    assert(
      dosVeces.includes("ya no está pendiente"),
      "y la misma fila no se puede asignar dos veces",
      dosVeces
    );

    // =================================================================
    console.log("\n5. «No aplica», con motivo");
    // =================================================================
    let sinMotivo = "";
    await conAlcanceTenant(tenantId, async (db) => {
      try {
        await descartarEstudio(db, tenantId, {
          pendienteId: pUrianalisis,
          motivo: "otro",
          nota: "   ",
          personaId: f.personaId,
        });
      } catch (err) {
        if (err instanceof EstudioInvalido) sinMotivo = err.message;
        else throw err;
      }
    });
    assert(
      sinMotivo.includes("explicar"),
      "con el motivo «Otro» hace falta explicar, y se exige",
      sinMotivo
    );

    await conAlcanceTenant(tenantId, (db) =>
      descartarEstudio(db, tenantId, {
        pendienteId: pUrianalisis,
        motivo: "duplicado",
        personaId: f.personaId,
      })
    );
    const descartada = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ estado: string; motivo_resolucion: string | null }>(
        `SELECT estado, motivo_resolucion FROM mig_pendientes WHERE id = $1`,
        [pUrianalisis]
      )
    );
    assert(
      descartada.rows[0].estado === "descartado" &&
        (descartada.rows[0].motivo_resolucion ?? "").includes("duplicado"),
      "queda como «no aplica» con su motivo, y no se borra nada",
      descartada.rows[0]
    );

    // =================================================================
    console.log("\n6. «Crear mascota» desde la cola de estudios");
    // =================================================================
    const creada = await conAlcanceTenant(tenantId, (db) =>
      crearMascotaYAsignar(db, tenantId, {
        propietarioId: f.carla,
        nombre: "Pelusa",
        especie: "felino",
        pendientes: [],
        estudios: [pDeCarla],
        personaId: f.personaId,
      })
    );
    assert(
      creada.estudiosAsignados === 1,
      "la mascota se crea y el estudio queda en su expediente, en un solo paso",
      creada
    );
    const deLaNueva = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM exp_estudios_lab
          WHERE tenant_id = $1 AND paciente_id = $2`,
        [tenantId, creada.pacienteId]
      )
    );
    assert(deLaNueva.rows[0].n === "1", "y el estudio es de ella", deLaNueva.rows[0].n);

    // =================================================================
    console.log("\n7. El cierre en bloque de lo viejo");
    // =================================================================
    let piso = "";
    await conAlcanceTenant(tenantId, async (db) => {
      try {
        await cerrarEstudiosViejos(db, tenantId, {
          mesesDeAntiguedad: 3,
          personaId: f.personaId,
        });
      } catch (err) {
        if (err instanceof EstudioInvalido) piso = err.message;
        else throw err;
      }
    });
    assert(
      piso.includes("6 meses"),
      "el piso son seis meses: cerrar «lo de los últimos tres» sería tapar la cola",
      piso
    );

    const ensayo = await conAlcanceTenant(tenantId, (db) =>
      cerrarEstudiosViejos(db, tenantId, {
        mesesDeAntiguedad: 18,
        personaId: f.personaId,
        ensayo: true,
      })
    );
    assert(
      ensayo.cerrados === 1 && ensayo.ensayo,
      "el ensayo dice cuántos son ANTES de cerrarlos",
      ensayo
    );
    const siguePendiente = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ estado: string }>(`SELECT estado FROM mig_pendientes WHERE id = $1`, [pViejo])
    );
    assert(
      siguePendiente.rows[0].estado === "pendiente",
      "y no escribió nada: el ensayo solo cuenta",
      siguePendiente.rows[0]
    );

    const cerrados = await conAlcanceTenant(tenantId, (db) =>
      cerrarEstudiosViejos(db, tenantId, { mesesDeAntiguedad: 18, personaId: f.personaId })
    );
    assert(cerrados.cerrados === 1, "cerrarlo de verdad cierra el que el ensayo contó", cerrados);
    const yaCerrado = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ estado: string; motivo_resolucion: string | null }>(
        `SELECT estado, motivo_resolucion FROM mig_pendientes WHERE id = $1`,
        [pViejo]
      )
    );
    assert(
      yaCerrado.rows[0].estado === "descartado" &&
        (yaCerrado.rows[0].motivo_resolucion ?? "").includes("18 meses"),
      "con el motivo escrito en la fila, incluido el plazo que se usó",
      yaCerrado.rows[0]
    );

    // =================================================================
    console.log("\n8. Las consultas que no se pudieron cargar");
    // =================================================================
    //
    // SE PRUEBA EL `UPDATE` DE LA MIGRACIÓN, LEÍDO DEL ARCHIVO. Una copia
    // acá diría otra cosa el día que alguien ajuste la condición, y
    // entonces esta prueba estaría comprobando el pasado.
    const sql = fs.readFileSync(
      path.join(__dirname, "..", "migrations", "245_colas_estudios_y_consultas.sql"),
      "utf8"
    );
    const mudanza = sql.match(
      /UPDATE mig_pendientes\s+SET cola = 'consulta_sin_cargar'[\s\S]*?No se cargó\.';/
    );
    const cierre = sql.match(
      /UPDATE mig_pendientes\s+SET estado = 'descartado',[\s\S]*?AND estado = 'pendiente';/
    );
    assert(
      Boolean(mudanza) && Boolean(cierre),
      "los dos UPDATE de la migración 245 se encuentran en el archivo",
      { mudanza: Boolean(mudanza), cierre: Boolean(cierre) }
    );

    const comoViene = (fecha: string, expediente: string) =>
      `La consulta del ${fecha} no trae nombre de mascota y su expediente ` +
      `«${expediente}» no está entre los pacientes importados. No se cargó.`;

    await conAlcanceTenant(tenantId, async (db) => {
      for (const [fecha, exp] of [
        ["2020-01-10", "000989"],
        ["2020-03-02", "000811"],
      ] as const) {
        await db.query(
          `INSERT INTO mig_pendientes (tenant_id, cola, entidad, origen_id, detalle, estado)
           VALUES ($1,'paciente_sin_dueno','paciente',$2,$3,'pendiente')`,
          [tenantId, exp, comoViene(fecha, exp)]
        );
      }
      // Y una fila de la MISMA cola que NO es una consulta: no se tiene
      // que mover.
      await db.query(
        `INSERT INTO mig_pendientes (tenant_id, cola, entidad, origen_id, detalle, estado)
         VALUES ($1,'paciente_sin_dueno','paciente','X','«Cocoa» no estaba en el reporte de pacientes.','pendiente')`,
        [tenantId]
      );

      await db.query(mudanza![0].replace(/;$/, "") + ` AND tenant_id = $1`, [tenantId]);
      await db.query(cierre![0].replace(/;$/, "") + ` AND tenant_id = $1`, [tenantId]);
    });

    const resultado = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ cola: string; estado: string; n: string; motivo: string | null }>(
        `SELECT cola, estado, count(*)::text AS n, max(motivo_resolucion) AS motivo
           FROM mig_pendientes
          WHERE tenant_id = $1 AND cola IN ('paciente_sin_dueno', 'consulta_sin_cargar')
          GROUP BY cola, estado
          ORDER BY cola`,
        [tenantId]
      )
    );
    const consultas = resultado.rows.find((x) => x.cola === "consulta_sin_cargar");
    const dueno = resultado.rows.find((x) => x.cola === "paciente_sin_dueno");
    assert(
      consultas?.n === "2" && consultas?.estado === "descartado",
      "las dos consultas se mudaron a su cola y quedaron cerradas como «no aplica»",
      consultas
    );
    assert(
      (consultas?.motivo ?? "").includes("sin paciente en Digital Vet"),
      "con el motivo escrito",
      consultas?.motivo
    );
    assert(
      dueno?.n === "1" && dueno?.estado === "pendiente",
      "y la fila que SÍ es un paciente sin dueño no se tocó: sigue pendiente en su cola",
      dueno
    );

    const quedaElDato = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ origen_id: string; detalle: string }>(
        `SELECT origen_id, detalle FROM mig_pendientes
          WHERE tenant_id = $1 AND cola = 'consulta_sin_cargar' ORDER BY origen_id LIMIT 1`,
        [tenantId]
      )
    );
    assert(
      quedaElDato.rows[0].origen_id === "000811" &&
        quedaElDato.rows[0].detalle.includes("2020-03-02"),
      "y lo que se conserva es el expediente del sistema anterior y la fecha",
      quedaElDato.rows[0]
    );

    const resumen = await conAlcanceTenant(tenantId, (db) => colasDeMigracion(db, tenantId));
    const colaConsultas = resumen.find((c) => c.clave === "consulta_sin_cargar");
    const colaEstudios = resumen.find((c) => c.clave === "estudio_por_asignar");
    assert(
      colaConsultas?.pendientes === 0 && colaConsultas?.resueltos === 2,
      "la pantalla de colas muestra las consultas como resueltas, no como trabajo pendiente",
      colaConsultas
    );
    assert(
      colaEstudios?.pendientes === 0 && (colaEstudios?.resueltos ?? 0) === 4,
      "y la de estudios queda en cero pendientes: una asignada, una descartada, una cerrada y la de Carla",
      colaEstudios
    );
    // =================================================================
    console.log("\n9. D-023 - LA COLA APUNTA AL DOCUMENTO, Y LO QUE NO, SE DICE");
    // =================================================================
    //
    // ES EL DEFECTO DE FONDO Y NO EL DE LOS ESTUDIOS: la proxima vez que
    // cambie una clave de origen va a pasar lo mismo con otra lista. Lo
    // que se prueba aca es que la pantalla no pueda volver a prometer un
    // numero que no puede mostrar.
    const docInequivoco = "factura electronica|2025|7777";
    const numeroAmbiguo = "8888";

    const sembrarVenta = async (origenId: string, propietarioId: string): Promise<string> =>
      conAlcanceTenant(tenantId, async (db) => {
        const c = await db.query<{ id: string }>(
          `INSERT INTO vta_cuentas
             (tenant_id, propietario_id, numero, estado, sesion_id, origen_sistema, origen_id,
              abierta_en, cerrada_en)
           VALUES ($1,$2,$3,'cobrada',$4,'digital_vet',$5, now(), now()) RETURNING id`,
          [tenantId, propietarioId, siguienteNumero(), f.sesionId, origenId]
        );
        await db.query(
          `INSERT INTO vta_cargos
             (tenant_id, cuenta_id, origen, descripcion, cantidad, precio_unitario, creado_por)
           VALUES ($1,$2,'mostrador','HEMOGRAMA',1,15000,$3)`,
          [tenantId, c.rows[0].id, f.personaId]
        );
        return c.rows[0].id;
      });

    const sembrarEnLaCola = async (origenId: string): Promise<string> =>
      conAlcanceTenant(tenantId, async (db) => {
        const p = await db.query<{ id: string }>(
          `INSERT INTO mig_pendientes
             (tenant_id, cola, entidad, origen_id, detalle, candidatos, estado)
           VALUES ($1,'estudio_por_asignar','paciente',$2,'Estudio de prueba',$3::jsonb,'pendiente')
           RETURNING id`,
          [tenantId, origenId, JSON.stringify([{ pacienteId: f.max, nombre: "Max" }])]
        );
        return p.rows[0].id;
      });

    // a) EL NUMERO QUE IDENTIFICA A UN SOLO DOCUMENTO SE RESUELVE.
    const cuentaUnica = await sembrarVenta(docInequivoco, f.ana);
    const pUnico = await sembrarEnLaCola("7777");

    // b) EL QUE EXISTE EN DOS DOCUMENTOS, NO. Es el caso que motivo el
    //    cambio de clave: 1 024 numeros de Medicavet corresponden a mas
    //    de un documento.
    await sembrarVenta(`factura electronica|2025|${numeroAmbiguo}`, f.ana);
    await sembrarVenta(`tiquete electronico|2024|${numeroAmbiguo}`, f.ana);
    const pAmbiguo = await sembrarEnLaCola(numeroAmbiguo);

    // c) EL QUE NO EXISTE EN NINGUNO.
    const pHuerfano = await sembrarEnLaCola("999999");

    const res = await conAlcanceTenant(tenantId, (db) =>
      resolverDocumentosDeLaCola(db, tenantId)
    );
    assert(res.resueltos === 1, "se resuelve 1: el numero que identifica a un solo documento", res);
    assert(res.ambiguos === 1, "queda 1 ambiguo, SIN emparejar a la fuerza", res);
    assert(res.sinDocumento === 1, "y 1 sin ningun documento con ese numero", res);

    const comoQuedaron = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ id: string; cuenta_id: string | null; origen_sin_resolver: string | null }>(
        `SELECT id, cuenta_id, origen_sin_resolver FROM mig_pendientes
          WHERE id = ANY($1::uuid[])`,
        [[pUnico, pAmbiguo, pHuerfano]]
      )
    );
    const filaD023 = (id: string) => comoQuedaron.rows.find((x) => x.id === id);
    assert(
      filaD023(pUnico)?.cuenta_id === cuentaUnica && filaD023(pUnico)?.origen_sin_resolver === null,
      "el resuelto apunta a SU cuenta, por clave foranea y no por texto",
      filaD023(pUnico)
    );
    // LA QUE DE VERDAD IMPORTA: el ambiguo NO se pega a ninguno de los
    // dos. Emparejarlo pondria el estudio en la venta equivocada, y una
    // vez asignado nadie lo vuelve a mirar.
    assert(
      filaD023(pAmbiguo)?.cuenta_id === null && filaD023(pAmbiguo)?.origen_sin_resolver === "ambiguo",
      "el ambiguo queda SIN cuenta y marcado: no se empareja con ninguno de los dos",
      filaD023(pAmbiguo)
    );
    assert(
      filaD023(pHuerfano)?.origen_sin_resolver === "sin_documento",
      "y el que no cruza con nada dice eso, que no es lo mismo que ambiguo",
      filaD023(pHuerfano)
    );

    // d) EL CONTADOR NO PUEDE PROMETER MAS QUE LA LISTA.
    const conD023 = await conAlcanceTenant(tenantId, async (db) => ({
      colas: await colasDeMigracion(db, tenantId),
      cola: await estudiosPorAsignar(db, tenantId, { mesesDeAntiguedad: null }),
    }));
    const est = conD023.colas.find((c) => c.clave === "estudio_por_asignar");
    assert(
      est?.sinResolver === 2 && est?.ambiguos === 1 && est?.sinDocumento === 1,
      "la pantalla de colas dice cuantas NO puede mostrar, y por que motivo",
      est
    );
    assert(
      (est?.pendientes ?? 0) - (est?.sinResolver ?? 0) === conD023.cola.filas.length,
      "y el numero que promete menos lo que no puede mostrar ES lo que la lista muestra: " +
        "esta es la asercion que faltaba el 13/12",
      {
        pendientes: est?.pendientes,
        sinResolver: est?.sinResolver,
        lista: conD023.cola.filas.length,
      }
    );

    // e) CORRERLO DOS VECES NO CAMBIA NADA.
    const otraVez = await conAlcanceTenant(tenantId, (db) =>
      resolverDocumentosDeLaCola(db, tenantId)
    );
    assert(
      otraVez.resueltos === 0 && otraVez.ambiguos === 1 && otraVez.sinDocumento === 1,
      "es idempotente: la segunda corrida no vuelve a resolver nada ni pierde las marcas",
      otraVez
    );

    // f) LA LISTA DE COLAS CON DOCUMENTO VIVE EN UN SOLO LUGAR.
    const conDoc = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ colas: string[] }>(`SELECT mig_colas_con_documento() AS colas`)
    );
    assert(
      conDoc.rows[0].colas.includes("estudio_por_asignar") &&
        conDoc.rows[0].colas.includes("aplicacion_por_asignar") &&
        conDoc.rows[0].colas.length === 2,
      "las colas con documento son exactamente dos, y la lista esta en la base, no copiada",
      conDoc.rows[0].colas
    );
    // Y LAS QUE NO TIENEN DOCUMENTO NO SE TOCAN. Medido en produccion:
    // `item_sin_catalogo` tenia 131 «coincidencias» por numero, con
    // ejemplos como el codigo de barras 052742001210. Reescribirlas
    // habria inventado un vinculo donde no hay ninguno.
    const itemSuelto = await conAlcanceTenant(tenantId, async (db) => {
      const i = await db.query<{ id: string }>(
        `INSERT INTO mig_pendientes (tenant_id, cola, entidad, origen_id, detalle, estado)
         VALUES ($1,'item_sin_catalogo','item','7777','Item de prueba','pendiente') RETURNING id`,
        [tenantId]
      );
      await resolverDocumentosDeLaCola(db, tenantId);
      return (
        await db.query<{ cuenta_id: string | null; origen_sin_resolver: string | null }>(
          `SELECT cuenta_id, origen_sin_resolver FROM mig_pendientes WHERE id = $1`,
          [i.rows[0].id]
        )
      ).rows[0];
    });
    assert(
      itemSuelto.cuenta_id === null && itemSuelto.origen_sin_resolver === null,
      "una cola SIN documento con el mismo numero no se ata a nada ni se marca: no aplica",
      itemSuelto
    );
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(`\n${ok ? "TODO BIEN" : "HAY FALLAS"} (${total} aserciones)`);
  if (!ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
