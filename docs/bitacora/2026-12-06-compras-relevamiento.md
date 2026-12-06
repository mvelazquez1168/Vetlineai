# Compras: cómo se conectan hoy las tres piezas, y si una compra puede entrar dos veces

**6 de diciembre de 2026.** Relevamiento de solo lectura que pide
`vetline-clinic-ajustes-compras-inventario-2026-12-01.md` antes de construir. Medido leyendo el
código de `integracion/2026-11-28` y el esquema real.

## La respuesta corta

**Sí, una misma compra puede entrar dos veces al inventario.** No es una hipótesis: es lo que hace
el código hoy.

## Las tres piezas

| Pieza | Dónde | Qué escribe |
|---|---|---|
| Recepción de la orden | `inventario/compras.ts` → `recibirOrden` | movimientos `compra` con lote, vencimiento y costo; sube `cantidad_recibida_base` de cada línea; pone la orden en `recibida` o `recibida_parcial` |
| Registro desde el XML | `facturacion/compraDesdeXml.ts` → `registrarCompraDesdeXml` | **crea una orden nueva ya `recibida`** y sus movimientos `compra` |
| Cuentas por pagar | `finanzas/cuentasPagar.ts` | `fin_cuentas_pagar`, que **ya tiene** `compra_id`, `recibido_id`, `documento` y `sin_comprobante` |

No hay tabla `inv_compras`: una compra **es** una orden de compra. `inv_movimientos.compra_id`
apunta a `inv_ordenes_compra`.

## Por dónde entra dos veces

`registrarCompraDesdeXml` tiene **una sola** guarda, y protege lo que no estaba en riesgo:

```ts
if (r.rows[0].compra_id) {
  throw new Error("Ese comprobante ya se registró en inventario: una compra no entra dos veces.");
}
```

Eso impide registrar **el mismo XML** dos veces. No impide lo otro, que es lo que pasa en una
clínica de verdad:

1. llega la mercadería con la orden → alguien la **recibe** → entra al stock;
2. llega (o se descarga) el XML de esa misma mercadería → alguien lo **registra** → el código crea
   **otra orden**, `recibida`, con **otros movimientos** → entra al stock **de nuevo**.

Nada liga las dos. El mensaje de error dice «una compra no entra dos veces» y es justamente lo que
no está garantizado: el comentario promete más de lo que el código cumple.

## Lo que falta en el modelo

- La orden **no tiene** a qué comprobante corresponde: solo `factura_proveedor VARCHAR(60)`, texto
  libre donde el XML guarda la clave. No hay FK a `fact_recibidos`, así que no se puede preguntar
  «¿esta orden ya tiene factura?» ni «¿este XML es de esta orden?».
- No existe «recibida sin factura» como algo consultable. **No hace falta un estado nuevo**: es
  `estado = 'recibida'` sin comprobante ligado, y derivarlo evita dos fuentes para el mismo hecho.
- La numeración de la orden está **escrita dos veces** —el mismo `pg_advisory_xact_lock` + `max()+1`
  en `crearOrden` y en `registrarCompraDesdeXml`—. Hoy coinciden; el día que la numeración pase a
  ser por sede (S7.1 del relevamiento de sucursales) hay que acordarse de los dos lugares.

## Lo que ya está y no hay que rehacer

- **Cuentas por pagar** tiene las columnas que la sección 4 necesita (`compra_id`, `recibido_id`,
  `sin_comprobante`): falta **llamarla** cuando se registra una factura, no modelarla.
- `inv_orden_compra_lineas.cantidad_recibida_base` ya lleva lo recibido por línea, que es lo que
  permite entrar **solo la diferencia** cuando la factura trae más que la orden.
- Los movimientos ya apuntan a la compra, así que desde el stock se llega a la orden y de ahí al
  comprobante.

## Dónde no se encuentra

- «Comprobantes recibidos» solo se abre desde un botón dentro de Facturación electrónica.
- El menú de Inventario tiene «Compras» pero no «Facturas de proveedores».
