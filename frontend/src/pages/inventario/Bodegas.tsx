import { useCallback, useEffect, useState } from "react";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Table,
  useToast,
} from "../../components/ui";
import { useAuth } from "../../hooks/useAuth";
import { useCambiosSinGuardar } from "../../hooks/useCambiosSinGuardar";
import { inventarioApi } from "../../lib/inventarioApi";
import { clinicaApi, PersonaDeLaClinica } from "../../lib/clinicaApi";

// ---------------------------------------------------------------------
// LAS BODEGAS — revisión del 2026-11-30, §4.
//
// RELEVAMIENTO, que es lo primero que pide el prompt: la bodega NO era
// un invento pendiente. Ya existían la tabla `inv_bodegas` con su código
// y su «por omisión», la existencia POR BODEGA en `inv_lotes.bodega_id`,
// el traslado entre bodegas (una salida y una entrada ligadas), y la
// elección de bodega al registrar una compra por XML. Lo que faltaba era
// la sede, el responsable y ESTA PANTALLA: sin ella, una clínica con dos
// bodegas no podía ni ver cuáles tenía.
//
// ---------------------------------------------------------------------
// LO QUE ESTA PANTALLA NO PUEDE DEJAR DE DECIR
// ---------------------------------------------------------------------
//
//   1. CUÁNTO HAY EN CADA BODEGA. Es lo que convierte la lista en algo
//      útil: una bodega con existencia no se puede desactivar, y la
//      pantalla lo muestra ANTES de que alguien lo intente.
//   2. CUÁL ES LA PRINCIPAL. Un movimiento sin bodega elegida va ahí;
//      si no hubiera ninguna, no tendría a dónde ir.
//   3. QUE DESACTIVAR NO VACÍA. Lo que queda en una bodega inactiva es
//      inventario que nadie va a encontrar, así que primero se traslada.
// ---------------------------------------------------------------------

interface Bodega {
  id: string;
  codigo: string;
  nombre: string;
  sede: string | null;
  es_default: boolean;
  activo: boolean;
  responsable_id: string | null;
  responsable: string | null;
  productos: number;
  unidades: string;
}

