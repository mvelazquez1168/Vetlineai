import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Card, CardDescription, CardTitle, EmptyState, Input } from "../../components/ui";
import { Icono } from "../../components/ui/Icono";
import { ColorDeGrupo, colorDeGrupo } from "../../lib/coloresDeGrupo";
import { useAuth } from "../../hooks/useAuth";
import { useModulos } from "../../hooks/useModulos";
import { reportesApi } from "../../lib/reportesApi";

// ---------------------------------------------------------------------
// EL CATÁLOGO DE REPORTES — cola C, punto 28.
//
// ---------------------------------------------------------------------
// POR QUÉ UN CATÁLOGO Y NO VEINTE REPORTES NUEVOS
// ---------------------------------------------------------------------
//
// El relevamiento
// (`docs/reportes/relevamiento-reportes-basicos-2026-12-09.md`) encontró
// que la mayor parte de los reportes que el prompt pide **ya existen**,
// repartidos en Finanzas, Caja, Inventario, CRM y Calidad de datos. Lo
// que no existía era el lugar donde buscarlos: alguien que quiere «las
// ventas por línea de negocio» no tiene por qué saber que eso vive en
// «Resultados y rentabilidad».
//
// Así que esto **enlaza**, no copia. Un reporte reconstruido acá sería
// una segunda respuesta a la misma pregunta, que es el defecto que este
// repo pasa el día cerrando.
//
// ---------------------------------------------------------------------
// LO QUE NO SE PUEDE VER, NO SE OFRECE
// ---------------------------------------------------------------------
//
// Cada entrada declara su permiso y su módulo. Sin el permiso no
// aparece: un catálogo que ofrece diez reportes y da 403 en seis es peor
// que uno que ofrece cuatro. Y sin el módulo habilitado tampoco —los
// reportes de caja en una clínica que no usa caja mostrarían ceros que
// parecen información—.
// ---------------------------------------------------------------------

type Modulo = "ventas" | "inventario" | "facturacion" | "expediente" | "crm" | null;

interface EntradaDeReporte {
  titulo: string;
  /** Qué contesta. Es lo que se busca cuando uno no sabe el nombre. */
  que: string;
  a: string;
  /** Sin este permiso no aparece. `null` = cualquiera del personal. */
  permiso: string | null;
  modulo: Modulo;
  /** Palabras por las que alguien lo buscaría y no están en el título. */
  tambien?: string;
}

interface GrupoDeReportes {
  grupo: string;
  icono: Parameters<typeof Icono>[0]["nombre"];
  entradas: EntradaDeReporte[];
}

