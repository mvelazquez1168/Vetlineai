import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// LA LISTA DE VERIFICACIÓN PARA EMITIR (punto 24, §3)
//
// Qué falta para que una clínica pueda facturar electrónicamente. Cada
// ítem con su estado y con **cómo se resuelve**, que es la parte que
// convierte una lista en algo útil.
//
// TRES ESTADOS Y NO DOS. «Listo» y «falta» no alcanzan: la mitad de
// estos ítems no los puede resolver nadie de acá —la llave
// criptográfica, el usuario del ATV, la actividad económica inscrita—
// porque son de la clínica y de Hacienda. Decirle «falta» a eso, al lado
// de un «falta» que se arregla con un clic, hace que la lista se lea
// como un reproche y no como un plan.
//
// LA LISTA NO EMITE NADA y no toca Hacienda: solo lee la configuración.
// ---------------------------------------------------------------------

export type EstadoDelItem = "listo" | "falta" | "depende_de_la_clinica";

export interface ItemDeLaLista {
  clave: string;
  titulo: string;
  estado: EstadoDelItem;
  /** Qué se encontró, con números cuando hay números. */
  detalle: string;
  /** Qué hacer. Vacío cuando ya está listo. */
  comoSeResuelve: string;
  /** Dónde se resuelve, cuando es en el sistema. */
  donde?: string;
}

export interface ListaParaEmitir {
  /** `true` solo si no falta nada: ni lo nuestro ni lo de la clínica. */
  puedeEmitir: boolean;
  ambiente: "pruebas" | "produccion" | null;
  items: ItemDeLaLista[];
  /** Cuántos faltan de cada clase, para el resumen de la pantalla. */
  resumen: { listos: number; faltan: number; dependenDeLaClinica: number };
}

