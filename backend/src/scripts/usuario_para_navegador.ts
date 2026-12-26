// Un usuario desechable para probar en el NAVEGADOR.
//
//   docker compose exec backend npx ts-node --transpile-only \
//     src/scripts/usuario_para_navegador.ts
//
// Imprime el correo y la clave de un admin de la clínica de
// demostración, creado por el camino real de la invitación.
//
// POR QUÉ EXISTE: la regla de la casa es NO TOCAR las credenciales de
// los usuarios que ya están —pasó una vez y costó caro—. Cada prueba de
// navegador crea el suyo y lo borra al final con
// `--borrar`.
import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { crearInvitacion } from "../invitaciones";
import { buscarUsuarioKeycloakPorEmail, eliminarUsuarioKeycloak } from "../keycloakAdmin";

const API = "http://localhost:4000/api";
const PREFIJO = "probe-navegador";
// CON `--medico` SE CREA UN MÉDICO Y NO UN ADMIN, con su propio correo
// para que los dos puedan convivir. Hizo falta al mirar el panel de la
// app del cliente: publicar un informe pide `expediente.escribir`, que un
// admin de clínica no tiene —y está bien que no lo tenga: quien decide
// qué ve el dueño sobre la salud de su mascota es quien la atendió—.
const ES_MEDICO = process.argv.includes("--medico");
// CON `--recepcion` SE CREA UNA RECEPCIONISTA. Hizo falta el 26 de
// diciembre: el boton «Anular» de las cuentas en cero se reporto roto
// *para recepcion*, y un admin no sirve para mirarlo —ve botones que
// recepcion no ve, y al reves—. El rol se prueba con el rol.
const ES_RECEPCION = process.argv.includes("--recepcion");
const SUFIJO = ES_MEDICO ? "-medico" : ES_RECEPCION ? "-recepcion" : "";
const CORREO = `${PREFIJO}${SUFIJO}@probe.test`;
const CLAVE = "Navegador2026!";

/**
 * LAS CLAVES FORÁNEAS SE LEEN DEL CATÁLOGO, NO SE ESCRIBEN A MANO.
 *
 * Esto anulaba DOS columnas a mano —`uso_api.persona_id` y
 * `bitacora_auditoria.persona_id`— y se cayó el 9 de diciembre con
 * `inv_movimientos_persona_id_fkey`: el usuario desechable de una
 * corrida anterior había hecho un movimiento de inventario, y la
 * tercera FK no estaba en la lista.
 *
 * Medido: hay **53 claves foráneas a `personas` con `NO ACTION`**. Una
 * lista escrita a mano de 53 entradas se queda corta la primera vez que
 * alguien agrega una tabla, y no falla al agregarla: falla meses después
 * en la limpieza de un guion de prueba.
 *
 * Es exactamente la forma de D-006, donde la purga de una clínica se
 * trabó por 42 FK que nadie había enumerado. La salida es la misma:
 * preguntarle al catálogo.
 */
async function columnasQueApuntanAPersonas(): Promise<Array<{ tabla: string; columna: string }>> {
  const r = await pool.query<{ tabla: string; columna: string }>(
    `SELECT tc.table_name AS tabla, kcu.column_name AS columna
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON kcu.constraint_name = tc.constraint_name
       JOIN information_schema.constraint_column_usage ccu
         ON ccu.constraint_name = tc.constraint_name
       JOIN information_schema.referential_constraints rc
         ON rc.constraint_name = tc.constraint_name
      WHERE tc.constraint_type = 'FOREIGN KEY'
        AND ccu.table_name = 'personas'
        AND rc.delete_rule NOT IN ('CASCADE', 'SET NULL')
      ORDER BY 1, 2`
  );
  return r.rows;
}

