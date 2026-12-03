# Hallazgos de pruebas en producción — pendientes de enviar

> **No es un prompt para ejecutar.** Es la lista donde se juntan los hallazgos de las pruebas de Miguel en producción. Cuando haya varios, se arma un solo prompt de ajustes con todos. Claude Code: no trabajes sobre este archivo hasta que llegue ese prompt.

## Hallazgos

1. **Chat del equipo: el botón «Crear» grupo queda deshabilitado sin explicar por qué** (3 dic 2026). En `frontend/src/components/chat/PanelChat.tsx`, «Crear» exige un nombre de al menos 2 caracteres y una persona elegida. Si la clínica no tiene otras personas, no aparece ninguna para elegir y el botón queda gris sin mensaje. Que se muestre bajo el campo «Elija al menos una persona» y, si no hay otras personas en la clínica, «Todavía no hay otras personas en la clínica para agregar».
   - Revisar junto con esto: si el usuario de la doctora Melany Velásquez ya quedó creado en Medicavet de producción.
