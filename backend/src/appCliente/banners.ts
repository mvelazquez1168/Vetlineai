import { createHash, createHmac } from "crypto";
import { PoolClient } from "pg";
import { config } from "../config";
import { predicado } from "../crm/segmentos";

// ---------------------------------------------------------------------
// BANNERS DE LA APP DEL CLIENTE — prompt 17.
//
// ---------------------------------------------------------------------
// EL ESTADO SE CALCULA, NO SE GUARDA
// ---------------------------------------------------------------------
//
// Cinco estados y cuatro salen de las fechas. Guardarlos obligaría a un
// trabajo que los mueva a medianoche, y mientras tanto la base diría
// «programado» de un banner que ya empezó. Se calculan acá, en un solo
// lugar, y la lista, el detalle y la API del cliente leen lo mismo.
// ---------------------------------------------------------------------

export type EstadoBanner = "borrador" | "programado" | "activo" | "pausado" | "finalizado";

export function estadoDe(b: {
  publicado: boolean;
  pausado: boolean;
  desde: string;
  hasta: string;
}): EstadoBanner {
  if (!b.publicado) return "borrador";
  // PAUSADO GANA SOBRE TODO salvo el borrador: una clínica que pausa
  // quiere que deje de verse ahora, no cuando venza.
  if (b.pausado) return "pausado";
  const ahora = Date.now();
  if (new Date(b.desde).getTime() > ahora) return "programado";
  if (new Date(b.hasta).getTime() <= ahora) return "finalizado";
  return "activo";
}

export const ETIQUETA_ESTADO: Record<EstadoBanner, string> = {
  borrador: "Borrador",
  programado: "Programado",
  activo: "Activo",
  pausado: "Pausado",
  finalizado: "Finalizado",
};

/** Cuántos se muestran a la vez en el carrusel. */
export const TOPE_DEL_CARRUSEL = 5;

export type DestinoTipo = "contenido" | "pdf" | "url" | "accion";
export type Publico = "todos" | "especie" | "edad" | "nuevos" | "segmento";
export type Ubicacion = "inicio" | "promociones";

export interface Banner {
  id: string;
  titulo: string;
  textoCorto: string | null;
  etiqueta: string | null;
  boton: string;
  imagenUrl: string | null;
  icono: string | null;
  destinoTipo: DestinoTipo;
  contenidoTitulo: string | null;
  contenidoCuerpo: string | null;
  pdfNombre: string | null;
  urlExterna: string | null;
  accion: string | null;
  accionRef: string | null;
  desde: string;
  hasta: string;
  enInicio: boolean;
  enPromociones: boolean;
  orden: number;
  publico: Publico;
  especie: string | null;
  edadMinAnios: number | null;
  edadMaxAnios: number | null;
  nuevosDias: number | null;
  segmentoId: string | null;
  segmentoNombre: string | null;
  compartible: boolean;
  conversionServicioId: string | null;
  conversionDias: number;
  publicado: boolean;
  pausado: boolean;
  estado: EstadoBanner;
}

const COLUMNAS = `b.id, b.titulo, b.texto_corto, b.etiqueta, b.boton, b.imagen_clave, b.icono,
                  b.destino_tipo, b.contenido_titulo, b.contenido_cuerpo, b.pdf_nombre,
                  b.url_externa, b.accion, b.accion_ref,
                  b.desde::text, b.hasta::text, b.en_inicio, b.en_promociones, b.orden,
                  b.publico, b.especie, b.edad_min_anios, b.edad_max_anios, b.nuevos_dias,
                  b.segmento_id, s.nombre AS segmento_nombre, b.compartible,
                  b.conversion_servicio_id, b.conversion_dias, b.publicado, b.pausado`;

/**
 * La URL de la imagen.
 *
 * El banner guarda la CLAVE y no la URL (ver la migración), así que la
 * dirección se arma acá. Y se arma contra el endpoint de la clínica y
 * no contra el bucket: la imagen de una promoción es de la clínica, no
 * del público, y servirla por un endpoint deja la puerta en un solo
 * lugar el día que una clínica pida que no se vea de afuera.
 */
