import cors from "cors";
import express from "express";
import path from "path";
import { config, validarFrontendUrlConfigurada } from "./config";
import { auditoria } from "./middleware/auditoria";
import { iniciarJobNotificaciones } from "./jobs/notificaciones.job";
import { iniciarJobAppCliente } from "./jobs/appCliente.job";
import { iniciarJobCiclo } from "./jobs/ciclo.job";
import { iniciarJobCicloCobro } from "./jobs/cicloCobro.job";
import { iniciarJobTarjetaPorVencer } from "./jobs/tarjetaPorVencer.job";
import { iniciarJobAuditoriaRls } from "./jobs/auditoriaRls.job";
import { iniciarJobPurgaEnvios } from "./jobs/purgaEnvios.job";
import { iniciarJobSaldoProveedorIa } from "./jobs/saldoProveedorIa.job";
import { iniciarJobAnalisis } from "./jobs/analisis.job";
import { iniciarJobEstacionalidad } from "./jobs/estacionalidad.job";
import { iniciarJobCrm } from "./jobs/crm.job";
import { iniciarJobAsesor } from "./jobs/asesor.job";
import { iniciarJobFidelizacion } from "./jobs/fidelizacion.job";
import { iniciarJobPresupuestos } from "./jobs/presupuestos.job";
import { iniciarJobColaFacturacion } from "./jobs/facturacionCola.job";
import { iniciarJobAudioDictado } from "./jobs/dictadoAudio.job";
import { anunciarProveedorHacienda } from "./facturacion/proveedorActivo";
import { anunciarProveedorIdentificacion } from "./clientes/proveedorIdentificacionActivo";
import { anunciarValidadorDeReceta } from "./expediente/validarRecetaDeLaConsulta";
import { anunciarProveedorCalendario } from "./calendario/proveedorCalendarioActivo";
import { anunciarZonaDeLosTrabajos } from "./jobs/reloj";
import { iniciarJobCalendario } from "./jobs/calendario.job";
import { RUTA_AVISOS_CALENDARIO } from "./calendario/rutaDeAvisos";
import { validarCredencialesPaisesHabilitados } from "./pagos/credencialesPasarela";
import { pool } from "./db";
import { authRouter } from "./routes/auth.routes";
import { adminRouter } from "./routes/admin.routes";
import { agendaRouter } from "./routes/agenda.routes";
import { archivosRouter } from "./routes/archivos.routes";
import { casosRouter } from "./routes/casos.routes";
import { citasRouter } from "./routes/citas.routes";
import { avisosCalendarioRouter, calendarioRouter } from "./routes/calendario.routes";
import { atencionesRouter } from "./routes/atenciones.routes";
import { clinicRouter } from "./routes/clinic.routes";
import { crmRouter } from "./routes/crm.routes";
import { crmGestionRouter } from "./routes/crmGestion.routes";
import { whatsappRouter } from "./routes/whatsapp.routes";
import { controladosRouter } from "./routes/controlados.routes";
import { migracionRouter } from "./routes/migracion.routes";
import { enviosRouter } from "./routes/envios.routes";
import { respuestaPublicaRouter } from "./routes/respuestaPublica.routes";
import { bajaAvisosPublicaRouter } from "./routes/bajaAvisosPublica.routes";
import { referidoPublicoRouter } from "./routes/referidoPublico.routes";
import { chatRouter } from "./routes/chat.routes";
import { fidelizacionRouter } from "./routes/fidelizacion.routes";
import { clinicaRouter } from "./routes/clinica.routes";
import { inicioRouter } from "./routes/inicio.routes";
import { dictadoRouter } from "./routes/dictado.routes";
import { expedienteRouter } from "./routes/expediente.routes";
import { facturacionCrRouter } from "./routes/facturacionCr.routes";
import { inventarioRouter } from "./routes/inventario.routes";
import { ventasRouter } from "./routes/ventas.routes";
import { finanzasRouter } from "./routes/finanzas.routes";
import { resultadosRouter } from "./routes/resultados.routes";
import { asesorRouter } from "./routes/asesor.routes";
import { metricasRouter } from "./routes/metricas.routes";
import { estacionalidadRouter } from "./routes/estacionalidad.routes";
import { firmaPublicaRouter } from "./routes/firmaPublica.routes";
import { certificadoPublicoRouter } from "./routes/certificadoPublico.routes";
import { appClientePublicoRouter } from "./routes/appClientePublico.routes";
import { appClienteDatosRouter } from "./routes/appClienteDatos.routes";
import { appClienteAdminRouter } from "./routes/appClienteAdmin.routes";
import { administracionRouter } from "./routes/administracion.routes";
import { ayudaRouter } from "./routes/ayuda.routes";
import { manualRouter } from "./routes/manual.routes";
import { busquedaRouter } from "./routes/busqueda.routes";
import { farmacosRouter } from "./routes/farmacos.routes";
import { horariosRouter } from "./routes/horarios.routes";
import { informesRouter } from "./routes/informes.routes";
import { listaEsperaRouter } from "./routes/listaEspera.routes";
import { erroresClienteRouter } from "./routes/erroresCliente.routes";
import { exigirAutenticacionEnRouters } from "./guardaDeRutas";
import { legalRouter } from "./routes/legal.routes";
import { medicamentosRouter } from "./routes/medicamentos.routes";
import { notificacionesRouter } from "./routes/notificaciones.routes";
import { pacientesRouter } from "./routes/pacientes.routes";
import { preventivosRouter } from "./routes/preventivos.routes";
import { pagosRouter } from "./routes/pagos.routes";
import { paisesRouter } from "./routes/paises.routes";
import { planesRouter } from "./routes/planes.routes";
import { platformRouter } from "./routes/platform.routes";
import { platformAdminRouter } from "./routes/platform-admin.routes";
import { platformTarifasRouter } from "./routes/platformTarifas.routes";
import { platformParametrosRouter } from "./routes/platformParametros.routes";
import { platformPaisesRouter } from "./routes/platformPaises.routes";
import { platformConsumoClinicasRouter } from "./routes/platformConsumoClinicas.routes";
import { platformCobrosRouter } from "./routes/platformCobros.routes";
import { platformRecargasProveedorRouter } from "./routes/platformRecargasProveedor.routes";
import { platformSaldoProveedorRouter } from "./routes/platformSaldoProveedor.routes";
import { propietariosRouter } from "./routes/propietarios.routes";
import { razasRouter } from "./routes/razas.routes";
import { recetasRouter } from "./routes/recetas.routes";
import { registroRouter } from "./routes/registro.routes";
import { invitacionesPublicasRouter } from "./routes/invitacionesPublicas.routes";
import { verificacionCorreoPublicaRouter } from "./routes/verificacionCorreoPublica.routes";
import { restablecerContrasenaPublicaRouter } from "./routes/restablecerContrasenaPublica.routes";
import { reportesRouter } from "./routes/reportes.routes";
import { salasRouter } from "./routes/salas.routes";
import { equiposRouter } from "./routes/equipos.routes";
import { webhooksRouter } from "./routes/webhooks.routes";
import { workspaceRouter } from "./routes/workspace.routes";

