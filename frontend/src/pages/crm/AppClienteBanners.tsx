import { useCallback, useEffect, useState } from "react";
import { Badge, Button, ChartBarras, Input, Modal, Select, useToast } from "../../components/ui";
import { NombreDeCliente } from "../../components/crm/NombreDeCliente";
import { CONTRASTE_MINIMO, contrasteDelTitulo } from "../../lib/contrasteDeImagen";
import { VistaPreviaDeBanner } from "../../components/crm/VistaPreviaDeBanner";
import { guardarComoArchivo } from "../../lib/descargas";
import {
  BannerDeLaClinica,
  MetricasDeBanner,
  PanelDeBanners,
  QuienToco,
  appClienteBannersApi,
} from "../../lib/appClienteApi";

// ---------------------------------------------------------------------
// BANNERS — prompt 17, del lado de la clínica.
//
// Tres cosas en una pantalla: la lista con su estado y sus números, el
// editor, y el detalle con «quiénes».
//
// ---------------------------------------------------------------------
// LA VISTA PREVIA NO ES UN DIBUJO
// ---------------------------------------------------------------------
//
// «Ver como cliente» no pinta una maqueta: pide al servidor los banners
// **de un cliente real de la clínica**, con su segmento aplicado. Una
// maqueta mostraría los cinco banners siempre y la clínica no se
// enteraría de que el suyo, segmentado a gatos, no se lo ve nadie.
// ---------------------------------------------------------------------

const TONO_ESTADO: Record<string, "success" | "warning" | "neutral" | "info"> = {
  activo: "success",
  programado: "info",
  borrador: "neutral",
  pausado: "warning",
  finalizado: "neutral",
};

const ETIQUETA_ESTADO: Record<string, string> = {
  activo: "Activo",
  programado: "Programado",
  borrador: "Borrador",
  pausado: "Pausado",
  finalizado: "Finalizado",
};

function porcentaje(x: number | null): string {
  return x === null ? "—" : `${Math.round(x * 100)} %`;
}

function colones(n: number): string {
  return `₡${new Intl.NumberFormat("es-CR", { maximumFractionDigits: 0 }).format(n)}`;
}

