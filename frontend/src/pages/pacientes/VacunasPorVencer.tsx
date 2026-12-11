import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Badge,
  Button,
  Input,
  KpiCard,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  Table,
  TableColumn,
  TiraIndicadores,
  useToast,
} from "../../components/ui";
import {
  ANTIGUEDADES,
  ESTADOS,
  EstadoDeRevision,
  MOTIVOS,
  MotivoDeEliminacion,
  PaginaDeVacunas,
  TIPOS_DE_PREVENTIVO,
  TipoDePreventivo,
  VacunaPorVencer,
  preventivosApi,
} from "../../lib/preventivosApi";
import { formatearFechaCorta } from "../../lib/formatFecha";
import { useAuth } from "../../hooks/useAuth";

// ---------------------------------------------------------------------
// LAS VACUNAS POR VENCER, UNA POR UNA — #151
// ---------------------------------------------------------------------
//
// La tarjeta decía «925» y llevaba al fichero de pacientes sin filtrar.
// Un número que no se puede abrir no es información: es una cifra que
// angustia. Esta es la lista que está detrás, y lo que la clínica puede
// hacer con cada fila antes del 16 de diciembre, cuando se enciendan los
// recordatorios.
//
// ---------------------------------------------------------------------
// POR QUÉ TRES ACCIONES Y NO UNA
// ---------------------------------------------------------------------
//
// Porque son tres situaciones distintas y confundirlas pierde datos:
//
//   · **Aceptar** — está bien, avísenle. Es lo que hace la mayoría de
//     las filas recientes, y por eso se da por hecho sin pedirlo.
//   · **Eliminar de la lista, con motivo** — no corresponde avisar. El
//     motivo importa: «falleció» y «ya no es cliente» son dos cosas
//     distintas para quien después quiera entender por qué la lista bajó
//     de 925 a 300.
//   · **Registrar como aplicada** — se la pusimos y no quedó anotada.
//     Esto no es una decisión sobre el aviso: es un dato clínico que
//     faltaba, y cierra el vencimiento de verdad.
//
// ---------------------------------------------------------------------
// EL ESTADO DE LOS FILTROS VIVE EN LA URL
// ---------------------------------------------------------------------
//
// Para que «las vencidas hace más de un año de los clientes que todavía
// vienen» sea un enlace que se pueda mandar por el chat del equipo, y
// para que volver atrás después de abrir una ficha no pierda el filtro.
// ---------------------------------------------------------------------

