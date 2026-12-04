# Vetline Clinic — App del cliente (PWA) · Fase 0 y Fase 1: acceso y mascotas

> **Regla de alcance.** Haz **solo** la fase 0 y la fase 1 de este documento. Al cerrar la fase 1,
> **detente**. Las fases 2, 3 y 4 tendrán su propio prompt. Nada de mejoras ni bloques no pedidos.
> Detente y pregunta solo ante una contradicción, una decisión irreversible o un trabajo mucho mayor
> al supuesto.
>
> **Prioridad.** Esta app va **después** de la cola de prioridades
> (`vetline-clinic-cola-de-prioridades-2026-12-03.md`), como mínimo después de su punto 4. Si el
> piloto de Medicavet (9 de diciembre) destapa algo urgente, eso pasa primero: pausa la app, corrígelo
> y retoma.

## Diseño de referencia

**`docs/diseno/app-cliente/recorrido.html`**: el recorrido de la app pantalla por pantalla (las 22
pantallas, cada una con su fase, su título y su descripción en los atributos `data-phase`,
`data-title` y `data-desc`). Ábrelo y léelo **antes** de construir: es la referencia visual y de
comportamiento, y las pantallas se construyen **fieles a ese diseño** (estructura, jerarquía,
textos, colores y medidas), adaptando solo lo que los datos reales obliguen. Los datos del diseño
(Ana, Toby, Luna, Dra. Vega) son de ejemplo. Lo que hay que respetar: colores, tipografía (Plus Jakarta Sans), tarjetas, barra
inferior de cuatro pestañas (Inicio, Mascotas, Citas, Cuenta), textos en «usted» y lenguaje simple.
El recorrido ya divide la app en fases; este prompt sigue esa división:

| Fase | Pantallas del recorrido |
|---|---|
| **1 · Acceso y mascotas** (este prompt) | 1 Entrar · 2 Términos y privacidad · 3 Inicio · 4 Ficha de la mascota · 5 Carné de vacunas |
| 2 · Después de la visita | 6 Informe · 7 Documentos · 8 Receta y dosis · 9 Seguimiento · 10 Laboratorio · 11 Evolución |
| 3 · Citas y cuenta | 12 Mis citas · 13 Pedir cita · 14 Mi cuenta |
| 4 · Pagos, promociones, retos y asistente | 15 Paquetes y pagos · 16 Avisos · 17 Promociones · 18 Invite a un amigo · 19 Comparte y gana · 20 Mis premios · 21 Asistente con IA · 22 El asistente agenda (con los prompts 17 y 17b) |

## Decisiones de la fase 0 (tomadas, 4 de diciembre)

La fase 0 está hecha: `docs/reportes/app-cliente-fase-0-relevamiento-2026-12-04.md`. **No la repitas.**
Se aprueban sus decisiones y se aplican en la fase 1:

1. **Dónde vive:** `app.vetlineai.com/c/<clinica>`, con `tenants.slug` (relleno para las 18 clínicas)
   y el `location /c/` en nginx. El subdominio queda anotado para después.
2. **Autenticación:** sesión propia del backend con código por correo, firmada aparte de Keycloak,
   para que ningún endpoint de la clínica pueda aceptarla.
3. **PWA:** entrada aparte en el mismo paquete `frontend/`, con manifiesto generado por el backend por
   clínica y el «sin conexión» resuelto desde la app (`/api/*` sigue siendo NetworkOnly).
4. **La clínica de prueba es «Clinica Demo Vetline»**, la del 21c, que **sí existe en producción**
   (`8e2ce86d-dc24-4571-898f-d4d0b99e927b`, cargada con los datos anonimizados de Medicavet; ver
   `docs/reportes/noche-2026-12-03.md` §3). El relevamiento no la encontró porque miró la base
   **local**, no la de producción. «Clínica All Pets» es de la base local: no se usa. Que la migración
   de esta fase deje `es_demostracion = true` en Clinica Demo Vetline en producción (por id, sin
   tocar ninguna otra clínica), porque el bloqueo de correos del punto 5 depende de esa marca.
5. **El bloqueo permanente de correos de las clínicas de demostración se construye en esta fase**, como
   propone el informe (§4): en el punto único de envío, si `tenants.es_demostracion`, el correo no sale
   y queda registrado con el motivo. La única excepción es el **código de acceso** a la lista de
   direcciones de prueba, con `vamzz2026@gmail.com`.
