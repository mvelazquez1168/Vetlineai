import fs from "fs";
import path from "path";
import { PoolClient } from "pg";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  FilaLeida,
  leerPlanilla,
  normalizarFecha,
  normalizarIdentificacion,
  normalizarNombre,
  vacioSiNoAporta,
} from "../migracion/lectores";

// ---------------------------------------------------------------------
// LA CARGA COMPLETA DE MEDICAVET DESDE DIGITAL VET — 13 de diciembre
// ---------------------------------------------------------------------
//
//   node dist/operacion/cargarMedicavetCompleto.js \
//     --tenant <uuid> --carpeta <ruta> [--aplicar]
//
// Sin `--aplicar` es el ensayo en vacío: cuenta, cuadra y no escribe
// nada. Así se corre primero, siempre.
//
// ---------------------------------------------------------------------
// POR QUÉ UN CARGADOR NUEVO Y NO LA ETAPA 1
// ---------------------------------------------------------------------
//
// `migracion/etapa1.ts` es la carga INICIAL: asume base vacía, crea y no
// vuelve. Esto es otra cosa —**completar** una base que ya tiene 2 939
// clientes y 1 308 mascotas con seis meses de trabajo de la clínica
// encima— y las reglas son distintas:
//
//   · lo que ya está NO se pisa: se completa solo lo que está vacío;
//   · lo que alguien editó en Vetline gana siempre, aunque Digital Vet
//     diga otra cosa;
//   · se puede correr dos veces sin duplicar nada.
//
// Meter eso adentro de la etapa 1 habría convertido la carga inicial en
// dos funciones con un `if` enorme, y la carga inicial es lo que se
// corre cuando entra una clínica nueva: no se toca.
//
// ---------------------------------------------------------------------
// LA UNIÓN MASCOTA → DUEÑO, Y POR QUÉ ES EL PUNTO FRÁGIL
// ---------------------------------------------------------------------
//
// **El reporte de mascotas trae el nombre del dueño, no su Id**, y
// ningún reporte de Digital Vet lo da. Así que la unión es por nombre
// completo normalizado —sin tildes, sin dobles espacios, en
// minúsculas—, y DENTRO DE LA MISMA COMPAÑÍA.
//
// CERO O VARIOS CANDIDATOS VAN A LA LISTA DE FIORELA. No se adivina: dos
// clientes que se llaman igual son dos personas distintas, y colgarle la
// mascota a la equivocada es un expediente clínico en la ficha de otro.
// ---------------------------------------------------------------------

type Compania = "velalfa" | "historico";

interface Conteos {
  leidos: number;
  creados: number;
  completados: number;
  sinCambios: number;
  aRevisar: number;
}

const cero = (): Conteos => ({
  leidos: 0,
  creados: 0,
  completados: 0,
  sinCambios: 0,
  aRevisar: 0,
});

/** Lo que no se pudo resolver solo. Va a la lista de Fiorela. */
interface ParaRevisar {
  que: string;
  clave: string;
  detalle: string;
}

function col(fila: FilaLeida, ...nombres: string[]): string {
  for (const n of nombres) {
    const v = fila[n] ?? fila[n.toLowerCase()] ?? fila[n.toUpperCase()];
    if (v !== undefined && v !== null && String(v).trim() !== "") return String(v).trim();
  }
  return "";
}

function argumento(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "";
}

/**
 * «NA», «N/A», «-» y los demás disfraces del dato vacío.
 *
 * Digital Vet los escribe en los campos de texto libre y, si entran como
 * dato, la ficha de Vetline dice «Carácter: NA», que es peor que no
 * decir nada.
 */
function dato(crudo: string): string | null {
  const v = vacioSiNoAporta(crudo);
  if (v === null) return null;
  const limpio = v.trim();
  if (/^(na|n\/a|n\.a\.?|ninguno|ninguna|no|nd|n\/d|-{1,3}|0)$/i.test(limpio)) return null;
  return limpio;
}

/** `true`/`false` desde el «SI»/«NO» de Digital Vet; `null` si no dice. */
function siNo(crudo: string): boolean | null {
  const v = dato(crudo);
  if (v === null) return null;
  if (/^(si|s[ií]|true|1|x)$/i.test(v)) return true;
  if (/^(no|false)$/i.test(v)) return false;
  return null;
}

