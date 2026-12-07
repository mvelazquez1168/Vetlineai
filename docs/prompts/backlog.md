# Backlog — anotado, fuera de la cola

> Lo que surge mientras la cola corre. No se ejecuta hasta que Miguel lo priorice. Lo urgente se marca como urgente.

## ÍNDICE DE PENDIENTES (actualizado 2026-12-04) — la fuente única

> Esta lista es la que manda. Todo pendiente nuevo se agrega aquí el mismo día, con su prompt si lo
> tiene. Las secciones de abajo son el detalle.

### En curso
- **Cola de prioridades** (`vetline-clinic-cola-de-prioridades-2026-12-03.md`), puntos 1 a 15 (10 Movimientos, 11 validación IA de receta, 12 WhatsApp asistido en rama sin desplegar, 13 relevamiento de sucursales, 14 verificación de Google y avisos del calendario, 15 referidos versionados, 16 estudios de laboratorio por asignar y consultas no cargadas, 17 claves foráneas sin diferir). Al 4 dic 17:00: desplegados 1 a 11, 14 y 15; 12 en rama `vetline-clinic/20-whatsapp-asistido` (sin unir); 13 hecho (`docs/reportes/relevamiento-sucursales-2026-12-04.md`, para que Miguel lo lea); 16 y 17 cerrándose.
- **App del cliente (PWA)** en la rama `app-cliente/fase-1` (sesión 2, sin unir ni desplegar): fases 0, 1, 2 y 3 **hechas**; 17 banners en curso; 17b a continuación; fase 4 lista (`vetline-clinic-app-cliente-fase-4-pagos-avisos-y-asistente.md`).
- **17 · Banners de la app del cliente** (`vetline-clinic-17-banners-app-cliente.md`): **en curso** en la sesión 2. Va en la fase 4 de la app (pantalla 17 Promociones y el carrusel de Inicio): administración de banners, segmentación, destino del clic (texto, PDF, URL, acción) y medición de vistas, clics y compartidos por cliente.
- **17b · Comparte y gana** (`vetline-clinic-17b-programa-comparte-y-gana.md`): encadenado en la sesión 2 después del 17. Va después del 17, en la fase 4 (pantallas 19 y 20).

### Antes del 16 de diciembre
- **Conciliación de la migración**: hecha (punto 28, seis hallazgos). **Correcciones aprobadas** en la cola, punto 29: teléfonos, correos de más, ventas con la clave correcta y descuentos, especie deducida. El hallazgo 6 (criterio de vacunas) lo confirma la hija de Miguel.

### Antes del piloto del 9 (de Miguel)
- **Revisar y publicar los textos legales de Vetline** (términos y privacidad): en producción hay texto de ejemplo desde agosto. Code los deja en borrador con «⚠ confirmar».
- **Términos y privacidad de la clínica para la app del cliente**: el texto base tiene que decir que se registra qué banners ve, toca y comparte cada cliente (pendiente del 17).

- **Cambiar el «responder a» de los correos a clientes** (hoy `vamzz@hotmail.com`, el correo personal de Miguel) por un correo de Medicavet. **Antes del 16**, cuando se encienden los avisos. Falta que Miguel diga qué correo.

### Después del arranque del 16 de diciembre
- **Un solo despliegue con la app completa (decisión de Miguel, 4 dic 18:55):** cuando la sesión 2 cierre la fase 4, la sesión 1 une la rama entera y despliega (`vetline-clinic-union-y-despliegue-app-cliente.md`).
- **Unión y despliegue (plan original, 4 dic):** cuando la sesión 1 cierre el punto 15 (y el 16 y 17 si ya están) y la sesión 2 cierre el 17b y la fase 4, se une `app-cliente/fase-1` a la integración y se despliega todo lo pendiente. La rama del WhatsApp asistido (punto 12) **no** entra en esa unión: espera al arranque del 16. Antes: snapshot de RDS, renumerar migraciones (integración ya llega a la 246), **reconciliar el índice único de `crm_consentimientos`** (la rama de la app lo pasa a 4 columnas con `grupo`; el código de recordatorios de la integración espera 3: elegir uno y adaptar el otro), revisar «Cambios en código compartido», cadena completa. Resolver que el código de acceso de la app salga a la lista de prueba en producción aunque `CORREOS_APAGADOS=1`. La app queda apagada en Medicavet y encendida en Clinica Demo Vetline.
- **Unir la rama de la app del cliente y desplegarla** (revisar «Cambios en código compartido» del informe: `labModelo.ts` renombrado, firma de `firmarRecetaDeAtencion`).
- **Ajustes del asesor** (sección «Asesor en Inicio», punto 4) y la **pasada visual del 16c**.

