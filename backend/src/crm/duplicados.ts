import { PoolClient } from "pg";
import { NOMBRE_NORMALIZADO } from "../ventas/clienteDeLaCuenta";

// ---------------------------------------------------------------------
// LOS CLIENTES QUE YA ESTÁN — anexo del 07-03.
//
// Dos usos, un solo criterio:
//
//   1. EL ALTA (A5). Antes de crear un cliente se mira si ya existe uno
//      con la misma identificación o el mismo teléfono. El duplicado más
//      barato de resolver es el que no se crea.
//   2. LA PANTALLA DE DUPLICADOS (B1). La misma función, sin un cliente
//      nuevo de referencia, barre los que ya están.
//
// POR QUÉ ESTÁ ACÁ Y NO EN LA RUTA DEL ALTA: si el aviso del alta usara
// un criterio y la pantalla de unificación otro, la pantalla mostraría
// pares que el alta dejó pasar, y nadie entendería por qué.
//
// EL TELÉFONO SE COMPARA NORMALIZADO. «8888-7777», «88887777» y
// «+506 8888 7777» son el mismo teléfono escrito de tres formas; el
// índice de la migración 121 está sobre la misma expresión que esta
// consulta, para que la use.
// ---------------------------------------------------------------------

export type CriterioCoincidencia = "identificacion" | "telefono" | "correo" | "nombre";

export interface ClienteParecido {
  id: string;
  nombre: string;
  telefono: string | null;
  email: string | null;
  numeroIdentificacion: string | null;
  /** Por qué se parece. Puede ser más de una cosa. */
  criterios: CriterioCoincidencia[];
  /** 0 a 100. La identificación sola ya es 100: es una llave. */
  puntaje: number;
  /** Cuántos pacientes tiene, para poder elegir cuál sobrevive. */
  pacientes: number;
}

/** Lo que vale la pena mirar de un cliente que se está por crear. */
export interface DatosDelCliente {
  nombre?: string | null;
  telefono?: string | null;
  email?: string | null;
  tipoIdentificacionId?: string | null;
  numeroIdentificacion?: string | null;
}

const PESO: Record<CriterioCoincidencia, number> = {
  // Una identificación repetida no es un parecido: es el mismo cliente.
  identificacion: 100,
  telefono: 70,
  correo: 60,
  nombre: 40,
};

/** Solo los dígitos. Es lo que compara el índice de la migración 121. */
export function soloDigitos(telefono: string | null | undefined): string {
  return (telefono ?? "").replace(/\D/g, "");
}

/**
 * Clientes que se parecen a los datos dados.
 *
 * `excluirId` es para la pantalla de duplicados, que compara un cliente
 * existente contra los demás y no contra sí mismo.
 *
 * `soloFuertes` deja únicamente identificación y teléfono: es lo que
 * usa el alta, porque avisar «hay alguien que se llama parecido» en cada
 * cliente nuevo entrenaría a ignorar el aviso.
 */
