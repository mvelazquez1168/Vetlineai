# Backlog

Trabajo **decidido y no hecho**, con su fecha límite cuando la tiene. No es la lista de ideas: lo
que entra acá ya está aprobado y solo espera turno.

Los **defectos** van en `DEFECTOS_ABIERTOS.md`, que es otra cosa: ahí está lo que está mal, acá lo
que falta.

---

## ALTA · Antes del 1 de enero de 2027 · El comprobante electrónico ligado a su venta

**Decidido por Miguel el 2026-12-08.** Depende de esto que la facturación de Medicavet arranque
bien en enero.

### El problema

Hoy **`fact_comprobantes` no tiene ninguna columna que lo ligue a `vta_cuentas`** —se buscó
`%cuenta%`, `%vta%`, `%sesion%`, `%origen%`: ninguna—. Se verificó mientras se diagnosticaba
**D-022**.

Consecuencias, todas reales a partir de enero:

- **No se puede saber qué ventas están facturadas y cuáles no.** Es la pregunta que una clínica se
  hace el 2 de enero, y la que hace un contador en cada cierre de mes.
- **No se pueden sumar la venta y lo facturado sin contar doble**, porque no hay por dónde unirlas.
  Es justo lo que bloqueó el arreglo de D-022 y obligó a dejar las dos cifras separadas.
- **Una nota de crédito no sabe qué cuenta está corrigiendo.**

### Qué hay que hacer

1. `fact_comprobantes.vta_cuenta_id` (nulo permitido: los comprobantes de enero en adelante lo
   llevan, los importados no tienen a qué apuntar), con su índice.
2. Que el camino que emite un comprobante desde la caja lo escriba **en la misma transacción** que
   lo emite. Un comprobante sin cuenta después de esto es un defecto, no un caso.
3. Una pantalla —o una columna en la lista de cuentas— que diga **facturada / sin facturar**, con
   el consecutivo cuando la hay.
4. La nota de crédito hereda la cuenta del comprobante que corrige.
5. Un verificador: una venta cobrada en enero que no tenga comprobante aparece en «sin facturar», y
   una que lo tenga no aparece dos veces al sumar.

### Lo que NO hay que hacer

Cruzar las dos tablas por fecha y monto para adivinar el par. Con 21 313 cuentas y montos que se
repiten, eso produce pares equivocados que nadie va a poder auditar después.

---

## Pendiente sin fecha · Una persona en varias clínicas con una sola cuenta

Relevamiento, no construcción. Hoy una cuenta pertenece a una sola clínica, y eso ya produjo un
mensaje de error confuso (**D-021**) y bloquea darle a Melany el rol Administrador en dos lugares.

---

## La cola del 8-9 de diciembre, en orden

Pedidos de Miguel que están **aprobados y esperando turno**. El orden es el que acordamos; él lo
puede reordenar en cualquier momento.

| # | Qué | Estado |
|---|---|---|
| 1 | **Una sola fuente de ingresos** — los 7 lugares que leen `fact_comprobantes` pasan a la función de venta de Finanzas (D-022) | **en curso** |
| 2 | Atención cerrada en modo consulta (resumen, PDF, panel en la atención nueva) | sin empezar |
| 3 | Buscar pacientes por propietario (nombre, teléfono, cédula) | sin empezar |
| 4 | Segmento «Sin vacunas desde» en CRM | sin empezar |
| 5 | Selector universal con buscador + verificador (~20 selectores en 15 pantallas) | sin empezar |
| 6 | Chat: administrar grupos y las menciones con el tratamiento | sin empezar |
| 7 | Nombre por partes: el cableado de la UI (Personas, invitación, Mi perfil, «Falta colegiatura») | migraciones hechas, UI sin empezar |
| 8 | Agenda: color por médico, estados, superposiciones, la cita de las 00:36 | sin empezar |
| 9 | Recientes (menú, Ctrl+K, «Atendidos hoy») | sin empezar |
| 10 | Caja: aviso de cambio de día, «Usar los montos calculados», «Cobrado hoy» aparte | sin empezar |
| 11 | Duplicados de propietarios: «No son la misma persona» + criterio estricto + un solo mecanismo | sin empezar |
| 12 | Kárdex del producto: filtros, saldo por línea, orden, costo, exportación, traslados | sin empezar |
| 13 | Mínimos por bodega y sugerencia de reposición en vez de compra | sin empezar |
| 14 | **Listas de precio: elegir ítems y aplicar porcentaje solo a esos** | sin empezar |
| 15 | Reportes básicos: relevamiento, marco común y solo los ★ | sin empezar |
| 16 | Importador de costos y proveedores en la demo (aparte de Medicavet) | sin empezar |

**Decisiones que esperan a Miguel y bloquean trabajo:**

- **La demo de producción tiene 1 308 pacientes y 19 602 ventas de Medicavet** con los dueños
  anonimizados pero los nombres de mascota y la historia clínica reales. Tres salidas propuestas.
- **Cargos fugados**: qué regla usar para que un cargo cobrado por la importación no cuente como
  fuga («interruptor por clínica» o «heurística por paciente y día»).
- **CORIVET** y **VIRBAC**: dos pares de proveedores que son el mismo, sin unificar.
- **553 pacientes de Medicavet con la especie vacía**: la clínica los tiene que completar.