### Guardado para la Principal, sin enviar todavía (6 dic, decisión de Miguel)
- **Chat del equipo: el backend existe y la pantalla no** (vacíos V-016 a V-020 de Manual, en `git show manual/usuario:docs/manual/vacios-encontrados.md`). Mensaje listo para la Principal:
  > Que **«Avisarle al médico»** llame a `POST /chat/avisar-al-medico`, con el aviso ámbar y el recordatorio a los 15 minutos (V-017); que exista la pantalla del pedido **«cárgale esto»** —recepción pide la transcripción de una receta y el médico la revisa y confirma— (V-018); que se vea el **«Visto»** en las directas con `ultimoLeidoEn` (V-016); que se puedan editar los **mensajes rápidos** de la clínica y los **participantes de un grupo** (V-019); y que el botón de **mencionar** muestre un nombre que distinga a cada persona, no la primera palabra (V-020). Pasada visual con dos sesiones abiertas a la vez. Despliega al cerrar.

### Publicar el manual dentro de Vetline Clinic (6 dic; manual terminado el 6 dic 23:30)
- Decisión de Miguel: **se publica la versión completa** (una sola, sin versión recortada para la clínica).
- **Principal**: unir `manual/usuario` (solo `docs/manual/`); servir el manual solo con sesión (`GET /api/manual`, fuera de la carpeta pública, abierto con el token como los PDF), entrada «Manual de usuario» en ayuda y Ctrl + K, «Ver en el manual» en las respuestas de la ayuda, capítulo de la pantalla actual desde «¿Qué estoy viendo aquí?», y el manual incluido en cada despliegue. Prueba: sin sesión, 401.
- **21 vacíos** de `docs/manual/vacios-encontrados.md` por repartir (V-016 a V-020 ya guardados arriba).

### Enero
- **Soporte para varias sucursales** (IMPORTANTE): construir según el relevamiento (`docs/reportes/relevamiento-sucursales-2026-12-04.md`), con las decisiones de Miguel.
- **Toma física de inventario y encender caja, inventario y facturación en Medicavet** (la preparación se hace en la cola, punto 24).
- **Encender la app del cliente en Medicavet**.

---

## IMPORTANTE · 2026-12-03 · Soporte para varias sucursales (enero)

> **Pendiente importante de Miguel.** No se ejecuta en diciembre. Va en enero, después de estabilizar Medicavet y **antes** de terminar caja, compras e inventario.

Vetline Clinic hoy es de **una clínica, un local**: no existe la entidad «sede» (lo anotaron las migraciones 017, 183 y 198; en facturación y caja, `sucursal` y `terminal` son solo los códigos de Hacienda). Miguel quiere vender Vetline Clinic a **otras cadenas**, y sin sucursales queda limitado a clínicas de un solo local.

- **Forma elegida:** la sede como dimensión dentro de la clínica (no una clínica por sucursal, que separa clientes y expedientes). Los datos existentes pasan a la «sede principal».
- **Áreas afectadas:** agenda (salas, médicos, horarios y elegir sede al pedir cita), caja y facturación (sesiones, arqueo y consecutivos por sucursal), inventario (existencias por sede, traslados, bodega central), medicamentos controlados (libro y regencia por establecimiento, obligación legal), personal y permisos por sede, precios por sede, reportes, estacionalidad y asesor con comparación entre sucursales, CRM, campañas y avisos segmentados por sede, y app del cliente (elegir sucursal, horarios y banners por sede).
- **Para una cadena, en la misma lista:** reportes consolidados, roles de cadena y de sucursal, catálogo central con precio por sede, compras consolidadas, y el importador de Digital Vet empaquetado como argumento de venta.
- **Primer paso:** un relevamiento (dónde haría falta la sede en cada tabla y pantalla, y el tamaño real), sin construir nada. Estimación inicial de la construcción: 4 a 7 días de trabajo.

