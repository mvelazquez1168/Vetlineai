# Relevamiento — Reportes básicos (2026-12-09)

> Etapa 1 de `docs/prompts/vetline-clinic-reportes-basicos.md`, cola C punto 28. **Sin construir
> nada**: esto es lo que hay, para no duplicarlo.

## Lo primero, porque cambia el plan: el marco común ya está casi todo construido

El prompt pide, como marco, un rango de fechas con atajos, filtros, exportación a Excel y PDF con
la marca de la clínica, totales arriba y clic en una cifra hacia su detalle. **Cinco de esas seis
piezas existen y están en uso**, así que la etapa 2 es sobre todo *cablear*, no inventar:

| Pieza del marco | Qué existe | Dónde |
|---|---|---|
| Rango de fechas con atajos | `SelectorPeriodo`, con presets (hoy, 7 días, mes, trimestre, año, personalizado), **anclado a «hoy» en la zona de la clínica** y con el período anterior calculado para comparar | `frontend/src/components/ui/SelectorPeriodo.tsx` |
| Exportar a Excel y PDF | `MenuExportar` + `guardarComoArchivo` (descarga con sesión, sin `<a href>`) | `components/ui/MenuExportar.tsx`, `lib/descargas.ts` |
| PDF con el logo y el nombre de la clínica | `marcaPdf` (`marcaDeLaClinica` + `dibujarEncabezado`), con política única ante logo faltante | `backend/src/pdf/marcaPdf.ts` |
| Tabla ordenable | `Table` con `orden`/`alOrdenar` | `components/ui/Table.tsx` |
| Totales arriba | `TiraIndicadores` + `KpiCard`, con `alClic` para ir al detalle | `components/ui/` |
| **Un reporte = una consulta + sus columnas, compartidas por la pantalla y la exportación** | **el patrón ya existe** para los cinco reportes de caja: la consulta y la definición de columnas viven juntas, «porque una consulta escrita dos veces es un reporte que un día dice dos cosas distintas» | `backend/src/ventas/reportes.ts` |
| Catálogo único de reportes agrupado por área, con buscador y favoritos | **NO existe** | — |

O sea: **lo que falta del marco es el catálogo** y extender el patrón de `ventas/reportes.ts` a los
demás grupos.

### Lo que hoy es «Reportes» no es un catálogo

`/reportes` muestra **`Dashboards`**: los tableros de la clínica y del médico, con sus métricas. Las
otras dos rutas (`/reportes/analisis` y `/reportes/ventas-estacionalidad`) son análisis, no reportes
operativos. Los reportes de caja viven aparte, en `/ventas/reportes`.

El `reportesRouter` del backend tiene **un solo endpoint** (`GET /reportes/tipos`): no hay una API de
reportes, hay consultas repartidas por módulo.

---

## Los 12 ★ (los que Medicavet puede usar hoy)

| # | Reporte | ¿Existe? | Dónde | Qué le falta | Fuente de datos | Tamaño |
|---|---|---|---|---|---|---|
| 1 | ★ Ventas por rango de fecha (total, cuentas, ticket) | **a medias** | `/reportes` (dashboard: ingresos y ticket promedio) y `/ventas/reportes` (reporte «ventas» por sesión) | no hay una tabla **por día/semana/mes** con las tres cifras juntas y exportable | `vta_cargos` + `vta_cuentas` con `INGRESO_CARGO` | chico |
| 2 | ★ Ventas por producto o servicio (cantidad, monto, margen) | **sí, casi completo** | `/finanzas/gestion` → `margenDeItems` | está dentro de Rentabilidad, no en el catálogo; falta exportación propia | `FROM_CARGOS_CON_COSTO` + `COSTO_DIRECTO` | chico (enlazar) |
| 3 | ★ Ventas por línea de negocio | **sí** | `/finanzas/gestion` → `rentabilidadPor('linea')`; además `/reportes/ventas-estacionalidad` | solo enlazarlo desde el catálogo | ídem | chico (enlazar) |
| 4 | ★ Ventas por médico o vendedor | **a medias** | `comparativaDeMedicos` (dashboards) compara médicos por atenciones y producción | no está como reporte de VENTAS con monto y margen por médico, ni exportable | `vta_cargos.realizado_por` + `atenciones.medico_id` | medio |
| 5 | ★ Ventas por cliente (monto y frecuencia) | **sí** | `rentabilidadPorCliente` en `/finanzas/gestion` | la «frecuencia» es `visitas` = cuentas del período; desde el punto 23 la ficha cuenta **días**, así que hay que unificar el criterio | `FROM_CARGOS_CON_COSTO` + `vta_cuentas` | chico |
| 8 | ★ Atenciones por período, médico y tipo | **a medias** | `/admin/casos` y el **reporte de atenciones en PDF** (`reporteAtencionesPdf.ts`) | el PDF existe y es por período; falta la tabla en pantalla con filtro por médico y por tipo, y el Excel | `atenciones` + `citas` + `personas` | medio |
| 9 | ★ Vacunas y desparasitaciones aplicadas | **no** | — | todo. Hay `certificadoVacunas` (de un paciente) y los avisos, pero no un reporte por período | `cuidados_preventivos` (**no** `preventivos_vigentes`: acá se cuentan las **aplicaciones**, no la vigente) | chico |
| 10 | ★ Preventivos vencidos y por vencer | **sí, con otro nombre** | CRM → «Por recuperar» (los vencidos fuera del tope) y el job de recordatorios | falta la vista de reporte: **todos** los vencidos y los próximos a vencer, con su fecha, exportable | vista `preventivos_vigentes` | chico |
| 11 | ★ Estudios de laboratorio por período y tipo | **a medias** | `/admin/laboratorio` tiene las órdenes; `metricas/analisis` los usa para correlaciones | no hay conteo por tipo de estudio en un período, ni «sueltos vs. dentro de un perfil» | `lab_ordenes` + `lab_orden_estudios` | medio |
| 13 | ★ Clientes nuevos por período | **sí** | métrica `clientes_nuevos` del dashboard, con su lista (`/reportes/lista/:clave`) | solo enlazarlo | `propietarios.creado_en` | chico (enlazar) |
| 14 | ★ Clientes que no regresan (6/12 meses, parámetro) | **a medias** | `saludNegocio` tiene «los que se fueron» con un umbral en meses; «Por recuperar» tiene otro criterio | **tres criterios distintos** de «no regresa» en el sistema (saludNegocio, Por recuperar, riesgo de abandono de la ficha). Hay que elegir uno antes de construir un cuarto | `atenciones` + `vta_cuentas` + `citas` | medio (decisión antes que código) |
| 15 | ★ Clientes con datos incompletos | **sí** | `/admin/calidad-datos` → pestañas «Posibles duplicados», «Fichas por completar», «Productos sin clasificar» | «Fichas por completar» es del PACIENTE; falta la del CLIENTE (sin teléfono, sin correo) | `propietarios`, `pacientes` | chico |