function urlDeImagen(clave: string | null): string | null {
  // `/publico/` NO ES OPCIONAL, y faltaba.
  //
  // La ruta que sirve estas imágenes es
  // `appClientePublicoRouter.get("/imagen/*")`, montada en
  // `/api/app-cliente/publico`. Esta función armaba
  // `/api/app-cliente/imagen/...`, que no existe: contestaba 401 y
  // el `<img>` quedaba roto.
  //
  // Consecuencia: **ninguna imagen de promoción se vio nunca**, ni en
  // el carrusel de Inicio ni en la pantalla de promociones. No se
  // notó porque la tarjeta sin imagen se dibuja igual, con el color
  // de la marca de fondo: el defecto se veía como una decisión de
  // diseño. Apareció al poner la vista previa en el panel de la
  // clínica, donde la clínica mira justamente la foto que subió.
  // LAS BARRAS NO SE ESCAPAN, Y ES LA SEGUNDA VEZ QUE ESTA URL ROMPE.
  //
  // `encodeURIComponent(clave)` convertía `banners/<tenant>/<id>.webp`
  // en `banners%2F<tenant>%2F<id>.webp`, y así la ruta `/imagen/*`
  // **contesta 404**: comprobado contra el backend, la forma escapada
  // da 404 y la de barras reales da 200. O sea que la imagen de una
  // promoción seguía sin verse, ahora por otro motivo.
  //
  // Se escapa SEGMENTO POR SEGMENTO: cada pedazo pierde lo que no
  // puede viajar en una URL, y las barras —que son estructura de la
  // ruta, no contenido— quedan en pie.
  return clave
    ? `/api/app-cliente/publico/imagen/${clave.split("/").map(encodeURIComponent).join("/")}`
    : null;
}

function aBanner(f: Record<string, unknown>): Banner {
  const b = {
    id: String(f.id),
    titulo: String(f.titulo),
    textoCorto: (f.texto_corto as string) ?? null,
    etiqueta: (f.etiqueta as string) ?? null,
    boton: String(f.boton),
    imagenUrl: urlDeImagen((f.imagen_clave as string) ?? null),
    icono: (f.icono as string) ?? null,
    destinoTipo: f.destino_tipo as DestinoTipo,
    contenidoTitulo: (f.contenido_titulo as string) ?? null,
    contenidoCuerpo: (f.contenido_cuerpo as string) ?? null,
    pdfNombre: (f.pdf_nombre as string) ?? null,
    urlExterna: (f.url_externa as string) ?? null,
    accion: (f.accion as string) ?? null,
    accionRef: (f.accion_ref as string) ?? null,
    desde: String(f.desde),
    hasta: String(f.hasta),
    enInicio: f.en_inicio === true,
    enPromociones: f.en_promociones === true,
    orden: Number(f.orden),
    publico: f.publico as Publico,
    especie: (f.especie as string) ?? null,
    edadMinAnios: f.edad_min_anios === null ? null : Number(f.edad_min_anios),
    edadMaxAnios: f.edad_max_anios === null ? null : Number(f.edad_max_anios),
    nuevosDias: f.nuevos_dias === null ? null : Number(f.nuevos_dias),
    segmentoId: (f.segmento_id as string) ?? null,
    segmentoNombre: (f.segmento_nombre as string) ?? null,
    compartible: f.compartible === true,
    conversionServicioId: (f.conversion_servicio_id as string) ?? null,
    conversionDias: Number(f.conversion_dias),
    publicado: f.publicado === true,
    pausado: f.pausado === true,
  };
  return { ...b, estado: estadoDe(b) };
}

// ---------------------------------------------------------------------
// LA LISTA DE LA CLÍNICA
// ---------------------------------------------------------------------

