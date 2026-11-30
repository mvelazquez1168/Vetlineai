# Qué pedir, qué está parado y qué se perdió

## Para qué sirve

Para las cinco preguntas del inventario que no se contestan mirando las existencias:

1. **¿Qué pocos productos explican la plata?** (el ABC)
2. **¿Cuánto me dura lo que tengo?** (rotación y días de cobertura)
3. **¿Qué está dormido y cuánta plata es?** (stock muerto)
4. **¿Cuántas ventas perdí por no tener?** (quiebres)
5. **¿Qué tengo que pedir esta semana y cuánto?** (mínimos y máximos sugeridos)

Las existencias dicen *cuánto hay*. Esto dice *qué hacer*.

## Cuándo se usa

El ABC y el stock muerto, una vez al mes. «Qué pedir», todas las semanas, antes de llamar al
proveedor.

## Quién puede usarlo

| Qué | Permiso | Quién lo tiene por omisión |
|---|---|---|
| Ver estos diagnósticos | `inventario.ver` | Dirección, farmacia, caja y recepción |

Se llega desde *Inventario*, y el asesor de gestión contesta las mismas preguntas con la misma
cifra.

## Los cinco conceptos, explicados

### ABC: dos letras por producto, no una

Los productos se ordenan por lo que aportan y se cortan en tres grupos: **A** hasta el 80 %
acumulado, **B** hasta el 95 %, **C** el resto. Se hace **dos veces**:

- **ABC por margen** — qué productos dejan la plata.
- **ABC por valor en stock** — qué productos *tienen* la plata quieta en la bodega.

Un producto **A de valor y C de margen** es el peor caso del inventario: mucha plata dormida y poco
que gana. Con una sola letra no se ve.

### Rotación y días de cobertura

**Días de cobertura** es la cifra útil: «me queda para 8 días» se entiende sin saber qué es la
rotación. Se calcula con el ritmo de venta del período.

Un producto **sin ventas no tiene cobertura**: la celda dice «—», no «infinito» ni «0».

### Stock muerto y capital inmovilizado

«Parado» es **sin ninguna salida en 90 días** (se configura en *Políticas*). El capital
inmovilizado está valorado **al costo**, no al precio de venta: es la plata que la clínica ya pagó.

Un producto que **nunca salió** aparece con «nunca salió», no con 0 días. Es el peor caso y un cero
lo mezclaría con lo que salió hoy.

### Quiebres: una reconstrucción, no un registro

Nadie asienta «vino un cliente, pidió el antipulgas y no había». Esa venta perdida **no está en
ninguna tabla** y no puede estar.

Lo que el sistema hace es **reconstruir el saldo día por día** desde los movimientos y contar los
días en que el producto estuvo en cero. Después estima lo que se habría vendido con la velocidad de
los días en que **sí** había.

Por eso dice **«estimada»** y trae el método al lado. No supone que el cliente habría comprado
igual ni que se fue a otra clínica: dice cuánto se habría vendido al ritmo propio.

### Mínimos y máximos sugeridos

> **Mínimo** = consumo diario × (plazo de entrega + días de seguridad)
> **Máximo** = mínimo + consumo de 30 días

**El plazo de entrega se mide, no se supone**: es la mediana de los días entre que la orden se envió
y se recibió, por proveedor. Si un proveedor todavía no tiene órdenes recibidas, la fila lo dice y
se usa el promedio de la clínica.

Los **días de seguridad** salen de los parámetros del inventario (7 por omisión).

## Un ejemplo con números

La clínica de doña Marcela, en junio:

| Producto | En stock | Costo | Vendió | Margen | ABC margen | ABC valor |
|---|---|---|---|---|---|---|
| Antipulgas | 10 | ₡1 000 | 20 | ₡40 000 | **A** | B |
| Shampoo | 20 | ₡4 000 | 0 | ₡0 | C | **A** |
| Alimento | 0 | ₡2 500 | 10 | ₡25 000 | A | C |

Tres lecturas distintas:

- el **antipulgas** es el que deja la plata: no tocarle el precio;
- el **shampoo** tiene ₡80 000 dormidos y nunca salió: hay que ofrecerlo o dejar de comprarlo;
- el **alimento** quedó en **cero el día 5** y estuvo 26 días sin stock. Al ritmo de los días en
  que había (2 unidades por día) se dejaron de vender unas 52 unidades: **₡260 000 estimados**.

Y «qué pedir»: el antipulgas vende 0,67 por día, el proveedor entrega en **3 días medidos** y la
clínica usa 7 de seguridad, así que el mínimo es ⌈0,67 × 10⌉ = **7** y el máximo 7 + 20 = **27**.
Con 10 en stock, todavía no hay que pedir.

## Qué pasa después

- **Ninguna de estas cifras se guarda: se recalculan.** Un ABC guardado es un ABC del mes pasado.
- Desde el asesor de gestión, «qué pedir» puede **generar una orden de compra sugerida** con un
  botón. Nace **sugerida**: hay que revisarla y aprobarla, y no se manda a nadie.
- Una orden es **de un solo proveedor**. Si la lista trae productos de varios, el sistema arma la
  del que más líneas tenga y dice cuántas quedaron afuera.

## Preguntas frecuentes y errores comunes

**La rotación me parece rara.**
El denominador es el stock de **hoy**, no el promedio del período: el sistema no guarda el valor del
inventario día por día. Sirve para comparar productos entre sí, que es la pregunta; no es un
indicador contable.

**Un producto de temporada me aparece como parado.**
Noventa días es un trimestre. Si la clínica vende por temporada, suba el parámetro en
*Administración › Políticas › Días sin movimiento para considerar un producto parado*.

**La venta perdida me parece alta.**
Es una estimación al ritmo de los días con stock. Si ese ritmo fue excepcional —una promoción, por
ejemplo—, la estimación lo arrastra. El método está escrito al lado del número justamente para que
se pueda discutir.

**No tengo el plazo de entrega de mi proveedor.**
Se mide solo, a partir de la primera orden que se envíe y se reciba en el sistema. Hasta entonces la
fila dice que el plazo no está medido.

**¿Por qué un producto sin costo no aparece en el ABC por margen?**
Aparece, con margen cero, y por eso cae en C. Para que su margen sea real hay que cargarle el costo
de compra: la lista de ítems sin costo está en *Finanzas › Resultados y rentabilidad › Sin costo*.

## Glosario

- **ABC** — Clasificar los productos en tres grupos según cuánto aportan: A el 80 %, B el 15 %, C el
  5 %.
- **Rotación** — Cuántas veces al año se vende el inventario que se tiene.
- **Días de cobertura** — Cuántos días dura la existencia al ritmo de venta del período.
- **Stock muerto** — Producto con existencia y sin salidas en los últimos N días.
- **Capital inmovilizado** — Lo que vale, al costo, el stock que no se mueve.
- **Quiebre** — Un día con el producto en cero.
- **Días de seguridad** — El colchón sobre el plazo de entrega, para que un atraso del proveedor no
  deje a la clínica sin producto.
