import { useEffect, useState } from "react";
import { useContextoDeTabs } from "../../lib/contextoPantalla";
import { useAuth } from "../../hooks/useAuth";
import { alCambiarIniciativas } from "../../lib/asesorApi";
import { fechaHoyEnZona, formatearFechaCorta } from "../../lib/formatFecha";
import { NombreDeCliente } from "../../components/crm/NombreDeCliente";
import { PorRecuperarPanel } from "../../components/crm/PorRecuperarPanel";
import { SegmentoAbierto } from "../../components/crm/SegmentoAbierto";
import { ArmadorDeSegmento } from "../../components/crm/ArmadorDeSegmento";
import { SegmentoLimpiezaDental } from "../../components/crm/SegmentoLimpiezaDental";
import { QueSignifica } from "../../components/asesor/QueSignifica";
import {
  AccionesDeOportunidad,
  BarraDeSeleccion,
  EtiquetaDeEstado,
} from "../../components/crm/AccionesDeOportunidad";
import { PersonaDeLaClinica, clinicaApi } from "../../lib/clinicaApi";
import { colones } from "../../lib/colones";
import { ETIQUETA_ORIGEN } from "../../lib/crmGestionApi";
import type { ReglaDeAprobacion } from "../../lib/crmGestionApi";
import { CalendarioDePicos } from "../../components/crm/CalendarioDePicos";
import { Link, useSearchParams } from "react-router-dom";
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
import { KpiCard, REJILLA_DE_TARJETAS } from "../../components/ui/KpiCard";
import { Modal } from "../../components/ui/Modal";
import {
  Bandeja,
  Campana,
  ClientePorRecuperar,
  Medicion,
  Oportunidad,
  Previsualizacion,
  Regla,
  Segmento,
  Tarea,
  crmGestionApi,
} from "../../lib/crmGestionApi";
import { ETIQUETA_LINEA_NEGOCIO, LineaNegocio } from "../../lib/paletaDatos";
import { BandejaWhatsApp } from "./BandejaWhatsApp";
import { etiquetaDeLinea } from "../../lib/paletaDatos";

// ---------------------------------------------------------------------
// CRM — prompt 14.
//
// Cuatro pestañas: Hoy (la bandeja), Oportunidades, Segmentos y
// Campañas. Detrás de `crm.ver`.
//
// ---------------------------------------------------------------------
// LO QUE ESTA PANTALLA NO PUEDE DEJAR DE DECIR
// ---------------------------------------------------------------------
//
//   1. QUE EL WHATSAPP ES SIMULADO, mientras lo sea (§5). Un «enviado»
//      que no salió a ningún lado es la clase de cosa que se descubre
//      tarde y mal.
//   2. CUÁNTOS NO SE PUEDEN CONTACTAR Y POR QUÉ, antes de aprobar una
//      campaña. Con el detalle por motivo, que es lo que permite
//      arreglar la causa.
//   3. QUE UNA DIFERENCIA SOBRE POCOS CLIENTES NO ES CONCLUYENTE. Es la
//      misma regla del 13, y acá se aplica al grupo de control.
//   4. QUE «ENTREGADO» Y «LEÍDO» NO SE SABEN con el proveedor simulado.
//      Un 0 se lee como «nadie lo abrió»; «no se sabe» es la verdad.
// ---------------------------------------------------------------------

const etiquetaLinea = (l: string) => etiquetaDeLinea(l);

function AvisoSimulado({ simulado }: { simulado: boolean }) {
  if (!simulado) return null;
  return (
    <div className="rounded-xl border border-warning/30 bg-warning/5 p-3 text-sm text-text-primary">
      <strong>El WhatsApp está simulado.</strong> Los mensajes se registran, cambian de estado y
      aparecen en la línea de tiempo del cliente exactamente como lo harían con el proveedor real,
      pero <strong>no salen</strong> a ningún teléfono. Conectar Converza es agregar el proveedor
      real detrás de la misma interfaz; hasta entonces, acá dice «simulado».
    </div>
  );
}

// Las pestañas, UNA SOLA VEZ: las dibuja `Tabs` y las traduce el
// contexto que recibe el asesor.
const PESTANAS = [
  { clave: "hoy", etiqueta: "Hoy" },
  // LA BANDEJA DE WHATSAPP (prompt 20) VA SEGUNDA, pegada a «Hoy»:
  // despachar los mensajes del día es lo primero que hace recepción al
  // abrir la mañana, antes de las oportunidades.
  { clave: "whatsapp", etiqueta: "WhatsApp" },
  { clave: "oportunidades", etiqueta: "Oportunidades" },
  // VA ANTES DE SEGMENTOS porque es trabajo del día, como «Hoy» y
  // «Oportunidades»: una lista de gente a la que llamar. Segmentos y
  // campañas son herramientas, y van después.
  { clave: "por-recuperar", etiqueta: "Por recuperar" },
  { clave: "segmentos", etiqueta: "Segmentos" },
  { clave: "campanas", etiqueta: "Campañas" },
];

