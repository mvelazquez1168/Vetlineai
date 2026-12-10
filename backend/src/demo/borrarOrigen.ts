import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// BORRAR TODO LO QUE ENTRÓ DE UN ORIGEN, EN UNA CLÍNICA
// ---------------------------------------------------------------------
//
// Punto 29 de la cola C. Vive acá y no dentro del guion porque lo usan
// dos: el guion de línea de comandos y el verificador. Si el verificador
// tuviera su propia copia del orden de borrado, no estaría verificando
// nada —probaría su copia— y es justo lo que no puede pasar con un
// borrado que en producción no se deshace.
//
// POR QUÉ LA LISTA DE TABLAS NO ESTÁ ESCRITA: se calcula del catálogo
// de Postgres. La primera versión llevaba dieciocho tablas a mano, dos
// de ellas inexistentes porque las nombré de memoria. Es el D-006 otra
// vez: la purga se trabó con 42 claves foráneas porque alguien creyó que
// eran una.
//
// De las claves que apuntan a `pacientes` y `propietarios`, hoy:
//
//   · con `ON DELETE CASCADE` → se van solas;
//   · con `ON DELETE SET NULL` → quedan con el campo en nulo, que es lo
//     correcto: un comprobante fiscal emitido no se borra porque se
//     borre el cliente;
//   · SIN regla (`NO ACTION` o `RESTRICT`) → BLOQUEAN el borrado, y son
//     las únicas que hay que borrar antes.
// ---------------------------------------------------------------------

/** Una tabla a borrar, con la condición que la liga al origen. */
export interface PasoDeBorrado {
  tabla: string;
  /** SQL con `$1` = tenant y `$2` = origen. */
  donde: string;
  /** Profundidad: se borra de mayor a menor. */
  nivel: number;
}

interface ClaveQueBloquea {
  tabla: string;
  columna: string;
  /** La columna apuntada: casi siempre `id`. */
  apuntaA: string;
}

/**
 * LAS CLAVES QUE BLOQUEAN UN BORRADO DE `tabla`.
 *
 * `confdeltype` es la regla: `c` cascada, `n` nulo, `d` valor por
 * omisión, `a` ninguna, `r` restringe. Solo `a` y `r` hacen fallar el
 * `DELETE`.
 *
 * Se excluyen las auto-referencias (`pacientes` → `pacientes`, que es el
 * paciente unificado): bajan con la misma tabla.
 */
async function hijas(
  db: PoolClient,
  tabla: string,
  reglas: string[]
): Promise<ClaveQueBloquea[]> {
  const r = await db.query<ClaveQueBloquea>(
    `SELECT c.conrelid::regclass::text AS tabla,
            (SELECT a.attname FROM pg_attribute a
              WHERE a.attrelid = c.conrelid AND a.attnum = c.conkey[1]) AS columna,
            (SELECT a.attname FROM pg_attribute a
              WHERE a.attrelid = c.confrelid AND a.attnum = c.confkey[1]) AS "apuntaA"
       FROM pg_constraint c
      WHERE c.contype = 'f'
        AND c.confrelid = $1::regclass
        AND c.confdeltype = ANY($2)
        AND c.conrelid <> c.confrelid
      ORDER BY 1`,
    [tabla, reglas]
  );
  return r.rows;
}

/** Las que hacen fallar el DELETE: hay que borrarlas antes. */
async function clavesQueBloquean(db: PoolClient, tabla: string): Promise<ClaveQueBloquea[]> {
  return hijas(db, tabla, ["a", "r"]);
}

/**
 * Las que se van solas… PERO QUE PUEDEN TENER SU PROPIO BLOQUEADOR.
 *
 * Esto lo enseñó el borrado de la demostración de producción, que falló
 * con «update or delete on table "casos" violates foreign key constraint
 * uso_api_caso_id_fkey». El camino es:
 *
 *   pacientes → casos (CASCADA) → uso_api (SIN REGLA, bloquea)
 *
 * `casos` se iba sola, así que mi recorrido no bajaba por ahí y nunca
 * veía a `uso_api`. Y `uso_api` no tiene cascada A PROPÓSITO: es el
 * rastro del consumo de IA, lo mismo que obliga a la purga de una
 * clínica a nombrarlo (ver `tablasTenant.ts`).
 *
 * O sea que el recorrido tiene que bajar TAMBIÉN por las cascadas, no
 * para borrarlas —se van solas— sino para encontrar lo que las frena.
 * La transacción se deshizo entera y no se borró nada, que es lo único
 * que hizo bien este episodio.
 */
async function clavesEnCascada(db: PoolClient, tabla: string): Promise<ClaveQueBloquea[]> {
  return hijas(db, tabla, ["c"]);
}

