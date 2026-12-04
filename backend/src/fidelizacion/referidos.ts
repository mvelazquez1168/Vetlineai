import { PoolClient } from "pg";
import { hoyEnLaClinica} from "../fecha";
import { registrarInteraccion } from "../crm/interacciones";
import { politicaNumero } from "../clinica/politicas";
import {
  BeneficioCompleto,
  BeneficioInvalido,
  TipoBeneficio,
  beneficioSegunLinea,
  lineaDeLaVenta,
  validarBeneficio,
} from "./beneficioDeReferido";

// ---------------------------------------------------------------------
// REFERIDOS — prompt 15b, parte B.
//
// Cada cliente tiene un código; cuando alguien nuevo llega con él, los
// dos reciben el beneficio que la clínica configuró.
//
// ---------------------------------------------------------------------
// LAS CUATRO VALIDACIONES, Y POR QUÉ NINGUNA SOBRA
// ---------------------------------------------------------------------
//
//   1. **NADIE SE REFIERE A SÍ MISMO.** Lo impide la base con un CHECK,
//      no el código: es la validación más fácil de saltear con un POST.
//   2. **EL REFERIDO TIENE QUE SER NUEVO DE VERDAD**, y quien lo decide
//      es la detección de duplicados del anexo B —cédula, teléfono y
//      correo—, no una fecha de registro. Un cliente viejo que se da de
//      alta otra vez no es un referido.
//   3. **MISMO TELÉFONO O MISMA DIRECCIÓN, RECHAZADO** (configurable).
//      Es el fraude obvio: dos fichas de la misma casa refiriéndose.
//   4. **EL TOPE ANUAL.** Diez referidos premiados por cliente al año,
//      por omisión. Un programa sin tope es un programa que alguien va a
//      industrializar.
//
// Y una que no es validación sino diseño: `UNIQUE (tenant_id,
// referido_id)` en la base. Un cliente se refiere UNA vez; el beneficio
// se otorga una vez, aunque dos pantallas lo intenten a la vez.
//
// ---------------------------------------------------------------------
// EL CRÉDITO A FAVOR NO ES UNA TABLA NUEVA
// ---------------------------------------------------------------------
//
// Es un `vta_anticipos` con `sesion_id` nulo: la caja ya sabe aplicar
// «anticipo» como medio interno, ya verifica el saldo y ya lo descuenta.
// Y como el `sesion_id` es nulo, el arqueo no lo cuenta como plata que
// entró a la caja —que es justamente lo que no pasó—.
// ---------------------------------------------------------------------

export class ReferidoInvalido extends Error {}

// LOS TIPOS DEL BENEFICIO VIVEN EN UN SOLO ARCHIVO (punto 15). Acá
// había una versión corta —cinco tipos, cuatro campos— y en
// `beneficioDeReferido.ts` la completa con los límites. Dos formas del
// mismo dato, leyéndose de la misma columna JSONB: se re-exportan para
// que nadie tenga que elegir cuál importar.
export type { TipoBeneficio };
export type Beneficio = BeneficioCompleto;

export interface ConfigReferidos {
  activo: boolean;
  beneficioRefiere: Beneficio;
  beneficioReferido: Beneficio;
  montoMinimo: number | null;
  diasParaCalificar: number;
  beneficioVenceDias: number;
  topeAnual: number;
  rechazarMismoContacto: boolean;
  textoParaCompartir: string | null;
}

const POR_OMISION: ConfigReferidos = {
  activo: false,
  beneficioRefiere: { tipo: "credito", monto: 10000 },
  beneficioReferido: { tipo: "descuento", porcentaje: 20 },
  montoMinimo: null,
  diasParaCalificar: 90,
  beneficioVenceDias: 180,
  topeAnual: 10,
  rechazarMismoContacto: true,
  textoParaCompartir: null,
};

export async function configuracion(
  db: PoolClient,
  tenantId: string
): Promise<ConfigReferidos> {
  const r = await db.query<{
    activo: boolean;
    beneficio_refiere: Beneficio;
    beneficio_referido: Beneficio;
    monto_minimo: string | null;
    dias_para_calificar: number;
    beneficio_vence_dias: number;
    tope_anual: number;
    rechazar_mismo_contacto: boolean;
    texto_para_compartir: string | null;
  }>(`SELECT * FROM fid_referidos_config WHERE tenant_id = $1`, [tenantId]);
  if (r.rowCount === 0) return POR_OMISION;
  const f = r.rows[0];
  return {
    activo: f.activo,
    beneficioRefiere: f.beneficio_refiere,
    beneficioReferido: f.beneficio_referido,
    montoMinimo: f.monto_minimo === null ? null : Number(f.monto_minimo),
    diasParaCalificar: f.dias_para_calificar,
    beneficioVenceDias: f.beneficio_vence_dias,
    topeAnual: f.tope_anual,
    rechazarMismoContacto: f.rechazar_mismo_contacto,
    textoParaCompartir: f.texto_para_compartir,
  };
}

/**
 * Guarda la configuración del programa de referidos.
 *
 * ACEPTA UNA PARTE Y COMPLETA CON LO QUE YA HAY. Antes pedía el objeto
 * entero y la ruta le pasaba `req.body` tal cual: un cuerpo sin
 * `topeAnual` escribía NULL en una columna NOT NULL y el endpoint
 * contestaba 500 «no se pudo completar la operación», sin decir qué
 * faltaba. El tipo del cliente ya declaraba `Partial<ConfigReferidos>`,
 * así que las dos puntas no coincidían.
 *
 * Lo encontró `verificar_cliente_de_la_cuenta.ts` el 2026-12-01: una
 * prueba que solo mirara el código 200 lo habría dejado pasar.
 *
 * COMPLETAR CON LO QUE YA HAY, y no con los valores de arranque, es lo
 * correcto: encender el programa no tiene por qué devolverle el tope
 * anual a 10 porque quien lo encendió no mandó ese campo.
 */
