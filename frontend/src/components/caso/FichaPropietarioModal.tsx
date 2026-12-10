import { useEffect, useState } from "react";
import { CapaModal } from "../ui/CapaModal";
import { LineaDeTiempoCliente } from "../crm/LineaDeTiempoCliente";
import { PanelConsentimientos } from "../crm/PanelConsentimientos";
import { Link } from "react-router-dom";
import { ModalNuevoPaciente } from "../paciente/ModalNuevoPaciente";
import { PanelPaquetesYReferidos } from "../fidelizacion/PanelPaquetesYReferidos";
import { Ficha360 } from "../crm/Ficha360";
import { ResumenDeCliente } from "../metricas/ResumenDeCliente";
import { Button } from "../ui/Button";
import {
  FormularioPropietario,
  useFormularioPropietario,
} from "../propietario/FormularioPropietario";
import { MarcaDeOrigen } from "../migracion/MarcaDeOrigen";
import { useAuth } from "../../hooks/useAuth";
import { useRecientes } from "../../hooks/useRecientes";
import { propietariosApi } from "../../lib/propietariosApi";
import { PacienteDePropietario, Propietario, workspaceApi } from "../../lib/workspaceApi";
import { RegistroAtencionModal } from "./RegistroAtencionModal";
import { ResolverCitaModal } from "./ResolverCitaModal";
import { etiqueta } from "../../lib/etiquetas";

export type PestanaDeLaFicha =
  | "resumen"
  | "datos"
  | "linea"
  | "consentimientos"
  | "paquetes"
  | "crm";

interface FichaPropietarioModalProps {
  propietarioId: string;
  onClose: () => void;
  onGuardado?: (propietario: Propietario) => void;
  /**
   * CON QUÉ PESTAÑA ABRE (revisión de la tarde del 2026-11-30, §2).
   *
   * El §2 pide que el nombre del cliente en la bandeja del día, en las
   * oportunidades y en los segmentos abra la ficha DIRECTAMENTE en
   * «Visión 360 (CRM)». Si abriera en «Resumen», quien está trabajando
   * la bandeja tendría que dar un clic más en cada cliente, y son
   * cincuenta clientes por mañana.
   *
   * Por omisión sigue siendo «Resumen», que es lo que quiere quien abre
   * la ficha desde el fichero o desde un caso.
   */
  pestanaInicial?: PestanaDeLaFicha;
}

