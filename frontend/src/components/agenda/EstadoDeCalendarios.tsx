import { useEffect, useState } from "react";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { useToast } from "../ui/Toast";
import { EstadoDeCalendarios as Estado, calendarioApi } from "../../lib/calendarioApi";

// ---------------------------------------------------------------------
// EL ESTADO DE LOS CALENDARIOS, para quien administra (prompt 05, §4:
// «estado visible»).
//
// LO QUE MUESTRA Y LO QUE NO. Muestra quién conectó, cuándo sincronizó,
// si hay errores y qué corrigió la reconciliación. NO muestra ni un
// token ni el contenido del calendario de nadie: el permiso se llama
// `calendario.ver_estado` justamente porque es lo único que habilita.
//
// Y DICE SI LOS AVISOS INSTANTÁNEOS EXISTEN EN ESTE AMBIENTE. Sin eso,
// «sincronizado hace 2 minutos» se lee como «sincroniza al instante», y
// en desarrollo —donde Google no puede alcanzar `localhost`— eso es
// falso: lo que sincroniza es la revisión periódica.
// ---------------------------------------------------------------------

const VARIANTE: Record<string, "success" | "warning" | "error" | "neutral"> = {
  conectado: "success",
  con_errores: "error",
  desconectado: "neutral",
};

const ETIQUETA_ESTADO: Record<string, string> = {
  conectado: "Sincronizando",
  con_errores: "Con errores",
  desconectado: "Desconectado",
};

/** Las entradas de la bitácora, en castellano. */
const ETIQUETA_TIPO: Record<string, string> = {
  conectada: "Conectó su calendario",
  desconectada: "Desconectó su calendario",
  envio_fallido: "No se pudo mandar un cambio",
  entrante_movimiento: "Movió una cita desde su calendario",
  entrante_cancelacion: "Canceló una cita desde su calendario",
  entrante_rechazado: "Un cambio de su calendario no se pudo aplicar",
  mapeo_reparado: "Se volvió a enlazar un evento con su cita",
  reconciliacion: "Revisión periódica: diferencias corregidas",
};

function cuando(iso: string | null): string {
  if (!iso) return "nunca";
  return new Date(iso).toLocaleString("es-CR");
}

export function EstadoDeCalendarios() {
  const toast = useToast();
  const [estado, setEstado] = useState<Estado | null>(null);
  const [cargando, setCargando] = useState(true);

  const cargar = () => {
    setCargando(true);
    calendarioApi
      .estado()
      .then(setEstado)
      .catch(() => setEstado(null))
      .finally(() => setCargando(false));
  };

  useEffect(cargar, []);

  if (cargando) return <p className="p-4 text-sm text-text-muted">Cargando…</p>;
  if (!estado) {
    return (
      <p className="rounded-xl border border-black/5 bg-surface p-4 text-sm text-text-muted">
        No se pudo leer el estado de los calendarios. Hace falta el permiso «Ver el estado de los
        calendarios conectados».
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-black/5 bg-surface p-4 text-sm">
        <p className="text-text">
          Proveedor: <strong>{estado.simulado ? "simulado" : estado.proveedor}</strong>.{" "}
          {estado.simulado
            ? "Nada sale hacia Google: es el modo de desarrollo."
            : "Los eventos se escriben en los calendarios reales de las personas conectadas."}
        </p>
        <p className="mt-1 text-text-muted">
          {estado.avisosPushPosibles
            ? "Los avisos instantáneos del proveedor están disponibles: un cambio hecho en el calendario entra en segundos."
            : "En este servidor NO hay avisos instantáneos (hacen falta HTTPS y un dominio verificado). Lo que trae los cambios es la revisión que corre cada dos minutos."}
        </p>
      </div>

      {estado.conexiones.length === 0 ? (
        <p className="rounded-xl border border-black/5 bg-surface p-4 text-sm text-text-muted">
          Nadie conectó su calendario todavía. Cada persona lo conecta desde{" "}
          <strong>Mi calendario</strong>, en el menú: nadie puede conectar ni desconectar la cuenta
          de otra.
        </p>
      ) : (
        <div className="divide-y divide-black/5 rounded-xl border border-black/5 bg-surface">
          {estado.conexiones.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="flex items-center gap-2 text-sm font-semibold text-text">
                  {c.personaNombre}
                  <Badge variant={VARIANTE[c.estado] ?? "neutral"}>
                    {ETIQUETA_ESTADO[c.estado] ?? c.estado}
                  </Badge>
                </p>
                <p className="mt-1 text-xs text-text-muted">
                  {c.cuenta ?? "sin correo"} · última sincronización: {cuando(c.ultimaSyncEn)} ·
                  última revisión: {cuando(c.ultimaReconciliacionEn)}
                  {c.pendientesEnCola > 0 && ` · ${c.pendientesEnCola} cambio(s) por salir`}
                </p>
                {/* EL AVISO INSTANTÁNEO, APARTE DE LA SINCRONIZACIÓN.
                    Son dos hechos distintos y hasta ahora se veía solo
                    uno: «sincronizado hace 40 segundos» se lee como
                    «los avisos funcionan», y con la revisión de dos
                    minutos encendida se vería igual de fresco aunque
                    Google no hubiera llamado nunca. */}
                {c.estado !== "desconectado" && (
                  <p className="mt-1 text-xs text-text-muted">
                    {!c.avisosPush
                      ? "Avisos instantáneos: el canal no está abierto. Los cambios entran con la revisión de cada dos minutos."
                      : c.ultimoAvisoPushEn
                        ? `Avisos instantáneos: canal abierto; el último entró el ${cuando(
                            c.ultimoAvisoPushEn
                          )}.`
                        : "Avisos instantáneos: canal abierto, todavía sin recibir ninguno. Llega el primero en cuanto algo cambie en ese calendario."}
                  </p>
                )}
                {c.ultimoError && (
                  <p className="mt-1 rounded bg-error/10 p-2 text-xs text-text">{c.ultimoError}</p>
                )}
              </div>
              {c.estado !== "desconectado" && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    void calendarioApi
                      .reconciliar(c.id)
                      .then((r) => {
                        toast.exito(
                          r.faltaban + r.sobraban + r.desalineados === 0
                            ? "Sin diferencias: los dos lados coinciden."
                            : `${r.faltaban} evento(s) que faltaban, ${r.sobraban} que sobraban y ${r.desalineados} con otra hora. Se corrigieron.`
                        );
                        cargar();
                      })
                      .catch((e) =>
                        toast.error(e instanceof Error ? e.message : "No se pudo revisar.")
                      );
                  }}
                >
                  Revisar ahora
                </Button>
              )}
            </div>
          ))}
        </div>
      )}

      {estado.bitacora.length > 0 && (
        <div className="rounded-xl border border-black/5 bg-surface">
          <p className="border-b border-black/5 p-3 text-xs font-bold uppercase tracking-wide text-primary">
            Lo que pasó
          </p>
          <ul className="divide-y divide-black/5">
            {estado.bitacora.slice(0, 25).map((b) => (
              <li key={b.id} className="p-3 text-xs">
                <p className="font-medium text-text">
                  {ETIQUETA_TIPO[b.tipo] ?? b.tipo}
                  {b.persona ? ` — ${b.persona}` : ""}
                </p>
                <p className="text-text-muted">
                  {new Date(b.creado_en).toLocaleString("es-CR")}
                  {b.detalle ? ` · ${b.detalle}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
