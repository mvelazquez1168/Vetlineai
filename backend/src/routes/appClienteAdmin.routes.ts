import { Router } from "express";
import { PoolClient } from "pg";
import { authenticate, withTenantClient } from "../middleware/auth";
import { conAlcanceTenant } from "../alcanceTenant";
import { SinCreditoParaIa } from "../expediente/labModelo";
import {
  panelDeLaClinica,
  publicar,
  retener,
  retirar,
  verPublicacion,
} from "../appCliente/publicaciones";
import {
  RespuestaIlegible,
  asegurarInforme,
  estaCompleto,
  guardarInforme,
  pedirBorradorAlModelo,
  verInforme,
  verInformePorId,
} from "../appCliente/informe";
import { prepararDocumento } from "../appCliente/documentos";
import { prepararResultado } from "../appCliente/resultados";
import {
  configuracion as configuracionDeSeguimiento,
  guardarConfiguracion as guardarConfiguracionDeSeguimiento,
} from "../appCliente/seguimiento";
import { exigirPermiso, soloPersonalDeLaClinica } from "../permisos";
import { requiereModulo } from "../tenantModulos";
import { guardarVersion, textoBase, versiones } from "../appCliente/terminos";
import { config } from "../config";

// ---------------------------------------------------------------------
// LO QUE LA CLÍNICA CONFIGURA DE SU APP — fase 1, punto 3.
//
// Por ahora, los términos y la política de privacidad, más la dirección
// de la app para poder compartirla. El prompt 17 agrega acá los banners,
// y por eso el camino es `/app-cliente/admin` y no `/terminos-app`: lo
// que viene después cuelga de la misma rama.
//
// EL PERMISO ES `clinica.configurar`, el mismo que la pantalla de datos
// de la clínica y el de apariencia: redactar los términos que sus
// clientes aceptan es configurar la clínica, no operar la caja.
// ---------------------------------------------------------------------

export const appClienteAdminRouter = Router();

appClienteAdminRouter.use(authenticate, withTenantClient);
appClienteAdminRouter.use(soloPersonalDeLaClinica());
appClienteAdminRouter.use(requiereModulo("app_cliente"));

/**
 * El estado de la app de ESTA clínica: su dirección, sus versiones de
 * términos y el texto base por si no tiene ninguna.
 *
 * La dirección va en la respuesta porque es lo primero que la clínica
 * necesita —para pegarla en su Instagram o imprimirla en el mostrador— y
 * no hay ningún otro lugar donde se pueda ver.
 */
appClienteAdminRouter.get("/", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    const t = await req.db!.query<{ nombre: string; slug: string | null; telefono: string | null }>(
      `SELECT nombre, slug, telefono FROM tenants WHERE id = $1`,
      [req.auth!.tenantId]
    );
    const clinica = t.rows[0];
    if (!clinica) return res.status(404).json({ error: "Esa clínica no existe." });

    res.json({
      direccion: clinica.slug ? `${config.frontendUrl}/c/${clinica.slug}` : null,
      slug: clinica.slug,
      versiones: await versiones(req.db!, req.auth!.tenantId!),
      // EL TEXTO BASE se calcula siempre y no se guarda de oficio: una
      // fila creada al encender el módulo sería una fila que hay que
      // migrar el día que el texto base cambie. La pantalla lo ofrece
      // como punto de partida y la clínica decide.
      textoBase: textoBase(clinica.nombre, clinica.telefono),
    });
  } catch (err) {
    console.error("GET /app-cliente/admin", err);
    res.status(500).json({ error: "No se pudo cargar la configuración de la app." });
  }
});

appClienteAdminRouter.post("/terminos", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    const r = await guardarVersion(req.db!, req.auth!.tenantId!, req.auth!.userId, {
      resumen: String(req.body?.resumen ?? ""),
      terminos: String(req.body?.terminos ?? ""),
      privacidad: String(req.body?.privacidad ?? ""),
      vigenteDesde: String(req.body?.vigenteDesde ?? ""),
      publicar: req.body?.publicar === true,
    });
    if (!r.ok) return res.status(400).json({ error: r.error });
    res.json(r);
  } catch (err) {
    console.error("POST /app-cliente/admin/terminos", err);
    res.status(500).json({ error: "No se pudieron guardar los términos." });
  }
});

// =====================================================================
// FASE 2 · EL PANEL «PARA LA APP DEL CLIENTE»
//
// Todo lo de acá está detrás de `requiereModulo("app_cliente")`, que el
// router ya monta: el punto 7 pide que esto solo aparezca si la clínica
// tiene la app encendida, y con el gate en el router no hay forma de
// que una ruta nueva se olvide.
//
// EL PERMISO ES `expediente.escribir` Y NO `clinica.configurar`: publicar
// el informe de una visita es un acto clínico de quien atendió, no
// configuración de la clínica. Lo de arriba —los términos, la
// dirección— sí es configuración, y por eso tienen permisos distintos.
// =====================================================================

