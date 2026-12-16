import crypto from "crypto";
import fs from "fs";
import path from "path";
import { PoolClient } from "pg";
import { FilaLeida, normalizarNombre } from "./lectores";

// ---------------------------------------------------------------------
// ETAPA 2 DE LA MIGRACIÓN: el historial — prompt 21b.
//
// Seis años de Medicavet: 4 522 consultas y 49 005 líneas de venta, más
// las vacunas, los estudios y las recetas que salen de cruzar las dos
// cosas.
//
// ---------------------------------------------------------------------
// POR QUÉ EL CRUCE ES EL CORAZÓN DE ESTE GUION
// ---------------------------------------------------------------------
//
// Digital Vet no guarda vacunas. Guarda dos cosas a medias:
//
//   · la VENTA sabe qué producto y qué día, pero es del cliente — no
//     dice a cuál de sus tres mascotas se le aplicó;
//   · el EXPEDIENTE sabe la mascota y el día, pero lo dice en texto
//     libre, y a veces lo que dice es «pendiente: Vac Rabia», que es lo
//     contrario de una aplicación.
//
// Juntas alcanzan. Separadas, ninguna sirve. Y lo que importa es NO
// INVENTAR: una vacuna que el sistema dé por aplicada y no lo esté es
// una mascota sin proteger; una que falte, un recordatorio de más.
//
// Por eso cada aplicación queda con su `origen_dato` y su `confianza`,
// y las probables se revisan en la próxima visita en vez de darse por
// buenas.
//
// ---------------------------------------------------------------------
// LO QUE ESTE GUION NO HACE
// ---------------------------------------------------------------------
//
// · **No mueve inventario, no abre caja, no emite comprobantes.** Las
//   ventas importadas nacen cobradas y sin sesión de caja.
// · **No deja ninguna receta activa.** Todas en `historica`.
// · **No alimenta el libro de controlados.** Lo histórico es un
//   antecedente clínico; el registro legal del 19 empieza en Vetline.
// · **No genera recordatorios por vencimientos pasados.** Eso ya lo
//   garantiza el job —filtra por fecha futura— y se verifica.
// ---------------------------------------------------------------------

export type Modo = "ensayo" | "aplicado";

export interface ResumenEtapa2 {
  /**
   * Cuántos eventos del expediente se registraron —o se registrarían, en
   * ensayo— para que lo importado se VEA en la ficha del paciente.
   *
   * No es decorativo: la línea de tiempo se arma desde
   * `crm_interacciones`, así que sin estos eventos lo importado está en
   * la base y no aparece en ninguna pantalla. Ver el final de
   * `correrEtapa2`.
   */
  eventosDelExpediente?: number;
  consultas: {
    leidas: number;
    creadas: number;
    yaEstaban: number;
    porAnio: Record<string, number>;
    medicosMapeados: string[];
    medicosSinMapear: string[];
    conPlanDeTratamiento: number;
    patologiasPermanentes: number;
    /** Mascotas que no estaban en `pacientes.xls` y se crearon del expediente. */
    pacientesCreados: number;
    /** De esas, las que no se pudieron colgar de su dueño real. */
    pacientesSinDuenoReal: number;
  };
  ventas: {
    lineasLeidas: number;
    documentos: number;
    creadas: number;
    yaEstaban: number;
    sinCliente: number;
    itemsSinCatalogo: number;
    porMes: Record<string, number>;
  };
  aplicaciones: {
    confirmadas: number;
    probables: number;
    porAsignar: number;
    vacunas: number;
    desparasitaciones: number;
    vencimientosFuturos: number;
    /** De las «por asignar», las de clientes sin ninguna mascota cargada. */
    sinMascotaConocida: number;
    /** De las «por asignar», las que otra posterior del mismo tipo ya dejó atrás. */
    superadasPorUnaPosterior: number;
    /**
     * Las que NO se cargaron porque esa misma aplicación ya estaba: misma
     * mascota, mismo tipo, misma serie y la misma fecha. Antes del 15/12
     * entraban igual y eran 527 filas de más en Medicavet.
     */
    yaEstaban?: number;
  };
  estudios: {
    importados: number;
    porTipo: Record<string, number>;
    confirmados: number;
    porAsignar: number;
    conValores: number;
  };
  recetas: {
    textoGuardado: number;
    estructuradas: number;
    ligadasAlCatalogo: number;
  };
  itemsDeAplicacion: {
    detectados: number;
    validadosPorLaClinica: number;
  };
  /** Lo que hay que confirmar con la clínica. */
  senales: string[];
}

