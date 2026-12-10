// Verificador: LA DEMOSTRACIÓN GENERADA, Y EL BORRADO DE LO IMPORTADO
// — punto 29 de la cola C.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_demo_sintetica.ts
//
// SIN `--transpile-only`. Entra en `antes-del-despliegue`.
//
// ---------------------------------------------------------------------
// QUÉ TIENE QUE DEMOSTRAR, Y POR QUÉ ESTE ES DISTINTO
// ---------------------------------------------------------------------
//
// El borrado de este punto, en producción, NO SE DESHACE. No hay forma
// de volver a traer 1 308 pacientes con su historial si el `WHERE`
// estaba mal. Así que acá no alcanza con que «pase»: hay que ver
// FALLAR la guarda, sobre una clínica que no es de demostración, antes
// de confiar en que protege.
//
// Las cinco cosas que demuestra:
//
//  1. el generador es determinista y no se parece a ningún dato real;
//  2. ningún correo ni teléfono generado puede alcanzar a una persona;
//  3. la guarda `es_demostracion` RECHAZA una clínica que no lo es
//     —visto fallar, no supuesto—;
//  4. el borrado se lleva lo de origen Digital Vet **con todo lo que le
//     cuelga**, incluidas las tablas que un trigger vuelve de solo
//     agregar;
//  5. y lo generado SIGUE EN PIE después del borrado, que es la razón de
//     ser del orden del punto: primero generar, después borrar.
//
// Todo pasa en una clínica de prueba que el verificador crea y borra.
import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { borrarOrigen, contarPorTabla } from "../demo/borrarOrigen";
import {
  DOMINIO_DEMO,
  ORIGEN_SINTETICO,
  TELEFONO_DEMO,
  clientesSinteticos,
  cuantosPacientes,
  exigirClinicaDeDemostracion,
} from "../demo/pacientesSinteticos";

const PREFIJO = "probe-demo-sintetica";
const ORIGEN_VIEJO = "digital_vet";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown): void {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/**
 * BORRA LAS CLÍNICAS DE PRUEBA DE ESTE VERIFICADOR.
 *
 * Se corre al empezar Y al terminar. Al empezar porque una corrida que
 * falló a mitad deja las clínicas puestas, y entonces la siguiente
 * muere con «duplicate key value violates tenants_slug_unico» — que es
 * lo que acaba de pasarme. Un verificador que solo corre bien la
 * primera vez no sirve para la cadena previa al despliegue.
 */
async function limpiarClinicasDePrueba(): Promise<void> {
  const ids = (
    await pool.query<{ id: string }>(`SELECT id FROM tenants WHERE slug LIKE $1`, [`${PREFIJO}%`])
  ).rows.map((r) => r.id);
  if (ids.length === 0) return;
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    for (const t of [
      "crm_interacciones",
      "cuidados_preventivos",
      "atenciones",
      "pacientes",
      "propietarios",
      "personas",
    ]) {
      await c.query("SAVEPOINT limpieza");
      try {
        await c.query(`ALTER TABLE ${t} DISABLE TRIGGER USER`);
        await c.query(`DELETE FROM ${t} WHERE tenant_id = ANY($1)`, [ids]);
        await c.query(`ALTER TABLE ${t} ENABLE TRIGGER USER`);
        await c.query("RELEASE SAVEPOINT limpieza");
      } catch (err) {
        await c.query("ROLLBACK TO SAVEPOINT limpieza");
        console.log(`  (no se pudo limpiar ${t}: ${(err as Error).message.slice(0, 70)})`);
      }
    }
    await c.query(`DELETE FROM tenants WHERE id = ANY($1)`, [ids]);
    await c.query("COMMIT");
  } catch (err) {
    await c.query("ROLLBACK");
    console.log(`  (no se pudo limpiar: ${(err as Error).message.slice(0, 90)})`);
  } finally {
    c.release();
  }
}