/** El panel de una mascota: lo publicado, lo retenido y lo pendiente. */
appClienteAdminRouter.get(
  "/panel/:pacienteId",
  exigirPermiso("expediente.ver"),
  async (req, res) => {
    try {
      const piezas = await panelDeLaClinica(req.db!, req.auth!.tenantId!, req.params.pacienteId);
      // CADA PIEZA CON SU TÍTULO. Una lista de uuid con un estado al
      // lado no le sirve a nadie: lo que el médico necesita saber es
      // «el informe del 2 de diciembre» y «el hemograma».
      const conTitulo: Array<Record<string, unknown>> = [];
      for (const p of piezas) {
        let titulo: string = p.tipo;
        let fecha: string | null = p.publicadoEn;
        if (p.tipo === "informe") {
          const r = await req.db!.query<{ fecha: string | null }>(
            `SELECT COALESCE(a.cerrada_en, a.creado_en)::date::text AS fecha
               FROM app_cli_informes i JOIN atenciones a ON a.id = i.atencion_id
              WHERE i.id = $1`,
            [p.referenciaId]
          );
          fecha = r.rows[0]?.fecha ?? fecha;
          // EL TÍTULO NO LLEVA LA FECHA. La llevaba, y en ISO
          // —«Informe de la visita del 2026-12-02»—, que es la forma en
          // que nadie escribe una fecha. La fecha viaja aparte, en
          // `fecha`, y la pantalla la escribe como el resto del
          // sistema: «2 dic 2026».
          titulo = "Informe de la visita";
        } else if (p.tipo === "documento") {
          const r = await req.db!.query<{ nombre_archivo: string }>(
            `SELECT nombre_archivo FROM archivos WHERE id = $1`,
            [p.referenciaId]
          );
          titulo = r.rows[0]?.nombre_archivo ?? "Documento";
        } else {
          const r = await req.db!.query<{ tipo_estudio: string }>(
            `SELECT e.tipo_estudio FROM exp_lab_interpretaciones li
               JOIN exp_estudios_lab e ON e.id = li.estudio_id WHERE li.id = $1`,
            [p.referenciaId]
          );
          titulo = r.rows[0]?.tipo_estudio ?? "Resultado de laboratorio";
        }
        conTitulo.push({ ...p, titulo, fecha });
      }
      res.json({ piezas: conTitulo });
    } catch (err) {
      console.error("GET /app-cliente/admin/panel/:pacienteId", err);
      res.status(500).json({ error: "No se pudo cargar el panel de la app." });
    }
  }
);

/**
 * Publicar, retirar y retener.
 *
 * Un solo endpoint con una acción y no tres rutas: las tres hacen lo
 * mismo —cambiar el estado de una publicación— y separarlas habría
 * obligado a repetir la validación del tipo y la referencia tres veces.
 */
appClienteAdminRouter.post(
  "/publicaciones/:tipo/:referenciaId",
  exigirPermiso("expediente.escribir"),
  async (req, res) => {
    const tipo = req.params.tipo;
    if (tipo !== "informe" && tipo !== "documento" && tipo !== "resultado") {
      return res.status(400).json({ error: "Tipo de publicación desconocido." });
    }
    const accion = req.body?.accion;
    const motivo = typeof req.body?.motivo === "string" ? req.body.motivo : null;
    try {
      let r;
      if (accion === "publicar") {
        // UN INFORME VACÍO NO SE PUBLICA. Sería mandarle al cliente una
        // hoja en blanco firmada por la clínica.
        if (tipo === "informe") {
          const i = await verInformePorId(req.db!, req.params.referenciaId);
          if (!i || !estaCompleto(i)) {
            return res.status(409).json({
              error:
                "El informe está vacío. Escriba al menos qué encontraron y qué van a hacer antes de publicarlo.",
            });
          }
        }
        r = await publicar(
          req.db!,
          req.auth!.tenantId!,
          tipo,
          req.params.referenciaId,
          req.auth!.userId
        );
      } else if (accion === "retirar") {
        r = await retirar(
          req.db!,
          req.auth!.tenantId!,
          tipo,
          req.params.referenciaId,
          req.auth!.userId,
          motivo
        );
      } else if (accion === "retener") {
        r = await retener(
          req.db!,
          req.auth!.tenantId!,
          tipo,
          req.params.referenciaId,
          req.auth!.userId,
          motivo
        );
      } else {
        return res.status(400).json({ error: "La acción tiene que ser publicar, retirar o retener." });
      }
      if (!r.ok) return res.status(404).json({ error: r.error });
      res.json({ publicacion: r.publicacion });
    } catch (err) {
      console.error("POST /app-cliente/admin/publicaciones", err);
      res.status(500).json({ error: "No se pudo cambiar la publicación." });
    }
  }
);

