import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Badge, Button, Card, CardDescription, CardTitle, Input, LoadingState, useToast } from "../ui";
import { KpiCard } from "../ui/KpiCard";
import {
  IndicadoresCliente,
  Oportunidad,
  Tarea,
  crmGestionApi,
} from "../../lib/crmGestionApi";
import { abrirChat } from "../../lib/chatApi";
import { useAuth } from "../../hooks/useAuth";
import { useCambiosSinGuardar } from "../../hooks/useCambiosSinGuardar";

// ---------------------------------------------------------------------
// LA FICHA 360 DEL CLIENTE — prompt 14, §1 y §6.
//
// EL DEFECTO QUE ESTO CIERRA, y lo encontró la matriz de cobertura del
// 2026-11-30: `GET /crm/cliente/:id` devolvía indicadores, oportunidades
// y tareas desde que se construyó el 14, y **ninguna pantalla lo
// llamaba**. `crmGestionApi.cliente()` tenía cero consumidores. La ficha
// del cliente mostraba el panel del 12 —gasto, saldo, preventivos— y
// nada de lo que el 14 calculó. Por la §12 de la guía, una pantalla a la
// que no se llega no existe: el §1 del prompt estaba hecho a medias y
// parecía completo.
//
// VA DENTRO DE LA FICHA DEL CLIENTE, no en una pantalla nueva. El prompt
// lo dice con todas las letras: «la ficha es el dashboard del cliente
// del 12, EXTENDIDO, no una pantalla nueva».
//
// ---------------------------------------------------------------------
// LO QUE ESTA PANTALLA NO PUEDE DEJAR DE DECIR
// ---------------------------------------------------------------------
//
//   1. CADA INDICADOR CON SU EXPLICACIÓN. «Riesgo alto» sin decir por
//      qué es una etiqueta que nadie puede discutir —ni corregir—. El
//      backend manda la `lectura` de cada uno y acá se muestra, no se
//      resume.
//   2. QUE EL VALOR DE VIDA PROYECTADO ES UN SUPUESTO. Viaja con su
//      `supuesto` escrito y se muestra debajo del número.
//   3. QUE LA PROPENSIÓN ES DE LOS PARECIDOS, no de esta persona: sale
//      de la afinidad del 13 sobre clientes con el mismo
//      comportamiento. Decirlo evita que alguien lea «alta» como «este
//      cliente va a comprar».
//   4. QUE UNA OPORTUNIDAD NO ES UNA VENTA. Es algo que el sistema
//      detectó y que alguien tiene que trabajar; por eso cada una tiene
//      su botón de contactar o descartar con motivo.
// ---------------------------------------------------------------------

const colones = (n: number) =>
  new Intl.NumberFormat("es-CR", {
    style: "currency",
    currency: "CRC",
    maximumFractionDigits: 0,
  }).format(n);

const ETIQUETA_RIESGO: Record<string, string> = {
  bajo: "Riesgo bajo",
  medio: "Riesgo medio",
  alto: "Riesgo alto",
  sin_historial: "Sin historial todavía",
};

