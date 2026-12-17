import { Fragment, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Badge,
  BadgeVariant,
  Button,
  Card,
  EmptyState,
  Input,
  KpiCard,
  Modal,
  PageHeader,
  TiraIndicadores,
  useToast,
} from "../../components/ui";
import { useAuth } from "../../hooks/useAuth";
import { descargarConSesion } from "../../lib/descargas";
import {
  FilaDeVistaPrevia,
  MensajeDeEjemplo,
  SuerteDelMensaje,
  VistaPreviaDelEnvio,
  vistaPreviaApi,
} from "../../lib/enviosApi";

// ---------------------------------------------------------------------
// LO QUE SE ENVIARÍA — la vista previa del arranque
// ---------------------------------------------------------------------
//
// La pantalla que la clínica mira ANTES de encender los recordatorios:
// la lista exacta de a quién le va a llegar qué, con el mensaje tal como
// lo va a abrir el cliente y un envío de prueba a una casilla nuestra.
//
// ES HERMANA DE «ENVÍOS A CLIENTES», no una pantalla suelta: allá está
// lo que YA salió y acá lo que VA A SALIR, con el mismo permiso y la
// misma exportación. Las dos se enlazan entre sí.
//
// ---------------------------------------------------------------------
// POR QUÉ MUESTRA LO QUE NO SALE, Y NO SOLO LO QUE SALE
// ---------------------------------------------------------------------
//
// Porque la pregunta que la clínica trae es «¿le avisamos a la señora
// Rodríguez?», y la respuesta «no aparece en la lista» no sirve. Cada
// cliente de la cola está acá con lo que le va a pasar y POR QUÉ, en la
// misma frase que va a quedar en el registro de envíos: se pospone por
// el tope, no autorizó, no tiene correo ni teléfono.
//
// Lo que el servidor no sabe decir no se inventa acá: `porQue` viene
// armado del punto único de envío.
// ---------------------------------------------------------------------

const PINTA: Record<SuerteDelMensaje, { etiqueta: string; variante: BadgeVariant }> = {
  sale: { etiqueta: "Sale", variante: "success" },
  sale_mas_tarde: { etiqueta: "Sale más tarde", variante: "warning" },
  pospuesto: { etiqueta: "Se pospone", variante: "warning" },
  no_sale: { etiqueta: "No sale", variante: "neutral" },
};

/** Cómo se lee cada motivo cuando hay que agruparlo en el resumen. */
const ETIQUETA_MOTIVO: Record<string, string> = {
  tope_de_frecuencia: "se posponen: ya recibieron un mensaje esta semana",
  sin_consentimiento: "no autorizaron recibir avisos",
  sin_contacto: "no tienen correo ni teléfono cargado",
  duplicado: "ya recibieron este mismo aviso hace muy poco",
  mascota_de_baja: "su mascota está dada de baja",
  paciente_delicado: "tienen una mascota en tratamiento delicado",
  tope_promociones: "llegaron al tope de promociones del mes",
};

