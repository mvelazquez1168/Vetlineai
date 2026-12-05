# Unión y despliegue de la app del cliente (completa: fases 1 a 4, 17 y 17b)

> **Decisión de Miguel (4 dic, 18:55):** **un solo despliegue, cuando la fase 4 esté terminada.** Lo hace
> **esta sesión** (rama `integracion/2026-11-28`, carpeta principal), **cuando Miguel lo indique**, después
> de que la otra sesión cierre la fase 4 y deje su rama unida con integración. Hasta entonces, **no toques
> su worktree ni su rama.**

## Qué se une

**La rama `app-cliente/fase-1` completa**, en el commit que la otra sesión indique al cerrar la fase 4:
fases 1 a 4, el 17 (banners) y el 17b (Comparte y gana).

```
git merge app-cliente/fase-1
```

**No entra:** la rama `vetline-clinic/20-whatsapp-asistido` (punto 12), que espera al arranque del 16.

## Antes de unir — el análisis del punto 19, corto

Usa el análisis del punto 19 (hecho antes, mientras la fase 4 se terminaba) y actualízalo **sobre la rama final** y déjalo en
`docs/reportes/plan-de-union-app-cliente-<fecha>.md`, pero sin demorarte: lo que importa es resolver
bien estos puntos al unir.

1. **Índice único de `crm_consentimientos`.** La rama lo pasa a 4 columnas (`propietario, canal,
   finalidad, grupo`); tu código de recordatorios espera 3. Decide cuál queda (lo esperable es que gane
   el de 4, con `grupo` nulo o por defecto para los consentimientos existentes) y **adapta el otro lado**
   para que los recordatorios del arranque del 16 sigan funcionando exactamente igual. El verificador del
   arranque tiene que pasar después de la unión.
2. **Migraciones.** Las de la rama son 248 en adelante (la fase 4 agrega más); integración llega a la 247. Comprueba el orden y que en
   producción se apliquen una sola vez.
3. **Cambios en código compartido** que la rama anotó en sus informes (`docs/reportes/` de las fases 1
   a 3, 17 y 17b): `labModelo.ts` → `modeloDelExpediente.ts`, la firma de `firmarRecetaDeAtencion`
   (que tu punto 11 usa), los tipos de beneficio de `fid_beneficios` (gana `producto_gratis`), la
   condición `reto` en `crm/segmentos.ts`, `TipoInteraccion`, `EjeY` de `ChartBarras`, etc. Revísalos
   uno por uno contra lo que hiciste en los puntos 5 a 18.
4. **Código de acceso de la app en producción.** Hoy los avisos al cliente están apagados. Que el código
   de acceso de la app salga **solo a la lista de direcciones de prueba** (`app_cli_correos_prueba`, con
   `vamzz2026@gmail.com`) aunque los avisos al cliente sigan apagados, por el mismo camino que usaste en
   el punto 18 para los correos del personal. A cualquier otra dirección, no sale.

## Unir, probar y desplegar

- Cadena completa `antes-del-despliegue` y `npm run build` en verde **después** de la unión.
- **Respaldo de producción verificado** antes de desplegar, como siempre.
- Desplegar con el guion. Comprobar en producción:
  - las migraciones de la rama aplicadas una vez;
  - el módulo `app_cliente` **apagado en Medicavet** y **encendido en Clinica Demo Vetline**
    (`8e2ce86d-dc24-4571-898f-d4d0b99e927b`), marcada como demostración;
  - el bloqueo de correos de la clínica de demostración activo;
  - `https://app.vetlineai.com/c/clinica-demo-vetline` responde, el manifiesto y el service worker se
    sirven, y la app se puede instalar;
  - el código de acceso llega a `vamzz2026@gmail.com` y se puede entrar;
  - el cliente de prueba existe **en producción** en Clinica Demo Vetline, con sus mascotas y datos de
    prueba de las fases 1 a 4, 17 y 17b (corre el guion de cliente de prueba contra producción, solo
    para esa clínica). Que no se mezcle con los clientes anonimizados: márcalo como de prueba;
  - Medicavet sigue funcionando igual (Inicio, agenda, expediente, CRM) y los recordatorios del
    arranque no cambiaron.
- Empuja la rama de integración.

## Al terminar

Informe con: la decisión del índice, los conflictos y cómo se resolvieron, qué se comprobó en
producción, y **para Miguel**: la dirección de la app, cómo instalarla en el celular y con qué correo
entrar. Después sigue con los puntos 20 y 21 de la cola y detente al terminar el 21.
