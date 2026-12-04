# Validación con IA de la receta de la consulta — punto 11 de la cola

Rama `integracion/2026-11-28`. Migración **242**.
`docs/prompts/vetline-clinic-validacion-ia-receta-consulta.md`.

---

## 1. Lo que faltaba, y por qué estaba al revés

La validación con IA de Vetline Ai (`POST /recetas/:id/validar`) exige **dos** cosas: que la receta
cuelgue de un **caso** y que el agente de ese caso tenga su **manual operativo** cargado. Las
recetas de la consulta cuelgan de la **atención**, así que no se podían validar.

Y la consecuencia era la contraria a la deseable: las recetas sin caso son las de la visita de
rutina —las rápidas, las que se escriben con el paciente enfrente y sin razonamiento clínico de por
medio— y son justamente las que más aprovechan una segunda lectura. El comentario del 422 en
`recetas.routes.ts` ya decía esto y anotaba la salida:

> «una validación de dosis solo necesita peso + especie + fármaco, no razonamiento de especialidad».

Esto es eso, construido.

---

## 2. Se reusó todo lo que se podía, y eso es casi todo

| Pieza | De dónde sale |
|---|---|
| la herramienta `validar_receta` | **la misma** de `HERRAMIENTAS_AGENTE`, con su esquema de alertas y su `tool_choice`. No se tocó: el orden de ese array es parte del contrato del caché de los cuatro caminos |
| el guardado | **la misma** columna `recetas.validacion_ia` + `validado_en` |
| el contexto clínico | **el mismo** `contextoParaElCaso` que el punto 7 usa para abrir un caso desde el expediente |
| el motor de crédito | **el mismo** `verificarAntesDeGenerar` + `registrarUsoApi`, con `agenteId: null` — el camino que abrió el dictado del 07d |
| la línea de tiempo | **el mismo** `registrarInteraccion`, el punto único |

Lo único propio es **de dónde sale el marco**: sin caso no hay agente ni manual, así que el system
prompt es un **marco clínico general** (dosis por especie y peso, interacciones, duplicidad,
contraindicaciones por condición y por laboratorio, alergias, especie/edad/estado reproductivo).

**La lista de campos del prompt y las partes de `contextoParaElCaso` coinciden casi exactamente** —
paciente con especie, raza, sexo, estado reproductivo y edad; peso con su fecha; patologías
permanentes; problemas activos; alergias; atención en curso con motivo, anamnesis, examen y
evaluación; medicación actual; y el último laboratorio **con sus rangos**. Eso no se reescribió. Lo
que se le sumó son las dos partes que esta validación necesita y abrir un caso no: las **recetas
recientes** del paciente (de la consulta y de Vetline Ai, que salen de la misma tabla) y la **receta
propuesta línea por línea con la dosis calculada**, tomada de `verReceta` —el punto único que
calcula la dosis y su explicación—, no recalculada.

---

## 3. Un conjunto explícito de campos, y la prueba de que lo es

El prompt pide «nada de enviar el expediente completo sin filtrar». Las partes son una lista
cerrada, y **nada del dueño viaja**: ni nombre, ni teléfono, ni correo, ni identificación.

Eso no se confía a «me acordé de no ponerlo». El cliente de prueba se llama **Wenceslao
Zubizarreta**, con teléfono `8812-3456`, correo y cédula reconocibles, y el verificador **busca esos
cuatro valores** en el texto armado. La guarda se vio fallar: con el nombre del dueño inyectado a
propósito en el contexto, dos de las cuatro aserciones se ponen en rojo.

---

## 4. El validador, intercambiable — y el simulado no es de adorno

Mismo patrón que el proveedor de pagos, el de transcripción y el de identificación: una interfaz, el
real (`claude`), el simulado, y un selector por configuración
(`VALIDACION_RECETA_PROVEEDOR`, por omisión `auto`: Claude si hay credencial, simulado si no) que se
anuncia al arrancar.

