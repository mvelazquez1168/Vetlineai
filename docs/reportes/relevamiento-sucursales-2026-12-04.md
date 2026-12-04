# Relevamiento para soporte de varias sucursales

Punto 13 de la cola. **Solo relevamiento**: no se modificó código, no hay migraciones y no se
desplegó nada. La construcción va en enero (`backlog.md`, «IMPORTANTE · Soporte para varias
sucursales»).

Medido contra el esquema real (363 tablas) y el código, el 4 de diciembre de 2026.

---

## 0. El resumen, en cinco frases

1. **La entidad «sede» no existe**, y las tres migraciones que la nombraron lo dejaron escrito
   (017, 183, 198). Lo que hay son **tres cosas distintas que se llaman parecido**, y ninguna es una
   sede.
2. Lo que de verdad **ata** el sistema a un local son **once filas únicas por clínica** —un emisor,
   una configuración de controlados, unos parámetros de caja, un horario— y **tres numeraciones
   consecutivas** por clínica.
3. Casi todo lo demás **ya cuelga de algo que puede tener sede**: una bodega, una caja, una sala, un
   médico. Ahí el trabajo es una columna y un filtro, no un cambio de modelo.
4. **Clientes, pacientes y expediente se quedan en la clínica.** Un cliente que se atiende en dos
   sedes es un cliente, y ese es el argumento de venta contra «una clínica por sucursal».
5. **Hay dos puntos que no son software:** el libro de controlados es por **establecimiento** (es
   ley) y la facturación electrónica necesita una decisión de Hacienda (un emisor con varias
   sucursales, o varios emisores). Esas dos deciden el orden de todo lo demás.

---

## 1. Dónde el sistema supone un solo local

### 1.0 Las tres cosas que ya se llaman «sede» o «sucursal», y que no lo son

| Dónde | Qué es | Valor real hoy |
|---|---|---|
| `fact_emisores.sucursal`, `fact_consecutivos.sucursal`, `fact_comprobantes.sucursal` | `VARCHAR(3)`: los **tres dígitos de la clave de Hacienda** (Nota 3, posiciones 1-3). Lo valida `facturacion/claveConsecutivo.ts:56` | `001` en las dos clínicas |
| `vta_cajas.sucursal` | el mismo código de Hacienda, para que la caja sepa con qué sucursal/terminal emitir | `001` en las dos cajas |
| `inv_bodegas.sede` | **texto libre** `VARCHAR(60)`, agregado por la migración 198 con el motivo escrito: «no existe una tabla de sedes… crearla para rotularla sería inventar una entidad que nadie administra» | **NULL en las 4 bodegas** |

Es un buen punto de partida: **el código de Hacienda ya está separado** del concepto de sede. Cuando
la sede exista, `sedes.codigo_sucursal_hacienda` apunta a ese código y `inv_bodegas.sede` (texto)
pasa a `inv_bodegas.sede_id` (FK).

### 1.1 Lo que ata de verdad: once filas únicas por clínica

Son las que **no se pueden duplicar** hoy sin tocar la base. Cada una es una decisión:

| Tabla | Restricción | ¿Debe ser por sede? |
|---|---|---|
| `fact_emisores` | **`UNIQUE (tenant_id)`** | **decisión de producto** (§5.1). Es la restricción más dura del sistema |
| `ctl_configuracion` | `PRIMARY KEY (tenant_id)` + `bodega_resguardo_id`, `responsable_id` | **sí, y es ley**: el regente y el resguardo son del establecimiento |
| `inv_parametros` | `PRIMARY KEY (tenant_id)` (umbral de aprobación de ajustes) | sí, probablemente: una bodega chica no tiene el mismo umbral |
| `vta_parametros` | `PRIMARY KEY (tenant_id)` | sí |
| `clinica_horario` | una fila por `(tenant_id, dia_semana)` — **126 filas en 18 clínicas**, o sea 7 por clínica | **sí**: cada local abre a su hora |
| `configuracion_notificaciones` | `UNIQUE (tenant_id)` | parcialmente: el número de WhatsApp y el remitente son por sede; los días de aviso, de la clínica |
| `clinica_apariencia` | `PRIMARY KEY (tenant_id)` | no: la marca es de la cadena |
| `crm_politicas`, `fid_referidos_config`, `app_cli_reservas_config`, `app_retos_config`, `exp_parametros_clinicos`, `fin_reparto` | una por clínica | no, salvo `fin_reparto` (el reparto de gastos **por metros** es por local) |
| `vta_serie_calculo`, `analisis_calculos` | una por clínica | se recalculan; con sede pasan a ser por sede **y** consolidadas |

