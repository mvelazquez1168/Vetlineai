# URGENTE — La asignación de agentes por médico falla en pantalla · 1 dic 2026

> Prompt para Claude Code. **Urgente:** se ejecuta apenas termine la tarea en curso, antes de cualquier otra cosa de la cola. Es la continuación de la regresión de agentes por médico (`7145ba4`), que quedó verificada por HTTP pero falla en el navegador.

## Lo que vio Miguel

En All Pets, abrió **Personas › Personal › Dra. Demo Vetline › "Agentes de IA"**:
- la ventana dice "La clínica no tiene ningún agente activo todavía";
- aparece el aviso **"Médico no encontrado"**;
- sin embargo, **Agentes IA** muestra 3 agentes activos (Cardiología, Gastroenterología, Medicina General / Triage);
- Pepe, QA Facturacion Admin y QA Marco 01c también figuran "sin agentes".

## 1. Causa y corrección

- **Causa probable:** la ventana llama al endpoint de accesos con el id de la persona (`personas.id`), y el endpoint espera el id de médico, o al revés.
- Encuentra el desfase y corrígelo, de modo que cada fila de Personal resuelva bien su médico.
- Revisa los demás lugares que abren esa ventana (la tarjeta del agente con "Asignar médicos" y el botón del área de trabajo) para que usen el mismo identificador.

## 2. Nada de estados vacíos falsos

Si la consulta falla, la ventana no puede concluir "la clínica no tiene agentes". Debe mostrar el error real, con su motivo, según la regla de la guía rectora: los errores dicen qué pasó.

## 3. Ajustes del Administrador de plataforma, de paso

- Abajo a la izquierda de `PlatformAdminLayout.tsx` dice **"Soporte Nivel 3"** fijo, para cualquier usuario. Debe mostrar el nombre y el rol real de la sesión: Super admin, Soporte senior o Soporte.
- En la pestaña **Módulos**, a quien no tiene permiso el botón **"Deshabilitar"** se muestra desactivado, con la explicación "Solo soporte senior o super admin puede cambiar módulos", en vez de dejarlo intentar y mostrar el error.

## Verificación y entrega

- **Prueba de pantalla de verdad, con los identificadores que usa la pantalla:**
  - desde Personas, la Dra. Demo ve los 3 agentes con su interruptor;
  - habilita uno y aparece en Área de trabajo sin volver a iniciar sesión;
  - lo quita y desaparece.
- Agrega al verificador el caso de llamar con el id que envía la pantalla, no solo con el de la prueba.
- `antes-del-despliegue` en verde.
- Commit. Nada a producción ni a `main`.
