import { PoolClient } from "pg";
import { hoyEnLaClinica} from "../fecha";
import { registrarInteraccion } from "../crm/interacciones";

// ---------------------------------------------------------------------
// CONSUMO AUTOMÁTICO DE PAQUETES — prompt 15b, §A3.
//
// Cuando en la atención, en grooming o en caja aparece algo que el
// paquete del cliente cubre, el sistema lo detecta y propone usarlo.
//
// ---------------------------------------------------------------------
// TRES REGLAS QUE DECIDEN SOLAS, Y POR QUÉ ASÍ
// ---------------------------------------------------------------------
//
//   1. **PRIMERO EL QUE VENCE ANTES.** Si dos paquetes cubren lo mismo,
//      se usa el que se vence primero. Al revés, el cliente perdería
//      sesiones de uno mientras gastaba las del otro, y eso es plata que
//      pagó.
//   2. **EL INTERVALO MÍNIMO SE RESPETA Y SE PUEDE AUTORIZAR.** Una
//      desparasitación cada 30 días no se puede usar dos veces en una
//      semana: no es una regla administrativa, es la indicación del
//      producto. Pero la clínica puede tener un motivo —el cliente se va
//      de viaje—, así que se puede autorizar con permiso y queda
//      registrado quién y por qué.
//   3. **LA PROPUESTA VIENE ACTIVADA Y SE PUEDE DESMARCAR.** El cliente
//      pagó el paquete: lo normal es usarlo. Pero a veces prefiere
//      pagarlo aparte y guardarse la sesión, y eso lo decide él.
//
// ---------------------------------------------------------------------
// EL CARGO QUEDA EN ₡0, Y ESO TIENE UNA CONSECUENCIA QUE HAY QUE SABER
// ---------------------------------------------------------------------
//
// El prompt lo pide así: «la línea queda a ₡0 con la referencia al
// paquete». El ingreso de esa sesión NO está en el cargo: está en
// `fid_paquete_consumos.valor_reconocido`.
//
// Por eso el diccionario del 12 suma ese valor como ingreso de la línea
// (ver `finanzas/costos.ts`): sin eso, una vacuna consumida del paquete
// aparecería con costo y sin ingreso, y el margen de vacunación se iría
// a negativo por una venta que SÍ se cobró —hace tres meses, cuando el
// cliente compró el paquete—.
// ---------------------------------------------------------------------

export class ConsumoInvalido extends Error {}

export interface CoberturaPosible {
  paqueteId: string;
  paqueteNombre: string;
  componenteId: string;
  componenteEtiqueta: string;
  /** Lo que queda de ese componente. */
  disponible: number;
  valorReferencia: number;
  venceEn: string;
  /** `null` si se puede usar; el motivo si no. */
  bloqueo: string | null;
  /** Se puede usar igual con el permiso de autorizar. */
  autorizable: boolean;
}

/**
 * ¿Algún paquete del cliente cubre esto?
 *
 * Devuelve las coberturas ORDENADAS por vencimiento, con su bloqueo si
 * lo hay. Quien llama usa la primera sin bloqueo.
 */