### 1.2 Las numeraciones consecutivas

Tres, y las tres son por clínica:

| Tabla | Restricción | Qué pasa con dos sedes |
|---|---|---|
| `vta_cuentas` | `UNIQUE (tenant_id, numero)` | dos cajas en dos locales **pelean por el siguiente número**. Ya hay un pendiente abierto sobre esta numeración (tarea 58) |
| `inv_ordenes_compra` | `UNIQUE (tenant_id, numero)` | lo mismo con las órdenes de compra |
| `clinica_numeraciones` | una fila por `(tenant_id, documento)` con `siguiente` | el contador es uno por documento y por clínica |
| `pacientes` / `casos` | `UNIQUE (tenant_id, numero_expediente)` | **correcto así**: el expediente es de la clínica, no del local. No tocar |

### 1.3 Módulo por módulo

| Módulo | Dónde supone un local | Archivo / tabla |
|---|---|---|
| **Agenda** | `salas` **no tiene sede** (`017_agenda_citas.sql:19`, con la nota de diseño que lo dice); `agenda_equipos` igual; `horarios_configuracion` es por médico, no por médico-y-sede; `clinica_horario` es uno por clínica; al pedir cita no se elige local | `salas`, `agenda_equipos`, `horarios_configuracion`, `clinica_horario`, `clinica_excepciones`, `citas`, `frontend/src/pages/agenda/*` |
| **Caja** | `vta_cajas` tiene el código de Hacienda pero no sede; `vta_sesiones_caja` cuelga de la caja (**hereda bien**); el arqueo cuelga de la sesión (**hereda bien**); `vta_parametros` y los topes de descuento son por clínica | `vta_cajas`, `vta_sesiones_caja`, `vta_arqueo_lineas`, `vta_topes_descuento`, `vta_movimientos_efectivo` |
| **Facturación** | **`fact_emisores UNIQUE(tenant_id)`**: una clínica = un emisor. Los consecutivos son por `(emisor, sucursal, terminal, tipo)` — **el modelo de Hacienda ya soporta varias sucursales**; lo que no soporta es la tabla de emisores | `fact_emisores`, `fact_consecutivos`, `facturacion/claveConsecutivo.ts`, `facturacion/emision.ts` |
| **Inventario** | las existencias viven en `inv_lotes (producto, bodega)` — **la bodega es el eje y hereda bien**; los traslados entre bodegas ya existen y ya están ligados; lo que falta es **de qué sede es cada bodega** (hoy texto) y el concepto de **bodega central** | `inv_bodegas.sede`, `inv_lotes`, `inv_movimientos`, `inventario/movimientos.ts`, `inv_parametros` |
| **Controlados** | `ctl_configuracion` es una por clínica, con **una** bodega de resguardo y **un** responsable. El libro (`ctl_libro`) cuelga de bodega/atención. **Legalmente el libro es por establecimiento**, con su regente | `ctl_configuracion`, `ctl_libro`, `ctl_arqueos`, `cmp_permisos` (los permisos del local), `personal_credenciales` |
| **Compras** | `inv_ordenes_compra` tiene `bodega_id` (**hereda bien**) pero numeración por clínica; no hay compra consolidada ni reparto a sedes | `inv_ordenes_compra`, `inv_proveedores` |
| **Personal y permisos** | `persona_roles` y `rol_permisos` no tienen sede: un recepcionista tiene los mismos permisos en los dos locales; `personal_turnos` es por persona y fecha, sin local | `persona_roles`, `rol_permisos`, `tenant_rol_permiso`, `personal_turnos`, `backend/src/permisos.ts` |
| **Precios** | `inv_servicios.precio` e `inv_productos` tienen **el** precio; **pero ya existe `inv_listas_precio` + `inv_lista_precio_items`**, que es el vehículo natural para precio por sede sin tocar el catálogo | `inv_servicios`, `inv_listas_precio`, `inv_precios_historial` |
| **Reportes y dashboards** | todo agrupa por `tenant_id`: `metricas/clinica`, resultados, rentabilidad, salud del negocio | `backend/src/routes/metricas.routes.ts`, `resultados.routes.ts`, `finanzas/*` |
| **Estacionalidad** | **ya es genérica**: `est_indices`/`est_pronosticos` tienen `alcance` + `alcance_clave` con valores `producto`, `linea`, `categoria`, `total`. La migración 183 lo anotó: «si algún día hay sede, se agrega acá y a la serie» | `est_*`, `183_ventas_estacionalidad_proyeccion.sql:44` |
| **Asesor** | las herramientas consultan por clínica; no puede comparar sedes porque no hay dimensión | `backend/src/asesor/herramientas.ts` |
| **CRM, campañas y avisos** | `crm_zonas` existe (zonas de clientes) pero no es sede; los segmentos no pueden filtrar por sede; los avisos no dicen de qué local son; el WhatsApp asistido (punto 12) tiene **un** número por clínica | `crm_segmentos`, `crm_campanas`, `crm_zonas`, `wa_configuracion_tipo`, `configuracion_notificaciones.whatsapp_numero` |
| **App del cliente** | `app_cli_reservas_franjas` es por servicio y médico, sin sede; los banners son por clínica; no se elige sucursal al reservar | `app_cli_reservas_*`, `app_banners` |
| **Configuración de la clínica** | `tenants.direccion`, `telefono`, `logo_url`, `zona_horaria`, `nombre_fiscal`: **los datos del local están en la clínica** | `tenants`, `clinica_apariencia` |

