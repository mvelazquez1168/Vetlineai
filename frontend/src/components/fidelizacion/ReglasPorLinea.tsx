import { useEffect, useState } from "react";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  EmptyState,
  Input,
  LoadingState,
  Select,
  Table,
  useToast,
} from "../ui";
import { useCambiosSinGuardar } from "../../hooks/useCambiosSinGuardar";
import { EditorDeBeneficio } from "./EditorDeBeneficio";
import {
  FilaDeVersion,
  OpcionesDeReglas,
  ReglaDelPrograma,
  VersionDelPrograma,
  referidosApi,
} from "../../lib/fidelizacionApi";

// ---------------------------------------------------------------------
// REGLAS POR LÍNEA DE NEGOCIO Y VERSIONES DEL PROGRAMA — punto 15
//
// ---------------------------------------------------------------------
// LO QUE ESTA PANTALLA NO PUEDE DEJAR DE DECIR
// ---------------------------------------------------------------------
//
//   1. QUE GUARDAR ABRE UNA VERSIÓN NUEVA, y que los referidos que ya
//      están esperando calificar conservan la promesa con la que
//      entraron. Es la razón de ser del punto: si la pantalla no lo
//      dice, el dueño de la clínica va a creer que les cambió el
//      beneficio a todos.
//   2. QUE LA REGLA SE ELIGE POR LA LÍNEA DE LA PRIMERA COMPRA del
//      referido, no por la línea donde se aplica el beneficio. El
//      referido que estrena con un baño cobra la regla de grooming
//      aunque después gaste todo en consultas.
//   3. QUE HAY UNA REGLA POR DEFECTO Y NO SE PUEDE BORRAR. Sin ella, un
//      referido cuya línea no esté configurada se queda sin promesa.
// ---------------------------------------------------------------------

const colones = (n: number) =>
  new Intl.NumberFormat("es-CR", {
    style: "currency",
    currency: "CRC",
    maximumFractionDigits: 0,
  }).format(n);

const fecha = (iso: string) => new Date(iso).toLocaleDateString("es-CR");

