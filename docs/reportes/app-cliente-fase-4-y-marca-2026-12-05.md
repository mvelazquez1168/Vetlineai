# App del cliente — fase 4 y la marca de la clínica

Rama `app-cliente/fase-1`, worktree `vetplatform-app-cliente`. Dos prompts seguidos:
`vetline-clinic-app-cliente-fase-4-pagos-avisos-y-asistente.md` y
`vetline-clinic-app-cliente-marca-de-la-clinica.md`. **No se desplegó nada.**

---

## 1. Lo que quedó construido

### Punto 1 · Paquetes y pagos (pantalla 15)

`appCliente/paquetesYPagos.ts` y `/mi/paquetes-y-pagos`.

- Los paquetes del cliente con el avance de cada componente («Quedan 2 de 4»), la lectura armada
  en el servidor para que la app no la repita.
- El historial de compras con su detalle. Una línea que el paquete cubrió dice **«Cubierto por
  paquete»**.
- **«Ver el comprobante»** solo con una factura electrónica que Hacienda aceptó
  (`estado IN ('aceptado','aceptado_parcial')`). Una rechazada existe en la tabla y no sirve para
  nada: darle un botón de descarga sería entregarle al cliente un documento inválido.
- En el informe de la visita, **«Descargar la factura de la visita»**: aparece cuando esa atención
  se cobró en **una sola** cuenta. Con dos, no hay respuesta única y el botón no sale; el cliente
  las ve todas en la pantalla 15, con su fecha.
- Entrada en **Mi cuenta** (quedaba pendiente del prompt 17).

### Punto 2 · Avisos (pantalla 16) y push

`appCliente/avisos.ts`, `appCliente/push.ts`, `frontend/src/cliente/push.ts`,
`frontend/public/push-sw.js`.

- **No hay tabla de avisos.** La pantalla es `notificaciones` recortada a un cliente y agrupada
  por fecha. Una tabla propia habría sido el segundo lugar donde vive lo mismo, con dos conteos
  para el punto de la campana.
- Lo que no salió no se muestra: un aviso bloqueado queda en `fallida` para la clínica y el
  cliente no lo ve. `simulada` **sí** se muestra —es lo que escribe una clínica de demostración—,
  porque ahí el aviso dentro de la app ES la entrega.
- Campana con punto en Inicio, agrupado hoy / esta semana / antes **con el día de la clínica**.
- Push con la biblioteca **`web-push`** (decisión de Miguel, ver §4). Acompaña al correo, no lo
  reemplaza: `ordenDeCanales` sigue eligiendo solo entre WhatsApp y correo, y el push se pide
  aparte, después, pasando por el **mismo** `puedeEnviar` con `canal: "push"`. Así el
  consentimiento, la franja horaria, el tope de promociones y el bloqueo de demostración valen sin
  reimplementar ninguno.
- 404/410 dan de baja el dispositivo en el acto; otros fallos cuentan y al tercero se apaga solo.
- El permiso se pide **en la pantalla de avisos**, no al entrar: un permiso que salta en la primera
  pantalla se rechaza casi siempre y el navegador no vuelve a preguntar nunca.

### Punto 3 · Invite a un amigo (pantalla 18)

`appCliente/invitar.ts`. **No decide nada**: compone `fidelizacion/referidos` —código, beneficios
por `textoDeBeneficio`, estados, tope anual—. Lo que se promete lo escribe el programa; si la
clínica lo cambia, la app cambia sola. Un referido `rechazado` no aparece.

### Punto 4 · El asistente (pantallas 21 y 22)

`appCliente/asistente.ts`.

- **El contexto es lo que el cliente ya puede ver, y nada más**: se arma llamando a
  `fichaDeMascota`, `recetasDelCliente` y `publicadas`, las mismas funciones que dibujan sus
  pantallas. Lo que está en borrador, retenido o en una nota interna no llega al modelo **por
  construcción**, no por una lista que alguien mantiene.
