import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState, LoadingState, PageHeader } from "../components/ui";
import { Select } from "../components/ui/Select";
import { useToast } from "../components/ui/Toast";
import { useContextoDePantalla } from "../lib/contextoPantalla";
import { MiCalendario as Estado, calendarioApi } from "../lib/calendarioApi";

// ---------------------------------------------------------------------
// MI CALENDARIO (prompt 05, §3).
//
// POR QUÉ ES UNA PANTALLA Y NO UN SELECTOR EN EL MENÚ. Las preferencias
// de cada persona viven en el bloque del menú lateral —la pantalla de
// entrada, el aviso sonoro— y el criterio escrito allí es que abrir una
// pantalla para una sola decisión es como no tenerla. Esto no es una
// decisión: es autorizar una cuenta de otro sistema, elegir en qué
// calendario aparecen las citas, ver si la sincronización está al día y
// poder cortarla. Eso no cabe en un `select`.
//
// LO QUE LA PANTALLA TIENE QUE DECIR SIEMPRE, y por eso está arriba:
// contra qué calendario está corriendo. Un médico que ve «conectado» con
// el proveedor simulado tiene derecho a saber que en su Google no va a
// aparecer nada.
// ---------------------------------------------------------------------

export function MiCalendario() {
  const toast = useToast();
  const [estado, setEstado] = useState<Estado | null>(null);
  const [cargando, setCargando] = useState(true);
  const [calendarios, setCalendarios] = useState<
    Array<{ id: string; nombre: string; principal: boolean }>
  >([]);
  const [parametros, setParametros] = useSearchParams();

  useContextoDePantalla({ titulo: "Mi calendario" });

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const r = await calendarioApi.mio();
      setEstado(r);
      if (r.conexion && r.conexion.estado !== "desconectado") {
        try {
          setCalendarios((await calendarioApi.calendarios()).calendarios);
        } catch {
          // Que no se puedan listar no rompe la pantalla: lo que importa
          // es el estado de la conexión, y ya lo tenemos.
          setCalendarios([]);
        }
      } else {
        setCalendarios([]);
      }
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  // EL REGRESO DE LA AUTORIZACIÓN. El proveedor —o el simulado— devuelve
  // a esta misma pantalla con `code` y `state` en la URL. Se canjean una
  // vez y se limpian: dejarlos puestos haría que recargar la página
  // intentara canjear un código ya usado y mostrara un error que no es.
  useEffect(() => {
    const codigo = parametros.get("code");
    const est = parametros.get("state");
    if (!codigo || !est) return;
    void (async () => {
      try {
        await calendarioApi.callback(codigo, est);
        toast.exito("Calendario conectado. Sus citas van a empezar a aparecer ahí.");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo completar la conexión.");
      } finally {
        const limpios = new URLSearchParams(parametros);
        limpios.delete("code");
        limpios.delete("state");
        setParametros(limpios, { replace: true });
        void cargar();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parametros]);

  const conectar = async () => {
    try {
      const { url } = await calendarioApi.conectar();
      // Se va a la URL del proveedor. Con el simulado, esa URL es una
      // ruta nuestra que vuelve acá con el código: el flujo de la
      // pantalla es EL MISMO en desarrollo y en producción, que es la
      // única forma de que esté probado.
      window.location.href = url;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo empezar la conexión.");
    }
  };

  const desconectar = async () => {
    try {
      await calendarioApi.desconectar();
      toast.exito("Calendario desconectado. Se borraron los permisos guardados.");
      await cargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo desconectar.");
    }
  };

  const sincronizar = async () => {
    try {
      const r = await calendarioApi.sincronizar();
      toast.exito(
        `Listo: ${r.aplicados} cambio(s) aplicado(s), ${r.bloques} evento(s) propio(s) y ${r.rechazados} rechazado(s).`
      );
      for (const aviso of r.avisos) toast.error(aviso.motivo);
      await cargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo sincronizar.");
    }
  };

  if (cargando) return <LoadingState forma="tarjetas" />;
  if (!estado) {
    return <EmptyState titulo="No se pudo leer el estado del calendario" icono="aviso" />;
  }

  const conexion = estado.conexion;
  const conectado = Boolean(conexion && conexion.estado !== "desconectado");

  return (
    <div className="space-y-5">
      <PageHeader
        titulo="Mi calendario"
        icono="cita"
        modulo="agenda"
        subtitulo="Sus citas de Vetline, en su calendario personal. Es opcional y lo puede cortar cuando quiera."
      />

      {/* CONTRA QUÉ ESTÁ CORRIENDO. Primero, antes de cualquier botón. */}
      {estado.simulado && (
        <Card className="border-warning/40 bg-warning/5 p-4 text-sm">
          <p className="font-semibold text-text">Este sistema está usando el calendario simulado.</p>
          <p className="mt-1 text-text-muted">
            La conexión funciona de punta a punta —se autoriza, se eligen calendarios, se sincroniza
            en los dos sentidos— pero <strong>nada llega a Google</strong>. Es el modo de desarrollo
            y de las pruebas.
          </p>
        </Card>
      )}
      {!estado.simulado && !estado.disponible && (
        <Card className="border-error/40 bg-error/5 p-4 text-sm">
          <p className="font-semibold text-text">El calendario todavía no se puede conectar.</p>
          <p className="mt-1 text-text-muted">
            Falta configurar {estado.falta} en el servidor. El resto del sistema funciona igual.
          </p>
        </Card>
      )}

      {!conectado ? (
        <Card className="p-5">
          <h2 className="text-base font-semibold text-text">Conectar mi calendario</h2>
          <p className="mt-2 max-w-2xl text-sm text-text-muted">
            Sus citas aparecen en el calendario que elija, y si mueve o cancela un evento ahí, el
            cambio se aplica en Vetline —con el aviso al cliente— siempre que la nueva hora esté
            libre. Los eventos suyos que no son citas <strong>no se convierten en citas</strong>: la
            agenda solo toma su hora para no citarle encima.
          </p>
          <p className="mt-2 max-w-2xl text-sm text-text-muted">
            En el evento va el tipo de cita y la mascota —por ejemplo «Consulta — Toby (Golden)»—.
            Nunca el diagnóstico ni nada clínico.
          </p>
          <Button className="mt-4" onClick={() => void conectar()} disabled={!estado.disponible}>
            Conectar
          </Button>
        </Card>
      ) : (
        <>
          <Card className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-text">
                  {conexion!.cuenta ?? "Cuenta conectada"}
                </h2>
                <p className="mt-1 text-sm text-text-muted">
                  {conexion!.estado === "conectado"
                    ? "Sincronizando."
                    : "Con errores: hay que revisarlo."}{" "}
                  {conexion!.ultimaSyncEn
                    ? `Última sincronización: ${new Date(conexion!.ultimaSyncEn).toLocaleString("es-CR")}.`
                    : "Todavía no sincronizó."}
                </p>
                {conexion!.ultimoError && (
                  <p className="mt-2 rounded bg-error/10 p-2 text-xs text-text">
                    {conexion!.ultimoError}
                  </p>
                )}
                {conexion!.pendientesEnCola > 0 && (
                  <p className="mt-2 text-xs text-text-muted">
                    {conexion!.pendientesEnCola} cambio(s) esperando salir.
                  </p>
                )}
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => void sincronizar()}>
                  Sincronizar ahora
                </Button>
                <Button variant="ghost" onClick={() => void desconectar()}>
                  Desconectar
                </Button>
              </div>
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="text-base font-semibold text-text">Dónde aparecen las citas</h2>
            <Select
              className="mt-3 max-w-md"
              label="Calendario"
              value={conexion!.calendarioId ?? ""}
              onChange={(e) => {
                void calendarioApi
                  .configurar({ calendarioId: e.target.value })
                  .then(() => cargar());
              }}
              options={[
                { value: "", label: "El principal de la cuenta" },
                ...calendarios.map((c) => ({
                  value: c.id,
                  label: c.principal ? `${c.nombre} (principal)` : c.nombre,
                })),
              ]}
            />

            <label className="mt-4 flex max-w-2xl cursor-pointer items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={conexion!.incluirCliente}
                onChange={(e) => {
                  void calendarioApi
                    .configurar({ incluirCliente: e.target.checked })
                    .then(() => cargar());
                }}
              />
              <span>
                <span className="font-medium text-text">
                  Incluir el nombre del cliente en el evento
                </span>
                <span className="mt-0.5 block text-text-muted">
                  Apagado por omisión. Su calendario personal puede estar compartido con otras
                  personas, y el nombre del dueño de la mascota es un dato del cliente, no suyo.
                </span>
              </span>
            </label>
          </Card>
        </>
      )}

      <Card className="p-5 text-sm text-text-muted">
        <h2 className="text-base font-semibold text-text">Cómo se mantiene al día</h2>
        <p className="mt-2 max-w-2xl">
          Lo que pasa en Vetline sale al calendario en segundos. Lo que usted cambia en el
          calendario entra a Vetline cuando el proveedor nos avisa, y además se revisa cada dos
          minutos.{" "}
          {estado.simulado
            ? "Con el calendario simulado no hay avisos: todo entra por esa revisión periódica."
            : "Si los avisos no están disponibles en este servidor, la revisión periódica hace ese trabajo."}
        </p>
        <p className="mt-2 max-w-2xl">
          <strong>La agenda de Vetline manda.</strong> Si mueve un evento a una hora en la que el
          consultorio está ocupado, el cambio no se aplica y el evento vuelve a su lugar.
        </p>
      </Card>
    </div>
  );
}
