import { Router } from "express";
import { PoolClient } from "pg";
import { subidaEnMemoria } from "../almacenamiento/nombreSubido";
import { protocoloDeFallecimiento } from "../fidelizacion/motor";
import { registrarInteraccion } from "../crm/interacciones";
import { calcularEdadEfectiva, edadLegibleDe, fechaNacimientoDesdeEdad } from "../edadPaciente";
import { especieCanonica, validarRazaParaEspecie } from "../especiePaciente";
import { asignarNumeroExpedientePaciente } from "../expediente";
import { authenticate, withTenantClient } from "../middleware/auth";
import { soloPersonalDeLaClinica } from "../permisos";
import { almacenamientoPrivado } from "../almacenamiento";
import { contentTypePorClave } from "../almacenamiento/contentType";
import {
  FotoRechazada,
  TOPE_FOTO_BYTES,
  guardarFotoDePaciente,
  quitarFotoDePaciente,
} from "../pacientes/fotoDePaciente";
import { carnesVivos, revocarCarnesDeMascota } from "../appCliente/carne";
import {
  crearPropietario,
  DatosAltaPropietario,
  ERROR_IDENTIFICACION_REPETIDA,
  esIdentificacionRepetida,
} from "../clientes/altaPropietario";
import { avisoDeDuplicado, clientesParecidos } from "../crm/duplicados";
import {
  CambioDeDuenoInvalido,
  MOTIVOS_CAMBIO_DUENO,
  MotivoCambioDueno,
  cambiarDueno,
  cambiosDeshacibles,
  clienteParaConfirmar,
  deshacerCambioDeDueno,
  nombreDeDuenoDelExpediente,
  pendientesQueSeMueven,
} from "../pacientes/duenoDelPaciente";
import {
  MINIMO_RESULTADOS,
  condicionIdentificacionPorDigitos,
  condicionNombreParecido,
  condicionTelefonoPorDigitos,
  fijarUmbralDeSimilitud,
  puntajeNombreParecido,
} from "../busquedaTolerante";
import { cuantasAplicacionesPorAsignar } from "../migracion/aplicacionesPorAsignar";

export const pacientesRouter = Router();

pacientesRouter.use(authenticate, withTenantClient);

// Ampliado a admin_clinica — mismo motivo que propietarios.routes.ts
// (ver prompt_fix_agenda_permisos_paciente.md).
pacientesRouter.use(soloPersonalDeLaClinica());

// ---------------------------------------------------------------------
// Campos editables de la ficha, compartidos por POST y PATCH.
//
// `estado` NO está acá a propósito: el fallecimiento tiene su propio
// endpoint y no tiene vuelta atrás (ver PATCH /:id/estado más abajo).
// `edad_anios` tampoco: dejó de escribirse en la migración 087 — la edad
// se guarda solo como fecha de nacimiento.
// ---------------------------------------------------------------------
interface CamposFichaPaciente {
  nombre?: string;
  especie?: string;
  razaId?: string | null;
  sexo?: "macho" | "hembra" | null;
  estadoReproductivo?: "entero" | "castrado" | "desconocido";
  fechaNacimiento?: string | null;
  /** Alternativa a fechaNacimiento cuando el tutor solo sabe la edad. */
  edadAproximadaAnios?: number | null;
  microchip?: string | null;
  color?: string | null;
  alergias?: string | null;
  alertaManejo?: string | null;
  /* Los opcionales del anexo (A5). Existen en la base desde la
     migracion 111 y hasta ahora no los escribia nadie. */
  pelaje?: string | null;
  caracter?: string | null;
  habitat?: string | null;
  tipoDieta?: string | null;
  alimentacionDetalle?: string | null;
  pedigri?: boolean;
  pedigriRegistro?: string | null;
  partos?: number | null;
}

/* Las columnas opcionales, en el orden en que viajan a los dos INSERT /
   UPDATE. Una sola lista para que el alta y la edicion no se separen. */
const COLUMNAS_OPCIONALES_A5 = [
  "pelaje",
  "caracter",
  "habitat",
  "tipo_dieta",
  "alimentacion_detalle",
  "pedigri",
  "pedigri_registro",
  "partos",
] as const;

function valoresOpcionalesA5(body: CamposFichaPaciente): unknown[] {
  return [
    textoOpcional(body.pelaje),
    textoOpcional(body.caracter),
    textoOpcional(body.habitat),
    textoOpcional(body.tipoDieta),
    textoOpcional(body.alimentacionDetalle),
    body.pedigri === true,
    textoOpcional(body.pedigriRegistro),
    body.partos === null || body.partos === undefined ? null : Math.max(0, Math.trunc(body.partos)),
  ];
}

/* Lo que devuelven el alta y la edicion. Incluye los opcionales y lo que
   le falta a la ficha, que es lo que pinta el aviso de «ficha por
   completar». */
const DEVUELTO_DEL_PACIENTE = `id, numero_expediente, nombre, especie, raza_id, sexo,
                 estado_reproductivo, fecha_nacimiento, fecha_nacimiento_estimada,
                 microchip, color, alergias, alerta_manejo, notas, estado,
                 ${COLUMNAS_OPCIONALES_A5.join(", ")},
                 baja_motivo, baja_en,
                 especie_origen, especie_motivo, especie_deducida_en,
                 pacientes_datos_basicos_faltantes(especie, NULL, raza_id, sexo,
                   estado_reproductivo, fecha_nacimiento, edad_anios) AS datos_basicos_faltantes`;

const SEXOS = ["macho", "hembra"];
const ESTADOS_REPRODUCTIVOS = ["entero", "castrado", "desconocido"];

/**
 * Resuelve la fecha de nacimiento y si es estimada, a partir de los dos
 * caminos que acepta la ficha. Un solo lugar para las dos rutas: si cada
 * una lo resolviera por su cuenta, el alta y la edición podrían discrepar
 * sobre qué cuenta como "estimada".
 *
 * `fechaNacimiento` gana sobre `edadAproximadaAnios` si vienen las dos —
 * una fecha concreta es siempre mejor dato que una edad declarada.
 */
function resolverNacimiento(
  campos: CamposFichaPaciente
): { fecha: string | null; estimada: boolean } | { error: string } {
  if (campos.fechaNacimiento) return { fecha: campos.fechaNacimiento, estimada: false };

  if (campos.edadAproximadaAnios !== undefined && campos.edadAproximadaAnios !== null) {
    const edad = Number(campos.edadAproximadaAnios);
    if (!Number.isFinite(edad) || edad < 0 || edad > 60) {
      return { error: "La edad aproximada tiene que ser un número de años entre 0 y 60." };
    }
    return { fecha: fechaNacimientoDesdeEdad(edad), estimada: true };
  }

  return { fecha: null, estimada: false };
}

/** Validaciones comunes de los campos de la ficha. Devuelve el mensaje ya escrito, o null. */
function validarCamposFicha(campos: CamposFichaPaciente): string | null {
  if (campos.sexo !== undefined && campos.sexo !== null && !SEXOS.includes(campos.sexo)) {
    return "El sexo tiene que ser 'macho' o 'hembra', o quedar vacío.";
  }
  if (campos.estadoReproductivo !== undefined && !ESTADOS_REPRODUCTIVOS.includes(campos.estadoReproductivo)) {
    return "El estado reproductivo tiene que ser 'entero', 'castrado' o 'desconocido'.";
  }
  return null;
}

/** Vacío o solo espacios se guarda como NULL, nunca como cadena vacía. */
function textoOpcional(valor: string | null | undefined): string | null {
  if (valor === undefined || valor === null) return null;
  const limpio = valor.trim();
  return limpio === "" ? null : limpio;
}

// ---------------------------------------------------------------------
// GET /api/pacientes?q=texto&pagina=1
//
// Listado de pacientes de la clínica. Hasta ahora el único listado era
// `GET /api/workspace/pacientes`, que exige rol médico y devuelve TODOS
// los pacientes sin paginar ni buscar — inservible como pantalla y
// cerrado para el administrador. Este es el equivalente de
// `GET /api/propietarios`: misma paginación (20) y mismo gate del router
// (médico o admin de clínica).
//
// Busca por nombre del paciente, número de expediente y nombre del
// propietario. El número se compara como texto para que "7" encuentre el
// expediente 7 sin tener que parsear la búsqueda aparte.
// ---------------------------------------------------------------------
const PACIENTES_POR_PAGINA = 20;

