import { plural } from "../../lib/plural";
import { fechaHoyEnZona, formatearFechaCorta } from "../../lib/formatFecha";
import { TextoMarkdown } from "../ui/TextoMarkdown";
import { useCambiosSinGuardar } from "../../hooks/useCambiosSinGuardar";
import { useFormularioSucio } from "../../hooks/useFormularioSucio";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  rutaDelCaso,
  tituloDelEnlaceAlCaso,
} from "../../lib/rutaDelCaso";
import { apiFetchFile } from "../../lib/api";
import { carneApi } from "../../lib/clinicaApi";
import { PanelAppDelCliente } from "./PanelAppDelCliente";
import { ChartTendencia, LeyendaReferencia } from "../ui/charts";
import { guardarComoArchivo } from "../../lib/descargas";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  Chip,
  CardTitle,
  Icono,
  Input,
  LimiteDeError,
  LoadingState,
  Modal,
  Select,
  useToast,
} from "../ui";
import { getStoredToken, useAuth } from "../../hooks/useAuth";
import type { NombreIcono } from "../ui/Icono";
import { etiquetaDeOrigen } from "../../lib/origenDeLosDatos";
import { AtencionActual } from "./AtencionActual";
import { PanelConsultaCerrada } from "./PanelConsultaCerrada";
import { BarraDePestanas } from "./BarraDePestanas";
import { InformeDeLaVisita } from "./InformeDeLaVisita";
import { appClienteExpedienteApi } from "../../lib/appClienteApi";
import { ModalLaboratorio } from "./ModalLaboratorio";
import { ModalEditarEstudio } from "./ModalEditarEstudio";
import { AnaliticaDeAnalitos } from "./AnaliticaDeAnalitos";
import { LecturaDeInformeLab } from "./LecturaDeInformeLab";
import { InterpretacionLabPanel } from "./InterpretacionLabPanel";
import { DondeSeRegistra, ModalHistorico } from "./AccionesClinicas";
import { PreventivosYGasto } from "../metricas/PreventivosYGasto";
import { PanelFirma } from "../ui/PanelFirma";
import { DocumentosDelPaciente } from "./DocumentosDelPaciente";
import { AbrirCasoConIA } from "./AbrirCasoConIA";
import {
  EncabezadoExpediente,
  EstudioLab,
  EventoHistoria,
  FichaRacial,
  GroomingRegistro,
  Tendencia,
  atencionApi,
  expedienteApi,
} from "../../lib/expedienteApi";

// ---------------------------------------------------------------------
// LAS PESTAÑAS DEL EXPEDIENTE — secciones 3 a 8 del prompt 07.
//
// POR QUÉ LAS PESTAÑAS "POR TIPO" SON LA LÍNEA DE TIEMPO FILTRADA:
// Visitas, Vacunas, Desparasitaciones, Prescripciones, Documentos y
// Casos son la misma pregunta —"qué pasó, de lo más nuevo a lo más
// viejo"— mirada por una dimensión distinta. Una implementación por
// pestaña serían seis listas con seis formatos de fecha y seis criterios
// de orden. Laboratorio, Grooming y Consentimientos SÍ tienen vista
// propia porque muestran cosas que una línea de tiempo no puede: una
// tabla de analitos con su rango, un hallazgo que hay que atender, un
// documento firmado.
//
// LO CLÍNICO ES DEL MÉDICO: los botones que escriben contenido clínico
// aparecen solo si quien mira es médico. No se muestran deshabilitados
// —un botón que nunca se puede apretar es ruido— salvo cuando explicar
// por qué ayuda.
// ---------------------------------------------------------------------

type Pestana =
  | "resumen"
  | "atencion"
  | "linea"
  | "visitas"
  | "vacunas"
  | "desparasitaciones"
  | "limpiezas"
  | "laboratorio"
  | "documentos"
  | "prescripciones"
  | "grooming"
  | "casos"
  | "consentimientos";

/**
 * Qué se registra desde dónde. Solo las pestañas que son historia pura
 * de algo que nace en la atención: «Visitas» o «Casos» no llevan este
 * aviso porque no hay una acción equivalente que ofrecer.
 */
const DONDE_SE_REGISTRA: Partial<
  Record<
    string,
    {
      que: string;
      atajo: string;
      historico?: "vacunacion" | "desparasitacion" | "limpieza_dental";
    }
  >
> = {
  vacunas: { que: "una vacuna", atajo: "Vacuna (Alt+V)", historico: "vacunacion" },
  desparasitaciones: {
    que: "una desparasitación",
    atajo: "Desparasitación (Alt+D)",
    historico: "desparasitacion",
  },
  limpiezas: {
    que: "una limpieza dental",
    atajo: "Limpieza dental (Alt+L)",
    historico: "limpieza_dental",
  },
  prescripciones: { que: "una receta", atajo: "Receta (Alt+R)" },
};

// CADA PESTAÑA CON SU ÍCONO (pedido del 11 de diciembre).
//
// Y es el MISMO ícono que ese tipo de evento tiene en la línea de
// tiempo: la vacuna es la jeringa en los dos lados. Dos íconos para la
// misma cosa en la misma pantalla es peor que ninguno.
const PESTANAS: Array<{
  clave: Pestana;
  etiqueta: string;
  tipoEvento?: string;
  icono: NombreIcono;
}> = [
  { clave: "resumen", etiqueta: "Resumen", icono: "panel" },
  // La atención va segunda y no última: cuando el médico abre esta
  // pantalla, el paciente está delante.
  { clave: "atencion", etiqueta: "Atención actual", icono: "medico" },
  { clave: "linea", etiqueta: "Línea de tiempo", icono: "hora" },
  { clave: "vacunas", etiqueta: "Vacunas", tipoEvento: "vacuna", icono: "vacuna" },
  {
    clave: "desparasitaciones",
    etiqueta: "Desparasitaciones",
    tipoEvento: "desparasitacion",
    icono: "producto",
  },
  // LA LIMPIEZA DENTAL VA AL LADO DE LAS OTRAS DOS, que es donde Miguel
  // la pidió: es un preventivo, se repite, vence y genera demanda.
  {
    clave: "limpiezas",
    etiqueta: "Limpieza dental",
    tipoEvento: "limpieza_dental",
    icono: "paciente",
  },
  { clave: "laboratorio", etiqueta: "Laboratorio", icono: "reportes" },
  {
    clave: "documentos",
    etiqueta: "Imágenes y documentos",
    tipoEvento: "documento",
    icono: "pdf",
  },
  {
    clave: "prescripciones",
    etiqueta: "Prescripciones",
    tipoEvento: "receta",
    icono: "comprobante",
  },
  { clave: "grooming", etiqueta: "Grooming", icono: "paciente" },
  { clave: "casos", etiqueta: "Casos de Vetline Ai", tipoEvento: "caso", icono: "agente" },
  { clave: "consentimientos", etiqueta: "Consentimientos", icono: "check" },
];

// LA PESTANA «VISITAS» SE QUITO (11 de diciembre).
//
// Era la linea de tiempo filtrada por `visita`, y lo unico propio que
// tenia era el bloque para publicar el informe. Ese bloque ahora vive
// pegado a cada visita, en el panel de detalle de la linea de tiempo,
// que es donde alguien lo busca.
//
// La clave «visitas» sigue aceptandose en la URL: un enlace viejo abre
// la linea de tiempo con el filtro puesto en vez de romperse.
const ETIQUETA_EVENTO: Record<string, string> = {
  visita: "Visita",
  vacuna: "Vacuna",
  limpieza_dental: "Limpieza dental",
  desparasitacion: "Desparasitación",
  receta: "Prescripción",
  laboratorio: "Laboratorio",
  grooming: "Grooming",
  documento: "Documento",
  consentimiento: "Consentimiento",
  caso: "Caso",
  dueno: "Cambio de dueño",
};

/**
 * LA FECHA CORTA, CON LA ZONA DE LA CLÍNICA Y NO LA DEL NAVEGADOR.
 *
 * Esto era una copia: `new Date(valor).toLocaleDateString("es-CR", …)`.
 * Dos defectos en una línea.
 *
 *   1. **Una fecha de calendario no tiene zona.** `fecha_muestra`,
 *      `fecha_inicio` y `fecha_resolucion` son columnas `date` y
 *      llegan como «2022-02-08»; `new Date("2022-02-08")` las lee como
 *      medianoche UTC y en Costa Rica eso es el 7. La muestra tomada
 *      el 8 decía 7.
 *   2. **La zona estaba escrita a mano**: «es-CR» es el idioma, no la
 *      zona —la zona salía del navegador—, así que una clínica en otro
 *      huso veía las horas de quien mirara.
 *
 * Las dos ya estaban resueltas en `lib/formatFecha.ts`, que existe
 * justamente para eso. Esto ahora delega ahí y recibe la zona de la
 * clínica, en vez de ser una tercera manera de fechar.
 */
function fechaCorta(valor: string, zonaHoraria: string | null | undefined): string {
  if (!valor) return "";
  return formatearFechaCorta(valor, zonaHoraria);
}

export interface PestanasExpedienteProps {
  pacienteId: string;
  /**
   * El encabezado del expediente, o `null` si no se pudo cargar.
   *
   * ES NULABLE A PROPÓSITO (defecto 1.1 de la revisión del
   * 2026-11-27): antes era obligatorio, así que la pantalla de arriba no
   * dibujaba las pestañas hasta tenerlo, y si fallaba no las dibujaba
   * nunca. El expediente no depende de la franja de alertas.
   */
  encabezado: EncabezadoExpediente | null;
  onCambio: () => void;
  /**
   * La pestaña abierta, cuando la manda la pantalla de arriba. Existe
   * para que las acciones rápidas del encabezado —"registrar atención"—
   * lleven a su pestaña en vez de duplicar el formulario en un modal.
   */
  pestanaActiva?: string;
  onPestana?: (clave: string) => void;
}

