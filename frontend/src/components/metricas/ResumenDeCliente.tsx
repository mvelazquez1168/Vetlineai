import { useEffect, useState } from "react";
import { Badge } from "../ui/Badge";
import { EmptyState } from "../ui/EmptyState";
import { LoadingState } from "../ui/LoadingState";
import { Table } from "../ui/Table";
import { ChartBarras } from "../ui/charts";
import { KpiCard } from "../ui/KpiCard";
import { Bloque } from "./Bloque";
import { ResumenCliente, metricasApi } from "../../lib/metricasApi";
import { colorDeLinea, ETIQUETA_LINEA_NEGOCIO, LineaNegocio } from "../../lib/paletaDatos";
import { formatearFechaCorta } from "../../lib/formatFecha";
import { useAuth } from "../../hooks/useAuth";

// ---------------------------------------------------------------------
// §4 — EL RESUMEN DEL CLIENTE.
//
// La pestaña «Resumen» de la ficha, que anticipa la ficha 360 del 14 con
// lo que YA existe. Los bloques que dependen del 14 —oportunidades,
// respuesta a campañas— no se dibujan vacíos: cuando el 14 los
// construya, aparecen.
// ---------------------------------------------------------------------

const colones = (n: number) =>
  new Intl.NumberFormat("es-CR", {
    style: "currency",
    currency: "CRC",
    maximumFractionDigits: 0,
  }).format(n);

function etiquetaLinea(linea: string): string {
  return (
    ETIQUETA_LINEA_NEGOCIO[linea as LineaNegocio] ??
    (linea === "sin_linea" ? "Sin línea asignada" : linea)
  );
}

