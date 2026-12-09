import { useBuscarClientes } from "../../hooks/useBuscarClientes";
import { useEffect, useState } from "react";
import { Button, Input, Modal, Select, useToast } from "../ui";
import { ModalNuevoPropietario } from "../propietario/ModalNuevoPropietario";
import {
  ClienteParaConfirmar,
  OpcionesDeDueno,
  duenoApi,
} from "../../lib/pacientesApi";
import { workspaceApi } from "../../lib/workspaceApi";
import { migracionApi } from "../../lib/migracionApi";

// ---------------------------------------------------------------------
// CAMBIAR DE DUEÑO — secciones 5 y 6 del prompt de las colas
//
// ---------------------------------------------------------------------
// EL DEFECTO QUE ESTO CIERRA
// ---------------------------------------------------------------------
//
// En la cola «Pacientes por asignar dueño» —964 filas en Medicavet—
// bastaba UN CLIC en un resultado del buscador para que la mascota
// quedara asignada. Sin confirmación, sin registro y sin forma de
// revertirlo. Y para corregir un dueño mal puesto no había ninguna
// pantalla.
//
// ---------------------------------------------------------------------
// ES UN SOLO COMPONENTE PARA LOS DOS LUGARES
// ---------------------------------------------------------------------
//
// Lo usan la ficha del paciente y la cola de la migración. Si fueran dos
// —uno «asignar» y otro «cambiar»— la confirmación existiría en uno y no
// en el otro, que es exactamente la situación de la que venimos.
//
// ---------------------------------------------------------------------
// LOS TRES PASOS, Y POR QUÉ SON TRES
// ---------------------------------------------------------------------
//
//   1. BUSCAR, con el buscador precargado con el nombre que traía el
//      expediente. Hacer que la recepción vuelva a tipear «juan jose
//      mendez campos» es pedirle que adivine un dato que el sistema
//      tiene escrito.
//   2. CONFIRMAR, con los datos para reconocer a la persona: nombre,
//      identificación, teléfono, sus mascotas y su última visita. El
//      nombre solo no alcanza —hay tres Juan Méndez— y el id no le dice
//      nada a nadie.
//   3. EL MOTIVO, obligatorio. No es burocracia: la diferencia entre
//      «se había asignado mal» y «la mascota cambió de dueño» decide si
//      lo pendiente se mueve o no.
// ---------------------------------------------------------------------