export function PestanasExpediente({
  pacienteId,
  encabezado,
  onCambio,
  pestanaActiva,
  onPestana,
}: PestanasExpedienteProps) {
  // NUNCA SE PIERDEN DATOS AL SALIR (guia §4.7). El `ref` va en el
  // contenedor del formulario; lo marcado con `data-sin-guardar="no"`
  // —filtros y buscadores— no cuenta como cambio.
  const { ref: refSucio, hayCambios: hayCambiosSinGuardar } = useFormularioSucio();
  const { dialogo: dialogoSalida } = useCambiosSinGuardar({
    hayCambios: hayCambiosSinGuardar,
  });

  const toast = useToast();
  const { esMedico } = useAuth();
  const [propia, setPropia] = useState<Pestana>("resumen");
  const pestana = (pestanaActiva as Pestana) ?? propia;
  const setPestana = (clave: Pestana) => {
    setPropia(clave);
    onPestana?.(clave);
  };

  // Para el aviso de "dónde se registra": si ya hay una atención
  // empezada, el botón dice «Ir a la atención abierta» y no «Abrir
  // una», que seria mentir y ademas abriria una segunda.
  const [hayAtencionAbierta, setHayAtencionAbierta] = useState(false);
  const [historico, setHistorico] = useState<
    null | "vacunacion" | "desparasitacion" | "limpieza_dental"
  >(null);

  useEffect(() => {
    atencionApi
      .enCurso(pacienteId)
      .then((r) => setHayAtencionAbierta(!!r.atencionId))
      .catch(() => setHayAtencionAbierta(false));
  }, [pacienteId, pestana]);

  return (
    <div ref={refSucio as React.RefObject<HTMLDivElement>} className="mt-6">
      {dialogoSalida}
      {/* LA BARRA SE PEGA DEBAJO DE LA FRANJA DEL PACIENTE y tiene
          fondo propio. Antes era una fila de texto gris sobre el mismo
          blanco de todo lo demás, que se pasaba de largo al bajar: en
          el expediente de un paciente con historia había que volver
          arriba del todo para cambiar de sección. */}
      <BarraDePestanas
        pestanas={PESTANAS}
        activa={pestana}
        alElegir={(clave) => setPestana(clave)}
      />

      <div className="mt-4">
        {/* UNA PESTAÑA QUE EXPLOTA NO SE LLEVA LAS OTRAS
            (defecto del 2026-11-27). La `key` es la pestaña:
            cambiar de pestaña rearma el límite, así que un
            error en «Atención actual» no deja Vacunas muerta. */}
        <LimiteDeError key={pestana} ambito={`la pestaña ${PESTANAS.find((p) => p.clave === pestana)?.etiqueta ?? pestana}`}>
        {pestana === "resumen" && !encabezado && (
          <p className="text-sm text-text-muted">
            El resumen necesita la cabecera del expediente, que no se pudo cargar. Las demás
            pestañas sí están disponibles.
          </p>
        )}
        {pestana === "resumen" && encabezado && (
          <Resumen
            pacienteId={pacienteId}
            encabezado={encabezado}
            esMedico={!!esMedico}
            onCambio={onCambio}
          />
        )}
        {pestana === "atencion" && (
          <AtencionActual
            // La cabecera ya cargada, para «Contexto del paciente»: la
            // misma consulta, no una segunda.
            encabezado={encabezado}
            pacienteEspecie={
              encabezado?.paciente?.especie ? String(encabezado.paciente.especie) : null
            }
            pacienteId={pacienteId}
            pacienteNombre={String(encabezado?.paciente?.nombre ?? "el paciente")}
            esMedico={!!esMedico}
            onCerrada={onCambio}
          />
        )}
        {/* UN ENLACE VIEJO A «VISITAS» NO SE ROMPE: abre la linea de
            tiempo con el filtro puesto en visitas. La pestana ya no
            existe, pero los enlaces que quedaron por ahi si. */}
        {(pestana === "linea" || pestana === "visitas") && (
          <LineaDeTiempo
            pacienteId={pacienteId}
            conDetalle
            tipoInicial={pestana === "visitas" ? "visita" : ""}
          />
        )}

        {/* IMÁGENES Y DOCUMENTOS (revisión del 2026-11-27).
            Antes esta pestaña era la línea de tiempo filtrada por el
            tipo «documento» y no permitía agregar nada: el médico que
            saca una radiografía no tenía dónde ponerla. Ahora es la
            galería con su carga, y la historia filtrada queda debajo,
            que es donde aparecen los documentos que llegaron por otros
            caminos (un resultado de laboratorio, un caso). */}
        {pestana === "documentos" && (
          <div className="space-y-6">
            {/* LOS ESTUDIOS DE IMAGENES VIVEN ACA (puntos del
                2026-12-08). Un ultrasonido se carga por la misma puerta
                que un hemograma —es lo mismo para quien lo registra—
                pero no se lee igual: no tiene analitos ni rangos. Al
                corregir el tipo, el estudio aparece en esta pestaña sin
                que nadie lo mueva a mano. */}
            <EstudiosDeImagenes pacienteId={pacienteId} onCambio={onCambio} />
            <DocumentosDelPaciente pacienteId={pacienteId} onCambio={onCambio} />
            <div>
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-text-muted">
                En la historia del paciente
              </h4>
              <LineaDeTiempo pacienteId={pacienteId} tipoFijo="documento" />
            </div>
          </div>
        )}

        {PESTANAS.filter((p) => p.tipoEvento && p.clave !== "documentos").map(
          (p) =>
            pestana === p.clave && (
              <div key={p.clave}>
                {/* DONDE SE REGISTRA (prompt 07c, seccion 4). Estas
                    pestanas son historia y no lo decian: un medico que
                    entraba a "Vacunas" a poner la vacuna de hoy se
                    quedaba mirando una lista. */}
                {DONDE_SE_REGISTRA[p.clave] && (
                  <DondeSeRegistra
                    que={DONDE_SE_REGISTRA[p.clave]!.que}
                    atajo={DONDE_SE_REGISTRA[p.clave]!.atajo}
                    esMedico={!!esMedico}
                    hayAtencionAbierta={hayAtencionAbierta}
                    onIrALaAtencion={() => setPestana("atencion")}
                    accionExtra={
                      esMedico &&
                      (DONDE_SE_REGISTRA[p.clave]!.historico ||
                        p.clave === "vacunas" ||
                        p.clave === "desparasitaciones") ? (
                        <>
                          {DONDE_SE_REGISTRA[p.clave]!.historico && (
                            <Button
                              variant="secondary"
                              onClick={() =>
                                setHistorico(DONDE_SE_REGISTRA[p.clave]!.historico ?? null)
                              }
                            >
                              Registrar histórico
                            </Button>
                          )}
                          {/* EL CERTIFICADO ESTÁ EN LAS DOS PESTAÑAS
                              porque el documento cubre las dos cosas:
                              quien entra por «Desparasitaciones» a
                              buscar el papel del hotel de mascotas no
                              tiene por qué saber que vive en «Vacunas». */}
                          {(p.clave === "vacunas" || p.clave === "desparasitaciones") && (
                            <CertificadoDeVacunas
                              pacienteId={pacienteId}
                              nombrePaciente={String(encabezado?.paciente?.nombre ?? "paciente")}
                            />
                          )}
                        </>
                      ) : undefined
                    }
                  />
                )}
                {/* EL BOTÓN DEL #79, ARRIBA DE LA LISTA.
                    El prompt lo pide «en el estado vacío», y acá está
                    siempre: un paciente con tres casos cerrados de hace
                    un año está igual de huérfano que uno sin ninguno, y
                    el componente ya ofrece «continuar» cuando hay uno
                    abierto. */}
                {p.clave === "casos" && (
                  <div className="mb-3">
                    <AbrirCasoConIA pacienteId={pacienteId} onAbierto={onCambio} />
                  </div>
                )}
                {/* «PARA LA APP DEL CLIENTE» (fase 2, punto 7). Va
                    debajo de las pestañas y arriba de la línea de
                    tiempo: es lo que el médico revisa al terminar, y
                    tiene que estar donde ya mira. Se dibuja solo con el
                    módulo encendido — el componente lo decide. */}
                <PanelAppDelCliente pacienteId={pacienteId} />
                <LineaDeTiempo
                  pacienteId={pacienteId}
                  tipoFijo={p.tipoEvento}
                  titulo={p.etiqueta}
                />
              </div>
            )
        )}
        {pestana === "laboratorio" && (
          <>
            <DondeSeRegistra
              que="un estudio"
              atajo="Estudio (Alt+E)"
              esMedico={!!esMedico}
              hayAtencionAbierta={hayAtencionAbierta}
              onIrALaAtencion={() => setPestana("atencion")}
            />
            <Laboratorio pacienteId={pacienteId} esMedico={!!esMedico} onCambio={onCambio} />
          </>
        )}
        {pestana === "grooming" && (
          <Grooming pacienteId={pacienteId} esMedico={!!esMedico} onCambio={onCambio} />
        )}
        {pestana === "consentimientos" && (
          <Consentimientos pacienteId={pacienteId} onCambio={onCambio} />
        )}
        </LimiteDeError>
      </div>

      {historico && (
        <ModalHistorico
          abierto
          tipo={historico}
          pacienteId={pacienteId}
          onCerrar={() => setHistorico(null)}
          onRegistrado={onCambio}
        />
      )}
    </div>
  );
}