async function limpiar() {
  await pool.query(
    `DELETE FROM invitaciones_medico
      WHERE email = $1 OR persona_id IN (SELECT id FROM personas WHERE email = $1)`,
    [CORREO]
  );

  const columnas = await columnasQueApuntanAPersonas();

  // EL LIBRO DE CONTROLADOS NO SE DEJA TOCAR, y es su razón de ser: un
  // trigger prohíbe todo UPDATE sobre `ctl_libro`. Borrar la persona
  // dispara el `ON DELETE SET NULL` de sus dos columnas de responsable,
  // que para el trigger es un UPDATE, y la limpieza se cae con «El
  // libro de medicamentos controlados no se puede update».
  //
  // Se desactiva el trigger SOLO para esa limpieza y dentro de una
  // transacción, para que no quede desactivado si algo falla. Es el
  // mismo patrón de `verificar_controlados_19`, que tropezó con esto
  // primero.
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query(`ALTER TABLE ctl_libro DISABLE TRIGGER trg_ctl_libro_inmutable`);

    // CADA COLUMNA EN SU SAVEPOINT. Si una tabla no se deja tocar —otro
    // trigger de solo-escritura, un CHECK— eso no puede abortar la
    // transacción entera y llevarse las cincuenta y dos restantes: es el
    // defecto que me pasó con el verificador de la 234 y con el informe
    // de listas de esta mañana.
    const noSeDejaron: string[] = [];
    for (const { tabla, columna } of columnas) {
      await c.query("SAVEPOINT una_columna");
      try {
        await c.query(
          `UPDATE ${tabla} SET ${columna} = NULL
            WHERE ${columna} IN (SELECT id FROM personas WHERE email = $1)`,
          [CORREO]
        );
        await c.query("RELEASE SAVEPOINT una_columna");
      } catch {
        await c.query("ROLLBACK TO SAVEPOINT una_columna");
        noSeDejaron.push(`${tabla}.${columna}`);
      }
    }

    // LAS QUE SE NEGARON: SE LES APAGA EL TRIGGER Y SE REINTENTA.
    //
    // `inv_movimientos` es un libro de SOLO AGREGAR, igual que
    // `ctl_libro`: un trigger prohíbe UPDATE y DELETE. Eso está bien y no
    // se discute —un movimiento de inventario no se corrige, se
    // contra-asienta— pero deja la FK apuntando a una persona que este
    // guion tiene que borrar.
    //
    // En vez de agregar `inv_movimientos` a una lista a mano —que es el
    // defecto que acabo de sacar— se apaga el trigger de CUALQUIER tabla
    // que se haya negado, derivado de lo que pasó, no de lo que supuse.
    // Y se vuelve a encender siempre: todo esto vive dentro de la
    // transacción, así que si algo falla el ROLLBACK lo deja como estaba.
    const conTriggerApagado: string[] = [];
    for (const nombre of noSeDejaron) {
      const [tabla, columna] = nombre.split(".");
      await c.query("SAVEPOINT reintento");
      try {
        await c.query(`ALTER TABLE ${tabla} DISABLE TRIGGER USER`);
        await c.query(
          `UPDATE ${tabla} SET ${columna} = NULL
            WHERE ${columna} IN (SELECT id FROM personas WHERE email = $1)`,
          [CORREO]
        );
        await c.query(`ALTER TABLE ${tabla} ENABLE TRIGGER USER`);
        await c.query("RELEASE SAVEPOINT reintento");
        conTriggerApagado.push(nombre);
      } catch (err) {
        await c.query("ROLLBACK TO SAVEPOINT reintento");
        console.log(`   NO SE PUDO limpiar ${nombre}: ${(err as Error).message}`);
      }
    }

    // LAS QUE NI ASÍ: SI LA COLUMNA ES NOT NULL, SE BORRA LA FILA.
    //
    // `chat_mensajes.autor_id` es NOT NULL —un mensaje sin autor no es un
    // mensaje— así que ponerlo en nulo no es una opción: ninguna de las
    // dos pasadas anteriores podía funcionar, y el guion moría al borrar
    // la persona. Un mensaje de chat escrito por el usuario desechable
    // del navegador no es un dato que haya que conservar; se borra con
    // su autor.
    //
    // Se decide por lo que dice el catálogo (`is_nullable`), no por una
    // lista de tablas: cualquier tabla futura con una FK obligatoria a
    // `personas` entra sola. Y se dice en voz alta cuántas filas se
    // llevó, porque borrar filas no puede ser silencioso.
    const borradas: string[] = [];
    for (const nombre of [...noSeDejaron]) {
      if (conTriggerApagado.includes(nombre)) continue;
      const [tabla, columna] = nombre.split(".");
      const obligatoria = await c.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = $1
            AND column_name = $2 AND is_nullable = 'NO'`,
        [tabla, columna]
      );
      if (obligatoria.rows[0].n === "0") continue;
      await c.query("SAVEPOINT borrar_filas");
      try {
        await c.query(`ALTER TABLE ${tabla} DISABLE TRIGGER USER`);
        const r = await c.query(
          `DELETE FROM ${tabla}
            WHERE ${columna} IN (SELECT id FROM personas WHERE email = $1)`,
          [CORREO]
        );
        await c.query(`ALTER TABLE ${tabla} ENABLE TRIGGER USER`);
        await c.query("RELEASE SAVEPOINT borrar_filas");
        borradas.push(`${nombre} (${r.rowCount} fila(s))`);
      } catch (err) {
        await c.query("ROLLBACK TO SAVEPOINT borrar_filas");
        console.log(`   NO SE PUDO borrar en ${nombre}: ${(err as Error).message}`);
      }
    }
    if (borradas.length > 0) {
      console.log(
        `   (columna(s) obligatoria(s): se borraron las filas del usuario desechable en ` +
          `${borradas.join(", ")})`
      );
    }

    await c.query(`ALTER TABLE ctl_libro ENABLE TRIGGER trg_ctl_libro_inmutable`);
    await c.query(`DELETE FROM personas WHERE email = $1`, [CORREO]);
    await c.query("COMMIT");

    if (conTriggerApagado.length > 0) {
      console.log(
        `   (${conTriggerApagado.length} tabla(s) de solo-agregar, limpiadas apagando su ` +
          `trigger dentro de la transacción: ${conTriggerApagado.join(", ")})`
      );
    }
  } catch (err) {
    await c.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    c.release();
  }
  const kc = await buscarUsuarioKeycloakPorEmail(CORREO);
  if (kc) await eliminarUsuarioKeycloak(kc);
}

async function main() {
  exigirEntornoDeDesarrollo("usuario_para_navegador");
  await limpiar();
  if (process.argv.includes("--borrar")) {
    console.log("Borrado.");
    await pool.end();
    return;
  }

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT t.id, t.nombre FROM tenants t
      JOIN tenant_modulos m ON m.tenant_id = t.id AND m.modulo = 'finanzas' AND m.estado = 'habilitado'
     WHERE t.estado_suscripcion = 'activa'
     ORDER BY (t.nombre ILIKE '%all pets%') DESC, t.creado_en
     LIMIT 1`
  );
  if (t.rowCount === 0) throw new Error("Ninguna clínica activa con el módulo finanzas.");
  const invitadoPor =
    (
      await pool.query<{ id: string }>(
        `SELECT id FROM personas WHERE tenant_id = $1 AND es_admin_clinica LIMIT 1`,
        [t.rows[0].id]
      )
    ).rows[0]?.id ?? null;

  const inv = await crearInvitacion(
    pool,
    t.rows[0].id,
    t.rows[0].nombre,
    invitadoPor,
    CORREO,
    ES_MEDICO ? "QA médica del navegador" : "QA del navegador",
    [ES_MEDICO ? "medico" : ES_RECEPCION ? "recepcion" : "admin_clinica"]
  );
  if (!inv.ok) throw new Error(`no se pudo invitar: ${inv.motivo}`);
  const alta = await fetch(`${API}/invitaciones/${inv.invitacion.token}/aceptar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      nombre: ES_MEDICO ? "QA médica del navegador" : "QA del navegador",
      // La colegiatura es obligatoria para un médico desde el prompt de
      // la invitación: sin ella el alta se rechaza.
      colegiatura: ES_MEDICO ? "MV-PROBE-NAV" : undefined,
      password: CLAVE,
    }),
  });
  const cuerpo = (await alta.json()) as { access_token?: string; error?: string };
  if (!cuerpo.access_token) throw new Error(`sin token: ${JSON.stringify(cuerpo)}`);

  console.log(JSON.stringify({ clinica: t.rows[0].nombre, correo: CORREO, clave: CLAVE }));
  await pool.end();
}

main().catch(async (e) => {
  console.error(e);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