**El simulado no devuelve un texto fijo.** Deriva sus observaciones del contexto real:

- la **alergia registrada** cuando la sustancia del expediente aparece en una línea de la receta;
- el **analito fuera de rango** de función renal o hepática, citando la fila con su valor y su
  referencia;
- la **duplicidad** dentro de la receta y contra la medicación activa.

Esto es lo que permite correr la prueba completa —compuerta de crédito, guardado, consumo, línea de
tiempo, pantalla agrupada— **sin gastar un token**. Un texto fijo pasaría la prueba sin probar nada.

---

## 5. Lo que pasa, y lo que no

| | |
|---|---|
| **Nunca se valida sola** | solo cuando el médico aprieta el botón |
| **Nunca bloquea** | emitir, imprimir y enviar funcionan igual, con o sin revisión |
| **No cambia el estado de la receta** | a diferencia del camino del caso, que la pasa a `validada`. Acá sería hacer que «validada» signifique dos cosas según de dónde venga la receta |
| **Sin peso o sin especie** | se contesta «información insuficiente» diciendo qué falta, **sin llamar al modelo y sin cobrar** |
| **Sin líneas** | el botón está apagado |
| **El PDF** | no la incluye. Ese documento es del propietario; las observaciones son del médico |

**Las tres gravedades.** El esquema de la herramienta tiene dos niveles (`alta`, `media`) y no se
tocó. En pantalla se leen como **Crítico** y **Precaución**, y la tercera —«información»— es el
resumen: lo que el revisor dice cuando no hay nada que señalar. Queda dicho porque es una diferencia
con la letra del prompt, resuelta así para no cambiar un esquema del que dependen cuatro caminos.

**«De dónde sale»** es el campo `fuente` de la herramienta, que ya existía con esa descripción: el
dato del expediente que motivó la alerta, con su número.

**«Revisada» es del médico**, con nota opcional, y **no borra la observación**: queda con quién la
revisó y cuándo. Se guarda dentro de la misma validación —una observación no existe fuera de la
validación que la produjo—, y volver a validar la reemplaza entera: eso es deliberado y está en el
manual.

---

## 6. La migración 242, que es una línea y evita un silencio

La línea de tiempo del expediente se arma de `crm_interacciones` y **filtra por tipo contra el
catálogo**: un tipo que no esté ahí **no se ve**, sin error y sin nada que falle (el comentario de
`resumen.ts` ya avisaba de esa trampa). Así que el tipo `receta_validada` se agrega al catálogo
—`clinico = true`, porque revisar una prescripción es contenido clínico— y a los **dos** mapas de
`resumen.ts`. Cae en la pestaña «Prescripciones»: lo que pasó es sobre una receta.

---

## 7. Las pruebas

**`verificar_validacion_ia_receta.ts`, 41 aserciones, todas en verde.** En la cadena previa al
despliegue. Con el validador **simulado** y un paciente con historia de verdad: alergia a penicilina,
enfermedad renal crónica, **creatinina 3,1 mg/dL con referencia 0,5–1,8 marcada alta**, atención en
curso con su motivo, peso 32,4 kg y una receta de amoxicilina 12,5 mg/kg.

Las que no podían faltar:

- **el contexto incluye** paciente, alergias, patologías permanentes, laboratorio **con su rango**,
  motivo de la atención y la receta propuesta — una aserción por cosa, no una sola que mire el bulto;
- **nada del dueño viaja**, los cuatro valores buscados;
- **sin peso no se llama al modelo** y sin especie tampoco, y **con las tres cosas no falta nada**
  (las dos mitades: solo la primera pasaría igual con un «falta» pegado para siempre);
- **el consumo queda registrado**, y **con `caso_id` nulo**: es consumo del expediente, no de un
  agente;
- **el estado de la receta no se mueve**: se emite igual sin validar;
- marcar una observación como revisada **no la borra**, y una que no existe devuelve nulo.

