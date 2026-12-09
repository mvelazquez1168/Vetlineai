// LOS SIETE MOVIMIENTOS Y EL PANEL DE IMPACTO — punto 10 de la cola del
// 2026-12-03.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_movimientos_inventario.ts
//
// SIN --transpile-only. Entra al conjunto de antes del despliegue.
//
// LO QUE TIENE QUE SOSTENER:
//
//   · los **siete** movimientos se registran y producen en la base lo
//     mismo que antes del rediseño —el formulario cambió, el efecto no—;
//   · **el FEFO que la pantalla ANUNCIA es el que el servidor USA**. Es
//     la aserción central: un panel que diga «sale del lote A» mientras
//     el servidor saca del B es peor que no tener panel, porque la
//     persona cree el panel;
//   · el ajuste sobre el umbral se **avisa antes** y queda pendiente
//     después, con el mismo número;
//   · los enlaces que ya existen siguen preseleccionando.
//
// Por HTTP con un usuario descartable de Keycloak, como los demás: el
// módulo y los permisos viven en middlewares.

import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { crearInvitacion } from "../invitaciones";
import { buscarUsuarioKeycloakPorEmail, eliminarUsuarioKeycloak } from "../keycloakAdmin";
import { MOVIMIENTOS_MANUALES } from "../inventario/impactoMovimiento";
import { readFileSync } from "fs";
import { join } from "path";

const API = process.env.API_URL ?? "http://localhost:4000/api";
const PREFIJO = "probe-movs";
const CORREO = `${PREFIJO}-admin@probe.test`;
const CLAVE = "ProbeMovs2026!";

const front = (ruta: string) => readFileSync(join("/app/frontend-src", ruta), "utf8");

let ok = true;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

interface Impacto {
  direccion: string;
  bodegas: Array<{ id: string; nombre: string; antes: number; despues: number; papel: string }>;
  lotes: Array<{ numero: string; vencimiento: string | null; cantidad: number }>;
  faltante: number;
  dejaNegativo: boolean;
  valor: number;
  umbral: number | null;
  requiereAprobacion: boolean;
  error?: string;
}

