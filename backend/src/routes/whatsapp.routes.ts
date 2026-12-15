import { Response, Router } from "express";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso, soloPersonalDeLaClinica } from "../permisos";
import { requiereModulo } from "../tenantModulos";
import { fechaHoyEnZona } from "../fecha";
import {
  EnvioNoDisponible,
  MOTIVOS_OMISION,
  PLANTILLAS_POR_OMISION,
  ResultadoConversacion,
  VARIABLES_DISPONIBLES,
  abrirEnvio,
  bandejaDelDia,
  configuracionDeTodosLosTipos,
  devolverAPendiente,
  editarTexto,
  enlaceWhatsApp,
  guardarConfiguracionDeTipo,
  marcarEnviado,
  metricasDeEnvios,
  omitirEnvio,
  resolverTextoDePlantilla,
  registrarResultado,
} from "../crm/whatsappAsistido";

// ---------------------------------------------------------------------
// LA BANDEJA DE WHATSAPP — prompt 20 (punto 12 de la cola)
//
// ---------------------------------------------------------------------
// POR QUÉ ESTÁ EN EL MÓDULO DE CRM Y NO EN UNO PROPIO
// ---------------------------------------------------------------------
//
// Porque es contacto con el cliente, que es lo que el CRM es. Lo que
// despacha son los avisos del expediente y de la agenda, pero el acto
// —escribirle al cliente, anotar qué contestó— es del CRM, y ahí viven
// los consentimientos, el canal preferido y la línea de tiempo que esto
// usa.
//
// Dos permisos, como pide el prompt: despachar es de recepción,
// configurar es de dirección.
// ---------------------------------------------------------------------

export const whatsappRouter = Router();

whatsappRouter.use(authenticate, withTenantClient);
whatsappRouter.use(soloPersonalDeLaClinica());
whatsappRouter.use(requiereModulo("crm"));

function fallo(res: Response, err: unknown, donde: string) {
  if (err instanceof EnvioNoDisponible) {
    // 409 y no 400: no es que el pedido esté mal escrito, es que el
    // envío ya no está disponible —lo tomó otra persona, venció, se
    // bloqueó—. La pantalla recarga la bandeja con eso.
    return res.status(409).json({ error: err.message, motivo: err.motivo });
  }
  console.error(`[whatsapp] ${donde}:`, err);
  res.status(500).json({ error: err instanceof Error ? err.message : "Error inesperado." });
}

// --- La bandeja ------------------------------------------------------

whatsappRouter.get("/bandeja", exigirPermiso("whatsapp_asistido.enviar"), async (req, res) => {
  try {
    res.json({
      ...(await bandejaDelDia(req.db!, req.auth!.tenantId!, {
        incluirDespachados: req.query.todos === "1",
      })),
      motivos: MOTIVOS_OMISION,
    });
  } catch (err) {
    fallo(res, err, "GET /bandeja");
  }
});

/**
 * Toma el envío y devuelve el enlace de WhatsApp.
 *
 * POST y no GET aunque devuelva un enlace: **cambia el estado**. Es lo
 * que impide que dos personas de recepción manden el mismo mensaje, y
 * un GET que cambia algo es un GET que el navegador puede repetir solo.
 */
whatsappRouter.post(
  "/envios/:id/abrir",
  exigirPermiso("whatsapp_asistido.enviar"),
  async (req, res) => {
    try {
      res.json(
        await abrirEnvio(req.db!, req.auth!.tenantId!, {
          envioId: req.params.id,
          personaId: req.auth!.userId ?? null,
        })
      );
    } catch (err) {
      fallo(res, err, "POST /envios/:id/abrir");
    }
  }
);

whatsappRouter.post(
  "/envios/:id/enviado",
  exigirPermiso("whatsapp_asistido.enviar"),
  async (req, res) => {
    try {
      await marcarEnviado(req.db!, req.auth!.tenantId!, {
        envioId: req.params.id,
        personaId: req.auth!.userId ?? null,
      });
      res.json({ ok: true });
    } catch (err) {
      fallo(res, err, "POST /envios/:id/enviado");
    }
  }
);

