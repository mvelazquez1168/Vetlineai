# Vetline Clinic — 17 · Publicación de banners para la app del cliente

> Primera pieza de la app del cliente (PWA, fase 17), del lado de la clínica. La app del cliente todavía no existe. Este prompt construye la administración de banners, la API que la app consumirá, el registro de vistas, clics y compartidos por cliente, y una **vista previa como cliente** para probar todo sin la app. El diseño de referencia de la app es el artefacto "App del cliente — Medicavet (visión completa)": carrusel en Inicio, pantallas Promociones y Comparte y gana.

## Por qué existe

La app del cliente va a ser un canal de venta y de marca. Los banners son el espacio donde la clínica publica sus promociones y programas, como el de referidos. Cada banner tiene que medirse: cuántos lo vieron, **quiénes** lo tocaron, quiénes lo compartieron y cuánto vendió. Con eso la clínica puede decidir y actuar; por ejemplo, ofrecerle algo a quien tocó el banner pero no reservó.

## 0. Relevamiento primero

Antes de construir, se releva y se reutiliza lo que ya existe:

- módulos y `requiereModulo()` en `tenantModulos.ts`;
- el almacenamiento de archivos (para imágenes y PDF);
- el programa de referidos y los tipos de beneficio del 15b;
- el motor de beneficios de fidelización (crédito, descuento, servicio);
- las campañas del CRM y las iniciativas, que van a recibir las listas de clientes que tocaron un banner;
- la atribución de ventas que ya exista.

El informe dice qué se reutiliza y qué se crea.

## 1. Módulo y lugar

- Se crea el módulo **`app_cliente`** en `tenantModulos.ts`, con su interruptor por clínica desde la plataforma, como los demás. Depende de `expediente` y `crm`. Los banners son su primera función; el resto de la app se suma después en el mismo módulo.
- Pantalla: **CRM › App del cliente › Banners**. Si el relevamiento muestra un lugar más natural en el menú actual, se usa ese y se explica en el informe.

## 2. El banner

Cada banner tiene estos campos:

| Campo | Regla |
|---|---|
| Título | Obligatorio, hasta 40 caracteres |
| Texto corto | Opcional, hasta 80 caracteres |
| Etiqueta | Opcional, por ejemplo "Solo en diciembre" o "Nuevo" |
| Diseño | Imagen subida (proporción 3:1, mínimo 1200×400, JPG/PNG/WebP, hasta 1 MB) **o** plantilla de color de la marca con ícono. Si es imagen, la pantalla avisa cuando el texto encima no contrasta |
| Botón | Texto del botón (por defecto "Ver más") |
| Destino del clic | Ver la sección 3 |
| Inicio y fin de exhibición | Fecha y hora, en la zona de la clínica. Obligatorias. El fin es posterior al inicio |
| Ubicaciones | Carrusel de Inicio, página Promociones, o ambas |
| Orden | Posición en el carrusel; se arrastra en la lista |
| A quién se muestra | Todos los clientes, o un segmento: especie (perros, gatos…), clientes con mascotas en cierto rango de edad, clientes nuevos (primera visita en los últimos N días), o un segmento guardado del CRM |
| Compartible | Sí o no. Si es sí, ver la sección 5 |

- **Estados:** borrador → programado → activo → finalizado. También puede pasar a pausado. El estado se calcula según las fechas y la pausa manual. Un banner finalizado no se borra: se archiva con sus métricas.
- **Límite del carrusel:** como máximo 5 banners activos a la vez. Si hay más, se muestran los primeros 5 por orden y la pantalla lo advierte.
- **Vista previa** en el editor, tal como se verá en el teléfono: carrusel de Inicio y tarjeta de Promociones.

## 3. A dónde lleva el clic

Un solo campo "Destino", con cuatro tipos:

1. **Contenido de la clínica (texto):** una página de detalle con título, imagen opcional y texto con formato básico (títulos, negritas, listas, enlaces), escrita en un editor simple dentro del mismo banner. Ejemplo: "Así funciona nuestro programa de referidos".
2. **Documento PDF:** se sube el archivo (hasta 10 MB) y se abre dentro de la app, con opción de descargarlo. Ejemplo: el reglamento del programa de referidos.
3. **Enlace externo (URL):** solo `https`. Se abre fuera de la app y la pantalla muestra a qué dominio lleva.
4. **Acción dentro de la app:** reservar un servicio específico (lleva a Pedir cita con el servicio ya elegido), ver un paquete, abrir "Invite a un amigo" o abrir "Comparte y gana".

Para 1 y 2, la página de detalle también puede tener su propio botón final con una acción del tipo 4; por ejemplo, el PDF de referidos con el botón "Invitar ahora".

## 4. Vistas y clics, por cliente

Los eventos se registran en una tabla `app_banner_eventos`: clínica, banner, **cliente**, tipo (`vista`, `clic`, `compartido`, `visita_enlace`), ubicación, sesión y fecha y hora. Tiene RLS por clínica como el resto.

- **Vista:** el banner cuenta como visto cuando al menos el 50 % queda en pantalla durante 1 segundo o más. Lo mide la app; la API lo recibe. Se registra **una vista por cliente, por banner y por sesión**, así que pasar varias veces por el carrusel no infla el número.
- **Clic:** cada toque en el banner o en su botón. Si el destino es una página de detalle o un PDF, también se registra si el contenido se abrió.
- **Siempre a nombre del cliente:** la app del cliente siempre tiene sesión iniciada, así que cada evento queda ligado al cliente. No hay eventos anónimos.
- **Métricas del banner**, en la lista y en su detalle:
  - vistas totales y clientes únicos que lo vieron;
  - clics totales y clientes únicos que lo tocaron;
  - tasa de clic (clientes que tocaron ÷ clientes que vieron);
  - conversión: clientes que tocaron y en los N días siguientes (7 por defecto, configurable) reservaron o compraron lo promocionado, con el monto vendido. "Lo promocionado" es el servicio o paquete del destino tipo 4; si el destino es otro, la clínica elige en el banner qué servicio o paquete cuenta como conversión;
  - un gráfico por día.
