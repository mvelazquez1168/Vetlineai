// Cancela las iniciativas duplicadas que bloquean el índice de la 212.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/cancelar_iniciativas_duplicadas.ts            (muestra)
//   docker compose exec backend npx ts-node \
//     src/scripts/cancelar_iniciativas_duplicadas.ts --aplicar  (cancela)
//
// ---------------------------------------------------------------------
// QUÉ PASÓ Y QUÉ SE HACE
// ---------------------------------------------------------------------
//
// Miguel apretó el botón de acción de una respuesta del asesor TRES
// VECES —porque no pasaba nada visible— y quedaron tres iniciativas
// idénticas, cada una con su campaña. El botón ya está arreglado y
// `crearIniciativa` deduplica, pero lo que impide el duplicado de verdad
// es el índice único de la migración 212, y ese índice **no se puede
// crear mientras los duplicados existan**.
//
// NO SE BORRA NADA. Se **cancela** por el mismo camino que la pantalla
// —`estado = 'cancelada'` con su motivo— y se deja **la más antigua de
// cada grupo**, que es la que la persona quiso crear: las otras son el
// resultado de volver a apretar.
//
// LA CAMPAÑA QUE CADA UNA CREÓ NO SE TOCA. Cancelar la iniciativa no
// cancela su campaña: son dos objetos distintos y la campaña puede
// haberse aprobado o enviado. Las campañas sobrantes quedan listadas
// para que alguien las mire en el CRM; borrarlas desde acá sería
// decidir por la clínica sobre algo que pudo salir a clientes.
import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

interface Fila {
  id: string;
  tenant_id: string;
  clinica: string;
  titulo: string;
  accion: string;
  mensaje_id: string;
  estado: string;
  creado_en: string;
  destino_tabla: string | null;
  destino_id: string | null;
}

async function main() {
  exigirEntornoDeDesarrollo("cancelar_iniciativas_duplicadas");
  const aplicar = process.argv.includes("--aplicar");

  const grupos = await pool.query<{ tenant_id: string; mensaje_id: string; accion: string; n: number }>(
    `SELECT tenant_id, mensaje_id, accion, count(*)::int AS n
       FROM iniciativas
      WHERE mensaje_id IS NOT NULL
      GROUP BY 1, 2, 3
     HAVING count(*) > 1
      ORDER BY 4 DESC`
  );
  console.log(`\n${grupos.rowCount} grupo(s) con más de una iniciativa por respuesta y acción.\n`);
  if (grupos.rowCount === 0) {
    await pool.end();
    return;
  }

  let sobrantes = 0;
  for (const g of grupos.rows) {
    const filas = await pool.query<Fila>(
      `SELECT i.id, i.tenant_id, t.nombre AS clinica, i.titulo, i.accion,
              i.mensaje_id, i.estado, i.creado_en::text, i.destino_tabla, i.destino_id
         FROM iniciativas i
         JOIN tenants t ON t.id = i.tenant_id
        WHERE i.tenant_id = $1 AND i.mensaje_id = $2 AND i.accion = $3
        ORDER BY i.creado_en`,
      [g.tenant_id, g.mensaje_id, g.accion]
    );
    const [laQueSeQueda, ...lasOtras] = filas.rows;
    console.log(`· ${laQueSeQueda.clinica} — «${laQueSeQueda.titulo}» (${g.accion}), ${g.n} copias`);
    console.log(`  SE QUEDA  ${laQueSeQueda.creado_en}  ${laQueSeQueda.id}  [${laQueSeQueda.estado}]`);
    for (const otra of lasOtras) {
      sobrantes += 1;
      console.log(
        `  cancelar  ${otra.creado_en}  ${otra.id}  [${otra.estado}]` +
          (otra.destino_tabla ? `  → ${otra.destino_tabla} ${otra.destino_id}` : "")
      );
      if (aplicar) {
        // El mismo UPDATE que hace la pantalla al cancelar, con el
        // motivo escrito. No se borra la fila: la historia de lo que se
        // intentó es parte de lo que el asesor mide.
        await pool.query(
          `UPDATE iniciativas
              SET estado = 'cancelada',
                  resultado = $2,
                  medido_en = now()
            WHERE id = $1 AND estado <> 'cancelada'`,
          [
            otra.id,
            "Cancelada: duplicada por un doble clic en el botón de acción del asesor. " +
              `Se conserva la primera (${laQueSeQueda.id}).`,
          ]
        );
      }
    }
    const campanas = lasOtras.filter((o) => o.destino_tabla === "crm_campanas");
    if (campanas.length > 0) {
      console.log(
        `  OJO: ${campanas.length} campaña(s) quedaron creadas por las copias y NO se tocan. ` +
          "Revíselas en CRM › Campañas."
      );
    }
  }

  console.log(
    `\n${sobrantes} iniciativa(s) sobrante(s) ${aplicar ? "canceladas" : "a cancelar (corra con --aplicar)"}.`
  );
  await pool.end();
}

main().catch(async (e) => {
  console.error(e);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
