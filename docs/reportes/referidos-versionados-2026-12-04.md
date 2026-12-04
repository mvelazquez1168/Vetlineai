# Referidos versionados y por línea de negocio — punto 15 de la cola

**Fecha:** 2026-12-04 · **Rama:** `integracion/2026-11-28` · **Prompt:**
`docs/prompts/vetline-clinic-referidos-versionados.md`

---

## Qué problema había

`fid_referidos_config` es **una fila por clínica**. Cambiar el programa de referidos la
sobrescribía, así que:

- no se podía saber **con qué promesa entró** un referido que estaba pendiente —su beneficio
  todavía no existía, y la configuración que se lo prometió ya se había pisado—;
- no se podían **comparar** dos programas («año 1: 10 % a ambos» contra «año 2: grooming gratis»),
  porque del primero no quedaba nada;
- el beneficio era el mismo para todos, sin importar si el referido estrenó con un baño o con una
  cirugía;
- y los tipos de beneficio no tenían **límites**: un 20 % de descuento aplicado a un saco de
  alimento con margen de un dígito vende por debajo del costo.

## Qué quedó construido

### El modelo — migración 244

| Objeto | Para qué |
|---|---|
| `fid_programa_versiones` | La foto congelada de lo que el programa prometía, con `vigente_desde` / `vigente_hasta`. Índice único parcial `fid_programa_una_vigente` sobre `(tenant_id) WHERE vigente_hasta IS NULL`: **la base** impide dos versiones vigentes, no el código. |
| `fid_programa_reglas` | La promesa por línea de negocio y por rol. `UNIQUE NULLS NOT DISTINCT (version_id, linea_negocio, rol)`: sin eso, dos reglas por defecto con `NULL` no chocarían y el programa tendría dos promesas por omisión. |
| `fid_referidos.version_id` | A qué versión quedó atado el referido **al registrarse**. |
| `fid_beneficios` + `version_id`, `detalle`, `linea_origen`, `aportado_por`, `costo`, `producto_id`, `unidades` | La promesa completa congelada al otorgar, la línea que la disparó y quién la aporta. |
| Migración de datos | El programa de cada clínica pasó a ser su **versión 1** con sus dos reglas por defecto, y los referidos y beneficios existentes quedaron atados a ella. Nada se perdió. |

`fid_referidos_config` **no se borró**: sigue siendo la fila que la pantalla edita y que el código
lee hoy, y la versión es su copia congelada. Si la versión fuera la única fuente, «la configuración
vigente» pasaría a ser una consulta con `ORDER BY` y un `LIMIT`.

### El código

| Archivo | Qué hace |
|---|---|
| `backend/src/fidelizacion/beneficioDeReferido.ts` (nuevo) | **La única definición y validación** de un beneficio: los seis tipos con sus campos y sus límites, la resolución por línea (`beneficioSegunLinea`) y la línea de la venta que calificó (`lineaDeLaVenta`). |
| `backend/src/fidelizacion/programaVersiones.ts` (nuevo) | Abrir, cerrar y leer versiones; `aplicarCambioDePrograma` decide si abre una nueva o corrige la vigente. |
| `backend/src/fidelizacion/limitesDelBeneficio.ts` (nuevo) | Cuánto se puede descontar de verdad: alcance, tope en colones, valor máximo y protección de margen, con el costo real de la línea. |
| `backend/src/fidelizacion/tableroDeVersiones.ts` (nuevo) | Versión por versión: conversión, ventas generadas, costo aplicado (separando el aporte de un patrocinador) y retorno. |
| `backend/src/fidelizacion/referidos.ts` | `registrar` ata el referido a la versión vigente; `calificarYOtorgar` resuelve la regla por la línea de la primera compra y usa **el monto mínimo y el vencimiento de la versión del referido**, no los de hoy; `otorgar` congela la promesa. |
| `backend/src/fidelizacion/beneficioEnCaja.ts` | Aplica el beneficio **con sus límites** y dice en la misma frase qué lo recortó. |
| `frontend/src/components/fidelizacion/EditorDeBeneficio.tsx` (nuevo) | Un solo editor de beneficio para los tres lugares que lo configuran. |
| `frontend/src/components/fidelizacion/ReglasPorLinea.tsx` (nuevo) | «Reglas por línea» y «Comparar versiones». |
| `frontend/src/pages/fidelizacion/ReferidosPestana.tsx` | Cuatro vistas: El programa · Reglas por línea · Embajadores y conversión · Comparar versiones. |

**Cómo se llega:** Fidelización › **Referidos** › pestañas **Reglas por línea** y **Comparar
versiones**. Cuatro endpoints nuevos: `GET /fidelizacion/referidos/versiones`,
`POST /fidelizacion/referidos/reglas`, `GET /fidelizacion/referidos/tablero-versiones`,
`GET /fidelizacion/referidos/opciones`.

## Las tres decisiones que no estaban en el prompt

1. **Una versión sin referidos se corrige en su lugar.** La versión existe para proteger una
   promesa ya hecha; si nadie se registró con ella, no hay promesa que proteger. Armar el programa
   guardando tres veces habría dejado tres versiones y el tablero «año 1 contra año 2» dejaría de
   poder leerse. El criterio es **«tiene referidos»**, no «es reciente».
2. **Encender o apagar el programa, el nombre y el texto para compartir no abren versión.** No son
   una promesa; corregir una coma en el mensaje de WhatsApp partiría el tablero en dos.
3. **Una línea sin costo cargado no bloquea el beneficio.** La protección de margen necesita el
   costo; si falta, se aplica el beneficio y se devuelve un **aviso** que dice que el margen no se
   pudo verificar. Negarle en el mostrador un beneficio prometido por un dato que falta en el
   catálogo le hace pagar al cliente un problema que no es suyo.

