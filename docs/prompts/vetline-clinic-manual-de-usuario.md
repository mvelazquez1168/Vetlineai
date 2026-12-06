# Vetline Clinic — Manual de usuario en HTML

> Sesión 4 de Code. Worktree propio `..\vetplatform-manual`, rama `manual/usuario`, creada desde
> `integracion/2026-11-28`. Es trabajo de documentación: **no se cambia el código de la aplicación**.

## Qué tiene que existir al final

Un **único archivo** `docs/manual/manual-de-usuario-vetline-clinic.html`, autocontenido (estilos,
scripts, imágenes e íconos dentro del archivo), que se abra con doble clic sin servidor ni conexión,
y que le permita a cualquier persona de una clínica —médico, recepción, administración, dirección—
aprender a usar Vetline Clinic y consultarlo después.

Junto al archivo, el generador que lo arma (`docs/manual/fuente/` + un guion `npm run manual`), para
que el manual se pueda regenerar cuando cambie el sistema sin reescribirlo a mano.

## Alcance: el sistema completo, incluido lo que todavía está en construcción

El manual describe **Vetline Clinic completo**, como si todo lo planificado ya estuviera hecho. Eso
incluye lo que hoy está en cola, en otra rama o por enviar. **En el manual no aparece ninguna nota
de estado**: ni «próximamente», ni «en desarrollo», ni «disponible en enero», ni fechas. Se escribe
en presente, igual que lo demás.

Fuentes de lo que todavía no está en `integracion` (léelas como especificación de cómo funciona):

- **Varias sucursales**: `docs/prompts/vetline-clinic-sucursales-desarrollo.md` y
  `docs/reportes/relevamiento-sucursales-2026-12-04.md`, y lo que ya haya en la rama
  `sucursales/desarrollo` (léela con `git show`/`git diff`, no la unas). El manual tiene un
  **capítulo propio de sucursales** (crear sedes, asignar personas, el selector de sede, qué es de
  cada sede y qué es de toda la clínica) y además, **en cada capítulo afectado** (agenda, caja,
  facturación, inventario, compras, controlados, reportes, CRM, app del cliente), una sección
  «Si la clínica tiene varias sedes». Una clínica de un solo local tiene que poder leer el manual
  sin tropezar con eso: las secciones de sedes van marcadas y se pueden saltar.
- **La cola** `docs/prompts/vetline-clinic-cola-de-prioridades-2026-12-03.md`, todos sus puntos,
  incluido el 26 completo (compra directa sin orden, la factura del proveedor ligada a la orden sin
  duplicar, cuentas por pagar automáticas) y el 27 (catálogo y buscador de productos).
- **Medicamentos controlados completo** (prompt 19 y su sección en `docs/prompts/backlog.md`): alta,
  edición y verificación de sustancias, asociación al producto, libro, envases abiertos, dispensa,
  arqueos, alertas y reportes.
- **WhatsApp asistido** (rama `vetline-clinic/20-whatsapp-asistido`), la validación de recetas con IA
  leyendo el expediente, los agentes de Vetline Ai habilitados por clínica y asignados por médico, y
  los demás prompts de `docs/prompts/` y pendientes de `backlog.md`.

Cómo se escriben esas partes:
- El paso a paso sale de la especificación y, donde ya haya código en una rama, del código.
- Donde la pantalla todavía no exista para capturarla, va un **diseño de la pantalla en SVG**, con el
  mismo aspecto de la aplicación (mismos colores, componentes y nombres de botones), con sus marcas
  numeradas igual que las capturas. Visualmente no se distingue como «pendiente».
- En la **fuente** del generador (no en el HTML) cada sección lleva una marca interna
  `origen: especificacion | sistema`, para que al terminar cada pieza se reemplacen los diseños por
  capturas reales y se compruebe el paso a paso. El informe final lista las secciones que siguen
  con origen `especificacion`.
- Si dos especificaciones se contradicen, manda la más reciente; anótalo en el avance.
- La regla «el manual no inventa» se aplica a lo que **no** está en ninguna especificación: eso va a
  `vacios-encontrados.md`.

## Para quién se escribe — la regla que manda sobre todas

El lector es **un médico veterinario o un recepcionista, no un contador ni un informático**.

- Todo término financiero, contable, fiscal o técnico se explica **la primera vez que aparece en cada
  sección**, en una frase llana y con un ejemplo de clínica, y además enlaza al glosario. Ejemplos de
  lo que hay que explicar y no dar por sabido: cuenta por pagar, cuenta por cobrar, saldo, conciliar,
  arqueo, kárdex, lote, bodega, existencia, costo promedio, margen, IVA, tarifa de IVA, código CABYS,
  comprobante electrónico, nota de crédito, receptor, emisor, consecutivo, tipo de cambio,
  devengado, flujo de caja, centro de costo, permiso, rol, módulo, registro, «ítem en la base»,
  catálogo, sincronizar, importar, segmento, campaña.
