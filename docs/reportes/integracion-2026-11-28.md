# Consolidación `integracion/2026-11-28`

Rama: **`integracion/2026-11-28`**, a partir de `fix/defectos-2026-11-27-tarde`.
**Nada se fusionó a `main`.** Nada se desplegó.

---

## 1. Lo primero, porque cambia cómo se lee el resto: no hubo merges

El pedido era «fusionar todas las ramas `vetline-clinic/*` y `fix/*` en orden, con sus conflictos y
resoluciones». **No hubo ninguno que resolver, y no porque la fusión saliera limpia: porque las
ramas ya estaban todas contenidas en la línea actual.**

Se construyeron en cadena —cada prompt salió de la rama del anterior— así que el historial es
lineal. Medido con `git branch --merged HEAD`:

- **27 de 28 ramas** ya son ancestros de este commit, incluida `main`.
- La única que no: **`vetline-clinic/07-anexo-digital-vet`**, un intento anterior que su propio
  commit llama «entrega en pausa». Aporta tres archivos
  (`backend/src/expediente/catalogosClinicos.ts`, migraciones `111` y `112`) y **los tres son
  byte-idénticos** a los que ya están en la línea actual: la misma obra se terminó por la rama
  `vetline-clinic/07-03-anexo`, que sí está integrada. Verificado con
  `git diff --quiet HEAD <rama> -- <archivo>` para los tres. Comparada en el otro sentido, esa rama
  le falta todo lo construido después (615 archivos).

**Decisión:** la rama `vetline-clinic/07-anexo-digital-vet` **no se fusiona**. Fusionarla no
agregaría una línea y traería de vuelta un estado intermedio ya superado. Queda en el repositorio
como registro de ese intento.

Esto no es un atajo en la verificación: todo lo que sigue se corrió igual, y es ahí donde
aparecieron los dos defectos de este documento.

### Las ramas, en el orden en que se construyeron

| # | Rama | Estado |
|---|---|---|
| 1 | `vetline-clinic/sesion-nocturna-2026-11-25` | contenida |
| 2 | `vetline-clinic/facturador-cr` | contenida |
| 3 | `vetline-clinic/06-inventario` | contenida |
| 4 | `vetline-clinic/08-caja-ventas` | contenida |
| 5 | `vetline-clinic/08-receptor-factura` | contenida |
| 6 | `vetline-clinic/07-expediente` | contenida |
| 7 | `vetline-clinic/03-crm` | contenida |
| 8 | `vetline-clinic/01c-marco-y-tema` | contenida |
| 9 | `vetline-clinic/07c-atencion-y-receta` | contenida |
| 10 | `vetline-clinic/07d-dictado-por-voz` | contenida |
| 11 | `vetline-clinic/correo-simulado-y-rutas-unicas` | contenida |
| 12 | `vetline-clinic/07-03-anexo` | contenida |
| 13 | `vetline-clinic/04-administracion-base` | contenida |
| 14 | `vetline-clinic/10a-finanzas-operativa` | contenida |
| 15 | `vetline-clinic/11-administracion-completa` | contenida |
| 16 | `vetline-clinic/12-dashboards` | contenida |
| 17 | `vetline-clinic/16a-agente-ayuda` | contenida |
| 18 | `vetline-clinic/05-agenda-google-calendar` | contenida |
| 19 | `vetline-clinic/barrido-modales` | contenida |
| 20 | `vetline-clinic/barrido-exportaciones-logo` | contenida |
| 21 | `vetline-clinic/complemento-caja-facturador` | contenida |
| 22 | `fix/firmas-y-documentos` | contenida |
| 23 | `fix/especie-paciente-y-raza` | contenida |
| 24 | `fix/revision-2026-11-27` | contenida |
| 25 | `fix/defectos-2026-11-27-tarde` | **esta rama sale de acá** |
| 26 | `fix/adjuntos-al-agente` | contenida (anterior a Vetline Clinic) |
| 27 | `feat/espacio-area-de-trabajo` | contenida (anterior a Vetline Clinic) |
| — | `vetline-clinic/07-anexo-digital-vet` | **no se fusiona**, ver arriba |

---

## 2. Las migraciones, sobre una base vacía

Se creó una base nueva (`vetplatform_integracion`, en el mismo motor de desarrollo, borrada al
terminar) y se le aplicaron **las 178 migraciones en orden**. Sin un solo error.

Esto no se hizo para ver si pasan. Se hizo para ver **si lo que sale del repositorio es igual a lo
que ya tenemos**, que es una pregunta distinta y mucho más útil. No lo era, y eso produjo el
defecto de la sección 3.

### Lo que el repositorio produce en una base nueva

| | |
|---|---|
| Migraciones aplicadas | 178 |
| Tablas | 247 |
| Claves ajenas | 632 |
| Índices | 587 |
| Disparadores (no internos) | 51 |
| Políticas de RLS | 188 |
| Permisos del catálogo | 53 |
| Roles | 8 |
| Asignaciones rol → permiso | 126 |

