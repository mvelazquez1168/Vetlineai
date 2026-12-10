import { useEffect, useState } from "react";
import { Propietario, workspaceApi } from "../lib/workspaceApi";

// ---------------------------------------------------------------------
// BUSCAR UN CLIENTE — una sola vez, para todo el sistema
// ---------------------------------------------------------------------
//
// QUÉ DEFECTO CIERRA
//
// Había cinco copias de este bloque, una en cada pantalla que pide un
// cliente (encargos, cobro, cuenta corriente, paquetes, perfiles de
// facturación), y las cinco terminaban en:
//
//     .catch(() => setClientes([]))
//
// Esa línea convierte **cualquier** falla en «no hay nadie con ese
// nombre». Y había una falla: las cinco llamaban a
// `/facturacion/clientes`, que vive detrás del módulo de facturación, y
// ese módulo está apagado en Medicavet y en la demo hasta que Hacienda
// arranque en enero. Resultado medido el 9 de diciembre: en Medicavet,
// escribir «michael» en Encargos no devolvía nada, aunque hay ocho
// clientes que se llaman así.
//
// Una búsqueda que falla tiene que DECIRLO. Si no, el defecto no se
// puede ver desde la pantalla —solo desde la consola del navegador— y
// quien lo usa concluye que el cliente no está en el sistema.
//
// Por eso este hook devuelve `error` además de `clientes`, y la pantalla
// que lo usa está obligada a tener dónde ponerlo.
// ---------------------------------------------------------------------

export interface BusquedaDeClientes {
  clientes: Propietario[];
  /** El mensaje a mostrar cuando la búsqueda no se pudo hacer. */
  error: string | null;
  /** Mientras se espera al servidor, para no mostrar «no hay nada» antes de tiempo. */
  buscando: boolean;
  /** Para vaciar la lista al elegir uno. */
  limpiar: () => void;
}

/**
 * @param texto lo que la persona escribió, o `null` para no buscar nada
 *   —el modal cerrado, el paciente ya fijo, el paso equivocado del
 *   asistente—. `null` y `""` son distintos a propósito: con `minimo: 0`
 *   la cadena vacía SÍ consulta, y devuelve los primeros diez por
 *   nombre, que es lo que pueblan los pasos de «Nuevo caso» y de la cita
 *   antes de que alguien escriba.
 * @param minimo cuántas letras hacen falta antes de ir al servidor.
 *   Dos por omisión: con una sola, cualquier letra trae media clínica.
 */
export function useBuscarClientes(texto: string | null, minimo = 2): BusquedaDeClientes {
  const [clientes, setClientes] = useState<Propietario[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [buscando, setBuscando] = useState(false);

  useEffect(() => {
    if (texto === null || texto.trim().length < minimo) {
      setClientes([]);
      setError(null);
      setBuscando(false);
      return;
    }
    setBuscando(true);
    // 300 ms: alcanza para que termine de escribir una palabra y no
    // manda una consulta por tecla.
    const t = setTimeout(() => {
      workspaceApi
        .buscarPropietarios(texto!.trim())
        .then((r) => {
          setClientes(r.propietarios);
          setError(null);
        })
        .catch((e: unknown) => {
          setClientes([]);
          setError(
            e instanceof Error && e.message
              ? `No se pudo buscar: ${e.message}`
              : "No se pudo buscar clientes. Intente de nuevo."
          );
        })
        .finally(() => setBuscando(false));
    }, 300);
    // El `clearTimeout` cancela la consulta que no salió. La que ya
    // salió llega y se descarta sola: `texto` cambió, así que este
    // efecto ya corrió de nuevo y el `setClientes` del anterior escribe
    // y es inmediatamente sobrescrito. Es lo que los siete llamadores
    // hacían con una variable `vivo`, pero sin la variable.
    return () => clearTimeout(t);
  }, [texto, minimo]);

  return { clientes, error, buscando, limpiar: () => setClientes([]) };
}

/**
 * Cómo se muestra un cliente en la lista de resultados: el nombre, y
 * debajo lo que lo distingue de otro con el mismo nombre.
 *
 * Está acá y no en cada pantalla porque «MICHAEL ALVAREZ» aparece ocho
 * veces en Medicavet: sin la mascota y el teléfono, elegir es adivinar.
 */
export function detalleDelCliente(c: Propietario): string | null {
  const partes: string[] = [];
  // EL TELÉFONO PRIMERO, que es como lo pidió Miguel y es lo que se usa
  // para confirmar: el que atiende tiene al cliente al teléfono o
  // adelante, y el número es el dato que los dos pueden leer. La
  // mascota va después, y vale cuando hay ocho «MICHAEL ALVAREZ».
  if (c.telefono) partes.push(c.telefono);
  if (c.paciente_coincide) partes.push(c.paciente_coincide);
  else if (c.cantidad_pacientes) {
    partes.push(c.cantidad_pacientes === 1 ? "1 mascota" : `${c.cantidad_pacientes} mascotas`);
  }
  if (c.numero_identificacion) partes.push(c.numero_identificacion);
  return partes.length > 0 ? partes.join(" · ") : null;
}
