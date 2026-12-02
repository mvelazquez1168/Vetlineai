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

El gancho para la verificación por mención en historias de Instagram (integración de Meta) queda listo para un prompt posterior: un compartido con mención detectada también cuenta como verificado.

Antifraude:
- visitas repetidas del mismo visitante no cuentan;
- el dispositivo del propio cliente no cuenta;
- si a un cliente le llegan muchas visitas en minutos desde el mismo origen, se marca para revisión manual de la clínica en lugar de premiar automáticamente.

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
- desde esa lista, "Crear iniciativa": por ejemplo, un empujón a quienes van en 8 de 10;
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
- **Ayuda:** `docs/ayuda/app-cliente-comparte-y-gana.md`, con el estándar de la guía: cómo crear un programa paso a paso, qué es un compartido verificado y por qué, por qué Facebook no cuenta y por qué cada promoción suma una vez, tipos de premio, canje en Caja, cómo leer el progreso y el reporte al patrocinador.
- **Prueba en navegador con capturas**, usando la vista previa como cliente del 17:
  - crear un programa de 3 compartidos mensuales con premio grooming y cupo 5;
  - compartir tres banners y simular visitas;
  - ver las barras avanzar del lado del cliente y de la clínica;
  - ganar el premio y canjearlo en Caja.
- **Informe:** qué se reutilizó, cómo quedó la verificación, resultados de los verificadores y capturas.
