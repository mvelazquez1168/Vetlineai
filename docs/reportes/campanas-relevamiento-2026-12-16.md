# Campañas del CRM — qué hay hoy y qué falta, antes de construir

**16 de diciembre, 19:58.** Pedido de Miguel: «antes de construir, revisá qué tienen hoy las
campañas, para reutilizarlo y no duplicar». Esto es solo lectura del código y del esquema.

## Lo que YA existe (y se reusa tal cual)

| Requisito | Dónde está hoy |
|---|---|
| Elegir segmento al armar | `crm_campanas.segmento_id` + `reglas_usadas` (la regla congelada al tomar la foto) |
| Quién entra y quién queda fuera, con motivo | `previsualizar()` evalúa `puedeEnviar()` **cliente por cliente** y agrupa los motivos |
| Límite de 7 días | `envios.dias_entre_mensajes_por_cliente`, corregido hoy en los tres puntos de la campaña (`bbccd47`) |
| Aprobación de Fiorela | `estado`, `aprobada_por`, `aprobada_en`, y un CHECK que **impide crear y aprobar con la misma cuenta** salvo autoaprobación con motivo |
| Vigencia | columnas `desde` y `hasta` |
| Variables y vista previa | `VARIABLES` + `resolverVariables()`; la vista previa trae una muestra resuelta |
| Beneficio | `oferta jsonb` `{tipo, porcentaje, servicioId}` y el cálculo de **impacto en margen** |

## Lo que falta — siete cosas, ningún módulo nuevo

1. **Los grupos A/B/C elegibles por separado o juntos.** La condición `limpieza_dental` toma hoy un
   solo grupo. Se extiende la condición, no la campaña.
2. **El beneficio paramétrico completo.** Falta **monto en colones**, **varios servicios** y el
   **tope en colones cuando es porcentaje**.
3. **La vigencia que cierra sola.** `desde`/`hasta` existen pero **nada las hace valer**: no hay
   trabajo que cierre la campaña vencida ni que invalide el beneficio.
4. **El código de campaña** (LIMPIEZA15): no existe. Columna, generación, presencia en el mensaje y
   **registro de uso a mano** mientras Medicavet cobre en Digital Vet.
5. **Las variables que faltan**: `{{beneficio}}`, `{{vigencia}}`, `{{codigo}}`, `{{servicio}}`. Hoy
   solo hay cliente, mascota y clínica.
6. **«Ya recibió el aviso de limpieza» como motivo propio**, distinto de `tope_de_frecuencia`.
7. **Medir cuántos vinieron por la campaña**: depende del código del punto 4.

## La decisión de diseño que necesito de Miguel

El `tipo` de `Oferta` en campañas (`descuento | servicio | ninguna`) y el `tipo` de `fid_beneficios`
(`credito | descuento | servicio_gratis | sesion_extra | producto_gratis`) son **dos vocabularios
distintos para la misma idea**.

Miguel pidió reusar los de fidelización. Hacerlo bien significa **borrar el tipo propio de la
campaña** y que una campaña con beneficio **cree filas en `fid_beneficios`**, que es donde la caja ya
sabe aplicar un beneficio y descontarlo. La alternativa —que la campaña lleve su propio registro— deja
dos lugares donde vive «este cliente tiene un descuento pendiente», y el día que diverjan nadie se va
a enterar hasta que alguien cobre mal.

**Voy por la primera salvo indicación contraria**, y lo dejo anotado acá porque cambia el diseño.
