# Corregir el healthcheck del frontend en producción

Que el healthcheck del contenedor frontend deje de reportar "unhealthy" cuando el servicio está sirviendo tráfico con normalidad.

Contexto medido en producción: el contenedor ubuntu-frontend-1 lleva más de 40 chequeos fallidos seguidos con el mensaje "Connecting to localhost ([::1]:80) / wget: can't connect to remote host: Connection refused", mientras los logs de acceso muestran respuestas 200 a usuarios reales. Es decir, `localhost` resuelve a IPv6 (::1) dentro del contenedor, pero el servidor web solo escucha en IPv4.

Resultado esperado:

- Que el healthcheck del frontend consulte `127.0.0.1` en lugar de `localhost`, en el lugar donde esté definido (Dockerfile de producción del frontend y/o compose de producción; relevar dónde vive y cambiar solo ahí, sin duplicarlo).
- Que no quede otro healthcheck del repo con la misma suposición de `localhost`; si existe, que se corrija igual.
- Que el cambio se verifique construyendo la imagen y comprobando que el contenedor llega a "healthy", no solo asumiéndolo.
- Que quede listo para el ciclo de despliegue habitual (commit, imágenes con hash, subir, actualizar etiqueta, recrear), sin migraciones.

Parar y avisar solo si el servidor web del frontend escucha en un puerto distinto de 80 o si el healthcheck lo define un archivo que no está versionado.
