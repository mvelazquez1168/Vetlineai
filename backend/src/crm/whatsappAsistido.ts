import { PoolClient } from "pg";
import { puedeEnviar } from "./consentimientos";
import { registrarInteraccion } from "./interacciones";
import { nombreDePila } from "../nombreDePila";
import { Resuelta, resolverPlantilla } from "../mensajes/plantilla";

// ---------------------------------------------------------------------
// WHATSAPP ASISTIDO — prompt 20 (punto 12 de la cola)
//
// ---------------------------------------------------------------------
// QUÉ ES, EN UNA FRASE
// ---------------------------------------------------------------------
//
// El sistema arma el mensaje y **una persona lo envía con un clic**, que
// abre WhatsApp con el chat del cliente y el texto ya escrito.
//
// Por qué así y no con la API de Meta: los clientes de Medicavet viven
// en WhatsApp y la clínica usa **WhatsApp Business, la aplicación, sin
// API**. La integración llegará por Converza. Mientras tanto el único
// canal real del sistema es el correo, que el cliente abre poco.
//
// Lo que esto gana, además del canal: no cuesta nada por mensaje, deja
// a una persona en el circuito —que es lo que hace que una clínica lo
// adopte— y se mide igual que un envío automático.
//
// ---------------------------------------------------------------------
// NO ES UN SEGUNDO MECANISMO DE ENVÍO
// ---------------------------------------------------------------------
//
// Es el contrato C4 de los pilares y es la decisión más importante de
// este módulo. Un envío asistido:
//
//   · nace de `emitirNotificacion`, el mismo punto que el correo;
//   · pasa por `puedeEnviar()` —consentimiento, tope de frecuencia,
//     franja horaria, exclusiones— igual que cualquier envío;
//   · queda registrado en `notificaciones` con su canal;
//   · deja su evento en la línea de tiempo cuando se confirma.
//
// Lo único que cambia es **quién lo despacha**. Por eso `wa_envios`
// lleva `proveedor` desde hoy: cuando llegue la API, un envío por API
// es la misma fila sin pasar por «abierto».
//
// ---------------------------------------------------------------------
// SE VUELVE A PREGUNTAR ANTES DE ABRIR WHATSAPP
// ---------------------------------------------------------------------
//
// Entre que el job crea el envío (de madrugada) y que recepción lo
// despacha (a las nueve) pueden pasar cosas: el cliente retiró el
// consentimiento, la mascota falleció, el cliente ya agendó. Entonces
// `puedeEnviar()` corre **dos veces**: al crear y al abrir. La segunda
// es la que importa, porque es la que evita mandarle un recordatorio de
// vacuna al dueño de un paciente que murió.
// ---------------------------------------------------------------------

export type EstadoEnvio = "pendiente" | "abierto" | "enviado" | "omitido" | "vencido";

export type ResultadoConversacion =
  | "respondio"
  | "agendo"
  | "no_le_interesa"
  | "numero_equivocado"
  | "sin_respuesta";

export const MOTIVOS_OMISION = [
  { codigo: "numero_equivocado", etiqueta: "El número está equivocado" },
  { codigo: "ya_agendo", etiqueta: "El cliente ya agendó" },
  { codigo: "no_corresponde", etiqueta: "No corresponde mandarlo" },
  { codigo: "otro", etiqueta: "Otro motivo" },
] as const;

/**
 * Cuánto tarda en soltarse un envío que alguien abrió y no despachó.
 *
 * Diez minutos: lo suficiente para abrir WhatsApp, revisar el texto y
 * enviarlo, y lo bastante corto para que un envío no quede trabado toda
 * la mañana porque alguien cerró la pestaña.
 */
export const MINUTOS_PARA_SOLTAR_ABIERTO = 10;

// ---------------------------------------------------------------------
// TELÉFONOS
// ---------------------------------------------------------------------

/** El código de país de la clínica, por omisión el de Costa Rica. */
const CODIGOS_POR_PAIS: Record<string, string> = {
  CR: "506",
  MX: "52",
  CO: "57",
  PA: "507",
  GT: "502",
  SV: "503",
  HN: "504",
  NI: "505",
};

/**
 * Normaliza un teléfono a E.164 **sin el «+»**, que es lo que `wa.me`
 * necesita.
 *
 * Devuelve `null` cuando no se puede: un número de cinco dígitos no es
 * un teléfono, y **no se adivina**. El aviso cae al correo y el cliente
 * aparece en Calidad de datos, que es mejor que mandarle un mensaje a
 * un número inventado.
 *
 * LOS CASOS REALES de la base de Medicavet, que es de donde salen estas
 * reglas: «8812-3456», «(506) 8812 3456», «+50688123456», «88123456»,
 * «8812 3456 / 2222 1111» (dos números en un campo).
 */
export function telefonoE164(
  crudo: string | null | undefined,
  paisCodigo: string | null | undefined,
  codigoPaisExplicito?: string | null
): string | null {
  if (!crudo) return null;

  // DOS NÚMEROS EN UN CAMPO: se toma el primero. Pasa de verdad —la
  // migración los trajo así— y mandar al segundo sería elegir por el
  // cliente sin saber cuál es su WhatsApp.
  const primero = crudo.split(/[/,;]|\s{2,}/)[0] ?? crudo;

  const soloDigitos = primero.replace(/\D/g, "");
  if (soloDigitos.length < 8) return null;

  const codigo =
    (codigoPaisExplicito ?? "").replace(/\D/g, "") ||
    CODIGOS_POR_PAIS[(paisCodigo ?? "CR").toUpperCase()] ||
    "506";

  // YA TRAE EL CÓDIGO DE PAÍS. Se reconoce por el prefijo y por el
  // largo: ocho dígitos es un número local de Costa Rica, once con el
  // 506 adelante es el mismo número internacional.
  if (soloDigitos.startsWith(codigo) && soloDigitos.length > 8) return soloDigitos;

  // Más de 11 dígitos sin el código conocido: ya viene de otro país.
  if (soloDigitos.length >= 11) return soloDigitos;

  return `${codigo}${soloDigitos}`;
}

/**
 * El enlace que abre WhatsApp con el chat y el texto escritos.
 *
 * `encodeURIComponent` y no una concatenación a mano: el texto lleva
 * acentos, saltos de línea, signos de interrogación y «&» en los
 * nombres de clínica. Sin codificar, el mensaje se corta en el primer
 * «&» y nadie se da cuenta hasta que el cliente recibe media frase.
 */
