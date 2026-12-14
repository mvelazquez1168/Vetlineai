// Verificador del IVA DEL PAQUETE (defecto del 2026-12-01, §1).
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_iva_del_paquete.ts
//
// SIN --transpile-only.
//
// EL SÍNTOMA que reportó Miguel era «el paquete se vende sin IVA». La
// causa resultó ser más grande y no es de los paquetes: había DOS
// criterios distintos para una línea sin tarifa declarada.
//
//   `totalDeCuenta`        COALESCE(t.tarifa, 0)  → la cuenta cobraba 0
//   `lineasParaFacturar`   ?? "08"                → el comprobante 13 %
//
// O sea: en un paquete de ₡50 000 la caja cobraba ₡50 000 y el
// comprobante declaraba ₡56 500. La clínica le quedaba debiendo a
// Hacienda el impuesto de una plata que nunca cobró, y nada lo avisaba.
//
// LO QUE SE PRUEBA ACÁ, en orden de importancia:
//
//   1. Que la cuenta y el comprobante digan LO MISMO para una línea sin
//      tarifa. Es la aserción que cuida el defecto de fondo.
//   2. Que un paquete con tarifa 13 % y otro con 4 % sumen su impuesto.
//   3. Que con `factura_al = consumir` la venta vaya SIN IVA, como
//      anticipo, y que la sesión usada lleve el IVA del servicio.
//   4. Que una plantilla sin tarifa NO SE PUEDA ACTIVAR.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  abrirCuenta,
  agregarCargo,
  lineasParaFacturar,
  TARIFA_IVA_POR_OMISION,
  totalDeCuenta,
} from "../ventas/cuentas";
import {
  activarPlantilla,
  faltaEnLosItems,
  faltaParaVender,
  guardarPlantilla,
  venderPaquete,
} from "../fidelizacion/paquetes";
import { consumir } from "../fidelizacion/consumoPaquetes";