export function LoQueSeEnviaria() {
  const toast = useToast();
  const { puede } = useAuth();
  const [vp, setVp] = useState<VistaPreviaDelEnvio | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<MensajeDeEjemplo | null>(null);
  const [verMensajeDe, setVerMensajeDe] = useState<FilaDeVistaPrevia | null>(null);
  // QUÉ TANDA SE ESTÁ MIRANDO — pedido de Miguel del 16/12.
  //
  // La pantalla mostraba siempre «hoy» y no decía si el envío de hoy ya
  // había salido. El 16 eso costó una decisión tomada sobre un dato
  // viejo: se aprobaron 18 avisos que habían salido cincuenta minutos
  // antes. Con el selector, Fiorela mira lo que TODAVÍA no salió.
  const [cual, setCual] = useState<"hoy" | "proximo">("hoy");
  const [fechaProxima, setFechaProxima] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    vistaPreviaApi
      .cargar(cual === "proximo" ? (fechaProxima ?? undefined) : undefined)
      .then((r) => {
        if (!vivo) return;
        setVp(r);
        // LA FECHA DEL PRÓXIMO ENVÍO LA DICE EL SERVIDOR, no se calcula
        // acá: los días hábiles y la hora de salida viven en el trabajo
        // que envía, y repetir ese cálculo en el navegador es cómo la
        // pantalla termina diciendo un día y el correo saliendo otro.
        setFechaProxima(r.tanda.proximoEnvio);
      })
      .catch((err: Error) => {
        if (vivo) setError(err.message);
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cual, fechaProxima]);

  useEffect(() => {
    if (!verMensajeDe) {
      setMensaje(null);
      return;
    }
    let vivo = true;
    vistaPreviaApi
      .mensaje(verMensajeDe.propietarioId)
      .then((m) => {
        if (vivo) setMensaje(m);
      })
      .catch((err: Error) => {
        if (vivo) toast.error(err.message);
      });
    return () => {
      vivo = false;
    };
  }, [verMensajeDe, toast]);

  // LOS TRES, no los dos. Con la limpieza dental encendida y las otras
  // dos apagadas la lista NO está vacía, y el aviso de abajo diría una
  // mentira que además desalienta: «no hay nada» cuando sí hay.
  const apagado =
    vp &&
    !vp.interruptores.vacunacionActivo &&
    !vp.interruptores.desparasitacionActivo &&
    !vp.interruptores.limpiezaDentalActivo;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        titulo="Lo que se enviaría"
        subtitulo="La lista exacta de los recordatorios de vacunas, desparasitaciones y limpiezas dentales que saldrían, antes de encender nada."
        icono="campana"
        modulo="admin"
        secundarias={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded-lg border border-black/10 px-3 py-1.5 text-sm font-semibold hover:bg-background"
              onClick={() => {
                void descargarConSesion(
                  vistaPreviaApi.rutaDeLaPlanilla(),
                  "lo-que-se-enviaria.xlsx"
                );
              }}
            >
              Exportar a Excel
            </button>
            <Link
              className="rounded-lg border border-black/10 px-3 py-1.5 text-sm font-semibold hover:bg-background"
              to="/admin/envios"
            >
              Ver lo que ya se envió
            </Link>
          </div>
        }
      />

      {error && (
        <Card>
          <p className="text-sm text-danger">{error}</p>
        </Card>
      )}

      {cargando && <Card><p className="text-sm text-text-muted">Calculando la cola…</p></Card>}

      {vp && (
        <>
          <TiraIndicadores>
            <KpiCard
              titulo="Mensajes a enviar"
              valor={String(vp.resumen.mensajes)}
              icono="campana"
              modulo="admin"
              detalle={`Uno por cliente, con todas sus dosis adentro · ${vp.resumen.dosis} dosis en total`}
            />
            <KpiCard
              titulo="Se posponen"
              valor={String(vp.resumen.pospuestos)}
              modulo="admin"
              valorEstado={vp.resumen.pospuestos > 0 ? "aviso" : "neutro"}
              detalle={
                vp.tope.activo
                  ? `Ya recibieron algo en los últimos ${vp.tope.diasEntreMensajes} días. Entran la semana que viene.`
                  : "El tope de frecuencia está apagado."
              }
            />
            <KpiCard
              titulo="Clientes por día"
              valor={String(vp.duenosPorDia)}
              modulo="admin"
              detalle="El resto espera su turno: la cola avanza por tandas."
            />
            <KpiCard
              titulo="Mascotas"
              valor={String(vp.resumen.mascotas)}
              modulo="admin"
              icono="paciente"
            />
          </TiraIndicadores>

          {/* LOS INTERRUPTORES, Y POR QUÉ ESTÁN ACÁ. Si «vacunación» está
              apagado la lista sale sin una sola vacuna, y sin esto la
              pantalla no tiene cómo explicarlo: parece que no hay nada
              pendiente. */}
          {/* EL SELECTOR DE TANDA, arriba de todo: es lo primero que hay
              que saber antes de leer un solo número de esta pantalla.
              «¿Esto ya salió o está por salir?» */}
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Button
                  variant={cual === "hoy" ? "primary" : "secondary"}
                  onClick={() => setCual("hoy")}
                >
                  Hoy
                </Button>
                <Button
                  variant={cual === "proximo" ? "primary" : "secondary"}
                  onClick={() => setCual("proximo")}
                >
                  Próximo envío
                </Button>
              </div>
              <p className="text-sm text-text-muted">
                {cual === "hoy" ? (
                  vp.tanda.enviadosHoy > 0 ? (
                    <>
                      <strong className="text-text-primary">
                        El envío de hoy ya salió
                      </strong>{" "}
                      — {vp.tanda.enviadosHoy} correo(s)
                      {vp.tanda.ultimoEnvioHoy ? ` a las ${vp.tanda.ultimoEnvioHoy}` : ""}. Lo de
                      abajo es lo que quedó pendiente, no lo que va a salir.
                    </>
                  ) : (
                    <>
                      Hoy todavía no salió nada. Sale a las {vp.tanda.horaDeSalida}:00, de lunes a
                      viernes.
                    </>
                  )
                ) : (
                  <>
                    Lo que saldría el <strong className="text-text-primary">{vp.tanda.fecha}</strong>{" "}
                    a las {vp.tanda.horaDeSalida}:00. Es la tanda que todavía se puede revisar.
                  </>
                )}
              </p>
            </div>
          </Card>

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold text-text-primary">Qué está encendido:</span>
                <Badge variant={vp.interruptores.vacunacionActivo ? "success" : "neutral"}>
                  {vp.interruptores.vacunacionActivo
                    ? `vacunas, ${vp.interruptores.diasAvisoVacunacion} días antes`
                    : "vacunas: apagado"}
                </Badge>
                <Badge variant={vp.interruptores.desparasitacionActivo ? "success" : "neutral"}>
                  {vp.interruptores.desparasitacionActivo
                    ? `desparasitación, ${vp.interruptores.diasAvisoDesparasitacion} días antes`
                    : "desparasitación: apagado"}
                </Badge>
                <Badge variant={vp.interruptores.limpiezaDentalActivo ? "success" : "neutral"}>
                  {vp.interruptores.limpiezaDentalActivo
                    ? `limpieza dental, ${vp.interruptores.diasAvisoLimpiezaDental} días antes`
                    : "limpieza dental: apagado"}
                </Badge>
                <Badge variant={vp.tope.activo ? "success" : "neutral"}>
                  {vp.tope.activo
                    ? `un mensaje cada ${vp.tope.diasEntreMensajes} días por cliente`
                    : "sin tope de frecuencia"}
                </Badge>
              </div>
              <Link
                className="text-sm font-semibold text-primary underline-offset-2 hover:underline"
                to="/admin/notificaciones"
              >
                Cambiar en Notificaciones →
              </Link>
            </div>
            {apagado && (
              <p className="mt-2 text-sm text-text-muted">
                Los avisos de preventivos están apagados: por eso no hay nada en la lista. No es
                que no haya dosis pendientes.
              </p>
            )}
          </Card>

          {vp.resumen.fuera.length > 0 && (
            <Card>
              {/*
                EL TÍTULO CAMBIÓ CON EL CONTENIDO (15/12). Decía «clientes
                de la cola», y desde hoy la lista trae las dos clases de
                excluido: los que estaban en la cola y `puedeEnviar`
                frenó, y los que la cola ni siquiera armó —quitados por la
                clínica, esperando revisión, ya avisados, sin contacto—.
                Esos cuatro antes no existían: salían del `WHERE` de la
                consulta, y por eso la pantalla mostraba 0 sin poder
                decir por qué.
              */}
              <p className="text-sm font-semibold text-text-primary">
                Lo que está pendiente y hoy no sale, y por qué
              </p>
              <p className="mt-1 text-xs text-text-muted">
                Son dosis pendientes de la ventana de aviso. Si la lista de arriba está vacía y acá
                hay números, hay avisos pendientes: lo que falta es resolver estos motivos.
              </p>
              <ul className="mt-2 flex flex-col gap-1 text-sm text-text-muted">
                {vp.resumen.fuera.map((f) => (
                  <li key={f.motivo}>
                    <span className="font-semibold text-text-primary">{f.n}</span>{" "}
                    {ETIQUETA_MOTIVO[f.motivo] ?? f.motivo}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {vp.filas.length === 0 ? (
            <EmptyState
              icono="campana"
              titulo="No hay nada para enviar"
              texto="Ningún cliente tiene dosis pendientes dentro de la ventana de aviso."
            />
          ) : (
            <Card>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[56rem] text-sm">
                  <thead>
                    <tr className="border-b border-black/10 text-left text-xs uppercase tracking-wide text-text-muted">
                      <th className="px-2 py-2">Qué le pasa</th>
                      <th className="px-2 py-2">Tanda</th>
                      <th className="px-2 py-2">Cliente</th>
                      <th className="px-2 py-2">Dosis</th>
                      <th className="px-2 py-2">Canal</th>
                      <th className="px-2 py-2">Detalle</th>
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {vp.filas.map((f) => (
                      <Fragment key={f.propietarioId}>
                        <tr className="border-b border-black/5 align-top">
                          <td className="px-2 py-2">
                            <Badge variant={PINTA[f.suerte].variante}>
                              {PINTA[f.suerte].etiqueta}
                            </Badge>
                          </td>
                          <td className="px-2 py-2 text-text-muted">
                            {f.tanda === 0 ? "—" : f.tanda}
                          </td>
                          <td className="px-2 py-2 font-semibold text-text-primary">
                            {f.cliente}
                            {f.tramo === "vencido" && (
                              <span className="ml-2 text-xs font-normal text-warning">vencido</span>
                            )}
                          </td>
                          <td className="px-2 py-2 text-text-muted">{f.dosis}</td>
                          <td className="px-2 py-2 text-text-muted">
                            {f.canal}
                            {f.destino && (
                              <span className="block text-xs">{f.destino}</span>
                            )}
                          </td>
                          <td className="px-2 py-2 text-text-muted">{f.porQue}</td>
                          <td className="px-2 py-2 text-right">
                            <div className="flex flex-col items-end gap-1">
                              <button
                                type="button"
                                className="text-xs font-semibold text-primary underline-offset-2 hover:underline"
                                onClick={() =>
                                  setAbierto(abierto === f.propietarioId ? null : f.propietarioId)
                                }
                              >
                                {abierto === f.propietarioId ? "Ocultar dosis" : "Ver dosis"}
                              </button>
                              <button
                                type="button"
                                className="text-xs font-semibold text-primary underline-offset-2 hover:underline"
                                onClick={() => setVerMensajeDe(f)}
                              >
                                Ver el mensaje
                              </button>
                            </div>
                          </td>
                        </tr>
                        {abierto === f.propietarioId && (
                          <tr className="border-b border-black/5">
                            <td colSpan={7} className="bg-background/60 px-4 py-3">
                              <ul className="flex flex-col gap-2 text-sm">
                                {f.mascotas.map((m) => (
                                  <li key={m.nombre}>
                                    <span className="font-semibold text-text-primary">
                                      {m.nombre}
                                    </span>
                                    <ul className="ml-4 list-disc text-text-muted">
                                      {m.pendientes.map((p) => (
                                        <li key={`${p.tipo}-${p.fecha}-${p.frase}`}>
                                          {p.frase}{" "}
                                          <span className="text-xs">
                                            ({p.vencido ? "vencida" : "por vencer"} · {p.fecha})
                                          </span>
                                        </li>
                                      ))}
                                    </ul>
                                  </li>
                                ))}
                              </ul>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}

      {verMensajeDe && (
        <Modal
          open
          onClose={() => setVerMensajeDe(null)}
          title={`El mensaje de ${verMensajeDe.cliente}`}
          ancho="lg"
          tipo="consulta"
        >
          {!mensaje ? (
            <p className="text-sm text-text-muted">Armando el mensaje…</p>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="rounded-lg border border-black/10 bg-background p-3 text-sm">
                <p>
                  <span className="font-semibold">Para:</span> {mensaje.destino ?? "sin destino"}
                </p>
                <p>
                  <span className="font-semibold">Asunto:</span> {mensaje.asunto}
                </p>
              </div>
              {/* EL CORREO DE VERDAD, dentro de un iframe aislado.
                  No es un adorno: el HTML lo arma `construirCorreo`, que
                  trae su propia tipografía y sus colores, y pegarlo en el
                  documento se los impondría a la pantalla. */}
              <iframe
                title="Vista previa del correo"
                className="h-[28rem] w-full rounded-lg border border-black/10 bg-white"
                sandbox=""
                srcDoc={mensaje.html}
              />
              <p className="text-xs text-text-muted">
                El enlace «Dejar de recibir estos avisos» de esta vista no lleva a ningún lado: el
                real es un enlace de un solo uso de cada cliente, y no puede abrirse desde acá.
              </p>
              {puede("clinica.configurar") && <EnviarPrueba fila={verMensajeDe} />}
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}

/**
 * EL ENVÍO DE PRUEBA.
 *
 * El servidor acepta dos destinos y nada más: una casilla de nuestra
 * lista de prueba o el correo de la propia clínica. Acá no se repite esa
 * regla —sería el mismo criterio en dos lugares—: se manda y se muestra
 * lo que contestó.
 */
function EnviarPrueba({ fila }: { fila: FilaDeVistaPrevia }) {
  const toast = useToast();
  const [a, setA] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const mandar = async (): Promise<void> => {
    setOcupado(true);
    try {
      const r = await vistaPreviaApi.prueba(fila.propietarioId, a);
      toast.exito(
        r.simulado
          ? `Se armó bien y NO salió: este ambiente tiene los envíos apagados (${r.destino}).`
          : `Mandado a ${r.destino}.`
      );
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="rounded-lg border border-black/10 p-3">
      <p className="text-sm font-semibold text-text-primary">Mandarme este correo de prueba</p>
      <p className="mt-1 text-xs text-text-muted">
        Sale con los datos de {fila.cliente} y el asunto marcado como prueba. Solo puede ir a una
        casilla de prueba o al correo de la clínica: a un cliente, nunca.
      </p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <Input
          label="A qué dirección"
          type="email"
          value={a}
          onChange={(e) => setA(e.target.value)}
          placeholder="casilla@ejemplo.com"
        />
        <Button variant="secondary" disabled={ocupado || a.trim() === ""} onClick={() => void mandar()}>
          Mandar la prueba
        </Button>
      </div>
    </div>
  );
}
