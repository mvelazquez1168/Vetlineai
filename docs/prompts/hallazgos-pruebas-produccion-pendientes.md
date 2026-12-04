# Hallazgos de pruebas en producción — pendientes de enviar (segunda tanda)

> **No es un prompt para ejecutar.** Aquí se juntan los hallazgos de las pruebas de Miguel en producción. Cuando haya varios, se arma un solo prompt de ajustes con todos. Claude Code: no trabajes sobre este archivo hasta que llegue ese prompt.

## Hallazgos

1. **La lista de preventivos vencidos de Medicavet es enorme** (3 dic 2026). Con seis años de vacunas y desparasitaciones importadas, toda mascota cuya última aplicación es de 2020 a 2024 aparece como vencida, aunque el cliente se haya ido hace años o la mascota haya muerto sin quedar registrada. Que exista:
   - una **antigüedad máxima** configurable en Administración › Políticas (propuesta: 18 meses). Los vencidos más antiguos salen de la lista diaria y de los recordatorios, y pasan a la lista de **clientes por recuperar** del CRM, que es una campaña distinta;
   - exclusión automática de fallecidos, dados de baja y clientes sin ningún medio de contacto;
   - una acción en bloque para marcar «no aplica» o «aplicada en otra clínica», con motivo;
   - **antes de encender los correos reales**: un conteo de cuántos recordatorios saldrían el primer día, para que no se dispare un envío masivo de recordatorios viejos.
2. **El buscador de pacientes no tolera errores de escritura** (3 dic 2026). «Mylo» no encuentra a «Maylo». Mejora opcional: búsqueda tolerante a errores leves.

3. **Abrir un caso de Vetline Ai desde el expediente** (3 dic 2026, mejora). **Ya tiene su propio prompt:** `vetline-clinic-abrir-caso-vetline-ai-desde-expediente.md`. La pestaña «Casos de Vetline Ai» de la ficha solo lista casos existentes; vacía dice «Nada registrado» y no ofrece nada (las pestañas Vacunas y Laboratorio sí tienen sus botones de acción). Que exista «Abrir caso con IA» en ese estado vacío, en la cabecera de la ficha y, sobre todo, en la atención en curso:
   - el caso nace con los datos clínicos cargados: especie, raza, edad, peso, antecedentes, motivo, hallazgos de la atención y últimos resultados de laboratorio; **sin** datos personales del dueño;
   - pide o propone el agente, **pero solo entre los agentes asignados a ese médico** (la asignación de agentes por médico de Vetline Ai). Si tiene uno solo, se usa directamente; si no tiene ninguno, el botón explica que debe pedir la asignación al administrador en lugar de ofrecer agentes que no puede usar;
   - si el paciente ya tiene un caso abierto, ofrece «Continuar el caso» en lugar de crear otro;
   - el caso queda enlazado en la línea de tiempo del paciente y su conclusión vuelve al expediente;
   - indicador discreto de que abrir un caso consume crédito de IA;
   - solo visible si la clínica tiene Vetline Ai activo y el usuario es médico.

4. **Calidad de datos › De la migración: las colas confunden y la de vacunas no se puede resolver** (3 dic 2026). En `ColasDeMigracion.tsx`:
   - El botón dice «Ya está resuelto», que se lee como un estado y no como una acción. Miguel entendió que todas las vacunas estaban resueltas. Que diga «Marcar como resuelto» y que, al lado del pendiente, se vea su estado real.
   - En «Vacunas y desparasitaciones por asignar» los candidatos aparecen como JSON crudo (`JSON.stringify(f.candidatos)`), y solo «Pacientes por asignar dueño» tiene un control para resolver ahí mismo. Que la cola de vacunas muestre la aplicación (producto, fecha, cliente) y un botón por cada mascota candidata del cliente («Asignar a Max»), que la asigne en el momento, cree el evento en la línea de tiempo y saque la fila de la cola; y «Crear mascota» cuando el cliente no tiene ninguna.
   - Ninguna cola debe mostrar JSON crudo: los candidatos, siempre en lenguaje de pantalla.

