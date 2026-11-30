# Vetline Clinic — Ajustes de la revisión del 30 de noviembre

> Prompt para Claude Code. Hallazgos de la revisión en el navegador del 30 de noviembre. Va **al terminar el 18 (chat interno) y antes de cerrar los huecos de la matriz de cobertura**: son pantallas de uso diario.
> Rige la guía rectora: textos de usted, todo a color, `useCambiosSinGuardar`, permisos desde la base, manual de usuario actualizado. Antes de cambiar cada pantalla, **releva lo que hace hoy** (y anótalo en la bitácora) para no perder funcionalidad; luego construye sin esperar confirmación.

## 1. Atención · recuadro de Predisposiciones raciales

- El recuadro debe mostrar **solo el párrafo de predisposiciones** de la raza. Hoy trae además párrafos anteriores (introducción, encabezados, texto general del documento): se eliminan. Si el documento de la raza tiene la sección de predisposiciones bajo un encabezado, se extrae solo esa sección; si no la tiene, se muestra "Sin predisposiciones registradas para esta raza".
- **Tipografía:** el texto usa la fuente del sistema (la del tema de la clínica), en tamaño de cuerpo normal, con interlineado legible; nada de fuente monoespaciada, marcas de formato crudo (`#`, `*`, `**`) ni texto en mayúsculas. Si el contenido viene en Markdown, se renderiza.
- Si es largo, se muestra recortado con "Ver más".

## 2. Ficha del propietario

- **Etiquetas que se salen de las tarjetas:** en el Resumen, los rótulos de las tarjetas (por ejemplo, "GASTO ACUMULADO", "SALDO PENDIENTE", "ÚLTIMA VISITA") desbordan su tarjeta. Ajusta el componente común de tarjeta de indicador: el rótulo se ajusta a dos líneas o reduce su tamaño, nunca se sale ni se corta; verifícalo en todas las pantallas que lo usan.
- **Que entre sin desplazarse:** reorganiza la ficha para que el Resumen se vea completo sin desplazar hacia abajo en una pantalla de computadora habitual (1366×768 y 1920×1080): tarjetas más compactas en una fila, bloques en dos columnas, modal más ancho o pantalla completa si hace falta. En celular puede desplazarse.
- **Identificación al editar:** al editar la ficha no hay forma de agregar o cambiar la identificación del propietario. Debe existir el campo, con su tipo (cédula física, jurídica, DIMEX, NITE, pasaporte), validación de formato, aviso de posible duplicado y el autocompletado por cédula que ya existe (proveedor simulado en desarrollo). Cambiar la identificación de un cliente que ya tiene comprobantes emitidos pide confirmación y queda en la línea de tiempo.

## 3. Facturación electrónica

- **Moneda y tipo de cambio:** el comprobante debe permitir elegir la moneda (colones o dólares) y, cuando no es colones, indicar el **tipo de cambio de referencia**: se propone el del día (con proveedor simulado en desarrollo y la fuente indicada) y se puede editar. Moneda y tipo de cambio viajan en el XML según la versión 4.4 de Hacienda y se muestran en el PDF y en el tiquete.
- **Búsqueda de CABYS:** la lista de resultados se corta (queda dentro del contenedor). Debe desplegarse completa, por encima de todo, en el componente común de autocompletado (portal y capa propia), con navegación por teclado.
- **Detalle de la línea:** el campo para el detalle de cada producto o servicio es muy angosto. Hazlo ancho (que ocupe el espacio disponible de la fila o pase a una fila propia), con varias líneas si el texto es largo, respetando el largo máximo que admite Hacienda y mostrando el contador.

## 4. Catálogos

- **Bodegas:** no existe el catálogo de bodegas. Releva cómo maneja hoy el inventario las ubicaciones; si no existen, crea el catálogo (nombre, sede, responsable, activa), con una bodega principal por defecto, y que inventario, compras (entrada de XML) y movimientos permitan elegir la bodega, con existencias por bodega y traslados entre bodegas registrados por `registrarMovimiento`. Si ya existe algo parecido, se completa, no se duplica.
- **Insumos por servicio:** no hay pantalla para mantener los insumos que consume cada servicio (la "receta de insumos" que usa el 10b para el costo real). Pantalla en el servicio: lista de insumos con cantidad por servicio (con fracción), costo calculado, y que al cobrar o cerrar la atención el consumo descargue el inventario si la clínica lo configura así. Releva lo que el 10b ya creó en la base y constrúyelo encima.
- **Catálogo de razas:** debe ser **el mismo de Vetline Ai** (el que alimenta las predisposiciones raciales), no uno propio de Vetline Clinic. Unifica: una sola tabla y un solo selector en la ficha del paciente, la atención y cualquier filtro; migra las razas que hoy apunten al catálogo propio y elimina la duplicación.

## 5. Propietarios · filtros y exportación

- Filtros en la lista de propietarios: **fecha de ingreso** (rango), **cantidad de mascotas**, **tiempo desde la última visita**, **riesgo de abandono** (alto, medio, bajo, sin historial) y los que ya existan.
- **No dupliques el CRM:** estos filtros usan el mismo motor de segmentos del 14 (una sola definición); la combinación de filtros se puede guardar como segmento con un clic, y el riesgo de abandono es el indicador del 14.
- **Exportar** la lista filtrada a PDF y Excel con el logo de la clínica.

## 6. Caja · Cobrar

- **Servicios además de productos:** al cobrar solo se pueden agregar productos. Debe poder agregarse cualquier ítem del catálogo: productos, servicios y paquetes, con el mismo buscador.
- **Editar líneas:** una vez agregada, una línea se puede editar (cantidad, precio si el permiso lo permite, descuento con su motivo, detalle) y quitar. Los cambios de precio y descuentos respetan la política y el permiso existentes.
- **Total abajo:** el resumen (subtotal, impuestos, descuentos, total) va **abajo** de las líneas, no a la derecha.
- **Cobrar en un modal:** al pulsar **Cobrar (F4)** se abre un **modal** con los medios de pago, montos, vuelto y emisión del comprobante, en lugar del formulario que hoy se despliega hacia abajo. El modal sigue las reglas de modales de la guía (no se cierra con clic fuera, encabezado y pie fijos, confirmación si hay datos sin guardar).

## Verificación y entrega

- Tests de: CABYS desplegado completo, moneda y tipo de cambio en el XML, edición de líneas en caja, servicios cobrables, catálogo de razas único (sin duplicados), filtros de propietarios sobre el motor de segmentos, bodegas con traslado.
- Capturas en la bitácora de cada pantalla ajustada, y cómo probarlo paso a paso.
- Manuales actualizados (caja, facturación, catálogos, propietarios).
- Un commit por sección y entrada en la bitácora; nada a producción ni a `main`.
