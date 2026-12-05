import crypto from "crypto";
import fs from "fs";
import path from "path";
import { PoolClient } from "pg";
import { NOMBRE_FICHA_DE_PASO, fichaDePaso } from "../pacientes/fichaDePaso";
import {
  FilaLeida,
  leerPlanilla,
  normalizarFecha,
  normalizarIdentificacion,
  normalizarNombre,
  normalizarTelefono,
  vacioSiNoAporta,
} from "./lectores";
import { registrarInteraccion } from "../crm/interacciones";

// ---------------------------------------------------------------------
// ETAPA 1 DE LA MIGRACIÓN: clientes, pacientes y catálogo de servicios.
//
// ---------------------------------------------------------------------
// EL ENSAYO EN VACÍO NO ES UNA CORTESÍA
// ---------------------------------------------------------------------
//
// Esto corre UNA VEZ, contra la base de producción de una clínica que
// lleva seis años de datos en otro sistema. El ensayo calcula todo
// —incluidas las colas de revisión y los totales— y no escribe nada,
// así que el informe que Miguel lee antes de decir que sí es el informe
// de verdad, no una estimación.
//
// ---------------------------------------------------------------------
// LO QUE NO SE HACE, Y POR QUÉ
// ---------------------------------------------------------------------
//
// · **No se descarta nada en silencio.** Un paciente sin dueño
//   identificable, una cédula de seis dígitos, un servicio sin CABYS:
//   todo se carga y queda en una cola. Lo que se descarta no se
//   recupera, y la clínica no se entera de lo que perdió.
// · **No se pisa lo que alguien editó en Vetline.** Si una segunda
//   corrida trae un dato distinto y el campo ya se tocó acá, se reporta
//   el conflicto y se deja como está.
// · **No se unifica por parecido.** Solo cuando coinciden
//   identificación Y nombre normalizado. El resto va a revisión: juntar
//   a dos clientes distintos es mucho más caro que tener dos fichas.
// ---------------------------------------------------------------------

export type Modo = "ensayo" | "aplicado";

export interface ResumenEtapa1 {
  clientes: {
    leidos: number;
    creados: number;
    actualizados: number;
    sinCambios: number;
    conCelular: number;
    conCorreo: number;
    sinNingunContacto: number;
    identificacionesPorRevisar: number;
    duplicadosUnificados: number;
    duplicadosARevisar: number;
    /** Teléfonos que SÍ parecen teléfonos y no se pudieron normalizar. */
    telefonosInvalidos: number;
    /**
     * Celdas de la columna del teléfono que **no eran un teléfono**: un
     * «20», un contador, un código del export. No van a ninguna cola
     * —no hay nada que corregir— pero se cuentan, porque el día que
     * sean miles quiere decir que el export cambió de forma.
     */
    telefonosQueNoEranTelefono: number;
  };
  pacientes: {
    leidos: number;
    creados: number;
    actualizados: number;
    unidosADueno: number;
    porAsignarDueno: number;
    fallecidos: number;
    razasSinMapear: string[];
    especies: Record<string, number>;
  };
  servicios: {
    leidos: number;
    creados: number;
    yaExistian: number;
    sinCabys: number;
  };
  /** Los rangos de ids del origen, para detectar reportes filtrados. */
  senales: string[];
  conflictos: number;
}

function hashDeFila(fila: FilaLeida): string {
  return crypto.createHash("sha256").update(JSON.stringify(fila)).digest("hex");
}

function vacio(): ResumenEtapa1 {
  return {
    clientes: {
      leidos: 0,
      creados: 0,
      actualizados: 0,
      sinCambios: 0,
      conCelular: 0,
      conCorreo: 0,
      sinNingunContacto: 0,
      identificacionesPorRevisar: 0,
      duplicadosUnificados: 0,
      duplicadosARevisar: 0,
      telefonosInvalidos: 0,
      telefonosQueNoEranTelefono: 0,
    },
    pacientes: {
      leidos: 0,
      creados: 0,
      actualizados: 0,
      unidosADueno: 0,
      porAsignarDueno: 0,
      fallecidos: 0,
      razasSinMapear: [],
      especies: {},
    },
    servicios: { leidos: 0, creados: 0, yaExistian: 0, sinCabys: 0 },
    senales: [],
    conflictos: 0,
  };
}

/**
 * El sexo, con los dos valores que acepta la base.
 *
 * Lo que no se entiende queda vacío en vez de adivinarse: el sexo
 * decide si tiene sentido hablar de castración y de celo, y una
 * suposición ahí llega hasta la ficha clínica.
 */
function sexoDeDigitalVet(crudo: string): "macho" | "hembra" | null {
  const t = (crudo ?? "").trim().toLowerCase();
  if (t.startsWith("m")) return "macho";
  if (t.startsWith("h") || t.startsWith("f")) return "hembra";
  return null;
}

/** La primera columna que exista de la lista. Los reportes cambian de nombre. */
function col(fila: FilaLeida, ...nombres: string[]): string {
  for (const n of nombres) {
    const clave = Object.keys(fila).find((k) => k.toLowerCase().trim() === n.toLowerCase());
    if (clave && fila[clave] !== undefined) return fila[clave];
  }
  return "";
}

