// ---------------------------------------------------------------------
// LA LISTA DE CUENTAS Y EL AVISO DE DUPLICADA — punto 9 del 14/12
// ---------------------------------------------------------------------
//
// Reclamo de Miguel del 1 de diciembre, en el navegador: recibió el aviso
// «Demo · Hugo Espinoza ya tiene la cuenta #2712 abierta» y NO PUDO
// ENCONTRARLA. La lista salía de la más vieja a la más nueva y paginada
// de diez en diez, y el aviso era un texto sin ningún botón.
//
// Dos secciones del prompt, medidas de dos maneras distintas:
//
//   §3 EL AVISO LLEVA A LA CUENTA. Se mide contra la base: se crean dos
//      cuentas del mismo cliente y se comprueba que el error traiga el id,
//      el número y si la otra está vacía. Un verificador que buscara el
//      texto del mensaje pasaría aunque el id viniera en null.
//
//   §1 LA LISTA EMPIEZA POR LA MÁS RECIENTE. El orden vive en el
//      navegador --la pantalla ordena lo que el backend le manda--, así
//      que esto se lee del código, y se lee la PROPIEDAD: que «recientes»
//      reste en el sentido que deja primero al de menos antigüedad.
//
// Se corre sin --transpile-only:
//   docker compose exec -T backend npx ts-node \
//     src/scripts/verificar_cuentas_lista_y_aviso.ts
// ---------------------------------------------------------------------

import { readFileSync } from "fs";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  CuentaDuplicada,
  abrirCuenta,
  anularCuenta,
  asignarClienteDeCuenta,
  cuentasVaciasViejas,
  descartarCuentaVacia,
  resumenParaAnular,
} from "../ventas/cuentas";

