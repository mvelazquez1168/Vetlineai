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