async function main(): Promise<void> {
  exigirEntornoDeDesarrollo("verificar_demo_sintetica");
  await limpiarClinicasDePrueba();

  // ===================================================================
  console.log("\n=== 1. El generador: determinista, y nada real adentro ===");
  // ===================================================================
  const a = clientesSinteticos("semilla-a", 50);
  const b = clientesSinteticos("semilla-a", 50);
  assert(
    JSON.stringify(a) === JSON.stringify(b),
    "la misma semilla da exactamente los mismos datos: el guion es re-corrible",
    `${a.length} clientes`
  );
  const c = clientesSinteticos("semilla-b", 50);
  assert(
    JSON.stringify(a) !== JSON.stringify(c),
    "y otra semilla da otros datos"
  );
  assert(
    a.every((x) => x.telefono.startsWith(TELEFONO_DEMO) && x.telefono.length === 8),
    `TODO teléfono está en el rango reservado ${TELEFONO_DEMO}xxxx: no le suena a nadie`,
    a[0].telefono
  );
  assert(
    a.every((x) => x.email.endsWith(`@${DOMINIO_DEMO}`)),
    `y TODO correo va a @${DOMINIO_DEMO}, que no tiene MX: no puede llegar`,
    a[0].email
  );
  assert(
    a.every((x) => /^9[0-9]{8}$/.test(x.identificacion)),
    "la cédula tiene los 9 dígitos del formato tico y empieza en 9, que no es una provincia",
    a[0].identificacion
  );
  assert(
    new Set(a.map((x) => x.identificacion)).size === a.length &&
      new Set(a.map((x) => x.telefono)).size === a.length,
    "sin cédulas ni teléfonos repetidos, que serían duplicados falsos en la demostración"
  );
  // LA VACUNA TIENE QUE SER DE LA ESPECIE. Es el defecto que encontré
  // mirando la muestra: «Tos de las perreras» en un gato Angora.
  const felinos = a.flatMap((x) => x.pacientes).filter((p) => p.especie === "felino");
  assert(
    felinos.length > 0 &&
      felinos.every((p) =>
        p.preventivos
          .filter((v) => v.tipo === "vacunacion")
          .every((v) => !/perreras|canina/i.test(v.que))
      ),
    "ningún gato lleva una vacuna de perro",
    `${felinos.length} felinos revisados`
  );
  const todos = clientesSinteticos("semilla-a", 500).flatMap((x) => x.pacientes);
  const conPreventivos = todos.filter((p) => p.preventivos.length > 0);
  assert(
    conPreventivos.some((p) => p.preventivos.some((v) => v.proximoEnDias < 0)) &&
      conPreventivos.some((p) => p.preventivos.some((v) => v.proximoEnDias > 60)),
    "hay vencidos Y al día: la lista de «vencidos y por vencer» tiene algo que mostrar"
  );
  // LOS SEXOS REPARTIDOS, MEDIDOS.
  //
  // La primera versión generó los 1 007 pacientes «hembra»: la mezcla
  // FNV-1a deja los bits bajos casi iguales para semillas parecidas, y
  // `% 2` leía exactamente esos. Se vio en la primera pantalla del
  // listado, no en una aserción — así que acá está la aserción.
  const hembras = todos.filter((x) => x.sexo === "hembra").length;
  const porcentajeHembras = hembras / todos.length;
  assert(
    porcentajeHembras > 0.4 && porcentajeHembras < 0.6,
    "los sexos están repartidos, no todos iguales",
    `${(porcentajeHembras * 100).toFixed(1)}% hembras de ${todos.length}`
  );
  // Y NINGÚN NOMBRE DOMINA. Con 46 nombres para mil pacientes había
  // veintidós «Benito», que llenan el detector de duplicados de pares
  // que no son duplicados.
  const porNombre = new Map<string, number>();
  for (const x of todos) porNombre.set(x.nombre, (porNombre.get(x.nombre) ?? 0) + 1);
  const masRepetido = [...porNombre.entries()].sort((x, y) => y[1] - x[1])[0];
  assert(
    masRepetido[1] / todos.length < 0.04,
    "ningún nombre de mascota pasa del 4% del fichero",
    `${masRepetido[0]}: ${masRepetido[1]} de ${todos.length}`
  );

  // LA PROPORCIÓN, MEDIDA.
  //
  // «Que no parezca abandonada» no es una especificación: el número sí.
  // La primera versión dejaba al 86% de los pacientes en la lista de
  // llamadas, y una lista con todos adentro no dice nada.
  const enLaLista = todos.filter((p) => p.preventivos.some((v) => v.proximoEnDias <= 60)).length;
  const proporcion = enLaLista / todos.length;
  assert(
    proporcion >= 0.1 && proporcion <= 0.35,
    "entre el 10% y el 35% de los pacientes queda en la lista de llamadas, no el 86%",
    `${(proporcion * 100).toFixed(1)}% (${enLaLista} de ${todos.length})`
  );

  // ===================================================================
  console.log("\n=== 2. La guarda: una clínica que no es de demostración se RECHAZA ===");
  // ===================================================================
  // EL VALOR POR OMISIÓN DE `estado_suscripcion` TIENE QUE SER LEGAL.
  //
  // Era `'trial'`, que el CHECK de la columna rechaza desde que la 024
  // renombró los estados: cualquier INSERT que no nombrara la columna
  // fallaba. Lo encontró este verificador al crear su clínica de prueba
  // con dos columnas. Lo arregla la migración 281, y esta aserción es la
  // que avisa si vuelve.
  const porOmision = await pool.query<{ ok: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM pg_constraint
        WHERE conname = 'tenants_estado_suscripcion_check'
          AND pg_get_constraintdef(oid) LIKE '%' || (
                SELECT trim(both '''' from split_part(column_default, '::', 1))
                  FROM information_schema.columns
                 WHERE table_name = 'tenants' AND column_name = 'estado_suscripcion'
              ) || '%'
     ) AS ok`
  );
  assert(
    porOmision.rows[0].ok,
    "el valor por omisión de tenants.estado_suscripcion es uno que el CHECK acepta"
  );

  const noDemo = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, slug, es_demostracion)
       VALUES ($1, $2, false) RETURNING id`,
      [`${PREFIJO} NO demo`, `${PREFIJO}-no-demo`]
    )
  ).rows[0].id;
  const demo = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, slug, es_demostracion)
       VALUES ($1, $2, true) RETURNING id`,
      [`${PREFIJO} demo`, `${PREFIJO}-demo`]
    )
  ).rows[0].id;

  const cli = await pool.connect();
  try {
    let rechazo = "";
    try {
      await exigirClinicaDeDemostracion(cli, noDemo);
    } catch (err) {
      rechazo = (err as Error).message;
    }
    assert(
      rechazo.includes("NO está marcada"),
      "LA GUARDA FALLA COMO TIENE QUE FALLAR: una clínica sin es_demostracion se rechaza",
      rechazo.slice(0, 60)
    );
    const nombre = await exigirClinicaDeDemostracion(cli, demo);
    assert(nombre === `${PREFIJO} demo`, "y deja pasar la de demostración, diciendo su nombre", nombre);
  } finally {
    cli.release();
  }

  // ===================================================================
  console.log("\n=== 3. El borrado se lleva lo importado y no lo generado ===");
  // ===================================================================
  try {
    // LA MISMA CONEXIÓN QUE USA EL GUION, no `conAlcanceTenant`.
    //
    // `conAlcanceTenant` entra con el rol restringido de la aplicación,
    // que NO es dueño de las tablas y por eso no puede apagar un
    // trigger. El guion entra con la conexión dueña, la de las
    // migraciones. Verificar con la otra sería verificar un camino que
    // nadie recorre: lo probé y falló con «must be owner of table
    // atenciones», que es justamente el aviso que ahora el módulo
    // traduce.
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      // DOS MUNDOS EN LA MISMA CLÍNICA: lo de Digital Vet, con una
      // atención y un preventivo colgando —las dos tablas que bloquean
      // el borrado— y una interacción de CRM, que es de solo agregar
      // por trigger. Y lo generado, que tiene que sobrevivir.
      const persona = (
        await db.query<{ id: string }>(
          `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, colegiatura)
           VALUES ($1,'Demo sintética','probe-demo-sint@probe.test','x',true,'CR-99998')
           RETURNING id`,
          [demo]
        )
      ).rows[0].id;

      const crear = async (origen: string, n: number) => {
        const prop = (
          await db.query<{ id: string }>(
            `INSERT INTO propietarios (tenant_id, nombre, telefono, origen_sistema, origen_id)
             VALUES ($1,$2,$3,$4,$5) RETURNING id`,
            [demo, `Cliente ${origen} ${n}`, `6010${String(n).padStart(4, "0")}`, origen, String(n)]
          )
        ).rows[0].id;
        const pac = (
          await db.query<{ id: string }>(
            `INSERT INTO pacientes
               (tenant_id, propietario_id, numero_expediente, nombre, especie, estado,
                origen_sistema, origen_id)
             VALUES ($1,$2,$3,$4,'canino','activo',$5,$6) RETURNING id`,
            [demo, prop, 7000 + n, `Mascota ${origen} ${n}`, origen, String(n)]
          )
        ).rows[0].id;
        // Una atención: es `NO ACTION`, así que BLOQUEA el borrado del
        // paciente si no se borra antes.
        await db.query(
          // `atencion_tiene_cita_o_origen`: una atención nace de una
          // cita o de una importación. Esta es importada, así que lleva
          // su origen —lo mismo que la hace borrable por este guion—.
          `INSERT INTO atenciones
             (tenant_id, paciente_id, medico_id, estado, cerrada_en, origen_sistema, origen_id)
           VALUES ($1,$2,$3,'cerrada',now(),$4,$5)`,
          [demo, pac, persona, origen, String(n)]
        );
        await db.query(
          `INSERT INTO cuidados_preventivos
             (tenant_id, paciente_id, tipo, vacuna, origen_sistema,
              fecha_aplicacion, fecha_proxima_recomendada)
           VALUES ($1,$2,'vacunacion','Rabia',$3, now()::date - 300, now()::date + 65)`,
          [demo, pac, origen]
        );
        // Una interacción de CRM: la tabla tiene un trigger que prohíbe
        // UPDATE y DELETE. Es la que obliga al reintento.
        await db.query(
          `INSERT INTO crm_interacciones
             (tenant_id, propietario_id, paciente_id, tipo, ocurrido_en, origen_tabla, resumen)
           VALUES ($1,$2,$3,'atencion_cerrada',now(),'atenciones',$4)`,
          [demo, prop, pac, `interacción ${origen} ${n}`]
        );
        return { prop, pac };
      };

      const viejos = [await crear(ORIGEN_VIEJO, 1), await crear(ORIGEN_VIEJO, 2)];
      const generados = [await crear(ORIGEN_SINTETICO, 11), await crear(ORIGEN_SINTETICO, 12)];
      assert(
        viejos.length === 2 && generados.length === 2,
        "sembrados: 2 clientes de origen Digital Vet y 2 generados, con atención, preventivo e interacción cada uno"
      );

      // --- el conteo previo no escribe ------------------------------
      const cuenta = await contarPorTabla(db, demo, ORIGEN_VIEJO);
      const aBorrar = cuenta.filter((p) => !p.cascada).reduce((x, p) => x + p.filas, 0);
      // EL INFORME PREVIO TIENE QUE CONTAR LO QUE SE VA POR CASCADA.
      //
      // Decía «32 filas en 13 tablas» cuando se iban a ir cientos:
      // `cuidados_preventivos` y `crm_interacciones` tienen ON DELETE
      // CASCADE, así que no están en el orden de borrado y no se
      // contaban. Para un borrado que no se deshace, un total que no es
      // el total no es un informe.
      const tablasCascada = cuenta.filter((p) => p.cascada).map((p) => p.tabla);
      const tablasDelPlan = cuenta.filter((p) => !p.cascada).map((p) => p.tabla);
      assert(
        tablasCascada.includes("crm_interacciones"),
        "el informe previo cuenta TAMBIÉN lo que se va por cascada, no solo lo que borra a mano",
        cuenta.filter((p) => p.filas > 0).map((p) => `${p.tabla}:${p.filas}${p.cascada ? "(c)" : ""}`)
      );
      // `cuidados_preventivos` SÍ está en el plan, y no por cascada:
      // `notificaciones` le apunta sin regla de borrado, así que el
      // recorrido baja por ahí. Lo afirmé al revés y el verificador me
      // corrigió — es la segunda vez hoy que una suposición mía sobre
      // las claves foráneas resulta falsa.
      assert(
        tablasDelPlan.includes("cuidados_preventivos"),
        "y los preventivos se borran a mano, porque `notificaciones` les apunta sin cascada",
        tablasDelPlan
      );
      assert(
        new Set(cuenta.map((p) => p.tabla)).size === new Set(tablasCascada.concat(tablasDelPlan)).size &&
          tablasCascada.every((t) => !tablasDelPlan.includes(t)),
        "y ninguna tabla se cuenta dos veces: el total no exagera",
        { plan: tablasDelPlan.length, cascada: tablasCascada.length }
      );
      const antesDelConteo = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM pacientes WHERE tenant_id = $1`,
        [demo]
      );
      assert(
        antesDelConteo.rows[0].n === "4",
        "y CONTAR NO BORRA: los 4 pacientes siguen ahí después del conteo",
        antesDelConteo.rows[0].n
      );

      // --- el borrado de verdad -------------------------------------
      await db.query("SAVEPOINT antes_de_borrar");
      // LAS CLAVES PENDIENTES DE LA SIEMBRA se resuelven acá, porque
      // `ALTER TABLE` no convive con eventos colgando y el verificador
      // siembra en la misma transacción. Lo que NO se toca es lo de
      // después: que los borrados dejen eventos pendientes y el
      // `ENABLE TRIGGER` final los tenga que verificar es parte de lo
      // que hay que probar — este verificador lo tapaba y el defecto
      // apareció recién en producción, con 26 755 borrados ya hechos.
      await db.query("SET CONSTRAINTS ALL IMMEDIATE");
      const r = await borrarOrigen(db, demo, ORIGEN_VIEJO);
      assert(r.borradas === aBorrar, "borró exactamente lo que había contado", {
        contado: aBorrar,
        borrado: r.borradas,
      });
      // SOLO `atenciones` NECESITA QUE SE LE APAGUE EL TRIGGER.
      //
      // Yo había afirmado que también `crm_interacciones`, y es falso:
      // esa tabla tiene `ON DELETE CASCADE`, así que no está en el plan
      // de borrado, y su trigger de inmutabilidad —como el de
      // atenciones— solo actúa cuando la operación es DIRECTA
      // (`pg_trigger_depth() = 1`). Una cascada pasa igual. El diseño
      // era mejor que mi suposición: la regla protege el borrado a mano
      // de una interacción, no el borrado del cliente entero.
      assert(
        r.conTriggerApagado.length === 1 && r.conTriggerApagado[0] === "atenciones",
        "apagó el trigger de DELETE de atenciones, que es la única del plan que lo tiene",
        r.conTriggerApagado
      );
      // Y LOS VOLVIÓ A ENCENDER: un trigger de inmutabilidad apagado es
      // peor que el problema que vino a resolver.
      const encendidos = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM pg_trigger
          WHERE NOT tgisinternal AND tgenabled = 'D'
            AND tgrelid = ANY($1::regclass[])`,
        [r.conTriggerApagado]
      );
      assert(
        encendidos.rows[0].n === "0",
        "y NINGUNO quedó apagado al terminar",
        encendidos.rows[0].n
      );
      // Y LA TRANSACCIÓN SIGUE USABLE después del borrado. Si el
      // `ENABLE TRIGGER` final hubiera fallado —porque los borrados
      // dejaron claves diferidas sin verificar— esta consulta tiraría
      // «current transaction is aborted». Es la aserción que le faltaba
      // al verificador: en producción se perdieron 26 755 borrados por
      // ese último paso.
      const sigueViva = await db.query<{ uno: number }>(`SELECT 1 AS uno`);
      assert(
        sigueViva.rows[0].uno === 1,
        "la transacción sigue viva después del borrado: el último paso no la abortó"
      );

      const quedan = await db.query<{ dv: string; gen: string; at: string; prev: string; inter: string }>(
        `SELECT (SELECT count(*)::text FROM pacientes
                  WHERE tenant_id = $1 AND origen_sistema = $2) AS dv,
                (SELECT count(*)::text FROM pacientes
                  WHERE tenant_id = $1 AND origen_sistema = $3) AS gen,
                (SELECT count(*)::text FROM atenciones a JOIN pacientes p ON p.id = a.paciente_id
                  WHERE p.tenant_id = $1) AS at,
                (SELECT count(*)::text FROM cuidados_preventivos
                  WHERE tenant_id = $1 AND origen_sistema = $2) AS prev,
                (SELECT count(*)::text FROM crm_interacciones
                  WHERE tenant_id = $1) AS inter`,
        [demo, ORIGEN_VIEJO, ORIGEN_SINTETICO]
      );
      assert(quedan.rows[0].dv === "0", "no queda NINGÚN paciente de origen Digital Vet", quedan.rows[0].dv);
      assert(
        quedan.rows[0].prev === "0",
        "ni ninguno de sus preventivos: se fue lo que colgaba",
        quedan.rows[0].prev
      );
      assert(
        quedan.rows[0].gen === "2",
        "Y LOS GENERADOS SIGUEN EN PIE: es la razón del orden del punto",
        quedan.rows[0].gen
      );
      assert(
        quedan.rows[0].at === "2",
        "las atenciones que quedan son las de los generados, dos",
        quedan.rows[0].at
      );
      assert(
        quedan.rows[0].inter === "2",
        "y las interacciones de CRM de los generados no se tocaron",
        quedan.rows[0].inter
      );

      await db.query("ROLLBACK TO SAVEPOINT antes_de_borrar");
      const trasDeshacer = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM pacientes WHERE tenant_id = $1`,
        [demo]
      );
      assert(
        trasDeshacer.rows[0].n === "4",
        "y todo era UNA transacción: al deshacerla vuelven los 4 pacientes",
        trasDeshacer.rows[0].n
      );
      await db.query("ROLLBACK");
    } finally {
      // ROLLBACK ANTES DE DEVOLVER LA CONEXIÓN, pase lo que pase.
      //
      // Si una aserción explota, la transacción queda abortada y la
      // conexión vuelve al pool en ese estado: la siguiente cosa que la
      // tome —la limpieza, acá— falla con «current transaction is
      // aborted» y tapa el error de verdad. Dos corridas perdidas.
      try {
        await db.query("ROLLBACK");
      } catch {
        /* ya estaba cerrada */
      }
      db.release();
    }
  } catch (err) {
    // EL ERROR SE DICE ACÁ, antes de la limpieza: si se deja para el
    // `catch` de arriba, lo que se ve es el fallo de la limpieza.
    console.log(`[FALLO] ${err instanceof Error ? err.message : err}`);
    ok = false;
    total += 1;
  } finally {
    await limpiarClinicasDePrueba();
  }

  console.log(
    `\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones. ` +
      `El generador produce ${cuantosPacientes(a)} pacientes para 50 clientes.`
  );
  await pool.end();
  if (!ok) process.exit(1);
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});
