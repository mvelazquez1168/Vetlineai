# Módulo de Especies Mayores (grandes animales) — Vetline Clinic

**Sesión:** nueva, **Mayores**, en una rama propia (`modulo/especies-mayores`) creada desde la rama de integración actual.
**Producción:** nada. Ni push a integración ni uniones hasta que Miguel lo decida.
**Cómo se trabaja:** primero relevamiento y diseño (etapas 0 a 2), que Miguel revisa con veterinarios de grandes animales; la construcción empieza cuando él lo aprueba. Las etapas de construcción van en orden, cada una con su verificador y su informe.

## Para qué

Que Vetline Clinic sirva también a clínicas de grandes animales (bovinos, equinos, ovinos, caprinos, porcinos) y a clínicas mixtas, que atienden mascotas en el consultorio y ganado o caballos en el campo.

No es un producto aparte: es un **módulo que se enciende por clínica**, igual que los demás, sobre el mismo servidor, la misma base de datos, el mismo Keycloak y el mismo núcleo:

- caja y facturación electrónica;
- inventario y compras;
- finanzas y asesor;
- varias sucursales;
- medicamentos controlados;
- chat y reportes.

Una clínica solo de pequeños no ve nada de esto. Una solo de grandes no ve lo que no le aplica (grooming, paquetes de mascotas, «Comparte y gana»). Una mixta ve las dos cosas, con un solo inventario, una sola caja y una sola contabilidad.

## Decisiones ya tomadas

1. **Módulo, no clon.** Ningún archivo del núcleo se copia para hacer una versión de grandes animales. Si algo del núcleo necesita cambiar, se extiende con cuidado y queda anotado en la tabla «Cambios en código compartido» del avance, como hizo Multisede.
2. **El paciente puede ser un animal o un grupo.** Se agrega el concepto de lote o hato. Un animal individual se identifica por arete, chip, marca, tatuaje o nombre (en equinos); un lote, por nombre y finca.
3. **El cliente puede ser un establecimiento.** Se agrega finca o establecimiento: ubicación, número de registro sanitario si existe, encargado o mayordomo (que no es necesariamente quien paga) y el responsable de pago.
4. **App de campo aparte, sobre el mismo servidor.** El médico registra en la finca sin señal y sincroniza al volver. Es una aplicación propia (PWA instalable, como la app del cliente), no la interfaz web completa.
5. **Inventario por vehículo.** El vehículo del médico funciona como bodega móvil. Reutiliza las bodegas y los traslados de Multisede cuando esté unida; mientras tanto, diseña sobre el modelo actual de bodegas sin duplicarlo.
6. **Sin integraciones oficiales en la primera versión.** No hay conexión con el SENASA ni con otros sistemas del Estado: el sistema lleva los registros, genera los documentos en PDF y avisa los vencimientos.
7. **No se inventan datos regulatorios.** Tiempos de retiro, tarifas de IVA, CABYS agropecuarios y requisitos del SENASA se cargan como datos configurables, con su fuente. Lo que no esté confirmado queda marcado como «a validar» para Miguel, nunca como dato cierto.
8. **Agentes de IA de grandes animales fuera de alcance.** Solo se deja preparado que un caso de grandes animales pueda abrirse con un agente cuando exista.

## Perfil de práctica y visibilidad (decisión tomada)

El sistema queda en tres capas:

- **Núcleo**, siempre encendido: caja, facturación, inventario, compras, finanzas, asesor, reportes, sucursales, controlados, personas, chat, laboratorio e imágenes.
- **Capa de mascotas:** lo clínico y comercial que existe hoy para perros y gatos.
- **Capa de especies mayores:** este módulo.

Las capas de mascotas y de mayores se encienden por separado, y eso da tres perfiles:

| Perfil | Mascotas | Mayores |
|---|---|---|
| Solo pequeños (como Medicavet) | encendida | apagada |
| Solo grandes | apagada | encendida |
| Mixta | encendida | encendida |

**Dos reglas:**

1. **Los módulos encendidos deciden qué menús y pantallas ve la clínica.**
2. **La especie del paciente decide qué formulario y qué acciones aparecen.** En una clínica mixta, un perro abre la ficha de mascota, y una vaca o un lote abre la ficha de animal de producción, sin que el médico cambie de modo.