/**
 * EL ORDEN DE BORRADO, CALCULADO DESDE UNA RAÍZ.
 *
 * El tope de profundidad existe para que un ciclo de claves no cuelgue
 * esto: si se alcanza, es un dato que hay que mirar, no un caso a
 * ignorar en silencio.
 */
export async function ordenDeBorrado(
  db: PoolClient,
  raiz: string,
  dondeRaiz: string,
  nivel = 0,
  vistas = new Set<string>(),
  /** `false` cuando esta tabla se va por cascada: no se borra, se recorre. */
  seBorra = true
): Promise<PasoDeBorrado[]> {
  if (nivel > 6) throw new Error(`Las claves foráneas de ${raiz} bajan más de 6 niveles.`);
  const pasos: PasoDeBorrado[] = seBorra
    ? [{ tabla: raiz, donde: dondeRaiz, nivel }]
    : [];

  // Las que bloquean: se borran antes, y se sigue bajando por ellas.
  for (const k of await clavesQueBloquean(db, raiz)) {
    if (vistas.has(`${k.tabla}.${k.columna}`)) continue;
    vistas.add(`${k.tabla}.${k.columna}`);
    const donde = `${k.columna} IN (SELECT ${k.apuntaA} FROM ${raiz} WHERE ${dondeRaiz})`;
    pasos.push(...(await ordenDeBorrado(db, k.tabla, donde, nivel + 1, vistas, true)));
  }

  // Y las que se van por cascada: NO se borran, pero se recorren para
  // encontrar a quien las frena. Es lo que faltaba (ver
  // `clavesEnCascada`). El tope de profundidad es el mismo, así que
  // esto no puede recorrer el esquema entero.
  if (nivel < 4) {
    for (const k of await clavesEnCascada(db, raiz)) {
      if (vistas.has(`cascada:${k.tabla}.${k.columna}`)) continue;
      vistas.add(`cascada:${k.tabla}.${k.columna}`);
      const donde = `${k.columna} IN (SELECT ${k.apuntaA} FROM ${raiz} WHERE ${dondeRaiz})`;
      pasos.push(...(await ordenDeBorrado(db, k.tabla, donde, nivel + 1, vistas, false)));
    }
  }
  return pasos;
}

/**
 * Los pasos para borrar un origen entero: pacientes y clientes.
 *
 * UNA TABLA, UN PASO, con la UNIÓN de los caminos que llegan a ella.
 *
 * Varias tablas se alcanzan por más de un camino: `notificaciones`
 * cuelga de los preventivos y también de las citas, y `atenciones` del
 * paciente y de su cuenta. Con un paso por camino, el informe previo
 * contaba la misma fila dos veces —decía 8 donde se iban 6— y el log
 * mostraba «atenciones: 4» y «atenciones: 4354» como si fueran dos
 * tablas. Para un borrado que no se deshace, el número tiene que ser el
 * número.
 *
 * El nivel del paso agrupado es el MÁS PROFUNDO de sus caminos: si una
 * tabla hace falta borrarla antes que algo, el orden lo manda ese.
 */
export async function pasosDelOrigen(db: PoolClient): Promise<PasoDeBorrado[]> {
  const raiz = `tenant_id = $1 AND origen_sistema = $2`;
  const sueltos = [
    ...(await ordenDeBorrado(db, "pacientes", raiz)),
    ...(await ordenDeBorrado(db, "propietarios", raiz)),
  ];
  const porTabla = new Map<string, { condiciones: string[]; nivel: number }>();
  for (const p of sueltos) {
    const previo = porTabla.get(p.tabla);
    if (previo) {
      if (!previo.condiciones.includes(p.donde)) previo.condiciones.push(p.donde);
      previo.nivel = Math.max(previo.nivel, p.nivel);
    } else {
      porTabla.set(p.tabla, { condiciones: [p.donde], nivel: p.nivel });
    }
  }
  return [...porTabla.entries()]
    .map(([tabla, v]) => ({
      tabla,
      donde:
        v.condiciones.length === 1
          ? v.condiciones[0]
          : v.condiciones.map((c) => `(${c})`).join(" OR "),
      nivel: v.nivel,
    }))
    .sort((a, b) => b.nivel - a.nivel);
}

/**
 * LAS TABLAS QUE SE VAN SOLAS, POR CASCADA.
 *
 * No hay que borrarlas, pero SÍ hay que contarlas: el informe previo de
 * un borrado que no se deshace tiene que decir cuántas filas
 * desaparecen, no cuántas sentencias se van a ejecutar. La primera
 * versión decía «32 filas en 13 tablas» cuando se iban a ir cientos, y
 * eso no es un informe: es una cifra que tranquiliza.
 *
 * Un solo nivel: alcanza para el orden de magnitud y no multiplica las
 * consultas por el árbol entero.
 */
