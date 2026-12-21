import { descargarConSesion } from "../../lib/descargas";
import { useAuth } from "../../hooks/useAuth";
import { plural } from "../../lib/plural";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  Input,
  Select,
  Table,
  TableColumn,
  useToast,
  PageHeader,
} from "../../components/ui";
import {
  Bodega,
  CatalogosInventario,
  Conteo,
  formatearCantidad,
  inventarioApi,
} from "../../lib/inventarioApi";

// ---------------------------------------------------------------------
// Conteos físicos.
//
// Abrir un conteo CONGELA lo que el sistema cree que hay. Esa es la
// propiedad que hace que sirva: entre que alguien empieza a contar y
// termina, la clínica sigue vendiendo, y comparar contra la existencia
// del momento de cerrar convertiría cada venta en una diferencia falsa.
//
// Cerrar NO ajusta solo: pide un ajuste, que pasa por el mismo umbral
// de aprobación que cualquier otro.
// ---------------------------------------------------------------------

export function ConteoFisico() {
  const toast = useToast();
  // CONTAR Y CERRAR SON DOS PERMISOS (migración 331). Recepción cuenta;
  // dar por buena la diferencia es del administrador. La pantalla no es
  // el control —el control está en el servidor— pero sí tiene que dejar
  // de ofrecer un botón que va a devolver 403.
  const { puede } = useAuth();
  const puedeContar = puede("inventario.contar");
  const puedeCerrar = puede("inventario.conteo_cerrar");
  const [bodegas, setBodegas] = useState<Bodega[]>([]);
  const [conteos, setConteos] = useState<Conteo[]>([]);
  const [bodegaId, setBodegaId] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [descargando, setDescargando] = useState(false);

  // EL TIPO SALE DEL API Y NO SE ESCRIBE ACA: la respuesta gano el
  // avance, el conteo a ciegas y el tope de filas, y una copia del tipo
  // en la pantalla es la que se olvida de actualizar.
  const [abierto, setAbierto] = useState<Awaited<
    ReturnType<typeof inventarioApi.conteo>
  > | null>(null);
  const [contado, setContado] = useState<Record<string, string>>({});
  // En qué presentación se contó cada línea. Vacío = en unidad base.
  // La conversión la hace el backend: contar "2 cajas" y que la
  // pantalla multiplique por 20 sería la misma regla en dos lugares.
  const [presentacionPorLinea, setPresentacionPorLinea] = useState<Record<string, string>>({});
  /** Lo contado YA convertido a unidad base, como lo devolvió el backend. */
  const [contadoBase, setContadoBase] = useState<Record<string, number>>({});
  const [catalogos, setCatalogos] = useState<CatalogosInventario | null>(null);
  // EL GRUPO SE ELIGE DE UNA LISTA, NO SE ESCRIBE. Antes la categoría era
  // un campo de texto con «tal como está escrita en el producto»: quien
  // cuenta no tiene por qué saber cómo se tecleó, ni que la línea se
  // llama `pet_shop`. La lista viene del servidor con cuántos productos
  // tiene cada grupo, que es la mitad de la decisión: «Farmacia (992)»
  // avisa que eso no se cuenta en una tarde.
  const [grupos, setGrupos] = useState<
    Array<{
      criterio: "linea_negocio" | "categoria" | "controlados";
      valor: string;
      etiqueta: string;
      productos: number;
    }>
  >([]);
  const [grupoElegido, setGrupoElegido] = useState("");
  const grupo = (() => {
    const g = grupos.find((x) => `${x.criterio}:${x.valor}` === grupoElegido);
    return g ?? { criterio: "linea_negocio" as const, valor: "", etiqueta: "", productos: 0 };
  })();

  // LOS FILTROS DE LA LISTA, que es lo que hace contable una toma física
  // de 1 409 productos. Se mandan al servidor: el avance tiene que contar
  // TODAS las líneas, no las que la pantalla haya cargado.
  const [busqueda, setBusqueda] = useState("");
  const [filtroLinea, setFiltroLinea] = useState("");
  const [filtroCategoria, setFiltroCategoria] = useState("");
  const [filtroEstado, setFiltroEstado] = useState("");
  /** La fila que el buscador encontró: se resalta y se le da el foco. */
  const [filaBuscada, setFilaBuscada] = useState<string | null>(null);
  // LA TOMA INICIAL (punto 24, §2). Su motivo es obligatorio: una toma
  // que fija existencias sin decir por qué es justo lo que después nadie
  // puede explicar.
  const [motivoInicial, setMotivoInicial] = useState("");
  // El resultado de cargar la planilla llena. Se muestra entero, con
  // las filas rechazadas y su motivo: media planilla bien cargada es
  // mejor que una carga que falla entera, pero hay que decir qué quedó
  // afuera.
  const [cargaDeLaPlanilla, setCargaDeLaPlanilla] = useState<{
    anotadas: number;
    vacias: number;
    rechazadas: Array<{ fila: number; motivo: string; valor?: string }>;
  } | null>(null);

  const recargar = () =>
    inventarioApi.conteos().then((r) => setConteos(r.conteos)).catch(() => setConteos([]));

  useEffect(() => {
    inventarioApi
      .bodegas()
      .then((r) => {
        setBodegas(r.bodegas);
        const def = r.bodegas.find((b) => b.es_default) ?? r.bodegas[0];
        if (def) setBodegaId(def.id);
      })
      .catch(() => setBodegas([]));
    inventarioApi.catalogos().then(setCatalogos).catch(() => setCatalogos(null));
    // LOS GRUPOS QUE SE PUEDEN CONTAR, con cuántos productos tiene cada
    // uno. Vienen del servidor: la pantalla no sabe --ni tiene por qué--
    // cómo se escribió cada categoría.
    inventarioApi
      .gruposParaContar()
      .then((r) => setGrupos(r.grupos))
      .catch(() => setGrupos([]));
    recargar();
  }, []);

  const abrirConteo = async (tipo: "total" | "ciclico" | "grupo" | "inicial") => {
    setOcupado(true);
    try {
      const r = await inventarioApi.abrirConteo({
        bodegaId,
        tipo,
        ...(tipo === "inicial" ? { motivo: motivoInicial.trim() } : {}),
        ...(tipo === "grupo"
          ? {
              grupoCriterio: grupo.criterio,
              grupoValor: grupo.criterio === "controlados" ? undefined : grupo.valor,
            }
          : {}),
      });
      toast.exito(
        `Conteo abierto con ${plural(r.lineas, "línea", "líneas")}. La existencia quedó congelada: lo que se venda ahora no va a aparecer como diferencia.`
      );
      await recargar();
      await abrir(r.id);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  /** Los filtros que viajan al servidor, en un solo lugar. */
  const filtrosDeLaLista = () => ({
    q: busqueda.trim() || undefined,
    linea: filtroLinea || undefined,
    categoria: filtroCategoria || undefined,
    estado: filtroEstado || undefined,
  });

  const abrir = async (id: string) => {
    try {
      const d = await inventarioApi.conteo(id, filtrosDeLaLista());
      setAbierto(d);
      const inicial: Record<string, string> = {};
      for (const l of d.lineas) {
        inicial[String(l.id)] = l.cantidad_contada_base ?? "";
      }
      setContado(inicial);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  // AL CAMBIAR UN FILTRO SE VUELVE A PEDIR LA LISTA, con un respiro de
  // 300 ms para no consultar en cada tecla del buscador. El filtrado es
  // del servidor: el avance cuenta TODAS las líneas del conteo, no las
  // que esta pantalla haya cargado.
  useEffect(() => {
    if (!abierto) return;
    const id = abierto.conteo.id;
    const t = setTimeout(() => {
      void abrir(id);
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busqueda, filtroLinea, filtroCategoria, filtroEstado]);

  // EL BUSCADOR LLEVA A LA FILA Y DEJA EL CURSOR EN «CONTADO». Buscar y
  // que la persona después tenga que encontrar la fila con los ojos es
  // la mitad del trabajo: con la caja en la mano, lo que sigue es
  // teclear la cantidad.
  useEffect(() => {
    if (!abierto || busqueda.trim() === "") return;
    const primera = abierto.lineas[0];
    if (!primera) return;
    const id = String(primera.id);
    setFilaBuscada(id);
    const campo = document.querySelector<HTMLInputElement>(`[data-contado="${id}"]`);
    if (campo) {
      campo.focus();
      campo.select();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto?.lineas]);

  const anotar = async (lineaId: string) => {
    if (!abierto) return;
    const valor = contado[lineaId];
    if (valor === "" || valor === undefined) return;
    try {
      const r = await inventarioApi.anotarConteo(abierto.conteo.id, lineaId, {
        cantidad: valor,
        presentacionId: presentacionPorLinea[lineaId] || undefined,
      });
      // Se guarda lo que el backend convirtió, no lo tecleado: así la
      // diferencia que muestra la fila está en unidad base, que es la
      // única comparable con lo que decía el sistema.
      setContadoBase((c) => ({ ...c, [lineaId]: r.cantidadBase }));
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const cargarPlanilla = async (archivo: File) => {
    if (!abierto) return;
    setOcupado(true);
    setCargaDeLaPlanilla(null);
    try {
      const r = await inventarioApi.cargarPlanilla(abierto.conteo.id, archivo);
      setCargaDeLaPlanilla(r);
      if (r.rechazadas.length === 0) {
        toast.exito(
          `Se anotaron ${plural(r.anotadas, "línea", "líneas")}.` +
            (r.vacias > 0
              ? ` Quedaron ${plural(r.vacias, "línea", "líneas")} en blanco, sin tocar.`
              : "")
        );
      } else {
        toast.aviso(
          `Se anotaron ${plural(r.anotadas, "línea", "líneas")} y ${plural(r.rechazadas.length, "fila quedó", "filas quedaron")} sin leer. Abajo está el detalle.`
        );
      }
      // Se vuelve a abrir para que la tabla muestre lo que entró: lo
      // anotado lo convirtió el backend, y repetir la conversión acá
      // sería la misma regla en dos lugares.
      await abrir(abierto.conteo.id);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const cerrar = async () => {
    if (!abierto) return;
    setOcupado(true);
    try {
      const r = await inventarioApi.cerrarConteo(abierto.conteo.id);
      toast.exito(
        r.diferencias.length === 0
          ? `Conteo cerrado sin diferencias.${r.sinContar > 0 ? ` Quedaron ${plural(r.sinContar, "línea", "líneas")} sin contar, que no se tocaron.` : ""}`
          : `Conteo cerrado con ${plural(r.diferencias.length, "diferencia", "diferencias")}. Se pidió el ajuste correspondiente; si supera el umbral, espera aprobación.`
      );
      setAbierto(null);
      await recargar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const columnas: TableColumn<Conteo>[] = [
    {
      key: "fecha",
      header: "Conteo",
      render: (c) => (
        <button type="button" className="text-left hover:underline" onClick={() => abrir(c.id)}>
          <span className="font-medium text-primary">
            {new Date(c.creado_en).toLocaleDateString("es-CR")} ·{" "}
            {c.tipo === "grupo"
              ? `grupo: ${c.grupo_valor ?? c.grupo_criterio}`
              : c.tipo}
          </span>
          <span className="block text-xs text-text-muted">
            {c.bodega}
            {c.tipo === "grupo" && c.grupo_criterio
              ? ` · por ${c.grupo_criterio.replace("_", " ")}`
              : ""}
            {c.tipo === "inicial" && c.motivo ? ` · ${c.motivo}` : ""}
          </span>
        </button>
      ),
    },
    {
      key: "avance",
      header: "Avance",
      render: (c) => (
        <span className="text-sm">
          {c.contadas} de {plural(c.lineas, "línea", "líneas")}
        </span>
      ),
    },
    {
      key: "estado",
      header: "Estado",
      render: (c) => (
        <Badge variant={c.estado === "abierto" ? "warning" : "neutral"} dot>
          {c.estado}
        </Badge>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        titulo="Toma física"
        icono="panel"
        modulo="inventario"
      />

      {/* QUIEN SOLO MIRA TIENE QUE SABER QUE SOLO MIRA. Sin esto la
          pantalla se ve igual que siempre, con todo deshabilitado y sin
          explicación: eso se lee como un error del sistema. */}
      {!puedeContar && (
        <p className="mt-4 rounded-xl bg-primary/10 p-3 text-sm text-text-primary">
          Usted puede <strong>ver</strong> las tomas físicas, pero no cargar cantidades. Si le toca
          contar, pídale a la administración de la clínica el permiso «Contar en una toma física».
        </p>
      )}

      <Card className="mt-6">
        <CardTitle>Abrir un conteo</CardTitle>
        <CardDescription>
          Al abrirlo se congela la existencia de la bodega, lote por lote. Eso es lo que después se
          compara con lo contado.
        </CardDescription>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Select
            name="conteo-bodega"
            label="Bodega"
            value={bodegaId}
            onChange={(e) => setBodegaId(e.target.value)}
            options={bodegas.map((b) => ({ value: b.id, label: b.nombre }))}
          />
          <div className="flex items-end">
            <Button className="w-full" disabled={ocupado || !bodegaId || !puedeContar}
              onClick={() => abrirConteo("total")}>
              Conteo total
            </Button>
          </div>
          <div className="flex items-end">
            <Button
              variant="secondary"
              className="w-full"
              disabled
              title="El conteo cíclico por clasificación ABC necesita la clasificación, que todavía no se calcula."
            >
              Conteo cíclico (ABC)
            </Button>
          </div>
        </div>

        {/* ------------------------------------- Toma inicial */}
        <div className="mt-4 rounded-xl border border-primary/20 bg-primary/5 p-3">
          <p className="text-sm font-semibold text-text-primary">
            Toma inicial de la bodega
          </p>
          <p className="mt-1 text-xs text-text-muted">
            La que fija la existencia <strong>de partida</strong>: se usa una sola vez por bodega,
            al empezar a llevar el inventario en el sistema. Sus diferencias{" "}
            <strong>no son mermas</strong> —se anotan con el motivo «toma inicial», aparte del
            reporte de mermas—, y por eso puede arrancar de existencias en cero o en negativo sin
            ensuciar los números del mes.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Input
                name="motivo-inicial"
                label="Por qué se hace (obligatorio)"
                value={motivoInicial}
                onChange={(e) => setMotivoInicial(e.target.value)}
                placeholder="Arranque del inventario en el sistema, enero 2027"
              />
            </div>
            <div className="flex items-end">
              <Button
                variant="secondary"
                className="w-full"
                disabled={ocupado || !bodegaId || motivoInicial.trim().length < 5 || !puedeContar}
                onClick={() => abrirConteo("inicial")}
              >
                Abrir la toma inicial
              </Button>
            </div>
          </div>
        </div>

        {/* ------------------------------------------ Por grupo */}
        <div className="mt-4 rounded-xl border border-black/5 p-3">
          <p className="text-sm font-semibold text-text-primary">Contar un grupo</p>
          <p className="mt-1 text-xs text-text-muted">
            Contar todo de una vez es raro: lo normal es "hoy, farmacia". El conteo queda marcado
            con el grupo que abarcó, así que seis meses después se sabe qué se contó y qué no. Lo
            que queda afuera <strong>no se toca</strong>.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {/* UNA SOLA LISTA, con cuántos productos tiene cada grupo.
                Antes eran dos campos --criterio y valor-- y la categoría
                se ESCRIBÍA a mano, «tal como está escrita en el
                producto»: quien cuenta no tiene por qué saber cómo se
                tecleó, ni que la línea se llama `pet_shop`. */}
            <Select
              name="grupo"
              label="Qué grupo"
              value={grupoElegido}
              onChange={(e) => setGrupoElegido(e.target.value)}
              options={[
                { value: "", label: "Elija el grupo" },
                ...grupos.map((g) => ({
                  value: `${g.criterio}:${g.valor}`,
                  label: `${g.etiqueta} (${g.productos})`,
                })),
              ]}
            />
            <div className="flex items-end">
              <Button
                className="w-full"
                disabled={ocupado || !bodegaId || grupoElegido === "" || !puedeContar}
                onClick={() => abrirConteo("grupo")}
              >
                Contar el grupo
              </Button>
            </div>
          </div>
        </div>
        <p className="mt-2 text-xs text-text-muted">
          El conteo cíclico queda deshabilitado a propósito: la clasificación ABC se calcula con la
          rotación, y eso llega con los dashboards. Habilitarlo sin ella haría que "contar los A"
          no signifique nada.
        </p>
      </Card>

      {abierto && (
        <Card className="mt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>
              Contando — {abierto.conteo.bodega} ({abierto.conteo.estado})
            </CardTitle>
            {abierto.conteo.estado === "abierto" &&
              (puedeCerrar ? (
                <Button disabled={ocupado} onClick={cerrar}>
                  Cerrar y pedir el ajuste
                </Button>
              ) : (
                <span className="text-xs text-text-muted">
                  Cierra la toma el administrador de la clínica.
                </span>
              ))}
          </div>
          <CardDescription>
            Lo que no se cuente queda sin tocar: no contar algo no es decir que hay cero.
          </CardDescription>

          {/* ---------------------------------------- La planilla */}
          {abierto.conteo.estado === "abierto" && (
            <div className="mt-3 rounded-xl border border-black/5 p-3">
              <p className="text-sm font-semibold text-text-primary">
                Contar con una planilla
              </p>
              <p className="mt-1 text-xs text-text-muted">
                Descárguela, cuente con ella en la mano y vuelva a cargarla. Llene solo la columna{" "}
                <strong>CONTADO</strong> y <strong>no cambie la columna «ID de la línea»</strong>:
                es la que dice a qué lote corresponde cada fila. Las filas que no se puedan leer se
                informan con su número; nada se adivina.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {/* UN BOTON, NO UN ENLACE. Era un <a href> a la API y el
                    token no viaja en un enlace: el navegador abria
                    /api/.../planilla.xlsx en una pestana y mostraba
                    «No autenticado. Falta el token.». */}
                <button
                  type="button"
                  className="rounded-lg border border-black/10 px-3 py-1.5 text-sm font-semibold hover:bg-background disabled:opacity-50"
                  disabled={descargando}
                  onClick={async () => {
                    setDescargando(true);
                    try {
                      // LA PLANILLA SALE CON LOS FILTROS PUESTOS: quien
                      // eligio «solo farmacia, lo que falta» espera esa
                      // planilla, no las 1 409 filas. El archivo lo dice
                      // en su encabezado, para que nadie la confunda con
                      // el conteo entero.
                      await descargarConSesion(
                        inventarioApi.rutaDeLaPlanilla(abierto.conteo.id, filtrosDeLaLista()),
                        "toma-fisica.xlsx"
                      );
                    } catch (err) {
                      toast.error((err as Error).message);
                    } finally {
                      setDescargando(false);
                    }
                  }}
                >
                  {descargando ? "Preparando…" : "Descargar la planilla"}
                </button>
                <label className="cursor-pointer rounded-lg bg-primary px-3 py-1.5 text-sm font-semibold text-sobre-primary hover:opacity-90">
                  Cargar la planilla llena
                  <input
                    type="file"
                    className="hidden"
                    accept=".xlsx"
                    disabled={ocupado || !puedeContar}
                    onChange={(e) => {
                      const archivo = e.target.files?.[0];
                      // Se limpia el input para que cargar el MISMO
                      // archivo corregido dos veces siga disparando el
                      // evento.
                      e.target.value = "";
                      if (archivo) void cargarPlanilla(archivo);
                    }}
                  />
                </label>
              </div>
              {cargaDeLaPlanilla && (
                <div className="mt-3 text-xs">
                  <p className="text-text-muted">
                    {plural(cargaDeLaPlanilla.anotadas, "línea anotada", "líneas anotadas")} ·{" "}
                    {cargaDeLaPlanilla.vacias} en blanco ·{" "}
                    {cargaDeLaPlanilla.rechazadas.length} sin leer
                  </p>
                  {cargaDeLaPlanilla.rechazadas.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {cargaDeLaPlanilla.rechazadas.map((r) => (
                        <li key={r.fila} className="text-error">
                          Fila {r.fila}: {r.motivo}
                          {r.valor ? ` («${r.valor}»)` : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ------------------------------------ Buscar y filtrar
              CON 1 409 PRODUCTOS, ESTO ES LA PANTALLA. Sin buscador ni
              filtros la lista no se puede recorrer con la caja en la
              mano, y eso es lo que hacía que la toma física no se
              hiciera. El filtrado lo resuelve el servidor: el avance
              cuenta TODAS las líneas del conteo, no las que se cargaron
              acá. */}
          <div className="mt-3 rounded-xl border border-black/5 p-3" data-sin-guardar="no">
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <Input
                  name="buscar-producto"
                  label="Buscar"
                  type="search"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Nombre, código o código de barras"
                />
              </div>
              <Select
                name="filtro-grupo"
                label="Grupo"
                value={`${filtroLinea ? `linea_negocio:${filtroLinea}` : ""}${
                  filtroCategoria ? `categoria:${filtroCategoria}` : ""
                }`}
                onChange={(e) => {
                  const [criterio, ...resto] = e.target.value.split(":");
                  const valor = resto.join(":");
                  setFiltroLinea(criterio === "linea_negocio" ? valor : "");
                  setFiltroCategoria(criterio === "categoria" ? valor : "");
                }}
                options={[
                  { value: "", label: "Todos" },
                  ...grupos
                    .filter((g) => g.criterio !== "controlados")
                    .map((g) => ({
                      value: `${g.criterio}:${g.valor}`,
                      label: `${g.etiqueta} (${g.productos})`,
                    })),
                ]}
              />
              <Select
                name="filtro-estado"
                label="Mostrar"
                value={filtroEstado}
                onChange={(e) => setFiltroEstado(e.target.value)}
                options={[
                  { value: "", label: "Todo" },
                  { value: "sin_contar", label: "Solo sin contar" },
                  { value: "con_diferencia", label: "Solo con diferencia" },
                  { value: "mios", label: "Contados por mí" },
                ]}
              />
            </div>

            {/* EL AVANCE, QUE ES LA PREGUNTA DE QUIEN CUENTA: «¿cuánto me
                falta?». Es de todo el conteo, no de lo filtrado. */}
            {abierto.avance && (
              <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
                <span className="font-semibold text-text-primary">
                  Contados {abierto.avance.contadas} de {abierto.avance.total}
                </span>
                <span className="h-2 w-40 overflow-hidden rounded-full bg-black/10">
                  <span
                    className="block h-full bg-primary"
                    style={{
                      width: `${
                        abierto.avance.total > 0
                          ? Math.round((abierto.avance.contadas / abierto.avance.total) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </span>
                <span className="text-text-muted">
                  {abierto.avance.total - abierto.avance.contadas} sin contar ·{" "}
                  {abierto.avance.conDiferencia} con diferencia · {abierto.avance.mias} contados por
                  mí
                </span>
              </div>
            )}

            {abierto.encontradas > abierto.mostradas && (
              <p className="mt-2 text-xs text-warning">
                Se están mostrando {abierto.mostradas} de {abierto.encontradas} líneas que
                encontró el filtro. Acote la búsqueda o cuente por grupos.
              </p>
            )}
            {abierto.aCiegas && (
              <p className="mt-2 rounded-lg bg-primary/10 p-2 text-xs text-text-primary">
                <strong>Conteo a ciegas.</strong> No se muestra lo que dice el sistema: escriba lo
                que ve en el estante. Los números se comparan al revisar las diferencias, antes de
                pedir el ajuste.{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={() => setFiltroEstado("con_diferencia")}
                >
                  Ver las diferencias
                </button>
              </p>
            )}
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-black/5 text-xs uppercase text-text-muted">
                  <th className="py-2">Producto</th>
                  <th className="py-2">Lote</th>
                  {/* LA COLUMNA NO EXISTE EN EL CONTEO A CIEGAS, en vez de
                      existir con un guion: una columna vacía invita a
                      preguntar por qué está vacía. */}
                  {!abierto.aCiegas && <th className="py-2 text-right">Decía el sistema</th>}
                  <th className="py-2">Se contó en</th>
                  <th className="py-2 text-right">Contado</th>
                  <th className="py-2 text-right">Diferencia</th>
                </tr>
              </thead>
              <tbody>
                {abierto.lineas.map((l) => {
                  const id = String(l.id);
                  const sistema = Number(l.cantidad_sistema);
                  const valor = contado[id] ?? "";
                  const presElegida = presentacionPorLinea[id] ?? "";
                  const factorElegido = Number(
                    (abierto.presentaciones ?? []).find((pr) => pr.id === presElegida)?.factor ?? 1
                  );
                  // La diferencia se calcula sobre la BASE: lo que el
                  // backend devolvió si ya se anotó, y el estimado con
                  // el factor mientras se está tecleando.
                  const base =
                    contadoBase[id] ??
                    (valor === "" ? null : Number(valor.replace(",", ".")) * factorElegido);
                  // A CIEGAS NO HAY DIFERENCIA EN PANTALLA: si se mostrara,
                  // bastaría restar para saber lo que dice el sistema, y el
                  // conteo a ciegas dejaría de serlo.
                  const dif = abierto.aCiegas || base === null ? null : base - sistema;
                  return (
                    <tr
                      key={id}
                      // LA FILA QUE EL BUSCADOR ENCONTRÓ queda marcada: con
                      // la caja en la mano, encontrarla con los ojos en una
                      // lista de 1 409 es la mitad del trabajo.
                      className={`border-b border-black/5 ${
                        filaBuscada === id ? "bg-primary/10" : ""
                      }`}
                    >
                      <td className="py-2 font-medium">
                        {l.producto}
                        {l.codigo ? (
                          <span className="block text-xs text-text-muted">{l.codigo}</span>
                        ) : null}
                      </td>
                      <td className="py-2">{l.lote ?? "—"}</td>
                      {!abierto.aCiegas && (
                        <td className="py-2 text-right">
                          {formatearCantidad(sistema)} {l.unidad_base}
                        </td>
                      )}
                      <td className="py-2">
                        {/* SELECTOR-CRUDO-JUSTIFICADO: son las
                            presentaciones de UN producto —una a tres, mas
                            la unidad base—, no el catalogo entero, y van
                            en una celda de la tabla del conteo. */}
                        <select
                          className="rounded-lg border border-black/10 bg-surface px-2 py-1 text-xs"
                          value={presElegida}
                          disabled={abierto.conteo.estado !== "abierto" || !puedeContar}
                          onChange={(e) => {
                            setPresentacionPorLinea((m) => ({ ...m, [id]: e.target.value }));
                            // Cambiar la presentación invalida lo
                            // convertido: "2" en cajas no es "2" en
                            // tabletas, y mostrar la diferencia vieja
                            // sería mentir hasta el próximo blur.
                            setContadoBase((c) => {
                              const { [id]: _, ...resto } = c;
                              return resto;
                            });
                          }}
                        >
                          <option value="">{l.unidad_base} (unidad base)</option>
                          {(abierto.presentaciones ?? [])
                            .filter((pr) => pr.producto_id === l.producto_id)
                            .map((pr) => (
                              <option key={pr.id} value={pr.id}>
                                {pr.nombre} (×{Number(pr.factor)})
                              </option>
                            ))}
                        </select>
                      </td>
                      <td className="py-2 text-right">
                        <input
                          // `data-contado` es lo que usa el buscador para
                          // dejarle el cursor acá: encontrar la fila y que
                          // la persona todavía tenga que hacer clic es
                          // dejar el trabajo a la mitad.
                          data-contado={id}
                          className="w-28 rounded-lg border border-black/10 bg-surface px-2 py-1 text-right"
                          value={valor}
                          disabled={abierto.conteo.estado !== "abierto" || !puedeContar}
                          onChange={(e) => setContado((c) => ({ ...c, [id]: e.target.value }))}
                          onBlur={() => anotar(id)}
                          onKeyDown={(e) => {
                            // ENTER ANOTA Y SALTA A LA SIGUIENTE FILA: se
                            // cuenta con una mano en el estante y la otra
                            // en el teclado, no con el mouse.
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void anotar(id);
                              const filas = Array.from(
                                document.querySelectorAll<HTMLInputElement>("[data-contado]")
                              );
                              const i = filas.findIndex((f) => f.dataset.contado === id);
                              filas[i + 1]?.focus();
                              filas[i + 1]?.select();
                            }
                          }}
                        />
                        {base !== null && presElegida && (
                          <span className="block text-xs text-text-muted">
                            = {formatearCantidad(base)} {l.unidad_base}
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-right">
                        {dif === null ? (
                          <span className="text-text-muted">sin contar</span>
                        ) : dif === 0 ? (
                          <span className="text-success">cuadra</span>
                        ) : (
                          <span className="font-semibold text-error">
                            {dif > 0 ? "+" : ""}
                            {formatearCantidad(dif)}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card className="mt-4">
        <CardTitle>Conteos</CardTitle>
        <div className="mt-3">
          <Table
            columns={columnas}
            data={conteos}
            rowKey={(c) => c.id}
            emptyMessage="Todavía no se hizo ningún conteo."
          />
        </div>
      </Card>
    </div>
  );
}
