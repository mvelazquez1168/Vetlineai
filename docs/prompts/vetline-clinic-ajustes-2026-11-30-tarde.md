# Vetline Clinic — Ajustes de la revisión del 30 de noviembre (tarde)

> Prompt para Claude Code. Hallazgos de mi revisión en el navegador de los módulos construidos anoche (CRM, fidelización, paquetes y referidos, reportes). Va **al terminar `vetline-clinic-ajustes-2026-11-30.md`** (secciones 4 a 6 en curso) y **antes** de las secciones parciales que quedan de la matriz de cobertura.
> Rige la guía rectora y el documento de pilares (contratos C1 a C9). Antes de cambiar cada pantalla, releva lo que hace hoy y anótalo en la bitácora; luego construye sin esperar confirmación. Un commit por sección.

## 1. Tarjetas de indicadores más intensas

El fondo al 5 % es demasiado tenue: las tarjetas no se distinguen (ejemplo: Fidelización › Tablero). En el componente común de tarjeta de indicador, manteniendo AA:

- fondo de la tarjeta al **12–15 %** del color de su métrica, con texto oscuro (verifica 4.5:1);
- **ícono en un círculo de color sólido** de la métrica, con el ícono en blanco (verifica 3:1);
- **franja de color de 4 px** en el borde superior de la tarjeta.

Actualiza el verificador de contraste con los valores nuevos y revisa las 57 tarjetas.

En Fidelización, la **banda de encabezado aparece vacía**: falta el título y la descripción, como en las demás pantallas. Ajusta además los **datos de demostración de fidelización** para que la retención anual sea realista (60–75 %), no 100 %.

## 2. CRM: ubicación, ficha 360 y aprobación

- Mueve la opción **CRM** del grupo Administración al grupo **Comercial** del menú, junto a Caja e Inventario. Las URL viejas redirigen.
- En la ficha del propietario, renombra la pestaña "Oportunidades e indicadores" a **"Visión 360 (CRM)"**. En la bandeja del día, las oportunidades y los segmentos, el nombre del cliente abre su ficha directamente en esa pestaña.
- La **aprobación de campañas por otra persona** queda configurable en Administración: obligatoria u opcional, opcional por defecto cuando la clínica tiene un solo usuario de dirección. Si es obligatoria y no hay otra persona con permiso, la dirección puede aprobar la suya y queda registrado que se autoaprobó.

## 3. CRM: acciones sobre las oportunidades

Hoy la lista de oportunidades (CRM › Oportunidades) solo permite abrir la ficha del propietario. El 14 pedía "la acción a un clic":

- **Acciones en cada fila**, sin abrir la ficha:
  - **contactar:** enviar el mensaje sugerido (correo, y WhatsApp asistido cuando exista el 20) o **llamar y registrar el resultado** (contestó, agendó, no le interesa, número equivocado, no contesta);
  - **agendar:** abre la agenda con el cliente, la mascota y el servicio cargados; la cita convierte la oportunidad;
  - **asignar responsable;**
  - **descartar** con motivo.
- **Selección múltiple** con casillas y acciones en bloque: crear una campaña con los seleccionados, guardarlos como segmento, asignarlos a una persona, descartarlos.
- **Valor estimado:** las oportunidades de "control sin agendar" muestran "sin estimar" y el total abierto da ₡0. El valor sale del precio vigente del servicio correspondiente (la consulta de control, la vacuna, el producto de recompra); solo queda "sin estimar" si de verdad no hay precio, y entonces se lista en Calidad de datos.
- **Texto explicativo claro:** el mensaje de arriba ("se resolvieron 50… el resto se resolvió sola…") no se entiende. Redáctalo para quien no conoce el motor; por ejemplo: "Hay 55 oportunidades abiertas por ₡X. En los últimos 30 días, 50 clientes volvieron por su cuenta; todavía no hay contactos hechos desde el CRM para medir cuánto vendió el CRM".

## 4. Reportes: el tablero de la clínica del diseño original

El diseño del flujo (`docs/diseno/vetline-clinic-flujo-interactivo.html`, paso 19 "Dashboards actualizados") tiene un tablero que no está en Reportes. Releva qué tiene hoy **Reportes › Clínica** contra ese diseño y completa, sin duplicar datos (todo sale de los módulos dueños y del diccionario de métricas):

- **Ingresos por línea de negocio:** barras horizontales con el color fijo de cada línea; clic en una barra → detalle (drill-down).
- **Atenciones por día:** el último mes en barras, con el día de hoy resaltado.
- **Afinidad entre líneas:** el hallazgo destacado del 13 (por ejemplo, "38 % de los clientes de grooming también compró en farmacia"), con la muestra, "correlación no implica causa" y el enlace al análisis completo.
- **Inventario crítico:** productos bajo mínimo con su orden de compra en camino, y los que vencen en 60 días.
- **Bandeja del día:** lo pendiente de hoy (clientes a contactar, atenciones sin cerrar, presupuestos por vencer, órdenes en camino, campañas por aprobar), cada ítem con su enlace, y una pregunta sugerida al asesor que lo abre con esa pregunta.

Con el período elegible y la exportación con logo, como el resto de los dashboards.

## 5. Referidos y paquetes en la caja y la agenda

- **Beneficios de referidos en la caja:** el crédito a favor se aplica como anticipo. Pero los **beneficios pendientes** (descuento o servicio gratis) tienen su función en `referidos.ts` y la pantalla de Cobrar no los muestra. Al abrir la cuenta de un cliente con beneficios pendientes, la caja los muestra de forma visible y ofrece aplicarlos a la línea correspondiente. Verifica que también muestre el **saldo a favor disponible** antes de elegir los medios de pago.
- **Reserva de sesión al agendar:** al agendar una cita de un servicio cubierto por un paquete vigente, la sesión queda **reservada**, no consumida. El saldo se ve "quedan 3 de 5, 1 reservada"; la sesión se consume al hacer el servicio (como hoy) y se libera sola si la cita se cancela o termina en ausencia. La cita muestra que está cubierta por el paquete.

## Verificación y entrega

- Tests: acciones por fila y en bloque sobre oportunidades; valor estimado con precio vigente; aprobación configurable y autoaprobación registrada; beneficios pendientes visibles y aplicados una sola vez; reserva, consumo y liberación de sesión al cancelar o ausencia; contraste de las tarjetas con los valores nuevos.
- Capturas en la bitácora de cada pantalla ajustada y cómo probarlo paso a paso.
- Manuales actualizados: CRM, fidelización, paquetes, referidos, reportes.
- Actualiza la matriz de cobertura (`docs/reportes/cobertura-2026-11-30.md`) con lo que este paquete cierra del 14 y del 15b.
- Nada a producción ni a `main`.
