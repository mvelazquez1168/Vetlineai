import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Icono, IndicadorPestana } from "../../components/ui";
import type { NombreIcono } from "../../components/ui";
import { useAuth } from "../../hooks/useAuth";
import { inventarioApi } from "../../lib/inventarioApi";

// ---------------------------------------------------------------------
// LAS SECCIONES DE INVENTARIO — CUATRO GRUPOS, NO DIEZ PESTAÑAS.
//
// Historia corta: el catálogo tenía NUEVE BOTONES EN FILA, el 01c los
// convirtió en nueve pestañas más tres contadores, y una fila de doce
// cosas sigue siendo una lista. En un portátil la fila se cortaba y
// «Bodegas» quedaba detrás de un desplazamiento horizontal que nadie
// descubre.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTOS CUATRO
// ---------------------------------------------------------------------
//
// El criterio no es cuántas caben: es qué está preguntando quien entra,
// y son cuatro preguntas con cuatro momentos distintos.
//
//   · **Catálogo** — «¿qué vende y qué cobra esta clínica?». Productos,
//     servicios, precios y lo que falta clasificar. Se toca al dar de
//     alta algo o al revisar una lista de precios.
//   · **Existencias** — «¿cuánto hay, cómo llegó a eso, y qué me falta?».
//     Bodegas, movimientos, kárdex y alertas miran la misma cantidad
//     desde cuatro lados.
//   · **Toma física** — va sola. No es una consulta: es un operativo que
//     se abre, se cuenta y se cierra, y mientras está abierto no se hace
//     otra cosa. Meterla entre las consultas invitaba a entrar sin
//     querer.
//   · **Compras** — «¿qué le pido al proveedor y qué me facturó?». La
//     orden y su factura son dos mitades del mismo hecho; el punto 26
//     las ligó y tenerlas en pestañas lejanas era parte del problema.
//
// LAS RUTAS NO CAMBIAN. Un enlace viejo, un favorito o lo que diga el
// manual siguen funcionando: cambia cómo se llega, no a dónde. El grupo
// se marca activo por la ruta, así que entrar directo a
// /inventario/kardex abre «Existencias» con Kárdex seleccionado.
//
// Y LAS DIRECCIONES CON `?tab=` SIGUEN LLEVANDO A SU LUGAR: antes el
// catálogo era una sola pantalla con pestañas internas, y quedan
// enlaces vivos —Calidad de datos manda a `?tab=servicios` y a
// `?tab=productos`, las colas de migración también—. Se traducen acá,
// con `replace`, para que el botón de atrás no quede en un bucle.
// ---------------------------------------------------------------------

interface Hija {
  a: string;
  etiqueta: string;
  icono?: NombreIcono;
  /** Cuántas cosas esperan ahí. Se pinta al lado del nombre. */
  cuantas?: number;
}

interface Grupo {
  clave: string;
  etiqueta: string;
  icono: NombreIcono;
  hijas: Hija[];
}

/** `/inventario?tab=X` → la ruta que hoy le corresponde a X. */
const TAB_VIEJA: Record<string, string> = {
  productos: "/inventario",
  catalogo: "/inventario",
  servicios: "/inventario/servicios",
  precios: "/inventario/precios",
  "sin-clasificar": "/inventario/sin-clasificar",
  sinclasificar: "/inventario/sin-clasificar",
  bodegas: "/inventario/bodegas",
  movimientos: "/inventario/movimientos",
  kardex: "/inventario/kardex",
  alertas: "/inventario/alertas",
  conteos: "/inventario/conteos",
  "toma-fisica": "/inventario/conteos",
  compras: "/inventario/compras",
  recibidos: "/facturacion/recibidos",
  "facturas-proveedores": "/facturacion/recibidos",
};

