import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, Card, CardDescription, CardTitle, Input, Modal, useToast } from "../ui";
import { CambiarDuenoModal } from "../paciente/CambiarDuenoModal";
import { AplicacionesPorAsignar } from "./AplicacionesPorAsignar";
import { EstudiosPorAsignar } from "./EstudiosPorAsignar";
import { ServiciosSinCabys } from "./ServiciosSinCabys";
import { duenoApi } from "../../lib/pacientesApi";
import { FilaPendiente, ResumenDeCola, migracionApi } from "../../lib/migracionApi";
// La MISMA normalizacion que usa el buscador de pantallas y la de la
// base (`inmutable_unaccent`): escribir otra seria la tercera copia.
import { normalizar } from "../../lib/comandos";

/**
 * Las colas que se resuelven ACÁ MISMO, y por eso no muestran «Marcar
 * como resuelto»: en ellas, marcar a mano sería dejar el problema y
 * perder la fila, que es exactamente lo que pasó el 3 de diciembre.
 */
const SE_RESUELVEN_EN_PANTALLA = [
  "paciente_sin_dueno",
  "aplicacion_por_asignar",
  // Desde el punto 9: el código CABYS se busca y se aplica acá mismo,
  // así que «Marcar como resuelto» sobra —y además mentiría: marcar no
  // clasifica nada.
  "servicio_sin_cabys",
];

// ---------------------------------------------------------------------
// LO QUE LA MIGRACIÓN NO PUDO RESOLVER — prompt 21 §8.
//
// Diez colas, una lista por cola. La pregunta de diseño era si mostrar
// las vacías, y la respuesta es que sí: «identificaciones por revisar:
// 0» es una respuesta útil, y esconderla obliga a recordar qué colas
// existían para saber si ya se revisaron todas.
//
// LAS COLAS NO SE ARREGLAN ACÁ, salvo dos. Ocho de las diez llevan a la
// pantalla donde el dato se corrige de verdad —la ficha del cliente, el
// catálogo de servicios— y acá solo se marcan como resueltas. Las otras
// dos —«pacientes por asignar dueño» y «vacunas y desparasitaciones por
// asignar»— sí se resuelven acá: el dato que falta es exactamente el que
// la cola conoce, y mandar a otra pantalla para elegir de una lista de
// candidatos que esa pantalla no tiene sería peor.
//
// ---------------------------------------------------------------------
// LO QUE CAMBIÓ EL 4 DE DICIEMBRE (secciones 5 y 6 del prompt)
// ---------------------------------------------------------------------
//
// Acá había un buscador que asignaba la mascota CON UN SOLO CLIC en un
// resultado. Sin confirmación, sin registro de quién lo hizo y sin
// forma de revertirlo. En Medicavet esta cola tiene 964 filas: un error
// de dedo mandaba la mascota a otro cliente para siempre.
//
// Ahora usa el MISMO modal que la ficha del paciente —buscador
// precargado con el nombre del expediente y confirmación con los datos
// del cliente— y las filas resueltas en los últimos siete días muestran
// «Deshacer».
//
// Y POR ESO ESTA COLA PIDE TAMBIÉN LAS RESUELTAS: una fila resuelta
// ayer con «Deshacer» es trabajo que todavía se puede corregir, y
// esconderla sería esconder justo lo que hay que poder revisar.
//
// ---------------------------------------------------------------------
// Y LO QUE CAMBIÓ CON LAS SECCIONES 1 A 4 (4 de diciembre)
// ---------------------------------------------------------------------
//
//   · «Vacunas y desparasitaciones por asignar» ya no es una lista de
//     JSON: tiene su propia pantalla, `AplicacionesPorAsignar`, donde se
//     asigna cada aplicación a una mascota del cliente. Son DOS colas
//     las que se resuelven acá, no una.
//   · «Ya está resuelto» —que se lee como un estado y hacía desaparecer
//     la fila sin arreglar nada— pasa a «Marcar como resuelto», pregunta
//     «¿ya lo corrigió en la ficha?» y guarda el motivo.
//   · TODAS las colas piden también las resueltas, no solo la del dueño.
//     Con un botón que marca a mano hace falta poder ver qué se marcó, y
//     quién: un registro que no se puede leer no es un registro.
//   · NINGÚN JSON. Los candidatos vienen en palabras desde el backend,
//     con el nombre resuelto contra la ficha.
// ---------------------------------------------------------------------