export async function listaParaEmitir(
  db: PoolClient,
  tenantId: string
): Promise<ListaParaEmitir> {
  const items: ItemDeLaLista[] = [];

  // --- 1. El emisor ---------------------------------------------------
  const emisor = await db.query<{
    id: string;
    nombre: string;
    numero_identificacion: string;
    codigo_actividad_economica: string;
    ambiente_activo: "pruebas" | "produccion";
    sucursal: string;
    terminal: string;
    ubicacion_otras_senas: string | null;
    correo: string | null;
  }>(
    `SELECT id, nombre, numero_identificacion, codigo_actividad_economica, ambiente_activo,
            sucursal, terminal, ubicacion_otras_senas, correo
       FROM fact_emisores WHERE tenant_id = $1 LIMIT 1`,
    [tenantId]
  );
  const e = emisor.rows[0];

  items.push(
    e
      ? {
          clave: "emisor",
          titulo: "Datos del emisor",
          estado: "listo",
          detalle: `${e.nombre} · identificación ${e.numero_identificacion} · sucursal ${e.sucursal}, terminal ${e.terminal}`,
          comoSeResuelve: "",
        }
      : {
          clave: "emisor",
          titulo: "Datos del emisor",
          estado: "falta",
          detalle: "La clínica todavía no tiene emisor cargado.",
          comoSeResuelve:
            "Cargar el nombre legal, la identificación, la dirección y el correo en Facturación › Configuración.",
          donde: "/facturacion",
        }
  );

  items.push({
    clave: "actividad_economica",
    titulo: "Actividad económica",
    estado: e ? "listo" : "depende_de_la_clinica",
    detalle: e
      ? `Código ${e.codigo_actividad_economica}`
      : "Es el código de seis dígitos con que la clínica está inscrita en Hacienda.",
    comoSeResuelve: e
      ? ""
      : "Lo da Hacienda en el ATV, en «Consulta de situación tributaria». Hay que conseguirlo y cargarlo con el emisor.",
  });

  // Las actividades adicionales no son obligatorias, pero si hay varias,
  // una tiene que ser la predeterminada: el comprobante lleva una sola.
  if (e) {
    const act = await db.query<{ n: string; pred: string }>(
      `SELECT count(*)::text AS n,
              count(*) FILTER (WHERE es_predeterminada)::text AS pred
         FROM fact_emisor_actividades WHERE tenant_id = $1 AND activo`,
      [tenantId]
    );
    const n = Number(act.rows[0].n);
    const pred = Number(act.rows[0].pred);
    if (n > 1 && pred !== 1) {
      items.push({
        clave: "actividad_predeterminada",
        titulo: "Actividad predeterminada",
        estado: "falta",
        detalle: `Hay ${n} actividades y ${pred === 0 ? "ninguna" : `${pred}`} marcada como predeterminada.`,
        comoSeResuelve:
          "Marcar exactamente una: el comprobante lleva una sola actividad y si no hay predeterminada no se sabe cuál.",
        donde: "/facturacion",
      });
    }
  }

  // --- 2. Las credenciales -------------------------------------------
  const cred = await db.query<{
    ambiente: string;
    tiene_usuario: boolean;
    tiene_password: boolean;
    tiene_llave: boolean;
    tiene_pin: boolean;
    llave_vence_en: string | null;
    dias_para_vencer: string | null;
  }>(
    `SELECT ambiente,
            (usuario_api IS NOT NULL AND usuario_api <> '') AS tiene_usuario,
            (password_api_cifrada IS NOT NULL) AS tiene_password,
            (llave_p12_cifrada IS NOT NULL) AS tiene_llave,
            (pin_llave_cifrado IS NOT NULL) AS tiene_pin,
            llave_vence_en::text,
            (llave_vence_en - CURRENT_DATE)::text AS dias_para_vencer
       FROM fact_credenciales WHERE tenant_id = $1
      ORDER BY (ambiente = COALESCE((SELECT ambiente_activo FROM fact_emisores WHERE tenant_id = $1), 'pruebas')) DESC
      LIMIT 1`,
    [tenantId]
  );
  const c = cred.rows[0];

  items.push({
    clave: "llave_criptografica",
    titulo: "Llave criptográfica y su PIN",
    estado: c?.tiene_llave && c?.tiene_pin ? "listo" : "depende_de_la_clinica",
    detalle:
      c?.tiene_llave && c?.tiene_pin
        ? c.llave_vence_en
          ? `Cargada, vence el ${c.llave_vence_en}${
              Number(c.dias_para_vencer ?? 0) < 60
                ? ` — faltan ${c.dias_para_vencer} días`
                : ""
            }`
          : "Cargada (sin fecha de vencimiento anotada)"
        : "Es el archivo .p12 que Hacienda entrega en el ATV, con su PIN de cuatro dígitos.",
    comoSeResuelve:
      c?.tiene_llave && c?.tiene_pin
        ? Number(c.dias_para_vencer ?? 999) < 60
          ? "La llave vence pronto: hay que descargar la nueva del ATV antes de esa fecha o los comprobantes dejan de firmarse."
          : ""
        : "Descargarla del ATV («Obtención de llave criptográfica») y cargarla acá con su PIN. El PIN se guarda cifrado.",
    donde: "/facturacion",
  });

  items.push({
    clave: "usuario_atv",
    titulo: "Usuario y clave del ATV",
    estado: c?.tiene_usuario && c?.tiene_password ? "listo" : "depende_de_la_clinica",
    detalle:
      c?.tiene_usuario && c?.tiene_password
        ? `Cargados para el ambiente de ${c.ambiente}`
        : "Son el usuario y la contraseña del API de Hacienda, distintos de los del portal.",
    comoSeResuelve:
      c?.tiene_usuario && c?.tiene_password
        ? ""
        : "Se generan en el ATV, en «Mi información» › «Credenciales para el API». Hay que conseguirlos y cargarlos.",
    donde: "/facturacion",
  });

  // --- 3. Consecutivos y ambiente ------------------------------------
  const cons = await db.query<{ n: string; tipos: string[] }>(
    `SELECT count(*)::text AS n, ARRAY_AGG(DISTINCT tipo_comprobante) AS tipos
       FROM fact_consecutivos WHERE tenant_id = $1`,
    [tenantId]
  );
  const tipos = (cons.rows[0].tipos ?? []).filter(Boolean);
  items.push({
    clave: "consecutivos",
    titulo: "Consecutivos y terminal",
    estado: Number(cons.rows[0].n) > 0 ? "listo" : "falta",
    detalle:
      Number(cons.rows[0].n) > 0
        ? `${cons.rows[0].n} consecutivo(s) en marcha: ${tipos.join(", ")}`
        : "No hay consecutivos: se crean solos al emitir el primer comprobante de cada tipo.",
    comoSeResuelve:
      Number(cons.rows[0].n) > 0
        ? ""
        : "No hay nada que hacer a mano. Si la clínica ya facturaba con otro sistema, hay que anotar en qué número va cada tipo para no repetirlo.",
    donde: "/facturacion",
  });

  items.push({
    clave: "ambiente",
    titulo: "Ambiente",
    estado: e ? "listo" : "falta",
    detalle: e
      ? e.ambiente_activo === "produccion"
        ? "PRODUCCIÓN: lo que se emita es real y va al cliente y a Hacienda."
        : "Pruebas: los comprobantes no tienen valor fiscal. Es donde hay que probar primero."
      : "Sin emisor no hay ambiente.",
    comoSeResuelve: e ? "" : "Cargar el emisor.",
    donde: "/facturacion",
  });

  // --- 4. Los catálogos del propio catálogo --------------------------
  const cat = await db.query<{
    servicios: string;
    serv_sin_cabys: string;
    serv_sin_tarifa: string;
    productos: string;
    prod_sin_cabys: string;
    prod_sin_tarifa: string;
  }>(
    `SELECT (SELECT count(*)::text FROM inv_servicios WHERE tenant_id = $1 AND activo) AS servicios,
            (SELECT count(*)::text FROM inv_servicios
              WHERE tenant_id = $1 AND activo AND (codigo_cabys IS NULL OR codigo_cabys = '')) AS serv_sin_cabys,
            (SELECT count(*)::text FROM inv_servicios
              WHERE tenant_id = $1 AND activo AND (codigo_tarifa_iva IS NULL OR codigo_tarifa_iva = '')) AS serv_sin_tarifa,
            (SELECT count(*)::text FROM inv_productos WHERE tenant_id = $1 AND activo) AS productos,
            (SELECT count(*)::text FROM inv_productos
              WHERE tenant_id = $1 AND activo AND (codigo_cabys IS NULL OR codigo_cabys = '')) AS prod_sin_cabys,
            (SELECT count(*)::text FROM inv_productos
              WHERE tenant_id = $1 AND activo AND (codigo_tarifa_iva IS NULL OR codigo_tarifa_iva = '')) AS prod_sin_tarifa`,
    [tenantId]
  );
  const k = cat.rows[0];
  const sinCabys = Number(k.serv_sin_cabys) + Number(k.prod_sin_cabys);
  const sinTarifa = Number(k.serv_sin_tarifa) + Number(k.prod_sin_tarifa);

  items.push({
    clave: "cabys",
    titulo: "Código CABYS de servicios y productos",
    estado: sinCabys === 0 ? "listo" : "falta",
    detalle:
      sinCabys === 0
        ? `Los ${k.servicios} servicios y ${k.productos} productos activos tienen su código.`
        : `Faltan ${sinCabys}: ${k.serv_sin_cabys} de ${k.servicios} servicios y ${k.prod_sin_cabys} de ${k.productos} productos.`,
    comoSeResuelve:
      sinCabys === 0
        ? ""
        : "Asignarlos con el buscador de CABYS, en Administración › Calidad de datos o en la ficha de cada uno. Sin CABYS no se puede emitir esa línea.",
    donde: "/admin/calidad-de-datos",
  });

  items.push({
    clave: "tarifa_iva",
    titulo: "Tarifa de IVA",
    estado: sinTarifa === 0 ? "listo" : "falta",
    detalle:
      sinTarifa === 0
        ? "Todo lo activo tiene su tarifa."
        : `Faltan ${sinTarifa}: ${k.serv_sin_tarifa} servicios y ${k.prod_sin_tarifa} productos.`,
    comoSeResuelve:
      sinTarifa === 0
        ? ""
        : "El catálogo CABYS trae la tarifa sugerida de cada código: la cola «Tarifas que no cuadran» las propone y se aceptan en bloque.",
    donde: "/admin/calidad-de-datos",
  });

  const noCuadran = await cuantasTarifasNoCuadran(db, tenantId);
  items.push({
    clave: "tarifa_coherente",
    titulo: "Tarifas coherentes con su CABYS",
    estado: noCuadran === 0 ? "listo" : "falta",
    detalle:
      noCuadran === 0
        ? "Cada tarifa coincide con la que sugiere su código CABYS."
        : `${noCuadran} con una tarifa distinta de la que sugiere su CABYS.`,
    comoSeResuelve:
      noCuadran === 0
        ? ""
        : "Revisarlas en la cola «Tarifas que no cuadran». Hay excepciones legítimas —un servicio exento—, así que no se corrigen solas: se aceptan o se dejan con su motivo.",
    donde: "/admin/calidad-de-datos",
  });

  const precios = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM inv_servicios
      WHERE tenant_id = $1 AND activo AND precio_por_revisar`,
    [tenantId]
  );
  items.push({
    clave: "precios",
    titulo: "Precios por revisar",
    estado: Number(precios.rows[0].n) === 0 ? "listo" : "depende_de_la_clinica",
    detalle:
      Number(precios.rows[0].n) === 0
        ? "Ningún precio quedó marcado para revisar."
        : `${precios.rows[0].n} servicios con un precio que salió de promediar el acumulado del período entre las unidades vendidas: puede incluir descuentos.`,
    comoSeResuelve:
      Number(precios.rows[0].n) === 0
        ? ""
        : "La clínica confirma o corrige su lista de precios. En la cola se pueden aceptar en bloque los que estén bien.",
    donde: "/admin/calidad-de-datos",
  });

  const resumen = {
    listos: items.filter((i) => i.estado === "listo").length,
    faltan: items.filter((i) => i.estado === "falta").length,
    dependenDeLaClinica: items.filter((i) => i.estado === "depende_de_la_clinica").length,
  };

  return {
    puedeEmitir: resumen.faltan === 0 && resumen.dependenDeLaClinica === 0,
    ambiente: e?.ambiente_activo ?? null,
    items,
    resumen,
  };
}

// ---------------------------------------------------------------------
// LAS TARIFAS QUE NO CUADRAN CON SU CABYS
//
// SE CALCULA, no se guarda: la cola es el resultado de cruzar el
// catálogo con `fact_cat_cabys`. Una tabla de hallazgos quedaría vieja
// en cuanto alguien corrija una tarifa, y entonces habría que recordar
// recalcularla.
// ---------------------------------------------------------------------

export interface TarifaQueNoCuadra {
  id: string;
  clase: "servicio" | "producto";
  nombre: string;
  codigoCabys: string;
  tarifaCargada: string;
  tarifaSugerida: string;
}

const SQL_NO_CUADRAN = `
  SELECT s.id, 'servicio' AS clase, s.nombre, s.codigo_cabys,
         s.codigo_tarifa_iva AS cargada, cb.codigo_tarifa_iva_sugerido AS sugerida
    FROM inv_servicios s
    JOIN fact_cat_cabys cb ON cb.codigo = s.codigo_cabys
   WHERE s.tenant_id = $1 AND s.activo
     AND s.codigo_tarifa_iva IS NOT NULL AND cb.codigo_tarifa_iva_sugerido IS NOT NULL
     AND s.codigo_tarifa_iva <> cb.codigo_tarifa_iva_sugerido
  UNION ALL
  SELECT p.id, 'producto' AS clase, p.nombre, p.codigo_cabys,
         p.codigo_tarifa_iva AS cargada, cb.codigo_tarifa_iva_sugerido AS sugerida
    FROM inv_productos p
    JOIN fact_cat_cabys cb ON cb.codigo = p.codigo_cabys
   WHERE p.tenant_id = $1 AND p.activo
     AND p.codigo_tarifa_iva IS NOT NULL AND cb.codigo_tarifa_iva_sugerido IS NOT NULL
     AND p.codigo_tarifa_iva <> cb.codigo_tarifa_iva_sugerido
`;

export async function cuantasTarifasNoCuadran(
  db: PoolClient,
  tenantId: string
): Promise<number> {
  const r = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM (${SQL_NO_CUADRAN}) t`,
    [tenantId]
  );
  return Number(r.rows[0].n);
}

