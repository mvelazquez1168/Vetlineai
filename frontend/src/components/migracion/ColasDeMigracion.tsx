import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Card, CardDescription, CardTitle, useToast } from "../ui";
import { CambiarDuenoModal } from "../paciente/CambiarDuenoModal";
import { duenoApi } from "../../lib/pacientesApi";
import { FilaPendiente, ResumenDeCola, migracionApi } from "../../lib/migracionApi";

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
//
// ---------------------------------------------------------------------
// LO QUE CAMBIÓ EL 4 DE DICIEMBRE (secciones 5 y 6 del prompt)
// ---------------------------------------------------------------------
//
// Acá había un buscador que asignaba la mascota CON UN SOLO CLIC en un
// resultado. Sin confirmación, sin registro de quién lo hizo y sin
// forma de revertirlo. En Medicavet esta cola tiene 964 filas: un error
// de dedo mandaba la mascota a otro cliente para siempre.
//
// Ahora usa el MISMO modal que la ficha del paciente —buscador
// precargado con el nombre del expediente y confirmación con los datos
// del cliente— y las filas resueltas en los últimos siete días muestran
// «Deshacer».
//
// Y POR ESO ESTA COLA PIDE TAMBIÉN LAS RESUELTAS: una fila resuelta
// ayer con «Deshacer» es trabajo que todavía se puede corregir, y
// esconderla sería esconder justo lo que hay que poder revisar.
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
  // La fila que se está asignando. El modal es el MISMO de la ficha del
  // paciente, y recibe el `pendienteId` para que la asignación pase por
  // el endpoint de la cola: así la fila queda resuelta y el «Deshacer»
  // puede devolverla a pendiente.
  const [asignando, setAsignando] = useState<FilaPendiente | null>(null);
  const toast = useToast();

  const recargar = () => {
    migracionApi
      // LAS RESUELTAS SOLO EN LA COLA DEL DUEÑO, que es la única con
      // «Deshacer». En las otras nueve, una fila resuelta es ruido: lo
      // que se corrigió está en la ficha, no acá.
      .cola(clave, clave === "paciente_sin_dueno")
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

  const deshacer = async (cambioId: string) => {
    try {
      const r = await duenoApi.deshacer(cambioId);
      toast.info(`${r.pacienteNombre} volvió a ${r.volvioA}.`);
      recargar();
      alCambiar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo deshacer el cambio.");
    }
  };

  return (
    <>
    {asignando?.destinoId && (
      <CambiarDuenoModal
        abierto
        pacienteId={asignando.destinoId}
        pacienteNombre={asignando.destinoNombre ?? "esta mascota"}
        pendienteId={asignando.id}
        onCerrar={() => setAsignando(null)}
        onCambiado={({ cambioId, nuevoNombre }) => {
          const nombre = asignando.destinoNombre ?? "La mascota";
          recargar();
          alCambiar();
          toast.exito(`${nombre} ahora es de ${nuevoNombre}.`, {
            etiqueta: "Deshacer",
            alUsar: () => void deshacer(cambioId),
          });
        }}
      />
    )}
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
              {/* EL MOTIVO DE LA RESOLUCIÓN, DEBAJO DEL DETALLE Y NO EN
                  SU LUGAR. El detalle dice por qué estaba pendiente; el
                  motivo, por qué ya no lo está. Pisar uno con el otro
                  dejaría la fila sin explicación de la mitad. */}
              {f.motivoResolucion && (
                <p className="mt-1 text-sm text-success">{f.motivoResolucion}</p>
              )}
              {f.candidatos.length > 0 && clave !== "paciente_sin_dueno" && (
                <pre className="mt-2 overflow-x-auto rounded bg-surface p-2 text-xs text-text-muted">
                  {JSON.stringify(f.candidatos, null, 2)}
                </pre>
              )}
              {f.destinoId && <EnlaceAlDato entidad={f.entidad} id={f.destinoId} />}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-2">
              {/* EL «DESHACER» DE 7 DÍAS. Va primero porque es lo único
                  con fecha de vencimiento de una fila ya resuelta. */}
              {f.cambioDeshacibleId && (
                <Button
                  variant="secondary"
                  onClick={() => void deshacer(f.cambioDeshacibleId as string)}
                >
                  Deshacer la asignación
                </Button>
              )}
              {f.estado === "pendiente" && clave !== "paciente_sin_dueno" && (
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => marcar(f.id, "resuelto")}>
                    Ya está resuelto
                  </Button>
                  <Button variant="ghost" onClick={() => marcar(f.id, "descartado")}>
                    No aplica
                  </Button>
                </div>
              )}
              {f.estado !== "pendiente" && !f.cambioDeshacibleId && (
                <span className="rounded-full bg-success/15 px-3 py-1 text-xs font-semibold text-success">
                  {f.estado === "descartado" ? "No aplica" : "Resuelto"}
                  {/* QUIÉN, O QUE FUE EL SISTEMA. «Resuelto por Ana» y
                      «resuelto automáticamente» no son lo mismo, y la
                      diferencia es justo la que alguien va a querer
                      saber de las 691 filas que se cerraron solas. */}
                  {f.resueltoPor ? ` · ${f.resueltoPor}` : " · automático"}
                </span>
              )}
            </div>
          </div>
          {clave === "paciente_sin_dueno" && f.estado === "pendiente" && f.destinoId && (
            <div className="mt-3 border-t border-black/5 pt-3">
              <Button variant="secondary" onClick={() => setAsignando(f)}>
                Asignar dueño…
              </Button>
            </div>
          )}
        </li>
      ))}
    </ul>
    </>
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
