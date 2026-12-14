import { useBuscarClientes } from "../../hooks/useBuscarClientes";
import { useEffect, useState } from "react";
import { paquetesApi } from "../../lib/fidelizacionApi";
import { atencionApi } from "../../lib/expedienteApi";
import { CapaModal } from "../../components/ui/CapaModal";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { ControlSegmentado, useToast } from "../../components/ui";
import { Chip } from "../../components/ui/Chip";
import { Select } from "../../components/ui/Select";
import { useAuth } from "../../hooks/useAuth";
import {
  FormularioPaciente,
  useFormularioPaciente,
} from "../../components/paciente/FormularioPaciente";
import {
  Cita,
  citasApi,
  CrearCitaInput,
  esFueraDeHorario,
  FueraDeHorario,
  listaEsperaApi,
  MedicoLigero,
  PrioridadCita,
  Equipo,
  Sala,
} from "../../lib/agendaApi";
import { clinicaApi, TipoDeCita } from "../../lib/clinicaApi";
import { ApiError } from "../../lib/apiError";
import { PacienteDePropietario, Propietario, workspaceApi } from "../../lib/workspaceApi";
import { etiqueta } from "../../lib/etiquetas";

export interface PrellenadoCita {
  pacienteId: string;
  pacienteNombre: string;
  propietarioNombre: string;
  medicoPreferidoId?: string | null;
  motivo?: string;
  // Si viene, al guardar se llama a listaEsperaApi.agendar en vez de
  // citasApi.crear, para vincular y marcar 'agendada' ese ítem.
  listaEsperaItemId?: string;
}

export interface NuevaCitaModalProps {
  open: boolean;
  onClose: () => void;
  onGuardada: (cita: Cita) => void;
  medicos: MedicoLigero[];
  salas: Sala[];
  /**
   * Los equipos activos de la clínica (punto 6 del paquete de la noche
   * del 2026-11-27). Llegan de arriba, como las salas: la pantalla de
   * agenda ya los tiene cargados y pedirlos otra vez acá serían dos
   * respuestas para la misma pregunta.
   */
  equipos?: Equipo[];
  prellenado?: PrellenadoCita | null;
  citaExistente?: Cita | null;
  fechaInicial?: string;
  horaInicial?: string;
}

const DURACIONES = [15, 30, 45, 60];
const PRIORIDADES: { value: PrioridadCita; label: string }[] = [
  { value: "baja", label: "Baja" },
  { value: "normal", label: "Normal" },
  { value: "alta", label: "Alta" },
  { value: "emergencia", label: "Emergencia" },
];

