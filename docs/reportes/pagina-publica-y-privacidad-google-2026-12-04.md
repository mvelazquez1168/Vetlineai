# Página pública de inicio y la privacidad para Google — punto 14, parte 2

Rama `integracion/2026-11-28`. Migración **239**. `docs/prompts/vetline-clinic-google-verificacion-y-avisos-calendario.md`, **parte 2**.

**El texto legal nuevo NO está publicado.** Está cargado como borrador y espera su lectura.

---

## 1. El relevamiento, que cambió dónde va la página

| Qué | Medido | Conclusión |
|---|---|---|
| `vetlineai.com` | resuelve a **208.91.197.13**, sirve «Error. Page cannot be displayed», servidor `openresty` | **no es nuestro servidor**: es la página de estacionamiento del registrador |
| `www.vetlineai.com` | no resuelve | no existe |
| `app.vetlineai.com` | resuelve a **44.197.21.104** | es el nuestro, con Caddy delante |
| `app.vetlineai.com/legal` | **200** | la página pública de términos y privacidad ya existía |

Poner la página de inicio en `vetlineai.com` exige **cambiar un registro de DNS**, y eso está
prohibido en este trabajo. Siguiendo el propio prompt —«o en la raíz que el relevamiento muestre
posible sin tocar DNS»— la página quedó en **`https://app.vetlineai.com/bienvenida`**.

**No se tocó el camino de entrada.** `/` sigue llevando al sistema o al inicio de sesión: convertir
la raíz de la aplicación en una página de presentación habría cambiado lo que ve todos los días
quien trabaja en la clínica, por un requisito de Google.

---

## 2. Lo que ya está publicado y funcionando

### La página pública de inicio

`https://app.vetlineai.com/bienvenida`, sin sesión. Tiene la marca, qué es el producto, los seis
módulos —con **Google Calendar nombrado explícitamente y qué hace**, que es lo que el revisor de
Google va a buscar—, el aviso de que la IA no sustituye al médico, **Solutech S.A.** como empresa,
`soporte@vetlineai.com` como contacto, y **enlaces visibles a Términos y a Privacidad** en el cuerpo
y en el pie.

**Sin datos inventados:** el correo es el que ya usan todos los correos de producción. **No hay
teléfono ni dirección física porque no los tengo**, y Google no los exige. Si los quiere, dígamelos
y los agrego.

### El borrador de documento legal, que antes no existía

Migración **239**: `documentos_legales.es_borrador`, con un índice único parcial —**un solo borrador
por documento**— y un CHECK que impide que un borrador esté activo.

Hacía falta porque **el único camino para escribir un texto legal era publicarlo**: el endpoint del
administrador desactivaba la versión vigente e insertaba la nueva ya activa, en la misma operación.
No había manera de dejar un texto redactado esperando revisión — y un texto legal no lo aprueba
quien lo redacta.

En **Administrador de plataforma › Documentos Legales**: botón **«Guardar como borrador»** junto a
«Publicar nueva versión»; el borrador se ve **siempre**, en un recuadro, con su versión, su fecha,
quién lo escribió y un extracto, y **«Revisar y publicar…»**. Al editar, se edita el borrador y no
el texto vigente: abrir el editor con el texto vigente haría perder el trabajo ajeno.

El endpoint público sigue devolviendo solo `activo = true`: **un borrador nunca se le muestra a
nadie**.

---

## 3. El borrador de la Política de Privacidad

Archivo revisable: **`docs/legal/borrador-politica-privacidad-2026-12-04.md`**. Cargado en
producción como **versión 2.0, borrador**, con
`src/scripts/cargar_borrador_legal.ts` — que **lee el texto del archivo** y no de una copia escrita
a mano, para que no haya dos versiones del mismo documento legal.

Cubre lo que Google exige para `calendar.events`, en castellano llano:

- **qué permisos pedimos y para qué**, con el alcance nombrado;
- **qué guardamos de Google**: el correo de la cuenta, los ids de los eventos que creamos, y de los
  eventos ajenos **solo la hora de inicio y fin** — no el título, ni la descripción, ni los
  invitados, ni el lugar;
- **qué no hacemos**: ni publicidad, ni venta, ni cesión a terceros, ni entrenamiento de modelos;
- la mención expresa de la **Google API Services User Data Policy**, incluidos sus requisitos de
  **Uso Limitado**;
- **cómo se desconecta y cómo se borra**, con el botón de Vetline y el enlace a
  `myaccount.google.com/permissions`.

Y además el resto de la política: responsable, qué datos, aislamiento entre clínicas, IA como
apoyo, correos a los clientes, conservación, seguridad, derechos y cambios.

### Lo que el borrador NO puede contestar, y por qué está marcado

Cuatro cosas llevan **«⚠ confirmar»** en el archivo, porque son decisiones de Solutech S.A. y no
mías:

1. **cuántos días** se conservan los datos después de una cancelación (hoy el sistema aplica una
   ventana de exportación; hay que decir el número que la empresa quiera comprometer);
2. si se nombra al **proveedor del modelo de IA** y su jurisdicción;
3. la mención de la **Ley 8968** y si Solutech S.A. está inscrita ante **PRODHAB**;
4. **domicilio y teléfono**, si se quieren publicar.

