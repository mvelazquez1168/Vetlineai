import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "../../components/ui/Button";
import { CountryCombobox } from "../../components/ui/CountryCombobox";
import { FiltroBar } from "../../components/ui/FiltroBar";
import { Input } from "../../components/ui/Input";
import { Modal } from "../../components/ui/Modal";
import { Table, TableColumn } from "../../components/ui/Table";
import { ClinicaResumen, platformApi } from "../../lib/platformApi";
import { platformAdminApi } from "../../lib/platformAdminApi";

export function Clinicas() {
  const [clinicas, setClinicas] = useState<ClinicaResumen[]>([]);
  /**
   * LOS MÓDULOS DE VETLINE CLINIC DE CADA CLÍNICA (ajuste del
   * 2026-12-01).
   *
   * Una sola llamada para toda la lista, y no una por fila: con treinta
   * clínicas serían treinta peticiones para pintar unos chips.
   *
   * Si falla, la lista se muestra igual sin la columna: saber qué plan
   * tiene cada clínica no puede depender de que la consulta de módulos
   * conteste.
   */
  const [modulosPorClinica, setModulosPorClinica] = useState<Record<string, string[]>>({});
  const [filtroModulo, setFiltroModulo] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [busqueda, setBusqueda] = useState("");
  const [filtroPais, setFiltroPais] = useState("");
  const [filtroPlan, setFiltroPlan] = useState("");

  const [modalAbierto, setModalAbierto] = useState(false);
  const [nombre, setNombre] = useState("");
  const [paisCodigo, setPaisCodigo] = useState("AR");
  const [ciudad, setCiudad] = useState("");
  const [adminNombre, setAdminNombre] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [creando, setCreando] = useState(false);
  const [cambiandoLimite, setCambiandoLimite] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = () => {
    setIsLoading(true);
    platformApi
      .listarClinicas({ q: busqueda || undefined, pais: filtroPais || undefined, plan: filtroPlan || undefined })
      .then((data) => setClinicas(data.clinicas))
      .finally(() => setIsLoading(false));
  };

  useEffect(cargar, [busqueda, filtroPais, filtroPlan]);

  useEffect(() => {
    platformAdminApi
      .modulosPorClinica()
      .then((r) =>
        setModulosPorClinica(
          Object.fromEntries(r.clinicas.map((c) => [c.tenant_id, c.modulos]))
        )
      )
      .catch(() => setModulosPorClinica({}));
  }, []);

  // Opciones de los selects derivadas de lo que ya está cargado — mismo
  // criterio que ConsumoClinicas.tsx: cascadean con los otros filtros en
  // vez de necesitar un endpoint aparte de "países/planes distintos".
  const paisesDisponibles = useMemo(() => {
    const mapa = new Map<string, string>();
    clinicas.forEach((c) => c.pais_codigo && mapa.set(c.pais_codigo, c.pais_codigo));
    return Array.from(mapa.keys());
  }, [clinicas]);
  const planesDisponibles = useMemo(() => {
    const set = new Set<string>();
    clinicas.forEach((c) => c.plan && set.add(c.plan));
    return Array.from(set);
  }, [clinicas]);

  const limpiarFormulario = () => {
    setNombre("");
    setPaisCodigo("AR");
    setCiudad("");
    setAdminNombre("");
    setAdminEmail("");
    setError(null);
  };

  const crear = async () => {
    if (!nombre.trim() || !paisCodigo || !adminNombre.trim() || !adminEmail.trim()) return;
    setCreando(true);
    setError(null);
    try {
      await platformApi.crearClinica({
        nombre: nombre.trim(),
        pais_codigo: paisCodigo,
        ciudad: ciudad.trim() || undefined,
        adminNombre: adminNombre.trim(),
        adminEmail: adminEmail.trim(),
      });
      setModalAbierto(false);
      limpiarFormulario();
      cargar();
    } catch (err: any) {
      setError(err?.message ?? "No pudimos crear la clínica.");
    } finally {
      setCreando(false);
    }
  };

  /**
   * El cambio se pinta enseguida y se confirma con lo que devuelve el
   * servidor. Si falla, la casilla vuelve sola: una casilla que se queda
   * marcada sin que el cambio haya entrado es peor que una que no se
   * mueve.
   */
  const cambiarLimiteIa = async (tenantId: string, activar: boolean): Promise<void> => {
    setCambiandoLimite(tenantId);
    setClinicas((prev) =>
      prev.map((x) => (x.id === tenantId ? { ...x, sin_limite_ia: activar } : x))
    );
    try {
      const r = await platformApi.sinLimiteIa(tenantId, activar);
      setClinicas((prev) =>
        prev.map((x) => (x.id === tenantId ? { ...x, sin_limite_ia: r.clinica.sin_limite_ia } : x))
      );
    } catch (err: any) {
      setClinicas((prev) =>
        prev.map((x) => (x.id === tenantId ? { ...x, sin_limite_ia: !activar } : x))
      );
      setError(err?.message ?? "No pudimos cambiar el límite de IA.");
    } finally {
      setCambiandoLimite(null);
    }
  };

  const columns: TableColumn<ClinicaResumen>[] = [
    {
      key: "nombre",
      header: "Clínica",
      render: (c) => <span className="font-semibold text-primary">{c.nombre}</span>,
    },
    {
      key: "ubicacion",
      header: "Ubicación",
      render: (c) => `${c.ciudad ?? "—"}, ${c.pais_codigo ?? "—"}`,
    },
    { key: "plan", header: "Plan", render: (c) => c.plan },
    { key: "agentes", header: "Agentes habilitados", render: (c) => c.agentes_habilitados },
    { key: "medicos", header: "Médicos activos", render: (c) => c.medicos_activos },
    {
      key: "modulos",
      header: "Vetline Clinic",
      render: (c) => {
        const suyos = modulosPorClinica[c.id] ?? [];
        // «Solo Vetline Ai» y no «—»: es una configuración soportada, no
        // un dato que falta. La guía rectora lo dice desde el
        // 2026-12-01.
        if (suyos.length === 0) {
          return <span className="text-xs text-text-muted">Solo Vetline Ai</span>;
        }
        return (
          <div className="flex flex-wrap gap-1">
            {suyos.map((m) => (
              <span
                key={m}
                className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary"
              >
                {m}
              </span>
            ))}
          </div>
        );
      },
    },
    {
      key: "sin_limite_ia",
      header: "IA sin límite",
      // SE DICE Y SE CAMBIA DESDE ACÁ. Antes, «esta clínica no se frena
      // por saldo» se deducía del plan interno y no se veía en ninguna
      // pantalla: la clínica de demostración amaneció bloqueada y nadie
      // tenía dónde mirarlo ni dónde arreglarlo.
      render: (c) => (
        <label className="flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={Boolean(c.sin_limite_ia)}
            disabled={cambiandoLimite === c.id}
            onChange={(e) => cambiarLimiteIa(c.id, e.target.checked)}
            className="h-4 w-4 accent-primary"
          />
          <span className="text-xs text-text-muted">
            {c.sin_limite_ia ? "No se frena por saldo" : "Con límite"}
          </span>
        </label>
      ),
    },
    {
      key: "acciones",
      header: "",
      render: (c) => (
        <Link to={`/platform-admin/clinicas/${c.id}`}>
          <Button variant="secondary">Ver detalle</Button>
        </Link>
      ),
    },
  ];

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-primary">Clínicas</h1>
          <p className="text-text-muted">Todas las clínicas registradas en la plataforma.</p>
        </div>
        <Button onClick={() => setModalAbierto(true)}>+ Nueva Clínica</Button>
      </div>

      <FiltroBar
        busqueda={busqueda}
        onBusqueda={setBusqueda}
        placeholderBusqueda="Buscar clínica…"
        selects={[
          {
            value: filtroPais,
            onChange: setFiltroPais,
            opciones: [{ value: "", label: "País: Todos" }, ...paisesDisponibles.map((p) => ({ value: p, label: p }))],
          },
          {
            value: filtroPlan,
            onChange: setFiltroPlan,
            opciones: [{ value: "", label: "Plan: Todos" }, ...planesDisponibles.map((p) => ({ value: p, label: p }))],
          },
          {
            // Las opciones salen de los modulos REALMENTE habilitados en
            // alguna clinica, no de la lista completa: filtrar por uno
            // que nadie tiene devuelve una tabla vacia y parece roto.
            value: filtroModulo,
            onChange: setFiltroModulo,
            opciones: [
              { value: "", label: "Modulo: Todos" },
              { value: "ninguno", label: "Solo Vetline Ai" },
              ...[...new Set(Object.values(modulosPorClinica).flat())]
                .sort()
                .map((m) => ({ value: m, label: m })),
            ],
          },
        ]}
      />

      <div className="mt-6">
        {isLoading ? (
          <p className="text-text-muted">Cargando…</p>
        ) : (
          <Table
            columns={columns}
            data={
              filtroModulo
                ? clinicas.filter((c) =>
                    filtroModulo === "ninguno"
                      ? (modulosPorClinica[c.id] ?? []).length === 0
                      : (modulosPorClinica[c.id] ?? []).includes(filtroModulo)
                  )
                : clinicas
            }
            rowKey={(c) => c.id}
            emptyMessage="No hay clínicas para estos filtros."
          />
        )}
      </div>

      <Modal
        open={modalAbierto}
        onClose={() => setModalAbierto(false)}
        title="Nueva clínica"
        description="Se crea el tenant y su primer usuario admin de clínica (contraseña de desarrollo: DevPassword123!)."
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalAbierto(false)}>
              Cancelar
            </Button>
            <Button
              onClick={crear}
              disabled={
                creando || !nombre.trim() || !paisCodigo || !adminNombre.trim() || !adminEmail.trim()
              }
            >
              {creando ? "Creando…" : "Crear clínica"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Input label="Nombre de la clínica" value={nombre} onChange={(e) => setNombre(e.target.value)} />
          <div className="grid grid-cols-2 gap-4">
            <CountryCombobox label="País" value={paisCodigo} onChange={setPaisCodigo} />
            <Input label="Ciudad" value={ciudad} onChange={(e) => setCiudad(e.target.value)} />
          </div>
          <hr className="border-black/5" />
          <p className="text-sm font-semibold text-text-primary">Primer admin de clínica</p>
          <Input
            label="Nombre"
            value={adminNombre}
            onChange={(e) => setAdminNombre(e.target.value)}
          />
          <Input
            label="Email"
            type="email"
            value={adminEmail}
            onChange={(e) => setAdminEmail(e.target.value)}
          />
          {error && <p className="text-sm text-error">{error}</p>}
        </div>
      </Modal>
    </div>
  );
}