export function CambiarDuenoModal({
  abierto,
  pacienteId,
  pacienteNombre,
  pendienteId,
  onCerrar,
  onCambiado,
}: {
  abierto: boolean;
  pacienteId: string;
  pacienteNombre: string;
  /**
   * La fila de la cola «Pacientes por asignar dueño», cuando se abre
   * desde ahí.
   *
   * CAMBIA DOS COSAS, y las dos a propósito:
   *
   *   · la asignación va por el endpoint de la cola, que resuelve la
   *     fila y guarda el vínculo para que «Deshacer» la devuelva a
   *     pendiente. Llamar al endpoint del paciente dejaría la fila
   *     marcada como pendiente para siempre;
   *   · NO SE PIDE MOTIVO. Acá el motivo es el que la cola ya dice: no
   *     se sabía quién era el dueño. Preguntarlo sería hacer que alguien
   *     conteste 964 veces lo mismo.
   */
  pendienteId?: string;
  onCerrar: () => void;
  /**
   * Avisa que el cambio se hizo. Recibe el id del cambio para que quien
   * llama pueda ofrecer «Deshacer» en el aviso.
   */
  onCambiado: (datos: {
    cambioId: string;
    nuevoNombre: string;
    /**
     * Cuántas vacunas de ese cliente siguen esperando mascota —sección 4
     * del prompt de las colas—. Quien abre el modal decide qué ofrecer:
     * la cola manda a resolverlas ahí mismo y la ficha del paciente
     * manda a la cola.
     */
    aplicacionesPorAsignarDelCliente: number;
  }) => void;
}) {
  const [opciones, setOpciones] = useState<OpcionesDeDueno | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [elegido, setElegido] = useState<ClienteParaConfirmar | null>(null);
  const [motivo, setMotivo] = useState("");
  const [nota, setNota] = useState("");
  const [moverPendientes, setMoverPendientes] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creandoCliente, setCreandoCliente] = useState(false);

  // AL ABRIR SE LEEN LAS OPCIONES, y de ahí sale el nombre con el que se
  // precarga el buscador.
  useEffect(() => {
    if (!abierto) return;
    setElegido(null);
    setMotivo("");
    setNota("");
    setMoverPendientes(false);
    setError(null);
    duenoApi
      .opciones(pacienteId)
      .then((r) => {
        setOpciones(r);
        setBusqueda(r.nombreDelExpediente ?? "");
      })
      .catch((e) => setError(e instanceof Error ? e.message : "No se pudieron leer las opciones."));
  }, [abierto, pacienteId]);

  // EL MISMO BUSCADOR TOLERANTE que usan el wizard de nuevo caso y el
  // modal de cita: aguanta tildes, apellidos invertidos y errores de
  // tipeo, que es justo lo que hace falta con un nombre importado.
  // EL BUSCADOR UNICO DEL SISTEMA (`useBuscarClientes`): aguanta tildes,
  // apellidos invertidos y errores de tipeo, que es justo lo que hace
  // falta con un nombre importado, y AVISA cuando la busqueda falla en
  // vez de mostrar la lista vacia, que es como se escondio el defecto
  // del buscador de los encargos.
  const {
    clientes: resultados,
    error: errorBusqueda,
    limpiar: limpiarResultados,
  } = useBuscarClientes(abierto && !elegido ? busqueda : "");

  const elegir = async (propietarioId: string) => {
    setError(null);
    try {
      const r = await duenoApi.confirmacion(pacienteId, propietarioId);
      setElegido(r.cliente);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron leer los datos del cliente.");
    }
  };

  const confirmar = async () => {
    if (!elegido) return;
    setGuardando(true);
    setError(null);
    try {
      const r = pendienteId
        ? await migracionApi.asignarDueno(pendienteId, elegido.id)
        : await duenoApi.cambiar(pacienteId, {
            propietarioId: elegido.id,
            motivo,
            nota: nota.trim() || null,
            moverPendientes,
          });
      onCambiado({
        cambioId: r.cambioId,
        nuevoNombre: elegido.nombre,
        aplicacionesPorAsignarDelCliente: r.aplicacionesPorAsignarDelCliente,
      });
      onCerrar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cambiar el dueño.");
    } finally {
      setGuardando(false);
    }
  };

  const pendientes = opciones?.pendientes ?? [];

  return (
    <>
      <Modal
        open={abierto && !creandoCliente}
        onClose={onCerrar}
        title={`¿De quién es ${pacienteNombre}?`}
      >
        {opciones?.actual && (
          <p className="text-sm text-text-muted">
            Hoy está en la ficha de{" "}
            <strong className="text-text-primary">{opciones.actual.nombre}</strong>
            {opciones.actual.esFichaDePaso
              ? ", que es la ficha de paso de la importación: todavía no tiene un dueño real."
              : "."}
          </p>
        )}

        {!elegido ? (
          <div className="mt-4 space-y-3">
            <Input
              name="buscar-dueno"
              label="Buscar al cliente"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Nombre, teléfono o identificación"
            />
            {opciones?.nombreDelExpediente && (
              <p className="text-xs text-text-muted">
                El expediente del sistema anterior decía «{opciones.nombreDelExpediente}». Está
                precargado; si no es, cámbielo.
              </p>
            )}
            {errorBusqueda && <p className="text-xs text-error">{errorBusqueda}</p>}
            {resultados.length > 0 ? (
              <ul className="space-y-1">
                {resultados.slice(0, 8).map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => void elegir(p.id)}
                      className="w-full rounded-lg border border-black/5 px-3 py-2 text-left text-sm hover:bg-background"
                    >
                      {p.nombre}
                    </button>
                  </li>
                ))}
              </ul>
            ) : busqueda.trim().length >= 2 ? (
              <p className="text-sm text-text-muted">
                Ningún cliente coincide con «{busqueda.trim()}».
              </p>
            ) : null}
            <Button variant="secondary" onClick={() => setCreandoCliente(true)}>
              Crear cliente nuevo
            </Button>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {/* LA CONFIRMACIÓN. Es el paso que no existía. */}
            <div className="rounded-xl border border-info/30 bg-info/5 p-3">
              <p className="text-sm text-text-primary">
                ¿Asignar <strong>{pacienteNombre}</strong> a{" "}
                <strong>{elegido.nombre}</strong>?
              </p>
              <ul className="mt-2 space-y-1 text-sm text-text-secondary">
                <li>Identificación: {elegido.identificacion ?? "sin cargar"}</li>
                <li>Teléfono: {elegido.telefono ?? "sin cargar"}</li>
                <li>
                  Mascotas:{" "}
                  {elegido.mascotas.length === 0
                    ? "ninguna cargada"
                    : `${elegido.mascotas.length} (${elegido.mascotas.join(", ")})`}
                </li>
                <li>Última visita: {elegido.ultimaVisita ?? "sin registro"}</li>
              </ul>
              <button
                type="button"
                onClick={() => setElegido(null)}
                className="mt-2 text-sm font-semibold text-accent hover:underline"
              >
                No es este: buscar otro
              </button>
            </div>

            {!pendienteId && (
              <>
                <Select
                  name="motivo-cambio-dueno"
                  label="Motivo"
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  options={[
                    { value: "", label: "Elija el motivo" },
                    ...(opciones?.motivos ?? []).map((m) => ({
                      value: m.clave,
                      label: m.etiqueta,
                    })),
                  ]}
                />
                {motivo === "otro" && (
                  <Input
                    name="nota-cambio-dueno"
                    label="¿Por qué?"
                    value={nota}
                    onChange={(e) => setNota(e.target.value)}
                    placeholder="En una frase"
                  />
                )}
              </>
            )}

            {/* LO QUE NO SE MUEVE, DICHO ANTES DE CONFIRMAR. Es la
                pregunta que la recepción va a hacer después. */}
            <p className="text-xs text-text-muted">
              Toda la historia clínica de {pacienteNombre} se queda con ella. Las ventas, las
              facturas y los paquetes ya consumidos <strong>no</strong> cambian de cliente: son de
              quien pagó.
            </p>

            {!pendienteId && pendientes.length > 0 && (
              <label className="flex items-start gap-2 text-sm text-text-primary">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={moverPendientes}
                  onChange={(e) => setMoverPendientes(e.target.checked)}
                />
                <span>
                  Mover lo pendiente al dueño nuevo:{" "}
                  {pendientes.map((x) => x.detalle).join("; ")}.
                  <span className="block text-xs text-text-muted">
                    Marque esto si la mascota pasó de verdad a otro dueño. Si está corrigiendo un
                    error de asignación, déjelo sin marcar: nunca fue del otro cliente.
                  </span>
                </span>
              </label>
            )}

            {error && <p className="text-sm text-error">{error}</p>}

            <div className="flex gap-2">
              <Button
                onClick={() => void confirmar()}
                disabled={guardando || (!pendienteId && !motivo)}
              >
                {guardando ? "Guardando…" : "Asignar"}
              </Button>
              <Button variant="ghost" onClick={onCerrar} disabled={guardando}>
                Cancelar
              </Button>
            </div>
          </div>
        )}

        {!elegido && error && <p className="mt-3 text-sm text-error">{error}</p>}
      </Modal>

      <ModalNuevoPropietario
        abierto={creandoCliente}
        onCerrar={() => setCreandoCliente(false)}
        onCreado={(propietarioId) => {
          setCreandoCliente(false);
          void elegir(propietarioId);
        }}
      />
    </>
  );
}

