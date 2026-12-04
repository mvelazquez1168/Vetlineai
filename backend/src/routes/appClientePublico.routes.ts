import { Router } from "express";
import { almacenamientoPrivado } from "../almacenamiento";
import { createHash } from "crypto";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { apariencia } from "../apariencia";
import { almacenamientoPublico, claveLogoDesdeValorGuardado } from "../almacenamiento";
import { contentTypePorClave } from "../almacenamiento/contentType";
import { verificarCarne } from "../appCliente/carne";
import {
  MINUTOS_DE_VIGENCIA_DEL_CODIGO,
  clinicaPorSlug,
  pedirCodigo,
  validarCodigo,
} from "../appCliente/sesion";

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

    // EL TIPO REAL DEL ÍCONO, no «image/png» por el nombre del
    // endpoint. El logo de una clínica puede ser un JPEG, y hasta acá
    // el manifiesto declaraba PNG igual: el navegador lo acepta porque
    // mira el contenido, pero un manifiesto que miente sobre lo que
    // sirve es un dato que alguien va a creer.
    const logo = await pool.query<{ logo_url: string | null }>(
      `SELECT logo_url FROM tenants WHERE id = $1`,
      [clinica.tenantId]
    );
    const tipoDelIcono = logo.rows[0]?.logo_url
      ? contentTypePorClave(claveLogoDesdeValorGuardado(logo.rows[0].logo_url))
      : "image/png";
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
        icons: [
          {
            src: `/api/app-cliente/publico/clinica/${clinica.slug}/icono.png`,
            // `sizes` es una DECLARACIÓN, no un recorte: el navegador
            // escala. Se declaran los dos tamaños que Android y iOS
            // buscan, con la misma imagen.
            sizes: "192x192 512x512",
            type: tipoDelIcono,
            // `purpose: "any"` Y NO «maskable», a propósito. Un ícono
            // maskable se recorta en círculo y el logo de una clínica
            // casi nunca es cuadrado: lo que se perdería son las
            // esquinas, o sea las letras. Hasta que haya una imagen
            // cuadrada de verdad, es más honesto no prometer que sirve
            // de máscara. Ver el informe de la fase 1.
            purpose: "any",
          },
        ],
      })
    );
  } catch (err) {
    console.error("[app-cliente] GET manifest", err);
    res.status(500).json({ error: "No se pudo armar el manifiesto." });
  }
});

appClientePublicoRouter.get("/clinica/:slug/icono.png", async (req, res) => {
  try {
    const clinica = await clinicaPorSlug(req.params.slug);
    if (!clinica || !clinica.moduloEncendido) return res.status(404).end();

    const r = await pool.query<{ logo_url: string | null }>(
      `SELECT logo_url FROM tenants WHERE id = $1`,
      [clinica.tenantId]
    );
    const guardado = r.rows[0]?.logo_url;
    if (!guardado) {
      // SIN LOGO, se cae al ícono de la plataforma, que el frontend ya
      // sirve en la raíz. Un 404 acá dejaría la app instalable sin
      // ningún ícono, y el teléfono pone una captura de la pantalla.
      return res.redirect(302, "/icon-512.png");
    }
    const clave = claveLogoDesdeValorGuardado(guardado);
    const datos = await almacenamientoPublico.leer(clave);
    // El tipo sale de la clave, con la ÚNICA tabla de extensión → tipo
    // del backend. El nombre del endpoint dice `.png` porque es lo que
    // el manifiesto declara; si el logo es un JPEG se sirve como JPEG y
    // el navegador lo acepta igual (mira el contenido, no el nombre).
    res.setHeader("Content-Type", contentTypePorClave(clave));
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(datos);
  } catch (err) {
    console.error("[app-cliente] GET icono", err);
    res.status(404).end();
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