/** Fecha y hora para un `datetime-local`, en el reloj del navegador. */
function paraCampo(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(
    d.getMinutes()
  )}`;
}

const VACIO: Partial<BannerDeLaClinica> = {
  titulo: "",
  boton: "Ver más",
  destinoTipo: "contenido",
  enInicio: true,
  enPromociones: true,
  publico: "todos",
  compartible: false,
  conversionDias: 7,
  orden: 100,
};

export function AppClienteBanners() {
  const toast = useToast();
  const [panel, setPanel] = useState<PanelDeBanners | null>(null);
  const [editando, setEditando] = useState<Partial<BannerDeLaClinica> | null>(null);
  /** Contraste medido de la última imagen subida. `null` = no medido. */
  const [contraste, setContraste] = useState<number | null>(null);
  /**
   * La imagen que la vista previa del editor tiene que mostrar.
   *
   * NO SALE DE `editando.imagenClave`: una imagen recién subida
   * todavía no tiene URL pública armada en esta pantalla, y esperar a
   * guardar para verla sería no tener vista previa justo cuando hace
   * falta. Al subir se usa el archivo local (`createObjectURL`); al
   * abrir una promoción existente, su `imagenUrl`.
   */
  const [imagenDelEditor, setImagenDelEditor] = useState<string | null>(null);
  /** El que se está arrastrando, por su posición en la lista. */
  const [arrastrando, setArrastrando] = useState<number | null>(null);
  const [detalle, setDetalle] = useState<{
    banner: BannerDeLaClinica;
    metricas: MetricasDeBanner;
    quienes: QuienToco[];
  } | null>(null);
  const [filtro, setFiltro] = useState<"todos" | "sin_convertir" | "convirtieron">("todos");
  const [previa, setPrevia] = useState<{
    cliente: { id: string; nombre: string };
    banners: BannerDeLaClinica[];
  } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    try {
      setPanel(await appClienteBannersApi.panel());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudieron cargar los banners.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function guardar() {
    if (!editando) return;
    setOcupado(true);
    try {
      if (editando.id) await appClienteBannersApi.actualizar(editando.id, editando);
      else await appClienteBannersApi.crear(editando);
      toast.exito("Guardado.");
      setEditando(null);
      await cargar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setOcupado(false);
    }
  }

  async function subir(archivo: File, tipo: "imagen" | "pdf") {
    setOcupado(true);
    try {
      const r = await appClienteBannersApi.subirArchivo(archivo, tipo);
      setEditando((e) =>
        e
          ? tipo === "pdf"
            ? { ...e, pdfClave: r.clave, pdfNombre: r.nombre }
            : { ...e, imagenClave: r.clave }
          : e
      );
      if (tipo === "imagen") {
        // ¿SE LEE EL TÍTULO ENCIMA? Se mide la imagen que se acaba de
        // subir, no se adivina. Si no se pudo medir no se dice nada:
        // un aviso inventado es peor que ninguno.
        const c = await contrasteDelTitulo(archivo);
        setContraste(c);
        setImagenDelEditor(URL.createObjectURL(archivo));
      }
      toast.exito(tipo === "pdf" ? "PDF subido." : "Imagen subida.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo subir.");
    } finally {
      setOcupado(false);
    }
  }

  /**
   * Soltar: la lista se reacomoda en pantalla y recién después se
   * guarda. Al revés —esperar al servidor para mover la fila— arrastrar
   * se siente roto en una conexión lenta. Si el guardado falla, se
   * recarga del servidor y la fila vuelve a su lugar.
   */
  async function soltar(hasta: number) {
    const desde = arrastrando;
    setArrastrando(null);
    if (desde === null || desde === hasta || !panel) return;
    const lista = [...panel.banners];
    const [movido] = lista.splice(desde, 1);
    lista.splice(hasta, 0, movido);
    setPanel({ ...panel, banners: lista });
    try {
      await appClienteBannersApi.reordenar(lista.map((x) => x.id));
      await cargar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar el orden.");
      await cargar();
    }
  }

  async function abrirDetalle(b: BannerDeLaClinica, f = filtro) {
    try {
      setDetalle(await appClienteBannersApi.metricas(b.id, f));
      setFiltro(f);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudieron cargar las métricas.");
    }
  }

  async function verComoCliente() {
    setOcupado(true);
    try {
      const { cliente } = await appClienteBannersApi.clienteDePrueba();
      const { banners } = await appClienteBannersApi.vistaPrevia(cliente.id, "promociones");
      setPrevia({ cliente, banners });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo armar la vista previa.");
    } finally {
      setOcupado(false);
    }
  }

  if (!panel) return null;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-black/5 bg-surface p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-primary">Promociones en la app</h2>
            <p className="mt-1 text-sm text-text-muted">
              Lo que sus clientes ven en el carrusel de Inicio y en la pantalla de
              Promociones. Arrastre una para cambiarle el lugar en el carrusel.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={ocupado} onClick={() => void verComoCliente()}>
              Ver como cliente
            </Button>
            <Button
              onClick={() => {
                setContraste(null);
                setEditando({ ...VACIO });
              }}
            >
              Nueva promoción
            </Button>
          </div>
        </div>

        {panel.excedeElCarrusel > 0 && (
          // EL TOPE DEL CARRUSEL, DICHO. El backend muestra los
          // primeros 5 por orden; sin este aviso, la clínica creería
          // que publicó siete y no entendería por qué dos no se ven.
          <div className="mt-3 rounded-xl bg-warning/10 p-3 text-sm">
            En el carrusel de Inicio caben {panel.topeDelCarrusel} a la vez. Hay{" "}
            {panel.excedeElCarrusel} de más: se muestran los primeros {panel.topeDelCarrusel} por
            orden y el resto no se ve. Cámbieles el orden o quítelos de Inicio.
          </div>
        )}

        {panel.banners.length === 0 ? (
          <p className="mt-4 text-sm text-text-muted">
            Todavía no hay ninguna promoción publicada.
          </p>
        ) : (
          <div className="mt-4 space-y-2">
            {panel.banners.map((b, i) => (
              <div
                key={b.id}
                draggable
                onDragStart={() => setArrastrando(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => void soltar(i)}
                onDragEnd={() => setArrastrando(null)}
                className={`flex cursor-grab flex-wrap items-center gap-4 rounded-xl border px-4 py-3 ${
                  arrastrando === i ? "border-primary bg-primary/5" : "border-black/5"
                }`}
              >
                {/* LA PROMOCIÓN, COMO LA VE EL CLIENTE. Es el
                    componente de la app encogido, no un dibujo
                    parecido: ver `VistaPreviaDeBanner`. Tocarla la
                    abre a tamaño real. */}
                <VistaPreviaDeBanner b={b} />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">{b.titulo}</span>
                    <Badge variant={TONO_ESTADO[b.estado] ?? "neutral"}>
                      {ETIQUETA_ESTADO[b.estado] ?? b.estado}
                    </Badge>
                    {b.compartible && <Badge variant="info">Compartible</Badge>}
                  </div>
                  <span className="text-xs text-text-muted">
                    {new Date(b.desde).toLocaleDateString("es-CR")} —{" "}
                    {new Date(b.hasta).toLocaleDateString("es-CR")} ·{" "}
                    {[b.enInicio ? "Inicio" : null, b.enPromociones ? "Promociones" : null]
                      .filter(Boolean)
                      .join(" y ")}
                    {b.segmentoNombre ? ` · ${b.segmentoNombre}` : ""}
                  </span>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button variant="ghost" onClick={() => void abrirDetalle(b)}>
                    Ver números
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setContraste(null);
                      setImagenDelEditor(b.imagenUrl);
                      setEditando({
                        ...b,
                        desde: paraCampo(b.desde),
                        hasta: paraCampo(b.hasta),
                      });
                    }}
                  >
                    Editar
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* --- EL EDITOR --- */}
      <Modal
        open={editando !== null}
        onClose={() => {
          setEditando(null);
          setImagenDelEditor(null);
        }}
        title={editando?.id ? "Editar la promoción" : "Nueva promoción"}
      >
        {editando && (
          <div className="space-y-4">
            {/* LA VISTA PREVIA, ARRIBA Y VIVA. Se redibuja con cada
                tecla porque lee el mismo estado que los campos: no
                hay nada que sincronizar. */}
            <div className="flex flex-col items-center gap-1">
              <VistaPreviaDeBanner
                b={{
                  titulo: editando.titulo || "Su promoción",
                  etiqueta: editando.etiqueta ?? null,
                  textoCorto: editando.textoCorto ?? null,
                  boton: editando.boton || "Ver más",
                  // `imagenDelEditor` MANDA, no `editando.imagenClave`:
                  // la lista no devuelve la clave (ver el comentario de
                  // `guardar` en `appCliente/banners.ts`), así que
                  // mirarla dejaba la vista previa sin la foto de una
                  // promoción que sí la tiene.
                  imagenUrl: imagenDelEditor,
                }}
                contraste={contraste}
                contrasteMinimo={CONTRASTE_MINIMO}
              />
              <span className="text-xs text-text-muted">
                Así la ve el cliente. Tóquela para verla en grande.
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Título (hasta 40)"
                value={editando.titulo ?? ""}
                maxLength={40}
                onChange={(e) => setEditando({ ...editando, titulo: e.target.value })}
              />
              <Input
                label="Etiqueta (opcional)"
                value={editando.etiqueta ?? ""}
                maxLength={30}
                placeholder="Solo en diciembre"
                onChange={(e) => setEditando({ ...editando, etiqueta: e.target.value })}
              />
            </div>
            <Input
              label="Texto corto (hasta 80)"
              value={editando.textoCorto ?? ""}
              maxLength={80}
              onChange={(e) => setEditando({ ...editando, textoCorto: e.target.value })}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Texto del botón"
                value={editando.boton ?? "Ver más"}
                maxLength={30}
                onChange={(e) => setEditando({ ...editando, boton: e.target.value })}
              />
              <div>
                <label className="text-xs font-semibold text-text-primary">
                  Imagen (3:1, hasta 1 MB)
                </label>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={ocupado}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void subir(f, "imagen");
                  }}
                  className="mt-1 w-full text-sm"
                />
                {editando.imagenClave && (
                  <span className="text-xs text-success">Imagen cargada.</span>
                )}
                {/* EL AVISO DE CONTRASTE (§2 del prompt). La etiqueta y el
                    título van en blanco sobre el diseño; si la foto es
                    clara ahí abajo, no se leen. Dice el número medido
                    porque «puede que no se lea» no ayuda a decidir, y no
                    bloquea: el diseño es de la clínica. */}
                {/* EN QUÉ RETOS CUENTA (17b §5b): quien publica tiene
                    que saber qué promete. «+1 en el reto de diciembre»
                    lo ve el cliente, y sale de acá. */}
                {(editando.retos ?? []).length > 0 && (
                  <span className="mt-1 block rounded-lg bg-primary/10 p-2 text-xs">
                    Esta promoción suma en: {(editando.retos ?? []).join(", ")}. El cliente
                    va a ver «+1» al verla.
                  </span>
                )}
                {editando.imagenClave && contraste !== null && contraste < CONTRASTE_MINIMO && (
                  <span className="mt-1 block rounded-lg bg-warning/10 p-2 text-xs">
                    El título va en blanco sobre la imagen y acá casi no se
                    lee (contraste {contraste.toFixed(1)}:1; hace falta{" "}
                    {CONTRASTE_MINIMO}:1). Use una imagen más oscura en la
                    parte de abajo a la izquierda, o ninguna: sin imagen el
                    título va sobre el color de su marca.
                  </span>
                )}
                {/* SIN IMAGEN NO ES UN ERROR: la plantilla de color de
                    la marca es la otra opción que el prompt da. */}
                {!editando.imagenClave && (
                  <span className="text-xs text-text-muted">
                    Sin imagen se usa el color de su marca.
                  </span>
                )}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Se muestra desde"
                type="datetime-local"
                value={(editando.desde as string) ?? ""}
                onChange={(e) => setEditando({ ...editando, desde: e.target.value })}
              />
              <Input
                label="Hasta"
                type="datetime-local"
                value={(editando.hasta as string) ?? ""}
                onChange={(e) => setEditando({ ...editando, hasta: e.target.value })}
              />
            </div>

            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={editando.enInicio !== false}
                  onChange={(e) => setEditando({ ...editando, enInicio: e.target.checked })}
                />
                En el carrusel de Inicio
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={editando.enPromociones !== false}
                  onChange={(e) => setEditando({ ...editando, enPromociones: e.target.checked })}
                />
                En Promociones
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={editando.compartible === true}
                  onChange={(e) => setEditando({ ...editando, compartible: e.target.checked })}
                />
                Compartible
              </label>
            </div>

            <Select
              label="A dónde lleva"
              value={editando.destinoTipo ?? "contenido"}
              options={[
                { value: "contenido", label: "Una página con texto" },
                { value: "pdf", label: "Un documento PDF" },
                { value: "url", label: "Una página de afuera (https)" },
                { value: "accion", label: "Una acción de la app" },
              ]}
              onChange={(e) =>
                setEditando({ ...editando, destinoTipo: e.target.value as never })
              }
            />

            {editando.destinoTipo === "contenido" && (
              <>
                <Input
                  label="Título de la página"
                  value={editando.contenidoTitulo ?? ""}
                  onChange={(e) => setEditando({ ...editando, contenidoTitulo: e.target.value })}
                />
                <div>
                  <label className="text-xs font-semibold text-text-primary">Contenido</label>
                  <textarea
                    rows={6}
                    value={editando.contenidoCuerpo ?? ""}
                    onChange={(e) =>
                      setEditando({ ...editando, contenidoCuerpo: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-black/10 bg-background p-2 text-sm"
                  />
                  <span className="text-xs text-text-muted">
                    Use <code>## </code> para un título, <code>**negrita**</code>,{" "}
                    <code>- </code> para una lista y <code>[texto](https://…)</code> para un
                    enlace.
                  </span>
                </div>
              </>
            )}

            {editando.destinoTipo === "pdf" && (
              <div>
                <label className="text-xs font-semibold text-text-primary">
                  Documento (hasta 10 MB)
                </label>
                <input
                  type="file"
                  accept="application/pdf"
                  disabled={ocupado}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void subir(f, "pdf");
                  }}
                  className="mt-1 w-full text-sm"
                />
                {editando.pdfNombre && (
                  <span className="text-xs text-success">{editando.pdfNombre}</span>
                )}
              </div>
            )}

            {editando.destinoTipo === "url" && (
              <Input
                label="Dirección (tiene que empezar con https://)"
                value={editando.urlExterna ?? ""}
                placeholder="https://…"
                onChange={(e) => setEditando({ ...editando, urlExterna: e.target.value })}
              />
            )}

            {(editando.destinoTipo === "accion" ||
              editando.destinoTipo === "contenido" ||
              editando.destinoTipo === "pdf") && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Select
                  label={
                    editando.destinoTipo === "accion"
                      ? "Qué hace el botón"
                      : "Botón final de la página (opcional)"
                  }
                  value={editando.accion ?? ""}
                  options={[
                    { value: "", label: "Ninguna" },
                    { value: "reservar", label: "Reservar un servicio" },
                    { value: "invitar", label: "Invite a un amigo" },
                    { value: "comparte_y_gana", label: "Comparte y gana" },
                  ]}
                  onChange={(e) =>
                    setEditando({ ...editando, accion: e.target.value || null })
                  }
                />
                {editando.accion === "reservar" && (
                  <Select
                    label="Qué servicio"
                    value={editando.accionRef ?? ""}
                    options={[
                      { value: "", label: "Elija uno…" },
                      ...panel.servicios.map((s) => ({ value: s.id, label: s.nombre })),
                    ]}
                    onChange={(e) => setEditando({ ...editando, accionRef: e.target.value })}
                  />
                )}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                label="A quién se le muestra"
                value={editando.publico ?? "todos"}
                options={[
                  { value: "todos", label: "A todos" },
                  { value: "especie", label: "Según la especie de su mascota" },
                  { value: "edad", label: "Según la edad de su mascota" },
                  { value: "nuevos", label: "A los clientes nuevos" },
                  { value: "segmento", label: "A un segmento del CRM" },
                ]}
                onChange={(e) => setEditando({ ...editando, publico: e.target.value as never })}
              />
              {editando.publico === "especie" && (
                <Input
                  label="Especie"
                  value={editando.especie ?? ""}
                  placeholder="Canino"
                  onChange={(e) => setEditando({ ...editando, especie: e.target.value })}
                />
              )}
              {editando.publico === "nuevos" && (
                <Input
                  label="Su primera visita fue hace menos de (días)"
                  type="number"
                  value={editando.nuevosDias ?? 90}
                  onChange={(e) =>
                    setEditando({ ...editando, nuevosDias: Number(e.target.value) })
                  }
                />
              )}
              {editando.publico === "segmento" && (
                <Select
                  label="Segmento"
                  value={editando.segmentoId ?? ""}
                  options={[
                    { value: "", label: "Elija uno…" },
                    ...panel.segmentos.map((s) => ({ value: s.id, label: s.nombre })),
                  ]}
                  onChange={(e) => setEditando({ ...editando, segmentoId: e.target.value })}
                />
              )}
            </div>
            {editando.publico === "edad" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="Desde (años)"
                  type="number"
                  value={editando.edadMinAnios ?? ""}
                  onChange={(e) =>
                    setEditando({
                      ...editando,
                      edadMinAnios: e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                />
                <Input
                  label="Hasta (años)"
                  type="number"
                  value={editando.edadMaxAnios ?? ""}
                  onChange={(e) =>
                    setEditando({
                      ...editando,
                      edadMaxAnios: e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                />
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                label="Qué venta cuenta como conversión"
                value={editando.conversionServicioId ?? ""}
                options={[
                  { value: "", label: "No medir conversión" },
                  ...panel.servicios.map((s) => ({ value: s.id, label: s.nombre })),
                ]}
                onChange={(e) =>
                  setEditando({ ...editando, conversionServicioId: e.target.value || null })
                }
              />
              <Input
                label="Dentro de cuántos días"
                type="number"
                value={editando.conversionDias ?? 7}
                onChange={(e) =>
                  setEditando({ ...editando, conversionDias: Number(e.target.value) })
                }
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Orden en el carrusel"
                type="number"
                value={editando.orden ?? 100}
                onChange={(e) => setEditando({ ...editando, orden: Number(e.target.value) })}
              />
              <label className="flex items-end gap-2 pb-2 text-sm">
                <input
                  type="checkbox"
                  checked={editando.publicado === true}
                  onChange={(e) => setEditando({ ...editando, publicado: e.target.checked })}
                />
                Publicada (si no, queda en borrador)
              </label>
            </div>

            <div className="flex flex-wrap justify-between gap-3">
              {editando.id && (
                <Button
                  variant="ghost"
                  disabled={ocupado}
                  onClick={async () => {
                    await appClienteBannersApi.archivar(editando.id!);
                    toast.exito("Archivada. Sus números se conservan.");
                    setEditando(null);
                    await cargar();
                  }}
                >
                  Archivar
                </Button>
              )}
              <div className="ml-auto flex gap-3">
                <Button variant="ghost" onClick={() => setEditando(null)} disabled={ocupado}>
                  Cancelar
                </Button>
                <Button onClick={() => void guardar()} disabled={ocupado}>
                  Guardar
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* --- EL DETALLE CON SUS NÚMEROS --- */}
      <Modal
        open={detalle !== null}
        onClose={() => setDetalle(null)}
        title={detalle ? detalle.banner.titulo : ""}
      >
        {detalle && (
          <div className="space-y-4">
            {/* DE QUÉ PROMOCIÓN SON ESTOS NÚMEROS. El título solo en
                la cabecera del modal no alcanza cuando hay cuatro
                promociones parecidas. */}
            <div className="flex justify-center">
              <VistaPreviaDeBanner b={detalle.banner} />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Numero titulo="Lo vieron" valor={String(detalle.metricas.clientesQueVieron)} />
              <Numero titulo="Lo tocaron" valor={String(detalle.metricas.clientesQueTocaron)} />
              <Numero titulo="Tasa de clic" valor={porcentaje(detalle.metricas.tasaDeClic)} />
              <Numero
                titulo="Compraron"
                valor={
                  detalle.metricas.mideConversion
                    ? `${detalle.metricas.convirtieron} · ${colones(detalle.metricas.montoVendido)}`
                    : "—"
                }
              />
            </div>
            {!detalle.metricas.mideConversion && (
              // NO UN CERO: un cero dice «no vendió» y la verdad es
              // «no dijimos qué contar».
              <p className="text-xs text-text-muted">
                Esta promoción no dice qué venta cuenta como conversión, así que no se puede
                medir. Elíjalo al editarla.
              </p>
            )}
            {detalle.banner.compartible && (
              <p className="text-sm">
                Compartida {detalle.metricas.compartidos} vez(ces) · {" "}
                {detalle.metricas.visitasAlEnlace} visita(s) a los enlaces.
              </p>
            )}

            {/* DÍA POR DÍA. Los totales dicen cuánto; esto dice cuándo, que
                es lo que contesta «¿se agotó o nunca arrancó?». Es el
                ChartBarras del sistema de diseño: `recharts` no se importa
                en ninguna pantalla. */}
            {detalle.metricas.porDia.length > 0 && (
              <div>
                <span className="text-sm font-semibold">Día por día</span>
                <ChartBarras
                  alto={180}
                  etiquetas={detalle.metricas.porDia.map((d) =>
                    new Date(`${d.dia}T12:00:00`).toLocaleDateString("es-CR", {
                      day: "numeric",
                      month: "short",
                    })
                  )}
                  series={[
                    {
                      nombre: "La vieron",
                      valores: detalle.metricas.porDia.map((d) => d.vistas),
                    },
                    {
                      nombre: "La tocaron",
                      valores: detalle.metricas.porDia.map((d) => d.clics),
                    },
                  ]}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">Quiénes la tocaron</span>
              <Select
                value={filtro}
                options={[
                  { value: "todos", label: "Todos" },
                  { value: "sin_convertir", label: "Tocaron y no compraron" },
                  { value: "convirtieron", label: "Compraron" },
                ]}
                onChange={(e) => void abrirDetalle(detalle.banner, e.target.value as never)}
              />
              <Button
                variant="secondary"
                onClick={async () => {
                  const blob = await appClienteBannersApi.exportar(detalle.banner.id, filtro);
                  guardarComoArchivo(blob, "banner.xlsx");
                }}
              >
                Exportar
              </Button>
              <Button
                onClick={async () => {
                  try {
                    const r = await appClienteBannersApi.crearIniciativa(
                      detalle.banner.id,
                      filtro === "todos" ? "sin_convertir" : filtro
                    );
                    toast.exito(
                      r.yaExistia
                        ? "Ya había una iniciativa igual en curso."
                        : `Iniciativa creada con ${r.clientes} cliente(s).`
                    );
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "No se pudo crear.");
                  }
                }}
              >
                Crear iniciativa
              </Button>
            </div>

            {detalle.quienes.length === 0 ? (
              <p className="text-sm text-text-muted">Nadie todavía.</p>
            ) : (
              <div className="max-h-[320px] overflow-y-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase text-text-muted">
                    <tr>
                      <th className="py-1">Cliente</th>
                      <th className="py-1">Primer toque</th>
                      <th className="py-1">Toques</th>
                      <th className="py-1">Abrió</th>
                      <th className="py-1">Compartió</th>
                      <th className="py-1">Compró</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detalle.quienes.map((c) => (
                      <tr key={c.propietarioId} className="border-t border-black/5">
                        <td className="py-1.5">
                          {/* EL NOMBRE ABRE SU FICHA, que es lo que la clínica
                              va a querer hacer con esta lista: mirar a quién
                              tiene enfrente antes de llamarlo. Es el mismo
                              componente del resto del CRM, no una copia. */}
                          <NombreDeCliente propietarioId={c.propietarioId} nombre={c.nombre} />
                        </td>
                        <td className="py-1.5">
                          {new Date(c.primerClic).toLocaleDateString("es-CR", {
                            day: "numeric",
                            month: "short",
                          })}
                        </td>
                        <td className="py-1.5">{c.clics}</td>
                        <td className="py-1.5">{c.abrioContenido ? "Sí" : "—"}</td>
                        <td className="py-1.5">{c.compartio ? "Sí" : "—"}</td>
                        <td className="py-1.5">
                          {c.convirtio ? colones(c.monto) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* --- VER COMO CLIENTE --- */}
      <Modal
        open={previa !== null}
        onClose={() => setPrevia(null)}
        title={previa ? `Así lo ve ${previa.cliente.nombre}` : ""}
      >
        {previa && (
          <div className="space-y-3">
            <p className="text-sm text-text-muted">
              Con el segmento de ese cliente aplicado. Lo que toque acá se registra como prueba y
              no cuenta en los números.
            </p>
            {previa.banners.length === 0 ? (
              <p className="text-sm">
                A este cliente no le toca ninguna promoción ahora mismo.
              </p>
            ) : (
              // LA MISMA VISTA PREVIA, Y NO UNA MAQUETA A MANO.
              //
              // Acá había un dibujo propio —imagen de 110 px, el
              // título debajo si había foto y encima si no, el botón
              // con una flecha de texto— que se parecía a la app sin
              // ser la app. Era lo que esta pantalla usaba para
              // responder «¿cómo lo ve este cliente?», o sea para la
              // pregunta en la que menos se puede aproximar.
              <div className="mx-auto flex w-fit flex-col gap-3 rounded-[24px] bg-background p-3">
                {previa.banners.map((b) => (
                  <VistaPreviaDeBanner key={b.id} b={b} />
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function Numero({ titulo, valor }: { titulo: string; valor: string }) {
  return (
    <div className="rounded-xl bg-background p-3">
      <div className="text-xs text-text-muted">{titulo}</div>
      <div className="text-lg font-bold">{valor}</div>
    </div>
  );
}