## 2026-12-02 · Asesor en Inicio (prueba en navegador)

> Los puntos 1 a 3 pasaron a `vetline-clinic-ajustes-asesor-cierre-2026-12-02.md`, que va después del 16c. Queda en backlog solo el punto 4.

1. **«¿Qué estoy viendo aquí?» en una pantalla sin explicación escrita.** En `/inicio` responde «Todavía no tengo escrita la explicación de /inicio. Queda registrado para agregarla».
   - Muestra la ruta cruda, cuando el urgente pedía siempre el nombre legible.
   - No pasa al modelo con el contexto de la pantalla, que era el respaldo pedido.
   - Hay que escribir la explicación de Inicio y revisar qué otras pantallas del menú no tienen la suya.
2. **Al conversar, «Preguntas sugeridas» queda vacía.**
   - Con la conversación iniciada, el panel solo muestra `deLaPantalla` (`PanelAsesor.tsx`, rama `conversando`). Si la pantalla no tiene preguntas propias en el catálogo, como Inicio, al desplegar no aparece nada.
   - Corrección: que la lista desplegada muestre siempre algo. Primero las de la pantalla; si no hay, las favoritas, las recientes y las principales por categoría.
   - Inicio necesita preguntas propias: «¿Cómo va la clínica hoy?», «¿Qué es lo más urgente?», «¿Cómo voy este mes contra el pasado?».
   - El título plegado tiene que verse como un control: que muestre la cantidad, por ejemplo «Preguntas sugeridas (6)».
3. **«El resumen de la mañana» muestra el markdown crudo.** Se ven los asteriscos: `**Lo más urgente: …**`. El texto de la IA no se renderiza.
4. **«En consulta · 113 h 42 min».** Hay pacientes de demostración que llevan días «en consulta». Revisar si la demo debería cerrar esas atenciones o si la tarjeta debería marcar las atenciones abiertas demasiado tiempo.

## 16c restante, para enero

El 16c quedó cerrado con A, B y C (`d006f9f`). Lo construido está verificado por cadena y build;
lo que falta es **la pasada visual**, que Miguel decidió no bloquear:

- **Reportes › Análisis › Salud del negocio** — leer la tabla por período, cambiar un supuesto y
  ver recalcular, abrir las dos listas (clientes perdidos y de una sola visita), comprobar que el
  aviso de cambios sin guardar aparece al salir con un supuesto a medio escribir.
- **Las cinco preguntas del asesor** (migración 222) — que aparezcan en «De esta pantalla» estando
  en `/reportes/analisis` y que el botón «ver de dónde sale» caiga en la pestaña correcta.
- **El manual** `docs/ayuda/salud-del-negocio.md` — ya escrito y en el índice; falta leerlo contra
  la pantalla real para que no prometa un botón que no está donde dice.

Queda además una decisión de producto, no de código: **qué fuente se cita como referente del
sector** para la retención. `referentes_sector` está creada y vacía a propósito.

## 19 — Medicamentos controlados: PARCIAL, se retoma en enero

Miguel lo movió a enero el 2026-12-02: **en diciembre el inventario de Medicavet está apagado** y
el libro de controlados se activa con la toma física. Se retoma **antes de compras**.

### Lo que ya está hecho y aplicado

- **Migración 224** (`224_medicamentos_controlados.sql`), aplicada en desarrollo:
  - `ctl_sustancias` — catálogo por país, de plataforma o de la clínica, con semilla de Costa Rica
    de 10 principios activos **todos marcados «por verificar»** (ketamina, diazepam, midazolam,
    fenobarbital, butorfanol, buprenorfina, fentanilo, morfina, metadona, tramadol);
  - `inv_productos.sustancia_controlada_id`, `concentracion`, `unidad_control` — un producto es
    controlado si tiene sustancia; no hay una bandera aparte que pueda desincronizarse;
  - `ctl_configuracion` por clínica — país, formulario oficial obligatorio, frecuencia de arqueo,
    días de envase abierto, bodega de resguardo y responsable;
  - `ctl_envases` — los frascos abiertos, con su resto y su vencimiento de apertura;
  - **`ctl_libro`** — solo de inserción, con un trigger que rechaza `UPDATE` y `DELETE`, y otro
    que calcula el saldo, **rechaza el negativo** y **encadena el hash** (los dos en la base, no
    en la aplicación: un `INSERT` directo tiene que quedar encadenado igual);
  - `ctl_arqueos` + `ctl_arqueo_lineas`, `ctl_desechos_pendientes`;
  - `receta_items.formulario_oficial`, `dispensado_en`, `dispensado_por`;
  - los **9 permisos** del §3 con su reparto de fábrica;
  - RLS forzada en todo, y `ctl_sustancias` mixta (plataforma + clínica).