// =====================================================================
// RESUMEN: problemas, medicación activa, ficha racial y evolución
// =====================================================================
function Resumen({
  pacienteId,
  encabezado,
  esMedico,
  onCambio,
}: {
  pacienteId: string;
  encabezado: EncabezadoExpediente;
  esMedico: boolean;
  onCambio: () => void;
}) {
  const { zonaHoraria } = useAuth();
  const toast = useToast();
  const [ficha, setFicha] = useState<FichaRacial | null>(null);
  // El recuadro de la raza arranca recortado: ver el comentario de su
  // tarjeta.
  const [razaExpandida, setRazaExpandida] = useState(false);
  const [puntos, setPuntos] = useState<
    Array<{ fecha: string; peso: string | null; temperatura: string | null }>
  >([]);
  const [nuevoProblema, setNuevoProblema] = useState("");
  const [nuevaAlergia, setNuevaAlergia] = useState({ sustancia: "", grupo: "", severidad: "moderada" });
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    expedienteApi.fichaRacial(pacienteId).then(setFicha).catch(() => setFicha(null));
    expedienteApi
      .evolucion(pacienteId)
      .then((r) => setPuntos(r.puntos))
      .catch(() => setPuntos([]));
  }, [pacienteId]);

  const agregarProblema = async () => {
    if (!nuevoProblema.trim()) return;
    setOcupado(true);
    try {
      await expedienteApi.agregarProblema(pacienteId, { descripcion: nuevoProblema.trim() });
      setNuevoProblema("");
      onCambio();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const resolver = async (problemaId: string, estado: string) => {
    try {
      await expedienteApi.cambiarProblema(problemaId, { estado });
      onCambio();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const agregarAlergia = async () => {
    if (!nuevaAlergia.sustancia.trim()) return;
    setOcupado(true);
    try {
      await expedienteApi.registrarAlergia(pacienteId, {
        sustancia: nuevaAlergia.sustancia.trim(),
        grupo: nuevaAlergia.grupo.trim() || undefined,
        severidad: nuevaAlergia.severidad,
      });
      setNuevaAlergia({ sustancia: "", grupo: "", severidad: "moderada" });
      toast.exito("Registrada. A partir de ahora avisa al recetar.");
      onCambio();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const pesos = puntos.filter((p) => p.peso !== null);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* -------------------------------------- Lista de problemas */}
      <Card>
        <CardTitle>Lista de problemas</CardTitle>
        <CardDescription>
          El hilo que une visitas separadas en el tiempo. Un problema nace en una consulta, se trata
          en varias y se resuelve en otra.
        </CardDescription>
        <ul className="mt-3 space-y-2">
          {encabezado.problemas.map((p) => (
            <li key={p.id} className="rounded-lg border border-black/5 p-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{p.descripcion}</span>
                <Badge
                  variant={
                    p.estado === "resuelto" ? "neutral" : p.estado === "cronico" ? "warning" : "info"
                  }
                  dot
                >
                  {p.estado}
                </Badge>
              </div>
              <span className="block text-xs text-text-muted">
                desde {fechaCorta(p.fecha_inicio, zonaHoraria)}
                {p.fecha_resolucion ? ` · resuelto el ${fechaCorta(p.fecha_resolucion, zonaHoraria)}` : ""}
                {p.atenciones > 0 ? ` · ${plural(p.atenciones, "visita", "visitas")}` : ""}
              </span>
              {esMedico && p.estado !== "resuelto" && (
                <div className="mt-1 flex gap-2">
                  {p.estado !== "cronico" && (
                    <button
                      type="button"
                      className="text-xs underline text-text-muted"
                      onClick={() => resolver(p.id, "cronico")}
                    >
                      marcar crónico
                    </button>
                  )}
                  <button
                    type="button"
                    className="text-xs underline text-text-muted"
                    onClick={() => resolver(p.id, "resuelto")}
                  >
                    resolver
                  </button>
                </div>
              )}
            </li>
          ))}
          {encabezado.problemas.length === 0 && (
            <li className="text-sm text-text-muted">Sin problemas registrados.</li>
          )}
        </ul>
        {esMedico && (
          <div className="mt-3 flex gap-2">
            <Input
              name="nuevo-problema"
              label="Agregar un problema"
              value={nuevoProblema}
              onChange={(e) => setNuevoProblema(e.target.value)}
              placeholder="Dermatitis alérgica"
            />
            <div className="flex items-end">
              <Button disabled={ocupado || !nuevoProblema.trim()} onClick={agregarProblema}>
                Agregar
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* ------------------------------------------ Medicación activa */}
      <Card>
        <CardTitle>Medicación activa</CardTitle>
        <CardDescription>
          Lo recetado cuya duración todavía no terminó. Una duración que no se puede interpretar se
          muestra igual, marcada: desaparecer de la lista sería peor.
        </CardDescription>
        <ul className="mt-3 space-y-2 text-sm">
          {encabezado.medicacionActiva.map((m, i) => (
            <li key={`${m.receta_id}-${i}`} className="rounded-lg border border-black/5 p-2">
              <span className="font-medium">{m.medicamento}</span>
              <span className="block text-xs text-text-muted">
                {[m.dosis, m.frecuencia, m.duracion].filter(Boolean).join(" · ")}
                {m.fecha_fin
                  ? ` · hasta el ${fechaCorta(m.fecha_fin, zonaHoraria)}`
                  : m.duracionEstructurada
                    ? ""
                    : " · duración sin fecha calculable"}
              </span>
            </li>
          ))}
          {encabezado.medicacionActiva.length === 0 && (
            <li className="text-text-muted">Sin medicación activa.</li>
          )}
        </ul>

        <CardTitle className="mt-6">Alergias y reacciones</CardTitle>
        <CardDescription>
          Estas son las que <strong>avisan al recetar</strong>. La nota libre de la ficha se lee en
          la franja de arriba, pero no puede dispararse sola.
        </CardDescription>
        <ul className="mt-3 space-y-1 text-sm">
          {encabezado.alergias.map((a) => (
            <li key={a.id}>
              <span className="font-medium">{a.sustancia}</span>
              {a.grupo && <span className="text-text-muted"> · grupo {a.grupo}</span>}
              <Badge variant={a.severidad === "grave" ? "error" : "warning"} className="ml-2">
                {a.severidad}
              </Badge>
              {a.reaccion && <span className="block text-xs text-text-muted">{a.reaccion}</span>}
            </li>
          ))}
          {encabezado.alergias.length === 0 && (
            <li className="text-text-muted">Ninguna registrada.</li>
          )}
        </ul>
        {esMedico && (
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <Input
              name="alergia-sustancia"
              label="Sustancia"
              value={nuevaAlergia.sustancia}
              onChange={(e) => setNuevaAlergia({ ...nuevaAlergia, sustancia: e.target.value })}
              placeholder="Penicilina"
            />
            <Input
              name="alergia-grupo"
              label="Grupo (opcional)"
              value={nuevaAlergia.grupo}
              onChange={(e) => setNuevaAlergia({ ...nuevaAlergia, grupo: e.target.value })}
              placeholder="penicilinas"
            />
            <Select
              name="alergia-severidad"
              label="Severidad"
              value={nuevaAlergia.severidad}
              onChange={(e) => setNuevaAlergia({ ...nuevaAlergia, severidad: e.target.value })}
              options={[
                { value: "leve", label: "Leve" },
                { value: "moderada", label: "Moderada" },
                { value: "grave", label: "Grave" },
              ]}
            />
            <div className="sm:col-span-3">
              <Button
                variant="secondary"
                disabled={ocupado || !nuevaAlergia.sustancia.trim()}
                onClick={agregarAlergia}
              >
                Registrar alergia
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* ----------------------------------------- Ficha racial */}
      <Card>
        <CardTitle>Predisposiciones raciales</CardTitle>
        <CardDescription>
          Salen del documento de la base de conocimiento de Vetline Ai, no de un texto escrito acá.
        </CardDescription>
        {!ficha ? (
          <LoadingState forma="lineas" cantidad={3} />
        ) : ficha.texto ? (
          <>
            <p className="mt-2 text-sm font-medium text-text-primary">{ficha.raza}</p>
            {ficha.seccionAgrupada && (
              <p className="mt-1 rounded-lg bg-warning/10 p-2 text-xs text-text-primary">
                La sección del documento agrupa varias razas: {ficha.motivo}
              </p>
            )}
            {/* EL TEXTO DE LA RAZA, CON FORMATO (revisión del
                2026-11-30, §1). Antes era un `<pre>` de 12 píxeles:
                monoespaciado, con las marcas de Markdown crudas y con el
                encabezado del documento entero por delante —el backend
                ahora devuelve solo la sección de la raza—.

                SE RECORTA Y SE EXPANDE: la sección de algunas razas son
                dos pantallas de texto, y lo que el médico necesita de un
                vistazo son las primeras líneas. */}
            <div
              className={[
                "mt-2 rounded-lg bg-background p-3",
                razaExpandida ? "" : "max-h-48 overflow-hidden",
              ].join(" ")}
            >
              <TextoMarkdown>{ficha.texto}</TextoMarkdown>
            </div>
            <button
              type="button"
              onClick={() => setRazaExpandida((v) => !v)}
              className="mt-1 text-xs font-semibold text-primary hover:underline"
            >
              {razaExpandida ? "Ver menos" : "Ver más"}
            </button>
            <p className="mt-2 text-xs text-text-muted">
              Es una recomendación al médico para orientar los chequeos preventivos, nunca una
              indicación automática.
            </p>
          </>
        ) : (
          <p className="mt-2 rounded-lg bg-background p-3 text-sm text-text-muted">
            {ficha.motivo}
          </p>
        )}
      </Card>

      {/* -------------------------------------------- Evolución */}
      <Card>
        <CardTitle>Evolución</CardTitle>
        <CardDescription>Peso y temperatura registrados en cada visita.</CardDescription>
        {pesos.length === 0 ? (
          <p className="mt-2 text-sm text-text-muted">
            Todavía no hay pesos registrados en ninguna visita.
          </p>
        ) : (
          <table className="mt-3 w-full text-left text-sm">
            <thead>
              <tr className="border-b border-black/5 text-xs uppercase text-text-muted">
                <th className="py-1">Fecha</th>
                <th className="py-1 text-right">Peso</th>
                <th className="py-1 text-right">Temperatura</th>
              </tr>
            </thead>
            <tbody>
              {puntos.map((p, i) => (
                <tr key={i} className="border-b border-black/5">
                  <td className="py-1">{fechaCorta(p.fecha, zonaHoraria)}</td>
                  <td className="py-1 text-right">{p.peso ? `${Number(p.peso)} kg` : "—"}</td>
                  <td className="py-1 text-right">
                    {p.temperatura ? `${Number(p.temperatura)} °C` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {/* Prompt 12, §5: el estado de preventivos POR TIPO —distinguiendo
          «sin registro» de «no vacunado»—, el gasto acumulado y los
          casos abiertos. Va al final del Resumen y no reemplaza nada: la
          cabecera, los problemas y la evolución ya estaban. */}
      <PreventivosYGasto pacienteId={pacienteId} />
    </div>
  );
}

// =====================================================================
// LÍNEA DE TIEMPO (y las pestañas por tipo, que son esto con el tipo fijo)
// =====================================================================

/**
 * ÍCONO Y COLOR DE CADA TIPO DE EVENTO — pedido del 11 de diciembre.
 *
 * Hasta hoy los diez tipos se dibujaban con la misma insignia gris: una
 * consulta, una vacuna y un cambio de dueño se veían igual, y encontrar
 * «la última consulta» entre los 43 eventos de Mia era leerlos todos.
 *
 * LOS COLORES NO SON NUEVOS: son los siete tokens `--color-modulo-*`
 * del 01c, los mismos que ya usan el ícono del `PageHeader` y los
 * grupos de Reportes. Un token es un color y no un módulo: que la
 * vacuna use el de «agenda» no dice nada de la agenda, dice cuál es su
 * color. Son siete tokens para diez tipos, así que tres se repiten; se
 * repiten entre tipos que nadie confunde —documento y consentimiento—,
 * nunca entre dos que vayan a aparecer pegados.
 *
 * EL ÍCONO VA BLANCO SOBRE EL CÍRCULO SÓLIDO, que es la misma
 * conclusión ya medida en `coloresDeGrupo.ts`: el color sobre su propio
 * lavado no llega al 3:1 que pide WCAG 1.4.11.
 *
 * Las clases están escritas enteras porque Tailwind lee el código como
 * texto para saber qué generar: `bg-modulo-` con el token interpolado
 * no aparece nunca escrito y esa clase no existiría.
 */
const PINTA_DEL_EVENTO: Record<
  string,
  { icono: NombreIcono; circulo: string; borde: string }
> = {
  visita: { icono: "medico", circulo: "bg-modulo-pacientes", borde: "border-modulo-pacientes" },
  vacuna: { icono: "vacuna", circulo: "bg-modulo-agenda", borde: "border-modulo-agenda" },
  desparasitacion: {
    icono: "producto",
    circulo: "bg-modulo-inventario",
    borde: "border-modulo-inventario",
  },
  receta: {
    icono: "comprobante",
    circulo: "bg-modulo-facturacion",
    borde: "border-modulo-facturacion",
  },
  // La limpieza comparte el token de «caja» con grooming: son los dos
  // procedimientos de aseo y nadie los confunde entre sí.
  limpieza_dental: {
    icono: "paciente",
    circulo: "bg-modulo-caja",
    borde: "border-modulo-caja",
  },
  laboratorio: { icono: "reportes", circulo: "bg-modulo-ia", borde: "border-modulo-ia" },
  grooming: { icono: "paciente", circulo: "bg-modulo-caja", borde: "border-modulo-caja" },
  documento: { icono: "pdf", circulo: "bg-modulo-admin", borde: "border-modulo-admin" },
  consentimiento: { icono: "check", circulo: "bg-modulo-admin", borde: "border-modulo-admin" },
  caso: { icono: "agente", circulo: "bg-modulo-ia", borde: "border-modulo-ia" },
  dueno: {
    icono: "propietario",
    circulo: "bg-modulo-facturacion",
    borde: "border-modulo-facturacion",
  },
};

const PINTA_POR_OMISION: { icono: NombreIcono; circulo: string; borde: string } = {
  icono: "info",
  circulo: "bg-modulo-admin",
  borde: "border-modulo-admin",
};

/**
 * EL AÑO DEL EVENTO, para los separadores.
 *
 * Se lee del mismo `Date` que `fechaCorta` y no del texto ISO: si la
 * fecha se dibuja «02 ene 2025», el separador tiene que decir 2025 y no
 * 2024 porque el ISO venga en UTC.
 */
function anioDelEvento(valor: string): string {
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? valor.slice(0, 4) : String(d.getFullYear());
}

function LineaDeTiempo({
  pacienteId,
  tipoFijo,
  titulo,
  conDetalle = false,
  tipoInicial = "",
}: {
  pacienteId: string;
  tipoFijo?: string;
  titulo?: string;
  /** El filtro de tipo con el que abre. Lo usa el enlace viejo a «Visitas». */
  tipoInicial?: string;
  /**
   * LISTA A LA IZQUIERDA Y DETALLE A LA DERECHA — pedido del 11 de
   * diciembre.
   *
   * Solo la pestaña «Línea de tiempo» lo usa. Las pestañas por tipo
   * siguen siendo una lista sola: en «Vacunas» no hay nada que abrir a
   * la derecha, y partir la pantalla en dos para dejar media vacía es
   * peor que no partirla.
   */
  conDetalle?: boolean;
}) {
  const toast = useToast();
  // QUIEN MIRA decide a donde lleva el clic en un caso: el medico
  // tratante a su area de trabajo, el administrador a la vista de
  // auditoria. La regla vive en `rutaDelCaso`, no aca.
  const { esAdminClinica, esMedico, user, zonaHoraria } = useAuth();
  const quienMira = { userId: user?.userId, esMedico, esAdminClinica };
  const enlaceDelCaso = (e: EventoHistoria) =>
    rutaDelCaso(
      { id: e.referencia_id, agente_id: e.caso_agente_id, medico_id: e.caso_medico_id },
      quienMira
    );
  const [eventos, setEventos] = useState<EventoHistoria[]>([]);
  const [cargando, setCargando] = useState(true);
  /** La consulta que se esta leyendo EN MODAL (solo sin panel de detalle). */
  const [consultaAbierta, setConsultaAbierta] = useState<{ id: string; fecha: string } | null>(
    null
  );
  /** El evento elegido, que es lo que se dibuja en el panel de la derecha. */
  const [elegido, setElegido] = useState<EventoHistoria | null>(null);
  const [filtros, setFiltros] = useState({ tipo: tipoInicial, desde: "", hasta: "" });
  const [busqueda, setBusqueda] = useState("");
  const [coincidencias, setCoincidencias] = useState<
    Array<{ tipo: string; fecha: string; donde: string; fragmento: string; referencia_id: string }>
  >([]);

  const tipoAplicado = tipoFijo ?? filtros.tipo;

  // EL ESTADO DEL INFORME DE CADA VISITA, en UNA sola llamada.
  //
  // El panel de publicaciones del paciente trae todas sus piezas; de
  // las de tipo `informe` sale un mapa atencion -> estado. Preguntarlo
  // visita por visita serian 43 llamadas en un expediente con
  // historia, y la lista se dibujaria a saltos.
  const [informes, setInformes] = useState<Map<string, string>>(new Map());
  const recargarPublicaciones = useCallback(() => {
    if (!conDetalle) return;
    appClienteExpedienteApi
      .panel(pacienteId)
      .then((r) => {
        const m = new Map<string, string>();
        for (const pieza of r.piezas) {
          if (pieza.tipo === "informe" && pieza.atencionId) m.set(pieza.atencionId, pieza.estado);
        }
        setInformes(m);
      })
      // Sin el modulo de la app del cliente esto responde 403, y es lo
      // esperado: no hay informes que publicar. No es un error que
      // merezca molestar a nadie.
      .catch(() => setInformes(new Map()));
  }, [pacienteId, conDetalle]);
  useEffect(() => recargarPublicaciones(), [recargarPublicaciones]);

  useEffect(() => {
    setCargando(true);
    const q: Record<string, string> = {};
    if (tipoAplicado) q.tipo = tipoAplicado;
    if (filtros.desde) q.desde = filtros.desde;
    if (filtros.hasta) q.hasta = filtros.hasta;
    expedienteApi
      .lineaDeTiempo(pacienteId, q)
      .then((r) => setEventos(r.eventos))
      .catch((err) => toast.error((err as Error).message))
      .finally(() => setCargando(false));
  }, [pacienteId, tipoAplicado, filtros.desde, filtros.hasta]);

  // AL ENTRAR SE ELIGE LA CONSULTA MÁS RECIENTE, y si el paciente no
  // tiene ninguna, el evento más reciente.
  //
  // La lista viene ordenada de lo más nuevo a lo más viejo, así que «la
  // primera visita del arreglo» ES la última consulta. Se prefiere una
  // consulta antes que el primer evento a secas porque el panel de la
  // derecha es la consulta completa: abrir en una vacuna deja medio
  // ancho con tres datos.
  //
  // Se vuelve a correr cuando cambian los eventos —o sea, al cambiar de
  // paciente o de filtro— y eso es lo que se busca: lo elegido antes
  // puede haber quedado fuera del filtro nuevo.
  useEffect(() => {
    if (!conDetalle) return;
    setElegido(eventos.find((e) => e.tipo === "visita") ?? eventos[0] ?? null);
  }, [eventos, conDetalle]);

  useEffect(() => {
    if (busqueda.trim().length < 2) {
      setCoincidencias([]);
      return;
    }
    const t = setTimeout(() => {
      expedienteApi
        .buscar(pacienteId, busqueda)
        .then((r) => setCoincidencias(r.coincidencias))
        .catch(() => setCoincidencias([]));
    }, 300);
    return () => clearTimeout(t);
  }, [pacienteId, busqueda]);

  /** Abrir una consulta: a la derecha si hay panel, en modal si no. */
  const abrirConsulta = (e: EventoHistoria): void => {
    if (conDetalle) setElegido(e);
    else setConsultaAbierta({ id: e.referencia_id, fecha: e.fecha });
  };

  /**
   * Una coincidencia del buscador lleva a su consulta.
   *
   * Antes la caja de coincidencias era un callejón: decía «vómito
   * aparece el 3 de marzo» y no había forma de ir ahí. Los tipos que
   * salen de una atención —`visita`, `adenda`, `diagnostico`— traen el
   * id de la atención en `referencia_id`.
   */
  const consultaDeLaCoincidencia = (c: {
    tipo: string;
    referencia_id: string;
  }): EventoHistoria | undefined =>
    ["visita", "adenda", "diagnostico"].includes(c.tipo)
      ? eventos.find((x) => x.tipo === "visita" && x.referencia_id === c.referencia_id)
      : undefined;

  // --- los filtros, que son los mismos de siempre --------------------
  const barraDeFiltros = (
    <>
      <div className="mt-3 grid gap-3 sm:grid-cols-4">
        {!tipoFijo && (
          <Select
            name="linea-tipo"
            label="Tipo"
            value={filtros.tipo}
            onChange={(e) => setFiltros({ ...filtros, tipo: e.target.value })}
            options={[
              { value: "", label: "Todos" },
              ...Object.entries(ETIQUETA_EVENTO).map(([v, l]) => ({ value: v, label: l })),
            ]}
          />
        )}
        <div>
          <label className="text-sm font-semibold text-text-primary">Desde</label>
          <input
            type="date"
            className="mt-1.5 w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
            value={filtros.desde}
            onChange={(e) => setFiltros({ ...filtros, desde: e.target.value })}
          />
        </div>
        <div>
          <label className="text-sm font-semibold text-text-primary">Hasta</label>
          <input
            type="date"
            className="mt-1.5 w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
            value={filtros.hasta}
            onChange={(e) => setFiltros({ ...filtros, hasta: e.target.value })}
          />
        </div>
        <Input
          name="linea-busqueda"
          label="Buscar en la historia"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="vómito, carprofeno…"
        />
      </div>

      {coincidencias.length > 0 && (
        <div className="mt-3 rounded-lg border border-accent/30 bg-accent/5 p-3">
          <p className="text-sm font-semibold text-text-primary">
            {plural(coincidencias.length, "coincidencia", "coincidencias")} de «{busqueda}» en toda
            la historia
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {coincidencias.map((c, i) => {
              const consulta = consultaDeLaCoincidencia(c);
              return (
                <li key={i}>
                  <span className="text-xs uppercase text-text-muted">
                    {fechaCorta(c.fecha, zonaHoraria)} · {c.donde}
                  </span>
                  {consulta ? (
                    <button
                      type="button"
                      onClick={() => abrirConsulta(consulta)}
                      className="block w-full text-left text-primary hover:underline"
                    >
                      {c.fragmento}
                    </button>
                  ) : (
                    <span className="block">{c.fragmento}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );

  // --- la lista ------------------------------------------------------
  const lista = cargando ? (
    <LoadingState forma="lineas" cantidad={5} />
  ) : eventos.length === 0 ? (
    <p className="mt-4 text-sm text-text-muted">
      Nada registrado{tipoFijo ? " de este tipo" : ""} en ese período.
    </p>
  ) : (
    <ol className="mt-4 space-y-2">
      {eventos.map((e, i) => {
        const pinta = PINTA_DEL_EVENTO[e.tipo] ?? PINTA_POR_OMISION;
        const anio = anioDelEvento(e.fecha);
        const abreAnio = i === 0 || anioDelEvento(eventos[i - 1].fecha) !== anio;
        const seleccionado =
          conDetalle && elegido?.tipo === e.tipo && elegido?.referencia_id === e.referencia_id;
        const marcaDeOrigen = etiquetaDeOrigen(e.origen_sistema, user?.esDemostracion);
        const ruta = e.tipo === "caso" ? enlaceDelCaso(e) : null;

        const cuerpo = (
          <div className="flex gap-3">
            <span
              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white ${pinta.circulo}`}
            >
              <Icono nombre={pinta.icono} tamano={14} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-sm font-semibold text-text-primary">{e.titulo}</span>
                {/* EN ATENCIÓN EN CURSO (11 de diciembre). Lo que se
                    registra dentro de una atención abierta ya se ve
                    acá, y se ve que todavía no es definitivo: la
                    próxima dosis y los avisos se fijan al cerrar, y si
                    la atención se descarta esto desaparece solo. */}
                {e.en_atencion_en_curso && (
                  <Badge
                    variant="warning"
                    title="Registrado en una atención que sigue abierta. Queda definitivo al cerrarla."
                  >
                    en atención en curso
                  </Badge>
                )}
                {/* EL INFORME DE ESTA VISITA, en chico. Un punto no
                    alcanza: «publicado» y «retenido» son decisiones
                    distintas y la de retener alguien la tomo a
                    proposito. */}
                {e.tipo === "visita" && informes.has(e.referencia_id) && (
                  <Badge
                    variant={informes.get(e.referencia_id) === "publicado" ? "success" : "warning"}
                    title="Estado del informe que ve el dueno en la app."
                  >
                    {informes.get(e.referencia_id) === "publicado" ? "informe publicado" : "informe retenido"}
                  </Badge>
                )}
                {marcaDeOrigen && <Badge variant="info">{marcaDeOrigen}</Badge>}
                {/* HISTÓRICO: lo cargó alguien de la cartilla del
                    cliente, no se aplicó acá. Una vacuna que la clínica
                    puso y una que el cliente dice que le pusieron en
                    otro lado no valen lo mismo para quien lee el
                    expediente. */}
                {e.historico && (
                  <Badge
                    variant="info"
                    title="Cargado de la cartilla; no se aplicó en esta clínica."
                  >
                    histórico
                  </Badge>
                )}
              </div>
              <p className="mt-0.5 text-xs text-text-muted">
                {ETIQUETA_EVENTO[e.tipo] ?? e.tipo} · {fechaCorta(e.fecha, zonaHoraria)}
                {e.medico ? ` · ${e.medico}` : ""}
              </p>
              {/* UNA O DOS LÍNEAS DEL DETALLE, no la nota entera: en una
                  columna del 40 % una nota de Digital Vet de 2 000
                  caracteres se come la lista. El recorte es visual
                  —`line-clamp`— y no corta el dato: el texto completo
                  está a la derecha. */}
              {e.detalle && (
                <p className="mt-1 line-clamp-2 text-sm text-text-muted">{e.detalle}</p>
              )}
              {e.diagnostico && (
                <p className="mt-1 line-clamp-2 text-sm text-text-primary">
                  <span className="font-semibold text-text-muted">Dx:</span> {e.diagnostico}
                </p>
              )}
            </div>
          </div>
        );

        const claseDeFila = `w-full rounded-lg border-l-4 py-2 pl-3 pr-2 text-left hover:bg-black/5 ${pinta.borde}`;

        return (
          // `data-tipo` existe para la verificacion: sin el, leer de
          // que tipo es cada fila obliga a parsear el texto, y el
          // verificador termino contando 18 tipos donde hay 7.
          <li key={`${e.tipo}-${e.referencia_id}`} data-tipo={e.tipo}>
            {abreAnio && (
              <p
                className={`${
                  i === 0 ? "" : "mt-4"
                } mb-2 border-b border-black/10 pb-1 text-xs font-bold uppercase tracking-wide text-text-muted`}
              >
                {anio}
              </p>
            )}
            {/* TRES CLASES DE EVENTO, TRES COMPORTAMIENTOS.
                · la consulta se abre —a la derecha, o en modal cuando
                  esta lista va sola—;
                · el caso lleva a donde esa persona lo trabaja, y
                  `rutaDelCaso` es quien lo decide;
                · el resto solo se puede elegir cuando hay panel al lado;
                  sin panel no es un botón, porque un control que no
                  hace nada es peor que un texto. */}
            {e.tipo === "visita" ? (
              <button
                type="button"
                onClick={() => abrirConsulta(e)}
                aria-current={seleccionado ? "true" : undefined}
                className={`${claseDeFila} ${
                  seleccionado ? "bg-black/5 ring-2 ring-accent/40" : ""
                }`}
              >
                {cuerpo}
              </button>
            ) : ruta ? (
              <Link
                to={ruta}
                title={tituloDelEnlaceAlCaso(
                  {
                    id: e.referencia_id,
                    agente_id: e.caso_agente_id,
                    medico_id: e.caso_medico_id,
                  },
                  quienMira
                )}
                className={`block rounded-lg border-l-4 py-2 pl-3 pr-2 hover:bg-black/5 ${pinta.borde}`}
              >
                {cuerpo}
              </Link>
            ) : conDetalle ? (
              <button
                type="button"
                onClick={() => setElegido(e)}
                aria-current={seleccionado ? "true" : undefined}
                className={`${claseDeFila} ${
                  seleccionado ? "bg-black/5 ring-2 ring-accent/40" : ""
                }`}
              >
                {cuerpo}
              </button>
            ) : (
              <div className={`rounded-lg border-l-4 py-2 pl-3 pr-2 ${pinta.borde}`}>{cuerpo}</div>
            )}
          </li>
        );
      })}
    </ol>
  );

  // --- el panel de la derecha ----------------------------------------
  const detalle = ((): JSX.Element => {
    if (cargando) return <LoadingState forma="lineas" cantidad={6} />;
    if (!elegido) {
      return (
        <Card>
          <CardTitle>Nada que leer todavía</CardTitle>
          <CardDescription>Este paciente no tiene eventos en el período elegido.</CardDescription>
        </Card>
      );
    }
    if (elegido.tipo === "visita") {
      // LA CLAVE ES LA ATENCIÓN: al cambiar de consulta el panel se
      // vuelve a montar entero. Sin esto, una adenda a medio escribir
      // pasaría de una consulta a otra.
      return (
        <>
          <PanelConsultaCerrada
            key={elegido.referencia_id}
            atencionId={elegido.referencia_id}
            esMedico={esMedico}
            completaPorDefecto
          />
          {/* LO QUE EL DUENO VE DE ESTA VISITA, pegado a la visita.
              Antes vivia en la pestana «Visitas», que era esta misma
              lista filtrada: el bloque estaba a dos clics de la
              consulta a la que pertenece. */}
          <InformeDeLaVisita
            key={`informe-${elegido.referencia_id}`}
            atencionId={elegido.referencia_id}
            onCambio={() => recargarPublicaciones()}
          />
        </>
      );
    }
    // LOS DEMÁS TIPOS NO TIENEN PANTALLA DE LECTURA, y decirlo es mejor
    // que dejar el lado derecho en blanco: se muestra lo que el evento
    // sí tiene y dónde está el registro completo.
    const pinta = PINTA_DEL_EVENTO[elegido.tipo] ?? PINTA_POR_OMISION;
    const marcaDeOrigen = etiquetaDeOrigen(elegido.origen_sistema, user?.esDemostracion);
    return (
      <Card>
        <div className="flex items-center gap-3">
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white ${pinta.circulo}`}
          >
            <Icono nombre={pinta.icono} tamano={20} />
          </span>
          <div>
            <CardTitle>{elegido.titulo}</CardTitle>
            <CardDescription>
              {ETIQUETA_EVENTO[elegido.tipo] ?? elegido.tipo} · {fechaCorta(elegido.fecha, zonaHoraria)}
              {elegido.medico ? ` · ${elegido.medico}` : ""}
            </CardDescription>
          </div>
        </div>
        {marcaDeOrigen && (
          <p className="mt-2 text-xs text-text-muted">
            Importado de <span className="font-semibold">{marcaDeOrigen}</span>
          </p>
        )}
        {elegido.detalle && <p className="mt-3 text-sm text-text-primary">{elegido.detalle}</p>}
        {elegido.diagnostico && (
          <p className="mt-2 text-sm text-text-primary">
            <span className="font-semibold text-text-muted">Dx:</span> {elegido.diagnostico}
          </p>
        )}
        <p className="mt-3 text-xs text-text-muted">
          El registro completo está en la pestaña «{ETIQUETA_EVENTO[elegido.tipo] ?? elegido.tipo}».
        </p>
      </Card>
    );
  })();

  // --- la pantalla ---------------------------------------------------
  if (conDetalle) {
    return (
      <div className="space-y-4">
        <Card>
          <CardTitle>{titulo ?? "Línea de tiempo"}</CardTitle>
          <CardDescription>
            Todo lo que le pasó al paciente, de lo más reciente a lo más antiguo. Elegí un evento
            para leerlo completo al lado.
          </CardDescription>
          {barraDeFiltros}
        </Card>

        {/* 40 / 60, Y EL DETALLE DEBAJO EN PANTALLA ANGOSTA.
            `2fr / 3fr` es el 40 % pedido. Abajo de `lg` la grilla es de
            una sola columna, y el orden del DOM —primero la lista,
            después el detalle— ya deja el detalle debajo sin `order` ni
            nada. */}
        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start">
          <Card className="lg:max-h-[75vh] lg:overflow-y-auto">
            <p className="text-xs font-bold uppercase tracking-wide text-text-muted">
              {cargando ? "Cargando…" : plural(eventos.length, "evento", "eventos")}
            </p>
            {lista}
          </Card>
          <div>{detalle}</div>
        </div>
      </div>
    );
  }

  return (
    <Card>
      <CardTitle>{titulo ?? "Línea de tiempo"}</CardTitle>
      <CardDescription>
        {tipoFijo
          ? "Es la línea de tiempo del paciente filtrada por este tipo: una sola implementación, para que todas las pestañas ordenen y fechen igual."
          : "Todo lo que le pasó al paciente, de lo más reciente a lo más antiguo."}
      </CardDescription>

      {barraDeFiltros}
      {lista}

      {/* LA CONSULTA, PARA LEERLA. El panel es el mismo que se dibuja en
          la pestana de la atencion cuando esta cerrada: el resumen, el
          PDF y la adenda. Acá sigue siendo un modal porque esta lista
          va sola, sin lado derecho donde ponerlo. */}
      <Modal
        open={consultaAbierta !== null}
        onClose={() => setConsultaAbierta(null)}
        title={`La consulta del ${consultaAbierta ? fechaCorta(consultaAbierta.fecha, zonaHoraria) : ""}`}
        ancho="xl"
      >
        {consultaAbierta && (
          <PanelConsultaCerrada atencionId={consultaAbierta.id} esMedico={esMedico} />
        )}
      </Modal>
    </Card>
  );
}

// =====================================================================
// LABORATORIO
// =====================================================================
/**
 * LOS ESTUDIOS DE IMÁGENES, en «Imágenes y documentos».
 *
 * Un ultrasonido o una radiografía se cargan por la misma puerta que un
 * hemograma —para quien registra es lo mismo: un estudio con su
 * archivo— pero no se leen igual: no tienen analitos, no tienen rangos
 * y lo que importa es el informe y las imágenes. Mostrarlos en la
 * pestaña de laboratorio los dejaba con una tabla vacía y los contaba
 * como «resultado sin revisar» para siempre.
 *
 * Quién es imagen lo decide la base, no esta pantalla: así corregir el
 * tipo de un estudio lo mueve de pestaña solo.
 */
function EstudiosDeImagenes({
  pacienteId,
  onCambio,
}: {
  pacienteId: string;
  onCambio: () => void;
}) {
  const { zonaHoraria } = useAuth();
  const toast = useToast();
  const [estudios, setEstudios] = useState<EstudioLab[]>([]);
  const [corrigiendo, setCorrigiendo] = useState<EstudioLab | null>(null);

  const recargar = () => {
    expedienteApi
      .laboratorio(pacienteId)
      .then((r) => setEstudios(r.estudios.filter((e) => e.es_imagen)))
      .catch(() => setEstudios([]));
  };
  useEffect(recargar, [pacienteId]);

  const abrir = async (archivoId: string, nombre: string) => {
    try {
      const { blob } = await apiFetchFile(`/archivos/${archivoId}`, { token: getStoredToken() });
      guardarComoArchivo(blob, nombre);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  if (estudios.length === 0) return null;

  return (
    <div className="space-y-3">
      <h4 className="text-xs font-bold uppercase tracking-wide text-text-muted">
        Estudios de imágenes
      </h4>
      <ModalEditarEstudio
        estudio={corrigiendo}
        onCerrar={() => setCorrigiendo(null)}
        onGuardado={() => {
          recargar();
          onCambio();
        }}
      />
      {estudios.map((e) => (
        <Card key={e.id}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle>{e.tipo_estudio}</CardTitle>
              <p className="text-xs text-text-muted">
                {e.fecha_muestra
                  ? `del ${fechaCorta(e.fecha_muestra, zonaHoraria)}`
                  : fechaCorta(e.fecha_resultado ?? e.fecha_solicitud, zonaHoraria)}
                {e.es_externo ? ` · externo${e.laboratorio ? `: ${e.laboratorio}` : ""}` : " · interno"}
                {e.solicitado_por_nombre ? ` · pedido por ${e.solicitado_por_nombre}` : ""}
              </p>
            </div>
            {!e.anulado_en && (
              <Button variant="ghost" onClick={() => setCorrigiendo(e)}>
                Corregir
              </Button>
            )}
          </div>
          {e.anulado_en && (
            <p className="mt-2 rounded-lg bg-error/10 p-2 text-xs text-text-muted">
              Anulado{e.anulado_por_nombre ? ` por ${e.anulado_por_nombre}` : ""} el{" "}
              {fechaCorta(e.anulado_en, zonaHoraria)}
              {e.anulacion_motivo ? `: ${e.anulacion_motivo}` : ""}.
            </p>
          )}
          {e.observaciones && <p className="mt-2 text-sm text-text-muted">{e.observaciones}</p>}
          {e.adjuntos?.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2 border-t border-black/5 pt-3">
              {e.adjuntos.map((a) => (
                <Chip key={a.id} onClick={() => void abrir(a.id, a.nombre_archivo)}>
                  <Icono nombre={a.tipo === "imagen" ? "paciente" : "pdf"} tamano={14} />
                  {a.nombre_archivo}
                </Chip>
              ))}
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}

function Laboratorio({
  pacienteId,
  esMedico,
  onCambio,
}: {
  pacienteId: string;
  esMedico: boolean;
  onCambio: () => void;
}) {
  const { zonaHoraria } = useAuth();
  const toast = useToast();
  const [estudios, setEstudios] = useState<EstudioLab[]>([]);
  const [analitos, setAnalitos] = useState<
    Array<{ codigo: string; nombre: string; unidad: string; mediciones: number }>
  >([]);
  const [cargando, setCargando] = useState(true);
  const [tendencia, setTendencia] = useState<Tendencia | null>(null);
  const [registrando, setRegistrando] = useState(false);
  const [cerrando, setCerrando] = useState<EstudioLab | null>(null);
  /** El estudio cuyo informe se está leyendo (prompt 07e, §1). */
  const [leyendoInforme, setLeyendoInforme] = useState<string | null>(null);
  /** El estudio que se está corrigiendo (puntos del 2026-12-08). */
  const [corrigiendo, setCorrigiendo] = useState<EstudioLab | null>(null);

  const recargar = () => {
    setCargando(true);
    expedienteApi
      .laboratorio(pacienteId)
      .then((r) => {
        setEstudios(r.estudios);
        setAnalitos(r.analitos);
      })
      .catch((err) => toast.error((err as Error).message))
      .finally(() => setCargando(false));
  };

  useEffect(recargar, [pacienteId]);

  const verTendencia = async (codigo: string) => {
    try {
      setTendencia(await expedienteApi.tendencia(pacienteId, codigo));
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  // El adjunto se baja por el endpoint autenticado, igual que el de un
  // caso: nunca por una URL directa al almacenamiento, que no tiene
  // sesion ni chequeo de clinica.
  /*
   * UN ULTRASONIDO NO ES UN LABORATORIO y esta pestaña no es su lugar:
   * no tiene analitos, no tiene rangos y lo que importa es el informe.
   * Quién es imagen lo decide la base (`exp_es_estudio_de_imagen`), en
   * un solo lugar, para que corregir el tipo mueva el estudio de
   * pestaña sin que esta pantalla tenga su propia lista de palabras.
   */
  const deLaboratorio = estudios.filter((e) => !e.es_imagen);

  const abrirAdjunto = async (archivoId: string, nombre: string) => {
    try {
      const { blob } = await apiFetchFile(`/archivos/${archivoId}`, { token: getStoredToken() });
      guardarComoArchivo(blob, nombre);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const marcarVisto = async (id: string) => {
    try {
      await expedienteApi.marcarVisto(id);
      recargar();
      onCambio();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      {/* REGISTRAR LABORATORIO es la accion principal (anexo 07-03, A6):
          el caso normal es que el estudio YA SE HIZO y lo que falta es
          dejar su resultado. El formulario de tres campos que habia aca
          solo sabia crear una orden. */}
      {esMedico && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Laboratorio</CardTitle>
              <CardDescription>
                Registre un estudio ya realizado con su archivo, o dejelo pendiente si el resultado
                todavia no llego. Tambien entra lo que el cliente trae de otra clinica.
              </CardDescription>
            </div>
            <Button onClick={() => setRegistrando(true)}>+ Registrar laboratorio</Button>
          </div>
        </Card>
      )}

      <ModalLaboratorio
        abierto={registrando}
        pacienteId={pacienteId}
        onCerrar={() => setRegistrando(false)}
        onRegistrado={() => {
          recargar();
          onCambio();
        }}
        // ARCHIVO → REVISIÓN, de corrido (§1): el estudio queda
        // registrado con su informe y la revisión se abre sola, leyendo
        // el archivo que acaba de subir.
        onLeerInforme={(estudioId) => setLeyendoInforme(estudioId)}
      />

      {/* LA VISTA ANALÍTICA (§7 de los ajustes del 2026-11-30) reemplaza
          a la tarjeta «Tendencias», que era un botón por analito y
          mostraba una serie a la vez. Para saber si la creatinina venía
          subiendo había que acordarse de que ese botón existía. */}
      <AnaliticaDeAnalitos pacienteId={pacienteId} />

      <ModalEditarEstudio
        estudio={corrigiendo}
        onCerrar={() => setCorrigiendo(null)}
        onGuardado={() => {
          recargar();
          onCambio();
        }}
      />

      {cargando ? (
        <LoadingState forma="tarjetas" cantidad={2} />
      ) : deLaboratorio.length === 0 ? (
        <Card>
          <p className="text-sm text-text-muted">
            Sin estudios de laboratorio.
            {estudios.some((e) => e.es_imagen)
              ? " Los ultrasonidos y radiografías están en «Imágenes y documentos»."
              : ""}
          </p>
        </Card>
      ) : (
        deLaboratorio.map((e) => (
          <Card key={e.id}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle>{e.tipo_estudio}</CardTitle>
                <p className="text-xs text-text-muted">
                  {e.fecha_muestra
                    ? `muestra del ${fechaCorta(e.fecha_muestra, zonaHoraria)}`
                    : fechaCorta(e.fecha_resultado ?? e.fecha_solicitud, zonaHoraria)}
                  {e.es_externo ? ` · externo${e.laboratorio ? `: ${e.laboratorio}` : ""}` : " · interno"}
                  {e.solicitado_por_nombre ? ` · pedido por ${e.solicitado_por_nombre}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {/* LOS PENDIENTES SE DISTINGUEN A SIMPLE VISTA, y con el
                    nombre que entiende el medico: «solicitado» es el
                    valor de la base, no lo que se dice en una clinica
                    (anexo 07-03, A6). */}
                <Badge
                  variant={
                    e.estado === "resultado_recibido"
                      ? e.visto_en
                        ? "success"
                        : "warning"
                      : e.estado === "cancelado"
                        ? "neutral"
                        : "info"
                  }
                  dot
                >
                  {e.estado === "resultado_recibido"
                    ? e.visto_en
                      ? "con resultado"
                      : "resultado sin revisar"
                    : e.estado === "cancelado"
                      ? "cancelado"
                      : "pendiente de resultado"}
                </Badge>
                {esMedico && e.estado === "solicitado" && (
                  <Button variant="secondary" onClick={() => setCerrando(e)}>
                    Cargar el resultado
                  </Button>
                )}
                {/* LEER EL INFORME (prompt 07e, §1). Se ofrece siempre
                    que el médico pueda cargar resultados: un estudio con
                    resultados puede recibir un informe corregido, y
                    volver a leerlo reemplaza los valores en vez de
                    duplicarlos (lo resuelve `cargarResultados`). */}
                {esMedico && e.estado !== "cancelado" && (
                  <Button variant="ghost" onClick={() => setLeyendoInforme(e.id)}>
                    Leer el informe
                  </Button>
                )}
                {/* CORREGIR (puntos del 2026-12-08). Se ofrece a
                    cualquiera que entre acá y el backend decide si
                    puede: el médico que lo cargó o un administrador.
                    Un estudio anulado ya no se corrige. */}
                {!e.anulado_en && (
                  <Button variant="ghost" onClick={() => setCorrigiendo(e)}>
                    Corregir
                  </Button>
                )}
                {esMedico && e.estado === "resultado_recibido" && !e.visto_en && !e.anulado_en && (
                  <Button variant="secondary" onClick={() => marcarVisto(e.id)}>
                    Marcar visto
                  </Button>
                )}
              </div>
            </div>

            {e.resultados.length > 0 && (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[480px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-black/5 text-xs uppercase text-text-muted">
                      <th className="py-1">Analito</th>
                      <th className="py-1 text-right">Valor</th>
                      <th className="py-1">Unidad</th>
                      <th className="py-1">Referencia</th>
                      <th className="py-1" />
                    </tr>
                  </thead>
                  <tbody>
                    {e.resultados.map((r, i) => (
                      <tr key={i} className="border-b border-black/5">
                        <td className="py-1">{r.analito}</td>
                        <td className="py-1 text-right font-medium">
                          {r.valor ?? r.valor_texto}
                        </td>
                        <td className="py-1 text-xs text-text-muted">{r.unidad ?? "—"}</td>
                        <td className="py-1 text-xs text-text-muted">
                          {r.ref_min !== null || r.ref_max !== null
                            ? `${r.ref_min ?? "—"}–${r.ref_max ?? "—"}`
                            : "sin rango"}
                        </td>
                        <td className="py-1">
                          {/* «ALTERADO» TAMBIÉN SE PINTA (migración 213).
                              Es la bandera de un cualitativo fuera de su
                              valor normal —un cultivo positivo— y antes
                              no entraba en esta condición: la fila se
                              veía igual que un resultado normal. */}
                          {r.bandera === "alto" ||
                          r.bandera === "bajo" ||
                          r.bandera === "alterado" ? (
                            <Badge variant="error">{r.bandera}</Badge>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {/* EL ANÁLISIS CON IA (prompt 07e, §2). Solo con resultados
                cargados: interpretar un estudio vacío no tiene qué
                interpretar, y el panel lo diría después de cobrar la
                llamada. */}
            {e.resultados.length > 0 && <InterpretacionLabPanel estudioId={e.id} />}

            {/* ANULADO: la tarjeta queda, con el motivo a la vista. Si
                no se dijera por qué, la fila sería un dato sin explicar
                en medio de la historia clínica. */}
            {e.anulado_en && (
              <p className="mt-2 rounded-lg bg-error/10 p-2 text-xs text-text-muted">
                Anulado{e.anulado_por_nombre ? ` por ${e.anulado_por_nombre}` : ""} el{" "}
                {fechaCorta(e.anulado_en, zonaHoraria)}
                {e.anulacion_motivo ? `: ${e.anulacion_motivo}` : ""}. No cuenta como pendiente de
                revisar.
              </p>
            )}

            {e.observaciones && (
              <p className="mt-2 text-sm text-text-muted">{e.observaciones}</p>
            )}

            {/* LOS ARCHIVOS DEL RESULTADO (anexo 07-03, A6). Se abren con
                el mismo descargador autenticado que los adjuntos de un
                caso: nunca una URL directa al almacenamiento. */}
            {e.adjuntos?.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2 border-t border-black/5 pt-3">
                {e.adjuntos.map((a) => (
                  <Chip key={a.id} onClick={() => void abrirAdjunto(a.id, a.nombre_archivo)}>
                    <Icono nombre={a.tipo === "imagen" ? "paciente" : "pdf"} tamano={14} />
                    {a.nombre_archivo}
                  </Chip>
                ))}
              </div>
            )}
          </Card>
        ))
      )}

      {/* CERRAR UN PENDIENTE: el mismo estudio gana su resultado, no se
          crea otro registro. */}
      {cerrando && (
        <ModalCerrarPendiente
          estudio={cerrando}
          onCerrar={() => setCerrando(null)}
          onListo={() => {
            recargar();
            onCambio();
          }}
        />
      )}

      {/* LEER EL INFORME (prompt 07e, §1): propone los valores y el
          médico confirma. Nada se guarda hasta entonces. */}
      {leyendoInforme && (
        <LecturaDeInformeLab
          abierto
          estudioId={leyendoInforme}
          onCerrar={() => setLeyendoInforme(null)}
          onCargado={() => {
            recargar();
            onCambio();
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// «Ya llegó el resultado» — anexo 07-03, A6.
//
// No crea un estudio nuevo: cierra el que ya estaba pendiente, con su
// fecha de muestra, su comentario y sus archivos.
// ---------------------------------------------------------------------
function ModalCerrarPendiente({
  estudio,
  onCerrar,
  onListo,
}: {
  estudio: EstudioLab;
  onCerrar: () => void;
  onListo: () => void;
}) {
  const toast = useToast();
  const [fechaMuestra, setFechaMuestra] = useState(fechaHoyEnZona(undefined));
  const [observaciones, setObservaciones] = useState(estudio.observaciones ?? "");
  const [archivos, setArchivos] = useState<File[]>([]);
  const [ocupado, setOcupado] = useState(false);

  const guardar = async () => {
    setOcupado(true);
    try {
      await atencionApi.cerrarPendienteConResultado(estudio.id, {
        fechaMuestra,
        observaciones: observaciones || null,
      });
      let fallados = 0;
      for (const archivo of archivos) {
        try {
          await atencionApi.adjuntarAlEstudio(estudio.id, archivo);
        } catch {
          fallados++;
        }
      }
      if (fallados > 0) {
        toast.error(`El resultado quedó cargado, pero ${fallados} archivo(s) no se subieron.`);
      } else {
        toast.exito("Resultado cargado.");
      }
      onListo();
      onCerrar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Modal
      open
      onClose={onCerrar}
      title={`Resultado de ${estudio.tipo_estudio}`}
      description="Se cierra el estudio que estaba pendiente. No se crea otro."
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onCerrar} disabled={ocupado}>
            Cancelar
          </Button>
          <Button onClick={() => void guardar()} disabled={ocupado}>
            {ocupado ? "Guardando…" : "Cargar el resultado"}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <Input
          label="Fecha de la toma de la muestra"
          type="date"
          value={fechaMuestra}
          onChange={(e) => setFechaMuestra(e.target.value)}
        />
        <div>
          <span className="mb-1 block text-sm font-semibold text-text-primary">
            Resultado (PDF o foto)
          </span>
          <input
            type="file"
            multiple
            accept=".pdf,.jpg,.jpeg,.png,.webp"
            onChange={(e) => setArchivos(Array.from(e.target.files ?? []))}
            className="block w-full text-sm text-text-muted file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-sobre-primary"
          />
        </div>
        <Input
          label="Comentario o interpretación"
          value={observaciones}
          onChange={(e) => setObservaciones(e.target.value)}
        />
      </div>
    </Modal>
  );
}

// =====================================================================
// GROOMING
// =====================================================================
function Grooming({
  pacienteId,
  esMedico,
  onCambio,
}: {
  pacienteId: string;
  esMedico: boolean;
  onCambio: () => void;
}) {
  const { zonaHoraria } = useAuth();
  const toast = useToast();
  const [registros, setRegistros] = useState<GroomingRegistro[]>([]);
  const [cargando, setCargando] = useState(true);
  const [registrando, setRegistrando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [nuevo, setNuevo] = useState({
    tipoCorte: "",
    comportamiento: "tranquilo",
    observaciones: "",
    servicio: "Baño y corte",
    hallazgoTipo: "",
    hallazgoDescripcion: "",
  });

  const recargar = () => {
    setCargando(true);
    expedienteApi
      .grooming(pacienteId)
      .then((r) => setRegistros(r.grooming))
      .catch((err) => toast.error((err as Error).message))
      .finally(() => setCargando(false));
  };

  useEffect(recargar, [pacienteId]);

  const registrar = async () => {
    setOcupado(true);
    try {
      const r = await expedienteApi.registrarGrooming(pacienteId, {
        tipoCorte: nuevo.tipoCorte.trim() || undefined,
        comportamiento: nuevo.comportamiento,
        observaciones: nuevo.observaciones.trim() || undefined,
        servicios: nuevo.servicio.trim() ? [{ descripcion: nuevo.servicio.trim() }] : [],
        hallazgos:
          nuevo.hallazgoTipo && nuevo.hallazgoDescripcion.trim()
            ? [{ tipo: nuevo.hallazgoTipo, descripcion: nuevo.hallazgoDescripcion.trim() }]
            : [],
      });
      toast.exito(
        r.hallazgos > 0
          ? "Grooming registrado. El hallazgo queda en las alertas del paciente y avisa al médico."
          : "Grooming registrado."
      );
      setRegistrando(false);
      setNuevo({
        tipoCorte: "",
        comportamiento: "tranquilo",
        observaciones: "",
        servicio: "Baño y corte",
        hallazgoTipo: "",
        hallazgoDescripcion: "",
      });
      recargar();
      onCambio();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const atender = async (hallazgoId: string) => {
    try {
      await expedienteApi.atenderHallazgo(hallazgoId);
      toast.exito("Hallazgo revisado: sale de las alertas.");
      recargar();
      onCambio();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-text-muted">
          El groomer es quien toca al animal entero cada mes: lo que encuentra se marca como{" "}
          <strong>hallazgo</strong> y llega al médico.
        </p>
        <Button onClick={() => setRegistrando(true)}>
          <Icono nombre="agregar" className="mr-1 h-4 w-4" />
          Registrar grooming
        </Button>
      </div>

      {cargando ? (
        <LoadingState forma="tarjetas" cantidad={2} />
      ) : registros.length === 0 ? (
        <Card>
          <p className="text-sm text-text-muted">Sin registros de grooming.</p>
        </Card>
      ) : (
        registros.map((g) => (
          <Card key={g.id}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle>{fechaCorta(g.fecha, zonaHoraria)}</CardTitle>
                <p className="text-xs text-text-muted">
                  {[g.groomer_nombre, g.tipo_corte, g.comportamiento].filter(Boolean).join(" · ")}
                </p>
              </div>
              {g.servicios.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {g.servicios.map((s, i) => (
                    <Badge key={i} variant="neutral">
                      {s}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
            {g.observaciones && <p className="mt-2 text-sm">{g.observaciones}</p>}
            {g.hallazgos.length > 0 && (
              <ul className="mt-3 space-y-2">
                {g.hallazgos.map((h) => (
                  <li
                    key={h.id}
                    className={[
                      "rounded-lg p-2 text-sm",
                      h.atendido_en ? "bg-background" : "bg-error/10",
                    ].join(" ")}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong>{h.tipo}</strong> · {h.descripcion}
                      </span>
                      {h.atendido_en ? (
                        <Badge variant="success" dot>
                          revisado
                        </Badge>
                      ) : esMedico ? (
                        <Button variant="secondary" onClick={() => atender(h.id)}>
                          Marcar revisado
                        </Button>
                      ) : (
                        <Badge variant="warning" dot>
                          espera al médico
                        </Badge>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ))
      )}

      <Modal
        open={registrando}
        onClose={() => setRegistrando(false)}
        title="Registrar grooming"
        ancho="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRegistrando(false)}>
              Cancelar
            </Button>
            <Button disabled={ocupado} onClick={registrar}>
              Registrar
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Input
            name="groom-servicio"
            label="Servicios"
            value={nuevo.servicio}
            onChange={(e) => setNuevo({ ...nuevo, servicio: e.target.value })}
            placeholder="Baño, corte, uñas, oídos"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              name="groom-corte"
              label="Tipo de corte"
              value={nuevo.tipoCorte}
              onChange={(e) => setNuevo({ ...nuevo, tipoCorte: e.target.value })}
            />
            <Select
              name="groom-comportamiento"
              label="Comportamiento"
              value={nuevo.comportamiento}
              onChange={(e) => setNuevo({ ...nuevo, comportamiento: e.target.value })}
              options={[
                { value: "tranquilo", label: "Tranquilo" },
                { value: "nervioso", label: "Nervioso" },
                { value: "agresivo", label: "Agresivo" },
                { value: "no_coopera", label: "No coopera" },
              ]}
            />
          </div>
          <Input
            name="groom-observaciones"
            label="Observaciones"
            value={nuevo.observaciones}
            onChange={(e) => setNuevo({ ...nuevo, observaciones: e.target.value })}
          />
          <div className="rounded-lg border border-black/5 p-3">
            <p className="text-sm font-semibold text-text-primary">¿Encontraste algo?</p>
            <p className="mt-0.5 text-xs text-text-muted">
              Lo que marques acá va a la franja de alertas del paciente y queda esperando a que un
              médico lo revise. No es un diagnóstico: es lo que viste.
            </p>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <Select
                name="groom-hallazgo-tipo"
                label="Qué"
                value={nuevo.hallazgoTipo}
                onChange={(e) => setNuevo({ ...nuevo, hallazgoTipo: e.target.value })}
                options={[
                  { value: "", label: "Nada para reportar" },
                  { value: "bulto", label: "Un bulto" },
                  { value: "herida", label: "Una herida" },
                  { value: "parasitos", label: "Parásitos" },
                  { value: "otitis", label: "Oídos sucios o con olor" },
                  { value: "dermatitis", label: "Piel irritada" },
                  { value: "dolor", label: "Dolor al tocar" },
                  { value: "dientes", label: "Dientes o encías" },
                  { value: "otro", label: "Otra cosa" },
                ]}
              />
              <Input
                name="groom-hallazgo-desc"
                label="Dónde y cómo"
                value={nuevo.hallazgoDescripcion}
                onChange={(e) => setNuevo({ ...nuevo, hallazgoDescripcion: e.target.value })}
                placeholder="Bulto de 1 cm en el flanco derecho"
              />
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

// =====================================================================
// CONSENTIMIENTOS
// =====================================================================
function Consentimientos({
  pacienteId,
  onCambio,
}: {
  pacienteId: string;
  onCambio: () => void;
}) {
  const { zonaHoraria } = useAuth();
  const toast = useToast();
  const [firmados, setFirmados] = useState<
    Array<{
      id: string;
      titulo: string;
      firmante_nombre: string;
      firmado_en: string;
      testigo: string | null;
      /** false en los firmados antes del arreglo del 2026-11-27. */
      firma_valida: boolean;
      firma_invalida_motivo: string | null;
      firmado_a_distancia: boolean;
      firmante_relacion: string | null;
      verificable: boolean;
    }>
  >([]);
  const [plantillas, setPlantillas] = useState<
    Array<{ id: string; tipo: string; titulo: string; activo: boolean }>
  >([]);
  const [firmando, setFirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [elegida, setElegida] = useState("");
  const [procedimiento, setProcedimiento] = useState("");
  const [preparado, setPreparado] = useState<{
    titulo: string;
    texto: string;
    firmanteSugerido: string;
    identificacion: string | null;
  } | null>(null);
  const [firmante, setFirmante] = useState({ nombre: "", identificacion: "" });
  // LA FIRMA REAL, en data URL. Antes era un booleano `firmaTrazada` y
  // el PNG era una constante: el booleano decía «ya firmó» y lo que se
  // guardaba era siempre la misma imagen vacía.
  const [firmaPng, setFirmaPng] = useState<string | null>(null);
  const [relacion, setRelacion] = useState<"propietario" | "autorizado">("propietario");
  const [autorizadoPor, setAutorizadoPor] = useState("");
  const [enviandoEnlace, setEnviandoEnlace] = useState(false);

  const recargar = () => {
    expedienteApi
      .consentimientos(pacienteId)
      .then((r) => setFirmados(r.consentimientos))
      .catch(() => setFirmados([]));
    expedienteApi
      .plantillasConsentimiento()
      .then((r) => setPlantillas(r.plantillas.filter((p) => p.activo)))
      .catch(() => setPlantillas([]));
  };

  useEffect(recargar, [pacienteId]);

  const sembrar = async () => {
    try {
      const r = await expedienteApi.sembrarPlantillasBase();
      toast.exito(
        r.creadas > 0
          ? `${plural(r.creadas, "plantilla creada", "plantillas creadas")}. Son un punto de partida: el texto es de la clínica y se edita.`
          : "Las plantillas base ya estaban."
      );
      recargar();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const preparar = async (plantillaId: string) => {
    setElegida(plantillaId);
    if (!plantillaId) {
      setPreparado(null);
      return;
    }
    try {
      const p = await expedienteApi.prepararConsentimiento(pacienteId, plantillaId, procedimiento);
      setPreparado(p);
      setFirmante({ nombre: p.firmanteSugerido, identificacion: p.identificacion ?? "" });
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const pedirADistancia = async () => {
    if (!preparado) return;
    setEnviandoEnlace(true);
    try {
      const r = await expedienteApi.firmaADistancia(pacienteId, {
        plantillaId: elegida || undefined,
        titulo: preparado.titulo,
        texto: preparado.texto,
      });
      toast.exito(
        `Enlace enviado por ${r.canal === "whatsapp" ? "WhatsApp" : "correo"} a ${r.destino}. ` +
          "Sirve una sola vez y vence en 48 horas."
      );
      setFirmando(false);
      setPreparado(null);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setEnviandoEnlace(false);
    }
  };

  const firmar = async () => {
    if (!preparado) return;
    setOcupado(true);
    try {
      // EL TRAZO QUE DIBUJÓ EL CLIENTE, no una imagen fija. El
      // dispositivo, la IP, la hora y el testigo los pone el servidor:
      // si viajaran desde acá, serían cuatro datos que el navegador
      // puede inventar.
      if (!firmaPng) {
        toast.error("Falta la firma del cliente.");
        return;
      }
      const r = await expedienteApi.firmarConsentimiento(pacienteId, {
        plantillaId: elegida,
        titulo: preparado.titulo,
        texto: preparado.texto,
        firmanteNombre: firmante.nombre,
        firmanteIdentificacion: firmante.identificacion || undefined,
        firmaPng,
        relacion,
        autorizadoPor: relacion === "autorizado" ? autorizadoPor : undefined,
      });
      toast.exito(
        r.envio?.enviado
          ? "Firmado. Queda en el expediente y se le mandó el PDF al cliente."
          : `Firmado. Queda en el expediente.${r.envio?.motivo ? ` No se le pudo mandar el PDF: ${r.envio.motivo}` : ""}`
      );
      setFirmando(false);
      setPreparado(null);
      setFirmaPng(null);
      setRelacion("propietario");
      setAutorizadoPor("");
      recargar();
      onCambio();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-text-muted">
          Un consentimiento firmado guarda el <strong>texto tal como se firmó</strong>: corregir la
          plantilla después no cambia lo que el cliente aceptó.
        </p>
        <div className="flex gap-2">
          {plantillas.length === 0 && (
            <Button variant="secondary" onClick={sembrar}>
              Crear las plantillas base
            </Button>
          )}
          <Button disabled={plantillas.length === 0} onClick={() => setFirmando(true)}>
            <Icono nombre="agregar" className="mr-1 h-4 w-4" />
            Firmar uno
          </Button>
        </div>
      </div>

      {firmados.length === 0 ? (
        <Card>
          <p className="text-sm text-text-muted">Este paciente no tiene consentimientos firmados.</p>
        </Card>
      ) : (
        firmados.map((c) => (
          <Card key={c.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>{c.titulo}</CardTitle>
                <p className="text-xs text-text-muted">
                  firmado por {c.firmante_nombre}
                  {c.firmante_relacion === "autorizado" ? " (autorizado)" : ""} el{" "}
                  {fechaCorta(c.firmado_en, zonaHoraria)}
                  {c.testigo ? ` · testigo: ${c.testigo}` : ""}
                  {c.firmado_a_distancia ? " · firmado a distancia" : ""}
                </p>
                {/* LO QUE NO SE PUEDE ESCONDER. Los consentimientos
                    firmados antes del arreglo del 2026-11-27 llevan una
                    imagen de relleno en lugar del trazo del cliente: la
                    conversación existió, la firma no. Decirlo es lo que
                    permite volver a pedirla. */}
                {!c.firma_valida && (
                  <p className="mt-1 text-xs text-warning">
                    {c.firma_invalida_motivo ??
                      "Este consentimiento no tiene una firma verificable."}{" "}
                    Conviene volver a firmarlo.
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                {c.firma_valida ? (
                  <Badge variant="success" dot>
                    firmado
                  </Badge>
                ) : (
                  <Badge variant="warning" dot>
                    sin firma válida
                  </Badge>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    try {
                      const { blob } = await expedienteApi.consentimientoPdf(c.id);
                      guardarComoArchivo(blob, `consentimiento-${c.titulo}.pdf`);
                    } catch (err) {
                      toast.error((err as Error).message);
                    }
                  }}
                >
                  PDF
                </Button>
              </div>
            </div>
          </Card>
        ))
      )}

      <Modal
        open={firmando}
        onClose={() => setFirmando(false)}
        title="Firmar un consentimiento"
        ancho="xl"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setFirmando(false)}>
              Cancelar
            </Button>
            {/* FIRMA A DISTANCIA: el dueño no está en el mostrador. Se
                le manda un enlace de un solo uso con un código. */}
            <Button
              variant="secondary"
              disabled={ocupado || !preparado || enviandoEnlace}
              onClick={pedirADistancia}
            >
              {enviandoEnlace ? "Mandando…" : "Mandarle el enlace para firmar"}
            </Button>
            <Button
              disabled={ocupado || !preparado || !firmante.nombre.trim() || !firmaPng}
              onClick={firmar}
            >
              Firmar
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              name="consent-plantilla"
              label="Plantilla"
              value={elegida}
              onChange={(e) => preparar(e.target.value)}
              options={[
                { value: "", label: "Elija la plantilla" },
                ...plantillas.map((p) => ({ value: p.id, label: p.titulo })),
              ]}
            />
            <Input
              name="consent-procedimiento"
              label="Procedimiento"
              value={procedimiento}
              onChange={(e) => setProcedimiento(e.target.value)}
              onBlur={() => elegida && preparar(elegida)}
              placeholder="extracción de masa en el flanco"
            />
          </div>

          {preparado && (
            <>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-background p-3 text-xs text-text-primary">
                {preparado.texto}
              </pre>
              <p className="text-xs text-text-muted">
                Lo que quede entre corchetes es un dato que falta en la ficha: se ve a propósito,
                para que nadie firme un documento con huecos sin notarlo.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  name="consent-firmante"
                  label="Quién firma"
                  value={firmante.nombre}
                  onChange={(e) => setFirmante({ ...firmante, nombre: e.target.value })}
                />
                <Input
                  name="consent-identificacion"
                  label="Identificación"
                  value={firmante.identificacion}
                  onChange={(e) => setFirmante({ ...firmante, identificacion: e.target.value })}
                />
              </div>
              {/* LA FIRMA DE VERDAD (defecto reportado el 2026-11-27).

                  Acá había un botón que, al tocarlo, marcaba
                  `firmaTrazada` y hacía que `firmar()` mandara un PNG
                  fijo de 1×1 píxel. Ahora se dibuja, y lo que se manda
                  es ese trazo. El servidor además lo comprueba: cuenta
                  los píxeles con tinta y rechaza un recuadro vacío. */}
              {firmaPng ? (
                <div className="rounded-lg border border-success/40 bg-success/10 p-3">
                  <p className="text-sm font-semibold text-text-primary">Firma tomada</p>
                  <img
                    src={firmaPng}
                    alt="Firma del cliente"
                    className="mt-2 max-h-28 bg-white"
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mt-2"
                    onClick={() => setFirmaPng(null)}
                  >
                    Volver a firmar
                  </Button>
                </div>
              ) : (
                <PanelFirma
                  etiqueta={`Firma de ${firmante.nombre || "quien autoriza"}`}
                  onFirmar={(dataUrl) => setFirmaPng(dataUrl)}
                  deshabilitado={ocupado}
                />
              )}

              {/* LA RELACIÓN CON EL PACIENTE es evidencia: «Juan Pérez»
                  no dice si podía firmar. */}
              <div className="grid gap-3 sm:grid-cols-2">
                <Select
                  name="consent-relacion"
                  label="Quién firma, respecto del paciente"
                  value={relacion}
                  onChange={(e) => setRelacion(e.target.value as typeof relacion)}
                  options={[
                    { value: "propietario", label: "El propietario" },
                    { value: "autorizado", label: "Una persona autorizada por el propietario" },
                  ]}
                />
                {relacion === "autorizado" && (
                  <Input
                    name="consent-autorizado-por"
                    label="Autorizado por"
                    value={autorizadoPor}
                    onChange={(e) => setAutorizadoPor(e.target.value)}
                    placeholder="nombre del propietario"
                  />
                )}
              </div>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------
// CERTIFICADO DE VACUNAS — el botón que el prompt 07 pedía.
//
// Dos acciones y no una, porque son dos necesidades distintas: el
// cliente que está en el mostrador se lleva el papel (descargar), y el
// que llamó por teléfono lo recibe en su correo (enviar).
//
// CADA PULSADA EMITE UN CERTIFICADO NUEVO, con su propio código de
// verificación. No se reusa el anterior a propósito: el expediente
// cambia —una vacuna más, un refuerzo— y un certificado dice lo que
// decía el día que se emitió. Reemitir es lo correcto; editar el
// emitido sería falsificarlo, y la base no lo permite.
//
// EL ENVÍO PUEDE NEGARSE, y eso no es un error: si el cliente no
// consintió que se le escriba, `puedeEnviar()` lo frena y acá se
// explica por qué, para que quien atiende sepa que tiene que
// entregárselo en mano.
// ---------------------------------------------------------------------

function CertificadoDeVacunas({
  pacienteId,
  nombrePaciente,
}: {
  pacienteId: string;
  nombrePaciente: string;
}) {
  const toast = useToast();
  const [ocupado, setOcupado] = useState<"descargar" | "enviar" | null>(null);

  const descargar = async () => {
    setOcupado("descargar");
    try {
      const { blob, filename } = await apiFetchFile(
        `/expediente/pacientes/${pacienteId}/certificado-vacunas.pdf`,
        { token: getStoredToken() }
      );
      guardarComoArchivo(blob, filename ?? `certificado-${nombrePaciente}.pdf`);
      toast.exito("Certificado emitido y descargado.");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(null);
    }
  };

  const enviar = async () => {
    setOcupado("enviar");
    try {
      const r = await expedienteApi.enviarCertificadoVacunas(pacienteId);
      if (r.enviado) {
        toast.exito("El certificado se le envió al cliente.");
      } else {
        toast.aviso(
          `No se le pudo enviar: ${r.motivo ?? "el cliente no tiene un canal disponible"}. ` +
            "Descárguelo y entrégueselo."
        );
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(null);
    }
  };

  return (
    <>
      <Button variant="secondary" onClick={descargar} disabled={ocupado !== null}>
        {ocupado === "descargar" ? "Emitiendo…" : "Certificado de vacunas"}
      </Button>
      <Button variant="ghost" onClick={enviar} disabled={ocupado !== null}>
        {ocupado === "enviar" ? "Enviando…" : "Enviárselo al cliente"}
      </Button>
      <CarneDeLaApp pacienteId={pacienteId} />
    </>
  );
}

// ---------------------------------------------------------------------
// EL CARNÉ QUE EL CLIENTE SE LLEVÓ EN SU APP — fase 1, punto 6.
//
// No es el certificado de arriba: ese lo firma un médico y sirve para un
// viaje. El carné lo pide el CLIENTE desde su teléfono, lleva un QR
// verificable, y el prompt pide poder CORTARLE EL ENLACE desde acá.
//
// POR QUÉ HACE FALTA. El enlace del QR es un portador: quien lo tiene,
// ve el carné. Si el cliente lo compartió por WhatsApp con la guardería
// equivocada, o si la clínica descubre que un dato del carné estaba
// mal, la única forma de que ese papel deje de valer es cortar el
// enlace.
//
// SE CORTAN TODOS LOS DE ESA MASCOTA, no uno. Cuando el contenido
// cambia el carné se reemite y el anterior sigue vivo —un papel que ya
// circuló no se recoge—, así que una mascota puede tener varios enlaces
// a la vez y un botón que corte uno de cuatro no corta nada.
//
// EL BOTÓN NO APARECE si no hay ningún enlace vivo: un botón que no hace
// nada es peor que no tenerlo.
// ---------------------------------------------------------------------

function CarneDeLaApp({ pacienteId }: { pacienteId: string }) {
  const toast = useToast();
  const [vivos, setVivos] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [confirmando, setConfirmando] = useState(false);

  useEffect(() => {
    let activo = true;
    carneApi
      .estado(pacienteId)
      .then((e) => {
        if (activo) setVivos(e.vivos);
      })
      .catch(() => {
        /* la ficha no se rompe porque esto no cargue */
      });
    return () => {
      activo = false;
    };
  }, [pacienteId]);

  if (vivos === 0) return null;

  const revocar = async () => {
    setOcupado(true);
    try {
      const r = await carneApi.revocar(pacienteId);
      toast.exito(r.mensaje);
      setVivos(0);
      setConfirmando(false);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <>
      <Button variant="ghost" onClick={() => setConfirmando(true)} disabled={ocupado}>
        {vivos === 1 ? "Dar de baja el carné de la app" : `Dar de baja ${vivos} carnés de la app`}
      </Button>
      <Modal
        open={confirmando}
        onClose={() => setConfirmando(false)}
        title="Dar de baja el carné de la app"
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-text-primary">
            {vivos === 1
              ? "Hay un enlace de carné activo."
              : `Hay ${vivos} enlaces de carné activos.`}{" "}
            Al darlos de baja, quien escanee el código QR deja de ver el carné y la página dice que
            no es válido.
          </p>
          <p className="text-sm leading-relaxed text-text-muted">
            El cliente puede generar uno nuevo desde su app cuando quiera. Esto no borra ninguna
            vacuna ni el certificado emitido por un médico.
          </p>
          <div className="flex justify-end gap-3">
            <Button variant="ghost" onClick={() => setConfirmando(false)} disabled={ocupado}>
              Cancelar
            </Button>
            <Button onClick={revocar} disabled={ocupado}>
              {ocupado ? "Dando de baja…" : "Dar de baja"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
