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
   > Le llega por correo. Queda registrado cuándo se mandó y por qué canal. Si no se le puede
   > escribir, el sistema lo dice con todas las letras —«No se le pudo enviar: … Descárguelo y
   > entrégueselo»— en vez de dejarlo creyendo que salió.
:::

:::importante
**El certificado del médico y el carné de la app no son lo mismo.** El certificado lo emite la
clínica desde acá, lo firma un médico y sirve para un viaje o un trámite. El **carné** lo genera
**el cliente desde su teléfono**, lleva su propio código y se explica en
[La app del cliente](cap:app-cliente). Los dos se verifican en la misma página pública.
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
2. La página contesta **«Certificado auténtico»** y dice quién lo emitió y cuándo: «Lo emitió
   Clínica … el 15 de diciembre de 2026. **Lo que ve a continuación es exactamente lo que el
   documento decía el día que se emitió**».
3. Debajo, los datos tal como los emitió la clínica: el paciente, su especie, su fecha de
   nacimiento, su [[microchip|número de microchip]], su número de expediente y su propietario; la
   tabla de **Vacunas y desparasitaciones** con fecha, tipo, producto, [[lote]], próxima y quién
   aplicó; y **Emitido por**, con el médico y su **colegiatura**, la clínica, su dirección y su
   teléfono.
4. Al pie, el **código de verificación del documento**, que «debe coincidir con el que está impreso
   junto al código de barras bidimensional».
:::

:::importante
**Las dosis marcadas «histórico» están, y dicen que no son de la clínica.** La página lo aclara:
«no las aplicó esta clínica: las registró por lo que informó el propietario, con el documento que
trajo de otra clínica. **Figuran en el expediente, pero la clínica no las certifica como propias**».
:::

Si el código no corresponde a ningún certificado emitido, la página contesta **«Este certificado no
se pudo verificar»** y explica las dos razones posibles: que el documento no sea auténtico, o que
el código se haya copiado incompleto.

:::consejo
Un código que no verifica **no es automáticamente un documento falso**. Antes de desconfiar: si lo
escaneó, pruebe otra vez; si lo escribió a mano, revise carácter por carácter.
:::

:::importante
Lo que hace que esto sirva es que **el certificado no se puede editar después de emitido**. El
sistema guarda su contenido y una huella de ese contenido: si alguien modificara el PDF, lo que
muestra la página de verificación ya no coincidiría.
:::

## Dar de baja el carné de la app

En la misma pestaña **Vacunas**, cuando la mascota tiene algún carné vivo, aparece un tercer
botón: **Dar de baja el carné de la app** —o **Dar de baja N carnés de la app**, si hay varios—.
No aparece si no hay ninguno: un botón que no hace nada es peor que no tenerlo.

Sirve para un caso concreto: **el enlace del QR es un portador**. Quien lo tiene, ve el carné. Si
el cliente lo compartió con la guardería equivocada, o si la clínica descubre que un dato estaba
mal, lo único que hace que ese papel deje de valer es cortar el enlace.

:::irreversible
Se dan de baja **todos los carnés vivos de esa mascota, no uno**. La pantalla lo dice antes:
«quien escanee el código QR deja de ver el carné y la página dice que no es válido».

**No borra ninguna vacuna ni el certificado emitido por un médico**, y **el cliente puede generar
uno nuevo desde su app cuando quiera**: dar de baja el carné no le cierra la puerta, le invalida
el papel que circuló.
:::

:::importante
**El certificado que emite el médico no se puede dar de baja desde ninguna pantalla.** Si se emitió
con un error, lo que hay es emitir uno nuevo —el certificado es una foto del momento— y, si el
viejo ya se entregó, avisarle a quien lo recibió. Está anotado en `vacios-encontrados.md`.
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