const CATALOGO: GrupoDeReportes[] = [
  {
    grupo: "Ventas",
    icono: "caja",
    entradas: [
      {
        titulo: "Ventas por período",
        que: "Total, cantidad de cuentas y ticket promedio, por día, semana o mes.",
        a: "/reportes/basicos/ventas-por-periodo",
        permiso: "caja.ver",
        modulo: "ventas",
        tambien: "facturación ingresos tiquete promedio",
      },
      {
        titulo: "Ventas por producto o servicio",
        que: "Cantidad, monto y margen de cada ítem, de mayor a menor.",
        a: "/finanzas/gestion?tab=items",
        permiso: "finanzas.ver",
        modulo: null,
        tambien: "margen rentabilidad ítems",
      },
      {
        titulo: "Ventas por línea de negocio",
        que: "Consulta, farmacia, grooming, cirugía, laboratorio.",
        a: "/finanzas/gestion",
        permiso: "finanzas.ver",
        modulo: null,
      },
      {
        titulo: "Ventas por cliente",
        que: "Cuánto dejó cada cliente y con qué frecuencia vuelve.",
        a: "/finanzas/gestion?tab=clientes",
        permiso: "finanzas.ver",
        modulo: null,
      },
      {
        titulo: "Ventas y estacionalidad",
        que: "Picos, valles y proyección por línea de negocio.",
        a: "/reportes/ventas-estacionalidad",
        permiso: "ventas.analisis_ver",
        modulo: null,
      },
      {
        titulo: "Reportes de caja",
        que: "Por cajero y medio de pago, arqueos, anulaciones y cuentas por cobrar.",
        a: "/ventas/reportes",
        permiso: "caja.ver",
        modulo: "ventas",
        tambien: "cierre efectivo tarjeta sinpe diferencias",
      },
    ],
  },
  {
    grupo: "Clínica",
    icono: "clinico",
    entradas: [
      {
        titulo: "Vacunas y desparasitaciones aplicadas",
        que: "Qué se aplicó en el período, a quién y quién lo registró.",
        a: "/reportes/basicos/preventivos-aplicados",
        permiso: "cliente.ver",
        modulo: "expediente",
        tambien: "preventivos aplicaciones",
      },
      {
        titulo: "Preventivos vencidos y por vencer",
        que: "A quién hay que llamar: lo vencido y lo que toca en 60 días.",
        a: "/reportes/basicos/preventivos-pendientes",
        permiso: "cliente.ver",
        modulo: "expediente",
        tambien: "vacunas atrasadas recordatorios llamar",
      },
      {
        titulo: "Reporte de atenciones",
        que: "Las atenciones del período, en PDF.",
        a: "/admin/reporte-atenciones",
        permiso: "expediente.ver",
        modulo: "expediente",
      },
      {
        titulo: "Reporte de grooming",
        que: "Los servicios de estética del período, con su monto y su cobro.",
        a: "/admin/reporte-grooming",
        permiso: "reportes.ver",
        modulo: "ventas",
        tambien: "bano estetica peluqueria aseo corte de unas",
      },
      {
        titulo: "Casos clínicos",
        que: "Los casos abiertos y cerrados, con su estado.",
        a: "/admin/casos",
        permiso: "expediente.ver",
        modulo: "expediente",
      },
      {
        titulo: "Medicamentos controlados",
        que: "El libro por sustancia y sus arqueos.",
        a: "/inventario/controlados",
        permiso: "controlados.ver_libro",
        modulo: "inventario",
      },
    ],
  },
  {
    grupo: "Clientes",
    icono: "propietario",
    entradas: [
      {
        titulo: "Clientes por recuperar",
        que: "Los que deben todo y no vuelven: para llamarlos.",
        a: "/crm?tab=por-recuperar",
        permiso: "crm.ver",
        modulo: "crm",
        tambien: "no regresan perdidos reactivar",
      },
      {
        titulo: "Clientes que no regresan",
        que: "Tenían mascota y venían seguido, y dejaron de venir. Para llamarlos.",
        a: "/reportes/basicos/clientes-que-no-regresan",
        permiso: "cliente.ver",
        modulo: null,
        tambien: "retención perdidos inactivos se fueron recuperar",
      },
      {
        titulo: "Calidad de los datos",
        que: "Duplicados, fichas por completar y productos sin clasificar.",
        a: "/admin/calidad-datos",
        permiso: "cliente.ver",
        modulo: null,
        tambien: "sin teléfono sin correo incompletos",
      },
      {
        titulo: "Fidelización y retención",
        que: "Quién vuelve, quién se va y los paquetes prepagados.",
        a: "/admin/fidelizacion",
        permiso: "crm.ver",
        modulo: "crm",
      },
      {
        titulo: "Envíos a clientes",
        que: "Todo lo que se le mandó a cada cliente y por qué canal.",
        a: "/admin/envios",
        permiso: "cliente.ver",
        modulo: null,
      },
    ],
  },
  {
    grupo: "Inventario",
    icono: "inventario",
    entradas: [
      {
        titulo: "Existencias y kárdex",
        que: "Qué hay, en qué bodega, y el movimiento de cada producto con su saldo.",
        a: "/inventario",
        permiso: "inventario.ver",
        modulo: "inventario",
        tambien: "stock lotes vencimientos bajo mínimo",
      },
      {
        titulo: "Movimientos de inventario",
        que: "Entradas, salidas, traslados y ajustes, con quién y por qué.",
        a: "/inventario/movimientos",
        permiso: "inventario.ver",
        modulo: "inventario",
        tambien: "mermas ajustes",
      },
    ],
  },
  {
    grupo: "Finanzas",
    icono: "reportes",
    entradas: [
      {
        titulo: "Resultados y rentabilidad",
        que: "Estado de resultados del mes, margen por línea y por ítem.",
        a: "/finanzas/gestion",
        permiso: "finanzas.ver",
        modulo: null,
      },
      {
        titulo: "Cuentas por pagar y gastos",
        que: "Facturas por vencimiento, pagos del período y gastos por categoría.",
        a: "/finanzas",
        permiso: "finanzas.ver",
        modulo: null,
        tambien: "proveedores vencidas IVA",
      },
      {
        titulo: "Análisis y correlaciones",
        que: "Qué mueve los números, con su nivel de confianza.",
        a: "/reportes/analisis",
        permiso: "analisis.ver",
        modulo: null,
      },
    ],
  },
];