export async function guardarConfiguracion(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  cambios: Partial<ConfigReferidos>
): Promise<ConfigReferidos> {
  const actual = await configuracion(db, tenantId);
  const c: ConfigReferidos = { ...actual, ...limpiar(cambios) };

  // LA VALIDACIÓN DEL BENEFICIO ES UNA SOLA (punto 15). Acá había una
  // copia reducida —tres `if`— que no conocía el tope en colones, la
  // protección de margen ni el valor máximo, así que la pantalla del
  // programa aceptaba un descuento sin tope que la regla por línea
  // rechazaba. Ahora las dos puntas llaman a `validarBeneficio`.
  try {
    c.beneficioRefiere = validarBeneficio(c.beneficioRefiere, "El beneficio para quien refiere");
    c.beneficioReferido = validarBeneficio(c.beneficioReferido, "El beneficio para el referido");
  } catch (err) {
    // El mismo error con el tipo que las rutas de referidos ya traducen
    // a un 400: un beneficio mal configurado es un error de quien lo
    // configuró, no una falla del servidor.
    if (err instanceof BeneficioInvalido) throw new ReferidoInvalido(err.message);
    throw err;
  }

  // EL DESCUENTO DEL PROGRAMA NO PUEDE PASARSE DEL TOPE DE LA CLÍNICA.
  // Es la misma regla que el 14 aplica a las campañas, por el mismo
  // motivo: si no, el programa de referidos sería la forma de saltearse
  // el tope de descuento del mostrador.
  const tope = await politicaNumero(db, tenantId, "descuento.maximo_sin_autorizacion").catch(
    () => 100
  );
  for (const [b, quien] of [
    [c.beneficioRefiere, "quien refiere"],
    [c.beneficioReferido, "el referido"],
  ] as const) {
    if (b.tipo === "descuento" && (b.porcentaje ?? 0) > tope) {
      throw new ReferidoInvalido(
        `El descuento para ${quien} (${b.porcentaje} %) pasa el tope de la clínica (${tope} %). ` +
          `Súbalo en Administración › Políticas si corresponde, o baje el beneficio.`
      );
    }
  }

  // LA FOTO DE LO QUE HABÍA, ANTES DE PISARLO (punto 15). Se lee acá y
  // no después a propósito: `versionVigente` crea la versión 1 con la
  // configuración ANTERIOR si la clínica todavía no tenía ninguna, y
  // leerla después de guardar congelaría la nueva como si hubiera sido
  // la primera — los referidos que ya estaban esperando perderían su
  // promesa.
  const versiones = await import("./programaVersiones");
  const vigente = await versiones.versionVigente(db, tenantId);

  await db.query(
    `INSERT INTO fid_referidos_config
       (tenant_id, activo, beneficio_refiere, beneficio_referido, monto_minimo,
        dias_para_calificar, beneficio_vence_dias, tope_anual, rechazar_mismo_contacto,
        texto_para_compartir, actualizado_por, actualizado_en)
     VALUES ($1,$2,$3::jsonb,$4::jsonb,$5,$6,$7,$8,$9,$10,$11, now())
     ON CONFLICT (tenant_id) DO UPDATE
       SET activo = EXCLUDED.activo,
           beneficio_refiere = EXCLUDED.beneficio_refiere,
           beneficio_referido = EXCLUDED.beneficio_referido,
           monto_minimo = EXCLUDED.monto_minimo,
           dias_para_calificar = EXCLUDED.dias_para_calificar,
           beneficio_vence_dias = EXCLUDED.beneficio_vence_dias,
           tope_anual = EXCLUDED.tope_anual,
           rechazar_mismo_contacto = EXCLUDED.rechazar_mismo_contacto,
           texto_para_compartir = EXCLUDED.texto_para_compartir,
           actualizado_por = EXCLUDED.actualizado_por,
           actualizado_en = now()`,
    [
      tenantId,
      c.activo,
      JSON.stringify(c.beneficioRefiere),
      JSON.stringify(c.beneficioReferido),
      c.montoMinimo,
      c.diasParaCalificar,
      c.beneficioVenceDias,
      c.topeAnual,
      c.rechazarMismoContacto,
      c.textoParaCompartir,
      personaId,
    ]
  );

  // ¿CAMBIÓ LA PROMESA? Entonces esta es otra versión del programa.
  //
  // Las reglas por línea de la versión vigente se CONSERVAN, y solo las
  // dos por defecto toman los beneficios nuevos: quien cambia el
  // beneficio general no está borrando la regla de grooming.
  const condicionesNuevas = versiones.condicionesDe(c);
  const reglasNuevas = vigente.reglas.map((r) =>
    r.lineaNegocio === null
      ? {
          ...r,
          beneficio: r.rol === "refiere" ? c.beneficioRefiere : c.beneficioReferido,
        }
      : r
  );
  if (
    versiones.cambiaLaPromesa(
      vigente.condiciones,
      condicionesNuevas,
      vigente.reglas,
      reglasNuevas
    )
  ) {
    // ABRE VERSIÓN, O CORRIGE LA VIGENTE si todavía nadie entró con
    // ella: una clínica que guarda tres veces mientras arma el programa
    // no tiene por qué terminar con tres versiones en el tablero. El
    // criterio está en `aplicarCambioDePrograma`.
    await versiones.aplicarCambioDePrograma(db, tenantId, personaId, {
      condiciones: condicionesNuevas,
      reglas: reglasNuevas,
      activo: c.activo,
      textoParaCompartir: c.textoParaCompartir,
    });
  }

  return configuracion(db, tenantId);
}

/**
 * Quita del cambio las claves ausentes.
 *
 * `undefined` es «no lo mandé» y tiene que caer al valor actual;
 * `null` es «lo quiero vacío» y sí se escribe —`montoMinimo` y
 * `textoParaCompartir` aceptan null a propósito—. Sin esta distinción,
 * el `...spread` metería `undefined` encima del valor bueno.
 */
function limpiar(c: Partial<ConfigReferidos>): Partial<ConfigReferidos> {
  const salida: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(c)) {
    if (v !== undefined) salida[k] = v;
  }
  return salida as Partial<ConfigReferidos>;
}

