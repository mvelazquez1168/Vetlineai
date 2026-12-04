import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Button,
  Card,
  CardDescription,
  CardTitle,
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
import { FilaSegmento, Segmento, crmGestionApi } from "../../lib/crmGestionApi";
import { clinicaApi } from "../../lib/clinicaApi";

/** Los colones, con el mismo formato que el resto del CRM. */
const colones = (n: number) =>
  new Intl.NumberFormat("es-CR", {
    style: "currency",
    currency: "CRC",
    maximumFractionDigits: 0,
  }).format(n);

// ---------------------------------------------------------------------
// EL SEGMENTO ABIERTO — hallazgo 7
//
// ---------------------------------------------------------------------
// QUÉ ESTABA MAL
// ---------------------------------------------------------------------
//
// Al abrir un segmento de 248 clientes se mostraban **«los 100 de mayor
// gasto»** y no había forma de ver el resto. Un segmento que no se puede
// recorrer entero no sirve para repartir llamadas, que es para lo que se
// abre.
//
// Y desde el segmento solo se podía abrir la ficha de cada cliente, de a
// uno. La campaña con segmento ya existía, pero **escondida** en
// Campañas › Nueva campaña › elegir segmento: tres clics y saber que
// estaba ahí.
//
// ---------------------------------------------------------------------
// LAS DOS ACCIONES, Y POR QUÉ NO HAY UNA TERCERA
// ---------------------------------------------------------------------
//
//   · **Crear campaña con este segmento** — lleva a Nueva campaña con el
//     segmento ya elegido. La campaña sigue siendo la del prompt 14, con
//     su consentimiento, su enlace de baja y su aprobación: acá no se
//     manda nada.
//   · **Crear iniciativa de llamadas** — una tarea de contacto por
//     cliente, repartida entre las personas que se elijan, y una
//     iniciativa para que el avance se vea en Iniciativas.
//
// LA SELECCIÓN ACOTA, su ausencia no: sin marcar a nadie, las acciones
// toman el segmento entero. Es lo que el hallazgo pide —«seleccionar
// varios para aplicar las acciones solo a una parte»— y evita el peor
// malentendido posible: creer que se llamó a 248 cuando se marcaron 3.
// ---------------------------------------------------------------------

