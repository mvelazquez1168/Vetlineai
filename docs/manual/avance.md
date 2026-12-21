# Manual de usuario de Vetline Clinic — avance

## Estado

| | |
|---|---|
| **Tarea en curso** | — (informe entregado) |
| **Última terminada** | M9 — Actualización del 14 de diciembre (281 commits) |
| **Fecha y hora** | 2026-12-14 23:45 (Costa Rica) |
| **Tamaño del archivo** | 13,60 MB |
| **Capturas** | 175, más 14 esquemas |
| **Entradas del glosario** | 115 |

### Bloqueos

Ninguno.

### Resuelto

- **2026-12-06 — El encargo de corregir el V-011 y el V-010 era de la sesión 1** y se pegó en esta
  ventana por error. Confirmado por Miguel: esta sesión **no toca el código**; la sesión 1 hace el
  arreglo apoyándose en el relevamiento que quedó hecho acá,
  [`relevamiento-v011-hoy-en-utc.md`](relevamiento-v011-hoy-en-utc.md) (cero columnas
  `timestamp without time zone`, el punto único probado, la zona ya disponible en la sesión, el
  inventario de los 147 cortes por día y los dos efectos de borde a decidir antes).

### Cambios del prompt ya incorporados

- **2026-12-06, «Alcance»** (commit `6741bc4`): el manual describe el sistema completo, con varias
  sucursales y todo lo que está en cola o en otras ramas, en presente y sin notas de estado. Se
  agregó la etapa 4b. Ya está en la lista de tareas de abajo.
- **2026-12-06, «Navegación y diseño»** (commit `963faca`): página principal con tarjetas grandes
  por módulo y buscador tipo navegador con resultados que son vínculos y dejan la palabra
  resaltada. Llegó con M0.3 todavía abierta, así que entró **dentro de M0.3** y no hizo falta una
  M0.3b: el esqueleto ya nació con las dos cosas.

### Contradicciones entre especificaciones

Ninguna encontrada todavía. Cuando una aparezca, acá queda anotada y manda la más reciente.

---

## Secuencia de tareas

### Etapa 0 — Preparación
- [x] **M0.1** Worktree, dependencias, ambiente propio (base y puertos) y Clinica Demo Vetline con
  datos de demostración suficientes para las capturas → `docs/manual/ambiente/`
- [x] **M0.2** Inventario del sistema → `docs/manual/inventario-del-sistema.md`
  *Levantado en el navegador con las ocho personas, no leyendo el código: 5 grupos y 32 opciones de
  menú, quién ve cada una, 62 pantallas con su título y sus pestañas reales, y los 10 atajos de
  teclado probados uno por uno. De ahí salieron 5 de los 8 vacíos anotados.*
- [x] **M0.3** Generador, esqueleto y capítulo de muestra
  *`npm run manual` arma el HTML autocontenido (tipografía Montserrat incrustada, portada de
  tarjetas, menú plegable, migas, buscador tipo navegador con resaltado, recuadros, glosario con
  globos, impresión y celular). Falla si hay un enlace roto, un término sin definir, una captura
  que falta o un par de colores por debajo de AA. `npm run capturar` toma las capturas y calcula
  las marcas numeradas por selector. Probado en el navegador sobre el archivo generado.*

### Etapa 1 — Arranque
- [x] **M1.1** Qué es Vetline Clinic y cómo entrar
  *Es el capítulo de muestra de M0.3: fija el formato de los capítulos. Cuatro capturas reales y
  los cuatro mensajes de error recorridos de verdad.*
- [x] **M1.2** Inicio, el menú, el buscador y el asistente
  *Diez capturas con tres roles distintos. La tabla de quién ve cada opción del menú sale del
  recorrido de M0.2, no de memoria, y los diez atajos de teclado se probaron uno por uno. Dos
  defectos nuevos anotados: V-009 (los avisos del plan muestran el código interno) y V-010 (solo
  quien administra ve el nombre y el logo de la clínica).*