export async function listar(db: PoolClient, tenantId: string): Promise<Banner[]> {
  const r = await db.query(
    `SELECT ${COLUMNAS}
       FROM app_banners b
       LEFT JOIN crm_segmentos s ON s.id = b.segmento_id
      WHERE b.tenant_id = $1
      ORDER BY b.orden, b.desde DESC`,
    [tenantId]
  );
  return r.rows.map(aBanner);
}

export async function verBanner(
  db: PoolClient,
  tenantId: string,
  id: string
): Promise<Banner | null> {
  const r = await db.query(
    `SELECT ${COLUMNAS}
       FROM app_banners b
       LEFT JOIN crm_segmentos s ON s.id = b.segmento_id
      WHERE b.id = $1 AND b.tenant_id = $2`,
    [id, tenantId]
  );
  return r.rows[0] ? aBanner(r.rows[0]) : null;
}

export interface DatosDeBanner {
  titulo: string;
  textoCorto?: string | null;
  etiqueta?: string | null;
  boton?: string | null;
  imagenClave?: string | null;
  icono?: string | null;
  destinoTipo: DestinoTipo;
  contenidoTitulo?: string | null;
  contenidoCuerpo?: string | null;
  pdfClave?: string | null;
  pdfNombre?: string | null;
  urlExterna?: string | null;
  accion?: string | null;
  accionRef?: string | null;
  desde: string;
  hasta: string;
  enInicio?: boolean;
  enPromociones?: boolean;
  orden?: number;
  publico?: Publico;
  especie?: string | null;
  edadMinAnios?: number | null;
  edadMaxAnios?: number | null;
  nuevosDias?: number | null;
  segmentoId?: string | null;
  compartible?: boolean;
  conversionServicioId?: string | null;
  conversionDias?: number;
  publicado?: boolean;
  pausado?: boolean;
}

export type Resultado = { ok: true; id: string } | { ok: false; error: string };

/**
 * Lo que la base no puede comprobar sola, antes de intentarlo.
 *
 * Los CHECK de la migración son la red de seguridad, no el mensaje: un
 * `violates check constraint "destino_coherente"` no le dice nada a
 * quien está armando una promoción. Acá se dice qué falta.
 */
function queFalta(d: DatosDeBanner): string | null {
  if (!d.titulo?.trim()) return "El banner necesita un título.";
  if (d.titulo.trim().length > 40) return "El título no puede pasar de 40 caracteres.";
  if ((d.textoCorto ?? "").length > 80) return "El texto corto no puede pasar de 80 caracteres.";
  if (!d.desde || !d.hasta) return "Falta decir desde cuándo y hasta cuándo se muestra.";
  if (new Date(d.hasta) <= new Date(d.desde)) {
    return "La fecha de fin tiene que ser posterior a la de inicio.";
  }
  if (d.enInicio === false && d.enPromociones === false) {
    return "El banner tiene que mostrarse en algún lado: Inicio, Promociones o los dos.";
  }
  switch (d.destinoTipo) {
    case "contenido":
      if (!d.contenidoCuerpo?.trim()) return "Escriba el contenido al que lleva el banner.";
      break;
    case "pdf":
      if (!d.pdfClave) return "Suba el PDF al que lleva el banner.";
      break;
    case "url":
      if (!d.urlExterna) return "Escriba la dirección a la que lleva el banner.";
      // `https` Y NADA MÁS. No es una preferencia: un enlace `http`
      // dentro de una app que muestra datos de salud es una página que
      // cualquiera en la misma red puede cambiar en el camino.
      if (!/^https:\/\/[^\s]+$/i.test(d.urlExterna)) {
        return "La dirección tiene que empezar con https:// — no aceptamos enlaces sin cifrar.";
      }
      break;
    case "accion":
      if (!d.accion) return "Elija qué hace el botón.";
      if (d.accion === "reservar" && !d.accionRef) {
        return "Elija qué servicio se reserva al tocar el banner.";
      }
      break;
    default:
      return "Ese destino no existe.";
  }
  const p = d.publico ?? "todos";
  if (p === "especie" && !d.especie) return "Elija para qué especie es.";
  if (p === "edad" && d.edadMinAnios == null && d.edadMaxAnios == null) {
    return "Diga desde o hasta qué edad.";
  }
  if (p === "nuevos" && !d.nuevosDias) return "Diga en cuántos días cuenta como cliente nuevo.";
  if (p === "segmento" && !d.segmentoId) return "Elija el segmento.";
  return null;
}

