-- ---------------------------------------------------------------------
-- LA PLANTILLA DEL REPORTE PARA LA AUTORIDAD (§10 del prompt 19)
--
-- «Formato del reporte para la autoridad configurable por país:
-- columnas y encabezado definidos en una plantilla editable; la
-- plantilla de Costa Rica queda marcada "por validar con la
-- autoridad".»
--
-- POR QUÉ UNA TABLA Y NO UNA CONSTANTE EN EL CÓDIGO: el formato lo fija
-- la autoridad de cada país y cambia sin avisarnos. Con una constante,
-- cada cambio de una columna sería un despliegue; con esto, la clínica
-- —o nosotros— lo corrige el mismo día.
--
-- POR QUÉ NO ES UN JSONB EN `ctl_configuracion`: la plantilla de
-- plataforma es compartida por todas las clínicas de un país. Metida en
-- la configuración de cada clínica, el día que Costa Rica cambie una
-- columna habría que corregir una fila por clínica.
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS ctl_plantillas_reporte (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  /* NULL = plantilla de plataforma para ese país. */
  tenant_id      UUID REFERENCES tenants(id) ON DELETE CASCADE,
  pais_codigo    CHAR(2) NOT NULL,
  nombre         VARCHAR(120) NOT NULL,
  /* El encabezado que la autoridad espera arriba del cuadro. */
  encabezado     TEXT,
  /*
   * LAS COLUMNAS, en orden: [{ clave, titulo, tipo }]. Las claves son
   * las del asiento del libro (`verLibro`), así que una plantilla no
   * puede pedir un dato que el libro no tiene: si la autoridad pide uno
   * nuevo, primero se agrega al libro.
   */
  columnas       JSONB NOT NULL,
  /*
   * FALSE hasta que alguien contraste el formato con la norma vigente.
   * El PDF lo imprime: un reporte que se presenta como «el formato
   * oficial» sin que nadie lo haya comparado es peor que uno que avisa.
   */
  validada       BOOLEAN NOT NULL DEFAULT false,
  validada_por   UUID REFERENCES personas(id) ON DELETE SET NULL,
  validada_en    TIMESTAMPTZ,
  notas          TEXT,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Una por país en plataforma, y una por clínica si la clínica la cambia.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ctl_plantillas_plataforma
  ON ctl_plantillas_reporte (pais_codigo) WHERE tenant_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_ctl_plantillas_tenant
  ON ctl_plantillas_reporte (tenant_id, pais_codigo) WHERE tenant_id IS NOT NULL;

ALTER TABLE ctl_plantillas_reporte ENABLE ROW LEVEL SECURITY;
ALTER TABLE ctl_plantillas_reporte FORCE ROW LEVEL SECURITY;
-- MIXTA, como `ctl_sustancias`: cada clínica ve las de plataforma y las
-- suyas, y las de otra clínica no existen para ella.
CREATE POLICY ctl_plantillas_reporte_isolation ON ctl_plantillas_reporte
  USING (tenant_id IS NULL OR tenant_id::text = current_setting('app.tenant_id', true));

COMMENT ON TABLE ctl_plantillas_reporte IS
  'El formato del reporte de controlados para la autoridad, por país (prompt 19 §10). '
  'validada = false significa que NADIE lo comparó con la norma vigente, y el PDF lo dice.';

-- LA DE COSTA RICA, SIN VALIDAR y dicho en su nota. Las columnas son
-- las del libro: fecha, producto, lote, tipo de movimiento, cantidad con
-- su unidad, saldo, responsable, testigo, paciente y el número del
-- formulario oficial.
INSERT INTO ctl_plantillas_reporte (tenant_id, pais_codigo, nombre, encabezado, columnas, notas)
VALUES (
  NULL, 'CR',
  'Libro de registro de psicotrópicos y estupefacientes',
  'Reporte de movimientos de medicamentos controlados. Este documento lo genera Vetline a partir '
  'de su libro de control y NO reemplaza el formulario oficial de la Junta de Vigilancia de Drogas.',
  '[
     {"clave":"fecha","titulo":"Fecha","tipo":"fecha"},
     {"clave":"producto","titulo":"Producto","tipo":"texto"},
     {"clave":"sustancia","titulo":"Principio activo","tipo":"texto"},
     {"clave":"lote","titulo":"Lote","tipo":"texto"},
     {"clave":"tipo","titulo":"Movimiento","tipo":"texto"},
     {"clave":"cantidad","titulo":"Cantidad","tipo":"numero"},
     {"clave":"unidad","titulo":"Unidad","tipo":"texto"},
     {"clave":"saldo","titulo":"Saldo","tipo":"numero"},
     {"clave":"responsable","titulo":"Responsable","tipo":"texto"},
     {"clave":"testigo","titulo":"Testigo","tipo":"texto"},
     {"clave":"paciente","titulo":"Paciente","tipo":"texto"},
     {"clave":"formularioOficial","titulo":"Formulario oficial","tipo":"texto"}
   ]'::jsonb,
  'Formato armado con las columnas del libro, SIN comparar con el formato que pide hoy la Junta de '
  'Vigilancia de Drogas. La clínica tiene que validarlo antes de presentarlo.'
)
ON CONFLICT DO NOTHING;
