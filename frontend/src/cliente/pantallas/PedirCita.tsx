import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Inicio, ServicioReservable, apiCliente, leerGuardado } from "../apiCliente";
import {
  AvisoDeError,
  AvisoInformativo,
  BotonPrincipal,
  BotonVolver,
  IconoInfo,
  Pantalla,
} from "../componentes";
import { useMarca } from "../marca";

// ---------------------------------------------------------------------
// PANTALLA 13 · PEDIR UNA CITA
//
// Cuatro preguntas, en el orden del diseño: para quién, qué necesita,
// qué día, a qué hora. Y nada más.
//
// ---------------------------------------------------------------------
// LAS HORAS NO SE CALCULAN ACÁ
// ---------------------------------------------------------------------
//
// Cada vez que cambia el día o el servicio se le pregunta al servidor.
// Podría traerse la semana entera de una vez y filtrar en el teléfono,
// y sería más rápido: también sería una segunda implementación de la
// disponibilidad —con los feriados, los bloqueos, los turnos y el
// Google Calendar del médico— viviendo en el navegador de un cliente.
//
// El precio es una llamada por día tocado. Vale la pena.
//
// ---------------------------------------------------------------------
// «CAMBIAR HORA» USA ESTA MISMA PANTALLA
// ---------------------------------------------------------------------
//
// Con `?mover=<cita>`: elegir una hora nueva es exactamente lo mismo
// que elegir la primera, y hacer dos pantallas casi iguales es cómo se
// consigue que una de las dos quede vieja.
// ---------------------------------------------------------------------

/** Los próximos N días, desde hoy. */
function proximosDias(cuantos: number): string[] {
  const hoy = new Date();
  const dias: string[] = [];
  for (let i = 0; i < cuantos; i++) {
    const d = new Date(hoy.getTime() + i * 86400000);
    dias.push(d.toISOString().slice(0, 10));
  }
  return dias;
}

const DIAS_CORTOS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