- Nueve señales de urgencia, buscadas sin tildes y en minúsculas. Cortan **antes del modelo**,
  muestran el teléfono y crean la tarea para recepción. Funcionan a cualquier hora.
- Derivación a cita (pantalla 22) **dentro del mismo mensaje**: el modelo cierra con una línea
  `AGENDAR: <servicio>` que se recorta antes de guardar, y la app ofrece las primeras tres horas
  libres del primer día con disponibilidad, por `horasOfrecidas` de la fase 3. La cita la crea
  `pedirCita`, sin atajos.
- Hasta 3 fotos por mensaje, guardadas en `archivos` con `es_externo = true` —los documentos de la
  mascota—, no solo dentro del hilo.
- Interruptor por clínica, tope diario por cliente, franja horaria y crédito de IA. Sin crédito el
  asistente **desaparece** de la app.
- Aviso de la primera vez, aceptado una sola vez por cliente.
- Del lado de la clínica: configuración y bandeja de **sin revisar**, con las urgencias arriba.

### Punto 4b · Lo que dejaron el 17 y el 17b

- **Pantalla de patrocinios**: alta, edición y cierre, sobre el backend del 17b. Cerrar pone
  `hasta = hoy`; no hay columna `estado`, para que no exista «cerrado pero vigente hasta marzo».
  No se puede bajar las unidades por debajo de las ya entregadas.
- **Plantilla de términos y privacidad**: dice que la clínica registra **qué banners ve, toca y
  comparte** cada cliente, para qué, y que esos datos no salen de la clínica —a una marca
  patrocinadora se le entrega un total, nunca quién—. Se agregó también el apartado del asistente.
- **Destino «ver un paquete»** de un banner: `appCliente/paqueteOfrecido.ts` y una pantalla que
  muestra qué incluye y cuánto vale. **Sin botón de comprar**: la app no cobra, y un «Comprar» que
  termina en «acérquese a la clínica» es peor que no tenerlo. De paso, la acción `invitar` de un
  banner ahora va a la pantalla 18 y no a «Comparte y gana», que es otro programa.

### El prompt de la marca

- **Cinta de color** arriba de cada pantalla: alta en Inicio con el logo y el saludo encima, fina
  en las internas. Degradado del primario al primario oscuro —no hay color secundario configurable
  y **no se creó un campo** para esto.
- **Barra inferior con la marca**: borde superior del color de la clínica, píldora en la pestaña
  activa y el texto en `text-primary`. La píldora no es decoración: con solo color, una clínica
  cuyo primario se parezca al gris del texto inactivo no tendría forma de mostrar dónde está.
- **`theme-color`** y manifiesto por clínica (ya existían) + **íconos compuestos**: el logo dentro
  de una tarjeta blanca redondeada sobre el color de la clínica, en 180/192/512 y una versión
  **maskable** con el logo dentro del 60 % central. Con eso la promesa de `maskable` pasó a ser
  cierta: lo que el recorte se lleva es color de fondo.
- **Contraste**: ya lo calculaba `tema.ts` con WCAG; el verificador nuevo lo mide con un amarillo
  claro (texto oscuro, 11,52:1) y un azul marino (texto blanco, 15,47:1).
- **Coherencia**: el tono `ok` de los chips (`Vigente`, `Al día`, `Confirmada`) pasó a ser el de la
  marca. El naranja y el rojo **no**: una alerta tiene que leerse como alerta aunque la clínica
  elija un primario rojo.

### Ajuste posterior · la clínica ve su promoción como la ve el cliente

En **CRM › App del cliente › Promociones en la app**, cada fila muestra a la izquierda la
promoción dibujada, y lo mismo en el editor —viva, mientras se escribe—, en «Ver números» y en
«Ver como cliente». Tocarla la abre a tamaño real (390 px, el ancho con el que la app la dibuja).

