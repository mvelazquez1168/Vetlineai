import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Table, TableColumn } from "../../components/ui/Table";
import { FichaPropietarioModal } from "../../components/caso/FichaPropietarioModal";
import {
  FiltrosDelFichero,
  NivelDeRiesgo,
  PropietarioListado,
  propietariosApi,
} from "../../lib/propietariosApi";
import { MenuExportar, Modal, PageHeader, useToast } from "../../components/ui";
import { ModalNuevoPropietario } from "../../components/propietario/ModalNuevoPropietario";
import { PanelFiltrosFichero } from "../../components/propietario/PanelFiltrosFichero";
import { Regla, crmGestionApi } from "../../lib/crmGestionApi";
import { guardarComoArchivo } from "../../lib/descargas";
import { useAuth } from "../../hooks/useAuth";
import { useRecientes } from "../../hooks/useRecientes";

const POR_PAGINA = 20;

// Fichero de clientes de la clínica — no existía ninguna pantalla para
// consultar propietarios fuera del contexto de un caso o una cita
// puntual (solo el typeahead de 10 resultados de los wizards).
//
// ---------------------------------------------------------------------
// LOS FILTROS SON SEGMENTOS DEL CRM (ajustes del 2026-11-30, §5)
// ---------------------------------------------------------------------
//
// El pedido era explícito: «no dupliques el CRM». Así que esta pantalla
// manda filtros, el backend los traduce a una regla del motor del 14 y
// DEVUELVE esa regla con la lista. Con eso:
//
//   · «riesgo alto» acá significa lo mismo que en la ficha del cliente y
//     en la bandeja del día, porque es la misma cuenta;
//   · el botón de guardar como segmento manda la regla que ya vino, sin
//     volver a traducir nada: el segmento guardado es EL que se estaba
//     viendo, no uno parecido;
//   · la exportación sale del backend con los mismos filtros.
// ---------------------------------------------------------------------

const ETIQUETA_RIESGO: Record<NivelDeRiesgo, { texto: string; variante: "error" | "warning" | "success" | "neutral" }> = {
  alto: { texto: "Alto", variante: "error" },
  medio: { texto: "Medio", variante: "warning" },
  bajo: { texto: "Bajo", variante: "success" },
  sin_historial: { texto: "Sin historial", variante: "neutral" },
};

