# El catálogo de reportes

## Para qué sirve

Encontrar el reporte que contesta la pregunta que uno tiene, sin saber de antemano en qué pantalla
vive. Los reportes del sistema están repartidos entre Finanzas, Inventario, CRM y la caja —cada uno
al lado de los datos que usa— y eso es correcto, pero deja a la clínica sin un lugar donde mirar
«¿qué reportes tengo?».

El catálogo es ese lugar: una lista agrupada por área, con un buscador que también busca **por lo
que el reporte contesta**, no solo por su nombre.

Además, cuatro reportes se escriben acá y en ningún otro lado:

- **Ventas por período** — total, cantidad de cuentas y ticket promedio, por día, semana o mes.
- **Vacunas y desparasitaciones aplicadas** — qué se aplicó en el período, a quién y quién lo
  registró.
- **Preventivos vencidos y por vencer** — a quién hay que llamar, con el teléfono al lado.
- **Clientes que no regresan** — los que venían y dejaron de venir.

## Cuándo se usa

Cuando hay que contestar algo con números y no se sabe de dónde salen. También al cierre del mes,
para bajar los mismos cuadros en Excel o PDF.

## Quién puede usarlo

Cualquiera de la clínica. **Cada reporte aparece solo si la persona tiene el permiso de ese
reporte**: quien no puede ver plata no ve los de ventas, y quien no tiene el módulo de inventario
habilitado no ve los de existencias. El catálogo no muestra puertas cerradas.

## Paso a paso

1. **Reportes** (menú de Administración). Abre en la pestaña **Catálogo**.
2. Lea los grupos: **Ventas**, **Clínica**, **Clientes**, **Inventario** y **Finanzas**.
3. O escriba en **Buscar un reporte**. Sirve escribir lo que uno quiere saber: *llamar*, *margen*,
   *por cobrar*, *tiquete*.
4. La estrella ☆ al lado de cada reporte lo **fija arriba**. Es por persona: lo que usted marca no
   le aparece a nadie más.
5. Clic en el nombre abre el reporte.

### En esos cuatro reportes

1. Elija el **período** con los atajos de arriba —Hoy, 7 días, Mes, Trimestre, Año— o
   **Personalizado**.
2. En *Ventas por período*, elija **Agrupar por** día, semana o mes.
3. En *Vacunas y desparasitaciones aplicadas*, elija el **Tipo**: todo, solo vacunas o solo
   desparasitaciones.
4. Las tarjetas de arriba son los **totales del período entero**. Léalas antes de la tabla.
5. **Exportar** baja el mismo cuadro en Excel o en PDF, con el período y los totales adentro.

## Lo que hay que tener en cuenta

**El ticket promedio no es el promedio de la columna.** Se calcula dividiendo el total del período
entre sus cuentas. Si uno promedia los promedios diarios da otro número, y el equivocado es ese:
un día con una sola cuenta grande pesaría igual que un día con veinte.

**Una venta anulada no entra** en Ventas por período. Ni la cuenta anulada, ni el cargo anulado.

**El día es el de la clínica, no el del servidor.** Una venta de las 7 de la noche del lunes
aparece el lunes.

**«Aplicadas» y «vencidas» son dos preguntas distintas.** *Aplicadas* cuenta **todas** las
aplicaciones del período: si a un paciente se le pusieron dos refuerzos en noviembre, son dos.
*Vencidos y por vencer* mira **la última de cada serie** —lo que el paciente debe hoy— así que ese
mismo paciente aparece una sola vez. Por eso los dos números nunca coinciden, y está bien.

**Preventivos vencidos y por vencer no usa el período.** Es la foto de hoy: lo vencido más lo que
toca en los próximos 60 días. El selector de fechas no aparece a propósito. *Clientes que no
regresan* tampoco lo usa, por lo mismo.

### Quién es «un cliente que no regresa»

Las tres condiciones se cumplen todas, no una:

1. **Tiene al menos una mascota activa.** Ni fallecida ni dada de baja. Un cliente cuyo único perro
   murió no es un cliente perdido: es un cliente que no tiene a quién traer, y llamarlo para que
   vuelva es la llamada que no hay que hacer.
2. **Tiene dos o más visitas en su historia.** Con una sola no se puede decir que dejó de venir:
   nunca fue un cliente habitual. Si entraran, la lista sería el fichero completo.
3. **No tiene ninguna visita en los últimos 12 meses.** Los meses se cambian en **Administración ›
   Políticas de la clínica** → *Meses sin volver para considerar que un cliente no regresa*. Doce
   es lo que viene puesto; una clínica de especialidad probablemente quiera más.

**Cuenta como visita cualquier atención cerrada o cualquier compra**, y las dos del mismo día
cuentan una vez. **No cuentan las citas**: una cita es una intención —se agenda, se cancela, no se
presenta— y contarlas haría «volver» a alguien que no vino. Una venta anulada tampoco cuenta.

Si cambia los meses en Políticas, el reporte lo dice en su propia nota: el número que lee en
pantalla es el de su clínica, no uno fijo.

**Un número negativo en «Días» son los días que lleva vencido.** −40 es «hace cuarenta días que
tocaba».

**Un paciente dado de baja no aparece** en los preventivos pendientes, en ninguno de los cuatro
estados de baja. Es la misma definición que usan los recordatorios por correo y *Por recuperar* del
CRM: una sola, para que las tres listas no se contradigan.

## Si algo no sale

**El catálogo no me muestra un reporte que yo sé que existe.**
Es el permiso o el módulo. Un reporte de ventas necesita *Ver la caja y sus movimientos*; uno de
facturación necesita el módulo habilitado. Pídaselo a quien administra la clínica.

**El reporte abre vacío.**
Pruebe con un rango más amplio y quite el filtro de tipo. Si cargó mal —no es lo mismo que estar
vacío— la pantalla lo dice con un aviso rojo.

**El archivo que bajé no coincide con lo que veo.**
No debería: el archivo se arma con la misma consulta que la pantalla. Si pasa, es un defecto;
anótelo con el nombre del reporte y el período.

**«Clientes que no regresan» me trae muy pocos, o ninguno.**
Es lo esperable en una clínica joven: hace falta que alguien tenga **dos** visitas y que la última
sea de hace más de un año. Si la clínica lleva menos de un año trabajando con el sistema, la lista
va a estar casi vacía hasta que el historial importado alcance esa antigüedad.

**Busco «vacunas» y no me aparece el reporte de certificados.**
El buscador cubre los reportes. Los certificados se emiten desde la ficha del paciente, no son un
reporte.

**Marqué una estrella y en otra computadora no está.**
Los favoritos se guardan en el navegador de cada persona, igual que los recientes del menú.
