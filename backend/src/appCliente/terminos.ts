import { Pool, PoolClient } from "pg";

// ---------------------------------------------------------------------
// LOS TÉRMINOS Y LA PRIVACIDAD DE LA APP — fase 1, punto 3.
//
// Los redacta LA CLÍNICA, no nosotros: es ella la responsable de los
// datos de sus clientes y de sus mascotas, y es su nombre el que aparece
// en la pantalla. Lo que ponemos es un texto base editable y la
// maquinaria de versiones.
//
// ---------------------------------------------------------------------
// POR QUÉ LA VERSIÓN ES UN ENTERO Y LA LLEVA LA BASE
// ---------------------------------------------------------------------
//
// Porque la versión no es un adorno: es lo que decide si un cliente
// tiene que volver a aceptar. Si la escribiera quien publica, un olvido
// —publicar un texto nuevo con el número viejo— dejaría a todos los
// clientes aceptando una versión que ya no es la que leen.
//
// ---------------------------------------------------------------------
// PUBLICAR ES UN ACTO
// ---------------------------------------------------------------------
//
// Una versión en borrador no obliga a nadie. Guardar y publicar son dos
// cosas distintas porque redactar un texto legal lleva varias vueltas, y
// cada vuelta no puede hacer que 400 clientes vean una pantalla de
// aceptación.
// ---------------------------------------------------------------------

type EjecutorSql = Pool | PoolClient;

export interface TerminosVigentes {
  id: string;
  version: number;
  resumen: string[];
  terminos: string;
  privacidad: string;
  vigenteDesde: string;
}

/** El texto base, para que ninguna clínica arranque de una hoja en blanco. */
export function textoBase(nombreClinica: string, telefono: string | null): {
  resumen: string;
  terminos: string;
  privacidad: string;
} {
  // EL TELÉFONO SALE DE LA CONFIGURACIÓN DE LA CLÍNICA, y si no lo tiene
  // cargado el aviso no inventa un número: dice que llame a la clínica.
  // Un teléfono de relleno en la línea de emergencias es la peor clase
  // de dato inventado.
  const comoLlamar = telefono
    ? `Si es urgente, llame al ${telefono}.`
    : `Si es urgente, llame a la clínica.`;

  const resumen = [
    `${nombreClinica} es responsable de los datos de usted y de sus mascotas. Solo se usan para atenderlas.`,
    `Le enviamos recordatorios por correo. Puede apagarlos cuando quiera en «Mi cuenta».`,
    `En esta app usted ve la información de sus mascotas: sus vacunas, sus desparasitaciones y su carné.`,
    `Si la clínica le muestra promociones, guarda cuáles vio, cuáles tocó y cuáles compartió. Eso no sale de la clínica.`,
    `Esta app no atiende emergencias. ${comoLlamar}`,
  ].join("\n");

  const terminos = [
    `# Términos de uso de la app de ${nombreClinica}`,
    ``,
    `## Qué es esta app`,
    ``,
    `Esta app le permite consultar la información de sus mascotas registrada en ${nombreClinica}: sus datos, sus vacunas, sus desparasitaciones y su carné de vacunas.`,
    ``,
    `## Esta app no atiende emergencias`,
    ``,
    `La app no reemplaza una consulta ni una atención de urgencia. ${comoLlamar}`,
    ``,
    `## Su acceso`,
    ``,
    `Se entra con el correo que usted tiene registrado en la clínica y un código que le enviamos a ese correo. No comparta ese código: con él, cualquiera puede ver la información de sus mascotas. Si cambió de correo, pídale a la recepción que lo actualice.`,
    ``,
    `## La información que ve`,
    ``,
    `Lo que la app muestra es lo que la clínica tiene registrado. Si algo no coincide con lo que usted recuerda, avísenos: lo corregimos nosotros, porque el expediente lo lleva la clínica.`,
    ``,
    `## El asistente`,
    ``,
    `Si la clínica tiene el asistente encendido, usted puede consultarle sobre su mascota. Es una inteligencia artificial: **orienta, pero no reemplaza a la veterinaria**. No diagnostica, no receta y no cambia ningún tratamiento. Lo que usted le escriba, y las fotos que envíe, quedan en el expediente de su mascota para que la clínica los vea. ${comoLlamar}`,
    ``,
    `## Promociones`,
    ``,
    `La clínica puede mostrarle promociones y retos dentro de la app. Para saber cuáles le sirven y para darle los premios que gane, registra cuáles vio, cuáles tocó y cuáles compartió.`,
    ``,
    `## Cambios en estos términos`,
    ``,
    `Si cambiamos estos términos, se lo mostramos al entrar y le pedimos que los acepte de nuevo.`,
  ].join("\n");

  const privacidad = [
    `# Política de privacidad de la app de ${nombreClinica}`,
    ``,
    `## Quién es responsable`,
    ``,
    `${nombreClinica} es la responsable de sus datos y de los de sus mascotas.`,
    ``,
    `## Qué datos tratamos y para qué`,
    ``,
    `Sus datos de contacto, para comunicarnos con usted y para enviarle el código de acceso. Los datos de sus mascotas y su historia de vacunas y desparasitaciones, para atenderlas y para avisarle cuándo les toca algo.`,
    ``,
    `## Las promociones que le mostramos`,
    ``,
    `Cuando la clínica le muestra una promoción o un reto en la app, queda registrado **cuáles vio, cuáles tocó y cuáles compartió**, y cuántas personas abrieron lo que usted compartió. Lo usamos para ofrecerle promociones que le sirvan y para darle los premios que gane. **Estos datos no salen de la clínica**: si una promoción la patrocina una marca, a esa marca se le entrega un total —cuántas personas la vieron—, nunca quién.`,
    ``,
    `## El asistente`,
    ``,
    `Si usted le consulta algo al asistente, su consulta, la respuesta y las fotos que haya enviado quedan guardadas en el expediente de su mascota, para que la clínica las vea. Para escribir la respuesta se usa un servicio de inteligencia artificial, al que se le envía únicamente lo que usted escribió y lo que esta app ya le muestra a usted de su mascota.`,
    ``,
    `## Con quién se comparten`,
    ``,
    `Con nadie, salvo con los proveedores que necesitamos para que la app y los correos funcionen, y únicamente para eso. No vendemos ni cedemos sus datos.`,
    ``,
    `## Los correos`,
    ``,
    `Puede dejar de recibir los recordatorios cuando quiera, desde el enlace que lleva cada correo o pidiéndoselo a la clínica. El código de acceso no es un recordatorio: ese correo sale igual, porque es la forma de entrar.`,
    ``,
    `## Sus derechos`,
    ``,
    `Puede pedirnos ver, corregir o eliminar sus datos. Escríbanos o pídalo en la recepción.`,
  ].join("\n");

  return { resumen, terminos, privacidad };
}

