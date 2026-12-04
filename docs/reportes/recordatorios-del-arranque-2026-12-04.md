# 1 571 correos el primer día, o 50 — 4 de diciembre de 2026

Ejecuta el pedido de dejar los recordatorios listos para el arranque del 16: tope de antigüedad,
resumen por dueño, primer contacto, tandas y enlace de baja. **Los correos siguen apagados.**

Rama `integracion/2026-11-28`. Migración **235**.

---

## 1. El número que había que arreglar

Con la definición única de «vencido» ya aplicada (migración 234), Medicavet tiene **1 644
preventivos pendientes**. El job mandaba **un correo por preventivo**:

| | |
|---|---|
| Preventivos pendientes | 1 644 |
| **Correos el primer día** | **1 571** |
| Dueños que los recibirían | 429 |
| Correos por persona | **3,7** |

Mil quinientos correos desde un dominio nuevo, el mismo día, a cientos de personas que nunca
recibieron nada de Vetline, varios de ellos sobre vacunas de 2024. El resultado previsible es la
carpeta de no deseados y el teléfono de la clínica sonando.

---

## 2. Lo que cambia, y los números de Medicavet

### El tope de antigüedad: 18 meses

Un preventivo cuya fecha venció hace más de 18 meses **no genera correo**. No es una vacuna
atrasada: es un cliente que se fue, y escribirle «su perro debe la rabia» año y medio después no
es un recordatorio.

Esos clientes no desaparecen: pasan a **CRM › Por recuperar**, una lista con teléfono y última
visita, para llamar.

### Un correo por dueño

«Luna debe la vacuna múltiple y Rocky la rabia» es un correo, no dos. La tabla
`notificacion_preventivos` guarda qué aplicaciones entraron en cada resumen, así que el detalle no
se pierde.

### Tandas por día: 50 dueños

Y **el orden es por la fecha más cercana a hoy**, no por antigüedad: la vacuna que vence mañana no
puede esperar cinco días detrás del atraso de hace un año. Es lo contrario del reflejo —«primero
lo más urgente»— y es la decisión de diseño que más importa de las cuatro.

### Los números medidos en producción

Leídos de la base de producción el 3 de diciembre, en solo lectura:

| | Antes | Después |
|---|---|---|
| Preventivos que entran en el aviso | 1 644 | **560** |
| Dueños a los que se les escribe | 429 | **207** |
| **Correos el primer día** | **1 571** | **50** |
| Días para completar la primera ronda | 1 | **5** |
| Mascotas involucradas | — | 227 |
| **Clientes que pasan a «Por recuperar»** | — | **234** |
| Preventivos que ya no generan correo (y sí llamada) | — | 756 |
| Dueños sin correo ni teléfono, que no gastan lugar en la tanda | — | 3 |

**De 1 571 a 50 el primer día**, y la primera ronda completa en cinco días en vez de una avalancha.
Los 234 clientes que salen del correo automático son la cartera vieja: ahí la respuesta es una
llamada, y el sistema ahora dice quiénes son.

---

## 3. El enlace de baja, que no existía

**Ningún correo del sistema tenía enlace de baja.** Se buscó en todo el repositorio antes de
escribir nada: `crm_palabras_baja` es para cuando el cliente escribe «baja» por WhatsApp, y para el
correo no había absolutamente nada.

Era aceptable mientras los destinatarios eran clientes que habían estado en la clínica esa semana.
Deja de serlo el 16, cuando se le escribe a cientos de personas cuyos datos vinieron de una
migración.

Lo construido:

- **Página pública por token** (`/r/avisos/<token>`), sin sesión, con la marca de la clínica, sobre
  la infraestructura de páginas públicas que ya existía.
- **La baja no la hace el GET, la hace un botón.** Los clientes de correo y los antivirus
  corporativos abren los enlaces por su cuenta para revisarlos; una baja en el GET habría dado de
  baja a media lista sin que nadie hiciera clic, y el síntoma habría sido «dejaron de llegar los
  recordatorios» sin ninguna pista.
- **Se puede deshacer desde el mismo enlace**, y por eso ese token —a diferencia de los otros
  cuatro— no es de un solo uso y vive 400 días.
- **La lista de qué correos lo llevan está declarada en un solo lugar** (`LLEVA_ENLACE_DE_BAJA`), y
  `construirCorreo` **se niega a armar** un recordatorio sin enlace. No avisa: falla.

La regla de esa lista: entra lo que la clínica manda porque quiere acordarse del cliente. **No
entra** lo que el cliente está esperando —su factura, su receta, su resultado, su certificado, el
saldo que debe—. De eso no se puede dar de baja a nadie, y ofrecerlo sería mentirle. Tampoco la
condolencia: un «dejar de recibir avisos» abajo de un mensaje de condolencia es la clase de detalle
que una clínica no se perdona.

---

## 4. El primer contacto

`propietarios.primer_aviso_en` distingue el primer correo de los siguientes: la primera vez, el
mensaje empieza presentando que la clínica cambió de sistema; después, no.

Se marca **solo si el correo salió de verdad**. Un envío fallido no gastó el primer contacto: el
siguiente tiene que seguir presentando el sistema, porque el cliente todavía no recibió nada.

En Medicavet hoy, **2 940 clientes** no tienen ni una notificación enviada: para todos ellos el
primer recordatorio será un primer contacto.

---

## 5. Dos defectos que esto cerró

### El que casi quedó adentro: la ronda que no terminaba

