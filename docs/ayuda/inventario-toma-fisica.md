# Contar el inventario: buscar, filtrar y contar por partes

## Para qué sirve

Recorrer el inventario **con la caja en la mano** sin tener que mirar una lista de mil cuatrocientas
filas. La pantalla de la toma física tiene buscador, filtros y conteo por grupos, y el avance dice
siempre cuánto falta.

También define **quién hace qué**: contar y dar por buena la diferencia son dos actos distintos, de
dos personas distintas.

## Cuándo se usa

En cualquier conteo periódico: el total de una bodega, o un grupo por vez. Para la primera toma de
una bodega —la que fija la existencia de partida— vea
[La toma inicial del inventario y su planilla](inventario-toma-inicial-y-planilla.md).

## Quién puede usarla

Son **tres permisos distintos**, y esa separación es el control:

| Permiso | Qué habilita | Quién lo trae |
|---|---|---|
| **Ver el inventario** | Entrar y mirar, sin tocar | Casi todo el personal |
| **Contar en una toma física** | Cargar cantidades en un conteo abierto | Recepción, farmacia, caja, asistente, administrador |
| **Cerrar la toma física y aprobar su ajuste** | Dar por buena la diferencia | **Solo el administrador** |

**Quien contó no puede cerrar esa toma ni aprobar su ajuste**, aunque sea administrador. Si usted
anotó aunque sea una línea, el sistema se lo dice con el número de líneas que contó y pide que la
cierre otra persona. No hay forma de saltarlo: un control que se salta con un clic no es un control.

## Paso a paso

### Contar un grupo en vez de todo

1. **Inventario** › **Toma física**.
2. Elija la **bodega**.
3. En **Contar un grupo**, abra la lista **Qué grupo**. Trae los grupos que existen de verdad, con
   **cuántos productos tiene cada uno**: «Línea: Farmacia (992)», «Línea: Pet shop (417)». No se
   escribe a mano.
4. **Contar el grupo**. El conteo abre **solo** esos productos: lo demás ni aparece ni se toca.

### Encontrar un producto

Escriba en **Buscar** el **nombre**, el **código** o el **código de barras** —los tres en la misma
caja—. La lista se reduce, **salta a la fila** y deja el **cursor en «Contado»**: lo siguiente es
teclear la cantidad.

Con **Enter** se anota y se salta a la fila siguiente, sin soltar el teclado.

### Ver solo lo que importa

El filtro **Mostrar**:

- **Solo sin contar** — lo que falta.
- **Solo con diferencia** — lo que no cuadra, para revisarlo antes de cerrar.
- **Contados por mí** — lo que anotó usted, cuando cuentan dos personas a la vez.

### El avance

Arriba de la lista: **«Contados 120 de 1 409»**, con su barra, cuántos faltan, cuántos tienen
diferencia y cuántos contó usted. Cuenta **todo el conteo**, no lo que el filtro está mostrando: la
pregunta de quien cuenta es «cuánto me falta», no «cuánto me falta de lo que estoy viendo».

### Contar a ciegas

Es una **política de la clínica** (*Administración* › *Políticas* › *Inventario* › «Conteo a
ciegas»). Encendida, **quien cuenta no ve «Decía el sistema»**: escribe lo que ve en el estante. La
columna no viaja al navegador, así que no hay forma de espiarla.

Los dos números se comparan después, al revisar las diferencias con el filtro **Solo con
diferencia**, antes de pedir el ajuste.

### La planilla respeta el filtro

**Descargar la planilla** baja lo que está viendo, no las mil cuatrocientas filas. El archivo lo
dice en su encabezado: «PLANILLA FILTRADA: …», para que nadie cuente media bodega creyendo que
contó toda.

Subir la planilla llena **cuenta como contar**: queda con su nombre, igual que si lo hubiera
tecleado.

### Cerrar

**Cerrar y pedir el ajuste** lo hace el administrador —y no uno que haya contado—. El cierre genera
hasta dos ajustes, sobrantes y faltantes, y cada uno pasa por el umbral de aprobación de la
clínica.

Si usted no tiene ese permiso, en vez del botón ve **«Cierra la toma el administrador de la
clínica»**.

## Un ejemplo con números

Medicavet tiene **1 409 productos** en la bodega principal. La recepcionista cuenta la farmacia un
martes: elige **«Línea: Farmacia (992)»**, cuenta 320 líneas en la tarde y el avance queda en
«Contados 320 de 992».

Al día siguiente filtra **Solo sin contar** y sigue por donde iba. Cuando termina, filtra **Solo con
diferencia**: 14 líneas no cuadran.

La administradora entra, revisa esas 14, y **cierra la toma**. La recepcionista no podría haberla
cerrado: contó 992 líneas, y el sistema se lo habría dicho con ese número.

## Qué pasa después

- Las líneas **sin contar no se tocan**: no contar algo no es decir que hay cero.
- Las diferencias salen como **ajustes con motivo «Diferencia de conteo»**, visibles en
  [Registrar un movimiento de inventario](inventario-movimientos.md).
- Cada línea guarda **quién la contó y cuándo**, y eso es lo que sostiene la regla de que quien
  contó no cierra.

## Preguntas frecuentes y errores comunes

**Entré a Toma física y está todo deshabilitado.**
Tiene permiso de ver y no de contar. La pantalla lo dice arriba: pida a la administración el permiso
«Contar en una toma física».

**Conté yo y soy la administradora: no me deja cerrar.**
Es a propósito. Quien cuenta no aprueba su propia diferencia. Que la cierre otra persona con el
permiso; si en la clínica no hay otra, cuente con otra cuenta y cierre con la suya.

**La lista dice que encontró más de las que muestra.**
Hay un tope de filas por pantalla. Acote la búsqueda o cuente por grupos: es más rápido, y es la
forma en que el conteo se puede hacer de a partes.

**Los productos aparecen «sin clasificar» y la única categoría es «vacunas».**
El catálogo que vino de Digital Vet **no trajo familia ni categoría** —el archivo de origen las trae
en blanco—. Por eso los grupos que ofrece la lista hoy son las **líneas de negocio** (farmacia y pet
shop), que sí están cargadas. Clasificar el catálogo se hace desde
[Clasificar productos](inventario-clasificar-productos.md).

**Conté en cajas y el sistema lleva unidades.**
En la pantalla, la columna **Se contó en** deja elegir la presentación y el sistema convierte. En la
planilla no: ahí se cuenta en la unidad base, que es la que imprime.
