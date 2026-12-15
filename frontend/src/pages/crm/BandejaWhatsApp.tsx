import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  EmptyState,
  LoadingState,
  Modal,
  Select,
  useToast,
} from "../../components/ui";
import { Bandeja, EnvioDeWhatsApp, whatsappApi } from "../../lib/whatsappApi";
import { etiquetaDeTipoDeAviso } from "../../lib/etiquetas";
import {
  ComoAbrirWhatsApp,
  abrirWhatsApp,
  comoAbrirWhatsApp,
  guardarComoAbrirWhatsApp,
} from "../../lib/abrirWhatsApp";

// ---------------------------------------------------------------------
// LA BANDEJA DE WHATSAPP — prompt 20, §3
//
// ---------------------------------------------------------------------
// QUÉ HACE ESTA PANTALLA
// ---------------------------------------------------------------------
//
// El sistema armó los mensajes del día; acá recepción los despacha. Un
// clic abre WhatsApp con el chat del cliente y el texto ya escrito, y
// solo falta pulsar enviar en WhatsApp.
//
// ---------------------------------------------------------------------
// POR QUÉ ABRIR ES UN PASO Y NO UN EFECTO DEL CLIC
// ---------------------------------------------------------------------
//
// Porque antes de abrir WhatsApp el servidor hace dos cosas que no se
// pueden hacer en el navegador:
//
//   1. **toma el envío**, para que dos personas de recepción no manden
//      el mismo mensaje. Si otra ya lo tomó, acá se dice quién;
//   2. **vuelve a preguntar si se puede enviar**. Entre que el aviso se
//      creó (de madrugada) y ahora, el cliente puede haber retirado el
//      consentimiento o la mascota puede haber fallecido. En ese caso el
//      envío queda omitido y **no se abre WhatsApp**.
//
// ---------------------------------------------------------------------
// «ENVIADO» LO AFIRMA UNA PERSONA
// ---------------------------------------------------------------------
//
// WhatsApp no le contesta al sistema, así que nadie puede saber desde
// acá si el mensaje salió. Lo marca recepción, y por eso se puede
// corregir con «No se envió» el mismo día.
// ---------------------------------------------------------------------

/** El orden del prompt, dicho en palabras para la pantalla. */
function urgencia(prioridad: number): { etiqueta: string; variante: "error" | "warning" | "neutral" } {
  if (prioridad <= 15) return { etiqueta: "Urgente", variante: "error" };
  if (prioridad <= 30) return { etiqueta: "Del día", variante: "warning" };
  return { etiqueta: "Puede esperar", variante: "neutral" };
}

const RESULTADOS = [
  { codigo: "respondio", etiqueta: "Respondió" },
  { codigo: "agendo", etiqueta: "Agendó" },
  { codigo: "no_le_interesa", etiqueta: "No le interesa" },
  { codigo: "numero_equivocado", etiqueta: "Número equivocado" },
  { codigo: "sin_respuesta", etiqueta: "Sin respuesta" },
] as const;

