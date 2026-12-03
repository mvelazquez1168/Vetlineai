# Avisos y errores con la venta desde la atención — 3 de diciembre de 2026

Ejecuta la tarea «avisos y errores con la venta desde la atención», que junta lo que se construyó
en el 15b §A2 con el §4 de los ajustes de caja del 1 de diciembre («los avisos no se quedan
pegados»).

Rama `integracion/2026-11-28`. Sin migración.

---

## 1. El defecto que estaba debajo: la venta desde la atención NUNCA funcionó

Lo medí con una llamada real antes de tocar nada:

```
CLASE  : DatabaseError
MENSAJE: invalid input syntax for type uuid: ""
```

Eso es lo que veía el médico en el cartel rojo, cada vez.

**La causa no estaba en la pantalla sino en el modelo:** `atenciones.cuenta_id` se escribe **al
cerrar** la atención —el `UPDATE` del final de `cerrarAtencion`—, así que durante toda la consulta
vale `NULL`. La pantalla mandaba `String(null ?? "")` y la función A2 del 15b —«vender con el
animal en la mesa»— no podía funcionar **nunca** desde una atención abierta, que es su único caso
de uso.

**Cómo quedó.** `venderPaquete` resuelve la cuenta cuando no se la pasan: `abrirCuenta` devuelve la
cuenta **abierta** del cliente si la tiene y, si no, abre una. Es exactamente la misma función que
usa el cierre de la atención, así que el paquete y los cargos de la consulta terminan en la misma
cuenta —que es lo que el cajero espera encontrar—. Y la respuesta ahora devuelve `cuentaId`, que la
pantalla no podía saber de antemano.

Tres aserciones nuevas lo fijan: la venta sin cuenta abre o reusa la del cliente, es la de **ese**
cliente, y una segunda venta cae en la **misma** cuenta y no en otra.

**Y la cuenta se resuelve DONDE hace falta, no al principio de la función.** Un paquete con
`factura_al = 'consumir'` entra como anticipo y no usa ninguna cuenta: abrirla igual habría dejado
una cuenta abierta y vacía en la lista de la caja por cada paquete vendido así, que es justo el
defecto que la tarea «no crear cuentas vacías» persigue. En ese caso la respuesta viene con la
cuenta vacía y la pantalla no ofrece el enlace, que es lo correcto: llevaría a una cuenta donde el
paquete no está.

---

## 2. Lo que fallaba en silencio

| Dónde | Qué pasaba | Cómo quedó |
|---|---|---|
| **Lista de paquetes** | Si la consulta fallaba, la acción «Vender un paquete» **desaparecía**. El médico concluía que la clínica no tiene paquetes para vender ahí | La acción se muestra igual y el modal dice «no se pudo traer la lista», con **Reintentar** |
| **Restricciones** | Si la consulta fallaba, la lista quedaba vacía — y una lista vacía **habilita el botón**: un paquete de gatos se le podía vender a un perro porque se cayó la consulta | Se avisa y el botón queda **bloqueado** hasta poder comprobarlo |
| **Mascota sin dueño** | El error de Postgres | «Para vender un paquete hace falta saber a quién: esta mascota no tiene dueño registrado» |

La última importa más de lo que parece: la migración de Medicavet creó **782 mascotas** cuyo dueño
es el marcador «Dueño por identificar (importado)».

---

## 3. Los avisos ya no se quedan pegados (§4 de los ajustes de caja)

Todo en el componente común (`Toast.tsx`), no pantalla por pantalla, que es lo que pedía el prompt.

| Qué | Antes | Ahora |
|---|---|---|
| Informativos (éxito, aviso, info) | 4,5 y 5 s | **8 s** |
| Error | 15 s | 15 s |
| Con acción | *no existía* | **20 s**, y se cierra al usarla |
| Cursor encima | se iba igual | **se detiene**, y vuelve a arrancar entero al salir |
| Foco del teclado | se iba igual | se detiene (capturado: el foco cae en los botones de adentro) |
| X para cerrar | ya estaba | ya estaba |
| Aviso repetido | **roto** | vuelve a empezar |

**El aviso repetido estaba roto y nadie lo había visto.** La regla decía «se renueva el que ya
está», y el código devolvía el mismo id y programaba un `setTimeout` nuevo **sin cancelar el
viejo**: el primero seguía corriendo y cerraba el aviso en su horario original. El segundo intento
fallido se veía **menos** tiempo que el primero, justo al revés de lo que hace falta.

Y el primer aviso con acción del sistema: al vender un paquete, **Ver la cuenta**. Quien vende es el
médico y quien cobra está en el mostrador.

---

## 4. Verificación

- **`verificar_avisos_efimeros.mjs`** (nuevo, **18 aserciones**), enganchado a `npm run build`.
  Visto fallando: bajando «éxito» a 4,5 s y sacando la pausa del cursor, falla en esas dos.
  Comprueba también que **ninguna pantalla se fabrique su propio aviso flotante** y que haya un
  solo `<ToastProvider>` montado, que es lo que sostiene la regla de «el componente común».
- **`verificar_paquetes_y_referidos_15b`**: de 79 a **85 aserciones**, con la sección 23 nueva.
  Entró a `antes-del-despliegue`, donde no estaba.
- La cadena entera de `antes-del-despliegue` y `npm run build` del frontend.

**No hubo prueba en navegador.** Lo que conviene mirar con los ojos:

- vender un paquete desde una atención abierta y apretar **Ver la cuenta** en el aviso;
- dejar el cursor encima de un aviso y comprobar que no se va;
- provocar el mismo error dos veces y ver que no quedan dos carteles.

---

## 5. Lo que quedó anotado y no se hizo

- El `.catch(() => setCoberturas([]))` de las coberturas del paquete en la atención **sigue
  silencioso a propósito**, y está argumentado en el código desde el 15b: si la fidelización falla,
  la consulta se tiene que poder escribir y cerrar igual. Es distinto de los otros dos: no habilita
  ninguna venta, solo deja de ofrecer un descuento que el cliente ya pagó. Aun así, conviene que
  avise una vez; queda para los ajustes de caja.
- **D-012 (arqueo de caja)** sigue sin tocar, esperando tu decisión.