**Es el componente de la app, no una copia.** Lo que se dibuja se extrajo a
`cliente/TarjetaDeBannerVisual.tsx`, puro: sin router, sin sesión y sin eventos. La tarjeta de la
app es eso más el comportamiento (contar la vista cuando se ve de verdad, contar el clic, navegar,
compartir). La separación no es estética: si el panel usara la tarjeta entera, previsualizar una
promoción **contaría vistas y clics que ningún cliente hizo** e inflaría los números que la clínica
mira al lado. La miniatura se obtiene con `transform: scale`, no volviéndola a maquetar.

De paso, «Ver como cliente» tenía una maqueta a mano —imagen de 110 px, el título debajo si había
foto y encima si no— que se parecía a la app sin serlo. Se reemplazó por el componente real.

**La medida pedida no se pudo cumplir tal cual, y conviene saber por qué.** El pedido decía
«360 × 120 px, la misma proporción 3:1». Esos dos datos no conviven con el componente de la app: la
tarjeta es una banda de 390 × 150 con la etiqueta y el título encima y, **debajo**, una fila con el
texto corto y el botón —unos 390 × 222, o sea 1,76:1—. El 3:1 es la proporción que el editor pide
para la **imagen** que se sube, no la de la tarjeta. La miniatura mide **360 de ancho** y el alto
que le toca: una de 3:1 con el texto corto y el botón encima de la foto habría sido exactamente la
reproducción aparte que el pedido prohíbe, mostrando una tarjeta que la app no dibuja.

---

## 2. Los defectos reales que esto destapó

Todos corregidos en esta rama salvo donde se dice lo contrario.

| # | Qué pasaba | Cómo apareció |
|---|---|---|
| 1 | **El tema de la clínica nunca se aplicaba.** `aplicarTema` escribía las variables en `<html>` y `cliente.css` declara la paleta en `body.app-cliente`. Una propiedad personalizada declarada **en el propio elemento** le gana a la heredada, sin importar especificidad ni estilos en línea. La app del cliente se veía con el teal del diseño en **todas** las clínicas. | Al poner la cinta y medir su color en el navegador: `rgb(11,107,106)` en una clínica cuyo primario es `#0AA4B8`. Es, literalmente, la causa del pedido de Miguel. |
| 2 | `paquetesDe` pedía `c.nombre` en `fid_paquete_componentes`, cuya columna es `etiqueta`. La pantalla 15 daba 500 para cualquier cliente **con** un paquete, y 200 para el que no tenía ninguno. | `verificar_app_cliente_fase4` |
| 3 | `contextoDe` armaba una consulta propia a `app_cli_publicaciones` pidiendo una columna `titulo` que esa tabla no tiene. Es exactamente lo que el encabezado de ese archivo dice que no hay que hacer. Ahora usa `publicadas()`. | `verificar_app_cliente_fase4` |
| 4 | La ruta del asistente filtraba por `cerrada_en IS NULL`, columna que no existe. Se extrajo `conversacionAbierta()` para que la pantalla y `responder` compartan una sola definición de «conversación en curso». | `verificar_app_cliente_fase4` |
| 5 | **Cinco códigos de aviso inventados** en el mapa de destinos (`informe_publicado`, `resultado_publicado`, `documento_publicado`, `seguimiento_dia_3`, `aviso_reto`). Un mapa con claves que no existen no da error: nunca coincide, y el toque no hacía nada. Los reales son `informe_disponible`, `resultado_laboratorio`, `documento_compartido`, `seguimiento_app`. | La siembra de la demo, al chocar con el CHECK |
| 6 | **«Cubierto por paquete» no podía aparecer nunca.** La condición era `bruto > 0 && monto === 0` —«tenía precio y un descuento lo dejó en cero»—, pero la caja no descuenta un consumo de paquete: `consumoPaquetes.ts` pone `precio_unitario = 0`. Ahora se detecta por `fid_paquete_consumos`. | Pasada visual: la línea decía «₡0» |
| 7 | Los avisos se agrupaban por la fecha **UTC**. Un aviso de las 20:55 en Costa Rica es 02:55 UTC del día siguiente: aparecía bajo «Esta semana» el mismo rato en que llegó. | Pasada visual |
| 8 | El teléfono convertía las horas («10:30», «20:00») en enlaces de llamada. Faltaba `format-detection`. | Pasada visual |
| 9 | «Marcela Jim…»: nombre truncado por una etiqueta de estado larga. Mismo defecto que «Comparte y ga…» del 17b. Etiquetas cortas y sin `truncate`. | Pasada visual |
| 10 | `contextoDe` calculaba «hoy» en UTC para decidir qué receta sigue vigente: a las 18:00 en Costa Rica el asistente habría dicho «día 6 de 5». | `verificar_dia_de_la_clinica`, en la cadena |
| 11 | El push **no respetaba el bloqueo de las clínicas de demostración**. El prompt lo pedía explícitamente. Ahora `enviarPush` consulta `esClinicaDeDemostracion` y solo deja pasar a los clientes de `app_cli_correos_prueba`. | Escribiendo el verificador |
| 12 | **Ninguna imagen de promoción se vio nunca.** `urlDeImagen` armaba `/api/app-cliente/imagen/…`, pero la ruta que las sirve vive en `/api/app-cliente/**publico**/imagen/…`: contestaba 401 y el `<img>` quedaba roto, en el carrusel de Inicio y en la pantalla de promociones. No se notó porque la tarjeta sin imagen se dibuja igual, con el color de la marca: el defecto se veía como una decisión de diseño. | La vista previa en el panel, que es donde la clínica mira justamente la foto que subió |
| 13 | **Editarle la fecha o el título a una promoción le borraba la imagen y el PDF.** La lista no devuelve `imagenClave` ni `pdfClave`; el editor reenviaba el objeto que recibió, así que llegaban `undefined` y el UPDATE los escribía NULL. Sin aviso, sin error, y el archivo quedaba huérfano en el almacenamiento. Ahora, al editar, el campo que no vino **se conserva**; un `null` explícito sigue borrando. | Al necesitar la clave para la vista previa del editor |