- [x] **M1.3** Puesta en marcha de una clínica, en orden
  *Doce pasos en orden, cada uno con qué deja de funcionar si se salta. Siete capturas de las
  pantallas de configuración reales, incluida la lista «¿Se puede facturar ya?» que el propio
  sistema lleva. Los enlaces a capítulos que todavía no existen usan la marca diferida
  (`cap:agenda?`): hoy se ven como el nombre de la pantalla en negrita y se vuelven enlaces solos
  el día que el capítulo exista; el generador informa cuántos quedan.*

### Etapa 2 — Clínica
- [x] **M2.1** Agenda y citas
  *Nueve capturas con recepción y el esquema de los siete estados de una cita, sacado de la tabla
  de transiciones que comparten el frontend y el backend. Dos defectos nuevos: V-011 («hoy» en
  Inicio es el día del servidor, no el de la clínica — la misma pantalla dice «sábado 5» y cuenta
  la cita del domingo 6) y V-012 («Dia» sin tilde).*
- [x] **M2.2** Clientes y pacientes
  *Siete capturas: los dos ficheros, los dos formularios de alta, la ficha del cliente con sus seis
  pestañas y la ficha del paciente con su franja de alertas y sus doce pestañas. Dos hallazgos
  menores sumados a los que ya estaban: «Linea de tiempo» sin tilde en la ficha del propietario
  (V-012) y dos rutas más que caen por el mismo guardián del V-010, una de ellas «mi correo».*
- [x] **M2.3** Expediente y atención
  *Se abrió una atención de verdad sobre Toby y se recorrió entera antes de escribirla: los seis
  atajos `Alt+letra` probados uno por uno —los seis abren su panel—, y tanto `Alt+C` como `F4`
  abren el cierre, así que el manual nombra los dos. El cuadro de «qué pasa al cerrar» sale del
  resumen que el propio sistema muestra antes de firmar.*
- [x] **M2.4** Receta y validación con IA
  *Se recetó de verdad: amoxicilina 15 mg/kg sobre Toby, que tiene la creatinina alta y una
  enfermedad renal crónica. La revisión con IA devolvió 4 observaciones críticas y 1 de precaución,
  cada una con el dato del expediente del que sale. El capítulo explica la diferencia entre la
  alerta por sustancia y la de grupo farmacológico, que es lo que el aviso amarillo del panel
  advierte que no pudo comprobar.*
- [x] **M2.5** Vacunas y desparasitaciones
  *Cuatro capturas de los paneles reales. Lo que el capítulo separa con cuidado: el lote es
  obligatorio y por qué; «sin registro» no es «vencido»; y un preventivo histórico no cobra ni
  mueve inventario, que es el error caro de cargarlo como una aplicación normal.*
- [x] **M2.6** Estudios y laboratorio
  *Tres capturas. El capítulo separa **Estudios** de **Analítica**, que contestan preguntas
  distintas: qué decía el informe del martes, contra si la creatinina viene subiendo. Un hallazgo
  de ortografía: cinco palabras sin tilde en una sola frase de esa pestaña (V-012).*
- [x] **M2.7** Imágenes y documentos
  *Una captura. Lo que el capítulo deja claro: varias pestañas del expediente son la misma línea
  de tiempo con otro filtro —lo dice el propio sistema—, así que lo que se aprende en una sirve en
  todas.*
- [x] **M2.8** Consentimientos
  *Dos capturas. Lo que el capítulo subraya: el consentimiento guarda el texto tal como se firmó, y
  el sistema no esconde los que quedaron «sin firma válida» — los deja a la vista con el motivo.*
- [x] **M2.9** Certificados
  *El certificado de vacunas: se emite y se descarga en un solo paso, se le manda al cliente y
  cualquiera puede verificarlo sin entrar al sistema. Revocar sí es irreversible; quedar viejo no
  es motivo para revocar.*
- [x] **M2.10** Hospitalización y cirugía
  *Describe lo que hay —la marca de estancia sobre la atención abierta— y dice explícitamente lo
  que no hay: no existe hoja de hospitalización ni tablero de internados, ni construida ni
  especificada (V-013). El recorrido de una cirugía va de punta a punta, en diez pasos.*
- [x] **M2.11** Abrir caso con IA
  *Tres capturas, una de ellas con «Qué le llega al agente» desplegado: los siete bloques que van y
  la línea que encabeza la lista — «Nada del dueño: ni nombre, ni teléfono, ni correo, ni
  identificación».*