const PREFIJO = "probe-iva-paquete";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total++;
  console.log(`  ${cond ? "OK   " : "FALLO"}  ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/** Comparación de dinero: dos decimales, nunca ===. */
const casi = (a: number, b: number) => Math.abs(a - b) < 0.02;

async function limpiar() {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_iva_del_paquete");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  try {
    const base = await conAlcanceTenant(tenantId, async (db) => {
      const persona = await db.query<{ id: string }>(
        // `es_medico` explícito en false: el CHECK
        // `colegiatura_medico_obligatoria` exige colegiatura a los
        // médicos, y el valor por omisión de la columna no es false.
        `INSERT INTO personas
           (tenant_id, nombre, email, es_admin_clinica, es_medico, password_hash)
         VALUES ($1,'Admin de IVA',$2,true,false,'x') RETURNING id`,
        [tenantId, `${PREFIJO}-admin@probe.test`]
      );
      const cliente = await db.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Cliente del paquete','88009900') RETURNING id`,
        [tenantId]
      );
      const paciente = await db.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
         VALUES ($1,$2,'Copito','Canino',1) RETURNING id`,
        [tenantId, cliente.rows[0].id]
      );
      // DOS SERVICIOS CON TARIFAS DISTINTAS: el 13 % general y el 4 %
      // reducido. Es lo que el prompt pide medir, y además es real —hay
      // servicios veterinarios con tarifa reducida—.
      const bano = await db.query<{ id: string }>(
        `INSERT INTO inv_servicios
           (tenant_id, codigo, nombre, precio, linea_negocio, activo, codigo_cabys,
            codigo_tarifa_iva)
         VALUES ($1,'SRV-BANO','Baño completo',10000,'grooming',true,'8312300000000','08')
         RETURNING id`,
        [tenantId]
      );
      const consulta = await db.query<{ id: string }>(
        `INSERT INTO inv_servicios
           (tenant_id, codigo, nombre, precio, linea_negocio, activo, codigo_cabys,
            codigo_tarifa_iva)
         VALUES ($1,'SRV-CONS','Consulta',12000,'consulta',true,'8512200000000','04')
         RETURNING id`,
        [tenantId]
      );
      return {
        personaId: persona.rows[0].id,
        clienteId: cliente.rows[0].id,
        pacienteId: paciente.rows[0].id,
        bano: bano.rows[0].id,
        consulta: consulta.rows[0].id,
      };
    });

    // =================================================================
    console.log("\n=== 1. La cuenta y el comprobante dicen LO MISMO ===");

    // Es la aserción del defecto de fondo. Un cargo manual SIN tarifa:
    // antes la cuenta cobraba 0 de impuesto y el comprobante declaraba
    // el 13 %.
    const cuentaSinTarifa = await conAlcanceTenant(tenantId, async (db) => {
      const c = await abrirCuenta(db, tenantId, { propietarioId: base.clienteId });
      await agregarCargo(db, tenantId, {
        cuentaId: c.id,
        origen: "mostrador",
        descripcion: "Algo sin tarifa declarada",
        cantidad: 1,
        precioUnitario: 10000,
        personaId: base.personaId,
        sinDescargo: true,
        // CON CABYS Y SIN TARIFA, que es el caso real: `agregarCargo`
        // exige el CABYS a un cargo manual —Hacienda lo pide en cada
        // línea— y NO exige la tarifa. Esa asimetría es el agujero por
        // donde entraba el defecto.
        codigoCabys: "8312300000000",
      });
      return c.id;
    });

    const tot = await conAlcanceTenant(tenantId, (db) => totalDeCuenta(db, cuentaSinTarifa));
    const lineas = await conAlcanceTenant(tenantId, (db) =>
      lineasParaFacturar(db, cuentaSinTarifa)
    );
    assert(
      lineas[0].impuestos[0].codigoTarifaIva === TARIFA_IVA_POR_OMISION,
      "el comprobante declara la tarifa por omisión para una línea que no la trae",
      lineas[0].impuestos[0]
    );
    assert(
      casi(tot.impuesto, 1300),
      "Y LA CUENTA COBRA ESE MISMO IMPUESTO: antes cobraba 0 y el comprobante declaraba 1300",
      { impuesto: tot.impuesto, esperado: 1300 }
    );
    assert(
      casi(tot.total, 11300),
      "así que el total de la cuenta es el del comprobante, no uno menor",
      tot.total
    );

    // =================================================================
    console.log("\n=== 2. Vender con 13 % y con 4 % suma el IVA correcto ===");

    const plantilla13 = await conAlcanceTenant(tenantId, (db) =>
      guardarPlantilla(db, tenantId, base.personaId, {
        codigo: "BANO5",
        nombre: "Cinco baños",
        categoria: "grooming",
        precio: 50000,
        alcance: "compartido",
        vigenciaDias: 180,
        vigenciaDesde: "compra",
        alVencer: "se_pierde",
        cancelacion: "completo",
        facturaAl: "vender",
        codigoCabys: "8312300000000",
        codigoTarifaIva: "08",
        lineaNegocio: "grooming",
        componentes: [{ etiqueta: "Baño completo", servicioId: base.bano, cantidad: 5 }],
      })
    );
    const plantilla4 = await conAlcanceTenant(tenantId, (db) =>
      guardarPlantilla(db, tenantId, base.personaId, {
        codigo: "CONS3",
        nombre: "Tres consultas",
        categoria: "consulta",
        precio: 30000,
        alcance: "compartido",
        vigenciaDias: 180,
        vigenciaDesde: "compra",
        alVencer: "se_pierde",
        cancelacion: "completo",
        facturaAl: "vender",
        codigoCabys: "8512200000000",
        codigoTarifaIva: "04",
        lineaNegocio: "consulta",
        componentes: [{ etiqueta: "Consulta", servicioId: base.consulta, cantidad: 3 }],
      })
    );

    const cuenta13 = await conAlcanceTenant(tenantId, async (db) => {
      const c = await abrirCuenta(db, tenantId, {});
      await venderPaquete(db, tenantId, base.personaId, {
        plantillaId: plantilla13.id,
        cuentaId: c.id,
        propietarioId: base.clienteId,
        pacienteId: base.pacienteId,
        origen: "mostrador",
      });
      return c.id;
    });
    const t13 = await conAlcanceTenant(tenantId, (db) => totalDeCuenta(db, cuenta13));
    assert(
      casi(t13.impuesto, 6500) && casi(t13.total, 56500),
      "UN PAQUETE DE ₡50 000 CON TARIFA 13 % suma ₡6 500 de impuesto",
      { impuesto: t13.impuesto, total: t13.total }
    );

    const cuenta4 = await conAlcanceTenant(tenantId, async (db) => {
      const c = await abrirCuenta(db, tenantId, {});
      await venderPaquete(db, tenantId, base.personaId, {
        plantillaId: plantilla4.id,
        cuentaId: c.id,
        propietarioId: base.clienteId,
        pacienteId: base.pacienteId,
        origen: "mostrador",
      });
      return c.id;
    });
    const t4 = await conAlcanceTenant(tenantId, (db) => totalDeCuenta(db, cuenta4));
    assert(
      casi(t4.impuesto, 1200) && casi(t4.total, 31200),
      "y uno de ₡30 000 con tarifa reducida 4 % suma ₡1 200: la tarifa de la plantilla manda",
      { impuesto: t4.impuesto, total: t4.total }
    );

    const lineas13 = await conAlcanceTenant(tenantId, (db) => lineasParaFacturar(db, cuenta13));
    assert(
      lineas13[0].impuestos[0].codigoTarifaIva === "08" &&
        lineas13[0].codigoCabys === "8312300000000",
      "el comprobante detalla el paquete igual que cualquier servicio: su CABYS y su tarifa",
      lineas13[0]
    );

    // =================================================================
    console.log("\n=== 3. Con «consumir»: la venta sin IVA, la sesión con IVA ===");

    const plantillaConsumir = await conAlcanceTenant(tenantId, (db) =>
      guardarPlantilla(db, tenantId, base.personaId, {
        codigo: "SENIOR",
        nombre: "Plan senior",
        categoria: "consulta",
        precio: 36000,
        alcance: "compartido",
        vigenciaDias: 365,
        vigenciaDesde: "compra",
        alVencer: "se_pierde",
        cancelacion: "completo",
        // SIN tarifa Y SIN CABYS a propósito: con «consumir» no hacen
        // falta, porque la venta no es una línea de factura.
        facturaAl: "consumir",
        lineaNegocio: "consulta",
        componentes: [
          { etiqueta: "Consulta", servicioId: base.consulta, cantidad: 3, valorReferencia: 12000 },
        ],
      })
    );

    const { cuentaConsumir, paqueteConsumir, vendido } = await conAlcanceTenant(
      tenantId,
      async (db) => {
        const c = await abrirCuenta(db, tenantId, {});
        const v = await venderPaquete(db, tenantId, base.personaId, {
          plantillaId: plantillaConsumir.id,
          cuentaId: c.id,
          propietarioId: base.clienteId,
          pacienteId: base.pacienteId,
          origen: "mostrador",
        });
        return { cuentaConsumir: c.id, paqueteConsumir: v.id, vendido: v };
      }
    );

    const tConsumir = await conAlcanceTenant(tenantId, (db) =>
      totalDeCuenta(db, cuentaConsumir)
    );
    assert(
      casi(tConsumir.neto, 0) && casi(tConsumir.impuesto, 0),
      "LA VENTA NO ENTRA A LA CUENTA: no hay línea, así que no hay IVA al vender",
      tConsumir
    );
    const anticipo = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ monto: string; motivo: string }>(
        `SELECT a.monto::text, a.motivo
           FROM vta_anticipos a
           JOIN fid_paquetes q ON q.anticipo_id = a.id
          WHERE q.id = $1`,
        [paqueteConsumir]
      )
    );
    assert(
      casi(Number(anticipo.rows[0]?.monto), 36000),
      "ENTRÓ COMO ANTICIPO por el precio completo, sin impuesto",
      anticipo.rows[0]
    );
    assert(
      (anticipo.rows[0]?.motivo ?? "").includes("IVA al consumir"),
      "y el anticipo lo dice: «IVA al consumir», que es lo que el cajero va a leer",
      anticipo.rows[0]?.motivo
    );
    assert(
      vendido.leyenda !== null && (vendido.leyenda ?? "").includes("sin IVA"),
      "la venta devuelve su leyenda escrita, para que la pantalla no la deduzca",
      vendido.leyenda
    );

    // LA SESIÓN: su línea queda con el valor de referencia y la tarifa
    // del servicio consumido, no en ₡0.
    const { cargoSesion, cuentaSesion } = await conAlcanceTenant(tenantId, async (db) => {
      const c = await abrirCuenta(db, tenantId, {});
      const cargo = await agregarCargo(db, tenantId, {
        cuentaId: c.id,
        origen: "mostrador",
        servicioId: base.consulta,
        pacienteId: base.pacienteId,
        cantidad: 1,
        personaId: base.personaId,
      });
      const comp = await db.query<{ componente_id: string }>(
        `SELECT componente_id FROM fid_paquete_saldos WHERE paquete_id = $1 LIMIT 1`,
        [paqueteConsumir]
      );
      await consumir(db, tenantId, base.personaId, {
        paqueteId: paqueteConsumir,
        componenteId: comp.rows[0].componente_id,
        cargoId: cargo.id,
        pacienteId: base.pacienteId,
        cantidad: 1,
        servicioId: base.consulta,
      });
      return { cargoSesion: cargo.id, cuentaSesion: c.id };
    });

    const lineaSesion = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ precio_unitario: string; codigo_tarifa_iva: string | null }>(
        `SELECT precio_unitario::text, codigo_tarifa_iva FROM vta_cargos WHERE id = $1`,
        [cargoSesion]
      )
    );
    assert(
      casi(Number(lineaSesion.rows[0].precio_unitario), 12000),
      "LA SESIÓN NO QUEDA EN ₡0: queda en su valor de referencia, porque el IVA se paga ahora",
      lineaSesion.rows[0]
    );
    assert(
      lineaSesion.rows[0].codigo_tarifa_iva === "04",
      "y con la tarifa DEL SERVICIO consumido (4 %), no con una de la plantilla",
      lineaSesion.rows[0].codigo_tarifa_iva
    );
    const tSesion = await conAlcanceTenant(tenantId, (db) => totalDeCuenta(db, cuentaSesion));
    assert(
      casi(tSesion.impuesto, 480),
      "así que la sesión declara ₡480 de IVA: el 4 % de ₡12 000",
      tSesion.impuesto
    );

    // Y la de «vender» sigue yendo a ₡0, que es la otra mitad de la
    // regla: ese paquete ya pagó su impuesto al venderse.
    const { cargoVender } = await conAlcanceTenant(tenantId, async (db) => {
      const c = await abrirCuenta(db, tenantId, {});
      const cargo = await agregarCargo(db, tenantId, {
        cuentaId: c.id,
        origen: "mostrador",
        servicioId: base.bano,
        pacienteId: base.pacienteId,
        cantidad: 1,
        personaId: base.personaId,
      });
      const paquete = await db.query<{ id: string; componente_id: string }>(
        `SELECT q.id, s.componente_id
           FROM fid_paquetes q
           JOIN fid_paquete_saldos s ON s.paquete_id = q.id
          WHERE q.plantilla_id = $1 LIMIT 1`,
        [plantilla13.id]
      );
      await consumir(db, tenantId, base.personaId, {
        paqueteId: paquete.rows[0].id,
        componenteId: paquete.rows[0].componente_id,
        cargoId: cargo.id,
        pacienteId: base.pacienteId,
        cantidad: 1,
        servicioId: base.bano,
      });
      return { cargoVender: cargo.id };
    });
    const lineaVender = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ precio_unitario: string }>(
        `SELECT precio_unitario::text FROM vta_cargos WHERE id = $1`,
        [cargoVender]
      )
    );
    assert(
      casi(Number(lineaVender.rows[0].precio_unitario), 0),
      "con «vender», la sesión SÍ queda en ₡0: ese paquete ya pagó su impuesto al venderse",
      lineaVender.rows[0]
    );

    // =================================================================
    console.log("\n=== 4. Una plantilla sin tarifa no se activa ===");

    const sinTarifa = await conAlcanceTenant(tenantId, (db) =>
      guardarPlantilla(db, tenantId, base.personaId, {
        codigo: "MALA",
        nombre: "Paquete sin tarifa",
        categoria: "grooming",
        precio: 20000,
        alcance: "compartido",
        vigenciaDias: 90,
        vigenciaDesde: "compra",
        alVencer: "se_pierde",
        cancelacion: "completo",
        facturaAl: "vender",
        codigoCabys: "8312300000000",
        lineaNegocio: "grooming",
        activa: false,
        componentes: [{ etiqueta: "Baño", servicioId: base.bano, cantidad: 2 }],
      })
    );

    assert(
      faltaParaVender({ facturaAl: "vender", codigoCabys: "x", codigoTarifaIva: null }).length === 1,
      "`faltaParaVender` dice que falta la tarifa, en una frase y no un código",
      faltaParaVender({ facturaAl: "vender", codigoCabys: "x", codigoTarifaIva: null })
    );
    assert(
      faltaParaVender({ facturaAl: "consumir", codigoCabys: null, codigoTarifaIva: null })
        .length === 0,
      "y que con «consumir» no falta nada: la venta no es una línea de factura"
    );

    let motivo = "";
    try {
      await conAlcanceTenant(tenantId, (db) =>
        activarPlantilla(db, tenantId, sinTarifa.id, true)
      );
    } catch (e) {
      motivo = e instanceof Error ? e.message : String(e);
    }
    assert(
      /tarifa de IVA/.test(motivo),
      "NO SE ACTIVA, y el mensaje explica por qué, no dice «error de validación»",
      motivo
    );
    assert(
      /exenta/.test(motivo),
      "y dice qué hacer si el paquete de verdad no lleva IVA: la tarifa exenta también se declara"
    );

    // Apagarla siempre se puede: una plantilla a medias ya apagada no le
    // hace daño a nadie, y bloquear el apagado dejaría a la clínica sin
    // poder sacar de la venta un paquete mal configurado.
    let apagarFallo = false;
    try {
      await conAlcanceTenant(tenantId, (db) =>
        activarPlantilla(db, tenantId, sinTarifa.id, false)
      );
    } catch {
      apagarFallo = true;
    }
    assert(!apagarFallo, "pero APAGARLA siempre se puede: lo que se valida es encender");

    // =================================================================
    console.log("\n=== 5. El CABYS se valida ITEM POR ITEM, no en el paquete ===");
    // =================================================================
    //
    // Reporte de Medicavet: «la caja le pide un CABYS AL PAQUETE; lo
    // correcto es validar que cada producto o servicio incluido tenga el
    // suyo». El comprobante desglosa por linea, y el codigo es del item.
    //
    // Un paquete «consumir» NO necesita codigo propio --la venta entra
    // como anticipo, sin IVA-- pero cada sesion si es una linea, con la
    // tarifa del servicio consumido. Hasta esta tanda, un paquete
    // «consumir» con un servicio sin CABYS se activaba sin una palabra, y
    // el problema aparecia recien el dia que alguien usaba la sesion.
    const servicioSinCabys = await conAlcanceTenant(tenantId, async (db) => {
      const r = await db.query<{ id: string }>(
        `INSERT INTO inv_servicios
           (tenant_id, codigo, nombre, linea_negocio, precio, codigo_cabys, codigo_tarifa_iva)
         VALUES ($1, 'SINCAB', 'Servicio sin clasificar', 'grooming', 9000, NULL, NULL)
         RETURNING id`,
        [tenantId]
      );
      return r.rows[0].id;
    });

    const conItemFlojo = await conAlcanceTenant(tenantId, (db) =>
      guardarPlantilla(db, tenantId, base.personaId, {
        codigo: "ITEMFLOJO",
        nombre: "Paquete con un item sin clasificar",
        categoria: "grooming",
        precio: 18000,
        alcance: "compartido",
        vigenciaDias: 90,
        vigenciaDesde: "compra",
        alVencer: "se_pierde",
        cancelacion: "completo",
        // CONSUMIR: el paquete en si no necesita codigo. Lo que se prueba
        // es que igual se revisen sus items.
        facturaAl: "consumir",
        lineaNegocio: "grooming",
        activa: false,
        componentes: [
          { etiqueta: "Sin clasificar", servicioId: servicioSinCabys, cantidad: 2 },
        ],
      })
    );

    const delPaquete = faltaParaVender({
      facturaAl: "consumir",
      codigoCabys: null,
      codigoTarifaIva: null,
    });
    assert(
      delPaquete.length === 0,
      "al paquete «consumir» no le falta nada: el codigo no le corresponde a el",
      delPaquete
    );

    const porItem = await conAlcanceTenant(tenantId, (db) =>
      faltaEnLosItems(db, tenantId, conItemFlojo.id)
    );
    assert(
      porItem.faltantes.length === 2 &&
        porItem.faltantes.every((f) => f.etiqueta === "Sin clasificar"),
      "PERO SUS ITEMS SI: al servicio le faltan el CABYS y la tarifa, y se dice cual item es",
      porItem.faltantes
    );
    assert(
      porItem.faltantes.some((f) => f.falta.includes("CABYS")) &&
        porItem.faltantes.some((f) => f.falta.includes("tarifa")),
      "las dos cosas por separado, no «faltan datos»",
      porItem.faltantes.map((f) => f.falta)
    );

    let motivoItem = "";
    try {
      await conAlcanceTenant(tenantId, (db) =>
        activarPlantilla(db, tenantId, conItemFlojo.id, true)
      );
    } catch (e) {
      motivoItem = e instanceof Error ? e.message : String(e);
    }
    assert(
      /Sin clasificar/.test(motivoItem) && /no se puede activar/.test(motivoItem),
      "NO SE ACTIVA, y el mensaje NOMBRA el item: sin eso hay que adivinar cual de cinco es",
      motivoItem
    );
    assert(
      /en cada producto o servicio y no en el paquete/.test(motivoItem),
      "y dice donde va el codigo, que es justo lo que estaba al reves"
    );

    // CON EL CODIGO PUESTO, SE ACTIVA. Si no, la validacion seria un muro
    // en vez de una revision.
    await conAlcanceTenant(tenantId, (db) =>
      db.query(
        `UPDATE inv_servicios SET codigo_cabys = '8612900000300', codigo_tarifa_iva = '04'
          WHERE id = $1 AND tenant_id = $2`,
        [servicioSinCabys, tenantId]
      )
    );
    let seActivo = true;
    try {
      await conAlcanceTenant(tenantId, (db) =>
        activarPlantilla(db, tenantId, conItemFlojo.id, true)
      );
    } catch {
      seActivo = false;
    }
    assert(seActivo, "y con el codigo puesto en el servicio, el paquete se activa");

    // LOS GRUPOS SE AVISAN, NO SE TRABAN. Que se consume se decide al usar
    // la sesion, asi que revisar los cinco del grupo trabaria la
    // activacion por un servicio que tal vez nadie elija.
    const conGrupo = await conAlcanceTenant(tenantId, (db) =>
      guardarPlantilla(db, tenantId, base.personaId, {
        codigo: "CONGRUPO",
        nombre: "Paquete con grupo",
        categoria: "grooming",
        precio: 15000,
        alcance: "compartido",
        vigenciaDias: 90,
        vigenciaDesde: "compra",
        alVencer: "se_pierde",
        cancelacion: "completo",
        facturaAl: "consumir",
        lineaNegocio: "grooming",
        activa: false,
        componentes: [
          {
            etiqueta: "Cualquier bano",
            grupo: { servicios: [base.bano, servicioSinCabys] },
            cantidad: 1,
          },
        ],
      })
    );
    const delGrupo = await conAlcanceTenant(tenantId, (db) =>
      faltaEnLosItems(db, tenantId, conGrupo.id)
    );
    assert(
      delGrupo.faltantes.length === 0 &&
        delGrupo.avisos.some((a) => /es un grupo/.test(a)),
      "un grupo no traba la activacion, pero SE AVISA: no pasa por comprobado lo que no se comprobo",
      { faltantes: delGrupo.faltantes.length, avisos: delGrupo.avisos }
    );
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log("\n" + (ok ? `TODO OK — ${total} aserciones.` : `HAY FALLOS — ${total} aserciones.`));
  process.exit(ok ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await limpiar().catch(() => {});
  process.exit(1);
});
