# Sustancias y resguardo: agregar, editar y verificar

**5 de diciembre de 2026.** Rama `integracion/2026-11-28`. Migración **257**.

Defecto reportado: en **Inventario › Medicamentos controlados › Sustancias y resguardo**
(`/inventario/controlados?tab=sustancias`) el backend ya tenía crear, editar y verificar, pero la
pantalla solo ofrecía «No la manejamos / Sí la manejamos».

---

## Lo que ahora hay en la pantalla

Las tres acciones son de **`controlados.configurar`**. Quien no lo tiene sigue viendo la lista
completa —esconderla haría creer que la clínica no maneja controlados— pero sin botones.

| Acción | Dónde aparece | Qué pide |
|---|---|---|
| **Agregar sustancia** | arriba a la derecha de la tarjeta | principio activo, clase, lista o anexo, notas, y máximo por receta (opcional) |
| **Editar** | solo en las sustancias **de la clínica** | lo mismo, con los datos cargados |
| **Duplicar** | solo en las de **la lista del país** | abre el formulario con sus datos para crear una propia |
| **Verificar** / **Ver verificación** | en todas | **contra qué norma o documento** (obligatorio), notas, y deja quién y cuándo |

Cada fila dice ahora si es **de la clínica** o de **la lista de CR**, y las verificadas muestran la
línea completa: «Verificada por Ana Colegiada el 5 dic 2026 · Reglamento 37111-S, Lista II».

El máximo por receta se incluyó aunque no estaba en el pedido: la lista ya lo mostraba («máximo 30
por receta») y no había ninguna pantalla donde cargarlo.

---

## El defecto de fondo, que no estaba en el reporte

**La etiqueta «Sin verificar» no se podía quitar nunca.**

`verificarSustancia` escribía `UPDATE ctl_sustancias … WHERE id = $1 AND tenant_id = $2`, y las
**diez** sustancias que sembró la migración 224 para Costa Rica tienen `tenant_id IS NULL`. O sea:
las únicas sustancias que una clínica usa de verdad eran exactamente las que la llamada rechazaba,
con el mensaje «esa sustancia es de la lista del país y no de la clínica». Construir el botón sin
tocar esto habría entregado un botón que falla en las diez filas que importan.

Y no se arregla dejando escribir en la fila compartida: si Medicavet verifica «Ketamina», las
demás clínicas de Costa Rica **no** hicieron ese trabajo y no pueden heredar la afirmación.

**La verificación es un hecho de una clínica sobre una sustancia**, con su fecha, su responsable y
el documento contra el que se hizo. Por eso la migración 257 crea
`ctl_sustancias_verificadas` —una fila por clínica y sustancia, con RLS forzada— y **borra las tres
columnas** `verificada`, `verificada_por` y `verificada_en` de `ctl_sustancias`: dejarlas sería
tener el mismo hecho en dos lugares, y el de la fila compartida hablaría por clínicas que no
opinaron.

Sin fila = «Sin verificar». Es el estado de fábrica y sigue siendo el correcto.

### La norma es obligatoria

No se puede marcar verificada sin decir contra qué. Una casilla sin un documento detrás no sirve el
día que alguien pregunte, y el único motivo de ser de esta tabla es que la verificación se pueda
volver a revisar. El backend lo rechaza y la pantalla avisa antes de llamar.

El nombre de quien verifica se **guarda junto a la fila**, no se resuelve al leer: es quien lo hizo
ese día, aunque después se renombre o deje la clínica. Si la persona se borra, el id queda en nulo
y el nombre sigue contestando «quién verificó esto».

---

## Dos defectos más, encontrados al construir esto

### 1. Editar no podía **vaciar** un campo

`guardarSustancia` armaba el UPDATE con `COALESCE($n, columna)`. Con eso, «no mandó el campo» y «lo
mandó vacío» son indistinguibles: si alguien borraba la lista o las notas en la pantalla, el valor
viejo volvía solo. Ahora el UPDATE se arma con los campos que llegaron —`undefined` no se toca,
`null` borra—, y hay una aserción que lo prueba.

### 2. La lista de la norma decía «Por verificar»

La semilla de la 224 puso el texto `'Por verificar'` en la columna **`lista`**, que es la lista o
anexo de la norma donde aparece la sustancia («Lista II», «Anexo I»). En la pantalla se leía
**«Buprenorfina (estupefaciente · Por verificar)»**, como si la norma tuviera una lista con ese
nombre. Era un estado metido en un campo de contenido.

Ahora el estado tiene dónde vivir, así que la migración **vacía** ese campo en las diez filas de
plataforma: nadie sabe todavía en qué lista está cada una, y un campo vacío lo dice sin inventar.

---

## Verificación

**Verificador `controlados-19`: 82/82**, con una sección 14 nueva de 20 aserciones. Las que
importan:

- una sustancia **de la lista del país** se puede verificar —antes era imposible— y queda su norma,
  su responsable y su fecha;
- sin decir contra qué norma, **no** se verifica;
- quitar la verificación la devuelve a «Sin verificar»;
- la clínica puede **agregar** una propia, que nace sin verificar;
- **editar** cambia nombre, clase y máximo sin tocar lo que no se mandó, y **vaciar** un campo lo
  deja vacío de verdad;
- una de la lista del país **no** se puede editar, pero sí dejar de manejar;
- **la clínica vecina no hereda la verificación**: ve la misma lista sin verificar.

**Pasada visual en el navegador: 21/21**, con usuario desechable (creado y borrado), capturas en
`1-sustancias.png` … `5-verificada.png`. Se hicieron los clics reales: agregar, editar, intentar
verificar sin norma (avisa), verificar con norma, y verificar y desverificar una de plataforma.
Ninguna llamada a la API falló. Los datos de prueba se borraron al terminar.

Cadena completa `antes-del-despliegue` y `npm run build` del frontend en verde.

---

## Un defecto del ambiente de desarrollo, no del código

La pasada visual no arrancaba: el login del navegador nunca llegaba a Keycloak. La causa es que en
esta máquina hay un **`httpd.exe` (Apache) escuchando también en el puerto 8080 del host**, y le
gana a Docker: `127.0.0.1:8080` contesta Apache, no Keycloak. Los verificadores por HTTP no se
enteran porque corren **dentro** de la red de Docker.

Se rodeó en la prueba reescribiendo el destino al 8090 —otro compose publica el **mismo** Keycloak—
con el `Host` original, para que el token conserve su emisor. **El rodeo está solo en el guion de
prueba, no en el código.** La corrección de fondo es liberar el 8080 en la máquina; es una decisión
de Miguel porque ese Apache es de otro trabajo suyo.
