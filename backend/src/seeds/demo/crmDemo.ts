// =====================================================================
// CAMPAÑAS E INICIATIVAS DE LA CLÍNICA DE DEMOSTRACIÓN
//
// El CRM de la demo tenía 3 959 interacciones y 1 015 oportunidades
// —eso vino con la importación— pero **cero campañas y cero
// iniciativas**. Son las dos pantallas donde se ve que el CRM hace algo
// y no solo registra: una campaña con su grupo de control y su venta
// atribuida, y una iniciativa con su métrica antes y después.
//
// ---------------------------------------------------------------------
// EL GRUPO DE CONTROL NO ES UN ADORNO
// ---------------------------------------------------------------------
//
// Cada campaña aparta un porcentaje de la lista y NO le escribe. Al
// medir, la diferencia entre los que recibieron y los que no es lo
// único que distingue «la campaña funcionó» de «esos clientes iban a
// volver igual». Las campañas de la demo lo tienen porque es la
// conversación que hay que poder tener delante de un cliente.
//
// NO SE MANDA NADA. Las campañas nacen con `enviada_en` en el pasado y
// sus destinatarios ya marcados: son historia, no una cola de envío.
// Ningún correo sale de acá.
// =====================================================================

/**
 * CÓMO SE RECONOCE LO QUE ESTE SEED CREÓ, SIN QUE SE VEA EN PANTALLA.
 *
 * La primera versión colgaba «[seed-demo]» del nombre de la campaña y
 * del título de la iniciativa. Funcionaba para volver a correr el seed
 * y se veía horrible en la demostración: «Vacunación al día
 * [seed-demo]» en la lista de campañas, delante de un cliente.
 *
 * La marca va en un campo que la pantalla no muestra: el motivo de
 * autoaprobación de la campaña y el `a_pedido_de` de la iniciativa.
 */
const MOTIVO_SEED = "Demostración: no se envió nada";
// `iniciativas.a_pedido_de` es un uuid, no un texto: no sirve de marca.
// Las del seed se reconocen por su título exacto, que es fijo.

export interface ResultadoCrm {
  campanas: number;
  destinatarios: number;
  conVenta: number;
  iniciativas: number;
}

type Ejecutor = {
  query: <T = any>(sql: string, params?: unknown[]) => Promise<{ rows: T[]; rowCount: number | null }>;
};

interface CampanaDemo {
  nombre: string;
  canal: "correo" | "whatsapp";
  asunto: string;
  cuerpo: string;
  /** `crm_campanas.oferta` es jsonb, no una frase. */
  oferta: Record<string, unknown> | null;
  /** Hace cuántos días arrancó. */
  haceDias: number;
  ventanaDias: number;
  controlPct: number;
  /** Cuántos clientes recibieron y cuántos de ellos volvieron. */
  cuantos: number;
  convierten: number;
}

const CAMPANAS: CampanaDemo[] = [
  {
    nombre: "Vacunación al día",
    canal: "correo",
    asunto: "A {paciente} le toca su refuerzo",
    cuerpo:
      "Hola. Según nuestro expediente, a {paciente} le corresponde el refuerzo anual este mes. " +
      "Responda este correo o llámenos y le damos una cita.",
    oferta: null,
    haceDias: 52,
    ventanaDias: 30,
    controlPct: 15,
    cuantos: 180,
    convierten: 47,
  },
  {
    nombre: "Clientes que no vuelven hace 8 meses",
    canal: "correo",
    asunto: "Hace rato que no vemos a {paciente}",
    cuerpo:
      "Hola. Hace ocho meses que no atendemos a {paciente} y queremos saber cómo está. " +
      "Si quiere traerlo a un control, tenemos espacio esta semana.",
    oferta: { tipo: "consulta_sin_costo", texto: "Control sin costo de consulta" },
    haceDias: 34,
    ventanaDias: 45,
    controlPct: 20,
    cuantos: 140,
    convierten: 22,
  },
  {
    nombre: "Desparasitación de temporada lluviosa",
    canal: "whatsapp",
    asunto: "Desparasitación de temporada",
    cuerpo:
      "Con las lluvias aumentan las pulgas y las garrapatas. Si quiere, le agendamos la " +
      "desparasitación de {paciente} esta semana.",
    oferta: { tipo: "descuento", pct: 10, texto: "10% en antiparasitarios aplicados en la clínica" },
    haceDias: 12,
    ventanaDias: 30,
    controlPct: 10,
    cuantos: 95,
    convierten: 31,
  },
];

interface IniciativaDemo {
  titulo: string;
  diagnostico: string;
  accion: string;
  metrica: string;
  valorInicial: number;
  valorFinal: number | null;
  horizonteDias: 30 | 60 | 90;
  haceDias: number;
}

// `iniciativas.accion` admite 32 caracteres y `diagnostico` 48: son
// etiquetas cortas, no prosa. El texto largo de una iniciativa vive en
// la conversación con el asesor, no acá.
const INICIATIVAS: IniciativaDemo[] = [
  {
    titulo: "Recuperar los clientes de grooming",
    diagnostico: "Grooming cayó 18% contra el trimestre",
    accion: "Llamar a quienes no vuelven",
    metrica: "ingresos_grooming",
    valorInicial: 73278,
    valorFinal: 118400,
    horizonteDias: 60,
    haceDias: 75,
  },
  {
    titulo: "Bajar las citas que nadie confirma",
    diagnostico: "Una de cada cinco citas sin confirmar",
    accion: "Recordatorio 26 horas antes",
    metrica: "inasistencias_pct",
    valorInicial: 11.4,
    valorFinal: null,
    horizonteDias: 30,
    haceDias: 12,
  },
  {
    titulo: "Completar el CABYS del catálogo",
    diagnostico: "197 servicios sin CABYS, y enero factura",
    accion: "Asignar el CABYS por familia",
    metrica: "servicios_sin_cabys",
    valorInicial: 197,
    valorFinal: 0,
    horizonteDias: 30,
    haceDias: 20,
  },
];