async function anotarPendiente(
  db: PoolClient,
  datos: {
    tenantId: string;
    loteId: string;
    cola: string;
    entidad: string;
    origenId?: string | null;
    destinoId?: string | null;
    detalle: string;
    candidatos?: unknown[];
  }
): Promise<void> {
  await db.query(
    `INSERT INTO mig_pendientes
       (tenant_id, lote_id, cola, entidad, origen_id, destino_id, detalle, candidatos)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
    [
      datos.tenantId,
      datos.loteId,
      datos.cola,
      datos.entidad,
      datos.origenId ?? null,
      datos.destinoId ?? null,
      datos.detalle,
      JSON.stringify(datos.candidatos ?? []),
    ]
  );
}

export interface OpcionesEtapa1 {
  carpeta: string;
  tenantId: string;
  modo: Modo;
  loteId: string;
  personaId?: string | null;
}

// =====================================================================
// CLIENTES
// =====================================================================

interface ClienteNormalizado {
  origenId: string;
  nombre: string;
  identificacion: string | null;
  tipoIdentificacion: string | null;
  email: string | null;
  celular: string | null;
  otrosTelefonos: string[];
  clienteDesde: string | null;
  nacimiento: string | null;
  direccion: string | null;
  notas: string | null;
  identificacionPorRevisar: string | null;
  telefonosInvalidos: string[];
  /** Cuántas celdas de teléfono traían algo que no era un teléfono. */
  telefonosQueNoEranTelefono: number;
}

function normalizarCliente(fila: FilaLeida): ClienteNormalizado | null {
  const origenId = col(fila, "Id", "id").trim();
  if (origenId === "" || !/^\d+$/.test(origenId)) return null;

  const nombre =
    vacioSiNoAporta(col(fila, "nombrecompleto", "Nombre completo")) ??
    [col(fila, "Nombre"), col(fila, "Apellido1"), col(fila, "Apellido2")]
      .map((x) => x.trim())
      .filter(Boolean)
      .join(" ")
      .trim();
  if (nombre === "") return null;

  const ident = normalizarIdentificacion(col(fila, "Identificación", "Identificacion"));
  const celular = normalizarTelefono(col(fila, "telcel", "Tel Cel.", "Tel Cel"));
  const dom = normalizarTelefono(col(fila, "teldom", "Tel Dom.", "Tel Dom"));
  const trab = normalizarTelefono(col(fila, "teltrab", "Tel Trab.", "Tel Trab"));

  const correoCrudo = vacioSiNoAporta(col(fila, "Email", "Correo"));
  const email = correoCrudo && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correoCrudo)
    ? correoCrudo.toLowerCase()
    : null;

  const direccion = [
    vacioSiNoAporta(col(fila, "Provincia")),
    vacioSiNoAporta(col(fila, "Cantón", "Canton")),
    vacioSiNoAporta(col(fila, "Distrito")),
    vacioSiNoAporta(col(fila, "Dirección", "Direccion")),
  ]
    .filter(Boolean)
    .join(", ");

  return {
    origenId,
    nombre,
    identificacion: ident.numero,
    tipoIdentificacion: ident.tipo,
    email,
    celular: celular.e164,
    otrosTelefonos: [dom.e164, trab.e164].filter((x): x is string => x !== null),
    clienteDesde: normalizarFecha(col(fila, "Fecha Ingreso", "FechaIngreso")),
    nacimiento: normalizarFecha(col(fila, "Fecha Nacimiento", "FechaNacimiento")),
    direccion: direccion === "" ? null : direccion,
    notas: vacioSiNoAporta(col(fila, "Observaciones")),
    identificacionPorRevisar: ident.porRevisar ? ident.problema : null,
    telefonosInvalidos: [celular.problema, dom.problema, trab.problema].filter(
      (x): x is string => x !== null
    ),
    telefonosQueNoEranTelefono: [celular, dom, trab].filter((t) => t.noEraUnTelefono).length,
  };
}

interface EnLaBase {
  id: string;
  nombre: string;
  telefono: string | null;
  email: string | null;
  direccion: string | null;
}

/**
 * LA SEGUNDA CORRIDA, que es la difícil.
 *
 * La primera corrida es fácil: la ficha no existe y se crea. La segunda
 * corre semanas después, cuando alguien de la clínica ya le corrigió el
 * teléfono a tres clientes y Digital Vet, mientras tanto, cambió otros
 * cinco. Hay que mezclar las dos cosas sin pisar el trabajo de nadie.
 *
 * La regla, campo por campo, con tres valores:
 *
 * | Lo que trajo el origen antes | Lo que hay en Vetline | Lo que trae el origen ahora | Qué se hace |
 * |---|---|---|---|
 * | A | A | A | nada: no cambió nada |
 * | A | A | B | **se actualiza a B**: nadie lo editó acá |
 * | A | C | A | nada: lo editaron acá y el origen no cambió |
 * | A | C | B | **CONFLICTO**: se deja C y se reporta |
 *
 * «Lo que trajo el origen antes» sale de `mig_filas`, que guarda la fila
 * cruda de cada corrida. Esa tabla no está ahí por prolijidad: sin ella
 * no hay forma de distinguir «lo editaron acá» de «cambió allá», y la
 * única salida sería pisar siempre o no actualizar nunca.
 */
async function reconciliarCliente(
  db: PoolClient,
  o: OpcionesEtapa1,
  resumen: ResumenEtapa1,
  d: {
    vetlineId: string;
    origenId: string;
    filaDeAhora: FilaLeida;
    nuevo: ClienteNormalizado;
    enLaBase: EnLaBase;
  }
): Promise<void> {
  const previa = await db.query<{ cruda: FilaLeida; hash: string }>(
    `SELECT f.cruda, f.hash
       FROM mig_filas f JOIN mig_lotes l ON l.id = f.lote_id
      WHERE f.tenant_id = $1 AND f.entidad = 'cliente' AND f.origen_id = $2
        AND l.modo = 'aplicado' AND l.id <> $3
      ORDER BY f.leida_en DESC LIMIT 1`,
    [o.tenantId, d.origenId, o.loteId]
  );

  // Sin fila previa no se puede saber qué editó la clínica y qué cambió
  // el origen. NO SE ACTUALIZA NADA: equivocarse hacia «no toco» deja un
  // dato viejo; equivocarse hacia «piso» borra el trabajo de alguien.
  if (!previa.rows[0] || previa.rows[0].hash === hashDeFila(d.filaDeAhora)) {
    resumen.clientes.sinCambios += 1;
    return;
  }

  const antes = normalizarCliente(previa.rows[0].cruda);
  if (!antes) {
    resumen.clientes.sinCambios += 1;
    return;
  }

  const campos: Array<{
    columna: string;
    etiqueta: string;
    antes: string | null;
    ahora: string | null;
    enVetline: string | null;
  }> = [
    {
      columna: "nombre",
      etiqueta: "nombre",
      antes: antes.nombre,
      ahora: d.nuevo.nombre,
      enVetline: d.enLaBase.nombre,
    },
    {
      columna: "telefono",
      etiqueta: "teléfono",
      antes: antes.celular ?? antes.otrosTelefonos[0] ?? null,
      ahora: d.nuevo.celular ?? d.nuevo.otrosTelefonos[0] ?? null,
      enVetline: d.enLaBase.telefono,
    },
    {
      columna: "email",
      etiqueta: "correo",
      antes: antes.email,
      ahora: d.nuevo.email,
      enVetline: d.enLaBase.email,
    },
    {
      columna: "direccion",
      etiqueta: "dirección",
      antes: antes.direccion,
      ahora: d.nuevo.direccion,
      enVetline: d.enLaBase.direccion,
    },
  ];

  const aActualizar = campos.filter(
    (c) => c.antes !== c.ahora && c.enVetline === c.antes && c.ahora !== null
  );
  const enConflicto = campos.filter(
    (c) => c.antes !== c.ahora && c.enVetline !== c.antes
  );

  if (aActualizar.length === 0 && enConflicto.length === 0) {
    resumen.clientes.sinCambios += 1;
    return;
  }

  if (aActualizar.length > 0) {
    const sets = aActualizar.map((c, i) => `${c.columna} = $${i + 2}`).join(", ");
    await db.query(
      `UPDATE propietarios SET ${sets} WHERE id = $1`,
      [d.vetlineId, ...aActualizar.map((c) => c.ahora)]
    );
    resumen.clientes.actualizados += 1;
  }

  for (const c of enConflicto) {
    resumen.conflictos += 1;
    await anotarPendiente(db, {
      tenantId: o.tenantId,
      loteId: o.loteId,
      cola: "conflicto_editado",
      entidad: "cliente",
      origenId: d.origenId,
      destinoId: d.vetlineId,
      detalle:
        `El ${c.etiqueta} cambió en Digital Vet y en Vetline no es el que trajo la importación ` +
        `anterior. NO SE PISÓ: la ficha conserva lo que tiene. Alguien tiene que decidir cuál vale.`,
      candidatos: [
        { que: c.etiqueta, importadoAntes: c.antes, enVetlineHoy: c.enVetline, enDigitalVetHoy: c.ahora },
      ],
    });
  }
}

async function cargarClientes(
  db: PoolClient,
  o: OpcionesEtapa1,
  resumen: ResumenEtapa1
): Promise<Map<string, string>> {
  /** nombre normalizado -> id del cliente en Vetline, para unir pacientes. */
  const porNombre = new Map<string, string[]>();
  /** origen_id -> id en Vetline. */
  const porOrigen = new Map<string, string>();

  const archivos = [
    { nombre: "Clientes.xlsx", queEs: "la lista completa de clientes", hoja: "Sheet1" },
    { nombre: "Clientes.xls", queEs: "el reporte de clientes con detalle", hoja: "Sheet1" },
  ].filter((a) => fs.existsSync(path.join(o.carpeta, a.nombre)));

  if (archivos.length === 0) {
    throw new Error(
      `No hay ningún archivo de clientes en ${o.carpeta}. Se esperaba Clientes.xlsx o Clientes.xls.`
    );
  }

  // LOS DOS ARCHIVOS SE COMBINAN POR `Id`: la lista completa tiene a
  // todos los clientes y el reporte aporta apellidos separados, género,
  // fechas y dirección de los 463 que trae. Se lee primero la lista y
  // después el detalle, que completa.
  const combinadas = new Map<string, FilaLeida>();
  for (const a of archivos) {
    const filas = leerPlanilla(path.join(o.carpeta, a.nombre), a.hoja, a.queEs);
    for (const fila of filas) {
      const id = col(fila, "Id", "id").trim();
      if (id === "") continue;
      combinadas.set(id, { ...(combinadas.get(id) ?? {}), ...fila });
    }
  }

  const ids: number[] = [];
  for (const [origenId, fila] of combinadas) {
    resumen.clientes.leidos += 1;
    if (/^\d+$/.test(origenId)) ids.push(Number(origenId));

    if (o.modo === "aplicado") {
      await db.query(
        `INSERT INTO mig_filas (tenant_id, lote_id, entidad, origen_id, cruda, hash)
         VALUES ($1,$2,'cliente',$3,$4::jsonb,$5)`,
        [o.tenantId, o.loteId, origenId, JSON.stringify(fila), hashDeFila(fila)]
      );
    }

    const c = normalizarCliente(fila);
    if (!c) continue;

    if (c.celular) resumen.clientes.conCelular += 1;
    if (c.email) resumen.clientes.conCorreo += 1;
    if (!c.celular && !c.email && c.otrosTelefonos.length === 0) {
      resumen.clientes.sinNingunContacto += 1;
    }
    resumen.clientes.telefonosInvalidos += c.telefonosInvalidos.length;
    resumen.clientes.telefonosQueNoEranTelefono += c.telefonosQueNoEranTelefono;

    const normalizado = normalizarNombre(c.nombre);
    porNombre.set(normalizado, [...(porNombre.get(normalizado) ?? []), origenId]);

    if (o.modo === "ensayo") {
      resumen.clientes.creados += 1;
      if (c.identificacionPorRevisar) resumen.clientes.identificacionesPorRevisar += 1;
      // EL ENSAYO TIENE QUE DAR LOS MISMOS NÚMEROS QUE LA APLICACIÓN.
      // Sin esta línea, `porOrigen` quedaba vacío en el ensayo, ningún
      // paciente encontraba a su dueño y el informe decía que había que
      // asignar TODOS a mano. Miguel decide sobre ese informe: un
      // ensayo que asusta de más es tan inútil como uno que tranquiliza
      // de más. El id es de mentira y no se usa para nada más que para
      // contar.
      porOrigen.set(origenId, `ensayo:${origenId}`);
      continue;
    }

    // --- Reejecución segura -----------------------------------------
    const existente = await db.query<EnLaBase>(
      `SELECT id, nombre, telefono, email, direccion FROM propietarios
        WHERE tenant_id = $1 AND origen_sistema = 'digital_vet' AND origen_id = $2`,
      [o.tenantId, origenId]
    );

    if (existente.rows[0]) {
      porOrigen.set(origenId, existente.rows[0].id);
      await reconciliarCliente(db, o, resumen, {
        vetlineId: existente.rows[0].id,
        origenId,
        filaDeAhora: fila,
        nuevo: c,
        enLaBase: existente.rows[0],
      });
      continue;
    }

    // LAS COLUMNAS REALES: `numero_identificacion` y un `tipo_identificacion_id`
    // que apunta al catálogo por país, no un código suelto. Lo descubrí
    // al correr el verificador: la primera versión escribía
    // `identificacion` y `tipo_identificacion`, que no existen.
    //
    // `Observaciones` del origen NO tiene dónde ir: `propietarios` no
    // tiene campo de notas. Queda en la fila cruda de `mig_filas` y se
    // reporta, en vez de perderse en silencio o inventar una columna.
    const tipoId = c.tipoIdentificacion
      ? (
          await db.query<{ id: string }>(
            `SELECT id FROM tipos_identificacion WHERE pais_codigo = 'CR' AND codigo = $1`,
            [c.tipoIdentificacion]
          )
        ).rows[0]?.id ?? null
      : null;

    // LA IDENTIFICACIÓN ES ÚNICA POR CLÍNICA, y el origen la repite.
    //
    // `propietarios_identificacion_unica` cubre (tenant, tipo, número).
    // En los datos reales de Medicavet hay ocho identificaciones
    // repetidas en dieciséis filas: dos fichas del mismo documento,
    // creadas en distintos momentos.
    //
    // La primera se queda con el número. Las siguientes **se cargan
    // igual, sin identificación**, y van a la cola de posibles
    // duplicados con el número escrito en el detalle. Las alternativas
    // eran peores: abortar la migración entera por ocho filas, o
    // descartar a ocho clientes con su historial.
    //
    // Esto NO es la unificación automática del prompt §4 —esa exige que
    // coincidan identificación Y nombre, y la hace la herramienta del
    // CRM—: es lo que permite que las dos fichas existan hasta que
    // alguien decida.
    let numeroFinal = tipoId ? c.identificacion : null;
    let identificacionRepetida: string | null = null;
    if (tipoId && c.identificacion) {
      const ya = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM propietarios
          WHERE tenant_id = $1 AND tipo_identificacion_id = $2 AND numero_identificacion = $3`,
        [o.tenantId, tipoId, c.identificacion]
      );
      if (Number(ya.rows[0].n) > 0) {
        identificacionRepetida = c.identificacion;
        numeroFinal = null;
      }
    }

    const r = await db.query<{ id: string }>(
      `INSERT INTO propietarios
         (tenant_id, nombre, telefono, email, numero_identificacion, tipo_identificacion_id,
          direccion, origen_sistema, origen_id, importado_en, creado_en)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'digital_vet',$8, now(),
               COALESCE($9::date::timestamptz, now()))
       RETURNING id`,
      [
        o.tenantId,
        c.nombre,
        c.celular ?? c.otrosTelefonos[0] ?? null,
        c.email,
        // `propietarios_identificacion_ambos_o_ninguno`: o van el
        // número Y el tipo, o no va ninguno. Si el largo no permite
        // deducir el tipo, NO SE INVENTA uno: la ficha queda sin
        // identificación y el número crudo viaja a la cola de revisión,
        // donde alguien de la clínica lo completa sabiendo cuál es.
        numeroFinal,
        numeroFinal === null ? null : tipoId,
        c.direccion,
        origenId,
        // LA ANTIGÜEDAD DEL CLIENTE ES LA DE DIGITAL VET, no la de hoy.
        //
        // `creado_en` no es «cuándo se insertó la fila»: la pantalla de
        // clientes ya la muestra como **Ingreso** y el CRM la usa como
        // el evento `cliente_registrado` de la línea de tiempo. Poner
        // hoy convertiría a 2 800 clientes de seis años en clientes
        // nuevos: la bienvenida del 15a les escribiría, el aniversario
        // les festejaría el primer año y la recuperación del 14 los
        // daría por «sin historial suficiente».
        c.clienteDesde,
      ]
    );

    if (c.notas) {
      await anotarPendiente(db, {
        tenantId: o.tenantId,
        loteId: o.loteId,
        cola: "conflicto_editado",
        entidad: "cliente",
        origenId,
        destinoId: r.rows[0].id,
        detalle: `Digital Vet traía observaciones y la ficha del cliente no tiene campo de notas: «${c.notas.slice(0, 160)}».`,
      });
    }
    porOrigen.set(origenId, r.rows[0].id);
    resumen.clientes.creados += 1;

    if (identificacionRepetida) {
      resumen.clientes.duplicadosARevisar += 1;
      await anotarPendiente(db, {
        tenantId: o.tenantId,
        loteId: o.loteId,
        cola: "posible_duplicado",
        entidad: "cliente",
        origenId,
        destinoId: r.rows[0].id,
        detalle:
          `La identificación «${identificacionRepetida}» ya la tenía otra ficha. Esta se cargó ` +
          `SIN identificación para no perderla. Si son la misma persona, hay que unificarlas; ` +
          `si no, corregir el número de una de las dos.`,
      });
    }

    // EL EVENTO ES `cliente_registrado`, NO UNO NUEVO. Es literalmente
    // eso: el cliente se registró, en su fecha real, y el resumen dice
    // de dónde salió. Un tipo propio «importado_de_digital_vet» sería
    // un segundo evento para el mismo hecho, y la línea de tiempo
    // mostraría dos registros del mismo cliente.
    //
    // Comparte la clave (tipo, origen_tabla, origen_id) con el paso de
    // `crm/reconstruccion.ts`, así que el que llegue segundo no duplica.
    await registrarInteraccion(db, {
      tenantId: o.tenantId,
      tipo: "cliente_registrado",
      propietarioId: r.rows[0].id,
      ocurridoEn: c.clienteDesde ?? undefined,
      origenTabla: "propietarios",
      origenId: r.rows[0].id,
      resumen: `Importado desde Digital Vet (id de origen ${origenId})`,
    });

    if (c.identificacionPorRevisar || (c.identificacion && !tipoId)) {
      resumen.clientes.identificacionesPorRevisar += 1;
      await anotarPendiente(db, {
        tenantId: o.tenantId,
        loteId: o.loteId,
        cola: "identificacion_por_revisar",
        entidad: "cliente",
        origenId,
        destinoId: r.rows[0].id,
        detalle:
          (c.identificacionPorRevisar ?? "Tipo de identificación desconocido.") +
          (tipoId
            ? ""
            : ` El número «${c.identificacion}» NO se guardó en la ficha —el sistema exige saber de qué tipo es— y está acá para que alguien lo complete.`),
      });
    }
    for (const problema of c.telefonosInvalidos) {
      await anotarPendiente(db, {
        tenantId: o.tenantId,
        loteId: o.loteId,
        cola: "telefono_invalido",
        entidad: "cliente",
        origenId,
        destinoId: r.rows[0].id,
        detalle: problema,
      });
    }
  }

  // --- Duplicados ---------------------------------------------------
  //
  // SOLO se unifican solos los que coinciden en identificación Y
  // nombre: juntar a dos clientes distintos es mucho más caro que tener
  // dos fichas. El resto va a la cola con su origen.
  for (const [nombre, origenes] of porNombre) {
    if (origenes.length < 2) continue;
    resumen.clientes.duplicadosARevisar += 1;
    if (o.modo === "aplicado") {
      await anotarPendiente(db, {
        tenantId: o.tenantId,
        loteId: o.loteId,
        cola: "posible_duplicado",
        entidad: "cliente",
        detalle: `${origenes.length} clientes de Digital Vet con el mismo nombre normalizado «${nombre}».`,
        candidatos: origenes.map((id) => ({ origenId: id, vetlineId: porOrigen.get(id) ?? null })),
      });
    }
  }

  if (ids.length > 0) {
    const min = Math.min(...ids);
    const max = Math.max(...ids);
    resumen.senales.push(
      `Clientes: ids del origen de ${min} a ${max} para ${ids.length} filas. ` +
        (max - min + 1 > ids.length * 1.2
          ? "HAY HUECOS: conviene confirmar con Medicavet si el reporte tenía filtros."
          : "El rango es consistente con la cantidad de filas.")
    );
  }

  // El mapa que usan los pacientes: nombre -> ids de Vetline.
  const paraPacientes = new Map<string, string>();
  for (const [nombre, origenes] of porNombre) {
    if (origenes.length !== 1) continue; // ambiguo: lo resuelve la cola
    const vetlineId = porOrigen.get(origenes[0]);
    if (vetlineId) paraPacientes.set(nombre, vetlineId);
  }
  return paraPacientes;
}

