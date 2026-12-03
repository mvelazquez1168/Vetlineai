# Hallazgos de pruebas en producción — pendientes de enviar

> **No es un prompt para ejecutar.** Es la lista donde se juntan los hallazgos de las pruebas de Miguel en producción. Cuando haya varios, se arma un solo prompt de ajustes con todos. Claude Code: no trabajes sobre este archivo hasta que llegue ese prompt.

## Hallazgos

1. **Chat del equipo: el botón «Crear» grupo queda deshabilitado sin explicar por qué** (3 dic 2026). En `frontend/src/components/chat/PanelChat.tsx`, «Crear» exige un nombre de al menos 2 caracteres y una persona elegida. Si la clínica no tiene otras personas, no aparece ninguna para elegir y el botón queda gris sin mensaje. Que se muestre bajo el campo «Elija al menos una persona» y, si no hay otras personas en la clínica, «Todavía no hay otras personas en la clínica para agregar».
   - Revisar junto con esto: si el usuario de la doctora Melany Velásquez ya quedó creado en Medicavet de producción.

2. **No llega el correo de verificación en producción** (3 dic 2026). El usuario `vamzz2026@gmail.com` de Medicavet muestra el aviso «Verifique tu correo. Te mandamos un enlace…», pero el correo no llegó (revisar también «No me llegó — reenviar»). Probable causa: `CORREOS_APAGADOS=1` también frena los correos de cuenta (verificación, recuperación de contraseña), no solo los avisos a clientes. Que los correos de cuenta del propio usuario salgan siempre, o que con correos apagados se desvíen a la cuenta de prueba, como el resto. Confirmar con los registros de Resend.

3. **Aviso de «crédito de prueba retenido» en Medicavet** (3 dic 2026). El mismo aviso dice «hasta que lo confirmes, el crédito de prueba queda retenido». Ese concepto es del plan de prueba de Vetline Ai y no aplica a Medicavet. Que no se muestre en clínicas en modo de arranque o sin plan de prueba; y el tuteo («Verifique tu correo… lo confirmes») mezcla usted y tú: dejarlo en usted.