- Nada de jerga de desarrollo en el texto: ni «tenant», ni «endpoint», ni nombres de tablas. Se habla
  de lo que la persona ve en la pantalla, con **los mismos nombres de botones, menús y pestañas que
  muestra el sistema**, en negrita (**Inventario › Compras › Recibir**).
- Frases cortas, en segunda persona («Haga clic en…» o «Toca…»: elige uno y mantenlo), español de
  Costa Rica neutro.

## Contenido obligatorio

### 1. Arranque
- **Qué es Vetline Clinic** y cómo se relaciona con Vetline Ai (los agentes clínicos, «Abrir caso
  con IA», la validación de recetas).
- **Cómo entrar**, cambiar la contraseña, la pantalla de Inicio, el menú, el buscador, el asistente
  («Preguntarle al sistema», «¿Qué estoy viendo aquí?»), los avisos.
- **Puesta en marcha de una clínica, en orden**: la lista de lo que hay que configurar antes de
  poder operar (datos de la clínica, horario, personal y roles, salas, servicios y precios,
  productos y bodegas, emisor de facturación y CABYS, caja, plantillas de avisos…), cada paso con
  enlace a su sección y diciendo **qué deja de funcionar si se salta**.

### 2. Un capítulo por módulo
Recorre **todo el menú real** (sácalo de `AppShell` y de las rutas, no de memoria) y los módulos de
`tenantModulos.ts`. Indica en cada capítulo si el módulo hay que activarlo para la clínica. Cada
capítulo tiene, en este orden:

1. **Para qué sirve**, en dos o tres frases, y **quién lo usa**: qué roles y qué permisos hacen
   falta, y qué ve quien no los tiene.
2. **Antes de empezar**: lo que tiene que existir o estar configurado antes (por ejemplo, para
   facturar hace falta el emisor, el CABYS del servicio y una caja abierta), con enlaces.
3. **La pantalla**: una captura real con sus partes numeradas y una lista que explica cada número.
4. **Paso a paso de cada tarea**: numerado, un paso por acción, con lo que la persona ve después de
   cada paso, y al final **qué pasa en el resto del sistema** (por ejemplo, recibir una compra sube
   la existencia, crea la cuenta por pagar y escribe en el libro de controlados si el producto lo
   es), con enlaces a esos lugares.
5. **Cada campo de los formularios**: qué significa, si es obligatorio, un ejemplo de valor
   correcto y qué pasa si se deja vacío o se equivoca.
6. **Estados** (sugerida, aprobada, enviada, recibida, parcial, pagada, vencida…): qué significa
   cada uno y cómo se pasa de uno a otro, con un diagrama simple cuando haya más de tres.
7. **Errores y mensajes frecuentes**: el texto exacto del mensaje, por qué aparece y cómo se
   resuelve.
8. **Preguntas frecuentes** del módulo.
9. **Relacionado**: enlaces a las funciones vecinas.

### 3. Procesos de punta a punta
Además de los capítulos por módulo, recorridos completos que cruzan módulos, con la secuencia y sus
dependencias. Como mínimo:
- un día de recepción (agendar, confirmar, recibir al paciente, cobrar);
- una consulta completa (abrir la atención, examen, estudios, receta con o sin validación de IA,
  vacunas, cierre, cobro, factura, recordatorio que se genera);
- una cirugía u hospitalización con presupuesto, consentimiento firmado, insumos y cobro;
- comprar mercadería (con orden, desde la factura electrónica del proveedor, y la compra directa si
  existe), recibirla y pagarle al proveedor;
- cerrar la caja del día (arqueo) y el cierre del mes en finanzas;
- vender un paquete prepagado y consumirlo;
- una campaña o un recordatorio a clientes y cómo se ven las respuestas;
- dar de alta a una persona del equipo con su rol;
- la app del cliente (qué ve el dueño de la mascota y qué controla la clínica);
- medicamentos controlados (desde dar de alta la sustancia hasta el libro y el arqueo).

Cada proceso empieza con un **esquema visual** de los pasos (un diagrama hecho en SVG dentro del
archivo) y cada paso enlaza a la tarea detallada de su capítulo.

### 4. Glosario
Todos los términos del manual, en orden alfabético, cada uno con: definición llana, ejemplo de
clínica, dónde aparece en el sistema (enlaces) y términos relacionados. Parte de
`docs/ayuda/glosario.md` y amplíalo. **En el texto, cada término del glosario se marca**: al pasar
el cursor muestra la definición corta, y al hacer clic lleva a la entrada completa.

