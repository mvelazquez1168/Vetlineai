/**
 * LABORATORIO: LO QUE NO ES UN NUMERO, Y LA ANALITICA — ajustes del
 * 2026-11-30.
 *
 *   docker compose exec backend npx ts-node \
 *     src/scripts/verificar_laboratorio_ajustes.ts
 *
 * SIN --transpile-only.
 *
 * ---------------------------------------------------------------------
 * QUE PRUEBA, Y POR QUE ESO
 * ---------------------------------------------------------------------
 *
 * 1. EL CALLEJON SIN SALIDA. Un informe de piel traia cultivo por
 *    hongos, tincion de Gram y KOH; el sistema avisaba «No se cargaron ·
 *    3» y dejaba «Confirmar los valores» deshabilitado, porque el
 *    catalogo solo admitia numeros. Ahora los tres se guardan.
 *
 * 2. EL ALTA DESDE EL MODAL. Lo que la lectura trae y el catalogo no
 *    tiene se agrega ahi mismo, y queda como analito de ESA clinica.
 *
 * 3. EL SINONIMO SIRVE PARA LA PROXIMA VEZ. Es la unica razon de ser de
 *    «asociar a un analito existente»: sin esto, al proximo informe del
 *    mismo laboratorio habria que volver a asociarlo a mano.
 *
 * 4. LA SERIE SE ARMA POR CODIGO Y CON EL RANGO DE LA ESPECIE, y el
 *    estado y la variacion se calculan como el §7 pide: «empeora» SOLO
 *    si el valor se aleja del rango, no por subir o bajar.
 *
 * 5. EL TIPO DE ESTUDIO QUE NO CALZA se avisa.
 */
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { cargarResultados, solicitarEstudio } from "../expediente/laboratorio";
import {
  agregarAnalito,
  asociarSinonimo,
  catalogoDeAnalitos,
  seriesDelPaciente,
} from "../expediente/labCatalogo";
import {
  interpretarLectura,
  leerInformeAdjunto,
  SinInformeAdjunto,
  tipoDiscrepante,
} from "../expediente/labLectura";
import { almacenamientoPrivado } from "../almacenamiento";
import {
  datosParaInterpretar,
  generarInterpretacion,
  verInterpretacion,
} from "../expediente/labInterpretacion";

