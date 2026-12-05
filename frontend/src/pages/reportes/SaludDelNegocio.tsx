import { useEffect, useState } from "react";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  EmptyState,
  Input,
  LoadingState,
  Table,
} from "../../components/ui";
import { QueSignifica } from "../../components/asesor/QueSignifica";
import { useAuth } from "../../hooks/useAuth";
import { useCambiosSinGuardar } from "../../hooks/useCambiosSinGuardar";
import { useToast } from "../../components/ui/Toast";
import {
  PotencialDeCrecimiento,
  SaludDelNegocio as Salud,
  saludApi,
} from "../../lib/saludApi";

// ---------------------------------------------------------------------
// ANÁLISIS › SALUD DEL NEGOCIO — prompt 16c.
//
// La pantalla de los dos diagnósticos. Existe para que **sirvan sin
// IA**: el asesor los usa para contestar, pero el número vive acá y
// cualquiera puede verlo sin preguntarle a nadie.
//
// ---------------------------------------------------------------------
// LO QUE ESTA PANTALLA NO HACE, A PROPÓSITO
// ---------------------------------------------------------------------
//
// No esconde lo que no sabe. Los períodos incompletos dicen cuántos
// meses llevan, el contado sin cliente dice cuánto pesa, las palancas
// sin dato dicen qué les falta y el total dice que **no es la suma**.
// Una pantalla de potencial que muestra un número grande y limpio es
// una pantalla que miente.
// ---------------------------------------------------------------------

const colones = (n: number) =>
  new Intl.NumberFormat("es-CR", {
    style: "currency",
    currency: "CRC",
    maximumFractionDigits: 0,
  }).format(n);

const pct = (n: number | null) => (n === null ? "—" : `${n} %`);

