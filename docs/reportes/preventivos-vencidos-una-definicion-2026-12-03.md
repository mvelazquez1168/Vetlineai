# «Vencido» era tres cosas distintas — 3 de diciembre de 2026

Ejecuta el pedido del 3 de diciembre: «en la ficha del paciente cada aplicación histórica cuya
fecha ya pasó aparece como vencida, aunque haya una posterior del mismo tipo».

Rama `integracion/2026-11-28`. Migración **234**.

---

## 1. El defecto era más grande que la ficha

La ficha de Maylo mostraba **49 avisos de vencido**, con desparasitaciones de 2021 que ya se habían
vuelto a aplicar seis veces. Pero al buscar quién más calculaba «vencido» aparecieron **diez
lugares y tres criterios distintos**:

| Dónde | Criterio | Vencidos en Medicavet |
|---|---|---|
| Ficha del paciente | ninguno: toda fecha pasada | **2 760** |
| Iniciativas del asesor | solo pacientes activos | **2 760** |
| Segmentos y oportunidades del CRM | + la última de cada tipo y vacuna | **1 552** |

Tres números para la misma pregunta. El tablero decía una cosa, la ficha otra y el CRM una tercera,
y nadie podía saber cuál era la buena. **Arreglar la de la ficha habría dejado cuatro.**

---

## 2. La definición, una vez, en la base

`preventivos_vigentes` (migración 234), una vista:

1. **Solo la última aplicación de cada serie.** Las anteriores están cumplidas: si la vacuna se
   volvió a poner, la de antes no está vencida, está hecha.
2. **Solo pacientes activos.** A un paciente fallecido, transferido o extraviado no se le debe
   ninguna vacuna. *Su historia sigue estando* —la vista esconde la obligación, no el dato—.

**Qué es una «serie»**, que es la decisión que conviene leer con atención:

- en **vacunación**, la serie es la vacuna: rabia y múltiple son dos esquemas y una no cubre a la
  otra;
- en **desparasitación**, la serie es el **subtipo** (interna o externa), **no el producto**. El
  producto es una marca —Simparica, Bravecto, Drontal— y cambia en cada visita; lo que define
  cuándo toca la siguiente es si es interna (3 meses) o externa (1 mes), que es exactamente lo que
  usa `vencimientoDe()` para calcular la fecha.

  Medido: agrupando por marca, Medicavet tiene **1 855** vencidos; por subtipo, **1 634**. Esos
  221 de diferencia son desparasitaciones ya cubiertas por una posterior de otra marca — el mismo
  defecto de la ficha, más chico.

### `security_invoker = true` no es opcional

Es la primera vista del proyecto. Por omisión, una vista de Postgres lee las tablas de abajo **con
los permisos de su dueño**, y eso **saltearía la RLS por tenant**: una clínica vería los
preventivos de otra. Con `security_invoker` lee como quien la consulta.

No se comprueba leyendo el catálogo: el verificador arma dos clínicas con datos y pregunta desde
una. La aserción que importa es que la vecina no ve **ni uno**.

---

## 3. Los diez lugares, ahora con la misma definición

| Dónde | Qué calculaba |
|---|---|
| `expediente/resumen.ts` | los avisos de la ficha — **el caso que abrió el pedido** |
| `routes/inicio.routes.ts` | «Vacunas por vencer» de Inicio |
| `asesor/iniciativas.ts` | la iniciativa «Preventivos vencidos pendientes» |
| `crm/oportunidades.ts` | las oportunidades de preventivo |
| `crm/segmentos.ts` | la regla de segmento `preventivos_vencidos` |
| `jobs/notificaciones.job.ts` ×2 | los recordatorios de vacuna y de desparasitación |
| `metricas/dashboards.ts` | los pendientes del médico |
| `metricas/fichas.ts` ×2 | el contador por mascota y la lista de la ficha del cliente |
| `metricas/diagnosticoLinea.ts` | el diagnóstico de la línea de preventivos |
| `metricas/saludNegocio.ts` | el cumplimiento preventivo del 16c |

**La app del cliente (prompt 17) todavía no existe**; cuando se construya, leerá de la vista como
todo lo demás.

**En dos lugares el efecto era peor de lo que parece:**

- en las **iniciativas**, la mejora se mide contra ese número: el número equivocado también medía
  mal el resultado;
- en el **cumplimiento preventivo** de la salud del negocio, cada aplicación histórica contaba como
  una obligación vencida, así que el denominador crecía con el historial y el porcentaje salía peor
  cuanto más completo el expediente.

---

## 4. Medicavet: antes y después

| Qué | Antes | Después |
|---|---|---|
| Preventivos vencidos | **2 760** | **1 634** |
| Pacientes con algún vencido | 523 | **504** |
| **Maylo (expediente 1015)** | **49** | **9** |

Maylo tiene 10 series distintas; 9 de ellas tienen su última aplicación vencida. Las otras 40 eran
aplicaciones ya reemplazadas.

### Los recordatorios del primer día, si se encendieran los correos

**No los encendí.** `CORREOS_APAGADOS=1` sigue puesto y verificado en el contenedor.

| Qué | Antes | Después |
|---|---|---|
| Avisos de desparasitación | 1 008 | **436** |
| Avisos de vacunación | 1 762 | **1 208** |
| **Correos que saldrían** (dueño con correo) | **2 669** | **1 569** |
| Dueños distintos que recibirían algo | — | **429** |

**Mil cien correos menos**, y los que se evitan son exactamente los que habrían dicho a un dueño
que su mascota debe una desparasitación de 2021 que ya se le hizo seis veces.

**Dos cosas que conviene decidir antes de encender los envíos**, y las dejo anotadas sin tocar:

1. **1 569 correos el primer día a 429 dueños** son 3,7 correos por persona: el job manda **uno por
   preventivo**, no uno por dueño. Un resumen por dueño —«Toby debe la rabia y Luna la
   desparasitación»— sería un correo en vez de cuatro. No está construido.
2. **Nadie en Medicavet tiene consentimiento registrado.** `crm_consentimientos` está vacía, y el
   código trata la ausencia como **otorgado cuando la finalidad es «salud»** —una decisión
   deliberada, escrita en `consentimientos.ts`—. Es defendible para un recordatorio clínico, pero
   significa que el primer día se les escribe a 429 personas que nunca dijeron sí. Conviene que sea
   una decisión tuya y no un efecto del valor por omisión.

---

## 5. Verificación

`verificar_preventivos_vencidos.ts` (nuevo, **13 aserciones**), enganchado a
`antes-del-despliegue`. Arma un paciente con el caso de Maylo —cinco desparasitaciones de tres
marcas y dos vacunas distintas, una repuesta— y comprueba:

- la tabla tiene 8 con la fecha pasada y la vista deja **3**;
- las cinco desparasitaciones son **una** serie; rabia y múltiple siguen siendo **dos**;
- agrupar por marca daría más vencidas: **la marca no define la serie**;
- un paciente fallecido no debe nada, **y su historia sigue ahí**;
- la ficha del paciente muestra 3 avisos y no 8;
- **la clínica vecina no ve ni uno** (la RLS a través de la vista);
- y **ningún módulo compara la fecha recomendada contra hoy fuera de la vista** — la aserción que
  hace que la definición siga siendo una sola el mes que viene.

**Vista fallando:** devolviendo `resumen.ts` a leer la tabla, fallan dos aserciones —los 3 avisos y
la del cálculo propio—.

---

## 6. Lo que NO se verificó

No hubo prueba en navegador. Conviene abrir la ficha de Maylo y contar los avisos del encabezado.
