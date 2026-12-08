import { Router } from "express";
import { PoolClient } from "pg";
import crypto from "crypto";
import QRCode from "qrcode";
import { subidaEnMemoria } from "../almacenamiento/nombreSubido";
import {
  TIPOS_DE_FOTO,
  TOPE_FOTO_BYTES,
} from "../pacientes/fotoDePaciente";
import { almacenamientoPrivado } from "../almacenamiento";
import { contentTypePorClave } from "../almacenamiento/contentType";
import { autenticarCliente, soloCliente } from "../appCliente/autenticarCliente";
import {
  CAMPOS_DE_LA_MASCOTA,
  fichaDeMascota,
  inicio,
  mascotaEsDelCliente,
} from "../appCliente/datos";
import { carneEnPdf, emitirOReusarCarne, nombreDeArchivo } from "../appCliente/carne";
import { aceptar, estadoDeAceptacion } from "../appCliente/terminos";
import { clientePuedeVer, marcarVisto, publicadas } from "../appCliente/publicaciones";
import { verInformePorId } from "../appCliente/informe";
import {
  cambiarRecordatorio,
  dosisDeHoy,
  marcarDosis,
  moverHorario,
  recetasDelCliente,
} from "../appCliente/dosis";
import { claveSiPuedeVerlo, documentosDelCliente } from "../appCliente/documentos";
import {
  evolucionDeAnalito,
  marcarResultadoVisto,
  resultadosDelCliente,
} from "../appCliente/resultados";
import { pendientesDelCliente, responder } from "../appCliente/seguimiento";
// --- Fase 3 ---
import {
  anteriores,
  cambiarHora,
  cancelar,
  proximas,
  solicitudesDelCliente,
  sugeridas,
} from "../appCliente/citasDelCliente";
import { configuracion, horasOfrecidas, pedirCita, serviciosReservables } from "../appCliente/reservas";
import { aceptarPropuesta } from "../appCliente/solicitudes";
import {
  cambiarDatos,
  cambiarInterruptor,
  cerrarTodasLasSesiones,
  confirmarCorreo,
  datosDeLaCuenta,
  interruptores,
  pedirCodigoDeCorreo,
} from "../appCliente/cuenta";
import { Grupo } from "../crm/consentimientos";
// --- Prompt 17: banners ---
import {
  enlaceDelPdf,
  enlaceParaCompartir,
  leCorresponde,
  paraElCliente as bannersParaElCliente,
  verBanner,
  verificarEnlaceDelPdf,
  visitanteAnonimo,
} from "../appCliente/banners";
import { estadoDelBanner, retosVigentes } from "../appCliente/retos";
import { hoyEnLaClinica } from "../fecha";
import {
  completarRetoDeSeguir,
  participa as participaEnReto,
  premiosDe,
  progresoDe as progresoDeReto,
  verReto,
} from "../appCliente/retos";
import {
  cuentaDe as cuentaDeInstagram,
  enlaceDeVerificacion,
  igsidDe as igsidDeInstagram,
  sigueAhora as sigueAhoraEnInstagram,
} from "../appCliente/instagram";
import { registrar as registrarEvento } from "../appCliente/bannerEventos";
import { codigoDe as codigoDeReferido } from "../fidelizacion/referidos";
import { fechaHoyEnZona, zonaDeLaClinica } from "../fecha";
import { cerrarSesion } from "../appCliente/sesion";
import { marcaDeLaClinica } from "../pdf/marcaPdf";
// --- Fase 4 ---
import {
  comprasDe,
  comprobanteDeLaVisita,
  elComprobanteEsDe,
  paquetesDe,
} from "../appCliente/paquetesYPagos";
import { avisosDe, marcarLeido, sinLeer } from "../appCliente/avisos";
import {
  clavePublica as clavePublicaDePush,
  darDeBaja as darDeBajaElPush,
  registrarDispositivo,
} from "../appCliente/push";
import { invitacionDe } from "../appCliente/invitar";
import { paqueteOfrecido } from "../appCliente/paqueteOfrecido";
import {
  aceptarElAviso,
  aceptoElAviso,
  agendarDesdeAsistente,
  configuracion as configDelAsistente,
  conversacionAbierta,
  responder as responderElAsistente,
  verConversacion,
} from "../appCliente/asistente";
import { pdfDeComprobante } from "../facturacion/entrega";

// ---------------------------------------------------------------------
// LA API DE LA APP DEL CLIENTE, CON SESIÓN.
//
// Todo pasa por `autenticarCliente`, que además de resolver la sesión
// comprueba que el módulo `app_cliente` esté encendido y pone
// `app.tenant_id` **y** `app.propietario_id` en la transacción.
//
// NINGÚN HANDLER DE ACÁ LEE `req.auth`, y ninguno de los sesenta routers
// de la clínica lee `req.cliente`. Son dos mundos sin puente — ver el
// encabezado de `appCliente/autenticarCliente.ts`.
//
// `/mi` en el camino, y no el id del cliente: el cliente de la sesión es
// el único cliente que estas rutas pueden leer, así que ponerlo en la
// URL solo serviría para invitar a cambiarlo.
// ---------------------------------------------------------------------

export const appClienteDatosRouter = Router();

appClienteDatosRouter.use(autenticarCliente, soloCliente);

// EL TOPE Y LOS FORMATOS SON LOS DE `pacientes/fotoDePaciente.ts`, que
// es el mismo módulo que usa la ruta de la clínica. Estaban escritos acá
// y la clínica los habría copiado: un día la app aceptaría 5 MB y la web
// 8, y nadie se enteraría hasta que un cliente se queje.
const subirFoto = subidaEnMemoria({
  limits: { fileSize: TOPE_FOTO_BYTES },
});

function ipDe(req: { ip?: string; headers: Record<string, unknown> }): string | null {
  const reenviada = req.headers["x-forwarded-for"];
  if (typeof reenviada === "string" && reenviada.trim() !== "") {
    return reenviada.split(",")[0].trim().slice(0, 64);
  }
  return (req.ip ?? "").slice(0, 64) || null;
}

// ---------------------------------------------------------------------
// INICIO (pantalla 3)
// ---------------------------------------------------------------------
appClienteDatosRouter.get("/inicio", async (req, res) => {
  try {
    const datos = await inicio(req.db!, req.cliente!.tenantId, req.cliente!.propietarioId);
    res.json(datos);
  } catch (err) {
    console.error("[app-cliente] GET /mi/inicio", err);
    res.status(500).json({ error: "No se pudo cargar su información." });
  }
});

// ---------------------------------------------------------------------
// TÉRMINOS (pantalla 2)
// ---------------------------------------------------------------------
appClienteDatosRouter.get("/terminos", async (req, res) => {
  try {
    res.json(
      await estadoDeAceptacion(req.db!, req.cliente!.tenantId, req.cliente!.propietarioId)
    );
  } catch (err) {
    console.error("[app-cliente] GET /mi/terminos", err);
    res.status(500).json({ error: "No se pudieron cargar los términos." });
  }
});

