import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ConversacionDelAsistente,
  MensajeDelAsistente,
  OfertaDeHoras,
  apiCliente,
  descargarAutenticado,
  tokenGuardado,
  urlDeApi,
} from "../apiCliente";
import {
  AvisoDeError,
  AvisoInformativo,
  BotonVolver,
  IconoCamara,
  Pantalla,
} from "../componentes";
import { useMarca } from "../marca";
import { reducirParaEnviar } from "../recorteDeFoto";

// ---------------------------------------------------------------------
// PANTALLAS 21 Y 22 · EL ASISTENTE — fase 4, punto 4.
//
// ---------------------------------------------------------------------
// LAS DOS PANTALLAS SON UNA
// ---------------------------------------------------------------------
//
// La 22 («el asistente agenda») no es otra pantalla: son las horas que
// aparecen dentro del mismo mensaje cuando el asistente deriva. Hacer
// una pantalla aparte obligaría a salir de la conversación justo cuando
// el cliente acaba de entender que su mascota necesita a la doctora, y
// volver después a leer lo que le dijeron.
//
// ---------------------------------------------------------------------
// LA URGENCIA SE VE DISTINTA
// ---------------------------------------------------------------------
//
// Un mensaje de urgencia lleva el teléfono en un botón de llamar, no en
// texto. Quien está asustado no copia un número: toca.
// ---------------------------------------------------------------------

const TOPE_FOTOS = 3;

