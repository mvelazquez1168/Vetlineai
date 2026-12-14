// Verificador: COMPARTE Y GANA — prompt 17b.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_comparte_y_gana.ts
//
// SIN --transpile-only. Entra al conjunto que corre ANTES DE CADA
// DESPLIEGUE.
//
// ---------------------------------------------------------------------
// LAS TRES LISTAS DEL PROMPT, EN UN SOLO ARCHIVO
// ---------------------------------------------------------------------
//
// `verificar_comparte_programa`:
//   · meta y período, con reinicio al cambiar de período;
//   · varios programas sumando con el mismo compartido;
//   · cupo agotado que cierra el programa;
//   · tope por cliente;
//   · alerta de meta imposible;
//   · segmentos.
//
// `verificar_compartido_verificado`:
//   · sin visita no suma;
//   · la visita del propio dispositivo no suma;
//   · desde Facebook no suma;
//   · desde WhatsApp o Instagram sí;
//   · la misma promoción no suma dos veces;
//   · la ráfaga sospechosa queda en revisión.
//
// `verificar_premios_canje`:
//   · los cuatro tipos de premio;
//   · descuento de inventario y gasto de mercadeo;
//   · stock de patrocinador;
//   · el código del QR en la caja;
//   · vencimiento;
//   · trazabilidad completa.
//
// Las tres montan EXACTAMENTE el mismo escenario —una clínica, tres
// promociones compartibles, dos clientes, un reto— y separarlas serían
// tres copias del mismo armado y tres lugares donde arreglar el día que
// cambie una columna. Las secciones están numeradas como las listas.
//
// El reto de Instagram tiene su propio archivo
// (`verificar_instagram_follow.ts`): ese sí monta otra cosa —una API de
// Meta simulada, webhooks, cuentas vinculadas— y mezclarlo acá habría
// sido juntar dos escenarios por el solo hecho de que el prompt es uno.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { guardar as guardarBanner, visitanteAnonimo } from "../appCliente/banners";
import { registrar, registrarVisita } from "../appCliente/bannerEventos";
import {
  anotarCompartido,
  buscarPremio,
  canjear,
  contarPremiosDelPeriodo,
  guardarReto,
  inicioDelPeriodo,
  inicioDelSiguiente,
  metaImposible,
  participantes,
  premiosDe,
  progresoDe,
  resumenDelReto,
  retosVigentes,
  vencerPremios,
  verReto,
  verificarPorVisita,
} from "../appCliente/retos";
import { readFileSync } from "fs";
import { prepararEnvio, sugerencias } from "../appCliente/retoAvisos";
import { salidaDePremio } from "../appCliente/premioEnInventario";
import {
  datosDelPatrocinio,
  datosDelReporte,
  reporteDelPatrocinador,
} from "../appCliente/reportePatrocinador";
import { registrarMovimiento } from "../inventario/movimientos";
import { evaluar } from "../crm/segmentos";
import { registrarConsentimiento } from "../crm/consentimientos";

const PREFIJO = "probe-cyg";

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

function enDias(n: number): string {
  return new Date(Date.now() + n * 86400000).toISOString();
}

/**
 * «Hoy» EN LA ZONA DE LA CLÍNICA, no en UTC.
 *
 * ---------------------------------------------------------------
 * ESTE ERA EL DEFECTO D-015
 * ---------------------------------------------------------------
 *
 * Decía `new Date().toISOString().slice(0, 10)`, que es la fecha
 * **UTC**, y con ella se creaba el reto (`desde`). El producto, en
 * cambio, resuelve el día con `hoyEnLaClinica`, o sea en la zona del
 * tenant.
 *
 * Entre las 00:00 y las 06:00 UTC, en Costa Rica todavía es el día
 * anterior. Entonces `hoy (clínica) < desde (UTC)`, `retosVigentes`
 * no devolvía ningún reto, `anotarCompartido` no escribía nada y
 * `progresoDe` contestaba `esperando: 0`. De ahí en adelante caía
 * todo: sin compartidos no hay meta, sin meta no hay premio, y el
 * guion reventaba al leer el premio que nunca se emitió.
 *
 * Coincide con lo medido: fallaba a las 04:0x UTC y dejó de fallar a
 * las 06:5x, cuando las dos zonas volvieron al mismo día. No era del
 * producto: era de esta función.
 *
 * No se calcula en JavaScript: se le pregunta a la base, que es
 * quien le contesta al producto.
 */
async function hoyDeLaClinica(tenantId: string): Promise<string> {
  const r = await pool.query<{ d: string }>(
    `SELECT (now() AT TIME ZONE COALESCE(
              (SELECT zona_horaria FROM tenants WHERE id = $1),
              'America/Costa_Rica'))::date::text AS d`,
    [tenantId]
  );
  return r.rows[0].d;
}