/** La versión publicada más alta de esta clínica, o `null` si no hay ninguna. */
export async function terminosVigentes(
  db: EjecutorSql,
  tenantId: string
): Promise<TerminosVigentes | null> {
  const r = await db.query<{
    id: string;
    version: number;
    resumen: string;
    terminos: string;
    privacidad: string;
    vigente_desde: string;
  }>(
    `SELECT id, version, resumen, terminos, privacidad, vigente_desde::text
       FROM app_cli_terminos
      WHERE tenant_id = $1 AND publicado
      ORDER BY version DESC LIMIT 1`,
    [tenantId]
  );
  const f = r.rows[0];
  if (!f) return null;
  return {
    id: f.id,
    version: f.version,
    // Una línea por punto. El resumen se guarda como texto para que la
    // clínica lo edite en un solo campo y no en cuatro inputs que
    // obliguen a decidir cuántos puntos hay.
    resumen: f.resumen.split("\n").map((l) => l.trim()).filter((l) => l !== ""),
    terminos: f.terminos,
    privacidad: f.privacidad,
    vigenteDesde: f.vigente_desde,
  };
}

export interface EstadoDeAceptacion {
  /** `null` cuando la clínica todavía no publicó ninguna versión. */
  terminos: TerminosVigentes | null;
  /** Si este cliente ya aceptó la versión vigente. */
  aceptado: boolean;
}

