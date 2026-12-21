import { useEffect, useState } from "react";
import { Badge, Button, Card, CardDescription, CardTitle, Table, useToast } from "../ui";
import { crmGestionApi, FilaLimpieza, GrupoLimpiezaResumen } from "../../lib/crmGestionApi";
import { guardarComoArchivo } from "../../lib/descargas";

// =====================================================================
// SEGMENTO «LIMPIEZA DENTAL» — Miguel, 16 de diciembre
// =====================================================================
//
// Lo que Miguel quiere ver ANTES de decidir el descuento, en tres grupos.
// Es solo lectura: no manda nada, no crea campaña y no escribe una fila.
//
// POR QUÉ ESTÁ DENTRO DE «SEGMENTOS» Y NO EN UNA PANTALLA PROPIA: es un
// segmento, con el mismo permiso y el mismo lugar que los demás. Cuando
// Fiorela arme la campaña, el público va a salir de la condición
// `limpieza_dental` del motor de reglas, que es la otra mitad de este
// mismo trabajo. Una pantalla aparte haría que el público de la campaña y
// lo que Miguel miró fueran dos cosas distintas.
//
// LA COLUMNA «¿Aviso mañana?» SALE DE LA COLA REAL de envío, no de la
// ventana de fechas. Al medirlo, la primera versión decía 63 y la cola
// tenía 1: la ventana es apenas el primero de seis filtros. Una columna
// que miente ahí hace que Fiorela saque de la campaña justo a quien había
// que llamar.
// =====================================================================

export function SegmentoLimpiezaDental() {
  const toast = useToast();
  const [grupos, setGrupos] = useState<GrupoLimpiezaResumen[]>([]);
  const [filas, setFilas] = useState<FilaLimpieza[]>([]);
  const [cargando, setCargando] = useState(true);
  const [verGrupo, setVerGrupo] = useState<string | null>(null);
  const [bajando, setBajando] = useState(false);

  useEffect(() => {
    crmGestionApi
      .limpiezaDental()
      .then((r) => {
        setGrupos(r.grupos);
        setFilas(r.filas);
      })
      .catch((e: Error) => toast.error(e.message))
      .finally(() => setCargando(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const exportar = async () => {
    setBajando(true);
    try {
      const { blob, filename } = await crmGestionApi.limpiezaDentalExcel();
      guardarComoArchivo(blob, filename ?? "limpieza-dental.xlsx");
      toast.exito("Descargado con las tres listas completas.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBajando(false);
    }
  };

  const visibles = verGrupo ? filas.filter((f) => f.grupo === verGrupo) : filas;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>Limpieza dental</CardTitle>
          <CardDescription>
            Quiénes caen en cada grupo, antes de decidir una campaña. Esta pantalla no envía nada.
          </CardDescription>
        </div>
        <Button variant="secondary" onClick={exportar} disabled={bajando || cargando}>
          {bajando ? "Preparando…" : "Exportar a Excel"}
        </Button>
      </div>

      {cargando ? (
        <p className="mt-4 text-sm text-text-muted">Contando…</p>
      ) : (
        <>
          {/* LOS TRES CONTEOS, y cada uno filtra la lista al tocarlo. El
              grupo abierto queda resaltado: sin eso la tabla cambia y no
              se ve por qué. */}
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {grupos.map((g) => {
              const activo = verGrupo === g.grupo;
              return (
                <button
                  key={g.grupo}
                  type="button"
                  onClick={() => setVerGrupo(activo ? null : g.grupo)}
                  className={`rounded-xl border p-3 text-left transition ${
                    activo
                      ? "border-primary bg-primary/5"
                      : "border-black/10 bg-surface hover:border-primary/40"
                  }`}
                >
                  <p className="text-sm font-semibold text-text-primary">{g.etiqueta}</p>
                  <p className="mt-1 text-2xl font-semibold text-text-primary">{g.total}</p>
                  <p className="mt-1 text-xs text-text-muted">{g.descripcion}</p>
                  {g.conAvisoManana > 0 && (
                    <p className="mt-2">
                      <Badge variant="warning">{g.conAvisoManana} ya recibe aviso mañana</Badge>
                    </p>
                  )}
                </button>
              );
            })}
          </div>

          <p className="mt-3 text-sm text-text-muted">
            {verGrupo
              ? `Mostrando ${visibles.length} fila(s) del grupo elegido. Tóquelo otra vez para ver los tres.`
              : `${filas.length} fila(s) en total. Toque un grupo para ver solo el suyo.`}
          </p>

          <div className="mt-3">
            <Table
              columns={[
                {
                  key: "grupo",
                  header: "Grupo",
                  render: (f: FilaLimpieza) => f.etiqueta.split(" · ")[0],
                },
                { key: "cliente", header: "Cliente", render: (f: FilaLimpieza) => f.cliente },
                {
                  key: "mascota",
                  header: "Mascota",
                  // «(sin asignar)» y no una celda vacía: en el grupo B la
                  // limpieza existe y todavía no se sabe de qué mascota
                  // es. Vacío se lee como un dato que falta por error.
                  render: (f: FilaLimpieza) =>
                    f.mascota ?? (f.grupo === "sin_asignar" ? "(sin asignar)" : "—"),
                },
                { key: "especie", header: "Especie", render: (f: FilaLimpieza) => f.especie ?? "—" },
                {
                  key: "edad",
                  header: "Edad",
                  render: (f: FilaLimpieza) => (f.edad === null ? "—" : `${f.edad} años`),
                },
                {
                  key: "ultimaLimpieza",
                  header: "Última limpieza",
                  render: (f: FilaLimpieza) => f.ultimaLimpieza ?? "—",
                },
                {
                  key: "ultimaVisita",
                  header: "Última visita",
                  render: (f: FilaLimpieza) => f.ultimaVisita ?? "—",
                },
                {
                  key: "contacto",
                  header: "Contacto",
                  render: (f: FilaLimpieza) =>
                    [f.email, f.telefono].filter(Boolean).join(" · ") || "sin contacto",
                },
                {
                  key: "aviso",
                  header: "¿Aviso mañana?",
                  render: (f: FilaLimpieza) =>
                    f.recibeAvisoManana ? <Badge variant="warning">Sí</Badge> : "No",
                },
              ]}
              data={visibles}
              rowKey={(f) => `${f.grupo}-${f.propietarioId}-${f.pacienteId ?? "sin"}`}
              emptyMessage="Ninguna mascota cae en este grupo."
            />
          </div>
        </>
      )}
    </Card>
  );
}
