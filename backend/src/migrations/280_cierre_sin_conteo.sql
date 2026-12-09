-- ---------------------------------------------------------------------
-- CERRAR LA CAJA SIN HABER CONTADO, Y QUE SE SEPA — cola C, punto 27
-- ---------------------------------------------------------------------
--
-- Hoy el cierre exige un declarado por medio y moneda, y cualquier
-- diferencia pide justificación. Eso está bien cuando alguien contó.
--
-- ---------------------------------------------------------------------
-- QUÉ PASA CUANDO NADIE CONTÓ
-- ---------------------------------------------------------------------
--
-- Son las siete de la tarde, la clínica cierra y quien atiende la caja
-- tiene que irse. No va a contar: lo que hace es **escribir el esperado
-- en cada línea**, porque es lo único que el sistema acepta sin pedirle
-- una justificación.
--
-- El resultado es un arqueo que dice «contado: ₡143 500, diferencia:
-- 0» cuando nadie abrió la gaveta. El control no se saltó: se falsificó
-- solo, y encima el sistema lo dejó registrado como un conteo correcto.
--
-- Un control que empuja a mentirle es peor que no tenerlo, porque además
-- ensucia el dato.
--
-- ---------------------------------------------------------------------
-- LA DECISIÓN
-- ---------------------------------------------------------------------
--
-- Se puede cerrar SIN CONTAR, declarándolo. El cierre toma el esperado
-- como declarado —no hay otro número— pero la sesión queda marcada, el
-- arqueo no finge una diferencia de cero contada, y el PDF del cierre y
-- el reporte lo dicen.
--
-- NO ES UN PERMISO NUEVO: quien puede cerrar la caja puede cerrarla sin
-- contar. Lo que cambia es que ahora se sabe cuál de las dos cosas hizo,
-- y una clínica que vea diez cierres sin conteo en el mes tiene un
-- problema de operación que antes era invisible.
--
-- UN CONTEO A CIEGAS YA CONFIRMADO GANA. Si la persona contó y selló su
-- conteo, cerrar «sin conteo» no puede borrar eso: el código lo
-- rechaza.
-- ---------------------------------------------------------------------

ALTER TABLE vta_sesiones_caja
  ADD COLUMN IF NOT EXISTS cerrada_sin_conteo BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sin_conteo_motivo TEXT;

COMMENT ON COLUMN vta_sesiones_caja.cerrada_sin_conteo IS
  'La sesión se cerró SIN contar el efectivo: el declarado es el esperado por falta de otro '
  'número, no porque alguien lo haya verificado. Existe para que el arqueo no finja un conteo '
  'que no ocurrió, que es lo que pasaba cuando la única salida era escribir el esperado a mano.';

COMMENT ON COLUMN vta_sesiones_caja.sin_conteo_motivo IS
  'Por qué no se contó, en palabras de quien cerró. Opcional: exigirlo convertiría el aviso '
  'honesto en un trámite, y entonces la gente volvería a fingir el conteo.';

-- Y EN EL ARQUEO, LÍNEA POR LÍNEA. El reporte lee las líneas, no la
-- sesión: sin esto, un reporte de arqueos mostraría «diferencia 0» sin
-- poder distinguir el cierre contado del que no.
ALTER TABLE vta_arqueo_lineas
  ADD COLUMN IF NOT EXISTS sin_conteo BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN vta_arqueo_lineas.sin_conteo IS
  'Esta línea no se contó: su declarado es el esperado. Una diferencia de cero acá no significa '
  'que la caja cuadró.';