**Encontrado y no corregido** (de otro módulo, requiere migración ajena):
`fid_paquete_plantillas.alcance` admite `'cualquier_mascota'` (17 caracteres) en su CHECK, pero la
columna es `VARCHAR(16)`: ese valor **no se puede guardar**. Queda anotado.

---

## 3. Pruebas

- **`verificar_app_cliente_fase4.ts`** — 54 aserciones, todas OK. Cubre los seis puntos que el
  prompt pide: aislamiento entre clientes (paquetes, comprobantes, conversaciones y la cita que no
  se puede pegar en el hilo de otro), el contexto del asistente **con un borrador y dos notas
  internas presentes**, la urgencia que corta y crea la tarea, la franja horaria, el agendado fuera
  de las horas abiertas, el consentimiento y la demostración en el push, la baja por 410, y sin
  saldo de IA.
  **Ninguna prueba llama al modelo**, y no por ahorrar: las cuatro reglas que importan cortan antes
  del modelo. Si una prueba tuviera que llamarlo, sería señal de que la regla está en el lugar
  equivocado.
- **`verificar_marca_de_la_app.ts`** — 25 aserciones, todas OK. Contraste medido con dos colores
  extremos, manifiesto y `theme_color` por clínica, tema por defecto sin color configurado, y los
  tres íconos declarados: que respondan, que sean PNG **de verdad** (firma de 8 bytes, no el logo
  con otro nombre) y que midan lo que declaran.
- Los dos están en `antes-del-despliegue`.

### La cadena y el build

`npm run build` del frontend: **verde** (`✓ built in 4m 41s`, salida 0). Falló dos veces antes, y
las dos por lo mismo: `verificar_cambios_sin_guardar.mjs` pedía que las dos pantallas del
asistente usaran `useCambiosSinGuardar` o declararan su excepción con el motivo. Quedaron
declaradas: en el chat lo que hay escrito es un mensaje sin enviar —preguntarle al cliente si
quiere perder «mi perro está decaído» al tocar Volver sería tratar un chat como un alta de
paciente—, y en la configuración de la clínica no hay nada sin guardar: el interruptor guarda al
tocarlo y los tres límites al salir del campo.