export function Bodegas() {
  const toast = useToast();
  const { puede } = useAuth();
  const puedeEditar = puede("clinica.configurar");

  const [bodegas, setBodegas] = useState<Bodega[]>([]);
  const [personas, setPersonas] = useState<PersonaDeLaClinica[]>([]);
  const [cargando, setCargando] = useState(true);
  const [editando, setEditando] = useState<string | null>(null);

  // El formulario, uno solo para crear y para corregir.
  const [codigo, setCodigo] = useState("");
  const [nombre, setNombre] = useState("");
  const [sede, setSede] = useState("");
  const [responsableId, setResponsableId] = useState("");

  const cargar = useCallback(() => {
    setCargando(true);
    Promise.all([inventarioApi.bodegas(), clinicaApi.personas()])
      .then(([b, p]) => {
        setBodegas(b.bodegas as unknown as Bodega[]);
        setPersonas(p.personas);
      })
      .catch((e) => toast.error(e instanceof Error ? e.message : "No se pudo cargar."))
      .finally(() => setCargando(false));
  }, [toast]);

  useEffect(cargar, [cargar]);

  const limpiar = () => {
    setEditando(null);
    setCodigo("");
    setNombre("");
    setSede("");
    setResponsableId("");
  };

  const guardar = async () => {
    if (nombre.trim().length < 2) {
      toast.error("La bodega necesita un nombre.");
      return;
    }
    try {
      if (editando) {
        await inventarioApi.actualizarBodega(editando, {
          nombre: nombre.trim(),
          sede: sede.trim(),
          responsableId: responsableId || "",
        });
        toast.exito("Bodega corregida.");
      } else {
        if (codigo.trim().length < 1) {
          toast.error("La bodega necesita un código corto: es con lo que se la elige al mover stock.");
          return;
        }
        await inventarioApi.crearBodega({
          codigo: codigo.trim().toUpperCase(),
          nombre: nombre.trim(),
          sede: sede.trim() || undefined,
          responsableId: responsableId || undefined,
        });
        toast.exito("Bodega creada.");
      }
      limpiar();
      cargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar.");
    }
  };

  const { dialogo } = useCambiosSinGuardar({
    hayCambios: nombre.trim().length > 0 || codigo.trim().length > 0 || sede.trim().length > 0,
    onGuardar: guardar,
    queSePierde: "la bodega que está cargando",
  });

  if (cargando) return <LoadingState />;

  return (
    <div className="flex flex-col gap-4">
      {dialogo}
      <PageHeader
        titulo="Bodegas"
        subtitulo="Dónde está guardado cada producto. Un movimiento sin bodega elegida va a la principal."
        icono="inventario"
        modulo="inventario"
      />

      {puedeEditar && (
        <Card>
          <CardTitle>{editando ? "Corregir la bodega" : "Una bodega nueva"}</CardTitle>
          <CardDescription>
            El código es corto porque es con lo que se la elige al mover stock: FARM, QUIR, SEDE2.
          </CardDescription>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Input
              label="Código"
              name="codigoBodega"
              value={codigo}
              disabled={editando !== null}
              onChange={(e) => setCodigo(e.target.value)}
              placeholder="FARM"
            />
            <Input
              label="Nombre"
              name="nombreBodega"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Farmacia"
            />
            <Input
              label="Sede (opcional)"
              name="sedeBodega"
              value={sede}
              onChange={(e) => setSede(e.target.value)}
              placeholder="Local principal"
            />
            <Select
              label="Responsable (opcional)"
              name="responsableBodega"
              value={responsableId}
              onChange={(e) => setResponsableId(e.target.value)}
              options={[
                { value: "", label: "Sin responsable" },
                ...personas.map((p) => ({ value: p.id, label: p.nombre })),
              ]}
            />
          </div>
          <div className="mt-3 flex justify-end gap-2">
            {editando && (
              <Button variant="secondary" onClick={limpiar}>
                Cancelar
              </Button>
            )}
            <Button onClick={() => void guardar()}>{editando ? "Guardar" : "Crear"}</Button>
          </div>
        </Card>
      )}

      <Table
        data={bodegas}
        rowKey={(b) => b.id}
        columns={[
          {
            key: "nombre",
            header: "Bodega",
            render: (b: Bodega) => (
              <div>
                <p className="font-semibold text-text-primary">
                  {b.nombre}{" "}
                  {b.es_default && <Badge variant="info">Principal</Badge>}
                  {!b.activo && <Badge variant="neutral">Inactiva</Badge>}
                </p>
                <p className="text-xs text-text-muted">
                  {b.codigo}
                  {b.sede ? ` · ${b.sede}` : ""}
                  {b.responsable ? ` · ${b.responsable}` : ""}
                </p>
              </div>
            ),
          },
          {
            key: "contenido",
            header: "Qué tiene adentro",
            render: (b: Bodega) =>
              Number(b.unidades) === 0 ? (
                <span className="text-text-muted">Vacía</span>
              ) : (
                <span>
                  {b.productos} producto(s) · {Number(b.unidades).toLocaleString("es-CR")} unidades
                </span>
              ),
          },
          {
            key: "acciones",
            header: "",
            render: (b: Bodega) =>
              puedeEditar ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setEditando(b.id);
                      setCodigo(b.codigo);
                      setNombre(b.nombre);
                      setSede(b.sede ?? "");
                      setResponsableId(b.responsable_id ?? "");
                    }}
                  >
                    Corregir
                  </Button>
                  {!b.es_default && b.activo && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        inventarioApi
                          .actualizarBodega(b.id, { esDefault: true })
                          .then(() => {
                            toast.exito(`«${b.nombre}» es la bodega principal.`);
                            cargar();
                          })
                          .catch((e) =>
                            toast.error(e instanceof Error ? e.message : "No se pudo.")
                          )
                      }
                    >
                      Hacerla principal
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      inventarioApi
                        .actualizarBodega(b.id, { activo: !b.activo })
                        .then(() => {
                          toast.exito(b.activo ? "Bodega desactivada." : "Bodega activada.");
                          cargar();
                        })
                        .catch((e) =>
                          // El 409 trae el motivo escrito: existencia
                          // pendiente, o es la principal.
                          toast.error(e instanceof Error ? e.message : "No se pudo.")
                        )
                    }
                  >
                    {b.activo ? "Desactivar" : "Activar"}
                  </Button>
                </div>
              ) : null,
          },
        ]}
      />

      <p className="text-xs text-text-muted">
        Para mover stock de una bodega a otra, use <strong>Inventario › Movimientos › Traslado</strong>:
        queda como una salida y una entrada ligadas, con su responsable y su motivo.
      </p>
    </div>
  );
}
