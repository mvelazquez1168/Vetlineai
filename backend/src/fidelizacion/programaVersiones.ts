import { PoolClient } from "pg";
import { ConfigReferidos, configuracion } from "./referidos";
import {
  BeneficioCompleto,
  BeneficioInvalido,
  validarBeneficio,
} from "./beneficioDeReferido";

// ---------------------------------------------------------------------
// LAS VERSIONES DEL PROGRAMA DE REFERIDOS — punto 15 de la cola
//
// ---------------------------------------------------------------------
// POR QUÉ UNA VERSIÓN, Y NO UN CAMPO DE FECHA
// ---------------------------------------------------------------------
//
// Un referido tarda hasta 90 días en calificar. En ese plazo la clínica
// puede cambiar el programa, y el que entró con la promesa vieja tiene
// que cobrarla: lo que se le dijo cuando dio su nombre, no lo que dice
// la pantalla el día que vuelve.
//
// Eso **no** se puede resolver guardando la fecha del cambio: habría que
// reconstruir qué decía la configuración en marzo a partir de una fila
// que ya se sobrescribió. La versión es esa foto, guardada al momento.
//
// ---------------------------------------------------------------------
// CAMBIAR EL PROGRAMA CIERRA LA VERSIÓN Y ABRE OTRA
// ---------------------------------------------------------------------
//
// `fid_referidos_config` sigue siendo lo que la pantalla edita —es la
// configuración vigente, de una sola fila, sin `ORDER BY`—. Guardar
// compara lo nuevo con la foto de la versión vigente: si cambió algo que
// el referido pueda cobrar, se cierra la vigente y nace la siguiente.
//
// LO QUE NO ABRE VERSIÓN: el texto para compartir y el nombre. No son
// una promesa, son redacción. Si abrieran versión, corregir una coma en
// el mensaje de WhatsApp partiría el tablero en dos.
// ---------------------------------------------------------------------

export interface VersionDelPrograma {
  id: string;
  version: number;
  nombre: string | null;
  vigenteDesde: string;
  vigenteHasta: string | null;
  activo: boolean;
  condiciones: CondicionesDeLaVersion;
  reglas: ReglaDelPrograma[];
}

export interface CondicionesDeLaVersion {
  beneficioRefiere: BeneficioCompleto;
  beneficioReferido: BeneficioCompleto;
  montoMinimo: number | null;
  diasParaCalificar: number;
  beneficioVenceDias: number;
  topeAnual: number;
  rechazarMismoContacto: boolean;
}

export interface ReglaDelPrograma {
  id?: string;
  /** NULL = la regla por defecto de la versión. */
  lineaNegocio: string | null;
  rol: "refiere" | "referido";
  beneficio: BeneficioCompleto;
}

export function condicionesDe(c: ConfigReferidos): CondicionesDeLaVersion {
  return {
    beneficioRefiere: c.beneficioRefiere as BeneficioCompleto,
    beneficioReferido: c.beneficioReferido as BeneficioCompleto,
    montoMinimo: c.montoMinimo,
    diasParaCalificar: c.diasParaCalificar,
    beneficioVenceDias: c.beneficioVenceDias,
    topeAnual: c.topeAnual,
    rechazarMismoContacto: c.rechazarMismoContacto,
  };
}

/**
 * La versión vigente. Si la clínica no tiene ninguna, se le crea la 1
 * con su configuración de hoy.
 *
 * SE CREA AL LEER, no al configurar: una clínica que nunca abrió la
 * pantalla de referidos no tiene fila en `fid_referidos_config`, y el
 * primer referido que entre igual necesita una versión a la que atarse.
 * Sin esto, `fid_referidos.version_id` quedaría NULL justo para los
 * referidos de las clínicas que recién empiezan — las que más importan.
 */
