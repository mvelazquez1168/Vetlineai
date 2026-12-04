# Hallazgos de pruebas en producción — pendientes de enviar (segunda tanda)

> **No es un prompt para ejecutar.** Aquí se juntan los hallazgos de las pruebas de Miguel en producción. Cuando haya varios, se arma un solo prompt de ajustes con todos. Claude Code: no trabajes sobre este archivo hasta que llegue ese prompt.

## Hallazgos

1. **La lista de preventivos vencidos de Medicavet es enorme** (3 dic 2026). Con seis años de vacunas y desparasitaciones importadas, toda mascota cuya última aplicación es de 2020 a 2024 aparece como vencida, aunque el cliente se haya ido hace años o la mascota haya muerto sin quedar registrada. Que exista:
   - una **antigüedad máxima** configurable en Administración › Políticas (propuesta: 18 meses). Los vencidos más antiguos salen de la lista diaria y de los recordatorios, y pasan a la lista de **clientes por recuperar** del CRM, que es una campaña distinta;
   - exclusión automática de fallecidos, dados de baja y clientes sin ningún medio de contacto;
   - una acción en bloque para marcar «no aplica» o «aplicada en otra clínica», con motivo;
   - **antes de encender los correos reales**: un conteo de cuántos recordatorios saldrían el primer día, para que no se dispare un envío masivo de recordatorios viejos.
2. **El buscador de pacientes no tolera errores de escritura** (3 dic 2026). «Mylo» no encuentra a «Maylo». Mejora opcional: búsqueda tolerante a errores leves.
