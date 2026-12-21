import { NombreIcono } from "../components/ui/Icono";
import { Rol } from "../hooks/useAuth";

// ---------------------------------------------------------------------
// REGISTRO ÚNICO de acciones y atajos.
//
// Lo leen la paleta de comandos (Ctrl/Cmd+K) y la ayuda de atajos (`?`).
// No hay dos listas: el prompt lo pide explícitamente, y el motivo es
// concreto — una ayuda que anuncia un atajo que ya no existe es peor que
// no tener ayuda, y eso pasa el día que alguien agrega un atajo en el
// manejador de teclado y se olvida del cartel.
//
// POR QUÉ LOS ATAJOS SON SECUENCIAS CON PREFIJO `g` y no letras sueltas
// ni combinaciones con Ctrl:
//   - Con Ctrl/Cmd se choca con el navegador (Ctrl+N ventana nueva,
//     Ctrl+T pestaña, Ctrl+L barra de direcciones, Ctrl+P imprimir).
//     Esos no se pueden interceptar de forma confiable y, cuando se
//     puede, romper Ctrl+L enoja con razón.
//   - Una letra sola se dispara sin querer: basta que el foco esté en el
//     cuerpo del documento.
//   - `g` + letra ("go to") es la convención de GitHub y Linear: no
//     colisiona con nada del navegador y necesita intención.
//
// Y NINGÚN atajo se dispara mientras se escribe: eso lo garantiza
// `esCampoDeTexto()` más abajo, en un solo lugar.
// ---------------------------------------------------------------------

export interface Comando {
  id: string;
  titulo: string;
  /** Para que la paleta encuentre "nuevo paciente" buscando "alta" o "mascota". */
  sinonimos?: string[];
  icono: NombreIcono;
  /** Agrupa en la paleta y en la ayuda. */
  grupo: "Ir a" | "Crear" | "Ayuda";
  /** Ruta a la que navega. */
  a: string;
  /** Segunda tecla de la secuencia `g` + tecla. Sin esto, el comando solo vive en la paleta. */
  atajo?: string;
  /**
   * Quién lo ve. Se compara contra TODOS los roles de la sesión
   * (`misRoles`), no contra `rol`: una persona admin + médico tiene que
   * ver los comandos de los dos.
   */
  roles: Rol[];
}

const CLINICA: Rol[] = ["medico", "admin_clinica"];

/** El `a` del comando que abre el panel de ayuda en vez de navegar. */
export const RUTA_PREGUNTAR = "#preguntar";
/** El panel del ASESOR DE GESTIÓN (16b). Tampoco navega: abre el panel. */
export const RUTA_ASESOR = "#asesor";
/**
 * EL MANUAL DE USUARIO COMPLETO. Tampoco es una ruta: se baja con el
 * token y se abre en otra pestaña, como los PDF del expediente.
 */
export const RUTA_MANUAL = "#manual";

