# Vetline Clinic — Reportes básicos

> Para la **Principal**. Primero un relevamiento corto y después la construcción, sin esperar
> confirmación entre una y otra, salvo contradicción, decisión irreversible o un tamaño mucho mayor
> que el supuesto. **Despliega solo fuera del horario de Medicavet** (después de las 19:00 o antes de las 7:00).

## Para qué

Que cualquier clínica tenga, en un solo lugar (**Reportes**), los reportes que una veterinaria espera
encontrar el primer día, con filtros, exportación y detalle. Hoy hay piezas sueltas en Reportes, Ventas y
estacionalidad, Resultados y rentabilidad, alertas de inventario y otras pantallas: hay que saber qué
existe antes de construir, para no duplicar.

## Etapa 1 — Relevamiento (`docs/reportes/relevamiento-reportes-basicos-<fecha>.md`)

Para cada reporte de la lista de abajo, una fila con:

| Reporte | ¿Existe? (sí / a medias / no) | Dónde (ruta y pantalla) | Qué le falta frente a lo pedido | Fuente de datos (tablas) | Tamaño estimado |

Más: qué componentes comunes ya existen para filtros de fecha, exportar a Excel y PDF con el logo
de la clínica, y el clic de una cifra a su detalle, para reutilizarlos.

No construyas nada en esta etapa. Al terminarla, sigue con la etapa 2.

## Etapa 2 — Construcción

### El marco común (antes que los reportes)

- **Una sola pantalla Reportes** con un catálogo agrupado por área (Ventas, Caja, Inventario, Compras,
  Cuentas por pagar y finanzas, Clínica, Clientes), un buscador y favoritos por persona. Lo que ya
  existe en otra pantalla se **enlaza** desde el catálogo, no se copia.
- Cada reporte tiene: **rango de fechas** con atajos (hoy, esta semana, este mes, mes anterior, este
  año, personalizado), los **filtros** que le corresponden (médico, línea de negocio, bodega, proveedor,
  medio de pago, cajero), **totales** arriba, la tabla ordenable, **exportar a Excel y a PDF** con el logo
  y el nombre de la clínica, el período y los filtros aplicados, y **clic en una cifra → su detalle**
  (la cuenta, la atención, el movimiento, el cliente) donde tenga sentido.
- Fechas y cortes por día en la zona horaria de la clínica (la regla del V-011).
- Cada reporte declara su **permiso**: quien no lo tiene no lo ve en el catálogo. Los de costos,
  márgenes y finanzas, solo para quien ya tiene «Ver costos y márgenes» o «Ver finanzas».
- Preparado para varias sedes: el filtro por sede se agrega cuando se una la rama de Multisede; no lo
  construyas, pero no lo hagas imposible.

### Los reportes, en este orden

**Primero los ★, que Medicavet puede usar hoy** (sus ventas, expediente y clientes ya están cargados):

Ventas
1. ★ Ventas por rango de fecha: total, cantidad de cuentas y ticket promedio, por día, semana o mes.
2. ★ Ventas por producto o servicio: cantidad, monto y margen, de mayor a menor.
3. ★ Ventas por línea de negocio (consulta, grooming, farmacia, cirugía, laboratorio…).
4. ★ Ventas por médico o vendedor.
5. ★ Ventas por cliente: monto y frecuencia de compra.
6. Descuentos otorgados: quién, a qué cliente, monto y motivo.
7. Comparativo de períodos: este mes contra el mismo mes del año anterior, por línea.

Clínica
8. ★ Atenciones por período, médico y tipo.
9. ★ Vacunas y desparasitaciones aplicadas.
10. ★ Preventivos vencidos y por vencer (a quién llamar), con el mismo criterio de la vista `preventivos_vigentes`.
11. ★ Estudios de laboratorio por período y tipo (p. ej. hemogramas, sueltos y dentro de perfiles).
12. Medicamentos controlados: libro por sustancia y arqueos (reutiliza lo que ya existe).

Clientes
13. ★ Clientes nuevos por período.
14. ★ Clientes que no regresan: sin visita en 6 o 12 meses (parámetro).
15. ★ Clientes con datos incompletos: sin teléfono, sin correo o sin especie.
16. Efectividad de recordatorios y campañas: enviados, abiertos y cuántos volvieron.
17. Paquetes vendidos y saldos por consumir.

**Después los que dependen de caja, inventario y facturación** (Medicavet los enciende en enero; se
prueban en Clinica Demo Vetline):

Caja
18. Cierre de caja por sesión: efectivo, tarjeta, SINPE y diferencias.
19. Cobros por medio de pago y por cajero.
20. Cuentas abiertas y por cobrar, por antigüedad.
21. Anulaciones y devoluciones, con quién las hizo y quién aprobó.

Inventario
22. Existencias por bodega, con costo y valor total.
23. Productos bajo el mínimo, con la cantidad sugerida a pedir.
24. Productos por vencer, por lote, a 30, 60 y 90 días.
25. Productos sin movimiento: valor de la mercadería parada.
26. Kárdex de un producto.
27. Valor del inventario a una fecha.
28. Mermas y ajustes, con quién y por qué.

Compras y proveedores
29. Compras por proveedor y período.
30. Órdenes pendientes de recibir.
31. Historial de costos de un producto.

Cuentas por pagar y finanzas
32. Facturas por vencimiento: vencidas, por vencer esta semana y este mes, con totales por proveedor.
33. Pagos realizados por período y medio de pago.
34. Gastos por categoría.
35. Estado de resultados del mes (reutiliza Resultados y rentabilidad si ya lo da).
36. IVA del período: cobrado contra pagado.

## Verificación

- Un verificador `npm run reportes-basicos` que, para cada reporte, compare su total contra una
  consulta independiente sobre los mismos datos (la suma del reporte = la suma calculada aparte), y
  compruebe el permiso y la exportación a Excel y PDF.
- Pasada visual con capturas de los ★ con datos de Medicavet **en tu base de desarrollo** (nunca
  exportes datos reales al repo) y de los demás en Clinica Demo Vetline.
- Una entrada en el manual de ayuda (`docs/ayuda/`) por grupo de reportes, y que el asesor y la
  tecla A sepan dónde está cada uno.

## Informe

`docs/reportes/reportes-basicos-<fecha>.md`: qué se construyó, qué se enlazó de lo existente, qué quedó
pendiente y por qué. Commit por grupo de reportes.