export function Crm() {
  // El asesor sabe en qué pestaña está (urgente del 2026-12-01).
  useContextoDeTabs({ nombre: "CRM", pestanas: PESTANAS, porDefecto: "hoy" });
  return (
    <div>
      <PageHeader
        titulo="CRM"
        subtitulo="A quién contactar hoy y por qué, los segmentos vivos y las campañas con su resultado."
      />
      <div className="mt-4">
        <Tabs
          pestanas={PESTANAS}
          porDefecto="hoy"
        >
          {(activa) => (
            <>
              {activa === "hoy" && <Hoy />}
              {activa === "whatsapp" && <BandejaWhatsApp />}
              {activa === "oportunidades" && <Oportunidades />}
              {activa === "por-recuperar" && <PorRecuperarPanel />}
              {activa === "segmentos" && <Segmentos />}
              {activa === "campanas" && <Campanas />}
            </>
          )}
        </Tabs>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// 1. HOY — LA BANDEJA (§7)
// ---------------------------------------------------------------------

function Hoy() {
  const toast = useToast();
  const [b, setB] = useState<Bandeja | null>(null);
  const [cargando, setCargando] = useState(true);
  const [descartando, setDescartando] = useState<Oportunidad | null>(null);
  const [motivo, setMotivo] = useState("");

  const cargar = () => {
    setCargando(true);
    crmGestionApi
      .hoy()
      .then(setB)
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(cargar, []);

  // LA CAMPAÑA NACE CON LA INICIATIVA (defecto del 2026-11-30): cuando
  // el asesor ejecuta «crear campaña», esta lista tiene que mostrarla
  // sin que nadie recargue. Es el mismo aviso que escucha la pantalla de
  // Iniciativas.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => alCambiarIniciativas(cargar), []);

  if (cargando) return <LoadingState />;
  if (!b) return <EmptyState titulo="No se pudo cargar la bandeja." />;

  return (
    <div className="space-y-4">
      <AvisoSimulado simulado={b.simulado} />

      <div className={REJILLA_DE_TARJETAS}>
        <KpiCard titulo="Para hoy" valor={String(b.hoy.pendientesParaManana)} metrica="citas" />
        <KpiCard titulo="Tareas cerradas hoy" valor={String(b.hoy.tareasCerradas)} metrica="atenciones" />
        <KpiCard
          titulo="Contactadas hoy"
          valor={String(b.hoy.oportunidadesContactadas)}
          metrica="clientes_nuevos"
        />
        <KpiCard
          titulo="Convertidas hoy"
          valor={String(b.hoy.oportunidadesConvertidas)}
          metrica="ingresos"
        />
      </div>

      <div className="rounded-xl border border-info/30 bg-info/5 p-3 text-sm text-text-primary">
        {b.lectura}
      </div>

      <Card>
        <CardTitle>
          Oportunidades{" "}
          <QueSignifica clave="crm.bandeja" que="la bandeja del día" />
        </CardTitle>
        <CardDescription>
          Una por cliente: la de mayor valor. Si el cliente tiene otras, se ven en su ficha. Cinco
          mensajes en una semana y deja de leer el sexto.
        </CardDescription>
        <div className="mt-3">
          <Table<Oportunidad>
            columns={[
              {
                key: "cliente",
                header: "Cliente",
                render: (o) => (
                  <NombreDeCliente
                    propietarioId={o.propietarioId}
                    nombre={o.cliente}
                    onGuardado={cargar}
                  />
                ),
              },
              { key: "titulo", header: "Por qué", render: (o) => o.titulo },
              {
                key: "origen",
                header: "Origen",
                render: (o) => <Badge variant="neutral">{ETIQUETA_ORIGEN[o.origen] ?? o.origen}</Badge>,
              },
              {
                key: "valorEstimado",
                header: "Valor",
                render: (o) =>
                  o.valorEstimado !== null ? (
                    colones(o.valorEstimado)
                  ) : (
                    <span
                      className="text-text-muted"
                      title="Falta el precio del ítem en el catálogo. Está listado en Calidad de datos."
                    >
                      sin estimar
                    </span>
                  ),
              },
              { key: "fechaLimite", header: "Límite", render: (o) => o.fechaLimite ?? "—" },
              {
                key: "acciones",
                header: "",
                render: (o) => (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      onClick={async () => {
                        try {
                          await crmGestionApi.contactada(o.id, "Contactado desde la bandeja del día");
                          toast.exito("Marcada como contactada.");
                          cargar();
                        } catch (err) {
                          toast.error((err as Error).message);
                        }
                      }}
                    >
                      Contacté
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setDescartando(o);
                        setMotivo("");
                      }}
                    >
                      Descartar
                    </Button>
                  </div>
                ),
              },
            ]}
            data={b.oportunidades}
            rowKey={(o) => o.id}
            emptyMessage="Nada que ofrecer hoy. El motor detecta de noche."
          />
        </div>
      </Card>

      <Card>
        <CardTitle>Tareas que vencen</CardTitle>
        <div className="mt-3">
          <TablaTareas tareas={b.tareas} alCerrar={cargar} />
        </div>
      </Card>

      <Card>
        <CardTitle>Respuestas sin atender</CardTitle>
        <CardDescription>
          Lo que los clientes contestaron y nadie miró todavía.
        </CardDescription>
        <div className="mt-3">
          <Table<Bandeja["respuestasSinAtender"][number]>
            columns={[
              { key: "cliente", header: "Cliente", render: (r) => r.cliente },
              { key: "canal", header: "Canal", render: (r) => r.canal },
              { key: "texto", header: "Dijo", render: (r) => r.texto },
              {
                key: "acciones",
                header: "",
                render: (r) => (
                  <Button
                    variant="secondary"
                    onClick={async () => {
                      try {
                        await crmGestionApi.atenderRespuesta(r.respuestaId, "Atendida desde la bandeja");
                        toast.exito("Marcada como atendida.");
                        cargar();
                      } catch (err) {
                        toast.error((err as Error).message);
                      }
                    }}
                  >
                    Atendida
                  </Button>
                ),
              },
            ]}
            data={b.respuestasSinAtender}
            rowKey={(r) => r.respuestaId}
            emptyMessage="Ninguna respuesta pendiente."
          />
        </div>
      </Card>

      <Card>
        <CardTitle>Clientes en riesgo alto</CardTitle>
        <CardDescription>
          Comparado con <strong>su propio</strong> intervalo, no con un promedio: alguien que venía
          cada cuatro meses y lleva catorce está en riesgo, y alguien que viene una vez al año no.
        </CardDescription>
        <div className="mt-3">
          <Table<Bandeja["enRiesgo"][number]>
            columns={[
              {
                key: "cliente",
                header: "Cliente",
                render: (r) => (
                  <NombreDeCliente
                    propietarioId={r.propietarioId}
                    nombre={r.cliente}
                    onGuardado={cargar}
                  />
                ),
              },
              { key: "visitas", header: "Visitas", render: (r) => String(r.visitas) },
              { key: "lectura", header: "Por qué", render: (r) => r.lectura },
            ]}
            data={b.enRiesgo}
            rowKey={(r) => r.propietarioId}
            emptyMessage="Ningún cliente se salió de su ritmo."
          />
        </div>
      </Card>

      <Modal
        open={descartando !== null}
        onClose={() => setDescartando(null)}
        title="Descartar la oportunidad"
      >
        <p className="text-sm text-text-muted">
          Escriba por qué se descarta. Es obligatorio: una oportunidad descartada sin motivo se
          vuelve a detectar el mes que viene y alguien la vuelve a descartar.
        </p>
        <input
          type="text"
          autoFocus
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          placeholder="Ya lo compró afuera / no contesta / se mudó"
          className="mt-3 w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
        />
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setDescartando(null)}>
            Cancelar
          </Button>
          <Button
            onClick={async () => {
              if (!descartando) return;
              try {
                await crmGestionApi.descartar(descartando.id, motivo);
                toast.exito("Descartada.");
                setDescartando(null);
                cargar();
              } catch (err) {
                toast.error((err as Error).message);
              }
            }}
          >
            Descartar
          </Button>
        </div>
      </Modal>
    </div>
  );
}

