# Vetline Clinic — 17b · Programa Comparte y gana

> Va después del 17 (banners), del que usa los eventos `compartido` y `visita_enlace`. Es un reto de gamificación: el cliente comparte las publicaciones de la clínica y, al llegar a una meta en un período, gana un premio. El objetivo es dar a conocer la clínica y traer clientes nuevos, junto con el programa de referidos (15b). Diseño de referencia: la pantalla "Comparte y gana" del artefacto de la app del cliente.

## 0. Relevamiento primero

Se releva y se reutiliza:

- lo que dejó el 17 (banners compartibles y sus eventos);
- el motor de beneficios de fidelización;
- referidos (15b);
- productos, servicios e inventario;
- proveedores (Compras);
- la Caja y su forma de aplicar beneficios;
- Finanzas, para el gasto de mercadeo.

El informe dice qué se reutiliza y qué se crea.

## 1. Decisiones ya tomadas

- **Facebook no cuenta.** Los compartidos que llegan desde Facebook no suman para ningún programa. Facebook prohíbe premiar el compartir en el perfil personal, y la clínica no quiere arriesgar su página. La app no puede quitar Facebook del menú de compartir del teléfono, pero la ayuda y la pantalla del reto dicen que solo cuentan Instagram y WhatsApp.
- **Cada promoción cuenta una sola vez por cliente.** Después de que un compartido verificado de un banner sumó, ese mismo banner ya no vuelve a sumar para ese cliente, ni en Instagram ni en WhatsApp. En la app el banner muestra "Ya compartido ✓" y el botón cambia a "Compartir de nuevo (no suma)".
- **Solo cuentan los compartidos verificados.** Tocar el botón Compartir no prueba que se publicó (ver sección 3).

## 2. El programa (parametrizable por clínica)

Pantalla: **CRM › App del cliente › Comparte y gana**, dentro del módulo `app_cliente`.

| Parámetro | Regla |
|---|---|
| Nombre | "Comparte y gana de diciembre", "Reto Royal Canin" |
| Período | Semanal, mensual o trimestral. Se reinicia solo al empezar cada período |
| Vigencia del programa | Fecha de inicio y fin opcional |
| Meta | Cantidad de compartidos verificados en el período (ej.: 10) |
| Publicaciones que cuentan | Todas las compartibles activas, o una lista elegida (por ejemplo, solo las de un patrocinador) |
| Premio | Ver sección 4 |
| Cupo de premios por período | Ej.: 20. Al agotarse, el programa se cierra hasta el próximo período |
| Tope por cliente | Premios por período (por defecto 1) |
| Vigencia para canjear | Días desde que se gana (por defecto 60) |
| Quién participa | Todos los clientes con la app, o un segmento del CRM |
| Reglamento | Texto o PDF de la clínica, visible en la app |

- **Pueden convivir varios programas.** Un mismo compartido verificado suma en todos los programas activos donde esa publicación cuenta.
- **Alerta de meta imposible:** como cada promoción cuenta una sola vez, la meta exige al menos esa cantidad de publicaciones compartibles en el período. Si el programa pide 10 y solo hay 4 publicaciones válidas activas, la pantalla lo advierte: "Con 4 publicaciones nadie puede llegar a 10. Publique más banners compartibles o baje la meta". El aviso se recalcula durante el período.

## 3. Compartido verificado

Un compartido cuenta (suma 1) cuando se cumplen las tres condiciones:

1. el cliente tocó Compartir en una publicación válida para el programa;
2. **y** su enlace personal para esa publicación recibió al menos una visita de **otra persona**, con estas reglas:
   - identificador anónimo de visitante distinto al del dispositivo del cliente;
   - origen Instagram o WhatsApp según el referer;
   - las visitas que llegan desde Facebook no cuentan;
   - si el referer viene vacío, se toma como WhatsApp;
3. **y** esa publicación todavía no había sumado para ese cliente.

Un compartido con **mención a la clínica en una historia de Instagram**, detectada con la integración de la sección 3b, también cuenta como verificado.

