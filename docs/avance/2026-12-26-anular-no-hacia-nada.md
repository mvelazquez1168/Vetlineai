# El botón «Anular» no hacía nada — 26 de diciembre de 2026

Reportado por Medicavet Pruebas horas después de desplegar `b044c40`: en la lista de cuentas
abiertas, el botón **«Anular»** de las cuentas en ₡0 **no hacía nada**. Ni confirmación, ni mensaje,
ni cambio. Clic y silencio.

Es un defecto mío, de ese mismo commit, y lo que lo dejó pasar fue haberlo probado **por la API y
no por la pantalla**.

## La causa

`useDialogos()` devuelve **tres** cosas: `confirmar`, `pedirTexto` y **`dialogos`**. Las dos
primeras no preguntan nada por sí solas: guardan una promesa y **la resuelve el modal**. En
`CajaDelDia.tsx` tomé solo `confirmar`:

```ts
const { confirmar } = useDialogos();   // ← falta `dialogos`, y nunca se dibuja
```

Entonces `anularVacia()` llegaba a `await confirmar({...})` y **se quedaba colgada para siempre**.
No hay error, no hay nada en la consola, no se rompe el dibujado. La función simplemente nunca
sigue.

**No era un 403**, y conviene decirlo porque fue la primera sospecha: `POST
/ventas/cuentas/:id/anular-vacia` exige `caja.ver`, y **recepción lo tiene** —medido en producción:
`rol_permisos` le da `caja.ver` a `recepcion` en todas las clínicas, y el único override por clínica
que existe es `caja.precio_editar`—. La petición nunca llegó a salir.

## Lo que se corrigió

1. **`CajaDelDia.tsx` dibuja el diálogo**: `const { confirmar, dialogos } = useDialogos();` y
   `{dialogos}` al final del árbol. Va último, así que se pinta por encima de los otros modales de
   la pantalla —el punto de «que no quede detrás de otra capa»—.

2. **`frontend/scripts/verificar_dialogos_dibujados.mjs`**, dentro de `npm run build`: falla si un
   archivo usa `confirmar` o `pedirTexto` y nunca dibuja `dialogos`. Se barrió todo `frontend/src`:
   **`CajaDelDia.tsx` era el único**; `Cobro.tsx`, `Finanzas.tsx`, `Compras.tsx`,
   `ImportarVentasDigitalVet.tsx` y `CasoWorkspace.tsx` ya lo dibujaban.

   Existe porque este modo de fallar **no avisa**: el `await` colgado no tira error ni ensucia la
   consola. Solo se ve apretando el botón, y por eso se desplegó.

3. **Un defecto visual, encontrado en la misma pasada**: dentro de la cuenta, «Anular la cuenta #N»
   se pegaba al borde izquierdo mientras su explicación quedaba centrada. Era `block` —una caja de
   nivel bloque no se centra con `text-align`—; pasó a `inline-block` y ahora queda alineado debajo
   de «Descartar».

4. **`usuario_para_navegador.ts` acepta `--recepcion`.** Hasta hoy creaba un admin o un médico, y
   un admin no sirve para mirar esto: ve botones que recepción no ve. El rol se prueba con el rol.

## Verificado en el navegador — esta vez sí, literal

Con un **usuario desechable de rol recepción** (`--recepcion`), contra el **entorno local**, en
Clínica All Pets:

| Qué se hizo | Qué pasó |
|---|---|
| La lista de cuentas abiertas | Las de ₡0 muestran **«Anular»**; las que tienen cargos, **«Cobrar»**. Recepción no ve el segundo «Anular» de las cuentas con cargos —no tiene `caja.anular`— |
| Clic en «Anular» de la cuenta **#2832** | Aparece el diálogo **«Anular la cuenta #2832»**, por encima de la lista, con «Cancelar» a la izquierda y «Anular la cuenta» a la derecha |
| Confirmar | Aviso **«Cuenta #2832 anulada.»** y la fila desaparece de la lista |
| En la base | `#2832` · `anulada` · por `QA del navegador` (`probe-navegador-recepcion@probe.test`) · `22:43:40` · «Cuenta sin cargos, anulada desde la caja» |
| Clic en «Anular» de **#2829** y **Cancelar** | El diálogo se cierra y **#2829 sigue `abierta`** en la base. La promesa resuelve `false`, no se queda colgada |
| Desde la cuenta misma (`/ventas/cobro/:id`) | «Anular la cuenta #2829» → mismo diálogo → anulada, y vuelve a la caja |

Al terminar se borró el usuario desechable.

Lo que **no** se probó en el navegador es producción: en `app.vetlineai.com` no escribo contraseñas
—es el host de producción— y el formulario trae autocompletadas las credenciales guardadas de
`recepcion.pruebas`. La pantalla es el mismo código; lo que se probó contra producción es la API.

## Por qué no lo agarró nada

El informe de ayer decía, con todas las letras, que la verificación había sido por la API y no por
la pantalla. Eso bastaba para el endpoint y para lo que escribe en la base —y sigue siendo
cierto—, pero **no toca el cableado del botón**, que es justo donde estaba el defecto.

De ahí el verificador nuevo: lo que una pasada visual puede olvidar, una regla escrita no.
