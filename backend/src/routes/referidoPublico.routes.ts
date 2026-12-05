import { Router } from "express";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { apariencia } from "../apariencia";
import { datosPublicos } from "../fidelizacion/referidos";
import { origenDeLaVisita, visitanteAnonimo } from "../appCliente/banners";
import { registrarVisita } from "../appCliente/bannerEventos";
import { verificarPorVisita } from "../appCliente/retos";
import { hoyEnLaClinica } from "../fecha";

// ---------------------------------------------------------------------
// LA PÁGINA PÚBLICA DEL ENLACE DE REFERIDO — prompt 15b, §B2.
//
// SIN SESIÓN, igual que las páginas del 15a, y por los mismos cuatro
// motivos escritos en `respuestaPublica.routes.ts`. Las diferencias que
// sí importan están acá:
//
// 1. EL TENANT SALE DEL CÓDIGO, no de la petición. El código se busca
//    primero con el pool administrador —no hay sesión, así que no hay
//    `app.tenant_id` que poner— y todo lo demás corre dentro de
//    `conAlcanceTenant` con ESE tenant. Ninguna ruta de acá acepta un
//    tenant del cliente.
//
// 2. EL CÓDIGO NO ES UN SECRETO, y por eso esta ruta expone MENOS que
//    las de token. Un código como LAURA-4821 es adivinable: son cuatro
//    dígitos. Lo que devuelve, entonces, tiene que ser información que
//    no importe si alguien la adivina: el NOMBRE DE PILA de quien
//    refiere, el beneficio para el nuevo cliente y los datos de la
//    CLÍNICA —que son públicos—. Nada del cliente que refirió: ni
//    apellido, ni teléfono, ni correo, ni cuántos referidos trajo, ni
//    sus mascotas. `datosPublicos` es el único lugar que decide eso.
//
// 3. NO SE ESCRIBE NADA. Abrir el enlace no registra al referido: eso
//    pasa cuando el cliente llega a la clínica y alguien lo da de alta
//    con el código (§B3). Si abrir el enlace registrara, el programa
//    premiaría a quien reenvía mensajes, no a quien trae clientes.
//
// 4. UN 200 CON `valido: false` y no un 404, como en el 15a: la página
//    tiene que poder mostrar el mensaje. Y si el programa está apagado,
//    el código es válido pero NO se anuncia ningún beneficio: la
//    clínica no puede quedar prometiendo algo que ya no da.
// ---------------------------------------------------------------------

export const referidoPublicoRouter = Router();

referidoPublicoRouter.get("/:codigo", async (req, res) => {
  const codigo = String(req.params.codigo ?? "").trim();
  try {
    if (codigo.length < 3 || codigo.length > 64) {
      return res.json({ valido: false, mensaje: "Este enlace no es válido." });
    }

    // PASO 1: ¿de qué clínica es este código? Con el pool administrador,
    // porque todavía no hay alcance que poner.
    const r = await pool.query<{ tenant_id: string }>(
      `SELECT tenant_id FROM fid_codigos_referido WHERE upper(codigo) = upper($1)`,
      [codigo]
    );
    if (r.rowCount === 0) {
      return res.json({ valido: false, mensaje: "Este enlace no es válido." });
    }
    const tenantId = r.rows[0].tenant_id;

    // PASO 2: todo lo demás, con el alcance de ESA clínica puesto.
    const datos = await conAlcanceTenant(tenantId, (db) => datosPublicos(db, codigo));
    if (!datos) {
      return res.json({ valido: false, mensaje: "Este enlace no es válido." });
    }

    // LA MARCA DE LA CLÍNICA, para que la página se vea como suya. Si
    // falla, la página se dibuja con el tema por omisión: una marca que
    // no cargó no puede dejar al cliente sin la página.
    const tema = await conAlcanceTenant(tenantId, (db) => apariencia(db, tenantId)).catch(
      () => null
    );

    // ---------------------------------------------------------------
    // LA VISITA AL ENLACE DE UN BANNER (prompt 17, §5)
    // ---------------------------------------------------------------
    //
    // Cuando el enlace trae `?b=<banner>` es porque salió de una
    // promoción compartida desde la app, y esa visita se cuenta.
    //
    // SE REGISTRA ACÁ Y NO EN UNA RUTA NUEVA: el enlace que el cliente
    // compartió es este, y mandarlo primero a un contador que
    // redirija agregaría un salto que algunos clientes de correo
    // recortan. Lo que cambia es una fila más; la página es la misma.
    //
    // NO ROMPE LA PÁGINA SI FALLA: quien abre el enlace vino a ver la
    // promoción, no a que contemos. Por eso el `catch` que no hace
    // nada y el punto 3 del encabezado sigue siendo cierto para el
    // referido —esto no registra ningún referido, solo una visita—.
    const bannerId = typeof req.query.b === "string" ? req.query.b : null;
    if (bannerId && /^[0-9a-f-]{36}$/i.test(bannerId)) {
      const origen = origenDeLaVisita(req.get("referer"));
      const visitante = visitanteAnonimo(req.ip, req.get("user-agent"));
      await conAlcanceTenant(tenantId, async (db) => {
        // DE QUIÉN ES ESTE ENLACE. El código ya se resolvió arriba
        // para saber de qué clínica es; acá se usa para saber de
        // qué CLIENTE, que es lo que el reto del 17b necesita.
        const dueno = await db.query<{ propietario_id: string }>(
          `SELECT propietario_id FROM fid_codigos_referido WHERE upper(codigo) = upper($1)`,
          [codigo]
        );
        const compartidorId = dueno.rows[0]?.propietario_id ?? null;
        const eventoId = await registrarVisita(db, tenantId, {
          bannerId,
          origen,
          visitante,
          compartidorId,
        });

        // Y SE INTENTA VERIFICAR EL COMPARTIDO (17b, §3). Acá y no en
        // un trabajo nocturno: el cliente está mirando la app para ver
        // si su barra avanzó, y una barra que se mueve mañana no es un
        // reto.
        if (compartidorId) {
          await verificarPorVisita(db, tenantId, {
            compartidorId,
            bannerId,
            origen,
            visitante,
            eventoId,
            hoy: await hoyEnLaClinica(db, tenantId),
          });
        }
      }).catch(() => undefined);
    }

    res.json({ valido: true, datos, tema });
  } catch (err) {
    console.error("GET /referido/:código", err);
    res.status(500).json({ valido: false, mensaje: "No se pudo abrir el enlace." });
  }
});