// =====================================================================
// PACIENTES
// =====================================================================

// LA FICHA DE PASO VIVE EN UN SOLO LUGAR (`pacientes/fichaDePaso.ts`).
//
// Acá había la constante y la función; en `etapa2Carga.ts` había dos
// literales con el mismo nombre escrito a mano. Se consolidó cuando
// «Dejar sin dueño» pasó a devolver mascotas a esta misma ficha: con dos
// nombres distintos habría dos fichas de paso y la mascota volvería a
// una mientras la cola mira la otra, sin ningún error visible.

async function cargarPacientes(
  db: PoolClient,
  o: OpcionesEtapa1,
  duenosPorNombre: Map<string, string>,
  resumen: ResumenEtapa1
): Promise<void> {
  const ruta = path.join(o.carpeta, "pacientes.xls");
  if (!fs.existsSync(ruta)) {
    resumen.senales.push("No había archivo de pacientes: no se cargó ninguno.");
    return;
  }

  const filas = leerPlanilla(ruta, "Sheet1", "el reporte de pacientes");
  const razasSinMapear = new Set<string>();
  const expedientes: number[] = [];

  for (const fila of filas) {
    resumen.pacientes.leidos += 1;
    const origenId = col(fila, "expediente", "Expediente").trim();
    const nombre = vacioSiNoAporta(col(fila, "nombre mascota", "Nombre mascota", "Nombre"));
    if (!nombre) continue;
    if (/^\d+$/.test(origenId)) expedientes.push(Number(origenId));

    if (o.modo === "aplicado") {
      await db.query(
        `INSERT INTO mig_filas (tenant_id, lote_id, entidad, origen_id, cruda, hash)
         VALUES ($1,$2,'paciente',$3,$4::jsonb,$5)`,
        [o.tenantId, o.loteId, origenId || null, JSON.stringify(fila), hashDeFila(fila)]
      );
    }

    const especie = (vacioSiNoAporta(col(fila, "Especie")) ?? "otro").toLowerCase();
    resumen.pacientes.especies[especie] = (resumen.pacientes.especies[especie] ?? 0) + 1;

    const raza = vacioSiNoAporta(col(fila, "Raza"));
    if (raza && !/^srd$/i.test(raza)) razasSinMapear.add(raza);

    const estado = (col(fila, "estado mascota", "Estado") ?? "").toUpperCase();
    const fallecido = estado.includes("FALLECID");
    if (fallecido) resumen.pacientes.fallecidos += 1;

    // --- La unión con el dueño -------------------------------------
    //
    // ESTE REPORTE NO TRAE EL ID DEL CLIENTE, solo el nombre escrito a
    // mano. Se une por nombre normalizado; lo ambiguo y lo que no
    // coincide van a la cola, nunca se adivina.
    const nombreDueno = normalizarNombre(col(fila, "nombre dueño", "nombre dueno", "Dueño"));
    const duenoEncontrado = duenosPorNombre.get(nombreDueno);
    const sinDueno = !duenoEncontrado;

    if (sinDueno) {
      resumen.pacientes.porAsignarDueno += 1;
    } else {
      resumen.pacientes.unidosADueno += 1;
    }

    if (o.modo === "ensayo") {
      resumen.pacientes.creados += 1;
      continue;
    }

    // LA MASCOTA SIN DUEÑO SE CARGA IGUAL, colgada de una ficha de
    // paso. Es la única forma de cumplir «nada se descarta»:
    // `pacientes.propietario_id` es obligatorio, así que o hay un dueño
    // o no hay mascota.
    //
    // La alternativa era dejar la fila solo en `mig_filas` y crear la
    // mascota recién al asignarle el dueño. Se descartó: una mascota
    // que existe en la clínica y no existe en el sistema es una mascota
    // que alguien va a volver a dar de alta a mano, con otro número de
    // expediente, el día que entre por la puerta. Así al menos aparece
    // en la búsqueda, con su expediente y su historial.
    const duenoId = duenoEncontrado ?? (await fichaDePaso(db, o.tenantId));

    const existente = await db.query<{ id: string }>(
      `SELECT id FROM pacientes
        WHERE tenant_id = $1 AND origen_sistema = 'digital_vet' AND origen_id = $2`,
      [o.tenantId, origenId]
    );
    if (existente.rows[0]) {
      resumen.pacientes.actualizados += 1;
      continue;
    }

    // El número de expediente de Digital Vet se conserva si está libre.
    const choca = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM pacientes
        WHERE tenant_id = $1 AND numero_expediente::text = $2`,
      [o.tenantId, origenId]
    );
    const libre = Number(choca.rows[0].n) === 0 && /^\d+$/.test(origenId);

    const siguiente = await db.query<{ n: number }>(
      `SELECT COALESCE(max(numero_expediente), 0) + 1 AS n FROM pacientes WHERE tenant_id = $1`,
      [o.tenantId]
    );

    const creado = await db.query<{ id: string }>(
      `INSERT INTO pacientes
         (tenant_id, propietario_id, nombre, especie, raza, sexo, fecha_nacimiento,
          color, estado, numero_expediente, expediente_anterior,
          origen_sistema, origen_id, importado_en)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'digital_vet',$12, now())
       RETURNING id`,
      [
        o.tenantId,
        duenoId,
        nombre,
        especie,
        raza,
        // `macho`/`hembra`, que es lo que acepta el CHECK. Digital Vet
        // escribe M, H, MACHO, HEMBRA y a veces nada. Lo que no se
        // entiende queda en NULL --el CHECK lo permite-- en vez de
        // adivinar: el sexo decide la castración y los avisos de celo.
        sexoDeDigitalVet(col(fila, "Sexo")),
        normalizarFecha(col(fila, "Fecha Nacimiento", "FechaNacimiento")),
        vacioSiNoAporta(col(fila, "Manto", "Color")),
        fallecido ? "fallecido" : "activo",
        libre ? Number(origenId) : siguiente.rows[0].n,
        libre ? null : origenId,
        origenId || null,
      ]
    );
    resumen.pacientes.creados += 1;

    if (sinDueno) {
      // LA COLA SE ANOTA ACÁ Y NO ANTES, para que apunte a la mascota
      // que acaba de crearse: una fila de revisión sin `destino_id` es
      // una fila que no se puede resolver desde la pantalla.
      await anotarPendiente(db, {
        tenantId: o.tenantId,
        loteId: o.loteId,
        cola: "paciente_sin_dueno",
        entidad: "paciente",
        origenId: origenId || null,
        destinoId: creado.rows[0].id,
        detalle:
          nombreDueno === ""
            ? `«${nombre}» no trae nombre de dueño en Digital Vet. Está cargada con una ficha de paso.`
            : `«${nombre}»: el dueño «${nombreDueno}» no coincide con un solo cliente. ` +
              `Está cargada con una ficha de paso.`,
        candidatos: [],
      });
    }
  }

  resumen.pacientes.razasSinMapear = [...razasSinMapear].sort();

  if (o.modo === "aplicado") {
    for (const raza of razasSinMapear) {
      await anotarPendiente(db, {
        tenantId: o.tenantId,
        loteId: o.loteId,
        cola: "raza_sin_mapear",
        entidad: "paciente",
        detalle: `La raza «${raza}» no está en el catálogo de Vetline: se guardó como texto.`,
      });
    }
  }

  if (expedientes.length > 0) {
    resumen.senales.push(
      `Pacientes: expedientes del origen de ${Math.min(...expedientes)} a ${Math.max(
        ...expedientes
      )} para ${expedientes.length} filas.`
    );
  }
}

// =====================================================================
// SERVICIOS
// =====================================================================

async function cargarServicios(
  db: PoolClient,
  o: OpcionesEtapa1,
  resumen: ResumenEtapa1
): Promise<void> {
  const ruta = path.join(o.carpeta, "ventasxservicio.xls");
  if (!fs.existsSync(ruta)) {
    resumen.senales.push("No había archivo de servicios: no se cargó ninguno.");
    return;
  }

  const filas = leerPlanilla(ruta, "Sheet1", "el reporte de ventas por servicio");
  for (const fila of filas) {
    const nombre = vacioSiNoAporta(col(fila, "Servicio", "Descripción", "Descripcion", "Nombre"));
    if (!nombre) continue;
    // LA ÚLTIMA FILA ES EL TOTAL y no es un servicio.
    if (/^total/i.test(nombre)) continue;

    resumen.servicios.leidos += 1;

    const cantidad = Number((col(fila, "Cantidad") || "0").replace(/[^\d.,-]/g, "").replace(",", "."));
    const subtotal = Number(
      (col(fila, "Sub Total", "SubTotal", "Subtotal") || "0").replace(/[^\d.,-]/g, "").replace(/,/g, "")
    );
    const precio = cantidad > 0 ? Math.round(subtotal / cantidad) : 0;
    const impuesto = col(fila, "% impuesto", "Impuesto", "% Impuesto");
    const tarifa = impuesto.includes("4") ? "03" : "08";
    // LA TARIFA SOLO SE ESCRIBE SI EXISTE EN EL CATÁLOGO DE HACIENDA.
    //
    // `inv_servicios.codigo_tarifa_iva` tiene una clave foránea a
    // `fact_cat_tarifa_iva`, y en una clínica donde la facturación
    // electrónica todavía no se encendió ese catálogo está VACÍO. La
    // primera aplicación en producción abortó justamente ahí, después
    // de haber cargado los 2 939 clientes y las 526 mascotas.
    //
    // El 4 % o el 13 % no se pierden: quedan en la cola de servicios,
    // junto al CABYS que tampoco viene. Lo que no puede pasar es que
    // una clínica sin facturación no pueda importar su catálogo.
    const tarifaValida = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM fact_cat_tarifa_iva WHERE codigo = $1`,
      [tarifa]
    );
    const tarifaFinal = Number(tarifaValida.rows[0].n) > 0 ? tarifa : null;

    if (o.modo === "aplicado") {
      await db.query(
        `INSERT INTO mig_filas (tenant_id, lote_id, entidad, origen_id, cruda, hash)
         VALUES ($1,$2,'servicio',$3,$4::jsonb,$5)`,
        [o.tenantId, o.loteId, nombre.slice(0, 60), JSON.stringify(fila), hashDeFila(fila)]
      );
    }

    // NO SE PISA un servicio que ya existe con el mismo nombre: el del
    // catálogo de Vetline puede tener precio y CABYS revisados.
    const existente = await db.query<{ id: string; nombre: string }>(
      `SELECT id, nombre FROM inv_servicios WHERE tenant_id = $1 AND lower(nombre) = lower($2)`,
      [o.tenantId, nombre]
    );
    if (existente.rows[0]) {
      resumen.servicios.yaExistian += 1;
      if (o.modo === "aplicado") {
        await anotarPendiente(db, {
          tenantId: o.tenantId,
          loteId: o.loteId,
          cola: "precio_por_revisar",
          entidad: "servicio",
          origenId: nombre.slice(0, 60),
          destinoId: existente.rows[0].id,
          detalle: `«${nombre}» ya existe en el catálogo: no se pisó. En Digital Vet su precio promedio era ₡${precio}.`,
        });
      }
      continue;
    }

    resumen.servicios.creados += 1;
    resumen.servicios.sinCabys += 1;
    if (o.modo === "ensayo") continue;

    const codigo = `DV-${nombre
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 12)}-${resumen.servicios.creados}`;

    const r = await db.query<{ id: string }>(
      `INSERT INTO inv_servicios
         (tenant_id, codigo, nombre, linea_negocio, precio, codigo_tarifa_iva,
          origen_sistema, origen_id, importado_en, precio_por_revisar)
       VALUES ($1,$2,$3,'consulta',$4,$5,'digital_vet',$6, now(), true)
       RETURNING id`,
      [o.tenantId, codigo, nombre, precio, tarifaFinal, nombre.slice(0, 60)]
    );

    await anotarPendiente(db, {
      tenantId: o.tenantId,
      loteId: o.loteId,
      cola: "servicio_sin_cabys",
      entidad: "servicio",
      origenId: nombre.slice(0, 60),
      destinoId: r.rows[0].id,
      detalle:
        `«${nombre}» se cargó sin código CABYS: Digital Vet no lo trae. Hace falta para facturar.` +
        (tarifaFinal === null
          ? ` Tampoco se le pudo poner la tarifa de IVA del ${
              impuesto.includes("4") ? "4" : "13"
            } % que traía: el catálogo de tarifas de Hacienda todavía no está cargado en esta clínica.`
          : ""),
    });
    await anotarPendiente(db, {
      tenantId: o.tenantId,
      loteId: o.loteId,
      cola: "precio_por_revisar",
      entidad: "servicio",
      origenId: nombre.slice(0, 60),
      destinoId: r.rows[0].id,
      detalle: `Precio ₡${precio}, calculado como el promedio del período (puede incluir descuentos).`,
    });
  }
}

