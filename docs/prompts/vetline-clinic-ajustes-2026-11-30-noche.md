# Vetline Clinic — Ajustes de la revisión del 30 de noviembre (noche)

> Prompt para Claude Code. Hallazgos de mi revisión en el navegador del 30 de noviembre por la tarde, después de los cambios del paquete `vetline-clinic-ajustes-2026-11-30-tarde.md`. Va **al terminar ese paquete** (secciones 4 y 5) y **antes** de las secciones parciales que quedan de la matriz de cobertura.
> Rige la guía rectora. Antes de cambiar cada pantalla, releva lo que hace hoy y anótalo en la bitácora; luego construye sin esperar confirmación. Un commit por sección.

## 1. Tarjetas: un color distinto por tarjeta, y el ícono que falta

En Fidelización › Tablero (y en las demás pantallas), las tarjetas ya tienen fondo al 14 % y franja, pero **casi todas salen en el mismo azul**, porque el color se asigna por categoría de métrica y estas comparten categoría.

- Dentro de una misma pantalla o grupo de tarjetas, **cada tarjeta lleva un color diferente** de la paleta de datos, sin repetirse mientras alcancen los colores. El color de una métrica concreta sigue siendo estable en todo el sistema (el dinero, por ejemplo, siempre igual); lo que cambia es que las métricas de una misma categoría reciben tonos distintos de la paleta en lugar del mismo.
- Las que piden atención conservan su color semántico (ámbar o rojo, como "Tareas de detractores vencidas" cuando es mayor que cero).
- **El ícono en el círculo de color sólido no se ve** en Fidelización › Tablero: las tarjetas solo muestran la franja. Verifica que todas las tarjetas lleven su ícono, en todas las pantallas.

## 2. CRM: contactar desde una oportunidad

En CRM › Oportunidades, en una oportunidad de **control sin agendar**, el botón **Contactar** abre "Contactar por correo" solo para decir que no hay correo automático y que use Llamar, con **Enviar desactivado**: es un callejón sin salida.

- Cada tipo de oportunidad tiene un **mensaje sugerido editable** (plantilla por tipo, configurable, con `{{cliente}}`, `{{mascota}}`, `{{clinica}}`, `{{fecha}}` y el enlace para agendar). Por ejemplo, para control sin agendar: "Hola {{cliente}}, a {{mascota}} le corresponde su control desde el {{fecha}}. ¿Le agendamos?". Contactar abre ese mensaje, se puede editar y se envía por el canal disponible (correo hoy; WhatsApp asistido cuando exista el 20), respetando `puedeEnviar()`.
- Solo si un tipo de oportunidad de verdad no admite mensaje, el botón Contactar **no aparece o queda desactivado** con la explicación al pasar el mouse. Nunca abre un modal que no permite hacer nada.
- **Modal cortado:** en ese modal, la primera línea del aviso queda tapada bajo el encabezado (el cuerpo se desplaza por encima). Es el mismo defecto que se corrigió en Nueva cita: revisa el **componente común de modales** y verifica todos los modales.
- **"Error de red inesperado":** apareció al abrir el contacto. Revisa qué llamada falló (logs del backend y de la red) y corrígelo; si fue un reinicio del contenedor, anótalo y descártalo con evidencia.

## 3. CRM: el valor en ₡0 y el texto explicativo, todavía

Después del cambio del precio vigente (7c98b71), las oportunidades de control sin agendar **siguen mostrando ₡0** y el valor abierto total ₡0.

- Verifica la causa en la base de demostración: oportunidades detectadas antes de la corrección que conservan el valor viejo, o el servicio de control sin precio cargado.
- Las oportunidades **abiertas** recalculan su valor estimado al detectar (y al cambiar el precio del servicio); "Detectar ahora" lo hace al momento.
- Si de verdad no hay precio, la fila dice **"sin precio"** (no ₡0) y el servicio aparece en Calidad de datos.
- El **texto explicativo** de arriba sigue igual ("…el resto se resolvió sola, así que el motor no se las puede atribuir"). Reescríbelo como pedía el §3 del paquete de la tarde, para quien no conoce el motor.

## 4. Caja: nueva distribución de la pantalla

Hoy la caja tiene tres columnas y la del centro ("Cuentas abiertas") se alarga tanto como cuentas haya.

- **Fila superior, dos columnas al 50 %:** "Lo que debería haber" (izquierda) y "Movimientos de efectivo" (derecha).
- **Debajo, a todo el ancho:** "Cuentas abiertas" como **lista en tabla**, con columnas: paciente / cliente, número de cuenta, cantidad de cargos, detalle (recortado con el completo al pasar el mouse), antigüedad ("4 días abierta"), monto y un botón **Cobrar** por fila.
- La lista tiene **orden por columna** (antigüedad y monto), **búsqueda** por cliente o paciente y **paginación**.
- Las tarjetas de medios de pago de arriba se mantienen.
- Coordínalo con el §6 de `vetline-clinic-ajustes-2026-11-30.md` (cobro en modal, total abajo, líneas editables): una sola versión coherente de la caja.

**Además, en la caja:**

- **Cuenta cancelada que aparece abierta:** la cuenta #2694 ("Demo 15b · Cancelado con reembolso") figura en Cuentas abiertas. Revisa si es un dato de demostración mal cerrado o un defecto en cómo se cierra una cuenta cancelada con reembolso; si es defecto, corrígelo para todas.
- **Alerta de cuentas viejas:** las cuentas abiertas por más de N días (configurable en Administración › Clínica › Políticas, por defecto 3) se marcan en la lista y entran al resumen de la mañana y a la bandeja del día, para que no queden ventas sin cobrar.

## Verificación y entrega

- Tests: Contactar con mensaje sugerido por tipo y respeto de `puedeEnviar()`; recálculo del valor de oportunidades abiertas; "sin precio" en lugar de ₡0; cuenta cancelada fuera de Cuentas abiertas; alerta de cuentas con más de N días; lista de cuentas con orden, búsqueda y paginación.
- Capturas en la bitácora de cada pantalla ajustada y cómo probarlo paso a paso.
- Manuales actualizados: CRM y caja.
- Nada a producción ni a `main`.