**Se oculta con la capa de mascotas apagada:**

- grooming y estética (servicios, línea de negocio, agenda de groomer);
- «Comparte y gana» y referidos;
- la app del cliente actual (carné de mascota, foto, promociones), hasta que exista una versión para productores, que queda fuera de este alcance;
- predisposiciones raciales caninas y felinas;
- agentes de IA de pequeños animales;
- recordatorios de vacunas por mascota, que se reemplazan por vencimientos sanitarios por finca.

**Se transforma en lugar de ocultarse:**

| Mascotas | Mayores |
|---|---|
| Paciente | Animal individual o lote/hato |
| Propietario | Cliente o finca con encargado y responsable de pago |
| Atención en consultorio | Visita a la finca con varios animales o lotes |
| Agenda por médico y sala | Agenda por médico, ruta y vehículo |
| Bodega de la clínica | Bodega más bodega móvil por vehículo |
| Paquetes prepagados | Plan sanitario anual por finca (mismo mecanismo) |
| CRM y segmentos por mascota | CRM y segmentos por finca, especie o tipo de producción |
| Cobro por cuenta | Cobro por visita, por cabeza y por kilómetro, con crédito y estado de cuenta |

**Solo existe con la capa de mayores:** lotes, reproducción, producción, tiempos de retiro, sanidad oficial, equinos y app de campo sin conexión.

**Clínica mixta:**

- El menú muestra «Pacientes» (mascotas) y «Fincas y hatos» (producción).
- Caja, inventario, finanzas y reportes son uno solo, con filtro por tipo de práctica.
- Cada médico puede fijar su vista preferida (consultorio o campo) sin perder acceso a la otra.

**Medicavet y cualquier clínica actual** quedan como «solo pequeños» sin ningún cambio visible.

El relevamiento (etapa 0) debe confirmar contra el código cada elemento de estas listas y sumar lo que falte.

## Etapa 0 — Relevamiento (sin código)

Relevar qué partes del sistema actual suponen un paciente individual tipo mascota y dónde habría que tocarlas:

- expediente y ficha del paciente;
- atención y recetas (dosis por peso);
- vacunas, desparasitaciones y laboratorio;
- agenda;
- caja y cuentas de cliente;
- inventario;
- CRM y fidelización;
- app del cliente;
- reportes y asesor;
- catálogo de especies y razas.

Entregable: `docs/mayores/00-relevamiento.md`. Por cada área indica:

- qué sirve tal cual;
- qué se extiende;
- qué se oculta cuando el módulo de pequeños está apagado;
- qué es nuevo;
- el riesgo de romper algo para Medicavet.

## Etapa 1 — Supuestos para validar con veterinarios

Entregable: `docs/mayores/01-supuestos.md`. Es una lista breve y concreta, en lenguaje de veterinario, de lo que Miguel tiene que confirmar con uno o dos veterinarios de grandes animales antes de construir. Por ejemplo:

- cómo identifican a los animales;
- cómo cobran (por visita, por cabeza, por kilómetro);
- qué registran en una visita de hato;
- qué indicadores reproductivos usan;
- qué documentos del SENASA emiten;
- qué hacen sin señal;
- qué les falta hoy en el sistema que usan.

Cada supuesto lleva la decisión de diseño que depende de él.

## Etapa 2 — Diseño

Entregable: `docs/mayores/02-diseno.md`, con:

- **Modelo de datos:** tablas nuevas y cambios a las existentes, con RLS por clínica. Usa una serie de migraciones propia (por ejemplo, 1000 en adelante) para no chocar con las de la Principal ni con las de Multisede.
- **Pantallas:** lista y bocetos en texto de cada pantalla nueva y de los cambios a las existentes. Respetan los patrones de diseño de Vetline y la marca de cada clínica.
- **App de campo:** qué funciona sin conexión, cómo se sincroniza, cómo se resuelven los conflictos y qué pasa si dos médicos tocan el mismo lote.
- **Encendido y apagado del módulo:** qué se ve y qué no según los módulos de cada clínica.
- **Plan de construcción por etapas**, con su verificador cada una.

