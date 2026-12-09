// Verificador: EL CIERRE DEL ASESOR — prompt del 2026-12-02.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_asesor_cierre.ts
//
// SIN `--transpile-only`: con él se tapan los errores de tipo.
//
// ---------------------------------------------------------------------
// QUÉ CUBRE Y POR QUÉ CADA COSA
// ---------------------------------------------------------------------
//
// Son los cinco puntos de la §Verificación del prompt, y cada uno nació
// de algo que se vio en el navegador el 2 de diciembre:
//
//   1. La lista desplegada no queda vacía en NINGUNA ruta del menú.
//   2. Inicio tiene preguntas propias.
//   3. «¿Qué estoy viendo aquí?» en Inicio da la explicación escrita.
//   4. En una pantalla sin explicación pasa al modelo, y sin crédito da
//      el mensaje con su motivo.
//   5. Ninguna respuesta contiene una ruta cruda.
//
// LA CLÍNICA DE ESTA PRUEBA NACE SIN CRÉDITO A PROPÓSITO (no tiene
// suscripción con saldo): así el punto 4 se puede comprobar de verdad,
// sin gastarle crédito a una clínica real ni depender de que el modelo
// conteste. El camino con modelo queda cubierto por el código que se
// ejecuta hasta la compuerta, que es donde se decide.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { ContextoAsesor } from "../asesor/herramientas";
import {
  listasVacias,
  periodoDesdeParametros,
  preguntas,
  PREGUNTA_GENERAL,
  preguntasDeLaPantalla,
  responderPantalla,
} from "../asesor/asesor";
import { EXPLICACIONES, explicacionesDePantalla } from "../asesor/explicaciones";
import { PANTALLA, nombreDePantalla, normalizarRuta } from "../pantallas";
import { MINIMO_PARA_MEDIR_RETENCION } from "../metricas/saludNegocio";

const PREFIJO = "probe-cierre-asesor";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/** Las rutas del menú, tal como las ve alguien que entra. */
const RUTAS_DEL_MENU = [
  "/inicio",
  "/chat",
  "/agenda/calendario",
  "/agenda/centro-comando",
  "/agenda/lista-espera",
  "/pacientes",
  "/admin/propietarios",
  "/ventas",
  "/crm",
  "/facturacion",
  "/inventario",
  "/finanzas",
  "/finanzas/gestion",
  "/admin/casos",
  "/workspace",
  "/reportes",
  "/admin/iniciativas",
  "/admin/fidelizacion",
  "/reportes/ventas-estacionalidad",
  "/reportes/analisis",
  "/admin/personas",
  "/admin/clinica",
  "/admin/administracion",
  "/admin/plan",
  "/clinic",
];

const PERMISOS_DIRECCION = new Set([
  "asesor.usar",
  "reportes.ver",
  "crm.ver",
  "expediente.ver",
  "cliente.ver",
  "agenda.ver",
  "caja.ver",
  "inventario.ver",
  "finanzas.ver",
  "finanzas.resultados.ver",
  "finanzas.rentabilidad.ver",
  "finanzas.simulador.usar",
  "ventas.analisis_ver",
  "fidelizacion.ver_tablero",
]);

