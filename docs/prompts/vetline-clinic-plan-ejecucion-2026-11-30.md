# Vetline Clinic — Plan de ejecución continua (desde el 29 de noviembre por la noche)

> Prompt para Claude Code. Repo: `vetplatform`. Rige la guía rectora (`vetline-clinic-00-guia-rectora.md`) y el documento de pilares (`vetline-clinic-00b-pilares-de-crecimiento.md`).
> Vas a trabajar **sin supervisión** durante horas. El objetivo es avanzar la cola **sin detenerte**. En noches anteriores se perdieron hasta seis horas sin avance; este plan existe para que eso no vuelva a pasar.

## 1. La cola, en este orden

| # | Tarea | Prompt |
|---|---|---|
| 1 | Puntos **5, 6 y 7** del paquete de la noche: modal de equipo; equipos en la cita con disponibilidad; modal de Nueva cita (encabezado fijo, fecha pasada, fuera de horario) | `vetline-clinic-ajustes-2026-11-27-noche.md` |
| 2 | **07e** IA de laboratorio. Reutiliza al máximo el código de NutriSmart (`C:\Nutrismart`: lectura del PDF, endpoint, prompt `promptInterpretacionLabs`, reglas de revisión e inyección). NutriSmart solo se lee, no se modifica ni se crea dependencia. Lo nuevo: catálogo de analitos veterinarios con rangos por especie e integración en la pestaña Laboratorio con el gráfico de banda | `vetline-clinic-07e-analisis-ia-laboratorio.md` |
| 3 | **13** Análisis y correlaciones | `vetline-clinic-13-analisis-y-correlaciones.md` |
| 4 | **13b** Ventas, estacionalidad y proyección | `vetline-clinic-13b-ventas-estacionalidad-proyeccion.md` |
| 5 | **14** CRM completo, con mensajería en el proveedor simulado (su sección 5) y **sin** depender del 05 ni del 20 | `vetline-clinic-14-crm-completo.md` |
| 6 | **15a** Retención (con 8b calificación por visita y 8c voz del cliente) | `vetline-clinic-15a-fidelizacion-retencion.md` |
| 7 | **10b** Resultados, rentabilidad y simulador | `vetline-clinic-10b-resultados-rentabilidad-simulador.md` |
| 8 | **16b** Asesor de gestión (con la sección 7, preguntas predefinidas). Deja fuera la pregunta 30, que depende del 15b | `vetline-clinic-16-agente-gestion.md` |
| 9 | **15b** Paquetes y referidos. Al terminar, agrega la pregunta 30 al asesor con su diagnóstico y su entrada en el banco | `vetline-clinic-15b-paquetes-y-referidos.md` |
| 10 | **18** Chat interno (reutilizando el chat profesional–paciente de NutriSmart) | `vetline-clinic-18-chat-interno.md` |
| 11 | **20** WhatsApp asistido | `vetline-clinic-20-whatsapp-asistido.md` |
| 12 | **05** Agenda: lo que falta de Google Calendar, con proveedor simulado | `vetline-clinic-05-agenda-y-google-calendar.md` |
| 13 | **19** Medicamentos controlados | `vetline-clinic-19-medicamentos-controlados.md` |

**En espera — no los hagas:** la consolidación en `integracion/2026-11-28`, el despliegue a AWS, la migración 21 (no leas `C:\ai-vet\migracion-digitalvet\`) y el punto 3 del paquete de la noche (manejador global de errores).

Trabaja en la línea actual de ramas, como hasta ahora.

## 2. Reglas para no detenerte

1. **No termines tu turno.** Al cerrar una tarea, empieza la siguiente de inmediato. Los informes van a la bitácora, no a un mensaje que espere respuesta. Solo te detienes cuando la cola esté terminada.
2. **No hagas preguntas ni pidas confirmación.** Ante una duda, decide según la guía rectora, el documento de pilares y el prompt del módulo, anota la decisión en la bitácora (sección "Decisiones tomadas") y sigue.
3. **Tope de 45 minutos por traba.** Si un punto te bloquea más de 45 minutos (un error que no cede, una dependencia que falta, algo que exige credenciales reales o una decisión mía), anota qué intentaste y qué falta en "Pendientes de Miguel" y **pasa al siguiente punto**. Si el bloqueado es requisito de otro, construye lo que no dependa de él.
4. **Lo visual no te detiene.** No tienes navegador: deja en la bitácora cómo probarlo paso a paso y sigue.
5. **Solo te detienes ante algo irreversible:** borrar datos, una migración destructiva sobre datos existentes, tocar `main`, producción o los archivos de Medicavet. En ese caso no lo haces, lo anotas y sigues con otra cosa.
6. **Evita comandos que pidan aprobación interactiva.** Usa siempre las formas no interactivas (`--yes`, `-y`, `CI=1`, sin editores ni paginadores: `git --no-pager`, `GIT_EDITOR=true`). No abras procesos que queden esperando una tecla. Si un comando largo puede colgarse (servidor de desarrollo, `watch`), córrelo en segundo plano o con tope de tiempo.
7. **El backend caído no es excusa para parar:** si `docker compose restart backend` no levanta, revisa los logs, corrígelo y sigue. Si no sale en 45 minutos, aplica la regla 3.

## 3. Latido cada hora (para detectar paradas)

- Al menos **una vez por hora**, agrega una línea al inicio de `docs/bitacora/2026-11-30-latido.md` con la **hora de Costa Rica** (UTC−6, por ejemplo `TZ=America/Costa_Rica date '+%Y-%m-%d %H:%M'`), la tarea en curso y el último commit. Si no hubo commit en la última hora, di por qué.
- Todas las horas que escribas en informes y bitácora van en **hora de Costa Rica**, no en UTC.

## 4. Disciplina por tarea

- Un commit por punto terminado (o por parte significativa de un módulo grande), con mensaje claro, y **push** después de cada commit.
- Antes de cada commit: typecheck, lint, tests del módulo y `npm run antes-del-despliegue` en verde. Si una verificación existente falla por tu cambio, lo corriges antes de seguir.
- `docker compose restart backend` cuando toques el backend; verifica en los logs que levanta sin errores.
- Cada módulo termina con su **manual de usuario** en `docs/ayuda/` y su entrada en la bitácora.
- Respeta los contratos del documento de pilares (lista accionable, diagnósticos en el módulo dueño, un solo mecanismo de envío, atribución única, diccionario de métricas, línea de tiempo única): ningún módulo construye su propia versión de algo que otro ya tiene.

## 5. Bitácora

`docs/bitacora/2026-11-30.md`, actualizada al terminar cada punto:

- hora de Costa Rica;
- qué se hizo y commit;
- archivos y migraciones;
- cómo probarlo en el navegador, paso a paso;
- decisiones tomadas;
- defectos encontrados de paso;
- pendientes de Miguel.

Arriba de todo, un **resumen vivo**: tareas terminadas, en curso, bloqueadas (con motivo) y lo que debo probar primero.

## 6. Límites que se mantienen

- Nada a producción; nada a `main` sin revisión.
- Sin envíos reales a Hacienda, correo ni WhatsApp; sin conexión con Converza.
- NutriSmart solo se lee.
- Textos de la interfaz con trato de usted.
- Datos de demostración solo en los tenants de demostración.
