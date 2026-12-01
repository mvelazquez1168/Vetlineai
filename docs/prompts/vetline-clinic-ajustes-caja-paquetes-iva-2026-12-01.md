# Vetline Clinic — Ajustes · Caja: IVA del paquete y tiquete visible · 1 dic 2026

> Prompt para Claude Code. Defectos encontrados por Miguel en el navegador al vender un paquete.

## 1. El paquete se vende sin IVA

La plantilla guarda `factura_al` y `codigo_tarifa_iva` (`fidelizacion/paquetes.ts`), pero al agregar el paquete a la cuenta la línea entra sin impuesto.

- **`factura_al = vender`**, el valor por defecto mientras el contador no indique otra cosa:
  - la línea lleva el CABYS y la tarifa de IVA de la plantilla;
  - el total suma el impuesto;
  - el comprobante lo detalla igual que cualquier servicio.
- **`factura_al = consumir`**:
  - la venta entra como anticipo sin IVA, con la leyenda visible "IVA al consumir";
  - cada sesión usada genera su línea con la tarifa del servicio consumido, a su valor de referencia.
- **Validación en la plantilla:** con `factura_al = vender` no se puede activar sin CABYS y tarifa. La pantalla explica por qué.
- **Paquetes ya vendidos sin IVA en dev:** se reportan en la bitácora, no se corrigen por script.
- **Pruebas:**
  - vender con 13% y con 4% suma el IVA correcto;
  - con `consumir`, la venta va sin IVA y la sesión con IVA;
  - una plantilla sin tarifa no se activa.

## 2. El tiquete queda fuera de la vista

Al generarlo, la página no se desplaza y parece en blanco: el tiquete está más arriba. Debe abrirse en un modal, o la página debe ir hasta él automáticamente, con **Imprimir** y **Nueva venta** visibles sin desplazarse.

## Entrega

- Pruebas de pantalla y HTTP.
- Manual de caja y de paquetes actualizado.
- Un commit por sección. Nada a producción ni a `main`.
