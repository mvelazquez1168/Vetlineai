// CAJA, INVENTARIO Y FACTURACIÓN LISTOS PARA ENERO — punto 24 de la
// cola del 03/12.
//
//   docker compose exec backend npx ts-node src/scripts/verificar_punto24.ts
//
// SIN --transpile-only. Entra en `antes-del-despliegue`.
//
// LO QUE SE VERIFICA, con los criterios del prompt:
//
//   §1 arqueo ciego
//     1. apagado por omisión: el cierre de hoy no cambia para nadie;
//     2. encendido, el esperado NO SALE del servidor —no es que la
//        pantalla lo esconda: no viaja—;
//     3. al confirmar, lo declarado queda sellado con su hora;
//     4. un cierre con un declarado distinto del sellado SE NIEGA;
//     5. una diferencia sobre el umbral deja el cierre PENDIENTE;
//     6. reabrir el conteo borra el sello y deja contar otra vez.
//
//   §2 toma inicial y planilla
//     7. sin motivo no se abre;
//     8. una sola por bodega;
//     9. su ajuste cierra con el motivo `toma_inicial`, no con
//        `diferencia_conteo` —si no, la toma inicial de Medicavet sería
//        la peor merma del año—;
//    10. la planilla se descarga y se vuelve a cargar: lo bien escrito
//        se anota, lo ilegible se RECHAZA CON SU NÚMERO DE FILA y nada
//        se adivina.
//
//   §3 facturación
//    11. la lista de verificación distingue lo nuestro de lo que trae la
//        clínica, y no emite nada;
//    12. una tarifa distinta de la que sugiere su CABYS aparece en la
//        cola y la corrección en bloque la arregla;
//    13. confirmar un precio revisado mueve LAS DOS fuentes del mismo
//        hecho: la marca del servicio y su fila de la cola.
//
// POR LA BASE Y NO POR HTTP: son reglas de dominio. Los permisos de las
// rutas los cubre `acceso-por-rol`, con usuarios reales de Keycloak.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { guardarPolitica } from "../clinica/politicas";
import { abrirSesion, cerrarSesion, esperadoDeSesion } from "../ventas/caja";
import {
  confirmarConteo,
  conteoConfirmado,
  hayQueEsconderElEsperado,
  queContar,
  reabrirConteo,
} from "../ventas/arqueoCiego";
import { abrirConteo, anotarConteo, cerrarConteo } from "../inventario/conteos";
import {
  COLUMNAS_DE_LA_PLANILLA,
  cargarPlanillaDeConteo,
  filasDelConteo,
  planillaDeConteo,
} from "../inventario/planillaDeConteo";
import { aExcel } from "../exportacion/tabla";
import {
  aceptarTarifasSugeridas,
  confirmarPreciosRevisados,
  listaParaEmitir,
  preciosPorRevisar,
  tarifasQueNoCuadran,
} from "../facturacion/listaParaEmitir";

