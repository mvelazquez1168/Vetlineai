// ---------------------------------------------------------------------
// LOS ESQUEMAS DE LOS PROCESOS DE PUNTA A PUNTA
//
// Diez recorridos que cruzan módulos, y diez diagramas. Dibujarlos a
// mano uno por uno daría diez archivos parecidos pero distintos —y el
// día que cambie el estilo, diez archivos que corregir—, así que acá
// van los PASOS y el dibujo sale de una sola función.
//
// Cada paso lleva:
//   titulo  — el verbo, corto, el que usaría una persona
//   quien   — qué rol lo hace, para que se vea dónde cambia de manos
//   nota    — la dependencia o la consecuencia, cuando la hay
//
// Se corre con `node fuente/esquemas-procesos.mjs` y escribe los SVG en
// fuente/esquemas/. No se corre solo en cada build: los esquemas son
// archivos del repositorio, igual que las capturas.
// ---------------------------------------------------------------------
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = dirname(fileURLToPath(import.meta.url));
const DIR = join(AQUI, "esquemas");

// Los colores de la marca, los mismos que usa el resto del manual.
const TURQUESA = "#23B3B1";
const AZUL = "#102F59";
const CORAL = "#F47676";
const VIOLETA = "#8012FF";

/** Parte un texto en renglones de a lo sumo `max` caracteres. */
function renglones(texto, max) {
  const palabras = String(texto).split(" ");
  const salida = [];
  let actual = "";
  for (const p of palabras) {
    if ((actual + " " + p).trim().length > max && actual) {
      salida.push(actual);
      actual = p;
    } else {
      actual = (actual + " " + p).trim();
    }
  }
  if (actual) salida.push(actual);
  return salida;
}

