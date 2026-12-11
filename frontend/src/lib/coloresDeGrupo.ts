// ---------------------------------------------------------------------
// EL COLOR DE UN GRUPO — pedido del 10 de diciembre
// ---------------------------------------------------------------------
//
// «Un color por grupo» en Reportes, con los mismos colores que van a
// tener los grupos del menú lateral nuevo.
//
// EL PROBLEMA ERA QUE ESOS COLORES NO EXISTÍAN. La propuesta de menú
// aprobada (`docs/diseno/menu-lateral-relevamiento-y-propuesta.md`) fija
// siete grupos y sus nombres, y no menciona ni un color. Lo que SÍ
// existe desde el 01c es una paleta por módulo —siete tokens
// `--color-modulo-*`— que hasta hoy se usaba solo para el ícono del
// `PageHeader`.
//
// Así que este archivo no inventa una paleta: **declara el mapa** de
// grupo a token sobre la que ya hay, y es el único lugar donde ese mapa
// vive. Lo usan Reportes hoy y el menú nuevo cuando se construya. Dos
// mapas que hoy coinciden son dos mapas que un día no, y la divergencia
// no rompe nada visible: solo deja a la misma cosa de dos colores en dos
// pantallas.
//
// ---------------------------------------------------------------------
// LAS MEDIDAS, PORQUE «SE VE BIEN» NO ES UNA ESPECIFICACIÓN
// ---------------------------------------------------------------------
//
// Medido con los tokens reales de `index.css` (ver
// `scripts/verificar_color_por_grupo.mjs`, que los vuelve a leer y
// vuelve a medir, así que esto no se puede quedar viejo en silencio):
//
//   color sólido sobre blanco ............ 4.74 : 1  a  6.42 : 1
//   blanco sobre el color sólido ......... 4.74 : 1  a  6.42 : 1
//   texto `muted` sobre el tinte al  8 % .. 4.74 : 1 a 4.82 : 1   ← AA
//   texto `muted` sobre el tinte al 12 % .. 4.47 : 1 a 4.56 : 1   ← NO
//
// De ahí salen las tres decisiones:
//
//   · **el tinte de la tarjeta es 8 %**, no 12 ni 14. Al 12 % la
//     descripción en `text-muted` baja de 4.5:1 y deja de cumplir AA.
//     El 14 % de `KpiCard` funciona allá porque allá el título va en
//     `tenue-fuerte`; acá el texto chico es `muted`;
//   · **el ícono va blanco sobre el círculo sólido**, no del color sobre
//     un lavado. Es la misma conclusión que ya había sacado `KpiCard`:
//     el color sobre su propio lavado no llega al 3:1 de WCAG 1.4.11;
//   · **el título del grupo NO va del color del grupo**. El naranja de
//     Clínica sobre su propio tinte da **4.27 : 1**, por debajo de AA
//     para texto. Va en `text-text-primary`, que da 15 : 1.
//
// ---------------------------------------------------------------------
// POR QUÉ LAS CLASES ESTÁN ESCRITAS ENTERAS
// ---------------------------------------------------------------------
//
// Tailwind lee el código fuente como texto para saber qué clases
// generar. `bg-modulo-${token}` no aparece nunca escrito, así que esa
// clase no se genera y el color no se ve. Por eso cada variante está
// escrita completa, aunque se repita.
// ---------------------------------------------------------------------

/** Los tokens de color que existen. Son los del 01c, sin agregar ninguno. */
export type TokenDeModulo =
  | "caja"
  | "inventario"
  | "agenda"
  | "facturacion"
  | "pacientes"
  | "ia"
  | "admin";

export interface ColorDeGrupo {
  /** Para `verificar_color_por_grupo.mjs` y para el menú cuando se arme. */
  token: TokenDeModulo;
  /** La franja superior del contenedor y el círculo del ícono. */
  solido: string;
  /** El borde izquierdo de cada tarjeta. */
  borde: string;
  /** El tinte de fondo de la tarjeta, al 8 % medido. */
  tinte: string;
  /** El tinte al pasar el mouse. Sube a 14 %: ahí no hay texto chico. */
  tinteEncima: string;
  /** La estrella de favorito. Es un objeto gráfico, no texto. */
  texto: string;
}

