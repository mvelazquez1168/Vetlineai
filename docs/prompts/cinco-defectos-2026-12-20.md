# Cinco defectos — 2026-12-20

Trabaja los cinco en este orden. Cada uno se prueba en el navegador (en la Clínica Demo o en Medicavet Pruebas, nunca con datos de Medicavet) antes de darlo por listo.

## 1. Lote obligatorio en medicamentos controlados (D-042)
- El lote se exige **al agregar la línea** de un medicamento controlado (en la atención, en la caja o donde se registre), no al cerrar la atención.
- Sin lote no se puede agregar la línea, y el mensaje lo dice junto al campo.
- El cierre de la atención sigue sin trabarse.
- Dime si hoy existen asientos del libro de controlados sin lote en Medicavet (solo la cantidad; no los modifiques).

## 2. Condición corporal con escala configurable
- La clínica elige la escala: 1–5 o 1–9. Medicavet usa 1–5.
- El campo muestra la escala al lado («__ / 5»), acepta medios puntos con coma o punto (3,5) y rechaza lo que quede fuera de la escala, marcándolo en el campo.
- Si alguien escribe «3/5», se interpreta como 3 en escala de 5.
- Cada valor guardado conserva su escala, para que un 3/5 nunca se lea como 3/9.

## 3. Factura de proveedor digitada con líneas de detalle
- Cada línea: tipo (producto, servicio u otro), descripción, cantidad, precio unitario y tarifa de IVA.
- Si es producto, se enlaza con el inventario: suma a la existencia y actualiza el costo.
- El total y el IVA salen de la suma de las líneas; no se digitan.
- El «Tipo» no viene marcado por defecto como «01 — Factura electrónica».
- Cuando llega el XML del proveedor y se une con la digitada, las líneas del XML mandan.
- La pantalla tiene que funcionar aunque la clínica tenga apagado el módulo de facturación electrónica (Medicavet lo tiene apagado): registrar compras de proveedores no depende de emitir comprobantes.

## 4. Gastos recurrentes
- Al registrar un gasto, una opción «Repetir», con frecuencia (mensual, trimestral o anual) y día.
- Una lista de los recurrentes activos que se pueda editar, pausar y borrar.
- «Generar los recurrentes del mes» los crea sin duplicar aunque se presione dos veces.

## 5. Costo congelado en cada venta
- `vta_cargos` guarda el costo de cada línea al momento de la venta: el del movimiento de inventario si lo hay; si no, el costo de referencia vigente ese día.
- Los reportes de rentabilidad, Pareto, matriz y exportaciones usan solo ese costo congelado, nunca el costo actual del catálogo.
- Las líneas históricas sin costo quedan sin costo (incompletas), sin carga hacia atrás. No se cargan costos en Medicavet.
- Un verificador comprueba que cambiar el costo de referencia no altera el margen de ventas pasadas.

## Cierre
- Respaldo antes de cada migración. Verificadores de los módulos que toques y `tsc` del frontend antes de desplegar.
- Despliega dentro de la ventana nocturna (hasta las 06:30); Medicavet abre el lunes.
- «GitHub al día» al final.
- Trabaja de corrido, sin detenerte a preguntar: si algo no está claro, toma la decisión razonable y anótala. Detente solo ante una decisión irreversible sobre datos de Medicavet o una contradicción real.
- Informe de máximo diez líneas, uno o dos por defecto: qué quedó, cómo lo pruebo y si está desplegado. Dice «listo para que Miguel lo pruebe», no «resuelto».
- Al terminar, no empieces nada más.