export async function clientesParecidos(
  db: PoolClient,
  datos: DatosDelCliente,
  opciones: { excluirId?: string; soloFuertes?: boolean; limite?: number } = {}
): Promise<ClienteParecido[]> {
  const telefono = soloDigitos(datos.telefono);
  const correo = (datos.email ?? "").trim().toLowerCase();
  const nombre = (datos.nombre ?? "").trim();
  const tieneIdentificacion = Boolean(datos.tipoIdentificacionId && datos.numeroIdentificacion?.trim());

  if (!tieneIdentificacion && telefono.length < 8 && !correo && (opciones.soloFuertes || nombre.length < 4)) {
    return [];
  }

  const r = await db.query<{
    id: string;
    nombre: string;
    telefono: string | null;
    email: string | null;
    numero_identificacion: string | null;
    por_identificacion: boolean;
    por_telefono: boolean;
    por_correo: boolean;
    por_nombre: boolean;
    pacientes: string;
  }>(
    `SELECT p.id, p.nombre, p.telefono, p.email, p.numero_identificacion,
            ($1::uuid IS NOT NULL AND p.tipo_identificacion_id = $1::uuid
              AND p.numero_identificacion = $2)                        AS por_identificacion,
            ($3 <> '' AND regexp_replace(COALESCE(p.telefono,''), '[^0-9]', '', 'g') = $3)
                                                                       AS por_telefono,
            ($4 <> '' AND lower(btrim(COALESCE(p.email,''))) = $4)      AS por_correo,
            ($5 <> '' AND NOT $6::boolean
              AND inmutable_unaccent(lower(p.nombre)) % inmutable_unaccent(lower($5)))
                                                                       AS por_nombre,
            (SELECT count(*) FROM pacientes pa WHERE pa.propietario_id = p.id) AS pacientes
       FROM propietarios p
      WHERE ($7::uuid IS NULL OR p.id <> $7::uuid)
        AND (
          ($1::uuid IS NOT NULL AND p.tipo_identificacion_id = $1::uuid AND p.numero_identificacion = $2)
          OR ($3 <> '' AND regexp_replace(COALESCE(p.telefono,''), '[^0-9]', '', 'g') = $3)
          OR ($4 <> '' AND lower(btrim(COALESCE(p.email,''))) = $4)
          OR ($5 <> '' AND NOT $6::boolean
              AND inmutable_unaccent(lower(p.nombre)) % inmutable_unaccent(lower($5)))
        )
      LIMIT $8`,
    [
      datos.tipoIdentificacionId || null,
      datos.numeroIdentificacion?.trim() || "",
      telefono.length >= 8 ? telefono : "",
      correo,
      nombre.length >= 4 ? nombre : "",
      opciones.soloFuertes === true,
      opciones.excluirId || null,
      opciones.limite ?? 10,
    ]
  );

  return r.rows
    .map((f) => {
      const criterios: CriterioCoincidencia[] = [];
      if (f.por_identificacion) criterios.push("identificacion");
      if (f.por_telefono) criterios.push("telefono");
      if (f.por_correo) criterios.push("correo");
      if (f.por_nombre) criterios.push("nombre");
      return {
        id: f.id,
        nombre: f.nombre,
        telefono: f.telefono,
        email: f.email,
        numeroIdentificacion: f.numero_identificacion,
        criterios,
        // El puntaje es el del criterio más fuerte, no la suma: dos
        // criterios débiles no hacen uno fuerte, y una suma dejaría
        // «mismo nombre + mismo correo» por encima de «misma cédula».
        puntaje: Math.max(0, ...criterios.map((c) => PESO[c])),
        pacientes: Number(f.pacientes),
      };
    })
    .filter((c) => c.criterios.length > 0)
    .sort((a, b) => b.puntaje - a.puntaje);
}

/** El texto del aviso, en un solo lugar para que el alta no lo invente. */
export function avisoDeDuplicado(parecidos: ClienteParecido[]): string {
  const porQue = parecidos[0].criterios.includes("identificacion")
    ? "con esa identificación"
    : parecidos[0].criterios.includes("telefono")
      ? "con ese teléfono"
      : parecidos[0].criterios.includes("correo")
        ? "con ese correo"
        : "con un nombre muy parecido";
  return parecidos.length === 1
    ? `Ya existe un cliente ${porQue}: ${parecidos[0].nombre}.`
    : `Ya existen ${parecidos.length} clientes ${porQue}.`;
}

// ---------------------------------------------------------------------
// LOS PACIENTES DUPLICADOS — anexo 07-03, B1.
//
// EL CRITERIO NO SE REINVENTA ACÁ: es el de
// `scripts/listar_pacientes_duplicados.ts`, que ya se corrió contra la
// base real y se calibró con el resultado. Vive acá para que el script
// y la pantalla de unificación agrupen igual: si la pantalla propusiera
// pares que el script no lista, no habría forma de saber cuál de los dos
// tiene razón.
//
// MISMO DUEÑO Y MISMA ESPECIE, siempre. Dos «Luna» de dos clientes
// distintos no son un duplicado: son dos perras que se llaman igual, y
// es lo más común del mundo.
// ---------------------------------------------------------------------

/**
 * Normaliza un texto para comparar: minúsculas, sin tildes, sin
 * puntuación y sin espacios repetidos.
 *
 * `normalize("NFD")` + borrar los diacríticos es el equivalente de
 * `unaccent` sin necesitar la extensión; se usa acá y no
 * `inmutable_unaccent` porque la comparación es entre filas ya traídas y
 * no dentro de la consulta.
 *
 * SE LLAMABA `normalizarNombre` hasta el 2026-12-01, y el nombre mentía
 * a medias: no tiene nada de nombres, y el asesor la necesita para
 * normalizar la pregunta que alguien escribió. Antes que copiarla —dos
 * normalizadores que se separan es un defecto que no rompe nada
 * visible—, se renombró por lo que hace.
 */
