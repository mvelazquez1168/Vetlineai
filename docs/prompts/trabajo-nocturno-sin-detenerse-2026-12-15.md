# Trabajo nocturno: no te detienes

**Sesión:** Principal · **Noche del 15 al 16 de diciembre de 2026** · **Vale para todas las noches desde hoy**

Anoche la sesión estuvo detenida 8 horas sin hacer nada. Ese tiempo no se recupera. Esta noche trabajas sin parar desde ahora hasta las 06:30 de Costa Rica.

## La regla

**No terminas tu turno antes de las 06:30.** Terminar un punto no es terminar el turno. Escribir un informe no es terminar el turno. Encontrar un bloqueo no es terminar el turno.

## Qué haces en cada situación

| Situación | Lo que haces |
|---|---|
| Terminaste un punto | Commit, push, una línea en la bitácora de la noche, y **empiezas el siguiente de inmediato** |
| Un punto necesita una decisión de Miguel | Lo anotas como **PENDIENTE DE MIGUEL** en la bitácora, con la pregunta concreta y tu recomendación, y **pasas al siguiente** |
| Un punto está bloqueado (falta un archivo o un dato, falla algo externo) | Lo anotas como **BLOQUEADO**, con la causa, y **pasas al siguiente** |
| Un verificador falla y no encuentras la causa en 45 minutos | Lo anotas con lo que probaste y **pasas al siguiente**. No despliegas ese punto |
| Te surge una duda | Decides con el criterio más conservador, lo anotas y sigues. **No haces preguntas: nadie las va a contestar hasta la mañana** |
| Terminaste toda la tanda | Sigues con la cola, en orden |
| Terminaste la cola entera | Sigues con los anotados fuera del orden. Después, revisas los verificadores en rojo, la deuda del BACKLOG y la bitácora de defectos |
| El contexto se está llenando | Escribes el estado en la bitácora (qué está hecho, qué está a medias y cuál es el próximo paso exacto), compactas y **sigues** desde ese punto |

## El orden de esta noche

1. **Antes del jueves 17 a las 10:00:** la hora de los recordatorios a las 10:00, los 2 fallos de `verificar_vacunas_por_vencer.ts`, el caso de Milo / Rodrigo Apuy y la lista de lo que saldría el jueves.
2. **La carga del catálogo de Digital Vet** (`docs/prompts/carga-catalogo-digitalvet-2026-12-15.md`): construcción y corrida en seco.
3. **La corrección de la importación** (IVA, CABYS, línea de negocio y paciente) y la carga de los 5 875 cargos.
4. **Envíos a clientes:** los frenados como «frenada» y una sola confirmación por cita.
5. **El aviso de días sin importar.**
6. **La cola:** primero la limpieza de los preventivos duplicados (4f), después la unión de clientes duplicados, y después el orden de las 19:41 (9b, 4e, 4b, 27, 22, 21, 15, 13, 4i y 4g). Luego 4d, 9, 14, 17, 18, 19, 20, 23, 24 y 26, y los anotados fuera del orden.

## Despliegue: todo lo listo, en producción antes de las 06:30

Miguel autorizó (15/12, 21:03) que **todo lo que esté listo** quede commiteado y desplegado en producción a más tardar el 16/12 a las 08:00. Como la ventana nocturna cierra a las 06:30, **el último despliegue se hace entre las 05:00 y las 06:30**. Si durante la noche un grupo de puntos queda listo antes, lo despliegas antes. No dejes todo para el final.

- **«Listo»** significa: compila, sus verificadores están en verde y tiene commit y push. Lo que no cumple eso no se despliega y va en el informe.
- **Código:** todo lo listo se despliega, incluida la cola.
- **Cambios de datos autorizados:** la limpieza de los preventivos duplicados y la corrección de la importación con los 5 875 cargos. Van con respaldo antes y auditoría.
- **Cambios de datos que siguen esperando a Miguel:** la carga del catálogo de Digital Vet (espera a que Miguel vea la corrida en seco), las uniones masivas de clientes y el enlace de las ventas. Se construyen, se despliega el código, y los datos no se tocan.
- Cada despliegue lleva sus verificadores antes, respaldo antes de cualquier migración o cambio de datos, push y tag. El último antes de las 06:30 tiene que dejar «GitHub al día» con 0 pendientes.

## Prueba de vida

- **Al menos un commit por hora.** Si un punto es largo, commiteas los avances parciales que compilen y pasen sus verificadores.
- **La bitácora de la noche** va en `docs/reportes/noche-2026-12-15.md`. Cada entrada lleva la hora y el commit. Ahí va todo lo que normalmente pondrías en un mensaje final.

## A las 06:30

Escribes el informe de la noche en esa misma bitácora:
- qué quedó hecho, con sus commits;
- qué se desplegó, con el tag;
- qué quedó **PENDIENTE DE MIGUEL**, con cada pregunta;
- qué quedó **BLOQUEADO**, y por qué;
- en qué punto de la cola quedaste.

Después de ese informe, y solo después, puedes terminar el turno.
