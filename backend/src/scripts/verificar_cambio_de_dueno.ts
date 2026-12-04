// Verificador: CAMBIAR DE DUEÑO, DEJAR SIN DUEÑO Y DESHACER.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_cambio_de_dueno.ts
//
// SIN --transpile-only. Entra al conjunto que corre ANTES DE CADA
// DESPLIEGUE.
//
// ---------------------------------------------------------------------
// EL DEFECTO QUE CUBRE
// ---------------------------------------------------------------------
//
// El único lugar del sistema que cambiaba el dueño de una mascota era la
// cola «Pacientes por asignar dueño» —964 filas en Medicavet—, con UN
// SOLO CLIC y sin confirmación. Un error de dedo mandaba la mascota a
// otro cliente y no había forma de volver atrás.
//
// LAS CUATRO ASERCIONES QUE MÁS IMPORTAN:
//
//   1. La asignación de la cola **pasa por el punto único**, así que
//      deja registro y se puede deshacer. Antes tenía su propio UPDATE.
//   2. **La historia clínica no se mueve** y las ventas **se quedan con
//      quien pagó**.
//   3. **«Deshacer» devuelve la mascota Y la fila a pendiente.** Si
//      devolviera solo la mascota, la cola seguiría diciendo que ese
//      trabajo está hecho.
//   4. A los 8 días **ya no se puede deshacer**, y lo dice con una
//      frase que explica qué hacer en su lugar.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { NOMBRE_FICHA_DE_PASO } from "../pacientes/fichaDePaso";
import {
  CambioDeDuenoInvalido,
  cambiarDueno,
  cambiosDeshacibles,
  clienteParaConfirmar,
  deshacerCambioDeDueno,
} from "../pacientes/duenoDelPaciente";
import { asignarDuenoDePaciente, pendientesDeCola } from "../migracion/estado";
import { lineaDeTiempo } from "../expediente/resumen";

