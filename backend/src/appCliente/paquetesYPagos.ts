import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// PAQUETES Y PAGOS — fase 4, punto 1 (pantalla 15).
//
// ---------------------------------------------------------------------
// NO HAY TABLA NUEVA, NI UNA SOLA
// ---------------------------------------------------------------------
//
// Los paquetes son `fid_paquetes` con sus saldos en
// `fid_paquete_saldos`; las compras son `vta_cuentas` con sus
// `vta_cargos`; el comprobante electrónico cuelga de
// `vta_cobros.comprobante_id`. Todo existe y todo es de la clínica.
//
// Lo único que este archivo agrega es el RECORTE: qué de eso puede ver
// el cliente y cómo se le dice. Copiar cualquiera de esos datos a una
// tabla «de la app» habría creado un segundo saldo que algún día no
// coincide con el de la caja, y el cliente creería el que le conviene.
//
// ---------------------------------------------------------------------
// LO QUE NO EXISTE NO SE DIBUJA
// ---------------------------------------------------------------------
//
// El prompt lo pide con esas palabras: «si la clínica no emite
// comprobantes electrónicos en Vetline todavía, se muestra solo lo que
// exista, sin botones rotos». Por eso `comprobanteId` y `tiqueteId`
// viajan nulos y la pantalla decide con eso, en vez de ofrecer una
// descarga que devuelve 404.
// ---------------------------------------------------------------------

export interface ComponenteDelPaquete {
  nombre: string;
  total: number;
  usado: number;
  quedan: number;
  /** «Quedan 2 de 4». La arma el servidor para no repetirla en la app. */
  lectura: string;
}

export interface PaqueteDelCliente {
  id: string;
  nombre: string;
  pacienteId: string | null;
  paciente: string | null;
  estado: "vigente" | "agotado" | "vencido" | "congelado" | "cancelado";
  venceEn: string;
  compradoEn: string;
  componentes: ComponenteDelPaquete[];
}

export async function paquetesDe(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<{ vigentes: PaqueteDelCliente[]; anteriores: PaqueteDelCliente[] }> {
  const r = await db.query<{
    id: string;
    nombre: string;
    paciente_id: string | null;
    paciente: string | null;
    estado: PaqueteDelCliente["estado"];
    vence_en: string;
    comprado_en: string;
  }>(
    `SELECT q.id, pl.nombre, q.paciente_id, pa.nombre AS paciente,
            q.estado, q.vence_en::text, q.comprado_en::text
       FROM fid_paquetes q
       JOIN fid_paquete_plantillas pl ON pl.id = q.plantilla_id
       LEFT JOIN pacientes pa ON pa.id = q.paciente_id
      WHERE q.tenant_id = $1 AND q.propietario_id = $2
        AND q.estado <> 'cancelado'
      ORDER BY (q.estado = 'vigente') DESC, q.vence_en DESC`,
    [tenantId, propietarioId]
  );
  if (r.rows.length === 0) return { vigentes: [], anteriores: [] };

  const saldos = await db.query<{
    paquete_id: string;
    nombre: string;
    total: string;
    usado: string;
  }>(
    // `c.etiqueta` Y NO `c.nombre`: la columna de
    // `fid_paquete_componentes` se llama `etiqueta`. La versión
    // anterior pedía `nombre`, que no existe, así que la pantalla 15
    // devolvía 500 para cualquier cliente CON un paquete —y 200 para
    // el que no tenía ninguno, porque ahí esta consulta no corre.
    // Lo encontró el verificador de la fase 4.
    `SELECT s.paquete_id, c.etiqueta AS nombre, s.total::text, s.usado::text
       FROM fid_paquete_saldos s
       JOIN fid_paquete_componentes c ON c.id = s.componente_id
      WHERE s.tenant_id = $1 AND s.paquete_id = ANY($2::uuid[])
      ORDER BY c.orden, c.etiqueta`,
    [tenantId, r.rows.map((f) => f.id)]
  );

  const porPaquete = new Map<string, ComponenteDelPaquete[]>();
  for (const s of saldos.rows) {
    const total = Number(s.total);
    const usado = Number(s.usado);
    const quedan = Math.max(0, total - usado);
    // SIN DECIMALES CUANDO SON ENTEROS. «Quedan 2,00 de 4,00» en una
    // app que le habla al dueño de un perro es ruido.
    const n = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(2).replace(".", ","));
    porPaquete.set(s.paquete_id, [
      ...(porPaquete.get(s.paquete_id) ?? []),
      {
        nombre: s.nombre,
        total,
        usado,
        quedan,
        lectura: quedan === 0 ? "Ya lo usó todo" : `Quedan ${n(quedan)} de ${n(total)}`,
      },
    ]);
  }

  const todos = r.rows.map((f) => ({
    id: f.id,
    nombre: f.nombre,
    pacienteId: f.paciente_id,
    paciente: f.paciente,
    estado: f.estado,
    venceEn: f.vence_en,
    compradoEn: f.comprado_en,
    componentes: porPaquete.get(f.id) ?? [],
  }));

  return {
    vigentes: todos.filter((p) => p.estado === "vigente" || p.estado === "congelado"),
    anteriores: todos.filter((p) => p.estado !== "vigente" && p.estado !== "congelado"),
  };
}

