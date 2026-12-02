# Vetline Clinic — 21 · Migración desde Digital Vet, etapa 1: clientes, pacientes y catálogo de servicios

> **Decisión del 2 de diciembre: los datos reales se cargan una sola vez, directamente en la nube, después del deploy (23).** En local solo se construye el guion y se prueba con archivos sintéticos; no se cargan los archivos reales de Medicavet en local. El ensayo en vacío y la aplicación con los archivos reales se hacen en el ambiente de producción, con la confirmación de Miguel.

> Prompt para Claude Code. Repo: `vetplatform`. Lee antes `docs/prompts/vetline-clinic-00-guia-rectora.md` y `docs/prompts/vetline-clinic-00b-pilares-de-crecimiento.md` (sección 5, requisitos previos).
> **Datos reales de clientes de Medicavet.** Las reglas de privacidad y de "ningún envío" de este prompt no son opcionales.
> Va **después del despliegue de hoy y antes del 07e**. Se construye y prueba en local con datos sintéticos; los datos reales se cargan solo en la nube, después del deploy.

## Por qué existe

Medicavet usa Digital Vet desde hace años. Sin ese historial, el CRM, la fidelización, la estacionalidad y el asesor arrancan "sin historial suficiente". Esta etapa carga lo que ya tenemos exportado: **clientes, pacientes y el catálogo de servicios**. El historial (visitas, ventas con fecha, vacunas) llega en la etapa 2, cuando estén los reportes detallados.

## 0. Archivos de origen

- Carpeta **fuera del repositorio**: `C:\ai-vet\migracion-digitalvet\`. Contiene:
  - `Clientes.xls` — 463 clientes, 21 columnas.
  - `pacientes.xls` — 526 pacientes, 23 columnas.
  - `ventasxservicio.xls` — 197 servicios con cantidad, subtotal, IVA y total acumulados (sin fechas ni clientes).
  - `Clientes.xlsx` — **lista completa de clientes** (unos 2 839), copiada de la grilla paginada de mantenimiento de clientes: Excel verdadero, con la fila de encabezados **repetida en cada página** (descártalas) y columnas Id, No. Expediente, Identificación, Nombre, Tel Dom., Tel Cel., Email, Tipo Cliente, Tipo Referencia, Compañía (más tres columnas de botones vacías). Es la **fuente principal de clientes**: incluye a los 463 del reporte `Clientes.xls`, que aporta además apellidos separados, género, fechas y dirección para esos 463 (se combinan por `Id`). La columna Compañía distingue "VEL ALFA S.A" (2 376) de "VEL ALFA S.A HISTORICO" (463); se guarda como dato de origen hasta que Medicavet confirme qué significa. "Televisión" en Tipo Referencia (1 368) sí se carga como fuente de referencia.
- **Formato:** aunque la extensión es `.xls`, son tablas HTML de una grilla ASP.NET (`MainContent_grid_datos`). Se leen como HTML; los acentos vienen como entidades (`&#243;`) y hay que decodificarlos. No se abren ni se guardan con Excel (Excel altera ceros a la izquierda y fechas).
- Fechas en formato día/mes/año.
- **Nunca** se copian estos archivos al repositorio ni a la bitácora. Agrega a `.gitignore` cualquier carpeta local de trabajo de la migración. Logs, informes y bitácora **sin datos personales**: solo conteos, Ids de origen y descripciones de problemas.

## 1. Seguridad antes de cargar: ningún envío a clientes reales

Al cargar clientes y mascotas reales, los trabajos automáticos podrían escribirles: cumpleaños de la mascota, recordatorios, bienvenida a "clientes nuevos", oportunidades del CRM. **Eso no puede pasar.**

- El tenant de destino tiene una marca de **migración en curso** que **desactiva todo envío** (correo, WhatsApp asistido, push) y todo trabajo nocturno que genere mensajes u oportunidades, hasta que la dirección lo active explícitamente desde Administración (con una confirmación que diga cuántos clientes podrían recibir mensajes).
- Los registros importados quedan marcados con su origen (`origen_sistema = 'digital_vet'`, `origen_id`) y la fecha de importación. Un cliente importado **no** cuenta como "cliente nuevo" para la bienvenida del 15a; su antigüedad es su fecha de ingreso en Digital Vet.
- **Consentimiento:** Digital Vet no trae consentimientos. Los importados quedan con consentimiento promocional **desconocido** (no reciben promociones hasta confirmarlo) y con los mensajes de servicio permitidos solo cuando la dirección active los envíos.
- Prueba automática: con la marca de migración activa, correr todos los trabajos nocturnos no crea ninguna notificación ni oportunidad para el tenant.