El antirrepetido del job era **por aplicación, 7 días**. Con tandas, eso no funciona: los dueños de
la tanda del día 1 vuelven a ser elegibles el día 8 —con la cola todavía a medias— y **vuelven a
entrar adelante**, porque son los que menos atrasados están y el orden los pone primero. La cola
habría girado sobre los mismos cincuenta sin llegar nunca al final.

El antirrepetido es ahora **por dueño, 30 días**, configurable. El verificador lo mira: después de
una tanda, los de ayer no vuelven a la cola y queda el que falta.

### El que encontró el verificador: la baja que cambiaba de canal

La primera versión de la baja negaba **solo el correo**. Pero `puedeEnviar` recorre los canales
empezando por WhatsApp: el mismo aviso **salía igual, por WhatsApp**. Quien aprieta «dejar de
recibir estos avisos» no está pidiendo cambiar de canal.

Ahora niega los dos canales y las dos finalidades. Y al reactivar devuelve **solo la salud**: las
promociones eran opt-in, y después de un «no» explícito volver a habilitarlas sería inventar un sí
que el cliente no dio.

---

## 6. Dónde se cambia cada cosa

**Administración › Políticas**, sección nueva **Recordatorios a los clientes**:

| Política | Por omisión | Mínimo–máximo |
|---|---|---|
| Hasta cuándo se recuerda un preventivo atrasado | 18 meses | 1–120 |
| Cuántos dueños reciben recordatorios por día | 50 | 1–2000 |
| Días mínimos entre dos recordatorios al mismo dueño | 30 | 7–365 |

Los tres llevan mínimo porque los tres tienen un valor que rompe algo sin decirlo: 0 meses apagaría
todos los recordatorios en silencio, y 10 000 dueños por día es no tener tandas.

Módulo propio (`recordatorios`) y no `crm`: estos avisos son de salud, salen encendidos y no tienen
tope mensual. Mezclarlos habría hecho que «cada cuánto le escribimos a un cliente por su vacuna» se
busque en la pantalla de marketing.

---

## 7. Verificación

**`verificar_recordatorios_arranque.ts`**, nuevo, **42 aserciones**, enganchado a
`antes-del-despliegue`. Arma cinco dueños, cada uno con su caso: Ana con una vacuna que vence
mañana, Bruno con dos mascotas y tres pendientes, Carla con todo vencido hace dos años, Diego con
uno viejo y uno reciente, Elena sin ningún dato de contacto.

Las que importan:

- Ana va **primera**: la fecha más cercana a hoy manda.
- Bruno aparece **una vez** con sus dos mascotas y sus tres pendientes; salen **dos notificaciones
  y no cinco**, con las cuatro aplicaciones registradas en el detalle.
- Carla **no** entra; con el tope en 36 meses **sí** —el valor manda, no una constante del código—.
- Después de una tanda, los de ayer **no vuelven a la cola**: la ronda avanza.
- `construirCorreo` **lanza** sin enlace de baja (visto fallar).
- Después de la baja, el aviso **no sale por ningún canal** — la aserción que encontró el defecto
  del WhatsApp.
- El **GET** de la página pública no llama a la función que da de baja; el POST sí.
- El job **ya no emite** `vacunacion_proxima` ni `desparasitacion_proxima`.
- Diego **no** está en «Por recuperar»: recibe correo, así que no se lo llama Y se le escribe.
- La clínica **vecina no ve nada** de esto.

**Cadena completa** `antes-del-despliegue`, sin `--transpile-only`, y `npm run build` del frontend.

### Lo que NO se verificó

**No hubo prueba en navegador.** La pestaña «Por recuperar» y la página de baja se comprobaron por
API, por base y por verificador; nadie las abrió. Conviene abrir la página de baja con un enlace
real antes del 16 y mirar que se vea bien en el teléfono.

**Ningún correo salió.** `CORREOS_APAGADOS` sigue puesto y Medicavet sigue con la marca de migración
en curso; los números de arriba son de la cola, no de envíos.

---

## 8. Preguntas pendientes

1. **¿50 dueños por día está bien para el arranque?** Con 207 en cola son 5 días: la primera ronda
   termina el 21 si los envíos se encienden el 16. Subirlo a 100 la termina en 3 días; bajarlo a 25
   la estira a 9. Es una decisión de cuánta respuesta puede atender la clínica por teléfono.

2. **¿18 meses es el corte correcto?** Con 18, 234 clientes pasan a «Por recuperar». Con 12 serían
   más y con 24 menos. El dato para decidirlo está en la pantalla: la lista muestra la última visita
   de cada uno.

3. **Nadie en Medicavet tiene consentimiento registrado.** Sigue igual que el 3 de diciembre:
   `crm_consentimientos` está vacía y el código trata la ausencia como otorgado cuando la finalidad
   es salud —decisión deliberada y escrita—. Es defendible para un recordatorio clínico, y ahora
   todos esos correos llevan enlace de baja, que es la otra mitad de lo que hacía falta. Pero el
   primer día se les escribe a 50 personas que nunca dijeron sí: conviene que eso sea una decisión
   tuya.

4. **El resumen puede salir por WhatsApp.** El canal lo resuelve `puedeEnviar` según la preferencia
   del cliente, y el proveedor de WhatsApp sigue **simulado**. Hoy no cambia nada —nadie tiene
   preferencia cargada—, pero cuando el canal se active el mismo resumen va a salir por ahí.
