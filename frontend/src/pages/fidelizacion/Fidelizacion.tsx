import { useEffect, useState } from "react";
import { useContextoDeTabs } from "../../lib/contextoPantalla";
import { NombreDeCliente } from "../../components/crm/NombreDeCliente";
import { Link } from "react-router-dom";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  EmptyState,
  LoadingState,
  PageHeader,
  Select,
  Table,
  Tabs,
  useToast,
} from "../../components/ui";
import { KpiCard } from "../../components/ui/KpiCard";
import { QueSignifica } from "../../components/asesor/QueSignifica";
import { Modal } from "../../components/ui/Modal";
import { useCambiosSinGuardar } from "../../hooks/useCambiosSinGuardar";
import {
  AnaliticaVoz,
  Comentario,
  ConfiguracionPrograma,
  Inscripcion,
  Programa,
  ReporteNps,
  RespuestaNps,
  Tablero,
  Tema,
  fidelizacionApi,
} from "../../lib/fidelizacionApi";
import { PaquetesPestana } from "./PaquetesPestana";
import { ReferidosPestana } from "./ReferidosPestana";

// ---------------------------------------------------------------------
// FIDELIZACIÓN — prompt 15a.
//
// Seis pestañas: Programas (la configuración), Tablero, Voz del
// cliente, Encuesta, y —del 15b— Paquetes prepagados y Referidos.
//
// ---------------------------------------------------------------------
// LO QUE ESTA PANTALLA NO PUEDE DEJAR DE DECIR
// ---------------------------------------------------------------------
//
//   1. QUE LOS PROGRAMAS VIENEN APAGADOS y que encenderlos manda
//      mensajes a los clientes. No es un detalle de interfaz: es la
//      diferencia entre una herramienta y una sorpresa.
//   2. QUE LA CLASIFICACIÓN DE LA IA ES UNA PROPUESTA. La pantalla
//      muestra lo que propuso el modelo y el botón para corregirlo al
//      lado, no el valor final como si fuera un hecho.
//   3. QUE NINGUNA RESPUESTA SALE SIN REVISIÓN. El borrador aparece en
//      un cuadro editable con el aviso arriba, y el botón de enviar
//      manda LO QUE HAY EN EL CUADRO.
//   4. LAS SALVEDADES DEL TABLERO. «Regreso con bienvenida contra sin
//      ella» no es causal, y el ingreso es atribuido y no generado. Las
//      dos van visibles, no en un ícono de información.
// ---------------------------------------------------------------------

const colones = (n: number) =>
  new Intl.NumberFormat("es-CR", {
    style: "currency",
    currency: "CRC",
    maximumFractionDigits: 0,
  }).format(n);

const formatear = (valor: number | null, formato: string) => {
  if (valor === null) return "—";
  if (formato === "porcentaje") return `${Math.round(valor * 100)} %`;
  if (formato === "dinero") return colones(valor);
  if (formato === "decimal") return valor.toFixed(2);
  return String(valor);
};

// Las pestañas, UNA SOLA VEZ: las dibuja `Tabs` y las traduce el
// contexto que recibe el asesor.
//
// Los paquetes y los referidos (15b) van acá y no en una pantalla
// aparte porque son programas de fidelización: el paquete hace que el
// cliente vuelva porque ya pagó, y el referido hace que traiga a otro.
// Dos entradas de menú para lo mismo serían dos lugares donde buscar al
// mismo cliente.
const PESTANAS = [
  { clave: "programas", etiqueta: "Programas" },
  { clave: "tablero", etiqueta: "Tablero" },
  { clave: "voz", etiqueta: "Voz del cliente" },
  { clave: "encuesta", etiqueta: "Encuesta" },
  { clave: "paquetes", etiqueta: "Paquetes" },
  { clave: "referidos", etiqueta: "Referidos" },
];