let fallas = 0;
function assert(condicion: boolean, que: string, detalle?: unknown) {
  console.log(
    `[${condicion ? "OK" : "FALLO"}] ${que}${
      detalle === undefined ? "" : ` ${typeof detalle === "string" ? detalle : JSON.stringify(detalle)}`
    }`
  );
  if (!condicion) fallas += 1;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_cuentas_lista_y_aviso");

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE slug = 'clinica-all-pets'`
  );
  if (t.rows.length === 0) {
    throw new Error("No existe clinica-all-pets: este verificador corre en local.");
  }
  const tenantId = t.rows[0].id;
  console.log(`Clinica de prueba: ${t.rows[0].nombre}\n`);

  // -------------------------------------------------------------------
  console.log("=== 1. El aviso de cuenta duplicada trae sus datos (§3) ===");
  // -------------------------------------------------------------------
  const cliente = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ id: string; nombre: string }>(
      // UN CLIENTE QUE NO TENGA NINGUNA CUENTA ABIERTA.
      //
      // Si el elegido ya tuviera una, la PRIMERA asignacion de la prueba
      // chocaria con el aviso de duplicada y el verificador reventaria
      // antes de medir nada. Pasó: una corrida anterior se corto a la
      // mitad --por un nombre de tabla equivocado-- y dejo una cuenta
      // abierta a nombre del primer cliente de la lista.
      `SELECT p.id, p.nombre FROM propietarios p
        WHERE p.tenant_id = $1 AND p.unificado_hacia_id IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM vta_cuentas c
             WHERE c.propietario_id = p.id AND c.estado = 'abierta'
          )
        ORDER BY p.creado_en LIMIT 1`,
      [tenantId]
    )
  );
  if (cliente.rows.length === 0) throw new Error("La clinica de prueba no tiene clientes.");
  const propietarioId = cliente.rows[0].id;

  // LAS CUENTAS DE LA PRUEBA SE BORRAN AL FINAL. Se guardan sus ids para
  // no depender de un LIKE sobre un texto.
  const creadas: string[] = [];
  const abrir = async () => {
    const r = await conAlcanceTenant(tenantId, (db) =>
      abrirCuenta(db, tenantId, {})
    );
    creadas.push(r.id);
    return r;
  };

  const primera = await abrir();
  await conAlcanceTenant(tenantId, (db) =>
    asignarClienteDeCuenta(db, tenantId, primera.id, propietarioId)
  );
  const segunda = await abrir();

  let capturado: unknown = null;
  try {
    await conAlcanceTenant(tenantId, (db) =>
      asignarClienteDeCuenta(db, tenantId, segunda.id, propietarioId)
    );
  } catch (e) {
    capturado = e;
  }
  assert(
    capturado instanceof CuentaDuplicada,
    "asignar el mismo cliente a una segunda cuenta lanza CuentaDuplicada, no un Error pelado",
    capturado instanceof Error ? capturado.name : String(capturado)
  );
  const dup = capturado as CuentaDuplicada;
  assert(
    dup.otra?.cuentaId === primera.id,
    "y el error trae el ID de la otra cuenta, que es lo que la pantalla necesita para llevar a ella",
    { esperado: primera.id, recibido: dup.otra?.cuentaId }
  );
  assert(
    dup.otra?.numero === primera.numero,
    "con su numero, para poder nombrarla en el boton",
    dup.otra?.numero
  );
  assert(
    dup.otra?.vacia === true,
    "y dice que esta VACIA: es lo que habilita «Cerrar la #N y usar esta»",
    dup.otra
  );

  // CON UN CARGO, LA OTRA YA NO ESTA VACIA y la pantalla no puede ofrecer
  // cerrarla: cerrar una cuenta con plata adentro no es una salida.
  const servicio = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ id: string }>(
      `SELECT id FROM inv_servicios WHERE tenant_id = $1 AND activo ORDER BY nombre LIMIT 1`,
      [tenantId]
    )
  );
  if (servicio.rows.length > 0) {
    await conAlcanceTenant(tenantId, (db) =>
      db.query(
        // `origen` es NOT NULL sin default y con CHECK: se leyó del
        // esquema, no de memoria. 'manual' es el que corresponde a un
        // cargo puesto a mano, que es lo que esto simula.
        `INSERT INTO vta_cargos
           (tenant_id, cuenta_id, origen, servicio_id, descripcion, cantidad,
            precio_unitario, descuento)
         VALUES ($1,$2,'manual',$3,'Prueba del punto 9',1,1000,0)`,
        [tenantId, primera.id, servicio.rows[0].id]
      )
    );
    let conCargo: unknown = null;
    try {
      await conAlcanceTenant(tenantId, (db) =>
        asignarClienteDeCuenta(db, tenantId, segunda.id, propietarioId)
      );
    } catch (e) {
      conCargo = e;
    }
    assert(
      (conCargo as CuentaDuplicada)?.otra?.vacia === false,
      "con un cargo adentro, la otra cuenta ya NO figura como vacia",
      (conCargo as CuentaDuplicada)?.otra
    );
    await conAlcanceTenant(tenantId, (db) =>
      db.query(`DELETE FROM vta_cargos WHERE cuenta_id = $1`, [primera.id])
    );
  }

  // -------------------------------------------------------------------
  console.log("\n=== 2. Cerrar la vacia y usar esta (§3) ===");
  // -------------------------------------------------------------------
  const descartada = await conAlcanceTenant(tenantId, (db) =>
    descartarCuentaVacia(db, tenantId, primera.id)
  );
  assert(
    descartada.numero === primera.numero,
    "la cuenta vacia se puede descartar, que es lo que hace el boton del aviso",
    descartada
  );
  const reasignada = await conAlcanceTenant(tenantId, (db) =>
    asignarClienteDeCuenta(db, tenantId, segunda.id, propietarioId)
  );
  assert(
    reasignada.propietarioId === propietarioId,
    "y despues el cliente SI se puede asociar a la segunda: el aviso dejo de aplicar",
    reasignada.clienteNombre
  );

  // -------------------------------------------------------------------
  console.log("\n=== 3. La lista empieza por la mas reciente (§1) ===");
  // -------------------------------------------------------------------
  const pantalla = readFileSync("/app/frontend-src/pages/ventas/CajaDelDia.tsx", "utf8");
  const sinComentarios = pantalla
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

  assert(
    /leerOrdenGuardado\(\)/.test(sinComentarios) && /return "recientes";/.test(pantalla),
    "el orden por omision es «las mas recientes primero»",
    "antes salia de la mas vieja a la mas nueva, y por eso la #2712 no aparecia"
  );
  // LA PROPIEDAD, NO EL LITERAL. `antiguedad_segundos` crece hacia el
  // pasado, asi que «recientes» tiene que restar a - b: el de MENOS
  // antiguedad queda primero. Al reves es exactamente el defecto viejo.
  assert(
    /case "recientes":\s*\n\s*return a\.antiguedad_segundos - b\.antiguedad_segundos;/.test(
      sinComentarios
    ),
    "y «recientes» ordena por MENOS antiguedad: es la resta en el sentido correcto",
    "a - b deja primero al de menos segundos abierta"
  );
  assert(
    /case "atrasadas":\s*\n\s*return b\.antiguedad_segundos - a\.antiguedad_segundos;/.test(
      sinComentarios
    ),
    "«atrasadas» es la inversa, y tiene nombre propio en vez de ser un asc al reves"
  );
  assert(
    !/setOrdenAsc/.test(sinComentarios),
    "ya no hay criterio y sentido por separado: cuatro combinaciones de las que solo algunas decian algo"
  );
  assert(
    /window\.localStorage\.setItem\(CLAVE_ORDEN/.test(sinComentarios),
    "el orden elegido se recuerda en el navegador"
  );
  assert(
    /formatearAperturaDeCuenta\(c\.abierta_en, zonaHoraria\)/.test(sinComentarios),
    "cada fila muestra la HORA de apertura, no solo «hace 3 horas»",
    "«la de las 10:42» es como la gente se ubica en caja"
  );

  const formato = readFileSync("/app/frontend-src/lib/formatFecha.ts", "utf8");
  assert(
    /hoy \$\{hora\}/.test(formato) && /ayer \$\{hora\}/.test(formato),
    "y lo dice como se habla: «hoy 10:42», «ayer 18:10», «28 nov 09:15»"
  );
  assert(
    /fechaHoyEnZona\(zonaHoraria\)/.test(formato),
    "el «hoy» es el de la CLINICA: a las 23:30 de Costa Rica, en UTC ya es otro dia",
    "mismo criterio que el resto del sistema"
  );

  // La pantalla de cobro, con las dos acciones del aviso.
  const cobro = readFileSync("/app/frontend-src/pages/ventas/Cobro.tsx", "utf8");
  assert(
    /Ir a la cuenta #\$\{o\.numero\}/.test(cobro),
    "el aviso ofrece «Ir a la cuenta #N»"
  );
  assert(
    /Cerrar la #\$\{o\.numero\} y usar esta/.test(cobro),
    "y «Cerrar la #N y usar esta» cuando la otra esta vacia"
  );
  assert(
    /window\.confirm\(/.test(cobro.slice(cobro.indexOf("cerrarLaOtraYSeguir"))),
    "cerrar la otra pide confirmacion: «cerrar» suena a algo que no se deshace"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 3b. Anular una cuenta (§5) ===");
  // -------------------------------------------------------------------
  //
  // El estado `anulada` estaba en el CHECK de vta_cuentas desde que la
  // tabla nacio y no habia ninguna funcion que lo escribiera: un estado
  // declarado y muerto. Miguel anulo 17 cuentas de prueba por SQL.

  // SIN MOTIVO NO SE ANULA. La base tambien lo impide (migracion 294),
  // pero el mensaje tiene que ser en castellano y no un CHECK violado.
  const paraAnular = await abrir();
  let sinMotivo = "no fallo";
  try {
    await conAlcanceTenant(tenantId, (db) =>
      anularCuenta(db, tenantId, paraAnular.id, { motivo: "ups", personaId: null })
    );
  } catch (e) {
    sinMotivo = (e as Error).name;
  }
  assert(
    sinMotivo === "NoSePuedeAnular",
    "sin un motivo escrito no se anula, y el mensaje es en castellano",
    sinMotivo
  );

  // LA BASE TAMBIEN LO IMPIDE, y esto lo comprueba: si la regla viviera
  // solo en la funcion, el primer script que anule por lote se la salta.
  let porLaBase = "no fallo";
  try {
    await conAlcanceTenant(tenantId, (db) =>
      db.query(`UPDATE vta_cuentas SET estado = 'anulada' WHERE id = $1`, [paraAnular.id])
    );
  } catch (e) {
    porLaBase = String((e as { constraint?: string }).constraint ?? e);
  }
  assert(
    porLaBase === "vta_cuentas_anulada_con_motivo",
    "y LA BASE lo impide tambien: un UPDATE directo sin motivo no pasa",
    porLaBase
  );

  // LOS CARGOS DE ATENCION SE MUDAN, NO SE PIERDEN. Es la parte que
  // importa: la vacuna se aplico, el examen se corrio. Anular la cuenta
  // no deshace el trabajo clinico.
  const atencion = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ id: string }>(
      `SELECT id FROM inv_servicios WHERE tenant_id = $1 AND activo ORDER BY nombre LIMIT 1`,
      [tenantId]
    )
  );
  if (atencion.rows.length > 0) {
    await conAlcanceTenant(tenantId, (db) =>
      db.query(
        `INSERT INTO vta_cargos
           (tenant_id, cuenta_id, origen, servicio_id, descripcion, cantidad,
            precio_unitario, descuento)
         VALUES
           ($1,$2,'atencion',$3,'Vacuna aplicada (prueba)',1,15000,0),
           ($1,$2,'mostrador',$3,'Shampoo (prueba)',1,5000,0)`,
        [tenantId, paraAnular.id, atencion.rows[0].id]
      )
    );
    const resumen = await conAlcanceTenant(tenantId, (db) =>
      resumenParaAnular(db, tenantId, paraAnular.id)
    );
    assert(
      resumen.cargos === 2 && resumen.total === 20000 && resumen.cargosDeAtencion === 1,
      "antes de confirmar se dice cuantos cargos, por cuanto, y cuantos vienen de una atencion",
      resumen
    );

    const r = await conAlcanceTenant(tenantId, (db) =>
      anularCuenta(db, tenantId, paraAnular.id, {
        motivo: "Prueba del punto 9: se abrio por error.",
        personaId: null,
      })
    );
    assert(
      r.mudados === 1 && r.numeroDestino !== null,
      "el cargo de la atencion PASA a una cuenta nueva, pendiente de cobro",
      r
    );
    assert(r.anulados === 1, "y el de mostrador se anula con la cuenta: nacio ahi", r.anulados);

    const destino = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ id: string; estado: string; cargos: string; total: string }>(
        `SELECT c.id, c.estado,
                (SELECT count(*)::text FROM vta_cargos g
                  WHERE g.cuenta_id = c.id AND g.anulado_en IS NULL) AS cargos,
                (SELECT COALESCE(sum(g.cantidad * g.precio_unitario - g.descuento), 0)::text
                   FROM vta_cargos g WHERE g.cuenta_id = c.id AND g.anulado_en IS NULL) AS total
           FROM vta_cuentas c WHERE c.numero = $1 AND c.tenant_id = $2`,
        [r.numeroDestino, tenantId]
      )
    );
    creadas.push(destino.rows[0].id);
    assert(
      destino.rows[0].estado === "abierta" &&
        destino.rows[0].cargos === "1" &&
        Number(destino.rows[0].total) === 15000,
      "la cuenta nueva queda ABIERTA con los ₡15 000 del trabajo que se hizo",
      destino.rows[0]
    );

    const anulada = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ estado: string; motivo: string | null; cuando: string | null }>(
        `SELECT estado, anulacion_motivo AS motivo, anulada_en::text AS cuando
           FROM vta_cuentas WHERE id = $1`,
        [paraAnular.id]
      )
    );
    assert(
      anulada.rows[0].estado === "anulada" &&
        anulada.rows[0].motivo !== null &&
        anulada.rows[0].cuando !== null,
      "la cuenta queda anulada CON su motivo y su fecha: nada se borra",
      anulada.rows[0]
    );
  }

  // UNA CUENTA CON COBROS NO SE ANULA: eso es devolver plata y tiene su
  // propio camino, la nota de credito.
  const cobrada = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ id: string; numero: number }>(
      `SELECT id, numero FROM vta_cuentas
        WHERE tenant_id = $1 AND estado = 'cobrada' LIMIT 1`,
      [tenantId]
    )
  );
  if (cobrada.rows.length > 0) {
    const r = await conAlcanceTenant(tenantId, (db) =>
      resumenParaAnular(db, tenantId, cobrada.rows[0].id)
    );
    assert(
      !r.sePuede && /nota de crédito|está cobrada/.test(r.motivoNo ?? ""),
      "una cuenta cobrada no se anula, y se dice que el camino es la nota de credito",
      r.motivoNo
    );
  }

  // LA VISTA PREVIA DE LA LIMPIEZA ES LA MISMA CONSULTA que la anulacion.
  const previa = await conAlcanceTenant(tenantId, (db) =>
    cuentasVaciasViejas(db, tenantId, 3650)
  );
  assert(
    Array.isArray(previa) && previa.every((c) => c.dias >= 3650),
    "la vista previa de la limpieza solo trae cuentas mas viejas que el corte",
    `${previa.length} con mas de 3650 dias`
  );

  // -------------------------------------------------------------------
  console.log("\n=== 3c. Filtros y color de las dos listas (§2 y §8) ===");
  // -------------------------------------------------------------------
  assert(
    /filtroApertura/.test(sinComentarios) &&
      /filtroOrigen/.test(sinComentarios) &&
      /filtroCliente/.test(sinComentarios) &&
      /filtroMonto/.test(sinComentarios),
    "la lista tiene los cuatro filtros combinables que los datos permiten",
    "apertura, origen, cliente y monto"
  );
  assert(
    /Limpiar filtros/.test(sinComentarios) && /limpiarFiltros/.test(sinComentarios),
    "y un boton que los limpia todos"
  );
  assert(
    /plural\(cuentasFiltradas\.length, "cuenta", "cuentas"\)/.test(sinComentarios),
    "una linea dice cuantas cumplen: un filtro que deja la lista en cero se confunde con una lista vacia"
  );

  // EL ORIGEN SE DERIVA DE LOS CARGOS, no de la cuenta: `vta_cuentas` no
  // lo guarda. Y una cuenta con cargos de dos origenes es «mixta», que es
  // un dato y no un problema a resolver eligiendo uno.
  const ruta = readFileSync("/app/src/routes/ventas.routes.ts", "utf8");
  assert(
    /count\(DISTINCT g\.origen\) > 1 THEN 'mixta'/.test(ruta),
    "el origen sale de los CARGOS, y una cuenta con cargos de dos origenes dice «mixta»"
  );

  // §8: LAS DOS LISTAS SE DISTINGUEN A SIMPLE VISTA, y el estado se
  // repite en palabras: el color solo deja afuera a quien no lo ve.
  assert(
    /border-l-warning/.test(sinComentarios) && /border-l-success/.test(sinComentarios),
    "las dos listas llevan su color: ambar lo que falta cobrar, verde lo cobrado"
  );
  assert(
    /Cuentas por cobrar \(\{cuentasFiltradas\.length\}\)/.test(sinComentarios) &&
      /Cobrado en esta sesión/.test(sinComentarios),
    "y lo dicen tambien con palabras, con su conteo y su total en el titulo"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 4. Limpieza ===");
  // -------------------------------------------------------------------
  await conAlcanceTenant(tenantId, async (db) => {
    for (const id of creadas) {
      await db.query(`DELETE FROM vta_cargos WHERE cuenta_id = $1`, [id]);
      await db.query(`DELETE FROM vta_cuentas WHERE id = $1 AND tenant_id = $2`, [id, tenantId]);
    }
  });
  const quedan = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM vta_cuentas WHERE id = ANY($1::uuid[])`,
      [creadas]
    )
  );
  assert(
    quedan.rows[0].n === "0",
    "las cuentas de la prueba se borraron",
    `${creadas.length} creadas · ${quedan.rows[0].n} vivas`
  );

  console.log("");
  if (fallas > 0) {
    console.log(`HAY FALLOS — ${fallas}.`);
    process.exitCode = 1;
  } else {
    console.log("TODO OK.");
  }
  await pool.end();
}

main().catch(async (e) => {
  console.error(e);
  await pool.end();
  process.exit(1);
});