function vacio(): ResumenEtapa2 {
  return {
    consultas: {
      leidas: 0,
      creadas: 0,
      yaEstaban: 0,
      porAnio: {},
      medicosMapeados: [],
      medicosSinMapear: [],
      conPlanDeTratamiento: 0,
      patologiasPermanentes: 0,
      pacientesCreados: 0,
      pacientesSinDuenoReal: 0,
    },
    ventas: {
      lineasLeidas: 0,
      documentos: 0,
      creadas: 0,
      yaEstaban: 0,
      sinCliente: 0,
      itemsSinCatalogo: 0,
      porMes: {},
    },
    aplicaciones: {
      confirmadas: 0,
      probables: 0,
      porAsignar: 0,
      vacunas: 0,
      desparasitaciones: 0,
      vencimientosFuturos: 0,
      sinMascotaConocida: 0,
      superadasPorUnaPosterior: 0,
      yaEstaban: 0,
    },
    estudios: { importados: 0, porTipo: {}, confirmados: 0, porAsignar: 0, conValores: 0 },
    recetas: { textoGuardado: 0, estructuradas: 0, ligadasAlCatalogo: 0 },
    itemsDeAplicacion: { detectados: 0, validadosPorLaClinica: 0 },
    senales: [],
  };
}

function hashDeFila(fila: FilaLeida): string {
  return crypto.createHash("sha256").update(JSON.stringify(fila)).digest("hex");
}

/** La primera columna que exista de la lista. Los reportes cambian de nombre. */
function col(fila: FilaLeida, ...nombres: string[]): string {
  for (const n of nombres) {
    const clave = Object.keys(fila).find((k) => k.toLowerCase().trim() === n.toLowerCase());
    if (clave && fila[clave] !== undefined) return fila[clave];
  }
  return "";
}

function numero(crudo: string): number {
  const limpio = (crudo ?? "").replace(/[^\d,.-]/g, "").replace(/,/g, "");
  const n = Number(limpio);
  return Number.isFinite(n) ? n : 0;
}

export interface OpcionesEtapa2 {
  carpeta: string;
  tenantId: string;
  modo: Modo;
  loteId: string;
  personaId?: string | null;
}

// =====================================================================
// QUÉ ÍTEM ES UNA APLICACIÓN
// =====================================================================

/**
 * Las reglas de arranque para clasificar un ítem de venta.
 *
 * NO SON LA VERDAD: son una PROPUESTA que se escribe en
 * `mig_items_aplicacion` para que la clínica la corrija. Ninguna regla
 * sobre nombres de producto puede ser correcta para todas las clínicas,
 * y dejarla en el código la vuelve imposible de corregir sin un
 * despliegue.
 *
 * El orden importa: «VACUNA ANUAL CANINA (MULTIPLE + RABIA)» tiene que
 * caer en la regla de dos aplicaciones antes que en la de vacuna
 * simple.
 */
interface ReglaDeItem {
  patron: RegExp;
  tipo: "vacunacion" | "desparasitacion" | "estudio" | "medicamento";
  subtipo?: "interna" | "externa";
  aplicaciones?: number;
}

const REGLAS: ReglaDeItem[] = [
  // Las combinadas PRIMERO: son dos aplicaciones en una línea.
  { patron: /vacuna.*\b(multiple|m[uú]ltiple)\b.*\+.*rabia/i, tipo: "vacunacion", aplicaciones: 2 },
  { patron: /vacuna.*anual.*\(.*\+.*\)/i, tipo: "vacunacion", aplicaciones: 2 },

  { patron: /\bvacun/i, tipo: "vacunacion" },
  { patron: /\b(bordetella|tos de las perreras)\b/i, tipo: "vacunacion" },

  // Externos: pipetas, collares y los de administración oral que matan
  // pulgas y garrapatas.
  { patron: /\b(bravecto|nexgard|simparica|frontline|advantix|seresto|pipeta)\b/i,
    tipo: "desparasitacion", subtipo: "externa" },
  { patron: /\b(drontal|panacur|endogard|prazi|mebendazol|pamoato|ovistop)\b/i,
    tipo: "desparasitacion", subtipo: "interna" },
  { patron: /desparasit/i, tipo: "desparasitacion", subtipo: "interna" },

  { patron: /\b(hemograma|bioquimic|bioquímic|perfil|urianalisis|urian[aá]lisis|coprolog|citolog|biopsia|raspado)\b/i,
    tipo: "estudio" },
  { patron: /\b(ultrasonido|ecograf|radiograf|rayos\s*x|rx)\b/i, tipo: "estudio" },
  { patron: /\btest\b.*\b(parvo|giardia|felv|fiv|ehrlichia|distemper)\b/i, tipo: "estudio" },
  { patron: /\b(albeitar|vetlab|idexx)\b/i, tipo: "estudio" },
];

