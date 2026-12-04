# Vetline Clinic — Buscador de CABYS en servicios y productos

> **Regla de alcance.** Haz solo esto y detente al terminar. Va **después del punto 8** de
> `vetline-clinic-cola-de-prioridades-2026-12-03.md`, salvo que Miguel indique otra cosa.

## El problema

En Inventario › Servicios (y en el editor de productos), el campo **Código CABYS** es un texto libre de
13 dígitos. Nadie se sabe los códigos CABYS de memoria: sin búsqueda, la clínica no los completa o los
copia mal. Medicavet tiene **197 servicios sin CABYS** en Calidad de datos, y la tarifa de impuesto
queda vacía.

## Lo que ya existe y se reutiliza

- La tabla `fact_cat_cabys` (catálogo del Banco Central, cargado con `npm run cargar-catalogos-fe`),
  con `codigo`, `descripcion` y `codigo_tarifa_iva_sugerido`.
- La búsqueda por código o descripción de `GET /facturacion/cabys` (`facturacionCr.routes.ts`), que hoy
  vive detrás de `requiereModulo("facturacion")` y solo la usa la emisión manual de comprobantes.

## Lo que tiene que existir

1. **Un buscador de CABYS en el campo Código CABYS** del editor de servicios y del de productos:
   - se escribe un código (o su comienzo) **o** palabras de la descripción («radiografía», «consulta
     veterinaria», «vacuna»), sin importar tildes ni mayúsculas, y aparece una lista con código y
     descripción;
   - si la búsqueda tiene varias palabras, que encuentre descripciones que contengan **todas**, en
     cualquier orden;
   - al elegir uno, se llena el código y **se sugiere la tarifa de impuesto** con
     `codigo_tarifa_iva_sugerido`, que la persona puede cambiar;
   - se puede pegar un código de 13 dígitos directamente; si no existe en el catálogo, se avisa.
2. **La búsqueda no depende del módulo de facturación.** Clasificar un servicio es parte del catálogo,
   no de emitir comprobantes: que el endpoint de búsqueda se pueda usar desde Inventario con el módulo
   `facturacion` apagado (como en Medicavet hoy), sin abrir el resto de las rutas de facturación.
3. **El mismo buscador en Calidad de datos › «Servicios sin CABYS»**, para completar los 197 desde la
   cola sin abrir cada ficha.
4. **El catálogo cargado en producción.** Verifica cuántos códigos activos tiene `fact_cat_cabys` en
   producción. Si está vacío, cárgalo con el comando existente.

## Al terminar

Commit, despliegue e informe corto en `docs/reportes/` con: cuántos códigos tiene el catálogo en
producción y qué mirar en el navegador (buscar «radiografía» en el servicio «2 RX IMAGENES
DIAGNOSTICAS» de Medicavet). **Detente.**