function enDoce(hora: string): string {
  const h = Number(hora.slice(0, 2));
  const m = hora.slice(3, 5);
  const ampm = h < 12 ? "a. m." : "p. m.";
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${ampm}`;
}

export function PedirCita() {
  const marca = useMarca();
  const navegar = useNavigate();
  const [params] = useSearchParams();
  const citaAMover = params.get("mover");

  const [reservables, setReservables] = useState<{
    activo: boolean;
    modo?: "automatica" | "solicitud";
    diasAFuturo?: number;
    servicios: ServicioReservable[];
  } | null>(null);
  const [mascotas, setMascotas] = useState<Array<{ id: string; nombre: string }>>([]);
  const [mascota, setMascota] = useState(params.get("mascota") ?? "");
  const [servicio, setServicio] = useState(params.get("servicio") ?? "");
  const [dia, setDia] = useState("");
  const [horas, setHoras] = useState<Array<{ hora: string; medicoId: string }> | null>(null);
  const [elegida, setElegida] = useState<{ hora: string; medicoId: string } | null>(null);
  const [nota, setNota] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState<"automatica" | "solicitud" | null>(null);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        const r = await apiCliente.reservables(marca.slug);
        if (vivo) setReservables(r);
      } catch (err) {
        if (vivo) setError(err instanceof Error ? err.message : "No se pudo cargar.");
      }
    })();
    // Las mascotas salen de lo que Inicio ya trajo: pedirlas otra vez
    // sería una consulta más en la pantalla que menos lo necesita.
    const g = leerGuardado<Inicio>(marca.slug, "inicio");
    if (g) setMascotas(g.datos.mascotas.map((m) => ({ id: m.id, nombre: m.nombre })));
    else {
      void apiCliente
        .inicio(marca.slug)
        .then((i) => vivo && setMascotas(i.mascotas.map((m) => ({ id: m.id, nombre: m.nombre }))))
        .catch(() => undefined);
    }
    return () => {
      vivo = false;
    };
  }, [marca.slug]);

  const elServicio = useMemo(
    () => reservables?.servicios.find((s) => s.id === servicio) ?? null,
    [reservables, servicio]
  );

  const cargarHoras = useCallback(async () => {
    if (!servicio || !dia) {
      setHoras(null);
      return;
    }
    setHoras(null);
    setElegida(null);
    try {
      const r = await apiCliente.horasLibres(marca.slug, servicio, dia);
      setHoras(r.horas);
      setError(null);
    } catch (err) {
      setHoras([]);
      setError(err instanceof Error ? err.message : "No se pudieron cargar las horas.");
    }
  }, [marca.slug, servicio, dia]);

  useEffect(() => {
    void cargarHoras();
  }, [cargarHoras]);

  async function confirmar() {
    if (!elegida || !mascota || !servicio) return;
    setEnviando(true);
    setError(null);
    try {
      if (citaAMover) {
        await apiCliente.moverCita(marca.slug, citaAMover, dia, elegida.hora);
        navegar(`/c/${marca.slug}/citas`);
        return;
      }
      const r = await apiCliente.pedirCita(marca.slug, {
        pacienteId: mascota,
        servicioId: servicio,
        medicoId: elegida.medicoId,
        fecha: dia,
        hora: elegida.hora,
        nota: nota.trim() || null,
      });
      // LA SUGERENCIA SE CIERRA SOLA cuando de ella salió una cita: si
      // no, el cliente seguiría viendo «sin hora todavía» debajo de la
      // cita que acaba de pedir.
      const sugerida = params.get("sugerida");
      if (sugerida) await apiCliente.descartarSugerida(marca.slug, sugerida).catch(() => undefined);
      setListo(r.modo);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo pedir la cita.");
      // La hora pudo haberse ocupado: se vuelven a pedir.
      void cargarHoras();
    } finally {
      setEnviando(false);
    }
  }

  if (listo) {
    return (
      <Pantalla slug={marca.slug}>
        <div className="tope-seguro flex flex-col gap-4 px-5 pb-8">
          <h1 className="m-0 text-[24px] font-bold leading-tight">
            {listo === "automatica" ? "Su cita quedó agendada" : "Le avisamos a la clínica"}
          </h1>
          <p className="m-0 text-[15px] leading-relaxed text-text-tenue-fuerte">
            {listo === "automatica"
              ? "La va a ver en «Citas», y le mandamos el detalle por correo."
              : "Le guardamos la hora mientras la clínica confirma. Apenas conteste, le avisamos " +
                "por correo y lo va a ver en «Citas»."}
          </p>
          <BotonPrincipal onClick={() => navegar(`/c/${marca.slug}/citas`)}>
            Ver mis citas
          </BotonPrincipal>
        </div>
      </Pantalla>
    );
  }

  if (reservables && !reservables.activo) {
    return (
      <Pantalla slug={marca.slug}>
        <div className="tope-seguro px-5 pb-8">
          <BotonVolver a={`/c/${marca.slug}/citas`} />
          <h1 className="mb-3 mt-3 text-[24px] font-bold leading-tight">Pedir una cita</h1>
          <AvisoInformativo>
            Esta clínica todavía no recibe citas por la app. Llámela y con gusto la agendan.
          </AvisoInformativo>
        </div>
      </Pantalla>
    );
  }

  const dias = proximosDias(Math.min(reservables?.diasAFuturo ?? 14, 14));

  return (
    <Pantalla slug={marca.slug}>
      <div className="tope-seguro flex flex-col gap-5 px-5 pb-8">
        <div className="flex items-center gap-3">
          <BotonVolver a={`/c/${marca.slug}/citas`} />
          <h1 className="m-0 text-[24px] font-bold leading-tight">
            {citaAMover ? "Cambiar la hora" : "Pedir una cita"}
          </h1>
        </div>

        {error && <AvisoDeError>{error}</AvisoDeError>}

        {!citaAMover && (
          <section>
            <h2 className="mb-2 text-[15px] font-bold">¿Para quién?</h2>
            <div className="flex flex-wrap gap-2">
              {mascotas.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMascota(m.id)}
                  aria-pressed={mascota === m.id}
                  className={`rounded-full px-4 py-2 text-[14px] font-semibold ${
                    mascota === m.id
                      ? "bg-primary text-sobre-primary"
                      : "bg-surface text-text-primary"
                  }`}
                >
                  {m.nombre}
                </button>
              ))}
            </div>
          </section>
        )}

        {!citaAMover && (
          <section>
            <h2 className="mb-2 text-[15px] font-bold">¿Qué necesita?</h2>
            <div className="flex flex-wrap gap-2">
              {(reservables?.servicios ?? []).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setServicio(s.id)}
                  aria-pressed={servicio === s.id}
                  className={`rounded-full px-4 py-2 text-[14px] font-semibold ${
                    servicio === s.id
                      ? "bg-primary text-sobre-primary"
                      : "bg-surface text-text-primary"
                  }`}
                >
                  {s.etiqueta}
                </button>
              ))}
            </div>
            {/* LAS INDICACIONES, DEBAJO Y SOLO LAS DE LO ELEGIDO. El
                diseño las muestra así —«Con la especialista · 60 min ·
                Traiga exámenes previos»— porque son lo que hay que leer
                ANTES de elegir el día, no al confirmar. */}
            {elServicio && (
              <div className="mt-3 flex items-start gap-3 rounded-[16px] bg-surface p-3.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[13px] font-bold text-primary">
                  {elServicio.etiqueta.slice(0, 2).toUpperCase()}
                </div>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[15px] font-semibold">{elServicio.etiqueta}</span>
                  <span className="text-[13px] text-text-tenue-fuerte">
                    {[
                      elServicio.medicos.length === 1 ? `Con ${elServicio.medicos[0].nombre}` : null,
                      `${elServicio.duracionMinutos} min`,
                      elServicio.indicaciones,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </div>
              </div>
            )}
          </section>
        )}

        <section>
          <h2 className="mb-2 text-[15px] font-bold">Elija el día</h2>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {dias.map((d) => {
              const f = new Date(`${d}T12:00:00Z`);
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDia(d)}
                  aria-pressed={dia === d}
                  className={`flex h-[62px] w-[54px] shrink-0 flex-col items-center justify-center rounded-[14px] text-[13px] ${
                    dia === d ? "bg-primary text-sobre-primary" : "bg-surface text-text-primary"
                  }`}
                >
                  <span className="font-semibold">{DIAS_CORTOS[f.getUTCDay()]}</span>
                  <span className="text-[18px] font-bold leading-tight">{f.getUTCDate()}</span>
                </button>
              );
            })}
          </div>
        </section>

        {dia && servicio && (
          <section>
            <h2 className="mb-2 text-[15px] font-bold">Horas libres</h2>
            {horas === null ? (
              <p className="m-0 text-[14px] text-text-muted">Buscando…</p>
            ) : horas.length === 0 ? (
              <AvisoInformativo>
                Ese día no quedan horas para lo que eligió. Pruebe con otro.
              </AvisoInformativo>
            ) : (
              <div className="flex flex-wrap gap-2">
                {horas.map((h) => (
                  <button
                    key={`${h.hora}-${h.medicoId}`}
                    type="button"
                    onClick={() => setElegida(h)}
                    aria-pressed={elegida?.hora === h.hora}
                    className={`rounded-[12px] px-3.5 py-2.5 text-[14px] font-semibold ${
                      elegida?.hora === h.hora
                        ? "bg-primary text-sobre-primary"
                        : "bg-surface text-text-primary"
                    }`}
                  >
                    {enDoce(h.hora)}
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {elegida && !citaAMover && (
          <section>
            <label className="text-[15px] font-bold" htmlFor="nota">
              ¿Algo que debamos saber? (opcional)
            </label>
            <textarea
              id="nota"
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              rows={2}
              maxLength={500}
              className="mt-2 w-full rounded-[14px] border border-primary/15 bg-surface p-3 text-[15px]"
            />
          </section>
        )}

        {elegida && (
          <div className="flex flex-col gap-2">
            <BotonPrincipal
              onClick={() => void confirmar()}
              cargando={enviando}
              deshabilitado={!citaAMover && (!mascota || !servicio)}
            >
              Confirmar {DIAS_CORTOS[new Date(`${dia}T12:00:00Z`).getUTCDay()].toLowerCase()}{" "}
              {new Date(`${dia}T12:00:00Z`).getUTCDate()} · {enDoce(elegida.hora)}
            </BotonPrincipal>
            <p className="m-0 flex items-center justify-center gap-1.5 text-center text-[12px] text-text-muted">
              <IconoInfo tamano={14} />
              Solo se muestran horas que la clínica abrió para reservas en línea
            </p>
          </div>
        )}
      </div>
    </Pantalla>
  );
}