function escapar(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Dibuja el proceso: filas de hasta cuatro pasos, con la flecha entre
 * pasos de la misma fila y una flecha de retorno al bajar de fila.
 */
function dibujar({ titulo, bajada, pasos, cierre }) {
  const PORFILA = 4;
  const ANCHO = 1180;
  const MARGEN = 32;
  const SEPARACION = 24;
  const cajaAncho = Math.floor((ANCHO - MARGEN * 2 - SEPARACION * (PORFILA - 1)) / PORFILA);
  const filas = [];
  for (let i = 0; i < pasos.length; i += PORFILA) filas.push(pasos.slice(i, i + PORFILA));

  // El alto de una caja depende del texto más largo de su fila.
  const altoDe = (p) =>
    96 + renglones(p.titulo, 22).length * 20 + (p.nota ? renglones(p.nota, 30).length * 15 + 10 : 0);
  const altosFila = filas.map((f) => Math.max(...f.map(altoDe)));

  const Y0 = cierre ? 108 : 100;
  const alturaTotal =
    Y0 + altosFila.reduce((a, b) => a + b + 46, 0) + (cierre ? 96 : 8);

  const partes = [];
  partes.push(
    `<svg viewBox="0 0 ${ANCHO} ${alturaTotal}" xmlns="http://www.w3.org/2000/svg" role="img"`,
    `     aria-label="${escapar(titulo)}: ${pasos
      .map((p, i) => `${i + 1}. ${p.titulo} (${p.quien})`)
      .join("; ")}.">`,
    `  <defs><style>`,
    `    .lienzo { fill: #FCF9F6; }`,
    `    .caja { fill: #FFFFFF; stroke: #DFD9D2; stroke-width: 1.5; }`,
    `    .titulo { font-family: Montserrat, Segoe UI, sans-serif; font-size: 19px; font-weight: 700; fill: ${AZUL}; }`,
    `    .bajada { font-family: Montserrat, Segoe UI, sans-serif; font-size: 12.5px; fill: #4E6A8C; }`,
    `    .paso { font-family: Montserrat, Segoe UI, sans-serif; font-size: 14px; font-weight: 700; fill: ${AZUL}; }`,
    `    .quien { font-family: Montserrat, Segoe UI, sans-serif; font-size: 10.5px; font-weight: 700; fill: #4E6A8C; letter-spacing: 0.4px; }`,
    `    .nota { font-family: Montserrat, Segoe UI, sans-serif; font-size: 11.5px; fill: #4E6A8C; }`,
    `    .num { fill: ${TURQUESA}; }`,
    `    .numtxt { font-family: Montserrat, Segoe UI, sans-serif; font-size: 12px; font-weight: 700; fill: #FFFFFF; }`,
    `    .flecha { fill: none; stroke: ${TURQUESA}; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }`,
    `    .cierre { fill: #FFFFFF; stroke: ${VIOLETA}; stroke-width: 2; }`,
    `    .cierre-txt { font-family: Montserrat, Segoe UI, sans-serif; font-size: 13px; fill: ${AZUL}; }`,
    `    .cierre-rot { font-family: Montserrat, Segoe UI, sans-serif; font-size: 11px; font-weight: 700; fill: ${VIOLETA}; letter-spacing: 0.4px; }`,
    `  </style></defs>`,
    `  <rect class="lienzo" x="0" y="0" width="${ANCHO}" height="${alturaTotal}"/>`,
    `  <text class="titulo" x="${MARGEN}" y="44">${escapar(titulo)}</text>`
  );
  if (bajada) partes.push(`  <text class="bajada" x="${MARGEN}" y="68">${escapar(bajada)}</text>`);

  let y = Y0;
  let n = 0;
  filas.forEach((fila, iFila) => {
    const alto = altosFila[iFila];
    fila.forEach((p, i) => {
      n += 1;
      const x = MARGEN + i * (cajaAncho + SEPARACION);
      partes.push(`  <rect class="caja" x="${x}" y="${y}" width="${cajaAncho}" height="${alto}" rx="10"/>`);
      partes.push(`  <circle class="num" cx="${x + 26}" cy="${y + 26}" r="13"/>`);
      partes.push(`  <text class="numtxt" x="${x + 22}" y="${y + 31}">${n}</text>`);
      partes.push(`  <text class="quien" x="${x + 48}" y="${y + 31}">${escapar(p.quien.toUpperCase())}</text>`);
      let ty = y + 62;
      for (const r of renglones(p.titulo, 22)) {
        partes.push(`  <text class="paso" x="${x + 20}" y="${ty}">${escapar(r)}</text>`);
        ty += 20;
      }
      if (p.nota) {
        ty += 8;
        for (const r of renglones(p.nota, 30)) {
          partes.push(`  <text class="nota" x="${x + 20}" y="${ty}">${escapar(r)}</text>`);
          ty += 15;
        }
      }
      // La flecha al siguiente paso de la misma fila.
      if (i < fila.length - 1) {
        const fx = x + cajaAncho;
        const fy = y + alto / 2;
        partes.push(`  <path class="flecha" d="M${fx + 4} ${fy} h${SEPARACION - 12}"/>`);
        partes.push(`  <path class="flecha" d="M${fx + SEPARACION - 14} ${fy - 5} l5 5 l-5 5"/>`);
      }
    });
    // La flecha que baja a la fila siguiente: sale del último de esta
    // fila y entra por la izquierda de la primera de la siguiente.
    if (iFila < filas.length - 1) {
      const xUlt = MARGEN + (fila.length - 1) * (cajaAncho + SEPARACION) + cajaAncho / 2;
      const yAbajo = y + alto;
      partes.push(
        `  <path class="flecha" d="M${xUlt} ${yAbajo} v14 H${MARGEN + cajaAncho / 2} v${46 - 14}"/>`,
        `  <path class="flecha" d="M${MARGEN + cajaAncho / 2 - 5} ${yAbajo + 41} l5 5 l5 -5"/>`
      );
    }
    y += alto + 46;
  });

  if (cierre) {
    const alto = 24 + renglones(cierre, 120).length * 19;
    partes.push(`  <rect class="cierre" x="${MARGEN}" y="${y}" width="${ANCHO - MARGEN * 2}" height="${alto + 26}" rx="10"/>`);
    partes.push(`  <text class="cierre-rot" x="${MARGEN + 20}" y="${y + 26}">LO QUE QUEDA HECHO</text>`);
    let ty = y + 50;
    for (const r of renglones(cierre, 120)) {
      partes.push(`  <text class="cierre-txt" x="${MARGEN + 20}" y="${ty}">${escapar(r)}</text>`);
      ty += 19;
    }
  }

  partes.push(`</svg>`);
  return partes.join("\n") + "\n";
}

// ---------------------------------------------------------------------
// LOS DIEZ PROCESOS
// ---------------------------------------------------------------------

export const PROCESOS = {
  "proceso-dia-de-recepcion": {
    titulo: "Un día de recepción",
    bajada: "De la llamada que pide la cita hasta que el cliente sale con su comprobante.",
    pasos: [
      { quien: "recepción", titulo: "Agendar la cita", nota: "Tipo de cita, médico y sala salen del horario de la clínica." },
      { quien: "el sistema", titulo: "Confirmar y recordar", nota: "La confirmación sale al instante; el recordatorio, unas horas antes." },
      { quien: "recepción", titulo: "Marcar que llegó", nota: "El paciente pasa a la sala de espera y el médico lo ve." },
      { quien: "el médico", titulo: "Atender", nota: "La atención genera los cargos." },
      { quien: "el médico", titulo: "Cerrar la atención", nota: "Sin cerrarla, la cuenta no entra a caja ni se descarga el inventario." },
      { quien: "caja", titulo: "Cobrar", nota: "La cuenta ya trae todo lo que se hizo." },
      { quien: "el sistema", titulo: "Emitir el comprobante", nota: "Se manda a Hacienda y se le envía al cliente." },
      { quien: "el sistema", titulo: "Programar lo que sigue", nota: "Vacunas, controles y el seguimiento de cortesía." },
    ],
    cierre:
      "Una cita atendida, cobrada y facturada, el expediente al día, el inventario descontado y los próximos avisos ya programados.",
  },

  "proceso-consulta-completa": {
    titulo: "Una consulta completa",
    bajada: "Lo que pasa adentro del consultorio, de la apertura al cierre.",
    pasos: [
      { quien: "el médico", titulo: "Abrir la atención", nota: "Desde la agenda o desde la ficha del paciente." },
      { quien: "el médico", titulo: "Motivo, signos y examen", nota: "El peso de hoy es el que usan las dosis." },
      { quien: "el médico", titulo: "Pedir estudios", nota: "El resultado entra al expediente cuando llega." },
      { quien: "el médico", titulo: "Recetar", nota: "La validación avisa de dosis y alergias antes de emitir." },
      { quien: "el médico", titulo: "Aplicar preventivos", nota: "La vacuna descuenta existencia y programa la próxima." },
      { quien: "el médico", titulo: "Firmar y cerrar", nota: "No cierra con receta transcrita sin confirmar." },
      { quien: "caja", titulo: "Cobrar y facturar", nota: "Todo lo cargado en la atención llega junto." },
      { quien: "el sistema", titulo: "Avisar y recordar", nota: "Informe disponible, seguimiento y próximas fechas." },
    ],
    cierre:
      "El expediente escrito y firmado, la receta emitida, los preventivos aplicados con su próxima fecha, el cobro hecho y los avisos en camino.",
  },

  "proceso-cirugia": {
    titulo: "Una cirugía con presupuesto y consentimiento",
    bajada: "El caso donde el papel importa tanto como el bisturí.",
    pasos: [
      { quien: "el médico", titulo: "Armar el presupuesto", nota: "Con todo: anestesia, insumos, estancia y controles." },
      { quien: "recepción", titulo: "Entregarlo y esperar", nota: "Tiene vigencia: pasada, el precio se revisa." },
      { quien: "el cliente", titulo: "Aceptar", nota: "El presupuesto aceptado se convierte en cuenta." },
      { quien: "recepción", titulo: "Firmar el consentimiento", nota: "Queda en el expediente, con testigo y fecha." },
      { quien: "el médico", titulo: "Operar", nota: "Los insumos salen de la bodega de esa sede." },
      { quien: "el equipo", titulo: "Llevar la estancia", nota: "Lo que se le hace internado se va cargando." },
      { quien: "el médico", titulo: "Dar el alta", nota: "Con sus indicaciones y su control." },
      { quien: "caja", titulo: "Cobrar el total", nota: "Menos el anticipo, si lo hubo." },
    ],
    cierre:
      "Consentimiento firmado y archivado, insumos descontados, estancia cobrada, alta en el expediente y el control agendado.",
  },

  "proceso-compra": {
    titulo: "Comprar mercadería y pagarle al proveedor",
    bajada: "De la orden a la factura pagada, con la existencia y el costo al día.",
    pasos: [
      { quien: "inventario", titulo: "Ver qué falta", nota: "Bajo el mínimo, y qué ya viene en camino." },
      { quien: "inventario", titulo: "Hacer la orden", nota: "Lo que está en camino no cuenta como existencia." },
      { quien: "el proveedor", titulo: "Enviar la mercadería", nota: "Con su factura electrónica." },
      { quien: "inventario", titulo: "Recibir", nota: "Lote y vencimiento, siempre. Se puede recibir parcial." },
      { quien: "el sistema", titulo: "Actualizar costo y existencia", nota: "El costo promedio cambia acá, no al vender." },
      { quien: "finanzas", titulo: "Registrar la cuenta por pagar", nota: "Desde la factura del proveedor." },
      { quien: "finanzas", titulo: "Pagar", nota: "El pago sale del flujo de caja proyectado." },
    ],
    cierre:
      "La existencia y el costo actualizados, la orden cerrada, la factura del proveedor conciliada y el pago registrado.",
  },

  "proceso-cierre-de-caja": {
    titulo: "Cerrar la caja del día y el mes",
    bajada: "El arqueo de cada tarde y lo que se hace una vez al mes.",
    pasos: [
      { quien: "caja", titulo: "Abrir la caja", nota: "Con su fondo inicial, a la mañana." },
      { quien: "caja", titulo: "Cobrar todo el día", nota: "Cada cobro con su medio de pago." },
      { quien: "caja", titulo: "Contar el efectivo", nota: "Sin ver el esperado: eso lo vuelve una medición." },
      { quien: "el sistema", titulo: "Mostrar la diferencia", nota: "Y pedir el motivo si la hay." },
      { quien: "administración", titulo: "Aprobar si se pasa", nota: "Hay un umbral de diferencia configurable." },
      { quien: "finanzas", titulo: "Depositar y conciliar", nota: "Lo que salió de la caja llega al banco." },
      { quien: "finanzas", titulo: "Cerrar el mes", nota: "Gastos, cuentas por pagar y cobranza al día." },
    ],
    cierre:
      "Cada sesión de caja arqueada con su diferencia justificada, los depósitos conciliados y el mes cerrado.",
  },

  "proceso-paquete": {
    titulo: "Vender un paquete prepagado y consumirlo",
    bajada: "El cliente paga por adelantado; la clínica le debe sesiones.",
    pasos: [
      { quien: "administración", titulo: "Armar el paquete", nota: "Qué incluye, cuántas sesiones y hasta cuándo." },
      { quien: "caja", titulo: "Venderlo", nota: "Se cobra entero, por adelantado." },
      { quien: "el sistema", titulo: "Anotar el pasivo", nota: "No es ingreso todavía: es algo que se debe." },
      { quien: "recepción", titulo: "Usar una sesión", nota: "El saldo del paquete baja de a una." },
      { quien: "el sistema", titulo: "Reconocer el ingreso", nota: "Cada sesión consumida convierte una parte en venta." },
      { quien: "el sistema", titulo: "Avisar lo que vence", nota: "Sesiones sin usar con la fecha encima." },
    ],
    cierre:
      "El paquete vendido, su pasivo a la vista en finanzas, las sesiones consumidas una a una y el cliente avisado de lo que le queda.",
  },

  "proceso-campana": {
    titulo: "Una campaña a clientes, de punta a punta",
    bajada: "De la lista a la respuesta, con lo que se midió.",
    pasos: [
      { quien: "administración", titulo: "Armar el segmento", nota: "Quiénes, y por qué cumplen la condición." },
      { quien: "administración", titulo: "Escribir el mensaje", nota: "Con la marca de la clínica." },
      { quien: "administración", titulo: "Aprobar", nota: "Aprobada ya no se edita: ahí alguien se hace responsable." },
      { quien: "el sistema", titulo: "Enviar por tandas", nota: "Respeta el consentimiento y el tope diario." },
      { quien: "recepción", titulo: "Despachar el WhatsApp", nota: "Lo que va por ese canal lo manda una persona." },
      { quien: "recepción", titulo: "Marcar el resultado", nota: "Respondió, agendó, no le interesa." },
      { quien: "el sistema", titulo: "Medir la iniciativa", nota: "Al llegar su horizonte, con la misma función." },
    ],
    cierre:
      "La campaña enviada a quien dio consentimiento, las respuestas anotadas y la iniciativa medida contra su propia línea de base.",
  },

  "proceso-alta-persona": {
    titulo: "Dar de alta a alguien del equipo",
    bajada: "De la invitación a su primer día de trabajo.",
    pasos: [
      { quien: "administración", titulo: "Invitar", nota: "Correo, nombre y roles. La colegiatura, si es médico." },
      { quien: "el sistema", titulo: "Reservar el cupo", nota: "Una invitación pendiente ya ocupa lugar." },
      { quien: "la persona", titulo: "Aceptar y elegir clave", nota: "Nadie le pone una contraseña desde adentro." },
      { quien: "administración", titulo: "Revisar sus permisos", nota: "Los del rol, más los que se enciendan aparte." },
      { quien: "administración", titulo: "Asignarle agentes de IA", nota: "Si es médico y va a usarlos." },
      { quien: "administración", titulo: "Cargarle el turno", nota: "Y sus sedes, si hay más de una." },
    ],
    cierre:
      "La persona entrando con su propia clave, con los permisos de su rol, sus agentes y su turno cargado.",
  },

  "proceso-app-cliente": {
    titulo: "La app del cliente, de los dos lados",
    bajada: "Qué hace el dueño en su teléfono y qué decide la clínica.",
    pasos: [
      { quien: "administración", titulo: "Abrir las reservas", nota: "Qué se puede pedir y con cuánta antelación." },
      { quien: "el cliente", titulo: "Pedir una cita", nota: "Elige sede, servicio y hora." },
      { quien: "el sistema", titulo: "Guardarle la hora", nota: "Unos minutos. Si nadie contesta, la suelta y le avisa." },
      { quien: "recepción", titulo: "Confirmar", nota: "O entra sola, según cómo esté configurado." },
      { quien: "el médico", titulo: "Publicar lo de la visita", nota: "El cliente solo ve lo que se le publique." },
      { quien: "el cliente", titulo: "Ver carné y pagos", nota: "Vacunas, desparasitaciones y su cuenta." },
    ],
    cierre:
      "La cita pedida desde el teléfono y confirmada, lo publicado a la vista del dueño y nada del expediente saliendo por su cuenta.",
  },

  "proceso-controlados": {
    titulo: "Medicamentos controlados, del alta al arqueo",
    bajada: "El circuito donde cada mililitro tiene que estar contado.",
    pasos: [
      { quien: "administración", titulo: "Declarar la sustancia", nota: "Y su resguardo, con su responsable." },
      { quien: "farmacia", titulo: "Recibir la compra", nota: "Entra al libro con su lote." },
      { quien: "el médico", titulo: "Prescribir", nota: "Con la receta y el paciente." },
      { quien: "el médico", titulo: "Administrar", nota: "Lo aplicado se descuenta del frasco abierto." },
      { quien: "el equipo", titulo: "Registrar la merma", nota: "Lo que sobra en la jeringa se desecha con testigo." },
      { quien: "farmacia", titulo: "Arquear", nota: "Contar contra el saldo del libro." },
      { quien: "administración", titulo: "Firmar el cierre", nota: "El libro cerrado ya no se toca." },
    ],
    cierre:
      "El libro armado con los movimientos del inventario —sin un segundo registro que pueda no coincidir—, arqueado y firmado.",
  },
};

if (!existsSync(DIR)) mkdirSync(DIR, { recursive: true });
let n = 0;
for (const [nombre, datos] of Object.entries(PROCESOS)) {
  writeFileSync(join(DIR, nombre + ".svg"), dibujar(datos), "utf8");
  n += 1;
  console.log("esquema " + nombre + ".svg — " + datos.pasos.length + " pasos");
}
console.log(n + " esquemas de proceso escritos en " + DIR);
