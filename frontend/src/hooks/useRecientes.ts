import { useCallback, useEffect, useState } from "react";

// ---------------------------------------------------------------------
// Recientes — los últimos pacientes y pantallas que esta persona visitó.
//
// Son lo que la paleta muestra cuando está VACÍA, que es el caso más
// frecuente: se abre con Ctrl+K para volver a algo que se estaba
// mirando, no para buscar algo nuevo.
//
// localStorage y no backend, a propósito: es una preferencia local de
// navegación, no un dato de la clínica. Guardarlo en la base implicaría
// una tabla con escrituras en cada navegación para algo que no se
// comparte entre dispositivos ni le sirve a nadie más. La clave incluye
// el id de usuario para que dos personas que comparten una máquina de
// recepción no se vean los recientes entre sí.
// ---------------------------------------------------------------------

/**
 * Cuántas fichas se recuerdan. Cinco, que es lo que pidió Miguel y lo
 * que cabe sin que la sección le coma el lugar a la navegación.
 */
const MAXIMO = 5;

export interface Reciente {
  /**
   * SOLO FICHAS: un paciente o un cliente.
   *
   * Hasta hoy existía también `"pantalla"`, y era ruido: el menú ya
   * lleva a «Pacientes» y a «Propietarios», así que «Recientes» repetía
   * en su lista las mismas entradas que había tres centímetros más
   * arriba. Lo que el menú no puede ofrecer —y es para lo que esto
   * existe— es el REGISTRO: la mascota que se estaba viendo hace cinco
   * minutos.
   */
  tipo: "paciente" | "propietario";
  /** Ruta a la que volver. */
  a: string;
  titulo: string;
  /** La línea de abajo: el dueño de la mascota, el teléfono del cliente. */
  detalle?: string;
}

function clave(userId: string | null): string {
  return `vetplatform_recientes_${userId ?? "anonimo"}`;
}

function leer(userId: string | null): Reciente[] {
  try {
    const crudo = localStorage.getItem(clave(userId));
    if (!crudo) return [];
    const valor = JSON.parse(crudo);
    if (!Array.isArray(valor)) return [];
    // LO QUE YA ESTABA GUARDADO SE FILTRA AL LEER. En el navegador de
    // quien usó esto antes de hoy hay entradas de tipo `"pantalla"`
    // —«Pacientes», «Propietarios»—, y sin este filtro volverían a
    // aparecer en la lista aunque ya nadie las escriba.
    return (valor as Reciente[]).filter(
      (r) => r && (r.tipo === "paciente" || r.tipo === "propietario") && typeof r.a === "string"
    );
  } catch {
    return [];
  }
}

/**
 * LOS QUE ESTÁN MIRANDO LA LISTA, PARA AVISARLES.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ HACE FALTA
 * ---------------------------------------------------------------------
 *
 * Desde el punto 26 hay DOS lugares que muestran los recientes: la
 * paleta (Ctrl+K) y la barra lateral. Cada `useRecientes` tenía su
 * propio `useState` leído de `localStorage` al montar, así que la ficha
 * de un paciente podía escribir uno nuevo y la barra —montada desde
 * antes— seguía mostrando la lista vieja hasta recargar la página.
 *
 * Dos copias del mismo dato que se desincronizan es el defecto que este
 * repo ya tiene anotado tres veces. Acá se resuelve con un aviso: quien
 * escribe notifica, y todos los que escuchan se actualizan.
 *
 * No se usa el evento `storage` del navegador porque **no se dispara en
 * la pestaña que escribió**, que es justo la que necesita enterarse.
 */
const escuchando = new Set<(lista: Reciente[]) => void>();

export function useRecientes(userId: string | null) {
  const [recientes, setRecientes] = useState<Reciente[]>([]);

  useEffect(() => setRecientes(leer(userId)), [userId]);

  useEffect(() => {
    escuchando.add(setRecientes);
    return () => {
      escuchando.delete(setRecientes);
    };
  }, []);

  /**
   * NADA DE ESTO VA DENTRO DE UN ACTUALIZADOR DE ESTADO.
   *
   * ---------------------------------------------------------------------
   * DEFECTO REAL QUE ESTO CIERRA
   * ---------------------------------------------------------------------
   *
   * Esto vivía dentro de `setRecientes((previos) => …)`, y React corre
   * esa función **en fase de dibujo**. Adentro había dos efectos: una
   * escritura a `localStorage` y el aviso a los otros oyentes, que es
   * llamar al `setState` de OTRO componente mientras se dibuja este.
   *
   * Medido en el navegador el 9 de diciembre, en toda pantalla con la
   * paleta —lo encontré verificando otra cosa—:
   *
   *     Cannot update a component (`AppShell`) while rendering a
   *     different component (`PaletaComandos`).
   *
   * No se veía roto, y ahí está lo peligroso: React puede descartar y
   * volver a correr un actualizador, así que la escritura al disco podía
   * pasar dos veces, y una actualización disparada en dibujo puede
   * perderse. Es de la misma familia que todo lo demás que este repo
   * tiene anotado: un efecto escondido donde solo debía haber un cálculo.
   *
   * La lista verdadera vive en `localStorage`, así que se lee de ahí —no
   * del estado de esta instancia, que puede estar atrasado— y se avisa a
   * TODOS, incluido uno mismo.
   */
  const registrar = useCallback(
    (reciente: Reciente) => {
      // Se deduplica por ruta y el visitado va PRIMERO: volver a algo ya
      // reciente no tiene que crear una segunda entrada ni dejarlo donde
      // estaba.
      const sinRepetir = leer(userId).filter((r) => r.a !== reciente.a);
      const actualizados = [reciente, ...sinRepetir].slice(0, MAXIMO);
      try {
        localStorage.setItem(clave(userId), JSON.stringify(actualizados));
      } catch {
        // Cuota llena o modo privado: los recientes son una comodidad,
        // no se rompe la navegación por esto.
      }
      // TODOS LOS QUE MIRAN LA LISTA SE ENTERAN, este incluido.
      for (const avisar of escuchando) avisar(actualizados);
    },
    [userId]
  );

  return { recientes, registrar };
}
