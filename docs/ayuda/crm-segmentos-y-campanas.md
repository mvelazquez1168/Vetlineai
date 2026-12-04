# Segmentos y campañas

## Para qué sirve

Para escribirle a un grupo concreto de clientes —no a todos— y poder decir después **cuánto vendió
esa campaña**, no cuántos mensajes salieron.

Dos piezas:

1. **Un segmento** es una regla: «perros senior sin chequeo en 12 meses». Se evalúa cada vez que se
   abre, así que dentro de seis meses significa lo mismo con otros perros.
2. **Una campaña** es un mensaje a un segmento, con su oferta opcional, su costo y su medición.

## Cuándo se usa

Cuando hay algo concreto que ofrecer a un grupo concreto: la temporada de antiparasitarios, el mes
flojo que hay que llenar, los clientes de grooming que nunca compraron alimento.

## Quién puede usarla

- **Ver segmentos y campañas**: recepción y administrador (`crm.ver`).
- **Crear o editar segmentos**: `crm.segmentos.editar`.
- **Crear campañas**: `crm.campanas.crear`.
- **Aprobar y enviar campañas**: `crm.campanas.aprobar`.

**Quien crea una campaña no la puede aprobar.** Es el mismo criterio de cuatro ojos del arqueo de
caja: una campaña le escribe a trescientos clientes y puede llevar un descuento.

## Paso a paso · segmentos

1. **CRM** › pestaña **Segmentos**.
2. La clínica arranca con cuatro sugeridos: perros senior sin chequeo, gatos con vacuna vencida,
   clientes de grooming sin compra de alimento, y clientes que se espaciaron.
3. **Ver quiénes caen** muestra cuántos son **ahora mismo** y la lista, **paginada y buscable**:
   se puede recorrer entera, buscar a alguien por nombre, teléfono o correo, y **descargarla en
   Excel** con todas las filas —no solo las de la página—.
4. Los sugeridos **se duplican**, no se editan: son el punto de partida de cualquier clínica. Los
   suyos se editan, se duplican y se borran.

### Armar un segmento nuevo

1. **Nuevo segmento**.
2. Póngale nombre y, si quiere, una frase que diga para qué es.
3. Elija si un cliente entra cuando **se cumplen todas** las condiciones o cuando **se cumple
   alguna**.
4. **Agregar condición**, las que haga falta: especie, raza, etapa de vida, días sin visitar,
   cantidad de visitas o de mascotas, preventivos vencidos, saldo, gasto o uso de una línea,
   consentimiento, canal preferido, riesgo de abandono, o un texto del nombre o del contacto.
5. Mientras arma, abajo dice **cuántos clientes caen hoy**. Es el número de verdad, calculado por el
   servidor: si dice 12, son 12.
6. **Crear segmento**. Aparece en la lista y en **Nueva campaña**.

**Lo que este formulario no hace:** agrupar condiciones entre paréntesis —«(perros y senior) o
(gatos y mayores de 10)»—. Si abre un segmento que sí las tiene, se lo dice y lo deja como está, en
vez de simplificarlo y cambiar a quién incluye sin avisarle.

### Qué hacer con un segmento abierto

Dos botones, arriba de la lista:

- **Crear campaña con este segmento** — lleva a Nueva campaña con el segmento ya elegido. De ahí en
  adelante es la campaña de siempre: consentimiento, enlace de baja y aprobación.
- **Crear iniciativa de llamadas** — convierte el segmento en **una tarea de llamada por cliente**,
  repartidas por turnos entre las personas que elija, y abre una iniciativa que mide a 30 días
  cuántos de esos clientes volvieron. El avance se ve en **Iniciativas**.

Si marca algunos clientes con las casillas, las dos acciones se aplican **solo a ellos**. Sin marcar
a nadie, al segmento entero — y la pantalla lo dice antes de que apriete.

## Paso a paso · campañas

1. **CRM** › pestaña **Campañas** › **Nueva campaña**.
2. Nombre, segmento, canal (WhatsApp o correo) y el mensaje. En el mensaje se pueden usar tres
   variables: `{{cliente}}`, `{{mascota}}` y `{{clinica}}`.
3. Opcional: un **descuento**, que no puede pasar el tope de la clínica.
4. El **grupo de control**: un porcentaje que **no** va a recibir nada. Es lo que permite medir.
5. **Ver a quiénes llega y cuánto cuesta** — antes de guardar nada. Muestra:
   - cuántos hay en el segmento y cuántos son **contactables**;
   - **el detalle de los que no**, con el motivo de cada uno;
   - el **costo del envío**;
   - **cuánto margen cuesta la oferta**, con su supuesto escrito;
   - si el grupo de control alcanza para que la diferencia sea concluyente;
   - **cómo se va a ver el mensaje** con las variables resueltas.
6. **Guardar borrador.**
7. **Otra persona** con permiso de aprobación la abre y la **aprueba**. Ahí se toma la foto: quién
   recibe, quién queda en el grupo de control y quién queda excluido y por qué.
8. **Enviar lote.** Se envía en lotes y se puede repetir hasta que no queden pendientes.
9. **Medir**, cuando pasó la ventana.

### Los que no se pueden contactar

Siete motivos, y todos se muestran con su explicación:

