# La tarifa de IVA sale del catálogo, y el catálogo la tenía mal — 27 de diciembre de 2026

Reportado por Medicavet Pruebas: «GROOMING COMPLETO» —estética, ₡13 700 con IVA al 13 %— se
cobraba con **neto ₡12 123,89, impuesto ₡484,96 y total ₡12 608,85**.

## La causa, reproducida con los números exactos

No hay dos cálculos en el código. Hay **un dato que se contradice a sí mismo**.

El precio del catálogo es **₡12 123,89**, que es `13 700 / 1,13`: el precio sin IVA **derivado al
13 %**, así lo guardó la migración de Digital Vet (columna «monto sin iva»). Y en la misma fila,
`codigo_tarifa_iva` dice **`04`**, el 4 %.

La caja hace lo único que puede: toma la tarifa de la línea —congelada del catálogo al agregarla—
y calcula. Reproducido contra la base:

| Con la tarifa | Impuesto | Total |
|---|---|---|
| `04` (4 %) | ₡484,96 | **₡12 608,85** ← lo que veía Miguel |
| `08` (13 %) | ₡1 576,11 | **₡13 700,00** ← lo correcto |

El «13 %» del que habla el reporte está **fosilizado en el precio**; nadie lo calcula hoy. Las dos
tarifas conviven en una fila de `inv_servicios` y **nada las comparaba**.

## De dónde salió el `04`: la pantalla lo ponía

`frontend/src/pages/inventario/Servicios.tsx` nacía con `codigoTarifaIva: "04"` escrito en el
formulario, y al abrir un servicio **sin** tarifa mostraba «4 %» igual (`?? "04"`). Nadie la
elegía: la pantalla la ponía y el guardado la grababa.

Y `ProductoEditor.tsx` hacía lo mismo con `"08"`. **Dos pantallas hermanas inventando tarifas
distintas para el mismo campo fiscal.**

El 4 % no es un valor inocente: es el régimen reducido de servicios de salud. Asumirlo le cobra de
menos al cliente **y le declara de menos a Hacienda**, que es lo que no se ve y se paga.

## Lo que se corrigió

1. **El catálogo no inventa la tarifa.** En servicios y en productos el campo nace **vacío** y, si
   el ítem no la tiene, el selector sale vacío: que se vea que falta. La sugiere el **buscador de
   CABYS** al elegir el código —que es la fuente correcta, el catálogo de Hacienda trae la tarifa
   de cada bien— o la elige la persona. Con el campo vacío, la pantalla avisa que se cobrará al
   13 %.

2. **`frontend/scripts/verificar_tarifa_no_inventada.mjs`**, dentro de `npm run build`. Prohíbe
   escribir por omisión cualquier tarifa que **no sea la general**, y en el catálogo prohíbe
   cualquiera. Fuera del catálogo la general `08` sí se admite —las pantallas de emisión y captura
   manual la usan— porque es el mismo piso que el backend ya documenta en `TARIFA_IVA_POR_OMISION`
   y por las mismas razones: una línea sin impuesto hace que Hacienda rechace el comprobante, y
   cobrar de más es visible y se corrige.

3. **`backend/src/scripts/verificar_tarifa_del_catalogo.ts`** — 35 aserciones, sin
   `--transpile-only`. Fija la propiedad que el defecto rompía, por toda la cadena:

   | Qué exige | Resultado |
   |---|---|
   | la línea lleva la tarifa **del catálogo**, no otra | OK |
   | **neto × (1 + tarifa) = total** para 13 %, 4 % y exenta | OK |
   | sin tarifa → la **general**, nunca cero ni un régimen especial | OK |
   | el **desglose por tarifa** suma el impuesto del total, y cada fila cuadra consigo misma | OK |
   | el **tiquete** imprime la tarifa del catálogo con su impuesto | OK |
   | el **comprobante v4.4** declara esa misma tarifa | OK |
   | el **cierre de caja** espera los ₡13 700,00 | OK |
   | la **exportación contable** suma lo mismo | OK |
   | el grooming con **tarjeta** se cobra completo: al 13 % no hay devolución | OK |
   | el servicio de salud al **4 % sí devuelve**, y eso no cambió | OK |
   | corregir el catálogo **no reescribe** una venta ya hecha, y la siguiente sí sale con la nueva | OK |
   | la incoherencia **contra el CABYS se puede ver** | OK |

4. **`backend/src/scripts/medir_tarifas_incoherentes.ts`** (solo lectura, termina en `ROLLBACK`):
   contesta «cuántas cuentas y cobros quedaron mal» comparando cada cargo contra **su propio
   CABYS**, no contra el catálogo de hoy —si alguien ya lo corrigió, el cargo viejo sigue
   mostrando lo que pasó—. **No cambia nada.**

## Un defecto preexistente, encontrado de paso

Al escribir la aserción de la exportación contable, el cuaderno **«Cobros» respondía con un error
de Postgres**: `column cm.referencia does not exist`. La consulta pide el número de autorización
del datáfono desde `982a5a2`; la vista `vta_cobro_medios_neto` se creó después, en la **migración
323**, sin esa columna. Desde entonces ese cuaderno **no exportaba nada**, y nadie lo había
notado porque ningún verificador lo abría.