### Etapa 3 — Operación y dinero
- [x] **M3.1** Caja y cobros
  *Seis capturas con el rol de caja. Encontrado y verificado el V-015: a la pantalla de cobro se
  puede llegar sin la sesión —desde el buscador y desde «Nueva venta» del tiquete— y entonces no
  cobra, con la caja abierta y la cuenta cargada.*
- [x] **M3.2** Presupuestos *(y encargos)*
  *Se escribió como «Presupuestos y encargos»: son las dos pantallas de lo prometido que todavía
  no es una venta, comparten pestaña y se leen juntas. El encargo reserva stock, y lo reservado no
  se le puede vender a otro — el intento falla nombrando al cliente que lo espera.*
- [x] **M3.3** Paquetes prepagados
  *Lo que el capítulo insiste: la plata de un paquete entró pero no se ganó todavía. Y el
  versionado — un paquete vendido no se edita, nace una versión nueva y la vieja conserva a sus
  clientes.*
- [x] **M3.4** Descuentos
  *El tope es el menor de tres (producto, rol, clínica), «vacío» no es «sin límite», y dos motivos
  piden autorización siempre. La tabla de motivos con su código de Hacienda sale de la pantalla.*
- [x] **M3.5** Facturación electrónica (emitidos y recibidos)
  *Cuatro capturas. Los siete estados en Hacienda con qué hacer en cada uno, y la idea que más
  tranquiliza al mostrador: un comprobante pendiente de transmitir no bloquea la venta.*
- [x] **M3.6** Inventario (catálogo, bodegas, movimientos, conteos, alertas)
  *Siete capturas. Lo que el capítulo insiste: las existencias solo se mueven con un movimiento
  registrado, elegir bien el tipo importa —una rotura cargada como «ajuste negativo» desaparece
  del reporte de mermas—, y «bajo el mínimo» no es «en punto de reorden»: el primero es que ya es
  tarde.*
- [x] **M3.7** Compras y proveedores — **origen mixto**
  *Primer capítulo que mezcla lo construido con lo especificado: la orden sugerida y la recepción
  salen de la pantalla; la compra directa, la factura sin XML, el enlace orden↔factura y las
  órdenes armadas a mano salen del punto 26 de la cola. La compra directa lleva un diseño en SVG
  con el aspecto de la aplicación, como pide el alcance.*
- [x] **M3.8** Medicamentos controlados — **origen mixto**
  *Tres capturas. La idea que ordena el capítulo: el libro no se edita, cada asiento encadena con
  el anterior y el sistema lo verifica. Un error se corrige con un ajuste, nunca editando. El
  resto —dispensa con formulario, envases abiertos, alertas y reportes— sale del prompt 19.*
- [x] **M3.9** Finanzas (cuentas por pagar, gastos, cobranza, cierre del mes)
  *Cinco capturas, tomadas con el contador para que se vea su vista de solo lectura. Lo que el
  capítulo destaca: las cuentas por pagar nacen solas al recibir la compra, el SINPE se concilia
  cobro por cobro y no por el total —un cobro que no llegó cuadra con la caja y no con el banco—,
  y la lista de deudores es por receptor de la factura, que puede no ser el dueño del paciente.*

### Etapa 4 — Clientes y crecimiento
- [x] **M4.1** CRM (bandeja, segmentos, campañas, por recuperar)
  *Cinco capturas. Lo que distingue a este módulo y el capítulo rescata: no se atribuye ventas que
  no provocó —mientras nadie contacte desde el CRM, dice que no puede medirse—, un segmento es una
  regla y no una lista, y «Por recuperar» existe porque un correo que diga «su perro debe la
  rabia» dos años después molesta y no trae a nadie.*
- [x] **M4.2** Recordatorios y envíos
  *Tres capturas. Los ocho avisos a clientes y los dos a médicos, con su parámetro; el registro
  único de todo lo que se mandó, con sus cinco estados; y las cuatro comprobaciones que corren
  antes de cada envío. La regla que ordena el capítulo: cuando el sistema no manda algo, lo dice
  y deja el registro de por qué.*