**Aquí te detienes** y entregas el informe. Miguel revisa los supuestos con veterinarios y aprueba o ajusta el diseño antes de seguir.

## Construcción (después de la aprobación)

Orden sugerido, que el diseño puede ajustar:

1. **Base del módulo.**
   - Encendido por clínica desde el Administrador de plataforma.
   - Catálogo de especies mayores y razas (bovinas, equinas, ovinas, caprinas, porcinas).
   - Fincas o establecimientos con su encargado y su responsable de pago.
2. **Animales y lotes.**
   - Alta individual y por lote, e importación desde Excel (arete, sexo, raza, fecha de nacimiento, categoría).
   - Movimientos entre lotes, altas, bajas, muertes y ventas.
   - Ficha del animal y ficha del lote.
3. **Atención de grandes animales.**
   - Visita a la finca con varios animales o lotes atendidos en una misma visita.
   - Tratamientos grupales con cobro por cabeza.
   - Dosis para pesos grandes y presentaciones grandes.
   - Receta con tiempo de retiro calculado para leche y carne.
   - Aviso en la ficha mientras el animal está en retiro.
4. **Reproducción.**
   - Celos, servicios e inseminaciones (con toro o pajilla), palpaciones y diagnóstico de preñez, partos y abortos.
   - Calendario reproductivo del hato.
   - Indicadores: tasa de preñez, intervalo entre partos, días abiertos.
5. **Producción.**
   - Pesajes y ganancia diaria.
   - Producción de leche si se registra.
   - Gráficas por animal y por lote.
6. **Sanidad oficial.**
   - Campañas y pruebas (por ejemplo, brucelosis y tuberculosis) con su resultado y vencimiento.
   - Vacunaciones obligatorias.
   - Certificados y constancias en PDF con los datos de la clínica.
   - Avisos de vencimiento por finca.
   - Todo configurable, sin requisitos inventados.
7. **Equinos.**
   - Prueba de anemia infecciosa (Coggins) con vencimiento.
   - Pasaporte o reseña.
   - Registro de competencias y control de medicamentos prohibidos en competencia (configurable).
   - Cojeras, odontología y herrajes.
8. **Trabajo ambulatorio.**
   - Agenda por ruta del día y por vehículo.
   - Kilometraje y viáticos cobrables.
   - Inventario por vehículo, con cargas desde la bodega y consumo en la visita.
9. **App de campo sin conexión.**
   - Registro de la visita, los tratamientos, los eventos reproductivos y los pesajes sin señal.
   - Fotos.
   - Sincronización al volver, con resolución de conflictos.
10. **Cobro y cartera.**
    - Cuentas de crédito por finca con estado de cuenta mensual.
    - Cobro por visita, por cabeza y por kilómetro.
    - Facturación electrónica con los CABYS e IVA que correspondan, configurados como datos a validar con el contador.
11. **Reportes y asesor.**
    - Reportes por finca, lote y especie: sanidad, reproducción, producción, retiros vigentes y rentabilidad por cliente.
    - El asesor de gestión entiende las fincas y los lotes.
12. **Pulido y manual.**
    - Recorrido completo en el navegador y en el teléfono.
    - Sección del manual de usuario para especies mayores.

## Datos de demostración

Una clínica demo mixta en local con:

- dos fincas lecheras y una de carne;
- un establo de caballos;
- lotes con eventos reproductivos y pesajes de 12 meses;
- retiros vigentes;
- pruebas sanitarias por vencer;
- una ruta de visitas para mañana.

Todo ficticio, con correos que no reciben correo.

## Reglas

- Rama propia; nada a producción ni a integración sin orden de Miguel.
- No romper nada de pequeños animales. Cada etapa corre también los verificadores existentes, y Medicavet no puede notar ningún cambio.
- Ningún dato regulatorio sin fuente: lo no confirmado se marca «a validar».
- Sin Converza; los datos reales quedan fuera del repo; no se toca `FE_CR_CLAVE_CIFRADO`.
- Verificación en el navegador, y la app de campo también en modo sin conexión, antes de dar por hecha cada etapa.
- Avance en `docs/mayores/avance.md`, con la tabla «Cambios en código compartido».