const PALETA: Record<TokenDeModulo, ColorDeGrupo> = {
  caja: {
    token: "caja",
    solido: "bg-modulo-caja",
    borde: "border-l-modulo-caja",
    tinte: "bg-modulo-caja/[0.08]",
    tinteEncima: "hover:bg-modulo-caja/[0.14]",
    texto: "text-modulo-caja",
  },
  inventario: {
    token: "inventario",
    solido: "bg-modulo-inventario",
    borde: "border-l-modulo-inventario",
    tinte: "bg-modulo-inventario/[0.08]",
    tinteEncima: "hover:bg-modulo-inventario/[0.14]",
    texto: "text-modulo-inventario",
  },
  agenda: {
    token: "agenda",
    solido: "bg-modulo-agenda",
    borde: "border-l-modulo-agenda",
    tinte: "bg-modulo-agenda/[0.08]",
    tinteEncima: "hover:bg-modulo-agenda/[0.14]",
    texto: "text-modulo-agenda",
  },
  facturacion: {
    token: "facturacion",
    solido: "bg-modulo-facturacion",
    borde: "border-l-modulo-facturacion",
    tinte: "bg-modulo-facturacion/[0.08]",
    tinteEncima: "hover:bg-modulo-facturacion/[0.14]",
    texto: "text-modulo-facturacion",
  },
  pacientes: {
    token: "pacientes",
    solido: "bg-modulo-pacientes",
    borde: "border-l-modulo-pacientes",
    tinte: "bg-modulo-pacientes/[0.08]",
    tinteEncima: "hover:bg-modulo-pacientes/[0.14]",
    texto: "text-modulo-pacientes",
  },
  ia: {
    token: "ia",
    solido: "bg-modulo-ia",
    borde: "border-l-modulo-ia",
    tinte: "bg-modulo-ia/[0.08]",
    tinteEncima: "hover:bg-modulo-ia/[0.14]",
    texto: "text-modulo-ia",
  },
  admin: {
    token: "admin",
    solido: "bg-modulo-admin",
    borde: "border-l-modulo-admin",
    tinte: "bg-modulo-admin/[0.08]",
    tinteEncima: "hover:bg-modulo-admin/[0.14]",
    texto: "text-modulo-admin",
  },
};

/**
 * EL MAPA. De nombre de grupo a token de color.
 *
 * Cubre los cinco grupos de Reportes y los siete del menú nuevo. Miguel
 * eligió el 10 de diciembre que **cada grupo lleve su propio color**, y
 * no que Inventario herede el de Ventas por quedar adentro de VENTAS en
 * el menú: en Reportes son grupos hermanos y tienen que distinguirse de
 * un vistazo.
 *
 * Las claves se comparan en minúsculas y sin tildes, así que «Clínica» y
 * «CLINICA» caen en la misma entrada y el menú puede escribir sus grupos
 * en mayúsculas sin duplicar nada acá.
 */
const GRUPO_A_TOKEN: Record<string, TokenDeModulo> = {
  // Los cinco de Reportes.
  ventas: "caja",
  clinica: "pacientes",
  clientes: "agenda",
  inventario: "inventario",
  finanzas: "facturacion",
  // Los del menú nuevo que todavía no existen como grupo en Reportes.
  analisis: "facturacion",
  "vetline ai": "ia",
  configuracion: "admin",
  datos: "admin",
};

/** Minúsculas y sin tildes: «Clínica», «CLÍNICA» y «clinica» son el mismo grupo. */
function normalizar(nombre: string): string {
  return nombre
    .toLowerCase()
    .normalize("NFD")
    // El rango va escapado a propósito: son marcas combinantes,
    // invisibles en el editor, y un archivo donde no se ven es un
    // archivo donde cualquiera las borra sin notarlo.
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

/**
 * El color de un grupo.
 *
 * Un grupo que no esté en el mapa cae en `admin` —el gris azulado— en
 * vez de romper o quedar invisible. Es un color de verdad, no la
 * ausencia de uno: un grupo nuevo se ve, se lee, y se nota que le falta
 * su color propio.
 */
export function colorDeGrupo(nombre: string): ColorDeGrupo {
  return PALETA[GRUPO_A_TOKEN[normalizar(nombre)] ?? "admin"];
}

/** Para el verificador: todos los grupos declarados, con su token. */
export const GRUPOS_CON_COLOR = GRUPO_A_TOKEN;

/**
 * EL COLOR DEL ÍCONO POR MÓDULO, que vivía suelto en `PageHeader`.
 *
 * Se mudó acá sin cambiarle ni una entrada: es el mismo mapa de
 * módulo a token, y tenerlo en dos archivos era tener dos respuestas a
 * «de qué color es Caja».
 */
const MODULO_A_TOKEN: Record<string, TokenDeModulo> = {
  caja: "caja",
  ventas: "caja",
  inventario: "inventario",
  agenda: "agenda",
  facturacion: "facturacion",
  pacientes: "pacientes",
  propietarios: "pacientes",
  expediente: "pacientes",
  casos: "ia",
  ia: "ia",
  admin: "admin",
  crm: "agenda",
};

/** La clase de texto del ícono de un módulo, o `null` si no está mapeado. */
export function colorDeModulo(modulo: string): string | null {
  const token = MODULO_A_TOKEN[modulo];
  return token ? PALETA[token].texto : null;
}
