-- ---------------------------------------------------------------------
-- 200 — El permiso de cambiar el precio de una línea al cobrar.
-- Ajustes de la revisión del 2026-11-30, §6.
--
-- ---------------------------------------------------------------------
-- QUÉ ENCONTRÓ EL RELEVAMIENTO, Y POR QUÉ ESTE PERMISO EXISTE
-- ---------------------------------------------------------------------
--
-- `agregarCargo` acepta `precioUnitario` **desde siempre y sin ningún
-- control**: la pantalla de cobro nunca lo mandaba, así que nadie lo
-- notó, pero el endpoint estaba abierto. Al mismo tiempo, el descuento
-- sí tiene tres niveles de tope, motivo de catálogo, código de Hacienda
-- y autorizador verificado (`ventas/descuentos.ts`).
--
-- Es decir: el camino controlado para cobrar menos que la lista estaba
-- vigilado, y el camino de al lado —escribir otro precio— no.
--
-- El §6 pide poder editar el precio de una línea «si el permiso lo
-- permite». Dos cosas, entonces:
--
--   1. ESTE PERMISO, que por omisión tiene solo el administrador. Es
--      `configurable = true` para que una clínica se lo pueda dar a
--      caja o a farmacia si así trabaja.
--
--   2. Y lo que NO está acá y está en el código: bajar el precio por
--      debajo del de la lista pasa por el MISMO control del descuento
--      —tope, motivo y código—, porque bajar el precio es un descuento
--      con otro nombre. Si no pasara, el tope de descuento sería
--      decorativo: alcanzaría con escribir el precio ya rebajado.
-- ---------------------------------------------------------------------

INSERT INTO permisos (codigo, nombre, modulo, configurable, orden)
SELECT * FROM (VALUES
  ('caja.precio_editar', 'Cambiar el precio de una línea al cobrar', 'caja', true, 47)
) AS v(codigo, nombre, modulo, configurable, orden)
WHERE NOT EXISTS (SELECT 1 FROM permisos p WHERE p.codigo = v.codigo);

-- Por omisión, solo el administrador. Caja, farmacia y el médico cobran
-- al precio del catálogo; si la clínica quiere otra cosa, lo configura.
INSERT INTO rol_permisos (rol, permiso)
SELECT * FROM (VALUES
  ('admin_clinica', 'caja.precio_editar')
) AS v(rol, permiso)
WHERE NOT EXISTS (
  SELECT 1 FROM rol_permisos rp WHERE rp.rol = v.rol AND rp.permiso = v.permiso
);

-- ---------------------------------------------------------------------
-- EL RASTRO DE LA EDICIÓN
-- ---------------------------------------------------------------------
--
-- Una línea que se editó después de cargarse no se puede distinguir de
-- una que nació así, y en una caja eso importa: el arqueo de un día con
-- diferencia se revisa línea por línea. Tres columnas, nada más: cuándo,
-- quién y qué tenía antes.
--
-- `editado_antes` es jsonb y no tres columnas por campo porque lo que se
-- guarda es «cómo estaba la línea», y agregarle un campo editable mañana
-- no debería pedir una migración.
ALTER TABLE vta_cargos
  ADD COLUMN IF NOT EXISTS editado_en TIMESTAMPTZ,
  -- DIFERIBLE: la purga de una clinica borra `personas` y `vta_cargos`
  -- en la misma transaccion, y una FK no diferible la traba (D-006). La
  -- 206 lo corrigio despues de que el chequeo previo al despliegue lo
  -- encontrara; aca queda bien para una base nueva.
  ADD COLUMN IF NOT EXISTS editado_por UUID REFERENCES personas(id)
    DEFERRABLE INITIALLY DEFERRED,
  ADD COLUMN IF NOT EXISTS editado_antes JSONB;

COMMENT ON COLUMN vta_cargos.editado_antes IS
  'Cómo estaba la línea antes de la última edición en caja (cantidad, precio, descuento, descripción). Revisión del 2026-11-30, §6.';
