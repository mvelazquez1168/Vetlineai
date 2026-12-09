// Siembra: LOS CLIENTES Y PACIENTES DE LA DEMOSTRACIÓN, GENERADOS
// — punto 29 de la cola C.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/sembrar_pacientes_demo.ts [<tenantId>] [--cuantos 600]
//
// Sin `--aplicar` **no escribe nada**: cuenta lo que haría y lo muestra.
//
// ---------------------------------------------------------------------
// POR QUÉ EXISTE
// ---------------------------------------------------------------------
//
// La clínica de demostración se poblaba con los 1 308 pacientes del
// archivo de Digital Vet, anonimizados. El punto 29 pide reemplazarlos
// por datos generados y, verificado eso, borrar lo de origen Digital Vet
// (`borrar_origen_digital_vet.ts`).
//
// El orden importa y es el del punto: PRIMERO se genera y se mira, y
// recién cuando lo generado está verificado se borra lo otro. Una
// demostración vacía por media hora es peor que una demostración con
// datos anonimizados.
//
// ---------------------------------------------------------------------
// LAS GUARDAS
// ---------------------------------------------------------------------
//
//  · `tenants.es_demostracion` tiene que ser `true`. Es una columna, no
//    un nombre: la misma guarda de `historial_demostracion.ts`.
//  · sin `--aplicar` no escribe.
//  · es re-corrible: lo que ya existe con el mismo `origen_id` se
//    saltea, así que correrlo dos veces deja la base igual.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { hoyEnLaClinica } from "../fecha";
import {
  ORIGEN_SINTETICO,
  clientesSinteticos,
  cuantosPacientes,
  exigirClinicaDeDemostracion,
} from "../demo/pacientesSinteticos";

const SEMILLA = "vetline-demo-2026";

function argumento(nombre: string, porOmision: number): number {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i < 0) return porOmision;
  const v = Number(process.argv[i + 1]);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : porOmision;
}

