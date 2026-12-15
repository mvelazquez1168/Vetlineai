---
id: personal
titulo: Personal, roles, turnos y comisiones
icono: personas
resumen: Quién trabaja en la clínica, qué puede hacer cada uno, cuándo trabaja y cuánto se le paga.
bajada: Cómo entra alguien nuevo, la matriz de permisos con las casillas que no se tocan, el cuadro de turnos y las reglas de comisión.
origen: sistema
modulo: expediente
---

## Para qué sirve

Es todo lo que tiene que ver con **el [[personal]]**, y vive en dos entradas del menú:

| Dónde | Qué hay |
|---|---|
| **Administración › Personas** | Quién trabaja acá, cómo entra alguien nuevo y **qué puede hacer** |
| **Administración › Catálogos y cumplimiento** | **Cuándo** trabaja (turnos) y **cuánto se le paga** (comisiones) |

**Quién lo usa.** Quien administra la clínica.

## Antes de empezar

:::antes
- El **correo** de cada persona que va a entrar: por ahí le llega la invitación.
- Los **roles** decididos. Una persona puede tener varios.
- Para un médico, su **número de colegiatura**: sin él no puede firmar ni recetar.
- Para comisiones, los [servicios y sus precios](cap:puesta-en-marcha#7-los-servicios-y-sus-precios)
  y los **costos**, si la regla va sobre margen.
:::

## El personal

{{captura personas-lista | **Administración › Personas**, pestaña **Personal**.}}

{{partes
1. **Invitaciones**: quién está pendiente de entrar.
2. **Roles y permisos**: la matriz.
3. **La tabla**: nombre y correo, roles, estado, colegiatura, agentes de IA y desde cuándo.
4. **Las acciones** de cada fila: **Roles**, **Agentes de IA** y **Desactivar**.
}}

La fila de cada persona muestra **sus roles como etiquetas** —una persona puede ser
`ADMINISTRADOR` y `MÉDICO` a la vez—, su **colegiatura** si es médica y **qué agentes de IA**
tiene asignados.

### Desactivar a alguien

**Desactivar** es lo que se hace cuando alguien deja la clínica: **no se borra**.

:::importante
**Lo que esa persona hizo se conserva con su nombre**: las atenciones que firmó, los cobros que
hizo, los mensajes que escribió. Borrarla dejaría un expediente firmado por nadie.

Una persona desactivada **no entra, no recibe avisos y no ocupa cupo**.
:::

## Cómo entra alguien nuevo

{{captura personas-invitaciones | **Invitaciones** y los cupos de médicos.}}

No se crean usuarios con una contraseña puesta a mano: **se invita**.

:::pasos
1. **Invitaciones › Invitar a alguien**.
2. Escriba **el correo**, el nombre y **los roles**.
3. Si es médico, cargue **la colegiatura**: es obligatoria.
4. Envíe.
   > Le llega un correo con un enlace. Al aceptarlo, **la persona elige su propia contraseña**.
:::

Arriba están los **cupos de médicos**: cuántos activos de cuántos contratados, y cuántos quedan.

:::importante
**Una invitación pendiente ya reserva el cupo.** Si no, se podrían mandar diez invitaciones con
tres cupos libres y el problema aparecería recién cuando los tres últimos no pudieran entrar.
:::

:::importante
**La invitación abre sin ningún rol marcado**, a propósito: marcar uno por omisión es como alguien
entra con permisos que nadie le dio. Y **la colegiatura solo se pide cuando el rol es médico**.
:::

## Roles y permisos

{{captura personas-roles | La matriz de permisos: ocho roles en columnas, los permisos en filas.}}

Una matriz: **los permisos en filas, los ocho roles en columnas**, agrupados por módulo
—controlados, expediente clínico, clientes y pacientes, agenda, caja y ventas, inventario,
administración—. Cada columna dice **cuántas personas** tienen ese rol.

### Las casillas que no se pueden tocar

:::importante
Lo dice la propia pantalla, y es la frase más importante del capítulo:

> «Las casillas que no se pueden tocar **son parte del producto**: escribir y firmar el expediente
> es del rol médico, y **eso es lo que hace que una firma signifique algo**. Las demás las puede
> cambiar y **cada cambio queda registrado**.»

Si recepción pudiera firmar una atención, la firma del médico dejaría de probar nada. Por eso esa
casilla no es una preferencia de la clínica.
:::

Hay entonces tres clases de casilla:

| Se ve así | Qué significa |
|---|---|
| **✓ fijo**, sin poder tocarlo | Parte del producto. No se cambia |
| **✓** | Encendido, y se puede apagar |
| **·** | Apagado, y se puede encender |

### Permisos que conviene mirar con calma

| Permiso | Por qué |
|---|---|
| **Cargar servicios y productos en una atención abierta** | Es plata en la cuenta de un cliente. **Viene apagado** |
| **Sobrecargar la agenda** | Deja citar fuera de horario o con un recurso ocupado |
| **Anular cobros y comprobantes** | Deshace un documento fiscal |
| **Aplicar descuentos** y **cambiar el precio de una línea** | Tocan el margen |
| **Ver costos y márgenes** | No todo el equipo necesita ver cuánto cuesta cada cosa |
| **Exportar datos de la clínica** | Se lleva información afuera |

### Asignarle roles a una persona

**Roles**, en su fila. Los cambios se aplican la próxima vez que esa persona recargue.

## Turnos

{{captura personal-turnos | **Administración de la clínica › Personal y turnos**.}}

{{partes
1. **Copiar a la semana siguiente**: la semana típica se arma una vez.
2. **Agregar turno**.
3. **Horas para el contador**: lo que se le pasa a la planilla.
}}

Un cuadro con **la semana y una fila por persona**. Debajo, dos bloques más:

- **Ausencias** — vacaciones, incapacidades, permisos. **Pedir una ausencia** las registra.
- **Credenciales** — los documentos de cada persona, con su vencimiento.

:::consejo
**Copiar a la semana siguiente** es lo que hace usable el cuadro: se arma una semana típica y
después se corrige la excepción, en vez de cargar cincuenta y dos semanas.
:::

:::importante
**El sistema no tiene módulo de planilla.** «Horas para el contador» saca las horas trabajadas
para que alguien las use afuera; no calcula salarios, cargas ni aguinaldo. El [flujo de
caja](cap:resultados#flujo-de-caja) lo dice también: la planilla entra como un gasto recurrente.
:::

## Comisiones

{{captura personal-comisiones | **Comisiones**: las reglas y las liquidaciones.}}

Dos bloques: **reglas** y **liquidaciones**.

:::pasos
1. **Agregar una regla**: sobre qué aplica —una línea, un servicio, un producto—, a quién y
   cuánto.
2. Cuando termina el período, **Calcular un período**.
3. Revise la liquidación y **apruébela**.
:::

:::importante
**Sin reglas no se calcula ninguna comisión**, y la pantalla lo dice así en vez de mostrar una
tabla en cero. Son dos situaciones distintas: «no hay reglas» y «la regla dio cero».
:::

:::importante
**Una comisión aprobada es costo directo.** Entra en el [[margen]] de esa línea, así que aparece
en [Resultados y rentabilidad](cap:resultados) y cambia qué parece rentable. No es un gasto
general.
:::

## Qué pasa en otras pantallas

| Lo que hace acá | Lo que pasa en otro lado |
|---|---|
| Invita a alguien | Le llega el correo; el cupo queda reservado desde ya |
| Le da el rol **médico** | Aparece en la [agenda](cap:agenda) y puede firmar atenciones |
| Le carga la **colegiatura** | Recién entonces puede [recetar](cap:receta) |
| Le asigna **agentes de IA** | Los ve en su [área de trabajo](cap:caso-ia) |
| **Desactiva** a alguien | Deja de entrar y libera el cupo; lo que hizo se conserva |
| Aprueba una **comisión** | Entra como costo directo en el margen de esa línea |
| Carga un **turno** | Queda en las horas para el contador |

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Las casillas que no se pueden tocar son parte del producto» | Intentó cambiar un permiso estructural | No es un error: esa casilla no se cambia |
| No quedan **cupos de médicos** | Los contratados están ocupados, contando invitaciones pendientes | Desactive a alguien que ya no está, o amplíe el plan |
| La persona no puede recetar | Le falta la **colegiatura** | Cárguela en su ficha |
| «No hay reglas. Sin reglas no se calcula ninguna comisión» | No hay ninguna regla cargada | **Agregar una regla** |
| «Todavía no hay liquidaciones» | Nadie calculó un período | **Calcular un período** |
| «No hay credenciales cargadas» | Nadie cargó documentos | No es un error |
| Un médico no ve sus agentes | No tiene ninguno asignado | **Agentes de IA**, en su fila |

## Preguntas frecuentes

**¿Puedo crear un usuario con una contraseña y dársela?**
No, y es a propósito: se invita, y **cada quien elige su contraseña**.

**Una persona es administradora y médica.**
Es normal: los roles se suman y ve lo de los dos.

**Se fue alguien. ¿La borro?**
**Desactívela.** Lo que hizo tiene que seguir con su nombre.

**Mandé una invitación y la persona no la recibió.**
Revise el correo escrito y la carpeta de no deseados. La invitación sigue pendiente y sigue
ocupando cupo hasta que se acepte o se cancele.

**¿Puedo darle a recepción permiso para firmar el expediente?**
No. Esa casilla es parte del producto.

**¿Las comisiones se pagan solas?**
No. El sistema las calcula y las deja aprobadas; el pago es afuera.

**¿El sistema lleva la planilla?**
No. Saca **horas para el contador**.

:::sedes
Cada persona tiene **las sedes en las que trabaja**, y en el selector solo ve esas. Los roles de
cadena llevan además el permiso de **ver todas las sedes**. Los turnos y las comisiones se cargan
por sede. Ver [Varias sucursales](cap:sucursales).
:::

## Relacionado

- [Puesta en marcha](cap:puesta-en-marcha#3-el-personal-y-sus-roles)
- [Configuración de la clínica](cap:configuracion?)
- [Cumplimiento y auditoría](cap:cumplimiento?)
- [Qué es Vetline Clinic y cómo entrar](cap:entrar)
- [Resultados y rentabilidad](cap:resultados)
- [Agenda y citas](cap:agenda)
