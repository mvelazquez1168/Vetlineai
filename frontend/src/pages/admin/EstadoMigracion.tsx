import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Card, CardDescription, CardTitle, Modal, PageHeader } from "../../components/ui";
import { EstadoMigracion as Estado, migracionApi } from "../../lib/migracionApi";

// ---------------------------------------------------------------------
// ESTADO DE LA MIGRACIÓN Y EL INTERRUPTOR DE LOS ENVÍOS — prompt 21 §8.
//
// ---------------------------------------------------------------------
// POR QUÉ EL NÚMERO VA EN LA CONFIRMACIÓN
// ---------------------------------------------------------------------
//
// «Encender los envíos» suena a prender una luz. Lo que realmente pasa
// es que una clínica que acaba de importar seis años de historia
// empieza a escribirle a todos sus clientes: cumpleaños, vacunas
// vencidas, recordatorios, bienvenidas. Si el teléfono de alguien quedó
// mal normalizado o una mascota fallecida entró como activa, eso se
// descubre con el mensaje ya mandado.
//
// Por eso la confirmación no dice «¿Está seguro?»: dice a cuántas
// personas se les podría escribir y cuántas cosas quedan sin revisar.
// Es la diferencia entre un botón y una decisión.
// ---------------------------------------------------------------------

export function EstadoMigracion() {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recargar = () => {
    migracionApi
      .estado()
      .then(setEstado)
      .catch(() => setEstado(null));
  };

  useEffect(recargar, []);

  const encender = async () => {
    setTrabajando(true);
    setError(null);
    try {
      await migracionApi.liberarEnvios();
      setConfirmando(false);
      recargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo encender.");
    } finally {
      setTrabajando(false);
    }
  };

  const apagar = async () => {
    setTrabajando(true);
    try {
      await migracionApi.apagarEnvios();
      recargar();
    } finally {
      setTrabajando(false);
    }
  };

  return (
    <div>
      <PageHeader
        titulo="Migración y envíos"
        subtitulo="De dónde vinieron los datos de esta clínica y si ya se le puede escribir a sus clientes."
        icono="recibidos"
        modulo="admin"
      />

      {estado === null ? (
        <p className="text-sm text-text-muted">Cargando…</p>
      ) : (
        <div className="space-y-4">
          {/* --- El interruptor ----------------------------------- */}
          <Card>
            <CardTitle>
              {estado.migracionEnCurso ? "Los envíos están apagados" : "Los envíos están encendidos"}
            </CardTitle>
            <CardDescription>
              {estado.migracionEnCurso ? (
                <>
                  Mientras estén apagados, <strong>ningún mensaje sale hacia un cliente</strong>:
                  ni recordatorios de cita, ni vacunas por vencer, ni cumpleaños, ni campañas. Los
                  avisos se siguen registrando con el motivo, así que después se puede ver qué se
                  habría mandado.
                  {estado.activadaEn && (
                    <> Apagados desde el {estado.activadaEn.slice(0, 10)}.</>
                  )}
                </>
              ) : (
                <>
                  La clínica le escribe a sus clientes con normalidad.
                  {estado.liberadaEn && (
                    <>
                      {" "}
                      Encendidos el {estado.liberadaEn.slice(0, 10)}
                      {estado.liberadaPor ? ` por ${estado.liberadaPor}` : ""}.
                    </>
                  )}
                </>
              )}
            </CardDescription>
            <div className="mt-4">
              {estado.migracionEnCurso ? (
                <Button onClick={() => setConfirmando(true)}>Encender los envíos…</Button>
              ) : (
                <Button variant="secondary" onClick={apagar} disabled={trabajando}>
                  Volver a apagarlos
                </Button>
              )}
            </div>
          </Card>

          {/* --- Qué se importó ----------------------------------- */}
          <Card>
            <CardTitle>Lo que se importó</CardTitle>
            <div className="mt-3 grid grid-cols-3 gap-3">
              <Dato n={estado.importados.clientes} que="clientes" />
              <Dato n={estado.importados.pacientes} que="pacientes" />
              <Dato n={estado.importados.servicios} que="servicios" />
            </div>
            {estado.pendientesSinResolver > 0 && (
              <p className="mt-4 text-sm text-text-secondary">
                Quedan <strong>{estado.pendientesSinResolver}</strong> cosas por revisar.{" "}
                <Link to="/admin/calidad-datos" className="font-semibold text-accent hover:underline">
                  Ir a Calidad de datos →
                </Link>
              </p>
            )}
          </Card>

          {/* --- Las corridas ------------------------------------- */}
          <Card>
            <CardTitle>Las corridas</CardTitle>
            <CardDescription>
              Cada vez que se corrió el guion, con qué archivos y en qué modo. Un «ensayo» calcula
              todo y no escribe nada.
            </CardDescription>
            {estado.lotes.length === 0 ? (
              <p className="mt-3 text-sm text-text-muted">Todavía no se corrió ninguna.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {estado.lotes.map((l) => (
                  <li key={l.id} className="rounded-lg border border-black/5 bg-background p-3">
                    <p className="text-sm font-semibold text-text-primary">
                      {l.etapa === "etapa1" ? "Etapa 1 — clientes, pacientes y servicios" : "Etapa 2 — historial"}
                      <span
                        className={`ml-2 rounded-full px-2 py-0.5 text-xs ${
                          l.modo === "aplicado"
                            ? "bg-success/15 text-success"
                            : "bg-black/5 text-text-muted"
                        }`}
                      >
                        {l.modo === "aplicado" ? "aplicado" : "ensayo en vacío"}
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-text-muted">
                      {l.empezadoEn.slice(0, 16).replace("T", " ")}
                      {l.terminadoEn ? "" : " · no terminó"} · {l.archivos.join(", ") || "sin archivos"}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      <Modal
        open={confirmando}
        onClose={() => setConfirmando(false)}
        title="Encender los envíos de la clínica"
      >
        {estado && (
          <div className="space-y-3">
            <p className="text-sm text-text-secondary">
              A partir de que se enciendan, el sistema va a poder escribirle a{" "}
              <strong>{estado.alcanzablesPorCorreo} cliente(s) con correo</strong> de esta clínica:
              recordatorios de cita, vacunas por vencer, cumpleaños y lo que esté activo en
              Notificaciones.
            </p>
            {estado.pendientesSinResolver > 0 && (
              <p className="rounded-lg bg-warning/10 p-3 text-sm text-text-primary">
                Todavía hay <strong>{estado.pendientesSinResolver}</strong> cosas sin revisar de la
                migración —teléfonos que no se entendieron, pacientes sin dueño, posibles
                duplicados—. No impide encender los envíos, pero conviene saberlo: los errores de
                esa lista se descubren con el mensaje ya mandado.
              </p>
            )}
            <p className="text-sm text-text-secondary">
              Queda registrado quién lo encendió y cuándo. Se puede volver a apagar.
            </p>
            {error && <p className="text-sm text-danger">{error}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setConfirmando(false)}>
                Cancelar
              </Button>
              <Button onClick={encender} disabled={trabajando}>
                Sí, encender los envíos
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function Dato({ n, que }: { n: number; que: string }) {
  return (
    <div className="rounded-lg border border-black/5 bg-background p-3 text-center">
      <p className="text-2xl font-bold text-text-primary">{n}</p>
      <p className="text-xs text-text-muted">{que}</p>
    </div>
  );
}
