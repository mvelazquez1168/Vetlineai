-- ---------------------------------------------------------------------
-- 193 — LOS EVENTOS DE PAQUETES Y BENEFICIOS EN LA LÍNEA DE TIEMPO
--       (prompt 15b)
--
-- `crm_tipos_evento` es el catálogo de lo que puede aparecer en la línea
-- de tiempo de un cliente, y `TipoInteraccion` es su copia en TypeScript.
-- SON DOS LUGARES PARA EL MISMO DATO y ya se cobró una vez: el 109 tuvo
-- que agregar `documento_adjunto` porque el código lo usaba y el
-- catálogo no lo tenía, y el evento no se registraba.
--
-- Así que acá se agregan los seis del 15b en la base, y en el mismo
-- commit se agregan a la unión de TypeScript. El día que alguien
-- unifique las dos listas, este comentario explica por qué hay que
-- hacerlo.
-- ---------------------------------------------------------------------

INSERT INTO crm_tipos_evento (codigo, etiqueta, modulo, clinico, orden)
VALUES
  ('paquete_vendido',     'Paquete prepagado vendido',   'clientes', false, 70),
  ('paquete_consumido',   'Sesión usada del paquete',    'clientes', false, 71),
  ('paquete_vencido',     'Paquete vencido',             'clientes', false, 72),
  ('paquete_cancelado',   'Paquete cancelado',           'clientes', false, 73),
  ('beneficio_otorgado',  'Beneficio otorgado',          'clientes', false, 74),
  ('beneficio_aplicado',  'Beneficio aplicado',          'clientes', false, 75)
ON CONFLICT (codigo) DO UPDATE
  SET etiqueta = EXCLUDED.etiqueta,
      modulo = EXCLUDED.modulo,
      clinico = EXCLUDED.clinico,
      orden = EXCLUDED.orden;