Y de lectura de las fuentes: que use la **misma** herramienta y el **mismo** contexto que Vetline
Ai, que el **PDF no** incluya la validación, y que el botón de la pantalla se habilite solo con una
línea.

**La guarda vista fallando:** con el nombre del dueño inyectado en el contexto,
`[FALLO] el nombre del dueño NO viaja al modelo` y `[FALLO] el correo del dueño NO viaja al modelo`.
Quitado, 41/41.

### Lo que NO se verificó

**No hubo prueba en navegador.** El botón, el panel agrupado por gravedad, el modal de «marcar como
revisada» y el desplegable de «qué se mandó a revisar» no los vio nadie funcionando.

**No se probó con Claude.** Todo corrió con el validador simulado, que es lo que el prompt pide para
el verificador. Eso prueba el camino, **no la calidad clínica de lo que Claude contesta** — eso solo
se mide con Claude, y conviene hacerlo con un caso real antes de que la clínica lo use en serio.

**El marco clínico general no está calibrado contra casos reales.** Es un system prompt escrito con
las seis cosas que el prompt pide revisar; cuánto de eso Claude hace bien con un expediente de
verdad es la medición que falta.

---

## 8. Qué mirar en el navegador

1. Una atención con **peso cargado**, un paciente con **alergia registrada**, y una receta cuyo
   medicamento sea de esa sustancia → **Validar con IA** tiene que marcar la alergia en **Crítico**,
   con «De dónde sale» citando el expediente.
2. Quitar todas las líneas: el botón se apaga.
3. Una atención **sin peso**: tiene que decir qué falta, en el acto y sin tardar (no llamó al
   modelo).
4. **Marcar como revisada** con una nota → la observación queda con el nombre y la fecha, y no
   desaparece.
5. **Emitir la receta sin validar**: tiene que funcionar igual.
6. El **PDF**: no tiene que aparecer ninguna observación.
7. La **línea de tiempo** del paciente, pestaña Prescripciones: «Receta revisada con IA» con el
   resumen.

## 9. El despliegue

Desplegado como **`f6abdf5`**. Respaldo verificado antes
(`vetplatform-20261204-174338.dump`, restaurado entero en un Postgres limpio). La migración 242 se
aplicó: «Aplicando 242_receta_validada_con_ia.sql… Migraciones aplicadas.»

| | |
|---|---|
| `https://app.vetlineai.com` y `/api/health` | **200** los dos |
| `POST /api/expediente/atenciones/…/receta/validar` sin sesión | **401** |
| `crm_tipos_evento` en producción | `receta_validada → «Receta revisada con IA», clinico = t` |
| `VALIDACION_RECETA_PROVEEDOR` dentro del contenedor | **`auto`** — llega, que es lo que el verificador de variables pedía |
| Los dos contenedores | en `f6abdf5`, `healthy` |

Con `auto` y la credencial de Anthropic puesta, **producción valida con Claude**. Si alguna vez hay
que forzar el simulado —para medir algo sin gastar crédito— alcanza con poner la variable en
`.env.prod`.

### La cadena, sin adornos

Corrida verificador por verificador: **38 de 39 pasos en verde**. El único que falla sigue siendo
**`recordatorios-arranque`**, por la causa ajena a esta rama de los puntos 8, 9 y 10 (el índice de
cuatro columnas que la rama `app-cliente/fase-1` le dejó a `crm_consentimientos` en la base de
desarrollo compartida). `npm run build` del frontend: **en verde**.

Y el verificador de variables del compose **encontró un defecto real de este trabajo**:
`VALIDACION_RECETA_PROVEEDOR` no figuraba en `docker-compose.prod.yml`, así que no llegaba al
contenedor. Es exactamente la forma del defecto de `CORREOS_APAGADOS` de noviembre, y el verificador
que nació de aquello lo atrapó a la primera.
