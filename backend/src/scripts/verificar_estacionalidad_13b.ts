// Prompt 13b — ventas, estacionalidad y proyección.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_estacionalidad_13b.ts
//
// SIN --transpile-only: con él se tapan los errores de tipo, y en el 06
// y el 08 eso escondió cuatro defectos reales.
//
// ---------------------------------------------------------------------
// LOS PATRONES SEMBRADOS
//
// Un verificador de estadística corriendo sobre datos reales no prueba
// nada: no se sabe qué debería dar. Así que se siembra una clínica
// descartable con CUATRO AÑOS de historia y patrones CONOCIDOS, y se
// comprueba que el módulo los recupere:
//
//   · GROOMING con un pico de diciembre de 1,6 y una tendencia
//     CRECIENTE del 20 % anual;
//   · CONSULTA plana todo el año y con tendencia plana: es el control
//     —si el módulo le encuentra estacionalidad a esto, el método está
//     mal—;
//   · IMAGEN con tendencia DECRECIENTE: tiene que salir con el signo
//     correcto;
//   · VACUNACIÓN alta en época lluviosa (mayo a noviembre), que es el
//     patrón de los antiparasitarios;
//   · un MES ATÍPICO de cierre, que tiene que proponerse y NO excluirse
//     solo;
//   · un QUIEBRE DE NIVEL: a mitad de la historia, el total salta;
//   · una línea con POCA HISTORIA, que tiene que dar «datos
//     insuficientes» y ningún índice.
//
// Y las reglas que no son de estadística pero son del prompt:
//
//   · la serie se reconcilia contra «ingresos» del 12 y la diferencia se
//     explica, no se esconde;
//   · los mínimos de la §5 se respetan;
//   · el backtesting elige el método de menor error;
//   · ningún pronóstico viaja sin rango;
//   · el presupuesto estacionalizado suma la meta anual;
//   · aislamiento entre clínicas.
//
// La clínica se borra al final.
// ---------------------------------------------------------------------

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  descomponerTransaccionTicket,
  estadoDeLaSerie,
  recalcularSerie,
  reconciliacion,
  resumenPor,
  serieMensual,
} from "../estacionalidad/serie";
import {
  atipicosDe,
  efectoDeEventos,
  detectarQuiebres,
  indicesDe,
  mad,
  mediana,
  mesesExcluidos,
  minimos,
  recalcularEstacionalidad,
  seriesAModelar,
} from "../estacionalidad/indices";
import {
  backtest,
  calcularPronostico,
  cuantil,
  guardarPronostico,
  guardarSupuesto,
} from "../estacionalidad/pronostico";
import {
  capacidadPorFranja,
  compraEstacional,
  picosYValles,
  presupuestoEstacionalizado,
  tendenciaPorLinea,
  ventasContraEstacionalidad,
} from "../estacionalidad/diagnosticos";
import { domingoDePascua, eventosDe, sembrarEventosPlataforma } from "../estacionalidad/eventos";

const PREFIJO = "probe-estacionalidad";

// LA HISTORIA ES FIJA Y NO RELATIVA A HOY. Con «hace 48 meses» el
// fixture cambiaría de meses cada vez que corre y una aserción sobre el
// índice de diciembre dependería del día en que se corre el
// verificador. Es el mismo problema no determinista que apareció en el
// 13 con la cadena de clientes unificados.
const ANIO_DESDE = 2022;
const ANIO_HASTA = 2025;
const PERIODO = { desde: `${ANIO_DESDE}-01-01`, hasta: `${ANIO_HASTA}-12-31` };

/** El mes del cierre: agosto de 2024. Atípico sembrado a propósito. */
const MES_CIERRE = "2024-08";

/** El quiebre de nivel: desde julio de 2024 el total salta. */
const MES_QUIEBRE = "2024-07";

let numeroDeCuenta = 700000;
const siguienteNumero = () => ++numeroDeCuenta;

let ok = true;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  // Los eventos de 2033 son de PLATAFORMA: no cuelgan del tenant, así
  // que borrar la clínica de prueba no se los lleva. Se borran acá, o
  // quedarían para siempre en la base de desarrollo.
  await pool.query(`DELETE FROM est_eventos WHERE tenant_id IS NULL AND anio = 2033`);
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

// ---------------------------------------------------------------------
// LOS PATRONES, COMO NÚMEROS
// ---------------------------------------------------------------------

/** Grooming: diciembre 1,6; el resto alrededor de 1 con forma suave. */
const ESTACION_GROOMING: Record<number, number> = {
  1: 0.8, 2: 0.85, 3: 0.95, 4: 1.0, 5: 0.95, 6: 1.0,
  7: 1.1, 8: 0.95, 9: 0.85, 10: 0.95, 11: 1.1, 12: 1.6,
};

/** Vacunación: alta en época lluviosa (mayo a noviembre). */
const ESTACION_VACUNACION: Record<number, number> = {
  1: 0.7, 2: 0.7, 3: 0.75, 4: 0.9, 5: 1.25, 6: 1.3,
  7: 1.3, 8: 1.25, 9: 1.2, 10: 1.2, 11: 1.15, 12: 0.8,
};

/** Consulta: PLANA. Es el control del método. */
const ESTACION_CONSULTA: Record<number, number> = {
  1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1, 9: 1, 10: 1, 11: 1, 12: 1,
};

/**
 * La línea que lleva EL EFECTO DEL AGUINALDO (§10 del prompt).
 *
 * Es `pet_shop`, que ya existe en el catálogo de líneas de negocio de
 * la plataforma. La primera versión inventó una línea «tienda» y chocó
 * con su llave foránea: las líneas de negocio son un catálogo cerrado,
 * no un texto libre, y eso está bien —si fuera libre, cada clínica
 * tendría «grooming», «Grooming» y «peluqueria» como tres líneas—.
 *
 * Es una línea aparte y no un recargo sobre grooming por una razón
 * concreta: el efecto del evento se mide sobre la venta de TODA la
 * clínica, pero el índice MENSUAL se mide línea por línea, y subirle la
 * primera quincena de diciembre a grooming habría movido su índice de
 * diciembre —que esta misma prueba verifica contra el 1,59 sembrado—.
 * Dos patrones sembrados en la misma serie no se pueden recuperar por
 * separado.
 *
 * Plana todo el año, con el salto SOLO en los días que caen dentro de
 * la ventana del aguinaldo (1 al 20 de diciembre). Así el efecto del
 * evento existe y es atribuible, y la estacionalidad mensual de la
 * tienda queda como lo que es: el reflejo de ese mismo salto.
 */
const TIENDA_BASE = 40000;
const TIENDA_AGUINALDO = 2.5;

/** Tendencias anuales sembradas. */
const TENDENCIA = { grooming: 1.2, imagen: 0.8, consulta: 1.0, vacunacion: 1.0 };

/**
 * Ruido reproducible. `Math.random()` haría que una aserción que pasa
 * hoy falle mañana sin que nadie toque el código — exactamente el
 * defecto que el 13 encontró en su propio fixture.
 */