/**
 * De qué grupo sale un reporte, por su ruta.
 *
 * «Los suyos» aplana las entradas de todos los grupos, y sin esto una
 * tarjeta ahí no sabría de qué color pintarse. Se busca en el catálogo
 * en vez de guardar el grupo en cada entrada: el grupo ya está escrito
 * una vez, arriba, y repetirlo en las 25 entradas es la forma de que un
 * día uno diga «Ventas» y su grupo diga «Finanzas».
 */
function grupoDe(ruta: string): string {
  return CATALOGO.find((g) => g.entradas.some((e) => e.a === ruta))?.grupo ?? "";
}

/** Las claves de los favoritos, por persona: es una preferencia local. */
function claveFavoritos(userId: string | null): string {
  return `vetplatform_reportes_favoritos_${userId ?? "anonimo"}`;
}

export function CatalogoDeReportes() {
  const { user, puede } = useAuth();
  const { tieneModulo } = useModulos();
  const [busqueda, setBusqueda] = useState("");
  const [favoritos, setFavoritos] = useState<string[]>([]);
  /**
   * Los reportes básicos que el BACKEND dice que esta persona puede ver.
   *
   * Se pregunta en vez de deducirlo: el permiso de cada reporte lo
   * declara `reportes/basicos.ts` y la ruta lo exige con el mismo dato.
   * Si el catálogo lo dedujera por su cuenta, el día que uno cambie el
   * síntoma sería una pantalla que da 403 recién al abrirla.
   */
  const [basicosPermitidos, setBasicosPermitidos] = useState<string[] | null>(null);

  useEffect(() => {
    try {
      const crudo = localStorage.getItem(claveFavoritos(user?.userId ?? null));
      setFavoritos(crudo ? (JSON.parse(crudo) as string[]) : []);
    } catch {
      setFavoritos([]);
    }
  }, [user?.userId]);

  useEffect(() => {
    reportesApi
      .basicosPermitidos()
      .then((r) => setBasicosPermitidos(r.reportes))
      .catch(() => setBasicosPermitidos([]));
  }, []);

  const alternarFavorito = (a: string) => {
    setFavoritos((previos) => {
      const siguiente = previos.includes(a)
        ? previos.filter((x) => x !== a)
        : [...previos, a];
      try {
        localStorage.setItem(claveFavoritos(user?.userId ?? null), JSON.stringify(siguiente));
      } catch {
        // Los favoritos son una comodidad: si la cuota está llena, no se
        // rompe el catálogo por esto.
      }
      return siguiente;
    });
  };

  const visibles = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();
    return CATALOGO.map((g) => ({
      ...g,
      entradas: g.entradas.filter((e) => {
        if (e.permiso && !puede(e.permiso)) return false;
        if (e.modulo && !tieneModulo(e.modulo)) return false;
        // LOS BÁSICOS, SEGÚN EL BACKEND. Mientras la respuesta no llegue
        // se muestran: esconderlos y después aparecerlos haría parpadear
        // el catálogo.
        if (e.a.startsWith("/reportes/basicos/") && basicosPermitidos !== null) {
          const clave = e.a.split("/").pop()!;
          if (!basicosPermitidos.includes(clave)) return false;
        }
        if (texto === "") return true;
        return `${e.titulo} ${e.que} ${e.tambien ?? ""}`.toLowerCase().includes(texto);
      }),
    })).filter((g) => g.entradas.length > 0);
  }, [busqueda, puede, tieneModulo, basicosPermitidos]);

  const todas = CATALOGO.flatMap((g) => g.entradas);
  const misFavoritos = todas.filter(
    (e) =>
      favoritos.includes(e.a) &&
      (!e.permiso || puede(e.permiso)) &&
      (!e.modulo || tieneModulo(e.modulo))
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="max-w-md">
        <Input
          name="buscar-reporte"
          label="Buscar un reporte"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="«vacunas», «margen», «por cobrar»…"
        />
        <p className="mt-1 text-xs text-text-muted">
          Busca también por lo que el reporte contesta, no solo por su nombre.
        </p>
      </div>

      {misFavoritos.length > 0 && busqueda.trim() === "" && (
        <Card>
          <CardTitle>Los suyos</CardTitle>
          <CardDescription>Los que marcó con la estrella.</CardDescription>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {/* CADA FAVORITO CONSERVA EL COLOR DE SU GRUPO. Es lo que
                hace que «Los suyos» no sea una lista gris de cinco cosas
                sueltas: el verde dice que ese es de Ventas sin tener que
                leerlo. */}
            {misFavoritos.map((e) => (
              <FilaDeReporte
                key={e.a}
                entrada={e}
                color={colorDeGrupo(grupoDe(e.a))}
                favorito
                alAlternar={() => alternarFavorito(e.a)}
              />
            ))}
          </ul>
        </Card>
      )}

      {visibles.length === 0 ? (
        <EmptyState
          titulo="Ningún reporte con esas palabras"
          texto="Pruebe con menos letras, o con lo que el reporte contesta («cuánto vendí», «quién no vuelve»)."
        />
      ) : (
        visibles.map((g) => {
          const color = colorDeGrupo(g.grupo);
          return (
            // LA FRANJA VA ARRIBA Y OCUPA TODO EL ANCHO: es lo que se ve
            // antes de leer el título, y lo que permite encontrar «el de
            // Ventas» bajando con la rueda del mouse sin leer nada.
            // `overflow-hidden` para que la franja respete la esquina
            // redondeada de la Card.
            <Card key={g.grupo} className="overflow-hidden p-0">
              <div className={"h-1.5 w-full " + color.solido} />
              <div className="p-4 sm:p-5">
                <CardTitle>
                  <span className="inline-flex items-center gap-2">
                    {/* EL ÍCONO EN BLANCO SOBRE EL CÍRCULO SÓLIDO, no
                        del color sobre un lavado: medido, el color sobre
                        su propio lavado no llega al 3:1 que pide WCAG
                        1.4.11 para objetos gráficos. Blanco sobre el
                        sólido da 4.74:1 en el peor caso. */}
                    <span
                      className={
                        "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white " +
                        color.solido
                      }
                    >
                      <Icono nombre={g.icono} tamano={20} />
                    </span>
                    {/* EL TÍTULO NO VA DEL COLOR DEL GRUPO: el naranja de
                        Clínica sobre su propio tinte da 4.27:1, por
                        debajo de AA para texto. En `text-primary` da
                        15:1, y el color ya lo pone el círculo. */}
                    {g.grupo}
                  </span>
                </CardTitle>
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {g.entradas.map((e) => (
                    <FilaDeReporte
                      key={e.a}
                      entrada={e}
                      color={color}
                      favorito={favoritos.includes(e.a)}
                      alAlternar={() => alternarFavorito(e.a)}
                    />
                  ))}
                </ul>
              </div>
            </Card>
          );
        })
      )}
    </div>
  );
}