---

## 2. El modelo propuesto

### 2.1 La tabla

```
sedes
  id, tenant_id, codigo, nombre,
  direccion, telefono, whatsapp_numero,
  zona_horaria,                      -- una cadena puede cruzar husos
  codigo_sucursal_hacienda CHAR(3),  -- el «001» de la clave
  es_principal BOOLEAN,              -- exactamente una por clínica
  activo
  UNIQUE (tenant_id, codigo)
  -- índice único parcial: una sola principal por clínica
```

`es_principal` no es un adorno: es **a dónde va lo que no dice de qué sede es** —un cliente, un
expediente, un reporte histórico— y lo que permite que una clínica de un solo local no cambie en
nada.

### 2.2 Qué cuelga de la sede y qué se queda en la clínica

**De la sede** (una columna `sede_id` y un filtro):

- `salas`, `agenda_equipos`, `clinica_horario`, `clinica_excepciones`;
- `inv_bodegas` (reemplazando el texto `sede`), y con ella **todas** las existencias y los
  movimientos, que ya cuelgan de la bodega;
- `vta_cajas`, y con ella las sesiones, los arqueos y los movimientos de efectivo;
- `ctl_configuracion` (pasa de `PK (tenant_id)` a `PK (tenant_id, sede_id)`), `cmp_permisos`;
- `vta_parametros`, `inv_parametros`, `fin_reparto_metros`;
- las tres numeraciones: `vta_cuentas`, `inv_ordenes_compra`, `clinica_numeraciones`;
- `citas` y `atenciones`: **en qué sede se atendió**. No es redundante con la sala —una atención sin
  sala existe— y es lo que permite el reporte por sede;
- `vta_cobros` / `fact_comprobantes`: **dónde se cobró**. Hoy se deduce de la caja; conviene
  guardarlo, porque una caja puede mudarse de local y el comprobante ya se emitió.

**De la clínica** (sin `sede_id`, y es deliberado):

- **`propietarios`, `pacientes` y todo el expediente.** Es la razón de ser de este modelo: un cliente
  que se atiende en dos sedes es un cliente, con una historia. La alternativa —una clínica por
  sucursal— parte el expediente y es exactamente lo que no se quiere vender;
