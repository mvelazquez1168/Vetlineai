import { useEffect, useState } from "react";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  ControlSegmentado,
  EmptyState,
  Input,
  LoadingState,
  Select,
  Table,
  useToast,
} from "../../components/ui";
import { KpiCard } from "../../components/ui/KpiCard";
import { useCambiosSinGuardar } from "../../hooks/useCambiosSinGuardar";
import {
  Beneficio,
  ConfigReferidos,
  Embajador,
  ReporteReferidos,
  TipoBeneficio,
  referidosApi,
} from "../../lib/fidelizacionApi";

// ---------------------------------------------------------------------
// REFERIDOS — prompt 15b, parte B.
//
// Dos vistas: la CONFIGURACIÓN del programa y los REPORTES (embajadores,
// conversión, costo y alertas de abuso).
//
// ---------------------------------------------------------------------
// LO QUE ESTA PANTALLA NO PUEDE DEJAR DE DECIR
// ---------------------------------------------------------------------
//
//   1. QUE EL PROGRAMA VIENE APAGADO, y que encenderlo hace que la
//      clínica empiece a REGALAR algo. Es la misma decisión que los
//      programas del 15a: un interruptor que se enciende solo es una
//      sorpresa, no una herramienta.
//   2. QUÉ CUESTA. Dos beneficios por referido premiado, por el tope
//      anual, por la cantidad de clientes: el número sale de la
//      pantalla de reportes y no de una estimación.
//   3. QUE EL BENEFICIO SE OTORGA AL CALIFICAR, no al registrar. Si se
//      otorgara al registrar, el programa premiaría a quien se da de
//      alta y no vuelve.
//   4. QUE EL TOPE DE DESCUENTO DE LA CLÍNICA TAMBIÉN RIGE ACÁ. Si no,
//      el programa de referidos sería la forma de saltearlo. Guardar un
//      descuento mayor al tope se RECHAZA con el número del tope en el
//      mensaje; no se recorta en silencio.
//   5. LAS ALERTAS DE ABUSO SON UNA SEÑAL, NO UNA ACUSACIÓN. Se
//      muestran con el motivo para que una persona las mire; el sistema
//      no castiga a nadie solo.
// ---------------------------------------------------------------------

const colones = (n: number) =>
  new Intl.NumberFormat("es-CR", {
    style: "currency",
    currency: "CRC",
    maximumFractionDigits: 0,
  }).format(n);

const ETIQUETA_TIPO: Record<TipoBeneficio, string> = {
  credito: "Crédito a favor en colones",
  descuento: "Descuento porcentual",
  servicio_gratis: "Un servicio gratis",
  sesion_extra: "Una sesión extra en un paquete vigente",
  ninguno: "Ninguno",
};

export function ReferidosPestana() {
  const [vista, setVista] = useState<"programa" | "reportes">("programa");
  return (
    <div className="flex flex-col gap-4">
      <ControlSegmentado
        etiqueta="Qué mirar de los referidos"
        valor={vista}
        onCambio={setVista}
        opciones={[
          { valor: "programa", etiqueta: "El programa" },
          { valor: "reportes", etiqueta: "Embajadores y conversión" },
        ]}
      />
      {vista === "programa" ? <Programa /> : <Reportes />}
    </div>
  );
}

// ---------------------------------------------------------------------
// 1. LA CONFIGURACIÓN (§B1)
// ---------------------------------------------------------------------

