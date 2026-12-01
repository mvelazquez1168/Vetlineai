# Vetline Clinic — Ajustes · Catálogo de servicios editable · 1 dic 2026

> Prompt para Claude Code. Revisión de Miguel en el navegador sobre **Inventario › Servicios** (`frontend/src/pages/inventario/Servicios.tsx`). Va al final de la cola vigente, salvo que Miguel lo adelante. No cambia las demás prioridades.

## Problema

- Al hacer clic en un servicio solo se abre **"Receta de insumos"**. No hay forma de cambiar el nombre, el precio, la duración ni ningún otro dato de un servicio ya creado.
- Para corregir un error de tipeo o actualizar un precio, hoy habría que crear otro servicio, y eso deja duplicados.
- El catálogo ya tiene uno: **"Consulta general"** aparece dos veces, con los códigos `S-CONSULTA` y `DEMO-CONS`.

## Antes de construir

Releva qué hace hoy la pantalla y qué partes del sistema dependen del servicio. Anota en la bitácora qué usa el **id** y qué usa el **código** o el **nombre**:
- cargos de caja y atenciones;
- componentes de paquetes;
- receta de insumos;
- listas de precio;
- agenda (duración y motivos);
- comisiones;
- rentabilidad;
- CRM.

Así se sabe qué es seguro editar. Nada debe depender del nombre como clave.

## 1. Editar un servicio

- Cada fila del catálogo tiene **"Editar"**. La receta de insumos queda como un botón aparte, **"Receta"**, y no como el clic principal de la fila.
- Se abre el mismo formulario de "Nuevo servicio", con los valores actuales: código, nombre, línea de negocio, especialidad, código CABYS, tarifa de impuesto, precio y duración estándar.
- Agrega dos campos:
  - **Activo / inactivo:** un servicio inactivo no aparece en caja, agenda ni paquetes nuevos, pero se conserva en el historial y en los reportes.
  - **Descripción opcional:** para el cliente y para el asesor.
- **Guardar** valida lo mismo que al crear: código único en la clínica, nombre obligatorio y CABYS válido si se carga.
- Permiso: el mismo que hoy permite crear servicios. Sin permiso, el formulario se abre en modo lectura.

## 2. Qué pasa con lo que ya existe al editar

- **Nombre y descripción:** cambian en todas las pantallas y documentos **nuevos**. Las facturas, tiquetes, cuentas cobradas y atenciones cerradas conservan el texto con el que se emitieron. Un comprobante emitido no se reescribe.
- **Precio:**
  - Rige para lo que se agregue desde ahora. Lo ya cargado en cuentas abiertas o presupuestos conserva su precio, igual que la regla de las listas de precio: "el precio con el que entró una línea es un hecho".
  - Guarda el **historial de precios** con fecha, usuario, precio anterior y precio nuevo, visible en el formulario.
  - Si el servicio tiene precios en otras listas de precio, el formulario las muestra y pregunta si se ajustan en el mismo porcentaje.
- **CABYS y tarifa:** rigen para los comprobantes nuevos. Avisa si el cambio afecta paquetes activos que facturan al vender.
- **Duración:** rige para citas nuevas. Las ya agendadas no se mueven.
- **Código:**
  - Editable, con advertencia: "Otros sistemas o listas impresas pueden usar este código".
  - Si alguna integración o importación usa el código como clave, el relevamiento lo dice. En ese caso el cambio guarda el código anterior como alias.
- **Paquetes:**
  - Si el servicio es componente de paquetes, el formulario lo muestra: "Está en 2 paquetes del catálogo y en 5 paquetes vendidos".
  - Editarlo no rompe nada, porque el paquete apunta al id del servicio.
  - Desactivarlo avisa que los paquetes vendidos pueden seguir usándolo hasta agotarse, pero no se podrá vender uno nuevo con ese componente.

## 3. Servicios duplicados

- En la lista hay un aviso **"Posibles duplicados"**: mismo nombre normalizado (sin tildes ni mayúsculas) o mismo CABYS con el mismo precio. Hoy debe detectar "Consulta general" (`S-CONSULTA` / `DEMO-CONS`).
- Acción **"Unificar"**:
  - Se elige el servicio que queda.
  - El otro se desactiva y se marca "reemplazado por…".
  - Los paquetes del catálogo, las recetas y las listas de precio pasan al que queda, con confirmación que dice cuántos de cada uno.
  - El historial (cargos, comprobantes, atenciones) **no se reescribe**. Los reportes suman los dos bajo el servicio que queda, siguiendo el "reemplazado por".
- Nada se borra. Unificar se registra en auditoría con usuario y motivo.

## 4. La lista del catálogo

- Buscador por nombre, código o CABYS.
- Filtros por línea de negocio, especialidad, estado (activos / inactivos / todos) y "sin CABYS" o "sin precio".
- Orden por nombre por defecto. Se puede ordenar por precio, línea o duración.
- Columna de estado y aviso visible en los servicios sin CABYS o sin tarifa, porque no se pueden facturar bien.

## Verificación y entrega

- **Pruebas:**
  - editar el nombre y verlo en caja, agenda y paquetes;
  - una factura anterior conserva el nombre viejo;
  - cambiar el precio no altera una cuenta abierta y queda en el historial;
  - desactivar oculta el servicio en caja y en paquetes nuevos y lo mantiene en reportes;
  - unificar los dos "Consulta general" mueve paquetes y recetas sin tocar los cargos;
  - el código duplicado se rechaza.
- **Pruebas de pantalla**, no solo de API: el botón Editar abre el formulario con los datos actuales y Guardar los persiste. Pasa también por el chequeo de estado asignable.
- Manual de Inventario actualizado: sección "Editar, desactivar y unificar servicios".
- Un commit por sección. Nada a producción ni a `main`.
