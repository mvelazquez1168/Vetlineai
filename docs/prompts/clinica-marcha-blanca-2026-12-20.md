# Clínica de marcha blanca «Medicavet Pruebas» — 2026-12-20

## Objetivo
Que exista una clínica interna, copia de Medicavet, donde Fiorela practique el cobro en la caja de Vetline con datos reales del catálogo sin afectar a Medicavet ni a sus clientes. Esta sesión cubre solo la **fase 1 (caja sin facturación)**. La fase 2 (facturación contra el ambiente de pruebas de Hacienda) se hará cuando lleguen las credenciales de pruebas.

## Autorización
Medicavet no abre el domingo 20/12: Miguel autoriza crear y desplegar en producción durante el día. Respaldo antes de cualquier cambio de datos.

## Resultado esperado

1. **La clínica existe:** «Medicavet Pruebas», marcada como interna, con los módulos Inventario y farmacia y Ventas y caja **encendidos** (y Expediente solo si Ventas y caja lo requiere; ver 3b); Facturación electrónica, CRM y App del cliente **apagados**. El tiquete muestra la cédula jurídica de VEL ALFA S.A.

2. **Ningún mensaje sale a clientes reales.** Antes de copiar un solo cliente, los envíos de esta clínica quedan bloqueados de forma permanente (recordatorios, campañas, avisos, correos de comprobantes, WhatsApp). Verifícalo con «Lo que se enviaría» y con un intento de envío forzado que tiene que quedar frenado. Este punto se verifica antes de seguir.

3. **Datos copiados desde Medicavet** con un script repetible y en una sola transacción:
   - Catálogo completo de productos y servicios: nombre, precio, CABYS, tarifa de IVA, unidad, categoría.
   - Clientes activos con sus datos de contacto y fiscales (nombre, tipo y número de identificación, correo, teléfono), para que el tiquete salga a su nombre y para la factura electrónica de la fase 2. Además, «Cliente contado» para las ventas de mostrador.
   - Mascotas activas con nombre, especie, raza y fecha de nacimiento, nada clínico: hacen falta para vender paquetes y planes asociados a una mascota.
   - Paquetes y planes definidos en Medicavet (composición, precio, vigencia). Si no hay ninguno definido, dilo en el informe y crea dos de ejemplo marcados como prueba.
   - Existencias: 1000 unidades por producto (o lo vendido en los últimos 90 días + 1000, lo que sea mayor).
   - **No** se copia nada del expediente: atenciones, historia clínica, vacunas, desparasitaciones, preventivos, laboratorio, recetas. Tampoco ventas, cuentas, envíos ni recordatorios.
   - Ningún dato de Medicavet se modifica: el script solo lee de Medicavet y escribe en la clínica nueva.

3b. **En la marcha blanca no hay registro de atenciones ni actualización de expedientes.** La clínica se usa solo para caja (y después facturación). El módulo Expediente queda encendido únicamente si Ventas y caja depende de él; en ese caso, el usuario de recepción no tiene permiso para crear atenciones, y el usuario de médica se usa solo para probar permisos, no para registrar consultas.

4. **Usuarios de prueba:** uno de recepción y caja para Fiorela y uno de médica, con correos de prueba que no son los reales. Las contraseñas las define Miguel; no van en el chat ni en el repo.

5. **Una caja configurada** y lista para abrir.

6. **Prueba en el navegador**, con el usuario de recepción, del recorrido completo, describiendo lo que se vio en cada paso:
   - abrir la caja con fondo inicial;
   - cobrar en efectivo, tarjeta, SINPE y pago mixto;
   - venta a crédito y su abono;
   - venta de un paquete a una mascota, y que quede registrado su saldo de usos (sin consumirlo: en la marcha blanca no hay atenciones);
   - devolución de una línea;
   - quitar una línea y anular una cuenta sin cobrar: la existencia vuelve;
   - cierre de caja con arqueo.
   Todo con documento interno y sin pedir datos fiscales.

7. **Reproceso de un día cerrado:** cargar en la clínica nueva las ventas de un día ya cerrado en Digital Vet (el que Miguel indique, o el último importado) y comparar el total por medio de pago con el de Digital Vet. Informar las diferencias, si las hay.

## Fuera de alcance
Facturación electrónica y credenciales de Hacienda (fase 2). Cualquier cambio en Medicavet.

## Cierre
Corre los verificadores de los módulos que toques y el `tsc` del frontend, despliega con respaldo, confirma con «GitHub al día». Informe de máximo diez líneas: URL de la clínica, cómo entra Fiorela, resultado de cada paso de la prueba y del reproceso, y lo que falló. Dice «listo para que Miguel lo pruebe», no «resuelto». Al terminar, detente.
