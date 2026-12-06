// =====================================================================
// VERIFICADOR DEL PUNTO 29 — las correcciones de la conciliación.
//
//   docker compose exec backend npm run correcciones-conciliacion
//
// Qué prueba:
//   C. la clave del documento (tipo + año + número) y los descuentos;
//   D. la deducción de la especie, incluida la evidencia que NO alcanza.
//
// Los teléfonos (A) y los correos (B) no dejaron código que probar: se
// midió que no había nada que corregir. Lo que sí quedó de ellos está
// en `migracion-dv` (la cola de teléfonos que ya no se llena de cosas
// que no son teléfonos).
// =====================================================================
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  MOTIVO_DEL_DESCUENTO_IMPORTADO,
  claveDelDocumento,
  normalizarLinea,
} from "../migracion/etapa2Ventas";
import {
  aplicarDeducciones,
  deducirEspecies,
  especieDelProducto,
} from "../migracion/deducirEspecie";

const PREFIJO = "probe-c29";
let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar(): Promise<void> {
  const t = await pool.query<{ id: string }>(`SELECT id FROM tenants WHERE nombre LIKE $1`, [
    `${PREFIJO}%`,
  ]);
  for (const { id } of t.rows) {
    await pool.query(`DELETE FROM cuidados_preventivos WHERE tenant_id = $1`, [id]);
    await pool.query(`DELETE FROM pacientes WHERE tenant_id = $1`, [id]);
    await pool.query(`DELETE FROM propietarios WHERE tenant_id = $1`, [id]);
    await pool.query(`DELETE FROM tenants WHERE id = $1`, [id]);
  }
}