whatsappRouter.post(
  "/envios/:id/no-se-envio",
  exigirPermiso("whatsapp_asistido.enviar"),
  async (req, res) => {
    try {
      await devolverAPendiente(req.db!, req.auth!.tenantId!, req.params.id);
      res.json({ ok: true });
    } catch (err) {
      fallo(res, err, "POST /envios/:id/no-se-envio");
    }
  }
);

whatsappRouter.post(
  "/envios/:id/omitir",
  exigirPermiso("whatsapp_asistido.enviar"),
  async (req, res) => {
    try {
      await omitirEnvio(req.db!, req.auth!.tenantId!, {
        envioId: req.params.id,
        motivo: String(req.body?.motivo ?? ""),
        nota: req.body?.nota ?? null,
        personaId: req.auth!.userId ?? null,
      });
      res.json({ ok: true });
    } catch (err) {
      fallo(res, err, "POST /envios/:id/omitir");
    }
  }
);

whatsappRouter.patch(
  "/envios/:id/texto",
  exigirPermiso("whatsapp_asistido.enviar"),
  async (req, res) => {
    try {
      await editarTexto(req.db!, req.auth!.tenantId!, {
        envioId: req.params.id,
        texto: String(req.body?.texto ?? ""),
      });
      res.json({ ok: true });
    } catch (err) {
      fallo(res, err, "PATCH /envios/:id/texto");
    }
  }
);

whatsappRouter.post(
  "/envios/:id/resultado",
  exigirPermiso("whatsapp_asistido.enviar"),
  async (req, res) => {
    try {
      await registrarResultado(req.db!, req.auth!.tenantId!, {
        envioId: req.params.id,
        resultado: String(req.body?.resultado ?? "") as ResultadoConversacion,
        personaId: req.auth!.userId ?? null,
      });
      res.json({ ok: true });
    } catch (err) {
      fallo(res, err, "POST /envios/:id/resultado");
    }
  }
);

// --- La configuración ------------------------------------------------

whatsappRouter.get(
  "/configuracion",
  exigirPermiso("whatsapp_asistido.configurar"),
  async (req, res) => {
    try {
      const clinica = await req.db!.query<{
        numero: string | null;
        codigo: string | null;
        pais: string | null;
        activo: boolean | null;
      }>(
        `SELECT c.whatsapp_numero AS numero, c.whatsapp_codigo_pais AS codigo,
                t.pais_codigo AS pais,
                coalesce(c.whatsapp_asistido_activo, false) AS activo
           FROM tenants t LEFT JOIN configuracion_notificaciones c ON c.tenant_id = t.id
          WHERE t.id = $1`,
        [req.auth!.tenantId!]
      );
      res.json({
        tipos: await configuracionDeTodosLosTipos(req.db!, req.auth!.tenantId!),
        clinica: clinica.rows[0] ?? { numero: null, codigo: null, pais: null, activo: false },
        variables: VARIABLES_DISPONIBLES,
        plantillasPorOmision: PLANTILLAS_POR_OMISION,
      });
    } catch (err) {
      fallo(res, err, "GET /configuracion");
    }
  }
);

whatsappRouter.put(
  "/configuracion/:tipo",
  exigirPermiso("whatsapp_asistido.configurar"),
  async (req, res) => {
    try {
      res.json(
        await guardarConfiguracionDeTipo(req.db!, req.auth!.tenantId!, {
          tipo: req.params.tipo,
          canal: req.body?.canal,
          prioridad: req.body?.prioridad === undefined ? undefined : Number(req.body.prioridad),
          topeDiario: req.body?.topeDiario === undefined ? undefined : Number(req.body.topeDiario),
          venceEnHoras:
            req.body?.venceEnHoras === undefined ? undefined : Number(req.body.venceEnHoras),
          categoria: req.body?.categoria,
          plantilla: req.body?.plantilla,
        })
      );
    } catch (err) {
      fallo(res, err, "PUT /configuracion/:tipo");
    }
  }
);

