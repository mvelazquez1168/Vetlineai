import { Fragment, useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { BackdropMenuMovil } from "./BackdropMenuMovil";
import { urlDeArchivo } from "../lib/api";
import { pantallasDisponibles } from "../lib/pantallaDeEntrada";
import { BarraVentanaPurga } from "./BarraVentanaPurga";
import { BarraVerificacionCorreo } from "./BarraVerificacionCorreo";
import { NotificacionesPersonalesBell } from "./NotificacionesPersonalesBell";
import { IconoChat } from "./chat/IconoChat";
import { engancharDesbloqueoDeAudio } from "../lib/avisoSonoro";
import { VolverArriba } from "./VolverArriba";
import { useChatNoLeidos } from "../hooks/useChatNoLeidos";
import { abrirAsesor } from "../lib/comandos";
import { Icono, LimiteDeError, NombreIcono } from "./ui";
import { useApariencia } from "../hooks/useApariencia";
import { useAuth } from "../hooks/useAuth";
import { useMenuColapsable } from "../hooks/useMenuColapsable";
import { useModulos } from "../hooks/useModulos";
import { useRecientes, type Reciente } from "../hooks/useRecientes";

// ---------------------------------------------------------------------
// EL MARCO ÚNICO — prompt 01c, sección 1.
//
// Antes había cuatro: `AdminLayout` con menú lateral, `SeccionLayout`
// con un «← Volver» y sin menú, `AgendaLayout` igual más sus pestañas, y
// las pantallas de Vetline Ai sin marco. De 63 pantallas autenticadas,
// 41 no tenían menú (ver `docs/diseno/relevamiento-marco.md`). Al pasar
// de Casos a Inventario parecía otro producto.
//
// Este es el único para toda la clínica. Las pantallas de plataforma
// (`/platform-admin`) se quedan con el suyo a propósito: ahí se
// administran TODAS las clínicas, y mostrar el color de una sería
// engañoso.
//
// EL MENÚ ES POR GRUPOS Y CON ÍCONOS, y cada opción se muestra según
// `tenant_modulos` y el rol. Un grupo sin opciones visibles no aparece:
// una clínica sin el módulo de caja no tiene por qué ver un grupo
// «Comercial» vacío.
// ---------------------------------------------------------------------

// El tipo de modulo sale de `useAuth`: es el que `tieneModulo` acepta y
// el que el backend conoce. Declarar uno propio aca significaba que el
// menu podia pedir un modulo que no existe.
import type { Modulo } from "../hooks/useAuth";

interface Opcion {
  to: string;
  etiqueta: string;
  icono: NombreIcono;
  /** El módulo que la habilita. Sin módulo, siempre visible. */
  modulo?: Modulo;
  /**
   * EL PERMISO QUE LA HACE VISIBLE (prompt 04).
   *
   * Antes eran dos banderas, `soloAdmin` y `soloMedico`, que preguntaban
   * por los dos booleanos de `personas`. Con ocho roles eso ya no
   * alcanza: la recepción no es administradora y tiene que ver la agenda
   * y los clientes; la caja tiene que ver la caja y no los costos.
   *
   * Sin permiso, la opción es visible para todo el personal.
   *
   * NO ES LA AUTORIZACIÓN: cada ruta del backend la vuelve a resolver con
   * `exigirPermiso`. Esto es para no ofrecer un botón que va a dar 403.
   */
  permiso?: string;
  /** De dónde sale el contador, cuando tiene. */
  contador?: "citasHoy" | "casosPendientes" | "aprobaciones" | "chatNoLeidos";
  /**
   * Varios permisos de los que alcanza con tener uno.
   *
   * Para las opciones que agrupan pestañas con permisos distintos:
   * «Catálogos y cumplimiento» se muestra si la persona puede entrar a
   * alguna de sus pestañas, y adentro ve solo las suyas.
   */
  permisoAlguno?: string[];
  /**
   * UNA OPCIÓN QUE NO NAVEGA, SINO QUE ABRE UN PANEL.
   *
   * El asesor de gestión (16b) es un panel lateral a propósito: se usa
   * sin salir de la pantalla en la que se está. Pero hasta el 2026-11-30
   * no tenía NINGUNA entrada visible —solo la tecla `d` y la paleta—, y
   * un atajo no es una entrada: es un acelerador para quien ya sabe que
   * la función existe. Con esto el menú lo ofrece como cualquier otra
   * cosa, y `to` queda como el ancla de la opción activa.
   */
  accion?: "asesor";
}

interface Grupo {
  titulo: string;
  opciones: Opcion[];
}

// Los nombres y el orden salen del relevamiento: cada opción de hoy está
// acá, ubicada en el grupo más natural. Lo que cambió de nombre se anota
// en el informe —«Clínica» pasa a «Clínica y usuarios», «Facturación»
// (la de la suscripción) pasa a «Facturación de la suscripción» para no
// confundirla con la electrónica—.
/**
 * LO ÚLTIMO QUE ABRIÓ (cola C, punto 26; ubicación y contenido, 9/12)
 *
 * El menú lleva a las PANTALLAS; esto lleva a los REGISTROS: el paciente
 * que estaba viendo hace cinco minutos, el cliente que atendió antes del
 * almuerzo. Es la mitad visible de lo que la paleta (Ctrl+K) ya guardaba
 * y solo mostraba al abrirla, que es pedirle a alguien que recuerde un
 * atajo para encontrar algo que acaba de ver.
 *
 * ---------------------------------------------------------------------
 * LO QUE CAMBIÓ EL 9 DE DICIEMBRE, Y POR QUÉ
 * ---------------------------------------------------------------------
 *
 * Nació al final de la barra, debajo de «Administración», y con las
 * PANTALLAS visitadas adentro. Visto por Miguel en Medicavet, las dos
 * cosas estaban mal:
 *
 *   · **abajo no se ve.** Con treinta opciones arriba, lo último que uno
 *     abrió quedaba después de hacer rodar el menú entero. Va entre
 *     «Chat del equipo» y «Clínica», que es lo primero que se mira.
 *   · **las pantallas eran ruido.** «Recientes» mostraba «Pacientes» y
 *     «Propietarios», que están tres centímetros más arriba en el mismo
 *     menú. Ahora solo fichas, y con el dueño debajo del nombre de la
 *     mascota, que es lo que distingue a «Luna» de las otras cuatro
 *     «Luna» de la clínica.
 *
 * No aparece hasta que hay algo: una sección vacía titulada «Recientes»
 * es ruido en una barra que ya tiene treinta opciones.
 */
function FichasRecientes({
  recientes,
  plegado,
  alternar,
  onNavegar,
}: {
  recientes: Reciente[];
  plegado: boolean;
  alternar: () => void;
  onNavegar: () => void;
}) {
  if (recientes.length === 0) return null;
  return (
    <div>
      <button
        type="button"
        onClick={alternar}
        className="flex w-full items-center justify-between px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-sobre-primary/75 hover:text-sobre-primary"
        aria-expanded={!plegado}
      >
        Recientes
        <Icono nombre={plegado ? "chevron-abajo" : "chevron-arriba"} tamano={14} />
      </button>
      {!plegado && (
        <div className="mt-1 flex flex-col gap-0.5" onClick={onNavegar}>
          {recientes.map((r) => (
            <NavLink
              key={r.a}
              to={r.a}
              className={({ isActive }) =>
                [
                  "flex min-h-9 items-center gap-3 rounded-lg px-3 py-1 text-sm transition-colors",
                  isActive
                    ? "bg-sobre-primary/15 text-sobre-primary"
                    : "text-sobre-primary/70 hover:bg-sobre-primary/10 hover:text-sobre-primary",
                ].join(" ")
              }
            >
              <Icono
                nombre={r.tipo === "paciente" ? "paciente" : "propietario"}
                tamano={16}
                className="flex-shrink-0"
              />
              <span className="min-w-0">
                <span className="block truncate leading-tight">{r.titulo}</span>
                {r.detalle && (
                  <span className="block truncate text-xs leading-tight text-sobre-primary/50">
                    {r.detalle}
                  </span>
                )}
              </span>
            </NavLink>
          ))}
        </div>
      )}
    </div>
  );
}

const GRUPOS: Grupo[] = [
  {
    titulo: "",
    opciones: [
      { to: "/inicio", etiqueta: "Inicio", icono: "inicio" },
      // EL CHAT DEL EQUIPO (prompt 18). Acá arriba y sin permiso:
      // coordinarse es de todo el personal, y el ícono de la barra
      // superior abre el panel —esta opción lleva a la pantalla
      // completa, que es la que sirve en el teléfono—.
      { to: "/chat", etiqueta: "Chat del equipo", icono: "chat", contador: "chatNoLeidos" },
    ],
  },
  {
    titulo: "Clínica",
    opciones: [
      { to: "/agenda", etiqueta: "Agenda", icono: "cita", contador: "citasHoy", permiso: "agenda.ver" },
      { to: "/pacientes", etiqueta: "Pacientes", icono: "paciente", permiso: "cliente.ver" },
      { to: "/admin/propietarios", etiqueta: "Propietarios", icono: "propietario", permiso: "cliente.ver" },
    ],
  },
  {
    titulo: "Comercial",
    opciones: [
      {
        to: "/ventas",
        etiqueta: "Caja",
        icono: "caja",
        modulo: "ventas",
        contador: "aprobaciones",
        permiso: "caja.ver",
      },
      {
        // EL CRM VIVE EN COMERCIAL (revisión de la tarde del
        // 2026-11-30, §2).
        //
        // Estaba en «Administración», que es donde se configura la
        // clínica. Pero el CRM no se configura: se TRABAJA todos los
        // días —a quién llamar, qué oportunidad cerrar, qué campaña
        // mandar—, igual que la caja y el inventario. Quien hace ese
        // trabajo abre las tres juntas, y tenerlo en el grupo de la
        // configuración lo escondía detrás de siete opciones que nadie
        // mira seguido.
        //
        // La URL cambió de `/admin/crm` a `/crm` y la vieja REDIRIGE
        // conservando la pestaña: hay enlaces en el asesor, en las
        // iniciativas y en la ayuda.
        to: "/crm",
        etiqueta: "CRM",
        icono: "crm",
        permiso: "crm.ver",
        modulo: "crm",
      },
      {
        // LA APP DEL CLIENTE (PWA, fase 1): la dirección para
        // compartirla y los términos que sus clientes aceptan.
        //
        // Va al lado del CRM y no dentro de «Clínica › Políticas»
        // porque esas son decisiones de operación —hasta qué descuento
        // se da sin permiso, qué margen se acepta— y esto es un texto
        // legal que leen los clientes. Y porque el prompt 17 va a sumar
        // acá los banners de la app: cuelgan de la misma rama.
        to: "/crm/app-cliente",
        etiqueta: "App del cliente",
        icono: "crm",
        permiso: "clinica.configurar",
        modulo: "app_cliente",
      },
      {
        to: "/facturacion",
        etiqueta: "Facturación electrónica",
        icono: "comprobante",
        modulo: "facturacion",
        permiso: "facturacion.ver",
      },
      {
        // LOS COMPROBANTES QUE LA CLÍNICA RECIBE, con entrada propia.
        //
        // Estaban solo detrás de un botón dentro de la lista de
        // comprobantes emitidos, que es la pantalla de quien factura, no
        // la de quien compra. Miguel no encontraba cómo registrar una
        // factura de proveedor, y el motivo era ese. La misma pantalla
        // también se alcanza desde Inventario, que es de donde se la
        // busca cuando llega la mercadería.
        to: "/facturacion/recibidos",
        etiqueta: "Facturas de proveedores",
        icono: "recibidos",
        modulo: "facturacion",
        permiso: "facturacion.ver",
      },
      {
        to: "/inventario",
        etiqueta: "Inventario",
        icono: "inventario",
        modulo: "inventario",
        permiso: "inventario.ver",
      },
      // MEDICAMENTOS CONTROLADOS (prompt 19). Entrada propia y no una
      // pestaña más de Inventario: es un libro legal con su permiso, y
      // quien lo lleva —el regente— entra ahí y a nada más.
      {
        to: "/inventario/controlados",
        etiqueta: "Medicamentos controlados",
        icono: "inventario",
        modulo: "inventario",
        permiso: "controlados.ver_libro",
      },
      // Finanzas (prompt 10a). Va en «Comercial» y no en
      // «Administración» porque es plata que entra y sale, como la caja
      // y la facturación: quien trabaja en eso las mira juntas.
      {
        to: "/finanzas",
        etiqueta: "Finanzas",
        icono: "reportes",
        modulo: "finanzas",
        permiso: "finanzas.ver",
      },
      // Prompt 10b. Entrada propia y no una pestaña más de Finanzas:
      // son otras preguntas (cuánto gané, qué me deja margen, cuánta
      // plata voy a tener) y otro permiso. El contador entra acá y NO
      // ve el simulador ni la rentabilidad, que el backend le niega.
      {
        to: "/finanzas/gestion",
        etiqueta: "Resultados y rentabilidad",
        icono: "reportes",
        modulo: "finanzas",
        permiso: "finanzas.resultados.ver",
      },
    ],
  },
  {
    titulo: "Inteligencia",
    opciones: [
      {
        // EL ASESOR DE GESTIÓN (16b). Primero del grupo: es lo que la
        // dirección abre todas las mañanas.
        to: "#asesor",
        accion: "asesor",
        etiqueta: "Asesor de gestión",
        icono: "agente",
        permiso: "asesor.usar",
      },
      {
        // Los casos de Vetline Ai vistos desde administración. El médico
        // entra a los suyos por su área de trabajo; acá se ven todos, y
        // eso es del administrador (matriz del 04).
        to: "/admin/casos",
        etiqueta: "Casos clínicos",
        icono: "clinico",
        contador: "casosPendientes",
        permiso: "agentes.administrar",
      },
      {
        to: "/admin/casos-sin-actividad",
        etiqueta: "Casos sin actividad",
        icono: "hora",
        permiso: "agentes.administrar",
      },
      {
        to: "/admin/agentes",
        etiqueta: "Agentes IA",
        icono: "agente",
        permiso: "agentes.administrar",
      },
      {
        to: "/workspace",
        etiqueta: "Área de trabajo",
        icono: "medico",
        permiso: "expediente.escribir",
      },
    ],
  },
  {
    titulo: "Administración",
    // SIETE OPCIONES, NO TRECE (punto 6 del 2026-11-27).
    //
    // Eran trece y varias eran la misma cosa vista desde lugares
    // distintos: «Personal de la clínica», «Personal e invitaciones» y
    // «Roles y permisos» son tres pestañas de una sola pregunta —la
    // gente—; «Clínica», «Configuración de la agenda»,
    // «Notificaciones» y «Políticas» son cuatro de otra —cómo trabaja
    // esta clínica—. A Miguel le costó encontrar dónde invitar a un
    // médico, que es exactamente el síntoma de un menú así.
    //
    // Las URL viejas siguen funcionando y redirigen a su pestaña (ver
    // App.tsx).
    opciones: [
      {
        // Prompt 12: el dashboard de la clínica y el de los médicos. El
        // reporte de atenciones sigue estando en su ruta y se llega
        // desde acá; no se duplica el nombre «Reportes» en el menú.
        to: "/reportes",
        etiqueta: "Reportes",
        icono: "reportes",
        permiso: "reportes.ver",
      },
      {
        // Prompt 16b: las iniciativas del asesor, con su resultado
        // medido. Va en Administración y no en Inteligencia porque lo
        // que se mira acá es si la clínica mejoró, no cómo trabaja el
        // agente.
        to: "/admin/iniciativas",
        etiqueta: "Iniciativas",
        icono: "agente",
        permiso: "iniciativas.ver",
      },
      {
        // Prompt 15a: programas de retención, tablero, voz del cliente
        // y encuesta. Lo ven recepción (la voz) y dirección (todo).
        to: "/admin/fidelizacion",
        etiqueta: "Fidelización",
        icono: "crm",
        permiso: "voz_cliente.ver",
        modulo: "crm",
      },
      {
        // Prompt 13b: volumen, estacionalidad, tendencia y proyección.
        // Permiso propio: lo ven la dirección y el contador.
        to: "/reportes/ventas-estacionalidad",
        etiqueta: "Ventas y estacionalidad",
        icono: "reportes",
        permiso: "ventas.analisis_ver",
      },
      {
        // Prompt 13: afinidad entre líneas, gasto asociado, correlación
        // y el diagnóstico de ingresos por línea. Permiso propio porque
        // son números que se malinterpretan fácil.
        to: "/reportes/analisis",
        etiqueta: "Análisis",
        icono: "reportes",
        permiso: "analisis.ver",
      },
      {
        // Personal · Invitaciones · Roles y permisos.
        // Sin permiso propio: ver el equipo lo puede hacer todo el
        // personal —saber quién es quién es de todos los días— y las
        // otras dos pestañas aparecen solo con `personas.administrar`.
        to: "/admin/personas",
        etiqueta: "Personas",
        icono: "personas",
        // LA MATRIZ MANDA (hallazgo del 2026-11-27 por la noche): sin
        // esto, la recepción veía la administración del personal.
        //
        // Y la matriz YA TIENE el permiso que faltaba: el 2026-11-27
        // quedó anotado que no existía un «ver» y que la pantalla se
        // cerraba de más por eso; Miguel decidió el 28 crear
        // `personas.ver` para los ocho roles (migración 176). Ver el
        // equipo vuelve a ser de todo el equipo, y lo de adentro
        // —invitar, cambiar roles, desactivar— sigue siendo de quien
        // administra.
        permiso: "personas.ver",
      },
      {
        // Datos · Apariencia · Agenda · Notificaciones · Políticas.
        to: "/admin/clinica",
        etiqueta: "Clínica",
        icono: "clinica",
        permiso: "clinica.configurar",
      },
      // Prompt 11. Sin permiso propio: cada pestaña tiene el suyo y lo
      // que no se puede hacer no muestra su botón. Pedir un permiso para
      // entrar dejaría a la recepción sin poder leer los procedimientos
      // que la clínica escribió para ella.
      {
        to: "/admin/administracion",
        etiqueta: "Catálogos y cumplimiento",
        icono: "ajustes",
        // Alcanza con poder entrar a alguna de sus pestañas.
        //
        // DECISIÓN ANOTADA: el comentario anterior decía que pedir un
        // permiso «dejaría a la recepción sin poder leer los
        // procedimientos que la clínica escribió para ella», y era
        // cierto: la matriz solo tiene `procedimientos.editar`, no un
        // `procedimientos.ver`. Con la regla nueva —el menú sigue la
        // matriz— la recepción deja de ver esta opción. Si tiene que
        // poder leer los procedimientos, hace falta ese permiso en la
        // matriz.
        permisoAlguno: [
          "catalogos.editar",
          "cumplimiento.gestionar",
          "auditoria.ver",
          "personal.gestionar",
          "comisiones.ver_todas",
          "procedimientos.editar",
          "controlados.ver_libro",
        ],
      },
      {
        // Punto 25: el registro único de lo que se le mandó a un
        // cliente. Va en Administración y no en CRM porque incluye lo
        // que NO es comercial —comprobantes, códigos de acceso,
        // certificados— y porque la pregunta que contesta («¿le
        // avisamos?») la hace la recepción, no quien arma campañas.
        to: "/admin/envios",
        etiqueta: "Envíos a clientes",
        icono: "campana",
        permiso: "cliente.ver",
      },
      {
        // Posibles duplicados · Productos sin clasificar · Fichas por
        // completar. Tres listas que son la misma tarea y vivían en tres
        // módulos que no se hablaban.
        to: "/admin/calidad-datos",
        etiqueta: "Calidad de datos",
        icono: "aviso",
        permiso: "cliente.ver",
      },
      {
        // De dónde vinieron los datos de la clínica y el interruptor de
        // los envíos (prompt 21 §8). No se esconde cuando no hay
        // migración: una clínica que cargó todo a mano igual necesita
        // saber si sus envíos están encendidos, y ese es el dato que
        // esta pantalla contesta primero.
        // Prompt 22. Entrada propia y no una pestaña de Caja porque
        // Medicavet tiene Caja APAGADA en diciembre: la pestaña no
        // existiría justo en la clínica que lo necesita.
        to: "/admin/importar-ventas",
        etiqueta: "Importar ventas de Digital Vet",
        icono: "caja",
        permiso: "caja.ver",
      },
      {
        to: "/admin/migracion",
        etiqueta: "Migración y envíos",
        icono: "recibidos",
        permiso: "clinica.configurar",
      },
      {
        // Plan y consumo · Facturación de la suscripción. Juntas, además,
        // se distinguen de la facturación electrónica de la clínica, que
        // es otra cosa y vive en su módulo.
        to: "/admin/plan",
        etiqueta: "Plan y suscripción",
        icono: "plan",
        permiso: "clinica.configurar",
      },
      {
        to: "/clinic",
        etiqueta: "Estado de Vetline Clinic",
        icono: "panel",
        modulo: "expediente",
        // Qué módulos están encendidos y cómo va la puesta en marcha:
        // es configuración, y la mira quien configura.
        permiso: "clinica.configurar",
      },
    ],
  },
];

/** La ruta legible de la barra superior: «Comercial › Inventario». */
function rutaLegible(pathname: string): string[] {
  for (const g of GRUPOS) {
    for (const o of g.opciones) {
      if (pathname === o.to || pathname.startsWith(o.to + "/")) {
        return g.titulo ? [g.titulo, o.etiqueta] : [o.etiqueta];
      }
    }
  }
  return [];
}

const CLAVE_GRUPOS = "vetline:menu-grupos";
const CLAVE_COLAPSADO = "vetline:menu-colapsado";

export function AppShell() {
  const {
    user,
    logout,
    esMedico,
    esAdminClinica,
    puede,
    modulos,
    pantallaInicio,
    elegirPantallaInicio,
    avisoSonoro,
    elegirAvisoSonoro,
  } = useAuth();
  const { tieneModulo } = useModulos();
  // LO ÚLTIMO QUE ABRIÓ, del mismo lugar que lo lee la paleta: una sola
  // lista de recientes, no dos que se desincronizan.
  const { recientes } = useRecientes(user?.userId ?? null);
  const { apariencia, colorDeModulo } = useApariencia();
  const { abierto, alternar, cerrar } = useMenuColapsable();
  // EL MISMO CONTADOR QUE EL ÍCONO DE LA BARRA: un solo sondeo para los
  // dos, así no pueden mostrar números distintos.
  const chatNoLeidos = useChatNoLeidos();
  const ubicacion = useLocation();

  // EL AUDIO SE DESBLOQUEA CON LA PRIMERA INTERACCION DEL USUARIO.
  //
  // No es una eleccion nuestra: Chrome y Safari prohiben que una pestaña
  // suene antes de que alguien la toque —una pestaña que suena sola es
  // publicidad— y no hay forma de saltearlo. Va acá, en el marco, porque
  // es el componente que envuelve todo y porque el aviso puede llegar
  // desde cualquier pantalla, no solo desde el chat.
  useEffect(() => engancharDesbloqueoDeAudio(), []);

  // El estado de los grupos y del modo colapsado se recuerda POR
  // USUARIO, que es lo que pide el prompt: quien trabaja en caja todo el
  // día no quiere volver a plegar «Inteligencia» cada mañana.
  const [plegados, setPlegados] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(CLAVE_GRUPOS) ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  const [colapsado, setColapsado] = useState<boolean>(() => {
    try {
      return localStorage.getItem(CLAVE_COLAPSADO) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(CLAVE_GRUPOS, JSON.stringify(plegados));
      localStorage.setItem(CLAVE_COLAPSADO, colapsado ? "1" : "0");
    } catch {
      /* sin localStorage, solo no se recuerda */
    }
  }, [plegados, colapsado]);

  const visibles = useMemo(
    () =>
      GRUPOS.map((g) => ({
        ...g,
        opciones: g.opciones.filter((o) => {
          if (o.modulo && !tieneModulo(o.modulo)) return false;
          if (o.permiso && !puede(o.permiso)) return false;
          if (o.permisoAlguno && !o.permisoAlguno.some((p) => puede(p))) return false;
          return true;
        }),
      })).filter((g) => g.opciones.length > 0),
    [tieneModulo, puede]
  );

  // El botón del asesor en la barra superior solo para quien lo puede
  // usar: un botón que da 403 es peor que no tenerlo.
  const puedeAsesor = puede("asesor.usar");

  const migas = rutaLegible(ubicacion.pathname);
  const anchoMenu = colapsado ? "w-16" : "w-64";

  return (
    <div className="flex min-h-screen bg-background">
      {abierto && <BackdropMenuMovil onClick={cerrar} />}

      {/* ------------------------------------------------- Menú lateral */}
      <aside
        className={[
          "fixed inset-y-0 left-0 z-40 flex flex-shrink-0 flex-col justify-between",
          "overflow-y-auto bg-primary text-sobre-primary transition-all duration-200",
          anchoMenu,
          abierto ? "translate-x-0" : "-translate-x-full",
          "md:static md:translate-x-0",
        ].join(" ")}
      >
        <div className={colapsado ? "p-3" : "p-5"}>
          {/* El logo y el nombre de la clínica. Sin logo cargado, un
              ícono con el color primario: nunca un hueco. */}
          <Link to="/inicio" className="flex items-center gap-3" onClick={cerrar}>
            {apariencia?.logoUrl ? (
              <img
                src={urlDeArchivo(apariencia.logoUrl) ?? ""}
                alt={apariencia.nombreClinica}
                className="h-9 w-9 flex-shrink-0 rounded-lg bg-surface object-contain p-0.5"
              />
            ) : (
              <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-sobre-primary/15">
                <Icono nombre="clinica" tamano={20} className="text-sobre-primary" />
              </span>
            )}
            {!colapsado && (
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold leading-tight">
                  {apariencia?.nombreClinica ?? "Vetline"}
                </span>
                <span className="block text-xs text-sobre-primary/75">Vetline</span>
              </span>
            )}
          </Link>

          <nav className="mt-6 flex flex-col gap-4" aria-label="Menú principal">
            {visibles.map((g) => {
              const plegado = plegados.includes(g.titulo) && !colapsado;
              return (
                <Fragment key={g.titulo || "inicio"}>
                <div>
                  {g.titulo && !colapsado && (
                    <button
                      type="button"
                      onClick={() =>
                        setPlegados((p) =>
                          p.includes(g.titulo) ? p.filter((x) => x !== g.titulo) : [...p, g.titulo]
                        )
                      }
                      className="flex w-full items-center justify-between px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-sobre-primary/75 hover:text-sobre-primary"
                      aria-expanded={!plegado}
                    >
                      {g.titulo}
                      <Icono nombre={plegado ? "chevron-abajo" : "chevron-arriba"} tamano={14} />
                    </button>
                  )}
                  {!plegado && (
                    <div className="mt-1 flex flex-col gap-0.5" onClick={cerrar}>
                      {g.opciones.map((o) =>
                        // LA OPCIÓN QUE ABRE UN PANEL en vez de navegar.
                        // Se dibuja igual que las demás a propósito: para
                        // quien usa el menú es una opción más, y que por
                        // dentro sea un panel es un detalle nuestro.
                        o.accion === "asesor" ? (
                          <button
                            key={o.to}
                            type="button"
                            onClick={() => abrirAsesor()}
                            title={colapsado ? o.etiqueta : undefined}
                            className={[
                              "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
                              colapsado ? "justify-center" : "",
                              "text-sobre-primary/80 hover:bg-sobre-primary/10 hover:text-sobre-primary",
                            ].join(" ")}
                          >
                            <Icono nombre={o.icono} tamano={20} className="flex-shrink-0" />
                            {!colapsado && <span className="truncate">{o.etiqueta}</span>}
                          </button>
                        ) : (
                          <NavLink
                            key={o.to}
                            to={o.to}
                            title={colapsado ? o.etiqueta : undefined}
                            className={({ isActive }) =>
                              [
                                "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
                                colapsado ? "justify-center" : "",
                                isActive
                                  ? "bg-sobre-primary/15 text-sobre-primary"
                                  : "text-sobre-primary/80 hover:bg-sobre-primary/10 hover:text-sobre-primary",
                              ].join(" ")
                            }
                          >
                            <Icono nombre={o.icono} tamano={20} className="flex-shrink-0" />
                            {!colapsado && <span className="truncate">{o.etiqueta}</span>}
                            {/* EL TOTAL DE NO LEÍDOS DEL CHAT, EN ROJO
                                (pedido del 2026-11-30). Es el mismo
                                número del ícono de la barra superior:
                                los dos salen de `useChatNoLeidos`, de un
                                solo sondeo, así que no pueden decir
                                cosas distintas. Colapsada la barra, el
                                círculo igual se ve. */}
                            {o.contador === "chatNoLeidos" && chatNoLeidos.total > 0 && (
                              <span
                                className={[
                                  "ml-auto inline-flex min-w-5 items-center justify-center",
                                  "rounded-full px-1.5 text-[11px] font-bold leading-5",
                                  chatNoLeidos.menciones > 0 || chatNoLeidos.avisos > 0
                                    ? "bg-warning text-text-primary"
                                    : "bg-error text-white",
                                ].join(" ")}
                              >
                                {chatNoLeidos.total > 99 ? "99+" : chatNoLeidos.total}
                              </span>
                            )}
                          </NavLink>
                        )
                      )}
                    </div>
                  )}
                </div>
                {/* RECIENTES, ENTRE «CHAT DEL EQUIPO» Y «CLÍNICA». El
                    primer grupo es el que no tiene título (Inicio y el
                    chat), así que acá es exactamente donde lo pidió
                    Miguel. Colapsada la barra no se dibuja: con 56 px de
                    ancho no hay dónde poner un nombre. */}
                {g.titulo === "" && !colapsado && (
                  <FichasRecientes
                    recientes={recientes}
                    plegado={plegados.includes("Recientes")}
                    alternar={() =>
                      setPlegados((p) =>
                        p.includes("Recientes")
                          ? p.filter((x) => x !== "Recientes")
                          : [...p, "Recientes"]
                      )
                    }
                    onNavegar={cerrar}
                  />
                )}
                </Fragment>
              );
            })}

          </nav>
        </div>

        <div className={["border-t border-sobre-primary/10", colapsado ? "p-3" : "p-5"].join(" ")}>
          {!colapsado && (
            <>
              {/* `AuthUser` no trae el nombre: el token lleva el id, el
                  rol y la zona horaria. Se muestra el rol, que es lo que
                  esta disponible sin una llamada mas; el nombre completo
                  vive en la pantalla de la clinica. */}
              <p className="truncate text-sm font-semibold">
                {esAdminClinica && esMedico
                  ? "Administracion y medicina"
                  : esAdminClinica
                    ? "Administracion de la clínica"
                    : "Medicina"}
              </p>
              <p className="text-xs text-sobre-primary/75">Sesión activa</p>

              {/* LA PANTALLA DE ENTRADA, elegida por el usuario (prompt
                  01c). Va acá, en su bloque, y no en una pantalla de
                  preferencias: es una sola decisión y abrir una pantalla
                  entera para una decisión es como no tenerla.

                  «La que corresponda» no es un valor más de la lista: es
                  volver a que la decida el sistema, que es lo correcto
                  el día que la clínica habilita caja y aparece Inicio. */}
              <label className="mt-3 block text-xs text-sobre-primary/75" htmlFor="pantalla-entrada">
                Al entrar, ir a
              </label>
              {/* SELECTOR-CRUDO-JUSTIFICADO: ocho pantallas como maximo
                  —las que la persona tiene habilitadas—, y va sobre el
                  panel del color de la clinica, con `text-sobre-primary`
                  en el campo y en cada opcion. `<Select>` dibuja sobre
                  `bg-background`: aca el texto quedaria blanco sobre
                  blanco. */}
              <select
                id="pantalla-entrada"
                value={pantallaInicio ?? ""}
                onChange={(e) => void elegirPantallaInicio(e.target.value || null)}
                className="mt-1 min-h-11 w-full rounded-lg border border-sobre-primary/20 bg-sobre-primary/10 px-2 text-sm text-sobre-primary"
              >
                <option value="" className="text-text-primary">
                  La que corresponda
                </option>
                {pantallasDisponibles({ esMedico, esAdminClinica, modulos }).map((p) => (
                  <option key={p.ruta} value={p.ruta} className="text-text-primary">
                    {p.etiqueta}
                  </option>
                ))}
              </select>

              {/* EL AVISO SONORO DEL CHAT (prompt 18, pedido del
                  2026-11-30). Va acá por lo mismo que la pantalla de
                  entrada: es la preferencia de ESTA persona, y este es
                  el único lugar del sistema donde viven sus
                  preferencias. No hay pantalla de perfil, y crear una
                  para dos selectores sería más pantalla que preferencia.

                  TRES OPCIONES Y NO UNA CASILLA: en una clínica con el
                  chat activo, un bip por mensaje se vuelve ruido y la
                  persona termina apagándolo todo —y ahí deja de llegar
                  lo urgente—. «Solo cuando me nombran» es la opción que
                  hace que el aviso sobreviva al primer día. */}
              <label className="mt-3 block text-xs text-sobre-primary/75" htmlFor="aviso-sonoro">
                Avisarme con un sonido
              </label>
              {/* SELECTOR-CRUDO-JUSTIFICADO: tres opciones fijas, y el
                  mismo panel de color que el selector de arriba. */}
              <select
                id="aviso-sonoro"
                value={avisoSonoro}
                onChange={(e) => void elegirAvisoSonoro(e.target.value as typeof avisoSonoro)}
                className="mt-1 min-h-11 w-full rounded-lg border border-sobre-primary/20 bg-sobre-primary/10 px-2 text-sm text-sobre-primary"
              >
                <option value="menciones" className="text-text-primary">
                  Solo cuando me nombran
                </option>
                <option value="todos" className="text-text-primary">
                  En cada mensaje nuevo
                </option>
                <option value="ninguno" className="text-text-primary">
                  Nunca
                </option>
              </select>
              <p className="mt-1 text-xs text-sobre-primary/60">
                No suena la conversación que tenga abierta, ni una que haya silenciado.
              </p>

              {/* MI CALENDARIO (prompt 05, §3). Acá y no en el menú de
                  módulos porque no es una pantalla de la clínica: es de
                  esta persona, como las dos preferencias de arriba. Lo
                  que no cabía en un `select` es el flujo de autorizar
                  una cuenta de otro sistema, así que es un enlace. */}
              <Link
                to="/mi-perfil/calendario"
                className="mt-3 flex min-h-11 items-center gap-2 rounded-lg bg-sobre-primary/10 px-3 text-sm font-medium hover:bg-sobre-primary/20"
              >
                <Icono nombre="cita" tamano={16} />
                Mi calendario
              </Link>

              {/* CAMBIAR CONTRASEÑA (D-013). Mismo criterio que «Mi
                  calendario»: es de esta persona, no de la clínica. Y va
                  acá —no en Administración— porque Administración es
                  donde un administrador cambia las de OTROS, y esto lo
                  usa cualquiera: recepción, caja, farmacia, el contador.
                  Sin este enlace la pantalla no existiría (§12 de la
                  guía: a una pantalla a la que no se llega es igual que
                  no tenerla). */}
              <Link
                to="/mi-perfil/contrasena"
                className="mt-2 flex min-h-11 items-center gap-2 rounded-lg bg-sobre-primary/10 px-3 text-sm font-medium hover:bg-sobre-primary/20"
              >
                <Icono nombre="ajustes" tamano={16} />
                Cambiar contraseña
              </Link>
            </>
          )}
          <div className={["mt-3 flex items-center gap-2", colapsado ? "flex-col" : ""].join(" ")}>
            <button
              type="button"
              onClick={logout}
              // Con el menu colapsado este boton queda solo con el
              // icono, asi que el nombre accesible va siempre: ponerlo
              // solo cuando esta colapsado seria un nombre que aparece
              // y desaparece.
              aria-label="Cerrar sesión"
              className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-sobre-primary/10 px-3 text-sm font-medium hover:bg-sobre-primary/20"
            >
              <Icono nombre="salir" tamano={16} />
              {!colapsado && "Cerrar sesión"}
            </button>
            {/* El modo de solo íconos. En pantalla angosta no tiene
                sentido: ahí el menú es un cajón. */}
            <button
              type="button"
              onClick={() => setColapsado((c) => !c)}
              aria-label={colapsado ? "Expandir el menú" : "Colapsar el menú"}
              className="hidden min-h-11 items-center rounded-lg bg-sobre-primary/10 px-2 hover:bg-sobre-primary/20 md:flex"
            >
              <Icono
                nombre={colapsado ? "chevron-derecha" : "chevron-izquierda"}
                tamano={16}
              />
            </button>
          </div>
        </div>
      </aside>

      {/* ------------------------------------------------ Contenido */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-black/5 bg-surface px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={alternar}
            aria-label="Abrir el menú"
            className="-ml-1 flex min-h-11 items-center rounded-lg px-2 text-text-muted hover:bg-black/5 md:hidden"
          >
            <Icono nombre="menu" tamano={20} />
          </button>

          {/* La ruta de la pantalla. No es un «volver»: es dónde estoy. */}
          <nav aria-label="Ubicación" className="min-w-0 flex-1">
            <ol className="flex items-center gap-1.5 text-sm">
              {migas.map((m, i) => (
                <li key={m} className="flex items-center gap-1.5">
                  {i > 0 && <span className="text-text-muted">›</span>}
                  <span
                    className={
                      i === migas.length - 1
                        ? "truncate font-semibold text-text-primary"
                        : "truncate text-text-muted"
                    }
                  >
                    {m}
                  </span>
                </li>
              ))}
            </ol>
          </nav>

          {/* El buscador de la paleta que ya existe. Acá solo se anuncia:
              el componente vive una sola vez, arriba del router. */}
          <button
            type="button"
            onClick={() =>
              window.dispatchEvent(
                new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true })
              )
            }
            className="hidden min-h-11 items-center gap-2 rounded-lg border border-black/10 px-3 text-sm text-text-muted hover:bg-black/5 sm:flex"
          >
            <Icono nombre="buscar" tamano={16} />
            Buscar
            <kbd className="rounded border border-black/10 bg-background px-1.5 text-xs">Ctrl K</kbd>
          </button>

          {/* EL ASESOR DE GESTIÓN (16b), con su atajo escrito al lado:
              así la tecla `d` se aprende usando el botón, en vez de
              quedar en el manual. */}
          {puedeAsesor && (
            <button
              type="button"
              onClick={() => abrirAsesor()}
              className="hidden min-h-11 items-center gap-2 rounded-lg border border-black/10 px-3 text-sm text-text-muted hover:bg-black/5 sm:flex"
            >
              <Icono nombre="agente" tamano={16} />
              Asesor
              <kbd className="rounded border border-black/10 bg-background px-1.5 text-xs">D</kbd>
            </button>
          )}

          {/* EL CHAT DEL EQUIPO (prompt 18, §3), al lado de la campana y
              NO dentro de ella: son dos cosas distintas. La campana es
              lo que el sistema le avisa; el chat es lo que le dice una
              persona, y se contesta. */}
          <IconoChat />

          {/* UNA SOLA CAMPANA. Antes Casos mostraba dos: una del layout y
              otra de la pantalla. */}
          <NotificacionesPersonalesBell />
        </header>

        {/* LAS BARRAS TAMBIEN SE CORREN: con el panel abierto, el
            aviso de «verifique su correo» quedaba cortado por la mitad,
            igual que el contenido. */}
        <div style={{ paddingRight: "var(--panel-lateral, 0px)" }}>
          <BarraVerificacionCorreo />
          <BarraVentanaPurga />
        </div>

        {/* EL PANEL LATERAL NO TAPA EL CONTENIDO (urgente del
            2026-12-01, punto 6). Con el asesor abierto a un tercio, el
            panel se montaba ENCIMA y cortaba el subtitulo del grafico,
            la leyenda y la tabla: justo lo que uno esta tratando de que
            le expliquen.

            `--panel-lateral` la publica `PanelLateral` cuando el panel
            empuja —el asesor a un tercio— y vale 0 el resto del tiempo.
            En modo expandido NO empuja: ahi se quiere cubrir. */}
        <main
          id="contenido-principal"
          className="min-w-0 flex-1 p-4 transition-[padding] duration-200 sm:p-6"
          style={{ paddingRight: "max(1rem, var(--panel-lateral, 0px))" }}
        >
          {/* AL CAMBIAR DE PANTALLA SE EMPIEZA DE ARRIBA. Va dentro del
              marco y no en cada pantalla: el defecto del tiquete de caja
              —«parece en blanco»— era el desplazamiento heredado de la
              pantalla anterior, y pasaba en TODAS las navegaciones. */}
          <VolverArriba />
          {/* EL MARCO SOBREVIVE A LA PANTALLA (defecto del 2026-11-27).
              Si la pantalla explota, el menú y la navegación siguen en
              pie y se puede ir a otra parte, en vez de quedar con la
              página en blanco. La `key` es la ruta: al navegar, el
              límite se rearma solo. */}
          <LimiteDeError key={ubicacion.pathname} ambito="esta pantalla">
            <Outlet />
          </LimiteDeError>
        </main>
      </div>
    </div>
  );
}

/** El color del ícono de un módulo, para que lo use `PageHeader`. */
export function useColorDeModulo(modulo: string): string {
  const { colorDeModulo } = useApariencia();
  return colorDeModulo(modulo);
}