export function ColasDeMigracion() {
  const [colas, setColas] = useState<ResumenDeCola[] | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);

  const recargar = () => {
    migracionApi
      .colas()
      .then((r) => setColas(r.colas))
      .catch(() => setColas([]));
  };

  useEffect(recargar, []);

  if (colas === null) return <p className="text-sm text-text-muted">Cargando…</p>;

  const total = colas.reduce((a, c) => a + c.pendientes, 0);
  const huboMigracion = colas.some((c) => c.pendientes + c.resueltos > 0);

  if (!huboMigracion) {
    return (
      <Card>
        <CardTitle>Esta clínica no tiene datos importados</CardTitle>
        <CardDescription>
          Las colas de esta pestaña las llena la migración desde otro sistema. Si la clínica
          cargó todo a mano, no hay nada que revisar acá.
        </CardDescription>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <Card>
        <CardTitle>
          {total === 0
            ? "No queda nada pendiente de la migración"
            : `${total} cosa(s) por revisar de la migración`}
        </CardTitle>
        <CardDescription>
          Nada se descartó al importar. Lo que el guion no pudo resolver con certeza se cargó
          igual y quedó acá: descartar en silencio es perder al cliente.
        </CardDescription>
      </Card>

      {colas.map((c) => (
        <div key={c.clave} className="rounded-xl border border-black/5 bg-surface">
          <button
            type="button"
            onClick={() => setAbierta(abierta === c.clave ? null : c.clave)}
            className="flex w-full items-center justify-between gap-3 p-4 text-left"
          >
            <div>
              <p className="text-sm font-semibold text-text-primary">{c.etiqueta}</p>
              <p className="mt-1 text-xs text-text-muted">{c.explicacion}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {/* EL CONTADOR NO PUEDE PROMETER MÁS QUE LA LISTA — D-023.
                  Decía 2 456 y la lista mostraba 0, y desde la pantalla
                  no había forma de saber por qué: el número mandaba a
                  buscar un problema de la lista cuando el problema eran
                  los datos. Ahora el que no se puede abrir va al lado,
                  con su motivo en el título. */}
              {c.sinResolver > 0 && (
                <span
                  className="rounded-full bg-error/15 px-3 py-1 text-sm font-semibold text-error"
                  title={
                    `${c.sinResolver} de estas filas no se pueden abrir desde la lista: ` +
                    (c.ambiguos > 0
                      ? `${c.ambiguos} tienen un número de documento que existe en más de una ` +
                        `venta (distinto tipo o año) y emparejarlas a la fuerza las pondría en la ` +
                        `venta equivocada. `
                      : "") +
                    (c.sinDocumento > 0
                      ? `${c.sinDocumento} no cruzan con ninguna venta de la clínica. `
                      : "") +
                    (c.sinCliente > 0
                      ? `${c.sinCliente} salen de una venta importada que no tiene cliente, y la ` +
                        `pregunta de esta cola es de cuál mascota DEL CLIENTE es. Hoy no hay ` +
                        `pantalla para enlazarle el cliente a una venta ya cobrada: está ` +
                        `anotado en el BACKLOG.`
                      : "")
                  }
                >
                  {c.sinResolver} sin resolver
                </span>
              )}
              <span
                className={`rounded-full px-3 py-1 text-sm font-semibold ${
                  c.pendientes > 0
                    ? "bg-warning/15 text-warning"
                    : "bg-success/15 text-success"
                }`}
              >
                {c.pendientes}
              </span>
            </div>
          </button>
          {abierta === c.clave && (
            <div className="border-t border-black/5 p-4">
              {/* LA COLA DE LAS APLICACIONES TIENE SU PROPIA PANTALLA.
                  No es una lista de pendientes con un botón: es elegir
                  entre las mascotas del cliente, y eso no cabe en una
                  fila genérica. */}
              {c.clave === "aplicacion_por_asignar" ? (
                <AplicacionesPorAsignar alCambiar={recargar} />
              ) : c.clave === "estudio_por_asignar" ? (
                /* LA DE LOS ESTUDIOS, IGUAL (punto 16): la pregunta es la
                   misma —de cuál mascota del cliente es la muestra— y se
                   contesta con los mismos botones. */
                <EstudiosPorAsignar alCambiar={recargar} />
              ) : c.clave === "servicio_sin_cabys" ? (
                /* LA DE CABYS TAMBIÉN TIENE LA SUYA: lo que falta es un
                   código de un catálogo de 20 506 filas, y eso es un
                   buscador, no una fila con un botón. */
                <ServiciosSinCabys alCambiar={recargar} />
              ) : (
                <ListaDeCola clave={c.clave} alCambiar={recargar} />
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function ListaDeCola({ clave, alCambiar }: { clave: string; alCambiar: () => void }) {
  const navegar = useNavigate();
  const [filas, setFilas] = useState<FilaPendiente[] | null>(null);
  // La fila que se está asignando. El modal es el MISMO de la ficha del
  // paciente, y recibe el `pendienteId` para que la asignación pase por
  // el endpoint de la cola: así la fila queda resuelta y el «Deshacer»
  // puede devolverla a pendiente.
  const [asignando, setAsignando] = useState<FilaPendiente | null>(null);
  const [marcando, setMarcando] = useState<{ fila: FilaPendiente; estado: Marca } | null>(null);
  /**
   * EL FILTRO POR NOMBRE.
   *
   * Pedido de Medicavet: «en la lista de pacientes sin dueño, que se
   * pueda filtrar por nombre del paciente; hoy hay que recorrerla
   * entera». En Medicavet esa cola tiene 964 filas.
   *
   * Filtra EN EL CLIENTE a proposito: la lista ya viene entera del
   * backend --la necesita entera para contar pendientes y resueltos-- y
   * pedirla otra vez por cada letra seria tres viajes por palabra sin
   * ganar nada.
   */
  const [filtro, setFiltro] = useState("");
  const toast = useToast();

  const recargar = () => {
    migracionApi
      // CON LAS RESUELTAS, EN TODAS LAS COLAS. Antes solo la del dueño
      // las pedía. Desde que «Marcar como resuelto» guarda quién y por
      // qué, esconder las resueltas sería escribir un registro que nadie
      // puede leer.
      .cola(clave, true)
      .then((r) => setFilas(r.filas))
      .catch(() => setFilas([]));
  };

  useEffect(recargar, [clave]);

  if (filas === null) return <p className="text-sm text-text-muted">Cargando…</p>;
  if (filas.length === 0) {
    return <p className="text-sm text-text-muted">Nada pendiente en esta cola.</p>;
  }

  const deshacer = async (cambioId: string) => {
    try {
      const r = await duenoApi.deshacer(cambioId);
      toast.info(`${r.pacienteNombre} volvió a ${r.volvioA}.`);
      recargar();
      alCambiar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo deshacer el cambio.");
    }
  };

  const pendientes = filas.filter((f) => f.estado === "pendiente").length;

  // MIRA EL NOMBRE, EL DETALLE Y EL ID DE ORIGEN. El detalle es donde
  // viene el nombre del dueño que escribio Digital Vet, y el id de
  // origen es con lo que Fiorela cruza contra el sistema viejo: buscar
  // solo por el nombre del paciente dejaria afuera las dos cosas por las
  // que de verdad se busca.
  const q = normalizar(filtro);
  const visibles =
    q === ""
      ? filas
      : filas.filter((f) =>
          normalizar(
            [f.destinoNombre ?? "", f.detalle ?? "", f.origenId ?? ""].join(" ")
          ).includes(q)
        );

  return (
    <>
    {asignando?.destinoId && (
      <CambiarDuenoModal
        abierto
        pacienteId={asignando.destinoId}
        pacienteNombre={asignando.destinoNombre ?? "esta mascota"}
        pendienteId={asignando.id}
        onCerrar={() => setAsignando(null)}
        onCambiado={({ cambioId, nuevoNombre, aplicacionesPorAsignarDelCliente }) => {
          const nombre = asignando.destinoNombre ?? "La mascota";
          recargar();
          alCambiar();
          toast.exito(`${nombre} ahora es de ${nuevoNombre}.`, {
            etiqueta: "Deshacer",
            alUsar: () => void deshacer(cambioId),
          });
          // SECCIÓN 4: las vacunas de ese cliente que siguen esperando
          // mascota. Se avisa en vez de asignarlas solas, porque a cuál
          // de sus mascotas va cada una no lo sabe el sistema.
          if (aplicacionesPorAsignarDelCliente > 0) {
            toast.info(
              `${nuevoNombre} tiene ${aplicacionesPorAsignarDelCliente} ` +
                `${aplicacionesPorAsignarDelCliente === 1 ? "vacuna" : "vacunas"} sin asignar. ` +
                "Están en la cola «Vacunas y desparasitaciones por asignar», acá abajo."
            );
          }
        }}
      />
    )}
    <MarcarModal
      pedido={marcando}
      onCerrar={() => setMarcando(null)}
      onMarcado={() => {
        recargar();
        alCambiar();
      }}
    />
    <p className="mb-2 text-xs text-text-muted">
      {pendientes === 0
        ? "No queda nada pendiente en esta cola. Abajo está lo que ya se resolvió."
        : `${pendientes} pendiente(s). Abajo de ellos, lo que ya se resolvió.`}
    </p>
    {/* El buscador aparece cuando la lista es lo bastante larga como
        para que recorrerla a ojo sea el problema. Con ocho filas, un
        campo de busqueda es ruido. */}
    {filas.length > 8 && (
      <div className="mb-2">
        <Input
          placeholder="Buscar por nombre, dueño o id de Digital Vet…"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
        />
        {q !== "" && (
          <p className="mt-1 text-xs text-text-muted">
            {visibles.length} de {filas.length} fila(s){" "}
            <button
              type="button"
              className="font-semibold text-primary-texto underline"
              onClick={() => setFiltro("")}
            >
              Quitar el filtro
            </button>
          </p>
        )}
      </div>
    )}
    {visibles.length === 0 && (
      <p className="text-sm text-text-muted">
        Ninguna fila de esta cola dice «{filtro}».
      </p>
    )}
    <ul className="space-y-2">
      {visibles.map((f) => (
        <li key={f.id} className="rounded-lg border border-black/5 bg-background p-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-text-primary">
                {f.destinoNombre ?? `(sin ficha) id de origen ${f.origenId ?? "?"}`}
                {f.destinoNombre && f.origenId && (
                  <span className="ml-2 text-xs font-normal text-text-muted">
                    Digital Vet {f.origenId}
                  </span>
                )}
              </p>
              <p className="mt-1 text-sm text-text-secondary">{f.detalle}</p>
              {/* EL MOTIVO DE LA RESOLUCIÓN, DEBAJO DEL DETALLE Y NO EN
                  SU LUGAR. El detalle dice por qué estaba pendiente; el
                  motivo, por qué ya no lo está. Pisar uno con el otro
                  dejaría la fila sin explicación de la mitad. */}
              {f.motivoResolucion && (
                <p className="mt-1 text-sm text-success">{f.motivoResolucion}</p>
              )}
              {/* LAS ÚLTIMAS CONSULTAS — SECCIÓN 4. Es lo que permite
                  reconocer la mascota cuando el nombre del dueño no vino
                  en el expediente. */}
              {f.ultimasConsultas.length > 0 && (
                <p className="mt-1 text-xs text-text-muted">
                  Últimas consultas: {f.ultimasConsultas.join(" · ")}
                </p>
              )}
              {/* LOS CANDIDATOS EN PALABRAS. Acá había un `<pre>` con el
                  jsonb crudo. */}
              {f.candidatosLegibles.length > 0 && (
                <div className="mt-2">
                  <p className="text-xs font-semibold text-text-muted">
                    {f.cola === "posible_duplicado"
                      ? "La ficha que ya tenía ese dato:"
                      : "Lo que la migración encontró parecido:"}
                  </p>
                  <ul className="mt-1 space-y-1">
                    {f.candidatosLegibles.map((c, i) => (
                      <li key={`${c.id ?? "x"}-${i}`} className="text-sm text-text-secondary">
                        {c.id ? (
                          <Link
                            to={f.entidad === "cliente" ? `/propietarios/${c.id}` : `/pacientes/${c.id}`}
                            className="font-semibold text-accent hover:underline"
                          >
                            {c.texto}
                          </Link>
                        ) : (
                          c.texto
                        )}
                        {c.origen && (
                          <span className="ml-2 text-xs text-text-muted">
                            Digital Vet {c.origen}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {f.destinoId && <EnlaceAlDato entidad={f.entidad} id={f.destinoId} />}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-2">
              {/* EL «DESHACER» DE 7 DÍAS. Va primero porque es lo único
                  con fecha de vencimiento de una fila ya resuelta. */}
              {f.cambioDeshacibleId && (
                <Button
                  variant="secondary"
                  onClick={() => void deshacer(f.cambioDeshacibleId as string)}
                >
                  Deshacer la asignación
                </Button>
              )}
              {/* «UNIR FICHAS» — Miguel, 17/12 04:0x.
                  Desde este aviso no había forma de unir: estaban
                  «Marcar como resuelto», «No aplica» y «Abrir la ficha»,
                  y ninguno junta las dos fichas. Marcar como resuelto una
                  fila de duplicado sin unir nada es justo lo que el
                  nombre no dice.

                  NO UNE DESDE ACÁ: lleva a la vista previa de siempre,
                  con las dos fichas cargadas. Unir mueve historia clínica
                  de una persona a otra y se decide viendo los dos lados,
                  no apretando un botón en una lista. */}
              {f.cola === "posible_duplicado" &&
                f.estado === "pendiente" &&
                f.destinoId &&
                f.candidatosLegibles.some((c) => c.id) && (
                  <Button
                    onClick={() => {
                      const otra = f.candidatosLegibles.find((c) => c.id)?.id;
                      navegar(
                        `/admin/calidad-datos?tab=duplicados&unir=${f.destinoId},${otra}`
                      );
                    }}
                  >
                    Unir fichas…
                  </Button>
                )}
              {f.estado === "pendiente" && !SE_RESUELVEN_EN_PANTALLA.includes(clave) && (
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => setMarcando({ fila: f, estado: "resuelto" })}
                  >
                    Marcar como resuelto
                  </Button>
                  <Button variant="ghost" onClick={() => setMarcando({ fila: f, estado: "descartado" })}>
                    No aplica
                  </Button>
                </div>
              )}
              <EstadoDeLaFila fila={f} />
            </div>
          </div>
          {clave === "paciente_sin_dueno" && f.estado === "pendiente" && f.destinoId && (
            <div className="mt-3 border-t border-black/5 pt-3">
              <Button variant="secondary" onClick={() => setAsignando(f)}>
                Asignar dueño…
              </Button>
            </div>
          )}
        </li>
      ))}
    </ul>
    </>
  );
}

/**
 * El estado de la fila, siempre visible — sección 3.
 *
 * TAMBIÉN CUANDO ESTÁ PENDIENTE, que es el cambio de fondo. Antes, una
 * fila sin insignia podía ser «pendiente» o «resuelta con Deshacer», y
 * había que deducirlo de qué botones tenía. Deducir un estado a partir
 * de los botones es exactamente cómo Miguel entendió que las vacunas
 * estaban resueltas.
 */
function EstadoDeLaFila({ fila }: { fila: FilaPendiente }) {
  if (fila.estado === "pendiente") {
    return (
      <span className="rounded-full bg-warning/15 px-3 py-1 text-xs font-semibold text-warning">
        Pendiente
      </span>
    );
  }
  return (
    <span className="rounded-full bg-success/15 px-3 py-1 text-xs font-semibold text-success">
      {fila.estado === "descartado" ? "No aplica" : "Resuelto"}
      {/* QUIÉN, O QUE FUE EL SISTEMA. «Resuelto por Ana» y «resuelto
          automáticamente» no son lo mismo, y la diferencia es justo la
          que alguien va a querer saber de las 691 filas que se cerraron
          solas. */}
      {fila.resueltoPor ? ` · ${fila.resueltoPor}` : " · automático"}
      {fila.resueltoEn ? ` · ${fila.resueltoEn.slice(0, 10)}` : ""}
    </span>
  );
}

type Marca = "resuelto" | "descartado";

/**
 * La confirmación de «Marcar como resuelto» — sección 3.
 *
 * LA PREGUNTA ES LA DEL PROMPT, palabra por palabra: «¿Ya lo corrigió en
 * la ficha?». No es una formalidad: marcar sin haber corregido deja el
 * dato malo y borra el único recordatorio de que estaba malo. Por eso la
 * pantalla ofrece primero abrir la ficha.
 */
function MarcarModal({
  pedido,
  onCerrar,
  onMarcado,
}: {
  pedido: { fila: FilaPendiente; estado: Marca } | null;
  onCerrar: () => void;
  onMarcado: () => void;
}) {
  const toast = useToast();
  const [nota, setNota] = useState("");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => setNota(""), [pedido]);

  if (!pedido) return null;
  const esDescarte = pedido.estado === "descartado";

  const marcar = async () => {
    setGuardando(true);
    try {
      await migracionApi.marcar(pedido.fila.id, pedido.estado, nota.trim() || null);
      toast.exito(
        esDescarte ? "Queda registrada como «no aplica»." : "Queda marcada como resuelta."
      );
      onMarcado();
      onCerrar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo marcar la fila.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal
      open
      onClose={onCerrar}
      title={esDescarte ? "¿Esta fila no aplica?" : "¿Ya lo corrigió en la ficha?"}
    >
      <p className="text-sm text-text-secondary">{pedido.fila.detalle}</p>
      <p className="mt-3 text-sm text-text-primary">
        {esDescarte
          ? "La fila queda en «no aplica» con su motivo. No se borra nada: el dato importado sigue donde está."
          : "Marcarla no corrige el dato: solo dice que usted ya lo corrigió. Si todavía no lo hizo, " +
            "abra la ficha primero — la fila va a seguir acá esperándolo."}
      </p>
      {pedido.fila.destinoId && (
        <div className="mt-2">
          <EnlaceAlDato entidad={pedido.fila.entidad} id={pedido.fila.destinoId} />
        </div>
      )}
      <div className="mt-4 space-y-3">
        <Input
          name="nota-marca"
          label={esDescarte ? "¿Por qué no aplica?" : "¿Qué corrigió? (opcional)"}
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          placeholder="En una frase"
        />
        <div className="flex gap-2">
          <Button
            variant="secondary"
            onClick={() => void marcar()}
            disabled={guardando || (esDescarte && !nota.trim())}
          >
            {guardando ? "Guardando…" : esDescarte ? "No aplica" : "Sí, ya lo corregí"}
          </Button>
          <Button variant="ghost" onClick={onCerrar} disabled={guardando}>
            Cancelar
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function EnlaceAlDato({ entidad, id }: { entidad: string; id: string }) {
  // LA RUTA DEL CLIENTE ES `/admin/propietarios?id=`, no
  // `/propietarios/:id`.
  //
  // Esa ruta NO EXISTE —el fichero de clientes vive bajo `/admin`— así
  // que React Router caía en el comodín y mandaba al Inicio. Es lo que
  // Miguel vio el 10 de diciembre: «Abrir la ficha» llevaba al Inicio.
  // Y no fallaba a la vista: un enlace a una ruta inexistente no tira
  // ningún error, solo navega a otra parte.
  const destino =
    entidad === "cliente"
      ? `/admin/propietarios?id=${id}`
      : entidad === "paciente"
        ? `/pacientes/${id}`
        : entidad === "servicio"
          ? "/inventario?tab=servicios"
          : null;
  if (!destino) return null;
  return (
    <Link to={destino} className="mt-2 inline-block text-sm font-semibold text-accent hover:underline">
      Abrir la ficha →
    </Link>
  );
}
