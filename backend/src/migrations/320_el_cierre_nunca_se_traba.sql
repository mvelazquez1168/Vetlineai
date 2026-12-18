-- ---------------------------------------------------------------------
-- EL CIERRE NUNCA SE TRABA — urgencia del 17 de diciembre
-- ---------------------------------------------------------------------
--
-- LO QUE PASÓ, con los números: Medicavet no pudo cerrar atenciones
-- durante dos días. La causa medida en producción no fue una falla del
-- sistema sino una validación nuestra: `cerrarAtencion` tiraba
-- «La atención no tiene evaluación ni nota médica» y se iba sin escribir
-- nada. La atención de Neron (cee42036, tipo «gastro», 17/12 16:24)
-- tenía anamnesis de cuatro líneas, peso 30,2 kg y la evaluación vacía;
-- la de Paris, del día anterior, lo mismo.
--
-- LA REGLA NUEVA, y es una decisión de producto de Miguel: **una
-- atención siempre se puede cerrar**. Lo que falte --la evaluación, el
-- examen, el diagnóstico, los cargos-- se avisa y queda escrito, pero no
-- traba a una médica con un paciente adelante. Una consulta que no se
-- puede cerrar deja el expediente abierto, la cuenta sin generar y al
-- cliente esperando en el mostrador: el remedio era peor que la
-- enfermedad que prevenía.
--
-- QUÉ SE GUARDA. No alcanza con dejar cerrar: hay que poder encontrar
-- después lo que quedó a medias. Por eso la atención cerrada así queda
-- marcada, con la lista de lo que faltaba al momento de firmar.
-- ---------------------------------------------------------------------

ALTER TABLE atenciones
  ADD COLUMN IF NOT EXISTS cerrada_incompleta BOOLEAN NOT NULL DEFAULT false,
  -- QUÉ FALTABA, EN TEXTO Y EN PLURAL. Un `boolean` solo diría que algo
  -- faltó; la revisión posterior necesita saber QUÉ, y son varias cosas
  -- a la vez con frecuencia.
  ADD COLUMN IF NOT EXISTS faltantes_al_cerrar TEXT[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN atenciones.cerrada_incompleta IS
  'Se cerró con algo sin llenar. No es un error: es trabajo para revisar después.';
COMMENT ON COLUMN atenciones.faltantes_al_cerrar IS
  'Qué faltaba al firmar, en las mismas palabras que vio quien cerró.';

-- PARA ENCONTRARLAS. La pregunta real es «qué consultas quedaron
-- incompletas», y sin índice eso recorre la tabla entera: Medicavet ya
-- tiene 48 000 atenciones importadas.
CREATE INDEX IF NOT EXISTS idx_atenciones_cerradas_incompletas
  ON atenciones (tenant_id, cerrada_en DESC)
  WHERE cerrada_incompleta;