export async function coberturas(
  db: PoolClient,
  tenantId: string,
  d: {
    propietarioId: string;
    pacienteId?: string | null;
    presentacionId?: string | null;
    servicioId?: string | null;
  }
): Promise<CoberturaPosible[]> {
  if (!d.presentacionId && !d.servicioId) return [];

  const r = await db.query<{
    paquete_id: string;
    paquete_nombre: string;
    componente_id: string;
    etiqueta: string;
    disponible: string;
    valor_referencia: string;
    factura_al: string;
    vence_en: string;
    intervalo_min_dias: number | null;
    ultimo_uso_en: string | null;
    paquete_paciente_id: string | null;
    alcance: string;
    estado: string;
  }>(
    `SELECT q.id AS paquete_id,
            pl.nombre AS paquete_nombre,
            c.id AS componente_id,
            c.etiqueta,
            -- LO RESERVADO TAMBIEN SE DESCUENTA (revision de la tarde
            -- del 2026-11-30, §5): si una cita ya comprometio la
            -- sesion, esa sesion no esta disponible para otra cosa. Sin
            -- esto, el paquete de cinco baños aceptaba seis citas.
            (s.total - s.usado - s.reservado)::text AS disponible,
            s.valor_referencia::text,
            q.vence_en::text,
            c.intervalo_min_dias,
            s.ultimo_uso_en::text,
            q.paciente_id AS paquete_paciente_id,
            pl.alcance,
            q.estado
       FROM fid_paquetes q
       JOIN fid_paquete_plantillas pl ON pl.id = q.plantilla_id
       JOIN fid_paquete_saldos s ON s.paquete_id = q.id
       JOIN fid_paquete_componentes c ON c.id = s.componente_id
      WHERE q.tenant_id = $1
        AND q.propietario_id = $2
        AND q.estado IN ('vigente', 'congelado')
        AND s.usado + s.reservado < s.total
        AND (
          -- El componente cubre exactamente esto…
          ($3::uuid IS NOT NULL AND c.presentacion_id = $3::uuid)
          OR ($4::uuid IS NOT NULL AND c.servicio_id = $4::uuid)
          -- …o lo cubre por grupo: «cualquiera de esta lista».
          OR ($3::uuid IS NOT NULL AND c.grupo IS NOT NULL
              AND c.grupo -> 'presentaciones' @> to_jsonb($3::text))
          OR ($4::uuid IS NOT NULL AND c.grupo IS NOT NULL
              AND c.grupo -> 'servicios' @> to_jsonb($4::text))
        )
      ORDER BY q.vence_en, q.comprado_en`,
    [tenantId, d.propietarioId, d.presentacionId ?? null, d.servicioId ?? null]
  );

  const hoy = await hoyEnLaClinica(db, tenantId);
  return r.rows.map((f) => {
    let bloqueo: string | null = null;
    let autorizable = false;

    if (f.estado === "congelado") {
      bloqueo = "el paquete está congelado";
    } else if (f.vence_en < hoy) {
      bloqueo = `el paquete venció el ${f.vence_en}`;
    } else if (
      f.alcance === "una_mascota" &&
      f.paquete_paciente_id &&
      d.pacienteId &&
      f.paquete_paciente_id !== d.pacienteId
    ) {
      bloqueo = "el paquete es de otra mascota";
    } else if (f.intervalo_min_dias && f.ultimo_uso_en) {
      const permitidoDesde = sumarDias(f.ultimo_uso_en, f.intervalo_min_dias);
      if (hoy < permitidoDesde) {
        bloqueo =
          `la última vez fue el ${f.ultimo_uso_en} y el paquete pide ` +
          `${f.intervalo_min_dias} días entre usos: se puede usar desde el ${permitidoDesde}`;
        // ESTE SÍ SE PUEDE AUTORIZAR: es una regla de la clínica, no del
        // estado del paquete.
        autorizable = true;
      }
    }

    return {
      paqueteId: f.paquete_id,
      paqueteNombre: f.paquete_nombre,
      componenteId: f.componente_id,
      componenteEtiqueta: f.etiqueta,
      disponible: Number(f.disponible),
      valorReferencia: Number(f.valor_referencia),
      venceEn: f.vence_en,
      bloqueo,
      autorizable,
    };
  });
}

/** La primera cobertura usable, que es la del paquete que vence antes. */
export async function mejorCobertura(
  db: PoolClient,
  tenantId: string,
  d: Parameters<typeof coberturas>[2]
): Promise<CoberturaPosible | null> {
  const todas = await coberturas(db, tenantId, d);
  return todas.find((c) => c.bloqueo === null) ?? null;
}

export interface ResultadoConsumo {
  consumoId: string;
  paqueteId: string;
  valorReconocido: number;
  /** Lo que queda después de este uso. */
  disponible: number;
  /** El paquete se terminó con este uso: hay que ofrecer la renovación. */
  agotado: boolean;
  avisos: string[];
}

/**
 * Consume una sesión del paquete.
 *
 * SE HACE EN LA MISMA TRANSACCIÓN QUE EL CARGO. El `UPDATE` del saldo
 * lleva `usado + cantidad <= total` en el `WHERE`, así que dos cajas que
 * intenten usar la última sesión a la vez no la usan dos veces: la
 * segunda afecta cero filas y falla. El CHECK de la tabla es el cinturón
 * y este `WHERE` es el tirante.
 */
