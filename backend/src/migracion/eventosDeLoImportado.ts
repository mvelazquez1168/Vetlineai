import { PoolClient } from "pg";
import { registrarInteraccion } from "../crm/interacciones";

// ---------------------------------------------------------------------
// LOS EVENTOS DE LO QUE SE IMPORTÓ
//
// ---------------------------------------------------------------------
// EL DEFECTO, CON EL CASO QUE LO ENCONTRÓ
// ---------------------------------------------------------------------
//
// 3 de diciembre de 2026, Medicavet en producción: el paciente Maylo
// (expediente 1015) tiene **50 preventivos** cargados por el 21b, y sus
// pestañas Vacunas y Desparasitaciones dicen «Nada registrado de este
// tipo». Medido en la base: 3 064 filas en `cuidados_preventivos` y
// **cero** interacciones de tipo `vacuna_aplicada` o `desparasitacion`.
//
// LA CAUSA es el modelo del expediente, y es correcta: la línea de
// tiempo —y las pestañas, que son la misma línea filtrada por tipo— se
// arma desde `crm_interacciones`, no desde las tablas clínicas. Cuando
// la clínica registra una vacuna desde la interfaz, el mismo código que
// la guarda registra el evento. La migración escribió las filas
// clínicas **sin pasar por ese punto**, así que el dato está y no se ve.
//
// ---------------------------------------------------------------------
// POR QUÉ SE RELLENA Y NO SE CAMBIA LA CONSULTA
// ---------------------------------------------------------------------
//
// La alternativa era que `lineaDeTiempo` leyera además las tablas
// clínicas con un `UNION`. Sería un segundo camino para lo mismo: dos
// formas de que un evento aparezca, que un día dicen cosas distintas
// —una respeta el filtro por médico y la otra no, una trae el lote y la
// otra no—. El evento es parte de guardar un preventivo; lo que faltó
// fue hacerlo, no leerlo de otro lado.
//
// SE REGISTRA POR `registrarInteraccion`, el mismo punto que usa la
// interfaz. Eso da tres cosas gratis:
//
//   · **Idempotencia**: la función tiene `ON CONFLICT (tipo,
//     origen_tabla, origen_id) DO NOTHING`, así que correr esto dos
//     veces no duplica nada.
//   · **El dueño se deduce** del paciente, igual que siempre.
//   · **No dispara ningún envío.** Registrar un evento no manda nada:
//     los avisos salen del job de notificaciones, que mira
//     `cuidados_preventivos` —ya cargados desde ayer— y respeta la
//     marca `migracion_en_curso` de la clínica.
//
// LA FECHA ES LA REAL, no la de hoy: `ocurridoEn` sale de la fila
// importada. Un evento con la fecha de la migración pondría cincuenta
// vacunas de ocho años en el mismo día.
// ---------------------------------------------------------------------

export interface ResumenEventos {
  /** Por tipo: cuántas filas importadas hay y cuántos eventos faltaban. */
  porTipo: Array<{ tipo: string; filas: number; creados: number; yaEstaban: number }>;
  /** Las filas que no se pudieron registrar, con el motivo. */
  sinPaciente: number;
}

/** Lo que hay que mirar para cada clase de fila importada. */
interface Fuente {
  /** El tipo de evento del catálogo `crm_tipos_evento`. */
  tipo: string;
  origenTabla: string;
  /** Qué pregunta trae las filas importadas sin su evento. */
  sql: string;
  resumen: (f: Record<string, unknown>) => string | null;
}

/**
 * Las cinco clases de fila que el 21b carga y que la línea de tiempo
 * muestra.
 *
 * NO ESTÁN LAS PATOLOGÍAS a propósito: `exp_problemas` no se lee desde
 * `crm_interacciones` sino directo, por `problemasDePaciente`, y ya se
 * ven en el Resumen del paciente. Inventarles un tipo de evento sería
 * agregar una segunda forma de mostrarlas.
 *
 * Cada consulta trae SOLO lo importado (`origen_sistema IS NOT NULL`) y
 * solo lo que todavía no tiene su evento. El `NOT EXISTS` no es una
 * optimización: es lo que hace que el informe diga cuántos faltaban de
 * verdad en vez de cuántas filas hay.
 */
