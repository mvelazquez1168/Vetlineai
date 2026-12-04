import { PoolClient } from "pg";
import {
  obtenerTokenParaUsuario,
  restablecerContrasenaUsuarioKeycloak,
} from "./keycloakAdmin";
import { enviarCorreoTransaccional } from "./correos";

// ---------------------------------------------------------------------
// CAMBIAR SU PROPIA CONTRASEÑA — D-013
//
// ---------------------------------------------------------------------
// LO QUE SE REUSA, QUE ES CASI TODO
// ---------------------------------------------------------------------
//
// El prompt dice: «si Vetline Ai ya tiene ese código, reutilízalo». Lo
// tiene, y está en tres piezas que ya corren en producción:
//
//   · `obtenerTokenParaUsuario` — el `grant_type: password` contra
//     Keycloak, que el registro público usa para el auto-login. Acá
//     sirve para **comprobar la contraseña actual**, que es la única
//     forma: la API de administración de Keycloak puede CAMBIAR una
//     contraseña pero no puede verificarla.
//   · `restablecerContrasenaUsuarioKeycloak` — el cambio en sí, el
//     mismo que usa «olvidé mi contraseña».
//   · `enviarCorreoTransaccional` con `contrasena_cambiada` — el aviso,
//     la misma plantilla.
//
// Acá se escriben nueve líneas de pegamento, no un flujo nuevo.
//
// ---------------------------------------------------------------------
// LO QUE **NO** HACE, Y POR QUÉ, A DIFERENCIA DEL RESTABLECIMIENTO
// ---------------------------------------------------------------------
//
// **No cierra las otras sesiones.** El flujo de «olvidé mi contraseña»
// sí lo hace, y con razón: ahí la persona puede estar cambiándola porque
// sospecha que le entraron a la cuenta, y dejar viva la sesión del
// intruso vacía el sentido del cambio.
//
// Acá la situación es la contraria: alguien que está DENTRO de la
// aplicación, que acaba de escribir su contraseña actual, decide
// cambiarla. `logout` de Keycloak cierra TODAS las sesiones, incluida la
// que está usando, así que el resultado visible sería que la aplicación
// lo echa justo después de cambiarla — y eso se lee como un error.
//
// Si algún día hace falta cerrar las demás y conservar esta, no se hace
// con un `logout`: hay que cerrar sesión por sesión dejando la actual
// afuera, y para eso hace falta el id de sesión del token. Queda dicho
// porque es la pregunta que alguien va a hacerse acá.
// ---------------------------------------------------------------------

/** El mínimo, el mismo que exige el restablecimiento público. */
export const MINIMO_CARACTERES_CONTRASENA = 8;

export class CambioDeContrasenaInvalido extends Error {
  constructor(
    mensaje: string,
    /** 400 cuando el dato está mal; 401 cuando la actual no es la que es. */
    readonly estado: 400 | 401
  ) {
    super(mensaje);
  }
}

/**
 * Cambia la contraseña de quien está en sesión.
 *
 * Pide la actual y la comprueba contra Keycloak antes de tocar nada: sin
 * eso, una pestaña abierta en una computadora compartida alcanzaría para
 * quedarse con la cuenta.
 */
export async function cambiarContrasenaPropia(
  db: PoolClient,
  datos: { personaId: string; actual: string; nueva: string }
): Promise<void> {
  if (!datos.actual || !datos.nueva) {
    throw new CambioDeContrasenaInvalido(
      "Hace falta la contraseña actual y la nueva.",
      400
    );
  }
  if (datos.nueva.length < MINIMO_CARACTERES_CONTRASENA) {
    throw new CambioDeContrasenaInvalido(
      `La contraseña nueva debe tener al menos ${MINIMO_CARACTERES_CONTRASENA} caracteres.`,
      400
    );
  }
  if (datos.nueva === datos.actual) {
    throw new CambioDeContrasenaInvalido(
      "La contraseña nueva es igual a la actual: no hay nada que cambiar.",
      400
    );
  }

  const persona = await db.query<{
    nombre: string;
    email: string;
    tenant_id: string;
    keycloak_user_id: string | null;
  }>(
    `SELECT nombre, email, tenant_id, keycloak_user_id FROM personas WHERE id = $1`,
    [datos.personaId]
  );
  const p = persona.rows[0];
  if (!p) throw new CambioDeContrasenaInvalido("No se encontró su usuario.", 400);
  if (!p.keycloak_user_id) {
    // PASA DE VERDAD: hay personas creadas antes de la migración a
    // Keycloak sin `keycloak_user_id` vinculado. Decirlo es mejor que
    // fallar con un error del proveedor que nadie puede interpretar.
    throw new CambioDeContrasenaInvalido(
      "Su usuario todavía no está vinculado al sistema de acceso. Pídale al administrador de la clínica que lo vincule.",
      400
    );
  }

  // LA ACTUAL, COMPROBADA CONTRA KEYCLOAK. Si no es, Keycloak devuelve
  // 401 y `obtenerTokenParaUsuario` lanza: eso es un «no», no una falla
  // del sistema, y se traduce a un 401 con un mensaje que se entiende.
  try {
    await obtenerTokenParaUsuario(p.email, datos.actual);
  } catch {
    throw new CambioDeContrasenaInvalido("La contraseña actual no es correcta.", 401);
  }

  await restablecerContrasenaUsuarioKeycloak(p.keycloak_user_id, datos.nueva);

  // EL AVISO, CON LA MISMA PLANTILLA que el restablecimiento: quien
  // recibe un correo que no esperaba tiene que poder darse cuenta de que
  // alguien le cambió la contraseña.
  const fecha = new Intl.DateTimeFormat("es", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());
  // EL TENANT VA EN EL ENVÍO, Y NO ES UN DETALLE: `correos_enviados`
  // tiene RLS por clínica, y una fila con `tenant_id` nulo escrita desde
  // la conexión de esta solicitud —que trae la clínica fijada— **viola la
  // política y aborta la transacción entera**. El verificador lo encontró
  // así: el correo salía, no quedaba registrado, y la solicitud seguía
  // respondiendo 200 con su transacción muerta.
  //
  // El tenant es además el dato correcto: este aviso le pertenece a la
  // clínica de esa persona, y es donde se mira cuando alguien pregunta si
  // el correo salió. Quien FIRMA el correo no cambia por esto —
  // `contrasena_cambiada` no está en `TIPOS_MARCA_COMERCIO`, así que lo
  // sigue firmando Vetline Ai, que es quien da el acceso.
  await enviarCorreoTransaccional(db, p.tenant_id, p.email, "contrasena_cambiada", {
    nombre: p.nombre,
    fecha,
  });
}