Antifraude:
- visitas repetidas del mismo visitante no cuentan;
- el dispositivo del propio cliente no cuenta;
- si a un cliente le llegan muchas visitas en minutos desde el mismo origen, se marca para revisión manual de la clínica en lugar de premiar automáticamente.

## 3b. Seguir a la clínica en Instagram y vincular la cuenta

Es un reto propio: **«Siga a @clinica en Instagram»**, con premio configurable (por defecto, una sola vez por cliente). Para eso hace falta la integración con Instagram de la clínica.

**Integración con Meta (por clínica):**
- La clínica conecta su cuenta profesional de Instagram desde la configuración del módulo `app_cliente`.
- Se usan la API de mensajería de Instagram y sus webhooks: mensajes, referidos de mensajería y menciones en historias.
- La integración se construye **dentro de Vetline**, sin depender de otros productos. El relevamiento revisa solo lo que ya exista en este repo (por ejemplo, la integración de WhatsApp del 20, si ya está) para compartir el manejo de tokens y webhooks de Meta.
- Se documenta qué permisos y qué revisión de Meta requiere. Mientras la app de Meta no tenga la revisión aprobada, el reto de seguir y la verificación por mención quedan desactivados, y la pantalla dice por qué.

**Cómo se verifica el seguimiento:**
1. En la app, el cliente toca **«Verificar»** en el reto. Se abre Instagram con una conversación con la clínica (enlace `ig.me` con un parámetro de referencia único del cliente).
2. Cuando el cliente envía el mensaje, llega el webhook con su identificador de Instagram (IGSID) y la referencia. El sistema **vincula esa cuenta de Instagram al cliente**: una cuenta por cliente, y una cuenta no puede quedar ligada a dos clientes.
3. Con el consentimiento que da ese mensaje, se consulta el perfil del usuario y su campo `is_user_follow_business`:
   - si sigue a la clínica, se cumple el reto y se emite el premio con su evidencia (IGSID, usuario, fecha y resultado de la consulta);
   - si no la sigue, la clínica responde automáticamente por mensaje: «Síganos y vuelva a tocar Verificar».
4. Al canjear el premio se puede volver a consultar si todavía sigue a la clínica (configurable).

**La cuenta vinculada también sirve para:**
- reconocer las **menciones en historias** de ese cliente (webhook de mención de historia), que cuentan como compartido verificado en los programas (sección 3);
- mostrar en el CRM su usuario de Instagram y si sigue a la clínica.

**Límites que dice la ayuda:**
- **Facebook no se verifica ni se premia:** Meta no permite saber qué persona sigue una página.
- Las menciones en historias solo llegan si la cuenta del cliente es pública, o si es privada pero sigue a la clínica.
- No se guarda el contenido de las historias: solo el registro de la mención (quién, cuándo, identificador). Lo exige Meta.

**Verificación (`verificar_instagram_follow`), con la API de Meta simulada:**
- vínculo por referencia;
- cuenta ya ligada a otro cliente, que se rechaza;
- sigue y no sigue;
- premio una sola vez;
- mención en historia que cuenta como compartido verificado;
- reto desactivado sin revisión de Meta.

## 4. Premios

| Tipo | Ejemplo | Al canjear |
|---|---|---|
| Servicio | Grooming, vacuna, desparasitación, control | Sale a ₡0 en Caja. Los servicios clínicos se canjean con cita: el premio lleva a Pedir cita con el servicio elegido |
| Producto de inventario | 4 latas de alimento blando, un desparasitante | Sale a ₡0, descuenta inventario y registra el costo como gasto de mercadeo en Finanzas |
| Producto de patrocinador | Latas aportadas por un proveedor | Ligado a un proveedor de Compras. Se registra el stock aportado. Sale a ₡0 sin costo para la clínica y descuenta ese stock |
| Descuento | 15 % en la próxima consulta, o ₡5 000 de crédito | Se aplica en Caja como beneficio |

