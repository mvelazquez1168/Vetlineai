# Vetline Clinic — Caja, inventario y facturación listos para el paso de Medicavet en enero

> **Regla de alcance.** Haz solo esto y detente al terminar. En diciembre Medicavet tiene **apagados**
> Ventas y caja, Inventario y Facturación: lo que construyas se despliega **sin afectarla**. No los
> enciendas.
>
> **Sedes:** el relevamiento de sucursales (`docs/reportes/relevamiento-sucursales-2026-12-04.md`) ya
> dice qué cuelga de la sede. Todo lo nuevo que toque caja, bodegas o numeraciones **sigue esa
> recomendación** para no rehacerlo en enero (por ejemplo, que lo nuevo cuelgue de la bodega o de la
> caja de forma que después pase a la sede sin migración dolorosa). No construyas sedes.

## El objetivo

Que en enero el paso de Medicavet de Digital Vet a Vetline sea **encender módulos y hacer la toma física**,
no programar. Primero **releva** qué existe hoy (caja, sesiones, arqueo, conteo físico, existencias,
facturación electrónica, emisor, tarifas de IVA) y escribe en el informe qué está listo, qué falta y qué
depende de Medicavet. Después construye lo que falta de esta lista.

## 1. Arqueo ciego en la caja

- Al cerrar la sesión, la persona cuenta el efectivo **por denominación** (y los vales, tarjetas,
  SINPE y dólares por separado) **sin ver el monto esperado**. Recién después de confirmar el conteo el
  sistema muestra el esperado, la diferencia y pide motivo si supera el umbral de la clínica.
- Una diferencia por encima del umbral queda pendiente de aprobación de un administrador.
- El cierre queda en un reporte imprimible y exportable. Reutiliza el arqueo por denominación y los
  vales del 08b si ya existen; lo nuevo es el «ciego».

## 2. Toma física de inventario, lista para usarse

- Un flujo completo para la toma inicial: generar la planilla por bodega (en pantalla, PDF y Excel), el
  **conteo** (por código, por búsqueda o por lector), **conteo a ciegas** opcional (sin mostrar la
  existencia del sistema), cargar el resultado desde Excel, ver diferencias, y **aplicar** como ajuste
  inicial con su aprobación. Reutiliza `ConteoFisico.tsx` y los ajustes con aprobación.
- **Toma inicial** distinta de las tomas periódicas: la inicial fija la existencia de partida (el
  inventario hoy puede estar negativo por las ventas importadas desde Digital Vet) y deja registrado el
  porqué.
- Lotes y vencimientos en la toma, para los productos que los manejan.

## 3. Facturación electrónica lista para encender

- Una **lista de verificación** dentro de Facturación (y en el informe) con lo necesario para emitir
  con Hacienda: emisor configurado, actividad económica, llave criptográfica y PIN cargados, usuario y
  clave del ATV, consecutivos y terminal, ambiente (pruebas o producción), tarifas de IVA y CABYS de
  los servicios y productos. Cada ítem con su estado (listo, falta, depende de la clínica) y cómo
  resolverlo.
- **Tarifas de IVA:** que cada servicio y producto tenga su tarifa coherente con su CABYS (el catálogo
  trae la sugerida) y una cola en Calidad de datos para los que no cuadran, con corrección en bloque.
- **Prueba en el ambiente de pruebas de Hacienda** si hay credenciales de prueba disponibles; si no,
  deja el paso escrito para hacerlo con las de Medicavet. **Nunca** emitas en producción de Hacienda.
- **Precios por revisar (197 en Medicavet):** que la cola permita revisarlos en bloque.

## 4. Lo que depende de Medicavet

Una sección del informe, en lenguaje simple, con lo que Miguel tiene que conseguir o decidir antes de
enero (credenciales de Hacienda, umbrales de diferencia de caja, quién aprueba, fecha de la toma física,
bodegas reales, etc.).

## Pruebas y entrega

Verificadores en `antes-del-despliegue` para el arqueo ciego (el esperado no se ve antes de confirmar;
la diferencia sobre el umbral queda pendiente), la toma física (la inicial fija la existencia y queda en
el historial; nada se aplica sin aprobación) y la lista de verificación de facturación. Manual
actualizado. Commit, despliegue (con los módulos apagados en Medicavet) e informe. **Detente.**
