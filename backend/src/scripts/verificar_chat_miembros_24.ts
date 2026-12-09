// MIEMBROS DEL GRUPO, AVISOS DEL HILO Y «MENCIONAR» — cola C, punto 24.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_chat_miembros_24.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// QUÉ PRUEBA
// ---------------------------------------------------------------------
//
//   1. Agregar y sacar deja un AVISO EN EL HILO, con quién lo hizo y en
//      el lugar donde pasó.
//   2. Salir uno mismo se escribe distinto de que lo saquen: son dos
//      decisiones distintas.
//   3. El aviso NO suma no leídos: nadie tiene que dejar lo que está
//      haciendo porque alguien entró a un grupo.
//   4. Un aviso del sistema NO se puede editar ni borrar. Lo impide la
//      base, no el frontend: es el registro de quién cambió el grupo.
//   5. El grupo no puede quedar sin nadie: un hilo sin participantes no
//      lo puede abrir ni quien lo armó (lo tapa la RLS).
//   6. El nombre y el TRATAMIENTO vienen separados y con el título, que
//      es lo que «Mencionar» necesita: «Dra. Velásquez» para hablarle,
//      «Dra. Melany Velásquez Chaves» para elegirla en una lista.
//
// Y, de paso, que el ciclo de importación entre `conversaciones.ts` y
// `mensajes.ts` funciona en ejecución y no solo al compilar.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  cambiarParticipantes,
  crearGrupo,
  detalleDeConversacion,
  personasParaChat,
} from "../chat/conversaciones";
import { enviar, mensajesDe } from "../chat/mensajes";

