// =====================================================================
// VERIFICADOR: GUARDAR UN PRODUCTO, DE PUNTA A PUNTA Y POR HTTP
//
//   docker compose exec backend npm run guardar-producto
//
// SIN --transpile-only. Entra en la cadena de antes de desplegar.
//
// ---------------------------------------------------------------------
// POR QUÉ EXISTE: EL DEFECTO QUE NADIE VIO
// ---------------------------------------------------------------------
//
// El 7 de diciembre, en producción, **editar cualquier producto fallaba**:
//
//     could not determine data type of parameter $12
//
// La causa: al quitar la bandera vieja `es_controlado` (migración 249) se
// dejó de nombrar `$12` en el SQL pero se siguió pasando un `null` en su
// posición del arreglo, «para no renumerar veinte parámetros». Postgres
// no puede inferir el tipo de un parámetro que nadie usa, así que
// rechazaba la consulta entera. **Ningún producto se podía guardar.**
//
// Lo que más duele: `tsc` compila eso sin una queja, el arreglo de
// parámetros es `unknown[]`, y ninguna prueba tocaba la ruta. Un defecto
// de una línea que apaga una pantalla entera y no lo ve nadie hasta que
// una clínica lo encuentra trabajando.
//
// POR ESO ESTE VERIFICADOR LLAMA AL ENDPOINT DE VERDAD, por HTTP, con
// una sesión de verdad. Mirar el código no habría servido: el SQL se ve
// perfecto. Lo único que lo delata es que Postgres lo rechace.
//
// ---------------------------------------------------------------------
// QUÉ PRUEBA
// ---------------------------------------------------------------------
//
//   1. Crear un producto (POST) y leerlo.
//   2. Editarlo SIN sustancia controlada y comprobar campo por campo.
//   3. Editarlo CON sustancia controlada y su conversión de unidades.
//   4. Quitarle la sustancia y comprobar que se va de verdad.
//   5. Que ningún parámetro quede sin nombrar en las dos consultas que
//      esta pantalla usa — la regla que habría atrapado el defecto el
//      día que se escribió.
// =====================================================================
import fs from "fs";
import path from "path";
import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const API = process.env.BASE_API ?? "http://localhost:4000";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown): void {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function main(): Promise<void> {
  exigirEntornoDeDesarrollo("verificar_guardar_producto");

  const salud = await fetch(`${API}/api/health`).catch(() => null);
  if (!salud || !salud.ok) {
    console.log(`[FALLO] El backend no responde en ${API}: levántelo primero.`);
    process.exit(1);
  }

  // =================================================================
  console.log("\n0. UNA CLÍNICA DESECHABLE, POR EL CAMINO DE VERDAD");
  // =================================================================
  const sufijo = Date.now();
  const nombreClinica = `Clinica Guardar Producto ${sufijo}`;
  const tipoId = await pool.query<{ id: string }>(
    `SELECT id FROM tipos_identificacion
      WHERE pais_codigo = 'CR' AND aplica_persona_fisica = true LIMIT 1`
  );
  const agente = await pool.query<{ id: string }>(
    `SELECT id FROM agentes WHERE nombre = 'Medicina General / Triage'`
  );
  const reg = await fetch(`${API}/api/registro-publico`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      paisCodigo: "CR",
      nombreComercial: nombreClinica,
      tipoPersona: "fisica",
      tipoIdentificacionId: tipoId.rows[0].id,
      numeroIdentificacion: `1-${sufijo}-4242`,
      nombreFiscal: nombreClinica,
      nombreTitular: "Dra. Guardar Producto",
      email: `verif.producto.${sufijo}@vetlineai-test.com`,
      telefono: "88884242",
      password: "ClaveTest123!",
      esMedico: true,
      colegiatura: `COL-GP-${sufijo}`,
      agenteId: agente.rows[0].id,
    }),
  });
  const datosReg = (await reg.json()) as { access_token?: string };
  assert(reg.status === 201 && !!datosReg.access_token, "la clínica desechable se registró", reg.status);
  if (!datosReg.access_token) {
    await pool.end();
    process.exit(1);
  }
  const H = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${datosReg.access_token}`,
  };
  const tenant = await pool.query<{ id: string }>(`SELECT id FROM tenants WHERE nombre = $1`, [
    nombreClinica,
  ]);
  const tenantId = tenant.rows[0].id;

  // El módulo de inventario, encendido: sin él las rutas contestan 403.
  await pool.query(
    `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
     VALUES ($1,'inventario','habilitado')
     ON CONFLICT (tenant_id, modulo) DO UPDATE SET estado = 'habilitado'`,
    [tenantId]
  );

  try {
    // =================================================================
    console.log("\n1. CREAR EL PRODUCTO");
    // =================================================================
    const crear = await fetch(`${API}/api/inventario/productos`, {
      method: "POST",
      headers: H,
      body: JSON.stringify({
        codigo: `GP-${sufijo}`,
        nombre: "INYECTABLE DE PRUEBA 50",
        lineaNegocio: "farmacia",
        unidadBase: "ml",
        requiereReceta: true,
        requiereRefrigeracion: false,
        permiteStockNegativo: false,
        minimo: 0,
        puntoReorden: 0,
      }),
    });
    const creado = (await crear.json()) as { id?: string; error?: string };
    assert(crear.status === 201 && !!creado.id, "POST /inventario/productos crea el producto", creado.error ?? crear.status);
    if (!creado.id) throw new Error("sin producto no se puede seguir");
    const id = creado.id;

    // =================================================================
    console.log("\n2. EDITARLO SIN SUSTANCIA CONTROLADA");
    // =================================================================
    //
    // ESTE ES EL CASO QUE ESTABA ROTO. No hace falta nada raro: el
    // formulario tal como lo manda la pantalla al tocar «Guardar
    // cambios».
    const edicion = {
      nombre: "INYECTABLE DE PRUEBA 50 (editado)",
      principioActivo: "Principio de prueba",
      concentracion: "50 mg/ml",
      categoria: "inyectables",
      lineaNegocio: "farmacia",
      codigoCabys: "3004900000000",
      codigoTarifaIva: "08",
      unidadBase: "ml",
      requiereReceta: true,
      requiereRefrigeracion: true,
      vidaUtilAperturaDias: 28,
      permiteStockNegativo: false,
      minimo: 5,
      puntoReorden: 10,
      dosisPorKg: 2.5,
      unidadDosis: "mg",
      viaAdministracion: "intravenosa",
      frecuenciaSugerida: "cada 12 horas",
      duracionSugeridaCantidad: 3,
      duracionSugeridaUnidad: "dias",
      registroMedicamento: "REG-PRUEBA-1",
      // `forma_farmaceutica` es varchar(3): guarda el CÓDIGO de
      // Hacienda, no el nombre. Escribir «solucion_inyectable» ahí
      // revienta, y es un detalle que solo se ve llamando de verdad.
      formaFarmaceutica: "015",
      // La partida arancelaria son 12 dígitos exactos (CHECK de la
      // base), sin puntos: «3004.90.99» la rechaza.
      partidaArancelaria: "300490990000",
    };
    const r2 = await fetch(`${API}/api/inventario/productos/${id}`, {
      method: "PUT",
      headers: H,
      body: JSON.stringify(edicion),
    });
    const cuerpo2 = await r2.text();
    assert(
      r2.status === 200,
      "PUT /inventario/productos/:id guarda sin sustancia controlada",
      `${r2.status} ${cuerpo2.slice(0, 160)}`
    );
    // LA ASERCIÓN QUE HABRÍA ATRAPADO EL DEFECTO, dicha con sus
    // palabras: el error llegaba así y nadie lo veía.
    assert(
      !cuerpo2.includes("could not determine data type"),
      "y Postgres no rechaza la consulta por un parámetro sin tipo",
      cuerpo2.slice(0, 160)
    );

    const leido = (await (await fetch(`${API}/api/inventario/productos/${id}`, { headers: H })).json()) as Record<string, any>;
    const p = leido.producto ?? leido;
    assert(p.nombre === edicion.nombre, "el nombre quedó guardado", p.nombre);
    assert(p.codigo_cabys === edicion.codigoCabys, "el CABYS quedó guardado", p.codigo_cabys);
    assert(p.requiere_refrigeracion === true, "la refrigeración quedó guardada", p.requiere_refrigeracion);
    assert(Number(p.minimo) === 5 && Number(p.punto_reorden) === 10, "el mínimo y el punto de reorden", `${p.minimo}/${p.punto_reorden}`);
    assert(Number(p.dosis_por_kg) === 2.5, "la posología sugerida", p.dosis_por_kg);
    assert(p.via_administracion === "intravenosa", "la vía de administración", p.via_administracion);
    assert(p.registro_medicamento === "REG-PRUEBA-1", "el registro del medicamento", p.registro_medicamento);
    assert(Number(p.vida_util_apertura_dias) === 28, "la vida útil tras abrir", p.vida_util_apertura_dias);

    // =================================================================
    console.log("\n3. EDITARLO CON SUSTANCIA CONTROLADA Y SU CONVERSIÓN");
    // =================================================================
    const sus = await pool.query<{ id: string }>(
      // La unidad de control NO vive acá: la sustancia dice qué es y en
      // qué lista está; cómo se convierte a la unidad base es del
      // PRODUCTO, que es justo lo que esta prueba guarda más abajo.
      `INSERT INTO ctl_sustancias (tenant_id, pais_codigo, nombre, clase, lista)
       VALUES ($1, 'CR', $2, 'psicotropico', 'III') RETURNING id`,
      [tenantId, `Ketamina de prueba ${sufijo}`]
    ).catch(async (e) => {
      console.log("   (no se pudo sembrar la sustancia:", e.message, ")");
      return { rows: [] as Array<{ id: string }> };
    });
    if (sus.rows.length === 0) {
      assert(false, "hace falta una sustancia controlada para probar esta parte");
    } else {
      const r3 = await fetch(`${API}/api/inventario/productos/${id}`, {
        method: "PUT",
        headers: H,
        body: JSON.stringify({
          ...edicion,
          sustanciaControladaId: sus.rows[0].id,
          unidadControl: "mg",
          sustanciaPorUnidadBase: 50,
        }),
      });
      const cuerpo3 = await r3.text();
      assert(
        r3.status === 200,
        "PUT con sustancia controlada guarda",
        `${r3.status} ${cuerpo3.slice(0, 160)}`
      );
      const con = (await (await fetch(`${API}/api/inventario/productos/${id}`, { headers: H })).json()) as Record<string, any>;
      const pc = con.producto ?? con;
      assert(pc.sustancia_controlada_id === sus.rows[0].id, "la sustancia quedó asignada", pc.sustancia_controlada_id);
      assert(pc.unidad_control === "mg", "con su unidad de control", pc.unidad_control);
      assert(
        Number(pc.sustancia_por_unidad_base) === 50,
        "y su conversión: cuánta sustancia hay en una unidad base",
        pc.sustancia_por_unidad_base
      );
      // `es_controlado` SE DERIVA, no se escribe. Es lo que motivó el
      // hueco del $12, así que conviene verlo cumplido.
      assert(
        pc.es_controlado === true,
        "«es_controlado» se derivó solo de la sustancia, sin escribirlo",
        pc.es_controlado
      );

      // =================================================================
      console.log("\n4. QUITARLE LA SUSTANCIA");
      // =================================================================
      const r4 = await fetch(`${API}/api/inventario/productos/${id}`, {
        method: "PUT",
        headers: H,
        body: JSON.stringify(edicion),
      });
      assert(r4.status === 200, "PUT sin la sustancia vuelve a guardar", r4.status);
      const sin = (await (await fetch(`${API}/api/inventario/productos/${id}`, { headers: H })).json()) as Record<string, any>;
      const ps = sin.producto ?? sin;
      assert(ps.sustancia_controlada_id === null, "la sustancia se fue de verdad", ps.sustancia_controlada_id);
      assert(ps.es_controlado === false, "y el producto dejó de ser controlado", ps.es_controlado);
    }

    // =================================================================
    console.log("\n5. NINGÚN PARÁMETRO SIN NOMBRAR EN ESAS DOS CONSULTAS");
    // =================================================================
    //
    // La regla estática, acotada a las dos consultas de esta pantalla.
    // No pretende cubrir el backend entero —las consultas armadas por
    // pedazos no se pueden leer así— pero sí impide que el hueco vuelva
    // justo donde ya costó una pantalla.
    const ruta = path.resolve(__dirname, "../routes/inventario.routes.ts");
    const fuente = fs.readFileSync(ruta, "utf8");
    for (const [que, ancla] of [
      ["POST /inventario/productos", 'inventarioRouter.post("/productos"'],
      ["PUT /inventario/productos/:id", 'inventarioRouter.put("/productos/:id"'],
    ] as const) {
      const desde = fuente.indexOf(ancla);
      const sql = fuente.slice(fuente.indexOf("`", desde) + 1, fuente.indexOf("`", fuente.indexOf("`", desde) + 1));
      const usados = new Set([...sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1])));
      const max = usados.size ? Math.max(...usados) : 0;
      const huecos: number[] = [];
      for (let i = 1; i <= max; i++) if (!usados.has(i)) huecos.push(i);
      assert(
        desde >= 0 && max > 0 && huecos.length === 0,
        `${que} nombra todos sus parámetros, de $1 a $${max}`,
        huecos.map((n) => "$" + n)
      );
    }
  } finally {
    await pool.query(`DELETE FROM inv_productos WHERE tenant_id = $1`, [tenantId]).catch(() => undefined);
    await pool.query(`DELETE FROM ctl_sustancias WHERE tenant_id = $1`, [tenantId]).catch(() => undefined);
    await pool.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]).catch(() => {
      console.log("   (quedó la clínica desechable; la purga la limpia)");
    });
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