export function enlaceWhatsApp(telefonoE164Sin: string, texto: string): string {
  return `https://wa.me/${telefonoE164Sin}?text=${encodeURIComponent(texto)}`;
}

// ---------------------------------------------------------------------
// LA CONFIGURACIÓN POR TIPO
// ---------------------------------------------------------------------

export interface ConfiguracionDeTipo {
  tipo: string;
  /** Lo que la clínica eligió para este tipo. */
  canal: "correo" | "whatsapp_asistido" | "ambos";
  /**
   * POR DÓNDE SALE DE VERDAD HOY.
   *
   * Igual a `canal` cuando el canal de WhatsApp de la clínica está
   * encendido, y «correo» cuando está apagado (punto 22: la unión del
   * canal no cambia el canal de ningún aviso hasta que se enciende).
   *
   * SON DOS COLUMNAS Y NO UNA porque son dos cosas distintas: lo que
   * la clínica quiere y lo que pasa hoy. Si guardáramos solo una, la
   * pantalla mostraría «correo» en los diez tipos y encender el canal
   * sería volver a configurarlos. Y si guardáramos solo `canal`, quien
   * emite tendría que acordarse de consultar el interruptor — y el día
   * que uno se olvide, sale un mensaje que nadie pidió.
   *
   * ES EL ÚNICO VALOR QUE MIRA `emitirNotificacion`.
   */
  canalEfectivo: "correo" | "whatsapp_asistido" | "ambos";
  prioridad: number;
  topeDiario: number;
  venceEnHoras: number;
  categoria: "servicio" | "promocional";
  plantilla: string | null;
}

/** Lo que vale cuando la clínica no configuró ese tipo. */
export const POR_OMISION: Omit<ConfiguracionDeTipo, "tipo"> = {
  canal: "correo",
  canalEfectivo: "correo",
  prioridad: 50,
  topeDiario: 0,
  venceEnHoras: 24,
  categoria: "servicio",
  plantilla: null,
};

/**
 * SI LA CLÍNICA DESPACHA POR WHATSAPP ASISTIDO HOY.
 *
 * Apagado por omisión y apagado cuando la clínica no tiene fila en
 * `configuracion_notificaciones`: sin un `true` explícito, no sale
 * ningún mensaje. Es la condición del punto 22 de la cola.
 *
 * Esta función es el ÚNICO lector de la columna. Quien necesite saberlo
 * pasa por acá o por `canalEfectivo`, que se calcula con esto.
 */
export async function canalAsistidoActivo(db: PoolClient, tenantId: string): Promise<boolean> {
  const r = await db.query<{ activo: boolean }>(
    `SELECT whatsapp_asistido_activo AS activo
       FROM configuracion_notificaciones WHERE tenant_id = $1`,
    [tenantId]
  );
  return r.rows[0]?.activo === true;
}

/** El canal que de verdad se usa hoy, dado el interruptor de la clínica. */
function canalEfectivoDe(
  canal: ConfiguracionDeTipo["canal"],
  activo: boolean
): ConfiguracionDeTipo["canal"] {
  return activo ? canal : "correo";
}

export async function configuracionDeTipo(
  db: PoolClient,
  tenantId: string,
  tipo: string
): Promise<ConfiguracionDeTipo> {
  const r = await db.query<{
    canal: ConfiguracionDeTipo["canal"];
    prioridad: number;
    tope_diario: number;
    vence_en_horas: number;
    categoria: ConfiguracionDeTipo["categoria"];
    plantilla: string | null;
  }>(
    `SELECT canal, prioridad, tope_diario, vence_en_horas, categoria, plantilla
       FROM wa_configuracion_tipo WHERE tenant_id = $1 AND tipo = $2`,
    [tenantId, tipo]
  );
  const f = r.rows[0];
  if (!f) return { tipo, ...POR_OMISION };
  const activo = await canalAsistidoActivo(db, tenantId);
  return {
    tipo,
    canal: f.canal,
    canalEfectivo: canalEfectivoDe(f.canal, activo),
    prioridad: f.prioridad,
    topeDiario: f.tope_diario,
    venceEnHoras: f.vence_en_horas,
    categoria: f.categoria,
    plantilla: f.plantilla,
  };
}

export async function configuracionDeTodosLosTipos(
  db: PoolClient,
  tenantId: string
): Promise<ConfiguracionDeTipo[]> {
  const r = await db.query<{
    tipo: string;
    canal: ConfiguracionDeTipo["canal"];
    prioridad: number;
    tope_diario: number;
    vence_en_horas: number;
    categoria: ConfiguracionDeTipo["categoria"];
    plantilla: string | null;
  }>(
    `SELECT tipo, canal, prioridad, tope_diario, vence_en_horas, categoria, plantilla
       FROM wa_configuracion_tipo WHERE tenant_id = $1 ORDER BY prioridad, tipo`,
    [tenantId]
  );
  const activo = await canalAsistidoActivo(db, tenantId);
  return r.rows.map((f) => ({
    tipo: f.tipo,
    canal: f.canal,
    canalEfectivo: canalEfectivoDe(f.canal, activo),
    prioridad: f.prioridad,
    topeDiario: f.tope_diario,
    venceEnHoras: f.vence_en_horas,
    categoria: f.categoria,
    plantilla: f.plantilla,
  }));
}

export async function guardarConfiguracionDeTipo(
  db: PoolClient,
  tenantId: string,
  datos: Partial<ConfiguracionDeTipo> & { tipo: string }
): Promise<ConfiguracionDeTipo> {
  const actual = await configuracionDeTipo(db, tenantId, datos.tipo);
  const nuevo = { ...actual, ...datos };
  await db.query(
    `INSERT INTO wa_configuracion_tipo
       (tenant_id, tipo, canal, prioridad, tope_diario, vence_en_horas, categoria, plantilla)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (tenant_id, tipo) DO UPDATE
       SET canal = $3, prioridad = $4, tope_diario = $5, vence_en_horas = $6,
           categoria = $7, plantilla = $8, actualizado_en = now()`,
    [
      tenantId,
      nuevo.tipo,
      nuevo.canal,
      nuevo.prioridad,
      nuevo.topeDiario,
      nuevo.venceEnHoras,
      nuevo.categoria,
      nuevo.plantilla,
    ]
  );
  return nuevo;
}

// ---------------------------------------------------------------------
// CREAR UN ENVÍO
// ---------------------------------------------------------------------

