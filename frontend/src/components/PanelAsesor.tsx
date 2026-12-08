import { useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "./ui/Toast";
import { abrirManual, capituloDelManual } from "../lib/manual";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button, Icono, PanelLateral, Table } from "./ui";
import { formatearFechaCorta } from "../lib/formatFecha";
import { useAuth } from "../hooks/useAuth";
import {
  BloqueRespuesta,
  CategoriaPregunta,
  COLOR_CATEGORIA,
  ETIQUETA_CATEGORIA,
  ExplicacionDisponible,
  ICONO_CATEGORIA,
  Interpretacion,
  PreguntaDelCatalogo,
  RespuestaAsesor,
  ResultadoAccion,
  asesorApi,
  avisarIniciativasCambiaron,
} from "../lib/asesorApi";
import {
  ContextoPantalla,
  contextoDePantalla,
  rotuloDelContexto,
} from "../lib/contextoPantalla";
import { TextoMarkdown } from "./ui/TextoMarkdown";

// ---------------------------------------------------------------------
// EL PANEL DEL ASESOR DE GESTIÓN — prompt 16b, rediseñado en el §7.
//
// ---------------------------------------------------------------------
// QUÉ ERA Y POR QUÉ CAMBIÓ (revisión de Miguel en el navegador, 1/12)
// ---------------------------------------------------------------------
//
// «El panel es una lista blanca con muchas preguntas, todas con el mismo
// peso, y una caja de diálogo angosta al pie. Parece un menú de
// preguntas, no una conversación.»
//
// Medido antes de tocarlo: 512 px de ancho —el 27 % de un monitor de
// 1920—, hasta SIETE preguntas «de esta pantalla» en Finanzas y en
// Inventario, dos cajas de texto a 400 px de distancia que hacen cosas
// distintas con la misma pinta, y un error rojo cuando la pregunta no
// estaba cubierta.
//
// NADA DE LO QUE HABÍA SE PERDIÓ. La tabla de equivalencias está en la
// bitácora del 1/12; acá está lo que cada cosa pasó a ser:
//
//   · la caja de búsqueda del medio + la caja de texto del pie → UNA
//     sola caja arriba, de varias líneas, que autocompleta con el
//     catálogo y, si nada coincide, manda la pregunta libre.
//     (Los dos rótulos viejos no se escriben acá a propósito: el
//     chequeo `verificar_panel_asesor.mjs` exige que no estén, y un
//     comentario que los nombre haría fallar la regla que lo cuida —ya
//     pasó con el chequeo de estados huérfanos—);
//   · «De esta pantalla» (hasta 7 en lista) → 3 o 4 TARJETAS con el
//     color y el ícono de su categoría, y «Ver más preguntas» debajo;
//   · las 6 categorías como títulos de lista → fichas de color que se
//     despliegan, con Recientes y Favoritas encima;
//   · el `★` que no se podía marcar → la estrella marca de verdad
//     (el endpoint existía desde el principio y no lo llamaba nadie);
//   · `veces`, que tampoco leía nadie → las Recientes;
//   · «Empezar de nuevo» → «Nueva conversación»;
//   · el párrafo fijo de «las cifras las calcula el sistema» → una
//     línea con ícono de información y el texto completo al pasar;
//   · el error rojo → «Todavía no tengo esa pregunta. Estas se le
//     parecen:» con las tres más cercanas, pulsables.
//
// ---------------------------------------------------------------------
// LO QUE LA PANTALLA TIENE QUE DISTINGUIR, Y SIGUE DISTINGUIENDO
// ---------------------------------------------------------------------
//
//   1. **El hallazgo lo escribió el código** —es la lectura del
//      diagnóstico—, **el «por qué» y la «acción» los escribió la IA** y
//      **la explicación la escribimos nosotros**. Tres clases de
//      afirmación, tres tarjetas rotuladas.
//   2. **Las cifras que no se pudieron verificar** salen marcadas. La
//      respuesta no se esconde: borrar media frase deja algo
//      incomprensible.
//   3. **Los supuestos van a la vista**, no detrás de un ícono.
//   4. **«Ver de dónde sale»** lleva a la pantalla donde está el mismo
//      número, que es la única forma de que alguien pueda no creerle al
//      asesor y comprobarlo.
// ---------------------------------------------------------------------

const ORDEN_CATEGORIAS: CategoriaPregunta[] = [
  "ventas",
  "rentabilidad",
  "inventario",
  "clientes",
  "simulacion",
  "mercadeo",
];

/** El ancho elegido se recuerda (§7.5). */
const CLAVE_ANCHO = "vetline:asesor:ancho";

interface Turno {
  pregunta: string;
  /**
   * El código de la pregunta del catálogo, cuando el turno salió de
   * una.
   *
   * Lo pide el punto 4.7 del cierre del asesor: una pregunta que se
   * escribió a mano y que el asesor reconoció del catálogo tiene que
   * poder marcarse favorita ahí mismo, en el hilo. Sin esto, la única
   * forma era volver a la vista inicial y buscarla.
   *
   * Es el CÓDIGO y no el id: el id de una pregunta de plataforma es el
   * mismo para todas las clínicas, pero el estado de favorita es de
   * cada persona y se resuelve contra el catálogo ya cargado.
   */
  codigo?: string;
  respuesta?: RespuestaAsesor;
  error?: string;
  /**
   * El capítulo del manual de la pantalla que se explicó.
   *
   * Solo lo llena «¿Qué estoy viendo aquí?»: una pregunta sobre un
   * número de la clínica no tiene capítulo, y ofrecerlo igual mandaría
   * a cualquier lado.
   */
  capituloManual?: string | null;
  /** Cuando no hay cobertura: las tres más parecidas (§5). */
  sugerencias?: Interpretacion["sugerencias"];
  /**
   * Por qué no se pudo usar la IA, cuando no se pudo.
   *
   * Va con las secciones de la pantalla como alternativa: lo escrito
   * sirve igual sin modelo.
   */
  sinIa?: string;
  /** Las secciones explicadas de esta pantalla, para ofrecerlas. */
  secciones?: Array<{ clave: string; titulo: string }>;
}

