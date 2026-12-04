# Vetline Clinic — Validación con IA de la receta de la consulta

> **Regla de alcance.** Haz solo esto y detente al terminar. Va en la cola de prioridades.

## El problema

La receta de la consulta (`PanelReceta` en `AccionesClinicas.tsx`, `backend/src/expediente/receta.ts`)
calcula la dosis por peso y avisa alergias por sustancia y por grupo. Vetline Ai tiene además una
**validación con IA** (`POST /recetas/:id/validar`, `recetas.routes.ts`) que revisa dosis,
interacciones, duplicidad terapéutica y contraindicaciones. Pero esa validación **exige que la receta
cuelgue de un caso** de Vetline Ai y que el agente del caso tenga su manual operativo: las recetas de
la consulta cuelgan de la atención, así que hoy no se pueden validar.

## Lo que tiene que existir

1. **Un botón «Validar con IA» en la receta de la consulta. Es opcional**: el médico lo usa cuando
   quiere; nunca se valida sola, nunca bloquea emitir ni imprimir la receta. Habilitado solo cuando la
   receta tiene al menos una línea.
2. **La validación se hace con el expediente clínico del paciente**, no solo con la receta. Que reciba,
   del expediente y de la atención en curso:
   - especie, raza, sexo, estado reproductivo, edad y peso (con su fecha);
   - alergias y reacciones adversas registradas;
   - diagnósticos y problemas crónicos o activos;
   - los laboratorios recientes (sobre todo función renal y hepática) con sus valores y rangos;
   - los medicamentos vigentes y las recetas de los últimos meses (de la consulta **y** de Vetline Ai);
   - el motivo, los hallazgos y el diagnóstico de la atención en curso;
   - la receta propuesta, línea por línea, con la dosis calculada.
   Arma ese contexto con un conjunto explícito de campos; nada de enviar el expediente completo sin
   filtrar.
3. **Reutiliza la validación de Vetline Ai**, no la dupliques: el mismo modelo, la misma herramienta
   `validar_receta`, el mismo formato de respuesta y el mismo guardado en `recetas.validacion_ia`. Lo
   que cambia es de dónde sale el contexto. Si no hay caso ni manual de agente, usa un **marco clínico
   general de validación** (dosis por especie y peso, interacciones, duplicidad, contraindicaciones por
   condición y por laboratorio), sin exigir un agente.
4. **El resultado es advisorio**: se muestra junto a la receta, agrupado por gravedad (crítico,
   precaución, información), cada observación ligada a la línea que afecta, con «De dónde sale» (qué
   dato del expediente la motivó). El médico puede marcar cada observación como «revisada» con una
   nota opcional. Nada se corrige solo.
5. **Si falta información** (sin peso, sin especie), responde «información insuficiente» diciendo qué
   falta, sin llamar al modelo.
6. **Consumo de IA**: cada validación cuenta en el consumo de IA de la clínica por el mismo camino que
   la validación de Vetline Ai, y respeta el saldo y el plan.
7. **Queda registrado** en la línea de tiempo del paciente: quién validó, cuándo y el resumen.
8. El PDF de la receta **no** incluye la validación.

## Pruebas

Verificador `verificar_validacion_ia_receta.ts` en `antes-del-despliegue`, con el modelo simulado:
el contexto incluye alergias, laboratorios y medicamentos vigentes y excluye campos fuera del conjunto
permitido; sin peso no se llama al modelo; el consumo se registra; una sesión sin permiso no valida;
la receta se emite igual sin validar.

## Al terminar

Commit, despliegue, manual (`docs/ayuda/`) e informe corto con qué mirar en el navegador. **Detente.**
