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
import { PrecioPorRevisar, TarifaQueNoCuadra, migracionApi } from "../../lib/migracionApi";
import { useToast } from "../../components/ui";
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
          // LO QUE HACE QUE HACIENDA RECHACE UN COMPROBANTE (punto 24,
          // §3). Está acá y no en Facturación porque es la misma tarea
          // de las otras: un dato del catálogo está mal y alguien tiene
          // que mirarlo. La lista de verificación de Facturación lo
          // cuenta y manda para acá.
          ...(veLaMigracion
            ? [
                {
                  clave: "tarifas",
                  etiqueta: "Tarifas y precios",
                  icono: "recibidos" as const,
                },
              ]
            : []),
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
          activa === "tarifas" ? (
            <TarifasYPrecios />
          ) : activa === "migracion" ? (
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

/**
 * Las dos colas que hacen que un comprobante electrónico salga mal.
 *
 * NO SE CORRIGEN SOLAS, y es la razón de que esto sea una pantalla y no
 * un script: una tarifa distinta de la que sugiere el CABYS puede ser
 * correcta —un servicio exento— y un precio promediado puede estar
 * bien. Las dos son decisiones de la clínica; acá se ven juntas y se
 * aceptan en bloque las que estén bien.
 */
function TarifasYPrecios() {
  const toast = useToast();
  const [tarifas, setTarifas] = useState<TarifaQueNoCuadra[] | null>(null);
  const [precios, setPrecios] = useState<PrecioPorRevisar[] | null>(null);
  const [elegidasTarifa, setElegidasTarifa] = useState<Record<string, boolean>>({});
  const [elegidosPrecio, setElegidosPrecio] = useState<Record<string, boolean>>({});
  const [ocupado, setOcupado] = useState(false);

  const cargar = () => {
    migracionApi
      .tarifasQueNoCuadran()
      .then((r) => setTarifas(r.filas))
      .catch(() => setTarifas([]));
    migracionApi
      .preciosPorRevisar()
      .then((r) => setPrecios(r.servicios))
      .catch(() => setPrecios([]));
  };

  useEffect(cargar, []);

  const idsTarifa = Object.keys(elegidasTarifa).filter((k) => elegidasTarifa[k]);
  const idsPrecio = Object.keys(elegidosPrecio).filter((k) => elegidosPrecio[k]);

  const aceptarTarifas = async () => {
    setOcupado(true);
    try {
      const r = await migracionApi.aceptarTarifasSugeridas(idsTarifa);
      toast.exito(
        `Se corrigieron ${r.servicios} servicio(s) y ${r.productos} producto(s) con la tarifa que sugiere su CABYS.`
      );
      setElegidasTarifa({});
      cargar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const confirmarPrecios = async () => {
    setOcupado(true);
    try {
      const r = await migracionApi.confirmarPreciosRevisados(idsPrecio);
      toast.exito(
        `${r.confirmados} precio(s) quedaron confirmados. No se cambió ningún precio: solo se les quitó la marca de «por revisar».`
      );
      setElegidosPrecio({});
      cargar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="mt-4 space-y-4">
      <Card>
        <CardTitle>Tarifas que no cuadran con su CABYS</CardTitle>
        <CardDescription>
          El catálogo CABYS trae la tarifa de impuesto que corresponde a cada código. Un servicio
          con CABYS de tarifa reducida y 13 % cargado emite un comprobante que Hacienda puede
          rechazar, y el rechazo llega días después. <strong>Hay excepciones legítimas</strong>: si
          esta tarifa es la correcta, deje la fila como está.
        </CardDescription>
        {tarifas === null ? (
          <p className="mt-3 text-sm text-text-muted">Cargando…</p>
        ) : tarifas.length === 0 ? (
          <p className="mt-3 text-sm text-success">
            Todas las tarifas coinciden con la que sugiere su CABYS.
          </p>
        ) : (
          <>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-black/5 text-xs uppercase text-text-muted">
                    <th className="py-2"></th>
                    <th className="py-2">Qué es</th>
                    <th className="py-2">CABYS</th>
                    <th className="py-2">Tarifa cargada</th>
                    <th className="py-2">La que sugiere el CABYS</th>
                  </tr>
                </thead>
                <tbody>
                  {tarifas.map((t) => (
                    <tr key={t.id} className="border-b border-black/5">
                      <td className="py-2">
                        <input
                          type="checkbox"
                          checked={elegidasTarifa[t.id] ?? false}
                          onChange={(e) =>
                            setElegidasTarifa((m) => ({ ...m, [t.id]: e.target.checked }))
                          }
                        />
                      </td>
                      <td className="py-2">
                        <span className="font-medium">{t.nombre}</span>
                        <span className="block text-xs text-text-muted">
                          {t.clase === "servicio" ? "Servicio" : "Producto"}
                        </span>
                      </td>
                      <td className="py-2 font-mono text-xs">{t.codigoCabys}</td>
                      <td className="py-2">{t.tarifaCargada}</td>
                      <td className="py-2 font-semibold">{t.tarifaSugerida}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <Button disabled={ocupado || idsTarifa.length === 0} onClick={aceptarTarifas}>
                Aceptar la tarifa sugerida ({idsTarifa.length})
              </Button>
              <span className="text-xs text-text-muted">
                Cambia la tarifa de lo marcado por la del CABYS. No toca el precio.
              </span>
            </div>
          </>
        )}
      </Card>

      <Card>
        <CardTitle>Precios por revisar</CardTitle>
        <CardDescription>
          Estos precios salieron de dividir el acumulado del período importado entre las unidades
          vendidas: es un promedio y puede incluir descuentos. Confirmarlos{" "}
          <strong>no cambia ningún precio</strong>: solo dice que la clínica ya los miró.
        </CardDescription>
        {precios === null ? (
          <p className="mt-3 text-sm text-text-muted">Cargando…</p>
        ) : precios.length === 0 ? (
          <p className="mt-3 text-sm text-success">Ningún precio quedó marcado para revisar.</p>
        ) : (
          <>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead>
                  <tr className="border-b border-black/5 text-xs uppercase text-text-muted">
                    <th className="py-2"></th>
                    <th className="py-2">Servicio</th>
                    <th className="py-2 text-right">Precio importado</th>
                    <th className="py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {precios.map((s) => (
                    <tr key={s.id} className="border-b border-black/5">
                      <td className="py-2">
                        <input
                          type="checkbox"
                          checked={elegidosPrecio[s.id] ?? false}
                          onChange={(e) =>
                            setElegidosPrecio((m) => ({ ...m, [s.id]: e.target.checked }))
                          }
                        />
                      </td>
                      <td className="py-2">
                        <span className="font-medium">{s.nombre}</span>
                        <span className="block font-mono text-xs text-text-muted">{s.codigo}</span>
                      </td>
                      <td className="py-2 text-right">
                        {Number(s.precio).toLocaleString("es-CR", {
                          style: "currency",
                          currency: "CRC",
                          maximumFractionDigits: 2,
                        })}
                      </td>
                      <td className="py-2 text-right">
                        <Link
                          className="text-xs font-semibold text-primary hover:underline"
                          to="/inventario/servicios"
                        >
                          Corregirlo en el catálogo
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <Button disabled={ocupado || idsPrecio.length === 0} onClick={confirmarPrecios}>
                Confirmar los marcados ({idsPrecio.length})
              </Button>
              <span className="text-xs text-text-muted">
                También cierra su fila en «De la migración»: es el mismo hecho.
              </span>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
