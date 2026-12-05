# Paquetes y pagos, avisos e invitaciones en la app

Tres pantallas del cliente que la clínica no administra, pero cuya información sale de lo que la
clínica hace todos los días. Vale la pena saber de dónde sale cada cosa, porque cuando un cliente
reclama «no me aparece», la respuesta casi siempre está en caja o en el CRM.

## Paquetes y pagos

**Qué ve el cliente**: sus paquetes con cuánto le queda de cada cosa («Quedan 2 de 4»), y el
historial de sus compras con el detalle de cada línea.

- Los paquetes salen de los que la clínica le vendió. Un paquete **cancelado** no se muestra; uno
  vencido o agotado sí, en «Paquetes anteriores», con su estado.
- Una línea que el paquete cubrió aparece como **«Cubierto por paquete»**, no como ₡0. Se reconoce
  porque hay un consumo de paquete asociado a ese cargo, que es lo que la caja registra.
- El botón **«Ver el comprobante»** aparece solo si hay una factura electrónica **aceptada por
  Hacienda** para esa compra. Si la clínica todavía no emite comprobantes, o el comprobante fue
  rechazado, no hay botón: entregarle al cliente un documento que Hacienda no aceptó sería peor
  que no dárselo.
- En el resumen de una visita hay además **«Descargar la factura de la visita»**, que aparece
  cuando esa visita se cobró en una sola cuenta. Si se cobró en dos, el botón no sale y el cliente
  las ve todas acá, con su fecha: elegir una al azar sería darle la equivocada.

## Avisos

**Qué ve el cliente**: los avisos que la clínica le mandó, agrupados en hoy / esta semana / antes,
con un punto en los que no leyó. Al tocarlos, lo llevan a donde corresponde.

- **Es la misma tabla que la clínica ve.** No hay una lista aparte: lo que el cliente marca como
  leído es lo mismo que la clínica ve como leído.
- **Lo que no salió, no se muestra.** Un aviso que el consentimiento o la franja horaria
  bloquearon queda registrado para la clínica, pero el cliente no lo ve: él no recibió nada, y
  mostrárselo le diría que la clínica le escribió cuando no lo hizo.
- El agrupado usa **el día de la clínica**, no la hora del servidor.

### Los avisos en el teléfono (push)

El cliente los activa desde esta pantalla, no al entrar a la app: un permiso que salta en la
primera pantalla se rechaza casi siempre, y el navegador no vuelve a preguntar nunca.

- **El push acompaña al correo, no lo reemplaza.** El aviso sale por su canal normal igual. Si
  compitiera, un recordatorio de vacuna saldría solo al teléfono, y un teléfono sin batería no es
  un buzón de correo.
- **Respeta el consentimiento** como cualquier otro canal: mismo interruptor, misma franja
  horaria, mismo tope de promociones.
- **En una clínica de demostración no sale**, salvo a los clientes de la lista de prueba.
- **En iPhone solo funciona con la app instalada** en la pantalla de inicio. La pantalla se lo
  dice al cliente cuando el navegador no soporta notificaciones.
- Al cerrar sesión se da de baja **ese** dispositivo, no todos: el mismo cliente puede tener la
  app en el teléfono y en la tableta.

## Invite a un amigo

**Qué ve el cliente**: su código personal, el enlace para compartir, qué gana cada uno y en qué
estado va cada invitado.

- Todo sale del **programa de referidos** de la clínica (CRM › Fidelización). Lo que se promete
  —«₡10 000 a favor», «20 % de descuento»— lo escribe el programa, no la app: el día que la
  clínica cambie el programa, la app cambia sola.
- Si el programa está apagado, la pantalla lo dice y no muestra ningún código.
- Los estados que el cliente ve son cuatro: **invitado**, **falta su visita**, **ya vino** y
  **beneficio entregado**.
- Un referido **rechazado** —porque ya era cliente, o porque es el mismo contacto— **no aparece**.
  No es un descuido: mostrarlo pondría al cliente a reclamar un beneficio que el programa nunca le
  prometió.
- El tope anual que muestra se cuenta sobre los beneficios ya otorgados, igual que lo cuenta el
  programa al otorgar.
