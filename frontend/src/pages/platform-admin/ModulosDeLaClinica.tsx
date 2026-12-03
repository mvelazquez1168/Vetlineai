import { useEffect, useState } from "react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card, CardDescription, CardTitle } from "../../components/ui/Card";
import { Modal } from "../../components/ui/Modal";
import { useToast } from "../../components/ui";
import { useAuth } from "../../hooks/useAuth";
import { formatearFechaCorta } from "../../lib/formatFecha";
import { ApiError } from "../../lib/api";
import { ModuloDeClinica, platformAdminApi } from "../../lib/platformAdminApi";

// ---------------------------------------------------------------------
// LOS MÓDULOS DE VETLINE CLINIC DE UNA CLÍNICA — ajuste del 2026-12-01.
//
// Se revierte la decisión del prompt 01 de habilitarlos solo por
// comando. **El motivo de seguridad no cambia**: lo que cambia es que el
// administrador de PLATAFORMA pueda hacerlo con un clic, en vez de que
// quien vende un módulo tenga que pedirle a alguien que escriba un
// comando.
//
// Un administrador de clínica no llega acá —el router de plataforma le
// contesta 403— y la pantalla «Estado de Vetline Clinic» de su lado
// sigue siendo de solo lectura.
//
// EL ARRASTRE SE PREGUNTA, NO SE HACE. Encender ventas con inventario
// apagado, o apagar inventario cuando ventas se alimenta de él, abre una
// confirmación que dice exactamente qué va a pasar. El backend lo exige
// igual: la pantalla no es la que valida, es la que explica.
// ---------------------------------------------------------------------