/**
 * El estado de la mascota, de Digital Vet a los cinco de Vetline.
 *
 * Digital Vet tiene activo, fallecido, vendido, extraviado y exportado.
 * Vetline tiene activo, fallecido, extraviado, transferido y baja_otro.
 *
 * «Vendido» y «exportado» caen en `transferido`: la mascota sigue viva y
 * cambió de manos. Meterlos en `baja_otro` perdería esa distinción, que
 * es la que decide si alguna vez vuelve.
 */
function estadoDeDigitalVet(crudo: string): string | null {
  const v = (dato(crudo) ?? "").toUpperCase();
  if (v === "") return null;
  if (v.includes("FALLEC") || v.includes("MUERT") || v.includes("EUTANAS")) return "fallecido";
  if (v.includes("EXTRAV") || v.includes("PERDID")) return "extraviado";
  if (v.includes("VENDID") || v.includes("EXPORT") || v.includes("DONAD")) return "transferido";
  if (v.includes("ACTIV")) return "activo";
  return null;
}

/** `macho`/`hembra`, o `null` cuando no se entiende. Nunca se adivina. */
function sexoDeDigitalVet(crudo: string): string | null {
  const v = (dato(crudo) ?? "").toUpperCase();
  if (v.startsWith("M")) return "macho";
  if (v.startsWith("H") || v.startsWith("F")) return "hembra";
  return null;
}

/** El teléfono que de verdad sirve: celular primero, después casa, después trabajo. */
function telefonoUtil(fila: FilaLeida): string | null {
  for (const c of ["telcel", "teldom", "teltrab"]) {
    const v = dato(col(fila, c));
    if (v) return v.slice(0, 40);
  }
  return null;
}

function correoUtil(fila: FilaLeida): string | null {
  for (const c of ["Email", "email2"]) {
    const v = dato(col(fila, c));
    // Un correo sin arroba no es un correo: entra como basura y después
    // rebota. Mejor vacío que inválido.
    if (v && v.includes("@")) return v.toLowerCase().slice(0, 200);
  }
  return null;
}

/** La dirección armada con lo que haya, sin dejar comas sueltas. */
function direccionUtil(fila: FilaLeida): string | null {
  const partes = ["Dirección", "Distrito", "Cantón", "Provincia"]
    .map((c) => dato(col(fila, c)))
    .filter((x): x is string => x !== null);
  return partes.length > 0 ? partes.join(", ").slice(0, 500) : null;
}

// =====================================================================
// LAS NOTAS DE LA FICHA
// =====================================================================
//
// Lo que Digital Vet tiene y Vetline no, con la etiqueta pedida. Va a
// `pacientes.notas`, que es texto libre y la ficha muestra COMO NOTA.
//
// ESTO ESTABA EN `alerta_manejo` Y ERA UN DEFECTO MÍO (corregido el 14 de
// diciembre, migración 298). El razonamiento original decía: «va al campo
// de texto libre que la ficha ya muestra, y no a un campo nuevo por cada
// cosa: crear seis columnas que nada lee es exactamente lo que no hay que
// hacer». La primera mitad era correcta --no hacen falta seis columnas-- y
// la segunda estaba mal: hacía falta UNA. Reusar un campo porque «ya se
// muestra» ignora CÓMO se muestra, y `alerta_manejo` se muestra en rojo
// con la palabra «Alerta»: 1 257 mascotas migradas quedaron con una alerta
// de manejo que decía «Tamaño: MEDIANO». Y una alerta que está en todas
// las fichas no la lee nadie, que es lo contrario de para qué sirve.
//
// EL TAMAÑO VA ACÁ POR DECISIÓN DE MIGUEL (13 de diciembre): «por ahora
// a notas, y anotá en la cola un campo de tamaño para cuando Grooming
// cobre por talla».

const A_NOTAS: Array<{ columna: string; etiqueta: string }> = [
  { columna: "Altura", etiqueta: "Tamaño" },
  { columna: "caracteristicas especiales", etiqueta: "Características especiales" },
];