const PREFIJO = "probe-dueno";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_cambio_de_dueno");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const modulo of ["expediente", "crm"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, modulo]
    );
  }
  const persona = (
    await pool.query<{ id: string }>(
      // `password_hash` es NOT NULL aunque el login sea por Keycloak:
      // la columna quedó de antes y la fila no se puede insertar sin
      // ella. Va un valor imposible de usar.
      // `es_medico` va en false EXPLÍCITO: su valor por omisión es true
      // y el CHECK «colegiatura_medico_obligatoria» rechaza un médico sin
      // colegiatura. Esta persona es de recepción, que es justo el rol
      // que el prompt nombra para esta acción.
      `INSERT INTO personas (tenant_id, nombre, email, es_medico, es_admin_clinica, password_hash)
       VALUES ($1,'Recepción Probe',$2,false,true,'sin-login-de-prueba') RETURNING id`,
      [tenantId, `${PREFIJO}-recep@probe.test`]
    )
  ).rows[0].id;

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      // =============================================================
      console.log("\n1. El escenario: una mascota en la ficha de paso");
      // =============================================================
      const paso = (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre) VALUES ($1,$2) RETURNING id`,
          [tenantId, NOMBRE_FICHA_DE_PASO]
        )
      ).rows[0].id;
      const ana = (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono, tipo_identificacion_id, numero_identificacion)
           VALUES ($1,'Ana Jiménez Rojas','8888-1111',
                   (SELECT id FROM tipos_identificacion WHERE pais_codigo = 'CR' AND codigo = '01'),
                   '1-2345-6789') RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      const beto = (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono) VALUES ($1,'Beto Mora','8888-2222') RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;

      const toby = (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
           VALUES ($1,$2,'Toby','canino','876') RETURNING id`,
          [tenantId, paso]
        )
      ).rows[0].id;

      // La fila de la cola, con el nombre que traía el expediente.
      const pendiente = (
        await db.query<{ id: string }>(
          `INSERT INTO mig_pendientes
             (tenant_id, cola, entidad, destino_id, detalle, candidatos, estado)
           VALUES ($1,'paciente_sin_dueno','paciente',$2,$3,'[]'::jsonb,'pendiente')
           RETURNING id`,
          [
            tenantId,
            toby,
            "El dueño «ANA JIMENEZ ROJAS» del expediente coincide con 2 clientes.",
          ]
        )
      ).rows[0].id;

      // Una venta y un paquete de la ficha de paso, para comprobar que
      // lo cobrado NO se mueve.
      const plantilla = (
        await db.query<{ id: string }>(
          `INSERT INTO fid_paquete_plantillas (tenant_id, codigo, nombre, precio, vigencia_dias, activa)
           VALUES ($1,'PROBE-BANOS','5 baños',50000,365,true) RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      const paquete = (
        await db.query<{ id: string }>(
          `INSERT INTO fid_paquetes
             (tenant_id, plantilla_id, propietario_id, paciente_id, precio_cobrado, estado, vence_en)
           VALUES ($1,$2,$3,$4,50000,'vigente', CURRENT_DATE + 300) RETURNING id`,
          [tenantId, plantilla, paso, toby]
        )
      ).rows[0].id;

      // =============================================================
      console.log("\n2. La confirmación trae los datos para reconocer al cliente");
      // =============================================================
      const paraConfirmar = await clienteParaConfirmar(db, tenantId, ana);
      assert(paraConfirmar !== null, "el cliente elegido se puede leer para confirmar");
      assert(
        paraConfirmar?.identificacion?.includes("1-2345-6789") === true,
        "con su identificación, que es lo que distingue a dos clientes con el mismo nombre",
        paraConfirmar?.identificacion
      );
      assert(
        paraConfirmar?.telefono === "8888-1111",
        "y con su teléfono",
        paraConfirmar?.telefono
      );
      const deLaPaso = await clienteParaConfirmar(db, tenantId, paso);
      assert(
        deLaPaso?.esFichaDePaso === true,
        "la ficha de paso se reconoce como tal: la pantalla puede decir que no es un dueño real"
      );
      assert(
        paraConfirmar?.esFichaDePaso === false,
        "y un cliente de verdad, no"
      );

      // =============================================================
      console.log("\n3. La cola asigna por el punto único, con registro");
      // =============================================================
      const asignado = await asignarDuenoDePaciente(db, tenantId, pendiente, ana, persona);
      assert(asignado.ok, "la cola asigna el dueño", asignado.motivo);
      assert(
        typeof asignado.cambioId === "string",
        "y devuelve el id del cambio: es lo que hace posible el «Deshacer» del aviso",
        asignado.cambioId
      );

      const duenoAhora = await db.query<{ propietario_id: string }>(
        `SELECT propietario_id FROM pacientes WHERE id = $1`,
        [toby]
      );
      assert(duenoAhora.rows[0].propietario_id === ana, "Toby quedó con Ana");

      const filaCola = (await pendientesDeCola(db, tenantId, "paciente_sin_dueno", true)).find(
        (f) => f.id === pendiente
      );
      assert(filaCola?.estado === "resuelto", "la fila de la cola quedó resuelta", filaCola?.estado);
      assert(
        filaCola?.cambioDeshacibleId === asignado.cambioId,
        "y la fila sabe qué cambio deshacer: antes la cola no tenía forma de revertir nada"
      );

      // LA LÍNEA DE TIEMPO. Sin esto el cambio existiría solo en una
      // tabla de auditoría que nadie abre.
      const eventos = await lineaDeTiempo(db, toby, { tipo: "dueno" });
      assert(
        eventos.length === 1 && /Pasó de .* a Ana/.test(eventos[0].titulo),
        "el cambio aparece en la línea de tiempo del paciente",
        eventos.map((e) => e.titulo)
      );
      assert(
        (eventos[0]?.detalle ?? "").includes("No se sabe quién es el dueño"),
        "con su motivo, que es lo que alguien va a querer saber al verlo",
        eventos[0]?.detalle
      );

      // =============================================================
      console.log("\n4. Lo cobrado NO se mueve");
      // =============================================================
      const delPaquete = await db.query<{ propietario_id: string }>(
        `SELECT propietario_id FROM fid_paquetes WHERE id = $1`,
        [paquete]
      );
      assert(
        delPaquete.rows[0].propietario_id === paso,
        "el paquete ya vendido se queda con el cliente anterior: es de quien pagó",
        delPaquete.rows[0].propietario_id === ana ? "se movió" : "no se movió"
      );

      // =============================================================
      console.log("\n5. «Deshacer» devuelve la mascota Y la fila");
      // =============================================================
      const vuelta = await deshacerCambioDeDueno(db, tenantId, asignado.cambioId!, persona);
      assert(vuelta.pacienteNombre === "Toby", "se deshace el cambio", vuelta);
      const duenoTrasDeshacer = await db.query<{ propietario_id: string }>(
        `SELECT propietario_id FROM pacientes WHERE id = $1`,
        [toby]
      );
      assert(
        duenoTrasDeshacer.rows[0].propietario_id === paso,
        "Toby volvió a la ficha de paso"
      );
      const filaTrasDeshacer = (
        await pendientesDeCola(db, tenantId, "paciente_sin_dueno", true)
      ).find((f) => f.id === pendiente);
      assert(
        filaTrasDeshacer?.estado === "pendiente",
        "y LA FILA VOLVIÓ A PENDIENTE: el trabajo reaparece en la cola",
        filaTrasDeshacer?.estado
      );
      assert(
        filaTrasDeshacer?.cambioDeshacibleId === null,
        "y ya no ofrece deshacer dos veces lo mismo"
      );

      // =============================================================
      console.log("\n6. Cambiar de dueño desde la ficha, con motivo");
      // =============================================================
      let sinMotivo = false;
      try {
        await cambiarDueno(db, tenantId, {
          pacienteId: toby,
          propietarioNuevoId: ana,
          motivo: "otro",
          personaId: persona,
        });
      } catch (e) {
        sinMotivo = e instanceof CambioDeDuenoInvalido;
      }
      assert(sinMotivo, "con el motivo «Otro» y sin explicación, se niega");

      const aAna = await cambiarDueno(db, tenantId, {
        pacienteId: toby,
        propietarioNuevoId: ana,
        motivo: "sin_identificar",
        personaId: persona,
      });
      assert(aAna.nuevo.id === ana, "se le puede poner dueño desde la ficha");

      // Y el caso real: la mascota pasa a otro miembro de la familia,
      // moviendo lo pendiente.
      const aBeto = await cambiarDueno(db, tenantId, {
        pacienteId: toby,
        propietarioNuevoId: beto,
        motivo: "cambio_de_dueno",
        personaId: persona,
        moverPendientes: true,
      });
      assert(aBeto.nuevo.id === beto, "y cambiarlo después, que es el caso normal");
      const paqueteTrasMover = await db.query<{ propietario_id: string }>(
        `SELECT propietario_id FROM fid_paquetes WHERE id = $1`,
        [paquete]
      );
      assert(
        paqueteTrasMover.rows[0].propietario_id === beto,
        "con «mover lo pendiente», el paquete VIGENTE sí pasa al dueño nuevo",
        paqueteTrasMover.rows[0].propietario_id
      );

      // LA HISTORIA NO SE MUEVE: el expediente sigue siendo del paciente.
      const expediente = await db.query<{ numero_expediente: string }>(
        // `::text` porque la columna es numérica y el driver devuelve un
        // número: comparar contra "876" fallaba por el tipo, no por el
        // dato. Lo encontró esta misma aserción.
        `SELECT numero_expediente::text AS numero_expediente FROM pacientes WHERE id = $1`,
        [toby]
      );
      assert(
        expediente.rows[0].numero_expediente === "876",
        "la mascota conserva su número de expediente",
        expediente.rows[0].numero_expediente
      );

      // Y el mismo dueño dos veces, no.
      let repetido = false;
      try {
        await cambiarDueno(db, tenantId, {
          pacienteId: toby,
          propietarioNuevoId: beto,
          motivo: "cambio_de_dueno",
          personaId: persona,
        });
      } catch (e) {
        repetido = e instanceof CambioDeDuenoInvalido;
      }
      assert(repetido, "asignarle el dueño que ya tiene se rechaza con una frase, no en silencio");

      // =============================================================
      console.log("\n7. «Dejar sin dueño» devuelve la mascota a la cola");
      // =============================================================
      const sinDueno = await cambiarDueno(db, tenantId, {
        pacienteId: toby,
        propietarioNuevoId: null,
        motivo: "error_asignacion",
        personaId: persona,
      });
      assert(sinDueno.nuevo.id === paso, "vuelve a la ficha de paso", sinDueno.nuevo.nombre);
      const colaTrasSinDueno = (
        await pendientesDeCola(db, tenantId, "paciente_sin_dueno", false)
      ).filter((f) => f.destinoId === toby);
      assert(
        colaTrasSinDueno.length === 1,
        "y vuelve a aparecer en la cola, UNA sola vez",
        colaTrasSinDueno.length
      );

      // =============================================================
      console.log("\n8. A los 8 días ya no se puede deshacer");
      // =============================================================
      await db.query(
        `UPDATE paciente_cambios_dueno SET creado_en = now() - interval '8 days' WHERE id = $1`,
        [sinDueno.cambioId]
      );
      const deshacibles = await cambiosDeshacibles(db, tenantId, [toby]);
      assert(
        deshacibles.every((d) => d.id !== sinDueno.cambioId),
        "un cambio de hace 8 días no está entre los deshacibles",
        deshacibles.map((d) => d.cuando)
      );
      let vencido = false;
      let mensaje = "";
      try {
        await deshacerCambioDeDueno(db, tenantId, sinDueno.cambioId, persona);
      } catch (e) {
        vencido = e instanceof CambioDeDuenoInvalido;
        mensaje = (e as Error).message;
      }
      assert(vencido, "y deshacerlo falla");
      assert(
        /Cambiar de dueño/.test(mensaje),
        "diciendo qué hacer en su lugar, no solo que no se puede",
        mensaje
      );

      // =============================================================
      console.log("\n9. El cambio deshecho NO se borra");
      // =============================================================
      const historial = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM paciente_cambios_dueno WHERE paciente_id = $1`,
        [toby]
      );
      // CUATRO: la asignación de la cola, el paso a Ana, el paso a Beto
      // y el «dejar sin dueño». DESHACER NO CREA UNO NUEVO —marca el que
      // había— y por eso siguen siendo cuatro y no cinco.
      assert(
        Number(historial.rows[0].n) === 4,
        "quedan los cuatro cambios, incluido el que se deshizo: es parte de la historia",
        historial.rows[0].n
      );
    });
  } finally {
    await limpiar();
  }

  console.log("\n" + (ok ? `TODO OK — ${total} aserciones.` : `HAY FALLOS — ${total} aserciones.`));
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await limpiar().catch(() => {});
  process.exit(1);
});