export async function versionVigente(
  db: PoolClient,
  tenantId: string
): Promise<VersionDelPrograma> {
  const hay = await leerVigente(db, tenantId);
  if (hay) return hay;

  const cfg = await configuracion(db, tenantId);
  const cond = condicionesDe(cfg);
  const v = await db.query<{ id: string }>(
    `INSERT INTO fid_programa_versiones
       (tenant_id, version, nombre, activo, beneficio_refiere, beneficio_referido,
        monto_minimo, dias_para_calificar, beneficio_vence_dias, tope_anual,
        rechazar_mismo_contacto, texto_para_compartir)
     VALUES ($1, 1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (tenant_id, version) DO NOTHING
     RETURNING id`,
    [
      tenantId,
      "Versión 1",
      cfg.activo,
      JSON.stringify(cond.beneficioRefiere),
      JSON.stringify(cond.beneficioReferido),
      cond.montoMinimo,
      cond.diasParaCalificar,
      cond.beneficioVenceDias,
      cond.topeAnual,
      cond.rechazarMismoContacto,
      cfg.textoParaCompartir,
    ]
  );
  if (v.rowCount) {
    await escribirReglas(db, tenantId, v.rows[0].id, reglasPorDefecto(cond));
  }
  const ahora = await leerVigente(db, tenantId);
  if (!ahora) throw new Error("No se pudo abrir la versión 1 del programa de referidos.");
  return ahora;
}

async function leerVigente(
  db: PoolClient,
  tenantId: string
): Promise<VersionDelPrograma | null> {
  const r = await db.query(
    `SELECT * FROM fid_programa_versiones
      WHERE tenant_id = $1 AND vigente_hasta IS NULL`,
    [tenantId]
  );
  if (r.rowCount === 0) return null;
  return armar(db, tenantId, r.rows[0]);
}

async function armar(
  db: PoolClient,
  tenantId: string,
  f: Record<string, unknown>
): Promise<VersionDelPrograma> {
  const reglas = await reglasDe(db, tenantId, String(f.id));
  return {
    id: String(f.id),
    version: Number(f.version),
    nombre: (f.nombre as string | null) ?? null,
    vigenteDesde: new Date(f.vigente_desde as string).toISOString(),
    vigenteHasta: f.vigente_hasta ? new Date(f.vigente_hasta as string).toISOString() : null,
    activo: Boolean(f.activo),
    condiciones: {
      beneficioRefiere: f.beneficio_refiere as BeneficioCompleto,
      beneficioReferido: f.beneficio_referido as BeneficioCompleto,
      montoMinimo: f.monto_minimo === null ? null : Number(f.monto_minimo),
      diasParaCalificar: Number(f.dias_para_calificar),
      beneficioVenceDias: Number(f.beneficio_vence_dias),
      topeAnual: Number(f.tope_anual),
      rechazarMismoContacto: Boolean(f.rechazar_mismo_contacto),
    },
    reglas,
  };
}

export async function reglasDe(
  db: PoolClient,
  tenantId: string,
  versionId: string
): Promise<ReglaDelPrograma[]> {
  const r = await db.query<{
    id: string;
    linea_negocio: string | null;
    rol: "refiere" | "referido";
    beneficio: BeneficioCompleto;
  }>(
    `SELECT id, linea_negocio, rol, beneficio FROM fid_programa_reglas
      WHERE tenant_id = $1 AND version_id = $2
      ORDER BY linea_negocio NULLS FIRST, rol`,
    [tenantId, versionId]
  );
  return r.rows.map((f) => ({
    id: f.id,
    lineaNegocio: f.linea_negocio,
    rol: f.rol,
    beneficio: f.beneficio,
  }));
}

function reglasPorDefecto(c: CondicionesDeLaVersion): ReglaDelPrograma[] {
  return [
    { lineaNegocio: null, rol: "refiere", beneficio: c.beneficioRefiere },
    { lineaNegocio: null, rol: "referido", beneficio: c.beneficioReferido },
  ];
}

