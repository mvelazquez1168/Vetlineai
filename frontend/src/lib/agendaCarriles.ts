// ---------------------------------------------------------------------
// LA VENTANA DE HORAS Y LOS CARRILES DE LA AGENDA — cola C, punto 25.
//
// Dos funciones puras, en su propio archivo y no dentro del componente,
// por un motivo concreto: **los dos defectos que cierran no se pueden
// comprobar mirando la pantalla**. Hacen falta una cita de madrugada y
// dos citas pisadas, y un día cualquiera de la base no las tiene; un
// «lo vi y estaba bien» sobre un día sin esos casos no prueba nada.
//
// Acá se pueden probar con los casos armados a mano
// (`frontend/scripts/verificar_agenda_carriles.mjs`), que es la única
// forma de que no vuelvan.
// ---------------------------------------------------------------------

/** Los minutos del día de un «HH:MM». */
function horaAMinutos(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/**
 * LA VENTANA HABITUAL DE LA GRILLA, que es el PISO y no el límite.
 *
 * ---------------------------------------------------------------------
 * LA CITA DE LAS 00:36 (cola C, punto 25)
 * ---------------------------------------------------------------------
 *
 * Estas dos constantes eran un recorte duro, y eso producía un defecto
 * peor que no mostrar la cita: **la mostraba en la hora equivocada**. El
 * bloque se posicionaba con
 *
 *     top = Math.max(0, (inicio - HORA_INICIO_GRID * 60) * PX_POR_MINUTO)
 *
 * y ese `Math.max(0, …)` pegaba al borde de arriba todo lo anterior a
 * las 07:00. La cita de las 00:36 **se dibujaba como si fuera de las
 * 07:00**. Y lo posterior a las 20:00 se iba fuera del alto del
 * contenedor, que tiene `overflow-hidden`: desaparecía.
 *
 * Esas citas existen y son legítimas: abrir una atención sin cita previa
 * crea su cita con la hora real («Atención sin cita previa»), y el
 * paciente que llega a las once de la noche con una urgencia está
 * adentro. Lo que no puede pasar es que la agenda las ponga en otra
 * hora.
 *
 * Así que la ventana se calcula: arranca en 7 y termina en 20 **salvo
 * que ese día haya algo antes o después**, y entonces se estira hasta
 * cubrirlo. Un día normal se ve igual que antes.
 */
export const HORA_INICIO_HABITUAL = 7;
export const HORA_FIN_HABITUAL = 20;

/**
 * La ventana que hace falta para que TODAS las citas de la grilla se
 * vean en su hora.
 *
 * Exportada porque la prueba la mide, y porque la pantalla de arriba
 * necesita el mismo criterio para su aviso.
 */
export function ventanaDeHoras(citas: Array<{ hora_inicio: string; duracion_minutos: number }>): {
  desde: number;
  hasta: number;
} {
  let desde = HORA_INICIO_HABITUAL;
  let hasta = HORA_FIN_HABITUAL;
  for (const c of citas) {
    const inicio = horaAMinutos(c.hora_inicio.slice(0, 5));
    const fin = inicio + (c.duracion_minutos || 30);
    desde = Math.min(desde, Math.floor(inicio / 60));
    // La hora de cierre es EXCLUSIVA, así que una cita que termina a las
    // 22:05 necesita que la grilla llegue hasta las 23.
    hasta = Math.max(hasta, Math.ceil(fin / 60));
  }
  return { desde, hasta: Math.min(24, hasta) };
}

/**
 * CÓMO SE REPARTEN LAS CITAS QUE SE PISAN.
 *
 * Antes todos los bloques eran `inset-x-1`: ocupaban el ancho entero de
 * la columna, así que **dos citas a la misma hora se tapaban una a la
 * otra** y en pantalla solo se veía la de arriba. Una agenda que esconde
 * una cita es peor que una agenda vacía.
 *
 * Esto agrupa las que se solapan y le da a cada una su carril. Devuelve,
 * por cita, en qué carril va y cuántos carriles tiene su grupo.
 *
 * No intenta ser un algoritmo de calendario completo: el caso real es
 * dos o tres citas pisadas por un sobreturno, y repartirlas en columnas
 * de igual ancho las hace todas visibles y clicables, que es lo que se
 * necesita.
 */
export function carrilesPorSolape(
  citas: Array<{ id: string; hora_inicio: string; duracion_minutos: number }>
): Map<string, { carril: number; de: number }> {
  const ordenadas = [...citas].sort(
    (a, b) => horaAMinutos(a.hora_inicio.slice(0, 5)) - horaAMinutos(b.hora_inicio.slice(0, 5))
  );
  const salida = new Map<string, { carril: number; de: number }>();
  let grupo: Array<{ id: string; desde: number; hasta: number }> = [];

  const cerrarGrupo = () => {
    if (grupo.length === 0) return;
    // Dentro del grupo, cada cita toma el primer carril libre.
    const finDeCarril: number[] = [];
    const asignado = new Map<string, number>();
    for (const c of grupo) {
      let carril = finDeCarril.findIndex((fin) => fin <= c.desde);
      if (carril === -1) {
        carril = finDeCarril.length;
        finDeCarril.push(c.hasta);
      } else {
        finDeCarril[carril] = c.hasta;
      }
      asignado.set(c.id, carril);
    }
    for (const c of grupo) {
      salida.set(c.id, { carril: asignado.get(c.id) ?? 0, de: finDeCarril.length });
    }
    grupo = [];
  };

  let finDelGrupo = -1;
  for (const c of ordenadas) {
    const desde = horaAMinutos(c.hora_inicio.slice(0, 5));
    const hasta = desde + (c.duracion_minutos || 30);
    // UN GRUPO TERMINA cuando la cita siguiente empieza después de que
    // terminó TODO lo anterior: ahí ya no hay nada que repartir.
    if (grupo.length > 0 && desde >= finDelGrupo) cerrarGrupo();
    grupo.push({ id: c.id, desde, hasta });
    finDelGrupo = grupo.length === 1 ? hasta : Math.max(finDelGrupo, hasta);
  }
  cerrarGrupo();
  return salida;
}