// ---------------------------------------------------------------------
// EL INFORME DE LA VISITA
// ---------------------------------------------------------------------
appClienteAdminRouter.get(
  "/atenciones/:atencionId/informe",
  exigirPermiso("expediente.ver"),
  async (req, res) => {
    try {
      let informe = await verInforme(req.db!, req.auth!.tenantId!, req.params.atencionId);
      if (!informe) {
        // La fila la crea el cierre de la atención. Si la atención se
        // cerró antes de que existiera la fase 2 —o con el módulo
        // apagado— no está, y se crea al abrir el panel.
        await asegurarInforme(req.db!, req.auth!.tenantId!, req.params.atencionId);
        informe = await verInforme(req.db!, req.auth!.tenantId!, req.params.atencionId);
      }
      if (!informe) return res.status(404).json({ error: "Esa atención no existe." });
      res.json({
        informe,
        publicacion: await verPublicacion(req.db!, req.auth!.tenantId!, "informe", informe.id),
      });
    } catch (err) {
      console.error("GET /app-cliente/admin/atenciones/:id/informe", err);
      res.status(500).json({ error: "No se pudo cargar el informe." });
    }
  }
);

appClienteAdminRouter.put(
  "/atenciones/:atencionId/informe",
  exigirPermiso("expediente.escribir"),
  async (req, res) => {
    try {
      const nombre = await nombreDeLaPersona(req.db!, req.auth!.userId);
      const informe = await guardarInforme(
        req.db!,
        req.auth!.tenantId!,
        req.params.atencionId,
        {
          queEncontramos: String(req.body?.queEncontramos ?? ""),
          queHacemos: String(req.body?.queHacemos ?? ""),
          cuandoLlamar: String(req.body?.cuandoLlamar ?? ""),
          proximoControl: String(req.body?.proximoControl ?? ""),
        },
        { id: req.auth!.userId, nombre }
      );
      if (!informe) return res.status(404).json({ error: "Esa atención no tiene informe." });
      res.json({ informe });
    } catch (err) {
      console.error("PUT /app-cliente/admin/atenciones/:id/informe", err);
      res.status(500).json({ error: "No se pudo guardar el informe." });
    }
  }
);

/**
 * El borrador con IA.
 *
 * TRES PASOS, Y EL DEL MEDIO SIN TRANSACCIÓN: leer el contexto, cerrar
 * la transacción, llamar al modelo, y abrir una corta para guardar. Es
 * el patrón que `alcanceTenant.ts` existe para imponer, y acá importa
 * porque la llamada tarda entre diez y treinta segundos.
 *
 * SI NO HAY SALDO, SE DICE Y NO SE ROMPE. El punto 1 lo pide: «si la
 * clínica no tiene saldo, el médico puede escribirlo a mano». Un 402
 * con su frase es lo que permite que la pantalla ofrezca eso en vez de
 * un error rojo.
 */
appClienteAdminRouter.post(
  "/atenciones/:atencionId/informe/borrador",
  exigirPermiso("expediente.escribir"),
  async (req, res) => {
    const tenantId = req.auth!.tenantId!;
    const personaId = req.auth!.userId;
    const atencionId = req.params.atencionId;
    try {
      await asegurarInforme(req.db!, tenantId, atencionId);
      const nombre = await nombreDeLaPersona(req.db!, personaId);
      // La llamada al modelo va con la transacción de la solicitud ya
      // cerrada. `pedirBorradorAlModelo` necesita un cliente para la
      // compuerta de crédito y el registro de uso, así que abre el suyo.
      await req.cerrarTransaccion!();

      let texto;
      try {
        texto = await conAlcanceTenant(
          tenantId,
          (db) => pedirBorradorAlModelo(db, { tenantId, personaId, atencionId }),
          personaId
        );
      } catch (err) {
        if (err instanceof SinCreditoParaIa) {
          return res.status(402).json({
            error: err.message,
            code: "SIN_CREDITO",
            sugerencia: "Puede escribir el resumen a mano y publicarlo igual.",
          });
        }
        if (err instanceof RespuestaIlegible) {
          return res.status(502).json({ error: err.message });
        }
        throw err;
      }

      const informe = await conAlcanceTenant(
        tenantId,
        (db) => guardarInforme(db, tenantId, atencionId, texto, { id: personaId, nombre }, true),
        personaId
      );
      res.json({
        informe,
        // SE DICE QUE ES UN BORRADOR, y que hay que leerlo. La pantalla
        // lo muestra arriba del texto: un resumen generado que alguien
        // publique sin leer es el riesgo de toda esta función.
        aviso:
          "Esto es un borrador escrito por el modelo a partir de su atención. Léalo y corríjalo antes de publicarlo.",
      });
    } catch (err) {
      console.error("POST /app-cliente/admin/atenciones/:id/informe/borrador", err);
      res.status(500).json({ error: "No se pudo generar el borrador." });
    }
  }
);

