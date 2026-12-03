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
function tablaDePrueba(): string {
  const encabezado =
    "<tr><th>Id</th><th>Identificaci&#243;n</th><th>Nombre</th><th>Tel Cel.</th><th>Email</th></tr>";
  return `<html><body><table id="MainContent_grid_datos">
${encabezado}
<tr><td>1383</td><td>1-0888-0999</td><td>Mar&#237;a Jos&#233; Rodr&#237;guez</td><td>8888-1234</td><td>MARIA@EJEMPLO.COM</td></tr>
<tr><td>1384</td><td>3101123456</td><td>Veterinaria del Sur S.A.</td><td>+506 2222 3333</td><td></td></tr>
${encabezado}
<tr><td>1385</td><td>123456</td><td>Juan P&#233;rez</td><td>22-33</td><td>juan@ejemplo.com</td></tr>
<tr><td></td><td></td><td></td><td></td><td></td></tr>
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

  try {
    // =================================================================
    console.log("\n=== 1. Leer la tabla HTML que dice ser .xls ===");
    // =================================================================
    const filas = leerTablaHtml(archivo, "clientes de prueba");
    assert(
      filas.length === 3,
      "se leen las 3 filas de datos: el encabezado repetido y la fila vacía no cuentan",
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
    const malo = normalizarTelefono("22-33");
    assert(
      malo.e164 === null && malo.problema !== null,
      "cuatro dígitos: NO se inventa el resto, se reporta",
      malo.problema
    );
    assert(normalizarTelefono("").e164 === null, "vacío no es un problema, es un vacío");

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
           VALUES ($1,'Dueño importado','88880003',$2,'digital_vet','1383',now()) RETURNING id`,
          [tenantId, `${PREFIJO}-dueno@probe.test`]
        )
      ).rows[0].id;
      await db.query(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, estado, numero_expediente,
                                origen_sistema, origen_id, importado_en)
         VALUES ($1,$2,'Importado','perro','activo',1,'digital_vet','801',now())`,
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
             VALUES ($1,'Dueño importado otra vez','88880004','digital_vet','1383')`,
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
         VALUES ($1,'Otro importado','88880005','digital_vet','1384') RETURNING id`,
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
