// Verificador: MIGRACIÓN DESDE DIGITAL VET — prompts 21 y 21b.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_migracion_dv.ts
//
// SIN `--transpile-only`.
//
// ---------------------------------------------------------------------
// LO QUE SE PRUEBA, Y CON QUÉ
// ---------------------------------------------------------------------
//
// **Solo con archivos sintéticos.** Los datos reales de Medicavet no
// entran al repositorio ni a esta máquina: se cargan una sola vez, en
// la nube, con la confirmación de Miguel. Lo que se prueba acá es el
// GUION, con tablas HTML armadas a mano que tienen a propósito los
// mismos defectos que los archivos reales: entidades sin decodificar,
// el encabezado repetido en cada página, identificaciones de largo
// raro, teléfonos imposibles y nombres de dueño ambiguos.
//
// LA PRUEBA MÁS IMPORTANTE es la última: con la marca de migración
// puesta, **ningún trabajo nocturno le escribe a nadie**. Cargar 2 800
// clientes reales con sus mascotas y que al día siguiente salgan
// cumpleaños y recordatorios de vacunas vencidas sería el peor
// resultado posible de este trabajo.
import fs from "fs";
import os from "os";
import path from "path";
import { pool } from "../db";
import { fechaEnZona, hoyEnLaClinica, zonaDeLaClinica } from "../fecha";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  decodificarEntidades,
  leerTablaHtml,
  normalizarFecha,
  normalizarIdentificacion,
  normalizarNombre,
  normalizarTelefono,
  vacioSiNoAporta,
} from "../migracion/lectores";
import { emitirNotificacion } from "../notificaciones";
import { correrEtapa1, informeEtapa1 } from "../migracion/etapa1";
import {
  COLAS,
  asignarDuenoDePaciente,
  colasDeMigracion,
  estadoDeMigracion,
  liberarEnvios,
  pendientesDeCola,
  volverAApagarEnvios,
} from "../migracion/estado";

const PREFIJO = "probe-migracion";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/**
 * Una tabla HTML como las que exporta la grilla de Digital Vet.
 *
 * CON SUS DEFECTOS A PROPÓSITO: el encabezado se repite —la grilla lo
 * imprime una vez por página— y los acentos vienen como entidades.
 * Probar con un archivo limpio sería probar otra cosa.
 */
function tablaDePrueba(celularDeMaria = "8888-1234"): string {
  const encabezado =
    "<tr><th>Id</th><th>Identificaci&#243;n</th><th>Nombre</th><th>Tel Cel.</th><th>Email</th><th>Fecha Ingreso</th></tr>";
  return `<html><body><table id="MainContent_grid_datos">
${encabezado}
<tr><td>1383</td><td>1-0888-0999</td><td>Mar&#237;a Jos&#233; Rodr&#237;guez</td><td>${celularDeMaria}</td><td>MARIA@EJEMPLO.COM</td><td>14/03/2019</td></tr>
<tr><td>1384</td><td>3101123456</td><td>Veterinaria del Sur S.A.</td><td>+506 2222 3333</td><td></td><td>02/08/2021</td></tr>
${encabezado}
<tr><td>1385</td><td>123456</td><td>Juan P&#233;rez</td><td>22-33</td><td>juan@ejemplo.com</td><td></td></tr>
<tr><td>1386</td><td>1-0888-0999</td><td>Maria Jose Rodriguez Mora</td><td>8888-5555</td><td></td><td>01/06/2022</td></tr>
<tr><td></td><td></td><td></td><td></td><td></td><td></td></tr>
</table></body></html>`;
}