// ---------------------------------------------------------------------
// COMPARTIR UN DOCUMENTO
// ---------------------------------------------------------------------
appClienteAdminRouter.post(
  "/documentos/:archivoId",
  exigirPermiso("expediente.escribir"),
  async (req, res) => {
    try {
      const r = await prepararDocumento(req.db!, req.auth!.tenantId!, req.params.archivoId);
      if (!r.ok) return res.status(409).json({ error: r.error });
      // COMPARTIR Y PUBLICAR EN UN SOLO CLIC es lo normal para un
      // documento: a diferencia del informe, acá no hay nada que
      // redactar. `publicar: false` deja la puerta abierta a prepararlo
      // y publicarlo después.
      if (req.body?.publicar !== false) {
        await publicar(
          req.db!,
          req.auth!.tenantId!,
          "documento",
          req.params.archivoId,
          req.auth!.userId
        );
      }
      res.json({
        publicacion: await verPublicacion(
          req.db!,
          req.auth!.tenantId!,
          "documento",
          req.params.archivoId
        ),
      });
    } catch (err) {
      console.error("POST /app-cliente/admin/documentos/:archivoId", err);
      res.status(500).json({ error: "No se pudo compartir el documento." });
    }
  }
);

// ---------------------------------------------------------------------
// EL RESULTADO DE LABORATORIO
//
// No genera nada: la explicación al cliente la escribe el médico en el
// panel del laboratorio (prompt 07e). Esto solo la lleva a la app.
// ---------------------------------------------------------------------
appClienteAdminRouter.post(
  "/resultados/:interpretacionId",
  exigirPermiso("expediente.escribir"),
  async (req, res) => {
    try {
      const r = await prepararResultado(
        req.db!,
        req.auth!.tenantId!,
        req.params.interpretacionId
      );
      if (!r.ok) return res.status(409).json({ error: r.error });
      if (req.body?.publicar !== false) {
        await publicar(
          req.db!,
          req.auth!.tenantId!,
          "resultado",
          req.params.interpretacionId,
          req.auth!.userId
        );
      }
      res.json({
        publicacion: await verPublicacion(
          req.db!,
          req.auth!.tenantId!,
          "resultado",
          req.params.interpretacionId
        ),
      });
    } catch (err) {
      console.error("POST /app-cliente/admin/resultados/:id", err);
      res.status(500).json({ error: "No se pudo publicar el resultado." });
    }
  }
);

// ---------------------------------------------------------------------
// LA CONFIGURACIÓN DEL SEGUIMIENTO
// ---------------------------------------------------------------------
appClienteAdminRouter.get(
  "/seguimiento",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      // LOS TIPOS QUE LA CLÍNICA USA DE VERDAD, no una lista inventada:
      // salen de sus propias atenciones y de su catálogo de plantillas.
      const tipos = await req.db!.query<{ tipo: string }>(
        `SELECT DISTINCT tipo_consulta AS tipo FROM atenciones
          WHERE tenant_id = $1 AND tipo_consulta IS NOT NULL
          ORDER BY 1`,
        [req.auth!.tenantId]
      );
      res.json({
        tipos: tipos.rows.map((t) => t.tipo),
        configuracion: await configuracionDeSeguimiento(req.db!, req.auth!.tenantId!),
      });
    } catch (err) {
      console.error("GET /app-cliente/admin/seguimiento", err);
      res.status(500).json({ error: "No se pudo cargar la configuración del seguimiento." });
    }
  }
);

appClienteAdminRouter.put(
  "/seguimiento",
  exigirPermiso("clinica.configurar"),
  async (req, res) => {
    try {
      const tipo = String(req.body?.tipoConsulta ?? "").trim();
      if (!tipo) return res.status(400).json({ error: "Falta el tipo de atención." });
      await guardarConfiguracionDeSeguimiento(
        req.db!,
        req.auth!.tenantId!,
        tipo,
        req.body?.activo === true,
        Number(req.body?.dias ?? 3)
      );
      res.json({ configuracion: await configuracionDeSeguimiento(req.db!, req.auth!.tenantId!) });
    } catch (err) {
      console.error("PUT /app-cliente/admin/seguimiento", err);
      res.status(500).json({ error: "No se pudo guardar la configuración." });
    }
  }
);

/** El nombre de quien firma el informe. No viaja en el token. */
async function nombreDeLaPersona(db: PoolClient, personaId: string): Promise<string | null> {
  const r = await db.query<{ nombre: string }>(`SELECT nombre FROM personas WHERE id = $1`, [
    personaId,
  ]);
  return r.rows[0]?.nombre ?? null;
}
