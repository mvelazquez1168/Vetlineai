# Vetline Clinic — Ajustes de Laboratorio (07e) · 30 nov 2026

Referencia funcional: **NutriSmart**, solo lectura (no se modifica ni se crea dependencia):
- `C:\Nutrismart\apps\web-professional\src\components\LaboratorioModal.tsx` — carga en dos pasos.
- `C:\Nutrismart\apps\web-professional\src\components\ListaLaboratorios.tsx` y `ia/PanelInterpretacionIA.tsx` — interpretación por estudio.
- `C:\Nutrismart\apps\web-professional\src\components\eval\PanelAnalitica.tsx` y `eval/TendenciaModal.tsx` — analítica por analito.

## Problema

1. Se registra el estudio con su PDF y luego, para leerlo, el sistema pide volver a cargar el informe.
2. Lo que la lectura no reconoce queda en un callejón sin salida: se avisa "No se cargaron · 3" y "Confirmar los valores" queda deshabilitado. Los tres casos reales (cultivo por hongos, tinción de Gram, KOH/raspado) son resultados descriptivos, y el catálogo solo admite numéricos.
3. La evolución de cada analito apenas se ve: hoy es una tarjeta "Tendencias" con un botón por analito, que solo aparece si ya hay valores. NutriSmart tiene una analítica completa por analito.

## 1. Una sola carga

"Registrar laboratorio" es un modal en dos pasos: **Archivo → Revisión**.

- Al subir un PDF con texto o un CSV, se lee con IA automáticamente y pasa a revisión con los valores prellenados, marcados "leído del archivo".
- El aviso dice: "Se leyeron N valores del PDF. Revíselos contra el informe antes de guardar".
- Si es una imagen, se avisa que se captura a mano.
- Nada se guarda sin revisión.

## 2. Estudios ya registrados

En un estudio con PDF adjunto y sin valores (como el de Cleo), "Leer el informe con IA" lee **el archivo ya adjunto**, sin pedirlo de nuevo. "Subir otro informe" queda solo como opción secundaria.

## 3. Resultados descriptivos

El catálogo de analitos admite tres tipos de resultado:
- **Numérico**: unidad y rango de referencia.
- **Cualitativo**: opciones como positivo/negativo o presencia/ausencia, con su valor normal.
- **Texto libre**.

Siembra los estudios veterinarios descriptivos habituales: cultivos, antibiograma, citologías, raspados, KOH, tinciones, urianálisis (sedimento), coprológico y tricograma.

## 4. Lo que no calza se resuelve en el mismo modal

Cada resultado no reconocido tiene tres acciones:
- **"Agregar al catálogo"**: formulario corto con el nombre propuesto por la IA, el tipo de resultado, la unidad o las opciones, y el grupo. Pueden usarlo el médico o el administrador. Al guardarlo, el valor se carga en esa misma fila.
- **"Asociar a un analito existente"**: la IA sugiere el más parecido. El sinónimo se guarda para que la próxima lectura lo reconozca.
- **"Guardar como nota del estudio"**.

"Confirmar los valores" se habilita siempre que haya algo que guardar, sea numérico, cualitativo o texto.

## 5. Tipo de estudio

Si la IA detecta que el contenido no corresponde al tipo registrado (por ejemplo, un estudio "Hemograma" cuyo informe es micología y citología de piel), lo avisa y propone corregir el tipo.

## 6. Interpretación por estudio

En la lista de estudios, cada estudio con resultados muestra su panel **"Interpretar con IA"** a la vista, o "Volver a interpretar" si ya existe.
- La interpretación queda marcada "Sin revisar · generada por IA".
- Considera los resultados cualitativos y de texto, no solo los numéricos.
- La explicación para el dueño sale de la interpretación ya revisada.

## 7. Analítica por analito, igual a NutriSmart

Debe existir dentro de Laboratorio una vista **"Analítica"** junto a la de **"Estudios"**. La vista Estudios muestra lo que trajo cada informe; la vista Analítica muestra cómo ha ido cada analito en el tiempo. Reemplaza la tarjeta actual de botones "Tendencias".

**Encabezado.** Un aviso arriba de todo con "N analitos fuera de rango". Al hacer clic, salta al primero.

**Pestañas por grupo.** Todos, Hematología, Bioquímica, Electrolitos, Endocrino, Urianálisis, Coprológico, etc., con scroll horizontal en móvil.

**Tabla**, una fila por analito catalogado:

| Columna | Contenido |
|---|---|
| Analito | Nombre y código |
| Último valor | Valor con unidad, o el texto si es cualitativo |
| Referencia | "70 – 100 mg/dL", "≤ 200", "≥ 40" o "—" |
| Estado | NORMAL / ALTERADO / SIN REF., en palabras además del color |
| Variación | % contra la medición anterior. Se marca en rojo solo si el cambio **aleja** el valor del rango, no por subir o bajar |
| Tendencia | Sparkline |
| Fecha | Fecha de la última medición |

**Modal del analito**, al hacer clic en la fila:
- KPIs: último valor, referencia, estado, variación y número de mediciones.
- Gráfica de la serie completa contra la **banda de referencia**. La banda siempre entra en el encuadre. Cada punto lleva su fecha y su estado, con tooltip, y enlace al estudio de origen.
- Tabla del historial.
- Los cualitativos no llevan gráfica: llevan una línea de tiempo con lo que dijo cada estudio.

**Reglas:**
- Las series se arman por **código de catálogo**, nunca por nombre libre. Los no catalogados siguen visibles en el detalle de su estudio.
- Rango de referencia **por especie** (perro, gato y otras): si el catálogo tiene rango específico, se usa ese.
- Los colores son los clínicos del sistema (normal, crítico, neutro), los mismos que en la tabla de estudios y el expediente.
- Reutiliza `tendenciaDeAnalito` y `analitosConHistoria`. Amplía el endpoint para devolver todos los analitos con su serie en una sola llamada, incluidos los cualitativos (`valor_texto`).
- Usa los componentes de gráfica existentes (`ui/charts/ChartTendencia`, `Sparkline`) y la paleta del sistema.

## Cierre

- Reutiliza los endpoints existentes. Si hacen falta cambios de base de datos para los tipos de resultado, los sinónimos o el rango por especie, que sean migraciones aditivas.
- Siembra en el demo un paciente con al menos 4 estudios en 2 años, con valores numéricos dentro y fuera de rango y algún cualitativo, para verificar la analítica.
- **Pruebas:**
  - lectura del archivo ya adjunto;
  - alta de analito desde el modal;
  - sinónimo reconocido en la segunda lectura;
  - guardado de un resultado cualitativo;
  - serie por código con rango por especie;
  - cálculo de estado y variación ("empeora" solo si se aleja del rango).
- Actualiza `docs/ayuda/laboratorio-lectura-y-analisis.md`.
