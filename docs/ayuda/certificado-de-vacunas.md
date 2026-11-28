# Certificado de vacunas

## Para qué sirve

Emitir el **papel que alguien de afuera va a leer**: la guardería que pide el esquema al día, el
hotel de mascotas, el criadero, la aerolínea o la aduana. Es el documento oficial de la clínica
sobre las vacunas y desparasitaciones de un paciente, firmado por un médico con su número de
colegiado, y **con un código que permite comprobar que lo emitió esta clínica**.

Hasta el 28 de noviembre de 2026 esto no existía: el expediente tenía las dosis, pero no había
forma de sacarlas en un documento. Se armaba a mano en un procesador de texto, que es exactamente
el papel que nadie puede verificar.

## Cuándo se usa

Cuando el dueño lo pide, normalmente antes de un viaje o de dejar al paciente en una guardería.
No hace falta que haya una atención abierta: se emite desde el expediente, en cualquier momento.

## Quién puede usarlo

Lo **emite un médico**, porque el documento lleva su firma y su número de colegiado: es él quien
certifica. Una vez emitido, cualquiera puede volver a descargarlo desde la pestaña — pero eso
genera un certificado nuevo, con su propio código (ver más abajo).

La **página de verificación no pide usuario**. Tiene que poder abrirla quien recibe el papel, que
no tiene ni va a tener cuenta en el sistema.

## Paso a paso

1. **Pacientes** › la ficha del paciente › pestaña **Vacunas** (o **Desparasitaciones**: el botón
   está en las dos, porque el certificado cubre las dos cosas).
2. **Certificado de vacunas**. Se emite y se descarga el PDF en el mismo clic.
3. Si el dueño no está en la clínica, **Enviárselo al cliente**: le llega por correo, con el
   enlace para verificarlo.

## Qué dice el certificado

- Los datos de la clínica: **nombre, logo, dirección y teléfono**.
- El paciente: **nombre, especie, raza, sexo, fecha de nacimiento, microchip** y número de
  expediente.
- El **propietario**, con su identificación.
- La lista de **vacunas y desparasitaciones**: fecha, tipo, producto, **lote**, próxima fecha y
  **quién la aplicó**.
- La **firma del médico** que lo emite, con su número de colegiado.
- Un **código bidimensional (QR)** y, al lado, los primeros caracteres del código de verificación.

### La marca «histórico»

Las dosis que la clínica **no aplicó** —las que el dueño trajo de otra clínica y se cargaron como
[registro histórico](registro-historico.md)— salen marcadas **histórico**, en el PDF y en la
página de verificación.

Esto no es un detalle de presentación: un certificado que presenta como propia una vacuna que la
clínica nunca puso **es un documento falso**. La clínica certifica lo que aplicó y **declara** lo
que le informaron. Las dos cosas valen, pero no son la misma.

### El código de verificación

Quien recibe el papel escanea el QR —o escribe la dirección— y abre una página que dice si el
certificado es auténtico, qué clínica lo emitió, cuándo, y **exactamente las mismas dosis que están
impresas**.

Esa página no muestra nada más. No muestra diagnósticos, ni otras visitas, ni el teléfono del
dueño, y **no se actualiza**: muestra lo que el certificado decía el día que se emitió. Un
certificado de marzo no deja ver lo que pasó en abril.

## Un ejemplo

El dueño de Toby viaja en diciembre y la aerolínea pide el esquema al día.

1. Un médico abre la ficha de Toby › **Vacunas** › **Certificado de vacunas**.
2. El PDF sale con cinco líneas. Cuatro son de la clínica. La quinta —la antirrábica de 2024, que
   le pusieron en otra clínica y se cargó como histórico— sale marcada **histórico**.
3. El dueño imprime el papel y lo presenta en el aeropuerto.
4. Quien lo revisa escanea el QR, ve **«Certificado auténtico»**, el nombre de la clínica, la
   fecha de emisión y las mismas cinco líneas, con la quinta marcada.

## Qué pasa después

- El certificado queda **guardado**: es lo que hace posible la verificación. No se puede editar ni
  borrar.
- Si se envió por correo, queda registrado **cuándo y por qué canal**, como cualquier otro envío al
  cliente.
- La próxima vez que se emita, **es un certificado nuevo**, con su propio código. El anterior sigue
  siendo verificable: cada papel que salió de la clínica se puede comprobar para siempre.

## Preguntas frecuentes y errores comunes

**Emití dos certificados del mismo paciente. ¿Cuál vale?**
Los dos. Cada uno dice lo que el expediente decía el día que se emitió, y cada uno se verifica por
separado. No se reutiliza el anterior a propósito: si entre uno y otro se aplicó un refuerzo, el
papel viejo no lo dice, y está bien que no lo diga.

**Me equivoqué en el certificado. ¿Lo corrijo?**
No se corrige: **se emite otro**. Corregir un documento ya emitido es falsificarlo, y la base no lo
permite. Si el error está en el expediente —una fecha, un lote—, corríjalo ahí y vuelva a emitir.

**La página de verificación dice que el certificado no se pudo verificar.**
Dos posibilidades: el código se copió incompleto —pruebe escaneando el QR en vez de escribirlo—, o
el documento no es auténtico. Un certificado emitido por esta clínica **siempre** se verifica.

**«No se le pudo enviar: …»**
El sistema respeta el [consentimiento y la franja horaria](glosario.md#consentimiento--franja-horaria)
del cliente. Si no consintió que se le escriba, o es fuera de la franja, el correo no sale y la
pantalla lo dice. Descargue el PDF y entrégueselo en mano.

**El paciente no tiene propietario asociado.**
El certificado se descarga igual, con el propietario en blanco, pero **no se puede enviar**: no hay
a quién. Asócielo en la ficha del paciente.

**No veo el botón.**
Solo lo ve un **médico**: el documento lleva su firma y su número de colegiado. Si es médico y no
tiene colegiatura cargada, el certificado sale sin ese dato — cárguela en su perfil, porque es lo
que hace que el papel valga afuera.

**¿Sirve para viajar al exterior?**
Sirve como certificado de la clínica. Los requisitos de cada país —certificado oficial del
Senasa, sellos, plazos— son aparte y los pide el dueño en la entidad que
corresponda. Esto es lo que la clínica puede certificar.
