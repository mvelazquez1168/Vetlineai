# 18 — Chat interno del equipo

**Fecha:** 2026-11-30 · **Rama:** `integracion/2026-11-28` · **Prompt:**
`docs/prompts/vetline-clinic-18-chat-interno.md`
**Verificación:** `verificar_chat_18.ts` → **46 aserciones, TODO OK** (sin `--transpile-only`).
`antes-del-despliegue` y `npm run build` del frontend en verde; el banco de ayuda sigue 55/55.

---

## 1. La tabla de reutilización, archivo por archivo

| De NutriSmart | A Vetline | Qué se portó tal cual | Qué se adaptó | Qué es nuevo |
|---|---|---|---|---|
| `api/migrations/013_mensajeria.sql` | `backend/src/migrations/195_chat_interno.sql` | `ultimo_mensaje_en` duplicado a propósito (la bandeja ordena por eso); **contadores desnormalizados** escritos en la misma transacción que el mensaje; los dos índices por (conversación, fecha); el CHECK de largo 1–4000 | prefijo `chat_`; `tenant_id` con **RLS forzada** y `ON DELETE CASCADE` en las cinco tablas; `autor_id` con clave foránea de verdad (allá era polimórfico profesional/paciente) | **participantes múltiples** en vez del par fijo; `clave_directa`; los tres tipos (directa, grupo, canal); menciones; mensajes rápidos |
| `api/src/routes/mensajeria.ts` (366 líneas) | `backend/src/chat/conversaciones.ts`, `chat/mensajes.ts`, `routes/chat.routes.ts` | listar, abrir, leer «desde», enviar, no leídos, marcar leído; el `ON CONFLICT … DO UPDATE` para que el `RETURNING` devuelva la fila existente; el **404 y no 403** cuando el hilo no es propio; el `LATERAL` del último mensaje | Fastify → Express; `pool` + `resolverAlcance` → `req.db` con el tenant y la persona del middleware; los permisos del 04 | contexto ligado con permisos; editar (5 min) y eliminar lógico; silenciar; grupos; «avisar al médico» |
| `web-professional/src/api/mensajeria.ts` | `frontend/src/lib/chatApi.ts` | `MAX_MENSAJE` compartido con el `maxLength` del cuadro | el envoltorio autenticado de Vetline | subir adjunto; abrir el chat por evento |
| `components/mensajeria/HiloConversacion.tsx` | `frontend/src/components/chat/HiloChat.tsx` | **los tres arreglos** (abajo), el `SONDEO_MS`, el desplazamiento al último, «Enter envía / Mayús+Enter hace párrafo», el texto que **no se borra** si el envío falla | el sistema de diseño de Vetline y el trato de usted | adjuntos, menciones, rápidos, corregir y eliminar en la burbuja |
| `pages/BandejaMensajes.tsx` | `frontend/src/components/chat/PanelChat.tsx` + `pages/chat/Chat.tsx` | lista + hilo, y el `onCambio` **memorizado** | un solo componente para el panel lateral y la pantalla completa | buscador de personas, crear grupo |
| `lib/fechas.ts` | — | — | se usaron las utilidades de fecha de Vetline, que ya existen | — |

**No se creó ninguna dependencia entre los dos proyectos y no se tocó nada de NutriSmart.**

---

## 2. Los tres defectos de NutriSmart, portados como arreglos

No se portó el código y después se arreglaron: se portaron **con el arreglo puesto y su
comentario**, porque son defectos que no se ven leyendo el código nuevo.

1. **El mensaje que volvía para siempre.** El sondeo reenvía la marca del último mensaje como
   `desde=`. Si el servidor la serializa con `toISOString()` —milisegundos— y la columna guarda
   microsegundos, `creado_en > '…21.015Z'` sigue siendo cierto para ese mismo mensaje: **vuelve en
   cada vuelta**. En NutriSmart el autor veía su propio mensaje multiplicarse cada cinco segundos.
   Acá la marca viaja con `to_char(... .US"Z")` y el verificador comprueba los seis decimales **y**
   que el sondeo con esa marca devuelva cero filas.
2. **`desde` se pasa a Postgres tal cual**, sin `new Date()`: convertirlo tira los microsegundos y
   es el mismo defecto por otra puerta.
3. **La mezcla deduplica por id** y devuelve el arreglo anterior **tal cual** cuando no hay nada
   nuevo (si no, la lista se re-renderiza entera cada cinco segundos sin motivo). Y lo no leído vive
   en una `ref`, no en las dependencias del efecto: `marcarLeida` lo pone a cero, así que el propio
   efecto provocaba el cambio que lo volvía a disparar.

---

## 3. Los defectos propios, encontrados corriendo

1. **`creado_en` sin calificar la tabla es ambiguo.** `personas` también tiene `creado_en`, y la
   consulta del hilo une el mensaje con su autor: Postgres respondió «column reference "creado_en"
   is ambiguous». Lo encontró el verificador en la primera corrida.
2. **Un `useEffect` debajo de un `return null`.** Es la **tercera vez** en este repositorio (la
   ficha del paciente el 27, el modal de la cita el 29). Lo atrapó ESLint, no yo.
3. **Un comentario alcanzaba para engañar al verificador de cambios sin guardar.** Su expresión era
   `/useCambiosSinGuardar/` a secas, así que un archivo que solo **nombraba** el hook en un
   comentario —«no lleva useCambiosSinGuardar porque…»— pasaba como si lo usara. Es la peor clase de
   falso negativo: premia justamente al archivo que explica por qué no cumple. Ahora exige el
   paréntesis de la llamada, y el chat figura en la lista de excepciones con su motivo.

---

## 4. Las decisiones