pacientesRouter.get("/", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const pagina = Math.max(1, parseInt(String(req.query.pagina ?? "1"), 10) || 1);

  // SOLO LAS FICHAS POR COMPLETAR (anexo 07-03, A5).
  //
  // La etiqueta sola no alcanza: en un fichero de cuatrocientos
  // pacientes, encontrar las quince que están a medias scrolleando es
  // un trabajo que nadie hace. El criterio es el mismo de la etiqueta
  // —la función de la migración 121— y no una copia: si fueran dos
  // consultas distintas, el filtro mostraría fichas sin etiqueta.
  const soloIncompletas = req.query.incompletas === "1";
  const porCompletar = soloIncompletas
    ? ` AND cardinality(pacientes_datos_basicos_faltantes(p.especie, NULL, p.raza_id, p.sexo,
            p.estado_reproductivo, p.fecha_nacimiento, p.edad_anios)) > 0`
    : "";

  // EL EXPEDIENTE ABSORBIDO NO ESTÁ EN EL FICHERO (anexo 07-03, B1), y
  // su número viejo encuentra al que sobrevivió. El filtro va en las dos
  // ramas porque el fichero sin búsqueda es el que más se mira.
  // TOLERANTE A ERRORES DE ESCRITURA (hallazgo 2 de las pruebas en
  // producción). Acá había `ILIKE '%texto%'`: coincidencia de subcadena,
  // que no perdona ni una letra. **Es el buscador donde «Mylo» no
  // encontraba a «Maylo».** El criterio es el mismo de la paleta de
  // comandos y del buscador de clientes, importado y no copiado.
  // DOS PASOS (ver `busquedaTolerante.ts`): el primero es indexado y el
  // segundo, que recorre la tabla, solo corre si el primero no encontró
  // casi nada. Medido: 8,7 ms contra 213 ms con 10 000 nombres.
  const condicionDe = (conDistancia: boolean) =>
    q
      ? `WHERE p.unificado_hacia_id IS NULL${porCompletar}
           AND (${condicionNombreParecido("p.nombre", 1, q, conDistancia)}
          OR p.numero_expediente::text = $1
          OR $1 = ANY(p.numero_expediente_alias)
          OR ${condicionNombreParecido("prop.nombre", 1, q, conDistancia)}
          -- EL TELEFONO Y LA CEDULA DEL DUEÑO, por PREFIJO y no por
          -- parecido. En una cadena de digitos un «parecido» no es un
          -- error de tipeo: es otro numero. Es el mismo criterio que usa
          -- la busqueda de clientes, y hacia falta aca porque el telefono
          -- es lo primero que la recepcionista tiene a mano cuando el
          -- dueño llama y no se acuerda del nombre de la mascota.
          OR ${condicionTelefonoPorDigitos("prop.telefono", 1)}
          OR ${condicionIdentificacionPorDigitos("prop.numero_identificacion", 1)})`
      : `WHERE p.unificado_hacia_id IS NULL${porCompletar}`;
  const params = q ? [q] : [];

  // EL ORDEN: con búsqueda, lo más parecido primero —y lo exacto antes
  // que todo, que es lo que pide el hallazgo—; sin búsqueda, el fichero
  // alfabético de siempre. Ordenar por nombre con una búsqueda tolerante
  // dejaría al paciente que se escribió bien en cualquier parte de la
  // página.
  // Y CON EL FILTRO «POR COMPLETAR», PRIMERO LAS QUE CORREN (punto 29 D):
  // las mascotas cuyo dueño va a recibir un recordatorio en los próximos
  // treinta días. Completar la ficha de una mascota que nadie va a
  // contactar en meses puede esperar; la del aviso del martes, no.
  const urgentesPrimero = `(EXISTS (
      SELECT 1 FROM cuidados_preventivos cp
       WHERE cp.paciente_id = p.id
         AND cp.fecha_proxima_recomendada BETWEEN current_date AND current_date + 30
    )) DESC, `;
  const orden = q
    ? `ORDER BY ${soloIncompletas ? urgentesPrimero : ""}GREATEST(
         ${puntajeNombreParecido("p.nombre", 1)},
         CASE WHEN p.numero_expediente::text = $1 THEN 1.0 ELSE 0 END,
         ${puntajeNombreParecido("prop.nombre", 1)} * 0.9,
         -- UN TELEFONO O UNA CEDULA QUE EMPIEZA IGUAL ES CASI SEGURO
         -- quien se busca: nadie escribe ocho digitos por casualidad.
         -- Queda en 0.9, debajo del nombre exacto de la mascota y del
         -- numero de expediente, que son la identificacion del paciente.
         CASE WHEN ${condicionTelefonoPorDigitos("prop.telefono", 1)} THEN 0.9 ELSE 0 END,
         CASE WHEN ${condicionIdentificacionPorDigitos("prop.numero_identificacion", 1)}
              THEN 0.9 ELSE 0 END
       ) DESC, p.nombre ASC`
    : `ORDER BY ${soloIncompletas ? urgentesPrimero : ""}p.nombre`;

  try {
    // El umbral de trigramas, local a esta transacción.
    if (q) await fijarUmbralDeSimilitud(req.db!);

    const contar = async (cond: string) =>
      Number(
        (
          await req.db!.query(
            `SELECT COUNT(*) FROM pacientes p
               JOIN propietarios prop ON prop.id = p.propietario_id ${cond}`,
            params
          )
        ).rows[0].count
      );

    let condicion = condicionDe(false);
    let total = await contar(condicion);
    // EL SEGUNDO PASO. Se decide con el conteo, que es la misma consulta
    // que la pantalla ya necesitaba: no agrega una ida más en el caso
    // normal.
    if (q && total < MINIMO_RESULTADOS) {
      const ancha = condicionDe(true);
      const totalAncho = await contar(ancha);
      if (totalAncho > total) {
        condicion = ancha;
        total = totalAncho;
      }
    }

    const result = await req.db!.query(
      `SELECT p.id, p.numero_expediente, p.nombre, p.especie, p.sexo, p.estado,
              p.fecha_nacimiento, p.fecha_nacimiento_estimada, p.edad_anios,
              raza_visible(p.raza_id, p.raza) AS raza,
              foto_url_paciente(p.id, p.foto_clave, p.foto_actualizada_en) AS foto_url,
              prop.id AS propietario_id, prop.nombre AS propietario_nombre,
              -- «Ficha por completar»: lo que el alta rápida no pidió. La
              -- cuenta la hace la función de la migración 121, la misma
              -- que usan la ficha y el resumen del expediente.
              pacientes_datos_basicos_faltantes(p.especie, p.raza, p.raza_id, p.sexo,
                p.estado_reproductivo, p.fecha_nacimiento, p.edad_anios)
                AS datos_basicos_faltantes
       FROM pacientes p
       JOIN propietarios prop ON prop.id = p.propietario_id
       LEFT JOIN razas r ON r.id = p.raza_id
       ${condicion}
       ${orden}
       LIMIT ${PACIENTES_POR_PAGINA} OFFSET ${(pagina - 1) * PACIENTES_POR_PAGINA}`,
      params
    );

    res.json({
      pacientes: result.rows.map((fila) => ({
        ...fila,
        // La edad se deriva siempre por el único punto de cálculo; nunca
        // se manda `edad_anios` crudo al cliente (ver edadPaciente.ts).
        edad_anios: calcularEdadEfectiva(fila.fecha_nacimiento, fila.edad_anios),
        // LA FRASE LA ARMA EL BACKEND, no el navegador.
        //
        // La ficha hacia `${p.edad_anios} años` y mostraba «0.5 años»
        // para un cachorro de seis meses. Arreglarlo en el navegador
        // habria dejado la misma cuenta escrita en siete pantallas, el
        // PDF y los correos, cada una con su version. `edadLegibleDe` es
        // la unica, y viaja ya resuelta.
        edad_legible: edadLegibleDe(fila.fecha_nacimiento, fila.edad_anios),
      })),
      total,
      pagina,
      porPagina: PACIENTES_POR_PAGINA,
    });
  } catch (err) {
    console.error("GET /pacientes", err);
    res.status(500).json({ error: "Error al listar los pacientes." });
  }
});

