# Datos de demostración — el día de la clínica y el catálogo

**Fecha:** lunes 7 de diciembre de 2026, 19:00 a 22:20 (hora de Costa Rica)
**Clínica:** Clinica Demo Vetline (`clinica-demo-vetline`), en producción
**Commits:** `3c7c4c7`, `f5afa97`, `ec93b9c`, `05f7959`, `a3b1555`
**Verificado:** en el navegador, en `app.vetlineai.com`, con `demo.admin@demo.vetlineai.com`
y con `demo.medico@demo.vetlineai.com`

---

## Lo que quedó cargado en producción

Todo se carga con un solo comando, que se puede volver a correr:

```
docker exec -w /app ubuntu-backend-1 node dist/operacion/seedDemo.js \
  --slug clinica-demo-vetline --aplicar
```

Sin `--aplicar` dice a qué clínica tocaría y no escribe nada. Aborta si el slug no es
una clínica de demostración.

| Qué | Cuánto |
|---|---|
| Médicos | 3 (la Dra. Demo y dos más), cada uno con los 9 agentes |
| Personal no médico | 2 (recepción y grooming) |
| Salas | 4 |
| Citas de hoy | 10 |
| Citas de mañana | 12 |
| Citas del resto de la semana | 16 |
| Sesiones de caja | 12 (10 cerradas con arqueo, 2 abiertas) |
| Cuentas cobradas | 92 |
| Cuentas abiertas | 4 |
| Laboratorios pendientes de revisar | 4 (eran 1 299) |
| Proveedores | 6 |
| Productos | 136, todos con CABYS del catálogo oficial |
| Controlados | 4 (ketamina, midazolam, tramadol, fenobarbital) |
| Bajo el mínimo | 9 |
| Lotes que vencen en 30 días | 3 |
| Lotes vencidos con existencia | 1 |
| Órdenes de compra | 3 (recibida, enviada y sugerida) |

### Lo que se vio en pantalla

| Pantalla | Qué muestra |
|---|---|
| **Inicio** (admin) | 10 citas de hoy · 1 en sala de espera · ₡515 501 cobrados hoy · 802 vacunas por vencer · «En la clínica ahora» con Mikka en consulta · «9 productos bajo el mínimo / 4 lotes que vencen en 60 días» |
| **El resumen de la mañana** | «hay 4 resultados de laboratorio que nadie ha revisado» — antes decía 1 299 |
| **Agenda › Calendario** | Citas desde las 08:00 repartidas entre los tres médicos, 4 salas sin repetir |
| **Caja del día** | Caja principal abierta a las 7:45 a. m. · ₡457 607 · Tarjetas ₡275 412 · SINPE ₡108 654 · Efectivo ₡73 541 · cuentas abiertas con su antigüedad |
| **Inventario › Catálogo** | Valor del inventario ₡13 273 040 · bajo el mínimo 9 · vencen en 60 días 4 |
| **Inventario › Alertas** | 1 lote vencido con existencia, 9 bajo el mínimo, 10 en punto de reorden, 3 que vencen en 30 días |
| **Personas** | Los 3 médicos con sus 9 agentes cada uno; ninguno dice «sin agentes» |
| **Workspace** (Dra. Demo) | Sus 9 áreas de trabajo, cada una con su agente |

### Las dos cajas, y por qué son dos

La historia (diez jornadas cerradas con arqueo) y la jornada de hoy van en la **Caja
recepción**. La jornada de **mañana** va en la **Caja principal**, con sus ventas ya
cargadas. No es un capricho: solo puede haber una sesión abierta por caja, y la pantalla
«Caja del día» salta sola a la primera caja con sesión abierta. Como la demostración es
por la mañana, la caja que se abre sola tiene que ser la del día que se está mostrando.

**Las dos opciones del pedido están aplicadas**: hay historia por caja con sesiones y
cierres, **y** mañana abre con las ventas del día ya adentro. Además el seed se puede
volver a correr mañana por la mañana: recalcula «hoy» y «mañana» contra la base, en la
zona de la clínica, y vuelve a sembrar sin duplicar nada.

---

## Lo que falta, y por qué

### 1. Reportes muestra INGRESOS ₡0 — hace falta una decisión