export function SaludDelNegocio() {
  const toast = useToast();
  const { puede } = useAuth();
  const [salud, setSalud] = useState<Salud | null>(null);
  const [potencial, setPotencial] = useState<PotencialDeCrecimiento | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lista, setLista] = useState<{
    titulo: string;
    filas: Array<Record<string, unknown>>;
  } | null>(null);
  // EL BORRADOR DEL SUPUESTO VIVE ACA, no dentro del editor.
  //
  // Lo movi porque `verificar_cambios_sin_guardar.mjs` me lo marco: la
  // pantalla tiene campos editables que escriben al servidor y no avisaba
  // al salir. Con los valores dentro del editor el aviso es imposible de
  // dar —el padre no sabe si hay algo a medio escribir—, asi que el padre
  // los sostiene y el editor queda tonto.
  const [editando, setEditando] = useState<string | null>(null);
  const [borrador, setBorrador] = useState<{ bajo: string; alto: string } | null>(null);

  const supuestoEnEdicion = potencial?.palancas.find((x) => x.clave === editando)?.supuesto;
  const hayCambios =
    borrador !== null &&
    supuestoEnEdicion !== undefined &&
    (Number(borrador.bajo) !== supuestoEnEdicion.bajo ||
      Number(borrador.alto) !== supuestoEnEdicion.alto);

  const abrirEditor = (clave: string, bajo: number, alto: number) => {
    setEditando(clave);
    setBorrador({ bajo: String(bajo), alto: String(alto) });
  };
  const cerrarEditor = () => {
    setEditando(null);
    setBorrador(null);
  };

  useEffect(() => {
    setCargando(true);
    Promise.all([saludApi.salud(), saludApi.potencial()])
      .then(([s, p]) => {
        setSalud(s);
        setPotencial(p);
        setError(null);
      })
      // EL ERROR SE MUESTRA CON SU MOTIVO. Un `catch` que deja `null`
      // se ve igual que «no hay datos», y son dos cosas distintas.
      .catch((e) => setError(e instanceof Error ? e.message : "No se pudo cargar."))
      .finally(() => setCargando(false));
  }, []);

  // EL AVISO AL SALIR VA ANTES DE LOS `return` DE CARGA. Un hook detras
  // de un `return` temprano se llama en unos renders y no en otros, y
  // React rompe el orden de los hooks: lo marco `rules-of-hooks`.
  const { dialogo } = useCambiosSinGuardar({
    hayCambios,
    queSePierde: "el supuesto que está cambiando",
    onGuardar:
      editando && borrador
        ? async () => {
            try {
              setPotencial(
                await saludApi.guardarSupuesto({
                  palanca: editando,
                  bajo: Number(borrador.bajo),
                  alto: Number(borrador.alto),
                })
              );
              cerrarEditor();
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "No se pudo guardar.");
            }
          }
        : undefined,
  });

  if (cargando) return <LoadingState forma="tabla" />;
  if (error) {
    return (
      <EmptyState
        titulo="No se pudo cargar la salud del negocio"
        texto={error}
        icono="aviso"
      />
    );
  }
  if (!salud || !potencial) return null;

  const abrirLista = async (cual: "perdidos" | "una-sola-visita", titulo: string) => {
    try {
      const r =
        cual === "perdidos"
          ? await saludApi.perdidos()
          : await saludApi.unaSolaVisita(
              salud.periodos[salud.periodos.length - 1].periodo.desde,
              salud.periodos[salud.periodos.length - 1].periodo.hasta
            );
      setLista({ titulo, filas: r.filas });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo abrir la lista.");
    }
  };

  const guardarSupuesto = async (palanca: string, bajo: number, alto: number) => {
    try {
      setPotencial(await saludApi.guardarSupuesto({ palanca, bajo, alto }));
      cerrarEditor();
      toast.exito("Supuesto guardado. El potencial se recalculó.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar.");
    }
  };

  // ¿Hay alguien que vino una sola vez? El último período es el que
  // mira la pantalla, y es el que alimenta la lista.
  const ultimo = salud.periodos[salud.periodos.length - 1];
  const hayDeUnaSolaVisita = (ultimo?.unaSolaVisitaPct ?? 0) > 0;

  return (
    <div className="space-y-5">
      {dialogo}
      {/* 1. LA TABLA POR AÑO, que es «lo que muestran los datos». */}
      <Card>
        <CardTitle>
          Cómo viene la clínica{" "}
          <QueSignifica clave="analisis.salud" que="la salud del negocio" />
        </CardTitle>
        <CardDescription>
          Un año por fila. Los años incompletos dicen cuántos meses llevan: no son comparables con
          uno entero.
        </CardDescription>
        <div className="mt-3 overflow-x-auto">
          <Table
            columns={[
              {
                key: "periodo",
                header: "Período",
                render: (p: Salud["periodos"][number]) => (
                  <span className="flex items-center gap-1">
                    {p.periodo.etiqueta}
                    {!p.periodo.completo && (
                      <Badge variant="neutral">{p.periodo.meses} meses</Badge>
                    )}
                  </span>
                ),
              },
              { key: "venta", header: "Venta", render: (p) => colones(p.ventaNeta) },
              { key: "activos", header: "Clientes", render: (p) => p.clientesActivos },
              { key: "nuevos", header: "Nuevos", render: (p) => p.clientesNuevos },
              {
                key: "retencion",
                header: "Retención",
                render: (p) => (
                  <span title={`Sobre ${p.retencionBase} cliente(s) del período anterior`}>
                    {pct(p.retencionPct)}
                  </span>
                ),
              },
              {
                key: "visitas",
                header: "Visitas/cliente",
                render: (p) => p.visitasPorCliente ?? "—",
              },
              {
                key: "ventaCliente",
                header: "Venta/cliente",
                render: (p) => (p.ventaPorCliente === null ? "—" : colones(p.ventaPorCliente)),
              },
              {
                key: "unaSola",
                header: "Vino una vez",
                render: (p) => pct(p.unaSolaVisitaPct),
              },
              {
                key: "concentracion",
                header: "Top 20 %",
                render: (p) => pct(p.concentracionPct),
              },
            ]}
            data={salud.periodos}
            rowKey={(p) => p.periodo.etiqueta}
            emptyMessage="Sin períodos que mostrar."
          />
        </div>
        {/* NO HAY UN CONTEO DE «UNA SOLA VISITA» EN LA RESPUESTA —hay
            un porcentaje por período—, así que la condición es que el
            último período tenga alguno. Es la misma pregunta: ¿hay
            alguien en esa lista? */}
        {/* LOS DOS BOTONES SOLO CUANDO HAY A QUIÉN VER (pasada visual
            del 16c, 2026-12-05). La pantalla ofrecía «Ver los 0
            cliente(s) perdidos»: un botón que invita a abrir una lista
            vacía, y que además arrastraba el «(s)» en vez de decirlo en
            español. La tarjeta «Recuperar perdidos», más abajo, ya dice
            «No hay clientes perdidos que recuperar»; acá alcanza con no
            ofrecer el camino. */}
        <div className="mt-3 flex flex-wrap gap-2">
          {salud.perdidos.cantidad > 0 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void abrirLista("perdidos", "Clientes sin actividad")}
            >
              {salud.perdidos.cantidad === 1
                ? "Ver el cliente perdido"
                : `Ver los ${salud.perdidos.cantidad} clientes perdidos`}
            </Button>
          )}
          {hayDeUnaSolaVisita && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void abrirLista("una-sola-visita", "Clientes de una sola visita")}
            >
              Ver los que vinieron una sola vez
            </Button>
          )}
        </div>
      </Card>

      {/* 2. LA MEZCLA Y EL PREVENTIVO. */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>De qué vive la venta</CardTitle>
          <CardDescription>
            Últimos 12 meses, por línea de negocio.
            {salud.sinCategoriaPct > 0 && ` ${salud.sinCategoriaPct} % sin línea asignada.`}
          </CardDescription>
          <ul className="mt-3 space-y-1 text-sm">
            {salud.mezcla.map((m) => (
              <li key={m.linea} className="flex items-center justify-between gap-2">
                <span className="text-text-muted">{m.linea}</span>
                <span className="flex items-center gap-2">
                  <span className="font-medium">{m.porcentaje} %</span>
                  <span className="text-xs text-text-muted">{colones(m.monto)}</span>
                </span>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardTitle>Cumplimiento preventivo</CardTitle>
          <CardDescription>
            De las vacunas y desparasitaciones que vencieron, cuántas se aplicaron.
          </CardDescription>
          {salud.cumplimientoPreventivo.porcentaje === null ? (
            <p className="mt-3 text-sm text-text-muted">
              No hay preventivos vencidos en los últimos 24 meses, así que no hay cumplimiento que
              medir.
            </p>
          ) : (
            <p className="mt-3 text-2xl font-semibold text-text">
              {salud.cumplimientoPreventivo.porcentaje} %
              <span className="ml-2 text-sm font-normal text-text-muted">
                {salud.cumplimientoPreventivo.aTiempo} a tiempo ·{" "}
                {salud.cumplimientoPreventivo.vencidasSinAplicar} vencidas sin aplicar
              </span>
            </p>
          )}
        </Card>
      </div>

      {/* 3. LAS COHORTES. */}
      {salud.cohortes.length > 0 && (
        <Card>
          <CardTitle>Los que entraron cada año, ¿siguen?</CardTitle>
          <CardDescription>
            De los clientes nuevos de cada año, qué porcentaje seguía activo después.
          </CardDescription>
          <div className="mt-3 space-y-2 text-sm">
            {salud.cohortes.map((c) => (
              <div key={c.anio} className="flex flex-wrap items-center gap-2">
                <span className="w-28 text-text-muted">
                  {c.anio} · {c.clientes} nuevo(s)
                </span>
                {c.siguenPorAnio.map((s) => (
                  <span
                    key={s.anio}
                    className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-text"
                  >
                    {s.anio}: {s.pct} %
                  </span>
                ))}
                {c.siguenPorAnio.length === 0 && (
                  <span className="text-xs text-text-muted">todavía no hay año siguiente</span>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* 4. EL POTENCIAL. */}
      <Card>
        <CardTitle>
          Cuánto podría crecer{" "}
          <QueSignifica clave="analisis.potencial" que="el potencial de crecimiento" />
        </CardTitle>
        <CardDescription>
          Sobre {colones(potencial.ventaBase)} de los últimos 12 meses. Cada palanca tiene un
          supuesto que se puede cambiar.
        </CardDescription>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-primary/30 bg-primary/5 p-3">
            <p className="text-xs uppercase tracking-wide text-text-muted">
              Realista · {potencial.realista.horizonte}
            </p>
            <p className="text-2xl font-semibold text-text">+{potencial.realista.pct} %</p>
            <p className="text-sm text-text-muted">{colones(potencial.realista.monto)} al año</p>
          </div>
          <div className="rounded-lg border border-black/5 bg-background p-3">
            <p className="text-xs uppercase tracking-wide text-text-muted">
              Maduro · {potencial.maduro.horizonte}
            </p>
            <p className="text-2xl font-semibold text-text">+{potencial.maduro.pct} %</p>
            <p className="text-sm text-text-muted">{colones(potencial.maduro.monto)} al año</p>
          </div>
        </div>

        <div className="mt-4 space-y-2">
          {potencial.palancas.map((p) => (
            <div key={p.clave} className="rounded-lg border border-black/5 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-text-primary">
                  {p.nombre}
                  {p.supuesto.propio && (
                    <Badge variant="info" className="ml-2">
                      supuesto propio
                    </Badge>
                  )}
                </p>
                <p className="text-sm font-medium text-text">
                  {colones(p.montoBajo)} – {colones(p.montoAlto)}{" "}
                  <span className="text-xs text-text-muted">
                    ({p.pctBajo} % – {p.pctAlto} %)
                  </span>
                </p>
              </div>
              <p className="mt-1 text-sm text-text-muted">{p.queHacer}</p>
              <p className="mt-1 text-xs text-text-muted">{p.comoSeCalcula}</p>
              {p.faltaDato && (
                <p className="mt-1 rounded bg-warning/10 p-2 text-xs text-text">{p.faltaDato}</p>
              )}

              {puede("clinica.configurar") &&
                (editando === p.clave ? (
                  <EditorDeSupuesto
                    valores={borrador ?? { bajo: String(p.supuesto.bajo), alto: String(p.supuesto.alto) }}
                    onCambiar={setBorrador}
                    nota={p.supuesto.nota}
                    onCancelar={cerrarEditor}
                    onGuardar={(b, a) => void guardarSupuesto(p.clave, b, a)}
                  />
                ) : (
                  <button
                    type="button"
                    className="mt-2 text-xs text-primary underline"
                    onClick={() => abrirEditor(p.clave, p.supuesto.bajo, p.supuesto.alto)}
                    title={p.supuesto.nota}
                  >
                    Supuesto: {p.supuesto.bajo} a {p.supuesto.alto} — cambiarlo
                  </button>
                ))}
            </div>
          ))}
        </div>

        {/* LOS LÍMITES, A LA VISTA. No detrás de un ícono: son parte de
            la respuesta, no una nota al pie. */}
        <div className="mt-4 rounded-lg bg-background p-3">
          <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
            Lo que hay que saber de esta estimación
          </p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-text-muted">
            {potencial.limites.map((l) => (
              <li key={l}>{l}</li>
            ))}
            {potencial.avisoDeCapacidad && (
              <li className="text-text">{potencial.avisoDeCapacidad}</li>
            )}
          </ul>
        </div>
      </Card>

      {/* EL DRILL-DOWN: cada número abre su lista. */}
      {lista && (
        <Card>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>{lista.titulo}</CardTitle>
            <Button size="sm" variant="ghost" onClick={() => setLista(null)}>
              Cerrar
            </Button>
          </div>
          <div className="mt-3 overflow-x-auto">
            <Table
              columns={Object.keys(lista.filas[0] ?? { sin: "datos" })
                .filter((c) => c !== "id")
                .map((c) => ({
                  key: c,
                  header: c.replace(/_/g, " "),
                  render: (f: Record<string, unknown>) =>
                    typeof f[c] === "number" && c.includes("venta")
                      ? colones(f[c] as number)
                      : String(f[c] ?? "—"),
                }))}
              data={lista.filas}
              rowKey={(f) => String(f.id ?? JSON.stringify(f).slice(0, 40))}
              emptyMessage="La lista está vacía."
            />
          </div>
        </Card>
      )}
    </div>
  );
}

/** El editor de un supuesto: dos números y el motivo a la vista. */
/** Los valores los sostiene la pantalla; ver el comentario de `borrador`. */
function EditorDeSupuesto({
  valores,
  onCambiar,
  nota,
  onGuardar,
  onCancelar,
}: {
  valores: { bajo: string; alto: string };
  onCambiar: (v: { bajo: string; alto: string }) => void;
  nota: string;
  onGuardar: (bajo: number, alto: number) => void;
  onCancelar: () => void;
}) {
  const b = valores.bajo;
  const a = valores.alto;
  const setB = (v: string) => onCambiar({ bajo: v, alto: a });
  const setA = (v: string) => onCambiar({ bajo: b, alto: v });
  return (
    <div className="mt-2 space-y-2 rounded-lg bg-background p-3">
      <p className="text-xs text-text-muted">{nota}</p>
      <div className="flex flex-wrap items-end gap-2">
        <Input label="Bajo" type="number" value={b} onChange={(e) => setB(e.target.value)} />
        <Input label="Alto" type="number" value={a} onChange={(e) => setA(e.target.value)} />
        <Button size="sm" onClick={() => onGuardar(Number(b), Number(a))}>
          Guardar y recalcular
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancelar}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}
