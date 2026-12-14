import { pool } from "../db";
import { seriesDelPaciente } from "../expediente/labCatalogo";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  anularEstudio,
  editarEstudio,
  historialDelEstudio,
  quitarAdjunto,
  NoEsSuyo,
  EstudioAnulado,
} from "../expediente/estudioEdicion";
import { estudiosDePaciente, solicitarEstudio } from "../expediente/laboratorio";

// ---------------------------------------------------------------------
// CORREGIR, ANULAR Y MOVER DE PESTAÑA UN ESTUDIO CARGADO
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_edicion_de_estudios.ts
//
// SIN `--transpile-only`: ese modo apaga el chequeo de tipos y ya tapó
// cuatro defectos reales en esta serie.
//
// Trabaja contra la clínica de desarrollo, crea sus propios estudios y
// los deja anulados: no toca nada que ya existiera.
// ---------------------------------------------------------------------

let ok = 0;
let mal = 0;
function afirmar(que: string, condicion: boolean, detalle = ""): void {
  if (condicion) {
    ok++;
    console.log(`   OK   ${que}`);
  } else {
    mal++;
    console.log(`   MAL  ${que}${detalle ? " — " + detalle : ""}`);
  }
}

async function main(): Promise<void> {
  const t = await pool.query<{ id: string; slug: string }>(
    `SELECT id, slug FROM tenants WHERE slug = 'clinica-all-pets' LIMIT 1`
  );
  if (t.rowCount === 0) {
    console.error("No existe clinica-all-pets en esta base.");
    process.exit(1);
  }
  const tenantId = t.rows[0].id;

  await conAlcanceTenant(tenantId, async (db) => {
    const pac = await db.query<{ id: string }>(
      `SELECT id FROM pacientes WHERE tenant_id = $1 ORDER BY creado_en LIMIT 1`,
      [tenantId]
    );
    const personas = await db.query<{ id: string; nombre: string }>(
      `SELECT id, nombre FROM personas WHERE tenant_id = $1 AND es_medico ORDER BY creado_en LIMIT 2`,
      [tenantId]
    );
    if (pac.rowCount === 0 || (personas.rowCount ?? 0) < 2) {
      console.error("Hace falta un paciente y dos médicos en clinica-all-pets.");
      process.exit(1);
    }
    const pacienteId = pac.rows[0].id;
    const autor = personas.rows[0];
    const otro = personas.rows[1];

    console.log("1. El tipo decide la pestaña, y lo decide la base");
    const clasifica = await db.query<{ t: string; imagen: boolean }>(
      `SELECT t, exp_es_estudio_de_imagen(t) AS imagen
         FROM unnest(ARRAY['Hemograma','Química sanguínea','Urianálisis','Coprológico',
                           'Ultrasonido abdominal','ULTRASONIDO','Radiografía de tórax',
                           'Rx de cadera','Ecocardiograma','TAC craneal','Endoscopia']) t`
    );
    const esperado: Record<string, boolean> = {
      Hemograma: false,
      "Química sanguínea": false,
      Urianálisis: false,
      Coprológico: false,
      "Ultrasonido abdominal": true,
      ULTRASONIDO: true,
      "Radiografía de tórax": true,
      "Rx de cadera": true,
      Ecocardiograma: true,
      "TAC craneal": true,
      Endoscopia: true,
    };
    for (const f of clasifica.rows) {
      afirmar(
        `«${f.t}» ${esperado[f.t] ? "es imagen" : "es laboratorio"}`,
        f.imagen === esperado[f.t]
      );
    }

    console.log("\n2. El caso real: un ultrasonido cargado como «Hemograma»");
    const { id: estudioId } = await solicitarEstudio(db, tenantId, {
      pacienteId,
      tipoEstudio: "Hemograma",
      esExterno: true,
      laboratorio: "Ibeitar",
      personaId: autor.id,
      fechaMuestra: "2026-12-01",
      conResultado: true,
    });

    const antes = (await estudiosDePaciente(db, pacienteId)).find((e) => e.id === estudioId)!;
    afirmar("nace como laboratorio", antes.es_imagen === false);
    afirmar("nace sin correcciones", antes.cambios === 0);
    afirmar("nace sin anular", antes.anulado_en === null);

    const r = await editarEstudio(
      db,
      estudioId,
      { tipoEstudio: "Ultrasonido abdominal", laboratorio: "Albeitar" },
      { personaId: autor.id, esAdminClinica: false }
    );
    afirmar("cambiaron dos campos", r.cambios.length === 2, JSON.stringify(r.cambios));
    afirmar("avisa que cambió de pestaña", r.cambioDePestana === true);
    afirmar("ahora es de imágenes", r.esImagenAhora === true);

    const despues = (await estudiosDePaciente(db, pacienteId)).find((e) => e.id === estudioId)!;
    afirmar("el tipo quedó corregido", despues.tipo_estudio === "Ultrasonido abdominal");
    afirmar("el laboratorio quedó corregido", despues.laboratorio === "Albeitar");
    afirmar("es_imagen lo refleja", despues.es_imagen === true);

    console.log("\n3. Ya NO cuenta como laboratorio por revisar");
    const pendiente = await db.query<{ p: boolean }>(
      `SELECT exp_estudio_pendiente_de_revisar(e) AS p FROM exp_estudios_lab e WHERE e.id = $1`,
      [estudioId]
    );
    afirmar("el predicado dice que no", pendiente.rows[0].p === false);
    const enLaBandeja = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM exp_estudios_lab e
        WHERE e.id = $1 AND exp_estudio_pendiente_de_revisar(e)`,
      [estudioId]
    );
    afirmar("no sale en la bandeja de pendientes", enLaBandeja.rows[0].n === 0);

    console.log("\n4. La historia dice qué valor tenía antes, quién y cuándo");
    const historia = await historialDelEstudio(db, estudioId);
    afirmar("hay dos filas de historia", historia.length === 2, `hay ${historia.length}`);
    const delTipo = historia.find((h) => h.campo === "tipo_estudio");
    afirmar("guarda el valor anterior del tipo", delTipo?.valor_antes === "Hemograma");
    afirmar("guarda el nuevo", delTipo?.valor_despues === "Ultrasonido abdominal");
    afirmar("dice quién lo cambió", delTipo?.quien === autor.nombre, String(delTipo?.quien));
    afirmar("tiene etiqueta legible", delTipo?.etiqueta === "Tipo de estudio");
    const delLab = historia.find((h) => h.campo === "laboratorio");
    afirmar("guarda «Ibeitar» → «Albeitar»", delLab?.valor_antes === "Ibeitar" && delLab?.valor_despues === "Albeitar");

    console.log("\n5. La historia no se reescribe ni se borra");
    // EL PUNTO DE GUARDA NO ES UN ADORNO. Un error de la base aborta la
    // transaccion entera, y sin el SAVEPOINT todas las secciones de
    // abajo fallaban con «current transaction is aborted» -- que es lo
    // que paso la primera vez que corrio esto.
    let historiaInmutable = false;
    await db.query("SAVEPOINT antes_de_tocar_la_historia");
    try {
      await db.query(
        `UPDATE exp_estudios_cambios SET valor_antes = 'otra cosa' WHERE estudio_id = $1`,
        [estudioId]
      );
    } catch {
      historiaInmutable = true;
    }
    await db.query("ROLLBACK TO SAVEPOINT antes_de_tocar_la_historia");
    afirmar("el UPDATE a la historia se rechaza", historiaInmutable);

    let historiaNoSeBorra = false;
    await db.query("SAVEPOINT antes_de_borrar_la_historia");
    try {
      await db.query(`DELETE FROM exp_estudios_cambios WHERE estudio_id = $1`, [estudioId]);
    } catch {
      historiaNoSeBorra = true;
    }
    await db.query("ROLLBACK TO SAVEPOINT antes_de_borrar_la_historia");
    afirmar("el DELETE a la historia se rechaza", historiaNoSeBorra);

    console.log("\n6. Solo el autor o un administrador pueden corregir");
    let rechazado = false;
    try {
      await editarEstudio(
        db,
        estudioId,
        { observaciones: "me cuelo" },
        { personaId: otro.id, esAdminClinica: false }
      );
    } catch (err) {
      rechazado = err instanceof NoEsSuyo;
    }
    afirmar("otro médico no puede", rechazado);

    const comoAdmin = await editarEstudio(
      db,
      estudioId,
      { observaciones: "revisado por administración" },
      { personaId: otro.id, esAdminClinica: true }
    );
    afirmar("un administrador sí puede", comoAdmin.cambios.length === 1);

    console.log("\n7. Desmarcar «externo» no deja el laboratorio colgando");
    const interno = await editarEstudio(
      db,
      estudioId,
      { esExterno: false },
      { personaId: autor.id, esAdminClinica: false }
    );
    afirmar(
      "el nombre del laboratorio se limpia solo",
      interno.cambios.some((c) => c.campo === "laboratorio" && c.despues === null),
      JSON.stringify(interno.cambios)
    );

    console.log("\n8. Un cambio que no cambia nada no deja historia");
    const sinCambio = await editarEstudio(
      db,
      estudioId,
      { tipoEstudio: "Ultrasonido abdominal" },
      { personaId: autor.id, esAdminClinica: false }
    );
    afirmar("no se registra nada", sinCambio.cambios.length === 0);
    afirmar("no dice que cambió de pestaña", sinCambio.cambioDePestana === false);

    console.log("\n9. El tipo no puede quedar vacío");
    let sinTipo = false;
    try {
      await editarEstudio(db, estudioId, { tipoEstudio: "   " }, { personaId: autor.id, esAdminClinica: false });
    } catch {
      sinTipo = true;
    }
    afirmar("se rechaza un tipo en blanco", sinTipo);

    console.log("\n10. Anular pide motivo, no borra, y deja de contar");
    const { id: segundo } = await solicitarEstudio(db, tenantId, {
      pacienteId,
      tipoEstudio: "Hemograma",
      personaId: autor.id,
      fechaMuestra: "2026-12-02",
      conResultado: true,
    });
    const antesDeAnular = await db.query<{ p: boolean }>(
      `SELECT exp_estudio_pendiente_de_revisar(e) AS p FROM exp_estudios_lab e WHERE e.id = $1`,
      [segundo]
    );
    afirmar("un hemograma sin revisar SÍ cuenta", antesDeAnular.rows[0].p === true);

    let sinMotivo = false;
    try {
      await anularEstudio(db, segundo, "  ", { personaId: autor.id, esAdminClinica: false });
    } catch {
      sinMotivo = true;
    }
    afirmar("sin motivo no se anula", sinMotivo);

    await anularEstudio(db, segundo, "Cargado en el paciente equivocado", {
      personaId: autor.id,
      esAdminClinica: false,
    });
    const anulado = (await estudiosDePaciente(db, pacienteId)).find((e) => e.id === segundo)!;
    afirmar("la fila sigue existiendo", !!anulado);
    afirmar("queda marcado como anulado", anulado.anulado_en !== null);
    afirmar("guarda el motivo", anulado.anulacion_motivo === "Cargado en el paciente equivocado");
    afirmar("dice quién lo anuló", anulado.anulado_por_nombre === autor.nombre);
    const yaNo = await db.query<{ p: boolean }>(
      `SELECT exp_estudio_pendiente_de_revisar(e) AS p FROM exp_estudios_lab e WHERE e.id = $1`,
      [segundo]
    );
    afirmar("ya no cuenta como pendiente", yaNo.rows[0].p === false);

    let anuladoNoSeEdita = false;
    try {
      await editarEstudio(db, segundo, { tipoEstudio: "Otra cosa" }, { personaId: autor.id, esAdminClinica: false });
    } catch (err) {
      anuladoNoSeEdita = err instanceof EstudioAnulado;
    }
    afirmar("un anulado no se edita", anuladoNoSeEdita);

    console.log("\n11. Quitar un adjunto lo desprende, no lo borra");
    const arch = await db.query<{ id: string }>(
      `INSERT INTO archivos (paciente_id, estudio_lab_id, nombre_archivo, tipo, url)
       VALUES ($1,$2,'Méndez prueba.pdf','pdf','prueba/verificador.pdf') RETURNING id`,
      [pacienteId, estudioId]
    );
    const archivoId = arch.rows[0].id;
    const conAdjunto = (await estudiosDePaciente(db, pacienteId)).find((e) => e.id === estudioId)!;
    afirmar("el adjunto aparece en el estudio", conAdjunto.adjuntos.some((a) => a.id === archivoId));

    await quitarAdjunto(db, estudioId, archivoId, { personaId: autor.id, esAdminClinica: false });
    const sinAdjunto = (await estudiosDePaciente(db, pacienteId)).find((e) => e.id === estudioId)!;
    afirmar(
      "ya no cuelga del estudio",
      !sinAdjunto.adjuntos.some((a) => a.id === archivoId)
    );
    const sigueExistiendo = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM archivos WHERE id = $1`,
      [archivoId]
    );
    afirmar("el archivo NO se borró", sigueExistiendo.rows[0].n === 1);
    const conAnotacion = await historialDelEstudio(db, estudioId);
    afirmar(
      "queda anotado en la historia",
      conAnotacion.some((h) => h.campo === "adjunto" && h.valor_antes === "Méndez prueba.pdf")
    );

    // =================================================================
    console.log("\n11b. La categoría que elige el médico (migración 290)");
    // =================================================================
    //
    // El nombre manda mientras nadie elija. Lo que esto prueba es que la
    // elección PISA al nombre y que se puede soltar para volver a
    // dejárselo —si no se pudiera soltar, corregir «Hemograma» a
    // «Ultrasonido» no movería el estudio de pestaña, que es el defecto
    // que cerró la migración 268—.
    const { id: porCategoria } = await solicitarEstudio(db, tenantId, {
      pacienteId,
      tipoEstudio: "Hemograma Completo",
      esExterno: false,
      personaId: autor.id,
      fechaMuestra: "2026-12-01",
      conResultado: true,
    });

    const deducido = (await estudiosDePaciente(db, pacienteId)).find((e) => e.id === porCategoria)!;
    afirmar(
      "un «Hemograma Completo» nace como laboratorio, por su nombre",
      !deducido.es_imagen && deducido.categoria_elegida === null
    );

    const aImagen = await editarEstudio(
      db,
      porCategoria,
      { categoria: "imagen" },
      { personaId: autor.id, esAdminClinica: false }
    );
    afirmar("elegir «imagen» lo manda a la otra pestaña", aImagen.esImagenAhora);
    afirmar("y la pantalla se entera de que se mudó", aImagen.cambioDePestana);
    const elegido = (await estudiosDePaciente(db, pacienteId)).find((e) => e.id === porCategoria)!;
    afirmar("queda marcado como elegido a mano", elegido.categoria_elegida === "imagen");

    // Y ESTO ES LO QUE MÁS IMPORTA: un estudio marcado como imagen deja
    // de pedir revisión de laboratorio. Si el predicado se hubiera
    // quedado con la deducción por nombre, la elección no serviría de
    // nada y el estudio seguiría en la bandeja.
    const yaNoPide = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM exp_estudios_lab e
        WHERE e.id = $1 AND exp_estudio_pendiente_de_revisar(e)`,
      [porCategoria]
    );
    afirmar("un estudio marcado como imagen ya no pide revisión", yaNoPide.rows[0].n === 0);

    const soltado = await editarEstudio(
      db,
      porCategoria,
      { categoria: null },
      { personaId: autor.id, esAdminClinica: false }
    );
    afirmar("soltar la elección lo devuelve a lo que diga el nombre", !soltado.esImagenAhora);

    let categoriaInventada = "";
    try {
      await editarEstudio(
        db,
        porCategoria,
        { categoria: "pizza" as never },
        { personaId: autor.id, esAdminClinica: false }
      );
    } catch (err) {
      categoriaInventada = (err as Error).message;
    }
    afirmar(
      "una categoría inventada se rechaza diciendo cuáles valen",
      categoriaInventada.includes("laboratorio") && categoriaInventada.includes("imagen"),
      categoriaInventada
    );

    // =================================================================
    console.log("\n11c. El estudio tiene que ser del paciente de su atención");
    // =================================================================
    //
    // Medido en producción el 12 de diciembre: 660 estudios con atención
    // y CERO con la atención de otro paciente. Así que esto no repara
    // nada: cierra la puerta antes de que entre nadie.
    // EL ESCENARIO SE CREA, NO SE BUSCA. La primera versión de esto
    // buscaba «otro paciente que ya tuviera una atención» y, como en
    // esta clínica no había ninguno, se saltaba sola y decía 56 de 56:
    // un verificador que se saltea es un verificador que miente.
    const otroPaciente = await db.query<{ id: string }>(
      `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
       SELECT $1, p.propietario_id, 'Paciente del verificador', 'canino',
              (SELECT COALESCE(max(numero_expediente), 0) + 1 FROM pacientes WHERE tenant_id = $1)
         FROM pacientes p WHERE p.id = $2
       RETURNING id`,
      [tenantId, pacienteId]
    );
    const atencionAjena = await db.query<{ id: string }>(
      // `medico_id` y `origen_sistema` NO son decorado: hay DOS CHECK que
      // los piden —«atencion_con_medico_o_importada» y
      // «atencion_tiene_cita_o_origen»—, y con origen puesto los dos se
      // cumplen sin inventar una cita.
      `INSERT INTO atenciones (tenant_id, paciente_id, estado, medico_id, origen_sistema)
       VALUES ($1,$2,'borrador',$3,'probe') RETURNING id`,
      [tenantId, otroPaciente.rows[0].id, autor.id]
    );
    {
      // UN PUNTO DE GUARDADO, porque el fallo es a propósito. Todo este
      // arnés corre dentro de UNA transacción (`conAlcanceTenant`), así
      // que un error esperado la aborta entera y las veinte consultas
      // siguientes contestan «current transaction is aborted». Costó una
      // corrida averiguarlo.
      let bloqueado = "";
      await db.query("SAVEPOINT antes_del_estudio_ajeno");
      try {
        await db.query(`UPDATE exp_estudios_lab SET atencion_id = $2 WHERE id = $1`, [
          porCategoria,
          atencionAjena.rows[0].id,
        ]);
        await db.query("RELEASE SAVEPOINT antes_del_estudio_ajeno");
      } catch (err) {
        bloqueado = (err as Error).message;
        await db.query("ROLLBACK TO SAVEPOINT antes_del_estudio_ajeno");
      }
      afirmar(
        "la base se niega a colgar el estudio de la atención de otro paciente",
        bloqueado.includes("otro paciente"),
        bloqueado || "no falló"
      );
      // Y QUE LA GUARDA NO SE PASE DE LARGA: la atención del paciente
      // correcto tiene que entrar sin problema.
      const atencionPropia = await db.query<{ id: string }>(
        `SELECT id FROM atenciones WHERE tenant_id = $1 AND paciente_id = $2 LIMIT 1`,
        [tenantId, pacienteId]
      );
      if ((atencionPropia.rowCount ?? 0) > 0) {
        await db.query(`UPDATE exp_estudios_lab SET atencion_id = $2 WHERE id = $1`, [
          porCategoria,
          atencionPropia.rows[0].id,
        ]);
        const quedo = await db.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM exp_estudios_lab
            WHERE id = $1 AND atencion_id = $2`,
          [porCategoria, atencionPropia.rows[0].id]
        );
        afirmar("y la atención del paciente correcto entra sin problema", quedo.rows[0].n === 1);
      }
    }

    await anularEstudio(db, porCategoria, "Lo creó el verificador", {
      personaId: autor.id,
      esAdminClinica: true,
    });
    // Lo que creó esta sección se va con ella: el estudio queda apuntando
    // a la atención del paciente bueno, así que primero se lo suelta.
    await db.query(`UPDATE exp_estudios_lab SET atencion_id = NULL WHERE id = $1`, [porCategoria]);
    await db.query(`DELETE FROM atenciones WHERE id = $1`, [atencionAjena.rows[0].id]);
    await db.query(`DELETE FROM pacientes WHERE id = $1`, [otroPaciente.rows[0].id]);

    console.log("\n12. La limpieza: lo que creó el verificador queda anulado");
    await db.query(`DELETE FROM archivos WHERE id = $1`, [archivoId]);
    await anularEstudio(db, estudioId, "Lo creó el verificador", {
      personaId: autor.id,
      esAdminClinica: true,
    });
    const limpio = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM exp_estudios_lab e
        WHERE e.id = ANY($1::uuid[]) AND exp_estudio_pendiente_de_revisar(e)`,
      [[estudioId, segundo]]
    );
    afirmar("ninguno de los dos quedó como pendiente", limpio.rows[0].n === 0);
  });

  console.log(`\n${ok} de ${ok + mal}`);
  await pool.end();
  // ===================================================================
  // LA SERIE DE UN ESTUDIO IMPORTADO SIN FECHA COMPLETA (14/12)
  // ===================================================================
  //
  // Defecto de produccion, Medicavet, Safari en Mac: al cargar resultados
  // sobre un estudio importado de Digital Vet --sin `fecha_muestra`-- la
  // pestaña de Laboratorio quedaba en «Esta parte no se pudo mostrar» con
  // «date value is not finite in DateTimeFormat format()».
  //
  // La causa estaba del lado del navegador --Safari no parsea el
  // timestamp con espacio y con desfase sin minutos que la serie
  // devolvia-- pero el ORIGEN es esta consulta, y es lo que esto mide: la
  // fecha que sale de la serie tiene que ser una que cualquier navegador
  // pueda leer, con el estudio sin fecha_muestra y recien cargado.
  //
  // Medido en produccion el 14/12: 1 442 de 1 483 estudios no tienen
  // fecha_muestra --los 1 440 importados y 2 de prueba--, y 4 ya tienen
  // valores cargados. O sea: el caso no es raro, es el normal.
  {
    console.log("\n=== 10. La serie de un estudio importado sin fecha ===");
    const paciente = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ id: string }>(
        `SELECT id FROM pacientes WHERE tenant_id = $1 AND estado = 'activo' LIMIT 1`,
        [tenantId]
      )
    );
    const analito = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ id: string }>(`SELECT id FROM exp_analitos LIMIT 1`)
    );
    if (paciente.rows.length > 0 && analito.rows.length > 0) {
      const creado: string[] = [];
      try {
        // UN ESTUDIO COMO LOS IMPORTADOS: sin fecha_muestra, con
        // fecha_resultado puesta al cargar y fecha_solicitud vieja.
        const est = await conAlcanceTenant(tenantId, (db) =>
          db.query<{ id: string }>(
            `INSERT INTO exp_estudios_lab
               (tenant_id, paciente_id, tipo_estudio, estado, es_externo,
                fecha_solicitud, fecha_muestra, fecha_resultado, origen_sistema)
             VALUES ($1, $2, 'Hemograma Completo (prueba 14/12)', 'resultado_recibido', true,
                     '2024-01-24 18:00:00+00', NULL, now(), 'digital_vet')
             RETURNING id`,
            [tenantId, paciente.rows[0].id]
          )
        );
        creado.push(est.rows[0].id);

        await conAlcanceTenant(tenantId, (db) =>
          db.query(
            // `analito_texto` es NOT NULL: se leyo del esquema, no de
            // memoria. Es el nombre tal como lo trajo el informe, que
            // puede no coincidir con el del catalogo.
            `INSERT INTO exp_lab_resultados
               (tenant_id, estudio_id, analito_id, analito_texto, valor, unidad, bandera, orden)
             VALUES ($1, $2, $3, 'Hematocrito', 41.69, '%', 'normal', 1)`,
            [tenantId, est.rows[0].id, analito.rows[0].id]
          )
        );

        const series = await conAlcanceTenant(tenantId, (db) =>
          seriesDelPaciente(db, tenantId, paciente.rows[0].id)
        );
        // `seriesDelPaciente` devuelve { series, grupos, alterados }.
        const puntos = series.series.flatMap((x) => x.puntos ?? []);
        afirmar(
          "la serie devuelve el punto del estudio sin fecha_muestra",
          puntos.length > 0
        );

        // LA FECHA ES LEGIBLE PARA CUALQUIER NAVEGADOR. No alcanza con que
        // exista: tiene que ser una que Safari pueda parsear. «AAAA-MM-DD»
        // lo es siempre; el timestamp con espacio y desfase corto que
        // habia antes, no.
        const todasLegibles = puntos.every((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.fecha));
        afirmar(
          "y su fecha es AAAA-MM-DD, que todo navegador parsea",
          todasLegibles,
          puntos.map((x) => x.fecha).slice(0, 3).join(", ")
        );

        // Y NINGUNA ES INVALIDA. Lo que tumbaba la pestaña era que el
        // formateador recibiera un Date no finito.
        const todasValidas = puntos.every((x) => !Number.isNaN(new Date(x.fecha).getTime()));
        afirmar("y ninguna fecha de la serie es invalida", todasValidas);
      } finally {
        await conAlcanceTenant(tenantId, async (db) => {
          for (const id of creado) {
            await db.query(`DELETE FROM exp_lab_resultados WHERE estudio_id = $1`, [id]);
            await db.query(`DELETE FROM exp_estudios_lab WHERE id = $1`, [id]);
          }
        });
      }
    } else {
      console.log("(sin paciente o sin analitos en la clinica de prueba: seccion saltada)");
    }
  }

  process.exit(mal === 0 ? 0 : 1);
}

void main();
