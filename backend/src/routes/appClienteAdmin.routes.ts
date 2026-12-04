import { Router } from "express";
import { authenticate, withTenantClient } from "../middleware/auth";
import { exigirPermiso, soloPersonalDeLaClinica } from "../permisos";
import { requiereModulo } from "../tenantModulos";
import { guardarVersion, textoBase, versiones } from "../appCliente/terminos";
import { config } from "../config";

// ---------------------------------------------------------------------
// LO QUE LA CLÍNICA CONFIGURA DE SU APP — fase 1, punto 3.
//
// Por ahora, los términos y la política de privacidad, más la dirección
// de la app para poder compartirla. El prompt 17 agrega acá los banners,
// y por eso el camino es `/app-cliente/admin` y no `/terminos-app`: lo
// que viene después cuelga de la misma rama.
//
// EL PERMISO ES `clinica.configurar`, el mismo que la pantalla de datos
// de la clínica y el de apariencia: redactar los términos que sus
// clientes aceptan es configurar la clínica, no operar la caja.
// ---------------------------------------------------------------------

export const appClienteAdminRouter = Router();

appClienteAdminRouter.use(authenticate, withTenantClient);
appClienteAdminRouter.use(soloPersonalDeLaClinica());
appClienteAdminRouter.use(requiereModulo("app_cliente"));

/**
 * El estado de la app de ESTA clínica: su dirección, sus versiones de
 * términos y el texto base por si no tiene ninguna.
 *
 * La dirección va en la respuesta porque es lo primero que la clínica
 * necesita —para pegarla en su Instagram o imprimirla en el mostrador— y
 * no hay ningún otro lugar donde se pueda ver.
 */
appClienteAdminRouter.get("/", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    const t = await req.db!.query<{ nombre: string; slug: string | null; telefono: string | null }>(
      `SELECT nombre, slug, telefono FROM tenants WHERE id = $1`,
      [req.auth!.tenantId]
    );
    const clinica = t.rows[0];
    if (!clinica) return res.status(404).json({ error: "Esa clínica no existe." });

    res.json({
      direccion: clinica.slug ? `${config.frontendUrl}/c/${clinica.slug}` : null,
      slug: clinica.slug,
      versiones: await versiones(req.db!, req.auth!.tenantId!),
      // EL TEXTO BASE se calcula siempre y no se guarda de oficio: una
      // fila creada al encender el módulo sería una fila que hay que
      // migrar el día que el texto base cambie. La pantalla lo ofrece
      // como punto de partida y la clínica decide.
      textoBase: textoBase(clinica.nombre, clinica.telefono),
    });
  } catch (err) {
    console.error("GET /app-cliente/admin", err);
    res.status(500).json({ error: "No se pudo cargar la configuración de la app." });
  }
});

appClienteAdminRouter.post("/terminos", exigirPermiso("clinica.configurar"), async (req, res) => {
  try {
    const r = await guardarVersion(req.db!, req.auth!.tenantId!, req.auth!.userId, {
      resumen: String(req.body?.resumen ?? ""),
      terminos: String(req.body?.terminos ?? ""),
      privacidad: String(req.body?.privacidad ?? ""),
      vigenteDesde: String(req.body?.vigenteDesde ?? ""),
      publicar: req.body?.publicar === true,
    });
    if (!r.ok) return res.status(400).json({ error: r.error });
    res.json(r);
  } catch (err) {
    console.error("POST /app-cliente/admin/terminos", err);
    res.status(500).json({ error: "No se pudieron guardar los términos." });
  }
});
