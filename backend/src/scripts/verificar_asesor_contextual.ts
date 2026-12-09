// Verificador: EL ASESOR CONTESTA SOBRE LA PANTALLA — prompt 16b.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_asesor_contextual.ts
//
// SIN `--transpile-only`: con él se tapan los errores de tipo.
//
// ---------------------------------------------------------------------
// POR QUÉ ASÍ, Y POR QUÉ SIN MODELO
// ---------------------------------------------------------------------
//
// La §Verificación del 16b pide diez preguntas contextuales «cada una
// con su pantalla de origen», y que el banco compruebe «que las cifras
// coincidan con la pantalla y que no aparezca ninguna cifra sin fuente».
//
// LAS CIFRAS NO LAS ESCRIBE EL MODELO: salen de la `lectura` del
// diagnóstico, que la escribe el código. Así que las diez se verifican
// contra su diagnóstico, sin pasar por el modelo, igual que el banco del
// 16b: cada llamada al modelo consume crédito de una clínica real.
//
// Y HAY UNA PRUEBA QUE SOLO SE PUEDE HACER SIN CRÉDITO: la clínica de
// esta prueba nace SIN suscripción a propósito, para que la compuerta de
// crédito rechace y se vea lo que pasa entonces. Es el camino del §5
// —las tres preguntas más parecidas— y el del glosario, que tiene que
// seguir contestando sin crédito porque está escrito, no generado.
// ---------------------------------------------------------------------
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { ContextoAsesor, HERRAMIENTAS, HerramientaNoPermitida } from "../asesor/herramientas";
import {
  interpretar,
  parametrosDeHerramienta,
  PREGUNTA_GENERAL,
  preguntas,
  preguntasDeLaPantalla,
  responderExplicacion,
  responderPantalla,
} from "../asesor/asesor";
import {
  EXPLICACIONES,
  GLOSARIO,
  explicacionPreguntada,
  explicacionesDePantalla,
  pideExplicacion,
  terminoPreguntado,
} from "../asesor/explicaciones";
import { PANTALLA } from "../pantallas";

const PREFIJO = "probe-contextual";

/** Las fuentes del frontend, por el montaje de solo lectura. */
const FRONT = "/app/frontend-src";

function archivosTsx(dir: string, salida: string[] = []): string[] {
  for (const entrada of readdirSync(dir)) {
    const ruta = join(dir, entrada);
    if (statSync(ruta).isDirectory()) archivosTsx(ruta, salida);
    else if (entrada.endsWith(".tsx") || entrada.endsWith(".ts")) salida.push(ruta);
  }
  return salida;
}

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/**
 * LAS DIEZ PREGUNTAS CONTEXTUALES DEL BANCO, con su pantalla.
 *
 * Son las que pide el prompt, en su orden, y cada una es la explicación
 * de una sección real: si alguien borra la sección, la clave deja de
 * existir y esto falla.
 */
const BANCO: Array<{ pregunta: string; clave: string; pantalla: string }> = [
  { pregunta: "¿Puede explicarme la interpretación de la matriz de volumen y margen?", clave: "rentabilidad.matriz", pantalla: PANTALLA.rentabilidad },
  { pregunta: "¿Qué significa «por qué cambió el margen»?", clave: "rentabilidad.mezcla", pantalla: PANTALLA.rentabilidad },
  { pregunta: "¿Cómo se lee el reparto de gastos generales?", clave: "resultados.gastos_generales", pantalla: PANTALLA.resultados },
  { pregunta: "¿Qué es el índice estacional?", clave: "ventas.estacionalidad", pantalla: PANTALLA.ventasEstacional },
  { pregunta: "¿Qué significa la proyección con rango?", clave: "ventas.proyeccion", pantalla: PANTALLA.ventasProyeccion },
  { pregunta: "¿Qué es la retención de clientes?", clave: "crm.retencion", pantalla: PANTALLA.reportes },
  { pregunta: "¿Qué es el NPS?", clave: "fidelizacion.nps", pantalla: PANTALLA.fidelizacionTablero },
  { pregunta: "¿Qué significa la voz del cliente?", clave: "fidelizacion.voz", pantalla: PANTALLA.fidelizacionVoz },
  { pregunta: "¿Qué es la bandeja del día?", clave: "crm.bandeja", pantalla: PANTALLA.crmHoy },
  { pregunta: "¿Qué significa el arqueo de la caja?", clave: "caja.arqueo", pantalla: PANTALLA.caja },
];

