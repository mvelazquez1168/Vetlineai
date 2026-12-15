# Relevamiento para la actualización del manual — 14 de diciembre de 2026

**De qué a qué.** Del `4f40968` («M8 Pasada de actualización contra integración», 6 de diciembre)
a `d1c93fc`, punta de `integracion/2026-11-28`. **281 commits**, 280 sin contar la unión.

**Cómo se armó.** Tres fuentes cruzadas, no solo los títulos de los commits:

1. `git log --oneline --no-merges 4f40968..integracion/2026-11-28` (queda en
   `relevamiento-crudo.txt`);
2. `git diff --name-status` de `frontend/src/pages` y `frontend/src/components` — qué pantallas
   nacieron, se renombraron o se fueron;
3. el diff de `App.tsx` — qué rutas cambiaron.

**Qué se descarta y por qué.** De los 280, la mayoría no cambia nada de lo que el usuario ve:
bitácoras e informes de noche, prompts, verificadores, datos de la clínica de demostración,
importadores de Digital Vet que corren una vez, y defectos de servidor cuyo arreglo deja la
pantalla igual. Lo que sigue es **lo que cambia lo que alguien ve o hace**.

---

## 1. El marco: menú y barra de arriba

| Cambio | Commits | Página del manual |
|---|---|---|
| **Menú lateral nuevo: siete grupos con título** —Clínica, Ventas, Clientes, Análisis, Vetline Ai, Configuración, Datos— más Inicio y Chat arriba sin título. Alto fijo y «salir» desde arriba | `e1dca30`, `e6f6331`, `22e612c` | **Dónde está cada cosa** (reescribir entero) · **Inicio, menú y buscador** |
| **Menú de usuario arriba a la derecha** (`MenuDeUsuario.tsx`) | `e1dca30` | **Inicio, menú y buscador** |
| Pasar el mouse por una opción ya no cierra la lista | `57be7ff` | — (no cambia lo que se explica) |
| **Recientes** del buscador deja de repetir lo que ya está en el menú | `1f27602`, `a1c1d69` | **Inicio, menú y buscador** |
| El buscador no pierde la primera letra | `6f04e8a`, `bf43817`, `e4d7665` | — (defecto corregido) |
| Siete enlaces que llevaban al Inicio, arreglados | `a75614b` | — |
| **El manual se lee adentro del sistema, y solo con sesión** | `ce7ed34` | **Qué es Vetline Clinic y cómo entrar** |

## 2. Paciente y expediente

| Cambio | Commits | Página |
|---|---|---|
| **Línea de tiempo del paciente, en lista y detalle** | `b66a16d`, `133b1c6`, `22c526d` | **Expediente y atención** (sección nueva) |
| **Línea de tiempo del propietario** | `85542c6` | **Clientes y pacientes** |
| **Historial importado de Digital Vet en la ficha**: atenciones completas, ver la atención entera, examen uno por uno, consentimientos y adjuntos | `aa11ee1`, `c271456`, `38d1072`, `d6613f2`, `244f6f1` | **Expediente y atención** · **Migración, importación y calidad de datos** |
| **Edad en meses para cachorros** («Ares mostraba 0.5 años») | `115f27a` | **Clientes y pacientes** |
| **Barra de pestañas del expediente**, visible y pegada | `632032e` | **Expediente y atención** |
| **Fuera la pestaña «Visitas»**: el informe vive pegado a su visita | `9f23b0a` | **Expediente y atención** · **Documentos** |
| **La atención cerrada se puede leer, imprimir y continuar** | `077a680`, `cf220ae` | **Expediente y atención** |
| **Foto del paciente**: se sube, se cambia y se quita | `82f523a`, `70436ff` | **Clientes y pacientes** |
| **«Vacunas por vencer»** pasa a ser su propia pantalla, con el número que coincide | `cbf271e` | **Preventivos** |
| El examen por sistemas: «No evaluado» que se ve | `ad51ac0`, `5e13f78` | **Expediente y atención** |
| Los partos solo valen para una hembra | `fdcae5c` | **Clientes y pacientes** |
| **Botón «Avisar al equipo»** (antes «Enviar mensaje sobre esto»), y abre el chat del equipo | `639a9e4`, `3cb4624` | **Chat del equipo** · **Clientes y pacientes** · **Expediente** |
| El fichero de pacientes busca **por teléfono y cédula del dueño** | `8990bee`, `d546946` | **Clientes y pacientes** |

## 3. Laboratorio

| Cambio | Commits | Página |
|---|---|---|
| **«Leer el informe»** sobre estudios importados sin archivo | `54bf92c`, `d583853` | **Laboratorio e imagen** |
| Un estudio cargado **se puede corregir**, y la corrección se ve | `d583853`, `2dcb0c3` | **Laboratorio e imagen** |
| El médico **elige dónde va el estudio**, y un estudio no puede ser de otro paciente | `54bf92c` | **Laboratorio e imagen** |
| Una fecha mala ya no tumba la pestaña (Safari) | `99e2891` | — (defecto) |

## 4. Recordatorios y avisos

