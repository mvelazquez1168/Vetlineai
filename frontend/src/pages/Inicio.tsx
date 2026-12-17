import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { EnLaClinicaAhora } from "../components/expediente/EnLaClinicaAhora";
import { ResumenDeLaManana } from "../components/ResumenDeLaManana";
import { AvisosDelSistema } from "../components/AvisosDelSistema";
import { abrirAsesor } from "../lib/comandos";
import {
  Card,
  CardDescription,
  CardTitle,
  KpiCard,
  LoadingState,
  PageHeader,
  TiraIndicadores,
} from "../components/ui";
import { getStoredToken, useAuth } from "../hooks/useAuth";
import { useApariencia } from "../hooks/useApariencia";
import { apiFetch } from "../lib/api";
import { plural } from "../lib/plural";
import { QueSignifica } from "../components/asesor/QueSignifica";
import { MisOportunidades } from "../components/crm/MisOportunidades";

// ---------------------------------------------------------------------
// INICIO — prompt 01c, secciones 1 y 5.
//
// La primera opción del menú, y la única pantalla nueva del marco además
// de Apariencia. Antes cada rol aterrizaba en una lista: el médico en su
// workspace y el administrador en «Médicos». Una lista no es un inicio.
//
// CADA INDICADOR SALE DE DATOS REALES, de una sola consulta agregada.
// Los que el prompt nombra y hoy no tienen de dónde salir no están, y
// queda dicho en el informe: un número que siempre dice cero enseña a
// ignorar los números.
//
// LAS TARJETAS LLEVAN AL LUGAR donde se resuelve lo que muestran. Un
// indicador que no se puede accionar es decoración.
// ---------------------------------------------------------------------

interface Indicadores {
  citas_hoy: number;
  citas_por_confirmar: number;
  en_sala_de_espera: number;
  casos_pendientes: number;
  pacientes_activos: number;
  vacunas_por_vencer: number;
  /**
   * Pacientes DISTINTOS con una atención cerrada hoy.
   *
   * Nace con la fecha de la clínica y no con la del servidor: ver el
   * comentario del backend.
   */
  atendidos_hoy: number;
  caja: {
    sesion_abierta: string | null;
    cobrado_hoy: string;
    cobros_hoy: number;
    cuentas_abiertas: number;
    aprobaciones_pendientes: number;
  } | null;
  inventario: {
    bajo_minimo: number;
    vencen_60_dias: number;
    ajustes_por_aprobar: number;
  } | null;
}

function colones(valor: string | number): string {
  return new Intl.NumberFormat("es-CR", {
    style: "currency",
    currency: "CRC",
    maximumFractionDigits: 0,
  }).format(Number(valor));
}

