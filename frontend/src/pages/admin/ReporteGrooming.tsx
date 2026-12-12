import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { PageHeader } from "../../components/ui";
import { Button } from "../../components/ui/Button";
import { Card, CardDescription, CardTitle } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { KpiCard } from "../../components/ui/KpiCard";
import { Select } from "../../components/ui/Select";
import { Table, TableColumn } from "../../components/ui/Table";
import { FilaGrooming, ReporteGrooming as Datos, adminApi } from "../../lib/adminApi";
import { guardarComoArchivo } from "../../lib/descargas";
import { fechaHoyEnZona, formatearFechaCorta } from "../../lib/formatFecha";
import { useAuth } from "../../hooks/useAuth";

// ---------------------------------------------------------------------
// REPORTE DE GROOMING — pedido de Miguel del 10 de diciembre
// ---------------------------------------------------------------------
//
// «Cuántos grooming se hicieron, de qué, a quién y cuánto se cobró», por
// rango de fechas. La fuente es la misma que el resto del dinero: los
// cargos de venta. El relevamiento está escrito en
// `backend/src/reporteGroomingDatos.ts` —acá no se vuelve a explicar—,
// y el resumen es: en Medicavet el grooming existe solo como venta
// importada de Digital Vet, y lo identifica el nombre del servicio.
//
// LOS FILTROS VIVEN EN LA URL. Un reporte se comparte pegando el enlace;
// si el rango viviera solo en el estado, el enlace llevaría al mes en
// curso del que lo abre y no al que se quiso mostrar. Es el mismo
// criterio de «Vacunas por vencer».
//
// EL PACIENTE Y EL PROPIETARIO SON ENLACES A SU FICHA, con las rutas
// reales —`/pacientes/:id` y `/propietarios?id=`—, que son las que
// defiende `verificar_enlaces_a_fichas.mjs`. Seis enlaces de esta
// familia llevaban al Inicio hasta ayer.
// ---------------------------------------------------------------------

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// El mes se ancla al día de HOY EN LA ZONA DE LA CLÍNICA, no en UTC: a
// las 18:00 de Costa Rica el mes calculado en UTC ya rodó, y «Mes en
// curso» salía vacío el último día del mes. Mismo arreglo que el reporte
// de atenciones.
function primerDia(offset: number, zona: string | null): Date {
  const [a, m] = fechaHoyEnZona(zona).split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + offset, 1));
}

function ultimoDia(offset: number, zona: string | null): Date {
  const [a, m] = fechaHoyEnZona(zona).split("-").map(Number);
  return new Date(Date.UTC(a, m + offset, 0));
}

function colones(monto: string): string {
  const n = Math.round(Number(monto));
  return Number.isFinite(n) ? `₡${n.toLocaleString("es-CR")}` : "—";
}

const PAGO_LEGIBLE: Record<string, string> = {
  cobrada: "Cobrado",
  abierta: "Pendiente de cobro",
};

