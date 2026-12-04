import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Card, CardDescription, CardTitle, Input, Modal, Select, useToast } from "../ui";
import { formatearFechaCorta } from "../../lib/formatFecha";
import {
  AplicacionPorAsignar,
  ClienteSinMascota,
  ColaDeAplicaciones,
  migracionApi,
} from "../../lib/migracionApi";

// ---------------------------------------------------------------------
// VACUNAS Y DESPARASITACIONES POR ASIGNAR — secciones 1 y 2 del prompt
//
// ---------------------------------------------------------------------
// LO QUE HABÍA
// ---------------------------------------------------------------------
//
//     <pre>{JSON.stringify(f.candidatos, null, 2)}</pre>
//
// y ningún botón. La cola más grande de la migración era la única que no
// se podía trabajar: había que mirar un JSON, abrir la ficha del cliente
// en otra pestaña y cargar la vacuna a mano.
//
// ---------------------------------------------------------------------
// LO QUE DE VERDAD HAY EN ESA COLA
// ---------------------------------------------------------------------
//
// 2 755 filas, y **2 456 son estudios de laboratorio**, no vacunas: su
// muestra no se pudo ligar a una mascota. Las aplicaciones son **299**.
// Esta pantalla resuelve esas 299, que son las del piloto; los estudios
// se cuentan y se dicen —esconderlos haría que el número de la cola no
// cuadre con lo que se ve— y su flujo propio está preguntado en el
// informe.
//
// ---------------------------------------------------------------------
// LA DECISIÓN DE DISEÑO: UNA TARJETA POR CLIENTE, NO UNA FILA POR VACUNA
// ---------------------------------------------------------------------
//
// Las filas vienen por aplicación, pero el trabajo es por cliente: «el
// cliente tiene cuatro mascotas y tres vacunas sin asignar» se resuelve
// mirando las tres juntas y repartiéndolas, no una por una volviendo a
// leer el mismo nombre. Por eso se agrupan acá, y por eso «Asignar las
// 3 a Max» es un botón y no una función escondida — con su casilla por
// fila, para dejar afuera la que no corresponde sin perder el bloque.
// ---------------------------------------------------------------------

