# Hallazgos de pruebas en producción — pendientes de enviar

> **No es un prompt para ejecutar.** Es la lista donde se juntan los hallazgos de las pruebas de Miguel en producción. Cuando haya varios, se arma un solo prompt de ajustes con todos. Claude Code: no trabajes sobre este archivo hasta que llegue ese prompt.

## Hallazgos

1. **Chat del equipo: el botón «Crear» grupo queda deshabilitado sin explicar por qué** (3 dic 2026). En `frontend/src/components/chat/PanelChat.tsx`, «Crear» exige un nombre de al menos 2 caracteres y una persona elegida. Si la clínica no tiene otras personas, no aparece ninguna para elegir y el botón queda gris sin mensaje. Que se muestre bajo el campo «Elija al menos una persona» y, si no hay otras personas en la clínica, «Todavía no hay otras personas en la clínica para agregar».
   - Revisar junto con esto: si el usuario de la doctora Melany Velásquez ya quedó creado en Medicavet de producción.

2. **El primer correo de verificación no llegó; el reenvío sí** (3 dic 2026). Al crear el usuario `vamzz2026@gmail.com` de Medicavet, el correo de verificación inicial no llegó. Con «No me llegó — reenviar» llegó sin problema, así que el envío en producción funciona. Revisar en los registros de Resend si el primer envío salió (quizá se creó el usuario antes de configurar la cuenta de prueba o el desvío) y que, al crear usuarios nuevos, el correo inicial salga igual que el reenvío.

3. **Aviso de «crédito de prueba retenido» en Medicavet** (3 dic 2026). El mismo aviso dice «hasta que lo confirmes, el crédito de prueba queda retenido». Ese concepto es del plan de prueba de Vetline Ai y no aplica a Medicavet. Que no se muestre en clínicas en modo de arranque o sin plan de prueba; y el tuteo («Verifique tu correo… lo confirmes») mezcla usted y tú: dejarlo en usted.

4. **Error fijo de módulo apagado en Administración › Clínica › Notificaciones** (3 dic 2026). Al abrir la plantilla «Se le está acabando», aparece el aviso rojo «El módulo "Ventas y caja" no está habilitado para tu clínica» y queda anclado en pantalla. Medicavet tiene caja, facturación e inventario apagados a propósito. Que una pantalla no llame a endpoints de módulos apagados; que las plantillas que dependen de un módulo apagado se muestren atenuadas con «Requiere el módulo Ventas y caja» (o no se muestren), sin error; que los avisos de error se puedan cerrar y desaparezcan solos; y que el texto vaya en usted («su clínica», no «tu clínica»). Revisar el mismo patrón en el resto de pantallas con módulos apagados.

5. **Tildes faltantes en las plantillas de aviso que trae Vetline** (3 dic 2026). En Notificaciones, los textos por defecto tienen errores: «tambien», «dias», «esta vencido», «correspondia», «todavia», «Respondanos». Corregir todas las plantillas por defecto (en la semilla y en las ya copiadas a clínicas que no las hayan editado), con la misma regla del ajuste de ortografía del 2 de diciembre.
