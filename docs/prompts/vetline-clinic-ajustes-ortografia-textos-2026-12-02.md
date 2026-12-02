# Vetline Clinic — Ortografía de los textos que ve el usuario

> Ajuste chico. Va **inmediatamente después de la tarea en curso**, antes de seguir con la cola.

## Lo que pasa

Hay textos que ve el usuario escritos sin tildes ni eñes. En la explicación de «Salud del negocio» del asesor dice «La lectura de fondo de la clinica, ano por ano: cuantos clientes vinieron…». «Ano» en lugar de «año» cambia el significado, y en un producto para una clínica no es aceptable. El mismo patrón aparece en otras explicaciones y mensajes, por ejemplo «retencion», «ultimos», «captacion», «Donde esta el problema». Una búsqueda rápida encuentra más de mil cadenas candidatas en backend y frontend.

## Lo que tiene que quedar

- **Todo texto que ve el usuario va con ortografía correcta:** tildes, eñe, ¿ ¡ y diéresis. Alcance:
  - explicaciones del asesor (`backend/src/asesor/explicaciones.ts` y demás);
  - mensajes, avisos y errores;
  - textos de diagnósticos y del potencial;
  - plantillas de correo;
  - etiquetas y textos de pantallas;
  - ayudas en `docs/ayuda`;
  - textos que el sistema le pasa al modelo como contexto.
- **Lo que no se toca:** identificadores, claves, rutas, nombres de archivos, columnas y variables (`clinica/horarios.ts`, `"clinica"` como clave). Solo cambian las cadenas que se muestran.
- **Respuestas del modelo:** el prompt del asesor pide ortografía correcta en español de Costa Rica y trato de usted, coherente con el punto 3 de la sección 4 del cierre del asesor.
- **Verificador de ortografía de textos visibles:**
  - recorre las cadenas que ve el usuario en backend y frontend, con lista de exclusión para identificadores;
  - falla si encuentra palabras frecuentes sin su tilde o eñe: año, años, clínica, retención, últimos, días, análisis, número, teléfono, médico, diagnóstico, próxima, última, categoría, período, información, captación, cuántos, está, más, también, después, aquí, sí, qué, cómo, dónde y otras que salgan del barrido;
  - primero se le ve fallar con los textos actuales, después se corrige y se le ve pasar;
  - queda en la cadena de verificadores, para que no vuelva a pasar.
- **Los commits** pueden seguir sin tildes si el entorno lo complica; lo que importa es lo que ve el usuario.

## Entrega

Informe con cuántas cadenas se corrigieron por área, la lista de palabras del verificador y una captura de la explicación de «Salud del negocio» ya corregida.