- Todos se emiten con el **motor de beneficios de fidelización**. No se crea otro.
- **Al ganar:** el premio aparece en la app en **"Mis premios"**, con un código QR y su fecha de vencimiento. La notificación del premio pasa por `puedeEnviar()` como cualquier otra.
- **En Caja:** se escanea el QR o se busca por cliente, se aplica y queda la trazabilidad: qué compartidos lo ganaron, cuándo se emitió, cuándo y quién lo canjeó.
- **Premios vencidos:** no se borran, quedan como "vencido" y liberan el cupo para un nuevo premio solo si la clínica lo configura.

## 5. Barras de progreso y premios disponibles

**En la app del cliente** (API para la fase 17), por cada programa en que participa:
- una barra de progreso: "7 de 10 compartidos verificados este mes · le faltan 3";
- los premios disponibles: "Quedan 12 de 20 premios este mes", con aviso cuando quedan pocos ("¡Solo quedan 3!") y estado "Agotado este mes" cuando se acaban;
- la lista de publicaciones que todavía puede compartir para sumar, y las que ya sumaron, marcadas "Ya compartido ✓";
- los compartidos pendientes de verificación: "Compartido, esperando la primera visita".

**En la clínica**, en el detalle de cada programa:
- una barra general de premios emitidos y canjeados contra el cupo del período;
- la lista de participantes con su barra de progreso individual, ordenada por quién está más cerca de la meta, con filtros (cerca de ganar, ganaron, sin avance);
- desde esa lista, "Crear iniciativa" con los filtrados (ver §5c);
- en la ficha del cliente en el CRM, su progreso en cada programa y sus premios.

## 5b. Cada banner dice si compartirlo da beneficio

El cliente tiene que saber, antes de compartir, si ese banner le suma o no. Cada banner compartible muestra un indicador, en el carrusel de Inicio, en Promociones y en el detalle:

| Estado para ese cliente | Indicador |
|---|---|
| Suma en uno o más programas activos donde participa | «+1 en el reto de diciembre» (si suma en varios: «+1 en 2 retos», con el detalle al tocar) |
| Ya sumó (compartido verificado) | «✓ Ya compartido · sumó en el reto» |
| Compartido, esperando verificación | «Compartido · esperando la primera visita» |
| El programa donde sumaría está agotado este período o el cliente ya llegó a su tope | «Reto agotado este mes: compartir no suma» |
| No aplica a ningún programa | Sin indicador de reto. Se puede compartir igual, sin beneficio |

- La API de banners del 17 (`GET /api/app-cliente/banners`) devuelve, por banner y para el cliente que consulta, este estado y los programas en que suma. La app no lo calcula.
- En la clínica, el editor del banner muestra en qué programas cuenta ese banner, para que quien publica sepa qué promete.
- Verificación: se suma a `verificar_comparte_programa` un caso por cada estado de la tabla.

## 5c. Iniciativas desde el programa: avisar a quien está cerca

El progreso de cada cliente en cada programa queda disponible para el CRM, para generar iniciativas que lo empujen a compartir.

**Segmentos nuevos en el CRM** (se usan en Iniciativas y Campañas como cualquier segmento):

| Segmento | Criterio (parametrizable) |
|---|---|
| Cerca de la meta | Le faltan N compartidos o menos (por defecto ≤ 3) y todavía no ganó en este período |
| Quedan pocos premios | El cupo restante del período es ≤ M (por defecto 5) y el cliente tiene avance pero no llegó a la meta |
| Se acaba el período | Faltan D días o menos para el cierre (por defecto 5) y el cliente tiene avance sin premio |
| Empezó y se detuvo | Tiene avance pero no suma un compartido verificado hace X días |
| Sin avance | Participa (tiene la app) y no ha compartido nada en el período |
| Compartidos sin verificar | Compartió pero sus enlaces no recibieron visitas: se le sugiere compartir con alguien que lo abra |

**Iniciativas sugeridas automáticas.** Al cruzar un umbral, el sistema propone una iniciativa en Iniciativas, para que la clínica la apruebe y no se envíe sola. Ejemplos: «7 clientes están a 2 o menos de ganar el grooming», «Quedan 3 premios: 12 clientes con avance». Cada sugerencia trae:
- la lista de clientes;
- el mensaje propuesto con sus datos;
- el canal: notificación de la app y correo; WhatsApp cuando exista.

