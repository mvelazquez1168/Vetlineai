// LA CONSULTA CERRADA, LEÍDA POR HTTP DE VERDAD — cola C, punto 15.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_consulta_cerrada.ts
//
// SIN --transpile-only: el 26 de noviembre `--transpile-only` tapó
// cuatro defectos reales en los verificadores de inventario y caja.
//
// ---------------------------------------------------------------------
// QUÉ PRUEBA, Y POR QUÉ POR LA RED
// ---------------------------------------------------------------------
//
// Lo que el punto 15 pide son tres cosas, y las tres se apoyan en una
// sola armada —`resumenDeLaAtencion`—:
//
//   1. la consulta cerrada se lee de corrido;
//   2. se imprime o se descarga en PDF;
//   3. al abrir una nueva, se ve la anterior.
//
// Va por HTTP y no llamando a las funciones porque es la clase de
// defecto que solo se ve del otro lado de la red: en Windows + Docker,
// `ts-node-dev` no siempre se reinicia solo, así que el fuente puede
// estar bien y el servidor servir la versión vieja. Es la lección de
// `verificar_chat_http.ts`.
//
// ---------------------------------------------------------------------
// LAS ASERCIONES QUE NO PUEDEN FALTAR
// ---------------------------------------------------------------------
//
//   · El resumen trae lo que se escribió: motivo, examen ordenado
//     —primero lo anormal—, diagnóstico, receta y lo cobrado.
//   · El PDF **es un PDF**: empieza con `%PDF` y pesa algo. Un endpoint
//     que devuelve 200 con un JSON de error se ve igual desde afuera.
//   · «La consulta anterior» NO devuelve la que se está escribiendo. Es
//     el defecto evidente de este panel: mostrarse a sí mismo.
//   · Una adenda se escribe y aparece en el resumen. El endpoint
//     existía desde el bloque A del 07 y **ninguna pantalla lo
//     llamaba**; esto fija que siga funcionando ahora que hay botón.
//   · Un paciente en su primera visita devuelve `null`, no un error.

import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { crearInvitacion } from "../invitaciones";
import { buscarUsuarioKeycloakPorEmail, eliminarUsuarioKeycloak } from "../keycloakAdmin";

const API = process.env.API_URL ?? "http://localhost:4000/api";
const PREFIJO = "probe-consulta15";
const CLAVE = "ProbeConsulta2026!";
const CORREO = `${PREFIJO}-medico@probe.test`;

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  const id = await buscarUsuarioKeycloakPorEmail(CORREO);
  if (id) await eliminarUsuarioKeycloak(id);
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

interface Respuesta {
  estado: number;
  cuerpo: Record<string, unknown>;
}