| Cambio | Commits | Página |
|---|---|---|
| **Pantalla nueva «Lo que se enviaría»** (Clientes › Lo que se enviaría), con su planilla y el correo de prueba | `cd9ea71`, `6120f69` | **Recordatorios y envíos** (sección nueva) · **Dónde está cada cosa** |
| **Clínica › Notificaciones**: avisos, días de anticipación, **copia oculta** y «la hora a la que ningún aviso habría salido» | `a3a5e88` | **Configuración de la clínica** |
| **Envíos a clientes**: los estados de cada envío | `626869f`, `362f49f` | **Recordatorios y envíos** |
| Un canal apagado **no se ofrece como canal** | `407d2dc` | **Configuración de la clínica** · **WhatsApp** |
| El mensaje dice **el nombre del preventivo**, no el del producto | `8272259` | **Recordatorios y envíos** |
| «Hola TATIANA» → «Hola Tatiana», en siete lugares | `978ed12` | — |
| La misma dosis ya no se repite en el mismo correo | `4255985` | — |
| El tope de mensajes por cliente **alcanza también a los avisos de salud** | `4efa694` | **CRM** · **Recordatorios y envíos** |
| **Segmento «Sin vacunas desde hace N meses»** | `dcf6312` | **CRM** |
| «Clientes que no regresan», con la definición que fijó Miguel | `ccb77ae` | **CRM** |
| **«Por recuperar» se puede filtrar, elegir y repartir** | `b983b61` | **CRM** |
| **Oportunidades asignadas**: le llegan a quien las recibe (`MisOportunidades.tsx`) | `0dc192e`, `20794f6` | **CRM** (sección nueva) |

## 5. WhatsApp asistido

| Cambio | Commits | Página |
|---|---|---|
| **«Enviar por WhatsApp» abre directo**: se fueron los dos clics de cada mensaje | `ae66d9c` | **WhatsApp asistido** (reescribir el paso a paso) |
| **«Ya lo envié»** como confirmación | `ae66d9c` | **WhatsApp asistido** |

## 6. Caja y cobro

| Cambio | Commits | Página |
|---|---|---|
| **Cuentas abiertas**: la lista empieza por la recién abierta y **avisa de cuenta duplicada**, con enlace a ella | `5638257`, `994b56d` | **Caja** |
| Los **filtros de la lista** y las dos listas que ahora se distinguen | `994b56d` | **Caja** |
| **Anular una cuenta** | `24e2dce` | **Caja** |
| **CABYS desde el cobro**, sin salir, y queda en el catálogo | `73f3a5e` | **Caja** · **Facturación electrónica** |
| **CABYS por ítem en los paquetes**, no en el paquete entero | `19f24c7` | **Paquetes prepagados** · **Facturación** |
| **Denominaciones del arqueo**: se agregan, se quitan y se devuelven | `6d6d875` | **Caja** |
| **Presupuesto aceptado llega a la caja** | `24b59f7` | **Presupuestos** · **Caja** |
| **Cobro a crédito** y cuenta corriente | ver bloque 7 | **Caja** |
| «Cobrado hoy» eran dos días sumados; cerrar sin contar obligaba a fingir el conteo | `4044a02`, `858259a` | **Caja** |
| La cuenta que no llegó a tener nada **se descarta** | `e34e33d` | **Caja** |

## 7. Cuenta corriente del cliente

| Cambio | Commits | Página |
|---|---|---|
| **Habilitar crédito**: límite y plazo | (bloque de cuenta corriente) | **Caja** o **página nueva** |
| **Anticipos** | | **Caja** |
| **Abonos con Recibo Electrónico de Pago** | | **Caja** · **Facturación** |
| Cómo llegar: desde la Caja (**«Cuentas de clientes»**) o con {{Ctrl+K}} | | **Caja** · **Atajos** |
| La ficha del cliente y Finanzas dejan de dar números distintos | `8c7d1d1` | **Clientes y pacientes** · **Finanzas** |

## 8. Paquetes

| Cambio | Commits | Página |
|---|---|---|
| **Editar un paquete ya no parece duplicarlo** (versiones) | `9de89e6` | **Paquetes prepagados** |
| **El que nadie compró se borra**; el comprado se desactiva | `9de89e6` | **Paquetes prepagados** |

## 9. Inventario y compras

| Cambio | Commits | Página |
|---|---|---|
| **Registrar una compra ya hecha**: la línea nueva arriba, el cursor adentro y el total a la vista | `4e62788` | **Compras y proveedores** |
| **Receta de insumos con costo y margen** | `206e446` | **Inventario** |
| **Existencias por producto**: cuánto queda, en qué lote y dónde (`ExistenciasPorProducto.tsx`) | `4372e93`, `0cd181a`, `80c2c34`, `d63c473` | **Inventario** (sección nueva) |
| **Si falta en una bodega y sobra en otra, no se compra: se traslada** (`ReponerDesdeOtraBodega.tsx`) | `8f8acee` | **Inventario** |
| El **kárdex pasa a tener saldo** | `90c6b01` | **Inventario** |
| Las **listas de precio** no pueden bajar de costo | `58e528f` | **Inventario** |
| **Buscador de producto** en los tres formularios que elegían sin él | `02c4a15`, `88fc035`, `c2733b9` | **Inventario** · **Expediente** |
| **Importador de proveedores y de costos** de Digital Vet | `cad80d1`, `63a981a` | **Migración** |
| Tipo de identificación de los proveedores | `667959a`, `131e7a1` | **Compras y proveedores** |