async function porCascada(db: PoolClient, tabla: string): Promise<ClaveQueBloquea[]> {
  const r = await db.query<ClaveQueBloquea>(
    `SELECT c.conrelid::regclass::text AS tabla,
            (SELECT a.attname FROM pg_attribute a
              WHERE a.attrelid = c.conrelid AND a.attnum = c.conkey[1]) AS columna,
            (SELECT a.attname FROM pg_attribute a
              WHERE a.attrelid = c.confrelid AND a.attnum = c.confkey[1]) AS "apuntaA"
       FROM pg_constraint c
      WHERE c.contype = 'f'
        AND c.confrelid = $1::regclass
        AND c.confdeltype = 'c'
        AND c.conrelid <> c.confrelid
      ORDER BY 1`,
    [tabla]
  );
  return r.rows;
}

/** Cuántas filas tocaría cada paso, sin borrar nada. */
export async function contarPorTabla(
  db: PoolClient,
  tenantId: string,
  origen: string
): Promise<Array<PasoDeBorrado & { filas: number; cascada?: boolean }>> {
  const salida: Array<PasoDeBorrado & { filas: number; cascada?: boolean }> = [];
  for (const paso of await pasosDelOrigen(db)) {
    const r = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM ${paso.tabla} WHERE ${paso.donde}`,
      [tenantId, origen]
    );
    salida.push({ ...paso, filas: Number(r.rows[0].n) });
  }
  // Y lo que se va solo detrás de cada raíz, SIN CONTAR DOS VECES.
  //
  // `pacientes` cuelga de `propietarios` con cascada y además es una
  // raíz del plan: aparecía en las dos listas y el total decía 4 068
  // cuando eran 3 061. Un informe previo de un borrado que no se
  // deshace no puede exagerar ni achicar.
  const yaEnElPlan = new Set(salida.map((x) => x.tabla));
  for (const raiz of ["pacientes", "propietarios"]) {
    for (const k of await porCascada(db, raiz)) {
      if (yaEnElPlan.has(k.tabla)) continue;
      const donde = `${k.columna} IN (SELECT ${k.apuntaA} FROM ${raiz} ` +
        `WHERE tenant_id = $1 AND origen_sistema = $2)`;
      const r = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM ${k.tabla} WHERE ${donde}`,
        [tenantId, origen]
      );
      const filas = Number(r.rows[0].n);
      if (filas > 0) {
        salida.push({ tabla: k.tabla, donde, nivel: 1, filas, cascada: true });
        yaEnElPlan.add(k.tabla);
      }
    }
  }
  return salida;
}

export interface ResultadoDelBorrado {
  borradas: number;
  porTabla: Array<{ tabla: string; filas: number }>;
  /** Las que hubo que borrar apagando su trigger de solo-agregar. */
  conTriggerApagado: string[];
}

/**
 * BORRA, DENTRO DE LA TRANSACCIÓN DE QUIEN LLAMA.
 *
 * No abre ni cierra la transacción a propósito: así el guion la confirma
 * y el verificador la deshace, y los dos ejercitan ESTE código y no dos
 * parecidos. Quien llama tiene que haber hecho `BEGIN`.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ LOS TRIGGERS SE APAGAN ANTES Y NO CUANDO FALLAN
 * ---------------------------------------------------------------------
 *
 * La primera versión apagaba el trigger de la tabla que se negaba, en el
 * momento. No funciona: `ALTER TABLE` falla con «cannot ALTER TABLE
 * because it has pending trigger events» en cuanto hubo un `DELETE`
 * antes en la misma transacción. Apagar un trigger y borrar son dos
 * cosas que no se intercalan.
 *
 * Así que se apagan TODOS los de las tablas del plan **antes del primer
 * borrado**, y se vuelven a encender al final. Están dentro de la
 * transacción: si algo falla, el `ROLLBACK` los deja como estaban.
 *
 * Y NO SE USA `SET CONSTRAINTS ALL DEFERRED`: con el orden calculado no
 * hace falta, y era justamente lo que dejaba los eventos pendientes que
 * impedían el `ALTER`. Diferir las restricciones sirve para borrar en
 * cualquier orden; acá el orden es el correcto.
 *
 * QUÉ TRIGGERS SON. No se adivina: se leen de `pg_trigger` los que
 * atienden DELETE en las tablas del plan. Hoy es uno:
 * `exp_atencion_cerrada_inmutable` sobre `atenciones` —una atención
 * cerrada es un registro médico y no se borra—. Esa regla está bien para
 * una clínica real; en la de demostración hay que poder deshacer, y la
 * guarda que lo distingue es `tenants.es_demostracion`.
 *
 * `crm_interacciones` también prohíbe DELETE y NO hace falta apagarla:
 * tiene `ON DELETE CASCADE`, así que no está en el plan, y su trigger
 * —igual que el de atenciones— solo actúa cuando la operación es
 * DIRECTA (`fact_es_operacion_directa()` es `pg_trigger_depth() = 1`).
 * Una cascada pasa. Lo afirmé al revés en una aserción y el verificador
 * me corrigió.
 */
