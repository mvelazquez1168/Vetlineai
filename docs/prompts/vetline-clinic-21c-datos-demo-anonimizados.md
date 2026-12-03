# Vetline Clinic 21c — Clínica de demo con datos de Medicavet anonimizados

> **Prioridad:** va después del 22 (importación diaria de ventas). No interrumpe el camino al piloto del 9 ni al arranque del 16.
> **Depende de:** 21 y 21b terminados y probados (los guiones `digital-vet-etapa1.ts` y de la etapa 2 con `--carpeta`, `--tenant`, `--dry-run` y `--aplicar`).

## Objetivo

Que exista una **clínica de demo** con datos creíbles (historias clínicas, patrones de venta, retención y estacionalidad reales de Medicavet) **sin ningún dato personal** de los clientes de Medicavet, para mostrar Vetline Clinic a terceros.

La demo se carga con **los mismos guiones del 21 y el 21b**, sin un importador nuevo: se anonimiza en origen, sobre copias de las exportaciones de Digital Vet, en el mismo formato.

## 1. Guion de anonimización

Que exista `backend/scripts/migracion/anonimizar-digital-vet.ts`, con estos parámetros:

- `--origen`: carpeta con las exportaciones originales (`C:\AI-VET\importaciones\` en la máquina de Miguel o la carpeta temporal en el servidor).
- `--destino`: carpeta nueva para las copias anonimizadas (por ejemplo, `C:\AI-VET\importaciones\demo\`). No puede ser la misma carpeta que `--origen`.
- `--factor-montos`: factor para los montos de venta. Por defecto, `1.15`.
- `--desplazar-meses`: opcional, corre todas las fechas N meses. Por defecto, `0`.
- `--semilla`: semilla del generador, para que dos corridas con la misma semilla den el mismo resultado.

El guion escribe los archivos de salida **en el mismo formato y con los mismos nombres de columnas** que los originales (HTML/XLS de Digital Vet), de modo que los lectores del 21 y el 21b los acepten sin cambios.

## 2. Reglas de anonimización

Mapeo **consistente**: la misma persona o el mismo dato original produce siempre el mismo valor ficticio en todos los archivos, para que se mantengan las relaciones entre clientes, mascotas, consultas y ventas.

| Dato | Tratamiento |
|---|---|
| Nombre y apellidos del dueño | Reemplazo por un nombre ficticio costarricense verosímil, de una lista generada; consistente por cliente |
| Cédula o identificación | Número ficticio con formato válido según el tipo (física, jurídica, DIMEX), que no coincida con el original. No sirve cambiar un dígito |
| Teléfonos | Número ficticio de 8 dígitos con prefijo válido de Costa Rica; consistente por cliente |
| Correo | `cliente.<n>@demo.vetlineai.com` |
| Dirección | Provincia y cantón se conservan; el resto se reemplaza por una dirección genérica |
| Texto libre de expedientes (motivo, anamnesis, plan, notas) | Se buscan y reemplazan los nombres de dueños conocidos, teléfonos, correos, cédulas y direcciones que aparezcan en el texto. Lo demás queda igual |
| Nombre de la mascota, especie, raza, sexo, edad, peso | Sin cambios |
| Diagnósticos, tratamientos, vacunas, desparasitaciones, laboratorio, prescripciones | Sin cambios |
| Montos de venta (precio, descuento, impuesto, total) | Multiplicados por `--factor-montos` y redondeados a colones, de forma que cada línea siga cuadrando (precio × cantidad − descuento + impuesto = total) y que las hojas de totales por mes y por año coincidan con la suma de las líneas |
| Cantidades vendidas | Sin cambios |
| Fechas | Desplazadas `--desplazar-meses` si se indica; si no, sin cambios |
| Nombres del personal de la clínica (médicos, recepción) | Reemplazo por nombres ficticios consistentes |
| Nombre de la clínica | Reemplazo por «Clínica Demo Vetline» o el valor que se configure |

## 3. Seguridad

- La tabla de correspondencias (original → ficticio) **solo vive en memoria** durante la corrida. No se escribe en disco, en logs ni en la base.
- Los archivos originales y los anonimizados **nunca** van al repositorio. Agrega `importaciones/` y `demo/` a `.gitignore` si hace falta.
- Si se corre en el servidor, los archivos originales copiados para la corrida se borran al terminar. Los anonimizados también, una vez cargados.
- **Verificación automática al final:** el guion busca en los archivos de salida todas las cédulas, teléfonos, correos y nombres completos de dueños del origen. Si encuentra alguno, falla, no deja los archivos de salida y reporta cuántas coincidencias hubo y en qué archivo y columna, sin mostrar el dato.

## 4. Clínica de demo y carga

- Que exista en producción la clínica **Clínica Demo Vetline**, separada de Medicavet y de las tres clínicas de prueba, con los mismos módulos que Medicavet.
- Correos apagados para esa clínica de forma permanente: ningún aviso, recordatorio ni campaña puede salir a direcciones `@demo.vetlineai.com` ni a ninguna otra.
- Hacienda bloqueada en duro para esa clínica, igual que en Medicavet.
- Carga: primero `--dry-run` y después `--aplicar` con los guiones del 21 y el 21b, apuntando a `--carpeta <destino>` y `--tenant <id de la demo>`.
- Usuarios de demo: un administrador y un médico con correos `@demo.vetlineai.com`, contraseña temporal con cambio obligatorio, mostrada solo en la terminal.

## 5. Pruebas

- Tests con archivos sintéticos: consistencia del mapeo entre archivos; formato válido de cédulas y teléfonos generados; reemplazo en texto libre; cuadre de líneas y totales después del factor; desplazamiento de fechas; falla de la verificación cuando se inyecta un dato original en la salida.
- Prueba de punta a punta con los sintéticos: anonimizar, cargar en una clínica de prueba local y comparar conteos con el origen.

## 6. Informe

- Conteos por archivo (filas leídas y escritas), factor aplicado, meses desplazados y resultado de la verificación automática.
- Conteos cargados en la clínica de demo por tipo, igual que en la carga real.
- Cinco pacientes de muestra de la demo para que Miguel los revise en pantalla.
- Sin datos personales en el informe ni en la bitácora.

Si algo no cuadra, detente solo en esta tarea, anótalo en el informe y sigue con la siguiente de la cola. No te quedes esperando respuesta.