whatsappRouter.put(
  "/configuracion",
  exigirPermiso("whatsapp_asistido.configurar"),
  async (req, res) => {
    try {
      // ENCENDER EL CANAL EXIGE UN NÚMERO. Sin él, el enlace de
      // WhatsApp se arma igual pero recepción no sabe desde qué cuenta
      // está escribiendo, y el cliente recibe un mensaje de un número
      // desconocido. Se valida acá, antes de guardar.
      const numero = req.body?.numero?.trim() || null;
      const activo = req.body?.asistidoActivo === true;
      if (activo && !numero) {
        return res.status(400).json({
          error: "Para encender el canal hace falta el número de WhatsApp de la clínica.",
        });
      }
      await req.db!.query(
        `INSERT INTO configuracion_notificaciones
           (tenant_id, whatsapp_numero, whatsapp_codigo_pais, whatsapp_asistido_activo)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (tenant_id) DO UPDATE
           SET whatsapp_numero = $2, whatsapp_codigo_pais = $3,
               whatsapp_asistido_activo = $4`,
        [
          req.auth!.tenantId!,
          numero,
          req.body?.codigoPais?.trim() || null,
          activo,
        ]
      );
      res.json({ ok: true });
    } catch (err) {
      fallo(res, err, "PUT /configuracion");
    }
  }
);

/**
 * La vista previa de una plantilla, con datos de ejemplo.
 *
 * Con el conteo de caracteres, que es lo que el prompt pide y lo que
 * hace falta para escribir un mensaje de WhatsApp: uno de 600
 * caracteres no se lee.
 */
whatsappRouter.post(
  "/vista-previa",
  exigirPermiso("whatsapp_asistido.configurar"),
  async (req, res) => {
    try {
      const plantilla = String(req.body?.plantilla ?? "");
      const clinica = await req.db!.query<{ nombre: string }>(
        `SELECT nombre FROM tenants WHERE id = $1`,
        [req.auth!.tenantId!]
      );
      const resuelta = resolverTextoDePlantilla(plantilla, {
        cliente: "María",
        mascota: "Nube",
        especie: "felino",
        clinica: clinica.rows[0]?.nombre ?? "la clínica",
        fecha: "12 de diciembre",
        hora: "10:30",
        servicio: "triple felina",
      });
      // LA VISTA PREVIA MUESTRA EL VEREDICTO, no un texto con huecos: si
      // la plantilla no se puede resolver NI CON DATOS DE EJEMPLO, el
      // problema es de la plantilla y hay que verlo al escribirla, no al
      // enviarla.
      const texto = resuelta.ok ? resuelta.texto : "";
      res.json({
        texto,
        seEnviaria: resuelta.ok,
        motivo: resuelta.ok ? null : resuelta.motivo,
        variablesQueFaltan: resuelta.ok ? [] : resuelta.faltan,
        variablesDesconocidas: resuelta.ok ? [] : resuelta.desconocidas,
        caracteres: texto.length,
        // EL ENLACE TAMBIÉN, con un número de ejemplo: así se puede ver
        // en desarrollo cómo queda el texto en WhatsApp sin mandarle
        // nada a nadie.
        enlaceDeEjemplo: enlaceWhatsApp("50600000000", texto),
      });
    } catch (err) {
      fallo(res, err, "POST /vista-previa");
    }
  }
);

whatsappRouter.get("/metricas", exigirPermiso("whatsapp_asistido.enviar"), async (req, res) => {
  try {
    // «HOY» EN LA ZONA DE LA CLÍNICA, no en UTC (D-010). Con el
    // servidor en UTC, `new Date().toISOString()` adelanta el día a las
    // 18:00 de Costa Rica: las métricas de la tarde se irían al día
    // siguiente y la bandeja del día se vería vacía. Lo encontró el
    // verificador `dia-de-la-clinica` al unir la rama.
    const hoy = fechaHoyEnZona(req.auth!.zonaHoraria);
    res.json(
      await metricasDeEnvios(req.db!, req.auth!.tenantId!, {
        desde: String(req.query.desde ?? hoy),
        hasta: String(req.query.hasta ?? hoy),
      })
    );
  } catch (err) {
    fallo(res, err, "GET /metricas");
  }
});