appClienteDatosRouter.post("/terminos/aceptar", async (req, res) => {
  try {
    const terminosId = typeof req.body?.terminosId === "string" ? req.body.terminosId : "";
    if (!terminosId) return res.status(400).json({ error: "Falta indicar qué versión acepta." });
    const ok = await aceptar(
      req.db!,
      req.cliente!.tenantId,
      req.cliente!.propietarioId,
      terminosId,
      ipDe(req)
    );
    if (!ok) {
      return res.status(409).json({
        error: "Esa versión ya no es la vigente. Vuelva a cargar la pantalla.",
      });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error("[app-cliente] POST /mi/terminos/aceptar", err);
    res.status(500).json({ error: "No se pudo registrar su aceptación." });
  }
});

// ---------------------------------------------------------------------
// LA FICHA DE LA MASCOTA (pantalla 4)
// ---------------------------------------------------------------------
appClienteDatosRouter.get("/mascotas/:id", async (req, res) => {
  try {
    const ficha = await fichaDeMascota(
      req.db!,
      req.cliente!.tenantId,
      req.cliente!.propietarioId,
      req.params.id
    );
    // 404 TAMBIÉN CUANDO ES DE OTRO CLIENTE, con el mismo cuerpo: ver la
    // nota de `fichaDeMascota`. Cambiar el id en la URL no devuelve
    // nada ni dice nada.
    if (!ficha) return res.status(404).json({ error: "No encontramos esa mascota." });
    res.json({ mascota: ficha });
  } catch (err) {
    console.error("[app-cliente] GET /mi/mascotas/:id", err);
    res.status(500).json({ error: "No se pudo cargar la mascota." });
  }
});

/**
 * El contrato de campos permitidos, servido para que el verificador lo
 * compruebe contra la respuesta real en vez de contra una lista escrita
 * a mano dos veces.
 *
 * NO es información sensible: son nombres de campos, los mismos que
 * cualquiera ve en la respuesta de su propia ficha. Y que viva en la API
 * es lo que permite que el verificador falle cuando alguien agregue un
 * campo sin agregarlo a la lista.
 */
appClienteDatosRouter.get("/campos-permitidos", (_req, res) => {
  res.json({ mascota: CAMPOS_DE_LA_MASCOTA });
});

// ---------------------------------------------------------------------
// LA FOTO
//
// Va al ámbito PRIVADO del almacenamiento y se sirve por este endpoint,
// nunca por URL directa: es la foto de la mascota de una persona, no un
// logo. El ámbito público existe para lo que un cliente de correo tiene
// que poder cargar sin sesión.
// ---------------------------------------------------------------------
appClienteDatosRouter.get("/mascotas/:id/foto", async (req, res) => {
  try {
    const r = await req.db!.query<{ foto_clave: string | null }>(
      `SELECT foto_clave FROM pacientes WHERE id = $1 AND propietario_id = $2`,
      [req.params.id, req.cliente!.propietarioId]
    );
    const clave = r.rows[0]?.foto_clave;
    if (!clave) return res.status(404).end();
    const datos = await almacenamientoPrivado.leer(clave);
    res.setHeader("Content-Type", contentTypePorClave(clave));
    // PRIVADA, y el encabezado lo dice: sin esto, un proxy compartido
    // podría guardar la foto de una mascota y servirla a otro.
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.send(datos);
  } catch (err) {
    console.error("[app-cliente] GET /mi/mascotas/:id/foto", err);
    res.status(404).end();
  }
});

appClienteDatosRouter.put("/mascotas/:id/foto", subirFoto.single("foto"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No llegó ninguna foto." });
    }
    const extension = TIPOS_DE_FOTO[req.file.mimetype];
    if (!extension) {
      return res.status(400).json({
        error: "La foto tiene que ser una imagen JPG, PNG o WEBP.",
      });
    }
    // EL TOPE, OTRA VEZ ACÁ. `multer` ya corta en 5 MB, y se vuelve a
    // comprobar porque el límite del cliente no es un límite: la app
    // recorta y reduce la imagen antes de subirla, y si ese código
    // cambia o alguien llama al endpoint a mano, el que tiene que
    // sostener la regla es el servidor.
    if (req.file.size > TOPE_FOTO_BYTES) {
      return res.status(400).json({
        error: `La foto pesa más de ${TOPE_FOTO_BYTES / (1024 * 1024)} MB.`,
      });
    }

    if (!(await mascotaEsDelCliente(req.db!, req.cliente!.propietarioId, req.params.id))) {
      return res.status(404).json({ error: "No encontramos esa mascota." });
    }

    const anterior = await req.db!.query<{ foto_clave: string | null }>(
      `SELECT foto_clave FROM pacientes WHERE id = $1`,
      [req.params.id]
    );

    const clave =
      `pacientes/${req.cliente!.tenantId}/${req.params.id}/` +
      `${crypto.randomUUID()}.${extension}`;
    await almacenamientoPrivado.guardar(clave, req.file.buffer, req.file.mimetype);

    await req.db!.query(
      `UPDATE pacientes SET foto_clave = $2, foto_actualizada_en = now() WHERE id = $1`,
      [req.params.id, clave]
    );

    // LA ANTERIOR SE BORRA. `documentos_conocimiento.archivo_ref` ya
    // enseñó que lo que queda colgado sin que nada se rompa es lo que se
    // acumula para siempre: 150 de 153 filas con una referencia sin
    // archivo detrás. Acá es al revés —archivo sin referencia— y el
    // resultado es el mismo: basura que nadie va a limpiar después.
    //
    // Best-effort: si el borrado falla, la foto nueva ya está guardada y
    // el cliente no tiene por qué enterarse de nuestro problema de
    // limpieza.
    const vieja = anterior.rows[0]?.foto_clave;
    if (vieja && vieja !== clave) {
      almacenamientoPrivado
        .eliminar(vieja)
        .catch((err) => console.error("[app-cliente] no se pudo borrar la foto anterior", err));
    }

    res.json({ ok: true });
  } catch (err) {
    // El error de tamaño de multer llega como una excepción con código.
    if ((err as { code?: string }).code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({
        error: `La foto pesa más de ${TOPE_FOTO_BYTES / (1024 * 1024)} MB. Pruebe con otra.`,
      });
    }
    console.error("[app-cliente] PUT /mi/mascotas/:id/foto", err);
    res.status(500).json({ error: "No se pudo guardar la foto." });
  }
});

// ---------------------------------------------------------------------
// EL CARNÉ (pantalla 5)
// ---------------------------------------------------------------------
appClienteDatosRouter.get("/mascotas/:id/carne", async (req, res) => {
  try {
    if (!(await mascotaEsDelCliente(req.db!, req.cliente!.propietarioId, req.params.id))) {
      return res.status(404).json({ error: "No encontramos esa mascota." });
    }
    const carne = await emitirOReusarCarne(req.db!, req.cliente!.tenantId, req.params.id);
    if (!carne) return res.status(404).json({ error: "No encontramos esa mascota." });
    res.json({
      emitidoEn: carne.contenido.emitidoEn,
      clinica: carne.contenido.clinica,
      paciente: carne.contenido.paciente,
      responsable: carne.contenido.responsable,
      dosis: carne.contenido.dosis,
      urlVerificacion: carne.urlVerificacion,
    });
  } catch (err) {
    console.error("[app-cliente] GET /mi/mascotas/:id/carne", err);
    res.status(500).json({ error: "No se pudo armar el carné." });
  }
});

// EL QR COMO IMAGEN, para la pantalla.
//
// Lo dibuja el servidor con `qrcode`, que ya está instalado y es el
// mismo que usan el PDF del carné y el del comprobante electrónico.
// Agregar una biblioteca de QR al frontend habría dejado dos
// generadores del mismo código de barras en el proyecto, y el día que
// uno cambie de versión el de la pantalla y el del papel van a ser
// distintos.
appClienteDatosRouter.get("/mascotas/:id/carne.png", async (req, res) => {
  try {
    if (!(await mascotaEsDelCliente(req.db!, req.cliente!.propietarioId, req.params.id))) {
      return res.status(404).end();
    }
    const carne = await emitirOReusarCarne(req.db!, req.cliente!.tenantId, req.params.id);
    if (!carne) return res.status(404).end();
    const png = await QRCode.toBuffer(carne.urlVerificacion, { margin: 0, width: 420 });
    res.setHeader("Content-Type", "image/png");
    // `private`: lleva un enlace que identifica a esta mascota. Una
    // caché compartida no debe guardarlo.
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.send(png);
  } catch (err) {
    console.error("[app-cliente] GET /mi/mascotas/:id/carne.png", err);
    res.status(500).end();
  }
});

appClienteDatosRouter.get("/mascotas/:id/carne.pdf", async (req, res) => {
  try {
    if (!(await mascotaEsDelCliente(req.db!, req.cliente!.propietarioId, req.params.id))) {
      return res.status(404).json({ error: "No encontramos esa mascota." });
    }
    const carne = await emitirOReusarCarne(req.db!, req.cliente!.tenantId, req.params.id);
    if (!carne) return res.status(404).json({ error: "No encontramos esa mascota." });
    const marca = await marcaDeLaClinica(req.db!, req.cliente!.tenantId);
    const pdf = await carneEnPdf(carne.contenido, marca, carne.urlVerificacion);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${nombreDeArchivo(carne.contenido)}"`
    );
    res.send(pdf);
  } catch (err) {
    console.error("[app-cliente] GET /mi/mascotas/:id/carne.pdf", err);
    res.status(500).json({ error: "No se pudo generar el PDF." });
  }
});

// ---------------------------------------------------------------------
// CERRAR SESIÓN
// ---------------------------------------------------------------------
appClienteDatosRouter.post("/salir", async (req, res) => {
  try {
    await cerrarSesion(req.db!, req.cliente!.sesionId);
    res.json({ ok: true });
  } catch (err) {
    console.error("[app-cliente] POST /mi/salir", err);
    res.status(500).json({ error: "No se pudo cerrar la sesión." });
  }
});

// =====================================================================
// FASE 2 · DESPUÉS DE LA VISITA
//
// TODO LO DE ACÁ PASA POR `app_cli_publicaciones`. Ninguna de estas
// rutas consulta `atenciones`, `archivos` ni `exp_lab_interpretaciones`
// sin ese filtro: es la única forma de que «el cliente solo ve lo que el
// médico decidió publicar» sea una propiedad del código y no una
// promesa.
// =====================================================================

/** El día de HOY en el reloj de la clínica, no en el del servidor. */
async function hoyDeLaClinica(db: PoolClient, tenantId: string): Promise<string> {
  return fechaHoyEnZona(await zonaDeLaClinica(db, tenantId));
}

// ---------------------------------------------------------------------
// LAS VISITAS DE UNA MASCOTA (pantalla 6)
// ---------------------------------------------------------------------
appClienteDatosRouter.get("/mascotas/:id/visitas", async (req, res) => {
  try {
    if (!(await mascotaEsDelCliente(req.db!, req.cliente!.propietarioId, req.params.id))) {
      return res.status(404).json({ error: "No encontramos esa mascota." });
    }
    const pubs = await publicadas(req.db!, req.cliente!.propietarioId, {
      tipo: "informe",
      pacienteId: req.params.id,
    });
    const visitas = [];
    for (const p of pubs) {
      const informe = await verInformePorId(req.db!, p.referenciaId);
      if (!informe) continue;
      const a = await req.db!.query<{ fecha: string | null; medico: string | null }>(
        `SELECT COALESCE(at.cerrada_en, at.creado_en)::date::text AS fecha,
                per.nombre AS medico
           FROM atenciones at LEFT JOIN personas per ON per.id = at.medico_id
          WHERE at.id = $1`,
        [informe.atencionId]
      );
      visitas.push({
        informeId: informe.id,
        fecha: a.rows[0]?.fecha ?? p.publicadoEn,
        medico: informe.revisadoNombre ?? a.rows[0]?.medico ?? null,
        queEncontramos: informe.queEncontramos,
        nuevo: p.vistoEn === null,
      });
    }
    res.json({ visitas });
  } catch (err) {
    console.error("[app-cliente] GET /mi/mascotas/:id/visitas", err);
    res.status(500).json({ error: "No se pudieron cargar las visitas." });
  }
});

