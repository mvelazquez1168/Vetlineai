# Cola de trabajo por prioridad — 3 de diciembre de 2026

> **Regla de alcance.** Haz **solo** lo que está en esta lista, **en este orden**, y nada más. Nada de
> mejoras, limpiezas ni bloques que no estén pedidos aquí. Si algo de la lista choca con otra cosa,
> exige una decisión irreversible o resulta mucho más grande de lo supuesto, **detente y pregunta**.
> No enciendas correos reales. No borres datos reales.
>
> Al cerrar cada punto: commit y un informe corto en `docs/reportes/` (qué quedó, el commit y qué
> mirar en el navegador). Despliega **solo al cerrar los puntos 3, 4, 6, 8, 9, 10 y 11** (el 12 no se despliega; el 13 es solo informe; también despliegan el 14 y el 15), no después de cada uno.
>
> Si te cortan por límite de uso, al volver retoma desde el punto donde quedaste.

> **CAMBIO DE PRIORIDAD (4 dic, 00:20):** el **punto 14** (avisos instantáneos del calendario y
> verificación de Google) se hace **inmediatamente después del punto en curso**, antes de seguir con el
> resto. Miguel tiene demo con Medicavet el 4 de diciembre: primero la **parte 1 (avisos instantáneos)**,
> desplegada y comprobada en producción; después la parte 2. Luego retoma el orden normal.

Contexto: cambiar de dueño (secciones 5 y 6 de las colas) quedó cerrado y desplegado en `ebfbc72`.
Medicavet hace el piloto el **9 de diciembre** y enciende los correos el **16**.

---

## 1. El guion de despliegue dice «DESPLEGADO» con una migración fallida

Es el defecto de tu informe de `bf25073`: en el paso 5, `node dist/migrate.js | tail -15` hace que
`set -e` mire el código de salida de `tail`. Que el guion **se detenga y no imprima `DESPLEGADO`**
cuando falle una migración o cualquier paso con tubería (`set -o pipefail` o equivalente), revisando
todas las tuberías del guion, no solo esa. Que haya una prueba que lo demuestre con una migración que
falla a propósito. Sin despliegue propio: se estrena en el despliegue del punto 3.

## 2. «Por recuperar» no debe incluir clientes activos

Es la parte del criterio del hallazgo 6 de `hallazgos-pruebas-produccion-pendientes.md` (la
paginación va en el punto 6). Que CRM › Por recuperar **y** los recordatorios del arranque excluyan a
los clientes con una visita, una venta o una atención registrada en los **últimos 18 meses**. Caso que
hoy sale mal: Andrés Vidal Ortega, última visita en septiembre de 2026. En el informe: cuántos quedan
en «Por recuperar» (antes 234) y cuántos dueños recibirían correo el primer día.

## 3. Limpiar la cola «Pacientes por asignar dueño»

Aprobado por Miguel, con los números de tu informe:

- **Cerrar como resueltas las 691 filas cuya mascota ya tiene un dueño real**, con el motivo
  «resuelta en la etapa 2 de la migración» visible en la fila. Es marcar filas de la cola, no tocar
  pacientes ni clientes.
- **Las 168 filas sin destino: no las toques.** Mira una muestra y cuéntame en el informe qué son
  (mascotas que no se cargaron o filas que perdieron el vínculo) y qué propones.

Que la cola muestre lo que de verdad falta (alrededor de 273). Despliega los puntos 1 a 3 juntos.

## 4. Asignar vacunas y desparasitaciones desde la pantalla

Las **secciones 1, 2, 3 y 4** de `vetline-clinic-colas-migracion-resolver-en-pantalla.md`, tal como
están escritas (las 5 y 6 ya están hechas). Despliega al cerrar.

## 5. El buscador de pacientes tolera errores de escritura

Hallazgo 2 de `hallazgos-pruebas-produccion-pendientes.md`: «Mylo» debe encontrar a «Maylo». Que la
búsqueda de pacientes y clientes tolere errores leves (una letra de más, de menos o cambiada, tildes),
mostrando primero las coincidencias exactas.

## 6. Paquete de CRM

Hallazgos **6** (la paginación y el seguimiento de «Por recuperar»; el criterio ya quedó en el punto
2), **7** y **8** de `hallazgos-pruebas-produccion-pendientes.md`, tal como están escritos. Despliega
al cerrar.

