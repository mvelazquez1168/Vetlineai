# Actualización del manual de usuario — 14 de diciembre de 2026

**Para la sesión Manual.** Rama `manual/usuario`. Trabajo nocturno, sin pausas.

## Situación

El contenido del manual se actualizó por última vez el 6 de diciembre (`4f40968`, «M8 Pasada de actualización contra integración»). Desde entonces entraron **281 commits** a `integracion/2026-11-28` que el manual no refleja. Hoy solo se tocó el buscador (`09449b4`), no las páginas.

## Resultado esperado

1. Trae `integracion/2026-11-28` a `manual/usuario` y haz el relevamiento: recorre `git log 4f40968..integracion/2026-11-28` y arma la lista de cada cambio visible para el usuario (pantallas nuevas, rutas que cambiaron, botones renombrados, flujos nuevos), con la página del manual que le corresponde o «falta página».
2. Actualiza el manual para que describa el sistema **tal como está hoy en la rama de integración**. Como mínimo:
   - El **menú lateral nuevo** (siete grupos, menú de usuario arriba a la derecha) y todas las rutas que cambiaron.
   - **Línea de tiempo del paciente** (lista y detalle) y la ficha con historial importado de Digital Vet.
   - **Edad en meses** para cachorros.
   - **Laboratorio**: «Leer el informe» sobre estudios importados sin archivo.
   - **Recordatorios**: Administración → «Lo que se enviaría», Clínica → Notificaciones (avisos, días de anticipación, copia oculta), Administración → «Envíos a clientes» (estados).
   - **WhatsApp asistido**: CRM → WhatsApp, «Enviar por WhatsApp» directo, «Ya lo envié».
   - **Caja**: cuentas abiertas y aviso de cuenta duplicada, anular una cuenta, CABYS desde el cobro y CABYS por ítem en paquetes, denominaciones del arqueo, presupuesto aceptado en la caja, cobro a crédito.
   - **Cuenta corriente del cliente**: habilitar crédito (límite y plazo), anticipos, abonos con Recibo Electrónico de Pago, y cómo llegar desde la Caja («Cuentas de clientes») o con Ctrl+K.
   - **Paquetes**: editar (versiones) y eliminar o desactivar.
   - **Inventario**: registrar una compra ya hecha, receta de insumos con costo y margen.
   - **Finanzas**: Pareto como tabla, rentabilidad por ítem, matriz de volumen y margen, IVA del período (qué muestra hoy y por qué).
   - **Reporte de Grooming**.
   - **CRM**: oportunidades asignadas y cómo las ve quien las recibe.
   - **App del cliente**: patrocinios (marca o proveedor), plazo de reservas en horario de atención.
   - **Calidad de datos**: filtro de pacientes sin dueño.
   - Botón «Avisar al equipo» (antes «Enviar mensaje sobre esto»).
3. **No documentes lo que todavía no está en `integracion/2026-11-28`.** Lo que esté en la cola sin construir no va al manual.
4. Capturas: actualiza las que muestran pantallas que cambiaron, tomadas en la clínica demo y **sin datos reales de Medicavet**.
5. Corre los verificadores del manual y del buscador (`verificar_ayuda_16a` y los del manual) y deja el banco de preguntas en verde. Agrega preguntas para las páginas nuevas.
6. Commit por bloque de páginas, push a `manual/usuario`. **No unas a integración ni despliegues**: Miguel decide cuándo.

## Reglas

- No te detengas entre bloques ni para informar. Lo que necesite una decisión de Miguel va como **PENDIENTE** con su pregunta, y sigues.
- Nada de secretos ni datos reales en el manual, las capturas o los commits.
- No toques código de la aplicación: si encuentras un defecto al documentar, anótalo en la lista de hallazgos del informe y sigue.

## Informe de la mañana

- La lista del relevamiento (cambio → página).
- Qué páginas se crearon o actualizaron, con sus commits.
- Los verificadores y su resultado.
- Los defectos encontrados al documentar.
- Los PENDIENTES con su pregunta.
- «GitHub al día» con el último commit de `manual/usuario`.