/** Pacientes: uno con dueno claro, uno ambiguo, uno fallecido. */
function pacientesDePrueba(): string {
  const enc =
    // «Altura» y «caracteristicas especiales» SON LAS DOS QUE VAN A NOTAS.
    // Faltaban en la tabla de prueba, y por eso la asercion de que las
    // notas llegan a su campo no se podia comprobar: sin esas columnas
    // `notasDeDigitalVet` devuelve null y no hay nada que mover.
    "<tr><th>expediente</th><th>nombre mascota</th><th>Especie</th><th>Raza</th><th>Sexo</th>" +
    "<th>nombre due&#241;o</th><th>estado mascota</th><th>Altura</th>" +
    "<th>caracteristicas especiales</th></tr>";
  return `<html><body><table>
${enc}
<tr><td>801</td><td>Toby</td><td>Perro</td><td>Golden Retriever</td><td>M</td><td>Mar&#237;a Jos&#233; Rodr&#237;guez</td><td></td><td>MEDIANO</td><td>Come h&#237;gado</td></tr>
<tr><td>802</td><td>Luna</td><td>Gato</td><td>SRD</td><td>H</td><td>Nombre Que No Existe</td><td></td><td>PEQUE&#209;O</td><td></td></tr>
<tr><td>803</td><td>Rocky</td><td>Perro</td><td>Pastor Aleman</td><td>M</td><td>Juan P&#233;rez</td><td>FALLECIDO</td><td></td><td></td></tr>
</table></body></html>`;
}

/** Servicios: dos de verdad y la fila de TOTAL, que no lo es. */
function serviciosDePrueba(): string {
  const enc =
    "<tr><th>Servicio</th><th>Cantidad</th><th>Sub Total</th><th>% impuesto</th><th>Total</th></tr>";
  return `<html><body><table>
${enc}
<tr><td>CONSULTA GENERAL</td><td>120</td><td>1,800,000</td><td>4%</td><td>1,872,000</td></tr>
<tr><td>VACUNA M&#218;LTIPLE</td><td>80</td><td>960,000</td><td>13%</td><td>1,084,800</td></tr>
<tr><td>TOTAL</td><td>200</td><td>2,760,000</td><td></td><td>2,956,800</td></tr>
</table></body></html>`;
}

