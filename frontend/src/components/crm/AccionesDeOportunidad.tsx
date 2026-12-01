import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Badge, Button, Input, Modal, Select, useToast } from "../ui";
import { Oportunidad, crmGestionApi } from "../../lib/crmGestionApi";

// ---------------------------------------------------------------------
// LAS CUATRO ACCIONES DE UNA FILA — revisión de la tarde del 2026-11-30,
// §3.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTO EXISTE
// ---------------------------------------------------------------------
//
// El 14 pedía «la acción a un clic» y la pantalla solo podía abrir la
// ficha del cliente. Una lista de cincuenta oportunidades sin acciones es
// una lista de cosas para mirar, y lo que no se puede trabajar no se
// trabaja.
//
// ---------------------------------------------------------------------
// LAS DECISIONES QUE SE NOTAN AL USARLO
// ---------------------------------------------------------------------
//
//   · CONTACTAR MUESTRA EL MENSAJE ANTES DE MANDARLO, y el mensaje es el
//     de verdad: sale de la misma plantilla que el envío
//     (`construirCorreo`). Un «mensaje sugerido» que no sea exactamente
//     el que se envía es una mentira cómoda.
//   · LLAMAR PIDE EL RESULTADO, no un «ya lo llamé». Cinco resultados, y
//     cada uno deja la oportunidad en un estado distinto: «no contesta»
//     NO la cierra y suma un intento, «no le interesa» la descarta, y
//     «número equivocado» tampoco la cierra —el dato malo es el
//     teléfono—.
//   · AGENDAR ABRE LA AGENDA con el cliente y la mascota cargados, y NO
//     marca la oportunidad como convertida: la conversión la decide la
//     cita cuando exista. Así «el CRM vendió esto» se audita contra una
//     cita de verdad y no contra un clic.
//   · DESCARTAR PIDE EL MOTIVO. Sin motivo, la lista se vacía y nadie
//     sabe por qué.
// ---------------------------------------------------------------------

const RESULTADOS = [
  { valor: "contesto", etiqueta: "Contestó", efecto: "Queda contactada y sigue abierta." },
  {
    valor: "agendo",
    etiqueta: "Contestó y agendó",
    efecto: "Queda contactada; la conversión la marca la cita cuando exista.",
  },
  {
    valor: "no_le_interesa",
    etiqueta: "No le interesa",
    efecto: "Se descarta con ese motivo. Un no del cliente se respeta.",
  },
  {
    valor: "numero_equivocado",
    etiqueta: "Número equivocado",
    efecto: "Sigue abierta: hay que corregir el teléfono en la ficha.",
  },
  {
    valor: "no_contesta",
    etiqueta: "No contesta",
    efecto: "Sigue abierta y queda el intento, para la próxima persona.",
  },
] as const;

export interface AccionesDeOportunidadProps {
  oportunidad: Oportunidad;
  onCambio: () => void;
  /**
   * Los tipos de oportunidad que tienen mensaje configurado.
   *
   * CON ESTO EL BOTÓN SABE SI TIENE ALGO QUE OFRECER antes de abrirse:
   * el §2 del paquete de la noche pide que «Contactar» nunca abra un
   * modal donde no se puede hacer nada. Si no viene —una pantalla que
   * todavía no lo pasa—, el botón se muestra: es lo que había, y
   * esconderlo por falta de un dato sería peor.
   */
  origenesConMensaje?: Set<string>;
}

