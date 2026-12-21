// EL FILTRO DE RECORDATORIOS: VISITA EN 12 MESES Y SIN ATRASOS DE UN AÑO.
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_filtro_recordatorios_12_meses.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// LO QUE MIGUEL PIDIÓ EL 16/12, Y POR QUÉ SON DOS REGLAS
// ---------------------------------------------------------------------
//
// «Solo mascotas con alguna visita en los últimos 12 meses, y ningún
// texto que diga "pendiente desde" un año anterior.»
//
// Parecen una, y no lo son: una mascota que vino el mes pasado puede
// deber una vacuna desde 2024. Pasa el filtro de visita y el correo
// diría «pendiente desde el 14 de marzo de 2024». Por eso hay dos:
//
//   1. **LA VISITA** (`VINO_EN_LOS_ULTIMOS_12_MESES`) decide si se le
//      escribe a esa mascota. Antes eran tres años.
//   2. **EL ATRASO** (`EL_ATRASO_NO_PASA_DE_UN_ANIO`) decide si esa
//      dosis se nombra. Silencia la dosis, no la mascota: si la misma
//      mascota debe además algo de hace dos meses, eso sí sale.
//
// Y LA ASERCIÓN QUE DE VERDAD IMPORTA es la última: se arma el texto del
// correo con la cola real y se comprueba que **ninguna línea mencione un
// año anterior al corriente**. Las dos reglas de arriba son el cómo; esto
// es lo que el dueño va a leer, que es lo que Miguel pidió.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { colaDeResumenes, textoDelResumen } from "../recordatorios/resumenPreventivos";
import {
  MESES_DE_VISITA_PARA_AVISAR,
  MESES_MAXIMOS_DE_ATRASO_EN_EL_TEXTO,
} from "../recordatorios/revisionPreventivos";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "probe-filtro12";
// FECHA FIJA Y NO `now()`: un verificador cuyo resultado cambia según el
// día en que se corre no demuestra nada. Es la regla de D-018.
const HOY = "2026-12-17"; // el jueves en que sale la tanda

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_filtro_recordatorios_12_meses");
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
      let expediente = 960000;

      const dueno = async (nombre: string) =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios (tenant_id, nombre, email, telefono)
             VALUES ($1,$2,$3,'8888-0000') RETURNING id`,
            [tenantId, nombre, `${nombre.toLowerCase().replace(/ /g, "")}@probe.test`]
          )
        ).rows[0].id;

      /** `visitaHaceDias` null = nunca vino. */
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

      const preventivo = (pacienteId: string, proxima: string) =>
        db.query(
          `INSERT INTO cuidados_preventivos
             (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
              vacuna, historico, origen_sistema, confianza)
           VALUES ($1,$2,'vacunacion',$3::date - interval '1 year',$3::date,
                   'CANIGEN DHPPI', true, 'probe','confirmada')`,
          [tenantId, pacienteId, proxima]
        );

      // -------------------------------------------------------------
      console.log("\n1. LA VISITA: 12 MESES, NO TRES AÑOS");
      // -------------------------------------------------------------
      const d1 = await dueno("Vino Hace Poco");
      const m1 = await mascota(d1, "Frida", 40); // vino hace 40 días
      await preventivo(m1, "2026-12-20"); // vence en 3 días

      const d2 = await dueno("Vino Hace Dos Anios");
      const m2 = await mascota(d2, "Rocco", 730); // dos años
      await preventivo(m2, "2026-12-20");

      const d3 = await dueno("Nunca Vino");
      const m3 = await mascota(d3, "Nina", null);
      await preventivo(m3, "2026-12-20");

      // JUSTO EN EL BORDE, de los dos lados. Es donde los filtros de
      // fecha se equivocan: un `>` donde iba `>=`, o el mes contado
      // como 30 días.
      const d4 = await dueno("Justo Adentro");
      const m4 = await mascota(d4, "Lola", 360); // 360 días: adentro
      await preventivo(m4, "2026-12-20");

      const d5 = await dueno("Justo Afuera");
      const m5 = await mascota(d5, "Toby", 380); // 380 días: afuera
      await preventivo(m5, "2026-12-20");

      const cola1 = await colaDeResumenes(db, tenantId, { hoy: HOY });
      const nombres = (c: typeof cola1) =>
        c.flatMap((d) => d.mascotas.map((m) => m.nombre)).sort();

      assert(
        nombres(cola1).join(",") === "Frida,Lola",
        "entran las que vinieron dentro de los 12 meses, y solo ellas",
        nombres(cola1)
      );
      assert(
        !nombres(cola1).includes("Rocco") && !nombres(cola1).includes("Nina"),
        "la de hace dos años y la que nunca vino quedan afuera"
      );
      assert(!nombres(cola1).includes("Toby"), "y la de 380 días también, que es el borde de afuera");
      assert(
        MESES_DE_VISITA_PARA_AVISAR === 12,
        "la ventana de visita es la constante, no un 12 escrito en la consulta",
        MESES_DE_VISITA_PARA_AVISAR
      );

      // -------------------------------------------------------------
      console.log("\n2. EL ATRASO: NINGUNA DOSIS DE HACE MÁS DE UN AÑO");
      // -------------------------------------------------------------
      // La mascota VIENE —pasa el filtro 1— pero debe algo viejo. Es el
      // caso que el filtro de visita no cubre, y el que Miguel nombró.
      const d6 = await dueno("Viene Y Debe Viejo");
      const m6 = await mascota(d6, "Canela", 20);
      await preventivo(m6, "2024-03-14"); // pendiente desde 2024
      await preventivo(m6, "2026-10-01"); // y una de hace dos meses

      const cola2 = await colaDeResumenes(db, tenantId, { hoy: HOY });
      const canela = cola2
        .flatMap((d) => d.mascotas)
        .find((m) => m.nombre === "Canela");
      assert(!!canela, "la mascota que viene sigue recibiendo su recordatorio");
      assert(
        (canela?.pendientes.length ?? 0) === 1,
        "pero con UNA sola línea: la vieja no se nombra, la reciente sí",
        canela?.pendientes.map((x) => x.frase)
      );
      assert(
        !canela?.pendientes.some((x) => x.frase.includes("2024")),
        "y en ningún lado dice 2024",
        canela?.pendientes.map((x) => x.frase)
      );
      assert(
        MESES_MAXIMOS_DE_ATRASO_EN_EL_TEXTO === 12,
        "el piso del atraso también es constante",
        MESES_MAXIMOS_DE_ATRASO_EN_EL_TEXTO
      );

      // LA MASCOTA A LA QUE SOLO LE QUEDA LO VIEJO NO GENERA CORREO.
      const d7 = await dueno("Solo Debe Viejo");
      const m7 = await mascota(d7, "Pelusa", 20);
      await preventivo(m7, "2023-05-02");
      const cola3 = await colaDeResumenes(db, tenantId, { hoy: HOY });
      assert(
        !nombres(cola3).includes("Pelusa"),
        "si lo único pendiente es de hace años, no sale ningún correo"
      );

      // -------------------------------------------------------------
      console.log("\n3. EL TEXTO REAL, QUE ES LO QUE EL DUEÑO LEE");
      // -------------------------------------------------------------
      // No se mira la cola: se arma el correo y se leen sus líneas. Es la
      // diferencia entre «el filtro está» y «el correo no lo dice».
      const anioCorriente = Number(HOY.slice(0, 4));
      const lineas: string[] = [];
      for (const d of cola3) {
        const t = textoDelResumen(d, { nombreClinica: "Clínica Probe", telefonoClinica: "2222-0000" });
        lineas.push(t.asunto, t.contenido, ...t.datosCorreo.mascotas.flatMap((m) => m.pendientes));
      }
      const conAnioViejo = lineas.filter((l) => {
        const m = l.match(/pendiente desde el .*?(\d{4})/);
        return m ? Number(m[1]) < anioCorriente : false;
      });
      assert(
        conAnioViejo.length === 0,
        "NINGUNA línea del correo dice «pendiente desde» un año anterior",
        conAnioViejo
      );
      assert(lineas.length > 0, "y el correo no quedó vacío: sigue habiendo qué avisar", lineas.length);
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