**Mensajes con datos reales al momento de enviar:**
- Las plantillas usan variables: `{faltan}`, `{meta}`, `{premio}`, `{quedan_premios}`, `{dias_para_cierre}`, `{publicacion_sugerida}`. Ejemplo: «Ana, le faltan 2 compartidos para ganar el grooming de Luna y quedan 3 premios este mes».
- Las variables se calculan **en el momento del envío**, no al crear la iniciativa.
- Si al enviar el cliente ya ganó, ya llegó a su tope o el cupo se agotó, ese cliente se **excluye** solo y la iniciativa lo informa («3 excluidos: ya ganaron»).
- El mensaje lleva un enlace directo a «Comparte y gana» con la siguiente publicación que le suma.

**Límites para no cansar al cliente:**
- como máximo 1 aviso de reto por cliente cada 7 días (configurable);
- respeta el interruptor de comunicaciones de la clínica y las preferencias del cliente: el aviso de retos se apaga en «Mi cuenta», en la línea de promociones;
- todo envío pasa por `puedeEnviar()`.

**Resultado de la iniciativa:** cuántos clientes avisados sumaron compartidos en los 7 días siguientes, cuántos ganaron y cuántos clientes nuevos trajeron sus enlaces. Así la clínica sabe si avisar funciona.

**Verificación:** se suma a `verificar_comparte_programa`:
- cada segmento con sus umbrales;
- la sugerencia automática al cruzar el umbral;
- las variables calculadas al enviar;
- la exclusión de quien ya ganó o quedó sin cupo;
- el límite de un aviso cada 7 días;
- el respeto de `puedeEnviar()` y de la preferencia del cliente.

## 6. Resultados del programa

- Por período: participantes, compartidos verificados, visitas a enlaces, **clientes nuevos que llegaron por esos enlaces** (primera cita o compra en 30 días), premios emitidos y canjeados, costo de los premios y venta de los clientes nuevos.
- **Reporte para el patrocinador** (programas con premio de patrocinador), exportable en PDF: vistas y clics de sus publicaciones, compartidos verificados, premios canjeados y clientes nuevos. Sin datos personales de los clientes.
- El asesor puede responder "¿cómo va Comparte y gana este mes?" con estas cifras, por herramienta y nunca calculadas por el modelo.

## Verificación y entrega

- **`verificar_comparte_programa`:**
  - meta y período, con reinicio al cambiar de período;
  - varios programas sumando con el mismo compartido;
  - cupo agotado que cierra el programa;
  - tope por cliente;
  - alerta de meta imposible;
  - segmentos.
- **`verificar_compartido_verificado`:**
  - sin visita no suma;
  - visita del propio dispositivo no suma;
  - visita desde Facebook no suma;
  - visita desde WhatsApp o Instagram suma;
  - la misma promoción no suma dos veces para el mismo cliente;
  - ráfaga sospechosa queda en revisión.
- **`verificar_premios_canje`:**
  - los cuatro tipos de premio;
  - descuento de inventario y gasto de mercadeo;
  - stock de patrocinador;
  - QR en Caja;
  - vencimiento;
  - trazabilidad completa.
- **Ayuda:** `docs/ayuda/app-cliente-comparte-y-gana.md`, con el estándar de la guía: cómo crear un programa paso a paso, cómo conectar Instagram y cómo funciona el reto de seguir, qué es un compartido verificado y por qué, por qué Facebook no cuenta y por qué cada promoción suma una vez, tipos de premio, canje en Caja, cómo leer el progreso y el reporte al patrocinador.
- **Prueba en navegador con capturas**, usando la vista previa como cliente del 17:
  - crear un programa de 3 compartidos mensuales con premio grooming y cupo 5;
  - compartir tres banners y simular visitas;
  - ver las barras avanzar del lado del cliente y de la clínica;
  - ganar el premio y canjearlo en Caja.
- **Informe:** qué se reutilizó, cómo quedó la verificación, resultados de los verificadores y capturas.
