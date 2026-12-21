# Contar no es aprobar — 21 de diciembre de 2026

Decisión de Miguel, después de pedir que recepción pudiera ver el kárdex y contar:

> «(1) pasa recepcion.pruebas@vetlineai.com a rol recepción en Medicavet Pruebas; (2) separa los
> permisos: «contar» (cargar cantidades en un conteo) para recepción, y «cerrar el conteo y aprobar
> el ajuste» solo para administrador. Quien cuenta no puede aprobar su propio ajuste.»

## Lo que había, medido antes de tocar

```
permiso                roles
inventario.ver         admin_clinica, medico, caja, farmacia, asistente, contador, recepcion
inventario.ajustar     admin_clinica, farmacia
```

`inventario.ajustar` se llamaba, textualmente, **«Ajustar existencias y cerrar conteos»**: una sola
llave para dos actos distintos. Y `POST /inventario/conteos/:id/cerrar` **no exigía ningún
permiso**: cualquiera del personal con el módulo encendido podía cerrar una toma física de 1 409
líneas y disparar sus dos ajustes.

## Lo que quedó: tres actos, tres permisos

| Permiso | Qué habilita | Roles |
|---|---|---|
| `inventario.contar` | Cargar cantidades en un conteo abierto | admin_clinica, farmacia, **recepcion**, asistente, caja |
| `inventario.conteo_cerrar` | Cerrar la toma y aprobar su ajuste | **solo admin_clinica** |
| `inventario.ajustar` | Ajustar existencias **fuera** de un conteo | admin_clinica, farmacia |

Farmacia conserva `inventario.ajustar` —el frasco quebrado no espera a nadie— pero ya no puede dar
por buena una toma física entera.

## La regla que ningún permiso puede dar

**Quien contó no cierra, y quien contó no aprueba.** Depende de quién tocó qué líneas, no de qué rol
tiene: un administrador que recorrió el estante queda alcanzado, que es el punto. Se impone en
`cerrarConteo` y en `aprobarAjuste`, leyendo `inv_conteo_lineas.contado_por`, con una sola excepción
compartida (`ParteInteresada`) que las rutas traducen a **403**.

No hay «forzar»: un control que se salta con un clic no es un control. El mensaje dice cuántas
líneas contó la persona y qué hacer.

## Tres defectos reales encontrados haciéndolo

1. **`solicitado_por` se leía en `aprobarAjuste` y no se usaba.** La cabecera de
   `inventario.routes.ts` prometía desde siempre que «aprobar el ajuste que uno mismo pidió no es un
   control», y esa frase era lo único que lo sostenía. Ahora lo impone el código.
2. **Cargar la planilla llena anotaba sin nombre.** `cargarPlanillaDeConteo` llamaba a
   `anotarConteo` sin `personaId`, así que las líneas quedaban con `contado_por` en NULL: la regla
   entera se saltaba descargando la planilla, llenándola y subiéndola.
3. **La regla, aplicada de más, habría trabado a Medicavet.** Como cerrar la toma *pide* el ajuste,
   «quien pidió no aprueba» habría dejado a una clínica con una sola administradora sin poder
   terminar nunca su inventario. Por eso el control depende del **origen**: en un ajuste manual se
   exige solicitante ≠ aprobador; en uno de toma física se exige que quien aprueba no haya contado.

## Verificación

`verificar_toma_fisica.ts` — **39/39**, sin `--transpile-only`. La sección 9 nueva:

- quien contó no puede cerrar (y el mensaje dice «contó 1 línea» y «otra persona»);
- el conteo **sigue abierto** tras el rechazo: no quedó nada a medias;
- la segunda persona que contó tampoco puede;
- quien no contó sí cierra, y el conteo queda `cerrado`;
- el ajuste queda pedido por quien cerró;
- quien contó **tampoco aprueba** ese ajuste;
- quien cerró **sí** lo aprueba;
- y las cuatro rutas exigen su permiso, leído del archivo —es donde más fácil se pierde un control
  al reordenar un handler, y es invisible desde el dominio—.

Para que la rama de la aprobación se ejecutara de verdad hubo que poner el umbral en cero antes de
cerrar: con el umbral por omisión el ajuste se aplicaba solo y esa rama no se recorría nunca. Un
verificador que no entra a la rama no verifica la rama.

También: `verificar_acceso_por_rol.ts` (HTTP, usuarios reales de Keycloak) OK,
`verificar_permisos_declarados.ts` OK, `verificar_compras_completas.ts` 43/43,
`verificar_lineas_en_caja.ts` 25/25, `verificar_rutas_unicas.ts` OK, `npm run build` limpio,
`tsc --noEmit` del backend limpio.

## Manual

- Nueva: `docs/ayuda/inventario-toma-fisica.md` —buscador, filtros, grupos con su avance, conteo a
  ciegas, planilla filtrada y la tabla de los tres permisos—.
- Actualizada: `inventario-toma-inicial-y-planilla.md` («Quién puede usarla», «Cerrar» y una
  pregunta frecuente nueva sobre la planilla).

## Cambio de datos en producción

`recepcion.pruebas@vetlineai.com` estaba con rol **`admin_clinica`** en Medicavet Pruebas, así que
la prueba no reflejaba la realidad. Pasa a rol **`recepcion`**. Es la clínica de pruebas: no toca
ningún dato de Medicavet.
