import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { MisCitas, apiCliente } from "../apiCliente";
import {
  AvisoDeError,
  AvisoInformativo,
  BotonPrincipal,
  ChipEstado,
  IconoFlecha,
  IconoInfo,
  Pantalla,
  Tarjeta,
} from "../componentes";
import { useMarca } from "../marca";

// ---------------------------------------------------------------------
// PANTALLA 12 · MIS CITAS
//
// Tres listas: PRÓXIMAS, las SUGERIDAS por la clínica (sin hora) y las
// ANTERIORES. El diseño las muestra en ese orden y por una razón: lo
// primero que alguien abre esta pantalla a buscar es cuándo tiene que
// venir.
//
// ---------------------------------------------------------------------
// «CAMBIAR HORA» NO SIEMPRE SE PUEDE, Y SE DICE POR QUÉ
// ---------------------------------------------------------------------
//
// La clínica define una ventana —24 horas por omisión— y dentro de ella
// el cliente ya no cambia nada solo. El botón no se esconde: se
// reemplaza por el teléfono. Esconderlo haría que el dueño crea que la
// app se rompió; decirle «llame» lo lleva a donde sí lo van a atender.
// ---------------------------------------------------------------------

/** El día en grande, como en el diseño: «DIC / 5». */
function Calendarito({ fecha }: { fecha: string }) {
  const [, mes, dia] = fecha.split("-");
  const MESES = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SET", "OCT", "NOV", "DIC"];
  return (
    <div className="flex h-[52px] w-[52px] shrink-0 flex-col items-center justify-center rounded-[14px] bg-primary/10">
      <span className="text-[11px] font-bold leading-none text-primary">
        {MESES[Number(mes) - 1] ?? ""}
      </span>
      <span className="text-[20px] font-bold leading-tight text-primary">{Number(dia)}</span>
    </div>
  );
}