// `export`: el verificador de rutas duplicadas necesita el arbol de
// routers ARMADO, no el codigo fuente. Importar este modulo levanta el
// servidor, asi que ese verificador cierra el proceso cuando termina.
export const app = express();

// `exposedHeaders` con Content-Disposition: sin eso el navegador NO le
// deja leer esa cabecera al JavaScript que pide la descarga, y todo
// archivo exportado se guarda con un nombre genérico ("reporte.xlsx")
// en vez del que mandó el backend. Se vio al verificar la exportación de
// reportes en el navegador, y afectaba también a las exportaciones del
// inventario que ya estaban entregadas.
app.use(
  cors({
    origin: config.corsOrigin,
    credentials: true,
    exposedHeaders: ["Content-Disposition"],
  })
);

// El webhook de Stripe va ANTES de express.json(): necesita el body crudo
// para verificar la firma (ver nota en webhooks.routes.ts). Cualquier ruta
// montada después de express.json() ya recibe el body parseado como
// objeto, y la verificación de firma de Stripe dejaría de funcionar.
app.use("/api/webhooks", webhooksRouter);

app.use(express.json());

// Global: audita automáticamente cualquier escritura autenticada exitosa,
// sin que cada endpoint tenga que llamarlo (ver middleware/auditoria.ts).
app.use(auditoria);

// Verifica también la base de datos, no solo que el proceso esté vivo: un
// orquestador que solo comprueba "el proceso responde" no detecta una base
// caída ni saca al contenedor de servicio en ese caso.
/**
 * DESDE CUÁNDO CORRE ESTE PROCESO.
 *
 * No es una curiosidad: en Windows con Docker, `ts-node-dev` no siempre
 * se entera de que un archivo cambió —los eventos del sistema de
 * archivos del host no cruzan el montaje— y el servidor sigue sirviendo
 * la versión anterior. Pasó tres veces, y la tercera costó un defecto
 * reportado desde el navegador: el panel del asesor recibía un cuerpo
 * sin un campo que el código nuevo sí manda, y se quedaba mudo.
 *
 * Con esto, cualquier script de prueba puede comparar esta hora con la
 * del archivo más reciente de `src/` y **decir que el backend está
 * viejo** en vez de entregar un resultado falso. Ver
 * `scripts/backendAlDia.ts`.
 */