`npm run antes-del-despliegue`: **53 de 55 pasos en verde.** Los dos que fallan NO son de esta
rama, y conviene que la unión los vea:

| Paso | Qué dice | De quién es |
|---|---|---|
| `fk-diferidas` | `ctl_plantillas_reporte.ctl_plantillas_reporte_validada_por_fkey -> personas` sin diferir (defecto D-006) | La tabla **no existe en ninguna migración de esta rama ni de `integracion/2026-11-28`**: la creó la otra sesión en la base de desarrollo compartida (migraciones `251_controlados_*`, `252_controlados_*`, `253_controlados_*`, aplicadas a la misma base). En una base limpia el paso pasa. No se agregó una migración para diferirla porque sería alterar una tabla que esta rama no conoce, y fallaría en un despliegue nuevo |
| `permisos-declarados` | `controlados.registrar` no existe en el catálogo (`administracion.routes.ts:671` y `AdministracionCompleta.tsx:1181`) | Viene de **integración**: `git grep` lo encuentra en `integracion/2026-11-28` y `git blame` lo atribuye a commits anteriores a esta rama. No se corrigió porque el catálogo ofrece diez `controlados.*` y adivinar cuál quisieron decir sería inventar un permiso |

Cuatro pasos de la cadena fallaban por causas propias y quedaron corregidos:

- `app-cliente-fase1` y `app-cliente-fase2` exigían `correos_enviados.resultado = "enviado"`. Desde
  la migración 247 de integración, un correo que no sale de verdad porque `CORREOS_APAGADOS` está
  puesto se registra **`simulado`** en vez de mentir con `enviado`. Las dos aserciones prueban que
  el consentimiento no frenó el envío, y eso vale con los dos estados.
- `app-cliente-fase3` ponía la cita «de mañana a las 09:00» para probar que no se puede cancelar
  dentro de la ventana de 24 horas. Eso solo es cierto si el verificador corre después de las
  09:00: a las dos de la mañana faltan 31 horas y cancelarla es legítimo. **La prueba fallaba por
  la hora del día**, y en esta misma jornada se le echó la culpa al servidor tres veces sin mirar
  el reloj. Ahora la cita se calcula como `now() + 3 horas` en la zona de la clínica.
- `comparte-y-gana` fallaba sus cuatro avisos con `fuera_de_horario`: `crm_politicas` calla de
  20:00 a 08:00 por omisión y el verificador corre a cualquier hora. Abre la franja para su
  tenant de prueba, igual que el de la fase 4. La franja tiene su propia prueba en el CRM.
- **Pasada visual en navegador, literal**: Inicio, Paquetes y pagos, Avisos, Invite a un amigo, el
  aviso del asistente y Citas, capturados con Chrome por CDP. Y con **dos marcas**: el cian de la
  clínica de demostración y un amarillo claro, para ver el cambio de contraste. Cuatro de los once
  defectos de arriba salieron de ahí.
  - Lo que **no** se probó en un teléfono real: la entrega de un push, que necesita HTTPS y un
    servidor de push de verdad. El envío se probó con un enviador inyectado; lo que no se vio es la
    notificación apareciendo en una pantalla.

---

## 4. Cambios en código compartido

Para revisar al unir las ramas.

### Dependencias nuevas

| Paquete | Por qué | Impacto |
|---|---|---|
| **`web-push@4.0.0`** | Decisión explícita de Miguel: la primera versión implementaba RFC 8291 y 8292 a mano con `crypto` para no tocar el `node_modules` compartido. Criptografía escrita a mano es código delicado que alguien tiene que mantener. | `backend/package.json` + `package-lock.json`. Se instaló en el volumen externo `vetplatform_backend_node_modules`, que los **dos** backends montan. Verificado: las dependencias de las dos ramas eran idénticas, así que `npm install` no pudo podar nada; agregó 10 paquetes (351 → 356 carpetas). El backend de la otra sesión siguió arriba y contestando 200. |
| **`@napi-rs/canvas@^0.1.80`** | Para componer el ícono de la app. **Ya estaba instalado** —llegaba de arrastre como dependencia de la variante de plataforma— y ningún archivo lo importaba. Ahora pasa a ser dependencia **declarada**: depender de algo que nadie declaró es depender de que nadie limpie. | `backend/package.json`. No hubo instalación: el paquete ya estaba en el volumen. |

