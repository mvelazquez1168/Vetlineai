// EL BUSCADOR DE CABYS EN EL CATÁLOGO — punto 9 de la cola del
// 2026-12-03.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_cabys_en_catalogo.ts
//
// SIN --transpile-only. Entra al conjunto de antes del despliegue.
//
// LO QUE TIENE QUE SOSTENER, y por qué cada cosa:
//
//   · que la búsqueda ande **con el módulo de facturación apagado**, que
//     es la situación de Medicavet hoy. Si eso se rompe, la pantalla de
//     Inventario deja de poder clasificar y nadie se entera hasta que la
//     clínica lo intenta;
//   · que NO se abra el resto de facturación de paso: el verificador
//     pide un endpoint de facturación con el módulo apagado y espera que
//     siga cerrado;
//   · que varias palabras encuentren lo que una sola no encontraba;
//   · que un código inventado se diga que no existe, y que en bloque se
//     RECHACE en vez de escribirse en decenas de servicios.
//
// SE CORRE POR HTTP con un usuario real de Keycloak creado para esto
// —el mismo patrón que `verificar_acceso_por_rol`— porque los dos
// candados que importan (el módulo y el permiso) viven en middlewares,
// y llamar a las funciones directamente los saltearía.

import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { crearInvitacion } from "../invitaciones";
import { buscarUsuarioKeycloakPorEmail, eliminarUsuarioKeycloak } from "../keycloakAdmin";
import { readFileSync } from "fs";
import { join } from "path";

const API = process.env.API_URL ?? "http://localhost:4000/api";
const PREFIJO = "probe-cabys";
const CORREO = `${PREFIJO}-admin@probe.test`;
const CLAVE = "ProbeCabys2026!";

const back = (ruta: string) => readFileSync(join(__dirname, "..", ruta), "utf8");
const front = (ruta: string) => readFileSync(join("/app/frontend-src", ruta), "utf8");

let ok = true;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

interface Busqueda {
  resultados: Array<{ codigo: string; descripcion: string; codigoTarifaIvaSugerido: string | null }>;
  catalogoVacio: boolean;
  codigoInexistente?: boolean;
  sugeridosVeterinaria?: Array<{ codigo: string; descripcion: string }>;
  error?: string;
}