export function Ficha360({
  propietarioId,
  pacientes,
}: {
  propietarioId: string;
  /** Para las acciones rápidas que necesitan una mascota. */
  pacientes?: Array<{ id: string; nombre: string }>;
}) {
  const toast = useToast();
  const navegar = useNavigate();
  const { puede } = useAuth();
  const [indicadores, setIndicadores] = useState<IndicadoresCliente | null>(null);
  const [oportunidades, setOportunidades] = useState<Oportunidad[]>([]);
  const [tareas, setTareas] = useState<Tarea[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nuevaTarea, setNuevaTarea] = useState("");
  const [registrando, setRegistrando] = useState<"llamada" | "visita" | null>(null);
  const [resultado, setResultado] = useState("");

  const cargar = useCallback(() => {
    setCargando(true);
    crmGestionApi
      .cliente(propietarioId)
      .then((r) => {
        setIndicadores(r.indicadores);
        setOportunidades(r.oportunidades.filter((o) => o.estado === "abierta"));
        setTareas(r.tareas.filter((t) => t.estado === "abierta"));
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "No se pudo cargar."))
      .finally(() => setCargando(false));
  }, [propietarioId]);

  useEffect(cargar, [cargar]);

  /**
   * LOS DOS CAMPOS DE ESTA FICHA SÍ SON DATOS QUE SE PUEDEN PERDER: una
   * tarea escrita y no creada, y el resultado de una llamada que acaba
   * de terminar. Lo segundo es lo que más duele: nadie se acuerda
   * después de qué dijo el cliente por teléfono.
   *
   * El diálogo ofrece GUARDAR, y guardar significa lo que haya escrito:
   * la tarea si hay tarea, el contacto si hay contacto.
   */
  const guardarLoEscrito = async () => {
    if (nuevaTarea.trim().length >= 4) {
      await crmGestionApi.crearTarea({ propietarioId, titulo: nuevaTarea.trim() });
      setNuevaTarea("");
    }
    if (registrando && resultado.trim().length >= 4) {
      await crmGestionApi.registrarContacto({
        propietarioId,
        tipo: registrando,
        resultado: resultado.trim(),
      });
      setRegistrando(null);
      setResultado("");
    }
    cargar();
  };

  const { dialogo } = useCambiosSinGuardar({
    hayCambios: nuevaTarea.trim().length > 0 || resultado.trim().length > 0,
    onGuardar: guardarLoEscrito,
    queSePierde: "lo que anotó de este cliente",
  });

  if (cargando) return <LoadingState />;
  if (error)
    return (
      <p className="rounded-lg bg-background px-4 py-3 text-sm text-text-muted">
        {/* SIN `crm.ver` NO SE MUESTRA UNA TABLA VACÍA: se dice qué falta.
            El 403 del backend llega como mensaje y se lee tal cual. */}
        {error}
      </p>
    );

  const v = indicadores?.valorDeVida;
  const r = indicadores?.riesgo;

  return (
    <div className="flex flex-col gap-5">
      {dialogo}

      {/* --- §6: LOS INDICADORES, CADA UNO CON SU EXPLICACIÓN --- */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          titulo="Margen acumulado"
          // SIN NINGÚN COSTO CARGADO NO SE MUESTRA UN NÚMERO.
          //
          // El backend manda `margenAcumulado: null` cuando ninguno de
          // los cargos del cliente tiene costo. Antes la tarjeta decía
          // «Margen acumulado ₡3 356 283» justo al lado de «Ingresos
          // acumulados ₡3 356 283» —el caso de Medicavet, donde las
          // ventas se importaron y no hay movimiento de inventario del
          // cual sacar un costo— y eso le dice a la clínica que gana el
          // 100 %.
          valor={
            v && v.margenAcumulado === null
              ? "sin costo cargado"
              : colones(v?.margenAcumulado ?? 0)
          }
          metrica="margen"
          // EL DETALLE DICE CON QUÉ COSTO ESTÁ CALCULADO cuando es
          // estimado. Un margen con el costo de lista no es el margen, y
          // mostrarlo sin decirlo es cómo alguien decide un precio con un
          // número que no era.
          detalle={
            v && v.margenAcumulado === null
              ? `Los ${v.cargos} cargo(s) de este cliente no tienen costo: ` +
                `cárguelo en el catálogo y el margen aparece solo`
              : `De ${colones(v?.gastoAcumulado ?? 0)} gastados` +
                (v && v.cargosConCostoEstimado > 0
                  ? ` · ${v.cargosConCostoEstimado} cargo(s) con costo estimado`
                  : (v && v.cargosSinCosto > 0
                      ? ` · ${v.cargosSinCosto} sin costo, afuera del margen`
                      : ""))
          }
          valorEstado={
            v && (v.margenAcumulado === null || v.cargosConCostoEstimado > 0 || v.cargosSinCosto > 0)
              ? "aviso"
              : "normal"
          }
        />
        <KpiCard
          titulo="Veces que vino"
          valor={String(v?.visitas.diasConCompra ?? 0)}
          metrica="clientes_nuevos"
          // LAS DOS CIFRAS, y la de arriba es la que la clínica llama
          // «visitas»: días en que vino. Las cuentas de caja se dicen
          // aparte y solo cuando no coinciden, porque entonces alguien va
          // a querer saber por qué los dos números no son el mismo.
          detalle={
            v && v.visitas.cuentas !== v.visitas.diasConCompra
              ? `Días con compra. En ${v.visitas.cuentas} cuentas de caja: pagó aparte más de una vez el mismo día.`
              : "Días distintos en que vino y dejó dinero"
          }
        />
        <KpiCard
          titulo="Valor proyectado"
          valor={v?.proyeccion === null || v?.proyeccion === undefined ? "—" : colones(v.proyeccion)}
          metrica="ingresos"
          // EL SUPUESTO, DEBAJO DEL NÚMERO. Una proyección sin su
          // supuesto se lee como un dato medido.
          detalle={v?.supuesto ?? "Sin historial suficiente para proyectar"}
          valorEstado={v?.proyeccion === null ? "neutro" : "normal"}
        />
        <KpiCard
          titulo="Riesgo de no volver"
          valor={ETIQUETA_RIESGO[r?.nivel ?? "sin_historial"]}
          metrica="clientes_nuevos"
          detalle={
            r?.diasSinVenir === null
              ? "Nunca vino"
              : `${r?.diasSinVenir} días sin venir · suele venir cada ${r?.intervaloHabitual ?? "—"}`
          }
          valorEstado={
            r?.nivel === "alto" ? "error" : r?.nivel === "medio" ? "aviso" : "normal"
          }
        />
      </div>

      {(v?.lectura || r?.lectura) && (
        <div className="flex flex-col gap-1 rounded-lg bg-background px-4 py-3 text-sm text-text-primary">
          {v?.lectura && <p>{v.lectura}</p>}
          {r?.lectura && <p>{r.lectura}</p>}
        </div>
      )}

      {(indicadores?.propension?.length ?? 0) > 0 && (
        <Card>
          <CardTitle>Qué le podría interesar</CardTitle>
          <CardDescription>
            Sale de lo que compran los clientes con un comportamiento parecido (el análisis de
            afinidad del 13). <strong>Es de los parecidos, no de esta persona</strong>: «alta» no
            significa que vaya a comprar, significa que vale la pena ofrecérselo.
          </CardDescription>
          <ul className="mt-3 flex flex-col gap-2">
            {indicadores!.propension.map((p) => (
              <li key={p.linea} className="flex items-start justify-between gap-3 text-sm">
                <span>
                  <Badge
                    variant={p.nivel === "alta" ? "success" : p.nivel === "media" ? "info" : "neutral"}
                  >
                    {p.nivel}
                  </Badge>{" "}
                  <span className="font-semibold text-text-primary">{p.linea}</span>
                </span>
                <span className="text-right text-xs text-text-muted">{p.lectura}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* --- §1: LAS OPORTUNIDADES ABIERTAS --- */}
      <Card>
        <CardTitle>Oportunidades abiertas ({oportunidades.length})</CardTitle>
        <CardDescription>
          Lo que el sistema detectó y alguien tiene que trabajar. Una oportunidad no es una venta:
          es una llamada por hacer.
        </CardDescription>
        {oportunidades.length === 0 ? (
          <p className="mt-3 text-sm text-text-muted">Ninguna abierta para este cliente.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2">
            {oportunidades.map((o) => (
              <li key={o.id} className="rounded-lg bg-background p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-text-primary">{o.titulo}</p>
                    <p className="text-xs text-text-muted">
                      {o.paciente ? `${o.paciente} · ` : ""}
                      {o.origen}
                      {o.valorEstimado !== null ? ` · ${colones(o.valorEstimado)}` : " · sin estimar"}
                      {o.responsable ? ` · ${o.responsable}` : " · sin responsable"}
                    </p>
                    {o.detalle && <p className="mt-1 text-sm text-text-primary">{o.detalle}</p>}
                  </div>
                  {puede("crm.contactar") && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        crmGestionApi
                          .contactada(o.id, "Contactado desde la ficha del cliente")
                          .then(() => {
                            toast.exito("Anotado como contactado.");
                            cargar();
                          })
                          .catch((e) =>
                            toast.error(e instanceof Error ? e.message : "No se pudo.")
                          )
                      }
                    >
                      Ya lo contacté
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* --- §1: LAS TAREAS ABIERTAS, CON SU RESPONSABLE --- */}
      <Card>
        <CardTitle>Tareas abiertas ({tareas.length})</CardTitle>
        <CardDescription>Quién tiene que hacer qué con este cliente, y para cuándo.</CardDescription>
        {tareas.length === 0 ? (
          <p className="mt-3 text-sm text-text-muted">Ninguna.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2">
            {tareas.map((t) => (
              <li key={t.id} className="flex items-start justify-between gap-3 rounded-lg bg-background p-3">
                <div className="min-w-0">
                  <p className="font-semibold text-text-primary">{t.titulo}</p>
                  <p className="text-xs text-text-muted">
                    {t.responsable ?? "Sin responsable"}
                    {t.vence ? ` · vence el ${t.vence}` : ""}
                    {t.paciente ? ` · ${t.paciente}` : ""}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    crmGestionApi
                      .cerrarTarea(t.id, "hecha", "Cerrada desde la ficha del cliente")
                      .then(() => {
                        toast.exito("Tarea cerrada.");
                        cargar();
                      })
                      .catch((e) => toast.error(e instanceof Error ? e.message : "No se pudo."))
                  }
                >
                  Hecha
                </Button>
              </li>
            ))}
          </ul>
        )}

        {/* Crear una tarea sin salir de la ficha: es el §1. */}
        <div className="mt-3 flex items-end gap-2">
          <div className="flex-1">
            <Input
              label="Una tarea nueva para este cliente"
              name="nuevaTarea"
              value={nuevaTarea}
              onChange={(e) => setNuevaTarea(e.target.value)}
              placeholder="Llamarla para el control de Luna"
            />
          </div>
          <Button
            disabled={nuevaTarea.trim().length < 4}
            onClick={() =>
              crmGestionApi
                .crearTarea({ propietarioId, titulo: nuevaTarea.trim() })
                .then(() => {
                  setNuevaTarea("");
                  toast.exito("Tarea creada.");
                  cargar();
                })
                .catch((e) => toast.error(e instanceof Error ? e.message : "No se pudo."))
            }
          >
            Crear
          </Button>
        </div>
      </Card>

      {/* --- §1: LAS ACCIONES RÁPIDAS --- */}
      <Card>
        <CardTitle>Acciones rápidas</CardTitle>
        <CardDescription>
          Lo que se hace con un cliente delante, sin salir de su ficha.
        </CardDescription>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => navegar("/agenda/calendario")}>
            Agendar
          </Button>
          <Button variant="secondary" onClick={() => navegar("/inventario/venta-mostrador")}>
            Venderle algo
          </Button>
          <Button
            variant="secondary"
            onClick={() => abrirChat({ texto: "Sobre este cliente: " })}
          >
            Mensaje al equipo
          </Button>
          {puede("crm.contactar") && (
            <>
              <Button variant="secondary" onClick={() => setRegistrando("llamada")}>
                Registrar una llamada
              </Button>
              <Button variant="secondary" onClick={() => setRegistrando("visita")}>
                Registrar una visita
              </Button>
            </>
          )}
        </div>

        {registrando && (
          <div className="mt-3 rounded-lg bg-background p-3">
            <p className="text-sm font-semibold text-text-primary">
              {registrando === "llamada" ? "¿Qué pasó en la llamada?" : "¿Qué pasó en la visita?"}
            </p>
            <p className="text-xs text-text-muted">
              Queda en la línea de tiempo del cliente, con su fecha y su autor. Es lo que permite
              que el próximo que lo atienda sepa qué se le dijo.
            </p>
            <div className="mt-2 flex items-end gap-2">
              <div className="flex-1">
                <Input
                  label="Resultado"
                  name="resultadoContacto"
                  value={resultado}
                  onChange={(e) => setResultado(e.target.value)}
                />
              </div>
              <Button
                disabled={resultado.trim().length < 4}
                onClick={() =>
                  crmGestionApi
                    .registrarContacto({
                      propietarioId,
                      tipo: registrando,
                      resultado: resultado.trim(),
                    })
                    .then(() => {
                      toast.exito("Anotado en la línea de tiempo.");
                      setRegistrando(null);
                      setResultado("");
                      cargar();
                    })
                    .catch((e) => toast.error(e instanceof Error ? e.message : "No se pudo."))
                }
              >
                Guardar
              </Button>
              <Button variant="secondary" onClick={() => setRegistrando(null)}>
                Cancelar
              </Button>
            </div>
          </div>
        )}
        {pacientes && pacientes.length === 0 && (
          <p className="mt-2 text-xs text-text-muted">
            Este cliente no tiene mascotas cargadas: agréguele una desde la pestaña de datos.
          </p>
        )}
      </Card>
    </div>
  );
}
