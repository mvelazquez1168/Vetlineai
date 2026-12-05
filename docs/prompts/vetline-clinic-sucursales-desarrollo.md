# Vetline Clinic — Soporte para varias sucursales (desarrollo, sin producción)

> Sesión 3 de Code. Worktree propio `..\vetplatform-sucursales`, rama `sucursales/desarrollo`,
> creada desde `integracion/2026-11-28`. Base: el relevamiento
> `docs/reportes/relevamiento-sucursales-2026-12-04.md` (léelo entero antes de empezar).

## Reglas de esta sesión — no negociables

1. **Nada va a producción.** No `git push` a ramas de despliegue, no SSH al servidor, no
   `docker compose` remoto, no tocar RDS, no unir esta rama a `integracion/*`. Medicavet arranca el
   lunes y esta rama no puede rozarlo. La unión la decide Miguel en enero.
2. **Base de datos propia.** Esta sesión usa una base local aparte, `vetplatform_sucursales`
   (copia de la base de desarrollo de la sesión 1 hecha con `pg_dump`/`pg_restore`). Nunca se
   corre una migración de esta rama contra la base de desarrollo de la sesión 1.
3. **Puertos propios** para backend y frontend, distintos de los de la sesión 1 (por ejemplo,
   backend 4100 y frontend 5180), con su propio `.env` en el worktree. Nada de esto se commitea con
   secretos.
4. **Migraciones en la serie 900** (`900_sedes.sql`, `901_…`). Se renumeran al unir. Así no chocan
   con las que la sesión 1 siga agregando.
5. **No se toca código compartido sin anotarlo**: cada cambio fuera de lo propio de sedes va en la
   sección «Cambios en código compartido» del avance, con archivo y motivo, para que la unión de
   enero sea revisable.
6. **Una clínica de un solo local no cambia en nada.** Es el criterio de aceptación transversal: con
   una sola sede, ninguna pantalla muestra selector ni columna nueva, y los números (cuentas,
   órdenes, consecutivos de Hacienda) siguen exactamente donde iban.
7. Las FK nuevas hacia `sedes` nacen `DEFERRABLE INITIALLY DEFERRED` (la purga de clínicas no se
   puede volver a trabar; ver punto 17 de la cola).
8. **Al cerrar cada etapa, traer integración a esta rama** (`git merge integracion/2026-11-28`),
   en un solo sentido: esta rama nunca se une hacia integración. En los conflictos manda lo de
   integración para el comportamiento de una clínica de una sola sede. Después, aplicar a
   `vetplatform_sucursales` las migraciones nuevas de integración, volver a correr los
   verificadores y anotar en el informe de la etapa qué trajo el merge y qué se resolvió.

## Seguimiento paso a paso

- Existe `docs/reportes/sucursales/avance.md` con **la lista completa de tareas de abajo**, cada
  una con su casilla `[ ]`, y arriba un bloque «Estado» con: tarea en curso, última terminada,
  bloqueos, fecha y hora.
- **Al terminar cada tarea**: marcar `[x]`, anotar en una línea qué quedó y cómo se probó, y hacer
  **un commit por tarea** con el código de la tarea al inicio del mensaje (`S2.3 Traslados entre
  sedes`). Así Miguel sigue el avance con `git log --oneline` y el archivo de avance.
- Al cerrar cada **etapa**: un informe corto `docs/reportes/sucursales/etapa-N.md` (qué se hizo,
  migraciones, verificador, capturas de la pasada visual, cambios en código compartido, lo que
  quedó pendiente) y el verificador de la etapa en verde.
- Si algo contradice este documento, obliga a una decisión irreversible o resulta mucho mayor que lo
  supuesto: se anota en «Bloqueos» del avance, se sigue con la siguiente tarea que no dependa de
  eso, y se reporta.

## Decisiones tomadas (sobre el §5 del relevamiento)

- **Facturación:** un emisor por clínica con **varias sucursales de Hacienda** (`001`, `002`…), una
  por sede. `fact_emisores` sigue `UNIQUE (tenant_id)`. Varios emisores queda fuera.
