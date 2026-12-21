# Plantillas del examen por sistemas, configurables por la clínica — 2026-12-20

Va **después** de los cinco defectos y de D-022. No lo empieces antes.

## Contexto
Las plantillas viven en `exp_plantillas_atencion` (6 de plataforma, sembradas por la migración 105) y desde la migración 321 cada motivo de consulta queda vinculado a una. No existe ninguna pantalla para verlas ni editarlas: el endpoint `GET /atenciones/plantillas` no tiene consumidor. Gastro y otros cinco motivos usan la de consulta general, y la clínica no puede cambiarlo (D-041).

## Resultado esperado

1. **Pantalla «Plantillas de atención»** en Configuración (y encontrable con Ctrl + K: «plantillas», «examen por sistemas»), para administradores de la clínica.

2. **Lista de plantillas:** las de plataforma (solo lectura, marcadas como «de Vetline») y las propias de la clínica. Para cada una: nombre, cantidad de sistemas y qué tipos de atención la usan.

3. **Crear y editar una plantilla propia:**
   - nombre;
   - lista de sistemas: agregar, quitar, renombrar y ordenar (arrastrando o con flechas);
   - cada sistema se muestra en la atención como hoy: No evaluado / Normal / Anormal, con descripción si es anormal.
   - «Duplicar» una plantilla de plataforma crea una copia propia editable; la original no se toca.

4. **Asignar plantilla a cada tipo de atención** (motivo de consulta), desde la misma pantalla o desde el catálogo de motivos. Al crear un motivo nuevo, la plantilla se elige en el mismo formulario (por defecto, consulta general).

5. **Las atenciones ya registradas no cambian.** Editar o reasignar una plantilla afecta solo a las atenciones nuevas; las existentes conservan los sistemas con que se registraron. Una atención abierta que todavía no tiene examen sembrado toma la plantilla vigente al abrirse.

6. **Borrar:** solo una plantilla propia que ningún motivo use; si la usa alguno, se pide reasignar primero.

7. **Aislamiento:** una clínica nunca ve ni edita las plantillas de otra.

## Fuera de alcance
No crear la plantilla de gastro ni de otros tipos: la lista de sistemas la define Gabriela y la carga la clínica desde esta pantalla.

## Cierre
- Verificador nuevo: crear plantilla, asignarla a un motivo, abrir una atención de ese motivo y ver sus sistemas; editar la plantilla y comprobar que la atención anterior no cambió; una clínica no puede leer la plantilla de otra.
- Prueba en el navegador en la Clínica Demo, describiendo qué se vio.
- Respaldo antes de migrar, verificadores y `tsc`, despliegue en la ventana nocturna, «GitHub al día».
- Informe de máximo seis líneas: dónde está la pantalla, cómo lo pruebo y si está desplegado. Dice «listo para que Miguel lo pruebe». Al terminar, detente.