export async function tarifasQueNoCuadran(
  db: PoolClient,
  tenantId: string
): Promise<TarifaQueNoCuadra[]> {
  const r = await db.query<{
    id: string;
    clase: "servicio" | "producto";
    nombre: string;
    codigo_cabys: string;
    cargada: string;
    sugerida: string;
  }>(`${SQL_NO_CUADRAN} ORDER BY clase, nombre`, [tenantId]);
  return r.rows.map((f) => ({
    id: f.id,
    clase: f.clase,
    nombre: f.nombre,
    codigoCabys: f.codigo_cabys,
    tarifaCargada: f.cargada,
    tarifaSugerida: f.sugerida,
  }));
}

/**
 * Acepta la tarifa sugerida por el CABYS, en bloque.
 *
 * SOLO LAS QUE SE PIDEN, por id: «aceptar todas» sin elegir convertiría
 * una revisión fiscal en un clic, y las excepciones legítimas —un
 * servicio exento con CABYS de 13 %— se perderían sin que nadie las
 * mirara.
 */
export async function aceptarTarifasSugeridas(
  db: PoolClient,
  tenantId: string,
  ids: string[]
): Promise<{ servicios: number; productos: number }> {
  if (ids.length === 0) return { servicios: 0, productos: 0 };
  const s = await db.query(
    `UPDATE inv_servicios s
        SET codigo_tarifa_iva = cb.codigo_tarifa_iva_sugerido
       FROM fact_cat_cabys cb
      WHERE cb.codigo = s.codigo_cabys
        AND s.tenant_id = $1 AND s.id = ANY($2::uuid[])
        AND cb.codigo_tarifa_iva_sugerido IS NOT NULL`,
    [tenantId, ids]
  );
  const p = await db.query(
    `UPDATE inv_productos p
        SET codigo_tarifa_iva = cb.codigo_tarifa_iva_sugerido
       FROM fact_cat_cabys cb
      WHERE cb.codigo = p.codigo_cabys
        AND p.tenant_id = $1 AND p.id = ANY($2::uuid[])
        AND cb.codigo_tarifa_iva_sugerido IS NOT NULL`,
    [tenantId, ids]
  );
  return { servicios: s.rowCount ?? 0, productos: p.rowCount ?? 0 };
}

