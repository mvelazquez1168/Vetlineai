---
id: plantilla
titulo: El nombre del capítulo, como se lee en el menú
bajada: Una frase que diga de qué se trata el capítulo.
# origen: «sistema» si el paso a paso se recorrió de verdad en la aplicación;
# «especificacion» si la pantalla todavía no existe y se escribió desde el pedido;
# «mixto» si una parte es de cada una. El generador lista las que siguen en
# «especificacion», y esa lista se vacía a medida que cada pieza se termina.
origen: sistema
# El módulo que hay que tener habilitado para que el capítulo aplique, si aplica.
modulo: ventas
---

ESTA NO ES UNA PÁGINA DEL MANUAL: es la plantilla. Un capítulo de módulo tiene estas nueve
secciones, en este orden, y ninguna se salta. El orden sale del §2 del pedido del manual.

## Para qué sirve

Dos o tres frases. Después, **quién lo usa**: qué roles y qué permisos hacen falta, y qué ve quien
no los tiene.

| Rol | Qué puede hacer acá |
|---|---|
| Caja | Todo lo de este capítulo |
| Recepción | Solo mirar |
| Médico | No lo ve en el menú |

## Antes de empezar

:::antes
Lo que tiene que existir o estar configurado antes, cada cosa con su enlace:

- [Una caja abierta](cap:plantilla#la-pantalla)
- El [[código CABYS]] del servicio
:::

## La pantalla

{{captura plantilla-pantalla | La pantalla de ejemplo, con sus partes numeradas.}}

{{partes
1. **La primera parte**: qué es y para qué sirve.
2. **La segunda parte**: ídem.
}}

## Cómo se hace cada cosa

### Nombre de la tarea

:::pasos
1. Entre a **Menú › Pantalla › Pestaña**.
   > Lo que la persona ve después de este paso.
2. Haga clic en **El botón**.
   > Y lo que ve después de este.
:::

**Qué pasa en el resto del sistema.** Lo que esta tarea mueve en otros lugares, con enlaces a
dónde se ve: la existencia baja, se crea la [[cuenta por pagar]], se escribe el asiento del libro.

## Cada campo del formulario

| Campo | Qué es | ¿Obligatorio? | Ejemplo | Si se deja vacío o se equivoca |
|---|---|---|---|---|
| Proveedor | A quién se le compró | Sí | Droguería Santa Fe | No deja guardar: «Elija un proveedor» |

## Estados

Qué significa cada estado y cómo se pasa de uno a otro. Con más de tres, un esquema.

{{esquema plantilla-estados | Cómo pasa de un estado al siguiente.}}

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «No hay una caja abierta» | Nadie abrió la caja del día | Abra la caja en **Caja › Caja del día** |

## Preguntas frecuentes

**¿Una pregunta como la haría una persona?**
La respuesta, corta.

## Relacionado

- [El capítulo vecino](cap:plantilla)