export async function guardar(
  db: PoolClient,
  tenantId: string,
  personaId: string | null,
  d: DatosDeBanner,
  id?: string
): Promise<Resultado> {
  const falta = queFalta(d);
  if (falta) return { ok: false, error: falta };

  const valores = [
    tenantId,
    d.titulo.trim(),
    d.textoCorto?.trim() || null,
    d.etiqueta?.trim() || null,
    d.boton?.trim() || "Ver más",
    d.imagenClave ?? null,
    d.icono ?? null,
    d.destinoTipo,
    d.contenidoTitulo?.trim() || null,
    d.contenidoCuerpo ?? null,
    d.pdfClave ?? null,
    d.pdfNombre ?? null,
    d.urlExterna ?? null,
    d.accion ?? null,
    d.accionRef ?? null,
    d.desde,
    d.hasta,
    d.enInicio !== false,
    d.enPromociones !== false,
    d.orden ?? 100,
    d.publico ?? "todos",
    d.especie ?? null,
    d.edadMinAnios ?? null,
    d.edadMaxAnios ?? null,
    d.nuevosDias ?? null,
    d.segmentoId ?? null,
    d.compartible === true,
    d.conversionServicioId ?? null,
    d.conversionDias ?? 7,
    d.publicado === true,
    d.pausado === true,
  ];

  if (id) {
    // AL EDITAR, LO QUE NO VINO NO SE PISA.
    //
    // DEFECTO REAL QUE ESTO CIERRA. La lista de la clínica devuelve
    // `imagenUrl` y `pdfNombre`, pero NO `imagenClave` ni
    // `pdfClave`: son la referencia en el almacenamiento y no hacen
    // falta para dibujar nada. El editor mandaba de vuelta el objeto
    // que recibió, así que esos dos campos llegaban `undefined`, y
    // acá `d.imagenClave ?? null` los convertía en NULL.
    //
    // Consecuencia: **cambiarle la fecha o el título a una promoción
    // le borraba la imagen y el PDF.** Sin aviso, sin error, y el
    // archivo quedaba huérfano en el almacenamiento.
    //
    // No se arregló devolviendo las claves en la lista —serían dos
    // campos más viajando a la app del cliente, que no los usa— sino
    // acá, que es donde está la decisión: si el campo no vino, se
    // conserva. Mandar `null` explícito sigue borrando, que es lo
    // que un «quitar la imagen» tendría que hacer.
    const conservaImagen = d.imagenClave === undefined;
    const conservaPdf = d.pdfClave === undefined;
    const r = await db.query<{ id: string }>(
      `UPDATE app_banners SET
         titulo=$2, texto_corto=$3, etiqueta=$4, boton=$5,
         imagen_clave = CASE WHEN $33::boolean THEN imagen_clave ELSE $6 END,
         icono=$7,
         destino_tipo=$8, contenido_titulo=$9, contenido_cuerpo=$10,
         pdf_clave = CASE WHEN $34::boolean THEN pdf_clave ELSE $11 END,
         pdf_nombre = CASE WHEN $34::boolean THEN pdf_nombre ELSE $12 END,
         url_externa=$13, accion=$14, accion_ref=$15,
         desde=$16, hasta=$17, en_inicio=$18, en_promociones=$19, orden=$20,
         publico=$21, especie=$22, edad_min_anios=$23, edad_max_anios=$24, nuevos_dias=$25,
         segmento_id=$26, compartible=$27, conversion_servicio_id=$28, conversion_dias=$29,
         publicado=$30, pausado=$31, actualizado_en=now()
       WHERE id=$32 AND tenant_id=$1
       RETURNING id`,
      [...valores, id, conservaImagen, conservaPdf]
    );
    if (r.rows.length === 0) return { ok: false, error: "Ese banner no existe." };
    return { ok: true, id };
  }

  const r = await db.query<{ id: string }>(
    `INSERT INTO app_banners
       (tenant_id, titulo, texto_corto, etiqueta, boton, imagen_clave, icono,
        destino_tipo, contenido_titulo, contenido_cuerpo, pdf_clave, pdf_nombre,
        url_externa, accion, accion_ref, desde, hasta, en_inicio, en_promociones, orden,
        publico, especie, edad_min_anios, edad_max_anios, nuevos_dias, segmento_id,
        compartible, conversion_servicio_id, conversion_dias, publicado, pausado, creado_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,
             $21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32)
     RETURNING id`,
    [...valores, personaId]
  );
  return { ok: true, id: r.rows[0].id };
}