export async function consumir(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  d: {
    paqueteId: string;
    componenteId: string;
    cargoId?: string | null;
    pacienteId?: string | null;
    atencionId?: string | null;
    cantidad?: number;
    presentacionId?: string | null;
    servicioId?: string | null;
    /** Para saltear el intervalo mínimo. Exige el permiso de quien llama. */
    autorizadoPor?: string | null;
    autorizacionMotivo?: string | null;
  }
): Promise<ResultadoConsumo> {
  const cantidad = d.cantidad ?? 1;
  if (!(cantidad > 0)) throw new ConsumoInvalido("La cantidad tiene que ser mayor que cero.");

  const saldo = await db.query<{
    id: string;
    total: string;
    usado: string;
    valor_referencia: string;
    intervalo_min_dias: number | null;
    ultimo_uso_en: string | null;
    estado: string;
    vence_en: string;
    propietario_id: string;
    vigencia_desde: string;
    vigencia_dias: number;
    primer_uso_en: string | null;
    nombre: string;
    /** Como factura la plantilla: decide si la linea va a 0 o con su IVA. */
    factura_al: string;
  }>(
    `SELECT s.id, s.total::text, s.usado::text, s.valor_referencia::text, pl.factura_al,
            c.intervalo_min_dias, s.ultimo_uso_en::text,
            q.estado, q.vence_en::text, q.propietario_id, q.primer_uso_en::text,
            pl.vigencia_desde, pl.vigencia_dias, pl.nombre
       FROM fid_paquete_saldos s
       JOIN fid_paquete_componentes c ON c.id = s.componente_id
       JOIN fid_paquetes q ON q.id = s.paquete_id
       JOIN fid_paquete_plantillas pl ON pl.id = q.plantilla_id
      WHERE s.paquete_id = $1 AND s.componente_id = $2 AND s.tenant_id = $3
      FOR UPDATE OF s`,
    [d.paqueteId, d.componenteId, tenantId]
  );
  if (saldo.rowCount === 0) throw new ConsumoInvalido("Ese paquete no cubre eso.");
  const s = saldo.rows[0];
  const hoy = await hoyEnLaClinica(db, tenantId);

  if (s.estado !== "vigente") {
    throw new ConsumoInvalido(`El paquete está «${s.estado}»: no se puede usar.`);
  }
  if (s.vence_en < hoy) {
    throw new ConsumoInvalido(`El paquete venció el ${s.vence_en}.`);
  }
  if (Number(s.usado) + cantidad > Number(s.total)) {
    throw new ConsumoInvalido(
      `Al paquete le quedan ${Number(s.total) - Number(s.usado)} y se quieren usar ${cantidad}.`
    );
  }
  if (s.intervalo_min_dias && s.ultimo_uso_en) {
    const desde = sumarDias(s.ultimo_uso_en, s.intervalo_min_dias);
    if (hoy < desde && !d.autorizadoPor) {
      throw new ConsumoInvalido(
        `Ese componente pide ${s.intervalo_min_dias} días entre usos: la última vez fue el ` +
          `${s.ultimo_uso_en} y se puede usar desde el ${desde}. Hace falta autorización para usarlo igual.`
      );
    }
    if (hoy < desde && d.autorizadoPor && !d.autorizacionMotivo?.trim()) {
      throw new ConsumoInvalido("Para saltear el intervalo mínimo hace falta escribir el motivo.");
    }
  }

  const valor = Math.round(Number(s.valor_referencia) * cantidad * 100) / 100;

  const actualizado = await db.query(
    `UPDATE fid_paquete_saldos
        SET usado = usado + $3, ultimo_uso_en = $4::date
      WHERE id = $1 AND tenant_id = $2 AND usado + $3 <= total`,
    [s.id, tenantId, cantidad, hoy]
  );
  if (actualizado.rowCount === 0) {
    throw new ConsumoInvalido(
      "Otra persona usó esa sesión hace un instante. Vuelva a mirar el saldo del paquete."
    );
  }

  const consumo = await db.query<{ id: string }>(
    `INSERT INTO fid_paquete_consumos
       (tenant_id, paquete_id, componente_id, cargo_id, paciente_id, atencion_id,
        cantidad, valor_reconocido, presentacion_id, servicio_id,
        autorizado_por, autorizacion_motivo, creado_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     RETURNING id`,
    [
      tenantId,
      d.paqueteId,
      d.componenteId,
      d.cargoId ?? null,
      d.pacienteId ?? null,
      d.atencionId ?? null,
      cantidad,
      valor,
      d.presentacionId ?? null,
      d.servicioId ?? null,
      d.autorizadoPor ?? null,
      d.autorizacionMotivo ?? null,
      personaId,
    ]
  );

  const avisos: string[] = [];

  // LA LÍNEA QUEDA EN ₡0 — prompt 15b §A3: «La línea queda a ₡0 con la
  // referencia al paquete».
  //
  // NO ES COSMÉTICO, Y ESTE ES EL MOTIVO QUE IMPORTA: el ingreso de un
  // cargo se define en UN SOLO LUGAR (`finanzas/costos.ts`) y desde el
  // 15b suma el valor reconocido del consumo del paquete. Si el cargo
  // se quedara con su precio, la misma sesión contaría DOS VECES: una
  // como venta del mostrador y otra como ingreso reconocido del
  // paquete. El cliente ya pagó el paquete; esta línea no se le cobra
  // otra vez.
  //
  // SE TOCA EL PRECIO Y NO EL DESCUENTO a propósito: un descuento del
  // 100 % entraría en los reportes de descuentos como si la clínica
  // hubiera regalado el servicio, y no lo regaló: lo cobró por
  // adelantado. El vínculo con el paquete queda en
  // `fid_paquete_consumos.cargo_id`, que es de donde sale el reporte.
  //
  // SOLO SI LA CUENTA SIGUE ABIERTA: un cargo ya cobrado no se cambia
  // —eso sería reescribir una factura emitida—, y en ese caso el
  // consumo queda igual registrado y el aviso lo dice.
  //
  // CON «factura_al = consumir» LA LÍNEA NO VA A ₡0: va a su valor de
  // referencia, con la tarifa de IVA del servicio que se consume (§1 del
  // prompt del 2026-12-01).
  //
  // Es la contrapartida de haber cobrado la venta como ANTICIPO sin
  // IVA: el impuesto se devenga cuando el servicio se presta. La plata
  // ya está —es el saldo a favor del cliente— y la línea se paga con
  // ese saldo en la caja, pero el comprobante tiene que declarar el
  // servicio y su impuesto, porque es ahora cuando se prestó.
  //
  // Si la línea quedara en ₡0 en este modo, el servicio se habría
  // prestado sin que Hacienda lo viera nunca: el paquete entró sin IVA
  // y la sesión tampoco lo declararía.
  if (d.cargoId) {
    const alConsumir = s.factura_al === "consumir";
    const cambiado = alConsumir
      ? await db.query(
          `UPDATE vta_cargos c
              SET precio_unitario = $3,
                  codigo_tarifa_iva = COALESCE(
                    (SELECT sv.codigo_tarifa_iva FROM inv_servicios sv WHERE sv.id = c.servicio_id),
                    (SELECT pr.codigo_tarifa_iva
                       FROM inv_presentaciones pp
                       JOIN inv_productos pr ON pr.id = pp.producto_id
                      WHERE pp.id = c.presentacion_id),
                    c.codigo_tarifa_iva
                  )
            WHERE c.id = $1 AND c.tenant_id = $2
              AND EXISTS (
                SELECT 1 FROM vta_cuentas u
                 WHERE u.id = c.cuenta_id AND u.estado = 'abierta'
              )`,
          [d.cargoId, tenantId, Number(s.valor_referencia)]
        )
      : await db.query(
          `UPDATE vta_cargos c
              SET precio_unitario = 0
            WHERE c.id = $1 AND c.tenant_id = $2
              AND EXISTS (
                SELECT 1 FROM vta_cuentas u
                 WHERE u.id = c.cuenta_id AND u.estado = 'abierta'
              )`,
          [d.cargoId, tenantId]
        );
    if (cambiado.rowCount === 0) {
      avisos.push(
        "El cargo ya estaba cobrado, así que no se le cambió el precio: el consumo quedó " +
          "registrado, pero revise si corresponde devolverle el dinero al cliente."
      );
    } else if (alConsumir) {
      avisos.push(
        `Este paquete factura al consumir: la línea queda en su valor de referencia con su IVA, ` +
          `y se paga con el saldo a favor del cliente.`
      );
    }
  }

  // EL PRIMER USO FIJA LA VIGENCIA cuando la plantilla lo dice así. Es
  // acá y no en la venta porque recién acá se sabe cuál fue el primero.
  if (s.vigencia_desde === "primer_uso" && !s.primer_uso_en) {
    const nuevoVence = sumarDias(hoy, s.vigencia_dias);
    await db.query(
      `UPDATE fid_paquetes SET primer_uso_en = $2::date, vence_en = $3::date WHERE id = $1`,
      [d.paqueteId, hoy, nuevoVence]
    );
    avisos.push(
      `Este paquete vence ${s.vigencia_dias} días después del primer uso: ahora vence el ${nuevoVence}.`
    );
  }

  // ¿Se agotó el paquete entero?
  const resto = await db.query<{ quedan: string }>(
    `SELECT COALESCE(sum(total - usado), 0)::text AS quedan
       FROM fid_paquete_saldos WHERE paquete_id = $1`,
    [d.paqueteId]
  );
  const agotado = Number(resto.rows[0].quedan) <= 0;
  if (agotado) {
    await db.query(`UPDATE fid_paquetes SET estado = 'agotado' WHERE id = $1`, [d.paqueteId]);
    avisos.push("Con este uso se terminó el paquete. Se puede ofrecer la renovación ahora.");
  }

  await registrarInteraccion(db, {
    tenantId,
    propietarioId: s.propietario_id,
    pacienteId: d.pacienteId ?? null,
    tipo: "paquete_consumido",
    nota:
      `${s.nombre}: se usó ${cantidad} sesión(es) por ` +
      `₡${Math.round(valor).toLocaleString("es-CR")} de valor de referencia` +
      (d.autorizadoPor ? ` (intervalo mínimo autorizado: ${d.autorizacionMotivo})` : ""),
    origenTabla: "fid_paquete_consumos",
    origenId: consumo.rows[0].id,
    personaId,
  }).catch(() => {});

  return {
    consumoId: consumo.rows[0].id,
    paqueteId: d.paqueteId,
    valorReconocido: valor,
    disponible: Number(s.total) - Number(s.usado) - cantidad,
    agotado,
    avisos,
  };
}