// ---------------------------------------------------------------------
// POST /api/pacientes
// Alta de mascota nueva. razaId es opcional (igual que antes lo era
// `raza` en texto libre) pero si viene, se valida que exista y que
// corresponda a la especie declarada — con la MISMA función que usa el
// PATCH (`validarRazaParaEspecie`), no con una copia.
//
// El número de expediente del paciente se asigna en ESTA transacción (la
// del request, abierta por withTenantClient), igual que el del caso: si
// el INSERT falla, el número no se consume. Ver expediente.ts.
//
// `estado` NO se acepta acá: nace 'activo' (default de la columna) y se
// marca 'fallecido' solo desde el endpoint dedicado más abajo.
// ---------------------------------------------------------------------
pacientesRouter.post("/", async (req, res) => {
  const body = req.body as CamposFichaPaciente & {
    propietarioId?: string;
    /* El alta desde el fichero puede crear al dueño en el mismo paso
       (anexo 07-03, A5): el cliente que llega con su mascota por primera
       vez es un solo gesto, no dos pantallas. */
    propietarioNuevo?: DatosAltaPropietario & { confirmado?: boolean };
  };
  const { propietarioId, nombre, especie } = body;

  if (!propietarioId && !body.propietarioNuevo?.nombre?.trim()) {
    return res.status(400).json({ error: "Falta el propietario: hay que elegir uno o crear uno nuevo." });
  }
  if (!nombre || !nombre.trim() || !especie || !especie.trim()) {
    return res.status(400).json({ error: "Faltan el nombre o la especie." });
  }
  const errorCampos = validarCamposFicha(body);
  if (errorCampos) return res.status(400).json({ error: errorCampos });

  const nacimiento = resolverNacimiento(body);
  if ("error" in nacimiento) return res.status(400).json({ error: nacimiento.error });

  try {
    const raza = await validarRazaParaEspecie(req.db!, body.razaId, especie);
    if (!raza.ok) return res.status(400).json({ error: raza.error });

    // El dueño primero, en la MISMA transacción de la request: si el
    // paciente falla después, no queda un cliente suelto que nadie pidió.
    let duenoId = propietarioId;
    let propietarioCreado = null;
    if (!duenoId && body.propietarioNuevo) {
      const nuevoDueno = body.propietarioNuevo;
      if (!nuevoDueno.confirmado) {
        const parecidos = await clientesParecidos(req.db!, nuevoDueno, { soloFuertes: true });
        if (parecidos.length > 0) {
          return res.status(409).json({
            error: avisoDeDuplicado(parecidos),
            codigo: "POSIBLE_DUPLICADO",
            candidatos: parecidos,
          });
        }
      }
      try {
        propietarioCreado = await crearPropietario(
          req.db!,
          req.auth!.tenantId!,
          nuevoDueno,
          req.auth!.userId
        );
      } catch (err) {
        if (esIdentificacionRepetida(err)) {
          return res.status(409).json({ error: ERROR_IDENTIFICACION_REPETIDA });
        }
        throw err;
      }
      duenoId = propietarioCreado.id;
    }

    const numeroExpediente = await asignarNumeroExpedientePaciente(req.db!, req.auth!.tenantId!);

    const result = await req.db!.query(
      `INSERT INTO pacientes
         (tenant_id, propietario_id, numero_expediente, nombre, especie, raza_id, sexo,
          estado_reproductivo, fecha_nacimiento, fecha_nacimiento_estimada,
          microchip, color, alergias, alerta_manejo, creado_por,
          ${COLUMNAS_OPCIONALES_A5.join(", ")})
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $23,
               $15, $16, $17, $18, $19, $20, $21, $22)
       RETURNING ${DEVUELTO_DEL_PACIENTE}`,
      [
        req.auth!.tenantId,
        duenoId,
        numeroExpediente,
        nombre.trim(),
        // LA ESPECIE SE GUARDA EN EL VOCABULARIO ÚNICO. «perro» y
        // «canina» entran igual y quedan como «Canino»; lo que no se
        // reconoce se guarda tal cual, porque cambiárselo a «Canino»
        // sería inventarle la especie a un animal.
        especieCanonica(especie) ?? especie.trim(),
        body.razaId || null,
        body.sexo ?? null,
        body.estadoReproductivo ?? "desconocido",
        nacimiento.fecha,
        nacimiento.estimada,
        textoOpcional(body.microchip),
        textoOpcional(body.color),
        textoOpcional(body.alergias),
        textoOpcional(body.alertaManejo),
        ...valoresOpcionalesA5(body),
        // $23 — QUIEN DIO EL ALTA (15/12). Va al final del array, despues
        // de los opcionales del A5, para no renumerar veintidos
        // parametros; por eso la consulta nombra $23 en el medio.
        req.auth!.userId ?? null,
      ]
    );

    await registrarInteraccion(req.db!, {
      tenantId: req.auth!.tenantId!,
      tipo: "mascota_registrada",
      pacienteId: result.rows[0].id,
      origenTabla: "pacientes",
      origenId: result.rows[0].id,
      personaId: req.auth!.userId,
      resumen: `${result.rows[0].nombre} (${result.rows[0].especie})`,
    });

    res.status(201).json({
      paciente: { ...result.rows[0], raza: raza.razaNombre },
      propietario: propietarioCreado,
    });
  } catch (err) {
    console.error("POST /pacientes", err);
    res.status(500).json({ error: "Error al crear la mascota." });
  }
});

// ---------------------------------------------------------------------
// PATCH /api/pacientes/:id
//
// Edición de la ficha. Hasta ahora NO existía: el único UPDATE sobre
// `pacientes` en todo el backend era marcar el fallecimiento, así que
// nombre, especie, raza, sexo y fecha de nacimiento eran inmutables desde
// la aplicación y un error de carga solo se corregía en la base (ver el
// relevamiento §9.2).
//
// Reemplazo completo, no parcial: la pantalla manda la ficha entera, así
// que un campo ausente significa "vaciarlo", no "dejarlo como está". Es
// el mismo criterio de `PATCH /api/propietarios/:id`.
//
// `estado` no se acepta: un fallecido no vuelve a 'activo' por esta vía
// (ni por ninguna otra desde la aplicación).
// ---------------------------------------------------------------------
pacientesRouter.patch("/:id", async (req, res) => {
  const body = req.body as CamposFichaPaciente;
  const { nombre, especie } = body;

  if (!nombre || !nombre.trim() || !especie || !especie.trim()) {
    return res.status(400).json({ error: "Faltan el nombre o la especie." });
  }
  const errorCampos = validarCamposFicha(body);
  if (errorCampos) return res.status(400).json({ error: errorCampos });

  const nacimiento = resolverNacimiento(body);
  if ("error" in nacimiento) return res.status(400).json({ error: nacimiento.error });

  try {
    const raza = await validarRazaParaEspecie(req.db!, body.razaId, especie);
    if (!raza.ok) return res.status(400).json({ error: raza.error });

    const result = await req.db!.query(
      `UPDATE pacientes SET
         -- EL TIPO DEL PARAMETRO SE ESCRIBE. No es decoracion: sin el
         -- $2 cae en dos usos que Postgres tipa distinto —aca es
         -- varchar por la columna, y mas abajo, dentro del CASE, queda
         -- text—, y la respuesta es «inconsistent types deduced for
         -- parameter $2 (text versus character varying)» AL PREPARAR.
         --
         -- Al preparar, no al ejecutar: fallaba para TODOS los
         -- pacientes y con cualquier especie, asi que la ficha no se
         -- podia guardar en ninguna clinica. La pantalla solo mostraba
         -- «Error al actualizar la ficha del paciente», que es el 500
         -- generico, y por eso parecia un problema de la especie en
         -- minuscula. Es la misma familia que el ::text pegado al
         -- ultimo operando del reporte de grooming.
         nombre = $1, especie = $2::varchar, raza_id = $3, sexo = $4, estado_reproductivo = $5,
         fecha_nacimiento = $6, fecha_nacimiento_estimada = $7,
         microchip = $8, color = $9, alergias = $10, alerta_manejo = $11,
         pelaje = $13, caracter = $14, habitat = $15, tipo_dieta = $16,
         alimentacion_detalle = $17, pedigri = $18, pedigri_registro = $19, partos = $20,
         -- SI UNA PERSONA LA GUARDA, YA NO ES UNA DEDUCCIÓN. Quien edita
         -- la ficha está mirando al animal o su historia; dejar la marca
         -- «deducida» después de eso haría que la cola de revisión nunca
         -- se vacíe.
         especie_origen = CASE
           WHEN especie_origen = 'deducida' AND $2::varchar IS DISTINCT FROM especie THEN NULL
           WHEN especie_origen = 'deducida' THEN 'confirmada'
           ELSE especie_origen END,
         -- Si la corrigieron, el motivo de la deducción ya no describe
         -- nada: se borra en vez de quedar explicando una especie que
         -- la ficha no tiene.
         especie_motivo = CASE
           WHEN especie_origen = 'deducida' AND $2::varchar IS DISTINCT FROM especie THEN NULL
           ELSE especie_motivo END,
         especie_confirmada_por = CASE WHEN especie_origen = 'deducida' THEN $21::uuid ELSE especie_confirmada_por END,
         especie_confirmada_en = CASE WHEN especie_origen = 'deducida' THEN now() ELSE especie_confirmada_en END
       WHERE id = $12
       RETURNING ${DEVUELTO_DEL_PACIENTE}`,
      [
        nombre.trim(),
        // LA ESPECIE SE GUARDA EN EL VOCABULARIO ÚNICO. «perro» y
        // «canina» entran igual y quedan como «Canino»; lo que no se
        // reconoce se guarda tal cual, porque cambiárselo a «Canino»
        // sería inventarle la especie a un animal.
        especieCanonica(especie) ?? especie.trim(),
        body.razaId || null,
        body.sexo ?? null,
        body.estadoReproductivo ?? "desconocido",
        nacimiento.fecha,
        nacimiento.estimada,
        textoOpcional(body.microchip),
        textoOpcional(body.color),
        textoOpcional(body.alergias),
        textoOpcional(body.alertaManejo),
        req.params.id,
        ...valoresOpcionalesA5(body),
        req.auth!.userId,
      ]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Paciente no encontrado." });
    }

    const paciente = result.rows[0];
    res.json({
      paciente: {
        ...paciente,
        raza: raza.razaNombre,
        edad_anios: calcularEdadEfectiva(paciente.fecha_nacimiento, null),
        edad_legible: edadLegibleDe(paciente.fecha_nacimiento, null),
      },
    });
  } catch (err) {
    console.error("PATCH /pacientes/:id", err);
    res.status(500).json({ error: "Error al actualizar la ficha del paciente." });
  }
});

