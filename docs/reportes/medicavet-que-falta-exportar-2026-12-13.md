# Qué exportar de Digital Vet, y por qué — 13 de diciembre, 23:40

Medido contra producción esta noche, solo lectura. **Nada se tocó todavía.**

## Lo primero: Nina no es un caso de HISTORICO

Y esto cambia el diagnóstico entero, así que va antes que nada:

| Lo medido en Vetline | Resultado |
|---|---|
| Sara Carvajal Batres, Id 2851, cédula 109730292 | **SÍ está**, con esos dos datos exactos |
| Mascotas de Sara hoy | **una**: Lulu, expediente 2163 |
| Nina, expediente 2174 | **no está** |
| Expediente más alto importado | **2169** |

**Nina (2174) está por encima del expediente más alto que llegó (2169).** No la dejó afuera un
filtro de compañía —Sara, que es de HISTORICO, entró perfectamente— sino que **el archivo de
mascotas que se usó para migrar no la contenía**: se exportó antes de que ella ingresara, el
02/12/2026.

Hay una fecha de corte, pero no está en nuestro código: **está en el archivo**. Revisé el
importador y no filtra por compañía ni por fecha en ninguna parte.

## El conteo por causa, hasta donde la fuente lo permite

| Causa | Cuántos | Cómo lo sé |
|---|---|---|
| Consultas sin vincular a su paciente | **0** | 4 671 atenciones importadas, 0 sin paciente. Las 857 ya se resolvieron |
| Mascotas sin propietario (ficha de paso) | **0** | La cola se limpió el 3 de diciembre |
| Mascotas por encima del corte | **al menos 1** (Nina) | El máximo importado es 2169; Nina es 2174 |
| Huecos en el rango de expedientes 1–2169 | **878** | **No concluyo que falten 878 mascotas** |
| Huecos en el rango de clientes 1–4157 | **1 218** | **Tampoco concluyo que falten 1 218 clientes** |

Los dos últimos números **no son faltantes**: un hueco en la numeración puede ser un registro que
Digital Vet borró o un código que nunca se usó. Decir «faltan 878 mascotas» sería inventar. **Para
convertir esos huecos en un número real hace falta la lista de Digital Vet**, y por eso el punto
siguiente.

## Los campos de la ficha: qué llegó y qué no

Sobre las **1 308** mascotas importadas:

| Campo de «Datos de Mascota» | Campo en Vetline | Vacías |
|---|---|---|
| Sexo | `sexo` | **782** de 1 308 |
| Fecha de nacimiento | `fecha_nacimiento` | **782** |
| Raza | `raza` | **782** |
| Manto (color) | `color` | **782** |
| Especie | `especie` | 0 (todas, aunque 1 308 cayeron en «otro» o deducidas) |
| Estado | `estado` | 0 — llegaron 63 fallecidas, 5 baja_otro, 2 transferido |
| **Microchip** | `microchip` | **1 308 — ninguna** |
| **Pelaje** | `pelaje` | **1 308 — ninguna** |
| **Carácter** | `caracter` | **1 308 — ninguna** |
| **Hábitat** | `habitat` | **1 308 — ninguna** |
| **Partos** | `partos` | **1 308 — ninguna** |
| **Alimentación** | `alimentacion_detalle`, `tipo_dieta` | **1 308 — ninguna** |
| **Castrado** | `estado_reproductivo` | 1 307 en «desconocido» — **es el valor por omisión, no un dato** |
| **Pedigrí** | `pedigri`, `pedigri_registro` | 1 308 en `false` — **es el valor por omisión, no un dato** |
| Alergias / características especiales | `alergias` | **1 308 — ninguna** |
| Altura (tamaño) | **no existe en Vetline** | — |
| Fecha de ingreso | **no existe en Vetline** | — |
| Motivo de baja | `baja_motivo` | 2 de 70 dadas de baja lo tienen |
| Patologías permanentes | lista de problemas del expediente | sin medir |
| Tratamientos permanentes | medicación activa del expediente | sin medir |

