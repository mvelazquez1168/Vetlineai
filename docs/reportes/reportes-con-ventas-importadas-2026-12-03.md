# Leer ventas no es operar la caja — 3 de diciembre de 2026

Ejecuta `docs/prompts/vetline-clinic-urgente-reportes-con-ventas-importadas-2026-12-03.md`.

Rama `integracion/2026-11-28`. **Sin migración.**

---

## 1. Qué forma elegí y por qué

El prompt deja elegir entre un módulo nuevo de análisis, una marca de «ventas importadas» en la
clínica o una condición por datos. **Elegí la condición por datos**, y la razón es una sola: es la
única que **no se puede olvidar de encender**.

Un módulo nuevo o una marca son un interruptor más que alguien tiene que acordarse de activar el
día que una clínica importa su historia. El día que se olvide, el síntoma va a ser exactamente
este. La pregunta que hay que contestar —«¿esta clínica tiene ventas que leer?»— la sabe la base.

```
puedeLeerVentas(clínica) = módulo «ventas» encendido  OR  tiene ventas importadas
```

«Tiene ventas importadas» es `EXISTS` sobre `vta_cuentas` con `origen_sistema IS NOT NULL`, que
usa el índice parcial que ya existe desde la migración 231. Es una búsqueda por índice, no un
conteo.

**Operar sigue exigiendo el módulo.** `ventas.routes.ts` y `facturacionCr.routes.ts` no se
tocaron: cobrar, abrir caja, cuentas y facturar siguen dando 403 con el módulo apagado, y el menú
sigue escondiendo esas entradas.

---

## 2. Qué cambió

| Archivo | Qué |
|---|---|
| `backend/src/tenantModulos.ts` | `tieneVentasImportadas`, `puedeLeerVentas`, `requiereVentasParaLeer()`, `clinicasConVentasQueLeer()`, `origenDeLasVentas()` |
| `backend/src/routes/metricas.routes.ts` | el gate pasa de `requiereModulo("ventas")` a `requiereVentasParaLeer()` — cubre Reportes, Análisis y Salud del negocio |
| `backend/src/routes/estacionalidad.routes.ts` | lo mismo — cubre resumen, estacionalidad, tendencia, proyección y picos |
| `backend/src/jobs/analisis.job.ts` | recorre `clinicasConVentasQueLeer()` |
| `backend/src/jobs/estacionalidad.job.ts` | lo mismo |
| `platform-admin.routes.ts` + la pantalla de módulos | de dónde vienen las ventas de la clínica |

**El job era la mitad que faltaba.** Arreglar solo el gate de las rutas habría sido arreglar el
síntoma: las pantallas leen lo que dejó el trabajo nocturno, y ese trabajo recorría
`clinicasConModulo(pool, "ventas")`. Medicavet habría dejado de ver el 403 para ver tablas vacías.

**No hace falta cambiar los menús.** Reportes, Ventas y estacionalidad y Análisis nunca declararon
`modulo` en `AppShell`: se muestran por permiso. Lo único que las bloqueaba era la API.

---

## 3. Sin duplicar: ya estaba resuelto en la base

El 21b (histórico) y el 22 (diario) escriben con la misma clave de origen, y **la base la exige**:

```sql
CREATE UNIQUE INDEX idx_vta_cuentas_origen
  ON vta_cuentas (tenant_id, origen_sistema, origen_id) WHERE origen_id IS NOT NULL;
```

Además, `ventasDiarias.ts` consulta esa misma clave antes de insertar y reporta los repetidos. No
hay forma de que la importación diaria repita lo histórico: la restricción es de la base, no del
código.

---

## 4. Verificación

`verificar_modulos_plataforma.ts`, que ya está en `antes-del-despliegue`, pasó de 28 a
**38 aserciones** con una sección 9 nueva. En orden:

1. la clínica tiene la caja apagada **y ninguna venta** → no puede leer, y los jobs no la recorren;
2. llega **una venta importada** → ya puede leer, y los jobs sí la recorren;
3. sin haber encendido nada: la caja sigue apagada y `clinicasConModulo` dice lo mismo que antes;
4. el panel de plataforma puede decir de dónde vienen esas ventas;
5. **por HTTP**: `GET /metricas/salud-del-negocio` devuelve **200**;
6. **por HTTP**: `GET /ventas/cuentas` sigue devolviendo **403 MODULO_NO_HABILITADO**.

**Visto fallando:** volviendo `metricas.routes.ts` al gate viejo, la aserción 5 da
`403 MODULO_NO_HABILITADO`, que es exactamente lo que Miguel vio en producción.

---

## 5. Lo que encontré en producción y **necesita tu decisión**

**Medicavet tiene hoy «Ventas y caja» e «Inventario» ENCENDIDOS**, desde las 13:58 UTC de hoy
—minutos antes de que empezara esto—:

| Clínica | expediente | inventario | ventas | facturación | crm | finanzas |
|---|---|---|---|---|---|---|
| Medicavet | ✅ | ✅ *(hoy 13:58)* | ✅ *(hoy 13:58)* | ❌ | ✅ | ✅ |
| Clinica Demo Vetline | ✅ | ❌ | ❌ | ❌ | ✅ | ✅ |

El prompt dice que Medicavet los tiene «apagados a propósito», así que entiendo que los encendiste
como salida de emergencia para poder ver los reportes. **Con esto desplegado ya no hace falta.**

**No los apagué yo**: apagar un módulo cambia lo que el equipo de la clínica ve en su menú, y eso
es una decisión tuya. Decime y lo hago en un minuto, o lo hacés desde Plataforma › Módulos. Lo que
sí comprobé es que apagarlos ahora **no rompe los reportes**.

---

## 6. Números de control de Medicavet

*(Se completan después del despliegue y del recálculo.)*
