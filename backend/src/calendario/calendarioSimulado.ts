import { pool } from "../db";
import {
  CambiosDelCalendario,
  CanalDeAvisos,
  ConexionDeCalendario,
  ErrorDeCalendario,
  EventoAEscribir,
  EventoExterno,
  ProveedorCalendario,
  huellaDelEvento,
} from "./proveedorCalendario";

// ---------------------------------------------------------------------
// EL CALENDARIO SIMULADO: el que corre en desarrollo y en los
// verificadores (prompt 05, §3).
//
// No es un doble vacío que devuelve `ok`. Guarda los eventos en
// `cal_simulado_eventos` (migración 223) y se comporta como un
// calendario de verdad en las tres cosas que importan para probar la
// sincronización:
//
//   1. **asigna el id del evento**, con una forma que no es la nuestra,
//      para que nadie suponga que el id del evento es el de la cita;
//   2. **tiene un reloj** (`version`): la sincronización incremental
//      pide «lo que cambió después de N», que es lo que hace el
//      `syncToken` de Google;
//   3. **se puede tocar desde afuera** —`moverDesdeElCalendario`,
//      `cancelarDesdeElCalendario`, `agregarEventoPropio`—, que es
//      exactamente lo que el §4 pide poder verificar: el médico mueve en
//      su calendario y el cambio tiene que entrar a Vetline.
//
// Lo que NO simula: OAuth real. `urlDeAutorizacion` devuelve una ruta
// nuestra que completa la conexión sin salir del sistema, y queda dicho
// en la pantalla que es el proveedor simulado.
// ---------------------------------------------------------------------

/**
 * La falla provocada, para el escenario «si el calendario falla, la cita
 * en Vetline se guarda igual y la sincronización se reintenta».
 *
 * Es una variable de módulo y no una columna porque es una propiedad del
 * PROVEEDOR, no de los datos: representa «los servidores están caídos».
 * Los verificadores la prenden y la apagan.
 */
let fallarLaProximaEscritura = false;
export function simularCaidaDelCalendario(falla: boolean): void {
  fallarLaProximaEscritura = falla;
}

