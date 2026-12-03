import { Router } from "express";
import { createHash } from "crypto";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { verificarCertificado } from "../expediente/certificadoVacunas";

// ---------------------------------------------------------------------
// LA VERIFICACIÓN DEL CERTIFICADO, SIN SESIÓN.
//
// Quien escanea el QR del certificado de vacunas es una guardería, un
// hotel de mascotas, un criadero o quien revisa papeles en una frontera.
// No tiene usuario en la clínica y no lo va a tener: si hiciera falta
// una sesión, el QR no serviría para nada y el papel volvería a valer lo
// que vale cualquier PDF.
//
// POR QUÉ ESTO NO ABRE UNA PUERTA, con el mismo razonamiento del router
// de la firma a distancia (`firmaPublica.routes.ts`):
//
//   * **el token ES la autorización**. Son 32 bytes al azar, se guarda
//     solo su SHA-256 y no hay forma de adivinarlo ni de fabricarlo
//     leyendo la base;
//   * **no hay tenant en la sesión**, así que se deduce del token en dos
//     pasos: primero a qué clínica pertenece esa fila única, y recién
//     después se abre la transacción CON esa clínica puesta, para que
//     todo lo que sigue corra con RLS como cualquier otra lectura;
//   * **no se puede listar nada**. No hay endpoint que devuelva
//     certificados, ni pacientes, ni clínicas. Solo el token que se
//     tiene en la mano;
//   * **no se devuelve más que el certificado**. Lo que sale es el
//     `contenido` GUARDADO el día de la emisión, no una consulta nueva
//     al expediente. Esa es la diferencia que importa: una consulta
//     nueva traería el expediente de hoy —otras vacunas, otro
//     propietario, un diagnóstico— y el papel decía lo que decía.
//
// Un token que no existe devuelve `{ valido: false }` con 200, no 404:
// la página pública tiene que poder decir «este certificado no lo
// emitimos nosotros», que es una respuesta legítima, no un error.
//
// La página que lo consume es `/certificado/:token` del frontend, que
// tampoco pide sesión.
// ---------------------------------------------------------------------

export const certificadoPublicoRouter = Router();

certificadoPublicoRouter.get("/:token", async (req, res) => {
  const token = req.params.token;
  try {
    const hash = createHash("sha256").update(token, "utf8").digest("hex");
    const fila = await pool.query<{ tenant_id: string }>(
      `SELECT tenant_id FROM exp_certificados_vacunas WHERE token_hash = $1`,
      [hash]
    );
    if (fila.rows.length === 0) {
      return res.json({ valido: false });
    }
    const datos = await conAlcanceTenant(fila.rows[0].tenant_id, (db) =>
      verificarCertificado(db, token)
    );
    res.json(datos);
  } catch (err) {
    console.error("[certificado-público] GET /certificado/:token:", err);
    res.status(500).json({ error: "No se pudo verificar el certificado. Intente de nuevo." });
  }
});
