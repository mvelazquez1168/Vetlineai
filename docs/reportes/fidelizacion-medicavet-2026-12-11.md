# Fidelización en Medicavet: lo medido antes de encender nada

11 de diciembre de 2026. **Nada está encendido.** Esto es la medición previa que pidió Miguel,
contra la base de producción, en solo lectura.

## 1. ¿Usan la fecha real o la de importación?

**La real.** Los tres programas se disparan sobre `min(vta_cuentas.cerrada_en)` del cliente, no
sobre `creado_en` ni sobre `importado_en` (`jobs/fidelizacion.job.ts:163` y `:203`).

La prueba está en el dato, no en el código: la **primera venta más vieja de Medicavet es del
2020-02-09**. Si el disparador mirara la fecha de importación, todas esas primeras ventas serían
de noviembre o diciembre de 2026 y la bienvenida habría entrado para los **1 573** clientes con
alguna venta. No es el caso.

## 2. Cuántos entrarían hoy

| programa | hoy | contexto |
|---|---|---|
| **Bienvenida (30 días)** | **0** | 12 clientes estrenaron en los últimos 30 días; 0 en los últimos 7. La última «primera venta» de un cliente es del 2 de diciembre. |
| **Aniversario** | **0** | 80 cumplen en diciembre, o sea **2 o 3 por día**. |
| **Recuperación** | **269** | `clientesEnRiesgo`, con su criterio de 3 visitas mínimo y 3× el intervalo propio del cliente. |

**La bienvenida no da cientos**: da del orden de **12 por mes**. La alarma de Miguel era la
correcta y la respuesta es que el disparador está bien.

Para dimensionar cualquier envío: de **2 939** clientes, **2 272 tienen correo** (77 %) y **1 423
tienen teléfono** (48 %).

## 3. Lo que hay que resolver antes de encender

### 3.1 El aniversario se dispara en UTC, no en la hora de la clínica

`jobs/fidelizacion.job.ts:216-217` compara con `EXTRACT(... FROM CURRENT_DATE)`, y `CURRENT_DATE`
es **UTC**. Después de las 18:00 de Costa Rica, para Postgres ya es el día siguiente: **los
aniversarios del 12 se inscriben a las 18:00 del 11**. Es la familia D-010/D-011, y acá se nota
porque el mensaje llega con un día de anticipación.

Con 2 o 3 aniversarios por día el daño es chico, pero es un mensaje al cliente con la fecha
equivocada. Se arregla con `hoyEnLaClinica`, que ya existe y que el mismo archivo **ya usa** para
la clave de deduplicación de recuperación (`:109`).

### 3.2 La recuperación son 269 de una vez

El job inscribe hasta 200 por corrida (`clientesEnRiesgo(db, tenantId, 200)`), sin tope diario.
Encenderlo tal cual sería **200 mensajes el primer día**. Hace falta el envío **en tandas**, con un
tope configurable, para arrancar con 20 o 30.

### 3.3 El tope de frecuencia por cliente existe a medias

`fidelizacion/motor.ts:159-174` ya corta cuando el cliente recibió una campaña del CRM en los
últimos 7 días, **pero solo si la finalidad es `promociones`**. Hoy:

- bienvenida → `finalidad: "salud"` → **no la corta**;
- recuperación → `finalidad: "salud"` → **no la corta**;
- aniversario → `finalidad: "promociones"` → sí la corta.

Lo que falta es lo que pidió Miguel: **un máximo de un mensaje por semana por cliente,
configurable, contando todos los envíos automáticos**, con **prioridad de los recordatorios de
salud sobre los de fidelización**. Hoy un cliente puede recibir el recordatorio de vacuna y la
recuperación el mismo día.

## 4. Lo que queda por construir

1. El aniversario en la zona de la clínica (3.1).
2. El envío en tandas con tope diario para recuperación (3.2).
3. El tope de un mensaje por semana por cliente, con prioridad salud > fidelización (3.3).
4. La **simulación por programa** en la misma vista previa de los recordatorios: a quién le llega,
   qué mensaje y por qué canal.
5. El **correo de prueba** de cada programa a `vamzz2026@gmail.com`.
6. Revisar los textos y que las variables se reemplacen bien — con `rellenarPlantilla`, que ya
   existe, no con una copia.

Nada de esto enciende ningún programa: `CORREOS_APAGADOS=1` sigue, y los tres programas siguen
apagados en la clínica.