// =====================================================================
// EL CÓDIGO Y EL ENLACE (§B2)
// =====================================================================

function normalizar(nombre: string): string {
  return nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 10);
}

/**
 * El código del cliente. Si no tiene, se le crea.
 *
 * EL FORMATO ES NOMBRE-4DÍGITOS y los dígitos vienen del id, no del
 * azar: el mismo cliente genera siempre el mismo código, así que dos
 * pantallas que lo pidan a la vez no crean dos códigos distintos. Si ese
 * código ya existe —dos Lauras—, se buscan los siguientes.
 */
export async function codigoDe(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<string> {
  const existe = await db.query<{ codigo: string }>(
    `SELECT codigo FROM fid_codigos_referido WHERE tenant_id = $1 AND propietario_id = $2`,
    [tenantId, propietarioId]
  );
  if (existe.rowCount) return existe.rows[0].codigo;

  const p = await db.query<{ nombre: string }>(
    `SELECT nombre FROM propietarios WHERE id = $1 AND tenant_id = $2`,
    [propietarioId, tenantId]
  );
  if (p.rowCount === 0) throw new ReferidoInvalido("Ese cliente no existe.");

  const base = normalizar(p.rows[0].nombre.split(/\s+/)[0] ?? "CLIENTE") || "CLIENTE";
  // Los cuatro dígitos salen del id: estables y sin azar.
  const semilla = parseInt(propietarioId.replace(/[^0-9a-f]/g, "").slice(0, 8), 16);
  for (let i = 0; i < 20; i += 1) {
    const digitos = String((semilla + i * 1237) % 10000).padStart(4, "0");
    const codigo = `${base}-${digitos}`;
    const r = await db.query(
      `INSERT INTO fid_codigos_referido (tenant_id, propietario_id, codigo)
       VALUES ($1,$2,$3)
       ON CONFLICT DO NOTHING
       RETURNING codigo`,
      [tenantId, propietarioId, codigo]
    );
    if (r.rowCount) return codigo;
    // Puede haber fallado porque OTRO cliente tiene ese código o porque
    // este cliente ya tenía uno (carrera). Se vuelve a mirar.
    const otra = await db.query<{ codigo: string }>(
      `SELECT codigo FROM fid_codigos_referido WHERE tenant_id = $1 AND propietario_id = $2`,
      [tenantId, propietarioId]
    );
    if (otra.rowCount) return otra.rows[0].codigo;
  }
  throw new ReferidoInvalido("No se pudo generar un código único para ese cliente.");
}

export interface DatosPublicosDelCodigo {
  codigo: string;
  clinica: string;
  quienRefiere: string;
  beneficioTexto: string;
  telefono: string | null;
  correo: string | null;
  activo: boolean;
}

/**
 * Lo que la página pública muestra. Se abre SIN SESIÓN.
 *
 * LO QUE **NO** DEVUELVE: el teléfono ni el correo de quien refirió, ni
 * cuántos referidos trajo, ni nada de sus mascotas. El enlace puede
 * estar reenviado en un grupo de WhatsApp —es la misma decisión que las
 * páginas públicas del 15a—. Solo el nombre de pila de quien refiere, y
 * los datos de la CLÍNICA.
 */
export async function datosPublicos(
  db: PoolClient,
  codigo: string
): Promise<DatosPublicosDelCodigo | null> {
  const r = await db.query<{
    codigo: string;
    tenant_id: string;
    clinica: string;
    quien: string;
    telefono: string | null;
    correo: string | null;
  }>(
    `SELECT c.codigo, c.tenant_id, t.nombre AS clinica, p.nombre AS quien,
            t.telefono, t.email AS correo
       FROM fid_codigos_referido c
       JOIN propietarios p ON p.id = c.propietario_id
       JOIN tenants t ON t.id = c.tenant_id
      WHERE upper(c.codigo) = upper($1)`,
    [codigo]
  );
  if (r.rowCount === 0) return null;
  const f = r.rows[0];

  const cfg = await db.query<{ activo: boolean; beneficio_referido: Beneficio }>(
    `SELECT activo, beneficio_referido FROM fid_referidos_config WHERE tenant_id = $1`,
    [f.tenant_id]
  );
  const activo = cfg.rows[0]?.activo ?? false;
  const b = cfg.rows[0]?.beneficio_referido ?? POR_OMISION.beneficioReferido;

  return {
    codigo: f.codigo,
    clinica: f.clinica,
    // SOLO EL NOMBRE DE PILA: es suficiente para que el nuevo cliente
    // reconozca a quien lo recomendó, y no expone el apellido de nadie.
    quienRefiere: f.quien.split(/\s+/)[0] ?? f.quien,
    beneficioTexto: textoDeBeneficio(b),
    telefono: f.telefono,
    correo: f.correo,
    activo,
  };
}

export function textoDeBeneficio(b: Beneficio): string {
  if (b.tipo === "credito") {
    return `₡${Math.round(b.monto ?? 0).toLocaleString("es-CR")} a favor para su primera visita`;
  }
  if (b.tipo === "descuento") {
    // EL TOPE SE DICE EN LA PROMESA. Un «20 % de descuento» que en la
    // caja resulta ser «20 % hasta ₡10 000» es una promesa incumplida,
    // aunque el tope esté bien puesto.
    const tope = b.topeColones
      ? ` (hasta ₡${Math.round(b.topeColones).toLocaleString("es-CR")})`
      : "";
    return `${b.porcentaje} % de descuento en su primera visita${tope}`;
  }
  if (b.tipo === "servicio_gratis") return "un servicio de regalo en su primera visita";
  if (b.tipo === "sesion_extra") return "una sesión extra en su paquete";
  if (b.tipo === "producto_gratis") {
    const n = b.unidades ?? 1;
    return `${n} unidad${n === 1 ? "" : "es"} de un producto de regalo`;
  }
  return "la bienvenida de la clínica";
}

// =====================================================================
// EL REGISTRO (§B3)
// =====================================================================

export interface ResultadoRegistro {
  referidoId: string | null;
  estado: string;
  motivo?: string;
  quienRefiere?: string;
}

/**
 * Registra que un cliente nuevo llegó con el código de otro.
 *
 * NO OTORGA NADA TODAVÍA: queda `pendiente` hasta que cumpla la
 * condición (§B4). Otorgar al registrar sería regalar el beneficio a
 * quien se dio de alta y nunca volvió, que es exactamente el abuso que
 * el programa tiene que resistir.
 */
export async function registrar(
  db: PoolClient,
  tenantId: string,
  personaId: string | null,
  d: { codigo?: string | null; quienRefiereId?: string | null; referidoId: string }
): Promise<ResultadoRegistro> {
  const cfg = await configuracion(db, tenantId);
  if (!cfg.activo) {
    return { referidoId: null, estado: "rechazado", motivo: "el programa de referidos está apagado" };
  }

  let quienRefiereId = d.quienRefiereId ?? null;
  let codigo = d.codigo?.trim() ?? "";
  if (!quienRefiereId && codigo) {
    const c = await db.query<{ propietario_id: string; codigo: string }>(
      `SELECT propietario_id, codigo FROM fid_codigos_referido
        WHERE tenant_id = $1 AND upper(codigo) = upper($2)`,
      [tenantId, codigo]
    );
    if (c.rowCount === 0) {
      return { referidoId: null, estado: "rechazado", motivo: "ese código no existe en la clínica" };
    }
    quienRefiereId = c.rows[0].propietario_id;
    codigo = c.rows[0].codigo;
  }
  if (!quienRefiereId) {
    return { referidoId: null, estado: "rechazado", motivo: "falta el código o el cliente que refirió" };
  }
  if (!codigo) codigo = await codigoDe(db, tenantId, quienRefiereId);

  if (quienRefiereId === d.referidoId) {
    return { referidoId: null, estado: "rechazado", motivo: "nadie se refiere a sí mismo" };
  }

  // ¿EL REFERIDO ES NUEVO DE VERDAD? Lo decide el historial, no la fecha
  // de registro: un cliente con atenciones o cuentas anteriores no es
  // nuevo aunque la ficha se haya creado hoy.
  const historia = await db.query<{ cuentas: number; atenciones: number }>(
    `SELECT (SELECT count(*) FROM vta_cuentas cu
              WHERE cu.tenant_id = $1 AND cu.propietario_id = $2 AND cu.estado = 'cobrada')::int AS cuentas,
            (SELECT count(*) FROM atenciones a
               JOIN pacientes pa ON pa.id = a.paciente_id
              WHERE a.tenant_id = $1 AND pa.propietario_id = $2 AND a.estado = 'cerrada')::int AS atenciones`,
    [tenantId, d.referidoId]
  );
  if (historia.rows[0].cuentas > 0 || historia.rows[0].atenciones > 0) {
    return {
      referidoId: null,
      estado: "rechazado",
      motivo: "ese cliente ya tenía historia en la clínica: no es un cliente nuevo",
    };
  }

  if (cfg.rechazarMismoContacto) {
    const mismo = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n
         FROM propietarios a, propietarios b
        WHERE a.id = $2 AND b.id = $3 AND a.tenant_id = $1 AND b.tenant_id = $1
          AND (
            (a.telefono IS NOT NULL AND a.telefono <> '' AND a.telefono = b.telefono)
            OR (a.email IS NOT NULL AND a.email <> '' AND lower(a.email) = lower(b.email))
            OR (a.direccion IS NOT NULL AND a.direccion <> '' AND a.direccion = b.direccion)
          )`,
      [tenantId, d.referidoId, quienRefiereId]
    );
    if (mismo.rows[0].n > 0) {
      return {
        referidoId: null,
        estado: "rechazado",
        motivo: "los dos clientes comparten teléfono, correo o dirección",
      };
    }
  }

  // EL TOPE ANUAL, contado sobre los PREMIADOS de los últimos 12 meses:
  // los pendientes no cuentan, porque todavía no costaron nada.
  const premiados = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM fid_referidos
      WHERE tenant_id = $1 AND quien_refiere_id = $2 AND estado = 'premiado'
        AND premiado_en > now() - INTERVAL '12 months'`,
    [tenantId, quienRefiereId]
  );
  if (premiados.rows[0].n >= cfg.topeAnual) {
    return {
      referidoId: null,
      estado: "rechazado",
      motivo: `ese cliente ya tiene ${premiados.rows[0].n} referidos premiados en los últimos 12 meses (el tope es ${cfg.topeAnual})`,
    };
  }

  const hoy = await hoyEnLaClinica(db, tenantId);
  const hasta = sumar(hoy, cfg.diasParaCalificar);

  // LA VERSIÓN SE GUARDA AL REGISTRAR, y es lo único que hace que la
  // promesa sobreviva a un cambio de programa (punto 15): la
  // calificación —que puede ocurrir 90 días después— lee el beneficio
  // de esta versión y no de la configuración de ese día.
  const { versionVigente } = await import("./programaVersiones");
  const version = await versionVigente(db, tenantId);

  const r = await db.query<{ id: string }>(
    `INSERT INTO fid_referidos
       (tenant_id, quien_refiere_id, referido_id, codigo, califica_hasta, version_id)
     VALUES ($1,$2,$3,$4,$5::date,$6)
     ON CONFLICT (tenant_id, referido_id) DO NOTHING
     RETURNING id`,
    [tenantId, quienRefiereId, d.referidoId, codigo, hasta, version.id]
  );
  if (r.rowCount === 0) {
    return {
      referidoId: null,
      estado: "rechazado",
      motivo: "ese cliente ya está registrado como referido de alguien",
    };
  }

  const nombre = await db.query<{ nombre: string }>(`SELECT nombre FROM propietarios WHERE id = $1`, [
    quienRefiereId,
  ]);

  await registrarInteraccion(db, {
    tenantId,
    propietarioId: d.referidoId,
    tipo: "cliente_referido",
    nota: `Llegó con el código ${codigo} de ${nombre.rows[0]?.nombre ?? "otro cliente"}`,
    origenTabla: "fid_referidos",
    origenId: r.rows[0].id,
    personaId,
  }).catch(() => {});

  return {
    referidoId: r.rows[0].id,
    estado: "pendiente",
    quienRefiere: nombre.rows[0]?.nombre,
  };
}

function sumar(iso: string, dias: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

// =====================================================================
// LA CALIFICACIÓN Y EL OTORGAMIENTO (§B4)
// =====================================================================

export interface ResultadoOtorgamiento {
  premiados: number;
  vencidos: number;
  beneficios: number;
}

/**
 * Califica los referidos que ya cumplieron y otorga los dos beneficios.
 *
 * LA CONDICIÓN ES «PRIMERA VISITA PAGADA», con monto mínimo opcional y
 * dentro del plazo. «Pagada» es una cuenta COBRADA: una cuenta abierta
 * no es una visita pagada, y una atención cerrada sin cobrar tampoco.
 *
 * ES IDEMPOTENTE: el estado pasa a `premiado` y la consulta solo mira
 * `calificado` y `pendiente`. Correrlo dos veces no otorga dos veces, y
 * además `UNIQUE (tenant_id, referido_id)` lo garantiza desde la base.
 */
export async function calificarYOtorgar(
  db: PoolClient,
  tenantId: string
): Promise<ResultadoOtorgamiento> {
  const cfg = await configuracion(db, tenantId);
  if (!cfg.activo) return { premiados: 0, vencidos: 0, beneficios: 0 };

  const hoy = await hoyEnLaClinica(db, tenantId);

  // 1. LOS QUE VENCIERON SIN CALIFICAR.
  const vencidos = await db.query(
    `UPDATE fid_referidos
        SET estado = 'vencido'
      WHERE tenant_id = $1 AND estado = 'pendiente' AND califica_hasta < $2::date`,
    [tenantId, hoy]
  );

  // 2. LOS QUE CUMPLIERON.
  //
  // EL MONTO MÍNIMO SALE DE LA VERSIÓN DEL REFERIDO, no de la
  // configuración de hoy (punto 15): si la clínica subió el mínimo de
  // ₡0 a ₡20 000 el mes pasado, el referido que entró antes califica con
  // lo que se le pidió entonces. Por eso el filtro compara contra
  // `v.monto_minimo` y no contra un parámetro, y por eso hay un
  // `COALESCE` a la configuración: un referido sin versión —solo los
  // anteriores a la migración 244, si alguno quedó— sigue usándola.
  const candidatos = await db.query<{
    id: string;
    quien_refiere_id: string;
    referido_id: string;
    cobro_id: string;
    total: string;
    version_id: string | null;
    vence_dias: number;
  }>(
    `SELECT r.id, r.quien_refiere_id, r.referido_id, co.id AS cobro_id, co.total::text,
            r.version_id,
            COALESCE(v.beneficio_vence_dias, $3::int) AS vence_dias
       FROM fid_referidos r
       JOIN vta_cuentas cu ON cu.propietario_id = r.referido_id AND cu.tenant_id = r.tenant_id
       JOIN vta_cobros co ON co.cuenta_id = cu.id AND co.anulado_en IS NULL AND co.estado = 'aplicado'
       LEFT JOIN fid_programa_versiones v ON v.id = r.version_id
      WHERE r.tenant_id = $1
        AND r.estado = 'pendiente'
        AND co.creado_en::date <= r.califica_hasta
        AND (COALESCE(v.monto_minimo, $2::numeric) IS NULL
             OR co.total >= COALESCE(v.monto_minimo, $2::numeric))
      ORDER BY co.creado_en`,
    [tenantId, cfg.montoMinimo, cfg.beneficioVenceDias]
  );

  // Un referido puede tener varios cobros: el que califica es el primero.
  const yaVistos = new Set<string>();
  let premiados = 0;
  let beneficios = 0;

  for (const c of candidatos.rows) {
    if (yaVistos.has(c.id)) continue;
    yaVistos.add(c.id);

    await db.query(
      `UPDATE fid_referidos
          SET estado = 'premiado', calificado_en = now(), premiado_en = now(), cobro_id = $2
        WHERE id = $1 AND estado = 'pendiente'`,
      [c.id, c.cobro_id]
    );
    premiados += 1;

    // LA LÍNEA DE NEGOCIO DE LA COMPRA QUE CALIFICÓ decide qué regla
    // aplica (punto 15.3): grooming → un grooming gratis, clínica →
    // descuento. Si el cobro no permite decidir una línea —una cuenta
    // con cargos sueltos sin servicio ni producto—, `lineaDeLaVenta`
    // devuelve null y gana la regla por defecto.
    const linea = await lineaDeLaVenta(db, tenantId, c.cobro_id);
    const versionId = c.version_id;

    for (const rol of ["refiere", "referido"] as const) {
      const propietarioId = rol === "refiere" ? c.quien_refiere_id : c.referido_id;
      const resuelto = versionId
        ? await beneficioSegunLinea(db, { tenantId, versionId, rol, lineaNegocio: linea })
        : {
            // SIN VERSIÓN, la configuración de hoy. Es el camino de los
            // referidos anteriores a la migración 244.
            beneficio: rol === "refiere" ? cfg.beneficioRefiere : cfg.beneficioReferido,
            deLaLinea: false,
          };

      beneficios += await otorgar(db, tenantId, {
        referidoId: c.id,
        propietarioId,
        rol,
        beneficio: resuelto.beneficio,
        venceDias: Number(c.vence_dias),
        versionId,
        lineaOrigen: linea,
      });
    }
  }

  return { premiados, vencidos: vencidos.rowCount ?? 0, beneficios };
}

/**
 * Otorga un beneficio. Devuelve 1 si otorgó algo, 0 si el tipo era
 * `ninguno`.
 *
 * EL CRÉDITO SE MATERIALIZA EN `vta_anticipos` y el beneficio guarda el
 * puntero. Los otros tipos quedan como derecho pendiente: no son plata,
 * son una promesa sobre un cobro futuro, y la caja los aplica al cobrar.
 */
async function otorgar(
  db: PoolClient,
  tenantId: string,
  d: {
    referidoId: string;
    propietarioId: string;
    rol: "refiere" | "referido";
    beneficio: Beneficio;
    venceDias: number;
    versionId?: string | null;
    lineaOrigen?: string | null;
  }
): Promise<number> {
  if (d.beneficio.tipo === "ninguno") return 0;
  const vence = sumar(await hoyEnLaClinica(db, tenantId), d.venceDias);

  let anticipoId: string | null = null;
  if (d.beneficio.tipo === "credito") {
    const a = await db.query<{ id: string }>(
      `INSERT INTO vta_anticipos (tenant_id, propietario_id, motivo, monto, estado, vence_en)
       VALUES ($1,$2,$3,$4,'disponible',$5::date) RETURNING id`,
      [
        tenantId,
        d.propietarioId,
        d.rol === "refiere" ? "Beneficio por referir a un cliente" : "Beneficio de bienvenida por referido",
        d.beneficio.monto ?? 0,
        vence,
      ]
    );
    anticipoId = a.rows[0].id;
  }

  await db.query(
    `INSERT INTO fid_beneficios
       (tenant_id, propietario_id, referido_id, rol, tipo, monto, porcentaje, servicio_id,
        linea_negocio, anticipo_id, vence_en,
        version_id, detalle, linea_origen, producto_id, unidades, aportado_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::date,$12,$13::jsonb,$14,$15,$16,$17)`,
    [
      tenantId,
      d.propietarioId,
      d.referidoId,
      d.rol,
      d.beneficio.tipo,
      d.beneficio.monto ?? null,
      d.beneficio.porcentaje ?? null,
      d.beneficio.servicioId ?? null,
      d.beneficio.lineaNegocio ?? null,
      anticipoId,
      vence,
      d.versionId ?? null,
      // EL BENEFICIO COMPLETO, CONGELADO. Las columnas sueltas de arriba
      // no tienen dónde guardar el tope en colones ni la protección de
      // margen, y la caja los necesita para no regalar más de lo
      // prometido. Se guarda la promesa, no un puntero a la regla: si la
      // regla cambia de versión, este beneficio ya está otorgado.
      JSON.stringify(d.beneficio),
      d.lineaOrigen ?? null,
      d.beneficio.productoId ?? null,
      d.beneficio.unidades ?? null,
      d.beneficio.aportadoPor ?? "clinica",
    ]
  );

  await registrarInteraccion(db, {
    tenantId,
    propietarioId: d.propietarioId,
    tipo: "beneficio_otorgado",
    nota: `${textoDeBeneficio(d.beneficio)} (vence el ${vence})`,
    origenTabla: "fid_beneficios",
    origenId: d.referidoId,
  }).catch(() => {});

  return 1;
}

/** Los beneficios pendientes de un cliente, para que la caja los aplique. */
export async function beneficiosPendientes(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<
  Array<{
    id: string;
    tipo: string;
    monto: number | null;
    porcentaje: number | null;
    servicioId: string | null;
    servicio: string | null;
    venceEn: string | null;
    texto: string;
    /** La promesa completa, con sus límites. NULL en los de antes del 244. */
    detalle: BeneficioCompleto | null;
    producto: string | null;
    unidades: number | null;
  }>
> {
  const hoy = await hoyEnLaClinica(db, tenantId);
  const r = await db.query<{
    id: string;
    tipo: string;
    monto: string | null;
    porcentaje: string | null;
    servicio_id: string | null;
    servicio: string | null;
    vence_en: string | null;
    detalle: BeneficioCompleto | null;
    producto: string | null;
    unidades: string | null;
  }>(
    `SELECT b.id, b.tipo, b.monto::text, b.porcentaje::text, b.servicio_id,
            s.nombre AS servicio, b.vence_en::text, b.detalle,
            pr.nombre AS producto, b.unidades::text
       FROM fid_beneficios b
       LEFT JOIN inv_servicios s ON s.id = b.servicio_id
       LEFT JOIN inv_productos pr ON pr.id = b.producto_id
      WHERE b.tenant_id = $1 AND b.propietario_id = $2 AND b.estado = 'pendiente'
        AND (b.vence_en IS NULL OR b.vence_en >= $3::date)
        -- EL CRÉDITO NO SE LISTA ACÁ: vive en el saldo a favor y la caja
        -- lo aplica como «anticipo». Listarlo también acá haría que el
        -- cajero crea que son dos beneficios distintos.
        AND b.tipo <> 'credito'
      ORDER BY b.vence_en NULLS LAST`,
    [tenantId, propietarioId, hoy]
  );
  return r.rows.map((f) => ({
    id: f.id,
    tipo: f.tipo,
    monto: f.monto === null ? null : Number(f.monto),
    porcentaje: f.porcentaje === null ? null : Number(f.porcentaje),
    servicioId: f.servicio_id,
    servicio: f.servicio,
    venceEn: f.vence_en,
    detalle: f.detalle,
    producto: f.producto,
    unidades: f.unidades === null ? null : Number(f.unidades),
    texto:
      f.tipo === "descuento"
        // EL PORCENTAJE SE FORMATEA: Postgres devuelve «10.00» y la
        // pantalla mostraba «10.00 % de descuento». Un porcentaje con
        // dos decimales que siempre son cero es ruido.
        //
        // Y EL TOPE SE DICE: el cajero tiene que poder explicarle al
        // cliente por qué el 20 % le descontó ₡10 000 y no ₡14 000.
        ? `${Number(f.porcentaje)} % de descuento` +
          (f.detalle?.topeColones
            ? ` (hasta ₡${Math.round(f.detalle.topeColones).toLocaleString("es-CR")})`
            : "")
        : f.tipo === "servicio_gratis"
          ? `${f.servicio ?? "un servicio"} de regalo` +
            (f.detalle?.valorMaximo
              ? ` (hasta ₡${Math.round(f.detalle.valorMaximo).toLocaleString("es-CR")})`
              : "")
          : f.tipo === "producto_gratis"
            ? `${Number(f.unidades ?? 1)} × ${f.producto ?? "un producto"} de regalo`
            : "una sesión extra en su paquete",
  }));
}

export async function marcarBeneficioAplicado(
  db: PoolClient,
  tenantId: string,
  beneficioId: string,
  cargoId: string | null,
  // CUANTO COSTO DE VERDAD (migracion 205). No se puede derivar del
  // porcentaje —el 10 % de que depende de la linea— ni del descuento del
  // cargo —una linea puede llevar el beneficio mas otro descuento—, asi
  // que lo escribe quien lo aplica. Sin esto, el tablero del 15a no
  // puede decir lo que la clinica resigno.
  montoAplicado?: number
): Promise<void> {
  const r = await db.query<{ propietario_id: string; tipo: string }>(
    `UPDATE fid_beneficios
        SET estado = 'aplicado', aplicado_en = now(), cargo_id = $3,
            monto_aplicado = $4::numeric
      WHERE id = $1 AND tenant_id = $2 AND estado = 'pendiente'
      RETURNING propietario_id, tipo`,
    [beneficioId, tenantId, cargoId, montoAplicado ?? null]
  );
  if (r.rowCount === 0) {
    throw new ReferidoInvalido("Ese beneficio ya se aplicó o venció.");
  }
  await registrarInteraccion(db, {
    tenantId,
    propietarioId: r.rows[0].propietario_id,
    tipo: "beneficio_aplicado",
    nota: `Se aplicó su beneficio de referido (${r.rows[0].tipo})`,
    origenTabla: "fid_beneficios",
    origenId: beneficioId,
  }).catch(() => {});
}

/** Vence los beneficios y los créditos que llegaron a su fecha. */
export async function vencerBeneficios(
  db: PoolClient,
  tenantId: string
): Promise<{ beneficios: number; creditos: number }> {
  const hoy = await hoyEnLaClinica(db, tenantId);
  const b = await db.query(
    `UPDATE fid_beneficios SET estado = 'vencido'
      WHERE tenant_id = $1 AND estado = 'pendiente' AND vence_en < $2::date`,
    [tenantId, hoy]
  );
  // EL CRÉDITO VENCIDO SE MARCA EN `vta_anticipos`, que es donde vive el
  // saldo: si solo se marcara el beneficio, la caja seguiría viendo el
  // saldo a favor y lo aplicaría.
  const c = await db.query(
    `UPDATE vta_anticipos SET estado = 'vencido'
      WHERE tenant_id = $1 AND estado = 'disponible'
        AND vence_en IS NOT NULL AND vence_en < $2::date
        AND monto > aplicado`,
    [tenantId, hoy]
  );
  return { beneficios: b.rowCount ?? 0, creditos: c.rowCount ?? 0 };
}

// =====================================================================
// LOS REPORTES (§B5)
// =====================================================================

export interface Embajador {
  propietarioId: string;
  cliente: string;
  codigo: string | null;
  referidos: number;
  premiados: number;
  pendientes: number;
  /** Lo que los referidos de esta persona facturaron en 12 meses. */
  generado: number;
  lectura: string;
}

export async function embajadores(
  db: PoolClient,
  tenantId: string,
  limite = 50
): Promise<Embajador[]> {
  const r = await db.query<{
    propietario_id: string;
    cliente: string;
    codigo: string | null;
    referidos: number;
    premiados: number;
    pendientes: number;
    generado: string;
  }>(
    `SELECT r.quien_refiere_id AS propietario_id,
            p.nombre AS cliente,
            (SELECT c.codigo FROM fid_codigos_referido c
              WHERE c.propietario_id = r.quien_refiere_id AND c.tenant_id = $1) AS codigo,
            count(*)::int AS referidos,
            count(*) FILTER (WHERE r.estado = 'premiado')::int AS premiados,
            count(*) FILTER (WHERE r.estado = 'pendiente')::int AS pendientes,
            COALESCE((
              SELECT sum(co.total)
                FROM vta_cuentas cu
                JOIN vta_cobros co ON co.cuenta_id = cu.id
               WHERE cu.tenant_id = $1
                 AND co.anulado_en IS NULL AND co.estado = 'aplicado'
                 AND co.creado_en > now() - INTERVAL '12 months'
                 AND cu.propietario_id IN (
                   SELECT r2.referido_id FROM fid_referidos r2
                    WHERE r2.tenant_id = $1 AND r2.quien_refiere_id = r.quien_refiere_id
                 )
            ), 0)::numeric(14,2)::text AS generado
       FROM fid_referidos r
       JOIN propietarios p ON p.id = r.quien_refiere_id
      WHERE r.tenant_id = $1
      GROUP BY r.quien_refiere_id, p.nombre
      ORDER BY 7 DESC, 5 DESC
      LIMIT $2`,
    [tenantId, limite]
  );
  return r.rows.map((f) => ({
    propietarioId: f.propietario_id,
    cliente: f.cliente,
    codigo: f.codigo,
    referidos: f.referidos,
    premiados: f.premiados,
    pendientes: f.pendientes,
    generado: Number(f.generado),
    lectura:
      `${f.cliente} trajo ${f.referidos} cliente(s)` +
      (Number(f.generado) > 0
        ? ` que suman ₡${Math.round(Number(f.generado)).toLocaleString("es-CR")} en 12 meses`
        : " que todavía no facturaron"),
  }));
}

export interface ReporteReferidos {
  registrados: number;
  calificados: number;
  premiados: number;
  vencidos: number;
  rechazados: number;
  conversionPct: number | null;
  /** Lo que costó el programa: beneficios otorgados y usados. */
  costoOtorgado: number;
  costoUsado: number;
  /** Lo que los referidos facturaron. */
  ingresoGenerado: number;
  lectura: string;
  /** Posible abuso: muchos referidos en poco tiempo, o de una sola visita. */
  alertas: Array<{ cliente: string; motivo: string }>;
}

export async function reporte(db: PoolClient, tenantId: string): Promise<ReporteReferidos> {
  const e = await db.query<{
    registrados: number;
    calificados: number;
    premiados: number;
    vencidos: number;
    rechazados: number;
  }>(
    `SELECT count(*)::int AS registrados,
            count(*) FILTER (WHERE estado IN ('calificado', 'premiado'))::int AS calificados,
            count(*) FILTER (WHERE estado = 'premiado')::int AS premiados,
            count(*) FILTER (WHERE estado = 'vencido')::int AS vencidos,
            count(*) FILTER (WHERE estado = 'rechazado')::int AS rechazados
       FROM fid_referidos WHERE tenant_id = $1`,
    [tenantId]
  );
  // EL COSTO, DE UNA SOLA FUENTE (revision de la tarde del 2026-11-30).
  // Lo que habia aca contaba SOLO los beneficios de tipo `credito` por
  // su monto nominal: un beneficio del 20 % de descuento figuraba como
  // costo cero, otorgado y usado. Y el tablero del 15a tenia su propia
  // cuenta. Ahora las dos pantallas leen `costoDeBeneficios`.
  const { costoDeBeneficios } = await import("./costoDeBeneficios");
  const costoReferidos = (
    await costoDeBeneficios(db, tenantId, { desde: "1900-01-01", hasta: "2999-12-31" })
  ).referidos;
  const costos = {
    rows: [
      {
        // OTORGADO EN MONEDA solo se puede decir de los creditos: el 20 %
        // de un servicio todavia no elegido no tiene monto. Por eso el
        // nominal sigue saliendo de los creditos y el costo REAL sale de
        // lo aplicado.
        otorgado: (
          await db.query<{ t: string }>(
            `SELECT COALESCE(sum(b.monto) FILTER (WHERE b.tipo = 'credito'), 0)
                      ::numeric(14,2)::text AS t
               FROM fid_beneficios b
              WHERE b.tenant_id = $1 AND b.rol IN ('refiere', 'referido')`,
            [tenantId]
          )
        ).rows[0].t,
        usado: costoReferidos.costoAplicado.toFixed(2),
      },
    ],
  };
  const ingreso = await db.query<{ total: string }>(
    `SELECT COALESCE(sum(co.total), 0)::numeric(14,2)::text AS total
       FROM fid_referidos r
       JOIN vta_cuentas cu ON cu.propietario_id = r.referido_id AND cu.tenant_id = r.tenant_id
       JOIN vta_cobros co ON co.cuenta_id = cu.id AND co.anulado_en IS NULL AND co.estado = 'aplicado'
      WHERE r.tenant_id = $1`,
    [tenantId]
  );

  const topeAbuso = await politicaNumero(db, tenantId, "referidos.alerta_abuso_mes").catch(() => 5);
  const alertas = await db.query<{ cliente: string; motivo: string }>(
    `SELECT p.nombre AS cliente,
            'trajo ' || count(*)::text || ' referidos en 30 días' AS motivo
       FROM fid_referidos r
       JOIN propietarios p ON p.id = r.quien_refiere_id
      WHERE r.tenant_id = $1 AND r.registrado_en > now() - INTERVAL '30 days'
      GROUP BY p.nombre
     HAVING count(*) > $2::int
      UNION ALL
     SELECT p.nombre AS cliente,
            'sus referidos vinieron una sola vez' AS motivo
       FROM fid_referidos r
       JOIN propietarios p ON p.id = r.quien_refiere_id
      WHERE r.tenant_id = $1 AND r.estado = 'premiado'
      GROUP BY p.nombre
     HAVING count(*) >= 3 AND sum((
       SELECT count(*) FROM vta_cuentas cu
        WHERE cu.propietario_id = r.referido_id AND cu.estado = 'cobrada'
     )) <= count(*)`,
    [tenantId, topeAbuso]
  );

  const n = e.rows[0];
  const otorgado = Number(costos.rows[0].otorgado);
  const generado = Number(ingreso.rows[0].total);
  return {
    registrados: n.registrados,
    calificados: n.calificados,
    premiados: n.premiados,
    vencidos: n.vencidos,
    rechazados: n.rechazados,
    conversionPct:
      n.registrados > 0 ? Math.round((n.premiados / n.registrados) * 1000) / 10 : null,
    costoOtorgado: otorgado,
    costoUsado: Number(costos.rows[0].usado),
    ingresoGenerado: generado,
    lectura:
      n.registrados === 0
        ? "Todavía no hay referidos registrados."
        : `${n.premiados} de ${n.registrados} referidos llegaron a premiarse. ` +
          `El programa otorgó ₡${Math.round(otorgado).toLocaleString("es-CR")} en créditos y los ` +
          `referidos facturaron ₡${Math.round(generado).toLocaleString("es-CR")}.`,
    alertas: alertas.rows,
  };
}

/** Los referidos de un cliente, para su ficha. */
export async function referidosDe(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<
  Array<{ id: string; cliente: string; estado: string; registradoEn: string; calificaHasta: string }>
> {
  const r = await db.query<{
    id: string;
    cliente: string;
    estado: string;
    registrado_en: string;
    califica_hasta: string;
  }>(
    `SELECT r.id, p.nombre AS cliente, r.estado, r.registrado_en::text, r.califica_hasta::text
       FROM fid_referidos r
       JOIN propietarios p ON p.id = r.referido_id
      WHERE r.tenant_id = $1 AND r.quien_refiere_id = $2
      ORDER BY r.registrado_en DESC`,
    [tenantId, propietarioId]
  );
  return r.rows.map((f) => ({
    id: f.id,
    cliente: f.cliente,
    estado: f.estado,
    registradoEn: f.registrado_en,
    calificaHasta: f.califica_hasta,
  }));
}