function Programa() {
  const toast = useToast();
  const [cfg, setCfg] = useState<ConfigReferidos | null>(null);
  const [original, setOriginal] = useState<string>("");
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    setCargando(true);
    referidosApi
      .configuracion()
      .then((c) => {
        setCfg(c);
        setOriginal(JSON.stringify(c));
      })
      .catch((e) => toast.error(e instanceof Error ? e.message : "No se pudo cargar."))
      .finally(() => setCargando(false));
  }, [toast]);

  const guardar = async () => {
    if (!cfg) return;
    setGuardando(true);
    try {
      const guardado = await referidosApi.guardarConfiguracion(cfg);
      setCfg(guardado);
      setOriginal(JSON.stringify(guardado));
      toast.exito(
        guardado.activo
          ? "Programa guardado y ENCENDIDO: a partir de ahora los referidos reciben su beneficio."
          : "Programa guardado. Sigue apagado: no se otorga ningún beneficio."
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setGuardando(false);
    }
  };

  const { dialogo } = useCambiosSinGuardar({
    hayCambios: Boolean(cfg) && JSON.stringify(cfg) !== original,
    onGuardar: guardar,
    queSePierde: "la configuración del programa de referidos",
  });

  if (cargando) return <LoadingState />;
  if (!cfg) return <EmptyState titulo="No se pudo cargar el programa" />;

  const set = (parcial: Partial<ConfigReferidos>) => setCfg({ ...cfg, ...parcial });

  return (
    <div className="flex flex-col gap-4">
      {dialogo}

      {!cfg.activo && (
        <p className="rounded-lg bg-background px-4 py-3 text-sm text-text-primary">
          <strong>El programa está apagado.</strong> Se puede configurar todo acá y nada se otorga
          hasta que lo encienda. Un código de referido sigue sirviendo para saber quién trajo a
          quién, pero la página pública no promete ningún beneficio.
        </p>
      )}

      <Card>
        <CardTitle>El interruptor</CardTitle>
        <CardDescription>
          Encenderlo hace que, cuando un referido cumpla la condición, la clínica otorgue DOS
          beneficios automáticamente: uno a quien refirió y otro al referido.
        </CardDescription>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={cfg.activo}
            onChange={(e) => set({ activo: e.target.checked })}
          />
          <span className="font-semibold text-text-primary">Programa de referidos encendido</span>
        </label>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <EditorDeBeneficio
          titulo="Para quien refiere"
          descripcion="Lo que recibe el cliente que trajo a otro. El crédito a favor queda como saldo suyo y la caja lo aplica como medio de pago."
          valor={cfg.beneficioRefiere}
          onCambio={(b) => set({ beneficioRefiere: b })}
          sufijo="refiere"
        />
        <EditorDeBeneficio
          titulo="Para el referido"
          descripcion="Lo que recibe el cliente nuevo. Es lo que la página pública del enlace anuncia."
          valor={cfg.beneficioReferido}
          onCambio={(b) => set({ beneficioReferido: b })}
          sufijo="referido"
        />
      </div>

      <Card>
        <CardTitle>Cuándo califica un referido</CardTitle>
        <CardDescription>
          La condición es la primera visita PAGADA. Hasta que no pague, el referido queda pendiente:
          otorgar antes sería premiar a quien se dio de alta y no volvió.
        </CardDescription>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Input
            label="Monto mínimo de esa visita (₡, opcional)"
            name="montoMinimo"
            type="number"
            value={cfg.montoMinimo === null ? "" : String(cfg.montoMinimo)}
            onChange={(e) =>
              set({ montoMinimo: e.target.value ? Number(e.target.value) : null })
            }
          />
          <Input
            label="Plazo para calificar (días)"
            name="diasParaCalificar"
            type="number"
            value={String(cfg.diasParaCalificar)}
            onChange={(e) => set({ diasParaCalificar: Number(e.target.value) })}
          />
          <Input
            label="El beneficio vence en (días)"
            name="beneficioVenceDias"
            type="number"
            value={String(cfg.beneficioVenceDias)}
            onChange={(e) => set({ beneficioVenceDias: Number(e.target.value) })}
          />
        </div>
      </Card>

      <Card>
        <CardTitle>Los límites, que son lo que hace que el programa resista</CardTitle>
        <CardDescription>
          Un programa de referidos sin tope es una forma de regalar plata a quien conozca el truco.
        </CardDescription>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Input
            label="Referidos premiados por cliente al año"
            name="topeAnual"
            type="number"
            value={String(cfg.topeAnual)}
            onChange={(e) => set({ topeAnual: Number(e.target.value) })}
          />
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={cfg.rechazarMismoContacto}
              onChange={(e) => set({ rechazarMismoContacto: e.target.checked })}
            />
            <span>
              Rechazar cuando el referido tiene el mismo teléfono o correo que quien refiere (es la
              forma más común de referirse a uno mismo)
            </span>
          </label>
        </div>
        <p className="mt-3 text-xs text-text-muted">
          Siempre se rechaza, además: referirse a sí mismo, un código que no existe y un cliente que
          ya tiene historial en la clínica —no es un cliente nuevo—.
        </p>
      </Card>

      <Card>
        <CardTitle>El mensaje para compartir</CardTitle>
        <CardDescription>
          Lo que la clínica le manda al cliente para que invite. El código y el enlace se agregan
          solos: no hay que escribirlos acá.
        </CardDescription>
        <div className="mt-3">
          <Input
            label="Texto"
            name="textoParaCompartir"
            value={cfg.textoParaCompartir ?? ""}
            onChange={(e) => set({ textoParaCompartir: e.target.value || null })}
          />
        </div>
      </Card>

      <div className="flex justify-end">
        <Button onClick={guardar} disabled={guardando}>
          {guardando ? "Guardando…" : "Guardar el programa"}
        </Button>
      </div>
    </div>
  );
}

