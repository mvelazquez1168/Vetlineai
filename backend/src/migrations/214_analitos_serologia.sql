-- ---------------------------------------------------------------------
-- 214 — Las pruebas rápidas de consultorio, en el catálogo
-- ---------------------------------------------------------------------
--
-- La migración 213 sembró los estudios descriptivos que el §3 de los
-- ajustes nombra —cultivos, citologías, raspados, coprológico— y dejó
-- afuera, sin decirlo, la familia de resultados cualitativos que una
-- clínica corre todos los días: las pruebas rápidas de sangre.
--
-- Se vio al correr `verificar_lab_ia_07e.ts`: su caso de prueba del
-- cualitativo es «Dirofilaria: negativo», y quedaba fuera del análisis
-- con el motivo «el analito no está en el catálogo». El verificador
-- tenía razón y el catálogo estaba corto. Un 4Dx no es un caso de
-- borde: es la prueba cualitativa más frecuente del consultorio.
--
-- Son de la PLATAFORMA (tenant_id IS NULL): valen para cualquier
-- clínica y ninguna tiene que escribirlas de nuevo. Sin especie, porque
-- las felinas y las caninas de la lista se distinguen por su nombre y
-- un resultado positivo es positivo en cualquiera.
INSERT INTO exp_analitos
  (codigo, nombre, tipo_resultado, opciones, valor_normal, grupo, orden, activo)
SELECT * FROM (VALUES
  ('DIROFILARIA', 'Dirofilaria (antígeno)', 'cualitativo',
   ARRAY['negativo', 'positivo'], 'negativo', 'serologia', 10, true),
  ('EHRLICHIA', 'Ehrlichia (anticuerpos)', 'cualitativo',
   ARRAY['no reactivo', 'reactivo'], 'no reactivo', 'serologia', 20, true),
  ('ANAPLASMA', 'Anaplasma (anticuerpos)', 'cualitativo',
   ARRAY['no reactivo', 'reactivo'], 'no reactivo', 'serologia', 30, true),
  ('BORRELIA', 'Borrelia (anticuerpos)', 'cualitativo',
   ARRAY['no reactivo', 'reactivo'], 'no reactivo', 'serologia', 40, true),
  ('PARVOVIRUS', 'Parvovirus (antígeno)', 'cualitativo',
   ARRAY['negativo', 'positivo'], 'negativo', 'serologia', 50, true),
  ('MOQUILLO', 'Distemper / moquillo (antígeno)', 'cualitativo',
   ARRAY['negativo', 'positivo'], 'negativo', 'serologia', 60, true),
  ('FELV', 'FeLV (antígeno)', 'cualitativo',
   ARRAY['negativo', 'positivo'], 'negativo', 'serologia', 70, true),
  ('FIV', 'FIV (anticuerpos)', 'cualitativo',
   ARRAY['negativo', 'positivo'], 'negativo', 'serologia', 80, true)
) AS v(codigo, nombre, tipo_resultado, opciones, valor_normal, grupo, orden, activo)
WHERE NOT EXISTS (
  SELECT 1 FROM exp_analitos a
   WHERE a.tenant_id IS NULL AND a.codigo = v.codigo
);

-- SIN SINONIMOS DE PLATAFORMA, a proposito.
--
-- `exp_analito_sinonimos.tenant_id` es NOT NULL (migracion 213) porque
-- el sinonimo es un aprendizaje de UNA clinica: lo que su laboratorio
-- escribe. Sembrar sinonimos aca exigiria abrir esa columna a NULL y
-- cambiar todos sus lectores, y no hace falta: el informe que diga
-- «heartworm» se asocia una vez desde la pantalla de carga y queda
-- aprendido para esa clinica.
