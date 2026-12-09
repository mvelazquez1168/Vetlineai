-- =====================================================================
-- 274 — LA 273 NO ENCENDIÓ NADA, Y HACE FALTA LA FILA
--
-- ---------------------------------------------------------------------
-- QUÉ PASÓ
-- ---------------------------------------------------------------------
--
-- La 273 agregó `vta_parametros.cobra_fuera_de_vetline` y la encendió
-- para Medicavet con un `UPDATE … FROM tenants`. Eso **no escribió
-- nada**, y lo descubrí leyendo el resultado en producción en vez de
-- confiar en que la migración decía «aplicada»:
--
--     clinica-demo-vetline   fila=false  cobra_fuera=null
--     medicavet              fila=false  cobra_fuera=null
--
-- **Ninguna clínica tiene fila en `vta_parametros`.** Un `UPDATE` sobre
-- cero filas es un éxito silencioso: no falla, no avisa, y la migración
-- queda registrada como aplicada.
--
-- Por qué no la tienen: `GET /ventas/parametros` devuelve valores por
-- omisión inventados en el handler cuando no hay fila, y el `PUT` la
-- crea con `ON CONFLICT`. O sea que la fila existe solo si alguien
-- guardó un parámetro alguna vez, y en ninguna de las cuatro clínicas
-- pasó.
--
-- ---------------------------------------------------------------------
-- POR QUÉ UN `INSERT` Y NO ARREGLAR EL `UPDATE`
-- ---------------------------------------------------------------------
--
-- Porque el `UPDATE` no estaba mal: estaba incompleto. Y porque la fila
-- de parámetros de una clínica que ya opera **debería existir**: los
-- valores por omisión del handler y los de la tabla son los mismos hoy,
-- pero son dos listas, y el día que una cambie sin la otra la clínica va
-- a tener un umbral distinto según quién pregunte. Crear la fila con los
-- defaults de la TABLA deja una sola fuente.
--
-- Se crea para TODAS las clínicas con el módulo de ventas habilitado, no
-- solo para Medicavet: la que no la tiene está en la misma situación.
-- =====================================================================

INSERT INTO vta_parametros (tenant_id)
SELECT t.id
  FROM tenants t
  JOIN tenant_modulos m ON m.tenant_id = t.id
                       AND m.modulo = 'ventas'
                       AND m.estado = 'habilitado'
 WHERE NOT EXISTS (SELECT 1 FROM vta_parametros p WHERE p.tenant_id = t.id);

-- Y AHORA SÍ, EL INTERRUPTOR DE MEDICAVET. Mismo criterio que la 273:
-- por `slug`, que no cambia entre ambientes.
UPDATE vta_parametros p
   SET cobra_fuera_de_vetline = true,
       actualizado_en = now()
  FROM tenants t
 WHERE t.id = p.tenant_id
   AND t.slug = 'medicavet';