export function BandejaWhatsApp() {
  const toast = useToast();
  const navegar = useNavigate();
  const [bandeja, setBandeja] = useState<Bandeja | null>(null);
  const [todos, setTodos] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [editando, setEditando] = useState<EnvioDeWhatsApp | null>(null);
  const [texto, setTexto] = useState("");
  const [omitiendo, setOmitiendo] = useState<EnvioDeWhatsApp | null>(null);
  const [motivo, setMotivo] = useState("numero_equivocado");
  // CÓMO ABRE WHATSAPP ESTE NAVEGADOR. `null` = todavía no se preguntó.
  const [comoAbrir, setComoAbrir] = useState<ComoAbrirWhatsApp | null>(comoAbrirWhatsApp());
  // El envío que está esperando la respuesta de «¿dónde lo abro?».
  const [preguntando, setPreguntando] = useState<EnvioDeWhatsApp | null>(null);
  const [nota, setNota] = useState("");

  const recargar = () => {
    whatsappApi
      .bandeja(todos)
      .then(setBandeja)
      .catch(() => {
        // `canalActivo: true` Y NO `false`: si la llamada falló, no
        // sabemos si el canal está apagado, y decirlo sería inventar un
        // motivo. Con `true` la pantalla muestra el vacío de siempre y
        // el aviso de error.
        toast.error("No se pudo cargar la bandeja.");
        setBandeja({ filas: [], porTipo: [], motivos: [], canalActivo: true });
      });
  };

  useEffect(recargar, [todos]);

  if (!bandeja) return <LoadingState />;

  const pendientes = bandeja.filas.filter(
    (f) => f.estado === "pendiente" || f.estado === "abierto"
  );

  const abrir = async (envio: EnvioDeWhatsApp, como?: ComoAbrirWhatsApp) => {
    // LA PRIMERA VEZ SE PREGUNTA, y recién después se toma el envío: si
    // se tomara antes, quien cierre el diálogo dejaría el envío «abierto»
    // sin haber mandado nada, y recepción lo vería bloqueado diez
    // minutos (MINUTOS_PARA_SOLTAR_ABIERTO).
    const eleccion = como ?? comoAbrir;
    if (!eleccion) {
      setPreguntando(envio);
      return;
    }
    setOcupado(true);
    try {
      const r = await whatsappApi.abrir(envio.id);
      // WHATSAPP SE ABRE DESPUÉS DE QUE EL SERVIDOR DIJO QUE SÍ.
      // Abrirlo antes sería abrir WhatsApp para un envío que el servidor
      // va a rechazar — y el mensaje ya estaría escrito en la pantalla
      // del cliente.
      //
      // EL ENLACE LO ARMA EL NAVEGADOR y no el servidor: depende de cómo
      // abre ESTE dispositivo, que el servidor no sabe ni tiene por qué
      // saber. `r.enlace` sigue llegando y queda sin usar a propósito —es
      // el `wa.me` de antes, que pasaba por la página intermedia—.
      abrirWhatsApp(eleccion, r.telefonoE164, r.texto);
      recargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo abrir ese envío.");
      recargar();
    } finally {
      setOcupado(false);
    }
  };

  const marcar = async (envio: EnvioDeWhatsApp) => {
    setOcupado(true);
    try {
      await whatsappApi.marcarEnviado(envio.id);
      recargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo marcar.");
    } finally {
      setOcupado(false);
    }
  };

  const accion = async (que: () => Promise<unknown>, exito?: string) => {
    setOcupado(true);
    try {
      await que();
      if (exito) toast.exito(exito);
      recargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo.");
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div>
      {/* SIN `PageHeader`: esto vive dentro de una pestaña del CRM, que
          ya tiene el suyo. Dos encabezados uno debajo del otro es la
          forma más rápida de que una pantalla se vea rota. */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-sm text-text-muted">
          El sistema arma los mensajes; usted los envía. Cada botón abre WhatsApp con el chat del
          cliente y el texto ya escrito — solo hay que revisar y pulsar enviar allá.
        </p>
        {/* DÓNDE SE ABRE, Y CÓMO CAMBIARLO.

            Va a la vista y no escondido en una configuración: si alguien
            eligió «la aplicación» en una computadora que no la tiene
            instalada, el botón parece no hacer nada, y lo único que hace
            falta para arreglarlo es esto. */}
        {comoAbrir && (
          <button
            type="button"
            className="shrink-0 text-sm text-text-muted underline decoration-dotted underline-offset-4 hover:text-primary"
            onClick={() => {
              const otro = comoAbrir === "aplicacion" ? "web" : "aplicacion";
              guardarComoAbrirWhatsApp(otro);
              setComoAbrir(otro);
              toast.exito(
                otro === "aplicacion"
                  ? "Ahora se abre en la aplicación de WhatsApp."
                  : "Ahora se abre en WhatsApp Web, en la misma pestaña."
              );
            }}
          >
            Se abre en: {comoAbrir === "aplicacion" ? "la aplicación" : "WhatsApp Web"} · cambiar
          </button>
        )}
      </div>

      {/* EL CANAL APAGADO SE DICE ACÁ (punto 22). Una bandeja vacía
          porque hoy no hay avisos y una bandeja vacía porque el canal
          está apagado se ven igual, y recepción esperaría mensajes que
          no van a llegar nunca. */}
      {!bandeja.canalActivo && (
        <div className="mt-4 rounded-xl border border-warning/30 bg-warning/5 p-3">
          <p className="text-sm font-semibold text-text-primary">
            El canal de WhatsApp está apagado
          </p>
          <p className="text-xs text-text-muted">
            Los avisos de la clínica están saliendo por correo. Mientras el canal esté apagado esta
            bandeja no recibe mensajes. Lo enciende la administración en Administración ›
            Notificaciones › WhatsApp asistido.
          </p>
        </div>
      )}

      {/* EL RESUMEN POR TIPO, que es lo primero que recepción quiere
          saber: cuánto hay y de qué. */}
      {bandeja.porTipo.length > 0 && (
        <Card className="mt-4">
          <CardTitle>
            Hoy:{" "}
            {pendientes.length === 1
              ? "1 mensaje por despachar"
              : `${pendientes.length} mensajes por despachar`}
          </CardTitle>
          <CardDescription>
            {bandeja.porTipo
              .map((t) => `${t.cuantos} ${etiquetaDeTipoDeAviso(t.tipo).toLowerCase()}`)
              .join(" · ")}
          </CardDescription>
        </Card>
      )}

      <div className="mt-4 flex items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={todos}
            onChange={(e) => setTodos(e.target.checked)}
          />
          Ver también los despachados de hoy
        </label>
      </div>

      {bandeja.filas.length === 0 ? (
        <EmptyState
          titulo={
            bandeja.canalActivo
              ? "No hay mensajes para despachar"
              : "El canal de WhatsApp está apagado"
          }
          texto={
            bandeja.canalActivo
              ? "Cuando el sistema genere avisos para WhatsApp, aparecen acá ordenados por urgencia."
              : "Los avisos salen por correo. Cuando la administración encienda el canal, los mensajes del día aparecen acá ordenados por urgencia."
          }
        />
      ) : (
        <ul className="mt-4 space-y-3">
          {bandeja.filas.map((f) => {
            const u = urgencia(f.prioridad);
            const tomadoPorOtro = f.estado === "abierto" && !!f.abiertoPorNombre;
            return (
              <li key={f.id} className="rounded-xl border border-black/5 bg-surface p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-text-primary">
                      {f.cliente}
                      {f.mascota ? ` · ${f.mascota}` : ""}
                    </p>
                    <p className="text-xs text-text-muted">
                      {etiquetaDeTipoDeAviso(f.tipo)}
                      {f.telefonoE164 ? ` · +${f.telefonoE164}` : " · sin teléfono"}
                      {f.editado && " · texto editado"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge variant={u.variante} dot>
                      {u.etiqueta}
                    </Badge>
                    {f.estado !== "pendiente" && (
                      <Badge
                        variant={
                          f.estado === "enviado"
                            ? "success"
                            : f.estado === "omitido"
                              ? "neutral"
                              : f.estado === "vencido"
                                ? "error"
                                : "warning"
                        }
                      >
                        {f.estado === "abierto" ? "en curso" : f.estado}
                      </Badge>
                    )}
                  </div>
                </div>

                {/* LA VISTA PREVIA DEL TEXTO, completa y sin recortar:
                    recepción tiene que poder leer lo que va a mandar. */}
                <p className="mt-2 whitespace-pre-line rounded-lg bg-background p-2 text-xs text-text-primary">
                  {f.texto}
                </p>

                {tomadoPorOtro && (
                  <p className="mt-1 text-xs text-warning">
                    {f.abiertoPorNombre} lo está despachando.
                  </p>
                )}

                <div className="mt-3 flex flex-wrap gap-2">
                  {(f.estado === "pendiente" || f.estado === "abierto") && (
                    <>
                      <Button onClick={() => void abrir(f)} disabled={ocupado || !f.telefonoE164}>
                        Enviar por WhatsApp
                      </Button>
                      {f.estado === "abierto" && (
                        <Button variant="secondary" onClick={() => void marcar(f)} disabled={ocupado}>
                          Ya lo envié
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setEditando(f);
                          setTexto(f.texto);
                        }}
                        disabled={ocupado}
                      >
                        Editar el texto
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setOmitiendo(f);
                          setMotivo("numero_equivocado");
                          setNota("");
                        }}
                        disabled={ocupado}
                      >
                        No enviar
                      </Button>
                    </>
                  )}

                  {f.estado === "enviado" && !f.resultado && (
                    <>
                      <span className="self-center text-xs text-text-muted">¿Qué contestó?</span>
                      {RESULTADOS.map((r) => (
                        <Button
                          key={r.codigo}
                          variant="secondary"
                          disabled={ocupado}
                          onClick={() =>
                            void accion(async () => {
                              await whatsappApi.registrarResultado(f.id, r.codigo);
                              // AGENDÓ LLEVA A LA AGENDA con el cliente
                              // y la mascota: es la acción que sigue, y
                              // hacérsela buscar otra vez es perder el
                              // cliente que ya dijo que sí.
                              if (r.codigo === "agendo") {
                                navegar(
                                  `/agenda?nuevaCita=1&propietario=${f.clienteId}` +
                                    (f.pacienteId ? `&paciente=${f.pacienteId}` : "")
                                );
                              }
                            })
                          }
                        >
                          {r.etiqueta}
                        </Button>
                      ))}
                      <Button
                        variant="ghost"
                        disabled={ocupado}
                        onClick={() => void accion(() => whatsappApi.noSeEnvio(f.id), "Devuelto a pendientes.")}
                      >
                        No se envió
                      </Button>
                    </>
                  )}

                  {f.resultado && (
                    <span className="self-center text-xs text-text-muted">
                      {RESULTADOS.find((r) => r.codigo === f.resultado)?.etiqueta ?? f.resultado}
                    </span>
                  )}
                  {f.motivoOmision && (
                    <span className="self-center text-xs text-text-muted">
                      No se envió: {bandeja.motivos.find((m) => m.codigo === f.motivoOmision)?.etiqueta ?? f.motivoOmision}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* --- Editar el texto de un envío puntual --- */}
      <Modal
        open={editando !== null}
        onClose={() => setEditando(null)}
        title="Editar el texto de este mensaje"
      >
        <p className="text-sm text-text-muted">
          Cambia solo este mensaje. La plantilla del tipo de aviso no se toca — eso se hace en la
          configuración.
        </p>
        <textarea
          className="mt-3 w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
          rows={5}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
        />
        <p className="mt-1 text-xs text-text-muted">{texto.length} caracteres</p>
        <div className="mt-3 flex gap-2">
          <Button
            disabled={!texto.trim() || ocupado}
            onClick={() =>
              void accion(async () => {
                await whatsappApi.editarTexto(editando!.id, texto);
                setEditando(null);
              })
            }
          >
            Guardar el texto
          </Button>
          <Button variant="ghost" onClick={() => setEditando(null)}>
            Cancelar
          </Button>
        </div>
      </Modal>

      {/* ¿DÓNDE SE ABRE WHATSAPP? Se pregunta UNA VEZ por navegador.

          La misma persona usa la computadora del mostrador --con WhatsApp
          Web abierto-- y a veces su teléfono --con la aplicación--. No es
          una preferencia de la clínica ni del usuario: es de este
          dispositivo, y por eso vive en el navegador.

          Y se pregunta en vez de adivinar por el `userAgent`: adivinar
          acierta casi siempre y falla justo en los casos raros --una
          tableta en el mostrador-- sin que nadie pueda corregirlo. */}
      <Modal
        open={preguntando !== null}
        onClose={() => setPreguntando(null)}
        title="¿Dónde abrimos WhatsApp?"
      >
        <p className="text-sm text-text-secondary">
          Lo preguntamos una sola vez en esta computadora. Después se puede cambiar desde el enlace
          de abajo.
        </p>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {([
            {
              valor: "aplicacion" as const,
              titulo: "La aplicación de WhatsApp",
              detalle: "Abre WhatsApp directo. Es lo normal en un teléfono o con WhatsApp de escritorio instalado.",
            },
            {
              valor: "web" as const,
              titulo: "WhatsApp Web",
              detalle: "Abre web.whatsapp.com, siempre en la misma pestaña. Es lo normal en la computadora del mostrador.",
            },
          ]).map((o) => (
            <button
              key={o.valor}
              type="button"
              className="rounded-xl border border-black/10 bg-surface p-3 text-left transition-colors hover:border-primary/50"
              onClick={() => {
                guardarComoAbrirWhatsApp(o.valor);
                setComoAbrir(o.valor);
                const envio = preguntando;
                setPreguntando(null);
                // SE SIGUE CON EL ENVÍO QUE SE ESTABA MANDANDO: quien
                // apretó «Enviar» quiere mandar ese mensaje, no elegir una
                // preferencia y volver a apretar.
                if (envio) void abrir(envio, o.valor);
              }}
            >
              <p className="font-semibold text-text-primary">{o.titulo}</p>
              <p className="mt-1 text-sm text-text-muted">{o.detalle}</p>
            </button>
          ))}
        </div>
      </Modal>


      {/* --- No enviar, con motivo --- */}
      <Modal open={omitiendo !== null} onClose={() => setOmitiendo(null)} title="No enviar este mensaje">
        <Select
          name="motivo-omision"
          label="¿Por qué?"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          options={bandeja.motivos.map((m) => ({ value: m.codigo, label: m.etiqueta }))}
        />
        <label className="mt-3 block text-sm">
          <span className="font-semibold text-text-primary">Nota (opcional)</span>
          <textarea
            className="mt-1 w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
            rows={2}
            value={nota}
            onChange={(e) => setNota(e.target.value)}
          />
        </label>
        {motivo === "numero_equivocado" && (
          <p className="mt-2 text-xs text-text-muted">
            El cliente va a aparecer en <strong>Calidad de datos</strong> para que alguien corrija el
            número.
          </p>
        )}
        <div className="mt-3 flex gap-2">
          <Button
            disabled={ocupado}
            onClick={() =>
              void accion(async () => {
                await whatsappApi.omitir(omitiendo!.id, motivo, nota);
                setOmitiendo(null);
              })
            }
          >
            No enviarlo
          </Button>
          <Button variant="ghost" onClick={() => setOmitiendo(null)}>
            Cancelar
          </Button>
        </div>
      </Modal>
    </div>
  );
}
