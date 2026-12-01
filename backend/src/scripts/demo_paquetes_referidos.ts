import { PoolClient } from "pg";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { guardarPlantilla, plantillas, venderPaquete } from "../fidelizacion/paquetes";
import { consumir, coberturas } from "../fidelizacion/consumoPaquetes";
import { cancelar, congelar } from "../fidelizacion/operacionesPaquetes";
import {
  calificarYOtorgar,
  codigoDe,
  guardarConfiguracion,
  registrar,
} from "../fidelizacion/referidos";
import { abrirCuenta, agregarCargo } from "../ventas/cuentas";
import { abrirSesion } from "../ventas/caja";
import { cobrar } from "../ventas/cobros";
import { totalDeCuenta } from "../ventas/cuentas";
import { saldoAFavor } from "../ventas/credito";
import { deudorCliente } from "../ventas/credito";

// ---------------------------------------------------------------------
// DATOS DE DEMOSTRACIÓN DE PAQUETES Y REFERIDOS — prompt 15b, §D.
//
//   npm run demo:paquetes
//   npm run demo:paquetes -- <tenantId>
//
// LA GUARDA ES LO PRIMERO, igual que en `demo_fidelizacion.ts`:
// `tenants.es_demostracion` tiene que ser `true`. Acá la razón es más
// fuerte que en los comentarios inventados: esto COBRA paquetes, aplica
// crédito a favor y mueve la caja. Una vez mezclado con las ventas de
// verdad, el arqueo de ese día ya no cuadra con la realidad.
//
// ES RE-CORRIBLE: lo que ya está se saltea (las plantillas por su
// código, los paquetes por cliente). No borra nada.
//
// ---------------------------------------------------------------------
// QUÉ SIEMBRA Y POR QUÉ CADA COSA
// ---------------------------------------------------------------------
//
// Lo que pide §D, y cada caso existe para que algo se pueda MIRAR:
//
//   · LAS TRES PLANTILLAS DE EJEMPLO del §A1 —grooming, preventivo de
//     cachorro y healthcheck senior—, con sus restricciones reales, así
//     que la de cachorro REBOTA si se la intenta vender a un adulto. Es
//     a propósito: una plantilla de ejemplo que acepta todo no enseña
//     nada;
//   · UN PAQUETE VIGENTE CON CONSUMOS → la insignia de la cabecera
//     («quedan 3 de 5»), el historial y el pasivo parcial;
//   · UNO POR VENCER con sesiones sin usar → el aviso de «por vencer» y
//     la fila ámbar de la pantalla de vendidos;
//   · UNO AGOTADO Y SU RENOVACIÓN → la oferta de renovar, y dos
//     paquetes del mismo cliente con distinta vigencia, que es lo que
//     hace visible la regla «primero el que vence antes»;
//   · UNO CONGELADO con su motivo → la operación asentada;
//   · UNO CANCELADO con reembolso COMO CRÉDITO → el crédito a favor del
//     cliente;
//   · UN CLIENTE CON DOS REFERIDOS PREMIADOS Y UNO PENDIENTE → el
//     reporte de embajadores con las tres filas y los dos estados;
//   · EL CRÉDITO A FAVOR USADO EN CAJA → una venta pagada con
//     `anticipo`, que es lo que cierra el círculo: el crédito no es un
//     número en una ficha, es plata que se usa.
//
// LOS NÚMEROS SON LOS DEL MANUAL a propósito: el paquete de 5 baños por
// ₡40 000 sobre ₡50 000 de lista, con valor de referencia de ₡8 000 por
// baño. Quien lea `docs/ayuda/paquetes-prepagados.md` y abra la
// demostración ve exactamente las mismas cifras.
// ---------------------------------------------------------------------

const PREFIJO = "Demo 15b";

interface Contexto {
  tenantId: string;
  /**
   * QUIÉN VENDE. No puede ser nulo: una venta de paquete y un cobro de
   * caja son actos de una persona, y las cinco operaciones del §A5
   * guardan quién las hizo. Si la clínica de demostración no tiene
   * ninguna persona, el script se detiene en vez de sembrar ventas sin
   * responsable.
   */
  personaId: string;
  sesionId: string;
  servicios: Map<string, { id: string; precio: number }>;
}