export class EnvioNoCreado extends Error {
  constructor(
    mensaje: string,
    /** Por qué no se creó, para que quien emite pueda decidir. */
    readonly motivo: "sin_telefono" | "tope_diario" | "canal_no_asistido" | "canal_apagado"
  ) {
    super(mensaje);
  }
}

export interface EnvioCreado {
  id: string;
  telefonoE164: string;
  texto: string;
  venceEn: Date;
}

/**
 * Crea un envío asistido pendiente. **No envía nada.**
 *
 * Lo llama `emitirNotificacion` cuando el canal del tipo resuelve a
 * WhatsApp asistido. Las tres razones por las que puede negarse están en
 * `EnvioNoCreado`, y cada una tiene su salida: sin teléfono, el aviso
 * cae al correo; con el tope del día cumplido, queda para mañana si su
 * ventana lo permite.
 */
export async function crearEnvioAsistido(
  db: PoolClient,
  tenantId: string,
  datos: {
    notificacionId?: string | null;
    propietarioId: string;
    pacienteId?: string | null;
    tipo: string;
    texto: string;
    /** Para no volver a leerla si quien llama ya la tiene. */
    configuracion?: ConfiguracionDeTipo;
    ahora?: Date;
  }
): Promise<EnvioCreado> {
  const cfg = datos.configuracion ?? (await configuracionDeTipo(db, tenantId, datos.tipo));
  // EL INTERRUPTOR DE LA CLÍNICA, ANTES QUE TODO LO DEMÁS (punto 22).
  // `emitirNotificacion` ya no llega acá con el canal apagado porque
  // mira `canalEfectivo`; esta guarda está para que un camino nuevo
  // —una pantalla, un guion, un reintento— no pueda saltearlo.
  if (!(await canalAsistidoActivo(db, tenantId))) {
    throw new EnvioNoCreado(
      "El canal de WhatsApp asistido está apagado en esta clínica.",
      "canal_apagado"
    );
  }
  if (cfg.canalEfectivo === "correo") {
    throw new EnvioNoCreado(
      `El tipo «${datos.tipo}» está configurado para salir solo por correo.`,
      "canal_no_asistido"
    );
  }

  const contacto = await db.query<{ telefono: string | null }>(
    `SELECT telefono FROM propietarios WHERE id = $1`,
    [datos.propietarioId]
  );
  const clinica = await db.query<{ pais: string | null; codigo: string | null }>(
    `SELECT t.pais_codigo AS pais, c.whatsapp_codigo_pais AS codigo
       FROM tenants t
       LEFT JOIN configuracion_notificaciones c ON c.tenant_id = t.id
      WHERE t.id = $1`,
    [tenantId]
  );
  const telefono = telefonoE164(
    contacto.rows[0]?.telefono,
    clinica.rows[0]?.pais,
    clinica.rows[0]?.codigo
  );
  if (!telefono) {
    throw new EnvioNoCreado(
      "El cliente no tiene un teléfono que sirva para WhatsApp.",
      "sin_telefono"
    );
  }

  // EL TOPE DIARIO, POR TIPO. Protege a recepción —veinte mensajes para
  // despachar a mano son veinte minutos— y al cliente. Lo que excede no
  // se pierde: queda para el día siguiente si su ventana lo permite, y
  // eso lo decide quien emite.
  if (cfg.topeDiario > 0) {
    const hoy = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM wa_envios
        WHERE tenant_id = $1 AND tipo = $2 AND creado_en::date = CURRENT_DATE`,
      [tenantId, datos.tipo]
    );
    if (Number(hoy.rows[0].n) >= cfg.topeDiario) {
      throw new EnvioNoCreado(
        `Se alcanzó el tope de ${cfg.topeDiario} envío(s) de «${datos.tipo}» por día.`,
        "tope_diario"
      );
    }
  }

  const ahora = datos.ahora ?? new Date();
  const vence = new Date(ahora.getTime() + cfg.venceEnHoras * 3600_000);

  const r = await db.query<{ id: string }>(
    `INSERT INTO wa_envios
       (tenant_id, notificacion_id, propietario_id, paciente_id, tipo, telefono_e164,
        texto, texto_original, prioridad, programado_para, vence_en)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8,$9,$10) RETURNING id`,
    [
      tenantId,
      datos.notificacionId ?? null,
      datos.propietarioId,
      datos.pacienteId ?? null,
      datos.tipo,
      telefono,
      datos.texto,
      cfg.prioridad,
      ahora,
      vence,
    ]
  );

  return { id: r.rows[0].id, telefonoE164: telefono, texto: datos.texto, venceEn: vence };
}

// ---------------------------------------------------------------------
// LA BANDEJA
// ---------------------------------------------------------------------

export interface FilaDeBandeja {
  id: string;
  tipo: string;
  prioridad: number;
  estado: EstadoEnvio;
  cliente: string;
  clienteId: string;
  mascota: string | null;
  pacienteId: string | null;
  telefonoE164: string | null;
  texto: string;
  editado: boolean;
  programadoPara: string;
  venceEn: string;
  abiertoPor: string | null;
  abiertoPorNombre: string | null;
  abiertoEn: string | null;
  enviadoEn: string | null;
  resultado: string | null;
  motivoOmision: string | null;
}

/**
 * La bandeja del día: lo pendiente y lo abierto, por prioridad.
 *
 * **Lo vencido no aparece como pendiente.** Se marca vencido al leer la
 * bandeja y no con un job: si dependiera de un job, un envío vencido
 * seguiría ofreciéndose hasta la próxima corrida, y recepción mandaría
 * la confirmación de una cita que ya pasó.
 */
export async function bandejaDelDia(
  db: PoolClient,
  tenantId: string,
  opciones: { incluirDespachados?: boolean } = {}
): Promise<{
  filas: FilaDeBandeja[];
  porTipo: Array<{ tipo: string; cuantos: number }>;
  /**
   * SIN ESTO, LA BANDEJA MIENTE. Una bandeja vacía porque no hay nada
   * que despachar y una bandeja vacía porque el canal está apagado se
   * ven igual en la pantalla, y recepción esperaría mensajes que nunca
   * van a llegar.
   */
  canalActivo: boolean;
}> {
  await vencerLosQueYaNoSirven(db, tenantId);
  const canalActivo = await canalAsistidoActivo(db, tenantId);

  const r = await db.query<{
    id: string;
    tipo: string;
    prioridad: number;
    estado: EstadoEnvio;
    cliente: string;
    cliente_id: string;
    mascota: string | null;
    paciente_id: string | null;
    telefono_e164: string | null;
    texto: string;
    texto_original: string;
    programado_para: string;
    vence_en: string;
    abierto_por: string | null;
    abierto_por_nombre: string | null;
    abierto_en: string | null;
    enviado_en: string | null;
    resultado: string | null;
    motivo_omision: string | null;
  }>(
    `SELECT e.id, e.tipo, e.prioridad, e.estado,
            p.nombre AS cliente, p.id AS cliente_id,
            pa.nombre AS mascota, pa.id AS paciente_id,
            e.telefono_e164, e.texto, e.texto_original,
            e.programado_para, e.vence_en,
            e.abierto_por, quien.nombre AS abierto_por_nombre, e.abierto_en,
            e.enviado_en, e.resultado, e.motivo_omision
       FROM wa_envios e
       JOIN propietarios p ON p.id = e.propietario_id
       LEFT JOIN pacientes pa ON pa.id = e.paciente_id
       LEFT JOIN personas quien ON quien.id = e.abierto_por
      WHERE e.tenant_id = $1
        AND ($2::boolean OR e.estado IN ('pendiente', 'abierto'))
        AND ($2::boolean = false OR e.creado_en::date = CURRENT_DATE)
      ORDER BY
        -- Lo pendiente antes de lo despachado, y dentro de eso por
        -- prioridad y por hora programada, que es el orden en que
        -- recepción tiene que trabajar.
        CASE e.estado WHEN 'pendiente' THEN 0 WHEN 'abierto' THEN 1 ELSE 2 END,
        e.prioridad, e.programado_para`,
    [tenantId, opciones.incluirDespachados === true]
  );

  const filas: FilaDeBandeja[] = r.rows.map((f) => ({
    id: f.id,
    tipo: f.tipo,
    prioridad: f.prioridad,
    estado: f.estado,
    cliente: f.cliente,
    clienteId: f.cliente_id,
    mascota: f.mascota,
    pacienteId: f.paciente_id,
    telefonoE164: f.telefono_e164,
    texto: f.texto,
    editado: f.texto !== f.texto_original,
    programadoPara: String(f.programado_para),
    venceEn: String(f.vence_en),
    abiertoPor: f.abierto_por,
    abiertoPorNombre: f.abierto_por_nombre,
    abiertoEn: f.abierto_en ? String(f.abierto_en) : null,
    enviadoEn: f.enviado_en ? String(f.enviado_en) : null,
    resultado: f.resultado,
    motivoOmision: f.motivo_omision,
  }));

  const cuenta = new Map<string, number>();
  for (const f of filas) {
    if (f.estado === "pendiente" || f.estado === "abierto") {
      cuenta.set(f.tipo, (cuenta.get(f.tipo) ?? 0) + 1);
    }
  }
  return {
    filas,
    porTipo: [...cuenta.entries()].map(([tipo, cuantos]) => ({ tipo, cuantos })),
    canalActivo,
  };
}

/**
 * Marca vencido lo que ya no sirve mandar.
 *
 * Y suelta lo que alguien abrió y no despachó: un envío trabado por una
 * pestaña cerrada es un mensaje que nadie va a mandar.
 */
export async function vencerLosQueYaNoSirven(
  db: PoolClient,
  tenantId: string
): Promise<{ vencidos: number; soltados: number }> {
  const vencidos = await db.query(
    `UPDATE wa_envios SET estado = 'vencido'
      WHERE tenant_id = $1 AND estado IN ('pendiente', 'abierto') AND vence_en <= now()`,
    [tenantId]
  );
  const soltados = await db.query(
    `UPDATE wa_envios SET estado = 'pendiente', abierto_por = NULL, abierto_en = NULL
      WHERE tenant_id = $1 AND estado = 'abierto'
        AND abierto_en < now() - ($2 || ' minutes')::interval`,
    [tenantId, MINUTOS_PARA_SOLTAR_ABIERTO]
  );
  return { vencidos: vencidos.rowCount ?? 0, soltados: soltados.rowCount ?? 0 };
}

// ---------------------------------------------------------------------
// DESPACHAR
// ---------------------------------------------------------------------

export class EnvioNoDisponible extends Error {
  constructor(
    mensaje: string,
    readonly motivo: "tomado" | "no_existe" | "vencido" | "bloqueado"
  ) {
    super(mensaje);
  }
}

/**
 * Toma un envío para despacharlo y devuelve el enlace de WhatsApp.
 *
 * DOS COSAS PASAN ACÁ, y las dos importan:
 *
 * 1. **se toma el envío** con un UPDATE condicionado al estado, que es
 *    lo que impide que dos personas de recepción manden el mismo
 *    mensaje. No es un `SELECT` y después un `UPDATE`: entre los dos,
 *    la otra persona ya lo tomó;
 * 2. **se vuelve a preguntar `puedeEnviar()`**. Si desde que se creó el
 *    envío el cliente retiró el consentimiento o la mascota falleció,
 *    el envío pasa a omitido con el motivo y **no se abre WhatsApp**.
 */
export async function abrirEnvio(
  db: PoolClient,
  tenantId: string,
  datos: { envioId: string; personaId: string | null }
): Promise<{ enlace: string; texto: string; telefonoE164: string }> {
  const tomado = await db.query<{
    propietario_id: string;
    paciente_id: string | null;
    tipo: string;
    texto: string;
    telefono_e164: string | null;
  }>(
    `UPDATE wa_envios
        SET estado = 'abierto', abierto_por = $3, abierto_en = now()
      WHERE tenant_id = $1 AND id = $2
        AND (
          estado = 'pendiente'
          -- El mismo que lo abrió puede volver a abrirlo: cerró la
          -- pestaña sin querer y vuelve. Lo que no se puede es
          -- pisárselo a otra persona.
          OR (estado = 'abierto' AND abierto_por = $3)
        )
      RETURNING propietario_id, paciente_id, tipo, texto, telefono_e164`,
    [tenantId, datos.envioId, datos.personaId]
  );

  if (tomado.rows.length === 0) {
    const estado = await db.query<{ estado: string; nombre: string | null }>(
      `SELECT e.estado, quien.nombre
         FROM wa_envios e LEFT JOIN personas quien ON quien.id = e.abierto_por
        WHERE e.tenant_id = $1 AND e.id = $2`,
      [tenantId, datos.envioId]
    );
    const f = estado.rows[0];
    if (!f) throw new EnvioNoDisponible("Ese envío no existe.", "no_existe");
    if (f.estado === "vencido") {
      throw new EnvioNoDisponible(
        "Ese envío venció: ya no sirve mandarlo.",
        "vencido"
      );
    }
    throw new EnvioNoDisponible(
      f.estado === "abierto"
        ? `${f.nombre ?? "Otra persona"} lo está despachando ahora.`
        : `Ese envío ya está ${f.estado}.`,
      "tomado"
    );
  }

  const e = tomado.rows[0];

  // LA SEGUNDA PREGUNTA, la que importa.
  const veredicto = await puedeEnviar(db, {
    tenantId,
    propietarioId: e.propietario_id,
    pacienteId: e.paciente_id,
    canal: "whatsapp",
    finalidad: "salud",
    tipo: e.tipo,
  });
  if (!veredicto.puede) {
    await db.query(
      `UPDATE wa_envios
          SET estado = 'omitido', motivo_omision = 'no_corresponde',
              nota_omision = $3, resultado_por = $4, resultado_en = now()
        WHERE tenant_id = $1 AND id = $2`,
      [
        tenantId,
        datos.envioId,
        `Bloqueado al abrir: ${veredicto.explicacion ?? veredicto.motivo}`,
        datos.personaId,
      ]
    );
    throw new EnvioNoDisponible(
      `No se puede enviar: ${veredicto.explicacion ?? veredicto.motivo}. El envío quedó omitido.`,
      "bloqueado"
    );
  }

  if (!e.telefono_e164) {
    throw new EnvioNoDisponible("Ese envío no tiene teléfono.", "bloqueado");
  }

  return {
    enlace: enlaceWhatsApp(e.telefono_e164, e.texto),
    texto: e.texto,
    telefonoE164: e.telefono_e164,
  };
}

/** Recepción ajusta el texto de un envío puntual. */
export async function editarTexto(
  db: PoolClient,
  tenantId: string,
  datos: { envioId: string; texto: string }
): Promise<void> {
  if (!datos.texto.trim()) throw new Error("El texto no puede quedar vacío.");
  const r = await db.query(
    `UPDATE wa_envios SET texto = $3
      WHERE tenant_id = $1 AND id = $2 AND estado IN ('pendiente', 'abierto')`,
    [tenantId, datos.envioId, datos.texto.trim()]
  );
  if (r.rowCount === 0) {
    throw new EnvioNoDisponible("Ese envío ya no se puede editar.", "tomado");
  }
}

/**
 * Marca un envío como enviado.
 *
 * Lo marca RECEPCIÓN al pulsar el botón, porque el sistema no puede
 * saber si el mensaje salió: WhatsApp no le contesta. Es una afirmación
 * de la persona, y por eso se puede corregir con `devolverAPendiente`.
 */
export async function marcarEnviado(
  db: PoolClient,
  tenantId: string,
  datos: { envioId: string; personaId: string | null }
): Promise<void> {
  const r = await db.query<{ propietario_id: string; paciente_id: string | null; tipo: string }>(
    `UPDATE wa_envios
        SET estado = 'enviado', enviado_por = $3, enviado_en = now()
      WHERE tenant_id = $1 AND id = $2 AND estado IN ('pendiente', 'abierto')
      RETURNING propietario_id, paciente_id, tipo`,
    [tenantId, datos.envioId, datos.personaId]
  );
  if (r.rows.length === 0) {
    throw new EnvioNoDisponible("Ese envío ya no está para enviar.", "tomado");
  }

  // LA NOTIFICACIÓN TAMBIÉN QUEDA ENVIADA. Es la misma fila que el
  // correo usa, así que la clínica ve el aviso como salido —que es lo
  // que pasó— sin que haya dos verdades sobre el mismo aviso.
  await db.query(
    `UPDATE notificaciones SET estado = 'enviada', enviada_en = now()
      WHERE tenant_id = $1 AND id = (SELECT notificacion_id FROM wa_envios WHERE id = $2)`,
    [tenantId, datos.envioId]
  );

  const e = r.rows[0];
  await registrarInteraccion(db, {
    tenantId,
    tipo: "mensaje_enviado",
    propietarioId: e.propietario_id,
    pacienteId: e.paciente_id,
    origenTabla: "wa_envios",
    origenId: datos.envioId,
    personaId: datos.personaId,
    canal: "whatsapp",
    finalidad: "salud",
    resumen: `WhatsApp: ${e.tipo}`,
  });
}

/**
 * «No se envió»: lo devuelve a pendiente.
 *
 * El prompt lo limita al mismo día, y la razón es que al día siguiente
 * el mensaje ya no es el mismo —la cita era de ayer, la vacuna venció—.
 */
export async function devolverAPendiente(
  db: PoolClient,
  tenantId: string,
  envioId: string
): Promise<void> {
  const r = await db.query(
    `UPDATE wa_envios
        SET estado = 'pendiente', enviado_por = NULL, enviado_en = NULL,
            abierto_por = NULL, abierto_en = NULL
      WHERE tenant_id = $1 AND id = $2 AND estado = 'enviado'
        AND enviado_en::date = CURRENT_DATE AND vence_en > now()`,
    [tenantId, envioId]
  );
  if (r.rowCount === 0) {
    throw new EnvioNoDisponible(
      "Solo se puede corregir un envío del día que todavía no venció.",
      "vencido"
    );
  }
}

export async function omitirEnvio(
  db: PoolClient,
  tenantId: string,
  datos: { envioId: string; motivo: string; nota?: string | null; personaId: string | null }
): Promise<void> {
  if (!MOTIVOS_OMISION.some((m) => m.codigo === datos.motivo)) {
    throw new Error(`«${datos.motivo}» no es un motivo de omisión.`);
  }
  const r = await db.query(
    `UPDATE wa_envios
        SET estado = 'omitido', motivo_omision = $3, nota_omision = $4,
            resultado_por = $5, resultado_en = now()
      WHERE tenant_id = $1 AND id = $2 AND estado IN ('pendiente', 'abierto')`,
    [tenantId, datos.envioId, datos.motivo, datos.nota ?? null, datos.personaId]
  );
  if (r.rowCount === 0) throw new EnvioNoDisponible("Ese envío ya no está pendiente.", "tomado");

  // UN NÚMERO EQUIVOCADO ES UN DATO QUE HAY QUE ARREGLAR, no solo un
  // envío que no salió: va a la cola de Calidad de datos, que es donde
  // alguien lo corrige.
  if (datos.motivo === "numero_equivocado") {
    await marcarTelefonoInvalido(db, tenantId, datos.envioId);
  }
}

/**
 * El resultado de la conversación, que es lo que cierra el circuito.
 *
 * Sin esto se sabe que el mensaje salió y nunca si sirvió: la respuesta
 * del cliente llega a WhatsApp, no al sistema.
 */
export async function registrarResultado(
  db: PoolClient,
  tenantId: string,
  datos: { envioId: string; resultado: ResultadoConversacion; personaId: string | null }
): Promise<void> {
  const r = await db.query<{ propietario_id: string; paciente_id: string | null; tipo: string }>(
    `UPDATE wa_envios
        SET resultado = $3, resultado_en = now(), resultado_por = $4
      WHERE tenant_id = $1 AND id = $2 AND estado = 'enviado'
      RETURNING propietario_id, paciente_id, tipo`,
    [tenantId, datos.envioId, datos.resultado, datos.personaId]
  );
  if (r.rows.length === 0) {
    throw new EnvioNoDisponible(
      "El resultado se registra sobre un envío que se mandó.",
      "tomado"
    );
  }

  if (datos.resultado === "numero_equivocado") {
    await marcarTelefonoInvalido(db, tenantId, datos.envioId);
  }

  const e = r.rows[0];
  await registrarInteraccion(db, {
    tenantId,
    tipo: "mensaje_respondido",
    propietarioId: e.propietario_id,
    pacienteId: e.paciente_id,
    origenTabla: "wa_envios",
    // EL ID SOLO, SIN SUFIJO. Acá había `${envioId}:${resultado}` para
    // que el evento del resultado no choque con el del envío, y
    // `crm_interacciones.origen_id` es UUID: el INSERT fallaba con
    // «invalid input syntax for type uuid» y —peor— dejaba la
    // transacción abortada, porque `registrarInteraccion` atrapa el
    // error y sigue. No hace falta el sufijo: la deduplicación es por
    // TIPO y origen, y los dos eventos tienen tipos distintos.
    origenId: datos.envioId,
    personaId: datos.personaId,
    canal: "whatsapp",
    resumen: `WhatsApp ${e.tipo}: ${datos.resultado.replace(/_/g, " ")}`,
  });
}

/**
 * El teléfono equivocado, a Calidad de datos.
 *
 * Usa `mig_pendientes`, que es la cola que la pantalla ya muestra, con
 * su propia cola `telefono_invalido` —que ya existe desde la migración
 * del 21—. No se crea una segunda lista de teléfonos malos.
 */
async function marcarTelefonoInvalido(
  db: PoolClient,
  tenantId: string,
  envioId: string
): Promise<void> {
  const e = await db.query<{ propietario_id: string; telefono: string | null; cliente: string }>(
    `SELECT e.propietario_id, p.telefono, p.nombre AS cliente
       FROM wa_envios e JOIN propietarios p ON p.id = e.propietario_id
      WHERE e.tenant_id = $1 AND e.id = $2`,
    [tenantId, envioId]
  );
  const f = e.rows[0];
  if (!f) return;
  await db.query(
    `INSERT INTO mig_pendientes (tenant_id, cola, entidad, destino_id, detalle)
     SELECT $1, 'telefono_invalido', 'propietario', $2, $3
      WHERE NOT EXISTS (
        SELECT 1 FROM mig_pendientes
         WHERE tenant_id = $1 AND cola = 'telefono_invalido'
           AND destino_id = $2 AND estado = 'pendiente'
      )`,
    [
      tenantId,
      f.propietario_id,
      `${f.cliente}: el número ${f.telefono ?? "—"} no es de WhatsApp. ` +
        "Lo reportó recepción al despachar un mensaje.",
    ]
  );
}

// ---------------------------------------------------------------------
// LAS PLANTILLAS
// ---------------------------------------------------------------------
//
// DISTINTAS DE LAS DE CORREO, y no por capricho: un correo tiene
// encabezado con logo, párrafos y pie; un mensaje de WhatsApp que llega
// con tres párrafos y una firma formal se lee como spam. Son cortas, en
// usted, con el nombre de la clínica al final.
//
// LAS VARIABLES son las del prompt, entre llaves dobles. Lo que no se
// reemplaza queda visible —«{{servicio}}»— a propósito: un hueco vacío
// en el mensaje es un error que recepción ve antes de mandarlo, y un
// hueco borrado en silencio es un mensaje que dice media cosa.
// ---------------------------------------------------------------------

export const VARIABLES_DISPONIBLES = [
  { clave: "cliente", que: "El nombre del cliente" },
  { clave: "mascota", que: "El nombre de la mascota" },
  { clave: "especie", que: "La especie de la mascota" },
  { clave: "clinica", que: "El nombre de la clínica" },
  { clave: "fecha", que: "La fecha de lo que se avisa" },
  { clave: "hora", que: "La hora, cuando aplica" },
  { clave: "servicio", que: "El servicio o el preventivo del aviso" },
] as const;

/**
 * DE DÓNDE SALEN `fecha`, `hora` Y `servicio` DE CADA TIPO DE AVISO.
 *
 * DEFECTO REAL QUE ESTO CIERRA, encontrado por el verificador el 15/12.
 * `emitirNotificacion` llamaba a `textoDeWhatsApp` sin pasar ninguna de
 * las tres, y las tres aparecen en **diez de las doce** plantillas de
 * acá abajo. Mientras el hueco quedaba a la vista eso se veía feo y
 * salía igual; desde que una plantilla sin resolver **no se envía**, el
 * mismo olvido apagaría el canal entero: todos los avisos de vacuna, de
 * cita y de preventivo quedarían `frenada` para siempre.
 *
 * Los datos nunca faltaron: viven en `datosCorreo`, que es tipado por
 * tipo (`DatosPlantilla` en `correos.ts`). Lo que faltaba era la
 * traducción, y vive acá —al lado de las plantillas que la consumen—
 * para que agregar una plantilla con `{{servicio}}` y olvidarse de
 * alimentarlo sea un cambio que se ve en el mismo archivo.
 *
 * Lo que NO hace: inventar. Un tipo que no tiene de dónde sacar la fecha
 * devuelve `undefined` y la plantilla se frena, que es exactamente lo
 * que Miguel pidió.
 */
export function datosDePlantillaDelAviso(
  tipo: string,
  datos: Record<string, unknown> | null | undefined
): { fecha?: string; hora?: string; servicio?: string } {
  const d = (datos ?? {}) as Record<string, unknown>;
  const texto = (k: string): string | undefined => {
    const v = d[k];
    return typeof v === "string" && v.trim() ? v : undefined;
  };

  switch (tipo) {
    case "recordatorio_cita":
    case "confirmacion_cita":
      return { fecha: texto("fecha"), hora: texto("hora") };

    // LA CITA QUE CAMBIÓ HABLA DE LA NUEVA SI LA HAY. El correo explica
    // las dos fechas; el WhatsApp es una línea y tiene que decir la que
    // el cliente necesita anotar.
    case "cita_cancelada_o_reprogramada":
      return {
        fecha: texto("fechaNueva") ?? texto("fechaOriginal"),
        hora: texto("horaNueva") ?? texto("horaOriginal"),
      };

    case "vacunacion_proxima":
      return { fecha: texto("fechaProxima"), servicio: texto("vacuna") };

    case "desparasitacion_proxima":
      return { fecha: texto("fechaProxima") };

    case "preventivo_por_vencer":
      return { fecha: texto("vence"), servicio: texto("que") };

    case "control_no_agendado":
      return { fecha: texto("propuesto") };

    // EL RESUMEN TRAE VARIAS MASCOTAS CON VARIOS PENDIENTES, y la
    // plantilla tiene un solo `{{servicio}}`. Se juntan los pendientes
    // sin repetir: «vacuna múltiple y desparasitación» dice lo mismo que
    // la lista completa y cabe en un mensaje.
    case "resumen_preventivos": {
      const mascotas = Array.isArray(d.mascotas) ? d.mascotas : [];
      const pendientes = new Set<string>();
      for (const m of mascotas) {
        const lista = (m as { pendientes?: unknown })?.pendientes;
        if (Array.isArray(lista)) {
          for (const p of lista) if (typeof p === "string" && p.trim()) pendientes.add(p.trim());
        }
      }
      const todos = [...pendientes];
      if (todos.length === 0) return {};
      if (todos.length === 1) return { servicio: todos[0] };
      return { servicio: `${todos.slice(0, -1).join(", ")} y ${todos[todos.length - 1]}` };
    }

    // Los que no usan ninguna de las tres: cumpleaños, seguimiento
    // posterior a la consulta y seguimiento faltante. No devuelven nada
    // y no lo necesitan.
    default:
      return {};
  }
}

/** Las plantillas por omisión, una por tipo de aviso que ya existe. */
export const PLANTILLAS_POR_OMISION: Record<string, string> = {
  recordatorio_cita:
    "Hola {{cliente}}, le recordamos la cita de {{mascota}} el {{fecha}} a las {{hora}}. " +
    "Si necesita cambiarla, contéstenos por acá. — {{clinica}}",
  confirmacion_cita:
    "Hola {{cliente}}, su cita para {{mascota}} quedó agendada el {{fecha}} a las {{hora}}. " +
    "Lo esperamos. — {{clinica}}",
  cita_cancelada_o_reprogramada:
    "Hola {{cliente}}, la cita de {{mascota}} del {{fecha}} cambió. " +
    "Contéstenos por acá y la reagendamos. — {{clinica}}",
  vacunacion_proxima:
    "Hola {{cliente}}, a {{mascota}} le toca la vacuna de {{servicio}} el {{fecha}}. " +
    "¿Le agendamos? — {{clinica}}",
  desparasitacion_proxima:
    "Hola {{cliente}}, a {{mascota}} le toca la desparasitación el {{fecha}}. " +
    "¿Le agendamos? — {{clinica}}",
  resumen_preventivos:
    "Hola {{cliente}}, {{mascota}} tiene pendientes de {{servicio}}. " +
    "Contéstenos y lo coordinamos. — {{clinica}}",
  preventivo_por_vencer:
    "Hola {{cliente}}, el {{servicio}} de {{mascota}} vence el {{fecha}}. — {{clinica}}",
  control_no_agendado:
    "Hola {{cliente}}, en la última visita quedó un control para {{mascota}} y todavía no lo " +
    "agendamos. ¿Le buscamos un espacio? — {{clinica}}",
  seguimiento_posterior_consulta:
    "Hola {{cliente}}, ¿cómo sigue {{mascota}} después de la visita? " +
    "Cualquier cosa, escríbanos por acá. — {{clinica}}",
  seguimiento_faltante:
    "Hola {{cliente}}, queríamos saber cómo está {{mascota}}. — {{clinica}}",
  recompra:
    "Hola {{cliente}}, se le debe estar terminando el {{servicio}} de {{mascota}}. " +
    "Lo tenemos disponible. — {{clinica}}",
  cumpleanos: "Hola {{cliente}}, ¡feliz cumpleaños a {{mascota}}! 🎉 — {{clinica}}",
};

export interface DatosDeLaPlantilla {
  cliente: string;
  mascota: string;
  especie: string;
  clinica: string;
  fecha: string;
  hora: string;
  servicio: string;
}

/**
 * RELLENAR LA PLANTILLA, O DECIR POR QUE NO SE PUEDE.
 *
 * Antes se llamaba `rellenarPlantilla`, devolvia un `string` y DEJABA EL
 * HUECO A LA VISTA cuando faltaba un dato. El comentario lo defendia asi:
 * «un hueco visible lo arregla recepcion; uno borrado se manda roto».
 * Suena razonable y falla en el caso que importa: en un envio AUTOMATICO
 * nadie mira. La madrugada del 15/12 un mensaje de prueba salio con «la
 * vacuna de {{servicio}} el {{fecha}}» y solo se vio porque yo estaba
 * leyendo la salida.
 *
 * LA DECISION DE MIGUEL DEL 15/12: el mensaje NO SE ENVIA y queda
 * registrado el motivo. La regla vive en `mensajes/plantilla.ts` y es la
 * misma para los avisos, las oportunidades y la fidelizacion.
 *
 * Se cambio el NOMBRE junto con el comportamiento a proposito: un
 * `rellenarPlantilla` que a veces no rellena es un nombre que miente, y
 * ademas asi el compilador encuentra los seis llamadores en vez de
 * dejarlos pasar con el tipo viejo.
 */
export function resolverTextoDePlantilla(
  plantilla: string,
  datos: Partial<DatosDeLaPlantilla>
): Resuelta {
  return resolverPlantilla(plantilla, datos as Record<string, string | undefined>);
}

/**
 * El texto del mensaje: la plantilla del tipo con los datos reales.
 *
 * Si la clínica no tiene plantilla propia para ese tipo, cae en la de
 * por omisión; y si el tipo no tiene ninguna —uno nuevo, uno del CRM que
 * todavía no la definió—, usa el asunto y el contenido del aviso. Así
 * **nunca se queda sin mensaje**, que es lo que haría que el envío se
 * cree vacío y recepción no sepa qué mandar.
 */
export async function textoDeWhatsApp(
  db: PoolClient,
  tenantId: string,
  datos: {
    plantilla: string | null;
    tipo: string;
    propietarioId: string;
    pacienteId?: string | null;
    asunto: string;
    contenido: string;
    /** Para los avisos que tienen fecha: la del aviso. */
    fecha?: string | null;
    hora?: string | null;
    servicio?: string | null;
  }
): Promise<Resuelta> {
  const plantilla = datos.plantilla?.trim() || PLANTILLAS_POR_OMISION[datos.tipo] || null;
  // SIN PLANTILLA NO HAY VARIABLES QUE RESOLVER: el asunto y el contenido
  // del aviso ya vienen armados por el codigo, no por una plantilla que
  // alguien escribio. Eso siempre sale.
  if (!plantilla) return { ok: true, texto: `${datos.asunto}\n\n${datos.contenido}` };

  const r = await db.query<{
    cliente: string;
    mascota: string | null;
    especie: string | null;
    clinica: string;
  }>(
    `SELECT p.nombre AS cliente, pa.nombre AS mascota, pa.especie, t.nombre AS clinica
       FROM propietarios p
       JOIN tenants t ON t.id = p.tenant_id
       LEFT JOIN pacientes pa ON pa.id = $2
      WHERE p.id = $1`,
    [datos.propietarioId, datos.pacienteId ?? null]
  );
  const f = r.rows[0];

  return resolverTextoDePlantilla(plantilla, {
    // SOLO EL NOMBRE DE PILA, Y BIEN ESCRITO: «Hola María Fernanda
    // Rodríguez Zamora» no lo escribe nadie en WhatsApp, y «Hola
    // TATIANA» tampoco. Las dos decisiones viven en `nombreDePila.ts`.
    cliente: nombreDePila(f?.cliente),
    mascota: f?.mascota ?? "",
    especie: f?.especie ?? "",
    clinica: f?.clinica ?? "",
    fecha: datos.fecha ?? "",
    hora: datos.hora ?? "",
    servicio: datos.servicio ?? "",
  });
}

// ---------------------------------------------------------------------
// LAS MÉTRICAS
// ---------------------------------------------------------------------

export interface MetricasDeEnvios {
  porTipo: Array<{
    tipo: string;
    creados: number;
    enviados: number;
    omitidos: number;
    vencidos: number;
    minutosPromedioHastaEnviar: number | null;
  }>;
  porMotivoDeOmision: Array<{ motivo: string; cuantos: number }>;
  porResultado: Array<{ resultado: string; cuantos: number }>;
  porPersona: Array<{ persona: string; enviados: number }>;
}

/**
 * Lo que el diccionario de métricas del 12 y el asesor del 16b
 * necesitan.
 *
 * El 16b puede avisar «esta semana vencieron 23 recordatorios de vacuna
 * sin enviar», que es exactamente la pregunta que esta tabla contesta y
 * que hoy nadie puede hacer.
 */
export async function metricasDeEnvios(
  db: PoolClient,
  tenantId: string,
  rango: { desde: string; hasta: string }
): Promise<MetricasDeEnvios> {
  const porTipo = await db.query<{
    tipo: string;
    creados: string;
    enviados: string;
    omitidos: string;
    vencidos: string;
    minutos: string | null;
  }>(
    `SELECT tipo,
            count(*)::text AS creados,
            count(*) FILTER (WHERE estado = 'enviado')::text AS enviados,
            count(*) FILTER (WHERE estado = 'omitido')::text AS omitidos,
            count(*) FILTER (WHERE estado = 'vencido')::text AS vencidos,
            -- EL TIEMPO DESDE LA HORA PROGRAMADA HASTA EL ENVÍO: es la
            -- medida de si la bandeja se despacha o se acumula.
            avg(EXTRACT(EPOCH FROM (enviado_en - programado_para)) / 60)
              FILTER (WHERE enviado_en IS NOT NULL)::text AS minutos
       FROM wa_envios
      WHERE tenant_id = $1 AND creado_en::date BETWEEN $2::date AND $3::date
      GROUP BY tipo ORDER BY tipo`,
    [tenantId, rango.desde, rango.hasta]
  );
  const omisiones = await db.query<{ motivo: string; cuantos: string }>(
    `SELECT COALESCE(motivo_omision, 'sin motivo') AS motivo, count(*)::text AS cuantos
       FROM wa_envios
      WHERE tenant_id = $1 AND estado = 'omitido'
        AND creado_en::date BETWEEN $2::date AND $3::date
      GROUP BY 1 ORDER BY 2 DESC`,
    [tenantId, rango.desde, rango.hasta]
  );
  const resultados = await db.query<{ resultado: string; cuantos: string }>(
    `SELECT resultado, count(*)::text AS cuantos
       FROM wa_envios
      WHERE tenant_id = $1 AND resultado IS NOT NULL
        AND creado_en::date BETWEEN $2::date AND $3::date
      GROUP BY 1 ORDER BY 2 DESC`,
    [tenantId, rango.desde, rango.hasta]
  );
  const personas = await db.query<{ persona: string; enviados: string }>(
    `SELECT COALESCE(p.nombre, '—') AS persona, count(*)::text AS enviados
       FROM wa_envios e LEFT JOIN personas p ON p.id = e.enviado_por
      WHERE e.tenant_id = $1 AND e.estado = 'enviado'
        AND e.creado_en::date BETWEEN $2::date AND $3::date
      GROUP BY 1 ORDER BY 2 DESC`,
    [tenantId, rango.desde, rango.hasta]
  );

  return {
    porTipo: porTipo.rows.map((f) => ({
      tipo: f.tipo,
      creados: Number(f.creados),
      enviados: Number(f.enviados),
      omitidos: Number(f.omitidos),
      vencidos: Number(f.vencidos),
      minutosPromedioHastaEnviar: f.minutos === null ? null : Math.round(Number(f.minutos)),
    })),
    porMotivoDeOmision: omisiones.rows.map((f) => ({
      motivo: f.motivo,
      cuantos: Number(f.cuantos),
    })),
    porResultado: resultados.rows.map((f) => ({
      resultado: f.resultado,
      cuantos: Number(f.cuantos),
    })),
    porPersona: personas.rows.map((f) => ({ persona: f.persona, enviados: Number(f.enviados) })),
  };
}