function azar(semilla: number) {
  let estado = semilla >>> 0;
  return () => {
    estado ^= estado << 13;
    estado ^= estado >>> 17;
    estado ^= estado << 5;
    estado >>>= 0;
    return estado / 4294967296;
  };
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_estacionalidad_13b");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  // UNA SEGUNDA CLÍNICA, para el aislamiento. Con una sola, la prueba
  // de que una clínica no ve la serie de la otra no se puede hacer.
  const otroTenant = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-vecina`, `${PREFIJO}-vecina@probe.test`]
    )
  ).rows[0].id;
  for (const t of [tenantId, otroTenant]) {
    for (const modulo of ["expediente", "ventas", "inventario"]) {
      await pool.query(
        `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
         VALUES ($1,$2,'habilitado') ON CONFLICT DO NOTHING`,
        [t, modulo]
      );
    }
  }

  try {
    // =================================================================
    console.log("\n=== 1. La estadística, antes de tocar la base ===");

    assert(mediana([1, 2, 3, 4, 100]) === 3, "la mediana ignora el valor extremo", mediana([1, 2, 3, 4, 100]));
    assert(
      Math.abs(mediana([1, 2, 3, 4]) - 2.5) < 1e-9,
      "y con n par promedia los dos del medio"
    );
    // La MAD no se contagia del atípico; la desviación estándar sí. Es
    // el motivo de usarla para detectar atípicos y conviene que esté
    // medido, no afirmado.
    const sinRaro = [10, 11, 9, 10, 11, 9, 10];
    const conRaro = [...sinRaro, 500];
    const desvEst = (xs: number[]) => {
      const m = xs.reduce((a, b) => a + b, 0) / xs.length;
      return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / xs.length);
    };
    assert(
      mad(conRaro) < mad(sinRaro) * 3 && desvEst(conRaro) > desvEst(sinRaro) * 10,
      "la MAD casi no se mueve con un atípico y la desviación estándar se multiplica por diez",
      { madSin: mad(sinRaro).toFixed(2), madCon: mad(conRaro).toFixed(2),
        sdSin: desvEst(sinRaro).toFixed(2), sdCon: desvEst(conRaro).toFixed(2) }
    );
    assert(
      Math.abs(cuantil([1, 2, 3, 4, 5], 0.5) - 3) < 1e-9,
      "el cuantil 0,5 de 1..5 es 3",
      cuantil([1, 2, 3, 4, 5], 0.5)
    );
    assert(cuantil([], 0.5) === 0, "y con una lista vacía no explota");

    // Pascua, contra fechas conocidas y verificables.
    assert(
      domingoDePascua(2024).toISOString().slice(0, 10) === "2024-03-31",
      "la Pascua de 2024 fue el 31 de marzo",
      domingoDePascua(2024).toISOString().slice(0, 10)
    );
    assert(
      domingoDePascua(2025).toISOString().slice(0, 10) === "2025-04-20",
      "la de 2025, el 20 de abril",
      domingoDePascua(2025).toISOString().slice(0, 10)
    );
    assert(
      domingoDePascua(2027).toISOString().slice(0, 10) === "2027-03-28",
      "y la de 2027, el 28 de marzo",
      domingoDePascua(2027).toISOString().slice(0, 10)
    );

    // La descomposición transacciones × ticket cierra exacta.
    const d2 = descomponerTransaccionTicket({ monto: 120000, cargos: 12 }, { monto: 80000, cargos: 10 });
    assert(
      Math.abs(d2.porTransacciones + d2.porTicket + d2.residuo - d2.cambio) < 0.01,
      "transacciones + ticket + residuo = el cambio, exacto",
      d2
    );

    // =================================================================
    console.log("\n=== 2. Sembrar cuatro años con patrones conocidos ===");

    const datos = await conAlcanceTenant(tenantId, async (db) => {
      const medico = await db.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, es_medico, colegiatura, password_hash)
         VALUES ($1,'Dra. de la Estacionalidad',$2,true,'VET-EST','x') RETURNING id`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      );
      const clientes: string[] = [];
      const pacientes: string[] = [];
      for (let i = 0; i < 12; i++) {
        const pr = await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono)
           VALUES ($1,$2,$3) RETURNING id`,
          [tenantId, `Cliente ${i}`, `7700${String(i).padStart(4, "0")}`]
        );
        clientes.push(pr.rows[0].id);
        const pa = await db.query<{ id: string }>(
          `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
           VALUES ($1,$2,$3,'Canino',$4) RETURNING id`,
          [tenantId, pr.rows[0].id, `Mascota ${i}`, i + 1]
        );
        pacientes.push(pa.rows[0].id);
      }
      // UN SERVICIO POR LINEA, y el cargo lo referencia.
      //
      // Antes el fixture escribia `vta_cargos.linea_negocio` a mano y no
      // creaba servicios. Eso dejo de funcionar el 15/12, cuando la linea
      // paso a DERIVARSE del servicio o del producto del cargo
      // (`finanzas/lineaDelCargo.ts`): los cargos sembrados caian todos en
      // «Sin clasificar».
      //
      // No se arreglo volviendo a leer la columna --eso seria devolver el
      // defecto que la regla corrige-- sino sembrando lo que los datos
      // REALES tienen: un servicio del catalogo, con su linea. El fixture
      // estaba mintiendo sobre la forma del dato.
      const servicioPorLinea = new Map<string, string>();
      // Las seis lineas que el fixture siembra. Escritas aca y no
      // deducidas: si manana se siembra una septima, este arreglo tiene
      // que crecer con ella y la asercion de «las seis lineas» avisa.
      const LINEAS_SEMBRADAS = [
        "grooming",
        "consulta",
        "vacunacion",
        "farmacia",
        "imagen",
        "pet_shop",
      ];
      for (const l of LINEAS_SEMBRADAS) {
        const sv = await db.query<{ id: string }>(
          `INSERT INTO inv_servicios
             (tenant_id, codigo, nombre, precio, linea_negocio, activo, codigo_cabys)
           VALUES ($1,$2,$3,1,$4,true,'8512100000000') RETURNING id`,
          [tenantId, `PRB-${l}`, `${l} de prueba`, l]
        );
        servicioPorLinea.set(l, sv.rows[0].id);
      }

      return { medicoId: medico.rows[0].id, clientes, pacientes, servicioPorLinea };
    });

    const rnd = azar(20261130);

    /** Un cargo en un día y una hora concretos. */
    const cargar = async (
      db: import("pg").PoolClient,
      idx: number,
      linea: string,
      dia: string,
      hora: number,
      monto: number
    ) => {
      const cuenta = await db.query<{ id: string }>(
        `INSERT INTO vta_cuentas (tenant_id, propietario_id, estado, abierta_en, numero)
         VALUES ($1,$2,'abierta',$3::date,$4) RETURNING id`,
        [tenantId, datos.clientes[idx % datos.clientes.length], dia, siguienteNumero()]
      );
      await db.query(
        `INSERT INTO vta_cargos
           (tenant_id, cuenta_id, origen, descripcion, paciente_id, cantidad,
            precio_unitario, servicio_id, linea_negocio, creado_por, creado_en)
         VALUES ($1,$2,'manual',$3,$4,1,$5,$6,$7,$8,
                 ($9::date + ($10 || ' hours')::interval) AT TIME ZONE 'America/Costa_Rica')`,
        [
          tenantId,
          cuenta.rows[0].id,
          `${linea} de prueba`,
          datos.pacientes[idx % datos.pacientes.length],
          monto,
          datos.servicioPorLinea.get(linea) ?? null,
          // La columna se sigue escribiendo porque el comprobante la usa
          // (ver la excepcion declarada en verificar_linea_del_cargo.ts);
          // lo que ya NO depende de ella es el analisis.
          linea,
          datos.medicoId,
          dia,
          hora,
        ]
      );
    };

    await conAlcanceTenant(tenantId, async (db) => {
      let i = 0;
      for (let anio = ANIO_DESDE; anio <= ANIO_HASTA; anio++) {
        const aniosDesdeInicio = anio - ANIO_DESDE;
        for (let mes = 1; mes <= 12; mes++) {
          const etiqueta = `${anio}-${String(mes).padStart(2, "0")}`;

          // EL MES DE CIERRE: nada de venta. Es el atípico sembrado.
          if (etiqueta === MES_CIERRE) continue;

          // EL QUIEBRE DE NIVEL: desde julio de 2024, todo sube un 60 %.
          const salto = etiqueta >= MES_QUIEBRE ? 1.6 : 1.0;

          // Cuatro cargos por mes y por línea, en días y horas fijos
          // para que el índice por día de la semana y el mapa día × hora
          // tengan de dónde salir.
          const dias = [5, 12, 19, 26];
          for (const [k, dia] of dias.entries()) {
            const fecha = `${etiqueta}-${String(dia).padStart(2, "0")}`;
            // Ruido del ±8 %: sin ruido, la mediana de los factores es
            // exacta y el verificador probaría aritmética, no
            // estadística.
            const ruido = () => 1 + (rnd() - 0.5) * 0.16;

            await cargar(
              db, i++, "grooming", fecha, 10,
              Math.round(100000 * ESTACION_GROOMING[mes] * TENDENCIA.grooming ** aniosDesdeInicio * salto * ruido())
            );
            await cargar(
              db, i++, "consulta", fecha, 14,
              Math.round(80000 * ESTACION_CONSULTA[mes] * TENDENCIA.consulta ** aniosDesdeInicio * salto * ruido())
            );
            await cargar(
              db, i++, "vacunacion", fecha, 9,
              Math.round(50000 * ESTACION_VACUNACION[mes] * salto * ruido())
            );
            await cargar(
              db, i++, "imagen", fecha, 16,
              Math.round(70000 * TENDENCIA.imagen ** aniosDesdeInicio * salto * ruido())
            );
            // LA TIENDA, con el salto del aguinaldo. Dentro de la
            // ventana del 1 al 20 de diciembre vende 2,5 veces; el 26 de
            // diciembre —fuera de la ventana, mismo mes— vende normal.
            // Eso es lo que hace que el efecto sea del EVENTO y no del
            // mes: si subiera todo diciembre, el índice mensual se lo
            // llevaría entero y el evento mediría 1.
            const enAguinaldo = mes === 12 && dia <= 20;
            await cargar(
              db, i++, "pet_shop", fecha, 12,
              Math.round(TIENDA_BASE * (enAguinaldo ? TIENDA_AGUINALDO : 1) * salto * ruido())
            );
            void k;
          }
        }
      }

      // LA LÍNEA CON POCA HISTORIA: tres meses. Tiene que dar «datos
      // insuficientes» y NINGÚN índice.
      for (const mes of ["2025-10", "2025-11", "2025-12"]) {
        await cargar(db, i++, "hotel", `${mes}-15`, 11, 30000);
      }
    });

    // La vecina, con una sola venta: sirve para el aislamiento.
    await conAlcanceTenant(otroTenant, async (db) => {
      const pr = await db.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono) VALUES ($1,'Vecino','7799') RETURNING id`,
        [otroTenant]
      );
      const cuenta = await db.query<{ id: string }>(
        `INSERT INTO vta_cuentas (tenant_id, propietario_id, estado, abierta_en, numero)
         VALUES ($1,$2,'abierta','2025-06-01',999001) RETURNING id`,
        [otroTenant, pr.rows[0].id]
      );
      await db.query(
        `INSERT INTO vta_cargos
           (tenant_id, cuenta_id, origen, descripcion, cantidad, precio_unitario,
            linea_negocio, creado_en)
         VALUES ($1,$2,'manual','venta de la vecina',1,999999,'grooming','2025-06-01')`,
        [otroTenant, cuenta.rows[0].id]
      );
    });

    // =================================================================
    console.log("\n=== 3. §1: la serie, su estado y la reconciliación ===");

    const estado = await conAlcanceTenant(tenantId, (db) => recalcularSerie(db, tenantId));
    assert(estado.meses === 48, "la serie abarca 48 meses", estado.meses);
    assert(estado.cargos > 700, "y trae todos los cargos sembrados", estado.cargos);
    assert(
      estado.primerDia === `${ANIO_DESDE}-01-05` && estado.ultimoDia === `${ANIO_HASTA}-12-26`,
      "el primer y el último día son los sembrados",
      { primer: estado.primerDia, ultimo: estado.ultimoDia }
    );

    // LA RECONCILIACIÓN: el fixture no emite comprobantes, así que
    // «ingresos» del 12 da cero y la diferencia es el total. Lo que se
    // prueba es que la diferencia SE DIGA, no que sea cero.
    const rec = await conAlcanceTenant(tenantId, (db) =>
      reconciliacion(db, tenantId, PERIODO)
    );
    assert(rec.serie > 0, "la serie tiene monto", rec.serie);
    assert(
      rec.ingresos12 === 0 && Math.abs(rec.diferencia - rec.serie) < 0.01,
      "sin comprobantes emitidos, «Ingresos» del 12 da cero y la diferencia es la serie entera",
      { serie: rec.serie, ingresos12: rec.ingresos12 }
    );
    assert(
      rec.lectura.includes("CARGOS") && rec.lectura.includes("COMPROBANTES"),
      "y la lectura explica POR QUÉ son dos números distintos, en vez de afirmar que cuadran",
      rec.lectura.slice(0, 120)
    );

    const guardado = await conAlcanceTenant(tenantId, (db) => estadoDeLaSerie(db, tenantId));
    assert(guardado?.meses === 48, "el estado quedó guardado para que la pantalla lo muestre");

    // La hora: los cargos de grooming se sembraron a las 10 de Costa
    // Rica, y tienen que leerse como la hora 10 y no como la 16 de UTC.
    const horas = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ hora: number; n: string }>(
        `SELECT hora, count(*)::text AS n FROM vta_serie_hora
          WHERE tenant_id = $1 AND linea = 'grooming' GROUP BY 1 ORDER BY 2 DESC`,
        [tenantId]
      )
    );
    assert(
      horas.rows[0]?.hora === 10,
      "la hora se guarda en la zona de la clínica, no en UTC",
      horas.rows.map((f) => `${f.hora}h:${f.n}`)
    );

    // =================================================================
    console.log("\n=== 4. Aislamiento entre clínicas ===");

    await conAlcanceTenant(otroTenant, (db) => recalcularSerie(db, otroTenant));
    const vecina = await conAlcanceTenant(otroTenant, (db) => estadoDeLaSerie(db, otroTenant));
    assert(vecina?.cargos === 1, "la vecina ve UN cargo: el suyo", vecina?.cargos);
    const mia = await conAlcanceTenant(tenantId, (db) => estadoDeLaSerie(db, tenantId));
    assert(
      (mia?.cargos ?? 0) > 700 && Math.abs((mia?.monto ?? 0) - 999999) > 1,
      "y recalcular la vecina no tocó la serie de la clínica de prueba",
      { cargos: mia?.cargos }
    );

    // =================================================================
    console.log("\n=== 5. §3.2: los índices recuperan los patrones ===");

    const min = await conAlcanceTenant(tenantId, (db) => minimos(db, tenantId));
    assert(min.meses === 24, "el mínimo de meses sale de la política", min);

    const series = await conAlcanceTenant(tenantId, (db) =>
      seriesAModelar(db, tenantId, PERIODO, min.montoProducto)
    );
    assert(
      series.some((s) => s.alcance === "total") && series.filter((s) => s.alcance === "linea").length === 6,
      "las series a modelar son el total y las seis líneas sembradas",
      series.map((s) => `${s.alcance}:${s.clave}`)
    );

    const excluidos = await conAlcanceTenant(tenantId, (db) => mesesExcluidos(db, tenantId));
    assert(excluidos.size === 0, "todavía no hay ningún mes excluido: proponer no es excluir");

    for (const s of series) {
      await conAlcanceTenant(tenantId, (db) =>
        recalcularEstacionalidad(db, tenantId, s.alcance, s.clave, PERIODO, min, excluidos)
      );
    }

    const idxGrooming = await conAlcanceTenant(tenantId, (db) =>
      indicesDe(db, tenantId, "linea", "grooming")
    );
    const dic = idxGrooming.mes.find((x) => x.periodo === "12");
    assert(!!dic, "grooming tiene índice de diciembre");
    // El sembrado es 1,6 sobre una base que promedia ~1. Tras
    // normalizar, el esperado está cerca de 1,6 / promedio(ESTACION) y
    // la tolerancia es amplia a propósito: lo que se prueba es que el
    // pico SE RECUPERE, no que la mediana de cuatro observaciones con
    // ruido dé el tercer decimal.
    const promedioSembrado =
      Object.values(ESTACION_GROOMING).reduce((a, b) => a + b, 0) / 12;
    const esperadoDic = ESTACION_GROOMING[12] / promedioSembrado;
    assert(
      Math.abs((dic?.indice ?? 0) - esperadoDic) < 0.2,
      `el índice de diciembre recupera el pico sembrado (esperado ~${esperadoDic.toFixed(2)})`,
      dic?.indice
    );
    assert(
      (dic?.n ?? 0) === 4,
      "y se calculó sobre los cuatro diciembres de la historia",
      dic?.n
    );
    const feb = idxGrooming.mes.find((x) => x.periodo === "2");
    assert(
      (feb?.indice ?? 9) < (dic?.indice ?? 0),
      "febrero queda por debajo de diciembre, como se sembró",
      { feb: feb?.indice, dic: dic?.indice }
    );
    assert(
      idxGrooming.mes.every((x) => x.variacion !== null || x.n < 2),
      "cada índice trae su variación: un número sin dispersión no se puede juzgar"
    );
    // Los doce índices promedian 1. Sin esta normalización, aplicarlos a
    // una proyección infla o desinfla el año de la nada.
    const promedioIndices =
      idxGrooming.mes.reduce((a, x) => a + x.indice, 0) / idxGrooming.mes.length;
    assert(
      Math.abs(promedioIndices - 1) < 0.02,
      "los doce índices promedian 1: aplicarlos no cambia el total del año",
      promedioIndices
    );

    // EL CONTROL: consulta se sembró PLANA. Si el método le encuentra
    // estacionalidad, el método está mal.
    const idxConsulta = await conAlcanceTenant(tenantId, (db) =>
      indicesDe(db, tenantId, "linea", "consulta")
    );
    const rangoConsulta =
      Math.max(...idxConsulta.mes.map((x) => x.indice)) -
      Math.min(...idxConsulta.mes.map((x) => x.indice));
    assert(
      rangoConsulta < 0.25,
      "CONSULTA, sembrada plana, sale plana: el método no inventa estacionalidad",
      { rango: rangoConsulta.toFixed(3) }
    );

    // VACUNACIÓN: la época lluviosa. Mayo a noviembre por encima de 1,
    // enero a marzo por debajo.
    const idxVac = await conAlcanceTenant(tenantId, (db) =>
      indicesDe(db, tenantId, "linea", "vacunacion")
    );
    const lluvioso = [5, 6, 7, 8, 9, 10, 11].map(
      (m) => idxVac.mes.find((x) => Number(x.periodo) === m)?.indice ?? 0
    );
    const seco = [1, 2, 3].map(
      (m) => idxVac.mes.find((x) => Number(x.periodo) === m)?.indice ?? 0
    );
    assert(
      lluvioso.every((v) => v > 1) && seco.every((v) => v < 1),
      "vacunación recupera la época lluviosa: mayo a noviembre sobre 1, enero a marzo debajo",
      { lluvioso: lluvioso.map((v) => v.toFixed(2)), seco: seco.map((v) => v.toFixed(2)) }
    );

    // LA LÍNEA CON POCA HISTORIA: ningún índice, y la razón.
    const idxHotel = await conAlcanceTenant(tenantId, (db) =>
      indicesDe(db, tenantId, "linea", "hotel")
    );
    assert(
      idxHotel.mes.length === 0,
      "hotel, con tres meses, NO tiene índices: la fila no se escribe, así que ninguna pantalla puede mostrarla por error",
      idxHotel.mes.length
    );

    // Día de la semana: todos los cargos cayeron en los días 5, 12, 19 y
    // 26 de cada mes, así que algún día de la semana tiene que destacar.
    assert(
      idxGrooming.diaSemana.length > 0,
      "hay índices por día de la semana: 208 semanas superan el mínimo de 8",
      idxGrooming.diaSemana.length
    );

    // =================================================================
    console.log("\n=== 6. §3.3: tendencia, desestacionalizado y quiebres ===");

    const tend = await conAlcanceTenant(tenantId, (db) => tendenciaPorLinea(db, tenantId));
    const tGrooming = tend.find((t) => t.linea === "grooming");
    const tImagen = tend.find((t) => t.linea === "imagen");
    const tConsulta = tend.find((t) => t.linea === "consulta");
    assert(
      (tGrooming?.pendienteAnual ?? 0) > 0 && tGrooming?.significativa === true,
      "grooming, sembrado creciente, sale creciendo y la tendencia es significativa",
      { pendiente: tGrooming?.pendienteAnual, rel: tGrooming?.pendienteRelativa }
    );
    assert(
      (tImagen?.pendienteRelativa ?? 1) < (tGrooming?.pendienteRelativa ?? -1),
      "imagen, sembrada decreciente, queda por debajo de grooming",
      { imagen: tImagen?.pendienteRelativa, grooming: tGrooming?.pendienteRelativa }
    );
    assert(
      !!tConsulta &&
        Math.abs(tConsulta.pendienteRelativa ?? 0) <
          Math.abs(tGrooming?.pendienteRelativa ?? 1),
      "y consulta, plana, se mueve menos que las dos con tendencia",
      { consulta: tConsulta?.pendienteRelativa }
    );
    assert(
      tend.every((t) => t.significativa || t.lectura.includes("oscila") || t.lectura.includes("hacen falta")),
      "lo no significativo se dice con palabras: «oscila», no «crece un 2 %»"
    );

    // EL QUIEBRE DE NIVEL sembrado en julio de 2024.
    const serieTotal = await conAlcanceTenant(tenantId, (db) =>
      serieMensual(db, tenantId, "total", "", PERIODO)
    );
    assert(serieTotal.length === 48, "la serie mensual rellena los 48 meses, incluido el cerrado", serieTotal.length);
    assert(
      serieTotal.find((s) => s.mes.startsWith(MES_CIERRE))?.monto === 0,
      "el mes de cierre está en la serie con monto cero, no ausente: si faltara, la estacionalidad se correría",
      serieTotal.find((s) => s.mes.startsWith(MES_CIERRE))
    );

    const desc = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ mes: string; des: string | null; tend: string | null }>(
        `SELECT mes::text, desestacionalizado::text AS des, tendencia::text AS tend
           FROM est_descomposicion
          WHERE tenant_id = $1 AND alcance = 'total' AND alcance_clave = ''
          ORDER BY mes`,
        [tenantId]
      )
    );
    const filas = desc.rows.map((f) => ({
      mes: f.mes,
      observado: 0,
      tendencia: f.tend === null ? null : Number(f.tend),
      estacional: null,
      irregular: null,
      desestacionalizado: f.des === null ? null : Number(f.des),
    }));
    const quiebres = detectarQuiebres(filas);
    const nivel = quiebres.find((q) => q.clase === "nivel");
    assert(!!nivel, "se detectó un quiebre de nivel", quiebres.map((q) => `${q.clase}@${q.mes}`));
    assert(
      (nivel?.mes ?? "").slice(0, 7) >= "2024-01" && (nivel?.mes ?? "").slice(0, 7) <= "2025-01",
      `y cae cerca de ${MES_QUIEBRE}, donde se sembró el salto`,
      nivel?.mes
    );
    assert(
      (nivel?.magnitud ?? 0) > 0.25,
      "con una magnitud que supera el 25 % exigido",
      nivel?.magnitud
    );

    // =================================================================
    console.log("\n=== 7. §5: el atípico se PROPONE y no se excluye solo ===");

    const atipicos = await conAlcanceTenant(tenantId, (db) => atipicosDe(db, tenantId));
    const cierre = atipicos.find((a) => a.mes.startsWith(MES_CIERRE));
    assert(!!cierre, `el mes de cierre (${MES_CIERRE}) se propuso como atípico`, atipicos.map((a) => a.mes));
    assert(
      cierre?.excluido === false,
      "y NO está excluido: proponer no es excluir, la dirección confirma",
      cierre
    );
    assert(
      (cierre?.desvio ?? 0) < 0,
      "el desvío es negativo: vendió MENOS de lo esperado",
      cierre?.desvio
    );
    assert(
      (cierre?.motivo ?? "").includes("menos"),
      "y el motivo lo dice en palabras",
      cierre?.motivo
    );

    // Al confirmar la exclusión, los índices cambian.
    const dicAntes = dic?.indice ?? 0;
    await conAlcanceTenant(tenantId, async (db) => {
      await db.query(
        `UPDATE est_atipicos SET excluido = true, excluido_en = now()
          WHERE tenant_id = $1 AND mes = $2::date`,
        [tenantId, `${MES_CIERRE}-01`]
      );
      const nuevos = await mesesExcluidos(db, tenantId);
      await recalcularEstacionalidad(db, tenantId, "linea", "grooming", PERIODO, min, nuevos);
      await recalcularEstacionalidad(db, tenantId, "total", "", PERIODO, min, nuevos);
    });
    const idxDespues = await conAlcanceTenant(tenantId, (db) =>
      indicesDe(db, tenantId, "linea", "grooming")
    );
    const agostoDespues = idxDespues.mes.find((x) => x.periodo === "8");
    assert(
      (agostoDespues?.n ?? 9) === 3,
      "con agosto de 2024 excluido, el índice de agosto se calcula sobre TRES agostos y no cuatro",
      agostoDespues?.n
    );
    assert(
      Math.abs((idxDespues.mes.find((x) => x.periodo === "12")?.indice ?? 0) - dicAntes) < 0.2,
      "y excluir un mes no desarma el resto de los índices",
      { antes: dicAntes, despues: idxDespues.mes.find((x) => x.periodo === "12")?.indice }
    );

    // =================================================================
    console.log("\n=== 8. §3.1: el calendario de eventos ===");

    // EN ALCANCE DE PLATAFORMA, con el pool y fuera de `conAlcanceTenant`.
    // La primera versión de esta prueba lo hacía dentro del alcance del
    // tenant y se cortó con «new row violates row-level security policy
    // for table est_eventos» — que es la RLS funcionando: una clínica no
    // puede escribir una fila que es de todas.
    const platafoma = await pool.connect();
    let sembrados = 0;
    let otraVez = 0;
    let rechazadoEnTenant = false;
    try {
      // UN AÑO QUE NADIE SEMBRÓ TODAVÍA. Los eventos de plataforma son
      // GLOBALES, no por clínica: el arranque del backend ya siembra
      // 2018 a 2027, así que pedir 2024 devolvería cero y la prueba no
      // probaría el INSERT. Con 2033 se prueba el camino de verdad.
      sembrados = await sembrarEventosPlataforma(platafoma, "CR", 2033, 2033);
      otraVez = await sembrarEventosPlataforma(platafoma, "CR", 2033, 2033);
      // Y los años del fixture tienen que estar, sembrados por quien
      // sea: es lo que el resto de las aserciones necesita.
      await sembrarEventosPlataforma(platafoma, "CR", 2024, 2026);
    } finally {
      platafoma.release();
    }
    assert(sembrados > 0, "se sembraron los eventos de un año nuevo", sembrados);
    assert(otraVez === 0, "y correrlo de nuevo no duplica nada: es idempotente", otraVez);

    try {
      await conAlcanceTenant(tenantId, (db) => sembrarEventosPlataforma(db, "CR", 2030, 2030));
    } catch (err) {
      rechazadoEnTenant = /alcance de plataforma/.test(
        err instanceof Error ? err.message : String(err)
      );
    }
    assert(
      rechazadoEnTenant,
      "y sembrar desde dentro de una clínica se rechaza con un mensaje que lo explica, no con un error de Postgres"
    );

    const eventos2025 = await conAlcanceTenant(tenantId, (db) =>
      eventosDe(db, tenantId, "2025-01-01", "2025-12-31")
    );
    const semanaSanta = eventos2025.find((e) => e.clave === "semana_santa");
    assert(
      semanaSanta?.hasta === "2025-04-20",
      "Semana Santa de 2025 termina el 20 de abril, el Domingo de Pascua",
      semanaSanta
    );
    assert(
      semanaSanta?.revisar === true,
      "y queda marcada PARA REVISAR: salió de una fórmula y nadie la confirmó"
    );
    assert(
      eventos2025.every((e) => e.deLaPlataforma),
      "todos son de plataforma mientras la clínica no haya creado los suyos"
    );
    const aguinaldo = eventos2025.find((e) => e.clave === "aguinaldo");
    assert(
      aguinaldo?.desde === "2025-12-01" && aguinaldo?.hasta === "2025-12-20",
      "el aguinaldo está en los primeros 20 días de diciembre, como la ley",
      aguinaldo
    );

    // Un evento propio de la clínica GANA sobre el de plataforma.
    await conAlcanceTenant(tenantId, async (db) => {
      await db.query(
        `INSERT INTO est_eventos (tenant_id, pais, clave, nombre, tipo, anio, desde, hasta, cierra)
         VALUES ($1,'CR','semana_santa','Semana Santa (cerramos el miércoles)','temporada',
                 2025,'2025-04-12','2025-04-20',true)`,
        [tenantId]
      );
    });
    const conPropio = await conAlcanceTenant(tenantId, (db) =>
      eventosDe(db, tenantId, "2025-01-01", "2025-12-31")
    );
    const ssPropia = conPropio.filter((e) => e.clave === "semana_santa");
    assert(
      ssPropia.length === 1 && ssPropia[0].deLaPlataforma === false,
      "el evento propio de la clínica reemplaza al de plataforma, no se suman los dos",
      ssPropia.map((e) => `${e.desde}..${e.hasta} plataforma=${e.deLaPlataforma}`)
    );

    // =================================================================
    // =================================================================
    console.log("\n=== 8 bis. §10: el efecto del aguinaldo, MEDIDO ===");

    // ESTO FALTABA, y la matriz de cobertura lo decía: «el efecto de los
    // eventos quedó sin medir». El cálculo existía —`efectoDeEventos`— y
    // el calendario se sembraba después del recálculo, así que nunca se
    // comprobó que el módulo RECUPERE lo sembrado, que es lo único que
    // el §10 pide.
    //
    // CÓMO SE MIDE UN EVENTO, y por qué no se compara contra el año: el
    // aguinaldo cae en diciembre, que ya tiene su propio índice mensual.
    // El motor compara los días DENTRO de la ventana contra los mismos
    // días de la semana en los 28 días de alrededor, así que lo que mide
    // es el salto del evento y no el del mes.
    const efectos = await conAlcanceTenant(tenantId, (db) =>
      efectoDeEventos(db, tenantId, PERIODO)
    );
    const efAguinaldo = efectos.find((e) => e.periodo === "aguinaldo");
    assert(
      efAguinaldo !== undefined,
      "el aguinaldo tiene un efecto medido",
      efectos.map((e) => `${e.periodo}:${e.indice}`)
    );
    assert(
      (efAguinaldo?.n ?? 0) === ANIO_HASTA - ANIO_DESDE + 1,
      "con una observación por año sembrado: cuatro aguinaldos, no uno",
      efAguinaldo?.n
    );
    assert(
      (efAguinaldo?.indice ?? 0) > 1.15,
      "Y EL SALTO SE RECUPERA: la tienda vende 2,5 veces dentro de la ventana",
      efAguinaldo?.indice
    );

    // LA BANDA ES ANCHA A PROPÓSITO y no por falta de rigor. El índice
    // del evento es de TODA la clínica —la tienda es una de seis líneas—
    // así que el 2,5 sembrado llega diluido, y la base de comparación
    // mezcla noviembre, el 26 de diciembre y enero, cada uno con su
    // propio índice mensual. Afirmar un número exacto sería afirmar la
    // aritmética de la mezcla, no que el efecto se recupera.
    //
    // LO QUE SÍ ES EXACTO ES EL CONTROL: un evento igual de largo, en un
    // tramo donde NO se sembró ningún salto, tiene que dar ~1. Sin esta
    // mitad, un índice de 1,2 no distingue «hay efecto» de «el método
    // infla todo».
    await conAlcanceTenant(tenantId, async (db) => {
      for (let anio = ANIO_DESDE; anio <= ANIO_HASTA; anio++) {
        await db.query(
          `INSERT INTO est_eventos (tenant_id, pais, clave, nombre, tipo, anio, desde, hasta, cierra)
           VALUES ($1,'CR','control_sin_efecto','Tramo de control','temporada',$2::int,
                   ($2::text || '-06-01')::date, ($2::text || '-06-20')::date, false)`,
          [tenantId, String(anio)]
        );
      }
    });
    const conControl = await conAlcanceTenant(tenantId, (db) =>
      efectoDeEventos(db, tenantId, PERIODO)
    );
    const efControl = conControl.find((e) => e.periodo === "control_sin_efecto");
    assert(
      efControl !== undefined && Math.abs((efControl?.indice ?? 0) - 1) < 0.15,
      "EL CONTROL DA ~1: donde no se sembró nada, el método no inventa un efecto",
      efControl
    );
    assert(
      (conControl.find((e) => e.periodo === "aguinaldo")?.indice ?? 0) >
        (efControl?.indice ?? 0) * 1.1,
      "y el aguinaldo queda claramente por encima del control",
      {
        aguinaldo: conControl.find((e) => e.periodo === "aguinaldo")?.indice,
        control: efControl?.indice,
      }
    );
    assert(
      efAguinaldo?.confianza !== undefined && efAguinaldo?.confianza !== null,
      "y el efecto viaja con su confianza: cuatro observaciones no son treinta",
      efAguinaldo?.confianza
    );

    console.log("\n=== 9. §4: el backtesting elige, y nada viaja sin rango ===");

    // Sobre una serie estacional PERFECTA, el estacional ingenuo tiene
    // que dar error casi cero: es la prueba de que el backtesting mide
    // de verdad y no devuelve un orden arbitrario.
    const perfecta: number[] = [];
    for (let a = 0; a < 5; a++) {
      for (let m = 1; m <= 12; m++) perfecta.push(1000 * ESTACION_GROOMING[m]);
    }
    const bt = backtest(perfecta, 3, 12, 24);
    assert(bt.length > 0, "el backtesting evaluó al menos un método", bt.map((b) => b.metodo));
    assert(
      bt[0].wape < 0.02,
      "sobre una serie estacional exacta, el mejor método casi no se equivoca",
      { metodo: bt[0].metodo, wape: bt[0].wape }
    );
    assert(
      bt.every((b, i) => i === 0 || b.wape >= bt[i - 1].wape),
      "y la lista viene ordenada por error: el primero es el ganador"
    );
    assert(
      bt.some((b) => b.metodo === "estacional_ingenuo"),
      "el estacional ingenuo compite: es el que gana cuando la clínica es estable"
    );

    const pron = await conAlcanceTenant(tenantId, (db) =>
      calcularPronostico(db, tenantId, "total", "", PERIODO, {
        paso: "mes",
        pasos: 12,
        minMeses: min.meses,
      })
    );
    assert(pron.datosInsuficientes === null, "con 48 meses hay proyección", pron.datosInsuficientes);
    assert(pron.puntos.length === 12, "doce meses proyectados", pron.puntos.length);
    assert(
      pron.puntos.every(
        (p) =>
          Number.isFinite(p.p50) &&
          Number.isFinite(p.p10) &&
          Number.isFinite(p.p90) &&
          p.p025 <= p.p10 &&
          p.p10 <= p.p50 &&
          p.p50 <= p.p90 &&
          p.p90 <= p.p975
      ),
      "NINGÚN punto viaja sin rango, y los cinco cuantiles están ordenados"
    );
    assert(
      pron.puntos.every((p) => p.p10 >= 0 && p.p025 >= 0),
      "el piso del rango es cero: una venta negativa no existe"
    );
    assert(
      pron.puntos[0].periodo === "2026-01-01",
      "el primer mes proyectado es el siguiente al último con datos",
      pron.puntos[0].periodo
    );
    assert(
      pron.candidatos.length >= 2 && pron.candidatos.some((c) => c.metodo === pron.metodo),
      "se guardan TODOS los candidatos, no solo el ganador: si no, la elección no tiene auditoría",
      pron.candidatos.map((c) => `${c.metodo}:${(c.wape * 100).toFixed(1)}%`)
    );
    assert(
      pron.lectura.includes("menor error") && pron.lectura.includes("%"),
      "y la lectura dice por qué se eligió ese método y con cuánto error",
      pron.lectura.slice(0, 160)
    );

    // El pico de diciembre tiene que aparecer en la proyección.
    const dicProyectado = pron.puntos.find((p) => p.periodo === "2026-12-01");
    const febProyectado = pron.puntos.find((p) => p.periodo === "2026-02-01");
    assert(
      (dicProyectado?.p50 ?? 0) > (febProyectado?.p50 ?? 9e9),
      "la proyección de diciembre es mayor que la de febrero: el patrón viaja al futuro",
      { dic: dicProyectado?.p50, feb: febProyectado?.p50 }
    );

    // Con poca historia, NO hay proyección y se dice qué falta.
    const pronHotel = await conAlcanceTenant(tenantId, (db) =>
      calcularPronostico(db, tenantId, "linea", "hotel", PERIODO, {
        paso: "mes",
        pasos: 12,
        minMeses: min.meses,
      })
    );
    assert(
      pronHotel.puntos.length === 0 && pronHotel.datosInsuficientes !== null,
      "hotel no recibe proyección: tres meses no alcanzan",
      pronHotel.datosInsuficientes
    );
    assert(
      pronHotel.lectura.includes("Historia insuficiente") &&
        pronHotel.lectura.includes(String(min.meses)),
      "y se dice cuántos meses hay y cuántos se necesitan",
      pronHotel.lectura
    );

    await conAlcanceTenant(tenantId, (db) => guardarPronostico(db, tenantId, pron));
    const enTabla = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ n: string; nulos: string }>(
        `SELECT count(*)::text AS n,
                count(*) FILTER (WHERE p10 IS NULL OR p90 IS NULL)::text AS nulos
           FROM est_pronosticos WHERE tenant_id = $1 AND paso = 'mes'`,
        [tenantId]
      )
    );
    assert(
      enTabla.rows[0].n === "12" && enTabla.rows[0].nulos === "0",
      "los doce quedaron guardados y ninguno con el rango vacío",
      enTabla.rows[0]
    );

    // =================================================================
    console.log("\n=== 10. §4: los supuestos manuales ===");

    let rechazado = false;
    try {
      await conAlcanceTenant(tenantId, (db) =>
        guardarSupuesto(db, tenantId, null, {
          alcance: "total",
          clave: "",
          desde: "2026-03-01",
          factor: 1.05,
          motivo: "x",
        })
      );
    } catch {
      rechazado = true;
    }
    assert(rechazado, "un supuesto SIN motivo se rechaza: un 5 % sin explicación no se puede revisar");

    let rechazadoFactor = false;
    try {
      await conAlcanceTenant(tenantId, (db) =>
        guardarSupuesto(db, tenantId, null, {
          alcance: "total",
          clave: "",
          desde: "2026-03-01",
          factor: 0,
          motivo: "Un motivo suficientemente largo",
        })
      );
    } catch {
      rechazadoFactor = true;
    }
    assert(rechazadoFactor, "y un factor de cero también: apagaría la proyección sin decirlo");

    await conAlcanceTenant(tenantId, (db) =>
      guardarSupuesto(db, tenantId, null, {
        alcance: "total",
        clave: "",
        desde: "2026-03-01",
        factor: 1.05,
        motivo: "Subimos precios 5 % en marzo",
      })
    );
    const conSupuesto = await conAlcanceTenant(tenantId, (db) =>
      calcularPronostico(db, tenantId, "total", "", PERIODO, {
        paso: "mes",
        pasos: 12,
        minMeses: min.meses,
      })
    );
    const marzoSin = pron.puntos.find((p) => p.periodo === "2026-03-01")?.p50 ?? 0;
    const marzoCon = conSupuesto.puntos.find((p) => p.periodo === "2026-03-01")?.p50 ?? 0;
    const eneroSin = pron.puntos.find((p) => p.periodo === "2026-01-01")?.p50 ?? 0;
    const eneroCon = conSupuesto.puntos.find((p) => p.periodo === "2026-01-01")?.p50 ?? 0;
    assert(
      Math.abs(marzoCon / Math.max(1, marzoSin) - 1.05) < 0.001,
      "el supuesto multiplica marzo por 1,05, exacto",
      { sin: marzoSin, con: marzoCon }
    );
    assert(
      Math.abs(eneroCon - eneroSin) < 0.01,
      "y NO toca enero: el supuesto empieza en marzo",
      { sin: eneroSin, con: eneroCon }
    );
    assert(
      conSupuesto.supuestos.length === 1 &&
        conSupuesto.lectura.includes("Subimos precios 5 % en marzo"),
      "el supuesto queda VISIBLE en la lectura, no escondido dentro del número",
      conSupuesto.supuestos
    );

    // =================================================================
    console.log("\n=== 11. §7: los diagnósticos ===");

    const contra = await conAlcanceTenant(tenantId, (db) =>
      ventasContraEstacionalidad(db, tenantId, { desde: "2025-12-01", hasta: "2025-12-31" })
    );
    assert(
      contra.datosInsuficientes === null && contra.esperado !== null,
      "con 48 meses se puede decir si diciembre fue normal para la época",
      { esperado: contra.esperado, observado: contra.observado }
    );
    assert(
      contra.lectura.includes("hacían esperar"),
      "y la lectura compara contra lo esperado, no contra el mes anterior",
      contra.lectura.slice(0, 140)
    );

    const picos = await conAlcanceTenant(tenantId, (db) =>
      picosYValles(db, tenantId, 12, "2025-12-01")
    );
    const picoGrooming = picos.find((p) => p.linea === "grooming" && p.mesDelAnio === 12);
    assert(!!picoGrooming, "el calendario de picos ve el diciembre de grooming", picos.map((p) => `${p.linea}/${p.etiqueta}/${p.clase}`));
    assert(
      picoGrooming?.clase === "pico" && picoGrooming.accion.includes("anticipación"),
      "y la acción sugerida dice comprar antes, que es el punto del módulo",
      picoGrooming?.accion.slice(0, 120)
    );
    assert(
      picos.every((p) => p.confianza !== "baja"),
      "ningún pico de confianza baja entra: comprar por una coincidencia de dos años es el daño que esto evita"
    );

    // LA CAPACIDAD, EN SUS DOS CAMINOS.
    //
    // Mi primera aserción acá estaba mal y el verificador la delató:
    // suponía que un tenant nuevo no tiene horario, y resulta que SÍ lo
    // tiene —se siembra al crear la clínica—. Así que ahora se prueban
    // los dos caminos de verdad: primero sin horario, borrándolo, y
    // después con uno puesto a mano.
    const horarioSembrado = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ n: string }>(`SELECT count(*)::text AS n FROM clinica_horario WHERE tenant_id = $1`, [
        tenantId,
      ])
    );
    assert(
      horarioSembrado.rows[0].n !== "0",
      "una clínica nueva YA trae su horario sembrado (lo descubrí acá: no es un supuesto, es el dato)",
      horarioSembrado.rows[0].n
    );

    const sinHorario = await conAlcanceTenant(tenantId, async (db) => {
      await db.query(`DELETE FROM clinica_horario WHERE tenant_id = $1`, [tenantId]);
      return await capacidadPorFranja(db, tenantId, { desde: "2025-01-01", hasta: "2025-12-31" });
    });
    assert(
      sinHorario.horarioConfigurado === false,
      "sin horario configurado, la capacidad lo DICE en vez de suponer de 8 a 18",
      sinHorario.horarioConfigurado
    );
    assert(
      sinHorario.lectura.includes("no tiene horario configurado"),
      "y lo explica: suponer el horario convertiría «cerrado» en «capacidad ociosa»",
      sinHorario.lectura.slice(0, 120)
    );

    const conHorario = await conAlcanceTenant(tenantId, async (db) => {
      // Lunes a viernes de 8 a 18; domingo cerrado. Los cargos del
      // fixture están a las 9, 10, 14 y 16, todas dentro.
      for (let dow = 1; dow <= 5; dow++) {
        await db.query(
          `INSERT INTO clinica_horario (tenant_id, dia_semana, bloques, abierto)
           VALUES ($1, $2, '[{"desde":"08:00","hasta":"18:00"}]'::jsonb, true)`,
          [tenantId, dow]
        );
      }
      await db.query(
        `INSERT INTO clinica_horario (tenant_id, dia_semana, bloques, abierto)
         VALUES ($1, 0, '[{"desde":"08:00","hasta":"18:00"}]'::jsonb, false)`,
        [tenantId]
      );
      return await capacidadPorFranja(db, tenantId, { desde: "2025-01-01", hasta: "2025-12-31" });
    });
    assert(
      conHorario.horarioConfigurado === true && conHorario.franjas.length === 60,
      "con el horario puesto, se evalúan las 60 franjas declaradas (6 días × 10 horas)",
      conHorario.franjas.length
    );
    assert(
      conHorario.franjas.filter((f) => f.clase === "cerrada").length === 10,
      "las diez franjas del domingo salen «cerrada», no «ociosa»: la clínica no estaba vacía, estaba cerrada",
      conHorario.franjas.filter((f) => f.clase === "cerrada").length
    );
    assert(
      conHorario.franjas.some((f) => f.clase === "saturada") &&
        conHorario.franjas.some((f) => f.clase === "ociosa"),
      "y entre las abiertas hay saturadas y ociosas: las horas con cargos contra las vacías",
      {
        saturadas: conHorario.franjas.filter((f) => f.clase === "saturada").map((f) => `${f.dia} ${f.hora}h`),
        ociosas: conHorario.franjas.filter((f) => f.clase === "ociosa").length,
      }
    );

    const compras = await conAlcanceTenant(tenantId, (db) =>
      compraEstacional(db, tenantId, "2026-01-01")
    );
    assert(
      Array.isArray(compras),
      "la compra estacional corre sin productos sembrados y devuelve una lista vacía, no un error",
      compras.length
    );

    // =================================================================
    console.log("\n=== 12. §6: el presupuesto estacionalizado ===");

    const presu = await conAlcanceTenant(tenantId, (db) =>
      presupuestoEstacionalizado(db, tenantId, 120000000, 2026, "total", "")
    );
    const sumaMetas = presu.meses.reduce((a, m) => a + m.meta, 0);
    assert(
      Math.abs(sumaMetas - 120000000) < 1,
      "LA IDENTIDAD: las doce metas mensuales suman la meta anual, exacto",
      { suma: sumaMetas }
    );
    assert(
      presu.meses.length === 12 && presu.sinIndice.length === 0,
      "los doce meses tienen índice, así que ninguno recibió el reparto parejo",
      presu.sinIndice
    );
    const metaMax = Math.max(...presu.meses.map((m) => m.meta));
    const metaMin = Math.min(...presu.meses.map((m) => m.meta));
    assert(
      metaMax > metaMin * 1.1,
      "y las metas NO son doce doceavos: el mes fuerte pide más que el flojo",
      { max: Math.round(metaMax), min: Math.round(metaMin) }
    );

    // =================================================================
    console.log("\n=== 13. §2: el resumen y el margen honesto ===");

    const porLinea = await conAlcanceTenant(tenantId, (db) =>
      resumenPor(
        db,
        tenantId,
        "linea",
        { desde: "2025-01-01", hasta: "2025-12-31" },
        { desde: "2024-01-01", hasta: "2024-12-31" }
      )
    );
    // Seis desde el 2026-12-01: `pet_shop` se sumó al fixture para
    // llevar el efecto del aguinaldo (ver la sección 8 bis).
    assert(
      porLinea.length === 6,
      "el resumen por línea trae las seis líneas",
      porLinea.map((f) => f.clave)
    );
    assert(
      porLinea.every((f) => f.margen !== null),
      "sin cargos de inventario, no hay cargos sin costo y el margen sale"
    );
    const groomingFila = porLinea.find((f) => f.clave === "grooming");
    assert(
      (groomingFila?.variacion ?? 0) > 0,
      "grooming creció contra 2024, como se sembró",
      groomingFila?.variacion
    );
    const sumaResumen = porLinea.reduce((a, f) => a + f.monto, 0);
    const serie2025 = await conAlcanceTenant(tenantId, (db) =>
      serieMensual(db, tenantId, "total", "", { desde: "2025-01-01", hasta: "2025-12-31" })
    );
    const sumaSerie = serie2025.reduce((a, s) => a + s.monto, 0);
    assert(
      Math.abs(sumaResumen - sumaSerie) < 1,
      "LA SUMA DEL RESUMEN ES IGUAL AL TOTAL DE LA SERIE: si no, hay dos definiciones y una está mal",
      { resumen: sumaResumen, serie: sumaSerie }
    );
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(ok ? "\nTodo OK." : "\nHUBO FALLOS.");
  if (!ok) process.exit(1);
}

void main();