export function VacunasPorVencer() {
  const [parametros, setParametros] = useSearchParams();
  const [datos, setDatos] = useState<PaginaDeVacunas | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [elegidas, setElegidas] = useState<Set<string>>(new Set());
  const [eliminando, setEliminando] = useState<VacunaPorVencer[] | null>(null);
  const [motivo, setMotivo] = useState<MotivoDeEliminacion>("fallecido");
  const [motivoFecha, setMotivoFecha] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const toast = useToast();
  const navigate = useNavigate();
  const { esMedico, zonaHoraria } = useAuth();

  // QUÉ SE ESTÁ REVISANDO, Y DÓNDE SE RECUERDA.
  //
  // En la URL manda la URL, para que el enlace lleve a lo que el otro
  // quiso mostrar. Sin tipo en la URL se usa lo último que esta persona
  // eligió, guardado en el dispositivo. Y sin nada de eso, vacunas: es
  // con lo que abre la tarjeta de Inicio y es lo que había antes.
  const tipo: TipoDePreventivo =
    parametros.get("tipo") === "desparasitacion"
      ? "desparasitacion"
      : parametros.get("tipo") === "vacunacion"
        ? "vacunacion"
        : ultimoTipoElegido();

  const filtros = useMemo(
    () => ({
      antiguedad: parametros.get("antiguedad") ?? "",
      estado: (parametros.get("estado") ?? "") as EstadoDeRevision | "",
      especie: parametros.get("especie") ?? "",
      vino: parametros.get("vino") === "1",
      pagina: Number(parametros.get("pagina") ?? 1),
    }),
    [parametros]
  );

  /**
   * Cambiar de tipo limpia los filtros del anterior.
   *
   * «Vencidas hace más de un año» tiene sentido en vacunas y ninguno en
   * desparasitaciones, donde el tramo llega hasta 60 días: dejarlo
   * puesto mostraría una lista vacía y la persona creería que no hay
   * desparasitaciones por vencer.
   */
  const cambiarTipo = (nuevo: TipoDePreventivo) => {
    recordarTipo(nuevo);
    const siguientes = new URLSearchParams();
    siguientes.set("tipo", nuevo);
    setParametros(siguientes, { replace: true });
    setElegidas(new Set());
  };

  const cambiar = (clave: string, valor: string) => {
    const siguientes = new URLSearchParams(parametros);
    if (valor) siguientes.set(clave, valor);
    else siguientes.delete(clave);
    // Cambiar un filtro vuelve a la primera página: quedarse en la
    // página siete de una lista que ahora tiene dos es ver una tabla
    // vacía y pensar que no hay nada.
    if (clave !== "pagina") siguientes.delete("pagina");
    setParametros(siguientes, { replace: true });
  };

  const cargar = useCallback(() => {
    setCargando(true);
    preventivosApi
      .vacunasPorVencer({
        tipo,
        antiguedad: filtros.antiguedad || undefined,
        estado: filtros.estado || undefined,
        especie: filtros.especie || undefined,
        vino: filtros.vino,
        pagina: filtros.pagina,
      })
      .then((r) => {
        setDatos(r);
        setError(null);
        setElegidas(new Set());
      })
      .catch((e: unknown) => {
        // UNA LISTA QUE FALLA LO DICE. Si no, «no hay vacunas por
        // vencer» y «no se pudo consultar» se ven igual, y son cosas
        // distintas: la primera es una buena noticia.
        setError(e instanceof Error ? e.message : "No se pudo consultar la lista.");
        setDatos(null);
      })
      .finally(() => setCargando(false));
    // `tipo` VA EN LAS DEPENDENCIAS, y faltaba.
    //
    // Sin él, al apretar «Desparasitaciones» el título cambiaba, el
    // tramo cambiaba, la columna cambiaba… y la tabla seguía mostrando
    // las vacunas: `cargar` no se recreaba, así que el efecto que lo
    // llama no se volvía a disparar. Una pantalla que dice
    // «Desparasitaciones por vencer» sobre una lista de vacunas es peor
    // que una que no cambia nada.
    //
    // Lo encontró la pasada en el navegador de producción, no los
    // verificadores: el backend devolvía bien las dos listas y las 42
    // aserciones pasaban. Era la pantalla la que no volvía a preguntar.
  }, [tipo, filtros.antiguedad, filtros.estado, filtros.especie, filtros.vino, filtros.pagina]);

  useEffect(() => cargar(), [cargar]);

  const alternar = (id: string) => {
    setElegidas((previas) => {
      const s = new Set(previas);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return s;
    });
  };

  const aceptar = async (ids: string[]) => {
    setOcupado(true);
    try {
      const r = await preventivosApi.revisar({ cuidadoIds: ids, accion: "aceptar" });
      toast.exito(
        r.revisadas === 1 ? "Aceptada: se le va a avisar." : `${ids.length} aceptadas.`
      );
      cargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo aceptar.");
    } finally {
      setOcupado(false);
    }
  };

  const confirmarEliminar = async () => {
    if (!eliminando) return;
    setOcupado(true);
    try {
      await preventivosApi.revisar({
        cuidadoIds: eliminando.map((f) => f.cuidadoId),
        accion: "eliminar",
        motivo,
        motivoFecha: motivoFecha || null,
      });
      toast.exito(
        eliminando.length === 1
          ? "Fuera de la lista. No va a generar avisos."
          : `${eliminando.length} fuera de la lista.`
      );
      setEliminando(null);
      setMotivoFecha("");
      cargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo quitar de la lista.");
    } finally {
      setOcupado(false);
    }
  };

  const registrarAplicada = async (f: VacunaPorVencer) => {
    setOcupado(true);
    try {
      const r = await preventivosApi.registrarAplicada(f.cuidadoId);
      toast.exito(
        `Registrada. La próxima queda para ${formatearFechaCorta(r.proxima, zonaHoraria)}.`
      );
      cargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo registrar la aplicación.");
    } finally {
      setOcupado(false);
    }
  };

  /** Cómo se lee el estado de revisión de una fila. */
  const etiquetaDeEstado = (f: VacunaPorVencer) => {
    if (f.estadoRevision === "eliminada") {
      const m = MOTIVOS.find((x) => x.valor === f.motivo);
      return (
        <span className="flex flex-col">
          <Badge variant="neutral">Fuera de la lista</Badge>
          <span className="mt-0.5 text-xs text-text-muted">
            {m?.etiqueta ?? f.motivo}
            {f.revisadoPor ? ` · ${f.revisadoPor}` : ""}
          </span>
        </span>
      );
    }
    if (f.estadoRevision === "por_revisar") {
      return (
        <span className="flex flex-col">
          <Badge variant="warning">Por revisar</Badge>
          <span className="mt-0.5 text-xs text-text-muted">No se avisa hasta aceptarla</span>
        </span>
      );
    }
    return (
      <span className="flex flex-col">
        <Badge variant="success">Se va a avisar</Badge>
        <span className="mt-0.5 text-xs text-text-muted">
          {f.estadoRevision === "aceptada"
            ? `Aceptada${f.revisadoPor ? ` por ${f.revisadoPor}` : ""}`
            : "Aceptada por omisión"}
        </span>
      </span>
    );
  };

  const columnas: Array<TableColumn<VacunaPorVencer>> = [
    {
      key: "elegir",
      header: "",
      render: (f) => (
        <input
          type="checkbox"
          aria-label={`Elegir ${f.paciente}`}
          className="h-4 w-4 rounded border-black/20"
          checked={elegidas.has(f.cuidadoId)}
          onChange={() => alternar(f.cuidadoId)}
        />
      ),
    },
    {
      key: "paciente",
      header: "Paciente",
      render: (f) => (
        // CADA FILA ABRE LA FICHA DEL PACIENTE, que es lo que pidió
        // Miguel y lo que hacía falta: desde acá se decide, pero para
        // decidir hay que poder mirar el expediente.
        <Link to={`/pacientes/${f.pacienteId}`} className="block hover:underline">
          <span className="block font-medium text-text-primary">{f.paciente}</span>
          <span className="block text-xs text-text-muted">{f.especie ?? "sin especie"}</span>
        </Link>
      ),
    },
    {
      key: "dueno",
      header: "Dueño",
      render: (f) => (
        <span className="flex flex-col">
          <Link
            to={`/admin/propietarios?id=${f.propietarioId}`}
            className="font-medium text-text-primary hover:underline"
          >
            {f.cliente}
          </Link>
          <span className="text-xs text-text-muted">
            {f.telefono ?? f.email ?? "sin teléfono ni correo"}
          </span>
        </span>
      ),
    },
    {
      key: "vacuna",
      // LA COLUMNA SE LLAMA COMO LO QUE MUESTRA. Decía «Vacuna» siempre,
      // y en desparasitaciones lo que hay es el producto.
      header: tipo === "desparasitacion" ? "Producto" : "Vacuna",
      render: (f) => f.vacuna ?? "—",
    },
    {
      key: "correspondia",
      header: "Correspondía",
      render: (f) => (
        <span className="flex flex-col">
          <span>{formatearFechaCorta(f.fecha, zonaHoraria)}</span>
          <span className="text-xs text-text-muted">
            {f.diasVencida < 0
              ? `en ${Math.abs(f.diasVencida)} días`
              : f.diasVencida === 0
                ? "hoy"
                : `hace ${f.diasVencida} días`}
          </span>
        </span>
      ),
    },
    {
      key: "ultima_visita",
      header: "Última visita",
      render: (f) => (
        <span className="flex flex-col">
          <span>{f.ultimaVisita ? formatearFechaCorta(f.ultimaVisita, zonaHoraria) : "—"}</span>
          {f.clienteVinoEn12Meses && (
            <span className="text-xs text-success">vino este año</span>
          )}
        </span>
      ),
    },
    { key: "revision", header: "Revisión", render: etiquetaDeEstado },
    {
      key: "acciones",
      header: "",
      render: (f) => (
        <span className="flex flex-wrap justify-end gap-2">
          {f.estadoRevision !== "eliminada" && (
            <>
              {f.estadoRevision === "por_revisar" && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={ocupado}
                  onClick={() => void aceptar([f.cuidadoId])}
                >
                  Aceptar
                </Button>
              )}
              {/* REGISTRAR LA APLICACIÓN ES ESCRIBIR EN EL EXPEDIENTE, así
                  que solo lo ofrece a quien puede hacerlo. Mostrarlo a
                  recepción sería ofrecer un botón que da 403. */}
              {esMedico && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={ocupado}
                  onClick={() => void registrarAplicada(f)}
                >
                  Ya se la pusimos
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                disabled={ocupado}
                onClick={() => setEliminando([f])}
              >
                Quitar
              </Button>
            </>
          )}
          {f.estadoRevision === "eliminada" && (
            <Button
              variant="ghost"
              size="sm"
              disabled={ocupado}
              onClick={() => void aceptar([f.cuidadoId])}
            >
              Volver a la lista
            </Button>
          )}
        </span>
      ),
    },
  ];

  /**
   * QUÉ CUENTAN LAS TARJETAS, dicho en la tarjeta.
   *
   * Miguel comparó «18 aplicaciones, 14 pacientes» del informe con el
   * «8 + 8 + 0» de la pantalla y no cuadraban. La pantalla cuenta
   * VENCIMIENTOS, uno por fila; el informe contaba otra cosa. Una
   * tarjeta que dice «8» sin decir ocho de qué invita exactamente a esa
   * comparación.
   */
  const queSon = tipo === "desparasitacion" ? "desparasitaciones" : "vacunas";

  /** El título y el texto del tramo del tipo que se está mirando. */
  const definicion =
    TIPOS_DE_PREVENTIVO.find((t) => t.valor === tipo) ?? TIPOS_DE_PREVENTIVO[0];

  const porPagina = 50;
  const paginas = datos ? Math.max(1, Math.ceil(datos.total / porPagina)) : 1;

  return (
    <div className="p-6">
      <PageHeader
        titulo={definicion.titulo}
        icono="vacuna"
        modulo="pacientes"
        subtitulo={
          datos
            ? `${datos.contadores.aceptadas + datos.contadores.porRevisar + datos.contadores.eliminadas} ${queSon} de ${datos.contadores.pacientes} paciente(s). ${definicion.tramo} Lo vencido hace más de ${datos.contadores.diasCorte} días necesita que alguien lo revise antes de que se le avise al dueño.`
            : definicion.tramo
        }
        padre={{ a: "/pacientes", etiqueta: "Pacientes" }}
      />

      {/* EL SELECTOR, ARRIBA DE TODO Y NO EN UNA PANTALLA APARTE.
          Es el mismo trabajo —mirar lo que vence y decidir— sobre otro
          tipo de preventivo: los mismos contadores, los mismos botones y
          el mismo efecto. Una segunda pantalla serían dos formas de
          hacer lo mismo, y la segunda se quedaría atrás. */}
      <div
        className="mb-4 inline-flex rounded-xl border border-black/10 bg-surface p-1"
        role="tablist"
        aria-label="Qué se está revisando"
      >
        {TIPOS_DE_PREVENTIVO.map((t) => (
          <button
            key={t.valor}
            type="button"
            role="tab"
            aria-selected={t.valor === tipo}
            onClick={() => cambiarTipo(t.valor)}
            className={[
              "rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors",
              t.valor === tipo
                ? "bg-primary text-white"
                : "text-text-muted hover:text-text-primary",
            ].join(" ")}
          >
            {t.etiqueta}
          </button>
        ))}
      </div>

      {datos && (
        <TiraIndicadores>
          <KpiCard
            titulo="Se van a avisar"
            valor={String(datos.contadores.aceptadas)}
            icono="vacuna"
            modulo="pacientes"
            variacionPorcentaje={null}
            detalle={`${datos.contadores.aceptadas} ${queSon} · aceptadas a mano o por omisión`}
            alClic={() => cambiar("estado", "")}
          />
          <KpiCard
            titulo="Por revisar"
            valor={String(datos.contadores.porRevisar)}
            icono="aviso"
            estado={datos.contadores.porRevisar > 0 ? "aviso" : undefined}
            variacionPorcentaje={null}
            detalle={`${datos.contadores.porRevisar} ${queSon} · vencidas hace más de ${datos.contadores.diasCorte} días`}
            alClic={() => cambiar("estado", "por_revisar")}
          />
          <KpiCard
            titulo="Fuera de la lista"
            valor={String(datos.contadores.eliminadas)}
            icono="info"
            modulo="pacientes"
            variacionPorcentaje={null}
            detalle={`${datos.contadores.eliminadas} ${queSon} · no generan ningún aviso`}
            alClic={() => cambiar("estado", "eliminada")}
          />
        </TiraIndicadores>
      )}

      <div className="mt-6 flex flex-wrap items-end gap-3">
        <div className="w-64">
          <Select
            label={tipo === "desparasitacion" ? "Estado de la desparasitación" : "Estado de la vacuna"}
            value={filtros.antiguedad}
            onChange={(e) => cambiar("antiguedad", e.target.value)}
            options={[
              { value: "", label: "Todas" },
              ...ANTIGUEDADES.map((a) => ({ value: a.valor, label: a.etiqueta })),
            ]}
          />
        </div>
        <div className="w-56">
          <Select
            label="Estado de revisión"
            value={filtros.estado}
            onChange={(e) => cambiar("estado", e.target.value)}
            options={[
              { value: "", label: "Todos" },
              ...ESTADOS.map((x) => ({ value: x.valor, label: x.etiqueta })),
            ]}
          />
        </div>
        <div className="w-40">
          <Input
            label="Especie"
            placeholder="Canino, Felino…"
            value={filtros.especie}
            onChange={(e) => cambiar("especie", e.target.value)}
          />
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-text-primary">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-black/20"
            checked={filtros.vino}
            onChange={(e) => cambiar("vino", e.target.checked ? "1" : "")}
          />
          Solo clientes que vinieron este año
        </label>
      </div>

      {elegidas.size > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-black/10 bg-surface p-3">
          <span className="text-sm font-semibold text-text-primary">
            {elegidas.size} elegida{elegidas.size === 1 ? "" : "s"}
          </span>
          <Button
            size="sm"
            disabled={ocupado}
            onClick={() => void aceptar(Array.from(elegidas))}
          >
            Aceptar las elegidas
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={ocupado}
            onClick={() =>
              setEliminando(
                (datos?.filas ?? []).filter((f) => elegidas.has(f.cuidadoId))
              )
            }
          >
            Quitar de la lista…
          </Button>
          <button
            type="button"
            className="text-sm text-text-muted hover:underline"
            onClick={() => setElegidas(new Set())}
          >
            Deseleccionar
          </button>
        </div>
      )}

      {error && (
        <p className="mt-4 rounded-lg border border-error/30 bg-error/10 p-3 text-sm text-error">
          {error}
        </p>
      )}

      {cargando && !datos ? (
        <LoadingState forma="tabla" etiqueta="Buscando las vacunas por vencer…" />
      ) : (
        datos && (
          <>
            <div className="mt-4">
              <Table
                columns={columnas}
                data={datos.filas}
                rowKey={(f) => f.cuidadoId}
                emptyMessage="Con estos filtros no hay vacunas por vencer. Pruebe con «Todas» en los dos selectores."
              />
            </div>
            {paginas > 1 && (
              <div className="mt-4 flex items-center justify-between text-sm text-text-muted">
                <span>
                  {datos.total} en total · página {filtros.pagina} de {paginas}
                </span>
                <span className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={filtros.pagina <= 1}
                    onClick={() => cambiar("pagina", String(filtros.pagina - 1))}
                  >
                    Anterior
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={filtros.pagina >= paginas}
                    onClick={() => cambiar("pagina", String(filtros.pagina + 1))}
                  >
                    Siguiente
                  </Button>
                </span>
              </div>
            )}
          </>
        )
      )}

      {eliminando && (
        <Modal
          open
          title={
            eliminando.length === 1
              ? `Quitar de la lista a ${eliminando[0].paciente}`
              : `Quitar ${eliminando.length} de la lista`
          }
          onClose={() => setEliminando(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setEliminando(null)}>
                Cancelar
              </Button>
              <Button disabled={ocupado} onClick={() => void confirmarEliminar()}>
                Quitar de la lista
              </Button>
            </>
          }
        >
          <p className="text-sm text-text-muted">
            No va a generar ningún aviso ni va a volver a aparecer. Queda registrado quién lo
            quitó y cuándo.
          </p>
          <div className="mt-4">
            <Select
              label="Por qué"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value as MotivoDeEliminacion)}
              options={MOTIVOS.map((m) => ({ value: m.valor, label: m.etiqueta }))}
            />
          </div>
          {motivo === "ya_vacunado_en_otro_lugar" && (
            <div className="mt-3">
              <Input
                label="Cuándo se la pusieron (opcional)"
                type="date"
                value={motivoFecha}
                onChange={(e) => setMotivoFecha(e.target.value)}
              />
              <p className="mt-1 text-xs text-text-muted">
                Si la sabe, queda en el expediente. El dueño suele decir «en marzo» sin el día,
                así que es opcional a propósito.
              </p>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// LO ÚLTIMO QUE ESTA PERSONA ELIGIÓ
// ---------------------------------------------------------------------
//
// Es una comodidad del dispositivo, no una preferencia de la cuenta: si
// Fiorela pasa la mañana revisando desparasitaciones, al volver a la
// pantalla quiere ver desparasitaciones. Por eso `localStorage` y no una
// columna en `personas`.
//
// La URL siempre gana: un enlace que alguien pegó en el chat tiene que
// mostrar lo que esa persona quiso mostrar, no lo último que miró quien
// lo abre.
const CLAVE_TIPO = "vetplatform_preventivos_tipo";

function ultimoTipoElegido(): TipoDePreventivo {
  try {
    return localStorage.getItem(CLAVE_TIPO) === "desparasitacion"
      ? "desparasitacion"
      : "vacunacion";
  } catch {
    return "vacunacion";
  }
}

function recordarTipo(t: TipoDePreventivo): void {
  try {
    localStorage.setItem(CLAVE_TIPO, t);
  } catch {
    // Recordar la última opción es una comodidad: si la cuota está
    // llena, la pantalla sigue funcionando y abre en vacunas.
  }
}