function Bloque({ bloque, onIr }: { bloque: BloqueRespuesta; onIr: (a: string) => void }) {
  if (bloque.tipo === "texto" || !bloque.filas || bloque.filas.length === 0) {
    return (
      <div className="rounded-lg border border-black/5 bg-surface p-3">
        <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
          {bloque.titulo}
        </p>
        <p className="mt-1 text-sm text-text">{bloque.valor}</p>
      </div>
    );
  }
  // Las columnas salen de la primera fila: los diagnósticos devuelven
  // filas homogéneas, y una tabla que declare sus columnas a mano se
  // desincroniza el día que el diagnóstico agrega una.
  const columnas = Object.keys(bloque.filas[0]).slice(0, 5);
  return (
    <div className="rounded-lg border border-black/5 bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
          {bloque.titulo}
        </p>
        {bloque.pantalla && (
          <button
            type="button"
            className="text-xs text-primary underline"
            onClick={() => onIr(bloque.pantalla as string)}
          >
            Ver de dónde sale
          </button>
        )}
      </div>
      <div className="mt-2 overflow-x-auto">
        <Table
          columns={columnas.map((c) => ({
            key: c,
            header: c,
            render: (f: Record<string, unknown>) => {
              const v = f[c];
              if (v === null || v === undefined) return "—";
              if (typeof v === "object") return JSON.stringify(v).slice(0, 40);
              return String(v);
            },
          }))}
          data={bloque.filas.slice(0, 12)}
          rowKey={(f) => JSON.stringify(f).slice(0, 80)}
          emptyMessage="Sin filas."
        />
      </div>
      {bloque.filas.length > 12 && (
        <p className="mt-1 text-xs text-text-muted">
          Se muestran 12 de {bloque.filas.length}. La lista completa está en la pantalla.
        </p>
      )}
    </div>
  );
}

/** Una pregunta como tarjeta de color (§7.2). */
function TarjetaPregunta({
  pregunta,
  onPreguntar,
  onFavorita,
}: {
  pregunta: PreguntaDelCatalogo;
  onPreguntar: () => void;
  onFavorita?: () => void;
}) {
  const color = COLOR_CATEGORIA[pregunta.categoria];
  return (
    <div
      className={`flex items-start gap-2 rounded-lg border border-black/5 p-2 ${color.fondo}`}
    >
      <Icono
        nombre={ICONO_CATEGORIA[pregunta.categoria]}
        tamano={16}
        className={`mt-0.5 flex-shrink-0 ${color.texto}`}
      />
      <button
        type="button"
        className="flex-1 text-left text-sm text-text hover:underline"
        onClick={onPreguntar}
      >
        {pregunta.texto}
      </button>
      {onFavorita && (
        <button
          type="button"
          className={`flex-shrink-0 rounded p-0.5 ${
            pregunta.favorita ? "text-warning" : "text-text-muted hover:text-warning"
          }`}
          title={pregunta.favorita ? "Quitar de favoritas" : "Marcar como favorita"}
          aria-label={pregunta.favorita ? "Quitar de favoritas" : "Marcar como favorita"}
          onClick={onFavorita}
        >
          <Icono nombre="favorita" tamano={14} />
        </button>
      )}
    </div>
  );
}

