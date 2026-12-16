// LA LIMPIEZA DENTAL COMO PREVENTIVO — punto 27.
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_limpieza_dental.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// LO QUE TIENE QUE QUEDAR DEMOSTRADO
// ---------------------------------------------------------------------
//
//   1. **La regla de Miguel sobre qué cuenta**: limpieza sí, extracción
//      no, «TX periodontal + extracción» sí.
//   2. **La regla de asignación**: la última limpieza de cada cliente, y
//      solo si el cliente tiene UNA mascota activa. Con dos, a la cola.
//   3. **El intervalo configurable**: 12 meses por omisión, y si la
//      clínica lo pone en 6 el vencimiento sale a 6.
//   4. **El recordatorio sale solo**, con el mismo filtro de 12 meses de
//      visita que los demás preventivos, y con un texto que dice cuándo
//      fue la última y que ya toca la siguiente.
//   5. **Correrlo dos veces no duplica nada.** Es el error que de verdad
//      va a pasar, y acá el duplicado movería el vencimiento.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { asignarLimpiezas, deshacerAsignacion } from "../migracion/limpiezasDentales";
import { colaDeResumenes } from "../recordatorios/resumenPreventivos";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "probe-limpieza";
const HOY = "2026-12-17";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_limpieza_dental");
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      let expediente = 970000;
      let documento = 880000;

      const dueno = async (nombre: string) =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios (tenant_id, nombre, email, telefono)
             VALUES ($1,$2,$3,'8888-0000') RETURNING id`,
            [tenantId, nombre, `${nombre.toLowerCase().replace(/ /g, "")}@probe.test`]
          )
        ).rows[0].id;

      const mascota = async (duenoId: string, nombre: string, visitaHaceDias: number | null) => {
        const id = (
          await db.query<{ id: string }>(
            `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
             VALUES ($1,$2,$3,'canino',$4) RETURNING id`,
            [tenantId, duenoId, nombre, String(++expediente)]
          )
        ).rows[0].id;
        if (visitaHaceDias !== null) {
          await db.query(
            `INSERT INTO atenciones (tenant_id, paciente_id, estado, origen_sistema, creado_en)
             VALUES ($1,$2,'cerrada','probe', now() - ($3::int || ' days')::interval)`,
            [tenantId, id, visitaHaceDias]
          );
        }
        return id;
      };

      /** Un cargo de venta, como lo dejó la importación de Digital Vet. */
      const cargo = async (duenoId: string, descripcion: string, fecha: string) => {
        const cuenta = (
          await db.query<{ id: string }>(
            // `numero` es NOT NULL y sin DEFAULT: es el consecutivo de la
            // cuenta de caja. Acá se usa el mismo número de documento.
            `INSERT INTO vta_cuentas
               (tenant_id, numero, propietario_id, estado, origen_sistema, origen_id,
                abierta_en, cerrada_en)
             VALUES ($1,$3::int,$2,'cobrada','digital_vet',$3::varchar,
                     $4::timestamptz,$4::timestamptz)
             RETURNING id`,
            [tenantId, duenoId, String(++documento), `${fecha}T15:00:00Z`]
          )
        ).rows[0].id;
        await db.query(
          `INSERT INTO vta_cargos
             (tenant_id, cuenta_id, origen, descripcion, cantidad, precio_unitario, descuento)
           VALUES ($1,$2,'mostrador',$3,1,45000,0)`,
          [tenantId, cuenta, descripcion]
        );
      };

      /** La tabla donde se decide qué ítem es qué. */
      const item = (descripcion: string, tipo: string) =>
        db.query(
          `INSERT INTO mig_items_aplicacion
             (tenant_id, item_normalizado, item_origen, veces, tipo)
           VALUES ($1,$2,$3,1,$4)`,
          [tenantId, descripcion.toLowerCase(), descripcion, tipo]
        );

      // ---------------------------------------------------------------
      console.log("\n1. QUÉ CUENTA COMO LIMPIEZA, Y QUÉ NO");
      // ---------------------------------------------------------------
      // Se siembran los ítems con el tipo que la migración 313 les pone,
      // y se comprueba que el conteo use solo los de limpieza.
      await item("LIMPIEZA DENTAL DE 0-10 KG", "limpieza_dental");
      await item("ODONTOVET TX PERIODONTAL + EXTRACCION 1-5 PIEZAS", "limpieza_dental");
      await item("EXTRACCION PIEZA DENTAL", "otro");
      await item("VEGGIDENT PEQUEÑO", "otro");

      const d1 = await dueno("Una Sola Mascota");
      const m1 = await mascota(d1, "Lola", 30);
      await cargo(d1, "LIMPIEZA DENTAL DE 0-10 KG", "2025-12-20");
      // Y una extracción, que NO tiene que contar ni mover la fecha.
      await cargo(d1, "EXTRACCION PIEZA DENTAL", "2026-06-01");
      await cargo(d1, "VEGGIDENT PEQUEÑO", "2026-07-01");

      const d2 = await dueno("TX Periodontal");
      const m2 = await mascota(d2, "Nala", 30);
      await cargo(d2, "ODONTOVET TX PERIODONTAL + EXTRACCION 1-5 PIEZAS", "2025-11-10");

      const d3 = await dueno("Dos Mascotas");
      await mascota(d3, "Rocco", 30);
      await mascota(d3, "Pelusa", 30);
      await cargo(d3, "LIMPIEZA DENTAL DE 0-10 KG", "2026-01-15");

      const seco = await asignarLimpiezas(db, tenantId, { aplicar: false });
      assert(seco.cargos === 3, "cuenta 3 limpiezas: las dos reales y la del TX periodontal", seco.cargos);
      assert(
        seco.candidatas === 3 && seco.asignables === 2 && seco.aLaCola === 1,
        "3 clientes, 2 asignables y 1 a la cola",
        [seco.candidatas, seco.asignables, seco.aLaCola]
      );
      assert(seco.asignadas === 0, "y en seco no escribió nada", seco.asignadas);

      // ---------------------------------------------------------------
      console.log("\n2. LA ASIGNACIÓN, CON SU AUDITORÍA");
      // ---------------------------------------------------------------
      const r = await asignarLimpiezas(db, tenantId, { aplicar: true });
      assert(r.asignadas === 2, "se registran 2 limpiezas", r.asignadas);
      assert(r.encoladas === 1, "y la del cliente con dos mascotas va a la cola", r.encoladas);

      const lola = await db.query<{ fecha_aplicacion: string; fecha_proxima: string; conf: string }>(
        `SELECT fecha_aplicacion::text, fecha_proxima_recomendada::text AS fecha_proxima,
                confianza AS conf
           FROM cuidados_preventivos
          WHERE tenant_id = $1 AND paciente_id = $2 AND tipo = 'limpieza_dental'`,
        [tenantId, m1]
      );
      assert(
        lola.rows[0]?.fecha_aplicacion === "2025-12-20",
        "la de Lola queda con la fecha de SU limpieza, no la de la extracción",
        lola.rows[0]?.fecha_aplicacion
      );
      assert(
        lola.rows[0]?.fecha_proxima === "2026-12-20",
        "y el vencimiento a 12 meses",
        lola.rows[0]?.fecha_proxima
      );
      // «probable» y no «confirmada»: la limpieza existió, pero a QUÉ
      // mascota fue lo dedujo una regla.
      assert(lola.rows[0]?.conf === "probable", "marcada como probable, no confirmada", lola.rows[0]?.conf);

      const aud = await db.query<{ n: string; regla: string }>(
        `SELECT count(*)::text AS n, max(regla) AS regla
           FROM limpiezas_dentales_asignadas WHERE tenant_id = $1`,
        [tenantId]
      );
      assert(aud.rows[0].n === "2", "la auditoría guarda las 2, con su cargo de origen", aud.rows[0].n);
      assert(!!aud.rows[0].regla, "y dice con qué regla se asignaron", aud.rows[0].regla);

      // CORRERLO DOS VECES NO DUPLICA.
      const otraVez = await asignarLimpiezas(db, tenantId, { aplicar: true });
      assert(
        otraVez.asignadas === 0 && otraVez.encoladas === 0,
        "correrlo dos veces no escribe nada nuevo",
        [otraVez.asignadas, otraVez.encoladas]
      );
      const cuantas = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM cuidados_preventivos
          WHERE tenant_id = $1 AND tipo = 'limpieza_dental'`,
        [tenantId]
      );
      assert(cuantas.rows[0].n === "2", "siguen siendo 2 filas", cuantas.rows[0].n);

      // ---------------------------------------------------------------
      console.log("\n3. EL RECORDATORIO SALE SOLO, Y DICE LO QUE TIENE QUE DECIR");
      // ---------------------------------------------------------------
      const cola = await colaDeResumenes(db, tenantId, { hoy: HOY });
      const deLola = cola
        .flatMap((x) => x.mascotas)
        .find((x) => x.nombre === "Lola")
        ?.pendientes.find((p) => p.tipo === "limpieza_dental");
      assert(!!deLola, "la limpieza de Lola entra en la cola de recordatorios sin tocar el job");
      assert(
        (deLola?.frase ?? "").includes("la última fue el"),
        "y la frase dice cuándo fue la última",
        deLola?.frase
      );
      assert(
        (deLola?.frase ?? "").includes("ya toca la siguiente") ||
          (deLola?.frase ?? "").includes("la siguiente toca el"),
        "y que toca la siguiente, que es la invitación a agendar",
        deLola?.frase
      );

      // EL MISMO FILTRO DE 12 MESES DE VISITA QUE LOS DEMÁS.
      const d4 = await dueno("No Viene Hace Dos Anios");
      const m4 = await mascota(d4, "Ausente", 730);
      await db.query(
        `INSERT INTO cuidados_preventivos
           (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
            historico, origen_sistema, confianza)
         VALUES ($1,$2,'limpieza_dental','2025-12-20'::date,'2026-12-20'::date,
                 true,'probe','probable')`,
        [tenantId, m4]
      );
      const cola2 = await colaDeResumenes(db, tenantId, { hoy: HOY });
      assert(
        !cola2.flatMap((x) => x.mascotas).some((x) => x.nombre === "Ausente"),
        "una mascota que no viene hace dos años no recibe el aviso de limpieza tampoco"
      );

      // ---------------------------------------------------------------
      console.log("\n4. EL INTERVALO ES DE LA CLÍNICA");
      // ---------------------------------------------------------------
      await deshacerAsignacion(db, tenantId);
      // EL INTERVALO VIVE EN EL PROTOCOLO, no en una política: la
      // migración 314 borró la política porque el número ya estaba acá,
      // editable por la clínica y con valor por especie. La clínica pone
      // el suyo y ese le gana al de fábrica.
      await db.query(
        `INSERT INTO exp_protocolos_preventivos
           (tenant_id, tipo, especie, nombre, meses_hasta_proxima)
         VALUES ($1,'limpieza_dental',NULL,'Limpieza dental de esta clínica',6)`,
        [tenantId]
      );
      const conSeis = await asignarLimpiezas(db, tenantId, { aplicar: true });
      assert(conSeis.mesesIntervalo === 6, "el intervalo se lee del protocolo de la clínica", conSeis.mesesIntervalo);
      const lola6 = await db.query<{ fecha_proxima: string }>(
        `SELECT fecha_proxima_recomendada::text AS fecha_proxima FROM cuidados_preventivos
          WHERE tenant_id = $1 AND paciente_id = $2 AND tipo = 'limpieza_dental'`,
        [tenantId, m1]
      );
      assert(
        lola6.rows[0]?.fecha_proxima === "2026-06-20",
        "y con 6 meses el vencimiento cae a los 6",
        lola6.rows[0]?.fecha_proxima
      );

      // ---------------------------------------------------------------
      console.log("\n5. DESHACER DEJA LA BASE COMO ESTABA");
      // ---------------------------------------------------------------
      const des = await deshacerAsignacion(db, tenantId);
      assert(des.borradas === 2, "deshacer borra las 2", des.borradas);
      const quedan = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM cuidados_preventivos
          WHERE tenant_id = $1 AND tipo = 'limpieza_dental' AND paciente_id = $2`,
        [tenantId, m2]
      );
      assert(quedan.rows[0].n === "0", "y no queda ninguna de las asignadas", quedan.rows[0].n);
    });
  } catch (e) {
    ok = false;
    console.log(`[FALLO] el verificador se rompió: ${(e as Error).message}`);
  } finally {
    await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
    console.log(ok ? `\nTODO BIEN (${total}/${total})` : `\nHAY FALLOS — ${total} aserciones.`);
    await pool.end();
    process.exit(ok ? 0 : 1);
  }
}

main().catch((e) => {
  console.error("MURIÓ:", e);
  process.exit(1);
});
