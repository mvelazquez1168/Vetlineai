---
id: crm
titulo: CRM
icono: crm
resumen: A quién contactar hoy y por qué, los segmentos vivos y las campañas con su resultado.
bajada: La bandeja del día, las oportunidades que el sistema detecta solo, los segmentos que se recalculan y las campañas que se miden.
origen: sistema
modulo: crm
---

## Para qué sirve

El [[CRM]] contesta una pregunta todos los días: **a quién hay que llamar hoy, y por qué**.

No es una agenda de contactos. Es el sistema mirando el expediente y la caja y levantando la mano:
este perro tiene la vacuna vencida hace 44 días; a esta gata le recomendaron un control en
septiembre y nadie la agendó; este cliente venía cada dos meses y hace nueve que no viene.

**Quién lo usa.** Recepción, todos los días. La administración arma campañas y mira resultados.

| Rol | Qué puede hacer |
|---|---|
| Recepción | La bandeja del día, contactar, agendar, los segmentos |
| Administración | Todo, incluidas las campañas y su aprobación |
| El resto | No lo ven en el menú |

## Antes de empezar

:::antes
- El módulo **crm** habilitado.
- Los [[consentimiento|consentimientos de contacto]] de los clientes: el sistema **no escribe** a
  quien no aceptó.