export function Inicio() {
  const navegar = useNavigate();
  const { esMedico, esAdminClinica, puede } = useAuth();
  const { apariencia } = useApariencia();
  const [datos, setDatos] = useState<Indicadores | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    apiFetch<Indicadores>("/inicio/indicadores", { token: getStoredToken() })
      .then(setDatos)
      .catch(() => setDatos(null))
      .finally(() => setCargando(false));
  }, []);

  const hoy = new Date().toLocaleDateString("es-CR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <div>
      {/* LO QUE LA CLÍNICA NO SABE QUE TIENE PENDIENTE (punto 7 del
          16/12). Va ARRIBA del encabezado, no abajo de los indicadores:
          «faltan 4 días por importar» no compite con «citas de hoy», es
          un trabajo que nadie pidió y que si no se ve acá no se ve en
          ningún lado --que es lo que pasaba cuando solo aparecía entrando
          a la pantalla de importar--. */}
      <AvisosDelSistema />

      <PageHeader
        titulo={apariencia?.nombreClinica ?? "Inicio"}
        subtitulo={hoy.charAt(0).toUpperCase() + hoy.slice(1)}
        icono="inicio"
        indicadores={
          cargando ? (
            <LoadingState forma="tarjetas" cantidad={4} />
          ) : datos ? (
            <TiraIndicadores>
              <KpiCard
                titulo="Citas de hoy"
                explicacion={<QueSignifica clave="inicio.citas_de_hoy" que="las citas de hoy" tamano={14} comoSpan />}
                valor={String(datos.citas_hoy)}
                icono="cita"
                modulo="agenda"
                variacionPorcentaje={null}
                detalle={
                  datos.citas_por_confirmar > 0
                    ? plural(datos.citas_por_confirmar, "sin confirmar", "sin confirmar")
                    : "Todas confirmadas"
                }
                alClic={() => navegar("/agenda/calendario")}
              />
              <KpiCard
                titulo="En sala de espera"
                explicacion={<QueSignifica clave="inicio.sala_de_espera" que="la sala de espera" tamano={14} comoSpan />}
                valor={String(datos.en_sala_de_espera)}
                icono="hora"
                modulo="agenda"
                estado={datos.en_sala_de_espera > 0 ? "aviso" : undefined}
                variacionPorcentaje={null}
                detalle="Llegaron y todavía no entran a consulta"
                alClic={() => navegar("/agenda/centro-comando")}
              />
              {datos.caja ? (
                <KpiCard
                  titulo="Cobrado hoy"
                  explicacion={<QueSignifica clave="inicio.cobrado_hoy" que="lo cobrado hoy" tamano={14} comoSpan />}
                  valor={colones(datos.caja.cobrado_hoy)}
                  icono="caja"
                  modulo="caja"
                  variacionPorcentaje={null}
                  detalle={`${plural(datos.caja.cobros_hoy, "cobro", "cobros")} · ${plural(
                    datos.caja.cuentas_abiertas,
                    "cuenta abierta",
                    "cuentas abiertas"
                  )}`}
                  alClic={() => navegar("/ventas")}
                  accion={
                    datos.caja.sesion_abierta
                      ? undefined
                      : { etiqueta: "Abrir la caja", alClic: () => navegar("/ventas") }
                  }
                />
              ) : (
                <KpiCard
                  titulo="Pacientes activos"
                  explicacion={<QueSignifica clave="inicio.pacientes_activos" que="los pacientes activos" tamano={14} comoSpan />}
                  valor={String(datos.pacientes_activos)}
                  icono="paciente"
                  modulo="pacientes"
                  variacionPorcentaje={null}
                  alClic={() => navegar("/pacientes")}
                />
              )}
              {/* ATENDIDOS HOY (cola C, punto 26). Va al lado de «Citas
                  de hoy» porque son las dos caras del día: cuántos están
                  agendados y cuántos ya pasaron. */}
              <KpiCard
                titulo="Atendidos hoy"
                valor={String(datos.atendidos_hoy)}
                icono="clinico"
                modulo="pacientes"
                variacionPorcentaje={null}
                detalle="Pacientes con su atención cerrada hoy"
                alClic={() => navegar("/admin/casos")}
              />
              <KpiCard
                titulo="Vacunas por vencer"
                explicacion={<QueSignifica clave="inicio.vacunas_por_vencer" que="las vacunas por vencer" tamano={14} comoSpan />}
                valor={String(datos.vacunas_por_vencer)}
                icono="vacuna"
                modulo="pacientes"
                estado={datos.vacunas_por_vencer > 0 ? "aviso" : undefined}
                variacionPorcentaje={null}
                detalle="Vencidas o que vencen en 30 días · abra para revisarlas"
                // ACÁ ESTABA EL DEFECTO que reportó Miguel: la tarjeta
                // llevaba al fichero de pacientes SIN FILTRAR. Con 925
                // en Medicavet, eso es dejar a alguien en una lista de
                // dos mil mascotas a buscar cuáles eran.
                alClic={() => navegar("/pacientes/vacunas-por-vencer?tipo=vacunacion")}
              />
            </TiraIndicadores>
          ) : null
        }
      />

      {datos && (
        <div className="grid gap-4 lg:grid-cols-2">
          {/* QUIÉN ESTÁ ADENTRO (anexo 07-03, A2). Va primero porque es
              lo único de esta pantalla que cambia minuto a minuto. */}
          <EnLaClinicaAhora />

          {/* LO QUE ME TOCA A MÍ (punto 10 de la cola del 14/12). Va
              arriba porque es trabajo asignado a esta persona, no
              información de la clínica. No se dibuja si no hay ninguna. */}
          <MisOportunidades />

          {/* EL RESUMEN DE LA MAÑANA (prompt 16b, §5). Solo para quien
              puede usar el asesor: es la lectura de la dirección, no del
              mostrador. Si no hay nada que reportar, no ocupa lugar. */}
          {puede("asesor.usar") && (
            /* EL BOTÓN «PREGUNTARLE AL ASESOR» DE CADA BLOQUE funciona
               desde el 2026-11-30: antes el resumen se dibujaba sin
               `onPreguntar`, así que el botón no se mostraba y el
               resumen no llevaba a ninguna parte. */
            <ResumenDeLaManana onPreguntar={(codigo) => abrirAsesor({ pregunta: codigo })} />
          )}

          {/* Lo que hay que resolver. Solo aparece lo que de verdad está
              pendiente: una tarjeta que dice «nada pendiente» ocupa el
              lugar de una que sí tiene algo. */}
          {(datos.caja?.aprobaciones_pendientes ||
            datos.inventario?.ajustes_por_aprobar ||
            datos.casos_pendientes) && (
            <Card>
              <div className="flex items-center gap-1">
                <CardTitle>Para resolver</CardTitle>
                <QueSignifica clave="inicio.para_resolver" que="lo que hay para resolver" tamano={14} />
              </div>
              <CardDescription>Lo que está esperando a alguien.</CardDescription>
              <ul className="mt-3 space-y-2 text-sm">
                {!!datos.caja?.aprobaciones_pendientes && (
                  <li>
                    <button
                      type="button"
                      onClick={() => navegar("/ventas/aprobaciones")}
                      className="min-h-11 text-left font-medium text-primary hover:underline"
                    >
                      {plural(
                        datos.caja.aprobaciones_pendientes,
                        "aprobación de caja pendiente",
                        "aprobaciones de caja pendientes"
                      )}
                    </button>
                  </li>
                )}
                {!!datos.inventario?.ajustes_por_aprobar && (
                  <li>
                    <button
                      type="button"
                      onClick={() => navegar("/inventario/movimientos?tab=aprobaciones")}
                      className="min-h-11 text-left font-medium text-primary hover:underline"
                    >
                      {plural(
                        datos.inventario.ajustes_por_aprobar,
                        "ajuste de inventario por aprobar",
                        "ajustes de inventario por aprobar"
                      )}
                    </button>
                  </li>
                )}
                {!!datos.casos_pendientes && (
                  <li>
                    <button
                      type="button"
                      onClick={() => navegar("/admin/casos")}
                      className="min-h-11 text-left font-medium text-primary hover:underline"
                    >
                      {plural(datos.casos_pendientes, "caso clínico abierto", "casos clínicos abiertos")}
                    </button>
                  </li>
                )}
              </ul>
            </Card>
          )}

          {datos.inventario && (
            <Card>
              <div className="flex items-center gap-1">
                <CardTitle>Inventario</CardTitle>
                <QueSignifica clave="inicio.inventario" que="los avisos de inventario" tamano={14} />
              </div>
              <CardDescription>Lo que conviene mirar antes de que falte.</CardDescription>
              <ul className="mt-3 space-y-2 text-sm">
                <li>
                  <button
                    type="button"
                    onClick={() => navegar("/inventario/alertas")}
                    className="min-h-11 text-left font-medium text-primary hover:underline"
                  >
                    {plural(datos.inventario.bajo_minimo, "producto", "productos", {
                      cero: "Ningún producto",
                    })}{" "}
                    bajo el mínimo
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => navegar("/inventario/alertas")}
                    className="min-h-11 text-left font-medium text-primary hover:underline"
                  >
                    {plural(datos.inventario.vencen_60_dias, "lote que vence", "lotes que vencen", {
                      cero: "Ningún lote vence",
                    })}{" "}
                    en 60 días o menos
                  </button>
                </li>
              </ul>
            </Card>
          )}

          {/* Prompt 12, §2 y §3: el Inicio AMPLÍA el del 01c, no lo
              reemplaza. Los indicadores de arriba (citas, casos,
              preventivos) siguen siendo los mismos; esto agrega la
              puerta al dashboard, que es donde están los números de
              gestión con su período y su drill-down. Duplicar las ocho
              tarjetas acá habría dado dos Inicios que un día dicen
              distinto. */}
          {puede("reportes.ver") && (
            <Card>
              <div className="flex items-center gap-1">
                <CardTitle>Cómo va la clínica</CardTitle>
                <QueSignifica clave="inicio.como_va_la_clinica" que="cómo va la clínica" tamano={14} />
              </div>
              <CardDescription>
                Ingresos, ticket promedio, ocupación, cargos sin cobrar y el detalle de cada
                número.
              </CardDescription>
              <button
                type="button"
                onClick={() => navegar("/reportes")}
                className="mt-3 min-h-11 font-semibold text-primary hover:underline"
              >
                Ver el dashboard →
              </button>
            </Card>
          )}

          {esMedico && (
            <Card>
              <div className="flex items-center gap-1">
                <CardTitle>Lo tuyo este mes</CardTitle>
                <QueSignifica clave="inicio.lo_tuyo_este_mes" que="su mes" tamano={14} />
              </div>
              <CardDescription>
                Tus atenciones, tu facturación atribuida, tus seguimientos pendientes y los
                controles que recomendaste y nadie agendó.
              </CardDescription>
              <button
                type="button"
                onClick={() => navegar("/reportes?tab=medicos")}
                className="mt-3 min-h-11 font-semibold text-primary hover:underline"
              >
                Ver mi dashboard →
              </button>
            </Card>
          )}

          {esMedico && (
            <Card>
              <div className="flex items-center gap-1">
                <CardTitle>Su trabajo clínico</CardTitle>
                <QueSignifica clave="inicio.su_trabajo_clinico" que="su trabajo clínico" tamano={14} />
              </div>
              <CardDescription>
                El área de trabajo con sus agentes y sus casos abiertos.
              </CardDescription>
              <button
                type="button"
                onClick={() => navegar("/workspace")}
                className="mt-3 min-h-11 font-semibold text-primary hover:underline"
              >
                Ir al área de trabajo →
              </button>
            </Card>
          )}

          {esAdminClinica && (
            <Card>
              <div className="flex items-center gap-1">
                <CardTitle>Apariencia de la clínica</CardTitle>
                <QueSignifica clave="inicio.apariencia" que="la apariencia de la clínica" tamano={14} />
              </div>
              <CardDescription>
                El color, el logo y el tema con los que todo el personal ve el sistema.
              </CardDescription>
              <button
                type="button"
                onClick={() => navegar("/admin/clinica?tab=apariencia")}
                className="mt-3 min-h-11 font-semibold text-primary hover:underline"
              >
                Configurar la apariencia →
              </button>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