- **`backend/src/controlados/libro.ts`** — `productoControlado`, conversión entre unidad de
  inventario y unidad de control, `escribirAsiento` (el único camino), `tipoDeAsientoPara`,
  `verLibro`, `verificarIntegridad` (recalcula la cadena **en la base**, con la misma fórmula del
  trigger) y `saldosDelLibro`.

### Lo que falta

Todo lo que toca el resto del sistema, que es la mayor parte:

- **enganchar `registrarMovimiento`** para que escriba el asiento en la misma transacción —hoy
  `libro.ts` no tiene ningún llamador—;
- envases abiertos en la atención (§6), testigo de desechos desde su propia sesión, bloqueo del
  cierre de la atención sin dosis/lote/envase;
- receta y dispensa con el número de formulario oficial y la leyenda en el PDF (§7);
- arqueos (§8), alertas (§9) y reportes PDF/Excel con plantilla por país (§10);
- las pantallas: sustancias, libro de control, arqueos, resguardo;
- el verificador con los siete tests del §12, los datos de demostración y el manual
  `docs/ayuda/medicamentos-controlados.md`.

### Lo que hay que mirar al retomar

- **No hay tabla de sedes**: el resguardo cuelga de una bodega. Si para enero existe el concepto
  de sede, hay que mover `ctl_configuracion.bodega_resguardo_id`.
- La semilla de sustancias **no está verificada con la Junta de Vigilancia de Drogas ni con el
  Colegio**. La pantalla tiene que decirlo y la clínica tiene que confirmarla.

---

## Preguntas y explicaciones del asesor que faltan (3 dic 2026)

Del relevamiento del cierre del asesor —ver `docs/reportes/cierre-del-asesor-2026-12-03.md`—.
Nada de esto está roto: donde falta, «¿Qué estoy viendo aquí?» contesta con el respaldo del
modelo y lo dice. Se escriben a medida que las pantallas se usen de verdad.

**Preguntas propias que valdría la pena agregar:**

- **Facturación electrónica** — cuánto se emitió en el mes, qué quedó rechazado por Hacienda y
  desde cuándo.
- **Propietarios** — quiénes no vuelven y quiénes gastan más. Hoy esas preguntas viven en el CRM.

**Explicaciones escritas que faltan**, por pantalla:

| Pantalla | Qué falta |
|---|---|
| Agenda › Horarios, Analíticas, Notificaciones | las tres enteras |
| Caja | el cobro, los paquetes y el arqueo (hay una: lo que está por cobrar) |
| CRM | segmentos, campañas y oportunidades (hay una: la bandeja del día) |
| Inventario | compras, movimientos y alertas (hay dos) |
| Expediente | las 12 pestañas se explican en bloque; cada una merece la suya |
| Facturación, Propietarios, Personal, Catálogos, Plan | sin ninguna |

---

## Cambio obligatorio de contraseña en el primer ingreso (4 dic 2026)

Lo que quedó afuera al cerrar **D-013**. Hoy cada persona ya puede cambiar su contraseña
(`/mi-perfil/contrasena`), pero nada la obliga: el usuario que nace con una contraseña tecleada por
otro en una terminal puede quedarse con ella para siempre.

**Cómo iría**, con el motivo ya medido en D-013: una marca en `personas` —no una acción requerida de
Keycloak, que rompe el ingreso por *direct grant* con «Account is not fully set up»— que el frontend
respeta después del login y que lleva a la pantalla que ya existe. Se apaga al cambiarla.

No es urgente para el piloto: el camino para rotarla existe y funciona.