export function ReporteGrooming() {
  const { zonaHoraria } = useAuth();
  const [params, setParams] = useSearchParams();

  const desde = params.get("desde") ?? iso(primerDia(0, zonaHoraria));
  const hasta = params.get("hasta") ?? iso(ultimoDia(0, zonaHoraria));
  const realizadoPor = params.get("realizadoPor") ?? "";

  const [datos, setDatos] = useState<Datos | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [descargando, setDescargando] = useState(false);

  const cambiar = (clave: string, valor: string): void => {
    const siguientes = new URLSearchParams(params);
    // SE FIJAN LOS TRES, no solo el que cambió: si `desde` y `hasta`
    // vinieran del valor por omisión, al mover el filtro de quién la URL
    // quedaría con un solo parámetro y el rango se recalcularía.
    siguientes.set("desde", desde);
    siguientes.set("hasta", hasta);
    if (realizadoPor) siguientes.set("realizadoPor", realizadoPor);
    if (valor) siguientes.set(clave, valor);
    else siguientes.delete(clave);
    setParams(siguientes, { replace: true });
  };

  const atajo = (offset: number): void => {
    const siguientes = new URLSearchParams(params);
    siguientes.set("desde", iso(primerDia(offset, zonaHoraria)));
    siguientes.set("hasta", iso(ultimoDia(offset, zonaHoraria)));
    setParams(siguientes, { replace: true });
  };

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    setError(null);
    adminApi
      .obtenerReporteGrooming(desde, hasta, realizadoPor || undefined)
      .then((d) => {
        if (vivo) setDatos(d);
      })
      .catch((e: unknown) => {
        if (vivo) setError(e instanceof Error ? e.message : "No pudimos generar el reporte.");
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [desde, hasta, realizadoPor]);

  const descargar = async (): Promise<void> => {
    setDescargando(true);
    try {
      const { blob, filename } = await adminApi.descargarReporteGroomingPdf(
        desde,
        hasta,
        realizadoPor || undefined
      );
      guardarComoArchivo(blob, filename ?? `reporte-grooming_${desde}_${hasta}.pdf`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos generar el PDF.");
    } finally {
      setDescargando(false);
    }
  };

  const columnas: TableColumn<FilaGrooming>[] = [
    {
      key: "fecha",
      header: "Fecha",
      render: (f) => formatearFechaCorta(f.fecha, zonaHoraria),
    },
    {
      key: "paciente",
      header: "Paciente",
      render: (f) =>
        f.pacienteId ? (
          <Link to={`/pacientes/${f.pacienteId}`} className="text-primary hover:underline">
            {f.pacienteNombre ?? "sin nombre"}
          </Link>
        ) : (
          <span className="text-text-muted">sin paciente</span>
        ),
    },
    {
      key: "especie",
      header: "Especie y raza",
      render: (f) => [f.especie, f.raza].filter(Boolean).join(" · ") || "—",
    },
    {
      key: "propietario",
      header: "Propietario",
      render: (f) =>
        f.propietarioId ? (
          <Link to={`/admin/propietarios?id=${f.propietarioId}`} className="text-primary hover:underline">
            {f.propietarioNombre ?? "sin nombre"}
          </Link>
        ) : (
          <span className="text-text-muted">{f.propietarioNombre ?? "mostrador"}</span>
        ),
    },
    { key: "servicio", header: "Servicio", render: (f) => f.servicio },
    {
      key: "quien",
      header: "Quién lo hizo",
      render: (f) => f.realizadoPorNombre ?? <span className="text-text-muted">no registrado</span>,
    },
    {
      key: "monto",
      header: "Monto",
      render: (f) => <span className="tabular-nums">{colones(f.monto)}</span>,
    },
    {
      key: "pago",
      header: "Pago",
      render: (f) => PAGO_LEGIBLE[f.estadoPago] ?? f.estadoPago,
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        titulo="Reporte de Grooming"
        subtitulo="Los servicios de estética y aseo del período, con su monto y su cobro."
        padre={{ etiqueta: "Reportes", a: "/reportes" }}
        secundarias={
          <Button variant="secondary" onClick={() => void descargar()} disabled={descargando}>
            {descargando ? "Generando…" : "Descargar PDF"}
          </Button>
        }
      />

      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <Input
            label="Desde"
            type="date"
            value={desde}
            onChange={(e) => cambiar("desde", e.target.value)}
          />
          <Input
            label="Hasta"
            type="date"
            value={hasta}
            onChange={(e) => cambiar("hasta", e.target.value)}
          />
          <Select
            label="Quién lo hizo"
            value={realizadoPor}
            onChange={(e) => cambiar("realizadoPor", e.target.value)}
            placeholder="Todos"
            options={(datos?.quienes ?? []).map((q) => ({ value: q.id, label: q.nombre }))}
          />
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => atajo(0)}>
              Mes en curso
            </Button>
            <Button variant="secondary" onClick={() => atajo(-1)}>
              Mes anterior
            </Button>
          </div>
        </div>
      </Card>

      {error && (
        <Card>
          <p className="text-sm text-error">{error}</p>
        </Card>
      )}

      {datos && (
        <>
          {/* CADA TARJETA DECLARA DE DÓNDE SALE SU COLOR —`metrica`,
              `modulo` o `estado`—, que es lo que pide
              `verificar_tarjetas_con_color.mjs`. Una tarjeta sin eso
              queda gris y las cuatro se leen como la misma cifra
              repetida. El monto y el ticket usan las métricas del mapa
              compartido, así que son del mismo color que en los
              gráficos de dinero. */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {/* SERVICIOS VENDIDOS, NO LÍNEAS. Una línea de cantidad 2
                son dos servicios; contarla como una era la mitad de la
                diferencia con Digital Vet (22 contra 24 en diciembre).
                Las líneas se dicen abajo, para que la diferencia se vea
                en vez de sorprender a quien compare. */}
            <KpiCard
              titulo="Servicios de grooming"
              valor={String(datos.total)}
              modulo="ventas"
              icono="caja"
              variacionPorcentaje={null}
              detalle={
                datos.lineas !== datos.total ? `En ${datos.lineas} líneas de venta` : undefined
              }
            />
            <KpiCard
              titulo="Subtotal (sin IVA)"
              valor={colones(datos.montoTotal)}
              metrica="ingresos"
              variacionPorcentaje={null}
              detalle={`IVA ${colones(datos.ivaTotal)} · Total ${colones(datos.totalConIva)}`}
            />
            <KpiCard
              titulo="Promedio por servicio"
              valor={colones(datos.promedioPorServicio)}
              metrica="ticket_promedio"
              variacionPorcentaje={null}
              detalle={`Por cuenta: ${colones(datos.ticketPromedio)}`}
            />
            <KpiCard
              titulo="Cobrado"
              valor={colones(
                datos.porEstadoPago.find((e) => e.estado === "cobrada")?.monto ?? "0"
              )}
              estado="exito"
              variacionPorcentaje={null}
              detalle={`Pendiente: ${colones(
                datos.porEstadoPago.find((e) => e.estado === "abierta")?.monto ?? "0"
              )}`}
            />
          </div>

          {/* EL CORTE DE UÑAS, INCLUIDO PERO APARTE (11 de diciembre).
              Va en los totales porque se cobra y es grooming; se
              muestra separado porque mezclar un grooming completo con
              un corte de uñas da un promedio que no es el de ninguno de
              los dos. Y el reporte lo dice, que era el pedido: que se
              sepa si está incluido. */}
          {datos.porTipo.length > 0 && (
            <Card>
              <CardTitle>Grooming completo y corte de uñas</CardTitle>
              <CardDescription>
                El corte de uñas está <strong>incluido</strong> en los totales de arriba. Acá va
                separado para poder leer cada uno por su lado.
              </CardDescription>
              <ul className="mt-3 space-y-1 text-sm">
                {datos.porTipo.map((t) => (
                  <li key={t.tipo} className="flex flex-wrap justify-between gap-2">
                    <span className="text-text-primary">
                      {t.tipo === "unas" ? "Corte de uñas" : "Grooming completo"}{" "}
                      <span className="text-text-muted">({t.cantidad})</span>
                    </span>
                    <span className="text-text-muted">
                      {colones(t.monto)} <span className="text-xs">+ IVA {colones(t.iva)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {/* LOS DÍAS SIN VENTAS. Es lo único que puede explicar una
              diferencia con el sistema anterior sin que sea un defecto
              nuestro, y hasta hoy el reporte lo callaba: cada vez que
              alguien comparaba, volvía a abrirse la misma pregunta.
              Se dice como hecho —no hay ventas ese día— y no como
              interpretación: puede ser un día cerrado. */}
          {datos.diasSinVentas.length > 0 && (
            <Card>
              <CardTitle>Días del período sin ventas registradas</CardTitle>
              <CardDescription>
                Pueden ser días cerrados o días que todavía no se importaron. Lo último registrado
                es {datos.ultimoDiaConVentas ?? "nada"}.
              </CardDescription>
              <p className="mt-2 flex flex-wrap gap-2">
                {datos.diasSinVentas.map((d) => (
                  <span key={d} className="rounded-lg bg-warning/15 px-2 py-1 text-sm">
                    {d}
                  </span>
                ))}
              </p>
            </Card>
          )}

          {/* LO QUE SE RECONOCIÓ POR EL NOMBRE SE DICE, CON EL CAMINO
              PARA ARREGLARLO. Un reporte que acierta por el nombre del
              servicio y no lo dice es un reporte que el día que entre un
              servicio nuevo deja de acertar en silencio. */}
          {datos.reconocidasPorNombre > 0 && (
            <Card>
              <p className="text-sm text-text-muted">
                <strong className="text-text-primary">
                  {datos.reconocidasPorNombre} de {datos.lineas}
                </strong>{" "}
                líneas se reconocieron por el nombre del servicio, porque su línea de negocio no
                está marcada como grooming en el catálogo. Marcala en{" "}
                <Link to="/inventario/servicios" className="text-primary hover:underline">
                  Catálogo de servicios
                </Link>{" "}
                y todos los reportes por línea de negocio van a coincidir.
              </p>
            </Card>
          )}

          <div className="grid gap-3 lg:grid-cols-2">
            <Card>
              <CardTitle>Por servicio</CardTitle>
              <ul className="mt-2 space-y-1 text-sm">
                {datos.porServicio.length === 0 && (
                  <li className="text-text-muted">Sin servicios en el período.</li>
                )}
                {datos.porServicio.map((s) => (
                  <li key={s.servicio} className="flex justify-between gap-4">
                    <span>
                      {s.servicio} <span className="text-text-muted">({s.cantidad})</span>
                    </span>
                    <span className="tabular-nums font-medium">{colones(s.monto)}</span>
                  </li>
                ))}
              </ul>
            </Card>
            <Card>
              <CardTitle>Por quién lo hizo</CardTitle>
              <ul className="mt-2 space-y-1 text-sm">
                {datos.porQuienLoHizo.length === 0 && (
                  <li className="text-text-muted">
                    Ninguna línea registra quién lo hizo. Lo importado de Digital Vet no trae ese
                    dato; las ventas hechas en Vetline sí lo guardan.
                  </li>
                )}
                {datos.porQuienLoHizo.map((q) => (
                  <li key={q.nombre} className="flex justify-between gap-4">
                    <span>
                      {q.nombre} <span className="text-text-muted">({q.cantidad})</span>
                    </span>
                    <span className="tabular-nums font-medium">{colones(q.monto)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          <Card>
            <CardTitle>Detalle</CardTitle>
            <div className="mt-2 overflow-x-auto">
              <Table
                columns={columnas}
                data={datos.filas}
                rowKey={(f) => f.cargoId}
                emptyMessage={
                  cargando ? "Cargando…" : "No hubo servicios de grooming en este período."
                }
              />
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