export function Fidelizacion() {
  // El asesor sabe en qué pestaña está (urgente del 2026-12-01).
  useContextoDeTabs({ nombre: "Fidelización", pestanas: PESTANAS, porDefecto: "programas" });
  return (
    <div>
      {/* EL ENCABEZADO, COMPLETO COMO EL DE LAS DEMÁS PANTALLAS
          (revisión de la tarde del 2026-11-30, §1). Le faltaban el
          ícono y el módulo, que son lo que le da color y peso a la
          franja: sin ellos la banda se lee como un bloque de color con
          una línea de texto, y al lado de Inventario o Caja parece
          vacía.

          El ícono y el módulo son LOS MISMOS que la entrada del menú
          («crm»), no unos elegidos acá: si difirieran, el ícono del menú
          y el de la pantalla serían distintos para la misma cosa. */}
      <PageHeader
        titulo="Fidelización"
        subtitulo="Los programas que hacen que el cliente vuelva, lo que opinan y lo que piden: retención, paquetes prepagados y referidos."
        icono="crm"
        modulo="crm"
      />
      <div className="mt-4">
        <Tabs
          pestanas={PESTANAS}
          porDefecto="programas"
        >
          {(activa) => (
            <>
              {activa === "programas" && <Programas />}
              {activa === "tablero" && <TableroVista />}
              {activa === "voz" && <Voz />}
              {activa === "encuesta" && <Encuesta />}
              {activa === "paquetes" && <PaquetesPestana />}
              {activa === "referidos" && <ReferidosPestana />}
            </>
          )}
        </Tabs>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// 1. PROGRAMAS (§10)
// ---------------------------------------------------------------------

function Programas() {
  const toast = useToast();
  const [programas, setProgramas] = useState<Programa[]>([]);
  const [etiquetas, setEtiquetas] = useState<Record<string, string>>({});
  const [puedeConfigurar, setPuedeConfigurar] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [editando, setEditando] = useState<Programa | null>(null);
  const [corriendo, setCorriendo] = useState(false);
  const [inscripciones, setInscripciones] = useState<Inscripcion[]>([]);

  const cargar = () => {
    setCargando(true);
    Promise.all([fidelizacionApi.programas(), fidelizacionApi.inscripciones({ estado: "activa" })])
      .then(([p, i]) => {
        setProgramas(p.programas);
        setEtiquetas(p.etiquetas);
        setPuedeConfigurar(p.puedeConfigurar);
        setInscripciones(i.inscripciones);
      })
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(cargar, []);

  if (cargando) return <LoadingState />;

  const apagados = programas.filter((p) => !p.activo).length;

  return (
    <div className="space-y-4">
      {apagados > 0 ? (
        <div className="rounded-xl border border-info/30 bg-info/5 p-3 text-sm text-text-primary">
          <strong>{apagados} de {programas.length} programas están apagados.</strong> Vienen así a
          propósito: encender uno hace que el sistema empiece a escribirles a los clientes de la
          clínica. Revise los textos antes, que son editables.
        </div>
      ) : null}

      <div className="flex justify-end">
        {puedeConfigurar ? (
          <Button
            variant="secondary"
            disabled={corriendo}
            onClick={async () => {
              setCorriendo(true);
              try {
                const r = await fidelizacionApi.correr();
                toast.exito(
                  `Listo: ${r.inscritosRecuperacion} en recuperación, ${r.inscritosBienvenida} en ` +
                    `bienvenida, ${r.pasosEnviados} paso(s) enviado(s), ${r.pasosOmitidos} ` +
                    `omitido(s), ${r.encuestasPedidas} encuesta(s), ${r.escalados} escalado(s).`
                );
                cargar();
              } catch (err) {
                toast.error((err as Error).message);
              } finally {
                setCorriendo(false);
              }
            }}
          >
            {corriendo ? "Corriendo…" : "Correr ahora (sin esperar la noche)"}
          </Button>
        ) : null}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {programas.map((p) => (
          <Card key={p.tipo}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <CardTitle>{etiquetas[p.tipo] ?? p.tipo}</CardTitle>
                <CardDescription>
                  {p.configuracion.pasos.length === 0
                    ? p.tipo === "cumpleanos"
                      ? "El saludo de cumpleaños ya lo manda el sistema y no se toca. Acá solo se configura el beneficio del mes."
                      : "Sin pasos: este programa no manda mensajes, cancela."
                    : `${p.configuracion.pasos.filter((x) => x.activo).length} paso(s) activo(s).`}
                </CardDescription>
              </div>
              <Badge variant={p.activo ? "success" : "neutral"}>
                {p.activo ? "encendido" : "apagado"}
              </Badge>
            </div>
            {puedeConfigurar ? (
              <div className="mt-3">
                <Button variant="secondary" onClick={() => setEditando(p)}>
                  Configurar
                </Button>
              </div>
            ) : null}
          </Card>
        ))}
      </div>

      <Card>
        <CardTitle>Clientes en secuencia ahora</CardTitle>
        <CardDescription>
          En qué paso va cada uno. Lo mismo aparece en la bandeja del día del CRM.
        </CardDescription>
        <div className="mt-3">
          <Table<Inscripcion>
            columns={[
              {
                key: "cliente",
                header: "Cliente",
                render: (i) => (
                  <NombreDeCliente propietarioId={i.propietarioId} nombre={i.cliente} />
                ),
              },
              { key: "tipo", header: "Programa", render: (i) => etiquetas[i.tipo] ?? i.tipo },
              {
                key: "paso",
                header: "Paso",
                render: (i) => `${i.pasosHechos} de ${i.pasos}`,
              },
              {
                key: "proximoPasoEn",
                header: "Próximo",
                render: (i) => i.proximoPasoEn ?? "—",
              },
              { key: "inscritaEn", header: "Desde", render: (i) => i.inscritaEn.slice(0, 10) },
            ]}
            data={inscripciones}
            rowKey={(i) => i.id}
            emptyMessage="Ningún cliente está en una secuencia ahora."
          />
        </div>
      </Card>

      {editando ? (
        <EditarPrograma
          programa={editando}
          etiqueta={etiquetas[editando.tipo] ?? editando.tipo}
          onCerrar={() => setEditando(null)}
          onGuardado={() => {
            setEditando(null);
            cargar();
          }}
        />
      ) : null}
    </div>
  );
}

function EditarPrograma({
  programa,
  etiqueta,
  onCerrar,
  onGuardado,
}: {
  programa: Programa;
  etiqueta: string;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const toast = useToast();
  const [activo, setActivo] = useState(programa.activo);
  const [config, setConfig] = useState<ConfiguracionPrograma>(
    JSON.parse(JSON.stringify(programa.configuracion)) as ConfiguracionPrograma
  );
  const [guardando, setGuardando] = useState(false);

  const original = JSON.stringify({ activo: programa.activo, config: programa.configuracion });
  const ahora = JSON.stringify({ activo, config });

  const guardar = async () => {
    setGuardando(true);
    try {
      await fidelizacionApi.guardarPrograma(programa.tipo, { activo, configuracion: config });
      toast.exito(
        activo && !programa.activo
          ? "Programa ENCENDIDO. Desde esta noche empieza a escribirles a los clientes que correspondan."
          : "Guardado."
      );
      onGuardado();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGuardando(false);
    }
  };

  // Los campos de este modal ESCRIBEN, así que el aviso al salir es
  // obligatorio (guía §4.7). Lo que se perdería no es un filtro: son
  // los textos que la clínica le escribe a sus clientes.
  const { dialogo } = useCambiosSinGuardar({
    hayCambios: original !== ahora,
    onGuardar: guardar,
    queSePierde: `la configuración de «${etiqueta}»`,
  });

  return (
    <Modal open onClose={onCerrar} title={etiqueta}>
      {dialogo}
      <div className="space-y-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} />
          <span className="font-semibold text-text-primary">Programa encendido</span>
        </label>
        {activo && !programa.activo ? (
          <p className="rounded-lg border border-warning/30 bg-warning/5 p-2 text-xs text-text-primary">
            Al encenderlo, el sistema va a empezar a escribirles a los clientes que cumplan la
            condición. Revise los textos de abajo primero.
          </p>
        ) : null}

        {config.pasos.map((paso, i) => (
          <div key={i} className="rounded-lg border border-black/5 bg-background p-3">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={paso.activo}
                  onChange={(e) => {
                    const pasos = [...config.pasos];
                    pasos[i] = { ...paso, activo: e.target.checked };
                    setConfig({ ...config, pasos });
                  }}
                />
                Paso {i + 1} ({paso.accion === "tarea" ? "llamada" : "mensaje"})
              </label>
              <label className="flex items-center gap-2 text-sm">
                <span className="text-text-muted">Día</span>
                <input
                  type="number"
                  value={paso.dia}
                  onChange={(e) => {
                    const pasos = [...config.pasos];
                    pasos[i] = { ...paso, dia: Number(e.target.value) };
                    setConfig({ ...config, pasos });
                  }}
                  className="w-16 rounded-lg border border-black/10 bg-surface px-2 py-1 text-sm"
                />
              </label>
            </div>
            {paso.asunto !== undefined ? (
              <input
                type="text"
                value={paso.asunto ?? ""}
                placeholder="Asunto"
                onChange={(e) => {
                  const pasos = [...config.pasos];
                  pasos[i] = { ...paso, asunto: e.target.value };
                  setConfig({ ...config, pasos });
                }}
                className="mt-2 w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
              />
            ) : null}
            <textarea
              rows={3}
              value={paso.plantilla}
              onChange={(e) => {
                const pasos = [...config.pasos];
                pasos[i] = { ...paso, plantilla: e.target.value };
                setConfig({ ...config, pasos });
              }}
              className="mt-2 w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
            />
            {paso.guion !== undefined ? (
              <textarea
                rows={3}
                value={paso.guion ?? ""}
                placeholder="Guion sugerido para la llamada"
                onChange={(e) => {
                  const pasos = [...config.pasos];
                  pasos[i] = { ...paso, guion: e.target.value };
                  setConfig({ ...config, pasos });
                }}
                className="mt-2 w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
              />
            ) : null}
          </div>
        ))}

        <p className="text-xs text-text-muted">
          Variables: <code>{"{{cliente}}"}</code> <code>{"{{mascota}}"}</code>{" "}
          <code>{"{{clinica}}"}</code> <code>{"{{enlace}}"}</code>. Lo que no se pueda resolver se
          borra del mensaje en vez de quedar crudo.
        </p>

        {config.beneficio ? (
          <div className="rounded-lg border border-black/5 bg-background p-3">
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={config.beneficio.activo}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    beneficio: { ...config.beneficio!, activo: e.target.checked },
                  })
                }
              />
              Incluir un beneficio
            </label>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <input
                type="number"
                value={config.beneficio.porcentaje ?? ""}
                placeholder="%"
                onChange={(e) =>
                  setConfig({
                    ...config,
                    beneficio: { ...config.beneficio!, porcentaje: Number(e.target.value) },
                  })
                }
                className="rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={config.beneficio.descripcion ?? ""}
                placeholder="Qué se ofrece"
                onChange={(e) =>
                  setConfig({
                    ...config,
                    beneficio: { ...config.beneficio!, descripcion: e.target.value },
                  })
                }
                className="sm:col-span-2 rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
              />
            </div>
            <p className="mt-2 text-xs text-text-muted">
              No puede pasar el tope de descuento de la clínica.
            </p>
          </div>
        ) : null}

        {config.condolencia ? (
          <div className="rounded-lg border border-black/5 bg-background p-3">
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={config.condolencia.activa}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    condolencia: { ...config.condolencia!, activa: e.target.checked },
                  })
                }
              />
              Enviar un mensaje de condolencia
            </label>
            <p className="mt-1 text-xs text-text-muted">
              Un solo mensaje, con el texto aprobado de antemano, al día siguiente. No lleva ningún
              botón ni ninguna oferta.
            </p>
            <textarea
              rows={3}
              value={config.condolencia.plantilla}
              onChange={(e) =>
                setConfig({
                  ...config,
                  condolencia: { ...config.condolencia!, plantilla: e.target.value },
                })
              }
              className="mt-2 w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
            />
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={config.condolencia.tarjeta}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    condolencia: { ...config.condolencia!, tarjeta: e.target.checked },
                  })
                }
              />
              Y crear una tarea para enviar una tarjeta firmada
            </label>
          </div>
        ) : null}

        {config.enlaceResenas !== undefined ? (
          <label className="block text-sm">
            <span className="font-semibold text-text-primary">Enlace de reseñas de Google</span>
            <input
              type="url"
              value={config.enlaceResenas ?? ""}
              placeholder="https://g.page/…"
              onChange={(e) => setConfig({ ...config, enlaceResenas: e.target.value })}
              className="mt-1 w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
            />
            <span className="mt-1 block text-xs text-text-muted">
              Se le ofrece a <strong>todo</strong> el que responda, sea cual sea la nota. Filtrar
              por puntaje antes de pedir la reseña está prohibido por Google y puede costar el
              perfil de la clínica. Sin enlace, se agradece y nada más: un botón que no lleva a
              ningún lado es peor que no tener botón.
            </span>
          </label>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onCerrar}>
            Cancelar
          </Button>
          <Button disabled={guardando} onClick={guardar}>
            {guardando ? "Guardando…" : "Guardar"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------
// 2. TABLERO (§9)
// ---------------------------------------------------------------------

function TableroVista() {
  const toast = useToast();
  const [t, setT] = useState<Tablero | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    fidelizacionApi
      .tablero()
      .then(setT)
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (cargando) return <LoadingState />;
  if (!t) return <EmptyState titulo="No se pudo cargar el tablero." />;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* LA MÉTRICA ES LA CLAVE DEL BACKEND (§1 de la revisión de la
            noche del 2026-11-30). Lo que había era
            `metrica={clave.includes("ingreso") ? "ingresos" : "atenciones"}`:
            ocho métricas distintas compartían el color de «atenciones» y
            el tablero salía casi entero del mismo azul. Las claves están
            en `COLOR_METRICA` con un color elegido cada una, así que la
            pantalla no decide nada —solo dice qué mide cada tarjeta—.

            Y LAS QUE PIDEN ATENCIÓN GANAN: una tarea de detractor vencida
            es roja aunque su métrica tenga color propio. */}
        {t.metricas.slice(0, 9).map((m) => (
          <KpiCard
            key={m.clave}
            titulo={m.nombre}
            valor={formatear(m.valor, m.formato)}
            detalle={m.salvedad ? "Vea la salvedad abajo" : undefined}
            metrica={m.clave}
            estado={
              m.clave === "detractores_vencidas" && (m.valor ?? 0) > 0 ? "error" : undefined
            }
          />
        ))}
      </div>

      <Card>
        <CardTitle>
          Qué significa cada número{" "}
          <QueSignifica clave="fidelizacion.nps" que="el NPS" />
        </CardTitle>
        <CardDescription>
          Las definiciones van a la vista y no detrás de un ícono: el riesgo de este tablero no es
          que un número esté mal, es que signifique algo distinto de lo que usted cree.
        </CardDescription>
        <div className="mt-3">
          <Table<Tablero["metricas"][number]>
            columns={[
              { key: "nombre", header: "Métrica", render: (m) => m.nombre },
              {
                key: "valor",
                header: "Valor",
                render: (m) => formatear(m.valor, m.formato),
              },
              { key: "definicion", header: "Qué cuenta", render: (m) => m.definicion },
              {
                key: "salvedad",
                header: "Salvedad",
                render: (m) =>
                  m.salvedad ? (
                    <span className="text-warning">{m.salvedad}</span>
                  ) : (
                    <span className="text-text-muted">—</span>
                  ),
              },
            ]}
            data={t.metricas}
            rowKey={(m) => m.clave}
            emptyMessage="Sin métricas."
          />
        </div>
      </Card>

      <Card>
        <CardTitle>Por programa</CardTitle>
        <div className="mt-3">
          <Table<Tablero["programas"][number]>
            columns={[
              { key: "tipo", header: "Programa", render: (x) => x.tipo },
              { key: "activas", header: "Activas", render: (x) => String(x.activas) },
              { key: "convertidas", header: "Convertidas", render: (x) => String(x.convertidas) },
              { key: "cortadas", header: "Cortadas", render: (x) => String(x.cortadas) },
              {
                key: "ingresoAtribuido",
                header: "Ingreso atribuido",
                render: (x) => colones(x.ingresoAtribuido),
              },
              {
                key: "costoBeneficios",
                header: "Costo de beneficios",
                // YA SE MIDE (revisión de la tarde del 2026-11-30): es
                // lo que la caja descontó al aplicar los beneficios de
                // este programa.
                //
                // NULL SIGUE SIENDO POSIBLE y no es cero: cuando el
                // programa no tiene beneficio configurado, «₡0» diría
                // «ofrecimos algo y no costó nada», y lo que pasa es que
                // no se ofrece nada.
                render: (x) =>
                  x.costoBeneficios === null ? (
                    <span
                      className="text-text-muted"
                      title="Este programa no otorga beneficio: no hay costo que medir. Se configura en Programas."
                    >
                      sin beneficio
                    </span>
                  ) : (
                    colones(x.costoBeneficios)
                  ),
              },
            ]}
            data={t.programas}
            rowKey={(x) => x.tipo}
            emptyMessage="Ningún programa tuvo inscripciones en el período."
          />
        </div>
      </Card>

      <Card>
        <CardTitle>Tareas de detractores</CardTitle>
        <CardDescription>{t.detractores.lectura}</CardDescription>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------
// 3. VOZ DEL CLIENTE (§8c)
// ---------------------------------------------------------------------

function Voz() {
  const toast = useToast();
  const [comentarios, setComentarios] = useState<Comentario[]>([]);
  const [temas, setTemas] = useState<Tema[]>([]);
  const [ocultando, setOcultando] = useState(false);
  const [analitica, setAnalitica] = useState<AnaliticaVoz | null>(null);
  const [cargando, setCargando] = useState(true);
  const [estado, setEstado] = useState("");
  const [abierto, setAbierto] = useState<Comentario | null>(null);

  const cargar = () => {
    setCargando(true);
    Promise.all([
      fidelizacionApi.voz(estado ? { estado } : {}),
      fidelizacionApi.analitica(),
    ])
      .then(([v, a]) => {
        setComentarios(v.comentarios);
        setTemas(v.temas);
        setOcultando(v.ocultandoPropios);
        setAnalitica(a);
      })
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(cargar, [estado]);

  if (cargando) return <LoadingState />;

  const criticos = comentarios.filter((c) => c.iaCritico && c.estado !== "cerrado");
  const vencidos = comentarios.filter((c) => c.vencido);

  return (
    <div className="space-y-4">
      {criticos.length > 0 ? (
        <div className="rounded-xl border border-error/40 bg-error/5 p-3 text-sm text-text-primary">
          <strong>{criticos.length} comentario(s) marcado(s) como críticos.</strong> Los marcó la
          IA porque mencionan un posible error clínico, maltrato, un problema de seguridad o una
          amenaza de reclamo. <strong>Puede equivocarse</strong>: léalos y corrija la clasificación
          si no corresponde.
        </div>
      ) : null}

      {vencidos.length > 0 ? (
        <div className="rounded-xl border border-warning/30 bg-warning/5 p-3 text-sm text-text-primary">
          <strong>{vencidos.length} fuera de plazo.</strong> Un buzón que nadie contesta deja de
          recibir comentarios.
        </div>
      ) : null}

      {ocultando ? (
        <div className="rounded-xl border border-info/30 bg-info/5 p-3 text-sm text-text-primary">
          No se le muestran los comentarios que mencionan su atención. Es la regla: un médico no ve
          los comentarios sobre sí mismo, salvo que la dirección lo habilite.
        </div>
      ) : null}

      {analitica ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard titulo="Comentarios" valor={String(analitica.total)} metrica="citas" />
            <KpiCard
              titulo="Atendidos en plazo"
              valor={
                analitica.buzon.porcentajeEnPlazo === null
                  ? "—"
                  : `${analitica.buzon.porcentajeEnPlazo} %`
              }
              metrica="atenciones"
            />
            <KpiCard
              titulo="Sin atender"
              valor={String(analitica.buzon.sinAtender)}
              metrica="saldo"
              valorEstado={analitica.buzon.sinAtender > 0 ? "aviso" : undefined}
            />
            <KpiCard
              titulo="Críticos"
              valor={String(analitica.criticos)}
              metrica="cargos_fugados"
            />
          </div>

          <Card>
            <CardTitle>
              Temas recurrentes{" "}
              <QueSignifica clave="fidelizacion.voz" que="la voz del cliente" />
            </CardTitle>
            <CardDescription>
              Comparado con el período anterior. «14 comentarios de espera» no dice nada; «14, el
              doble que el mes pasado» es una decisión.
            </CardDescription>
            <div className="mt-3">
              <Table<AnaliticaVoz["porTema"][number]>
                columns={[
                  { key: "tema", header: "Tema", render: (x) => x.tema },
                  { key: "menciones", header: "Ahora", render: (x) => String(x.menciones) },
                  {
                    key: "mencionesAnterior",
                    header: "Antes",
                    render: (x) => String(x.mencionesAnterior),
                  },
                  { key: "lectura", header: "Qué cambió", render: (x) => x.lectura },
                  {
                    key: "ejemplos",
                    header: "Ejemplos reales",
                    render: (x) => (
                      <ul className="list-disc pl-4 text-xs text-text-muted">
                        {x.ejemplos.map((e, i) => (
                          <li key={i}>«{e}»</li>
                        ))}
                      </ul>
                    ),
                  },
                ]}
                data={analitica.porTema}
                rowKey={(x) => x.tema}
                emptyMessage="Ningún comentario en el período."
              />
            </div>
          </Card>

          {/* EL CRUCE CONTRA LOS DATOS (§8c). Va justo debajo de los
              temas porque es la pregunta que sigue: «¿y esto es un
              problema de la clínica o fueron catorce personas con mala
              suerte el mismo sábado?».

              SE MUESTRA TAMBIÉN LO QUE NO APOYA LA QUEJA. Un cruce que
              solo mostrara las confirmaciones sería un buscador de
              razones para lo que ya se creía: saber que la agenda NO
              estuvo saturada ahorra la semana que alguien iba a pasar
              moviendo horarios. */}
          {analitica.cruce.length > 0 && (
            <Card>
              <CardTitle>Lo que dicen los datos</CardTitle>
              <CardDescription>
                Cada tema contra el dato que lo confirma o lo descarta: la ocupación real de la
                agenda, el ticket promedio y el volumen del médico mencionado.
              </CardDescription>
              <ul className="mt-3 space-y-2">
                {analitica.cruce.map((c, i) => (
                  <li
                    key={i}
                    className={[
                      "rounded-lg border p-3 text-sm",
                      c.apoya === true
                        ? "border-error/30 bg-error/5"
                        : c.apoya === false
                          ? "border-success/30 bg-success/5"
                          : "border-black/10 bg-background",
                    ].join(" ")}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-text-primary">{c.tema}</strong>
                      <Badge
                        variant={
                          c.apoya === true ? "error" : c.apoya === false ? "success" : "neutral"
                        }
                      >
                        {c.apoya === true
                          ? "los datos lo confirman"
                          : c.apoya === false
                            ? "los datos no lo explican"
                            : "falta el dato"}
                      </Badge>
                    </div>
                    <p className="mt-1 text-text-primary">{c.lectura}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      ) : null}

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold text-text-primary">Estado</span>
          <Select
            value={estado}
            onChange={(e) => setEstado(e.target.value)}
            options={[
              { value: "", label: "Todos" },
              { value: "nuevo", label: "Nuevos" },
              { value: "asignado", label: "Asignados" },
              { value: "respondido", label: "Respondidos" },
              { value: "cerrado", label: "Cerrados" },
            ]}
          />
        </label>
      </div>

      <Table<Comentario>
        columns={[
          {
            key: "texto",
            header: "Lo que dijo",
            render: (c) => (
              <button
                type="button"
                className="text-left text-primary hover:underline"
                onClick={() => setAbierto(c)}
              >
                {c.texto.slice(0, 120)}
                {c.texto.length > 120 ? "…" : ""}
              </button>
            ),
          },
          { key: "cliente", header: "Cliente", render: (c) => c.cliente ?? "—" },
          {
            key: "tema",
            header: "Tema",
            // SE MUESTRA LO QUE PROPUSO LA IA cuando nadie lo corrigió,
            // y se dice que fue la IA: un tema presentado como hecho es
            // un tema que nadie va a revisar.
            render: (c) =>
              c.corregida ? (
                <span>{c.tema ?? "—"}</span>
              ) : (
                <span className="text-text-muted" title="Lo propuso la IA; nadie lo confirmó">
                  {c.tema ?? c.iaTema ?? "sin clasificar"} (IA)
                </span>
              ),
          },
          {
            key: "tipo",
            header: "Tipo",
            render: (c) => {
              const t = c.tipo ?? c.iaTipo;
              return t ? (
                <Badge
                  variant={
                    t === "felicitacion" ? "success" : t === "queja" ? "warning" : "neutral"
                  }
                >
                  {t}
                </Badge>
              ) : null;
            },
          },
          {
            key: "estado",
            header: "Estado",
            render: (c) =>
              c.iaCritico && c.estado !== "cerrado" ? (
                <Badge variant="error">crítico</Badge>
              ) : c.vencido ? (
                <Badge variant="warning">fuera de plazo</Badge>
              ) : (
                <Badge variant="neutral">{c.estado}</Badge>
              ),
          },
          { key: "responsable", header: "Responsable", render: (c) => c.responsable ?? "sin asignar" },
        ]}
        data={comentarios}
        rowKey={(c) => c.id}
        emptyMessage="Ningún comentario todavía."
      />

      {abierto ? (
        <DetalleComentario
          comentario={abierto}
          temas={temas}
          onCerrar={() => setAbierto(null)}
          onCambio={() => {
            setAbierto(null);
            cargar();
          }}
        />
      ) : null}
    </div>
  );
}

function DetalleComentario({
  comentario,
  temas,
  onCerrar,
  onCambio,
}: {
  comentario: Comentario;
  temas: Tema[];
  onCerrar: () => void;
  onCambio: () => void;
}) {
  const toast = useToast();
  const [texto, setTexto] = useState(comentario.respuestaBorrador ?? "");
  const [temaId, setTemaId] = useState(comentario.temaId ?? "");
  const [tipo, setTipo] = useState(comentario.tipo ?? comentario.iaTipo ?? "");
  const [trabajando, setTrabajando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  return (
    <Modal open onClose={onCerrar} title="Comentario de un cliente">
      <div className="space-y-4">
        <div className="rounded-lg border border-black/5 bg-background p-3">
          <p className="text-sm text-text-primary">«{comentario.texto}»</p>
          <p className="mt-2 text-xs text-text-muted">
            {comentario.cliente ?? "Cliente"}
            {comentario.paciente ? ` · ${comentario.paciente}` : ""} ·{" "}
            {comentario.creadoEn.slice(0, 10)} · por {comentario.canal} ·{" "}
            {comentario.origen === "nps"
              ? "desde la encuesta"
              : comentario.origen === "calificacion"
                ? "desde la calificación de la visita"
                : "sugerencia espontánea"}
          </p>
        </div>

        {comentario.iaCritico ? (
          <div className="rounded-lg border border-error/40 bg-error/5 p-3 text-sm">
            <strong>Marcado como crítico por la IA.</strong>{" "}
            {comentario.iaCriticoMotivo ?? ""} <br />
            <span className="text-text-muted">
              Puede equivocarse. Si no corresponde, corrija la clasificación abajo.
            </span>
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="font-semibold text-text-primary">Tema</span>
            <Select
              value={temaId}
              onChange={(e) => setTemaId(e.target.value)}
              options={[
                { value: "", label: comentario.iaTema ? `${comentario.iaTema} (IA)` : "Sin tema" },
                ...temas.map((t) => ({ value: t.id, label: t.etiqueta })),
              ]}
            />
          </label>
          <label className="block text-sm">
            <span className="font-semibold text-text-primary">Tipo</span>
            <Select
              value={tipo}
              onChange={(e) => setTipo(e.target.value)}
              options={[
                { value: "", label: "Sin definir" },
                { value: "queja", label: "Queja" },
                { value: "sugerencia", label: "Sugerencia" },
                { value: "felicitacion", label: "Felicitación" },
              ]}
            />
          </label>
        </div>
        <Button
          variant="secondary"
          disabled={trabajando}
          onClick={async () => {
            setTrabajando(true);
            try {
              await fidelizacionApi.corregir(comentario.id, {
                temaId: temaId || undefined,
                tipo: tipo || undefined,
              });
              toast.exito("Clasificación corregida. Queda guardado que la corrigió usted.");
              onCambio();
            } catch (err) {
              toast.error((err as Error).message);
            } finally {
              setTrabajando(false);
            }
          }}
        >
          Corregir la clasificación
        </Button>

        {comentario.respuesta ? (
          <div className="rounded-lg border border-exito/30 bg-exito/5 p-3 text-sm">
            <strong>Ya respondido</strong> por {comentario.respondidoPor ?? "alguien"} el{" "}
            {comentario.respondidoEn?.slice(0, 10)}: «{comentario.respuesta}»
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                disabled={trabajando}
                onClick={async () => {
                  setTrabajando(true);
                  try {
                    const r = await fidelizacionApi.borrador(comentario.id);
                    setTexto(r.borrador);
                    setAviso(r.aviso);
                  } catch (err) {
                    toast.error((err as Error).message);
                  } finally {
                    setTrabajando(false);
                  }
                }}
              >
                Redactar un borrador con IA
              </Button>
            </div>

            {aviso ? (
              <p className="rounded-lg border border-warning/30 bg-warning/5 p-2 text-xs text-text-primary">
                {aviso}
              </p>
            ) : null}

            <label className="block text-sm">
              <span className="font-semibold text-text-primary">La respuesta</span>
              <textarea
                rows={5}
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                className="mt-1 w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
              />
              <span className="mt-1 block text-xs text-text-muted">
                Se manda <strong>lo que está en este cuadro</strong>. Ninguna respuesta sale sin
                que una persona la haya leído.
              </span>
            </label>

            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                disabled={trabajando}
                onClick={async () => {
                  setTrabajando(true);
                  try {
                    await fidelizacionApi.cerrarComentario(
                      comentario.id,
                      "No requiere respuesta"
                    );
                    toast.exito("Cerrado.");
                    onCambio();
                  } catch (err) {
                    toast.error((err as Error).message);
                  } finally {
                    setTrabajando(false);
                  }
                }}
              >
                No requiere respuesta
              </Button>
              <Button
                disabled={trabajando || texto.trim().length < 10}
                onClick={async () => {
                  setTrabajando(true);
                  try {
                    await fidelizacionApi.responder(comentario.id, texto);
                    toast.exito("Respondido.");
                    onCambio();
                  } catch (err) {
                    toast.error((err as Error).message);
                  } finally {
                    setTrabajando(false);
                  }
                }}
              >
                Enviar la respuesta
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------
// 4. ENCUESTA (§7 y §8b)
// ---------------------------------------------------------------------

function Encuesta() {
  const toast = useToast();
  const [reporte, setReporte] = useState<ReporteNps | null>(null);
  const [respuestas, setRespuestas] = useState<RespuestaNps[]>([]);
  const [satisfaccion, setSatisfaccion] = useState<Awaited<
    ReturnType<typeof fidelizacionApi.satisfaccion>
  > | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    Promise.all([fidelizacionApi.nps(), fidelizacionApi.satisfaccion()])
      .then(([n, s]) => {
        setReporte(n.reporte);
        setRespuestas(n.respuestas);
        setSatisfaccion(s);
      })
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (cargando) return <LoadingState />;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-info/30 bg-info/5 p-3 text-sm text-text-primary">
        <strong>Dos preguntas distintas.</strong> El <strong>NPS</strong> mide la lealtad a la
        clínica —«¿la recomendaría?»— y se pregunta como máximo cada 90 días. La{" "}
        <strong>calificación</strong> mide cada visita y se pregunta siempre. El NPS es el
        porcentaje de promotores menos el de detractores, no el promedio de los puntajes.
      </div>

      {reporte ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              titulo="NPS"
              valor={reporte.nps === null ? "sin respuestas" : String(reporte.nps)}
              metrica="retencion"
            />
            <KpiCard titulo="Promotores" valor={String(reporte.promotores)} metrica="atenciones" />
            <KpiCard
              titulo="Detractores"
              valor={String(reporte.detractores)}
              metrica="cargos_fugados"
            />
            <KpiCard
              titulo="Tasa de respuesta"
              valor={
                reporte.tasaRespuesta === null
                  ? "—"
                  : `${Math.round(reporte.tasaRespuesta * 100)} %`
              }
              metrica="citas"
            />
          </div>
          <Card>
            <CardDescription>{reporte.lectura}</CardDescription>
          </Card>
        </>
      ) : null}

      {satisfaccion ? (
        <Card>
          <CardTitle>Satisfacción por visita</CardTitle>
          <CardDescription>{satisfaccion.reporte.lectura}</CardDescription>
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            <div>
              <p className="text-sm font-semibold text-text-primary">Por médico</p>
              <Table<(typeof satisfaccion.reporte.porMedico)[number]>
                columns={[
                  { key: "medico", header: "Médico", render: (x) => x.medico },
                  { key: "promedio", header: "Promedio", render: (x) => x.promedio.toFixed(2) },
                  { key: "respuestas", header: "Respuestas", render: (x) => String(x.respuestas) },
                ]}
                data={satisfaccion.reporte.porMedico}
                rowKey={(x) => x.medico}
                emptyMessage="Sin calificaciones."
              />
            </div>
            <div>
              <p className="text-sm font-semibold text-text-primary">Por servicio</p>
              <Table<(typeof satisfaccion.reporte.porServicio)[number]>
                columns={[
                  { key: "servicio", header: "Servicio", render: (x) => x.servicio },
                  { key: "promedio", header: "Promedio", render: (x) => x.promedio.toFixed(2) },
                  { key: "respuestas", header: "Respuestas", render: (x) => String(x.respuestas) },
                ]}
                data={satisfaccion.reporte.porServicio}
                rowKey={(x) => x.servicio}
                emptyMessage="Sin calificaciones."
              />
            </div>
          </div>
        </Card>
      ) : null}

      <Card>
        <CardTitle>Las respuestas</CardTitle>
        <div className="mt-3">
          <Table<RespuestaNps>
            columns={[
              {
                key: "cliente",
                header: "Cliente",
                render: (r) => (
                  <NombreDeCliente propietarioId={r.propietarioId} nombre={r.cliente} />
                ),
              },
              { key: "puntaje", header: "Puntaje", render: (r) => String(r.puntaje ?? "—") },
              {
                key: "clasificacion",
                header: "",
                render: (r) => (
                  <Badge
                    variant={
                      r.clasificacion === "promotor"
                        ? "success"
                        : r.clasificacion === "detractor"
                          ? "error"
                          : "neutral"
                    }
                  >
                    {r.clasificacion ?? "—"}
                  </Badge>
                ),
              },
              { key: "comentario", header: "Qué dijo", render: (r) => r.comentario ?? "—" },
              { key: "medico", header: "Médico", render: (r) => r.medico ?? "—" },
              {
                key: "tareaEstado",
                header: "Tarea",
                render: (r) =>
                  r.tareaId ? (
                    <Badge variant={r.tareaEstado === "hecha" ? "success" : "warning"}>
                      {r.tareaEstado ?? "abierta"}
                    </Badge>
                  ) : (
                    <span className="text-text-muted">—</span>
                  ),
              },
            ]}
            data={respuestas}
            rowKey={(r) => r.id}
            emptyMessage="Nadie contestó todavía."
          />
        </div>
      </Card>
    </div>
  );
}