export interface PaqueteDelCliente {
  id: string;
  plantillaId: string;
  nombre: string;
  categoria: string;
  estado: string;
  venceEn: string;
  pacienteId: string | null;
  paciente: string | null;
  precioCobrado: number;
  /** Lo cobrado y no consumido: lo que la clínica le debe. */
  pasivo: number;
  componentes: Array<{
    componenteId: string;
    etiqueta: string;
    total: number;
    usado: number;
    /** Comprometidas por una cita agendada y todavía no hechas (§5). */
    reservado: number;
    disponible: number;
    valorReferencia: number;
    ultimoUsoEn: string | null;
  }>;
  /** La insignia para la cabecera: «Grooming: quedan 3 de 5 · vence 15 may». */
  insignia: string;
}

export async function paquetesDelCliente(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  opciones: { estados?: string[] } = {}
): Promise<PaqueteDelCliente[]> {
  const estados = opciones.estados ?? ["vigente", "congelado", "agotado"];
  const r = await db.query<{
    id: string;
    plantilla_id: string;
    nombre: string;
    categoria: string;
    estado: string;
    vence_en: string;
    paciente_id: string | null;
    paciente: string | null;
    precio_cobrado: string;
  }>(
    `SELECT q.id, q.plantilla_id, pl.nombre, pl.categoria, q.estado, q.vence_en::text,
            q.paciente_id, pa.nombre AS paciente, q.precio_cobrado::text
       FROM fid_paquetes q
       JOIN fid_paquete_plantillas pl ON pl.id = q.plantilla_id
       LEFT JOIN pacientes pa ON pa.id = q.paciente_id
      WHERE q.tenant_id = $1 AND q.propietario_id = $2 AND q.estado = ANY($3::text[])
      ORDER BY q.vence_en`,
    [tenantId, propietarioId, estados]
  );
  if (r.rowCount === 0) return [];

  const saldos = await db.query<{
    paquete_id: string;
    componente_id: string;
    etiqueta: string;
    total: string;
    usado: string;
    reservado: string;
    valor_referencia: string;
    ultimo_uso_en: string | null;
    servicio_id: string | null;
    presentacion_id: string | null;
  }>(
    `SELECT s.paquete_id, s.componente_id, c.etiqueta, s.total::text, s.usado::text,
            s.reservado::text, s.valor_referencia::text, s.ultimo_uso_en::text,
            -- QUÉ CUBRE CADA COMPONENTE. Hacía falta para que la agenda
            -- pueda marcar el tipo de cita cubierto por un paquete: sin
            -- esto, quien agenda no tiene forma de saber que «Baño y
            -- corte» descuenta una sesión, y el componente solo traía su
            -- etiqueta, que es texto para leer y no un vínculo.
            c.servicio_id, c.presentacion_id
       FROM fid_paquete_saldos s
       JOIN fid_paquete_componentes c ON c.id = s.componente_id
      WHERE s.paquete_id = ANY($1::uuid[])
      ORDER BY c.orden`,
    [r.rows.map((f) => f.id)]
  );

  const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "set", "oct", "nov", "dic"];

  return r.rows.map((f) => {
    const comps = saldos.rows
      .filter((s) => s.paquete_id === f.id)
      .map((s) => ({
        componenteId: s.componente_id,
        etiqueta: s.etiqueta,
        total: Number(s.total),
        usado: Number(s.usado),
        reservado: Number(s.reservado),
        disponible: Number(s.total) - Number(s.usado) - Number(s.reservado),
        valorReferencia: Number(s.valor_referencia),
        ultimoUsoEn: s.ultimo_uso_en,
        servicioId: s.servicio_id,
        presentacionId: s.presentacion_id,
      }));
    // EL PASIVO CUENTA LO RESERVADO COMO PENDIENTE, no como gastado: la
    // clínica le sigue debiendo esa sesión al cliente hasta que el
    // servicio se haga. `disponible` ya le resta lo reservado, así que
    // acá se vuelve a sumar — si no, una cita agendada bajaría el pasivo
    // sin que nada se haya entregado.
    const pasivo =
      Math.round(
        comps.reduce((a, c) => a + (c.disponible + c.reservado) * c.valorReferencia, 0) * 100
      ) / 100;
    const primero = comps[0];
    const dia = Number(f.vence_en.slice(8, 10));
    const mes = MESES[Number(f.vence_en.slice(5, 7)) - 1];
    return {
      id: f.id,
      plantillaId: f.plantilla_id,
      nombre: f.nombre,
      categoria: f.categoria,
      estado: f.estado,
      venceEn: f.vence_en,
      pacienteId: f.paciente_id,
      paciente: f.paciente,
      precioCobrado: Number(f.precio_cobrado),
      pasivo,
      componentes: comps,
      // LA INSIGNIA DICE LO RESERVADO (§5): «quedan 3 de 5, 1
      // reservada». Sin eso, el cliente que ya pidió una cita ve el
      // mismo número que antes de pedirla.
      insignia:
        comps.length === 1 && primero
          ? `${f.nombre}: quedan ${primero.disponible} de ${primero.total}` +
            (primero.reservado > 0 ? `, ${primero.reservado} reservada(s)` : "") +
            ` · vence ${dia} ${mes}`
          : `${f.nombre}: ${comps.reduce((a, c) => a + c.disponible, 0)} sesión(es)` +
            (comps.some((c) => c.reservado > 0)
              ? `, ${comps.reduce((a, c) => a + c.reservado, 0)} reservada(s)`
              : "") +
            ` · vence ${dia} ${mes}`,
    };
  });
}

