import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Button,
  Card,
  CardDescription,
  CardTitle,
  EmptyState,
  Input,
  LoadingState,
  MenuExportar,
  Modal,
  Pagination,
  Select,
  Table,
  useToast,
} from "../ui";
import { NombreDeCliente } from "./NombreDeCliente";
import { guardarComoArchivo } from "../../lib/descargas";
import {
  ClientePorRecuperar,
  PaginaPorRecuperar,
  FiltrosPorRecuperar,
  ResultadoDeLlamada,
  crmGestionApi,
} from "../../lib/crmGestionApi";
import { pacientesApi } from "../../lib/pacientesApi";
import { clinicaApi } from "../../lib/clinicaApi";
import { colones } from "../../lib/colones";
import { workspaceApi } from "../../lib/workspaceApi";

// ---------------------------------------------------------------------
// CRM › POR RECUPERAR — hallazgo 6
//
// ---------------------------------------------------------------------
// QUÉ ESTABA MAL
// ---------------------------------------------------------------------
//
// La pantalla dibujaba **los 234 clientes en una sola tabla**, sin
// paginación, sin búsqueda, sin exportación y sin ningún lugar donde
// anotar el resultado de la llamada. Miguel creyó que faltaban filas.
//
// Con 234 clientes repartidos entre tres personas, la parte que faltaba
// no era la tabla: era saber **a quién ya llamaron**. El segundo que
// marca el mismo número se enteraba por el cliente.
//
// ---------------------------------------------------------------------
// LO QUE SE PUEDE ANOTAR, Y LO QUE LA PANTALLA OFRECE DESPUÉS
// ---------------------------------------------------------------------
//
// Los cinco resultados vienen del BACKEND
// (`crm/seguimientoPorRecuperar.ts`) y no están escritos acá: cada uno
// trae lo que habilita. Dos de ellos —«ya no tiene la mascota» y «se
// cambió de clínica»— **ofrecen dar de baja la mascota**, que es lo que
// saca al cliente de la lista para siempre; «no quiere avisos» ofrece
// cortarle los avisos.
//
// Y LAS DOS COSAS LAS CONFIRMA UNA PERSONA, viendo de qué mascota se
// trata. Hacerlas solas, con lo que alguien marcó en una llamada de
// treinta segundos, sería dar de baja al paciente equivocado de un
// cliente con cuatro.
// ---------------------------------------------------------------------