// Ficha del propietario: datos + mascotas, accesible desde el caso
// (CasoWorkspace), desde el Registro de Atención (RegistroAtencionModal)
// y desde el listado de propietarios (admin). La identificación se
// muestra pero nunca se edita acá — ver propietarios.routes.ts, PATCH la
// ignora aunque venga en el body.
//
// Cada mascota enlaza a su ficha (/pacientes/:id), que existe desde
// vetline-clinic-01. Antes no había adónde ir y este modal era lo único
// parecido a una ficha de paciente.
export function FichaPropietarioModal({
  propietarioId,
  onClose,
  onGuardado,
  pestanaInicial = "resumen",
}: FichaPropietarioModalProps) {
  const { esMedico, user, zonaHoraria } = useAuth();
  const [propietario, setPropietario] = useState<Propietario | null>(null);

  // SE RECUERDA LA FICHA ABIERTA, para poder volver a ella desde la
  // barra lateral y desde la paleta. La dirección canónica de la ficha
  // de un cliente es `/admin/propietarios?id=…`, que desde hoy la abre
  // sola.
  const { registrar } = useRecientes(user?.userId ?? null);
  const nombreDelCliente = propietario?.nombre;
  const telefonoDelCliente = propietario?.telefono;
  useEffect(() => {
    if (!nombreDelCliente) return;
    registrar({
      tipo: "propietario",
      a: `/admin/propietarios?id=${propietarioId}`,
      titulo: nombreDelCliente,
      detalle: telefonoDelCliente ?? undefined,
    });
    // `registrar` es estable por `userId`; incluirlo volvería a correr
    // esto en cada dibujo del padre.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propietarioId, nombreDelCliente, telefonoDelCliente]);
  const [pacientes, setPacientes] = useState<PacienteDePropietario[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // prompt_code_registro_atencion.md, Paso 6 — "desde el paciente". Se
  // resuelve la cita primero (elegir/crear) y recién entonces se abre el
  // registro — mismo flujo de dos pasos que la puerta del caso.
  const [altaMascotaAbierta, setAltaMascotaAbierta] = useState(false);
  const [pacienteParaAtencion, setPacienteParaAtencion] = useState<PacienteDePropietario | null>(null);
  const [registroAtencionCitaId, setRegistroAtencionCitaId] = useState<string | null>(null);
  // «Resumen» primero (prompt 12, §4): lo que alguien quiere saber al
  // abrir la ficha de un cliente es cuánto gasta, qué debe y cómo vienen
  // sus mascotas, no los campos del formulario.
  const [pestana, setPestana] = useState<PestanaDeLaFicha>(pestanaInicial);
  const [recargarPacientes, setRecargarPacientes] = useState(0);

  // EL MISMO FORMULARIO QUE EL ALTA (anexo 07-03, A5). Antes esta ficha
  // tenía sus propios cuatro `Input` sueltos, y era el segundo
  // formulario de cliente del sistema: el alta pedía identificación y
  // fuente de referencia, y la edición no las tenía. Un dato que se
  // puede cargar en un lugar y no se puede corregir en el otro es un
  // dato que nadie corrige.
  const form = useFormularioPropietario();
  const [guardando, setGuardando] = useState(false);
  const [errorGuardar, setErrorGuardar] = useState<string | null>(null);
  /**
   * `true` cuando la persona ya aceptó corregir la identificación de un
   * cliente que tiene comprobantes emitidos. Arranca en `false` SIEMPRE:
   * la confirmación es por cambio, no por sesión.
   */
  const [confirmarIdentificacion, setConfirmarIdentificacion] = useState(false);
  const [avisoIdentificacion, setAvisoIdentificacion] = useState<string | null>(null);
  const [guardadoOk, setGuardadoOk] = useState(false);

  useEffect(() => {
    setCargando(true);
    Promise.all([propietariosApi.obtener(propietarioId), workspaceApi.listarPacientesDePropietario(propietarioId)])
      .then(([datosPropietario, datosPacientes]) => {
        setPropietario(datosPropietario.propietario);
        form.reiniciar({
          nombre: datosPropietario.propietario.nombre,
          telefono: datosPropietario.propietario.telefono ?? "",
          email: datosPropietario.propietario.email ?? "",
          direccion: datosPropietario.propietario.direccion ?? "",
          fuenteReferenciaId: datosPropietario.propietario.fuente_referencia_id ?? "",
          referidoPorPropietarioId: datosPropietario.propietario.referido_por_propietario_id ?? "",
          referidoPorNombre: datosPropietario.propietario.referido_por_nombre ?? "",
        });
        setPacientes(datosPacientes.pacientes);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "No pudimos cargar el propietario."))
      .finally(() => setCargando(false));
  }, [propietarioId, recargarPacientes]);

  const guardar = async (conConfirmacion = false) => {
    const problema = form.validar();
    if (problema) {
      setErrorGuardar(problema);
      return;
    }
    setGuardando(true);
    setErrorGuardar(null);
    setGuardadoOk(false);
    try {
      const campos = form.aCampos();
      const { propietario: actualizado } = await propietariosApi.actualizar(propietarioId, {
        nombre: campos.nombre,
        telefono: campos.telefono ?? undefined,
        email: campos.email ?? undefined,
        direccion: campos.direccion ?? undefined,
        fuenteReferenciaId: campos.fuenteReferenciaId,
        referidoPorPropietarioId: campos.referidoPorPropietarioId,
        // LA IDENTIFICACIÓN YA SE PUEDE CORREGIR (revisión del
        // 2026-11-30, §2). Si el cliente ya tiene comprobantes
        // emitidos, el backend responde 409 pidiendo confirmación y acá
        // se vuelve a mandar con `confirmado`.
        tipoIdentificacionId: campos.tipoIdentificacionId ?? null,
        numeroIdentificacion: campos.numeroIdentificacion ?? null,
        confirmado: conConfirmacion || confirmarIdentificacion,
      });
      setPropietario((prev) => (prev ? { ...prev, ...actualizado } : prev));
      setGuardadoOk(true);
      onGuardado?.(actualizado);
    } catch (err) {
      // EL 409 DE CONFIRMACIÓN NO ES UN ERROR: es una pregunta. Se
      // muestra como aviso con su botón, y no en rojo como un fallo.
      const mensaje = err instanceof Error ? err.message : "No pudimos guardar los cambios.";
      if (mensaje.includes("¿Confirma")) {
        setAvisoIdentificacion(mensaje);
        setErrorGuardar(null);
      } else {
        setErrorGuardar(mensaje);
      }
    } finally {
      setGuardando(false);
    }
  };

  return (
    <CapaModal
      onClose={onClose}
      // De formulario: la pestaña «Datos y mascotas» edita al cliente.
      // Que la de Resumen sea de lectura no alcanza para hacerlo de
      // consulta: el clic afuera no puede depender de la pestaña que
      // esté abierta.
      tipo="formulario"
      hayCambios={form.sucio}
      /* MÁS ANCHO (revisión del 2026-11-30, §2): con 576 píxeles el
         Resumen obligaba a desplazar siempre —cinco tarjetas en una
         columna—. Con `max-w-5xl` las cuatro tarjetas entran en una
         fila y los dos bloques de abajo quedan uno al lado del otro, así
         que en 1366×768 el Resumen se ve completo. En celular el ancho
         lo manda `w-full` y se desplaza, que ahí está bien.

         `max-h-[92vh]` en vez de 85: son 50 píxeles más de alto útil en
         una pantalla de 768, y el modal sigue sin tocar los bordes. */
      className="flex max-h-[92vh] w-full max-w-5xl flex-col rounded-2xl bg-surface shadow-2xl"
    >
        <div className="flex items-center justify-between border-b border-black/5 px-6 py-4">
          <h2 className="text-lg font-bold text-primary">Ficha del propietario</h2>
          <button type="button" onClick={onClose} className="text-text-muted hover:text-error" aria-label="Cerrar">
            ✕
          </button>
        </div>

        {/* LAS PESTAÑAS DEL CLIENTE (prompt 03, seccion 7). La ficha ya
            era el lugar donde se mira un cliente; la linea de tiempo y
            los consentimientos entran aca y no en una pantalla aparte,
            porque son del mismo cliente y abrir dos lugares para ver a
            la misma persona es lo que hace que uno de los dos quede
            desactualizado. */}
        {!cargando && propietario && (
          <div className="flex gap-1 border-b border-black/5 px-6">
            {([
              ["resumen", "Resumen"],
              ["datos", "Datos y mascotas"],
              ["linea", "Linea de tiempo"],
              ["consentimientos", "Consentimientos"],
              // EL 14 §1 y §6: los indicadores, las oportunidades y las
              // tareas de ESTE cliente. Hasta el 2026-11-30 el endpoint
              // existía y ninguna pantalla lo llamaba.
              // «VISIÓN 360 (CRM)» y no «Oportunidades e indicadores»
              // (revisión de la tarde del 2026-11-30, §2): el rótulo
              // viejo enumeraba el contenido y no decía para qué sirve.
              // Lo que esta pestaña responde es «¿qué sé de este
              // cliente, todo junto?».
              ["crm", "Visión 360 (CRM)"],
              // EL 15b: sus paquetes, lo que le queda y su codigo de
              // referido. Va acá y no en una pantalla aparte por el
              // mismo motivo que la linea de tiempo.
              ["paquetes", "Paquetes y referidos"],
            ] as const).map(([clave, etiqueta]) => (
              <button
                key={clave}
                type="button"
                onClick={() => setPestana(clave)}
                className={[
                  "whitespace-nowrap px-3 py-2 text-sm",
                  pestana === clave
                    ? "border-b-2 border-primary font-semibold text-primary"
                    : "text-text-muted hover:text-text-primary",
                ].join(" ")}
              >
                {etiqueta}
              </button>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {cargando && <p className="text-sm text-text-muted">Cargando…</p>}
          {error && <p className="text-sm text-error">{error}</p>}

          {!cargando && propietario && pestana === "resumen" && (
            <ResumenDeCliente propietarioId={propietarioId} />
          )}
          {!cargando && propietario && pestana === "linea" && (
            <LineaDeTiempoCliente propietarioId={propietarioId} />
          )}
          {!cargando && propietario && pestana === "consentimientos" && (
            <PanelConsentimientos propietarioId={propietarioId} puedeEditar />
          )}
          {!cargando && propietario && pestana === "paquetes" && (
            <PanelPaquetesYReferidos propietarioId={propietarioId} />
          )}
          {!cargando && propietario && pestana === "crm" && (
            <Ficha360
              propietarioId={propietarioId}
              pacientes={pacientes.map((p) => ({ id: p.id, nombre: p.nombre }))}
            />
          )}

          {!cargando && propietario && pestana === "datos" && (
            <div className="flex flex-col gap-5">
              {/* LA IDENTIFICACIÓN SE PUEDE CORREGIR (revisión del
                  2026-11-30, §2). Antes se mostraba como «no editable»,
                  y un cliente dado de alta con la cédula mal tecleada
                  quedaba así para siempre: la única salida era crear
                  otro cliente y duplicarle el historial de sus mascotas.

                  Los comprobantes ya emitidos NO cambian: guardan su
                  propio registro del receptor, que es lo que Hacienda
                  exige y lo que hace la factura reconstruible. Si hay
                  comprobantes, el backend pide confirmación y el cambio
                  queda en la línea de tiempo. */}
              <FormularioPropietario
                form={form}
                identificacionEditable
                propietarioId={propietarioId}
              />

              <MarcaDeOrigen
                origenSistema={propietario.origen_sistema}
                origenId={propietario.origen_id}
                importadoEn={propietario.importado_en}
              />

              {avisoIdentificacion && (
                <div className="rounded-lg bg-warning/20 px-4 py-3">
                  <p className="text-sm text-text-primary">{avisoIdentificacion}</p>
                  <div className="mt-2 flex gap-2">
                    <Button
                      size="sm"
                      onClick={() => {
                        setConfirmarIdentificacion(true);
                        setAvisoIdentificacion(null);
                        // Se vuelve a guardar con la confirmación puesta.
                        void guardar(true);
                      }}
                    >
                      Sí, corregirla
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setAvisoIdentificacion(null)}
                    >
                      No
                    </Button>
                  </div>
                </div>
              )}

              {errorGuardar && <p className="text-sm text-error">{errorGuardar}</p>}
              {guardadoOk && <p className="text-sm font-semibold text-success">✓ Cambios guardados</p>}

              <div className="flex justify-end">
                {/* `() => guardar()` y no `guardar`: el primer
                    argumento de un `onClick` es el evento, y pasarlo
                    directo haría que el evento del clic llegara como
                    «confirmado». */}
                <Button onClick={() => void guardar()} disabled={guardando}>
                  {guardando ? "Guardando…" : "Guardar cambios"}
                </Button>
              </div>

              <div className="border-t border-black/5 pt-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-text-primary">
                    Mascotas ({pacientes.length})
                  </p>
                  {/* Anexo 07-03, A5: agregar una mascota desde la ficha
                      del cliente. Es el gesto natural y hasta ahora no
                      existía: había que abrir un caso o una cita. */}
                  <Button variant="secondary" onClick={() => setAltaMascotaAbierta(true)}>
                    + Agregar mascota
                  </Button>
                </div>
                {pacientes.length === 0 ? (
                  <p className="mt-2 text-sm text-text-muted">Sin mascotas registradas.</p>
                ) : (
                  <ul className="mt-2 divide-y divide-black/5">
                    {pacientes.map((p) => (
                      <li key={p.id} className="flex items-center justify-between gap-2 py-2 text-sm text-text-primary">
                        <span>
                          {/* vetline-clinic-01, punto 3.3 — enlace a la
                              ficha del paciente, que antes no existía. */}
                          <Link to={`/pacientes/${p.id}`} className="font-semibold text-primary hover:underline">
                            {p.nombre}
                          </Link>
                          <span className="text-text-muted">
                            {" "}
                            — {etiqueta(p.especie)}
                            {p.raza ? `, ${p.raza}` : ""}
                          </span>
                        </span>
                        {esMedico && (
                          <button
                            type="button"
                            onClick={() => setPacienteParaAtencion(p)}
                            className="shrink-0 text-xs font-semibold text-accent hover:underline"
                          >
                            Registrar atención
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>

      {pacienteParaAtencion && !registroAtencionCitaId && user?.userId && (
        <ResolverCitaModal
          pacienteId={pacienteParaAtencion.id}
          medicoId={user.userId}
          zonaHoraria={zonaHoraria}
          onClose={() => setPacienteParaAtencion(null)}
          onResuelto={(citaId) => {
            setRegistroAtencionCitaId(citaId);
          }}
        />
      )}

      {registroAtencionCitaId && pacienteParaAtencion && (
        <RegistroAtencionModal
          citaId={registroAtencionCitaId}
          pacienteId={pacienteParaAtencion.id}
          pacienteNombre={pacienteParaAtencion.nombre}
          especie={pacienteParaAtencion.especie}
          zonaHoraria={zonaHoraria}
          onClose={() => {
            setRegistroAtencionCitaId(null);
            setPacienteParaAtencion(null);
          }}
        />
      )}
      {propietario && (
        <ModalNuevoPaciente
          abierto={altaMascotaAbierta}
          onCerrar={() => setAltaMascotaAbierta(false)}
          propietarioFijo={{ id: propietario.id, nombre: propietario.nombre }}
          onCreado={() => {
            setAltaMascotaAbierta(false);
            // La lista de mascotas se recarga sola; `onGuardado` es
            // para cambios del CLIENTE y acá no cambió ninguno.
            setRecargarPacientes((n) => n + 1);
          }}
        />
      )}
    </CapaModal>
  );
}
