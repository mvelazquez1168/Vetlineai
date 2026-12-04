-- =====================================================================
-- LA VALIDACIÓN CON IA DE UNA RECETA ES UN EVENTO DEL PACIENTE
-- Punto 11 de la cola del 2026-12-03.
-- =====================================================================
--
-- El prompt pide que quede registrado «quién validó, cuándo y el
-- resumen» en la línde de tiempo del paciente. La línea de tiempo del
-- expediente se arma de `crm_interacciones`, y `lineaDeTiempo` filtra
-- por tipo contra el catálogo: un tipo que no esté acá **no se ve**, sin
-- error y sin nada que falle.
--
-- `clinico = true` porque lo es: una revisión de seguridad de una
-- prescripción es contenido clínico, no una interacción comercial. Eso
-- lo deja dentro de lo que ve el médico en el expediente.
--
-- NO SE GUARDA LA VALIDACIÓN ENTERA ACÁ: la validación vive en
-- `recetas.validacion_ia`, que es donde la pantalla la lee. Esto es el
-- evento —la señal de que pasó, con su resumen—, y el detalle se lee del
-- origen, que es el mismo criterio que el resto de la línea de tiempo.
INSERT INTO crm_tipos_evento (codigo, etiqueta, modulo, clinico, orden)
VALUES ('receta_validada', 'Receta revisada con IA', 'expediente', true, 26)
ON CONFLICT (codigo) DO NOTHING;