- el **catálogo** (`inv_productos`, `inv_servicios`, `medicamentos`): un producto es el mismo en
  todos los locales. Lo que cambia por sede es **el precio y la existencia**, y los dos ya tienen su
  vehículo (`inv_listas_precio`, `inv_lotes`);
- la **marca** (`clinica_apariencia`), los agentes de IA, el crédito y la suscripción;
- los **consentimientos y las preferencias de contacto** del cliente: son del cliente, no del local.

### 2.3 Cómo se elige la sede en la interfaz

- **Un selector en el marco** (`AppShell`), al lado del nombre de la persona, con la sede activa
  guardada **por persona** (`personas.sede_preferida_id`) igual que hoy se guarda la pantalla de
  entrada y el aviso sonoro. Ese es el patrón que ya existe y no hay que inventar otro.
- Las pantallas de **trabajo diario** (agenda, caja, inventario, bandeja de WhatsApp) **filtran por
  la sede activa**.
- Las pantallas de **cliente y expediente** NO filtran: el cliente es de la clínica.
- Los **reportes** llevan un selector propio «Todas las sedes / esta sede», porque ahí la pregunta
  es justamente comparar.
- **Una clínica de un solo local no ve el selector.** Con una sola sede, el control no se dibuja: un
  selector de una opción es ruido.

### 2.4 Permisos por sede

La forma más barata que respeta el modelo actual: una tabla `persona_sedes (persona_id, sede_id)` y
**un permiso nuevo** `sedes.todas` para los roles de cadena (dirección, contador). El resto de los
permisos no cambia: lo que cambia es **sobre qué sedes** se aplican. `permisos.ts` resuelve hoy en un
solo punto, así que el filtro entra ahí y no en 67 routers.

---

## 3. La migración de los datos existentes

Es simple **porque todas las clínicas tienen un solo local hoy**, y eso se midió: 4 bodegas con
`sede` NULL, 2 cajas con `sucursal = '001'`, 2 emisores con `sucursal = '001'`.

1. `INSERT INTO sedes` una fila por clínica: `codigo = 'PRIN'`, `nombre = tenants.nombre`,
   `direccion`/`telefono`/`zona_horaria` **copiados de `tenants`**, `codigo_sucursal_hacienda` del
   emisor si existe (si no, `'001'`), `es_principal = true`.
2. Cada tabla que recibe `sede_id` lo recibe **nulable**, se rellena con la sede principal, y
   **después** pasa a `NOT NULL`. En ese orden: con `NOT NULL` desde el principio, la migración
   falla en la primera tabla con filas.
3. Las tres numeraciones: el contador actual **pasa a la sede principal** con su valor, así que el
   siguiente número de Medicavet sigue siendo el siguiente. Ningún comprobante ya emitido se toca.
4. `inv_bodegas.sede` (texto): hoy está en NULL en las cuatro filas, así que **no hay nada que
   interpretar**. Si alguna clínica lo hubiera llenado, el texto se conserva como `nota_ubicacion` y
   no se intenta adivinar a qué sede corresponde.
5. **Medicavet en producción**: una sede, «Medicavet», con su dirección y teléfono actuales. Nada
   cambia en pantalla porque el selector no se dibuja con una sola sede. El respaldo previo y la
   prueba de que la aplicación responde son los del procedimiento habitual.

**Lo que hay que mirar antes de correrla en producción:** las FK nuevas tienen que nacer
`DEFERRABLE INITIALLY DEFERRED` o la purga de una clínica se vuelve a trabar — es exactamente el
punto 17 de esta misma cola.

---

## 4. El orden de construcción, en etapas que se despliegan solas

