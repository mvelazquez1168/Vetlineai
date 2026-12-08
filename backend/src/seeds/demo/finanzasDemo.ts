// =====================================================================
// LOS GASTOS FIJOS Y EL COSTO DE LO QUE SE VENDE, EN LA CLÍNICA DEMO
//
// Finanzas → Rentabilidad → Punto de equilibrio decía «Costos fijos del
// período ₡0» y «14 ítem(s) vendidos no tienen costo cargado». Las dos
// cosas por el mismo motivo: `fin_gastos` estaba vacía y ningún servicio
// tenía receta de insumos.
//
// Sin gastos, el punto de equilibrio no existe —dividir entre cero— y el
// estado de resultados es solo ingresos. Sin costo por ítem, el margen
// de cada línea sale al 100 %, que es peor que no mostrarlo: parece un
// número y es un error.
//
// ---------------------------------------------------------------------
// LOS GASTOS: 24 MESES, MONTOS DE UNA CLÍNICA DE VERDAD
// ---------------------------------------------------------------------
//
// Montos de una clínica pequeña del Valle Central, en colones. No salen
// de ningún dato real de Medicavet ni de ninguna otra: son el orden de
// magnitud que hace que el punto de equilibrio dé una cifra creíble.
//
// Varían mes a mes, y no al azar: la planilla sube en diciembre por el
// aguinaldo, la electricidad sube en verano y la publicidad se mueve con
// las campañas. Un gasto idéntico 24 meses seguidos se nota en el
// gráfico y delata que son datos puestos a mano.
//
// ---------------------------------------------------------------------
// EL COSTO DE LOS SERVICIOS: UNA RECETA POR LÍNEA
// ---------------------------------------------------------------------
//
// El sistema calcula el costo de un servicio desde su receta de insumos
// (`inv_servicio_insumos`), y ninguno de los 197 la tenía. Acá se les
// arma una receta por línea de negocio con productos del catálogo de la
// demostración: una consulta gasta guantes, alcohol y gasa; una cirugía
// gasta además sutura, anestesia y venda.
//
// ES UN SUPUESTO Y SE DICE: la receta real la arma la clínica servicio
// por servicio. Esto es lo que hace que la pantalla tenga números con
// sentido en una demostración, no un inventario de insumos verdadero.
// =====================================================================

export const MARCA_FINANZAS = "[seed-demo]";

export interface ResultadoFinanzas {
  meses: number;
  gastos: number;
  totalGastosCrc: number;
  recurrentes: number;
  serviciosConReceta: number;
  lineasDeReceta: number;
  sinProductoParaLaReceta: string[];
}

type Ejecutor = {
  query: <T = any>(sql: string, params?: unknown[]) => Promise<{ rows: T[]; rowCount: number | null }>;
};

/**
 * Un gasto fijo mensual: su categoría, su monto base y cuánto se mueve.
 *
 * `factorMes` recibe el mes (1-12) y devuelve el multiplicador. Es donde
 * vive la estacionalidad, explicada caso por caso.
 */
interface GastoFijo {
  categoria: string;
  descripcion: string;
  montoBase: number;
  diaDelMes: number;
  /** Si el gasto le pertenece a una línea; `null` es gasto general. */
  linea: string | null;
  factorMes?: (mes: number) => number;
}

const GASTOS: GastoFijo[] = [
  {
    categoria: "alquiler",
    descripcion: "Alquiler del local",
    montoBase: 950_000,
    diaDelMes: 1,
    // El alquiler no se mueve: es el gasto fijo por excelencia.
    linea: null,
  },
  {
    categoria: "planilla",
    descripcion: "Planilla del personal",
    montoBase: 3_200_000,
    diaDelMes: 28,
    linea: null,
    // Diciembre lleva aguinaldo: un sueldo más repartido en el mes.
    factorMes: (m) => (m === 12 ? 1.9 : 1),
  },
  {
    categoria: "cargas_sociales",
    descripcion: "Cargas sociales (CCSS e INS)",
    montoBase: 850_000,
    diaDelMes: 28,
    linea: null,
    factorMes: (m) => (m === 12 ? 1.3 : 1),
  },
  {
    categoria: "electricidad",
    descripcion: "Electricidad",
    montoBase: 185_000,
    diaDelMes: 12,
    linea: null,
    // Verano: más aire acondicionado en la sala y en el quirófano.
    factorMes: (m) => (m >= 2 && m <= 5 ? 1.25 : 1),
  },
  { categoria: "agua", descripcion: "Agua", montoBase: 38_000, diaDelMes: 12, linea: null },
  {
    categoria: "internet_telefono",
    descripcion: "Internet y teléfono",
    montoBase: 42_000,
    diaDelMes: 10,
    linea: null,
  },
  {
    categoria: "servicios_profesionales",
    descripcion: "Contabilidad externa",
    montoBase: 150_000,
    diaDelMes: 5,
    linea: null,
  },
  {
    categoria: "servicios_profesionales",
    descripcion: "Sistema de gestión y facturación electrónica",
    montoBase: 65_000,
    diaDelMes: 5,
    linea: null,
  },
  {
    categoria: "limpieza",
    descripcion: "Servicio de limpieza y manejo de desechos biopeligrosos",
    montoBase: 140_000,
    diaDelMes: 15,
    linea: null,
  },
  {
    categoria: "mantenimiento",
    descripcion: "Mantenimiento de equipo médico",
    montoBase: 95_000,
    diaDelMes: 20,
    linea: null,
    // El mantenimiento preventivo del equipo de imagen es semestral.
    factorMes: (m) => (m === 3 || m === 9 ? 2.4 : 1),
  },
  {
    categoria: "publicidad",
    descripcion: "Publicidad y redes sociales",
    montoBase: 110_000,
    diaDelMes: 8,
    linea: null,
    // Campañas de desparasitación en mayo y de vacunación en noviembre.
    factorMes: (m) => (m === 5 || m === 11 ? 1.8 : m === 1 ? 0.5 : 1),
  },
  {
    categoria: "comisiones_bancarias",
    descripcion: "Comisiones de datáfono y transferencias",
    montoBase: 165_000,
    diaDelMes: 28,
    linea: null,
    factorMes: (m) => (m === 12 ? 1.4 : 1),
  },
  {
    categoria: "laboratorio_externo",
    descripcion: "Laboratorio externo de referencia",
    montoBase: 320_000,
    diaDelMes: 25,
    // ESTE SÍ ES DE UNA LÍNEA: lo que se le paga al laboratorio externo
    // es un gasto directo de laboratorio, y el punto de equilibrio por
    // línea lo necesita separado de los generales.
    linea: "laboratorio",
  },
  {
    categoria: "otros",
    descripcion: "Uniformes, papelería y caja chica",
    montoBase: 55_000,
    diaDelMes: 18,
    linea: null,
  },
];