async function main(): Promise<void> {
  exigirEntornoDeDesarrollo("verificar_correcciones_conciliacion");
  await limpiar();

  // ===============================================================
  console.log("\n1. LA CLAVE DEL DOCUMENTO (parte C)");
  // ===============================================================
  //
  // EL DEFECTO: la importación identificaba cada documento por su
  // número solo, y en Medicavet hay 1 024 números que existen con más
  // de un tipo o año —tiquetes y facturas arrancan las dos en 1 cada
  // año—. Resultado: 1 024 cuentas con dos o tres documentos adentro.
  const base = { documento: "1", clienteNombre: "Quien sea" };
  const tiquete2024 = claveDelDocumento({
    ...base,
    tipoDocumento: "Tiquete electrónico",
    fecha: "2024-05-10",
  });
  const factura2025 = claveDelDocumento({
    ...base,
    tipoDocumento: "Factura electrónica",
    fecha: "2025-05-10",
  });
  const tiquete2025 = claveDelDocumento({
    ...base,
    tipoDocumento: "Tiquete electrónico",
    fecha: "2025-05-10",
  });
  assert(
    tiquete2024 !== factura2025 && tiquete2024 !== tiquete2025 && factura2025 !== tiquete2025,
    "el mismo número con otro tipo o en otro año son documentos distintos",
    { tiquete2024, factura2025, tiquete2025 }
  );
  assert(
    claveDelDocumento({ ...base, tipoDocumento: "Tiquete electrónico", fecha: "2024-11-30" }) ===
      tiquete2024,
    "y el mismo tipo, año y número son el MISMO documento aunque cambie el día"
  );
  assert(
    claveDelDocumento({ ...base, tipoDocumento: "TIQUETE ELECTRÓNICO", fecha: "2024-05-10" }) ===
      tiquete2024,
    "el tipo no distingue mayúsculas: «TIQUETE» y «Tiquete» son el mismo"
  );
  const sinNumeroA = claveDelDocumento({
    documento: "",
    tipoDocumento: "Factura electrónica",
    fecha: "2025-01-02",
    clienteNombre: "Ana",
  });
  const sinNumeroB = claveDelDocumento({
    documento: "",
    tipoDocumento: "Factura electrónica",
    fecha: "2025-01-02",
    clienteNombre: "Berta",
  });
  assert(
    sinNumeroA !== sinNumeroB,
    "sin número, dos clientes del mismo día NO caen en la misma cuenta"
  );

  // ===============================================================
  console.log("\n2. LOS DESCUENTOS DE LA LÍNEA (parte C)");
  // ===============================================================
  //
  // El consolidado trae «Descuento unitario» y «Descuento línea» y la
  // importación no leía ninguno: los 48 851 cargos de producción
  // tienen `descuento` en CERO, y son ₡6 601 501 que figuran como
  // venta y la clínica regaló.
  const conLinea = normalizarLinea({
    "Tipo documento": "Factura electrónica",
    "No. documento": "7",
    Fecha: "2025-03-04",
    "Ítem": "CONSULTA GENERAL",
    Cantidad: "2",
    "Precio unitario": "10000",
    "Descuento unitario": "500",
    "Descuento línea": "1000",
  });
  assert(conLinea?.descuento === 1000, "gana el descuento DE LÍNEA, que ya viene por la cantidad", conLinea?.descuento);
  const soloUnitario = normalizarLinea({
    "Tipo documento": "Factura electrónica",
    "No. documento": "8",
    Fecha: "2025-03-04",
    "Ítem": "CONSULTA GENERAL",
    Cantidad: "3",
    "Precio unitario": "10000",
    "Descuento unitario": "500",
  });
  assert(
    soloUnitario?.descuento === 1500,
    "y si solo viene el unitario, se multiplica por la cantidad",
    soloUnitario?.descuento
  );
  const sinDescuento = normalizarLinea({
    "Tipo documento": "Factura electrónica",
    "No. documento": "9",
    Fecha: "2025-03-04",
    "Ítem": "CONSULTA GENERAL",
    Cantidad: "1",
    "Precio unitario": "10000",
  });
  assert(sinDescuento?.descuento === 0, "sin columnas de descuento, el descuento es cero");
  assert(
    conLinea?.tipoDocumento === "Factura electrónica",
    "y el tipo de documento se lee de verdad",
    conLinea?.tipoDocumento
  );
  // EL DESCUENTO NO ENTRA SOLO: la base exige su código de Hacienda
  // (`vta_cargos_descuento_con_naturaleza`). Sin esto, la recarga
  // reventaba a mitad de camino —pasó en producción, con la transacción
  // revirtiendo entera—. Digital Vet no dice por qué se descontó, así
  // que el código es «99 — otros» y la naturaleza explica de dónde vino.
  assert(
    MOTIVO_DEL_DESCUENTO_IMPORTADO.includes("Digital Vet"),
    "el motivo del descuento importado dice de dónde vino",
    MOTIVO_DEL_DESCUENTO_IMPORTADO
  );

  // ===============================================================
  console.log("\n3. QUÉ EVIDENCIA DECIDE UNA ESPECIE (parte D)");
  // ===============================================================
  const decide = (t: string) => especieDelProducto(t)?.especie ?? null;
  assert(decide("VACUNA TRIPLE FELINA") === "Felino", "«triple felina» → gato");
  assert(decide("VACUNA MULTIPLE CANINA (CANIGEN-NOVIBAC)") === "Canino", "«múltiple canina» → perro");
  assert(decide("VACUNA BORDETELLA (TOS DE PERRERAS)") === "Canino", "tos de perreras → perro");
  assert(decide("7503019612941 SIMPARICA 5.1 -10KG") === "Canino", "Simparica → perro");
  assert(decide("1038 VACUNA TRIPLE + LEUCEMIA") === null, "«triple + leucemia» a secas NO decide");
  assert(decide("VACUNA RABIA") === null, "la rabia NO decide: se le pone a perros y a gatos");
  assert(decide("1035 VACUNA MULTIPLE") === null, "«múltiple» a secas NO decide");
  assert(decide("VACUNACIÓN") === null, "«vacunación» NO decide");
  assert(decide("7502010421125  ENDOGARD 10 KG") === null, "Endogard NO decide: hay para perro y para gato");
  assert(decide("7441003110977 DRONTAL PLUS 10KG") === null, "Drontal NO decide, por lo mismo");

  // ===============================================================
  console.log("\n4. LA DEDUCCIÓN SOBRE DATOS (parte D)");
  // ===============================================================
  const tenant = await pool.query<{ id: string }>(
    `INSERT INTO tenants (nombre, email, pais_codigo, estado_suscripcion)
     VALUES ($1, 'probe-c29@probe.test', 'CR', 'activa') RETURNING id`,
    [`${PREFIJO} clínica`]
  );
  const tenantId = tenant.rows[0].id;

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      const prop = await db.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre) VALUES ($1, 'Dueña de prueba') RETURNING id`,
        [tenantId]
      );
      // `pacientes.especie` es NOT NULL: las 782 fichas sin especie de
      // Medicavet la tienen VACÍA, no nula. El fixture reproduce eso.
      const crearPaciente = async (nombre: string, especie: string) =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO pacientes (tenant_id, propietario_id, numero_expediente, nombre, especie)
             VALUES ($1, $2,
                     (SELECT COALESCE(max(numero_expediente), 0) + 1 FROM pacientes WHERE tenant_id = $1),
                     $3, $4) RETURNING id`,
            [tenantId, prop.rows[0].id, nombre, especie]
          )
        ).rows[0].id;
      const aplicar = async (pacienteId: string, producto: string) =>
        db.query(
          `INSERT INTO cuidados_preventivos
             (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
              vacuna, origen_dato, confianza, origen_sistema)
           VALUES ($1, $2, 'vacunacion', current_date - 30, current_date + 15,
                   $3, 'venta', 'confirmada', 'digital_vet')`,
          [tenantId, pacienteId, producto]
        );

      const gato = await crearPaciente("Gato sin especie", "");
      const perro = await crearPaciente("Perro sin especie", "");
      const confuso = await crearPaciente("Mascota contradictoria", "");
      const mudo = await crearPaciente("Mascota sin evidencia", "");
      const sabido = await crearPaciente("Mascota con especie", "Canino");

      await aplicar(gato, "VACUNA TRIPLE FELINA");
      await aplicar(perro, "VACUNA BORDETELLA (TOS DE PERRERAS)");
      await aplicar(confuso, "VACUNA TRIPLE FELINA");
      await aplicar(confuso, "VACUNA MULTIPLE CANINA");
      await aplicar(mudo, "VACUNA RABIA");
      await aplicar(sabido, "VACUNA TRIPLE FELINA");

      const r = await deducirEspecies(db, tenantId);
      assert(r.sinEspecie === 4, "se miran solo las mascotas sin especie", r.sinEspecie);
      assert(r.deducidos.length === 2, "se deducen dos: el gato y el perro", r.deducidos.map((d) => d.nombre));
      assert(
        r.deducidos.find((d) => d.pacienteId === gato)?.especie === "Felino",
        "el de la triple felina queda Felino"
      );
      assert(
        r.deducidos.find((d) => d.pacienteId === perro)?.especie === "Canino",
        "el de la tos de perreras queda Canino"
      );
      assert(
        r.contradictorias.length === 1 && r.contradictorias[0].pacienteId === confuso,
        "la de evidencia contradictoria NO se deduce: se reporta",
        r.contradictorias[0]?.detalle
      );
      assert(r.sinEvidencia === 1, "la que solo tiene rabia queda sin evidencia", r.sinEvidencia);
      assert(
        r.deducidos.every((d) => d.motivo.includes("«")),
        "cada deducción dice de qué producto salió"
      );

      const escritas = await aplicarDeducciones(db, tenantId, r.deducidos);
      assert(escritas === 2, "se escriben las dos", escritas);

      const marcadas = await db.query<{ especie: string; origen: string; motivo: string }>(
        `SELECT especie, especie_origen AS origen, especie_motivo AS motivo
           FROM pacientes WHERE id = $1`,
        [gato]
      );
      assert(marcadas.rows[0].origen === "deducida", "y quedan marcadas «deducida», no como un dato sabido");
      assert(
        marcadas.rows[0].motivo.includes("TRIPLE FELINA"),
        "con el motivo a la vista",
        marcadas.rows[0].motivo
      );

      // LA MARCA SE VA cuando una persona guarda la ficha: si no, la
      // cola de revisión no se vacía nunca.
      await db.query(
        `UPDATE pacientes SET especie = 'Canino',
                especie_origen = CASE
                  WHEN especie_origen = 'deducida' AND 'Canino' IS DISTINCT FROM especie THEN NULL
                  WHEN especie_origen = 'deducida' THEN 'confirmada' ELSE especie_origen END,
                especie_motivo = CASE
                  WHEN especie_origen = 'deducida' AND 'Canino' IS DISTINCT FROM especie THEN NULL
                  ELSE especie_motivo END
          WHERE id = $1`,
        [gato]
      );
      const corregida = await db.query<{ origen: string | null; motivo: string | null }>(
        `SELECT especie_origen AS origen, especie_motivo AS motivo FROM pacientes WHERE id = $1`,
        [gato]
      );
      assert(corregida.rows[0].origen === null, "corregirla a mano le quita la marca de deducida");
      assert(
        corregida.rows[0].motivo === null,
        "y le borra el motivo, que ya no describe nada",
        corregida.rows[0].motivo
      );

      // Volver a correr no pisa lo que ya tiene especie.
      const segunda = await deducirEspecies(db, tenantId);
      assert(
        segunda.sinEspecie === 2,
        "correrlo de nuevo solo mira las que siguen sin especie",
        segunda.sinEspecie
      );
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
