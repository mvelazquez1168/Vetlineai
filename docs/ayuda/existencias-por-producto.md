# Existencias por producto

## Para qué sirve

Contestar, en una sola pantalla, la pregunta que más se hace en una clínica: **¿cuánto me queda de
esto, en qué lote está y cuándo vence?**

Antes había que ir al producto, abrirlo y leer su ficha, de a uno. Y el grupo **Existencias** abría
en **Bodegas**, que dice «136 producto(s) · 9 714 unidades» —cuánto hay en total, no cuánto hay de
qué—.

## Cuándo se usa

Antes de pedirle a un proveedor, antes de prometerle a un cliente que hay, y cuando alguien
pregunta por teléfono si queda.

## Quién puede usarla

Todo el personal que entra a Inventario. **No escribe nada**: no tiene un solo botón que mueva
stock, así que no hace falta ningún permiso especial para mirar.

## Paso a paso

1. **Inventario** › **Existencias** › **Por producto**.
2. Escriba en **Buscar** el nombre o el código. Filtra mientras escribe y no distingue tildes.
3. **Bodega**: con «Todas las bodegas» ve el total; al elegir una, las cantidades son **las de esa
   bodega**, no el total con el nombre de la bodega al lado.
4. **Solo lo que tiene existencia** viene marcado. Desmárquelo para ver también lo que está en cero
   —«no me queda» también es una respuesta—.
5. Clic en **N lote(s) — ver** para abrir el desglose: lote, bodega, vencimiento y cantidad.
6. Clic en el nombre del producto para abrir su ficha.

## Un ejemplo con números

Se escribe «amoxi»:

```
3 producto(s) · 629 unidades

Amoxicilina + clavulánico 250 mg (tableta)   380 unidad   1 lote(s)   17 NOV 2027
Amoxicilina + clavulánico 500 mg (tableta)   240 unidad   1 lote(s)   01 ENE 2028
Amoxicilina LA inyectable 50 ml                9 unidad   1 lote(s)   15 FEB 2028
```

Al abrir el primero: `Lote L-DEMO-087 · Bodega principal · 17 nov 2027 · 380 unidad`.

## Qué pasa después

- Nada: la pantalla solo mira.
- Un producto **bajo su mínimo** sale con la existencia en rojo y el mínimo debajo, y el encabezado
  dice cuántos son.
- La columna **Vence primero** es el lote que vence antes de los que todavía tienen existencia:
  verde si falta más de 60 días, ámbar si falta menos, rojo si ya venció.
- Un lote en **cero no se lista**: ocuparía una línea para decir que no hay nada.

## Preguntas frecuentes y errores comunes

**El número no coincide con el del catálogo.**
No puede pasar: las dos pantallas leen la misma cantidad de `inv_lotes`, que es donde la mantienen
los movimientos. Si alguna vez no coinciden, es un defecto y hay que reportarlo — no elegir cuál
creer.

**Filtré por bodega y las cantidades bajaron.**
Es lo correcto: con una bodega elegida, lo que se muestra es lo que hay **en esa bodega**.

**Un producto aparece con existencia pero sin lotes.**
Significa que tiene cantidad registrada sin lote asociado — pasa con lo que entró por una migración
vieja. Se arregla con una **toma física** (Inventario › Toma física).

**Quiero mover stock de una bodega a otra.**
**Inventario › Movimientos › Traslado**: queda como una salida y una entrada ligadas, con su
responsable y su motivo.