export function ReglasPorLinea() {
  const toast = useToast();
  const [vigente, setVigente] = useState<VersionDelPrograma | null>(null);
  const [reglas, setReglas] = useState<ReglaDelPrograma[]>([]);
  const [opciones, setOpciones] = useState<OpcionesDeReglas | null>(null);
  const [nombre, setNombre] = useState("");
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);

  const cargar = () => {
    setCargando(true);
    Promise.all([referidosApi.versiones(), referidosApi.opcionesDeReglas()])
      .then(([v, o]) => {
        setVigente(v.vigente);
        setReglas(v.vigente.reglas);
        setOpciones(o);
      })
      .catch((e) => toast.error(e instanceof Error ? e.message : "No se pudo cargar."))
      .finally(() => setCargando(false));
  };

  useEffect(cargar, []);

  const porDefecto = reglas.filter((r) => r.lineaNegocio === null);
  const porLinea = reglas.filter((r) => r.lineaNegocio !== null);

  const cambiar = (indice: number, regla: ReglaDelPrograma) => {
    setReglas(reglas.map((r, i) => (i === indice ? regla : r)));
  };

  const agregar = (linea: string, rol: "refiere" | "referido") => {
    if (reglas.some((r) => r.lineaNegocio === linea && r.rol === rol)) {
      toast.error("Ya hay una regla para esa línea y ese rol.");
      return;
    }
    setReglas([...reglas, { lineaNegocio: linea, rol, beneficio: { tipo: "ninguno" } }]);
  };

  const quitar = (regla: ReglaDelPrograma) => {
    setReglas(reglas.filter((r) => r !== regla));
  };

  const guardar = async () => {
    setGuardando(true);
    try {
      const r = await referidosApi.guardarReglas({ nombre: nombre || null, reglas });
      setVigente(r.version);
      setReglas(r.version.reglas);
      setNombre("");
      toast.exito(
        r.abrioVersion
          ? `Se abrió la versión ${r.version.version} del programa. Los referidos que ya estaban ` +
              `esperando conservan la promesa de la versión anterior.`
          : "No había nada que cambiar: las reglas quedaron como estaban."
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setGuardando(false);
    }
  };

  // EL HOOK, ANTES DE CUALQUIER `return`. Si estuviera después de
  // «si está cargando, mostrá el cargando», React vería un hook más en
  // el segundo render que en el primero y rompería el orden.
  const { dialogo } = useCambiosSinGuardar({
    hayCambios: Boolean(vigente) && JSON.stringify(reglas) !== JSON.stringify(vigente?.reglas),
    onGuardar: guardar,
    queSePierde: "las reglas del programa de referidos",
  });

  if (cargando) return <LoadingState />;
  if (!vigente) return <EmptyState titulo="No se pudo cargar el programa" />;

  const nombreDeLinea = (codigo: string) =>
    opciones?.lineasNegocio.find((l) => l.codigo === codigo)?.nombre ?? codigo;

  return (
    <div className="flex flex-col gap-4">
      {dialogo}
      <Card>
        <CardTitle>
          Versión {vigente.version} del programa{" "}
          <Badge variant={vigente.activo ? "success" : "neutral"}>
            {vigente.activo ? "encendido" : "apagado"}
          </Badge>
        </CardTitle>
        <CardDescription>
          Vigente desde el {fecha(vigente.vigenteDesde)}. Cambiar una regla no toca a los referidos
          que ya están esperando calificar: cada uno cobra la promesa de la versión con la que se
          registró. Su enlace y su código tampoco cambian nunca.
        </CardDescription>
      </Card>

      <Card>
        <CardTitle>La promesa por defecto</CardTitle>
        <CardDescription>
          La que se aplica cuando la línea de la primera compra del referido no tiene regla propia.
          Es la misma que se edita en «El programa», y no se puede quitar.
        </CardDescription>
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          {porDefecto.map((r) => (
            <div key={`def-${r.rol}`} className="rounded-lg border border-border p-3">
              <p className="mb-2 text-sm font-semibold text-text-primary">
                {r.rol === "refiere" ? "Para quien refiere" : "Para el referido"}
              </p>
              <EditorDeBeneficio
                compacto
                sufijo={`def-${r.rol}`}
                valor={r.beneficio}
                opciones={opciones}
                onCambio={(b) => cambiar(reglas.indexOf(r), { ...r, beneficio: b })}
              />
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <CardTitle>Reglas por línea de negocio</CardTitle>
        <CardDescription>
          Manda la línea de la <strong>primera compra</strong> del referido —la de mayor monto de esa
          cuenta—: si estrenó con un baño, cobra la regla de grooming. Grooming puede regalar un
          grooming mientras clínica da un descuento.
        </CardDescription>

        <AgregarRegla opciones={opciones} onAgregar={agregar} />

        <div className="mt-4 flex flex-col gap-4">
          {porLinea.length === 0 ? (
            <EmptyState
              titulo="Todavía no hay reglas por línea"
              texto="Sin reglas por línea, todos los referidos cobran la promesa por defecto."
            />
          ) : (
            porLinea.map((r) => (
              <div
                key={`${r.lineaNegocio}-${r.rol}-${r.id ?? "nueva"}`}
                className="rounded-lg border border-border p-3"
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-text-primary">
                    {nombreDeLinea(r.lineaNegocio!)} ·{" "}
                    {r.rol === "refiere" ? "para quien refiere" : "para el referido"}
                  </p>
                  <Button variant="secondary" size="sm" onClick={() => quitar(r)}>
                    Quitar
                  </Button>
                </div>
                <EditorDeBeneficio
                  compacto
                  sufijo={`${r.lineaNegocio}-${r.rol}`}
                  valor={r.beneficio}
                  opciones={opciones}
                  onCambio={(b) => cambiar(reglas.indexOf(r), { ...r, beneficio: b })}
                />
              </div>
            ))
          )}
        </div>
      </Card>

      <Card>
        <CardTitle>Guardar abre una versión nueva</CardTitle>
        <CardDescription>
          La versión {vigente.version} queda cerrada con su fecha y se abre la{" "}
          {vigente.version + 1}. Los referidos pendientes conservan la promesa de la versión con la
          que entraron; los que lleguen de ahora en más cobran la nueva.
        </CardDescription>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div className="min-w-[16rem] flex-1">
            <Input
              label="Nombre de la versión nueva (opcional)"
              name="nombreVersion"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder={`Versión ${vigente.version + 1}`}
            />
          </div>
          <Button onClick={guardar} disabled={guardando}>
            {guardando ? "Guardando…" : "Guardar y abrir la versión nueva"}
          </Button>
        </div>
      </Card>
    </div>
  );
}

function AgregarRegla({
  opciones,
  onAgregar,
}: {
  opciones: OpcionesDeReglas | null;
  onAgregar: (linea: string, rol: "refiere" | "referido") => void;
}) {
  const [linea, setLinea] = useState("");
  const [rol, setRol] = useState<"refiere" | "referido">("referido");

  return (
    <div className="mt-3 flex flex-wrap items-end gap-3">
      <div className="min-w-[12rem]">
        <Select
          label="Línea de negocio"
          name="lineaNueva"
          value={linea}
          onChange={(e) => setLinea(e.target.value)}
          options={[
            { value: "", label: "Indique cuál" },
            ...(opciones?.lineasNegocio ?? []).map((l) => ({
              value: l.codigo,
              label: l.nombre,
            })),
          ]}
        />
      </div>
      <div className="min-w-[12rem]">
        <Select
          label="Para quién"
          name="rolNuevo"
          value={rol}
          onChange={(e) => setRol(e.target.value as "refiere" | "referido")}
          options={[
            { value: "referido", label: "El referido (el cliente nuevo)" },
            { value: "refiere", label: "Quien refiere" },
          ]}
        />
      </div>
      <Button
        variant="secondary"
        disabled={!linea}
        onClick={() => {
          onAgregar(linea, rol);
          setLinea("");
        }}
      >
        Agregar la regla
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------
// COMPARAR VERSIONES (§15.6)
// ---------------------------------------------------------------------

export function CompararVersiones() {
  const toast = useToast();
  const [filas, setFilas] = useState<FilaDeVersion[]>([]);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    setCargando(true);
    referidosApi
      .tableroDeVersiones()
      .then((r) => setFilas(r.versiones))
      .catch((e) => toast.error(e instanceof Error ? e.message : "No se pudo cargar."))
      .finally(() => setCargando(false));
  }, [toast]);

  if (cargando) return <LoadingState />;
  if (filas.length === 0) {
    return (
      <EmptyState
        titulo="Todavía no hay versiones para comparar"
        texto="La primera versión se abre sola al configurar el programa de referidos."
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="rounded-lg bg-background px-4 py-3 text-sm text-text-primary">
        Una versión recién abierta tiene conversión baja porque sus referidos{" "}
        <strong>todavía están dentro del plazo para calificar</strong>, no porque la promesa sea
        mala. El costo es lo que la caja descontó de verdad: lo prometido y no usado no costó nada.
      </p>

      <Card>
        <CardTitle>Versión por versión</CardTitle>
        <CardDescription>
          Qué prometía cada programa, cuántos referidos trajo, qué facturaron y qué costó.
        </CardDescription>
        <div className="mt-3">
          <Table
            data={filas}
            rowKey={(f) => f.versionId}
            columns={[
              {
                key: "version",
                header: "Versión",
                render: (f: FilaDeVersion) => (
                  <div>
                    <p className="font-semibold text-text-primary">
                      {f.nombre ?? `Versión ${f.version}`}{" "}
                      {f.vigente && <Badge variant="success">vigente</Badge>}
                    </p>
                    <p className="text-xs text-text-muted">
                      {fecha(f.vigenteDesde)}
                      {f.vigenteHasta ? ` → ${fecha(f.vigenteHasta)}` : " → hoy"}
                    </p>
                  </div>
                ),
              },
              {
                key: "promesa",
                header: "Qué prometía",
                render: (f: FilaDeVersion) => (
                  <span className="text-xs text-text-muted">{f.promesa}</span>
                ),
              },
              {
                key: "referidos",
                header: "Referidos",
                render: (f: FilaDeVersion) => (
                  <span>
                    {f.premiados} / {f.registrados}
                    {f.conversionPct !== null && (
                      <span className="ml-1 text-xs text-text-muted">({f.conversionPct} %)</span>
                    )}
                  </span>
                ),
              },
              {
                key: "ventas",
                header: "Facturaron",
                render: (f: FilaDeVersion) => colones(f.ventasGeneradas),
              },
              {
                key: "costo",
                header: "Costó",
                render: (f: FilaDeVersion) => (
                  <div>
                    <p>{colones(f.costoAplicado)}</p>
                    {f.aporteDePatrocinadores > 0 && (
                      <p className="text-xs text-text-muted">
                        {colones(f.aporteDePatrocinadores)} los aportó un patrocinador
                      </p>
                    )}
                  </div>
                ),
              },
              {
                key: "retorno",
                header: "Por cada colón",
                render: (f: FilaDeVersion) =>
                  f.retorno === null ? (
                    <span className="text-xs text-text-muted">todavía no costó nada</span>
                  ) : (
                    `₡${f.retorno.toLocaleString("es-CR")}`
                  ),
              },
            ]}
          />
        </div>
      </Card>

      <div className="flex flex-col gap-2">
        {filas.map((f) => (
          <p key={`l-${f.versionId}`} className="rounded-lg bg-background px-4 py-2 text-sm">
            <strong>{f.nombre ?? `Versión ${f.version}`}:</strong> {f.lectura}
          </p>
        ))}
      </div>
    </div>
  );
}
