import { useCallback, useEffect, useState } from "react";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  Input,
  LoadingState,
  Select,
  Table,
  useToast,
} from "../ui";
import { useAuth } from "../../hooks/useAuth";
import { useCambiosSinGuardar } from "../../hooks/useCambiosSinGuardar";
import { Evento, estacionalidadApi } from "../../lib/estacionalidadApi";

// ---------------------------------------------------------------------
// EL CALENDARIO DE EVENTOS — prompt 13b, §3.1.
//
// EL DEFECTO QUE ESTO CIERRA, de la matriz de cobertura del 2026-11-30:
// la tabla, la semilla de Costa Rica (119 eventos) y los tres endpoints
// existían desde el 13b, y **ninguna pantalla los llamaba**.
// `estacionalidadApi.guardarEvento` y `borrarEvento` estaban escritos en
// el cliente y nadie los invocaba. El prompt pide «editable en
// Administración», y sin pantalla una clínica no podía cargar su
// remodelación, su cierre por vacaciones ni corregir las fechas de las
// vacaciones escolares de este año.
//
// ---------------------------------------------------------------------
// PARA QUÉ SIRVE DE VERDAD, Y POR ESO IMPORTA QUE SE PUEDA EDITAR
// ---------------------------------------------------------------------
//
// Los índices estacionales del 13b explican por qué diciembre vende más.
// Lo que NO pueden explicar solos es por qué ESTE mayo vendió poco: si
// la clínica estuvo cerrada dos semanas por una remodelación, el índice
// de mayo queda contaminado para siempre —y el año que viene la
// proyección va a esperar un mayo flojo que no tenía por qué serlo—.
// Cargar el evento es lo que permite que el cálculo lo tenga en cuenta.
//
// LO QUE DE LA PLATAFORMA NO SE TOCA: los feriados de Costa Rica y la
// Semana Santa calculada vienen de la semilla y se muestran como
// heredados. La clínica agrega los suyos; los de plataforma se marcan
// «por revisar» cuando hay que confirmar la fecha de ese año (las
// vacaciones escolares cambian).
// ---------------------------------------------------------------------

const ETIQUETA_TIPO: Record<Evento["tipo"], string> = {
  feriado: "Feriado",
  temporada: "Temporada",
  pago: "Día de pago",
  propio: "De la clínica",
};

const COLOR_TIPO: Record<Evento["tipo"], "info" | "neutral" | "success" | "warning"> = {
  feriado: "info",
  temporada: "neutral",
  pago: "success",
  propio: "warning",
};

