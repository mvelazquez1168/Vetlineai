-- ---------------------------------------------------------------------
-- LOS CONTROLADOS EN LA LÍNEA DE TIEMPO DEL PACIENTE (§11 del prompt 19)
--
-- «Cada administración, dispensa y desecho deja un evento en la línea de
-- tiempo del paciente con registrarInteraccion.»
--
-- DOS TIPOS Y NO TRES: un desecho no tiene paciente ni cliente —es
-- sobrante del armario—, así que no hay línea de tiempo donde ponerlo.
-- Queda en el libro, que es donde se mira. Inventar un tipo que nunca
-- se usa es dejar una etiqueta muerta en el catálogo.
--
-- `clinico = true`: son actos sobre la mascota, y la ficha clínica los
-- muestra junto a las vacunas y las recetas, no entre los correos.
-- ---------------------------------------------------------------------

INSERT INTO crm_tipos_evento (codigo, etiqueta, modulo, clinico, orden)
VALUES
  ('controlado_administrado', 'Controlado administrado', 'expediente', true, 46),
  ('controlado_dispensado',   'Controlado entregado',    'expediente', true, 47)
ON CONFLICT (codigo) DO NOTHING;
