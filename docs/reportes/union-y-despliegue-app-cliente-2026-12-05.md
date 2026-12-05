# Unión y despliegue de la app del cliente

**5 de diciembre de 2026.** Rama `integracion/2026-11-28`; se unió `app-cliente/fase-1` en
`a2fb7a2` (fases 1 a 4, los banners del 17 y Comparte y gana del 17b), 76 commits.
Prompt: `docs/prompts/vetline-clinic-union-y-despliegue-app-cliente.md`.

## Antes de unir: el punto 23 quedó estable

El punto 23 (controlados) ya estaba commiteado y desplegado desde ayer (`5d599d7` + `3eceb80`), y lo
mismo el 24 y el 28. Lo que estaba a medias era el **punto 25** —el registro único de envíos—, que
se cerró y commiteó antes de tocar la unión (`26ac5e9`), con su verificador en verde (42 aserciones)
y sin desplegar: su migración 256 viaja con este despliegue.

### Las dos pruebas que la otra sesión veía fallar

Las dos estaban en rojo **en su rama** y en verde en la mía, y la causa era la misma: **la base de
desarrollo es compartida y su rama no tenía mis migraciones**.

| Prueba | Lo que veía | Por qué | Medido después de unir |
|---|---|---|---|
| `fk-diferidas` | una FK de `ctl_plantillas_reporte`, «tabla que existe en la base local pero no en ninguna migración commiteada» | la tabla la crea mi migración **250** y su FK la difiere mi **254**; ninguna de las dos estaba en su rama | **7/7 en verde** |
| `permisos-declarados` | `controlados.registrar` no está en el catálogo | mi migración **249** lo saca del catálogo al unificarlo con `controlados.ver_libro` —copia sus concesiones y borra el permiso viejo—; su rama veía la base ya unificada con un código que todavía lo nombraba | **en verde**: los 83 permisos que el código exige están entre los 99 del catálogo |

No hacía falta corregir código: hacía falta unir. Queda anotado porque es el tercer episodio de la
misma causa, y el patrón conviene tenerlo escrito: **dos ramas sobre una base compartida ven el
esquema de la otra pero no su código**.

## Los dos conflictos de la unión

`git merge` reportó **dos**, los dos en cosas que las dos ramas ampliaron a la vez:

1. **`backend/package.json` — la cadena de verificación.** Cada rama le agregó sus pasos al final.
   Quedaron **los dos conjuntos**: los míos (`controlados-19`, `punto24`, `envios-registro`) y los
   de la app (`app-cliente-fase1` a `fase4`, `marca-de-la-app`, `banners`, `comparte-y-gana`,
   `instagram-follow`, `permisos-declarados`), con el guion de despliegue al final. **58 pasos.**
2. **`TipoInteraccion` en `crm/interacciones.ts`.** Controlados agregó dos tipos
   (`controlado_administrado`, `controlado_dispensado`) y la app cuatro (`seguimiento_respondido`,
   `banner_tocado`, `premio_ganado`, `premio_canjeado`). Quedaron los seis: ninguno reemplaza a otro,
   y cada uno dice qué migración pone su fila en `crm_tipos_evento`.

Todo lo demás se mezcló solo. El análisis del punto 19 ya anticipaba que los conflictos de texto
serían pocos; lo que importaba era lo que compila y no funciona, y eso se revisó punto por punto.

## La decisión del índice de `crm_consentimientos`

**Gana el de cuatro columnas** —`(propietario_id, canal, finalidad, grupo) NULLS NOT DISTINCT`, de
la migración 251 de la app— y no hubo que adaptar el código de los recordatorios.

- El `grupo` es el ajuste fino **dentro** de la finalidad: «apágueme las dosis pero déjeme las
  vacunas». La alternativa era una tabla de consentimientos propia de la app, es decir el mismo
  dato en dos lugares.
- `NULLS NOT DISTINCT` conserva la regla vieja: sigue habiendo **una sola** fila sin grupo por
  (propietario, canal, finalidad), así que el camino de siempre no cambia.
- `registrarConsentimiento` ya llega con el `ON CONFLICT` de cuatro columnas, y se comprobó que
  **no quedó ningún `ON CONFLICT` de tres** en todo el repositorio.
- El verificador del arranque de los recordatorios pasa sin tocarlo —**51 aserciones**— porque lee
  las columnas del código y de la base en vez de tener la lista escrita. Lo único que se actualizó
  fue su mensaje de ayuda, que seguía explicando cómo volver al índice de tres.

## Las migraciones: dos series con los mismos números

Después de unir hay **dos** archivos por cada número del 249 al 254, uno de cada rama:

