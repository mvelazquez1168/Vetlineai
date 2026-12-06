# Medicamentos controlados: el libro, los frascos y los arqueos

## Para qué sirve

Llevar el **libro de control** de los psicotrópicos y estupefacientes de la clínica: qué entró, qué
se le puso a cada paciente, qué se entregó, qué se desechó y cuánto queda. El libro se escribe
**solo**, con cada movimiento del inventario, y no se puede editar ni borrar.

**Vetline NO reemplaza el formulario oficial.** En Costa Rica, el formulario de la Junta de
Vigilancia de Drogas lo sigue llenando la clínica; lo que Vetline guarda es su **número**, para
poder cruzarlo con el libro.

**La lista de sustancias que viene de fábrica no está verificada** con la autoridad ni con el
Colegio. Antes de usarla, alguien de la clínica tiene que confirmarla contra la norma vigente. La
pantalla lo dice y deja marcar cuáles ya se revisaron.

## Cuándo se usa

- **Al recibir** un controlado del proveedor: lote, vencimiento, cantidad y el número de la factura.
- **Al administrarlo** en una atención: la dosis, de qué frasco salió y quién la puso.
- **Al entregarlo** al cliente en caja o farmacia: el número del formulario oficial.
- **Al desechar** un sobrante: delante de un testigo.
- **Cada tanto, para arquear**: contar el armario y compararlo con el libro. Por omisión, cada 30
  días.

## Quién puede usarla

Nueve permisos, porque son nueve cosas distintas: **recibir**, **prescribir**, **administrar**,
**entregar**, **ser testigo**, **arquear**, **ver el libro**, **ajustar** y **configurar**. Se
reparten en Administración › Personal.

**Prescribir y administrar exigen número de colegiado.** No es lo mismo que el permiso: el permiso
lo da la clínica y la colegiatura la da el Colegio. Quien no sea médico colegiado no puede firmar
una administración, aunque tenga el permiso.

## Preparar el armario, una vez

En **Inventario › Medicamentos controlados › Sustancias y resguardo**:

1. revisar la lista de sustancias y marcar las que la clínica maneja —y las que no, para que no
   aparezcan en los selectores—;
2. **agregar, editar y verificar** sustancias (ver abajo);
3. elegir la **bodega de resguardo** (el armario bajo llave) y el **responsable**;
4. decidir **cada cuántos días se arquea** y **cuántos días sirve un frasco abierto** (28 por
   omisión);
5. dejar marcado si el país exige el **formulario oficial** (en Costa Rica, sí).

### La lista de sustancias: agregar, editar y verificar

Las tres acciones son de quien tiene el permiso **«Configurar controlados»**. Quien no lo tiene ve
la lista pero no los botones.

**La lista de fábrica no la verificó nadie.** Las diez sustancias que trae Costa Rica salen de la
literatura veterinaria, no de la Junta de Vigilancia de Drogas ni del Colegio. Por eso nacen con la
etiqueta **Sin verificar**, y la pantalla lo dice arriba, antes de la lista.

**Verificar** es la clínica diciendo «yo revisé esta sustancia». Pide **contra qué norma o
documento** —«Reglamento 37111-S, Lista II», «oficio de la Junta del 12/11/2026»— y guarda **quién**
la verificó y **cuándo**. Sin ese dato no se puede marcar: una casilla sin un documento detrás no
sirve para nada el día que alguien pregunte.

La verificación es **de su clínica**. Si Medicavet verifica «Ketamina», ninguna otra clínica del
país hereda ese trabajo, y al revés: nadie puede marcar como verificada la lista de su clínica
desde afuera. Se puede quitar («Quitar la verificación») y se puede actualizar si se revisó de nuevo
contra otra norma —queda la fecha y el nombre de la última revisión—.

**Agregar sustancia** es para un principio activo controlado que la lista del país no trae. Pide el
**principio activo**, la **clase** (psicotrópico o estupefaciente), la **lista o anexo** de la norma
y **notas**; el **máximo por receta** es opcional. La sustancia nueva nace **Sin verificar**, igual
que las de fábrica: agregarla no la verifica.

**Editar** aparece solo en las sustancias **de la clínica**. Las de la lista del país no se editan
—su nombre y su clase son de la norma, no de la clínica—; de ellas solo se elige si se manejan o no.
Si hace falta una variante propia, **Duplicar** abre el formulario con sus datos y crea una de la
clínica, que sí se puede cambiar.

Una sustancia **no se borra**: se deja de manejar. Y si algún producto del catálogo la tiene
asignada, el sistema no deja desactivarla hasta que se le quite a esos productos: el libro de
control no puede quedar apuntando a una sustancia que ya no existe.

Y en la ficha de cada producto del inventario, en **Medicamento controlado**: elegir su
**sustancia**, la **unidad del libro** (mg) y **cuánta sustancia hay por unidad base**. Un frasco de
ketamina al 5 % son **50 mg por mL**. Desde que tiene sustancia, el producto queda marcado como
controlado en todo el sistema.

## Paso a paso: una jornada con un frasco de ketamina

El ejemplo es un frasco de **10 mL a 50 mg/mL**, o sea **500 mg**.

1. **Entra el frasco.** Inventario › Movimientos › Compra, con su lote, su vencimiento y el número
   de factura. El libro anota **+500 mg** y queda con saldo 500.
2. **Se abre el frasco** al ir a usarlo. El libro **no** cambia: la ketamina sigue en la clínica,
   solo que el vidrio está destapado. Aparece en **Frascos abiertos** con sus 500 mg y la fecha
   hasta la que sirve.
