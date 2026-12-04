import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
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
  ResultadoDeLlamada,
  crmGestionApi,
} from "../../lib/crmGestionApi";
import { pacientesApi } from "../../lib/pacientesApi";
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

  const cargar = () => {
    setCargando(true);
    crmGestionApi
      .porRecuperar({ pagina: nPagina, q: texto })
      .then(setPagina)
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setCargando(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(cargar, [nPagina, texto]);

  useEffect(() => {
    crmGestionApi
      .resultadosDeLlamada()
      .then((r) => setResultados(r.resultados))
      .catch(() => setResultados([]));
  }, []);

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
                    key: "seguimiento",
                    header: "Seguimiento",
                    render: (f) =>
                      f.seguimiento ? (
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
            to={`/propietarios/${cliente.propietarioId}`}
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