/**
 * Qué consume cada línea de negocio, por nombre de producto del catálogo
 * de la demostración. La cantidad es por servicio realizado.
 */
const RECETA_POR_LINEA: Record<string, Array<{ producto: string; cantidad: number }>> = {
  consulta: [
    { producto: "Guantes de examen talla M x100", cantidad: 0.02 },
    { producto: "Alcohol 70% 1 l", cantidad: 0.01 },
    { producto: "Gasa esteril 10x10 cm x10", cantidad: 0.1 },
  ],
  laboratorio: [
    { producto: "Jeringa 3 ml con aguja", cantidad: 1 },
    { producto: "Guantes de examen talla M x100", cantidad: 0.02 },
    { producto: "Gasa esteril 10x10 cm x10", cantidad: 0.1 },
  ],
  imagen: [
    { producto: "Guantes de examen talla M x100", cantidad: 0.02 },
    { producto: "Alcohol 70% 1 l", cantidad: 0.02 },
  ],
  cirugia: [
    { producto: "Sutura absorbible 3-0", cantidad: 1 },
    { producto: "Guantes quirurgicos esteriles 7.5", cantidad: 2 },
    { producto: "Gasa esteril 10x10 cm x10", cantidad: 1 },
    { producto: "Clorhexidina jabonosa 1 l", cantidad: 0.05 },
    { producto: "Equipo de venoclisis", cantidad: 1 },
    { producto: "Lactato de Ringer 500 ml", cantidad: 1 },
  ],
  hospitalizacion: [
    { producto: "Lactato de Ringer 500 ml", cantidad: 2 },
    { producto: "Equipo de venoclisis", cantidad: 1 },
    { producto: "Cateter intravenoso 22G", cantidad: 1 },
    { producto: "Guantes de examen talla M x100", cantidad: 0.06 },
  ],
  vacunacion: [
    { producto: "Jeringa 1 ml con aguja", cantidad: 1 },
    { producto: "Alcohol 70% 1 l", cantidad: 0.005 },
  ],
  grooming: [
    { producto: "Shampoo hipoalergenico 250 ml", cantidad: 0.15 },
    { producto: "Acondicionador desenredante 250 ml", cantidad: 0.1 },
    { producto: "Toallitas humedas para mascotas x100", cantidad: 0.05 },
  ],
  farmacia: [
    { producto: "Jeringa 3 ml con aguja", cantidad: 1 },
    { producto: "Alcohol 70% 1 l", cantidad: 0.005 },
  ],
  hotel: [{ producto: "Toallitas humedas para mascotas x100", cantidad: 0.05 }],
  pet_shop: [],
};