export const COMANDOS: Comando[] = [
  // --- Ir a ---
  {
    id: "ir-pacientes",
    titulo: "Pacientes",
    sinonimos: ["mascotas", "fichero", "expedientes"],
    icono: "paciente",
    grupo: "Ir a",
    a: "/pacientes",
    atajo: "p",
    roles: CLINICA,
  },
  {
    id: "ir-agenda",
    titulo: "Agenda",
    sinonimos: ["citas", "calendario", "turnos"],
    icono: "cita",
    grupo: "Ir a",
    a: "/agenda",
    atajo: "a",
    roles: CLINICA,
  },
  {
    id: "ir-propietarios",
    titulo: "Propietarios",
    sinonimos: ["clientes", "tutores", "duenos"],
    icono: "propietario",
    grupo: "Ir a",
    a: "/admin/propietarios",
    atajo: "t",
    roles: ["admin_clinica"],
  },
  {
    id: "ir-casos",
    titulo: "Casos",
    sinonimos: ["consultas", "episodios"],
    icono: "medico",
    grupo: "Ir a",
    a: "/admin/casos",
    atajo: "c",
    roles: ["admin_clinica"],
  },
  {
    id: "ir-workspace",
    titulo: "Área de trabajo",
    sinonimos: ["agentes", "chat clínico", "ia"],
    icono: "panel",
    grupo: "Ir a",
    a: "/workspace",
    atajo: "w",
    roles: ["medico"],
  },
  {
    id: "ir-centro-comando",
    titulo: "Centro de Comando",
    sinonimos: ["sala de espera", "día de hoy"],
    icono: "panel",
    grupo: "Ir a",
    a: "/agenda/centro-comando",
    roles: CLINICA,
  },
  {
    id: "ir-lista-espera",
    titulo: "Lista de Espera",
    icono: "hora",
    grupo: "Ir a",
    a: "/agenda/lista-espera",
    roles: CLINICA,
  },
  {
    id: "ir-medicos",
    titulo: "Médicos",
    sinonimos: ["veterinarios", "equipo"],
    icono: "personas",
    grupo: "Ir a",
    a: "/admin/medicos",
    roles: ["admin_clinica"],
  },
  {
    id: "ir-clinica",
    titulo: "Datos de la clínica",
    sinonimos: ["configuracion", "ajustes"],
    icono: "ajustes",
    grupo: "Ir a",
    a: "/admin/clinica",
    roles: ["admin_clinica"],
  },
  {
    id: "ir-caja",
    titulo: "Caja",
    sinonimos: ["cobrar", "venta", "arqueo", "cierre de caja", "mostrador"],
    icono: "comprobante",
    grupo: "Ir a",
    a: "/ventas",
    roles: CLINICA,
  },
  {
    id: "cobrar",
    titulo: "Cobrar",
    sinonimos: ["nueva venta", "vender", "cobro"],
    icono: "comprobante",
    grupo: "Crear",
    a: "/ventas/cobro",
    roles: CLINICA,
  },
  {
    id: "ir-cuenta-corriente",
    titulo: "Cuenta corriente del cliente",
    sinonimos: ["credito", "abono", "anticipo", "saldo", "por cobrar"],
    icono: "propietario",
    grupo: "Ir a",
    a: "/ventas/cuenta-corriente",
    roles: CLINICA,
  },
  {
    id: "ir-encargos",
    titulo: "Encargos",
    sinonimos: ["pedido especial", "alimento encargado"],
    icono: "producto",
    grupo: "Ir a",
    a: "/ventas/encargos",
    roles: CLINICA,
  },
  {
    id: "ir-aprobaciones",
    titulo: "Aprobaciones",
    sinonimos: ["anulacion", "devolucion", "autorizar", "pendientes"],
    icono: "aviso",
    grupo: "Ir a",
    a: "/ventas/aprobaciones",
    roles: CLINICA,
  },
  {
    id: "ir-reportes-ventas",
    titulo: "Reportes de ventas",
    sinonimos: ["ventas por cajero", "arqueos", "cuentas por cobrar"],
    icono: "panel",
    grupo: "Ir a",
    a: "/ventas/reportes",
    roles: CLINICA,
  },
  {
    id: "ir-inventario",
    titulo: "Inventario",
    sinonimos: ["catalogo", "productos", "stock", "existencias", "farmacia", "bodega"],
    icono: "producto",
    grupo: "Ir a",
    a: "/inventario",
    roles: CLINICA,
  },
  {
    id: "ir-inventario-alertas",
    titulo: "Alertas de inventario",
    sinonimos: ["bajo mínimo", "por vencer", "vencidos", "reorden"],
    icono: "aviso",
    grupo: "Ir a",
    a: "/inventario/alertas",
    roles: CLINICA,
  },
  {
    id: "ir-inventario-compras",
    titulo: "Compras",
    sinonimos: ["ordenes de compra", "proveedores", "pedir", "recepcion"],
    icono: "producto",
    grupo: "Ir a",
    a: "/inventario/compras",
    roles: CLINICA,
  },
  {
    id: "ir-inventario-servicios",
    titulo: "Servicios e insumos",
    sinonimos: ["receta de insumos", "costo de servicio"],
    icono: "producto",
    grupo: "Ir a",
    a: "/inventario/servicios",
    roles: CLINICA,
  },
  {
    id: "nuevo-producto",
    titulo: "Nuevo producto",
    sinonimos: ["cargar producto", "alta de producto", "presentacion"],
    icono: "agregar",
    grupo: "Crear",
    a: "/inventario/productos/nuevo",
    roles: CLINICA,
  },
  {
    id: "venta-mostrador",
    titulo: "Venta de mostrador",
    sinonimos: ["vender", "salida de inventario", "mostrador"],
    icono: "producto",
    grupo: "Crear",
    a: "/inventario/venta-mostrador",
    roles: CLINICA,
  },
  {
    id: "movimiento-inventario",
    titulo: "Movimiento de inventario",
    sinonimos: ["merma", "ajuste", "traslado", "consumo interno"],
    icono: "producto",
    grupo: "Crear",
    a: "/inventario/movimientos",
    roles: CLINICA,
  },
  {
    id: "conteo-fisico",
    titulo: "Conteo físico",
    sinonimos: ["inventariar", "contar", "cuadrar inventario"],
    icono: "producto",
    grupo: "Crear",
    a: "/inventario/conteos",
    roles: CLINICA,
  },
  {
    id: "ir-facturacion",
    titulo: "Facturación electrónica",
    sinonimos: ["facturas", "comprobantes", "hacienda", "tiquete", "nota de crédito"],
    icono: "comprobante",
    grupo: "Ir a",
    a: "/facturacion",
    roles: CLINICA,
  },
  {
    // PLANTILLAS DEL EXAMEN POR SISTEMAS (D-041). Se busca por lo que la
    // persona tiene en la cabeza --«examen por sistemas»--, no solo por
    // el nombre de la pantalla.
    id: "ir-plantillas-atencion",
    titulo: "Plantillas de atención",
    sinonimos: [
      "plantillas",
      "examen por sistemas",
      "sistemas del examen",
      "tipos de atención",
      "motivos de consulta",
    ],
    icono: "clinica",
    grupo: "Ir a",
    a: "/administracion?tab=plantillas",
    roles: CLINICA,
  },
  {
    id: "ir-facturacion-recibidos",
    titulo: "Comprobantes recibidos",
    sinonimos: ["facturas de proveedores", "mensaje receptor", "compras"],
    icono: "recibidos",
    grupo: "Ir a",
    a: "/facturacion/recibidos",
    roles: CLINICA,
  },
  // --- Crear ---
  //
  // Van a la pantalla que tiene el formulario, no a un modal abierto por
  // la paleta: el alta de un paciente necesita elegir propietario
  // primero, y reproducir ese flujo dentro de la paleta sería una
  // segunda implementación del mismo wizard.
  {
    id: "nueva-cita",
    titulo: "Nueva cita",
    sinonimos: ["agendar", "turno nuevo", "reservar"],
    icono: "agregar",
    grupo: "Crear",
    a: "/agenda/calendario?nueva=1",
    atajo: "n",
    roles: CLINICA,
  },
  {
    id: "nuevo-comprobante",
    titulo: "Emitir un comprobante",
    sinonimos: ["facturar", "nueva factura", "nuevo tiquete"],
    icono: "comprobante",
    grupo: "Crear",
    a: "/facturacion/emitir",
    roles: CLINICA,
  },
  {
    id: "nuevo-paciente",
    titulo: "Nuevo paciente",
    sinonimos: ["alta de mascota", "registrar animal"],
    icono: "paciente",
    grupo: "Crear",
    a: "/pacientes?nuevo=1",
    roles: CLINICA,
  },
  // PREGUNTAR CÓMO SE USA (prompt 16a). No navega: abre el panel de
  // ayuda, y por eso su `a` es un ancla y no una ruta. La paleta lo
  // reconoce por `RUTA_PREGUNTAR`.
  // EL ASESOR DE GESTIÓN (prompt 16b). Es la otra mitad de «preguntar»:
  // la ayuda contesta cómo se usa el sistema, el asesor contesta cómo va
  // la clínica. Dos comandos y no uno, porque son dos preguntas y
  // mezclarlas haría que la respuesta nunca sea la que se esperaba.
  {
    id: "asesor",
    titulo: "Asesor de gestión…",
    sinonimos: [
      "como va la clínica",
      "rentabilidad",
      "margen",
      "que pedir",
      "clientes que no vuelven",
      "simulador",
      "que pasa si",
    ],
    icono: "agente",
    grupo: "Ayuda",
    a: RUTA_ASESOR,
    atajo: "d",
    roles: CLINICA,
  },
  // EL MANUAL COMPLETO. «Preguntar…» contesta una duda puntual; esto
  // abre el libro entero, que es lo que alguien quiere cuando está
  // aprendiendo el sistema y no cuando está trabado en una pantalla.
  {
    id: "manual",
    titulo: "Manual de usuario",
    sinonimos: ["manual", "guia", "documentacion", "instrucciones", "libro", "ayuda completa"],
    icono: "info",
    grupo: "Ayuda",
    a: RUTA_MANUAL,
    atajo: undefined,
    roles: CLINICA,
  },
  {
    id: "preguntar",
    titulo: "Preguntar…",
    sinonimos: ["ayuda", "como se hace", "duda", "manual", "no sé cómo"],
    icono: "info",
    grupo: "Ayuda",
    a: RUTA_PREGUNTAR,
    atajo: undefined,
    roles: CLINICA,
  },
];