const PREFIJO = "probe-p24";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total++;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/** Corre algo que DEBE fallar, y devuelve el mensaje del fallo. */
async function debeFallar(fn: () => Promise<unknown>): Promise<string | null> {
  try {
    await fn();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

async function limpiar() {
  const t = await pool.query<{ id: string }>(`SELECT id FROM tenants WHERE nombre LIKE $1`, [
    `${PREFIJO}%`,
  ]);
  for (const { id } of t.rows) {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      // Las líneas del conteo y del arqueo apuntan a productos y lotes
      // con ON DELETE RESTRICT: la cascada del tenant choca con ellas.
      await c.query(
        `DELETE FROM inv_conteo_lineas WHERE conteo_id IN
           (SELECT id FROM inv_conteos WHERE tenant_id = $1)`,
        [id]
      );
      await c.query(`DELETE FROM inv_conteos WHERE tenant_id = $1`, [id]);
      // EL ARQUEO DE UNA SESIÓN CERRADA ES INMUTABLE —el trigger
      // `vta_arqueo_inmutable` lo impone, y es su razón de ser—. Para la
      // limpieza se desactiva y se vuelve a activar en la misma
      // transacción, igual que con el libro de controlados.
      await c.query(`ALTER TABLE vta_arqueo_lineas DISABLE TRIGGER USER`);
      await c.query(`DELETE FROM vta_arqueo_lineas WHERE tenant_id = $1`, [id]);
      await c.query(`ALTER TABLE vta_arqueo_lineas ENABLE TRIGGER USER`);
      await c.query(`DELETE FROM vta_arqueo_denominaciones WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM mig_pendientes WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM tenants WHERE id = $1`, [id]);
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }
}

interface Clinica {
  tenantId: string;
  persona: string;
  caja: string;
  bodega: string;
  producto: string;
  lote: string;
}

async function clinicaDePrueba(sufijo: string): Promise<Clinica> {
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-${sufijo}`, `${PREFIJO}-${sufijo}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["inventario", "ventas", "facturacion"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }

  return conAlcanceTenant(tenantId, async (db) => {
    const persona = (
      await db.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, es_medico, es_admin_clinica, password_hash)
         VALUES ($1,'Cajera de prueba',$2,false,true,'x') RETURNING id`,
        [tenantId, `${PREFIJO}-${sufijo}-caja@probe.test`]
      )
    ).rows[0].id;

    const bodega = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default)
         VALUES ($1,'PPAL','Bodega principal',true) RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;

    // La caja vive EN una bodega: lo que se vende de mostrador sale de
    // ahí. Por eso se crea después de la bodega y no antes.
    const caja = (
      await db.query<{ id: string }>(
        `INSERT INTO vta_cajas (tenant_id, nombre, bodega_id, terminal)
         VALUES ($1,'Caja 1',$2,'00001') RETURNING id`,
        [tenantId, bodega]
      )
    ).rows[0].id;

    const producto = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_productos (tenant_id, codigo, nombre, unidad_base, linea_negocio)
         VALUES ($1,$2,'Comprimido de prueba','unidad','farmacia') RETURNING id`,
        [tenantId, `P24-${sufijo}`]
      )
    ).rows[0].id;

    const lote = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_lotes (tenant_id, producto_id, bodega_id, numero, vencimiento,
                                costo_unitario, cantidad)
         VALUES ($1,$2,$3,'L-1','2028-01-31', 500, 40) RETURNING id`,
        [tenantId, producto, bodega]
      )
    ).rows[0].id;

    return { tenantId, persona, caja, bodega, producto, lote };
  });
}

async function main() {
  await exigirEntornoDeDesarrollo("verificar_punto24");
  await limpiar();

  try {
    const c = await clinicaDePrueba("uno");

    // =================================================================
    // §1 — EL ARQUEO CIEGO
    // =================================================================
    await conAlcanceTenant(c.tenantId, async (db) => {
      console.log("\n--- §1 arqueo ciego ---");

      const s1 = await abrirSesion(db, c.tenantId, {
        cajaId: c.caja,
        fondoCrc: 10000,
        personaId: c.persona,
      });

      // 1. APAGADO POR OMISIÓN. Es la aserción que protege a las
      //    clínicas que ya cierran caja hoy: desplegar esto no les
      //    cambia el cierre.
      const sesionCruda = async (id: string) =>
        (
          await db.query<{ estado: string; conteo_confirmado_en: string | null }>(
            `SELECT estado, conteo_confirmado_en::text FROM vta_sesiones_caja WHERE id = $1`,
            [id]
          )
        ).rows[0];

      assert(
        (await hayQueEsconderElEsperado(db, c.tenantId, await sesionCruda(s1.id))) === false,
        "con la política en su valor de omisión, el esperado se sigue viendo"
      );
      assert((await queContar(db, c.tenantId, s1.id)).ciego === false, "y el conteo no es a ciegas");

      // 2. ENCENDIDA: el esperado no viaja.
      await guardarPolitica(db, c.tenantId, {
        clave: "arqueo.ciego",
        valor: "true",
        personaId: c.persona,
      });
      assert(
        (await hayQueEsconderElEsperado(db, c.tenantId, await sesionCruda(s1.id))) === true,
        "encendida, el servidor esconde el esperado de una sesión abierta sin conteo"
      );
      const qc = await queContar(db, c.tenantId, s1.id);
      assert(qc.ciego && qc.conteoConfirmado === false, "«qué contar» dice que es a ciegas", qc.ciego);
      assert(
        qc.aContar.length > 0 &&
          qc.aContar.every((l) => !Object.prototype.hasOwnProperty.call(l, "esperado")),
        "y lista los medios SIN el monto",
        qc.aContar
      );

      // 3. CONFIRMAR SELLA LO DECLARADO, con su hora, antes de devolver
      //    la comparación.
      const comp = await confirmarConteo(db, c.tenantId, s1.id, {
        lineas: [{ medio: "efectivo", moneda: "CRC", declarado: 9000 }],
        personaId: c.persona,
      });
      assert(
        comp.lineas.some((l) => l.medio === "efectivo" && l.esperado === 10000 && l.declarado === 9000),
        "la comparación aparece recién al confirmar",
        comp.lineas
      );
      assert(comp.pideMotivo === true, "y pide el motivo de la diferencia");
      const sello = await db.query<{ declarado: string; declarado_en: string | null }>(
        `SELECT declarado::text, declarado_en::text FROM vta_arqueo_lineas
          WHERE sesion_id = $1 AND medio = 'efectivo'`,
        [s1.id]
      );
      assert(
        sello.rows[0]?.declarado === "9000.00" && sello.rows[0].declarado_en !== null,
        "lo declarado quedó escrito con su hora",
        sello.rows[0]
      );
      assert(
        (await queContar(db, c.tenantId, s1.id)).conteoConfirmado === true,
        "y desde acá el conteo está confirmado"
      );
      assert(
        (await hayQueEsconderElEsperado(db, c.tenantId, await sesionCruda(s1.id))) === false,
        "con el conteo confirmado el esperado ya se puede ver"
      );

      // Confirmar dos veces no es contar dos veces.
      const dos = await debeFallar(() =>
        confirmarConteo(db, c.tenantId, s1.id, {
          lineas: [{ medio: "efectivo", moneda: "CRC", declarado: 10000 }],
          personaId: c.persona,
        })
      );
      assert(
        dos !== null && dos.includes("ya se confirmó"),
        "un segundo conteo sobre la misma sesión se niega",
        dos
      );

      // 4. EL CIERRE SE NIEGA SI EL DECLARADO CAMBIÓ. Es la razón de ser
      //    de todo esto: sin esta negativa, alguien contaría, vería el
      //    esperado y «corregiría» su conteo para que cuadre.
      const cambiado = await debeFallar(() =>
        cerrarSesion(db, c.tenantId, s1.id, {
          lineas: [{ medio: "efectivo", moneda: "CRC", declarado: 10000 }],
          personaId: c.persona,
        })
      );
      assert(
        cambiado !== null && cambiado.includes("no se cambia después de ver el esperado"),
        "cerrar con un declarado distinto del sellado SE NIEGA",
        cambiado
      );

      // 5. LA DIFERENCIA SOBRE EL UMBRAL DEJA EL CIERRE PENDIENTE. El
      //    umbral de omisión son ₡2 000 y la diferencia es de ₡1 000:
      //    hay que bajarlo para ver la guarda fallar de verdad.
      await guardarPolitica(db, c.tenantId, {
        clave: "arqueo.umbral_diferencia",
        valor: "100",
        personaId: c.persona,
      });
      const r1 = await cerrarSesion(db, c.tenantId, s1.id, {
        lineas: [
          {
            medio: "efectivo",
            moneda: "CRC",
            declarado: 9000,
            justificacion: "faltó un billete de ₡1 000",
          },
        ],
        personaId: c.persona,
      });
      assert(
        r1.cerrada === false && r1.diferenciaTotalCrc === 1000,
        "con la diferencia sobre el umbral la caja NO se cierra: queda pendiente de aprobación",
        { cerrada: r1.cerrada, diferencia: r1.diferenciaTotalCrc, umbral: r1.umbral }
      );
      assert(
        (await sesionCruda(s1.id)).estado === "abierta",
        "y la sesión sigue abierta",
        (await sesionCruda(s1.id)).estado
      );

      // 6. REABRIR BORRA EL SELLO.
      await reabrirConteo(db, c.tenantId, s1.id);
      assert(
        (await conteoConfirmado(db, s1.id)) === null,
        "reabrir el conteo borra el sello: se puede contar otra vez"
      );
      assert(
        (await hayQueEsconderElEsperado(db, c.tenantId, await sesionCruda(s1.id))) === true,
        "y el esperado vuelve a esconderse"
      );
      const lineasTrasReabrir = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM vta_arqueo_lineas WHERE sesion_id = $1`,
        [s1.id]
      );
      assert(
        lineasTrasReabrir.rows[0].n === "0",
        "sin líneas viejas que contaminen el conteo nuevo",
        lineasTrasReabrir.rows[0].n
      );

      // Y ahora un cierre que cuadra, con el conteo confirmado al
      // esperado: tiene que cerrar.
      await confirmarConteo(db, c.tenantId, s1.id, {
        lineas: [{ medio: "efectivo", moneda: "CRC", declarado: 10000 }],
        personaId: c.persona,
      });
      const r2 = await cerrarSesion(db, c.tenantId, s1.id, {
        lineas: [{ medio: "efectivo", moneda: "CRC", declarado: 10000 }],
        personaId: c.persona,
      });
      assert(r2.cerrada === true && r2.diferenciaTotalCrc === 0, "el conteo que cuadra cierra", r2.cerrada);
      assert(
        (await esperadoDeSesion(db, s1.id)).length > 0,
        "y el reporte del cierre sigue pudiendo leer el esperado"
      );
    });

    // =================================================================
    // §2 — LA TOMA INICIAL Y SU PLANILLA
    // =================================================================
    await conAlcanceTenant(c.tenantId, async (db) => {
      console.log("\n--- §2 toma inicial y planilla ---");

      // 7. SIN MOTIVO NO SE ABRE.
      const sinMotivo = await debeFallar(() =>
        abrirConteo(db, c.tenantId, { bodegaId: c.bodega, tipo: "inicial", creadoPor: c.persona })
      );
      assert(
        sinMotivo !== null && sinMotivo.includes("por qué se hace"),
        "una toma inicial sin motivo no se abre",
        sinMotivo
      );

      const inicial = await abrirConteo(db, c.tenantId, {
        bodegaId: c.bodega,
        tipo: "inicial",
        motivo: "Arranque del inventario en el sistema",
        creadoPor: c.persona,
      });
      const guardado = await db.query<{ tipo: string; motivo: string | null }>(
        `SELECT tipo, motivo FROM inv_conteos WHERE id = $1`,
        [inicial.id]
      );
      assert(
        guardado.rows[0].tipo === "inicial" && guardado.rows[0].motivo !== null,
        "con motivo se abre, y el motivo queda en el historial",
        guardado.rows[0]
      );

      // 8. UNA SOLA POR BODEGA.
      const segunda = await debeFallar(() =>
        abrirConteo(db, c.tenantId, {
          bodegaId: c.bodega,
          tipo: "inicial",
          motivo: "otra vez",
          creadoPor: c.persona,
        })
      );
      assert(
        segunda !== null && segunda.includes("toma inicial"),
        "una segunda toma inicial en la misma bodega se niega",
        segunda
      );

      // 10. LA PLANILLA: se descarga, se llena y se vuelve a cargar.
      //
      // Para «llenarla» se escribe un .xlsx con el MISMO escritor que
      // produce la planilla (`aExcel`), así el lector se prueba contra
      // el formato real y no contra uno inventado para el test.
      const planilla = await planillaDeConteo(db, c.tenantId, inicial.id, {
        usuario: "prueba",
      });
      assert(planilla.length > 1000, "la planilla se genera", `${planilla.length} bytes`);

      const filas = await filasDelConteo(db, c.tenantId, inicial.id);
      assert(filas.length === 1, "con una fila por lote del conteo", filas.length);

      const llena = aExcel({
        titulo: "Toma inicial",
        subtitulo: "llena a mano",
        columnas: COLUMNAS_DE_LA_PLANILLA,
        filas: [
          // bien: 37 contados de los 40 que decía el sistema
          { ...filas[0], contado: 37 },
          // una fila cuyo id no es de este conteo
          { ...filas[0], lineaId: "00000000-0000-0000-0000-000000000001", contado: 5 },
          // una fila con un «contado» que no es un número
          { ...filas[0], contado: "como cuatro" },
          // una fila en blanco: no es un error
          { ...filas[0], contado: null },
        ] as unknown as Array<Record<string, unknown>>,
      });

      const carga = await cargarPlanillaDeConteo(db, c.tenantId, inicial.id, llena);
      assert(carga.anotadas === 1, "se anota lo que está bien escrito", carga.anotadas);
      assert(carga.vacias === 1, "una fila sin nada escrito no es un error", carga.vacias);
      assert(
        carga.rechazadas.length === 2 && carga.rechazadas.every((r) => r.fila > 0 && !!r.motivo),
        "y lo ilegible se rechaza CON su número de fila y su motivo",
        carga.rechazadas
      );
      const anotado = await db.query<{ cantidad_contada_base: string | null }>(
        `SELECT cantidad_contada_base::text FROM inv_conteo_lineas WHERE id = $1`,
        [filas[0].lineaId]
      );
      assert(
        Number(anotado.rows[0].cantidad_contada_base) === 37,
        "lo anotado es lo que decía la planilla",
        anotado.rows[0]
      );

      // 9. EL AJUSTE DE LA TOMA INICIAL NO ES UNA MERMA.
      const cierre = await cerrarConteo(db, c.tenantId, inicial.id, c.persona);
      assert(cierre.diferencias.length === 1, "el cierre encuentra la diferencia", cierre.diferencias.length);
      const motivoDelAjuste = await db.query<{ motivo: string }>(
        `SELECT motivo FROM inv_ajustes WHERE conteo_id = $1`,
        [inicial.id]
      );
      assert(
        motivoDelAjuste.rows[0]?.motivo === "toma_inicial",
        "y su ajuste va con el motivo «toma_inicial», no con «diferencia_conteo»: una toma inicial no es la merma del mes",
        motivoDelAjuste.rows[0]
      );

      // YA CERRADA, TAMPOCO SE ABRE OTRA: la existencia de partida se
      // fija una vez. La guarda anterior vio el caso «ya hay una
      // abierta»; esta ve el caso «ya hubo una», que es el que importa
      // en enero.
      const tercera = await debeFallar(() =>
        abrirConteo(db, c.tenantId, {
          bodegaId: c.bodega,
          tipo: "inicial",
          motivo: "y otra vez",
          creadoPor: c.persona,
        })
      );
      assert(
        tercera !== null && tercera.includes("ya tuvo su toma inicial"),
        "con la toma inicial ya cerrada, no se abre otra en esa bodega",
        tercera
      );

      // Y LA BASE LO IMPIDE TAMBIÉN SIN LA APLICACIÓN: el índice parcial
      // de la migración 255 es el que sostiene la regla el día que
      // alguien inserte desde un script.
      //
      // CON SAVEPOINT: un error de la base aborta la transacción entera,
      // y acá la transacción es la del alcance del tenant. Sin esto, la
      // prueba de la guarda rompería todo lo que viene después.
      await db.query("SAVEPOINT saltando_la_app");
      const porLaBase = await debeFallar(() =>
        db.query(
          `INSERT INTO inv_conteos (tenant_id, bodega_id, tipo, motivo, estado, creado_por)
           VALUES ($1,$2,'inicial','salteando la aplicación','abierto',$3)`,
          [c.tenantId, c.bodega, c.persona]
        )
      );
      await db.query("ROLLBACK TO SAVEPOINT saltando_la_app");
      assert(
        porLaBase !== null && porLaBase.includes("idx_inv_conteos_una_inicial_por_bodega"),
        "y el índice de la base la impide incluso salteando la aplicación",
        porLaBase
      );

      // Una toma periódica sigue cerrando como diferencia de conteo: el
      // motivo nuevo no se le contagió al resto.
      const periodico = await abrirConteo(db, c.tenantId, {
        bodegaId: c.bodega,
        tipo: "total",
        creadoPor: c.persona,
      });
      const filasP = await filasDelConteo(db, c.tenantId, periodico.id);
      await anotarConteo(db, periodico.id, filasP[0].lineaId, { cantidad: 30 });
      await cerrarConteo(db, c.tenantId, periodico.id, c.persona);
      const motivoP = await db.query<{ motivo: string }>(
        `SELECT motivo FROM inv_ajustes WHERE conteo_id = $1`,
        [periodico.id]
      );
      assert(
        motivoP.rows[0]?.motivo === "diferencia_conteo",
        "y una toma periódica sigue cerrando como diferencia de conteo",
        motivoP.rows[0]
      );
    });

    // =================================================================
    // §3 — FACTURACIÓN: LA LISTA, LAS TARIFAS Y LOS PRECIOS
    // =================================================================
    await conAlcanceTenant(c.tenantId, async (db) => {
      console.log("\n--- §3 facturación ---");

      // 11. LA LISTA DE VERIFICACIÓN.
      const lista = await listaParaEmitir(db, c.tenantId);
      assert(lista.items.length >= 8, "la lista tiene todos sus puntos", lista.items.length);
      assert(
        lista.puedeEmitir === false,
        "una clínica sin emisor ni llave no puede emitir todavía",
        lista.puedeEmitir
      );
      assert(
        lista.items.some((i) => i.estado === "depende_de_la_clinica"),
        "y distingue lo que depende de la clínica de lo que falta configurar acá"
      );
      assert(
        lista.items.filter((i) => i.estado !== "listo").every((i) => i.comoSeResuelve.length > 0),
        "cada punto que falta dice cómo se resuelve"
      );
      assert(
        lista.resumen.listos + lista.resumen.faltan + lista.resumen.dependenDeLaClinica ===
          lista.items.length,
        "y el resumen cuadra con los puntos",
        lista.resumen
      );

      // 12. UNA TARIFA QUE NO CUADRA CON SU CABYS.
      //
      // Se busca un código del catálogo real cuya tarifa sugerida no sea
      // la 08 (13 %), y se carga un servicio con la 08: así la
      // incoherencia es la del mundo real —un servicio exento cargado
      // como gravado— y no una inventada.
      const cab = await db.query<{ codigo: string; sug: string }>(
        `SELECT codigo, codigo_tarifa_iva_sugerido AS sug FROM fact_cat_cabys
          WHERE codigo_tarifa_iva_sugerido IS NOT NULL
            AND codigo_tarifa_iva_sugerido <> '08'
          LIMIT 1`
      );
      if (!cab.rows[0]) {
        assert(false, "hace falta el catálogo CABYS cargado para probar las tarifas");
      } else {
        const servicio = (
          await db.query<{ id: string }>(
            `INSERT INTO inv_servicios
               (tenant_id, codigo, nombre, linea_negocio, precio, codigo_cabys, codigo_tarifa_iva)
             VALUES ($1,$2,'Servicio con tarifa torcida','consulta', 15000, $3, '08') RETURNING id`,
            [c.tenantId, `SRV-P24-${Date.now() % 100000}`, cab.rows[0].codigo]
          )
        ).rows[0].id;

        const noCuadran = await tarifasQueNoCuadran(db, c.tenantId);
        assert(
          noCuadran.some((t) => t.id === servicio && t.tarifaSugerida === cab.rows[0].sug),
          "un servicio con una tarifa distinta de la que sugiere su CABYS aparece en la cola",
          noCuadran.map((t) => t.nombre)
        );

        const arreglo = await aceptarTarifasSugeridas(db, c.tenantId, [servicio]);
        assert(arreglo.servicios === 1, "aceptar la sugerida corrige en bloque", arreglo);
        const despues = await tarifasQueNoCuadran(db, c.tenantId);
        assert(
          !despues.some((t) => t.id === servicio),
          "y ese servicio sale de la cola",
          despues.length
        );
      }

      // 13. EL PRECIO POR REVISAR: UN HECHO, DOS LUGARES.
      //
      // La marca vive en `inv_servicios.precio_por_revisar` y el
      // recordatorio en la cola `precio_por_revisar` de la migración.
      // Antes del punto 24 se movían por separado: resolver la cola
      // dejaba la marca puesta, y la lista de verificación iba a contar
      // precios por revisar para siempre con la cola vacía.
      const servicio2 = (
        await db.query<{ id: string }>(
          `INSERT INTO inv_servicios
             (tenant_id, codigo, nombre, linea_negocio, precio, precio_por_revisar)
           VALUES ($1,$2,'Servicio con precio promediado','consulta', 12345, true) RETURNING id`,
          [c.tenantId, `SRV-PR-${Date.now() % 100000}`]
        )
      ).rows[0].id;
      const lote = (
        await db.query<{ id: string }>(
          `INSERT INTO mig_lotes (tenant_id, origen_sistema, etapa, modo)
           VALUES ($1,'digital_vet','etapa1','aplicado') RETURNING id`,
          [c.tenantId]
        )
      ).rows[0].id;
      await db.query(
        `INSERT INTO mig_pendientes (tenant_id, lote_id, cola, entidad, origen_id, destino_id,
                                     detalle, estado)
         VALUES ($1,$2,'precio_por_revisar','servicio','prueba',$3,'precio promediado','pendiente')`,
        [c.tenantId, lote, servicio2]
      );

      assert(
        (await preciosPorRevisar(db, c.tenantId)).some((s) => s.id === servicio2),
        "el servicio con precio promediado aparece en «precios por revisar»"
      );

      const confirmados = await confirmarPreciosRevisados(db, c.tenantId, [servicio2], c.persona);
      assert(confirmados === 1, "confirmarlo le quita la marca", confirmados);
      const marca = await db.query<{ por_revisar: boolean; precio: string }>(
        `SELECT precio_por_revisar AS por_revisar, precio::text FROM inv_servicios WHERE id = $1`,
        [servicio2]
      );
      assert(
        marca.rows[0].por_revisar === false && Number(marca.rows[0].precio) === 12345,
        "sin cambiar el precio: confirmar no es corregir",
        marca.rows[0]
      );
      const cola = await db.query<{ estado: string }>(
        `SELECT estado FROM mig_pendientes
          WHERE tenant_id = $1 AND cola = 'precio_por_revisar' AND destino_id = $2`,
        [c.tenantId, servicio2]
      );
      assert(
        cola.rows[0]?.estado === "resuelto",
        "y la fila de la cola se cierra con él: un hecho, un solo estado",
        cola.rows[0]
      );
    });

    // =================================================================
    // AISLAMIENTO: nada de esto se ve desde otra clínica.
    // =================================================================
    const b = await clinicaDePrueba("dos");
    await conAlcanceTenant(b.tenantId, async (db) => {
      console.log("\n--- aislamiento ---");
      assert(
        (await tarifasQueNoCuadran(db, b.tenantId)).length === 0,
        "la clínica vecina no ve ni una tarifa torcida de la primera"
      );
      assert(
        (await preciosPorRevisar(db, b.tenantId)).length === 0,
        "ni un precio por revisar"
      );
      const conteos = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM inv_conteos`
      );
      assert(conteos.rows[0].n === "0", "ni un conteo", conteos.rows[0].n);
      const arqueos = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM vta_arqueo_lineas`
      );
      assert(arqueos.rows[0].n === "0", "ni una línea de arqueo", arqueos.rows[0].n);
    });
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log("\n" + "-".repeat(70));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
