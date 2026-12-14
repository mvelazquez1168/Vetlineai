// Prompt 15b — paquetes prepagados y referidos.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_paquetes_y_referidos_15b.ts
//
// SIN --transpile-only: con él se tapan los errores de tipo.
//
// ---------------------------------------------------------------------
// LOS DOCE CASOS DE LA §F, Y EL FIXTURE QUE LOS HACE MEDIBLES
// ---------------------------------------------------------------------
//
// Números redondos y calculables a mano, como en el 10b: un paquete de
// 5 baños a ₡40 000 cuando la lista son ₡50 000 da un valor de
// referencia de ₡8 000 por baño, y entonces «cuánto queda de pasivo
// después de 3 baños» tiene UNA respuesta: ₡16 000.
//
// La clínica se borra al final.
// ---------------------------------------------------------------------

import { PoolClient } from "pg";
import { pool } from "../db";
import { fechaHoyEnZona } from "../fecha";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  borrarPlantilla,
  economia,
  guardarPlantilla,
  NoSePuedeBorrar,
  plantillas,
  restriccionesIncumplidas,
  venderPaquete,
} from "../fidelizacion/paquetes";
import {
  coberturas,
  consumir,
  consumosDe,
  mejorCobertura,
  paquetesDelCliente,
} from "../fidelizacion/consumoPaquetes";
import {
  ajustarSaldo,
  calcularReembolso,
  cancelar,
  congelar,
  extender,
  reactivar,
  transferir,
  vencerLosQueCorresponden,
} from "../fidelizacion/operacionesPaquetes";
import {
  beneficiosPendientes,
  calificarYOtorgar,
  codigoDe,
  configuracion,
  datosPublicos,
  embajadores,
  guardarConfiguracion,
  marcarBeneficioAplicado,
  registrar,
  reporte,
  vencerBeneficios,
} from "../fidelizacion/referidos";
import {
  ingresoReconocido,
  pasivo,
  rentabilidadPorPlantilla,
} from "../finanzas/paquetesPrepagados";
import { avisosDePaquetes } from "../fidelizacion/avisosPaquetes";
import { saldoAFavor } from "../ventas/credito";
import { porLineaDeNegocio } from "../metricas/diccionario";
import { agregarCargo } from "../ventas/cuentas";
import { abrirAtencion, agregarItem, cerrarAtencion } from "../expediente/atencion";
import {
  itemsConCobertura,
  marcarItemConPaquete,
} from "../fidelizacion/paquetesEnAtencion";

const PREFIJO = "probe-paquetes";
// EL DIA DE LA CLINICA, igual que el codigo que se esta probando
// (D-010). Con el dia UTC, a partir de las 18:00 de Costa Rica el
// fixture fechaba todo un dia adelante y las aserciones de vencimiento
// fallaban sin que nada estuviera roto.
const HOY = fechaHoyEnZona("America/Costa_Rica");

