import { Router } from "express";
import { almacenamientoPrivado } from "../almacenamiento";
import { createHash } from "crypto";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { apariencia } from "../apariencia";
import { almacenamientoPublico, claveLogoDesdeValorGuardado } from "../almacenamiento";
import { contentTypePorClave } from "../almacenamiento/contentType";
import { verificarCarne } from "../appCliente/carne";
import { TAMANOS, componerIcono } from "../appCliente/iconoDeLaApp";
import {
  MINUTOS_DE_VIGENCIA_DEL_CODIGO,
  clinicaPorSlug,
  pedirCodigo,
  validarCodigo,
} from "../appCliente/sesion";
import { paginaDeLaClinica } from "../appCliente/paginaDeLaClinica";

// ---------------------------------------------------------------------
// LO QUE LA APP DEL CLIENTE SIRVE SIN SESIÓN.
//
// Son cuatro cosas, y ninguna más: la marca de la clínica (para pintar
// la pantalla de entrada), el manifiesto y el ícono (para que el
// teléfono la pueda instalar), el pedido y la validación del código, y
// la página pública del QR del carné.
//
// ---------------------------------------------------------------------
// LO QUE ESTO **NO** EXPONE, Y POR QUÉ IMPORTA
// ---------------------------------------------------------------------
//
// Una dirección pública con el nombre de la clínica adentro es un
// directorio: alguien podría recorrer slugs y armar la lista de clínicas
// de Vetline con su logo y su teléfono. Así que **el nombre y la marca
// solo salen cuando esa clínica tiene la app encendida**, y en cualquier
// otro caso —slug inexistente, clínica sin el módulo— la respuesta es
// exactamente la misma: `{ existe: false }`.
//
// Es el mismo criterio que el del código: no revelar quién es cliente.
// Acá, no revelar quién es clínica.
//
// ---------------------------------------------------------------------
// EL ARRANQUE EN DOS PASOS
// ---------------------------------------------------------------------
//
// `tenants` tiene RLS, así que sin `app.tenant_id` puesto una consulta
// no devuelve nada (comprobado contra la base). De ahí que `clinicaPorSlug`
// vaya contra el pool administrativo y recién después se abra la
// transacción CON la clínica puesta. Es el mismo arranque que usan las
// cinco páginas públicas por token que ya existían.
// ---------------------------------------------------------------------

export const appClientePublicoRouter = Router();

/** Lo que se responde cuando no hay nada que mostrar. Una sola forma. */
const NO_EXISTE = { existe: false as const };

function ipDe(req: { ip?: string; headers: Record<string, unknown> }): string | null {
  const reenviada = req.headers["x-forwarded-for"];
  if (typeof reenviada === "string" && reenviada.trim() !== "") {
    return reenviada.split(",")[0].trim().slice(0, 64);
  }
  return (req.ip ?? "").slice(0, 64) || null;
}

// ---------------------------------------------------------------------
// LA PÁGINA PÚBLICA DEL QR — va PRIMERO y con su propio segmento
// (`/carne/...`), no debajo de `/clinica/:slug`.
//
// Si compartiera forma con las rutas de la clínica, una clínica cuyo
// slug fuera «carne» se la comería. Un segmento fijo lo hace imposible
// en vez de improbable.
// ---------------------------------------------------------------------
appClientePublicoRouter.get("/carne/:token", async (req, res) => {
  try {
    // Dos pasos, igual que el certificado: primero de quién es ese
    // token, con el pool administrativo, y después la lectura con la
    // clínica puesta para que la RLS rija como en cualquier otra.
    // El hash se calcula en Node y no con `digest()` de Postgres: eso
    // exigiría la extensión `pgcrypto`, que esta base no tiene instalada
    // (`gen_random_uuid()` es nativo desde PG13 y no la necesita).
    const fila = await pool.query<{ tenant_id: string }>(
      `SELECT tenant_id FROM exp_certificados_vacunas WHERE token_hash = $1`,
      [createHash("sha256").update(req.params.token, "utf8").digest("hex")]
    );
    if (fila.rows.length === 0) return res.json({ valido: false });
    const datos = await conAlcanceTenant(fila.rows[0].tenant_id, (db) =>
      verificarCarne(db, req.params.token)
    );
    res.json(datos);
  } catch (err) {
    console.error("[app-cliente] GET /publico/carne/:token", err);
    res.status(500).json({ error: "No se pudo verificar el carné. Intente de nuevo." });
  }
});