export function PanelAsesor({
  abierto,
  preguntaInicial,
  explicacionInicial,
  onCerrar,
}: {
  abierto: boolean;
  /**
   * El código de una pregunta del catálogo, para dejarla hecha al abrir.
   *
   * La manda el botón «Preguntarle al asesor» del resumen de la mañana:
   * sin esto, el botón abría el panel y la persona tenía que buscar la
   * misma pregunta a mano, que es exactamente lo que el resumen venía a
   * evitar.
   */
  preguntaInicial?: string | null;
  /** La clave de una sección, del ícono «¿Qué significa?» (§3). */
  explicacionInicial?: string | null;
  onCerrar: () => void;
}) {
  const ubicacion = useLocation();
  const navigate = useNavigate();
  // LA ZONA DE LA CLÍNICA, para fechar «se mide el …» en su reloj
  // (D-010).
  const { zonaHoraria } = useAuth();
  const [catalogo, setCatalogo] = useState<PreguntaDelCatalogo[]>([]);
  const [deLaPantalla, setDeLaPantalla] = useState<PreguntaDelCatalogo[]>([]);
  const [explicaciones, setExplicaciones] = useState<ExplicacionDisponible[]>([]);
  const [texto, setTexto] = useState("");
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [pensando, setPensando] = useState(false);
  const [abriendoManual, setAbriendoManual] = useState(false);
  const avisos = useToast();

  /** Abre el manual completo en un capítulo. Trece megabytes: avisa. */
  async function verElManual(capitulo: string) {
    if (abriendoManual) return;
    setAbriendoManual(true);
    const error = await abrirManual(capitulo);
    if (error) avisos.error(error);
    setAbriendoManual(false);
  }
  const [interpretacion, setInterpretacion] = useState<Interpretacion | null>(null);
  const [conversacionId, setConversacionId] = useState<string | null>(null);
  const [verTodas, setVerTodas] = useState(false);
  const [categoriaAbierta, setCategoriaAbierta] = useState<CategoriaPregunta | null>(null);
  const [sugerenciasAbiertas, setSugerenciasAbiertas] = useState(false);
  const [contexto, setContexto] = useState<ContextoPantalla | null>(null);
  const [amplio, setAmplio] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null);
  /**
   * EL FONDO DE LA CONVERSACIÓN.
   *
   * Sin esto, una respuesta larga o el bloque de confirmación nacen
   * fuera de la vista y el panel parece que no hizo nada. Es la mitad
   * del defecto del 7 de diciembre: el asesor sí contestaba, pero más
   * abajo de lo que se veía.
   */
  const fondo = useRef<HTMLDivElement>(null);


  // EL ANCHO ELEGIDO SE RECUERDA (§7.5). Si alguien trabaja con el panel
  // expandido, lo quiere expandido la próxima vez.
  useEffect(() => {
    try {
      setAmplio(localStorage.getItem(CLAVE_ANCHO) === "amplio");
    } catch {
      /* sin localStorage, el ancho por omisión */
    }
  }, []);
  function cambiarAncho(a: boolean) {
    setAmplio(a);
    try {
      localStorage.setItem(CLAVE_ANCHO, a ? "amplio" : "tercio");
    } catch {
      /* no pasa nada si no se puede guardar */
    }
  }

  useEffect(() => {
    if (!abierto) return;
    campo.current?.focus();
    // EL CONTEXTO SE TOMA AL ABRIR, no en cada render: es la foto de
    // dónde estaba la persona cuando preguntó.
    const c = contextoDePantalla();
    setContexto(c && (!c.ruta || c.ruta === ubicacion.pathname) ? c : { ruta: ubicacion.pathname });

    asesorApi
      .preguntas()
      .then((r) => {
        setCatalogo(r.preguntas);
        if (preguntaInicial) {
          const p = r.preguntas.find((x) => x.codigo === preguntaInicial);
          if (p) void preguntarDelCatalogo({ codigo: p.codigo, texto: p.texto, parametros: p.parametros });
        }
      })
      .catch(() => setCatalogo([]));

    // LAS 3 O 4 DE ESTA PANTALLA LAS ELIGE EL BACKEND, con su regla:
    // contexto exacto primero, favoritas arriba. Antes el panel filtraba
    // con `startsWith` y en Finanzas eso daba siete.
    asesorApi
      .deLaPantalla(ubicacion.pathname)
      .then((r) => {
        setDeLaPantalla(r.preguntas);
        setExplicaciones(r.explicaciones);
      })
      .catch(() => {
        setDeLaPantalla([]);
        setExplicaciones([]);
      });

    if (explicacionInicial) void explicar(explicacionInicial);
    // `preguntarDelCatalogo` y `explicar` se declaran más abajo y no
    // cambian entre renders de interés.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto, preguntaInicial, explicacionInicial]);

  /** Lo que viaja en cada pregunta: dónde está parada la persona (§1). */
  function contextoParaEnviar(): ContextoPantalla | null {
    return contexto;
  }

  async function preguntarDelCatalogo(p: {
    codigo: string;
    texto: string;
    parametros?: Record<string, unknown>;
  }) {
    if (pensando) return;
    setInterpretacion(null);
    setTurnos((t) => [...t, { pregunta: p.texto, codigo: p.codigo }]);
    setPensando(true);
    try {
      const r = await asesorApi.preguntar({
        codigo: p.codigo,
        parametros: p.parametros ?? {},
        conversacionId,
        ruta: ubicacion.pathname,
        pantalla: contextoParaEnviar(),
      });
      setConversacionId(r.conversacionId);
      setTurnos((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, respuesta: r } : x)));
    } catch (err) {
      const mensaje = err instanceof Error ? err.message : "No se pudo responder.";
      setTurnos((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, error: mensaje } : x)));
    } finally {
      setPensando(false);
    }
  }

  /** «¿Qué significa esto?» sobre una sección (§2 y §3). */
  async function explicar(clave: string, titulo?: string) {
    if (pensando) return;
    setInterpretacion(null);
    setTurnos((t) => [...t, { pregunta: titulo ? `¿Qué significa «${titulo}»?` : "¿Qué significa?" }]);
    setPensando(true);
    try {
      const r = await asesorApi.explicar({
        clave,
        conversacionId,
        pantalla: contextoParaEnviar(),
      });
      setConversacionId(r.conversacionId);
      setTurnos((t) =>
        t.map((x, i) =>
          i === t.length - 1
            ? { ...x, respuesta: r, pregunta: `¿Qué significa «${r.explicacion?.titulo ?? ""}»?` }
            : x
        )
      );
    } catch (err) {
      const mensaje = err instanceof Error ? err.message : "No se pudo explicar.";
      setTurnos((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, error: mensaje } : x)));
    } finally {
      setPensando(false);
    }
  }

  /**
   * «¿Qué estoy viendo aquí?» — el recorrido de la pestaña activa.
   *
   * No llama al modelo: recorre las secciones escritas de esta pestaña y
   * cada una ofrece profundizar. Es la respuesta a la pregunta que el
   * 2026-12-01 no devolvió nada.
   */
  async function explicarPantalla(preguntaMostrada?: string) {
    if (pensando) return;
    const ctxActual = contexto;
    setInterpretacion(null);
    setTurnos((t) => [
      ...t,
      { pregunta: preguntaMostrada ?? "¿Qué estoy viendo aquí?" },
    ]);
    setPensando(true);
    try {
      const r = await asesorApi.explicarPantalla({
        ruta: ubicacion.pathname,
        pestanaClave: ctxActual?.pestanaClave ?? null,
        titulo: rotuloDelContexto(ctxActual),
        conversacionId,
        pantalla: contextoParaEnviar(),
      });
      setConversacionId(r.conversacionId);
      // EL CAPÍTULO SE PIDE DESPUÉS, no antes: la explicación es lo que
      // la persona está esperando y no tiene por qué llegar más tarde
      // por consultar un enlace.
      const capitulo = await capituloDelManual({ ruta: ubicacion.pathname });
      setTurnos((t) =>
        t.map((x, i) => (i === t.length - 1 ? { ...x, respuesta: r, capituloManual: capitulo } : x))
      );
    } catch (err) {
      const mensaje = err instanceof Error ? err.message : "No se pudo explicar la pantalla.";
      setTurnos((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, error: mensaje } : x)));
    } finally {
      setPensando(false);
    }
  }

  /**
   * La caja única: si lo escrito coincide con una pregunta del catálogo
   * se sugiere; si no, se manda como pregunta libre (§7.1).
   */
  const coincidencias = useMemo(() => {
    const q = texto.trim().toLowerCase();
    if (q.length < 2) return [];
    return catalogo
      .filter(
        (p) =>
          p.texto.toLowerCase().includes(q) ||
          ETIQUETA_CATEGORIA[p.categoria].toLowerCase().includes(q)
      )
      .slice(0, 5);
  }, [catalogo, texto]);

  /** Las últimas preguntas de esta persona (§7.3). */
  const recientes = useMemo(
    () =>
      catalogo
        .filter((p) => (p.veces ?? 0) > 0)
        .sort((a, b) => (b.veces ?? 0) - (a.veces ?? 0))
        .slice(0, 4),
    [catalogo]
  );
  const favoritas = useMemo(() => catalogo.filter((p) => p.favorita), [catalogo]);

  async function alternarFavorita(p: PreguntaDelCatalogo) {
    const nueva = !p.favorita;
    // Optimista: la estrella responde al toque. Si el guardado falla, se
    // vuelve atrás —una estrella que se queda marcada sin estarlo
    // miente la próxima vez que se abre el panel—.
    setCatalogo((c) => c.map((x) => (x.id === p.id ? { ...x, favorita: nueva } : x)));
    setDeLaPantalla((c) => c.map((x) => (x.id === p.id ? { ...x, favorita: nueva } : x)));
    try {
      await asesorApi.favorita(p.id, nueva);
    } catch {
      setCatalogo((c) => c.map((x) => (x.id === p.id ? { ...x, favorita: !nueva } : x)));
      setDeLaPantalla((c) => c.map((x) => (x.id === p.id ? { ...x, favorita: !nueva } : x)));
    }
  }

  /** Texto libre: PRIMERO se muestra lo que entendió. */
  // Cada vez que entra algo nuevo —un turno, la confirmación o el
  // «Calculando…»— el panel baja solo.
  useEffect(() => {
    fondo.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turnos, interpretacion, pensando]);

  async function interpretarTexto() {
    const q = texto.trim();
    if (q.length < 4 || pensando) return;
    setPensando(true);
    try {
      const r = await asesorApi.interpretar(q, ubicacion.pathname, contextoParaEnviar());
      // UNA EXPLICACIÓN NO SE CONFIRMA: no hay nada que confirmar en
      // «¿qué significa la matriz?». Se contesta.
      if (r.tipo === "explicacion" && r.explicacion) {
        setTexto("");
        setPensando(false);
        await explicar(r.explicacion, r.texto ?? undefined);
        return;
      }
      if (r.tipo === "concepto" && r.concepto) {
        const g = r.concepto;
        setTurnos((t) => [
          ...t,
          {
            pregunta: q,
            respuesta: {
              conversacionId: conversacionId ?? "",
              mensajeId: "",
              respondio: true,
              hallazgo: g.explicacion,
              porQue: null,
              accion: null,
              bloques: [],
              supuestos: [],
              pantallas: [],
              medicion: null,
              acciones: [],
              siguientes: [],
              cifrasNoVerificadas: [],
              glosario: { termino: g.termino, explicacion: g.explicacion },
              explicacion: null,
            },
          },
        ]);
        setTexto("");
        return;
      }
      // «EXPLICAME ESTA PANTALLA»: se recorren las secciones de la
      // pestaña activa, sin pedir confirmación y sin modelo.
      if (r.tipo === "pantalla") {
        setTexto("");
        setPensando(false);
        await explicarPantalla(q);
        return;
      }
      if (r.tipo === "ninguna") {
        // NO ES UN ERROR: es una pregunta que el catálogo no cubre. Se
        // ofrecen las tres más parecidas (§5).
        setTurnos((t) => [
          ...t,
          { pregunta: q, sugerencias: r.sugerencias, secciones: r.secciones },
        ]);
        setTexto("");
        setInterpretacion(null);
        return;
      }
      // SIN IA: se dice POR QUÉ y se ofrece lo que sí hay escrito.
      if (r.tipo === "sin_ia") {
        setTurnos((t) => [
          ...t,
          {
            pregunta: q,
            sinIa: r.motivo ?? "No se pudo usar la IA.",
            secciones: r.secciones,
            sugerencias: r.sugerencias,
          },
        ]);
        setTexto("");
        setInterpretacion(null);
        return;
      }
      if (r.tipo === "pregunta" && r.codigo) {
        // CON CONFIANZA ALTA SE CONTESTA, NO SE PREGUNTA SI ERA ESO.
        //
        // El paso de confirmación existía siempre, y en pantalla se
        // veía como que el asesor no hacía nada: la pregunta se quedaba
        // escrita en el campo y el bloque «Entendí: …» aparecía abajo,
        // fuera de la vista. Medido el 7 de diciembre preguntando
        // «¿Cómo está mi clínica hoy?» en la clínica de demostración.
        //
        // Confirmar tiene sentido cuando el asesor duda. Cuando no
        // duda, preguntar «¿es eso?» es hacerle dar dos clics a alguien
        // para llegar a lo que ya pidió.
        if (r.confianza === "alta") {
          setTexto("");
          setInterpretacion(null);
          await preguntarDelCatalogo({
            codigo: r.codigo,
            texto: r.texto ?? q,
            parametros: r.parametros,
          });
          return;
        }
        // Con duda sí se confirma, pero el campo se limpia igual: si la
        // pregunta sigue escrita, no se ve que haya pasado nada.
        setTexto("");
        setInterpretacion(r);
        return;
      }
      // ------------------------------------------------------------
      // NUNCA UNA RESPUESTA VACÍA — el defecto del 2026-12-01.
      //
      // Esto es el fondo del embudo: una respuesta que no encaja en
      // NINGUNA de las ramas de arriba. Antes caía en
      // `setInterpretacion(r)` y el bloque de «Entendí:» solo se dibuja
      // cuando hay código, así que con `código: null` el panel se
      // quedaba mudo: ni respuesta, ni error, ni aviso.
      //
      // Pasó de verdad, y por una razón que va a volver a pasar: el
      // backend servía una versión anterior y devolvía un cuerpo sin el
      // campo `tipo`. Un panel que depende de que el servidor mande
      // exactamente lo que espera es un panel que se queda mudo cada
      // vez que las dos mitades no van al mismo paso.
      // ------------------------------------------------------------
      setTurnos((t) => [
        ...t,
        {
          pregunta: q,
          sinIa:
            "No pude interpretar esa pregunta y tampoco sé por qué: el servidor contestó algo que " +
            "no entiendo. Si vuelve a pasar, reportelo.",
          secciones: r.secciones ?? explicaciones.map((e) => ({ clave: e.clave, titulo: e.titulo })),
          sugerencias: r.sugerencias ?? [],
        },
      ]);
      setTexto("");
      setInterpretacion(null);
    } catch (err) {
      setTurnos((t) => [
        ...t,
        { pregunta: q, error: err instanceof Error ? err.message : "No se pudo interpretar." },
      ]);
    } finally {
      setPensando(false);
    }
  }

  // ------------------------------------------------------------------
  // EL BOTÓN DE ACCIÓN DA RESPUESTA, Y UNA SOLA VEZ — defecto del
  // 2026-11-30.
  //
  // Lo que pasaba: al apretarlo no aparecía NADA. El resultado se
  // agregaba como un turno nuevo al final de la conversación —fuera de
  // la vista, sin aviso y sin desplazamiento—, así que Miguel apretó
  // tres veces y quedaron tres iniciativas idénticas con sus tres
  // campañas.
  //
  // Ahora el estado vive JUNTO A LA ACCIÓN que lo produjo: «Creando…»
  // mientras trabaja, la confirmación debajo del botón cuando termina, y
  // el botón en «Ejecutada ✓» sin poder volver a apretarse. El
  // duplicado, además, lo frena el backend: la misma acción sobre la
  // misma respuesta devuelve la que ya existe.
  // ------------------------------------------------------------------
  const [estadoAccion, setEstadoAccion] = useState<
    Record<string, { estado: "creando" | "hecha" | "error"; resultado?: ResultadoAccion; error?: string }>
  >({});

  const claveAccion = (turnoIdx: number, accion: string) => `${turnoIdx}:${accion}`;

  async function ejecutar(
    turno: Turno,
    turnoIdx: number,
    accion: { accion: string; etiqueta: string; lista: number },
    forzar = false
  ) {
    const r = turno.respuesta;
    if (!r) return;
    const clave = claveAccion(turnoIdx, accion.accion);
    const filas = r.bloques.find((b) => b.filas && b.filas.length > 0)?.filas ?? [];
    setEstadoAccion((e) => ({ ...e, [clave]: { estado: "creando" } }));
    try {
      const resultado = await asesorApi.accion({
        accion: accion.accion,
        confirmado: true,
        mensajeId: r.mensajeId,
        titulo: turno.pregunta,
        lista: filas,
        metrica: r.medicion?.metrica ?? null,
        horizonteDias: (r.medicion?.horizonteDias as 30 | 60 | 90) ?? 30,
        forzar,
      });
      setEstadoAccion((e) => ({
        ...e,
        [clave]: {
          // CON `requiereConfirmacion` NO QUEDA EJECUTADA: el botón
          // vuelve a estar disponible, y al lado aparece la pregunta.
          estado: resultado.requiereConfirmacion ? "error" : "hecha",
          resultado,
          error: resultado.requiereConfirmacion ? resultado.descripcion : undefined,
        },
      }));
      // TODA VISTA ABIERTA SE ACTUALIZA: Iniciativas, sus tarjetas y las
      // campañas del CRM. Sin esto había que recargar con F5 para ver la
      // iniciativa que uno acababa de crear.
      if (!resultado.requiereConfirmacion) avisarIniciativasCambiaron();
    } catch (err) {
      setEstadoAccion((e) => ({
        ...e,
        [clave]: {
          estado: "error",
          error: err instanceof Error ? err.message : "No se pudo ejecutar la acción.",
        },
      }));
    }
  }

  const conversando = turnos.length > 0;
  const rotulo = rotuloDelContexto(contexto);

  // -------------------------------------------------------------------
  // LAS SUGERIDAS NUNCA QUEDAN VACÍAS
  // -------------------------------------------------------------------
  //
  // Hallazgo de la prueba en navegador del 2026-12-02: en Inicio, con la
  // conversación ya empezada, desplegar «Preguntas sugeridas» no
  // mostraba NADA. La lista era solo `deLaPantalla`, e Inicio no tenía
  // ni una pregunta con ese contexto.
  //
  // El orden es el del prompt y no es caprichoso: primero las de la
  // pantalla —son las que hablan de lo que la persona está mirando—,
  // después las suyas (favoritas), después las que ya usó (recientes) y
  // al final la principal de cada categoría, para que la lista cubra
  // todo el catálogo sin volverse un listado de treinta.
  //
  // El catálogo ya viene filtrado por permiso desde el backend, así que
  // el respaldo no puede ofrecer algo que la persona no pueda ver.
  const sugeridas = useMemo(() => {
    const vistas = new Set<string>();
    const salida: PreguntaDelCatalogo[] = [];
    const sumar = (lista: PreguntaDelCatalogo[]) => {
      for (const p of lista) {
        if (salida.length >= 8 || vistas.has(p.codigo)) continue;
        vistas.add(p.codigo);
        salida.push(p);
      }
    };
    sumar(deLaPantalla);
    sumar(favoritas);
    sumar(recientes);
    // La primera de cada categoría, en el orden en que se muestran.
    for (const c of ORDEN_CATEGORIAS) {
      const p = catalogo.find((x) => x.categoria === c && !vistas.has(x.codigo));
      if (p) sumar([p]);
    }
    return salida;
  }, [deLaPantalla, favoritas, recientes, catalogo]);

  return (
    <PanelLateral
      abierto={abierto}
      titulo="Asesor de gestión"
      subtitulo="Cómo va su clínica, con sus propios datos."
      etiqueta="el asesor"
      ancho={amplio ? "casi-completo" : "tercio"}
      empujaElContenido={!amplio}
      acciones={
        <button
          type="button"
          className="rounded-lg px-2 py-1 text-text-muted hover:bg-black/5 hover:text-primary"
          title={amplio ? "Volver al tamaño normal" : "Expandir el panel"}
          aria-label={amplio ? "Volver al tamaño normal" : "Expandir el panel"}
          onClick={() => cambiarAncho(!amplio)}
        >
          <Icono nombre={amplio ? "contraer" : "expandir"} tamano={16} />
        </button>
      }
      onCerrar={onCerrar}
    >
      {/* FONDO TENUE Y TARJETAS (§7.4): el panel se distingue de la
          pantalla de atrás, y cada pregunta y cada respuesta es una
          tarjeta sobre ese fondo. */}
      <div className="flex h-full min-h-0 flex-col bg-background/60">
        {/* LA CAJA ÚNICA, ARRIBA Y GRANDE (§7.1). */}
        <div className="flex-shrink-0 space-y-2 border-b border-black/5 bg-surface/80 p-3">
          {rotulo && (
            // EL CONTEXTO SE VE (§7.8), y se puede quitar.
            <div className="flex items-center gap-2 rounded-lg bg-primary/10 px-2 py-1 text-xs text-primary">
              <Icono nombre="info" tamano={14} />
              <span className="min-w-0 flex-1 truncate">Sobre: {rotulo}</span>
              <button
                type="button"
                className="rounded p-0.5 hover:bg-primary/20"
                title="Preguntar sin el contexto de esta pantalla"
                aria-label="Quitar el contexto de esta pantalla"
                onClick={() => setContexto(null)}
              >
                <Icono nombre="cerrar" tamano={14} />
              </button>
            </div>
          )}
          <textarea
            ref={campo}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              // Enter envía, Shift+Enter hace salto de línea (§7.1).
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void interpretarTexto();
              }
            }}
            rows={2}
            placeholder="Pregunte lo que quiera saber de su clínica…"
            aria-label="Escriba su pregunta"
            className="w-full resize-y rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
          />
          {coincidencias.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs text-text-muted">Del catálogo:</p>
              {coincidencias.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="block w-full rounded-lg bg-surface px-3 py-1.5 text-left text-sm text-text hover:bg-primary/10"
                  onClick={() => {
                    setTexto("");
                    void preguntarDelCatalogo(p);
                  }}
                >
                  {p.texto}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <p
              className="flex items-center gap-1 text-xs text-text-muted"
              title="Las cifras las calcula el sistema, no la IA. La IA explica y recomienda, y cada respuesta dice en qué pantalla está el mismo número."
            >
              <Icono nombre="info" tamano={14} />
              Las cifras las calcula el sistema
            </p>
            <div className="flex items-center gap-2">
              {conversando && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setTurnos([]);
                    setConversacionId(null);
                    setEstadoAccion({});
                    setInterpretacion(null);
                  }}
                >
                  Nueva conversación
                </Button>
              )}
              <Button size="sm" onClick={() => void interpretarTexto()} disabled={pensando}>
                Preguntar
              </Button>
            </div>
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-3">
          {/* AL CONVERSAR, LAS SUGERENCIAS SE RETIRAN (§7.6): quedan en
              una fila de fichas y el espacio es para la conversación. */}
          {conversando ? (
            <div>
              <button
                type="button"
                className="flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-text-muted hover:text-primary"
                onClick={() => setSugerenciasAbiertas((v) => !v)}
              >
                {/* CON LA CANTIDAD: «Preguntas sugeridas (8)» se lee
                    como un control que esconde algo; sin número, como
                    un título que a veces no abre nada. */}
                Preguntas sugeridas ({sugeridas.length})
                <Icono nombre={sugerenciasAbiertas ? "chevron-arriba" : "chevron-abajo"} tamano={14} />
              </button>
              {sugerenciasAbiertas && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {sugeridas.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`rounded-full px-3 py-1 text-xs text-text hover:underline ${
                        COLOR_CATEGORIA[p.categoria].fondo
                      }`}
                      onClick={() => void preguntarDelCatalogo(p)}
                    >
                      {p.texto}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
                  De esta pantalla
                </p>
                {/* LA PRIMERA TARJETA ES SIEMPRE ÉSTA (punto 5 del
                    urgente del 2026-12-01). Quien abre el asesor en una
                    pantalla de reportes casi siempre quiere esto, y
                    antes tenía que adivinar cómo pedirlo. */}
                <button
                  type="button"
                  className="flex w-full items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 p-2 text-left hover:border-primary"
                  onClick={() => void explicarPantalla()}
                >
                  <Icono
                    nombre="que-significa"
                    tamano={16}
                    className="mt-0.5 flex-shrink-0 text-primary"
                  />
                  <span className="flex-1 text-sm font-medium text-text">
                    ¿Qué estoy viendo aquí?
                    {rotulo && <span className="font-normal text-text-muted"> · {rotulo}</span>}
                  </span>
                </button>
              </div>
              {/* DE ESTA PANTALLA, SOLO LAS DE ESTA PANTALLA. Si no
                  tiene ninguna —Inicio hasta el 2026-12-03—, arriba
                  queda «¿Qué estoy viendo aquí?» sola y lo demás lo
                  cubren las favoritas, las recientes y las categorías,
                  que ya estaban más abajo. Rellenar este bloque con
                  preguntas de otras pantallas sería mentir en el
                  título. */}
              {deLaPantalla.length > 0 && (
                <div className="space-y-2">
                  {deLaPantalla.map((p) => (
                    <TarjetaPregunta
                      key={p.id}
                      pregunta={p}
                      onPreguntar={() => void preguntarDelCatalogo(p)}
                      onFavorita={() => void alternarFavorita(p)}
                    />
                  ))}
                </div>
              )}

              {/* Y SI NO HAY NI FAVORITAS NI RECIENTES, las sugeridas
                  entran acá: en una clínica recién instalada, la vista
                  inicial de Inicio quedaba con una sola tarjeta. */}
              {deLaPantalla.length === 0 && favoritas.length === 0 && recientes.length === 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
                    Para empezar
                  </p>
                  {sugeridas.slice(0, 4).map((p) => (
                    <TarjetaPregunta
                      key={p.id}
                      pregunta={p}
                      onPreguntar={() => void preguntarDelCatalogo(p)}
                      onFavorita={() => void alternarFavorita(p)}
                    />
                  ))}
                </div>
              )}

              {/* LAS SECCIONES EXPLICADAS DE ESTA PANTALLA (§2): es lo
                  mismo que el ícono «¿Qué significa?», para quien abrió
                  el panel con la tecla o el botón. */}
              {explicaciones.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
                    Qué significa cada cosa de esta pantalla
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {explicaciones.map((e) => (
                      <button
                        key={e.clave}
                        type="button"
                        className="flex items-center gap-1 rounded-full bg-surface px-3 py-1 text-xs text-text hover:bg-primary/10"
                        onClick={() => void explicar(e.clave, e.titulo)}
                      >
                        <Icono nombre="que-significa" tamano={14} className="text-text-muted" />
                        {e.titulo}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {favoritas.length > 0 && (
                <div className="space-y-2">
                  <p className="flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-text-muted">
                    <Icono nombre="favorita" tamano={14} className="text-warning" />
                    Favoritas
                  </p>
                  {favoritas.map((p) => (
                    <TarjetaPregunta
                      key={p.id}
                      pregunta={p}
                      onPreguntar={() => void preguntarDelCatalogo(p)}
                      onFavorita={() => void alternarFavorita(p)}
                    />
                  ))}
                </div>
              )}

              {recientes.length > 0 && (
                <div className="space-y-1">
                  <p className="flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-text-muted">
                    <Icono nombre="reciente" tamano={14} />
                    Recientes
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {recientes.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className={`rounded-full px-3 py-1 text-xs text-text hover:underline ${
                          COLOR_CATEGORIA[p.categoria].fondo
                        }`}
                        onClick={() => void preguntarDelCatalogo(p)}
                      >
                        {p.texto}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* CATEGORÍAS EN VEZ DE UNA LISTA CORRIDA (§7.3). */}
              {!verTodas ? (
                <Button size="sm" variant="secondary" onClick={() => setVerTodas(true)}>
                  Ver más preguntas
                </Button>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1">
                    {ORDEN_CATEGORIAS.filter((c) => catalogo.some((p) => p.categoria === c)).map(
                      (c) => {
                        const color = COLOR_CATEGORIA[c];
                        const activa = categoriaAbierta === c;
                        return (
                          <button
                            key={c}
                            type="button"
                            className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ${
                              color.fondo
                            } ${activa ? "ring-2 ring-primary" : ""}`}
                            onClick={() => setCategoriaAbierta(activa ? null : c)}
                          >
                            <Icono nombre={ICONO_CATEGORIA[c]} tamano={14} className={color.texto} />
                            {ETIQUETA_CATEGORIA[c]}
                            <span className="text-text-muted">
                              {catalogo.filter((p) => p.categoria === c).length}
                            </span>
                          </button>
                        );
                      }
                    )}
                  </div>
                  {categoriaAbierta && (
                    <div className="space-y-2">
                      {catalogo
                        .filter((p) => p.categoria === categoriaAbierta)
                        .map((p) => (
                          <TarjetaPregunta
                            key={p.id}
                            pregunta={p}
                            onPreguntar={() => void preguntarDelCatalogo(p)}
                            onFavorita={() => void alternarFavorita(p)}
                          />
                        ))}
                    </div>
                  )}
                </div>
              )}

              {catalogo.length === 0 && (
                <p className="text-sm text-text-muted">
                  No hay preguntas disponibles para su rol. Las financieras las ve la dirección.
                </p>
              )}
            </div>
          )}

          {turnos.map((t, i) => {
            // LA ☆ DEL HILO (punto 4.7). Solo cuando el turno salió de
            // una pregunta del catálogo: una pregunta escrita que el
            // asesor no reconoció no se puede marcar favorita porque no
            // hay nada que guardar, y una estrella que no hace nada es
            // peor que no tenerla.
            const delCatalogo = t.codigo ? catalogo.find((x) => x.codigo === t.codigo) : undefined;
            return (
            <div key={i} className="space-y-2">
              <div className="flex items-start gap-2 rounded-lg bg-primary/10 px-3 py-2">
                <p className="flex-1 text-sm font-medium text-text">{t.pregunta}</p>
                {delCatalogo && (
                  <button
                    type="button"
                    className="flex-shrink-0 text-text-muted hover:text-warning"
                    title={
                      delCatalogo.favorita
                        ? "Quitar de favoritas"
                        : "Guardar en favoritas: va arriba de todo la próxima vez"
                    }
                    aria-pressed={delCatalogo.favorita}
                    aria-label={delCatalogo.favorita ? "Quitar de favoritas" : "Marcar como favorita"}
                    onClick={() => void alternarFavorita(delCatalogo)}
                  >
                    <Icono
                      nombre="favorita"
                      tamano={16}
                      className={delCatalogo.favorita ? "text-warning" : ""}
                    />
                  </button>
                )}
              </div>
              {t.error && <p className="text-sm text-error">{t.error}</p>}

              {/* NO SE PUDO USAR LA IA: se dice por qué y se ofrece lo
                  que sí hay escrito (punto 4 del urgente). */}
              {t.sinIa && (
                <div className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 p-3">
                  <p className="text-sm text-text">
                    <strong>No pude responder con IA.</strong> {t.sinIa}
                  </p>
                  {t.secciones && t.secciones.length > 0 && (
                    <>
                      <p className="text-xs text-text-muted">
                        Lo que sí puedo explicarle de esta pantalla, sin IA:
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {t.secciones.map((s) => (
                          <button
                            key={s.clave}
                            type="button"
                            className="rounded-full bg-surface px-3 py-1 text-xs text-text hover:bg-primary/10"
                            onClick={() => void explicar(s.clave, s.titulo)}
                          >
                            {s.titulo}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* EL CAPÍTULO DE ESTA PANTALLA, en el manual completo.
                  El asesor explica QUÉ dicen los números de esta
                  pantalla; el manual explica CÓMO se usa. Son las dos
                  mitades de la misma duda. */}
              {t.capituloManual && (
                <button
                  type="button"
                  className="rounded-full border border-black/10 bg-surface px-3 py-1 text-xs font-medium text-text hover:bg-primary/10 disabled:opacity-60"
                  disabled={abriendoManual}
                  onClick={() => void verElManual(t.capituloManual!)}
                >
                  {abriendoManual ? "Abriendo el manual…" : "Abrir el capítulo del manual"}
                </button>
              )}

              {/* SIN COBERTURA: LAS TRES MÁS PARECIDAS, no un error (§5). */}
              {t.sugerencias && (
                <div className="space-y-2 rounded-lg border border-black/5 bg-surface p-3">
                  <p className="text-sm text-text">
                    Todavía no tengo esa pregunta. Estas se le parecen:
                  </p>
                  {t.sugerencias.map((s) => (
                    <button
                      key={s.codigo}
                      type="button"
                      className={`block w-full rounded-lg px-3 py-2 text-left text-sm text-text hover:underline ${
                        COLOR_CATEGORIA[s.categoria as CategoriaPregunta]?.fondo ?? "bg-background"
                      }`}
                      onClick={() => void preguntarDelCatalogo({ codigo: s.codigo, texto: s.texto })}
                    >
                      {s.texto}
                    </button>
                  ))}
                  <p className="text-xs text-text-muted">
                    La suya quedó registrada: lo que la gente pregunta y el asesor no cubre es lo
                    primero que se agrega.
                  </p>
                </div>
              )}

              {t.respuesta && (
                <div className="space-y-3">
                  {/* 0. LA EXPLICACIÓN ESCRITA (§2). La escribimos
                      nosotros: no la calculó el código ni la redactó la
                      IA, y la pantalla lo dice. */}
                  {t.respuesta.explicacion && (
                    <div className="space-y-2 rounded-lg border border-primary/30 bg-surface p-3">
                      <p className="text-xs font-medium uppercase tracking-wide text-primary">
                        {t.respuesta.explicacion.titulo}
                      </p>
                      <p className="text-sm text-text">{t.respuesta.explicacion.queEs}</p>
                      <p className="text-sm text-text">
                        <strong>Cómo se lee: </strong>
                        {t.respuesta.explicacion.comoSeLee}
                      </p>
                      <p className="text-sm text-text">
                        <strong>Qué decisiones permite: </strong>
                        {t.respuesta.explicacion.queDecisiones}
                      </p>
                      <p className="rounded bg-background/80 p-2 text-xs text-text-secondary">
                        <strong>Por ejemplo: </strong>
                        {t.respuesta.explicacion.ejemplo}
                      </p>
                    </div>
                  )}

                  {/* 1. EL HALLAZGO: lo calculó el código. */}
                  {t.respuesta.hallazgo && (
                    <div className="rounded-lg border-l-4 border-primary bg-surface p-3">
                      <p className="text-sm text-text">{t.respuesta.hallazgo}</p>
                    </div>
                  )}

                  {/* EL RECORRIDO DE LA PANTALLA: una línea por sección,
                      en lenguaje llano, y cada una ofrece profundizar.
                      Es la respuesta a «explicame esta pantalla». */}
                  {t.respuesta.recorrido && t.respuesta.recorrido.length > 0 && (
                    <div className="space-y-2">
                      {t.respuesta.recorrido.map((s, k) => (
                        <div
                          key={s.clave}
                          className="rounded-lg border border-black/5 bg-surface p-3"
                        >
                          <p className="text-sm font-semibold text-text-primary">
                            {k + 1}. {s.titulo}
                          </p>
                          <p className="mt-1 text-sm text-text">{s.queEs}</p>
                          <button
                            type="button"
                            className="mt-2 text-xs text-primary underline"
                            onClick={() => void explicar(s.clave, s.titulo)}
                          >
                            Explicarme esta con mis números
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* 2. LOS DATOS, ANTES DE LA LECTURA (punto 4.6 del
                      cierre del asesor).

                      El 16c pide la tabla por año PRIMERO y después la
                      interpretación, y estaba al revés: se leía el
                      párrafo de la IA y recién abajo aparecían los
                      números de los que hablaba. Quien dirige la
                      clínica mira la tabla y después decide si le
                      interesa la lectura; al revés, tiene que creerle
                      al párrafo para llegar a los datos. */}
                  {t.respuesta.bloques.map((b, j) => (
                    <Bloque
                      key={j}
                      bloque={b}
                      onIr={(a) => {
                        navigate(a);
                        onCerrar();
                      }}
                    />
                  ))}

                  {/* 3. EL POR QUÉ Y LA ACCIÓN: los escribió la IA, y
                      la pantalla lo dice. Van DESPUÉS de los datos. */}
                  {(t.respuesta.porQue || t.respuesta.accion) && (
                    <div className="space-y-2 rounded-lg border border-black/5 bg-surface p-3">
                      <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
                        Lectura de la IA
                      </p>
                      {/* CON FORMATO: la IA escribe en Markdown y se
                          veían los `**ACCION:**` y `**GLOSARIO:**`
                          crudos en la lectura del 16c. */}
                      {t.respuesta.porQue && (
                        <div className="text-sm text-text">
                          <TextoMarkdown>{t.respuesta.porQue}</TextoMarkdown>
                        </div>
                      )}
                      {/* Y NO SE REPITE: si la acción ya está dentro del
                          «por qué» —pasa cuando el modelo contesta de
                          corrido— mostrarla de nuevo es el mismo párrafo
                          dos veces, que fue justo lo que se vio
                          probando «¿Cómo está realmente el negocio?». */}
                      {t.respuesta.accion &&
                        !(t.respuesta.porQue ?? "").includes(t.respuesta.accion.slice(0, 40)) && (
                          <div className="text-sm text-text">
                            <strong>Qué hacer: </strong>
                            <TextoMarkdown>{t.respuesta.accion}</TextoMarkdown>
                          </div>
                        )}
                      {t.respuesta.cifrasNoVerificadas.length > 0 && (
                        <p className="rounded bg-warning/10 p-2 text-xs text-text">
                          <strong>Ojo con estas cifras:</strong>{" "}
                          {t.respuesta.cifrasNoVerificadas.join(", ")}. No se encontraron en los datos
                          del diagnóstico, así que no las tome como medidas.
                        </p>
                      )}
                    </div>
                  )}

                  {/* 5. LA MEDICIÓN y las acciones. */}
                  {t.respuesta.acciones.length > 0 && (
                    <div className="space-y-2 rounded-lg border border-black/5 bg-surface p-3">
                      {t.respuesta.medicion && (
                        <p className="text-xs text-text-muted">
                          Si ejecuta esto, queda como iniciativa y a los{" "}
                          {t.respuesta.medicion.horizonteDias} días se mide
                          «{t.respuesta.medicion.metrica}».
                        </p>
                      )}
                      {t.respuesta.acciones.map((a) => {
                        const est = estadoAccion[claveAccion(i, a.accion)];
                        const hecha = est?.estado === "hecha";
                        const creando = est?.estado === "creando";
                        return (
                          <div key={a.accion} className="space-y-2">
                            <Button
                              size="sm"
                              variant={hecha ? "secondary" : "primary"}
                              disabled={creando || hecha}
                              onClick={() => void ejecutar(t, i, a)}
                            >
                              {hecha
                                ? "Ejecutada ✓"
                                : creando
                                  ? "Creando…"
                                  : `${a.etiqueta} (${a.lista})`}
                            </Button>

                            {/* LA CONFIRMACIÓN, EN LA MISMA RESPUESTA. Lo
                                que hay que leer después de apretar está
                                debajo del botón que se apretó, no en otro
                                lugar de la conversación. */}
                            {hecha && est?.resultado && (
                              <div className="rounded-lg bg-success/15 px-3 py-2 text-xs">
                                <p className="font-medium text-text-primary">
                                  {est.resultado.yaEstaba
                                    ? "Ya estaba hecha: no se creó nada nuevo."
                                    : `Listo: ${est.resultado.descripcion}`}
                                </p>
                                {est.resultado.venceEn && (
                                  <p className="mt-0.5 text-text-secondary">
                                    Queda como iniciativa; se mide el{" "}
                                    {formatearFechaCorta(est.resultado.venceEn, zonaHoraria)}.
                                  </p>
                                )}
                                <div className="mt-1 flex flex-wrap gap-3">
                                  {est.resultado.pantalla && (
                                    <Link
                                      to={est.resultado.pantalla}
                                      className="text-primary underline"
                                      onClick={onCerrar}
                                    >
                                      {est.resultado.destinoTabla === "crm_campanas"
                                        ? "Ver la campaña"
                                        : "Ver lo creado"}
                                    </Link>
                                  )}
                                  {est.resultado.iniciativaId && (
                                    <Link
                                      to="/admin/iniciativas"
                                      className="text-primary underline"
                                      onClick={onCerrar}
                                    >
                                      Ver la iniciativa
                                    </Link>
                                  )}
                                </div>
                              </div>
                            )}

                            {/* LA PREGUNTA DE «YA HAY UNA IGUAL», con su
                                botón: no se bloquea, se pregunta. */}
                            {est?.estado === "error" && est.error && (
                              <div className="rounded-lg bg-warning/15 px-3 py-2 text-xs">
                                <p className="text-text-primary">{est.error}</p>
                                {est.resultado?.requiereConfirmacion && (
                                  <div className="mt-2 flex flex-wrap gap-2">
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      onClick={() => void ejecutar(t, i, a, true)}
                                    >
                                      Crear otra de todos modos
                                    </Button>
                                    <Link
                                      to="/admin/iniciativas"
                                      className="self-center text-primary underline"
                                      onClick={onCerrar}
                                    >
                                      Ver la que ya existe
                                    </Link>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {t.respuesta.glosario && !t.respuesta.explicacion && (
                    <p className="text-xs text-text-muted">
                      <strong>{t.respuesta.glosario.termino}:</strong>{" "}
                      {t.respuesta.glosario.explicacion}
                    </p>
                  )}

                  {t.respuesta.supuestos.length > 0 && (
                    <ul className="list-disc space-y-1 pl-5 text-xs text-text-muted">
                      {t.respuesta.supuestos.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    {t.respuesta.pantallas.map((p) => (
                      <Button
                        key={p}
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          navigate(p);
                          onCerrar();
                        }}
                      >
                        Ver de dónde sale
                      </Button>
                    ))}
                    {t.respuesta.mensajeId && (
                      <>
                        <button
                          type="button"
                          className="text-xs text-text-muted hover:underline"
                          onClick={() => asesorApi.valorar(t.respuesta!.mensajeId, 1).catch(() => {})}
                        >
                          Sirvió
                        </button>
                        <button
                          type="button"
                          className="text-xs text-text-muted hover:underline"
                          onClick={() => asesorApi.valorar(t.respuesta!.mensajeId, -1).catch(() => {})}
                        >
                          No sirvió
                        </button>
                      </>
                    )}
                  </div>

                  {/* LAS 2 O 3 DE SEGUIMIENTO, COMO FICHAS DEBAJO DE LA
                      RESPUESTA (§7.6). */}
                  {t.respuesta.siguientes.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {t.respuesta.siguientes.map((s) => (
                        <button
                          key={s.codigo}
                          type="button"
                          className="rounded-full bg-surface px-3 py-1 text-xs text-text hover:bg-primary/10"
                          onClick={() => preguntarDelCatalogo(s)}
                        >
                          {s.texto}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            );
          })}

          {pensando && (
            // SE TIENE QUE VER QUE ESTÁ TRABAJANDO. Una respuesta del
            // asesor tarda entre cinco y treinta segundos; sin señal, el
            // panel parece muerto y la gente vuelve a preguntar.
            <div className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
              <span className="h-2 w-2 animate-pulse rounded-full bg-primary" aria-hidden />
              <p className="text-sm font-medium text-text">Pensando…</p>
              <p className="text-xs text-text-muted">puede tardar unos segundos</p>
            </div>
          )}

          {/* LO QUE ENTENDIÓ, ANTES DE EJECUTAR. */}
          {interpretacion?.codigo && (
            <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
              <p className="text-sm text-text">
                Entendí: <strong>{interpretacion.texto}</strong>
                {interpretacion.parametros.periodo
                  ? ` (período: ${String(interpretacion.parametros.periodo).replace("_", " ")})`
                  : ""}
                . ¿Es eso?
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    const i = interpretacion;
                    setInterpretacion(null);
                    setTexto("");
                    void preguntarDelCatalogo({
                      codigo: i.codigo as string,
                      texto: i.texto as string,
                      parametros: i.parametros,
                    });
                  }}
                >
                  Sí, dale
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setInterpretacion(null)}>
                  No era eso
                </Button>
              </div>
              {interpretacion.confianza === "baja" && (
                <p className="text-xs text-text-muted">
                  No estoy seguro de haber entendido: revise el período y la línea antes de seguir.
                </p>
              )}
            </div>
          )}

          <div ref={fondo} />
        </div>
      </div>
    </PanelLateral>
  );
}