export function AccionesDeOportunidad({
  oportunidad,
  onCambio,
  origenesConMensaje,
}: AccionesDeOportunidadProps) {
  const toast = useToast();
  const navegar = useNavigate();
  const [abierto, setAbierto] = useState<"contactar" | "llamar" | "descartar" | null>(null);

  const cerrada = oportunidad.estado !== "detectada" && oportunidad.estado !== "contactada";
  const puedeContactar = origenesConMensaje
    ? origenesConMensaje.has(oportunidad.origen)
    : undefined;

  return (
    <>
      <div className="flex flex-wrap justify-end gap-1">
        {!cerrada && (
          <>
            {/* DESACTIVADO ANTES DE ABRIRSE, no después: con el tipo sin
                mensaje configurado el botón dice por qué al pasar el
                mouse, en vez de abrir un modal con «Enviar» apagado. */}
            <button
              type="button"
              disabled={puedeContactar === false}
              title={
                puedeContactar === false
                  ? "Este tipo de oportunidad no tiene un mensaje configurado. Se escribe en " +
                    "Administración › Notificaciones, o trabájelo llamando."
                  : undefined
              }
              className={[
                "rounded px-2 py-1 text-xs underline",
                puedeContactar === false
                  ? "cursor-not-allowed text-text-muted no-underline"
                  : "text-primary hover:text-primary-hover",
              ].join(" ")}
              onClick={() => setAbierto("contactar")}
            >
              Contactar
            </button>
            <button
              type="button"
              className="rounded px-2 py-1 text-xs text-primary underline hover:text-primary-hover"
              onClick={() => setAbierto("llamar")}
            >
              Llamar
            </button>
            <button
              type="button"
              className="rounded px-2 py-1 text-xs text-primary underline hover:text-primary-hover"
              onClick={() => {
                // LA AGENDA, CON EL CLIENTE Y LA MASCOTA CARGADOS. Van
                // en la URL y no en un estado global: así el enlace se
                // puede compartir y el botón de atrás funciona.
                const q = new URLSearchParams({ propietario: oportunidad.propietarioId });
                if (oportunidad.pacienteId) q.set("paciente", oportunidad.pacienteId);
                q.set("oportunidad", oportunidad.id);
                navegar(`/agenda/calendario?${q.toString()}`);
              }}
            >
              Agendar
            </button>
            <button
              type="button"
              className="rounded px-2 py-1 text-xs text-text-muted underline hover:text-error"
              onClick={() => setAbierto("descartar")}
            >
              Descartar
            </button>
          </>
        )}
      </div>

      {abierto === "contactar" && (
        <ModalContactar
          oportunidad={oportunidad}
          onCerrar={() => setAbierto(null)}
          onHecho={() => {
            setAbierto(null);
            onCambio();
          }}
        />
      )}
      {abierto === "llamar" && (
        <ModalLlamar
          oportunidad={oportunidad}
          onCerrar={() => setAbierto(null)}
          onHecho={() => {
            setAbierto(null);
            onCambio();
          }}
        />
      )}
      {abierto === "descartar" && (
        <ModalDescartar
          oportunidad={oportunidad}
          onCerrar={() => setAbierto(null)}
          onHecho={() => {
            setAbierto(null);
            toast.exito("Descartada con su motivo.");
            onCambio();
          }}
        />
      )}
    </>
  );
}