function notasDeDigitalVet(fila: FilaLeida): string | null {
  const lineas = A_NOTAS.map(({ columna, etiqueta }) => {
    const v = dato(col(fila, columna));
    return v ? `${etiqueta}: ${v}` : null;
  }).filter((x): x is string => x !== null);
  if (lineas.length === 0) return null;
  return `[Digital Vet] ${lineas.join(" · ")}`;
}

// =====================================================================
// CLIENTES
// =====================================================================

interface ClienteCargado {
  id: string;
  nombreNormalizado: string;
}

/**
 * Del código de Hacienda al id del catálogo, una sola vez.
 *
 * `propietarios_identificacion_ambos_o_ninguno` exige que el tipo y el
 * número estén los dos o ninguno, y la columna no guarda el código «01»
 * sino el id de la fila de `tipos_identificacion`. Lo descubrí al
 * aplicar: el ensayo en vacío no lo veía porque no escribe.
 */
async function tiposDeIdentificacion(db: PoolClient): Promise<Map<string, string>> {
  const r = await db.query<{ codigo: string; id: string }>(
    `SELECT codigo, id FROM tipos_identificacion WHERE pais_codigo = 'CR'`
  );
  return new Map(r.rows.map((f) => [f.codigo, f.id]));
}

async function cargarClientes(
  db: PoolClient,
  tenantId: string,
  carpeta: string,
  compania: Compania,
  aplicar: boolean,
  conteos: Conteos,
  aRevisar: ParaRevisar[],
  tipos: Map<string, string>
): Promise<Map<string, ClienteCargado[]>> {
  const archivo = path.join(carpeta, `clientes-${compania}-2026-12-13.xls`);
  if (!fs.existsSync(archivo)) {
    throw new Error(`Falta ${archivo}`);
  }
  const filas = leerPlanilla(archivo, "Sheet1", `clientes de ${compania}`);
  const porNombre = new Map<string, ClienteCargado[]>();

  for (const fila of filas) {
    conteos.leidos += 1;
    const origenId = dato(col(fila, "Id"));
    const nombre = dato(col(fila, "nombrecompleto")) ?? dato(col(fila, "Nombre"));
    if (!origenId || !nombre) {
      conteos.aRevisar += 1;
      aRevisar.push({
        que: "cliente",
        clave: origenId ?? "(sin Id)",
        detalle: "sin Id o sin nombre en el archivo de origen",
      });
      continue;
    }

    const ident = normalizarIdentificacion(col(fila, "Identificación"));
    // EL TIPO Y EL NÚMERO VIAJAN JUNTOS O NO VIAJAN.
    const tipoId = ident.tipo ? (tipos.get(ident.tipo) ?? null) : null;
    // Y LA IDENTIFICACIÓN ES ÚNICA POR CLÍNICA: si ya la tiene otro
    // cliente, este entra SIN ella y va a la lista de Fiorela con el
    // número en el detalle. Las alternativas eran abortar la carga por
    // un duplicado o descartar al cliente con su historial.
    let numeroFinal: string | null = tipoId ? ident.numero : null;
    if (tipoId && numeroFinal) {
      const tomada = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM propietarios
          WHERE tenant_id = $1 AND tipo_identificacion_id = $2 AND numero_identificacion = $3
            AND NOT (origen_sistema = 'digital_vet' AND origen_id = $4)`,
        [tenantId, tipoId, numeroFinal, origenId]
      );
      if (Number(tomada.rows[0].n) > 0) {
        aRevisar.push({
          que: "cliente",
          clave: origenId,
          detalle: `«${nombre}»: la identificación ${numeroFinal} ya es de otro cliente; entra sin ella`,
        });
        numeroFinal = null;
      }
    }
    const ingreso = normalizarFecha(col(fila, "Fecha Ingreso"));
    const telefono = telefonoUtil(fila);
    const email = correoUtil(fila);
    const direccion = direccionUtil(fila);

    // EL EMPAREJAMIENTO: primero por Id de Digital Vet, después por
    // cédula. El Id es exacto; la cédula es el recurso cuando el Id
    // cambió de compañía.
    const existente = await db.query<{ id: string; nombre: string }>(
      `SELECT id, nombre FROM propietarios
        WHERE tenant_id = $1
          AND (
            (origen_sistema = 'digital_vet' AND origen_id = $2)
            OR ($3::text <> '' AND numero_identificacion = $3)
          )
        ORDER BY (origen_id = $2) DESC
        LIMIT 1`,
      [tenantId, origenId, ident.numero ?? ""]
    );

    let clienteId: string;
    if (existente.rows[0]) {
      clienteId = existente.rows[0].id;
      if (aplicar) {
        // SOLO LO QUE ESTÁ VACÍO. `COALESCE(columna, nuevo)` deja lo que
        // ya había —editado o no— y llena el hueco. Es la regla de «no
        // se pisa nada editado en Vetline», aplicada sin tener que saber
        // quién lo escribió.
        //
        // Y LA FECHA DE ALTA SÍ SE CORRIGE, que es la excepción pedida:
        // si hoy dice la fecha de la migración, el programa de bienvenida
        // trataría como nuevo a alguien que viene desde 2019. Por eso va
        // `LEAST`, no `COALESCE`: gana la más vieja de las dos.
        const r = await db.query(
          `UPDATE propietarios
              SET telefono = COALESCE(telefono, $2),
                  email = COALESCE(email, $3),
                  direccion = COALESCE(direccion, $4),
                  numero_identificacion = COALESCE(numero_identificacion, $5),
                  tipo_identificacion_id = COALESCE(tipo_identificacion_id, $8::uuid),
                  origen_sistema = COALESCE(origen_sistema, 'digital_vet'),
                  origen_id = COALESCE(origen_id, $6),
                  creado_en = LEAST(creado_en, COALESCE($7::timestamptz, creado_en))
            WHERE id = $1
              AND (telefono IS NULL OR email IS NULL OR direccion IS NULL
                   OR (numero_identificacion IS NULL AND $5::varchar IS NOT NULL)
                   OR origen_id IS NULL
                   OR ($7::timestamptz IS NOT NULL AND creado_en > $7::timestamptz))`,
          [
            clienteId,
            telefono,
            email,
            direccion,
            numeroFinal,
            origenId,
            ingreso ? `${ingreso}T12:00:00Z` : null,
            numeroFinal ? tipoId : null,
          ]
        );
        if ((r.rowCount ?? 0) > 0) conteos.completados += 1;
        else conteos.sinCambios += 1;
      } else {
        conteos.sinCambios += 1;
      }
    } else {
      conteos.creados += 1;
      if (aplicar) {
        const creado = await db.query<{ id: string }>(
          `INSERT INTO propietarios
             (tenant_id, nombre, telefono, email, direccion, numero_identificacion,
              tipo_identificacion_id, origen_sistema, origen_id, importado_en, creado_en)
           VALUES ($1,$2,$3,$4,$5,$6,$7::uuid,'digital_vet',$8, now(),
                   COALESCE($9::timestamptz, now()))
           RETURNING id`,
          [
            tenantId,
            nombre.slice(0, 200),
            telefono,
            email,
            direccion,
            numeroFinal,
            numeroFinal ? tipoId : null,
            origenId,
            ingreso ? `${ingreso}T12:00:00Z` : null,
          ]
        );
        clienteId = creado.rows[0].id;
      } else {
        clienteId = "(ensayo)";
      }
    }

    const clave = normalizarNombre(nombre);
    const lista = porNombre.get(clave);
    if (lista) lista.push({ id: clienteId, nombreNormalizado: clave });
    else porNombre.set(clave, [{ id: clienteId, nombreNormalizado: clave }]);
  }

  return porNombre;
}

// =====================================================================
// MASCOTAS
// =====================================================================

/** Las columnas de la ficha que SÍ tienen campo en Vetline. */
interface CamposDeLaFicha {
  especie: string | null;
  raza: string | null;
  sexo: string | null;
  fecha_nacimiento: string | null;
  color: string | null;
  microchip: string | null;
  estado_reproductivo: string | null;
  pelaje: string | null;
  caracter: string | null;
  habitat: string | null;
  tipo_dieta: string | null;
  alimentacion_detalle: string | null;
  pedigri: boolean | null;
  partos: number | null;
  estado: string | null;
  baja_motivo: string | null;
  alergias: string | null;
  notas: string | null;
}

/**
 * EL LARGO REAL DE CADA COLUMNA, medido en la base.
 *
 * Son estrechas a propósito —`habitat` son 20 caracteres, `caracter`
 * 40— y Digital Vet escribe frases enteras en esos campos. El primer
 * intento de aplicar murió con «value too long for type character
 * varying(200)».
 */
const LARGO: Record<string, number> = {
  raza: 100,
  color: 100,
  microchip: 50,
  pelaje: 60,
  caracter: 40,
  habitat: 20,
  tipo_dieta: 40,
  alimentacion_detalle: 120,
  baja_motivo: 200,
  // `notas` es TEXT: el límite es para que la nota siga siendo legible,
  // no para que entre en la columna.
  notas: 2000,
};

/**
 * `camposDe` + `acomodarALaFicha`, para que el verificador pruebe LA
 * DECISIÓN sin levantar una carga de 1 500 mascotas.
 *
 * Se exporta solo para eso y el nombre lo dice. La alternativa era
 * exportar `camposDe` a secas, y entonces la prueba no cubriría
 * `acomodarALaFicha` --que es justo donde los sobrantes van a parar--.
 */
export function camposDeLaFichaParaPrueba(fila: FilaLeida): CamposDeLaFicha {
  return acomodarALaFicha(camposDe(fila));
}

function camposDe(fila: FilaLeida): CamposDeLaFicha {
  const castrado = siNo(col(fila, "Castrado"));
  const sexo = sexoDeDigitalVet(col(fila, "Sexo"));
  const partosCrudo = dato(col(fila, "no partos"));
  // LOS PARTOS SOLO VALEN PARA UNA HEMBRA, y lo impone la base
  // (`pacientes_partos_solo_hembra`). Digital Vet trae un número de
  // partos en filas cuyo sexo es macho o está vacío; esas filas no se
  // pueden cargar con ese dato, y el número se pierde A PROPÓSITO en vez
  // de inventarle un sexo a la mascota.
  //
  // Son 4 filas en los dos archivos. Van al informe, no a un silencio.
  const partos =
    sexo === "hembra" && partosCrudo !== null && /^\d+$/.test(partosCrudo)
      ? Number(partosCrudo)
      : null;
  return {
    especie: (dato(col(fila, "Especie")) ?? "").toLowerCase() || null,
    raza: dato(col(fila, "Raza")),
    sexo,
    fecha_nacimiento: normalizarFecha(col(fila, "Fecha Nacimiento")),
    color: dato(col(fila, "Manto")),
    microchip: dato(col(fila, "Microchip")),
    // «desconocido» NO se escribe: es el valor por omisión de la columna,
    // y ponerlo haría creer que alguien lo revisó.
    estado_reproductivo: castrado === null ? null : castrado ? "castrado" : "entero",
    pelaje: dato(col(fila, "Pelaje")),
    caracter: dato(col(fila, "caracter")),
    habitat: dato(col(fila, "habitad")),
    tipo_dieta: dato(col(fila, "alimentacion mascota")),
    alimentacion_detalle: dato(col(fila, "detalle alimentacion")),
    pedigri: siNo(col(fila, "pedigri")),
    partos,
    estado: estadoDeDigitalVet(col(fila, "estado mascota")),
    baja_motivo: dato(col(fila, "motivo baja")),
    // LAS PATOLOGÍAS Y LOS TRATAMIENTOS PERMANENTES van a `alergias`,
    // que es el campo de «lo que hay que saber antes de tocar a este
    // animal». No es el nombre perfecto, y queda anotado: lo correcto
    // sería la lista de problemas del expediente, que es trabajo aparte.
    alergias:
      [dato(col(fila, "patologia permanente")), dato(col(fila, "tratamientospermanentes"))]
        .filter((x): x is string => x !== null)
        .join(" · ") || null,
    notas: notasDeDigitalVet(fila),
  };
}

/**
 * Lo que no entra en su columna va ENTERO a las notas, y la columna
 * queda vacía.
 *
 * POR QUÉ NO SE RECORTA: «Carácter: muy nervioso con otros perros pero
 * t» es una frase mutilada que parece un dato. Completa en las notas y
 * vacía en el campo es honesto; cortada por la mitad, no.
 *
 * La única que sí se recorta es `notas`, porque es el destino de los
 * sobrantes y tiene que caber en sí misma. Cuando se pasa, se dice en el
 * propio texto.
 */
function acomodarALaFicha(c: CamposDeLaFicha): CamposDeLaFicha {
  const sobrantes: string[] = [];
  const ajustado = { ...c } as Record<string, unknown>;
  for (const [campo, limite] of Object.entries(LARGO)) {
    if (campo === "notas") continue;
    const v = ajustado[campo];
    if (typeof v === "string" && v.length > limite) {
      sobrantes.push(`${campo}: ${v}`);
      ajustado[campo] = null;
    }
  }
  const base = (ajustado.notas as string | null) ?? "";
  if (sobrantes.length > 0) {
    const juntas = (base ? `${base} · ` : "[Digital Vet] ") + sobrantes.join(" · ");
    ajustado.notas = juntas;
  }
  const notas = ajustado.notas as string | null;
  if (notas !== null && notas.length > LARGO.notas) {
    // Se recorta dejando dicho que se recortó: una nota cortada en seco
    // hace pensar que el dato termina ahí.
    ajustado.notas = `${notas.slice(0, LARGO.notas - 3)}...`;
  }
  return ajustado as unknown as CamposDeLaFicha;
}

async function cargarMascotas(
  db: PoolClient,
  tenantId: string,
  carpeta: string,
  compania: Compania,
  clientesPorNombre: Map<string, ClienteCargado[]>,
  aplicar: boolean,
  conteos: Conteos,
  aRevisar: ParaRevisar[],
  conDato: Record<string, number>
): Promise<void> {
  const archivo = path.join(carpeta, `mascotas-${compania}-2026-12-13.xls`);
  if (!fs.existsSync(archivo)) {
    throw new Error(`Falta ${archivo}`);
  }
  const filas = leerPlanilla(archivo, "Sheet1", `mascotas de ${compania}`);

  for (const fila of filas) {
    conteos.leidos += 1;
    const expediente = dato(col(fila, "expediente"));
    const nombre = dato(col(fila, "nombre mascota"));
    if (!expediente || !nombre) {
      conteos.aRevisar += 1;
      aRevisar.push({
        que: "mascota",
        clave: expediente ?? "(sin expediente)",
        detalle: "sin expediente o sin nombre en el archivo de origen",
      });
      continue;
    }

    const campos = acomodarALaFicha(camposDe(fila));
    for (const [k, v] of Object.entries(campos)) {
      if (v !== null) conDato[k] = (conDato[k] ?? 0) + 1;
    }

    // LA UNIÓN CON EL DUEÑO. Por nombre normalizado, dentro de la
    // compañía. Cero o varios candidatos → Fiorela.
    const nombreDueno = normalizarNombre(col(fila, "nombre dueño", "nombre dueno"));
    const candidatos = clientesPorNombre.get(nombreDueno) ?? [];

    const existente = await db.query<{ id: string; propietario_id: string }>(
      `SELECT id, propietario_id FROM pacientes
        WHERE tenant_id = $1 AND origen_sistema = 'digital_vet' AND origen_id = $2`,
      [tenantId, expediente]
    );

    if (existente.rows[0]) {
      // YA ESTÁ: solo se completan los huecos. Nunca se pisa.
      if (aplicar) {
        const r = await db.query(
          `UPDATE pacientes
              SET raza = COALESCE(raza, $2),
                  sexo = COALESCE(sexo, $3),
                  fecha_nacimiento = COALESCE(fecha_nacimiento, $4::date),
                  color = COALESCE(color, $5),
                  microchip = COALESCE(microchip, $6),
                  estado_reproductivo = CASE
                    WHEN estado_reproductivo IS NULL OR estado_reproductivo = 'desconocido'
                    THEN COALESCE($7, estado_reproductivo) ELSE estado_reproductivo END,
                  pelaje = COALESCE(pelaje, $8),
                  caracter = COALESCE(caracter, $9),
                  habitat = COALESCE(habitat, $10),
                  tipo_dieta = COALESCE(tipo_dieta, $11),
                  alimentacion_detalle = COALESCE(alimentacion_detalle, $12),
                  pedigri = CASE WHEN pedigri IS NOT TRUE THEN COALESCE($13, pedigri)
                                 ELSE pedigri END,
                  partos = COALESCE(partos, $14),
                  alergias = COALESCE(alergias, $15),
                  -- A notas, NUNCA a alerta_manejo: ver el comentario de
                  -- notasDeDigitalVet() y la migracion 298.
                  notas = COALESCE(notas, $16),
                  baja_motivo = COALESCE(baja_motivo, $17),
                  -- EL ESTADO SÍ MANDA CUANDO DICE QUE LA MASCOTA NO ESTÁ.
                  -- Es la única excepción a «no se pisa», y es deliberada:
                  -- que Digital Vet diga «fallecido» y Vetline «activo» es
                  -- la diferencia entre no mandar un recordatorio y
                  -- mandárselo al dueño de una mascota muerta.
                  estado = CASE
                    WHEN $18::varchar IS NOT NULL AND $18 <> 'activo' THEN $18
                    ELSE estado END
            WHERE id = $1`,
          [
            existente.rows[0].id,
            campos.raza,
            campos.sexo,
            campos.fecha_nacimiento,
            campos.color,
            campos.microchip,
            campos.estado_reproductivo,
            campos.pelaje,
            campos.caracter,
            campos.habitat,
            campos.tipo_dieta,
            campos.alimentacion_detalle,
            campos.pedigri,
            campos.partos,
            campos.alergias,
            campos.notas,
            campos.baja_motivo,
            campos.estado,
          ]
        );
        if ((r.rowCount ?? 0) > 0) conteos.completados += 1;
        else conteos.sinCambios += 1;
      } else {
        conteos.completados += 1;
      }
      continue;
    }

    // NO ESTÁ: hay que crearla, y para eso hace falta un dueño.
    if (candidatos.length !== 1) {
      conteos.aRevisar += 1;
      aRevisar.push({
        que: "mascota",
        clave: expediente,
        detalle:
          candidatos.length === 0
            ? `«${nombre}»: no hay ningún cliente que se llame «${col(fila, "nombre dueño", "nombre dueno")}» en ${compania}`
            : `«${nombre}»: hay ${candidatos.length} clientes con el nombre «${col(fila, "nombre dueño", "nombre dueno")}» en ${compania}`,
      });
      continue;
    }

    conteos.creados += 1;
    if (!aplicar) continue;

    // LA COMPARACIÓN VA EN NÚMERO, NO EN TEXTO.
    //
    // Digital Vet escribe expedientes con ceros a la izquierda
    // —«000633»— y el INSERT los guarda como 633. Comparando el texto,
    // «000633» no coincide con «633», el guion creía que el número
    // estaba libre y chocaba contra
    // `pacientes_numero_expediente_unico`. Lo encontró el primer intento
    // de aplicar.
    const comoNumero = /^\d+$/.test(expediente) ? Number(expediente) : null;
    const libre = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM pacientes
        WHERE tenant_id = $1 AND numero_expediente = $2::int`,
      [tenantId, comoNumero]
    );
    const siguiente = await db.query<{ n: number }>(
      `SELECT COALESCE(max(numero_expediente), 0) + 1 AS n FROM pacientes WHERE tenant_id = $1`,
      [tenantId]
    );
    const puedeUsarlo = comoNumero !== null && Number(libre.rows[0].n) === 0;

    await db.query(
      `INSERT INTO pacientes
         (tenant_id, propietario_id, nombre, especie, raza, sexo, fecha_nacimiento, color,
          microchip, estado_reproductivo, pelaje, caracter, habitat, tipo_dieta,
          alimentacion_detalle, pedigri, partos, alergias, notas,
          estado, baja_motivo, numero_expediente, expediente_anterior,
          origen_sistema, origen_id, importado_en)
       VALUES ($1,$2,$3,COALESCE($4,'otro'),$5,$6,$7::date,$8,$9,
               COALESCE($10,'desconocido'),$11,$12,$13,$14,$15,
               COALESCE($16,false),$17,$18,$19,
               COALESCE($20,'activo'),$21,$22,$23,'digital_vet',$24, now())`,
      [
        tenantId,
        candidatos[0].id,
        nombre.slice(0, 120),
        campos.especie,
        campos.raza,
        campos.sexo,
        campos.fecha_nacimiento,
        campos.color,
        campos.microchip,
        campos.estado_reproductivo,
        campos.pelaje,
        campos.caracter,
        campos.habitat,
        campos.tipo_dieta,
        campos.alimentacion_detalle,
        campos.pedigri,
        campos.partos,
        campos.alergias,
        campos.notas,
        campos.estado,
        campos.baja_motivo,
        puedeUsarlo ? comoNumero : siguiente.rows[0].n,
        puedeUsarlo ? null : expediente,
        expediente,
      ]
    );
  }
}