export async function borrarOrigen(
  db: PoolClient,
  tenantId: string,
  origen: string,
  avisar: (linea: string) => void = () => {}
): Promise<ResultadoDelBorrado> {
  const porTabla: Array<{ tabla: string; filas: number }> = [];
  let borradas = 0;

  const pasos = await pasosDelOrigen(db);
  const tablas = [...new Set(pasos.map((p) => p.tabla))];

  // UN SAVEPOINT ALREDEDOR DE TODO.
  //
  // Si un borrado falla, la transacción queda abortada y entonces el
  // `ALTER TABLE … ENABLE TRIGGER` del final falla también, con «current
  // transaction is aborted» — y ese segundo error TAPA el primero, que
  // es el único que explica qué pasó. Me costó una corrida entera verlo.
  //
  // Con el savepoint, al fallar se vuelve acá: eso deshace los `DISABLE`
  // (son transaccionales) y los borrados, y deja la transacción viva
  // para poder propagar el error de verdad.
  await db.query("SAVEPOINT borrado_del_origen");

  // Las tablas del plan que tienen un trigger de DELETE propio.
  const conTrigger = (
    await db.query<{ tabla: string }>(
      `SELECT DISTINCT t.tgrelid::regclass::text AS tabla
         FROM pg_trigger t
        WHERE NOT t.tgisinternal
          AND t.tgrelid = ANY($1::regclass[])
          -- El bit 3 de tgtype es DELETE.
          AND (t.tgtype & 8) <> 0`,
      [tablas]
    )
  ).rows.map((r) => r.tabla);

  for (const tabla of conTrigger) {
    try {
      await db.query(`ALTER TABLE ${tabla} DISABLE TRIGGER USER`);
    } catch (err) {
      // `ALTER TABLE` EXIGE SER DUEÑO DE LA TABLA. El rol con el que
      // corren los jobs y las solicitudes HTTP no lo es —a propósito—
      // así que esto solo funciona con la conexión de dueño, la misma
      // que corre las migraciones. Si no se puede, se dice qué falta en
      // vez de dejar un error de Postgres sin traducir.
      throw new Error(
        `No se pudo apagar el trigger de ${tabla}: ${(err as Error).message}. Este guion ` +
          `tiene que correr con la conexión DUEÑA de las tablas (la de las migraciones), no ` +
          `con el rol de la aplicación.`
      );
    }
  }
  if (conTrigger.length > 0) {
    avisar(`triggers de DELETE apagados dentro de la transacción: ${conTrigger.join(", ")}`);
  }

  try {
    for (const paso of pasos) {
      const filas =
        (await db.query(`DELETE FROM ${paso.tabla} WHERE ${paso.donde}`, [tenantId, origen]))
          .rowCount ?? 0;
      borradas += filas;
      if (filas > 0) {
        porTabla.push({ tabla: paso.tabla, filas });
        avisar(`${paso.tabla}: ${filas} borrada(s)`);
      }
    }
    // LAS CLAVES DIFERIDAS SE VERIFICAN ANTES DE VOLVER A ENCENDER.
    //
    // Sin esto, el `ALTER TABLE … ENABLE TRIGGER` falla con «cannot
    // ALTER TABLE because it has pending trigger events»: los borrados
    // que acaban de pasar dejaron eventos de claves diferidas sin
    // verificar, y Postgres no deja tocar la tabla con eventos
    // colgando. Pasó en la demostración de producción, con los 26 755
    // borrados ya hechos: la transacción se deshizo entera por el
    // último paso.
    //
    // Es el mismo mecanismo que `ALTER TABLE` y `SET CONSTRAINTS
    // DEFERRED` no comparten, visto desde el otro lado.
    await db.query("SET CONSTRAINTS ALL IMMEDIATE");

    // LOS TRIGGERS SE VUELVEN A ENCENDER. Un trigger de inmutabilidad
    // apagado es peor que el problema que vino a resolver.
    for (const tabla of conTrigger) {
      await db.query(`ALTER TABLE ${tabla} ENABLE TRIGGER USER`);
    }
    await db.query("RELEASE SAVEPOINT borrado_del_origen");
  } catch (err) {
    // Volver al savepoint deshace los `DISABLE` y los borrados hechos
    // hasta acá, así que no hace falta encender nada a mano.
    await db.query("ROLLBACK TO SAVEPOINT borrado_del_origen");
    throw err;
  }

  return { borradas, porTabla, conTriggerApagado: conTrigger };
}
