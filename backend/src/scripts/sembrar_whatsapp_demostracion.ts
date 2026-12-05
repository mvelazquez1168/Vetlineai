// LA BANDEJA DE WHATSAPP DE LA CLÍNICA DE DEMOSTRACIÓN — prompt 20 §9
//
//   docker compose exec backend npx ts-node --transpile-only \
//     src/scripts/sembrar_whatsapp_demostracion.ts
//
// Deja la bandeja del día como se ve en una mañana real: envíos de
// varios tipos y prioridades, algunos ya despachados con su resultado,
// uno omitido por número equivocado, uno vencido, y un cliente sin
// teléfono que cayó al correo.
//
// POR QUÉ UN GUION Y NO UNA MIGRACIÓN: son datos de demostración de UNA
// clínica, no estructura. Una migración los metería en todas las bases,
// incluida la de Medicavet.
//
// ES RE-CORRIBLE: borra lo que sembró antes (por su marca en el texto)
// y vuelve a sembrar. Así se puede dejar la demostración prolija justo
// antes de mostrarla.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  crearEnvioAsistido,
  guardarConfiguracionDeTipo,
  marcarEnviado,
  omitirEnvio,
  registrarResultado,
  textoDeWhatsApp,
} from "../crm/whatsappAsistido";

/** La marca que permite re-correr sin duplicar. */
const MARCA = "​"; // un carácter invisible al final del texto

const GUION: Array<{
  tipo: string;
  desenlace: "pendiente" | "enviado" | "omitido" | "vencido";
  resultado?: "respondio" | "agendo" | "no_le_interesa" | "sin_respuesta";
  horasDeAntiguedad?: number;
}> = [
  { tipo: "seguimiento_posterior_consulta", desenlace: "pendiente" },
  { tipo: "confirmacion_cita", desenlace: "pendiente" },
  { tipo: "confirmacion_cita", desenlace: "pendiente" },
  { tipo: "vacunacion_proxima", desenlace: "pendiente" },
  { tipo: "vacunacion_proxima", desenlace: "pendiente" },
  { tipo: "desparasitacion_proxima", desenlace: "pendiente" },
  { tipo: "control_no_agendado", desenlace: "pendiente" },
  // Los ya despachados, con lo que contestó el cliente.
  { tipo: "recordatorio_cita", desenlace: "enviado", resultado: "agendo" },
  { tipo: "vacunacion_proxima", desenlace: "enviado", resultado: "respondio" },
  { tipo: "control_no_agendado", desenlace: "enviado", resultado: "sin_respuesta" },
  // El que no se mandó, y el que ya no sirve.
  { tipo: "desparasitacion_proxima", desenlace: "omitido" },
  { tipo: "confirmacion_cita", desenlace: "vencido", horasDeAntiguedad: 20 },
];

