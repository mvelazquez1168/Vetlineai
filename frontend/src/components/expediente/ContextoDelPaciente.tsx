import { useEffect, useState } from "react";
import { AvatarDeMascota } from "../paciente/AvatarDeMascota";
import { Icono, NombreIcono } from "../ui/Icono";
import {
  EncabezadoExpediente,
  EventoHistoria,
  TendenciaSigno,
  expedienteApi,
} from "../../lib/expedienteApi";
import { formatearFechaCorta } from "../../lib/formatFecha";
import { useAuth } from "../../hooks/useAuth";

// ---------------------------------------------------------------------
// CONTEXTO DEL PACIENTE — pedido del 2026-11-28.
//
// Va en la columna derecha de la atención, debajo de lo cargado. El
// problema que resuelve: el médico que está escribiendo el Subjetivo ya
// dejó atrás la cabecera del paciente, y lo que necesita recordar
// —que es alérgico, que muerde, que arrastra una cardiopatía, cuándo
// vino la última vez y por qué— quedó cuatro pantallas más arriba.
//
// NO CONSULTA NADA NUEVO que la ficha no sepa. La cabecera del
// expediente ya trae alertas, alergias, problemas, medicación activa y
// el último peso; de acá sale todo eso. Lo único que se pide aparte es
// la última visita —de la línea de tiempo— y la tendencia del peso, que
// es una llamada que la pestaña de arriba ya hace para otra tarjeta.
//
// LOS BLOQUES VACÍOS NO SE DIBUJAN, y la tarjeta entera tampoco si no
// hay ninguno. Un «sin alergias registradas» al lado de un «sin
// tratamientos activos» y un «sin visitas previas» ocupa media columna
// para no decir nada, y entrena a la vista a saltearse justo el lugar
// donde un día va a decir «alérgico a la penicilina».
//
// NO REPITE LA FRANJA DE ALERTAS de arriba por gusto: la franja se ve
// cuando se entra a la ficha, y esto se ve cuando ya se bajó. Son el
// mismo dato en los dos momentos en que hace falta.
// ---------------------------------------------------------------------

export interface ContextoDelPacienteProps {
  pacienteId: string;
  /** La cabecera que la pestaña de arriba ya cargó. */
  encabezado: EncabezadoExpediente | null;
}

const ICONO_ALERTA: Record<string, NombreIcono> = {
  alergia: "aviso",
  manejo: "aviso",
  cronico: "clinico",
  preventivo: "vacuna",
  saldo: "caja",
  hallazgo: "clinico",
  estudio: "recibidos",
};

const COLOR_SEVERIDAD: Record<string, string> = {
  alta: "text-error",
  media: "text-warning",
  baja: "text-text-muted",
};

