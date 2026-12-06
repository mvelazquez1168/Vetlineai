---
id: documentos
titulo: Imágenes y documentos
icono: recibidos
resumen: Radiografías, fotos y archivos del paciente, con su tipo y su fecha.
bajada: Dónde se guarda todo lo que no es texto: radiografías, ecografías, fotos clínicas, informes de afuera y el historial que trajo el cliente.
origen: sistema
modulo: expediente
---

## Para qué sirve

Es el archivo del paciente: todo lo que no es texto. Una radiografía, la foto de una herida antes y
después, el informe que el cliente trajo de otra clínica, el historial en papel que se escaneó
cuando la clínica migró.

Cada archivo se guarda **con su tipo y su fecha**, y por eso después se encuentra.

**Quién lo usa.** El médico sube y consulta; el resto del equipo ve lo que hay.

## Antes de empezar

:::antes
Nada en particular. Se puede subir un archivo al expediente en cualquier momento, con o sin
[[atención]] abierta.
:::

## La pantalla

{{captura documentos-pestana | La pestaña **Imágenes y documentos** del paciente.}}

{{partes
1. **Agregar imagen o documento** y **Tomar una foto**, que usa la cámara del equipo.
2. El aviso de cómo subir: **se pueden arrastrar varios archivos a la vez, hasta 25 MB cada uno**.
3. **Tipo** y el rango de fechas **Desde / Hasta**: los filtros.
4. La lista, con el nombre del archivo, su tipo, de dónde salió, la fecha y la descripción, y los
   botones **Ver** y **Descargar**.
}}

### Los tipos

| Tipo | Para qué |
|---|---|
| **Radiografía** · **Ecografía** | Imágenes de diagnóstico |
| **Foto clínica** | La lesión, la herida, la evolución |
| **Informe externo** | Lo que viene de otro laboratorio u otra clínica |
| **Historial previo** | Lo que se escaneó al migrar desde el sistema anterior o desde el papel |
| **Certificado** | Documentos emitidos |
| **Otro** | Lo que no entra en ninguno |

:::consejo
El tipo no es decorativo: es con lo que se filtra después. Un expediente con cuarenta archivos
«Otro» es un expediente en el que no se encuentra nada.
:::

## Subir un archivo

:::pasos
1. Entre a la pestaña **Imágenes y documentos** del paciente.
2. **Arrastre los archivos** a la zona de carga, o presione **Agregar imagen o documento**.
   > Se pueden soltar varios de una vez. El tope es de **25 MB por archivo**.
3. Elija el **Tipo** y escriba una descripción.
   > La descripción es lo que se lee en la lista: «Radiografía abdominal tomada en otra clínica,
   > traída por el cliente» dice mucho más que el nombre del archivo.
4. Guarde.
:::

**Tomar una foto** abre la cámara del equipo y guarda directo en el expediente, sin pasar por el
teléfono ni por el correo. Es lo que conviene en la consulta.

## De dónde salió cada archivo

Cada entrada dice su origen. **SUBIDO ACÁ** es lo que alguien cargó desde esta pantalla; lo que
llegó por otros caminos —el resultado de un [[estudio]], un documento de la [[migración]]— se
marca distinto. Sirve para saber si el archivo es de la clínica o lo trajo el cliente.

## La historia del paciente, filtrada

Debajo de la lista está **En la historia del paciente**, que es **la [[línea de tiempo]] del
paciente filtrada por este tipo**. El sistema lo dice así: «una sola implementación, para que todas
las pestañas ordenen y fechen igual».

Trae su propio **Buscar en la historia** y su rango de fechas.

:::consejo
Esa es la razón por la que las pestañas **Visitas**, **Imágenes y documentos** y las demás se ven
iguales: son la misma línea de tiempo con otro filtro. Lo que aprenda a usar en una le sirve en
todas.
:::

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Hasta 25 MB cada uno.» | El archivo pesa más | Baje la resolución, o suba la radiografía como PDF en vez de como imagen sin comprimir |
| El archivo no aparece en la lista | El filtro de **Tipo** o de fechas está acotado | Ponga **Todos los tipos** y limpie las fechas |

## Preguntas frecuentes

**¿Puedo borrar un archivo que subí por error?**
El expediente no se borra. Lo que corresponde es dejar la descripción clara, o subir el correcto y
anotarlo.

**¿El dueño ve estos archivos?**
Solo lo que la clínica publique. Nada sale del expediente por su cuenta.

**¿Dónde quedan las radiografías que vienen de un estudio?**
En la pestaña **Laboratorio**, con su estudio, y también se ven acá filtrando por tipo.

**¿Puedo subir varios a la vez?**
Sí: arrástrelos todos juntos a la zona de carga.

:::sedes
Los archivos son del [[expediente]], y el expediente es de la clínica: una radiografía tomada en
una sede se abre desde cualquier otra.
:::

## Relacionado

- [Expediente y atención](cap:expediente)
- [Estudios y laboratorio](cap:laboratorio)
- [Consentimientos](cap:consentimientos?)
- [Clientes y pacientes](cap:pacientes)
