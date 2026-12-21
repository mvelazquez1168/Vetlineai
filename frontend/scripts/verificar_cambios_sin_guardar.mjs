#!/usr/bin/env node
// ---------------------------------------------------------------------
// NUNCA SE PIERDEN DATOS AL SALIR DE UNA PANTALLA — guía rectora §4.7.
//
// El mismo molde que `verificar_modales.mjs`: se listan TODOS los
// formularios del sistema y se falla si alguno no está cubierto. Un
// barrido que se hace una vez y nadie vuelve a correr es un barrido que
// dura hasta el próximo formulario.
//
// QUÉ CUENTA COMO FORMULARIO acá: un archivo que tiene campos editables
// (Input, Select, textarea, input) Y una llamada que ESCRIBE (POST,
// PATCH, PUT, crear, guardar, actualizar). Un buscador o una barra de
// filtros tiene campos y no escribe nada: no hay datos que perder y
// preguntar al salir sería una molestia sin motivo.
//
// CÓMO QUEDA CUBIERTO, en orden:
//   1. el archivo usa `useCambiosSinGuardar` directamente;
//   2. todos sus campos están dentro de un `Modal`/`CapaModal`, que ya
//      lo usa por dentro para los 102 modales de una sola vez;
//   3. está en la lista de excepciones de abajo, con su motivo escrito.
//
// Se corre con `npm run verificar-cambios-sin-guardar` y dentro de
// `npm run build`.
// ---------------------------------------------------------------------

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const RAIZ = new URL("../src", import.meta.url).pathname;

/**
 * Excepciones, con su motivo. Cada línea es una decisión, no un
 * pendiente: si el motivo no se sostiene, se saca de acá y se arregla.
 */
