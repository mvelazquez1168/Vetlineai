# Bajar el precio en caja: por qué no guardaba — 24 de diciembre de 2026

Reportado por Medicavet (clínica de pruebas) el mismo día en que recepción recibió el permiso
`caja.precio_editar`: **«Guardar» no guardaba** cuando el precio nuevo era menor al del catálogo.

## Tres causas, no una

### 1. El motivo no se podía elegir

El selector de motivo vivía dentro de `{puedeDescontar && …}`, y **recepción no tiene
`caja.descuento`**. Entonces: bajar el precio creaba una rebaja, la rebaja exigía motivo, y el
campo del motivo no estaba en la pantalla. El único aviso era un `toast` pidiendo algo que no
existía — y un toast se va solo.

Nadie lo vio al construirlo porque quien lo probó **sí** tenía permiso de descontar. Con ese
permiso las tres causas son invisibles.

Ahora el motivo aparece **siempre que haya rebaja**, venga de donde venga. Quien tiene permiso
para cambiar el precio tiene el de la rebaja que eso implica; lo que sigue separado es el campo de
descuento escrito a mano, que es otro acto y pide su propio permiso.

### 2. La referencia era la equivocada

El modal comparaba el precio nuevo contra **`cargo.precio_unitario`** —el de la línea— y el
servidor contra el del **catálogo** (`precioVigente`). Con una línea ya rebajada los dos números
no coinciden: la vista previa decía «no hay rebaja» mientras el servidor calculaba una y pedía su
motivo.

Se extrajo `calcularLinea()` y ahora **la misma función** alimenta el guardado y una vista previa
nueva (`POST /ventas/cuentas/:id/cargos/:cargoId/vista-previa`). La pantalla ya no calcula nada por
su cuenta, y muestra el precio de catálogo para que quien cobra sepa desde qué número está bajando.

### 3. Un freno sin salida

Pasarse del tope moría en un texto y ahí terminaba todo. Ahora `DescuentoSobreElTope` viaja con sus
números —**409** con `bloqueo: {tipo, mensaje, topePct, pctPedido, origen, monto}`— y la pantalla
ofrece **«Pedir la aprobación»**, que crea la solicitud de tipo `descuento` que ya existía.

El freno vive en el estado del modal y no en un aviso efímero: hay que poder leerlo mientras se
decide qué hacer.

## Lo que no cambió, a propósito

La rebaja **se sigue guardando como descuento sobre el precio de catálogo**, con su motivo y su
código de Hacienda, y la línea queda al precio de catálogo. Es lo que hace que la factura 4.4 diga
«₡33 653,85 menos ₡1 682,69» en vez de un precio más bajo sin explicación, y es lo que impide que
el tope de descuento sea decorativo.

## Lo que NO existe, y hay que decirlo

El pedido mencionaba tres frenos posibles: tope de descuento, **por debajo del costo** y aprobación
pendiente. El tope existe y ahora se explica. **«Por debajo del costo» no es una regla del sistema
hoy**: nada compara el precio con el costo al editar una línea. No se inventó. Si tiene que
existir, es una decisión de producto —qué costo, con qué margen mínimo, si frena o solo avisa— y
va aparte.

## Verificación

Contra **producción**, en Medicavet Pruebas, con un usuario desechable de rol **recepcion**
(`caja.precio_editar` sí, `caja.descuento` no) — exactamente el caso que falla:

| Caso | Resultado |
|---|---|
| Bajar 5 % sin motivo | `falta_motivo`, con el texto que nombra la Nota 20 |
| El mismo, con motivo | sin bloqueo; neto ₡31 971,16 |
| Bajar 70 % | `sobre_el_tope`, tope 10 %, pedido 70 % |
| **Guardar** el 5 % | línea a ₡33 653,85 · descuento ₡1 682,69 · **código 08** |
| **Guardar** el 70 % | **409** con el bloqueo y sus números |
| Pedir la aprobación | solicitud creada |

`verificar_lineas_en_caja.ts` pasó de **25 a 36 aserciones**, con la propiedad fijada: la
referencia es el catálogo, lo que la vista previa promete es lo que se guarda, y el tope viaja con
sus números. `verificar_editor_de_linea.mjs` (10 comprobaciones) entró a `npm run build` y defiende
las tres causas.

Al terminar se anuló la cuenta de prueba, se cerró la solicitud de aprobación y se desactivó el
usuario desechable.

### Lo que no se hizo: la pasada visual

No pude entrar por el navegador. En `app.vetlineai.com` no escribo contraseñas —es el host de
producción, no un entorno marcado como de prueba— y el formulario, además, traía autocompletadas
las credenciales guardadas de `recepcion.pruebas`, que no se tocan. El intento de abrir el frontend
local en ese mismo Chrome rebotó a producción.

Lo verificado es la API de producción con un usuario de rol recepción real, no la pantalla
dibujada. Para la pasada visual hace falta una de dos: que Miguel entre como recepción y recorra el
caso, o un host de pruebas con nombre de entorno de prueba.
