import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Card, CardDescription, CardTitle, Input, Modal, Select, useToast } from "../ui";
import { formatearFechaCorta } from "../../lib/formatFecha";
import { ColaDeEstudios, EstudioPorAsignar, migracionApi } from "../../lib/migracionApi";

// ---------------------------------------------------------------------
// ESTUDIOS DE LABORATORIO POR ASIGNAR — punto 16 de la cola
//
// ---------------------------------------------------------------------
// ES LA MISMA PANTALLA QUE LAS VACUNAS, Y TIENE QUE SERLO
// ---------------------------------------------------------------------
//
// La pregunta es idéntica —«¿de cuál mascota de este cliente es
// esto?»— así que se contesta igual: una tarjeta por cliente, un botón
// por mascota, la casilla para dejar afuera la que no corresponde, el
// filtro de 18 meses, «Crear mascota…» y «No aplica…».
//
// Lo que cambia es lo que la pantalla ADVIERTE:
//
//   1. **el estudio queda sin valores**, porque Digital Vet no los
//      exporta. Quien lo abra en el expediente tiene que entender que
//      no se perdieron: nunca estuvieron;
//   2. **no hay ningún aviso al cliente**, y acá es más fuerte que en
//      las vacunas: un estudio no vence, así que no entra en ninguna
//      vista de preventivos ni en el envío diario;
//   3. **son miles**. 2 456 en Medicavet. Por eso hay un cierre en
//      bloque de lo viejo, que dice cuántas va a cerrar antes de
//      cerrarlas.
// ---------------------------------------------------------------------

