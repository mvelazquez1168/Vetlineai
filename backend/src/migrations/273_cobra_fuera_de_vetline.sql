-- =====================================================================
-- 273 — «ESTA CLÍNICA COBRA FUERA DE VETLINE»
--
-- ---------------------------------------------------------------------
-- EL PROBLEMA QUE RESUELVE
-- ---------------------------------------------------------------------
--
-- «Cargos fugados» cuenta el trabajo que se hizo y nunca se cobró: un
-- cargo que sigue en una cuenta abierta cuando la atención ya se cerró,
-- o cuando la cuenta lleva más de dos días abierta. Es una de las
-- métricas más útiles del sistema: es plata que la clínica regaló sin
-- darse cuenta.
--
-- Pero supone algo que durante el arranque de Medicavet **no es
-- verdad**: que la clínica cobra EN Vetline. Medicavet sigue cobrando en
-- Digital Vet mientras se hace el cambio, y lo que entra a Vetline son
-- las ventas importadas de la noche anterior. Así que cada cargo que
-- nace de una atención escrita acá queda en una cuenta que nadie va a
-- cobrar acá nunca —se cobró allá—, y la métrica lo cuenta como fuga.
--
-- Medido el 8 de diciembre, Reportes de Medicavet, 2 al 8 de diciembre:
-- «Cargos fugados ₡486 254 · 2 cargos sin cobrar». Los dos son de
-- atenciones de prueba del arranque, y no son una fuga: son el modo en
-- que la clínica trabaja hoy.
--
-- ---------------------------------------------------------------------
-- POR QUÉ UN INTERRUPTOR Y NO UNA HEURÍSTICA
-- ---------------------------------------------------------------------
--
-- La alternativa que se consideró era adivinar: «si este paciente tuvo
-- una venta importada el mismo día, el cargo no es fuga». Eso falla de
-- las dos maneras —deja pasar fugas de verdad cuando hubo una venta
-- importada por otra cosa, y sigue acusando cuando la venta importada
-- entró con otra fecha—, y para entenderlo hay que conocer la
-- heurística.
--
-- El interruptor dice lo que es: esta clínica cobra en otro lado. Lo
-- enciende y lo apaga la dirección, se ve en la pantalla, y el día que
-- Medicavet empiece a cobrar en la caja de Vetline se apaga y la métrica
-- vuelve a servir sin que nadie toque código.
--
-- NO APAGA LA CAJA. La caja sigue funcionando igual: se pueden abrir
-- cuentas y cobrar. Lo único que cambia es que no se acusa de fuga lo
-- que no se iba a cobrar acá.
-- =====================================================================

ALTER TABLE vta_parametros
  ADD COLUMN IF NOT EXISTS cobra_fuera_de_vetline BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN vta_parametros.cobra_fuera_de_vetline IS
  'La clínica cobra en otro sistema y lo que entra acá son ventas importadas. Mientras esté en '
  'true, «cargos fugados» no acusa nada: un cargo sin cobrar en Vetline es lo normal, no una fuga. '
  'Lo decide la dirección; no apaga la caja.';

-- EL VALOR PARA MEDICAVET, que es la clínica que está en esa situación
-- hoy. Se pone por `slug` y no por id: el id cambia entre ambientes y
-- esta migración corre en los dos.
--
-- Si la fila de parámetros todavía no existe, no se crea acá: la crea la
-- caja la primera vez que alguien entra, con sus valores por omisión, y
-- `false` es el correcto para cualquier clínica nueva.
UPDATE vta_parametros p
   SET cobra_fuera_de_vetline = true
  FROM tenants t
 WHERE t.id = p.tenant_id
   AND t.slug = 'medicavet';