function horaAMinutos(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

// Modal propio (no el Modal genérico) por el mismo motivo que el wizard
// de "Nuevo Caso" en CasoWorkspace.tsx: demasiados campos para max-w-md.
// Sirve tanto para crear como para editar (citaExistente) y para agendar
// un ítem de lista de espera (prellenado.listaEsperaItemId).
export function NuevaCitaModal({
  open,
  onClose,
  onGuardada,
  medicos,
  salas,
  equipos = [],
  prellenado,
  citaExistente,
  fechaInicial,
  horaInicial,
}: NuevaCitaModalProps) {
  const toast = useToast();
  const { rol, user } = useAuth();
  const esMedico = rol === "medico";
  const editando = !!citaExistente;
  // Con cita existente o con un ítem de lista de espera ya viene el
  // paciente resuelto — no hace falta (ni conviene) reabrir la búsqueda.
  const pacienteFijo = editando || !!prellenado;

  const [pacienteId, setPacienteId] = useState("");
  const [pacienteLabel, setPacienteLabel] = useState("");
  const [busquedaPropietario, setBusquedaPropietario] = useState("");
  const [propietarioSeleccionado, setPropietarioSeleccionado] = useState<Propietario | null>(null);
  /**
   * LOS SERVICIOS QUE EL PAQUETE DEL CLIENTE CUBRE (defecto del
   * 2026-12-01).
   *
   * Sirve para poner primero el tipo de cita cubierto y marcarlo. Se
   * pide al elegir el cliente y no al abrir el modal: sin cliente no hay
   * paquetes que mirar.
   *
   * Si falla, la cita se agenda igual sin la marca: la reserva la hace
   * el backend al guardar, así que lo que se pierde es el aviso, no el
   * descuento.
   */
  const [cubiertos, setCubiertos] = useState<Set<string>>(new Set());
  const [pacientesDelPropietario, setPacientesDelPropietario] = useState<PacienteDePropietario[]>([]);
  const [cargandoPacientes, setCargandoPacientes] = useState(false);
  const [formNuevaMascotaAbierto, setFormNuevaMascotaAbierto] = useState(false);
  const formMascota = useFormularioPaciente();
  const [creandoMascota, setCreandoMascota] = useState(false);

  const [medicoId, setMedicoId] = useState("");
  const [fecha, setFecha] = useState("");
  const [hora, setHora] = useState("");
  const [duracion, setDuracion] = useState(30);
  const [prioridad, setPrioridad] = useState<PrioridadCita>("normal");
  const [salaId, setSalaId] = useState("");
  const [motivo, setMotivo] = useState("");
  /**
   * EL MISMO CATALOGO QUE EL TIPO Y EL MOTIVO DE LA ATENCION.
   *
   * La cita pedia el motivo a mano y la atencion tenia su propia lista:
   * dos lugares donde se escribe lo mismo con palabras distintas, y
   * despues los reportes no cuadran. Ahora las dos pantallas leen
   * `exp_catalogos_clinicos.motivo_consulta`.
   */
  const [motivosDelCatalogo, setMotivosDelCatalogo] = useState<
    Array<{ tipo_consulta: string; nombre: string }>
  >([]);
  /** Los equipos elegidos, sean del tipo de cita o agregados a mano. */
  const [equipoIds, setEquipoIds] = useState<string[]>([]);
  /**
   * Lo que el motor de disponibilidad dijo sobre esta combinación de
   * hora, sala y equipos. Es un AVISO y no un bloqueo: la agenda de esta
   * clínica nunca bloquea por conflicto, informa (prompt 05).
   */
  const [ocupacion, setOcupacion] = useState<{
    motivos: string[];
    sugerencia: string | null;
  } | null>(null);
  /**
   * El 409 de «esa fecha y hora ya pasaron» (punto 7). Lleva la hora de
   * LA CLÍNICA —no la del navegador, que puede estar en otra zona— y si
   * quien está agendando puede registrarla igual.
   */
  const [enElPasado, setEnElPasado] = useState<{
    error: string;
    hoyEnLaClinica: string;
    ahoraEnLaClinica: string;
    puedeRegistrarla: boolean;
  } | null>(null);
  /** El motivo de «registrar una cita ya ocurrida». */
  const [motivoYaOcurrida, setMotivoYaOcurrida] = useState("");

  const [tipoCitaId, setTipoCitaId] = useState("");

  useEffect(() => {
    let vivo = true;
    void atencionApi
      .tiposDeConsulta()
      .then((r) => {
        if (vivo) setMotivosDelCatalogo(r.tipos);
      })
      // Un catalogo que no carga no impide agendar: el motivo se escribe.
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, []);
  const [tipos, setTipos] = useState<TipoDeCita[]>([]);
  // EL AVISO DE FUERA DE HORARIO y su motivo. Llega del 409 del backend:
  // la pantalla no reimplementa el horario de la clínica —sería una
  // segunda fuente— sino que muestra lo que el backend contestó.
  const [fueraDeHorario, setFueraDeHorario] = useState<FueraDeHorario | null>(null);
  const [motivoExcepcion, setMotivoExcepcion] = useState("");

  const [conflictosDetectados, setConflictosDetectados] = useState<Cita[] | null>(null);
  const [verificando, setVerificando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Los tipos de cita de la clínica. Se cargan al abrir y no al montar:
  // una clínica puede agregar uno mientras la pantalla está abierta.
  useEffect(() => {
    if (!open) return;
    clinicaApi
      .tiposDeCita()
      .then((r) => setTipos(r.tipos))
      // Sin tipos de cita el modal sigue sirviendo: la duración se elige
      // a mano, como antes de que existieran.
      .catch(() => setTipos([]));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setConflictosDetectados(null);
    setFueraDeHorario(null);
    setMotivoExcepcion("");
    setTipoCitaId("");
    setPropietarioSeleccionado(null);
    setPacientesDelPropietario([]);
    setBusquedaPropietario("");
    setFormNuevaMascotaAbierto(false);
    setOcupacion(null);
    setEnElPasado(null);
    setMotivoYaOcurrida("");

    if (citaExistente) {
      setPacienteId(citaExistente.paciente_id);
      setPacienteLabel(
        [citaExistente.paciente_nombre, citaExistente.propietario_nombre].filter(Boolean).join(" — ")
      );
      setMedicoId(citaExistente.medico_id);
      setFecha(citaExistente.fecha);
      setHora(citaExistente.hora_inicio.slice(0, 5));
      setDuracion(citaExistente.duracion_minutos);
      setPrioridad(citaExistente.prioridad);
      setSalaId(citaExistente.sala_id ?? "");
      setMotivo(citaExistente.motivo_consulta ?? "");
      // Los que la cita ya tiene reservados. Vienen del listado, que
      // ahora los devuelve (punto 6).
      setEquipoIds(citaExistente.equipo_ids ?? []);
    } else if (prellenado) {
      setPacienteId(prellenado.pacienteId);
      setPacienteLabel(`${prellenado.pacienteNombre} — ${prellenado.propietarioNombre}`);
      setMedicoId(prellenado.medicoPreferidoId || (esMedico && user ? user.userId : ""));
      setFecha(fechaInicial ?? "");
      setHora(horaInicial ?? "");
      setDuracion(30);
      setPrioridad("normal");
      setSalaId("");
      setMotivo(prellenado.motivo ?? "");
      setEquipoIds([]);
    } else {
      setPacienteId("");
      setPacienteLabel("");
      setMedicoId(esMedico && user ? user.userId : "");
      setFecha(fechaInicial ?? "");
      setHora(horaInicial ?? "");
      setDuracion(30);
      setPrioridad("normal");
      setSalaId("");
      setMotivo("");
      setEquipoIds([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, citaExistente, prellenado, fechaInicial, horaInicial]);

  // Autocompletado de propietario ~300ms, solo cuando aplica: sin
  // paciente ya fijo. GET /propietarios/buscar era medico-only en el
  // backend hasta el fix de permisos (ver
  // prompt_fix_agenda_permisos_paciente.md) — ahora también admin_clinica,
  // que es cualquiera que llegue a esta pantalla dado el ProtectedRoute
  // de /agenda, así que ya no hace falta gatear esto por rol acá.
  // El buscador unico del sistema, con el error a la vista.
  const {
    clientes: resultadosPropietarios,
    error: errorBusquedaPropietarios,
    buscando: buscandoPropietarios,
  } = useBuscarClientes(!open || pacienteFijo ? null : busquedaPropietario, 0);

  // LA FECHA POR DEFECTO: EL PRÓXIMO HORARIO LIBRE (punto 7).
  //
  // Cuando el modal se abre desde un espacio del calendario, la fecha y
  // la hora vienen de ahí —`fechaInicial` y `horaInicial`— y esto no
  // hace nada. Cuando se abre desde el botón «Nueva cita», no venía
  // nada: quedaba el campo vacío, o lo que el navegador pusiera. El
  // defecto reportado era peor: proponía una fecha ya pasada.
  //
  // Se le pregunta al motor por el primer hueco del día de hoy; si hoy
  // ya no queda ninguno, se prueba mañana. Dos días alcanzan: si no hay
  // hueco en dos días, lo que hay que hacer es mirar la agenda, no
  // adivinar una fecha.
  useEffect(() => {
    if (!open || citaExistente || fechaInicial || !medicoId || fecha) return;
    let vivo = true;
    (async () => {
      for (const dias of [0, 1]) {
        const d = new Date();
        d.setDate(d.getDate() + dias);
        const dia = d.toISOString().slice(0, 10);
        try {
          const r = await citasApi.huecos({
            fecha: dia,
            medicoId,
            duracionMinutos: duracion,
          });
          // El primero que no haya pasado ya: `huecos` devuelve los del
          // día entero, y a las 15:00 los de la mañana son inútiles.
          const ahora = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
          const primero = r.huecos.find((h) => dias > 0 || h.horaInicio >= ahora);
          if (primero && vivo) {
            setFecha(dia);
            setHora(primero.horaInicio.slice(0, 5));
            return;
          }
        } catch {
          // Sin huecos que ofrecer, el campo queda vacío y se escribe a
          // mano. Es mejor que proponer una fecha inventada.
          return;
        }
      }
    })();
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, medicoId, citaExistente, fechaInicial]);

  // AL ELEGIR EL TIPO, SE SUMAN SUS EQUIPOS. Se suman y no se
  // reemplazan: si quien agenda ya agregó el ecógrafo a mano, cambiar el
  // tipo de cita no tiene por qué quitárselo. Y los del tipo no se
  // pueden desmarcar —ver la nota del campo—, así que agregarlos acá es
  // lo mismo que el backend haría solo.
  useEffect(() => {
    if (!tipoCitaId) return;
    const tipo = tipos.find((t) => t.id === tipoCitaId) as
      | { equipo_ids?: string[] }
      | undefined;
    const delTipo = tipo?.equipo_ids ?? [];
    if (delTipo.length === 0) return;
    setEquipoIds((actuales) => [...new Set([...actuales, ...delTipo])]);
  }, [tipoCitaId, tipos]);

  // EL AVISO DE OCUPADO, EN VIVO (punto 6). Se consulta al motor de
  // disponibilidad cada vez que cambia algo que puede chocar. Con
  // debounce de 400 ms: sin él, mover la hora con el teclado dispara una
  // consulta por tecla.
  //
  // NO BLOQUEA: muestra el motivo y el próximo horario libre. Quien
  // agenda decide, que es como funciona esta agenda.
  useEffect(() => {
    if (!open || !fecha || !hora || !medicoId) {
      setOcupacion(null);
      return;
    }
    let vivo = true;
    const t = setTimeout(() => {
      citasApi
        .disponibilidad({
          fecha,
          horaInicio: hora,
          duracionMinutos: duracion,
          medicoId,
          salaId: salaId || null,
          tipoCitaId: tipoCitaId || null,
          equipoIds,
          excluirCitaId: citaExistente?.id ?? null,
        })
        .then((r) => {
          if (!vivo) return;
          if (r.veredicto.permitido) {
            setOcupacion(null);
            return;
          }
          // Los choques dicen QUÉ está ocupado —«El ecógrafo está
          // ocupado de 10:00 a 10:30 (hay 1)»—; el motivo dice por qué
          // no se puede. Se muestran los choques si los hay, porque son
          // más concretos.
          const motivos =
            r.veredicto.choques && r.veredicto.choques.length > 0
              ? r.veredicto.choques.map((c) => c.descripcion)
              : [r.veredicto.motivo ?? "Ese horario no está disponible."];
          const primero = r.veredicto.huecos?.[0];
          setOcupacion({
            motivos,
            sugerencia: primero ? `${primero.horaInicio} a ${primero.horaFin}` : null,
          });
        })
        // Que no se pueda consultar no puede impedir agendar: el backend
        // vuelve a decidir al guardar, y ahí sí informa.
        .catch(() => vivo && setOcupacion(null));
    }, 400);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fecha, hora, duracion, medicoId, salaId, tipoCitaId, equipoIds.join(","), citaExistente?.id]);


  if (!open) return null;

  const seleccionarPropietario = (p: Propietario) => {
    setPropietarioSeleccionado(p);
    // Los servicios que sus paquetes cubren, para marcar el tipo.
    paquetesApi
      .delCliente(p.id)
      .then((r) =>
        setCubiertos(
          new Set(
            r.paquetes
              .filter((q) => q.estado === "vigente")
              .flatMap((q) => q.componentes.map((c) => c.servicioId ?? ""))
              .filter(Boolean)
          )
        )
      )
      .catch(() => setCubiertos(new Set()));
    setPacienteId("");
    setCargandoPacientes(true);
    workspaceApi
      .listarPacientesDePropietario(p.id)
      .then((data) => setPacientesDelPropietario(data.pacientes))
      .finally(() => setCargandoPacientes(false));
  };

  const crearMascota = async () => {
    if (!propietarioSeleccionado || !formMascota.v.nombre.trim()) return;
    setCreandoMascota(true);
    setError(null);
    try {
      const { paciente } = await workspaceApi.crearPaciente({
        propietarioId: propietarioSeleccionado.id,
        nombre: formMascota.v.nombre.trim(),
        especie: formMascota.v.especie,
      });
      setPacientesDelPropietario((prev) => [...prev, paciente]);
      setPacienteId(paciente.id);
      setFormNuevaMascotaAbierto(false);
      formMascota.reiniciar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos registrar la mascota.");
    } finally {
      setCreandoMascota(false);
    }
  };

  /** Los equipos que exige el tipo elegido, para marcarlos y precargarlos. */
  const requeridosPorElTipo: string[] =
    (tipos.find((t) => t.id === tipoCitaId) as { equipo_ids?: string[] } | undefined)
      ?.equipo_ids ?? [];

  const construirInput = (): CrearCitaInput => ({
    pacienteId,
    medicoId,
    salaId: salaId || null,
    // Se manda SIEMPRE, incluso vacío: si no se mandara, el backend
    // volvería a deducirlos del tipo y borraría lo que el usuario quitó
    // a mano. Mandar la lista explícita es lo que hace que la pantalla
    // mande.
    equipoIds,
    fecha,
    horaInicio: hora,
    duracionMinutos: duracion,
    prioridad,
    motivoConsulta: motivo.trim() || undefined,
    tipoCitaId: tipoCitaId || null,
  });

  const formularioValido = !!pacienteId && !!medicoId && !!fecha && !!hora;

  /**
   * Guarda de verdad. `forzando` es el segundo intento, el que lleva el
   * motivo de la excepción después de que el backend avisó.
   */
  const persistir = async (forzando?: { motivo: string }) => {
    setGuardando(true);
    setError(null);
    try {
      const input: CrearCitaInput = forzando
        ? { ...construirInput(), forzarFueraDeHorario: forzando }
        : construirInput();
      let cita: Cita;
      if (editando && citaExistente) {
        cita = (await citasApi.editar(citaExistente.id, input)).cita;
      } else if (prellenado?.listaEsperaItemId) {
        cita = (await listaEsperaApi.agendar(prellenado.listaEsperaItemId, input)).cita;
      } else {
        const creada = await citasApi.crear(input);
        cita = creada.cita;
        // LA SESIÓN QUEDÓ RESERVADA (revisión de la tarde del
        // 2026-11-30, §5). Se dice al agendar y no después: quien agenda
        // es quien le contesta al cliente «¿me queda alguna?», y el
        // número tiene que ser el de DESPUÉS de esta cita.
        if (creada.reserva) toast.exito(creada.reserva.lectura);
      }
      onGuardada(cita);
      onClose();
    } catch (err) {
      // EL HORARIO DE LA CLÍNICA (prompt 04, §3). El 409 trae el motivo
      // —«La clínica no abre los domingos», «Navidad: es feriado ese
      // día»—, los bloques del día para proponer otra hora, y si quien
      // está agendando puede autorizar la excepción.
      // «Esa fecha ya pasó» (punto 7). Se distingue del otro 409 por la
      // marca `enElPasado`: la respuesta no es proponer otro horario
      // —para algo que ya ocurrió no sirve— sino ofrecer registrarla
      // como ya ocurrida, si tiene permiso.
      if (
        err instanceof ApiError &&
        err.status === 409 &&
        (err.data as { enElPasado?: boolean })?.enElPasado
      ) {
        setEnElPasado(
          err.data as {
            error: string;
            hoyEnLaClinica: string;
            ahoraEnLaClinica: string;
            puedeRegistrarla: boolean;
          }
        );
        setConflictosDetectados(null);
        return;
      }
      if (err instanceof ApiError && err.status === 409 && esFueraDeHorario(err.data)) {
        setFueraDeHorario(err.data);
        setConflictosDetectados(null);
        return;
      }
      setError(err instanceof Error ? err.message : "No pudimos guardar la cita.");
    } finally {
      setGuardando(false);
    }
  };

  // El backend nunca bloquea por conflicto (POST/PUT /citas inserta e
  // informa después), así que para avisar ANTES de confirmar hay que
  // preguntar antes de guardar.
  //
  // SE LE PREGUNTA AL MOTOR, no se re-deriva (cambio del 2026-11-30).
  // Hasta hoy esta función se traía las citas del día y comparaba las
  // horas a mano: una segunda copia de la regla de solapamiento, que
  // además solo sabía de médico y sala. Para los equipos no podía
  // servir, porque los equipos SE CUENTAN —puede haber dos ecógrafos, y
  // dos citas a la misma hora son válidas— y eso no se deduce de una
  // lista de citas sin saber la cantidad de cada equipo.
  //
  // `GET /citas/disponibilidad` devuelve el veredicto de la misma
  // función que decide al guardar. Una sola idea de qué es un conflicto.
  const guardar = async () => {
    if (!formularioValido) return;
    setError(null);
    setFueraDeHorario(null);
    setVerificando(true);
    try {
      const { veredicto } = await citasApi.disponibilidad({
        fecha,
        horaInicio: hora,
        duracionMinutos: duracion,
        medicoId,
        salaId: salaId || null,
        tipoCitaId: tipoCitaId || null,
        equipoIds,
        excluirCitaId: citaExistente?.id ?? null,
      });
      if (!veredicto.permitido) {
        // Los choques con otra CITA se muestran como antes, con la lista
        // de citas que se pisan: es lo que deja ver de quién es la cita
        // y decidir. Los de sala, equipo o calendario no tienen una cita
        // que mostrar, así que se muestran como aviso con su motivo.
        const choquesDeCita = (veredicto.choques ?? []).filter((c) => c.tipo === "cita");
        if (choquesDeCita.length > 0) {
          const { citas } = await citasApi.listar({ desde: fecha, hasta: fecha });
          const inicioMin = horaAMinutos(hora);
          const finMin = inicioMin + duracion;
          const solapadas = citas.filter((c) => {
            if (editando && citaExistente && c.id === citaExistente.id) return false;
            if (c.estado === "cancelada" || c.estado === "no_show") return false;
            const cInicio = horaAMinutos(c.hora_inicio);
            const cFin = horaAMinutos(c.hora_fin);
            return cInicio < finMin && cFin > inicioMin;
          });
          if (solapadas.length > 0) {
            setConflictosDetectados(solapadas);
            return;
          }
        }
        // Sala, equipo o calendario: el aviso en vivo ya lo está
        // mostrando arriba, y el prompt es explícito en que la agenda
        // informa y no impide. Se guarda.
      }
      await persistir();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos verificar conflictos de horario.");
    } finally {
      setVerificando(false);
    }
  };

  return (
    <CapaModal
      onClose={onClose}
      tipo="formulario"
      // Lo que se pierde al cerrar: el paciente elegido y la fecha y la
      // hora que se hayan tocado. Era el caso del reporte: un clic al
      // costado borraba una cita a medio agendar.
      hayCambios={pacienteId !== "" || fecha !== "" || hora !== ""}
      // EL ENCABEZADO Y EL PIE, EN LAS RANURAS del componente común
      // (punto 7). Antes el encabezado era `sticky` con márgenes
      // negativos sobre una caja con scroll entera, y cuando un campo
      // quedaba más alto de lo previsto el contenido pasaba POR DETRÁS y
      // asomaba arriba del título —el «Sin especificar» del reporte—.
      // Ahora el modal es una columna y no hay nada superpuesto.
      encabezado={
        <div className="flex items-center justify-between border-b border-black/5 px-8 py-5">
          <h2 className="pr-3 text-xl font-bold text-primary">
            {editando ? "Editar Cita" : "Nueva Cita"}
          </h2>
          <button
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-lg px-2 py-1 text-lg text-text-muted hover:bg-black/5"
          >
            ✕
          </button>
        </div>
      }
      // El pie solo cuando se está llenando el formulario: los paneles de
      // «fuera de horario» y «ya pasó» traen sus propios botones, que son
      // otros.
      pie={
        !fueraDeHorario && !enElPasado && !conflictosDetectados ? (
          <div className="flex justify-end gap-3 border-t border-black/5 px-8 py-4">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button onClick={guardar} disabled={!formularioValido || verificando || guardando}>
              {verificando ? "Verificando…" : guardando ? "Guardando…" : "Guardar"}
            </Button>
          </div>
        ) : undefined
      }
      className="max-h-[90vh] w-full max-w-2xl rounded-2xl bg-surface shadow-xl"
    >

        {/* EL PANEL DE «YA PASÓ» (punto 7). Va antes del de fuera de
            horario porque es más concreto: si la fecha ya pasó, proponer
            otro horario de ese día no tiene sentido. */}
        {enElPasado ? (
          <div className="space-y-4 px-8 py-6">
            <div className="rounded-xl border-l-4 border-warning bg-warning/10 p-4">
              <p className="text-sm font-bold text-primary">{enElPasado.error}</p>
              <p className="mt-2 text-sm text-text-primary">
                Una cita nueva no se agenda para atrás: los recordatorios saldrían por algo que ya
                pasó y entraría en la ocupación de los próximos días.
              </p>
            </div>

            {enElPasado.puedeRegistrarla ? (
              <div className="space-y-2">
                <p className="text-sm text-text-primary">
                  Si lo que quiere es <strong>registrar una cita ya ocurrida</strong> —una consulta
                  que se atendió y no se había cargado—, escriba el motivo y queda registrada con
                  su nombre.
                </p>
                <Input
                  label="Motivo del registro"
                  value={motivoYaOcurrida}
                  onChange={(e) => setMotivoYaOcurrida(e.target.value)}
                  placeholder="Se atendió sin agendar y se carga ahora"
                />
                <div className="flex justify-end gap-3">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setEnElPasado(null);
                      setMotivoYaOcurrida("");
                    }}
                  >
                    Cambiar la fecha
                  </Button>
                  <Button
                    disabled={!motivoYaOcurrida.trim() || guardando}
                    onClick={() => persistir({ motivo: motivoYaOcurrida.trim() })}
                  >
                    {guardando ? "Guardando…" : "Registrar una cita ya ocurrida"}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-text-muted">
                  Para registrar una cita ya ocurrida hace falta el permiso de sobrecargar la
                  agenda. Pídaselo a un administrador, o cambie la fecha.
                </p>
                <div className="flex justify-end">
                  <Button variant="secondary" onClick={() => setEnElPasado(null)}>
                    Cambiar la fecha
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : fueraDeHorario ? (
          <div className="space-y-4 px-8 py-6">
            <div className="rounded-xl border-l-4 border-warning bg-warning/10 p-4">
              <p className="text-sm font-bold text-primary">{fueraDeHorario.error}</p>
              {fueraDeHorario.bloquesDelDia && fueraDeHorario.bloquesDelDia.length > 0 && (
                <p className="mt-2 text-sm text-text-primary">
                  Ese día hay turno{" "}
                  {fueraDeHorario.bloquesDelDia
                    .map((b) => `de ${b.desde} a ${b.hasta}`)
                    .join(" y ")}
                  .
                </p>
              )}
              {fueraDeHorario.nivel === "excepcion" && (
                <p className="mt-2 text-xs text-text-muted">
                  Si la clínica trabaja ese día, se desmarca en Configuración de la agenda y deja de
                  bloquear.
                </p>
              )}
            </div>

            {fueraDeHorario.puedeForzar ? (
              <div className="space-y-2">
                <Input
                  label="Motivo de la excepción"
                  placeholder="El cliente viaja mañana, es un control posoperatorio…"
                  value={motivoExcepcion}
                  onChange={(e) => setMotivoExcepcion(e.target.value)}
                />
                <p className="text-xs text-text-muted">
                  Queda registrado con tu nombre: es una excepción a una política de la clínica, no
                  una cita normal.
                </p>
              </div>
            ) : (
              <p className="rounded-lg border border-black/5 bg-background/60 p-3 text-sm text-text-muted">
                Para citar fuera del horario hace falta el permiso «Citar fuera de horario o en un
                bloqueo». Pedíselo a un administrador, o elija una hora dentro del horario.
              </p>
            )}

            {error && <p className="text-sm text-error">{error}</p>}
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setFueraDeHorario(null)}>
                Elegir otra hora
              </Button>
              {fueraDeHorario.puedeForzar && (
                <Button
                  onClick={() => persistir({ motivo: motivoExcepcion.trim() })}
                  disabled={guardando || motivoExcepcion.trim().length === 0}
                >
                  {guardando ? "Guardando…" : "Agendar igual"}
                </Button>
              )}
            </div>
          </div>
        ) : conflictosDetectados ? (
          <div className="space-y-4 px-8 py-6">
            <div className="rounded-xl border-l-4 border-warning bg-warning/10 p-4">
              <p className="text-sm font-bold text-primary">
                Este horario se superpone con{" "}
                {conflictosDetectados.length === 1 ? "otra cita" : `${conflictosDetectados.length} citas`}:
              </p>
              <ul className="mt-2 space-y-1 text-sm text-text-primary">
                {conflictosDetectados.map((c) => (
                  <li key={c.id}>
                    {c.paciente_nombre} con {c.medico_nombre} — {c.hora_inicio.slice(0, 5)} a{" "}
                    {c.hora_fin.slice(0, 5)}
                    {c.sala_nombre ? ` (sala ${c.sala_nombre})` : ""}
                  </li>
                ))}
              </ul>
            </div>
            {error && <p className="text-sm text-error">{error}</p>}
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setConflictosDetectados(null)}>
                Ajustar horario
              </Button>
              <Button onClick={() => persistir()} disabled={guardando}>
                {guardando ? "Guardando…" : "Confirmar igual"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-5 px-8 py-6">
            <div>
              <p className="text-sm font-semibold text-text-primary">Paciente</p>
              {pacienteFijo ? (
                <p className="mt-1.5 rounded-lg bg-background px-4 py-2.5 text-sm text-text-primary">
                  {pacienteLabel || "—"}
                </p>
              ) : !propietarioSeleccionado ? (
                <div className="mt-1.5">
                  <input
                    className="w-full rounded-lg border border-black/10 bg-background px-4 py-2.5 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
                    placeholder="Buscar propietario por nombre, email o teléfono…"
                    value={busquedaPropietario}
                    onChange={(e) => setBusquedaPropietario(e.target.value)}
                  />
                  <div className="mt-2 max-h-40 overflow-y-auto rounded-lg border border-black/10">
                    {buscandoPropietarios && <p className="p-3 text-xs text-text-muted">Buscando…</p>}
                    {errorBusquedaPropietarios && (
                      <p className="p-3 text-xs text-error">{errorBusquedaPropietarios}</p>
                    )}
                    {!buscandoPropietarios &&
                      !errorBusquedaPropietarios &&
                      resultadosPropietarios.length === 0 && (
                        <p className="p-3 text-xs text-text-muted">Sin resultados.</p>
                      )}
                    {!buscandoPropietarios &&
                      resultadosPropietarios.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => seleccionarPropietario(p)}
                          className="block w-full border-b border-black/5 px-3 py-2 text-left text-sm last:border-b-0 hover:bg-accent/5"
                        >
                          <span className="font-semibold text-primary">{p.nombre}</span>
                          <span className="ml-2 text-xs text-text-muted">
                            {[p.email, p.telefono].filter(Boolean).join(" · ")}
                          </span>
                        </button>
                      ))}
                  </div>
                </div>
              ) : (
                <div className="mt-1.5 space-y-2">
                  <p className="text-xs text-text-muted">
                    Propietario: <span className="font-semibold text-primary">{propietarioSeleccionado.nombre}</span>{" "}
                    <button
                      type="button"
                      onClick={() => {
                        setPropietarioSeleccionado(null);
                        setPacienteId("");
                      }}
                      className="text-accent hover:underline"
                    >
                      cambiar
                    </button>
                  </p>
                  {cargandoPacientes ? (
                    <p className="text-sm text-text-muted">Cargando mascotas…</p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {pacientesDelPropietario.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setPacienteId(p.id)}
                          className={[
                            "rounded-lg border p-3 text-left text-sm",
                            pacienteId === p.id ? "border-accent bg-accent/5" : "border-black/10 hover:bg-black/5",
                          ].join(" ")}
                        >
                          <p className="font-semibold text-primary">{p.nombre}</p>
                          <p className="text-xs text-text-muted">
                            {etiqueta(p.especie)}
                            {p.raza ? `, ${p.raza}` : ""}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                  {!formNuevaMascotaAbierto ? (
                    <button
                      type="button"
                      onClick={() => setFormNuevaMascotaAbierto(true)}
                      className="w-full rounded-lg border border-dashed border-black/20 py-2 text-xs font-semibold text-text-muted hover:bg-black/5"
                    >
                      + Registrar nueva mascota
                    </button>
                  ) : (
                    <div className="flex flex-col gap-2 rounded-lg border border-black/10 p-3">
                      {/* EL MISMO FORMULARIO DE PACIENTE DE TODO EL
                          SISTEMA, en modo rápido (anexo 07-03, A5): acá
                          el teléfono está sonando. Lo que cambia es el
                          modo, no los campos, y la ficha queda marcada
                          como «por completar» en el fichero. */}
                      <FormularioPaciente form={formMascota} modo="rapido" deshabilitado={creandoMascota} />
                      <div className="flex justify-end gap-2">
                        <Button variant="secondary" onClick={() => setFormNuevaMascotaAbierto(false)}>
                          Cancelar
                        </Button>
                        <Button onClick={crearMascota} disabled={creandoMascota || !formMascota.v.nombre.trim()}>
                          {creandoMascota ? "Guardando…" : "Guardar"}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {tipos.length > 0 && (
              <>
                {/* EL TIPO DICE QUÉ COBRA, Y LO CUBIERTO VA PRIMERO
                    (defecto del 2026-12-01).
                    Antes el selector decía solo el nombre y los minutos,
                    así que quien agendaba no tenía forma de saber que
                    «Baño y corte» descuenta una sesión del paquete del
                    cliente —ni que «Control» no cobra nada—. */}
                <Select
                  label="Tipo de cita"
                  value={tipoCitaId}
                  onChange={(e) => {
                    setTipoCitaId(e.target.value);
                    // La duración del tipo es una sugerencia, no una
                    // imposición: se precarga y se puede cambiar abajo.
                    const t = tipos.find((x) => x.id === e.target.value);
                    if (t) setDuracion(t.duracion_minutos);
                  }}
                  options={[
                    { value: "", label: "Sin especificar" },
                    ...[...tipos]
                      // LOS CUBIERTOS POR UN PAQUETE, PRIMERO. Es lo que
                      // quien atiende el teléfono necesita ver sin
                      // buscar: «de eso le queda una sesión».
                      .sort((a, b) => {
                        const ca = cubiertos.has(a.servicio_id ?? "") ? 0 : 1;
                        const cb = cubiertos.has(b.servicio_id ?? "") ? 0 : 1;
                        return ca - cb;
                      })
                      .map((t) => ({
                        value: t.id,
                        label:
                          `${t.nombre} (${t.duracion_minutos} min)` +
                          (t.servicio_nombre ? ` · cobra ${t.servicio_nombre}` : "") +
                          (cubiertos.has(t.servicio_id ?? "") ? " · cubierto por paquete" : ""),
                      })),
                  ]}
                />

                {/* NO BLOQUEA: la cita se guarda igual. Lo que no puede
                    pasar es que nadie sepa que ese tipo no reserva. */}
                {tipoCitaId !== "" &&
                  !tipos.find((t) => t.id === tipoCitaId)?.servicio_id && (
                    <p className="rounded-lg border border-warning/40 bg-warning/5 px-3 py-2 text-xs text-text-primary">
                      Este tipo <strong>no está ligado a un servicio</strong>: no reserva paquetes
                      ni se cobra solo. Se liga en Administración › Agenda › Tipos de cita.
                    </p>
                  )}
              </>
            )}

            <Select
              label="Veterinario"
              value={medicoId}
              onChange={(e) => setMedicoId(e.target.value)}
              options={[{ value: "", label: "Seleccionar…" }, ...medicos.map((m) => ({ value: m.id, label: m.nombre }))]}
            />

            <div className="grid grid-cols-2 gap-4">
              <Input label="Fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
              <Input label="Hora" type="time" value={hora} onChange={(e) => setHora(e.target.value)} />
            </div>

            <ControlSegmentado
              etiqueta="Duración"
              valor={duracion}
              onCambio={setDuracion}
              opciones={DURACIONES.map((d) => ({ valor: d, etiqueta: `${d} min` }))}
            />

            {/* La prioridad se tiñe con SU color de estado y no con el
                primario: «urgente» en el color de la clínica es un dato
                mas; en rojo es una advertencia, que es lo que es. */}
            <ControlSegmentado
              etiqueta="Prioridad"
              valor={prioridad}
              onCambio={setPrioridad}
              opciones={PRIORIDADES.map((p) => ({
                valor: p.value,
                etiqueta: p.label,
                tono: (p.value === "emergencia"
                  ? "error"
                  : p.value === "alta"
                    ? "aviso"
                    : "primario") as "error" | "aviso" | "primario",
              }))}
            />

            <Select
              label="Sala"
              value={salaId}
              onChange={(e) => setSalaId(e.target.value)}
              options={[{ value: "", label: "Sin sala asignada" }, ...salas.map((s) => ({ value: s.id, label: s.nombre }))]}
            />

            {/* LOS EQUIPOS, JUNTO A LA SALA (punto 6 del paquete de la
                noche del 2026-11-27).

                Hasta hoy el equipo se reservaba SOLO a través del tipo de
                cita, así que la consulta en la que la necesidad aparece
                en el momento —«hay que ecografiar a este»— no tenía cómo
                tomarlo, y la cita no mostraba qué equipo quedó ocupado.

                LOS DEL TIPO NO SE PUEDEN DESMARCAR. Si el tipo «Ecografía
                abdominal» exige el ecógrafo, quitarlo haría una ecografía
                sin ecógrafo: lo que corresponde es cambiar el tipo de
                cita o el catálogo, no la cita puntual. Se muestran
                marcados y en gris, con el motivo escrito. */}
            {equipos.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-semibold text-text-primary">Equipos</label>
                <div className="flex flex-wrap gap-1.5">
                  {equipos.map((eq) => {
                    const delTipo = requeridosPorElTipo.includes(eq.id);
                    const elegido = equipoIds.includes(eq.id);
                    return (
                      <Chip
                        key={eq.id}
                        seleccionado={elegido}
                        disabled={delTipo}
                        title={
                          delTipo
                            ? "Requerido por el tipo de cita: para quitarlo, cambie el tipo."
                            : eq.cantidad > 1
                              ? `Hay ${eq.cantidad}`
                              : undefined
                        }
                        onClick={() =>
                          setEquipoIds((a) =>
                            a.includes(eq.id) ? a.filter((x) => x !== eq.id) : [...a, eq.id]
                          )
                        }
                      >
                        {eq.nombre}
                        {delTipo && " · requerido por el tipo"}
                        {!delTipo && eq.cantidad > 1 && ` · hay ${eq.cantidad}`}
                      </Chip>
                    );
                  })}
                </div>
              </div>
            )}

            {/* EL AVISO DE OCUPADO. Dice qué está ocupado y a qué hora
                sí se puede, con un botón que mueve la hora: un aviso que
                obliga a volver a tipear la hora no ayuda. */}
            {ocupacion && (
              <div className="rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm">
                <p className="font-semibold text-text-primary">
                  Ese horario está ocupado
                </p>
                <ul className="mt-1 list-disc pl-5 text-text-primary">
                  {ocupacion.motivos.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
                {ocupacion.sugerencia ? (
                  <p className="mt-2 text-text-primary">
                    El próximo horario libre con la sala y los equipos elegidos es{" "}
                    <strong>{ocupacion.sugerencia}</strong>.{" "}
                    <button
                      type="button"
                      className="font-semibold text-primary-texto underline"
                      onClick={() => setHora(ocupacion.sugerencia!.split(" a ")[0].slice(0, 5))}
                    >
                      Usar ese horario
                    </button>
                  </p>
                ) : (
                  <p className="mt-2 text-text-muted">
                    No quedan horarios libres ese día con esta combinación.
                  </p>
                )}
                <p className="mt-2 text-xs text-text-muted">
                  Se puede guardar igual si hace falta: la agenda avisa, no impide.
                </p>
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-semibold text-text-primary">Motivo de consulta</label>
              {motivosDelCatalogo.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {motivosDelCatalogo.map((m) => (
                    <button
                      key={m.tipo_consulta}
                      type="button"
                      className="rounded-full border border-black/10 px-2.5 py-1 text-xs text-text-primary hover:border-accent hover:text-primary-texto"
                      onClick={() =>
                        setMotivo((previo) =>
                          previo.trim() === "" ? m.nombre : `${previo.trim()}. ${m.nombre}`
                        )
                      }
                    >
                      {m.nombre}
                    </button>
                  ))}
                </div>
              )}
              <textarea
                className="rounded-lg border border-black/10 bg-background px-4 py-2.5 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
                rows={2}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
              />
            </div>

            {error && <p className="text-sm text-error">{error}</p>}
            {/* Los botones ya NO van acá: están en el pie fijo del
                modal (punto 7). Con el pie dentro del cuerpo, para
                guardar había que bajar hasta el final del formulario. */}
          </div>
        )}
    </CapaModal>
  );
}
