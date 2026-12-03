import { Link } from "react-router-dom";
import {
  Button,
  Card,
  CardDescription,
  CardTitle,
  PageHeader,
  Tabs,
} from "../../components/ui";
import { useEffect, useState } from "react";
import { ETIQUETA_ORIGEN, crmGestionApi } from "../../lib/crmGestionApi";
import { Duplicados } from "./Duplicados";
import { SinClasificar } from "../inventario/SinClasificar";
import { ColasDeMigracion } from "../../components/migracion/ColasDeMigracion";
import { useAuth } from "../../hooks/useAuth";

// ---------------------------------------------------------------------
// CALIDAD DE DATOS — punto 6 del 2026-11-27.
//
// Tres listas que son la misma tarea —«esto está incompleto o repetido
// y alguien tiene que arreglarlo»— y que antes vivían en tres lugares
// que no se hablaban: los duplicados en Administración, los productos
// sin clasificar en Inventario, y las fichas por completar en ninguna
// parte (solo como filtro dentro del listado de pacientes).
//
// Juntarlas tiene un efecto práctico: alguien puede dedicarle media
// hora a «la base está sucia» sin tener que saber en qué módulo vive
// cada suciedad.
//
// LAS PANTALLAS NO SE DUPLICAN: son las mismas, dibujadas acá dentro.
// «Productos sin clasificar» sigue estando en Inventario, que es donde
// la busca quien está en farmacia.
// ---------------------------------------------------------------------

export function CalidadDeDatos() {
  // LA PESTANA DE LA MIGRACION PIDE `clinica.configurar`, que es lo
  // que pide su backend. Sin esta condicion, quien entra con
  // `cliente.ver` veria una pestana que contesta 403 al abrirla: una
  // pantalla que no deberia verse no deberia verse.
  const { puede } = useAuth();
  const veLaMigracion = puede("clinica.configurar");
  return (
    <div>
      <PageHeader
        titulo="Calidad de datos"
        subtitulo="Lo que está repetido o incompleto, en un solo lugar."
        icono="aviso"
        modulo="admin"
      />
      <Tabs
        pestanas={[
          { clave: "duplicados", etiqueta: "Posibles duplicados", icono: "propietario" },
          { clave: "productos", etiqueta: "Productos sin clasificar", icono: "producto" },
          { clave: "fichas", etiqueta: "Fichas por completar", icono: "paciente" },
          // LO QUE EL CRM NO PUDO VALORAR (revisión de la tarde del
          // 2026-11-30, §3). Una oportunidad sin valor no es un problema
          // del CRM: es un precio que falta en el catálogo, y el lugar
          // de eso es esta pantalla.
          { clave: "precios", etiqueta: "Oportunidades sin precio", icono: "caja" },
          // LO QUE DEJO LA MIGRACION (prompt 21 §8). Esta acá y no en
          // una pantalla propia porque es exactamente la misma tarea de
          // las otras cuatro: algo está incompleto y alguien tiene que
          // arreglarlo. La diferencia es de dónde vino, no qué hacer.
          ...(veLaMigracion
            ? [{ clave: "migracion", etiqueta: "De la migración", icono: "recibidos" as const }]
            : []),
        ]}
        porDefecto="duplicados"
      >
        {(activa) =>
          activa === "migracion" ? (
            <div className="mt-4">
              <ColasDeMigracion />
            </div>
          ) : activa === "precios" ? (
            <OportunidadesSinPrecio />
          ) : activa === "productos" ? (
            <SinClasificar sinEncabezado />
          ) : activa === "fichas" ? (
            <FichasPorCompletar />
          ) : (
            <Duplicados sinEncabezado />
          )
        }
      </Tabs>
    </div>
  );
}

/**
 * Las fichas de paciente a las que les falta lo básico.
 *
 * NO SE REIMPLEMENTA LA LISTA: el listado de pacientes ya tiene el
 * filtro «ficha por completar» y la función
 * `pacientes_datos_basicos_faltantes` que lo decide (anexo 07-03, A5).
 * Una segunda lista con su propio criterio sería un segundo criterio, y
 * un día no coincidirían. Acá va la entrada.
 */
function FichasPorCompletar() {
  return (
    <Card className="mt-4">
      <CardTitle>Pacientes con la ficha incompleta</CardTitle>
      <CardDescription>
        Un paciente dado de alta a las apuradas —desde una cita, con el nombre y la especie— deja
        la ficha a medias: sin raza, sin sexo, sin estado reproductivo o sin edad. Son los datos
        que después hacen falta para la dosis, para el protocolo de vacunas y para los avisos.
      </CardDescription>
      <div className="mt-4">
        <Link to="/pacientes?filtro=ficha-incompleta">
          <Button>Ver los pacientes por completar</Button>
        </Link>
      </div>
      <p className="mt-3 text-xs text-text-muted">
        Es el mismo filtro del listado de pacientes: una sola lista y un solo criterio.
      </p>
    </Card>
  );
}

/**
 * Las oportunidades que el CRM no pudo valorar, agrupadas por su tipo.
 *
 * NO SE LISTAN DE A UNA: lo que hay que arreglar no son las ciento
 * cuarenta oportunidades, son los tres o cuatro precios que faltan en el
 * catálogo. Una lista de ciento cuarenta filas con el mismo mensaje
 * esconde eso.
 */
function OportunidadesSinPrecio() {
  const [faltan, setFaltan] = useState<
    Array<{ origen: string; cuantas: number; falta: string }> | null
  >(null);

  useEffect(() => {
    crmGestionApi
      .oportunidadesSinEstimar()
      .then((r) => setFaltan(r.faltan))
      .catch(() => setFaltan([]));
  }, []);

  if (faltan === null) return <p className="text-sm text-text-muted">Cargando…</p>;

  if (faltan.length === 0) {
    return (
      <Card>
        <CardTitle>Todas las oportunidades tienen su valor</CardTitle>
        <CardDescription>
          Nada que arreglar acá: cada oportunidad abierta tiene un precio con el que valorarse.
        </CardDescription>
      </Card>
    );
  }

  return (
    <Card>
      <CardTitle>Oportunidades que no se pueden valorar</CardTitle>
      <CardDescription>
        El CRM calcula cuánto vale cada oportunidad con el precio vigente del ítem. Cuando ese
        precio no está cargado, la oportunidad queda «sin estimar» —no en ₡0— y el total de la
        pantalla de oportunidades lo dice. Lo que hay que arreglar está acá.
      </CardDescription>
      <ul className="mt-3 space-y-2">
        {faltan.map((f) => (
          <li key={f.origen} className="rounded-lg border border-black/5 bg-background p-3">
            <p className="text-sm font-semibold text-text-primary">
              {ETIQUETA_ORIGEN[f.origen] ?? f.origen} · {f.cuantas} oportunidad(es)
            </p>
            <p className="mt-1 text-sm text-text-secondary">{f.falta}</p>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex gap-2">
        <Link to="/inventario?tab=servicios">
          <Button variant="secondary">Ir a los servicios</Button>
        </Link>
        <Link to="/inventario?tab=productos">
          <Button variant="secondary">Ir a los productos</Button>
        </Link>
      </div>
    </Card>
  );
}