/**
 * Los servicios cuyo precio quedó marcado para revisar.
 *
 * Sale de la MARCA del servicio y no de la cola de la migración: la
 * marca es el dato, la cola es el recordatorio. Ver abajo por qué eso
 * importa.
 */
export async function preciosPorRevisar(
  db: PoolClient,
  tenantId: string
): Promise<Array<{ id: string; codigo: string; nombre: string; precio: string }>> {
  const r = await db.query<{ id: string; codigo: string; nombre: string; precio: string }>(
    `SELECT id, codigo, nombre, precio::text
       FROM inv_servicios
      WHERE tenant_id = $1 AND activo AND precio_por_revisar
      ORDER BY nombre`,
    [tenantId]
  );
  return r.rows;
}

/**
 * Confirma precios en bloque: les quita la marca de «por revisar».
 *
 * No cambia ningún precio. Lo único que dice es «este precio ya lo
 * miramos»: la marca existe porque el precio se calculó promediando, y
 * quitarla es la clínica diciendo que ese promedio sirve.
 *
 * TAMBIÉN CIERRA LA FILA DE LA COLA DE LA MIGRACIÓN, y es el motivo por
 * el que esta función existe en vez de un UPDATE suelto. El mismo hecho
 * —«este precio ya se revisó»— estaba escrito en dos lugares:
 * `inv_servicios.precio_por_revisar` y la cola `precio_por_revisar` de
 * `mig_pendientes`. Resolver uno dejaba el otro: la lista de
 * verificación de facturación iba a decir «26 precios por revisar» para
 * siempre, con la cola vacía. Las dos se mueven acá, juntas.
 */
