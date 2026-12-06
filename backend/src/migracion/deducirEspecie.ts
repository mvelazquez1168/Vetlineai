import { PoolClient } from "pg";
import { EspecieCanonica } from "../especiePaciente";

// ---------------------------------------------------------------------
// DEDUCIR LA ESPECIE DE UNA MASCOTA POR SU HISTORIA — parte D del
// punto 29.
//
// El export de pacientes de Digital Vet no trae especie: 782 de las
// 1 308 fichas de Medicavet están sin ella, y sin especie no hay
// recordatorio de vacuna que se pueda calcular bien.
//
// ---------------------------------------------------------------------
// SOLO EVIDENCIA INEQUÍVOCA
// ---------------------------------------------------------------------
//
// La regla es la del prompt y es estricta: se deduce **solo** cuando el
// producto o la vacuna existe para una única especie. Lo que NO se usa,
// aunque sea tentador:
//
//   · «VACUNA RABIA» (105 mascotas) — se le pone a perros y a gatos;
//   · «VACUNA MULTIPLE» a secas (83) — en Costa Rica suele ser la
//     canina, pero «suele» no es evidencia: la triple felina también se
//     dice «múltiple» en algunas fichas;
//   · ENDOGARD, DRONTAL, OVISTOP — tienen presentación para perro y
//     para gato, y el nombre del ítem no siempre dice cuál;
//   · «VACUNACIÓN» a secas (61) — no dice nada.
//
// Cada una de esas se midió en los datos reales de Medicavet. Dejarlas
// afuera cuesta mascotas sin deducir; meterlas costaría fichas mal
// marcadas que nadie va a revisar.
//
// Y si la evidencia se contradice —una mascota con una vacuna canina y
// una felina—, no se deduce: se reporta.
// ---------------------------------------------------------------------

export interface Regla {
  /** Qué tiene que decir el nombre del producto. */
  patron: RegExp;
  especie: EspecieCanonica;
  /** Cómo se le explica a la clínica. */
  nombre: string;
}

export const REGLAS: Regla[] = [
  // --- Perro ---------------------------------------------------------
  { patron: /\bCANIN[AO]\b/i, especie: "Canino", nombre: "vacuna que dice «canina»" },
  { patron: /\bCANIGEN\b/i, especie: "Canino", nombre: "Canigen (vacuna canina)" },
  {
    patron: /\bBORDETELLA\b|TOS\s+DE\s+PERRERAS?/i,
    especie: "Canino",
    nombre: "vacuna de bordetella o tos de perreras (solo perros)",
  },
  { patron: /\bMOQUILLO\b|\bPARVOVIRUS\b|\bPARVO\b/i, especie: "Canino", nombre: "moquillo o parvovirus (solo perros)" },
  {
    patron: /\bSIMPARICA\b/i,
    especie: "Canino",
    nombre: "Simparica (sarolaner, registrado solo para perros)",
  },
  { patron: /\bPUPPY\b|\bCACHORR[OA]\b/i, especie: "Canino", nombre: "producto de cachorro de perro" },

  // --- Gato ----------------------------------------------------------
  { patron: /\bFELIN[AO]\b/i, especie: "Felino", nombre: "vacuna que dice «felina»" },
  { patron: /\bFELIGEN\b/i, especie: "Felino", nombre: "Feligen (vacuna felina)" },
  { patron: /TRIPLE\s+FELINA/i, especie: "Felino", nombre: "triple felina" },
  {
    patron: /LEUCEMIA\s+FELINA|\bFELV\b/i,
    especie: "Felino",
    nombre: "leucemia felina (solo gatos)",
  },
  { patron: /\bGAT[OA]S?\b/i, especie: "Felino", nombre: "producto que dice «gatos»" },
];

export interface Deduccion {
  pacienteId: string;
  nombre: string;
  especie: EspecieCanonica;
  motivo: string;
}

export interface ResultadoDeduccion {
  sinEspecie: number;
  deducidos: Deduccion[];
  /** Mascotas cuya evidencia apunta a las dos especies: no se tocan. */
  contradictorias: Array<{ pacienteId: string; nombre: string; detalle: string }>;
  /** Cuántas dedujo cada regla. */
  porRegla: Record<string, number>;
  sinEvidencia: number;
}

