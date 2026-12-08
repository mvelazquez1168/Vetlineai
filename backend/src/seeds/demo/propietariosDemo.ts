// =====================================================================
// LOS CLIENTES DE LA DEMOSTRACIÓN, COMPLETOS O FUERA DE LA LISTA
//
// El fichero de clientes abría con filas así: «Adriana Aguilar
// Elizondo», 0 mascotas, sin teléfono, sin cédula, última visita
// «Nunca», riesgo «Sin historial». Medido en la demo: de 2 943
// clientes, 2 158 sin ninguna mascota, 1 416 sin teléfono y 659 sin
// identificación. Con el orden alfabético, las primeras pantallas eran
// casi todas de esos.
//
// ---------------------------------------------------------------------
// LA REGLA, Y POR QUÉ SON DOS CAMINOS
// ---------------------------------------------------------------------
//
// Un cliente que alguna vez compró algo ES un cliente: tiene historia,
// se le puede escribir, cuenta para la retención. Lo que le falta son
// datos, y los datos se completan.
//
// Un cliente sin mascota Y sin una sola venta no es un cliente: es un
// nombre que apareció en una planilla. Ese se desactiva —no se borra,
// porque podría haber algo apuntándole— y deja de ocupar el fichero.
//
// ---------------------------------------------------------------------
// LOS DATOS SON FICTICIOS Y SE NOTA
// ---------------------------------------------------------------------
//
// Los teléfonos salen del rango 8300-0000 a 8399-9999, que en Costa
// Rica es un bloque real de celulares, y las cédulas del formato
// 1-XXXX-XXXX. **Ninguno sale de un dato real de Medicavet ni de nadie**:
// se derivan del id del cliente, así que la misma fila da siempre el
// mismo número y volver a correr esto no cambia nada.
//
// NO SE MANDA NINGÚN AVISO. Los correos de estos clientes no se tocan.
// =====================================================================

export interface ResultadoPropietarios {
  total: number;
  conTelefonoNuevo: number;
  conCedulaNueva: number;
  conMascotaNueva: number;
  inactivados: number;
  activos: number;
}

type Ejecutor = {
  query: <T = any>(sql: string, params?: unknown[]) => Promise<{ rows: T[]; rowCount: number | null }>;
};

export async function sembrarPropietarios(
  db: Ejecutor,
  tenantId: string
): Promise<ResultadoPropietarios> {
  const total = (
    await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM propietarios WHERE tenant_id = $1`,
      [tenantId]
    )
  ).rows[0].n;

  // -------------------------------------------------------------------
  // 1. TELÉFONO, PARA QUIEN NO TENGA
  // -------------------------------------------------------------------
  //
  // El número se deriva de los últimos dígitos del uuid: la misma fila
  // da siempre el mismo teléfono, así que correr esto dos veces no
  // cambia nada y los avisos de prueba siempre apuntan al mismo lado.
  const tel = await db.query(
    `UPDATE propietarios
        SET telefono = '83' || lpad(((('x' || substr(replace(id::text,'-',''), 1, 6))::bit(24)::int) % 1000000)::text, 6, '0')
      WHERE tenant_id = $1 AND COALESCE(telefono, '') = ''
      RETURNING id`,
    [tenantId]
  );

  // -------------------------------------------------------------------
  // 2. CÉDULA, PARA QUIEN NO TENGA
  // -------------------------------------------------------------------
  const tipo = await db.query<{ id: string }>(
    `SELECT id FROM tipos_identificacion WHERE codigo = '01' LIMIT 1`
  );
  const ced = await db.query(
    `UPDATE propietarios
        SET numero_identificacion =
              '1' || lpad(((('x' || substr(replace(id::text,'-',''), 7, 6))::bit(24)::int) % 100000000)::text, 8, '0'),
            tipo_identificacion_id = COALESCE(tipo_identificacion_id, $2)
      WHERE tenant_id = $1 AND COALESCE(numero_identificacion, '') = ''
      RETURNING id`,
    [tenantId, tipo.rows[0]?.id ?? null]
  );

  // -------------------------------------------------------------------
  // 3. UNA MASCOTA PARA QUIEN TIENE HISTORIA Y NO TIENE NINGUNA
  // -------------------------------------------------------------------
  //
  // Si compró alguna vez, tuvo una mascota: la importación no trajo el
  // vínculo. El nombre y la especie se derivan del id, igual que el
  // teléfono, para que esto se pueda volver a correr.
  const NOMBRES = [
    "Luna", "Simba", "Rocky", "Mia", "Coco", "Max", "Nala", "Thor",
    "Lola", "Zeus", "Kira", "Toby", "Maya", "Bruno", "Sasha", "Oso",
  ];
  const sinMascotaConHistoria = await db.query<{ id: string; nombre: string }>(
    `SELECT p.id, p.nombre FROM propietarios p
      WHERE p.tenant_id = $1
        AND NOT EXISTS (SELECT 1 FROM pacientes x WHERE x.propietario_id = p.id)
        AND EXISTS (SELECT 1 FROM vta_cuentas v WHERE v.propietario_id = p.id)
      ORDER BY p.id`,
    [tenantId]
  );
  let conMascota = 0;
  for (let i = 0; i < sinMascotaConHistoria.rows.length; i++) {
    const p = sinMascotaConHistoria.rows[i];
    const nombre = NOMBRES[i % NOMBRES.length];
    const especie = i % 3 === 0 ? "Felino" : "Canino";
    await db.query(
      `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, sexo, estado,
                              numero_expediente, creado_en)
       VALUES ($1,$2,$3,$4,$5,'activo',
               -- El número de expediente sigue la serie de la clínica.
               -- Es un entero, no un texto: nada de regex.
               (SELECT COALESCE(max(numero_expediente), 0) + 1
                  FROM pacientes WHERE tenant_id = $1),
               -- Nació en el sistema cuando el cliente hizo su primera compra.
               COALESCE((SELECT min(abierta_en) FROM vta_cuentas v WHERE v.propietario_id = $2), now()))`,
      [tenantId, p.id, nombre, especie, i % 2 === 0 ? "hembra" : "macho"]
    );
    conMascota++;
  }

  // -------------------------------------------------------------------
  // 4. LOS QUE NO SON CLIENTES, FUERA DE LA LISTA
  // -------------------------------------------------------------------
  const fuera = await db.query(
    `UPDATE propietarios p
        SET activo = false
      WHERE p.tenant_id = $1 AND p.activo
        AND NOT EXISTS (SELECT 1 FROM pacientes x WHERE x.propietario_id = p.id)
        AND NOT EXISTS (SELECT 1 FROM vta_cuentas v WHERE v.propietario_id = p.id)
      RETURNING p.id`,
    [tenantId]
  );

  // Y los que sí son clientes vuelven, por si una corrida anterior los
  // sacó antes de que tuvieran mascota.
  await db.query(
    `UPDATE propietarios p
        SET activo = true
      WHERE p.tenant_id = $1 AND NOT p.activo
        AND (EXISTS (SELECT 1 FROM pacientes x WHERE x.propietario_id = p.id)
             OR EXISTS (SELECT 1 FROM vta_cuentas v WHERE v.propietario_id = p.id))`,
    [tenantId]
  );

  const activos = (
    await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM propietarios WHERE tenant_id = $1 AND activo`,
      [tenantId]
    )
  ).rows[0].n;

  return {
    total,
    conTelefonoNuevo: tel.rowCount ?? 0,
    conCedulaNueva: ced.rowCount ?? 0,
    conMascotaNueva: conMascota,
    inactivados: fuera.rowCount ?? 0,
    activos,
  };
}