// ---------------------------------------------------------------------
// PATCH /api/pacientes/:id/estado — LA BAJA DEL PACIENTE
//
// prompt_code_paciente_nacimiento_estado.md, Parte B2 — nació como el
// único punto para registrar un fallecimiento. El anexo del 07 (A5) lo
// amplía a los cuatro estados de baja que la migración 111 agregó al
// CHECK: fallecido, extraviado, transferido y otro. La confirmación
// sigue siendo del frontend; acá se exige el dato que cada baja necesita.
//
// EL MOTIVO ES OBLIGATORIO EN LOS CUATRO. Una ficha que dice
// «transferido» y nada más no le sirve a quien la lea en dos años. Sale
// del catálogo `motivo_baja` de la clínica, y «otro» admite texto libre.
//
// `fecha_fallecimiento` sigue siendo obligatoria SOLO para 'fallecido',
// y sigue siendo la columna que miran los avisos: no se reemplaza por
// `baja_en`, que es la fecha de la baja en general.
//
// NO HAY VUELTA A 'activo' desde la aplicación, igual que antes: el
// `WHERE estado = 'activo'` lo impide y es deliberado.
// ---------------------------------------------------------------------
const ESTADOS_DE_BAJA = ["fallecido", "extraviado", "transferido", "baja_otro"] as const;
type EstadoDeBaja = (typeof ESTADOS_DE_BAJA)[number];

pacientesRouter.patch("/:id/estado", async (req, res) => {
  const { estado, fechaFallecimiento, motivo, fecha } = req.body as {
    estado?: string;
    fechaFallecimiento?: string;
    motivo?: string;
    fecha?: string;
  };

  if (!estado || !(ESTADOS_DE_BAJA as readonly string[]).includes(estado)) {
    return res.status(400).json({
      error: `El estado tiene que ser uno de: ${ESTADOS_DE_BAJA.join(", ")}.`,
    });
  }
  if (!motivo || !motivo.trim()) {
    return res.status(400).json({ error: "Falta el motivo de la baja." });
  }
  if (estado === "fallecido" && !fechaFallecimiento) {
    return res.status(400).json({ error: "Falta la fecha de fallecimiento." });
  }

  try {
    const result = await req.db!.query(
      // $1 va casteado en los dos usos: sin el cast, Postgres lo deduce
      // una vez como el tipo de la columna y otra por la comparación, y
      // se queja con «inconsistent types deduced for parameter $1». Es
      // el mismo tropiezo que ya costó un arreglo en el CASE WHEN de
      // agentes por país.
      `UPDATE pacientes
          SET estado = $1::varchar,
              fecha_fallecimiento = CASE WHEN $1::varchar = 'fallecido'
                                         THEN $2::date ELSE fecha_fallecimiento END,
              baja_motivo = $3,
              baja_en = COALESCE($4::date, $2::date, CURRENT_DATE)
        WHERE id = $5 AND estado = 'activo'
       RETURNING id, nombre, estado, fecha_fallecimiento, baja_motivo, baja_en::text AS baja_en`,
      [estado as EstadoDeBaja, fechaFallecimiento ?? null, motivo.trim(), fecha ?? null, req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "El paciente no existe o ya está dado de baja." });
    }

    // ---------------------------------------------------------------
    // EL PROTOCOLO DE FALLECIMIENTO, EN LA MISMA TRANSACCIÓN (15a, §6).
    //
    // `req.db` es el cliente de la request, así que esto corre dentro de
    // la misma transacción que acaba de dar de baja al paciente: o pasa
    // todo o no pasa nada. El prompt lo pide así, y el motivo es
    // concreto — si la cancelación fallara después de la baja, la
    // clínica quedaría esperando una cita de una mascota que murió y el
    // job de la noche podría escribirle al dueño.
    //
    // Corre para LOS CUATRO ESTADOS DE BAJA y no solo para «fallecido»:
    // a una mascota transferida a otra clínica tampoco hay que mandarle
    // recordatorios. Lo único exclusivo del fallecimiento es la
    // condolencia y el período de duelo, y eso lo decide el propio
    // protocolo mirando el estado.
    const protocolo = await protocoloDeFallecimiento(req.db!, req.auth!.tenantId!, req.params.id);

    res.json({ paciente: result.rows[0], protocolo });
  } catch (err) {
    console.error("PATCH /pacientes/:id/estado", err);
    res.status(500).json({ error: "Error al registrar la baja del paciente." });
  }
});

// =====================================================================
// EL DUEÑO DE LA MASCOTA: CAMBIARLO, DEJARLA SIN DUEÑO, DESHACER
// =====================================================================
//
// Secciones 5 y 6 del prompt de las colas de la migración.
//
// EL DEFECTO QUE CIERRAN: el único lugar del sistema que cambiaba el
// dueño de una mascota era la cola «Pacientes por asignar dueño», con un
// solo clic y sin confirmación. En Medicavet esa cola tiene 964 filas.
//
// LOS TRES ENDPOINTS SON TRES PASOS DE LA MISMA OPERACIÓN, y están
// separados a propósito:
//
//   1. GET …/dueno/opciones — qué motivos hay y qué quedaría pendiente
//      de mover. Lo pide la pantalla al abrir el panel.
//   2. GET …/dueno/confirmacion — los datos del cliente elegido, para
//      la pregunta «¿es este?». ES EL PASO QUE NO EXISTÍA.
//   3. POST …/dueno — el cambio, que exige motivo.
//
// El permiso es el del router: el mismo personal que edita la ficha del
// paciente. Lo pide el prompt y es coherente — quien puede corregir el
// nombre de la mascota puede corregir de quién es—.
// ---------------------------------------------------------------------

pacientesRouter.get("/:id/dueno/opciones", async (req, res) => {
  try {
    const actual = await req.db!.query<{ propietario_id: string }>(
      `SELECT propietario_id FROM pacientes WHERE tenant_id = $1 AND id = $2`,
      [req.auth!.tenantId!, req.params.id]
    );
    if (!actual.rows[0]) return res.status(404).json({ error: "Esa mascota no existe." });

    res.json({
      motivos: MOTIVOS_CAMBIO_DUENO,
      actual: await clienteParaConfirmar(
        req.db!,
        req.auth!.tenantId!,
        actual.rows[0].propietario_id
      ),
      pendientes: await pendientesQueSeMueven(req.db!, req.auth!.tenantId!, req.params.id),
      // El nombre de dueño que traía el expediente, para precargar el
      // buscador (sección 6). Sale de la fila de la cola, que es donde
      // la migración lo dejó escrito.
      nombreDelExpediente: await nombreDeDuenoDelExpediente(
        req.db!,
        req.auth!.tenantId!,
        req.params.id
      ),
      deshacibles: await cambiosDeshacibles(req.db!, req.auth!.tenantId!, [req.params.id]),
    });
  } catch (err) {
    console.error("GET /pacientes/:id/dueno/opciones", err);
    res.status(500).json({ error: "No se pudieron leer las opciones de dueño." });
  }
});

pacientesRouter.get("/:id/dueno/confirmacion", async (req, res) => {
  try {
    const propietarioId = String(req.query.propietarioId ?? "");
    if (!propietarioId) return res.status(400).json({ error: "Falta el cliente." });
    const cliente = await clienteParaConfirmar(req.db!, req.auth!.tenantId!, propietarioId);
    if (!cliente) return res.status(404).json({ error: "Ese cliente no existe." });
    res.json({ cliente });
  } catch (err) {
    console.error("GET /pacientes/:id/dueno/confirmacion", err);
    res.status(500).json({ error: "No se pudieron leer los datos del cliente." });
  }
});