export function ContextoDelPaciente({ pacienteId, encabezado }: ContextoDelPacienteProps) {
  const { zonaHoraria } = useAuth();
  const [ultimaVisita, setUltimaVisita] = useState<EventoHistoria | null>(null);
  const [tendenciaPeso, setTendenciaPeso] = useState<TendenciaSigno | null>(null);

  useEffect(() => {
    let vivo = true;
    // En serie y no con Promise.all: son dos llamadas chicas y nada de
    // esto es urgente. Que fallen no puede romper la atención —es
    // contexto, no el expediente—, así que los dos `catch` tragan.
    expedienteApi
      .lineaDeTiempo(pacienteId, { tipo: "visita" })
      .then((r) => vivo && setUltimaVisita(r.eventos[0] ?? null))
      .catch(() => undefined)
      .then(() => expedienteApi.tendenciaSignos(pacienteId))
      .then((r) => vivo && setTendenciaPeso(r?.tendencias.find((t) => t.signo === "peso") ?? null))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [pacienteId]);

  const alertas = encabezado?.alertas ?? [];
  const alergias = encabezado?.alergias ?? [];
  const problemas = encabezado?.problemas ?? [];
  const medicacion = encabezado?.medicacionActiva ?? [];
  const caracter = encabezado?.paciente?.caracter ? String(encabezado.paciente.caracter) : null;
  const peso = encabezado?.pesoActual ?? null;

  // Los preventivos vencidos o por vencer ya vienen resueltos como
  // alertas: el cálculo de «vencida» vive en el backend y no se repite
  // acá (sería una segunda fuente para la misma pregunta).
  const preventivos = alertas.filter((a) => a.tipo === "preventivo");
  const deCuidado = alertas.filter((a) => a.tipo === "alergia" || a.tipo === "manejo");

  const hayAlgo =
    deCuidado.length > 0 ||
    alergias.length > 0 ||
    problemas.length > 0 ||
    medicacion.length > 0 ||
    preventivos.length > 0 ||
    caracter !== null ||
    peso !== null ||
    ultimaVisita !== null;

  if (!hayAlgo) return null;

  // La tendencia del peso, en una palabra. Dos mediciones alcanzan: la
  // última contra la anterior. Con una sola no se dice nada, porque una
  // sola medición no es una tendencia.
  let flechaPeso: { icono: NombreIcono; color: string; texto: string } | null = null;
  const puntos = tendenciaPeso?.puntos ?? [];
  if (puntos.length >= 2) {
    const ultimo = puntos[puntos.length - 1].valor;
    const previo = puntos[puntos.length - 2].valor;
    const diferencia = ultimo - previo;
    const porcentaje = previo !== 0 ? (diferencia / previo) * 100 : 0;
    if (Math.abs(porcentaje) >= 5) {
      flechaPeso = {
        icono: diferencia > 0 ? "tendencia-sube" : "tendencia-baja",
        // Ni subir ni bajar es bueno o malo por sí mismo en un paciente
        // —un cachorro tiene que subir—, así que el color es neutro y lo
        // que se marca es que CAMBIÓ.
        color: "text-text-muted",
        texto: `${diferencia > 0 ? "+" : ""}${diferencia.toFixed(1)} kg desde la visita anterior`,
      };
    } else {
      flechaPeso = { icono: "check", color: "text-text-muted", texto: "estable" };
    }
  }

  // LA FOTO, en la columna donde el médico está mirando mientras
  // escribe. Acá NO se puede cambiar: es una tarjeta de consulta en
  // medio de una atención abierta, y abrir un selector de archivos sobre
  // un SOAP a medio escribir es la forma de perder lo escrito. Se cambia
  // en la ficha o en «Editar ficha».
  const fotoUrl = (encabezado?.paciente?.foto_url as string | null) ?? null;
  const nombreDelPaciente = (encabezado?.paciente?.nombre as string | null) ?? null;

  return (
    <div className="rounded-2xl border border-black/5 bg-surface p-4 shadow-sm">
      <div className="flex items-center gap-3">
        <AvatarDeMascota fotoUrl={fotoUrl} nombre={nombreDelPaciente} tamano={40} />
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wide text-text-muted">
            Contexto del paciente
          </p>
          {nombreDelPaciente && (
            <p className="truncate text-sm font-semibold text-text-primary">
              {nombreDelPaciente}
            </p>
          )}
        </div>
      </div>

      {(deCuidado.length > 0 || alergias.length > 0 || caracter) && (
        <Bloque titulo="Hay que tener cuidado">
          {deCuidado.map((a, i) => (
            <Linea
              key={`c${i}`}
              icono={ICONO_ALERTA[a.tipo] ?? "aviso"}
              color={COLOR_SEVERIDAD[a.severidad] ?? "text-text-muted"}
              texto={a.texto}
            />
          ))}
          {/* Las alergias se listan aunque ya estén entre las alertas:
              una alergia sin severidad alta no genera alerta, y de todas
              formas hay que verla antes de recetar. */}
          {alergias
            .filter((al) => !deCuidado.some((a) => a.texto.includes(al.sustancia)))
            .map((al) => (
              <Linea
                key={al.id}
                icono="aviso"
                color="text-error"
                texto={`Alérgico a ${al.sustancia}`}
              />
            ))}
          {caracter && <Linea icono="paciente" color="text-text-muted" texto={caracter} />}
        </Bloque>
      )}

      {problemas.length > 0 && (
        <Bloque titulo="Problemas permanentes">
          {problemas.map((p) => (
            <Linea key={p.id} icono="clinico" color="text-text-muted" texto={p.descripcion} />
          ))}
        </Bloque>
      )}

      {ultimaVisita && (
        <Bloque titulo="Última visita">
          <Linea
            icono="hora"
            color="text-text-muted"
            texto={`${formatearFechaCorta(ultimaVisita.fecha, zonaHoraria)} · ${ultimaVisita.titulo}`}
          />
          {ultimaVisita.detalle && (
            <p className="pl-6 text-xs text-text-muted">{ultimaVisita.detalle}</p>
          )}
        </Bloque>
      )}

      {preventivos.length > 0 && (
        <Bloque titulo="Vacunas y desparasitaciones">
          {preventivos.map((a, i) => (
            <Linea
              key={`p${i}`}
              icono="vacuna"
              color={COLOR_SEVERIDAD[a.severidad] ?? "text-text-muted"}
              texto={a.texto}
            />
          ))}
        </Bloque>
      )}

      {medicacion.length > 0 && (
        <Bloque titulo="Tratamientos activos">
          {medicacion.map((m) => (
            <Linea
              key={m.receta_id + m.medicamento}
              icono="producto"
              color="text-text-muted"
              texto={[m.medicamento, m.dosis, m.frecuencia].filter(Boolean).join(" · ")}
            />
          ))}
        </Bloque>
      )}

      {peso !== null && (
        <Bloque titulo="Último peso">
          <div className="flex items-baseline gap-2">
            <span className="text-lg font-bold text-text-primary">{peso} kg</span>
            {flechaPeso && (
              <span className={["flex items-center gap-1 text-xs", flechaPeso.color].join(" ")}>
                <Icono nombre={flechaPeso.icono} tamano={14} />
                {flechaPeso.texto}
              </span>
            )}
          </div>
        </Bloque>
      )}
    </div>
  );
}

function Bloque({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="mt-3 border-t border-black/5 pt-3 first:mt-2 first:border-0 first:pt-0">
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
        {titulo}
      </p>
      <div className="space-y-1">{children}</div>
    </div>
  );
}

function Linea({
  icono,
  color,
  texto,
}: {
  icono: NombreIcono;
  color: string;
  texto: string;
}) {
  return (
    <p className="flex items-start gap-2 text-sm text-text-primary">
      <span className={["mt-0.5 flex-shrink-0", color].join(" ")}>
        <Icono nombre={icono} tamano={14} />
      </span>
      <span>{texto}</span>
    </p>
  );
}