| Motivo | Qué significa |
|---|---|
| No autorizó promociones | Nunca dio consentimiento, por ningún canal. |
| Su mascota está dada de baja | Falleció, se extravió o se transfirió. También cuando **no tiene ninguna mascota activa**: una promoción de veterinaria a alguien sin mascota no corresponde. |
| No tiene teléfono ni correo | Falta el dato de contacto. |
| Fuera de la franja horaria | Se reprograma, no se pierde. |
| Llegó al tope del mes | Ya recibió el máximo de mensajes promocionales. |
| Ya recibió uno igual hace poco | La ventana de duplicados. |
| Mascota en tratamiento delicado | Está internada: la clínica ya habla con el dueño todos los días. |

Los tres primeros se arreglan: pedir el consentimiento, cargar el teléfono. Para eso está el detalle.

## Un ejemplo con números

Segmento: **clientes de grooming sin compra de alimento**. Caen **48**.

Previsualización con un 10 % de descuento y un 20 % de grupo de control:

- **48** en el segmento;
- **31** contactables. Los 17 que no: 11 sin consentimiento, 4 sin teléfono ni correo, 2 con la
  mascota dada de baja;
- **6** al grupo de control, **25** reciben;
- **costo del envío**: 25 × ₡25 = **₡625**;
- **costo en margen de la oferta**: los 25 gastaron en promedio ₡120 000 en el último año; con un
  10 % y suponiendo que lo use 1 de cada 5, son **₡60 000**;
- el grupo de control de 6 **no es concluyente**: hacen falta 30 en cada grupo.

Un mes después, la medición:

- los 25 que recibieron gastaron ₡18 000 por cliente;
- los 6 del control, ₡11 000 por cliente;
- la diferencia es ₡7 000 por cliente → la campaña **parece** haber agregado ₡175 000…
- …pero con 6 clientes en el control **la pantalla no da ese número**: dice que no es concluyente.

Con un segmento de 400 y un control de 40, el mismo cálculo sí se muestra, y descontando ₡625 de
envío y ₡60 000 de oferta queda el neto.

## Qué pasa después

- **El segmento sigue vivo.** La campaña guardó la foto de a quién le escribió, para poder medir;
  el segmento sigue cambiando con los clientes.
- **Los del grupo de control no reciben nada.** Si recibieran, no habría con qué comparar.
- **Cada envío vuelve a pasar por el filtro**, aunque ya pasó al aprobar: entre la aprobación y el
  envío el cliente pudo haber pedido la baja.
- **Las respuestas vuelven a la línea de tiempo** del cliente y aparecen en la bandeja del día.
- **El WhatsApp está simulado** mientras la pantalla lo diga: los mensajes se registran y cambian de
  estado como lo harían de verdad, pero no salen a ningún teléfono.

## Preguntas frecuentes y errores comunes

**¿Por qué no puedo aprobar mi propia campaña?**
Porque quien la escribió ya decidió que estaba bien. La aprobación sirve si la hace otra persona.

**Aprobé la campaña y ahora quiero cambiarle una palabra.**
Una campaña aprobada no se edita: el que aprobó aprobó un texto concreto. Duplíquela, cámbiela y
pídale que apruebe la nueva.

**«Entregados: no se sabe».**
Con el WhatsApp simulado nadie informa la entrega ni la lectura: esos dos datos los manda el
proveedor real por webhook. Mostrar un 0 diría «nadie lo abrió», que sería falso.

**La campaña dice que no se pagó.**
Compare el neto con el costo. Si el descuento costó más margen que la venta que agregó, la campaña
no se pagó — y eso es un resultado útil: la próxima va sin descuento, o con uno menor.

**¿Para qué sirve un grupo de control si pierdo esas ventas?**
No se pierden: esos clientes pueden venir igual, y de hecho es lo que se está midiendo. Sin control,
toda la venta del mes se le atribuye a la campaña, incluida la que habría ocurrido igual.

**El descuento que quiero poner no me lo acepta.**
Pasa el tope de descuento de la clínica (*Administración › Políticas*). Una campaña no puede ser la
forma de saltearse el tope del mostrador.

**Quiero el mismo segmento que la lista de «grooming sin productos» del módulo de análisis.**
Es exactamente el tercer segmento sugerido. Los dos salen de la misma base de datos de uso por
línea, así que dan el mismo número.

---

## Quién aprueba una campaña

Una campaña aprobada **ya no se edita**: la aprobación es el punto donde alguien se hace responsable
del texto que va a salir. Por eso, por omisión, la revisa otra persona — el mismo criterio de cuatro
ojos del arqueo de caja.

Eso se puede configurar en **Administración › Políticas**, en «Quién aprueba una campaña»:

| Opción | Qué hace |
|---|---|
| **Automática** (la de fábrica) | Lo decide el tamaño de su clínica: con **una sola** persona con permiso de aprobar, puede aprobar las suyas; con **dos o más**, cada campaña la revisa otra persona. |
| **Obligatoria** | Siempre la revisa otra persona. Si no hay otra persona con el permiso, la dirección puede aprobar la suya — y queda registrado. |
| **Opcional** | Quien arma la campaña puede aprobarla. También queda registrado. |

En la pestaña **Campañas**, arriba de la lista, dice cuál regla rige hoy y por qué.

### «Se autoaprobó»

Cuando alguien aprueba una campaña que él mismo armó, la columna **Aprobación** lo muestra con una
etiqueta ámbar. No es un error ni un reproche: es el rastro de que **nadie más la revisó**, y es
exactamente lo que hace falta ver cuando se audita qué salió a nombre de la clínica.

La marca se guarda en el momento de aprobar. No se deduce comparando después quién creó y quién
aprobó, porque esa comparación deja de servir el día que una de las dos personas se da de baja.