function TablaTareas({ tareas, alCerrar }: { tareas: Tarea[]; alCerrar: () => void }) {
  const toast = useToast();
  const [cerrando, setCerrando] = useState<Tarea | null>(null);
  const [resultado, setResultado] = useState("");

  return (
    <>
      <Table<Tarea>
        columns={[
          { key: "titulo", header: "Tarea", render: (t) => t.titulo },
          { key: "cliente", header: "Cliente", render: (t) => t.cliente ?? "—" },
          { key: "vence", header: "Vence", render: (t) => t.vence ?? "sin fecha" },
          { key: "responsable", header: "Responsable", render: (t) => t.responsable ?? "sin asignar" },
          {
            key: "acciones",
            header: "",
            render: (t) => (
              <Button
                variant="secondary"
                onClick={() => {
                  setCerrando(t);
                  setResultado("");
                }}
              >
                Cerrar
              </Button>
            ),
          },
        ]}
        data={tareas}
        rowKey={(t) => t.id}
        emptyMessage="Ninguna tarea vence hoy."
      />

      <Modal open={cerrando !== null} onClose={() => setCerrando(null)} title="Cerrar la tarea">
        <p className="text-sm text-text-muted">
          Escriba qué pasó. Es lo único que queda para quien venga después.
        </p>
        <input
          type="text"
          autoFocus
          value={resultado}
          onChange={(e) => setResultado(e.target.value)}
          placeholder="Agendó para el jueves / no contesta"
          className="mt-3 w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
        />
        <div className="mt-4 flex justify-end gap-2">
          <Button
            variant="secondary"
            onClick={async () => {
              if (!cerrando) return;
              try {
                await crmGestionApi.cerrarTarea(cerrando.id, "descartada", resultado);
                toast.exito("Descartada.");
                setCerrando(null);
                alCerrar();
              } catch (err) {
                toast.error((err as Error).message);
              }
            }}
          >
            Ya no aplica
          </Button>
          <Button
            onClick={async () => {
              if (!cerrando) return;
              try {
                await crmGestionApi.cerrarTarea(cerrando.id, "hecha", resultado);
                toast.exito("Hecha.");
                setCerrando(null);
                alCerrar();
              } catch (err) {
                toast.error((err as Error).message);
              }
            }}
          >
            Hecha
          </Button>
        </div>
      </Modal>
    </>
  );
}

// ---------------------------------------------------------------------
// 2. OPORTUNIDADES (§3)
// ---------------------------------------------------------------------

