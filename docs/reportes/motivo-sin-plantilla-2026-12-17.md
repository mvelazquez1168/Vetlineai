# Ningún tipo de atención sin plantilla — 17 de diciembre de 2026

Ejecución de `docs/prompts/motivo-sin-plantilla-2026-12-17.md`.

## Lo que había, medido en producción

| Cuándo | Qué pasó |
|---|---|
| 26/11 (`0dd9821`, migración 105) | se sembraron **6 plantillas** de examen, todas de plataforma |
| 27/11 (`145b2cc`, migración 155) | se sembró el catálogo `motivo_consulta`, con **más** entradas que plantillas |
| 14/12 02:30 (`5662316`, migración 291) | la lista que ve el médico pasó a ser el **catálogo**; quedaron 5 motivos sin plantilla |
| 12/12 16:12 | Medicavet creó **«gastro»** desde la app, sin plantilla y **sin aviso** |
| 17/12 16:24 | la consulta de Neron se abrió con ese tipo y **sin examen por sistemas** |

## Lo que se hizo

**1. El vínculo existe y se ve.** `exp_catalogos_clinicos.plantilla_id`, con clave foránea a
`exp_plantillas_atencion` (migración **321**). Antes la unión era por coincidencia de texto entre el
código del motivo y `tipo_consulta`: invisible y rompible.

**2. La base lo garantiza, no el backend.** Un trigger `BEFORE INSERT OR UPDATE` le pone plantilla a
todo motivo que llegue sin una —la de su código, y si no la de consulta general— y un `CHECK`
valida que ninguno quede en NULL. Va en la base porque el alta entra por tres puertas: la app, la
API y los scripts de migración.

**3. Los 6 de hoy quedaron asociados** a la plantilla de consulta general. No se les inventó una
lista propia: qué examina una gastroenterología lo decide quien atiende, y eso está en el BACKLOG
junto a D-041.

**4. Al crear un motivo, la pantalla lo dice.** «Se le asignó la plantilla de consulta general: va a
proponer esos sistemas en el examen». El aviso viaja desde el servidor, no se redacta en el
navegador.

**5. La prueba nocturna avisa.** `despliegue/prueba-nocturna.sh` cuenta los motivos sin plantilla y,
si aparece alguno, lo marca con un recuadro visible y hace fallar la corrida.

## Verificado

`verificar_cierre_sin_trabas.ts` **35/35**, sin `--transpile-only`. La sección 8 crea un motivo sin
indicar plantilla, comprueba que queda con la de consulta general, que la respuesta trae el aviso,
que la fila no quedó en NULL, que **una atención de ese motivo nace con examen por sistemas**, y que
no queda ningún motivo suelto en toda la base.

## Lo que NO se hizo, y es a propósito

La pantalla para editar plantillas —qué sistemas tiene cada una y en qué orden— está en el BACKLOG,
fuera del alcance de este prompt. Y no se creó ninguna plantilla nueva: la lista de sistemas de
«gastro» la define Gabriela.