Corregido con la **migración 333**, que agrega `referencia` a la vista. Va al final de la lista de
columnas porque `CREATE OR REPLACE VIEW` solo deja agregar al final; meterla en el medio renombra
las que siguen y Postgres lo rechaza.

## Desplegado y medido — 30 de diciembre

SSH volvió (Miguel actualizó el grupo de seguridad). Con Medicavet sin nada en curso —cero
atenciones, cuentas, cargos y cobros en los 20 minutos previos, cero consultas activas— y con
respaldo verificado (`vetplatform-20261230-174924.dump`, restaurado entero en un Postgres limpio):
**desplegado `136ae06`**, migración 333 aplicada.

La medición contra producción está en
[`docs/reportes/tarifas-iva-por-aprobar-2026-12-30.md`](../reportes/tarifas-iva-por-aprobar-2026-12-30.md).
Lo esencial:

- **Ningún cliente pagó de menos.** Las 5 cuentas de Medicavet con líneas mal tarifadas son
  **ventas importadas de Digital Vet** (`origen_sistema = 'digital_vet'`, sin sesión de caja, cero
  cobros en Vetline): a esos clientes les cobró Digital Vet. Las 2 de Medicavet Pruebas son cuentas
  de prueba abiertas, sin cobrar.
- **130 ítems por clínica** con tarifa que contradice su CABYS: 5 servicios + 125 productos en
  Medicavet, 13 + 125 en Pruebas.
- **El grooming sí tiene CABYS** (`8612900000300` → 13 %), al contrario de lo que supuse sin el
  dato. Y **en Medicavet ya está al 13 %**; en Pruebas sigue al 4 %. Por eso el defecto se vio ahí.
- **515 productos y 2 servicios por clínica no tienen tarifa**: no cobran mal, se cobran a la
  general por el piso documentado. Es trabajo de completar, no de corregir.

Probado en Medicavet Pruebas con el desechable de recepción, sin tocar la tarifa: el grooming da
₡12 608,85 en efectivo y **₡12 123,89 con tarjeta** —el 4 % dispara la devolución de la Ley 9635 y
le descuenta otros ₡484,96—. Con la tarifa en 08 los dos casos dan ₡13 700,00. **No corregí ningún
dato**: la lista espera la aprobación de Miguel y Fiorela.

## Lo que no pude hacer el 27, y en qué quedó

Tres de los cinco pedidos quedaron sin cerrar. No por decisión mía:

### 1. El conteo en producción — bloqueado por la red

**El servidor no acepta SSH desde esta máquina**: `ssh … 44.197.21.104 port 22: Connection timed
out`, reintentado ocho veces a lo largo de la sesión. El sitio **sí** responde
(`https://app.vetlineai.com/api/health` → 200), así que es la puerta 22, no el servidor.

Sin eso no puedo leer la base de producción. El script de medición está listo y es de solo
lectura; en cuanto vuelva el acceso se corre así:

```
docker exec ubuntu-backend-1 node /tmp/medir.js 2026-12-23
```

Contra la base **local** —que tiene una copia de los datos, no los de producción— da:

| Clínica | Ítems del catálogo cuya tarifa contradice su CABYS | Sin CABYS, no comparables |
|---|---|---|
| Medicavet | **48 productos**, 0 servicios | 82 productos |
| Medicavet Pruebas | **46 productos**, 0 servicios | 2 productos |
| Clínica All Pets | 46 productos | 2 servicios, 2 productos |

Ningún **cargo** desde el 23/12 aparece incoherente en local, pero esa base no tiene las ventas de
producción: el número que importa es el que falta.

**No cambié ningún dato**, ni de cuentas, ni de cobros, ni del catálogo.

### 2. La prueba en el navegador — la extensión quedó colgada

Levanté el Keycloak local, sembré el grooming al 13 % y la consulta al 4 %, creé el usuario
desechable de recepción y abrí la pantalla de login. A partir de ahí la extensión de Chrome entró
en un estado inconsistente: `tabs_context_mcp` devolvía dos grupos de pestañas alternándose, los
screenshots funcionaban pero cada clic respondía «Couldn't determine which page this action
targets». Tras más de cinco intentos lo dejé, como corresponde, en vez de seguir golpeando.

Lo verificado es el verificador y la aritmética contra la base, no la pantalla dibujada. El
escenario que pediste —grooming en efectivo y con tarjeta dando ₡13 700 en los dos casos, y el
servicio al 4 % conservando su devolución— **está cubierto por aserciones** (secciones 5 y 6), pero
no lo vi en pantalla. Borré el usuario desechable y los dos servicios de prueba.

### 3. El despliegue — depende del mismo SSH

`despliegue/desplegar.sh` entra por SSH. **No se desplegó nada.** El estado es: hecho en local,
commiteado y subido.

## Qué queda, para cuando vuelva el acceso

1. Correr el medidor contra producción y traer el número exacto de cuentas y cobros.
2. Revisar si GROOMING COMPLETO tiene CABYS: si no lo tiene, el medidor no lo detecta y hay que
   decirlo aparte.
3. Desplegar (lleva migración: respaldo antes).
4. La pasada visual con el usuario de recepción.