pacientesRouter.post("/:id/dueno", async (req, res) => {
  const { propietarioId, motivo, nota, moverPendientes, dejarSinDueno } = req.body as {
    propietarioId?: string | null;
    motivo?: string;
    nota?: string | null;
    moverPendientes?: boolean;
    dejarSinDueno?: boolean;
  };

  // «DEJAR SIN DUEÑO» ES EXPLÍCITO, no un `propietarioId` ausente. Un
  // cuerpo al que se le olvidó el cliente no puede significar «dejala
  // sin dueño»: eso convertiría un error de la pantalla en una mascota
  // desasignada.
  if (!dejarSinDueno && !propietarioId) {
    return res.status(400).json({
      error: "Falta el cliente. Para dejarla sin dueño hay que pedirlo explícitamente.",
    });
  }

  try {
    const r = await cambiarDueno(req.db!, req.auth!.tenantId!, {
      pacienteId: req.params.id,
      propietarioNuevoId: dejarSinDueno ? null : String(propietarioId),
      motivo: motivo as MotivoCambioDueno,
      nota: nota ?? null,
      personaId: req.auth!.userId ?? null,
      moverPendientes: moverPendientes === true,
    });
    // SECCIÓN 4: «si la mascota tenía vacunas o ventas pendientes de
    // asignar a ese cliente, se ofrece resolverlas en el mismo paso».
    // Se devuelve el NÚMERO y la pantalla ofrece ir a la cola. Asignarlas
    // acá sería adivinar a cuál mascota del cliente va cada una, que es
    // exactamente la decisión que la cola existe para que tome una
    // persona.
    res.json({
      ...r,
      aplicacionesPorAsignarDelCliente: await cuantasAplicacionesPorAsignar(
        req.db!,
        req.auth!.tenantId!,
        r.nuevo.id
      ),
    });
  } catch (err) {
    if (err instanceof CambioDeDuenoInvalido) {
      return res.status(400).json({ error: err.message });
    }
    console.error("POST /pacientes/:id/dueno", err);
    res.status(500).json({ error: "No se pudo cambiar el dueño." });
  }
});

/**
 * Deshace un cambio de dueño de los últimos 7 días.
 *
 * NO VA BAJO `/:id`: el cambio ya sabe de qué paciente es, y pedir el
 * id del paciente además del id del cambio abriría la puerta a que no
 * coincidan.
 */
pacientesRouter.post("/cambios-dueno/:cambioId/deshacer", async (req, res) => {
  try {
    const r = await deshacerCambioDeDueno(
      req.db!,
      req.auth!.tenantId!,
      req.params.cambioId,
      req.auth!.userId ?? null
    );
    res.json(r);
  } catch (err) {
    if (err instanceof CambioDeDuenoInvalido) {
      return res.status(400).json({ error: err.message });
    }
    console.error("POST /pacientes/cambios-dueno/:id/deshacer", err);
    res.status(500).json({ error: "No se pudo deshacer el cambio." });
  }
});

// ---------------------------------------------------------------------
// GET /api/pacientes/:id/historial-farmacologico
//
// Consulta SQL directa, sin IA — mezcla recetas de cualquier agente
// (GCIS, ICIS, u otros) a propósito: el historial es del paciente, no
// de un agente en particular. No filtra por médico emisor: cualquier
// médico del tenant puede ver el historial completo del paciente, igual
// que ya pueden buscar/ver el paciente en el wizard de "Nuevo Caso".
// ---------------------------------------------------------------------
pacientesRouter.get("/:id/historial-farmacologico", async (req, res) => {
  try {
    const filasResult = await req.db!.query(
      `SELECT r.id AS receta_id, r.emitido_en, m.nombre AS medico_nombre,
              (r.validacion_ia IS NOT NULL) AS fue_validada,
              (r.atencion_id IS NOT NULL) AS con_visita,
              ri.medicamento_id, med.nombre AS medicamento_nombre,
              ri.dosis, ri.frecuencia, ri.duracion, ri.orden
       FROM recetas r
       JOIN personas m ON m.id = r.medico_id
       JOIN receta_items ri ON ri.receta_id = r.id
       JOIN medicamentos med ON med.id = ri.medicamento_id
       WHERE r.paciente_id = $1 AND r.estado = 'emitida'
       ORDER BY r.emitido_en DESC, ri.orden ASC`,
      [req.params.id]
    );

    const recetasPorId = new Map<
      string,
      {
        id: string;
        emitido_en: string;
        medico_nombre: string;
        fue_validada: boolean;
        // prompt_code_registro_atencion.md, respuesta del usuario — hace
        // visible en el historial cuál de los dos caminos generó cada
        // receta: con_visita=true vino de una atención (paciente
        // presente), false es un ajuste sin visita (POST /casos/:id/recetas).
        con_visita: boolean;
        items: { medicamento_id: string; medicamento_nombre: string; dosis: string; frecuencia: string; duracion: string }[];
      }
    >();
    const conteoMedicamentos = new Map<string, { nombre: string; veces: number }>();

    for (const fila of filasResult.rows) {
      if (!recetasPorId.has(fila.receta_id)) {
        recetasPorId.set(fila.receta_id, {
          id: fila.receta_id,
          emitido_en: fila.emitido_en,
          medico_nombre: fila.medico_nombre,
          fue_validada: fila.fue_validada,
          con_visita: fila.con_visita,
          items: [],
        });
      }
      recetasPorId.get(fila.receta_id)!.items.push({
        medicamento_id: fila.medicamento_id,
        medicamento_nombre: fila.medicamento_nombre,
        dosis: fila.dosis,
        frecuencia: fila.frecuencia,
        duracion: fila.duracion,
      });

      const actual = conteoMedicamentos.get(fila.medicamento_id) ?? { nombre: fila.medicamento_nombre, veces: 0 };
      actual.veces += 1;
      conteoMedicamentos.set(fila.medicamento_id, actual);
    }

    res.json({
      recetas: Array.from(recetasPorId.values()),
      medicamentosRepetidos: Array.from(conteoMedicamentos.entries()).map(([medicamentoId, datos]) => ({
        medicamentoId,
        nombre: datos.nombre,
        veces: datos.veces,
      })),
    });
  } catch (err) {
    console.error("GET /pacientes/:id/historial-farmacológico", err);
    res.status(500).json({ error: "Error al obtener el historial farmacológico." });
  }
});

// ---------------------------------------------------------------------
// GET /api/pacientes/:id/atenciones-sin-caso
//
// Atenciones de este paciente cuya cita todavía no tiene caso vinculado
// — candidatas para que el médico las asocie a un caso ya abierto desde
// la pantalla "Vincular atención anterior" (PATCH /citas/:id/caso hace
// el vínculo real). Mismo criterio que historial-farmacologico: no
// filtra por médico, cualquiera del tenant puede ver y vincular. Una
// atención cuya cita YA tiene caso_id (este u otro) no aparece acá —
// nunca se ofrece "robar" un vínculo existente.
// ---------------------------------------------------------------------
pacientesRouter.get("/:id/atenciones-sin-caso", async (req, res) => {
  try {
    const result = await req.db!.query(
      `SELECT a.id AS atencion_id, a.cita_id, a.nota_medica, a.peso, a.temperatura,
              c.fecha, c.hora_inicio, c.hora_fin, per.nombre AS medico_nombre
       FROM atenciones a
       -- LEFT JOIN: UNA ATENCIÓN IMPORTADA NO TIENE CITA (21b).
       -- Una consulta de 2022 ocurrió, pero no fue una cita de esta
       -- agenda. Con el JOIN de antes, el historial entero
       -- desaparecía de esta consulta sin que nada fallara.
       LEFT JOIN citas c ON c.id = a.cita_id
       -- Y «personas» también, porque el médico de una consulta
       -- importada puede no tener usuario: su nombre viaja en
       -- «medico_nombre_origen».
       LEFT JOIN personas per ON per.id = a.medico_id
       WHERE a.paciente_id = $1 AND c.caso_id IS NULL
       ORDER BY c.fecha DESC, c.hora_inicio DESC`,
      [req.params.id]
    );
    res.json({ atenciones: result.rows });
  } catch (err) {
    console.error("GET /pacientes/:id/atenciones-sin-caso", err);
    res.status(500).json({ error: "Error al obtener las atenciones sin caso." });
  }
});

