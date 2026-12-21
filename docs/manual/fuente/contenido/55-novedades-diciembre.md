---
id: novedades
titulo: Novedades de diciembre
icono: aviso
resumen: Lo que cambió este mes, con el enlace al capítulo que lo explica entero.
bajada: Si usted ya conocía el sistema, esto es lo único que tiene que leer. Cada punto dice qué cambió, qué hay que hacer distinto y dónde está contado completo.
origen: sistema
---

## Para qué sirve

Para la persona que **ya sabe usar el sistema** y solo necesita saber qué cambió. Nada de esto es
una función nueva que haya que aprender desde cero: son cambios sobre pantallas que ya usaba.

:::consejo
Si algo de acá le cambia la rutina, el enlace del final de cada punto lleva al capítulo donde está
explicado entero, con sus capturas y su paso a paso.
:::

## En la caja

### Las tarjetas dicen lo cobrado, no lo que el cliente entregó

**Qué cambió.** Una cuenta de ₡1 356 pagada con un billete de ₡2 000 suma **₡1 356** en «Efectivo».
Antes sumaba ₡2 000, y eso hacía que la misma pantalla diera **dos cifras del mismo dinero**: la
tarjeta decía una y «Lo que debería haber» decía otra.

**Qué hay que hacer distinto.** Nada, y ese es el punto: ahora las tarjetas de la caja, «Cobrado
hoy», el reporte de ventas, el asesor y la exportación para el contador **leen todos la misma
definición**. Lo entregado no se perdió: sigue guardado y es lo que la exportación contable informa
aparte.