- [x] **M4.3** Fidelización y referidos
  *Cuatro capturas. Lo que el capítulo rescata: tres programas vienen apagados a propósito porque
  encenderlos empieza a escribirles a los clientes; el tablero pone las definiciones a la vista
  porque «el riesgo no es que un número esté mal, es que signifique algo distinto»; y los dos
  límites que impiden que un referido se coma el margen.*
- [x] **M4.4** App del cliente
  *Tres capturas de la pantalla que ve la clínica. La regla que gobierna el capítulo es la que el
  propio sistema repite en el expediente: «El cliente solo ve lo que usted publique. Nada sale del
  expediente por su cuenta».*
- [x] **M4.5** WhatsApp asistido
  *Una captura de la bandeja con el canal apagado, que es como viene: la pantalla explica qué pasa
  y quién lo enciende, y eso es justo lo que el capítulo necesitaba mostrar. Origen mixto — la
  bandeja existe; la prioridad, los estados y los botones de resultado salen del prompt 20. Lo que
  el capítulo deja claro: el sistema arma el mensaje y una persona lo manda, se vuelve a comprobar
  si se puede enviar antes de abrir WhatsApp, y el estado «abierto» bloquea el envío para que no
  salga dos veces.*
- [x] **M4.6** Chat del equipo
  *Cuatro capturas, y el recorrido se hizo con DOS sesiones abiertas a la vez —Karla en recepción
  y la Dra. Ramírez—: conversación directa, mensaje rápido, contador de no leídos, el mensaje que
  llega sin recargar, grupo, mención, silenciar y el contexto ligado desde la ficha de Toby. Cinco
  vacíos nuevos (V-016 a V-020): el «Visto» no se dibuja, «Avisar al médico» no llama a su ruta,
  el pedido «cárgale esto» no tiene pantalla, dos cosas solo se pueden hacer por la API y el botón
  de mencionar muestra la primera palabra del nombre.*

**Etapa 4 cerrada.**

### Etapa 4b — Varias sucursales
- [x] **M4b.1** Capítulo de sucursales
  *Origen especificación: nada de esto está construido en esta base (no hay tabla `sedes`), así
  que el capítulo se escribió desde el prompt de sucursales y el relevamiento del 4 de diciembre,
  con **tres esquemas SVG** nuevos —Configuración › Sedes, el selector de la barra con y sin
  varias sedes, y el traslado en tránsito—. La frase que ordena el capítulo: el cliente y su
  expediente son de la clínica; la caja, la bodega y la agenda son de cada local.*
- [x] **M4b.2** Las secciones «Si la clínica tiene varias sedes» en cada capítulo afectado
  *Faltaban cuatro —entrar, inicio, puesta en marcha y caso con IA— y se agregaron; los 25
  restantes se revisaron contra el capítulo de sucursales y ninguno lo contradice. Además, los
  ocho capítulos donde la sede cambia la operación ahora enlazan al capítulo nuevo.*

**Etapa 4b cerrada.**

### Etapa 5 — Gestión
- [x] **M5.1** Reportes y dashboards
  *Cuatro capturas. Lo que el capítulo rescata: «cuentas por cobrar» y «cargos fugados» son el
  saldo de hoy y no se mueven con el período; un ítem sin costo no cuenta como 100 % de margen y
  el gráfico lo dice con el número exacto; y la bandeja del día es una lista de tareas, no un
  tablero. El clic de una cifra a su lista se comprobó haciéndolo: la captura sale de clickear la
  tarjeta, no de escribir la dirección.*
- [x] **M5.2** Salud del negocio y análisis
  *Cinco capturas, las cinco pestañas menos «Gasto asociado», que es un formulario en blanco
  hasta que alguien pulsa Calcular. Lo que el capítulo rescata: la advertencia de que
  correlación no es causa encabeza la pantalla entera; un año incompleto dice cuántos meses
  lleva para que nadie lo compare con uno entero; una celda con pocos clientes dice «datos
  insuficientes» en vez de un número; y cada palanca de crecimiento trae su supuesto editable.*
- [x] **M5.3** Ventas y estacionalidad
  *Seis capturas, una por pestaña. El capítulo está escrito alrededor de lo que la pantalla se
  niega a inventar: el residuo se muestra en vez de repartirlo, lo que no se distingue del ruido
  dice «oscila» y no un porcentaje, un índice de confianza baja se marca como tal, los meses
  atípicos cuentan hasta que alguien los excluye y un supuesto manual exige motivo. Queda
  explicada la diferencia con los «Ingresos» del tablero (cargos vs. comprobantes).*