// ---------------------------------------------------------------------
// LAS COMPRAS
// ---------------------------------------------------------------------

export interface LineaDeCompra {
  descripcion: string;
  paciente: string | null;
  monto: number;
  /** «Cubierto por paquete» cuando salió en cero por un consumo. */
  cubiertoPorPaquete: boolean;
}

export interface CompraDelCliente {
  id: string;
  fecha: string;
  total: number;
  lineas: LineaDeCompra[];
  /** `null` si la clínica todavía no emite comprobantes en Vetline. */
  comprobanteId: string | null;
  tipoComprobante: string | null;
}

export async function comprasDe(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  limite = 30
): Promise<CompraDelCliente[]> {
  const cuentas = await db.query<{
    id: string;
    cerrada_en: string;
    comprobante_id: string | null;
    tipo_comprobante: string | null;
  }>(
    `SELECT cu.id, cu.cerrada_en::text,
            -- EL COMPROBANTE SOLO SI HACIENDA LO ACEPTÓ. Uno rechazado
            -- existe en la tabla y no sirve para nada: darle un botón
            -- de descarga al cliente sería entregarle un documento que
            -- no vale. El aceptado parcial tambien cuenta: esta
            -- aceptado, con observaciones que son de la clinica.
            (SELECT co.comprobante_id FROM vta_cobros co
               JOIN fact_comprobantes fc ON fc.id = co.comprobante_id
              WHERE co.cuenta_id = cu.id
                AND fc.estado IN ('aceptado', 'aceptado_parcial')
              ORDER BY co.creado_en LIMIT 1) AS comprobante_id,
            (SELECT fc.tipo_comprobante FROM vta_cobros co
               JOIN fact_comprobantes fc ON fc.id = co.comprobante_id
              WHERE co.cuenta_id = cu.id
                AND fc.estado IN ('aceptado', 'aceptado_parcial')
              ORDER BY co.creado_en LIMIT 1) AS tipo_comprobante
       FROM vta_cuentas cu
      WHERE cu.tenant_id = $1 AND cu.propietario_id = $2
        AND cu.estado = 'cobrada' AND cu.cerrada_en IS NOT NULL
      ORDER BY cu.cerrada_en DESC
      LIMIT $3`,
    [tenantId, propietarioId, limite]
  );
  if (cuentas.rows.length === 0) return [];

  const cargos = await db.query<{
    cuenta_id: string;
    descripcion: string;
    paciente: string | null;
    cantidad: string;
    precio_unitario: string;
    descuento: string | null;
    por_paquete: boolean;
  }>(
    `SELECT g.cuenta_id, g.descripcion, pa.nombre AS paciente,
            g.cantidad::text, g.precio_unitario::text, g.descuento::text,
            EXISTS (SELECT 1 FROM fid_paquete_consumos k WHERE k.cargo_id = g.id)
              AS por_paquete
       FROM vta_cargos g
       LEFT JOIN pacientes pa ON pa.id = g.paciente_id
      WHERE g.tenant_id = $1 AND g.cuenta_id = ANY($2::uuid[])
        AND g.anulado_en IS NULL
      ORDER BY g.creado_en`,
    [tenantId, cuentas.rows.map((c) => c.id)]
  );

  const porCuenta = new Map<string, LineaDeCompra[]>();
  for (const g of cargos.rows) {
    const bruto = Number(g.cantidad) * Number(g.precio_unitario);
    const monto = bruto - Number(g.descuento ?? 0);
    porCuenta.set(g.cuenta_id, [
      ...(porCuenta.get(g.cuenta_id) ?? []),
      {
        descripcion: g.descripcion,
        paciente: g.paciente,
        monto,
        // CUBIERTO POR PAQUETE ES UN CERO CON MOTIVO. Una línea que
        // vale ₡15 000 y se cobra ₡0 porque el paquete la cubrió no es
        // lo mismo que una línea gratis, y el cliente lee la
        // diferencia.
        // «CUBIERTO POR PAQUETE» LO DICE `fid_paquete_consumos`, no el
        // monto.
        //
        // DEFECTO QUE ESTO CIERRA, visto en la pasada visual de la
        // demo: acá decía `bruto > 0 && monto === 0`, o sea «tenía
        // precio y quedó en cero por un descuento». Pero la caja NO
        // descuenta un consumo de paquete: `consumoPaquetes.ts` le
        // pone `precio_unitario = 0`. Con eso `bruto` es 0 y la
        // condición nunca se cumplía: la etiqueta no podía aparecer
        // nunca, y la línea se mostraba como «₡0», que al cliente le
        // dice que le regalaron algo en vez de que usó su paquete.
        cubiertoPorPaquete: g.por_paquete === true,
      },
    ]);
  }

  return cuentas.rows.map((c) => {
    const lineas = porCuenta.get(c.id) ?? [];
    return {
      id: c.id,
      fecha: c.cerrada_en.slice(0, 10),
      total: lineas.reduce((s, l) => s + l.monto, 0),
      lineas,
      comprobanteId: c.comprobante_id,
      tipoComprobante: c.tipo_comprobante,
    };
  });
}

