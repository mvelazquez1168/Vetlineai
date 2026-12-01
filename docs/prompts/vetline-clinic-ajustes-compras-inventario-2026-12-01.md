# Vetline Clinic — Ajustes · Compras de inventario completas · 1 dic 2026

> Prompt para Claude Code. Miguel no encuentra cómo registrar una factura de proveedor: "Comprobantes recibidos" solo es accesible desde un botón dentro de Facturación electrónica. Además, las órdenes de compra solo nacen de la sugerencia y no se pueden armar ni editar.

## Antes de construir

Releva cómo se conectan hoy tres piezas:
- la recepción de la orden de compra (`inventario/Compras.tsx`);
- el registro desde el XML (`facturacion/ComprobantesRecibidos.tsx`);
- las cuentas por pagar (Finanzas › Por pagar).

Deja en la bitácora si una misma compra puede entrar dos veces al inventario.

## 1. Que se encuentre

- En el menú de **Inventario**, junto a "Compras", agrega **"Facturas de proveedores"**, que lleva a la pantalla de recibidos.
- En **Facturación electrónica**, "Recibidos" va como entrada visible, no como botón escondido.

## 2. Factura sin XML

Botón **"Registrar factura sin comprobante electrónico"**:
- pide proveedor, número, fecha y líneas (producto, presentación, cantidad, costo, lote y vencimiento);
- entra al inventario con su costo;
- crea la cuenta por pagar marcada "sin comprobante".

## 3. Orden de compra y factura enlazadas

- **Al registrar un XML:** si hay órdenes abiertas de ese proveedor, el sistema propone enlazarla. Recibe contra la orden y no permite recibir dos veces lo mismo.
- **Al recibir una orden sin factura:** queda "recibida sin factura" hasta enlazarle el XML.

## 4. Cuentas por pagar automáticas

Toda factura registrada, con XML o sin él, aparece en Por pagar con su vencimiento, sin cargarla a mano.

## 5. Órdenes de compra hechas y editadas por la clínica

La sugerencia es una ayuda, no la única forma de pedir.

- **Nueva orden manual:**
  - se eligen proveedor y bodega;
  - se agregan productos con buscador, presentación de compra, cantidad y costo esperado (por defecto, el último costo de ese proveedor);
  - sirve también para productos que el sistema no sugiere.
- **Partir de la sugerencia y ajustarla:**
  - se pueden subir o bajar cantidades, quitar líneas, agregar productos y cambiar la presentación;
  - cada línea editada muestra al lado lo que sugería el sistema;
  - si una línea queda muy por encima o muy por debajo de la sugerencia, la orden pide un motivo opcional.
- **Cambiar de proveedor:**
  - en una línea: la pasa a la orden de otro proveedor, o crea esa orden;
  - en toda la orden, mientras no se haya enviado;
  - al elegir proveedor se muestran su último costo y su tiempo de entrega, si están registrados.
- **Editar según el estado:**
  - **sugerida y aprobada:** todo es editable;
  - **enviada:** solo con "Modificar orden enviada". Pide motivo, guarda la versión anterior y vuelve a aprobación si el monto sube más que lo que permita la política de la clínica;
  - **recibida:** no se edita; las diferencias se manejan en la recepción.
- **Duplicar una orden anterior**, para los pedidos que se repiten.
- **Cancelar una orden** con motivo, sin borrarla.
- **Historial de cada orden:** quién la creó, la editó, la aprobó y la envió, con los cambios hechos.
- **Permisos:** quien arma la orden puede ser distinto de quien la aprueba, según la política de la clínica.

## Verificación y entrega

- **Pruebas de pantalla y HTTP:**
  - el menú lleva a la pantalla;
  - un XML entra al stock y a Por pagar;
  - una factura sin XML hace lo mismo;
  - un XML enlazado a una orden no duplica el stock;
  - crear una orden manual con un producto no sugerido;
  - editar cantidades de una sugerida;
  - mover una línea a otro proveedor;
  - modificar una orden enviada con motivo;
  - una orden recibida no se puede editar.
- Pasa el chequeo de estado asignable.
- Manuales `facturas-de-proveedores.md` y de compras actualizados.
- Un commit por sección. Nada a producción ni a `main`.
