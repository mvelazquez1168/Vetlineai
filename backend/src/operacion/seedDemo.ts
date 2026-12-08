import { pool } from "../db";
import { sembrarDiaDeLaClinica, SLUGS_PERMITIDOS } from "../seeds/demo/diaDeLaClinica";
import { sembrarCatalogo } from "../seeds/demo/catalogoDemo";
import { clasificarServicios } from "./clasificarServiciosDemo";
import { sembrarFinanzas } from "../seeds/demo/finanzasDemo";
import { sembrarPropietarios } from "../seeds/demo/propietariosDemo";
import { sembrarCrm } from "../seeds/demo/crmDemo";

// ---------------------------------------------------------------------
// EL SEED DE LA CLÍNICA DE DEMOSTRACIÓN
//
//   docker compose run --rm --no-deps backend \
//     node dist/operacion/seedDemo.js --slug clinica-demo-vetline [--aplicar]
//
// Sin `--aplicar` dice qué clínica tocaría y no escribe nada.
//
// VIVE EN `operacion/` Y NO EN `scripts/` A PROPÓSITO: la imagen de
// producción excluye `src/scripts` (ver tsconfig.build.json), y este
// seed tiene que poder correrse EN PRODUCCIÓN, que es donde está la
// clínica de demostración que se le muestra a la gente.
//
// Se resuelve por slug y no por id: el id de la demo no es el mismo en
// la base local que en la de producción, y escribir un uuid a mano en
// un comando es la forma de equivocarse de clínica.
// ---------------------------------------------------------------------

function argumento(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "";
}

async function main(): Promise<void> {
  const slug = argumento("slug");
  const aplicar = argumento("aplicar") !== null;
  if (!slug) {
    console.log(`Falta --slug. Permitidos: ${SLUGS_PERMITIDOS.join(", ")}`);
    process.exit(1);
  }
  if (!SLUGS_PERMITIDOS.includes(slug)) {
    console.log(`ABORTA: «${slug}» no es una clínica de demostración.`);
    process.exit(1);
  }

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE slug = $1`, [slug]);
  if (t.rows.length !== 1) {
    console.log(`ABORTA: ${t.rows.length} clínicas con el slug «${slug}». Se esperaba exactamente una.`);
    process.exit(1);
  }
  console.log(`Clínica: ${t.rows[0].nombre} (${slug})`);

  if (!aplicar) {
    console.log("Nada se escribió. Para aplicarlo: agregar --aplicar.");
    await pool.end();
    return;
  }

  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    // LOS SERVICIOS PRIMERO, Y EL ORDEN NO ES CAPRICHO: el día de la
    // clínica copia el CABYS y la tarifa del servicio a cada cargo de
    // caja. Si se clasifica después, los cargos quedan con el CABYS que
    // el servicio tenía antes —ninguno— y la venta no calcula IVA.
    const srv = await clasificarServicios(db, t.rows[0].id);
    // Los clientes antes del día: el día de la clínica reparte cuentas
    // entre ellos y conviene que ya tengan teléfono y mascota.
    const prop = await sembrarPropietarios(db, t.rows[0].id);
    const r = await sembrarDiaDeLaClinica(db, t.rows[0].id);
    const cat = await sembrarCatalogo(db, t.rows[0].id, r.bodegaId, r.personaId);
    // Las finanzas al final: la receta de cada servicio necesita que los
    // productos del catálogo ya existan.
    const fin = await sembrarFinanzas(db, t.rows[0].id, r.personaId);
    const crm = await sembrarCrm(db, t.rows[0].id, r.personaId);
    await db.query("COMMIT");
    console.log("\n=== QUEDÓ CARGADO ===");
    console.log(`   médicos                ${r.medicos}`);
    console.log(`   personal               ${r.personal}`);
    console.log(`   salas                  ${r.salas}`);
    console.log(`   citas de hoy           ${r.citasHoy}`);
    console.log(`   citas de mañana        ${r.citasManana}`);
    console.log(`   citas del resto        ${r.citasSemana}`);
    console.log(`   sesiones de caja       ${r.sesionesCaja}`);
    console.log(`   cuentas cobradas       ${r.cuentasCobradas}`);
    console.log(`   cuentas abiertas       ${r.cuentasAbiertas}`);
    console.log(`   cobrado hoy            ₡${r.cobradoHoy.toLocaleString("es-CR")}`);
    console.log(`   cobrado mañana         ₡${r.cobradoManana.toLocaleString("es-CR")}`);
    console.log(`   laboratorios revisados ${r.labsRevisados}`);
    console.log(`   laboratorios pendientes ${r.labsPendientes}`);
    console.log("   --- catálogo ---");
    console.log(`   proveedores            ${cat.proveedores}`);
    console.log(`   productos              ${cat.productos}`);
    console.log(`   controlados            ${cat.controlados}`);
    console.log(`   bajo el mínimo         ${cat.bajoMinimo}`);
    console.log(`   lotes por vencer       ${cat.lotesPorVencer}`);
    console.log(`   lotes vencidos         ${cat.lotesVencidos}`);
    console.log(`   órdenes de compra      ${cat.ordenesCompra}`);
    console.log("   --- servicios ---");
    console.log(`   servicios              ${srv.total}`);
    console.log(`   con CABYS y tarifa     ${srv.conCabys}`);
    console.log(`   cambiaron de línea     ${srv.cambiaronDeLinea}`);
    srv.porLinea.forEach((x) => console.log(`      ${x.linea.padEnd(16)} ${x.n}`));
    console.log("   --- clientes ---");
    console.log(`   propietarios           ${prop.total}`);
    console.log(`   teléfono completado    ${prop.conTelefonoNuevo}`);
    console.log(`   cédula completada      ${prop.conCedulaNueva}`);
    console.log(`   mascota nueva          ${prop.conMascotaNueva}`);
    console.log(`   inactivados            ${prop.inactivados}`);
    console.log(`   activos al final       ${prop.activos}`);
    console.log("   --- finanzas ---");
    console.log(`   meses de gastos        ${fin.meses}`);
    console.log(`   gastos cargados        ${fin.gastos}`);
    console.log(`   total de gastos        ₡${fin.totalGastosCrc.toLocaleString("es-CR")}`);
    console.log(`   gastos recurrentes     ${fin.recurrentes}`);
    console.log(`   servicios con receta   ${fin.serviciosConReceta}`);
    console.log(`   líneas de receta       ${fin.lineasDeReceta}`);
    if (fin.sinProductoParaLaReceta.length > 0) {
      console.log(`   SIN PRODUCTO para la receta: ${fin.sinProductoParaLaReceta.join(", ")}`);
    }
    console.log("   --- CRM ---");
    console.log(`   campañas               ${crm.campanas}`);
    console.log(`   destinatarios          ${crm.destinatarios}`);
    console.log(`   con venta atribuida    ${crm.conVenta}`);
    console.log(`   iniciativas            ${crm.iniciativas}`);
    if (cat.sinCabys.length > 0) {
      console.log(`   DEJADOS AFUERA (${cat.sinCabys.length}):`);
      cat.sinCabys.forEach((x) => console.log(`      ${x}`));
    }
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? (e.stack ?? e.message) : e);
  process.exit(1);
});
