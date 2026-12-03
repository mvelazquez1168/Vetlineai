# Vetline Clinic — Urgente: reportes y análisis con ventas importadas, sin encender caja

> **Prioridad:** después del despliegue en curso y antes de D-013 y del resto de la cola. Es parte de la salida de Medicavet: el valor que va a ver la clínica en diciembre está en estos reportes.

## El problema

Medicavet tiene **caja, facturación e inventario apagados a propósito** (siguen en Digital Vet hasta enero), pero ya tiene **19 602 ventas históricas** cargadas por el 21b y le entran ventas nuevas cada día por el 22. Aun así, en producción:

- Reportes › Clínica: «No se pudo cargar. Esta función es del módulo "Ventas y caja"…»
- Reportes › Ventas y estacionalidad (resumen, estacionalidad, tendencia, proyección, picos): «No se pudo cargar el resumen».
- Reportes › Análisis › Salud del negocio: «No se pudo cargar la salud del negocio».

Causa: `metricas.routes.ts` y `estacionalidad.routes.ts` usan `requiereModulo("ventas")`, el mismo interruptor que habilita **operar** la caja. Leer ventas y operar la caja son cosas distintas.

## Lo que tiene que quedar

1. **Separar leer de operar.** Los reportes, la estacionalidad, el análisis (salud del negocio, afinidad, gasto asociado, temporal, ingresos por línea), los comparativos contra el período anterior y el asesor funcionan cuando la clínica **tiene ventas**, vengan de la caja de Vetline o de una fuente importada (Digital Vet). La caja, los cobros, las cuentas y la facturación siguen exigiendo el módulo `ventas` (y `facturacion`) encendido. Decide tú la forma (un módulo nuevo de análisis, una marca de «ventas importadas» en la clínica o una condición por datos), con estas reglas:
   - Que se vea en el panel de plataforma qué tiene encendido la clínica y de dónde vienen sus ventas.
   - Que el equipo de Medicavet **no vea** pantallas para cobrar, abrir caja ni facturar mientras `ventas` esté apagado.
   - Que no rompa a las clínicas que hoy usan la caja de Vetline.
2. **Que los cálculos corran para Medicavet.** Revisa que los trabajos nocturnos y el botón «Recalcular ahora» (estacionalidad, análisis, métricas del asesor) no se salten a las clínicas con `ventas` apagado cuando tienen ventas importadas. Recalcula Medicavet una vez desplegado.
3. **Ventas importadas, bien contadas.** Que los reportes lean las ventas del 21b y del 22 sin duplicar (la importación diaria no debe repetir lo histórico) y que los totales por mes y por año coincidan con los que validó la carga.
4. **Mensajes.** Donde de verdad falte el módulo, el aviso dice qué falta en usted, sin cartel rojo anclado (ya está el componente común de avisos).
5. **Pruebas:** una clínica con `ventas` apagado y ventas importadas ve reportes, estacionalidad, análisis y comparativos, y no ve la caja ni sus rutas (403 en las de operar). Una clínica con caja de Vetline sigue igual.

## Informe

Qué forma elegiste y por qué, qué rutas cambiaron, el resultado del recálculo de Medicavet (meses con datos, años comparables) y dos o tres cifras de control contra los totales de la carga. Despliega a producción con el procedimiento habitual. Si necesitas una decisión mía, anótala y sigue con lo demás.
