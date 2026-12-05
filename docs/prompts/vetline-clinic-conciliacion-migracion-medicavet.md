# Vetline Clinic — Conciliación de la migración de Medicavet (antes del 16 de diciembre)

> **Prioridad alta.** Miguel quiere comprobar que **todo lo que se cargó desde Digital Vet es consistente y
> exacto** antes de encender los avisos a clientes el 16. **Solo lectura sobre producción**: este punto no
> corrige datos; mide, compara y lista. Las correcciones que salgan se deciden con Miguel.

## Fuentes

- **Origen:** los archivos de Digital Vet que se usaron en la migración (los que siguen en
  `C:\AI-VET\importaciones\`, fuera del repo; los del servidor se borraron) y las importaciones diarias
  del GEN-399. Nunca al repo.
- **Destino:** la base de producción de Medicavet, en solo lectura.

## 1. Conciliación por cantidades y totales

Una tabla origen contra destino, con la diferencia y **la explicación de cada diferencia** (descartado
por duplicado, sin dueño, sin especie, fecha inválida, etc.), para:

- clientes, pacientes (por especie y estado), clientes sin mascota y mascotas en la ficha de paso;
- servicios del catálogo;
- **ventas**: cantidad de líneas y **monto total por año y por mes** (y por línea de negocio), que tienen
  que cuadrar al colón con el GEN-399;
- **vacunas y desparasitaciones**: cantidad por año y por tipo, cuántas quedaron ligadas a una mascota y
  cuántas en la cola de asignación;
- **estudios de laboratorio** y **consultas**: cargados, por asignar y no cargados (con su motivo).

Toda diferencia sin explicación es un **hallazgo**.

## 2. Consistencia interna

Lo que no depende del origen y tiene que cumplirse siempre:

- ningún paciente activo sin dueño real salvo los de la ficha de paso (y cuántos son);
- ninguna vacuna o desparasitación con fecha futura o anterior al nacimiento de la mascota;
- ninguna mascota con fecha de nacimiento futura o edad imposible;
- ningún cliente con identificación duplicada sin marcar como posible duplicado;
- teléfonos y correos con formato inválido (cuántos), y clientes sin ningún medio de contacto;
- preventivos vigentes (`preventivos_vigentes`) coherentes con las aplicaciones: una por serie, la última;
- los números de expediente idénticos a los de Digital Vet.

## 3. Muestra para revisar a mano con la clínica

Una **muestra aleatoria de 30 pacientes** (estratificada: perros y gatos, con y sin vacunas recientes,
clientes con varias mascotas), con, para cada uno, **lo que dice Digital Vet y lo que dice Vetline** lado a
lado: dueño, datos de la mascota, última visita, vacunas y desparasitaciones con fechas, y ventas del
último año. En Excel, con una columna «coincide sí/no» y otra de observaciones, para que la hija de
Miguel la revise contra Digital Vet.

## 4. Lo que importa para el 16

Una sección aparte: de los dueños que recibirían recordatorio el primer día, **cuántos tienen algún
hallazgo** (vacuna mal ligada, mascota fallecida sin marcar, correo inválido) y la lista para revisar
antes de encender.

## Entrega

`docs/reportes/conciliacion-migracion-medicavet-<fecha>.md` (sin datos personales en el repo: la muestra
y las listas con nombres van en Excel **fuera del repo**, en `C:\AI-VET\importaciones\conciliacion\`), con
un resumen de una página para Miguel: qué cuadra, qué no, y qué hay que decidir. Commit del informe y de
los guiones de conciliación (sin datos). **Detente.**