- **Precios:** precio del catálogo = precio de la sede principal; una sede puede tener una lista de
  precios propia (`inv_listas_precio`). Sin lista, usa el del catálogo.
- **Clientes:** cliente, paciente, expediente, consentimientos, cuenta corriente y paquetes
  prepagados son **de la clínica**; los paquetes se consumen en cualquier sede. Caja chica, vales y
  arqueos son **por sede**.
- **Reportes:** consolidado y por sede. Sin el permiso `sedes.todas`, una persona solo ve las sedes
  que tiene asignadas.
- **Controlados:** configuración, resguardo, responsable (regente) y libro **por sede**. Lo que la
  ley exija de más (permisos por local, un libro por establecimiento) se confirma aparte; la
  estructura queda lista para eso.
- **Zona horaria:** `sedes.zona_horaria` existe y se llena, pero **en esta fase toda la lógica de
  «hoy» sigue usando la zona de la clínica**. Una cadena en dos husos queda para después; se deja
  anotado en el informe dónde habría que cambiar (lista de llamadas a la zona de la clínica).

## Secuencia de tareas

### Etapa 0 — Preparación
- **S0.1** Worktree listo, dependencias instaladas, `.env` propio con puertos 4100/5180.
- **S0.2** Base `vetplatform_sucursales` creada como copia de la de desarrollo; el backend de esta
  sesión arranca contra ella y la app abre en el puerto propio.
- **S0.3** `docs/reportes/sucursales/avance.md` creado con todas las tareas; primer commit.
- **S0.4** Inventario de las llamadas a la zona horaria de la clínica y de cada `tenant_id` que
  hoy hace de «local» en las tablas del §2.2 del relevamiento (lista en el avance; sin cambiar
  código).

### Etapa 1 — La base
- **S1.1** Migración `900_sedes.sql`: tabla `sedes` (§2.1 del relevamiento), índice único parcial
  de una principal por clínica, RLS forzada, y la sede principal de cada clínica copiada de
  `tenants` (código de Hacienda del emisor si existe, si no `001`).
- **S1.2** `persona_sedes (persona_id, sede_id)`, permiso nuevo `sedes.todas` con su reparto de
  fábrica (dirección/administración sí), y todas las personas existentes asignadas a la sede
  principal.
- **S1.3** Resolución de sede en el backend: sede activa por solicitud (encabezado o preferencia
  `personas.sede_preferida_id`), validada contra `persona_sedes` o `sedes.todas`, en **un solo
  punto** (junto a `permisos.ts`), disponible como `req.sede`.
- **S1.4** Pantalla **Configuración › Sedes**: listar, crear, editar, desactivar (nunca la
  principal), con código de Hacienda, dirección, teléfono, WhatsApp, zona horaria. Asignar personas
  a sedes desde la ficha de la persona.
- **S1.5** Selector de sede en el marco (`AppShell`), guardado por persona, **oculto con una sola
  sede**.
- **S1.6** Verificador `npm run sedes-base` (una principal por clínica, RLS, clínica de una sede
  sin cambios, persona sin la sede no puede elegirla) y su entrada en la cadena. Informe de etapa.

### Etapa 2 — Inventario y bodegas
- **S2.1** `inv_bodegas.sede_id` (rellenado con la principal, luego `NOT NULL`); el texto `sede`
  se conserva como `nota_ubicacion`.
- **S2.2** Existencias, movimientos, kárdex y alertas de mínimo filtrados por la sede activa;
  vista consolidada para `sedes.todas`.
- **S2.3** Traslados entre bodegas de **distintas sedes**: salida y entrada ligadas, con estado
  «en tránsito» hasta que la sede destino recibe.
- **S2.4** Bodega central: marca `es_central` por clínica, desde donde se surte a las sedes.
- **S2.5** `inv_parametros` por sede (con la de la clínica como valor por defecto).
- **S2.6** Verificador `npm run sedes-inventario`, pasada visual con dos sedes en la clínica de
  prueba, informe de etapa.

