// EL IMPEDIMENTO DICE DÓNDE ESTÁ EL CAMPO, Y QUIÉN NO ES MÉDICO NO FIRMA.
// Pedido de Miguel del 15/12, con el caso real de Medicavet.
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_cierre_de_atencion.ts
//
// SIN --transpile-only.
//
// EL CASO QUE LO PIDIÓ, TAL CUAL: Gabriela abre la atención de Toby
// (expediente 1884, vacunación), llena el Plan completo, aprieta cerrar y
// lee «Falta la evaluación o la nota médica: es lo que queda en el
// expediente». La frase es cierta y no sirve: no dice dónde escribirla.
//
// LA REGLA NO CAMBIA —sin Evaluación no se cierra—. Lo que cambia es que
// el impedimento ahora dice dónde está el campo y trae el ancla para
// llegar.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { ANCLAS_DE_LA_ATENCION, abrirAtencion, guardarSoap, resumenDelCierre } from "../expediente/atencion";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { readFileSync } from "fs";

const PREFIJO = "probe-cierre-atencion";

/**
 * LAS FUENTES DEL FRENTE, desde adentro del contenedor del backend.
 *
 * Están montadas en `/app/frontend-src` (docker-compose.yml:169), no en
 * `../frontend/src`: el contenedor no ve el repo entero. Lo descubrí
 * porque este mismo verificador decía «TODO BIEN» con tres secciones sin
 * correr —ver el comentario del `catch` de abajo—.
 */