function EditorDeBeneficio({
  titulo,
  descripcion,
  valor,
  onCambio,
  sufijo,
}: {
  titulo: string;
  descripcion: string;
  valor: Beneficio;
  onCambio: (b: Beneficio) => void;
  sufijo: string;
}) {
  return (
    <Card>
      <CardTitle>{titulo}</CardTitle>
      <CardDescription>{descripcion}</CardDescription>
      <div className="mt-3 flex flex-col gap-3">
        <Select
          label="Tipo de beneficio"
          name={`tipo-${sufijo}`}
          value={valor.tipo}
          onChange={(e) => onCambio({ ...valor, tipo: e.target.value as TipoBeneficio })}
          options={(Object.keys(ETIQUETA_TIPO) as TipoBeneficio[]).map((t) => ({
            value: t,
            label: ETIQUETA_TIPO[t],
          }))}
        />
        {valor.tipo === "credito" && (
          <Input
            label="Monto del crédito (₡)"
            name={`monto-${sufijo}`}
            type="number"
            value={valor.monto === undefined ? "" : String(valor.monto)}
            onChange={(e) =>
              onCambio({ ...valor, monto: e.target.value ? Number(e.target.value) : undefined })
            }
          />
        )}
        {valor.tipo === "descuento" && (
          <>
            <Input
              label="Descuento (%)"
              name={`porcentaje-${sufijo}`}
              type="number"
              value={valor.porcentaje === undefined ? "" : String(valor.porcentaje)}
              onChange={(e) =>
                onCambio({
                  ...valor,
                  porcentaje: e.target.value ? Number(e.target.value) : undefined,
                })
              }
            />
            <p className="text-xs text-text-muted">
              No se puede pasar del tope de descuento sin autorización de la clínica
              (Administración › Políticas): al guardar se rechaza y se dice cuál es el tope. El
              programa de referidos no puede ser la puerta para saltearlo.
            </p>
          </>
        )}
        {valor.tipo === "sesion_extra" && (
          <p className="text-xs text-text-muted">
            Se agrega una sesión al paquete vigente del cliente. Si no tiene ninguno, queda como
            beneficio pendiente hasta que compre uno.
          </p>
        )}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------
// 2. LOS REPORTES (§B5)
// ---------------------------------------------------------------------

function Reportes() {
  const toast = useToast();
  const [reporte, setReporte] = useState<ReporteReferidos | null>(null);
  const [embajadores, setEmbajadores] = useState<Embajador[]>([]);
  const [cargando, setCargando] = useState(true);
  const [calificando, setCalificando] = useState(false);

  const cargar = () => {
    setCargando(true);
    referidosApi
      .reporte()
      .then((r) => {
        setReporte(r.reporte);
        setEmbajadores(r.embajadores);
      })
      .catch((e) => toast.error(e instanceof Error ? e.message : "No se pudo cargar."))
      .finally(() => setCargando(false));
  };

  useEffect(cargar, []);

  if (cargando) return <LoadingState />;
  if (!reporte) return <EmptyState titulo="No se pudo cargar el reporte" />;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <KpiCard
          titulo="Códigos registrados"
          valor={String(reporte.registrados)}
          metrica="clientes_nuevos"
          detalle="Clientes nuevos que llegaron con un código"
        />
        <KpiCard
          titulo="Premiados"
          valor={String(reporte.premiados)}
          metrica="clientes_nuevos"
          detalle={
            reporte.conversionPct === null
              ? "Sin registros todavía"
              : `${Math.round(reporte.conversionPct)} % de los registrados`
          }
        />
        <KpiCard
          titulo="Costo del programa"
          valor={colones(reporte.costoOtorgado)}
          metrica="gastos"
          detalle={`${colones(reporte.costoUsado)} efectivamente usados por los clientes`}
        />
        <KpiCard
          titulo="Ingreso de los referidos"
          valor={colones(reporte.ingresoGenerado)}
          metrica="ingresos"
          detalle="Lo que facturaron los clientes que llegaron referidos"
        />
      </div>

      <p className="rounded-lg bg-background px-4 py-3 text-sm text-text-primary">
        {reporte.lectura}
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-text-muted">
          Pendientes de calificar: {reporte.registrados - reporte.premiados - reporte.vencidos -
            reporte.rechazados}
          {" · "}
          vencidos: {reporte.vencidos} · rechazados: {reporte.rechazados}
        </span>
        <Button
          variant="secondary"
          size="sm"
          disabled={calificando}
          onClick={() => {
            setCalificando(true);
            referidosApi
              .calificar()
              .then((r) => {
                toast.exito(
                  r.premiados === 0
                    ? "Ningún referido cumplió todavía la condición."
                    : `${r.premiados} referido(s) premiado(s).`
                );
                cargar();
              })
              .catch((e) => toast.error(e instanceof Error ? e.message : "No se pudo."))
              .finally(() => setCalificando(false));
          }}
        >
          {calificando ? "Revisando…" : "Revisar ahora quién califica"}
        </Button>
        <span className="text-xs text-text-muted">
          (El sistema ya lo revisa solo cada día; este botón es para no esperar.)
        </span>
      </div>

      {reporte.alertas.length > 0 && (
        <Card>
          <CardTitle>Para mirar con una persona, no para castigar</CardTitle>
          <CardDescription>
            Patrones que suelen ser abuso del programa. Pueden tener explicación: un cliente que
            trabaja en una guardería trae muchos clientes de verdad.
          </CardDescription>
          <div className="mt-3 flex flex-col gap-2">
            {reporte.alertas.map((a, i) => (
              <p key={`${a.cliente}-${i}`} className="rounded-lg bg-warning/20 px-4 py-2 text-sm">
                <strong>{a.cliente}</strong>: {a.motivo}
              </p>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <CardTitle>Embajadores</CardTitle>
        <CardDescription>
          Quién trajo a quién, y cuánto facturaron sus referidos en doce meses.
        </CardDescription>
        <div className="mt-3">
          {embajadores.length === 0 ? (
            <EmptyState
              titulo="Todavía nadie trajo a nadie"
              texto="Cuando un cliente llegue con el código de otro, acá aparece quién lo trajo."
            />
          ) : (
            <Table
              data={embajadores}
              rowKey={(e) => e.propietarioId}
              columns={[
                {
                  key: "cliente",
                  header: "Cliente",
                  render: (e: Embajador) => (
                    <div>
                      <p className="font-semibold text-text-primary">{e.cliente}</p>
                      {e.codigo && <p className="font-mono text-xs text-text-muted">{e.codigo}</p>}
                    </div>
                  ),
                },
                {
                  key: "referidos",
                  header: "Trajo",
                  render: (e: Embajador) => String(e.referidos),
                },
                {
                  key: "premiados",
                  header: "Premiados",
                  render: (e: Embajador) => (
                    <span>
                      {e.premiados}
                      {e.pendientes > 0 && (
                        <Badge variant="neutral" className="ml-2">
                          {e.pendientes} pendiente{e.pendientes === 1 ? "" : "s"}
                        </Badge>
                      )}
                    </span>
                  ),
                },
                {
                  key: "generado",
                  header: "Facturaron (12 meses)",
                  render: (e: Embajador) => colones(Number(e.generado)),
                },
                {
                  key: "lectura",
                  header: "En una frase",
                  render: (e: Embajador) => (
                    <span className="text-xs text-text-muted">{e.lectura}</span>
                  ),
                },
              ]}
            />
          )}
        </div>
      </Card>
    </div>
  );
}