export async function sembrarCrm(
  db: Ejecutor,
  tenantId: string,
  personaId: string
): Promise<ResultadoCrm> {
  // Lo de la corrida anterior.
  await db.query(
    `DELETE FROM crm_campanas WHERE tenant_id = $1 AND autoaprobada_motivo = $2`,
    [tenantId, MOTIVO_SEED]
  );
  await db.query(
    `DELETE FROM iniciativas WHERE tenant_id = $1 AND titulo = ANY($2)`,
    [tenantId, INICIATIVAS.map((i) => i.titulo)]
  );

  const clientes = await db.query<{ id: string }>(
    `SELECT id FROM propietarios WHERE tenant_id = $1 AND activo ORDER BY id LIMIT 400`,
    [tenantId]
  );
  if (clientes.rows.length === 0) {
    return { campanas: 0, destinatarios: 0, conVenta: 0, iniciativas: 0 };
  }

  let destinatarios = 0;
  let conVenta = 0;
  for (let k = 0; k < CAMPANAS.length; k++) {
    const c = CAMPANAS[k];
    const camp = await db.query<{ id: string }>(
      `INSERT INTO crm_campanas
         (tenant_id, nombre, canal, asunto, cuerpo, oferta, desde, hasta, ventana_dias,
          control_pct, estado, creado_por, creado_en, aprobada_por, aprobada_en, enviada_en,
          autoaprobada, autoaprobada_motivo)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,
               (now() - ($7::text || ' days')::interval)::date,
               (now() - ($7 || ' days')::interval + ($8 || ' days')::interval)::date,
               $8::int, $9, 'enviada', $10,
               now() - ($7 || ' days')::interval,
               NULL, now() - ($7 || ' days')::interval,
               now() - ($7 || ' days')::interval,
               true, $11)
       RETURNING id`,
      [
        tenantId,
        c.nombre,
        c.canal,
        c.asunto,
        c.cuerpo,
        c.oferta === null ? null : JSON.stringify(c.oferta),
        String(c.haceDias),
        String(c.ventanaDias),
        c.controlPct,
        personaId,
        MOTIVO_SEED,
      ]
    );

    // LOS DESTINATARIOS, con su grupo. El control sale del mismo sorteo
    // estable —por posición— para que volver a correr el seed arme los
    // mismos grupos y los números no bailen entre una corrida y otra.
    const cuantos = Math.min(c.cuantos, clientes.rows.length);
    for (let i = 0; i < cuantos; i++) {
      const p = clientes.rows[(i * 7 + k * 31) % clientes.rows.length];
      const esControl = i % Math.max(2, Math.round(100 / c.controlPct)) === 0;
      const convierte = !esControl && i < c.convierten;
      await db.query(
        `INSERT INTO crm_campana_destinatarios
           (campana_id, tenant_id, propietario_id, grupo, motivo, enviado_en,
            venta_atribuida, medido_en)
         VALUES ($1,$2,$3,$4::text,$5,
                 CASE WHEN $4::text = 'envio' THEN now() - ($6 || ' days')::interval END,
                 $7,
                 now() - ($6 || ' days')::interval + ($8 || ' days')::interval)
         ON CONFLICT DO NOTHING`,
        [
          camp.rows[0].id,
          tenantId,
          p.id,
          esControl ? "control" : "envio",
          esControl ? "Apartado para medir" : "Cumple la regla del segmento",
          String(c.haceDias),
          convierte ? 18000 + ((i * 1300) % 42000) : null,
          String(c.ventanaDias),
        ]
      );
      destinatarios++;
      if (convierte) conVenta++;
    }
  }

  let iniciativas = 0;
  for (const i of INICIATIVAS) {
    await db.query(
      `INSERT INTO iniciativas
         (tenant_id, titulo, diagnostico, accion, metrica, valor_inicial, horizonte_dias,
          vence_en, valor_final, medido_en, resultado, estado, creado_en)
       VALUES ($1,$2,$3,$4,$5,$6,$7::int,
               (now() - ($8 || ' days')::interval + ($7 || ' days')::interval)::date,
               $9,
               CASE WHEN $9::numeric IS NULL THEN NULL
                    ELSE now() - ($8 || ' days')::interval + ($7::text || ' days')::interval END,
               CASE WHEN $9::numeric IS NULL THEN NULL
                    WHEN $9::numeric > $6::numeric THEN 'mejoro'
                    WHEN $9::numeric < $6::numeric THEN 'mejoro'
                    ELSE 'igual' END,
               CASE WHEN $9::numeric IS NULL THEN 'en_curso' ELSE 'medida' END,
               now() - ($8 || ' days')::interval)`,
      [
        tenantId,
        i.titulo,
        i.diagnostico,
        i.accion,
        i.metrica,
        i.valorInicial,
        i.horizonteDias,
        String(i.haceDias),
        i.valorFinal,
      ]
    );
    iniciativas++;
  }

  return { campanas: CAMPANAS.length, destinatarios, conVenta, iniciativas };
}
