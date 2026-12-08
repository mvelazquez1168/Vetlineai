# Vetline Clinic — 22 · Importación diaria de ventas desde Digital Vet

> Parte del arranque de Medicavet. Durante diciembre la caja y la facturación siguen en Digital Vet. Esta importación es el puente: cada día las ventas de Digital Vet entran a Vetline a nombre de cada cliente, sin volver a digitar nada. Usa la misma «venta importada» del 21b.

## Lo que tiene que existir

**Pantalla «Importar ventas del día»** en Comercial (permiso de recepción y administración):
1. Se sube el archivo que exporta Digital Vet del **«Reporte de Ventas Detallado con Precio Costo»** —en **Reportes › Reportes Generales**, se encuentra escribiendo «precio costo» en «Filtro reportes» y Enter, y se puede marcar como favorito— para el día o el rango. (El nombre que decía antes esta línea, «Ventas detallado con precio costo (GEN-399)», estaba mal: lo escribimos de memoria y en Digital Vet no existe ningún reporte así.) El formato real se toma de los archivos en `C:\AI-VET\importaciones\digitalvet-ventas\`: tabla HTML de grilla ASP.NET con extensión .xls y entidades HTML.
2. **Vista previa antes de aplicar:** líneas leídas, documentos nuevos, documentos ya importados (se omiten), clientes ligados, clientes sin ligar y totales del día.
3. **Aplicar.** Las ventas quedan como ventas importadas: no mueven inventario, no pasan por caja, no generan comprobantes y no se envían a Hacienda.

**Ligado:**
- **Cliente:** por identificación; si no hay, por nombre normalizado y teléfono. Los que no se puedan ligar quedan en una lista para ligar a mano o crear el cliente.
- **Atención:** si ese cliente tuvo una atención en Vetline ese mismo día, la venta se liga a ella y la atención queda marcada «Cobrada en Digital Vet».
- **Paquete de grooming:** si la línea es la venta del paquete, se ofrece registrar el paquete al cliente con sus usos (ver el 23).

**Reglas:**
- **Idempotente:** la clave es el número de documento más la línea. Subir dos veces el mismo día, o un rango que se solapa, no duplica nada. Una nota de crédito de Digital Vet que anula un documento se refleja como anulación.
- **Aviso del día faltante:** si un día hábil no tiene importación, Inicio y el panel de administración lo muestran: «Faltan las ventas del martes 10».
- **Historial de importaciones:** quién subió, cuándo, qué rango, cuántas líneas y el resultado. Se puede deshacer una importación si se subió el archivo equivocado.
- **Validación:** el total importado del día se muestra junto al total del archivo, y tienen que coincidir.

## Verificación

- Tests con archivos sintéticos en el formato real:
  - un día, un rango y un solapamiento sin duplicados;
  - cliente ligado por identificación, por nombre y teléfono, y sin ligar;
  - venta ligada a la atención del día;
  - nota de crédito;
  - sin inventario, sin caja, sin comprobante;
  - deshacer una importación;
  - aviso de día faltante.
- Prueba en navegador con un archivo sintético, con capturas.
- **Ayuda:** `docs/ayuda/importar-ventas-digital-vet.md` para recepción, paso a paso, con cómo exportar el reporte en Digital Vet. Detalle conocido: Digital Vet exporta el resultado del último «Generar», no los parámetros que están en pantalla.
