import { Fragment, useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { BackdropMenuMovil } from "./BackdropMenuMovil";
import { MenuDeUsuario } from "./MenuDeUsuario";
import { ORDEN_DE_GRUPOS, grupoDeLaRuta } from "./menuLateral";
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
      {
        // LAS CONSULTAS POR COMPLETAR (D-042). Va en Clínica y no en
        // Administración: lo que hay que terminar es contenido clínico, y
        // quien lo termina es quien atiende.
        to: "/admin/consultas-por-completar",
        etiqueta: "Consultas por completar",
        icono: "clinico",
        permiso: "expediente.ver",
      },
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
        // LAS CUENTAS DE CLIENTES, EN EL MENÚ (pedido de Miguel del
        // 15/12).
        //
        // Estaba solo en la barra de secciones de Caja, así que para
        // mirar lo que un cliente debe había que entrar a Caja primero.
        // No es trabajo «de caja»: es una consulta sobre un cliente, y se
        // hace sin abrir ningún turno.
        //
        // MISMO PERMISO Y MISMO MÓDULO QUE CAJA, que es lo que la protege
        // hoy: `caja.ver` --«ver la caja y sus movimientos»-- lo tienen el
        // médico y el administrador de clínica, y son exactamente los dos
        // roles que hoy llegan a la pantalla desde la barra. Inventarle un
        // permiso propio acá habría dejado la entrada del menú y la
        // pestaña de la barra con criterios distintos: dos puertas a la
        // misma pantalla que un día no coinciden.
        to: "/ventas/cuenta-corriente",
        etiqueta: "Cuentas de clientes",
        icono: "propietario",
        modulo: "ventas",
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
        // EL MÓDULO ES `inventario` Y NO `facturacion` --defecto 3 del
        // 20/12--. Medicavet tiene la facturación electrónica apagada hasta
        // enero, así que esta entrada no le aparecía: la clínica no tenía
        // por dónde registrar lo que le compra a sus proveedores. Recibir
        // facturas no es emitirlas, y el backend ya dejó esta familia de
        // rutas fuera de esa puerta.
        modulo: "inventario",
        permiso: "inventario.ver",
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
          // El medico entra por los catalogos CLINICOS (migracion 301).
          "catalogos.clinicos.editar",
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
        // Lo que VA A SALIR, al lado de lo que ya salió. Va con su
        // propia entrada y no escondido dentro de la otra pantalla
        // porque es la tarea del arranque: la clínica la abre para
        // aprobar la lista antes de encender los recordatorios.
        to: "/admin/lo-que-se-enviaria",
        etiqueta: "Lo que se enviaría",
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

/**
 * La ruta legible de la barra superior: «Ventas › Inventario».
 *
 * EL NOMBRE DEL GRUPO SALE DE LA MISMA TABLA QUE EL MENÚ (17/12). Esto
 * leía el `titulo` del arreglo `GRUPOS`, que es la agrupación VIEJA
 * --«Comercial», «Inteligencia»--, mientras el menú lateral se dibuja
 * con la reagrupación del 10/12 (`menuLateral.ts`: «Ventas»,
 * «Análisis», «Clientes»). Resultado: la barra de arriba decía
 * «Comercial › Caja» y en el menú no existía ninguna sección con ese
 * nombre; quien buscaba «Comercial» a la izquierda no lo encontraba.
 *
 * Es el defecto de siempre --un dato en dos lugares-- y se arregla igual
 * que siempre: una sola fuente. `grupoDeLaRuta` es la misma función que
 * usa el menú para decidir en qué sección va cada opción.
 */
function rutaLegible(pathname: string): string[] {
  for (const g of GRUPOS) {
    for (const o of g.opciones) {
      if (pathname === o.to || pathname.startsWith(o.to + "/")) {
        const titulo = grupoDeLaRuta(o.to, g.titulo);
        return titulo ? [titulo, o.etiqueta] : [o.etiqueta];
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

  // LOS GRUPOS NUEVOS, armados de la tabla de `menuLateral.ts`.
  //
  // Las opciones no se movieron de lugar en este archivo: cada una
  // conserva su permiso, su módulo y su contador donde siempre
  // estuvieron, y lo único que cambia es en qué grupo cae. Mover
  // veintiocho bloques para no cambiar ninguno de sus datos es mucha
  // superficie para equivocarse justo en un permiso, que es el error
  // que deja una opción visible para quien no puede usarla.
  //
  // El filtro de visibilidad es el mismo de antes y corre ANTES de
  // agrupar, así que un grupo que se queda sin opciones no se dibuja.
  const visibles = useMemo(() => {
    const puedeVerla = (o: Opcion): boolean => {
      if (o.modulo && !tieneModulo(o.modulo)) return false;
      if (o.permiso && !puede(o.permiso)) return false;
      if (o.permisoAlguno && !o.permisoAlguno.some((x: string) => puede(x))) return false;
      return true;
    };
    const porGrupo = new Map<string, Opcion[]>();
    for (const g of GRUPOS) {
      for (const o of g.opciones) {
        if (!puedeVerla(o)) continue;
        const destino = grupoDeLaRuta(o.to, g.titulo);
        const lista = porGrupo.get(destino);
        if (lista) lista.push(o);
        else porGrupo.set(destino, [o]);
      }
    }
    return ORDEN_DE_GRUPOS.map((titulo) => ({
      titulo: titulo as string,
      opciones: porGrupo.get(titulo) ?? [],
    })).filter((g) => g.opciones.length > 0);
  }, [tieneModulo, puede]);

  // El botón del asesor en la barra superior solo para quien lo puede
  // usar: un botón que da 403 es peor que no tenerlo.
  const puedeAsesor = puede("asesor.usar");

  const migas = rutaLegible(ubicacion.pathname);
  const anchoMenu = colapsado ? "w-16" : "w-64";

  return (
    <div className="flex min-h-screen bg-background">
      {abierto && <BackdropMenuMovil onClick={cerrar} />}

      {/* ------------------------------------------------- Menú lateral */}
      {/* EL MENÚ NO SE ESTIRA CON EL CONTENIDO.
          Antes era `md:static` dentro de un `flex min-h-screen`: en una
          pantalla larga como Reportes, el `aside` crecía hasta el alto
          de la página y «Cerrar sesión» quedaba al final de todo, a
          varios scrolls de distancia.
          Ahora mide exactamente la pantalla (`h-screen`) y se queda
          pegado arriba (`md:sticky md:top-0`). Lo que no cabe se
          desplaza ADENTRO del menú, no arrastrando la página. */}
      <aside
        className={[
          "fixed inset-y-0 left-0 z-40 flex h-screen flex-shrink-0 flex-col",
          "bg-primary text-sobre-primary transition-all duration-200",
          anchoMenu,
          abierto ? "translate-x-0" : "-translate-x-full",
          "md:sticky md:top-0 md:translate-x-0",
        ].join(" ")}
      >
        {/* EL ENCABEZADO, FUERA DEL BLOQUE QUE SE DESPLAZA: con
            Recientes lleno y los siete grupos abiertos, el logo y el
            nombre de la clínica siguen arriba. */}
        <div className={colapsado ? "px-3 pt-3" : "px-5 pt-5"}>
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

        </div>

        {/* LO QUE NO CABE SE DESPLAZA ACÁ ADENTRO, no arrastrando la
            página. Es la diferencia entre «el menú es largo» y «el menú
            empuja Cerrar sesión fuera de la vista». */}
        <nav
          className={[
            "flex flex-1 flex-col gap-4 overflow-y-auto",
            colapsado ? "px-3 pb-3 pt-4" : "px-5 pb-5 pt-6",
          ].join(" ")}
          aria-label="Menú principal"
        >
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

        {/* EL PIE DEL MENÚ: SOLO EL COLAPSAR.
            Tenía el rol, dos selectores de preferencias, dos enlaces y
            «Cerrar sesión». Todo eso se mudó al menú de usuario de
            arriba a la derecha: salir del sistema no puede pedir bajar
            hasta el final de siete grupos y de Recientes. */}
        <div className={["border-t border-sobre-primary/10", colapsado ? "p-3" : "p-5"].join(" ")}>
          <div className="flex items-center justify-end gap-2">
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

          {/* La ruta de la pantalla. No es un «volver»: es dónde estoy.
              `min-w-0` EN CADA NIVEL, no solo en el `nav`. Un elemento
              flex no baja de su contenido salvo que se le diga, así que
              con el `min-w-0` únicamente arriba, el `truncate` de adentro
              no recorta nada: la lista crece, se sale del `nav` y se
              monta sobre el botón «Buscar». Pasó con
              «Clínica › Consultas por completar». */}
          <nav aria-label="Ubicación" className="min-w-0 flex-1 overflow-hidden">
            <ol className="flex min-w-0 items-center gap-1.5 text-sm">
              {migas.map((m, i) => (
                <li key={m} className="flex min-w-0 items-center gap-1.5">
                  {/* El separador NO se encoge: si se achica, dos migas
                      quedan pegadas y se leen como una sola palabra. */}
                  {i > 0 && <span className="shrink-0 text-text-muted">›</span>}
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
            className="hidden min-h-11 shrink-0 items-center gap-2 rounded-lg border border-black/10 px-3 text-sm text-text-muted hover:bg-black/5 sm:flex"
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
              className="hidden min-h-11 shrink-0 items-center gap-2 rounded-lg border border-black/10 px-3 text-sm text-text-muted hover:bg-black/5 sm:flex"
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

          {/* EL MENÚ DE USUARIO, al lado de la campana. */}
          <MenuDeUsuario />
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