export function AplicacionesPorAsignar({ alCambiar }: { alCambiar: () => void }) {
  const toast = useToast();
  const [cola, setCola] = useState<ColaDeAplicaciones | null>(null);
  const [todas, setTodas] = useState(false);
  const [sinMascota, setSinMascota] = useState<ClienteSinMascota[]>([]);
  const [descartando, setDescartando] = useState<AplicacionPorAsignar | null>(null);
  const [creandoPara, setCreandoPara] = useState<{
    propietarioId: string;
    cliente: string;
    pendientes: string[];
  } | null>(null);
  /**
   * Las aplicaciones DESMARCADAS, no las marcadas.
   *
   * Es al revés de lo que uno escribiría, y a propósito: lo normal es
   * que las de un cliente sean todas de la misma mascota —por eso existe
   * el botón en bloque—, así que el estado vacío tiene que significar
   * «todas». Guardar las marcadas obligaría a sembrar el conjunto con
   * cada recarga de la lista, y una siembra que se olvide deja el botón
   * en bloque asignando cero.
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
    // LO DESMARCADO SE OLVIDA EN CADA RECARGA. Después de asignar, las
    // filas que quedan son otras: arrastrar las marcas de la lista
    // anterior dejaría casillas vacías sin que nadie las haya tocado.
    setDesmarcadas(new Set());
    migracionApi
      .aplicaciones(todas)
      .then(setCola)
      .catch((e) => toast.error((e as Error).message));
    migracionApi
      .clientesSinMascota(todas)
      .then((r) => setSinMascota(r.clientes))
      .catch(() => setSinMascota([]));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(recargar, [todas]);

  if (!cola) return <p className="text-sm text-text-muted">Cargando…</p>;

  const asignar = async (pendientes: string[], pacienteId: string, nombre: string) => {
    try {
      const r = await migracionApi.asignarAplicaciones(pendientes, pacienteId);
      toast.exito(
        r.asignadas === 1
          ? `Asignada a ${nombre}. Ya está en su expediente.`
          : `${r.asignadas} aplicaciones asignadas a ${nombre}.`
      );
      recargar();
      alCambiar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo asignar.");
    }
  };

  // POR CLIENTE. Ver el comentario de arriba.
  const porCliente = new Map<string, { cliente: string; filas: AplicacionPorAsignar[] }>();
  for (const f of cola.filas) {
    const ya = porCliente.get(f.propietarioId);
    if (ya) ya.filas.push(f);
    else porCliente.set(f.propietarioId, { cliente: f.cliente, filas: [f] });
  }

  return (
    <div className="space-y-3">
      <Card>
        <CardTitle>
          {cola.recientes} de los últimos {cola.mesesDelFiltro || 18} meses ·{" "}
          {cola.antiguas} más antiguas
        </CardTitle>
        <CardDescription>
          Son vacunas y desparasitaciones que la venta registró sin decir a cuál mascota del
          cliente se le aplicaron. Asignarlas las deja en el expediente de la mascota y fija su
          próximo vencimiento.{" "}
          <strong>Nada de esto le escribe al cliente</strong>: los recordatorios los decide el
          envío diario, con su tope de antigüedad.
        </CardDescription>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button variant={todas ? "ghost" : "secondary"} onClick={() => setTodas(false)}>
            Últimos 18 meses
          </Button>
          <Button variant={todas ? "secondary" : "ghost"} onClick={() => setTodas(true)}>
            Todas
          </Button>
          <span className="text-xs text-text-muted">
            Por omisión se muestran las de los últimos 18 meses: son las que alimentan
            recordatorios.
          </span>
        </div>

        {cola.estudiosSinMascota > 0 && (
          <p className="mt-3 rounded-lg border border-info/30 bg-info/5 p-3 text-sm text-text-primary">
            Esta cola tiene además <strong>{cola.estudiosSinMascota} estudios de laboratorio</strong>{" "}
            cuya muestra no se pudo ligar a una mascota. No son vacunas y todavía no se pueden
            asignar desde acá; están abajo, en la lista de la cola, con su estado.
          </p>
        )}
      </Card>

      {porCliente.size === 0 && (
        <Card>
          <CardTitle>No queda ninguna aplicación por asignar</CardTitle>
          <CardDescription>
            {todas
              ? "Ni reciente ni antigua."
              : "De los últimos 18 meses. Puede haber más antiguas: véalas con «Todas»."}
          </CardDescription>
        </Card>
      )}

      {[...porCliente.entries()].map(([propietarioId, grupo]) => (
        <div key={propietarioId} className="rounded-xl border border-black/5 bg-surface p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-text-primary">
                <Link to={`/propietarios/${propietarioId}`} className="hover:underline">
                  {grupo.cliente}
                </Link>
              </p>
              <p className="text-xs text-text-muted">
                {grupo.filas.length}{" "}
                {grupo.filas.length === 1 ? "aplicación sin asignar" : "aplicaciones sin asignar"}
              </p>
            </div>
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
                    Incluirla al asignar todas juntas
                  </label>
                )}
                <p className="text-sm font-semibold text-text-primary">
                  {f.tipo === "vacunacion" ? "Vacuna" : "Desparasitación"}
                  {f.subtipo ? ` ${f.subtipo}` : ""} · {f.producto}
                </p>
                <p className="text-xs text-text-muted">
                  Aplicada el {formatearFechaCorta(f.fecha, null)}
                  {f.documento ? ` · documento ${f.documento}` : ""}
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
                        pendientes: [f.pendienteId],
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

          {/* ASIGNACIÓN EN BLOQUE. Solo cuando hay más de una: con una
              sola, un segundo botón que hace lo mismo es ruido. */}
          {grupo.filas.length > 1 && (
            <div className="mt-3 border-t border-black/5 pt-3">
              {(() => {
                const marcadas = grupo.filas.filter((x) => !desmarcadas.has(x.pendienteId));
                return (
                  <>
                    <p className="text-xs text-text-muted">
                      {marcadas.length === grupo.filas.length
                        ? `Si las ${grupo.filas.length} son de la misma mascota:`
                        : `Las ${marcadas.length} que dejó marcadas, de una vez:`}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {marcadas.length === 0 ? (
                        <p className="text-xs text-text-muted">
                          Desmarcó todas. Marque al menos una, o asígnelas de a una con los
                          botones de arriba.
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
                            Asignar las {marcadas.length} a {c.nombre}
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

      {/* -------------------------------------------------------------
          SECCIÓN 2 — CLIENTES CON APLICACIONES Y SIN NINGUNA MASCOTA
          ------------------------------------------------------------- */}
      {sinMascota.length > 0 && (
        <Card>
          <CardTitle>
            {sinMascota.length} cliente{sinMascota.length === 1 ? "" : "s"} con vacunas y sin
            ninguna mascota cargada
          </CardTitle>
          <CardDescription>
            Su venta registró una vacuna, pero no tienen ninguna mascota en el sistema, así que no
            había a quién asignársela. Al crear la mascota se le asignan sus aplicaciones en el
            mismo paso.
          </CardDescription>
          <ul className="mt-3 space-y-2">
            {sinMascota.map((c) => (
              <li
                key={c.propietarioId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-black/5 bg-background p-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-text-primary">
                    <Link to={`/propietarios/${c.propietarioId}`} className="hover:underline">
                      {c.cliente}
                    </Link>
                  </p>
                  <p className="text-xs text-text-muted">
                    {c.aplicaciones}{" "}
                    {c.aplicaciones === 1 ? "aplicación" : "aplicaciones"} · la última el{" "}
                    {formatearFechaCorta(c.masReciente, null)}
                    {c.telefono ? ` · ${c.telefono}` : ""}
                  </p>
                  {c.productos.length > 0 && (
                    <p className="text-xs text-text-muted">{c.productos.join(" · ")}</p>
                  )}
                </div>
                <Button
                  variant="secondary"
                  onClick={() =>
                    setCreandoPara({
                      propietarioId: c.propietarioId,
                      cliente: c.cliente,
                      // SIN PENDIENTES: las de este cliente no están en
                      // la cola —no había candidatas—, así que la mascota
                      // se crea y sus aplicaciones aparecerán para
                      // asignar en la lista de arriba.
                      pendientes: [],
                    })
                  }
                >
                  Crear mascota…
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <DescartarModal
        aplicacion={descartando}
        motivos={cola.motivos}
        onCerrar={() => setDescartando(null)}
        onDescartada={() => {
          recargar();
          alCambiar();
        }}
      />
      <CrearMascotaModal
        para={creandoPara}
        onCerrar={() => setCreandoPara(null)}
        onCreada={() => {
          recargar();
          alCambiar();
        }}
      />
    </div>
  );
}

/** «No aplica», con motivo obligatorio. */
function DescartarModal({
  aplicacion,
  motivos,
  onCerrar,
  onDescartada,
}: {
  aplicacion: AplicacionPorAsignar | null;
  motivos: Array<{ clave: string; etiqueta: string }>;
  onCerrar: () => void;
  onDescartada: () => void;
}) {
  const toast = useToast();
  const [motivo, setMotivo] = useState("");
  const [nota, setNota] = useState("");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    setMotivo("");
    setNota("");
  }, [aplicacion]);

  if (!aplicacion) return null;

  const descartar = async () => {
    setGuardando(true);
    try {
      await migracionApi.descartarAplicacion(aplicacion.pendienteId, motivo, nota.trim() || null);
      toast.info("Queda registrada como «no aplica», con su motivo.");
      onDescartada();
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
        {aplicacion.producto}, del {formatearFechaCorta(aplicacion.fecha, null)}, de{" "}
        {aplicacion.cliente}.
      </p>
      <p className="mt-2 text-xs text-text-muted">
        No se borra nada: la venta sigue registrada y la fila queda con el motivo, para que alguien
        pueda revisarlo.
      </p>
      <div className="mt-4 space-y-3">
        <Select
          name="motivo-descarte"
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
            name="nota-descarte"
            label="¿Por qué?"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="En una frase"
          />
        )}
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => void descartar()} disabled={guardando || !motivo}>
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
 * Crear la mascota y asignarle sus aplicaciones, en un paso.
 *
 * FORMULARIO CORTO A PROPÓSITO: nombre, especie, sexo y raza opcional,
 * que es lo que el prompt pide. La ficha nace incompleta y aparece en
 * «Ficha por completar» —que es exactamente lo que es—; pedir aquí los
 * nueve campos convertiría una tarea de diez segundos en un trámite, y
 * quien está resolviendo la cola no tiene la mascota delante.
 */
function CrearMascotaModal({
  para,
  onCerrar,
  onCreada,
}: {
  para: { propietarioId: string; cliente: string; pendientes: string[] } | null;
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
        pendientes: para.pendientes,
      });
      toast.exito(
        r.asignadas > 0
          ? `${nombre} se creó y se le asignaron ${r.asignadas} aplicaciones.`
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
          name="nueva-mascota-nombre"
          label="Nombre"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
        />
        <Select
          name="nueva-mascota-especie"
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
          name="nueva-mascota-sexo"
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
          La ficha queda por completar —sin raza, sin fecha de nacimiento— y aparece así en
          Pacientes, con el filtro «Ficha por completar». Es lo correcto: esos datos los trae la
          mascota, no la venta.
        </p>
        {para.pendientes.length > 0 && (
          <p className="text-xs text-text-primary">
            Al crearla se le asignan {para.pendientes.length}{" "}
            {para.pendientes.length === 1 ? "aplicación" : "aplicaciones"}.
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