/** El día de la semana y la hora, en el idioma de una persona. */
function cuando(fecha: string, hora: string): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  const dias = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
  const h = Number(hora.slice(0, 2));
  const m = hora.slice(3, 5);
  const ampm = h < 12 ? "a. m." : "p. m.";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${dias[d.getUTCDay()]} ${h12}:${m} ${ampm}`;
}

function Encabezado({ titulo }: { titulo: string }) {
  return (
    <h2 className="mb-2 mt-5 text-[12px] font-bold uppercase tracking-wide text-text-muted">
      {titulo}
    </h2>
  );
}

export function Citas() {
  const marca = useMarca();
  const navegar = useNavigate();
  const [datos, setDatos] = useState<MisCitas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aCancelar, setACancelar] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");

  const cargar = useCallback(async () => {
    try {
      setDatos(await apiCliente.citas(marca.slug));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar sus citas.");
    }
  }, [marca.slug]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function cancelar(id: string) {
    setOcupado(true);
    try {
      await apiCliente.cancelarCita(marca.slug, id, motivo.trim() || null);
      setACancelar(null);
      setMotivo("");
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cancelar.");
    } finally {
      setOcupado(false);
    }
  }

  async function aceptar(id: string) {
    setOcupado(true);
    try {
      await apiCliente.aceptarPropuesta(marca.slug, id);
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo aceptar la hora.");
    } finally {
      setOcupado(false);
    }
  }

  if (!datos) {
    return (
      <Pantalla slug={marca.slug}>
        <div className="tope-seguro px-5 pb-6">
          {error ? <AvisoDeError>{error}</AvisoDeError> : <p className="text-[14px]">Un momento…</p>}
        </div>
      </Pantalla>
    );
  }

  const vacia =
    datos.proximas.length === 0 &&
    datos.sugeridas.length === 0 &&
    datos.solicitudes.length === 0 &&
    datos.anteriores.length === 0;

  // EL MAPA SE ARMA CON LA DIRECCIÓN, NO CON COORDENADAS: la clínica
  // tiene su dirección escrita y nadie cargó un punto en un mapa.
  const mapa = datos.clinica.direccion
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        `${datos.clinica.nombre} ${datos.clinica.direccion}`
      )}`
    : null;

  return (
    <Pantalla slug={marca.slug}>
      <div className="tope-seguro px-5 pb-8">
        <div className="flex items-center justify-between gap-3">
          <h1 className="m-0 text-[26px] font-bold leading-tight">Citas</h1>
          {datos.reservas.activo && (
            <Link
              to={`/c/${marca.slug}/pedir-cita`}
              className="rounded-full bg-primary px-4 py-2 text-[14px] font-bold text-sobre-primary no-underline"
            >
              Pedir cita
            </Link>
          )}
        </div>

        {error && <div className="mt-3"><AvisoDeError>{error}</AvisoDeError></div>}

        {vacia && (
          <div className="mt-6">
            <AvisoInformativo>
              Todavía no tiene citas.{" "}
              {datos.reservas.activo
                ? "Puede pedir una desde el botón de arriba."
                : "Llame a la clínica para agendar una."}
            </AvisoInformativo>
          </div>
        )}

        {/* --- PRÓXIMAS --- */}
        {datos.proximas.length > 0 && <Encabezado titulo="Próximas" />}
        {datos.proximas.map((c) => (
          <Tarjeta key={c.id}>
            <div className="flex items-start gap-3.5">
              <Calendarito fecha={c.fecha} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[16px] font-bold leading-tight">
                  {c.servicio ?? "Consulta"} · {c.paciente}
                </span>
                <span className="text-[13px] text-text-tenue-fuerte">
                  {cuando(c.fecha, c.hora)}
                  {c.medico ? ` · ${c.medico}` : ""}
                </span>
                <div className="mt-1">
                  <ChipEstado tono={c.estado === "confirmada" ? "ok" : "neutro"}>
                    {c.estado === "confirmada" ? "Confirmada" : "Pendiente de confirmar"}
                  </ChipEstado>
                </div>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {c.puedeCambiar ? (
                <>
                  <button
                    type="button"
                    onClick={() => navegar(`/c/${marca.slug}/pedir-cita?mover=${c.id}`)}
                    className="rounded-full border border-primary px-4 py-2 text-[13px] font-bold text-primary"
                  >
                    Cambiar hora
                  </button>
                  <button
                    type="button"
                    onClick={() => setACancelar(c.id)}
                    className="rounded-full border border-primary/15 px-4 py-2 text-[13px] font-semibold text-text-tenue-fuerte"
                  >
                    Cancelar
                  </button>
                </>
              ) : (
                datos.clinica.telefono && (
                  <a
                    href={`tel:${datos.clinica.telefono}`}
                    className="rounded-full border border-primary px-4 py-2 text-[13px] font-bold text-primary no-underline"
                  >
                    Llamar para cambiarla
                  </a>
                )
              )}
              {mapa && (
                <a
                  href={mapa}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full border border-primary/15 px-4 py-2 text-[13px] font-semibold text-text-tenue-fuerte no-underline"
                >
                  Cómo llegar
                </a>
              )}
            </div>

            {aCancelar === c.id && (
              <div className="mt-3 rounded-[14px] bg-background p-3">
                <label className="text-[13px] font-semibold" htmlFor={`motivo-${c.id}`}>
                  ¿Nos cuenta por qué? (opcional)
                </label>
                <textarea
                  id={`motivo-${c.id}`}
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  rows={2}
                  className="mt-1 w-full rounded-[12px] border border-primary/15 bg-surface p-2 text-[14px]"
                />
                <div className="mt-2 flex gap-2">
                  <BotonPrincipal onClick={() => void cancelar(c.id)} cargando={ocupado}>
                    Cancelar la cita
                  </BotonPrincipal>
                  <button
                    type="button"
                    onClick={() => setACancelar(null)}
                    className="shrink-0 rounded-[14px] px-4 text-[14px] font-semibold text-text-tenue-fuerte"
                  >
                    No
                  </button>
                </div>
              </div>
            )}
          </Tarjeta>
        ))}

        {/* --- LO QUE PIDIÓ Y TODAVÍA NO LE CONTESTARON --- */}
        {datos.solicitudes.length > 0 && <Encabezado titulo="Pedidas" />}
        {datos.solicitudes.map((s) => (
          <Tarjeta key={s.id}>
            <div className="flex items-start gap-3.5">
              <Calendarito fecha={s.fecha} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[16px] font-bold leading-tight">
                  {s.servicio ?? "Consulta"} · {s.paciente}
                </span>
                <span className="text-[13px] text-text-tenue-fuerte">
                  {cuando(s.fecha, s.hora)}
                </span>
                <span className="mt-1 text-[13px] text-text-tenue-fuerte">
                  {s.estado === "retenida"
                    ? "La clínica le va a confirmar. Le guardamos la hora mientras tanto."
                    : "La clínica le propone otra hora."}
                </span>
              </div>
            </div>
            {s.estado === "otra_hora" && s.propuestaFecha && s.propuestaHora && (
              <div className="mt-3 rounded-[14px] bg-primary/10 p-3">
                <p className="m-0 text-[14px] font-bold text-primary">
                  {cuando(s.propuestaFecha, s.propuestaHora)}
                </p>
                {s.respuesta && (
                  <p className="m-0 mt-1 text-[13px] text-text-tenue-fuerte">{s.respuesta}</p>
                )}
                <div className="mt-2">
                  <BotonPrincipal onClick={() => void aceptar(s.id)} cargando={ocupado}>
                    Me sirve esa hora
                  </BotonPrincipal>
                </div>
              </div>
            )}
          </Tarjeta>
        ))}

        {/* --- SUGERIDAS POR LA CLÍNICA --- */}
        {datos.sugeridas.length > 0 && <Encabezado titulo="Sugeridas por la clínica" />}
        {datos.sugeridas.map((g) => (
          <Tarjeta key={g.id}>
            <div className="flex items-start gap-3.5">
              {g.sugeridaPara ? (
                <Calendarito fecha={g.sugeridaPara} />
              ) : (
                <div className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-[14px] bg-primary/10 text-primary">
                  <IconoInfo />
                </div>
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[16px] font-bold leading-tight">
                  {g.titulo} · {g.paciente}
                </span>
                <span className="text-[13px] text-text-tenue-fuerte">
                  Sugerida por la clínica · sin hora todavía
                </span>
                {g.motivo && (
                  <span className="text-[13px] text-text-muted">{g.motivo}</span>
                )}
              </div>
            </div>
            {datos.reservas.activo && (
              <div className="mt-3">
                <Link
                  to={
                    `/c/${marca.slug}/pedir-cita?mascota=${g.pacienteId}` +
                    (g.servicioId ? `&servicio=${g.servicioId}` : "") +
                    `&sugerida=${g.id}`
                  }
                  className="inline-block rounded-full bg-primary px-4 py-2 text-[13px] font-bold text-sobre-primary no-underline"
                >
                  Elegir hora
                </Link>
              </div>
            )}
          </Tarjeta>
        ))}

        {/* --- ANTERIORES --- */}
        {datos.anteriores.length > 0 && <Encabezado titulo="Anteriores" />}
        {datos.anteriores.map((a) =>
          a.informeId ? (
            <Link
              key={a.id}
              to={`/c/${marca.slug}/informes/${a.informeId}`}
              className="mb-2 flex items-center justify-between gap-3 rounded-[18px] bg-surface p-4 no-underline"
            >
              <div className="flex min-w-0 flex-col">
                <span className="text-[15px] font-semibold text-text-primary">
                  {a.servicio ?? "Consulta"} · {a.paciente}
                </span>
                <span className="text-[13px] text-text-tenue-fuerte">
                  {a.fecha.slice(8, 10)}/{a.fecha.slice(5, 7)} · Informe disponible
                </span>
              </div>
              <IconoFlecha className="shrink-0 text-text-muted" />
            </Link>
          ) : (
            <div
              key={a.id}
              className="mb-2 flex flex-col rounded-[18px] bg-surface p-4"
            >
              <span className="text-[15px] font-semibold">
                {a.servicio ?? "Consulta"} · {a.paciente}
              </span>
              <span className="text-[13px] text-text-tenue-fuerte">
                {a.fecha.slice(8, 10)}/{a.fecha.slice(5, 7)}
              </span>
            </div>
          )
        )}
      </div>
    </Pantalla>
  );
}