function Burbuja({
  m,
  slug,
  alAgendar,
  agendando,
}: {
  m: MensajeDelAsistente;
  slug: string;
  alAgendar: (o: OfertaDeHoras, hora: { hora: string; medicoId: string }) => void;
  agendando: boolean;
}) {
  const mio = m.rol === "cliente";
  return (
    <div className={`flex flex-col gap-1.5 ${mio ? "items-end" : "items-start"}`}>
      <div
        className={[
          "max-w-[85%] whitespace-pre-wrap rounded-[18px] px-3.5 py-2.5 text-[15px] leading-snug",
          mio ? "bg-primary text-sobre-primary" : "bg-surface",
          m.urgencia && !mio ? "ring-2" : "",
        ].join(" ")}
        style={
          m.urgencia && !mio
            ? { boxShadow: "0 0 0 2px rgb(var(--estado-alerta-borde))" }
            : undefined
        }
      >
        {m.texto}
      </div>

      {m.fotos.length > 0 && (
        <div className="flex max-w-[85%] flex-wrap gap-1.5">
          {m.fotos.map((f) => (
            <FotoDelMensaje key={f.archivoId} slug={slug} archivoId={f.archivoId} />
          ))}
        </div>
      )}

      {m.horasOfrecidas && (
        <div className="flex w-full max-w-[85%] flex-col gap-2 rounded-[18px] bg-surface p-3.5">
          <span className="text-[14px] font-bold">
            {m.horasOfrecidas.etiqueta} · {m.horasOfrecidas.fecha}
          </span>
          <div className="flex flex-wrap gap-2">
            {m.horasOfrecidas.horas.map((h) => (
              <button
                key={`${h.hora}-${h.medicoId}`}
                type="button"
                disabled={agendando}
                onClick={() => alAgendar(m.horasOfrecidas!, h)}
                className="min-h-[42px] rounded-[12px] border-2 border-primary bg-transparent px-3.5 text-[15px] font-bold text-primary disabled:opacity-60"
              >
                {h.hora}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function FotoDelMensaje({ slug, archivoId }: { slug: string; archivoId: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    void descargarAutenticado(slug, `/app-cliente/mi/asistente/fotos/${archivoId}`).then((r) => {
      if (vivo && r) setSrc(r.url);
    });
    return () => {
      vivo = false;
    };
  }, [slug, archivoId]);
  if (!src) return null;
  return (
    <img
      src={src}
      alt="Foto que usted envió"
      className="h-[72px] w-[72px] rounded-[12px] object-cover"
    />
  );
}

function AvisoDeLaPrimeraVez({ alAceptar }: { alAceptar: () => void }) {
  return (
    <div className="flex flex-col gap-3 rounded-[18px] bg-surface p-5">
      <span className="text-[17px] font-bold leading-tight">Antes de empezar</span>
      <span className="text-[15px] leading-snug">
        Este asistente es una <strong>inteligencia artificial</strong>: orienta, pero no reemplaza
        a la veterinaria. No diagnostica, no receta y no cambia ningún tratamiento.
      </span>
      <span className="text-[15px] leading-snug">
        Lo que usted escriba y las fotos que mande quedan en el expediente de su mascota, para que
        la clínica los vea.
      </span>
      <span className="text-[15px] font-semibold leading-snug">
        Esta app no atiende emergencias. Si es urgente, llame a la clínica.
      </span>
      <button
        type="button"
        onClick={alAceptar}
        className="min-h-[50px] w-full rounded-[14px] bg-primary text-[15px] font-bold text-sobre-primary"
      >
        Entendido
      </button>
    </div>
  );
}

export function Asistente() {
  const marca = useMarca();
  const navegar = useNavigate();
  const { id: pacienteId = "" } = useParams();

  const [estado, setEstado] = useState<{
    disponible: boolean;
    desde: string;
    hasta: string;
    avisoAceptado: boolean;
  } | null>(null);
  const [conversacion, setConversacion] = useState<ConversacionDelAsistente | null>(null);
  const [texto, setTexto] = useState("");
  const [fotos, setFotos] = useState<Array<{ archivoId: string; vistaPrevia: string }>>([]);
  const [enviando, setEnviando] = useState(false);
  const [agendando, setAgendando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [telefono, setTelefono] = useState<string | null>(null);
  const finDeLaLista = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let vivo = true;
    void Promise.all([
      apiCliente.asistente(marca.slug),
      apiCliente.conversacion(marca.slug, pacienteId),
    ])
      .then(([e, c]) => {
        if (!vivo) return;
        setEstado(e);
        setConversacion(c.conversacion);
      })
      .catch((err) => {
        if (vivo) setError(err instanceof Error ? err.message : "No se pudo cargar.");
      });
    return () => {
      vivo = false;
    };
  }, [marca.slug, pacienteId]);

  useEffect(() => {
    finDeLaLista.current?.scrollIntoView({ block: "end" });
  }, [conversacion?.mensajes.length]);

  const recargar = () =>
    apiCliente
      .conversacion(marca.slug, pacienteId)
      .then((c) => setConversacion(c.conversacion))
      .catch(() => undefined);

  const agregarFoto = async (archivo: File) => {
    if (fotos.length >= TOPE_FOTOS) {
      setError(`Puede enviar hasta ${TOPE_FOTOS} fotos por mensaje.`);
      return;
    }
    setError(null);
    try {
      const lista = await reducirParaEnviar(archivo);
      const cuerpo = new FormData();
      cuerpo.append("foto", lista, archivo.name);
      const r = await fetch(urlDeApi(`/app-cliente/mi/asistente/${pacienteId}/foto`), {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenGuardado(marca.slug) ?? ""}` },
        body: cuerpo,
      });
      const datos = (await r.json()) as { archivoId?: string; error?: string };
      if (!r.ok || !datos.archivoId) {
        setError(datos.error ?? "No se pudo subir la foto.");
        return;
      }
      setFotos((previas) => [
        ...previas,
        { archivoId: datos.archivoId!, vistaPrevia: URL.createObjectURL(lista) },
      ]);
    } catch {
      setError("No se pudo subir la foto.");
    }
  };

  const enviar = async () => {
    const limpio = texto.trim();
    if (limpio.length < 2 || enviando) return;
    setEnviando(true);
    setError(null);
    setTelefono(null);
    try {
      const r = await apiCliente.consultarAlAsistente(
        marca.slug,
        pacienteId,
        limpio,
        fotos.map((f) => f.archivoId)
      );
      setTexto("");
      setFotos([]);
      if (!r.ok) setError(r.mensaje);
      if (r.urgencia && r.telefono) setTelefono(r.telefono);
      await recargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo enviar.");
    } finally {
      setEnviando(false);
    }
  };

  const agendar = async (o: OfertaDeHoras, h: { hora: string; medicoId: string }) => {
    if (!conversacion || agendando) return;
    setAgendando(true);
    setError(null);
    try {
      await apiCliente.agendarConElAsistente(marca.slug, pacienteId, {
        conversacionId: conversacion.id,
        servicioId: o.servicioId,
        medicoId: h.medicoId,
        fecha: o.fecha,
        hora: h.hora,
      });
      await recargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo agendar.");
    } finally {
      setAgendando(false);
    }
  };

  // EL ASISTENTE APAGADO NO SE MUESTRA GRIS: se vuelve a la ficha. La
  // entrada tampoco existe en ese caso; esto es para quien llegue por
  // una URL guardada.
  if (estado && !estado.disponible) {
    return (
      <Pantalla slug={marca.slug}>
        <div className="tope-seguro flex flex-col gap-3.5 px-5 pb-8">
          <div className="flex items-center gap-3">
            <BotonVolver a={`/c/${marca.slug}/mascotas/${pacienteId}`} />
            <h1 className="m-0 text-[20px] font-bold leading-tight">Asistente</h1>
          </div>
          <AvisoInformativo>
            Esta clínica no tiene el asistente disponible por ahora.
          </AvisoInformativo>
        </div>
      </Pantalla>
    );
  }

  if (estado && !estado.avisoAceptado) {
    return (
      <Pantalla slug={marca.slug}>
        <div className="tope-seguro flex flex-col gap-3.5 px-5 pb-8">
          <div className="flex items-center gap-3">
            <BotonVolver a={`/c/${marca.slug}/mascotas/${pacienteId}`} />
            <h1 className="m-0 text-[20px] font-bold leading-tight">Asistente</h1>
          </div>
          <AvisoDeLaPrimeraVez
            alAceptar={() => {
              void apiCliente
                .aceptarAvisoDelAsistente(marca.slug)
                .then(() => setEstado((e) => (e ? { ...e, avisoAceptado: true } : e)))
                .catch(() => setError("No se pudo guardar."));
            }}
          />
        </div>
      </Pantalla>
    );
  }

  return (
    <Pantalla slug={marca.slug} conBarra={false}>
      <div className="flex min-h-[100dvh] flex-col">
        <div className="tope-seguro flex items-center gap-3 px-5 pb-3">
          <BotonVolver a={`/c/${marca.slug}/mascotas/${pacienteId}`} />
          <h1 className="m-0 flex-1 truncate text-[20px] font-bold leading-tight">
            {conversacion?.paciente ?? "Asistente"}
          </h1>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 pb-3">
          {(conversacion?.mensajes.length ?? 0) === 0 && (
            <AvisoInformativo>
              Cuénteme qué le preocupa de su mascota. Puedo orientarle con lo que la clínica tiene
              registrado, y decirle cuándo conviene traerla.
            </AvisoInformativo>
          )}

          {conversacion?.mensajes.map((m) => (
            <Burbuja
              key={m.id}
              m={m}
              slug={marca.slug}
              alAgendar={(o, h) => void agendar(o, h)}
              agendando={agendando}
            />
          ))}

          {telefono && (
            <a
              href={`tel:${telefono.replace(/[^0-9+]/g, "")}`}
              className="flex min-h-[52px] items-center justify-center rounded-[14px] bg-primary text-[16px] font-bold text-sobre-primary no-underline"
            >
              Llamar a la clínica ahora
            </a>
          )}

          {error && <AvisoDeError>{error}</AvisoDeError>}
          <div ref={finDeLaLista} />
        </div>

        <div
          className="pie-seguro flex shrink-0 flex-col gap-2 border-t bg-surface px-4 pb-2 pt-2.5"
          style={{ borderColor: "rgb(var(--color-borde))" }}
        >
          {fotos.length > 0 && (
            <div className="flex gap-1.5">
              {fotos.map((f) => (
                <img
                  key={f.archivoId}
                  src={f.vistaPrevia}
                  alt=""
                  className="h-[48px] w-[48px] rounded-[10px] object-cover"
                />
              ))}
            </div>
          )}
          <div className="flex items-end gap-2">
            <label className="flex h-[44px] w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-[12px] border-2 border-primary text-primary">
              <IconoCamara tamano={20} />
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const archivo = e.target.files?.[0];
                  e.target.value = "";
                  if (archivo) void agregarFoto(archivo);
                }}
              />
            </label>
            <textarea
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              rows={1}
              placeholder="Escriba su consulta"
              className="min-h-[44px] max-h-[120px] flex-1 resize-none rounded-[12px] border px-3 py-2.5 text-[15px]"
              style={{ borderColor: "rgb(var(--color-borde))" }}
            />
            <button
              type="button"
              onClick={() => void enviar()}
              disabled={enviando || texto.trim().length < 2}
              className="h-[44px] shrink-0 rounded-[12px] bg-primary px-4 text-[15px] font-bold text-sobre-primary disabled:opacity-50"
            >
              {enviando ? "…" : "Enviar"}
            </button>
          </div>
          <button
            type="button"
            onClick={() => navegar(`/c/${marca.slug}/pedir-cita`)}
            className="bg-transparent pb-1 text-[13px] font-semibold text-text-tenue-fuerte"
          >
            Prefiero pedir una cita
          </button>
        </div>
      </div>
    </Pantalla>
  );
}