- [x] **M5.4** Resultados y rentabilidad
  *Cinco capturas (resultados, rentabilidad, flujo, presupuesto, IVA). Lo que el capítulo
  rescata: el margen de contribución es la medida principal porque no depende del criterio de
  reparto; la descomposición del margen declara su orden porque otro orden da otros tres números;
  el saldo inicial del flujo es derivado y hay que escribir el real; un mes sin meta dice «sin
  meta» y no «cumplida»; y el resumen de IVA no es la declaración.*
- [x] **M5.5** Simulador
  *Dos capturas. La frase que ordena el capítulo es la del propio sistema: cambiar el precio no
  baja el volumen por sí solo porque la elasticidad no está medida — si usted espera vender
  menos, lo pone usted y el supuesto queda escrito. Más los cuatro cuadrantes con qué hacer en
  cada uno y los tres diagnósticos de lo que no es rentable.*
- [x] **M5.6** Asesor de gestión
  *Tres capturas, y la respuesta es REAL: se pulsó una pregunta sugerida y se esperó al modelo.
  Lo que el capítulo separa con cuidado: la frase y la tabla las calcula el sistema, la lectura
  la hace la IA sobre esa tabla, y «Ver de dónde sale» deja comprobarla. En la respuesta que
  quedó capturada, el asesor avisa solo que la línea de mayor margen lo es porque no tiene costo
  cargado. Incluye las iniciativas y su advertencia de causalidad.*
- [x] **M5.7** Personal, roles, turnos y comisiones
  *Cinco capturas. El tema vive en dos entradas del menú y el capítulo lo dice. La frase que lo
  ordena es de la propia matriz: las casillas que no se pueden tocar son parte del producto,
  «y eso es lo que hace que una firma signifique algo». Queda claro que no se crean usuarios con
  contraseña puesta a mano (se invita), que desactivar no borra, que una invitación pendiente ya
  reserva cupo, y que el sistema NO tiene módulo de planilla.*
- [x] **M5.8** Configuración de la clínica
  *Cuatro capturas de las seis pestañas; «Salas y equipos» y «Agenda» se enlazan a donde ya
  están explicadas en vez de repetir la imagen en tres capítulos. Lo que el capítulo rescata: la
  apariencia mide el contraste y usa un tono más oscuro donde el color elegido no se leería; las
  políticas traen etiqueta de origen (de la clínica / por omisión / de antes) e Historial; y hay
  cosas que a propósito no se configuran, como que quien cobra no apruebe su propia anulación.*
- [x] **M5.9** Catálogos, cumplimiento y auditoría
  *Cuatro capturas. Lo que el capítulo rescata: los catálogos que viven en su módulo se enlazan
  y no se copian («dos lugares donde editar lo mismo es cómo una clínica termina con dos listas
  distintas de bodegas»); la lista de permisos viene sugerida y NO confirmada; y el calendario
  de eventos distingue «cerrada» de «vendió poco». **Vacío nuevo V-021**: la auditoría muestra
  direcciones de la API en la columna «Qué pasó», y el capítulo lo advierte en vez de callarlo.*
- [x] **M5.10** Migración, importación y calidad de datos
  *Tres capturas. Lo que el capítulo rescata: los avisos a clientes arrancan APAGADOS a
  propósito —una base recién importada tiene vacunas vencidas hace años y pacientes que ya no
  viven—, un «ensayo» calcula todo sin escribir nada, el sistema propone duplicados con su
  puntaje pero unificar lo decide una persona, y el exportador del sistema anterior baja lo
  último que se generó y no lo que está en pantalla.*

**Etapa 5 cerrada.**

### Etapa 6 — Transversales
- [x] **M6.1** Los procesos de punta a punta
  *Los diez del §3, un capítulo cada uno, con su esquema SVG. Los diez diagramas NO están
  dibujados a mano: salen de `fuente/esquemas-procesos.mjs`, que guarda los pasos y dibuja —diez
  archivos parecidos pero distintos serían diez archivos que corregir el día que cambie el
  estilo—. Cada paso enlaza a su capítulo, y cada proceso cierra con «cuando no sale así», que
  es donde está lo que el usuario busca de verdad.*