6. **El QR revocable** lleva `revocado_en` y `revocado_por` en `exp_certificados_vacunas`, que
   `verificarCertificado` mire, y el botón en la ficha de la clínica. El carné que pide el cliente
   **reusa el último vigente** y se reemite solo si cambió el contenido.

---

## Fase 0 · Relevamiento

Antes de construir, que exista un informe corto en `docs/reportes/` con qué se reutiliza y qué se
crea:

- el frontend actual y su configuración PWA (manifiesto, íconos en `frontend/public`, service worker
  si lo hay) y si conviene que la app del cliente sea una entrada aparte dentro del mismo frontend o
  un paquete propio. Recomienda y decide; explica por qué;
- cómo se resuelve hoy la clínica por subdominio o por ruta, para servir la app en
  `<clinica>.vetlineai.com` (en el diseño, `medicavet.vetlineai.com`) o, si eso exige DNS y Caddy
  nuevos, en una ruta como `app.vetlineai.com/c/<clinica>`. Decide la opción que funcione ya en
  producción y deja la otra anotada;
- la autenticación: hoy los usuarios de la clínica entran por Keycloak. Los **clientes** no son
  usuarios de la clínica. Releva si conviene un realm o cliente de Keycloak aparte, o una sesión propia
  del backend con código por correo. Decide con estos criterios: el cliente nunca puede ver nada de
  otra clínica ni de otro cliente, y nunca puede llegar a una pantalla de la clínica;
- el envío de correos (Resend), sus interruptores por clínica y el bloqueo permanente de correos de
  la Clínica Demo Vetline (21c);
- lo que ya existe para mascotas, vacunas, desparasitaciones y la vista `preventivos_vigentes`, para
  no recalcular nada por otro camino;
- el almacenamiento de archivos, para la foto de la mascota;
- el módulo `app_cliente`: si ya lo creó el prompt 17, se usa ese; si no, se crea aquí.

## Fase 1 · Acceso y mascotas

### 1. Módulo y encendido

- La app vive en el módulo **`app_cliente`** de `tenantModulos.ts`, con su interruptor por clínica
  en Plataforma › Clínicas › detalle › Módulos, como los demás.
- **Encendido en la Clínica Demo Vetline** desde esta fase, para que Miguel la pruebe.
- **Apagado en Medicavet.** No lo enciendas: lo enciende Miguel cuando decida.
- Con el módulo apagado, la dirección de la app de esa clínica muestra una página neutra («Esta
  clínica todavía no tiene su app») y ningún endpoint de la app responde datos.

### 2. Entrar (pantalla 1)

- El cliente escribe **el correo que tiene registrado en la clínica** y recibe un **código de 6
  dígitos**, que vence en 10 minutos. Sin contraseña.
- Si el correo no está registrado, la pantalla dice lo mismo que si lo estuviera («si el correo está
  registrado, le llegó un código») para no revelar quién es cliente. Abajo, el aviso del diseño: use el
  correo registrado; si cambió, pídale a la recepción que lo actualice.
- Límites: como máximo 5 códigos por correo por hora y 5 intentos fallidos por código. Después,
  espera de 15 minutos con un mensaje claro.
- «Reenviar código» y «Usar otro correo».
- Si un correo pertenece a **más de un cliente** de la misma clínica (pasa con familias), se elige
  cuál al entrar.
- La sesión dura 30 días en el teléfono, con cierre de sesión en Cuenta. Es un cliente: nunca obtiene
  permisos de usuario de la clínica.
- **El código es un correo transaccional**, no un recordatorio ni una campaña. Sale aunque los
  recordatorios de la clínica estén apagados, **salvo en la Clínica Demo Vetline**, cuyos correos
  siguen bloqueados: ahí el código solo puede salir a una **lista de direcciones de prueba**
  configurable por plataforma. Agrega `vamzz2026@gmail.com` a esa lista.

### 3. Términos y privacidad (pantalla 2)

- La primera vez, y cada vez que la clínica publica una versión nueva, el cliente ve un resumen y los
  enlaces a los textos completos, y acepta con una casilla.
- Los textos los **redacta la clínica** en una pantalla simple de administración (dentro del módulo
  `app_cliente`, en el lugar del menú que el relevamiento muestre más natural), con versión y fecha de
  vigencia. Deja un texto base editable, con el aviso «Esta app no atiende emergencias» y el teléfono
  de la clínica tomado de su configuración.
- Se guarda quién aceptó, qué versión y cuándo.

