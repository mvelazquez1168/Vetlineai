// Verificador: LA APP DEL CLIENTE, FASE 1 — acceso y mascotas.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_app_cliente_fase1.ts
//
// SIN --transpile-only. Entra al conjunto que corre ANTES DE CADA
// DESPLIEGUE.
//
// ---------------------------------------------------------------------
// POR QUÉ ES POR HTTP Y NO LLAMANDO A LOS MÓDULOS
// ---------------------------------------------------------------------
//
// Porque lo que hay que probar es lo que un cliente puede HACER, y un
// cliente tiene una URL y un token, no una función. Las siete pruebas
// del punto 8 del prompt son todas de superficie: cambiar un id en la
// URL, llamar a un endpoint de la clínica con la sesión equivocada,
// probar un código mal cinco veces. Llamando a los módulos por dentro,
// ninguna de las siete probaría nada — se saltearía justo la capa que
// decide.
//
// LAS SIETE, en el orden del prompt:
//
//   1. un cliente no lee mascotas, vacunas ni carné de OTRO cliente ni
//      de OTRA clínica, cambiando identificadores;
//   2. una sesión de cliente no llama NINGÚN endpoint de la clínica;
//   3. con el módulo apagado, la API de la app no devuelve datos;
//   4. el código vence a los 10 minutos, se bloquea tras 5 intentos y
//      no revela si el correo existe;
//   5. en una clínica de demostración, el código SOLO sale a las
//      direcciones de la lista de prueba;
//   6. la página del QR no lleva correo, teléfono ni dirección, y deja
//      de funcionar al revocarla;
//   7. la ficha no devuelve ningún campo fuera del conjunto permitido.
//
// ---------------------------------------------------------------------
// LOS DATOS SE ARMAN ACÁ Y SE BORRAN ACÁ
// ---------------------------------------------------------------------
//
// Dos clínicas con dos clientes cada una, porque la mitad de las
// aserciones son sobre lo que NO se puede ver. Reusar la clínica de
// demostración habría hecho que el verificador dependa de lo que alguien
// más dejó en ella.

import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { CAMPOS_DE_LA_MASCOTA, CAMPOS_EXTRA_DE_LA_FICHA } from "../appCliente/datos";

const API = process.env.API_URL ?? "http://localhost:4000";
const PREFIJO = "probe-appcli";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

interface Respuesta {
  estado: number;
  cuerpo: unknown;
  texto: string;
}

async function pedir(
  ruta: string,
  opciones: { metodo?: string; token?: string | null; cuerpo?: unknown } = {}
): Promise<Respuesta> {
  const cabeceras: Record<string, string> = {};
  if (opciones.token) cabeceras.Authorization = `Bearer ${opciones.token}`;
  if (opciones.cuerpo !== undefined) cabeceras["Content-Type"] = "application/json";
  const r = await fetch(`${API}${ruta}`, {
    method: opciones.metodo ?? (opciones.cuerpo !== undefined ? "POST" : "GET"),
    headers: cabeceras,
    body: opciones.cuerpo !== undefined ? JSON.stringify(opciones.cuerpo) : undefined,
  });
  const texto = await r.text();
  let cuerpo: unknown = null;
  try {
    cuerpo = texto ? JSON.parse(texto) : null;
  } catch {
    cuerpo = null;
  }
  return { estado: r.status, cuerpo, texto };
}

async function limpiar() {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
  await pool.query(`DELETE FROM app_cli_correos_prueba WHERE email LIKE $1`, [`${PREFIJO}%`]);
}

interface Clinica {
  tenantId: string;
  slug: string;
}

async function crearClinica(
  sufijo: string,
  opciones: { conApp: boolean; demostracion?: boolean }
): Promise<Clinica> {
  const t = await pool.query<{ id: string; slug: string }>(
    `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria, es_demostracion)
     VALUES ($1,'activa',$2,'CR','America/Costa_Rica',$3) RETURNING id, slug`,
    [`${PREFIJO}-${sufijo}`, `${PREFIJO}-${sufijo}@probe.test`, opciones.demostracion === true]
  );
  const tenantId = t.rows[0].id;
  // `expediente` siempre: la app lee de él. `app_cliente`, según el caso.
  const modulos = opciones.conApp ? ["expediente", "app_cliente"] : ["expediente"];
  for (const m of modulos) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }
  return { tenantId, slug: t.rows[0].slug };
}