export function PorRecuperarPanel() {
  const toast = useToast();
  const [pagina, setPagina] = useState<PaginaPorRecuperar | null>(null);
  const [nPagina, setNPagina] = useState(1);
  const [busqueda, setBusqueda] = useState("");
  const [texto, setTexto] = useState("");
  const [cargando, setCargando] = useState(true);
  const [resultados, setResultados] = useState<ResultadoDeLlamada[]>([]);
  const [llamando, setLlamando] = useState<ClientePorRecuperar | null>(null);
  const [exportando, setExportando] = useState(false);

  // ---------------------------------------------------------------
  // LOS FILTROS Y LA SELECCION — cola C, punto 22
  // ---------------------------------------------------------------
  //
  // La clinica no llama a 234 personas: llama a las que vale la pena
  // llamar. Los cuatro filtros son las cuatro preguntas con las que se
  // decide eso.
  const [filtros, setFiltros] = useState<FiltrosPorRecuperar>({});
  /**
   * LOS ELEGIDOS, POR ID Y NO POR FILA.
   *
   * Sobrevive a cambiar de pagina y a filtrar, que es lo que hace falta
   * para armar una campana de treinta clientes repartidos en dos
   * paginas. Y por eso el contador dice cuantos hay elegidos EN TOTAL,
   * no cuantos se ven.
   */
  const [elegidos, setElegidos] = useState<Set<string>>(new Set());
  const [guardandoSegmento, setGuardandoSegmento] = useState(false);
  const [abrirSegmento, setAbrirSegmento] = useState(false);
  const [nombreSegmento, setNombreSegmento] = useState("");
  const [tipoSegmento, setTipoSegmento] = useState<"fijo" | "dinamico">("fijo");
  const [abrirAsignar, setAbrirAsignar] = useState(false);
  const [responsable, setResponsable] = useState("");
  const [notaAsignacion, setNotaAsignacion] = useState("");
  const [personas, setPersonas] = useState<Array<{ id: string; nombre: string }>>([]);
  const navegar = useNavigate();

  const cargar = () => {
    setCargando(true);
    crmGestionApi
      .porRecuperar({ pagina: nPagina, q: texto, filtros })
      .then(setPagina)
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
  };

  // LOS FILTROS ENTRAN EN LAS DEPENDENCIAS SERIALIZADOS: el objeto es
  // nuevo en cada render y el efecto se repetiria para siempre.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(cargar, [nPagina, texto, JSON.stringify(filtros)]);

  useEffect(() => {
    crmGestionApi
      .resultadosDeLlamada()
      .then((r) => setResultados(r.resultados))
      .catch(() => setResultados([]));
    // QUIENES PUEDEN RECIBIR UNA LLAMADA: el personal de la clinica, el
    // mismo listado que ya usa «asignar oportunidades» (Crm.tsx:536).
    clinicaApi
      .personas()
      .then((r) => setPersonas(r.personas.map((x) => ({ id: x.id, nombre: x.nombre }))))
      .catch(() => setPersonas([]));
  }, []);

  /** Cambia un filtro y vuelve a la primera pagina. */
  const cambiarFiltro = (parche: Partial<FiltrosPorRecuperar>) => {
    setFiltros((f) => ({ ...f, ...parche }));
    setNPagina(1);
  };

  const alternarElegido = (id: string) => {
    setElegidos((previos) => {
      const siguiente = new Set(previos);
      if (siguiente.has(id)) siguiente.delete(id);
      else siguiente.add(id);
      return siguiente;
    });
  };

  /**
   * «ELEGIR TODOS» ES LOS DE ESTA PAGINA, y lo dice el boton.
   *
   * No los del filtro entero, y es a proposito: elegir 234 clientes con
   * un clic para despues mandarles una campana es el tipo de accion que
   * uno hace sin querer. Quien quiera los 234 pasa las paginas, o guarda
   * el filtro como segmento dinamico, que es justo para eso.
   */
  const elegirPagina = () => {
    const ids = (pagina?.filas ?? []).map((f) => f.propietarioId);
    const todosYa = ids.every((id) => elegidos.has(id));
    setElegidos((previos) => {
      const siguiente = new Set(previos);
      for (const id of ids) {
        if (todosYa) siguiente.delete(id);
        else siguiente.add(id);
      }
      return siguiente;
    });
  };

  /**
   * Guarda el segmento. Con `conCampana`, sigue derecho al editor de la
   * campaña con ese segmento elegido.
   */
  const guardarSegmento = async (conCampana = false) => {
    setGuardandoSegmento(true);
    try {
      const r = await crmGestionApi.segmentoPorRecuperar(
        tipoSegmento === "dinamico"
          ? { nombre: nombreSegmento, desdeFiltros: true }
          : { nombre: nombreSegmento, ids: [...elegidos] },
        filtros
      );
      // LO QUE NO SE PUDO TRADUCIR SE DICE, no se guarda en silencio: un
      // segmento que dice representar un filtro y representa otro es
      // peor que no tenerlo.
      toast.exito(
        r.sinTraducir.length > 0
          ? `Segmento guardado, pero NO incluye: ${r.sinTraducir.join("; ")}.`
          : tipoSegmento === "dinamico"
            ? "Segmento dinámico guardado: se vuelve a evaluar cada vez que se usa."
            : `Segmento fijo guardado con ${elegidos.size} clientes.`
      );
      setAbrirSegmento(false);
      setNombreSegmento("");
      // SI PIDIÓ LA CAMPAÑA, va derecho al editor con el segmento ya
      // puesto. Guardar el segmento y después buscarlo a mano en una
      // lista de nombres parecidos es donde se elige el equivocado.
      if (conCampana) {
        navegar(`/crm?tab=campanas&segmento=${r.id}`);
        return;
      }
      setElegidos(new Set());
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardandoSegmento(false);
    }
  };

  /** Lo que impide guardar, en un solo lugar: los dos botones lo comparten. */
  const noSePuedeGuardar =
    guardandoSegmento ||
    nombreSegmento.trim().length < 3 ||
    (tipoSegmento === "fijo" && elegidos.size === 0);

  const asignar = async () => {
    setGuardandoSegmento(true);
    try {
      const r = await crmGestionApi.asignarLlamadas({
        ids: [...elegidos],
        responsableId: responsable,
        nota: notaAsignacion || undefined,
      });
      // LOS QUE YA TENIAN LLAMADA NO SE PISAN, y se dice cuantos: así
      // nadie cree que reparti treinta y en realidad reparti
      // veintisiete.
      toast.exito(
        r.yaAsignados.length > 0
          ? `${r.asignadas} llamadas asignadas. ${r.yaAsignados.length} ya las tenía alguien y no se tocaron.`
          : `${r.asignadas} llamadas asignadas.`
      );
      setAbrirAsignar(false);
      setElegidos(new Set());
      cargar();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardandoSegmento(false);
    }
  };

  const exportar = async (formato: "excel" | "pdf") => {
    setExportando(true);
    try {
      const { blob, filename } = await crmGestionApi.exportarPorRecuperar(formato, texto);
      guardarComoArchivo(
        blob,
        filename ?? `por-recuperar.${formato === "excel" ? "xlsx" : "pdf"}`
      );
      toast.exito("Descargado con la búsqueda que está aplicada, y con todas las filas.");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setExportando(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-info/30 bg-info/5 p-3 text-sm text-text-primary">
        <strong>A estos clientes no les escribe el sistema.</strong> Todo lo que deben sus mascotas
        venció hace más del tope que configuró la clínica <em>y</em> no vienen desde entonces: ni una
        atención, ni una compra, ni una cita. El recordatorio automático no sale porque un correo que
        diga «su perro debe la rabia» dos años después molesta y no trae a nadie; lo que funciona acá
        es una llamada.{" "}
        <strong>
          Quien sigue viniendo no aparece en esta lista: recibe su recordatorio como cualquier
          cliente, aunque lo que deba sea viejo.
        </strong>{" "}
        <Link className="underline" to="/admin/politicas">
          El tope se cambia en Administración › Políticas
        </Link>
        .
      </div>

      <Card>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <CardTitle>
              {pagina ? pagina.total : "…"} cliente{pagina?.total === 1 ? "" : "s"} por recuperar
            </CardTitle>
            <CardDescription>
              Ordenados por el preventivo más reciente que deben: arriba, los que se fueron hace
              menos.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setNPagina(1);
                setTexto(busqueda.trim());
              }}
              className="flex items-end gap-2"
            >
              <Input
                name="buscar-por-recuperar"
                label="Buscar"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Nombre o teléfono"
              />
              <Button variant="secondary" type="submit">
                Buscar
              </Button>
              {texto !== "" && (
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => {
                    setBusqueda("");
                    setTexto("");
                    setNPagina(1);
                  }}
                >
                  Quitar
                </Button>
              )}
            </form>
            {/* LA PLANILLA ES PARA REPARTIR LAS LLAMADAS, que es lo que
                el hallazgo pide. La arma el backend con TODAS las filas,
                no con las 25 de la página. */}
            <MenuExportar onExportar={exportar} deshabilitado={exportando} />
          </div>
        </div>

        {/* --------------------------------------------------------------
            LOS CUATRO FILTROS (cola C, punto 22)
            --------------------------------------------------------------
            Son las cuatro preguntas con las que se decide a quien llamar:
            de que especie, hace cuanto que no viene, cuanto gasto en toda
            su historia y cuantos preventivos debe. */}
        <div className="mt-3 grid gap-3 rounded-lg border border-border bg-surface-muted p-3 sm:grid-cols-2 lg:grid-cols-5">
          <Select
            name="filtro-especie"
            label="Especie"
            value={filtros.especies?.[0] ?? ""}
            onChange={(e) =>
              cambiarFiltro({
                // VACIO ES `undefined` Y NO `[]`: el arreglo vacio
                // significaria «ninguna especie» y la lista vendria sin
                // una sola fila.
                especies: e.target.value ? [e.target.value] : undefined,
              })
            }
            options={[
              { value: "", label: "Todas" },
              // LO QUE HAY EN LA BASE, no una lista escrita aca.
              ...(pagina?.especiesDisponibles ?? []).map((x) => ({ value: x, label: x })),
            ]}
          />
          <Input
            name="filtro-actividad-desde"
            type="date"
            label="Sin venir desde"
            value={filtros.actividadDesde ?? ""}
            onChange={(e) => cambiarFiltro({ actividadDesde: e.target.value || undefined })}
          />
          <Input
            name="filtro-actividad-hasta"
            type="date"
            label="Sin venir hasta"
            value={filtros.actividadHasta ?? ""}
            onChange={(e) => cambiarFiltro({ actividadHasta: e.target.value || undefined })}
          />
          <Input
            name="filtro-gasto"
            type="number"
            label="Gastó al menos"
            placeholder="colones"
            value={filtros.gastoMinimo ?? ""}
            onChange={(e) => cambiarFiltro({ gastoMinimo: e.target.value || undefined })}
          />
          <Input
            name="filtro-pendientes"
            type="number"
            label="Debe al menos"
            placeholder="preventivos"
            value={filtros.pendientesMinimo ?? ""}
            onChange={(e) => cambiarFiltro({ pendientesMinimo: e.target.value || undefined })}
          />
        </div>

        {/* LA BARRA DE LA SELECCION: aparece solo cuando hay alguien
            elegido, y dice CUANTOS EN TOTAL —no cuantos se ven—, porque
            la seleccion sobrevive a cambiar de pagina. */}
        {elegidos.size > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-primary/5 p-3">
            <span className="text-sm font-semibold text-text-primary">
              {elegidos.size} cliente{elegidos.size === 1 ? "" : "s"} elegido
              {elegidos.size === 1 ? "" : "s"}
            </span>
            <Button
              variant="secondary"
              onClick={() => {
                setTipoSegmento("fijo");
                setAbrirSegmento(true);
              }}
            >
              Guardar como segmento
            </Button>
            <Button variant="secondary" onClick={() => setAbrirAsignar(true)}>
              Asignar llamadas
            </Button>
            <Button variant="ghost" onClick={() => setElegidos(new Set())}>
              Quitar la selección
            </Button>
          </div>
        )}

        {cargando ? (
          <LoadingState />
        ) : !pagina || pagina.filas.length === 0 ? (
          <div className="mt-3">
            <EmptyState
              titulo={texto ? "Nadie con ese nombre o teléfono" : "Nadie por recuperar"}
              texto={
                texto
                  ? "Pruebe con menos letras, o quite la búsqueda."
                  : "Ningún cliente tiene todos sus preventivos vencidos por fuera del tope de antigüedad."
              }
            />
          </div>
        ) : (
          <>
            <div className="mt-3">
              <Table<ClientePorRecuperar>
                columns={[
                  {
                    key: "elegir",
                    // EL ENCABEZADO ES EL «ELEGIR TODOS» y dice que es
                    // de esta pagina, no del filtro entero.
                    header: (
                      <label className="flex items-center gap-1 text-xs font-normal">
                        <input
                          type="checkbox"
                          aria-label="Elegir los de esta página"
                          checked={
                            pagina.filas.length > 0 &&
                            pagina.filas.every((f) => elegidos.has(f.propietarioId))
                          }
                          onChange={elegirPagina}
                        />
                        <span>esta página</span>
                      </label>
                    ),
                    render: (f) => (
                      <input
                        type="checkbox"
                        aria-label={`Elegir ${f.cliente}`}
                        checked={elegidos.has(f.propietarioId)}
                        onChange={() => alternarElegido(f.propietarioId)}
                      />
                    ),
                  },
                  {
                    key: "cliente",
                    header: "Cliente",
                    render: (f) => (
                      <NombreDeCliente propietarioId={f.propietarioId} nombre={f.cliente} />
                    ),
                  },
                  {
                    key: "telefono",
                    header: "Teléfono",
                    render: (f) => f.telefono ?? <span className="text-text-muted">—</span>,
                  },
                  { key: "mascotas", header: "Mascotas", render: (f) => `${f.mascotas}` },
                  { key: "pendientes", header: "Pendientes", render: (f) => `${f.pendientes}` },
                  {
                    key: "masReciente",
                    header: "Lo más reciente que debe",
                    render: (f) => f.masReciente,
                  },
                  {
                    key: "ultimaActividad",
                    header: "Última actividad",
                    render: (f) =>
                      f.ultimaActividad ?? <span className="text-text-muted">sin registro</span>,
                  },
                  {
                    key: "gastado",
                    header: "Gastó",
                    // CON LA DEFINICION DE INGRESO DEL SISTEMA, la
                    // misma que usa Finanzas: la calcula el backend.
                    render: (f) => colones(f.gastado),
                  },
                  {
                    key: "seguimiento",
                    header: "Seguimiento",
                    // TRES ESTADOS Y NO DOS. «La tiene Ana» es una
                    // llamada repartida y sin hacer; el resultado es una
                    // llamada hecha. Mostrar «sin llamar» en las dos es
                    // cómo dos personas terminan llamando al mismo
                    // número, que es el defecto que repartir vino a
                    // resolver.
                    render: (f) =>
                      f.asignadaA ? (
                        <span className="text-xs">
                          <span className="font-semibold text-primary">
                            La tiene {f.asignadaA}
                          </span>
                          <br />
                          <span className="text-text-muted">sin llamar todavía</span>
                        </span>
                      ) : f.seguimiento ? (
                        <span className="text-xs">
                          <span className="font-semibold text-text-primary">
                            {f.seguimiento.resultado}
                          </span>
                          <br />
                          <span className="text-text-muted">
                            {f.seguimiento.cuando}
                            {f.seguimiento.quien ? ` · ${f.seguimiento.quien}` : ""}
                          </span>
                        </span>
                      ) : (
                        <span className="text-text-muted">sin llamar</span>
                      ),
                  },
                  {
                    key: "acciones",
                    header: "",
                    render: (f) => (
                      <Button variant="secondary" onClick={() => setLlamando(f)}>
                        Llamado…
                      </Button>
                    ),
                  },
                ]}
                data={pagina.filas}
                rowKey={(f) => f.propietarioId}
                emptyMessage="Nadie por recuperar."
              />
            </div>
            <div className="mt-3">
              <Pagination
                pagina={pagina.pagina}
                total={pagina.total}
                porPagina={pagina.porPagina}
                onPagina={setNPagina}
                sustantivo={{ singular: "cliente", plural: "clientes" }}
              />
            </div>
          </>
        )}
      </Card>

      {/* --------------------------------------------------------------
          GUARDAR LA SELECCION COMO SEGMENTO — fijo o dinamico
          --------------------------------------------------------------
          Son dos cosas distintas y la pantalla lo dice: el FIJO son
          estos clientes para siempre; el DINAMICO es el filtro, y los
          clientes se vuelven a calcular cada vez que se usa. Una campana
          de diciembre quiere el fijo; «los que no vienen hace un año»
          quiere el dinamico. */}
      <Modal
        open={abrirSegmento}
        onClose={() => setAbrirSegmento(false)}
        title="Guardar como segmento"
      >
        <div className="space-y-3">
          <Input
            name="nombre-segmento"
            label="Nombre del segmento"
            value={nombreSegmento}
            onChange={(e) => setNombreSegmento(e.target.value)}
            placeholder="Caninos que no vienen hace un año"
          />
          <Select
            name="tipo-segmento"
            label="Qué guarda"
            value={tipoSegmento}
            onChange={(e) => setTipoSegmento(e.target.value as "fijo" | "dinamico")}
            options={[
              { value: "fijo", label: `Estos ${elegidos.size} clientes y no otros` },
              { value: "dinamico", label: "El filtro: se vuelve a calcular cada vez" },
            ]}
          />
          <p className="text-xs text-text-muted">
            {tipoSegmento === "fijo"
              ? "La lista queda congelada hoy. Sirve para una campaña puntual."
              : "La lista se recalcula al usarlo, así que puede traer clientes que hoy no están y dejar afuera a los que vuelvan."}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAbrirSegmento(false)}>
              Cancelar
            </Button>
            <Button
              variant="secondary"
              onClick={() => void guardarSegmento(false)}
              disabled={noSePuedeGuardar}
            >
              {guardandoSegmento ? "Guardando…" : "Guardar"}
            </Button>
            {/* GUARDAR Y SEGUIR A LA CAMPAÑA, que es lo que casi siempre
                se quiere: el segmento no se guarda para mirarlo. */}
            <Button onClick={() => void guardarSegmento(true)} disabled={noSePuedeGuardar}>
              Guardar y crear campaña
            </Button>
          </div>
        </div>
      </Modal>

      {/* REPARTIR LAS LLAMADAS: una tarea abierta por cliente. A quien
          ya tiene una no se le pisa, y el aviso lo dice. */}
      <Modal
        open={abrirAsignar}
        onClose={() => setAbrirAsignar(false)}
        title={`Asignar ${elegidos.size} llamada${elegidos.size === 1 ? "" : "s"}`}
      >
        <div className="space-y-3">
          <Select
            name="responsable-llamadas"
            label="Quién llama"
            value={responsable}
            onChange={(e) => setResponsable(e.target.value)}
            options={[
              { value: "", label: "Elija a quién" },
              ...personas.map((x) => ({ value: x.id, label: x.nombre })),
            ]}
          />
          <Input
            name="nota-llamadas"
            label="Nota para quien llama (opcional)"
            value={notaAsignacion}
            onChange={(e) => setNotaAsignacion(e.target.value)}
            placeholder="Ofrecer el paquete de vacunación"
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAbrirAsignar(false)}>
              Cancelar
            </Button>
            <Button onClick={asignar} disabled={guardandoSegmento || responsable === ""}>
              {guardandoSegmento ? "Asignando…" : "Asignar"}
            </Button>
          </div>
        </div>
      </Modal>

      <LlamadaModal
        cliente={llamando}
        resultados={resultados}
        onCerrar={() => setLlamando(null)}
        onGuardado={cargar}
      />
    </div>
  );
}