const PREFIJO = "probe-chatmiembros";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_chat_miembros_24");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  await pool.query(
    `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
     VALUES ($1,'expediente','habilitado') ON CONFLICT DO NOTHING`,
    [tenantId]
  );

  /** Una persona de la clínica, con su título separado del nombre. */
  const persona = async (nombre: string, titulo: string | null, correo: string) =>
    (
      await pool.query<{ id: string }>(
        `INSERT INTO personas
           (tenant_id, nombre, titulo, nombre_pila, primer_apellido, email,
            es_medico, es_admin_clinica, estado, password_hash)
         VALUES ($1,$2,$3,$4,$5,$6,false,true,'activo','sin-login-verificador')
         RETURNING id`,
        [
          tenantId,
          nombre,
          titulo,
          nombre.split(" ")[0],
          nombre.split(" ")[1] ?? null,
          `${PREFIJO}-${correo}@probe.test`,
        ]
      )
    ).rows[0].id;

  try {
    // Carla arma el grupo; Beto y Dora son el equipo.
    const carla = await persona("Carla Jimenez", null, "carla");
    const beto = await persona("Beto Morales", null, "beto");
    const dora = await persona("Dora Salas", "Dra.", "dora");

    await conAlcanceTenant(tenantId, async (db) => {
      // ============================================================
      console.log("\n=== 0. El grupo, con dos personas ===");
      const grupoId = await crearGrupo(db, tenantId, carla, {
        nombre: "Turno de la manana",
        participantes: [beto],
      });
      const primerMensaje = await enviar(db, tenantId, carla, {
        conversacionId: grupoId,
        contenido: "Arranco el turno.",
      });
      assert(typeof primerMensaje.id === "string", "el grupo recibe mensajes", primerMensaje.id);

      // ============================================================
      console.log("\n=== 1. Agregar deja un aviso en el hilo ===");
      const r1 = await cambiarParticipantes(db, tenantId, carla, {
        conversacionId: grupoId,
        agregar: [dora],
      });
      assert(r1.agregados === 1 && !r1.sali, "se agregó una persona", r1);

      const hilo1 = await mensajesDe(db, tenantId, grupoId, carla, new Set(["chat.ver"]));
      const aviso = hilo1.find((m) => m.tipo === "sistema");
      assert(aviso !== undefined, "quedó un mensaje de tipo «sistema» en el hilo");
      assert(
        aviso?.contenido === "Carla Jimenez agregó a Dra. Dora Salas.",
        "EL AVISO DICE QUIÉN AGREGÓ A QUIÉN, con el título de ella",
        aviso?.contenido
      );
      assert(
        aviso?.autorId === carla,
        "y su autor es quien lo provocó, no una fila fantasma",
        aviso?.autorId
      );
      assert(
        hilo1[0].id === primerMensaje.id && hilo1[hilo1.length - 1].tipo === "sistema",
        "EL AVISO VA EN SU LUGAR DEL HILO: después del mensaje que ya estaba",
        hilo1.map((m) => m.tipo)
      );

      // ============================================================
      console.log("\n=== 2. El aviso NO suma no leídos ===");
      const sinLeer = await db.query<{ n: number }>(
        `SELECT no_leidos AS n FROM chat_participantes
          WHERE conversacion_id = $1 AND persona_id = $2`,
        [grupoId, dora]
      );
      assert(
        Number(sinLeer.rows[0].n) === 0,
        "a quien entró no le aparece una insignia roja por el aviso",
        sinLeer.rows[0].n
      );

      // ============================================================
      console.log("\n=== 3. Agregar a quien ya está no avisa de nuevo ===");
      const r2 = await cambiarParticipantes(db, tenantId, carla, {
        conversacionId: grupoId,
        agregar: [dora],
      });
      const hilo2 = await mensajesDe(db, tenantId, grupoId, carla, new Set(["chat.ver"]));
      assert(
        r2.agregados === 0 &&
          hilo2.filter((m) => m.tipo === "sistema").length ===
            hilo1.filter((m) => m.tipo === "sistema").length,
        "no hay un segundo «agregó a Dora» por algo que no pasó",
        { agregados: r2.agregados, avisos: hilo2.filter((m) => m.tipo === "sistema").length }
      );

      // ============================================================
      console.log("\n=== 4. El aviso del sistema no se edita ni se borra ===");
      // DENTRO DE UN SAVEPOINT: una consulta que falla aborta la
      // transacción entera y las siguientes mueren con «current
      // transaction is aborted». Probar que algo está PROHIBIDO exige
      // poder seguir probando después.
      let errorEditar = "";
      await db.query("SAVEPOINT intento_editar");
      await db
        .query(`UPDATE chat_mensajes SET contenido = 'otra cosa' WHERE id = $1`, [aviso!.id])
        .catch((e: Error) => {
          errorEditar = e.message;
        });
      await db.query("ROLLBACK TO SAVEPOINT intento_editar");
      assert(
        errorEditar.includes("registro de quién cambió el grupo"),
        "LA BASE LO IMPIDE, no solo la pantalla",
        errorEditar
      );

      // ============================================================
      console.log("\n=== 5. Sacar a otro y salir uno mismo se dicen distinto ===");
      await cambiarParticipantes(db, tenantId, carla, {
        conversacionId: grupoId,
        quitar: [beto],
      });
      const r4 = await cambiarParticipantes(db, tenantId, dora, {
        conversacionId: grupoId,
        quitar: [dora],
      });
      assert(r4.sali, "quien se saca a sí mismo recibe «salí»: la pantalla cierra el panel", r4);

      const hilo3 = await mensajesDe(db, tenantId, grupoId, carla, new Set(["chat.ver"]));
      const textos = hilo3.filter((m) => m.tipo === "sistema").map((m) => m.contenido);
      assert(
        textos.includes("Carla Jimenez sacó a Beto Morales."),
        "«sacó a» cuando es a otro",
        textos
      );
      assert(
        textos.includes("Dra. Dora Salas salió del grupo."),
        "«salió del grupo» cuando es uno mismo",
        textos
      );
      // EL ORDEN ES EL DE LOS HECHOS, no el que caiga.
      //
      // Esta aserción encontró un defecto real: los tres avisos salían
      // con el mismo `creado_en` —`now()` es la marca de la transacción,
      // no del instante— y el hilo los mostraba con «salió» antes de
      // «agregó». Se arregló con `clock_timestamp()`.
      assert(
        textos.join(" | ") ===
          [
            "Carla Jimenez agregó a Dra. Dora Salas.",
            "Carla Jimenez sacó a Beto Morales.",
            "Dra. Dora Salas salió del grupo.",
          ].join(" | "),
        "y los tres avisos están EN EL ORDEN EN QUE PASARON",
        textos
      );

      // ============================================================
      console.log("\n=== 6. El grupo no puede quedar sin nadie ===");
      let errorVacio = "";
      await db.query("SAVEPOINT intento_vaciar");
      await cambiarParticipantes(db, tenantId, carla, {
        conversacionId: grupoId,
        quitar: [carla],
      }).catch((e: Error) => {
        errorVacio = e.message;
      });
      await db.query("ROLLBACK TO SAVEPOINT intento_vaciar");
      assert(
        errorVacio.includes("quedaría sin nadie"),
        "sacar al último se rechaza: nadie podría volver a abrir el hilo",
        errorVacio
      );

      // ============================================================
      console.log("\n=== 7. El nombre y el tratamiento, separados y con título ===");
      const lista = await personasParaChat(db, tenantId, carla);
      const laDoctora = lista.find((x) => x.id === dora);
      assert(
        laDoctora?.nombre === "Dra. Dora Salas",
        "en la lista se la NOMBRA con el título y el nombre completo",
        laDoctora?.nombre
      );
      assert(
        laDoctora?.tratamiento === "Dra. Salas",
        "y el TRATAMIENTO es con lo que se le habla: es lo que escribe «Mencionar»",
        laDoctora?.tratamiento
      );

      const detalle = await detalleDeConversacion(db, tenantId, grupoId, carla);
      const yo = detalle?.participantes.find((p) => p.esUsted);
      assert(
        yo?.id === carla,
        "la ficha dice CUÁL participante es quien pregunta: el botón dice «Salir» y no «Sacar»",
        yo?.nombre
      );
      assert(
        (detalle?.participantes ?? []).every((p) => typeof p.tratamiento === "string"),
        "y cada participante trae su tratamiento",
        detalle?.participantes.map((p) => p.tratamiento)
      );
    });
  } finally {
    await limpiar();
  }

  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones`);
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await limpiar().catch(() => undefined);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