/**
 * El informe de una visita (pantalla 6).
 *
 * Abrirlo marca «visto», que es lo que apaga el «Nuevo» de Inicio. Se
 * marca acá y no en la lista: ver el título en una lista no es haberlo
 * leído.
 */
appClienteDatosRouter.get("/informes/:id", async (req, res) => {
  try {
    const puede = await clientePuedeVer(
      req.db!,
      req.cliente!.propietarioId,
      "informe",
      req.params.id
    );
    if (!puede) return res.status(404).json({ error: "No encontramos ese informe." });
    const informe = await verInformePorId(req.db!, req.params.id);
    if (!informe) return res.status(404).json({ error: "No encontramos ese informe." });

    const a = await req.db!.query<{
      fecha: string | null;
      medico: string | null;
      paciente: string;
      control_fecha: string | null;
    }>(
      `SELECT COALESCE(at.cerrada_en, at.creado_en)::date::text AS fecha,
              per.nombre AS medico, pa.nombre AS paciente, at.control_fecha::text
         FROM atenciones at
         JOIN pacientes pa ON pa.id = at.paciente_id
         LEFT JOIN personas per ON per.id = at.medico_id
        WHERE at.id = $1`,
      [informe.atencionId]
    );
    await marcarVisto(req.db!, req.cliente!.propietarioId, "informe", req.params.id);

    const hoy = await hoyDeLaClinica(req.db!, req.cliente!.tenantId);
    // La cita de verdad: del paciente, de hoy en adelante y viva.
    // `fecha_proxima` no existe en `citas`: lo que hay es la fecha de
    // la cita, y se toma la más cercana.
    const cita = await req.db!.query<{ fecha: string }>(
      `SELECT c.fecha::text
         FROM citas c
        WHERE c.paciente_id = $1
          AND c.fecha >= $2::date
          AND c.estado NOT IN ('cancelada', 'no_show')
        ORDER BY c.fecha
        LIMIT 1`,
      [informe.pacienteId, hoy]
    );
    const citaDelControl = cita.rows[0]?.fecha ?? null;

    res.json({
      informe: {
        id: informe.id,
        pacienteId: informe.pacienteId,
        paciente: a.rows[0]?.paciente ?? "",
        fecha: a.rows[0]?.fecha ?? puede.publicadoEn,
        queEncontramos: informe.queEncontramos,
        queHacemos: informe.queHacemos,
        cuandoLlamar: informe.cuandoLlamar,
        proximoControl: informe.proximoControl,
        // LA CITA DEL CONTROL, SI LA HAY DE VERDAD. El punto 1 lo
        // pide así: «si hay una cita agendada, se muestra».
        //
        // DEFECTO QUE ESTO CIERRA, encontrado mirando la pantalla: acá
        // iba `atenciones.control_fecha`, que es la fecha que el médico
        // RECOMENDÓ al cerrar la consulta, no una cita. La app le decía
        // al cliente «ya está agendado» sobre un día en que nadie lo
        // esperaba. Ahora sale de la agenda: si no hay cita, el bloque
        // muestra el texto del control y nada más.
        controlFecha: citaDelControl,
        // QUIÉN LO REVISÓ. El punto 1 lo pide por su nombre, y es lo
        // que hace que el informe sea de la clínica y no del modelo.
        revisadoPor: informe.revisadoNombre ?? a.rows[0]?.medico ?? null,
        // LA FACTURA DE LA VISITA (fase 4, punto 1). `null` cuando la
        // clínica todavía no emite comprobantes, cuando la visita no
        // se cobró o cuando se cobró en más de una cuenta: en los tres
        // casos el botón no se dibuja.
        comprobanteId: informe.atencionId
          ? await comprobanteDeLaVisita(
              req.db!,
              req.cliente!.tenantId,
              req.cliente!.propietarioId,
              informe.atencionId
            )
          : null,
      },
      // LA RECETA DE ESA VISITA, que se publica con ella (punto 3).
      recetas: (
        await recetasDelCliente(req.db!, req.cliente!.propietarioId, informe.pacienteId, hoy)
      ).filter((r) => r.atencionId === informe.atencionId),
    });
  } catch (err) {
    console.error("[app-cliente] GET /mi/informes/:id", err);
    res.status(500).json({ error: "No se pudo cargar el informe." });
  }
});

// ---------------------------------------------------------------------
// DOCUMENTOS (pantalla 7)
// ---------------------------------------------------------------------
appClienteDatosRouter.get("/mascotas/:id/documentos", async (req, res) => {
  try {
    if (!(await mascotaEsDelCliente(req.db!, req.cliente!.propietarioId, req.params.id))) {
      return res.status(404).json({ error: "No encontramos esa mascota." });
    }
    res.json({
      documentos: await documentosDelCliente(req.db!, req.cliente!.propietarioId, req.params.id),
    });
  } catch (err) {
    console.error("[app-cliente] GET /mi/mascotas/:id/documentos", err);
    res.status(500).json({ error: "No se pudieron cargar los documentos." });
  }
});