/** Todos los permisos del asesor, para una persona de dirección. */
const PERMISOS_DIRECCION = new Set([
  "asesor.usar",
  "asesor.ejecutar",
  "reportes.ver",
  "crm.ver",
  "inventario.ver",
  "caja.ver",
  "caja.cobrar",
  "fidelizacion.ver_tablero",
  "finanzas.ver",
  "finanzas.resultados.ver",
  "finanzas.rentabilidad.ver",
  "finanzas.simulador.usar",
]);

async function limpiar() {
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_asesor_contextual");
  await limpiar();

  console.log("\n1. El catálogo de explicaciones está completo y enchufado");

  const sinParte = EXPLICACIONES.filter(
    (e) =>
      !e.titulo.trim() ||
      !e.queEs.trim() ||
      !e.comoSeLee.trim() ||
      !e.queDecisiones.trim() ||
      !e.ejemplo.trim()
  );
  assert(
    sinParte.length === 0,
    `las ${EXPLICACIONES.length} explicaciones tienen qué es, cómo se lee, qué decide y un ejemplo`,
    sinParte.map((e) => e.clave)
  );

  const claves = EXPLICACIONES.map((e) => e.clave);
  assert(new Set(claves).size === claves.length, "ninguna clave de explicación está repetida");

  // UN DIAGNÓSTICO QUE NO EXISTE NO FALLA RUIDOSAMENTE: `armarRespuesta`
  // lo manda a `faltantes` con «todavía no está construido» y la
  // respuesta sale sin cifras. Un error de tipeo acá sería una
  // explicación que nunca trae números y nadie se entera.
  const codigosDeHerramienta = new Set(HERRAMIENTAS.map((h) => h.codigo));
  const diagnosticosFantasma = EXPLICACIONES.flatMap((e) =>
    e.diagnosticos.filter((d) => !codigosDeHerramienta.has(d)).map((d) => `${e.clave} → ${d}`)
  );
  assert(
    diagnosticosFantasma.length === 0,
    "todo diagnóstico declarado por una explicación existe en el catálogo de herramientas",
    diagnosticosFantasma
  );

  const valoresDePantalla = new Set<string>(Object.values(PANTALLA));
  const pantallasFantasma = EXPLICACIONES.filter((e) => !valoresDePantalla.has(e.pantalla));
  assert(
    pantallasFantasma.length === 0,
    "toda explicación apunta a una pantalla del catálogo de pantallas",
    pantallasFantasma.map((e) => e.clave)
  );

  // EL PERMISO MAL ESCRITO ES PEOR QUE EL PERMISO FALTANTE: esconde el
  // ícono para siempre y para todo el mundo, sin un error.
  const permisosDeclarados = [...new Set(EXPLICACIONES.map((e) => e.permiso).filter(Boolean))];
  const existentes = await pool.query<{ codigo: string }>(
    `SELECT codigo FROM permisos WHERE codigo = ANY($1::varchar[])`,
    [permisosDeclarados]
  );
  const faltanPermisos = permisosDeclarados.filter(
    (p) => !existentes.rows.some((x) => x.codigo === p)
  );
  assert(
    faltanPermisos.length === 0,
    `los ${permisosDeclarados.length} permisos que piden las explicaciones existen`,
    faltanPermisos
  );

  const terminosDeExplicacion = GLOSARIO.map((g) => g.explicacionDe).filter(Boolean) as string[];
  const glosarioRoto = terminosDeExplicacion.filter((c) => !claves.includes(c));
  assert(
    glosarioRoto.length === 0,
    `los ${terminosDeExplicacion.length} términos del glosario con sección apuntan a una que existe`,
    glosarioRoto
  );

  // EL ÍCONO «¿QUÉ SIGNIFICA?» DE CADA SECCIÓN (§3), que es la otra
  // mitad del catálogo y vive en el frontend.
  //
  // Se chequea acá y no en el frontend porque ACÁ SE VEN LAS DOS
  // MITADES: el backend tiene montadas las fuentes del frontend
  // (`/app/frontend-src`) y el frontend no tiene las del backend. Una
  // clave mal escrita no rompe ninguna compilación —son dos cadenas de
  // caracteres en dos repositorios de archivos distintos— y el defecto
  // aparece recién cuando alguien aprieta el ícono.
  const claveEnPantallas = new Map<string, string[]>();
  for (const ruta of archivosTsx(FRONT)) {
    const fuente = readFileSync(ruta, "utf8");
    for (const m of fuente.matchAll(/<QueSignifica\s[^>]*clave="([^"]+)"/g)) {
      const relativa = ruta.slice(FRONT.length + 1).replace(/\\/g, "/");
      claveEnPantallas.set(m[1], [...(claveEnPantallas.get(m[1]) ?? []), relativa]);
    }
  }
  const sinIcono = claves.filter((c) => !claveEnPantallas.has(c));
  assert(
    sinIcono.length === 0,
    `las ${claves.length} secciones explicadas tienen su ícono «¿Qué significa?» en una pantalla`,
    sinIcono
  );
  const iconosInventados = [...claveEnPantallas.keys()].filter((c) => !claves.includes(c));
  assert(
    iconosInventados.length === 0,
    "ningún ícono apunta a una explicación que no existe",
    iconosInventados.map((c) => `${c} → ${claveEnPantallas.get(c)?.join(", ")}`)
  );

  console.log("\n2. La pregunta escrita se reconoce sin pasar por el modelo");

  // EL CASO QUE ABRIÓ EL PROMPT, literal.
  const matriz = explicacionPreguntada(
    "¿puedes explicarme la interpretación de la matriz de volumen y margen?",
    PANTALLA.rentabilidad
  );
  assert(
    matriz?.clave === "rentabilidad.matriz",
    "«¿puedes explicarme la interpretación de la matriz de volumen y margen?» → la matriz",
    matriz?.clave
  );

  for (const b of BANCO) {
    const e = explicacionPreguntada(b.pregunta, b.pantalla);
    assert(e?.clave === b.clave, `del banco: «${b.pregunta}» → ${b.clave}`, e?.clave ?? "nada");
  }

  // Y NO SECUESTRA UNA PREGUNTA DE DIAGNÓSTICO. Es el riesgo real de
  // resolver esto antes del modelo: que «¿qué productos no son
  // rentables?» conteste con una definición en vez de con la lista.
  assert(
    !pideExplicacion("¿qué productos no son rentables?"),
    "«¿qué productos no son rentables?» NO es un pedido de explicación"
  );
  assert(
    explicacionPreguntada("¿qué productos no son rentables?", PANTALLA.rentabilidad) === null,
    "y por eso no devuelve ninguna explicación"
  );
  assert(
    !pideExplicacion("¿cuánto vendí este mes?"),
    "«¿cuánto vendí este mes?» tampoco"
  );

  // «¿QUÉ SIGNIFICA ESTO?» CON VARIAS SECCIONES NO SE ADIVINA.
  assert(
    explicacionesDePantalla(PANTALLA.resultados).length > 1,
    "la pantalla de resultados tiene varias secciones explicadas",
    explicacionesDePantalla(PANTALLA.resultados).length
  );
  assert(
    explicacionPreguntada("¿qué significa esto?", PANTALLA.resultados) === null,
    "con varias secciones en la pantalla, «¿qué significa esto?» no elige por adivinanza"
  );
  assert(
    explicacionPreguntada("¿qué significa esto?", PANTALLA.caja)?.clave === "caja.arqueo",
    "con una sola sección, sí"
  );

  console.log("\n3. El glosario contesta los conceptos (§4)");
  assert(
    terminoPreguntado("¿qué es el punto de equilibrio?")?.termino === "punto de equilibrio",
    "el término por su nombre"
  );
  assert(
    terminoPreguntado("cuánto tengo que vender para no perder")?.termino === "punto de equilibrio",
    "y por como lo dice la gente, que no es el nombre del libro"
  );
  assert(
    terminoPreguntado("¿qué es el ticket promedio?")?.termino === "ticket promedio",
    "el ticket promedio"
  );
  assert(terminoPreguntado("¿a qué hora abre la clínica?") === null, "y lo que no es un concepto, no");

  console.log("\n4. El contexto de la pantalla entra en los parámetros (§1)");
  const ctxBase: ContextoAsesor = {
    tenantId: "00000000-0000-0000-0000-000000000000",
    personaId: "00000000-0000-0000-0000-000000000000",
    permisos: PERMISOS_DIRECCION,
    zonaHoraria: "America/Costa_Rica",
  };
  const conPantalla = parametrosDeHerramienta(
    {},
    {
      ...ctxBase,
      pantalla: {
        ruta: PANTALLA.rentabilidad,
        desde: "2026-03-01",
        hasta: "2026-03-31",
        entidad: { tipo: "producto", id: "11111111-1111-1111-1111-111111111111" },
      },
    }
  );
  assert(
    conPantalla.periodo?.desde === "2026-03-01" && conPantalla.periodo?.hasta === "2026-03-31",
    "el período que la pantalla tiene puesto manda sobre el de omisión",
    conPantalla.periodo
  );
  assert(
    conPantalla.productoId === "11111111-1111-1111-1111-111111111111",
    "la entidad seleccionada llega como parámetro",
    conPantalla.productoId
  );
  // Y LA PREGUNTA EXPLÍCITA GANA SOBRE LA PANTALLA: «¿y el trimestre?»
  // es una pregunta sobre otra cosa.
  const conPeriodoPropio = parametrosDeHerramienta(
    { periodo: "anio" },
    { ...ctxBase, pantalla: { desde: "2026-03-01", hasta: "2026-03-31" } }
  );
  assert(
    conPeriodoPropio.periodo?.desde !== "2026-03-01",
    "pero un período explícito en la pregunta gana sobre el de la pantalla",
    conPeriodoPropio.periodo
  );

  // ---------------------------------------------------------------
  // La clínica descartable: SIN suscripción, a propósito.
  // ---------------------------------------------------------------
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const modulo of ["expediente", "ventas", "inventario", "finanzas", "crm"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, modulo]
    );
  }

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      const personaId = (
        await db.query<{ id: string }>(
          `INSERT INTO personas (tenant_id, nombre, email, es_medico, es_admin_clinica, colegiatura, password_hash)
           VALUES ($1,'Dra. de la Dirección',$2,true,true,'VET-16BC','x') RETURNING id`,
          [tenantId, `${PREFIJO}-medica@probe.test`]
        )
      ).rows[0].id;
      const ctx: ContextoAsesor = {
        tenantId,
        personaId,
        permisos: PERMISOS_DIRECCION,
        zonaHoraria: "America/Costa_Rica",
      };

      console.log("\n5. Las preguntas de la pantalla son 3 o 4, no siete (§7.2)");
      const deResultados = await preguntasDeLaPantalla(db, ctx, PANTALLA.resultados);
      assert(
        deResultados.length > 0 && deResultados.length <= 4,
        "«De esta pantalla» en Resultados devuelve entre 1 y 4",
        deResultados.length
      );
      const todasDeEsaRuta = (await preguntas(db, ctx)).filter(
        (p) => p.contexto && PANTALLA.resultados.split("?")[0].startsWith(p.contexto)
      );
      assert(
        todasDeEsaRuta.length > 4,
        "y había más de 4 candidatas, así que el recorte hace algo",
        todasDeEsaRuta.length
      );
      // EL CONTEXTO EXACTO VA ANTES QUE LAS HEREDADAS: en
      // `/inventario/servicios`, la pregunta del costo de un servicio
      // antes que las de `/inventario`.
      //
      // ESTO MIRABA EL INDICE 0 Y YA NO PUEDE. La pregunta general
      // --«¿Como esta mi clinica hoy?»-- va PRIMERA en cualquier
      // pantalla, y es una decision escrita y argumentada en
      // `preguntasDeLaPantalla`: no depende de donde este parado quien
      // pregunta. Asi que el indice 0 es la general y la aserción fallaba
      // acusando `clinica_hoy`.
      //
      // La propiedad que importa no era «esta en el indice 0» sino «va
      // antes que las heredadas», y eso sigue siendo verdad. Un
      // verificador que fija una posicion en vez de un orden se rompe
      // cada vez que se agrega algo adelante, sin que nada este mal.
      const deServicios = await preguntasDeLaPantalla(db, ctx, PANTALLA.inventarioServicios);
      const sinLaGeneral = deServicios.filter((p) => p.codigo !== PREGUNTA_GENERAL);
      const posExacta = sinLaGeneral.findIndex(
        (p) => p.contexto === PANTALLA.inventarioServicios
      );
      const posHeredada = sinLaGeneral.findIndex(
        (p) => p.contexto && p.contexto !== PANTALLA.inventarioServicios
      );
      assert(
        posExacta === 0 && (posHeredada === -1 || posHeredada > posExacta),
        "en una ruta hija, la pregunta de contexto exacto va antes que las heredadas",
        sinLaGeneral.map((p) => `${p.codigo} (${p.contexto})`)
      );
      assert(
        deServicios[0]?.codigo === PREGUNTA_GENERAL,
        "y la pregunta general sigue yendo primera, en cualquier pantalla",
        deServicios[0]?.codigo
      );

      console.log("\n6. Explicar una sección: la explicación escrita + las cifras del sistema");
      const r = await responderExplicacion(db, ctx, "rentabilidad.matriz");
      assert(r.respondio, "responde", r.motivo);
      assert(r.explicacion?.clave === "rentabilidad.matriz", "con la explicación de la matriz");
      assert(
        (r.explicacion?.comoSeLee ?? "").includes("MEDIANAS"),
        "y el texto es el nuestro, palabra por palabra"
      );
      // SIN CRÉDITO, LA EXPLICACIÓN LLEGA IGUAL. Esta clínica no tiene
      // suscripción, así que la compuerta rechaza antes del modelo: el
      // diagnóstico y la explicación salen, y lo que falta es la
      // redacción. Es la misma decisión del 16b —«el diagnóstico se
      // entrega igual»— y acá importa más: una explicación escrita no
      // necesita ningún modelo para servir.
      assert(
        r.motivo === "sin_credito" && r.explicacion !== null,
        "sin crédito, la explicación y las cifras llegan igual",
        r.motivo
      );
      assert(r.accion === null, "lo único que falta es la recomendación del modelo");
      assert(
        r.pantallas.includes(PANTALLA.rentabilidad),
        "y lleva a la pantalla donde se ve",
        r.pantallas
      );
      assert(r.siguientes.length > 0, "con preguntas para seguir", r.siguientes.length);
      assert(
        r.siguientes.every((s) => ["no_rentables", "subir_precio", "perdieron_margen"].includes(s.codigo)),
        "y son las que escribimos con la explicación, no las de la categoría",
        r.siguientes.map((s) => s.codigo)
      );

      // SIN NINGUNA CIFRA, LA EXPLICACIÓN SOLA TAMBIÉN ES UNA RESPUESTA.
      //
      // El caso real: la voz del cliente se explica con
      // `fidelizacion.ver_tablero` —el permiso de la pantalla— y sus
      // comentarios piden `voz_cliente.ver`. Quien ve el tablero y no
      // los comentarios TIENE que poder preguntar qué significa la
      // sección que está mirando; lo que no puede es ver los
      // comentarios. Contestarle «no puedo contestar eso todavía» sería
      // el defecto que abrió este prompt, con otro disfraz.
      const soloTexto = await responderExplicacion(
        db,
        { ...ctx, permisos: new Set(["asesor.usar", "fidelizacion.ver_tablero"]) },
        "fidelizacion.voz"
      );
      assert(
        soloTexto.respondio && soloTexto.motivo === "solo_explicacion",
        "sin acceso al diagnóstico, la explicación sola contesta y lo dice",
        soloTexto.motivo
      );
      assert(soloTexto.explicacion?.clave === "fidelizacion.voz", "con su texto completo");
      assert(soloTexto.bloques.length === 0, "y sin cifras, que es lo que no se puede mostrar");

      console.log("\n7. El permiso de la sección manda");
      let negado = false;
      try {
        await responderExplicacion(
          db,
          { ...ctx, permisos: new Set(["asesor.usar"]) },
          "rentabilidad.matriz"
        );
      } catch (e) {
        negado = e instanceof HerramientaNoPermitida;
      }
      assert(negado, "sin `finanzas.rentabilidad.ver`, la matriz no se explica");

      let inexistente = false;
      try {
        await responderExplicacion(db, ctx, "no.existe");
      } catch {
        inexistente = true;
      }
      assert(inexistente, "una clave inventada falla, no devuelve una respuesta vacía");

      console.log("\n8. Sin cobertura: tres parecidas, no un error (§5)");
      // ESTA CLÍNICA NO TIENE SUSCRIPCIÓN, así que la compuerta de
      // crédito rechaza y `interpretar` no llama al modelo. Es
      // justamente el camino que hay que probar.
      //
      // Y SE PREGUNTA DESDE UNA PANTALLA SIN SECCIONES EXPLICADAS
      // —`/pacientes`— a propósito: donde SÍ hay secciones, la respuesta
      // correcta ya no es «tres parecidas» sino el motivo + las
      // secciones (punto 4 del urgente del 2026-12-01), y eso se
      // verifica en el punto 12. Acá se prueba el otro camino: cuando no
      // hay nada escrito de esa pantalla, van las tres parecidas.
      const nada = await interpretar(db, ctx, "¿cuántos empleados tengo?", PANTALLA.pacientes);
      assert(nada.tipo === "ninguna", "lo que no está cubierto se dice sin inventar", nada.tipo);
      assert(
        nada.sugerencias.length === 3,
        "y vienen TRES preguntas parecidas para pulsar",
        nada.sugerencias.map((s) => s.codigo)
      );

      // Y EL GLOSARIO CONTESTA SIN CRÉDITO, porque está escrito.
      const concepto = await interpretar(db, ctx, "¿qué es el NPS?", PANTALLA.resultados);
      assert(
        concepto.tipo === "explicacion" && concepto.explicacion === "fidelizacion.nps",
        "«¿qué es el NPS?» se contesta sin crédito y sin modelo",
        `${concepto.tipo} ${concepto.explicacion}`
      );
      const sinApi = await pool.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM uso_api WHERE tenant_id = $1`,
        [tenantId]
      );
      assert(sinApi.rows[0].n === "0", "y no se gastó una sola llamada al modelo", sinApi.rows[0].n);

      // LA EXPLICACIÓN NO SE REGISTRA COMO «PREGUNTA QUE FALTA»: la
      // condición vieja era `codigo === null`, y una explicación no
      // tiene código. Con esa condición, la lista de lo que falta
      // agregar se habría llenado de preguntas que el asesor contesta.
      assert(
        concepto.codigo === null && concepto.tipo !== "ninguna",
        "una explicación no tiene código y NO es una pregunta sin cubrir"
      );
      console.log("\n9. «Explicame esta pantalla» — el defecto del 2026-12-01");

      // LAS CINCO FRASES DEL PUNTO 2, en las tres pantallas que pide la
      // verificación. Ninguna nombra una sección: todas se refieren a lo
      // que la persona tiene enfrente.
      const FRASES = [
        "explicame esta pantalla",
        "que estoy viendo",
        "explicame la informacion de la pantalla",
        "que significa esto",
        "explicame en lenguaje sencillo no tecnico la informacion de la pantalla",
      ];
      const DONDE = [
        { ruta: PANTALLA.ventasEstacionalidad, tab: "tendencia", como: "Tendencia" },
        { ruta: PANTALLA.ventasEstacionalidad, tab: "estacionalidad", como: "Estacionalidad" },
        { ruta: PANTALLA.resultados, tab: "rentabilidad", como: "Rentabilidad" },
      ];
      for (const d of DONDE) {
        const ctxPantalla: ContextoAsesor = {
          ...ctx,
          pantalla: { ruta: d.ruta, pestana: d.como, pestanaClave: d.tab },
        };
        for (const frase of FRASES) {
          const r = await interpretar(db, ctxPantalla, frase, d.ruta);
          // `que significa esto` con una sola sección en la pestaña se
          // resuelve como esa sección, que es MEJOR que el recorrido: es
          // más específico. Las dos respuestas son correctas.
          assert(
            r.tipo === "pantalla" || r.tipo === "explicacion",
            `en ${d.como}: «${frase}» → ${r.tipo}`,
            r.tipo === "pantalla" ? `${r.secciones?.length} seccion(es)` : r.explicacion
          );
        }
      }

      // Y EL RECORRIDO CONTESTA DE VERDAD, con las secciones en orden.
      const recorrido = await responderPantalla(db, ctx, {
        ruta: PANTALLA.ventasEstacionalidad,
        pestana: "tendencia",
        titulo: "Reportes › Ventas y estacionalidad › Tendencia",
      });
      assert(recorrido.respondio, "el recorrido de la pestaña Tendencia responde");
      assert(
        (recorrido.recorrido ?? []).length >= 2,
        "y recorre las secciones de ESA pestaña, no las de la pantalla entera",
        (recorrido.recorrido ?? []).map((s) => s.clave)
      );
      assert(
        (recorrido.recorrido ?? []).every((s) => s.queEs.length > 40),
        "cada sección viene con su explicación en lenguaje llano"
      );
      // LA PESTAÑA IMPORTA: Estacionalidad no es Tendencia.
      const otra = await responderPantalla(db, ctx, {
        ruta: PANTALLA.ventasEstacionalidad,
        pestana: "estacionalidad",
      });
      assert(
        JSON.stringify((otra.recorrido ?? []).map((s) => s.clave)) !==
          JSON.stringify((recorrido.recorrido ?? []).map((s) => s.clave)),
        "dos pestañas de la misma pantalla no explican lo mismo",
        (otra.recorrido ?? []).map((s) => s.clave)
      );

      console.log("\n10. La escritura real: sin tildes y con abreviaturas");
      for (const frase of [
        "que significa la matriz de volumen y margen",
        "explicame la interpretacion de la matriz",
        "q significa la matriz",
        "como se lee la matriz de volumen y margen",
      ]) {
        const r = await interpretar(
          db,
          { ...ctx, pantalla: { ruta: PANTALLA.rentabilidad, pestanaClave: "rentabilidad" } },
          frase,
          PANTALLA.rentabilidad
        );
        assert(
          r.tipo === "explicacion" && r.explicacion === "rentabilidad.matriz",
          `«${frase}» → la matriz`,
          `${r.tipo} ${r.explicacion ?? ""}`
        );
      }

      console.log("\n11. NINGUNA pregunta deja el panel sin respuesta");
      // LA ASERCIÓN QUE FALTABA. El defecto del navegador no fue que la
      // respuesta estuviera mal: fue que NO HUBO respuesta. Así que lo
      // que se verifica es la propiedad, no un caso: para cualquier
      // pregunta, `interpretar` devuelve algo que el panel sabe dibujar.
      const TIPOS_QUE_EL_PANEL_DIBUJA = [
        "pregunta",
        "explicacion",
        "pantalla",
        "concepto",
        "sin_ia",
        "ninguna",
      ];
      const PREGUNTAS_RARAS = [
        "explicame esta pantalla",
        "que es el punto de equilibrio",
        "cuantos empleados tengo",
        "hola",
        "asdfgh",
        "¿cuál es el sentido de la vida?",
        "mostrame todo",
        "1234",
      ];
      for (const frase of PREGUNTAS_RARAS) {
        const r = await interpretar(
          db,
          { ...ctx, pantalla: { ruta: PANTALLA.rentabilidad, pestanaClave: "rentabilidad" } },
          frase,
          PANTALLA.rentabilidad
        );
        const dibujable =
          TIPOS_QUE_EL_PANEL_DIBUJA.includes(r.tipo) &&
          // Y con contenido: un tipo correcto y todo vacío deja el panel
          // igual de mudo que antes.
          (r.tipo === "pregunta"
            ? Boolean(r.codigo)
            : r.tipo === "explicacion"
              ? Boolean(r.explicacion)
              : r.tipo === "pantalla" || r.tipo === "sin_ia"
                ? (r.secciones ?? []).length > 0
                : r.tipo === "concepto"
                  ? Boolean(r.concepto)
                  : (r.sugerencias ?? []).length > 0 || (r.secciones ?? []).length > 0);
        assert(dibujable, `«${frase}» deja algo en pantalla`, `${r.tipo}`);
      }

      console.log("\n12. Sin crédito: el motivo y las tarjetas, no el vacío");
      // Esta clínica no tiene suscripción, así que la compuerta rechaza.
      const sinCredito = await interpretar(
        db,
        { ...ctx, pantalla: { ruta: PANTALLA.rentabilidad, pestanaClave: "rentabilidad" } },
        "cuantos empleados tengo",
        PANTALLA.rentabilidad
      );
      assert(
        sinCredito.tipo === "sin_ia",
        "sin crédito, la respuesta dice que no se pudo usar la IA",
        sinCredito.tipo
      );
      assert(
        Boolean(sinCredito.motivo),
        "con el motivo escrito",
        sinCredito.motivo ?? "(ninguno)"
      );
      assert(
        (sinCredito.secciones ?? []).length > 0,
        "y con las secciones de esta pantalla para pulsar",
        (sinCredito.secciones ?? []).length
      );

    });
  } finally {
    await limpiar();
  }

  console.log("\n" + "-".repeat(72));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await limpiar().catch(() => undefined);
  process.exit(1);
});