/** Los comandos que esta sesión puede ver, según TODOS sus roles. */
export function comandosParaRoles(roles: Rol[]): Comando[] {
  return COMANDOS.filter((c) => c.roles.some((r) => roles.includes(r)));
}

/** La tecla que abre la paleta, para mostrarla en la ayuda y en los botones. */
export const ATAJO_PALETA = { tecla: "k", conModificador: true } as const;
export const ATAJO_AYUDA = { tecla: "?", conModificador: false } as const;

/**
 * El panel que RESPONDE preguntas de uso (prompt 16a).
 *
 * No es la ayuda de atajos de arriba, que es una lista de teclas. `a`
 * de ayuda, sin modificador y con la misma regla que `?`: no se dispara
 * mientras se escribe en un campo.
 */
export const ATAJO_PREGUNTAR = { tecla: "a", conModificador: false } as const;

/**
 * El panel del ASESOR DE GESTIÓN (prompt 16b).
 *
 * `d` de datos. Las letras libres son pocas —`p`, `a`, `t`, `c`, `w` y
 * `n` ya están tomadas por los comandos de navegación y de alta— y `d`
 * es la que se acuerda: «datos de mi clínica».
 */
export const ATAJO_ASESOR = { tecla: "d", conModificador: false } as const;

// ---------------------------------------------------------------------
// ABRIR EL ASESOR DESDE CUALQUIER PANTALLA — corrección del 2026-11-30.
//
// EL DEFECTO QUE ESTO CIERRA, y lo encontró Miguel leyendo la matriz de
// cobertura: el asesor solo se abría con la tecla `d` o escribiéndolo en
// la paleta. No había NINGÚN acceso visible —ni una opción de menú, ni un
// botón—, así que para quien no leyó el manual el asesor no existía. Un
// atajo de teclado no es una entrada: es un acelerador para quien ya
// sabe que la función está.
//
// Es un evento del navegador y no un estado compartido por el mismo
// motivo que el chat (`chatApi.abrirChat`): el panel vive en el marco y
// los botones que lo abren están en pantallas que no son sus hijas.
// ---------------------------------------------------------------------