async function crearCliente(
  tenantId: string,
  nombre: string,
  email: string
): Promise<string> {
  const r = await pool.query<{ id: string }>(
    `INSERT INTO propietarios (tenant_id, nombre, email) VALUES ($1,$2,$3) RETURNING id`,
    [tenantId, nombre, email]
  );
  return r.rows[0].id;
}

async function crearMascota(
  tenantId: string,
  propietarioId: string,
  nombre: string,
  conVacuna: boolean
): Promise<string> {
  const numero = (
    await pool.query<{ n: number }>(
      `UPDATE tenants SET paciente_expediente_ultimo_numero =
         COALESCE(paciente_expediente_ultimo_numero, 0) + 1
       WHERE id = $1 RETURNING paciente_expediente_ultimo_numero AS n`,
      [tenantId]
    )
  ).rows[0].n;
  const p = await pool.query<{ id: string }>(
    `INSERT INTO pacientes
       (tenant_id, propietario_id, nombre, especie, raza, sexo, fecha_nacimiento,
        numero_expediente, estado, microchip, alerta_manejo, alergias)
     VALUES ($1,$2,$3,'Canino','Mestizo','macho', current_date - interval '3 years',
             $4,'activo','CHIP-SECRETO','Muerde si lo tocan','Penicilina')
     RETURNING id`,
    [tenantId, propietarioId, nombre, numero]
  );
  const pacienteId = p.rows[0].id;
  if (conVacuna) {
    await pool.query(
      // `origen_sistema` y no `registrado_por`: el CHECK
      // `cuidado_registrado_o_importado` exige uno de los dos, y este
      // verificador no tiene una persona de la clínica que la haya
      // aplicado. Marcarla como importada es, además, lo verdadero.
      `INSERT INTO cuidados_preventivos
         (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada, vacuna,
          origen_sistema)
       VALUES ($1,$2,'vacunacion', current_date - interval '400 days',
               current_date - interval '35 days', 'Antirrábica', 'probe')`,
      [tenantId, pacienteId]
    );
  }
  return pacienteId;
}

/**
 * Entra como un cliente y devuelve su token.
 *
 * Pide el código por HTTP —para que el camino real se ejercite— y
 * después **pisa el hash con el de un código conocido** desde la base.
 * Es la única forma: el código no se guarda, se guarda su SHA-256, y no
 * hay ninguna puerta trasera que lo devuelva (ni la va a haber). Lo que
 * se saltea es el correo, no la validación: el `POST /entrar` de abajo
 * pasa por exactamente el mismo código que un cliente de verdad.
 */
async function entrar(
  clinica: Clinica,
  email: string,
  codigo = "123456"
): Promise<string | null> {
  await pedir(`/api/app-cliente/publico/clinica/${clinica.slug}/codigo`, { cuerpo: { email } });
  await ponerCodigo(clinica.tenantId, email, codigo);
  const r = await pedir(`/api/app-cliente/publico/clinica/${clinica.slug}/entrar`, {
    cuerpo: { email, codigo },
  });
  const cuerpo = r.cuerpo as { token?: string } | null;
  return cuerpo?.token ?? null;
}

