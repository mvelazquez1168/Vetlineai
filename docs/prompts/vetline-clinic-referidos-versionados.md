# Vetline Clinic — Referidos versionados y por línea de negocio

> **Regla de alcance.** Haz solo esto y detente al terminar. Releva primero lo que dejó el 15b
> (`191_paquetes_y_referidos.sql`, `fidelizacion/referidos.ts`, `fid_beneficios`, la caja y la página
> pública de referidos) y construye encima; no dupliques.

## El problema

Hoy hay **un solo programa de referidos por clínica**, con un beneficio para quien refiere y otro para
el referido (`beneficio_refiere`, `beneficio_referido`; los dos son configurables). Al cambiar el
programa se sobrescribe: los beneficios ya otorgados se conservan, pero no se puede saber con qué
promesa entró cada referido ni comparar programas.

## Lo que tiene que existir

1. **Programas con versiones y vigencia.** Cambiar el programa crea una **versión nueva** con su fecha
   de inicio; la anterior queda cerrada, no se borra. **Cada referido queda atado a la versión con la
   que se registró** y su promesa se respeta aunque después cambie el programa.
2. **Un solo enlace por cliente**, que no cambia entre versiones.
3. **Beneficio según la línea de negocio de la primera compra del referido.** Dentro de una versión,
   reglas por línea (por ejemplo: grooming → un grooming gratis; clínica → descuento) y una regla por
   defecto. Aplica tanto al beneficio de quien refiere como al del referido.
4. **Los dos reciben beneficio por defecto** (quien refiere y el referido), como en los programas de
   lealtad habituales; sigue siendo configurable, y cualquiera de los dos puede ser «ninguno».
5. **Tipos de beneficio completos:**
   - **Servicio gratis:** qué servicio (o un grupo de servicios) y un **valor máximo**.
   - **Descuento porcentual:** a qué aplica (líneas, categorías o servicios), qué queda excluido, una
     **protección de margen** (no bajar el precio por debajo del costo más un margen mínimo) y un
     **tope en colones**, porque hay productos con márgenes pequeños.
   - **Monto en colones** (crédito).
   - **Sesión extra en un paquete vigente:** qué paquete o servicio.
   - **Producto gratis, con patrocinador opcional:** qué producto del inventario (por ejemplo, latas
     de alimento Pro Plan), cuántas unidades y un valor máximo. **Lo aporta la clínica por defecto**:
     la salida descarga inventario y su costo se registra como gasto de mercadeo del programa. Si lo
     aporta un **patrocinador**
     (un proveedor con acuerdo con la clínica), se indica cuál, cuántas unidades aportó y su vigencia:
     el beneficio descuenta de ese cupo, la pantalla muestra cuántas quedan, y al agotarse deja de
     ofrecerse. La salida del producto descarga inventario por el camino normal y se registra como
     aporte del patrocinador, no como gasto de la clínica, para que el tablero y finanzas lo
     distingan. **El modelo de patrocinadores lo define el 17b** (stock aportado por un proveedor, con su
     cupo y vigencia), que se construye en la rama `app-cliente/fase-1`. Si al llegar a este punto esa
     rama **no está unida** a la de integración, construye el producto gratis **aportado por la
     clínica** y deja la opción de patrocinador para después de la unión, sin crear un modelo de
     patrocinadores propio: tiene que haber uno solo.
6. **Tablero por versión** para comparar programas: referidos, conversiones, ventas generadas, costo
   de los beneficios (separando lo que aportaron los patrocinadores) y retorno (por ejemplo, «año 1: 10 % a ambos» contra «año 2: grooming gratis»).
7. La caja aplica el beneficio correcto según la versión y la regla, como hoy.
8. Migración de los datos actuales: el programa vigente pasa a ser la **versión 1**, y los referidos y
   beneficios existentes quedan atados a ella. Nada se pierde.

## Pruebas, manual y entrega

Verificador en `antes-del-despliegue` (cambiar de versión no cambia la promesa de un referido viejo; la
regla por línea elige bien; la protección de margen y el tope se respetan en la caja), manual
actualizado, commit, despliegue e informe. **Detente.**
