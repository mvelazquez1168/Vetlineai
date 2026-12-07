// Verificador: BANNERS DE LA APP DEL CLIENTE — prompt 17.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_banners.ts
//
// SIN --transpile-only. Entra al conjunto que corre ANTES DE CADA
// DESPLIEGUE.
//
// ---------------------------------------------------------------------
// LO QUE EL PROMPT PIDE PROBAR, EN SUS TRES LISTAS
// ---------------------------------------------------------------------
//
// `verificar_banners`:
//   · estados según fechas, incluidos inicio futuro, fin pasado y pausa;
//   · segmentación (un cliente con solo perros no recibe uno de gatos);
//   · límite de 5 activos;
//   · cada tipo de destino;
//   · que una URL `http` se rechace;
//   · que el PDF se entregue con enlace firmado.
//
// `verificar_banner_eventos`:
//   · deduplicación de vistas por sesión;
//   · clics por cliente;
//   · la lista de «quiénes» con sus filtros;
//   · conversión dentro y fuera de la ventana;
//   · que los de prueba no cuenten;
//   · que un evento de un banner no visible se rechace;
//   · RLS entre clínicas.
//
// Compartibles:
//   · `compartido` a nombre del cliente;
//   · `visita_enlace` con su origen y su huella anónima;
//   · que un banner no compartible no acepte `compartido`.
//
// LAS TRES EN UN SOLO ARCHIVO, y no en tres: montan exactamente el
// mismo escenario —dos clínicas, cuatro clientes, siete banners— y
// repetirlo tres veces sería tres lugares donde arreglar el día que
// cambie una columna. Las secciones están numeradas como las listas.

import { createHash, randomUUID } from "crypto";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { almacenamientoPrivado } from "../almacenamiento";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  TOPE_DEL_CARRUSEL,
  enlaceDelPdf,
  estadoDe,
  guardar,
  origenDeLaVisita,
  paraElCliente,
  reordenar,
  verificarEnlaceDelPdf,
  visitanteAnonimo,
} from "../appCliente/banners";
import {
  metricas,
  quienesTocaron,
  registrar,
  registrarVisita,
} from "../appCliente/bannerEventos";

const API = process.env.API_URL ?? "http://localhost:4000";
const PREFIJO = "probe-banners";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

/** Dentro de N días (o antes, si es negativo), en ISO. */
function enDias(n: number): string {
  return new Date(Date.now() + n * 86400000).toISOString();
}

interface Clinica {
  tenantId: string;
  slug: string;
}

async function crearClinica(sufijo: string): Promise<Clinica> {
  const t = await pool.query<{ id: string; slug: string }>(
    `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
     VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id, slug`,
    [`${PREFIJO}-${sufijo}`, `${PREFIJO}-${sufijo}@probe.test`]
  );
  for (const m of ["expediente", "crm", "app_cliente"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [t.rows[0].id, m]
    );
  }
  return { tenantId: t.rows[0].id, slug: t.rows[0].slug };
}

async function crearCliente(
  tenantId: string,
  nombre: string,
  especie: string | null
): Promise<string> {
  const p = await pool.query<{ id: string }>(
    `INSERT INTO propietarios (tenant_id, nombre, email, telefono)
     VALUES ($1,$2,$3,'8888-8888') RETURNING id`,
    [tenantId, nombre, `${PREFIJO}-${nombre.toLowerCase()}@probe.test`]
  );
  if (especie) {
    const n = (
      await pool.query<{ n: number }>(
        `UPDATE tenants SET paciente_expediente_ultimo_numero =
           COALESCE(paciente_expediente_ultimo_numero,0)+1
         WHERE id = $1 RETURNING paciente_expediente_ultimo_numero AS n`,
        [tenantId]
      )
    ).rows[0].n;
    await pool.query(
      `INSERT INTO pacientes
         (tenant_id, propietario_id, nombre, especie, fecha_nacimiento, numero_expediente, estado)
       VALUES ($1,$2,$3,$4, current_date - interval '3 years', $5, 'activo')`,
      [tenantId, p.rows[0].id, `Mascota de ${nombre}`, especie, n]
    );
  }
  return p.rows[0].id;
}

