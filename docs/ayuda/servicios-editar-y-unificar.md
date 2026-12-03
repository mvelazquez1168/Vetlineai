# Servicios: editar, desactivar y unificar duplicados

## Para qué sirve

Corregir un servicio que ya existe —el nombre, el precio, la duración, el CABYS— **sin tener que
crear otro**. Y juntar los que se cargaron dos veces.

Hasta ahora el catálogo era de una sola dirección: se creaba un servicio y no había forma de
tocarlo. Para arreglar un error de tipeo había que crear uno nuevo, y así es como aparecen dos
«Consulta general» con códigos distintos.

## Cuándo se usa

Cuando cambia un precio, cuando alguien detecta un nombre mal escrito, cuando hay que poner el
CABYS que faltaba, o cuando se deja de ofrecer un servicio.

## Quién puede usarlo

Quien tenga el permiso de **editar catálogos**. Sin ese permiso la pantalla se ve, pero no deja
guardar. Crear un servicio ahora pide el mismo permiso: antes no pedía ninguno.

## Paso a paso

1. **Inventario** › **Servicios**.
2. Clic en el nombre del servicio, o en **Editar** al final de la fila.
3. Se abre el mismo formulario de *Nuevo servicio*, con los valores actuales.
4. Cambie lo que haga falta y **Guardar**.

La **receta de insumos** —lo que el servicio consume cada vez— quedó en su propio botón,
**Receta**. Antes era lo único que se abría al tocar la fila.

### Lo que el formulario le dice antes de guardar

- **En cuántos paquetes está**, del catálogo y vendidos.
- **Cuántos tipos de cita** lo usan.
- **Cuántos cargos** tiene en el historial.
- **En qué listas de precio** tiene un precio propio, y la opción de ajustarlas en el mismo
  porcentaje.
- **El historial de precios**: fecha, precio anterior, precio nuevo y quién lo cambió.

### Qué pasa con lo que ya existe

| Si cambia… | Rige para | No toca |
|---|---|---|
| **Nombre y descripción** | todo lo nuevo | facturas, tiquetes, cuentas cobradas y atenciones cerradas: **conservan el texto con el que se emitieron** |
| **Precio** | lo que se agregue desde ahora | lo ya cargado en una cuenta abierta o en un presupuesto |
| **CABYS y tarifa** | los comprobantes nuevos | los emitidos |
| **Duración** | las citas nuevas | las ya agendadas |
| **Código** | todo | el código anterior **queda guardado como alias** |

Un comprobante emitido no se reescribe. Eso no es una limitación: es lo que hace que una factura
siga diciendo lo que decía el día que se entregó.

### Desactivar un servicio

Quite la marca **Activo**. El servicio:

- **deja de aparecer** en caja, en agenda y en los paquetes nuevos;
- **se conserva** en el historial y en los reportes;
- si está en paquetes ya vendidos, esos se pueden seguir usando hasta agotarse, pero no se podrá
  vender uno nuevo con ese componente.

Para volver a verlo en la lista, ponga el filtro **Estado: inactivos** o **todos**.

### Unificar duplicados

Arriba de la lista aparece **Posibles duplicados** cuando dos servicios tienen el mismo nombre
—sin contar tildes ni mayúsculas— o el mismo CABYS con el mismo precio.

1. **Unificar**.
2. Elija **cuál se queda**. Se propone el que tiene más cargos en el historial, que es el que la
   gente reconoce; se puede cambiar.
3. Escriba el **motivo**.
4. Confirmar.

Qué pasa:

- **se mueven al que queda**: los componentes de paquete, la receta de insumos, los precios de
  lista, los tipos de cita y las reglas de comisión;
- **no se mueve el historial**: los cargos, los comprobantes y las atenciones siguen como están.
  Los reportes suman los dos;
- el otro servicio **se desactiva** y queda marcado «reemplazado por…».

**Nada se borra**, y la unificación queda registrada con quién la hizo, cuándo y por qué.

## Qué pasa después

El cambio se ve de inmediato en caja, agenda y paquetes. Los documentos viejos no se mueven.

## Preguntas frecuentes

**Cambié el precio y la cuenta que estaba abierta sigue con el viejo.**
Es lo correcto: el precio con el que entró una línea es un hecho. El precio nuevo rige para lo que
se agregue desde ahora.

**Cambié el nombre y la factura de ayer sigue diciendo el anterior.**
También es lo correcto. Un comprobante emitido no se reescribe.

**«Ya hay un servicio con el código X».**
El código no se repite dentro de la clínica, sin importar mayúsculas: `S-CONSULTA` y `s-consulta`
son el mismo. Busque el otro servicio con ese código: puede ser justamente el duplicado que
conviene unificar.

**Cambié el código. ¿Se rompe algo?**
No: todo lo que depende de un servicio lo hace por su identificador interno, no por el código. El
código anterior queda guardado como alias, para que una lista impresa o una importación lo sigan
encontrando.

**No aparece el botón Guardar habilitado.**
Faltan el código o el nombre; los dos son obligatorios. Si el formulario entero se ve pero no
guarda, es el permiso de editar catálogos.

**Unifiqué dos servicios y el reporte de ventas no cambió.**
No tiene que cambiar el total: los cargos viejos siguen donde estaban y los reportes los suman
bajo el servicio que quedó.

**Dos servicios se parecen pero no son lo mismo.**
No los unifique. La pantalla solo marca el mismo nombre exacto o el mismo CABYS con el mismo
precio, justamente para no sugerir juntar «Consulta general» con «Consulta de control».
