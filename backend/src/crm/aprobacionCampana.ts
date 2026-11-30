import { PoolClient } from "pg";
import { politicaConOrigen } from "../clinica/politicas";

// ---------------------------------------------------------------------
// QUIÉN PUEDE APROBAR UNA CAMPAÑA — revisión de la tarde del 2026-11-30,
// §2.
//
// ---------------------------------------------------------------------
// EL DEFECTO QUE ESTO CIERRA
// ---------------------------------------------------------------------
//
// `aprobar()` prohibía INCONDICIONALMENTE aprobar una campaña propia. Es
// el criterio de cuatro ojos del arqueo de caja y está bien… en una
// clínica con dos personas de dirección. En una donde la dueña es la
// única con el permiso, esa regla no es un control: es una campaña que
// NUNCA SE PUEDE ENVIAR. Y el mensaje le decía «pídale a otra persona
// con permiso de aprobación que la revise», que es un consejo imposible.
//
// Una regla que no se puede cumplir no se respeta: se busca la vuelta.
// El camino de la vuelta acá sería darle el permiso a alguien que no
// corresponde, que es peor que no tener la regla.
//
// ---------------------------------------------------------------------
// LOS TRES MODOS, Y POR QUÉ EL DEFECTO ES «AUTOMÁTICA»
// ---------------------------------------------------------------------
//
//   · `obligatoria` — la aprueba otra persona. Si NO hay otra persona
//     con el permiso, la dirección puede aprobar la suya y queda
//     registrado que se autoaprobó. La regla no se rompe en silencio:
//     se rompe anotándolo.
//   · `opcional` — quien la crea puede aprobarla, y también queda
//     registrado. La autoaprobación es visible en los dos modos.
//   · `automatica` — la clínica no eligió, así que decide su realidad:
//     con UNA persona con permiso es opcional; con dos o más,
//     obligatoria.
//
// El §2 pide «opcional por defecto cuando la clínica tiene un solo
// usuario de dirección». Eso no se puede escribir como un valor fijo
// —depende de cuánta gente tenga la clínica, y eso cambia el día que
// contratan a alguien—. Un defecto fijo quedaría mal en la mitad de las
// clínicas y nadie lo revisaría.
// ---------------------------------------------------------------------

export type ModoDeAprobacion = "obligatoria" | "opcional";

export interface ReglaDeAprobacion {
  /** El modo ya resuelto: `automatica` no sale de acá. */
  modo: ModoDeAprobacion;
  /** Cuántas personas tienen el permiso de aprobar campañas. */
  aprobadores: number;
  /** `true` si la clínica eligió el modo; `false` si lo decidió su tamaño. */
  configurada: boolean;
  /** Lo que la pantalla muestra, en una frase. */
  lectura: string;
}

/** El permiso que habilita a aprobar. Uno solo, y se lee de la base. */
const PERMISO_APROBAR = "crm.campanas.aprobar";

/**
 * Cuántas personas ACTIVAS de la clínica tienen el permiso de aprobar.
 *
 * Se cuenta por el permiso y no por el rol: los roles son
 * configurables, y preguntar «¿cuántos administradores hay?» daría la
 * respuesta equivocada en una clínica que le dio el permiso a otro rol.
 */
export async function cuantosPuedenAprobar(
  db: PoolClient,
  tenantId: string
): Promise<number> {
  const r = await db.query<{ n: number }>(
    `SELECT count(DISTINCT p.id)::int AS n
       FROM personas p
       JOIN persona_roles pr ON pr.persona_id = p.id
       JOIN rol_permisos rp ON rp.rol = pr.rol
      WHERE p.tenant_id = $1 AND p.estado = 'activo' AND rp.permiso = $2`,
    [tenantId, PERMISO_APROBAR]
  );
  return r.rows[0].n;
}

export async function reglaDeAprobacion(
  db: PoolClient,
  tenantId: string
): Promise<ReglaDeAprobacion> {
  const guardada = await politicaConOrigen(db, tenantId, "crm.aprobacion_campana");
  const aprobadores = await cuantosPuedenAprobar(db, tenantId);

  const elegida = guardada.valor;
  if (elegida === "obligatoria" || elegida === "opcional") {
    return {
      modo: elegida,
      aprobadores,
      configurada: true,
      lectura:
        elegida === "obligatoria"
          ? `La clínica pide que otra persona revise cada campaña. Hoy hay ${aprobadores} ` +
            `persona(s) con permiso de aprobar.`
          : "La clínica permite que quien arma la campaña la apruebe. Queda registrado.",
    };
  }

  // `automatica` (o cualquier valor que no reconozcamos: se cae al
  // criterio seguro, que es el que la clínica tendría sin configurar).
  const modo: ModoDeAprobacion = aprobadores >= 2 ? "obligatoria" : "opcional";
  return {
    modo,
    aprobadores,
    configurada: false,
    lectura:
      modo === "obligatoria"
        ? `Hay ${aprobadores} personas con permiso de aprobar, así que cada campaña la revisa ` +
          `otra persona. Se puede cambiar en Administración.`
        : "Hay una sola persona con permiso de aprobar, así que puede aprobar sus propias " +
          "campañas. Queda registrado. Se puede cambiar en Administración.",
  };
}

export interface VeredictoDeAprobacion {
  puede: boolean;
  /** `true` cuando la aprueba quien la creó. */
  autoaprobada: boolean;
  /** Por qué se permitió la autoaprobación. */
  motivo: "politica_opcional" | "sin_otro_aprobador" | null;
  /** Qué decirle a quien no puede. */
  error?: string;
}

/**
 * ¿Puede ESTA persona aprobar ESTA campaña?
 *
 * Devuelve un veredicto en vez de lanzar: el llamador necesita saber si
 * fue autoaprobación para guardarlo, y un `throw` no deja lugar para
 * «sí, pero anotalo».
 */
export async function puedeAprobar(
  db: PoolClient,
  tenantId: string,
  datos: { creadaPor: string | null; personaId: string }
): Promise<VeredictoDeAprobacion> {
  if (!datos.creadaPor || datos.creadaPor !== datos.personaId) {
    return { puede: true, autoaprobada: false, motivo: null };
  }

  const regla = await reglaDeAprobacion(db, tenantId);
  if (regla.modo === "opcional") {
    // EL MOTIVO DICE POR QUÉ, no «porque sí». Si la clínica eligió
    // «opcional», el motivo es su política; si el modo salió de
    // «automática», salió opcional PORQUE no hay otra persona que pueda
    // aprobar, y eso es lo que hay que guardar. Dos situaciones
    // distintas con el mismo rótulo no se podrían auditar después.
    return {
      puede: true,
      autoaprobada: true,
      motivo: regla.configurada ? "politica_opcional" : "sin_otro_aprobador",
    };
  }
  // Obligatoria. Si hay OTRA persona con el permiso, que la revise ella.
  if (regla.aprobadores >= 2) {
    return {
      puede: false,
      autoaprobada: false,
      motivo: null,
      error:
        "No puede aprobar una campaña que usted creó: la clínica pide que la revise otra " +
        `persona (es el criterio de cuatro ojos del arqueo de caja). Hay ${regla.aprobadores} ` +
        "personas con permiso de aprobar. Si quiere cambiar la regla, está en Administración › " +
        "Políticas, «Quién aprueba una campaña».",
    };
  }
  // Obligatoria y nadie más la puede aprobar: se permite Y SE ANOTA.
  return { puede: true, autoaprobada: true, motivo: "sin_otro_aprobador" };
}