async function ponerCodigo(tenantId: string, email: string, codigo: string) {
  const { createHash } = await import("crypto");
  await pool.query(
    `UPDATE app_cli_codigos SET codigo_hash = $3, intentos = 0, bloqueado_en = NULL
      WHERE id = (SELECT id FROM app_cli_codigos
                   WHERE tenant_id = $1 AND email = $2
                   ORDER BY creado_en DESC LIMIT 1)`,
    [tenantId, email.toLowerCase(), createHash("sha256").update(codigo, "utf8").digest("hex")]
  );
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_app_cliente_fase1");
  await limpiar();

  const unaUrl = `${API}/api/health`;
  const salud = await fetch(unaUrl).catch(() => null);
  if (!salud || !salud.ok) {
    console.log(
      `[FALLO] El backend no responde en ${API}. Este verificador llama por HTTP: levántelo primero.`
    );
    process.exit(1);
  }

  // -------------------------------------------------------------------
  // EL ESCENARIO
  // -------------------------------------------------------------------
  const clinicaA = await crearClinica("a", { conApp: true });
  const clinicaB = await crearClinica("b", { conApp: true });
  const clinicaSinApp = await crearClinica("sinapp", { conApp: false });
  const clinicaDemo = await crearClinica("demo", { conApp: true, demostracion: true });

  const emailAna = `${PREFIJO}-ana@probe.test`;
  const emailBeto = `${PREFIJO}-beto@probe.test`;
  const emailOtraClinica = `${PREFIJO}-carla@probe.test`;

  const ana = await crearCliente(clinicaA.tenantId, "Ana", emailAna);
  const beto = await crearCliente(clinicaA.tenantId, "Beto", emailBeto);
  const carla = await crearCliente(clinicaB.tenantId, "Carla", emailOtraClinica);

  const perroDeAna = await crearMascota(clinicaA.tenantId, ana, "PerroDeAna", true);
  const perroDeBeto = await crearMascota(clinicaA.tenantId, beto, "PerroDeBeto", true);
  const perroDeCarla = await crearMascota(clinicaB.tenantId, carla, "PerroDeCarla", true);
  await crearCliente(clinicaSinApp.tenantId, "Dora", `${PREFIJO}-dora@probe.test`);

  const tokenAna = await entrar(clinicaA, emailAna);
  assert(tokenAna !== null, "1. Ana entra con su correo y su código", tokenAna ? "" : "sin token");
  if (!tokenAna) {
    console.log("Sin sesión no se puede seguir.");
    process.exit(1);
  }

  // ===================================================================
  console.log("\n=== 1. Un cliente no ve lo de otro cliente ni lo de otra clínica ===");
  // ===================================================================

  const miFicha = await pedir(`/api/app-cliente/mi/mascotas/${perroDeAna}`, { token: tokenAna });
  assert(miFicha.estado === 200, "Ana ve la ficha de SU mascota", miFicha.estado);

  const fichaDeBeto = await pedir(`/api/app-cliente/mi/mascotas/${perroDeBeto}`, {
    token: tokenAna,
  });
  assert(
    fichaDeBeto.estado === 404,
    "Ana NO ve la mascota de Beto, de su misma clínica, cambiando el id en la URL",
    fichaDeBeto.estado
  );
  assert(
    !fichaDeBeto.texto.includes("PerroDeBeto"),
    "y la respuesta no deja escapar el nombre"
  );

  const fichaDeOtraClinica = await pedir(`/api/app-cliente/mi/mascotas/${perroDeCarla}`, {
    token: tokenAna,
  });
  assert(
    fichaDeOtraClinica.estado === 404,
    "Ana NO ve una mascota de OTRA clínica",
    fichaDeOtraClinica.estado
  );

  const carneAjeno = await pedir(`/api/app-cliente/mi/mascotas/${perroDeBeto}/carne`, {
    token: tokenAna,
  });
  assert(carneAjeno.estado === 404, "ni el carné de la mascota de otro", carneAjeno.estado);

  const fotoAjena = await pedir(`/api/app-cliente/mi/mascotas/${perroDeBeto}/foto`, {
    token: tokenAna,
  });
  assert(fotoAjena.estado === 404, "ni su foto", fotoAjena.estado);

  const inicio = await pedir(`/api/app-cliente/mi/inicio`, { token: tokenAna });
  assert(
    inicio.estado === 200 &&
      inicio.texto.includes("PerroDeAna") &&
      !inicio.texto.includes("PerroDeBeto"),
    "Inicio trae SOLO las mascotas de Ana"
  );

  // ===================================================================
  console.log("\n=== 2. Una sesión de cliente no llega a ningún endpoint de la clínica ===");
  // ===================================================================

  // Una muestra de las rutas que más daño harían: el fichero de
  // clientes, el expediente, la agenda, la caja y el panel de
  // plataforma. Ninguna puede aceptar este token, y el motivo es
  // estructural: no lo firmó Keycloak.
  const rutasDeLaClinica = [
    "/api/pacientes",
    `/api/pacientes/${perroDeAna}`,
    "/api/propietarios",
    "/api/citas",
    "/api/inventario/productos",
    "/api/ventas/cuentas",
    "/api/admin/clinica",
    "/api/platform/clinicas",
    `/api/expediente/pacientes/${perroDeAna}/resumen`,
  ];
  for (const ruta of rutasDeLaClinica) {
    const r = await pedir(ruta, { token: tokenAna });
    assert(
      r.estado === 401 || r.estado === 403,
      `${ruta} rechaza la sesión de cliente`,
      r.estado
    );
  }

  // Y al revés: la sesión de cliente tampoco se puede usar para
  // escribir en la clínica.
  const intentoDeEscritura = await pedir(`/api/pacientes/${perroDeBeto}/carne/revocar`, {
    token: tokenAna,
    cuerpo: {},
  });
  assert(
    intentoDeEscritura.estado === 401 || intentoDeEscritura.estado === 403,
    "y tampoco puede revocar el carné de nadie (eso es de la clínica)",
    intentoDeEscritura.estado
  );

  // ===================================================================
  console.log("\n=== 3. Con el módulo apagado, la API no devuelve datos ===");
  // ===================================================================

  const marcaSinApp = await pedir(`/api/app-cliente/publico/clinica/${clinicaSinApp.slug}`);
  assert(
    marcaSinApp.estado === 200 && (marcaSinApp.cuerpo as { existe: boolean }).existe === false,
    "la clínica sin el módulo responde «no existe»",
    marcaSinApp.texto.slice(0, 80)
  );
  const marcaInventada = await pedir(`/api/app-cliente/publico/clinica/no-existe-${Date.now()}`);
  assert(
    marcaInventada.texto === marcaSinApp.texto,
    "y responde EXACTAMENTE lo mismo que un slug inventado: no es un directorio de clínicas"
  );

  const codigoSinApp = await pedir(
    `/api/app-cliente/publico/clinica/${clinicaSinApp.slug}/codigo`,
    { cuerpo: { email: `${PREFIJO}-dora@probe.test` } }
  );
  assert(codigoSinApp.estado === 404, "no se puede ni pedir un código", codigoSinApp.estado);

  // Y LA SESIÓN YA ABIERTA DEJA DE SERVIR cuando se apaga el módulo.
  // Es lo que `requiereModulo` en la ruta sola no daría.
  await pool.query(
    `UPDATE tenant_modulos SET estado = 'deshabilitado'
      WHERE tenant_id = $1 AND modulo = 'app_cliente'`,
    [clinicaA.tenantId]
  );
  const inicioApagado = await pedir(`/api/app-cliente/mi/inicio`, { token: tokenAna });
  assert(
    inicioApagado.estado === 403,
    "una sesión ABIERTA deja de servir en cuanto se apaga el módulo",
    inicioApagado.estado
  );
  assert(
    !inicioApagado.texto.includes("PerroDeAna"),
    "y no devuelve ni un dato en esa respuesta"
  );
  await pool.query(
    `UPDATE tenant_modulos SET estado = 'habilitado'
      WHERE tenant_id = $1 AND modulo = 'app_cliente'`,
    [clinicaA.tenantId]
  );

  // ===================================================================
  console.log("\n=== 4. El código: vencimiento, intentos y no revelar quién es cliente ===");
  // ===================================================================

  const emailQueNoExiste = `${PREFIJO}-fantasma@probe.test`;
  const r1 = await pedir(`/api/app-cliente/publico/clinica/${clinicaA.slug}/codigo`, {
    cuerpo: { email: emailAna },
  });
  const r2 = await pedir(`/api/app-cliente/publico/clinica/${clinicaA.slug}/codigo`, {
    cuerpo: { email: emailQueNoExiste },
  });
  assert(
    r1.estado === r2.estado && r1.texto === r2.texto,
    "la respuesta es IDÉNTICA para un correo registrado y para uno que no existe",
    `${r1.estado}/${r2.estado}`
  );

  // EL VENCIMIENTO. Se envejece la fila en la base en vez de esperar
  // diez minutos: lo que se prueba es que la consulta mira `vence_en`,
  // y eso no necesita un reloj real.
  await ponerCodigo(clinicaA.tenantId, emailAna, "111111");
  await pool.query(
    `UPDATE app_cli_codigos SET vence_en = now() - interval '1 minute'
      WHERE id = (SELECT id FROM app_cli_codigos WHERE tenant_id = $1 AND email = $2
                   ORDER BY creado_en DESC LIMIT 1)`,
    [clinicaA.tenantId, emailAna]
  );
  const vencido = await pedir(`/api/app-cliente/publico/clinica/${clinicaA.slug}/entrar`, {
    cuerpo: { email: emailAna, codigo: "111111" },
  });
  assert(
    vencido.estado === 401 && !(vencido.cuerpo as { token?: string })?.token,
    "un código vencido no entra",
    vencido.estado
  );

  // LOS CINCO INTENTOS.
  const emailTopes = `${PREFIJO}-topes@probe.test`;
  await crearCliente(clinicaA.tenantId, "Topes", emailTopes);
  await pedir(`/api/app-cliente/publico/clinica/${clinicaA.slug}/codigo`, {
    cuerpo: { email: emailTopes },
  });
  await ponerCodigo(clinicaA.tenantId, emailTopes, "222222");
  let ultimoFallo: Respuesta | null = null;
  for (let i = 0; i < 5; i++) {
    ultimoFallo = await pedir(`/api/app-cliente/publico/clinica/${clinicaA.slug}/entrar`, {
      cuerpo: { email: emailTopes, codigo: "000000" },
    });
  }
  assert(
    ultimoFallo !== null && /espere/i.test(String((ultimoFallo.cuerpo as { error?: string })?.error)),
    "al quinto intento fallido, espera de 15 minutos con un mensaje claro",
    (ultimoFallo?.cuerpo as { error?: string })?.error
  );
  // Y EL CÓDIGO BUENO TAMPOCO ENTRA mientras dura la espera: si entrara,
  // el tope no serviría para nada.
  const conElBuenoBloqueado = await pedir(
    `/api/app-cliente/publico/clinica/${clinicaA.slug}/entrar`,
    { cuerpo: { email: emailTopes, codigo: "222222" } }
  );
  assert(
    conElBuenoBloqueado.estado === 401,
    "y durante la espera, ni el código correcto entra",
    conElBuenoBloqueado.estado
  );

  // EL TOPE POR HORA.
  const emailHora = `${PREFIJO}-hora@probe.test`;
  await crearCliente(clinicaA.tenantId, "Hora", emailHora);
  let ultimoPedido: Respuesta | null = null;
  for (let i = 0; i < 6; i++) {
    ultimoPedido = await pedir(`/api/app-cliente/publico/clinica/${clinicaA.slug}/codigo`, {
      cuerpo: { email: emailHora },
    });
  }
  assert(
    ultimoPedido !== null && ultimoPedido.estado === 429,
    "el sexto código de la hora se rechaza",
    ultimoPedido?.estado
  );

  // ===================================================================
  console.log("\n=== 5. En una clínica de demostración, el código solo sale a la lista ===");
  // ===================================================================

  const emailDemoBloqueado = `${PREFIJO}-demo-bloqueado@probe.test`;
  const emailDemoPermitido = `${PREFIJO}-demo-permitido@probe.test`;
  await crearCliente(clinicaDemo.tenantId, "DemoBloqueado", emailDemoBloqueado);
  await crearCliente(clinicaDemo.tenantId, "DemoPermitido", emailDemoPermitido);
  await pool.query(
    `INSERT INTO app_cli_correos_prueba (email, nota) VALUES ($1, 'verificador')
     ON CONFLICT (email) DO NOTHING`,
    [emailDemoPermitido]
  );

  await pedir(`/api/app-cliente/publico/clinica/${clinicaDemo.slug}/codigo`, {
    cuerpo: { email: emailDemoBloqueado },
  });
  await pedir(`/api/app-cliente/publico/clinica/${clinicaDemo.slug}/codigo`, {
    cuerpo: { email: emailDemoPermitido },
  });

  const correos = await pool.query<{ destinatario: string; resultado: string; error: string | null }>(
    `SELECT destinatario, resultado, error FROM correos_enviados
      WHERE tenant_id = $1 AND tipo = 'codigo_acceso_app'
      ORDER BY enviado_en`,
    [clinicaDemo.tenantId]
  );
  const bloqueado = correos.rows.find((c) => c.destinatario === emailDemoBloqueado);
  const permitido = correos.rows.find((c) => c.destinatario === emailDemoPermitido);
  // «FRENADO», NO «FALLIDO» (migración 282). Un correo que el sistema
  // decide no mandar no es un correo que falló: se registraba como
  // fallido y la pantalla de Envíos lo contaba como una falla del
  // sistema. Esta aserción decía `=== "fallido"` y es la que avisó del
  // cambio al correr la cadena entera — que es exactamente para lo que
  // está.
  assert(
    bloqueado !== undefined && bloqueado.resultado === "frenado",
    "el código a una dirección que NO está en la lista no sale, y queda como «frenado»",
    bloqueado?.resultado
  );
  assert(
    bloqueado !== undefined && /demostración/i.test(bloqueado.error ?? ""),
    "y queda registrado con su motivo, no en silencio",
    bloqueado?.error?.slice(0, 60)
  );
  // `simulado` CUENTA COMO QUE SALIÓ, y es lo correcto: desde la
  // migración 247 un correo que no se manda de verdad porque
  // `CORREOS_APAGADOS` está puesto se registra `simulado` en vez de
  // mentir con `enviado`. Esta aserción pide lo contrario de la de
  // arriba —que la clínica de demostración NO frene a una dirección de
  // la lista de prueba—, y eso se cumple igual con los dos estados. En
  // desarrollo el valor real es `simulado`; en producción, `enviado`.
  assert(
    permitido !== undefined &&
      (permitido.resultado === "enviado" || permitido.resultado === "simulado"),
    "el código a una dirección de la lista SÍ sale",
    permitido?.resultado
  );

  // Y NINGÚN OTRO CORREO de esa clínica sale, esté o no la dirección en
  // la lista: la excepción es solo para el código de acceso.
  const { enviarCorreoTransaccional } = await import("../correos");
  const { conAlcanceTenant } = await import("../alcanceTenant");
  const otroCorreo = await conAlcanceTenant(clinicaDemo.tenantId, (db) =>
    enviarCorreoTransaccional(db, clinicaDemo.tenantId, emailDemoPermitido, "recordatorio_cita", {
      nombrePaciente: "X",
      fecha: "2026-12-10",
      hora: "10:00",
      medicoNombre: "Dra. Demo",
    },
      undefined,
      // `recordatorio_cita` está en LLEVA_ENLACE_DE_BAJA y
      // `construirCorreo` se NIEGA a armarlo sin enlace. Acá el enlace
      // es de relleno: lo que se prueba es que el correo no sale, no
      // qué dice.
      "https://ejemplo.test/baja"
    )
  );
  assert(
    otroCorreo.resultado === "frenado",
    "un recordatorio de cita de la clínica de demostración NO sale, ni a la lista de prueba",
    otroCorreo.resultado
  );

  // ===================================================================
  console.log("\n=== 6. La página del QR: sin datos de contacto, y revocable ===");
  // ===================================================================

  // Al cliente de la clínica A se le pone correo, teléfono y dirección,
  // que es justo lo que no puede salir.
  await pool.query(
    `UPDATE propietarios SET telefono = '8888-7777', direccion = 'Calle Falsa 123'
      WHERE id = $1`,
    [ana]
  );
  const carne = await pedir(`/api/app-cliente/mi/mascotas/${perroDeAna}/carne`, {
    token: tokenAna,
  });
  assert(carne.estado === 200, "Ana obtiene el carné de su mascota", carne.estado);
  const url = (carne.cuerpo as { urlVerificacion?: string })?.urlVerificacion ?? "";
  const token = url.split("/carne/")[1] ?? "";
  assert(token.length > 20, "y el enlace lleva un token largo", token.length);

  const publica = await pedir(`/api/app-cliente/publico/carne/${token}`);
  assert(publica.estado === 200 && (publica.cuerpo as { valido: boolean }).valido === true,
    "la página pública del QR lo da por válido");
  for (const [que, valor] of [
    ["el correo", emailAna],
    ["el teléfono", "8888-7777"],
    ["la dirección", "Calle Falsa 123"],
    ["la identificación", "CHIP-SECRETO"],
  ]) {
    assert(
      !publica.texto.includes(valor),
      `la página del QR NO lleva ${que}`,
      publica.texto.includes(valor) ? "LO LLEVA" : ""
    );
  }
  for (const interno of [perroDeAna, ana, clinicaA.tenantId]) {
    assert(
      !publica.texto.includes(interno),
      "ni ningún identificador interno",
      publica.texto.includes(interno) ? interno : ""
    );
  }
  // El carné SÍ trae lo que un carné tiene que traer.
  assert(publica.texto.includes("PerroDeAna"), "pero sí la mascota");
  assert(publica.texto.includes("Antirrábica"), "y su vacuna");

  // UN TOKEN INVENTADO responde lo mismo que uno revocado: «no válido».
  const inventado = await pedir(`/api/app-cliente/publico/carne/${"z".repeat(43)}`);
  assert(
    (inventado.cuerpo as { valido?: boolean })?.valido === false,
    "un token inventado no es válido",
    inventado.estado
  );

  // REVOCAR. Se hace por la base y no por la ruta de la clínica porque
  // esa exige una sesión de Keycloak, que este verificador no tiene; lo
  // que se prueba es que la PÁGINA PÚBLICA deja de servir el carné.
  const { revocarCarnesDeMascota } = await import("../appCliente/carne");
  const cortados = await conAlcanceTenant(clinicaA.tenantId, (db) =>
    revocarCarnesDeMascota(db, clinicaA.tenantId, perroDeAna, null)
  );
  assert(cortados >= 1, "la clínica corta el enlace del carné", cortados);
  const trasRevocar = await pedir(`/api/app-cliente/publico/carne/${token}`);
  assert(
    (trasRevocar.cuerpo as { valido?: boolean })?.valido === false,
    "y la página del QR deja de mostrarlo"
  );
  assert(
    trasRevocar.texto === inventado.texto,
    "respondiendo LO MISMO que un token inventado: no confirma que exista esa mascota"
  );

  // ===================================================================
  console.log("\n=== 7. La ficha no devuelve ningún campo fuera del conjunto permitido ===");
  // ===================================================================

  const ficha = await pedir(`/api/app-cliente/mi/mascotas/${perroDeAna}`, { token: tokenAna });
  const mascota = (ficha.cuerpo as { mascota?: Record<string, unknown> })?.mascota ?? {};
  // LAS DOS LISTAS SE IMPORTAN, NO SE COPIAN. Los tres campos que
  // agrega la ficha estaban escritos a mano acá, y la fase 2 les sumó
  // tres más: el verificador falló por su propia copia vieja y no por
  // un campo de más en la respuesta. Un dato en dos lugares es un
  // defecto aunque hoy coincidan.
  const permitidos = new Set<string>([...CAMPOS_DE_LA_MASCOTA, ...CAMPOS_EXTRA_DE_LA_FICHA]);
  const deMas = Object.keys(mascota).filter((k) => !permitidos.has(k));
  assert(
    deMas.length === 0,
    "la ficha no trae ningún campo que no esté declarado",
    deMas.join(", ")
  );

  // Y LOS TRES DATOS INTERNOS que la mascota de prueba tiene cargados a
  // propósito no aparecen por ningún lado de la respuesta.
  for (const [que, valor] of [
    ["el microchip", "CHIP-SECRETO"],
    ["la alerta de manejo", "Muerde si lo tocan"],
    ["las alergias", "Penicilina"],
  ]) {
    assert(!ficha.texto.includes(valor), `la ficha NO expone ${que}`);
  }
  const inicioOtraVez = await pedir(`/api/app-cliente/mi/inicio`, { token: tokenAna });
  for (const valor of ["CHIP-SECRETO", "Muerde si lo tocan", "Penicilina"]) {
    assert(!inicioOtraVez.texto.includes(valor), "ni Inicio tampoco");
  }

  // Y EL CONTRATO QUE EL FRONTEND LEE es el mismo que este verificador
  // comprueba: si alguien agrega un campo a la respuesta sin agregarlo a
  // la lista, esto falla.
  const contrato = await pedir(`/api/app-cliente/mi/campos-permitidos`, { token: tokenAna });
  const declarados = (contrato.cuerpo as { mascota?: string[] })?.mascota ?? [];
  assert(
    declarados.length === CAMPOS_DE_LA_MASCOTA.length,
    "el contrato que sirve la API es el mismo del módulo",
    `${declarados.length} vs ${CAMPOS_DE_LA_MASCOTA.length}`
  );

  // ===================================================================
  console.log("\n=== 8. Cerrar sesión ===");
  // ===================================================================

  const salir = await pedir(`/api/app-cliente/mi/salir`, { token: tokenAna, cuerpo: {} });
  assert(salir.estado === 200, "el cliente cierra su sesión", salir.estado);
  const despues = await pedir(`/api/app-cliente/mi/inicio`, { token: tokenAna });
  assert(
    despues.estado === 401,
    "y el token deja de servir en el acto, sin esperar los 30 días",
    despues.estado
  );

  await limpiar();
  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones.`);
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  await limpiar().catch(() => undefined);
  await pool.end();
  process.exit(1);
});