function Oportunidades() {
  const toast = useToast();
  const [lista, setLista] = useState<Oportunidad[]>([]);
  const [resumen, setResumen] = useState<Awaited<ReturnType<typeof crmGestionApi.resumen>> | null>(
    null
  );
  const [cargando, setCargando] = useState(true);
  // QUÉ TIPOS TIENEN MENSAJE CONFIGURADO (§2 del paquete de la noche).
  // Se pide UNA VEZ para toda la tabla: preguntarlo por fila serían
  // cincuenta llamadas para saber si un botón se puede apretar.
  const [origenesConMensaje, setOrigenesConMensaje] = useState<Set<string> | undefined>(undefined);

  useEffect(() => {
    crmGestionApi
      .plantillasDeOportunidad()
      .then((r) => setOrigenesConMensaje(new Set(r.plantillas.map((x) => x.origen))))
      // Si no se puede saber, el botón se muestra: es lo que había, y
      // esconderlo por falta de un dato sería peor.
      .catch(() => setOrigenesConMensaje(undefined));
  }, []);
  const { user } = useAuth();
  const [detectando, setDetectando] = useState(false);
  const [soloPrincipales, setSoloPrincipales] = useState(false);
  /**
   * «MIS OPORTUNIDADES» ES LA VISTA POR OMISIÓN (punto 10 del 14/12).
   *
   * Hasta hoy la pantalla abría con todas las de la clínica, y quien
   * recibía una asignada tenía que acordarse de filtrar por su nombre
   * para verla. La pregunta que uno trae al entrar es «¿qué me toca a
   * mí?»; «todo lo que hay» es la segunda.
   *
   * VER TODAS SIGUE ESTANDO, y sin permiso extra: `crm.ver` ya es el
   * permiso de esta pantalla, y quien puede abrirla puede ver sus
   * oportunidades. Esconder las de los demás detrás de un permiso nuevo
   * sería inventar una restricción que nadie pidió.
   */
  const [soloMias, setSoloMias] = useState(true);
  // LA SELECCION MULTIPLE (revision de la tarde del 2026-11-30, §3).
  // Un Set y no un array: marcar y desmarcar cincuenta filas con
  // `includes` es cuadratico, y esta es la pantalla que se usa con
  // cincuenta filas.
  const [elegidas, setElegidas] = useState<Set<string>>(new Set());
  const [personas, setPersonas] = useState<PersonaDeLaClinica[]>([]);

  const cargar = () => {
    setCargando(true);
    Promise.all([
      crmGestionApi.oportunidades({
        principales: soloPrincipales,
        // `user.userId` es quien está mirando. Si no se sabe --no debería
        // pasar-- se piden todas: una lista vacía por un dato que falta
        // es peor que una lista de más.
        responsable: soloMias && user?.userId ? user.userId : undefined,
      }),
      crmGestionApi.resumen(),
    ])
      .then(([o, r]) => {
        setLista(o.oportunidades);
        setResumen(r);
      })
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(cargar, [soloPrincipales, soloMias, user?.userId]);

  useEffect(() => {
    clinicaApi
      .personas()
      .then((r) => setPersonas(r.personas))
      .catch(() => setPersonas([]));
  }, []);

  const alternar = (id: string) =>
    setElegidas((previas) => {
      const copia = new Set(previas);
      if (copia.has(id)) copia.delete(id);
      else copia.add(id);
      return copia;
    });

  if (cargando) return <LoadingState />;

  return (
    <div className="space-y-4">
      {resumen ? (
        <>
          <div className={REJILLA_DE_TARJETAS}>
            <KpiCard titulo="Abiertas" valor={String(resumen.abiertas)} metrica="citas" />
            <KpiCard
              titulo="Valor abierto"
              valor={colones(resumen.valorAbierto)}
              metrica="ingresos"
              // CUANTAS NO SE PUDIERON VALORAR, EN LA TARJETA. Sin esto,
              // el total parece ser de las 55 y es de 40.
              detalle={
                resumen.sinEstimar > 0
                  ? `${resumen.sinEstimar} sin estimar: falta un precio en el catálogo`
                  : undefined
              }
            />
            <KpiCard
              titulo="Resueltas (30 días)"
              valor={String(resumen.convertidas30)}
              metrica="atenciones"
            />
            <KpiCard
              titulo="Con contacto previo"
              valor={`${resumen.convertidasConContacto30} de ${resumen.convertidas30}`}
              metrica="clientes_nuevos"
            />
          </div>
          <div className="rounded-xl border border-info/30 bg-info/5 p-3 text-sm text-text-primary">
            {resumen.lectura}
          </div>
        </>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          {/* «MIS OPORTUNIDADES» / «TODAS», con la mía primero. Son dos
              botones y no un selector porque son dos, y porque la
              pregunta que uno trae al entrar --«¿qué me toca a mí?»-- se
              contesta con un clic y no desplegando una lista. */}
          <div className="flex overflow-hidden rounded-lg border border-black/10 text-sm">
            <button
              type="button"
              onClick={() => setSoloMias(true)}
              className={`px-3 py-1.5 font-medium ${
                soloMias ? "bg-primary text-sobre-primary" : "bg-surface text-text-secondary"
              }`}
            >
              Mis oportunidades
            </button>
            <button
              type="button"
              onClick={() => setSoloMias(false)}
              className={`px-3 py-1.5 font-medium ${
                soloMias ? "bg-surface text-text-secondary" : "bg-primary text-sobre-primary"
              }`}
            >
              Todas
            </button>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={soloPrincipales}
              onChange={(e) => setSoloPrincipales(e.target.checked)}
            />
            Solo la de mayor valor por cliente
          </label>
        </div>
        <Button
          variant="secondary"
          disabled={detectando}
          onClick={async () => {
            setDetectando(true);
            try {
              const r = await crmGestionApi.detectar();
              toast.exito(
                `${r.detectadas} nueva(s), ${r.yaExistian} ya existían, ${r.vencidas} vencida(s), ` +
                  `${r.convertidas} convertida(s). Avisos: ${r.avisados} enviado(s), ` +
                  `${r.bloqueados} bloqueado(s), ${r.apagados} con el aviso apagado.`
              );
              cargar();
            } catch (err) {
              toast.error((err as Error).message);
            } finally {
              setDetectando(false);
            }
          }}
        >
          {detectando ? "Detectando…" : "Detectar ahora"}
        </Button>
      </div>

      <BarraDeSeleccion
        ids={[...elegidas]}
        personas={personas}
        onLimpiar={() => setElegidas(new Set())}
        onCambio={cargar}
      />

      <Table<Oportunidad>
        columns={[
          {
            key: "elegir",
            header: "",
            render: (o) => (
              <input
                type="checkbox"
                aria-label={`Elegir la oportunidad de ${o.cliente}`}
                checked={elegidas.has(o.id)}
                onChange={() => alternar(o.id)}
              />
            ),
          },
          {
            key: "cliente",
            header: "Cliente",
            render: (o) => (
              <NombreDeCliente
                propietarioId={o.propietarioId}
                nombre={o.cliente}
                onGuardado={cargar}
              />
            ),
          },
          { key: "titulo", header: "Por qué", render: (o) => o.titulo },
          {
            key: "origen",
            header: "Origen",
            render: (o) => <Badge variant="neutral">{ETIQUETA_ORIGEN[o.origen] ?? o.origen}</Badge>,
          },
          {
            key: "valorEstimado",
            header: "Valor",
            render: (o) =>
              o.valorEstimado === null ? (
                // «SIN ESTIMAR» CON SU MOTIVO. Antes decia lo mismo para
                // un cero real y para un «no se», y el total sumaba los
                // dos como si fueran plata.
                <span
                  className="text-text-muted"
                  title="Falta el precio del item en el catalogo. Esta listado en Calidad de datos."
                >
                  sin estimar
                </span>
              ) : (
                colones(o.valorEstimado)
              ),
          },
          {
            key: "estado",
            header: "Estado",
            render: (o) => <EtiquetaDeEstado oportunidad={o} />,
          },
          {
            key: "acciones",
            header: "",
            render: (o) => (
              <AccionesDeOportunidad
                oportunidad={o}
                onCambio={cargar}
                origenesConMensaje={origenesConMensaje}
              />
            ),
          },
        ]}
        data={lista}
        rowKey={(o) => o.id}
        emptyMessage="Sin oportunidades abiertas."
      />
    </div>
  );
}

// ---------------------------------------------------------------------
// 3. SEGMENTOS (§2)
// ---------------------------------------------------------------------

// ---------------------------------------------------------------------
// POR RECUPERAR — a quién el recordatorio automático ya no alcanza
// ---------------------------------------------------------------------
//
// Son los clientes cuyo preventivo más reciente venció hace más que el
// tope de antigüedad que la clínica configuró en Administración ›
// Políticas. **No reciben correo a propósito**: escribirle a alguien por
// una vacuna de hace dos años no es un recordatorio.
//
// Esta pantalla existe para que esos clientes no desaparezcan. Son la
// cartera que la clínica ya tenía y que una migración vuelve visible de
// golpe; recuperarlos es una llamada, no un correo automático.
//
// POR ESO LA TABLA TRAE TELÉFONO Y ÚLTIMA VISITA y no un botón de
// «contactar»: lo que hace falta antes de llamar es saber a qué número y
// cuánto hace que no viene.
// ---------------------------------------------------------------------
function Segmentos() {
  const toast = useToast();
  const [segmentos, setSegmentos] = useState<Segmento[]>([]);
  const [cargando, setCargando] = useState(true);
  const [elegido, setElegido] = useState<Segmento | null>(null);
  // El que se está creando, editando o duplicando — hallazgo 8.
  const [armando, setArmando] = useState<{
    abierto: boolean;
    inicial: { id?: string; nombre: string; descripcion: string | null; reglas: Regla } | null;
  }>({ abierto: false, inicial: null });

  const cargar = () => {
    setCargando(true);
    crmGestionApi
      .segmentos()
      .then((r) => {
        setSegmentos(r.segmentos);
        // SI EL ABIERTO SIGUE EXISTIENDO, se refresca con lo guardado:
        // después de editarlo, dejar la versión vieja en pantalla haría
        // ver una lista que ya no corresponde a la regla.
        setElegido((previo) =>
          previo ? (r.segmentos.find((x) => x.id === previo.id) ?? null) : null
        );
      })
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(cargar, []);

  const borrar = async (s: Segmento) => {
    try {
      await crmGestionApi.borrarSegmento(s.id);
      toast.info(`«${s.nombre}» ya no está. Las campañas que lo usaron no cambian.`);
      if (elegido?.id === s.id) setElegido(null);
      cargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo borrar el segmento.");
    }
  };

  if (cargando) return <LoadingState />;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-info/30 bg-info/5 p-3 text-sm text-text-primary">
        <strong>Un segmento es una regla, no una lista.</strong> «Perros senior sin chequeo en 12
        meses» significa lo mismo dentro de seis meses, con otros perros: se evalúa cada vez que se
        abre. Lo que sí queda congelado es a quién se le mandó una campaña, para poder medirla.
      </div>

      {/* EL SEGMENTO DE LIMPIEZA DENTAL, arriba de la lista de segmentos
          guardados y no adentro: es lo que Miguel está mirando esta
          semana para decidir la campaña con descuento, y enterrarlo en la
          tabla de abajo es la diferencia entre que se vea y que no.
          Cuando la campaña exista, esto pasa a ser un segmento más. */}
      <SegmentoLimpiezaDental />

      <div className="flex justify-end">
        {/* EL BOTÓN QUE FALTABA (hallazgo 8). El backend sabía guardar
            segmentos con reglas desde el prompt 14; no había puerta. */}
        <Button onClick={() => setArmando({ abierto: true, inicial: null })}>
          Nuevo segmento
        </Button>
      </div>

      <Table<Segmento>
        columns={[
          { key: "nombre", header: "Segmento", render: (s) => s.nombre },
          { key: "descripcion", header: "Qué busca", render: (s) => s.descripcion ?? "—" },
          {
            key: "deFabrica",
            header: "",
            render: (s) =>
              s.deFabrica ? (
                <Badge variant="neutral" title="Viene con el sistema. Se duplica para cambiarlo.">
                  sugerido
                </Badge>
              ) : null,
          },
          {
            key: "acciones",
            header: "",
            render: (s) => (
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="secondary" onClick={() => setElegido(s)}>
                  Ver quiénes caen
                </Button>
                {/* LOS SUGERIDOS SE DUPLICAN, NO SE EDITAN, que es lo que
                    el hallazgo pide: son el punto de partida de cualquier
                    clínica y se vuelven a sembrar. */}
                {s.deFabrica ? (
                  <Button
                    variant="ghost"
                    onClick={() =>
                      setArmando({
                        abierto: true,
                        inicial: {
                          nombre: `${s.nombre} (copia)`,
                          descripcion: s.descripcion,
                          reglas: s.reglas,
                        },
                      })
                    }
                  >
                    Duplicar
                  </Button>
                ) : (
                  <>
                    <Button
                      variant="ghost"
                      onClick={() =>
                        setArmando({
                          abierto: true,
                          inicial: {
                            id: s.id,
                            nombre: s.nombre,
                            descripcion: s.descripcion,
                            reglas: s.reglas,
                          },
                        })
                      }
                    >
                      Editar
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() =>
                        setArmando({
                          abierto: true,
                          inicial: {
                            nombre: `${s.nombre} (copia)`,
                            descripcion: s.descripcion,
                            reglas: s.reglas,
                          },
                        })
                      }
                    >
                      Duplicar
                    </Button>
                    <Button variant="ghost" onClick={() => void borrar(s)}>
                      Borrar
                    </Button>
                  </>
                )}
              </div>
            ),
          },
        ]}
        data={segmentos}
        rowKey={(s) => s.id}
        emptyMessage="Todavía no hay segmentos."
      />

      {elegido ? <SegmentoAbierto segmento={elegido} /> : null}

      <ArmadorDeSegmento
        abierto={armando.abierto}
        inicial={armando.inicial}
        onCerrar={() => setArmando({ abierto: false, inicial: null })}
        onGuardado={cargar}
      />
    </div>
  );
}

// ---------------------------------------------------------------------
// 4. CAMPAÑAS (§4)
// ---------------------------------------------------------------------

function Campanas() {
  const toast = useToast();
  const [campanas, setCampanas] = useState<Campana[]>([]);
  const [segmentos, setSegmentos] = useState<Segmento[]>([]);
  const [variables, setVariables] = useState<Array<{ clave: string; descripcion: string }>>([]);
  const [simulado, setSimulado] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [medicion, setMedicion] = useState<Medicion | null>(null);
  const [nueva, setNueva] = useState(false);
  const [aprobacion, setAprobacion] = useState<ReglaDeAprobacion | null>(null);

  // ---------------------------------------------------------------
  // «CREAR CAMPAÑA» DESDE «POR RECUPERAR» (cola C, punto 22)
  // ---------------------------------------------------------------
  //
  // Esa pantalla guarda un segmento con los clientes elegidos y manda
  // acá con `?segmento=<id>`. El editor se abre con ese segmento ya
  // puesto, que es lo que hace que el camino sea uno: elegir, guardar y
  // escribir el mensaje, sin tener que buscar el segmento en una lista
  // donde todos los nombres se parecen.
  const [parametros, setParametros] = useSearchParams();
  /**
   * EL SEGMENTO PEDIDO SE GUARDA EN ESTADO, no se lee de la URL cada
   * render.
   *
   * Lo encontré en el navegador: la campaña se abría pero con «Elija un
   * segmento». La razón es el orden. Mientras `cargando` es true esta
   * pantalla devuelve `LoadingState`, así que el modal **todavía no
   * existe**; el efecto de abajo ya corrió y ya borró el parámetro de la
   * URL. Cuando el modal por fin se monta, el parámetro no está y
   * recibe cadena vacía.
   *
   * Guardarlo acá lo hace sobrevivir a ese hueco.
   */
  const [segmentoPedido, setSegmentoPedido] = useState("");
  const enLaUrl = parametros.get("segmento") ?? "";
  useEffect(() => {
    if (!enLaUrl) return;
    setSegmentoPedido(enLaUrl);
    setNueva(true);
    // EL PARÁMETRO SE QUITA al abrir: si quedara en la URL, cerrar el
    // editor y recargar lo volvería a abrir para siempre.
    const copia = new URLSearchParams(parametros);
    copia.delete("segmento");
    setParametros(copia, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enLaUrl]);

  const cargar = () => {
    setCargando(true);
    Promise.all([crmGestionApi.campanas(), crmGestionApi.segmentos()])
      .then(([c, s]) => {
        setCampanas(c.campanas);
        setVariables(c.variables);
        setSimulado(c.simulado);
        setAprobacion(c.aprobacion);
        setSegmentos(s.segmentos);
      })
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(cargar, []);

  if (cargando) return <LoadingState />;

  return (
    <div className="space-y-4">
      <AvisoSimulado simulado={simulado} />

      {/* EL CALENDARIO DE PICOS Y VALLES (13b §6): «para lanzar
          campañas un mes antes del pico y llenar los meses flojos». El
          cálculo existía desde el 13b y el CRM no lo usaba. */}
      <CalendarioDePicos />

      {/* CÓMO SE APRUEBA EN ESTA CLÍNICA, a la vista y no escondido en
          Políticas (revisión de la tarde del 2026-11-30, §2). Una
          campaña aprobada ya no se edita, así que quien va a apretar
          «Aprobar» necesita saber antes si puede aprobar la suya. */}
      {aprobacion && (
        <div className="rounded-xl border border-black/5 bg-background p-3 text-sm text-text-primary">
          <span className="font-semibold">
            {aprobacion.modo === "obligatoria"
              ? "La aprueba otra persona"
              : "Puede aprobar la suya"}
            :
          </span>{" "}
          {aprobacion.lectura}
          {!aprobacion.configurada && (
            <span className="text-text-muted">
              {" "}
              (la clínica no lo eligió: lo decide cuánta gente puede aprobar)
            </span>
          )}
        </div>
      )}

      <div className="flex justify-end">
        <Button onClick={() => setNueva(true)}>Nueva campaña</Button>
      </div>

      <Table<Campana>
        columns={[
          { key: "nombre", header: "Campaña", render: (c) => c.nombre },
          { key: "segmento", header: "Segmento", render: (c) => c.segmento ?? "—" },
          { key: "canal", header: "Canal", render: (c) => c.canal },
          {
            key: "estado",
            header: "Estado",
            render: (c) => (
              <Badge
                variant={
                  c.estado === "enviada"
                    ? "success"
                    : c.estado === "aprobada" || c.estado === "enviando"
                      ? "info"
                      : "neutral"
                }
              >
                {c.estado}
              </Badge>
            ),
          },
          {
            key: "aprobacion",
            header: "Aprobación",
            render: (c) =>
              c.aprobadaPor ? (
                <span>
                  {c.aprobadaPor}
                  {c.autoaprobada && (
                    // LA AUTOAPROBACIÓN ES VISIBLE SIEMPRE, en los dos
                    // modos: es el rastro de que nadie más la revisó.
                    <Badge variant="warning" className="ml-1">
                      se autoaprobó
                    </Badge>
                  )}
                </span>
              ) : (
                <span className="text-text-muted">sin aprobar</span>
              ),
          },
          {
            key: "controlPct",
            header: "Control",
            render: (c) => (c.controlPct > 0 ? `${c.controlPct} %` : "sin control"),
          },
          {
            key: "costoEstimado",
            header: "Costo",
            render: (c) => (c.costoEstimado === null ? "—" : colones(c.costoEstimado)),
          },
          {
            key: "quien",
            header: "Creó / aprobó",
            render: (c) => `${c.creadoPor ?? "—"} / ${c.aprobadaPor ?? "pendiente"}`,
          },
          {
            key: "acciones",
            header: "",
            render: (c) => (
              <div className="flex flex-wrap gap-2">
                {c.estado === "borrador" ? (
                  <Button
                    variant="secondary"
                    onClick={async () => {
                      try {
                        const r = await crmGestionApi.aprobar(c.id);
                        toast.exito(
                          `Aprobada: ${r.contactables} contactables de ${r.total}; ` +
                            `${r.aEnviar} reciben, ${r.control} en el grupo de control, ` +
                            `${r.excluidos} excluidos.`
                        );
                        cargar();
                      } catch (err) {
                        toast.error((err as Error).message);
                      }
                    }}
                  >
                    Aprobar
                  </Button>
                ) : null}
                {c.estado === "aprobada" || c.estado === "enviando" ? (
                  <Button
                    variant="secondary"
                    onClick={async () => {
                      try {
                        const r = await crmGestionApi.enviarCampana(c.id);
                        toast.exito(
                          `${r.enviados} enviado(s)${r.simulado ? " (simulado)" : ""}, ` +
                            `${r.bloqueados} bloqueado(s), ${r.reprogramados} reprogramado(s). ` +
                            (r.pendientes > 0 ? `Quedan ${r.pendientes}: envíe otro lote.` : "Listo.")
                        );
                        cargar();
                      } catch (err) {
                        toast.error((err as Error).message);
                      }
                    }}
                  >
                    Enviar lote
                  </Button>
                ) : null}
                <Button
                  variant="secondary"
                  onClick={async () => {
                    try {
                      setMedicion(await crmGestionApi.medicion(c.id));
                    } catch (err) {
                      toast.error((err as Error).message);
                    }
                  }}
                >
                  Medir
                </Button>
              </div>
            ),
          },
        ]}
        data={campanas}
        rowKey={(c) => c.id}
        emptyMessage="Todavía no hay campañas."
      />

      {medicion ? <PanelMedicion m={medicion} /> : null}

      <NuevaCampana
        abierto={nueva}
        segmentoInicial={segmentoPedido}
        segmentos={segmentos}
        variables={variables}
        onCerrar={() => {
          setNueva(false);
          setSegmentoPedido("");
        }}
        onGuardada={() => {
          setNueva(false);
          setSegmentoPedido("");
          cargar();
        }}
      />
    </div>
  );
}

function PanelMedicion({ m }: { m: Medicion }) {
  return (
    <Card>
      <CardTitle>{m.nombre}: cuánto vendió</CardTitle>
      <CardDescription>{m.lectura}</CardDescription>

      <div className={`mt-3 ${REJILLA_DE_TARJETAS}`}>
        <KpiCard titulo="Enviados" valor={String(m.enviados)} metrica="citas" />
        <KpiCard
          titulo="Entregados"
          valor={m.entregados === null ? "no se sabe" : String(m.entregados)}
          metrica="citas"
          detalle={
            m.entregados === null
              ? "Lo informa el webhook del proveedor real. Con el simulado no hay confirmación."
              : undefined
          }
        />
        <KpiCard titulo="Respondieron" valor={String(m.respondidos)} metrica="clientes_nuevos" />
        <KpiCard
          titulo="Excluidos"
          valor={String(m.excluidos)}
          metrica="saldo"
          detalle="No se les pudo escribir. Vea el detalle por motivo al aprobar."
        />
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-black/5 bg-background p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Grupo que recibió
          </p>
          <p className="mt-1 text-lg font-semibold">{colones(m.promedioEnvio)} por cliente</p>
          <p className="text-xs text-text-muted">
            {colones(m.ventaEnvio)} en total · {m.citasEnvio} cita(s)
          </p>
        </div>
        <div className="rounded-lg border border-black/5 bg-background p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Grupo de control
          </p>
          <p className="mt-1 text-lg font-semibold">
            {m.control === 0 ? "sin grupo de control" : `${colones(m.promedioControl)} por cliente`}
          </p>
          <p className="text-xs text-text-muted">
            {m.control === 0
              ? "Sin él no se puede saber cuánto agregó la campaña."
              : `${m.control} clientes · ${colones(m.ventaControl)} · ${m.citasControl} cita(s)`}
          </p>
        </div>
      </div>

      {m.ventaIncremental !== null ? (
        <div className={`mt-3 ${REJILLA_DE_TARJETAS}`}>
          <KpiCard
            titulo="Venta que agregó"
            valor={colones(m.ventaIncremental)}
            metrica="ingresos"
          />
          <KpiCard
            titulo="Neto, descontando costos"
            valor={m.neto === null ? "—" : colones(m.neto)}
            valorEstado={m.neto !== null && m.neto > 0 ? "exito" : "error"}
            metrica="utilidad"
          />
        </div>
      ) : (
        <div className="mt-3 rounded-xl border border-warning/30 bg-warning/5 p-3 text-sm">
          {m.control === 0
            ? "Sin grupo de control no hay venta incremental: se sabe cuánto apareció, no cuánto apareció POR la campaña."
            : "El grupo de control es demasiado chico para que la diferencia sea concluyente."}
        </div>
      )}
    </Card>
  );
}

function NuevaCampana({
  abierto,
  segmentoInicial,
  segmentos,
  variables,
  onCerrar,
  onGuardada,
}: {
  abierto: boolean;
  /** El segmento con el que se llega desde «Por recuperar», si se llegó de ahí. */
  segmentoInicial?: string;
  segmentos: Segmento[];
  variables: Array<{ clave: string; descripcion: string }>;
  onCerrar: () => void;
  onGuardada: () => void;
}) {
  const toast = useToast();
  const [nombre, setNombre] = useState("");
  const [segmentoId, setSegmentoId] = useState(segmentoInicial ?? "");
  // EL SEGMENTO QUE LLEGA POR LA URL SE PONE CUANDO LLEGA, no solo al
  // montar: el modal se monta antes de que la lista de segmentos
  // termine de cargar, y el valor inicial del `useState` se evalúa una
  // sola vez.
  useEffect(() => {
    if (segmentoInicial) setSegmentoId(segmentoInicial);
  }, [segmentoInicial]);
  const [canal, setCanal] = useState<"whatsapp" | "correo">("whatsapp");
  const [asunto, setAsunto] = useState("");
  const [cuerpo, setCuerpo] = useState("");
  const [descuento, setDescuento] = useState("");
  const [controlPct, setControlPct] = useState("10");
  const [previa, setPrevia] = useState<Previsualizacion | null>(null);
  const [trabajando, setTrabajando] = useState(false);

  const seg = segmentos.find((s) => s.id === segmentoId);

  const oferta = descuento
    ? { tipo: "descuento" as const, porcentaje: Number(descuento.replace(",", ".")) }
    : null;

  const previsualizar = async () => {
    if (!seg) {
      toast.aviso("Elija el segmento primero.");
      return;
    }
    setTrabajando(true);
    try {
      setPrevia(
        await crmGestionApi.previsualizar({
          reglas: seg.reglas as Regla,
          canal,
          cuerpo,
          oferta,
          controlPct: Number(controlPct),
        })
      );
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setTrabajando(false);
    }
  };

  return (
    <Modal open={abierto} onClose={onCerrar} title="Nueva campaña">
      <div className="space-y-3">
        <label className="block text-sm">
          <span className="font-semibold text-text-primary">Nombre</span>
          <input
            type="text"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            className="mt-1 w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
          />
        </label>

        <Select
          label="Segmento"
          value={segmentoId}
          onChange={(e) => setSegmentoId(e.target.value)}
          options={[
            { value: "", label: "Elija un segmento" },
            ...segmentos.map((s) => ({ value: s.id, label: s.nombre })),
          ]}
        />

        <Select
          label="Canal"
          value={canal}
          onChange={(e) => setCanal(e.target.value === "correo" ? "correo" : "whatsapp")}
          options={[
            { value: "whatsapp", label: "WhatsApp (simulado)" },
            { value: "correo", label: "Correo" },
          ]}
        />

        {canal === "correo" ? (
          <label className="block text-sm">
            <span className="font-semibold text-text-primary">Asunto</span>
            <input
              type="text"
              value={asunto}
              onChange={(e) => setAsunto(e.target.value)}
              className="mt-1 w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
            />
          </label>
        ) : null}

        <label className="block text-sm">
          <span className="font-semibold text-text-primary">Mensaje</span>
          <textarea
            rows={4}
            value={cuerpo}
            onChange={(e) => setCuerpo(e.target.value)}
            className="mt-1 w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
          />
          <span className="mt-1 block text-xs text-text-muted">
            Variables:{" "}
            {variables.map((v) => (
              <code key={v.clave} className="mr-2">
                {v.clave}
              </code>
            ))}
          </span>
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="font-semibold text-text-primary">Descuento (opcional)</span>
            <input
              type="number"
              value={descuento}
              onChange={(e) => setDescuento(e.target.value)}
              placeholder="10"
              className="mt-1 w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-sm">
            <span className="font-semibold text-text-primary">Grupo de control (%)</span>
            <input
              type="number"
              value={controlPct}
              onChange={(e) => setControlPct(e.target.value)}
              className="mt-1 w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
            />
            <span className="mt-1 block text-xs text-text-muted">
              Los que NO reciben nada, para poder medir cuánto agregó la campaña.
            </span>
          </label>
        </div>

        <Button variant="secondary" disabled={trabajando} onClick={() => void previsualizar()}>
          {trabajando ? "Calculando…" : "Ver a quiénes llega y cuánto cuesta"}
        </Button>

        {previa ? (
          <div className="space-y-2 rounded-xl border border-black/5 bg-background p-3 text-sm">
            <p>
              <strong>{previa.total}</strong> en el segmento · <strong>{previa.contactables}</strong>{" "}
              contactables · <strong>{previa.recibirian}</strong> reciben ·{" "}
              <strong>{previa.control}</strong> en el grupo de control.
            </p>
            {previa.noContactables.length > 0 ? (
              <ul className="list-disc pl-5 text-text-muted">
                {previa.noContactables.map((n) => (
                  <li key={n.motivo}>
                    {n.cuantos} — {n.explicacion}
                  </li>
                ))}
              </ul>
            ) : null}
            <p>
              <strong>Costo del envío:</strong> {colones(previa.costoEstimado)}
            </p>
            <p className="text-text-muted">{previa.lecturaImpacto}</p>
            <p className={previa.controlConcluyente ? "text-text-muted" : "text-warning"}>
              {previa.lecturaControl}
            </p>
            {previa.ejemplo ? (
              <p className="rounded-lg bg-surface p-2">
                <strong>Así se va a ver:</strong> {previa.ejemplo}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onCerrar}>
            Cancelar
          </Button>
          <Button
            disabled={trabajando}
            onClick={async () => {
              setTrabajando(true);
              try {
                await crmGestionApi.guardarCampana({
                  nombre,
                  segmentoId,
                  canal,
                  asunto: canal === "correo" ? asunto : null,
                  cuerpo,
                  oferta,
                  desde: fechaHoyEnZona(undefined),
                  controlPct: Number(controlPct),
                });
                toast.exito(
                  "Campaña guardada como borrador. La tiene que aprobar OTRA persona con permiso " +
                    "de aprobación antes de enviarla."
                );
                onGuardada();
              } catch (err) {
                toast.error((err as Error).message);
              } finally {
                setTrabajando(false);
              }
            }}
          >
            Guardar borrador
          </Button>
        </div>
      </div>
    </Modal>
  );
}
