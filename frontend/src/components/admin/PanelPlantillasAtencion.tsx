import { useEffect, useState } from "react";
import {
  administracionApi,
  type MotivoConPlantilla,
  type PlantillaDeAtencion,
} from "../../lib/administracionApi";
import { useAuth } from "../../hooks/useAuth";
import {
  Badge,
  Button,
  EmptyState,
  Input,
  LoadingState,
  Modal,
  ModalConfirmar,
  Select,
  Table,
  useToast,
} from "../ui";

// ---------------------------------------------------------------------
// PLANTILLAS DEL EXAMEN POR SISTEMAS — D-041
// ---------------------------------------------------------------------
//
// Qué sistemas se examinan en cada tipo de atención. El modelo existía
// desde la migración 105 y el vínculo motivo → plantilla desde la 321,
// pero **no había ninguna pantalla**: gastro y otros cinco motivos de
// Medicavet usan la lista de consulta general y la clínica no podía
// cambiarlo.
//
// DOS COSAS QUE LA PANTALLA DICE EN VOZ ALTA, porque son las dos que
// generan preguntas:
//
//   1. Las plantillas de Vetline no se editan: se duplican. Si se
//      pudieran editar, una clínica le cambiaría la lista a todas las
//      demás.
//   2. Editar una plantilla NO cambia las atenciones ya registradas. El
//      examen queda guardado fila por fila al sembrarse; lo contrario
//      sería reescribir expedientes cerrados.
// ---------------------------------------------------------------------

/** El formulario de una plantilla: nombre y su lista de sistemas. */
interface Borrador {
  id: string | null;
  nombre: string;
  sistemas: string[];
}