async function main() {
  exigirEntornoDeDesarrollo("sembrar_whatsapp_demostracion");

  // QUÉ CLÍNICA. Por omisión la de demostración; con `TENANT=<nombre>`
  // cualquier otra, que es lo que permite probar el guion en una base de
  // desarrollo donde la clínica de demostración no existe (pasa: la de
  // demostración vive en producción).
  const cual = process.env.TENANT ?? "demo";
  const tenant = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE nombre ILIKE '%' || $1 || '%'
      ORDER BY creado_en LIMIT 1`,
    [cual]
  );
  if (tenant.rows.length === 0) {
    console.error(
      `No encontré ninguna clínica que se parezca a «${cual}». ` +
        "Con TENANT=<nombre> se elige otra."
    );
    process.exit(1);
  }
  const tenantId = tenant.rows[0].id;
  console.log(`Clínica: ${tenant.rows[0].nombre}`);

  await conAlcanceTenant(tenantId, async (db) => {
    const borrados = await db.query(
      `DELETE FROM wa_envios WHERE tenant_id = $1 AND texto LIKE '%' || $2`,
      [tenantId, MARCA]
    );
    if ((borrados.rowCount ?? 0) > 0) {
      console.log(`  (${borrados.rowCount} envío(s) de una siembra anterior, borrados)`);
    }

    const persona = (
      await db.query<{ id: string }>(
        `SELECT id FROM personas WHERE tenant_id = $1 AND estado = 'activo' ORDER BY creado_en LIMIT 1`,
        [tenantId]
      )
    ).rows[0]?.id;

    // CLIENTES CON TELÉFONO, que son los que pueden recibir WhatsApp.
    const clientes = await db.query<{ id: string; paciente: string | null }>(
      `SELECT p.id, (SELECT pa.id FROM pacientes pa
                      WHERE pa.propietario_id = p.id AND pa.estado = 'activo'
                      ORDER BY pa.creado_en LIMIT 1) AS paciente
         FROM propietarios p
        WHERE p.tenant_id = $1 AND p.telefono IS NOT NULL AND length(p.telefono) >= 8
        ORDER BY p.creado_en
        LIMIT $2`,
      [tenantId, GUION.length]
    );
    if (clientes.rows.length === 0) {
      console.error("La clínica de demostración no tiene clientes con teléfono.");
      return;
    }

    // Los tipos que se usan, en canal asistido y sin tope, para que la
    // siembra no choque con su propia configuración.
    for (const tipo of [...new Set(GUION.map((g) => g.tipo))]) {
      await guardarConfiguracionDeTipo(db, tenantId, {
        tipo,
        canal: "whatsapp_asistido",
        topeDiario: 0,
      });
    }

    let i = 0;
    for (const paso of GUION) {
      const cliente = clientes.rows[i % clientes.rows.length];
      i += 1;
      const texto =
        (await textoDeWhatsApp(db, tenantId, {
          plantilla: null,
          tipo: paso.tipo,
          propietarioId: cliente.id,
          pacienteId: cliente.paciente,
          asunto: "Aviso",
          contenido: "…",
          fecha: "12 de diciembre",
          hora: "10:30",
          servicio: "triple felina",
        })) + MARCA;

      const ahora = paso.horasDeAntiguedad
        ? new Date(Date.now() - paso.horasDeAntiguedad * 3600_000)
        : undefined;

      const envio = await crearEnvioAsistido(db, tenantId, {
        propietarioId: cliente.id,
        pacienteId: cliente.paciente,
        tipo: paso.tipo,
        texto,
        ahora,
      });

      if (paso.desenlace === "enviado") {
        await marcarEnviado(db, tenantId, { envioId: envio.id, personaId: persona ?? null });
        if (paso.resultado) {
          await registrarResultado(db, tenantId, {
            envioId: envio.id,
            resultado: paso.resultado,
            personaId: persona ?? null,
          });
        }
      } else if (paso.desenlace === "omitido") {
        await omitirEnvio(db, tenantId, {
          envioId: envio.id,
          motivo: "numero_equivocado",
          nota: "El número es de otra persona.",
          personaId: persona ?? null,
        });
      } else if (paso.desenlace === "vencido") {
        await db.query(`UPDATE wa_envios SET estado = 'vencido' WHERE id = $1`, [envio.id]);
      }
    }

    const resumen = await db.query<{ estado: string; n: string }>(
      `SELECT estado, count(*)::text AS n FROM wa_envios WHERE tenant_id = $1 GROUP BY estado`,
      [tenantId]
    );
    console.log("\nLa bandeja quedó así:");
    for (const f of resumen.rows) console.log(`  ${f.estado}: ${f.n}`);

    // Y UN CLIENTE SIN TELÉFONO: el aviso le cae al correo y aparece en
    // Calidad de datos. No se fuerza nada — se busca uno que ya esté
    // así, que en la base de demostración hay.
    const sinContacto = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM propietarios
        WHERE tenant_id = $1 AND (telefono IS NULL OR length(telefono) < 8)`,
      [tenantId]
    );
    console.log(
      `  clientes sin teléfono para WhatsApp (sus avisos van por correo): ${sinContacto.rows[0].n}`
    );
  });

  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