- [x] **M6.2** Glosario completo con las marcas en el texto
  *«Dónde aparece» de cada entrada ahora se CALCULA con las mismas marcas del texto, en vez de
  escribirse a mano (una lista aparte envejece en cuanto se mueve una sección). Los 30 términos
  que ningún capítulo usaba quedaron marcados donde correspondía; dos entradas nuevas (cargo
  fugado, alergia). **Defecto propio encontrado y corregido**: 15 celdas de tabla estaban rotas
  porque la barra de `[[clave|texto]]` partía la fila — el renderizador ahora acepta `\|` y
  avisa cuando una fila tiene más celdas que su encabezado.*
- [x] **M6.3** Atajos y «¿Cómo hago…?»
  *Los atajos salieron del código —comandos.ts, PaletaComandos, AtencionActual, Cobro,
  DictadoVoz—, ninguno inventado, y el capítulo explica por qué la atención usa Alt+letra y no
  teclas de función. El índice «¿cómo hago…?» tiene 45 preguntas escritas como las diría una
  persona, cada una con su enlace.*
- [x] **M6.4** «Dónde está cada cosa»
  *El menú entero, grupo por grupo, extraído de AppShell.tsx, con qué hay en cada pantalla y en
  qué capítulo está. Más la lista de lo que NO está en el menú y se abre desde donde se usa.*

**Etapa 6 cerrada.**

### Etapa 7 — Cierre
- [x] **M7.1** Revisión de lenguaje
  *Hecha con un verificador, no a ojo: `fuente/revisar-lenguaje.mjs` busca jerga de desarrollo,
  tuteo y términos fiscales usados sin enlazar al glosario, y no cuenta lo que el manual CITA de
  la pantalla. Quedó en verde: 3 usos de jerga reescritos, 2 citas de botones con tuteo puestas
  entre comillas, 48 términos enlazados y una entrada nueva («pasivo»).*
- [x] **M7.2** Enlaces, buscador, impresión y celular comprobados
  *`fuente/comprobar-html.mjs` abre el archivo terminado en el navegador y comprueba las cinco
  cosas, con capturas en `docs/manual/comprobacion/`: 2 432 enlaces con destino real en el DOM,
  un capítulo a la vez, el buscador que resalta la palabra al llegar («1 de 3»), la impresión y
  el celular a 390 px sin desplazamiento horizontal. **Defecto propio encontrado**: la portada
  de impresión no salía, porque la regla que la esconde en pantalla vive más abajo en la hoja y
  una media query no suma especificidad.*
- [x] **M7.3** `vacios-encontrados.md` completo
  *21 vacíos, cada uno con qué se esperaba, qué pasa, cómo se comprobó y su efecto en el manual.
  Se agregó el índice de un vistazo —con los cinco que más cambian lo que el manual puede
  prometer—, la explicación de las tres maneras en que el manual los trata, y una sección con
  los tres defectos del propio manual, que sí se corrigieron porque eran míos.*
- [x] **M7.4** Informe final `docs/manual/informe.md`
  *Qué cubre (por origen y por parte), qué no cubre y por qué, los 21 vacíos con los cinco que
  más pesan, cómo se regenera todo con un comando, los tres verificadores que lo sostienen, lo
  que quedó pendiente y cómo se lee.*

**Etapa 7 cerrada. El manual está terminado.**

### M8 — Pasada de actualización contra integración (2026-12-07)

- [x] **M8.1** Traer `integracion/2026-11-28` (merge limpio), aplicar las 6 migraciones nuevas a
  `vetplatform_manual` y reiniciar el ambiente de esta sesión.
- [x] **M8.2** Capítulo **Plan y suscripción** (cap. 53), con 5 capturas reales, enlazado desde
  «Dónde está cada cosa», el asesor, el caso con IA, la receta e Inicio.
- [x] **M8.3** Recorridas y recapturadas: inventario (ahora en **cuatro secciones**), compras,
  finanzas, caja, controlados y app del cliente — 31 capturas rehechas.
