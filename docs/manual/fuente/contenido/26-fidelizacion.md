---
id: fidelizacion
titulo: Fidelización y referidos
icono: crm
resumen: Los programas que hacen que el cliente vuelva, lo que opina y a quién trae.
bajada: Siete programas automáticos, el tablero de retención con sus salvedades, la voz del cliente y el programa de referidos.
origen: sistema
modulo: crm
---

## Para qué sirve

La **[[fidelización]]** es la parte del sistema que trabaja sobre **la relación**, no sobre la visita: que el cliente
vuelva, que diga qué le pareció y que traiga a otro.

La pantalla está en **Administración › Fidelización** y tiene **seis pestañas**:

| Pestaña | Qué hay |
|---|---|
| **Programas** | Secuencias automáticas que se disparan con un hecho: un cliente nuevo, un cumpleaños, un cliente que dejó de venir |
| **Tablero** | Si eso está funcionando |
| **Voz del cliente** | Qué dicen, agrupado por tema |
| **Encuesta** | El **NPS** y la calificación de cada visita, que son dos preguntas distintas |
| **Paquetes** | Los [paquetes prepagados](cap:paquetes): catálogo, vendidos, [[pasivo]] y rentabilidad |
| **Referidos** | El programa que premia a quien trae a otro |

**Quién lo usa.** La administración configura y mide; recepción responde los comentarios.

## Antes de empezar