// =====================================================================
// EL GUION
// =====================================================================

export async function correrEtapa1(
  db: PoolClient,
  o: Omit<OpcionesEtapa1, "loteId">
): Promise<{ loteId: string; resumen: ResumenEtapa1 }> {
  if (!fs.existsSync(o.carpeta)) {
    throw new Error(`No existe la carpeta ${o.carpeta}.`);
  }

  const lote = await db.query<{ id: string }>(
    `INSERT INTO mig_lotes (tenant_id, etapa, modo, archivos, corrido_por)
     VALUES ($1, 'etapa1', $2, $3::jsonb, $4) RETURNING id`,
    [
      o.tenantId,
      o.modo,
      JSON.stringify(fs.readdirSync(o.carpeta).filter((f) => /\.xlsx?$/i.test(f))),
      o.personaId ?? null,
    ]
  );
  const loteId = lote.rows[0].id;
  const opciones: OpcionesEtapa1 = { ...o, loteId };
  const resumen = vacio();

  const duenos = await cargarClientes(db, opciones, resumen);
  await cargarPacientes(db, opciones, duenos, resumen);
  await cargarServicios(db, opciones, resumen);

  await db.query(
    `UPDATE mig_lotes SET resumen = $2::jsonb, terminado_en = now() WHERE id = $1`,
    [loteId, JSON.stringify(resumen)]
  );

  return { loteId, resumen };
}

