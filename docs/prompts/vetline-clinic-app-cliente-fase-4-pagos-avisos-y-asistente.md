# Vetline Clinic — App del cliente (PWA) · Fase 4: pagos, avisos, invitar y asistente con IA

> **Regla de alcance.** Haz solo la fase 4 y detente al terminar. Va **después del 17b**, en el mismo
> worktree y la misma rama. **No despliegues.** Antes de empezar, trae lo último de la otra sesión
> (`git merge integracion/2026-11-28`): ahí están los referidos versionados (punto 15) si ya se
> cerraron, y la validación de receta con IA (punto 11).
>
> Relee `docs/diseno/app-cliente/recorrido.html`, pantallas **15, 16, 18, 21 y 22** (las 17, 19 y 20
> ya las cubrieron el 17 y el 17b), y los informes de las fases 1 a 3, 17 y 17b. Releva y reutiliza:
> paquetes y su consumo (15b), referidos (15b y punto 15), comprobantes y tiquetes (facturación),
> notificaciones, consentimientos, la agenda y las reservas en línea de la fase 3, el contexto clínico
> que ya arma Vetline Ai para sus agentes y el consumo de IA por clínica.
>
> **La regla de código compartido sigue vigente.**

## 1. Paquetes y pagos (pantalla 15)

- Cada paquete vigente del cliente: mascota, vencimiento, estado y, por cada componente, cuánto le
  queda («Quedan 2 de 4») con su barra. Los vencidos o agotados, aparte.
- **Facturas y tiquetes**: lista de compras con fecha, mascota, monto (o «Cubierto por paquete») y
  descarga del **comprobante electrónico** y del **tiquete** cuando existen. Si la clínica no emite
  comprobantes electrónicos en Vetline todavía (Medicavet hasta enero), se muestra solo lo que exista,
  sin botones rotos.
- Texto fijo: «Los pagos se hacen en la clínica». **Nada de cobros en la app** en esta fase.
- Se completa el destino **«ver un paquete»** de los banners (17), que quedó pendiente porque esta
  pantalla no existía.
- Se completa la entrada «Paquetes y pagos» de Mi cuenta y el botón «Descargar factura de la visita»
  del informe (fase 2).

## 2. Avisos (pantalla 16)

- **Centro de avisos**: todo lo que la clínica le avisó al cliente, en un solo lugar y por fecha
  (hoy, esta semana, antes): recordatorios, citas, dosis, informes y resultados publicados,
  seguimientos, promociones (si las aceptó). Marcar como leído; el punto naranja de la campana en
  Inicio cuando hay nuevos.
- **Notificaciones push** (web push), que las fases anteriores dejaron fuera: pedir permiso en el
  momento oportuno (no al entrar por primera vez), registrar el dispositivo, y enviar por push los
  mismos avisos que ya salen por correo, como **un canal más del mecanismo existente**
  (`emitirNotificacion` + `puedeEnviar()`), respetando consentimientos, topes y el bloqueo de las
  clínicas de demostración (en la demo, push solo a los dispositivos del cliente de prueba). En
  iPhone, solo funciona con la app instalada: decirlo en la pantalla.

## 3. Invite a un amigo (pantalla 18)

- El **código personal** y el enlace del cliente (el de referidos, uno solo por cliente), compartir
  por WhatsApp o copiar el enlace, **cómo funciona** (el beneficio para quien invita y para el
  invitado, tal como lo define la versión vigente del programa) y **el estado de cada invitado**
  (invitado, registrado, primera visita, beneficio otorgado).
- Si los referidos versionados (punto 15) ya están en la rama de integración, usa la versión vigente
  y la regla por línea de negocio; si no, usa el programa actual **sin modificarlo**.

## 4. Asistente con IA (pantallas 21 y 22)

El asistente **orienta**, no atiende. Es la única pieza de la app que habla con un modelo.

- **Con el expediente a la vista**: responde sobre la mascota que el cliente elige, usando solo lo que
  la app ya puede mostrarle (datos, vacunas, desparasitación, recetas vigentes, informes y resultados
  publicados). **Nunca** lo que está en borrador, retenido o en notas internas.
- **Recibe fotos** (heces, heridas, piel, alimento): hasta 3 por mensaje, guardadas en la ficha del
  paciente como «enviadas por el cliente» y visibles para la clínica.
- **Dice qué señales vigilar** y cuándo llamar. Ante cualquier señal de urgencia (dificultad para
  respirar, convulsiones, sangrado, intoxicación, etc.) corta la orientación y muestra el teléfono de la
  clínica: «esta app no atiende emergencias».
- **No diagnostica ni receta.** No cambia dosis. Cuando la pregunta necesita a la doctora, **lo dice y
  ofrece agendar ahí mismo** (pantalla 22): propone el servicio adecuado y las horas libres de las
  reservas en línea de la fase 3, y crea la cita (o la solicitud) por el mismo camino.
- **Cada conversación queda en la ficha del paciente** para la clínica, con las fotos, y la clínica
  puede marcarla como revisada. Si el asistente detectó urgencia o el cliente insistió en algo clínico,
  se crea una tarea para recepción.
- **Consumo de IA**: cada conversación cuenta en el consumo de la clínica. Interruptor por clínica para
  encender o apagar el asistente, y tope diario por cliente. Sin saldo, el asistente se oculta y la app
  sigue funcionando.
- La primera vez, el cliente acepta un aviso propio: «es una inteligencia artificial: orienta, pero no
  reemplaza a la veterinaria».

## 4b. Dos cosas que dejaron el 17 y el 17b

- **Pantalla de patrocinios** en la clínica: alta, edición y cierre de un patrocinio (proveedor,
  producto, unidades aportadas, vigencia, cuántas quedan), sobre el backend que ya construyó el 17b.
  Hoy solo se crean por API.
- **La plantilla de términos y privacidad de la clínica** para la app: que exista, y que diga que la
  clínica registra qué banners ve, toca y comparte cada cliente, para ofrecerle promociones y premios,
  y que esos datos no salen de la clínica (lo pide el 17, §8). Queda como texto base editable por la
  clínica.

## 5. Pruebas

Verificador `verificar_app_cliente_fase4.ts` en `antes-del-despliegue`: un cliente no ve paquetes,
comprobantes ni conversaciones de otro; el contexto del asistente no incluye nada no publicado ni notas
internas (prueba con un borrador y una nota interna presentes); una señal de urgencia corta la
orientación y crea la tarea; el asistente no agenda fuera de las horas abiertas; push respeta
consentimiento y el bloqueo de demostración; sin saldo de IA el asistente no responde. Cadena completa
y `npm run build`.

## 6. Para que Miguel la pruebe

En la Clinica Demo Vetline, sobre el cliente de prueba: un paquete con consumos, dos compras con su
tiquete, avisos de varios tipos, dos invitados en distintos estados y el asistente encendido. En el
informe: qué preguntarle al asistente para ver una orientación normal, una urgencia y una derivación a
cita.

**Al terminar, detente.** La app del cliente queda completa (22 pantallas) en la rama, lista para unir.
