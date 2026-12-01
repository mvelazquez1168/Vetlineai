# Vetline Clinic — Regresión · Asignar agentes de IA a los médicos · 1 dic 2026

> Prompt para Claude Code. **Prioridad máxima:** se ejecuta apenas termine la tarea en curso, antes del resto de la cola.

## Problema

Cuando `Personas` (prompt 04) reemplazó a `/admin/medicos`, no se trasladó la función **"Gestionar acceso a agentes"** de `pages/admin/Medicos.tsx`. Hoy pasa esto:
- `/admin/medicos` redirige a `Personas › Invitaciones`, que no tiene esa función. `Medicos.tsx` quedó huérfano.
- En All Pets hay 3 agentes activos (Cardiología, Gastroenterología, Medicina General / Triage), pero la Dra. Demo ve en `/workspace` "Todavía no tiene agentes asignados".
- Ese mensaje la manda a "Gestión de Médicos", una pantalla que ya no existe.

Resultado: Vetline Ai queda inutilizable para los médicos de una clínica con Vetline Clinic.

## 1. Relevamiento

Releva qué más hacía `Medicos.tsx` que no esté en Personas: accesos a agentes, especialidad, invitación, estado u otra función. Anótalo en la bitácora con su equivalencia. Ninguna función se pierde.

## 2. En Personas, en cada médico: sección "Agentes de IA"

- Lista de los agentes activos de la clínica, con un interruptor por agente. Reutiliza el backend de accesos que ya usa `Medicos.tsx`.
- Respeta los cupos del plan.
- Al habilitar o quitar un agente, el área de trabajo del médico lo refleja sin volver a iniciar sesión.

## 3. En Agentes IA

Cada tarjeta de agente muestra a qué médicos está asignado y tiene el atajo **"Asignar médicos"**.

## 4. El mensaje de `/workspace`

"Todavía no tiene agentes asignados" debe decir dónde se asignan: "Administración › Personas › el médico › Agentes de IA". Si el usuario es administrador, el mensaje trae un botón que lleva ahí.

## 5. Una sola pantalla

Una vez trasladado todo, retira `Medicos.tsx` para que no queden dos pantallas para lo mismo.

## Verificación y entrega

- **Prueba de pantalla:**
  - desde Personas, habilitar un agente a la Dra. Demo, entrar a Área de trabajo y verlo disponible;
  - quitarlo y que desaparezca.
- Prueba HTTP de los accesos.
- Pasa el chequeo de estado asignable.
- Manual de Personas actualizado.
- Commit. Nada a producción ni a `main`.