export function SeccionesInventario() {
  const navegar = useNavigate();
  const { pathname } = useLocation();
  const [parametros] = useSearchParams();
  const { esAdminClinica } = useAuth();
  const [alertas, setAlertas] = useState(0);
  const [aprobaciones, setAprobaciones] = useState(0);
  // Productos sin tipo clinico (defecto del 2026-11-27, punto 3): es lo
  // que hace que la receta y las acciones de vacuna no encuentren nada.
  const [sinClasificar, setSinClasificar] = useState(0);

  // LAS DIRECCIONES VIEJAS, antes que nada: si esta visita viene con un
  // `?tab=` que ya tiene ruta propia, se la manda ahí y no se pinta
  // nada de esto.
  const tab = parametros.get("tab");
  const destinoViejo = pathname === "/inventario" && tab ? TAB_VIEJA[tab] : undefined;
  useEffect(() => {
    if (destinoViejo && destinoViejo !== pathname) navegar(destinoViejo, { replace: true });
  }, [destinoViejo, pathname, navegar]);

  useEffect(() => {
    inventarioApi
      .alertas()
      // Lo que de verdad hay que mirar hoy: lo que falta y lo que se
      // vence en 60 dias. Las otras listas de `alertas` (punto de
      // reorden, 30 y 90 dias) se solapan con estas dos y sumarlas
      // daria un contador inflado que nadie podria cuadrar con la
      // pantalla de Alertas.
      .then((r) => setAlertas((r.bajoMinimo?.length ?? 0) + (r.porVencer60?.length ?? 0)))
      .catch(() => setAlertas(0));
  }, []);

  useEffect(() => {
    inventarioApi
      .cuantosSinClasificar()
      .then((r) => setSinClasificar(r.cuantos))
      .catch(() => setSinClasificar(0));
  }, []);

  useEffect(() => {
    if (!esAdminClinica) return;
    inventarioApi
      .ajustes("pendiente")
      .then((r) => setAprobaciones(r.pendientes))
      .catch(() => setAprobaciones(0));
  }, [esAdminClinica]);

  // LOS CONTADORES VAN EN SU SUBPESTAÑA, no al costado de todo.
  // «Alertas» y «Sin clasificar» ahora son secciones con su sitio: un
  // contador que vive aparte de la pantalla que lo explica obliga a
  // recordar cuál abría cuál.
  const grupos: Grupo[] = [
    {
      clave: "catalogo",
      etiqueta: "Catálogo",
      icono: "inventario",
      hijas: [
        { a: "/inventario", etiqueta: "Productos", icono: "inventario" },
        { a: "/inventario/servicios", etiqueta: "Servicios", icono: "clinico" },
        { a: "/inventario/precios", etiqueta: "Precios", icono: "plan" },
        {
          a: "/inventario/sin-clasificar",
          etiqueta: "Sin clasificar",
          icono: "producto",
          cuantas: sinClasificar,
        },
      ],
    },
    {
      clave: "existencias",
      etiqueta: "Existencias",
      icono: "ajustes",
      hijas: [
        // VA PRIMERA, y es la que abre el grupo: «Existencias» llevaba a
        // Bodegas, que dice «136 producto(s) · 9 714 unidades» y nada
        // más. La pregunta que se hace en una clínica es por producto.
        { a: "/inventario/existencias", etiqueta: "Por producto", icono: "inventario" },
        { a: "/inventario/bodegas", etiqueta: "Bodegas", icono: "producto" },
        { a: "/inventario/movimientos", etiqueta: "Movimientos", icono: "ajustes" },
        { a: "/inventario/kardex", etiqueta: "Kárdex", icono: "reportes" },
        { a: "/inventario/alertas", etiqueta: "Alertas", icono: "aviso", cuantas: alertas },
      ],
    },
    {
      clave: "conteos",
      etiqueta: "Toma física",
      icono: "panel",
      hijas: [{ a: "/inventario/conteos", etiqueta: "Toma física", icono: "panel" }],
    },
    {
      clave: "compras",
      etiqueta: "Compras",
      icono: "caja",
      hijas: [
        { a: "/inventario/compras", etiqueta: "Órdenes de compra", icono: "caja" },
        // LA MISMA PANTALLA DE FACTURACIÓN ELECTRÓNICA, con su entrada
        // donde se la busca: quien compra no entra a Facturación.
        { a: "/facturacion/recibidos", etiqueta: "Facturas de proveedores", icono: "recibidos" },
      ],
    },
  ];

  // Gana la coincidencia MÁS LARGA: `/inventario` es prefijo de todas
  // las demás, así que comparar por prefijo sin ordenar dejaría siempre
  // activo el primer grupo.
  let activo: Grupo | null = null;
  let largo = -1;
  for (const g of grupos) {
    for (const h of g.hijas) {
      if (pathname !== h.a && !pathname.startsWith(`${h.a}/`)) continue;
      if (h.a.length > largo) {
        activo = g;
        largo = h.a.length;
      }
    }
  }
  // SIN GRUPO TAMBIÉN ES UNA RESPUESTA. Medicamentos controlados y el
  // consumo de un producto cuelgan de esta misma ruta pero no son
  // secciones de inventario —controlados tiene su propia entrada en el
  // menú—: marcar «Catálogo» en azul diría que se está en una pantalla
  // en la que no se está. Se muestran los cuatro grupos, ninguno
  // encendido, y sin la fila de abajo.

  if (destinoViejo && destinoViejo !== pathname) return null;

  return (
    <div>
      {/* PRIMER NIVEL: los cuatro grupos. No usa `PestanasDeRuta`
          porque un grupo no es una ruta —es un conjunto— y tiene que
          poder marcarse activo desde cualquiera de sus hijas. */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-black/5">
        <nav className="-mb-px flex gap-1 overflow-x-auto" aria-label="Secciones de inventario">
          {grupos.map((g) => (
            <button
              key={g.clave}
              type="button"
              aria-current={g === activo ? "page" : undefined}
              onClick={() => navegar(g.hijas[0].a)}
              className={[
                "flex min-h-11 items-center gap-2 whitespace-nowrap border-b-2 px-4 text-sm transition-colors",
                g === activo
                  ? "border-primary font-semibold text-primary"
                  : "border-transparent text-text-muted hover:text-text-primary",
              ].join(" ")}
            >
              <Icono nombre={g.icono} tamano={16} />
              {g.etiqueta}
            </button>
          ))}
        </nav>
        {esAdminClinica && (
          <div className="flex items-center gap-2 pb-1">
            {/* Aprobaciones SÍ queda como indicador: no es una sección
                de inventario sino una bandeja del administrador, y vive
                dentro de Movimientos. */}
            <IndicadorPestana
              etiqueta="Aprobaciones"
              cantidad={aprobaciones}
              icono="aviso"
              onClick={() => navegar("/inventario/movimientos?ver=aprobaciones")}
            />
          </div>
        )}
      </div>

      {/* SEGUNDO NIVEL: las hijas del grupo activo. Se muestra siempre,
          también con una sola hija: una fila que aparece y desaparece
          mueve el contenido de la página de un clic al otro. */}
      {activo && (
      <nav className="mb-4 flex flex-wrap gap-1" aria-label={`Dentro de ${activo.etiqueta}`}>
        {activo.hijas.map((h) => (
          <NavLink
            key={h.a}
            to={h.a}
            end={h.a === "/inventario"}
            className={({ isActive }) =>
              [
                "flex min-h-9 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm transition-colors",
                isActive
                  ? "bg-primary-suave font-semibold text-primary"
                  : "text-text-muted hover:bg-black/5 hover:text-text-primary",
              ].join(" ")
            }
          >
            {h.icono && <Icono nombre={h.icono} tamano={14} />}
            {h.etiqueta}
            {h.cuantas !== undefined && h.cuantas > 0 && (
              <span className="rounded-full bg-primary px-1.5 text-xs font-semibold text-white">
                {h.cuantas}
              </span>
            )}
          </NavLink>
        ))}
      </nav>
      )}

      <Outlet />
    </div>
  );
}
