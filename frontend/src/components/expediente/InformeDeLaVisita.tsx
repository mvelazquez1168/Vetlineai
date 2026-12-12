import { useCallback, useEffect, useState } from "react";
import { Badge, Button, useToast } from "../ui";
import { useAuth } from "../../hooks/useAuth";
import { useModulos } from "../../hooks/useModulos";
import {
  InformeParaElCliente,
  PiezaPublicable,
  appClienteExpedienteApi,
} from "../../lib/appClienteApi";

// ---------------------------------------------------------------------
// EL INFORME DE ESTA VISITA, EN EL DETALLE DE LA LÍNEA DE TIEMPO
// ---------------------------------------------------------------------
//
// Pedido del 11 de diciembre, al quitar la pestaña «Visitas»: lo único
// propio que tenía esa pestaña era poder publicar el informe de la
// visita, y tiene que seguir existiendo — pero pegado a la visita, no
// en una pestaña aparte.
//
// POR QUÉ ES UN COMPONENTE NUEVO Y NO `PanelAppDelCliente`: aquel panel
// es del PACIENTE y lista sus tres clases de pieza —informe, documento
// y resultado—, repetido hoy en cinco pestañas. Éste es de UNA visita.
// Meter el panel entero en el detalle de cada consulta mostraría los
// documentos y los resultados del paciente dentro de una visita a la
// que no pertenecen.
//
// QUIÉN PUEDE PUBLICAR, Y QUE SE DIGA. Hace falta `expediente.escribir`,
// que la migración 139 le da al rol `medico`. El administrador de
// clínica no lo tiene. Hasta hoy el botón simplemente no aparecía y el
// bloque decía «SIN PUBLICAR» sin explicar por qué: para quien lo mira
// eso es un sistema roto, no un permiso.
//
// El texto NO dice «solo el médico tratante»: hoy puede cualquier
// médico de la clínica, igual que para descargar un informe. Decir otra
// cosa sería una etiqueta que no describe lo real.
// ---------------------------------------------------------------------

export function InformeDeLaVisita({
  atencionId,
  onCambio,
}: {
  atencionId: string;
  /** La lista tiene que repintar su indicador. */
  onCambio?: () => void;
}) {
  const toast = useToast();
  const { puede } = useAuth();
  const { tieneModulo } = useModulos();
  const [informe, setInforme] = useState<InformeParaElCliente | null>(null);
  const [publicacion, setPublicacion] = useState<PiezaPublicable | null>(null);
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);

  const hayModulo = tieneModulo("app_cliente");
  const puedePublicar = puede("expediente.escribir");

  const cargar = useCallback(() => {
    if (!hayModulo) return;
    let vivo = true;
    setCargando(true);
    appClienteExpedienteApi
      .informe(atencionId)
      .then((r) => {
        if (!vivo) return;
        setInforme(r.informe);
        setPublicacion(r.publicacion);
      })
      // Un informe que todavía no existe NO es un error: es una visita
      // de la que nadie escribió nada para el cliente.
      .catch(() => {
        if (vivo) {
          setInforme(null);
          setPublicacion(null);
        }
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [atencionId, hayModulo]);

  useEffect(() => cargar(), [cargar]);

  if (!hayModulo || cargando) return null;
  if (!informe) return null;

  const cambiar = async (accion: "publicar" | "retener"): Promise<void> => {
    setOcupado(true);
    try {
      const r = await appClienteExpedienteApi.cambiarPublicacion("informe", informe.id, accion);
      setPublicacion(r.publicacion);
      toast.exito(
        accion === "publicar"
          ? "El informe quedó publicado. El dueño lo ve en la app."
          : "El informe queda retenido: el dueño no lo ve."
      );
      onCambio?.();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const estado = publicacion?.estado ?? "borrador";

  return (
    <div className="mt-3 rounded-xl border border-black/10 bg-black/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-text-primary">Informe de la visita</span>
          {estado === "publicado" ? (
            <Badge variant="success">publicado</Badge>
          ) : estado === "retenido" ? (
            <Badge variant="warning">retenido</Badge>
          ) : (
            <Badge variant="neutral">sin publicar</Badge>
          )}
        </div>
        {puedePublicar && (
          <div className="flex flex-wrap gap-2">
            {estado !== "publicado" && (
              <Button variant="secondary" disabled={ocupado} onClick={() => void cambiar("publicar")}>
                Publicar
              </Button>
            )}
            {estado !== "retenido" && (
              <Button variant="ghost" disabled={ocupado} onClick={() => void cambiar("retener")}>
                No publicar todavía
              </Button>
            )}
          </div>
        )}
      </div>
      {!puedePublicar && (
        <p className="mt-1 text-xs text-text-muted">
          Para publicar hace falta poder escribir en el expediente. Pedile a un médico de la
          clínica que lo publique.
        </p>
      )}
      {estado === "publicado" && publicacion?.publicadoNombre && (
        <p className="mt-1 text-xs text-text-muted">
          Publicado por {publicacion.publicadoNombre}
          {publicacion.vistoEn ? " · el dueño ya lo vio" : " · el dueño todavía no lo abrió"}
        </p>
      )}
    </div>
  );
}
