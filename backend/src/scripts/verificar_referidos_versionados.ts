// Punto 15 de la cola — referidos versionados y por línea de negocio.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_referidos_versionados.ts
//
// SIN --transpile-only: con él se tapan los errores de tipo.
//
// ---------------------------------------------------------------------
// LO QUE ESTE VERIFICADOR TIENE QUE PODER VER FALLAR
// ---------------------------------------------------------------------
//
// Las tres aserciones que el prompt pide, y que son justamente las que
// un cambio futuro puede romper sin que nada se queje:
//
//   1. **cambiar de versión no cambia la promesa de un referido viejo.**
//      Se registra un referido con la versión 1 («₡10 000 de crédito»),
//      se cambia el programa a otra cosa, y recién entonces el referido
//      califica: tiene que recibir ₡10 000.
//   2. **la regla por línea elige bien.** Dos referidos iguales, uno que
//      estrena con un baño y otro con una consulta, tienen que cobrar
//      beneficios distintos.
//   3. **el tope y la protección de margen se respetan en la caja.** Con
//      números calculables a mano: una línea de ₡45 000 que cuesta
//      ₡38 000, un 20 % que daría ₡9 000, y un margen mínimo del 15 %
//      que deja descontar solo ₡1 300.
//
// La clínica se borra al final.
// ---------------------------------------------------------------------

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { fechaHoyEnZona } from "../fecha";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  beneficiosPendientes,
  calificarYOtorgar,
  codigoDe,
  guardarConfiguracion,
  registrar,
} from "../fidelizacion/referidos";
import {
  guardarReglas,
  versionVigente,
  versiones,
} from "../fidelizacion/programaVersiones";
import { BeneficioInvalido, validarBeneficio } from "../fidelizacion/beneficioDeReferido";
import { tableroDeVersiones } from "../fidelizacion/tableroDeVersiones";
import {
  BeneficioNoAplicable,
  aplicarBeneficioALinea,
} from "../fidelizacion/beneficioEnCaja";
import { saldoAFavor } from "../ventas/credito";

const PREFIJO = "probe-referidos-v";
const HOY = fechaHoyEnZona("America/Costa_Rica");

let numeroDeCuenta = 980000;
const siguienteNumero = () => ++numeroDeCuenta;

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}
const casi = (a: number, b: number, tol = 2) => Math.abs(a - b) <= tol;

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
  embajador: string;
  deGrooming: string;
  deClinica: string;
  bano: string;
  consulta: string;
  alimento: string;
  productoAlimento: string;
  presentacionAlimento: string;
  sesionId: string;
}