export function normalizarTexto(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Distancia de edición clásica. Suficiente para nombres de mascotas. */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let anterior = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const actual = [i + 1];
    for (let j = 0; j < b.length; j++) {
      const costo = a[i] === b[j] ? 0 : 1;
      actual[j + 1] = Math.min(actual[j] + 1, anterior[j + 1] + 1, anterior[j] + costo);
    }
    anterior = actual;
  }
  return anterior[b.length];
}

/** 1 = idénticos, 0 = nada en común. */
export function similitudNombres(a: string, b: string): number {
  const largo = Math.max(a.length, b.length);
  if (largo === 0) return 1;
  return 1 - levenshtein(a, b) / largo;
}

// Umbral deliberadamente alto: lo lee una persona y un falso positivo le
// cuesta tiempo de revisión. 0,82 agrupa «Luna»/«Luna » y
// «Firulais»/«Firulai», y NO agrupa «Luna»/«Lucas». Además de la
// similitud se acepta la contención («Luna» dentro de «Luna Pérez»), que
// es el error de carga más común: el mismo animal cargado una vez con el
// apellido del tutor y otra sin él.
export const UMBRAL_SIMILITUD = 0.82;

export function mismoNombreDeMascota(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 3 && b.length >= 3 && (a.includes(b) || b.includes(a))) return true;
  return similitudNombres(a, b) >= UMBRAL_SIMILITUD;
}

export interface PacienteParecido {
  id: string;
  nombre: string;
  numeroExpediente: number | null;
  especie: string | null;
  estado: string;
  creadoEn: string;
  /** Cuánta historia tiene cada uno, para elegir cuál sobrevive. */
  atenciones: number;
  casos: number;
  /** 0 a 100: 100 es el mismo nombre ya normalizado. */
  puntaje: number;
}

export interface GrupoDePacientes {
  propietarioId: string;
  propietarioNombre: string;
  grupo: PacienteParecido[];
}

/**
 * Grupos de pacientes del mismo dueño que podrían ser el mismo animal.
 *
 * `propietarioId` acota a un cliente (lo usa la ficha); sin él barre la
 * clínica entera (lo usa la pantalla de duplicados).
 */
