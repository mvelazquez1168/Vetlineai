import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// EL CALENDARIO DE EVENTOS — prompt 13b, §3.1.
//
// Lo que mueve la venta y no es «la época» a secas: los feriados, Semana
// Santa, el aguinaldo, las vacaciones escolares, la época lluviosa, y lo
// propio de cada clínica (una campaña, una remodelación, el cierre por
// vacaciones).
//
// POR QUÉ CADA AÑO TIENE SU FILA, en vez de una regla que se evalúe al
// vuelo:
//
//   · Semana Santa se mueve. La fórmula existe y acá está, pero lo que
//     vale es la fila: si el calendario real de la clínica no coincidió
//     —cerraron el miércoles también—, se corrige la fila y el cálculo
//     cambia. Con una regla habría que cambiar el código.
//   · Las vacaciones escolares las fija el Ministerio cada año, y no
//     hay fórmula.
//   · La época lluviosa de un año seco no es la del siguiente, y en el
//     negocio de los antiparasitarios eso se nota.
//
// LO SEMBRADO POR FÓRMULA QUEDA MARCADO `revisar = true`: la pantalla de
// Administración pide confirmarlo una vez al año. Dar por buena una
// fecha que nadie miró es cómo un índice estacional se vuelve folklore.
// ---------------------------------------------------------------------

export interface Evento {
  id: string;
  deLaPlataforma: boolean;
  clave: string;
  nombre: string;
  tipo: "feriado" | "temporada" | "pago" | "propio";
  anio: number;
  desde: string;
  hasta: string;
  cierra: boolean;
  revisar: boolean;
  nota: string | null;
}

/**
 * DOMINGO DE PASCUA por el algoritmo gregoriano anónimo.
 *
 * Se implementa y no se trae una biblioteca: son doce líneas de
 * aritmética entera, son las mismas desde 1583, y una dependencia más
 * para esto es una dependencia más que actualizar.
 *
 * Devuelve la fecha en UTC a mediodía para que ningún corrimiento de
 * zona la pase al día anterior.
 */
export function domingoDePascua(anio: number): Date {
  const a = anio % 19;
  const b = Math.floor(anio / 100);
  const c = anio % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31); // 3 = marzo, 4 = abril
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(anio, mes - 1, dia, 12));
}

function masDias(d: Date, dias: number): Date {
  return new Date(d.getTime() + dias * 86400000);
}

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

interface Semilla {
  clave: string;
  nombre: string;
  tipo: Evento["tipo"];
  desde: string;
  hasta: string;
  cierra?: boolean;
  /** Si la fecha salió de una fórmula o de una convención a confirmar. */
  revisar?: boolean;
  nota?: string;
}

/**
 * La semilla de Costa Rica para un año.
 *
 * LOS FERIADOS SON LOS DE LEY y están como fechas, no como «el lunes más
 * cercano»: la ley 9875 traslada algunos feriados a lunes y eso cambió
 * dos veces en diez años. Sembrar la fecha de ley y marcar `revisar`
 * deja que la clínica ponga el día que realmente cerró, que es el que
 * importa para la venta.
 */