/** Un servicio del catálogo por nombre, o `null` si la clínica no lo tiene. */
function servicio(c: Contexto, nombre: string): string | null {
  return c.servicios.get(nombre)?.id ?? null;
}

async function sesionDeCaja(db: PoolClient, tenantId: string, personaId: string) {
  const abierta = await db.query<{ id: string }>(
    `SELECT s.id FROM vta_sesiones_caja s
       JOIN vta_cajas c ON c.id = s.caja_id
      WHERE c.tenant_id = $1 AND s.estado = 'abierta' LIMIT 1`,
    [tenantId]
  );
  if (abierta.rows.length > 0) return abierta.rows[0].id;

  const caja = await db.query<{ id: string }>(
    `SELECT id FROM vta_cajas WHERE tenant_id = $1 ORDER BY creado_en LIMIT 1`,
    [tenantId]
  );
  if (caja.rows.length === 0) {
    throw new Error(
      "La clínica de demostración no tiene ninguna caja. Corra primero `npm run demo:ventas`."
    );
  }
  const s = await abrirSesion(db, tenantId, {
    cajaId: caja.rows[0].id,
    fondoCrc: 50000,
    personaId,
  });
  return s.id;
}

/**
 * Vende un paquete por el camino real: cuenta, cargo, cobro en caja.
 *
 * NO HAY ATAJO ACÁ A PROPÓSITO. Si la demostración insertara la fila
 * del paquete a mano, probaría que la tabla existe y nada más: no
 * pasaría por el cargo, ni por el CABYS, ni por el arqueo. Lo que se
 * quiere demostrar es justamente que un paquete es una venta.
 */
async function venderYCobrar(
  db: PoolClient,
  c: Contexto,
  d: { plantillaId: string; propietarioId: string; pacienteId: string | null; precio: number }
): Promise<string> {
  const cuenta = await abrirCuenta(db, c.tenantId, {
    propietarioId: d.propietarioId,
    sesionId: c.sesionId,
  });
  const paquete = await venderPaquete(db, c.tenantId, c.personaId, {
    plantillaId: d.plantillaId,
    cuentaId: cuenta.id,
    propietarioId: d.propietarioId,
    pacienteId: d.pacienteId,
    origen: "mostrador",
  });
  // SE COBRA EL SALDO, NO EL PRECIO (hallazgo del §4 del paquete de la
  // noche del 2026-11-30). Miguel vio la cuenta #2694 «Cancelado con
  // reembolso» en Cuentas abiertas y preguntó si era un dato mal cerrado
  // o un defecto del cierre. Era lo primero, y la causa estaba acá: el
  // demo cobraba el PRECIO del servicio —el neto— y el total de la
  // cuenta lleva el IVA, asi que quedaban ₡2 000 pendientes y la cuenta
  // seguia abierta con razon. `cobrar` cierra bien; lo que estaba mal era
  // el monto.
  const porPagar = await totalDeCuenta(db, cuenta.id);
  await cobrar(db, c.tenantId, {
    cuentaId: cuenta.id,
    sesionId: c.sesionId,
    medios: [{ medio: "01", monto: porPagar.saldo }],
    personaId: c.personaId,
  });
  return paquete.id;
}

/** Consume una sesión del paquete, por el camino real del mostrador. */
async function usarDelPaquete(
  db: PoolClient,
  c: Contexto,
  d: { paqueteId: string; componenteId: string; pacienteId: string | null; servicioId: string }
) {
  await consumir(db, c.tenantId, c.personaId, {
    paqueteId: d.paqueteId,
    componenteId: d.componenteId,
    pacienteId: d.pacienteId,
    cantidad: 1,
    servicioId: d.servicioId,
  });
}

