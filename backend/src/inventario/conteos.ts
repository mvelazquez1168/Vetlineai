import { PoolClient } from "pg";
import { solicitarAjuste, LineaAjuste, ParteInteresada } from "./ajustes";

// ---------------------------------------------------------------------
// CONTEOS FÍSICOS.
//
// Abrir un conteo CONGELA lo que el sistema cree que hay, lote por
// lote. Ese número es el que después se compara con lo contado.
//
// Por qué se congela en vez de leerse al cerrar: entre que alguien
// empieza a contar el estante y termina, la clínica sigue vendiendo. Si
// la comparación se hiciera contra la existencia del momento de cerrar,
// cada venta hecha durante el conteo aparecería como una diferencia y
// el ajuste corregiría algo que no estaba mal.
//
// El conteo NO ajusta solo: al cerrarlo genera un AJUSTE con su motivo,
// que pasa por el mismo umbral de aprobación que cualquier otro. Un
// conteo que mueve stock por su cuenta sería una puerta trasera al
// control que los ajustes existen para dar.
// ---------------------------------------------------------------------

export interface ConteoAbierto {
  id: string;
  lineas: number;
}

/** Por qué se agrupó un conteo parcial. */
export type CriterioGrupo = "linea_negocio" | "categoria" | "controlados";

/**
 * Abre un conteo y toma la foto de la existencia.
 *
 * Tres alcances:
 *   * `total`: todos los lotes de la bodega;
 *   * `grupo`: los de una línea de negocio, una categoría o los
 *     controlados — es el que la clínica usa cuando cuenta por partes
 *     ("hoy, farmacia");
 *   * `ciclico`: por clasificación ABC. Sigue existiendo en el modelo y
 *     la pantalla lo deja deshabilitado con su motivo: la clasificación
 *     se calcula con la rotación y llega con los dashboards.
 *
 * EL GRUPO SE RESUELVE ACÁ, en SQL, y no recibe una lista de ids desde
 * la pantalla: si la pantalla mandara los ids, contaría los productos
 * que tenía cargados —su primera página— y el conteo diría que abarcó
 * la línea entera.
 */