export async function sembrarFinanzas(
  db: Ejecutor,
  tenantId: string,
  personaId: string
): Promise<ResultadoFinanzas> {
  // -------------------------------------------------------------------
  // 1. BORRAR LO QUE ESTE SEED CARGÓ ANTES
  // -------------------------------------------------------------------
  await db.query(
    `DELETE FROM fin_gastos WHERE tenant_id = $1 AND descripcion LIKE $2`,
    [tenantId, `%${MARCA_FINANZAS}`]
  );
  await db.query(
    `DELETE FROM fin_gastos_recurrentes WHERE tenant_id = $1 AND descripcion LIKE $2`,
    [tenantId, `%${MARCA_FINANZAS}`]
  );

  const cats = await db.query<{ id: string; codigo: string }>(
    `SELECT id, codigo FROM fin_categorias_gasto WHERE tenant_id = $1`,
    [tenantId]
  );
  const porCodigo = new Map(cats.rows.map((c) => [c.codigo, c.id]));

  // -------------------------------------------------------------------
  // 2. VEINTICUATRO MESES DE GASTOS
  // -------------------------------------------------------------------
  //
  // Los meses los calcula la base, en la zona de la clínica: hacerlo en
  // JavaScript daría el mes de UTC y los últimos días de cada mes
  // caerían en el siguiente.
  const MESES = 24;
  const meses = await db.query<{ mes: string; numero: number }>(
    `SELECT (date_trunc('month', (now() AT TIME ZONE COALESCE(
                (SELECT zona_horaria FROM tenants WHERE id = $1), 'America/Costa_Rica')))
             - (g || ' months')::interval)::date::text AS mes,
            extract(month FROM (date_trunc('month', (now() AT TIME ZONE COALESCE(
                (SELECT zona_horaria FROM tenants WHERE id = $1), 'America/Costa_Rica')))
             - (g || ' months')::interval))::int AS numero
       FROM generate_series(0, $2::int - 1) AS g
      ORDER BY 1`,
    [tenantId, MESES]
  );

  let gastos = 0;
  let total = 0;
  for (const m of meses.rows) {
    for (const g of GASTOS) {
      const catId = porCodigo.get(g.categoria);
      if (!catId) continue;
      const monto = Math.round(g.montoBase * (g.factorMes ? g.factorMes(m.numero) : 1));
      await db.query(
        `INSERT INTO fin_gastos (tenant_id, fecha, categoria_id, descripcion, moneda, monto,
                                 linea_negocio, estado, sin_comprobante, creado_por)
         VALUES ($1, least(($2::date + ($3::int - 1)), ($2::date + interval '1 month - 1 day')::date),
                 $4, $5, 'CRC', $6, $7, 'real', true, $8)`,
        [tenantId, m.mes, g.diaDelMes, catId, `${g.descripcion} ${MARCA_FINANZAS}`, monto, g.linea, personaId]
      );
      gastos++;
      total += monto;
    }
  }

  // -------------------------------------------------------------------
  // 3. LA PLANTILLA DE RECURRENTES
  // -------------------------------------------------------------------
  //
  // Es lo que la clínica configura una vez para no cargar el alquiler a
  // mano cada mes. Sin ella, la pantalla de gastos recurrentes sale
  // vacía aunque haya veinticuatro meses cargados.
  let recurrentes = 0;
  for (const g of GASTOS) {
    const catId = porCodigo.get(g.categoria);
    if (!catId) continue;
    await db.query(
      `INSERT INTO fin_gastos_recurrentes (tenant_id, categoria_id, descripcion, monto_estimado,
                                           moneda, dia_del_mes, linea_negocio, activo)
       VALUES ($1,$2,$3,$4,'CRC',$5,$6,true)`,
      [tenantId, catId, `${g.descripcion} ${MARCA_FINANZAS}`, g.montoBase, g.diaDelMes, g.linea]
    );
    recurrentes++;
  }

  // -------------------------------------------------------------------
  // 4. LA RECETA DE INSUMOS DE CADA SERVICIO
  // -------------------------------------------------------------------
  const presentaciones = await db.query<{ id: string; nombre: string }>(
    `SELECT pr.id, p.nombre
       FROM inv_presentaciones pr JOIN inv_productos p ON p.id = pr.producto_id
      WHERE pr.tenant_id = $1 AND p.activo`,
    [tenantId]
  );
  const porNombre = new Map(presentaciones.rows.map((x) => [x.nombre, x.id]));

  const servicios = await db.query<{ id: string; linea: string | null }>(
    `SELECT id, linea_negocio AS linea FROM inv_servicios WHERE tenant_id = $1 AND activo`,
    [tenantId]
  );

  const faltantes = new Set<string>();
  let conReceta = 0;
  let lineasDeReceta = 0;
  for (const s of servicios.rows) {
    const receta = RECETA_POR_LINEA[s.linea ?? "consulta"] ?? RECETA_POR_LINEA.consulta;
    if (receta.length === 0) continue;
    let puso = false;
    for (const i of receta) {
      const presId = porNombre.get(i.producto);
      if (!presId) {
        faltantes.add(i.producto);
        continue;
      }
      await db.query(
        `INSERT INTO inv_servicio_insumos (tenant_id, servicio_id, presentacion_id, cantidad)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (servicio_id, presentacion_id) DO UPDATE SET cantidad = EXCLUDED.cantidad`,
        [tenantId, s.id, presId, i.cantidad]
      );
      lineasDeReceta++;
      puso = true;
    }
    if (puso) conReceta++;
  }

  return {
    meses: MESES,
    gastos,
    totalGastosCrc: total,
    recurrentes,
    serviciosConReceta: conReceta,
    lineasDeReceta,
    sinProductoParaLaReceta: [...faltantes],
  };
}