let numeroDeCuenta = 950000;
const siguienteNumero = () => ++numeroDeCuenta;

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}
function casi(a: number, b: number, tol = 2): boolean {
  return Math.abs(a - b) <= tol;
}
function sumarDias(iso: string, dias: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

async function limpiar() {
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

interface Fixture {
  tenantId: string;
  personaId: string;
  cliente: string;
  clienteNuevo: string;
  perro: string;
  gato: string;
  cachorro: string;
  bano: string;
  vacuna: { servicioId: string };
  cajaId: string;
  sesionId: string;
  bodegaId: string;
}

async function sembrar(tenantId: string): Promise<Fixture> {
  return conAlcanceTenant(tenantId, async (db) => {
    const persona = (
      await db.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, es_medico, es_admin_clinica, colegiatura, password_hash)
         VALUES ($1,'Dra. de los Paquetes',$2,true,true,'VET-15B','x') RETURNING id`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      )
    ).rows[0].id;

    const cliente = async (nombre: string, tel: string) =>
      (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
           VALUES ($1,$2,$3,$4) RETURNING id`,
          [tenantId, nombre, tel, `${tel}@probe.test`]
        )
      ).rows[0].id;
    const doñaMarcela = await cliente("Marcela Ureña", "70001001");
    const nuevo = await cliente("Laura Nueva", "70001002");

    const paciente = async (
      propietario: string,
      nombre: string,
      especie: string,
      expediente: number,
      nacimiento: string | null
    ) =>
      (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes
             (tenant_id, propietario_id, nombre, especie, numero_expediente, fecha_nacimiento)
           VALUES ($1,$2,$3,$4,$5,$6::date) RETURNING id`,
          [tenantId, propietario, nombre, especie, expediente, nacimiento]
        )
      ).rows[0].id;
    // Luna: perra de 3 años. Mishi: gata. Toby: cachorro de 10 semanas.
    const luna = await paciente(doñaMarcela, "Luna", "Canino", 1, sumarDias(HOY, -365 * 3));
    const mishi = await paciente(doñaMarcela, "Mishi", "Felino", 2, sumarDias(HOY, -365 * 2));
    const toby = await paciente(doñaMarcela, "Toby", "Canino", 3, sumarDias(HOY, -70));

    const bodega = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_bodegas (tenant_id, codigo, nombre) VALUES ($1,'PRI','Principal') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;

    // El baño: ₡10 000 de lista. Cinco baños son ₡50 000.
    const bano = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_servicios
           (tenant_id, codigo, nombre, linea_negocio, especialidad, precio, duracion_min, codigo_cabys)
         VALUES ($1,'BAN','Baño mediano','grooming','medicina_general',10000,60,'8312300000000')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const vacuna = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_servicios
           (tenant_id, codigo, nombre, linea_negocio, especialidad, precio, duracion_min, codigo_cabys)
         VALUES ($1,'VAC','Vacuna polivalente','vacunacion','medicina_general',12000,15,'8512200000000')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;

    const caja = (
      await db.query<{ id: string }>(
        `INSERT INTO vta_cajas (tenant_id, nombre, bodega_id) VALUES ($1,'Caja 1',$2) RETURNING id`,
        [tenantId, bodega]
      )
    ).rows[0].id;
    const sesion = (
      await db.query<{ id: string }>(
        `INSERT INTO vta_sesiones_caja (tenant_id, caja_id, estado, abierta_por, fondo_crc)
         VALUES ($1,$2,'abierta',$3,0) RETURNING id`,
        [tenantId, caja, persona]
      )
    ).rows[0].id;

    return {
      tenantId,
      personaId: persona,
      cliente: doñaMarcela,
      clienteNuevo: nuevo,
      perro: luna,
      gato: mishi,
      cachorro: toby,
      bano,
      vacuna: { servicioId: vacuna },
      cajaId: caja,
      sesionId: sesion,
      bodegaId: bodega,
    };
  });
}

async function abrirCuenta(db: PoolClient, f: Fixture): Promise<string> {
  const r = await db.query<{ id: string }>(
    `INSERT INTO vta_cuentas (tenant_id, propietario_id, numero, estado, sesion_id)
     VALUES ($1,$2,$3,'abierta',$4) RETURNING id`,
    [f.tenantId, f.cliente, siguienteNumero(), f.sesionId]
  );
  return r.rows[0].id;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_paquetes_y_referidos_15b");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  const vecina = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-vecina`, `${PREFIJO}-vecina@probe.test`]
    )
  ).rows[0].id;
  for (const t of [tenantId, vecina]) {
    for (const modulo of ["expediente", "ventas", "inventario", "finanzas", "crm", "facturacion"]) {
      await pool.query(
        `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
         ON CONFLICT DO NOTHING`,
        [t, modulo]
      );
    }
  }

  try {
    const f = await sembrar(tenantId);

    // =================================================================
    console.log("\n=== 1. La economía del paquete, antes de guardarlo ===");

    const eco = await conAlcanceTenant(tenantId, (db) =>
      economia(db, tenantId, {
        precio: 40000,
        componentes: [{ etiqueta: "Baño", servicioId: f.bano, cantidad: 5 }],
      })
    );
    assert(casi(eco.precioDeLista, 50000), "5 baños a ₡10 000 son ₡50 000 de lista", eco.precioDeLista);
    assert(
      casi(eco.ahorroCliente, 10000) && eco.ahorroPct === 20,
      "y a ₡40 000 el cliente ahorra ₡10 000, el 20 %",
      { ahorro: eco.ahorroCliente, pct: eco.ahorroPct }
    );
    assert(
      eco.componentesSinCosto === 1 && !eco.bajoElMinimo,
      "el baño no tiene receta de insumos: se cuenta como SIN COSTO y no se lo acusa de bajo margen",
      { sinCosto: eco.componentesSinCosto, bajo: eco.bajoElMinimo }
    );

    // =================================================================
    console.log("\n=== 2. La plantilla y su versión ===");

    const plantilla = await conAlcanceTenant(tenantId, (db) =>
      guardarPlantilla(db, tenantId, f.personaId, {
        codigo: "GROOM5",
        nombre: "Grooming 5 baños",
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
        componentes: [{ etiqueta: "Baño mediano", servicioId: f.bano, cantidad: 5 }],
      })
    );
    assert(plantilla.version === 1, "la primera versión es la 1", plantilla.version);

    const conValor = await conAlcanceTenant(tenantId, (db) => plantillas(db, tenantId));
    assert(
      casi(conValor[0].componentes[0].valorReferencia, 8000),
      "EL VALOR DE REFERENCIA ES ₡8 000: el precio de lista con el descuento del paquete",
      conValor[0].componentes[0].valorReferencia
    );

    // =================================================================
    console.log("\n=== 3. Las restricciones por especie y por edad ===");

    const paraGato = await conAlcanceTenant(tenantId, (db) =>
      restriccionesIncumplidas(db, tenantId, plantilla.id, f.gato)
    );
    assert(
      paraGato.length === 1 && paraGato[0].includes("Canino"),
      "a una gata no se le vende un paquete de perros, y el motivo lo dice",
      paraGato
    );
    const paraPerra = await conAlcanceTenant(tenantId, (db) =>
      restriccionesIncumplidas(db, tenantId, plantilla.id, f.perro)
    );
    assert(paraPerra.length === 0, "y a la perra sí", paraPerra);

    // Un paquete de senior: 7 años o más.
    const senior = await conAlcanceTenant(tenantId, (db) =>
      guardarPlantilla(db, tenantId, f.personaId, {
        codigo: "SENIOR",
        nombre: "Healthcheck senior",
        categoria: "senior",
        precio: 50000,
        alcance: "una_mascota",
        restricciones: { edadMinMeses: 84 },
        vigenciaDias: 30,
        vigenciaDesde: "primer_uso",
        alVencer: "credito",
        alVencerPct: 100,
        cancelacion: "completo",
        facturaAl: "consumir",
        codigoCabys: "8512200000000",
        componentes: [{ etiqueta: "Consulta", servicioId: f.vacuna.servicioId, cantidad: 1 }],
      })
    );
    const paraJoven = await conAlcanceTenant(tenantId, (db) =>
      restriccionesIncumplidas(db, tenantId, senior.id, f.perro)
    );
    assert(
      paraJoven.some((m) => m.includes("año")),
      "un paquete de senior no se le vende a una perra de 3 años",
      paraJoven
    );

    // =================================================================
    console.log("\n=== 4. La venta ===");

    const venta = await conAlcanceTenant(tenantId, async (db) => {
      const cuenta = await abrirCuenta(db, f);
      return venderPaquete(db, tenantId, f.personaId, {
        plantillaId: plantilla.id,
        cuentaId: cuenta,
        propietarioId: f.cliente,
        pacienteId: f.perro,
      });
    });
    assert(
      venta.saldos.length === 1 && venta.saldos[0].total === 5,
      "el paquete nace con 5 sesiones",
      venta.saldos
    );
    assert(
      venta.vence === sumarDias(HOY, 180),
      "y vence 180 días después de la compra",
      venta.vence
    );

    const delCliente = await conAlcanceTenant(tenantId, (db) =>
      paquetesDelCliente(db, tenantId, f.cliente)
    );
    assert(
      casi(delCliente[0].pasivo, 40000),
      "EL PASIVO INICIAL SON LOS ₡40 000 COMPLETOS: 5 × ₡8 000",
      delCliente[0].pasivo
    );
    assert(
      delCliente[0].insignia.includes("quedan 5 de 5"),
      "la insignia dice lo que queda y hasta cuándo",
      delCliente[0].insignia
    );

    // =================================================================
    console.log("\n=== 5. El consumo, y el que vence antes gana ===");

    // Un segundo paquete igual que vence ANTES: es el que tiene que
    // usarse primero.
    const venta2 = await conAlcanceTenant(tenantId, async (db) => {
      const cuenta = await abrirCuenta(db, f);
      const v = await venderPaquete(db, tenantId, f.personaId, {
        plantillaId: plantilla.id,
        cuentaId: cuenta,
        propietarioId: f.cliente,
        pacienteId: f.perro,
      });
      await db.query(`UPDATE fid_paquetes SET vence_en = $2::date WHERE id = $1`, [
        v.id,
        sumarDias(HOY, 10),
      ]);
      return v;
    });

    const mejor = await conAlcanceTenant(tenantId, (db) =>
      mejorCobertura(db, tenantId, {
        propietarioId: f.cliente,
        pacienteId: f.perro,
        servicioId: f.bano,
      })
    );
    assert(
      mejor?.paqueteId === venta2.id,
      "CON DOS PAQUETES QUE CUBREN LO MISMO, SE USA EL QUE VENCE ANTES",
      { elegido: mejor?.paqueteId === venta2.id ? "el que vence en 10 días" : "el otro" }
    );

    const consumo = await conAlcanceTenant(tenantId, (db) =>
      consumir(db, tenantId, f.personaId, {
        paqueteId: venta2.id,
        componenteId: venta2.saldos[0].componenteId,
        pacienteId: f.perro,
        servicioId: f.bano,
      })
    );
    assert(
      casi(consumo.valorReconocido, 8000) && consumo.disponible === 4,
      "consumir un baño reconoce ₡8 000 y deja 4",
      { valor: consumo.valorReconocido, quedan: consumo.disponible }
    );

    const trasUnConsumo = await conAlcanceTenant(tenantId, (db) =>
      paquetesDelCliente(db, tenantId, f.cliente)
    );
    const p2 = trasUnConsumo.find((x) => x.id === venta2.id);
    assert(casi(p2?.pasivo ?? 0, 32000), "y el pasivo de ese paquete baja a ₡32 000", p2?.pasivo);

    // =================================================================
    console.log("\n=== 6. El intervalo mínimo ===");

    const conIntervalo = await conAlcanceTenant(tenantId, (db) =>
      guardarPlantilla(db, tenantId, f.personaId, {
        codigo: "DESPAR",
        nombre: "Desparasitación mensual",
        categoria: "preventivo",
        precio: 24000,
        alcance: "una_mascota",
        vigenciaDias: 180,
        vigenciaDesde: "compra",
        alVencer: "se_pierde",
        cancelacion: "sin_reembolso",
        facturaAl: "vender",
        codigoCabys: "8512200000000",
        componentes: [
          {
            etiqueta: "Desparasitación",
            servicioId: f.vacuna.servicioId,
            cantidad: 6,
            intervaloMinDias: 30,
          },
        ],
      })
    );
    const ventaInt = await conAlcanceTenant(tenantId, async (db) => {
      const cuenta = await abrirCuenta(db, f);
      return venderPaquete(db, tenantId, f.personaId, {
        plantillaId: conIntervalo.id,
        cuentaId: cuenta,
        propietarioId: f.cliente,
        pacienteId: f.perro,
      });
    });
    await conAlcanceTenant(tenantId, (db) =>
      consumir(db, tenantId, f.personaId, {
        paqueteId: ventaInt.id,
        componenteId: ventaInt.saldos[0].componenteId,
        pacienteId: f.perro,
        servicioId: f.vacuna.servicioId,
      })
    );
    let bloqueo = "";
    await conAlcanceTenant(tenantId, async (db) => {
      try {
        await consumir(db, tenantId, f.personaId, {
          paqueteId: ventaInt.id,
          componenteId: ventaInt.saldos[0].componenteId,
          pacienteId: f.perro,
          servicioId: f.vacuna.servicioId,
        });
      } catch (err) {
        bloqueo = (err as Error).message;
      }
    });
    assert(
      bloqueo.includes("30 días entre usos"),
      "EL INTERVALO MÍNIMO BLOQUEA EL SEGUNDO USO, y dice desde cuándo se puede",
      bloqueo
    );
    const coberturasInt = await conAlcanceTenant(tenantId, (db) =>
      coberturas(db, tenantId, {
        propietarioId: f.cliente,
        pacienteId: f.perro,
        servicioId: f.vacuna.servicioId,
      })
    );
    const bloqueada = coberturasInt.find((c) => c.paqueteId === ventaInt.id);
    assert(
      bloqueada?.bloqueo !== null && bloqueada?.autorizable === true,
      "la cobertura viene con su bloqueo y marcada como AUTORIZABLE: es una regla de la clínica",
      { bloqueo: bloqueada?.bloqueo, autorizable: bloqueada?.autorizable }
    );
    const autorizado = await conAlcanceTenant(tenantId, (db) =>
      consumir(db, tenantId, f.personaId, {
        paqueteId: ventaInt.id,
        componenteId: ventaInt.saldos[0].componenteId,
        pacienteId: f.perro,
        servicioId: f.vacuna.servicioId,
        autorizadoPor: f.personaId,
        autorizacionMotivo: "El cliente se va de viaje la semana que viene",
      })
    );
    assert(autorizado.disponible === 4, "y con autorización y motivo sí se puede usar", autorizado.disponible);
    const historial = await conAlcanceTenant(tenantId, (db) =>
      consumosDe(db, tenantId, ventaInt.id)
    );
    assert(
      historial.some((h) => h.autorizado && h.motivo?.includes("viaje")),
      "el consumo autorizado queda con su motivo en el historial",
      historial.filter((h) => h.autorizado).map((h) => h.motivo)
    );
    let sinMotivo = "";
    await conAlcanceTenant(tenantId, async (db) => {
      try {
        await consumir(db, tenantId, f.personaId, {
          paqueteId: ventaInt.id,
          componenteId: ventaInt.saldos[0].componenteId,
          pacienteId: f.perro,
          servicioId: f.vacuna.servicioId,
          autorizadoPor: f.personaId,
        });
      } catch (err) {
        sinMotivo = (err as Error).message;
      }
    });
    assert(
      sinMotivo.includes("motivo"),
      "autorizar sin escribir el motivo no se puede",
      sinMotivo
    );

    // =================================================================
    console.log("\n=== 7. La versión nueva NO altera lo vendido ===");

    const v2 = await conAlcanceTenant(tenantId, (db) =>
      guardarPlantilla(db, tenantId, f.personaId, {
        codigo: "GROOM5",
        nombre: "Grooming 5 baños",
        categoria: "grooming",
        precio: 45000,
        alcance: "compartido",
        restricciones: { especies: ["Canino"] },
        vigenciaDias: 180,
        vigenciaDesde: "compra",
        alVencer: "se_pierde",
        cancelacion: "con_cargo",
        facturaAl: "vender",
        codigoCabys: "8312300000000",
        componentes: [{ etiqueta: "Baño mediano", servicioId: f.bano, cantidad: 4 }],
      })
    );
    assert(v2.version === 2, "cambiar el precio o los componentes crea la versión 2", v2.version);
    const todas = await conAlcanceTenant(tenantId, (db) => plantillas(db, tenantId));
    const vigentes = todas.filter((x) => x.codigo === "GROOM5" && x.vigente);
    assert(vigentes.length === 1 && vigentes[0].version === 2, "y solo una queda vigente", {
      vigentes: vigentes.length,
      version: vigentes[0]?.version,
    });
    const elViejo = await conAlcanceTenant(tenantId, (db) =>
      paquetesDelCliente(db, tenantId, f.cliente)
    );
    const groom1 = elViejo.find((x) => x.id === venta.id);
    assert(
      groom1?.componentes[0].total === 5,
      "EL PAQUETE YA VENDIDO SIGUE CON 5 SESIONES, no con las 4 de la versión nueva",
      groom1?.componentes[0].total
    );
    assert(
      casi(groom1?.precioCobrado ?? 0, 40000),
      "y con el precio que el cliente pagó, no el nuevo",
      groom1?.precioCobrado
    );

    // =================================================================
    console.log("\n=== 8. Congelar extiende la vigencia ===");

    await conAlcanceTenant(tenantId, (db) =>
      congelar(db, tenantId, f.personaId, {
        paqueteId: venta.id,
        motivo: "La mascota está internada",
      })
    );
    // Se retrocede el congelado 7 días para poder medir la extensión.
    await pool.query(
      `UPDATE fid_paquetes SET congelado_desde = $2::date WHERE id = $1`,
      [venta.id, sumarDias(HOY, -7)]
    );
    const reactivado = await conAlcanceTenant(tenantId, (db) =>
      reactivar(db, tenantId, f.personaId, { paqueteId: venta.id, motivo: "Ya salió de internamiento" })
    );
    assert(
      reactivado.diasExtendidos === 7 && reactivado.venceEn === sumarDias(HOY, 180 + 7),
      "CONGELAR SIETE DÍAS EXTIENDE LA VIGENCIA SIETE DÍAS",
      reactivado
    );
    let sinMotivoOp = "";
    await conAlcanceTenant(tenantId, async (db) => {
      try {
        await congelar(db, tenantId, f.personaId, { paqueteId: venta.id, motivo: "" });
      } catch (err) {
        sinMotivoOp = (err as Error).message;
      }
    });
    assert(sinMotivoOp.includes("motivo"), "y ninguna operación pasa sin motivo", sinMotivoOp);

    const extendido = await conAlcanceTenant(tenantId, (db) =>
      extender(db, tenantId, f.personaId, {
        paqueteId: venta.id,
        dias: 30,
        motivo: "Promoción de aniversario",
      })
    );
    assert(
      extendido.venceEn === sumarDias(HOY, 180 + 7 + 30),
      "extender suma sobre la fecha que tenía",
      extendido.venceEn
    );

    // =================================================================
    console.log("\n=== 9. El reembolso según la política ===");

    const reembolso = await conAlcanceTenant(tenantId, (db) =>
      calcularReembolso(db, tenantId, venta.id)
    );
    assert(
      casi(reembolso.valorNoConsumido, 40000) && casi(reembolso.cargo, 4000) && casi(reembolso.aDevolver, 36000),
      "CON «CARGO DEL 10 %»: ₡40 000 sin usar, ₡4 000 de cargo, ₡36 000 a devolver",
      reembolso
    );
    const cancelado = await conAlcanceTenant(tenantId, (db) =>
      cancelar(db, tenantId, f.personaId, {
        paqueteId: venta.id,
        motivo: "El cliente se mudó de provincia",
        comoCredito: true,
      })
    );
    assert(
      cancelado.anticipoId !== null,
      "y como crédito, deja el saldo a favor del cliente",
      cancelado.anticipoId !== null
    );
    const saldo = await conAlcanceTenant(tenantId, (db) =>
      saldoAFavor(db, { tipo: "cliente", id: f.cliente })
    );
    assert(
      casi(saldo, 36000),
      "EL CRÉDITO A FAVOR ES EL MISMO SALDO QUE LA CAJA YA SABE APLICAR: ₡36 000",
      saldo
    );

    // Y la política «sin reembolso» no devuelve nada.
    const reembolsoCero = await conAlcanceTenant(tenantId, (db) =>
      calcularReembolso(db, tenantId, ventaInt.id)
    );
    assert(
      reembolsoCero.aDevolver === 0 && reembolsoCero.politica === "sin_reembolso",
      "con «sin reembolso» no se devuelve nada, y la explicación lo dice",
      reembolsoCero.explicacion
    );

    // =================================================================
    console.log("\n=== 10. El pasivo y el ingreso cuadran con lo cobrado ===");

    const pas = await conAlcanceTenant(tenantId, (db) => pasivo(db, tenantId));
    const ing = await conAlcanceTenant(tenantId, (db) =>
      // EL RANGO SE AMPLIA UN DIA A PROPOSITO, y hay que decir por que:
      // la consulta de `ingresoReconocido` filtra con `creado_en::date`,
      // que Postgres resuelve en la zona de la SESION —UTC—, asi que un
      // consumo registrado a las 19:00 de Costa Rica cae en el dia
      // siguiente. Es la capa SQL de D-010, anotada como D-011: son 74
      // consultas con el mismo `::date` y no se tocan desde acá.
      //
      // Lo que esta prueba mide son los MONTOS, no el filtro de fechas.
      ingresoReconocido(db, tenantId, {
        desde: sumarDias(HOY, -1),
        hasta: sumarDias(HOY, 1),
      })
    );
    // Vivos: GROOM5 #2 (₡40 000 cobrados, 1 consumo) y DESPAR (₡24 000, 2 consumos).
    assert(
      casi(pas.cobrado, 64000),
      "lo cobrado por los paquetes vivos son ₡64 000 (40 000 + 24 000)",
      pas.cobrado
    );
    assert(
      casi(pas.pasivo, 32000 + 16000),
      "y el pasivo es ₡48 000: 4 baños × ₡8 000 + 4 desparasitaciones × ₡4 000",
      pas.pasivo
    );
    assert(
      casi(ing.porConsumo, 8000 + 4000 + 4000),
      "el ingreso reconocido son ₡16 000: el baño y las dos desparasitaciones",
      ing.porConsumo
    );
    assert(
      casi(pas.cobrado - pas.pasivo, ing.porConsumo),
      "LO COBRADO MENOS EL PASIVO ES EXACTAMENTE EL INGRESO RECONOCIDO",
      { cobrado: pas.cobrado, pasivo: pas.pasivo, reconocido: ing.porConsumo }
    );
    assert(
      pas.salvedades.some((s) => s.includes("diccionario del 12")),
      "y el pasivo viaja con la salvedad de que la métrica «ingresos» cuenta otra cosa",
      pas.salvedades.length
    );

    // El margen de la línea no se va a negativo por el consumo.
    const lineas = await conAlcanceTenant(tenantId, (db) =>
      porLineaDeNegocio(db, tenantId, { desde: sumarDias(HOY, -1), hasta: sumarDias(HOY, 1) })
    );
    const grooming = lineas.find((l) => l.linea === "grooming");
    assert(
      (grooming?.ingresos ?? 0) > 0,
      "EL CONSUMO DEL PAQUETE LE RECONOCE INGRESO A SU LÍNEA: grooming no queda en cero",
      grooming
    );

    const rent = await conAlcanceTenant(tenantId, (db) =>
      rentabilidadPorPlantilla(db, tenantId, { desde: sumarDias(HOY, -1), hasta: sumarDias(HOY, 1) })
    );
    const rentGroom = rent.find((x) => x.plantilla === "Grooming 5 baños");
    assert(
      rentGroom !== undefined && rentGroom.tasaConsumoPct !== null,
      "la rentabilidad por plantilla trae su TASA DE CONSUMO, que es la cifra que decide",
      { tasa: rentGroom?.tasaConsumoPct, margen: rentGroom?.margenPct }
    );

    // =================================================================
    console.log("\n=== 11. El ajuste de saldo y la transferencia ===");

    const ajustado = await conAlcanceTenant(tenantId, (db) =>
      ajustarSaldo(db, tenantId, f.personaId, {
        paqueteId: venta2.id,
        componenteId: venta2.saldos[0].componenteId,
        usado: 2,
        motivo: "Se cobró dos veces el mismo baño el martes",
      })
    );
    assert(ajustado.usado === 2, "el ajuste deja el saldo donde se dijo", ajustado);
    let fueraDeRango = "";
    await conAlcanceTenant(tenantId, async (db) => {
      try {
        await ajustarSaldo(db, tenantId, f.personaId, {
          paqueteId: venta2.id,
          componenteId: venta2.saldos[0].componenteId,
          usado: 99,
          motivo: "prueba",
        });
      } catch (err) {
        fueraDeRango = (err as Error).message;
      }
    });
    assert(fueraDeRango.includes("entre 0 y 5"), "y no deja poner más de lo que el paquete tiene", fueraDeRango);

    let noTransferible = "";
    await conAlcanceTenant(tenantId, async (db) => {
      try {
        await transferir(db, tenantId, f.personaId, {
          paqueteId: venta2.id,
          pacienteId: f.gato,
          motivo: "prueba",
        });
      } catch (err) {
        noTransferible = (err as Error).message;
      }
    });
    assert(
      noTransferible.includes("no permite transferir"),
      "una plantilla que no permite transferir no se transfiere",
      noTransferible
    );

    // =================================================================
    console.log("\n=== 12. El vencimiento y su política ===");

    // El de desparasitación vence hoy y se pierde; el senior vence y
    // deja crédito.
    const ventaSenior = await conAlcanceTenant(tenantId, async (db) => {
      await db.query(`UPDATE pacientes SET fecha_nacimiento = $2::date WHERE id = $1`, [
        f.gato,
        sumarDias(HOY, -365 * 8),
      ]);
      await db.query(`UPDATE fid_paquete_plantillas SET restricciones = '{}'::jsonb WHERE id = $1`, [
        senior.id,
      ]);
      const cuenta = await abrirCuenta(db, f);
      return venderPaquete(db, tenantId, f.personaId, {
        plantillaId: senior.id,
        cuentaId: cuenta,
        propietarioId: f.cliente,
        pacienteId: f.gato,
      });
    });
    await pool.query(`UPDATE fid_paquetes SET vence_en = $2::date WHERE id = ANY($1::uuid[])`, [
      [ventaInt.id, ventaSenior.id],
      sumarDias(HOY, -1),
    ]);
    const saldoAntes = await conAlcanceTenant(tenantId, (db) =>
      saldoAFavor(db, { tipo: "cliente", id: f.cliente })
    );
    const vencidos = await conAlcanceTenant(tenantId, (db) =>
      vencerLosQueCorresponden(db, tenantId)
    );
    assert(vencidos.vencidos === 2, "los dos paquetes vencidos se marcan", vencidos);
    assert(
      vencidos.creditosOtorgados === 1 && casi(vencidos.montoEnCreditos, 50000),
      "el de política «crédito» deja ₡50 000 a favor; el de «se pierde», nada",
      vencidos
    );
    const saldoDespues = await conAlcanceTenant(tenantId, (db) =>
      saldoAFavor(db, { tipo: "cliente", id: f.cliente })
    );
    assert(
      casi(saldoDespues - saldoAntes, 50000),
      "y ese crédito aparece en el saldo a favor que la caja aplica",
      { antes: saldoAntes, despues: saldoDespues }
    );
    const ingVenc = await conAlcanceTenant(tenantId, (db) =>
      ingresoReconocido(db, tenantId, { desde: sumarDias(HOY, -1), hasta: sumarDias(HOY, 1) })
    );
    assert(
      casi(ingVenc.porVencimiento, 16000) && casi(ingVenc.aCredito, 50000),
      "el ingreso por vencimiento son los ₡16 000 que se perdieron; los ₡50 000 de crédito NO son ingreso",
      { vencimiento: ingVenc.porVencimiento, credito: ingVenc.aCredito }
    );

    // =================================================================
    console.log("\n=== 13. Los avisos de paquete, una sola vez ===");

    // El de grooming #2 queda con 3 usadas de 5 y vence en 10 días.
    const avisos1 = await conAlcanceTenant(tenantId, (db) => avisosDePaquetes(db, tenantId));
    const avisos2 = await conAlcanceTenant(tenantId, (db) => avisosDePaquetes(db, tenantId));
    assert(
      avisos1.porVencer >= 1,
      "el paquete que vence en 10 días con sesiones sin usar dispara su aviso",
      avisos1
    );
    assert(
      avisos2.porVencer === 0 && avisos2.omitidos > 0,
      "y LA SEGUNDA CORRIDA NO LO REPITE: el aviso sale una vez por paquete",
      avisos2
    );

    // =================================================================
    console.log("\n=== 14. Referidos: la configuración y el código ===");

    const cfg = await conAlcanceTenant(tenantId, (db) => configuracion(db, tenantId));
    assert(!cfg.activo, "el programa de referidos nace APAGADO", cfg.activo);

    let tope = "";
    await conAlcanceTenant(tenantId, async (db) => {
      try {
        await guardarConfiguracion(db, tenantId, f.personaId, {
          ...cfg,
          activo: true,
          beneficioReferido: { tipo: "descuento", porcentaje: 80 },
        });
      } catch (err) {
        tope = (err as Error).message;
      }
    });
    assert(
      tope.includes("tope de la clínica"),
      "un descuento del 80 % no pasa: el tope de descuento de la clínica también rige acá",
      tope
    );

    await conAlcanceTenant(tenantId, (db) =>
      guardarConfiguracion(db, tenantId, f.personaId, {
        ...cfg,
        activo: true,
        beneficioRefiere: { tipo: "credito", monto: 10000 },
        beneficioReferido: { tipo: "descuento", porcentaje: 10 },
        topeAnual: 2,
      })
    );

    const codigo = await conAlcanceTenant(tenantId, (db) => codigoDe(db, tenantId, f.cliente));
    assert(/^MARCELA-\d{4}$/.test(codigo), "el código es NOMBRE-4DÍGITOS", codigo);
    const otraVez = await conAlcanceTenant(tenantId, (db) => codigoDe(db, tenantId, f.cliente));
    assert(otraVez === codigo, "y es ESTABLE: pedirlo dos veces da el mismo", { codigo, otraVez });

    const publico = await pool.query(`SELECT 1`).then(() => datosPublicos(pool as never, codigo));
    assert(
      publico !== null && publico.quienRefiere === "Marcela",
      "la página pública muestra solo el NOMBRE DE PILA de quien refiere",
      publico?.quienRefiere
    );
    assert(
      publico !== null && publico.beneficioTexto.includes("10 %"),
      "y el beneficio del nuevo cliente, en palabras",
      publico?.beneficioTexto
    );

    // =================================================================
    console.log("\n=== 15. El registro del referido y sus rechazos ===");

    const aSiMismo = await conAlcanceTenant(tenantId, (db) =>
      registrar(db, tenantId, f.personaId, { codigo, referidoId: f.cliente })
    );
    assert(
      aSiMismo.estado === "rechazado" && (aSiMismo.motivo ?? "").includes("sí mismo"),
      "NADIE SE REFIERE A SÍ MISMO",
      aSiMismo.motivo
    );

    const inventado = await conAlcanceTenant(tenantId, (db) =>
      registrar(db, tenantId, f.personaId, { codigo: "NOEXISTE-0000", referidoId: f.clienteNuevo })
    );
    assert(
      inventado.estado === "rechazado" && (inventado.motivo ?? "").includes("no existe"),
      "un código inventado se rechaza",
      inventado.motivo
    );

    const bueno = await conAlcanceTenant(tenantId, (db) =>
      registrar(db, tenantId, f.personaId, { codigo, referidoId: f.clienteNuevo })
    );
    assert(bueno.estado === "pendiente", "el referido bueno queda PENDIENTE, no premiado", bueno);

    const duplicado = await conAlcanceTenant(tenantId, (db) =>
      registrar(db, tenantId, f.personaId, { codigo, referidoId: f.clienteNuevo })
    );
    assert(
      duplicado.estado === "rechazado" && (duplicado.motivo ?? "").includes("ya está registrado"),
      "EL REFERIDO DUPLICADO SE RECHAZA",
      duplicado.motivo
    );

    // Un cliente con historia no es nuevo.
    const conHistoria = await conAlcanceTenant(tenantId, async (db) => {
      const otro = await db.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono) VALUES ($1,'Viejo Cliente','70001003')
         RETURNING id`,
        [tenantId]
      );
      await db.query(
        `INSERT INTO vta_cuentas (tenant_id, propietario_id, numero, estado)
         VALUES ($1,$2,$3,'cobrada')`,
        [tenantId, otro.rows[0].id, siguienteNumero()]
      );
      return registrar(db, tenantId, f.personaId, { codigo, referidoId: otro.rows[0].id });
    });
    assert(
      conHistoria.estado === "rechazado" && (conHistoria.motivo ?? "").includes("historia"),
      "un cliente con historia en la clínica no es un referido nuevo",
      conHistoria.motivo
    );

    // =================================================================
    console.log("\n=== 16. La calificación y el beneficio, una sola vez ===");

    // El referido paga su primera visita.
    const cobroId = await conAlcanceTenant(tenantId, async (db) => {
      const cuenta = await db.query<{ id: string }>(
        `INSERT INTO vta_cuentas (tenant_id, propietario_id, numero, estado, sesion_id)
         VALUES ($1,$2,$3,'abierta',$4) RETURNING id`,
        [tenantId, f.clienteNuevo, siguienteNumero(), f.sesionId]
      );
      // EL CARGO VA PRIMERO: la base valida que un cobro no pase lo que
      // la cuenta suma —«un cargo no se cobra dos veces»—, así que un
      // cobro sobre una cuenta vacía se rechaza. Es la clase de regla
      // que un fixture descubre y que conviene respetar en vez de
      // esquivar.
      await db.query(
        `INSERT INTO vta_cargos
           (tenant_id, cuenta_id, origen, servicio_id, descripcion, cantidad, precio_unitario,
            linea_negocio, creado_por)
         VALUES ($1,$2,'mostrador',$3,'Primera consulta',1,25000,'consulta',$4)`,
        [tenantId, cuenta.rows[0].id, f.vacuna.servicioId, f.personaId]
      );
      const cobro = await db.query<{ id: string }>(
        `INSERT INTO vta_cobros (tenant_id, cuenta_id, sesion_id, cobrado_por, total, estado)
         VALUES ($1,$2,$3,$4,25000,'aplicado') RETURNING id`,
        [tenantId, cuenta.rows[0].id, f.sesionId, f.personaId]
      );
      await db.query(`UPDATE vta_cuentas SET estado = 'cobrada' WHERE id = $1`, [
        cuenta.rows[0].id,
      ]);
      return cobro.rows[0].id;
    });
    void cobroId;

    const otorgado = await conAlcanceTenant(tenantId, (db) => calificarYOtorgar(db, tenantId));
    assert(
      otorgado.premiados === 1 && otorgado.beneficios === 2,
      "al pagar su primera visita, el referido califica y se otorgan LOS DOS beneficios",
      otorgado
    );

    const deNuevo = await conAlcanceTenant(tenantId, (db) => calificarYOtorgar(db, tenantId));
    assert(
      deNuevo.premiados === 0,
      "EL BENEFICIO SE OTORGA UNA SOLA VEZ: correrlo de nuevo no premia nada",
      deNuevo
    );

    const saldoRefiere = await conAlcanceTenant(tenantId, (db) =>
      saldoAFavor(db, { tipo: "cliente", id: f.cliente })
    );
    assert(
      casi(saldoRefiere - saldoDespues, 10000),
      "quien refirió recibió ₡10 000 de crédito a favor",
      { antes: saldoDespues, despues: saldoRefiere }
    );

    const benNuevo = await conAlcanceTenant(tenantId, (db) =>
      beneficiosPendientes(db, tenantId, f.clienteNuevo)
    );
    assert(
      benNuevo.length === 1 && benNuevo[0].texto.includes("10 %"),
      "y el referido tiene su descuento pendiente, listo para que la caja lo aplique",
      benNuevo
    );
    assert(
      benNuevo.every((b) => b.tipo !== "credito"),
      "el crédito NO se lista como beneficio pendiente: vive en el saldo a favor",
      benNuevo.map((b) => b.tipo)
    );

    await conAlcanceTenant(tenantId, (db) =>
      marcarBeneficioAplicado(db, tenantId, benNuevo[0].id, null)
    );
    const yaAplicado = await conAlcanceTenant(tenantId, (db) =>
      beneficiosPendientes(db, tenantId, f.clienteNuevo)
    );
    assert(yaAplicado.length === 0, "aplicado, deja de estar pendiente", yaAplicado.length);
    let dosVeces = "";
    await conAlcanceTenant(tenantId, async (db) => {
      try {
        await marcarBeneficioAplicado(db, tenantId, benNuevo[0].id, null);
      } catch (err) {
        dosVeces = (err as Error).message;
      }
    });
    assert(dosVeces.includes("ya se aplicó"), "y no se puede aplicar dos veces", dosVeces);

    // =================================================================
    console.log("\n=== 17. El tope anual ===");

    const tercero = await conAlcanceTenant(tenantId, async (db) => {
      const nuevos: string[] = [];
      for (let i = 0; i < 2; i += 1) {
        const p = await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono)
           VALUES ($1,$2,$3) RETURNING id`,
          [tenantId, `Referido ${i}`, `7000200${i}`]
        );
        nuevos.push(p.rows[0].id);
      }
      // El primero se premia para llegar al tope de 2.
      const r1 = await registrar(db, tenantId, f.personaId, { codigo, referidoId: nuevos[0] });
      await db.query(
        `UPDATE fid_referidos SET estado = 'premiado', premiado_en = now() WHERE id = $1`,
        [r1.referidoId]
      );
      return registrar(db, tenantId, f.personaId, { codigo, referidoId: nuevos[1] });
    });
    assert(
      tercero.estado === "rechazado" && (tercero.motivo ?? "").includes("tope"),
      "EL TOPE ANUAL CORTA: con 2 premiados y tope 2, el tercero se rechaza",
      tercero.motivo
    );

    // =================================================================
    console.log("\n=== 18. El vencimiento del crédito ===");

    await pool.query(
      `UPDATE vta_anticipos SET vence_en = $2::date
        WHERE tenant_id = $1 AND motivo LIKE 'Beneficio por referir%'`,
      [tenantId, sumarDias(HOY, -1)]
    );
    const vencidosBen = await conAlcanceTenant(tenantId, (db) => vencerBeneficios(db, tenantId));
    assert(
      vencidosBen.creditos === 1,
      "el crédito con fecha pasada se marca vencido en el saldo a favor, no solo en el beneficio",
      vencidosBen
    );
    const saldoFinal = await conAlcanceTenant(tenantId, (db) =>
      saldoAFavor(db, { tipo: "cliente", id: f.cliente })
    );
    assert(
      casi(saldoFinal, saldoRefiere - 10000),
      "Y LA CAJA YA NO LO VE: el saldo a favor baja los ₡10 000 vencidos",
      { antes: saldoRefiere, despues: saldoFinal }
    );

    // =================================================================
    console.log("\n=== 19. Los reportes de referidos ===");

    const rep = await conAlcanceTenant(tenantId, (db) => reporte(db, tenantId));
    assert(rep.registrados >= 2 && rep.premiados >= 1, "el reporte cuenta los estados", {
      registrados: rep.registrados,
      premiados: rep.premiados,
    });
    assert(
      rep.ingresoGenerado >= 25000,
      "y el ingreso que los referidos generaron de verdad",
      rep.ingresoGenerado
    );
    const emb = await conAlcanceTenant(tenantId, (db) => embajadores(db, tenantId));
    assert(
      emb.length >= 1 && emb[0].lectura.includes("trajo"),
      "los embajadores vienen con su lectura en palabras",
      emb[0]?.lectura
    );

    // =================================================================
    console.log("\n=== 20. Aislamiento entre clínicas ===");

    const plantillasVecina = await conAlcanceTenant(vecina, (db) => plantillas(db, vecina));
    assert(plantillasVecina.length === 0, "la vecina no ve las plantillas de la otra clínica", plantillasVecina.length);
    const pasivoVecina = await conAlcanceTenant(vecina, (db) => pasivo(db, vecina));
    assert(pasivoVecina.pasivo === 0, "ni su pasivo", pasivoVecina.pasivo);
    const codigoVecina = await datosPublicos(pool as never, codigo);
    assert(
      codigoVecina !== null,
      "el código del referido SÍ se resuelve sin sesión: es una página pública y el tenant sale del código",
      codigoVecina?.clinica
    );
    // =================================================================
    console.log("\n=== 21. La línea cobrada queda en ₡0: el ingreso se cuenta UNA vez ===");

    // EL DEFECTO QUE ESTO CIERRA, encontrado al sembrar la
    // demostración: `consumir` registraba el consumo contra el cargo
    // pero NO le bajaba el precio. Como el ingreso de un cargo ahora
    // suma el valor reconocido del paquete, la misma sesión se contaba
    // dos veces: una como venta del mostrador (₡15 000) y otra como
    // ingreso del paquete (₡8 000).
    const dobleCobro = await conAlcanceTenant(tenantId, async (db) => {
      const cuenta = await abrirCuenta(db, f);
      const cargo = await agregarCargo(db, tenantId, {
        cuentaId: cuenta,
        origen: "mostrador",
        servicioId: f.bano,
        cantidad: 1,
        pacienteId: f.perro,
        personaId: f.personaId,
      });
      const antes = await db.query<{ precio: string }>(
        `SELECT precio_unitario::text AS precio FROM vta_cargos WHERE id = $1`,
        [cargo.id]
      );
      const nuevoPaquete = await venderPaquete(db, tenantId, f.personaId, {
        plantillaId: plantilla.id,
        cuentaId: cuenta,
        propietarioId: f.cliente,
        pacienteId: f.perro,
        origen: "mostrador",
      });
      const res = await consumir(db, tenantId, f.personaId, {
        paqueteId: nuevoPaquete.id,
        componenteId: nuevoPaquete.saldos[0].componenteId,
        cargoId: cargo.id,
        pacienteId: f.perro,
        cantidad: 1,
        servicioId: f.bano,
      });
      const despues = await db.query<{ precio: string }>(
        `SELECT precio_unitario::text AS precio FROM vta_cargos WHERE id = $1`,
        [cargo.id]
      );
      return {
        antes: Number(antes.rows[0].precio),
        despues: Number(despues.rows[0].precio),
        reconocido: res.valorReconocido,
      };
    });
    assert(
      dobleCobro.antes > 0 && dobleCobro.despues === 0,
      "al usar el paquete, la línea de la cuenta baja a ₡0 (el cliente ya la pagó)",
      dobleCobro
    );
    assert(
      casi(dobleCobro.reconocido, 8000),
      "y el ingreso de esa sesión es UNO solo: el valor de referencia del paquete",
      dobleCobro.reconocido
    );

    // =================================================================
    console.log("\n=== 22. Usar el paquete DESDE LA ATENCIÓN (§A2-A3) ===");

    // EL HUECO QUE ESTO CUBRE: el consumo funcionaba en la caja y no en
    // la atención. El médico marca el ítem y el consumo pasa EN EL
    // CIERRE, cuando el cargo existe.
    const enAtencion = await conAlcanceTenant(tenantId, async (db) => {
      const paquete = await venderPaquete(db, tenantId, f.personaId, {
        plantillaId: plantilla.id,
        cuentaId: await abrirCuenta(db, f),
        propietarioId: f.cliente,
        pacienteId: f.perro,
        origen: "mostrador",
      });

      const cita = await db.query<{ id: string }>(
        `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                            duracion_minutos, motivo_consulta, estado)
         VALUES ($1,$2,$3,CURRENT_DATE,'11:00','11:30',30,'Baño','en_consulta') RETURNING id`,
        [tenantId, f.perro, f.personaId]
      );
      const atencion = await abrirAtencion(db, tenantId, {
        citaId: cita.rows[0].id,
        medicoId: f.personaId,
        tipoConsulta: "consulta_general",
      });
      await db.query(
        `UPDATE atenciones SET peso = 18, evaluacion = 'Baño del paquete.' WHERE id = $1`,
        [atencion.id]
      );
      const item = await agregarItem(
        db,
        tenantId,
        atencion.id,
        { tipo: "servicio", servicioId: f.bano, cantidad: 1 },
        f.personaId
      );

      // Lo que la pantalla de la atención ofrece.
      const cobertura = await itemsConCobertura(db, tenantId, atencion.id);
      const sugerida = cobertura.items[0]?.coberturas[0];

      // Lo que había consumido ANTES de marcar: el paquete que la
      // cobertura elige ya tiene consumos de las secciones anteriores,
      // así que lo que se mide es que marcar NO MUEVA el contador, no
      // que el contador sea cero.
      const antesDeMarcar = await db.query<{ usado: string }>(
        `SELECT usado::text FROM fid_paquete_saldos
          WHERE paquete_id = $1 AND componente_id = $2`,
        [sugerida.paqueteId, sugerida.componenteId]
      );

      // El médico lo marca.
      await marcarItemConPaquete(db, tenantId, atencion.id, item.id, {
        paqueteId: sugerida.paqueteId,
        componenteId: sugerida.componenteId,
      });

      // ANTES DE CERRAR, NADA SE DESCONTÓ: es la regla.
      //
      // Y SE MIRA EL PAQUETE QUE LA COBERTURA ELIGIÓ, no el que se
      // acaba de vender: este cliente ya tiene paquetes de las secciones
      // anteriores y la regla es «primero el que vence antes». La
      // primera versión de esta aserción miraba el paquete nuevo y daba
      // «usado: 0» con el consumo hecho en el viejo — el verificador
      // estaba mal, no el código.
      const antes = await db.query<{ usado: string }>(
        `SELECT usado::text FROM fid_paquete_saldos
          WHERE paquete_id = $1 AND componente_id = $2`,
        [sugerida.paqueteId, sugerida.componenteId]
      );

      const cierre = await cerrarAtencion(db, tenantId, atencion.id, {
        personaId: f.personaId,
        sesionId: f.sesionId,
        bodegaId: f.bodegaId,
      });

      const despues = await db.query<{ usado: string }>(
        `SELECT usado::text FROM fid_paquete_saldos
          WHERE paquete_id = $1 AND componente_id = $2`,
        [sugerida.paqueteId, sugerida.componenteId]
      );
      const cargo = await db.query<{ precio: string }>(
        `SELECT g.precio_unitario::text AS precio
           FROM vta_cargos g
           JOIN exp_atencion_items i ON i.cargo_id = g.id
          WHERE i.id = $1`,
        [item.id]
      );
      // ¿El elegido es el que vence antes de todos los que cubren?
      const todos = cobertura.items[0].coberturas;
      const masTemprano = todos
        .map((c) => c.venceEn)
        .sort()[0];
      const venceDelNuevo = (
        await db.query<{ v: string }>(`SELECT vence_en::text AS v FROM fid_paquetes WHERE id = $1`, [
          paquete.id,
        ])
      ).rows[0].v;

      return {
        ofrecida: sugerida?.paqueteNombre ?? null,
        marcarNoMovio:
          Number(antesDeMarcar.rows[0]?.usado ?? -1) === Number(antes.rows[0]?.usado ?? -2),
        usadoAntes: Number(antes.rows[0]?.usado ?? 0),
        usadoDespues: Number(despues.rows[0]?.usado ?? 0),
        precioDelCargo: Number(cargo.rows[0]?.precio ?? -1),
        cuenta: cierre.cuentaNumero,
        esElQueVenceAntes: sugerida.venceEn === masTemprano,
        venceDelNuevo,
      };
    });

    assert(
      enAtencion.ofrecida === "Grooming 5 baños",
      "la atención ofrece el paquete que cubre el ítem cargado",
      enAtencion.ofrecida
    );
    assert(
      enAtencion.marcarNoMovio,
      "MARCARLO NO DESCUENTA NADA: una atención que se descarta no le quita la sesión al cliente",
      { usadoAlMarcar: enAtencion.usadoAntes }
    );
    assert(
      enAtencion.usadoDespues === enAtencion.usadoAntes + 1 && enAtencion.precioDelCargo === 0,
      "y al CERRAR se descuenta la sesión y la línea de la cuenta queda en ₡0",
      enAtencion
    );
    assert(
      enAtencion.esElQueVenceAntes,
      "y la sesión sale del paquete QUE VENCE ANTES, no del que se acaba de vender",
      { eligio: enAtencion.ofrecida, vendidoAhora: enAtencion.venceDelNuevo }
    );

    // =================================================================
    console.log("\n=== 23. Vender DESDE UNA ATENCIÓN ABIERTA, que no tiene cuenta ===");
    // =================================================================
    //
    // DEFECTO MEDIDO EL 2026-12-03 con una llamada real: la venta desde
    // la atención devolvía «invalid input syntax for type uuid: ""» en
    // un cartel rojo. `atenciones.cuenta_id` se escribe AL CERRAR la
    // atención, así que durante la consulta vale NULL y la pantalla
    // mandaba una cadena vacía: la función A2 del 15b —vender con el
    // animal en la mesa— no podía funcionar nunca.

    const sinCuenta = await conAlcanceTenant(tenantId, async (db) => {
      const vendido = await venderPaquete(db, tenantId, f.personaId, {
        plantillaId: plantilla.id,
        cuentaId: "", // <- lo que manda una atención abierta
        propietarioId: f.cliente,
        pacienteId: f.perro,
        origen: "atencion",
      });
      const c = await db.query<{ estado: string; propietario_id: string }>(
        `SELECT estado, propietario_id FROM vta_cuentas WHERE id = $1`,
        [vendido.cuentaId]
      );
      // Y SI SE VENDE OTRO, VA A LA MISMA CUENTA: la cuenta es del
      // cliente, no de la visita. Dos cuentas abiertas del mismo
      // cliente reparten los cargos y en caja se cobra una sola.
      const otro = await venderPaquete(db, tenantId, f.personaId, {
        plantillaId: plantilla.id,
        cuentaId: "",
        propietarioId: f.cliente,
        pacienteId: f.perro,
        origen: "atencion",
      });
      return {
        cuentaId: vendido.cuentaId,
        estado: c.rows[0]?.estado,
        duenoDeLaCuenta: c.rows[0]?.propietario_id,
        segunda: otro.cuentaId,
      };
    });
    assert(
      !!sinCuenta.cuentaId && sinCuenta.estado === "abierta",
      "sin cuenta, la venta abre (o reusa) la cuenta abierta del cliente",
      sinCuenta
    );
    assert(
      sinCuenta.duenoDeLaCuenta === f.cliente,
      "y la cuenta es la de ESE cliente",
      sinCuenta.duenoDeLaCuenta
    );
    assert(
      sinCuenta.segunda === sinCuenta.cuentaId,
      "una segunda venta cae en la MISMA cuenta, no en otra",
      sinCuenta
    );

    // SIN DUEÑO NO SE PUEDE VENDER, y se dice con una frase: es el caso
    // de las 782 mascotas que la migración creó con «Dueño por
    // identificar». El error de Postgres no es un mensaje para nadie.
    const sinDueno = await conAlcanceTenant(tenantId, async (db) => {
      try {
        await venderPaquete(db, tenantId, f.personaId, {
          plantillaId: plantilla.id,
          cuentaId: "",
          propietarioId: "",
          pacienteId: f.perro,
          origen: "atencion",
        });
        return "no falló";
      } catch (err) {
        return (err as Error).message;
      }
    });
    assert(
      sinDueno.includes("dueño"),
      "sin dueño, el mensaje habla del dueño y no de un uuid",
      sinDueno
    );
    assert(
      !sinDueno.includes("uuid"),
      "y no se le muestra el error de la base a nadie",
      sinDueno
    );


    // =================================================================
    console.log("\n=== 24. Editar no duplica, y lo que nunca se vendio se borra ===");

    // EDITAR NO DUPLICA: el catalogo versiona a proposito --la v1 tiene
    // que seguir existiendo porque hay paquetes vendidos que apuntan a
    // ella-- pero la pantalla mostraba TODAS las versiones, y por eso en
    // Medicavet «editar un paquete lo duplicaba al grabar». Lo que se
    // arregla es la lista, no el versionado.
    const antesDeEditar = await conAlcanceTenant(tenantId, (db) =>
      plantillas(db, tenantId, { soloVigentes: true })
    );
    await conAlcanceTenant(tenantId, (db) =>
      guardarPlantilla(db, tenantId, f.personaId, {
        codigo: "GROOM5",
        nombre: "Grooming 5 banos (editado)",
        categoria: "grooming",
        precio: 42000,
        alcance: "compartido",
        restricciones: {},
        vigenciaDias: 180,
        vigenciaDesde: "compra",
        alVencer: "se_pierde",
        cancelacion: "con_cargo",
        cancelacionCargoPct: 10,
        facturaAl: "vender",
        codigoCabys: "8312300000000",
        lineaNegocio: "grooming",
        componentes: [{ etiqueta: "Bano mediano", servicioId: f.bano, cantidad: 5 }],
      })
    );
    const vigentesTrasEditar = await conAlcanceTenant(tenantId, (db) =>
      plantillas(db, tenantId, { soloVigentes: true })
    );
    assert(
      vigentesTrasEditar.filter((x) => x.codigo === "GROOM5").length === 1,
      "editar deja UNA sola fila vigente de GROOM5, no dos",
      vigentesTrasEditar.filter((x) => x.codigo === "GROOM5").map((x) => x.version)
    );
    assert(
      vigentesTrasEditar.length === antesDeEditar.length,
      "y la lista no crecio: es la misma cantidad de paquetes que antes de editar",
      { antes: antesDeEditar.length, despues: vigentesTrasEditar.length }
    );
    const todasLasVersiones = await conAlcanceTenant(tenantId, (db) =>
      plantillas(db, tenantId)
    );
    assert(
      todasLasVersiones.filter((x) => x.codigo === "GROOM5").length >= 2,
      "pero las versiones anteriores SIGUEN ahi: se ocultan, no se borran",
      todasLasVersiones.filter((x) => x.codigo === "GROOM5").map((x) => x.version)
    );

    // CON VENTAS NO SE BORRA. GROOM5 ya se vendio varias veces arriba.
    let noSeBorro = "";
    try {
      await conAlcanceTenant(tenantId, (db) =>
        borrarPlantilla(db, tenantId, vigentesTrasEditar.find((x) => x.codigo === "GROOM5")!.id)
      );
    } catch (e) {
      noSeBorro = e instanceof NoSePuedeBorrar ? (e as Error).message : `otro error: ${String(e)}`;
    }
    assert(
      noSeBorro.includes("no se borra") && /Desactivalo/i.test(noSeBorro),
      "un paquete YA VENDIDO no se borra, y el mensaje ofrece desactivarlo",
      noSeBorro
    );
    assert(
      !noSeBorro.includes("uuid") && !/constraint|violates/i.test(noSeBorro),
      "y lo dice en castellano, no con el error de la clave foranea",
      noSeBorro
    );
    const sigueAhi = await conAlcanceTenant(tenantId, (db) =>
      plantillas(db, tenantId, { soloVigentes: true })
    );
    assert(
      sigueAhi.some((x) => x.codigo === "GROOM5"),
      "y el paquete sigue en el catalogo: el intento no borro nada a medias"
    );

    // SIN VENTAS SI SE BORRA, Y SE BORRAN TODAS SUS VERSIONES.
    await conAlcanceTenant(tenantId, (db) =>
      guardarPlantilla(db, tenantId, f.personaId, {
        codigo: "NUNCAUSADO",
        nombre: "Paquete que nadie compro",
        categoria: "grooming",
        precio: 15000,
        alcance: "compartido",
        restricciones: {},
        vigenciaDias: 90,
        vigenciaDesde: "compra",
        alVencer: "se_pierde",
        cancelacion: "completo",
        cancelacionCargoPct: 0,
        facturaAl: "vender",
        codigoCabys: "8312300000000",
        lineaNegocio: "grooming",
        componentes: [{ etiqueta: "Bano mediano", servicioId: f.bano, cantidad: 2 }],
      })
    );
    // y se edita una vez, para que tenga dos versiones que borrar
    const segunda = await conAlcanceTenant(tenantId, (db) =>
      guardarPlantilla(db, tenantId, f.personaId, {
        codigo: "NUNCAUSADO",
        nombre: "Paquete que nadie compro (v2)",
        categoria: "grooming",
        precio: 16000,
        alcance: "compartido",
        restricciones: {},
        vigenciaDias: 90,
        vigenciaDesde: "compra",
        alVencer: "se_pierde",
        cancelacion: "completo",
        cancelacionCargoPct: 0,
        facturaAl: "vender",
        codigoCabys: "8312300000000",
        lineaNegocio: "grooming",
        componentes: [{ etiqueta: "Bano mediano", servicioId: f.bano, cantidad: 2 }],
      })
    );
    assert(segunda.version === 2, "el paquete sin ventas llego a la version 2", segunda.version);
    const borrado = await conAlcanceTenant(tenantId, (db) =>
      borrarPlantilla(db, tenantId, segunda.id)
    );
    assert(
      borrado.borradas === 2,
      "borrar SE LLEVA LAS DOS VERSIONES: dejar la v1 seria un medio borrado que nadie puede explicar",
      borrado.borradas
    );
    const trasBorrar = await conAlcanceTenant(tenantId, (db) => plantillas(db, tenantId));
    assert(
      !trasBorrar.some((x) => x.codigo === "NUNCAUSADO"),
      "y no queda ninguna version en el catalogo"
    );
    const compsHuerfanos = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM fid_paquete_componentes c
          WHERE c.tenant_id = $1
            AND NOT EXISTS (SELECT 1 FROM fid_paquete_plantillas p WHERE p.id = c.plantilla_id)`,
        [tenantId]
      )
    );
    assert(
      compsHuerfanos.rows[0].n === "0",
      "ni componentes huerfanos apuntando a una plantilla que ya no esta",
      compsHuerfanos.rows[0].n
    );

  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones.`);
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
