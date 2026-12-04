# Vetline Clinic — App del cliente (PWA) · Fase 2: después de la visita

> **Regla de alcance.** Haz solo la fase 2 y detente al terminar. Va **después de la fase 1**, en el
> mismo worktree y la misma rama (`app-cliente/fase-1`, o una rama `app-cliente/fase-2` creada desde
> ella). **No despliegues**: se despliega al unir la rama, cuando Miguel lo indique.
>
> Antes de construir: relee `docs/diseno/app-cliente/recorrido.html` (pantallas **6 a 11**) y el
> informe de la fase 1. Releva y reutiliza lo que ya existe (atenciones, recetas, laboratorios y el
> análisis de laboratorio con IA del 07e, documentos y adjuntos, notificaciones, línea de tiempo del
> CRM, tareas de recepción); el informe dice qué se reutilizó y qué se creó.

## Principio de esta fase

**El cliente solo ve lo que el médico decidió publicar.** Nada sale del expediente a la app por
defecto. Cada pieza (informe, documento, resultado) tiene un estado **borrador → publicado**, la
publica el médico con un clic y puede **retirarla**. Las notas internas del expediente nunca se
muestran. Lo que la app muestra sale de un conjunto explícito de campos permitidos.

## 1. Informe de la visita (pantalla 6)

- Al cerrar una atención, se genera un **borrador en lenguaje simple con IA** a partir de la atención
  (motivo, hallazgos, diagnóstico, tratamiento, indicaciones): «Qué encontramos», «Qué vamos a hacer»,
  «Llame a la clínica si…» y el próximo control (si hay una cita agendada, se muestra).
- El médico lo **revisa, edita y publica** desde la atención. Opción **«No publicar hasta conversarlo
  con el dueño»** para malas noticias: queda retenido y la app no muestra nada de esa visita.
- El informe publicado muestra quién lo revisó («Resumen revisado y publicado por la Dra. …»).
- El borrador con IA cuenta en el consumo de IA de la clínica. Si la clínica no tiene saldo, el
  médico puede escribirlo a mano.
- «Descargar factura de la visita» **no va en esta fase** (es de la fase 4).

## 2. Documentos compartidos (pantalla 7)

- El médico comparte desde la ficha del paciente documentos **PDF o HTML** (por ejemplo, uno generado
  con Vetline Ai), con tipo (guía, informe, estudio), un mensaje opcional y la marca «Preparado con
  Vetline Ai» cuando corresponde.
- En la app: lista filtrable por tipo, «Nuevo» en lo no abierto, abrir dentro de la app y descargar.
- Se registra cuándo el cliente lo abrió.

## 3. Receta y dosis (pantalla 8)

- La receta **emitida** de la atención se publica con la atención: cada medicamento con dosis, vía,
  frecuencia, duración y **horarios** (la clínica sugiere los horarios a partir de la frecuencia y el
  cliente puede moverlos).
- «Hoy»: la lista de dosis del día, que el cliente marca como dadas. «Día N de M».
- **Recordatorios de dosis por correo** (interruptor en la receta y en Cuenta), por el mecanismo de
  notificaciones existente, respetando consentimientos y el bloqueo de las clínicas de demostración.
  Push no va en esta fase.
- Al terminar el tratamiento, la receta pasa a «Anteriores».

## 4. Seguimiento (pantalla 9)

- La clínica configura por tipo de atención si se pide seguimiento y a los cuántos días (3 por
  defecto). Ese día el cliente recibe el aviso y ve «¿Cómo sigue <mascota>?»: **Mejor / Igual / Peor**,
  con nota opcional.
- **«Peor» genera un aviso urgente a la clínica**: una tarea de alta prioridad para recepción y el
  médico, visible en la bandeja y en la ficha. Al cliente se le muestra el teléfono de la clínica para
  llamar ahora y el aviso de que la app no atiende emergencias.
- La respuesta queda en la línea de tiempo del paciente.

## 5. Resultados de laboratorio (pantallas 10 y 11)

- Un resultado se publica cuando el médico lo revisa y **agrega su comentario** en lenguaje simple.
  Sin comentario, no se publica.
- Cada valor con su rango normal y su estado (normal, algo alto, algo bajo, fuera de rango) y la
  tendencia cuando hay valores anteriores.
- **Evolución de un analito:** con dos o más análisis del mismo analito, un gráfico del valor contra
  su banda de rango normal, con el último punto resaltado y el «Qué significa» que escribe el médico.
- «Ver informe completo (PDF)» con el archivo original.

## 6. Inicio y ficha (completar lo de la fase 1)

- En Inicio, el bloque **«Lo próximo»** muestra lo nuevo publicado (informe, documento, resultado) y
  la tarjeta de la mascota muestra **la dosis de hoy**.
- En la ficha de la mascota aparecen **Visitas, Documentos y Resultados**, que en la fase 1 quedaron
  fuera.

## 7. Del lado de la clínica

- En la atención y en la ficha, un panel **«Para la app del cliente»** con lo publicado, lo retenido y
  lo pendiente de publicar, y los botones publicar y retirar.
- Todo esto solo aparece si el módulo `app_cliente` está encendido en la clínica.

## 8. Pruebas

Verificador `verificar_app_cliente_fase2.ts` en `antes-del-despliegue`: nada en borrador o retenido
llega a la API del cliente; retirar lo oculta; ninguna nota interna sale; «Peor» crea la tarea urgente;
los recordatorios de dosis respetan consentimiento y el bloqueo de demostración; un cliente no ve
recetas ni resultados de otro. Cadena completa y `npm run build`.

## 9. Para que Miguel la pruebe

En la Clinica Demo Vetline, sobre el cliente de prueba de la fase 1: una atención cerrada con informe
publicado, una receta vigente con horarios, un documento compartido, dos hemogramas para ver la
evolución y un seguimiento pendiente. En el informe, qué mirar en cada pantalla.

**Al terminar, detente.**