### Lo que el relevamiento deja claro

1. **Nada de esto es un campo vacío.** De los 12 ★, **4 ya están construidos** y solo necesitan
   entrar al catálogo (2, 3, 5, 13), **5 están a medias** (1, 4, 8, 11, 15) y **3 faltan de verdad**
   (9, 10 como reporte, 14 como criterio único).
2. **El riesgo real no es el trabajo: son las definiciones.** «Cuántas visitas» ya tiene dos
   criterios y «no regresa» tiene tres. Construir un reporte nuevo con un cuarto criterio sería
   agregar otra respuesta a una pregunta que ya tiene demasiadas. El punto 23 de hoy cerró uno de
   esos huecos (visitas = días); el 14 necesita la misma decisión antes del código.
3. **Las fechas.** El marco pide cortes en la zona de la clínica, y el `SelectorPeriodo` ya lo hace.
   Pero varias consultas de origen usan `CURRENT_DATE` (los indicadores de Inicio, entre otros): es
   D-010/D-011, que está en la cola. Un reporte nuevo tiene que nacer con la zona correcta, como
   nació «Atendidos hoy» hoy mismo.

---

## Los otros 24 (caja, inventario, compras, finanzas)

No se relevan uno por uno porque **Medicavet los enciende en enero** y el prompt los pone después de
los ★. Lo que sí hace falta anotar para esa etapa:

| Grupo | Qué existe ya |
|---|---|
| Caja (18–21) | **los cinco reportes de `ventas/reportes.ts`** —ventas, cobros por medio y cajero, cuentas por cobrar, anulaciones— en `/ventas/reportes`, con Excel y PDF. El cierre por sesión tiene su PDF (`cierrePdf.ts`) |
| Inventario (22–28) | `inventario/consultas.ts` tiene existencias, kárdex (con saldo, desde el punto 19 de ayer), vencimientos y bajo mínimo; las alertas de Inicio salen de ahí |
| Compras (29–31) | el módulo de compras del punto 26 del 03/12 tiene órdenes y recepciones; «historial de costos» existe como `costo_referencia` + movimientos |
| Finanzas (32–36) | `finanzas/` tiene cuentas por pagar con vencimientos, pagos, gastos por categoría, resultados del mes e IVA del período. **Casi todo el grupo está construido**: es enlazar |

---

## Qué se construye en la etapa 2, y en qué orden

1. **El catálogo** (`/reportes` pasa a tener una pestaña «Catálogo» con los grupos, el buscador y
   los favoritos por persona), enlazando lo que ya existe. Es lo que convierte 20 pantallas sueltas
   en «Reportes».
2. **Los tres que faltan de verdad**: vacunas y desparasitaciones aplicadas (9), preventivos
   vencidos y por vencer como reporte (10), y ventas por rango con las tres cifras (1).
3. **Los que están a medias**, por tamaño: 15 (clientes incompletos), 4 (ventas por médico), 8
   (atenciones), 11 (laboratorio).
4. **El 14 no se construye todavía**: primero hay que elegir el criterio único de «no regresa», y esa
   es una decisión de producto que conviene que tome Miguel. Queda anotada.