export function semillaCostaRica(anio: number): Semilla[] {
  const pascua = domingoDePascua(anio);
  const juevesSanto = masDias(pascua, -3);
  const viernesSanto = masDias(pascua, -2);

  return [
    // --- Feriados de ley ---
    { clave: "ano_nuevo", nombre: "Año Nuevo", tipo: "feriado", desde: `${anio}-01-01`, hasta: `${anio}-01-01`, cierra: true },
    { clave: "jueves_santo", nombre: "Jueves Santo", tipo: "feriado", desde: iso(juevesSanto), hasta: iso(juevesSanto), cierra: true, revisar: true, nota: "Calculado desde el Domingo de Pascua. Confirme si la clínica cerró ese día." },
    { clave: "viernes_santo", nombre: "Viernes Santo", tipo: "feriado", desde: iso(viernesSanto), hasta: iso(viernesSanto), cierra: true, revisar: true, nota: "Calculado desde el Domingo de Pascua." },
    { clave: "juan_santamaria", nombre: "Día de Juan Santamaría", tipo: "feriado", desde: `${anio}-04-11`, hasta: `${anio}-04-11`, cierra: true, revisar: true, nota: "La ley 9875 puede trasladarlo al lunes más cercano. Confirme el día que la clínica cerró." },
    { clave: "dia_trabajador", nombre: "Día del Trabajador", tipo: "feriado", desde: `${anio}-05-01`, hasta: `${anio}-05-01`, cierra: true },
    { clave: "anexion_guanacaste", nombre: "Anexión del Partido de Nicoya", tipo: "feriado", desde: `${anio}-07-25`, hasta: `${anio}-07-25`, cierra: true, revisar: true, nota: "Puede estar trasladado al lunes más cercano." },
    { clave: "virgen_angeles", nombre: "Virgen de los Ángeles", tipo: "feriado", desde: `${anio}-08-02`, hasta: `${anio}-08-02`, cierra: true },
    { clave: "dia_madre", nombre: "Día de la Madre", tipo: "feriado", desde: `${anio}-08-15`, hasta: `${anio}-08-15`, cierra: true, revisar: true, nota: "Puede estar trasladado al lunes más cercano." },
    { clave: "independencia", nombre: "Independencia", tipo: "feriado", desde: `${anio}-09-15`, hasta: `${anio}-09-15`, cierra: true },
    { clave: "abolicion_ejercito", nombre: "Abolición del Ejército", tipo: "feriado", desde: `${anio}-12-01`, hasta: `${anio}-12-01`, cierra: true, revisar: true, nota: "Feriado desde 2020; puede estar trasladado al lunes más cercano." },
    { clave: "navidad", nombre: "Navidad", tipo: "feriado", desde: `${anio}-12-25`, hasta: `${anio}-12-25`, cierra: true },

    // --- Temporadas ---
    {
      clave: "semana_santa",
      nombre: "Semana Santa",
      tipo: "temporada",
      desde: iso(masDias(pascua, -6)),
      hasta: iso(pascua),
      revisar: true,
      nota: "Del Domingo de Ramos al Domingo de Pascua, calculado por fórmula.",
    },
    {
      clave: "navidad_fin_de_ano",
      nombre: "Navidad y fin de año",
      tipo: "temporada",
      desde: `${anio}-12-15`,
      hasta: `${anio}-12-31`,
    },
    {
      clave: "vacaciones_medio_ano",
      nombre: "Vacaciones escolares de medio año",
      tipo: "temporada",
      desde: `${anio}-07-01`,
      hasta: `${anio}-07-15`,
      revisar: true,
      nota: "Las fija el Ministerio de Educación cada año. Confirme las fechas reales.",
    },
    {
      clave: "vacaciones_fin_de_ano",
      nombre: "Vacaciones escolares de fin de año",
      tipo: "temporada",
      desde: `${anio}-12-20`,
      hasta: `${anio}-12-31`,
      revisar: true,
      nota: "Siguen en enero y febrero del año siguiente, que tienen su propia fila.",
    },
    {
      clave: "epoca_lluviosa",
      nombre: "Época lluviosa",
      tipo: "temporada",
      desde: `${anio}-05-01`,
      hasta: `${anio}-11-30`,
      revisar: true,
      nota: "Meses típicos en el Valle Central. Ajuste según la zona de la clínica: en el Caribe el patrón es otro.",
    },

    // --- Pagos ---
    {
      clave: "aguinaldo",
      nombre: "Pago del aguinaldo",
      tipo: "pago",
      desde: `${anio}-12-01`,
      hasta: `${anio}-12-20`,
      nota: "Por ley se paga en los primeros 20 días de diciembre.",
    },
  ];
}