- Las [políticas de contacto](cap:puesta-en-marcha#11-las-politicas): el tope de mensajes por
  cliente y por mes, los días entre avisos y quién aprueba una campaña.
- Los [precios del catálogo](cap:puesta-en-marcha#7-los-servicios-y-sus-precios), si quiere que
  las oportunidades se puedan valorar en colones.
:::

## La bandeja del día

{{captura crm-hoy | **Comercial › CRM › Hoy**.}}

Cuatro números arriba —**para hoy**, **tareas cerradas hoy**, **contactadas hoy** y **convertidas
hoy**— y debajo la lista de lo que hay que hacer, resumido en una frase: «29 cosa(s) para hoy: 29
oportunidad(es), 0 tarea(s) que vencen y 0 respuesta(s) sin atender».

:::importante
La bandeja muestra **una oportunidad por cliente: la de mayor valor**. Si el cliente tiene otras,
se ven en su ficha. La pantalla explica por qué: **«Cinco mensajes en una semana y deja de leer el
sexto»**.
:::

Cada fila trae **por qué** está ahí, su **origen**, su **valor** y su **límite**, con dos botones:
**Contacté** y **Descartar**.

## Las oportunidades

{{captura crm-oportunidades | **CRM › Oportunidades**, con su lectura en palabras.}}

La misma información, completa y sin el filtro de una por cliente. Arriba, tres números y —lo que
distingue a esta pantalla— **la lectura en palabras**:

> Hay 64 oportunidades abiertas. Las 60 que tienen precio suman ₡698 100; las otras 4 no se pueden
> valorar porque falta un precio en el catálogo (están listadas en Calidad de datos). En los
> últimos 30 días, 54 clientes volvieron por su cuenta y eso cerró ₡1 888 164. **Todavía no se
> contactó a nadie desde el CRM, así que no hay con qué medir cuánto vende el CRM: para eso hace
> falta contactar primero y ver qué pasa después.**

:::consejo
Esa última frase es la honestidad del módulo: **no se atribuye ventas que no provocó**. Mientras
nadie contacte desde el CRM, el sistema dice que no puede medirse, en vez de mostrar un número
inventado.
:::

### De dónde salen

| Origen | Qué detectó |
|---|---|
| **Preventivo vencido** | Una [[vacuna]] o [[desparasitación]] pasada de fecha |
| **Preventivo por vencer** | Está por vencerse |
| **Control sin agendar** | El médico lo recomendó al cerrar la [[atención]] y nadie lo agendó |

**Detectar ahora** vuelve a recorrer los expedientes sin esperar al trabajo de la noche.

### Qué hacer con una

| Botón | Qué hace |
|---|---|
| **Contactar** | Le escribe al cliente, por el canal que acepte |
| **Llamar** | Registra que se lo llamó |
| **Agendar** | Abre la [[cita]] con el paciente y el motivo ya puestos |
| **Descartar** | La saca, con su motivo |

### Estados

| Estado | Qué significa |
|---|---|
| **Detectada** | El sistema la levantó. Nadie la tocó |
| **En espera** | Se contactó y se está esperando respuesta |
| **Contactada** | Se le escribió o se lo llamó |
| **Convertida** | Terminó en una cita o en una venta |
| **Descartada** | Se cerró sin convertir, con su motivo |

## Por recuperar

{{captura crm-por-recuperar | **CRM › Por recuperar**.}}

Es la lista de los que **ya no reciben recordatorios automáticos**, y la pantalla explica el
criterio entero:

> A estos clientes **no les escribe el sistema**. Todo lo que deben sus mascotas venció hace más
> del tope que configuró la clínica y no vienen desde entonces: ni una atención, ni una compra, ni
> una cita. El recordatorio automático no sale porque **un correo que diga «su perro debe la
> rabia» dos años después molesta y no trae a nadie**; lo que funciona acá es una llamada.

:::importante
**Quien sigue viniendo no aparece en esta lista**, aunque lo que deba sea viejo: recibe su
recordatorio como cualquier cliente. El tope se cambia en **Administración › Políticas**.
:::

Se ordenan por el preventivo más reciente que deben —arriba, los que se fueron hace menos— y la
lista se **exporta** para repartir las llamadas.

## Los segmentos

{{captura crm-segmentos | **CRM › Segmentos**.}}

:::importante
**Un [[segmento]] es una regla, no una lista.** «Perros senior sin chequeo en 12 meses» significa
lo mismo dentro de seis meses, con otros perros: **se evalúa cada vez que se abre**. Lo que sí
queda congelado es **a quién se le mandó una campaña**, para poder medirla.
:::

La clínica arranca con cuatro **sugeridos**:

| Segmento | Qué busca |
|---|---|
| Clientes de grooming sin compra de alimento | Usan grooming y nunca compraron en la tienda |
| Clientes que se espaciaron | Sin visita en nueve meses, con al menos tres visitas antes |
| Gatos con vacuna vencida | Gatos con al menos un preventivo vencido |
| Perros senior sin chequeo en 12 meses | Siete años o más, cuyo dueño no trae a nadie hace un año |

**Ver quiénes caen** los evalúa ahora. **Duplicar** parte de uno para armar otro.

:::consejo
Una lista que el [asesor de gestión](cap:inicio#el-asesor-de-gestion-como-va-la-clinica) devuelve
se puede guardar como segmento. Queda marcada como **una foto: no se recalcula**, y la pantalla lo
dice.
:::

## Las campañas

{{captura crm-campanas | **CRM › Campañas**, con el calendario de picos y valles.}}

Una [[campaña]] le manda un mensaje a un [[segmento]]. Lo que la pantalla pone **antes** de dejar
armar una es el calendario de la clínica:

> **La campaña que sirve sale un mes antes del pico**: en pleno pico llega tarde —el que iba a
> comprar ya compró— y en el valle no mueve a nadie.

Cada mes trae su **índice** y su **confianza**: «PICO enero · imagen · Índice 1.33 · confianza
media — en enero esta línea suele vender un 33 % más que un mes normal».

:::pasos
1. En **CRM › Campañas**, cree una campaña.
2. Elija el **segmento** al que va.
3. Escriba el mensaje.
4. Mándela a **aprobación**.
   > Una campaña aprobada **ya no se edita**: la aprobación es el punto donde alguien se hace
   > responsable del texto que va a salir. Quién aprueba se configura en las políticas.
5. Mire su resultado cuando termine.
:::

:::importante
Tres controles corren solos sobre cada envío: el **tope de mensajes promocionales por cliente y
por mes**, los **consentimientos** del cliente, y la **franja horaria**. Y nunca sale un mensaje a
un paciente fallecido ni a un cliente con una mascota hospitalizada.
:::

## El WhatsApp

La pestaña **WhatsApp** lleva los mensajes por ese canal. Hoy el aviso de la pantalla dice:

> El WhatsApp está **simulado**. Los mensajes se registran, cambian de estado y aparecen en la
> línea de tiempo del cliente exactamente como lo harían con el proveedor real, pero **no salen a
> ningún teléfono**.

Ver [WhatsApp asistido](cap:whatsapp?).

## Dos listas para llamar por teléfono

| Lista | Quiénes son |
|---|---|
| **Clientes que no regresan** | «Tenían mascota y venían seguido, y dejaron de venir» |
| **Sin vacunas desde hace N meses** | Un [[segmento]] propio, para la campaña de preventivos |

**Por recuperar** —la lista de los que deben todo y no vuelven— **se filtra, se eligen los que se
van a trabajar y se reparte entre varias personas**. Una lista que no se puede repartir la termina
trabajando nadie.

## Las oportunidades asignadas

Una [[oportunidad]] se le puede **asignar a alguien**: la llamada la hace una persona, no «el
CRM».

:::importante
**La oportunidad asignada le llega a quien la recibe.** Aparece en su **Inicio**, en una tarjeta
**Mis oportunidades** con cuántas son, su valor estimado y las primeras de la lista, y un enlace a
las demás.

Sin eso, asignar era escribir un nombre en una pantalla que esa persona no abre.
:::

:::consejo
La tarjeta **muestra el valor solo si hay alguno estimado**: «₡0» sobre cinco oportunidades sin
precio en el catálogo parece que no valen nada, y lo que pasa es que nadie les puso precio. Las
que no se pueden valorar quedan listadas en [Calidad de datos](cap:migracion).
:::

En la pestaña **Oportunidades** del CRM, **Mis oportunidades** filtra las propias, y **Solo la de
mayor valor por cliente** evita llamar tres veces a la misma persona.

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «sin estimar» en el valor de una oportunidad | Falta el [[precio]] del servicio en el catálogo | Cárguelo. Las que faltan están en **Calidad de datos** |
| «Todavía no se contactó a nadie desde el CRM, así que no hay con qué medir» | Nadie usó el módulo todavía | Contacte desde acá y el número aparece solo |
| «Nadie por recuperar» | Ningún cliente tiene todos sus preventivos vencidos por fuera del tope | No es un error: es una buena noticia |
| Una campaña no se deja editar | Ya fue aprobada | Duplíquela y edite la copia |

## Preguntas frecuentes

**¿El sistema le escribe a los clientes sin que yo haga nada?**
Sí, los recordatorios automáticos. Las **campañas** y los contactos de la bandeja los dispara una
persona.

**¿Por qué un cliente aparece una sola vez si tiene tres mascotas con la vacuna vencida?**
Porque la bandeja muestra **la de mayor valor por cliente**. Las otras están en su ficha.

**Llamé a un cliente por teléfono.**
Márquelo con **Llamar** o **Contacté**: es lo que evita que otro lo llame mañana.

**¿Puedo mandar una campaña a una lista que armé en Excel?**
No directamente: se arma un [[segmento]] con la regla que corresponda. Un segmento se mantiene
solo; una lista pegada queda vieja en una semana.

**¿Dónde veo si el cliente respondió?**
En la bandeja del día, como **respuestas sin atender**, y en la línea de tiempo del cliente.

:::sedes
Los [[segmento|segmentos]] y las [[campaña|campañas]] se pueden filtrar **por sede**, tomando la
sede de la última atención del cliente.

Los avisos y los recordatorios salen firmados con **la dirección y el teléfono de la sede de la
cita**, no con los de la clínica en general.
:::

## Relacionado

- [Recordatorios y envíos](cap:envios?)
- [Clientes y pacientes](cap:pacientes)
- [Fidelización y referidos](cap:fidelizacion?)
- [WhatsApp asistido](cap:whatsapp?)
- [Vacunas y desparasitaciones](cap:preventivos)
- [Varias sucursales](cap:sucursales)