### Deriva de esquema contra la base de desarrollo

**Cero columnas de diferencia**, en los dos sentidos: ninguna columna existe en desarrollo que el
repositorio no cree, y ninguna existe en la base nueva que desarrollo no tenga. Medido comparando
`information_schema.columns` de las dos bases.

---

## 3. Dos defectos que solo se ven haciendo esto

### 3.1. D-006 había vuelto: diez claves ajenas trababan la purga

`npm run antes-del-despliegue` dijo, antes de cualquier otra cosa: **«10 FK sin diferir entre
tablas que la purga borra. La purga se va a seguir trabando»**.

La migración 092 (del 26 de noviembre) difirió 42 claves ajenas para que el borrado de una clínica
no se trabara. Fue **una pasada de una vez**, y entre esa fecha y hoy se crearon siete tablas
—errores de cliente, enlaces de invitación copiados, certificados de vacunas, firmas remotas,
bitácora del calendario— más una columna nueva en cuidados preventivos. Las diez claves ajenas que
trajeron entre todas bastaban para trabar la purga de cualquier clínica que hubiera usado esas
funciones. **Una de ellas se escribió el mismo 28 de noviembre por la mañana**, con el certificado
de vacunas.

Corregido en la **migración 177**, con el criterio de la 092: se difiere solo cuando las dos puntas
de la clave ajena se borran con la clínica, y la regla se sigue verificando —al confirmar la
transacción en vez de al final de cada sentencia—.

Lo que no arregla ninguna migración es la causa: **toda tabla nueva reintroduce el problema.** Por
eso el valor no está en la 177 sino en que el chequeo corre antes de **cada** despliegue. Detectó
esta tanda y va a detectar la próxima.

### 3.2. Veintiuna tablas sin RLS forzado, pero solo en una base nueva

La auditoría de aislamiento (`jobs/auditoriaRls.job.ts`), corrida contra la base recién construida,
encontró **21 tablas con `tenant_id` y RLS habilitado pero no forzado**. La misma auditoría contra
la base de desarrollo da **cero**.

O sea: **en desarrollo alguien las forzó a mano y las migraciones nunca lo hicieron.** El entorno de
desarrollo estaba mejor que lo que el repositorio produce, y por eso el defecto era invisible —toda
verificación corría sobre la base buena—. Un despliegue nuevo, que es exactamente lo que se está
preparando, habría nacido con esas 21 tablas sin forzar.

Las tablas: `pacientes`, `propietarios`, `citas`, `cuidados_preventivos`, `recetas`,
`lista_espera`, `salas`, `horarios_configuracion`, `personas`, `bitacora_auditoria`, `casos`,
`informes_generados`, `tenant_agentes`, `medicamentos`, `notificaciones`,
`configuracion_notificaciones`, `notificaciones_uso`, `cobros`, `eventos_facturacion`, `uso_api`,
`solicitudes_activacion`.

Corregido en la **migración 178**. Qué cambia en la práctica: lo mismo que ya midió la 085 y por eso
no se volvió a medir —con el rol `postgres`, que tiene `BypassRLS`, forzar no alcanza; con
`vetplatform_app`, que no es dueño de las tablas, RLS ya se aplicaba entero—. Es defensa en
profundidad para el día en que la conexión de la aplicación deje de ser superusuario, y se aplica
ahora que es gratis.

Es el problema que el relevamiento de reproducibilidad del ambiente ya había anotado, encontrado por
primera vez con un caso concreto.

---

## 4. Los verificadores

### Contra la base de desarrollo

| Verificador | Resultado |
|---|---|
| `npm run rutas-sin-sesion` | **OK** — ninguna de las rutas privadas contesta sin sesión; 13 públicas declaradas con su motivo |
| `npm run acceso-por-rol` | **89/89** — ocho usuarios descartables creados por el flujo real de invitación, un endpoint por permiso, expectativas derivadas de `rol_permisos` y no de una lista a mano |
| `npm run purga-pendiente` | **OK** — ninguna clínica pendiente de purga, ninguna vencida y presente, y ninguna clave ajena que trabe el borrado |
| `verificar_certificado_vacunas` | **31/31** |
| `verificar_ayuda_16a` | **55/55** preguntas encuentran su página |
| `verificar_marca_correos` | **89 OK, 0 fallas** |
| `tsc --noEmit` (backend) | limpio |

### Contra la base nueva

| Verificador | Resultado |
|---|---|
| 178 migraciones en orden | sin error |
| `auditarRlsPorTenant` | **0 / 0 / 0 / 0 / 0** en los cinco chequeos: sin RLS, sin forzar, sin política, FK sin cascada, FK que traban la purga |
| Deriva de columnas contra desarrollo | 0 en los dos sentidos |

### Frontend (`npm run build`, que corre seis verificadores antes de compilar)

