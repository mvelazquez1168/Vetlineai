# Inventario: de diez pestañas a cuatro secciones

**7 de diciembre de 2026.** Rama `integracion/2026-11-28`. Sin migración y sin backend nuevo —salvo
una línea en el catálogo de pantallas del asesor—.

---

## Qué había

Una fila con **nueve pestañas y tres contadores**: Catálogo, Movimientos, Kardex, Toma física,
Compras, Facturas de proveedores, Precios, Servicios, Bodegas, más Alertas, Sin clasificar y
Aprobaciones al costado. Doce cosas en una línea.

En un portátil la fila se corta, y lo que queda del otro lado del desplazamiento horizontal **no
existe para quien no sabe que está ahí**. Es la misma historia que el 01c ya había arreglado una
vez: antes eran nueve botones sueltos en el catálogo, se convirtieron en nueve pestañas, y nueve
pestañas en fila siguen siendo una lista.

## Las cuatro, y por qué estas

El criterio no es cuántas caben: es **qué está preguntando quien entra**.

| Sección | La pregunta | Adentro |
|---|---|---|
| **Catálogo** | ¿Qué vende y qué cobra esta clínica? | Productos · Servicios · Precios · Sin clasificar |
| **Existencias** | ¿Cuánto hay, cómo llegó a eso y qué me falta? | Bodegas · Movimientos · Kárdex · Alertas |
| **Toma física** | — | Va sola |
| **Compras** | ¿Qué le pido al proveedor y qué me facturó? | Órdenes de compra · Facturas de proveedores |

**Toma física va sola a propósito.** No es una consulta: es un operativo que se abre, se cuenta y
se cierra, y mientras está abierto no se hace otra cosa con el inventario. Entre las consultas,
invitaba a entrar sin querer.

**Los contadores se mudaron a su pestaña.** «Alertas» y «Sin clasificar» eran números al costado
que abrían una pantalla que no estaba en ninguna pestaña: había que recordar cuál abría cuál.
Ahora son subpestañas con su número al lado del nombre. **Aprobaciones sí queda como indicador**:
no es una sección de inventario sino la bandeja del administrador, y vive dentro de Movimientos.

## Lo que no cambió, y es lo que importa

**Ninguna ruta.** Un favorito, un enlace de un correo o lo que diga el manual llegan a la misma
pantalla. El grupo se marca activo **por la ruta**, así que entrar directo a `/inventario/kardex`
abre «Existencias» con Kárdex seleccionado — comprobado en el navegador.

**Las direcciones con `?tab=` siguen llevando a su lugar.** Quedaban enlaces vivos de cuando el
catálogo era una sola pantalla con pestañas internas: Calidad de datos manda a `?tab=servicios` y
a `?tab=productos`, y las colas de migración también. Se traducen con `replace`, para que el botón
de atrás no quede en un bucle. Hay quince claves mapeadas, no solo las dos que hoy se usan.

**Sin grupo también es una respuesta.** Medicamentos controlados cuelga de la misma ruta pero no
es una sección de Inventario —tiene su propia opción en el menú, porque el libro de control es un
documento legal—. Se muestran las cuatro secciones con **ninguna encendida**: marcar «Catálogo» en
azul diría que se está en una pantalla en la que no se está.

## El asesor y el manual

- **El asesor** nombra las pantallas igual que la pantalla. Nueve entradas nuevas en el catálogo
  (`pantallas.ts`): «Inventario › Existencias › Kárdex» y no «Inventario › Kardex», que mandaría a
  buscar una pestaña que ya no existe. `pantallas-prometidas` en verde, 17/17.
- **El manual**: siete páginas con el camino corregido, más una página nueva —
  `inventario-como-esta-organizado.md`— con la tabla de **dónde quedó cada cosa**, para quien
  recuerda dónde estaba antes.

## Verificación

**Pasada visual en el navegador, 12/12**, con capturas:

```
hay CUATRO secciones, no diez        ["Catálogo","Existencias","Toma física","Compras"]
Catálogo trae sus cuatro             ["Productos","Servicios","Precios","Sin clasificar 878"]
Existencias trae sus cuatro          ["Bodegas","Movimientos","Kárdex","Alertas 10"]
entrando directo a /inventario/kardex, el grupo activo es Existencias
?tab=servicios → /inventario/servicios
?tab=productos → /inventario
?tab=compras   → /inventario/compras
Toma física va sola                  ["Toma física"]
Compras trae las órdenes y las facturas
ninguna llamada a la API falló
```

`tsc` del backend y del frontend limpios, `ortografia` y `pantallas-prometidas` en verde.

## De paso: el hueco que quedaba del punto 26

El informe del 26 declaraba que **el selector «¿Corresponde a una orden de compra?» no se había
visto en el navegador**, porque en desarrollo no existía un comprobante recibido de un proveedor
que además tuviera una orden sin factura. Se armó ese par con
`backend/src/scripts/sembrar_factura_con_orden.ts` y **se vio funcionando**: la pantalla ofrece
«Orden n.º 11 · Farmacia · 100% ya recibido», con la explicación al lado.

Viéndolo fallar primero quedó claro algo que conviene saber: **el proveedor del XML se empareja
por cédula, no por nombre.** Con una cédula que no está en el catálogo la pantalla se niega y lo
dice —«cree el proveedor con esa identificación y vuelva a intentar»— en lugar de adivinar. La
primera semilla estaba mal; la pantalla, bien.