function ModalContactar({
  oportunidad,
  onCerrar,
  onHecho,
}: {
  oportunidad: Oportunidad;
  onCerrar: () => void;
  onHecho: () => void;
}) {
  const toast = useToast();
  const [mensaje, setMensaje] = useState<{ asunto: string; cuerpo: string } | null>(null);
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    crmGestionApi
      .mensajeDeOportunidad(oportunidad.id)
      .then((r) => setMensaje(r.mensaje))
      .catch((e) => toast.error(e instanceof Error ? e.message : "No se pudo armar el mensaje."))
      .finally(() => setCargando(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oportunidad.id]);

  // EL MENSAJE SE EDITA (§2 del paquete de la noche del 2026-11-30). Lo
  // que había era una vista previa de solo lectura, y el backend tenía
  // un campo `mensaje` que no se usaba: se podía «editar» en el sentido
  // de que el parámetro existía, y lo editado no salía nunca.

  return (
    <Modal open onClose={onCerrar} title="Contactar por correo" ancho="lg" tipo="formulario">
      {cargando ? (
        <p className="text-sm text-text-muted">Armando el mensaje…</p>
      ) : !mensaje ? (
        <p className="rounded-lg bg-warning/15 px-3 py-2 text-sm text-text-primary">
          Este tipo de oportunidad no tiene un mensaje configurado. Se escribe una vez en
          Administración › Notificaciones › «Mensajes de las oportunidades», o se trabaja llamando.
        </p>
      ) : (
        <>
          <p className="text-sm text-text-secondary">
            Esto es lo que va a recibir {oportunidad.cliente}, con el nombre y el logo de su
            clínica. <strong>Puede cambiarlo antes de enviarlo</strong>: se manda lo que quede
            escrito acá.
          </p>
          <div className="mt-3 space-y-2">
            <Input
              label="Asunto"
              name="asuntoContacto"
              value={mensaje.asunto}
              onChange={(e) => setMensaje({ ...mensaje, asunto: e.target.value })}
            />
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-text-primary">Mensaje</span>
              <textarea
                rows={8}
                value={mensaje.cuerpo}
                onChange={(e) => setMensaje({ ...mensaje, cuerpo: e.target.value })}
                className="w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-none"
              />
            </label>
          </div>
          <p className="mt-1 text-xs text-text-muted">
            El texto base se configura por tipo de oportunidad en Administración › Notificaciones.
            Lo que escriba acá vale solo para este envío.
          </p>
          <p className="mt-2 text-xs text-text-muted">
            Antes de salir se comprueban dos cosas: que el cliente haya consentido recibir
            promociones y que la clínica tenga encendido este tipo de aviso. Si alguna falla, no se
            manda y se le dice por qué.
          </p>
        </>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onCerrar}>
          Cancelar
        </Button>
        <Button
          disabled={ocupado || !mensaje}
          onClick={async () => {
            setOcupado(true);
            try {
              const r = await crmGestionApi.contactarOportunidad(
                oportunidad.id,
                mensaje ? { asunto: mensaje.asunto, cuerpo: mensaje.cuerpo } : undefined
              );
              if (r.enviado) toast.exito(`Enviado: «${r.asunto}».`);
              else toast.aviso(r.motivo ?? "No se pudo enviar.");
              onHecho();
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "No se pudo enviar.");
            } finally {
              setOcupado(false);
            }
          }}
        >
          {ocupado ? "Enviando…" : "Enviar"}
        </Button>
      </div>
    </Modal>
  );
}