- [x] **M8.4** **Compras y controlados pasan de `mixto` a `sistema`**: la compra directa dejó de
  ser un esquema y es la pantalla «Registrar una compra ya hecha». Lo mismo sus dos procesos.
- [x] **M8.5** **V-015 corregido en integración**: comprobado de nuevo en el navegador, el aviso
  del capítulo de caja y su captura se quitaron, y el vacío quedó marcado como corregido.
- [x] **M8.6** Los tres verificadores en verde y el informe final al día.

**En pausa.** La Principal une esta rama y publica el manual.


### M9 — Actualización del 14 de diciembre (281 commits)

Relevamiento en `relevamiento-2026-12-14.md`; el crudo del log, en `relevamiento-crudo.txt`.

- [x] **M9.0** Traer integración, aplicar 11 migraciones y levantar el ambiente.
- [x] **M9.1** El marco: menú de siete grupos, menú de usuario, «Lo que se enviaría», copia
  oculta de los avisos.
- [x] **M9.2** Paciente: línea de tiempo, historial importado, edad en meses, atención cerrada,
  «Avisar al equipo».
- [x] **M9.3** Laboratorio: «Leer el informe» —con y sin archivo— y «Corregir».
- [x] **M9.4** WhatsApp: despacho de un solo clic y «Ya lo envié».
- [x] **M9.5** Caja: cuentas abiertas con sus filtros, aviso de duplicada, anular, denominaciones,
  CABYS desde el cobro, cobro a crédito · **capítulo nuevo** de cuenta corriente.
- [x] **M9.6** Paquetes, receta de insumos con margen, existencias por producto.
- [x] **M9.7** Pareto como tabla, catálogo de reportes, reporte de Grooming, IVA en cero.
- [x] **M9.8** CRM, app del cliente y calidad de datos.
- [x] **M9.9** Verificadores y banco de preguntas.- [x] **M9.10** Las tres respuestas de Miguel: WhatsApp encendido y sembrado en la clínica demo
  (capturas de la bandeja, los botones y «Ya lo envié»), sucursales marcada **en desarrollo**, y
  las **seis páginas que le faltaban a `docs/ayuda/`** escritas —entrar al sistema, línea de
  tiempo, estancia y cirugía, cuenta corriente, plan y suscripción, reporte de grooming—, con sus
  preguntas en el banco (75/75), su capítulo en `CAPITULO_POR_AYUDA` y su fila en el índice.
- [x] **M9.11** Pasada en el navegador por los seis capítulos que llevaban más tiempo sin
  revisarse —agenda, consentimientos, certificados, estancia, finanzas y fidelización—, con sus
  **23 capturas rehechas**. Consentimientos quedó exacto; los otros cinco no. Tres hallazgos
  nuevos (**V-023** a **V-025**), ninguna línea de código de la aplicación tocada.


### M10 — Actualización del 20 de diciembre (110 commits de integración)

- [x] **M10.0** Traer `integracion/2026-11-28` (110 commits) y aplicar las migraciones 317–327.
- [x] **M10.1** Relevamiento de los siete temas del pedido, contra la bitácora, los commits y las
  pantallas reales de la Clínica Demo.
- [x] **M10.2** **Caja**: tarjetas netas del vuelto, documento interno con su tiquete y
  devoluciones desde la fila del cobro.
- [x] **M10.3** **Facturación**: el interruptor de envío a Hacienda, los dos apagados y lo que no
  se manda después.
- [x] **M10.4** **Expediente**: examen por sistemas siempre, cierre sin trabas con sus dos listas,
  campos numéricos con coma decimal, y «Consultas por completar».
- [x] **M10.5** **Envíos**: selector Hoy / Próximo envío, y el bloque de lo que no sale y por qué.
- [x] **M10.6** **Configuración**: la clínica de marcha blanca.
- [x] **M10.7** **Capítulo nuevo «Novedades de diciembre»** (cap. 55), primero del libro, con
  «qué cambió / qué hay que hacer distinto / dónde está entero».
- [x] **M10.8** 5 capturas nuevas, todas de la Clínica Demo. Para el tiquete sin valor fiscal se
  apagó el interruptor, se cobró una consulta con vuelto y se volvió a encender.
- [x] **M10.9** Cuatro hallazgos nuevos (**V-026** a **V-029**) y los cinco verificadores en verde.