const EXCEPCIONES = {
  "components/admin/PanelPlantillasAtencion.tsx":
    "no hay trabajo sin guardar que perder. El formulario de la plantilla --nombre y lista de " +
    "sistemas-- vive dentro de un `Modal`, que ya trae el aviso; y el único campo que queda " +
    "afuera es el selector de «qué plantilla usa cada tipo de atención», que GUARDA EN EL " +
    "MOMENTO DE ELEGIR: cuando el selector cambia, el PUT ya salió. Preguntar «¿seguro que " +
    "quiere salir?» a quien no tiene nada pendiente es enseñarle a decir que sí sin leer",
  "pages/pacientes/VacunasPorVencer.tsx":
    "no hay trabajo sin guardar que perder. Los campos editables de esta pantalla son FILTROS " +
    "—antigüedad, estado de revisión, especie, «vinieron este año»— y viven en la URL, así que " +
    "salir y volver los recupera en vez de perderlos. Lo único que se escribe es la decisión " +
    "sobre una vacuna, y se guarda en el momento de tocar el botón: aceptar, quitar con su " +
    "motivo (en un Modal) o registrar la aplicación. Preguntar «¿seguro que quiere salir?» a " +
    "quien solo cambió un filtro es enseñarle a decir sí sin leer",
  "pages/Login.tsx": "iniciar sesión: no hay nada guardado que perder, y el formulario se vacía solo",
  "pages/Registro.tsx":
    "el alta de una clínica: su propio asistente por pasos, con su aviso de salida",
  "pages/RestablecerContrasena.tsx": "pedir el enlace: un campo de correo, sin datos propios",
  "pages/EstablecerContrasenaNueva.tsx":
    "la contraseña nueva: guardar a medias sería guardar una contraseña a medias",
  "pages/InvitacionMedico.tsx": "aceptar la invitación: lo mismo que la contraseña nueva",
  "pages/FirmarADistancia.tsx":
    "la firma pública: un trazo a medias no se guarda, y el enlace sirve una sola vez",
  "components/expediente/AtencionActual.tsx":
    "la atención se guarda sola (anexo 07-03, A4) — ver useAutoguardadoAtencion",
  "cliente/pantallas/Cuenta.tsx":
    "la app del cliente (PWA) no usa el router de datos: `main.tsx` monta `BrowserRouter` a " +
    "propósito, y `useCambiosSinGuardar` depende de `useBlocker`, que solo existe con el router " +
    "de datos. Cambiar el router de la app entera por tres campos cortos con su botón de guardar " +
    "—teléfono, dirección y el correo nuevo— sería al revés. Lo que sí se puede sin router de " +
    "datos está hecho: el aviso del navegador al cerrar o recargar con algo escrito",
  "cliente/pantallas/Asistente.tsx":
    "el asistente es una conversación, no un formulario: lo que hay escrito es un mensaje sin " +
    "enviar, y preguntarle al cliente si quiere perder «mi perro está decaído» al tocar Volver " +
    "sería tratar un chat como un alta de paciente. El mensaje que SÍ importa —el que ya se " +
    "mandó— está guardado del lado del servidor antes de que el asistente conteste. Además " +
    "vale lo de `cliente/pantallas/Cuenta.tsx`: la app del cliente no usa el router de datos",
  "pages/crm/AppClienteAsistente.tsx":
    "no hay nada sin guardar que perder: el interruptor guarda al tocarlo y los tres límites " +
    "—tope diario y las dos horas— guardan al salir del campo (`onBlur`). Un aviso de salida " +
    "avisaría de cambios que ya están en la base. Vive además dentro de " +
    "`pages/crm/AppCliente.tsx`, que tiene su `useFormularioSucio`, y el router admite UN " +
    "bloqueo por ruta",
  "pages/crm/AppClienteReservas.tsx":
    "la configuración de reservas no se dibuja sola: vive dentro de `pages/crm/AppCliente.tsx`, " +
    "que ya tiene su `useFormularioSucio` con el `ref` puesto en el contenedor que la incluye. " +
    "El router admite UN bloqueo por ruta; un segundo `useBlocker` acá pelearía con el que hay",
  "components/expediente/PanelAppDelCliente.tsx":
    "el panel de la app del cliente no se dibuja solo: vive dentro de la ficha del paciente y de " +
    "la atención, y el router admite UN bloqueo por ruta. En la ficha queda cubierto porque está " +
    "dentro del contenedor que `useFormularioSucio` mira; en la atención avisa hacia arriba con " +
    "`onInformeSinGuardar`, y es el bloqueo de la atención el que pregunta. Un segundo " +
    "`useBlocker` acá no agregaría un aviso: pelearía con el que ya hay",
  "components/PanelAyuda.tsx": "preguntarle al sistema: la pregunta no es un dato de la clínica",
  "components/chat/PanelChat.tsx":
    "el chat del equipo: un mensaje a medio escribir no es un dato de la clínica, y preguntar " +
    "«¿descarta lo que escribió?» cada vez que alguien navega con media frase en el cuadro sería " +
    "un aviso que la gente aprende a ignorar",
  "components/chat/HiloChat.tsx": "el hilo del chat: lo mismo que PanelChat",
  "components/crm/PorRecuperarPanel.tsx":
    "los campos de la lista son un BUSCADOR, no un formulario: nada de lo que se escribe ahí es " +
    "un dato de la clínica a medio guardar. Lo que SÍ escribe —el resultado de la llamada— vive " +
    "dentro del modal «Llamado…», y un modal ya obliga a cerrarlo para salir",
  "pages/agenda/Calendario.tsx":
    "la agenda no tiene formulario: los campos son filtros (qué médicos, qué salas, qué equipo) " +
    "y la vista. Nada de eso es un dato a medio escribir —se guarda solo, por persona, en " +
    "`agenda_preferencias`— y preguntar «¿descarta los cambios?» al salir de la agenda sería un " +
    "aviso sin sentido. Lo que SÍ escribe datos es el modal de cita, que tiene su propio aviso",
};

const CAMPOS = /<(Input|Select|Textarea|textarea|input|BreedCombobox|ClinicaCombobox|CountryCombobox|PanelFirma)\b/;
/**
 * LO QUE NO ES UN CAMPO DE FORMULARIO aunque sea un `input`: los
 * filtros, los buscadores y los interruptores de «ver también los
 * desactivados». Nadie pierde datos por marcar un filtro.
 *
 * Es el MISMO criterio que usa `useFormularioSucio` en vivo —ignora lo
 * marcado `data-sin-guardar="no"`, los `type="search"` y las etiquetas
 * que empiezan con «buscar» o «filtr»—, escrito acá para que el
 * verificador y el hook no opinen distinto.
 *
 * Hizo falta el 2026-11-30: «Salas y equipos» tiene todos sus campos
 * dentro de modales, pero arriba tiene una casilla de filtro, y el
 * verificador la tomaba como el primer campo de la pantalla. Decía
 * «tiene campos sueltos» sobre una pantalla que no los tiene.
 */