/**
 * Qué especie dice un nombre de producto, o `null` si no lo dice.
 *
 * Primero gana la coincidencia más específica: «VACUNA ANUAL FELINA
 * (TRIPLE + LEUCEMIA + RABIA)» tiene «FELINA» y también «RABIA», y la
 * de rabia no es una regla justamente para que no empate.
 */
export function especieDelProducto(texto: string): Regla | null {
  for (const r of REGLAS) if (r.patron.test(texto)) return r;
  return null;
}

/**
 * Lee la historia de cada mascota sin especie y propone una.
 *
 * NO ESCRIBE: devuelve lo que haría. Quien lo aplica es
 * `aplicarDeducciones`, y el guion de la recarga lo llama solo con
 * `--aplicar`.
 */
export async function deducirEspecies(
  db: PoolClient,
  tenantId: string
): Promise<ResultadoDeduccion> {
  const sin = await db.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM pacientes
      WHERE tenant_id = $1 AND (especie IS NULL OR btrim(especie) = '')`,
    [tenantId]
  );

  const evidencias = await db.query<{
    paciente_id: string;
    producto: string;
    fecha: string;
  }>(
    `SELECT c.paciente_id,
            COALESCE(c.vacuna, c.producto_desparasitacion, '') AS producto,
            c.fecha_aplicacion::text AS fecha
       FROM cuidados_preventivos c
       JOIN pacientes p ON p.id = c.paciente_id
      WHERE p.tenant_id = $1 AND (p.especie IS NULL OR btrim(p.especie) = '')
        AND COALESCE(c.vacuna, c.producto_desparasitacion, '') <> ''
      ORDER BY c.fecha_aplicacion`,
    [tenantId]
  );

  const porPaciente = new Map<string, Array<{ producto: string; fecha: string }>>();
  for (const e of evidencias.rows) {
    porPaciente.set(e.paciente_id, [
      ...(porPaciente.get(e.paciente_id) ?? []),
      { producto: e.producto, fecha: e.fecha },
    ]);
  }

  const r: ResultadoDeduccion = {
    sinEspecie: sin.rows.length,
    deducidos: [],
    contradictorias: [],
    porRegla: {},
    sinEvidencia: 0,
  };

  for (const p of sin.rows) {
    const suyas = porPaciente.get(p.id) ?? [];
    const votos = new Map<EspecieCanonica, { regla: Regla; producto: string; fecha: string }>();
    for (const e of suyas) {
      const regla = especieDelProducto(e.producto);
      if (!regla) continue;
      if (!votos.has(regla.especie)) votos.set(regla.especie, { regla, producto: e.producto, fecha: e.fecha });
    }

    if (votos.size === 0) {
      r.sinEvidencia += 1;
      continue;
    }
    if (votos.size > 1) {
      r.contradictorias.push({
        pacienteId: p.id,
        nombre: p.nombre,
        detalle: [...votos.entries()]
          .map(([especie, v]) => `${especie} por «${v.producto}»`)
          .join(" y "),
      });
      continue;
    }

    const [especie, v] = [...votos.entries()][0];
    r.deducidos.push({
      pacienteId: p.id,
      nombre: p.nombre,
      especie,
      motivo: `Deducida de «${v.producto}» del ${v.fecha}: ${v.regla.nombre}.`,
    });
    r.porRegla[v.regla.nombre] = (r.porRegla[v.regla.nombre] ?? 0) + 1;
  }

  return r;
}

/** Escribe lo deducido, marcado como tal. */
export async function aplicarDeducciones(
  db: PoolClient,
  tenantId: string,
  deducciones: Deduccion[]
): Promise<number> {
  let n = 0;
  for (const d of deducciones) {
    const r = await db.query(
      `UPDATE pacientes
          SET especie = $3, especie_origen = 'deducida', especie_motivo = $4,
              especie_deducida_en = now()
        WHERE id = $2 AND tenant_id = $1
          AND (especie IS NULL OR btrim(especie) = '')`,
      [tenantId, d.pacienteId, d.especie, d.motivo]
    );
    n += r.rowCount ?? 0;
  }
  return n;
}