const PREFIJO = "probe-lab";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  await pool.query(`DELETE FROM exp_analitos WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`, [
    `${PREFIJO}%`,
  ]);
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_laboratorio_ajustes");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["expediente", "ventas"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }

  try {
    const medico = (
      await pool.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, colegiatura,
                               estado)
         VALUES ($1,'Doctora Lab',$2,'x',true,'VET-LAB','activo') RETURNING id`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      )
    ).rows[0].id;
    const cliente = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Dueño de Cleo','88887766') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const paciente = (
      await pool.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, raza,
                                numero_expediente)
         VALUES ($1,$2,'Cleo','Canino','Golden Retriever',
                 (SELECT COALESCE(max(numero_expediente),0)+1 FROM pacientes WHERE tenant_id=$1))
         RETURNING id`,
        [tenantId, cliente]
      )
    ).rows[0].id;

    // =================================================================
    console.log("\n=== 1. El catálogo ya trae los descriptivos ===");
    const catalogo = await conAlcanceTenant(tenantId, (db) =>
      catalogoDeAnalitos(db, tenantId, "Canino")
    );
    const hongos = catalogo.find((a) => a.codigo === "CULT_HONGOS");
    const gram = catalogo.find((a) => a.codigo === "GRAM");
    assert(
      hongos?.tipoResultado === "cualitativo" && (hongos?.opciones ?? []).includes("positivo"),
      "«Cultivo para hongos» es cualitativo y trae sus opciones",
      hongos
    );
    assert(
      gram?.tipoResultado === "texto",
      "«Tinción de Gram» es de texto libre: no hay forma honesta de encasillarla",
      gram?.tipoResultado
    );
    assert(
      catalogo.some((a) => a.codigo === "HTO" && a.tipoResultado === "numerico"),
      "y los numéricos de siempre siguen ahí, con su tipo",
      catalogo.find((a) => a.codigo === "HTO")
    );

    // =================================================================
    console.log("\n=== 2. Un informe descriptivo SE GUARDA ===");
    const estudioPiel = await conAlcanceTenant(tenantId, (db) =>
      solicitarEstudio(db, tenantId, {
        pacienteId: paciente,
        tipoEstudio: "Citología de piel",
        personaId: medico,
      })
    );
    const cargaPiel = await conAlcanceTenant(tenantId, (db) =>
      cargarResultados(db, tenantId, estudioPiel.id, [
        { analito: "Cultivo para hongos", codigo: "CULT_HONGOS", valorTexto: "positivo" },
        { analito: "Tinción de Gram", codigo: "GRAM", valorTexto: "Cocos gram positivos, abundantes" },
        { analito: "KOH / raspado cutáneo", codigo: "KOH", valorTexto: "negativo" },
      ])
    );
    assert(
      cargaPiel.cargados === 3,
      "LOS TRES RESULTADOS DESCRIPTIVOS SE CARGAN: antes esto era «No se cargaron · 3»",
      cargaPiel
    );
    const guardados = await conAlcanceTenant(tenantId, (db) =>
      db.query<{ analito_texto: string; valor_texto: string | null; bandera: string | null }>(
        `SELECT analito_texto, valor_texto, bandera FROM exp_lab_resultados
          WHERE estudio_id = $1 ORDER BY orden`,
        [estudioPiel.id]
      )
    );
    assert(
      guardados.rows[0].bandera === "alterado",
      "UN CULTIVO POSITIVO QUEDA MARCADO: un cualitativo también tiene «fuera de rango»",
      guardados.rows[0]
    );
    assert(
      guardados.rows[2].bandera === "normal",
      "y un KOH negativo queda normal, porque el catálogo dice cuál es el valor normal",
      guardados.rows[2]
    );
    assert(
      guardados.rows[1].bandera === null,
      "la tinción, que es texto libre, NO lleva bandera: eso lo interpreta el médico",
      guardados.rows[1]
    );
    assert(
      cargaPiel.conBandera === 1,
      "y el conteo de «fuera de rango» cuenta el cultivo y nada más",
      cargaPiel.conBandera
    );

    // =================================================================
    console.log("\n=== 3. Lo que no está en el catálogo se agrega desde el modal ===");
    const nuevo = await conAlcanceTenant(tenantId, (db) =>
      agregarAnalito(db, tenantId, medico, {
        nombre: "Malassezia en citología",
        tipoResultado: "cualitativo",
        opciones: ["ausente", "escasa", "moderada", "abundante"],
        valorNormal: "ausente",
        grupo: "citologia",
      })
    );
    assert(
      nuevo.propio && nuevo.codigo === "MALASSEZIA_EN_CITOLOGIA",
      "se crea como analito DE ESTA CLÍNICA, con un código derivado del nombre",
      { codigo: nuevo.codigo, propio: nuevo.propio }
    );
    assert(
      (await conAlcanceTenant(tenantId, (db) => catalogoDeAnalitos(db, tenantId, "Canino"))).some(
        (a) => a.codigo === nuevo.codigo
      ),
      "y aparece en el catálogo de la clínica junto al de la plataforma",
      nuevo.codigo
    );
    const otroTenant = (
      await pool.query<{ id: string }>(
        `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
         VALUES ($1,'activa',$2,'CR') RETURNING id`,
        [`${PREFIJO}-vecina`, `${PREFIJO}-v@probe.test`]
      )
    ).rows[0].id;
    assert(
      !(await conAlcanceTenant(otroTenant, (db) => catalogoDeAnalitos(db, otroTenant))).some(
        (a) => a.codigo === nuevo.codigo
      ),
      "PERO NO EN EL DE LA CLÍNICA DE AL LADO: lo propuso un informe de un laboratorio concreto",
      nuevo.codigo
    );

    // =================================================================
    console.log("\n=== 4. El sinónimo hace que la SEGUNDA lectura reconozca ===");
    const catHto = catalogo.find((a) => a.codigo === "HTO")!;
    const salidaModelo = JSON.stringify({
      reconocidos: [],
      no_reconocidos: [{ etiqueta: "Hematocrito (HCT)", valor: "41.5" }],
      tipo_estudio: "hemograma",
    });
    const sinSinonimo = interpretarLectura(
      salidaModelo,
      await conAlcanceTenant(tenantId, (db) => catalogoParaLectura(db, tenantId))
    );
    assert(
      sinSinonimo.noReconocidos.length === 1 && sinSinonimo.reconocidos.length === 0,
      "la primera vez, «Hematocrito (HCT)» no se reconoce: así se vio el problema",
      sinSinonimo.noReconocidos[0]
    );

    await conAlcanceTenant(tenantId, (db) =>
      asociarSinonimo(db, tenantId, medico, {
        analitoId: catHto.id,
        texto: "Hematocrito (HCT)",
      })
    );
    const conSinonimo = interpretarLectura(
      salidaModelo,
      await conAlcanceTenant(tenantId, (db) => catalogoParaLectura(db, tenantId))
    );
    assert(
      conSinonimo.reconocidos.length === 1 && conSinonimo.reconocidos[0].codigo === "HTO",
      "DESPUÉS DE ASOCIARLO, LA MISMA LECTURA LO RECONOCE: es la única razón de ser de esa acción",
      conSinonimo.reconocidos[0]
    );
    assert(
      conSinonimo.avisos.some((a) => a.includes("sinónimo ya guardado")),
      "y se dice por qué entró, en vez de aparecer sin explicación",
      conSinonimo.avisos
    );

    // =================================================================
    console.log("\n=== 5. El tipo de estudio que no calza se avisa ===");
    assert(
      tipoDiscrepante("Hemograma", "citología de piel") === true,
      "«Hemograma» contra «citología de piel»: discrepa",
      true
    );
    assert(
      tipoDiscrepante("Química sanguínea", "química sanguínea completa") === false,
      "«Química sanguínea» contra «química sanguínea completa»: es lo mismo, no se avisa",
      false
    );
    assert(
      tipoDiscrepante("Hemograma", null) === false,
      "y sin tipo detectado no se avisa: un aviso sin fundamento se aprende a ignorar",
      false
    );

    // =================================================================
    console.log("\n=== 6. La analítica: serie, estado y «empeora» ===");
    //
    // Tres hemogramas con creatinina en 3,0 → 2,0 → 2,5. El rango del
    // catálogo es el del perro. La de 2,0 MEJORA aunque siga alta, y la
    // de 2,5 empeora.
    const refCrea = await pool.query<{ ref_min: string | null; ref_max: string | null }>(
      `SELECT ref_min::text, ref_max::text FROM exp_analitos
        WHERE codigo = 'CREA' AND especie = 'Canino' AND tenant_id IS NULL`
    );
    const valores = [3.0, 2.0, 2.5];
    const estudios: string[] = [];
    for (let i = 0; i < valores.length; i += 1) {
      const e = await conAlcanceTenant(tenantId, (db) =>
        solicitarEstudio(db, tenantId, {
          pacienteId: paciente,
          tipoEstudio: "Química sanguínea",
          personaId: medico,
        })
      );
      estudios.push(e.id);
      await conAlcanceTenant(tenantId, (db) =>
        cargarResultados(db, tenantId, e.id, [
          { analito: "Creatinina", codigo: "CREA", valor: valores[i] },
        ])
      );
      // Las fechas, separadas, para que la serie tenga orden.
      await pool.query(
        `UPDATE exp_estudios_lab SET fecha_resultado = now() - ($2::int || ' days')::interval
          WHERE id = $1`,
        [e.id, (valores.length - i) * 30]
      );
    }

    const analitica = await conAlcanceTenant(tenantId, (db) =>
      seriesDelPaciente(db, tenantId, paciente)
    );
    const crea = analitica.series.find((s) => s.codigo === "CREA");
    assert(
      crea?.mediciones === 3 && crea?.puntos.length === 3,
      "la serie de creatinina trae sus tres mediciones, en una sola llamada",
      { mediciones: crea?.mediciones }
    );
    assert(
      crea?.refMax !== null && crea?.refMax === Number(refCrea.rows[0]?.ref_max),
      "con el rango DEL CATÁLOGO DE SU ESPECIE, no el que declaró cada informe",
      { serie: crea?.refMax, catalogo: refCrea.rows[0]?.ref_max }
    );
    assert(crea?.estado === "alterado", "2,5 sigue estando alta: ALTERADO", crea?.estado);
    assert(
      crea?.empeora === true,
      "y de 2,0 a 2,5 EMPEORA: se alejó del rango",
      { variacion: crea?.variacionPct, empeora: crea?.empeora }
    );

    // La misma serie leída al revés: de 3,0 a 2,0 bajó y MEJORÓ.
    await pool.query(
      `UPDATE exp_estudios_lab SET fecha_resultado = now() - interval '5 days' WHERE id = $1`,
      [estudios[1]]
    );
    const alRevés = await conAlcanceTenant(tenantId, (db) =>
      seriesDelPaciente(db, tenantId, paciente)
    );
    const crea2 = alRevés.series.find((s) => s.codigo === "CREA");
    assert(
      crea2?.ultimo?.valor === 2.0 && crea2?.empeora === false,
      "BAJAR NO ES MALO: de 2,5 a 2,0 sigue alta pero MEJORÓ, y no se marca en rojo",
      { ultimo: crea2?.ultimo?.valor, variacion: crea2?.variacionPct, empeora: crea2?.empeora }
    );

    const cultivo = alRevés.series.find((s) => s.codigo === "CULT_HONGOS");
    assert(
      cultivo?.tipoResultado === "cualitativo" &&
        cultivo?.ultimo?.valorTexto === "positivo" &&
        cultivo?.estado === "alterado",
      "LOS CUALITATIVOS TAMBIÉN ENTRAN en la analítica, con su texto y su estado",
      cultivo?.ultimo
    );
    assert(
      alRevés.series.find((s) => s.codigo === "GRAM")?.variacionPct === null,
      "y un texto libre no tiene variación porcentual: no hay nada que restar",
      alRevés.series.find((s) => s.codigo === "GRAM")?.variacionPct
    );
    assert(
      alRevés.grupos.includes("microbiologia") && alRevés.grupos.includes("quimica"),
      "los grupos salen de los analitos medidos: son las pestañas de la pantalla",
      alRevés.grupos
    );
    assert(
      alRevés.alterados >= 2,
      "y el encabezado sabe cuántos están fuera de rango",
      alRevés.alterados
    );

    // =================================================================
    console.log("\n=== 7. Un estudio SOLO descriptivo se interpreta (§6) ===");

    // ES EL CASO QUE EL §6 NOMBRA Y QUE NO FUNCIONABA: el estudio de
    // piel de la §2 —cultivo, Gram y KOH, ni un número— devolvía «no hay
    // nada que interpretar». Se reusa ese mismo estudio a propósito: es
    // el informe real de una consulta de dermatología.
    let llamadas = 0;
    let prompt = "";
    const modeloFalso = async (p: string) => {
      llamadas++;
      prompt = p;
      return {
        texto:
          "RESUMEN CLÍNICO\nDermatitis con cultivo positivo.\n\nHALLAZGOS RELEVANTES\n" +
          "Microbiológico: cultivo positivo.\n\nDIFERENCIALES A CONSIDERAR\nDermatofitosis.\n\n" +
          "ESTUDIOS COMPLEMENTARIOS SUGERIDOS\nCultivo de control.\n\n" +
          "SEGUIMIENTO PRIORITARIO\nRevisar en 21 días.",
        entrada: 900,
        salida: 240,
        modelo: "modelo-de-prueba",
      };
    };

    const datosPiel = await conAlcanceTenant(tenantId, (db) =>
      datosParaInterpretar(db, tenantId, estudioPiel.id)
    );
    assert(
      datosPiel.analitos.length === 3 && datosPiel.noInterpretados.length === 0,
      "LOS TRES DESCRIPTIVOS VAN AL MODELO: ninguno queda afuera",
      { van: datosPiel.analitos.length, afuera: datosPiel.noInterpretados.length }
    );
    assert(
      datosPiel.analitos.every((a) => a.valor === null && (a.valorTexto ?? "") !== ""),
      "y viajan sin número, con el texto del informe",
      datosPiel.analitos.map((a) => [a.nombre, a.valor, a.valorTexto])
    );

    const interpPiel = await conAlcanceTenant(tenantId, (db) =>
      generarInterpretacion(db, tenantId, estudioPiel.id, medico, modeloFalso)
    );
    assert(
      llamadas === 1,
      "SE INTERPRETA: antes lanzaba «no hay nada que interpretar» sin llamar",
      llamadas
    );
    assert(
      prompt.includes("Cultivo para hongos: positivo (resultado descriptivo, sin rango)") &&
        prompt.includes("Cocos gram positivos") &&
        prompt.includes("KOH"),
      "los tres llegan al prompt, con el texto del laboratorio y sin rango inventado"
    );
    assert(
      prompt.includes("NUNCA lo convirtás en un número"),
      "y el prompt le prohíbe al modelo numerizar un resultado descriptivo"
    );
    const guardadaPiel = await conAlcanceTenant(tenantId, (db) =>
      verInterpretacion(db, tenantId, interpPiel.id)
    );
    assert(
      guardadaPiel !== null && guardadaPiel.revisada_en === null,
      "y nace SIN REVISAR, igual que la de un hemograma",
      guardadaPiel?.revisada_en
    );

    // =================================================================
    console.log("\n=== 8. Lectura del archivo YA ADJUNTO (§1) ===");

    // ES EL CAMINO DE LA PANTALLA, no una copia de su consulta: la ruta
    // `POST /laboratorio/:id/leer-adjunto` llama a esta misma función.
    //
    // Con un CSV a propósito: el CSV no pasa por el modelo —son dos
    // columnas— y así la prueba ejerce el camino completo (buscar el
    // adjunto, bajarlo del almacenamiento, reconocer contra el catálogo)
    // sin pagar una llamada ni depender de una salida no determinista.
    const estudioAdjunto = await conAlcanceTenant(tenantId, (db) =>
      solicitarEstudio(db, tenantId, {
        pacienteId: paciente,
        tipoEstudio: "Hemograma",
        personaId: medico,
      })
    );

    let sinAdjunto = false;
    try {
      await conAlcanceTenant(tenantId, (db) =>
        leerInformeAdjunto(db, tenantId, estudioAdjunto.id, async () => {
          throw new Error("no se debe llamar al modelo");
        })
      );
    } catch (e) {
      sinAdjunto = e instanceof SinInformeAdjunto;
    }
    assert(
      sinAdjunto,
      "sin archivo adjunto lo dice, y no es un error del sistema",
      sinAdjunto
    );

    const claveCsv = `probe/${PREFIJO}-informe.csv`;
    await almacenamientoPrivado.guardar(
      claveCsv,
      // DOS COLUMNAS, que es lo que el lector de CSV promete leer: el
      // rango lo pone el catálogo por especie.
      Buffer.from(
        "analito,valor\nHematocrito,38.5\nCultivo para hongos,positivo\n",
        "utf8"
      ),
      "text/csv"
    );
    await conAlcanceTenant(tenantId, (db) =>
      db.query(
        // `archivos` NO tiene tenant_id: su tenant sale del caso, del
        // paciente o de la conversacion a la que cuelga, y la RLS pasa
        // por ahi. `estudio_lab_id` SOLO no alcanza —la politica no lo
        // contempla—, y por eso va tambien `paciente_id`: es lo mismo
        // que escribe la ruta real de subida (`pacienteDelEstudio`).
        `INSERT INTO archivos (estudio_lab_id, paciente_id, nombre_archivo, url, tipo,
                               tamano_bytes, subido_por_persona_id)
         VALUES ($1,$2,'informe-del-laboratorio.csv',$3,'documento',120,$4)`,
        [estudioAdjunto.id, paciente, `/uploads/${claveCsv}`, medico]
      )
    );

    const leido = await conAlcanceTenant(tenantId, (db) =>
      leerInformeAdjunto(db, tenantId, estudioAdjunto.id, async () => {
        throw new Error("un CSV no necesita modelo");
      })
    );
    assert(
      leido.archivo === "informe-del-laboratorio.csv",
      "LEE EL ARCHIVO QUE YA ESTABA ADJUNTO, y dice cuál leyó",
      leido.archivo
    );
    assert(
      leido.reconocidos.some((r) => r.codigo === "HTO" && r.valor === 38.5),
      "el numérico se reconoce con su código de catálogo",
      leido.reconocidos.map((r) => [r.codigo, r.valor])
    );
    assert(
      leido.reconocidos.some(
        (r) =>
          r.codigo === "CULT_HONGOS" &&
          r.valor === null &&
          r.valorTexto === "positivo" &&
          r.tipoResultado === "cualitativo"
      ),
      "y el cualitativo también: sin número, con su texto y con su tipo",
      leido.reconocidos.map((r) => [r.codigo, r.valor, r.valorTexto, r.tipoResultado])
    );
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones.`);
  process.exit(ok ? 0 : 1);
}

/** El catálogo con la forma que usa la lectura (códigos, tipos y sinónimos). */
async function catalogoParaLectura(db: Parameters<typeof catalogoDeAnalitos>[0], tenantId: string) {
  const { catalogoDeAnalitos: paraLectura } = await import("../expediente/labLectura");
  return paraLectura(db, "Canino", tenantId);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