/**
 * ¿Este comprobante es de este cliente?
 *
 * Se pregunta ANTES de entregar el PDF y no se confía en que el
 * identificador vino de la lista: la lista se arma en el servidor, pero
 * la petición la arma el teléfono y puede traer cualquier UUID.
 */
export async function elComprobanteEsDe(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  comprobanteId: string
): Promise<boolean> {
  const r = await db.query(
    `SELECT 1
       FROM fact_comprobantes fc
       JOIN vta_cobros co ON co.comprobante_id = fc.id
       JOIN vta_cuentas cu ON cu.id = co.cuenta_id
      WHERE fc.id = $1 AND fc.tenant_id = $2 AND cu.propietario_id = $3
        AND fc.estado IN ('aceptado', 'aceptado_parcial')
      LIMIT 1`,
    [comprobanteId, tenantId, propietarioId]
  );
  return r.rows.length > 0;
}

/**
 * El comprobante de la visita, para el botón del informe.
 *
 * EL CAMINO ES `vta_cargos.origen = 'atencion'`, que es el único
 * vínculo real entre lo que se cobró y la atención: `vta_cuentas` no
 * tiene `atencion_id` —una cuenta puede juntar la consulta, el alimento
 * y la vacuna de otra mascota— y los cargos sí lo tienen, uno por uno.
 *
 * DEVUELVE `null` CON MÁS DE UNA CUENTA. Si la visita se cobró en dos
 * cuentas distintas, cuál es «la factura de la visita» no tiene una
 * respuesta: el botón no aparece y el cliente las ve todas en la
 * pantalla 15, con su fecha. Elegir una al azar sería darle el
 * documento equivocado.
 */
export async function comprobanteDeLaVisita(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  atencionId: string
): Promise<string | null> {
  const r = await db.query<{ comprobante_id: string }>(
    `SELECT DISTINCT fc.id AS comprobante_id
       FROM vta_cargos ca
       JOIN vta_cuentas cu ON cu.id = ca.cuenta_id
       JOIN vta_cobros co ON co.cuenta_id = cu.id
       JOIN fact_comprobantes fc ON fc.id = co.comprobante_id
      WHERE ca.tenant_id = $1 AND ca.origen = 'atencion' AND ca.origen_id = $3
        AND ca.anulado_en IS NULL
        AND cu.propietario_id = $2
        AND fc.estado IN ('aceptado', 'aceptado_parcial')`,
    [tenantId, propietarioId, atencionId]
  );
  return r.rows.length === 1 ? r.rows[0].comprobante_id : null;
}