export async function pacientesParecidos(
  db: PoolClient,
  opciones: { propietarioId?: string; limite?: number } = {}
): Promise<GrupoDePacientes[]> {
  const r = await db.query<{
    id: string;
    propietario_id: string;
    propietario_nombre: string;
    nombre: string;
    numero_expediente: number | null;
    especie: string | null;
    estado: string;
    creado_en: string;
    atenciones: string;
    casos: string;
  }>(
    `SELECT p.id, p.propietario_id, pr.nombre AS propietario_nombre, p.nombre,
            p.numero_expediente, p.especie, p.estado, p.creado_en,
            (SELECT count(*) FROM atenciones a WHERE a.paciente_id = p.id) AS atenciones,
            (SELECT count(*) FROM casos c WHERE c.paciente_id = p.id)      AS casos
       FROM pacientes p
       JOIN propietarios pr ON pr.id = p.propietario_id
      WHERE p.unificado_hacia_id IS NULL
        AND pr.unificado_hacia_id IS NULL
        AND ($1::uuid IS NULL OR p.propietario_id = $1::uuid)
      ORDER BY p.propietario_id, p.creado_en`,
    [opciones.propietarioId || null]
  );

  // Agrupar por dueño + especie, y dentro de cada grupo unir por nombre
  // con union-find: si A se parece a B y B a C, los tres son un grupo
  // aunque A y C no se parezcan entre sí.
  const porDuenoEspecie = new Map<string, typeof r.rows>();
  for (const fila of r.rows) {
    const clave = `${fila.propietario_id}|${normalizarTexto(fila.especie ?? "")}`;
    const lista = porDuenoEspecie.get(clave) ?? [];
    lista.push(fila);
    porDuenoEspecie.set(clave, lista);
  }

  const descartados = await paresDescartados(db, "paciente");
  const resultado: GrupoDePacientes[] = [];
  for (const filas of porDuenoEspecie.values()) {
    if (filas.length < 2) continue;
    const normalizados = filas.map((f) => normalizarTexto(f.nombre));
    const padre = filas.map((_, i) => i);
    const raiz = (i: number): number => (padre[i] === i ? i : (padre[i] = raiz(padre[i])));
    for (let i = 0; i < filas.length; i++) {
      for (let j = i + 1; j < filas.length; j++) {
        // UN PAR DESCARTADO NO UNE EL GRUPO. Es por esto que la tabla
        // guarda PARES y no grupos: decir «estos dos no» saca una sola
        // arista, y si el grupo tenia cuatro, los otros tres siguen
        // proponiendose.
        if (descartados.has(clavePar(filas[i].id, filas[j].id))) continue;
        if (mismoNombreDeMascota(normalizados[i], normalizados[j])) padre[raiz(j)] = raiz(i);
      }
    }
    const grupos = new Map<number, number[]>();
    for (let i = 0; i < filas.length; i++) {
      const g = grupos.get(raiz(i)) ?? [];
      g.push(i);
      grupos.set(raiz(i), g);
    }
    for (const indices of grupos.values()) {
      if (indices.length < 2) continue;
      resultado.push({
        propietarioId: filas[indices[0]].propietario_id,
        propietarioNombre: filas[indices[0]].propietario_nombre,
        grupo: indices.map((i) => ({
          id: filas[i].id,
          nombre: filas[i].nombre,
          numeroExpediente: filas[i].numero_expediente,
          especie: filas[i].especie,
          estado: filas[i].estado,
          creadoEn: filas[i].creado_en,
          atenciones: Number(filas[i].atenciones),
          casos: Number(filas[i].casos),
          puntaje:
            normalizados[i] === normalizados[indices[0]]
              ? 100
              : Math.round(similitudNombres(normalizados[i], normalizados[indices[0]]) * 100),
        })),
      });
    }
  }
  return resultado.slice(0, opciones.limite ?? 50);
}

// ---------------------------------------------------------------------
// «NO SON LA MISMA PERSONA» Y EL CRITERIO ESTRICTO — cola C, punto 18
// ---------------------------------------------------------------------
//
// Dos cosas que faltaban en la pantalla de posibles duplicados, y las
// dos son sobre lo mismo: que la lista se pueda creer.
//
//   1. **Descartar un par.** Sin eso, un par equivocado vuelve cada vez
//      que alguien abre la pantalla. Es el defecto que ya se corrigio
//      para el catalogo de servicios, y se reusa SU TABLA
//      —`inv_duplicados_descartados`— en vez de hacer otra igual.
//
//   2. **El criterio estricto.** Unificar dos clientes mueve su
//      historia y marca uno como absorbido; proponerlo con poca
//      evidencia es proponer un error que alguien va a confirmar.
//
// ---------------------------------------------------------------------
// QUE HACE ESTRICTO AL CRITERIO
// ---------------------------------------------------------------------
//
// **Una identificacion distinta VETA el par.** Es la regla que mas
// ruido saca y la mas facil de defender: una cedula identifica a una
// persona. Si los dos clientes tienen cedula y son distintas, no son la
// misma persona, por mas que los nombres sean casi iguales. En Costa
// Rica eso pasa todo el tiempo: «Patricia Zuniga Mora» y «Patricia
// Zuniga Mata» son dos senoras.
//
// **El telefono distinto NO veta.** Una persona tiene dos telefonos, y
// la clinica le anoto uno en 2021 y otro en 2024: eso es justamente el
// caso de un duplicado.
//
// **El nombre solo no alcanza.** El criterio de busqueda usa el
// operador `%` de pg_trgm, que es deliberadamente generoso —para
// BUSCAR conviene traer de mas—. Para PROPONER UNA FUSION no: el
// nombre solo entra si se parece mucho (`UMBRAL_NOMBRE_PARA_FUSION`) y
// ademas los dos coinciden en algo mas, o a uno de los dos le falta el
// dato con el que se podria contradecir.
//
// Es la misma conclusion que el catalogo de servicios escribio con
// otras palabras: «una pantalla que sugiere unificar "Consulta general"
// con "Consulta de control" es una pantalla que alguien va a obedecer».
// ---------------------------------------------------------------------

