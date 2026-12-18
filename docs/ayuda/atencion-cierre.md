<!-- ayuda preguntas="qué pasa cuando firmo la consulta|qué pasa al cerrar la atención|puedo corregir una consulta ya firmada" -->
# Cerrar la atención

## Para qué sirve

Es el momento en que todo lo que se hizo en la consulta **pasa a ser real**: los cargos van a
caja, el inventario se descuenta, los avisos quedan programados, el control se agenda y la receta
se firma. Pasa todo junto o no pasa nada.

En la clínica se dice **«firmar la consulta»** o «cerrar la consulta»: es esto.

## Cuándo se usa

Al terminar la consulta, cuando ya está escrito lo que se encontró y cargado lo que se hizo.

## Quién puede usarla

Solo un **médico**: la atención lleva su firma.

## Paso a paso

1. En la pestaña **Atención actual**, clic en **Cerrar la atención** (atajo **Alt+C**).
2. **Lea el resumen.** Dice exactamente lo que va a pasar:
   - los [cargos](glosario.md#cargo) que van a caja, uno por uno, con su total;
   - qué sale del inventario y **de qué [lote](glosario.md#lote)**;
   - los avisos que quedan programados y para cuándo;
   - el control que se agenda, si indicó uno;
   - la receta que se firma y cuántas de sus líneas se entregan acá.
3. Si algo no está bien, **Seguir editando**.
4. Si está, **Cerrar y firmar**.

## Un ejemplo con números

La consulta de Toby del 26 de noviembre de 2026 cierra con esto:

| Qué | Cuánto |
|---|---|
| Consulta general | ₡25 000 |
| Curación de herida | ₡8 000 |
| Vacuna polivalente canina — Dosis | ₡14 500 |
| Desparasitante interno — Tableta | ₡4 500 |
| Amoxicilina 500 mg — Caja de 20 tabletas | ₡9 000 |
| **Total** | **₡61 000** |

Y además: sale una dosis del lote **VP-2026-B**, una tableta del **DES-2026-A** y una caja de
amoxicilina; quedan programados el refuerzo de la vacuna para el **26/11/2027** y la
desparasitación para el **26/02/2027**; se agenda el control del **11/12/2026**; y se firma la
receta con sus dos líneas.

El IVA no está en ese total: lo calcula la caja al cobrar, con la tarifa de cada ítem.

## Qué pasa después

- La [cuenta](glosario.md#cuenta) queda **abierta en caja** con sus cargos, lista para cobrar. El
  cliente puede pagar ese día o quedar con la cuenta abierta.
- El inventario ya está descontado.
- La cita de hoy queda **completada** y la atención, **firmada**.
- **No se edita más.** Una corrección posterior es una [adenda](glosario.md#adenda).

## Preguntas frecuentes y errores comunes

**El resumen dice «Falta la evaluación», en amarillo.**
Es un aviso, no un freno: **la atención se cierra igual**. Lo que falte queda escrito en la
consulta, que aparece marcada para revisarla después. Si puede escribir la evaluación ahora,
hágalo —es lo que queda en el expediente—; si tiene al paciente adelante, cierre y complétela
luego con una [adenda](glosario.md#adenda).

**¿Qué significa que la consulta quedó «cerrada incompleta»?**
Que se firmó con algo sin llenar: la evaluación, el diagnóstico, un hallazgo sin describir, o una
receta sin confirmar. La consulta está cerrada de verdad —la cuenta se generó, el inventario se
descontó y los avisos quedaron programados—; la marca sirve para encontrarla después y terminarla.

**Dice que hay sistemas marcados anormales sin describir el hallazgo.**
Marcar un sistema como anormal sin decir qué se encontró no sirve de nada. La fila queda resaltada
en rojo hasta que escriba el hallazgo. Tampoco impide cerrar: queda anotado.

**¿Hay algo que impida cerrar?**
Dos cosas, y ninguna es clínica: que la atención **ya esté cerrada**, y que quien está mirando
**no sea médico** —la firma la pone quien puede firmar—. Todo lo demás avisa y deja seguir.

**Cerré dos veces sin querer.**
No pasa nada: el segundo cierre no vuelve a cobrar ni a descontar. El sistema lo reconoce y avisa
que ya estaba cerrada.

**¿Y si el cliente no paga hoy?**
No importa para el cierre. Los cargos quedan en su cuenta; caja los cobra cuando corresponda.