async function nuevoBanner(
  tenantId: string,
  datos: Record<string, unknown>
): Promise<string> {
  const r = await conAlcanceTenant(tenantId, (db) =>
    guardar(db, tenantId, null, {
      titulo: "Promo",
      destinoTipo: "accion",
      accion: "invitar",
      desde: enDias(-1),
      hasta: enDias(10),
      publicado: true,
      ...datos,
    } as never)
  );
  if (!r.ok) throw new Error(`no se pudo crear el banner: ${r.error}`);
  return r.id;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_banners");
  await limpiar();

  const salud = await fetch(`${API}/api/health`).catch(() => null);
  if (!salud || !salud.ok) {
    console.log(`[FALLO] El backend no responde en ${API}: levántelo primero.`);
    process.exit(1);
  }

  const a = await crearClinica("a");
  const b = await crearClinica("b");
  const conPerro = await crearCliente(a.tenantId, "Perrera", "Canino");
  const conGato = await crearCliente(a.tenantId, "Gatera", "Felino");
  const deLaOtra = await crearCliente(b.tenantId, "Ajena", "Canino");

  // ===================================================================
  console.log("\n=== 1. El estado sale de las fechas y de la pausa ===");
  // ===================================================================

  const casos: Array<[string, Record<string, unknown>, string]> = [
    ["sin publicar", { publicado: false }, "borrador"],
    ["con inicio futuro", { desde: enDias(3), hasta: enDias(10) }, "programado"],
    ["vigente", {}, "activo"],
    ["pausado a mano", { pausado: true }, "pausado"],
    ["con fin pasado", { desde: enDias(-10), hasta: enDias(-1) }, "finalizado"],
  ];
  for (const [que, datos, esperado] of casos) {
    const id = await nuevoBanner(a.tenantId, datos);
    const f = await pool.query<{
      publicado: boolean;
      pausado: boolean;
      desde: string;
      hasta: string;
    }>(`SELECT publicado, pausado, desde::text, hasta::text FROM app_banners WHERE id = $1`, [id]);
    assert(estadoDe(f.rows[0]) === esperado, `un banner ${que} está «${esperado}»`, estadoDe(f.rows[0]));
  }
  // Y SOLO EL VIGENTE SE LE MUESTRA A ALGUIEN.
  const visibles = await conAlcanceTenant(a.tenantId, (db) =>
    paraElCliente(db, a.tenantId, conPerro, "inicio")
  );
  assert(visibles.length === 1, "de los cinco, al cliente le llega UNO: el vigente", visibles.length);

  await pool.query(`DELETE FROM app_banners WHERE tenant_id = $1`, [a.tenantId]);

  // ===================================================================
  console.log("\n=== 1b. La imagen del banner se puede PEDIR ===");
  // ===================================================================
  //
  // No estaba probado, y por eso la URL se rompió DOS VECES: primero le
  // faltaba `/publico/`, y después escapaba las barras de la clave
  // (`banners%2F…`), que la ruta `/imagen/*` contesta con 404. Las dos
  // se veían igual —la tarjeta se dibuja sin imagen, con el color de la
  // marca— y por eso ninguna se notó mirando la pantalla.
  //
  // Acá se guarda un objeto de verdad, se arma el banner con su clave y
  // **se pide la URL que el backend le da al navegador**. Mirar la
  // cadena no alcanza: lo que importa es qué contesta el servidor.
  const claveImagen = `banners/${a.tenantId}/${randomUUID()}.webp`;
  const bytesDeLaImagen = Buffer.from("RIFF0000WEBPVP8 prueba", "utf8");
  await almacenamientoPrivado.guardar(claveImagen, bytesDeLaImagen, "image/webp");
  const conImagen = await nuevoBanner(a.tenantId, {
    titulo: "Con imagen",
    imagenClave: claveImagen,
  });
  const [servido] = await conAlcanceTenant(a.tenantId, (db) =>
    paraElCliente(db, a.tenantId, conPerro, "inicio")
  );
  assert(
    servido?.id === conImagen && typeof servido.imagenUrl === "string",
    "el banner con imagen llega con su `imagenUrl`",
    servido?.imagenUrl
  );
  assert(
    (servido?.imagenUrl ?? "").includes(`banners/${a.tenantId}/`),
    "la URL conserva las barras de la clave, no las escapa a %2F",
    servido?.imagenUrl
  );
  const pedida = await fetch(`${API}${servido?.imagenUrl ?? ""}`);
  assert(pedida.status === 200, "y pedirla al backend devuelve 200, no 404", pedida.status);
  assert(
    (await pedida.arrayBuffer()).byteLength === bytesDeLaImagen.length,
    "con los bytes que se guardaron"
  );
  // Y SIGUE SIN SER UNA PUERTA AL RESTO DEL ALMACENAMIENTO.
  const ajena = await fetch(`${API}/api/app-cliente/publico/imagen/pacientes/x/foto.png`);
  assert(ajena.status === 404, "una clave que no empieza con `banners/` no se sirve", ajena.status);

  await pool.query(`DELETE FROM app_banners WHERE tenant_id = $1`, [a.tenantId]);

  // ===================================================================
  console.log("\n=== 2. Segmentación ===");
  // ===================================================================

  const deGatos = await nuevoBanner(a.tenantId, {
    titulo: "Baños para gatos",
    publico: "especie",
    especie: "Felino",
  });
  const paraTodos = await nuevoBanner(a.tenantId, { titulo: "Para todos" });

  const delPerro = await conAlcanceTenant(a.tenantId, (db) =>
    paraElCliente(db, a.tenantId, conPerro, "inicio")
  );
  assert(
    delPerro.length === 1 && delPerro[0].id === paraTodos,
    "un cliente con solo perros NO recibe el banner de gatos",
    delPerro.map((x) => x.titulo).join(", ")
  );
  const delGato = await conAlcanceTenant(a.tenantId, (db) =>
    paraElCliente(db, a.tenantId, conGato, "inicio")
  );
  assert(delGato.length === 2, "y el de gatos recibe los dos", delGato.length);

  // --- POR EDAD ---
  const deViejos = await nuevoBanner(a.tenantId, {
    titulo: "Para mayores",
    publico: "edad",
    edadMinAnios: 8,
  });
  const conMayores = await conAlcanceTenant(a.tenantId, (db) =>
    paraElCliente(db, a.tenantId, conPerro, "inicio")
  );
  assert(
    !conMayores.some((x) => x.id === deViejos),
    "una mascota de 3 años no entra en un banner para mayores de 8"
  );

  // --- POR SEGMENTO DEL CRM ---
  const seg = await pool.query<{ id: string }>(
    `INSERT INTO crm_segmentos (tenant_id, nombre, reglas)
     VALUES ($1, 'Probe gatos', $2::jsonb) RETURNING id`,
    // `valores` en plural: es el nombre que usa el compilador de
    // `crm/segmentos.ts`. La primera versión decía `valor` y el
    // segmento no casaba con nadie, en silencio.
    [a.tenantId, JSON.stringify({ campo: "especie", valores: ["Felino"] })]
  );
  const porSegmento = await nuevoBanner(a.tenantId, {
    titulo: "Del segmento",
    publico: "segmento",
    segmentoId: seg.rows[0].id,
  });
  const segPerro = await conAlcanceTenant(a.tenantId, (db) =>
    paraElCliente(db, a.tenantId, conPerro, "inicio")
  );
  const segGato = await conAlcanceTenant(a.tenantId, (db) =>
    paraElCliente(db, a.tenantId, conGato, "inicio")
  );
  assert(
    !segPerro.some((x) => x.id === porSegmento) && segGato.some((x) => x.id === porSegmento),
    "el segmento guardado del CRM decide igual que el compilador de reglas"
  );

  await pool.query(`DELETE FROM app_banners WHERE tenant_id = $1`, [a.tenantId]);

  // ===================================================================
  console.log("\n=== 3. El tope del carrusel ===");
  // ===================================================================

  for (let i = 0; i < TOPE_DEL_CARRUSEL + 2; i++) {
    await nuevoBanner(a.tenantId, { titulo: `Promo ${i}`, orden: i });
  }
  const carrusel = await conAlcanceTenant(a.tenantId, (db) =>
    paraElCliente(db, a.tenantId, conPerro, "inicio")
  );
  assert(
    carrusel.length === TOPE_DEL_CARRUSEL,
    `en Inicio entran ${TOPE_DEL_CARRUSEL} y no más`,
    carrusel.length
  );
  assert(
    carrusel[0].titulo === "Promo 0" && carrusel[4].titulo === "Promo 4",
    "y son los primeros por orden, no cinco cualesquiera",
    carrusel.map((x) => x.titulo).join(" ")
  );
  // EN PROMOCIONES NO HAY TOPE: es una lista, no un carrusel.
  const promos = await conAlcanceTenant(a.tenantId, (db) =>
    paraElCliente(db, a.tenantId, conPerro, "promociones")
  );
  assert(promos.length === TOPE_DEL_CARRUSEL + 2, "en Promociones salen todos", promos.length);

  await pool.query(`DELETE FROM app_banners WHERE tenant_id = $1`, [a.tenantId]);

  // ===================================================================
  console.log("\n=== 4. Los cuatro destinos, y el http que se rechaza ===");
  // ===================================================================

  const destinos: Array<[string, Record<string, unknown>]> = [
    ["contenido", { destinoTipo: "contenido", contenidoCuerpo: "## Hola\nUn texto." }],
    ["pdf", { destinoTipo: "pdf", pdfClave: "banners/x/y.pdf", pdfNombre: "reglamento.pdf" }],
    ["url", { destinoTipo: "url", urlExterna: "https://ejemplo.test/promo" }],
    ["accion", { destinoTipo: "accion", accion: "comparte_y_gana" }],
  ];
  for (const [tipo, datos] of destinos) {
    const id = await nuevoBanner(a.tenantId, { titulo: `Destino ${tipo}`, ...datos });
    assert(id.length === 36, `un banner con destino «${tipo}» se guarda`);
  }

  const httpPelado = await conAlcanceTenant(a.tenantId, (db) =>
    guardar(db, a.tenantId, null, {
      titulo: "Inseguro",
      destinoTipo: "url",
      urlExterna: "http://ejemplo.test/promo",
      desde: enDias(-1),
      hasta: enDias(10),
    } as never)
  );
  assert(!httpPelado.ok, "una dirección http:// se rechaza");
  assert(
    !httpPelado.ok && httpPelado.error.includes("https"),
    "y el mensaje dice qué hay que escribir",
    !httpPelado.ok ? httpPelado.error : ""
  );

  const sinCuerpo = await conAlcanceTenant(a.tenantId, (db) =>
    guardar(db, a.tenantId, null, {
      titulo: "Vacío",
      destinoTipo: "contenido",
      desde: enDias(-1),
      hasta: enDias(10),
    } as never)
  );
  assert(!sinCuerpo.ok, "un banner que dice «contenido» sin contenido se rechaza");

  const alReves = await conAlcanceTenant(a.tenantId, (db) =>
    guardar(db, a.tenantId, null, {
      titulo: "Al revés",
      destinoTipo: "accion",
      accion: "invitar",
      desde: enDias(10),
      hasta: enDias(1),
    } as never)
  );
  assert(!alReves.ok, "y uno que termina antes de empezar, también");

  // ===================================================================
  console.log("\n=== 5. El PDF, con enlace firmado que vence ===");
  // ===================================================================

  const conPdf = await nuevoBanner(a.tenantId, {
    titulo: "Reglamento",
    destinoTipo: "pdf",
    pdfClave: "banners/x/reglamento.pdf",
    pdfNombre: "reglamento.pdf",
  });
  const enlace = enlaceDelPdf(conPdf);
  const v = new URL(`http://x${enlace}`).searchParams;
  assert(
    verificarEnlaceDelPdf(conPdf, v.get("v")!, v.get("f")!) === "ok",
    "el enlace recién emitido sirve"
  );
  assert(
    verificarEnlaceDelPdf(conPdf, v.get("v")!, "0".repeat(32)) === "invalido",
    "con la firma cambiada, no"
  );
  assert(
    verificarEnlaceDelPdf(conPdf, String(Date.now() - 1000), v.get("f")!) === "invalido",
    "y moverle el vencimiento tampoco cuela: la fecha entra en la firma"
  );
  // Un enlace de verdad vencido: se firma con una fecha pasada.
  const vencido = Date.now() - 1000;
  const { createHmac } = await import("crypto");
  const { config } = await import("../config");
  const firmaVieja = createHmac("sha256", config.jwtSecret)
    .update(`pdf:${conPdf}:${vencido}`)
    .digest("hex")
    .slice(0, 32);
  assert(
    verificarEnlaceDelPdf(conPdf, String(vencido), firmaVieja) === "vencido",
    "un enlace nuestro pero vencido dice «vencido», no «inválido»"
  );
  assert(
    verificarEnlaceDelPdf(conPdf, undefined, undefined) === "invalido",
    "y sin firma, inválido"
  );

  await pool.query(`DELETE FROM app_banners WHERE tenant_id = $1`, [a.tenantId]);

  // ===================================================================
  console.log("\n=== 6. Vistas: una por cliente, banner y sesión ===");
  // ===================================================================

  const medido = await nuevoBanner(a.tenantId, { titulo: "Medido" });
  const sesion1 = await pool.query<{ id: string }>(
    `INSERT INTO app_cli_sesiones (tenant_id, propietario_id, token_hash, vence_en)
     VALUES ($1,$2,$3, now() + interval '30 days') RETURNING id`,
    [a.tenantId, conPerro, createHash("sha256").update("probe-s1").digest("hex")]
  );
  const sesion2 = await pool.query<{ id: string }>(
    `INSERT INTO app_cli_sesiones (tenant_id, propietario_id, token_hash, vence_en)
     VALUES ($1,$2,$3, now() + interval '30 days') RETURNING id`,
    [a.tenantId, conPerro, createHash("sha256").update("probe-s2").digest("hex")]
  );

  const ver = (sesionId: string, esPrueba = false) =>
    conAlcanceTenant(a.tenantId, (db) =>
      registrar(db, a.tenantId, {
        bannerId: medido,
        propietarioId: conPerro,
        tipo: "vista",
        ubicacion: "inicio",
        sesionId,
        esPrueba,
      })
    );

  const v1 = await ver(sesion1.rows[0].id);
  const v2 = await ver(sesion1.rows[0].id);
  const v3 = await ver(sesion2.rows[0].id);
  assert(v1.ok && v1.duplicado !== true, "la primera vista se cuenta");
  assert(v2.ok && v2.duplicado === true, "la segunda en la MISMA sesión no suma");
  assert(v3.ok && v3.duplicado !== true, "y en otra sesión sí: es otra vez que entró");

  // ===================================================================
  console.log("\n=== 7. Clics, «quiénes» y los de prueba ===");
  // ===================================================================

  const tocar = (propietarioId: string, esPrueba = false) =>
    conAlcanceTenant(a.tenantId, (db) =>
      registrar(db, a.tenantId, {
        bannerId: medido,
        propietarioId,
        tipo: "clic",
        ubicacion: "inicio",
        sesionId: sesion1.rows[0].id,
        esPrueba,
      })
    );
  await tocar(conPerro);
  await tocar(conPerro);
  await tocar(conGato);
  await tocar(conGato, true); // de prueba: no cuenta

  const b1 = (
    await conAlcanceTenant(a.tenantId, (db) => paraElCliente(db, a.tenantId, conPerro, "inicio"))
  ).find((x) => x.id === medido)!;
  const m = await conAlcanceTenant(a.tenantId, (db) => metricas(db, a.tenantId, b1));
  assert(m.clics === 3, "se cuentan los tres clics reales", m.clics);
  assert(m.clientesQueTocaron === 2, "de dos clientes distintos", m.clientesQueTocaron);
  assert(m.clientesQueVieron === 1, "y lo vio uno", m.clientesQueVieron);
  assert(
    m.tasaDeClic !== null && Math.abs(m.tasaDeClic - 2) < 0.01,
    "la tasa es tocaron ÷ vieron",
    m.tasaDeClic
  );

  const quienes = await conAlcanceTenant(a.tenantId, (db) =>
    quienesTocaron(db, a.tenantId, b1, "todos")
  );
  assert(quienes.length === 2, "la lista de quiénes trae a los dos", quienes.length);
  assert(
    quienes.every((q) => !q.convirtio),
    "y ninguno convirtió todavía"
  );
  const sinConvertir = await conAlcanceTenant(a.tenantId, (db) =>
    quienesTocaron(db, a.tenantId, b1, "sin_convertir")
  );
  assert(sinConvertir.length === 2, "el filtro «no compraron» los trae a los dos");
  const convirtieron = await conAlcanceTenant(a.tenantId, (db) =>
    quienesTocaron(db, a.tenantId, b1, "convirtieron")
  );
  assert(convirtieron.length === 0, "y el de «compraron», a ninguno");

  // --- UN EVENTO DE UN BANNER QUE NO PODÍA VER ---
  const soloGatos = await nuevoBanner(a.tenantId, {
    titulo: "Solo gatos",
    publico: "especie",
    especie: "Felino",
  });
  const ajeno = await conAlcanceTenant(a.tenantId, (db) =>
    registrar(db, a.tenantId, {
      bannerId: soloGatos,
      propietarioId: conPerro,
      tipo: "clic",
      ubicacion: "inicio",
      sesionId: sesion1.rows[0].id,
    })
  );
  assert(!ajeno.ok, "un clic de un banner que no le tocaba se rechaza");

  const dormido = await nuevoBanner(a.tenantId, {
    titulo: "Dormido",
    desde: enDias(5),
    hasta: enDias(10),
  });
  const aDormido = await conAlcanceTenant(a.tenantId, (db) =>
    registrar(db, a.tenantId, {
      bannerId: dormido,
      propietarioId: conPerro,
      tipo: "clic",
      ubicacion: "inicio",
      sesionId: sesion1.rows[0].id,
    })
  );
  assert(!aDormido.ok, "y uno de un banner que todavía no empezó, también");

  // ===================================================================
  console.log("\n=== 8. Conversión: dentro y fuera de la ventana ===");
  // ===================================================================

  const servicio = await pool.query<{ id: string }>(
    // `linea_negocio` es NOT NULL: todo ingreso tiene su línea, que es
    // una de las reglas no negociables de la guía rectora.
    `INSERT INTO inv_servicios (tenant_id, codigo, nombre, precio, activo, linea_negocio)
     VALUES ($1,'PROBE-B','Baño de prueba',10000,true,
             (SELECT codigo FROM lineas_negocio ORDER BY codigo LIMIT 1))
     RETURNING id`,
    [a.tenantId]
  );
  await pool.query(
    `UPDATE app_banners SET conversion_servicio_id = $2, conversion_dias = 7 WHERE id = $1`,
    [medido, servicio.rows[0].id]
  );

  // Una venta DENTRO de la ventana y otra fuera, para el mismo cliente.
  for (const [dias, cliente] of [
    [2, conPerro],
    [30, conGato],
  ] as Array<[number, string]>) {
    const cuenta = await pool.query<{ id: string }>(
      // `numero` es NOT NULL y lo asigna la numeración de la clínica;
      // acá no hace falta esa secuencia, solo un número que no choque.
      `INSERT INTO vta_cuentas (tenant_id, propietario_id, estado, numero, cerrada_en)
       VALUES ($1,$2,'cobrada',
               (SELECT COALESCE(max(numero), 0) + 1 FROM vta_cuentas WHERE tenant_id = $1),
               now() + ($3 || ' days')::interval)
       RETURNING id`,
      [a.tenantId, cliente, String(dias)]
    );
    await pool.query(
      `INSERT INTO vta_cargos
         (tenant_id, cuenta_id, origen, servicio_id, descripcion, cantidad, precio_unitario)
       VALUES ($1,$2,'manual',$3,'Baño',1,10000)`,
      [a.tenantId, cuenta.rows[0].id, servicio.rows[0].id]
    );
  }

  const b2 = { ...b1, conversionServicioId: servicio.rows[0].id, conversionDias: 7 };
  const m2 = await conAlcanceTenant(a.tenantId, (db) => metricas(db, a.tenantId, b2));
  assert(m2.mideConversion, "el banner ahora dice qué cuenta como conversión");
  assert(
    m2.convirtieron === 1,
    "convierte SOLO el que compró dentro de los 7 días",
    m2.convirtieron
  );
  assert(m2.montoVendido === 10000, "y el monto es el de esa venta", m2.montoVendido);

  const conv = await conAlcanceTenant(a.tenantId, (db) =>
    quienesTocaron(db, a.tenantId, b2, "convirtieron")
  );
  assert(conv.length === 1 && conv[0].propietarioId === conPerro, "la lista lo dice igual");

  // ===================================================================
  console.log("\n=== 9. Compartibles ===");
  // ===================================================================

  const compartible = await nuevoBanner(a.tenantId, {
    titulo: "Comparta y gane",
    compartible: true,
  });
  const noCompartible = await nuevoBanner(a.tenantId, { titulo: "No se comparte" });

  const comp = await conAlcanceTenant(a.tenantId, (db) =>
    registrar(db, a.tenantId, {
      bannerId: compartible,
      propietarioId: conPerro,
      tipo: "compartido",
      ubicacion: "promociones",
      sesionId: sesion1.rows[0].id,
    })
  );
  assert(comp.ok, "un banner compartible acepta el evento `compartido`");
  const aNombre = await pool.query<{ propietario_id: string }>(
    `SELECT propietario_id FROM app_banner_eventos
      WHERE banner_id = $1 AND tipo = 'compartido'`,
    [compartible]
  );
  assert(
    aNombre.rows[0]?.propietario_id === conPerro,
    "y queda a nombre del cliente, no anónimo"
  );

  const noDeberia = await conAlcanceTenant(a.tenantId, (db) =>
    registrar(db, a.tenantId, {
      bannerId: noCompartible,
      propietarioId: conPerro,
      tipo: "compartido",
      ubicacion: "promociones",
      sesionId: sesion1.rows[0].id,
    })
  );
  assert(!noDeberia.ok, "uno que no es compartible NO lo acepta");

  // --- LA VISITA AL ENLACE ---
  await conAlcanceTenant(a.tenantId, (db) =>
    registrarVisita(db, a.tenantId, {
      bannerId: compartible,
      origen: origenDeLaVisita("https://l.instagram.com/?u=algo"),
      visitante: visitanteAnonimo("1.2.3.4", "Mozilla/5.0"),
    })
  );
  const visita = await pool.query<{
    propietario_id: string | null;
    origen: string;
    visitante: string;
  }>(
    `SELECT propietario_id, origen, visitante FROM app_banner_eventos
      WHERE banner_id = $1 AND tipo = 'visita_enlace'`,
    [compartible]
  );
  assert(visita.rows[0]?.origen === "instagram", "la visita guarda de dónde vino", visita.rows[0]?.origen);
  assert(
    visita.rows[0]?.propietario_id === null,
    "y NO a nombre de nadie: quien la abrió todavía no es cliente"
  );
  assert(
    (visita.rows[0]?.visitante ?? "").length === 32 &&
      !visita.rows[0].visitante.includes("1.2.3.4"),
    "la huella es un hash, no la dirección de nadie",
    visita.rows[0]?.visitante
  );
  assert(
    visitanteAnonimo("1.2.3.4", "Mozilla/5.0") === visita.rows[0]?.visitante,
    "y es estable: el mismo visitante no se cuenta dos veces como dos"
  );
  assert(
    origenDeLaVisita(undefined) === "directo" &&
      origenDeLaVisita("https://api.whatsapp.com/x") === "whatsapp",
    "los otros orígenes se reconocen igual"
  );

  // ===================================================================
  console.log("\n=== 10. Aislamiento entre clínicas ===");
  // ===================================================================

  const deLaOtraClinica = await nuevoBanner(b.tenantId, { titulo: "De la otra" });
  const desdeA = await conAlcanceTenant(a.tenantId, (db) =>
    paraElCliente(db, a.tenantId, conPerro, "promociones")
  );
  assert(
    !desdeA.some((x) => x.id === deLaOtraClinica),
    "el banner de otra clínica no aparece"
  );
  const eventoCruzado = await conAlcanceTenant(a.tenantId, (db) =>
    registrar(db, a.tenantId, {
      bannerId: deLaOtraClinica,
      propietarioId: conPerro,
      tipo: "clic",
      ubicacion: "inicio",
      sesionId: sesion1.rows[0].id,
    })
  );
  assert(!eventoCruzado.ok, "y no se le puede registrar un evento desde otra clínica");

  const clienteAjeno = await conAlcanceTenant(b.tenantId, (db) =>
    paraElCliente(db, b.tenantId, deLaOtra, "promociones")
  );
  assert(
    clienteAjeno.length === 1 && clienteAjeno[0].id === deLaOtraClinica,
    "y cada clínica ve lo suyo",
    clienteAjeno.length
  );

  // ===================================================================
  console.log("\n=== 11. El evento en la ficha del cliente ===");
  // ===================================================================
  //
  // El prompt (§4) pide que la ficha del CRM muestre «Tocó el banner X».
  // El clic ya ocurrió tres veces en la §7, dos de ellas del mismo
  // cliente, y una cuarta fue de prueba: esto comprueba que la línea de
  // tiempo tiene UNA fila por cliente y ninguna por la prueba.

  const enLaFicha = await conAlcanceTenant(a.tenantId, (db) =>
    db.query<{ propietario_id: string; resumen: string }>(
      `SELECT i.propietario_id, i.resumen
         FROM crm_interacciones i
         JOIN app_banner_eventos e ON e.id = i.origen_id
        WHERE i.tenant_id = $1 AND i.tipo = 'banner_tocado'
          AND i.origen_tabla = 'app_banner_eventos' AND e.banner_id = $2`,
      [a.tenantId, medido]
    )
  );
  assert(
    enLaFicha.rows.length === 2,
    "quedó UNA línea por cliente que lo tocó, no una por clic",
    enLaFicha.rows.length
  );
  assert(
    enLaFicha.rows.every((f) => f.resumen.includes("en la app")),
    "y dice qué promoción fue",
    enLaFicha.rows[0]?.resumen
  );
  const tipoEnCatalogo = await conAlcanceTenant(a.tenantId, (db) =>
    db.query(`SELECT 1 FROM crm_tipos_evento WHERE codigo = 'banner_tocado'`)
  );
  assert(
    tipoEnCatalogo.rows.length === 1,
    "y el tipo está en `crm_tipos_evento`: sin eso la ficha no sabe cómo llamarlo"
  );

  // ===================================================================
  console.log("\n=== 12. Arrastrar para reordenar ===");
  // ===================================================================

  const paraOrdenar = await conAlcanceTenant(a.tenantId, (db) =>
    db.query<{ id: string }>(
      `SELECT id FROM app_banners WHERE tenant_id = $1 ORDER BY orden, creado_en LIMIT 3`,
      [a.tenantId]
    )
  );
  const ordenNuevo = paraOrdenar.rows.map((f) => f.id).reverse();
  await conAlcanceTenant(a.tenantId, (db) => reordenar(db, a.tenantId, ordenNuevo));
  const yaOrdenados = await conAlcanceTenant(a.tenantId, (db) =>
    db.query<{ id: string; orden: number }>(
      `SELECT id, orden FROM app_banners WHERE id = ANY($1::uuid[]) ORDER BY orden`,
      [ordenNuevo]
    )
  );
  assert(
    yaOrdenados.rows.map((f) => f.id).join(",") === ordenNuevo.join(","),
    "los tres quedaron en el orden pedido",
    yaOrdenados.rows.map((f) => f.orden)
  );

  // Y UNO DE OTRA CLÍNICA NO SE MUEVE. Un `UPDATE ... FROM unnest()`
  // sin el `tenant_id` en el WHERE reordenaría el carrusel del vecino
  // con los números de esta clínica, y nadie lo notaría acá.
  const ordenAjenoAntes = await conAlcanceTenant(b.tenantId, (db) =>
    db.query<{ orden: number }>(`SELECT orden FROM app_banners WHERE id = $1`, [
      deLaOtraClinica,
    ])
  );
  await conAlcanceTenant(a.tenantId, (db) => reordenar(db, a.tenantId, [deLaOtraClinica]));
  const ordenAjenoDespues = await conAlcanceTenant(b.tenantId, (db) =>
    db.query<{ orden: number }>(`SELECT orden FROM app_banners WHERE id = $1`, [
      deLaOtraClinica,
    ])
  );
  assert(
    ordenAjenoAntes.rows[0].orden === ordenAjenoDespues.rows[0].orden,
    "y el banner de la otra clínica no se movió",
    ordenAjenoDespues.rows[0].orden
  );

  await limpiar();
  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones.`);
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  await limpiar().catch(() => undefined);
  await pool.end();
  process.exit(1);
});
