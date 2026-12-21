// LOS AVISOS QUE EL SISTEMA DEDUCE DE SU ESTADO — punto 7 del 16/12.
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_avisos_del_sistema.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// LO QUE TIENE QUE PODER VER FALLAR
// ---------------------------------------------------------------------
//
//   1. **El aviso aparece sin entrar a la pantalla de importar.** Es el
//      defecto entero: el cálculo estaba bien desde el 8 de diciembre y
//      solo lo veía quien ya se había acordado de ir a mirar. Medicavet
//      pasó del 1 al 6 de diciembre sin importar.
//   2. **DESAPARECE SOLO al importar**, sin que nadie lo marque como
//      leído. Es la razón de que sea derivado y no una fila en
//      `notificaciones`: un aviso guardado seguiría ahí después de
//      resuelto, y una campana que muestra problemas ya resueltos enseña
//      a ignorar la campana.
//   3. **Solo le llega a quien puede resolverlo.** Avisarle a alguien sin
//      `caja.ver` sería mandarlo a una puerta que le contesta 403.
//   4. **No suma al contador de no leídas**: no es un mensaje, es el
//      estado.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { avisosDelSistema } from "../avisosDelSistema";
import { diasSinImportar } from "../migracion/ventasDiarias";

const PREFIJO = "probe-avisos";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

const CON_CAJA = new Set(["caja.ver", "clinica.configurar"]);
const SIN_CAJA = new Set(["cliente.ver"]);

async function main() {
  exigirEntornoDeDesarrollo("verificar_avisos_del_sistema");
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      // =============================================================
      console.log("\n1. SIN CARGA HISTÓRICA NO HAY NADA QUE AVISAR");
      // =============================================================
      //
      // Una clínica que nunca importó de Digital Vet no tiene días
      // «sin importar»: el rango no arranca en ningún lado. Avisarle
      // sería inventarle una tarea.
      const sinNada = await avisosDelSistema(db, tenantId, CON_CAJA);
      assert(
        sinNada.length === 0,
        "una clínica sin importaciones no recibe el aviso: no hay rango del que faltar",
        sinNada.map((a) => a.clave)
      );

      // =============================================================
      console.log("\n2. CON DÍAS SIN IMPORTAR, EL AVISO APARECE");
      // =============================================================
      //
      // La carga histórica se reconoce por `importado_en` sin
      // `importacion_id`. Se siembra una que cubre hasta hace 5 días, así
      // que faltan los 4 días anteriores a hoy.
      const propietario = (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono)
           VALUES ($1,'Cliente Probe','8888-7777') RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      await db.query(
        `INSERT INTO vta_cuentas
           (tenant_id, numero, propietario_id, estado, origen_sistema, origen_id,
            abierta_en, importado_en)
         VALUES ($1, 990001, $2, 'cobrada', 'digital_vet', 'probe-1',
                 (CURRENT_DATE - 5)::timestamptz, now())`,
        [tenantId, propietario]
      );

      const faltan = await diasSinImportar(db, tenantId, 30);
      assert(
        faltan.length === 4,
        "faltan los 4 días entre la carga histórica y hoy",
        faltan
      );

      const conFalta = await avisosDelSistema(db, tenantId, CON_CAJA);
      const aviso = conFalta.find((a) => a.clave === "ventas-sin-importar");
      assert(
        !!aviso,
        "y el aviso llega SIN entrar a la pantalla de importar: es el defecto entero",
        conFalta.map((a) => a.clave)
      );
      assert(
        aviso?.titulo.includes("4") === true,
        "el título dice cuántos días son, no «hay días sin importar»",
        aviso?.titulo
      );
      assert(
        aviso?.gravedad === "urgente",
        "con 4 días es urgente: uno o dos es «se atrasó», tres ya es «se dejó de hacer»",
        aviso?.gravedad
      );
      // UN AVISO SIN ADÓNDE IR ES UN REPROCHE.
      assert(
        aviso?.a === "/admin/importar-ventas",
        "y lleva a la pantalla donde la tarea se hace",
        aviso?.a
      );

      // =============================================================
      console.log("\n3. SOLO A QUIEN PUEDE RESOLVERLO");
      // =============================================================
      const sinPermiso = await avisosDelSistema(db, tenantId, SIN_CAJA);
      assert(
        sinPermiso.length === 0,
        "sin «caja.ver» no se avisa: el enlace le contestaría 403",
        sinPermiso.map((a) => a.clave)
      );

      // =============================================================
      console.log("\n4. DESAPARECE SOLO AL IMPORTAR, SIN MARCARLO LEÍDO");
      // =============================================================
      //
      // LA ASERCIÓN QUE JUSTIFICA QUE SEA DERIVADO. Con una fila en
      // `notificaciones`, esto seguiría apareciendo después de resuelto.
      const persona = (
        await pool.query<{ id: string }>(
          `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_admin_clinica, es_medico)
           VALUES ($1,'Cajera Probe',$2,'x',true,false) RETURNING id`,
          [tenantId, `${PREFIJO}-c@probe.test`]
        )
      ).rows[0].id;
      await db.query(
        // Las columnas NOT NULL de contadores van en cero: lo que esta
        // prueba mide es el RANGO cubierto, no los totales.
        `INSERT INTO mig_importaciones_diarias
           (tenant_id, archivo, desde, hasta, lineas, documentos_nuevos,
            documentos_repetidos, clientes_ligados, clientes_sin_ligar,
            total_archivo, total_importado, notas_credito, estado, subida_por)
         VALUES ($1,'probe.xlsx',(CURRENT_DATE - 4),(CURRENT_DATE - 1),
                 0,0,0,0,0,0,0,0,'aplicada',$2)`,
        [tenantId, persona]
      );

      const despues = await avisosDelSistema(db, tenantId, CON_CAJA);
      assert(
        despues.length === 0,
        "importados esos días, el aviso ya no está: nadie tuvo que marcarlo como leído",
        despues.map((a) => a.clave)
      );
    });
  } catch (e) {
    ok = false;
    console.log(`[FALLO] el verificador se rompió: ${(e as Error).message}`);
  } finally {
    await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
    console.log(ok ? `\nTODO BIEN (${total}/${total})` : `\nHAY FALLOS — ${total} aserciones.`);
    await pool.end();
    process.exit(ok ? 0 : 1);
  }
}

main().catch((e) => {
  console.error("MURIÓ:", e);
  process.exit(1);
});