| # | Etapa | Qué incluye | Se puede desplegar sin el resto |
|---|---|---|---|
| **1** | **La base** | tabla `sedes`, la sede principal de cada clínica, `persona_sedes`, el permiso `sedes.todas`, el selector en el marco (oculto con una sola sede), la pantalla de administración de sedes | **sí**, y no cambia nada visible |
| **2** | **Inventario y bodegas** | `inv_bodegas.sede_id`, existencias por sede, traslados entre sedes, concepto de bodega central, `inv_parametros` por sede | sí. Es la etapa más grande y la que más depende de la 1 |
| **3** | **Caja** | `vta_cajas.sede_id`, numeración de cuentas por sede, `vta_parametros` por sede, arqueo por sede | sí |
| **4** | **Facturación** | según la decisión de §5.1: varias sucursales de un emisor (barato) o varios emisores (caro). Consecutivos ya soportan sucursal | sí, pero **después** de la 3 |
| **5** | **Controlados** | `ctl_configuracion` por sede, libro por establecimiento, regente por sede, `cmp_permisos` por sede | sí. **Tiene obligación legal detrás**, así que no se puede dejar a medias |
| **6** | **Agenda** | `salas`, `agenda_equipos`, `clinica_horario` y `clinica_excepciones` por sede; médicos por sede; elegir sede al pedir cita; `citas.sede_id` | sí |
| **7** | **Compras** | órdenes por sede, numeración por sede, compra consolidada con reparto | sí, después de la 2 |
| **8** | **Reportes, estacionalidad y asesor** | `alcance = 'sede'` en `est_*` (ya previsto), corte por sede en métricas y resultados, comparación entre sedes en el asesor | sí |
| **9** | **CRM, campañas, avisos y app** | segmento por sede, número de WhatsApp por sede, elegir sucursal en la app, banners por sede | sí |

**El orden no es negociable en dos lugares:** la 1 va primero (todo lo demás la necesita) y la 5
—controlados— no se puede empezar sin la 2, porque el resguardo es una bodega.

---

## 5. Lo que Miguel tiene que decidir

### 5.1 Facturación: ¿un emisor con varias sucursales, o varios emisores?

**Es la decisión más caras de las seis**, y no es técnica: es de Hacienda y del contador.

- **Un emisor, varias sucursales** (el `001`, `002`… de la clave): barato. `fact_consecutivos` ya es
  por `(emisor, sucursal, terminal, tipo)`, así que el modelo **ya lo soporta**. Lo único que cambia
  es que `fact_emisores` deja de ser `UNIQUE (tenant_id)` para poder tener… no: ni eso hace falta.
  **Un solo emisor y la sucursal por sede alcanza.**
- **Varios emisores** (cédulas jurídicas distintas por local): hay que romper `UNIQUE (tenant_id)`,
  manejar credenciales y certificados por emisor, y decidir con qué emisor factura cada caja.

**Recomendación:** empezar por la primera. Es lo que usan las cadenas con una sola razón social, y es
casi gratis. La segunda se agrega después sin rehacer la primera.

### 5.2 Precios: ¿únicos o por sede?

`inv_listas_precio` ya existe. La forma barata: **una lista de precios por sede**, y el precio del
catálogo como el de la lista principal. Decisión: si una cadena quiere precio único, no asigna
listas y no cambia nada.

### 5.3 Un cliente que se atiende en dos sedes

El modelo propuesto dice: **un cliente, un expediente**. Lo que hay que decidir es más fino:

- ¿la **cuenta corriente** es de la clínica o por sede? (propuesta: de la clínica — el cliente le
  debe a la cadena);
- ¿los **paquetes prepagados** se consumen en cualquier sede? (propuesta: sí, y es un argumento de
  venta);
- ¿el **saldo de caja chica** y los vales son por sede? (sí, sin duda).

### 5.4 Reportes: ¿consolidado, por sede, o los dos?

Los dos, y por eso los reportes llevan selector propio. Lo que hay que decidir es **qué ve cada
rol**: si el encargado de una sucursal ve los números de la otra. (Propuesta: no, salvo con
`sedes.todas`.)

### 5.5 Controlados

No es una decisión de producto sino una consulta legal: **el libro de controlados es por
establecimiento**, y cada establecimiento tiene su regente. Hay que confirmar con el Colegio y con
el Ministerio qué implica tener dos locales: ¿dos regentes?, ¿dos libros?, ¿un permiso por local?
`cmp_permisos` ya guarda los permisos del local, así que la estructura está — lo que falta es saber
qué exige la ley.

### 5.6 La zona horaria