const ARRANCADO_EN = new Date().toISOString();

app.get("/api/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", arrancadoEn: ARRANCADO_EN });
  } catch (err) {
    console.error("GET /api/health — base de datos no responde", err);
    res.status(503).json({ status: "error", arrancadoEn: ARRANCADO_EN });
  }
});

// SOLO los logos de clínica quedan públicos sin autenticación — son un
// activo de marca cosmético (mismo criterio que un avatar de organización
// en cualquier SaaS), no dato clínico. Todo lo demás (documentos_conocimiento,
// archivos de casos) se sirve exclusivamente vía endpoints autenticados que
// validan pertenencia al tenant — ver GET /api/archivos/:id y
// GET /api/platform-admin/documentos/:id/archivo. Nunca vuelvas a montar
// express.static sobre /uploads en general: eso reabre la fuga de datos
// clínicos entre tenants que este mismo commit cierra.
//
// Este mount solo tiene sentido con el proveedor de almacenamiento local
// (dev): con S3 (producción), almacenamientoPublico.url() ya devuelve la
// URL directa del bucket — nada pasa por acá, y el directorio uploads/
// tampoco existe en la imagen de producción (ver Dockerfile).
if (config.almacenamientoProveedor === "local") {
  app.use("/uploads/logos", express.static(path.join(__dirname, "../uploads/logos")));
}

app.use("/api/auth", authRouter);
app.use("/api/admin", adminRouter);
app.use("/api/platform", platformRouter);
app.use("/api/platform-admin", platformAdminRouter);
app.use("/api/platform-admin", platformTarifasRouter);
app.use("/api/platform-admin", platformParametrosRouter);
app.use("/api/platform-admin", platformRecargasProveedorRouter);
app.use("/api/platform-admin", platformSaldoProveedorRouter);
app.use("/api/platform-admin", platformPaisesRouter);
app.use("/api/platform-admin", platformConsumoClinicasRouter);
app.use("/api/platform-admin/cobros", platformCobrosRouter);
app.use("/api/workspace", workspaceRouter);
app.use("/api/casos", casosRouter);
app.use("/api/informes", informesRouter);
app.use("/api/propietarios", propietariosRouter);
app.use("/api/pacientes", pacientesRouter);
app.use("/api/preventivos", preventivosRouter);
app.use("/api/medicamentos", medicamentosRouter);
app.use("/api/recetas", recetasRouter);
app.use("/api/razas", razasRouter);
app.use("/api/reportes", reportesRouter);
app.use("/api/paises", paisesRouter);
app.use("/api/farmacos-equivalencias", farmacosRouter);
app.use("/api/archivos", archivosRouter);
app.use("/api/registro-publico", registroRouter);
app.use("/api/invitaciones", invitacionesPublicasRouter);
app.use("/api/verificar-correo", verificacionCorreoPublicaRouter);
app.use("/api/restablecer-contrasena", restablecerContrasenaPublicaRouter);
app.use("/api/legal", legalRouter);
app.use("/api/notificaciones", notificacionesRouter);
app.use("/api/planes", planesRouter);
app.use("/api/pagos", pagosRouter);