export async function archivar(
  db: PoolClient,
  tenantId: string,
  id: string
): Promise<{ ok: boolean }> {
  // NO SE BORRA: se le pone fin ahora. El prompt lo pide así —«un
  // banner finalizado no se borra: se archiva con sus métricas»— y es
  // lo correcto: borrarlo se llevaría por delante los eventos, que son
  // lo que la clínica va a querer mirar el mes que viene.
  const r = await db.query(
    `UPDATE app_banners SET hasta = now(), pausado = true, actualizado_en = now()
      WHERE id = $1 AND tenant_id = $2`,
    [id, tenantId]
  );
  return { ok: (r.rowCount ?? 0) > 0 };
}

/**
 * EL ORDEN, ARRASTRANDO. Recibe los ids en el orden nuevo y les pone
 * 1, 2, 3… Es una sola sentencia y no un UPDATE por fila: con un
 * UPDATE por fila, una caída a mitad de camino deja dos banners con el
 * mismo número y el carrusel decidiendo al azar cuál muestra.
 *
 * Los ids de otra clínica no se tocan: el WHERE los deja afuera y la
 * RLS, otra vez, abajo.
 */
export async function reordenar(
  db: PoolClient,
  tenantId: string,
  ids: string[]
): Promise<{ ok: boolean; movidos: number }> {
  if (ids.length === 0) return { ok: true, movidos: 0 };
  const r = await db.query(
    `UPDATE app_banners b
        SET orden = n.orden, actualizado_en = now()
       FROM (SELECT id::uuid, (ord)::smallint AS orden
               FROM unnest($1::uuid[]) WITH ORDINALITY AS t(id, ord)) n
      WHERE b.id = n.id AND b.tenant_id = $2 AND b.orden IS DISTINCT FROM n.orden`,
    [ids, tenantId]
  );
  return { ok: true, movidos: r.rowCount ?? 0 };
}

// ---------------------------------------------------------------------
// QUÉ VE UN CLIENTE
// ---------------------------------------------------------------------

/**
 * Los banners vigentes para ESTE cliente, en esta ubicación.
 *
 * El orden de los filtros es el que importa: primero lo barato que
 * descarta mucho (fechas, publicación, ubicación) y al final la
 * segmentación, que para un segmento guardado compila un árbol de
 * reglas.
 *
 * EL TOPE DEL CARRUSEL SE APLICA ACÁ, no en la pantalla: si lo hiciera
 * la app, el sexto banner contaría como «mostrado» en una métrica que
 * nadie vio.
 */