/** Normaliza el nombre del ítem para que la misma cosa sea la misma fila. */
export function normalizarItem(crudo: string): string {
  return normalizarNombre((crudo ?? "").replace(/^\d{3,5}\s+/, ""));
}

export function clasificarItem(nombre: string): ReglaDeItem | null {
  for (const r of REGLAS) {
    if (r.patron.test(nombre)) return r;
  }
  return null;
}

// =====================================================================
// EL TEXTO DEL EXPEDIENTE: QUÉ DICE QUE SE APLICÓ
// =====================================================================

/**
 * Las palabras que convierten una mención en una NO aplicación.
 *
 * Es la regla más importante de la extracción. «Pendiente: Vac Rabia»
 * y «Rabia aplicada» son la misma palabra con el sentido invertido, y
 * cargar la primera como aplicada deja a una mascota sin vacunar con
 * el sistema diciendo que está al día.
 *
 * Ante la duda, NO es una aplicación: la clínica puede agregar lo que
 * falte, pero no puede saber qué se cargó de más.
 */
const NO_ES_APLICACION =
  /\b(pendiente|pendientes|pr[oó]xim[ao]|próxima|recomend|refuerzo en|programar|agendar|falta|debe|citar|cuando|sugiero|indicar)\b/i;

export interface MencionDeAplicacion {
  tipo: "vacunacion" | "desparasitacion";
  texto: string;
  subtipo?: "interna" | "externa";
}

/**
 * Lo que el texto de una consulta dice sobre vacunas y desparasitación.
 *
 * SOLO CON REGLAS, a propósito en esta versión. El prompt admite usar
 * el modelo para lo que las reglas no alcancen, y el enganche está
 * previsto (`extractorDeTexto` en las opciones), pero el guion tiene
 * que poder correr —y dar un resultado honesto— sin gastar un centavo
 * de IA y sin depender de que el proveedor responda. Lo que las reglas
 * no entienden no se inventa: queda como «probable» o no queda.
 */
export function mencionesDelTexto(texto: string): MencionDeAplicacion[] {
  const limpio = (texto ?? "").trim();
  if (limpio === "") return [];

  const salida: MencionDeAplicacion[] = [];
  // Se mira FRASE POR FRASE: «Aplico multiple. Pendiente rabia» tiene
  // una aplicación y una que no lo es, y mirarlo entero perdería la
  // diferencia.
  for (const frase of limpio.split(/[.;\n]+/)) {
    const f = frase.trim();
    if (f === "") continue;
    if (NO_ES_APLICACION.test(f)) continue;
    if (/\bvacun/i.test(f)) salida.push({ tipo: "vacunacion", texto: f.slice(0, 200) });
    if (/desparasit|\b(bravecto|nexgard|drontal|pipeta)\b/i.test(f)) {
      salida.push({
        tipo: "desparasitacion",
        texto: f.slice(0, 200),
        subtipo: /\b(bravecto|nexgard|pipeta|collar)\b/i.test(f) ? "externa" : "interna",
      });
    }
  }
  return salida;
}

/**
 * El vencimiento siguiente según el tipo.
 *
 * Un año para la vacuna, tres meses para la desparasitación interna,
 * un mes para la externa. Son los plazos por omisión; el protocolo de
 * la clínica (`exp_protocolos_preventivos`) manda cuando existe, y por
 * eso esto se usa solo para lo importado, donde no hay protocolo que
 * consultar.
 */
export function vencimientoDe(
  tipo: "vacunacion" | "desparasitacion" | "limpieza_dental",
  subtipo: "interna" | "externa" | undefined,
  fecha: string,
  /**
   * Solo para la limpieza dental: cada cuántos meses se repite
   * (`recordatorios.meses_entre_limpiezas_dentales`, 12 por omisión).
   *
   * VA COMO PARÁMETRO Y NO SE LEE ACÁ porque esta función es pura: la
   * llaman la importación, la cola «por asignar» y los verificadores, y
   * una de ellas sin base de datos. Quien tiene el `db` lee la política.
   */
  mesesLimpieza = 12
): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  if (tipo === "vacunacion") d.setUTCFullYear(d.getUTCFullYear() + 1);
  else if (tipo === "limpieza_dental") d.setUTCMonth(d.getUTCMonth() + mesesLimpieza);
  else if (subtipo === "externa") d.setUTCMonth(d.getUTCMonth() + 1);
  else d.setUTCMonth(d.getUTCMonth() + 3);
  return d.toISOString().slice(0, 10);
}

// =====================================================================
// LECTURA DE LOS DOS ARCHIVOS
// =====================================================================

export { leerPlanilla as leerArchivo } from "./lectores";