// ---------------------------------------------------------------------
// POST /api/pacientes/:id/cuidados-preventivos
// GET  /api/pacientes/:id/cuidados-preventivos
//
// prompt_code_notificaciones_pendientes.md, Parte A — segundo tipo
// ('vacunacion'), con vacuna obligatoria y lote opcional (solo lo que la
// vacunación necesita y la desparasitación no; ver migración 055). El
// job diario de notificaciones lee de esta misma tabla, nunca la
// modifica.
// ---------------------------------------------------------------------
// prompt_code_paciente_nacimiento_estado.md, Parte A — la desparasitación
// distingue interna/externa (obligatorio, son dos cosas clínicamente
// distintas) + producto aplicado en texto libre (opcional, mismo criterio
// que `vacuna`: los nombres comerciales varían mucho entre países). El
// disparador del aviso de "próxima" (jobs/notificaciones.job.ts) no
// necesitó cambios — ya procesa cada fila de cuidados_preventivos por
// separado, así que dos desparasitaciones vigentes con fechas distintas
// ya disparaban cada una por su cuenta antes de este cambio.
// prompt_code_registro_atencion.md, Paso 4 — atencionId opcional (este
// endpoint ya funcionaba sin caso; ahora también se llama desde el
// Registro de Atención, que sí quiere el vínculo). enfermedadIds solo
// aplica a tipo='vacunacion': selección múltiple del catálogo de
// plataforma, opcional — sin eso el sistema no puede razonar sobre la
// vacuna en un caso futuro, pero no bloquea el registro.
pacientesRouter.post("/:id/cuidados-preventivos", async (req, res) => {
  const {
    tipo,
    fechaAplicacion,
    fechaProximaRecomendada,
    vacuna,
    lote,
    subtipoDesparasitacion,
    productoDesparasitacion,
    atencionId,
    enfermedadIds,
  } = req.body as {
    tipo?: "desparasitacion" | "vacunacion";
    fechaAplicacion?: string;
    fechaProximaRecomendada?: string;
    vacuna?: string;
    lote?: string;
    subtipoDesparasitacion?: "interna" | "externa";
    productoDesparasitacion?: string;
    atencionId?: string;
    enfermedadIds?: string[];
  };

  if (!tipo || !fechaAplicacion || !fechaProximaRecomendada) {
    return res.status(400).json({ error: "Faltan tipo, fechaAplicacion o fechaProximaRecomendada." });
  }
  if (tipo !== "desparasitacion" && tipo !== "vacunacion") {
    return res.status(400).json({ error: "El tipo debe ser 'desparasitación' o 'vacunación'." });
  }
  if (tipo === "vacunacion" && !vacuna?.trim()) {
    return res.status(400).json({ error: "Falta indicar qué vacuna se aplicó." });
  }
  if (tipo === "desparasitacion" && subtipoDesparasitacion !== "interna" && subtipoDesparasitacion !== "externa") {
    return res.status(400).json({ error: "Falta indicar si la desparasitación es interna o externa." });
  }

  try {
    const result = await req.db!.query(
      `INSERT INTO cuidados_preventivos
         (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada, registrado_por, vacuna, lote,
          subtipo_desparasitacion, producto_desparasitacion, atencion_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id, tipo, fecha_aplicacion, fecha_proxima_recomendada, registrado_por, creado_en, vacuna, lote,
                 subtipo_desparasitacion, producto_desparasitacion, atencion_id`,
      [
        req.auth!.tenantId,
        req.params.id,
        tipo,
        fechaAplicacion,
        fechaProximaRecomendada,
        req.auth!.userId,
        tipo === "vacunacion" ? vacuna!.trim() : null,
        tipo === "vacunacion" ? lote?.trim() || null : null,
        tipo === "desparasitacion" ? subtipoDesparasitacion : null,
        tipo === "desparasitacion" ? productoDesparasitacion?.trim() || null : null,
        atencionId ?? null,
      ]
    );
    const cuidadoPreventivo = result.rows[0];

    if (tipo === "vacunacion" && enfermedadIds && enfermedadIds.length > 0) {
      for (const enfermedadId of enfermedadIds) {
        await req.db!.query(
          `INSERT INTO cuidado_preventivo_enfermedades (cuidado_preventivo_id, enfermedad_id) VALUES ($1, $2)`,
          [cuidadoPreventivo.id, enfermedadId]
        );
      }
    }

    // CRM: la vacuna o la desparasitacion cargada a mano desde la ficha
    // tambien es un evento. La que entra por el cierre de una atencion
    // la registra ese cierre.
    await registrarInteraccion(req.db!, {
      tenantId: req.auth!.tenantId!,
      tipo: cuidadoPreventivo.tipo === "vacunacion" ? "vacuna_aplicada" : "desparasitacion",
      pacienteId: req.params.id,
      // AL MEDIODÍA UTC, no a medianoche (defecto del 2026-11-27).
      // `fecha_aplicacion` es DATE y llega como medianoche: mostrado en
      // la zona de la clínica, el 27 a las 00:00 UTC es el 26 a las
      // 18:00 en Costa Rica, y la vacuna figuraba un día antes de lo
      // que el usuario tecleó. Al mediodía el día es el mismo en toda
      // zona entre UTC−11 y UTC+11.
      ocurridoEn: `${String(cuidadoPreventivo.fecha_aplicacion).slice(0, 10)}T12:00:00Z`,
      origenTabla: "cuidados_preventivos",
      origenId: cuidadoPreventivo.id,
      personaId: req.auth!.userId,
      resumen:
        cuidadoPreventivo.vacuna ?? cuidadoPreventivo.producto_desparasitacion ?? null,
    });

    res.status(201).json({ cuidadoPreventivo });
  } catch (err) {
    console.error("POST /pacientes/:id/cuidados-preventivos", err);
    res.status(500).json({ error: "Error al registrar el cuidado preventivo." });
  }
});

pacientesRouter.get("/:id/cuidados-preventivos", async (req, res) => {
  try {
    const result = await req.db!.query(
      `SELECT cp.id, cp.tipo, cp.fecha_aplicacion, cp.fecha_proxima_recomendada, cp.creado_en,
              cp.vacuna, cp.lote, cp.subtipo_desparasitacion, cp.producto_desparasitacion,
              cp.confianza, cp.origen_sistema,
              per.nombre AS registrado_por_nombre,
              COALESCE(
                (SELECT array_agg(ev.nombre ORDER BY ev.nombre)
                 FROM cuidado_preventivo_enfermedades cpe
                 JOIN enfermedades_vacuna ev ON ev.id = cpe.enfermedad_id
                 WHERE cpe.cuidado_preventivo_id = cp.id),
                ARRAY[]::text[]
              ) AS enfermedades_cubiertas
       FROM cuidados_preventivos cp
       -- LEFT: lo importado no tiene quién lo registró. Con el JOIN
       -- interno esta lista devolvía 24 de 4 020 filas.
       LEFT JOIN personas per ON per.id = cp.registrado_por
       WHERE cp.paciente_id = $1
       ORDER BY cp.fecha_aplicacion DESC`,
      [req.params.id]
    );
    res.json({ cuidadosPreventivos: result.rows });
  } catch (err) {
    console.error("GET /pacientes/:id/cuidados-preventivos", err);
    res.status(500).json({ error: "Error al obtener los cuidados preventivos." });
  }
});