export async function paraElCliente(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  ubicacion: Ubicacion
): Promise<Banner[]> {
  const columna = ubicacion === "inicio" ? "b.en_inicio" : "b.en_promociones";
  const r = await db.query(
    `SELECT ${COLUMNAS}
       FROM app_banners b
       LEFT JOIN crm_segmentos s ON s.id = b.segmento_id
      WHERE b.tenant_id = $1 AND b.publicado AND NOT b.pausado
        AND b.desde <= now() AND b.hasta > now()
        AND ${columna}
      ORDER BY b.orden, b.desde DESC`,
    [tenantId]
  );
  const candidatos = r.rows.map(aBanner);

  const suyos: Banner[] = [];
  for (const b of candidatos) {
    if (await leCorresponde(db, tenantId, propietarioId, b)) suyos.push(b);
  }
  return ubicacion === "inicio" ? suyos.slice(0, TOPE_DEL_CARRUSEL) : suyos;
}

/**
 * ¿Este banner es para este cliente?
 *
 * Las cuatro segmentaciones propias se resuelven con una consulta sobre
 * sus mascotas o su ficha. La quinta —un segmento guardado del CRM— se
 * delega en `crm/segmentos.ts`: ahí vive el compilador de reglas, con
 * sus diecisiete campos, y escribir acá una segunda interpretación de
 * «etapa de vida» sería tener dos definiciones de lo mismo.
 */