const CAMPO_QUE_NO_CUENTA =
  /<input[^>]*type="(checkbox|radio|search)"|data-sin-guardar="no"/;
const ESCRIBE = /"(POST|PATCH|PUT)"|\.crear[A-Z]|\.guardar[A-Z]?|\.actualizar[A-Z]?|\.registrar[A-Z]/;
const MODAL = /<(Modal|CapaModal)\b/;
/**
 * EL HOOK, LLAMADO — no mencionado.
 *
 * DEFECTO REAL DEL VERIFICADOR, encontrado el 2026-11-30 al escribir el
 * chat interno: la expresión era `/useCambiosSinGuardar/` a secas, así
 * que un archivo que solo NOMBRA el hook en un comentario —«no lleva
 * useCambiosSinGuardar porque…»— pasaba como si lo usara. Es la peor
 * clase de falso negativo: el que premia justamente al archivo que
 * explica por qué no cumple.
 *
 * Ahora exige el paréntesis de la llamada.
 */
const HOOK = /useCambiosSinGuardar\s*\(/;

/**
 * La posición del primer campo que SÍ es de formulario. Recorre los
 * campos en orden y saltea los que son filtros.
 */
function primerCampoDeVerdad(texto) {
  let desde = 0;
  for (;;) {
    const resto = texto.slice(desde);
    const rel = resto.search(CAMPOS);
    if (rel === -1) return -1;
    const pos = desde + rel;
    // La etiqueta completa: desde el `<` hasta el `>` que la cierra.
    const cierre = texto.indexOf(">", pos);
    const etiqueta = texto.slice(pos, cierre === -1 ? pos + 200 : cierre + 1);
    if (!CAMPO_QUE_NO_CUENTA.test(etiqueta)) return pos;
    desde = pos + 1;
  }
}

const archivos = [];
(function recorrer(dir) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) recorrer(p);
    else if (e.endsWith(".tsx")) archivos.push(p);
  }
})(RAIZ);

const fallos = [];
const cubiertos = [];

for (const ruta of archivos) {
  const rel = relative(RAIZ, ruta).replace(/\\/g, "/");
  if (rel.startsWith("components/ui/") || rel.startsWith("pages/dev/")) continue;

  const texto = readFileSync(ruta, "utf8");
  if (!CAMPOS.test(texto) || !ESCRIBE.test(texto)) continue;

  if (HOOK.test(texto)) {
    cubiertos.push(`${rel} — usa el hook`);
    continue;
  }

  const motivo = EXCEPCIONES[rel];
  if (motivo) {
    cubiertos.push(`${rel} — excepción: ${motivo}`);
    continue;
  }

  // ¿Todos los campos están dentro de un modal? Se aproxima con la
  // posición: si el primer campo aparece DESPUÉS de la primera etiqueta
  // de modal, no hay campos sueltos en la pantalla.
  const primerModal = texto.search(MODAL);
  const primerCampo = primerCampoDeVerdad(texto);

  // SIN NINGÚN CAMPO QUE CUENTE no hay nada que perder, y por lo tanto
  // nada que exigir. Pasa en pantallas cuyos únicos «campos» son
  // filtros o casillas —«Personas», que elige roles con casillas dentro
  // de un modal—. Hizo falta decirlo explícito el 2026-11-30: al
  // enseñarle al verificador a saltear los filtros, estas pantallas
  // quedaban con `primerCampo === -1`, y «-1 > posición del modal» es
  // falso, así que las reportaba por no tener campos.
  if (primerCampo === -1) {
    cubiertos.push(`${rel} — sus únicos campos son filtros o casillas: no hay texto que perder`);
    continue;
  }

  if (primerModal !== -1 && primerCampo > primerModal) {
    cubiertos.push(`${rel} — sus campos viven dentro de un Modal`);
    continue;
  }

  fallos.push(
    `${rel}: tiene campos editables y escribe, y no usa useCambiosSinGuardar ` +
      `ni está dentro de un Modal. Agregue el hook, o la excepción con su motivo.`
  );
}

console.log(`Formularios revisados: ${cubiertos.length + fallos.length}`);
for (const c of cubiertos) console.log(`  OK   ${c}`);

if (fallos.length > 0) {
  console.error(`\nFALLOS (${fallos.length}):`);
  for (const f of fallos) console.error(` - ${f}`);
  process.exit(1);
}
console.log("\nOK: todo formulario avisa antes de perder lo escrito.");