## 7. Abrir un caso de Vetline Ai desde el expediente

`vetline-clinic-abrir-caso-vetline-ai-desde-expediente.md` (el #79). Retómalo desde lo que ya quedó
en `61e3995`, sin rehacerlo.

## 8. Cada usuario puede cambiar su propia contraseña (D-013)

Que exista en Mi perfil «Cambiar contraseña» (contraseña actual, nueva y confirmación) contra
Keycloak. Si Vetline Ai ya tiene ese código, **reutilízalo**. Despliega al cerrar.

## 9. Buscador de CABYS en servicios y productos

`vetline-clinic-buscador-cabys-en-catalogo.md`, tal como está escrito. Despliega al cerrar.

## 10. Rediseño de Inventario › Movimientos

`vetline-clinic-rediseno-movimientos-inventario.md`, tal como está escrito. El inventario de Medicavet
está apagado, así que se puede desplegar sin afectarla. Despliega al cerrar.

## 11. Validación con IA de la receta de la consulta

`vetline-clinic-validacion-ia-receta-consulta.md`, tal como está escrito. Despliega al cerrar.

## 12. Canal WhatsApp asistido — EN RAMA PROPIA, SIN DESPLEGAR

`vetline-clinic-20-whatsapp-asistido.md`. **Toca el mecanismo de avisos que se enciende el 16 de
diciembre**, así que:

- trabaja en la rama `vetline-clinic/20-whatsapp-asistido`, creada desde la rama de integración al
  cerrar el punto 11;
- **no la unas ni la despliegues**: se une después del arranque del 16, cuando Miguel lo indique;
- haz commits en esa rama e informe al terminar, con la lista de archivos del mecanismo de avisos que
  tocaste, para revisar la unión.

## 13. Relevamiento de sucursales (solo informe)

`vetline-clinic-relevamiento-sucursales.md`. No modifica código ni despliega. Vuelve a la rama de
integración antes de empezarlo.

## 14. Verificación de la app en Google y avisos instantáneos del calendario

`vetline-clinic-google-verificacion-y-avisos-calendario.md`. El texto legal nuevo queda en borrador para
Miguel. Despliega al cerrar lo que no sea texto legal.

## 15. Referidos versionados y por línea de negocio

`vetline-clinic-referidos-versionados.md`. Despliega al cerrar.

## 16. Estudios de laboratorio por asignar y consultas que no se cargaron

Según la respuesta de Miguel en el chat (estudios con su propio flujo, igual al de las vacunas; las
168 consultas a una cola propia y cerradas como «no aplica» con su motivo). Si ya lo recibiste por
mensaje, sigue ese texto. Despliega al cerrar.

## 17. Claves foráneas sin diferir (D-006 reintroducido)

`purga-pendiente` informa 34 claves foráneas sin diferir en tablas creadas después de la migración 092
(`ctl_*`, `mig_*`, `fid_paquetes`, `vta_cuentas`, …): la purga de una clínica se volvería a trabar.
Que una migración las deje diferidas como las de D-006, y que **un verificador en
`antes-del-despliegue` falle si una tabla nueva trae una clave foránea sin diferir**, para que no vuelva
a pasar. Despliega al cerrar.

## 18. Correos del personal (hecho el 4 dic)

Ver el informe del punto 18.

> **ACLARACIÓN (4 dic, 18:57):** Miguel decidió **un solo despliegue con la app completa**, cuando la fase
> 4 esté terminada. El punto 19 sigue siendo **solo análisis** (sobre el estado actual de la rama). La
> unión y el despliegue se hacen después, cuando Miguel lo indique, según
> `vetline-clinic-union-y-despliegue-app-cliente.md`.

## 19. Preparar la unión con la rama de la app del cliente — SOLO ANÁLISIS

La otra sesión (rama `app-cliente/fase-1`, worktree `..\vetplatform-app-cliente`) está cerrando la fase 4
de la app del cliente: fases 1 a 4, banners (17) y Comparte y gana (17b). **No la unas todavía ni
toques esa rama.** Que exista `docs/reportes/plan-de-union-app-cliente-<fecha>.md` con:

- la lista de conflictos esperables, archivo por archivo, comparando `integracion/2026-11-28` con la
  rama (`git diff`, `git merge-tree`), y cómo resolver cada uno;
- **la decisión sobre el índice único de `crm_consentimientos`**: la rama lo pasa a 4 columnas
  (`propietario, canal, finalidad, grupo`) para los consentimientos por grupo de los banners; tu código
  de recordatorios espera 3. Propón cuál queda y qué se adapta del otro lado;
- las migraciones de la rama (hoy 248 en adelante) contra las de integración, y el orden de aplicación
  en producción;
- los «Cambios en código compartido» que la rama anotó en sus informes, revisados uno por uno;
- el plan de despliegue: respaldo, pasos, qué verificar en producción, que la app quede **apagada en
  Medicavet** y encendida en Clinica Demo Vetline, y cómo hacer que el **código de acceso de la app**
  salga a la lista de prueba en producción con los avisos al cliente apagados (lo mismo que hiciste en
  el punto 18 para los correos del personal);
- lo que **no** entra en esta unión: la rama del WhatsApp asistido (punto 12), que espera al arranque
  del 16.

## 20. Vetline Ai sin Vetline Clinic conserva todas sus funciones

Requisito de producto: una clínica que contrata **solo Vetline Ai** (todos los módulos de Vetline Clinic
apagados, como VetGlobal en producción) conserva asignación de agentes por médico, casos, consumo de
IA, recargas, planes, facturación de la suscripción y notificaciones. Que un verificador en
`antes-del-despliegue` lo compruebe con una clínica de prueba sin módulos: cada pantalla y endpoint de
Vetline Ai responde, ninguno exige un módulo de Clinic, y el menú no muestra entradas de Clinic.
Corrige lo que falle. Despliega al cerrar.

## 21. Asesor: el pendiente de «Asesor en Inicio» y la pasada visual del 16c

Del `backlog.md`: el punto 4 de «Asesor en Inicio» (atenciones «en consulta» desde hace días en la demo)
y la **pasada visual del 16c** (Reportes › Análisis › Salud del negocio, las cinco preguntas del asesor y
el manual contra la pantalla real), con capturas. Corrige lo que encuentres. Despliega al cerrar.

## 22. Unir y desplegar el WhatsApp asistido, con el canal apagado

Une la rama `vetline-clinic/20-whatsapp-asistido` a la integración y despliégala, con estas condiciones:

- el canal **WhatsApp asistido queda apagado en todas las clínicas** (Medicavet incluida) hasta que
  Miguel lo encienda: ningún aviso cambia de canal por esta unión;
- **los recordatorios del arranque del 16 tienen que comportarse exactamente igual**: el verificador del
  arranque pasa antes y después, con los mismos números (dueños del primer día, «Por recuperar»);
- en el informe, cómo encenderlo para una clínica y qué verá recepción.

## 23. Medicamentos controlados: terminar el 19

`vetline-clinic-19-medicamentos-controlados.md`, retomando desde lo que ya está (sección «19 —
Medicamentos controlados: PARCIAL» de `backlog.md`): enganchar `registrarMovimiento`, envases en la
atención, receta y dispensa con formulario oficial, arqueos, alertas, reportes, pantallas, verificador y
manual. El resguardo sigue la recomendación del relevamiento de sucursales para que pase a la sede sin
migración dolorosa. La semilla de sustancias sigue «por verificar». Inventario está apagado en
Medicavet: despliega sin afectarla.

## 24. Caja, inventario y facturación listos para enero

`vetline-clinic-caja-inventario-facturacion-listos-para-enero.md`. Despliega con los módulos apagados en
Medicavet.

## 25. Registro único de envíos a clientes y su purga

`vetline-clinic-registro-unico-de-envios-y-purga.md`. Despliega al cerrar.

## 26. Compras completas

La base de compras ya existe (prompt 06 §4: proveedores, orden sugerida, estados, recepción con lote,
vencimiento y costo, devoluciones; y el 09b: la compra desde el XML del comprobante recibido). Falta:

1. **`vetline-clinic-ajustes-compras-inventario-2026-12-01.md`**, que nunca se ejecutó: que el registro de
   una factura de proveedor se encuentre, la factura sin XML, orden de compra y factura enlazadas sin
   que una compra entre dos veces al inventario, cuentas por pagar automáticas, y órdenes de compra
   armadas y editadas por la clínica (no solo sugeridas).
2. **Revisa el §4 del prompt 06 contra lo construido** y completa lo que falte.
3. **La entrada de controlados**: una compra de un producto controlado escribe su asiento en el libro
   (punto 23), por el mismo camino.
4. **Sedes**: numeración y bodegas según la recomendación del relevamiento de sucursales, para no
   rehacerlo en enero. No construyas sedes.
5. **Dos casos concretos que el 1 tiene que dejar resueltos** (anotados por Miguel el 5 de diciembre):
   - **Compra directa, sin orden y sin XML**: comprar de urgencia con un tiquete de papel se registra en
     un solo paso (proveedor, bodega, líneas con lote, vencimiento y costo, número del documento del
     proveedor y adjunto opcional de la foto). Por dentro puede crear su orden ya recibida, como hace hoy
     el XML, pero la persona no arma una orden para luego recibirla. No se resuelve con un ajuste
     positivo.
   - **La factura no duplica una orden ya recibida**: hoy `registrarCompraDesdeXml`
     (`backend/src/facturacion/compraDesdeXml.ts`) crea siempre una orden nueva. Que al registrar un XML
     se ofrezcan las órdenes abiertas o recibidas sin factura de ese proveedor, y que al elegir una la
     factura **se ligue** a esa orden: lo ya recibido no vuelve a entrar al inventario, solo entra la
     diferencia si la factura trae más, y las diferencias de cantidad o costo quedan a la vista. Que la
     base impida que una misma mercadería entre dos veces (verificador con el caso «recibir la orden y
     después registrar el XML»).

Inventario está apagado en Medicavet: despliega sin afectarla. Despliega al cerrar.

## 27. Catálogo de productos de Medicavet

Medicavet no tiene **ningún producto** en Vetline: la migración trajo clientes, pacientes, servicios e
historial, pero no el catálogo de productos. Por eso la receta de insumos de un servicio no tiene qué
elegir, y hay 200 «líneas de venta sin catálogo». Que exista el catálogo, **sin existencias** (las fija la
toma física de enero):

1. **Desde lo que ya está en Vetline:** las ventas importadas (etapa 2 y la importación diaria con el
   GEN-399) traen código, descripción, costo y precio de cada producto vendido en seis años. Que se cree
   el producto de cada código distinto (con el último costo y el último precio, la línea de negocio y la
   categoría que se puedan deducir), y que las líneas de venta se liguen a su producto. Lo que no se pueda
   deducir (presentación, unidad base, fracción, IVA) queda marcado **por revisar** en Calidad de datos,
   con corrección en bloque.
2. **Releva** en `docs/migracion/digital-vet.md`, en los archivos de `C:\AI-VET\importaciones\` y en lo
   que sepas de Digital Vet, **qué reporte de Digital Vet trae el catálogo completo** (incluidos los
   productos nunca vendidos, con presentación y existencia). Dile a Miguel **el nombre exacto y la ruta
   en el menú** para exportarlo. Si lo trae, que el mismo guion lo pueda cargar después para completar
   el catálogo, sin duplicar por código.
3. **El selector de producto de la receta de insumos** (y cualquier otro selector de producto que traiga
   solo los primeros 100) pasa a ser un **buscador** por nombre o código, reutilizando `BuscadorProducto`.
4. Primero `--dry-run` con el resumen (cuántos productos, cuántas líneas se ligan, cuántos por revisar);
   después aplicar **solo en Medicavet**. Inventario sigue apagado: nada mueve existencias.

Despliega al cerrar.

## 28. Conciliación de la migración de Medicavet — PRIORIDAD ALTA

`vetline-clinic-conciliacion-migracion-medicavet.md`. **Hazlo al cerrar el punto 23, antes del 24**: Miguel
necesita la semana previa al 16 para revisar los hallazgos con la clínica. Solo lectura sobre producción.

## 29. Correcciones de la conciliación — PRIORIDAD ALTA, va primero

`vetline-clinic-correcciones-conciliacion-medicavet.md` (aprobado por Miguel el 5 dic). **Hazlo antes que
el 26 y el 27**, con A y B primero: afectan los recordatorios del 16.

---

**Al terminar el punto 27, detente.**

> **Si Miguel indica la unión de la app del cliente** (fase 4 terminada), esa unión pasa **antes** que
> el punto en el que estés: termínalo, haz la unión y el despliegue según
> `vetline-clinic-union-y-despliegue-app-cliente.md`, y después retoma la cola. No sigas con nada más de la cola ni del backlog (el rediseño de
Movimientos, los avisos push del calendario y las sucursales quedan para después).