// Módulo de Agenda de Citas — 100% CRUD/SQL, sin Anthropic en ninguna
// parte. Sin clinica_id/sede (tenant_id ES la clínica en este esquema,
// ver nota de diseño en la migración 017).
app.use("/api/salas", salasRouter);
app.use("/api/equipos", equiposRouter);
app.use("/api/horarios", horariosRouter);
app.use("/api/citas", citasRouter);
app.use("/api/calendario", calendarioRouter);
// SIN SESIÓN A PROPÓSITO: es el aviso push del proveedor de calendario,
// que llega desde los servidores de Google sin token nuestro. Va en su
// propio prefijo para que el router autenticado no tenga una grieta.
// El motivo está escrito en `verificar_rutas_sin_sesion.ts`.
app.use(RUTA_AVISOS_CALENDARIO, avisosCalendarioRouter);
app.use("/api/atenciones", atencionesRouter);
// Vetline Clinic — seccion de gestion, gateada por tenant_modulos.
app.use("/api/clinic", clinicRouter);
// Facturador electrónico de Costa Rica. Todo el router está gateado por
// `requiereModulo("facturacion")`, así que una clínica sin el módulo
// recibe 403 con code MODULO_NO_HABILITADO en cualquiera de sus rutas.
app.use("/api/facturacion", facturacionCrRouter);
app.use("/api/expediente", expedienteRouter);
app.use("/api/dictado", dictadoRouter);
// Base del CRM (prompt 03): la linea de tiempo de interacciones, los
// consentimientos y el punto unico antes de enviar. NO esta gateado por
// `tenant_modulos`: la linea de tiempo y el permiso para escribirle a un
// cliente los necesita cualquier clinica, incluso una que solo usa
// Vetline Ai — `emitirNotificacion` los consulta en todas.
app.use("/api/crm", crmRouter);
// El CRM completo (prompt 14) en el mismo prefijo: ver el encabezado de
// crmGestion.routes.ts para por qué son dos routers y no uno.
app.use("/api/crm", crmGestionRouter);
// LA BANDEJA DE WHATSAPP (prompt 20). Bajo /api/whatsapp y dentro del
// módulo de CRM: es contacto con el cliente.
app.use("/api/whatsapp", whatsappRouter);
app.use("/api/controlados", controladosRouter);
app.use("/api/migracion", migracionRouter);
app.use("/api/envios", enviosRouter);
// SIN authenticate a propósito: las abre el cliente de la clínica con su
// enlace. Declarado en SIN_AUTENTICACION_GLOBAL con su motivo.
app.use("/api/respuesta", respuestaPublicaRouter);
// «Dejar de recibir estos avisos» — sin sesión, por el mismo motivo que
// las cuatro de arriba: lo abre el cliente de la clínica desde el pie
// del correo. Ver el encabezado del router.
app.use("/api/baja-avisos", bajaAvisosPublicaRouter);
// EL 15b §B2: la pagina publica del enlace de referido. Sin sesion, como
// las del 15a, y el tenant sale del codigo (ver el router).
app.use("/api/referido", referidoPublicoRouter);
// EL CHAT INTERNO del equipo (prompt 18). Sin modulo: es infraestructura
// de la clinica, como la campana.
app.use("/api/chat", chatRouter);
app.use("/api/fidelizacion", fidelizacionRouter);
app.use("/api/clinica", clinicaRouter);
// Los indicadores del inicio y del menu (prompt 01c): una sola consulta
// agregada que el menu pide en cada carga.
app.use("/api/inicio", inicioRouter);
app.use("/api/inventario", inventarioRouter);
app.use("/api/ventas", ventasRouter);
// Finanzas (prompt 10a): lo que la clínica debe, lo que paga, sus gastos
// y el cierre del día. Detrás del módulo `finanzas` y del permiso
// `finanzas.ver`.
app.use("/api/finanzas", finanzasRouter);
// El 10b va en su propio prefijo y no adentro de /api/finanzas: sus
// cuatro permisos son distintos del `finanzas.ver` del 10a, y montarlo
// adentro obligaría a tener los dos para ver un margen.
app.use("/api/resultados", resultadosRouter);
app.use("/api/asesor", asesorRouter);
app.use("/api/metricas", metricasRouter);
app.use("/api/estacionalidad", estacionalidadRouter);
// LA FIRMA A DISTANCIA, SIN AUTENTICAR. Va deliberadamente fuera de
// `authenticate`: el token del enlace ES la autorización. Ver el
// encabezado de su router.
app.use("/api/firma", firmaPublicaRouter);
// LA VERIFICACIÓN DEL QR DEL CERTIFICADO DE VACUNAS, también sin
// autenticar y por el mismo motivo: quien lo escanea es una guardería o
// un hotel de mascotas, no un usuario de la clínica. Solo lee, solo con
// el token, y solo lo que el papel ya decía.
app.use("/api/certificado", certificadoPublicoRouter);
// Administración completa (prompt 11): catálogos, turnos, comisiones,
// cumplimiento, auditoría y procedimientos. Cada sección con su permiso.
app.use("/api/administracion", administracionRouter);
// La ayuda del sistema (prompt 16a): responde cómo se usa Vetline
// Clinic con el manual de docs/ayuda/, cargado en la base.
app.use("/api/ayuda", ayudaRouter);
// El manual de usuario completo, servido con sesion y fuera de la
// carpeta publica del frontend (ver manual/manual.ts).
app.use("/api/manual", manualRouter);
// Busqueda global de la paleta de comandos (Ctrl/Cmd+K).
app.use("/api/busqueda", busquedaRouter);
app.use("/api/lista-espera", listaEsperaRouter);
app.use("/api/errores-cliente", erroresClienteRouter);
// ---------------------------------------------------------------------
// LA APP DEL CLIENTE (PWA), fase 1.
//
// DOS ROUTERS Y DOS CAMINOS DISTINTOS, y no es una elección estética:
// `guardaDeRutas.ts` declara sus excepciones POR CAMINO DE MONTAJE, así
// que dos routers montados en el mismo prefijo compartirían la
// excepción. Con `/publico` y `/mi` separados, lo público está declarado
// como público y lo privado tiene que demostrar que autentica.
//
//   · `/publico` — la marca de la clínica, el manifiesto, el ícono, el
//     código de acceso y la página del QR del carné. Sin sesión, porque
//     todo eso es lo que pasa ANTES de tener una;
//   · `/mi` — los datos del cliente. Pasa por `autenticarCliente`, que
//     resuelve la sesión, exige el módulo encendido y abre la
//     transacción con el tenant Y el propietario puestos.
// ---------------------------------------------------------------------
app.use("/api/app-cliente/publico", appClientePublicoRouter);
app.use("/api/app-cliente/mi", appClienteDatosRouter);
// Y lo que la CLÍNICA configura de su app: los términos que sus clientes
// aceptan y la dirección para compartirla. Sesión de clínica normal.
app.use("/api/app-cliente/admin", appClienteAdminRouter);
app.use("/api", agendaRouter);