appClienteDatosRouter.get("/documentos/:id/archivo", async (req, res) => {
  try {
    const d = await claveSiPuedeVerlo(req.db!, req.cliente!.propietarioId, req.params.id);
    if (!d) return res.status(404).json({ error: "No encontramos ese documento." });
    const datos = await almacenamientoPrivado.leer(d.clave);
    const tipo = contentTypePorClave(d.clave);
    res.setHeader("Content-Type", tipo);
    res.setHeader("Cache-Control", "private, max-age=3600");
    // `inline` para lo que el teléfono sabe abrir —un PDF, una imagen—
    // y `attachment` para lo demás. Abrir un .docx en una pestaña
    // muestra basura; descargarlo lo abre la app que corresponda.
    const puedeVerse = /^(application\/pdf|image\/|text\/)/.test(tipo);
    const limpio = d.nombre.replace(/[\\/:*?"<>|]/g, "").trim() || "documento";
    res.setHeader(
      "Content-Disposition",
      `${puedeVerse ? "inline" : "attachment"}; filename="${limpio}"`
    );
    res.send(datos);
  } catch (err) {
    console.error("[app-cliente] GET /mi/documentos/:id/archivo", err);
    res.status(404).json({ error: "El documento ya no está disponible." });
  }
});

// ---------------------------------------------------------------------
// RESULTADOS DE LABORATORIO (pantallas 10 y 11)
// ---------------------------------------------------------------------
appClienteDatosRouter.get("/mascotas/:id/resultados", async (req, res) => {
  try {
    if (!(await mascotaEsDelCliente(req.db!, req.cliente!.propietarioId, req.params.id))) {
      return res.status(404).json({ error: "No encontramos esa mascota." });
    }
    res.json({
      resultados: await resultadosDelCliente(req.db!, req.cliente!.propietarioId, req.params.id),
    });
  } catch (err) {
    console.error("[app-cliente] GET /mi/mascotas/:id/resultados", err);
    res.status(500).json({ error: "No se pudieron cargar los resultados." });
  }
});

appClienteDatosRouter.post("/resultados/:id/visto", async (req, res) => {
  try {
    await marcarResultadoVisto(req.db!, req.cliente!.propietarioId, req.params.id);
    res.json({ ok: true });
  } catch (err) {
    console.error("[app-cliente] POST /mi/resultados/:id/visto", err);
    res.status(500).json({ error: "No se pudo registrar la lectura." });
  }
});

appClienteDatosRouter.get("/mascotas/:id/evolucion", async (req, res) => {
  try {
    const analito = typeof req.query.analito === "string" ? req.query.analito : "";
    if (!analito) return res.status(400).json({ error: "Falta indicar qué valor." });
    const e = await evolucionDeAnalito(
      req.db!,
      req.cliente!.propietarioId,
      req.params.id,
      analito
    );
    // 404 CUANDO HAY MENOS DE DOS PUNTOS, y no una lista vacía: la
    // pantalla de evolución no existe con un solo análisis, y devolverle
    // un gráfico de un punto sería dibujar una tendencia que nadie
    // midió.
    if (!e) {
      return res.status(404).json({
        error: "Todavía no hay suficientes análisis de este valor para ver su evolución.",
      });
    }
    res.json({ evolucion: e });
  } catch (err) {
    console.error("[app-cliente] GET /mi/mascotas/:id/evolucion", err);
    res.status(500).json({ error: "No se pudo cargar la evolución." });
  }
});

// ---------------------------------------------------------------------
// RECETA Y DOSIS (pantalla 8)
// ---------------------------------------------------------------------
appClienteDatosRouter.get("/mascotas/:id/recetas", async (req, res) => {
  try {
    if (!(await mascotaEsDelCliente(req.db!, req.cliente!.propietarioId, req.params.id))) {
      return res.status(404).json({ error: "No encontramos esa mascota." });
    }
    const hoy = await hoyDeLaClinica(req.db!, req.cliente!.tenantId);
    res.json({
      recetas: await recetasDelCliente(req.db!, req.cliente!.propietarioId, req.params.id, hoy),
    });
  } catch (err) {
    console.error("[app-cliente] GET /mi/mascotas/:id/recetas", err);
    res.status(500).json({ error: "No se pudieron cargar las recetas." });
  }
});

appClienteDatosRouter.get("/dosis-de-hoy", async (req, res) => {
  try {
    const hoy = await hoyDeLaClinica(req.db!, req.cliente!.tenantId);
    res.json({ dia: hoy, dosis: await dosisDeHoy(req.db!, req.cliente!.propietarioId, hoy) });
  } catch (err) {
    console.error("[app-cliente] GET /mi/dosis-de-hoy", err);
    res.status(500).json({ error: "No se pudieron cargar las dosis de hoy." });
  }
});

appClienteDatosRouter.post("/dosis/:horarioId/marcar", async (req, res) => {
  try {
    const hoy = await hoyDeLaClinica(req.db!, req.cliente!.tenantId);
    const dia = typeof req.body?.dia === "string" ? req.body.dia : hoy;
    // EL DÍA SOLO PUEDE SER HOY O ANTES. Marcar una dosis de la semana
    // que viene no significa nada; acordarse al día siguiente, sí.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || dia > hoy) {
      return res.status(400).json({ error: "Solo se pueden marcar las dosis de hoy o de antes." });
    }
    const ok = await marcarDosis(
      req.db!,
      req.cliente!.tenantId,
      req.cliente!.propietarioId,
      req.params.horarioId,
      dia,
      req.body?.dada !== false
    );
    if (!ok) return res.status(404).json({ error: "No encontramos esa dosis." });
    res.json({ ok: true });
  } catch (err) {
    console.error("[app-cliente] POST /mi/dosis/:horarioId/marcar", err);
    res.status(500).json({ error: "No se pudo registrar la dosis." });
  }
});

appClienteDatosRouter.put("/dosis/:horarioId/hora", async (req, res) => {
  try {
    const hora = typeof req.body?.hora === "string" ? req.body.hora : "";
    const ok = await moverHorario(req.db!, req.cliente!.propietarioId, req.params.horarioId, hora);
    if (!ok) {
      return res.status(400).json({ error: "Esa hora no es válida o esa dosis no es suya." });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error("[app-cliente] PUT /mi/dosis/:horarioId/hora", err);
    res.status(500).json({ error: "No se pudo cambiar la hora." });
  }
});

appClienteDatosRouter.put("/recetas/:id/recordatorio", async (req, res) => {
  try {
    const ok = await cambiarRecordatorio(
      req.db!,
      req.cliente!.propietarioId,
      req.params.id,
      req.body?.activo === true
    );
    if (!ok) return res.status(404).json({ error: "No encontramos esa receta." });
    res.json({ ok: true });
  } catch (err) {
    console.error("[app-cliente] PUT /mi/recetas/:id/recordatorio", err);
    res.status(500).json({ error: "No se pudo cambiar el recordatorio." });
  }
});

// ---------------------------------------------------------------------
// SEGUIMIENTO (pantalla 9)
// ---------------------------------------------------------------------
appClienteDatosRouter.get("/seguimientos", async (req, res) => {
  try {
    res.json({ seguimientos: await pendientesDelCliente(req.db!, req.cliente!.propietarioId) });
  } catch (err) {
    console.error("[app-cliente] GET /mi/seguimientos", err);
    res.status(500).json({ error: "No se pudo cargar el seguimiento." });
  }
});

appClienteDatosRouter.post("/seguimientos/:id/responder", async (req, res) => {
  try {
    const respuesta = req.body?.respuesta;
    if (respuesta !== "mejor" && respuesta !== "igual" && respuesta !== "peor") {
      return res.status(400).json({ error: "Elija mejor, igual o peor." });
    }
    const r = await responder(
      req.db!,
      req.cliente!.tenantId,
      req.cliente!.propietarioId,
      req.params.id,
      respuesta,
      typeof req.body?.nota === "string" ? req.body.nota : null
    );
    if (!r.ok) return res.status(409).json({ error: r.error });
    res.json({
      ok: true,
      esUrgente: r.esUrgente,
      telefonoClinica: r.telefonoClinica,
      // EL AVISO DE EMERGENCIAS VIAJA CON LA RESPUESTA. Es el que el
      // punto 4 pide mostrar justo acá, y va al lado del teléfono
      // porque es el momento en que el cliente tiene que decidir si
      // llama ahora.
      aviso: r.esUrgente
        ? "Avisamos a la clínica. Si es urgente, llame ahora: esta app no atiende emergencias."
        : null,
    });
  } catch (err) {
    console.error("[app-cliente] POST /mi/seguimientos/:id/responder", err);
    res.status(500).json({ error: "No se pudo registrar su respuesta." });
  }
});

// =====================================================================
// FASE 3 · CITAS Y CUENTA (pantallas 12, 13 y 14)
// =====================================================================

/** Pantalla 12, entera en una llamada: es la que más se abre. */
appClienteDatosRouter.get("/citas", async (req, res) => {
  try {
    const [prox, sug, sol, ant] = [
      await proximas(req.db!, req.cliente!.tenantId, req.cliente!.propietarioId),
      await sugeridas(req.db!, req.cliente!.propietarioId),
      await solicitudesDelCliente(req.db!, req.cliente!.propietarioId),
      await anteriores(req.db!, req.cliente!.propietarioId),
    ];
    const cfg = await configuracion(req.db!, req.cliente!.tenantId);
    res.json({
      proximas: prox,
      sugeridas: sug,
      solicitudes: sol,
      anteriores: ant,
      // Lo que la app necesita para decidir qué botones dibujar.
      reservas: { activo: cfg.activo, modo: cfg.modo },
      clinica: await datosParaLlegar(req.db!, req.cliente!.tenantId),
    });
  } catch (err) {
    console.error("[app-cliente] GET /mi/citas", err);
    res.status(500).json({ error: "No se pudieron cargar sus citas." });
  }
});

/** «Cómo llegar»: lo que hace falta para abrir el mapa. */
async function datosParaLlegar(
  db: PoolClient,
  tenantId: string
): Promise<{ nombre: string; direccion: string | null; telefono: string | null }> {
  const r = await db.query<{ nombre: string; direccion: string | null; telefono: string | null }>(
    `SELECT nombre, direccion, telefono FROM tenants WHERE id = $1`,
    [tenantId]
  );
  return r.rows[0] ?? { nombre: "", direccion: null, telefono: null };
}

appClienteDatosRouter.post("/citas/:id/cancelar", async (req, res) => {
  try {
    const r = await cancelar(
      req.db!,
      req.cliente!.tenantId,
      req.cliente!.propietarioId,
      req.params.id,
      typeof req.body?.motivo === "string" ? req.body.motivo : null
    );
    if (!r.ok) return res.status(409).json({ error: r.error });
    res.json({ ok: true });
  } catch (err) {
    console.error("[app-cliente] POST /mi/citas/:id/cancelar", err);
    res.status(500).json({ error: "No se pudo cancelar la cita." });
  }
});

appClienteDatosRouter.post("/citas/:id/mover", async (req, res) => {
  try {
    const fecha = typeof req.body?.fecha === "string" ? req.body.fecha : "";
    const hora = typeof req.body?.hora === "string" ? req.body.hora : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !/^\d{2}:\d{2}$/.test(hora)) {
      return res.status(400).json({ error: "Falta el día o la hora." });
    }
    const r = await cambiarHora(
      req.db!,
      req.cliente!.tenantId,
      req.cliente!.propietarioId,
      req.params.id,
      fecha,
      hora
    );
    if (!r.ok) return res.status(409).json({ error: r.error });
    res.json({ ok: true });
  } catch (err) {
    console.error("[app-cliente] POST /mi/citas/:id/mover", err);
    res.status(500).json({ error: "No se pudo cambiar la hora." });
  }
});

/** Pantalla 13: qué se puede pedir. */
appClienteDatosRouter.get("/reservas/servicios", async (req, res) => {
  try {
    const cfg = await configuracion(req.db!, req.cliente!.tenantId);
    if (!cfg.activo) return res.json({ activo: false, servicios: [] });
    res.json({
      activo: true,
      modo: cfg.modo,
      diasAFuturo: cfg.diasAFuturo,
      servicios: await serviciosReservables(req.db!, req.cliente!.tenantId),
    });
  } catch (err) {
    console.error("[app-cliente] GET /mi/reservas/servicios", err);
    res.status(500).json({ error: "No se pudieron cargar los servicios." });
  }
});

appClienteDatosRouter.get("/reservas/horas", async (req, res) => {
  try {
    const servicioId = typeof req.query.servicio === "string" ? req.query.servicio : "";
    const fecha = typeof req.query.fecha === "string" ? req.query.fecha : "";
    if (!servicioId || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
      return res.status(400).json({ error: "Falta el servicio o el día." });
    }
    const r = await horasOfrecidas(req.db!, req.cliente!.tenantId, {
      servicioId,
      fecha,
      medicoId: typeof req.query.medico === "string" ? req.query.medico : null,
    });
    if (!r.ok) return res.status(409).json({ error: r.error });
    res.json({ horas: r.horas, duracionMinutos: r.duracionMinutos });
  } catch (err) {
    console.error("[app-cliente] GET /mi/reservas/horas", err);
    res.status(500).json({ error: "No se pudieron cargar las horas." });
  }
});

appClienteDatosRouter.post("/reservas", async (req, res) => {
  try {
    const b = req.body ?? {};
    for (const campo of ["pacienteId", "servicioId", "medicoId", "fecha", "hora"]) {
      if (typeof b[campo] !== "string" || !b[campo]) {
        return res.status(400).json({ error: "Falta un dato de la cita." });
      }
    }
    const r = await pedirCita(req.db!, req.cliente!.tenantId, {
      propietarioId: req.cliente!.propietarioId,
      pacienteId: b.pacienteId,
      servicioId: b.servicioId,
      medicoId: b.medicoId,
      fecha: b.fecha,
      hora: b.hora,
      nota: typeof b.nota === "string" ? b.nota : null,
    });
    if (!r.ok) return res.status(409).json({ error: r.error });
    res.json(r);
  } catch (err) {
    console.error("[app-cliente] POST /mi/reservas", err);
    res.status(500).json({ error: "No se pudo pedir la cita." });
  }
});

appClienteDatosRouter.post("/solicitudes/:id/aceptar", async (req, res) => {
  try {
    const r = await aceptarPropuesta(
      req.db!,
      req.cliente!.tenantId,
      req.cliente!.propietarioId,
      req.params.id
    );
    if (!r.ok) return res.status(409).json({ error: r.error });
    res.json({ ok: true });
  } catch (err) {
    console.error("[app-cliente] POST /mi/solicitudes/:id/aceptar", err);
    res.status(500).json({ error: "No se pudo aceptar la hora." });
  }
});

/** Marcar una sugerencia como agendada se hace al pedir la cita. */
appClienteDatosRouter.post("/sugeridas/:id/descartar", async (req, res) => {
  try {
    const r = await req.db!.query(
      `UPDATE app_cli_citas_sugeridas SET estado = 'descartada'
        WHERE id = $1 AND propietario_id = $2 AND estado = 'abierta'`,
      [req.params.id, req.cliente!.propietarioId]
    );
    if (r.rowCount === 0) return res.status(404).json({ error: "No encontramos esa sugerencia." });
    res.json({ ok: true });
  } catch (err) {
    console.error("[app-cliente] POST /mi/sugeridas/:id/descartar", err);
    res.status(500).json({ error: "No se pudo descartar." });
  }
});

// ---------------------------------------------------------------------
// MI CUENTA (pantalla 14)
// ---------------------------------------------------------------------

appClienteDatosRouter.get("/cuenta", async (req, res) => {
  try {
    const [datos, avisos] = [
      await datosDeLaCuenta(req.db!, req.cliente!.propietarioId),
      await interruptores(req.db!, req.cliente!.propietarioId),
    ];
    const mascotas = await req.db!.query<{
      id: string;
      nombre: string;
      especie: string;
      estado: string;
    }>(
      `SELECT id, nombre, especie, estado FROM pacientes
        WHERE propietario_id = $1 ORDER BY estado <> 'activo', nombre`,
      [req.cliente!.propietarioId]
    );
    res.json({
      cuenta: datos,
      avisos,
      // ACTIVAS Y LAS DEMÁS, SEPARADAS. El punto 3 lo pide así, y la
      // razón es la que hay detrás de todo el manejo de las mascotas
      // que ya no están: mezclarlas en una sola lista obliga al dueño a
      // leer el nombre de la que se murió cada vez que abre su cuenta.
      mascotas: {
        activas: mascotas.rows.filter((m) => m.estado === "activo"),
        otras: mascotas.rows.filter((m) => m.estado !== "activo"),
      },
    });
  } catch (err) {
    console.error("[app-cliente] GET /mi/cuenta", err);
    res.status(500).json({ error: "No se pudo cargar su cuenta." });
  }
});

appClienteDatosRouter.put("/cuenta/datos", async (req, res) => {
  try {
    const r = await cambiarDatos(req.db!, req.cliente!.tenantId, req.cliente!.propietarioId, {
      telefono: typeof req.body?.telefono === "string" ? req.body.telefono : undefined,
      direccion: typeof req.body?.direccion === "string" ? req.body.direccion : undefined,
    });
    if (!r.ok) return res.status(400).json({ error: r.error });
    res.json({ cuenta: await datosDeLaCuenta(req.db!, req.cliente!.propietarioId) });
  } catch (err) {
    console.error("[app-cliente] PUT /mi/cuenta/datos", err);
    res.status(500).json({ error: "No se pudieron guardar sus datos." });
  }
});

appClienteDatosRouter.post("/cuenta/correo/codigo", async (req, res) => {
  try {
    const email = typeof req.body?.email === "string" ? req.body.email : "";
    const r = await pedirCodigoDeCorreo(
      req.db!,
      req.cliente!.tenantId,
      req.cliente!.propietarioId,
      email
    );
    if (!r.ok) return res.status(400).json({ error: r.error });
    res.json({ ok: true });
  } catch (err) {
    console.error("[app-cliente] POST /mi/cuenta/correo/codigo", err);
    res.status(500).json({ error: "No se pudo mandar el código." });
  }
});

appClienteDatosRouter.post("/cuenta/correo/confirmar", async (req, res) => {
  try {
    const email = typeof req.body?.email === "string" ? req.body.email : "";
    const codigo = typeof req.body?.codigo === "string" ? req.body.codigo : "";
    const r = await confirmarCorreo(
      req.db!,
      req.cliente!.tenantId,
      req.cliente!.propietarioId,
      email,
      codigo
    );
    if (!r.ok) return res.status(400).json({ error: r.error });
    res.json({ cuenta: await datosDeLaCuenta(req.db!, req.cliente!.propietarioId) });
  } catch (err) {
    console.error("[app-cliente] POST /mi/cuenta/correo/confirmar", err);
    res.status(500).json({ error: "No se pudo confirmar el correo." });
  }
});

appClienteDatosRouter.put("/cuenta/avisos/:grupo", async (req, res) => {
  try {
    const grupo = req.params.grupo as Grupo;
    const r = await cambiarInterruptor(
      req.db!,
      req.cliente!.tenantId,
      req.cliente!.propietarioId,
      grupo,
      req.body?.activo === true
    );
    if (!r.ok) return res.status(400).json({ error: r.error });
    res.json({ avisos: await interruptores(req.db!, req.cliente!.propietarioId) });
  } catch (err) {
    console.error("[app-cliente] PUT /mi/cuenta/avisos/:grupo", err);
    res.status(500).json({ error: "No se pudo cambiar el aviso." });
  }
});

appClienteDatosRouter.post("/cuenta/salir-de-todo", async (req, res) => {
  try {
    const n = await cerrarTodasLasSesiones(req.db!, req.cliente!.propietarioId);
    res.json({ ok: true, sesiones: n });
  } catch (err) {
    console.error("[app-cliente] POST /mi/cuenta/salir-de-todo", err);
    res.status(500).json({ error: "No se pudieron cerrar las sesiones." });
  }
});

// =====================================================================
// PROMPT 17 · BANNERS, DEL LADO DEL CLIENTE
// =====================================================================

appClienteDatosRouter.get("/banners", async (req, res) => {
  try {
    const ubicacion = req.query.ubicacion === "promociones" ? "promociones" : "inicio";
    const banners = await bannersParaElCliente(
      req.db!,
      req.cliente!.tenantId,
      req.cliente!.propietarioId,
      ubicacion
    );
    // EL DESTINO YA RESUELTO, que es lo que el prompt pide: la app no
    // tiene que saber armar un enlace firmado ni dónde vive un PDF.
    // EL ESTADO DEL RETO, POR BANNER (17b, §5b). Lo calcula el
    // servidor y no la app: el cliente tiene que saber ANTES de
    // compartir si eso le suma, y la app no puede saberlo —depende de
    // retos, cupos y de lo que ya compartió—.
    //
    // LOS RETOS SE LEEN UNA VEZ y se pasan a cada banner: sin esto
    // serían cinco consultas idénticas en una pantalla de cinco
    // tarjetas.
    const hoy = await hoyEnLaClinica(req.db!, req.cliente!.tenantId);
    const vivos = await retosVigentes(req.db!, req.cliente!.tenantId, hoy, "compartir");
    const conReto = [];
    for (const b of banners) {
      conReto.push({
        ...b,
        pdfUrl: b.destinoTipo === "pdf" ? enlaceDelPdf(b.id) : null,
        // El cuerpo del contenido NO viaja en la lista: son cuatro
        // párrafos por banner en una pantalla donde quizá no se abre
        // ninguno. Se pide al tocar.
        contenidoCuerpo: undefined,
        reto: b.compartible
          ? await estadoDelBanner(
              req.db!,
              req.cliente!.tenantId,
              req.cliente!.propietarioId,
              b.id,
              hoy,
              vivos
            )
          : null,
      });
    }
    res.json({ banners: conReto });
  } catch (err) {
    console.error("[app-cliente] GET /mi/banners", err);
    res.status(500).json({ error: "No se pudieron cargar las promociones." });
  }
});

appClienteDatosRouter.get("/banners/:id/contenido", async (req, res) => {
  try {
    const b = await verBanner(req.db!, req.cliente!.tenantId, req.params.id);
    if (!b || b.estado !== "activo" || b.destinoTipo !== "contenido") {
      return res.status(404).json({ error: "No encontramos ese contenido." });
    }
    if (!(await leCorresponde(req.db!, req.cliente!.tenantId, req.cliente!.propietarioId, b))) {
      return res.status(404).json({ error: "No encontramos ese contenido." });
    }
    res.json({
      titulo: b.contenidoTitulo ?? b.titulo,
      cuerpo: b.contenidoCuerpo,
      imagenUrl: b.imagenUrl,
      // El botón final del contenido, si lo tiene (punto 3 del prompt).
      accion: b.accion,
      accionRef: b.accionRef,
      boton: b.boton,
    });
  } catch (err) {
    console.error("[app-cliente] GET /mi/banners/:id/contenido", err);
    res.status(500).json({ error: "No se pudo cargar el contenido." });
  }
});

/** El PDF, con el enlace firmado que la lista entregó. */
appClienteDatosRouter.get("/banners/:id/pdf", async (req, res) => {
  try {
    const veredicto = verificarEnlaceDelPdf(
      req.params.id,
      typeof req.query.v === "string" ? req.query.v : undefined,
      typeof req.query.f === "string" ? req.query.f : undefined
    );
    if (veredicto === "invalido") {
      return res.status(404).json({ error: "Ese enlace no es válido." });
    }
    if (veredicto === "vencido") {
      // VENCIDO SE DICE, no se disfraza de «no encontrado»: el cliente
      // tiene que saber que alcanza con volver a entrar, en vez de
      // creer que el documento desapareció.
      return res.status(410).json({
        error: "Este enlace venció. Vuelva a abrir la promoción y se le da uno nuevo.",
      });
    }
    const b = await verBanner(req.db!, req.cliente!.tenantId, req.params.id);
    if (!b || b.destinoTipo !== "pdf") {
      return res.status(404).json({ error: "No encontramos ese documento." });
    }
    if (!(await leCorresponde(req.db!, req.cliente!.tenantId, req.cliente!.propietarioId, b))) {
      return res.status(404).json({ error: "No encontramos ese documento." });
    }
    const fila = await req.db!.query<{ pdf_clave: string }>(
      `SELECT pdf_clave FROM app_banners WHERE id = $1`,
      [b.id]
    );
    const datos = await almacenamientoPrivado.leer(fila.rows[0].pdf_clave);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Cache-Control", "private, max-age=600");
    const limpio = (b.pdfNombre ?? "documento.pdf").replace(/[\\/:*?"<>|]/g, "").trim();
    res.setHeader("Content-Disposition", `inline; filename="${limpio}"`);
    res.send(datos);
  } catch (err) {
    console.error("[app-cliente] GET /mi/banners/:id/pdf", err);
    res.status(404).json({ error: "El documento ya no está disponible." });
  }
});

appClienteDatosRouter.post("/banners/:id/eventos", async (req, res) => {
  try {
    const tipo = req.body?.tipo;
    if (!["vista", "clic", "contenido_abierto", "compartido"].includes(tipo)) {
      return res.status(400).json({ error: "Ese tipo de evento no existe." });
    }
    const r = await registrarEvento(req.db!, req.cliente!.tenantId, {
      bannerId: req.params.id,
      propietarioId: req.cliente!.propietarioId,
      tipo,
      // SIN UBICACIÓN ES `null`, Y NO «inicio».
      //
      // Antes, cualquier cosa que no fuera «promociones» se guardaba
      // como «inicio». Con dos pantallas eso era verdad por
      // casualidad; con la tercera —compartir desde «Comparte y
      // gana»— pasó a ser mentira: habría anotado en la métrica de
      // Inicio un compartido que ocurrió en otra pantalla, y
      // `registrar` lo habría RECHAZADO si el banner no está en
      // Inicio. La columna admite NULL justamente para esto.
      ubicacion:
        req.body?.ubicacion === "promociones" || req.body?.ubicacion === "inicio"
          ? req.body.ubicacion
          : null,
      sesionId: req.cliente!.sesionId,
      // LA HUELLA DEL PROPIO CLIENTE, con la misma función que la del
      // visitante anónimo: es la única forma de que, después, una
      // visita hecha desde este mismo teléfono no cuente como que
      // trajo a alguien (17b, §3).
      huellaCliente: visitanteAnonimo(req.ip, req.get("user-agent")),
    });
    if (!r.ok) return res.status(409).json({ error: r.error });
    res.json({ ok: true, duplicado: r.duplicado === true });
  } catch (err) {
    console.error("[app-cliente] POST /mi/banners/:id/eventos", err);
    res.status(500).json({ error: "No se pudo registrar." });
  }
});

/** El enlace personal que el cliente comparte. */
appClienteDatosRouter.get("/banners/:id/compartir", async (req, res) => {
  try {
    const b = await verBanner(req.db!, req.cliente!.tenantId, req.params.id);
    if (!b || !b.compartible || b.estado !== "activo") {
      return res.status(404).json({ error: "Ese banner no se puede compartir." });
    }
    // EL CÓDIGO DEL CLIENTE, el que ya tiene. `codigoDe` lo crea la
    // primera vez y después devuelve siempre el mismo.
    const codigo = await codigoDeReferido(
      req.db!,
      req.cliente!.tenantId,
      req.cliente!.propietarioId
    );
    res.json({
      enlace: enlaceParaCompartir(codigo, b.id),
      titulo: b.titulo,
      texto: b.textoCorto,
      imagenUrl: b.imagenUrl,
    });
  } catch (err) {
    console.error("[app-cliente] GET /mi/banners/:id/compartir", err);
    res.status(500).json({ error: "No se pudo armar el enlace." });
  }
});

// =====================================================================
// COMPARTE Y GANA — prompt 17b, del lado del cliente.
//
// Pantallas 19 «Comparte y gana» y 20 «Mis premios».
// =====================================================================

/** Todo lo que la pantalla 19 necesita, en una sola llamada. */
appClienteDatosRouter.get("/retos", async (req, res) => {
  try {
    const tenantId = req.cliente!.tenantId;
    const propietarioId = req.cliente!.propietarioId;
    const hoy = await hoyEnLaClinica(req.db!, tenantId);

    const vigentes = await retosVigentes(req.db!, tenantId, hoy);
    const mios = [];
    for (const r of vigentes) {
      if (!(await participaEnReto(req.db!, tenantId, propietarioId, r))) continue;
      mios.push({
        ...(await progresoDeReto(req.db!, tenantId, propietarioId, r, hoy)),
        clase: r.clase,
        reglamentoTexto: r.reglamentoTexto,
        tieneReglamentoPdf: Boolean(r.reglamentoPdf),
        patrocinado: Boolean(r.premioPatrocinioId),
      });
    }

    // LAS PUBLICACIONES, CON SU ESTADO. La pantalla las lista para que
    // el cliente sepa cuál le falta compartir; el estado es el mismo
    // que lleva cada banner en Inicio y en Promociones, calculado una
    // sola vez con los retos ya leídos.
    const compartibles = (
      await bannersParaElCliente(req.db!, tenantId, propietarioId, "promociones")
    ).filter((b) => b.compartible);
    const soloCompartir = vigentes.filter((r) => r.clase === "compartir");
    const publicaciones = [];
    for (const b of compartibles) {
      publicaciones.push({
        id: b.id,
        titulo: b.titulo,
        imagenUrl: b.imagenUrl,
        reto: await estadoDelBanner(req.db!, tenantId, propietarioId, b.id, hoy, soloCompartir),
      });
    }

    res.json({
      retos: mios,
      publicaciones,
      premiosDisponibles: (await premiosDe(req.db!, tenantId, propietarioId)).filter(
        (p) => p.estado === "emitido"
      ).length,
      instagram: await cuentaDeInstagram(req.db!, tenantId, propietarioId),
    });
  } catch (err) {
    console.error("[app-cliente] GET /mi/retos", err);
    res.status(500).json({ error: "No se pudieron cargar los retos." });
  }
});

/** El reglamento en PDF de un reto. */
appClienteDatosRouter.get("/retos/:id/reglamento", async (req, res) => {
  try {
    const reto = await verReto(req.db!, req.cliente!.tenantId, req.params.id);
    if (!reto?.reglamentoPdf) return res.status(404).json({ error: "Ese reto no tiene reglamento." });
    const datos = await almacenamientoPrivado.leer(reto.reglamentoPdf);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="reglamento.pdf"`);
    res.send(datos);
  } catch (err) {
    console.error("[app-cliente] GET /mi/retos/:id/reglamento", err);
    res.status(404).json({ error: "No se pudo abrir el reglamento." });
  }
});

/** Pantalla 20: los premios del cliente. */
appClienteDatosRouter.get("/premios", async (req, res) => {
  try {
    res.json({
      premios: await premiosDe(req.db!, req.cliente!.tenantId, req.cliente!.propietarioId),
    });
  } catch (err) {
    console.error("[app-cliente] GET /mi/premios", err);
    res.status(500).json({ error: "No se pudieron cargar sus premios." });
  }
});

/**
 * El QR del premio, dibujado por el servidor.
 *
 * COMO EL DEL CARNÉ Y POR LO MISMO: el frontend no tiene biblioteca de
 * QR, y agregarle una dejaría dos generadores en el proyecto. Lleva
 * exactamente el código que el cliente ve debajo, para que escanearlo y
 * dictarlo sean el mismo camino.
 */
appClienteDatosRouter.get("/premios/:id/qr.png", async (req, res) => {
  try {
    const premios = await premiosDe(req.db!, req.cliente!.tenantId, req.cliente!.propietarioId);
    const premio = premios.find((p) => p.id === req.params.id);
    if (!premio) return res.status(404).end();
    const png = await QRCode.toBuffer(premio.codigo, {
      type: "png",
      width: 420,
      margin: 1,
      errorCorrectionLevel: "M",
    });
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "private, max-age=600");
    res.send(png);
  } catch (err) {
    console.error("[app-cliente] GET /mi/premios/:id/qr.png", err);
    res.status(404).end();
  }
});

// --- EL RETO DE SEGUIR EN INSTAGRAM (§3b) ----------------------------

/** El enlace `ig.me` con la referencia del cliente. */
appClienteDatosRouter.get("/instagram/enlace", async (req, res) => {
  try {
    res.json(
      await enlaceDeVerificacion(req.db!, req.cliente!.tenantId, req.cliente!.propietarioId)
    );
  } catch (err) {
    console.error("[app-cliente] GET /mi/instagram/enlace", err);
    res.status(500).json({ error: "No se pudo armar el enlace." });
  }
});

/**
 * «Verificar»: ¿ya sigue a la clínica?
 *
 * Se vuelve a preguntar a Instagram en vez de confiar en lo guardado:
 * el cliente toca este botón JUSTO después de seguir, y un valor de
 * hace un minuto diría que no.
 */
appClienteDatosRouter.post("/instagram/verificar", async (req, res) => {
  try {
    const tenantId = req.cliente!.tenantId;
    const propietarioId = req.cliente!.propietarioId;
    const cuenta = await cuentaDeInstagram(req.db!, tenantId, propietarioId);
    if (!cuenta.vinculada) {
      return res.status(409).json({
        error: "Todavía no escribió a la clínica por Instagram. Toque «Abrir Instagram» primero.",
      });
    }
    const sigue = await sigueAhoraEnInstagram(req.db!, tenantId, propietarioId);
    if (sigue !== true) {
      return res.json({
        cumplido: false,
        mensaje: "Todavía no la sigue. Síganos y vuelva a tocar Verificar.",
      });
    }
    const hoy = await hoyEnLaClinica(req.db!, tenantId);
    const retos = await retosVigentes(req.db!, tenantId, hoy, "seguir_instagram");
    if (retos.length === 0) {
      return res.json({ cumplido: true, mensaje: "¡Gracias por seguirnos!" });
    }
    const r = await completarRetoDeSeguir(req.db!, tenantId, propietarioId, retos[0], hoy, {
      igsid: (await igsidDeInstagram(req.db!, tenantId, propietarioId)) ?? "",
      usuario: cuenta.usuario,
    });
    res.json(r);
  } catch (err) {
    console.error("[app-cliente] POST /mi/instagram/verificar", err);
    res.status(500).json({ error: "No se pudo verificar." });
  }
});

// ---------------------------------------------------------------------
// PAQUETES Y PAGOS (pantalla 15) — fase 4, punto 1
// ---------------------------------------------------------------------

appClienteDatosRouter.get("/paquetes-y-pagos", async (req, res) => {
  try {
    const tenantId = req.cliente!.tenantId;
    const propietarioId = req.cliente!.propietarioId;
    const [paquetes, compras] = await Promise.all([
      paquetesDe(req.db!, tenantId, propietarioId),
      comprasDe(req.db!, tenantId, propietarioId),
    ]);
    res.json({ ...paquetes, compras });
  } catch (err) {
    console.error("[app-cliente] GET /mi/paquetes-y-pagos", err);
    res.status(500).json({ error: "No se pudo cargar." });
  }
});

/**
 * El comprobante electrónico de una compra, en PDF.
 *
 * LA PERTENENCIA SE COMPRUEBA ANTES DE GENERAR NADA. `pdfDeComprobante`
 * recibe el tenant y el id, y con eso solo no sabe de quién es la
 * compra: la pregunta «¿esta factura es de este cliente?» es de
 * `elComprobanteEsDe`, y se contesta primero.
 */
appClienteDatosRouter.get("/comprobantes/:id/pdf", async (req, res) => {
  try {
    const tenantId = req.cliente!.tenantId;
    const esSuyo = await elComprobanteEsDe(
      req.db!,
      tenantId,
      req.cliente!.propietarioId,
      req.params.id
    );
    // 404 Y NO 403: un 403 confirmaría que esa factura existe.
    if (!esSuyo) return res.status(404).json({ error: "No encontramos ese comprobante." });

    const pdf = await pdfDeComprobante(tenantId, req.params.id);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="comprobante.pdf"`);
    res.send(pdf);
  } catch (err) {
    console.error("[app-cliente] GET /mi/comprobantes/:id/pdf", err);
    res.status(500).json({ error: "No se pudo generar el comprobante." });
  }
});

/** El paquete que anuncia un banner. Se mira; la venta es en la clínica. */
appClienteDatosRouter.get("/paquetes-ofrecidos/:id", async (req, res) => {
  try {
    const p = await paqueteOfrecido(req.db!, req.cliente!.tenantId, req.params.id);
    if (!p) return res.status(404).json({ error: "Ese paquete ya no está disponible." });
    res.json(p);
  } catch (err) {
    console.error("[app-cliente] GET /mi/paquetes-ofrecidos/:id", err);
    res.status(500).json({ error: "No se pudo cargar el paquete." });
  }
});

// ---------------------------------------------------------------------
// AVISOS Y PUSH (pantalla 16) — fase 4, punto 2
// ---------------------------------------------------------------------

appClienteDatosRouter.get("/avisos", async (req, res) => {
  try {
    const tenantId = req.cliente!.tenantId;
    const hoy = await hoyEnLaClinica(req.db!, tenantId);
    res.json(await avisosDe(req.db!, tenantId, req.cliente!.propietarioId, hoy));
  } catch (err) {
    console.error("[app-cliente] GET /mi/avisos", err);
    res.status(500).json({ error: "No se pudieron cargar los avisos." });
  }
});

appClienteDatosRouter.get("/avisos/sin-leer", async (req, res) => {
  try {
    res.json({
      sinLeer: await sinLeer(req.db!, req.cliente!.tenantId, req.cliente!.propietarioId),
    });
  } catch (err) {
    console.error("[app-cliente] GET /mi/avisos/sin-leer", err);
    res.status(500).json({ error: "No se pudo consultar." });
  }
});

appClienteDatosRouter.post("/avisos/leidos", async (req, res) => {
  try {
    const avisoId = typeof req.body?.avisoId === "string" ? req.body.avisoId : null;
    const n = await marcarLeido(
      req.db!,
      req.cliente!.tenantId,
      req.cliente!.propietarioId,
      avisoId
    );
    res.json({ marcados: n });
  } catch (err) {
    console.error("[app-cliente] POST /mi/avisos/leidos", err);
    res.status(500).json({ error: "No se pudo marcar." });
  }
});

/** La clave pública VAPID. Sin ella el navegador no puede suscribirse. */
appClienteDatosRouter.get("/push/clave", async (req, res) => {
  try {
    res.json({ clave: await clavePublicaDePush(req.db!) });
  } catch (err) {
    console.error("[app-cliente] GET /mi/push/clave", err);
    res.status(500).json({ error: "No se pudo obtener la clave." });
  }
});

appClienteDatosRouter.post("/push/dispositivos", async (req, res) => {
  try {
    const { endpoint, p256dh, auth } = req.body ?? {};
    if (typeof endpoint !== "string" || typeof p256dh !== "string" || typeof auth !== "string") {
      return res.status(400).json({ error: "Falta la suscripción." });
    }
    await registrarDispositivo(req.db!, req.cliente!.tenantId, req.cliente!.propietarioId, {
      endpoint,
      p256dh,
      auth,
      userAgent: String(req.headers["user-agent"] ?? ""),
    });
    res.json({ ok: true });
  } catch (err) {
    console.error("[app-cliente] POST /mi/push/dispositivos", err);
    res.status(500).json({ error: "No se pudo registrar el dispositivo." });
  }
});

appClienteDatosRouter.delete("/push/dispositivos", async (req, res) => {
  try {
    const endpoint = typeof req.body?.endpoint === "string" ? req.body.endpoint : "";
    if (!endpoint) return res.status(400).json({ error: "Falta el endpoint." });
    await darDeBajaElPush(req.db!, req.cliente!.tenantId, endpoint);
    res.json({ ok: true });
  } catch (err) {
    console.error("[app-cliente] DELETE /mi/push/dispositivos", err);
    res.status(500).json({ error: "No se pudo dar de baja." });
  }
});

// ---------------------------------------------------------------------
// INVITE A UN AMIGO (pantalla 18) — fase 4, punto 3
// ---------------------------------------------------------------------

appClienteDatosRouter.get("/invitar", async (req, res) => {
  try {
    const base = (process.env.FRONTEND_URL ?? "").trim() || "https://app.vetlineai.com";
    res.json(
      await invitacionDe(req.db!, req.cliente!.tenantId, req.cliente!.propietarioId, base)
    );
  } catch (err) {
    console.error("[app-cliente] GET /mi/invitar", err);
    res.status(500).json({ error: "No se pudo cargar." });
  }
});

// ---------------------------------------------------------------------
// EL ASISTENTE (pantallas 21 y 22) — fase 4, punto 4
// ---------------------------------------------------------------------

/**
 * Si el asistente está disponible, y si este cliente ya aceptó el aviso.
 *
 * `disponible: false` ESCONDE LA ENTRADA ENTERA en la app. El prompt
 * lo pide así: sin saldo o apagado, el asistente no se ve, no se ve
 * gris con un cartel.
 */
appClienteDatosRouter.get("/asistente", async (req, res) => {
  try {
    const tenantId = req.cliente!.tenantId;
    const cfg = await configDelAsistente(req.db!, tenantId);
    res.json({
      disponible: cfg.activo,
      desde: cfg.horaDesde,
      hasta: cfg.horaHasta,
      avisoAceptado: await aceptoElAviso(req.db!, tenantId, req.cliente!.propietarioId),
    });
  } catch (err) {
    console.error("[app-cliente] GET /mi/asistente", err);
    res.status(500).json({ error: "No se pudo consultar." });
  }
});

appClienteDatosRouter.post("/asistente/aviso", async (req, res) => {
  try {
    await aceptarElAviso(req.db!, req.cliente!.tenantId, req.cliente!.propietarioId);
    res.json({ ok: true });
  } catch (err) {
    console.error("[app-cliente] POST /mi/asistente/aviso", err);
    res.status(500).json({ error: "No se pudo guardar." });
  }
});

appClienteDatosRouter.get("/asistente/:pacienteId", async (req, res) => {
  try {
    const tenantId = req.cliente!.tenantId;
    const propietarioId = req.cliente!.propietarioId;
    if (!(await mascotaEsDelCliente(req.db!, propietarioId, req.params.pacienteId))) {
      return res.status(404).json({ error: "No encontramos esa mascota." });
    }
    // LA CONVERSACIÓN EN CURSO, SIN CREARLA Y CON LA MISMA
    // DEFINICIÓN que usa `responder`. Ver `conversacionAbierta`.
    const id = await conversacionAbierta(
      req.db!,
      tenantId,
      propietarioId,
      req.params.pacienteId
    );
    if (!id) return res.json({ conversacion: null });
    res.json({ conversacion: await verConversacion(req.db!, tenantId, id) });
  } catch (err) {
    console.error("[app-cliente] GET /mi/asistente/:pacienteId", err);
    res.status(500).json({ error: "No se pudo cargar la conversación." });
  }
});

appClienteDatosRouter.post("/asistente/:pacienteId", async (req, res) => {
  try {
    const tenantId = req.cliente!.tenantId;
    const propietarioId = req.cliente!.propietarioId;
    if (!(await mascotaEsDelCliente(req.db!, propietarioId, req.params.pacienteId))) {
      return res.status(404).json({ error: "No encontramos esa mascota." });
    }
    const texto = String(req.body?.texto ?? "").trim();
    if (texto.length < 2) return res.status(400).json({ error: "Escriba su consulta." });

    const fotos = Array.isArray(req.body?.fotos)
      ? (req.body.fotos as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 3)
      : [];

    const r = await responderElAsistente(req.db!, tenantId, {
      propietarioId,
      pacienteId: req.params.pacienteId,
      texto,
      fotos,
    });
    res.json(r);
  } catch (err) {
    console.error("[app-cliente] POST /mi/asistente/:pacienteId", err);
    res.status(500).json({ error: "No se pudo responder." });
  }
});

/**
 * Una foto para el asistente.
 *
 * QUEDA EN LA FICHA DEL PACIENTE, no en la conversación: se guarda
 * en `archivos` con `es_externo = true`, que es como el expediente
 * marca «esto lo trajo el cliente». Así la foto de la herida aparece
 * en los documentos de la mascota, que es donde la doctora la va a
 * buscar, y no solamente dentro de un hilo de chat.
 *
 * `app_cli_mensaje_fotos` es solo el vínculo con el mensaje.
 */
appClienteDatosRouter.post(
  "/asistente/:pacienteId/foto",
  subirFoto.single("foto"),
  async (req, res) => {
    try {
      const tenantId = req.cliente!.tenantId;
      const propietarioId = req.cliente!.propietarioId;
      if (!req.file) return res.status(400).json({ error: "No llegó ninguna foto." });
      const extension = TIPOS_DE_FOTO[req.file.mimetype];
      if (!extension) {
        return res.status(400).json({ error: "La foto tiene que ser JPG, PNG o WEBP." });
      }
      if (req.file.size > TOPE_FOTO_BYTES) {
        return res.status(400).json({
          error: `La foto pesa más de ${TOPE_FOTO_BYTES / (1024 * 1024)} MB.`,
        });
      }
      if (!(await mascotaEsDelCliente(req.db!, propietarioId, req.params.pacienteId))) {
        return res.status(404).json({ error: "No encontramos esa mascota." });
      }

      const clave =
        `asistente/${tenantId}/${req.params.pacienteId}/` +
        `${crypto.randomUUID()}.${extension}`;
      await almacenamientoPrivado.guardar(clave, req.file.buffer, req.file.mimetype);

      const a = await req.db!.query<{ id: string }>(
        `INSERT INTO archivos
           (nombre_archivo, tipo, url, paciente_id, es_externo, descripcion, tamano_bytes)
         VALUES ($1,$2,$3,$4,true,$5,$6) RETURNING id`,
        [
          req.file.originalname?.slice(0, 180) || `foto.${extension}`,
          req.file.mimetype,
          clave,
          req.params.pacienteId,
          "Foto enviada por el cliente desde el asistente de la app",
          req.file.size,
        ]
      );
      res.status(201).json({ archivoId: a.rows[0].id });
    } catch (err) {
      if ((err as { code?: string }).code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({ error: "La foto pesa más de 5 MB." });
      }
      console.error("[app-cliente] POST /mi/asistente/:pacienteId/foto", err);
      res.status(500).json({ error: "No se pudo guardar la foto." });
    }
  }
);

/** Una foto que el propio cliente mandó. Solo las suyas. */
appClienteDatosRouter.get("/asistente/fotos/:archivoId", async (req, res) => {
  try {
    const r = await req.db!.query<{ url: string; tipo: string | null }>(
      `SELECT a.url, a.tipo
         FROM archivos a
         JOIN app_cli_mensaje_fotos f ON f.archivo_id = a.id
         JOIN app_cli_mensajes m ON m.id = f.mensaje_id
         JOIN app_cli_conversaciones c ON c.id = m.conversacion_id
        WHERE a.id = $1 AND c.tenant_id = $2 AND c.propietario_id = $3
        LIMIT 1`,
      [req.params.archivoId, req.cliente!.tenantId, req.cliente!.propietarioId]
    );
    if (!r.rows[0]) return res.status(404).json({ error: "No encontramos esa foto." });
    const cuerpo = await almacenamientoPrivado.leer(r.rows[0].url);
    res.setHeader("Content-Type", r.rows[0].tipo ?? contentTypePorClave(r.rows[0].url));
    res.send(cuerpo);
  } catch (err) {
    console.error("[app-cliente] GET /mi/asistente/fotos/:archivoId", err);
    res.status(500).json({ error: "No se pudo abrir la foto." });
  }
});

appClienteDatosRouter.post("/asistente/:pacienteId/agendar", async (req, res) => {
  try {
    const tenantId = req.cliente!.tenantId;
    const propietarioId = req.cliente!.propietarioId;
    if (!(await mascotaEsDelCliente(req.db!, propietarioId, req.params.pacienteId))) {
      return res.status(404).json({ error: "No encontramos esa mascota." });
    }
    const { conversacionId, servicioId, medicoId, fecha, hora } = req.body ?? {};
    if (![conversacionId, servicioId, medicoId, fecha, hora].every((x) => typeof x === "string")) {
      return res.status(400).json({ error: "Faltan datos de la cita." });
    }
    // LA CONVERSACIÓN TIENE QUE SER SUYA. Sin esto, un id ajeno
    // pegaría la cita de este cliente en el hilo de otro.
    const mia = await req.db!.query(
      `SELECT 1 FROM app_cli_conversaciones
        WHERE id = $1 AND tenant_id = $2 AND propietario_id = $3`,
      [conversacionId, tenantId, propietarioId]
    );
    if (mia.rows.length === 0) {
      return res.status(404).json({ error: "No encontramos esa conversación." });
    }
    const r = await agendarDesdeAsistente(req.db!, tenantId, {
      propietarioId,
      pacienteId: req.params.pacienteId,
      conversacionId,
      servicioId,
      medicoId,
      fecha,
      hora,
    });
    if (!r.ok) return res.status(409).json({ error: r.error });
    res.json(r);
  } catch (err) {
    console.error("[app-cliente] POST /mi/asistente/:pacienteId/agendar", err);
    res.status(500).json({ error: "No se pudo agendar." });
  }
});
