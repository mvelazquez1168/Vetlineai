-- ---------------------------------------------------------------------
-- EL CLIENTE DE UNA CUENTA ES UNO SOLO
-- Defecto encontrado el 15/12 revisando el filtro «Cliente: Con cliente».
-- ---------------------------------------------------------------------
--
-- `vta_cuentas` guarda el cliente DOS VECES y las dos no coinciden:
--
--   · `propietario_id` — el enlace real a `propietarios`;
--   · `cliente_nombre` — texto suelto.
--
-- Medido en producción antes de tocar nada:
--
--     con nombre y SIN propietario_id, demo ....... 19 692
--     con nombre y SIN propietario_id, Medicavet ...  4 644
--     con propietario_id y sin nombre .............      0
--
-- El filtro de la pantalla pregunta por `propietario_id` y la lista
-- MUESTRA `cliente_nombre`. Con 24 336 filas donde uno dice una cosa y el
-- otro otra, cualquier pantalla que elija una columna miente la mitad de
-- las veces: «Con cliente» esconde cuentas que muestran nombre, y la
-- lista dibuja «Cliente sin registrar» en cuentas que tienen dueño.
--
-- NO ERA UN DEFECTO DEL FILTRO. El filtro estaba bien escrito; lo que
-- estaba mal era tener dos fuentes para un solo hecho. Es el mismo
-- problema que ya corregimos con la edad y con el nombre de pila, y la
-- misma lección: un dato en dos lugares es un defecto aunque hoy
-- coincidan, porque la divergencia no rompe nada visible.
--
-- ---------------------------------------------------------------------
-- QUÉ PASA A SIGNIFICAR CADA COLUMNA
-- ---------------------------------------------------------------------
--
-- · `propietario_id` es **el** cliente de la cuenta. Lo leen el filtro, la
--   lista, el cobro y los reportes.
-- · `cliente_nombre` pasa a ser lo que de verdad era: **el texto que vino
--   del otro sistema** cuando no hubo a quién enlazar. Se conserva —es el
--   único rastro de a quién se le vendió— pero deja de decidir nada.
--
-- ---------------------------------------------------------------------
-- LA TABLA DE AUDITORÍA, Y POR QUÉ ES OBLIGATORIA
-- ---------------------------------------------------------------------
--
-- Enlazar 24 336 cuentas a un propietario es escribir sobre registros de
-- venta reales. La decisión de Miguel fue explícita: solo con coincidencia
-- EXACTA Y ÚNICA del nombre normalizado, y **con una tabla que permita
-- revertirlo**. Sin ella, el día que una coincidencia resulte equivocada
-- no hay forma de saber cuál cuenta se tocó ni qué decía antes.
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS vta_cuentas_enlace_auditoria (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  cuenta_id UUID NOT NULL REFERENCES vta_cuentas(id) ON DELETE CASCADE,
  numero INTEGER NOT NULL,
  -- EL TEXTO QUE HABÍA, tal cual, para poder deshacer sin adivinar.
  cliente_nombre_original VARCHAR(255),
  propietario_asignado_id UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE,
  propietario_nombre VARCHAR(255) NOT NULL,
  enlazado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- NULL = lo hizo el guion de corrección, no una persona.
  enlazado_por UUID REFERENCES personas(id) ON DELETE SET NULL,
  -- Para deshacer una corrida entera y no fila por fila.
  corrida VARCHAR(40) NOT NULL
);

CREATE INDEX IF NOT EXISTS vta_cuentas_enlace_auditoria_corrida
  ON vta_cuentas_enlace_auditoria (tenant_id, corrida);
CREATE INDEX IF NOT EXISTS vta_cuentas_enlace_auditoria_cuenta
  ON vta_cuentas_enlace_auditoria (cuenta_id);

COMMENT ON TABLE vta_cuentas_enlace_auditoria IS
  'Qué cuentas se enlazaron a qué propietario al unificar el cliente de la cuenta (15/12/2026). '
  'Existe para poder REVERTIR: UPDATE vta_cuentas SET propietario_id = NULL FROM esta tabla '
  'WHERE corrida = la que se quiera deshacer.';

ALTER TABLE vta_cuentas_enlace_auditoria ENABLE ROW LEVEL SECURITY;
ALTER TABLE vta_cuentas_enlace_auditoria FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vta_cuentas_enlace_auditoria_tenant ON vta_cuentas_enlace_auditoria;
CREATE POLICY vta_cuentas_enlace_auditoria_tenant ON vta_cuentas_enlace_auditoria
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON COLUMN vta_cuentas.cliente_nombre IS
  'EL TEXTO QUE VINO DEL OTRO SISTEMA cuando no hubo a quién enlazar. NO es el cliente de la '
  'cuenta: ese es propietario_id, y es el único que el filtro, la lista y el cobro leen. '
  'Se conserva porque es el único rastro de a quién se le vendió.';