const FUENTES: Fuente[] = [
  {
    tipo: "vacuna_aplicada",
    origenTabla: "cuidados_preventivos",
    sql: `SELECT cp.id, cp.paciente_id, cp.fecha_aplicacion AS ocurrido_en, cp.vacuna AS etiqueta
            FROM cuidados_preventivos cp
           WHERE cp.tenant_id = $1 AND cp.origen_sistema IS NOT NULL
             AND cp.tipo = 'vacunacion'
             AND cp.paciente_id IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM crm_interacciones i
                              WHERE i.tipo = 'vacuna_aplicada'
                                AND i.origen_tabla = 'cuidados_preventivos'
                                AND i.origen_id = cp.id)`,
    resumen: (f) => (f.etiqueta as string | null) ?? "Vacuna",
  },
  {
    tipo: "desparasitacion",
    origenTabla: "cuidados_preventivos",
    sql: `SELECT cp.id, cp.paciente_id, cp.fecha_aplicacion AS ocurrido_en,
                 cp.producto_desparasitacion AS etiqueta
            FROM cuidados_preventivos cp
           WHERE cp.tenant_id = $1 AND cp.origen_sistema IS NOT NULL
             AND cp.tipo = 'desparasitacion'
             AND cp.paciente_id IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM crm_interacciones i
                              WHERE i.tipo = 'desparasitacion'
                                AND i.origen_tabla = 'cuidados_preventivos'
                                AND i.origen_id = cp.id)`,
    resumen: (f) => (f.etiqueta as string | null) ?? "Desparasitación",
  },
  {
    tipo: "atencion_cerrada",
    origenTabla: "atenciones",
    sql: `SELECT a.id, a.paciente_id, a.creado_en AS ocurrido_en,
                 left(COALESCE(a.motivo_consulta, a.nota_medica, 'Consulta'), 120) AS etiqueta
            FROM atenciones a
           WHERE a.tenant_id = $1 AND a.origen_sistema IS NOT NULL
             AND a.paciente_id IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM crm_interacciones i
                              WHERE i.tipo = 'atencion_cerrada'
                                AND i.origen_tabla = 'atenciones'
                                AND i.origen_id = a.id)`,
    resumen: (f) => (f.etiqueta as string | null) ?? "Consulta",
  },
  {
    tipo: "estudio_laboratorio",
    origenTabla: "exp_estudios_lab",
    sql: `SELECT e.id, e.paciente_id, e.fecha_solicitud AS ocurrido_en,
                 e.tipo_estudio AS etiqueta
            FROM exp_estudios_lab e
           WHERE e.tenant_id = $1 AND e.origen_sistema IS NOT NULL
             AND e.paciente_id IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM crm_interacciones i
                              WHERE i.tipo = 'estudio_laboratorio'
                                AND i.origen_tabla = 'exp_estudios_lab'
                                AND i.origen_id = e.id)`,
    resumen: (f) => (f.etiqueta as string | null) ?? "Laboratorio",
  },
  {
    tipo: "receta_emitida",
    origenTabla: "recetas",
    sql: `SELECT r.id, r.paciente_id, r.emitido_en AS ocurrido_en, NULL AS etiqueta
            FROM recetas r
           WHERE r.tenant_id = $1 AND r.origen_sistema IS NOT NULL
             AND r.paciente_id IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM crm_interacciones i
                              WHERE i.tipo = 'receta_emitida'
                                AND i.origen_tabla = 'recetas'
                                AND i.origen_id = r.id)`,
    resumen: () => "Prescripción",
  },
];

/**
 * Cuenta cuántas filas importadas hay de cada clase y cuántas no tienen
 * su evento. **No escribe nada**: es el ensayo en vacío.
 */
export async function contarEventosFaltantes(
  db: PoolClient,
  tenantId: string
): Promise<ResumenEventos> {
  const porTipo: ResumenEventos["porTipo"] = [];
  for (const f of FUENTES) {
    const faltan = await db.query(f.sql, [tenantId]);
    const total = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM ${f.origenTabla}
        WHERE tenant_id = $1 AND origen_sistema IS NOT NULL` +
        (f.origenTabla === "cuidados_preventivos"
          ? ` AND tipo = '${f.tipo === "vacuna_aplicada" ? "vacunacion" : "desparasitacion"}'`
          : ""),
      [tenantId]
    );
    const filas = Number(total.rows[0].n);
    porTipo.push({
      tipo: f.tipo,
      filas,
      creados: 0,
      yaEstaban: filas - faltan.rowCount!,
    });
    porTipo[porTipo.length - 1].creados = faltan.rowCount!;
  }
  return { porTipo, sinPaciente: 0 };
}

/**
 * Registra los eventos que faltan. Idempotente.
 *
 * Devuelve lo mismo que el ensayo, con `creados` contando los que de
 * verdad se escribieron.
 */
export async function registrarEventosDeLoImportado(
  db: PoolClient,
  tenantId: string
): Promise<ResumenEventos> {
  const porTipo: ResumenEventos["porTipo"] = [];
  let sinPaciente = 0;

  for (const f of FUENTES) {
    const filas = await db.query<{
      id: string;
      paciente_id: string | null;
      ocurrido_en: Date | null;
      etiqueta: string | null;
    }>(f.sql, [tenantId]);

    let creados = 0;
    for (const fila of filas.rows) {
      if (!fila.paciente_id) {
        sinPaciente += 1;
        continue;
      }
      const id = await registrarInteraccion(db, {
        tenantId,
        tipo: f.tipo as never,
        pacienteId: fila.paciente_id,
        // LA FECHA REAL, no la de la migración. Ver el encabezado.
        ocurridoEn: fila.ocurrido_en ?? undefined,
        origenTabla: f.origenTabla,
        origenId: fila.id,
        resumen: f.resumen(fila as unknown as Record<string, unknown>),
        // QUIÉN LO HIZO NO SE INVENTA. En el sistema anterior la firma
        // era un usuario («Admin», «VEL.ALFA»), no una persona de esta
        // base: poner cualquiera de nuestros médicos sería atribuirle
        // una vacuna que no puso.
        personaId: null,
        nota: "Importado del sistema anterior.",
      });
      if (id) creados += 1;
    }

    const total = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM ${f.origenTabla}
        WHERE tenant_id = $1 AND origen_sistema IS NOT NULL` +
        (f.origenTabla === "cuidados_preventivos"
          ? ` AND tipo = '${f.tipo === "vacuna_aplicada" ? "vacunacion" : "desparasitacion"}'`
          : ""),
      [tenantId]
    );
    porTipo.push({
      tipo: f.tipo,
      filas: Number(total.rows[0].n),
      creados,
      yaEstaban: Number(total.rows[0].n) - filas.rowCount!,
    });
  }

  return { porTipo, sinPaciente };
}
