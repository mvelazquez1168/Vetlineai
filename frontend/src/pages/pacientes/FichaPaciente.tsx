import { useCallback, useEffect, useRef, useState } from "react";
import { MarcaDeOrigen } from "../../components/migracion/MarcaDeOrigen";
import { Link, useParams } from "react-router-dom";
import { AvatarDeMascota } from "../../components/paciente/AvatarDeMascota";
import { ModalFotoDePaciente } from "../../components/paciente/ModalFotoDePaciente";
import { DarDeBajaPacienteModal } from "../../components/paciente/DarDeBajaPacienteModal";
import { EditarPacienteModal } from "../../components/paciente/EditarPacienteModal";
import {
  CambiarDuenoModal,
  DejarSinDuenoModal,
  useAvisoDeCambioDeDueno,
} from "../../components/paciente/CambiarDuenoModal";
import {
  Badge,
  Button,
  Card,
  CardTitle,
  LoadingState,
  Icono,
  PageHeader,
} from "../../components/ui";
import { FranjaAlertas } from "../../components/expediente/FranjaAlertas";
import { PestanasExpediente } from "../../components/expediente/PestanasExpediente";
import { TendenciaSignos } from "../../components/expediente/TendenciaSignos";
import { useAuth } from "../../hooks/useAuth";
import { EncabezadoExpediente, expedienteApi } from "../../lib/expedienteApi";
import { formatearFechaCorta } from "../../lib/formatFecha";
import { etiqueta } from "../../lib/etiquetas";
import {
  ETIQUETA_ESTADO_PACIENTE,
  FichaCompleta,
  pacientesApi,
} from "../../lib/pacientesApi";
import { useRecientes } from "../../hooks/useRecientes";
import { PaqueteDelCliente, paquetesApi } from "../../lib/fidelizacionApi";
import { abrirChat } from "../../lib/chatApi";
import { QueSignifica } from "../../components/asesor/QueSignifica";
import { AbrirCasoConIA } from "../../components/expediente/AbrirCasoConIA";
import { NombreDeCliente } from "../../components/crm/NombreDeCliente";

// ---------------------------------------------------------------------
// vetline-clinic-01, punto 3.3 — la ficha del paciente.
//
// Es la pantalla que no existía: hasta ahora el paciente solo se veía
// como fila de un wizard, dato de un caso o columna de una cita (ver el
// relevamiento §9.2).
//
// Accesible para médico y admin de clínica, el mismo gate que tiene
// `/api/pacientes` en el backend.
// ---------------------------------------------------------------------

const ETIQUETA_ESTADO_REPRODUCTIVO: Record<string, string> = {
  entero: "Entero",
  castrado: "Castrado",
  desconocido: "Desconocido",
};

function Dato({ etiqueta, valor }: { etiqueta: string; valor: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-bold uppercase tracking-wide text-text-muted">{etiqueta}</dt>
      <dd className="mt-0.5 text-sm text-text-primary">{valor}</dd>
    </div>
  );
}