// ---------------------------------------------------------------------
// LA MARCA DE LA CLÍNICA
// ---------------------------------------------------------------------
appClientePublicoRouter.get("/clinica/:slug", async (req, res) => {
  try {
    const clinica = await clinicaPorSlug(req.params.slug);
    if (!clinica || !clinica.moduloEncendido) return res.json(NO_EXISTE);

    const ap = await apariencia(pool, clinica.tenantId);
    res.json({
      existe: true,
      slug: clinica.slug,
      nombre: clinica.nombre,
      telefono: clinica.telefono,
      logoUrl: ap.logoUrl,
      // EL TEMA YA CALCULADO, no el color elegido: `tema.ts` resuelve el
      // contraste y los derivados, y la app solo escribe variables CSS.
      // Es el mismo contrato que usa la app de la clínica, y por eso las
      // dos pintan igual el mismo primario.
      tema: ap.calculado,
      minutosDelCodigo: MINUTOS_DE_VIGENCIA_DEL_CODIGO,
    });
  } catch (err) {
    console.error("[app-cliente] GET /publico/clinica/:slug", err);
    res.status(500).json({ error: "No se pudo cargar la clínica." });
  }
});

// ---------------------------------------------------------------------
// EL MANIFIESTO, POR CLÍNICA
//
// El manifiesto de `vite.config.ts` es estático y dice «Vetline Ai» con
// el azul de la plataforma. Un cliente que instala la app de su
// veterinaria tiene que ver el nombre de su veterinaria en la pantalla
// de inicio del teléfono: de ahí que esto lo genere el servidor y no el
// build.
//
// `scope` y `start_url` apuntan a `/c/<slug>/`, así que cada clínica se
// instala como una app distinta y el teléfono no las mezcla.
// ---------------------------------------------------------------------
/** De dónde cuelgan los íconos. Una sola vez, para no repetirla. */
const BASE_ICONO = "/api/app-cliente/publico/clinica";

// ---------------------------------------------------------------------
// LA PÁGINA DE LA CLÍNICA, con su nombre en el HTML.
//
// nginx manda acá las visitas a `/c/<slug>/…`. Si algo falla —el
// frontend no contesta, el slug no existe, la clínica no tiene la app—
// se responde 404 y nginx sirve el archivo estático de siempre: la app
// funciona igual, solo que el ícono del iPhone vuelve a decir «Mi
// veterinaria». Ver `appCliente/paginaDeLaClinica.ts`.
// ---------------------------------------------------------------------
appClientePublicoRouter.get("/clinica/:slug/pagina", async (req, res) => {
  try {
    const clinica = await clinicaPorSlug(req.params.slug);
    if (!clinica || !clinica.moduloEncendido) return res.status(404).json(NO_EXISTE);
    const html = await paginaDeLaClinica(clinica.slug, clinica.nombre);
    if (html === null) return res.status(404).json(NO_EXISTE);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.send(html);
  } catch (err) {
    // 404 y no 500: el fallo acá no es del cliente ni rompe la app —
    // nginx sirve el archivo de siempre— y un 500 en la carga de cada
    // pantalla llenaría el registro de errores que nadie puede
    // accionar. Queda la línea en la consola, que es lo que sirve.
    console.error("[app-cliente] GET /publico/clinica/:slug/pagina", err);
    res.status(404).json(NO_EXISTE);
  }
});