export function SegmentoAbierto({ segmento }: { segmento: Segmento }) {
  const toast = useToast();
  const navegar = useNavigate();
  const [datos, setDatos] = useState<{
    total: number;
    totalFiltrado: number;
    filas: FilaSegmento[];
    pagina: number;
    porPagina: number;
  } | null>(null);
  const [nPagina, setNPagina] = useState(1);
  const [busqueda, setBusqueda] = useState("");
  const [texto, setTexto] = useState("");
  const [cargando, setCargando] = useState(true);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [todoElSegmento, setTodoElSegmento] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [armandoLlamadas, setArmandoLlamadas] = useState(false);

  const cargar = () => {
    setCargando(true);
    crmGestionApi
      .evaluarSegmento(segmento.reglas, { pagina: nPagina, q: texto })
      .then(setDatos)
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(cargar, [segmento.id, nPagina, texto]);

  // AL CAMBIAR DE SEGMENTO SE OLVIDA LA SELECCIÓN. Arrastrarla sería
  // aplicar una acción a clientes que ya no están en pantalla.
  useEffect(() => {
    setMarcados(new Set());
    setTodoElSegmento(false);
    setNPagina(1);
    setTexto("");
    setBusqueda("");
  }, [segmento.id]);

  const exportar = async (formato: "excel" | "pdf") => {
    if (formato === "pdf") {
      toast.info("El segmento se exporta a Excel: es una lista para repartir, no un documento.");
      return;
    }
    setExportando(true);
    try {
      const { blob, filename } = await crmGestionApi.exportarSegmento(
        segmento.reglas,
        segmento.nombre,
        texto
      );
      guardarComoArchivo(blob, filename ?? "segmento.xlsx");
      toast.exito("Descargado con todas las filas, no solo las de esta página.");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setExportando(false);
    }
  };

  const cuantosAlcanza = todoElSegmento
    ? (datos?.total ?? 0)
    : marcados.size > 0
      ? marcados.size
      : (datos?.total ?? 0);

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>{segmento.nombre}</CardTitle>
          <CardDescription>{segmento.descripcion}</CardDescription>
        </div>
        <MenuExportar
          onExportar={exportar}
          formatos={["excel"]}
          deshabilitado={exportando || !datos || datos.total === 0}
        />
      </div>

      {cargando && !datos ? (
        <LoadingState />
      ) : !datos ? null : (
        <>
          <p className="mt-3 text-sm text-text-primary">
            <strong>{datos.total}</strong> cliente{datos.total === 1 ? "" : "s"} caen en este
            segmento ahora mismo.
            {texto !== "" && datos.totalFiltrado !== datos.total && (
              <>
                {" "}
                De esos, <strong>{datos.totalFiltrado}</strong> coinciden con la búsqueda.
              </>
            )}
          </p>

          <div className="mt-3 flex flex-wrap items-end gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setNPagina(1);
                setTexto(busqueda.trim());
              }}
              className="flex items-end gap-2"
            >
              <Input
                name="buscar-en-segmento"
                label="Buscar en el segmento"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Nombre, teléfono o correo"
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
          </div>

          {/* LAS DOS ACCIONES, arriba de la tabla y no escondidas. */}
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-black/5 bg-background p-3">
            <span className="text-sm text-text-primary">
              {marcados.size > 0 || todoElSegmento
                ? `Sobre ${cuantosAlcanza} cliente(s):`
                : `Sobre los ${datos.total} del segmento:`}
            </span>
            <Button
              variant="secondary"
              onClick={() =>
                navegar(`/crm?tab=campanas&segmento=${encodeURIComponent(segmento.id)}`)
              }
            >
              Crear campaña con este segmento
            </Button>
            <Button variant="secondary" onClick={() => setArmandoLlamadas(true)}>
              Crear iniciativa de llamadas
            </Button>
            {marcados.size > 0 && (
              <Button variant="ghost" onClick={() => setMarcados(new Set())}>
                Desmarcar los {marcados.size}
              </Button>
            )}
          </div>

          {marcados.size > 0 && !todoElSegmento && datos.total > datos.filas.length && (
            <p className="mt-2 text-xs text-text-muted">
              Marcó {marcados.size} de esta página.{" "}
              <button
                type="button"
                className="underline"
                onClick={() => setTodoElSegmento(true)}
              >
                Usar los {datos.total} del segmento
              </button>
            </p>
          )}
          {todoElSegmento && (
            <p className="mt-2 text-xs text-text-primary">
              Las acciones se van a aplicar a <strong>los {datos.total} del segmento</strong>.{" "}
              <button
                type="button"
                className="underline"
                onClick={() => setTodoElSegmento(false)}
              >
                Volver a lo marcado
              </button>
            </p>
          )}

          <div className="mt-3">
            <Table<FilaSegmento>
              columns={[
                {
                  key: "marca",
                  header: "",
                  render: (f) => (
                    <input
                      type="checkbox"
                      checked={marcados.has(f.propietarioId)}
                      onChange={() =>
                        setMarcados((previo) => {
                          const siguiente = new Set(previo);
                          if (siguiente.has(f.propietarioId)) siguiente.delete(f.propietarioId);
                          else siguiente.add(f.propietarioId);
                          return siguiente;
                        })
                      }
                      aria-label={`Marcar ${f.nombre}`}
                    />
                  ),
                },
                {
                  key: "nombre",
                  header: "Cliente",
                  render: (f) => (
                    <NombreDeCliente propietarioId={f.propietarioId} nombre={f.nombre} />
                  ),
                },
                { key: "mascotas", header: "Mascotas", render: (f) => String(f.mascotas) },
                {
                  key: "ultimaVisita",
                  header: "Última visita",
                  render: (f) => f.ultimaVisita ?? "nunca",
                },
                { key: "gastoTotal", header: "Gasto", render: (f) => colones(f.gastoTotal) },
                {
                  key: "contacto",
                  header: "Contacto",
                  render: (f) => f.telefono ?? f.email ?? "sin datos",
                },
              ]}
              data={datos.filas}
              rowKey={(f) => f.propietarioId}
              emptyMessage="Ningún cliente cae en este segmento hoy."
            />
          </div>
          <div className="mt-3">
            <Pagination
              pagina={datos.pagina}
              total={texto === "" ? datos.total : datos.totalFiltrado}
              porPagina={datos.porPagina}
              onPagina={setNPagina}
              sustantivo={{ singular: "cliente", plural: "clientes" }}
            />
          </div>
        </>
      )}

      <IniciativaDeLlamadasModal
        abierto={armandoLlamadas}
        segmento={segmento}
        clientes={todoElSegmento ? [] : [...marcados]}
        cuantos={cuantosAlcanza}
        onCerrar={() => setArmandoLlamadas(false)}
        onCreada={() => setMarcados(new Set())}
      />
    </Card>
  );
}