async function limpiar() {
  const id = await buscarUsuarioKeycloakPorEmail(CORREO);
  if (id) await eliminarUsuarioKeycloak(id);
  await pool.query(
    `DELETE FROM bitacora_auditoria
      WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(
    `DELETE FROM invitaciones_medico
      WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(
    `DELETE FROM mig_pendientes WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(
    `DELETE FROM inv_servicios WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(
    `DELETE FROM personas WHERE email LIKE $1 OR tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $2)`,
    [`${PREFIJO}%`, `${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_cabys_en_catalogo");
  await limpiar();

  // EL CATÁLOGO TIENE QUE ESTAR CARGADO para que esto pruebe algo. Si no
  // está, se dice y se corta: un verificador que pasa con el catálogo
  // vacío no verifica ninguna búsqueda.
  const cuantos = Number(
    (await pool.query<{ n: string }>(
      "SELECT count(*)::text AS n FROM fact_cat_cabys WHERE activo = true"
    )).rows[0].n
  );
  assert(cuantos > 20000, "el catálogo CABYS está cargado en esta base", `${cuantos} códigos`);
  if (cuantos === 0) {
    console.log("\nSin catálogo no se puede verificar la búsqueda. Corra `npm run cargar-catalogos-fe`.");
    await pool.end();
    process.exit(1);
  }

  // UNA CLÍNICA CON INVENTARIO Y SIN FACTURACIÓN: la de Medicavet hoy.
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  await pool.query(
    `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES
       ($1,'inventario','habilitado'),
       ($1,'expediente','habilitado'),
       ($1,'facturacion','deshabilitado')
     ON CONFLICT DO NOTHING`,
    [tenantId]
  );

  try {
    const inv = await crearInvitacion(
      pool,
      tenantId,
      `${PREFIJO} clínica`,
      null,
      CORREO,
      "Administración de prueba",
      ["admin_clinica"]
    );
    if (!inv.ok) throw new Error(`no se pudo invitar: ${inv.motivo}`);
    const aceptar = await fetch(`${API}/invitaciones/${inv.invitacion.token}/aceptar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nombre: "Administración de prueba", password: CLAVE }),
    });
    const cuerpo = (await aceptar.json()) as { access_token?: string; error?: string };
    if (!cuerpo.access_token) throw new Error(`sin token: ${cuerpo.error}`);
    const token = cuerpo.access_token;
    const auth = { Authorization: `Bearer ${token}` };

    const buscar = async (q: string) => {
      const r = await fetch(`${API}/clinica/cabys?q=${encodeURIComponent(q)}`, { headers: auth });
      return { estado: r.status, cuerpo: (await r.json()) as Busqueda };
    };

    // ---------------------------------------------------------------
    // 1. LA BÚSQUEDA SIN EL MÓDULO DE FACTURACIÓN
    // ---------------------------------------------------------------
    const rad = await buscar("radiografia");
    assert(
      rad.estado === 200 && rad.cuerpo.resultados.length > 0,
      "se busca CABYS con el módulo de facturación APAGADO",
      `HTTP ${rad.estado}, ${rad.cuerpo.resultados.length} resultados`
    );

    // Y NO SE ABRIÓ EL RESTO. Sin esta aserción, «se puede buscar» se
    // podría haber conseguido quitando el módulo de las rutas de
    // facturación, que es exactamente lo que el prompt pide no hacer.
    const fact = await fetch(`${API}/facturacion/cabys?q=radiografia`, { headers: auth });
    assert(
      fact.status === 403,
      "y las rutas de facturación siguen cerradas para esa clínica",
      `HTTP ${fact.status}`
    );

    // ---------------------------------------------------------------
    // 2. VARIAS PALABRAS, EN CUALQUIER ORDEN
    // ---------------------------------------------------------------
    const dos = await buscar("dental radiografia");
    assert(
      dos.cuerpo.resultados.length > 0,
      "«dental radiografia» encuentra «Radiografía dental» (antes, con el texto entero, daba cero)",
      dos.cuerpo.resultados[0]?.descripcion
    );
    const alReves = await buscar("abdomen ultrasonido");
    const enOrden = await buscar("ultrasonido abdomen");
    assert(
      alReves.cuerpo.resultados.length === enOrden.cuerpo.resultados.length &&
        alReves.cuerpo.resultados.length > 0,
      "el orden de las palabras no cambia el resultado",
      `${enOrden.cuerpo.resultados.length} / ${alReves.cuerpo.resultados.length}`
    );

    // SIN TILDES NI MAYÚSCULAS, que es como se escribe en un buscador.
    const conTilde = await buscar("RADIOGRAFÍA");
    assert(
      conTilde.cuerpo.resultados.length === rad.cuerpo.resultados.length,
      "con tildes y en mayúsculas da lo mismo",
      `${conTilde.cuerpo.resultados.length} / ${rad.cuerpo.resultados.length}`
    );

    // LA MÁS CORTA PRIMERO: con una palabra sola, lo que se busca es el
    // término, no una variante larga.
    assert(
      rad.cuerpo.resultados[0]?.descripcion === "Radiografía",
      "el primer resultado de «radiografia» es «Radiografía», no una variante larga",
      rad.cuerpo.resultados[0]?.descripcion
    );

    // ---------------------------------------------------------------
    // 3. EL CÓDIGO: POR PREFIJO, Y CON SU TARIFA
    // ---------------------------------------------------------------
    const porCodigo = await buscar("8351");
    assert(
      porCodigo.cuerpo.resultados.some((f) => f.codigo === "8351000000000"),
      "buscar «8351» trae el código de servicios veterinarios para animales domésticos"
    );
    const vet = porCodigo.cuerpo.resultados.find((f) => f.codigo === "8351000000000");
    assert(
      vet?.codigoTarifaIvaSugerido === "04",
      "y trae su tarifa sugerida, que es lo que llena el campo de impuesto",
      vet?.codigoTarifaIvaSugerido
    );

    // ---------------------------------------------------------------
    // 4. UN CÓDIGO QUE NO EXISTE SE DICE
    // ---------------------------------------------------------------
    const inventado = await buscar("9999999999999");
    assert(
      inventado.cuerpo.codigoInexistente === true && inventado.cuerpo.resultados.length === 0,
      "un código de 13 dígitos que no está en el catálogo se informa como inexistente"
    );
    // Y CON UN PREFIJO NO SE AFIRMA LA AUSENCIA: «835» no es un código.
    assert(
      porCodigo.cuerpo.codigoInexistente !== true,
      "con un prefijo no se afirma que el código no exista"
    );

    // ---------------------------------------------------------------
    // 5. CUANDO NO HAY NADA, LOS TRES CÓDIGOS VETERINARIOS
    // ---------------------------------------------------------------
    // «castracion» no está en ninguna de las descripciones del BCCR
    // (medido). Es el caso más frecuente con el vocabulario de una
    // clínica, y es donde la persona se queda sin saber qué hacer.
    const nada = await buscar("castracion");
    assert(
      nada.cuerpo.resultados.length === 0,
      "«castracion» no existe en el catálogo del BCCR (por eso hace falta el atajo)"
    );
    assert(
      (nada.cuerpo.sugeridosVeterinaria ?? []).some((f) => f.codigo === "8351000000000"),
      "y la respuesta trae los códigos de servicios veterinarios como atajo",
      (nada.cuerpo.sugeridosVeterinaria ?? []).map((f) => f.codigo).join(" ")
    );
    assert(
      (nada.cuerpo.sugeridosVeterinaria ?? []).length === 3,
      "los tres que tiene el catálogo: animales domésticos, ganado y n.c.p.",
      (nada.cuerpo.sugeridosVeterinaria ?? []).length
    );

    // ---------------------------------------------------------------
    // 6. LA COLA «SERVICIOS SIN CABYS», RESUELTA EN BLOQUE
    // ---------------------------------------------------------------
    const servicios: string[] = [];
    for (const nombre of ["Consulta general", "Castración de gata", "Vacuna triple felina"]) {
      const s = await pool.query<{ id: string }>(
        `INSERT INTO inv_servicios (tenant_id, codigo, nombre, linea_negocio, precio)
         VALUES ($1, $2, $3, 'consulta', 15000) RETURNING id`,
        [tenantId, `S-${servicios.length + 1}`, nombre]
      );
      servicios.push(s.rows[0].id);
      await pool.query(
        `INSERT INTO mig_pendientes (tenant_id, cola, entidad, destino_id, detalle)
         VALUES ($1, 'servicio_sin_cabys', 'servicio', $2, $3)`,
        [tenantId, s.rows[0].id, `${nombre} sin código CABYS`]
      );
    }
    // Y UNO QUE YA ESTÁ CLASIFICADO con su fila abierta: pasa cuando
    // alguien lo corrige desde el catálogo en vez de desde la cola.
    const hecho = await pool.query<{ id: string }>(
      `INSERT INTO inv_servicios (tenant_id, codigo, nombre, linea_negocio, precio, codigo_cabys)
       VALUES ($1, 'S-4', 'Radiografía de tórax', 'imagen', 25000, '9310207030403') RETURNING id`,
      [tenantId]
    );
    await pool.query(
      `INSERT INTO mig_pendientes (tenant_id, cola, entidad, destino_id, detalle)
       VALUES ($1, 'servicio_sin_cabys', 'servicio', $2, 'Radiografía de tórax sin código CABYS')`,
      [tenantId, hecho.rows[0].id]
    );

    const cola = async () => {
      const r = await fetch(`${API}/migracion/servicios-sin-cabys`, { headers: auth });
      return (await r.json()) as {
        servicios: Array<{ pendienteId: string; nombre: string }>;
        yaClasificados: number;
      };
    };

    const antes = await cola();
    assert(
      antes.servicios.length === 3,
      "la cola muestra los 3 servicios sin clasificar",
      antes.servicios.map((s) => s.nombre).join(", ")
    );
    assert(
      antes.yaClasificados === 1,
      "y cuenta aparte la fila del servicio que YA tiene código (no la muestra como pendiente)",
      antes.yaClasificados
    );

    // UN CÓDIGO INVENTADO SE RECHAZA EN BLOQUE. Acá sí, a diferencia del
    // editor: esto escribe el mismo código en varios servicios de una
    // vez, y limpiar eso es más caro que un rechazo.
    const malo = await fetch(`${API}/migracion/servicios-sin-cabys/clasificar`, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({
        pendientes: antes.servicios.map((s) => s.pendienteId),
        codigoCabys: "9999999999999",
        codigoTarifaIva: "04",
      }),
    });
    assert(
      malo.status === 400,
      "clasificar en bloque con un código que no está en el catálogo se rechaza",
      `HTTP ${malo.status}`
    );
    const sigueTodo = await cola();
    assert(
      sigueTodo.servicios.length === 3,
      "y no escribió nada: los 3 siguen pendientes"
    );

    // AHORA CON EL CÓDIGO REAL, dos de los tres.
    const dosDeTres = antes.servicios.slice(0, 2).map((s) => s.pendienteId);
    const bien = await fetch(`${API}/migracion/servicios-sin-cabys/clasificar`, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({
        pendientes: dosDeTres,
        codigoCabys: "8351000000000",
        codigoTarifaIva: "04",
      }),
    });
    const resultado = (await bien.json()) as { clasificados: number; descripcion: string | null };
    assert(
      bien.status === 200 && resultado.clasificados === 2,
      "clasificar en bloque escribe el código en los marcados",
      `HTTP ${bien.status}, ${resultado.clasificados}`
    );
    assert(
      (resultado.descripcion ?? "").includes("veterinarios"),
      "y devuelve la descripción del código, para poder decir qué se aplicó",
      resultado.descripcion
    );

    const escrito = await pool.query<{ codigo_cabys: string; codigo_tarifa_iva: string }>(
      `SELECT codigo_cabys, codigo_tarifa_iva FROM inv_servicios WHERE id = ANY($1::uuid[])`,
      [servicios.slice(0, 2)]
    );
    assert(
      escrito.rows.every((f) => f.codigo_cabys === "8351000000000" && f.codigo_tarifa_iva === "04"),
      "el código Y LA TARIFA quedaron en los dos servicios (la tarifa era la mitad que faltaba)",
      JSON.stringify(escrito.rows)
    );

    const despues = await cola();
    assert(
      despues.servicios.length === 1,
      "la cola queda con el que no se marcó: no se cerró nada de más",
      despues.servicios.map((s) => s.nombre).join(", ")
    );

    // CERRAR LOS QUE YA ESTABAN, sin escribirles nada.
    const cerrar = await fetch(`${API}/migracion/servicios-sin-cabys/cerrar-hechos`, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: "{}",
    });
    const cerrados = (await cerrar.json()) as { cerrados: number };
    assert(cerrados.cerrados === 1, "la fila del que ya tenía código se cierra sola", cerrados);
    const trasCerrar = await cola();
    assert(
      trasCerrar.yaClasificados === 0 && trasCerrar.servicios.length === 1,
      "y no quedan filas abiertas de trabajo ya hecho"
    );
    const intacto = await pool.query<{ codigo_cabys: string }>(
      `SELECT codigo_cabys FROM inv_servicios WHERE id = $1`,
      [hecho.rows[0].id]
    );
    assert(
      intacto.rows[0].codigo_cabys === "9310207030403",
      "cerrar no le cambió el código al servicio que ya estaba clasificado"
    );

    // ---------------------------------------------------------------
    // 7. LO QUE SE LEE DE LAS FUENTES
    // ---------------------------------------------------------------
    // UNA SOLA BÚSQUEDA. Si mañana alguien vuelve a escribir la consulta
    // dentro de la ruta de facturación, las dos pantallas ordenan
    // distinto y la de Inventario es la que queda peor.
    const rutaFact = back("routes/facturacionCr.routes.ts");
    assert(
      !/FROM fact_cat_cabys[\s\S]{0,400}ILIKE/.test(rutaFact),
      "la consulta de CABYS ya no está escrita dentro de la ruta de facturación"
    );
    assert(
      rutaFact.includes("buscarCabys(req.db!"),
      "esa ruta usa la misma función que la de la clínica"
    );

    // UN SOLO BUSCADOR EN PANTALLA, en los cuatro lugares.
    const usos = [
      "pages/inventario/Servicios.tsx",
      "pages/inventario/ProductoEditor.tsx",
      "components/migracion/ServiciosSinCabys.tsx",
      "pages/facturacion/EmitirComprobante.tsx",
    ].filter((f) => front(f).includes("<BuscadorCabys"));
    assert(
      usos.length === 4,
      "el mismo componente está en los cuatro lugares (servicios, productos, la cola y la emisión)",
      usos.length
    );

    // Y EL CAMPO DE TEXTO LIBRE DE 13 DÍGITOS YA NO ESTÁ. Es la mitad
    // que importa: si quedara, la pantalla seguiría dejando escribir un
    // código a mano sin buscar nada, que es el defecto original.
    const conTope = [
      "pages/inventario/Servicios.tsx",
      "pages/inventario/ProductoEditor.tsx",
    ].filter((f) => /maxLength=\{13\}/.test(front(f)));
    assert(
      conTope.length === 0,
      "ninguno de los dos editores tiene ya el campo libre de 13 dígitos",
      conTope.join(", ") || "ninguno"
    );
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(ok ? "\nTodo OK." : "\nHAY FALLOS.");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
