# Enlace "Casos de Vetline Ai" del expediente → área de trabajo del médico

## Defecto observado
En el expediente del paciente (`/pacientes/:id`), pestaña **Casos de Vetline Ai**, al hacer clic en un caso (ej. "olor abdominal", Toby, Dra. Demo Vetline) la navegación va a `/admin/casos/:casoId`: la vista de administrador de clínica, con el banner "Está viendo este caso como administrador de clínica — esta acción queda registrada" y prácticamente vacía. El usuario estaba en sesión con los dos roles ("Administración y medicina").

## Resultado esperado
- Que el clic en un caso de esa pestaña abra el **área de trabajo del médico** con ese caso cargado, la misma pantalla donde el médico usa "Agregar información" y "Analizar el caso", y no la vista de administración.
- Que esto aplique cuando el usuario tiene rol médico y es el médico tratante del caso. En ese caso la sesión pasa al contexto de área de trabajo (el menú y la navegación de "volver" quedan en el área del médico, no en el panel de la clínica).
- Que si el usuario no tiene rol médico, o el caso es de otro médico, se mantenga el comportamiento actual (vista de administrador con su registro de auditoría), sin cambios.
- Que la decisión de destino viva en un solo lugar (una función o helper que reciba el caso y la sesión y devuelva la ruta), no repetida en cada enlace. Si hay otros lugares que enlazan a un caso desde fuera del área de trabajo (línea de tiempo, resumen del paciente, etc.), que usen ese mismo helper.

## Cómo proceder
1. Primero relevar: qué ruta o estado usa hoy el área de trabajo para abrir un caso específico, y de dónde sale la URL `/admin/casos/:id` en la pestaña del expediente (y en la línea de tiempo, que comparte implementación según el texto de la pestaña).
2. Implementar el helper y cablear los enlaces.
3. Verificar en el navegador con un usuario de doble rol que sea el médico tratante (debe abrir el área de trabajo con el caso) y con un admin puro (debe seguir yendo a `/admin/casos/:id`).

Parar solo si el área de trabajo no tiene hoy forma de abrir un caso por identificador y hacerlo implica un trabajo mucho mayor que cablear un enlace.
