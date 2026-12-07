# El código CABYS de los servicios y los productos

## Para qué sirve

El **CABYS** es la clasificación oficial de bienes y servicios de Costa Rica, y Hacienda lo exige en
**cada línea** de una factura o un tiquete electrónico. Cada código trae además la **tarifa de
impuesto** que le corresponde, así que poner el código es también llenar el IVA.

Sin él, ese servicio o producto no se puede facturar electrónicamente.

## Cuándo se usa

- Al **crear o editar un servicio** (Inventario › Catálogo › Servicios) o un **producto** (Inventario ›
  Productos).
- Al **terminar la carga de la clínica**, en Administración › Calidad de datos ›
  **«Servicios sin CABYS»**, que es donde quedaron los servicios que vinieron del sistema anterior:
  Digital Vet no exporta el código.
- Al **emitir un comprobante a mano**, para una línea escrita en el momento.

## Quién puede usarla

Quien puede editar el catálogo: la **administración de la clínica** y **farmacia**. La cola de
Calidad de datos la ve quien configura la clínica.

No hace falta tener encendida la facturación electrónica. Clasificar el catálogo se puede hacer
antes, y conviene: el día que se encienda, ya está.

## Paso a paso

En el campo **Código CABYS** se escribe **lo que se tenga**:

| Lo que escribe | Qué pasa |
|---|---|
| **palabras** de lo que es: «radiografia dental» | aparecen los códigos cuya descripción tiene **todas** esas palabras, en cualquier orden |
| el **comienzo de un código**: «8351» | aparecen los códigos que empiezan así |
| un **código entero** pegado, de 13 dígitos | se comprueba contra el catálogo; si no está, se avisa |

Al elegir uno de la lista:

1. el **código** queda escrito;
2. la **tarifa de impuesto** se llena con la que sugiere el catálogo, y se puede cambiar;
3. debajo del campo queda la **descripción oficial**, para confirmar que es la correcta.

### Los 197 servicios de la migración, de una vez

En **Calidad de datos › Servicios sin CABYS**:

1. Busque el código **una vez**, arriba.
2. **Marque** los servicios que van con ese código —hay «Marcar todos»—.
3. **Clasificar los N marcados**.

Es así porque el catálogo del Banco Central tiene **un solo código** para «Servicios veterinarios
para animales domésticos»: la consulta, la castración, la vacunación y el control van todos al
mismo. Los que sí son distintos —radiografías, laboratorio, productos— se marcan aparte con el suyo.

## Qué NO hace

- **No adivina el código.** Un código CABYS equivocado es peor que ninguno: Hacienda rechaza el
  comprobante o —peor— lo acepta con la clasificación equivocada.
- **No busca con las palabras de una clínica.** Es lo primero que sorprende: **«castración» y
  «desparasitación» no existen** en ninguna de las 20 506 descripciones del catálogo. Cuando la
  búsqueda vuelve vacía, la lista ofrece los tres códigos de **servicios veterinarios**, que es
  donde va la mayoría de lo que hace una clínica.
- **No bloquea un código que no está en el catálogo**, en la ficha de un servicio o un producto: la
  planilla del Banco Central se publica una vez al año y un código nuevo puede ser legítimo. Avisa
  y deja guardar.
- **Sí lo bloquea en la cola**, cuando se clasifica en bloque: ahí el mismo código se escribe en
  decenas de servicios, y limpiar eso cuesta mucho más que volver a buscar.

## Qué pasa después

- El servicio o el producto queda con su código y su tarifa, y ya se puede facturar.
- En **Inventario › Catálogo › Servicios** desaparece la marca **«sin CABYS»**, y el filtro «Sin CABYS» deja de
  mostrarlo.
- En **Calidad de datos**, la cola baja. Si clasificó un servicio desde su ficha en vez de desde la
  cola, la cola lo nota y ofrece **cerrar esas filas** sin tocar nada.

## Preguntas frecuentes y errores comunes

**«Busco "castración" y no aparece nada.»** No está en el catálogo. Use **«Servicios veterinarios
para animales domésticos»** (8351000000000), que es el código de los servicios de una clínica de
animales de compañía. La lista se lo ofrece sola cuando la búsqueda no encuentra nada.

**«Pegué el código y dice que no está en el catálogo.»** Revise que sean 13 dígitos y que no haya
espacios. Si el código es correcto y es nuevo, se puede guardar igual; si lo copió de otro sistema,
conviene buscarlo por su descripción.

**«Cambió la tarifa de impuesto sola.»** La puso el código que eligió: cada código CABYS trae su
tarifa. Si ese servicio tiene otra —una exoneración, por ejemplo—, cámbiela después de elegir el
código.

**«El buscador no muestra nada y no dice por qué.»** Si el mensaje habla del catálogo del Banco
Central sin cargar, es del servidor y no de la clínica: avísenos. Mientras tanto el código se puede
escribir a mano.

**«¿Tengo que clasificar los 197 antes del arranque?»** Solo si va a emitir comprobantes
electrónicos. Si cobra sin facturar electrónicamente, la clínica funciona igual; el código hace
falta el día que se encienda la facturación.