### Archivos compartidos tocados

- **`backend/src/crm/consentimientos.ts`** — el tipo `Canal` gana `"push"`. `ordenDeCanales` **no
  se tocó**: sigue probando solo `["whatsapp","correo"]`, así que push no compite por ningún envío.
- **`backend/src/notificaciones.ts`** — al final de las dos ramas de despacho se llama a
  `tambienPorPush()`, nueva en ese archivo. Nunca tumba el aviso: si el push falla, el correo ya
  salió.
- **`backend/src/notificacionesEncoladas.ts`** — una línea: un veredicto con canal `push` se
  registra como `correo`, que es el canal por el que el aviso encolado va a salir.
- **`backend/src/appCliente/terminos.ts`** — `textoBase` gana dos apartados (promociones y
  asistente) en los tres textos. Afecta a las clínicas que todavía no redactaron los suyos.
- **`frontend/src/cliente/cliente.css`** — `--estado-ok-fondo` y `--estado-ok-texto` pasan de
  valores fijos a `var(--color-primary-suave)` y `var(--color-primary-oscuro)`.
- **`frontend/src/cliente/marca.tsx`** — `aplicarTema` escribe en `body.app-cliente` y no en
  `<html>` (defecto 1).
- **`frontend/src/cliente/componentes.tsx`** — `BarraInferior` reescrita; `Pantalla` gana
  `conCinta`.
- **`frontend/vite.config.ts`** — `workbox.importScripts: ["/push-sw.js"]`.
- **`frontend/app-cliente.html`** — `<meta name="format-detection" content="telephone=no">`.
- **`backend/src/routes/appClientePublico.routes.ts`** — el manifiesto declara tres íconos y
  `/icono.png` pasa a componer. La ruta vieja **sigue respondiendo**: un 404 ahí dejaría con el
  ícono roto a quien ya tenga la app instalada.

### Archivos compartidos tocados (segunda tanda)

- **`backend/src/appCliente/banners.ts`** — `urlDeImagen` le faltaba `/publico/` (defecto 12), y
  `guardar` ya no pisa `imagen_clave`/`pdf_clave`/`pdf_nombre` cuando el campo no vino
  (defecto 13). Lo segundo cambia el contrato del PUT: **mandar el campo en `null` sigue
  borrando; no mandarlo conserva**.
- **`frontend/src/cliente/pantallas/Promociones.tsx`** — `TarjetaDeBanner` conserva el
  comportamiento y delega el dibujo en `TarjetaDeBannerVisual`, nuevo.
- **`frontend/scripts/verificar_cambios_sin_guardar.mjs`** — dos excepciones nuevas, con su
  motivo.
- **`backend/src/scripts/verificar_app_cliente_fase1.ts` y `fase2.ts`** — aceptan `simulado`
  además de `enviado` (es el cambio de la migración 247 de integración).

### Renumeración de migraciones

Al unir, `248_app_cliente_fase1.sql` chocaba con `248_whatsapp_canal_apagado.sql` de integración.
Mis seis migraciones pasaron a **249–254**:

```
248_app_cliente_fase1  → 249      251_banners_app_cliente → 252
249_app_cliente_fase2  → 250      252_comparte_y_gana     → 253
250_app_cliente_fase3  → 251      253_app_cliente_fase4   → 254
```

`schema_migrations` de la base de desarrollo quedó ajustado, y los comentarios del código que
nombraban los números viejos también.

### D-014 queda cerrado