/**
 * «Dejar sin dueño»: la mascota vuelve a la ficha de paso y a la cola.
 *
 * ES UN MODAL APARTE Y NO UNA OPCIÓN DEL DE ARRIBA porque no hay a quién
 * buscar ni a quién confirmar: lo único que hace falta es el motivo y
 * entender qué va a pasar. Meterlo adentro habría obligado a que el
 * buscador supiera que a veces no se busca nada.
 */
export function DejarSinDuenoModal({
  abierto,
  pacienteId,
  pacienteNombre,
  onCerrar,
  onCambiado,
}: {
  abierto: boolean;
  pacienteId: string;
  pacienteNombre: string;
  onCerrar: () => void;
  onCambiado: (datos: { cambioId: string }) => void;
}) {
  const [motivo, setMotivo] = useState("sin_identificar");
  const [nota, setNota] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirmar = async () => {
    setGuardando(true);
    setError(null);
    try {
      const r = await duenoApi.cambiar(pacienteId, {
        dejarSinDueno: true,
        motivo,
        nota: nota.trim() || null,
      });
      onCambiado({ cambioId: r.cambioId });
      onCerrar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo dejar sin dueño.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal
      open={abierto}
      onClose={onCerrar}
      title={`¿Dejar a ${pacienteNombre} sin dueño?`}
    >
      <p className="text-sm text-text-primary">
        {pacienteNombre} vuelve a la ficha de paso «Dueño por identificar (importado)» y aparece
        otra vez en <strong>Administración › Calidad de datos › De la migración</strong>, en la cola
        «Pacientes por asignar dueño», para asignarle su dueño real después.
      </p>
      <p className="mt-2 text-sm text-text-muted">
        No se borra nada: conserva su número de expediente y toda su historia clínica.
      </p>

      <div className="mt-4 space-y-3">
        <Select
          name="motivo-sin-dueno"
          label="Motivo"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          options={[
            { value: "sin_identificar", label: "No se sabe quién es el dueño" },
            { value: "error_asignacion", label: "Se había asignado mal" },
            { value: "otro", label: "Otro (explicar)" },
          ]}
        />
        {motivo === "otro" && (
          <Input
            name="nota-sin-dueno"
            label="¿Por qué?"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="En una frase"
          />
        )}
        {error && <p className="text-sm text-error">{error}</p>}
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => void confirmar()} disabled={guardando}>
            {guardando ? "Guardando…" : "Dejar sin dueño"}
          </Button>
          <Button variant="ghost" onClick={onCerrar} disabled={guardando}>
            Cancelar
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * El aviso con «Deshacer» inmediato, para los dos lugares.
 *
 * Vive acá y no en cada pantalla por lo de siempre: con dos copias, una
 * se queda sin el «Deshacer» el día que alguien la toque.
 */
export function useAvisoDeCambioDeDueno(alDeshacer: () => void) {
  const toast = useToast();
  return (cambioId: string, mensaje: string) => {
    toast.exito(mensaje, {
      etiqueta: "Deshacer",
      alUsar: () => {
        duenoApi
          .deshacer(cambioId)
          .then((r) => {
            toast.info(`${r.pacienteNombre} volvió a ${r.volvioA}.`);
            alDeshacer();
          })
          .catch((e) =>
            toast.error(e instanceof Error ? e.message : "No se pudo deshacer el cambio.")
          );
      },
    });
  };
}
