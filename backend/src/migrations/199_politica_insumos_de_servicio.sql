-- ---------------------------------------------------------------------
-- 199 — ¿EL CIERRE DESCARGA LOS INSUMOS DEL SERVICIO? (revisión del
-- 2026-11-30, §4)
--
-- RELEVAMIENTO: la «receta de insumos» de cada servicio YA EXISTE
-- (`inv_servicio_insumos`), YA TIENE PANTALLA —Inventario › Servicios,
-- con su cantidad fraccionaria y su costo calculado— y el cierre de la
-- atención YA la descarga (`descargarInsumos` en `expediente/atencion.ts`).
-- El prompt la daba por inexistente; lo que de verdad faltaba es lo que
-- el prompt pide al final: «si la clínica lo configura así».
--
-- Hasta hoy la descarga era incondicional. Para una clínica que lleva el
-- inventario al día eso es lo correcto; para una que todavía no cargó
-- sus insumos —o que los maneja por fuera— es un movimiento de stock que
-- nadie pidió y que le deja existencias negativas.
--
-- EL VALOR POR OMISIÓN ES `true` A PROPÓSITO: es lo que el sistema hace
-- hoy. Una política nueva que cambiara el comportamiento en silencio
-- sería peor que no tenerla.
-- ---------------------------------------------------------------------

INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, modulo, orden)
VALUES (
  'inventario.descargar_insumos_servicio',
  'Descargar del inventario los insumos del servicio',
  'Cuando se cierra una atención con un servicio que tiene insumos cargados (la «receta de '
  'insumos»), el sistema los descuenta del inventario. Apáguelo si su clínica todavía no lleva '
  'esos insumos en el sistema: con la política apagada, el costo real del servicio queda sin la '
  'parte de los insumos y las pantallas de rentabilidad lo dicen.',
  'booleano',
  'true',
  'inventario',
  40
)
ON CONFLICT (clave) DO NOTHING;
