// Verificador: NINGÚN ESTADO DE PANTALLA QUEDA SIN QUIEN LO ASIGNE.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_estado_asignable.ts
//
// Corre dentro de `npm run antes-del-despliegue`.
//
// POR QUÉ EXISTE — el defecto del 2026-12-01, cuenta #2703.
//
// El commit `b0c031a` separó el receptor del comprobante del dueño de la
// mascota, y de paso se llevó el buscador de cliente de la pantalla de
// cobro sin reemplazarlo. `setCliente` quedó declarado y SIN UN SOLO
// LLAMADOR, así que `cliente` era siempre `null`.
//
// Con eso quedaron inútiles cuatro entregas cerradas y probadas: los
// paquetes prepagados (vender y usar), los beneficios de referidos, el
// saldo a favor como medio de pago y la cuenta corriente. Todas tenían
// sus pruebas de API en verde, porque por API el cliente se pasa como
// parámetro. Lo que faltaba era la pantalla.
//
// QUÉ MIRA. Dos cosas, y la primera es la general:
//
//   1. Un `useState` cuyo setter NO SE LLAMA en ninguna parte de su
//      archivo. Es un estado que nació con un valor y no puede cambiar:
//      o sobra, o —como acá— alguien se llevó quien lo cambiaba. El
//      compilador no lo ve: declarar y no usar un setter es válido.
//   2. Que la pantalla de cobro, específicamente, pueda asignar el
//      cliente de la cuenta y GUARDARLO en el backend. Es lo que pidió
//      Miguel y es lo que la regla general no puede afirmar: que el
//      setter se llame no prueba que lo que elige se persista.
//
// Lee las fuentes del frontend por un montaje de solo lectura
// (`/app/frontend-src`), igual que el agente de ayuda lee `docs/ayuda`.
// Si el montaje no está, lo dice y falla: un chequeo que se saltea en
// silencio no es un chequeo.

import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";

