# Vetline Clinic — 23 · Modo de arranque de Medicavet y salida a producción

> Último paso técnico del arranque. Plan: piloto del 9 al 13 de diciembre con una doctora; arranque general el 16 de diciembre; congelamiento del 20 de diciembre al 5 de enero; caja, facturación e inventario en enero. Depende del 21, 21b, 22, 05 y 19.

## 1. Configuración del tenant de Medicavet para diciembre

- **Módulos activos:** expediente, agenda, CRM, fidelización (paquetes), reportes y análisis, asesor y Vetline Ai.
- **Módulos apagados:** caja, facturación e inventario. Las pantallas no aparecen y nada las usa por detrás.
- **Facturación electrónica bloqueada en duro:** ningún camino del sistema puede emitir un comprobante a Hacienda para este tenant hasta que se habilite a propósito. Hay un verificador que prueba cada camino conocido de emisión con el bloqueo puesto.
- **Inventario sin movimientos:** las ventas importadas y las atenciones no descuentan existencias. En enero, la toma física carga los saldos iniciales.
- **Atención sin cobro:** con caja apagada, la atención se cierra sin pedir cobro y queda «pendiente de importar venta» hasta que la importación diaria (22) la liga.

## 2. Correos de arranque

- Interruptor **por tipo de comunicación** en Administración. Al arranque se encienden solo:
  - confirmación y recordatorio de cita;
  - vacuna o desparasitación por vencer;
  - resultados de laboratorio listos (cuando el médico los revisa);
  - informe de la visita.
  
  Todo lo demás (campañas, cumpleaños, bienvenida, retención) queda apagado. Solo canal correo.
- **Modo piloto:** un filtro opcional limita los envíos a los pacientes atendidos o agendados con los médicos elegidos. Del 9 al 13 de diciembre: solo la doctora del piloto.
- **Solo eventos posteriores** a la fecha de activación: nada atrasado ni retroactivo, aunque haya historial importado.
- Cada envío pasa por `puedeEnviar()`. El panel muestra cuántos correos salieron hoy por tipo, y su resultado.
- Los textos de los cuatro correos quedan en una pantalla editable, para que la clínica los revise antes de encenderlos.

## 3. Paquete de grooming vendido fuera de Vetline

- Se puede **registrar un paquete vendido en otro sistema**: cliente, mascota o mascotas, paquete del catálogo, fecha y documento de Digital Vet. No genera cobro ni comprobante.
- Cada cita de grooming atendida **descuenta un uso**. El saldo se ve en la ficha del cliente, en la agenda al agendar y, en enero, en la app del cliente.
- Lo mismo desde la importación diaria (22): la línea del paquete ofrece registrarlo.
- El contenido del paquete (baños, precio, vigencia) lo define la clínica en el catálogo; se deja preparado con datos de ejemplo.

## 4. Salida a producción

**Lista de verificación, escrita en `docs/operacion/salida-medicavet.md`**, con cada comando etiquetado **PowerShell (local Windows)** o **Servidor (SSH)**:
- servidor de producción y dominio con HTTPS;
- variables de entorno;
- migraciones;
- respaldo automático diario de la base, con una **prueba de restauración** hecha;
- monitoreo básico y alertas;
- registro de errores;
- correo de salida configurado con dominio verificado;
- usuarios y roles del equipo de Medicavet;
- tenant de Medicavet con el modo de arranque;
- **carga de datos reales en la nube**, después de que el servidor esté arriba: ensayo en vacío del 21 y del 21b con los archivos reales copiados de forma segura al servidor, informe a Miguel, aplicación con su confirmación, verificación por totales y borrado de los archivos del servidor;
- prueba completa de un día: agenda, check-in, atención, receta, vacuna, laboratorio, cierre, importación del día y correos a una cuenta de prueba.

**Plan de contingencia** en el mismo documento: qué hacer si el sistema no está disponible en horario de atención (hoja de papel por paciente, carga posterior) y a quién llamar.

**Guía de una página para recepción y médicos:** el día a día de diciembre (agenda y atención en Vetline, cobro en Digital Vet, importación al cierre).

## Verificación

- **Verificadores:**
  - bloqueo de facturación en todos los caminos;
  - inventario sin movimientos;
  - correos solo de los tipos encendidos;
  - filtro piloto;
  - sin eventos retroactivos;
  - paquete externo con descuento de usos.
- **Ensayo general en local** con el tenant de Medicavet y datos importados, con capturas.
- **Nada se publica en producción sin la confirmación de Miguel.**