function leerDelFrente(ruta: string): string {
  return readFileSync(`/app/frontend-src/${ruta}`, "utf8");
}

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_cierre_de_atencion");
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  const medica = (
    await pool.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, colegiatura)
       VALUES ($1,'Gabriela Médica de Prueba',$2,'x',true,'MV-9001') RETURNING id`,
      [tenantId, `${PREFIJO}-medica@probe.test`]
    )
  ).rows[0].id;

  const dueno = (
    await pool.query<{ id: string }>(
      `INSERT INTO propietarios (tenant_id, nombre, telefono)
       VALUES ($1,'Dueño de Toby','88001122') RETURNING id`,
      [tenantId]
    )
  ).rows[0].id;
  const toby = (
    await pool.query<{ id: string }>(
      `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
       VALUES ($1,$2,'Toby','canino',1884) RETURNING id`,
      [tenantId, dueno]
    )
  ).rows[0].id;

  try {
    // ===============================================================
    console.log("\n1. EL CASO DE TOBY: Plan lleno, Evaluación vacía");
    // ===============================================================
    const atencion = await conAlcanceTenant(tenantId, async (db) => {
      const a = await abrirAtencion(db, tenantId, {
        pacienteId: toby,
        medicoId: medica,
        tipoConsulta: "vacunacion",
      });
      // EL PLAN ENTERO, como lo llenó Gabriela. Y nada de evaluación.
      await guardarSoap(db, a.id, {
        motivoConsulta: "Vacunación anual.",
        planTratamiento: "Aplicación de la vacuna correspondiente al calendario.",
      });
      return a.id;
    });

    const comoMedica = await conAlcanceTenant(tenantId, (db) =>
      resumenDelCierre(db, atencion, { esMedico: true })
    );
    assert(
      comoMedica.impedimentos.length === 1,
      "con el Plan lleno y la Evaluación vacía queda UN impedimento",
      comoMedica.impedimentos
    );
    const falta = comoMedica.impedimentos[0];
    assert(
      falta.texto === "Falta la evaluación: es lo que queda en el expediente.",
      "y dice qué falta",
      falta.texto
    );
    // LO QUE MIGUEL PIDIÓ, LITERAL: que diga dónde está el campo.
    assert(
      (falta.donde ?? "").includes("Evaluación"),
      "DÓNDE está el campo, con el nombre de la tarjeta de la pantalla",
      falta.donde
    );
    assert(
      falta.ancla === ANCLAS_DE_LA_ATENCION.evaluacion,
      "y el ancla del campo, para que el enlace lleve hasta ahí",
      falta.ancla
    );

    // ===============================================================
    console.log("\n2. LA REGLA NO CAMBIÓ: con Evaluación, se cierra");
    // ===============================================================
    await conAlcanceTenant(tenantId, (db) =>
      guardarSoap(db, atencion, { evaluacion: "Paciente sano. Apto para vacunación." })
    );
    const conEvaluacion = await conAlcanceTenant(tenantId, (db) =>
      resumenDelCierre(db, atencion, { esMedico: true })
    );
    assert(
      conEvaluacion.impedimentos.length === 0,
      "escrita la Evaluación, no queda ningún impedimento",
      conEvaluacion.impedimentos
    );

    // ===============================================================
    console.log("\n3. QUIEN NO ES MÉDICO: el mensaje lo dice claro");
    // ===============================================================
    const comoAsistente = await conAlcanceTenant(tenantId, (db) =>
      resumenDelCierre(db, atencion, { esMedico: false })
    );
    assert(
      comoAsistente.impedimentos.some(
        (i) => i.texto === "Esta atención la cierra y firma un médico."
      ),
      "aparece el impedimento del rol, con la frase exacta",
      comoAsistente.impedimentos.map((i) => i.texto)
    );
    // VA PRIMERO, y no es cosmético: es el que cambia qué tiene sentido
    // hacer. Llenar la Evaluación no le va a servir para cerrar.
    assert(
      comoAsistente.impedimentos[0]?.texto === "Esta atención la cierra y firma un médico.",
      "y va PRIMERO, antes que cualquier impedimento clínico",
      comoAsistente.impedimentos[0]?.texto
    );
    // SIN SABER QUIÉN PREGUNTA no se afirma nada sobre el rol: es el caso
    // de los scripts y verificadores que leen el resumen sin usuario.
    const sinSaberQuien = await conAlcanceTenant(tenantId, (db) =>
      resumenDelCierre(db, atencion)
    );
    assert(
      !sinSaberQuien.impedimentos.some((i) => i.texto.includes("la cierra y firma un médico")),
      "sin saber quién pregunta, NO se inventa el impedimento del rol",
      sinSaberQuien.impedimentos
    );

    // ===============================================================
    console.log("\n4. EL ANCLA EXISTE EN LA PANTALLA, NO SOLO EN EL SERVIDOR");
    // ===============================================================
    //
    // Un ancla que el servidor nombra y la pantalla no pone es un enlace
    // que no lleva a ningún lado, y eso NO lo atrapa el compilador: son
    // dos cadenas en dos proyectos distintos. Por eso se compara el
    // código.
    const pantalla = leerDelFrente("components/expediente/AtencionActual.tsx");
    assert(
      pantalla.includes(`id={ANCLAS_DE_LA_ATENCION.evaluacion}`),
      "el campo Evaluación de la pantalla lleva el id del ancla"
    );
    // Y QUE LAS DOS LISTAS DIGAN LO MISMO. El frente no puede importar
    // del backend, así que la lista está copiada; esto es lo que hace que
    // la copia no diverja.
    const api = leerDelFrente("lib/expedienteApi.ts");
    for (const [clave, valor] of Object.entries(ANCLAS_DE_LA_ATENCION)) {
      assert(
        new RegExp(`${clave}:\\s*"${valor}"`).test(api),
        `el frente declara el mismo ancla para \`${clave}\`: "${valor}"`
      );
    }

    // ===============================================================
    console.log("\n5. EL BOTÓN NO QUEDA HABILITADO PARA QUIEN NO FIRMA");
    // ===============================================================
    assert(
      /<Button onClick=\{cerrar\} disabled=\{ocupado \|\| !esMedico\}>/.test(pantalla),
      "«Cerrar y firmar» se deshabilita cuando quien mira no es médico"
    );
    // SE DESHABILITA, NO SE ESCONDE: el modal es donde se lee por qué.
    assert(
      pantalla.includes('{ocupado ? "Cerrando…" : "Cerrar y firmar"}'),
      "y el botón sigue estando, para que el motivo se pueda leer"
    );

    // ===============================================================
    console.log("\n6. EL ENLACE DEJA EL CURSOR ADENTRO, NO SOLO HACE SCROLL");
    // ===============================================================
    const acciones = leerDelFrente("components/expediente/AccionesClinicas.tsx");
    assert(
      acciones.includes("scrollIntoView") && acciones.includes("focus({ preventScroll: true })"),
      "el enlace hace scroll Y pide el foco: llegar sin cursor es un clic de más"
    );
    assert(
      acciones.includes("i.donde") && acciones.includes("Ir al campo"),
      "y la pantalla muestra el «dónde» y ofrece el enlace"
    );
    // ===============================================================
    console.log("\n7. NINGÚN VERIFICADOR SALE CON CERO SIN HABER CORRIDO");
    // ===============================================================
    //
    // El defecto de este mismo archivo, convertido en guardia para todos.
    // Un `finally` con `process.exit(ok ? 0 : 1)` y sin un `catch` que
    // marque el fallo imprime «TODO BIEN» con secciones sin ejecutar: el
    // `finally` corre antes de que el error llegue a `main().catch`.
    const { readdirSync } = await import("fs");
    const dir = "src/scripts";
    const sospechosos: string[] = [];
    for (const archivo of readdirSync(dir)) {
      if (!archivo.startsWith("verificar_") || !archivo.endsWith(".ts")) continue;
      const src = readFileSync(`${dir}/${archivo}`, "utf8");
      // `[\s\S]` y no el modificador `s`: el objetivo de compilación de
      // este proyecto no lo admite, y un punto a secas no cruza saltos de
      // línea — que es justo lo que hay que cruzar acá.
      const fin = src.match(/finally\s*\{([\s\S]*?)\n\s*\}/);
      if (!fin || !/process\.exit\(\s*ok\s*\?/.test(fin[1])) continue;
      const antes = src.slice(0, fin.index ?? 0);
      if (!/catch\s*\([^)]*\)\s*\{[\s\S]*?ok\s*=\s*false/.test(antes)) {
        sospechosos.push(archivo);
      }
    }
    assert(
      sospechosos.length === 0,
      "ninguno decide su código de salida en el `finally` sin marcar el error antes",
      sospechosos
    );

  } catch (e) {
    // UN ERROR ES UN FALLO, NO UNA SALIDA LIMPIA.
    //
    // DEFECTO DE ESTE MISMO ARCHIVO, en su primera corrida: `readFileSync`
    // lanzó por una ruta equivocada, el `finally` corrió igual y
    // `process.exit(ok ? 0 : 1)` salió CON CERO, imprimiendo «TODO BIEN
    // (8/8)» con las secciones 4, 5 y 6 sin ejecutar. Un verificador que
    // puede decir que todo está bien sin haber probado todo es peor que
    // no tenerlo.
    ok = false;
    console.log(`[FALLO] el verificador se rompió: ${(e as Error).message}`);
  } finally {
    await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
    console.log(ok ? `\nTODO BIEN (${total}/${total})` : `\nHAY FALLOS — ${total} aserciones.`);
    await pool.end();
    process.exit(ok ? 0 : 1);
  }
}

main().catch((e) => {
  console.error("MURIÓ:", e);
  process.exit(1);
});