/**
 * Cuanto tienen que parecerse DOS NOMBRES para proponer una fusion por
 * el nombre.
 *
 * Mas alto que `UMBRAL_SIMILITUD` (0,82), que es el de las mascotas del
 * mismo dueno: ahi el dueno y la especie ya acotaron el universo a dos
 * o tres animales de una persona, y aca el universo son los 2 939
 * clientes de la clinica.
 */
export const UMBRAL_NOMBRE_PARA_FUSION = 0.9;

/** Los pares que alguien ya reviso y dijo que no son el mismo. */
export async function paresDescartados(
  db: PoolClient,
  tipo: "propietario" | "paciente"
): Promise<Set<string>> {
  const r = await db.query<{ menor: string; mayor: string }>(
    `SELECT menor::text, mayor::text FROM inv_duplicados_descartados WHERE tipo = $1`,
    [tipo]
  );
  return new Set(r.rows.map((d) => `${d.menor}|${d.mayor}`));
}

/** La clave de un par, ordenada, que es como la guarda la tabla. */
export function clavePar(a: string, b: string): string {
  return [a, b].sort().join("|");
}

/**
 * «Estos dos no son el mismo»: se guarda y no se vuelve a sugerir.
 *
 * Recibe el GRUPO y descarta todas sus parejas, igual que el catalogo:
 * si alguien dice que el grupo esta mal, esta diciendo que ninguna de
 * sus parejas vale. Para sacar UNO de un grupo de cuatro, se mandan los
 * dos ids de esa pareja.
 */
export async function descartarPar(
  db: PoolClient,
  tenantId: string,
  tipo: "propietario" | "paciente",
  ids: string[],
  personaId: string | null,
  motivo?: string | null
): Promise<number> {
  const limpios = [...new Set(ids)].sort();
  if (limpios.length < 2) {
    throw new Error("Para decir que no son el mismo hacen falta al menos dos fichas.");
  }
  let n = 0;
  for (let i = 0; i < limpios.length; i++) {
    for (let j = i + 1; j < limpios.length; j++) {
      const r = await db.query(
        `INSERT INTO inv_duplicados_descartados
           (tenant_id, tipo, menor, mayor, motivo, descartado_por)
         VALUES ($1, $2, least($3::uuid,$4::uuid), greatest($3::uuid,$4::uuid), $5, $6)
         ON CONFLICT (tenant_id, tipo, menor, mayor) DO NOTHING`,
        [tenantId, tipo, limpios[i], limpios[j], motivo ?? null, personaId]
      );
      n += r.rowCount ?? 0;
    }
  }
  return n;
}

/**
 * ¿Hay evidencia suficiente para PROPONER que estos dos son el mismo
 * cliente? Ver el encabezado del bloque.
 *
 * Devuelve el motivo del veto cuando no la hay, y `null` cuando el par
 * se sostiene. Devolver el motivo y no un booleano es lo que permite
 * contarlos y decir en la bitacora cuantos pares saco cada regla.
 */
export function vetoDelPar(
  a: { numeroIdentificacion: string | null; telefono: string | null; email: string | null },
  b: { numeroIdentificacion: string | null; telefono: string | null; email: string | null },
  criterios: CriterioCoincidencia[],
  similitudDelNombre: number
): string | null {
  const idA = (a.numeroIdentificacion ?? "").replace(/[^0-9A-Za-z]/g, "");
  const idB = (b.numeroIdentificacion ?? "").replace(/[^0-9A-Za-z]/g, "");
  if (idA && idB && idA !== idB) {
    return "identificaciones distintas";
  }
  const fuerte = criterios.some((c) => c === "identificacion" || c === "telefono" || c === "correo");
  if (fuerte) return null;

  // Solo queda el nombre.
  if (similitudDelNombre < UMBRAL_NOMBRE_PARA_FUSION) {
    return "solo el nombre, y no se parece lo suficiente";
  }
  // El nombre se parece mucho. Alcanza si al menos a uno le falta el
  // dato con el que podrian contradecirse: dos fichas de la misma
  // persona donde una se cargo sin cedula ni telefono es el caso tipico
  // de la recepcion apurada.
  const faltanDatos = !idA || !idB || !a.telefono || !b.telefono;
  return faltanDatos ? null : "solo el nombre, y los dos tienen datos propios distintos";
}

export interface ParDeClientes {
  a: ClienteParecido;
  b: ClienteParecido;
  puntaje: number;
}