5. **Asignar el dueño desde la ficha del paciente** (3 dic 2026). Las mascotas creadas desde expedientes sin dueño identificable quedaron colgadas de la ficha de paso «Dueño por identificar (importado)» (ej. Teo, exp. 876). Hoy solo se les asigna dueño desde Calidad de datos › De la migración › «Pacientes por asignar dueño». En la ficha, el nombre del dueño es un enlace a la ficha de paso y no hay cómo corregirlo ahí. Que, cuando el dueño es la ficha de paso, el bloque Propietario muestre «Asignar dueño» con el mismo buscador de la cola (nombre, teléfono o identificación) y «Crear cliente nuevo», que al asignar saque la fila de la cola y conserve todo el historial de la mascota; y que en la cola se vean el nombre que traía el expediente y las ventas o consultas que ayudan a reconocer al dueño.

6. **CRM › Por recuperar: lista larga sin paginación y criterio que mete a clientes activos** (3 dic 2026).
   - La pantalla dibuja los 234 clientes en una sola tabla, sin paginación, búsqueda ni exportación (`Crm.tsx`, componente `PorRecuperar`; el backend `clientesPorRecuperar` los devuelve todos). Miguel creyó que faltaban filas. Que tenga paginación (25 por página), búsqueda por nombre o teléfono, exportar a Excel para repartir las llamadas, y una columna de seguimiento: «Llamado», resultado (agendó, no contesta, ya no tiene la mascota, se cambió de clínica, no quiere avisos) y fecha. Al marcar «ya no tiene la mascota» o «se cambió de clínica», que se ofrezca dar de baja la mascota para que no vuelva a aparecer.
   - **Criterio:** aparecen clientes con visitas recientes. Ejemplo: Andrés Vidal Ortega debe un preventivo desde mayo de 2025 pero su última visita es de septiembre de 2026. Un cliente que viene a la clínica no es un cliente «por recuperar»: es un cliente activo con una vacuna atrasada. Que un cliente con visita en los últimos 18 meses no entre en esta lista y reciba su recordatorio normal por correo; «Por recuperar» queda solo para quienes no vienen desde hace más del tope.

7. **CRM › Segmentos: solo 100 filas y ninguna acción desde el segmento** (3 dic 2026).
   - Al abrir un segmento se muestran «los 100 de mayor gasto» (ej. «Clientes que se espaciaron»: 248 clientes) y no hay forma de ver el resto. Que tenga paginación, búsqueda y exportar a Excel, igual que «Por recuperar».
   - Desde el segmento solo se puede abrir la ficha de cada cliente, de a uno. La campaña con segmento ya existe, pero escondida en Campañas › «Nueva campaña» › elegir segmento. Que el segmento abierto tenga dos acciones directas:
     - **«Crear campaña con este segmento»**: abre «Nueva campaña» con el segmento ya elegido, muestra cuántos recibirían el mensaje por cada canal (con correo, con teléfono, sin contacto o con baja) y respeta el consentimiento y el enlace de baja.
     - **«Crear iniciativa de llamadas»**: convierte el segmento en una lista de tareas de contacto para el equipo, repartible entre personas, con resultado por cliente (agendó, no contesta, no le interesa) y su avance visible en Iniciativas.
   - Permitir seleccionar varios clientes de la lista (casillas, «seleccionar todos los del segmento») para aplicar esas acciones solo a una parte.

8. **CRM › Segmentos: no se pueden crear segmentos nuevos** (3 dic 2026). El backend ya sabe guardar, editar y borrar segmentos con reglas (`guardarSegmento` y `borrarSegmento` en `crm/segmentos.ts`, ruta en `crmGestion.routes.ts`), con condiciones por especie, raza, etapa de vida, días sin visita, cantidad de visitas, gasto o uso de una línea, preventivos vencidos, consentimiento, canal preferido, fuente de referencia, saldo y lista fija. Pero la pantalla solo muestra los cuatro sugeridos de fábrica: **no hay botón ni formulario para crear uno**. Que exista **«Nuevo segmento»** con un armador de reglas en lenguaje simple («Perros · senior · sin visita hace más de 180 días · con correo»), que combine condiciones como permite el modelo, con vista previa del número de clientes mientras se arma, nombre y descripción, y que se pueda **editar, duplicar y borrar** un segmento propio (los sugeridos se duplican, no se editan). Los segmentos nuevos aparecen en la lista y en «Nueva campaña».