/** El historial de consumos de un paquete, para su detalle. */
export async function consumosDe(
  db: PoolClient,
  tenantId: string,
  paqueteId: string
): Promise<
  Array<{
    id: string;
    fecha: string;
    etiqueta: string;
    cantidad: number;
    valorReconocido: number;
    paciente: string | null;
    persona: string | null;
    autorizado: boolean;
    motivo: string | null;
  }>
> {
  const r = await db.query<{
    id: string;
    fecha: string;
    etiqueta: string;
    cantidad: string;
    valor: string;
    paciente: string | null;
    persona: string | null;
    autorizado_por: string | null;
    motivo: string | null;
  }>(
    `SELECT co.id, co.creado_en::text AS fecha, c.etiqueta, co.cantidad::text,
            co.valor_reconocido::text AS valor, pa.nombre AS paciente, pe.nombre AS persona,
            co.autorizado_por, co.autorizacion_motivo AS motivo
       FROM fid_paquete_consumos co
       JOIN fid_paquete_componentes c ON c.id = co.componente_id
       LEFT JOIN pacientes pa ON pa.id = co.paciente_id
       LEFT JOIN personas pe ON pe.id = co.creado_por
      WHERE co.paquete_id = $1 AND co.tenant_id = $2
      ORDER BY co.creado_en DESC`,
    [paqueteId, tenantId]
  );
  return r.rows.map((f) => ({
    id: f.id,
    fecha: f.fecha,
    etiqueta: f.etiqueta,
    cantidad: Number(f.cantidad),
    valorReconocido: Number(f.valor),
    paciente: f.paciente,
    persona: f.persona,
    autorizado: f.autorizado_por !== null,
    motivo: f.motivo,
  }));
}

function sumarDias(iso: string, dias: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
