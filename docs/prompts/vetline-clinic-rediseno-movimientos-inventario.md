# Vetline Clinic — Rediseño de Inventario › Movimientos: un selector y un solo formulario

> **Prioridad:** cuando Miguel lo indique. Inventario sigue en Digital Vet hasta enero; esto entra antes de que Medicavet lo use.

## El problema

`frontend/src/pages/inventario/MovimientosInventario.tsx` muestra tres tarjetas lado a lado —Salida manual, Traslado entre bodegas y Ajuste—, cada una con su propio formulario, y debajo la tabla de ajustes. Según el movimiento, el usuario tiene que saber en cuál de las tres columnas llenar. Además, «Salida manual» esconde cuatro tipos (merma, consumo interno, baja por vencimiento, devolución a proveedor) dentro de un desplegable, y «Ajuste» otros dos (positivo y negativo).

## Relevamiento ya hecho (no perder nada de esto)

- **Salida manual:** tipo (`merma`, `consumo_interno`, `vencimiento`, `devolucion_proveedor`), producto, bodega, cantidad en unidad base, motivo y detalle cuando el motivo lo exige. El lote lo elige el sistema por vencimiento (FEFO) y reparte si no alcanza uno.
- **Traslado:** producto, bodega de origen, bodega de destino y cantidad; los dos movimientos quedan ligados.
- **Ajuste:** dirección (positivo o negativo), producto, bodega, cantidad, motivo y detalle. Por encima del umbral de la clínica queda pendiente de aprobación de un administrador y no mueve stock hasta entonces.
- **Tabla de ajustes:** pendientes, aprobados y rechazados, quién pidió y quién resolvió; el administrador aprueba o rechaza ahí.
- **Enlaces que llegan a esta pantalla y tienen que seguir funcionando:** `?producto=`, `?tipo=` (los cuatro tipos manuales), `?accion=traslado|ajuste|movimiento` y `?ver=aprobaciones`.
- Defecto de texto: la etiqueta «Decí cuál» está en voseo; va en usted («Indique cuál»).

## Lo que tiene que quedar

1. **Paso 1 — «¿Qué necesita registrar?»**: un selector con los **siete** movimientos como opciones de primer nivel, cada una con su ícono, su nombre y una línea que explica cuándo usarla:
   - Ajuste positivo — «hay más de lo que dice el sistema»;
   - Ajuste negativo — «hay menos de lo que dice el sistema»;
   - Merma — rotura, derrame o pérdida;
   - Consumo interno — lo que usa la clínica y no se vende;
   - Traslado entre bodegas;
   - Baja por vencimiento;
   - Devolución a proveedor.
   En pantalla ancha, una fila de tarjetas o botones segmentados; en pantalla angosta, un desplegable. El seleccionado queda marcado con claridad.
2. **Paso 2 — un solo formulario**, que muestra solo los campos de ese movimiento, con los mismos datos y reglas de hoy. El botón dice lo que hace («Registrar merma», «Trasladar», «Pedir ajuste»). Al cambiar de movimiento, los datos comunes (producto, bodega, cantidad) se conservan.
3. **Panel de impacto al lado del formulario**, que se actualiza al elegir producto, bodega y cantidad:
   - existencia actual del producto en esa bodega y cómo queda después del movimiento (en el traslado, las dos bodegas);
   - en las salidas, de qué lote o lotes va a salir según FEFO, con su vencimiento;
   - el valor del movimiento y, en los ajustes, si supera el umbral y va a quedar esperando aprobación, **antes** de enviarlo;
   - aviso si la cantidad deja la existencia en negativo.
4. **Debajo, la actividad**: pestañas «Recientes» (los últimos movimientos de cualquier tipo) y «Pendientes de aprobación (n)», con aprobar y rechazar para el administrador como hoy.
5. **Enlaces existentes**: `?accion=` y `?tipo=` preseleccionan el movimiento en el selector; `?producto=` precarga el producto; `?ver=aprobaciones` abre la pestaña de pendientes.
6. Patrones de interfaz de Vetline, textos en usted.

## Pruebas

Los siete movimientos se registran con el formulario único y producen los mismos movimientos en la base que hoy; el ajuste sobre el umbral queda pendiente y lo avisa antes de enviar; FEFO se muestra y coincide con lo que registra el servidor; los enlaces existentes preseleccionan bien; en pantalla angosta el selector pasa a desplegable.

## Informe

Capturas antes y después, qué cambió, resultado de las pruebas. Despliega con el procedimiento habitual. Si necesitas una decisión mía, anótala y sigue con lo demás.
