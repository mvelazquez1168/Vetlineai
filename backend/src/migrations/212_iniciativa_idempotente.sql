-- ---------------------------------------------------------------------
-- 212 — UNA SOLA INICIATIVA POR RESPUESTA Y ACCION
--
-- Miguel apreto el boton de accion de una respuesta del asesor TRES
-- VECES —porque no pasaba nada visible— y quedaron tres iniciativas
-- identicas: misma pregunta, misma campaña, 23 clientes.
--
-- LA PANTALLA SE ARREGLA APARTE (el boton se deshabilita y dice
-- «Creando…»), y no alcanza: dos pestañas, un doble clic rapido o una
-- respuesta lenta vuelven a producirlo. Lo que impide el duplicado de
-- verdad es un indice.
--
-- LA CLAVE ES LA RESPUESTA MAS LA ACCION. `mensaje_id` identifica la
-- respuesta del asesor; dos acciones distintas sobre la misma respuesta
-- —una campaña y una orden de compra— son dos cosas legitimas. El
-- indice es PARCIAL porque `mensaje_id` es opcional: una iniciativa
-- creada sin respuesta de por medio no tiene con que deduplicarse.
--
-- ---------------------------------------------------------------------
-- POR QUE SE CREA CONDICIONALMENTE
-- ---------------------------------------------------------------------
--
-- Las tres iniciativas duplicadas YA EXISTEN, y Miguel pidio
-- explicitamente que no se toquen por script: las cancela el mismo. Con
-- ellas presentes, `CREATE UNIQUE INDEX` falla y la migracion entera no
-- pasa.
--
-- Asi que se intenta, y si hay duplicados se avisa en el log y se sigue.
-- El dia que no queden, la proxima corrida lo crea. Mientras tanto, la
-- deduplicacion la hace el codigo —`crearIniciativa` busca antes de
-- insertar—, que cubre el caso real del doble clic pero no dos
-- transacciones simultaneas. Eso queda dicho en vez de suponerlo.
-- ---------------------------------------------------------------------

DO $$
DECLARE
  duplicados INTEGER;
BEGIN
  SELECT count(*) INTO duplicados FROM (
    SELECT tenant_id, mensaje_id, accion
      FROM iniciativas
     WHERE mensaje_id IS NOT NULL
     GROUP BY 1, 2, 3
    HAVING count(*) > 1
  ) d;

  IF duplicados > 0 THEN
    RAISE WARNING
      'No se creo el indice unico de iniciativas: hay % grupo(s) duplicado(s) por respuesta y accion. Cancele las sobrantes y vuelva a correr las migraciones.',
      duplicados;
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS iniciativas_una_por_respuesta_y_accion
      ON iniciativas (tenant_id, mensaje_id, accion)
      WHERE mensaje_id IS NOT NULL;
  END IF;
END $$;