export async function abrirConteo(
  db: PoolClient,
  tenantId: string,
  datos: {
    bodegaId: string;
    tipo: "total" | "ciclico" | "grupo" | "inicial";
    clasificacion?: "A" | "B" | "C";
    creadoPor?: string;
    /** Para el cíclico: qué productos entran. */
    productoIds?: string[];
    /** Para el grupo: por qué se agrupa y con qué valor. */
    grupoCriterio?: CriterioGrupo;
    grupoValor?: string;
    /**
     * Por qué se cuenta. OBLIGATORIO en la toma inicial, donde además
     * queda en el historial: una toma que fija existencias sin decir por
     * qué es la que después nadie puede explicar.
     */
    motivo?: string;
  }
): Promise<ConteoAbierto> {
  // --- LA TOMA INICIAL (punto 24, §2) -------------------------------
  //
  // Es la que fija la existencia de partida de una bodega. Se hace UNA
  // vez —el índice parcial de la migración 255 lo garantiza— y sus
  // diferencias NO son mermas: cierran con el motivo `toma_inicial`.
  if (datos.tipo === "inicial") {
    if (!datos.motivo?.trim()) {
      throw new Error(
        "Una toma inicial tiene que decir por qué se hace: queda en el historial y sus diferencias no son mermas."
      );
    }
    const ya = await db.query<{ id: string; estado: string }>(
      `SELECT id, estado FROM inv_conteos
        WHERE tenant_id = $1 AND bodega_id = $2 AND tipo = 'inicial' AND estado <> 'cancelado'`,
      [tenantId, datos.bodegaId]
    );
    if (ya.rows[0]) {
      throw new Error(
        ya.rows[0].estado === "abierto"
          ? "Esta bodega ya tiene una toma inicial abierta: hay que terminarla o cancelarla."
          : "Esta bodega ya tuvo su toma inicial. La existencia de partida se fija una vez; de acá en adelante se cuenta con las tomas periódicas."
      );
    }
  }

  if (datos.tipo === "ciclico" && (!datos.productoIds || datos.productoIds.length === 0)) {
    throw new Error("Un conteo cíclico tiene que decir qué productos se cuentan.");
  }
  if (datos.tipo === "grupo") {
    if (!datos.grupoCriterio) {
      throw new Error("Un conteo por grupo tiene que decir por qué se agrupa.");
    }
    if (datos.grupoCriterio !== "controlados" && !datos.grupoValor) {
      throw new Error(`Un conteo por ${datos.grupoCriterio} tiene que decir cuál.`);
    }
  }

  const c = await db.query<{ id: string }>(
    `INSERT INTO inv_conteos (tenant_id, bodega_id, tipo, clasificacion, creado_por,
                              grupo_criterio, grupo_valor, motivo)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [
      tenantId,
      datos.bodegaId,
      datos.tipo,
      datos.clasificacion ?? null,
      datos.creadoPor ?? null,
      datos.tipo === "grupo" ? datos.grupoCriterio : null,
      datos.tipo === "grupo" ? datos.grupoValor ?? null : null,
      datos.motivo?.trim() || null,
    ]
  );
  const conteoId = c.rows[0].id;

  const valores: unknown[] = [tenantId, conteoId, datos.bodegaId];
  let filtroProducto = "";
  if (datos.tipo === "ciclico") {
    valores.push(datos.productoIds);
    filtroProducto = `AND l.producto_id = ANY($${valores.length}::uuid[])`;
  } else if (datos.tipo === "grupo") {
    if (datos.grupoCriterio === "controlados") {
      filtroProducto =
        "AND l.producto_id IN (SELECT id FROM inv_productos WHERE es_controlado)";
    } else {
      valores.push(datos.grupoValor);
      const columna = datos.grupoCriterio === "categoria" ? "categoria" : "linea_negocio";
      filtroProducto = `AND l.producto_id IN (SELECT id FROM inv_productos WHERE ${columna} = $${valores.length})`;
    }
  }

  const insertadas = await db.query(
    `INSERT INTO inv_conteo_lineas (tenant_id, conteo_id, producto_id, lote_id, cantidad_sistema)
     SELECT $1, $2, l.producto_id, l.id, l.cantidad
       FROM inv_lotes l
      WHERE l.bodega_id = $3 ${filtroProducto}
     RETURNING id`,
    valores
  );

  return { id: conteoId, lineas: insertadas.rowCount ?? 0 };
}

/**
 * Anota lo contado de una línea, en la presentación en que se contó.
 *
 * La conversión a unidad base se hace acá y no en la pantalla: es la
 * misma razón por la que los movimientos convierten en un solo lugar.
 */
export async function anotarConteo(
  db: PoolClient,
  conteoId: string,
  lineaId: string,
  // QUIEN CONTO, desde la migracion 330. Hace falta para «contados por
  // mi» --dos personas contando estantes distintos al mismo tiempo-- y
  // para poder preguntarle a la persona correcta por una diferencia, en
  // vez de recontar todo.
  datos: { presentacionId?: string; cantidad: string | number; personaId?: string | null }
): Promise<{ cantidadBase: number }> {
  const estado = await db.query<{ estado: string }>(
    `SELECT estado FROM inv_conteos WHERE id = $1`,
    [conteoId]
  );
  if (estado.rows[0]?.estado !== "abierto") {
    throw new Error("El conteo ya no está abierto.");
  }

  const cantidad = Number(String(datos.cantidad).replace(",", "."));
  if (!Number.isFinite(cantidad) || cantidad < 0) {
    throw new Error("La cantidad contada no puede ser negativa ni dejar de ser un número.");
  }

  let factor = 1;
  if (datos.presentacionId) {
    const p = await db.query<{ factor: string }>(
      `SELECT factor FROM inv_presentaciones WHERE id = $1`,
      [datos.presentacionId]
    );
    if (p.rows.length === 0) throw new Error("Esa presentación no existe.");
    factor = Number(p.rows[0].factor);
  }

  const base = cantidad * factor;
  await db.query(
    `UPDATE inv_conteo_lineas
        SET presentacion_id = $2, cantidad_contada_presentacion = $3, cantidad_contada_base = $4,
            contado_por = $6, contado_en = now()
      WHERE id = $1 AND conteo_id = $5`,
    [lineaId, datos.presentacionId ?? null, cantidad, base, conteoId, datos.personaId ?? null]
  );
  return { cantidadBase: base };
}

/**
 * QUIEN CONTÓ NO CIERRA SU PROPIO CONTEO.
 *
 * Es la regla que el permiso no puede dar: `inventario.conteo_cerrar`
 * dice quién tiene la atribución, y esto dice que en este conteo
 * concreto esa persona ya es parte interesada. Un administrador que
 * recorrió el estante queda alcanzado, que es exactamente el punto: si
 * contar y dar por buena la diferencia son el mismo acto de la misma
 * persona, el inventario dice lo que diga quien contó.
 *
 * Qué hacer cuando pasa —y la pantalla lo dice con estas palabras—: que
 * lo cierre otra persona con el permiso. No hay «forzar»: una excepción
 * que se puede saltar con un clic no es un control.
 *
 * La excepción es `ParteInteresada`, compartida con la aprobación del
 * ajuste: es el mismo razonamiento en el otro extremo del recorrido.
 */
export interface ResultadoCierre {
  diferencias: Array<{
    productoId: string;
    loteId: string | null;
    sistema: number;
    contado: number;
    diferencia: number;
  }>;
  ajustePositivoId?: string;
  ajusteNegativoId?: string;
  sinContar: number;
}

/**
 * Cierra el conteo y pide los ajustes que correspondan.
 *
 * Se generan HASTA DOS ajustes y no uno: sobrantes y faltantes son
 * direcciones distintas, y un ajuste tiene una sola. Mezclarlos
 * obligaría a que el ajuste llevara signo por línea, que es
 * exactamente lo que la dirección fija del catálogo viene a evitar.
 *
 * Las líneas SIN contar no se tocan: no contar algo no es decir que
 * hay cero.
 */
export async function cerrarConteo(
  db: PoolClient,
  tenantId: string,
  conteoId: string,
  cerradoPor?: string
): Promise<ResultadoCierre> {
  const c = await db.query<{ estado: string; bodega_id: string; tipo: string }>(
    `SELECT estado, bodega_id, tipo FROM inv_conteos WHERE id = $1`,
    [conteoId]
  );
  if (c.rows.length === 0) throw new Error(`No existe el conteo ${conteoId}.`);
  if (c.rows[0].estado !== "abierto") throw new Error("El conteo ya está cerrado.");

  // LA REGLA, ANTES DE CALCULAR NADA. Se pregunta por `contado_por`
  // —quién anotó cada línea, que la 330 empezó a guardar— y no por quién
  // abrió el conteo: abrirlo es pedir la planilla, no contar.
  if (cerradoPor) {
    const suyas = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n
         FROM inv_conteo_lineas
        WHERE conteo_id = $1 AND contado_por = $2`,
      [conteoId, cerradoPor]
    );
    if (Number(suyas.rows[0].n) > 0) {
      throw new ParteInteresada(
        `Usted contó ${suyas.rows[0].n} ${
          Number(suyas.rows[0].n) === 1 ? "línea" : "líneas"
        } de esta toma física, así que no puede cerrarla ni aprobar su ajuste. Pídale a otra persona con ese permiso que revise las diferencias y la cierre.`
      );
    }
  }

  const lineas = await db.query<{
    producto_id: string;
    lote_id: string | null;
    cantidad_sistema: string;
    cantidad_contada_base: string | null;
  }>(
    `SELECT producto_id, lote_id, cantidad_sistema, cantidad_contada_base
       FROM inv_conteo_lineas WHERE conteo_id = $1`,
    [conteoId]
  );

  const sinContar = lineas.rows.filter((l) => l.cantidad_contada_base === null).length;
  const diferencias = lineas.rows
    .filter((l) => l.cantidad_contada_base !== null)
    .map((l) => ({
      productoId: l.producto_id,
      loteId: l.lote_id,
      sistema: Number(l.cantidad_sistema),
      contado: Number(l.cantidad_contada_base),
      diferencia: Number(l.cantidad_contada_base) - Number(l.cantidad_sistema),
    }))
    .filter((d) => d.diferencia !== 0);

  const aLineaAjuste = (d: (typeof diferencias)[number]): LineaAjuste => ({
    productoId: d.productoId,
    bodegaId: c.rows[0].bodega_id,
    loteId: d.loteId ?? undefined,
    cantidadBase: Math.abs(d.diferencia),
  });

  const sobrantes = diferencias.filter((d) => d.diferencia > 0);
  const faltantes = diferencias.filter((d) => d.diferencia < 0);

  let ajustePositivoId: string | undefined;
  let ajusteNegativoId: string | undefined;

  // EL MOTIVO DEL AJUSTE DISTINGUE LA TOMA INICIAL de las periódicas. Sin
  // esto, la primera toma de Medicavet —cientos de líneas, varias
  // arrancando de existencias negativas por las ventas importadas sin su
  // inventario— aparecería en el reporte de mermas como la peor merma
  // del año.
  const motivoDelAjuste = c.rows[0].tipo === "inicial" ? "toma_inicial" : "diferencia_conteo";

  if (sobrantes.length > 0) {
    const r = await solicitarAjuste(db, tenantId, {
      tipo: "positivo",
      motivo: motivoDelAjuste,
      lineas: sobrantes.map(aLineaAjuste),
      solicitadoPor: cerradoPor,
      conteoId,
    });
    ajustePositivoId = r.id;
  }
  if (faltantes.length > 0) {
    const r = await solicitarAjuste(db, tenantId, {
      tipo: "negativo",
      motivo: motivoDelAjuste,
      lineas: faltantes.map(aLineaAjuste),
      solicitadoPor: cerradoPor,
      conteoId,
    });
    ajusteNegativoId = r.id;
  }

  await db.query(
    `UPDATE inv_conteos SET estado = 'cerrado', cerrado_en = now() WHERE id = $1`,
    [conteoId]
  );

  return { diferencias, ajustePositivoId, ajusteNegativoId, sinContar };
}