/**
 * Los pares de CLIENTES que podrían ser el mismo, barriendo la clínica.
 *
 * Reusa `clientesParecidos` cliente por cliente en vez de escribir una
 * segunda consulta: el criterio tiene que ser uno solo. El par se
 * devuelve una sola vez —A-B y no también B-A— ordenando los dos ids.
 */
export async function clientesDuplicadosDeLaClinica(
  db: PoolClient,
  limite = 50
): Promise<ParDeClientes[]> {
  const todos = await db.query<{
    id: string;
    nombre: string;
    telefono: string | null;
    email: string | null;
    tipo_identificacion_id: string | null;
    numero_identificacion: string | null;
    pacientes: string;
  }>(
    `SELECT p.id, p.nombre, p.telefono, p.email, p.tipo_identificacion_id,
            p.numero_identificacion,
            (SELECT count(*) FROM pacientes pa WHERE pa.propietario_id = p.id) AS pacientes
       FROM propietarios p
      WHERE p.unificado_hacia_id IS NULL
      ORDER BY p.creado_en`
  );

  const vistos = new Set<string>();
  const descartados = await paresDescartados(db, "propietario");
  /** Cuantos pares saco cada regla, para poder decirlo. */
  const vetados: Record<string, number> = {};
  const pares: ParDeClientes[] = [];
  for (const fila of todos.rows) {
    const parecidos = await clientesParecidos(
      db,
      {
        nombre: fila.nombre,
        telefono: fila.telefono,
        email: fila.email,
        tipoIdentificacionId: fila.tipo_identificacion_id,
        numeroIdentificacion: fila.numero_identificacion,
      },
      { excluirId: fila.id, limite: 5 }
    );
    for (const otro of parecidos) {
      const clave = clavePar(fila.id, otro.id);
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      // «NO SON LA MISMA PERSONA»: alguien ya lo reviso.
      if (descartados.has(clave)) continue;
      // EL CRITERIO ESTRICTO. Ver `vetoDelPar`.
      const veto = vetoDelPar(
        {
          numeroIdentificacion: fila.numero_identificacion,
          telefono: fila.telefono,
          email: fila.email,
        },
        otro,
        otro.criterios,
        similitudNombres(normalizarTexto(fila.nombre), normalizarTexto(otro.nombre))
      );
      if (veto) {
        vetados[veto] = (vetados[veto] ?? 0) + 1;
        continue;
      }
      pares.push({
        a: {
          id: fila.id,
          nombre: fila.nombre,
          telefono: fila.telefono,
          email: fila.email,
          numeroIdentificacion: fila.numero_identificacion,
          criterios: otro.criterios,
          puntaje: otro.puntaje,
          pacientes: Number(fila.pacientes),
        },
        b: otro,
        puntaje: otro.puntaje,
      });
      if (pares.length >= limite) break;
    }
    if (pares.length >= limite) break;
  }
  if (Object.keys(vetados).length > 0) {
    // SE DICE LO QUE SE SACO, y no se saca en silencio: si la pantalla
    // muestra tres pares y la clinica cree que hay treinta, tiene que
    // poder saber por que los otros no estan.
    console.log("[duplicados] pares vetados por el criterio estricto:", vetados);
  }
  return pares.sort((x, y) => y.puntaje - x.puntaje);
}

// =====================================================================
// GRUPOS DE CLIENTES DUPLICADOS — aprobado por Miguel el 15/12 a las 20:51
// =====================================================================
//
// POR QUÉ GRUPOS Y NO PARES. `clientesDuplicadosDeLaClinica` devuelve
// pares, y eso alcanza para el aviso del alta pero no para limpiar: en
// Medicavet hay un nombre con **17 fichas**, que en pares son 136 filas
// de pantalla para una sola decisión. Quien revisa piensa en personas, no
// en pares.
//
// EL CRITERIO, el que fijó Miguel: mismo nombre normalizado, misma
// identificación, mismo teléfono o mismo correo. Dos fichas que compartan
// **cualquiera** de los cuatro caen en el mismo grupo.
//
// NADA SE UNE SOLO. Esto propone; la persona elige grupo por grupo cuál
// ficha queda, y la unión la hace con el botón.

