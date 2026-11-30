-- ---------------------------------------------------------------------
-- 185 — EL COSTO DE UN MENSAJE DE WHATSAPP (prompt 14, §4)
--
-- «la pantalla muestra el costo estimado de envío (las conversaciones de
-- WhatsApp tienen costo)».
--
-- VA COMO POLÍTICA Y NO COMO CONSTANTE EN EL CÓDIGO: el precio es de
-- Meta, cambia por país y por categoría de conversación, y lo paga la
-- clínica. Cuando Converza se conecte, el número real lo va a decir la
-- factura, y ajustarlo tiene que ser editar un campo y no desplegar.
--
-- El valor por omisión —25 colones— es un orden de magnitud razonable
-- para una conversación de utilidad en Costa Rica a la fecha de esta
-- migración, y está acá para que la pantalla muestre ALGO en vez de
-- cero. Que es importante: un costo de cero haría que toda campaña
-- parezca gratis.
--
-- El correo no lleva política: en el plan actual no tiene costo por
-- mensaje, y eso está escrito en `crm/campanas.ts` como dato y no como
-- olvido.
-- ---------------------------------------------------------------------
INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, minimo, maximo, modulo, orden)
VALUES (
  'crm.costo_whatsapp',
  'Costo de un mensaje de WhatsApp',
  'Lo que le cuesta a la clínica cada conversación de WhatsApp que inicia. Lo cobra Meta y cambia por país; ajústelo con lo que diga su factura. Sirve para que la pantalla de campañas pueda decir cuánto cuesta el envío antes de aprobarlo.',
  'numero',
  '25',
  '0',
  '5000',
  'crm',
  90
)
ON CONFLICT (clave) DO NOTHING;