## 10. Finanzas y análisis

| Cambio | Commits | Página |
|---|---|---|
| **Pareto como tabla** (deja de mostrar 15 de 412) (`TablaPareto.tsx`) | `485275b`, `5220a71`, `9ef86ef` | **Resultados y rentabilidad** |
| **Rentabilidad por ítem**, con precio y costo | `f866ba4`, `f610e32` | **Resultados y rentabilidad** |
| **Matriz de volumen y margen: un color por cuadrante** (`PastillaCuadrante.tsx`) | `3e097a0`, `5220a71` | **Simulador** |
| **IVA del período**: da cero y la pantalla **dice por qué** | `6cd3c47` | **Resultados y rentabilidad** |
| **Pareto de clientes** | `e6452cc`, `9ef86ef` | **Resultados y rentabilidad** |
| El primer campo que se escribía en Finanzas se borraba solo | `d58a347` | — (defecto) |
| **Reportes: un catálogo para encontrarlos** (`Catalogo.tsx`) y **tres reportes básicos** (`ReporteBasico.tsx`) | `e52529e`, `04c09e0` | **Reportes** (sección nueva) |
| **Reporte de Grooming** (`ReporteGrooming.tsx`) | `56f8ff6`, `d0aab67`, `dee9ad3` | **Reportes** o **página nueva** |
| Un color por grupo en Reportes | `67ce7a7` | **Reportes** |
| El reporte de atenciones contaba citas completadas, no atenciones | `2264b39` | **Reportes** |
| «Esta clínica cobra fuera de Vetline» | `6f40f49` | **Configuración de la clínica** |

## 11. App del cliente

| Cambio | Commits | Página |
|---|---|---|
| **Patrocinios: quién aporta, una marca o un proveedor** | `eafe263`, `24223a5` | **App del cliente** |
| **El plazo de la reserva corre en horario de atención**, no en horas de reloj | `cfbdc88`, `229211c` | **App del cliente** |
| **Publicar en la app es un permiso**, y la pantalla lo dice | `fe3d339` | **App del cliente** · **Personal y roles** |
| La app se parece a su clínica, avisa de versión nueva y dice su nombre en el iPhone | `74becfe` | **App del cliente** |
| La reseña se le ofrece a todos | `8342893` | **Fidelización** |

## 12. Calidad de datos y administración

| Cambio | Commits | Página |
|---|---|---|
| **Filtro de pacientes sin dueño** | `b59652e` | **Migración, importación y calidad de datos** |
| **Duplicados: «No son la misma persona»** y descartar | `28e4399`, `d93de92` | **Migración…** |
| Dos pares de proveedores iguales, y el alcance de los selectores | `920c902` | **Migración…** |
| La pantalla de importación **avisa los días faltantes** | `fcd79b3` | **Migración…** |
| **Tipo y motivo de consulta salen de un solo catálogo** | `5662316` | **Catálogos, cumplimiento y auditoría** |
| **Un solo catálogo de razas** (124 confirmadas) | `1f076df`, `2c34766` | **Catálogos…** |
| La invitación abre **sin roles marcados**, y la colegiatura es del médico | `bc5f168` | **Personal, roles, turnos y comisiones** |
| El chat **deja administrar sus grupos** | `8c7d1d1` | **Chat del equipo** (cierra parte del V-019) |
| «Sin límite de IA»: una decisión que se marca | `c6f56c4`, `8ea555d` | **Plan y suscripción** |

## 13. Lo que NO va al manual

- Todo lo que es **bitácora, informe, prompt, backlog o verificador**.
- Los **datos de la clínica de demostración** y los importadores de Medicavet que corren una vez.
- Los arreglos de servidor sin efecto visible (zona horaria de los trabajos, respaldos, build).
- Lo que está **en la cola y sin construir**: el centro único de mensajes automáticos (`93da5bc`),
  las etiquetas de color para clientes y pacientes (`ac53583`), las fusiones de pantallas que el
  propio `menuLateral.ts` declara pendientes y el módulo de especies mayores (`949b3b1`).

---

## Páginas que faltan

| Qué | Por qué hace falta |
|---|---|
| **Cuenta corriente del cliente** | Crédito, límite y plazo, anticipos, abonos con REP: hoy no hay ninguna página que lo cuente |
| **Reportes básicos y el catálogo de reportes** | Pantallas nuevas, sin página |
| **Reporte de Grooming** | Pantalla nueva, sin página |
| **Lo que se enviaría** | Pantalla nueva; va como sección de Recordatorios y envíos |
| **Existencias por producto** | Pantalla nueva; va como sección de Inventario |