function FilaDeReporte({
  entrada,
  color,
  favorito,
  alAlternar,
}: {
  entrada: EntradaDeReporte;
  /** El color del grupo del que sale. Lo resuelve quien la dibuja. */
  color: ColorDeGrupo;
  favorito: boolean;
  alAlternar: () => void;
}) {
  return (
    // EL TINTE ES 8 %, NO 12 NI 14. Medido: al 12 % la descripción en
    // `text-muted` baja de 4.5:1 y deja de cumplir AA; al 8 % da 4.74:1
    // en el peor caso. Al pasar el mouse sube a 14 %, que ahí sí se
    // puede porque es momentáneo y el texto no se queda ahí para leerlo.
    <li
      className={[
        "flex items-start gap-2 rounded-xl border border-black/5 border-l-4 p-3 transition-colors",
        color.borde,
        color.tinte,
        color.tinteEncima,
      ].join(" ")}
    >
      <button
        type="button"
        onClick={alAlternar}
        aria-label={favorito ? `Quitar ${entrada.titulo} de los suyos` : `Marcar ${entrada.titulo}`}
        className={[
          "mt-0.5 text-lg leading-none transition-colors",
          // LA ESTRELLA MARCADA VA DEL COLOR DEL GRUPO, no del ámbar de
          // «aviso». Es un objeto gráfico y no texto, así que el umbral
          // es 3:1: el peor caso sobre el tinte da 4.27:1.
          favorito ? color.texto : "text-text-muted/40 hover:text-text-muted",
        ].join(" ")}
      >
        {favorito ? "★" : "☆"}
      </button>
      <div className="min-w-0 flex-1">
        <Link to={entrada.a} className="font-semibold text-text-primary hover:underline">
          {entrada.titulo}
        </Link>
        <p className="text-xs text-text-muted">{entrada.que}</p>
      </div>
    </li>
  );
}
