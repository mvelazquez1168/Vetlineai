import { PoolClient } from "pg";
import { diasSinImportar } from "./migracion/ventasDiarias";

// ---------------------------------------------------------------------
// LOS AVISOS QUE EL SISTEMA DEDUCE DE SU PROPIO ESTADO — punto 7, 16/12
// ---------------------------------------------------------------------
//
// EL DEFECTO QUE ESTO CIERRA: «los días que faltan por importar» se
// calculaban bien desde el 8 de diciembre y **solo se veían entrando a la
// pantalla de importar**. Es decir: el aviso lo veía quien ya se había
// acordado de ir a mirar. Medicavet pasó del 1 al 6 de diciembre sin
// importar y nadie se enteró hasta que alguien abrió esa pantalla.
//
// ---------------------------------------------------------------------
// POR QUÉ SE DEDUCEN EN CADA LECTURA Y NO SE GUARDAN COMO NOTIFICACIÓN
// ---------------------------------------------------------------------
//
// Un aviso derivado del estado **deja de ser cierto solo**: el día que
// Fiorela importe el 15 de diciembre, el aviso de «falta el 15» tiene que
// desaparecer sin que nadie lo marque como leído. Si se escribiera una
// fila en `notificaciones`, quedaría ahí hasta que alguien la borrara, y
// la campana estaría mostrando un problema ya resuelto —que es peor que
// no mostrarlo, porque enseña a ignorar la campana—.
//
// Por eso no viven en `notificaciones` y por eso no se marcan como
// leídos: no son mensajes, son el estado.
//
// ---------------------------------------------------------------------
// CADA AVISO LLEVA A DÓNDE SE RESUELVE
// ---------------------------------------------------------------------
//
// Un aviso sin adónde ir es un reproche. El `a` de cada uno es la
// pantalla donde la tarea se hace, no una lista donde volver a buscarla.
// ---------------------------------------------------------------------

export interface AvisoDelSistema {
  /** Estable, para que la pantalla no reordene al refrescar. */
  clave: string;
  gravedad: "aviso" | "urgente";
  titulo: string;
  detalle: string;
  /** La pantalla donde se resuelve. */
  a: string;
  etiquetaEnlace: string;
}

/**
 * A partir de cuántos días sin importar deja de ser un aviso y pasa a ser
 * urgente.
 *
 * TRES, y no es arbitrario: la importación es diaria, así que uno o dos
 * días es «se atrasó» y tres ya es «se dejó de hacer». Con el umbral en
 * uno, la clínica vería rojo cada lunes por el domingo.
 */
const DIAS_PARA_URGENTE = 3;

export async function avisosDelSistema(
  db: PoolClient,
  tenantId: string,
  /**
   * Los permisos de quien pregunta.
   *
   * Se reciben en vez de leerse de la petición: así esta función es
   * probable sin montar un servidor, que es lo que permite que su
   * verificador compruebe el filtro por permiso de verdad.
   */
  permisos: Set<string>
): Promise<AvisoDelSistema[]> {
  const avisos: AvisoDelSistema[] = [];

  // ---------------------------------------------------------------
  // DÍAS SIN IMPORTAR DE DIGITAL VET
  // ---------------------------------------------------------------
  //
  // SOLO A QUIEN PUEDE RESOLVERLO. `caja.ver` es el mismo permiso que
  // pide la pantalla de importar: avisarle a quien después recibe un 403
  // al tocar el enlace sería mandarlo a una puerta cerrada.
  if (permisos.has("caja.ver")) {
    const faltan = await diasSinImportar(db, tenantId, 30);
    if (faltan.length > 0) {
      // LOS TRES MÁS RECIENTES EN EL TEXTO, no los treinta: el aviso
      // tiene que caber en una línea de la campana. El total va aparte
      // para que no parezca que son solo tres.
      const primeros = faltan.slice(0, 3).join(", ");
      avisos.push({
        clave: "ventas-sin-importar",
        gravedad: faltan.length >= DIAS_PARA_URGENTE ? "urgente" : "aviso",
        titulo:
          faltan.length === 1
            ? "Falta un día por importar de Digital Vet"
            : `Faltan ${faltan.length} días por importar de Digital Vet`,
        detalle:
          faltan.length <= 3
            ? `Sin importar: ${primeros}.`
            : `Los más recientes: ${primeros}, y ${faltan.length - 3} más.`,
        a: "/admin/importar-ventas",
        etiquetaEnlace: "Importar ahora",
      });
    }
  }

  return avisos;
}