export function ModulosDeLaClinica({ tenantId }: { tenantId: string }) {
  const toast = useToast();
  // QUIÉN PUEDE CAMBIARLOS. El backend ya lo exige —`super_admin` o
  // `soporte_senior`— y acá se dice ANTES de dejar intentar: un botón
  // que contesta 403 es un botón que no debería haber estado habilitado.
  const { rol } = useAuth();
  const puedeCambiar = rol === "super_admin" || rol === "soporte_senior";
  const POR_QUE_NO = "Solo soporte senior o super admin puede cambiar módulos.";
  const [cargando, setCargando] = useState(true);
  const [modulos, setModulos] = useState<ModuloDeClinica[]>([]);
  const [historial, setHistorial] = useState<
    Array<{
      modulo: string;
      estado: string;
      origen: string;
      motivo: string | null;
      arrastradoPor: string | null;
      quien: string | null;
      cuando: string;
    }>
  >([]);
  const [ventas, setVentas] = useState<{
    propias: number;
    importadas: number;
    sistemas: string[];
  } | null>(null);
  const [trabajando, setTrabajando] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState<{
    modulo: ModuloDeClinica;
    habilitar: boolean;
    aviso: string;
    tambienSeEncienden: string[];
    tambienSeApagan: string[];
  } | null>(null);
  const [motivo, setMotivo] = useState("");

  const cargar = () => {
    setCargando(true);
    platformAdminApi
      .modulosDeClinica(tenantId)
      .then((r) => {
        setModulos(r.modulos);
        setVentas(r.ventas);
        setHistorial(r.historial);
      })
      .catch((e) => toast.error(e instanceof Error ? e.message : "No se pudieron cargar."))
      .finally(() => setCargando(false));
  };

  useEffect(cargar, [tenantId]);

  const cambiar = async (m: ModuloDeClinica, habilitar: boolean, confirmado = false) => {
    setTrabajando(m.modulo);
    try {
      await platformAdminApi.cambiarModuloDeClinica(tenantId, m.modulo, {
        habilitado: habilitar,
        confirmado,
        motivo: motivo.trim() || undefined,
      });
      toast.exito(
        habilitar ? `${m.etiqueta} habilitado.` : `${m.etiqueta} deshabilitado. Los datos quedan.`
      );
      setConfirmar(null);
      setMotivo("");
      cargar();
    } catch (e) {
      // EL 409 NO ES UN ERROR: es la pregunta. El backend contesta qué
      // se arrastra y la pantalla lo muestra para que alguien decida.
      const datos = e instanceof ApiError ? (e.data as Record<string, unknown> | null) : null;
      if (e instanceof ApiError && e.status === 409 && datos?.requiereConfirmacion) {
        setConfirmar({
          modulo: m,
          habilitar,
          aviso: String(datos.error ?? ""),
          tambienSeEncienden: (datos.tambienSeEncienden as string[]) ?? [],
          tambienSeApagan: (datos.tambienSeApagan as string[]) ?? [],
        });
      } else {
        toast.error(e instanceof Error ? e.message : "No se pudo cambiar el módulo.");
      }
    } finally {
      setTrabajando(null);
    }
  };

  if (cargando) return <p className="text-sm text-text-muted">Cargando módulos…</p>;

  return (
    <div className="space-y-4">
      <Card>
        <CardTitle>Módulos de Vetline Clinic</CardTitle>
        <CardDescription>
          Lo que esta clínica tiene contratado. Apagar un módulo <strong>no borra nada</strong>:
          esconde su menú y sus rutas, y detiene sus procesos automáticos. Al encenderlo otra vez
          todo reaparece como estaba.
        </CardDescription>

        {!puedeCambiar && (
          <p className="mt-3 rounded-lg border border-black/10 bg-background px-3 py-2 text-xs text-text-muted">
            <strong>Solo de lectura.</strong> {POR_QUE_NO}
          </p>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {modulos.map((m) => (
            <div
              key={m.modulo}
              className={[
                "rounded-xl border p-4",
                m.habilitado ? "border-success/30 bg-success/5" : "border-black/10 bg-background",
              ].join(" ")}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-text-primary">{m.etiqueta}</p>
                  {/* EL ESTADO EN PALABRAS, además del color. */}
                  <Badge variant={m.habilitado ? "success" : "neutral"}>
                    {m.habilitado ? "Habilitado" : "Deshabilitado"}
                  </Badge>
                </div>
                <Button
                  variant={m.habilitado ? "ghost" : "primary"}
                  size="sm"
                  disabled={trabajando === m.modulo || !puedeCambiar}
                  title={puedeCambiar ? undefined : POR_QUE_NO}
                  onClick={() => void cambiar(m, !m.habilitado)}
                >
                  {trabajando === m.modulo ? "…" : m.habilitado ? "Deshabilitar" : "Habilitar"}
                </Button>
              </div>

              {m.seAlimentaDe.length > 0 && (
                <p className="mt-2 text-xs text-text-muted">
                  Se alimenta de: {m.seAlimentaDe.join(", ")}
                </p>
              )}
              {m.loUsan.length > 0 && (
                <p className="mt-0.5 text-xs text-text-muted">
                  Se apaga con él: {m.loUsan.join(", ")}
                </p>
              )}
            </div>
          ))}
        </div>
      </Card>

      {/* DE DÓNDE VIENEN SUS VENTAS (urgente del 2026-12-03).
          Va al lado de los módulos y no en otra pantalla porque la
          pregunta aparece acá: «la caja está apagada, ¿por qué tiene
          reportes?». */}
      {ventas && (
        <Card>
          <CardTitle>De dónde vienen sus ventas</CardTitle>
          <CardDescription>
            Los reportes, la estacionalidad y el análisis leen las ventas de la clínica, vengan de
            su caja o de un sistema anterior. Cobrar, abrir caja y facturar sí necesitan el módulo
            «Ventas y caja» encendido.
          </CardDescription>
          <ul className="mt-3 space-y-1 text-sm text-text-primary">
            <li>
              <strong>{ventas.propias.toLocaleString("es-CR")}</strong> cuenta(s) de la caja de
              Vetline
            </li>
            <li>
              <strong>{ventas.importadas.toLocaleString("es-CR")}</strong> importada(s)
              {ventas.sistemas.length > 0 ? ` desde ${ventas.sistemas.join(", ")}` : ""}
            </li>
          </ul>
          {ventas.propias + ventas.importadas === 0 ? (
            <p className="mt-2 text-sm text-text-muted">
              Sin ninguna venta, los reportes avisan que no hay nada que leer todavía.
            </p>
          ) : (
            <p className="mt-2 text-sm text-text-muted">
              Esta clínica ve sus reportes aunque «Ventas y caja» esté apagado.
            </p>
          )}
        </Card>
      )}

      <Card>
        <CardTitle>Quién lo cambió</CardTitle>
        <CardDescription>
          Cada cambio queda con su autor, su origen —la pantalla o el comando de operación— y su
          motivo.
        </CardDescription>
        {historial.length === 0 ? (
          <p className="mt-3 text-sm text-text-muted">
            Todavía no se cambió ningún módulo de esta clínica.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-black/5 text-sm">
            {historial.map((h, i) => (
              <li key={i} className="py-2">
                <span className="font-medium text-text-primary">{h.modulo}</span>{" "}
                <Badge variant={h.estado === "habilitado" ? "success" : "neutral"}>
                  {h.estado}
                </Badge>{" "}
                <span className="text-xs text-text-muted">
                  {formatearFechaCorta(h.cuando, null)} · {h.quien ?? "sin registrar"} · {h.origen}
                  {h.arrastradoPor && ` · con ${h.arrastradoPor}`}
                </span>
                {h.motivo && <p className="text-xs text-text-muted">«{h.motivo}»</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Modal
        open={!!confirmar}
        onClose={() => setConfirmar(null)}
        title={confirmar?.habilitar ? "Habilitar también lo que hace falta" : "Esto apaga más de uno"}
        description={confirmar?.aviso}
      >
        {confirmar && (
          <>
            {confirmar.tambienSeEncienden.length > 0 && (
              <p className="text-sm text-text-primary">
                Se habilitan: <strong>{confirmar.tambienSeEncienden.join(", ")}</strong> y{" "}
                {confirmar.modulo.etiqueta}.
              </p>
            )}
            {confirmar.tambienSeApagan.length > 0 && (
              <p className="text-sm text-text-primary">
                Se apagan: <strong>{confirmar.tambienSeApagan.join(", ")}</strong> y{" "}
                {confirmar.modulo.etiqueta}. <strong>Ningún dato se borra.</strong>
              </p>
            )}
            <label className="mt-3 block text-sm">
              <span className="font-semibold text-text-primary">Motivo (opcional)</span>
              <input
                className="mt-1 w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder="Contrató el paquete completo"
              />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirmar(null)}>
                No, volver
              </Button>
              <Button
                onClick={() => void cambiar(confirmar.modulo, confirmar.habilitar, true)}
                disabled={trabajando !== null}
              >
                {confirmar.habilitar ? "Habilitar todos" : "Apagar todos"}
              </Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
