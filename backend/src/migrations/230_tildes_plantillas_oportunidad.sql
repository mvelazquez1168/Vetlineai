-- =====================================================================
-- 230 — LAS TILDES DE LAS PLANTILLAS QUE TRAE VETLINE
-- =====================================================================
--
-- Las siete plantillas de oportunidad que siembra la migración 208 se
-- escribieron sin tildes ni eñes: «todavia», «dias», «esta vencido»,
-- «correspondia», «tambien», «Respondanos», «llamenos», «Segun»,
-- «llevo», «ultima», «quedo», «que cambia».
--
-- No es un detalle de estilo: **esos textos salen hacia el cliente de
-- la clínica con el nombre y el logo de la clínica**. Un correo sin
-- tildes se lee como escrito a las apuradas, y lo firma el veterinario.
--
-- ---------------------------------------------------------------------
-- POR QUÉ UNA MIGRACIÓN Y NO CORREGIR LA 208
-- ---------------------------------------------------------------------
--
-- Porque la 208 ya corrió en producción. Cambiarla no arreglaría las
-- filas que ya están, y dejaría dos verdades distintas según cuándo se
-- creó la base.
--
-- ---------------------------------------------------------------------
-- LAS COPIAS DE LAS CLÍNICAS: SOLO LAS QUE NADIE EDITÓ
-- ---------------------------------------------------------------------
--
-- Una clínica que personalizó su plantilla escribió un texto suyo, y
-- ese texto no se toca ni para corregirle una tilde: es de ella. Por
-- eso cada UPDATE sobre filas con `tenant_id` exige que el texto sea
-- **idéntico** al que traía Vetline. Si difiere en una coma, se deja.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Una función de un solo uso para no repetir el par (viejo, nuevo) en
-- dos lugares: la fila de la plataforma y las copias sin editar.
-- ---------------------------------------------------------------------
DO $$
DECLARE
  f RECORD;
BEGIN
  FOR f IN
    SELECT *
      FROM (VALUES
        ('control_no_agendado',
         'El control de {{mascota}}',
         E'Hola {{cliente}}.\n\nA {{mascota}} le corresponde su control desde el {{fecha}} y todavia no lo tenemos agendado. ¿Le buscamos un espacio esta semana?\n\nRespondanos a este correo o llamenos y lo coordinamos.',
         'El control de {{mascota}}',
         E'Hola {{cliente}}.\n\nA {{mascota}} le corresponde su control desde el {{fecha}} y todavía no lo tenemos agendado. ¿Le buscamos un espacio esta semana?\n\nRespóndanos a este correo o llámenos y lo coordinamos.'),

        ('preventivo_por_vencer',
         'A {{mascota}} le toca su refuerzo',
         E'Hola {{cliente}}.\n\nA {{mascota}} le toca su refuerzo el {{fecha}}. Si quiere, le reservamos el espacio para esos dias.\n\nRespondanos a este correo o llamenos y lo coordinamos.',
         'A {{mascota}} le toca su refuerzo',
         E'Hola {{cliente}}.\n\nA {{mascota}} le toca su refuerzo el {{fecha}}. Si quiere, le reservamos el espacio para esos días.\n\nRespóndanos a este correo o llámenos y lo coordinamos.'),

        ('preventivo_vencido',
         'El refuerzo de {{mascota}} esta vencido',
         E'Hola {{cliente}}.\n\nA {{mascota}} le correspondia su refuerzo el {{fecha}} y todavia no lo aplicamos. Conviene ponerlo al dia; cuando guste lo coordinamos.',
         'El refuerzo de {{mascota}} está vencido',
         E'Hola {{cliente}}.\n\nA {{mascota}} le correspondía su refuerzo el {{fecha}} y todavía no lo aplicamos. Conviene ponerlo al día; cuando guste lo coordinamos.'),

        ('recompra',
         'Se le acaba el producto de {{mascota}}',
         E'Hola {{cliente}}.\n\nSegun lo que llevo la ultima vez, a {{mascota}} se le acaba su producto alrededor del {{fecha}}. Si quiere, se lo dejamos apartado.',
         'Se le acaba el producto de {{mascota}}',
         E'Hola {{cliente}}.\n\nSegún lo que llevó la última vez, a {{mascota}} se le acaba su producto alrededor del {{fecha}}. Si quiere, se lo dejamos apartado.'),

        ('presupuesto_sin_convertir',
         'Su presupuesto en {{clinica}}',
         E'Hola {{cliente}}.\n\nLe quedo pendiente el presupuesto que preparamos para {{mascota}}. Si tiene alguna duda sobre lo que incluye, con gusto se lo explicamos; y si prefiere hacerlo por partes, tambien se puede.',
         'Su presupuesto en {{clinica}}',
         E'Hola {{cliente}}.\n\nLe quedó pendiente el presupuesto que preparamos para {{mascota}}. Si tiene alguna duda sobre lo que incluye, con gusto se lo explicamos; y si prefiere hacerlo por partes, también se puede.'),

        ('cambio_etapa_vida',
         '{{mascota}} entra en una etapa nueva',
         E'Hola {{cliente}}.\n\n{{mascota}} esta entrando en una etapa en la que conviene un chequeo distinto del de siempre. Cuando guste lo coordinamos y le explicamos que cambia.',
         '{{mascota}} entra en una etapa nueva',
         E'Hola {{cliente}}.\n\n{{mascota}} está entrando en una etapa en la que conviene un chequeo distinto del de siempre. Cuando guste lo coordinamos y le explicamos qué cambia.'),

        ('inventario_por_vencer',
         'Una oferta para {{mascota}}',
         E'Hola {{cliente}}.\n\nTenemos una oferta en algo que {{mascota}} usa. Si le interesa, pase antes del {{fecha}}.',
         'Una oferta para {{mascota}}',
         E'Hola {{cliente}}.\n\nTenemos una oferta en algo que {{mascota}} usa. Si le interesa, pase antes del {{fecha}}.')
      ) AS v(origen, asunto_viejo, cuerpo_viejo, asunto_nuevo, cuerpo_nuevo)
  LOOP
    -- La de la plataforma: siempre se corrige. Nadie la edita desde la
    -- interfaz —una clínica que cambia su texto crea su propia fila—,
    -- así que acá no hay trabajo de nadie que pisar.
    UPDATE crm_plantillas_oportunidad
       SET asunto = f.asunto_nuevo, cuerpo = f.cuerpo_nuevo
     WHERE tenant_id IS NULL AND origen = f.origen;

    -- Las copias de las clínicas: SOLO si son idénticas a la que traía
    -- Vetline. Una coma distinta y se deja como está.
    UPDATE crm_plantillas_oportunidad
       SET asunto = f.asunto_nuevo, cuerpo = f.cuerpo_nuevo
     WHERE tenant_id IS NOT NULL
       AND origen = f.origen
       AND asunto = f.asunto_viejo
       AND cuerpo = f.cuerpo_viejo;
  END LOOP;
END $$;