/**
 * Siembra los eventos de plataforma de un país para un rango de años.
 *
 * ES IDEMPOTENTE y no actualiza lo ya sembrado: `ON CONFLICT DO NOTHING`
 * sobre la clave única (país, clave, año). Si una clínica ya corrigió la
 * fecha de Semana Santa, correr esto de nuevo no se la pisa.
 *
 * ---------------------------------------------------------------------
 * VA EN ALCANCE DE PLATAFORMA, NO DENTRO DE `conAlcanceTenant`.
 *
 * Las filas de plataforma tienen `tenant_id IS NULL`, y la política de
 * RLS de `est_eventos` —igual que la de `exp_catalogos_clinicos`— deja
 * LEERLAS desde cualquier clínica pero exige que lo que se escriba lleve
 * el tenant propio. Es lo correcto: si una clínica pudiera escribir una
 * fila sin tenant, estaría cambiándole el calendario a todas.
 *
 * Lo aprendí haciéndolo mal: la primera versión llamaba a esto desde
 * dentro del alcance del tenant y el verificador se cortó con
 * «new row violates row-level security policy for table est_eventos».
 * Mejor un error que lo explique que uno de Postgres, así que la guarda
 * de abajo revisa el alcance antes de intentar el INSERT.
 * ---------------------------------------------------------------------
 */
export async function sembrarEventosPlataforma(
  db: PoolClient,
  pais: string,
  desdeAnio: number,
  hastaAnio: number
): Promise<number> {
  const alcance = await db.query<{ tenant: string | null }>(
    `SELECT current_setting('app.tenant_id', true) AS tenant`
  );
  if (alcance.rows[0]?.tenant) {
    throw new Error(
      "La semilla de eventos de plataforma se escribe en alcance de plataforma, no dentro de " +
        "una clínica: las filas sin tenant son de todas y la RLS las protege. Llamá a esta " +
        "función con el pool, fuera de conAlcanceTenant."
    );
  }
  if (pais !== "CR") {
    // No se inventan feriados de un país que no se conoce. Cuando haya
    // otro país, su semilla se escribe acá al lado y esta guarda cae.
    return 0;
  }
  let n = 0;
  for (let anio = desdeAnio; anio <= hastaAnio; anio++) {
    for (const s of semillaCostaRica(anio)) {
      const r = await db.query(
        `INSERT INTO est_eventos
           (tenant_id, pais, clave, nombre, tipo, anio, desde, hasta, cierra, revisar, nota)
         VALUES (NULL, $1, $2, $3, $4, $5, $6::date, $7::date, $8, $9, $10)
         ON CONFLICT (pais, clave, anio) WHERE tenant_id IS NULL DO NOTHING`,
        [
          pais,
          s.clave,
          s.nombre,
          s.tipo,
          anio,
          s.desde,
          s.hasta,
          s.cierra ?? false,
          s.revisar ?? false,
          s.nota ?? null,
        ]
      );
      n += r.rowCount ?? 0;
    }
  }
  return n;
}

/**
 * Los eventos vigentes para una clínica en un rango.
 *
 * LA CLÍNICA GANA SOBRE LA PLATAFORMA cuando las dos tienen la misma
 * clave y el mismo año: es el mismo criterio de los catálogos clínicos.
 * Si la clínica corrigió Semana Santa 2027, la de plataforma no se usa.
 */
export async function eventosDe(
  db: PoolClient,
  tenantId: string,
  desde: string,
  hasta: string
): Promise<Evento[]> {
  const r = await db.query<{
    id: string;
    tenant_id: string | null;
    clave: string;
    nombre: string;
    tipo: Evento["tipo"];
    anio: number;
    desde: string;
    hasta: string;
    cierra: boolean;
    revisar: boolean;
    nota: string | null;
  }>(
    `WITH candidatos AS (
       SELECT e.*,
              row_number() OVER (
                PARTITION BY e.clave, e.anio
                -- El propio primero: «tenant_id IS NULL» ordena false
                -- antes que true, y false es el que tiene tenant.
                ORDER BY (e.tenant_id IS NULL)
              ) AS prioridad
         FROM est_eventos e
        WHERE (e.tenant_id = $1 OR e.tenant_id IS NULL)
          AND e.hasta >= $2::date AND e.desde <= $3::date
     )
     SELECT id, tenant_id, clave, nombre, tipo, anio,
            desde::text, hasta::text, cierra, revisar, nota
       FROM candidatos WHERE prioridad = 1
      ORDER BY desde`,
    [tenantId, desde, hasta]
  );
  return r.rows.map((f) => ({
    id: f.id,
    deLaPlataforma: f.tenant_id === null,
    clave: f.clave,
    nombre: f.nombre,
    tipo: f.tipo,
    anio: f.anio,
    desde: f.desde,
    hasta: f.hasta,
    cierra: f.cierra,
    revisar: f.revisar,
    nota: f.nota,
  }));
}