async function main() {
  exigirEntornoDeDesarrollo("demo_paquetes_referidos");
  const argumento = process.argv[2];

  const r = argumento
    ? await pool.query<{ id: string; nombre: string; es_demostracion: boolean }>(
        `SELECT id, nombre, es_demostracion FROM tenants WHERE id = $1`,
        [argumento]
      )
    : await pool.query<{ id: string; nombre: string; es_demostracion: boolean }>(
        `SELECT id, nombre, es_demostracion FROM tenants WHERE es_demostracion ORDER BY nombre LIMIT 1`
      );

  if (r.rows.length === 0) {
    console.error("No se encontró la clínica.");
    process.exit(1);
  }
  const { id: tenantId, nombre, es_demostracion } = r.rows[0];
  if (!es_demostracion) {
    console.error(
      `«${nombre}» NO está marcada como clínica de demostración. No se escribe nada.\n` +
        `Esto cobra paquetes y mueve la caja: mezclarlo con ventas de verdad no se deshace.`
    );
    process.exit(1);
  }

  console.log(`Sembrando paquetes y referidos de demostración en «${nombre}»…`);

  const resumen = {
    plantillas: 0,
    paquetes: 0,
    consumos: 0,
    congelados: 0,
    cancelados: 0,
    referidos: 0,
    premiados: 0,
    creditoUsado: 0,
  };

  // --- 1. Las tres plantillas ----------------------------------------
  const ids = await conAlcanceTenant(tenantId, async (db) => {
    const persona = await db.query<{ id: string }>(
      `SELECT id FROM personas WHERE tenant_id = $1 ORDER BY creado_en LIMIT 1`,
      [tenantId]
    );
    const personaId = persona.rows[0]?.id ?? null;
    if (!personaId) {
      throw new Error(
        "La clínica de demostración no tiene ninguna persona: una venta sin responsable no se siembra."
      );
    }

    const svc = await db.query<{ id: string; nombre: string; precio: string }>(
      `SELECT DISTINCT ON (nombre) id, nombre, precio
         FROM inv_servicios WHERE tenant_id = $1 AND activo
        ORDER BY nombre, creado_en`,
      [tenantId]
    );
    const servicios = new Map(
      svc.rows.map((f) => [f.nombre, { id: f.id, precio: Number(f.precio) }])
    );

    const c: Contexto = {
      tenantId,
      personaId,
      sesionId: await sesionDeCaja(db, tenantId, personaId),
      servicios,
    };

    const bano = servicio(c, "Baño y corte");
    const vacuna = servicio(c, "Aplicación de vacuna");
    const desparasitacion = servicio(c, "Desparasitación");
    const consulta = servicio(c, "Consulta general");
    const hemograma = servicio(c, "Hemograma completo");
    const radiografia = servicio(c, "Radiografía");

    if (!bano || !vacuna || !desparasitacion || !consulta) {
      throw new Error(
        "Faltan servicios del catálogo de demostración (baño, vacuna, desparasitación, consulta). " +
          "Corra primero `npm run demo:inventario`."
      );
    }

    const yaEstan = new Set((await plantillas(db, tenantId)).map((p) => p.codigo));

    // GROOMING 5 BAÑOS: ₡40 000 sobre ₡50 000 de lista. Compartido
    // entre las mascotas del cliente, perros, seis meses.
    if (!yaEstan.has("GROOM5")) {
      await guardarPlantilla(db, tenantId, personaId, {
        codigo: "GROOM5",
        nombre: "Grooming 5 baños",
        descripcion:
          "Cinco baños con corte para su perro, al precio de cuatro. Puede usarlos con " +
          "cualquiera de sus mascotas y tiene seis meses para hacerlo.",
        categoria: "grooming",
        precio: 40000,
        alcance: "compartido",
        restricciones: { especies: ["Canino"] },
        vigenciaDias: 180,
        vigenciaDesde: "compra",
        alVencer: "se_pierde",
        cancelacion: "con_cargo",
        cancelacionCargoPct: 10,
        facturaAl: "vender",
        codigoCabys: "8312300000000",
        lineaNegocio: "grooming",
        componentes: [{ etiqueta: "Baño y corte", servicioId: bano, cantidad: 5 }],
      });
      resumen.plantillas++;
    }

    // PREVENTIVO CACHORRO: 3 vacunas con calendario a las 8, 12 y 16
    // semanas + 6 desparasitaciones con intervalo mínimo de 30 días.
    if (!yaEstan.has("CACHORRO")) {
      await guardarPlantilla(db, tenantId, personaId, {
        codigo: "CACHORRO",
        nombre: "Preventivo cachorro",
        descripcion:
          "El plan completo del primer año: las tres vacunas de cachorro y seis " +
          "desparasitaciones mensuales.",
        categoria: "cachorro",
        precio: 60000,
        alcance: "una_mascota",
        restricciones: { especies: ["Canino"], edadMaxMeses: 12 },
        vigenciaDias: 240,
        vigenciaDesde: "compra",
        alVencer: "gracia",
        graciaDias: 30,
        cancelacion: "con_cargo",
        cancelacionCargoPct: 10,
        facturaAl: "vender",
        codigoCabys: "8512200000000",
        lineaNegocio: "vacunacion",
        componentes: [
          {
            etiqueta: "Vacuna de cachorro",
            servicioId: vacuna,
            cantidad: 3,
            // EL CALENDARIO SUGERIDO: lo que dispara el aviso de
            // «le toca la vacuna» y la propuesta de cita.
            calendario: { tipo: "edad_semanas", valores: [8, 12, 16] },
          },
          {
            etiqueta: "Desparasitación mensual",
            servicioId: desparasitacion,
            cantidad: 6,
            // EL INTERVALO MÍNIMO ES LA INDICACIÓN DEL PRODUCTO, no una
            // regla administrativa: no se desparasita dos veces en la
            // misma semana.
            intervaloMinDias: 30,
            calendario: { tipo: "cada_dias", valor: 30 },
          },
        ],
      });
      resumen.plantillas++;
    }

    // HEALTHCHECK SENIOR: 30 días DESDE EL PRIMER USO, 7 años o más.
    if (!yaEstan.has("SENIOR")) {
      await guardarPlantilla(db, tenantId, personaId, {
        codigo: "SENIOR",
        nombre: "Healthcheck senior",
        descripcion:
          "El chequeo completo para mascotas de siete años o más: consulta, laboratorio y " +
          "radiografía de tórax. Tiene 30 días desde el primer estudio para completarlo.",
        categoria: "senior",
        precio: 55000,
        alcance: "una_mascota",
        restricciones: { edadMinMeses: 84 },
        vigenciaDias: 30,
        vigenciaDesde: "primer_uso",
        alVencer: "credito",
        alVencerPct: 100,
        cancelacion: "completo",
        facturaAl: "consumir",
        codigoCabys: "8512200000000",
        lineaNegocio: "laboratorio",
        componentes: [
          { etiqueta: "Consulta", servicioId: consulta, cantidad: 1 },
          ...(hemograma
            ? [{ etiqueta: "Hemograma completo", servicioId: hemograma, cantidad: 1 }]
            : []),
          ...(radiografia
            ? [{ etiqueta: "Radiografía de tórax", servicioId: radiografia, cantidad: 1 }]
            : []),
        ],
      });
      resumen.plantillas++;
    }

    const todas = await plantillas(db, tenantId);
    const porCodigo = new Map(todas.filter((p) => p.vigente).map((p) => [p.codigo, p]));
    return { c, porCodigo, bano, vacuna, desparasitacion, consulta };
  });

  const { c, porCodigo, bano } = ids;
  const groom = porCodigo.get("GROOM5");
  if (!groom) throw new Error("No se encontró la plantilla GROOM5 recién creada.");
  const componenteBano = groom.componentes[0].id;

  // --- 2. Los clientes de la demostración ----------------------------
  //
  // SE CREAN ACÁ EN VEZ DE USAR LOS QUE YA ESTÁN, y esto es una decisión
  // con motivo, no comodidad: la clínica de demostración tiene 273
  // CUENTAS ABIERTAS repartidas entre 37 de sus 42 clientes, y
  // `abrirCuenta` —con razón— reutiliza la cuenta abierta del cliente en
  // vez de abrir una segunda. Vender un paquete a uno de esos clientes
  // metería el paquete en una cuenta vieja y el cobro arrastraría los
  // cargos de esa cuenta a la misma factura. De hecho la primera corrida
  // falló así: una cuenta abierta preexistente tenía un cargo sin código
  // CABYS y el facturador rechazó el comprobante entero.
  //
  // Cinco clientes propios, uno por estado, cada uno con su perro. Por
  // nombre: re-correr el script no los duplica.
  type Caso =
    | "vigente con consumos"
    | "por vencer"
    | "agotado y renovado"
    | "congelado"
    | "cancelado con reembolso";

  const CLIENTES: Array<{
    caso: Caso;
    nombre: string;
    telefono: string;
    mascota: string;
    nacida: string;
  }> = [
    { caso: "vigente con consumos", nombre: `${PREFIJO} · Vigente con consumos`, telefono: "70158001", mascota: "Nala", nacida: "2022-04-10" },
    { caso: "por vencer", nombre: `${PREFIJO} · Por vencer`, telefono: "70158002", mascota: "Rocco", nacida: "2021-08-02" },
    { caso: "agotado y renovado", nombre: `${PREFIJO} · Agotado y renovado`, telefono: "70158003", mascota: "Kiara", nacida: "2020-01-15" },
    { caso: "congelado", nombre: `${PREFIJO} · Congelado`, telefono: "70158004", mascota: "Bruno", nacida: "2019-06-20" },
    { caso: "cancelado con reembolso", nombre: `${PREFIJO} · Cancelado con reembolso`, telefono: "70158005", mascota: "Lola", nacida: "2023-02-05" },
  ];

  const elegidos = await conAlcanceTenant(tenantId, async (db) => {
    const salida: Array<{
      caso: Caso;
      propietario_id: string;
      paciente_id: string;
      paciente: string;
    }> = [];
    for (const cl of CLIENTES) {
      const ya = await db.query<{ id: string }>(
        `SELECT id FROM propietarios WHERE tenant_id = $1 AND nombre = $2`,
        [tenantId, cl.nombre]
      );
      let propietarioId = ya.rows[0]?.id ?? null;
      if (!propietarioId) {
        propietarioId = (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
             VALUES ($1,$2,$3,$4) RETURNING id`,
            [tenantId, cl.nombre, cl.telefono, `${cl.telefono}@ejemplo.test`]
          )
        ).rows[0].id;
      }

      const mascota = await db.query<{ id: string; nombre: string }>(
        `SELECT id, nombre FROM pacientes WHERE tenant_id = $1 AND propietario_id = $2 LIMIT 1`,
        [tenantId, propietarioId]
      );
      let pacienteId = mascota.rows[0]?.id ?? null;
      if (!pacienteId) {
        pacienteId = (
          await db.query<{ id: string }>(
            // EL NÚMERO DE EXPEDIENTE ES UN ENTERO, no un texto: se toma
            // el siguiente libre de la clínica, como hace el alta real.
            `INSERT INTO pacientes
               (tenant_id, propietario_id, nombre, especie, sexo, numero_expediente, fecha_nacimiento)
             VALUES ($1,$2,$3,'Canino','hembra',
                     (SELECT COALESCE(max(numero_expediente),0) + 1 FROM pacientes WHERE tenant_id = $1),
                     $4::date) RETURNING id`,
            [tenantId, propietarioId, cl.mascota, cl.nacida]
          )
        ).rows[0].id;
      }

      // SI ESTE CLIENTE YA TIENE PAQUETES, el script ya corrió para él:
      // se lo saltea en vez de venderle otro.
      const conPaquete = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM fid_paquetes WHERE propietario_id = $1`,
        [propietarioId]
      );
      if (Number(conPaquete.rows[0].n) > 0) continue;

      salida.push({
        caso: cl.caso,
        propietario_id: propietarioId,
        paciente_id: pacienteId,
        paciente: cl.mascota,
      });
    }
    return salida;
  });

  if (elegidos.length === 0) {
    console.log("Los cinco clientes de demostración ya tienen sus paquetes: no se vuelve a sembrar.");
  }

  // EL CASO VIAJA CON EL CLIENTE y no se deduce de la posición: si tres
  // de los cinco ya tenían su paquete, `elegidos[0]` no es el primer
  // caso. Esa confusión es la que hizo que el 15a sembrara
  // «recuperados: 0» en su primera corrida.
  for (const cliente of elegidos) {
    const caso = cliente.caso;
    await conAlcanceTenant(tenantId, async (db) => {
      const paqueteId = await venderYCobrar(db, c, {
        plantillaId: groom.id,
        propietarioId: cliente.propietario_id,
        pacienteId: cliente.paciente_id,
        precio: Number(groom.precio),
      });
      resumen.paquetes++;

      if (caso === "vigente con consumos") {
        for (let k = 0; k < 2; k++) {
          await usarDelPaquete(db, c, {
            paqueteId,
            componenteId: componenteBano,
            pacienteId: cliente.paciente_id,
            servicioId: bano,
          });
          resumen.consumos++;
        }
      }

      if (caso === "por vencer") {
        // SE MUEVE LA FECHA, no el reloj: el paquete vence en 10 días
        // con tres sesiones sin usar, que es el caso que dispara el
        // aviso de «por vencer».
        await usarDelPaquete(db, c, {
          paqueteId,
          componenteId: componenteBano,
          pacienteId: cliente.paciente_id,
          servicioId: bano,
        });
        resumen.consumos++;
        await db.query(
          `UPDATE fid_paquetes SET vence_en = current_date + 10 WHERE id = $1 AND tenant_id = $2`,
          [paqueteId, tenantId]
        );
      }

      if (caso === "agotado y renovado") {
        for (let k = 0; k < 5; k++) {
          await usarDelPaquete(db, c, {
            paqueteId,
            componenteId: componenteBano,
            pacienteId: cliente.paciente_id,
            servicioId: bano,
          });
          resumen.consumos++;
        }
        // LA RENOVACIÓN: el mismo cliente compra otro. Queda con dos
        // paquetes —uno agotado y uno nuevo—, que es lo que hace
        // visible el historial.
        await venderYCobrar(db, c, {
          plantillaId: groom.id,
          propietarioId: cliente.propietario_id,
          pacienteId: cliente.paciente_id,
          precio: Number(groom.precio),
        });
        resumen.paquetes++;
      }

      if (caso === "congelado") {
        await congelar(db, tenantId, c.personaId, {
          paqueteId,
          motivo: "La familia viaja un mes y la perra se queda con la abuela.",
        });
        resumen.congelados++;
      }

      if (caso === "cancelado con reembolso") {
        await usarDelPaquete(db, c, {
          paqueteId,
          componenteId: componenteBano,
          pacienteId: cliente.paciente_id,
          servicioId: bano,
        });
        resumen.consumos++;
        // COMO CRÉDITO A FAVOR: no es devolver dinero, es reconocer una
        // deuda. Y es lo que después se usa en caja, más abajo.
        await cancelar(db, tenantId, c.personaId, {
          paqueteId,
          motivo: "Se muda de provincia y no va a poder venir.",
          comoCredito: true,
        });
        resumen.cancelados++;
      }
    });
  }

  // --- 3. El crédito a favor, usado en caja --------------------------
  // EL CLIENTE DEL CRÉDITO es el del paquete cancelado: su reembolso
  // quedó como crédito a favor. Se busca por caso y no por posición.
  const clienteConCredito = await conAlcanceTenant(tenantId, async (db) => {
    const q = await db.query<{ propietario_id: string }>(
      `SELECT id AS propietario_id FROM propietarios WHERE tenant_id = $1 AND nombre = $2`,
      [tenantId, `${PREFIJO} · Cancelado con reembolso`]
    );
    return q.rows[0] ?? null;
  });
  if (clienteConCredito) {
    await conAlcanceTenant(tenantId, async (db) => {
      const saldo = await saldoAFavor(db, deudorCliente(clienteConCredito.propietario_id));
      if (saldo <= 0) return;

      const cuenta = await abrirCuenta(db, tenantId, {
        propietarioId: clienteConCredito.propietario_id,
        sesionId: c.sesionId,
      });
      const consulta = ids.consulta;
      if (!consulta) return;
      await agregarCargo(db, tenantId, {
        cuentaId: cuenta.id,
        servicioId: consulta,
        cantidad: 1,
        origen: "mostrador",
        personaId: c.personaId,
      });
      // EL CRÉDITO ENTRA COMO MEDIO DE PAGO, igual que el efectivo: es
      // el camino que ya existía para los anticipos del 08b. Lo que
      // falte se paga en efectivo.
      // EL SALDO DE LA CUENTA, con su IVA: ver la nota de `venderYCobrar`.
      const totalConsulta = (await totalDeCuenta(db, cuenta.id)).saldo;
      const porCredito = Math.min(saldo, totalConsulta);
      const medios = [{ medio: "anticipo", monto: porCredito }];
      if (totalConsulta > porCredito) {
        medios.push({ medio: "01", monto: totalConsulta - porCredito });
      }
      await cobrar(db, tenantId, {
        cuentaId: cuenta.id,
        sesionId: c.sesionId,
        medios,
        personaId: c.personaId,
      });
      resumen.creditoUsado = porCredito;
    });
  }

  // --- 4. Los referidos ----------------------------------------------
  //
  // UN CLIENTE CON DOS PREMIADOS Y UNO PENDIENTE. Los tres referidos se
  // crean acá porque tienen que ser clientes NUEVOS DE VERDAD: uno con
  // historia en la clínica se rechaza, y con razón.
  //
  // VA EN TRES TRANSACCIONES Y NO EN UNA, y el motivo es un defecto real
  // que esta corrida encontró: `emitir` —el facturador— abre su PROPIA
  // transacción con `conAlcanceTenant`, así que no ve lo que la
  // transacción de afuera todavía no comiteó. Crear el cliente y
  // cobrarle en la misma transacción falla con una violación de llave
  // foránea sobre `fact_comprobantes.receptor_propietario_id`: el
  // comprobante se escribe en una transacción donde ese cliente todavía
  // no existe. Es la misma familia del «commit diferido» ya anotada en
  // el repositorio. Separar las transacciones es lo correcto acá, y
  // queda escrito para que nadie las vuelva a juntar.

  // 4.a — la configuración del programa.
  await conAlcanceTenant(tenantId, async (db) => {
    await guardarConfiguracion(db, tenantId, c.personaId, {
      activo: true,
      beneficioRefiere: { tipo: "credito", monto: 10000 },
      // EL 10 % Y NO EL 20 % DEL EJEMPLO DEL PROMPT: la clínica de
      // demostración tiene su tope de descuento sin autorización en 10 %,
      // y `guardarConfiguracion` rechaza —bien— cualquier beneficio que
      // lo pase. La demostración no sube la política para que le quepa el
      // ejemplo: muestra el programa dentro de las reglas de la clínica,
      // que es lo que va a pasar en una clínica de verdad.
      beneficioReferido: { tipo: "descuento", porcentaje: 10 },
      // SIN MONTO MÍNIMO: la condición es que la primera visita esté
      // PAGADA, no que haya sido grande. Un mínimo acá haría que un
      // referido que vino por una consulta de ₡25 000 no califique, y
      // eso es justo el referido que la clínica quiere.
      montoMinimo: null,
      diasParaCalificar: 90,
      beneficioVenceDias: 180,
      topeAnual: 10,
      rechazarMismoContacto: true,
      textoParaCompartir:
        "Si le gustó cómo atendemos a su mascota, recomiéndenos: su amigo recibe un " +
        "descuento en su primera visita y usted un crédito para la suya.",
    });
  });

  const NOMBRES_REFERIDOS = [
    `${PREFIJO} · Referido premiado 1`,
    `${PREFIJO} · Referido premiado 2`,
    `${PREFIJO} · Referido pendiente`,
  ];
  const TELEFONOS_REFERIDOS = ["70159001", "70159002", "70159003"];

  // 4.b — los tres clientes nuevos y su registro con el código. Comitea
  // acá, así que el cobro de 4.c ya los ve.
  const referidos = await conAlcanceTenant(tenantId, async (db) => {
    // EL EMBAJADOR es el cliente del paquete vigente: el que está
    // contento, que es el único que recomienda.
    const emb = await db.query<{ id: string }>(
      `SELECT id FROM propietarios WHERE tenant_id = $1 AND nombre = $2`,
      [tenantId, `${PREFIJO} · Vigente con consumos`]
    );
    if (emb.rows.length === 0) return [];
    const codigo = await codigoDe(db, tenantId, emb.rows[0].id);

    const salida: Array<{ id: string; paga: boolean }> = [];
    for (let i = 0; i < NOMBRES_REFERIDOS.length; i++) {
      const ya = await db.query<{ id: string }>(
        `SELECT id FROM propietarios WHERE tenant_id = $1 AND nombre = $2`,
        [tenantId, NOMBRES_REFERIDOS[i]]
      );
      if (ya.rows.length > 0) continue;

      const nuevo = await db.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
         VALUES ($1,$2,$3,$4) RETURNING id`,
        [tenantId, NOMBRES_REFERIDOS[i], TELEFONOS_REFERIDOS[i], `demo15b-${i}@ejemplo.test`]
      );
      const res = await registrar(db, tenantId, c.personaId, {
        codigo,
        referidoId: nuevo.rows[0].id,
      });
      if (res.estado !== "pendiente") {
        console.log(`  (el referido ${i + 1} quedó «${res.estado}»: ${res.motivo ?? ""})`);
        continue;
      }
      resumen.referidos++;
      // LOS DOS PRIMEROS PAGAN SU PRIMERA VISITA: eso es lo que los hace
      // calificar. El tercero queda pendiente a propósito.
      salida.push({ id: nuevo.rows[0].id, paga: i < 2 });
    }
    return salida;
  });

  // 4.c — la primera visita pagada de los dos primeros, cada una en su
  // transacción (el facturador abre la suya).
  for (const r of referidos.filter((x) => x.paga)) {
    await conAlcanceTenant(tenantId, async (db) => {
      const cuenta = await abrirCuenta(db, tenantId, {
        propietarioId: r.id,
        sesionId: c.sesionId,
      });
      await agregarCargo(db, tenantId, {
        cuentaId: cuenta.id,
        servicioId: ids.consulta ?? undefined,
        cantidad: 1,
        origen: "mostrador",
        personaId: c.personaId,
      });
      const total = (await totalDeCuenta(db, cuenta.id)).saldo;
      await cobrar(db, tenantId, {
        cuentaId: cuenta.id,
        sesionId: c.sesionId,
        medios: [{ medio: "01", monto: total }],
        personaId: c.personaId,
      });
    });
  }

  // 4.d — la calificación, que es lo que otorga los dos beneficios.
  await conAlcanceTenant(tenantId, async (db) => {
    const otorgado = await calificarYOtorgar(db, tenantId);
    resumen.premiados = otorgado.premiados;
  });

  console.log("\nResumen:");
  for (const [k, v] of Object.entries(resumen)) console.log(`  ${k}: ${v}`);
  console.log(
    "\nPara verlo: Fidelización › Paquetes (el catálogo, los vendidos con sus cinco estados y " +
      "el pasivo), Fidelización › Referidos (el reporte y los embajadores), la ficha de un " +
      "cliente › «Paquetes y referidos», y la cabecera de su mascota (la insignia)."
  );
  await pool.end();
}

void main();