### 5. Atajos y consulta rápida
- **Atajos de teclado del sistema**: sácalos del código (paleta de comandos, `PaletaComandos.tsx`,
  `AppShell.tsx`, los modales y el expediente) — tecla, dónde funciona y qué hace. No inventes
  ninguno.
- **«¿Cómo hago…?»**: un índice de tareas escritas como las diría una persona («¿Cómo anulo una
  factura?», «¿Cómo le cambio el dueño a una mascota?», «¿Cómo registro que ya le pagué a un
  proveedor?») que lleva directo al paso a paso.
- **Dónde está cada cosa**: la ruta de menú de cada pantalla.

## Navegación y diseño del archivo

- **Página principal** con **tarjetas grandes, una por módulo** (ícono, nombre y una línea de para qué
  sirve), que llevan al capítulo; debajo, tarjetas para «Puesta en marcha», «Procesos de punta a
  punta», «Glosario», «Atajos» y «¿Cómo hago…?». Desde cualquier parte del manual se vuelve a la
  principal con un clic.
- Menú lateral fijo con el índice (capítulos plegables), migas de pan arriba, botón «volver arriba».
- **Buscador tipo navegador**, siempre visible arriba y también con `Ctrl+K`/`Ctrl+F` dentro del
  manual, sin servidor:
  - busca palabras o temas en títulos, texto, campos, mensajes de error, glosario y «¿Cómo hago…?»,
    sin importar tildes ni mayúsculas, y tolera errores de escritura leves;
  - muestra los resultados mientras se escribe, agrupados por capítulo, cada uno con su título, la
    ruta (capítulo › sección) y un fragmento con la palabra resaltada;
  - **cada resultado es un vínculo** que lleva a ese punto exacto del manual y deja la palabra
    resaltada en el texto, con «anterior / siguiente» para recorrer las coincidencias;
  - se maneja con el teclado (flechas y Enter).
- **Enlaces internos en todas partes**: cuando un texto menciona otra función, enlaza a ella. Ningún
  enlace roto: el generador lo comprueba y falla si hay uno.
- Recuadros con estilo propio para **Antes de empezar**, **Importante**, **Consejo** y
  **Esto no se puede deshacer**.
- Se imprime bien (hoja de estilos de impresión, sin el menú lateral) y se lee bien en un celular.
- **Colores del libro de marca de GastroCare Vet** (la marca de la familia, tal cual, sin modificarla):
  turquesa `#23B3B1` (color principal: títulos, enlaces, menú activo), azul oscuro `#102F59` (texto
  de títulos y el menú lateral), coral `#F47676` (avisos de «Importante» y «Esto no se puede
  deshacer»), violeta `#8012FF` (acentos y el glosario, con moderación) y marfil `#FCF9F6` (fondo).
  Tipografía **Montserrat** para todo el texto (incrustada o con la familia de respaldo del sistema
  si no se puede incrustar). Verifica el contraste del texto sobre cada color (mínimo AA). **No uses
  el isotipo de GastroCare Vet** (el perro y el gato con el sistema digestivo): es de la especialidad
  de gastroenterología, no de Vetline Clinic. Arriba va el nombre «Vetline Clinic · Manual de
  usuario» como texto.

## Capturas de pantalla

- Son **capturas reales** de la aplicación, tomadas con Playwright en tu ambiente local, sobre
  **Clinica Demo Vetline** con datos de demostración anonimizados. Ningún dato real de Medicavet ni
  de ningún cliente.
- Ancho de 1280 px, comprimidas (WebP o JPEG de calidad media), incrustadas en el HTML. Que el
  archivo final no pase de 40 MB; si se pasa, baja la calidad antes que quitar capturas.
- Las capturas de pantallas principales llevan **marcas numeradas** superpuestas (hechas en SVG
  sobre la imagen, no pintadas en ella) que coinciden con la lista de la sección.
- Una captura por pantalla principal, por modal importante y por cada estado que cambie la pantalla
  de forma notable. Donde haga falta mostrar un flujo, una secuencia de capturas.

## Exactitud — cómo se escribe cada sección

1. Lee el código de la pantalla y sus rutas, el texto de ayuda que ya existe en `docs/ayuda/` (79
   archivos) y las explicaciones del asesor.
2. **Ejecuta cada paso a paso de verdad** con Playwright en el ambiente local antes de escribirlo, y
   escribe lo que pasó, no lo que el código parece prometer. Lo que todavía solo existe como
   especificación se escribe desde ella (ver «Alcance»).