export async function leCorresponde(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  b: Banner
): Promise<boolean> {
  switch (b.publico) {
    case "todos":
      return true;

    case "especie": {
      const r = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM pacientes
          WHERE propietario_id = $1 AND estado = 'activo' AND lower(especie) = lower($2)`,
        [propietarioId, b.especie]
      );
      return r.rows[0].n !== "0";
    }

    case "edad": {
      // LA EDAD SALE DE `fecha_nacimiento` Y DE NADA MÁS. Es la única
      // representación de la edad desde la migración 087, y una
      // mascota sin fecha no entra: no se adivina.
      const r = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM pacientes
          WHERE propietario_id = $1 AND estado = 'activo'
            AND fecha_nacimiento IS NOT NULL
            AND ($2::int IS NULL
                 OR fecha_nacimiento <= current_date - ($2 || ' years')::interval)
            AND ($3::int IS NULL
                 OR fecha_nacimiento >  current_date - (($3 + 1) || ' years')::interval)`,
        [propietarioId, b.edadMinAnios, b.edadMaxAnios]
      );
      return r.rows[0].n !== "0";
    }

    case "nuevos": {
      // «Nuevo» = su PRIMERA visita fue hace menos de N días. No es la
      // fecha en que se creó la ficha: una clínica que importa su
      // historial crearía mil clientes «nuevos» el mismo día.
      const r = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n
           FROM (SELECT min(c.fecha) AS primera
                   FROM citas c JOIN pacientes p ON p.id = c.paciente_id
                  WHERE p.propietario_id = $1 AND c.estado = 'completada') t
          WHERE t.primera IS NOT NULL
            AND t.primera >= current_date - ($2 || ' days')::interval`,
        [propietarioId, b.nuevosDias]
      );
      return r.rows[0].n !== "0";
    }

    case "segmento": {
      const s = await db.query<{ reglas: unknown }>(
        `SELECT reglas FROM crm_segmentos WHERE id = $1 AND tenant_id = $2`,
        [b.segmentoId, tenantId]
      );
      if (!s.rows[0]) return false;
      const p = predicado(tenantId, s.rows[0].reglas as never);
      const r = await db.query<{ n: string }>(
        `${p.cte} SELECT count(*)::text AS n FROM base WHERE ${p.donde} AND base.id = $${
          p.args.length + 1
        }`,
        [...p.args, propietarioId]
      );
      return r.rows[0].n !== "0";
    }

    default:
      return false;
  }
}

// ---------------------------------------------------------------------
// EL PDF, CON UN ENLACE QUE VENCE
// ---------------------------------------------------------------------
//
// NO HAY URLs FIRMADAS EN EL ALMACENAMIENTO: el relevamiento lo
// confirmó —no está `@aws-sdk/s3-request-presigner` y el proveedor
// local tampoco firma nada—. Así que el enlace se firma acá, con el
// mismo material que el resto del sistema (`jwtSecret`) y el mismo
// patrón que el token del carné (migración 249), con una diferencia: el
// vencimiento viaja DENTRO del token y entra en la firma, así que no
// hace falta una tabla para saber cuándo vence ni para revocarlo.
//
// Cambiar el PDF cambia la clave, y eso invalida los enlaces viejos sin
// tener que ir a buscarlos.

const MINUTOS_DEL_ENLACE = 15;

function firmaDelPdf(bannerId: string, vence: number): string {
  return createHmac("sha256", config.jwtSecret)
    .update(`pdf:${bannerId}:${vence}`)
    .digest("hex")
    .slice(0, 32);
}

export function enlaceDelPdf(bannerId: string): string {
  const vence = Date.now() + MINUTOS_DEL_ENLACE * 60_000;
  return `/api/app-cliente/mi/banners/${bannerId}/pdf?v=${vence}&f=${firmaDelPdf(bannerId, vence)}`;
}

export type VeredictoDelEnlace = "ok" | "vencido" | "invalido";

export function verificarEnlaceDelPdf(
  bannerId: string,
  vence: string | undefined,
  firma: string | undefined
): VeredictoDelEnlace {
  if (!vence || !firma) return "invalido";
  const n = Number(vence);
  if (!Number.isFinite(n)) return "invalido";
  // LA FIRMA SE COMPRUEBA ANTES QUE EL VENCIMIENTO. Al revés, un
  // enlace con una fecha futura inventada contestaría «inválido» igual,
  // pero uno con fecha pasada contestaría «vencido» sin que nadie haya
  // probado que era un enlace nuestro: se le estaría confirmando a
  // cualquiera que ese banner existe.
  if (firmaDelPdf(bannerId, n) !== firma) return "invalido";
  return n > Date.now() ? "ok" : "vencido";
}

// ---------------------------------------------------------------------
// EL ENLACE PERSONAL PARA COMPARTIR
// ---------------------------------------------------------------------

/**
 * El enlace que el cliente comparte: su código de referido, con el
 * banner pegado.
 *
 * NO INVENTA NINGÚN CÓDIGO. El del cliente ya existe
 * (`fid_codigos_referido`, migración 191) y su página pública también.
 * Lo único que esto agrega es `?b=<banner>`, para poder contar qué
 * promoción trajo la visita.
 */
export function enlaceParaCompartir(codigo: string, bannerId: string): string {
  return `${config.frontendUrl}/r/referido/${encodeURIComponent(codigo)}?b=${bannerId}`;
}

/**
 * De dónde vino una visita, según el `Referer`.
 *
 * Cinco valores y no el dominio entero: lo que la clínica necesita
 * saber es si funciona Instagram o WhatsApp, y guardar la URL completa
 * sería guardar en qué grupo de WhatsApp lo compartió.
 */
export function origenDeLaVisita(referer: string | undefined): string {
  const r = (referer ?? "").toLowerCase();
  if (!r) return "directo";
  if (r.includes("instagram")) return "instagram";
  if (r.includes("whatsapp") || r.includes("wa.me")) return "whatsapp";
  if (r.includes("facebook") || r.includes("fb.")) return "facebook";
  return "otro";
}

/**
 * Una huella anónima de quien abrió el enlace.
 *
 * NO ES UN IDENTIFICADOR DE PERSONA: es un hash de la IP y el navegador
 * con la sal del sistema, que sirve para no contar diez veces a la
 * misma persona y para nada más. No se puede volver atrás y no se
 * cruza con ninguna otra tabla.
 */
export function visitanteAnonimo(ip: string | undefined, agente: string | undefined): string {
  return createHash("sha256")
    .update(`${config.jwtSecret}:${ip ?? ""}:${agente ?? ""}`)
    .digest("hex")
    .slice(0, 32);
}