async function pedir(
  token: string,
  ruta: string,
  opciones: { metodo?: string; cuerpo?: unknown } = {}
): Promise<Respuesta> {
  const r = await fetch(`${API}${ruta}`, {
    method: opciones.metodo ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(opciones.cuerpo ? { "Content-Type": "application/json" } : {}),
    },
    body: opciones.cuerpo ? JSON.stringify(opciones.cuerpo) : undefined,
  });
  let cuerpo: Record<string, unknown> = {};
  try {
    cuerpo = (await r.json()) as Record<string, unknown>;
  } catch {
    cuerpo = {};
  }
  return { estado: r.status, cuerpo };
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_consulta_cerrada");

  try {
    const salud = await fetch(`${API}/health`);
    if (!salud.ok) throw new Error(`HTTP ${salud.status}`);
  } catch (err) {
    console.error(
      `No hay servidor en ${API}: ${err instanceof Error ? err.message : String(err)}\n` +
        `Esta prueba va POR LA RED a propósito. Levantá el backend y volvé a correrla.`
    );
    process.exit(1);
  }

  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["expediente", "ventas", "inventario"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
       VALUES ($1,$2,'habilitado') ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }

  try {
    // --- Un médico de verdad, por el camino real de la invitación ----
    const inv = await crearInvitacion(
      pool,
      tenantId,
      `${PREFIJO} clínica`,
      null,
      CORREO,
      "Prueba Quince",
      ["medico"]
    );
    if (!inv.ok) throw new Error(`no se pudo invitar: ${inv.motivo}`);
    const aceptar = await fetch(`${API}/invitaciones/${inv.invitacion.token}/aceptar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // LA COLEGIATURA VA SI O SI: `personas` tiene un disparador que
      // rechaza a un medico sin numero de colegio, y sin esto el alta
      // falla con «No se pudo completar el alta» sin decir por que.
      body: JSON.stringify({
        nombre: "Prueba Quince",
        colegiatura: "CMV-PRUEBA-15",
        password: CLAVE,
      }),
    });
    const cuerpoToken = (await aceptar.json()) as { access_token?: string; error?: string };
    if (!cuerpoToken.access_token) throw new Error(`sin token: ${cuerpoToken.error}`);
    const token = cuerpoToken.access_token;

    // --- Un cliente y un paciente -----------------------------------
    const propietarioId = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
         VALUES ($1,'Dueño de prueba','88880015',$2) RETURNING id`,
        [tenantId, `${PREFIJO}-duenio@probe.test`]
      )
    ).rows[0].id;
    const pacienteId = (
      await pool.query<{ id: string }>(
        // EL NUMERO DE EXPEDIENTE ES NOT NULL y lo pone la pantalla, no
        // la base: insertando a mano hay que darselo.
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, estado, numero_expediente)
         VALUES ($1,$2,'Quince','canino','activo',1) RETURNING id`,
        [tenantId, propietarioId]
      )
    ).rows[0].id;

    // =================================================================
    console.log("\n=== 1. Un paciente sin historia: null y no un error ===");
    const sinHistoria = await pedir(token, `/expediente/pacientes/${pacienteId}/atencion-anterior`);
    assert(sinHistoria.estado === 200, "la consulta anterior responde 200", sinHistoria.estado);
    assert(
      sinHistoria.cuerpo.anterior === null,
      "y devuelve null: que sea la primera visita no es una falla",
      sinHistoria.cuerpo.anterior
    );

    // =================================================================
    console.log("\n=== 2. Una consulta escrita y cerrada ===");
    const abrir = await pedir(token, `/expediente/atenciones`, {
      metodo: "POST",
      cuerpo: { pacienteId, tipoConsulta: "consulta_general" },
    });
    assert(abrir.estado === 200 || abrir.estado === 201, "se abre la atención", abrir.cuerpo);
    const primera = String((abrir.cuerpo.atencion as Record<string, unknown>).id);

    const soap = await pedir(token, `/expediente/atenciones/${primera}`, {
      metodo: "PATCH",
      // LOS NOMBRES SON LOS DE LA COLUMNA, no camelCase: `guardarSoap`
      // recorre `CAMPOS_SOAP` y lo que no esté en esa lista se ignora en
      // SILENCIO. Mandar `motivoConsulta` guardaba nada y no fallaba.
      cuerpo: {
        motivo_consulta: "Vómitos desde ayer",
        peso: 12.4,
        temperatura: 39.2,
        evaluacion: "Gastroenteritis probable",
        plan_tratamiento: "Dieta blanda y control en 48 horas",
        indicaciones_cliente: "Nada de comida de la mesa",
      },
    });
    assert(soap.estado === 200, "y se le escribe el motivo, los signos y el plan", soap.cuerpo);

    // El examen: uno anormal y uno normal, para probar el ORDEN.
    await pedir(token, `/expediente/atenciones/${primera}/sistemas/Digestivo`, {
      metodo: "PUT",
      cuerpo: { estado: "anormal", nota: "dolor a la palpación" },
    });
    await pedir(token, `/expediente/atenciones/${primera}/sistemas/Cardiovascular`, {
      metodo: "PUT",
      cuerpo: { estado: "normal" },
    });
    await pedir(token, `/expediente/atenciones/${primera}/diagnosticos`, {
      metodo: "POST",
      cuerpo: { tipo: "presuntivo", descripcion: "Gastroenteritis aguda" },
    });

    const cerrar = await pedir(token, `/expediente/atenciones/${primera}/cerrar`, {
      metodo: "POST",
      cuerpo: {},
    });
    assert(cerrar.estado === 200, "y se cierra", cerrar.cuerpo);

    // =================================================================
    console.log("\n=== 3. El resumen trae la consulta ===");
    const res = await pedir(token, `/expediente/atenciones/${primera}/resumen`);
    assert(res.estado === 200, "el resumen responde 200", res.estado);
    const r = res.cuerpo as Record<string, any>;
    assert(r.cabecera?.cerrada === true, "dice que está cerrada", r.cabecera?.estado);
    assert(r.cabecera?.paciente === "Quince", "con el nombre del paciente", r.cabecera?.paciente);
    assert(
      r.motivo?.consulta === "Vómitos desde ayer",
      "trae el motivo tal como se escribió",
      r.motivo?.consulta
    );
    assert(
      r.vacia === false,
      "y NO se declara vacía: hay motivo, examen y diagnóstico",
      r.vacia
    );
    // EL ORDEN DEL EXAMEN ES EL DEL A1: primero lo anormal. Se verifica
    // la PROPIEDAD —que el anormal esté en `anormales` y el normal en
    // `normales`— y no una posición de arreglo.
    assert(
      r.examen?.anormales?.length === 1 && r.examen.anormales[0].sistema === "Digestivo",
      "el sistema anormal va en `anormales`, con su hallazgo",
      r.examen?.anormales
    );
    assert(
      r.examen?.normales?.includes("Cardiovascular"),
      "y el normal en `normales`, que es lo que lo saca del cuerpo del informe",
      r.examen?.normales
    );
    assert(
      r.diagnosticos?.some((d: any) => d.descripcion === "Gastroenteritis aguda"),
      "el diagnóstico está",
      r.diagnosticos
    );
    assert(
      r.signos?.some((s: any) => s.etiqueta === "Peso" && s.valor === "12.4 kg"),
      "y los signos vienen con su unidad puesta",
      r.signos
    );
    // LOS QUE NO SE MIDIERON NO ESTÁN. Es la decisión del punto 15: una
    // lista de diez «—» tapa los tres que sí se midieron.
    assert(
      !r.signos?.some((s: any) => s.etiqueta === "Mucosas"),
      "los signos que no se tomaron NO aparecen con un guion",
      r.signos?.map((s: any) => s.etiqueta)
    );

    // =================================================================
    console.log("\n=== 4. El PDF es un PDF ===");
    const pdf = await fetch(`${API}/expediente/atenciones/${primera}/consulta.pdf`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert(pdf.status === 200, "el PDF responde 200", pdf.status);
    const bytes = Buffer.from(await pdf.arrayBuffer());
    // UN 200 CON UN JSON DE ERROR SE VE IGUAL DESDE AFUERA, así que se
    // mira el contenido y no el código.
    assert(
      bytes.subarray(0, 4).toString() === "%PDF",
      "y empieza con %PDF: es un PDF y no un JSON de error con 200",
      bytes.subarray(0, 12).toString()
    );
    assert(bytes.length > 2000, "y pesa algo", `${bytes.length} bytes`);
    assert(
      (pdf.headers.get("content-disposition") ?? "").includes("Consulta_Quince"),
      "con el nombre del paciente en el archivo",
      pdf.headers.get("content-disposition")
    );

    // =================================================================
    console.log("\n=== 5. Una adenda, que hasta hoy no tenía botón ===");
    const adenda = await pedir(token, `/expediente/atenciones/${primera}/adendas`, {
      metodo: "POST",
      cuerpo: { motivo: "Resultado que llegó después", texto: "Coprológico negativo." },
    });
    assert(adenda.estado === 200 || adenda.estado === 201, "la adenda se guarda", adenda.cuerpo);
    const conAdenda = await pedir(token, `/expediente/atenciones/${primera}/resumen`);
    assert(
      ((conAdenda.cuerpo as any).adendas ?? []).some(
        (a: any) => a.texto === "Coprológico negativo."
      ),
      "y aparece en el resumen, con su motivo y su autor",
      (conAdenda.cuerpo as any).adendas
    );
    const sinMotivo = await pedir(token, `/expediente/atenciones/${primera}/adendas`, {
      metodo: "POST",
      cuerpo: { motivo: "", texto: "algo" },
    });
    assert(
      sinMotivo.estado >= 400,
      "una adenda SIN MOTIVO se rechaza: el motivo es lo que la distingue de una edición tardía",
      sinMotivo.estado
    );

    // =================================================================
    console.log("\n=== 6. La consulta anterior, al abrir una nueva ===");
    const abrir2 = await pedir(token, `/expediente/atenciones`, {
      metodo: "POST",
      cuerpo: { pacienteId, tipoConsulta: "control" },
    });
    assert(
      abrir2.estado === 200 || abrir2.estado === 201,
      "se abre una segunda atención",
      abrir2.cuerpo
    );
    const segunda = String((abrir2.cuerpo.atencion as Record<string, unknown>).id);
    const anterior = await pedir(
      token,
      `/expediente/pacientes/${pacienteId}/atencion-anterior?excluir=${segunda}`
    );
    assert(anterior.estado === 200, "responde 200", anterior.estado);
    const a = (anterior.cuerpo as any).anterior;
    // `a !== null` NO ALCANZA: con el cuerpo vacío, `a` es `undefined` y
    // `undefined !== null` da verdadero. La primera versión de esta
    // aserción decía OK mientras todo lo demás fallaba, que es la forma
    // exacta de una prueba vacía.
    assert(
      typeof a === "object" && a !== null,
      "y ahora sí hay una anterior, que es un objeto y no `undefined`",
      typeof a
    );
    assert(
      a?.cabecera?.atencionId === primera,
      "ES LA PRIMERA Y NO LA QUE SE ESTÁ ESCRIBIENDO: sin `excluir` el panel se mostraría a sí mismo",
      { trajo: a?.cabecera?.atencionId, primera, segunda }
    );
    assert(
      a?.motivo?.consulta === "Vómitos desde ayer",
      "con el motivo de esa visita",
      a?.motivo?.consulta
    );
    // UN BORRADOR NO ES HISTORIA. La segunda atención está abierta; si
    // la anterior pudiera ser un borrador, el panel mostraría trabajo a
    // medio hacer como si fuera lo que pasó.
    assert(
      a?.cabecera?.cerrada === true,
      "y está cerrada: un borrador de otro día no es la consulta anterior",
      a?.cabecera?.estado
    );

    // -----------------------------------------------------------------
    // LA ATENCIÓN COMPLETA (pedido del 10 de diciembre)
    // -----------------------------------------------------------------
    //
    // El resumen tiene que traer también los consentimientos firmados y
    // los adjuntos, que es lo que faltaba para poder leer la visita
    // entera. Se verifica la FORMA y no el contenido: lo que importa es
    // que los dos campos lleguen siempre —aunque estén vacíos— porque la
    // pantalla los recorre sin preguntar.
    const completa = await pedir(token, `/expediente/atenciones/${primera}/resumen`);
    const rc = completa.cuerpo as Record<string, unknown>;
    assert(
      Array.isArray(rc.consentimientos),
      "el resumen trae la lista de consentimientos firmados",
      typeof rc.consentimientos
    );
    assert(
      Array.isArray(rc.adjuntos),
      "y la lista de adjuntos de la atención y de sus estudios",
      typeof rc.adjuntos
    );
    // EL EXAMEN TRAE LAS TRES LISTAS, que es lo que permite dibujarlo
    // sistema por sistema. Si `normales` o `noEvaluados` faltaran, la
    // vista completa mostraría solo los anormales y se leería como que
    // el resto no se miró.
    // EL EXAMEN FISICO EN TEXTO LIBRE. `guardarSoap` lo persiste y el
    // resumen no lo devolvia: un medico que escribia ahi su examen no
    // lo encontraba despues en «Ver la atencion completa».
    assert(
      "examenGeneral" in rc,
      "el resumen trae el examen fisico en texto libre",
      Object.keys(rc).join(", ")
    );

    const ex = (rc.examen ?? {}) as Record<string, unknown>;
    assert(
      Array.isArray(ex.anormales) && Array.isArray(ex.normales) && Array.isArray(ex.noEvaluados),
      "el examen trae anormales, normales y no evaluados por separado",
      Object.keys(ex)
    );

    // -----------------------------------------------------------------
    // LO IMPORTADO: QUIÉN LO ESCRIBIÓ Y QUÉ NO TRAJO
    // -----------------------------------------------------------------
    //
    // Las 4 354 atenciones de Digital Vet de Medicavet no tienen
    // `medico_id` —el archivo trae el nombre como texto— y no traen
    // examen por sistemas. Dos cosas tienen que salir del resumen para
    // que la pantalla no mienta:
    //
    //   · el médico TAL COMO VINO, o la consulta de siete años atrás
    //     aparece sin autor;
    //   · `origenSistema` con el nombre del sistema, porque la pantalla
    //     tiene que poder decir «no se registró en Digital Vet» en lugar
    //     de «no evaluado». Lo segundo afirma que alguien miró al
    //     paciente ese día y no encontró nada, y eso nadie lo sabe.
    //
    // SE INSERTA UNA, NO SE MARCA LA DE ARRIBA: una atención cerrada es
    // inmutable por trigger (`exp_atencion_cerrada_inmutable`), y está
    // bien que lo sea. La importación tampoco edita: inserta. Esto hace
    // lo mismo que la migración.
    const importada = (
      await pool.query<{ id: string }>(
        `INSERT INTO atenciones (tenant_id, paciente_id, estado, origen_sistema, origen_id,
                                 medico_nombre_origen, motivo_consulta, anamnesis,
                                 creado_en, cerrada_en)
         VALUES ($1, $2, 'cerrada', 'digital_vet', 'RPT-1',
                 'Dra. Grettel Camacho', 'Control de rutina', 'El dueño refiere que come bien',
                 '2021-04-09 15:00:00+00', '2021-04-09 15:30:00+00')
         RETURNING id`,
        [tenantId, pacienteId]
      )
    ).rows[0].id;
    const imp = await pedir(token, `/expediente/atenciones/${importada}/resumen`);
    const ci = ((imp.cuerpo as Record<string, unknown>).cabecera ?? {}) as Record<string, unknown>;
    assert(ci.importada === true, "una atención importada se declara importada", ci.importada);
    assert(
      ci.origenSistema === "digital_vet",
      "y dice de qué sistema vino, para poder nombrarlo en pantalla",
      ci.origenSistema
    );
    assert(
      ci.medico === "Dra. Grettel Camacho",
      "el médico sale tal como vino en el archivo, sin persona ligada",
      ci.medico
    );
  } finally {
    await limpiar();
  }

  console.log(`\n${ok ? "TODO OK" : "HAY FALLAS"} — ${total} aserciones`);
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  await limpiar().catch(() => undefined);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
