-- ---------------------------------------------------------------------
-- «NO SON LA MISMA PERSONA» — cola C, punto 18
-- ---------------------------------------------------------------------
--
-- La pantalla de posibles duplicados propone pares de clientes y de
-- pacientes que podrían ser el mismo, y hasta hoy solo se podía
-- **unificarlos**. Un par equivocado volvía a aparecer cada vez que
-- alguien abría la pantalla, para siempre.
--
-- Es exactamente el defecto que ya se había corregido para el catálogo
-- de servicios el 2026-12-05, y la conclusión de entonces sigue siendo
-- la buena: «una sugerencia que no se puede descartar deja de ser una
-- sugerencia: es ruido, y el ruido enseña a ignorar la pantalla entera
-- —incluidos los duplicados de verdad—».
--
-- ---------------------------------------------------------------------
-- LA MISMA TABLA, NO UNA NUEVA
-- ---------------------------------------------------------------------
--
-- Es lo que pidió Miguel: «la misma tabla de descartes que el
-- catálogo». `inv_duplicados_descartados` ya guarda pares ordenados con
-- su motivo, quién lo decidió y cuándo, con RLS y con el índice único
-- que impone que (A,B) y (B,A) sean el mismo par. Nada de eso cambia
-- porque el par sea de clientes.
--
-- Una tabla nueva significaría dos tablas con la misma forma, dos
-- lugares donde arreglar el día que haga falta —por ejemplo, para
-- poder DESHACER un descarte— y dos criterios que se separan sin que
-- nada se rompa a la vista.
--
-- El nombre de la tabla empieza con `inv_` porque nació en inventario.
-- NO se renombra: la tabla está en producción y renombrarla para que el
-- prefijo quede lindo es cambiar algo que funciona por una cuestión de
-- gusto. Lo que sí se hace es decirlo en el comentario, que es donde
-- alguien lo va a leer.
-- ---------------------------------------------------------------------

-- EL CHECK SE EXTIENDE, y es la tercera vez que un CHECK de estos queda
-- corto al agregar un caso nuevo (pasó con `correos_enviados.tipo` y dos
-- veces con los estados de la suscripción). Acá se hace junto con el
-- código que lo necesita, no después de que falle.
ALTER TABLE inv_duplicados_descartados
  DROP CONSTRAINT IF EXISTS inv_duplicados_descartados_tipo_check;

ALTER TABLE inv_duplicados_descartados
  ADD CONSTRAINT inv_duplicados_descartados_tipo_check
  CHECK (tipo IN ('servicio', 'producto', 'propietario', 'paciente'));

COMMENT ON TABLE inv_duplicados_descartados IS
  'Pares que alguien revisó y dijo que NO son el mismo. Sirve para los '
  'cuatro tipos que tienen pantalla de posibles duplicados: servicios y '
  'productos del catálogo, y clientes y pacientes del CRM. El prefijo '
  'inv_ es de donde nació, no de a quién sirve. Se guarda el par y no el '
  'grupo, para poder sacar una sola pareja de un grupo de varios.';

COMMENT ON COLUMN inv_duplicados_descartados.motivo IS
  'Por qué no son el mismo. Opcional a propósito: obligar a escribirlo '
  'haría que la gente escriba «no» para poder seguir, y un motivo falso '
  'es peor que ninguno.';