La pantalla **Reportes** dice «INGRESOS ₡0» y «TICKET PROMEDIO ₡0» al lado de «198
cuentas cobradas». No es un defecto del seed.

**La causa, medida:** `ingresos` (`backend/src/metricas/diccionario.ts:266`) suma
**solo comprobantes electrónicos** —facturas (`01`) y tiquetes (`04`) de
`fact_comprobantes`—. En producción **ninguna de las cuatro clínicas tiene un solo
comprobante**: Medicavet, VetGlobal, GastroCare y la demo están todas en cero.

**Esto también le va a pasar a Medicavet.** Arranca con caja el 16 de diciembre y con
facturación electrónica en enero. Entre esas dos fechas, Reportes le va a decir ₡0 de
ingresos mientras la caja cobra todos los días.

Las dos salidas, y por qué no elegí yo:

- **(a) Emitir tiquetes en la demo.** Configurar el emisor de la clínica demo y emitir
  un tiquete por cobro con el proveedor **simulado** (nada sale hacia Hacienda). Es lo
  que hace el sistema de verdad y deja la demostración completa, incluido el facturador.
  Toca el módulo de facturación y crea credenciales de prueba: no lo hago sin que me lo
  digas.
- **(b) Que `ingresos` cuente también lo cobrado en caja cuando no hay comprobante.**
  Arregla a Medicavet además de la demo, pero cambia la definición de un número que hoy
  significa «lo facturado». Es una decisión de producto, no mía.

### 2. El área de trabajo de la Dra. Demo dice «0 casos activos»

Las nueve áreas abren bien, pero ninguna tiene casos. Crear casos de Vetline Ai consume
crédito de IA real. Quedó sin hacer a propósito.

### 3. Etapas 4 y 5 del prompt

CRM con campañas y resultados, fidelización con paquetes y referidos, banners y NPS de la
app del cliente. Sin empezar.

### 4. De la etapa 3, falta la historia larga

Hay doce meses de ventas por caja, pero no están los patrones de 24 meses que pide el
prompt (estacionalidad con pico en diciembre, clientes perdidos, recompras de alimento).
El asesor y la estacionalidad van a tener poco que analizar.

---

## Lo que la base enseñó, y quedó escrito en el código

Seis reglas reales que aparecieron construyendo esto. Ninguna es un estorbo:

1. **Una sesión de caja cerrada no acepta movimientos nuevos.** La sesión nace abierta,
   recibe las ventas del día y recién entonces se cierra.
2. **Una sesión cerrada tampoco se borra**: su arqueo es el registro de lo que había en
   la gaveta. La protección mira solo la operación directa, así que el seed tiene cajas
   propias y borra la caja, que se lleva en cascada sus sesiones.
3. **Una sola sesión abierta por caja.**
4. **El libro de medicamentos controlados no acepta un DELETE** —«una corrección se
   escribe como un asiento de ajuste, con su motivo y su responsable»—, ni el envase de
   una ketamina. Por eso el catálogo actualiza por código en vez de borrar y recrear.
5. **La existencia la mantiene el kardex**, no el lote: cada existencia inicial entra
   como movimiento `toma_inicial`.
6. **La diferencia del arqueo la calcula la base**, y el CABYS y su tarifa salen del
   catálogo oficial.

## Cinco defectos míos, encontrados usándolo

- El `INSERT` de `tenant_agentes` declaraba tres columnas y seleccionaba dos.
- Los pacientes se ordenaban por `actualizado_en`, que no existe en esa tabla.
- **La hora iba en UTC.** El día ya se calculaba en la zona de la clínica (V-011), pero
  la hora no: la caja figuraba abierta «a la 1:45 a. m.» y los cobros de las nueve
  aparecían a las tres de la madrugada. Ahora cada marca de tiempo del seed se construye
  con `AT TIME ZONE` sobre la zona del tenant.
- **Los medios de pago iban como palabras.** El sistema los guarda con el código de
  Hacienda (`01` efectivo, `02` tarjeta, `06` SINPE); con «efectivo» y «tarjeta» la caja
  mostraba el día entero en la fila «Otros».
- **Las salas se duplicaban.** `ON CONFLICT DO NOTHING` no evita nada si no hay índice
  único que violar: en la agenda se veían «Consultorio 1» y «Consultorio 1».