### 4. Inicio (pantalla 3)

- Saludo con el nombre del cliente y sus mascotas activas en tarjetas, con foto, especie, raza y edad.
- En cada tarjeta, lo próximo que necesita atención: una vacuna o desparasitación por vencer o
  vencida, con la misma definición de `preventivos_vigentes` que usa la clínica. Si está todo al día,
  «Todo al día».
- **El carrusel de promociones y el bloque «Lo próximo» no van en esta fase.** Deja su lugar
  previsto en el diseño, sin contenido de relleno. Tampoco la dosis de hoy (es de la fase 2).
- Las mascotas fallecidas o inactivas no aparecen en Inicio. En Mascotas, en una sección aparte.

### 5. Ficha de la mascota (pantalla 4)

- Foto, nombre, especie, raza, sexo, edad y último peso con su fecha.
- **El cliente puede cambiar la foto** desde el teléfono (cámara o galería, recortada en círculo, hasta
  5 MB). La foto nueva también se ve en la ficha de la clínica.
- **Vacunas**: cada serie con su última aplicación y su estado (al día, vence en N días, vencida), y
  el enlace «Ver carné».
- **Desparasitación**: última y próxima, con su estado.
- **Las visitas, los documentos y los resultados de laboratorio no van en esta fase** (fase 2). No
  muestres la sección vacía.
- **Nada interno**: ninguna nota clínica, diagnóstico, comentario del expediente ni dato de otro
  cliente. Lo que la app muestra sale de un conjunto explícito de campos permitidos, no del registro
  completo.

### 6. Carné de vacunas (pantalla 5)

- Con la marca de la clínica (logo y colores de su configuración), los datos de la mascota y del
  responsable, y la tabla vacuna · aplicada · próxima.
- **Descargar PDF** y **Compartir** (el menú de compartir del teléfono).
- **Código QR verificable**: lleva a una página pública que muestra ese carné tal como lo emitió la
  clínica, **sin datos de contacto** del cliente (ni correo, ni teléfono, ni dirección). El enlace del
  QR es un token largo e imposible de adivinar, se puede revocar desde la ficha de la clínica y no
  expone ningún identificador interno.

### 7. PWA

- Instalable en Android y iPhone: manifiesto con el nombre y los colores de la clínica, íconos, y una
  indicación sencilla de cómo «agregar a la pantalla de inicio» en iPhone.
- Funciona en el teléfono como el diseño: 390 px de referencia, áreas táctiles de 44 px o más.
- Sin conexión, muestra lo último que vio (mascotas y carné) con el aviso «Sin conexión: datos de
  la última vez». Nada se edita sin conexión.
- Las notificaciones push **no van en esta fase**.

### 8. Seguridad y pruebas

- Que exista un verificador (`verificar_app_cliente_fase1.ts`) enganchado a `antes-del-despliegue`,
  que pruebe como mínimo:
  - un cliente **no** puede leer mascotas, vacunas ni el carné de otro cliente, ni de otra clínica,
    cambiando identificadores en la URL o en la API;
  - una sesión de cliente **no** puede llamar ningún endpoint de la clínica;
  - con el módulo apagado, la API de la app no devuelve datos;
  - el código vence a los 10 minutos, se bloquea tras 5 intentos y no revela si el correo existe;
  - en la Clínica Demo, el código solo sale a direcciones de la lista de prueba;
  - la página del QR no contiene correo, teléfono ni dirección, y deja de funcionar al revocarla;
  - la ficha no devuelve ningún campo fuera del conjunto permitido.
- Cadena completa `antes-del-despliegue` y `npm run build`.

### 9. Para que Miguel la pruebe

- En la Clínica Demo Vetline, que exista un **cliente de prueba** con el correo
  `vamzz2026@gmail.com`, **dos mascotas** (un perro y un gato) con vacunas y desparasitaciones que
  muestren los tres estados (al día, por vencer y vencida), y una foto en una de ellas. Que no sea un
  cliente real anonimizado: créalo aparte y márcalo como de prueba.
- En el informe final: la dirección de la app, los pasos para instalarla en Android y en iPhone, y qué
  mirar en cada pantalla.

### 10. Despliegue

Despliega al cerrar la fase 1, con el guion de despliegue ya corregido (punto 1 de la cola de
prioridades). Informe en `docs/reportes/` con lo construido, el commit, lo que no se verificó en
navegador y las decisiones del relevamiento.

**Al terminar, detente.**