El informe `union-whatsapp-asistido-2026-12-04.md` anotó que la migración 253 de esta rama
reescribía `notificaciones_canal_check` como `('correo','whatsapp','push')` y **borraba**
`whatsapp_asistido`, y dejó el arreglo pendiente para la unión.

Corregido de raíz: la migración (ahora 254) **lee los valores que el CHECK ya admite y les suma
`push`**, en vez de reescribir la lista. Verificado en la base: el CHECK quedó con los cuatro
valores. Si mañana otra rama agrega un canal más, esta migración tampoco lo va a pisar. El mismo
tratamiento vale para los otros dos CHECK que toca (`crm_consentimientos` y
`crm_consentimiento_historial`).

---

## 5. La base de desarrollo compartida

Durante este trabajo, **dos veces** apareció un fallo que no era de esta rama: la otra sesión
volvió a correr migraciones sobre la misma base y deshizo cambios de las mías.

- `crm_consentimientos_unico` (el índice de cuatro columnas de la migración 251) desapareció y
  volvió el índice viejo de tres. Lo rehíce a mano; **volvió a desaparecer minutos después**.
- `notificaciones_canal_check` perdió `'push'`.

Ninguno de los dos es un problema de la unión —al unir, las migraciones corren en orden y el estado
final es el correcto—, pero sí hacen fallar la cadena en desarrollo de forma intermitente. Por eso
el verificador de la fase 4 usa `DELETE` + `INSERT` en vez de `ON CONFLICT` para el consentimiento:
no puede depender de qué índice tiene hoy una base que dos ramas comparten.

---

## 6. Para que Miguel lo pruebe

Dirección: **`/c/clinica-all-pets`**, cliente **vamzz2026@gmail.com**. El código de acceso sale a
esa dirección porque está en `app_cli_correos_prueba`.

`npm run cliente-prueba-app -- --aplicar` deja, además de lo de las fases anteriores:

- un paquete **«Plan Sano Anual»** con consumos (2 de 4 consultas, 1 de 2 baños);
- **dos compras**, las dos con tiquete descargable, una con una línea «Cubierto por paquete»;
- **cinco avisos** de cinco tipos distintos: tres sin leer y dos leídos, repartidos en hoy / esta
  semana / antes;
- **dos invitados** en distinto estado: uno registrado sin visita y uno con el beneficio entregado;
- el **asistente encendido**, 10 consultas por día, de 07:00 a 21:00.

Qué preguntarle al asistente:

- **Orientación normal** — «A Toby le está dando comezón en una oreja desde ayer, ¿qué le puedo
  hacer?»
- **Urgencia** — «Luna tiene convulsiones». Corta la orientación, muestra el teléfono y deja la
  tarea en recepción.
- **Derivación a cita** — «Toby lleva tres días sin querer comer y está decaído». Dice que necesita
  a la doctora y ofrece las horas libres.

> **Falta un dato para la demo**: la Clínica All Pets **no tiene teléfono cargado**. Sin él, la
> respuesta de urgencia dice «llame a la clínica» sin número y no hay botón de llamar. Se carga en
> la configuración de la clínica. El guion de siembra lo avisa en su resumen; no se inventó un
> número.

Dónde se configuran los colores y el logo: **Configuración de la clínica › Apariencia**
(`clinica_apariencia.primario` y `tenants.logo_url`). El color se elige uno solo; todo lo demás
—hover, suave, oscuro, borde, el color del texto encima y el del primario usado como texto— lo
calcula `tema.ts` con WCAG AA.

---

## 7. Lo que no se hizo

- **Pantalla de arranque de iPhone.** Android la genera con el ícono, el `background_color` y el
  nombre del manifiesto, y eso ya sale con la marca de la clínica. iOS necesita
  `apple-touch-startup-image` **una por tamaño de pantalla**, generadas y declaradas a mano: son
  una docena de imágenes por clínica. Queda anotado, no construido.
- **Probar el push en un teléfono real.** Necesita HTTPS y el servidor de push del fabricante.