1. **La privacidad se adopta tal cual de NutriSmart**: la conversación es de quienes están en ella,
   y el administrador **no** entra por ser administrador. Toda función filtra por
   `chat_participantes`; ninguna mira el rol; no hay camino de administrador. La auditoría formal
   queda declarada como pendiente y, cuando exista, tendrá que ser un camino aparte y registrado,
   no un `if (esAdmin)`.
2. **El chat no usa `emitirNotificacion`.** Una fila de `notificaciones` por mensaje dejaría la
   campana inservible (una clínica chica se manda cien mensajes por día), y ese mecanismo existe
   para decidir si algo **sale** de la clínica —consentimiento, canal, plantilla— y mandarlo. El
   contador del chat es su propio contador.
3. **Silenciar y mencionar son dos columnas, no una.** Silenciar deja de pedir atención pero sigue
   contando; la mención atraviesa el silencio, y es lo único que lo atraviesa.
4. **No hay tabla de lecturas por mensaje.** En el canal de toda la clínica serían quince filas por
   mensaje para contestar «¿lo vio?», que la marca por participante contesta igual. El «Visto» de
   las directas sale de comparar `ultimo_leido_en` con la fecha del mensaje.
5. **El contexto ligado guarda el id, no el texto.** El nombre del paciente y el estado de la
   atención se resuelven **al leer**, con los permisos de quien lee: copiarlos en el mensaje sería
   filtrar por escrito lo que el permiso tendría que tapar.
6. **Las menciones viajan como ids** y se validan contra los participantes. Parsear «@Ana María» de
   texto libre es adivinar dónde termina un nombre de dos palabras, y una mención que le llega a la
   persona equivocada es peor que no tener menciones.
7. **Usar el chat no pide permiso y no pide módulo.** Coordinarse es de todo el personal, y el chat
   es infraestructura de la clínica —como la campana—, no un módulo contratable.
8. **El adjunto del chat tiene la RLS más estricta de las tres de `archivos`** (migración 196):
   además del tenant, exige **ser participante de esa conversación**. Un documento del expediente lo
   ve toda la clínica; un adjunto de chat, no: sería leer el hilo ajeno por la ventana. Y `enviar`
   verifica además que el adjunto sea **de esa** conversación, porque la RLS pregunta «¿es
   participante de la conversación del archivo?», no «¿de esta?».
9. **Un solo componente para el panel y la pantalla.** Dos copias de una bandeja divergen, y la que
   se queda atrás es siempre la que menos se mira.

---

## 5. «Cárgale esto» (§4)

| Qué | Quién | Cómo queda |
|---|---|---|
| Servicios y productos en una atención abierta | Con `atencion.cargar_items` (**apagado por omisión**) | Cada ítem con **quién lo cargó** |
| Una línea de receta | Con `atencion.cargar_items`, sin `receta.emitir` | **«Transcrita por [nombre], pendiente de confirmación»** |
| Confirmar lo transcrito | **El médico de esa atención** | `confirmada_por` y `confirmada_en` |
| Cerrar la atención | El médico | **Bloqueado** mientras quede una línea transcrita sin confirmar |

**La marca la decide el servidor a partir del permiso, no el cuerpo de la solicitud.** Si viniera
del cliente, un médico podría marcar su propia receta como transcrita —y entonces nadie tendría que
confirmarla— o una recepción podría mandarla sin marca.

**Es la única regla que bloquea el cierre.** Lo demás que falta (un control sin agendar, un cargo
sin cobrar) avisa y deja seguir: es trabajo pendiente de otra persona. Esto no: es la firma de
quien receta.

---

## 6. Pantallas

| Dónde | Qué |
|---|---|
| Barra superior, al lado de la campana | Ícono con el contador; **ámbar** cuando hay una mención. Abre el panel lateral |
| Menú › Chat del equipo (`/chat`) | La misma bandeja a pantalla completa, para el teléfono y para quien lo usa mucho |
| Ficha del paciente | **Enviar mensaje sobre esto** |
| Inicio › En la clínica ahora | **Avisarle al médico**, con el enlace a la atención y el texto puesto |

---

## 7. Lo que NO quedó hecho

| Qué | Estado | Por qué |
|---|---|---|
| **Aviso push en el teléfono** | **No se construye** | Decisión de Miguel del 2026-11-30: queda para la app del cliente (17). Este repositorio no tiene infraestructura de push (no hay `pushManager` ni suscripciones). |
| **La medición con 10 usuarios** | **Falta** | El prompt pide medir la latencia y la carga del sondeo con diez conectados. Hace falta un entorno con diez sesiones reales. |
| **El botón «Cargar en la atención» desde el mensaje** | **Falta** | El flujo del §4 funciona entero por su pantalla (la atención); lo que falta es el atajo desde la burbuja del mensaje ligado. |
| **La política de retención** | **Creada y sin purga** | `chat.retencion_dias` existe con 0 = «se conservan», que es lo que el prompt pide. No hay job que borre: con 0 no hay nada que borrar, y si la clínica pone un plazo habrá que construirlo. Queda declarado. |
| **Verificación en navegador** | **No hecha** | Nada de este prompt se abrió en un navegador: verificadores, API real y base. |

---

## 8. Pendientes de Miguel

- **La pasada visual con dos usuarios en dos ventanas**, que es como el prompt pide probarlo: una
  directa en los dos sentidos, el leído, un grupo, el canal, un adjunto, una mención en una
  conversación silenciada, «Avisarle al médico» desde Inicio, y el recorrido completo de «cárgale
  esto» hasta el cierre bloqueado.
- **Encender `atencion.cargar_items`** en el rol de recepción de la clínica donde se quiera probar:
  viene apagado a propósito.
- **Decidir si la retención del chat tiene plazo**; si lo tiene, hay que construir la purga.