3. Si una función no existe en el sistema **ni en ninguna especificación** (ver «Alcance»), **el manual
   no la inventa**: describe lo que hay. Lo que encuentres incompleto o confuso va a `docs/manual/vacios-encontrados.md` (pantalla,
   qué se esperaba, qué pasa) y **no se corrige**: no es trabajo de esta sesión.
4. Las pantallas internas de la plataforma (administración de Vetline, galería de componentes,
   herramientas de desarrollo) no van en el manual.

## Reglas de la sesión

1. **Nada va a producción** y no se toca el código de la aplicación. Solo se escribe en
   `docs/manual/` y en el guion generador. No se une esta rama a `integracion/*`.
2. **Ambiente propio**: base local `vetplatform_manual` (copia de la de desarrollo con
   `pg_dump`/`pg_restore`) y puertos propios distintos de los de las sesiones 1, 2 y 3 (por
   ejemplo, backend 4300 y frontend 5190). Las tareas que se ejecutan para escribir el manual
   crean datos solo en esa base.
3. Antes de empezar cada parte grande, trae lo nuevo de integración (`git merge
   integracion/2026-11-28`) para documentar el sistema como está.

## Seguimiento paso a paso

- `docs/manual/avance.md` con la lista de tareas de abajo, cada una con su casilla, y arriba un
  bloque «Estado» (tarea en curso, última terminada, bloqueos, fecha y hora, tamaño actual del
  archivo, cantidad de capturas y de entradas del glosario).
- **Un commit por tarea**, con su código al inicio del mensaje (`M3.4 Capítulo Caja`).
- Después de cada capítulo, el HTML se regenera y se puede abrir: Miguel puede ir leyendo lo que ya
  está.

## Secuencia de tareas

**Etapa 0 — Preparación**
- M0.1 Worktree, dependencias, ambiente propio (base y puertos) y Clinica Demo Vetline con datos de
  demostración suficientes para todas las capturas.
- M0.2 Inventario del sistema: menú completo, rutas, módulos, permisos por rol, atajos de teclado, y
  la lista de capítulos y procesos resultante. Va al avance.
- M0.3 Generador: esqueleto del HTML con el diseño (colores, tipografía, menú lateral, buscador,
  recuadros, glosario con ventanitas, estilos de impresión y de celular), comprobación de enlaces
  rotos y captura automática con marcas numeradas. Un capítulo de muestra completo para fijar el
  formato.

**Etapa 1 — Arranque**: M1.1 Qué es y cómo entrar · M1.2 Inicio, menú, buscador, asistente y avisos ·
M1.3 Puesta en marcha de una clínica, en orden.

**Etapa 2 — Clínica**: un capítulo por cada uno, con sus tareas M2.x: agenda y citas; clientes y
pacientes; expediente y atención; receta y validación con IA; vacunas y desparasitaciones;
estudios y laboratorio; imágenes y documentos; consentimientos; certificados; hospitalización y
cirugía (si existe como módulo); Abrir caso con IA.

**Etapa 3 — Operación y dinero**: M3.x caja y cobros; presupuestos; paquetes prepagados; descuentos;
facturación electrónica (emitidos y recibidos); inventario (catálogo, bodegas, movimientos,
conteos, alertas); compras y proveedores; medicamentos controlados; finanzas (cuentas por pagar,
gastos, cobranza, cierre del mes).

**Etapa 4 — Clientes y crecimiento**: M4.x CRM (bandeja, segmentos, campañas, por recuperar);
recordatorios y envíos; fidelización y referidos; app del cliente (banners, comparte y gana, pagos,
asistente); WhatsApp (si está en la rama); chat del equipo.

**Etapa 4b — Varias sucursales**: M4b.1 capítulo de sucursales · M4b.2 las secciones «Si la clínica
tiene varias sedes» en cada capítulo afectado (agregarlas también a los capítulos ya escritos).

**Etapa 5 — Gestión**: M5.x reportes y dashboards; salud del negocio; estacionalidad y proyección;
resultados y rentabilidad; simulador; asesor de gestión; personal, roles, turnos y comisiones;
configuración de la clínica; cumplimiento y auditoría; migración e historial importado.

**Etapa 6 — Transversales**: M6.1 los procesos de punta a punta del §3 · M6.2 glosario completo con
las marcas en el texto · M6.3 atajos y «¿Cómo hago…?» · M6.4 «Dónde está cada cosa».

**Etapa 7 — Cierre**: M7.1 revisión de lenguaje (busca términos técnicos sin explicar y jerga de
desarrollo) · M7.2 enlaces, buscador, impresión y celular comprobados con capturas de Playwright ·
M7.3 `vacios-encontrados.md` completo · M7.4 informe final `docs/manual/informe.md`: qué cubre, qué
no, tamaño, cómo regenerarlo.
