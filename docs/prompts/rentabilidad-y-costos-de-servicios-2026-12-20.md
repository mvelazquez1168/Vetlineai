# Rentabilidad: pantalla y costos de servicios — 2026-12-20

Va **después** de los cinco defectos, de D-022 y de las plantillas por tipo de atención. Depende del costo congelado en `vta_cargos` (defecto 5): no lo empieces si ese punto no quedó desplegado.

## Parte A — Pantalla de Rentabilidad (`/finanzas/gestion?tab=rentabilidad`)

1. **Pestañas internas en «Productos y servicios»:** Pareto del margen, Matriz volumen y margen, Rentabilidad por ítem y Pareto de clientes (o este último en «Clientes y equilibrio», si encaja mejor). Cada pestaña muestra un solo elemento, tiene su propia URL y se recuerda la última abierta.
2. **Ancho de la tabla:** en una pantalla de 1920 px entran todas las columnas sin barra horizontal (nombres más compactos, la etiqueta «incompleto» más chica o debajo del nombre, menos espacio en las columnas angostas). En pantallas más chicas, la tabla se desplaza dentro de su propia caja.
3. **Color en la columna Clase:** A, B y C como etiquetas con colores distintos de la paleta de la clínica, la A destacada.
4. **Matriz con datos insuficientes:** cuando menos de la mitad de los ítems vendidos tienen costo, la matriz no muestra los cuadrantes en 0. Muestra un aviso con cuántos ítems faltan por costear y un enlace a «Sin costo».

## Parte B — Costo configurable en servicios

1. **Cada servicio tiene un costo directo configurable** en su ficha del catálogo, de uno de dos tipos:
   - **monto fijo** por servicio (por ejemplo, ₡400 de insumos por baño);
   - **porcentaje del precio** del servicio.
2. Al vender, el monto resultante se **congela en la línea** (costo congelado, defecto 5). Cambiar el costo del servicio no altera ventas anteriores.
3. Las líneas de servicios vendidos antes de configurar el costo quedan como están (sin costo, «incompleto»). Nada se carga hacia atrás.
4. La pantalla «Sin costo» de Rentabilidad permite ir directo a la ficha de cada servicio para cargarle el costo.

## Parte C — Costo estándar de insumos

1. En la ficha del servicio, el costo fijo puede armarse como **lista de insumos estándar**: insumo (producto del inventario o texto libre), cantidad por servicio y costo unitario, con la suma como costo del servicio. Si el insumo es un producto del inventario, el costo unitario se toma de su costo de referencia, con conversión de unidad (por ejemplo, galón → ml).
2. En esta etapa **no descuenta inventario**: es solo para calcular el costo. El descuento de inventario por receta es una etapa posterior (anotada en el BACKLOG).

## Fuera de alcance
Comisiones y el pago del groomer: no tocar el módulo de comisiones. La receta con descuento de inventario. No cargar costos en Medicavet: los carga la clínica.

## Cierre
- Verificadores: configurar costo fijo, porcentual e insumos en un servicio de la Clínica Demo, venderlo, cambiar el costo y comprobar que la venta anterior conserva su costo; la matriz muestra el aviso con pocos ítems costeados.
- Prueba en el navegador en la Clínica Demo, describiendo qué se vio.
- Respaldo antes de migrar, verificadores y `tsc`, despliegue en la ventana nocturna, «GitHub al día».
- Informe de máximo ocho líneas: qué quedó, cómo lo pruebo y si está desplegado. Dice «listo para que Miguel lo pruebe». Al terminar, detente.
