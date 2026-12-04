# Google Calendar en producción, y el compose que nunca llegaba — 4 de diciembre de 2026

Ejecuta el pedido de configurar las credenciales reales de Google Calendar y la clave de cifrado de
la firma de Hacienda en el servidor de producción.

Rama `integracion/2026-11-28`. Commit **`7bf37ce`**. Desplegado como **`61e3995`**.

---

## 1. Lo pedido, y lo que había que arreglar antes

El pedido era corto: cuatro variables al `.env.prod`, desplegar y comprobar que «Mi calendario» ya
no dice «simulado».

Al ir a poner la primera, el servidor no la tenía declarada. Y tampoco otras cuatro. Comparando los
dos archivos:

| | Líneas no vacías |
|---|---|
| `docker-compose.prod.yml` del repositorio | 218 |
| El que corría en el servidor | 168 |

**El guion de despliegue nunca subía el compose.** Subía la fuente, construía las imágenes y después
le parcheaba con `sed` las etiquetas de imagen **al archivo que ya estaba allá**. Para todo lo que no
fuera una etiqueta, el `docker-compose.prod.yml` del repositorio era decorativo.

Lo que eso significaba en concreto: `CALENDARIO_PROVEEDOR`, `FE_CR_CLAVE_CIFRADO` y los cuatro
proveedores intercambiables se agregaron al repositorio **el 3 de diciembre**, justamente para
arreglar el defecto de `CORREOS_APAGADOS` —una variable que el backend leía y el contenedor no
recibía—. En producción esas cinco variables nunca existieron. `CORREOS_APAGADOS` sí funcionaba, pero
no por el arreglo: porque esa línea se había agregado **a mano en el servidor**.

Es el mismo defecto una capa más arriba, y la misma frase: *una variable declarada en un archivo que
no es el que corre no está declarada.*

### El verificador no podía verlo

`verificar_variables_del_compose` comparaba las 59 variables que el backend lee contra las que el
compose declara, y decía «TODO BIEN». Leía el archivo equivocado.

No se puede comprobar el servidor desde el verificador —no tiene credenciales ni corresponde que las
tenga—, así que comprueba lo que sí puede: **que el guion de despliegue copie este archivo**. Dos
aserciones nuevas, las dos vistas fallar antes de arreglar el guion:

- el guion hace `scp` de este compose al servidor;
- y no quedó el `sed` viejo. Esto segundo no es paranoia: con el compose del repositorio, el `sed` no
  podía funcionar —la etiqueta se escribe con el valor por omisión de `IMAGE_TAG` y la expresión no
  coincide— y haberlo dejado habría desplegado **la imagen del valor por omisión** sin avisar.

### Lo que cambió en el despliegue

- Guarda copia del compose anterior (`.bak-<tag>`) **antes** de reemplazarlo: es la vuelta atrás.
- Sube el compose del repositorio.
- La etiqueta viaja como `IMAGE_TAG=<tag>` en el ambiente, que es para lo que el archivo ya estaba
  escrito; se imprime el `config` resuelto antes de levantar, así se lee qué imagen va a correr.
- El `sed` desapareció.

Se comparó línea por línea lo que el servidor tenía de más: **nada**, solo las etiquetas fijas. No se
perdió ninguna configuración al reemplazarlo.

---

## 2. Las cuatro variables

Se agregaron al final de `/home/ubuntu/.env.prod`, con respaldo previo
(`/home/ubuntu/.env.prod.bak-20261204`, permisos 600). El archivo temporal que se usó para subirlas
se borró del servidor con `shred -u` y la copia local se eliminó.

`GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` salieron del archivo de credenciales de
`C:\AI-VET\credenciales\`. **El archivo no se copió al repositorio ni al servidor**: solo los dos
valores.

`CALENDARIO_PROVEEDOR=google` es lo que cambia el proveedor. El valor por omisión del código es
`simulado` a propósito: con el real por omisión, un ambiente de desarrollo mal configurado
escribiría eventos en el calendario personal de un médico real.

### `FE_CR_CLAVE_CIFRADO`

Generada al azar, **64 caracteres**. Cifra los tokens del calendario y, en enero, la firma digital de
Hacienda. **Una vez puesta no se cambia**: cambiarla deja ilegible todo lo que ya se cifró con la
anterior.

El respaldo quedó en **`C:\AI-VET\credenciales\fe_cr_clave_cifrado.txt`**, fuera del repositorio y en
la misma carpeta donde ya están las credenciales de Google. El valor no se escribió en ningún
informe, commit ni log.

---

## 3. Lo verificado

**Las cuatro variables, dentro del contenedor** (`docker compose exec backend`, leyendo el ambiente
del proceso, no el archivo):

| Variable | |
|---|---|
| `CALENDARIO_PROVEEDOR` | presente, vale `google` |
| `GOOGLE_CLIENT_ID` | presente, 72 caracteres |
| `GOOGLE_CLIENT_SECRET` | presente, 35 caracteres |
| `FE_CR_CLAVE_CIFRADO` | presente, 64 caracteres |

**El proveedor, en el log de arranque de producción:**

```
[calendario] Proveedor: GOOGLE CALENDAR (CALENDARIO_PROVEEDOR=google).
             Los eventos se escriben en los calendarios reales de las personas conectadas.
[calendario] job iniciado (cada 2 minutos). Proveedor: GOOGLE.
```

Ese mensaje es el camino afirmativo: si faltara una credencial, el mismo anuncio diría «GOOGLE
CALENDAR pedido, pero falta …». Y la pantalla lee exactamente lo mismo que el anuncio —el estado
dice `simulado` solo cuando el nombre del proveedor es `simulado`—, así que con el proveedor en
Google **«Mi calendario» ya no dice «simulado»**.

**El URI de redirección coincide exactamente.** El registrado en Google es
`https://app.vetlineai.com/mi-perfil/calendario`; el que el backend arma es la URL del frontend más
`/mi-perfil/calendario`, y dentro del contenedor esa URL es `https://app.vetlineai.com`. Un carácter
de diferencia y Google rechaza el canje con `redirect_uri_mismatch`.

**El despliegue:** respaldo de la base verificado antes de migrar
(`vetplatform-20261204-013659.dump`), 234 migraciones sin nada por aplicar, los dos contenedores
`healthy`, `https://app.vetlineai.com` → 200 y `/api/health` → 200.

**Cadena de verificadores:** 30 de 30 en verde, sin `--transpile-only`.

### Lo que NO se verificó

**No se probó en navegador.** Nadie conectó un calendario de Google de punta a punta, así que el
canje del código y el primer evento escrito siguen sin comprobarse con un clic. Lo verificado es el
ambiente del contenedor, el anuncio del arranque y que la pantalla lee ese mismo dato.

La app está **en modo prueba** en Google, con cinco usuarios cargados: solo esas cinco cuentas pueden
conectarse hasta que el proyecto se publique.

---

## 4. Un hallazgo de paso

El disco del servidor había llegado al **100 %** (28 GB, 90 MB libres) y un `docker build` moría sin
decir por qué. Se liberaron 20 GB a mano —80 imágenes viejas, caché de construcción y 25 directorios
de build—. El guion ahora **aborta si hay menos de 6 GB libres** antes de empezar y limpia después
del chequeo de salud, no antes: una limpieza previa al 200 borraría la imagen a la que habría que
volver.

---

## 5. Preguntas pendientes

1. **Publicar la app en Google** o dejarla en modo prueba. En modo prueba solo las cinco cuentas
   cargadas pueden conectar su calendario; para que cualquier médico de Medicavet lo haga, el
   proyecto tiene que publicarse (Google pide pantalla de consentimiento y política de privacidad).
2. **Probar la conexión real con una de las cinco cuentas** antes del piloto del 9. Es un clic en
   «Mi calendario» y mirar que el evento aparezca; conviene que lo haga alguien con una de esas
   cuentas.