**Dos lecturas que importan:**

1. Los **782** sin sexo/nacimiento/raza/color son el mismo grupo: el archivo traía esas columnas
   solo para 526 mascotas.
2. Los **1 308 de 1 308** vacíos no son un problema del archivo: **el importador nunca lee esas
   columnas.** Lee ocho de las veintiuna de la pestaña. Eso lo arreglo yo, no hace falta
   exportación nueva para saberlo — pero sí para llenarlas.

**Y lo crítico para el lunes:** Vetline tiene 63 mascotas fallecidas. Digital Vet puede tener más
—su estado incluye *vendido*, *extraviado* y *exportado*, que acá no tienen equivalente directo—.
**No puedo saber cuántas fallecidas faltan sin la lista.** Una mascota muerta que reciba un
recordatorio de vacuna el lunes es el peor error posible de este arranque, así que este punto no se
resuelve adivinando.

---

# LO QUE NECESITO QUE BAJES

Dos archivos, de **las dos compañías** (código 1 «VEL ALFA S.A HISTORICO» y código 2 «VEL ALFA
S.A»), **sin filtro de fecha**, en `datos-locales/digitalvet/`.

## 1. `mascotas.xls` — la pestaña «Datos de Mascota», con TODAS sus columnas

Lo que de verdad hace falta y hoy no tengo:

- **Código de mascota** (el 2174 de Nina) — es la clave de emparejamiento
- **Id del cliente dueño** (el 2851 de Sara) — hoy el archivo viejo traía solo el **nombre**
  escrito a mano, y por eso el importador une por nombre. Con el Id, el emparejamiento deja de
  adivinar
- **Compañía** (1 o 2)
- Nombre, especie, raza, sexo, fecha de nacimiento, **fecha de ingreso**
- **Estado** (activo / fallecido / vendido / extraviado / exportado) y **motivo de baja**
- Altura (tamaño), manto (color), **castrado**, **pelaje**, **carácter**, **hábitat**,
  **pedigrí**, **microchip**, **alimentación**, **partos**
- **Características especiales**, **patologías permanentes**, **tratamientos permanentes**

## 2. `clientes.xls` — la lista de clientes, con TODAS sus columnas

- **Id de cliente**, **cédula**, **compañía** (1 o 2)
- Nombre, teléfonos, correo, dirección
- Fecha de ingreso y estado, si los tiene

## Lo que NO hace falta

El archivo de consultas que ya tengo
(`medicavet-consultas-digitalvet-2026-12-10.xls`, 5 528 filas) **no sirve para esto**: sus columnas
son `Id, Cliente, Mascota, Fecha` y texto clínico. `Cliente` y `Mascota` son **nombres, no
códigos**, y no hay columna de compañía. Por eso no puedo emparejar por Id ni separar por compañía
con lo que hay.

Si al exportar las consultas se puede agregar **el código de mascota**, mejor —cerraría el
vínculo sin heurística—, pero no es bloqueante: hoy 0 atenciones quedaron sin paciente.

---

## Mientras tanto, lo que avanzo sin esperar

No me quedo esperando los archivos:

1. **Extender el importador** para que lea las trece columnas que hoy ignora, con la regla de no
   pisar lo editado y de mandar a notas con etiqueta «Digital Vet» lo que no tiene campo (carácter,
   hábitat, alimentación).
2. **El peso como último peso registrado**, leído de las consultas que ya tengo.
3. **Dos campos que Vetline no tiene** —altura (tamaño) y fecha de ingreso—: antes de crearlos,
   decime si los querés como campo o van a notas. Crear un campo que nada lee es exactamente lo que
   no hay que hacer.
4. **La lista para Fiorela** de lo ambiguo, en vez de adivinar.

Los puntos 1 y 2 se pueden construir y probar en local esta noche aunque los archivos lleguen
mañana. La **carga** espera a los archivos.