## 2. Tenant de destino

- En **local**: un tenant **Medicavet** (créalo por los flujos del producto si no existe), separado de los tenants de prueba.
- En **AWS**: el tenant de Medicavet que corresponda (si no existe, se crea con el alta normal). El guion recibe el tenant como parámetro y se niega a correr sobre un tenant de demostración o de QA.

## 3. Proceso: tablas intermedias, ensayo, aplicación

1. **Lectura a tablas intermedias** (`mig_dv_clientes`, `mig_dv_pacientes`, `mig_dv_servicios`) con el lote, la fila original completa (JSON), un hash de la fila y la fecha de lectura.
2. **Normalización y validación**, con un **informe de calidad** (sin datos personales).
3. **Ensayo en vacío** (`--dry-run`): calcula todo lo que haría y entrega el informe sin escribir en las tablas reales.
4. **Aplicación**: escribe en las tablas reales por las entradas únicas del sistema (los mismos servicios que usa la interfaz para crear clientes y pacientes, con `registrarInteraccion` para el evento "Importado desde Digital Vet").
5. **Reejecución segura:** correr dos veces no duplica nada. La clave es (`origen_sistema`, `origen_id`). Una fila cuyo hash cambió actualiza solo los campos que vienen del origen y que nadie editó en Vetline; si alguien los editó, se reporta el conflicto y no se pisa.
6. **Validación por totales** contra el origen (sección 7).

## 4. Clientes

| Origen | Destino y regla |
|---|---|
| `Id` | `origen_id` |
| `Identificación` | Identificación; tipo según largo de los dígitos: 9 → cédula física, 10 → cédula jurídica, 11 o 12 → DIMEX o NITE; cualquier otro largo (7, 8…) → se carga y se marca "identificación por revisar" en Calidad de datos |
| `Nombre`, `Apellido1`, `Apellido2`, `nombrecompleto` | Nombre y apellidos; `nombrecompleto` solo como respaldo si faltan las partes |
| `Género` | Género (vacío si no viene) |
| `Email` | Correo en minúsculas, validado |
| `telcel`, `teltrab`, `teldom` | Teléfonos normalizados a E.164 con +506 cuando tienen 8 dígitos; el celular es el principal y el de WhatsApp; los demás, secundarios |
| `Fecha Ingreso` | Cliente desde |
| `Fecha Nacimiento` | Fecha de nacimiento del cliente |
| `Provincia`, `Cantón`, `Distrito`, `Dirección` | Dirección; "NO REGISTRA" → vacío |
| `Tipo Referencia` | Fuente de referencia solo si no es "Otros" (casi todos dicen "Otros", que no aporta) |
| `Tipo Cliente`, `sucursal`, `Observaciones` | `Observaciones` a notas del cliente si trae algo; los otros se guardan solo en la fila original |

**Duplicados** (ya detectados: 8 identificaciones repetidas en 16 filas, 7 correos repetidos):
- Se **unifican automáticamente** solo cuando coinciden identificación **y** nombre normalizado.
- El resto va a **Calidad de datos › Posibles duplicados** con su origen, para resolver a mano con la herramienta de unificación del anexo B (que conserva los Ids de origen de los dos registros).

## 5. Pacientes

**Unión con el dueño:** este reporte no trae el Id del cliente, solo `nombre dueño`. Se une por **nombre normalizado** (sin tildes, minúsculas, espacios simples) contra el nombre completo del cliente:
- coincide con un solo cliente → se une (en la prueba previa: 514 de 526);
- coincide con más de uno → queda en una cola **"Pacientes por asignar dueño"** en Calidad de datos, con los candidatos, para resolver a mano (en la prueba previa: 12, por clientes duplicados);
- no coincide con ninguno → misma cola (en la prueba previa: 0).