export const EVENTO_ABRIR_ASESOR = "vetline:abrir-asesor";

export interface AbrirAsesorDetalle {
  /** El código de una pregunta del catálogo, para dejarla hecha. */
  pregunta?: string;
  /**
   * La clave de una sección explicada, para el ícono «¿Qué significa?»
   * (16b, §3): abre el panel con la explicación ya pedida, sin escribir
   * nada.
   */
  explicacion?: string;
}

export function abrirAsesor(detalle: AbrirAsesorDetalle = {}): void {
  window.dispatchEvent(new CustomEvent(EVENTO_ABRIR_ASESOR, { detail: detalle }));
}
export const PREFIJO_SECUENCIA = "g";

/**
 * ¿El foco está en algo donde la persona está escribiendo?
 *
 * Único lugar donde se decide, y lo consultan el manejador de atajos y
 * el de la paleta. Cubre input, textarea, select, cualquier cosa con
 * `contenteditable`, y el caso que se olvida siempre: un elemento con
 * `role="textbox"` (los combobox del sistema lo usan).
 */
export function esCampoDeTexto(objetivo: EventTarget | null): boolean {
  if (!(objetivo instanceof HTMLElement)) return false;
  const etiqueta = objetivo.tagName.toLowerCase();
  if (etiqueta === "input" || etiqueta === "textarea" || etiqueta === "select") return true;
  if (objetivo.isContentEditable) return true;
  return objetivo.getAttribute("role") === "textbox";
}

/**
 * Normaliza para comparar: minúsculas y sin acentos. Es el equivalente
 * en el cliente de lo que `inmutable_unaccent` hace en la base, para que
 * la búsqueda de PANTALLAS (que es local) se comporte igual que la de
 * pacientes y propietarios (que es del backend).
 */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/** Filtra comandos por texto, mirando también los sinónimos. */
export function filtrarComandos(comandos: Comando[], consulta: string): Comando[] {
  const q = normalizar(consulta);
  if (!q) return comandos;
  return comandos.filter((c) => {
    const heno = normalizar([c.titulo, c.grupo, ...(c.sinonimos ?? [])].join(" "));
    return heno.includes(q);
  });
}
