---
id: app-cliente
titulo: App del cliente
icono: chat
resumen: Qué ve el dueño en su teléfono y qué controla la clínica.
bajada: La app del dueño de la mascota: qué puede pedir, qué se le publica y qué nunca sale del expediente por su cuenta.
origen: sistema
modulo: app_cliente
---

## Para qué sirve

Es la aplicación que usan **los dueños**, no la clínica. Desde el teléfono ven las mascotas, el
carné de vacunas, lo que la clínica les publique, piden citas y responden.

La regla que gobierna todo el módulo, y que aparece repetida en varias pantallas del expediente:

> **El cliente solo ve lo que usted publique. Nada sale del expediente por su cuenta.**

**Quién lo usa.** La administración configura. Recepción contesta lo que los clientes piden.

## Antes de empezar

:::antes
- El módulo **app_cliente** habilitado.
- Los [tipos de cita](cap:puesta-en-marcha#6-los-tipos-de-cita) de la clínica: de ahí sale lo que
  el cliente puede pedir.
- Los **términos** que el cliente acepta al entrar.
- El [horario](cap:puesta-en-marcha#4-el-horario-de-atencion) y los médicos, para las franjas.
:::

## La pantalla de la clínica

{{captura app-cliente-general | **Comercial › App del cliente**.}}

Tiene cinco partes: **la dirección de la app**, **las citas pedidas** que esperan respuesta,
**las reservas en línea**, **las promociones** y **los términos**.

### La dirección de la app

Es lo primero que hace falta y no está en ningún otro lado: **la dirección que se le pasa a los
clientes**, con su botón **Copiar** para pegarla en el Instagram de la clínica o imprimirla en el
mostrador.

:::importante
**El cliente no crea una cuenta.** Entra «con el correo que tiene registrado acá y un código de
6 dígitos: **no hay contraseña que recordar ni cuenta que crear**». Si su correo no está en la
ficha, no puede entrar: ahí es donde se arregla.
:::

## Las citas que piden los clientes

Arriba de todo, lo que está esperando: «Citas pedidas desde la app».

:::importante
**La hora les queda guardada mientras ustedes contestan. Si nadie contesta, se suelta sola y al
cliente se le avisa.** No queda un hueco bloqueado para siempre por una solicitud que nadie miró,
y el cliente no se entera tarde.
:::

## Qué pueden pedir

{{captura app-cliente-reservas | **Reservas en línea**: qué, con quién y en qué horas.}}

:::pasos
1. Entre a **Comercial › App del cliente**.
2. Encienda **Recibir citas desde la app**.
3. Elija **cómo se confirman**:
   - **Las confirma recepción** — la solicitud espera a una persona.
   - **Quedan agendadas solas** — entran directo a la agenda.
4. Ajuste las reglas: **antelación mínima**, **hasta cuántos días adelante**, **hasta cuántas
   horas antes pueden cancelar**, **cuántos minutos se les guarda la hora** y **cuántas citas
   pendientes** puede tener cada cliente.
5. En **Qué se puede pedir**, agregue los tipos de cita que quiera ofrecer.
:::

:::consejo
Los tipos salen de los [tipos de cita](cap:puesta-en-marcha#6-los-tipos-de-cita) de la clínica,
pero **el nombre que ve el cliente puede ser otro**: adentro «Grooming raza pequeña · 60 min», en
la app «Baño y corte». Cada tipo muestra con cuántos profesionales y cuántas franjas abiertas
cuenta.
:::

**Cómo lo ve el cliente** muestra la tarjeta tal como aparece en el teléfono antes de publicarla.

:::importante
**Publicar en la app es un permiso aparte.** No alcanza con entrar a la pantalla: quien no lo
tenga ve la configuración y no puede publicar, y la pantalla se lo dice en vez de dejar el botón
sin efecto.
:::

:::importante
**El tiempo que se le guarda la hora se cuenta en horario de atención, no en horas de reloj.**
«Salta las noches, los días que la clínica no abre y los feriados. Una solicitud de las 10 de la
noche empieza a contar cuando la clínica abre.»

Con minutos de reloj, una solicitud de las 22:00 con cuatro horas de plazo vencía a las 02:00,
cuando no había nadie para contestarla.
:::

## Los patrocinios

{{captura app-cliente-patrocinios | **Patrocinios**: quién aporta, una marca o un proveedor.}}

Un patrocinio es lo que **alguien de afuera** aporta para que aparezca en la app: una marca de
alimento, un laboratorio.

En **Quién aporta** se elige de una sola lista que trae **las marcas y los proveedores juntos**,
y **cada opción dice cuál es**: «Royal Canin (marca)», «Droguería del Valle (proveedor)».

:::consejo
Las dos cosas pueden aportar de verdad, y **no son la misma**: «la marca que pone el producto no
suele ser el proveedor que factura». Por eso la lista lleva las dos, separadas y rotuladas.
:::

## Las promociones

{{captura app-cliente-promociones | **Promociones en la app**.}}

«Lo que sus clientes ven en el carrusel de Inicio y en la pantalla de Promociones. **Arrastre una
para cambiarle el lugar en el carrusel.**»

Cada promoción tiene su **vigencia**, dónde aparece, si es **compartible** y **Ver números** para
medirla. **Ver como cliente** abre la vista del dueño.

### Comparta y gane

Es la promoción del [programa de referidos](cap:fidelizacion#los-referidos) dentro de la app:
«Invite a un amigo — Ustedes dos reciben ₡5 000 de crédito», con su **reglamento** a la vista.

El cliente comparte su enlace, el referido entra por ahí y, cuando **paga su primera visita**, los
dos reciben su beneficio.

## Qué ve el dueño

| En la app | De dónde sale |
|---|---|
| Sus mascotas, con especie, raza y edad | La ficha del [[paciente]] |
| El carné de [[vacuna\|vacunas]] y [[desparasitación\|desparasitaciones]] | El [[expediente]] |
| Lo que la clínica le publique de una visita | **Solo lo publicado** |
| Sus citas, y pedir una nueva | La [[agenda]] |
| Promociones y Comparta y gane | Esta pantalla |
| Su cuenta y sus pagos | La [[caja]] |

:::importante
En varias pestañas del expediente aparece el bloque **Para la app del cliente** con la misma
frase: «El cliente solo ve lo que usted publique». Publicar es una acción del equipo, visita por
visita: **nada se publica solo**.
:::

## Los términos

Los que el cliente acepta al entrar a la app. Se editan desde esta misma pantalla, y queda
registrado **qué versión aceptó cada cliente y cuándo**.

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «No hay nada pendiente de contestar.» | Ninguna solicitud espera | No es un error |
| «Si nadie contesta, se suelta sola y al cliente se le avisa.» | Es la regla de las solicitudes | Conteste dentro del plazo si quiere conservar la hora |
| «Todavía no hay nada para publicarle a este cliente.» | Nadie publicó nada de ese paciente | Publique desde la pestaña que corresponda del expediente |
| Un tipo de cita sin franjas abiertas | Ningún profesional tiene horario para ese tipo | Revise el horario y los médicos asignados |

## Preguntas frecuentes

**¿El cliente ve el expediente completo?**
No. Ve sus mascotas, su carné y **lo que la clínica le publique**.

**¿Las citas de la app entran solas a la agenda?**
Depende de **Cómo se confirman**. Con «Las confirma recepción», esperan.

**¿Puedo ofrecer solo algunos servicios?**
Sí: **Qué se puede pedir** se arma tipo por tipo, y el nombre que ve el cliente puede ser otro.

**¿Cómo sé si una promoción sirvió?**
**Ver números**, en la propia promoción.

**El cliente dice que la app le soltó la hora.**
Es lo previsto: la hora se guarda unos minutos mientras la clínica contesta. Pasado ese plazo se
libera y se le avisa.

:::sedes
El cliente **elige la sucursal al reservar**, y las franjas que ve son las de esa sede: su horario
y sus médicos.

Las **promociones y los banners** se pueden publicar por sede, que es lo que permite anunciar algo
de un local sin molestar a los clientes del otro.
:::

## Relacionado

- [CRM](cap:crm)
- [Fidelización y referidos](cap:fidelizacion)
- [Agenda y citas](cap:agenda)
- [Clientes y pacientes](cap:pacientes)
- [Varias sucursales](cap:sucursales)
