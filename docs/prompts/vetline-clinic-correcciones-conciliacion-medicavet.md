# Vetline Clinic — Correcciones de la conciliación de Medicavet (antes del 16 de diciembre)

> **Aprobado por Miguel (5 dic).** Corrige los hallazgos 1 a 5 de
> `docs/reportes/conciliacion-migracion-medicavet-*.md` (punto 28). **Es un cambio de datos reales en
> producción**, solo en Medicavet. Reglas para todas las partes:
>
> - **Respaldo verificado** de producción antes de aplicar nada.
> - Cada parte: primero **simulación** (`--dry-run`) con el resumen de antes y después; después aplicar.
> - **No pisar lo editado en Vetline**: si un dato fue modificado por una persona después de la
>   importación, se conserva y se lista como conflicto, igual que hace la migración.
> - **Ningún correo ni aviso sale** por estas correcciones.
> - Datos personales solo en Excel **fuera del repo** (`C:\AI-VET\importaciones\conciliacion\`).
>
> **Orden:** A y B primero (afectan los recordatorios del 16), después C y D.

## A. Recargar los teléfonos (hallazgo 5) — PRIORIDAD

Se perdieron 1 518 teléfonos y 607 clientes quedaron sin ningún medio de contacto. Encuentra **por qué
se perdieron** (el lector, el formato, la normalización), corrige el lector para que no vuelva a pasar
en una reimportación y **recarga los teléfonos desde `Clientes.xlsx`** para los clientes que hoy no los
tienen. Al final: cuántos se recuperaron, cuántos clientes siguen sin contacto y cuántos quedaron en
«Teléfonos que no se entendieron».

## B. Los 970 correos de más (hallazgo 4) — PRIORIDAD

Averigua **de dónde salió cada correo** que no está en `Clientes.xlsx` (otro archivo, las ventas, la
etapa 2, una combinación de duplicados, un error de columna). Según lo que encuentres:

- si vienen de una fuente legítima de Digital Vet, déjalos y dilo;
- si no se puede confirmar su origen, **márcalos «por verificar»** para que **no reciban recordatorios
  automáticos** hasta que recepción los confirme, y que aparezcan en una cola de Calidad de datos para
  confirmarlos con el cliente;
- **no borres ninguno.**

En el informe: el origen de los 970, cuántos quedaron por verificar y cuántos dueños del primer día de
recordatorios cambian por esto.

## C. Recargar las ventas con la clave correcta y con los descuentos (hallazgos 1 y 2)

- La cuenta importada tiene que identificarse por **tipo de documento + año + número** (o lo que
  identifique un documento de forma única en Digital Vet), no solo por el número. Recarga las ventas
  **importadas** (las de la migración y las de la importación diaria del GEN-399) con esa clave, de
  modo que cada documento quede en su propia cuenta.
- **Importa los descuentos** de cada línea, para que la venta neta cuadre con Digital Vet.
- Las ventas registradas a mano en Vetline, si hay, no se tocan.
- **No dupliques las vacunas ni las desparasitaciones** que salieron de esas líneas de venta: conserva
  su vínculo con el paciente.
- Recalcula todo lo que deriva de las ventas (estacionalidad, series, análisis, retención, ticket).
- La importación diaria tiene que usar la misma clave y los descuentos desde ahora.
- Comprobación: **venta neta por año y por mes que cuadre con el GEN-399**, y cantidad de cuentas antes
  y después.

## D. Deducir la especie cuando haya evidencia clara (hallazgo 3)

782 mascotas no tienen especie, raza, sexo ni edad. Deduce **solo la especie**, y solo con evidencia
inequívoca de su historia: vacunas o desparasitantes exclusivos de una especie (por ejemplo, triple
felina o leucemia felina → felino; parvovirus o moquillo canino → canino), servicios exclusivos
(grooming de perro), o la raza si existe. Si la evidencia se contradice o no alcanza, no se deduce.

- Lo deducido queda marcado **«especie deducida»** con su motivo, visible en la ficha, y recepción la
  puede confirmar o corregir.
- Lo que no se pudo deducir sigue en **Fichas por completar**, ordenado primero por los dueños que
  recibirían recordatorios en los próximos 30 días.
- En el informe: cuántas se dedujeron por cada regla, cuántas quedan, y cuántos de los 290 dueños del
  primer mes siguen con alguna mascota sin especie.

## E. El criterio de las vacunas (hallazgo 6) — sin código

Digital Vet no tiene registro de vacunas: se derivaron de las líneas de venta. Deja en el informe una
explicación de una página **para la clínica**: qué servicios o productos se tomaron como vacuna o
desparasitación, con ejemplos reales (sin datos personales), y qué quedó fuera, para que la dueña de
Medicavet confirme que el criterio es correcto.

## Entrega

Un informe con lo hecho en cada parte, los números de antes y después, y los conflictos. Vuelve a
correr la conciliación del punto 28 al final y deja la tabla nueva. Commit de los guiones (sin datos),
despliegue si hay cambios de código, y **detente**.