/** El id de un evento PROPIO del médico: lo asigna el «proveedor». */
function idDeEvento(): string {
  // Con forma de id de Google (letras y números, sin guiones) justamente
  // para que un bug que confunda el id del evento con el de la cita
  // falle a la vista en vez de pasar como UUID válido.
  return `sim_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
}

/**
 * El simulado escribe con el pool ADMIN y pone el tenant a mano.
 *
 * MOTIVO: representa un sistema EXTERNO. Si usara el cliente de la
 * transacción en curso, un rollback de la cita borraría también el
 * evento del «calendario de Google», y entonces el escenario «la cita se
 * guardó pero el calendario falló» sería imposible de probar.
 */
async function conAlcance<T>(
  tenantId: string,
  fn: (db: import("pg").PoolClient) => Promise<T>
): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query("SELECT set_config('app.tenant_id', $1, false)", [tenantId]);
    return await fn(db);
  } finally {
    await db.query("SELECT set_config('app.tenant_id', '', false)").catch(() => undefined);
    db.release();
  }
}

function aEventoExterno(f: {
  evento_id: string;
  cita_id: string | null;
  titulo: string | null;
  desde: Date;
  hasta: Date;
  todo_el_dia: boolean;
  transparente: boolean;
  cancelado: boolean;
}): EventoExterno {
  return {
    eventoId: f.evento_id,
    citaId: f.cita_id,
    titulo: f.titulo,
    desde: f.desde,
    hasta: f.hasta,
    todoElDia: f.todo_el_dia,
    transparente: f.transparente,
    cancelado: f.cancelado,
  };
}

export const calendarioSimulado: ProveedorCalendario = {
  nombre: "simulado",

  disponible() {
    return { ok: true };
  },

  urlDeAutorizacion(estado, urlRetorno) {
    // No hay proveedor a dónde ir: se vuelve al callback con un código
    // que el simulado reconoce. Así el flujo de la pantalla es el MISMO
    // en desarrollo y en producción, que es el único modo de que la
    // pantalla esté probada.
    const u = new URL(urlRetorno);
    u.searchParams.set("code", `simulado:${estado}`);
    u.searchParams.set("state", estado);
    return u.toString();
  },

  async canjearCodigo(codigo) {
    if (!codigo.startsWith("simulado:")) {
      throw new ErrorDeCalendario(
        "El código no es del proveedor simulado. Si esperaba Google, revise CALENDARIO_PROVEEDOR.",
        false
      );
    }
    return {
      tokenAcceso: `sim_acceso_${codigo.slice(9)}`,
      tokenRefresco: `sim_refresco_${codigo.slice(9)}`,
      expiraEn: new Date(Date.now() + 3600_000),
      cuenta: "calendario.simulado@vetline.local",
    };
  },

  async refrescar() {
    return { tokenAcceso: `sim_acceso_${Date.now()}`, expiraEn: new Date(Date.now() + 3600_000) };
  },

  async revocar() {
    // Nada que revocar afuera. No se borra `cal_simulado_eventos`: los
    // eventos quedan como quedarían en el calendario real del médico,
    // que no se vacía porque él desconecte la integración.
  },

  async listarCalendarios() {
    return [
      { id: "principal", nombre: "Calendario principal (simulado)", principal: true },
      { id: "vetline", nombre: "Vetline (simulado)", principal: false },
    ];
  },

  async crearEvento(conexion, evento) {
    if (fallarLaProximaEscritura) {
      throw new ErrorDeCalendario("El calendario simulado está caído a propósito.", true);
    }
    // EL ID LO TRAE LA CITA, no el proveedor: así crear dos veces es
    // crear una vez. Google acepta el id propuesto en el `insert` y
    // responde 409 si ya existe; el simulado hace lo mismo con un
    // `ON CONFLICT`, que es la forma de que el escenario «falla y se
    // reintenta» no termine con dos eventos.
    const eventoId = evento.idPropuesto;
    await conAlcance(conexion.tenantId, (db) =>
      db.query(
        `INSERT INTO cal_simulado_eventos
           (evento_id, tenant_id, conexion_id, cita_id, titulo, descripcion, desde, hasta)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (evento_id) DO UPDATE
           SET titulo = EXCLUDED.titulo, descripcion = EXCLUDED.descripcion,
               desde = EXCLUDED.desde, hasta = EXCLUDED.hasta,
               cita_id = EXCLUDED.cita_id, cancelado = false,
               version = nextval('cal_simulado_version_seq'),
               actualizado_en = now()`,
        [
          eventoId,
          conexion.tenantId,
          conexion.id,
          evento.citaId,
          evento.titulo,
          evento.descripcion,
          evento.desde,
          evento.hasta,
        ]
      )
    );
    return { eventoId, huella: huellaDelEvento(evento) };
  },

  async actualizarEvento(conexion, eventoId, evento) {
    if (fallarLaProximaEscritura) {
      throw new ErrorDeCalendario("El calendario simulado está caído a propósito.", true);
    }
    const r = await conAlcance(conexion.tenantId, (db) =>
      db.query(
        `UPDATE cal_simulado_eventos
            SET titulo = $2, descripcion = $3, desde = $4, hasta = $5,
                cancelado = false,
                version = nextval('cal_simulado_version_seq'),
                actualizado_en = now()
          WHERE evento_id = $1`,
        [eventoId, evento.titulo, evento.descripcion, evento.desde, evento.hasta]
      )
    );
    if (r.rowCount === 0) {
      // El evento no está: el médico lo borró en su calendario. No es
      // reintentable y no es un error del sistema; quien llama lo
      // convierte en «crear».
      throw new ErrorDeCalendario(`El evento ${eventoId} ya no existe en el calendario.`, false);
    }
    return { huella: huellaDelEvento(evento) };
  },

  async borrarEvento(conexion, eventoId) {
    if (fallarLaProximaEscritura) {
      throw new ErrorDeCalendario("El calendario simulado está caído a propósito.", true);
    }
    // SE MARCA CANCELADO, no se borra la fila: es lo que hace Google, y
    // es lo que permite que la sincronización incremental vea la
    // cancelación. Una fila borrada no tiene cómo aparecer en «lo que
    // cambió desde N», y entonces el otro lado nunca se enteraría.
    await conAlcance(conexion.tenantId, (db) =>
      db.query(
        `UPDATE cal_simulado_eventos
            SET cancelado = true, version = nextval('cal_simulado_version_seq'), actualizado_en = now()
          WHERE evento_id = $1`,
        [eventoId]
      )
    );
  },

  async cambios(conexion, ventana) {
    const filas = await conAlcance(conexion.tenantId, async (db) => {
      if (ventana.completo) {
        return db.query(
          `SELECT evento_id, cita_id, titulo, desde, hasta, todo_el_dia, transparente, cancelado
             FROM cal_simulado_eventos
            WHERE conexion_id = $1 AND desde < $3 AND hasta > $2
            ORDER BY version`,
          [conexion.id, ventana.desde, ventana.hasta]
        );
      }
      return db.query(
        `SELECT evento_id, cita_id, titulo, desde, hasta, todo_el_dia, transparente, cancelado
           FROM cal_simulado_eventos
          WHERE conexion_id = $1 AND version > $2
          ORDER BY version`,
        [conexion.id, conexion.versionVista]
      );
    });
    const maxima = await conAlcance(conexion.tenantId, (db) =>
      db.query<{ v: string | null }>(
        `SELECT max(version)::text AS v FROM cal_simulado_eventos WHERE conexion_id = $1`,
        [conexion.id]
      )
    );
    return {
      eventos: filas.rows.map(aEventoExterno),
      syncToken: null,
      versionVista: maxima.rows[0]?.v ?? conexion.versionVista,
      reiniciar: false,
    };
  },

  async abrirCanal(): Promise<CanalDeAvisos | null> {
    // El simulado no empuja: no tiene a quién llamar. Devuelve `null` y
    // la reconciliación periódica hace ese papel, igual que en
    // desarrollo con Google —que tampoco puede alcanzar `localhost`—.
    return null;
  },

  async cerrarCanal() {
    /* nada */
  },
};

// =====================================================================
// LO QUE EL MÉDICO HACE EN *SU* CALENDARIO
//
// Estas tres funciones son el lado de afuera: las usa el verificador y
// la pantalla de pruebas para provocar un cambio entrante. No las llama
// la sincronización.
// =====================================================================

/** El médico arrastra el evento en su calendario. */
export async function moverDesdeElCalendario(
  tenantId: string,
  eventoId: string,
  desde: Date,
  hasta: Date
): Promise<void> {
  await conAlcance(tenantId, (db) =>
    db.query(
      `UPDATE cal_simulado_eventos
          SET desde = $2, hasta = $3,
              version = nextval('cal_simulado_version_seq'), actualizado_en = now()
        WHERE evento_id = $1`,
      [eventoId, desde, hasta]
    )
  );
}

/** El médico borra el evento en su calendario. */
export async function cancelarDesdeElCalendario(
  tenantId: string,
  eventoId: string
): Promise<void> {
  await conAlcance(tenantId, (db) =>
    db.query(
      `UPDATE cal_simulado_eventos
          SET cancelado = true,
              version = nextval('cal_simulado_version_seq'), actualizado_en = now()
        WHERE evento_id = $1`,
      [eventoId]
    )
  );
}

/**
 * Un evento PROPIO del médico: el dentista, una reunión.
 *
 * `cita_id` queda en NULL, y eso es todo lo que distingue un evento
 * propio de una cita nuestra. El §4 exige que esto **no** se convierta
 * en cita y **sí** bloquee la disponibilidad.
 */
export async function agregarEventoPropio(
  tenantId: string,
  conexionId: string,
  datos: { titulo: string; desde: Date; hasta: Date; todoElDia?: boolean; transparente?: boolean }
): Promise<string> {
  const eventoId = idDeEvento();
  await conAlcance(tenantId, (db) =>
    db.query(
      `INSERT INTO cal_simulado_eventos
         (evento_id, tenant_id, conexion_id, cita_id, titulo, desde, hasta, todo_el_dia, transparente)
       VALUES ($1, $2, $3, NULL, $4, $5, $6, $7, $8)`,
      [
        eventoId,
        tenantId,
        conexionId,
        datos.titulo,
        datos.desde,
        datos.hasta,
        datos.todoElDia ?? false,
        datos.transparente ?? false,
      ]
    )
  );
  return eventoId;
}

/** Para los verificadores: el evento tal como está en el calendario. */
export async function leerEventoSimulado(
  tenantId: string,
  eventoId: string
): Promise<EventoExterno | null> {
  const r = await conAlcance(tenantId, (db) =>
    db.query(
      `SELECT evento_id, cita_id, titulo, desde, hasta, todo_el_dia, transparente, cancelado
         FROM cal_simulado_eventos WHERE evento_id = $1`,
      [eventoId]
    )
  );
  return r.rows[0] ? aEventoExterno(r.rows[0]) : null;
}

/** Para los verificadores: los eventos de una conexión. */
export async function eventosSimuladosDe(
  tenantId: string,
  conexionId: string
): Promise<EventoExterno[]> {
  const r = await conAlcance(tenantId, (db) =>
    db.query(
      `SELECT evento_id, cita_id, titulo, desde, hasta, todo_el_dia, transparente, cancelado
         FROM cal_simulado_eventos WHERE conexion_id = $1 ORDER BY version`,
      [conexionId]
    )
  );
  return r.rows.map(aEventoExterno);
}