/**
 * LAS FICHAS QUE NO SE PROPONEN HASTA QUE ALGUIEN CONFIRME.
 *
 * Miguel, 15/12: «ANDREA QUIROS MENDEZ no la unas ni la propongas hasta
 * que confirme con Fiorela si es una persona o el cliente genérico de
 * Digital Vet». Sus 17 fichas tienen 1 274 ventas sin enlazar y 16 de
 * ellas están completamente vacías: si es el genérico, las ventas van a
 * un cliente «De contado» y no se une ninguna ficha.
 *
 * VA ACÁ Y NO ADENTRO DE UNA CONSULTA, y la pantalla dice cuántos grupos
 * se apartaron y por qué. Un filtro silencioso es peor que el problema:
 * quien mire la lista creería que ya no hay nada que revisar.
 */
export const GRUPOS_EN_ESPERA: Array<{ nombreNormalizado: string; motivo: string }> = [
  {
    nombreNormalizado: "andrea quiros mendez",
    motivo:
      "En espera de que Fiorela confirme si es una persona o el cliente genérico de Digital Vet. " +
      "Son 17 fichas, 16 de ellas vacías, con 1 274 ventas sin enlazar.",
  },
];

export type ConfianzaDelGrupo = "alta" | "media" | "baja" | "contradictorio";

export interface GrupoDeClientes {
  /** El nombre normalizado, que es como se identifica el grupo. */
  clave: string;
  confianza: ConfianzaDelGrupo;
  /** Por qué el sistema cree que son el mismo, en castellano. */
  porque: string;
  fichas: Array<{
    id: string;
    nombre: string;
    numeroIdentificacion: string | null;
    telefono: string | null;
    email: string | null;
    direccion: string | null;
    pacientes: number;
    ventas: number;
    creadoEn: string;
  }>;
  /** Cuántas ventas sin ficha se destrabarían al unir el grupo. */
  ventasPorEnlazar: number;
  /** Cuál propone el sistema que quede: la que más historia tiene. */
  sugeridaId: string;
}

