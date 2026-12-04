import { PoolClient } from "pg";
import { registrarInteraccion } from "./interacciones";

// ---------------------------------------------------------------------
// EL SEGUIMIENTO DE «POR RECUPERAR» — hallazgo 6
//
// ---------------------------------------------------------------------
// QUÉ FALTABA
// ---------------------------------------------------------------------
//
// La lista decía a quién llamar y **no había dónde anotar el resultado**.
// Con 234 clientes repartidos entre tres personas, eso significa que
// nadie sabe a quién ya llamaron, y el segundo que marca el mismo número
// se enteró por el cliente.
//
// ---------------------------------------------------------------------
// NO HAY TABLA NUEVA, Y ES A PROPÓSITO
// ---------------------------------------------------------------------
//
// El seguimiento es una **tarea** de `crm_tareas`, con `origen =
// 'por_recuperar'`. Esa tabla ya existe, ya tiene responsable, estado,
// resultado y fecha de cierre, y es la que alimenta «Iniciativas» y la
// bandeja del día. Una tabla propia habría dejado el trabajo de llamar a
// los clientes fuera de todo lo que ya mide el avance del equipo.
//
// Y LA LLAMADA TAMBIÉN QUEDA EN LA LÍNEA DE TIEMPO del cliente, por
// `registrarInteraccion`: dentro de seis meses, quien abra su ficha tiene
// que ver que lo llamamos y qué dijo, sin tener que saber que existe una
// pantalla de CRM.
// ---------------------------------------------------------------------

/**
 * Los resultados posibles de la llamada, con lo que cada uno habilita.
 *
 * `ofrece` es lo que la pantalla propone DESPUÉS de guardar, y nunca
 * hace sola: dar de baja una mascota o cortarle los avisos a un cliente
 * son decisiones con consecuencias, y la persona que llamó tiene que
 * confirmarlas viendo de qué mascota se trata.
 */
export const RESULTADOS_POR_RECUPERAR = [
  { clave: "agendo", etiqueta: "Agendó una cita", ofrece: null },
  { clave: "no_contesta", etiqueta: "No contesta", ofrece: null },
  {
    clave: "sin_mascota",
    etiqueta: "Ya no tiene la mascota",
    ofrece: "baja_mascota" as const,
  },
  {
    clave: "otra_clinica",
    etiqueta: "Se cambió de clínica",
    ofrece: "baja_mascota" as const,
  },
  {
    clave: "no_quiere_avisos",
    etiqueta: "No quiere avisos",
    ofrece: "cortar_avisos" as const,
  },
] as const;

export type ResultadoPorRecuperar = (typeof RESULTADOS_POR_RECUPERAR)[number]["clave"];

export class SeguimientoInvalido extends Error {}

/** El origen que marca estas tareas dentro de `crm_tareas`. */
export const ORIGEN_POR_RECUPERAR = "por_recuperar";

/**
 * Anota que se llamó a un cliente de la lista, con su resultado.
 *
 * UNA TAREA POR CLIENTE, no una por llamada: si alguien llama dos veces,
 * la segunda **actualiza** el resultado y la fecha. El historial completo
 * de los intentos queda en la línea de tiempo del cliente, que es donde
 * se lee una historia; la lista solo necesita saber en qué quedó.
 */
export async function registrarSeguimiento(
  db: PoolClient,
  tenantId: string,
  datos: {
    propietarioId: string;
    resultado: ResultadoPorRecuperar;
    nota?: string | null;
    personaId: string | null;
  }
): Promise<{ ofrece: "baja_mascota" | "cortar_avisos" | null; etiqueta: string }> {
  const def = RESULTADOS_POR_RECUPERAR.find((r) => r.clave === datos.resultado);
  if (!def) {
    throw new SeguimientoInvalido("Ese resultado no es uno de los de la lista.");
  }

  const cliente = await db.query<{ nombre: string }>(
    `SELECT nombre FROM propietarios WHERE tenant_id = $1 AND id = $2`,
    [tenantId, datos.propietarioId]
  );
  if (!cliente.rows[0]) throw new SeguimientoInvalido("Ese cliente no existe.");

  const texto = datos.nota?.trim()
    ? `${def.etiqueta}. ${datos.nota.trim()}`
    : def.etiqueta;

  // «NO CONTESTA» DEJA LA TAREA ABIERTA: hay que volver a llamar. Los
  // otros cuatro la cierran, porque la conversación ya pasó.
  const estado = datos.resultado === "no_contesta" ? "abierta" : "hecha";

  const ya = await db.query<{ id: string }>(
    `SELECT id FROM crm_tareas
      WHERE tenant_id = $1 AND propietario_id = $2 AND origen = $3
      ORDER BY creado_en DESC LIMIT 1`,
    [tenantId, datos.propietarioId, ORIGEN_POR_RECUPERAR]
  );

  // SI CIERRA, SE CIERRA AHORA. El `CASE WHEN $n = 'hecha'` que esto
  // tenía usaba el MISMO parámetro como valor de una columna «varchar» y
  // dentro de una comparación, y Postgres se niega: «inconsistent types
  // deduced for parameter». Lo encontró el verificador al correr de
  // verdad. La decisión es de JavaScript y la base recibe una fecha o
  // nada, que además se lee mejor.
  const cerradaEn = estado === "hecha" ? new Date() : null;

  if (ya.rows[0]) {
    await db.query(
      `UPDATE crm_tareas
          SET resultado = $3, estado = $4, cerrada_en = $5,
              responsable_id = COALESCE($6, responsable_id)
        WHERE tenant_id = $1 AND id = $2`,
      [tenantId, ya.rows[0].id, texto, estado, cerradaEn, datos.personaId]
    );
  } else {
    await db.query(
      `INSERT INTO crm_tareas
         (tenant_id, propietario_id, titulo, detalle, responsable_id, estado,
          resultado, origen, creado_por, cerrada_en)
       VALUES ($1,$2,$3,NULL,$4,$5,$6,$7,$4,$8)`,
      [
        tenantId,
        datos.propietarioId,
        `Llamar a ${cliente.rows[0].nombre} (por recuperar)`.slice(0, 160),
        datos.personaId,
        estado,
        texto,
        ORIGEN_POR_RECUPERAR,
        cerradaEn,
      ]
    );
  }

  await registrarInteraccion(db, {
    tenantId,
    propietarioId: datos.propietarioId,
    tipo: "llamada_registrada",
    origenTabla: "crm_tareas",
    resumen: "Llamada de recuperación",
    nota: texto,
    personaId: datos.personaId ?? undefined,
    canal: "telefono",
  });

  return { ofrece: def.ofrece, etiqueta: def.etiqueta };
}
