// =====================================================================
// UNA SESIÓN DE LA APP DEL CLIENTE, PARA MIRARLA EN EL NAVEGADOR.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/sesion_app_cliente.ts --slug clinica-all-pets \
//     --email demo0@ejemplo.test
//
// Imprime `{ clave, token }`. En el navegador:
//   localStorage.setItem(clave, token)  →  recargar  →  adentro.
//
// SOLO EN DESARROLLO.
//
// ---------------------------------------------------------------------
// POR QUÉ NO SE ENTRA POR LA PANTALLA
// ---------------------------------------------------------------------
//
// Se intentó, y el camino de verdad no sirve para una prueba repetida:
//
//  1. El código vive hasheado, así que hay que escribir la fila a mano.
//  2. `verificarCodigo` toma SIEMPRE el más reciente, y pedirlo desde la
//     pantalla genera uno al azar que tapa al conocido.
//  3. Pedir dos códigos seguidos choca con el límite de quince minutos
//     —que está bien que exista—, así que la segunda corrida del día ya
//     no entra.
//
// Las tres son defensas correctas. Lo que se saltea acá es el envío del
// código, no la sesión: la fila de `app_cli_sesiones` es exactamente la
// que escribiría `verificarCodigo`, con el mismo hash y el mismo plazo.
//
// NO MANDA NINGÚN CORREO.
// =====================================================================
import crypto from "crypto";
import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { clinicaPorSlug } from "../appCliente/sesion";

function valorDe(nombre: string, porOmision: string): string {
  const i = process.argv.indexOf(nombre);
  return i >= 0 ? process.argv[i + 1] ?? porOmision : porOmision;
}

async function main(): Promise<void> {
  exigirEntornoDeDesarrollo("sesion_app_cliente");
  const slug = valorDe("--slug", "clinica-all-pets");
  const email = valorDe("--email", "demo0@ejemplo.test");

  const clinica = await clinicaPorSlug(slug);
  if (!clinica || !clinica.moduloEncendido) {
    throw new Error(`La clínica "${slug}" no existe o no tiene la app encendida.`);
  }
  const dueno = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM propietarios
      WHERE tenant_id = $1 AND lower(email) = lower($2)
      LIMIT 1`,
    [clinica.tenantId, email]
  );
  if (dueno.rows.length === 0) {
    throw new Error(`No hay ningún cliente con el correo "${email}" en ${slug}.`);
  }

  const token = crypto.randomBytes(32).toString("base64url");
  await pool.query(
    `INSERT INTO app_cli_sesiones (tenant_id, propietario_id, token_hash, vence_en, agente)
     VALUES ($1, $2, $3, now() + interval '1 day', 'sesion_app_cliente')`,
    [clinica.tenantId, dueno.rows[0].id, crypto.createHash("sha256").update(token, "utf8").digest("hex")]
  );
  console.log(
    JSON.stringify({
      clave: `vetline_cliente:token:${slug}`,
      token,
      cliente: dueno.rows[0].nombre,
    })
  );
  await pool.end();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
