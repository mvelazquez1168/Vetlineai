---
id: configuracion
titulo: Configuración de la clínica
icono: clinica
resumen: Los datos del establecimiento, su apariencia, sus avisos y las políticas que gobiernan al resto del sistema.
bajada: La pantalla a la que se vuelve: dónde está cada cosa, qué significa cada política y por qué algunas no se pueden configurar.
origen: sistema
modulo: expediente
---

## Para qué sirve

[Puesta en marcha](cap:puesta-en-marcha) recorre esto **una vez**, el primer día. Este capítulo es
para **volver**: dónde está cada cosa y qué cambia cuando se toca.

Seis pestañas en **Administración › Clínica**:

| Pestaña | Qué hay |
|---|---|
| **Datos** | Nombre, país, ciudad, zona horaria, contacto, numeración de casos y el plan |
| **Apariencia** | El color, el logo y el tema |
| **Salas y equipos** | Lo que ocupa una [cita](cap:agenda) |
| **Agenda** | El [horario de atención](cap:puesta-en-marcha#4-el-horario-de-atencion) y los feriados |
| **Notificaciones y servicios de IA** | Qué le llega al cliente, qué al médico y qué consume crédito |
| **Políticas** | Los números que gobiernan al resto del sistema |

**Quién lo usa.** Solo quien administra la clínica.

## Antes de empezar

:::antes
- Nada: la clínica ya existe cuando usted entra por primera vez.
- Para cambiar la **apariencia**, el logo en PNG, JPG o WebP, **máximo 2 MB**.
- Para los **avisos**, los correos de los clientes cargados.
:::

## Datos

{{captura config-datos | **Administración › Clínica**, pestaña **Datos**.}}

{{partes
1. **Las seis pestañas.**
2. **El país**, que no se cambia desde acá.
3. **El correo de acceso**, con su estado de verificación.
4. **Tu plan actual**, con los agentes habilitados y los médicos activos.
}}

:::importante
**El país se fija en el registro y no se cambia desde esta pantalla.** De él dependen la moneda,
el facturador electrónico y los catálogos fiscales: cambiarlo a mitad de camino dejaría
comprobantes emitidos bajo reglas de otro país. Si de verdad hay que cambiarlo, se habla con
soporte.
:::

### El correo de acceso

> «Con esta dirección inicia sesión y recibe los avisos importantes de su clínica.»

Aparece **Verificado** o sin verificar, y **Corregir** permite cambiarlo. El nuevo también hay que
verificarlo.

### La numeración de casos

Dice qué número va a llevar el próximo caso, y permite **saltar hacia adelante** —para continuar
la serie de un sistema anterior—.

:::importante
**No se puede retroceder sobre casos ya emitidos.** Y conviene no confundirla con otra: **el
número de expediente del paciente es una serie distinta**, propia de cada paciente y asignada
sola.
:::

## Apariencia

{{captura config-apariencia | **Apariencia**: el color, el logo, el tema y la comprobación de contraste.}}

Tres cosas:

| Qué | Dónde se ve |
|---|---|
| **El color de la clínica** | «De este color salen el menú, los encabezados, los botones y los enlaces» |
| **El logo** | «El mismo que va en los correos al cliente y en el informe clínico». **Se guarda apenas se elige** |
| **El tema** | **Marca**, **Sereno** o **Vibrante**. «Cambia los fondos y la intensidad, **no el color de la clínica**» |

Los tres temas, con la descripción que trae cada uno:

- **Marca** — «El color de la clínica manda. Fondos claros y mucho contraste.»
- **Sereno** — «Más gris y menos saturación, para jornadas largas frente a la pantalla.»
- **Vibrante** — «Acentos más vivos. Los estados se distinguen de lejos.»

### Así se ve

Debajo, una vista previa con botones y textos de ejemplo. Y algo que pocas pantallas hacen:
**dice si el color elegido se lee**.

:::importante
El sistema muestra **la relación de contraste de cada combinación** —«Texto encima del color ·
5,55:1», «El color como texto · 4,55:1»— y explica lo que hizo por su cuenta:

> «Como texto sobre fondo claro se usa **un tono más oscuro**: el color elegido ahí no se
> leería.»

Es decir: usted elige un color y el sistema **no lo usa donde haría el texto ilegible**. No hay
forma de dejar la clínica con un menú que no se lee.
:::

:::consejo
«El menú de la izquierda ya cambió: **esto es el sistema**.» La vista previa no es una maqueta: es
la aplicación con el color puesto.
:::

## Salas y equipos · Agenda

Dos pestañas que se explican donde se usan:

- **Salas y equipos** — [Puesta en marcha](cap:puesta-en-marcha#5-las-salas-y-los-equipos).
- **Agenda** — el [horario de atención](cap:puesta-en-marcha#4-el-horario-de-atencion) y los
  feriados, que gobiernan la [agenda](cap:agenda).

## Notificaciones y servicios de IA

{{captura config-notificaciones | **Notificaciones**: los avisos al cliente, al médico y los servicios de IA.}}

Tres grupos, cada uno con su contador de activos:

### Avisos a sus clientes

| Aviso | Qué hace | Qué se ajusta |
|---|---|---|
| **Recordatorio de cita** | Para que no la olviden | Cuántas horas antes |
| **Confirmación de cita** | Al agendar, confirma al instante | |
| **Cita cancelada o reprogramada** | «Para que nadie se presente a una cita que ya no existe» | |
| **Desparasitación próxima a vencer** | Aviso preventivo | Cuántos días antes |
| **Vacunación próxima a vencer** | Aviso preventivo | Cuántos días antes |
| **Seguimiento posterior a la consulta** | De cortesía, preguntando cómo evolucionó | A partir de cuántos días sin actividad |
| **Informe clínico disponible** | Avisa que hay uno nuevo, **sin adjuntarlo** | |
| **Cumpleaños del paciente** | «Sin promociones ni invitación a agendar» | |

### Avisos a sus médicos

- **Seguimiento clínico faltante** — se dispara cuando un caso de severidad alta no tiene ninguna
  cita futura. Se repite cada tantos días mientras siga sin resolverse.
- **Agenda del día siguiente** — «solo se envía si el médico tiene alguna agendada».

:::importante
**El seguimiento al cliente y el seguimiento faltante son cosas distintas**, y la pantalla lo
aclara: uno es de cortesía y va al dueño; el otro es **una alerta interna al médico**.
:::

### La copia oculta

{{captura avisos-copia-oculta | **Copia oculta de los avisos**, al pie de Notificaciones.}}

«Cada aviso automático que sale a un cliente llega también a esta casilla, en copia oculta. **El
cliente no la ve** y es el mismo correo, no un resumen.»

Se enciende, se escribe la dirección —la de recepción, por ejemplo— y listo.

:::importante
**No llevan copia los correos al personal** —restablecer la contraseña, verificar el correo,
invitar a un médico—: «son de quien los recibe, y algunos llevan un enlace de un solo uso».

Y si se enciende sin dirección, la pantalla lo dice: «Escriba la dirección a la que debe llegar la
copia: **encendida sin dirección no manda nada**».
:::

### Servicios de IA

- **Dictado de la consulta** — `CONSUME CRÉDITO DE IA`. «Nada se registra, se firma ni se cobra
  sin que el médico lo acepte campo por campo.» Se configura **cuántas horas se guarda el audio**,
  y el sistema recomienda **0**: «no se guarda, que es lo recomendado: el texto queda en el
  expediente igual».
- **[WhatsApp asistido](cap:whatsapp)** — el interruptor del canal, el número de la clínica y, por
  tipo de aviso, su canal, su prioridad, su vencimiento y su tope.

## La clínica de marcha blanca

Una **clínica de marcha blanca** es una copia de la clínica de verdad, con su catálogo y sus
clientes, para **aprender y probar sin tocar lo real**. Se usa para entrenar al personal antes de
arrancar, o para ensayar un cambio grande.

:::importante
**Una clínica interna no le escribe a nadie.** Ni un correo, ni un mensaje, ni un aviso al teléfono,
y **da igual que el cliente haya dado su consentimiento**: el freno está en el mismo punto por el que
pasan WhatsApp, las campañas y los recordatorios, así que tampoco miente la vista previa.

Es la diferencia entre un ensayo y un accidente: la copia trae **los teléfonos reales** de los
clientes, así que una campaña de prueba sin este freno le habría escrito a gente de verdad.
:::

En [Lo que se enviaría](cap:envios#lo-que-se-enviaria) esas filas aparecen como **NO SALE**, con el
motivo escrito: «Clínica interna o de demostración: no sale ningún mensaje a clientes. **El bloqueo
es de la clínica, no del cliente ni del canal**».

| Qué se copia | Qué no |
|---|---|
| Catálogo de productos y servicios, clientes activos, mascotas, [[paquete prepagado\|paquetes]] y [[existencia\|existencias]] | **Nada clínico**: ni atenciones, ni [[preventivo\|preventivos]], ni ventas |

:::consejo
**El expediente nace vacío a propósito.** La marcha blanca sirve para practicar el trabajo del día
—abrir una atención, cobrar, cerrar la caja—, no para mirar historias clínicas: esas están en la
clínica de verdad.
:::

:::importante
**La marcha blanca no factura electrónicamente.** No tiene emisor propio, así que cada venta sale con
su [documento interno](cap:caja#cuando-la-clinica-todavia-no-factura-electronicamente). Es lo
correcto: un ensayo no declara ingresos a Hacienda.
:::

La clínica de marcha blanca **la crea quien administra la plataforma**, no la clínica. Si hace falta
una, se pide.

## Políticas

{{captura config-politicas | **Políticas**: cada una con su explicación y su **Historial**.}}

Son **los números que gobiernan al resto del sistema**, agrupados por tema: caja y ventas,
recordatorios a los clientes, análisis, CRM.

Cada política trae tres cosas:

| Elemento | Qué es |
|---|---|
| **Una etiqueta de origen** | `DE LA CLÍNICA`, `POR OMISIÓN` o `DE ANTES` |
| **Una explicación** en castellano | Qué hace y por qué existe |
| **Historial** | Quién la cambió y cuándo |

:::consejo
La etiqueta de origen contesta la pregunta que siempre aparece: «¿esto lo puso alguien o viene
así?». `POR OMISIÓN` es el valor con el que vino el sistema; `DE LA CLÍNICA`, uno que alguien
decidió.
:::

### Algunas que conviene conocer

| Política | Qué hace |
|---|---|
| **Descuento máximo sin autorización** | «Cada rol puede tener su propio tope, y el del producto también cuenta: **vale el menor de los tres**» |
| **Contar la caja sin ver el esperado** | «Es el control que convierte el [[arqueo]] en una **medición** y no en una copia» |
| **Alerta de cuentas abiertas** | A partir de cuántos días una cuenta se marca atrasada. «Una clínica con hospitalizados puede subirlo; una de mostrador, bajarlo a 1» |
| **Plazo para anular** | Pasado el plazo, hay que emitir una [[nota de crédito]] |
| **Hasta cuándo se recuerda un preventivo atrasado** | Más viejo que eso no genera correo: pasa a **Por recuperar** del [CRM](cap:crm), «que se trabaja por teléfono» |
| **Cuántos dueños reciben recordatorios por día** | «Existe para que el primer día después de una migración **no salgan cientos de correos de golpe**: eso termina en la carpeta de no deseados y en llamadas a la clínica» |
| **Días mínimos entre dos recordatorios al mismo dueño** | «Es **por dueño y no por vacuna**: así un dueño con cuatro mascotas recibe un correo cada tanto y no cuatro» |
| **[[Margen]] mínimo** | Debajo de eso, el análisis avisa. **No bloquea la venta**: «hay productos que se venden al costo a propósito» |
| **Mínimo de clientes para mostrar un análisis** | Debajo de eso, [el análisis](cap:analisis) dice «datos insuficientes» |

:::importante
Hay cosas que **no se configuran**, y la pantalla lo dice cuando corresponde: «**Quien cobra nunca
aprueba su propia anulación, y eso no se configura**». Lo mismo que las casillas fijas de la
[matriz de permisos](cap:personal#roles-y-permisos): son parte del producto.
:::

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «El país se fija en el registro. Para cambiarlo, contacte a soporte» | Está intentando cambiar el país | Es correcto: de él dependen la moneda y el facturador |
| «No se puede retroceder sobre casos ya emitidos» | Puso un número menor al actual | Solo se salta hacia adelante |
| El logo no se sube | Pesa más de 2 MB, o no es PNG/JPG/WebP | Redúzcalo |
| «el color elegido ahí no se leería» | Su color no contrasta sobre fondo claro | No es un error: el sistema usa un tono más oscuro **solo para texto** |
| «El canal de WhatsApp está apagado» | Todavía no se encendió | Enciéndalo acá, en servicios de IA |
| Una política dice `POR OMISIÓN` | Nadie la cambió | No es un error |

## Preguntas frecuentes

**Cambié el color y el menú ya cambió. ¿Guardé?**
El **logo** se guarda apenas se elige. El **color y el tema** necesitan **Guardar**; lo que ve
antes es la vista previa, que es el sistema mismo.

**¿Puedo poner el color corporativo exacto?**
Sí, y el sistema le dice con cuánto contraste se lee. Donde no se leería, usa un tono más oscuro
**solo para el texto**.

**Me equivoqué con una política.**
**Historial**, en esa misma política: dice quién la cambió y cuándo.

**¿Apagar un aviso borra los que ya salieron?**
No. Deja de generar nuevos.

**Mi clínica no usa dictado.**
Apáguelo en **servicios de IA**: es el único que consume crédito.

**¿Dónde cambio el horario de atención?**
En la pestaña **Agenda** de esta misma pantalla.

:::sedes
Casi todo lo de esta pantalla es **de la clínica**: los datos, la apariencia, el emisor, los tipos
de cita y las políticas. Lo que se configura **por sede** es el horario, las salas, la caja, las
bodegas y el resguardo de controlados. Ver [Varias sucursales](cap:sucursales).
:::

## Relacionado

- [Puesta en marcha](cap:puesta-en-marcha)
- [Personal, roles, turnos y comisiones](cap:personal)
- [Recordatorios y envíos](cap:envios)
- [WhatsApp asistido](cap:whatsapp)
- [Agenda y citas](cap:agenda)
- [Cumplimiento y auditoría](cap:cumplimiento?)