/**
 * «Crear iniciativa de llamadas».
 *
 * El reparto es por turnos entre las personas elegidas, y lo hace el
 * backend: así «quién llama a quién» se decide una sola vez y queda en
 * las tareas, no en la cabeza de quien apretó el botón.
 */
function IniciativaDeLlamadasModal({
  abierto,
  segmento,
  clientes,
  cuantos,
  onCerrar,
  onCreada,
}: {
  abierto: boolean;
  segmento: Segmento;
  /** Vacío significa «el segmento entero»: lo resuelve el backend. */
  clientes: string[];
  cuantos: number;
  onCerrar: () => void;
  onCreada: () => void;
}) {
  const toast = useToast();
  const [personas, setPersonas] = useState<Array<{ id: string; nombre: string }>>([]);
  const [elegidas, setElegidas] = useState<Set<string>>(new Set());
  const [vence, setVence] = useState("");
  const [guion, setGuion] = useState("");
  const [creando, setCreando] = useState(false);

  useEffect(() => {
    if (!abierto) return;
    // LAS PERSONAS DE LA CLÍNICA, del 04. No hay una lista propia de
    // «quién puede llamar»: el reparto es entre el equipo que ya existe.
    clinicaApi
      .personas()
      .then((r) => setPersonas(r.personas.map((x) => ({ id: x.id, nombre: x.nombre }))))
      .catch(() => setPersonas([]));
  }, [abierto]);

  if (!abierto) return null;

  const crear = async () => {
    setCreando(true);
    try {
      const r = await crmGestionApi.iniciativaDeLlamadas({
        reglas: segmento.reglas,
        nombre: segmento.nombre,
        clientes,
        responsables: [...elegidas],
        vence: vence || null,
        guion: guion.trim() || null,
      });
      toast.exito(
        `${r.tareas} llamada(s) repartida(s). El avance se mide hasta el ${r.venceEn} en Iniciativas.`
      );
      onCreada();
      onCerrar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo crear la iniciativa.");
    } finally {
      setCreando(false);
    }
  };

  return (
    <Modal open onClose={onCerrar} title="Iniciativa de llamadas">
      <div className="space-y-3">
        <p className="text-sm text-text-primary">
          Se crea <strong>una tarea de llamada por cliente</strong> —{cuantos} en total— y una
          iniciativa que mide, a 30 días, cuántos de ellos volvieron.
        </p>
        <p className="text-xs text-text-muted">
          {clientes.length > 0
            ? `Solo sobre los ${clientes.length} que marcó.`
            : "Sobre el segmento entero, porque no marcó a nadie en particular."}
        </p>

        <div>
          <p className="text-sm font-semibold text-text-primary">¿Entre quiénes se reparten?</p>
          <p className="text-xs text-text-muted">
            Por turnos, en orden. Sin elegir a nadie, las tareas quedan sin responsable y cualquiera
            las toma.
          </p>
          <div className="mt-2 flex flex-wrap gap-3">
            {personas.map((p) => (
              <label key={p.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={elegidas.has(p.id)}
                  onChange={() =>
                    setElegidas((previo) => {
                      const siguiente = new Set(previo);
                      if (siguiente.has(p.id)) siguiente.delete(p.id);
                      else siguiente.add(p.id);
                      return siguiente;
                    })
                  }
                />
                {p.nombre}
              </label>
            ))}
          </div>
        </div>

        <Input
          name="vence-iniciativa"
          label="Para cuándo (opcional)"
          type="date"
          value={vence}
          onChange={(e) => setVence(e.target.value)}
        />
        <Input
          name="guion-iniciativa"
          label="Qué decir (opcional)"
          value={guion}
          onChange={(e) => setGuion(e.target.value)}
          placeholder="Ofrecer el chequeo geriátrico con el 15 %"
        />

        <div className="flex gap-2">
          <Button onClick={() => void crear()} disabled={creando}>
            {creando ? "Creando…" : `Crear ${cuantos} llamada(s)`}
          </Button>
          <Button variant="ghost" onClick={onCerrar} disabled={creando}>
            Cancelar
          </Button>
        </div>
      </div>
    </Modal>
  );
}
