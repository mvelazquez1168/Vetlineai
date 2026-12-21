# El cliente de la cuenta: corrida en seco

**Fecha:** 15 de diciembre de 2026, 21:00 CR
**Migración:** 300 · **Código:** `82cca50` · **Verificador:** `verificar_enlace_de_cuentas.ts`, 26/26

Corrida **en seco sobre producción**, solo lectura, con el mismo SQL que
`operacion/enlazarCuentasPorNombre.ts`. **No se escribió nada.**

---

## El resultado, por clínica

| Clínica | Candidatas | **Se enlazan** | Sin ningún candidato | Con varios candidatos |
|---|---:|---:|---:|---:|
| **Medicavet** | 4 648 | **13** | 42 | **4 593** |
| **Clínica Demo Vetline** | 19 692 | **5** | 19 687 | 0 |
| GastroCare Vet | 0 | 0 | 0 | 0 |
| VetGlobal | 0 | 0 | 0 | 0 |
| **Total** | **24 340** | **18** | 19 729 | 4 593 |

**18 de 24 340.** No es lo que esperábamos, y el motivo no es que la regla
esté mal: es lo que la regla encontró.

---

## Medicavet: el problema son las fichas duplicadas, no el cruce

De las 4 648 cuentas sin enlace, **4 593 tienen más de un candidato**. Y
no están repartidas: se concentran en unos pocos nombres que existen
varias veces en `propietarios`.

| Cuentas | Nombre | Fichas con ese nombre |
|---:|---|---:|
| **1 274** | ANDREA QUIROS MENDEZ | **17** |
| 217 | ALFREDO ENRIQUE AZOFEIFA ALVARADO | 2 |
| 189 | PEGGY MARIA PORRAS WHITE | 2 |
| 181 | ANDREA ALFARO ESCALANTE | 2 |
| 155 | ALVIN OBANDO CORDERO | 2 |
| 123 | JANIA MARIA QUESADA CAMPOS | 2 |
| 112 | LIGIA SOLANO OBANDO | 2 |
| 103 | JOSE PABLO MONTERO ALFARO | 3 |

Un solo nombre —ANDREA QUIROS MENDEZ, con **17 fichas**— explica el 27 %
de las cuentas sin enlazar de Medicavet.

En total, de las 2 950 fichas de propietario de Medicavet hay **119
nombres repetidos** que cubren **271 fichas**. Son pocas fichas y muchas
ventas: por eso el efecto es desproporcionado.

**La conclusión, y es la que importa:** el enlace por nombre en Medicavet
**no avanza hasta que se resuelvan los duplicados de clientes**. La regla
está haciendo exactamente lo que Miguel pidió —no inventar— y con
17 fichas candidatas no hay forma honesta de elegir una.

Hay una tarea en la cola para esto («No son la misma persona», criterio
estricto). Resuelta ella, estas 4 593 cuentas se enlazan casi solas.

### Los 42 sin ningún candidato

Son nombres que no tienen ficha. Los diez con más cuentas:

| Cuentas | Nombre |
|---:|---|
| 37 | MARIA EUGENIA  FLORES SAEN |
| 2 | FABIAN  CORELLA |
| 1 | MONTESSORI LEARNIG CENTER |
| 1 | SEIDY GABRIELA GARRO VINDAS |
| 1 | LUIS FERNANDO  VARGAS  (LUVAVET) |

«MARIA EUGENIA FLORES SAEN» parece un nombre truncado en el origen —falta
la «Z» de «SAENZ»—. Son casos de a uno: se resuelven creando o corrigiendo
la ficha, no con un cruce.

---

## La demo: la premisa era otra

Miguel dijo que las 19 692 cuentas de la demo las generan los guiones de
demostración. **Medido, no es así:**

| Origen | Cuentas | Con enlace | Sin enlace |
|---|---:|---:|---:|
| `digital_vet` | 19 602 | 0 | **19 602** |
| `seed-demo` | 89 | 0 | **89** |
| (caja de Vetline) | 18 | 9 | 1 |
| `prueba_app_cliente` | 2 | 2 | 0 |

Las 19 602 tienen `origen_sistema = 'digital_vet'`: entraron por el mismo
camino de importación, que es la copia anonimizada de Medicavet. Y los
**tres** guiones que insertan en `vta_cuentas` —`historial_demostracion`,
`diaDeLaClinica` y `sembrar_por_recuperar_demo`— **ya pasan el
`propietario_id`**.

Quedan **89** con `origen_sistema = 'seed-demo'` y ninguna enlazada,
creadas entre el 28/11 y el 8/12. **Ningún camino de código actual las
explica**: son residuo de una versión anterior del guion.

Por qué casi ninguna de la demo se puede enlazar: la anonimización le
cambió el nombre a las fichas de propietario pero no a `cliente_nombre`
de las cuentas, así que los dos lados ya no coinciden. Es un efecto
esperable de anonimizar, no un defecto.

**El guardián quedó igual**, que es lo que Miguel pedía de fondo: la
sección 7 del verificador revisa que ningún guion de siembra inserte en
`vta_cuentas` sin nombrar `propietario_id`.

---

## Qué recomiendo

**No correr el `--escribir` esta noche.** Enlazaría 18 cuentas de 24 340
—13 de Medicavet y 5 de la demo— y dejaría el problema real intacto. Es
un cambio de datos sobre ventas reales a cambio de casi nada.

El orden que propongo:

1. **Resolver los duplicados de clientes de Medicavet** (119 nombres, 271
   fichas). Es la tarea que desbloquea las 4 593.
2. **Después**, correr el enlace: ahí sí mueve el número.
3. Los 42 sin ficha, de a uno, desde la pantalla.

Lo que **sí quedó cerrado esta noche**, y es lo que impide que el
problema crezca: la importación diaria de Digital Vet ya enlaza por nombre
exacto y único, así que lo que Fiorela cargue mañana no suma cuentas
nuevas sin cliente.