// ---------------------------------------------------------------------
// GET /api/pacientes/:id/cronologia
//
// UNA sola línea de tiempo del paciente. Mezcla cinco orígenes que hasta
// ahora solo se podían ver por separado y cada uno desde su propia
// pantalla: atenciones (la visita), apertura y cierre de casos, vacunas,
// desparasitaciones y recetas emitidas.
//
// Está ANTES de `GET /:id` en el archivo por costumbre de lectura, no por
// necesidad: Express compara por cantidad de segmentos, así que
// `/:id/cronologia` nunca cae en `/:id`.
//
// La fecha de cada evento se resuelve EN SQL al día calendario de la
// zona horaria del tenant (`AT TIME ZONE`), no en la zona del servidor
// ni en UTC. Es el mismo bug que ya se corrigió en el reporte de
// atenciones: en Costa Rica (UTC-6), una receta emitida a las 19:00
// locales se guarda como el día siguiente en UTC, y la cronología la
// mostraría un día después de la visita que la generó.
//
// `momento` sale aparte de `fecha` para desempatar dentro del mismo día.
// Para los orígenes que solo tienen DATE (la cita, la aplicación de un
// cuidado preventivo) es la medianoche local de ese día: no hay hora
// registrada y no se inventa una.
// ---------------------------------------------------------------------
pacientesRouter.get("/:id/cronologia", async (req, res) => {
  const zona = req.auth!.zonaHoraria ?? "America/Costa_Rica";

  try {
    const result = await req.db!.query(
      `WITH eventos AS (
         -- La visita. Se apoya en citas.fecha (el día en que ocurrió),
         -- no en atenciones.creado_en (cuándo se tipeó la nota).
         SELECT 'atencion'::text                                   AS tipo,
                c.fecha                                            AS fecha,
                (c.fecha + c.hora_inicio) AT TIME ZONE $2          AS momento,
                'Atención'::text                                   AS titulo,
                per.nombre                                         AS medico_nombre,
                NULLIF(concat_ws(' · ',
                  NULLIF(a.nota_medica, ''),
                  CASE WHEN a.peso        IS NOT NULL THEN 'peso ' || a.peso || ' kg'        END,
                  CASE WHEN a.temperatura IS NOT NULL THEN a.temperatura || ' °C'            END
                ), '')                                             AS detalle,
                a.id                                               AS referencia_id,
                c.caso_id                                          AS caso_id
         FROM atenciones a
         JOIN citas c   ON c.id = a.cita_id
         JOIN personas per ON per.id = a.medico_id
         WHERE a.paciente_id = $1

         UNION ALL

         -- Apertura del caso.
         SELECT 'caso_apertura',
                (cs.creado_en AT TIME ZONE $2)::date,
                cs.creado_en,
                'Caso abierto · N.º ' || cs.numero_expediente,
                per.nombre,
                cs.motivo,
                cs.id,
                cs.id
         FROM casos cs
         JOIN personas per ON per.id = cs.medico_id
         WHERE cs.paciente_id = $1

         UNION ALL

         -- Cierre del caso. Solo los cerrados, y con el diagnóstico
         -- final y el desenlace, que es lo que hace útil la entrada.
         SELECT 'caso_cierre',
                (cs.cerrado_en AT TIME ZONE $2)::date,
                cs.cerrado_en,
                'Caso cerrado · N.º ' || cs.numero_expediente,
                per.nombre,
                NULLIF(concat_ws(' · ', cs.diagnostico_final, cs.desenlace), ''),
                cs.id,
                cs.id
         FROM casos cs
         LEFT JOIN personas per ON per.id = cs.cerrado_por
         WHERE cs.paciente_id = $1 AND cs.cerrado_en IS NOT NULL

         UNION ALL

         -- Vacunación y desparasitación salen de la misma tabla con el
         -- mismo criterio; lo que cambia es qué columnas tienen sentido
         -- en el detalle de cada tipo.
         -- EL TIPO REAL, Y TRES Y NO DOS.
         --
         -- Decía «lo que no es vacunación es desparasitación», que con
         -- dos tipos era verdad y con la limpieza dental (migración 313)
         -- dejó de serlo: una limpieza aparecía en la pestaña de
         -- desparasitaciones, con el título «Desparasitación».
         SELECT cp.tipo,
                cp.fecha_aplicacion,
                cp.fecha_aplicacion::timestamp AT TIME ZONE $2,
                CASE cp.tipo
                  WHEN 'vacunacion' THEN 'Vacunación'
                  WHEN 'limpieza_dental' THEN 'Limpieza dental'
                  ELSE 'Desparasitación'
                END,
                per.nombre,
                NULLIF(concat_ws(' · ',
                  cp.vacuna,
                  cp.subtipo_desparasitacion,
                  cp.producto_desparasitacion,
                  CASE WHEN cp.lote IS NOT NULL THEN 'lote ' || cp.lote END,
                  'próxima: ' || cp.fecha_proxima_recomendada,
                  -- LA MARCA «probable», que es un dato clínico y no un
                  -- adorno: dice que la aplicación existió pero que a qué
                  -- mascota fue lo dedujo una regla, no una persona.
                  CASE WHEN cp.confianza = 'probable' THEN 'probable' END
                ), ''),
                cp.id,
                NULL
         FROM cuidados_preventivos cp
         -- LEFT Y NO INNER, que es el defecto que este trabajo destapó.
         --
         -- Medido sobre una copia de producción: con el JOIN interno la
         -- línea de tiempo mostraba **24 de 4 020** cuidados preventivos.
         -- Todo lo que trajo la importación de Digital Vet tiene
         -- «registrado_por» vacío —no lo registró nadie de esta clínica,
         -- lo trajo una migración— y el JOIN los borraba a los 3 996 en
         -- silencio: la pestaña «Vacunas» de un paciente importado salía
         -- vacía y parecía que el paciente no tenía vacunas.
         --
         -- La rama de al lado, la del cierre de caso, ya usaba LEFT JOIN.
         LEFT JOIN personas per ON per.id = cp.registrado_por
         WHERE cp.paciente_id = $1

         UNION ALL

         -- Recetas EMITIDAS únicamente: un borrador no es un hecho
         -- clínico, es trabajo en curso. Mismo criterio que el historial
         -- farmacológico de más arriba.
         SELECT 'receta',
                (r.emitido_en AT TIME ZONE $2)::date,
                r.emitido_en,
                'Receta emitida',
                per.nombre,
                (SELECT string_agg(med.nombre, ', ' ORDER BY ri.orden)
                   FROM receta_items ri
                   JOIN medicamentos med ON med.id = ri.medicamento_id
                  WHERE ri.receta_id = r.id),
                r.id,
                r.caso_id
         FROM recetas r
         JOIN personas per ON per.id = r.medico_id
         WHERE r.paciente_id = $1 AND r.estado = 'emitida'
       )
       SELECT tipo, fecha, momento, titulo, medico_nombre, detalle, referencia_id, caso_id
       FROM eventos
       ORDER BY fecha DESC, momento DESC`,
      [req.params.id, zona]
    );

    res.json({ eventos: result.rows });
  } catch (err) {
    console.error("GET /pacientes/:id/cronologia", err);
    res.status(500).json({ error: "Error al obtener la cronología del paciente." });
  }
});

// ---------------------------------------------------------------------
// GET /api/pacientes/:id
//
// La ficha completa. Es el endpoint que no existía: el paciente solo se
// podía ver como fila de un wizard, como dato de un caso o como columna
// de una cita (ver el relevamiento §9.2).
//
// Todo en una respuesta y no en cinco llamadas: la pantalla muestra las
// cinco cosas juntas, y cinco requests en paralelo desde el navegador son
// cinco transacciones con `app.tenant_id` para armar una sola pantalla.
// ---------------------------------------------------------------------
pacientesRouter.get("/:id", async (req, res) => {
  try {
    const pacienteResult = await req.db!.query(
      `SELECT p.id, p.numero_expediente, p.nombre, p.especie, p.raza_id,
              raza_visible(p.raza_id, p.raza) AS raza,
              foto_url_paciente(p.id, p.foto_clave, p.foto_actualizada_en) AS foto_url,
              p.sexo, p.estado_reproductivo, p.fecha_nacimiento, p.fecha_nacimiento_estimada,
              p.edad_anios, p.microchip, p.color, p.alergias, p.alerta_manejo, p.notas,
              p.estado, p.fecha_fallecimiento, p.creado_en,
              p.pelaje, p.caracter, p.habitat, p.tipo_dieta, p.alimentacion_detalle,
              p.pedigri, p.pedigri_registro, p.partos, p.baja_motivo, p.baja_en,
              -- LA FOTO QUE SUBIÓ EL CLIENTE desde la app (fase 1,
              -- punto 5: «la foto nueva también se ve en la ficha de la
              -- clínica»). Sale la MARCA DE TIEMPO, no la clave del
              -- almacenamiento: la clave es interna y no tiene por qué
              -- viajar al navegador, y lo que la pantalla necesita es
              -- saber si hay foto y cuándo cambió —para no servir la
              -- anterior desde la caché—.
              -- LA URL LA ARMA foto_url_paciente(), la misma función que
              -- usan la lista, el buscador, la agenda y el expediente.
              -- Antes se componía acá abajo en TypeScript, y esa era la
              -- única copia que existía: por eso ninguna otra pantalla
              -- tenía la foto.
              foto_url_paciente(p.id, p.foto_clave, p.foto_actualizada_en) AS foto_url,
              p.foto_actualizada_en,
              -- De dónde salió esta ficha (prompt 21 §8), más el número
              -- de expediente que traía el otro sistema cuando chocó con
              -- uno de acá: la clínica va a seguir buscando por el viejo
              -- durante meses.
              p.origen_sistema, p.origen_id, p.importado_en, p.expediente_anterior,
              pacientes_datos_basicos_faltantes(p.especie, r.nombre, p.raza_id, p.sexo,
                p.estado_reproductivo, p.fecha_nacimiento, p.edad_anios)
                AS datos_basicos_faltantes,
              prop.id AS propietario_id, prop.nombre AS propietario_nombre,
              prop.telefono AS propietario_telefono, prop.email AS propietario_email,
              prop.direccion AS propietario_direccion,
              prop.numero_identificacion AS propietario_numero_identificacion,
              ti.etiqueta AS propietario_tipo_identificacion_etiqueta
       FROM pacientes p
       JOIN propietarios prop ON prop.id = p.propietario_id
       LEFT JOIN razas r ON r.id = p.raza_id
       LEFT JOIN tipos_identificacion ti ON ti.id = prop.tipo_identificacion_id
       WHERE p.id = $1`,
      [req.params.id]
    );
    if (pacienteResult.rows.length === 0) {
      return res.status(404).json({ error: "Paciente no encontrado." });
    }
    const fila = pacienteResult.rows[0];

    const [cuidados, atenciones, casos, recetas] = await Promise.all([
      req.db!.query(
        `SELECT cp.id, cp.tipo, cp.fecha_aplicacion, cp.fecha_proxima_recomendada,
                cp.vacuna, cp.lote, cp.subtipo_desparasitacion, cp.producto_desparasitacion,
                per.nombre AS registrado_por_nombre
         FROM cuidados_preventivos cp
         JOIN personas per ON per.id = cp.registrado_por
         WHERE cp.paciente_id = $1
         ORDER BY cp.fecha_aplicacion DESC`,
        [req.params.id]
      ),
      req.db!.query(
        `SELECT a.id, a.cita_id, c.caso_id, c.fecha, c.hora_inicio,
                a.nota_medica, a.peso, a.temperatura, per.nombre AS medico_nombre
         FROM atenciones a
       -- LEFT JOIN: UNA ATENCIÓN IMPORTADA NO TIENE CITA (21b).
       -- Una consulta de 2022 ocurrió, pero no fue una cita de esta
       -- agenda. Con el JOIN de antes, el historial entero
       -- desaparecía de esta consulta sin que nada fallara.
         LEFT JOIN citas c ON c.id = a.cita_id
         LEFT JOIN personas per ON per.id = a.medico_id
         WHERE a.paciente_id = $1
         ORDER BY c.fecha DESC, c.hora_inicio DESC`,
        [req.params.id]
      ),
      req.db!.query(
        `SELECT cs.id, cs.numero_expediente, cs.motivo, cs.estado, cs.severidad,
                cs.creado_en, cs.cerrado_en, cs.diagnostico_final, cs.desenlace,
                cs.tratamiento_activo,
                ag.nombre AS agente_nombre, per.nombre AS medico_nombre
         FROM casos cs
         JOIN agentes ag ON ag.id = cs.agente_id
         JOIN personas per ON per.id = cs.medico_id
         WHERE cs.paciente_id = $1
         ORDER BY cs.creado_en DESC`,
        [req.params.id]
      ),
      req.db!.query(
        `SELECT r.id, r.emitido_en, r.caso_id, (r.atencion_id IS NOT NULL) AS con_visita,
                per.nombre AS medico_nombre,
                (SELECT string_agg(med.nombre, ', ' ORDER BY ri.orden)
                   FROM receta_items ri
                   JOIN medicamentos med ON med.id = ri.medicamento_id
                  WHERE ri.receta_id = r.id) AS medicamentos
         FROM recetas r
         JOIN personas per ON per.id = r.medico_id
         WHERE r.paciente_id = $1 AND r.estado = 'emitida'
         ORDER BY r.emitido_en DESC`,
        [req.params.id]
      ),
    ]);

    res.json({
      paciente: {
        ...fila,
        // Único punto de cálculo de la edad. `edad_anios` crudo no sale
        // de acá: el cliente recibe la edad efectiva ya resuelta y la
        // bandera que dice si la fecha de la que sale es estimada.
        edad_anios: calcularEdadEfectiva(fila.fecha_nacimiento, fila.edad_anios),
        // LA FRASE LA ARMA EL BACKEND, no el navegador.
        //
        // La ficha hacia `${p.edad_anios} años` y mostraba «0.5 años»
        // para un cachorro de seis meses. Arreglarlo en el navegador
        // habria dejado la misma cuenta escrita en siete pantallas, el
        // PDF y los correos, cada una con su version. `edadLegibleDe` es
        // la unica, y viaja ya resuelta.
        edad_legible: edadLegibleDe(fila.fecha_nacimiento, fila.edad_anios),
        // `foto_url` VIENE DE LA CONSULTA, no se arma acá: ver el
        // comentario del SELECT.
      },
      cuidadosPreventivos: cuidados.rows,
      atenciones: atenciones.rows,
      casos: casos.rows,
      recetas: recetas.rows,
    });
  } catch (err) {
    console.error("GET /pacientes/:id", err);
    res.status(500).json({ error: "Error al obtener la ficha del paciente." });
  }
});