// QUE NINGÚN ROUTER PRIVADO QUEDE ABIERTO (ver guardaDeRutas.ts). En
// desarrollo corta el arranque: el defecto del 2026-11-27 —dos líneas
// borradas que dejaron /api/citas sin sesión y sin base— estuvo en un
// log y nadie lo leyó.
exigirAutenticacionEnRouters(app);

// SOLO_RUTAS=1 arma la aplicación y NO la pone a escuchar. Lo usa
// `verificar_rutas_sin_sesion.ts` para enumerar las rutas registradas
// —que es la única forma de saber cuáles existen— sin pelearse por el
// puerto con el backend que ya está corriendo.
if (process.env.SOLO_RUTAS === "1") {
  console.log("[index] SOLO_RUTAS=1: la aplicación queda armada y sin escuchar.");
}

const server = process.env.SOLO_RUTAS === "1" ? null : app.listen(config.port, () => {
  console.log(`VetPlatform backend escuchando en http://localhost:${config.port}`);
  iniciarJobNotificaciones();
  iniciarJobCiclo();
  iniciarJobCicloCobro();
  iniciarJobTarjetaPorVencer();
  iniciarJobAuditoriaRls();
  // La purga de envíos a las 03:10: borra, así que no corre al arrancar
  // —un reinicio no es un motivo para purgar—.
  iniciarJobPurgaEnvios();
  iniciarJobSaldoProveedorIa();
// Prompt 13: la base del análisis se recalcula de noche.
iniciarJobAnalisis();
iniciarJobEstacionalidad();
iniciarJobCrm();
iniciarJobFidelizacion();
  // El asesor corre a las 6:00, después del CRM y de fidelización: su
  // resumen cuenta las tareas y las oportunidades que ellos crean.
  iniciarJobAsesor();
  iniciarJobPresupuestos();
  iniciarJobColaFacturacion();
  iniciarJobAudioDictado();
  iniciarJobCalendario();
  anunciarZonaDeLosTrabajos();
  anunciarProveedorHacienda();
  anunciarProveedorIdentificacion();
  anunciarValidadorDeReceta();
  anunciarProveedorCalendario();
  validarFrontendUrlConfigurada();
  validarCredencialesPaisesHabilitados(pool).catch((err) =>
    console.error("[pagos] No se pudo validar las credenciales de pasarela por país al arrancar", err)
  );
});

// Apagado ordenado: en un contenedor descartable, el orquestador manda
// SIGTERM antes de matar el proceso. server.close() deja de aceptar
// conexiones nuevas pero espera a que terminen las peticiones en curso
// antes de resolver — sin esto, un despliegue corta a mitad una petición
// real (ej. generación de un informe).
function apagarOrdenadamente(señal: string) {
  console.log(`${señal} recibida, cerrando conexiones en curso...`);
  // Sin servidor (SOLO_RUTAS=1) no hay nada que cerrar.
  if (!server) {
    pool.end().finally(() => process.exit(0));
    return;
  }
  server.close((err) => {
    if (err) {
      console.error("Error al cerrar el servidor", err);
      process.exit(1);
    }
    pool.end().finally(() => process.exit(0));
  });
}

process.on("SIGTERM", () => apagarOrdenadamente("SIGTERM"));
process.on("SIGINT", () => apagarOrdenadamente("SIGINT"));