async function limpiar() {
  const id = await buscarUsuarioKeycloakPorEmail(CORREO);
  if (id) await eliminarUsuarioKeycloak(id);
  const t = `${PREFIJO}%`;
  // BORRANDO EL TENANT, NO TABLA POR TABLA. `inv_movimientos` tiene un
  // trigger que prohíbe DELETE —un movimiento se corrige con un
  // movimiento inverso, no borrándolo— y está bien que lo prohíba: esta
  // limpieza no es una excepción a esa regla, es la **cascada**, que el
  // trigger ya distingue con `pg_trigger_depth() = 1` para que la purga
  // de una clínica funcione. Borrar la clínica es el único camino que no
  // le pide al verificador saltearse una regla del modelo.
  await pool.query(
    `DELETE FROM bitacora_auditoria WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [t]
  );
  await pool.query(
    `DELETE FROM invitaciones_medico WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [t]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [t]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_movimientos_inventario");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  await pool.query(
    `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
     VALUES ($1,'inventario','habilitado'), ($1,'expediente','habilitado')
     ON CONFLICT DO NOTHING`,
    [tenantId]
  );
  // UN UMBRAL BAJO Y REDONDO para poder cruzarlo con cantidades chicas.
  await pool.query(
    `INSERT INTO inv_parametros (tenant_id, umbral_aprobacion_ajuste) VALUES ($1, 1000)
     ON CONFLICT (tenant_id) DO UPDATE SET umbral_aprobacion_ajuste = 1000`,
    [tenantId]
  );

  const bodega = async (codigo: string, nombre: string, esDefault = false) =>
    (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default)
         VALUES ($1,$2,$3,$4) RETURNING id`,
        [tenantId, codigo, nombre, esDefault]
      )
    ).rows[0].id;

  const principal = await bodega("PRIN", "Principal", true);
  const quirofano = await bodega("QUIR", "Quirófano");

  const productoId = (
    await pool.query<{ id: string }>(
      `INSERT INTO inv_productos (tenant_id, codigo, nombre, unidad_base, linea_negocio)
       VALUES ($1,'P-1','Amoxicilina 500 mg','tableta','farmacia') RETURNING id`,
      [tenantId]
    )
  ).rows[0].id;

  /** Deja los lotes como los quiere cada escenario. */
  const prepararLotes = async () => {
    await pool.query(`DELETE FROM inv_lotes WHERE producto_id = $1`, [productoId]);
    // DOS LOTES CON VENCIMIENTOS DISTINTOS, y el que vence antes creado
    // DESPUÉS: así, si alguien ordenara por fecha de creación en vez de
    // por vencimiento, el resultado cambiaría y esta prueba lo vería.
    await pool.query(
      `INSERT INTO inv_lotes (tenant_id, producto_id, bodega_id, numero, vencimiento, costo_unitario, cantidad)
       VALUES ($1,$2,$3,'LOTE-LEJANO','2027-12-31', 100, 10)`,
      [tenantId, productoId, principal]
    );
    await pool.query(
      `INSERT INTO inv_lotes (tenant_id, producto_id, bodega_id, numero, vencimiento, costo_unitario, cantidad)
       VALUES ($1,$2,$3,'LOTE-PROXIMO','2027-01-31', 100, 4)`,
      [tenantId, productoId, principal]
    );
  };
  await prepararLotes();

  try {
    const inv = await crearInvitacion(
      pool,
      tenantId,
      `${PREFIJO} clínica`,
      null,
      CORREO,
      "Administración de prueba",
      ["admin_clinica"]
    );
    if (!inv.ok) throw new Error(`no se pudo invitar: ${inv.motivo}`);
    const aceptar = await fetch(`${API}/invitaciones/${inv.invitacion.token}/aceptar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nombre: "Administración de prueba", password: CLAVE }),
    });
    const cuerpo = (await aceptar.json()) as { access_token?: string; error?: string };
    if (!cuerpo.access_token) throw new Error(`sin token: ${cuerpo.error}`);
    const auth = { Authorization: `Bearer ${cuerpo.access_token}` };
    const json = { ...auth, "Content-Type": "application/json" };

    const impacto = async (q: Record<string, string>): Promise<Impacto> => {
      const r = await fetch(`${API}/inventario/impacto?${new URLSearchParams(q).toString()}`, {
        headers: auth,
      });
      return (await r.json()) as Impacto;
    };

    const existencia = async (bodegaId: string) =>
      Number(
        (
          await pool.query<{ n: string }>(
            `SELECT COALESCE(sum(cantidad),0)::text AS n FROM inv_lotes
              WHERE producto_id = $1 AND bodega_id = $2`,
            [productoId, bodegaId]
          )
        ).rows[0].n
      );

    // ---------------------------------------------------------------
    // 1. LA LISTA DE LOS SIETE ES UNA SOLA
    // ---------------------------------------------------------------
    const pantalla = front("pages/inventario/MovimientosInventario.tsx");
    const enPantalla = MOVIMIENTOS_MANUALES.filter((m) => pantalla.includes(`clave: "${m}"`));
    assert(
      enPantalla.length === 7,
      "la pantalla ofrece los siete movimientos que el backend reconoce",
      `${enPantalla.length}: ${enPantalla.join(", ")}`
    );
    const rechazado = await impacto({
      movimiento: "venta",
      productoId,
      bodegaId: principal,
      cantidadBase: "1",
    });
    assert(
      !!rechazado.error,
      "un movimiento que NO es manual se rechaza (la venta no se registra a mano)",
      rechazado.error
    );

    // ---------------------------------------------------------------
    // 2. EL FEFO ANUNCIADO ES EL QUE SE USA
    // ---------------------------------------------------------------
    // 6 tabletas con 4 en el lote próximo y 10 en el lejano: tiene que
    // repartir 4 + 2, en ese orden.
    const previo = await impacto({
      movimiento: "merma",
      productoId,
      bodegaId: principal,
      cantidadBase: "6",
    });
    assert(
      previo.lotes.length === 2 &&
        previo.lotes[0].numero === "LOTE-PROXIMO" &&
        previo.lotes[0].cantidad === 4 &&
        previo.lotes[1].numero === "LOTE-LEJANO" &&
        previo.lotes[1].cantidad === 2,
      "el panel anuncia FEFO: primero el que vence antes, y reparte lo que falta",
      previo.lotes.map((l) => `${l.numero}:${l.cantidad}`).join(" + ")
    );
    assert(
      previo.bodegas[0].antes === 14 && previo.bodegas[0].despues === 8,
      "y la existencia antes y después de esa bodega",
      `${previo.bodegas[0].antes} → ${previo.bodegas[0].despues}`
    );
    assert(
      previo.valor === 600,
      "el valor del movimiento, al costo del lote (6 × 100)",
      previo.valor
    );

    const merma = await fetch(`${API}/inventario/movimientos`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        tipo: "merma",
        productoId,
        bodegaId: principal,
        cantidadBase: "6",
        motivo: "rotura",
      }),
    });
    const hechos = (await merma.json()) as { movimientos: Array<{ loteNumero: string; cantidadBase: string }> };
    assert(merma.status === 201, "la merma se registra", `HTTP ${merma.status}`);
    const usados = hechos.movimientos.map((m) => `${m.loteNumero}:${Number(m.cantidadBase)}`);
    const anunciados = previo.lotes.map((l) => `${l.numero}:${l.cantidad}`);
    assert(
      JSON.stringify(usados) === JSON.stringify(anunciados),
      "LO QUE EL SERVIDOR USÓ ES EXACTAMENTE LO QUE EL PANEL ANUNCIÓ",
      `anunciado ${anunciados.join(" + ")} / usado ${usados.join(" + ")}`
    );
    assert((await existencia(principal)) === 8, "y la existencia quedó en 8");

    // ---------------------------------------------------------------
    // 3. LOS OTROS TRES MOVIMIENTOS DE SALIDA
    // ---------------------------------------------------------------
    for (const tipo of ["consumo_interno", "vencimiento", "devolucion_proveedor"]) {
      const r = await fetch(`${API}/inventario/movimientos`, {
        method: "POST",
        headers: json,
        body: JSON.stringify({
          tipo,
          productoId,
          bodegaId: principal,
          cantidadBase: "1",
          motivo: "perdida",
        }),
      });
      const fila = await pool.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM inv_movimientos
          WHERE tenant_id = $1 AND tipo = $2 AND producto_id = $3`,
        [tenantId, tipo, productoId]
      );
      assert(
        r.status === 201 && fila.rows[0].n === "1",
        `«${tipo}» se registra y queda su movimiento en la base`,
        `HTTP ${r.status}, ${fila.rows[0].n} fila(s)`
      );
    }
    assert((await existencia(principal)) === 5, "las tres salidas de 1 bajaron la existencia a 5");

    // ---------------------------------------------------------------
    // 4. EL TRASLADO: DOS BODEGAS EN EL PANEL, DOS MOVIMIENTOS LIGADOS
    // ---------------------------------------------------------------
    const previoTraslado = await impacto({
      movimiento: "traslado",
      productoId,
      bodegaId: principal,
      bodegaDestinoId: quirofano,
      cantidadBase: "2",
    });
    const origen = previoTraslado.bodegas.find((b) => b.papel === "origen");
    const destino = previoTraslado.bodegas.find((b) => b.papel === "destino");
    assert(
      origen?.antes === 5 &&
        origen?.despues === 3 &&
        destino?.antes === 0 &&
        destino?.despues === 2,
      "el traslado muestra LAS DOS bodegas: una baja y la otra sube",
      `${origen?.antes}→${origen?.despues} / ${destino?.antes}→${destino?.despues}`
    );

    const traslado = await fetch(`${API}/inventario/traslados`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        productoId,
        bodegaOrigenId: principal,
        bodegaDestinoId: quirofano,
        cantidadBase: "2",
      }),
    });
    assert(traslado.status === 201, "el traslado se registra", `HTTP ${traslado.status}`);
    const par = await pool.query<{ tipo: string; par: string | null }>(
      `SELECT tipo, movimiento_par_id::text AS par FROM inv_movimientos
        WHERE tenant_id = $1 AND tipo LIKE 'traslado%' ORDER BY tipo`,
      [tenantId]
    );
    assert(
      par.rows.length === 2 &&
        par.rows[0].tipo === "traslado_entrante" &&
        par.rows[1].tipo === "traslado_saliente" &&
        par.rows.every((f) => f.par !== null),
      "y deja los dos movimientos LIGADOS entre sí, como antes del rediseño",
      par.rows.map((f) => `${f.tipo}${f.par ? "↔" : "✗"}`).join(" ")
    );
    assert(
      (await existencia(principal)) === 3 && (await existencia(quirofano)) === 2,
      "las dos existencias quedaron como el panel dijo"
    );

    // ---------------------------------------------------------------
    // 5. EL AJUSTE: EL AVISO DEL UMBRAL, ANTES
    // ---------------------------------------------------------------
    // Umbral 1 000; costo 100. Diez tabletas valen 1 000 —exactamente el
    // umbral— y once lo pasan.
    const justo = await impacto({
      movimiento: "ajuste_negativo",
      productoId,
      bodegaId: principal,
      cantidadBase: "10",
    });
    assert(
      justo.umbral === 1000 && justo.valor === 1000 && justo.requiereAprobacion === false,
      "un ajuste EXACTAMENTE igual al umbral no requiere aprobación (la comparación es estricta)",
      `valor ${justo.valor} / umbral ${justo.umbral} / ${justo.requiereAprobacion}`
    );
    const pasa = await impacto({
      movimiento: "ajuste_negativo",
      productoId,
      bodegaId: principal,
      cantidadBase: "11",
    });
    assert(
      pasa.requiereAprobacion === true,
      "uno por encima del umbral se avisa ANTES de enviarlo",
      `valor ${pasa.valor} / umbral ${pasa.umbral}`
    );

    // Y AL ENVIARLO, EL SERVIDOR DICE LO MISMO. Las dos mitades: sin
    // esto, el panel podría avisar bien y el servidor decidir distinto.
    const ajuste = await fetch(`${API}/inventario/ajustes`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        tipo: "negativo",
        motivo: "diferencia_conteo",
        lineas: [{ productoId, bodegaId: principal, cantidadBase: "11" }],
      }),
    });
    const resultado = (await ajuste.json()) as {
      estado: string;
      requiereAprobacion: boolean;
      valor: string;
      umbral: string;
    };
    assert(
      resultado.requiereAprobacion === pasa.requiereAprobacion &&
        Number(resultado.valor) === pasa.valor &&
        Number(resultado.umbral) === pasa.umbral,
      "el servidor decide con el MISMO valor y el MISMO umbral que anunció el panel",
      `${resultado.valor}/${resultado.umbral} contra ${pasa.valor}/${pasa.umbral}`
    );
    assert(
      resultado.estado === "pendiente" && (await existencia(principal)) === 3,
      "el ajuste pendiente NO movió stock",
      `${resultado.estado}, existencia ${await existencia(principal)}`
    );

    // EL AJUSTE POSITIVO, que sí entra stock y por eso no muestra lotes.
    const positivo = await impacto({
      movimiento: "ajuste_positivo",
      productoId,
      bodegaId: principal,
      cantidadBase: "5",
    });
    assert(
      positivo.direccion === "entrada" &&
        positivo.lotes.length === 0 &&
        positivo.bodegas[0].despues === 8,
      "el ajuste positivo suma y no anuncia lotes de salida",
      `${positivo.direccion}, ${positivo.lotes.length} lotes, →${positivo.bodegas[0].despues}`
    );

    // ---------------------------------------------------------------
    // 6. EL AVISO DE QUEDAR EN NEGATIVO
    // ---------------------------------------------------------------
    const negativo = await impacto({
      movimiento: "merma",
      productoId,
      bodegaId: principal,
      cantidadBase: "50",
    });
    assert(
      negativo.dejaNegativo === true && negativo.faltante === 47,
      "pedir más de lo que hay avisa que queda en negativo y cuánto falta",
      `negativo=${negativo.dejaNegativo}, faltan ${negativo.faltante}`
    );
    // Y QUE EL SERVIDOR LO RECHACE DE VERDAD: el aviso no sirve de nada
    // si el registro pasa igual.
    const rechazo = await fetch(`${API}/inventario/movimientos`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        tipo: "merma",
        productoId,
        bodegaId: principal,
        cantidadBase: "50",
        motivo: "rotura",
      }),
    });
    assert(
      rechazo.status >= 400,
      "y el servidor lo rechaza, porque el producto no permite stock negativo",
      `HTTP ${rechazo.status}`
    );

    // ---------------------------------------------------------------
    // 7. LO QUE SE LEE DE LA PANTALLA
    // ---------------------------------------------------------------
    // LOS ENLACES QUE YA EXISTÍAN. Un enlace del menú del catálogo que
    // deje de preseleccionar manda a la persona a buscar el producto
    // otra vez, que es el defecto que esos enlaces vinieron a evitar.
    for (const trozo of ['params.get("tipo")', 'accion === "traslado"', 'accion === "ajuste"', 'accion === "movimiento"', 'params.get("producto")']) {
      assert(pantalla.includes(trozo), `la pantalla sigue entendiendo ${trozo}`);
    }
    assert(
      pantalla.includes('parametro="ver"') && pantalla.includes('clave: "aprobaciones"'),
      "«?ver=aprobaciones» abre la pestaña de pendientes (la pestaña vive en ese parámetro)"
    );

    // UN SOLO FORMULARIO: las tres tarjetas con sus tres estados
    // paralelos ya no están.
    assert(
      !/const \[tProducto/.test(pantalla) && !/const \[aProducto/.test(pantalla),
      "ya no hay tres estados paralelos de producto (uno por tarjeta)"
    );
    // UN SOLO ELEGIDOR DE PRODUCTO, CUALQUIERA SEA EL COMPONENTE.
    //
    // Esto contaba `name="mov-producto"` y esperaba uno. El 8 de
    // diciembre el `<Select>` paso a ser `<ElegirProducto>` --el selector
    // con buscador, porque Medicavet tiene 1 409 productos y una lista
    // desplegable no sirve-- y el literal desaparecio: la asercion
    // acusaba cero.
    //
    // La propiedad que importa es «hay UNO, no tres», no «se llama asi».
    // Se cuentan las dos formas, porque el dia que otra pantalla vuelva a
    // un `<Select>` con su `name` tiene que seguir valiendo.
    const elegidoresDeProducto =
      (pantalla.match(/name="mov-producto"/g) ?? []).length +
      (pantalla.match(/<ElegirProducto/g) ?? []).length;
    assert(
      elegidoresDeProducto === 1,
      "hay UN elegidor de producto en la pantalla, no tres",
      elegidoresDeProducto
    );

    // EL SELECTOR, EN SUS DOS FORMAS.
    assert(
      /hidden[^"]*md:grid/.test(pantalla) && /md:hidden/.test(pantalla),
      "en pantalla ancha son tarjetas y en angosta un desplegable"
    );

    // LA PANTALLA NO CALCULA NI EL UMBRAL NI EL FEFO.
    assert(
      !/valor\s*>\s*umbral|umbral\s*<\s*valor/.test(pantalla),
      "la pantalla no compara el valor con el umbral por su cuenta: eso lo dice el backend"
    );

    // EL VOSEO, QUE ERA UN DEFECTO DECLARADO.
    const voseo = ["pages/inventario/MovimientosInventario.tsx"].filter((f) =>
      /Decí cuál/.test(front(f))
    );
    assert(voseo.length === 0, "la etiqueta en voseo «Decí cuál» ya no está", voseo.join(", ") || "ninguna");
    assert(pantalla.includes('label="Indique cuál"'), "y dice «Indique cuál», en usted");
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(ok ? "\nTodo OK." : "\nHAY FALLOS.");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