- **Quiénes:** en el detalle del banner, una lista de los clientes que lo tocaron, con fecha, cantidad de clics, si abrieron el contenido y si convirtieron. Filtros: todos / tocaron y no convirtieron / convirtieron. Desde la lista:
  - **"Crear iniciativa con estos clientes"**, que abre el borrador en Iniciativas con la lista ya cargada;
  - **"Exportar"** a Excel;
  - el nombre de cada cliente abre su ficha del CRM, donde también aparece el evento ("Tocó el banner X el 3 dic").

## 5. Compartir y premiar

Si el banner está marcado como compartible:

- La app muestra el botón **Compartir**, que abre el menú para compartir del teléfono con la imagen del banner y el **enlace personal del cliente** (su código de referido).
- **Premio configurable en el banner.** El tipo, inicialmente, es **porcentaje de descuento** o **monto en colones** de crédito. También se configuran:
  - qué se premia: "por compartir", o "por resultado" (X visitas al enlace, o un amigo que viene por primera vez);
  - el tope por cliente: una vez, o una vez por período;
  - la vigencia del premio: por ejemplo, 60 días para usarlo.

  El premio se emite con el motor de beneficios de fidelización. No se crea otro.
- **Todo queda a nombre del cliente:**
  - cada compartido (evento `compartido`);
  - cada visita a su enlace (`visita_enlace`, con la fecha y sin datos del visitante);
  - cada premio emitido, con su evidencia (qué reto, qué eventos lo justifican, cuándo).

  En el CRM, el cliente muestra sus compartidos y sus premios.
- **Regla para Facebook:** el premio "por compartir" se ofrece solo cuando el destino es Instagram o WhatsApp. Para Facebook, solo se ofrece "por resultado". Lo explica la ayuda: Facebook prohíbe premiar el compartir en el perfil personal.
- **Fuera de este prompt** (se dejan los ganchos, no se construyen): verificar que el cliente sigue a la clínica en Instagram y recibir sus menciones en historias, con la integración de Meta. Va en un prompt posterior.

## 6. API para la app del cliente

Con autenticación del cliente de la app. Mientras no exista la app, la vista previa (sección 7) la usa con un cliente de prueba.

- `GET /api/app-cliente/banners?ubicacion=inicio|promociones`: banners activos ahora para ese cliente, según fechas, segmento y orden, con el destino resuelto. Para un PDF devuelve un enlace firmado que vence.
- `GET /api/app-cliente/banners/:id/contenido`: la página de detalle (tipo 1).
- `POST /api/app-cliente/banners/:id/eventos`: recibe `vista`, `clic`, `contenido_abierto` y `compartido`. Aplica la deduplicación de vistas y rechaza eventos de banners que el cliente no podía ver.
- La redirección del enlace personal registra `visita_enlace` y lleva a la página pública de la clínica en `<shortname>.vetlineai.com`.

## 7. Vista previa como cliente

En la pantalla de Banners, el botón **"Ver como cliente"** elige un cliente de prueba de la clínica y muestra el carrusel y la página Promociones tal como los verá ese cliente, con su segmento aplicado. Los toques registran eventos reales, marcados como `prueba`, que no cuentan en las métricas.

## 8. Privacidad

La plantilla de términos y privacidad de la app del cliente (fase 17) incluye que la clínica registra qué banners ve y toca cada cliente y qué comparte, para ofrecerle promociones y premios. Los datos no salen de la clínica ni se comparten con terceros. Mientras la plantilla no exista, se deja anotado en el informe como dependencia.

## Verificación y entrega

- **Verificador `verificar_banners`:**
  - estados según fechas, incluidos inicio futuro, fin pasado y pausa;
  - segmentación (un cliente con solo perros no recibe un banner de gatos);
  - límite de 5 activos;
  - cada tipo de destino;
  - que una URL `http` se rechace;
  - que el PDF se entregue con enlace firmado.
- **Verificador `verificar_banner_eventos`:**
  - deduplicación de vistas por sesión;
  - clics por cliente;
  - lista de "quiénes" con sus filtros;
  - conversión dentro y fuera de la ventana de N días;
  - que los eventos de prueba no cuenten;
  - que un evento de un banner no visible se rechace;
  - RLS entre clínicas.
- **Verificador `verificar_banner_premios`:**
  - premio por compartir y premio por resultado;
  - tope por cliente;
  - porcentaje y monto;
  - que el premio salga del motor de fidelización y quede con su evidencia;
  - que Facebook no ofrezca "por compartir".
- **Ayuda:** `docs/ayuda/app-cliente-banners.md`, con el estándar de la guía: para qué sirve, cómo crear un banner paso a paso, cada tipo de destino con un ejemplo (el de referidos con su PDF), cómo leer las métricas y la lista de quiénes, cómo crear una iniciativa desde ahí, premios y la regla de Facebook.
- Se respetan las reglas de la guía rectora: avisos que no quedan anclados, errores que dicen qué pasó, color en las listas y estados.
- **Prueba en navegador con capturas:** crear un banner de referidos con destino PDF y premio de ₡2 000 por resultado; verlo como cliente; tocarlo, abrir el PDF y compartir; ver en el detalle el clic a nombre del cliente y crear una iniciativa con esa lista.
- **Informe:** qué se reutilizó, dónde quedó en el menú, endpoints, resultados de los verificadores, capturas y las dependencias pendientes con la fase 17.