/**
 * Guarda un evento propio de la clínica.
 *
 * `clave` se normaliza desde el nombre cuando no viene: el usuario de la
 * pantalla escribe «Remodelación del lobby», no una clave.
 */
export async function guardarEvento(
  db: PoolClient,
  tenantId: string,
  datos: {
    id?: string | null;
    clave?: string | null;
    nombre: string;
    tipo: Evento["tipo"];
    desde: string;
    hasta: string;
    cierra?: boolean;
    nota?: string | null;
  }
): Promise<string> {
  const clave = (datos.clave ?? normalizarClave(datos.nombre)).slice(0, 40);
  const anio = Number(datos.desde.slice(0, 4));

  if (datos.id) {
    // SOLO LO PROPIO SE EDITA. La condición `tenant_id = $1` no es una
    // formalidad: sin ella, editar un evento heredado cambiaría la
    // semilla de todas las clínicas del país.
    const r = await db.query(
      `UPDATE est_eventos
          SET nombre = $3, tipo = $4, desde = $5::date, hasta = $6::date,
              cierra = $7, nota = $8, anio = $9, revisar = false
        WHERE id = $2 AND tenant_id = $1
        RETURNING id`,
      [
        tenantId,
        datos.id,
        datos.nombre,
        datos.tipo,
        datos.desde,
        datos.hasta,
        datos.cierra ?? false,
        datos.nota ?? null,
        anio,
      ]
    );
    if (r.rows.length === 0) {
      throw new Error(
        "Ese evento no es de esta clínica. Los feriados que vienen con el sistema se " +
          "corrigen creando el evento propio de la clínica para ese año."
      );
    }
    return datos.id;
  }

  const r = await db.query<{ id: string }>(
    `INSERT INTO est_eventos
       (tenant_id, pais, clave, nombre, tipo, anio, desde, hasta, cierra, revisar, nota)
     VALUES ($1, 'CR', $2, $3, $4, $5, $6::date, $7::date, $8, false, $9)
     ON CONFLICT (tenant_id, clave, anio) WHERE tenant_id IS NOT NULL
     DO UPDATE SET nombre = $3, tipo = $4, desde = $6::date, hasta = $7::date,
                   cierra = $8, nota = $9, revisar = false
     RETURNING id`,
    [
      tenantId,
      clave,
      datos.nombre,
      datos.tipo,
      anio,
      datos.desde,
      datos.hasta,
      datos.cierra ?? false,
      datos.nota ?? null,
    ]
  );
  return r.rows[0].id;
}

export async function borrarEvento(
  db: PoolClient,
  tenantId: string,
  id: string
): Promise<void> {
  const r = await db.query(`DELETE FROM est_eventos WHERE id = $1 AND tenant_id = $2`, [
    id,
    tenantId,
  ]);
  if (r.rowCount === 0) {
    throw new Error(
      "Ese evento no se puede borrar: o no existe, o viene con el sistema y es de todas las clínicas."
    );
  }
}

function normalizarClave(nombre: string): string {
  return nombre
    .toLowerCase()
    .normalize("NFD")
    // El rango de marcas combinantes (U+0300 a U+036F) que deja
    // `normalize("NFD")`: la tilde de «Remodelación» queda como un
    // carácter aparte y acá se cae.
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}
