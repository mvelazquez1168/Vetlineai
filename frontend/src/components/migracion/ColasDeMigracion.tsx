import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Card, CardDescription, CardTitle, Input } from "../ui";
import { FilaPendiente, ResumenDeCola, migracionApi } from "../../lib/migracionApi";
import { workspaceApi } from "../../lib/workspaceApi";

// ---------------------------------------------------------------------
// LO QUE LA MIGRACIÓN NO PUDO RESOLVER — prompt 21 §8.
//
// Diez colas, una lista por cola. La pregunta de diseño era si mostrar
// las vacías, y la respuesta es que sí: «identificaciones por revisar:
// 0» es una respuesta útil, y esconderla obliga a recordar qué colas
// existían para saber si ya se revisaron todas.
//
// LAS COLAS NO SE ARREGLAN ACÁ, salvo una. Nueve de las diez llevan a la
// pantalla donde el dato se corrige de verdad —la ficha del cliente, el
// catálogo de servicios— y acá solo se marcan como resueltas. La décima,
// «pacientes por asignar dueño», sí se resuelve acá: el dato que falta
// es exactamente el que la cola conoce, y mandar a otra pantalla para
// elegir un dueño de una lista de candidatos que esa pantalla no tiene
// sería peor.
// ---------------------------------------------------------------------

export function ColasDeMigracion() {
  const [colas, setColas] = useState<ResumenDeCola[] | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);

  const recargar = () => {
    migracionApi
      .colas()
      .then((r) => setColas(r.colas))
      .catch(() => setColas([]));
  };

  useEffect(recargar, []);

  if (colas === null) return <p className="text-sm text-text-muted">Cargando…</p>;

  const total = colas.reduce((a, c) => a + c.pendientes, 0);
  const huboMigracion = colas.some((c) => c.pendientes + c.resueltos > 0);

  if (!huboMigracion) {
    return (
      <Card>
        <CardTitle>Esta clínica no tiene datos importados</CardTitle>
        <CardDescription>
          Las colas de esta pestaña las llena la migración desde otro sistema. Si la clínica
          cargó todo a mano, no hay nada que revisar acá.
        </CardDescription>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <Card>
        <CardTitle>
          {total === 0
            ? "No queda nada pendiente de la migración"
            : `${total} cosa(s) por revisar de la migración`}
        </CardTitle>
        <CardDescription>
          Nada se descartó al importar. Lo que el guion no pudo resolver con certeza se cargó
          igual y quedó acá: descartar en silencio es perder al cliente.
        </CardDescription>
      </Card>

      {colas.map((c) => (
        <div key={c.clave} className="rounded-xl border border-black/5 bg-surface">
          <button
            type="button"
            onClick={() => setAbierta(abierta === c.clave ? null : c.clave)}
            className="flex w-full items-center justify-between gap-3 p-4 text-left"
          >
            <div>
              <p className="text-sm font-semibold text-text-primary">{c.etiqueta}</p>
              <p className="mt-1 text-xs text-text-muted">{c.explicacion}</p>
            </div>
            <span
              className={`shrink-0 rounded-full px-3 py-1 text-sm font-semibold ${
                c.pendientes > 0
                  ? "bg-warning/15 text-warning"
                  : "bg-success/15 text-success"
              }`}
            >
              {c.pendientes}
            </span>
          </button>
          {abierta === c.clave && (
            <div className="border-t border-black/5 p-4">
              <ListaDeCola clave={c.clave} alCambiar={recargar} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function ListaDeCola({ clave, alCambiar }: { clave: string; alCambiar: () => void }) {
  const [filas, setFilas] = useState<FilaPendiente[] | null>(null);

  const recargar = () => {
    migracionApi
      .cola(clave)
      .then((r) => setFilas(r.filas))
      .catch(() => setFilas([]));
  };

  useEffect(recargar, [clave]);

  if (filas === null) return <p className="text-sm text-text-muted">Cargando…</p>;
  if (filas.length === 0) {
    return <p className="text-sm text-text-muted">Nada pendiente en esta cola.</p>;
  }

  const marcar = async (id: string, estado: "resuelto" | "descartado") => {
    await migracionApi.resolver(id, estado);
    recargar();
    alCambiar();
  };

  return (
    <ul className="space-y-2">
      {filas.map((f) => (
        <li key={f.id} className="rounded-lg border border-black/5 bg-background p-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-text-primary">
                {f.destinoNombre ?? `(sin ficha) id de origen ${f.origenId ?? "?"}`}
                {f.destinoNombre && f.origenId && (
                  <span className="ml-2 text-xs font-normal text-text-muted">
                    Digital Vet {f.origenId}
                  </span>
                )}
              </p>
              <p className="mt-1 text-sm text-text-secondary">{f.detalle}</p>
              {f.candidatos.length > 0 && clave !== "paciente_sin_dueno" && (
                <pre className="mt-2 overflow-x-auto rounded bg-surface p-2 text-xs text-text-muted">
                  {JSON.stringify(f.candidatos, null, 2)}
                </pre>
              )}
              {f.destinoId && <EnlaceAlDato entidad={f.entidad} id={f.destinoId} />}
            </div>
            <div className="flex shrink-0 gap-2">
              <Button variant="secondary" onClick={() => marcar(f.id, "resuelto")}>
                Ya está resuelto
              </Button>
              <Button variant="ghost" onClick={() => marcar(f.id, "descartado")}>
                No aplica
              </Button>
            </div>
          </div>
          {clave === "paciente_sin_dueno" && (
            <AsignarDueno
              pendienteId={f.id}
              alAsignar={() => {
                recargar();
                alCambiar();
              }}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

function EnlaceAlDato({ entidad, id }: { entidad: string; id: string }) {
  const destino =
    entidad === "cliente"
      ? `/propietarios/${id}`
      : entidad === "paciente"
        ? `/pacientes/${id}`
        : entidad === "servicio"
          ? "/inventario?tab=servicios"
          : null;
  if (!destino) return null;
  return (
    <Link to={destino} className="mt-2 inline-block text-sm font-semibold text-accent hover:underline">
      Abrir la ficha →
    </Link>
  );
}

/**
 * El buscador de dueño, con el MISMO endpoint tolerante que usan el
 * wizard de nuevo caso y el modal de cita. No se inventa otra búsqueda:
 * la que existe ya aguanta tildes, apellidos invertidos y errores de
 * tipeo, que es justo lo que hace falta acá.
 */
function AsignarDueno({ pendienteId, alAsignar }: { pendienteId: string; alAsignar: () => void }) {
  const [busqueda, setBusqueda] = useState("");
  const [resultados, setResultados] = useState<Array<{ id: string; nombre: string }>>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (busqueda.trim().length < 2) {
      setResultados([]);
      return;
    }
    let vivo = true;
    const t = setTimeout(() => {
      workspaceApi
        .buscarPropietarios(busqueda.trim())
        .then((r) => vivo && setResultados(r.propietarios))
        .catch(() => vivo && setResultados([]));
    }, 250);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [busqueda]);

  const asignar = async (propietarioId: string) => {
    try {
      await migracionApi.asignarDueno(pendienteId, propietarioId);
      alAsignar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo asignar.");
    }
  };

  return (
    <div className="mt-3 border-t border-black/5 pt-3">
      <Input
        label="Buscar al dueño"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
        placeholder="Nombre, teléfono o identificación"
      />
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
      {resultados.length > 0 && (
        <ul className="mt-2 space-y-1">
          {resultados.slice(0, 6).map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => asignar(p.id)}
                className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-background"
              >
                {p.nombre}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