/**
 * «Llamado», con su resultado — y lo que el resultado habilita.
 *
 * El `ofrece` lo devuelve el backend al guardar, no lo decide esta
 * pantalla: así el día que se agregue un resultado nuevo, con lo que
 * habilita, la pantalla lo respeta sin tocarse.
 */
function LlamadaModal({
  cliente,
  resultados,
  onCerrar,
  onGuardado,
}: {
  cliente: ClientePorRecuperar | null;
  resultados: ResultadoDeLlamada[];
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const toast = useToast();
  const [resultado, setResultado] = useState("");
  const [nota, setNota] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [ofrece, setOfrece] = useState<"baja_mascota" | "cortar_avisos" | null>(null);
  const [mascotas, setMascotas] = useState<Array<{ id: string; nombre: string }>>([]);

  useEffect(() => {
    setResultado("");
    setNota("");
    setOfrece(null);
    setMascotas([]);
  }, [cliente]);

  if (!cliente) return null;

  const guardar = async () => {
    setGuardando(true);
    try {
      const r = await crmGestionApi.registrarLlamadaDeRecuperacion(
        cliente.propietarioId,
        resultado,
        nota.trim() || null
      );
      toast.exito(`Anotado: ${r.etiqueta}.`);
      onGuardado();
      if (r.ofrece === null) {
        onCerrar();
        return;
      }
      setOfrece(r.ofrece);
      if (r.ofrece === "baja_mascota") {
        // LAS MASCOTAS SE PIDEN RECIÉN ACÁ y no al abrir: casi todas las
        // llamadas terminan en «no contesta» o «agendó», y una consulta
        // por cada fila de la tabla para un camino que casi nunca se
        // toma es trabajo del servidor regalado.
        const lista = await workspaceApi
          .listarPacientesDePropietario(cliente.propietarioId)
          .catch(() => ({ pacientes: [] as Array<{ id: string; nombre: string }> }));
        setMascotas(lista.pacientes.map((p) => ({ id: p.id, nombre: p.nombre })));
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo anotar la llamada.");
    } finally {
      setGuardando(false);
    }
  };

  const darDeBaja = async (pacienteId: string, nombre: string) => {
    try {
      await pacientesApi.darDeBaja(pacienteId, {
        estado: resultado === "otra_clinica" ? "transferido" : "baja_otro",
        motivo:
          resultado === "otra_clinica"
            ? "El cliente dijo que se cambió de clínica"
            : "El cliente dijo que ya no tiene la mascota",
      });
      toast.exito(`${nombre} quedó dada de baja: no vuelve a aparecer en la lista.`);
      setMascotas((previo) => previo.filter((m) => m.id !== pacienteId));
      onGuardado();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo dar de baja la mascota.");
    }
  };

  return (
    <Modal open onClose={onCerrar} title={`Llamada a ${cliente.cliente}`}>
      {ofrece === null ? (
        <div className="space-y-3">
          <p className="text-sm text-text-muted">
            {cliente.telefono ? `Teléfono: ${cliente.telefono}.` : "Este cliente no tiene teléfono."}{" "}
            Debe {cliente.pendientes} preventivo(s) de {cliente.mascotas} mascota(s).
          </p>
          <Select
            name="resultado-llamada"
            label="¿En qué quedó?"
            value={resultado}
            onChange={(e) => setResultado(e.target.value)}
            options={[
              { value: "", label: "Elija el resultado" },
              ...resultados.map((r) => ({ value: r.clave, label: r.etiqueta })),
            ]}
          />
          <Input
            name="nota-llamada"
            label="Nota (opcional)"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="Lo que dijo, en una frase"
          />
          <p className="text-xs text-text-muted">
            Queda en la línea de tiempo del cliente, con su nombre y la fecha. «No contesta» deja la
            tarea abierta para volver a llamar; los otros la cierran.
          </p>
          <div className="flex gap-2">
            <Button onClick={() => void guardar()} disabled={guardando || !resultado}>
              {guardando ? "Guardando…" : "Anotar"}
            </Button>
            <Button variant="ghost" onClick={onCerrar} disabled={guardando}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : ofrece === "baja_mascota" ? (
        <div className="space-y-3">
          <p className="text-sm text-text-primary">
            <strong>Ya quedó anotado.</strong> Para que este cliente no vuelva a aparecer en la
            lista, hay que dar de baja la mascota — y eso lo decide usted, viendo cuál es.
          </p>
          {mascotas.length === 0 ? (
            <p className="text-sm text-text-muted">
              No pude leer sus mascotas. Se puede dar de baja desde la ficha del paciente.
            </p>
          ) : (
            <ul className="space-y-2">
              {mascotas.map((m) => (
                <li
                  key={m.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-black/5 bg-background p-3"
                >
                  <span className="text-sm font-semibold text-text-primary">{m.nombre}</span>
                  <Button variant="secondary" onClick={() => void darDeBaja(m.id, m.nombre)}>
                    Dar de baja
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-text-muted">
            Dar de baja no borra nada: su historia clínica queda, y deja de recibir avisos.
          </p>
          <Button variant="ghost" onClick={onCerrar}>
            Listo
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-text-primary">
            <strong>Ya quedó anotado.</strong> Para que el sistema deje de escribirle, hay que
            quitarle el consentimiento — se hace en su ficha, en{" "}
            <strong>Consentimientos y contacto</strong>, y queda registrado quién lo hizo.
          </p>
          <Link
            to={`/admin/propietarios?id=${cliente.propietarioId}`}
            className="inline-block text-sm font-semibold text-accent hover:underline"
          >
            Abrir la ficha de {cliente.cliente} →
          </Link>
          <p className="text-xs text-text-muted">
            No se hace desde acá a propósito: quitar un consentimiento es una decisión del cliente
            que queda asentada, y quien la asienta tiene que ver lo que firma.
          </p>
          <div>
            <Button variant="ghost" onClick={onCerrar}>
              Listo
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
