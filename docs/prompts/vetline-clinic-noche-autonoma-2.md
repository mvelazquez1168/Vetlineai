# Noche autónoma 2 — Principal (8 al 9 de diciembre de 2026)

Miguel está durmiendo y no va a responder hasta la mañana. Trabaja toda la noche sin detenerte y sin esperar confirmación.

- **Si una tarea se traba**, anota el bloqueo en la bitácora, déjala como está y pasa a la siguiente. Vuelve a ella al final si queda tiempo.
- **Nunca te quedes esperando** una respuesta.
- **Cuando una decisión es razonable, tómala**, anótala y sigue.

Los detalles de cada tarea están en los mensajes que recibiste hoy en esta sesión.

## Bitácora

Mantén `docs/avance/noche-2026-12-08.md`. Por cada tarea anota:

- qué hiciste;
- los commits;
- si está desplegada;
- qué viste en el navegador;
- qué quedó pendiente o bloqueado y por qué.

Haz commit al terminar cada tarea.

## Reglas que no se rompen

1. **Despliegues a producción solo hasta las 06:30, hora de Costa Rica.** Medicavet abre a las 07:00. El último despliegue se verifica antes de las 06:30: la app levanta, Medicavet entra, la demo entra. Si algo se rompe y no lo arreglas a tiempo, vuelve a la versión anterior. Después de las 06:30 sigues en local.
2. **Datos reales de Medicavet:** solo los cambios que esta cola indica, con respaldo de la base antes de cada cambio de datos o migración. Los registros clínicos, ventas o clientes de Medicavet no se borran nunca.
3. **Sin envíos:** ningún aviso, recordatorio, campaña ni correo sale a clientes de Medicavet ni a correos ficticios. En la demo, solo a vamzz2026@gmail.com. Si encuentras un recordatorio automático encendido en Medicavet, apágalo y anótalo.
4. **Seguridad:** no cambies reglas de red ni el grupo de seguridad. No toques `FE_CR_CLAVE_CIFRADO`. No escribas secretos en el repo, la bitácora ni el chat. Sin Converza.
5. **Si el SSH no responde**, sigue en local, deja todo listo para desplegar y anótalo como primer punto de la bitácora.
6. **Una tarea está hecha** cuando la viste funcionar en el navegador.

## Cola, en este orden

### A. Urgente — desplegar esta noche
1. Unificación de ingresos en los siete lugares y corrección de fechas por UTC (`cerrada_en::date`, familia D-010/D-011). Inicio, Reportes y Finanzas deben dar lo mismo para un mismo rango.
2. «No evaluado» en el examen por sistemas de la atención: que quede seleccionado, que no bloquee el cierre, que el aviso diga qué falta, y el atajo «Todo normal».
3. Preventivos que no se cierran: una vacuna o desparasitación aplicada cierra los vencimientos anteriores equivalentes. Informa el conteo antes y después en Medicavet (hoy «Vacunas por vencer: 1 226»). Confirma que no sale ningún recordatorio.
4. Buscador de cliente en Encargos, que no encuentra a nadie. Revisa todos los buscadores de cliente y paciente del sistema para que usen la misma búsqueda que Propietarios.
5. Descargas que abren `/api` sin sesión (planilla de toma física y todas las exportaciones): una sola utilidad de descarga autenticada, más un verificador.
6. Especie vacía que el selector muestra como «Canino» (Río, expediente 706): «Elija la especie» cuando está vacía, y revisar los demás selectores.
7. Demo de producción: nombres de las 1 308 mascotas que vienen de Digital Vet, cambiados por ficticios, y la marca «Importado de Digital Vet» oculta en la demo.

### B. Secuencia de datos pendiente — desplegar esta noche
8. D-022: formularios de Finanzas que borran el primer campo.
9. Los dos arreglos de Multisede, con `git checkout <commit> -- <archivo>`.
10. Laboratorios de Medicavet de más de 30 días, marcados como «Histórico importado de Digital Vet», sin médico como revisor.
11. Las 526 especies de Medicavet normalizadas. Los pacientes con especie vacía se cuentan y se listan en Calidad de datos, sin inventar la especie.
12. Tipo de identificación de proveedores: 01 física, 02 jurídica, 03 DIMEX, 04 NITE, según el formato. Revisa si «CORIVET S.A» y «CR CORIVET S.A» son duplicados y súmalos a Calidad de datos, sin unificar.
13. Interruptor «Esta clínica cobra fuera de Vetline», encendido en Medicavet; mientras esté encendido no hay cargos fugados.

### C. Mejoras — en local; desplegar lo que esté verificado antes de las 06:30
14. Regla general de selectores: un solo componente con buscador para toda lista de datos de la clínica o de más de 10 opciones (proveedores, productos, servicios, clientes, etc.), en Vetline Clinic y Vetline Ai, con su verificador.
15. Ver una atención cerrada en modo consulta, con resumen, impresión o PDF, y el resumen de la última atención al abrir una nueva.
16. Pacientes: buscar por propietario, teléfono y cédula, priorizando las coincidencias exactas y al inicio del nombre (hoy «Sora» trae dueños «Mora»).
17. Segmento «Sin vacunas desde».
18. Duplicados de propietarios y pacientes: «No son la misma persona», criterio estricto y la misma tabla de descartes que el catálogo.
19. Kardex: filtro por bodega, lote, fechas y tipo; saldo en cada línea; orden reversible; costo y valor; exportación.
20. Mínimo de compra contra el total y mínimo por bodega con sugerencia de traslado, compatible con Multisede.
21. Listas de precio: agregar ítems seleccionados, porcentaje solo a una selección o filtro, vista previa, «solo los de esta lista», protección de margen.
22. CRM → Por recuperar: selección para crear un segmento, una campaña o asignar llamadas, con filtros.
23. Ficha del cliente: margen con el mismo costo que Finanzas, y «visitas» que cuente también los días con compra o muestre las dos cifras.
24. Chat: administrar los miembros de los grupos, mensajes del sistema y botón «Mencionar» con el tratamiento de cada persona.
25. Agenda: color por médico, estados, superposiciones y la cita de las 00:36.
26. Recientes: en el menú lateral, en Ctrl+K y «Atendidos hoy» en Inicio.
27. Caja: aviso de cambio de día sin bloquear, cierre «sin conteo» y «Cobrado hoy» solo del día.
28. Reportes básicos: marco común y los ★, con relevamiento primero.
29. Demo sintética: reemplazar los 1 308 pacientes de origen Digital Vet por datos generados con el seed y, verificado eso, borrar de la demo lo de origen Digital Vet.

## Al amanecer

A las 06:30 deja al principio de la bitácora un resumen de una pantalla con:

- lo desplegado y verificado;
- lo hecho en local sin desplegar;
- lo bloqueado y qué necesita de Miguel;
- qué conviene que Miguel pruebe primero en Medicavet.