async function escribirReglas(
  db: PoolClient,
  tenantId: string,
  versionId: string,
  reglas: ReglaDelPrograma[]
): Promise<void> {
  for (const regla of reglas) {
    const limpio = validarBeneficio(regla.beneficio, nombreDeLaRegla(regla));
    await db.query(
      `INSERT INTO fid_programa_reglas (tenant_id, version_id, linea_negocio, rol, beneficio)
       VALUES ($1,$2,$3,$4,$5::jsonb)
       ON CONFLICT (version_id, linea_negocio, rol) DO UPDATE
         SET beneficio = EXCLUDED.beneficio`,
      [tenantId, versionId, regla.lineaNegocio, regla.rol, JSON.stringify(limpio)]
    );
  }
}

function nombreDeLaRegla(r: ReglaDelPrograma): string {
  const aQuien = r.rol === "refiere" ? "quien refiere" : "el referido";
  return r.lineaNegocio
    ? `La regla de ${r.lineaNegocio} para ${aQuien}`
    : `La regla por defecto para ${aQuien}`;
}

/**
 * ¿Hay que abrir una versión nueva?
 *
 * Compara lo que se va a guardar con la foto de la vigente. Las claves
 * se ordenan antes de comparar porque `JSON.stringify` respeta el orden
 * de inserción: sin ordenarlas, guardar el mismo beneficio con los
 * campos en otro orden abriría una versión que no cambia nada.
 */
export function cambiaLaPromesa(
  antes: CondicionesDeLaVersion,
  despues: CondicionesDeLaVersion,
  reglasAntes: ReglaDelPrograma[],
  reglasDespues: ReglaDelPrograma[]
): boolean {
  if (estable(antes) !== estable(despues)) return true;
  const clave = (r: ReglaDelPrograma) => `${r.lineaNegocio ?? ""}|${r.rol}`;
  const mapa = (rs: ReglaDelPrograma[]) =>
    estable(
      Object.fromEntries(
        rs
          .map((r) => [clave(r), r.beneficio] as const)
          .sort((a, b) => a[0].localeCompare(b[0]))
      )
    );
  return mapa(reglasAntes) !== mapa(reglasDespues);
}

function estable(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(estable).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${estable(o[k])}`)
    .join(",")}}`;
}

/**
 * Cierra la versión vigente y abre la siguiente con las condiciones y
 * las reglas que se le pasen.
 *
 * LA VIGENTE SE CIERRA PRIMERO, en la misma transacción: el índice
 * `fid_programa_una_vigente` no deja dos abiertas, así que si algo falla
 * en el medio no queda una clínica con dos promesas simultáneas — queda
 * con la vieja, que es el estado seguro.
 */
export async function abrirNuevaVersion(
  db: PoolClient,
  tenantId: string,
  personaId: string | null,
  datos: {
    nombre?: string | null;
    condiciones: CondicionesDeLaVersion;
    reglas: ReglaDelPrograma[];
    activo: boolean;
    textoParaCompartir: string | null;
  }
): Promise<VersionDelPrograma> {
  const vigente = await versionVigente(db, tenantId);

  await db.query(
    `UPDATE fid_programa_versiones SET vigente_hasta = now()
      WHERE id = $1 AND tenant_id = $2 AND vigente_hasta IS NULL`,
    [vigente.id, tenantId]
  );

  const siguiente = vigente.version + 1;
  const v = await db.query<{ id: string }>(
    `INSERT INTO fid_programa_versiones
       (tenant_id, version, nombre, activo, beneficio_refiere, beneficio_referido,
        monto_minimo, dias_para_calificar, beneficio_vence_dias, tope_anual,
        rechazar_mismo_contacto, texto_para_compartir, creado_por)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9,$10,$11,$12,$13)
     RETURNING id`,
    [
      tenantId,
      siguiente,
      datos.nombre ?? `Versión ${siguiente}`,
      datos.activo,
      JSON.stringify(datos.condiciones.beneficioRefiere),
      JSON.stringify(datos.condiciones.beneficioReferido),
      datos.condiciones.montoMinimo,
      datos.condiciones.diasParaCalificar,
      datos.condiciones.beneficioVenceDias,
      datos.condiciones.topeAnual,
      datos.condiciones.rechazarMismoContacto,
      datos.textoParaCompartir,
      personaId,
    ]
  );
  await escribirReglas(db, tenantId, v.rows[0].id, datos.reglas);
  const abierta = await leerVigente(db, tenantId);
  if (!abierta) throw new Error("No se pudo abrir la versión nueva del programa.");
  return abierta;
}

