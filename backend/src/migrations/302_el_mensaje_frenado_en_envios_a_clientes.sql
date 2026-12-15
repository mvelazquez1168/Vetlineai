-- ---------------------------------------------------------------------
-- UN MENSAJE FRENADO TIENE SU PROPIO ESTADO EN «ENVÍOS A CLIENTES»
-- Punto 20, decisión de Miguel del 15 de diciembre.
-- ---------------------------------------------------------------------
--
-- «En Envíos a clientes debe figurar como "No enviado: falta la variable
-- X", **con el estado propio de los frenados, no como Fallida**.»
--
-- La migración 299 ya agregó `frenada` a `notificaciones.estado`. Falta
-- la otra punta: `crm_mensajes`, que es el registro del CRM de lo que se
-- le mandó a cada cliente. Sus estados eran `enviado`, `fallido`,
-- `bloqueado` y `reprogramado`.
--
-- QUÉ HACE ESTA FILA Y QUÉ NO. Mi primera versión de este comentario
-- decía que `crm_mensajes` «alimenta la pantalla Envíos a clientes», y
-- es falso: esa pantalla arma sus filas de `correos_enviados`, de
-- `notificaciones` y de `wa_envios`, y toma `crm_mensajes` solo PEGADO a
-- un correo (`envios/registro.ts:159`, `LEFT JOIN … ON
-- cm.correo_enviado_id = e.id`). Un mensaje frenado no tiene correo, así
-- que esta fila **no se ve ahí**: lo que se ve es la fila de
-- `notificaciones` con estado `frenada`, y el verificador lo comprueba
-- leyendo `listarEnvios`, no la tabla.
--
-- Entonces esta fila existe por lo que `crm_mensajes` es: el registro
-- por cliente del CRM —una fila por mensaje intentado, la lee la línea
-- de tiempo del cliente y la borra la purga—. No suma a ningún tope: los
-- dos contadores de `consentimientos.ts` (duplicados y promociones del
-- mes) filtran `estado = 'enviado'`.
--
-- ---------------------------------------------------------------------
-- POR QUÉ NO SE REUSA «bloqueado»
-- ---------------------------------------------------------------------
--
-- Porque `bloqueado` ya significa otra cosa, y significarla bien: el
-- cliente no dio su consentimiento, se llegó al tope del mes, o el aviso
-- era un duplicado. Son frenos que miran al CLIENTE, y la clínica no
-- puede hacer nada al respecto más que respetarlos.
--
-- `frenado` mira a la CLÍNICA: su plantilla tiene una variable que no se
-- resuelve, y se arregla editándola. Mezclarlos obligaría a leer el
-- texto del motivo para saber cuál es cuál —y un criterio que vive en una
-- cadena de texto es un criterio que un día se escribe distinto—, y
-- además pondría en la misma bolsa lo que no se puede arreglar con lo
-- que sí.
--
-- Es el mismo razonamiento que la 299 hizo con `notificaciones`, y por
-- eso las dos tablas terminan con el mismo vocabulario: `frenada` allá,
-- `frenado` acá, con el género que cada tabla ya usaba.
-- ---------------------------------------------------------------------

ALTER TABLE crm_mensajes DROP CONSTRAINT IF EXISTS crm_mensajes_estado_check;
ALTER TABLE crm_mensajes
  ADD CONSTRAINT crm_mensajes_estado_check
  CHECK (estado IN (
    'enviado',
    'fallido',
    'bloqueado',
    'reprogramado',
    -- NUEVO: no se intentó porque su plantilla no se pudo resolver. El
    -- motivo, con la variable que faltó, va en `motivo`.
    'frenado'
  ));

COMMENT ON COLUMN crm_mensajes.estado IS
  'enviado = le llegó al cliente. fallido = se intentó y el proveedor lo rechazó. '
  'bloqueado = un freno DEL CLIENTE: sin consentimiento, tope del mes, duplicado. '
  'frenado = un freno DE LA CLÍNICA: su plantilla tiene una variable sin resolver, y se '
  'arregla editándola (punto 20, 15/12/2026). reprogramado = se movió a otra fecha.';

-- ---------------------------------------------------------------------
-- EL ÍNDICE PARA LA PANTALLA
-- ---------------------------------------------------------------------
--
-- «Envíos a clientes» va a filtrar por los frenados para que la clínica
-- los vea juntos. Parcial porque son pocos: un índice sobre todos los
-- estados pesaría lo mismo que la tabla.
CREATE INDEX IF NOT EXISTS crm_mensajes_frenados
  ON crm_mensajes (tenant_id, creado_en DESC)
  WHERE estado = 'frenado';
