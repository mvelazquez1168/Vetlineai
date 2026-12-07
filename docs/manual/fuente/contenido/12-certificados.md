---
id: certificados
titulo: Certificados
icono: comprobante
resumen: El carné de vacunación del paciente, y cómo cualquiera puede comprobar que es auténtico.
bajada: El certificado de vacunas se emite desde el expediente, se le manda al dueño y se puede verificar sin entrar al sistema.
origen: sistema
modulo: expediente
---

## Para qué sirve

El **[[certificado de vacunas]]** es el carné del paciente: qué se le aplicó, cuándo y qué viene
después. Es lo que el dueño necesita para un viaje, una guardería, una peluquería o un trámite.

Tiene algo que un papel no tiene: **se puede verificar**. Cada certificado lleva una dirección
propia; quien lo recibe la abre y ve los datos tal como los emitió la clínica, sin tener cuenta ni
entrar al sistema.

**Quién lo usa.** El médico lo emite; recepción se lo manda al cliente.

## Antes de empezar

:::antes
- Las [[vacuna|vacunas]] del paciente registradas, sean aplicadas acá o cargadas como
  [histórico](cap:preventivos#cargar-lo-que-se-aplico-antes).
- El **correo del cliente** en su ficha, si se lo va a mandar.
:::

## Emitir el certificado

{{captura certificado-vacunas-botones | Los botones de la pestaña **Vacunas** del paciente.}}

:::pasos
1. Entre a la pestaña **Vacunas** del paciente.
2. Presione **Certificado de vacunas**.
   > Se genera el PDF y se descarga en el mismo momento. **Emitir y descargar son un solo paso**:
   > no queda un certificado emitido que nadie bajó.
3. Para mandárselo al dueño, use **Enviárselo al cliente**.
   > Le llega por correo. Queda registrado cuándo se mandó y por qué canal.
:::

:::consejo
El certificado es una **foto del momento**: guarda lo que el paciente tenía aplicado el día en que
se emitió. Si después se le aplica otra vacuna, hay que emitir uno nuevo — el viejo no se
actualiza solo, y está bien que no lo haga: es un documento, no una pantalla.
:::

## Verificar un certificado

Quien recibe el certificado —una guardería, una aerolínea, otra clínica— puede comprobar que es
auténtico:

:::pasos
1. Abra la dirección del certificado, la que viene en el PDF.
   > No hace falta cuenta ni contraseña.
2. La página muestra los datos tal como los emitió la clínica: el paciente, su especie, su fecha
   de nacimiento, su [[microchip|número de microchip]], su número de expediente y su propietario.
:::

:::importante
Lo que hace que esto sirva es que **el certificado no se puede editar después de emitido**. El
sistema guarda su contenido y una huella de ese contenido: si alguien modificara el PDF, lo que
muestra la página de verificación ya no coincidiría.
:::

## Revocar un certificado

Un certificado emitido por error se puede **revocar**. No se borra: queda registrado quién lo
revocó y cuándo, y la página de verificación pasa a decir que ese certificado ya no vale.

:::irreversible
Revocar no se deshace. Si lo que pasó es que el certificado quedó viejo porque se aplicó otra
vacuna, **no hay que revocarlo**: se emite uno nuevo y listo.
:::

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «No se pudo verificar el certificado.» | La dirección está mal copiada, o el certificado fue revocado | Pídale a la clínica uno nuevo |
| El certificado sale sin alguna vacuna | Esa vacuna no está registrada en el expediente | Cárguela como [histórico](cap:preventivos#cargar-lo-que-se-aplico-antes) y emita de nuevo |
| El cliente no recibió el correo | La ficha no tiene correo, o el cliente no acepta recibir avisos | Revise su ficha y sus [[consentimiento\|consentimientos]] de contacto |

## Preguntas frecuentes

**¿Puedo emitir el certificado sin mandárselo al cliente?**
Sí. **Certificado de vacunas** lo descarga; **Enviárselo al cliente** es otro botón.

**El dueño lo perdió.**
Emita otro. No hay límite y cada uno queda registrado.

**¿El certificado incluye las desparasitaciones?**
Es el certificado de **vacunas**. Las desparasitaciones están en el expediente y en la app del
cliente.

**¿Sirve para viajar al exterior?**
Depende del país de destino, que suele pedir además un certificado oficial con otro formato. Este
acredita lo que la clínica aplicó.

:::sedes
El certificado sale del [[expediente]], que es de la clínica: lo emite cualquier sede con todo lo
aplicado en todas.
:::

## Relacionado

- [Vacunas y desparasitaciones](cap:preventivos)
- [Clientes y pacientes](cap:pacientes)
- [Imágenes y documentos](cap:documentos)