### Etapa 3 — Caja
- **S3.1** `vta_cajas.sede_id`; sesiones, arqueos y movimientos de efectivo heredan de la caja.
- **S3.2** Numeración de cuentas (`vta_cuentas`) por sede, sin colisiones entre dos cajas de dos
  sedes; el contador actual pasa a la principal y el próximo número de cada clínica no cambia.
- **S3.3** `vta_parametros` y topes de descuento por sede; `vta_cobros.sede_id` guardado al cobrar.
- **S3.4** Verificador `npm run sedes-caja` (incluye dos cajas cobrando a la vez en dos sedes),
  pasada visual, informe de etapa.

### Etapa 4 — Facturación
- **S4.1** La sede toma su código de sucursal de Hacienda al emitir; consecutivos por
  `(emisor, sucursal, terminal, tipo)` como ya existe. `fact_comprobantes.sede_id` guardado.
- **S4.2** Validación: no se puede crear una sede con un código de sucursal repetido en la clínica.
- **S4.3** Verificador `npm run sedes-facturacion` contra el ambiente de pruebas de Hacienda **o**
  con el emisor simulado (nunca contra producción de Hacienda), informe de etapa.

### Etapa 5 — Medicamentos controlados
- **S5.1** `ctl_configuracion` pasa a `PK (tenant_id, sede_id)`; resguardo y responsable por sede.
- **S5.2** Libro de control, saldos, arqueos y envases abiertos por sede; la cadena de hash sigue
  intacta (verificar con `verificarIntegridad`).
- **S5.3** `cmp_permisos` por sede.
- **S5.4** Verificador `npm run sedes-controlados`, informe de etapa con la lista de lo que falta
  confirmar legalmente.

### Etapa 6 — Agenda
- **S6.1** `salas`, `agenda_equipos`, `clinica_horario` y `clinica_excepciones` por sede (horario
  por defecto copiado de la clínica).
- **S6.2** Médicos por sede (en qué sedes atiende cada uno y en qué horario).
- **S6.3** `citas.sede_id` y `atenciones.sede_id`; agenda filtrada por sede activa; al crear una
  cita se elige sede (preseleccionada la activa).
- **S6.4** Verificador `npm run sedes-agenda`, pasada visual, informe de etapa.

### Etapa 7 — Compras
- **S7.1** Órdenes de compra por sede con numeración por sede.
- **S7.2** Compra consolidada: una orden a un proveedor con reparto por sede al recibir.
- **S7.3** Verificador `npm run sedes-compras`, informe de etapa.

### Etapa 8 — Reportes, estacionalidad y asesor
- **S8.1** Selector «Todas las sedes / esta sede» en reportes, dashboards y salud del negocio.
- **S8.2** `alcance = 'sede'` en estacionalidad y proyección.
- **S8.3** Herramientas del asesor con filtro y comparación por sede.
- **S8.4** Verificador `npm run sedes-reportes` (la suma de las sedes = el consolidado), informe.

### Etapa 9 — CRM, avisos y app del cliente
- **S9.1** Segmentos y campañas filtrables por sede (sede de la última atención).
- **S9.2** Avisos y recordatorios firmados con la sede (dirección y teléfono de la sede de la cita).
- **S9.3** App del cliente: elegir sucursal al reservar, horarios y banners por sede.
- **S9.4** Verificador `npm run sedes-crm-app`, informe de etapa.

### Etapa 10 — Cierre
- **S10.1** Datos de demostración: Clinica Demo Vetline (solo en la base de esta sesión) con dos
  sedes, personal, bodegas, cajas y citas en ambas.
- **S10.2** Cadena `antes-del-despliegue` completa en verde en esta rama.
- **S10.3** Manual `docs/ayuda/sucursales.md`.
- **S10.4** Informe final `docs/reportes/sucursales/informe-final.md`: todo lo construido,
  migraciones 900+, cambios en código compartido, riesgos para la unión (renumeración, choques con
  lo que la sesión 1 haya hecho desde el 5 de diciembre) y los pasos propuestos para unir y
  desplegar **cuando Miguel lo decida**.