:::antes
- El módulo **crm** habilitado.
- Los [[consentimiento|consentimientos]] de los clientes: los programas escriben.
- Los [servicios y precios](cap:puesta-en-marcha#7-los-servicios-y-sus-precios), si los beneficios
  son un servicio gratis o un descuento.
:::

## Los programas

{{captura fidelizacion-programas | **Administración › Fidelización › Programas**.}}

Siete programas, cada uno con sus pasos y su interruptor:

| Programa | Qué hace |
|---|---|
| **Bienvenida de los primeros 30 días** | Acompaña al cliente nuevo |
| **Aniversario como cliente** | Lo saluda al año |
| **Beneficio del mes de cumpleaños** | El beneficio; el saludo lo manda el sistema aparte y no se toca |
| **Cambio de etapa de vida** | Cuando el paciente pasa a adulto o a senior |
| **Recuperación de clientes en riesgo** | Secuencia para el que dejó de venir |
| **Encuesta de recomendación y calificación de la visita** | Pide la opinión |
| **Protocolo de fallecimiento** | **No manda mensajes: cancela.** Corta todo lo que saldría |

:::importante
**Tres vienen apagados a propósito**, y la pantalla explica por qué: «encender uno hace que el
sistema empiece a escribirles a los clientes de la clínica. **Revise los textos antes, que son
editables**».
:::

**Correr ahora (sin esperar la noche)** dispara la evaluación en el momento, para probar.

Abajo, **Clientes en secuencia ahora** muestra en qué paso va cada uno — lo mismo que aparece en
la bandeja del día del [CRM](cap:crm#la-bandeja-del-dia).

## El tablero

{{captura fidelizacion-tablero | **Fidelización › Tablero**, con las definiciones a la vista.}}

Nueve números: retención anual, visitas por cliente al año, regreso a 90 días con y sin
bienvenida, clientes en secuencia, clientes recuperados, ingreso atribuido a la recuperación,
tareas de detractores vencidas y **NPS**.

Lo que distingue a este tablero está escrito en él:

> **Qué significa cada número.** Las definiciones van a la vista y no detrás de un ícono: **el
> riesgo de este tablero no es que un número esté mal, es que signifique algo distinto de lo que
> usted cree.**

Cada métrica trae **qué cuenta** —«de los 57 clientes con una atención o una venta entre hace 24 y
hace 12 meses, 40 volvieron»— y su **salvedad** cuando la tiene.

Debajo de los números hay dos tablas más:

| Tabla | Qué muestra |
|---|---|
| **Por programa** | Para cada programa: cuántos clientes tiene **activas**, cuántas **convertidas**, cuántas **cortadas**, el **ingreso atribuido** y el **costo de beneficios** |
| **Tareas de detractores** | Las tareas que abrió un comentario malo, para que no queden sin dueño |

:::importante
La salvedad más importante es la de **regreso a 90 días con y sin bienvenida**: **no son
comparables**. «Recibieron la bienvenida porque dieron consentimiento y tenían correo cargado, que
no es al azar. Para medir el efecto de verdad hace falta un grupo de control.» El sistema prefiere
decirlo a dejar que alguien concluya que la bienvenida funciona.
:::

## La voz del cliente

{{captura fidelizacion-voz | **Fidelización › Voz del cliente**: los temas recurrentes.}}

Los comentarios que dejan los clientes, con cuatro números arriba —comentarios, atendidos en
plazo, sin atender y **críticos**— y la lista de **temas recurrentes**.

:::importante
Los **críticos** los marca la IA «porque mencionan un posible error clínico, maltrato, un problema
de seguridad o una amenaza de reclamo», y el sistema avisa que **puede equivocarse**: «léalos y
corrija la clasificación si no corresponde».
:::

Los temas se muestran **siempre contra el período anterior**, y la pantalla explica por qué: «"14
comentarios de espera" no dice nada; **"14, el doble que el mes pasado" es una decisión**». Cada
tema trae **ejemplos reales**, en las palabras del cliente.

Abajo, la lista de comentarios uno por uno —**lo que dijo**, el **cliente**, el **tipo**, el
**estado** y el **responsable**—, con un filtro de **Estado**: todos, nuevos, asignados,
respondidos o cerrados. Un comentario se le **asigna a alguien** y es esa persona la que lo
contesta: así es como un comentario deja de ser una queja suelta y pasa a ser una tarea.

:::consejo
«Un buzón que nadie contesta deja de recibir comentarios.» El contador de **fuera de plazo** está
para eso.
:::

## La encuesta: dos preguntas distintas

{{captura fidelizacion-encuesta | **Fidelización › Encuesta**: el NPS arriba y la calificación de cada visita abajo.}}

Es la pestaña donde se lee lo que contestaron los clientes, y lo primero que dice es que **no son
la misma pregunta**:

> **El NPS mide la lealtad a la clínica** —«¿la recomendaría?»— y se pregunta **como máximo cada
> 90 días**. **La calificación mide cada visita** y se pregunta siempre. El NPS es el porcentaje
> de promotores menos el de detractores, **no el promedio de los puntajes**.

Arriba, el **NPS** con sus **promotores**, **detractores** y la **tasa de respuesta**, y la cuenta
escrita en palabras: «sobre 12 respuestas de 12 enviadas (100 % de respuesta): 6 promotores, 3
neutrales, 3 detractores».

Abajo, **Satisfacción por visita** —«12 calificaciones, promedio 4.08 de 5»— repartida **por
médico** y **por servicio**, y **Las respuestas** una por una, con el cliente, el puntaje, qué dijo,
el médico y la **tarea** que se abrió si hizo falta.

## Los referidos

{{captura fidelizacion-referidos | **Fidelización › Referidos**: el interruptor y los dos beneficios.}}

Encender el programa hace que, cuando un referido cumpla la condición, la clínica otorgue **dos
beneficios automáticamente**: uno a quien refirió y otro al referido.

| Para quién | Qué puede recibir |
|---|---|
| **Quien refiere** | Crédito a favor en colones, descuento porcentual, un servicio gratis, una sesión extra en un paquete vigente, un producto gratis, o ninguno |
| **El referido** | Lo mismo. Es lo que anuncia la página pública del enlace |

El **crédito a favor** queda como [[saldo]] del cliente y la caja lo aplica como un
[[medio de pago]] más.

### Los límites que protegen el margen

:::importante
- **Tope en colones.** «Sin tope, el 20 % de una cuenta de ₡300 000 son ₡60 000.»
- **[[margen|Margen]] mínimo a proteger.** «Con el margen mínimo en 15, la caja nunca deja el
  precio por debajo del costo más 15 %: es lo que protege a los productos de margen chico —el
  alimento—.» Si la línea no tiene costo cargado, el beneficio se aplica igual y **la caja avisa
  que no pudo verificar el margen**.
:::

Los otros cuatro son de tiempo y de cantidad, y están en la misma pestaña:

| Límite | Para qué está |
|---|---|
| **Monto mínimo de esa visita** | Que una visita de ₡3 000 no dispare el beneficio |
| **Plazo para calificar (días)** | Hasta cuándo cuenta la visita del referido |
| **El beneficio vence en (días)** | Que un crédito otorgado no quede vivo para siempre |
| **Referidos premiados por cliente al año** | El tope de cuántas veces se le premia al mismo cliente |

Además se puede acotar a qué [[línea de negocio|líneas de negocio]] aplica y a cuáles **nunca**.
Las líneas son las diez de la clínica: consulta, cirugía, hospitalización, laboratorio, imagen,
farmacia, pet shop, grooming, hotel y vacunación.

:::importante
**El programa de referidos no puede saltear el tope de [[descuento]] de la clínica.** Al guardar
una regla que lo pase, el sistema la rechaza y dice cuál es el tope.
:::

### Cuándo califica un referido

La condición es **la primera visita pagada**. Hasta que no pague, el referido no cuenta y no se
otorga ningún beneficio.

Las otras vistas de la pestaña —**Reglas por línea**, **Embajadores y conversión** y **Comparar
versiones**— muestran quién trae más gente y cómo se comportó cada versión del programa.

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «3 de 7 programas están apagados. Vienen así a propósito» | Son los que escriben a los clientes | Revise el texto y enciéndalos cuando esté conforme |
| «NO es comparable con el grupo sin bienvenida» | Los dos grupos no se formaron al azar | No es un error: es la salvedad. No saque conclusiones de esa comparación |
| «Puede equivocarse: léalos y corrija la clasificación» | La IA marcó un comentario como crítico | Léalo y corrija si no corresponde |
| Una regla de referidos es rechazada al guardar | Pasa el tope de descuento de la clínica | El sistema dice cuál es el tope |
| «la caja avisa que no pudo verificar el margen» | La línea no tiene costo cargado | Cargue el costo del producto |

## Preguntas frecuentes

**¿Los programas escriben solos?**
Sí, los que estén encendidos. Por eso tres vienen apagados.

**El saludo de cumpleaños, ¿se puede apagar?**
El saludo lo manda el sistema y no se toca. Lo que se configura acá es **el beneficio** del mes.

**Un cliente perdió a su mascota.**
El **protocolo de fallecimiento** corta todo lo que saldría. Es el único programa que no manda
nada: cancela.

**¿Cómo sé si la bienvenida sirve?**
Hoy no se puede saber con este tablero, y el sistema lo dice: haría falta un grupo de control.

**¿El crédito de un referido se puede cobrar en efectivo?**
No: queda como [[saldo]] a favor y se aplica en la caja como medio de pago.

:::sedes
Los programas y los referidos son **de la clínica**: un cliente referido en una sede recibe su
beneficio en cualquiera.

El tablero y la voz del cliente se pueden mirar **por sede**, que es lo que permite ver si un
local tiene más comentarios de espera que el otro.
:::

## Relacionado

- [CRM](cap:crm)
- [Paquetes prepagados](cap:paquetes)
- [Recordatorios y envíos](cap:envios)
- [Descuentos](cap:descuentos)