async function main(): Promise<void> {
  exigirEntornoDeDesarrollo("verificar_migracion_dv");
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);

  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "mig-dv-"));
  const archivo = path.join(carpeta, "Clientes.xls");
  fs.writeFileSync(archivo, tablaDePrueba(), "utf8");

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  // Quien aprieta el interruptor. Tiene que ser una persona REAL de la
  // base porque `envios_liberados_por` es una llave foránea: es
  // justamente lo que hace que la decisión tenga nombre.
  const personaId = (
    await pool.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, es_admin_clinica, estado)
       VALUES ($1,'Quien aprieta el boton',$2,'probe',false,true,'activo') RETURNING id`,
      [tenantId, `${PREFIJO}-admin@probe.test`]
    )
  ).rows[0].id;

  try {
    // =================================================================
    console.log("\n=== 1. Leer la tabla HTML que dice ser .xls ===");
    // =================================================================
    const filas = leerTablaHtml(archivo, "clientes de prueba");
    assert(
      filas.length === 4,
      "se leen las 4 filas de datos: el encabezado repetido y la fila vacía no cuentan",
      filas.length
    );
    assert(
      filas[0]["Nombre"] === "María José Rodríguez",
      "las entidades se decodifican: «María José Rodríguez»",
      filas[0]["Nombre"]
    );
    assert(
      Object.keys(filas[0]).includes("Identificación"),
      "y también en el nombre de la columna",
      Object.keys(filas[0]).join(", ")
    );
    assert(
      decodificarEntidades("A&amp;#243;B") === "A&#243;B",
      "`&amp;` se desescapa AL FINAL: un `&amp;#243;` del origen no se convierte en una ó inventada"
    );

    // =================================================================
    console.log("\n=== 2. Identificaciones ===");
    // =================================================================
    const fisica = normalizarIdentificacion("1-0888-0999");
    assert(
      fisica.numero === "108880999" && fisica.tipo === "01" && !fisica.porRevisar,
      "nueve dígitos: cédula física, sin guiones",
      fisica
    );
    assert(
      normalizarIdentificacion("3101123456").tipo === "02",
      "diez dígitos: cédula jurídica"
    );
    const corta = normalizarIdentificacion("123456");
    assert(
      corta.numero === "123456" && corta.porRevisar,
      "SEIS DÍGITOS SE CARGA IGUAL y se marca por revisar: dejar afuera al cliente no arregla el dato",
      corta.problema
    );
    assert(
      normalizarIdentificacion("12345678901").porRevisar,
      "once dígitos: DIMEX o NITE, hay que confirmarlo"
    );

    // =================================================================
    console.log("\n=== 3. Teléfonos ===");
    // =================================================================
    assert(normalizarTelefono("8888-1234").e164 === "+50688881234", "ocho dígitos: se le pone +506");
    assert(
      normalizarTelefono("+506 2222 3333").e164 === "+50622223333",
      "ya con código de país: se respeta"
    );
    // SIETE DÍGITOS SÍ ES UN TELÉFONO al que le falta uno —los fijos
    // viejos de Costa Rica, de antes de 2008— y va a la cola para que
    // alguien lo corrija llamando al cliente.
    const fijoViejo = normalizarTelefono("222-3344");
    assert(
      fijoViejo.e164 === null && fijoViejo.problema !== null && !fijoViejo.noEraUnTelefono,
      "siete dígitos: NO se inventa el octavo, y va a la cola para corregirlo",
      fijoViejo.problema
    );
    // CUATRO DÍGITOS NO ES UN TELÉFONO MAL ESCRITO: es un residuo del
    // export (punto 29). No va a la cola —no hay nada que corregir— y
    // se cuenta aparte. Medido en Medicavet: 99 de los 100 casos de esa
    // cola eran esto, y 505 celdas traían el valor «20».
    const residuo = normalizarTelefono("22-33");
    assert(
      residuo.e164 === null && residuo.problema === null && residuo.noEraUnTelefono,
      "cuatro dígitos: no es un teléfono, no ensucia la cola de los que hay que corregir",
      residuo
    );
    const vacio = normalizarTelefono("");
    assert(
      vacio.e164 === null && vacio.problema === null && !vacio.noEraUnTelefono,
      "vacío no es un problema ni un residuo: es un vacío"
    );

    // =================================================================
    console.log("\n=== 4. Nombres, fechas y «NO REGISTRA» ===");
    // =================================================================
    assert(
      normalizarNombre("  María  José   RODRÍGUEZ ") === "maria jose rodriguez",
      "el nombre se normaliza para poder unir pacientes con dueños"
    );
    assert(normalizarFecha("03/12/2026") === "2026-12-03", "fecha día/mes/año");
    assert(normalizarFecha("3-2-26") === "2026-02-03", "con guiones y año de dos dígitos");
    assert(normalizarFecha("ND") === null, "«ND» no es una fecha");
    // EL NÚMERO DE SERIE DE EXCEL. Las fechas del archivo de ventas de
    // Medicavet vienen así, y sin esto se perdían las 49 005 líneas en
    // silencio: el guion leía el archivo entero, no fallaba, e
    // informaba cero ventas.
    assert(
      normalizarFecha("43837") === "2020-01-07",
      // El ancla: 2020-01-01 es la serie 43831. Se comprueba contra ese
      // número y no contra lo que uno recuerda, que es como la primera
      // versión de esta aserción quedó corrida siete días.
      "el número de serie de Excel 43837 es el 7 de enero de 2020",
      normalizarFecha("43837")
    );
    assert(
      normalizarFecha("46022") === "2025-12-31",
      "y 46022 es el 31 de diciembre de 2025 (46023 es el 1 de enero de 2026)",
      normalizarFecha("46022")
    );
    assert(
      normalizarFecha("12345") === null,
      "pero un número fuera del rango de fechas razonables NO se adivina",
      normalizarFecha("12345")
    );
    assert(normalizarFecha("31/31/2026") === null, "y una fecha imposible tampoco se adivina");
    assert(vacioSiNoAporta("NO REGISTRA") === null, "«NO REGISTRA» es vacío");
    assert(vacioSiNoAporta("Barrio Escalante") === "Barrio Escalante", "y una dirección no");

    // =================================================================
    console.log("\n=== 5. CON LA MARCA DE MIGRACIÓN NO SALE NADA ===");
    // =================================================================
    const propietarioId = await conAlcanceTenant(tenantId, async (db) => {
      const p = (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono, email, origen_sistema, origen_id, importado_en)
           VALUES ($1,'Dueño importado','88880003',$2,'digital_vet','9001',now()) RETURNING id`,
          [tenantId, `${PREFIJO}-dueno@probe.test`]
        )
      ).rows[0].id;
      await db.query(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, estado, numero_expediente,
                                origen_sistema, origen_id, importado_en)
         VALUES ($1,$2,'Importado','perro','activo',1,'digital_vet','9801',now())`,
        [tenantId, p]
      );
      return p;
    });

    const intentarAviso = async (): Promise<string> => {
      const id = await conAlcanceTenant(tenantId, (db) =>
        emitirNotificacion(db, {
          tenantId,
          tipo: "confirmacion_cita",
          destinatarioTipo: "propietario",
          destinatarioId: propietarioId,
          asunto: "Prueba de la marca de migración",
          contenido: "Prueba.",
          datosCorreo: {
            nombrePaciente: "Importado",
            fecha: "9 de diciembre",
            hora: "09:00",
            medicoNombre: "Prueba",
          },
        })
      );
      const r = await pool.query<{ error: string | null }>(
        `SELECT error FROM notificaciones WHERE id = $1`,
        [id]
      );
      return r.rows[0]?.error ?? "";
    };

    await pool.query(`UPDATE tenants SET migracion_en_curso = true WHERE id = $1`, [tenantId]);
    const conMarca = await intentarAviso();
    assert(
      conMarca.includes("Migración en curso"),
      "con la marca puesta, el aviso se REGISTRA pero no sale",
      conMarca.slice(0, 70)
    );

    await pool.query(`UPDATE tenants SET migracion_en_curso = false WHERE id = $1`, [tenantId]);
    const sinMarca = await intentarAviso();
    assert(
      !sinMarca.includes("Migración en curso"),
      "y al levantarla, el mismo aviso ya no lo frena la migración",
      sinMarca.slice(0, 70) || "(sin freno)"
    );

    // =================================================================
    console.log("\n=== 6. La reejecución no duplica ===");
    // =================================================================
    let choco = false;
    try {
      await conAlcanceTenant(tenantId, (db) =>
        db
          .query(
            `INSERT INTO propietarios (tenant_id, nombre, telefono, origen_sistema, origen_id)
             VALUES ($1,'Dueño importado otra vez','88880004','digital_vet','9001')`,
            [tenantId]
          )
          .then(() => undefined)
      );
    } catch {
      choco = true;
    }
    assert(
      choco,
      "cargar dos veces el MISMO id de origen choca contra el índice: es lo que hace segura la reejecución"
    );

    const otroOrigen = await conAlcanceTenant(tenantId, async (db) => {
      const r = await db.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono, origen_sistema, origen_id)
         VALUES ($1,'Otro importado','88880005','digital_vet','9002') RETURNING id`,
        [tenantId]
      );
      return r.rows[0].id;
    });
    assert(Boolean(otroOrigen), "y otro id de origen entra sin problema");

    const sinOrigen = await conAlcanceTenant(tenantId, async (db) => {
      await db.query(
        `INSERT INTO propietarios (tenant_id, nombre, telefono) VALUES ($1,'A mano uno','88880006')`,
        [tenantId]
      );
      const r = await db.query(
        `INSERT INTO propietarios (tenant_id, nombre, telefono) VALUES ($1,'A mano dos','88880007')
         RETURNING id`,
        [tenantId]
      );
      return r.rows[0].id;
    });
    assert(
      Boolean(sinOrigen),
      "dos clientes creados A MANO no chocan entre sí: el índice es parcial, solo para lo importado"
    );
    // =================================================================
    console.log("\n=== 7. El guion completo, de punta a punta ===");
    // =================================================================
    //
    // Con tres archivos sinteticos: clientes, pacientes --uno con dueno
    // claro, uno ambiguo y uno sin dueno-- y servicios. Se corre primero
    // el ENSAYO, que no puede escribir ni una fila, y despues la
    // aplicacion.
    fs.writeFileSync(path.join(carpeta, "pacientes.xls"), pacientesDePrueba(), "utf8");
    fs.writeFileSync(path.join(carpeta, "ventasxservicio.xls"), serviciosDePrueba(), "utf8");

    const contar = async (tabla: string): Promise<number> => {
      const r = await pool.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM ${tabla} WHERE tenant_id = $1`,
        [tenantId]
      );
      return Number(r.rows[0].n);
    };
    const clientesAntes = await contar("propietarios");
    const pacientesAntes = await contar("pacientes");

    const ensayo = await conAlcanceTenant(tenantId, (db) =>
      correrEtapa1(db, { carpeta, tenantId, modo: "ensayo" })
    );
    assert(
      (await contar("propietarios")) === clientesAntes &&
        (await contar("pacientes")) === pacientesAntes,
      "EL ENSAYO NO ESCRIBE NI UNA FILA en las tablas reales",
      { clientes: await contar("propietarios"), antes: clientesAntes }
    );
    assert(
      ensayo.resumen.clientes.leidos === 4,
      "y aun asi cuenta todo: 4 clientes leidos",
      ensayo.resumen.clientes.leidos
    );
    assert(
      ensayo.resumen.pacientes.porAsignarDueno === 1,
      "y la cola de pacientes sin dueno da EXACTAMENTE 1: solo Luna, cuyo dueno no existe",
      ensayo.resumen.pacientes.porAsignarDueno
    );
    assert(
      ensayo.resumen.pacientes.unidosADueno === 2,
      "EL ENSAYO DA LOS MISMOS NUMEROS QUE LA APLICACION: 2 pacientes unidos a su dueno. " +
        "Miguel decide sobre este informe, asi que no puede asustar de mas",
      ensayo.resumen.pacientes.unidosADueno
    );

    const aplicado = await conAlcanceTenant(tenantId, (db) =>
      correrEtapa1(db, { carpeta, tenantId, modo: "aplicado" })
    );
    assert(
      (await contar("propietarios")) > clientesAntes,
      "la aplicacion si escribe",
      await contar("propietarios")
    );
    assert(
      aplicado.resumen.pacientes.creados >= 1,
      "con su paciente unido al dueno por el nombre",
      aplicado.resumen.pacientes.creados
    );
    assert(
      aplicado.resumen.pacientes.fallecidos === 1,
      "el fallecido se reconoce y se carga como fallecido",
      aplicado.resumen.pacientes.fallecidos
    );
    assert(
      aplicado.resumen.servicios.creados === 2 && aplicado.resumen.servicios.sinCabys === 2,
      "dos servicios cargados, los dos sin CABYS --la fila de TOTAL no es un servicio--",
      aplicado.resumen.servicios
    );

    const pendientes = await pool.query<{ cola: string; n: string }>(
      `SELECT cola, count(*)::text AS n FROM mig_pendientes WHERE tenant_id = $1 GROUP BY cola ORDER BY cola`,
      [tenantId]
    );
    // LA IDENTIFICACIÓN REPETIDA: dos fichas con el mismo documento.
    const repetida = await pool.query<{ n: string; con_numero: string }>(
      `SELECT count(*)::text AS n,
              count(*) FILTER (WHERE numero_identificacion = '108880999')::text AS con_numero
         FROM propietarios WHERE tenant_id = $1 AND origen_id IN ('1383', '1386')`,
      [tenantId]
    );
    assert(
      repetida.rows[0].n === "2",
      "LAS DOS FICHAS CON LA MISMA IDENTIFICACIÓN SE CARGAN: descartar una sería perder a un cliente",
      repetida.rows[0].n
    );
    assert(
      repetida.rows[0].con_numero === "1",
      "pero solo UNA se queda con el número: el índice único es de la clínica, no del origen",
      repetida.rows[0].con_numero
    );
    const colaDup = await pool.query<{ detalle: string }>(
      `SELECT detalle FROM mig_pendientes
        WHERE tenant_id = $1 AND cola = 'posible_duplicado' AND origen_id = '1386'`,
      [tenantId]
    );
    assert(
      (colaDup.rows[0]?.detalle ?? "").includes("108880999"),
      "y la otra queda en la cola CON el número escrito, para que alguien decida",
      colaDup.rows[0]?.detalle?.slice(0, 90)
    );

    assert(
      pendientes.rows.length >= 3,
      "y las colas de Calidad de datos quedaron cargadas",
      pendientes.rows.map((x) => `${x.cola}=${x.n}`).join(", ")
    );

    // --- La segunda corrida no duplica ------------------------------
    const clientesTrasAplicar = await contar("propietarios");
    const pacientesTrasAplicar = await contar("pacientes");
    await conAlcanceTenant(tenantId, (db) =>
      correrEtapa1(db, { carpeta, tenantId, modo: "aplicado" })
    );
    assert(
      (await contar("propietarios")) === clientesTrasAplicar &&
        (await contar("pacientes")) === pacientesTrasAplicar,
      "CORRERLO DOS VECES NO DUPLICA NADA: ni un cliente ni un paciente de mas",
      { clientes: await contar("propietarios"), pacientes: await contar("pacientes") }
    );

    // --- El informe no lleva datos personales -----------------------
    const informe = informeEtapa1(aplicado.resumen, "aplicado");
    assert(
      !informe.includes("Rodríguez") && !informe.includes("88881234") && !informe.includes("@"),
      "EL INFORME NO TIENE DATOS PERSONALES: ni nombres, ni telefonos, ni correos"
    );
    assert(
      informe.includes("Sin ningún contacto") && informe.includes("Por asignar dueño"),
      "pero si lo que hay que decidir"
    );

    // =================================================================
    console.log("\n=== 8. LA ANTIGÜEDAD DEL CLIENTE ES LA DE DIGITAL VET ===");
    // =================================================================
    //
    // Sin esto, 2 800 clientes de seis años nacen hoy y la bienvenida
    // del 15a les escribe a todos.
    const ingreso = await pool.query<{ ingreso: string; nombre: string }>(
      `SELECT creado_en::date::text AS ingreso, nombre FROM propietarios
        WHERE tenant_id = $1 AND origen_id = '1383'`,
      [tenantId]
    );
    assert(
      ingreso.rows[0]?.ingreso === "2019-03-14",
      "el cliente que Digital Vet dice que entró el 14/03/2019 entra con esa fecha, no con la de hoy",
      ingreso.rows[0]?.ingreso
    );
    // EL DIA SE CONVIERTE A LA ZONA DE LA CLINICA ANTES DE COMPARAR.
    //
    // `creado_en::date` leido por este pool da el dia **en UTC** —la
    // conexion de administracion corre en UTC— y se comparaba contra
    // `hoyEnLaClinica`, que da el de Costa Rica. Despues de las 18:00
    // locales son dos dias distintos y esta asercion fallaba sola, sin
    // que nadie hubiera tocado la importacion. Lo encontro la cadena
    // corriendo a las 21:08.
    //
    // Es el mismo D-018 de siempre, esta vez entre dos conexiones con
    // husos distintos.
    const sinFecha = await pool.query<{ creado_en: Date }>(
      `SELECT creado_en FROM propietarios
        WHERE tenant_id = $1 AND origen_id = '1385'`,
      [tenantId]
    );
    const zonaDeLaClinicaDeLaPrueba = await zonaDeLaClinica(pool, tenantId);
    const ingresoEnLaClinica = sinFecha.rows[0]
      ? fechaEnZona(sinFecha.rows[0].creado_en, zonaDeLaClinicaDeLaPrueba)
      : null;
    assert(
      ingresoEnLaClinica === (await hoyEnLaClinica(pool, tenantId)),
      "y el que no trae fecha de ingreso entra con la de hoy, sin inventarse una",
      ingresoEnLaClinica
    );

    const evento = await pool.query<{ n: string; resumen: string | null; cuando: string }>(
      `SELECT count(*)::text AS n, min(i.resumen) AS resumen, min(i.ocurrido_en)::date::text AS cuando
         FROM crm_interacciones i JOIN propietarios p ON p.id = i.propietario_id
        WHERE i.tenant_id = $1 AND p.origen_id = '1383' AND i.tipo = 'cliente_registrado'`,
      [tenantId]
    );
    assert(
      evento.rows[0].n === "1" &&
        (evento.rows[0].resumen ?? "").includes("Digital Vet") &&
        evento.rows[0].cuando === "2019-03-14",
      "y la línea de tiempo tiene UN solo evento de registro, en su fecha real, diciendo de dónde vino",
      evento.rows[0]
    );

    // =================================================================
    console.log("\n=== 9. LA SEGUNDA CORRIDA CON EL ORIGEN CAMBIADO ===");
    // =================================================================
    //
    // Es el caso difícil de la reejecución: el origen cambió un dato y
    // la clínica, mientras tanto, corrigió otro. Hay que actualizar lo
    // primero sin pisar lo segundo.

    // (a) El origen cambia el celular de María y NADIE lo tocó acá.
    fs.writeFileSync(archivo, tablaDePrueba("8888-9999"), "utf8");
    const segunda = await conAlcanceTenant(tenantId, (db) =>
      correrEtapa1(db, { carpeta, tenantId, modo: "aplicado" })
    );
    const maria = await pool.query<{ telefono: string }>(
      `SELECT telefono FROM propietarios WHERE tenant_id = $1 AND origen_id = '1383'`,
      [tenantId]
    );
    assert(
      maria.rows[0]?.telefono === "+50688889999",
      "el celular que cambió EN EL ORIGEN y que nadie editó acá SE ACTUALIZA",
      maria.rows[0]?.telefono
    );
    assert(
      segunda.resumen.clientes.actualizados === 1 && segunda.resumen.conflictos === 0,
      "y se cuenta como actualización, no como conflicto",
      { actualizados: segunda.resumen.clientes.actualizados, conflictos: segunda.resumen.conflictos }
    );

    // (b) Ahora la clínica lo corrige a mano Y el origen vuelve a
    //     cambiar. No se puede pisar el trabajo de la clínica.
    await pool.query(
      `UPDATE propietarios SET telefono = '+50677770000' WHERE tenant_id = $1 AND origen_id = '1383'`,
      [tenantId]
    );
    fs.writeFileSync(archivo, tablaDePrueba("8888-7777"), "utf8");
    const tercera = await conAlcanceTenant(tenantId, (db) =>
      correrEtapa1(db, { carpeta, tenantId, modo: "aplicado" })
    );
    const mariaTrasConflicto = await pool.query<{ telefono: string }>(
      `SELECT telefono FROM propietarios WHERE tenant_id = $1 AND origen_id = '1383'`,
      [tenantId]
    );
    assert(
      mariaTrasConflicto.rows[0]?.telefono === "+50677770000",
      "LO QUE LA CLÍNICA EDITÓ NO SE PISA, aunque el origen traiga otra cosa",
      mariaTrasConflicto.rows[0]?.telefono
    );
    assert(
      tercera.resumen.conflictos === 1,
      "y el choque queda reportado como conflicto, no en silencio",
      tercera.resumen.conflictos
    );
    const colaConflicto = await pool.query<{ detalle: string }>(
      `SELECT detalle FROM mig_pendientes
        WHERE tenant_id = $1 AND cola = 'conflicto_editado' AND origen_id = '1383'
        ORDER BY creado_en DESC LIMIT 1`,
      [tenantId]
    );
    assert(
      (colaConflicto.rows[0]?.detalle ?? "").includes("teléfono"),
      "con el campo que chocó escrito en castellano",
      colaConflicto.rows[0]?.detalle?.slice(0, 80)
    );

    // =================================================================
    console.log("\n=== 10. LAS COLAS Y EL INTERRUPTOR DE LOS ENVÍOS ===");
    // =================================================================
    const colas = await conAlcanceTenant(tenantId, (db) => colasDeMigracion(db, tenantId));
    assert(
      colas.length === COLAS.length,
      "la pantalla recibe TODAS las colas, incluso las vacías: «cero» también es una respuesta",
      colas.length
    );
    assert(
      (colas.find((c) => c.clave === "paciente_sin_dueno")?.pendientes ?? 0) >= 1,
      "con su conteo real",
      colas.find((c) => c.clave === "paciente_sin_dueno")?.pendientes
    );

    const sinDueno = await conAlcanceTenant(tenantId, (db) =>
      pendientesDeCola(db, tenantId, "paciente_sin_dueno")
    );
    assert(
      sinDueno.length >= 1 && sinDueno[0].destinoNombre !== null,
      "y la fila trae el nombre de la ficha RESUELTO AL LEER, no copiado al importar",
      sinDueno[0]?.destinoNombre
    );

    const duenoCualquiera = (
      await pool.query<{ id: string }>(
        `SELECT id FROM propietarios WHERE tenant_id = $1 AND origen_id = '1384'`,
        [tenantId]
      )
    ).rows[0].id;
    const asignado = await conAlcanceTenant(tenantId, (db) =>
      asignarDuenoDePaciente(db, tenantId, sinDueno[0].id, duenoCualquiera, personaId)
    );
    assert(asignado.ok, "asignar el dueño desde la cola funciona", asignado.motivo);
    const yaNo = await conAlcanceTenant(tenantId, (db) =>
      pendientesDeCola(db, tenantId, "paciente_sin_dueno")
    );
    assert(
      !yaNo.some((f) => f.id === sinDueno[0].id),
      "y la fila sale de la cola: resolverla es resolverla"
    );
    const elPaciente = await pool.query<{ propietario_id: string }>(
      `SELECT propietario_id FROM pacientes WHERE id = $1`,
      [sinDueno[0].destinoId]
    );
    assert(
      elPaciente.rows[0]?.propietario_id === duenoCualquiera,
      "el paciente quedó REALMENTE con ese dueño, no solo marcado como resuelto"
    );

    // --- El interruptor ---------------------------------------------
    await pool.query(`UPDATE tenants SET migracion_en_curso = true WHERE id = $1`, [tenantId]);
    const antes = await conAlcanceTenant(tenantId, (db) => estadoDeMigracion(db, tenantId));
    assert(antes.migracionEnCurso, "el estado dice que los envíos están apagados");
    assert(
      antes.importados.clientes >= 3 && antes.importados.pacientes >= 1,
      "y cuenta lo importado",
      antes.importados
    );
    assert(
      antes.alcanzablesPorCorreo >= 1,
      "LA CONFIRMACIÓN SABE A CUÁNTOS SE LES PODRÍA ESCRIBIR: ese número es la decisión",
      antes.alcanzablesPorCorreo
    );

    await conAlcanceTenant(tenantId, (db) => liberarEnvios(db, tenantId, personaId));
    const despues = await conAlcanceTenant(tenantId, (db) => estadoDeMigracion(db, tenantId));
    assert(
      !despues.migracionEnCurso && despues.liberadaEn !== null && despues.liberadaPor !== null,
      "al encenderlos queda QUIÉN y CUÁNDO: es una decisión con consecuencias y tiene que tener nombre",
      { quien: despues.liberadaPor, cuando: despues.liberadaEn }
    );

    const avisoTrasEncender = await intentarAviso();
    assert(
      !avisoTrasEncender.includes("Migración en curso"),
      "y el mismo aviso que antes se frenaba ya no se frena",
      avisoTrasEncender.slice(0, 60) || "(sin freno)"
    );

    await conAlcanceTenant(tenantId, (db) => volverAApagarEnvios(db, tenantId, personaId));
    const reapagado = await intentarAviso();
    assert(
      reapagado.includes("Migración en curso"),
      "EQUIVOCARSE ES REVERSIBLE: se pueden volver a apagar y vuelven a frenar"
    );
  } finally {
    fs.rmSync(carpeta, { recursive: true, force: true });
    await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
    await pool.end();
  }

  console.log("\n" + "-".repeat(72));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  if (!ok) process.exit(1);
}

void main();