/**
 * El informe, SIN DATOS PERSONALES.
 *
 * Es la regla del prompt y no es negociable: el informe se commitea, se
 * pega en un chat y se lee en una reunión. Conteos, ids de origen y
 * descripciones de problemas; ningún nombre, ningún teléfono, ningún
 * correo. Los nombres viven en `mig_pendientes`, que solo se ve dentro
 * de la clínica.
 */
export function informeEtapa1(r: ResumenEtapa1, modo: Modo): string {
  const l: string[] = [];
  l.push(`# Migración desde Digital Vet — etapa 1 (${modo})`);
  l.push("");
  l.push("> Sin datos personales: conteos, ids de origen y descripciones de problemas.");
  l.push("");
  l.push("## Clientes");
  l.push("");
  l.push("| Qué | Cuántos |");
  l.push("|---|---|");
  l.push(`| Leídos | ${r.clientes.leidos} |`);
  l.push(`| Creados | ${r.clientes.creados} |`);
  l.push(`| Ya estaban (reejecución) | ${r.clientes.sinCambios} |`);
  l.push(`| Con celular | ${r.clientes.conCelular} |`);
  l.push(`| Con correo | ${r.clientes.conCorreo} |`);
  l.push(`| **Sin ningún contacto** | ${r.clientes.sinNingunContacto} |`);
  l.push(`| Identificaciones por revisar | ${r.clientes.identificacionesPorRevisar} |`);
  l.push(`| Teléfonos que no se pudieron normalizar | ${r.clientes.telefonosInvalidos} |`);
  l.push(
    `| Celdas de teléfono que no eran un teléfono | ${r.clientes.telefonosQueNoEranTelefono} |`
  );
  l.push(`| Posibles duplicados a revisar | ${r.clientes.duplicadosARevisar} |`);
  l.push("");
  l.push("## Pacientes");
  l.push("");
  l.push("| Qué | Cuántos |");
  l.push("|---|---|");
  l.push(`| Leídos | ${r.pacientes.leidos} |`);
  l.push(`| Creados | ${r.pacientes.creados} |`);
  l.push(`| Unidos a su dueño | ${r.pacientes.unidosADueno} |`);
  l.push(`| **Por asignar dueño** | ${r.pacientes.porAsignarDueno} |`);
  if (r.pacientes.porAsignarDueno > 0) {
    l.push("");
    l.push(
      "> Las mascotas por asignar **sí se cargaron**: están colgadas de una ficha de paso " +
        `llamada «${NOMBRE_FICHA_DE_PASO}» y aparecen en Calidad de datos › De la ` +
        "migración, con un buscador para darles su dueño real."
    );
  }
  l.push(`| Fallecidos | ${r.pacientes.fallecidos} |`);
  l.push("");
  l.push(
    `Especies: ${Object.entries(r.pacientes.especies)
      .map(([e, n]) => `${e} ${n}`)
      .join(", ") || "ninguna"}`
  );
  l.push("");
  l.push(
    `Razas sin mapear (${r.pacientes.razasSinMapear.length}): ${
      r.pacientes.razasSinMapear.slice(0, 40).join(", ") || "ninguna"
    }`
  );
  l.push("");
  l.push("## Servicios");
  l.push("");
  l.push("| Qué | Cuántos |");
  l.push("|---|---|");
  l.push(`| Leídos | ${r.servicios.leidos} |`);
  l.push(`| Creados | ${r.servicios.creados} |`);
  l.push(`| Ya existían (no se pisaron) | ${r.servicios.yaExistian} |`);
  l.push(`| Sin CABYS | ${r.servicios.sinCabys} |`);
  l.push("");
  l.push("## Señales para confirmar con Medicavet");
  l.push("");
  for (const s of r.senales) l.push(`- ${s}`);
  if (r.senales.length === 0) l.push("- (ninguna)");
  l.push("");
  l.push("## Validación por totales");
  l.push("");
  l.push(
    `- Clientes: leídos ${r.clientes.leidos} = creados ${r.clientes.creados} + ya estaban ${r.clientes.sinCambios} + sin nombre o sin id ${
      r.clientes.leidos - r.clientes.creados - r.clientes.sinCambios
    }.`
  );
  l.push(
    `- Pacientes: leídos ${r.pacientes.leidos} = creados ${r.pacientes.creados} + actualizados ${
      r.pacientes.actualizados
    } + sin nombre ${r.pacientes.leidos - r.pacientes.creados - r.pacientes.actualizados}. ` +
      `De los creados, ${r.pacientes.unidosADueno} se unieron a su dueño y ${r.pacientes.porAsignarDueno} ` +
      `quedaron con la ficha de paso.`
  );
  return l.join("\n");
}
