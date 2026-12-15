# Relevamiento: marcha blanca de la caja en Medicavet (solo relevamiento)

**Sesión:** Principal (rama `integracion/2026-11-28`)
**Fecha:** 15/12/2026
**Tipo:** relevamiento. No se construye nada, no hay migraciones ni cambios en producción. Al terminar el informe, sigues con la cola donde la dejaste.

## Contexto

Miguel quiere habilitar la caja de Vetline en Medicavet durante una semana (propuesta: del lunes 21 al domingo 27 de diciembre) como **marcha blanca**. Recepción cobraría en Vetline y en Digital Vet al mismo tiempo. Digital Vet sigue siendo el sistema oficial y el único que factura ante Hacienda. En Vetline la facturación electrónica sigue bloqueada.

El objetivo es encontrar defectos con ventas reales, entrenar a recepción y medir día por día contra Digital Vet antes de enero.

## Qué tiene que salir del relevamiento

Para cada punto: cómo funciona **hoy** (con archivo y línea), qué falta para la marcha blanca, una estimación de esfuerzo (horas) y los riesgos.

1. **Doble conteo de ingresos.** Hoy Fiorela importa a diario las ventas de Digital Vet. Si además se cobra en la caja de Vetline, cada venta queda dos veces. Hace falta saber:
   - Si existe algo que marque una venta de caja como «ensayo», o qué haría falta (columna, estado, tipo de documento).
   - Qué pantallas y cálculos tendrían que excluir esas ventas: Resultados y rentabilidad, Pareto, matriz, ingresos por línea de negocio, comisiones, CRM (riesgo de abandono, última visita), fidelización y el cuadre contra Digital Vet.
   - Como alternativa, qué pasaría si se dejan de importar esos días y la caja de Vetline pasa a ser la fuente de los ingresos. Qué se pierde y qué se gana con cada opción.
2. **Inventario.** Si cobrar en la caja descuenta existencias, y si Medicavet tiene saldo inicial cargado. Si se puede cobrar sin mover el inventario (por clínica o por venta de ensayo) o qué haría falta.
3. **Cobrar con la facturación bloqueada.** Recorrer el flujo completo en local con una clínica sin facturación habilitada: venta, pago en efectivo, tarjeta, SINPE, pago mixto, paquete, descuento, anulación o devolución, apertura y cierre de caja, arqueo. Indicar en qué paso se queda trabado por el bloqueo de Hacienda, si en alguno. Qué documento queda (tiquete interno, comprobante sin clave) y qué se imprime o envía al cliente.
4. **Crédito y abonos.** Hoy la cuenta corriente necesita facturas electrónicas emitidas por Vetline. Confirmar si en la marcha blanca el crédito queda inutilizable y si conviene ocultarlo esa semana.
5. **Usuarios y permisos de recepción.** Qué usuarios de Medicavet tienen hoy permiso de caja, qué rol haría falta y si se puede limitar a un cajero o a un turno.
6. **Cuadre diario automático.** Si el cuadre del 15/12 (`docs/reportes/cuadre-ventas-digitalvet-2026-12-15.md`) se puede convertir en una comparación diaria entre la caja de Vetline y la importación de Digital Vet: totales, cantidad de documentos y diferencias por cliente, visible para Fiorela.
7. **Datos que faltan antes de empezar.** Cuántos productos y servicios activos de Medicavet no tienen CABYS, precio o IVA, y cuántos paquetes están incompletos. Solo conteos y una muestra.
8. **Salida limpia.** Cómo se borran o archivan las ventas de ensayo al terminar la semana, sin dejar rastros en inventario, caja, CRM ni Finanzas, con respaldo y auditoría.

## Entregable

- El informe en `docs/reportes/relevamiento-marcha-blanca-caja-2026-12-15.md`, con commit y push.
- Al final, una recomendación concreta: la opción que propones para el doble conteo, qué habría que construir (lista corta con horas) y si llega para el lunes 21 sin frenar la cola.
- Un resumen de no más de 15 líneas en tu respuesta.

## Reglas

- Nada se construye ni se despliega. Ninguna consulta escribe en producción; las lecturas de producción son de solo conteo.
- Los hallazgos no se convierten en tareas nuevas de la cola: van al informe y decide Miguel.
- Al entregar el informe, sigues con la cola en el orden acordado, sin detenerte.