async function limpiar() {
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_asesor_cierre");
  await limpiar();

  // ===================================================================
  console.log("\n1. El nombre legible: nunca una ruta cruda");
  // ===================================================================
  assert(nombreDePantalla("/inicio") === "Inicio", "«/inicio» es «Inicio»", nombreDePantalla("/inicio"));
  assert(
    nombreDePantalla("/reportes/ventas-estacionalidad", "Tendencia") ===
      "Ventas y estacionalidad › Tendencia",
    "la pestaña se agrega con «›»"
  );
  // UNA RUTA QUE NO ESTÁ EN NINGÚN CATÁLOGO tampoco sale cruda: es el
  // caso que importa, porque el catálogo siempre va a ir un paso atrás
  // de las pantallas nuevas.
  const inventada = nombreDePantalla("/una/pantalla-que-no-existe");
  assert(
    !inventada.includes("/"),
    "una ruta desconocida igual se nombra sin barras",
    inventada
  );
  assert(
    RUTAS_DEL_MENU.every((r) => !nombreDePantalla(r).includes("/")),
    "ninguna ruta del menú se nombra con su dirección",
    RUTAS_DEL_MENU.filter((r) => nombreDePantalla(r).includes("/"))
  );
  assert(
    normalizarRuta("/pacientes/9f3b2c1a-0000-4000-8000-000000000001") === "/pacientes/:id",
    "el id de la ficha se normaliza",
    normalizarRuta("/pacientes/9f3b2c1a-0000-4000-8000-000000000001")
  );

  // ===================================================================
  console.log("\n2. Inicio tiene explicación escrita, sección por sección");
  // ===================================================================
  const deInicio = explicacionesDePantalla(PANTALLA.inicio);
  assert(deInicio.length >= 10, "Inicio tiene al menos diez secciones escritas", deInicio.length);
  for (const clave of [
    "inicio.citas_de_hoy",
    "inicio.sala_de_espera",
    "inicio.cobrado_hoy",
    "inicio.vacunas_por_vencer",
    "inicio.en_la_clinica",
    "inicio.resumen_manana",
    "inicio.inventario",
  ]) {
    assert(
      deInicio.some((e) => e.clave === clave),
      `· ${clave}`
    );
  }
  // Y LA FICHA DEL PACIENTE SE ENCUENTRA CON UN ID ADENTRO.
  assert(
    explicacionesDePantalla("/pacientes/9f3b2c1a-0000-4000-8000-000000000001").length >= 2,
    "la ficha de un paciente encuentra sus secciones con el id real",
    explicacionesDePantalla("/pacientes/9f3b2c1a-0000-4000-8000-000000000001").length
  );

  // ===================================================================
  console.log("\n3. El período «dia», que es lo que promete «¿Cómo va la clínica hoy?»");
  // ===================================================================
  const dia = periodoDesdeParametros({ periodo: "dia" }, "2026-06-15");
  assert(
    dia.desde === "2026-06-15" && dia.hasta === "2026-06-15",
    "«dia» es un solo día",
    dia
  );
  const mes = periodoDesdeParametros({ periodo: "mes" }, "2026-06-15");
  assert(mes.desde === "2026-06-01", "y «mes» sigue siendo el mes", mes);

  // ===================================================================
  console.log("\n4. Las listas vacías se le nombran al modelo (regla 11)");
  // ===================================================================
  const vacias = listasVacias([
    {
      herramienta: "salud_del_negocio",
      titulo: "Salud del negocio",
      lectura: "0 cliente(s) sin actividad en 12 meses.",
      datos: { filas: [{ anio: 2026 }], perdidos: { cantidad: 0, umbralMeses: 12 } },
      supuestos: [],
      pantalla: null,
    },
    {
      herramienta: "clientes_en_riesgo",
      titulo: "Clientes en riesgo",
      lectura: "Ninguno.",
      datos: [],
      supuestos: [],
      pantalla: null,
    },
  ]);
  assert(
    vacias.some((v) => v.includes("perdidos.cantidad")),
    "un contador en cero adentro de los datos se detecta",
    vacias
  );
  assert(
    vacias.some((v) => v.includes("Clientes en riesgo")),
    "y un diagnóstico sin filas también"
  );
  // Y NO GRITA CUANDO HAY DATOS: una advertencia que aparece siempre es
  // una advertencia que el modelo aprende a ignorar.
  assert(
    listasVacias([
      {
        herramienta: "x",
        titulo: "Con datos",
        lectura: "",
        datos: [{ a: 1 }],
        supuestos: [],
        pantalla: null,
      },
    ]).length === 0,
    "con filas y sin ceros, no se reporta nada vacío"
  );

  assert(
    MINIMO_PARA_MEDIR_RETENCION >= 5,
    "la retención pide un mínimo de clientes en el año base",
    MINIMO_PARA_MEDIR_RETENCION
  );

  // ===================================================================
  // Lo que necesita base de datos
  // ===================================================================
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const modulo of ["expediente", "ventas", "inventario", "finanzas", "crm"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, modulo]
    );
  }

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      const personaId = (
        await db.query<{ id: string }>(
          `INSERT INTO personas (tenant_id, nombre, email, es_medico, es_admin_clinica, colegiatura, password_hash)
           VALUES ($1,'Dra. de la Dirección',$2,true,true,'VET-CIERRE','x') RETURNING id`,
          [tenantId, `${PREFIJO}-medica@probe.test`]
        )
      ).rows[0].id;
      const ctx: ContextoAsesor = {
        tenantId,
        personaId,
        permisos: PERMISOS_DIRECCION,
        zonaHoraria: "America/Costa_Rica",
      };

      console.log("\n5. Las preguntas que cada explicación ofrece «para seguir» existen");
      // UN CÓDIGO MAL ESCRITO ACÁ NO FALLA RUIDOSAMENTE:
      // `siguientesDeCodigos` busca el código en el catálogo y, si no
      // está, simplemente no lo agrega. La respuesta sale con una
      // pregunta menos —o con ninguna— y nadie se entera.
      const codigosDelCatalogo = new Set((await preguntas(db, ctx)).map((x) => x.codigo));
      const fantasma = EXPLICACIONES.flatMap((e) =>
        e.siguientes.filter((c) => !codigosDelCatalogo.has(c)).map((c) => `${e.clave} → ${c}`)
      );
      assert(
        fantasma.length === 0,
        `los códigos que ofrecen las ${EXPLICACIONES.length} explicaciones existen en el catálogo`,
        fantasma
      );

      console.log("\n5 bis. Inicio tiene preguntas propias en el catálogo");
      const deInicioPreg = await preguntasDeLaPantalla(db, ctx, "/inicio");
      assert(deInicioPreg.length >= 3, "Inicio ofrece al menos tres", deInicioPreg.length);
      // SIN LA GENERAL, que va primera en CUALQUIER pantalla y tiene
      // contexto nulo a proposito: «¿Como esta mi clinica hoy?» no
      // depende de donde este parado quien pregunta. Es la misma
      // decision que rompio la asercion equivalente de
      // verificar_asesor_contextual, y por eso se excluye igual: lo que
      // se quiere comprobar es que Inicio no HEREDE preguntas de otra
      // pantalla, no que la general no exista.
      assert(
        deInicioPreg
          .filter((p) => p.codigo !== PREGUNTA_GENERAL)
          .every((p) => p.contexto === "/inicio"),
        "y todas son suyas, no heredadas",
        deInicioPreg.map((p) => `${p.codigo} (${p.contexto})`)
      );

      console.log("\n6. La lista desplegada no queda vacía en ninguna ruta del menú");
      // EL RESPALDO DEL PANEL ES: las de la pantalla, las favoritas, las
      // recientes y la principal de cada categoría. Acá se comprueba lo
      // que el backend aporta a ese respaldo: que el catálogo visible
      // nunca esté vacío y que cada ruta del menú tenga de dónde sacar
      // al menos una. Lo que arma la lista final es `PanelAsesor`.
      const catalogo = await preguntas(db, ctx);
      assert(catalogo.length > 0, "el catálogo visible no está vacío", catalogo.length);
      const sinNada: string[] = [];
      for (const ruta of RUTAS_DEL_MENU) {
        const propias = await preguntasDeLaPantalla(db, ctx, ruta);
        // La lista del panel nunca queda vacía porque el respaldo es el
        // catálogo entero; lo que acá se reporta es cuántas rutas
        // dependen SOLO del respaldo, que es un dato del informe.
        if (propias.length === 0) sinNada.push(ruta);
      }
      console.log(
        `       ${RUTAS_DEL_MENU.length - sinNada.length} de ${RUTAS_DEL_MENU.length} rutas del menú ` +
          `tienen preguntas propias; las demás usan el respaldo: ${sinNada.join(", ") || "ninguna"}`
      );
      assert(
        ["/inicio", "/agenda/calendario", "/pacientes", "/ventas", "/crm", "/inventario", "/finanzas"]
          .every((r) => !sinNada.includes(r)),
        "las siete pantallas de trabajo diario tienen preguntas propias",
        sinNada
      );

      console.log("\n7. «¿Qué estoy viendo aquí?» en Inicio: la explicación escrita");
      const rInicio = await responderPantalla(db, ctx, { ruta: "/inicio" });
      assert(rInicio.respondio, "responde", rInicio.motivo);
      assert(
        rInicio.motivo === "explicacion_de_pantalla",
        "con la explicación escrita, no con el respaldo del modelo",
        rInicio.motivo
      );
      assert(
        (rInicio.recorrido?.length ?? 0) >= 5,
        "y recorre las secciones de Inicio",
        rInicio.recorrido?.length
      );
      assert(
        rInicio.hallazgo.includes("Inicio") && !rInicio.hallazgo.includes("/inicio"),
        "la respuesta dice «Inicio», no «/inicio»",
        rInicio.hallazgo
      );
      assert(
        rInicio.siguientes.length > 0,
        "y ofrece preguntas para seguir",
        rInicio.siguientes.map((s) => s.codigo)
      );

      console.log("\n8. Una pantalla sin explicación escrita: el respaldo, con su motivo");
      // ESTA CLÍNICA NO TIENE CRÉDITO (no hay suscripción con saldo), así
      // que acá se ve el camino «sin crédito»: se dice por qué y se
      // ofrecen las preguntas, que es lo que pide el prompt.
      const rSin = await responderPantalla(db, ctx, { ruta: "/admin/personas" });
      assert(
        rSin.motivo === "sin_credito" || rSin.motivo === "sin_modelo",
        "sin crédito o sin modelo, lo dice",
        rSin.motivo
      );
      assert(
        rSin.hallazgo.includes("Personas") && !rSin.hallazgo.includes("/admin"),
        "y nombra la pantalla, no la ruta",
        rSin.hallazgo
      );
      assert(rSin.recorrido?.length === 0, "sin secciones escritas, no inventa un recorrido");

      console.log("\n9. Ninguna respuesta lleva una ruta cruda");
      const barras: string[] = [];
      for (const ruta of RUTAS_DEL_MENU) {
        const r = await responderPantalla(db, ctx, { ruta });
        const texto = `${r.hallazgo} ${r.porQue ?? ""}`;
        if (/(^|\s)\/[a-z]/.test(texto)) barras.push(`${ruta}: ${texto.slice(0, 90)}`);
      }
      assert(
        barras.length === 0,
        `las ${RUTAS_DEL_MENU.length} respuestas de «¿qué estoy viendo?» salen sin rutas crudas`,
        barras
      );
    });
  } finally {
    await limpiar();
  }

  console.log("\n" + "-".repeat(72));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
