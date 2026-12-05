# «Asesor en Inicio» (punto 4) y la pasada visual del 16c — punto 21

**Fecha:** 2026-12-04 · **Rama:** `integracion/2026-11-28`

---

## 1. «En consulta · 113 h 42 min» — el punto 4 del backlog

### Lo que pasaba

La tarjeta **«En la clínica ahora»** de Inicio mostraba «En consulta · 113 h 42 min» —casi cinco
días— con la misma cara con la que dice «En consulta · 40 min». Lo vio Miguel en la pantalla el 2
de diciembre.

Un paciente no está cinco días en consulta. O se quedó internado —y eso en el sistema es una
**estancia**, que se marca y lleva su motivo— o **alguien no registró la salida**. Las dos cosas
hay que decirlas, y ninguna de las dos es «en consulta».

La pregunta del backlog era si la demo debía cerrar esas atenciones o si la tarjeta debía marcarlas.
**Las dos respuestas estaban incompletas**: cerrar los datos de la demo tapa el síntoma y deja el
mismo problema en Medicavet, que es donde importa.

### Lo que quedó

- `enLaClinicaAhora` devuelve **`sinSalidaRegistrada`**: `true` cuando la atención no es estancia y
  lleva más de **seis horas** adentro. El umbral vive en el backend
  (`HORAS_PARA_SOSPECHAR_SIN_SALIDA`), al lado de la consulta que lo usa, y viaja ya resuelto: si
  lo calculara la pantalla, el día que haya una segunda pantalla habría dos umbrales.
- **Seis horas y no dos**: una consulta larga con sedación, radiografías y espera de resultados
  puede pasar de cuatro. A las seis ya no es una consulta en curso.
- La tarjeta lo dice: la etiqueta pasa de «En consulta» a **«Sin salida registrada»**, en rojo, y
  debajo explica qué hacer —marcar la salida, o marcarlo como estancia desde su atención—.
- Y **el tiempo se lee**: a partir de 48 horas se dice en días. «113 h 42 min» era un número que
  había que dividir mentalmente.

Medido en producción mientras se escribía esto: **un solo paciente adentro, en Medicavet, con 6
horas**. La clínica de demostración no tiene ninguno hoy.

## 2. La pasada visual del 16c

Con `frontend/scripts/prueba_navegador_16c.mjs` (Playwright, usuario desechable
`probe-navegador@probe.test`), seis capturas.

### Lo que funciona, mirado

| Qué | Resultado |
|---|---|
| **Reportes › Análisis › Salud del negocio** | Es la primera pestaña y carga con su tabla por período |
| La tabla «Cómo viene la clínica» | Una fila por año + «Últimos 12 meses», con el aviso «2026 · 11.1 meses» en el año incompleto |
| **Las dos listas** | «Ver los que vinieron una sola vez» abre su lista |
| **Cambiar un supuesto** | «Supuesto: 8 a 12 — cambiarlo» abre **Bajo / Alto** con **Guardar y recalcular** y **Cancelar**, y el potencial se recalcula |
| **El aviso de cambios sin guardar** | **Aparece** al salir con el supuesto a medio escribir |
| **El panel del asesor en esa pantalla** | «De esta pantalla» con sus preguntas, «¿Qué estoy viendo aquí?» con el nombre legible —*Reportes › Análisis › Salud del negocio*, no la ruta—, los tres «qué significa», las recientes y «Ver más preguntas» |

### El defecto que se encontró y se corrigió

**«Ver los 0 cliente(s) perdidos».** Un botón que invita a abrir una lista vacía —y que arrastraba
el «(s)» en vez de decirlo en español—. La tarjeta «Recuperar perdidos», más abajo, ya dice «No hay
clientes perdidos que recuperar»; el botón sobraba. Ahora **los dos botones aparecen solo cuando
hay a quién ver**, y con su singular y su plural de verdad: «Ver el cliente perdido» / «Ver los 3
clientes perdidos».

### Las cinco preguntas: están, y se ven cuatro

Las cinco de la migración 222 existen y están activas; el panel muestra **cuatro** porque
`preguntasDeLaPantalla` tiene un tope de 4, deliberado y documentado: «siete opciones con el mismo
peso no son un menú, son una lista que nadie lee» —se puso cuando `/finanzas/gestion` mostraba
siete—. La quinta, *«¿Qué métrica debo vigilar?»*, se llega con **«Ver más preguntas»**.

**No cambié ese tope**: es una regla de producto con su razón escrita, y el 16c prometía «que
aparezcan», no «que aparezcan las cinco juntas». Queda dicho para que Miguel decida si quiere que
esa pantalla sea la excepción.

### El manual, contra la pantalla real

`docs/ayuda/salud-del-negocio.md` prometía tres cosas que la pantalla no hace así:

| Decía | Es |
|---|---|
| «una **columna** por año… cada **fila** es un indicador» | al revés: una **fila** por período, una **columna** por indicador |
| «**cada número abre su lista**, clic en los clientes perdidos» | son **dos botones debajo de la tabla**, y ahora solo aparecen si hay a quién ver |
| «Potencial de crecimiento» | la tarjeta se llama **«Cuánto podría crecer»** |

Corregido. Lo demás del manual —la primera pestaña, las seis palancas, el formato «Supuesto: 5 a 10
— cambiarlo», el aviso de cambios sin guardar— coincide con lo que se ve.

## 3. Tres hallazgos de la propia prueba, que eran de la prueba

Se anotan porque una prueba que se equivoca y «pasa» es peor que una que falla:

1. buscaba el texto **«una sola visita»** —el del backlog— y la pantalla dice **«vinieron una sola
   vez»**: anotó un defecto inexistente;
2. buscaba los supuestos como `input[type=number]` y son **enlaces «cambiarlo»**: dijo que no había
   ningún supuesto editable;
3. probaba el aviso de cambios sin guardar con `page.goto`, que **se saltea el router** de la
   aplicación: decía que el aviso no aparecía. Con un clic en el menú —navegación por dentro—
   aparece.

## 4. Lo que queda anotado y no se tocó

- **El editor del supuesto acepta «Bajo 15 / Alto 12» sin quejarse en el momento**; el backend sí
  lo rechaza al guardar («El extremo alto no puede ser menor que el bajo»). La regla se cumple;
  avisar antes del clic sería mejor.
- **El «(s)» está en muchos textos del asesor** (`cliente(s)`, `mes(es)`, `nuevo(s)`). Acá se
  corrigió el del botón, que es el que se ve en una pantalla de dirección; el resto es una pasada
  de redacción aparte.
- **Retención 100 % en 2023-2025 y 0 % de una sola visita** en la clínica de demostración: es
  consecuencia de cómo se importó el historial, no de la fórmula. La propia pantalla lo advierte
  en «Lo que hay que saber de esta estimación».
