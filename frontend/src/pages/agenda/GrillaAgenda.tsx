import { useEffect, useMemo, useState } from "react";
import { Cita, citasApi, etiquetaEstadoCita } from "../../lib/agendaApi";
import { etiqueta } from "../../lib/etiquetas";
// LA VENTANA DE HORAS Y LOS CARRILES viven aparte para poder probarlos
// con los casos que la base no tiene: ver la cabecera de ese archivo.
import {
  HORA_FIN_HABITUAL,
  HORA_INICIO_HABITUAL,
  carrilesPorSolape,
  ventanaDeHoras,
} from "../../lib/agendaCarriles";

// ---------------------------------------------------------------------
// LA GRILLA DE LA AGENDA (prompt 05, §2).
//
// Vive en su propio archivo y no dentro de `Calendario.tsx` porque hace
// cuatro cosas que antes no se hacían y cada una tiene su motivo:
//
//   1. **las columnas no son siempre los días.** Medicavet trabaja por
//      ubicación —consultorio, anestesias, grooming— y por médico, así
//      que la columna es un EJE: un día, un médico o una sala. La
//      grilla no sabe cuál: recibe la lista;
//   2. **los huecos libres se ven.** Antes se podía hacer clic en
//      cualquier parte del día y el motor rechazaba después. Ahora el
//      rato libre está pintado y el ocupado no se ofrece;
//   3. **se arrastra para mover**, y el movimiento pasa por el motor de
//      disponibilidad y por la lógica de citas —avisos al cliente
//      incluidos—, no por un UPDATE;
//   4. **el estado y el tipo se ven sin abrir la cita**: color por tipo
//      de cita (el que la clínica eligió en «Tipos de cita») y el
//      estado escrito encima.
//
// LO QUE NO HACE: inventar un color. Si el tipo de cita no tiene color
// cargado, se usa el del médico, que es lo que la pantalla hacía antes.
// Un color inventado por tipo haría que dos tipos distintos se vieran
// iguales sin que nadie lo haya decidido.
// ---------------------------------------------------------------------

// SE RE-EXPORTAN desde acá porque `Calendario.tsx` ya los pedía a esta
// ruta: mover el archivo no es motivo para tocar al que lo usa.
export { HORA_FIN_HABITUAL, HORA_INICIO_HABITUAL, carrilesPorSolape, ventanaDeHoras };

const PX_POR_HORA = 56;
const PX_POR_MINUTO = PX_POR_HORA / 60;