export function FichaPaciente() {
  const { id } = useParams<{ id: string }>();
  // El detalle de un caso vive en /admin/casos/:id, que es solo para
  // admin_clinica (el médico entra a sus casos por su área de trabajo,
  // con una ruta que necesita el agenteId y que la cronología no tiene).
  // Para un médico el caso se muestra como texto: mandarlo a una ruta
  // que lo va a rebotar a /unauthorized es peor que no enlazar.
  const { zonaHoraria, esAdminClinica, esMedico, user } = useAuth();
  const [ficha, setFicha] = useState<FichaCompleta | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);
  const [dandoDeBaja, setDandoDeBaja] = useState(false);
  // CAMBIAR DE DUEÑO Y DEJAR SIN DUEÑO (secciones 5 y 6 del prompt de
  // las colas). Dos modales y no uno: ver el comentario del componente.
  const [cambiandoDueno, setCambiandoDueno] = useState(false);
  const [dejandoSinDueno, setDejandoSinDueno] = useState(false);
  // La pestaña abierta vive acá porque el encabezado también la cambia.
  const [pestana, setPestana] = useState("resumen");
  // El expediente clínico (prompt 07): la franja de alertas, la
  // completitud y las pestañas. Se pide aparte de la ficha porque son
  // dos preguntas distintas —quién es el paciente y qué le pasó— y la
  // ficha tiene que poder dibujarse aunque el expediente tarde.
  const [expediente, setExpediente] = useState<EncabezadoExpediente | null>(null);
  // A dónde baja la vista cuando una acción del encabezado cambia de
  // pestaña. Ver el comentario del `div` que lo usa.
  const refPestanas = useRef<HTMLDivElement>(null);
  // LOS PAQUETES DEL CLIENTE (prompt 15b, §A4): la insignia va en la
  // cabecera porque es el dato que cambia la conversación del
  // mostrador. Se pide aparte de la ficha y FALLA EN SILENCIO: si la
  // clínica no tiene el módulo de CRM habilitado, la cabecera del
  // paciente no puede quedarse sin dibujar por eso.
  const [paquetes, setPaquetes] = useState<PaqueteDelCliente[]>([]);

  // EL AVISO CON «DESHACER» INMEDIATO. El hook está compartido con la
  // cola de la migración para que el «Deshacer» no exista en una
  // pantalla y falte en la otra.
  const avisarCambioDeDueno = useAvisoDeCambioDeDueno(() => cargar());

  const [cambiandoFoto, setCambiandoFoto] = useState(false);

  const cargar = useCallback(() => {
    if (!id) return;
    setIsLoading(true);
    setError(null);
    Promise.all([pacientesApi.obtener(id), pacientesApi.cronologia(id)])
      .then(([fichaData]) => {
        // La cronología que esta pantalla pedía aparte la trae ahora la
        // línea de tiempo del expediente, con filtros y búsqueda. Se
        // sigue pidiendo `cronologia` en el Promise.all porque es el
        // endpoint que valida que el paciente es de esta clínica y
        // porque sus datos siguen siendo los de la ficha del prompt 01.
        setFicha(fichaData);
        // Los paquetes del dueño, para la insignia de la cabecera.
        paquetesApi
          .delCliente(fichaData.paciente.propietario_id)
          .then((r) => setPaquetes(r.paquetes))
          .catch(() => setPaquetes([]));
      })
      .then(() =>
        expedienteApi
          .encabezado(id)
          .then(setExpediente)
          // Si el expediente falla, la ficha se muestra igual: lo que
          // no se puede es que un error en las alertas deje al médico
          // sin los datos del paciente.
          .catch(() => setExpediente(null))
      )
      .catch((err) => setError(err.message))
      .finally(() => setIsLoading(false));
  }, [id]);

  useEffect(cargar, [cargar]);

  // ABRIR LA FICHA ES «HABERLO VISTO» (cola C, punto 26).
  //
  // Antes el paciente quedaba en los recientes **solo si se había
  // llegado por la paleta**: abrirlo desde el listado, desde la agenda o
  // desde un enlace del chat no lo registraba. O sea que la lista de
  // recientes recordaba por dónde entró uno y no qué estuvo mirando, que
  // es lo que se quiere encontrar cinco minutos después.
  //
  // Se registra acá porque es el único lugar que tiene el nombre: la
  // ruta sola diría «/pacientes/9ce5…».
  const { registrar } = useRecientes(user?.userId ?? null);
  const nombreDelPaciente = ficha?.paciente.nombre;
  useEffect(() => {
    if (!id || !nombreDelPaciente) return;
    registrar({
      tipo: "paciente",
      a: `/pacientes/${id}`,
      titulo: nombreDelPaciente,
      // EL DUEÑO, no la especie. Decía la especie, y con eso media lista
      // dice «Canino»: no sirve para distinguir dos fichas. El dueño es
      // lo que uno recuerda —«la gata de la señora Jiménez»— y es lo que
      // pidió Miguel que fuera debajo del nombre.
      detalle: ficha?.paciente.propietario_nombre ?? undefined,
    });
    // `registrar` es estable por `userId`; incluirlo volvería a correr
    // esto en cada render del padre.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, nombreDelPaciente]);

  // Esqueleto en vez de "Cargando…": la ficha tiene encabezado, dos
  // tarjetas y cuatro secciones, así que la espera se siente como un
  // salto si no se ocupa el lugar de lo que viene.
  if (isLoading) {
    return (
      <div className="space-y-4">
        <LoadingState forma="lineas" cantidad={2} etiqueta="Cargando la ficha del paciente…" />
        <LoadingState forma="tarjetas" cantidad={3} />
      </div>
    );
  }
  if (error) return <p className="text-sm text-error">{error}</p>;
  if (!ficha) return null;

  const p = ficha.paciente;
  // EL NOMBRE ES EL MARCADOR, y es el mismo que usa el backend
  // (`pacientes/fichaDePaso.ts`). No hay columna que lo diga: la ficha
  // de paso es un cliente como cualquier otro, y lo único que la
  // distingue es su nombre. Queda dicho acá porque si alguna vez se
  // agrega una columna, este es el lugar que hay que cambiar.
  const esFichaDePaso = p.propietario_nombre === "Dueño por identificar (importado)";
  // LA EDAD VIENE ARMADA DEL BACKEND (`edad_legible`), no se formatea acá.
  //
  // Decía `${p.edad_anios} años` y mostraba **«0.5 años»** para un
  // cachorro de seis meses (Ares, N.º 2098). La cuenta estaba escrita a
  // mano en siete pantallas, el PDF de la receta, los documentos
  // clínicos, la interpretación de laboratorio y la app del cliente —cada
  // una con su versión—. Ahora la decide `edadPaciente.ts` y viaja
  // resuelta: menos de 1 mes en semanas, de 1 a 11 meses en meses, de 1 a
  // 2 años con sus meses, y de ahí en adelante solo años. Nunca
  // decimales.
  const edad =
    p.edad_legible === null
      ? "No registrada"
      : `${p.edad_legible}${p.fecha_nacimiento_estimada ? " (estimada)" : ""}`;

  return (
    <div>
      {/* LA FRANJA DE ALERTAS va antes de todo lo demás: su razón de ser
          es que se lea antes de tocar al animal (prompt 07 §2).
          Reemplaza a la línea suelta de "alerta de manejo" que había
          acá: la franja ya la incluye, junto con las alergias, los
          preventivos vencidos, los hallazgos del groomer y los
          resultados de laboratorio sin revisar. Mostrar las dos cosas
          sería decir dos veces lo mismo.
          Si el expediente no cargó, se cae a la línea de antes: es
          mejor una alerta sola que ninguna. */}
      {expediente ? (
        <FranjaAlertas alertas={expediente.alertas} />
      ) : (
        p.alerta_manejo && (
          <p className="mt-4 rounded-lg bg-warning/20 px-4 py-3 text-sm font-semibold text-text-primary">
            Alerta de manejo: {p.alerta_manejo}
          </p>
        )
      )}

      {/* VARIANTE COMPACTA (prompt 01c, seccion 3): el expediente es
          una pantalla de trabajo largo. Al bajar, la franja queda como
          una barra delgada con el nombre del paciente, que es el dato
          que no se puede perder de vista mientras se escribe. El
          enlace al padre va DENTRO del encabezado y reemplaza el
          «← Pacientes» suelto que habia arriba de todo. */}
      <PageHeader
        variante="compacta"
        titulo={p.nombre}
        icono="paciente"
        avatar={
          /* EL AVATAR DEL ENCABEZADO ES EL BOTÓN para cambiar la foto.
             Es donde la persona está mirando cuando piensa «esta foto
             está mal», y no hace falta enseñarle otra ruta. */
          <AvatarDeMascota
            fotoUrl={p.foto_url}
            nombre={p.nombre}
            tamano={36}
            alTocar={() => setCambiandoFoto(true)}
          />
        }
        modulo="expediente"
        padre={{ a: "/pacientes", etiqueta: "Pacientes" }}
        contexto={
          <span className="flex flex-wrap items-center gap-x-2">
            <span className="font-mono">N.º {p.numero_expediente}</span>
            <span aria-hidden="true">·</span>
            <span>
              {etiqueta(p.especie)}
              {p.raza ? ` · ${p.raza}` : ""} · {p.sexo ? etiqueta(p.sexo) : "Sexo sin registrar"} ·{" "}
              {ETIQUETA_ESTADO_REPRODUCTIVO[p.estado_reproductivo] ?? p.estado_reproductivo} · {edad}
            </span>
            {p.estado !== "activo" && (
              <Badge variant="neutral">
                {ETIQUETA_ESTADO_PACIENTE[p.estado]}
                {p.fecha_fallecimiento
                  ? ` · ${formatearFechaCorta(p.fecha_fallecimiento, zonaHoraria)}`
                  : p.baja_en
                    ? ` · ${formatearFechaCorta(p.baja_en, zonaHoraria)}`
                    : ""}
                {p.baja_motivo ? ` · ${p.baja_motivo}` : ""}
              </Badge>
            )}
            {/* PROMPT 15b §A4: la insignia del paquete. Se muestran los
                VIGENTES que esta mascota puede usar —los suyos y los
                que valen para cualquier mascota del cliente—, con la
                frase que armó el servidor para que el mostrador, la
                ficha del cliente y la caja digan lo mismo. */}
            {paquetes
              .filter(
                (q) =>
                  q.estado === "vigente" && (q.pacienteId === null || q.pacienteId === p.id)
              )
              .map((q) => (
                <Badge key={q.id} variant="info">
                  {q.insignia}
                </Badge>
              ))}
            {/* Punto 29 D: la especie que dedujo el sistema de la historia
                del paciente, no la que dijo alguien. Se marca hasta que
                recepción la mire: una deducción que se ve igual que un
                dato confirmado no la revisa nadie. Al guardar la ficha,
                la marca se va. */}
            {p.especie_origen === "deducida" && (
              <span
                title={
                  (p.especie_motivo ?? "Deducida de la historia del paciente.") +
                  " Abra «Editar» para confirmarla o corregirla."
                }
              >
                <Badge variant="warning">Especie deducida</Badge>
              </span>
            )}
            {/* Anexo 07-03, A5: lo que falta por el alta rápida. */}
            {p.datos_basicos_faltantes?.length > 0 && (
              <span title={`Falta: ${p.datos_basicos_faltantes.join(", ")}.`}>
                <Badge variant="warning">Ficha por completar</Badge>
              </span>
            )}
            {/* Prompt 21 §8: el expediente que traía del otro sistema.
                La clínica lo va a seguir buscando por ese número
                durante meses, y acá es donde se entera de cuál es el
                nuevo. La marca completa va más abajo, en los datos. */}
            {p.expediente_anterior && (
              <Badge variant="neutral">Antes N.º {p.expediente_anterior}</Badge>
            )}
          </span>
        }
        secundarias={
          <>
            {/* LOS DOS «?» ESTABAN ACÁ, PRIMEROS, Y SIN ETIQUETA (defecto
                del 14/12, ficha de Ares con la ventana angosta).

                Tres cosas estaban mal a la vez:

                 1. Iban **antes** que los botones de verdad. La fila es
                    `flex-wrap`, así que al angostar la ventana lo que
                    queda pegado al nombre es lo primero de la lista: dos
                    signos de pregunta, y «Avisar al equipo», «Editar
                    ficha» y «Dar de baja» envueltos abajo.
                 2. Su único rótulo era el `title`. Hay que descubrirlo
                    pasando el mouse por encima, y en pantalla táctil no
                    existe.
                 3. Eran **dos íconos idénticos**. Aunque se leyera el
                    `title`, nada distinguía uno del otro a la vista.

                El de las pestañas se fue al lado de las pestañas, que es
                lo que explica. El del encabezado quedó último y con
                texto, abajo de todo este bloque. */}
            {/* PROMPT 18, §2: hablar de ESTE paciente sin tener que
                explicar de cuál. El mensaje viaja con el enlace, y quien
                lo recibe lo ve solo si puede ver el expediente.

                SE LLAMABA «Enviar mensaje sobre esto», Y ABRE EL CHAT
                INTERNO DEL EQUIPO. El nombre hacía creer que le escribe
                al dueño, que es justo lo que no hace: es el defecto de
                siempre, el nombre que no describe lo real. Con el ícono
                del chat al lado, además, se ve de qué se trata antes de
                apretarlo.

                El botón para escribirle al dueño va a ser OTRO —«Escribir
                al dueño», con el ícono de WhatsApp—, y no es este
                cambio. */}
            <Button
              variant="secondary"
              onClick={() =>
                abrirChat({ contextoTipo: "paciente", contextoId: p.id, texto: `Sobre ${p.nombre}: ` })
              }
            >
              <Icono nombre="chat" className="mr-1.5 h-4 w-4" />
              Avisar al equipo
            </Button>
            <Button variant="secondary" onClick={() => setEditando(true)}>
              Editar ficha
            </Button>
            {p.estado === "activo" && (
              <Button variant="secondary" onClick={() => setDandoDeBaja(true)}>
                Dar de baja
              </Button>
            )}
            {/* ABRIR UN CASO DE VETLINE AI (#79), en la cabecera. El
                componente decide solo si corresponde: no se dibuja sin
                Vetline Ai, sin agentes asignados ni para quien no es
                médico. */}
            {p.estado === "activo" && (
              <AbrirCasoConIA pacienteId={p.id} forma="cabecera" onAbierto={cargar} />
            )}
            {/* ÚLTIMO de la fila y CON TEXTO: así, con la ventana
                angosta, lo que queda pegado al nombre son las acciones
                y no un signo de pregunta. */}
            <QueSignifica
              clave="paciente.encabezado"
              que="el encabezado del paciente"
              etiqueta="¿Qué veo acá?"
            />
          </>
        }
        accion={
          /* ACCIÓN RÁPIDA del prompt 07 §10: registrar la atención es lo
             que el médico viene a hacer. Lleva a su pestaña en vez de
             abrir un modal con el mismo formulario: dos lugares para
             escribir la misma consulta serían dos formularios que un día
             divergen. */
          esMedico && p.estado === "activo" ? (
            <Button
              onClick={() => {
                setPestana("atencion");
                // El desplazamiento va en el siguiente cuadro: la
                // pestaña todavía no se dibujó cuando esto corre.
                requestAnimationFrame(() =>
                  refPestanas.current?.scrollIntoView({ behavior: "smooth", block: "start" })
                );
              }}
            >
              <Icono nombre="agregar" className="mr-1 h-4 w-4" />
              Registrar atención
            </Button>
          ) : null
        }
      />

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle>Datos del paciente</CardTitle>
          <dl className="mt-4 grid gap-4 sm:grid-cols-3">
            <Dato
              etiqueta="Fecha de nacimiento"
              valor={
                p.fecha_nacimiento
                  ? `${formatearFechaCorta(p.fecha_nacimiento, zonaHoraria)}${
                      p.fecha_nacimiento_estimada ? " (estimada)" : ""
                    }`
                  : "—"
              }
            />
            <Dato etiqueta="Microchip" valor={p.microchip ?? "—"} />
            <Dato etiqueta="Color" valor={p.color ?? "—"} />
            {/* LOS OPCIONALES DEL A5 SOLO APARECEN SI ESTÁN CARGADOS.
                Ocho filas con «—» ocupan el lugar de las que sí tienen
                algo y hacen ver la ficha más vacía de lo que está. */}
            {p.pelaje && <Dato etiqueta="Pelaje" valor={etiqueta(p.pelaje)} />}
            {p.caracter && <Dato etiqueta="Carácter" valor={etiqueta(p.caracter)} />}
            {p.habitat && <Dato etiqueta="Hábitat" valor={etiqueta(p.habitat)} />}
            {(p.tipo_dieta || p.alimentacion_detalle) && (
              <Dato
                etiqueta="Alimentación"
                valor={[p.tipo_dieta ? etiqueta(p.tipo_dieta) : null, p.alimentacion_detalle]
                  .filter(Boolean)
                  .join(" · ")}
              />
            )}
            {p.pedigri && (
              <Dato
                etiqueta="Pedigrí"
                valor={p.pedigri_registro ? `Sí · registro ${p.pedigri_registro}` : "Sí"}
              />
            )}
            {p.partos !== null && p.partos !== undefined && (
              <Dato etiqueta="Partos" valor={String(p.partos)} />
            )}
            {/* LAS ALERGIAS SALEN DEL EXPEDIENTE, no del campo de texto
                libre de la ficha. Esta fila mostraba `p.alergias` y
                decía «Sin alergias registradas» mientras la franja de
                arriba avisaba de una alergia a penicilina cargada en el
                expediente: el mismo dato en dos lugares, y el que decía
                que no hay nada era el más visible. El texto libre sigue
                existiendo —es una nota anterior al expediente— y se
                muestra como lo que es. */}
            <div className="sm:col-span-3">
              <Dato
                etiqueta="Alergias"
                valor={
                  expediente && expediente.alergias.length > 0
                    ? expediente.alergias
                        .map(
                          (a) =>
                            `${etiqueta(a.medicamento_nombre ?? a.sustancia)}${
                              a.grupo ? ` (grupo ${a.grupo})` : ""
                            } — ${etiqueta(a.severidad)}`
                        )
                        .join(" · ")
                    : "Sin alergias registradas"
                }
              />
            </div>
            {p.alergias && (
              <div className="sm:col-span-3">
                <Dato etiqueta="Nota de alergias en la ficha" valor={p.alergias} />
                {/* LAS NOTAS DE LA FICHA, COMO NOTA Y NO COMO ALERTA
                    (migración 298).

                    La carga de Digital Vet escribía esto en
                    `alerta_manejo`, y la franja de alertas lo dibujaba en
                    rojo con la palabra «Alerta»: 1 257 mascotas migradas
                    quedaron con una alerta de manejo que decía «Tamaño:
                    MEDIANO». Una alerta que está en todas las fichas no la
                    lee nadie.

                    Acá va sin color y sin franja, que es lo que es: un
                    texto que la clínica anotó. `whitespace-pre-line`
                    porque una nota larga puede traer renglones. */}
                {p.notas && (
                  <div className="sm:col-span-2">
                    <Dato etiqueta="Notas" valor={p.notas} />
                  </div>
                )}
              </div>
            )}
          </dl>
          <MarcaDeOrigen
            origenSistema={p.origen_sistema}
            origenId={p.origen_id}
            importadoEn={p.importado_en}
            expedienteAnterior={p.expediente_anterior}
          />
        </Card>

        <Card>
          <CardTitle>Propietario</CardTitle>
          <dl className="mt-4 space-y-3">
            <Dato
              etiqueta="Nombre"
              valor={
                // ERA EL OCTAVO ENLACE ESCRITO A MANO, y el comentario de
                // `NombreDeCliente` ya lo había anunciado: «el próximo
                // lugar que muestre un cliente va a escribir el octavo».
                // Este iba al fichero completo, no a la ficha: desde
                // Mikka se llegaba a la lista de 2 943 propietarios.
                <NombreDeCliente
                  propietarioId={p.propietario_id}
                  nombre={p.propietario_nombre}
                />
              }
            />
            <Dato
              etiqueta="Identificación"
              valor={
                p.propietario_numero_identificacion
                  ? `${p.propietario_tipo_identificacion_etiqueta}: ${p.propietario_numero_identificacion}`
                  : "—"
              }
            />
            <Dato etiqueta="Teléfono" valor={p.propietario_telefono ?? "—"} />
            <Dato etiqueta="Correo" valor={p.propietario_email ?? "—"} />
          </dl>

          {/* CAMBIAR DE DUEÑO Y DEJAR SIN DUEÑO — secciones 5 y 6 del
              prompt de las colas de la migración.

              VAN EN LA FICHA DE CUALQUIER PACIENTE, no solo de los que
              quedaron en la ficha de paso de la importación: el caso
              normal —la mascota pasa a otro miembro de la familia— es
              tan real como el error de asignación, y hasta hoy no había
              pantalla para ninguno de los dos.

              «Dejar sin dueño» es secundario a propósito: se usa cuando
              se asignó mal y todavía no se sabe quién es el correcto. */}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setCambiandoDueno(true)}>
              {esFichaDePaso ? "Asignar dueño" : "Cambiar de dueño"}
            </Button>
            {!esFichaDePaso && (
              <Button variant="ghost" onClick={() => setDejandoSinDueno(true)}>
                Dejar sin dueño
              </Button>
            )}
          </div>
          {esFichaDePaso && (
            <p className="mt-2 text-xs text-text-muted">
              Está en la ficha de paso de la importación: todavía no tiene un dueño real.
            </p>
          )}
        </Card>
      </div>

      {/* EL INDICADOR DE COMPLETITUD y LAS PESTAÑAS del expediente
          (prompt 07, §2 y §3).

          Las pestañas REEMPLAZAN a las cuatro secciones colapsables que
          había acá (Cronología, Cuidados preventivos, Casos y Recetas):
          mostraban lo mismo que ahora muestran la línea de tiempo y sus
          pestañas por tipo, pero sin filtros, sin búsqueda y sin
          laboratorio, grooming ni consentimientos. Dejar las dos cosas
          sería dos vistas de la misma historia, que es justo lo que la
          guía rectora no quiere. Lo único que esas secciones tenían y
          las pestañas no —el enlace al detalle del caso— se conservó en
          la línea de tiempo. */}
      {/* LAS PESTAÑAS SE DIBUJAN SIEMPRE (defecto 1.1 de la revisión del
          2026-11-27).

          Antes todo este bloque colgaba de `expediente &&`, así que
          cuando `GET /expediente/pacientes/:id` fallaba —y el fallo se
          tragaba con un `catch` que ponía `null`— **las pestañas no se
          dibujaban**. El botón «Registrar atención» del encabezado
          cambiaba la pestaña a una pestaña que no existía en pantalla, y
          desde el navegador eso se ve exactamente como «no se despliega
          nada».

          Lo que de verdad necesita el encabezado cargado es la franja de
          alertas y el porcentaje de completitud; el expediente, no. */}
      <>
          {expediente && expediente.completitud.faltan.length > 0 && (
            <div className="mt-6 rounded-xl border border-black/5 bg-surface p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-text-primary">
                  Expediente completo al {expediente.completitud.porcentaje}%
                </p>
                <Button variant="secondary" onClick={() => setEditando(true)}>
                  Completar la ficha
                </Button>
              </div>
              <p className="mt-1 text-sm text-text-muted">
                Faltan: {expediente.completitud.faltan.join(", ")}.
              </p>
            </div>
          )}

          {/* Las tendencias de los signos van ANTES de las pestañas, con
              el resto de la cabecera: son del paciente, no de una
              visita (anexo del 07, A1). */}
          <div className="mt-4">
            <TendenciaSignos pacienteId={id!} />
          </div>

          {/* EL ANCLA de las acciones rápidas del encabezado: al tocar
              «Registrar atención», la pestaña cambia **y la vista baja
              hasta acá**. Sin esto, el contenido cambiaba 600 píxeles
              más abajo, fuera de la pantalla, y parecía que el botón no
              hacía nada. */}
          <div ref={refPestanas}>
            {/* EL «¿QUÉ SIGNIFICA?» DE LAS PESTAÑAS, al lado de las
                pestañas. Estaba en la fila de acciones del encabezado,
                a 600 píxeles de lo que explica y junto a otro «?»
                idéntico. */}
            <div className="mt-4 flex justify-end">
              <QueSignifica
                clave="paciente.expediente"
                que="el expediente por pestañas"
                etiqueta="¿Qué muestra cada pestaña?"
              />
            </div>
            {!expediente && (
              <div className="mt-4 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-text-secondary">
                No se pudieron cargar las alertas del expediente (alergias, problemas y
                preventivos). El resto del expediente sí está disponible acá abajo.
              </div>
            )}
            <PestanasExpediente
              pacienteId={id!}
              encabezado={expediente}
              onCambio={cargar}
              pestanaActiva={pestana}
              onPestana={setPestana}
            />
          </div>
        </>

      {editando && (
        <EditarPacienteModal
          paciente={p}
          onClose={() => setEditando(false)}
          onGuardado={cargar}
        />
      )}

      {dandoDeBaja && (
        <DarDeBajaPacienteModal
          paciente={p}
          onCerrar={() => setDandoDeBaja(false)}
          onDadoDeBaja={cargar}
        />
      )}

      <ModalFotoDePaciente
        abierto={cambiandoFoto}
        pacienteId={p.id}
        nombre={p.nombre}
        fotoUrl={p.foto_url}
        onCerrar={() => setCambiandoFoto(false)}
        onCambiada={cargar}
      />

      <CambiarDuenoModal
        abierto={cambiandoDueno}
        pacienteId={p.id}
        pacienteNombre={p.nombre}
        onCerrar={() => setCambiandoDueno(false)}
        onCambiado={({ cambioId, nuevoNombre }) => {
          cargar();
          avisarCambioDeDueno(cambioId, `${p.nombre} ahora es de ${nuevoNombre}.`);
        }}
      />

      <DejarSinDuenoModal
        abierto={dejandoSinDueno}
        pacienteId={p.id}
        pacienteNombre={p.nombre}
        onCerrar={() => setDejandoSinDueno(false)}
        onCambiado={({ cambioId }) => {
          cargar();
          avisarCambioDeDueno(
            cambioId,
            `${p.nombre} quedó sin dueño y volvió a la cola de la migración.`
          );
        }}
      />
    </div>
  );
}