appClientePublicoRouter.get("/clinica/:slug/manifest.webmanifest", async (req, res) => {
  try {
    const clinica = await clinicaPorSlug(req.params.slug);
    if (!clinica || !clinica.moduloEncendido) {
      // 404 y no un manifiesto vacío: un manifiesto que existe pero no
      // dice nada hace que el navegador ofrezca instalar una app que no
      // está.
      return res.status(404).json(NO_EXISTE);
    }
    const ap = await apariencia(pool, clinica.tenantId);
    const base = `/c/${clinica.slug}/`;

    // EL TIPO YA NO SE DEDUCE DEL LOGO: el ícono que se sirve es un
    // PNG compuesto por nosotros, sea cual sea el formato del archivo
    // que la clínica subió. El comentario anterior —«un manifiesto que
    // miente sobre lo que sirve es un dato que alguien va a creer»—
    // sigue valiendo; lo que cambió es que ahora SIEMPRE es PNG.
    res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
    res.send(
      JSON.stringify({
        name: clinica.nombre,
        short_name: clinica.nombre.slice(0, 12),
        description: `La app de ${clinica.nombre}: las vacunas de sus mascotas, su carné y sus citas.`,
        lang: "es",
        dir: "ltr",
        start_url: base,
        scope: base,
        display: "standalone",
        orientation: "portrait",
        theme_color: ap.calculado.primario,
        background_color: "#F4F7F6",
        // TRES ÍCONOS, Y LOS TRES COMPUESTOS (fase 4).
        //
        // Antes había uno solo: el archivo del logo tal cual, con
        // `purpose: "any"` y un comentario que explicaba por qué no se
        // podía prometer `maskable` —el logo no es cuadrado y Android
        // le recortaría las esquinas, o sea las letras—.
        //
        // Ahora el ícono se COMPONE: el logo centrado sobre el color
        // de la clínica, y la versión maskable con el logo dentro del
        // 60 % central. Con eso la promesa es cierta y lo que el
        // recorte se lleva es color de fondo. Ver `iconoDeLaApp.ts`.
        icons: [
          {
            src: `${BASE_ICONO}/${clinica.slug}/icono-192.png`,
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: `${BASE_ICONO}/${clinica.slug}/icono-512.png`,
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: `${BASE_ICONO}/${clinica.slug}/icono-512.png?mascara=1`,
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      })
    );
  } catch (err) {
    console.error("[app-cliente] GET manifest", err);
    res.status(500).json({ error: "No se pudo armar el manifiesto." });
  }
});

/**
 * El ícono de la app: el logo de la clínica sobre su color.
 *
 * `/icono.png` SIGUE RESPONDIENDO porque es lo que declaran los
 * manifiestos que ya estén instalados en el teléfono de alguien: un
 * 404 ahí le dejaría el ícono roto hasta que reinstale la app.
 * Devuelve el de 512 sin máscara.
 */
async function servirIcono(
  req: { params: { slug: string }; query: Record<string, unknown> },
  res: {
    status: (n: number) => { end: () => void };
    setHeader: (k: string, v: string) => void;
    send: (b: Buffer) => void;
  },
  lado: number
): Promise<void> {
  const clinica = await clinicaPorSlug(req.params.slug);
  if (!clinica || !clinica.moduloEncendido) {
    res.status(404).end();
    return;
  }

  const ap = await apariencia(pool, clinica.tenantId);
  const r = await pool.query<{ logo_url: string | null }>(
    `SELECT logo_url FROM tenants WHERE id = $1`,
    [clinica.tenantId]
  );

  let logo: Buffer | null = null;
  const guardado = r.rows[0]?.logo_url;
  if (guardado) {
    try {
      logo = await almacenamientoPublico.leer(claveLogoDesdeValorGuardado(guardado));
    } catch (err) {
      // El logo configurado ya no está en el almacenamiento. Se
      // sirve el cuadrado de color en vez de fallar: un ícono roto
      // en la pantalla de inicio es peor que uno sin logo.
      console.error("[app-cliente] no se pudo leer el logo:", (err as Error).message);
    }
  }

  const png = await componerIcono({
    logo,
    fondo: ap.calculado.primario,
    lado,
    proposito: req.query.mascara === "1" ? "maskable" : "any",
  });
  res.setHeader("Content-Type", "image/png");
  // UNA HORA, igual que antes. Cambiar el logo o el color de la
  // clínica tarda hasta una hora en verse en un teléfono que ya
  // tenía el ícono; el navegador además lo cachea por su cuenta al
  // instalar la app, así que bajar este número no cambiaría mucho.
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.send(png);
}

for (const lado of TAMANOS) {
  appClientePublicoRouter.get(`/clinica/:slug/icono-${lado}.png`, async (req, res) => {
    try {
      await servirIcono(req, res, lado);
    } catch (err) {
      console.error("[app-cliente] GET icono", err);
      res.status(500).end();
    }
  });
}

appClientePublicoRouter.get("/clinica/:slug/icono.png", async (req, res) => {
  try {
    await servirIcono(req, res, 512);
  } catch (err) {
    console.error("[app-cliente] GET icono", err);
    res.status(500).end();
  }
});
// ---------------------------------------------------------------------
// PEDIR EL CÓDIGO
//
// LA RESPUESTA ES LA MISMA exista o no el correo. Es el punto 2 del
// prompt y es la única forma de que la pantalla no sea un detector de
// clientes de la clínica.
// ---------------------------------------------------------------------
appClientePublicoRouter.post("/clinica/:slug/codigo", async (req, res) => {
  try {
    const clinica = await clinicaPorSlug(req.params.slug);
    if (!clinica || !clinica.moduloEncendido) return res.status(404).json(NO_EXISTE);

    const email = typeof req.body?.email === "string" ? req.body.email : "";
    if (email.trim() === "") {
      return res.status(400).json({ error: "Escriba su correo." });
    }

    const r = await pedirCodigo(clinica, email, ipDe(req));
    if (!r.ok) {
      return res.status(429).json({ error: r.mensaje, esperaMinutos: r.minutos });
    }
    res.json({
      ok: true,
      // EL MENSAJE ES CONDICIONAL EN LA FORMA, NO EN EL HECHO: dice «si
      // el correo está registrado», que es verdad en los dos casos.
      mensaje:
        `Si el correo está registrado en ${clinica.nombre}, le llegó un código de 6 dígitos. ` +
        `Vence en ${MINUTOS_DE_VIGENCIA_DEL_CODIGO} minutos.`,
    });
  } catch (err) {
    console.error("[app-cliente] POST /publico/clinica/:slug/codigo", err);
    res.status(500).json({ error: "No se pudo enviar el código. Intente de nuevo." });
  }
});

// ---------------------------------------------------------------------
// ENTRAR
// ---------------------------------------------------------------------
appClientePublicoRouter.post("/clinica/:slug/entrar", async (req, res) => {
  try {
    const clinica = await clinicaPorSlug(req.params.slug);
    if (!clinica || !clinica.moduloEncendido) return res.status(404).json(NO_EXISTE);

    const email = typeof req.body?.email === "string" ? req.body.email : "";
    const codigo = typeof req.body?.codigo === "string" ? req.body.codigo : "";
    const propietarioId =
      typeof req.body?.propietarioId === "string" ? req.body.propietarioId : null;
    if (email.trim() === "" || codigo.trim() === "") {
      return res.status(400).json({ error: "Escriba su correo y el código." });
    }

    const r = await validarCodigo(clinica, email, codigo, {
      propietarioId,
      agente: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null,
    });

    if ("elegir" in r) {
      // VARIAS FICHAS CON EL MISMO CORREO (familias). Se devuelve la
      // lista y NO se gasta el código: lo que falta es elegir, no
      // acertar.
      return res.status(200).json({
        elegir: r.elegir.map((f) => ({ id: f.id, nombre: f.nombre, mascotas: f.mascotas })),
      });
    }
    if (!r.ok) {
      return res.status(401).json({ error: r.error, esperaMinutos: r.espera ?? null });
    }
    res.json({ token: r.token, venceEn: r.venceEn, nombre: r.nombre });
  } catch (err) {
    console.error("[app-cliente] POST /publico/clinica/:slug/entrar", err);
    res.status(500).json({ error: "No se pudo entrar. Intente de nuevo." });
  }
});

// ---------------------------------------------------------------------
// LA IMAGEN DE UN BANNER — prompt 17.
//
// ---------------------------------------------------------------------
// POR QUÉ ES PÚBLICA, Y POR QUÉ ESO NO ABRE NINGUNA PUERTA
// ---------------------------------------------------------------------
//
// Tiene que serlo: el punto 5 del prompt dice que al compartir se manda
// «la imagen del banner» por WhatsApp o Instagram, y esas plataformas
// la van a pedir sin ninguna sesión nuestra. Una imagen detrás de un
// token sale rota en el chat.
//
// Y una promoción es, por definición, lo que la clínica quiere que se
// vea. No es el expediente de nadie.
//
// LO QUE SÍ SE CUIDA es que esto no se convierta en una puerta al resto
// del almacenamiento privado: **solo sirve claves que empiezan con
// `banners/`**. Sin ese filtro, pedir
// `/publico/imagen/pacientes/<tenant>/<id>/foto.png` entregaría la foto
// de una mascota, que es exactamente lo contrario de lo que la fase 1
// construyó.
//
// La clave lleva un UUID, así que tampoco se adivina.
// ---------------------------------------------------------------------
appClientePublicoRouter.get("/imagen/*", async (req, res) => {
  try {
    const clave = decodeURIComponent(String((req.params as Record<string, string>)[0] ?? ""));
    if (!clave.startsWith("banners/") || clave.includes("..")) {
      return res.status(404).end();
    }
    const datos = await almacenamientoPrivado.leer(clave);
    res.setHeader("Content-Type", contentTypePorClave(clave));
    // Un año: la clave cambia cuando cambia la imagen, así que no hay
    // forma de servir una vieja por caché.
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.send(datos);
  } catch {
    res.status(404).end();
  }
});