export async function estadoDeAceptacion(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<EstadoDeAceptacion> {
  const vigentes = await terminosVigentes(db, tenantId);
  if (!vigentes) {
    // SIN TÉRMINOS PUBLICADOS, la app no bloquea al cliente.
    //
    // Es una decisión, y la alternativa era peor: si la ausencia de
    // términos cerrara la app, una clínica que enciende el módulo y no
    // entra a redactar nada tendría una app que no abre, y el cliente
    // vería una pantalla de aceptación vacía. El texto base existe
    // justamente para que ese caso sea raro.
    return { terminos: null, aceptado: true };
  }
  const r = await db.query(
    `SELECT 1 FROM app_cli_aceptaciones
      WHERE propietario_id = $1 AND terminos_id = $2`,
    [propietarioId, vigentes.id]
  );
  return { terminos: vigentes, aceptado: r.rows.length > 0 };
}

export async function aceptar(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  terminosId: string,
  ip: string | null
): Promise<boolean> {
  // Se vuelve a leer la versión desde la fila, no se confía en la que
  // mande el cliente: el número que queda guardado tiene que ser el de
  // lo que de verdad estaba publicado.
  const t = await db.query<{ version: number }>(
    `SELECT version FROM app_cli_terminos
      WHERE id = $1 AND tenant_id = $2 AND publicado`,
    [terminosId, tenantId]
  );
  if (t.rows.length === 0) return false;
  await db.query(
    `INSERT INTO app_cli_aceptaciones (tenant_id, propietario_id, terminos_id, version, ip)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (propietario_id, terminos_id) DO NOTHING`,
    [tenantId, propietarioId, terminosId, t.rows[0].version, ip]
  );
  return true;
}

// =====================================================================
// EL LADO DE LA CLÍNICA
// =====================================================================

export interface VersionDeTerminos {
  id: string;
  version: number;
  resumen: string;
  terminos: string;
  privacidad: string;
  vigenteDesde: string;
  publicado: boolean;
  publicadoEn: string;
  aceptaciones: number;
}

export async function versiones(
  db: EjecutorSql,
  tenantId: string
): Promise<VersionDeTerminos[]> {
  const r = await db.query<{
    id: string;
    version: number;
    resumen: string;
    terminos: string;
    privacidad: string;
    vigente_desde: string;
    publicado: boolean;
    publicado_en: string;
    aceptaciones: number;
  }>(
    `SELECT t.id, t.version, t.resumen, t.terminos, t.privacidad,
            t.vigente_desde::text, t.publicado, t.publicado_en::text,
            (SELECT count(*)::int FROM app_cli_aceptaciones a WHERE a.terminos_id = t.id)
              AS aceptaciones
       FROM app_cli_terminos t
      WHERE t.tenant_id = $1
      ORDER BY t.version DESC`,
    [tenantId]
  );
  return r.rows.map((f) => ({
    id: f.id,
    version: f.version,
    resumen: f.resumen,
    terminos: f.terminos,
    privacidad: f.privacidad,
    vigenteDesde: f.vigente_desde,
    publicado: f.publicado,
    publicadoEn: f.publicado_en,
    aceptaciones: f.aceptaciones,
  }));
}

export interface EntradaDeTerminos {
  resumen: string;
  terminos: string;
  privacidad: string;
  vigenteDesde: string;
  publicar: boolean;
}

export type ResultadoGuardar =
  | { ok: true; id: string; version: number; publicado: boolean }
  | { ok: false; error: string };

/**
 * Guarda una versión.
 *
 * SI LA VERSIÓN MÁS ALTA ESTÁ EN BORRADOR, la sobrescribe: redactar
 * lleva vueltas y cada guardado no puede crear un número nuevo. Si está
 * publicada, crea la siguiente — un texto publicado no se edita, igual
 * que un certificado emitido.
 */
export async function guardarVersion(
  db: PoolClient,
  tenantId: string,
  personaId: string | null,
  entrada: EntradaDeTerminos
): Promise<ResultadoGuardar> {
  const resumen = entrada.resumen.trim();
  const terminos = entrada.terminos.trim();
  const privacidad = entrada.privacidad.trim();
  if (!resumen || !terminos || !privacidad) {
    return { ok: false, error: "Hacen falta el resumen, los términos y la política de privacidad." };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entrada.vigenteDesde)) {
    return { ok: false, error: "La fecha de vigencia tiene que ser una fecha." };
  }
  // EL AVISO DE EMERGENCIAS ES OBLIGATORIO en el resumen, y se comprueba
  // acá y no con un cartel en la pantalla. El punto 3 del prompt lo pide
  // explícitamente, y es la única línea del texto que protege a la
  // clínica de que alguien use la app esperando una urgencia.
  if (!/no atiende emergencias/i.test(resumen)) {
    return {
      ok: false,
      error:
        'El resumen tiene que incluir el aviso «Esta app no atiende emergencias». ' +
        "Es lo único que impide que alguien espere una urgencia por acá.",
    };
  }

  const ultima = await db.query<{ id: string; version: number; publicado: boolean }>(
    `SELECT id, version, publicado FROM app_cli_terminos
      WHERE tenant_id = $1 ORDER BY version DESC LIMIT 1`,
    [tenantId]
  );
  const anterior = ultima.rows[0];

  if (anterior && !anterior.publicado) {
    const r = await db.query<{ id: string; version: number; publicado: boolean }>(
      `UPDATE app_cli_terminos
          SET resumen = $2, terminos = $3, privacidad = $4, vigente_desde = $5::date,
              publicado = $6, publicado_en = now(), publicado_por = $7
        WHERE id = $1
        RETURNING id, version, publicado`,
      [anterior.id, resumen, terminos, privacidad, entrada.vigenteDesde, entrada.publicar, personaId]
    );
    return { ok: true, ...r.rows[0] };
  }

  const r = await db.query<{ id: string; version: number; publicado: boolean }>(
    `INSERT INTO app_cli_terminos
       (tenant_id, version, resumen, terminos, privacidad, vigente_desde, publicado, publicado_por)
     VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8)
     RETURNING id, version, publicado`,
    [
      tenantId,
      (anterior?.version ?? 0) + 1,
      resumen,
      terminos,
      privacidad,
      entrada.vigenteDesde,
      entrada.publicar,
      personaId,
    ]
  );
  return { ok: true, ...r.rows[0] };
}