```
249_app_cliente_fase1.sql   249_controlados_una_sola_fuente.sql
250_app_cliente_fase2.sql   250_controlados_plantilla_reporte.sql
251_app_cliente_fase3.sql   251_controlados_linea_de_tiempo.sql
252_banners_app_cliente.sql 252_controlados_aviso_de_arqueo.sql
253_comparte_y_gana.sql     253_controlados_orden_del_libro.sql
254_app_cliente_fase4.sql   254_controlados_fk_diferida.sql
255_arqueo_ciego_y_toma_inicial.sql
256_registro_unico_de_envios.sql
```

**No se renumeran.** El ejecutor (`src/migrate.ts`) lleva el registro en
`schema_migrations.filename` —clave primaria por **nombre**— y ordena con `.sort()`, así que el
orden es determinista y cada archivo se aplica **una sola vez**. Renumerar haría que las seis de la
app volvieran a correr en desarrollo, donde ya están aplicadas con su nombre actual.

En producción, antes del despliegue, lo aplicado llegaba hasta `255`; faltaban las seis de la app y
la 256.

## El código de acceso de la app, con los avisos apagados

Esto **sí** hubo que construirlo: era el punto 4 del prompt y no estaba.

La clínica de demostración ya bloqueaba todos sus correos **salvo** el código de acceso a una
dirección de `app_cli_correos_prueba` (eso lo trajo la rama). Pero el otro freno —`CORREOS_APAGADOS`,
puesto en producción para el arranque de Medicavet— **también lo simulaba**: el código no habría
llegado nunca.

`seSimulaElEnvio(alPersonal, aLaListaDePrueba)` tiene ahora una segunda excepción, con su propia
bandera y no reusando `alPersonal` —que nombra otra cosa: aquello es «para quien trabaja en la
clínica», esto es «a una casilla nuestra, de prueba»—. Quién decide si una dirección está en la
lista sigue siendo `clinicaDemostracion.ts`, en un solo lugar.

Cuatro aserciones nuevas en `modo-arranque`, y la excepción se ve **estrecha**:

- el código de acceso a una dirección **de prueba** sale con el apagado puesto;
- a cualquier otra dirección **sigue sin salir**;
- y en un ambiente local sin `ENVIOS_REALES=1` no sale **nada**, tampoco este.

## La imagen de producción con `web-push` y `@napi-rs/canvas`

Comprobado antes de desplegar, no supuesto: se corrió `npm ci --omit=dev` con el `package.json` y el
`package-lock.json` unidos, en un `node:20-alpine` limpio —la misma base que `Dockerfile.prod`— y
quedaron instalados **`web-push`** (4.0.0) y **`@napi-rs/canvas`**. Las dos son dependencias de
producción, así que la etapa final de la imagen las lleva.

## Los dos guardas que la unión destapó en mi trabajo

Los dos son de la rama de la app y encontraron cosas reales en el punto 25, que acababa de entrar:

1. **Las tarjetas de indicador sin color.** Tres `KpiCard` de «Envíos a clientes» no declaraban
   `metrica`, `modulo` ni `estado`, así que quedaban grises. Corregido con `modulo="admin"` y
   `valorEstado` según el número.
2. **El nombre de la pantalla.** El catálogo de pantallas del asesor derivaba «Envios» de la ruta
   mientras el menú decía «Envíos a clientes». Ahora el nombre está escrito en `pantallas.ts`, que
   es de donde el asesor lo lee.

## D-014: el canal del WhatsApp asistido

Comprobado en la base de desarrollo tras la unión: `notificaciones_canal_check` conserva los
**cuatro** valores —`correo`, `whatsapp`, `whatsapp_asistido`, `push`—. La rama ya había corregido
su migración 253 para no pisarlo (su commit `6b2e2da`). Se vuelve a comprobar en producción después
de desplegar.

## Lo que queda documentado para el próximo

- La **pantalla de arranque de iPhone** (`apple-touch-startup-image`) no está: son una docena de
  imágenes por clínica, generadas a mano. Lo anotó la otra sesión y no se construyó.
- El **push en un teléfono real** no se probó: necesita HTTPS y el servidor del fabricante. Con el
  despliegue, eso ya se puede hacer.

## El despliegue y lo comprobado en producción

Commit **`467cd3b`** (la unión + el código de acceso) y **`165fb78`** (el arreglo del asunto, abajo),
con respaldo verificado previo —`vetplatform-20261205-135841.dump`, restaurado entero en un Postgres
limpio—. Las 7 migraciones pendientes aplicaron limpias y la app respondió 200 después.