const RAIZ = "/app/frontend-src";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total++;
  console.log(`  ${cond ? "OK   " : "FALLO"}  ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/**
 * Los estados que pueden quedar sin setter a propósito.
 *
 * NO HAY NINGUNO TODAVÍA, y la lista está vacía a propósito: cada
 * excepción tiene que venir con su motivo escrito acá, no con un
 * comentario en el archivo que nadie vuelve a leer.
 */
const EXCEPCIONES: Array<{ archivo: string; estado: string; motivo: string }> = [];

function archivosTsx(dir: string, salida: string[] = []): string[] {
  for (const entrada of readdirSync(dir)) {
    const ruta = join(dir, entrada);
    if (statSync(ruta).isDirectory()) {
      archivosTsx(ruta, salida);
    } else if (entrada.endsWith(".tsx") || entrada.endsWith(".ts")) {
      salida.push(ruta);
    }
  }
  return salida;
}

function main() {
  console.log("\nESTADO DE PANTALLA SIN QUIEN LO ASIGNE\n" + "-".repeat(72));

  try {
    statSync(RAIZ);
  } catch {
    console.error(
      `\nNo existe ${RAIZ}.\n` +
        "Este chequeo lee las fuentes del frontend por un montaje de solo lectura.\n" +
        "Agregalo en docker-compose.yml (servicio backend):\n" +
        "  - ./frontend/src:/app/frontend-src:ro\n" +
        "y recreá el contenedor: docker compose up -d --force-recreate backend"
    );
    process.exit(1);
  }

  const archivos = archivosTsx(RAIZ);
  console.log(`\n1. ${archivos.length} archivo(s) del frontend`);

  // `const [algo, setAlgo] = useState...`
  const DECL = /const\s*\[\s*([A-Za-z0-9_]+)\s*,\s*(set[A-Za-z0-9_]+)\s*\]\s*=\s*useState/g;
  const huerfanos: Array<{ archivo: string; estado: string; setter: string }> = [];

  for (const ruta of archivos) {
    const fuente = readFileSync(ruta, "utf8");
    const relativa = ruta.slice(RAIZ.length + 1).replace(/\\/g, "/");
    for (const m of fuente.matchAll(DECL)) {
      const [, estado, setter] = m;
      // Cuántas veces aparece el setter en todo el archivo. Una sola es
      // la declaración: nadie lo llama.
      const usos = fuente.split(setter).length - 1;
      if (usos > 1) continue;
      if (EXCEPCIONES.some((e) => relativa.endsWith(e.archivo) && e.estado === estado)) continue;
      huerfanos.push({ archivo: relativa, estado, setter });
    }
  }

  assert(
    huerfanos.length === 0,
    "ningún estado quedó con su setter sin llamar",
    huerfanos.length === 0 ? "" : huerfanos
  );

  // =================================================================
  console.log("\n2. Caja › Cobro: el cliente de la cuenta se asigna y se guarda");

  const cobro = readFileSync(join(RAIZ, "pages/ventas/Cobro.tsx"), "utf8");

  assert(
    /setCliente\(/.test(cobro),
    "`setCliente` tiene quien lo llame: es el defecto exacto de la cuenta #2703"
  );
  assert(
    /Cliente de la cuenta/.test(cobro),
    "el campo está rotulado «Cliente de la cuenta», distinto del receptor del comprobante"
  );
  assert(
    /Venta sin cliente/.test(cobro),
    "«Venta sin cliente (contado)» existe: es un caso del mostrador, no un dato faltante"
  );
  assert(
    /asignarClienteDeCuenta\(/.test(cobro),
    "LO GUARDA EN EL BACKEND: sin esto, al recargar la pantalla el cliente se pierde"
  );
  assert(
    /mascota/i.test(cobro),
    "se puede buscar por el nombre de la mascota, que es como el cliente se nombra en una clínica"
  );
  assert(
    /A nombre de quién sale/.test(cobro),
    "y el receptor del comprobante sigue existiendo aparte: son dos cosas, las dos hacen falta"
  );

  // El viaje de ida y vuelta del dato: la pantalla lo lee de la cuenta.
  assert(
    /cuenta\.propietario_id/.test(cobro),
    "la pantalla lee el cliente DE LA CUENTA: así una cuenta que viene de una atención llega con el suyo"
  );

  // =================================================================
  console.log("\n3. Las operaciones que vivian solo por API (15b, A2 y A5)");

  // MISMA REGLA QUE EL COBRO: una operacion a la que no se llega desde
  // la pantalla no existe para la clinica (seccion 12 de la guia). Estas
  // cuatro estaban construidas y probadas por API, y la matriz de
  // cobertura las tenia como parciales por eso.
  const paquetes = readFileSync(join(RAIZ, "pages/fidelizacion/PaquetesPestana.tsx"), "utf8");
  assert(
    /paquetesApi\.transferir\(/.test(paquetes),
    "TRANSFERIR se puede hacer desde la pantalla de paquetes"
  );
  assert(
    /paquetesApi\.ajustar\(/.test(paquetes),
    "y CORREGIR EL SALDO tambien: las dos existian solo por API"
  );

  const atencion = readFileSync(join(RAIZ, "components/expediente/AtencionActual.tsx"), "utf8");
  assert(
    /paquetesApi\.vender\(/.test(atencion) && /origen: "atencion"/.test(atencion),
    "VENDER UN PAQUETE desde la atencion, que es donde se conversa el plan"
  );

  const cita = readFileSync(join(RAIZ, "pages/agenda/CitaDetallePanel.tsx"), "utf8");
  assert(
    /paqueteDeLaCita\(/.test(cita),
    "y la cita dice si su servicio sale de un paquete: `reservaDeLaCita` no tenia lectores"
  );

  // =================================================================
  console.log("\n4. El tiquete de caja se ve y se puede seguir trabajando");

  // El sintoma era «al generar el tiquete la pagina parece en blanco», y
  // la causa no era del tiquete: NINGUNA navegacion reiniciaba el
  // desplazamiento, asi que una pantalla corta a la que se llegaba desde
  // una larga aparecia vacia. Se arreglo en el marco, una vez.
  const marco = readFileSync(join(RAIZ, "components/AppShell.tsx"), "utf8");
  assert(
    /<VolverArriba \/>/.test(marco),
    "al cambiar de pantalla se empieza de arriba, y esta en el MARCO: no era del tiquete"
  );

  const tiquete = readFileSync(join(RAIZ, "pages/ventas/TiqueteTermico.tsx"), "utf8");
  assert(
    /Imprimir/.test(tiquete) && /Nueva venta/.test(tiquete),
    "y el tiquete tiene sus dos acciones arriba: «Nueva venta» no existia"
  );

  // =================================================================
  console.log("\n5. Los agentes de IA se asignan desde donde se buscan");

  // Regresion del 2026-12-01: la funcion no se habia perdido, estaba en
  // la pestaña «Invitaciones» dentro de una columna «Especialidades».
  // Nadie iba a buscar ahi «asignarle un agente a la doctora».
  const personas = readFileSync(join(RAIZ, "pages/admin/Personas.tsx"), "utf8");
  assert(
    /AgentesDelMedico/.test(personas) && /Agentes de IA/.test(personas),
    "Personas tiene la seccion «Agentes de IA» de cada medico"
  );
  assert(
    /obtenerAccesos\(/.test(personas),
    "y muestra los que ya tiene sin abrir nada: asi se vio que la Dra. Demo no tenia ninguno"
  );

  const selector = readFileSync(join(RAIZ, "pages/workspace/AgentSelector.tsx"), "utf8");
  assert(
    / Personas . su nombre /.test(selector) &&
      !/Gestión de Médicos/.test(selector),
    "el vacio del area de trabajo manda al lugar que EXISTE, no a «Gestion de Medicos»"
  );

  const agentesIa = readFileSync(join(RAIZ, "pages/admin/Agentes.tsx"), "utf8");
  assert(
    /Asignar médicos/.test(agentesIa) && /Médicos con acceso/.test(agentesIa),
    "y la tarjeta del agente dice a quienes esta asignado, con su atajo"
  );

  // UNA SOLA PANTALLA (seccion 5 del prompt): `Medicos.tsx` se retiro.
  let quedaLaVieja = true;
  try {
    readFileSync(join(RAIZ, "pages/admin/Medicos.tsx"), "utf8");
  } catch {
    quedaLaVieja = false;
  }
  assert(!quedaLaVieja, "y no quedan dos pantallas para lo mismo: Medicos.tsx se retiro");

  // =================================================================
  console.log("\n6. Los modulos se habilitan desde la pantalla de plataforma");

  // Ajuste del 2026-12-01: se revierte la decision del prompt 01 de
  // habilitarlos solo por comando. El motivo de seguridad se mantiene y
  // se prueba por HTTP en `verificar_modulos_plataforma`: un admin de
  // clinica recibe 403.
  const detalleClinica = readFileSync(
    join(RAIZ, "pages/platform-admin/DetalleClinicaConsumo.tsx"),
    "utf8"
  );
  assert(
    /ModulosDeLaClinica/.test(detalleClinica),
    "el detalle de la clinica tiene la pestaña de modulos"
  );
  const pantallaModulos = readFileSync(
    join(RAIZ, "pages/platform-admin/ModulosDeLaClinica.tsx"),
    "utf8"
  );
  assert(
    /cambiarModuloDeClinica\(/.test(pantallaModulos),
    "y el interruptor llama al backend: no es un estado que se queda en la pantalla"
  );
  assert(
    /no borra nada/.test(pantallaModulos),
    "la pantalla dice que apagar NO borra datos: es lo que el cliente va a preguntar"
  );

  const listaClinicas = readFileSync(join(RAIZ, "pages/platform-admin/Clinicas.tsx"), "utf8");
  assert(
    /modulosPorClinica/.test(listaClinicas) && /Solo Vetline Ai/.test(listaClinicas),
    "la lista de clinicas muestra sus modulos, y «solo Vetline Ai» no es un dato que falta"
  );

  const auth = readFileSync(join(RAIZ, "hooks/useAuth.tsx"), "utf8");
  assert(
    /"\/auth\/me"/.test(auth) && /guardarModulos\(frescos\)/.test(auth),
    "y los modulos se releen de la base al cargar: antes solo se refrescaban al reentrar"
  );

  // =================================================================
  console.log("\n7. Nada de estados vacios falsos, y el rol real");

  // Defecto del 2026-12-01 encontrado en el navegador: la ventana de
  // agentes decia «la clinica no tiene ningun agente activo» cuando el
  // endpoint contestaba 404. Un vacio falso manda a buscar el problema
  // al lugar equivocado.
  const ventanaAgentes = readFileSync(
    join(RAIZ, "components/admin/AgentesDelMedico.tsx"),
    "utf8"
  );
  assert(
    /error !== null \?/.test(ventanaAgentes),
    "la ventana de agentes distingue «fallo» de «no hay ninguno»"
  );
  assert(
    /Volver a intentar/.test(ventanaAgentes),
    "y ofrece reintentar en vez de dejar a la persona sin salida"
  );

  const layoutPlataforma = readFileSync(
    join(RAIZ, "pages/platform-admin/PlatformAdminLayout.tsx"),
    "utf8"
  );
  assert(
    !/Soporte Nivel 3/.test(layoutPlataforma) && /ETIQUETA_ROL/.test(layoutPlataforma),
    "el panel de plataforma muestra el rol REAL: «Soporte Nivel 3» era fijo para todos"
  );

  const pantallaModulos2 = readFileSync(
    join(RAIZ, "pages/platform-admin/ModulosDeLaClinica.tsx"),
    "utf8"
  );
  assert(
    /puedeCambiar/.test(pantallaModulos2),
    "y el boton de modulos esta desactivado con su explicacion para quien no tiene permiso"
  );

  // =================================================================
  console.log("\n8. Todo vinculo que una funcion lee tiene un campo que lo llena");

  // LA REGLA QUE PIDIO MIGUEL, y la que faltaba: el chequeo de estados
  // huerfanos no ve este defecto, porque no hay un `useState` sin setter
  // cuando el formulario simplemente NO TIENE el campo.
  //
  // Dos casos reales, los dos del mismo dia:
  //
  //   - `tipos_cita.servicio_id` lo lee la reserva de paquetes al
  //     agendar, y el formulario de tipos pedia nombre, duracion y
  //     color: 108 tipos en la base, cero con servicio;
  //   - `fid_paquete_plantillas.codigo_tarifa_iva` lo lee el calculo del
  //     IVA, y el editor de paquetes no lo pedia: las tres plantillas de
  //     demostracion estaban sin tarifa y el paquete se vendia sin
  //     impuesto.
  //
  // El chequeo es por lista EXPLICITA y no por descubrimiento: una
  // heuristica que busque todas las columnas `*_id` del esquema marcaria
  // cientos de vinculos internos que ninguna pantalla tiene por que
  // llenar. Lo que vale la pena cuidar es lo que una funcion lee para
  // decidir dinero o reservas, y eso se escribe y se razona una vez.
  const VINCULOS: Array<{
    columna: string;
    loLee: string;
    pantalla: string;
    campo: RegExp;
  }> = [
    {
      columna: "tipos_cita.servicio_id",
      loLee: "la reserva de sesion al agendar (reservaDeSesion.ts)",
      pantalla: "pages/admin/ConfiguracionAgenda.tsx",
      campo: /servicio_id/,
    },
    {
      columna: "fid_paquete_plantillas.codigo_tarifa_iva",
      loLee: "el IVA de la linea del paquete (ventas/cuentas.ts)",
      pantalla: "pages/fidelizacion/PaquetesPestana.tsx",
      campo: /codigoTarifaIva/,
    },
    {
      columna: "fid_paquete_componentes.servicio_id",
      loLee: "que componente del paquete cubre un cargo (consumoPaquetes.ts)",
      pantalla: "pages/fidelizacion/PaquetesPestana.tsx",
      campo: /servicioId/,
    },
    {
      columna: "vta_cuentas.propietario_id",
      loLee: "los paquetes, el saldo a favor y el credito del cliente",
      pantalla: "pages/ventas/Cobro.tsx",
      campo: /asignarClienteDeCuenta/,
    },
  ];

  for (const v of VINCULOS) {
    let fuente = "";
    try {
      fuente = readFileSync(join(RAIZ, v.pantalla), "utf8");
    } catch {
      // Si la pantalla no existe, la asercion falla con su nombre.
    }
    assert(
      v.campo.test(fuente),
      `${v.columna} tiene campo en ${v.pantalla} — lo lee ${v.loLee}`
    );
  }

  console.log("\n" + (ok ? `TODO OK — ${total} aserciones.` : `HAY FALLOS — ${total} aserciones.`));
  process.exit(ok ? 0 : 1);
}

main();