export async function confirmarPreciosRevisados(
  db: PoolClient,
  tenantId: string,
  ids: string[],
  personaId?: string | null
): Promise<number> {
  if (ids.length === 0) return 0;
  const r = await db.query(
    `UPDATE inv_servicios SET precio_por_revisar = false
      WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND precio_por_revisar`,
    [tenantId, ids]
  );
  await cerrarLaColaDelPrecio(db, tenantId, ids, personaId ?? null);
  return r.rowCount ?? 0;
}

/**
 * Cierra las filas de la cola `precio_por_revisar` de esos servicios.
 *
 * Es el otro lado del mismo hecho. Se exporta para que el camino
 * inverso —resolver la fila a mano desde «De la migración»— pueda
 * quitar la marca del servicio con esta misma regla.
 */
export async function cerrarLaColaDelPrecio(
  db: PoolClient,
  tenantId: string,
  servicioIds: string[],
  personaId: string | null
): Promise<number> {
  if (servicioIds.length === 0) return 0;
  const r = await db.query(
    `UPDATE mig_pendientes
        SET estado = 'resuelto', resuelto_en = now(), resuelto_por = $3
      WHERE tenant_id = $1 AND cola = 'precio_por_revisar' AND estado = 'pendiente'
        AND destino_id = ANY($2::uuid[])`,
    [tenantId, servicioIds, personaId]
  );
  return r.rowCount ?? 0;
}

/** Le quita la marca al servicio cuya fila de la cola se resolvió. */
export async function quitarMarcaDePrecio(
  db: PoolClient,
  tenantId: string,
  servicioId: string
): Promise<void> {
  await db.query(
    `UPDATE inv_servicios SET precio_por_revisar = false
      WHERE tenant_id = $1 AND id = $2 AND precio_por_revisar`,
    [tenantId, servicioId]
  );
}