export function Propietarios() {
  const toast = useToast();
  const { puede } = useAuth();
  const [propietarios, setPropietarios] = useState<PropietarioListado[]>([]);
  // Alta de cliente (anexo 07-03, A5): hasta ahora el fichero era de
  // solo consulta y el único camino para crear un cliente estaba en el
  // wizard de Nuevo caso, que es solo para médicos.
  const [altaAbierta, setAltaAbierta] = useState(false);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(1);
  const [filtros, setFiltros] = useState<FiltrosDelFichero>({});
  const [verFiltros, setVerFiltros] = useState(false);
  const [reglaAplicada, setReglaAplicada] = useState<Regla | null>(null);
  const [descripcion, setDescripcion] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  // -------------------------------------------------------------------
  // LA FICHA DEL CLIENTE VIVE EN LA URL
  // -------------------------------------------------------------------
  //
  // Era un estado local, así que la ficha de un cliente **no tenía
  // dirección**: no se podía enlazar, ni volver a ella, ni mandársela a
  // nadie. Eso es lo que hacía que tres lugares distintos «llevaran al
  // cliente» dejándote en una lista de 2 943 nombres para que lo
  // buscaras otra vez (la paleta, los recientes, los «Ver →» de
  // Reportes).
  //
  // Con `?id=…` la ficha es un destino. El estado sigue existiendo para
  // que abrirla y cerrarla no recargue nada, pero manda la URL.
  const [parametros, setParametros] = useSearchParams();
  const propietarioAbiertoId = parametros.get("id");
  const abrirFicha = (id: string) => {
    const siguientes = new URLSearchParams(parametros);
    siguientes.set("id", id);
    setParametros(siguientes, { replace: false });
  };
  const cerrarFicha = () => {
    const siguientes = new URLSearchParams(parametros);
    siguientes.delete("id");
    setParametros(siguientes, { replace: true });
  };
  const [guardandoSegmento, setGuardandoSegmento] = useState(false);
  const [nombreSegmento, setNombreSegmento] = useState("");

  const puedeGuardarSegmento = puede("crm.segmentos.editar");

  const cargar = useCallback(() => {
    setIsLoading(true);
    propietariosApi
      .listar(filtros, pagina)
      .then((data) => {
        setPropietarios(data.propietarios);
        setTotal(data.total);
        setReglaAplicada(data.regla);
        setDescripcion(data.filtrosAplicados);
      })
      .catch((e) => toast.error(e instanceof Error ? e.message : "No se pudo cargar el fichero."))
      .finally(() => setIsLoading(false));
    // `toast` es estable; `filtros` se compara por referencia y se
    // reemplaza entero en cada cambio, que es justo lo que se quiere.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtros, pagina]);

  useEffect(() => {
    const timer = setTimeout(cargar, 300);
    return () => clearTimeout(timer);
  }, [cargar]);

  const cambiarFiltros = (nuevos: FiltrosDelFichero) => {
    setFiltros(nuevos);
    setPagina(1);
  };

  const exportar = async (formato: "excel" | "pdf") => {
    try {
      const { blob, filename } = await propietariosApi.exportar(filtros, formato);
      guardarComoArchivo(blob, filename ?? `clientes.${formato === "pdf" ? "pdf" : "xlsx"}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo generar el archivo.");
    }
  };

  const guardarSegmento = async () => {
    if (!reglaAplicada) return;
    if (nombreSegmento.trim().length < 3) {
      toast.error("El segmento necesita un nombre de al menos 3 letras.");
      return;
    }
    try {
      await crmGestionApi.guardarSegmento({
        nombre: nombreSegmento.trim(),
        descripcion: descripcion,
        // LA REGLA QUE VINO DEL BACKEND, tal cual. Es lo que garantiza
        // que el segmento guardado dé los mismos clientes que la tabla.
        reglas: reglaAplicada,
      });
      toast.exito(`Segmento «${nombreSegmento.trim()}» guardado. Ya se puede usar en una campaña.`);
      setGuardandoSegmento(false);
      setNombreSegmento("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar el segmento.");
    }
  };

  const totalPaginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const desdeRegistro = total === 0 ? 0 : (pagina - 1) * POR_PAGINA + 1;
  const hastaRegistro = Math.min(pagina * POR_PAGINA, total);

  const columns: TableColumn<PropietarioListado>[] = [
    {
      key: "nombre",
      header: "Nombre",
      render: (p) => (
        <button
          type="button"
          onClick={() => abrirFicha(p.id)}
          className="font-semibold text-primary hover:underline"
        >
          {p.nombre}
        </button>
      ),
    },
    {
      key: "identificacion",
      header: "Identificación",
      render: (p) =>
        p.numero_identificacion ? `${p.tipo_identificacion_etiqueta}: ${p.numero_identificacion}` : "—",
    },
    { key: "telefono", header: "Teléfono", render: (p) => p.telefono ?? "—" },
    { key: "email", header: "Correo", render: (p) => p.email ?? "—" },
    { key: "mascotas", header: "Mascotas", render: (p) => p.cantidad_pacientes },
    { key: "ingreso", header: "Ingresó", render: (p) => p.ingreso ?? "—" },
    {
      key: "ultima",
      header: "Última visita",
      render: (p) => p.ultima_visita ?? <span className="text-text-muted">Nunca</span>,
    },
    {
      key: "riesgo",
      header: "Riesgo",
      render: (p) => {
        const r = ETIQUETA_RIESGO[p.riesgo] ?? ETIQUETA_RIESGO.sin_historial;
        return <Badge variant={r.variante}>{r.texto}</Badge>;
      },
    },
  ];

  return (
    <div>
      <PageHeader
        titulo="Propietarios"
        subtitulo="Fichero de clientes de la clínica. Busque por nombre, teléfono, correo o número de identificación."
        icono="propietario"
        modulo="propietarios"
        accion={
          <div className="flex flex-wrap items-center gap-2">
            <MenuExportar onExportar={exportar} deshabilitado={total === 0} />
            <Button onClick={() => setAltaAbierta(true)}>+ Nuevo propietario</Button>
          </div>
        }
      />

      <ModalNuevoPropietario
        abierto={altaAbierta}
        onCerrar={() => setAltaAbierta(false)}
        onCreado={(id) => {
          setAltaAbierta(false);
          abrirFicha(id);
          void cargar();
        }}
      />

      <div className="mt-6 flex flex-wrap items-end gap-3">
        <div className="max-w-md flex-1">
          <Input
            placeholder="Buscar propietario…"
            // ES UN FILTRO, no un dato a medio cargar: nadie pierde nada
            // por navegar con media búsqueda escrita. Es la marca que
            // `useFormularioSucio` y su verificador ya reconocen (§4.7).
            data-sin-guardar="no"
            value={filtros.q ?? ""}
            onChange={(e) => cambiarFiltros({ ...filtros, q: e.target.value })}
          />
        </div>
        <Button variant="secondary" onClick={() => setVerFiltros((v) => !v)}>
          {verFiltros ? "Ocultar filtros" : "Filtros"}
        </Button>
        {puedeGuardarSegmento && reglaAplicada && (
          <Button
            variant="secondary"
            onClick={() => setGuardandoSegmento(true)}
            title="Guarda esta combinación de filtros como segmento del CRM, para volver a usarla o armar una campaña."
          >
            Guardar como segmento
          </Button>
        )}
      </div>

      {verFiltros && (
        <PanelFiltrosFichero
          filtros={filtros}
          onCambiar={cambiarFiltros}
          descripcion={descripcion}
          total={total}
        />
      )}

      <div className="mt-6">
        {isLoading ? (
          <p className="text-text-muted">Cargando…</p>
        ) : (
          <Table
            columns={columns}
            data={propietarios}
            rowKey={(p) => p.id}
            emptyMessage="No hay propietarios para esta búsqueda."
          />
        )}
      </div>

      {total > 0 && (
        <div className="mt-4 flex items-center justify-between">
          <p className="text-sm text-text-muted">
            Mostrando {desdeRegistro}–{hastaRegistro} de {total} propietarios
          </p>
          <div className="flex items-center gap-3">
            <Button
              variant="secondary"
              onClick={() => setPagina((p) => Math.max(1, p - 1))}
              disabled={pagina <= 1}
            >
              Anterior
            </Button>
            <span className="text-sm text-text-muted">
              Página {pagina} de {totalPaginas}
            </span>
            <Button
              variant="secondary"
              onClick={() => setPagina((p) => Math.min(totalPaginas, p + 1))}
              disabled={pagina >= totalPaginas}
            >
              Siguiente
            </Button>
          </div>
        </div>
      )}

      {guardandoSegmento && (
        <Modal
          open
          onClose={() => setGuardandoSegmento(false)}
          title="Guardar como segmento"
          ancho="md"
        >
          <p className="text-sm text-text-secondary">
            Se guarda la <strong>regla</strong>, no la lista. Dentro de seis meses, este segmento va
            a significar lo mismo con otros clientes — y por eso sirve para una campaña.
          </p>
          <p className="mt-2 text-sm text-text-muted">{descripcion}</p>
          <div className="mt-4">
            <Input
              label="Nombre del segmento"
              name="nombreSegmento"
              value={nombreSegmento}
              onChange={(e) => setNombreSegmento(e.target.value)}
              placeholder="Clientes de dos mascotas en riesgo"
            />
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setGuardandoSegmento(false)}>
              Cancelar
            </Button>
            <Button onClick={() => void guardarSegmento()}>Guardar</Button>
          </div>
        </Modal>
      )}

      {propietarioAbiertoId && (
        <FichaPropietarioModal
          propietarioId={propietarioAbiertoId}
          onClose={cerrarFicha}
          onGuardado={cargar}
        />
      )}
    </div>
  );
}