export function PanelCalendarioEventos() {
  const toast = useToast();
  const { puede } = useAuth();
  const puedeEditar = puede("calendario_eventos.editar");

  const [anio, setAnio] = useState(new Date().getFullYear());
  const [eventos, setEventos] = useState<Evento[]>([]);
  const [porRevisar, setPorRevisar] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // El formulario del evento propio.
  const [nombre, setNombre] = useState("");
  const [tipo, setTipo] = useState<Evento["tipo"]>("propio");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [cierra, setCierra] = useState(false);
  const [nota, setNota] = useState("");
  const [editandoId, setEditandoId] = useState<string | null>(null);

  const cargar = useCallback(() => {
    setCargando(true);
    estacionalidadApi
      .eventos(anio)
      .then((r) => {
        setEventos(r.eventos);
        setPorRevisar(r.porRevisar);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "No se pudo cargar el calendario."))
      .finally(() => setCargando(false));
  }, [anio]);

  useEffect(cargar, [cargar]);

  const limpiar = () => {
    setEditandoId(null);
    setNombre("");
    setTipo("propio");
    setDesde("");
    setHasta("");
    setCierra(false);
    setNota("");
  };

  const guardar = async () => {
    if (nombre.trim().length < 3 || !desde) {
      toast.error("El evento necesita un nombre y una fecha de inicio.");
      return;
    }
    await estacionalidadApi.guardarEvento({
      id: editandoId ?? undefined,
      nombre: nombre.trim(),
      tipo,
      desde,
      // UN EVENTO DE UN SOLO DÍA no obliga a escribir la misma fecha dos
      // veces: si no se pone el final, es el mismo día.
      hasta: hasta || desde,
      cierra,
      nota: nota.trim() || null,
    });
    toast.exito(
      editandoId
        ? "Evento corregido. Vuelva a calcular la estacionalidad para que lo tenga en cuenta."
        : "Evento agregado. Vuelva a calcular la estacionalidad para que lo tenga en cuenta."
    );
    limpiar();
    cargar();
  };

  const { dialogo } = useCambiosSinGuardar({
    hayCambios: nombre.trim().length > 0 || desde !== "" || nota.trim().length > 0,
    onGuardar: guardar,
    queSePierde: "el evento que está cargando",
  });

  if (cargando) return <LoadingState />;
  if (error) return <p className="rounded-lg bg-background px-4 py-3 text-sm">{error}</p>;

  const propios = eventos.filter((e) => !e.deLaPlataforma);

  return (
    <div className="flex flex-col gap-4">
      {dialogo}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-3xl text-sm text-text-muted">
          Lo que pasó en la clínica y en el país, para que el cálculo de estacionalidad no confunda
          un cierre por remodelación con un mayo flojo. Los feriados de Costa Rica vienen cargados;
          agregue los de su clínica.
        </p>
        <div className="w-32">
          <Select
            label="Año"
            name="anioEventos"
            value={String(anio)}
            onChange={(e) => setAnio(Number(e.target.value))}
            options={[0, 1, 2, 3].map((i) => {
              const a = new Date().getFullYear() + 1 - i;
              return { value: String(a), label: String(a) };
            })}
          />
        </div>
      </div>

      {porRevisar > 0 && (
        <p className="rounded-lg bg-warning/20 px-4 py-3 text-sm text-text-primary">
          <strong>{porRevisar} evento(s) de este año están por revisar.</strong> Son los que cambian
          de fecha cada año —las vacaciones escolares, por ejemplo—: confirme las fechas para que la
          estacionalidad del año que viene las use bien.
        </p>
      )}

      {puedeEditar && (
        <Card>
          <CardTitle>{editandoId ? "Corregir el evento" : "Agregar un evento de la clínica"}</CardTitle>
          <CardDescription>
            Una remodelación, un cierre por vacaciones, una campaña, una feria del barrio. Lo que
            haya movido la demanda de esos días.
          </CardDescription>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Input
              label="Qué pasó"
              name="nombreEvento"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Remodelación de la sala de espera"
            />
            <Select
              label="Tipo"
              name="tipoEvento"
              value={tipo}
              onChange={(e) => setTipo(e.target.value as Evento["tipo"])}
              options={(Object.keys(ETIQUETA_TIPO) as Evento["tipo"][]).map((t) => ({
                value: t,
                label: ETIQUETA_TIPO[t],
              }))}
            />
            <Input
              label="Desde"
              name="desdeEvento"
              type="date"
              value={desde}
              onChange={(e) => setDesde(e.target.value)}
            />
            <Input
              label="Hasta (si duró un día, déjelo vacío)"
              name="hastaEvento"
              type="date"
              value={hasta}
              onChange={(e) => setHasta(e.target.value)}
            />
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Input
              label="Nota (opcional)"
              name="notaEvento"
              value={nota}
              onChange={(e) => setNota(e.target.value)}
            />
            <label className="flex items-end gap-2 pb-2 text-sm">
              <input type="checkbox" checked={cierra} onChange={(e) => setCierra(e.target.checked)} />
              <span>
                <strong>La clínica estuvo cerrada</strong> esos días (no es lo mismo que vender
                poco: con la clínica cerrada no había nada que vender, y el cálculo lo trata
                distinto)
              </span>
            </label>
          </div>
          <div className="mt-3 flex justify-end gap-2">
            {editandoId && (
              <Button variant="secondary" onClick={limpiar}>
                Cancelar
              </Button>
            )}
            <Button onClick={() => void guardar()}>
              {editandoId ? "Guardar los cambios" : "Agregar"}
            </Button>
          </div>
        </Card>
      )}

      <Card>
        <CardTitle>El calendario de {anio}</CardTitle>
        <CardDescription>
          {eventos.length} evento(s): {propios.length} de la clínica y{" "}
          {eventos.length - propios.length} de Vetline (los feriados del país).
        </CardDescription>
        <div className="mt-3">
          <Table
            data={eventos}
            rowKey={(e) => e.id}
            columns={[
              {
                key: "nombre",
                header: "Qué",
                render: (e: Evento) => (
                  <div>
                    <p className="font-semibold text-text-primary">{e.nombre}</p>
                    {e.nota && <p className="text-xs text-text-muted">{e.nota}</p>}
                  </div>
                ),
              },
              {
                key: "tipo",
                header: "Tipo",
                render: (e: Evento) => (
                  <Badge variant={COLOR_TIPO[e.tipo]}>{ETIQUETA_TIPO[e.tipo]}</Badge>
                ),
              },
              {
                key: "fechas",
                header: "Cuándo",
                render: (e: Evento) => (e.desde === e.hasta ? e.desde : `${e.desde} → ${e.hasta}`),
              },
              {
                key: "cierra",
                header: "",
                render: (e: Evento) =>
                  e.cierra ? <Badge variant="error">Cerrada</Badge> : null,
              },
              {
                key: "origen",
                header: "Origen",
                render: (e: Evento) =>
                  e.deLaPlataforma ? (
                    <span className="text-xs text-text-muted">
                      De Vetline{e.revisar ? " · por revisar" : ""}
                    </span>
                  ) : (
                    <span className="text-xs text-text-primary">De su clínica</span>
                  ),
              },
              {
                key: "acciones",
                header: "",
                render: (e: Evento) =>
                  puedeEditar ? (
                    <div className="flex gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setEditandoId(e.id);
                          setNombre(e.nombre);
                          setTipo(e.tipo);
                          setDesde(e.desde);
                          setHasta(e.hasta);
                          setCierra(e.cierra);
                          setNota(e.nota ?? "");
                        }}
                      >
                        {e.deLaPlataforma ? "Ajustar las fechas" : "Corregir"}
                      </Button>
                      {!e.deLaPlataforma && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            estacionalidadApi
                              .borrarEvento(e.id)
                              .then(() => {
                                toast.exito("Evento borrado.");
                                cargar();
                              })
                              .catch((err) =>
                                toast.error(
                                  err instanceof Error ? err.message : "No se pudo borrar."
                                )
                              )
                          }
                        >
                          Borrar
                        </Button>
                      )}
                    </div>
                  ) : null,
              },
            ]}
          />
        </div>
        {!puedeEditar && (
          <p className="mt-3 text-xs text-text-muted">
            Para agregar o corregir eventos hace falta el permiso «editar el calendario de
            eventos». Pídaselo a la dirección.
          </p>
        )}
      </Card>
    </div>
  );
}