export async function gruposDeClientesDuplicados(
  db: PoolClient,
  o: { limite?: number } = {}
): Promise<{ grupos: GrupoDeClientes[]; enEspera: Array<{ nombre: string; motivo: string }> }> {
  const fichas = await db.query<{
    id: string;
    nombre: string;
    clave: string;
    cedula: string | null;
    telefono: string | null;
    tel: string | null;
    email: string | null;
    direccion: string | null;
    pacientes: string;
    ventas: string;
    creado_en: Date;
  }>(
    // La MISMA normalización de nombre que usa el enlace de las ventas
    // (`ventas/clienteDeLaCuenta.ts`): los grupos de acá y el cruce de
    // allá tienen que hablar del mismo criterio, o la pantalla diría que
    // un grupo destraba ventas que el enlace no va a reconocer.
    `SELECT p.id, p.nombre, ${NOMBRE_NORMALIZADO("p.nombre")} AS clave,
            nullif(btrim(COALESCE(p.numero_identificacion,'')), '') AS cedula,
            p.telefono,
            nullif(regexp_replace(regexp_replace(COALESCE(p.telefono,''), '[^0-9]', '', 'g'),
                                  '^506', ''), '') AS tel,
            nullif(lower(btrim(COALESCE(p.email,''))), '') AS email,
            p.direccion,
            (SELECT count(*) FROM pacientes pa WHERE pa.propietario_id = p.id) AS pacientes,
            (SELECT count(*) FROM vta_cuentas c WHERE c.propietario_id = p.id) AS ventas,
            p.creado_en
       FROM propietarios p
      WHERE p.unificado_hacia_id IS NULL
      ORDER BY p.creado_en`
  );

  // UNION-FIND sobre las cuatro señales. Dos fichas que compartan
  // cualquiera caen en el mismo grupo, y eso resuelve la cadena: A y B
  // comparten teléfono, B y C comparten correo, los tres son uno.
  const padre = new Map<string, string>();
  const raiz = (x: string): string => {
    let r = x;
    while (padre.get(r) !== r) r = padre.get(r) ?? r;
    return r;
  };
  for (const f of fichas.rows) padre.set(f.id, f.id);

  const descartados = await paresDescartados(db, "propietario");
  const unir = (a: string, b: string) => {
    // «NO SON LA MISMA PERSONA»: si alguien ya lo revisó, el sistema no
    // vuelve a juntarlas ni de rebote por otra señal.
    if (descartados.has(clavePar(a, b))) return;
    const ra = raiz(a);
    const rb = raiz(b);
    if (ra !== rb) padre.set(rb, ra);
  };

  for (const campo of ["clave", "cedula", "tel", "email"] as const) {
    const porValor = new Map<string, string[]>();
    for (const f of fichas.rows) {
      const v = f[campo];
      if (!v) continue;
      porValor.set(v, [...(porValor.get(v) ?? []), f.id]);
    }
    for (const ids of porValor.values()) {
      for (let i = 1; i < ids.length; i += 1) unir(ids[0], ids[i]);
    }
  }

  const porRaiz = new Map<string, typeof fichas.rows>();
  for (const f of fichas.rows) {
    const r = raiz(f.id);
    porRaiz.set(r, [...(porRaiz.get(r) ?? []), f]);
  }

  const enEspera: Array<{ nombre: string; motivo: string }> = [];
  const grupos: GrupoDeClientes[] = [];
  for (const miembros of porRaiz.values()) {
    if (miembros.length < 2) continue;

    const apartado = GRUPOS_EN_ESPERA.find((g) =>
      miembros.some((m) => m.clave === g.nombreNormalizado)
    );
    if (apartado) {
      enEspera.push({ nombre: miembros[0].nombre, motivo: apartado.motivo });
      continue;
    }

    const cedulas = new Set(miembros.map((m) => m.cedula).filter(Boolean));
    const conCedula = miembros.filter((m) => m.cedula).length;
    const tels = new Set(miembros.map((m) => m.tel).filter(Boolean));
    const correos = new Set(miembros.map((m) => m.email).filter(Boolean));
    const conTel = miembros.filter((m) => m.tel).length;
    const conCorreo = miembros.filter((m) => m.email).length;

    let confianza: ConfianzaDelGrupo;
    let porque: string;
    if (cedulas.size > 1) {
      confianza = "contradictorio";
      porque = `Mismo nombre pero ${cedulas.size} identificaciones distintas: son personas distintas.`;
    } else if (conCedula >= 2) {
      confianza = "alta";
      porque = "Las dos fichas tienen la misma identificación.";
    } else if ((tels.size === 1 && conTel >= 2) || (correos.size === 1 && conCorreo >= 2)) {
      confianza = "media";
      porque =
        tels.size === 1 && conTel >= 2
          ? "Mismo nombre y el mismo teléfono, sin identificaciones que se contradigan."
          : "Mismo nombre y el mismo correo, sin identificaciones que se contradigan.";
    } else {
      confianza = "baja";
      porque = "Solo coincide el nombre. Nadie cargó identificación en estas fichas.";
    }

    const porEnlazar = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM vta_cuentas c
        WHERE c.propietario_id IS NULL
          AND ${NOMBRE_NORMALIZADO("c.cliente_nombre")} = $1`,
      [miembros[0].clave]
    );

    // LA QUE SE SUGIERE: la que más historia tiene. No es «la primera»:
    // en Medicavet la ficha vieja suele ser la vacía.
    const sugerida = [...miembros].sort(
      (a, b) =>
        Number(b.ventas) + Number(b.pacientes) * 10 - (Number(a.ventas) + Number(a.pacientes) * 10)
    )[0];

    grupos.push({
      clave: miembros[0].clave,
      confianza,
      porque,
      fichas: miembros.map((m) => ({
        id: m.id,
        nombre: m.nombre,
        numeroIdentificacion: m.cedula,
        telefono: m.telefono,
        email: m.email,
        direccion: m.direccion,
        pacientes: Number(m.pacientes),
        ventas: Number(m.ventas),
        creadoEn: m.creado_en.toISOString(),
      })),
      ventasPorEnlazar: Number(porEnlazar.rows[0].n),
      sugeridaId: sugerida.id,
    });
  }

  // Primero lo que más destraba, y los contradictorios al final: no son
  // candidatos a unir, están para que alguien los mire y los descarte.
  const orden: Record<ConfianzaDelGrupo, number> = {
    alta: 0,
    media: 1,
    baja: 2,
    contradictorio: 3,
  };
  grupos.sort(
    (a, b) => orden[a.confianza] - orden[b.confianza] || b.ventasPorEnlazar - a.ventasPorEnlazar
  );
  return { grupos: grupos.slice(0, o.limite ?? 200), enEspera };
}