Entero en [Caja y cobro](cap:caja#la-pantalla).

### Se puede cobrar sin tener lista la facturación electrónica

**Qué cambió.** El envío de comprobantes a Hacienda tiene un **interruptor**, en
**Facturación › Emisor y credenciales**. Con el envío apagado la caja **cobra igual** y cada venta
sale con un **documento interno**, numerado y con la línea **SIN VALOR FISCAL** impresa.

**Qué hay que hacer distinto.** Saber que ese papel **no es una factura** y poder decírselo al
cliente: si pide factura electrónica, se pide en la clínica. Y saber que **lo cobrado mientras
estuvo apagado no se manda a Hacienda después**, porque emitirlo más tarde duplicaría el ingreso
declarado.

Entero en [El interruptor de envío a Hacienda](cap:facturacion#el-interruptor-de-envio-a-hacienda)
y en [Caja](cap:caja#cuando-la-clinica-todavia-no-factura-electronicamente).

### Devolver un producto desde la caja

**Qué cambió.** En la lista de cobros del día, cada fila trae **Devolución**. Se devuelve **una
línea, no la venta entera**, con un motivo de una lista cerrada.

**Qué hay que hacer distinto.** Dejar de anular la venta completa cuando el cliente devuelve una
sola cosa. Y recordar que **pedirla no es aplicarla**: la aprueba un administrador —o se aprueba en
el mismo paso, si quien la pide ya lo es—.

Entero en [Devolver un producto](cap:caja#devolver-un-producto-de-una-venta-cobrada).

## En la consulta

### El cierre ya no se traba

**Qué cambió.** Antes, tres cosas impedían cerrar una atención: la evaluación sin escribir, una
[[receta]] transcrita sin confirmar y un [[medicamento controlado]] sin dosis o sin [[lote]]. Una clínica
estuvo **dos días sin poder cerrar**. Ahora **nada traba el cierre**: lo que falta queda **anotado**
y la atención se marca **cerrada sin completar**.

**Qué hay que hacer distinto.** Leer las **dos listas** del resumen de cierre: lo **rojo** de verdad
no deja cerrar —son dos casos, y ninguno depende de lo que usted escriba—; lo **ámbar** dice «falta
esto, y cierra igual».

Y después, revisar. Lo que quedó sin llenar **no se arregla solo**.

Entero en [Cerrar y firmar](cap:expediente#cerrar-y-firmar).

### Consultas por completar

**Qué cambió.** Hay una pantalla nueva, **Clínica › Consultas por completar**, con las consultas que
se cerraron con algo sin llenar. Trae un filtro por rango de fechas y otro por **las que tocan el
libro de controlados**, que son las que no pueden esperar.

**Qué hay que hacer distinto.** Mirarla. Es la contraparte de que el cierre ya no trabe: lo que antes
era una pared ahora es una lista, y una lista que nadie abre no sirve de nada. Lo que falta se
corrige con una [[adenda]]: la consulta está firmada y no se reescribe.

**Con una salvedad, y es grande:** hoy esa lista **sale siempre vacía**, aunque haya consultas sin
completar. Está comprobado y anotado como defecto. Mientras tanto, la consulta cerrada sin completar
se revisa desde la **línea de tiempo** del paciente, que sí la muestra.

Entero en [Consultas por completar](cap:expediente#consultas-por-completar).

### El examen por sistemas está siempre

**Qué cambió.** Aparecía solo en algunas consultas. De los doce motivos del catálogo, **seis no
tenían plantilla** —gastro, desparasitación, enfermedad, herida, certificado y grooming— y en esas la
tarjeta **Objetivo** salía sin la lista de sistemas.

**Qué hay que hacer distinto.** Nada: aparece sola, también en las atenciones que ya estaban
abiertas.

Entero en [Los cuatro bloques del registro](cap:expediente#los-cuatro-bloques-del-registro).

### Los números se escriben con coma, y un error ya no borra el texto

**Qué cambió.** Los campos numéricos **no dejan teclear letras** —«120 lpm» no entra—, **la coma vale
como punto** —«38,5» es 38,5— y el valor fuera de rango **se marca en rojo mientras se escribe**, con
el rango en la frase.

**Qué hay que hacer distinto.** Nada que aprender, y una cosa que ya no va a pasar: hasta el 17 de
diciembre, un número que la base no podía leer **hacía rebotar todo el guardado** y se llevaba puesta
la evaluación escrita al lado. En la pantalla se veía; en el expediente no estaba.

Entero en [Los campos de números](cap:expediente#los-campos-de-numeros).

## En los avisos a los clientes

### «Lo que se enviaría» ahora dice si hoy ya salió

**Qué cambió.** Un selector **Hoy / Próximo envío**, arriba de todo, y el aviso de si el envío del
día **ya salió**. Si salió, la pantalla dice que lo de abajo es «lo que quedó pendiente, no lo que va
a salir».

**Qué hay que hacer distinto.** Revisar con **Próximo envío** cuando se quiere ver lo que va a salir
mañana. Y no volver a aprobar una lista de la que ya salió la mitad: el 16 de diciembre se aprobaron
18 avisos que habían salido cincuenta minutos antes.

Entero en [Hoy, o el próximo envío](cap:envios#hoy-o-el-proximo-envio).

### La limpieza dental es un preventivo

**Qué cambió.** Tiene su propia pestaña en el expediente y su propio aviso al dueño, con **15 días de
anticipación**, igual que las [[vacuna|vacunas]] y las [[desparasitación|desparasitaciones]].

Entero en [Las pestañas del expediente](cap:pacientes#las-pestanas-del-expediente).

## Para la clínica

### La clínica de marcha blanca

**Qué cambió.** Existe la posibilidad de tener una **copia de la clínica para practicar**: el mismo
catálogo y los mismos clientes, con el expediente vacío.

**Qué hay que hacer distinto.** Saber reconocerla, porque la pantalla se ve igual. Y saber que
**desde ahí no le llega nada a ningún cliente**, aunque haya dado su [[consentimiento]]: el freno es
de la clínica, no del cliente ni del canal.

Entero en [La clínica de marcha blanca](cap:configuracion#la-clinica-de-marcha-blanca).

## Preguntas frecuentes

**Si el cierre ya no se traba, ¿puedo cerrar cualquier cosa?**
Sí, y queda escrito qué faltaba. No es un permiso: es que una clínica con pacientes adentro no puede
quedarse sin poder cerrar consultas por una validación nuestra. La revisión pasó del momento del
cierre a **Consultas por completar**.

**¿El documento interno sirve para la declaración de impuestos?**
No. Lo dice el papel: **sin valor fiscal, no se declaró a Hacienda**. Sirve como comprobante de
entrega para el cliente y para el control interno de la clínica.

**¿Puedo mandar a Hacienda lo que cobré con el envío apagado?**
No, y es a propósito: emitirlo después **duplicaría el ingreso declarado**.

**Escribí «3/5» en condición corporal y el sistema me lo marcó. ¿Está mal?**
Depende de en qué escala mide su clínica. Si mide en 9, el sistema **no convierte** ese 3 de 5 a la
escala de 9 —sería inventar una medición—: pide el valor en la escala de la clínica, o cambiarla en
Configuración.

**¿Por qué «Cobrado en esta sesión» y «Cobrado hoy» dan distinto?**
Porque son dos cosas. Si la caja se abrió ayer y no se cerró, «esta sesión» suma los dos días —que es
con lo que cuadra la gaveta— y «hoy» suma solo el día. La pantalla lo avisa y recomienda cerrarla.

## Relacionado

- [Caja y cobro](cap:caja)
- [Expediente y atención](cap:expediente)
- [Facturación electrónica](cap:facturacion)
- [Recordatorios y envíos](cap:envios)
- [Configuración de la clínica](cap:configuracion)