export function PanelPlantillasAtencion() {
  const toast = useToast();
  const { puede } = useAuth();
  // El mismo permiso que el resto de los catálogos clínicos: el médico y
  // el administrador lo tienen desde la migración 301.
  const puedeEditar = puede("catalogos.clinicos.editar") || puede("catalogos.editar");

  const [plantillas, setPlantillas] = useState<PlantillaDeAtencion[]>([]);
  const [motivos, setMotivos] = useState<MotivoConPlantilla[]>([]);
  const [cargando, setCargando] = useState(true);
  const [recargar, setRecargar] = useState(0);
  const [trabajando, setTrabajando] = useState(false);
  const [borrador, setBorrador] = useState<Borrador | null>(null);
  const [sistemaNuevo, setSistemaNuevo] = useState("");
  const [borrando, setBorrando] = useState<PlantillaDeAtencion | null>(null);

  useEffect(() => {
    let vivo = true;
    administracionApi
      .plantillasAtencion()
      .then((r) => {
        if (!vivo) return;
        setPlantillas(r.plantillas);
        setMotivos(r.motivos);
      })
      .catch((e) => toast.error(e instanceof Error ? e.message : "No se pudo cargar."))
      .finally(() => vivo && setCargando(false));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recargar]);

  const refrescar = () => setRecargar((n) => n + 1);

  async function guardar() {
    if (!borrador) return;
    setTrabajando(true);
    try {
      if (borrador.id) {
        await administracionApi.editarPlantillaAtencion(borrador.id, {
          nombre: borrador.nombre,
          sistemas: borrador.sistemas,
        });
        toast.exito("Plantilla actualizada. Las atenciones ya registradas no cambian.");
      } else {
        await administracionApi.crearPlantillaAtencion({
          nombre: borrador.nombre,
          sistemas: borrador.sistemas,
        });
        toast.exito("Plantilla creada. Asígnela a un tipo de atención para que se use.");
      }
      setBorrador(null);
      refrescar();
    } catch (e) {
      // El backend explica qué falta y por qué: se muestra tal cual.
      toast.error(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setTrabajando(false);
    }
  }

  async function duplicar(p: PlantillaDeAtencion) {
    setTrabajando(true);
    try {
      await administracionApi.crearPlantillaAtencion({ duplicarDe: p.id });
      toast.exito(`Se creó una copia editable de «${p.nombre}». La original no se tocó.`);
      refrescar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo duplicar.");
    } finally {
      setTrabajando(false);
    }
  }

  async function borrar() {
    if (!borrando) return;
    setTrabajando(true);
    try {
      await administracionApi.borrarPlantillaAtencion(borrando.id);
      toast.exito("Plantilla borrada.");
      setBorrando(null);
      refrescar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo borrar.");
    } finally {
      setTrabajando(false);
    }
  }

  async function asignar(motivo: MotivoConPlantilla, plantillaId: string) {
    setTrabajando(true);
    try {
      await administracionApi.asignarPlantillaAMotivo(motivo.id, plantillaId);
      toast.exito(
        `«${motivo.etiqueta}» va a usar esa plantilla de ahora en más. Las atenciones ` +
          `ya registradas conservan sus sistemas.`
      );
      refrescar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo asignar.");
    } finally {
      setTrabajando(false);
    }
  }

  // --- El editor de la lista de sistemas -------------------------------
  const moverSistema = (i: number, delta: number) => {
    if (!borrador) return;
    const j = i + delta;
    if (j < 0 || j >= borrador.sistemas.length) return;
    const copia = [...borrador.sistemas];
    [copia[i], copia[j]] = [copia[j], copia[i]];
    setBorrador({ ...borrador, sistemas: copia });
  };
  const agregarSistema = () => {
    if (!borrador) return;
    const t = sistemaNuevo.trim();
    if (t === "") return;
    if (borrador.sistemas.some((s) => s.toLowerCase() === t.toLowerCase())) {
      // REPETIDO NO ENTRA, y se dice por qué: el examen de la atención
      // tiene un único por sistema, así que dos iguales harían fallar el
      // sembrado entero.
      toast.error(`«${t}» ya está en la lista.`);
      return;
    }
    setBorrador({ ...borrador, sistemas: [...borrador.sistemas, t] });
    setSistemaNuevo("");
  };

  if (cargando) return <LoadingState forma="tabla" />;

  const propias = plantillas.filter((p) => !p.deVetline);
  const deVetline = plantillas.filter((p) => p.deVetline);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-text">Plantillas de atención</h2>
          <p className="mt-1 max-w-3xl text-sm text-text-secondary">
            Qué sistemas se examinan en cada tipo de atención. Las de <strong>Vetline</strong> son
            el punto de partida y no se editan: se duplican, y la copia es suya.{" "}
            <strong>Editar una plantilla no cambia las atenciones ya registradas</strong>: cada una
            guardó sus sistemas al abrirse.
          </p>
        </div>
        {puedeEditar && (
          <Button onClick={() => setBorrador({ id: null, nombre: "", sistemas: [] })}>
            + Nueva plantilla
          </Button>
        )}
      </div>

      {/* ------------------------------------------- Las de la clínica */}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-primary">De esta clínica</h3>
        {propias.length === 0 ? (
          <EmptyState
            titulo="Todavía no hay ninguna propia"
            texto="Duplique una de Vetline y edítela, o cree una desde cero. Mientras tanto, cada tipo de atención usa la de Vetline que tenga asignada."
          />
        ) : (
          <Table<PlantillaDeAtencion>
            columns={columnas({ puedeEditar, setBorrador, duplicar, setBorrando })}
            data={propias}
            rowKey={(p) => p.id}
          />
        )}
      </section>

      {/* ------------------------------------------- Las de plataforma */}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-primary">De Vetline (solo lectura)</h3>
        <Table<PlantillaDeAtencion>
          columns={columnas({ puedeEditar, setBorrador, duplicar, setBorrando })}
          data={deVetline}
          rowKey={(p) => p.id}
        />
      </section>

      {/* --------------------------- Qué plantilla usa cada tipo */}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-primary">Qué usa cada tipo de atención</h3>
        <p className="text-sm text-text-secondary">
          Es el catálogo de <strong>motivos de consulta</strong>, que es donde vive el tipo de
          atención. Cambiar la plantilla acá vale para las atenciones nuevas.
        </p>
        {/* DÓNDE SE CREAN Y SE RENOMBRAN, DICHO SIEMPRE Y NO SOLO CUANDO
            LA LISTA ESTÁ VACÍA. Medicavet tiene 12 motivos, así que el
            aviso del estado vacío no aparecía nunca y la pregunta «¿dónde
            agrego un motivo?» se quedaba sin respuesta en la pantalla. */}
        <p className="text-sm text-text-muted">
          Para <strong>crear, renombrar o desactivar</strong> un motivo, la pestaña{" "}
          <strong>Catálogos</strong> de esta misma pantalla, tarjeta «Motivo de consulta». Acá se
          elige qué plantilla usa cada uno.
        </p>
        {motivos.length === 0 ? (
          <EmptyState
            titulo="Esta clínica no tiene motivos de consulta propios"
            texto="Se agregan en Catálogos › Motivo de consulta, o desde la atención misma."
          />
        ) : (
          <Table<MotivoConPlantilla>
            columns={[
              {
                key: "etiqueta",
                header: "Tipo de atención",
                render: (m) => (
                  <div>
                    <div className="text-text">{m.etiqueta}</div>
                    <div className="text-xs text-text-muted">{m.codigo}</div>
                  </div>
                ),
              },
              {
                key: "plantilla",
                header: "Plantilla",
                render: (m) =>
                  puedeEditar ? (
                    <Select
                      value={m.plantillaId ?? ""}
                      onChange={(e) => void asignar(m, e.target.value)}
                      disabled={trabajando}
                      options={[
                        ...(m.plantillaId ? [] : [{ value: "", label: "Sin plantilla" }]),
                        ...plantillas.map((p) => ({
                          value: p.id,
                          label: `${p.nombre}${p.deVetline ? " (de Vetline)" : ""} · ${
                            p.sistemas.length
                          } sistemas`,
                        })),
                      ]}
                    />
                  ) : (
                    <span className="text-sm">{m.plantilla ?? "Sin plantilla"}</span>
                  ),
              },
            ]}
            data={motivos}
            rowKey={(m) => m.id}
          />
        )}
      </section>

      {/* ------------------------------------------------- El editor */}
      <Modal
        open={borrador !== null}
        onClose={() => setBorrador(null)}
        title={borrador?.id ? "Editar la plantilla" : "Nueva plantilla"}
        description="El nombre y la lista de sistemas, en el orden en que se van a examinar."
        ancho="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setBorrador(null)} disabled={trabajando}>
              Cancelar
            </Button>
            <Button
              onClick={guardar}
              disabled={
                trabajando ||
                !borrador ||
                borrador.nombre.trim() === "" ||
                borrador.sistemas.length === 0
              }
            >
              {trabajando ? "Guardando…" : "Guardar"}
            </Button>
          </div>
        }
      >
        {borrador && (
          <div className="space-y-4">
            <Input
              label="Nombre"
              value={borrador.nombre}
              onChange={(e) => setBorrador({ ...borrador, nombre: e.target.value })}
              placeholder="Gastroenterología"
            />

            <div>
              <h4 className="text-sm font-semibold text-text">
                Sistemas ({borrador.sistemas.length})
              </h4>
              <p className="mt-1 text-xs text-text-muted">
                En la atención, cada uno aparece con <strong>No evaluado / Normal / Anormal</strong>{" "}
                y su descripción cuando está anormal.
              </p>
              <ul className="mt-2 divide-y divide-black/5 rounded-xl border border-black/10">
                {borrador.sistemas.map((s, i) => (
                  <li key={`${s}-${i}`} className="flex items-center gap-2 px-3 py-2">
                    <span className="w-6 text-xs text-text-muted">{i + 1}</span>
                    <Input
                      value={s}
                      onChange={(e) => {
                        const copia = [...borrador.sistemas];
                        copia[i] = e.target.value;
                        setBorrador({ ...borrador, sistemas: copia });
                      }}
                      className="flex-1"
                    />
                    {/* CON FLECHAS Y NO ARRASTRANDO: el orden se cambia
                        también con el teclado, y arrastrar en una lista
                        de trece con el dedo en una tableta es más difícil
                        que tocar una flecha. */}
                    <button
                      type="button"
                      className="rounded px-2 text-sm text-accent disabled:opacity-30"
                      onClick={() => moverSistema(i, -1)}
                      disabled={i === 0}
                      aria-label={`Subir ${s}`}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="rounded px-2 text-sm text-accent disabled:opacity-30"
                      onClick={() => moverSistema(i, 1)}
                      disabled={i === borrador.sistemas.length - 1}
                      aria-label={`Bajar ${s}`}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="rounded px-2 text-sm text-danger"
                      onClick={() =>
                        setBorrador({
                          ...borrador,
                          sistemas: borrador.sistemas.filter((_, j) => j !== i),
                        })
                      }
                      aria-label={`Quitar ${s}`}
                    >
                      Quitar
                    </button>
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex gap-2">
                <Input
                  value={sistemaNuevo}
                  onChange={(e) => setSistemaNuevo(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      agregarSistema();
                    }
                  }}
                  placeholder="Agregar un sistema (Enter)"
                  className="flex-1"
                />
                <Button variant="secondary" onClick={agregarSistema} disabled={sistemaNuevo.trim() === ""}>
                  Agregar
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ModalConfirmar
        open={borrando !== null}
        onClose={() => setBorrando(null)}
        alConfirmar={borrar}
        titulo="¿Borrar la plantilla?"
        detalle={
          borrando
            ? `«${borrando.nombre}» deja de estar disponible. Si algún tipo de atención la usa, ` +
              `el sistema no la borra y dice cuáles son.`
            : ""
        }
        etiquetaConfirmar="Borrar"
        peligro
      />
    </div>
  );
}

/** Las columnas de las dos tablas de plantillas: son las mismas. */
function columnas(acciones: {
  puedeEditar: boolean;
  setBorrador: (b: Borrador) => void;
  duplicar: (p: PlantillaDeAtencion) => void;
  setBorrando: (p: PlantillaDeAtencion) => void;
}) {
  return [
    {
      key: "nombre",
      header: "Plantilla",
      render: (p: PlantillaDeAtencion) => (
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-text">{p.nombre}</span>
            {p.deVetline && <Badge variant="neutral">de Vetline</Badge>}
            {!p.activo && <Badge variant="neutral">inactiva</Badge>}
            {/* «DUPLICAR» VA ACÁ, PEGADO AL NOMBRE, Y NO SOLO EN LA
                COLUMNA DE ACCIONES.
                Miguel no lo veía en Medicavet a 1280 px: «La usan» crecía
                con los seis motivos que usan «Consulta general» y empujaba
                la columna de acciones fuera de la pantalla. Acotar esa
                columna lo arregla, pero deja la acción principal dependiendo
                de cuánto mida el texto de al lado. Pegada al nombre no
                depende de nada. */}
            {acciones.puedeEditar && (
              <button
                type="button"
                className="text-xs font-semibold text-accent underline"
                onClick={() => acciones.duplicar(p)}
              >
                Duplicar
              </button>
            )}
          </div>
          {p.copiadaDe && (
            <div className="text-xs text-text-muted">copiada de {p.copiadaDe}</div>
          )}
        </div>
      ),
    },
    {
      key: "sistemas",
      header: "Sistemas",
      render: (p: PlantillaDeAtencion) => (
        <div>
          <div className="text-text">{p.sistemas.length}</div>
          <div className="max-w-md truncate text-xs text-text-muted" title={p.sistemas.join(" · ")}>
            {p.sistemas.join(" · ")}
          </div>
        </div>
      ),
    },
    {
      // ACOTADA Y RECORTADA. Sin tope, una plantilla usada por ocho
      // motivos estiraba la fila hasta empujar la columna de acciones
      // fuera de la pantalla: «Duplicar» existía y no se veía sin
      // desplazarse a la derecha, así que para la clínica no existía.
      // Reportado el 1 de enero de 2027 sobre las plantillas de Vetline.
      key: "motivos",
      header: "La usan",
      render: (p: PlantillaDeAtencion) =>
        p.motivos.length === 0 ? (
          <span className="text-xs text-text-muted">ningún tipo de atención</span>
        ) : (
          <span
            className="block max-w-[16rem] truncate text-sm"
            title={p.motivos.map((m) => m.etiqueta).join(", ")}
          >
            {p.motivos.map((m) => m.etiqueta).join(", ")}
          </span>
        ),
    },
    {
      key: "acciones",
      header: "",
      render: (p: PlantillaDeAtencion) => (
        <span className="flex items-center justify-end gap-3 whitespace-nowrap">
          {acciones.puedeEditar && !p.deVetline && (
            <button
              type="button"
              className="text-sm text-accent hover:underline"
              onClick={() =>
                acciones.setBorrador({ id: p.id, nombre: p.nombre, sistemas: [...p.sistemas] })
              }
            >
              Editar
            </button>
          )}
          {/* BORRAR SOLO SI NADIE LA USA: con un motivo colgando, borrarla
              lo dejaría sin examen por sistemas, y eso se descubre en
              consulta. El botón no se ofrece, en vez de ofrecerse y
              fallar. */}
          {acciones.puedeEditar && !p.deVetline && p.motivos.length === 0 && (
            <button
              type="button"
              className="text-sm text-danger hover:underline"
              onClick={() => acciones.setBorrando(p)}
            >
              Borrar
            </button>
          )}
        </span>
      ),
    },
  ];
}