`tenants.zona_horaria` es una por clínica, y toda la lógica de «hoy» en la zona de la clínica
(D-010, cerrado el 30 de noviembre) la usa. Una cadena en dos husos **rompe eso**. La propuesta
—`sedes.zona_horaria`— implica revisar cada lugar donde hoy se pregunta la zona de la clínica. **Es
el riesgo escondido de este trabajo**, y conviene decidir temprano si se soporta o si la cadena de
dos husos queda para después.

---

## 6. Riesgos

| Riesgo | Por qué | Cómo se mitiga |
|---|---|---|
| **La zona horaria por sede** | toca el cierre del día, la agenda, los avisos y todos los reportes (§5.6) | decidir en la etapa 1 si se soporta; si sí, un solo punto que resuelva «la zona de esta operación» |
| **El alcance se escapa** | 400 archivos del backend tocan `tenant_id`. Si el filtro por sede se escribe pantalla por pantalla, un día una pantalla muestra las dos sedes juntas y nadie lo nota | el filtro entra en `permisos.ts` y en los módulos de datos, **no** en los routers; y un verificador que recorra los endpoints de trabajo diario comprobando que filtran |
| **Las numeraciones** | dos cajas peleando por el siguiente número de cuenta es un choque real, no teórico | la etapa 3 incluye la numeración por sede; y ya hay un pendiente abierto sobre `vta_cuentas` (tarea 58) que conviene resolver junto |
| **Controlados a medias** | es una obligación legal: un libro mal llevado es un problema con el Ministerio, no un defecto | la etapa 5 no se despliega parcial |
| **La purga** | cada FK nueva sin `DEFERRABLE` vuelve a trabar el borrado de una clínica | el punto 17 de esta cola deja el verificador que lo cuida; las migraciones de sedes tienen que pasarlo |
| **Medicavet en medio** | la clínica piloto está arrancando el 16 | esto va en enero, después de estabilizar. La etapa 1 no cambia nada visible, pero igual no se toca antes |

---

## 7. Estimación por etapa

Son días de trabajo con verificación y manual, no líneas de código.

| Etapa | Estimación | Qué la hace grande o chica |
|---|---|---|
| 1 · La base | **0,5 – 1 día** | es una tabla, una migración de relleno y un selector. La mitad del trabajo es el verificador que comprueba que una clínica de un local no cambia |
| 2 · Inventario y bodegas | **1 – 1,5 días** | las existencias ya cuelgan de la bodega; el trabajo es el traslado entre sedes, la bodega central y las pantallas |
| 3 · Caja | **0,5 – 1 día** | las sesiones y el arqueo heredan de la caja. La numeración por sede es el riesgo |
| 4 · Facturación | **0,5 día** (un emisor) · **2 – 3 días** (varios emisores) | la diferencia es la decisión §5.1 |
| 5 · Controlados | **1 día** | el modelo es chico; lo que pesa es que no puede quedar a medias |
| 6 · Agenda | **1 día** | cuatro tablas y las pantallas de agenda, que son las más usadas |
| 7 · Compras | **0,5 día** | hereda de la bodega |
| 8 · Reportes, estacionalidad y asesor | **1 día** | `est_*` ya es genérico; el resto es agregar el corte |
| 9 · CRM, avisos y app | **1 día** | número de WhatsApp por sede, segmentos y elegir sucursal en la app |
| **Total** | **7 – 9 días** (con un emisor) · **9 – 11** (con varios) | la estimación inicial del backlog era de 4 a 7 días: **es optimista**, y la diferencia está en controlados, agenda y la zona horaria |

---

## 8. Lo que este relevamiento NO hizo

- **No miró las pantallas una por una.** Son 119 archivos en `frontend/src/pages`; el relevamiento
  fue por módulo y por tabla, que es donde está la decisión. Al construir cada etapa hay que revisar
  las pantallas de ese módulo.
- **No consultó la parte legal** de controlados ni la de Hacienda (§5.1 y §5.5). Son las dos cosas
  que pueden cambiar el orden de las etapas, y no se resuelven leyendo código.
- **No estimó el importador de Digital Vet** como argumento de venta para cadenas, que el backlog
  menciona: es otro trabajo.