Inventar cualquiera de las cuatro sería ponerle a la empresa una obligación que nadie revisó.

---

## 4. Dos hallazgos del relevamiento, que no son de este trabajo

**En producción, los dos documentos legales que el público ve hoy son texto de ejemplo.** Dicen,
literalmente, «[CONTENIDO DE EJEMPLO — reemplazar por el texto legal real antes de producción]», en
490 y 640 caracteres, desde el 9 de agosto. Google **no va a aprobar la app** con una política de
privacidad así, y el piloto del 9 arranca con ellos a la vista.

**En la base de desarrollo hay versiones 1.1 de los dos, escritas a mano, que producción no tiene.**
La de privacidad es un texto de verdad (6 651 caracteres). La de términos y condiciones **empieza
con «Puedo ayudarte a redactar un borrador sólido, con pleno conocimiento del sistema real que
construimos — pero quiero ser…»**: es la respuesta de un asistente pegada dentro del documento
legal. No está en producción, así que nadie la vio nunca; pero conviene saber que esos textos se
cargaron a mano y que uno quedó así.

**Propuesta, para su respuesta:** los términos y condiciones también necesitan un texto real para
el piloto. Puedo redactar un borrador con el mismo criterio —cargado como borrador, con sus «⚠
confirmar»— si me lo pide. No lo hice: el prompt pedía la política de privacidad.

---

## 5. La lista de verificación de Google

### Listo

| | |
|---|---|
| Página de inicio pública, en el dominio | `https://app.vetlineai.com/bienvenida` |
| Enlaces visibles a Términos y a Privacidad | en el cuerpo y en el pie de esa página |
| Página pública de los dos documentos | `https://app.vetlineai.com/legal` |
| La política explica el uso de los datos de Google | **en el borrador**, pendiente de su visto bueno |
| Mención del Uso Limitado de la política de datos de Google | ídem |
| El webhook funciona sin verificar el dominio | comprobado en la parte 1 |
| Alcances usados, y su justificación | `calendar.events` (escribir las citas de Vetline y leer las horas ocupadas), `openid` + `email` (mostrar cuál cuenta quedó conectada). **Ningún alcance de más**: no pedimos `calendar` completo, ni contactos, ni Drive |

### Lo que tiene que hacer usted, en su consola

1. **Publicar la política**, si está de acuerdo con el borrador: Administrador de plataforma ›
   Documentos Legales › Política de Privacidad › «Revisar y publicar…». Antes, resolver las cuatro
   «⚠ confirmar».
2. **Verificar la propiedad del dominio** en Google Search Console, para `vetlineai.com`
   (verificarlo por DNS cubre también `app.vetlineai.com`). **Esto exige un registro TXT en el
   DNS, y el DNS no lo toco**: va con su cuenta del registrador.
3. En **Google Cloud › APIs y servicios › Pantalla de consentimiento de OAuth**:
   - tipo de usuario **Externo**;
   - nombre de la app, logo y correo de soporte;
   - **Página principal de la aplicación**: `https://app.vetlineai.com/bienvenida`;
   - **Política de privacidad**: `https://app.vetlineai.com/legal?doc=politica_privacidad`;
   - **Términos del servicio**: `https://app.vetlineai.com/legal?doc=terminos_condiciones`;
   - **Dominios autorizados**: `vetlineai.com`.
4. **Alcances**: dejar solo `calendar.events`, `openid` y `email`, y escribir la justificación de
   cada uno (el texto está en el §5 «Listo» de este informe, se puede copiar).
5. **Enviar a verificación.** Google suele pedir un **video de demostración** que muestre: la
   pantalla de consentimiento con los alcances, y qué hace la app con ellos —agendar una cita en
   Vetline y verla aparecer en Google Calendar, y mover un evento en Google y verlo entrar en
   Vetline—. Con los avisos instantáneos ya funcionando, ese video dura un minuto.

### Y por qué conviene no dejarlo para después

Mientras la app esté en modo de prueba: **solo entran usuarios de prueba**, la pantalla de
consentimiento muestra la advertencia de app no verificada, y **la conexión vence cada 7 días** —el
canal de avisos de hoy vence el **11 de diciembre**—. Para el arranque del 16 con los médicos de
Medicavet, cada uno tendría que reconectar su calendario cada semana.

---

## 6. Las pruebas

- `tsc` del backend y del frontend, limpios.
- **`npm run build`** del frontend, que corre los verificadores `.mjs` de pantallas y de API
  autenticada: en verde. La página nueva no llama a ninguna API, así que no toca la lista de rutas
  públicas.
- Cadena completa `npm run antes-del-despliegue` (34 verificadores): en verde.
- **El `ON CONFLICT (tipo) WHERE es_borrador` probado de verdad** contra la base: dos guardados
  seguidos del mismo documento devuelven **el mismo id** y dejan **un solo borrador**, que es lo que
  el índice promete.
- El guion de carga **se negó** a trabajar con un archivo sin las marcas de inicio y fin del texto
  —la guarda que impide cargar como documento legal las notas de revisión—.

### Lo que NO se verificó

**No hubo prueba en navegador.** La página de bienvenida y el recuadro del borrador en el
administrador se comprobaron por `tsc`, por el build y por la base; nadie los vio renderizados.

---

## 7. El despliegue

*(se completa al desplegar)*
