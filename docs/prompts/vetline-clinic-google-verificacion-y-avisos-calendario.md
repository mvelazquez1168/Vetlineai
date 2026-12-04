# Vetline — Verificación de la app en Google y avisos instantáneos del calendario

> **Regla de alcance.** Haz solo esto y detente al terminar.

## Contexto

Google Calendar funciona en producción con el proyecto `vetline-516700` en **modo de prueba**: solo
entran usuarios de prueba, la pantalla de consentimiento muestra una advertencia y la conexión vence
cada 7 días. Además la sincronización corre cada 2 minutos porque los **avisos push** de Google están
apagados: falta `BACKEND_URL_PUBLICA` en el `docker-compose.prod.yml`.

## 1. Avisos instantáneos (push)

- Que `BACKEND_URL_PUBLICA` (`https://app.vetlineai.com`) llegue al backend en producción por el
  compose y el `.env` del servidor, como las demás variables.
- Que las conexiones existentes abran su canal (`abrirCanal`) al desplegar, sin que los médicos tengan
  que reconectar, y que la renovación diaria los mantenga.
- Si Google exige verificar el dominio para el webhook, **no lo hagas tú**: deja en el informe los
  pasos exactos para Miguel (Search Console y Google Cloud). Mientras tanto, la corrida de 2 minutos
  sigue como respaldo.
- Comprueba en producción que un cambio en Google Calendar llega a Vetline en segundos, y deja la
  prueba en el informe.

## 2. Todo lo necesario para pedir la verificación de la app en Google

Google pide, entre otras cosas, una página de inicio pública en el dominio verificado, enlaces visibles
a la política de privacidad y a los términos, y que la política explique el uso de los datos de Google.

- Releva qué hay hoy en `vetlineai.com` (raíz) y en `app.vetlineai.com/legal` (la página pública de
  términos y privacidad que ya existe, con los documentos que administra la plataforma).
- Que exista lo que falte: una **página pública de inicio** de Vetline (sencilla, con la marca, qué es
  el producto, contacto de Solutech S.A. y enlaces a términos y privacidad), servida en
  `vetlineai.com` o en la raíz que el relevamiento muestre posible sin tocar DNS.
- Que la **política de privacidad** tenga una sección sobre Google Calendar: qué datos se leen y se
  escriben, para qué, que no se venden ni se usan para publicidad, cómo se desconecta y cómo se borran,
  y la mención del cumplimiento de la «Google API Services User Data Policy» (uso limitado). Redáctala
  como borrador para que Miguel la revise: **no publiques el texto legal nuevo sin su visto bueno**;
  déjalo como versión en borrador en el administrador de documentos legales.
- En el informe: la lista de verificación de Google con qué está listo y qué tiene que hacer Miguel en
  la consola (pantalla de consentimiento, dominios autorizados, alcances y su justificación, video de
  demostración si lo piden).

## Al terminar

Commit, despliegue de lo que no sea texto legal, informe. **Detente.**