| Verificador | Resultado |
|---|---|
| `eslint .` | 0 errores (41 avisos preexistentes) |
| `verificar_api_autenticada` | OK |
| `verificar_cambios_sin_guardar` | OK |
| `verificar_menu_con_permisos` | OK |
| `verificar_trato_de_usted` | OK |
| `verificar-paleta-datos` | OK — incluye el chequeo nuevo de contraste de las tarjetas |
| `verificar_tarjetas_con_color` | OK — 57 tarjetas, todas con color; ninguna pantalla reimplementa el componente |
| `tsc -b` + `vite build` | compila |

---

## 5. Lo que NO se verificó, dicho sin adornos

**Nada se miró en un navegador.** En este entorno no hay uno. Todo lo de arriba son verificadores,
llamadas HTTP reales contra el backend levantado, consultas a la base y contraste calculado.

Los cambios de esta tanda que son **visuales de punta a punta** y que nadie vio funcionando:

1. **El panel fijo de la atención** y la tarjeta «Contexto del paciente». Hay que bajar hasta el
   final del formulario con un paciente real —Kira sirve— y ver que el total y «Cerrar la atención»
   siguen ahí.
2. **Las tarjetas de indicadores con color**, en los tres temas (Marca, Sereno, Vibrante). El
   contraste está medido, pero que esté medido no es que se vea bien.
3. **El gráfico de tendencia** con su banda de referencia, en la pestaña Laboratorio de un paciente
   con dos o más mediciones del mismo analito.
4. **El certificado de vacunas**: el PDF impreso y la página pública del QR en una ventana de
   incógnito.

---

## 6. Las pantallas de esta tanda, con su camino de clics

| Pantalla | Camino | Qué mirar |
|---|---|---|
| Certificado de vacunas | **Pacientes** › un paciente con vacunas › **Vacunas** › **Certificado de vacunas** | Baja el PDF con logo, dosis, lote, firma y QR |
| Verificación del certificado | Escanear el QR, o abrir `/certificado/<token>` **sin sesión** | «Certificado auténtico», la clínica, la fecha y las mismas dosis |
| Atención actual | **Pacientes** › la ficha › **Atención actual** | Panel derecho fijo, acciones en dos columnas, contexto del paciente debajo |
| Tendencia de laboratorio | **Pacientes** › la ficha › **Laboratorio** › un analito con dos mediciones | Gráfico con banda gris y puntos rojos fuera de rango |
| Resumen del cliente | **Propietarios** › la ficha › **Resumen** | Cinco tarjetas con color; el saldo vencido en rojo |
| Finanzas | **Finanzas** › las cuatro pestañas | Catorce tarjetas con color; lo vencido en rojo, lo que vence en ámbar |
| Equipo de la clínica | **Administración** › **Personas** | Entra cualquier rol (solo lectura); invitar y cambiar roles sigue siendo de administración |
| Procedimientos | **Administración** › **Procedimientos** | Entra recepción, en solo lectura |

---

## 7. Migraciones de esta tanda, en orden

| # | Qué |
|---|---|
| 169 | Errores de cliente (el registro del límite de error del navegador) |
| 170 | Auditoría de «copiar enlace» de una invitación |
| 171 | Evento de línea de tiempo para preventivos históricos |
| 172 | Preventivos al mediodía (la fecha no se corre un día por UTC) |
| 173 | Producto del preventivo, para que el protocolo del producto gane |
| 174 | Certificado de vacunas: tabla, huella, token hasheado, inmutabilidad y RLS |
| 175 | El tipo de correo del certificado en los dos CHECK, **leyendo el CHECK que ya existe** en vez de copiar la lista por tercera vez |
| 176 | `personas.ver` para los ocho roles y `procedimientos.ver` para recepción |
| 177 | Las diez claves ajenas de D-006 que habían vuelto |
| 178 | RLS forzado en las 21 tablas que solo estaban sin forzar en una base nueva |

---

## 8. Decisiones tomadas en esta consolidación

1. **No se fusiona `vetline-clinic/07-anexo-digital-vet`** (sección 1): sus tres archivos son
   idénticos a los que ya están y le falta todo lo posterior.
2. **La base de prueba se crea y se borra.** No se probó contra la base de desarrollo ni, por
   supuesto, contra producción: se creó `vetplatform_integracion` en el mismo motor, se le aplicaron
   las migraciones y se borró. Si el único camino para probar algo fuera tocar una base con datos,
   eso sería un defecto del entorno.
3. **La 178 se aplicó también a desarrollo**, aunque ahí no cambie nada: una migración que no se
   aplica en todas las bases es una migración que va a sorprender a alguien.
4. **El prompt `vetline-clinic-21-migracion-digital-vet-etapa1.md`** apareció en el repositorio
   durante esta tanda y **no está en la cola acordada**. Queda **al final**, después del 19, por dos
   razones: es una migración de datos desde otro sistema, así que necesita el producto terminado
   para tener a dónde migrar; y la cola vigente la confirmó Miguel explícitamente. Si va antes, lo
   dice él.