3. **Tres pacientes, tres dosis**: 72 mg, 60 mg y 84 mg. Cada una descuenta del frasco y del libro,
   y queda en la línea de tiempo del paciente. Al frasco le quedan **284 mg**; el libro dice lo
   mismo.
4. **Se termina la jornada** y el sobrante se desecha. **Cerrar el frasco** deja una solicitud de
   desecho; **otra persona** con el permiso de testigo la confirma desde su propia sesión. Hasta
   que alguien la confirme, esos 284 mg **siguen contando en el libro**: mientras nadie vio tirarlos,
   la sustancia está.
5. Con el testigo confirmado, el libro anota **−284 mg** y queda en **cero**. 216 administrados + 284
   desechados = los 500 que entraron.

## El arqueo

En **Arqueos**, **Empezar un arqueo**: el sistema arma una línea por producto, por lote y por frasco
abierto, con lo que dice el libro. Se cuenta el armario y se escribe lo contado.

- **No se puede cerrar a medias**: todas las líneas tienen que estar contadas.
- **Cada diferencia necesita su justificación escrita.**
- **Hace falta un testigo**, distinto de quien contó.
- Al cerrar, cada diferencia escribe un **asiento de ajuste** en el libro con esa justificación, y
  **la dirección recibe un aviso** el mismo día.

El asiento de arqueo **no mueve el saldo** —deja constancia de lo que se contó—; lo que lo mueve es
el ajuste. Así el libro cuenta la historia completa: «el 5 de diciembre se contaron 430 mg, el libro
decía 450, se ajustaron −20 porque se derramó al cargar la jeringa».

## Qué NO hace

- **No reemplaza el formulario oficial** ni se comunica con ninguna autoridad.
- **No da por válida la lista de sustancias** hasta que la clínica la verifique.
- **No deja editar ni borrar el libro.** Una corrección se escribe como un asiento de ajuste, con su
  motivo y su responsable. El libro lleva una cadena de huellas: si alguien cambiara un asiento por
  fuera del sistema, la pantalla deja de decir «Libro íntegro» y señala cuál.
- **No deja que el saldo quede negativo.** Sacar más de lo que hay se rechaza en la base de datos,
  no en la pantalla.
- **No deja cerrar una atención** con un controlado sin dosis o sin el frasco del que salió: un
  asiento sin lote no se puede arquear contra el armario.

## Qué pasa después

- Cada administración y cada entrega quedan en la **línea de tiempo del paciente**.
- El **libro** se puede filtrar por fechas, tipo de movimiento y producto, y **descargar en PDF y en
  Excel** con el formato de la plantilla del país. **La plantilla de Costa Rica está sin validar con
  la autoridad**, y el documento lo dice impreso.
- En **Por entregar** se ve lo recetado y no entregado: o el cliente se fue sin su medicina, o la
  entrega se hizo y no se anotó.
- Las **alertas** avisan de: arqueo atrasado, diferencia en el último arqueo, frasco abierto pasado
  de plazo, desecho sin testigo, lote por vencer con saldo, y consumo de una persona muy por encima
  del promedio de la clínica —con el detalle de los asientos que lo explican, no solo el número—.

## Preguntas frecuentes y errores comunes

**«No me deja recetar la ketamina.»** Falta el número del formulario oficial, o quien receta no
tiene colegiatura cargada, o la cantidad pasa el máximo por receta de esa sustancia.

**«El libro dice 284 mg y el frasco está vacío.»** Falta confirmar el desecho del sobrante: está en
Frascos abiertos como *desecho sin testigo*. Lo confirma otra persona.

**«Puse mal una dosis.»** El libro no se edita: se escribe un **ajuste** con su motivo, desde el
arqueo. Queda la dosis equivocada y su corrección, que es como funciona un libro.

**«¿Por qué el frasco no suma al libro cuando lo abro?»** Porque abrirlo no mueve sustancia. Si
sumara al abrir y restara al administrar, cada frasco se contaría dos veces.

**«Soy el único médico colegiado.»** Entonces no hay quién atestigüe: el desecho queda pendiente y
el arqueo no se puede cerrar. Es a propósito —el testigo es el control— y se resuelve cargando la
colegiatura de otro médico.

**«¿Qué pasa con el reporte para la autoridad?»** El formato está armado con las columnas del libro
y **nadie lo comparó** con el que pide hoy la Junta de Vigilancia de Drogas. Hay que validarlo antes
de presentarlo; el PDF lo advierte.

## Glosario

- **Sustancia controlada** — el principio activo que la norma controla (ketamina, diazepam). Un
  producto del inventario es controlado cuando tiene una asignada.
- **Unidad del libro** — mg o mL: la unidad en la que la autoridad cuenta. Puede no ser la del
  inventario, y entonces **cuánta sustancia hay por unidad base** convierte entre las dos.
- **Frasco abierto** — un multidosis destapado, con su resto y su fecha límite. Dos frascos del
  mismo lote pueden estar abiertos a la vez, cada uno con lo suyo.
- **Asiento** — una línea del libro: entrada, administración, entrega, desecho, ajuste o arqueo.
- **Saldo** — cuánta sustancia hay según el libro, por producto y lote. Lo calcula la base de datos.
- **Libro íntegro** — cada asiento encadena con el anterior: nadie lo editó ni le quitó una línea.
- **Testigo** — la segunda persona que vio un desecho o un conteo. Nunca puede ser quien lo hizo.
- **Formulario oficial** — el documento de la autoridad. Vetline guarda su número; el formulario lo
  llena la clínica.