/** Una columna de la grilla. */
export interface EjeDeAgenda {
  clave: string;
  titulo: string;
  subtitulo?: string;
  /** El día que la columna representa. En la vista por médico o sala, todas tienen el mismo. */
  fecha: string;
  /** Si la columna ES un médico, mover una cita acá la reasigna. */
  medicoId?: string;
  /** Si la columna ES una sala, mover una cita acá la cambia de sala. */
  salaId?: string | null;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function horaAMinutos(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function aHora(minutos: number): string {
  return `${pad(Math.floor(minutos / 60))}:${pad(minutos % 60)}`;
}

/**
 * Los minutos del día en que cayó un clic o una soltada, redondeados a 15.
 *
 * RECIBE LA HORA DE ARRANQUE DE LA GRILLA. Antes usaba la constante, y
 * el día que la grilla arranca a otra hora —porque hay una cita de
 * madrugada— un clic habría agendado seis horas corridas.
 */
function minutosDelEvento(elemento: HTMLElement, clientY: number, horaDesde: number): number {
  const rect = elemento.getBoundingClientRect();
  const y = Math.max(0, clientY - rect.top);
  const crudos = horaDesde * 60 + y / PX_POR_MINUTO;
  return Math.round(crudos / 15) * 15;
}

/**
 * Junta los huecos que se tocan en un solo rato libre.
 *
 * EL MOTOR DEVUELVE CADA COMIENZO POSIBLE —08:00, 08:15, 08:30…—,
 * porque la pregunta que contesta es «¿a qué hora puedo empezar?». Para
 * agendar eso está bien; para PINTAR, no: la primera corrida pintó 175
 * bloques superpuestos sobre una mañana vacía. Lo que se dibuja es el
 * rato continuo, y el clic encima sigue cayendo en un comienzo válido.
 */
function unirRatos(
  ratos: Array<{ desde: number; hasta: number }>
): Array<{ desde: number; hasta: number }> {
  const ordenados = [...ratos].sort((a, b) => a.desde - b.desde);
  const salida: Array<{ desde: number; hasta: number }> = [];
  for (const r of ordenados) {
    const ultimo = salida[salida.length - 1];
    if (ultimo && r.desde <= ultimo.hasta) ultimo.hasta = Math.max(ultimo.hasta, r.hasta);
    else salida.push({ ...r });
  }
  return salida;
}

/**
 * El color del bloque.
 *
 * El color del tipo de cita es un `#rrggbb` que eligió la clínica, así
 * que va como estilo y no como clase de Tailwind: una clase armada con
 * un texto no existe en la hoja compilada y el bloque saldría sin color.
 * Es el defecto clásico de Tailwind con valores dinámicos.
 */
function estiloDelBloque(cita: CitaConTipo): { style: Record<string, string>; clase: string } {
  if (cita.tipo_cita_color) {
    return { style: { backgroundColor: cita.tipo_cita_color }, clase: "" };
  }
  return { style: {}, clase: "bg-primary" };
}

export interface CitaConTipo extends Cita {
  /**
   * El tipo de cita. Está acá y no en `Cita` porque `Cita` es el tipo
   * del modelo y estos cuatro campos solo vienen en el LISTADO, con sus
   * joins. Mezclarlos haría creer que una cita recién creada los trae.
   */
  tipo_cita_id?: string | null;
  tipo_cita_nombre?: string | null;
  tipo_cita_color?: string | null;
  tipo_cita_linea?: string | null;
  check_in_en?: string | null;
}

/** La letra que resume el estado, para leerlo sin abrir la cita. */
function marcaDeEstado(cita: CitaConTipo): { texto: string; titulo: string } | null {
  switch (cita.estado) {
    case "confirmada":
      return { texto: "✓", titulo: "Confirmada" };
    case "registrada":
      return { texto: "●", titulo: "En la clínica (ya llegó)" };
    case "en_consulta":
      return { texto: "◉", titulo: "En consulta" };
    case "completada":
      return { texto: "✔", titulo: "Atendida" };
    case "no_show":
      return { texto: "✗", titulo: "No se presentó" };
    case "cancelada":
      return { texto: "—", titulo: "Cancelada" };
    default:
      return null;
  }
}

export function GrillaAgenda({
  ejes,
  citas,
  colorMedico,
  mostrarHuecos,
  duracionSugerida,
  onAbrirCita,
  onNuevaCita,
  onMovida,
  onError,
}: {
  ejes: EjeDeAgenda[];
  citas: CitaConTipo[];
  colorMedico: (medicoId: string) => string;
  /** Pintar los ratos libres. Solo tiene sentido cuando la columna es un médico. */
  mostrarHuecos: boolean;
  duracionSugerida: number;
  onAbrirCita: (cita: CitaConTipo) => void;
  onNuevaCita: (fecha: string, hora: string, eje: EjeDeAgenda) => void;
  onMovida: () => void;
  onError: (mensaje: string) => void;
}) {
  // LA VENTANA SALE DE LAS CITAS, no de dos constantes. Un día normal da
  // 7–20, igual que antes; un día con una urgencia de las 00:36 se
  // estira hasta cubrirla, que es la única forma de dibujarla en SU
  // hora.
  const ventana = useMemo(() => ventanaDeHoras(citas), [citas]);
  const horasGrid = Array.from(
    { length: ventana.hasta - ventana.desde },
    (_, i) => ventana.desde + i
  );
  const alturaGrid = (ventana.hasta - ventana.desde) * PX_POR_HORA;

  const [arrastrando, setArrastrando] = useState<string | null>(null);
  const [moviendo, setMoviendo] = useState(false);
  const [huecos, setHuecos] = useState<Record<string, Array<{ desde: number; hasta: number }>>>({});

  // Los huecos de cada columna. Se piden al MISMO motor que después
  // acepta o rechaza la cita (`GET /citas/huecos`), para que un hueco
  // ofrecido nunca sea un hueco rechazado: calcularlos acá a mano sería
  // tener dos definiciones de «libre».
  const clavesDeEjes = ejes
    .map((e) => `${e.fecha}|${e.medicoId ?? ""}|${e.salaId ?? ""}`)
    .join(",");
  useEffect(() => {
    if (!mostrarHuecos) {
      setHuecos({});
      return;
    }
    let cancelado = false;
    void (async () => {
      const salida: Record<string, Array<{ desde: number; hasta: number }>> = {};
      await Promise.all(
        ejes
          .filter((e) => e.medicoId)
          .map(async (e) => {
            try {
              const r = await citasApi.huecos({
                fecha: e.fecha,
                medicoId: e.medicoId!,
                duracionMinutos: duracionSugerida,
                salaId: e.salaId ?? undefined,
              });
              salida[e.clave] = unirRatos(
                r.huecos.map((h) => ({
                  desde: horaAMinutos(h.horaInicio.slice(0, 5)),
                  hasta: horaAMinutos(h.horaFin.slice(0, 5)),
                }))
              );
            } catch {
              // Sin huecos no se pinta nada y la agenda sigue sirviendo.
              salida[e.clave] = [];
            }
          })
      );
      if (!cancelado) setHuecos(salida);
    })();
    return () => {
      cancelado = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clavesDeEjes, mostrarHuecos, duracionSugerida]);

  const citasDelEje = useMemo(() => {
    const mapa = new Map<string, CitaConTipo[]>();
    for (const eje of ejes) {
      mapa.set(
        eje.clave,
        citas.filter(
          (c) =>
            c.fecha === eje.fecha &&
            (eje.medicoId === undefined || c.medico_id === eje.medicoId) &&
            (eje.salaId === undefined || (c.sala_id ?? null) === eje.salaId)
        )
      );
    }
    return mapa;
  }, [ejes, citas]);

  // LOS CARRILES SE CALCULAN POR COLUMNA, no sobre todas las citas: dos
  // citas a la misma hora con médicos distintos no se pisan —están en
  // columnas distintas— y repartirlas en carriles las angostaría sin
  // motivo.
  const carriles = useMemo(() => {
    const mapa = new Map<string, Map<string, { carril: number; de: number }>>();
    for (const eje of ejes) {
      mapa.set(eje.clave, carrilesPorSolape(citasDelEje.get(eje.clave) ?? []));
    }
    return mapa;
  }, [ejes, citasDelEje]);

  /**
   * Soltar una cita en una columna y una hora.
   *
   * VA POR `citasApi.actualizar` (PUT /citas/:id), que por dentro es
   * `moverCita`: disponibilidad, transiciones y aviso al cliente. Si el
   * motor rechaza, el mensaje que llega ya dice con qué choca y a qué
   * hora hay lugar, así que se muestra tal cual: reemplazarlo por «no se
   * pudo mover» sería tirar la única información útil.
   */
  const soltar = async (eje: EjeDeAgenda, citaId: string, minutos: number) => {
    const cita = citas.find((c) => c.id === citaId);
    if (!cita) return;
    // NO SE SUELTA ANTES DEL ARRANQUE DE LA GRILLA: la ventana cubre lo
    // que hay, así que el tope es el de la ventana y no una constante.
    const hora = aHora(Math.max(ventana.desde * 60, minutos));
    if (cita.fecha === eje.fecha && cita.hora_inicio.slice(0, 5) === hora) return;
    setMoviendo(true);
    try {
      await citasApi.editar(cita.id, {
        pacienteId: cita.paciente_id,
        medicoId: eje.medicoId ?? cita.medico_id,
        salaId: eje.salaId !== undefined ? eje.salaId : cita.sala_id,
        fecha: eje.fecha,
        horaInicio: hora,
        duracionMinutos: cita.duracion_minutos,
        prioridad: cita.prioridad,
        motivoConsulta: cita.motivo_consulta ?? undefined,
        tipoCitaId: cita.tipo_cita_id ?? undefined,
        equipoIds: cita.equipo_ids,
      });
      onMovida();
    } catch (e) {
      onError(e instanceof Error ? e.message : "No se pudo mover la cita.");
    } finally {
      setMoviendo(false);
      setArrastrando(null);
    }
  };

  return (
    <div className="hidden overflow-x-auto rounded-2xl border border-black/5 bg-surface sm:block">
      {moviendo && (
        <p className="border-b border-black/5 bg-primary/5 px-3 py-1.5 text-xs text-primary">
          Moviendo la cita…
        </p>
      )}
      <div
        className="grid"
        style={{ gridTemplateColumns: `56px repeat(${ejes.length}, minmax(150px, 1fr))` }}
      >
        <div className="border-b border-r border-black/5" />
        {ejes.map((eje) => (
          <div key={eje.clave} className="border-b border-l border-black/5 px-2 py-2 text-center">
            <p className="truncate text-sm font-bold text-primary" title={eje.titulo}>
              {eje.titulo}
            </p>
            {eje.subtitulo && (
              <p className="truncate text-xs text-text-muted">{eje.subtitulo}</p>
            )}
          </div>
        ))}

        <div className="relative border-r border-black/5" style={{ height: alturaGrid }}>
          {horasGrid.map((h) => (
            <div
              key={h}
              className="absolute right-1 -translate-y-2 text-right text-xs text-text-muted"
              style={{ top: (h - ventana.desde) * PX_POR_HORA }}
            >
              {pad(h)}:00
            </div>
          ))}
        </div>

        {ejes.map((eje) => (
          <div
            key={eje.clave}
            className="relative cursor-pointer border-l border-black/5"
            style={{ height: alturaGrid }}
            onClick={(e) => {
              if (e.target !== e.currentTarget) return;
              onNuevaCita(eje.fecha, aHora(minutosDelEvento(e.currentTarget, e.clientY, ventana.desde)), eje);
            }}
            onDragOver={(e) => {
              // SIN ESTO NO SE PUEDE SOLTAR: el navegador no acepta la
              // soltada en un elemento que no cancela el `dragover`.
              if (arrastrando) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              const id = e.dataTransfer.getData("text/cita") || arrastrando;
              if (id) void soltar(eje, id, minutosDelEvento(e.currentTarget, e.clientY, ventana.desde));
            }}
          >
            {horasGrid.map((h) => (
              <div
                key={h}
                className="pointer-events-none absolute inset-x-0 border-t border-black/5"
                style={{ top: (h - ventana.desde) * PX_POR_HORA }}
              />
            ))}

            {/* LOS RATOS LIBRES, pintados. Se puede agendar con un clic
                encima, y lo que no está pintado es porque el motor no lo
                va a aceptar. */}
            {(huecos[eje.clave] ?? []).map((h) => (
              <button
                key={`${h.desde}-${h.hasta}`}
                type="button"
                title={`Libre de ${aHora(h.desde)} a ${aHora(h.hasta)} — clic para agendar`}
                onClick={(ev) => {
                  ev.stopPropagation();
                  onNuevaCita(eje.fecha, aHora(h.desde), eje);
                }}
                className="absolute inset-x-1 rounded border border-dashed border-success/50 bg-success/10 text-[10px] text-success hover:bg-success/20"
                style={{
                  top: Math.max(0, (h.desde - ventana.desde * 60) * PX_POR_MINUTO),
                  height: Math.max(14, (h.hasta - h.desde) * PX_POR_MINUTO - 2),
                }}
              >
                libre
              </button>
            ))}

            {(citasDelEje.get(eje.clave) ?? []).map((cita) => {
              const inicio = horaAMinutos(cita.hora_inicio.slice(0, 5));
              // SIN `Math.max(0, …)`: ese recorte era el defecto de la
              // cita de las 00:36, que se dibujaba como si fuera de las
              // 07:00. Ahora la ventana cubre la cita, así que el cálculo
              // nunca da negativo y no hay nada que recortar.
              const top = (inicio - ventana.desde * 60) * PX_POR_MINUTO;
              const alto = Math.max(20, cita.duracion_minutos * PX_POR_MINUTO - 2);
              // SU CARRIL, cuando se pisa con otra. `de === 1` es el caso
              // normal y ocupa la columna entera, igual que antes.
              const carril = carriles.get(eje.clave)?.get(cita.id) ?? { carril: 0, de: 1 };
              const anchoPct = 100 / carril.de;
              const { style, clase } = estiloDelBloque(cita);
              const marca = marcaDeEstado(cita);
              // UNA CITA ATENDIDA O CANCELADA NO SE ARRASTRA. Mover algo
              // que ya pasó no es agendar: es reescribir el historial, y
              // el motor lo rechazaría igual. Mejor no ofrecerlo.
              const sePuedeArrastrar = !["completada", "no_show", "cancelada"].includes(
                cita.estado
              );
              return (
                <button
                  key={cita.id}
                  draggable={sePuedeArrastrar}
                  onDragStart={(e) => {
                    setArrastrando(cita.id);
                    e.dataTransfer.setData("text/cita", cita.id);
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onDragEnd={() => setArrastrando(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onAbrirCita(cita);
                  }}
                  title={`${cita.paciente_nombre ?? ""} · ${
                    cita.tipo_cita_nombre ?? "Cita"
                  } · ${etiquetaEstadoCita(cita.estado)}${
                    sePuedeArrastrar ? " — se puede arrastrar para mover" : ""
                  }`}
                  className={[
                    "absolute overflow-hidden rounded-md px-1.5 py-0.5 text-left text-[11px] leading-tight text-white shadow-sm",
                    clase || colorMedico(cita.medico_id),
                    // LA QUE SE PISA LLEVA BORDE: el carril ya la hace
                    // visible, pero el borde dice que ahí hay más de una
                    // y no que la columna se angostó sola.
                    carril.de > 1 ? "ring-1 ring-white/70" : "",
                    cita.estado === "cancelada" || cita.estado === "no_show" ? "opacity-40" : "",
                    arrastrando === cita.id ? "ring-2 ring-accent" : "",
                    sePuedeArrastrar ? "cursor-grab" : "cursor-pointer",
                  ].join(" ")}
                  style={{
                    top,
                    height: alto,
                    left: `calc(${carril.carril * anchoPct}% + 4px)`,
                    width: `calc(${anchoPct}% - 8px)`,
                    ...style,
                  }}
                >
                  <p className="flex items-center gap-1 truncate font-semibold">
                    {marca && (
                      <span title={marca.titulo} aria-label={marca.titulo}>
                        {marca.texto}
                      </span>
                    )}
                    <span className="truncate">
                      {cita.paciente_nombre} · {etiqueta(cita.especie)}
                    </span>
                  </p>
                  <p className="truncate">
                    {cita.hora_inicio.slice(0, 5)} ·{" "}
                    {cita.tipo_cita_nombre ?? cita.medico_nombre ?? ""}
                  </p>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