async function main(): Promise<void> {
  // ESTO SÍ SE CORRE CONTRA PRODUCCIÓN, a diferencia de un verificador:
  // la clínica de demostración vive ahí. La guarda que importa es
  // `es_demostracion`, no el entorno.
  const soloDesarrollo = process.argv.includes("--solo-desarrollo");
  if (soloDesarrollo) exigirEntornoDeDesarrollo("sembrar_pacientes_demo");

  const tenantId =
    process.argv.find((a) => /^[0-9a-f-]{36}$/i.test(a)) ??
    (
      await pool.query<{ id: string }>(
        `SELECT id FROM tenants WHERE es_demostracion ORDER BY creado_en LIMIT 1`
      )
    ).rows[0]?.id;
  if (!tenantId) {
    console.log("[FALLO] No hay ninguna clínica marcada como de demostración.");
    await pool.end();
    process.exit(1);
  }

  const aplicar = process.argv.includes("--aplicar");
  const cuantos = argumento("cuantos", 500);

  const cliente = await pool.connect();
  try {
    const nombreClinica = await exigirClinicaDeDemostracion(cliente, tenantId);
    console.log(`Clínica: «${nombreClinica}» (${tenantId})`);
  } finally {
    cliente.release();
  }

  const clientes = clientesSinteticos(SEMILLA, cuantos);
  console.log(
    `A generar: ${clientes.length} clientes y ${cuantosPacientes(clientes)} pacientes ` +
      `(semilla «${SEMILLA}»).`
  );
  if (!aplicar) {
    console.log("\nMuestra de los tres primeros:");
    for (const c of clientes.slice(0, 3)) {
      console.log(`  ${c.nombre} · ${c.telefono} · ${c.email}`);
      for (const p of c.pacientes) {
        console.log(
          `      ${p.nombre} (${p.especie}/${p.raza}, ${p.sexo}, ${p.estado})` +
            p.preventivos.map((v) => ` · ${v.que} en ${v.proximoEnDias} d`).join("")
        );
      }
    }
    console.log("\nSIN `--aplicar`: no se escribió nada.");
    await pool.end();
    return;
  }

  let clientesNuevos = 0;
  let pacientesNuevos = 0;
  let preventivosNuevos = 0;
  let salteados = 0;

  await conAlcanceTenant(tenantId, async (db) => {
    const hoy = await hoyEnLaClinica(db, tenantId);
    // EL NÚMERO DE EXPEDIENTE ARRANCA DONDE TERMINA EL QUE HAY. Es
    // `UNIQUE (tenant_id, numero_expediente)` y la demostración ya tiene
    // pacientes de otras siembras.
    const desde = Number(
      (
        await db.query<{ n: string }>(
          `SELECT COALESCE(max(numero_expediente), 0)::text AS n
             FROM pacientes WHERE tenant_id = $1`,
          [tenantId]
        )
      ).rows[0].n
    );
    let expediente = desde + 1;

    // EL TIPO DE IDENTIFICACIÓN ES UNA CLAVE FORÁNEA, no un texto.
    // «Cédula de identidad» de Costa Rica son nueve dígitos
    // (`formato_regex` del catálogo), que es exactamente el largo que
    // genera el generador: empieza en 9, que no existe como provincia,
    // así que ninguna coincide con una cédula de una persona.
    const tipoCedula = (
      await db.query<{ id: string }>(
        `SELECT id FROM tipos_identificacion
          WHERE pais_codigo = 'CR' AND codigo = '01' LIMIT 1`
      )
    ).rows[0]?.id ?? null;

    // LA PERSONA QUE QUEDA COMO QUIEN REGISTRÓ. `cuidados_preventivos`
    // exige `registrado_por` o `origen_sistema`; se pone el origen, que
    // es lo honesto: no lo registró nadie, lo generó un guion.
    for (const c of clientes) {
      const ya = await db.query<{ id: string }>(
        `SELECT id FROM propietarios
          WHERE tenant_id = $1 AND origen_sistema = $2 AND origen_id = $3`,
        [tenantId, ORIGEN_SINTETICO, String(c.n)]
      );
      let propietarioId: string;
      if (ya.rows.length > 0) {
        propietarioId = ya.rows[0].id;
        salteados += 1;
      } else {
        propietarioId = (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios
               (tenant_id, nombre, telefono, email, tipo_identificacion_id,
                numero_identificacion, origen_sistema, origen_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
            [
              tenantId,
              c.nombre,
              c.telefono,
              c.email,
              tipoCedula,
              c.identificacion,
              ORIGEN_SINTETICO,
              String(c.n),
            ]
          )
        ).rows[0].id;
        clientesNuevos += 1;
      }

      for (let i = 0; i < c.pacientes.length; i++) {
        const p = c.pacientes[i];
        const origenPaciente = `${c.n}-${i + 1}`;
        const yaP = await db.query<{ id: string }>(
          `SELECT id FROM pacientes
            WHERE tenant_id = $1 AND origen_sistema = $2 AND origen_id = $3`,
          [tenantId, ORIGEN_SINTETICO, origenPaciente]
        );
        if (yaP.rows.length > 0) continue;
        const pacienteId = (
          await db.query<{ id: string }>(
            `INSERT INTO pacientes
               (tenant_id, propietario_id, numero_expediente, nombre, especie, raza,
                sexo, fecha_nacimiento, estado, origen_sistema, origen_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8::date,$9,$10,$11) RETURNING id`,
            [
              tenantId,
              propietarioId,
              expediente++,
              p.nombre,
              p.especie,
              p.raza,
              p.sexo,
              p.nacimiento,
              p.estado,
              ORIGEN_SINTETICO,
              origenPaciente,
            ]
          )
        ).rows[0].id;
        pacientesNuevos += 1;

        for (const v of p.preventivos) {
          await db.query(
            // LOS DÍAS VAN CON `::int` EXPLÍCITO.
          //
          // `$6::date - $7` con `$7` sin tipo da «operator is not
          // unique: date + unknown»: Postgres no sabe si sumar días o
          // un intervalo. Es la misma ambigüedad de tipos de parámetro
          // que ya me costó un rato en un CASE WHEN.
          `INSERT INTO cuidados_preventivos
               (tenant_id, paciente_id, tipo, vacuna, producto_desparasitacion,
                fecha_aplicacion, fecha_proxima_recomendada, origen_sistema)
             VALUES ($1,$2,$3,$4,$5,$6::date - $7::int,$6::date + $8::int,$9)`,
            [
              tenantId,
              pacienteId,
              v.tipo,
              v.tipo === "vacunacion" ? v.que : null,
              v.tipo === "desparasitacion" ? v.que : null,
              hoy,
              v.haceDias,
              v.proximoEnDias,
              ORIGEN_SINTETICO,
            ]
          );
          preventivosNuevos += 1;
        }
      }
    }
  });

  console.log(
    `\nListo: ${clientesNuevos} cliente(s) y ${pacientesNuevos} paciente(s) nuevos, ` +
      `con ${preventivosNuevos} preventivo(s).` +
      (salteados > 0 ? ` ${salteados} cliente(s) ya estaban (es re-corrible).` : "")
  );
  await pool.end();
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await pool.end();
  process.exit(1);
});