function ModalLlamar({
  oportunidad,
  onCerrar,
  onHecho,
}: {
  oportunidad: Oportunidad;
  onCerrar: () => void;
  onHecho: () => void;
}) {
  const toast = useToast();
  const [resultado, setResultado] = useState<string>("");
  const [nota, setNota] = useState("");
  const [previas, setPrevias] = useState<
    Array<{ resultado: string; nota: string | null; quien: string | null; cuando: string }>
  >([]);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    crmGestionApi
      .mensajeDeOportunidad(oportunidad.id)
      .then((r) => setPrevias(r.llamadas))
      .catch(() => setPrevias([]));
  }, [oportunidad.id]);

  const elegido = RESULTADOS.find((r) => r.valor === resultado);

  return (
    <Modal open onClose={onCerrar} title="Llamar y registrar el resultado" ancho="md" tipo="formulario">
      <p className="text-sm text-text-secondary">{oportunidad.titulo}</p>

      {previas.length > 0 && (
        <div className="mt-3 rounded-lg bg-background p-3">
          <p className="text-xs font-bold uppercase tracking-wide text-text-muted">
            Ya se intentó {previas.length} vez/veces
          </p>
          <ul className="mt-1 space-y-1 text-sm text-text-secondary">
            {previas.slice(0, 4).map((l, i) => (
              <li key={i}>
                {RESULTADOS.find((r) => r.valor === l.resultado)?.etiqueta ?? l.resultado}
                {l.quien ? ` · ${l.quien}` : ""} · {l.cuando.slice(0, 10)}
                {l.nota ? ` — ${l.nota}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-3">
        <Select
          label="En qué quedó"
          name="resultadoLlamada"
          value={resultado}
          onChange={(e) => setResultado(e.target.value)}
          options={[
            { value: "", label: "Elija el resultado…" },
            ...RESULTADOS.map((r) => ({ value: r.valor, label: r.etiqueta })),
          ]}
        />
      </div>
      {elegido && (
        <p className="mt-2 rounded-lg bg-info/10 px-3 py-2 text-sm text-text-primary">
          {elegido.efecto}
        </p>
      )}
      <div className="mt-3">
        <Input
          label="Nota (opcional)"
          name="notaLlamada"
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          placeholder="Vuelve de viaje el lunes"
        />
      </div>

      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onCerrar}>
          Cancelar
        </Button>
        <Button
          disabled={ocupado || !resultado}
          onClick={async () => {
            setOcupado(true);
            try {
              const r = await crmGestionApi.registrarLlamada(oportunidad.id, resultado, nota);
              toast.exito(r.lectura);
              onHecho();
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "No se pudo registrar.");
            } finally {
              setOcupado(false);
            }
          }}
        >
          {ocupado ? "Guardando…" : "Registrar"}
        </Button>
      </div>
    </Modal>
  );
}

function ModalDescartar({
  oportunidad,
  onCerrar,
  onHecho,
}: {
  oportunidad: Oportunidad;
  onCerrar: () => void;
  onHecho: () => void;
}) {
  const toast = useToast();
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);

  return (
    <Modal open onClose={onCerrar} title="Descartar la oportunidad" ancho="md" tipo="formulario">
      <p className="text-sm text-text-secondary">{oportunidad.titulo}</p>
      <p className="mt-2 text-sm text-text-muted">
        El motivo no es trámite: es lo que le dice a la próxima persona por qué esta oportunidad ya
        no está en la lista.
      </p>
      <div className="mt-3">
        <Input
          label="Motivo"
          name="motivoDescarte"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          placeholder="Se mudó de provincia"
        />
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onCerrar}>
          Cancelar
        </Button>
        <Button
          disabled={ocupado || motivo.trim().length < 3}
          onClick={async () => {
            setOcupado(true);
            try {
              await crmGestionApi.descartarOportunidad(oportunidad.id, motivo.trim());
              onHecho();
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "No se pudo descartar.");
            } finally {
              setOcupado(false);
            }
          }}
        >
          Descartar
        </Button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------
// LA BARRA DE SELECCIÓN MÚLTIPLE
// ---------------------------------------------------------------------
//
// Trabajar una bandeja de cincuenta oportunidades de a una es lo que hace
// que nadie la trabaje.
//
// LAS DOS ACCIONES «COMERCIALES» NO DUPLICAN NADA: guardar como segmento
// usa la regla `en_lista` del motor del 14 —la que el 16b agregó justo
// para esto— y la campaña se arma después SOBRE ESE SEGMENTO, con el
// camino normal. Un segundo camino para crear campañas sería un segundo
// lugar donde se puede equivocar la aprobación.
// ---------------------------------------------------------------------

export interface BarraDeSeleccionProps {
  ids: string[];
  personas: Array<{ id: string; nombre: string }>;
  onLimpiar: () => void;
  onCambio: () => void;
}

export function BarraDeSeleccion({
  ids,
  personas,
  onLimpiar,
  onCambio,
}: BarraDeSeleccionProps) {
  const toast = useToast();
  const navegar = useNavigate();
  const [accion, setAccion] = useState<"asignar" | "descartar" | "segmento" | null>(null);
  const [responsable, setResponsable] = useState("");
  const [motivo, setMotivo] = useState("");
  const [nombre, setNombre] = useState("Oportunidades");
  const [ocupado, setOcupado] = useState(false);

  if (ids.length === 0) return null;

  const avisar = (r: { tocadas: number; salteadas: number; avisos: string[] }) => {
    toast.exito(`${r.tocadas} oportunidad(es) actualizadas.`);
    // LO QUE SE SALTEÓ SE DICE. Una acción en bloque que toca 40 de 50 y
    // no lo menciona deja a alguien creyendo que tocó 50.
    for (const a of r.avisos) toast.aviso(a);
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/[0.08] p-3">
        <span className="text-sm font-semibold text-text-primary">
          {ids.length} seleccionada(s)
        </span>
        <Button variant="secondary" size="sm" onClick={() => setAccion("asignar")}>
          Asignar a…
        </Button>
        <Button variant="secondary" size="sm" onClick={() => setAccion("segmento")}>
          Guardar como segmento
        </Button>
        <Button variant="secondary" size="sm" onClick={() => setAccion("descartar")}>
          Descartar
        </Button>
        <button
          type="button"
          className="ml-auto text-xs text-text-muted underline hover:text-primary"
          onClick={onLimpiar}
        >
          quitar la selección
        </button>
      </div>

      {accion === "asignar" && (
        <Modal open onClose={() => setAccion(null)} title="Asignar a una persona" ancho="md" tipo="formulario">
          <p className="text-sm text-text-secondary">
            {ids.length} oportunidad(es). Las que ya estén cerradas no se reasignan: su trabajo ya
            pasó.
          </p>
          <div className="mt-3">
            <Select
              label="Responsable"
              name="responsableBloque"
              value={responsable}
              onChange={(e) => setResponsable(e.target.value)}
              options={[
                { value: "", label: "Sin responsable" },
                ...personas.map((p) => ({ value: p.id, label: p.nombre })),
              ]}
            />
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAccion(null)}>
              Cancelar
            </Button>
            <Button
              disabled={ocupado}
              onClick={async () => {
                setOcupado(true);
                try {
                  avisar(await crmGestionApi.asignarVarias(ids, responsable || null));
                  setAccion(null);
                  onLimpiar();
                  onCambio();
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "No se pudo.");
                } finally {
                  setOcupado(false);
                }
              }}
            >
              Asignar
            </Button>
          </div>
        </Modal>
      )}

      {accion === "descartar" && (
        <Modal open onClose={() => setAccion(null)} title="Descartar en bloque" ancho="md" tipo="formulario">
          <p className="text-sm text-text-secondary">
            {ids.length} oportunidad(es) con <strong>el mismo motivo</strong>. Si los motivos son
            distintos, conviene de a una.
          </p>
          <div className="mt-3">
            <Input
              label="Motivo"
              name="motivoBloque"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Campaña del mes pasado ya cubrió a estos clientes"
            />
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAccion(null)}>
              Cancelar
            </Button>
            <Button
              disabled={ocupado || motivo.trim().length < 3}
              onClick={async () => {
                setOcupado(true);
                try {
                  avisar(await crmGestionApi.descartarVarias(ids, motivo.trim()));
                  setAccion(null);
                  onLimpiar();
                  onCambio();
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "No se pudo.");
                } finally {
                  setOcupado(false);
                }
              }}
            >
              Descartar
            </Button>
          </div>
        </Modal>
      )}

      {accion === "segmento" && (
        <Modal
          open
          onClose={() => setAccion(null)}
          title="Guardar como segmento"
          ancho="md"
          tipo="formulario"
        >
          <p className="text-sm text-text-secondary">
            Los clientes de estas {ids.length} oportunidades quedan como un segmento del CRM, listo
            para armarle una campaña.
          </p>
          <p className="mt-2 rounded-lg bg-warning/15 px-3 py-2 text-sm text-text-primary">
            <strong>Es una foto, no una regla.</strong> A diferencia de los demás segmentos, este no
            se recalcula: guarda estos clientes y nada más. Por eso el nombre lleva la fecha.
          </p>
          <div className="mt-3">
            <Input
              label="Nombre del segmento"
              name="nombreSegmentoBloque"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
            />
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAccion(null)}>
              Cancelar
            </Button>
            <Button
              disabled={ocupado || nombre.trim().length < 3}
              onClick={async () => {
                setOcupado(true);
                try {
                  const r = await crmGestionApi.segmentoDesdeOportunidades(ids, nombre.trim());
                  toast.exito(
                    `Segmento guardado con ${r.clientes} cliente(s). Ya se le puede armar una campaña.`
                  );
                  setAccion(null);
                  onLimpiar();
                  navegar("/crm?tab=campanas");
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "No se pudo.");
                } finally {
                  setOcupado(false);
                }
              }}
            >
              Guardar
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}

/** El nivel de riesgo, como etiqueta de color. Se usa en la lista. */
export function EtiquetaDeEstado({ oportunidad }: { oportunidad: Oportunidad }) {
  if (oportunidad.enEspera) {
    return (
      <Badge variant="neutral" title="El cliente tiene otra de mayor valor">
        en espera
      </Badge>
    );
  }
  return (
    <Badge variant={oportunidad.estado === "contactada" ? "info" : "warning"}>
      {oportunidad.estado}
    </Badge>
  );
}
