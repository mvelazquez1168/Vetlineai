import "dotenv/config";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Falta la variable de entorno ${name}. Revisá tu archivo .env (ver .env.example).`
    );
  }
  return value;
}

export const config = {
  databaseUrl: requireEnv("DATABASE_URL"),
  // Conexión SEPARADA, con un rol de Postgres SIN privilegios de
  // superusuario/dueño de tablas (ver migración de seguridad — leak
  // confirmado en GET /admin/medicos y ~25 endpoints más, todos confiando
  // en RLS que nunca se aplicaba porque `databaseUrl` de arriba conecta
  // como `postgres`, y RLS no rige para superusuarios/dueños). Solo la
  // usa `withTenantClient` (ver middleware/auth.ts) para las queries de
  // cada request ya autenticado — así RLS actúa como red de seguridad
  // real además de los filtros explícitos en cada endpoint. El pool
  // "admin" de arriba se mantiene para los jobs en segundo plano
  // (recorren todos los tenants a propósito, sin `app.tenant_id` seteado)
  // y para la creación de un tenant nuevo en registro.routes.ts (no hay
  // `app.tenant_id` que setear todavía en ese momento).
  tenantDatabaseUrl: requireEnv("TENANT_DATABASE_URL"),
  // Ya no se usa para emitir/validar tokens de sesión (eso ahora lo hace
  // Keycloak) — se mantiene porque POST /api/registro-publico todavía
  // firma un token propio al final del alta self-service (fuera de
  // alcance de esta fase, ver nota en registro.routes.ts).
  jwtSecret: requireEnv("JWT_SECRET"),
  keycloakIssuer: requireEnv("KEYCLOAK_ISSUER"),
  keycloakClientId: requireEnv("KEYCLOAK_CLIENT_ID"),
  // Host:puerto para llegar al JWKS de Keycloak DESDE este proceso backend.
  // Normalmente coincide con el host del issuer, pero en este entorno
  // Docker el issuer dice "localhost:8080" (así lo ve el cliente/navegador
  // que pidió el token) mientras que este proceso necesita el nombre de
  // servicio de Docker ("keycloak:8080") para resolverlo en la red interna
  // — ver docker-compose.yml. Opcional: si no se define, se usa el propio
  // host del issuer (sirve para correr el backend fuera de Docker).
  keycloakJwksHost: process.env.KEYCLOAK_JWKS_HOST || undefined,
  // Admin API de Keycloak — usada para crear usuarios automáticamente
  // desde el backend (alta de clínica, alta de médico) en vez de crearlos
  // a mano en la consola. El client de servicio (confidencial, service
  // account con el rol manage-users de realm-management) se crea
  // manualmente en Keycloak — ver keycloakAdmin.ts.
  keycloakAdminUrl: requireEnv("KEYCLOAK_ADMIN_URL"),
  keycloakServiceClientId: requireEnv("KEYCLOAK_SERVICE_CLIENT_ID"),
  keycloakServiceClientSecret: requireEnv("KEYCLOAK_SERVICE_CLIENT_SECRET"),
  port: Number(process.env.PORT ?? 4000),
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
  // Base para los enlaces DENTRO del cuerpo de los correos transaccionales
  // (invitación de médico, verificación de correo, avisos de purga, etc.
  // — ver correos.ts). Conceptualmente distinta de CORS_ORIGIN (qué
  // orígenes acepta la API) aunque hoy coincidan en valor — en producción
  // pueden diferir (ej. un CDN o dominio distinto sirviendo el frontend).
  // Sin default silencioso: si falta, se usa el mismo fallback de
  // CORS_ORIGIN para no romper los enlaces con "undefined", pero
  // validarFrontendUrlConfigurada() (llamada al arrancar, ver index.ts)
  // lo reporta fuerte en el log — un enlace roto en un correo falla en
  // silencio: el sistema cree que envió, el destinatario no puede actuar.
  frontendUrl: process.env.FRONTEND_URL ?? process.env.CORS_ORIGIN ?? "http://localhost:5173",
  // Opcionales a propósito: el usuario las completa después con sus
  // credenciales reales de Stripe (test mode). El backend tiene que poder
  // arrancar sin ellas — las rutas que las necesitan (registro público,
  // uso-facturación, plan, webhook) devuelven un error claro si faltan,
  // en vez de tirar abajo todo el proceso al boot como hace requireEnv.
  stripeSecretKey: process.env.STRIPE_SECRET_KEY,
  stripePublishableKey: process.env.STRIPE_PUBLISHABLE_KEY,
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
  // Igual que Stripe: opcional a propósito, el backend arranca sin ella —
  // solo el agente que tenga agentes.system_prompt cargado (hoy: GCIS /
  // Gastroenterología) intenta la llamada real y devuelve un error claro
  // si falta la key en vez de tirar abajo el proceso al boot.
  anthropicApiKey: process.env.ANTHROPIC_API_KEY,
  // Igual que Stripe/Anthropic: opcional a propósito. Sin ella, el job de
  // notificaciones sigue registrando cada aviso en estado 'simulada' (ver
  // migración 019) — nunca tira abajo el proceso al boot.
  resendApiKey: process.env.RESEND_API_KEY,
  // Remitente verificado en Resend. Por defecto usa el dominio de pruebas
  // que Resend habilita sin verificación (sirve para probar el envío real
  // antes de que termine de propagar el DNS de vetlineai.com) — una vez
  // verificado el dominio propio, alcanza con fijar esta env var.
  resendFromEmail: process.env.RESEND_FROM_EMAIL ?? "VetlineAI <onboarding@resend.dev>",
  // Firma de los webhooks de Resend (Svix) — opcional en dev con el mismo
  // criterio que el resto de este bloque: sin ella, el endpoint acepta
  // cualquier notificación sin verificar autenticidad, con un log fuerte
  // cada vez. Se configura en Resend → Webhooks → el endpoint → "Signing Secret".
  resendWebhookSecret: process.env.RESEND_WEBHOOK_SECRET,
  // Prueba de integración con Tilopay (ver capa-pagos-tilopay.md) — todavía
  // no es la pasarela definitiva, solo el hito de tokenizar+cobrar contra
  // el sandbox. Igual de opcional que Resend/Stripe/Anthropic: sin esto,
  // las rutas de prueba devuelven un error claro en vez de tirar abajo el
  // arranque. tilopayApiKey es la "key" de comercio (Admin → Integración de
  // Plataformas), distinta de apiuser/apipassword.
  tilopayApiKey: process.env.TILOPAY_API_KEY,
  tilopayApiUser: process.env.TILOPAY_API_USER,
  tilopayApiPassword: process.env.TILOPAY_API_PASSWORD,
  tilopayModoPruebas: process.env.TILOPAY_MODO_PRUEBAS === "true",
  // Motor de cobros — secreto compartido para validar la autenticidad del
  // callback público de la pasarela (POST /api/webhooks/pasarela). Opcional
  // en dev por el mismo criterio que el resto de este bloque, pero sin
  // ella el endpoint acepta cualquier notificación — se loguea fuerte cada
  // vez que eso pasa.
  pagosCallbackSecret: process.env.PAGOS_CALLBACK_SECRET,
  // Almacenamiento de objetos (adjuntos de casos, documentos de la Base de
  // Conocimiento, exportaciones, logos de clínica — ver almacenamiento/).
  // "local" (default) usa el filesystem del contenedor, solo para dev: en
  // un contenedor descartable esos archivos se pierden al reiniciar. "s3"
  // usa cualquier almacenamiento compatible con la API de S3 — ver
  // almacenamiento/s3.ts sobre qué proveedores sirven. Las credenciales de
  // abajo solo son obligatorias cuando ALMACENAMIENTO_PROVEEDOR=s3 (se
  // valida en almacenamiento/index.ts, no acá, con el mismo criterio que
  // Stripe/Tilopay: el proceso no se cae al boot por esto).
  almacenamientoProveedor: (process.env.ALMACENAMIENTO_PROVEEDOR ?? "local") as "local" | "s3",
  s3Endpoint: process.env.S3_ENDPOINT,
  s3Region: process.env.S3_REGION ?? "us-east-1",
  s3AccessKeyId: process.env.S3_ACCESS_KEY_ID,
  s3SecretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
  s3BucketPrivado: process.env.S3_BUCKET_PRIVADO,
  s3BucketPublico: process.env.S3_BUCKET_PUBLICO,
  // Dominio público desde el que se sirve el bucket público (URL directa a
  // un logo) — el endpoint del bucket, o un CDN delante de él si hay uno.
  s3UrlPublicaBase: process.env.S3_URL_PUBLICA_BASE,
  // Origen público de ESTE backend. Solo lo usa marcaCorreo.ts, y solo con
  // ALMACENAMIENTO_PROVEEDOR=local: ahí almacenamientoPublico.url() devuelve
  // una ruta relativa ("/uploads/logos/x.png"), que sirve dentro del
  // navegador pero no dentro de un correo — un cliente de correo no tiene
  // origen contra el cual resolverla. Con s3 no se usa: url() ya devuelve
  // una URL absoluta al bucket.
  apiPublicUrl: process.env.API_PUBLIC_URL ?? `http://localhost:${Number(process.env.PORT ?? 4000)}`,

  // --- Facturador electrónico de Costa Rica (módulo `facturacion`) ---

  // Qué implementación del proveedor de Hacienda se usa. En desarrollo,
  // SIEMPRE la simulada: el prompt que construyó este módulo prohíbe
  // mandarle algo a los servidores reales, y el default refleja eso en
  // vez de confiar en que nadie exporte la variable por error.
  feCrProveedor: (process.env.FE_CR_PROVEEDOR ?? "simulado") as "simulado" | "real",

  // La clave con la que se cifran en reposo las credenciales de Hacienda
  // (contraseña de la API, llave .p12 y su PIN) — ver la migración 091 y
  // `facturacion/credenciales.ts`.
  //
  // Opcional como Stripe y Tilopay: el backend arranca sin ella y solo
  // falla el camino que la necesita, con un error que lo dice. Un
  // `requireEnv` acá tumbaría el proceso entero por un módulo que una
  // clínica puede no tener habilitado.
  feCrClaveCifrado: process.env.FE_CR_CLAVE_CIFRADO,

  // La cédula del PROVEEDOR DE SISTEMAS: el campo `ProveedorSistemas`
  // que el XSD v4.4 exige en cada comprobante. Es quien provee el
  // software de facturación —nosotros—, no la clínica, así que es el
  // mismo valor para todos los emisores y no un dato que alguien cargue
  // por clínica.
  feCrProveedorSistemas: process.env.FE_CR_PROVEEDOR_SISTEMAS,

  // --- Dictado de la consulta (prompt 07d, fase 2) ---

  // Qué implementación de transcripción se usa. Mismo criterio que
  // `feCrProveedor` de arriba: en desarrollo SIEMPRE la simulada, y el
  // default lo refleja en vez de confiar en que nadie exporte la
  // variable por error. El simulado no manda audio a ningún servidor.
  transcripcionProveedor: (process.env.TRANSCRIPCION_PROVEEDOR ?? "simulado") as
    | "simulado"
    | "deepgram",

  // Credencial del proveedor real. Opcional igual que las de Stripe,
  // Tilopay y Hacienda: sin ella el backend arranca y solo falla el
  // camino que la necesita, diciendo que falta.
  deepgramApiKey: process.env.DEEPGRAM_API_KEY,

  // Qué servicio autocompleta el nombre y los datos fiscales a partir de
  // la identificación (anexo 07-03, B2). Mismo criterio que los dos de
  // arriba: el default es el simulado, para que un ambiente mal
  // configurado no le mande el tráfico de todas las clínicas a un
  // servicio público del Estado.
  identidadProveedor: (process.env.IDENTIDAD_PROVEEDOR ?? "simulado") as "simulado" | "hacienda",

  /**
   * Quién valida con IA la receta de la consulta (punto 11 de la cola).
   *
   * `auto` —el valor por omisión— usa Claude si hay credencial y el
   * simulado si no: así un ambiente recién levantado recorre el camino
   * completo (compuerta de crédito, guardado, consumo, pantalla) sin una
   * clave. El simulado NO devuelve un texto fijo: deriva sus
   * observaciones del expediente real.
   */
  validacionRecetaProveedor: (process.env.VALIDACION_RECETA_PROVEEDOR ?? "auto") as
    | "auto"
    | "simulado"
    | "claude",

  // --- Calendario externo (prompt 05, §3) ---

  // Qué implementación de calendario corre. MISMO CRITERIO que los tres
  // de arriba, y acá el default importa más: con el real por omisión, un
  // ambiente de desarrollo mal configurado escribiría eventos en el
  // Google Calendar personal de un médico de verdad.
  calendarioProveedor: (process.env.CALENDARIO_PROVEEDOR ?? "simulado") as "simulado" | "google",

  // Las credenciales del proyecto de Google Cloud. Opcionales: sin
  // ellas el backend arranca y solo falla el camino de conectar un
  // calendario, diciendo qué falta.
  googleClientId: process.env.GOOGLE_CLIENT_ID,
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,

  // A dónde llama Google cuando algo cambia en un calendario (los
  // avisos push del §4). TIENE QUE SER HTTPS y de un dominio
  // verificado en Google Cloud: en desarrollo no lo es, así que no se
  // abre ningún canal y la reconciliación periódica hace ese papel.
  // Queda sin valor por omisión a propósito: un default inventado haría
  // creer que los avisos están configurados.
  backendUrlPublica: process.env.BACKEND_URL_PUBLICA,

  /**
   * EL MODELO DE LA AYUDA DEL SISTEMA (prompt 16a).
   *
   * La tarea es redactar con un texto que ya trae la respuesta: no hay
   * análisis ni cálculo, así que **un modelo liviano alcanza** y es lo
   * que el prompt pide.
   *
   * El valor por omisión es el que ya tiene tarifa cargada. Poner acá un
   * modelo sin tarifa no rompe nada visible y es peor: `registrarUsoApi`
   * lo registra con costo cero y **no cobrable**, así que la plataforma
   * deja de cobrar ese consumo sin que nadie se entere. Para cambiarlo a
   * uno más barato, primero se carga su tarifa en Platform Admin y
   * después se mueve `MODELO_AYUDA`.
   */
  modeloAyuda: process.env.MODELO_AYUDA ?? "claude-sonnet-4-6",

  /**
   * LOS DOS MODELOS DEL ASESOR DE GESTIÓN (prompt 16b).
   *
   * El prompt pide que «las tareas simples (clasificar la pregunta,
   * extraer parámetros) usen un modelo liviano» y que «el análisis y la
   * redacción usen uno más capaz», y que **la elección se documente**.
   * Es esta:
   *
   *   * `modeloAsesorLiviano` — elegir de una lista de treinta preguntas
   *     cuál es la que alguien escribió. No hay análisis: hay
   *     coincidencia de intención.
   *   * `modeloAsesor` — explicar por qué pasó algo y qué hacer, con los
   *     datos a la vista. Acá sí hace falta razonar.
   *
   * HOY LOS DOS APUNTAN AL MISMO MODELO, y es a propósito: es el único
   * con tarifa cargada. Apuntar el liviano a uno más barato sin cargar
   * su tarifa haría que `registrarUsoApi` lo registre con costo cero y
   * NO cobrable, y la plataforma dejaría de cobrar ese consumo sin que
   * nadie se entere. Es la misma lección que ya está escrita arriba para
   * la ayuda: primero la tarifa en Platform Admin, después la variable.
   */
  modeloAsesor: process.env.MODELO_ASESOR ?? "claude-sonnet-4-6",
  modeloAsesorLiviano: process.env.MODELO_ASESOR_LIVIANO ?? "claude-sonnet-4-6",
};

// Mismo patrón que validarCredencialesPaisesHabilitados (pagos/credencialesPasarela.ts)
// — se llama una vez al arrancar (ver index.ts), reporta fuerte y no tumba
// el proceso. Chequea el env var CRUDO, no config.frontendUrl (que ya
// tiene el fallback aplicado) — el objetivo es distinguir "configurada
// explícitamente" de "cayendo en el default", para que ese segundo caso
// no pase desapercibido.
export function validarFrontendUrlConfigurada(): void {
  if (!process.env.FRONTEND_URL) {
    console.error(
      `[config] FRONTEND_URL no está configurada — los enlaces de los correos transaccionales ` +
        `(invitación de médico, verificación de correo, avisos de purga, etc.) están usando el ` +
        `fallback "${config.frontendUrl}". Si ese valor no es el dominio real del frontend, esos ` +
        `enlaces van a estar rotos y nadie se va a enterar hasta que un destinatario reporte que no puede usarlos.`
    );
  }
}