| Origen | Destino y regla |
|---|---|
| `expediente` | `origen_id` y número de expediente: se conserva el número de Digital Vet si no choca con uno existente en el tenant; si choca, se asigna uno nuevo y el original queda visible como "expediente anterior" |
| `nombre mascota`, `Especie`, `Raza`, `Sexo`, `Fecha Nacimiento`, `Castrado` | Ficha del paciente. Raza: se mapea al catálogo de razas de Vetline (que alimenta las predisposiciones raciales); "SRD" → mestizo; una raza sin equivalente se guarda como texto y se lista en el informe |
| `Manto`, `Pelaje`, `Altura` | Color, tipo de pelaje y tamaño (pequeño, mediano, grande, gigante) |
| `Microchip` | Solo indica si tiene (sí/no/ND); no trae número |
| `caracter`, `habitad`, `pedigri` | Ficha (ND → vacío) |
| `alimentacion mascota`, `detalle alimentacion` | Tipo y detalle de alimentación (lo usarán la recompra y el CRM) |
| `patologia permanente`, `tratamientospermanentes` | Antecedentes del expediente, marcados "importado de Digital Vet" |
| `caracteristicas especiales`, `no partos` | Observaciones de la ficha |
| `estado mascota`, `motivo baja` | "FALLECIDO" → paciente fallecido, con el motivo de baja si viene y fecha de fallecimiento desconocida; se aplica el protocolo de fallecimiento **sin** mensaje de condolencia. Vacío → activo |

## 6. Catálogo de servicios

Desde `ventasxservicio.xls` (la última fila es el total y se descarta):
- Un servicio por fila, con el nombre de origen.
- **Precio de referencia** = `Sub Total` ÷ `Cantidad`, redondeado a la unidad, marcado **"precio por revisar"** (es un promedio del período, puede incluir descuentos).
- **Tarifa de IVA** según `% impuesto` (4 % o 13 %).
- Sin código CABYS (no viene): se marca y aparece en Calidad de datos.
- Si ya existe en el catálogo un servicio con el mismo nombre normalizado, **no se pisa**: se reporta para revisión.
- Los totales de venta del archivo (₡77,8 millones en el período, 3 195 unidades) se guardan como **referencia de validación** para la etapa 2; no se cargan como ventas.

## 7. Informe de la migración

`docs/migracion/digital-vet-etapa1-informe.md` (sin datos personales), generado por el guion en el ensayo y en la aplicación:

- filas leídas por archivo, cargadas, actualizadas, omitidas y por qué;
- clientes: con celular, con correo, sin ningún contacto, identificaciones por revisar, duplicados unificados y enviados a revisión;
- pacientes: unidos a su dueño, por asignar, fallecidos, razas sin mapear (lista de valores), especies;
- servicios: cargados, ya existentes, sin CABYS;
- **validación por totales:** clientes y pacientes cargados = filas de origen menos omitidos justificados; pacientes por especie y por estado iguales al origen; clientes por provincia iguales al origen;
- **señal de reportes incompletos:** rango de Ids de clientes (1383 a 2859) y de expedientes (801 a 2169) contra la cantidad de filas, para confirmar con Medicavet si los reportes tenían filtros.

## 8. Pantallas

- **Calidad de datos** suma las colas de la migración: identificaciones por revisar, posibles duplicados (con origen), pacientes por asignar dueño (con candidatos y botón para asignar), servicios sin CABYS y precios por revisar.
- En la ficha del cliente y del paciente, una marca discreta "Importado de Digital Vet" con la fecha.
- Administración: estado de la migración (lotes, fecha, informe) y el interruptor para **activar los envíos** del tenant, con la confirmación de la sección 1.

## 9. Ejecución

Guion `backend/scripts/migracion/digital-vet-etapa1.ts` con parámetros `--carpeta`, `--tenant`, `--dry-run` y `--aplicar`. Guía en `docs/migracion/digital-vet.md`, con cada comando etiquetado (**PowerShell (local Windows)** o **Servidor (SSH)**), incluido cómo copiar los archivos de forma segura al servidor de AWS para correrlo allá y cómo borrarlos del servidor después.

## Verificación y entrega

- Tests con archivos de ejemplo **sintéticos** (nunca los reales en el repo): lectura del HTML con entidades, normalización de teléfonos e identificaciones, unión por nombre (único, ambiguo, ninguno), reejecución sin duplicados, conflicto con un campo editado en Vetline, fallecido sin condolencia, y la prueba de "ningún envío" con la marca de migración.
- Ensayo en vacío en el ambiente de producción, después del deploy, sobre los archivos reales; el informe en la bitácora (conteos, sin datos personales).
- Aplicación en producción solo con la confirmación de Miguel, y revisión en la interfaz.
- Nada a producción sin mi confirmación; nada a `main` sin revisión.
