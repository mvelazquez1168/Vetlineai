import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// INVITE A UN AMIGO — fase 4, punto 3 (pantalla 18).
//
// ---------------------------------------------------------------------
// ESTE ARCHIVO NO TIENE REGLAS, SOLO LAS MUESTRA
// ---------------------------------------------------------------------
//
// El programa de referidos ya existe entero en `fidelizacion/referidos`:
// el código personal, el beneficio de cada lado, los días para
// calificar, el tope anual y los estados. La pantalla 18 es una vista
// de eso, y nada más.
//
// Por eso acá no se decide NADA: ni cuánto vale el beneficio, ni cuándo
// califica un referido, ni qué pasa si el cliente invita a alguien que
// ya era cliente. Si una de esas reglas cambia en el programa, esta
// pantalla cambia sola. Una copia de la regla acá sería la segunda
// versión del programa, la que nadie se acuerda de actualizar.
// ---------------------------------------------------------------------

export type EstadoDelInvitado = "invitado" | "registrado" | "primera_visita" | "beneficio";

export interface Invitado {
  nombre: string;
  estado: EstadoDelInvitado;
  /** Lo que se le dice al cliente, ya en castellano. */
  etiqueta: string;
  registradoEn: string;
}

export interface Invitacion {
  /** `false` cuando la clínica no tiene el programa encendido. */
  activo: boolean;
  codigo: string | null;
  enlace: string | null;
  /** Qué gana cada uno, dicho por el programa y no por esta pantalla. */
  ganaQuienInvita: string | null;
  ganaElInvitado: string | null;
  /** El texto que la clínica quiere que se comparta, si lo definió. */
  textoParaCompartir: string | null;
  invitados: Invitado[];
  /** Cuántos más puede invitar este año, por el tope del programa. */
  quedanEsteAno: number | null;
}

/**
 * Del estado del referido al estado que ve el cliente.
 *
 * SON CUATRO ESTADOS Y EL PROGRAMA TIENE CINCO. `rechazado` no aparece
 * en esta lista: un referido rechazado —porque ya era cliente, o porque
 * es el mismo contacto— no es asunto del que invitó, y mostrárselo como
 * «rechazado» lo pondría a reclamar algo que no se le debe.
 */
function comoLoVeElCliente(
  estado: string,
  tuvoBeneficio: boolean
): { estado: EstadoDelInvitado; etiqueta: string } | null {
  if (estado === "rechazado") return null;
  // ETIQUETAS CORTAS. Las primeras decían «Se registró, falta su
  // primera visita»: en un teléfono de 390 px esa frase empujaba el
  // nombre del invitado hasta dejarlo en «Marcela Jim…». El nombre es
  // lo que el cliente está buscando en esa lista; el estado se explica
  // en tres palabras.
  if (tuvoBeneficio || estado === "premiado") {
    return { estado: "beneficio", etiqueta: "Beneficio entregado" };
  }
  if (estado === "calificado") {
    return { estado: "primera_visita", etiqueta: "Ya vino" };
  }
  if (estado === "vencido") {
    return { estado: "registrado", etiqueta: "No llegó a tiempo" };
  }
  return { estado: "registrado", etiqueta: "Falta su visita" };
}

export async function invitacionDe(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  baseDeEnlace: string
): Promise<Invitacion> {
  const { configuracion, codigoDe, referidosDe, textoDeBeneficio } = await import(
    "../fidelizacion/referidos"
  );

  const cfg = await configuracion(db, tenantId);
  if (!cfg.activo) {
    return {
      activo: false,
      codigo: null,
      enlace: null,
      ganaQuienInvita: null,
      ganaElInvitado: null,
      textoParaCompartir: null,
      invitados: [],
      quedanEsteAno: null,
    };
  }

  // EL CÓDIGO SE CREA AL MIRARLO. `codigoDe` devuelve el que ya existe o
  // escribe uno estable derivado del id del cliente; no hay un paso
  // previo de «generar mi código» que el cliente tenga que tocar.
  const codigo = await codigoDe(db, tenantId, propietarioId);
  const crudos = await referidosDe(db, tenantId, propietarioId);

  // QUIÉNES YA COBRARON. Se mira `fid_beneficios` y no el estado del
  // referido porque el estado dice «premiado» cuando el beneficio se
  // emitió, y lo que el cliente quiere saber es si ya lo tiene.
  const conBeneficio = await db.query<{ referido_id: string }>(
    `SELECT DISTINCT referido_id FROM fid_beneficios
      WHERE tenant_id = $1 AND propietario_id = $2 AND rol = 'refiere'
        AND referido_id IS NOT NULL`,
    [tenantId, propietarioId]
  );
  const yaCobro = new Set(conBeneficio.rows.map((x) => x.referido_id));

  const invitados: Invitado[] = [];
  for (const r of crudos) {
    const visto = comoLoVeElCliente(r.estado, yaCobro.has(r.id));
    if (!visto) continue;
    invitados.push({
      nombre: r.cliente,
      estado: visto.estado,
      etiqueta: visto.etiqueta,
      registradoEn: r.registradoEn,
    });
  }

  // EL TOPE ES ANUAL Y SE CUENTA SOBRE LOS PREMIADOS, igual que lo
  // cuenta el programa al otorgar. Contar los registrados daría un
  // número más alto y una promesa más chica que la real.
  const esteAno = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM fid_referidos
      WHERE tenant_id = $1 AND quien_refiere_id = $2 AND estado = 'premiado'
        AND registrado_en >= date_trunc('year', current_date)`,
    [tenantId, propietarioId]
  );
  const quedan = Math.max(0, cfg.topeAnual - Number(esteAno.rows[0]?.n ?? 0));

  return {
    activo: true,
    codigo,
    enlace: `${baseDeEnlace.replace(/\/+$/, "")}/invita/${encodeURIComponent(codigo)}`,
    ganaQuienInvita: textoDeBeneficio(cfg.beneficioRefiere),
    ganaElInvitado: textoDeBeneficio(cfg.beneficioReferido),
    textoParaCompartir: cfg.textoParaCompartir,
    invitados,
    quedanEsteAno: quedan,
  };
}