## Lo que el prompt pedía y quedó afuera a propósito

**El producto gratis aportado por un patrocinador.** El prompt lo dice explícitamente: el modelo de
patrocinadores lo define el **17b**, que se construye en la rama `app-cliente/fase-1` y **no está
unida** a integración. Entonces:

- el producto gratis **aportado por la clínica** está construido y funciona (descarga inventario
  por el camino normal de la venta, y el beneficio deja la línea en cero);
- `fid_beneficios.aportado_por` ya distingue `clinica` de `patrocinador`, y el tablero ya separa el
  aporte, para que al unir esa rama no haya que migrar los beneficios ya otorgados;
- elegir «patrocinador» **se rechaza con su motivo**, en vez de aceptarse y no hacer nada.

## Un defecto propio corregido en el camino

`guardarConfiguracion` tenía **su propia validación reducida** del beneficio —tres `if`— que no
conocía el tope en colones, la protección de margen ni el valor máximo: la pantalla del programa
aceptaba un descuento sin tope que la regla por línea rechazaba. Las dos puntas llaman ahora a
`validarBeneficio`. Lo mismo con los tipos: `referidos.ts` declaraba un `Beneficio` de cuatro
campos y `beneficioDeReferido.ts` el completo, los dos leyendo la misma columna JSONB; ahora se
re-exportan.

## Verificación

`backend/src/scripts/verificar_referidos_versionados.ts`, **sin `--transpile-only`**, agregado a
`npm run antes-del-despliegue` como paso `referidos-versionados`.

**42 de 42 aserciones en verde.** Las que importan:

| Qué se vio | Resultado |
|---|---|
| Un referido entra con la versión 1 («₡10 000 de crédito»), el programa cambia a ₡1, y recién entonces califica | recibe **₡10 000**, y el referido su **10 %**, no el 8 % nuevo |
| La versión 1 queda cerrada con su fecha y su foto intacta | `vigente_hasta` escrito, `beneficio_refiere` sigue diciendo ₡10 000 |
| Cambiar solo el texto para compartir | **no** abre versión |
| Dos referidos iguales, uno que estrena con un baño y otro con una consulta | el de grooming cobra **₡7 000 + baño gratis**; el de consulta, ₡10 000 + 10 % |
| Cambiar una regla de una versión **que ya tiene referidos** | abre la versión 3, y al referido que ya tenía el baño otorgado **no se le quita** |
| Un baño de ₡10 000 con regalo de hasta ₡8 000 | descuenta **₡8 000**, y dice que fue el valor máximo |
| 20 % sobre ₡45 000 con tope de ₡5 000 | descuenta **₡5 000** (el 20 % daba ₡9 000) |
| 20 % sobre ₡45 000 que **cuesta ₡38 000**, con margen mínimo del 15 % | descuenta **₡1 300** y lo explica: el piso es ₡43 700 |
| Un descuento que aplica solo a grooming, puesto sobre alimento | **no se aplica**, con su motivo |
| Tres sacos cargados y un regalo de **dos** unidades | descuenta ₡90 000 y el tercero se cobra |
| El tablero de tres versiones | cada una con sus referidos, sin mezclarlos; una sola vigente |
| Dos versiones vigentes a la vez, insertadas a mano | **la base las rechaza** (`fid_programa_una_vigente`) |
| Cinco beneficios mal armados y uno con patrocinador | los seis rechazados, con el motivo |

Además: `tsc` del backend y del frontend sin errores, lint del backend limpio, lint del frontend sin
errores (55 advertencias de `exhaustive-deps` preexistentes), y la cadena completa
`antes-del-despliegue`.

**Lo que NO se verificó en el navegador.** Las dos pantallas nuevas se probaron por API y contra la
base; no hubo pasada visual en el navegador. Queda anotado tal cual.

## Residuos

- El aporte de patrocinador, que depende de unir `app-cliente/fase-1` (17b).
- `fid_beneficios.costo` quedó creada y **sin escribir**: el costo real de un beneficio aplicado ya
  vive en `monto_aplicado`, que es lo que lee el tablero. Se dejó la columna porque el producto
  gratis aportado por un patrocinador va a necesitar separar «lo que costó» de «lo que se
  descontó», y esa es la migración que el 17b no debería tener que hacer.
- `aplicaA` / `excluye` aceptan líneas, categorías, servicios y productos en el modelo y en la
  caja; la pantalla **solo deja elegir líneas de negocio** por ahora. Lo demás se configura por API
  y se respeta igual.

## Despliegue

Desplegado **`23d8c0f`** el 2026-12-04, con respaldo verificado antes
(`vetplatform-20261204-213627.dump`, restaurado entero en un Postgres limpio) y la aplicacion
respondiendo despues: `https://app.vetlineai.com` y `/api/health` en 200, los dos contenedores
sanos. La migracion 244 se aplico sola («1 migracion pendiente de 243 totales»).

Medido en produccion al cerrar:

| | |
|---|---|
| Clinicas con programa de referidos configurado | **0** |
| Versiones creadas por la migracion | **0** — y es correcto: no hay configuracion que congelar |
| Referidos sin version | **0** |
| Indice `fid_programa_una_vigente` | **presente** |

Ninguna clinica de produccion configuro todavia el programa de referidos, asi que la migracion no
tenia nada que versionar. La version 1 nace sola al abrir la pantalla o al registrar el primer
referido (`versionVigente` la crea al leer), que es justamente el caso que ese camino cubre.