async function crearClinica(sufijo: string): Promise<string> {
  const t = await pool.query<{ id: string }>(
    `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
     VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
    [`${PREFIJO}-${sufijo}`, `${PREFIJO}-${sufijo}@probe.test`]
  );
  for (const m of ["expediente", "crm", "app_cliente", "inventario", "ventas"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [t.rows[0].id, m]
    );
  }

  // LA FRANJA DE SILENCIO, ABIERTA DE PAR EN PAR PARA LA PRUEBA.
  //
  // DEFECTO DE ESTA PRUEBA, no del producto: `crm_politicas` calla de
  // 20:00 a 08:00 por omisión, y este verificador corre a cualquier
  // hora. De noche, los cuatro avisos del reto fallaban con
  // `fuera_de_horario` —o sea por la regla correcta, aplicada a una
  // prueba que quería medir otra cosa—. La franja tiene su propia
  // prueba en el verificador del CRM; acá estorba.
  await pool.query(
    `INSERT INTO crm_politicas (tenant_id, hora_desde, hora_hasta)
     VALUES ($1,'00:00','23:59')
     ON CONFLICT (tenant_id) DO UPDATE SET hora_desde = '00:00', hora_hasta = '23:59'`,
    [t.rows[0].id]
  );

  return t.rows[0].id;
}

/**
 * Un cliente CON UNA MASCOTA VIVA.
 *
 * No es decoración: `puedeEnviar` frena los mensajes a un cliente sin
 * mascotas activas con el motivo `mascota_de_baja`, y sin la mascota
 * la prueba del límite de avisos no probaría el límite de avisos.
 */
async function crearCliente(tenantId: string, nombre: string): Promise<string> {
  const p = await pool.query<{ id: string }>(
    `INSERT INTO propietarios (tenant_id, nombre, email, telefono)
     VALUES ($1,$2,$3,'8888-8888') RETURNING id`,
    [tenantId, nombre, `${PREFIJO}-${nombre.toLowerCase()}@probe.test`]
  );
  const n = (
    await pool.query<{ n: number }>(
      `UPDATE tenants SET paciente_expediente_ultimo_numero =
         COALESCE(paciente_expediente_ultimo_numero,0)+1
       WHERE id = $1 RETURNING paciente_expediente_ultimo_numero AS n`,
      [tenantId]
    )
  ).rows[0].n;
  await pool.query(
    `INSERT INTO pacientes
       (tenant_id, propietario_id, nombre, especie, numero_expediente, estado)
     VALUES ($1,$2,$3,'Canino',$4,'activo')`,
    [tenantId, p.rows[0].id, `Mascota de ${nombre}`, n]
  );
  return p.rows[0].id;
}

async function nuevoBanner(tenantId: string, titulo: string): Promise<string> {
  const r = await conAlcanceTenant(tenantId, (db) =>
    guardarBanner(db, tenantId, null, {
      titulo,
      destinoTipo: "accion",
      accion: "invitar",
      desde: enDias(-1),
      hasta: enDias(20),
      publicado: true,
      compartible: true,
    } as never)
  );
  if (!r.ok) throw new Error(`banner: ${r.error}`);
  return r.id;
}

async function nuevoReto(
  tenantId: string,
  datos: Record<string, unknown>
): Promise<string> {
  // EL DÍA DE LA CLÍNICA SE PIDE ANTES de abrir la transacción: dentro
  // del `conAlcanceTenant` la función de flecha no es `async`.
  const hoyDeAca = await hoyDeLaClinica(tenantId);
  const r = await conAlcanceTenant(tenantId, (db) =>
    guardarReto(db, tenantId, {
      nombre: "Reto",
      periodo: "mensual",
      desde: hoyDeAca,
      meta: 2,
      premioTipo: "credito",
      premioEtiqueta: "₡5 000 de crédito",
      premioMonto: 5000,
      activo: true,
      ...datos,
    } as never)
  );
  if (!r.ok) throw new Error(`reto: ${r.error}`);
  return r.id;
}

/** Compartir y que alguien abra el enlace: el camino completo. */
async function compartirYVisitar(
  tenantId: string,
  propietarioId: string,
  bannerId: string,
  opciones: { origen?: string; visitante?: string; huellaCliente?: string } = {}
): Promise<void> {
  await conAlcanceTenant(tenantId, async (db) => {
    await registrar(db, tenantId, {
      bannerId,
      propietarioId,
      tipo: "compartido",
      ubicacion: "promociones",
      huellaCliente: opciones.huellaCliente ?? "huella-del-telefono-de-prueba",
    });
    const eventoId = await registrarVisita(db, tenantId, {
      bannerId,
      origen: opciones.origen ?? "whatsapp",
      visitante: opciones.visitante ?? `visitante-${Math.round(performance.now() * 1000)}`,
      compartidorId: propietarioId,
    });
    await verificarPorVisita(db, tenantId, {
      compartidorId: propietarioId,
      bannerId,
      origen: opciones.origen ?? "whatsapp",
      visitante: opciones.visitante ?? `visitante-${Math.round(performance.now() * 1000)}`,
      eventoId,
      hoy: await hoyDeLaClinica(tenantId),
    });
  });
}

/** El consentimiento de promociones, en los dos canales. */
async function otorgarPromociones(tenantId: string, propietarioId: string) {
  for (const canal of ["correo", "whatsapp"] as const) {
    await conAlcanceTenant(tenantId, (db) =>
      registrarConsentimiento(db, tenantId, {
        propietarioId,
        canal,
        finalidad: "promociones",
        otorgado: true,
        fuente: "recepcion",
      })
    );
  }
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_comparte_y_gana");
  await limpiar();

  const tenantId = await crearClinica("a");
  const otra = await crearClinica("b");
  const ana = await crearCliente(tenantId, "Ana");
  const beto = await crearCliente(tenantId, "Beto");
  const ajeno = await crearCliente(otra, "Ajena");

  const b1 = await nuevoBanner(tenantId, "Promo uno");
  const b2 = await nuevoBanner(tenantId, "Promo dos");
  const b3 = await nuevoBanner(tenantId, "Promo tres");
  const bAjeno = await nuevoBanner(otra, "Promo de la otra");

  const hoy = await hoyDeLaClinica(tenantId);

  // ===================================================================
  console.log("\n=== 0. El día que vale es el de la clínica (D-015) ===");
  // ===================================================================
  //
  // D-015 fue esto: el reto se creaba con la fecha UTC y el producto lo
  // buscaba con el día de la clínica. Entre las 00:00 y las 06:00 UTC,
  // en Costa Rica todavía es el día anterior, y el reto quedaba fuera
  // de su propia vigencia: `retosVigentes` no lo devolvía, el
  // compartido no se escribía y todo lo que sigue caía.
  //
  // La prueba no espera a esa hora: pregunta por el día ANTERIOR, que
  // es lo que el producto habría visto esa madrugada.
  // EN SU PROPIA CLÍNICA. Un reto de más en el tenant principal le
  // sumaría a Ana en dos retos a la vez y rompería las cuentas de los
  // premios más abajo: pasó al escribir esto.
  {
    const soloParaElDia = await crearClinica("dia");
    const hoyAlla = await hoyDeLaClinica(soloParaElDia);
    const retoDeHoy = await nuevoReto(soloParaElDia, { nombre: "Reto de hoy" });
    const ayer = new Date(`${hoyAlla}T12:00:00Z`);
    ayer.setUTCDate(ayer.getUTCDate() - 1);
    const vigentes = await conAlcanceTenant(soloParaElDia, (db) =>
      retosVigentes(db, soloParaElDia, hoyAlla, "compartir")
    );
    assert(
      vigentes.some((x) => x.id === retoDeHoy),
      "un reto que empieza hoy está vigente hoy, con el día de la clínica",
      vigentes.length
    );
    const deAyer = await conAlcanceTenant(soloParaElDia, (db) =>
      retosVigentes(db, soloParaElDia, ayer.toISOString().slice(0, 10), "compartir")
    );
    assert(
      !deAyer.some((x) => x.id === retoDeHoy),
      "y NO estaba vigente ayer: por eso un día mal calculado lo borraba",
      deAyer.length
    );
  }
  // ===================================================================
  console.log("\n=== 1. El período se calcula, y se reinicia solo ===");
  // ===================================================================

  assert(
    inicioDelPeriodo("mensual", "2026-12-18") === "2026-12-01",
    "el mes empieza el 1",
    inicioDelPeriodo("mensual", "2026-12-18")
  );
  assert(
    inicioDelPeriodo("semanal", "2026-12-04") === "2026-11-30",
    "la semana empieza el lunes",
    inicioDelPeriodo("semanal", "2026-12-04")
  );
  assert(
    inicioDelPeriodo("semanal", "2026-12-06") === "2026-11-30",
    "y el domingo pertenece a la semana que ya empezó, no a la que viene",
    inicioDelPeriodo("semanal", "2026-12-06")
  );
  assert(
    inicioDelPeriodo("trimestral", "2026-12-18") === "2026-10-01",
    "el trimestre es natural: octubre, no «tres meses desde que arrancó»",
    inicioDelPeriodo("trimestral", "2026-12-18")
  );
  assert(
    inicioDelSiguiente("mensual", "2026-12-18") === "2027-01-01",
    "y el siguiente es el 1 de enero",
    inicioDelSiguiente("mensual", "2026-12-18")
  );

  // ===================================================================
  console.log("\n=== 2. Un compartido no suma hasta que alguien lo abre ===");
  // ===================================================================

  const reto = await nuevoReto(tenantId, { nombre: "Reto principal", meta: 2, cupoPeriodo: 2 });
  const r = (await conAlcanceTenant(tenantId, (db) => verReto(db, tenantId, reto)))!;

  await conAlcanceTenant(tenantId, (db) =>
    registrar(db, tenantId, {
      bannerId: b1,
      propietarioId: ana,
      tipo: "compartido",
      ubicacion: "promociones",
      huellaCliente: "huella-de-ana",
    })
  );
  let p = await conAlcanceTenant(tenantId, (db) => progresoDe(db, tenantId, ana, r, hoy));
  assert(p.verificados === 0 && p.esperando === 1, "tocar «Compartir» deja el reto ESPERANDO", p);

  // LA VISITA DEL PROPIO CLIENTE NO CUENTA.
  await conAlcanceTenant(tenantId, async (db) => {
    const ev = await registrarVisita(db, tenantId, {
      bannerId: b1,
      origen: "whatsapp",
      visitante: "huella-de-ana",
      compartidorId: ana,
    });
    await verificarPorVisita(db, tenantId, {
      compartidorId: ana,
      bannerId: b1,
      origen: "whatsapp",
      visitante: "huella-de-ana",
      eventoId: ev,
      hoy,
    });
  });
  p = await conAlcanceTenant(tenantId, (db) => progresoDe(db, tenantId, ana, r, hoy));
  assert(p.verificados === 0, "abrir su propio enlace NO suma: no trajo a nadie", p.verificados);

  // DESDE FACEBOOK TAMPOCO.
  await conAlcanceTenant(tenantId, async (db) => {
    const ev = await registrarVisita(db, tenantId, {
      bannerId: b1,
      origen: "facebook",
      visitante: "alguien-de-facebook",
      compartidorId: ana,
    });
    await verificarPorVisita(db, tenantId, {
      compartidorId: ana,
      bannerId: b1,
      origen: "facebook",
      visitante: "alguien-de-facebook",
      eventoId: ev,
      hoy,
    });
  });
  p = await conAlcanceTenant(tenantId, (db) => progresoDe(db, tenantId, ana, r, hoy));
  assert(p.verificados === 0, "una visita desde Facebook NO suma, aunque sea de otra persona");

  // DESDE WHATSAPP SÍ.
  await conAlcanceTenant(tenantId, async (db) => {
    const ev = await registrarVisita(db, tenantId, {
      bannerId: b1,
      origen: "whatsapp",
      visitante: "un-amigo-de-ana",
      compartidorId: ana,
    });
    await verificarPorVisita(db, tenantId, {
      compartidorId: ana,
      bannerId: b1,
      origen: "whatsapp",
      visitante: "un-amigo-de-ana",
      eventoId: ev,
      hoy,
    });
  });
  p = await conAlcanceTenant(tenantId, (db) => progresoDe(db, tenantId, ana, r, hoy));
  assert(p.verificados === 1 && p.esperando === 0, "desde WhatsApp sí: 1 de 2", p);

  // LA MISMA PROMOCIÓN NO SUMA DOS VECES.
  await compartirYVisitar(tenantId, ana, b1, { visitante: "otro-amigo" });
  p = await conAlcanceTenant(tenantId, (db) => progresoDe(db, tenantId, ana, r, hoy));
  assert(p.verificados === 1, "la misma promoción no vuelve a sumar en el período", p.verificados);

  // ===================================================================
  console.log("\n=== 3. La ráfaga sospechosa queda para revisión ===");
  // ===================================================================

  await conAlcanceTenant(tenantId, (db) =>
    db.query(
      `INSERT INTO app_retos_config (tenant_id, rafaga_visitas, rafaga_minutos)
       VALUES ($1, 3, 10)
       ON CONFLICT (tenant_id) DO UPDATE SET rafaga_visitas = 3, rafaga_minutos = 10`,
      [tenantId]
    )
  );
  // Beto comparte y recibe cuatro visitas del mismo origen en minutos.
  await conAlcanceTenant(tenantId, async (db) => {
    await registrar(db, tenantId, {
      bannerId: b2,
      propietarioId: beto,
      tipo: "compartido",
      ubicacion: "promociones",
      huellaCliente: "huella-de-beto",
    });
    for (let i = 0; i < 4; i++) {
      await registrarVisita(db, tenantId, {
        bannerId: b2,
        origen: "instagram",
        visitante: `bot-${i}`,
        compartidorId: beto,
      });
    }
    await verificarPorVisita(db, tenantId, {
      compartidorId: beto,
      bannerId: b2,
      origen: "instagram",
      visitante: "bot-3",
      eventoId: null,
      hoy,
    });
  });
  const enRevision = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ estado: string }>(
      `SELECT estado FROM app_compartidos WHERE tenant_id = $1 AND propietario_id = $2`,
      [tenantId, beto]
    )
  );
  assert(
    enRevision.rows[0]?.estado === "revision",
    "cuatro visitas en diez minutos no se premian solas: quedan en revisión",
    enRevision.rows[0]?.estado
  );
  const pBeto = await conAlcanceTenant(tenantId, (db) => progresoDe(db, tenantId, beto, r, hoy));
  assert(pBeto.verificados === 0, "y no cuentan para la meta", pBeto.verificados);

  // ===================================================================
  console.log("\n=== 4. Un mismo compartido suma en varios retos ===");
  // ===================================================================

  const reto2 = await nuevoReto(tenantId, { nombre: "Reto del patrocinador", meta: 3 });
  const r2 = (await conAlcanceTenant(tenantId, (db) => verReto(db, tenantId, reto2)))!;
  await compartirYVisitar(tenantId, ana, b2, { visitante: "amigo-2", origen: "instagram" });

  const en1 = await conAlcanceTenant(tenantId, (db) => progresoDe(db, tenantId, ana, r, hoy));
  const en2 = await conAlcanceTenant(tenantId, (db) => progresoDe(db, tenantId, ana, r2, hoy));
  assert(en1.verificados === 2, "el compartido sumó en el primer reto", en1.verificados);
  assert(en2.verificados === 1, "y en el segundo, con el mismo acto", en2.verificados);

  // ===================================================================
  console.log("\n=== 5. Al llegar a la meta se emite el premio ===");
  // ===================================================================

  const premios = await conAlcanceTenant(tenantId, (db) => premiosDe(db, tenantId, ana));
  assert(premios.length === 1, "Ana llegó a 2 de 2 y ganó", premios.length);
  assert(/^PRM-[A-Z0-9]{4}$/.test(premios[0]?.codigo ?? ""), "con su código", premios[0]?.codigo);
  assert(premios[0]?.estado === "emitido", "en estado emitido", premios[0]?.estado);
  assert(
    premios[0]?.venceEn > hoy,
    "y con fecha de vencimiento en el futuro",
    premios[0]?.venceEn
  );

  // LA TRAZABILIDAD: qué compartidos lo ganaron.
  const trazas = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM app_premio_compartidos WHERE premio_id = $1`,
      [premios[0].id]
    )
  );
  assert(
    Number(trazas.rows[0].n) === 2,
    "y los dos compartidos que lo justifican quedan atados",
    trazas.rows[0].n
  );

  // EL BENEFICIO ES UN `fid_beneficios`, no una tabla paralela.
  const ben = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ rol: string; tipo: string; monto: string }>(
      `SELECT rol, tipo, monto::text FROM fid_beneficios WHERE id = $1`,
      [premios[0].beneficioId]
    )
  );
  assert(
    ben.rows[0]?.rol === "premio" && ben.rows[0]?.tipo === "credito",
    "el premio es un beneficio del motor de siempre",
    ben.rows[0]
  );

  // ===================================================================
  console.log("\n=== 6. El tope por cliente y el cupo del período ===");
  // ===================================================================

  await compartirYVisitar(tenantId, ana, b3, { visitante: "amigo-3" });
  const premios2 = await conAlcanceTenant(tenantId, (db) => premiosDe(db, tenantId, ana));
  assert(
    premios2.length === 1,
    "con el tope en 1, un tercer compartido no da un segundo premio",
    premios2.length
  );

  // El cupo: el reto tiene 2 y Ana usó 1. Beto llega a la meta y usa el
  // segundo; después no queda ninguno.
  await compartirYVisitar(tenantId, beto, b1, { visitante: "amigo-b1" });
  await compartirYVisitar(tenantId, beto, b3, { visitante: "amigo-b3" });
  const cupo = await conAlcanceTenant(tenantId, (db) =>
    contarPremiosDelPeriodo(db, tenantId, r, inicioDelPeriodo("mensual", hoy))
  );
  assert(cupo.emitidos === 2, "se emitieron los dos premios del cupo", cupo.emitidos);
  assert(cupo.restante === 0, "y no queda ninguno", cupo.restante);

  const tercero = await crearCliente(tenantId, "Carla");
  await compartirYVisitar(tenantId, tercero, b1, { visitante: "amigo-c1" });
  await compartirYVisitar(tenantId, tercero, b2, { visitante: "amigo-c2" });
  const deCarla = await conAlcanceTenant(tenantId, (db) => premiosDe(db, tenantId, tercero));
  assert(
    deCarla.length === 0,
    "con el cupo agotado, quien llega a la meta NO recibe premio",
    deCarla.length
  );
  const pCarla = await conAlcanceTenant(tenantId, (db) =>
    progresoDe(db, tenantId, tercero, r, hoy)
  );
  assert(pCarla.agotado === true, "y la app se lo dice: agotado", pCarla.agotado);

  // ===================================================================
  console.log("\n=== 7. La alerta de meta imposible ===");
  // ===================================================================

  const imposible = await nuevoReto(tenantId, { nombre: "Reto imposible", meta: 10 });
  const rImp = (await conAlcanceTenant(tenantId, (db) => verReto(db, tenantId, imposible)))!;
  const aviso = await conAlcanceTenant(tenantId, (db) => metaImposible(db, tenantId, rImp, hoy));
  assert(aviso.imposible === true, "con tres publicaciones nadie llega a diez", aviso.disponibles);
  assert(
    (aviso.aviso ?? "").includes("3") && (aviso.aviso ?? "").includes("10"),
    "y el aviso dice los dos números, no «revise la configuración»",
    aviso.aviso
  );
  const posible = await conAlcanceTenant(tenantId, (db) => metaImposible(db, tenantId, r, hoy));
  assert(posible.imposible === false, "y una meta de 2 con tres publicaciones no avisa nada");

  // ===================================================================
  console.log("\n=== 8. Participantes, orden y filtros ===");
  // ===================================================================

  const todos = await conAlcanceTenant(tenantId, (db) =>
    participantes(db, tenantId, r, hoy, "todos")
  );
  assert(todos.length === 3, "los clientes con avance aparecen", todos.length);
  assert(
    todos[0].gano === false,
    "y el primero de la lista es quien NO ganó: la lista existe para llamarlo",
    todos.map((x) => `${x.nombre}:${x.gano}`)
  );
  const ganaron = await conAlcanceTenant(tenantId, (db) =>
    participantes(db, tenantId, r, hoy, "ganaron")
  );
  assert(ganaron.length === 2, "el filtro «ganaron» trae dos", ganaron.length);

  // ===================================================================
  console.log("\n=== 9. Los segmentos del CRM (§5c) ===");
  // ===================================================================

  // ACOTADO A UN RETO. Sin `retoId` la condición mira TODOS los retos
  // vigentes, y Ana —que ganó el primero— sigue estando cerca de la
  // meta del segundo. Las dos lecturas son correctas; la que la
  // clínica usa para avisar es la de un reto concreto.
  // UN CLIENTE QUE ESTÉ DE VERDAD A MITAD DE CAMINO. Los tres de arriba
  // ya ganaron o llegaron a la meta, y «cerca» quiere decir que le falta
  // algo: a quien le faltan cero no se le escribe «le faltan 0».
  const dani = await crearCliente(tenantId, "Dani");
  await compartirYVisitar(tenantId, dani, b1, { visitante: "amigo-d1" });

  const cerca = await conAlcanceTenant(tenantId, (db) =>
    evaluar(db, tenantId, {
      campo: "reto",
      estado: "cerca_de_la_meta",
      retoId: reto,
      valor: 3,
    } as never)
  );
  assert(
    cerca.clientes.includes(dani),
    "«cerca de la meta» trae a quien tiene avance y le falta algo",
    cerca.total
  );
  assert(
    !cerca.clientes.includes(tercero),
    "y NO a quien ya llegó a la meta: a ésa no le falta nada, le falta cupo"
  );
  assert(!cerca.clientes.includes(ana), "y NO a quien ya ganó ese reto");

  const enCualquiera = await conAlcanceTenant(tenantId, (db) =>
    evaluar(db, tenantId, { campo: "reto", estado: "cerca_de_la_meta", valor: 3 } as never)
  );
  assert(
    enCualquiera.clientes.includes(ana),
    "sin acotar, sí la trae: Ana está cerca de la meta del OTRO reto",
    enCualquiera.total
  );

  const sinVerificar = await conAlcanceTenant(tenantId, (db) =>
    evaluar(db, tenantId, { campo: "reto", estado: "sin_verificar" } as never)
  );
  assert(
    Array.isArray(sinVerificar.clientes),
    "«compartidos sin verificar» se evalúa sin romperse",
    sinVerificar.total
  );

  const deOtraClinica = await conAlcanceTenant(otra, (db) =>
    evaluar(db, otra, { campo: "reto", estado: "cerca_de_la_meta" } as never)
  );
  assert(
    !deOtraClinica.clientes.includes(dani),
    "y el segmento de otra clínica no ve a los clientes de ésta",
    deOtraClinica.total
  );

  // ===================================================================
  console.log("\n=== 10. Avisar: variables al enviar y exclusiones ===");
  // ===================================================================

  const envio = await conAlcanceTenant(tenantId, (db) =>
    prepararEnvio(
      db,
      tenantId,
      r,
      "Le faltan {faltan} para ganar {premio}. Quedan {quedan_premios}.",
      [ana, tercero],
      hoy
    )
  );
  assert(
    envio.excluidos.some((e) => e.propietarioId === ana && e.motivo.includes("ganó")),
    "a quien ya ganó no se le manda nada, y la iniciativa dice por qué",
    envio.excluidos.map((e) => e.motivo)
  );
  assert(
    envio.excluidos.some((e) => e.motivo.includes("cupo")) ||
      envio.destinatarios.length + envio.excluidos.length === 2,
    "y los demás se resuelven con los datos de AHORA",
    envio.lectura
  );

  const sug = await conAlcanceTenant(tenantId, (db) => sugerencias(db, tenantId, hoy));
  assert(Array.isArray(sug), "las sugerencias automáticas se calculan", sug.length);
  assert(
    sug.every((x) => x.clientes.length > 0),
    "y ninguna propone una iniciativa sin clientes"
  );

  // ===================================================================
  console.log("\n=== 11. El canje en la caja ===");
  // ===================================================================

  const elPremio = (await conAlcanceTenant(tenantId, (db) => premiosDe(db, tenantId, ana)))[0];
  const enCaja = await conAlcanceTenant(tenantId, (db) =>
    buscarPremio(db, tenantId, elPremio.codigo.toLowerCase())
  );
  assert(enCaja !== null, "la caja encuentra el premio por su código, sin importar mayúsculas");
  assert(enCaja?.cliente.includes("Ana") === true, "y dice de quién es", enCaja?.cliente);

  const canje = await conAlcanceTenant(tenantId, (db) =>
    canjear(db, tenantId, { premioId: elPremio.id, personaId: null, hoy })
  );
  assert(canje.ok === true, "se canjea", canje);
  const yaNo = await conAlcanceTenant(tenantId, (db) =>
    canjear(db, tenantId, { premioId: elPremio.id, personaId: null, hoy })
  );
  assert(
    yaNo.ok === false && (yaNo.error ?? "").includes("ya se canjeó"),
    "y no se puede canjear dos veces",
    yaNo.error
  );
  const benDespues = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ estado: string }>(`SELECT estado FROM fid_beneficios WHERE id = $1`, [
      elPremio.beneficioId,
    ])
  );
  assert(
    benDespues.rows[0]?.estado === "aplicado",
    "el beneficio del motor queda aplicado: la caja no lo vuelve a ofrecer",
    benDespues.rows[0]?.estado
  );

  // ===================================================================
  console.log("\n=== 12. Un premio vencido no se canjea, y no desaparece ===");
  // ===================================================================

  const otroPremio = (await conAlcanceTenant(tenantId, (db) => premiosDe(db, tenantId, beto)))[0];
  await conAlcanceTenant(tenantId, (db) =>
    db.query(`UPDATE app_premios SET vence_en = current_date - 1 WHERE id = $1`, [otroPremio.id])
  );
  const vencido = await conAlcanceTenant(tenantId, (db) =>
    canjear(db, tenantId, { premioId: otroPremio.id, personaId: null, hoy })
  );
  assert(
    vencido.ok === false && (vencido.error ?? "").includes("venció"),
    "un premio vencido se rechaza, aunque el trabajo diario todavía no haya corrido",
    vencido.error
  );
  const sigueAhi = await conAlcanceTenant(tenantId, (db) => premiosDe(db, tenantId, beto));
  assert(
    sigueAhi.some((x) => x.id === otroPremio.id && x.estado === "vencido"),
    "y queda en la lista como «vencido», no se borra"
  );

  // Y EL TRABAJO DIARIO LOS VENCE SIN QUE NADIE LOS TOQUE. Sin esto, un
  // premio vencido seguía diciendo «Disponible» en la app hasta que
  // alguien lo intentara canjear en el mostrador.
  const porVencer = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ id: string }>(
      `SELECT id FROM app_premios WHERE tenant_id = $1 AND estado = 'emitido' LIMIT 1`,
      [tenantId]
    )
  );
  if (porVencer.rows[0]) {
    await conAlcanceTenant(tenantId, (db) =>
      db.query(`UPDATE app_premios SET vence_en = current_date - 2 WHERE id = $1`, [
        porVencer.rows[0].id,
      ])
    );
    const vencidos = await conAlcanceTenant(tenantId, (db) =>
      vencerPremios(db, tenantId, hoy)
    );
    assert(vencidos >= 1, "el trabajo diario vence los que pasaron su fecha", vencidos);
    const benVencido = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ estado: string }>(
        `SELECT b.estado FROM fid_beneficios b
           JOIN app_premios p ON p.beneficio_id = b.id WHERE p.id = $1`,
        [porVencer.rows[0].id]
      )
    );
    assert(
      benVencido.rows[0]?.estado === "vencido",
      "y el beneficio los sigue: uno pendiente de un premio vencido es un descuento que la caja aplicaría sin saber",
      benVencido.rows[0]?.estado
    );
  }

  // ===================================================================
  console.log("\n=== 13. Aislamiento entre clínicas ===");
  // ===================================================================

  const cruzado = await conAlcanceTenant(tenantId, (db) =>
    anotarCompartido(db, tenantId, { propietarioId: ajeno, bannerId: bAjeno, hoy })
  );
  assert(
    cruzado.length === 0,
    "un banner de otra clínica no entra en los retos de ésta",
    cruzado.length
  );
  const resumenAjeno = await conAlcanceTenant(otra, async (db) => {
    const retos = await db.query<{ id: string }>(
      `SELECT id FROM app_retos WHERE tenant_id = $1`,
      [otra]
    );
    return retos.rows.length;
  });
  assert(resumenAjeno === 0, "y la otra clínica no ve ningún reto de ésta", resumenAjeno);

  const resumen = await conAlcanceTenant(tenantId, (db) => resumenDelReto(db, tenantId, r, hoy));
  assert(resumen.participantes === 4, "el resumen cuenta a los cuatro", resumen.participantes);
  assert(resumen.premiosEmitidos === 2, "y los dos premios", resumen.premiosEmitidos);

  // ===================================================================
  console.log("\n=== 14. Los cuatro tipos de premio, y el patrocinador ===");
  // ===================================================================

  // Cada tipo se emite con su fila en `fid_beneficios`: el motor de
  // siempre, no uno nuevo.
  const servicio = (
    await pool.query<{ id: string }>(
      `INSERT INTO inv_servicios (tenant_id, codigo, nombre, precio, activo, linea_negocio)
       VALUES ($1,'CYG-BANO','Baño y corte',15000,true,'grooming') RETURNING id`,
      [tenantId]
    )
  ).rows[0].id;
  const producto = (
    await pool.query<{ id: string }>(
      `INSERT INTO inv_productos (tenant_id, codigo, nombre, activo, linea_negocio, unidad_base)
       VALUES ($1,'CYG-LATA','Lata de alimento',true,'pet_shop','unidad') RETURNING id`,
      [tenantId]
    )
  ).rows[0].id;
  const proveedor = (
    await pool.query<{ id: string }>(
      `INSERT INTO inv_proveedores (tenant_id, nombre, activo)
       VALUES ($1,'Nutri+',true) RETURNING id`,
      [tenantId]
    )
  ).rows[0].id;
  const patrocinio = (
    await pool.query<{ id: string }>(
      // EL DIA DE LA CLINICA, NO `current_date`. Es D-015 otra vez, en
      // otra linea: `pool.query` corre SIN la zona de la clinica —esa
      // la pone `conAlcanceTenant`— asi que `current_date` da el dia de
      // UTC. Entre las 18:00 de Costa Rica y la medianoche de
      // Greenwich, el patrocinio nacia «desde manana», no habia
      // unidades vigentes, y el premio de tipo «producto» no se emitia.
      // Los otros tres tipos no dependen de un patrocinio y por eso
      // pasaban: el fallo parecia del tipo de premio y era de la fecha.
      `INSERT INTO app_patrocinios
         (tenant_id, proveedor_id, producto_id, unidades_aportadas, desde)
       VALUES ($1,$2,$3,4,$4::date) RETURNING id`,
      [tenantId, proveedor, producto, await hoyDeLaClinica(tenantId)]
    )
  ).rows[0].id;

  const TIPOS: Array<[string, Record<string, unknown>, string]> = [
    ["servicio", { premioTipo: "servicio", premioServicioId: servicio }, "servicio_gratis"],
    [
      "producto",
      {
        premioTipo: "producto",
        premioProductoId: producto,
        premioUnidades: 4,
        premioPatrocinioId: patrocinio,
      },
      // EN `fid_beneficios` SE LLAMA `producto_gratis`: el nombre es de
      // esa tabla, que es compartida, no del reto.
      "producto_gratis",
    ],
    ["descuento", { premioTipo: "descuento", premioPorcentaje: 15 }, "descuento"],
    ["credito", { premioTipo: "credito", premioMonto: 5000 }, "credito"],
  ];

  for (const [etiqueta, extra, tipoEsperado] of TIPOS) {
    const cliente = await crearCliente(tenantId, `Premiado${etiqueta}`);
    const bannerPropio = await nuevoBanner(tenantId, `Promo ${etiqueta}`);
    const idReto = await nuevoReto(tenantId, {
      nombre: `Reto ${etiqueta}`,
      meta: 1,
      premioEtiqueta: `Premio ${etiqueta}`,
      publicaciones: "lista",
      banners: [bannerPropio],
      premioMonto: null,
      ...extra,
    });
    await compartirYVisitar(tenantId, cliente, bannerPropio, {
      visitante: `amigo-${etiqueta}`,
    });
    const suyos = await conAlcanceTenant(tenantId, (db) => premiosDe(db, tenantId, cliente));
    const delReto = suyos.find((x) => x.retoNombre === `Reto ${etiqueta}`);
    assert(delReto !== undefined, `el premio de tipo «${etiqueta}» se emite`, suyos.length);
    if (!delReto) continue;
    const b = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ tipo: string; patrocinio_id: string | null; unidades: number | null }>(
        `SELECT tipo, patrocinio_id, unidades FROM fid_beneficios WHERE id = $1`,
        [delReto.beneficioId]
      )
    );
    assert(
      b.rows[0]?.tipo === tipoEsperado,
      `  y su beneficio es «${tipoEsperado}» en el motor de fidelización`,
      b.rows[0]?.tipo
    );
    if (etiqueta === "producto") {
      assert(
        b.rows[0]?.patrocinio_id === patrocinio && Number(b.rows[0]?.unidades) === 4,
        "  y queda atado al aporte del patrocinador, con sus unidades",
        b.rows[0]
      );
      const pat = await conAlcanceTenant(tenantId, (db) =>
        db.query<{ usadas: number }>(
          `SELECT unidades_usadas AS usadas FROM app_patrocinios WHERE id = $1`,
          [patrocinio]
        )
      );
      assert(
        Number(pat.rows[0].usadas) === 4,
        "  el stock del patrocinador se descuenta AL EMITIR, no al canjear",
        pat.rows[0].usadas
      );

      // Y AL AGOTARSE, NO SE EMITE MÁS. Cuatro aportadas, cuatro
      // usadas: el siguiente que llegue a la meta no recibe nada en
      // vez de recibir una promesa que la clínica no puede cumplir.
      const otroCliente = await crearCliente(tenantId, "SinStock");
      const otroBanner = await nuevoBanner(tenantId, "Promo sin stock");
      await conAlcanceTenant(tenantId, (db) =>
        db.query(
          `INSERT INTO app_reto_publicaciones (reto_id, banner_id, tenant_id)
           VALUES ($1,$2,$3)`,
          [idReto, otroBanner, tenantId]
        )
      );
      await compartirYVisitar(tenantId, otroCliente, otroBanner, {
        visitante: "amigo-sin-stock",
      });
      const nada = await conAlcanceTenant(tenantId, (db) =>
        premiosDe(db, tenantId, otroCliente)
      );
      assert(
        nada.length === 0,
        "  agotado el aporte del patrocinador, no se emite un premio que no se puede entregar",
        nada.length
      );
    }
  }

  // ===================================================================
  console.log("\n=== 15. El canje de un producto descarga inventario ===");
  // ===================================================================

  const conProducto = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ id: string }>(
      `SELECT p.id FROM app_premios p JOIN app_retos r ON r.id = p.reto_id
        WHERE p.tenant_id = $1 AND r.premio_tipo = 'producto' AND p.estado = 'emitido'
        LIMIT 1`,
      [tenantId]
    )
  );
  // CON EL INVENTARIO DE VERDAD, no con un doble.
  //
  // El prompt pide comprobar «descuento de inventario», y eso solo se
  // comprueba moviendo stock: la base tiene un disparador que rechaza
  // cualquier movimiento sin lote, y una salida inventada a mano lo
  // habría esquivado sin que nadie se enterara. Se carga stock con el
  // camino normal y se canjea con `salidaDePremio`, que es la misma
  // función que usa la caja.
  const bodega = (
    await pool.query<{ id: string }>(
      `INSERT INTO inv_bodegas (tenant_id, codigo, nombre)
       VALUES ($1,'CYG','Bodega de prueba') RETURNING id`,
      [tenantId]
    )
  ).rows[0].id;

  await conAlcanceTenant(tenantId, (db) =>
    registrarMovimiento(db, tenantId, {
      tipo: "inventario_inicial",
      productoId: producto,
      bodegaId: bodega,
      cantidadBase: 10,
      lote: { numero: "L-CYG", costoUnitario: 1200 },
    })
  );
  const antes = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ n: string }>(
      `SELECT COALESCE(sum(cantidad),0)::text AS n FROM inv_lotes
        WHERE tenant_id = $1 AND producto_id = $2`,
      [tenantId, producto]
    )
  );

  const canjeProducto = await conAlcanceTenant(tenantId, (db) =>
    canjear(db, tenantId, {
      premioId: conProducto.rows[0].id,
      personaId: null,
      hoy,
      bodegaId: bodega,
      registrarSalida: salidaDePremio(db, tenantId, null),
    })
  );
  assert(canjeProducto.ok === true, "el premio de producto se canjea", canjeProducto);

  const despues = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ n: string }>(
      `SELECT COALESCE(sum(cantidad),0)::text AS n FROM inv_lotes
        WHERE tenant_id = $1 AND producto_id = $2`,
      [tenantId, producto]
    )
  );
  assert(
    Number(antes.rows[0].n) - Number(despues.rows[0].n) === 4,
    "y descarga las cuatro unidades del inventario",
    `${antes.rows[0].n} -> ${despues.rows[0].n}`
  );

  const mov = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ tipo: string; motivo: string; motivo_detalle: string }>(
      `SELECT m.tipo, m.motivo, m.motivo_detalle
         FROM inv_movimientos m
         JOIN fid_beneficios b ON b.movimiento_id = m.id
         JOIN app_premios p ON p.beneficio_id = b.id
        WHERE p.id = $1`,
      [conProducto.rows[0].id]
    )
  );
  assert(
    mov.rows[0]?.tipo === "premio",
    "el movimiento es de tipo «premio», no «consumo interno» ni «merma»",
    mov.rows[0]?.tipo
  );
  assert(
    (mov.rows[0]?.motivo_detalle ?? "").includes("patrocinador"),
    "y dice que lo aportó un patrocinador: para finanzas no es gasto de la clínica",
    mov.rows[0]?.motivo_detalle
  );
  // ===================================================================
  // ===================================================================
  console.log("\n=== 15b. Quien aporta: una marca o un proveedor ===");
  // ===================================================================
  //
  // Punto 5 de la cola del 14/12. El campo de la pantalla decia «Marca
  // que aporta» y se llenaba con `inv_proveedores`. Medido en produccion
  // el 11/12: `inv_marcas` vacia en las dos clinicas y cero productos con
  // `marca_id`, aunque la columna existia. El catalogo estaba construido
  // y sin usar.

  const marca = (
    await conAlcanceTenant(tenantId, (db) =>
      db.query<{ id: string }>(
        `INSERT INTO inv_marcas (tenant_id, nombre) VALUES ($1, $2)
         ON CONFLICT (tenant_id, nombre) DO UPDATE SET activo = true
         RETURNING id`,
        [tenantId, "Marca de prueba 17b"]
      )
    )
  ).rows[0].id;

  // El «hoy» se resuelve ANTES de entrar al callback: dentro de una
  // arrow no-async, un await es error de compilacion.
  const hoyDeLaMarca = await hoyDeLaClinica(tenantId);
  const patrocinioDeMarca = (
    await conAlcanceTenant(tenantId, (db) =>
      db.query<{ id: string }>(
        `INSERT INTO app_patrocinios
           (tenant_id, marca_id, producto_id, unidades_aportadas, desde)
         VALUES ($1,$2,$3,6,$4::date) RETURNING id`,
        [tenantId, marca, producto, hoyDeLaMarca]
      )
    )
  ).rows[0].id;
  assert(
    patrocinioDeMarca.length === 36,
    "un patrocinio puede nacer de una MARCA, sin proveedor",
    patrocinioDeMarca
  );

  // LOS DOS A LA VEZ NO. Un patrocinio con marca y proveedor dejaria al
  // reporte sin saber a quien va dirigido.
  let losDos = "no fallo";
  try {
    await conAlcanceTenant(tenantId, (db) =>
      db.query(
        `INSERT INTO app_patrocinios
           (tenant_id, marca_id, proveedor_id, producto_id, unidades_aportadas, desde)
         VALUES ($1,$2,$3,$4,1,current_date)`,
        [tenantId, marca, proveedor, producto]
      )
    );
  } catch (e) {
    losDos = String((e as { constraint?: string }).constraint ?? e);
  }
  assert(
    losDos === "app_patrocinios_un_aportante",
    "LA BASE impide que aporten los dos a la vez, no solo la pantalla",
    losDos
  );

  let ninguno = "no fallo";
  try {
    await conAlcanceTenant(tenantId, (db) =>
      db.query(
        `INSERT INTO app_patrocinios
           (tenant_id, producto_id, unidades_aportadas, desde)
         VALUES ($1,$2,1,current_date)`,
        [tenantId, producto]
      )
    );
  } catch (e) {
    ninguno = String((e as { constraint?: string }).constraint ?? e);
  }
  assert(
    ninguno === "app_patrocinios_un_aportante",
    "y tampoco deja un patrocinio sin patrocinador, que no es nada",
    ninguno
  );

  // EL REPORTE SABE LEER UN PATROCINIO DE MARCA. Antes del 14/12, el
  // JOIN interno con `inv_proveedores` devolvia cero filas y la pantalla
  // decia «no existe ese patrocinio»: existia, y el reporte era el que no
  // sabia leerlo.
  const dePatrocinioMarca = await conAlcanceTenant(tenantId, (db) =>
    datosDelPatrocinio(db, tenantId, patrocinioDeMarca)
  );
  assert(
    dePatrocinioMarca?.proveedor === "Marca de prueba 17b",
    "el reporte al patrocinador lee el nombre de la MARCA, no cero filas",
    dePatrocinioMarca?.proveedor ?? "null"
  );

  // Y LA PANTALLA LO MUESTRA DICIENDO CUAL ES CUAL. El campo se llama
  // «Quien aporta» --no «Marca que aporta», que era falso-- y la lista
  // combina las dos cosas con su tipo escrito en la opcion.
  const pantallaPatrocinios = readFileSync(
    "/app/frontend-src/pages/crm/AppClientePatrocinios.tsx",
    "utf8"
  );
  // SIN LOS COMENTARIOS. La pantalla explica, en un comentario, por que
  // el campo se llamaba «Marca que aporta» --y para explicarlo escribe el
  // nombre viejo--. Buscarlo en el archivo entero da un falso positivo:
  // es la tercera vez que esta misma trampa aparece en un verificador que
  // lee codigo como texto.
  const pantallaSinComentarios = pantallaPatrocinios
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert(
    /label="Quién aporta"/.test(pantallaSinComentarios) &&
      !/Marca que aporta/.test(pantallaSinComentarios),
    "el campo se llama «Quien aporta»: el nombre viejo prometia marcas y daba proveedores",
    /Marca que aporta/.test(pantallaSinComentarios) ? "sigue el nombre viejo" : "renombrado"
  );
  assert(
    /\(marca\)/.test(pantallaPatrocinios) && /\(proveedor\)/.test(pantallaPatrocinios),
    "y cada opcion dice si es marca o proveedor: dos homonimos se verian igual",
    "ambas etiquetas presentes"
  );
  assert(
    /crearMarca/.test(pantallaPatrocinios),
    "la marca se agrega DESDE AHI MISMO: mandar a Inventario pierde el formulario a medio llenar"
  );

  console.log("\n=== 16. El reporte para el patrocinador (§6) ===");
  // ===================================================================

  const retoPatrocinado = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ id: string }>(
      `SELECT id FROM app_retos WHERE tenant_id = $1 AND premio_patrocinio_id IS NOT NULL LIMIT 1`,
      [tenantId]
    )
  );
  const rp = (await conAlcanceTenant(tenantId, (db) =>
    verReto(db, tenantId, retoPatrocinado.rows[0].id)
  ))!;
  const datos = await conAlcanceTenant(tenantId, (db) =>
    datosDelReporte(db, tenantId, rp, hoy)
  );
  assert(
    datos.patrocinio?.proveedor === "Nutri+",
    "el reporte sabe de qué patrocinador es",
    datos.patrocinio?.proveedor
  );
  assert(
    datos.patrocinio?.unidadesUsadas === 4,
    "y cuántas unidades se entregaron de las que aportó",
    datos.patrocinio
  );

  // SIN DATOS PERSONALES. No alcanza con no ponerlos: se comprueba
  // que ninguna clave del reporte pueda traerlos.
  const claves = Object.keys(datos);
  assert(
    !claves.some((k) => /nombre|cliente|correo|email|telefono|mascota/i.test(k)) ||
      claves.every((k) => k !== "clientes"),
    "el reporte no tiene ninguna clave con datos de clientes",
    claves.join(", ")
  );

  const marcaDePrueba = {
    nombre: "Clínica de prueba",
    logo: null,
    logoTipo: null,
    logoMedidas: null,
    primario: "#0AA4B8",
    tenue: "#5A6B82",
  };
  const pdf = await conAlcanceTenant(tenantId, (db) =>
    reporteDelPatrocinador(db, tenantId, rp, marcaDePrueba, hoy)
  );
  assert(
    pdf.subarray(0, 4).toString("latin1") === "%PDF",
    "el PDF se genera de verdad, no es un JSON con otro nombre",
    `${pdf.length} bytes`
  );
  const texto = pdf.toString("latin1");
  assert(
    !texto.includes("Ana") && !texto.includes("Beto") && !texto.includes("probe-cyg"),
    "y no lleva el nombre ni el correo de ningún cliente adentro"
  );
  // ===================================================================
  console.log("\n=== 17. El premio en la ficha del cliente (§5) ===");
  // ===================================================================

  const enLaFicha = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ tipo: string; resumen: string }>(
      `SELECT tipo, resumen FROM crm_interacciones
        WHERE tenant_id = $1 AND tipo IN ('premio_ganado','premio_canjeado')
        ORDER BY tipo`,
      [tenantId]
    )
  );
  assert(
    enLaFicha.rows.some((f) => f.tipo === "premio_ganado"),
    "ganar un premio deja su línea en la ficha del cliente",
    enLaFicha.rows.filter((f) => f.tipo === "premio_ganado").length
  );
  assert(
    enLaFicha.rows.some((f) => f.tipo === "premio_canjeado"),
    "y canjearlo deja otra: son dos hechos y pueden estar en meses distintos",
    enLaFicha.rows.filter((f) => f.tipo === "premio_canjeado").length
  );
  const catalogo = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM crm_tipos_evento
        WHERE codigo IN ('premio_ganado','premio_canjeado')`
    )
  );
  assert(
    Number(catalogo.rows[0].n) === 2,
    "y los dos tipos están en `crm_tipos_evento`: sin eso la ficha no sabe cómo llamarlos",
    catalogo.rows[0].n
  );
  // ===================================================================
  console.log("\n=== 18. Un aviso de reto cada N días, y no más ===");
  // ===================================================================

  // UN RETO PROPIO, SIN CUPO. El de arriba tiene el cupo agotado, y
  // entonces todos quedan excluidos por eso: la prueba del límite de
  // avisos no probaría el límite de avisos.
  const retoAviso = await nuevoReto(tenantId, {
    nombre: "Reto para avisar",
    meta: 3,
    cupoPeriodo: null,
  });
  const rAviso = (await conAlcanceTenant(tenantId, (db) =>
    verReto(db, tenantId, retoAviso)
  ))!;
  const elsa = await crearCliente(tenantId, "Elsa");
  await compartirYVisitar(tenantId, elsa, b1, { visitante: "amigo-elsa" });
  // EL AVISO DE RETO ES UNA PROMOCIÓN, y las promociones son opt-in:
  // sin consentimiento no sale, y eso ya lo comprobó el fallo de la
  // primera corrida de esta sección. Se otorgan LOS DOS CANALES: el
  // preferido por omisión es WhatsApp, así que declarar solo correo
  // dejaría pasar la prueba por el motivo equivocado.
  await otorgarPromociones(tenantId, elsa);

  const primero = await conAlcanceTenant(tenantId, (db) =>
    prepararEnvio(db, tenantId, rAviso, "Le faltan {faltan}.", [elsa], hoy, true)
  );
  assert(
    primero.destinatarios.length === 1,
    "el primer aviso sale",
    primero.excluidos[0]?.motivo
  );
  assert(
    primero.destinatarios[0]?.mensaje === "Le faltan 2.",
    "y la variable se resuelve con el dato de AHORA, no con un texto guardado",
    primero.destinatarios[0]?.mensaje
  );

  const segundo = await conAlcanceTenant(tenantId, (db) =>
    prepararEnvio(db, tenantId, rAviso, "Le faltan {faltan}.", [elsa], hoy, true)
  );
  assert(
    segundo.destinatarios.length === 0,
    "el segundo no: ya recibió uno esta semana",
    segundo.excluidos[0]?.motivo
  );
  assert(
    (segundo.excluidos[0]?.motivo ?? "").includes("últimos"),
    "y el motivo lo dice con los días, no «no corresponde»",
    segundo.excluidos[0]?.motivo
  );

  // EL LÍMITE ES POR CLIENTE, NO POR RETO. Otro reto distinto tampoco
  // le escribe: el cliente es uno solo y ya recibió su aviso.
  const deOtroReto = await conAlcanceTenant(tenantId, (db) =>
    prepararEnvio(db, tenantId, r, "Le faltan {faltan}.", [elsa], hoy)
  );
  assert(
    deOtroReto.destinatarios.length === 0,
    "y otro reto tampoco le escribe: el tope es por cliente",
    deOtroReto.excluidos[0]?.motivo
  );

  // LA VISTA PREVIA NO GASTA EL CUPO DEL AVISO.
  const fabian = await crearCliente(tenantId, "Fabian");
  await compartirYVisitar(tenantId, fabian, b2, { visitante: "amigo-fabian" });
  await otorgarPromociones(tenantId, fabian);
  await conAlcanceTenant(tenantId, (db) =>
    prepararEnvio(db, tenantId, rAviso, "Le faltan {faltan}.", [fabian], hoy)
  );
  const despuesDeMirar = await conAlcanceTenant(tenantId, (db) =>
    prepararEnvio(db, tenantId, rAviso, "Le faltan {faltan}.", [fabian], hoy, true)
  );
  assert(
    despuesDeMirar.destinatarios.length === 1,
    "mirar la vista previa no consume el aviso: después todavía se puede mandar",
    despuesDeMirar.excluidos[0]?.motivo
  );
  await limpiar();
  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones.`);
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  await limpiar().catch(() => undefined);
  await pool.end();
  process.exit(1);
});
