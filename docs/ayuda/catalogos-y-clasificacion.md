<!-- ayuda preguntas="cómo creo una familia de productos|cómo agrego una marca|dónde están los catálogos de la clínica|cómo clasifico un producto" -->
# Los catálogos de la clínica

## Para qué sirve

Que las listas que el sistema ofrece —familias de productos, marcas, motivos de consulta, tipos de
cliente, vías de administración— sean las de **tu** clínica, y que estén todas en un lugar donde se
puedan encontrar.

## Cuándo se usa

Al empezar, para dejar las listas como la clínica trabaja. Después, cada vez que aparece algo nuevo:
una marca que antes no se vendía, un tipo de corte que la estética empezó a ofrecer.

## Quién puede usarla

**Verlos**, todo el personal. **Editarlos**, quien tenga el permiso *Editar los catálogos de la
clínica*, que por omisión tienen el administrador y farmacia.

## Cómo está organizado

*Administración › Catálogos y cumplimiento › Catálogos*, agrupados en Inventario,
Veterinaria, Recetas, Clientes, Agenda y Documentos.

**Cada catálogo dice dónde se edita.** Los que tienen su propia pantalla en su módulo —bodegas,
servicios, tipos de cita, salas, especies y razas— muestran un botón **Ir a su módulo**. No se
copian acá: dos lugares donde editar lo mismo es cómo una clínica termina con dos listas distintas
de bodegas.

## La clasificación de los productos

Antes era una **categoría en texto libre**. Con texto libre, «Antibióticos» y «Antibiót.» son dos
categorías para la base y una para la clínica, y ningún filtro sirve.

Ahora son cuatro listas:

| Lista | Qué es | Ejemplo |
|---|---|---|
| **Familia** | La clasificación principal | Antiparasitarios |
| **Subfamilia** | Una familia dentro de otra | Antiparasitarios internos |
| **Marca** | De qué laboratorio es | Bayer |
| **Ubicación física** | Dónde hay que ir a buscarlo | Refrigerador de vacunas |

> Lo que ya estaba cargado en la categoría **no se perdió**: cada texto distinto se convirtió en una
> familia de su clínica y los productos quedaron apuntando a ella.

## Paso a paso

1. *Administración › Catálogos y cumplimiento › Catálogos*.
2. Busque el catálogo y **Abrir** (o **Ir a su módulo**, si vive en otro lado).
3. Escriba el valor nuevo y **Agregar**.
4. Para sacar uno de circulación: **Desactivar**.

**Para cargar muchos de una vez**: **Exportar** baja un Excel con las columnas `nombre`, `codigo`,
`orden` y `activo`. Se completa, se vuelve a subir, y el sistema muestra **fila por fila** qué está
bien y qué no antes de cargar nada.

## Un ejemplo

La clínica trae de Digital Vet 180 productos con la categoría «Antiparasitarios» escrita de cuatro
maneras distintas. Al migrar quedaron cuatro familias. En *Catálogos › Familias* se desactivan las
tres mal escritas, se deja «Antiparasitarios», y desde el inventario se reasignan los productos.

A partir de ahí, filtrar el inventario por esa familia trae los 180 y no 47.

## Qué pasa después

- **Nada se borra: se desactiva.** Un valor desactivado desaparece de los selectores y los registros
  viejos lo siguen mostrando. Borrarlo dejaría a diez productos sin clasificación y nadie se
  enteraría hasta filtrar.
- Los **tipos de corte**, los **motivos de consulta** y las **duraciones de receta** aparecen desde
  ese momento en la atención y en la receta.

## Preguntas frecuentes y errores comunes

**«“bodegas” no es un catálogo que se edite acá».**
Es correcto: las bodegas se editan en Inventario. Esta pantalla las enlaza para que no haya que
recordar dónde estaban.

**Subí un Excel y me rechazó tres filas.**
Las otras **sí se cargaron**. Corregí esas tres y vuelva a subirlas: la importación va fila por fila
a propósito, para que un error en la 40 no te haga perder las 39 anteriores.

**Un kit de productos.**
Un producto puede estar hecho de otros —un kit de cirugía, un paquete de vacunas—. Al venderlo se
descuentan sus componentes de sus lotes. El kit **no tiene existencias propias**: lo que se puede
vender es lo que alcanza en los componentes.

**¿Por qué no me deja poner un kit dentro de sí mismo?**
Porque venderlo intentaría descontar infinito. El sistema lo rechaza aunque el ciclo sea largo (A
lleva B y B lleva A).

## Las bodegas

**Inventario › Existencias › Bodegas.** Una bodega es **dónde está guardado** cada producto: la farmacia, el
quirófano, la segunda sede.

- Cada bodega tiene un **código corto** —FARM, QUIR— porque es con lo que se la elige al mover
  stock, y opcionalmente su **sede** y su **responsable**.
- **Una es la principal.** Un movimiento que no elige bodega va ahí; sin una principal no tendría a
  dónde ir, así que el sistema no deja desactivarla sin nombrar otra.
- La lista muestra **qué tiene adentro cada una**. Una bodega con existencia **no se puede
  desactivar**: lo que queda en una bodega inactiva es inventario que nadie va a encontrar.
  Primero se traslada.
- Para mover stock entre bodegas: **Inventario › Movimientos › Traslado**. Queda como una salida y
  una entrada ligadas, con su responsable y su motivo.

## Los insumos de un servicio

**Inventario › Catálogo › Servicios**, en cada servicio. Es la «receta de insumos»: qué consume la clínica
cada vez que presta ese servicio —las gasas de una curación, el sedante de una profilaxis—, con
**cantidad fraccionaria** (0,5 de un frasco).

Sirve para dos cosas:

1. **el costo real del servicio**, que es lo que hace que el margen de la pantalla de rentabilidad
   no sea solo el precio;
2. **la descarga del inventario** al cerrar la atención.

Lo segundo se puede apagar: **Administración › Políticas › «Descargar del inventario los insumos
del servicio»**. Apáguelo si su clínica todavía no lleva esos insumos en el sistema —si no, el
cierre le va a descontar existencias que nunca cargó—. Con la política apagada, el costo del
servicio queda sin la parte de los insumos y las pantallas de rentabilidad lo dicen.

## El catálogo de razas

**Hay uno solo, y es el mismo que usa Vetline Ai** para las predisposiciones raciales. El selector
de raza de la ficha del paciente, de la atención y de cualquier filtro lee de ahí, y la raza se
valida contra la especie: a un gato no se le puede poner «Labrador».

Si una raza no está en el catálogo, se puede dejar el campo vacío: es mejor que escribir una raza
que después nadie puede cruzar con nada.
