import { descargarConSesion } from "../../lib/descargas";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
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
import { plural } from "../../lib/plural";
import { useAuth } from "../../hooks/useAuth";
import { formatearFecha } from "../../lib/formatFecha";
import {
  CorridaDePurga,
  Envio,
  FiltrosDeEnvios,
  PlanDePurga,
  ResumenDeEnvios,
  enviosApi,
} from "../../lib/enviosApi";

/** Fecha y hora en el reloj de la clínica (D-010). */
const cuando = (f: string, zona: string | null | undefined) =>
  formatearFecha(f, zona, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

// ---------------------------------------------------------------------
// ENVÍOS A CLIENTES (punto 25)
//
// Todo lo que se le mandó a un cliente, en un solo lugar, sin importar
// qué lo originó: un recordatorio automático, una campaña, una encuesta,
// un comprobante, un código de acceso.
//
// POR QUÉ NO ES UNA PESTAÑA DE AGENDA › NOTIFICACIONES: esa pantalla
// muestra `notificaciones` filtrada por nueve tipos, y lo que falta no
// es un filtro más —son otras cuatro tablas—. Queda como está, con un
// enlace para venir acá, porque quien revisa la agenda del día no está
// buscando el historial de comunicación de la clínica.
//
// EL CONTENIDO SE PIDE AL ABRIRLO, de a uno: traer el cuerpo de
// quinientos mensajes para mostrar una tabla sería traer medio megabyte
// que nadie va a leer.
// ---------------------------------------------------------------------

const ESTADO_VARIANTE: Record<string, "success" | "warning" | "error" | "neutral"> = {
  enviado: "success",
  enviada: "success",
  asistida: "success",
  simulado: "neutral",
  simulada: "neutral",
  // FRENADO: se decidió no mandarlo (clínica de demostración, avisos
  // apagados). No es un error ni hace falta reintentarlo, así que no va
  // en rojo — iba como «fallido» y pintaba de rojo decenas de correos
  // que nunca fallaron.
  frenado: "neutral",
  // FRENADA, en femenino, ES OTRA COSA, y por poco queda igual de gris.
  //
  // `frenado` (de `correos_enviados.resultado`, migración 282) es «el
  // sistema decidió no mandarlo»: la clínica no puede ni tiene que hacer
  // nada. `frenada` (de `notificaciones.estado`, migración 299) es «la
  // plantilla de la clínica tiene una variable sin resolver»: no sale
  // para NINGÚN cliente de ese tipo hasta que alguien la edite.
  //
  // Dos palabras casi iguales para dos cosas distintas es una trampa, y
  // caer en ella acá significaría pintar de gris lo único de esta lista
  // que hay que ir a arreglar. Va en ámbar: no es un fallo del
  // proveedor, es trabajo pendiente de la clínica.
  frenada: "warning",
  fallido: "error",
  fallida: "error",
  encolada: "warning",
  pendiente: "warning",
  abierto: "warning",
  omitido: "neutral",
  vencido: "error",
  vencida: "error",
  bloqueado: "error",
  reprogramado: "warning",
};

// LOS DOS ESTADOS QUE NO SE EXPLICAN SOLOS.
//
// El resto del badge muestra el valor crudo y se entiende —«enviado»,
// «fallido», «pendiente»—. Estos dos no: «frenada» y «frenado» son la
// misma palabra en la pantalla y dos cosas distintas en los datos, y
// ninguna de las dos le dice a nadie qué pasó. Lo que falta se escribe
// debajo, en `e.error`, que ya trae la variable.
const ETIQUETA_ESTADO: Record<string, string> = {
  // «frenada» YA NO ES SOLO LA PLANTILLA, y la etiqueta decía que sí.
  //
  // Desde el punto 2 de la cola del 16/12, un envío que `puedeEnviar`
  // frena —los avisos apagados, el tope de un mensaje cada 7 días, un
  // cliente sin consentimiento— también queda `frenada`, en vez de
  // `fallida`. En Medicavet eso eran **294 de 296 filas rojas** que no
  // habían fallado, y entre ellas no se veían las 2 que sí.
  //
  // Decir «falta un dato de la plantilla» para todas sería cambiar un
  // mensaje equivocado por otro: el motivo real viene en `e.error`, que
  // es lo que se muestra debajo. Acá va lo único cierto de las tres.
  frenada: "No salió: el sistema lo frenó",
  frenado: "No enviado a propósito",
};

const ETIQUETA_CANAL: Record<string, string> = {
  correo: "Correo",
  whatsapp: "WhatsApp",
  whatsapp_asistido: "WhatsApp asistido",
  push: "Notificación en la app",
};

/** Hace un mes, en el formato que esperan los campos de fecha. */
function haceUnMes(): string {
  const d = new Date();
  d.setMonth(d.getMonth() - 1);
  return d.toISOString().slice(0, 10);
}

export function EnviosAClientes() {
  const toast = useToast();
  const { puede, zonaHoraria } = useAuth();
  const [filtros, setFiltros] = useState<FiltrosDeEnvios>({
    desde: haceUnMes(),
    pagina: 0,
    porPagina: 50,
  });
  const [envios, setEnvios] = useState<Envio[] | null>(null);
  const [resumen, setResumen] = useState<ResumenDeEnvios | null>(null);
  const [total, setTotal] = useState(0);
  const [opciones, setOpciones] = useState<Awaited<
    ReturnType<typeof enviosApi.opciones>
  > | null>(null);
  const [abierto, setAbierto] = useState<Envio | null>(null);
  const [contenido, setContenido] = useState<{
    asunto: string | null;
    contenido: string | null;
    purgadoEn: string | null;
    motivoSinContenido: string | null;
  } | null>(null);
  const [verPurga, setVerPurga] = useState(false);

  const cargar = () => {
    setEnvios(null);
    enviosApi
      .listar(filtros)
      .then((r) => {
        setEnvios(r.envios);
        setResumen(r.resumen);
        setTotal(r.total);
      })
      .catch((err) => {
        setEnvios([]);
        toast.error(err instanceof Error ? err.message : "No se pudo cargar el registro.");
      });
  };

  useEffect(cargar, [JSON.stringify(filtros)]);

  useEffect(() => {
    enviosApi.opciones().then(setOpciones).catch(() => setOpciones(null));
  }, []);

  const abrir = async (e: Envio) => {
    setAbierto(e);
    setContenido(null);
    try {
      setContenido(await enviosApi.contenido(e.fuente, e.id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo leer el contenido.");
    }
  };

  const cambiar = (cambio: Partial<FiltrosDeEnvios>) =>
    setFiltros((f) => ({ ...f, ...cambio, pagina: 0 }));

  const paginas = Math.ceil(total / (filtros.porPagina ?? 50));

  const columnas: TableColumn<Envio>[] = useMemo(
    () => [
      {
        key: "enviadoEn",
        header: "Cuándo",
        render: (e) => (
          <button type="button" className="text-left hover:underline" onClick={() => abrir(e)}>
            <span className="whitespace-nowrap font-medium text-primary">
              {cuando(e.enviadoEn, zonaHoraria)}
            </span>
            <span className="block text-xs text-text-muted">
              {ETIQUETA_CANAL[e.canal] ?? e.canal}
            </span>
          </button>
        ),
      },
      {
        key: "cliente",
        header: "Cliente",
        render: (e) => (
          <span>
            {e.propietarioId ? (
              <Link className="font-medium text-primary hover:underline" to={`/admin/propietarios?id=${e.propietarioId}`}>
                {e.propietario ?? "Cliente"}
              </Link>
            ) : (
              <span className="text-text-muted">{e.destinatario ?? "—"}</span>
            )}
            <span className="block text-xs text-text-muted">
              {e.pacienteId && e.paciente ? (
                <Link className="hover:underline" to={`/pacientes/${e.pacienteId}`}>
                  {e.paciente}
                </Link>
              ) : (
                e.destinatario ?? ""
              )}
              {e.propietarioPorCorreo && (
                <span title="El cliente se dedujo de la dirección de correo, no está guardado en el envío">
                  {" "}
                  · por el correo
                </span>
              )}
            </span>
          </span>
        ),
      },
      {
        key: "tipo",
        header: "Tipo",
        render: (e) => (
          <span>
            <span className="font-medium">{e.tipoEtiqueta}</span>
            <span className="block text-xs text-text-muted">
              {e.campana
                ? `Campaña «${e.campana}»`
                : opciones?.etiquetasDeOrigen[e.origen] ?? e.origen}
            </span>
          </span>
        ),
      },
      {
        key: "asunto",
        header: "Asunto",
        render: (e) => (
          <span className="block max-w-[26rem] truncate" title={e.asunto ?? undefined}>
            {e.asunto ?? (e.purgadoEn ? <em className="text-text-muted">purgado</em> : "—")}
          </span>
        ),
      },
      {
        key: "estado",
        header: "Estado",
        render: (e) => (
          <span>
            <Badge variant={ESTADO_VARIANTE[e.estado] ?? "neutral"} dot>
              {ETIQUETA_ESTADO[e.estado] ?? e.estado}
            </Badge>
            {e.rebotadoEn && (
              <span className="mt-1 block">
                <Badge variant="error">rebotado</Badge>
              </span>
            )}
            {e.error && (
              <span className="block max-w-[16rem] truncate text-xs text-error" title={e.error}>
                {e.error}
              </span>
            )}
          </span>
        ),
      },
    ],
    [opciones, zonaHoraria]
  );

  return (
    <div>
      <PageHeader
        titulo="Envíos a clientes"
        subtitulo="Todo lo que se le mandó a un cliente, sin importar qué lo originó."
        icono="campana"
        modulo="admin"
        secundarias={
          <div className="flex flex-wrap gap-2">
            <button
            type="button"
            className="rounded-lg border border-black/10 px-3 py-1.5 text-sm font-semibold hover:bg-background"
            onClick={() => {
              void descargarConSesion(
                enviosApi.rutaDeLaPlanilla(filtros),
                "envios-a-clientes.xlsx"
              );
            }}
          >
            Exportar a Excel
          </button>
            {puede("clinica.configurar") && (
              <Button variant="secondary" onClick={() => setVerPurga(true)}>
                Retención y purga
              </Button>
            )}
          </div>
        }
      />

      {resumen && (
        <TiraIndicadores>
          <KpiCard titulo="Enviados" valor={String(resumen.enviados)} icono="campana" modulo="admin" />
          <KpiCard
            titulo="Simulados"
            valor={String(resumen.simulados)}
            modulo="admin"
            detalle="Se armaron bien y no salieron: el ambiente frena el envío."
          />
          <KpiCard
            titulo="Fallidos"
            valor={String(resumen.fallidos)}
            modulo="admin"
            valorEstado={resumen.fallidos > 0 ? "error" : "neutro"}
          />
          <KpiCard
            titulo="Rebotados"
            valor={String(resumen.rebotados)}
            modulo="admin"
            valorEstado={resumen.rebotados > 0 ? "aviso" : "neutro"}
            detalle="El servidor del cliente los devolvió: la dirección no existe o no acepta correo."
          />
        </TiraIndicadores>
      )}

      <Card className="mt-4">
        <CardTitle>Filtros</CardTitle>
        <CardDescription>
          Por omisión se ve el último mes. El filtro que esté puesto es el que se exporta.
        </CardDescription>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Input
            type="date"
            label="Desde"
            value={filtros.desde ?? ""}
            onChange={(e) => cambiar({ desde: e.target.value })}
          />
          <Input
            type="date"
            label="Hasta"
            value={filtros.hasta ?? ""}
            onChange={(e) => cambiar({ hasta: e.target.value })}
          />
          <Select
            label="Grupo"
            value={filtros.grupo ?? ""}
            onChange={(e) => cambiar({ grupo: e.target.value })}
            options={[
              { value: "", label: "Todos" },
              ...Object.entries(opciones?.etiquetasDeGrupo ?? {}).map(([value, label]) => ({
                value,
                label,
              })),
            ]}
          />
          <Select
            label="Origen"
            value={filtros.origen ?? ""}
            onChange={(e) => cambiar({ origen: e.target.value })}
            options={[
              { value: "", label: "Todos" },
              ...(opciones?.origenes ?? []).map((o) => ({
                value: o.origen,
                label: `${opciones?.etiquetasDeOrigen[o.origen] ?? o.origen} (${o.n})`,
              })),
            ]}
          />
          <Select
            label="Tipo"
            value={filtros.tipo ?? ""}
            onChange={(e) => cambiar({ tipo: e.target.value })}
            options={[
              { value: "", label: "Todos" },
              ...(opciones?.tipos ?? []).map((t) => ({
                value: t.tipo,
                label: `${t.etiqueta} (${t.n})`,
              })),
            ]}
          />
          <Select
            label="Canal"
            value={filtros.canal ?? ""}
            onChange={(e) => cambiar({ canal: e.target.value })}
            options={[
              { value: "", label: "Todos" },
              ...(opciones?.canales ?? []).map((c) => ({
                value: c,
                label: ETIQUETA_CANAL[c] ?? c,
              })),
            ]}
          />
          <Select
            label="Estado"
            value={filtros.estado ?? ""}
            onChange={(e) => cambiar({ estado: e.target.value })}
            options={[
              { value: "", label: "Todos" },
              // La misma etiqueta que el badge: un filtro que dice
              // «frenada» y una fila que dice otra cosa serían dos
              // nombres para lo mismo.
              ...(opciones?.estados ?? []).map((s) => ({
                value: s,
                label: ETIQUETA_ESTADO[s] ?? s,
              })),
            ]}
          />
          <Input
            label="Cliente, mascota, correo o asunto"
            value={filtros.q ?? ""}
            placeholder="Marta, Nube, marta@…"
            onChange={(e) => cambiar({ q: e.target.value })}
          />
        </div>
      </Card>

      <Card className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>
            {total} {plural(total, "envío", "envíos")}
          </CardTitle>
          {resumen && resumen.sinCliente > 0 && (
            <span className="text-xs text-text-muted">
              {resumen.sinCliente} sin cliente identificado: el remitente no lo guardó y la
              dirección no coincide con ninguna ficha.
            </span>
          )}
        </div>
        <div className="mt-3">
          {envios === null ? (
            <LoadingState forma="tabla" />
          ) : (
            <Table
              columns={columnas}
              data={envios}
              rowKey={(e) => `${e.fuente}:${e.id}`}
              emptyMessage="Ningún envío con estos filtros."
            />
          )}
        </div>
        {paginas > 1 && (
          <div className="mt-3 flex items-center justify-between text-sm">
            <span className="text-text-muted">
              Página {(filtros.pagina ?? 0) + 1} de {paginas}
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={(filtros.pagina ?? 0) === 0}
                onClick={() => setFiltros((f) => ({ ...f, pagina: Math.max(0, (f.pagina ?? 0) - 1) }))}
              >
                Anterior
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={(filtros.pagina ?? 0) >= paginas - 1}
                onClick={() => setFiltros((f) => ({ ...f, pagina: (f.pagina ?? 0) + 1 }))}
              >
                Siguiente
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* --------------------------------------- Un envío, entero */}
      <Modal
        open={abierto !== null}
        onClose={() => setAbierto(null)}
        title={abierto?.tipoEtiqueta ?? "Envío"}
        description={
          abierto
            ? `${cuando(abierto.enviadoEn, zonaHoraria)} · ${
                ETIQUETA_CANAL[abierto.canal] ?? abierto.canal
              } · ${abierto.estado}`
            : ""
        }
        ancho="lg"
      >
        {abierto && (
          <div className="space-y-3 text-sm">
            <div className="grid gap-2 sm:grid-cols-2">
              <p>
                <span className="text-text-muted">Cliente: </span>
                {abierto.propietario ?? abierto.destinatario ?? "—"}
              </p>
              <p>
                <span className="text-text-muted">Mascota: </span>
                {abierto.paciente ?? "—"}
              </p>
              <p>
                <span className="text-text-muted">Destinatario: </span>
                {abierto.destinatario ?? "—"}
              </p>
              <p>
                <span className="text-text-muted">Origen: </span>
                {abierto.campana
                  ? `Campaña «${abierto.campana}»`
                  : opciones?.etiquetasDeOrigen[abierto.origen] ?? abierto.origen}
              </p>
            </div>
            {abierto.error && (
              <p className="rounded-xl border border-error/30 bg-error/5 p-3 text-error">
                {abierto.error}
              </p>
            )}
            <div className="rounded-xl border border-black/5 p-3">
              {contenido === null ? (
                <p className="text-text-muted">Cargando el contenido…</p>
              ) : contenido.contenido ? (
                <>
                  {contenido.asunto && (
                    <p className="mb-2 font-semibold text-text-primary">{contenido.asunto}</p>
                  )}
                  <p className="whitespace-pre-wrap">{contenido.contenido}</p>
                </>
              ) : contenido.motivoSinContenido === "purgado" ? (
                <p className="text-text-muted">
                  El contenido se purgó
                  {contenido.purgadoEn
                    ? ` el ${cuando(contenido.purgadoEn, zonaHoraria)}`
                    : ""}{" "}
                  por la política de retención de la clínica. Queda el registro del envío.
                </p>
              ) : (
                <>
                  {contenido.asunto && (
                    <p className="mb-2 font-semibold text-text-primary">{contenido.asunto}</p>
                  )}
                  <p className="text-text-muted">
                    De este envío se guardó el asunto, no el cuerpo. Los comprobantes, los
                    certificados y los códigos de acceso se arman en el momento y su contenido no
                    se conserva.
                  </p>
                </>
              )}
            </div>
          </div>
        )}
      </Modal>

      {verPurga && <PanelDePurga alCerrar={() => setVerPurga(false)} />}
    </div>
  );
}

/**
 * La retención y la purga.
 *
 * SE PUEDE SIMULAR ANTES DE BORRAR, y la simulación cuenta con la misma
 * función que la purga de verdad: el número que se ve es el que se va a
 * ejecutar. El plazo se cambia en Políticas, no acá: es una política de
 * la clínica y vive con las otras treinta.
 */
function PanelDePurga({ alCerrar }: { alCerrar: () => void }) {
  const toast = useToast();
  const { zonaHoraria } = useAuth();
  const [plan, setPlan] = useState<PlanDePurga | null>(null);
  const [corridas, setCorridas] = useState<CorridaDePurga[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [confirmando, setConfirmando] = useState(false);

  const cargar = () => {
    enviosApi
      .purga()
      .then((r) => {
        setPlan(r.plan);
        setCorridas(r.corridas);
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : "No se pudo consultar."));
  };

  useEffect(cargar, []);

  const correr = async () => {
    setOcupado(true);
    try {
      const r = await enviosApi.correrPurga();
      toast.exito(
        r.hecho.total === 0
          ? "No había nada para purgar."
          : `Se purgó el contenido de ${plural(r.hecho.total, "envío", "envíos")}.`
      );
      setConfirmando(false);
      cargar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo purgar.");
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Modal
      open
      onClose={alCerrar}
      title="Retención y purga de los envíos"
      description="Qué se guarda, por cuánto tiempo, y qué se borraría hoy."
      ancho="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={alCerrar}>
            Cerrar
          </Button>
          {confirmando ? (
            <Button disabled={ocupado} onClick={correr}>
              Sí, purgar ahora
            </Button>
          ) : (
            <Button
              variant="secondary"
              disabled={ocupado || !plan || plan.total === 0}
              onClick={() => setConfirmando(true)}
            >
              Purgar ahora
            </Button>
          )}
        </div>
      }
    >
      {plan === null ? (
        <p className="text-sm text-text-muted">Calculando…</p>
      ) : (
        <div className="space-y-3 text-sm">
          <p>
            Se guarda el contenido de los mensajes <strong>{plan.retencionMeses} meses</strong>.
            Hoy eso significa borrar el asunto y el cuerpo de lo enviado antes del{" "}
            <strong>{plan.cortaEn}</strong>, y conservar fecha, tipo, origen, canal, estado y de
            quién era.
          </p>
          {plan.borradoTotalActivo ? (
            <p>
              El borrado total está <strong>encendido</strong>: las filas anteriores al{" "}
              {plan.borradoTotalCortaEn} se borran por completo.
            </p>
          ) : (
            <p className="text-text-muted">
              El borrado total de las filas más viejas está apagado. Se enciende en Políticas.
            </p>
          )}
          <div className="rounded-xl border border-black/5 p-3">
            <p className="font-semibold text-text-primary">
              Qué se borraría hoy: {plan.total} fila(s)
            </p>
            <ul className="mt-2 space-y-1 text-text-muted">
              {Object.entries(plan.porTabla).map(([tabla, n]) => (
                <li key={tabla}>
                  {tabla}: {n}
                </li>
              ))}
            </ul>
          </div>
          <p className="rounded-xl border border-black/5 bg-background p-3 text-text-muted">
            <strong>Nunca se borra</strong> la evidencia de un consentimiento, de una baja de
            avisos ni de una aceptación de términos: son el respaldo legal de la clínica.
          </p>
          {confirmando && (
            <p className="rounded-xl border border-error/30 bg-error/5 p-3 text-error">
              Esto borra el contenido de {plan.total} envío(s) y no se puede deshacer.
            </p>
          )}
          <p className="text-xs text-text-muted">
            El plazo se cambia en <strong>Administración › Clínica › Políticas</strong>. Un trabajo
            diario hace esto solo a las 03:10; el botón existe para no esperar.
          </p>
          {corridas.length > 0 && (
            <div>
              <p className="font-semibold text-text-primary">Últimas corridas</p>
              <ul className="mt-1 space-y-1 text-xs text-text-muted">
                {corridas.map((c) => (
                  <li key={c.id}>
                    {cuando(c.corridaEn, zonaHoraria)} · {c.modo} ·{" "}
                    {Object.values(c.porTabla).reduce((a, b) => a + Number(b), 0)} fila(s) ·{" "}
                    {c.ejecutadoPor ?? "trabajo diario"}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