export function EstudiosPorAsignar({ alCambiar }: { alCambiar: () => void }) {
  const toast = useToast();
  const [cola, setCola] = useState<ColaDeEstudios | null>(null);
  const [todas, setTodas] = useState(false);
  const [descartando, setDescartando] = useState<EstudioPorAsignar | null>(null);
  const [creandoPara, setCreandoPara] = useState<{
    propietarioId: string;
    cliente: string;
    estudios: string[];
  } | null>(null);
  const [cerrandoViejos, setCerrandoViejos] = useState(false);

  /**
   * Las filas DESMARCADAS, no las marcadas — igual que en las vacunas y
   * por lo mismo: lo normal es que los estudios de un cliente sean todos
   * de la misma mascota, así que el estado vacío significa «todos».
   */
  const [desmarcadas, setDesmarcadas] = useState<Set<string>>(new Set());

  const alternar = (pendienteId: string) =>
    setDesmarcadas((previo) => {
      const siguiente = new Set(previo);
      if (siguiente.has(pendienteId)) siguiente.delete(pendienteId);
      else siguiente.add(pendienteId);
      return siguiente;
    });

  const recargar = () => {
    setDesmarcadas(new Set());
    migracionApi
      .estudios(todas)
      .then(setCola)
      .catch((e) => toast.error((e as Error).message));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(recargar, [todas]);

  if (!cola) return <p className="text-sm text-text-muted">Cargando…</p>;

  const asignar = async (pendientes: string[], pacienteId: string, nombre: string) => {
    try {
      const r = await migracionApi.asignarEstudios(pendientes, pacienteId);
      const colgados = r.detalle.filter((d) => d.colgadoDeLaAtencion).length;
      toast.exito(
        (r.asignados === 1
          ? `Estudio asignado a ${nombre}. Ya está en su expediente, sin valores.`
          : `${r.asignados} estudios asignados a ${nombre}, en su expediente y sin valores.`) +
          (colgados > 0
            ? ` ${colgados} quedó colgado de la consulta de ese mismo día.`
            : "")
      );
      recargar();
      alCambiar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo asignar.");
    }
  };

  // POR CLIENTE: el trabajo es por cliente, no por estudio.
  const porCliente = new Map<string, { cliente: string; filas: EstudioPorAsignar[] }>();
  for (const f of cola.filas) {
    const ya = porCliente.get(f.propietarioId);
    if (ya) ya.filas.push(f);
    else porCliente.set(f.propietarioId, { cliente: f.cliente, filas: [f] });
  }

  return (
    <div className="space-y-3">
      <Card>
        <CardTitle>
          {cola.recientes} de los últimos {cola.mesesDelFiltro || 18} meses · {cola.antiguas} más
          antiguas
        </CardTitle>
        <CardDescription>
          El reporte de ventas dice de qué <strong>cliente</strong> fue el estudio, no de cuál de
          sus mascotas era la muestra. Al asignarlo queda en el expediente de esa mascota —y
          colgado de la consulta de ese día, si hay una—{" "}
          <strong>sin valores: Digital Vet no los exporta</strong>.{" "}
          <strong>Nada de esto le escribe al cliente</strong>: un estudio no vence, así que no
          entra en ningún recordatorio.
        </CardDescription>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button variant={todas ? "ghost" : "secondary"} onClick={() => setTodas(false)}>
            Últimos 18 meses
          </Button>
          <Button variant={todas ? "secondary" : "ghost"} onClick={() => setTodas(true)}>
            Todos
          </Button>
          <Button variant="ghost" onClick={() => setCerrandoViejos(true)}>
            Cerrar en bloque los viejos…
          </Button>
        </div>

        {cola.sinMascotas > 0 && (
          <p className="mt-3 rounded-lg border border-info/30 bg-info/5 p-3 text-sm text-text-primary">
            <strong>
              {cola.sinMascotas} estudio{cola.sinMascotas === 1 ? "" : "s"} de{" "}
              {cola.clientesSinMascotas} cliente
              {cola.clientesSinMascotas === 1 ? "" : "s"} sin ninguna mascota cargada
            </strong>
            : no hay entre qué elegir. Ahí el camino es «Crear mascota…», que la crea y le asigna
            sus estudios en el mismo paso.
          </p>
        )}
      </Card>

      {porCliente.size === 0 && (
        <Card>
          <CardTitle>No queda ningún estudio por asignar</CardTitle>
          <CardDescription>
            {todas
              ? "Ni reciente ni antiguo."
              : "De los últimos 18 meses. Puede haber más antiguos: véalos con «Todos»."}
          </CardDescription>
        </Card>
      )}

      {[...porCliente.entries()].map(([propietarioId, grupo]) => (
        <div key={propietarioId} className="rounded-xl border border-black/5 bg-surface p-4">
          <div>
            <p className="text-sm font-semibold text-text-primary">
              <Link to={`/admin/propietarios?id=${propietarioId}`} className="hover:underline">
                {grupo.cliente}
              </Link>
            </p>
            <p className="text-xs text-text-muted">
              {grupo.filas.length}{" "}
              {grupo.filas.length === 1 ? "estudio sin asignar" : "estudios sin asignar"}
            </p>
          </div>

          <ul className="mt-3 space-y-2">
            {grupo.filas.map((f) => (
              <li key={f.pendienteId} className="rounded-lg border border-black/5 bg-background p-3">
                {grupo.filas.length > 1 && (
                  <label className="mb-1 flex items-center gap-2 text-xs text-text-muted">
                    <input
                      type="checkbox"
                      checked={!desmarcadas.has(f.pendienteId)}
                      onChange={() => alternar(f.pendienteId)}
                    />
                    Incluirlo al asignar todos juntos
                  </label>
                )}
                <p className="text-sm font-semibold text-text-primary">{f.estudio}</p>
                <p className="text-xs text-text-muted">
                  Del {formatearFechaCorta(f.fecha, null)}
                  {f.documento ? ` · documento ${f.documento}` : ""}
                  {f.tipo !== f.estudio.trim() ? ` · queda como «${f.tipo}»` : ""}
                </p>
                <p className="mt-1 text-sm text-text-secondary">{f.porQue}</p>

                <div className="mt-2 flex flex-wrap gap-2">
                  {f.candidatas.map((c) => (
                    <Button
                      key={c.pacienteId}
                      variant="secondary"
                      onClick={() => void asignar([f.pendienteId], c.pacienteId, c.nombre)}
                    >
                      Asignar a {c.nombre}
                      {c.especie ? ` · ${c.especie}` : ""}
                      {c.edadAnios !== null ? ` · ${Math.round(c.edadAnios)} años` : ""}
                    </Button>
                  ))}
                  <Button
                    variant="ghost"
                    onClick={() =>
                      setCreandoPara({
                        propietarioId,
                        cliente: grupo.cliente,
                        estudios: [f.pendienteId],
                      })
                    }
                  >
                    Crear mascota…
                  </Button>
                  <Button variant="ghost" onClick={() => setDescartando(f)}>
                    No aplica…
                  </Button>
                </div>
              </li>
            ))}
          </ul>

          {/* EN BLOQUE, solo con más de uno. */}
          {grupo.filas.length > 1 && grupo.filas[0].candidatas.length > 0 && (
            <div className="mt-3 border-t border-black/5 pt-3">
              {(() => {
                const marcadas = grupo.filas.filter((x) => !desmarcadas.has(x.pendienteId));
                return (
                  <>
                    <p className="text-xs text-text-muted">
                      {marcadas.length === grupo.filas.length
                        ? `Si los ${grupo.filas.length} son de la misma mascota:`
                        : `Los ${marcadas.length} que dejó marcados, de una vez:`}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {marcadas.length === 0 ? (
                        <p className="text-xs text-text-muted">
                          Desmarcó todos. Marque al menos uno, o asígnelos de a uno con los botones
                          de arriba.
                        </p>
                      ) : (
                        grupo.filas[0].candidatas.map((c) => (
                          <Button
                            key={c.pacienteId}
                            onClick={() =>
                              void asignar(
                                marcadas.map((x) => x.pendienteId),
                                c.pacienteId,
                                c.nombre
                              )
                            }
                          >
                            Asignar los {marcadas.length} a {c.nombre}
                          </Button>
                        ))
                      )}
                    </div>
                  </>
                );
              })()}
            </div>
          )}
        </div>
      ))}

      <DescartarEstudioModal
        estudio={descartando}
        motivos={cola.motivos}
        onCerrar={() => setDescartando(null)}
        onDescartado={() => {
          recargar();
          alCambiar();
        }}
      />
      <CrearMascotaParaEstudiosModal
        para={creandoPara}
        onCerrar={() => setCreandoPara(null)}
        onCreada={() => {
          recargar();
          alCambiar();
        }}
      />
      <CerrarViejosModal
        abierto={cerrandoViejos}
        onCerrar={() => setCerrandoViejos(false)}
        onCerrados={() => {
          recargar();
          alCambiar();
        }}
      />
    </div>
  );
}

/** «No aplica», con motivo obligatorio. */
function DescartarEstudioModal({
  estudio,
  motivos,
  onCerrar,
  onDescartado,
}: {
  estudio: EstudioPorAsignar | null;
  motivos: Array<{ clave: string; etiqueta: string }>;
  onCerrar: () => void;
  onDescartado: () => void;
}) {
  const toast = useToast();
  const [motivo, setMotivo] = useState("");
  const [nota, setNota] = useState("");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    setMotivo("");
    setNota("");
  }, [estudio]);

  if (!estudio) return null;

  const descartar = async () => {
    setGuardando(true);
    try {
      await migracionApi.descartarEstudio(estudio.pendienteId, motivo, nota.trim() || null);
      toast.info("Queda registrado como «no aplica», con su motivo.");
      onDescartado();
      onCerrar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo descartar.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal open onClose={onCerrar} title="¿Por qué no aplica?">
      <p className="text-sm text-text-primary">
        {estudio.estudio}, del {formatearFechaCorta(estudio.fecha, null)}, de {estudio.cliente}.
      </p>
      <p className="mt-2 text-xs text-text-muted">
        No se borra nada: la venta sigue registrada y la fila queda con el motivo, para que alguien
        pueda revisarlo.
      </p>
      <div className="mt-4 space-y-3">
        <Select
          name="motivo-descarte-estudio"
          label="Motivo"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          options={[
            { value: "", label: "Elija el motivo" },
            ...motivos.map((m) => ({ value: m.clave, label: m.etiqueta })),
          ]}
        />
        {motivo === "otro" && (
          <Input
            name="nota-descarte-estudio"
            label="¿Por qué?"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="En una frase"
          />
        )}
        <div className="flex gap-2">
          <Button
            variant="secondary"
            onClick={() => void descartar()}
            disabled={guardando || !motivo}
          >
            {guardando ? "Guardando…" : "No aplica"}
          </Button>
          <Button variant="ghost" onClick={onCerrar} disabled={guardando}>
            Cancelar
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Crear la mascota y asignarle sus estudios, en un paso.
 *
 * Llama al MISMO endpoint que la cola de vacunas, con `estudios` en vez
 * de `pendientes`: crear la mascota —su número de expediente, su evento
 * en la línea de tiempo— es lo mismo desde las dos colas.
 */
function CrearMascotaParaEstudiosModal({
  para,
  onCerrar,
  onCreada,
}: {
  para: { propietarioId: string; cliente: string; estudios: string[] } | null;
  onCerrar: () => void;
  onCreada: () => void;
}) {
  const toast = useToast();
  const [nombre, setNombre] = useState("");
  const [especie, setEspecie] = useState("");
  const [sexo, setSexo] = useState("");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    setNombre("");
    setEspecie("");
    setSexo("");
  }, [para]);

  if (!para) return null;

  const crear = async () => {
    setGuardando(true);
    try {
      const r = await migracionApi.crearMascotaYAsignar({
        propietarioId: para.propietarioId,
        nombre,
        especie,
        sexo: sexo || null,
        pendientes: [],
        estudios: para.estudios,
      });
      toast.exito(
        r.estudiosAsignados > 0
          ? `${nombre} se creó y se le asignaron ${r.estudiosAsignados} estudio(s).` +
              (r.asignadas > 0
                ? ` También se le asignaron ${r.asignadas} aplicación(es) de sus ventas.`
                : "")
          : `${nombre} se creó en la ficha de ${para.cliente}.`
      );
      onCreada();
      onCerrar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo crear la mascota.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal open onClose={onCerrar} title={`Nueva mascota de ${para.cliente}`}>
      <div className="space-y-3">
        <Input
          name="nueva-mascota-estudio-nombre"
          label="Nombre"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
        />
        <Select
          name="nueva-mascota-estudio-especie"
          label="Especie"
          value={especie}
          onChange={(e) => setEspecie(e.target.value)}
          options={[
            { value: "", label: "Elija la especie" },
            { value: "canino", label: "Perro" },
            { value: "felino", label: "Gato" },
            { value: "otro", label: "Otra" },
          ]}
        />
        <Select
          name="nueva-mascota-estudio-sexo"
          label="Sexo (opcional)"
          value={sexo}
          onChange={(e) => setSexo(e.target.value)}
          options={[
            { value: "", label: "Sin especificar" },
            { value: "macho", label: "Macho" },
            { value: "hembra", label: "Hembra" },
          ]}
        />
        <p className="text-xs text-text-muted">
          La ficha queda por completar y aparece así en Pacientes, con el filtro «Ficha por
          completar». Si el cliente no tenía ninguna mascota, también se le asignan las vacunas de
          sus ventas: son suyas y no estaban en ninguna cola.
        </p>
        {para.estudios.length > 0 && (
          <p className="text-xs text-text-primary">
            Al crearla se le asignan {para.estudios.length}{" "}
            {para.estudios.length === 1 ? "estudio" : "estudios"}.
          </p>
        )}
        <div className="flex gap-2">
          <Button onClick={() => void crear()} disabled={guardando || !nombre.trim() || !especie}>
            {guardando ? "Creando…" : "Crear mascota"}
          </Button>
          <Button variant="ghost" onClick={onCerrar} disabled={guardando}>
            Cancelar
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * El cierre en bloque de lo viejo.
 *
 * PREGUNTA PRIMERO CUÁNTOS SON. Dos mil filas no tienen «deshacer», así
 * que el número se dice antes de confirmar y sale del servidor, no de un
 * conteo de la pantalla —que solo tiene las 300 que trajo—.
 */
function CerrarViejosModal({
  abierto,
  onCerrar,
  onCerrados,
}: {
  abierto: boolean;
  onCerrar: () => void;
  onCerrados: () => void;
}) {
  const toast = useToast();
  const [meses, setMeses] = useState("18");
  const [cuantos, setCuantos] = useState<number | null>(null);
  const [trabajando, setTrabajando] = useState(false);

  useEffect(() => {
    setMeses("18");
    setCuantos(null);
  }, [abierto]);

  if (!abierto) return null;

  const contar = async () => {
    setTrabajando(true);
    try {
      const r = await migracionApi.cerrarEstudiosViejos(Number(meses), true);
      setCuantos(r.cerrados);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo contar.");
    } finally {
      setTrabajando(false);
    }
  };

  const cerrar = async () => {
    setTrabajando(true);
    try {
      const r = await migracionApi.cerrarEstudiosViejos(Number(meses), false);
      toast.exito(
        `${r.cerrados} estudio(s) quedaron como «no aplica», con el motivo escrito en cada fila.`
      );
      onCerrados();
      onCerrar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo cerrar.");
    } finally {
      setTrabajando(false);
    }
  };

  return (
    <Modal open onClose={onCerrar} title="Cerrar en bloque los estudios viejos">
      <p className="text-sm text-text-primary">
        Son miles de filas. Resolverlas una por una, a veinte segundos cada una, son más de diez
        horas mirando ventas de hace años para decidir si el hemograma era del gato o del perro.
      </p>
      <p className="mt-2 text-xs text-text-muted">
        Cerrarlas <strong>no borra nada</strong>: cada fila queda como «no aplica» con el motivo y
        la fecha. El estudio no se escribe en ningún expediente, que es lo que ya pasa hoy mientras
        siguen pendientes — la diferencia es que queda dicho.
      </p>
      <div className="mt-4 space-y-3">
        <Input
          name="meses-cierre-estudios"
          label="Más viejos que (meses)"
          type="number"
          value={meses}
          onChange={(e) => {
            setMeses(e.target.value);
            setCuantos(null);
          }}
        />
        <p className="text-xs text-text-muted">
          El mínimo son 6 meses: un cierre en bloque de «lo de los últimos tres meses» no es
          limpiar la cola, es taparla.
        </p>
        {cuantos === null ? (
          <Button variant="secondary" onClick={() => void contar()} disabled={trabajando}>
            {trabajando ? "Contando…" : "Ver cuántos son"}
          </Button>
        ) : (
          <>
            <p className="text-sm font-semibold text-text-primary">
              {cuantos === 0
                ? "No hay ninguno más viejo que eso."
                : `Se van a cerrar ${cuantos} estudio(s).`}
            </p>
            {cuantos > 0 && (
              <Button onClick={() => void cerrar()} disabled={trabajando}>
                {trabajando ? "Cerrando…" : `Cerrar los ${cuantos}`}
              </Button>
            )}
          </>
        )}
        <Button variant="ghost" onClick={onCerrar} disabled={trabajando}>
          Cancelar
        </Button>
      </div>
    </Modal>
  );
}
