import { PoolClient } from "pg";
import { claveDeOrigen } from "./lectores";
import { normalizarItem } from "./etapa2";
import { laboratorioDelItem, tipoDeEstudio } from "./etapa2Clinico";

// ---------------------------------------------------------------------
// ESCRIBIR UN ESTUDIO IMPORTADO — punto 16 de la cola
//
// ---------------------------------------------------------------------
// POR QUÉ ESTO ES UN ARCHIVO Y NO DOS INSERT
// ---------------------------------------------------------------------
//
// El estudio importado se escribe desde dos lados:
//
//   · la CARGA (`etapa2Clinico.cargarEstudios`), cuando el cliente tiene
//     una sola mascota y no hay nada que preguntar;
//   · la PANTALLA («Estudios de laboratorio por asignar»), cuando la
//     muestra podía ser de cualquiera de sus tres mascotas y una persona
//     eligió.
//
// Son el mismo hecho. Si fueran dos `INSERT`, el día que cambie el
// `origen_id` —la clave que impide que una reejecución del guion
// duplique el estudio— o la observación que explica por qué no hay
// valores, los dos caminos se separarían y la divergencia no rompería
// nada visible. Es el mismo motivo por el que `escribirAplicacion` se
// partió en el punto 4 de esta misma cola.
//
// ---------------------------------------------------------------------
// LO QUE EL ESTUDIO IMPORTADO NO TIENE
// ---------------------------------------------------------------------
//
// **No tiene valores.** Digital Vet exporta que el estudio se hizo y, a
// veces, la conclusión que el médico escribió ese día en la consulta;
// los números nunca estuvieron. La observación lo dice con esas
// palabras: quien abra el estudio tiene que entender que no se
// perdieron.
// ---------------------------------------------------------------------

export interface EstudioImportado {
  pacienteId: string;
  /** El nombre del ítem como lo vendió la clínica. */
  item: string;
  /** La fecha de la venta, que es la del estudio. AAAA-MM-DD. */
  fecha: string;
  /** El número de documento del sistema anterior, si lo hay. */
  documento?: string | null;
  /** La conclusión que el médico escribió ese día, si la escribió. */
  conclusion?: string | null;
  /**
   * La atención de ese paciente ese día. Si no se pasa, se busca: la
   * carga ya la tiene en un mapa y la pantalla no, y el estudio tiene
   * que colgar de la atención en los dos casos —es donde el médico lo
   * busca—.
   */
  atencionId?: string | null;
}

export interface EstudioEscrito {
  estudioId: string | null;
  tipo: string;
  /** La atención a la que quedó colgado, si había una ese día. */
  atencionId: string | null;
}

export async function escribirEstudioImportado(
  db: PoolClient,
  tenantId: string,
  d: EstudioImportado
): Promise<EstudioEscrito> {
  const tipo = tipoDeEstudio(d.item);

  let atencionId = d.atencionId ?? null;
  if (atencionId === null) {
    const a = await db.query<{ id: string }>(
      `SELECT id FROM atenciones
        WHERE tenant_id = $1 AND paciente_id = $2 AND creado_en::date = $3::date
        ORDER BY creado_en
        LIMIT 1`,
      [tenantId, d.pacienteId, d.fecha]
    );
    atencionId = a.rows[0]?.id ?? null;
  }

  const observaciones = [
    "Importado de Digital Vet, sin valores.",
    // EL NOMBRE COMPLETO ACÁ, porque `tipo_estudio` es varchar(40) y los
    // nombres reales se pasan: «Heces Completo: Directo, Flotación, Gram
    // y Sangre Oculta».
    tipo !== d.item.trim() ? `Como venía: «${d.item}».` : null,
    d.conclusion ? `Conclusión del médico: ${d.conclusion}` : null,
  ]
    .filter(Boolean)
    .join(" ");

  const escrito = await db.query<{ id: string }>(
    `INSERT INTO exp_estudios_lab
       (tenant_id, paciente_id, atencion_id, tipo_estudio, estado, es_externo, laboratorio,
        fecha_solicitud, fecha_resultado, observaciones, creado_en,
        origen_sistema, origen_id, importado_en, confianza)
     VALUES ($1,$2,$3,$4,'resultado_recibido',true,$5,
             $6::date, $6::date, $7, $6::date::timestamptz,
             'digital_vet',$8,now(),$9)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [
      tenantId,
      d.pacienteId,
      atencionId,
      tipo,
      laboratorioDelItem(d.item),
      d.fecha,
      observaciones,
      // LA MISMA CLAVE DE ORIGEN QUE LA CARGA, para que una reejecución
      // del guion reconozca este estudio y no lo escriba de nuevo.
      claveDeOrigen(d.documento || d.fecha, normalizarItem(d.item)),
      d.conclusion ? "confirmada" : "probable",
    ]
  );

  return { estudioId: escrito.rows[0]?.id ?? null, tipo, atencionId };
}
