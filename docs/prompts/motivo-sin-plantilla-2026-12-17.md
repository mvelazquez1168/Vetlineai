# Ningún tipo de atención sin plantilla — 2026-12-17

## Contexto
El 12/12, Medicavet creó desde la app el motivo «gastro» sin plantilla y sin aviso. Las atenciones de ese tipo quedaron sin examen por sistemas. Otros 5 motivos de plataforma (desparasitación, enfermedad, herida, certificado, estética) quedaron igual por las migraciones 155 y 291. Hoy lo tapa la cascada en el código (plantilla → consulta general → SISTEMAS_DE_BASE). Eso es una red de seguridad, no la solución.

## Resultado esperado
1. **Al crear un motivo** desde la app (o por API), queda asociado a una plantilla: la que elija la clínica o, por defecto, la de consulta general. Si se asignó la de consulta general por defecto, la pantalla lo dice: «Se le asignó la plantilla de consulta general».
2. **En la base**, ningún motivo puede quedar sin plantilla: una restricción o un valor por defecto que lo garantice, también para lo que entre por migración o por script.
3. **Los 6 motivos actuales sin plantilla** (los 5 de plataforma y «gastro» de Medicavet) quedan asociados a la plantilla de consulta general, con una migración y respaldo antes.
4. **Prueba nocturna:** si aparece algún motivo sin plantilla, lo avisa de forma visible.
5. **Verificador:** crear un motivo sin indicar plantilla → queda con la de consulta general y la atención de ese tipo muestra los sistemas.

## Fuera de alcance
La pantalla para editar plantillas (está en el BACKLOG junto a D-041). No crear plantillas nuevas: la lista de sistemas de gastro la define Gabriela.

## Cierre
Corre los verificadores de los módulos que toques y el `tsc` del frontend, despliega en la ventana nocturna (19:00–06:30) con respaldo y confirma con «GitHub al día». El informe tiene máximo cinco líneas y dice «listo para que Miguel lo pruebe», no «resuelto». Al terminar, detente.