/**
 * Aplica un cambio del programa: abre una versión nueva, o corrige la
 * vigente **si todavía nadie entró con ella**.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ UNA VERSIÓN SIN REFERIDOS SE CORRIGE EN SU LUGAR
 * ---------------------------------------------------------------------
 *
 * La versión existe para proteger una promesa ya hecha. Si ningún
 * referido se registró con ella, no hay promesa que proteger: lo único
 * que se gana abriendo otra es un tablero con cinco versiones de un
 * programa que todavía se estaba configurando —el caso normal: se
 * guarda tres veces mientras se arma—, y comparar «año 1 contra año 2»
 * dejaría de poder leerse.
 *
 * EL CRITERIO ES «TIENE REFERIDOS», no «es reciente» ni «la abrió la
 * misma persona»: un referido registrado hace un minuto ya recibió su
 * promesa, y una versión de hace un año sin un solo referido no le
 * prometió nada a nadie.
 */
export async function aplicarCambioDePrograma(
  db: PoolClient,
  tenantId: string,
  personaId: string | null,
  datos: {
    nombre?: string | null;
    condiciones: CondicionesDeLaVersion;
    reglas: ReglaDelPrograma[];
    activo: boolean;
    textoParaCompartir: string | null;
  }
): Promise<{ version: VersionDelPrograma; abrioVersion: boolean }> {
  const vigente = await versionVigente(db, tenantId);

  const conReferidos = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM fid_referidos
      WHERE tenant_id = $1 AND version_id = $2`,
    [tenantId, vigente.id]
  );

  if (conReferidos.rows[0].n > 0) {
    const version = await abrirNuevaVersion(db, tenantId, personaId, datos);
    return { version, abrioVersion: true };
  }

  await db.query(
    `UPDATE fid_programa_versiones
        SET nombre = COALESCE($3, nombre),
            activo = $4,
            beneficio_refiere = $5::jsonb,
            beneficio_referido = $6::jsonb,
            monto_minimo = $7,
            dias_para_calificar = $8,
            beneficio_vence_dias = $9,
            tope_anual = $10,
            rechazar_mismo_contacto = $11,
            texto_para_compartir = $12
      WHERE id = $1 AND tenant_id = $2`,
    [
      vigente.id,
      tenantId,
      datos.nombre ?? null,
      datos.activo,
      JSON.stringify(datos.condiciones.beneficioRefiere),
      JSON.stringify(datos.condiciones.beneficioReferido),
      datos.condiciones.montoMinimo,
      datos.condiciones.diasParaCalificar,
      datos.condiciones.beneficioVenceDias,
      datos.condiciones.topeAnual,
      datos.condiciones.rechazarMismoContacto,
      datos.textoParaCompartir,
    ]
  );

  // LAS REGLAS QUE YA NO ESTÁN SE BORRAN. Sin esto, quitar la regla de
  // grooming de una versión sin referidos la dejaría viva y seguiría
  // eligiéndose.
  const claves = datos.reglas.map((r) => `${r.lineaNegocio ?? ""}|${r.rol}`);
  await db.query(
    `DELETE FROM fid_programa_reglas
      WHERE tenant_id = $1 AND version_id = $2
        AND (COALESCE(linea_negocio, '') || '|' || rol) <> ALL($3::text[])`,
    [tenantId, vigente.id, claves]
  );
  await escribirReglas(db, tenantId, vigente.id, datos.reglas);

  const actualizada = await leerVigente(db, tenantId);
  if (!actualizada) throw new Error("No se pudo leer la versión vigente del programa.");
  return { version: actualizada, abrioVersion: false };
}

/** Todas las versiones, de la más nueva a la más vieja. */
export async function versiones(
  db: PoolClient,
  tenantId: string
): Promise<VersionDelPrograma[]> {
  const r = await db.query(
    `SELECT * FROM fid_programa_versiones WHERE tenant_id = $1 ORDER BY version DESC`,
    [tenantId]
  );
  const salida: VersionDelPrograma[] = [];
  for (const f of r.rows) salida.push(await armar(db, tenantId, f));
  return salida;
}

/**
 * Guarda las reglas por línea de negocio.
 *
 * SIEMPRE ABRE VERSIÓN NUEVA si las reglas cambian: una regla es la
 * promesa. Cambiarla sobre la versión vigente le cambiaría el beneficio
 * a los referidos que ya están esperando calificar, que es exactamente
 * lo que este punto vino a impedir.
 */
export async function guardarReglas(
  db: PoolClient,
  tenantId: string,
  personaId: string | null,
  datos: { nombre?: string | null; reglas: ReglaDelPrograma[] }
): Promise<{ version: VersionDelPrograma; abrioVersion: boolean }> {
  const vigente = await versionVigente(db, tenantId);
  const cfg = await configuracion(db, tenantId);

  // LAS DOS POR DEFECTO SON OBLIGATORIAS: sin ellas, un referido cuya
  // línea no tenga regla se quedaría sin promesa. Si no vienen, se
  // conservan las de la versión vigente.
  const reglas = [...datos.reglas];
  for (const rol of ["refiere", "referido"] as const) {
    if (!reglas.some((r) => r.lineaNegocio === null && r.rol === rol)) {
      const previa = vigente.reglas.find((r) => r.lineaNegocio === null && r.rol === rol);
      reglas.push({
        lineaNegocio: null,
        rol,
        beneficio:
          previa?.beneficio ??
          (rol === "refiere"
            ? (cfg.beneficioRefiere as BeneficioCompleto)
            : (cfg.beneficioReferido as BeneficioCompleto)),
      });
    }
  }

  // Se validan ANTES de cerrar la versión vigente: una regla inválida no
  // tiene por qué dejar a la clínica sin programa.
  for (const r of reglas) validarBeneficio(r.beneficio, nombreDeLaRegla(r));

  if (!cambiaLaPromesa(vigente.condiciones, vigente.condiciones, vigente.reglas, reglas)) {
    return { version: vigente, abrioVersion: false };
  }

  // LAS REGLAS POR DEFECTO MANDAN SOBRE LA CONFIGURACIÓN. La fila de
  // `fid_referidos_config` es la que la pantalla del programa edita, y
  // tiene que seguir diciendo lo mismo que la regla por defecto: dos
  // lugares con la misma promesa y distinto contenido es el defecto que
  // la guía llama «una sola fuente».
  const porDefecto = (rol: "refiere" | "referido") =>
    reglas.find((r) => r.lineaNegocio === null && r.rol === rol)!.beneficio;
  const condiciones: CondicionesDeLaVersion = {
    ...vigente.condiciones,
    beneficioRefiere: porDefecto("refiere"),
    beneficioReferido: porDefecto("referido"),
  };

  const { version, abrioVersion } = await aplicarCambioDePrograma(db, tenantId, personaId, {
    nombre: datos.nombre ?? null,
    condiciones,
    reglas,
    activo: cfg.activo,
    textoParaCompartir: cfg.textoParaCompartir,
  });

  await db.query(
    `UPDATE fid_referidos_config
        SET beneficio_refiere = $2::jsonb, beneficio_referido = $3::jsonb,
            actualizado_por = $4, actualizado_en = now()
      WHERE tenant_id = $1`,
    [
      tenantId,
      JSON.stringify(condiciones.beneficioRefiere),
      JSON.stringify(condiciones.beneficioReferido),
      personaId,
    ]
  );

  // `abrioVersion` ES LO QUE DEVUELVE `aplicarCambioDePrograma`, y no un
  // `true` fijo: la pantalla avisa «se abrió la versión N» y decirlo
  // cuando en realidad se corrigió la vigente seria mentirle a quien
  // configura.
  return { version, abrioVersion };
}

export { BeneficioInvalido };
