# Andrés Vidal Ortega no es un cliente perdido — punto 2 de la cola del 3 de diciembre

Rama `integracion/2026-11-28`. **Sin despliegue propio**: va junto con los puntos 1 y 3.

---

## 1. El caso

Andrés Vidal Ortega debe un preventivo desde el **5 de mayo de 2025** —diecinueve meses—. Su última
atención es del **29 de septiembre de 2026** y su última compra del **26 de noviembre de 2026**.

Con el tope de antigüedad a secas quedaba **fuera de las dos listas a la vez**: el recordatorio no
le salía porque lo que debe es viejo, y «Por recuperar» lo mostraba como cliente a recuperar.
Alguien lo iba a llamar para preguntarle por qué no viene, y viene todas las semanas.

**No es un cliente perdido: es un cliente de la casa con una vacuna atrasada.**

---

## 2. Qué cambió

Una definición nueva, **en un solo lugar** (`CLIENTE_CON_ACTIVIDAD_RECIENTE`), usada en los dos
lados:

- en la **cola de recordatorios**, un cliente activo **queda exento del tope**: su preventivo viejo
  sí genera correo;
- en **CRM › Por recuperar**, un cliente activo **no aparece**.

Las dos mitades hacen falta. Con solo la segunda, Andrés habría quedado sin recordatorio y sin
llamada: peor que antes.

### Qué cuenta como «sigue viniendo», y por qué son tres cosas

| | |
|---|---|
| Una **atención** | vino al consultorio |
| Una **venta** | compró algo, aunque no haya consulta. Es la que rescata a quien pasa por el mostrador a comprar alimento |
| Una **cita completada** | para la clínica que agenda y atiende sin abrir atención |

Una sola se equivocaría. Una cita **cancelada** o un «no se presentó» **no** cuentan: dicen lo
contrario.

**El plazo es el mismo tope de 18 meses, no un número nuevo.** Lo dice el hallazgo 6: «Por
recuperar» queda para quienes no vienen «desde hace más del tope». Dos números para la misma
frontera serían dos respuestas a la pregunta de quién se fue.

### Una cosa que se comprobó antes de escribir el criterio

En Medicavet las cuentas de venta importadas van de **2020-02-09 a 2026-11-30** en `abierta_en`: son
las fechas reales del sistema anterior, no la fecha de la carga. **Si hubieran traído la fecha de
importación, todo cliente con ventas importadas habría parecido activo** y el criterio no habría
servido para nada. Se midió primero.

---

## 3. Los números de Medicavet

Medidos en producción, en solo lectura:

| | Antes | Después |
|---|---|---|
| **Clientes en «Por recuperar»** | **234** | **188** |
| **Dueños en la cola de recordatorios** | **207** | **253** |
| Preventivos que entran en esos recordatorios | 560 | 927 |
| **Correos el primer día** (tanda de 50) | 50 | **50** |
| Días para completar la primera ronda | 5 | **6** |

**46 clientes** cambiaron de lista: salieron de «Por recuperar» y entraron en los recordatorios.
Son los que vienen a la clínica y deben algo viejo. Andrés es uno: el criterio lo marca como
`activo = true`.

El **primer día siguen siendo 50 correos** porque la tanda diaria no cambió; lo que cambia es que la
ronda tarda un día más y que las 46 personas que la clínica iba a llamar por teléfono ahora reciben
su recordatorio, que era lo que correspondía.

---

## 4. Un nombre que decía menos de lo que sabía

La columna de «Por recuperar» se llamaba **«Última visita»** y solo miraba atenciones: un cliente
que pasó a comprar alimento el mes pasado salía con «sin registro». Ahora se llama **«Última
actividad»** y se calcula con la misma definición que el criterio.

No es cosmético: si la columna mostrara una cosa y el filtro usara otra, la pantalla diría «sin
registro» de un cliente excluido justamente por tener una compra.

---

## 5. Las pruebas

`verificar_recordatorios_arranque.ts` pasó de 42 a **50 aserciones**. Las nuevas (sección 14) son
tres clientes que deben **la misma vacuna de hace dos años** que Carla, y la única diferencia es
cómo dieron señales de vida:

- **Fabián**, con una venta y sin consulta → recibe recordatorio, no está en «Por recuperar»;
- **Gabriela**, con una atención → ídem;
- **Héctor**, con una cita completada → ídem;
- **Irene**, con una cita **cancelada** → sigue siendo cliente a recuperar;
- **Carla**, sin ninguna señal → sigue en la lista de llamar.

Tres aserciones de conteo del arnés cambiaron de 3 a 6 dueños en cola y de 5 a 6 días: **esa
diferencia es el arreglo**, y queda escrita en el verificador con su motivo.

### Lo que NO se verificó

**No hubo prueba en navegador.** La pestaña «Por recuperar» con la columna renombrada y el aviso
nuevo se comprobó por módulo, por base y por verificador.

---

## 6. Qué mirar en el navegador

1. **CRM › Por recuperar**: tiene que haber **188** clientes y la columna debe decir **«Última
   actividad»**. El aviso de arriba explica que quien sigue viniendo no aparece.
2. Buscar a **Andrés Vidal Ortega**: **no** debe estar en la lista.
3. Su ficha de cliente: su última atención es de septiembre y su última compra de noviembre.