export function ResumenDeCliente({ propietarioId }: { propietarioId: string }) {
  const { zonaHoraria } = useAuth();
  const [datos, setDatos] = useState<ResumenCliente | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    metricasApi
      .cliente(propietarioId)
      .then((d) => vivo && setDatos(d))
      .catch((e) => vivo && setError(e instanceof Error ? e.message : "No se pudo cargar."));
    return () => {
      vivo = false;
    };
  }, [propietarioId]);

  if (error) return <EmptyState titulo="No se pudo cargar" texto={error} icono="aviso" />;
  if (!datos) return <LoadingState />;

  return (
    <div className="space-y-5">
      {/* LAS CUATRO TARJETAS, con el componente común (guía §4.7, «todo
          lleva color»). Antes eran un `Dato` local en blanco y negro:
          cinco tarjetas grises donde el saldo vencido se leía igual que
          la fecha de la última visita.

          CADA CIFRA DICE SI PIDE ATENCIÓN. El saldo pendiente va en
          ámbar si hay algo pendiente y en rojo si hay algo vencido; el
          cero va en neutro, porque no deber nada no es una alarma. */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          titulo="Gasto acumulado"
          metrica="ingresos"
          icono="caja"
          valor={colones(datos.gastoAcumulado)}
          vacio={
            datos.gastoAcumulado === 0
              ? { texto: "Todavía no compró nada.", icono: "caja" }
              : undefined
          }
        />
        <KpiCard
          titulo="Saldo pendiente"
          metrica={datos.saldoVencido > 0 ? "vencido" : "saldo"}
          icono={datos.saldoPendiente > 0 ? "aviso" : "caja"}
          estado={datos.saldoVencido > 0 ? "error" : datos.saldoPendiente > 0 ? "aviso" : undefined}
          valor={colones(datos.saldoPendiente)}
          valorEstado={
            datos.saldoVencido > 0 ? "error" : datos.saldoPendiente > 0 ? "aviso" : "neutro"
          }
          detalle={
            datos.saldoVencido > 0 ? `${colones(datos.saldoVencido)} vencido` : "nada vencido"
          }
        />
        <KpiCard
          titulo="Visitas"
          metrica="atenciones"
          icono="clinico"
          valor={String(datos.visitas)}
          valorEstado={datos.visitas === 0 ? "neutro" : "normal"}
          detalle={
            datos.frecuenciaDias !== null
              ? `una cada ${datos.frecuenciaDias} días`
              : "primera visita"
          }
        />
        <KpiCard
          titulo="Última visita"
          metrica="citas"
          icono="hora"
          valor={
            datos.ultimaVisita ? formatearFechaCorta(datos.ultimaVisita, zonaHoraria) : "nunca"
          }
          valorEstado={datos.ultimaVisita ? "normal" : "neutro"}
          detalle={
            datos.primeraVisita
              ? `cliente desde ${formatearFechaCorta(datos.primeraVisita, zonaHoraria)}`
              : undefined
          }
        />
      </div>

      {/* EL VALOR DEL CLIENTE. El margen aparece solo con permiso de
          costos; el proyectado es del 14 y no se inventa acá. */}
      <Bloque
        titulo="Valor del cliente"
        descripcion={
          datos.valor.margen === null
            ? "El margen requiere el permiso de ver costos."
            : datos.valor.sinCosto > 0
              ? `${datos.valor.sinCosto} ítem(s) sin costo cargado quedan fuera del margen.`
              : undefined
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <KpiCard
            titulo="Ingresos acumulados"
            metrica="ingresos"
            icono="caja"
            valor={colones(datos.valor.ingresos)}
            valorEstado={datos.valor.ingresos === 0 ? "neutro" : "normal"}
          />
          {datos.valor.margen !== null && (
            <KpiCard
              titulo="Margen acumulado"
              metrica="utilidad"
              icono="reportes"
              valor={colones(datos.valor.margen)}
              // Un margen negativo es el único caso en que este número
              // es una alarma: la clínica pierde plata con este cliente.
              valorEstado={
                datos.valor.margen < 0 ? "error" : datos.valor.margen === 0 ? "neutro" : "exito"
              }
            />
          )}
        </div>
      </Bloque>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Bloque titulo="En qué gasta">
          <ChartBarras
            datos={datos.gastoPorLinea.map((l) => ({
              etiqueta: etiquetaLinea(l.linea),
              valor: l.monto,
              color: colorDeLinea(l.linea),
            }))}
            orientacion="horizontal"
            alto={Math.max(160, datos.gastoPorLinea.length * 40)}
            formatearValor={colones}
            mensajeVacio="Todavía no compró nada."
          />
        </Bloque>

        <Bloque titulo="Los últimos doce meses">
          <ChartBarras
            datos={datos.tendencia.map((t) => ({ etiqueta: t.mes, valor: t.monto }))}
            alto={200}
            formatearValor={colones}
            mensajeVacio="Sin compras en el último año."
          />
        </Bloque>
      </div>

      <Bloque titulo="Sus mascotas">
        <Table
          columns={[
            { key: "nombre", header: "Nombre", render: (m) => m.nombre },
            { key: "especie", header: "Especie", render: (m) => m.especie },
            {
              key: "estado",
              header: "Estado",
              render: (m) => (
                <Badge variant={m.estado === "activo" ? "success" : "neutral"}>{m.estado}</Badge>
              ),
            },
            {
              key: "ultima",
              header: "Última visita",
              render: (m) =>
                m.ultimaVisita ? formatearFechaCorta(m.ultimaVisita, zonaHoraria) : "—",
            },
            {
              key: "preventivos",
              header: "Preventivos vencidos",
              className: "px-6 py-4 text-right tabular-nums",
              render: (m) =>
                m.preventivosVencidos > 0 ? (
                  <span className="text-warning">{m.preventivosVencidos}</span>
                ) : (
                  "0"
                ),
            },
          ]}
          data={datos.mascotas}
          rowKey={(m) => m.id}
          emptyMessage="No tiene mascotas registradas."
        />
      </Bloque>

      {datos.preventivosPendientes.length > 0 && (
        <Bloque
          titulo="Preventivos pendientes"
          descripcion="De todas sus mascotas, vencidos o por vencer en 30 días."
        >
          <Table
            columns={[
              { key: "paciente", header: "Paciente", render: (p) => p.paciente },
              {
                key: "tipo",
                header: "Qué",
                render: (p) => `${p.tipo}${p.detalle ? ` · ${p.detalle}` : ""}`,
              },
              {
                key: "fecha",
                header: "Correspondía",
                render: (p) => formatearFechaCorta(p.fecha, zonaHoraria),
              },
              {
                key: "dias",
                header: "",
                render: (p) =>
                  p.dias > 0 ? (
                    <Badge variant="error">{p.dias} días vencido</Badge>
                  ) : (
                    <Badge variant="warning">en {Math.abs(p.dias)} días</Badge>
                  ),
              },
            ]}
            data={datos.preventivosPendientes}
            rowKey={(p) => `${p.pacienteId}-${p.tipo}-${p.fecha}`}
          />
        </Bloque>
      )}
    </div>
  );
}