| Qué | Lo que devolvió producción |
|---|---|
| Las 14 migraciones nuevas (dos series) | **una vez cada una**, sin repeticiones |
| Tablas `app_cli_*` | **23**, antes 0 |
| `es_demostracion` | **solo** Clinica Demo Vetline |
| `slug` | `clinica-demo-vetline`, `medicavet`, `gastrocare-vet`, `vetglobal` |
| `app_cliente` | **habilitado solo en la de demostración**; Medicavet y las otras, sin fila |
| `app_cli_correos_prueba` | `vamzz2026@gmail.com`, y nada más |
| D-014 | `notificaciones_canal_check` con los cuatro canales, `whatsapp_asistido` incluido |
| Índice de consentimientos | `(propietario_id, canal, finalidad, grupo) NULLS NOT DISTINCT` |
| `arqueo.ciego` / `envios.*` | existen, por omisión apagadas, **0 clínicas** las cambiaron |
| La app por HTTPS | `/c/clinica-demo-vetline` **200** y sirve el html de la app (`<title>Mi veterinaria</title>`), no la de la clínica |
| El manifiesto de la clínica | 200, con su nombre, su color (`#0F766E`) y su `start_url` |
| Los dos service workers | `push-sw.js` y `sw.js`, 200 |
| El código de acceso | **salió de verdad** a `vamzz2026@gmail.com` (`resultado = enviado`, no `simulado`), con los avisos al cliente apagados |
| Medicavet | 1 308 pacientes, 2 940 propietarios, 4 355 atenciones, 3 184 preventivos, freno del arranque en `2026-12-02` sin piloto, **sin fila de `app_cliente`**, cero sesiones de caja y cero conteos |

El cliente de prueba quedó sembrado en producción **solo** en la clínica de demostración, con sus
dos mascotas, su historia clínica, sus citas, el paquete, las dos compras, los cinco avisos, los dos
invitados y el asistente encendido. Dos cosas que el guion **no inventó** y avisa: la clínica de
demostración no tiene teléfono cargado (la respuesta de urgencia no puede mostrar un número) ni
emisor de facturación (las dos compras quedan sin tiquete descargable).

## Un defecto mío, encontrado en producción veinte minutos después

**El asunto del código de acceso contenía el código.** La primera fila del registro único de envíos
—que empezó a guardar el asunto de cada correo, del punto 25— decía:

> «289478 es su código de acceso»

El código **es** la llave de la app —no hay contraseña— y vive diez minutos. Guardado ahí, quedaba
legible para cualquiera del personal con `cliente.ver`, y diez minutos alcanzan para entrar a ver el
expediente de las mascotas de ese cliente.

Corregido en `165fb78`: `ASUNTO_CON_SECRETO` declara los tipos cuyo asunto es una llave —código de
la app, código del correo nuevo, verificación de correo, restablecimiento de contraseña— y de esos
**el asunto no se escribe**. La lista es estrecha a propósito: el asunto es lo que hace útil el
registro en los otros setenta tipos.

Tres aserciones nuevas (45/45), una sobre una **fila de verdad** y no solo sobre la lista. Y la fila
que ya estaba en producción quedó limpia: **1 asunto borrado, 0 quedan**. Comprobado después:
el siguiente código salió `enviado` y con el asunto en `null`.

## Para Miguel: la app en el celular

**La dirección:** `https://app.vetlineai.com/c/clinica-demo-vetline`

El tramo final es el *slug* de la clínica, que la migración 249 deriva de su nombre. Si no coincide,
el valor exacto está en `tenants.slug` y queda comprobado abajo, en las verificaciones de
producción.

**Con qué correo entrar:** `vamzz2026@gmail.com`. Se escribe la dirección, llega un **código de seis
dígitos** que vence en diez minutos, y con eso se entra. No hay contraseña.

Ese correo llega **aunque los avisos a los clientes estén apagados** por el arranque de Medicavet, y
**solo** a esa dirección: está en `app_cli_correos_prueba`. A cualquier otra, el código no sale y
queda registrado por qué.

**Para instalarla en el teléfono:**

- **Android (Chrome):** abrir la dirección → menú **⋮** → **Instalar aplicación** (o *Agregar a la
  pantalla de inicio*). Queda con el nombre y el color de la clínica.
- **iPhone (Safari):** abrir la dirección → botón **Compartir** (el cuadrado con la flecha hacia
  arriba) → **Agregar a inicio**. Safari **no ofrece instalar nada solo**: hay que hacerlo a mano, y
  la app lo explica en *Cuenta* mientras no esté instalada.

**Qué se puede probar** (lo dejó sembrado el guion del cliente de prueba): las mascotas con su
ficha y su carné, las citas, los paquetes con su avance, dos compras con tiquete, cinco avisos de
cinco tipos, los invitados de «Comparte y gana», y el asistente —preguntarle «a Toby le está dando
comezón en una oreja», «Luna tiene convulsiones» para ver el corte por urgencia, y «Toby lleva tres
días sin comer» para ver la derivación a cita—.

> **Un dato que falta para la demostración:** la clínica de demostración no tiene **teléfono**
> cargado. Sin él, la respuesta de urgencia del asistente dice «llame a la clínica» sin número y no
> hay botón de llamar. Se carga en la configuración de la clínica; no se inventó un número.
