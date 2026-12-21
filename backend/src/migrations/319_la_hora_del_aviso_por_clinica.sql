-- =====================================================================
-- Migración 319 — a qué hora salen los avisos, por clínica
-- =====================================================================
--
-- Punto 8 de la cola del 16/12 (el 4e). La hora estaba escrita en el
-- código —`HORA_DE_SALIDA = 10` en `notificaciones.job.ts`— y era la
-- misma para todas las clínicas. Medicavet quiere las 10:00; otra clínica
-- que abra a las 07:00 va a querer otra, y hoy la única forma de
-- cambiarla es desplegar.
--
-- ---------------------------------------------------------------------
-- POR QUÉ ESTO OBLIGA A QUE EL TRABAJO CORRA CADA HORA
-- ---------------------------------------------------------------------
--
-- Un solo `cron` no puede dispararse a horas distintas para clínicas
-- distintas. Así que el trabajo pasa a correr **cada hora** y cada
-- clínica actúa solo cuando su hora local coincide con la suya. Es la
-- única forma honesta: la alternativa —un cron por clínica— serían N
-- relojes para lo mismo, que es justo lo que este código evitó dos veces
-- (ver el bloque de `procesarEncolados`).
--
-- Y CORRER CADA HORA NO MANDA NADA DE MÁS: el antirrepetido por dueño, el
-- tope de uno cada 7 días y el `ON CONFLICT` de cada disparador siguen
-- ahí. Lo que cambia es cuándo se mira, no cuántas veces se escribe.
-- ---------------------------------------------------------------------

INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, minimo, maximo, modulo, orden)
VALUES
  (
    'recordatorios.hora_de_salida',
    'A qué hora salen los avisos a los clientes',
    'La hora local de la clínica a la que se mandan los recordatorios del día: vacunas por vencer, desparasitaciones, confirmaciones y cumpleaños. Tiene que caer dentro de la franja de silencio de la clínica —si no, el aviso se encola y sale más tarde— y conviene que sea en horario de atención, para que quien reciba el correo pueda llamar y le contesten. Con 10 sale a las 10 de la mañana.',
    'numero',
    '10',
    -- EL MÍNIMO NO ES 0 Y EL MÁXIMO NO ES 23 a propósito: un aviso a las
    -- 3 de la mañana no lo lee nadie y además cae fuera de toda franja de
    -- silencio razonable, así que se encolaría igual. Se acota a algo que
    -- pueda funcionar en vez de dejar elegir algo que no.
    '6',
    '20',
    'recordatorios',
    5
  )
ON CONFLICT (clave) DO NOTHING;

COMMENT ON TABLE politicas IS
  'El catálogo de parámetros que una clínica puede cambiar, con su valor de fábrica, su rango y su '
  'explicación en castellano. Lo que la clínica cambia vive en tenant_politicas; esta tabla dice qué '
  'se puede cambiar y entre qué valores. Desde la migración 319 incluye la hora de salida de los '
  'avisos, que hasta entonces estaba escrita en el código y era la misma para todas.';