// =====================================================================

async function main(): Promise<void> {
  const tenantId = argumento("tenant");
  const carpeta = argumento("carpeta") ?? "datos-locales/digitalvet";
  const aplicar = process.argv.includes("--aplicar");
  if (!tenantId) {
    console.error("Falta --tenant <uuid>.");
    process.exit(2);
  }

  const t = await pool.query<{ nombre: string }>(`SELECT nombre FROM tenants WHERE id = $1`, [
    tenantId,
  ]);
  if (t.rowCount === 0) {
    console.error(`No existe la clínica ${tenantId}.`);
    process.exit(2);
  }

  console.log(`Clínica: ${t.rows[0].nombre}`);
  console.log(aplicar ? "Modo: APLICAR (escribe)" : "Modo: ENSAYO EN VACÍO (no escribe nada)");
  console.log("");

  const clientes: Record<Compania, Conteos> = { velalfa: cero(), historico: cero() };
  const mascotas: Record<Compania, Conteos> = { velalfa: cero(), historico: cero() };
  const aRevisar: ParaRevisar[] = [];
  const conDato: Record<string, number> = {};

  await conAlcanceTenant(tenantId, async (db) => {
    const tipos = await tiposDeIdentificacion(db);
    for (const compania of ["velalfa", "historico"] as const) {
      const porNombre = await cargarClientes(
        db,
        tenantId,
        carpeta,
        compania,
        aplicar,
        clientes[compania],
        aRevisar,
        tipos
      );
      await cargarMascotas(
        db,
        tenantId,
        carpeta,
        compania,
        porNombre,
        aplicar,
        mascotas[compania],
        aRevisar,
        conDato
      );
    }
  });

  const linea = (que: string, c: Conteos): void => {
    console.log(
      `  ${que.padEnd(22)} leídos ${String(c.leidos).padStart(5)}` +
        `  creados ${String(c.creados).padStart(5)}` +
        `  completados ${String(c.completados).padStart(5)}` +
        `  sin cambios ${String(c.sinCambios).padStart(5)}` +
        `  a revisar ${String(c.aRevisar).padStart(4)}`
    );
  };
  console.log("CLIENTES");
  linea("VEL ALFA", clientes.velalfa);
  linea("HISTORICO", clientes.historico);
  console.log("MASCOTAS");
  linea("VEL ALFA", mascotas.velalfa);
  linea("HISTORICO", mascotas.historico);

  console.log("");
  console.log("CUÁNTAS MASCOTAS TRAEN DATO EN CADA CAMPO, en el archivo de origen:");
  for (const [k, v] of Object.entries(conDato).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(v).padStart(5)}  ${k}`);
  }

  if (aRevisar.length > 0) {
    console.log("");
    console.log(`PARA QUE FIORELA LO MIRE — ${aRevisar.length} caso(s):`);
    for (const r of aRevisar.slice(0, 40)) {
      console.log(`  ${r.que} ${r.clave}: ${r.detalle}`);
    }
    if (aRevisar.length > 40) console.log(`  … y ${aRevisar.length - 40} más`);
  }

  if (!aplicar) {
    console.log("");
    console.log("Ensayo en vacío: no se escribió nada. Para aplicarlo, --aplicar");
  }
  await pool.end();
}

// SOLO CORRE SI ES EL PROGRAMA, no si alguien lo importa.
//
// Sin esto, `import { camposDeLaFichaParaPrueba }` arrancaba la carga
// entera: el verificador moria con «Falta --tenant <uuid>» antes de su
// primera asercion. Un modulo que hace cosas al importarse no se puede
// probar por partes.
if (require.main === module) {
  void main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
