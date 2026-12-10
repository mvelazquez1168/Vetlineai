# Instrucciones del repositorio

Este repo contiene **Vetline Ai** (plataforma de asistencia clínica veterinaria con IA) y, en el
mismo backend y la misma base, **Vetline Clinic** (gestión de la clínica: expediente, agenda,
inventario, ventas y caja, facturación electrónica, campañas, dashboards y agente administrativo).

## Vetline Clinic — guía rectora

**Todo trabajo de Vetline Clinic se rige por `docs/prompts/vetline-clinic-00-guia-rectora.md`.**
Leela antes de empezar cualquier prompt de la serie `vetline-clinic-NN-*.md` y antes de tocar
código de los módulos de gestión. Fija la arquitectura no negociable (mismo repo/backend/base,
RLS forzada, `tenant_modulos`, transacciones cortas, reuso en vez de copia, reglas de dinero y
stock impuestas en la base), el modelo de dominio (el paciente como eje, la atención como bisagra,
línea de negocio en todo ingreso y salida), la experiencia de usuario, el orden de construcción y
cómo se trabaja.

Cuando un prompt puntual y la guía no coincidan, **gana el prompt puntual para ese alcance**, y la
diferencia se reporta para corregir la guía.

## Regla que no tiene excepciones: la ventana de producción

**Entre las 07:00 y las 19:00 de Costa Rica no hay despliegues ni cambios de datos en
producción.** Es el horario en que Medicavet atiende, y una clínica con pacientes adentro no puede
quedarse sin sistema porque nosotros subimos algo.

Dentro de esa franja el trabajo es **en local**: construir, verificar y hacer commit. El despliegue
espera a las 19:00.

Qué queda afuera de la regla, porque no toca producción ni la interrumpe:

- leer producción (`SELECT`) para medir algo, cuando no hay otra forma de contestar la pregunta;
- trabajar en local, incluidos los cambios de datos en la base de desarrollo.

Y una consecuencia que ya costó una aclaración: **no se dice «desplegado» de algo que está nada más
que commiteado.** Si no se corrió `despliegue/desplegar.sh` y no se verificó la respuesta del sitio,
el estado es «hecho en local, sin desplegar». La hora de Costa Rica se lee con `date` a secas en
este shell (ver `docs/avance/` del 8 de diciembre): `TZ=` se ignora.

## Fuente de verdad del estado actual

`docs/relevamientos/modelo-compartido-gestion.md` — relevamiento verificado contra el código y
contra el esquema real de la base (entidades maestras, quién crea cada cosa, agenda, Keycloak,
multi-tenant, habilitación por tenant, Resend, despliegue, ficha del paciente, sistema de diseño y
riesgos de compartir la base). Consultalo antes de asumir qué existe.

Los cuatro `docs/inventario-*.md` están **desactualizados**: no los uses como fuente sin verificar
contra el código.

## Trabajo decidido y no hecho

`docs/BACKLOG.md` — lo aprobado que espera turno, con su fecha límite cuando la tiene. Es otra
cosa que los defectos: ahí está lo que falta, no lo que está mal.

## Defectos conocidos

`DEFECTOS_ABIERTOS.md` — defectos encontrados y **no corregidos**, con su criterio de cierre.
Incluye la regla de admisión R1: un resultado negativo de un verificador no es un defecto hasta que
alguien leyó la fuente y confirmó la ausencia.
