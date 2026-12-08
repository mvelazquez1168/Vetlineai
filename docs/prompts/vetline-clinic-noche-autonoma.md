# Noche autónoma — Principal (7 al 8 de diciembre de 2026)

Miguel está durmiendo y no va a responder hasta la mañana. Trabaja toda la noche sin detenerte y sin esperar confirmación.

- **Si una tarea se traba** (error que no resuelves en un tiempo razonable, dato faltante o decisión que no te corresponde), anota el bloqueo en la bitácora, déjala como está y pasa a la siguiente. Vuelve a ella al final si queda tiempo.
- **Nunca te quedes esperando** una respuesta.
- **Cuando una decisión es razonable, tómala**, anótala en la bitácora y sigue.

## Bitácora

Crea y mantén actualizado `docs/avance/noche-2026-12-07.md`. Por cada tarea anota:

- qué hiciste;
- los commits;
- si está desplegada;
- qué viste en el navegador;
- qué quedó pendiente o bloqueado y por qué.

Al terminar cada tarea, actualízala y haz commit. Es lo primero que Miguel va a leer al despertar.

## Reglas que no se rompen, ni para destrabar algo

1. **Horario de despliegue.** Despliega a producción solo hasta las **06:30, hora de Costa Rica**. Medicavet abre a las 07:00. Después de las 06:30 sigues trabajando en local y dejas listo el despliegue para la noche siguiente, sin desplegar. El último despliegue de la noche se verifica (la app levanta, Medicavet entra, la demo entra) antes de las 06:30. Si un despliegue rompe algo y no lo arreglas antes de las 06:30, vuelve a la versión anterior que funcionaba.
2. **Datos reales de Medicavet.** Solo los cambios que la cola indica. No borres ni modifiques registros clínicos, ventas ni clientes reales de Medicavet; si una corrección los toca, cuéntalos, anótalos en la bitácora y no los apliques. Haz respaldo de la base antes de cada despliegue con migraciones.
3. **Sin envíos.** Ningún aviso, campaña, encuesta ni correo sale a clientes de Medicavet ni a correos ficticios. En la demo, solo hacia vamzz2026@gmail.com.
4. **Seguridad.** No abras el grupo de seguridad ni cambies reglas de red. No toques `FE_CR_CLAVE_CIFRADO`. No escribas secretos ni contraseñas en el repo, la bitácora ni el chat. Sin Converza.
5. **Solo las clínicas indicadas.** Los datos de demo van únicamente a `clinica-demo-vetline` (producción) y `clinica-all-pets` (local), con la verificación de nombre del seed.
6. **Si el SSH no responde** (la IP de Miguel puede cambiar), sigue todo en local, déjalo listo para desplegar y anótalo en la bitácora como primer punto.
7. **Verificación.** Cada tarea se da por hecha cuando la viste funcionar en el navegador, no antes.

## Cola, en este orden

### Urgente (desplegar esta noche)
1. IA sin límite para la demo y Medicavet, con textos corregidos («avísele», «contacte») y un asesor que nunca falle en silencio.
2. Hora de Costa Rica en lugar de UTC en todo lo que se muestra, filtra o calcula por fecha (agenda, inicio, caja, reportes, avisos, vencimientos, importación de Digital Vet).
3. Plan y agentes de IA de la clínica demo: la Dra. Demo y los demás médicos con todos los agentes.
4. Buscador en los selectores de la atención (servicio, producto, vacuna, desparasitación, receta, laboratorio y caja).
5. Servicios de la demo con CABYS por defecto 8351000000000 y su línea de negocio correcta.
6. Despliegue de los commits pendientes.

### Datos de demo para la demostración del martes 8
7. Agenda del martes 8 llena desde las 8:00, caja con ventas y cierres, e inicio con datos en cada rol.
8. Laboratorios de la demo con más de 7 días marcados como revisados; quedan 3 o 4 recientes pendientes.
9. Gastos fijos de 24 meses y costo de los 14 ítems sin costo.
10. Propietarios completos (mascota, teléfono, cédula); los vacíos, inactivos; lista ordenada por última visita.
11. Resto de la etapa 3 (`docs/prompts/vetline-clinic-datos-demo.md`).

### Mejoras visibles en la demo
12. Rediseño de las tarjetas de agentes en /workspace (ícono y color por especialidad, tildes, «1 caso activo»).
13. Foto del paciente en la web (ver, subir y cambiar, sincronizada con la app) y especie normalizada (en Medicavet solo contar, no corregir).
14. El enlace al propietario abre su ficha.
15. Consentimientos: el «Error de red inesperado» al elegir plantilla.

### Cola normal
16. Existencias por producto en Inventario.
17. Editar estudios cargados (tipo, fecha, laboratorio, adjuntos, con historial) y nombres de archivo con tilde.
18. Duplicados: criterio por nombre parecido y opción «No son duplicados».
19. Etapas 4 y 5 de los datos de demo.
20. Cherry-pick de los dos arreglos de Multisede (`docs/multisede-para-integracion.md`, si ya existe).
21. Reseñas de Google ofrecidas a todos los que respondan la encuesta, sin filtrar por nota.
22. Invitaciones: verificador, formulario sin roles marcados, colegiatura solo para médicos, permiso `calidad.corregir`, Melany como Médico.
23. Nombre real del reporte de Digital Vet en la ayuda (está en Reportes Generales, no en Reportes Dinámicos).
24. Reportes básicos (`docs/prompts/vetline-clinic-reportes-basicos.md`).

Los detalles de cada tarea están en los mensajes que ya recibiste en esta sesión. Si te falta un detalle, toma la decisión más razonable y anótala.

## Al amanecer

A las 06:30, aunque sigas trabajando en local, deja al principio de la bitácora un resumen de una pantalla con:

- lo desplegado y verificado;
- lo hecho en local sin desplegar;
- lo bloqueado y qué necesita de Miguel;
- qué mostrar y qué evitar en la demo de hoy.