async function sembrar(tenantId: string): Promise<Fixture> {
  return conAlcanceTenant(tenantId, async (db) => {
    const persona = (
      await db.query<{ id: string }>(
        `INSERT INTO personas
           (tenant_id, nombre, email, es_medico, es_admin_clinica, colegiatura, password_hash)
         VALUES ($1,'Dra. de los Referidos',$2,true,true,'VET-15V','x') RETURNING id`,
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

    const embajador = await cliente("Marcela Ureña", "70002001");
    const deGrooming = await cliente("Laura Baño", "70002002");
    const deClinica = await cliente("Pedro Consulta", "70002003");

    const bodega = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_bodegas (tenant_id, codigo, nombre) VALUES ($1,'PRI','Principal')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;

    const bano = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_servicios
           (tenant_id, codigo, nombre, linea_negocio, especialidad, precio, duracion_min, codigo_cabys)
         VALUES ($1,'BAN','Baño mediano','grooming','medicina_general',10000,60,'8312300000000')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const consulta = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_servicios
           (tenant_id, codigo, nombre, linea_negocio, especialidad, precio, duracion_min, codigo_cabys)
         VALUES ($1,'CON','Consulta general','consulta','medicina_general',25000,30,'8512200000000')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;

    // EL SACO DE ALIMENTO: lo que hace medible la protección de margen.
    // Se vende a ₡45 000 y su insumo cuesta ₡38 000, así que el costo
    // directo de la línea es ₡38 000 y el piso con el 15 % de margen son
    // ₡43 700.
    const producto = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_productos (tenant_id, codigo, nombre, linea_negocio, categoria, unidad_base)
         VALUES ($1,'ALI','Saco de alimento 15 kg','farmacia','Alimento','unidad') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const presentacion = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_presentaciones
           (tenant_id, producto_id, codigo_interno, nombre, factor, unidad_medida,
            precio_venta, para_venta)
         VALUES ($1,$2,'ALI-SACO','Saco',1,'Unid',45000,true) RETURNING id`,
        [tenantId, producto]
      )
    ).rows[0].id;
    // TODO MOVIMIENTO SALE DE UN LOTE O ENTRA A UNO, lo impone un
    // disparador de la base: el lote va primero.
    const lote = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_lotes (tenant_id, producto_id, bodega_id, numero, cantidad, costo_unitario)
         VALUES ($1,$2,$3,'L-15V',0,38000) RETURNING id`,
        [tenantId, producto, bodega]
      )
    ).rows[0].id;
    await db.query(
      `INSERT INTO inv_movimientos
         (tenant_id, tipo, producto_id, bodega_id, lote_id, cantidad_base, costo_unitario, persona_id)
       VALUES ($1,'compra',$2,$3,$4,10,38000,$5)`,
      [tenantId, producto, bodega, lote, persona]
    );
    const alimento = (
      await db.query<{ id: string }>(
        `INSERT INTO inv_servicios
           (tenant_id, codigo, nombre, linea_negocio, especialidad, precio, duracion_min, codigo_cabys)
         VALUES ($1,'VALI','Venta de alimento','farmacia','medicina_general',45000,1,'2112100000000')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    await db.query(
      `INSERT INTO inv_servicio_insumos (tenant_id, servicio_id, presentacion_id, cantidad)
       VALUES ($1,$2,$3,1)`,
      [tenantId, alimento, presentacion]
    );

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

    // LAS DOS ETIQUETAS DE MOTIVO DE DESCUENTO que la caja exige. En una
    // clínica real las siembran las migraciones 204 y 205 con
    // `tenant_id` NULL; acá se comprueba que existan y, si no, el
    // verificador tiene que fallar y no inventarlas.
    return {
      tenantId,
      personaId: persona,
      embajador,
      deGrooming,
      deClinica,
      bano,
      consulta,
      alimento,
      productoAlimento: producto,
      presentacionAlimento: presentacion,
      sesionId: sesion,
    };
  });
}

/** Una cuenta con una línea de ese servicio, cobrada. */
async function visitaPagada(
  f: Fixture,
  propietarioId: string,
  servicioId: string,
  monto: number,
  descripcion: string
): Promise<{ cobroId: string; cargoId: string }> {
  return conAlcanceTenant(f.tenantId, async (db) => {
    const cuenta = await db.query<{ id: string }>(
      `INSERT INTO vta_cuentas (tenant_id, propietario_id, numero, estado, sesion_id)
       VALUES ($1,$2,$3,'abierta',$4) RETURNING id`,
      [f.tenantId, propietarioId, siguienteNumero(), f.sesionId]
    );
    const cargo = await db.query<{ id: string }>(
      `INSERT INTO vta_cargos
         (tenant_id, cuenta_id, origen, servicio_id, descripcion, cantidad, precio_unitario,
          linea_negocio, creado_por)
       VALUES ($1,$2,'mostrador',$3,$4,1,$5,
               (SELECT linea_negocio FROM inv_servicios WHERE id = $3),$6)
       RETURNING id`,
      [f.tenantId, cuenta.rows[0].id, servicioId, descripcion, monto, f.personaId]
    );
    const cobro = await db.query<{ id: string }>(
      `INSERT INTO vta_cobros (tenant_id, cuenta_id, sesion_id, cobrado_por, total, estado)
       VALUES ($1,$2,$3,$4,$5,'aplicado') RETURNING id`,
      [f.tenantId, cuenta.rows[0].id, f.sesionId, f.personaId, monto]
    );
    await db.query(`UPDATE vta_cuentas SET estado = 'cobrada' WHERE id = $1`, [cuenta.rows[0].id]);
    return { cobroId: cobro.rows[0].id, cargoId: cargo.rows[0].id };
  });
}

/** Una cuenta ABIERTA con una línea, para que la caja aplique encima. */
async function cuentaAbiertaCon(
  f: Fixture,
  propietarioId: string,
  servicioId: string,
  monto: number,
  descripcion: string
): Promise<string> {
  return conAlcanceTenant(f.tenantId, async (db) => {
    const cuenta = await db.query<{ id: string }>(
      `INSERT INTO vta_cuentas (tenant_id, propietario_id, numero, estado, sesion_id)
       VALUES ($1,$2,$3,'abierta',$4) RETURNING id`,
      [f.tenantId, propietarioId, siguienteNumero(), f.sesionId]
    );
    const cargo = await db.query<{ id: string }>(
      `INSERT INTO vta_cargos
         (tenant_id, cuenta_id, origen, servicio_id, descripcion, cantidad, precio_unitario,
          linea_negocio, creado_por)
       VALUES ($1,$2,'mostrador',$3,$4,1,$5,
               (SELECT linea_negocio FROM inv_servicios WHERE id = $3),$6)
       RETURNING id`,
      [f.tenantId, cuenta.rows[0].id, servicioId, descripcion, monto, f.personaId]
    );
    return cargo.rows[0].id;
  });
}

/** Una cuenta ABIERTA con una línea de producto, por presentación. */
async function cuentaAbiertaConProducto(
  f: Fixture,
  propietarioId: string,
  cantidad: number,
  precio: number
): Promise<string> {
  return conAlcanceTenant(f.tenantId, async (db) => {
    const cuenta = await db.query<{ id: string }>(
      `INSERT INTO vta_cuentas (tenant_id, propietario_id, numero, estado, sesion_id)
       VALUES ($1,$2,$3,'abierta',$4) RETURNING id`,
      [f.tenantId, propietarioId, siguienteNumero(), f.sesionId]
    );
    const cargo = await db.query<{ id: string }>(
      `INSERT INTO vta_cargos
         (tenant_id, cuenta_id, origen, presentacion_id, descripcion, cantidad, precio_unitario,
          linea_negocio, creado_por)
       VALUES ($1,$2,'mostrador',$3,'Saco de alimento 15 kg',$4,$5,'farmacia',$6)
       RETURNING id`,
      [f.tenantId, cuenta.rows[0].id, f.presentacionAlimento, cantidad, precio, f.personaId]
    );
    return cargo.rows[0].id;
  });
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_referidos_versionados");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const modulo of ["expediente", "ventas", "inventario", "finanzas", "crm"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, modulo]
    );
  }

  try {
    const f = await sembrar(tenantId);

    // =================================================================
    console.log("\n=== 1. La forma de un beneficio se valida en un solo lugar ===");

    const malos: Array<[Record<string, unknown>, string]> = [
      [{ tipo: "descuento" }, "sin porcentaje"],
      [{ tipo: "credito", monto: 0 }, "un crédito de cero"],
      [{ tipo: "servicio_gratis" }, "un servicio gratis sin servicio ni grupo"],
      [{ tipo: "producto_gratis", productoId: "x" }, "un producto gratis sin unidades"],
      [{ tipo: "descuento", porcentaje: 10, topeColones: 0 }, "un tope de cero"],
    ];
    let rechazados = 0;
    for (const [b, que] of malos) {
      try {
        validarBeneficio(b as never, "La regla de prueba");
        console.log(`   (no rechazó ${que})`);
      } catch (err) {
        if (err instanceof BeneficioInvalido) rechazados += 1;
      }
    }
    assert(rechazados === malos.length, "los cinco beneficios mal armados se rechazan", rechazados);

    let patrocinador = "";
    try {
      validarBeneficio(
        {
          tipo: "producto_gratis",
          productoId: "11111111-1111-1111-1111-111111111111",
          unidades: 2,
          aportadoPor: "patrocinador",
        },
        "La regla de prueba"
      );
    } catch (err) {
      patrocinador = (err as Error).message;
    }
    assert(
      patrocinador.includes("patrocinador"),
      "el aporte de un patrocinador se rechaza con su motivo: lo define «comparte y gana»",
      patrocinador
    );

    const limpio = validarBeneficio(
      { tipo: "descuento", porcentaje: 20, monto: 9999, topeColones: 5000 },
      "La regla de prueba"
    );
    assert(
      limpio.porcentaje === 20 && limpio.topeColones === 5000 && limpio.monto === undefined,
      "y un descuento con un `monto` pegado se guarda sin él: solo los campos de su tipo",
      limpio
    );

    // =================================================================
    console.log("\n=== 2. La versión 1 nace de la configuración que ya había ===");

    await conAlcanceTenant(tenantId, (db) =>
      guardarConfiguracion(db, tenantId, f.personaId, {
        activo: true,
        beneficioRefiere: { tipo: "credito", monto: 10000 },
        beneficioReferido: { tipo: "descuento", porcentaje: 10 },
        montoMinimo: null,
        diasParaCalificar: 90,
        beneficioVenceDias: 180,
        topeAnual: 10,
        rechazarMismoContacto: true,
        textoParaCompartir: null,
      })
    );

    const v1 = await conAlcanceTenant(tenantId, (db) => versionVigente(db, tenantId));
    assert(
      v1.version === 1 && v1.vigenteHasta === null,
      "la primera versión es la 1 y está vigente: configurar un programa que todavía no " +
        "prometió nada a nadie NO abre una versión nueva",
      { version: v1.version, vigenteHasta: v1.vigenteHasta }
    );
    assert(
      v1.condiciones.beneficioRefiere.tipo === "credito" &&
        v1.condiciones.beneficioRefiere.monto === 10000,
      "y congeló la promesa: ₡10 000 de crédito para quien refiere",
      v1.condiciones.beneficioRefiere
    );
    assert(
      v1.reglas.filter((r) => r.lineaNegocio === null).length === 2,
      "con sus dos reglas por defecto, una para cada rol",
      v1.reglas.map((r) => `${r.lineaNegocio ?? "(defecto)"}/${r.rol}`)
    );

    // =================================================================
    console.log("\n=== 3. Un referido entra con la versión 1 ===");

    const codigo = await conAlcanceTenant(tenantId, (db) =>
      codigoDe(db, tenantId, f.embajador)
    );
    const registro = await conAlcanceTenant(tenantId, (db) =>
      registrar(db, tenantId, f.personaId, { codigo, referidoId: f.deClinica })
    );
    assert(registro.estado === "pendiente", "queda pendiente hasta su primera visita pagada", registro);

    const atado = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ version_id: string | null }>(
        `SELECT version_id FROM fid_referidos WHERE id = $1`,
        [registro.referidoId]
      )
    );
    assert(
      atado.rows[0].version_id === v1.id,
      "y queda ATADO a la versión 1: es lo único que hace que su promesa sobreviva",
      { guardado: atado.rows[0].version_id, v1: v1.id }
    );

    // =================================================================
    console.log("\n=== 4. Cambiar el programa abre la versión 2 ===");

    await conAlcanceTenant(tenantId, (db) =>
      guardarConfiguracion(db, tenantId, f.personaId, {
        beneficioRefiere: { tipo: "credito", monto: 1 },
        beneficioReferido: { tipo: "descuento", porcentaje: 8 },
      })
    );
    const v2 = await conAlcanceTenant(tenantId, (db) => versionVigente(db, tenantId));
    assert(v2.version === 2 && v2.id !== v1.id, "la versión vigente ahora es la 2", v2.version);

    const todas = await conAlcanceTenant(tenantId, (db) => versiones(db, tenantId));
    const cerrada = todas.find((v) => v.version === 1);
    assert(
      Boolean(cerrada?.vigenteHasta),
      "y la 1 quedó CERRADA con su fecha, no borrada",
      cerrada?.vigenteHasta
    );
    assert(
      cerrada?.condiciones.beneficioRefiere.monto === 10000,
      "la 1 sigue diciendo ₡10 000: su foto no se toca",
      cerrada?.condiciones.beneficioRefiere
    );

    // Guardar lo mismo otra vez NO abre una versión nueva.
    await conAlcanceTenant(tenantId, (db) =>
      guardarConfiguracion(db, tenantId, f.personaId, { textoParaCompartir: "¡Vení con mi código!" })
    );
    const sigueLa2 = await conAlcanceTenant(tenantId, (db) => versionVigente(db, tenantId));
    assert(
      sigueLa2.version === 2,
      "cambiar solo el texto para compartir NO abre versión: no es una promesa",
      sigueLa2.version
    );

    // =================================================================
    console.log("\n=== 5. EL REFERIDO VIEJO COBRA LA PROMESA VIEJA ===");

    const saldoAntes = await conAlcanceTenant(tenantId, (db) =>
      saldoAFavor(db, { tipo: "cliente", id: f.embajador })
    );
    await visitaPagada(f, f.deClinica, f.consulta, 25000, "Primera consulta");
    const premio = await conAlcanceTenant(tenantId, (db) => calificarYOtorgar(db, tenantId));
    assert(premio.premiados === 1 && premio.beneficios === 2, "califica y otorga los dos", premio);

    const saldoDespues = await conAlcanceTenant(tenantId, (db) =>
      saldoAFavor(db, { tipo: "cliente", id: f.embajador })
    );
    assert(
      casi(saldoDespues - saldoAntes, 10000),
      "quien refirió recibió ₡10 000 —la promesa de la versión 1— y no ₡1",
      { antes: saldoAntes, despues: saldoDespues }
    );

    const benViejo = await conAlcanceTenant(tenantId, (db) =>
      beneficiosPendientes(db, tenantId, f.deClinica)
    );
    assert(
      benViejo.length === 1 && Number(benViejo[0].porcentaje) === 10,
      "y el referido cobra su 10 %, no el 8 % de la versión nueva",
      benViejo.map((b) => b.texto)
    );
    assert(
      benViejo[0].detalle?.tipo === "descuento",
      "el beneficio guardó la promesa completa en `detalle`",
      benViejo[0].detalle
    );

    const versionDelBeneficio = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ version_id: string | null; linea_origen: string | null }>(
        `SELECT version_id, linea_origen FROM fid_beneficios WHERE id = $1`,
        [benViejo[0].id]
      )
    );
    assert(
      versionDelBeneficio.rows[0].version_id === v1.id &&
        versionDelBeneficio.rows[0].linea_origen === "consulta",
      "y quedó registrado con su versión y la línea que lo disparó",
      versionDelBeneficio.rows[0]
    );

    // =================================================================
    console.log("\n=== 6. La regla por línea de negocio elige bien ===");

    await conAlcanceTenant(tenantId, (db) =>
      guardarReglas(db, tenantId, f.personaId, {
        nombre: "Grooming regala grooming",
        reglas: [
          { lineaNegocio: null, rol: "refiere", beneficio: { tipo: "credito", monto: 5000 } },
          {
            lineaNegocio: null,
            rol: "referido",
            beneficio: { tipo: "descuento", porcentaje: 10 },
          },
          {
            lineaNegocio: "grooming",
            rol: "referido",
            beneficio: { tipo: "servicio_gratis", servicioId: f.bano, valorMaximo: 8000 },
          },
          {
            lineaNegocio: "grooming",
            rol: "refiere",
            beneficio: { tipo: "credito", monto: 7000 },
          },
        ],
      })
    );
    const v3 = await conAlcanceTenant(tenantId, (db) => versionVigente(db, tenantId));
    assert(
      v3.version === 2 && v3.reglas.length === 4,
      "las cuatro reglas quedan en la versión 2, que todavía no le prometió nada a nadie",
      { version: v3.version, reglas: v3.reglas.length }
    );

    const registroGrooming = await conAlcanceTenant(tenantId, (db) =>
      registrar(db, tenantId, f.personaId, { codigo, referidoId: f.deGrooming })
    );
    assert(
      registroGrooming.estado === "pendiente",
      "el segundo referido entra con la versión 2, la de las reglas por línea"
    );

    const saldoAntesGrooming = await conAlcanceTenant(tenantId, (db) =>
      saldoAFavor(db, { tipo: "cliente", id: f.embajador })
    );
    // ESTRENA CON UN BAÑO: la línea de su primera compra es grooming.
    await visitaPagada(f, f.deGrooming, f.bano, 10000, "Baño mediano");
    const premioGrooming = await conAlcanceTenant(tenantId, (db) => calificarYOtorgar(db, tenantId));
    assert(premioGrooming.premiados === 1, "califica con su baño pagado", premioGrooming);

    const saldoDespuesGrooming = await conAlcanceTenant(tenantId, (db) =>
      saldoAFavor(db, { tipo: "cliente", id: f.embajador })
    );
    assert(
      casi(saldoDespuesGrooming - saldoAntesGrooming, 7000),
      "QUIEN REFIERE COBRA ₡7 000: la regla de grooming, no los ₡5 000 por defecto",
      { diferencia: saldoDespuesGrooming - saldoAntesGrooming }
    );

    const benGrooming = await conAlcanceTenant(tenantId, (db) =>
      beneficiosPendientes(db, tenantId, f.deGrooming)
    );
    assert(
      benGrooming.length === 1 && benGrooming[0].tipo === "servicio_gratis",
      "y el referido cobra el BAÑO GRATIS de la regla de grooming, no el 10 % por defecto",
      benGrooming.map((b) => `${b.tipo}: ${b.texto}`)
    );
    // EL ESPACIO DE MILES ES UN ESPACIO DURO (U+00A0): `toLocaleString`
    // en es-CR lo usa, y comparar contra un espacio normal hacía fallar
    // una aserción que estaba bien.
    assert(
      benGrooming[0].texto.replace(/ /g, " ").includes("hasta ₡8 000"),
      "con su valor máximo dicho en el texto que ve el cajero",
      benGrooming[0].texto
    );

    // =================================================================
    console.log("\n=== 6b. Con referidos adentro, cambiar la regla SI abre version ===");

    const cambio = await conAlcanceTenant(tenantId, (db) =>
      guardarReglas(db, tenantId, f.personaId, {
        nombre: "Grooming ya no regala",
        reglas: [
          { lineaNegocio: null, rol: "refiere", beneficio: { tipo: "credito", monto: 5000 } },
          { lineaNegocio: null, rol: "referido", beneficio: { tipo: "descuento", porcentaje: 10 } },
        ],
      })
    );
    assert(
      cambio.abrioVersion && cambio.version.version === 3,
      "la version 2 ya tiene referidos, asi que cambiar sus reglas abre la 3",
      { abrio: cambio.abrioVersion, version: cambio.version.version }
    );
    assert(
      cambio.version.reglas.length === 2,
      "y la 3 nace solo con las dos reglas que se mandaron: la de grooming se quito",
      cambio.version.reglas.map((r) => `${r.lineaNegocio ?? "(defecto)"}/${r.rol}`)
    );

    const siguePendiente = await conAlcanceTenant(tenantId, (db) =>
      beneficiosPendientes(db, tenantId, f.deGrooming)
    );
    assert(
      siguePendiente.length === 1 && siguePendiente[0].tipo === "servicio_gratis",
      "QUITAR LA REGLA NO LE QUITA EL BANO al referido que ya lo tenia otorgado",
      siguePendiente.map((b) => b.tipo)
    );

    console.log("\n=== 7. La caja respeta el valor máximo del regalo ===");

    // El baño vale ₡10 000 y el regalo llega hasta ₡8 000: el cliente
    // paga ₡2 000.
    const cargoBano = await cuentaAbiertaCon(f, f.deGrooming, f.bano, 10000, "Baño mediano");
    const aplicadoBano = await conAlcanceTenant(tenantId, (db) =>
      aplicarBeneficioALinea(db, tenantId, {
        beneficioId: benGrooming[0].id,
        cargoId: cargoBano,
        personaId: f.personaId,
      })
    );
    assert(
      casi(aplicadoBano.descuento, 8000),
      "un baño de ₡10 000 con un regalo de hasta ₡8 000 descuenta ₡8 000",
      aplicadoBano.descuento
    );
    assert(
      aplicadoBano.limites.some((l) => l.includes("valor máximo")),
      "y la caja dice qué límite lo recortó",
      aplicadoBano.limites
    );

    // =================================================================
    console.log("\n=== 8. El tope en colones y la protección de margen ===");

    // Un beneficio del 20 % con tope de ₡5 000, otorgado a mano para
    // poder probar la caja sin montar otro programa entero.
    const conTope = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ id: string }>(
        `INSERT INTO fid_beneficios
           (tenant_id, propietario_id, rol, tipo, porcentaje, detalle, vence_en)
         VALUES ($1,$2,'referido','descuento',20,$3::jsonb,$4::date) RETURNING id`,
        [
          tenantId,
          f.deClinica,
          JSON.stringify({ tipo: "descuento", porcentaje: 20, topeColones: 5000 }),
          HOY,
        ]
      )
    );
    const cargoAlimento = await cuentaAbiertaCon(
      f,
      f.deClinica,
      f.alimento,
      45000,
      "Saco de alimento 15 kg"
    );
    const conTopeAplicado = await conAlcanceTenant(tenantId, (db) =>
      aplicarBeneficioALinea(db, tenantId, {
        beneficioId: conTope.rows[0].id,
        cargoId: cargoAlimento,
        personaId: f.personaId,
      })
    );
    assert(
      casi(conTopeAplicado.descuento, 5000),
      "el 20 % de ₡45 000 serían ₡9 000: el tope de ₡5 000 lo corta",
      conTopeAplicado.descuento
    );
    assert(
      conTopeAplicado.limites.some((l) => l.includes("tope")),
      "y se dice que fue el tope",
      conTopeAplicado.limites
    );

    // LA PROTECCIÓN DE MARGEN, con el saco que cuesta ₡38 000: el piso
    // con el 15 % son ₡43 700, así que solo se pueden descontar ₡1 300.
    const conMargen = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ id: string }>(
        `INSERT INTO fid_beneficios
           (tenant_id, propietario_id, rol, tipo, porcentaje, detalle, vence_en)
         VALUES ($1,$2,'referido','descuento',20,$3::jsonb,$4::date) RETURNING id`,
        [
          tenantId,
          f.deClinica,
          JSON.stringify({ tipo: "descuento", porcentaje: 20, margenMinimoPct: 15 }),
          HOY,
        ]
      )
    );
    const otroSaco = await cuentaAbiertaCon(
      f,
      f.deClinica,
      f.alimento,
      45000,
      "Saco de alimento 15 kg"
    );
    const conMargenAplicado = await conAlcanceTenant(tenantId, (db) =>
      aplicarBeneficioALinea(db, tenantId, {
        beneficioId: conMargen.rows[0].id,
        cargoId: otroSaco,
        personaId: f.personaId,
      })
    );
    assert(
      casi(conMargenAplicado.descuento, 1300),
      "EL MARGEN MANDA: con costo ₡38 000 y 15 % de margen, de ₡9 000 solo se descuentan ₡1 300",
      conMargenAplicado.descuento
    );
    assert(
      conMargenAplicado.limites.some((l) => l.includes("margen")),
      "y la caja lo explica",
      conMargenAplicado.lectura
    );

    // =================================================================
    console.log("\n=== 9. «A qué aplica» y «qué excluye» ===");

    const soloGrooming = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ id: string }>(
        `INSERT INTO fid_beneficios
           (tenant_id, propietario_id, rol, tipo, porcentaje, detalle, vence_en)
         VALUES ($1,$2,'referido','descuento',20,$3::jsonb,$4::date) RETURNING id`,
        [
          tenantId,
          f.deClinica,
          JSON.stringify({
            tipo: "descuento",
            porcentaje: 20,
            aplicaA: { lineas: ["grooming"] },
          }),
          HOY,
        ]
      )
    );
    const sacoDeNuevo = await cuentaAbiertaCon(
      f,
      f.deClinica,
      f.alimento,
      45000,
      "Saco de alimento 15 kg"
    );
    let fuera = "";
    await conAlcanceTenant(tenantId, async (db) => {
      try {
        await aplicarBeneficioALinea(db, tenantId, {
          beneficioId: soloGrooming.rows[0].id,
          cargoId: sacoDeNuevo,
          personaId: f.personaId,
        });
      } catch (err) {
        if (err instanceof BeneficioNoAplicable) fuera = err.message;
        else throw err;
      }
    });
    assert(
      fuera.includes("no aplica"),
      "un descuento que aplica solo a grooming NO se aplica al alimento, y lo dice",
      fuera
    );

    // =================================================================
    console.log("\n=== 9b. El producto de regalo cubre las unidades que prometio ===");

    // DOS LATAS DE TRES: el beneficio cubre 2 unidades y la linea tiene 3,
    // asi que la tercera se cobra.
    const dosDeTres = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ id: string }>(
        `INSERT INTO fid_beneficios
           (tenant_id, propietario_id, rol, tipo, detalle, producto_id, unidades, vence_en)
         VALUES ($1,$2,'referido','producto_gratis',$3::jsonb,$4,2,$5::date) RETURNING id`,
        [
          tenantId,
          f.deClinica,
          JSON.stringify({
            tipo: "producto_gratis",
            productoId: f.productoAlimento,
            unidades: 2,
            aportadoPor: "clinica",
          }),
          f.productoAlimento,
          HOY,
        ]
      )
    );
    const tresSacos = await cuentaAbiertaConProducto(f, f.deClinica, 3, 45000);
    const regalo = await conAlcanceTenant(tenantId, (db) =>
      aplicarBeneficioALinea(db, tenantId, {
        beneficioId: dosDeTres.rows[0].id,
        cargoId: tresSacos,
        personaId: f.personaId,
      })
    );
    assert(
      casi(regalo.descuento, 90000),
      "tres sacos de ₡45 000 con un regalo de DOS unidades descuentan ₡90 000: el tercero se cobra",
      regalo.descuento
    );
    assert(
      regalo.limites.some((l) => l.includes("2 de 3")),
      "y la caja dice cuantas unidades cubrio el regalo",
      regalo.limites
    );

    const aportadoPor = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ aportado_por: string }>(
        `SELECT aportado_por FROM fid_beneficios WHERE id = $1`,
        [dosDeTres.rows[0].id]
      )
    );
    assert(
      aportadoPor.rows[0].aportado_por === "clinica",
      "el producto lo aporta la clinica: es lo unico que hay hasta que llegue «comparte y gana»",
      aportadoPor.rows[0]
    );

    console.log("\n=== 10. El tablero compara las tres versiones ===");

    const tablero = await conAlcanceTenant(tenantId, (db) => tableroDeVersiones(db, tenantId));
    assert(tablero.length === 3, "hay tres versiones en el tablero", tablero.length);
    const fila1 = tablero.find((t) => t.version === 1);
    const fila3 = tablero.find((t) => t.version === 2);
    assert(
      fila1?.registrados === 1 && fila1?.premiados === 1,
      "la versión 1 tiene su único referido, premiado",
      fila1
    );
    assert(
      fila3?.registrados === 1 && fila3?.premiados === 1,
      "y la versión 2 el suyo: los referidos NO se mezclan entre versiones",
      fila3
    );
    assert(
      (fila3?.costoAplicado ?? 0) >= 8000 && (fila3?.aporteDePatrocinadores ?? 0) === 0,
      "el costo de la versión 2 incluye el baño regalado y nada lo aportó un patrocinador",
      { costo: fila3?.costoAplicado, patrocinador: fila3?.aporteDePatrocinadores }
    );
    const vigenteEnTablero = tablero.filter((t) => t.vigente);
    assert(
      vigenteEnTablero.length === 1 && vigenteEnTablero[0].version === 3,
      "y solo una figura como vigente: la última",
      vigenteEnTablero.map((t) => t.version)
    );

    // =================================================================
    console.log("\n=== 11. Una sola versión vigente, impuesto por la base ===");

    let dosVigentes = "";
    try {
      await pool.query(
        `INSERT INTO fid_programa_versiones
           (tenant_id, version, beneficio_refiere, beneficio_referido, dias_para_calificar,
            beneficio_vence_dias, tope_anual, rechazar_mismo_contacto)
         VALUES ($1, 99, '{}'::jsonb, '{}'::jsonb, 90, 180, 10, true)`,
        [tenantId]
      );
    } catch (err) {
      dosVigentes = (err as Error).message;
    }
    assert(
      dosVigentes.includes("fid_programa_una_vigente"),
      "la base rechaza una segunda versión vigente: «la promesa de hoy» no puede ser ambigua",
      dosVigentes.slice(0, 120)
    );
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(`\n${ok ? "TODO BIEN" : "HAY FALLAS"} (${total} aserciones)`);
  if (!ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
