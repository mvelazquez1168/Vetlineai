# Vetline Clinic — 21b · Migración desde Digital Vet, etapa 2: historial

> **Decisión del 2 de diciembre: los datos reales se cargan una sola vez, directamente en la nube, después del deploy (23).** En local solo se construye el guion y se prueba con archivos sintéticos; no se cargan los archivos reales de Medicavet en local. El ensayo en vacío y la aplicación con los archivos reales se hacen en el ambiente de producción, con la confirmación de Miguel.

> Va después del 21 (etapa 1: clientes, pacientes y catálogo). Forma parte del arranque de Medicavet: piloto el 9 de diciembre, arranque el 16. Aplica **todas** las reglas del 21: datos reales fuera del repo, marca de migración en curso con todo envío apagado, tablas intermedias, ensayo en vacío, reejecución segura e informe sin datos personales.

## Por qué existe

Sin historial, el expediente arranca vacío, los recordatorios de vacuna y desparasitación no tienen fechas, el carné sale en blanco, y el CRM, la estacionalidad y la salud del negocio (16c) no tienen con qué trabajar.

## 0. Archivos de origen

Carpeta fuera del repo: `C:\AI-VET\importaciones\`.

- `ventas-medicavet-digitalvet.xlsx`, hoja Detalle: 49 005 líneas de venta, de feb 2020 a nov 2026, con documento, fecha, cliente, ítem, cantidad, precio, costo e IVA. Las fuentes originales están en `digitalvet-ventas/`.
- `expedientes-medicavet-digitalvet.xlsx`: 4 522 consultas de 1 275 pacientes, de 2020 a 2026 (reporte «Consulta diaria con seguimiento»). Las fuentes están en `digitalvet-expedientes/`.
- Digital Vet no tiene un registro estructurado de vacunas y desparasitaciones: se reconstruyen con el cruce de la sección 3.

## 1. Visitas históricas

Cada consulta importada queda como **atención histórica** del paciente:
- fecha, médico (por nombre, mapeado a su usuario; los que no tengan usuario quedan como «Médico de Digital Vet: nombre»), motivo, diagnóstico y notas y seguimiento tal como vengan;
- **solo lectura**, con la marca «Importado de Digital Vet»;
- se ve en la línea de tiempo del expediente;
- no dispara seguimientos, encuestas ni avisos.

## 2. Ventas históricas

Cada línea es una **venta importada** a nombre del cliente, con fecha, documento, ítem (ligado al producto o servicio del catálogo cuando coincide; si no, como texto con su categoría), cantidad, montos e IVA.

- **No mueve inventario, no pasa por caja y no genera comprobantes.**
- Alimenta el CRM (vista 360, valor del cliente, última visita), el análisis, la estacionalidad y la salud del negocio.
- Las ventas de contado sin cliente se cargan sin cliente y cuentan en los totales.
- **Validación por totales:** la suma por mes y por año tiene que coincidir con las hojas «Totales por mes» y «Totales por año» del archivo.

## 3. Vacunas y desparasitaciones: cruce de ventas y expedientes

Digital Vet no las guarda de forma estructurada, pero hay dos fuentes que se complementan:

| Fuente | Qué aporta | Qué le falta |
|---|---|---|
| Ventas (3 812 líneas de vacuna y 3 255 de desparasitante, 2020–2026) | Qué producto y en qué fecha, de forma estructurada | A qué mascota: la venta es del cliente |
| Expedientes (unas 1 465 consultas mencionan vacunas y unas 1 032 desparasitación) | A qué mascota y en qué fecha | Es texto libre; a veces dice «Pendiente: Vac Rabia», que no es una aplicación |

**Cruce:**
1. **Ítems de vacuna y desparasitante:** lista armada desde el catálogo y las ventas (ej.: «1035 VACUNA MULTIPLE», «1036 VACUNA RABIA», «VACUNA ANUAL CANINA (MULTIPLE + RABIA)» = dos aplicaciones, «1040 VACUNA TOS BORDETELLA», Bravecto, Nexgard, Drontal, Ovistop…). Cada ítem queda mapeado a su tipo de vacuna o desparasitación y a su esquema de vencimiento. La clínica valida la lista antes de aplicar.
2. **Extracción del texto del expediente** (motivo, plan de tratamiento, recomendaciones, seguimiento, notas):
   - con reglas para lo evidente;
   - con el modelo para el resto, con salida estructurada (tipo, producto si se nombra, aplicada o pendiente);
   - menciones como «pendiente», «próxima», «recomendar» o «refuerzo en» **no** son aplicaciones;
   - el costo de IA de la extracción se mide y se informa.
3. **Cruce por cliente y fecha** (misma fecha o ±1 día):
   - **venta + expediente coinciden:** aplicación confirmada, con la mascota del expediente;
   - **solo venta, y el cliente tiene una sola mascota** de la especie: confirmada;
   - **solo venta, con varias mascotas:** cola «Aplicaciones por asignar», con las candidatas y el texto del expediente de ese día si existe;
   - **solo expediente**, sin venta (cortesía, paquete, producto del cliente): aplicación «probable», a la cola de revisión.
4. **Confianza visible:** cada aplicación queda con su origen (venta, expediente o ambos) y su confianza. Las probables se marcan para **confirmar en la próxima visita**: al hacer check-in, el expediente muestra «Verificar vacunas importadas».
5. **Prioridad de revisión:** solo importa la **última** aplicación de cada tipo por mascota, porque esa fija el próximo vencimiento. La cola se ordena por pacientes activos (atendidos desde junio de 2025, unos 270 con vacunas) y por vencimientos próximos. Lo antiguo ya superado por una aplicación posterior no necesita revisión.

**Regla de arranque:** los vencimientos ya pasados no generan recordatorios. Solo los que venzan después de la fecha de importación, y únicamente cuando la clínica encienda ese correo.

El informe dice cuántas aplicaciones quedaron confirmadas, por asignar y probables, y la estimación del trabajo de revisión para la clínica.

## 3b. Estudios de laboratorio e imágenes

Digital Vet guarda qué estudio se hizo y la conclusión del médico, no los valores numéricos.

| Fuente | Qué aporta |
|---|---|
| Ventas (unas 3 114 líneas de estudios) | Tipo de estudio exacto, fecha y laboratorio. Ej.: «Hemograma Completo», «ULTRASONIDO VETERINARIA», «Perfil Geriátrico + Electrolit», «Albeitar Urianalisis», «Vetlab Perfil Adulto», «TEST PARVO + GIARDIA», «TEST FELV / FIV» |
| Expedientes: campo «Exámenes de laboratorio» (574 consultas de 416 pacientes) y menciones en otros campos (unas 515) | La mascota y la interpretación del médico en texto. Ej.: «Hemograma: hemoconcentración, monocitopenia · Bioquímicas: hipofosfatemia leve». Solo unas 11 traen valores con unidades |

**Lo que tiene que quedar:**
- **Historial de estudios por mascota:** tipo, fecha, laboratorio (Albeitar, Vetlab, propio o «colega») y la conclusión del médico tal como la escribió. Se cruza por cliente y fecha con el mismo método de la sección 3 (confirmado, por asignar o probable).
- Los estudios importados se ven en la pestaña de laboratorio del expediente, con la marca «Importado de Digital Vet, sin valores».
- **No se inventan valores.** Las pocas consultas que traen valores con unidades se cargan como valores solo si la extracción es inequívoca; si no, quedan en el texto.
- Las gráficas de evolución de analitos empiezan con los estudios nuevos.
- **Carga opcional de PDF históricos:** para pacientes con seguimiento, la clínica puede subir después los PDF de laboratorio que conserve, y la lectura de laboratorio de Vetline extrae los valores con su fecha original. Se deja documentado en la ayuda; no es parte de la migración automática.

## 3c. Prescripciones y tratamientos

| Fuente | Qué aporta |
|---|---|
| Expedientes: «Plan de tratamiento» (2 503 consultas) y «Recomendaciones» (911) | El tratamiento en texto. Unas 466 traen medicamento, dosis, frecuencia y duración completos. Ej.: «Amoxipets 250 mg: 1/2 tab cada 12 horas por 7 días» |
| Ventas (unas 10 590 líneas de medicamentos) | Producto exacto, cantidad y fecha. Distingue inyectables aplicados en la clínica de lo que se lleva a casa |
| Expedientes: «Patología permanente» (26 pacientes) | Condiciones crónicas |

**Lo que tiene que quedar:**
- **El plan de tratamiento y las recomendaciones de cada consulta, tal cual,** dentro de la atención histórica (sección 1). Es lo más valioso para el médico y no se interpreta.
- **Recetas históricas estructuradas,** extraídas con reglas y el modelo con salida estructurada: medicamento, concentración, dosis, vía, frecuencia, duración. Solo cuando la consulta lo trae claro; si no, queda en el texto.
  - Cada medicamento se intenta ligar al producto del catálogo y se confirma con la venta del mismo día cuando existe.
  - Marcadas «Histórica, importada»: **nunca activas**, no generan recordatorios de dosis ni aparecen como tratamiento en curso.
- **Medicamentos aplicados en la clínica:** las ventas de inyectables y aplicaciones (meloxicam inyectable, amoxicilina LA, Cerenia, lidocaína…) quedan como aplicaciones históricas en la atención de ese día.
- **Antecedentes:** el expediente muestra un resumen por mascota de antiinflamatorios, antibióticos y corticoides recibidos, con la fecha del último.
- **Patologías permanentes** a las alertas del expediente (la franja de alertas del 07), marcadas como importadas para que el médico las confirme en la próxima visita.
- **Medicamentos controlados:** lo histórico (metadona y otros) queda solo como antecedente. El registro legal del 19 empieza con lo que se registre en Vetline y no se alimenta de la migración.
- El costo de IA de la extracción se mide y se informa, junto con el de la sección 3.

## 4. Informe y pantallas

- **Informe** en `docs/migracion/digital-vet-etapa2-informe.md`, sin datos personales:
  - consultas cargadas por año;
  - médicos mapeados y no mapeados;
  - ventas por mes contra el origen;
  - aplicaciones derivadas y por asignar;
  - estudios importados por tipo, confirmados y por asignar;
  - planes de tratamiento cargados, recetas estructuradas extraídas y su tasa de ligado al catálogo;
  - patologías permanentes llevadas a alertas;
  - ítems sin ligar al catálogo.
- **Calidad de datos** suma las colas «Aplicaciones por asignar» e «Ítems de venta sin catálogo».

## Verificación

- Tests con archivos sintéticos:
  - consulta histórica de solo lectura;
  - venta importada sin movimiento de inventario ni comprobante;
  - totales por mes;
  - vacuna derivada con una mascota y con varias;
  - vencimiento pasado que no genera recordatorio;
  - estudio importado sin valores inventados;
  - receta histórica que nunca queda activa ni genera recordatorios;
  - controlado histórico fuera del registro legal;
  - reejecución sin duplicados.
- Ensayo en vacío en el ambiente de producción, después del deploy, sobre los archivos reales, con el informe en la bitácora.
- Aplicación en producción solo con la confirmación de Miguel, y revisión en la interfaz.