// ---------------------------------------------------------------------
// LA FOTO DE LA MASCOTA, DEL LADO DE LA CLÍNICA (fase 1 de la app del
// cliente, punto 5: «la foto nueva también se ve en la ficha de la
// clínica»).
//
// El objeto vive en el ámbito PRIVADO del almacenamiento, así que no hay
// URL directa: se sirve por acá, con la sesión del personal. Es la misma
// foto y el mismo objeto que ve el cliente desde su app —un solo
// archivo, no una copia—.
// ---------------------------------------------------------------------
// ---------------------------------------------------------------------
// SUBIR, CAMBIAR Y QUITAR LA FOTO DESDE LA CLINICA
// ---------------------------------------------------------------------
//
// Hasta hoy la foto solo podia entrar por la app del cliente. La clinica
// la veia —cuando el cliente la habia subido— y no podia hacer nada: ni
// ponerle una a un paciente que llega en brazos, ni corregir una que
// quedo mal. De 3 265 pacientes en produccion, **uno** tenia foto.
//
// Es LA MISMA foto que ve el cliente: mismo objeto, misma columna. Las
// reglas —formato, tope, borrado de la anterior— viven en
// `pacientes/fotoDePaciente.ts`, compartidas con la ruta de la app, para
// que no puedan divergir.
//
// El recorte cuadrado y la reduccion los hace el navegador, con la misma
// funcion que usa la app (`cliente/recorteDeFoto.ts`).

const subirFotoDePaciente = subidaEnMemoria({ limits: { fileSize: TOPE_FOTO_BYTES } });

pacientesRouter.put("/:id/foto", subirFotoDePaciente.single("foto"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No llego ninguna foto." });
    await guardarFotoDePaciente(req.db!, req.auth!.tenantId!, req.params.id, req.file);
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof FotoRechazada) return res.status(400).json({ error: err.message });
    // El error de tamano de multer llega como excepcion con codigo.
    if ((err as { code?: string }).code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({
        error: `La foto pesa mas de ${TOPE_FOTO_BYTES / (1024 * 1024)} MB. Pruebe con otra.`,
      });
    }
    console.error("PUT /pacientes/:id/foto", err);
    res.status(500).json({ error: "No se pudo guardar la foto." });
  }
});

pacientesRouter.delete("/:id/foto", async (req, res) => {
  try {
    const r = await quitarFotoDePaciente(req.db!, req.params.id);
    res.json(r);
  } catch (err) {
    if (err instanceof FotoRechazada) return res.status(400).json({ error: err.message });
    console.error("DELETE /pacientes/:id/foto", err);
    res.status(500).json({ error: "No se pudo quitar la foto." });
  }
});

pacientesRouter.get("/:id/foto", async (req, res) => {
  try {
    const r = await req.db!.query<{ foto_clave: string | null }>(
      `SELECT foto_clave FROM pacientes WHERE id = $1`,
      [req.params.id]
    );
    const clave = r.rows[0]?.foto_clave;
    if (!clave) return res.status(404).end();
    const datos = await almacenamientoPrivado.leer(clave);
    res.setHeader("Content-Type", contentTypePorClave(clave));
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.send(datos);
  } catch (err) {
    console.error("GET /pacientes/:id/foto", err);
    res.status(404).end();
  }
});

// ---------------------------------------------------------------------
// EL CARNÉ Y SU QR: ESTADO Y REVOCACIÓN
//
// El punto 6 pide que el enlace del QR «se pueda revocar desde la ficha
// de la clínica». Revocar es POR MASCOTA y no por carné: cuando el
// contenido cambia se emite uno nuevo y el anterior sigue vivo —un papel
// que ya circuló no se recoge—, así que una mascota puede tener varios
// enlaces válidos a la vez y un botón que corte uno de cuatro no corta
// nada. Ver el encabezado de appCliente/carne.ts.
// ---------------------------------------------------------------------
pacientesRouter.get("/:id/carne", async (req, res) => {
  try {
    res.json(await carnesVivos(req.db!, req.auth!.tenantId!, req.params.id));
  } catch (err) {
    console.error("GET /pacientes/:id/carne", err);
    res.status(500).json({ error: "No se pudo leer el estado del carné." });
  }
});

pacientesRouter.post("/:id/carne/revocar", async (req, res) => {
  try {
    const cortados = await revocarCarnesDeMascota(
      req.db!,
      req.auth!.tenantId!,
      req.params.id,
      req.auth!.userId
    );
    res.json({
      cortados,
      // El número va en la respuesta porque el aviso de la pantalla lo
      // necesita: «se cortaron 3 enlaces» dice lo que pasó; un «listo»
      // no dice nada.
      mensaje:
        cortados === 0
          ? "Esta mascota no tenía ningún enlace de carné activo."
          : `Se cortaron ${cortados} ${cortados === 1 ? "enlace" : "enlaces"}. ` +
            `Quien los escanee ya no ve el carné. El cliente puede generar uno nuevo desde su app.`,
    });
  } catch (err) {
    console.error("POST /pacientes/:id/carne/revocar", err);
    res.status(500).json({ error: "No se pudo revocar el enlace del carné." });
  }
});
