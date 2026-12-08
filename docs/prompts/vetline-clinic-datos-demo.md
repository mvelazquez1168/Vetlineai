# URGENTE — Datos de demostración completos para la clínica de demo

**Sesión:** Principal
**Prioridad:** antes que cualquier otra tarea de la cola. Miguel tiene demostración mañana por la mañana.
**Reemplaza a:** `vetline-clinic-catalogo-demo-cabys.md`, que queda como la etapa 1 de este prompt.
**Plazo:** las etapas 1 a 3 deben quedar esta noche en producción y en local. Las etapas 4 y 5 se hacen si da el tiempo; si no, se hacen mañana después de las 19:00.

## Resultado esperado

La clínica de demostración (la de la Dra. Demo Vetline) se ve como una veterinaria de Costa Rica con unos dos años de operación. Cada pantalla de Vetline Ai y Vetline Clinic muestra datos con sentido: dashboards, agenda, expediente, CRM, campañas, paquetes, fidelización, reportes, asesor de gestión y app del cliente. Ninguna pantalla debe verse vacía.

## Etapa 1 — Catálogo con CABYS

### Servicios (unos 40)

Cada servicio tiene código CABYS, precio en colones e IVA según su CABYS. Debe cubrir estas líneas:

- **Consultas:** general, control, emergencia, a domicilio y especialidad (gastroenterología, dermatología y cardiología).
- **Vacunación** y aplicación de desparasitante.
- **Grooming:** baño, corte, uñas, oídos y deslanado, por tamaño.
- **Cirugías:** castración y OVH por especie y tamaño, limpieza dental y extracción de masas.
- **Laboratorio:** hemograma, bioquímica, urianálisis, coprológico y test rápidos.
- **Imágenes:** radiografía y ultrasonido.
- **Hospitalización** por día.
- **Otros:** eutanasia, cremación y microchip.

### Productos (unos 120)

Cada producto tiene código CABYS, presentación, costo, precio, IVA según su CABYS, existencia inicial y mínimo. Debe cubrir estas familias:

- Vacunas caninas y felinas.
- Antiparasitarios internos y externos.
- Antibióticos y antiinflamatorios.
- Alimentos secos y húmedos, regulares y de prescripción.
- Higiene.
- Accesorios.
- Material médico de consumo.

Además:

- **Controlados:** 3 o 4 productos con su libro de movimientos.
- **Inventario con escenas visibles:** algunos productos bajo mínimo, algunos con lotes por vencer en 30 días y uno vencido.
- **Proveedores:** unos 6, con algunas compras registradas.

## Etapa 2 — Equipo, clientes y pacientes

### Equipo

- **Médicos:** la Dra. Demo más 2 médicos.
- **Personal:** 1 recepcionista y 1 groomer.
- Todos con usuarios ficticios y sus roles.
- Agenda con salas.

### Clientes y pacientes

- **Clientes:** unos 250, con nombres y cédulas costarricenses ficticias y teléfonos ficticios. Algunos tienen datos de facturación a nombre de una empresa.
- **Pacientes:** unos 350, mayormente perros y gatos, con algún conejo o ave. Tienen razas, edades, pesos y alergias, y llevan fotos genéricas solo si hay un mecanismo para eso sin usar imágenes con derechos.

### Correos sin entrega real

Todos los correos de clientes ficticios usan un dominio que no recibe correo, por ejemplo `@demo.vetline.test`.

La única excepción es un cliente de demostración para la app con el correo `<CORREO_DEMO_APP>`. Ese cliente tiene 2 mascotas con historia completa y cuenta activa en la app.

## Etapa 3 — Historia clínica y de ventas (24 meses)

### Atenciones

- Atenciones con la estacionalidad real de una veterinaria: picos en diciembre y en vacaciones, baja en setiembre.
- Notas clínicas breves, recetas, vacunas, desparasitaciones, laboratorios con resultados y grooming.
- Algunos pacientes con 2 o más hemogramas o bioquímicas, para que se vean las gráficas por analito.

### Ventas

- Ventas ligadas a esas atenciones, con métodos de pago variados y algunas en dólares.
- Margen distinto por línea, para que la rentabilidad, la estacionalidad, la proyección y el asesor tengan qué analizar.

### Patrones que el asesor debe encontrar

- Clientes recurrentes.
- Clientes perdidos: no vuelven desde hace 6 meses o más.
- Vacunas vencidas.
- Clientes nuevos por mes.
- Recompras de alimento.

### Dashboards de inicio y caja (esta noche, no en la etapa 5)

Hoy los dashboards de inicio y la caja de la clínica demo están vacíos. Al terminar la etapa 3 no lo están:

- **Módulos.** Todos los módulos de Vetline Clinic están encendidos para la clínica demo: caja, inventario, facturación, CRM, fidelización y app del cliente. En Medicavet no se toca nada.
- **Caja.** Las ventas históricas entran por caja, con sesiones de caja abiertas y cerradas, arqueos, cierres diarios, anticipos y un par de cuentas por cobrar. No se insertan sueltas en una tabla.
- **El día de hoy y el de mañana.** Cada uno tiene su propia actividad, porque los dashboards muestran "hoy": una caja abierta con ventas del día, atenciones terminadas y en curso, citas pendientes y avisos por vencer.
- **Recorrido.** Antes de cerrar la etapa 3, se recorren los dashboards de inicio de cada rol (administrador, médico, recepción y groomer) y la caja. Cada tarjeta y cada gráfico muestra datos. Si alguno sigue vacío, se identifica de qué tabla o evento lee y se carga ese dato.

### Agenda de demo

- Citas de hoy, de mañana y de la semana, en distintos estados.
- En la agenda de mañana debe haber varias citas para mostrar en la demostración.

## Etapa 4 — CRM, fidelización y app del cliente

### CRM

- 3 o 4 campañas con resultados: enviados, abiertos y conversiones.
- Iniciativas activas.
- Oportunidades.

### Fidelización

- **Paquetes:** grooming mensual, preventivo anual, chequeo anual y plan cachorro, vendidos a varios clientes con sesiones usadas y disponibles.
- **Referidos:** un programa con algunos referidos registrados y sus beneficios.
- **Comparte y gana:** un reto activo con clientes en distintos niveles de avance.

### App del cliente

- 3 o 4 banners vigentes, con vistas y clics.
- Documentos compartidos por el médico.
- Respuestas NPS con algunas sugerencias y quejas.

## Etapa 5 — Lo que falte

Recorrer las pantallas de Vetline Ai y Vetline Clinic con la Dra. Demo y llenar cualquier pantalla que siga vacía con datos coherentes con lo anterior. Por ejemplo:

- finanzas y cuentas por pagar;
- casos de Vetline Ai ligados a expedientes;
- calidad de datos.

## Reglas

- **CABYS reales.** Cada código existe en el catálogo CABYS del sistema, o en el oficial de Hacienda, y corresponde de verdad al ítem. El IVA sale del CABYS. Si un ítem no tiene un CABYS claro, se deja fuera.
- **Datos ficticios.** No se copia nada de Medicavet: ni clientes, ni pacientes, ni catálogo, ni precios. Las cédulas, teléfonos y nombres son inventados y no deben coincidir a propósito con personas reales.
- **Sin envíos.** Ningún aviso, recordatorio, campaña ni correo sale a nadie durante la carga ni después. Los envíos de la clínica demo quedan desactivados, salvo hacia `<CORREO_DEMO_APP>`. Las campañas históricas se cargan como ya enviadas, sin disparar envíos reales.
- **Hacienda.** No se emite nada a Hacienda; las facturas históricas quedan como datos de demo.
- **Solo la clínica demo.** El script resuelve la clínica por su identificador, verifica que no sea Medicavet ni ninguna otra clínica real y se detiene ante cualquier ambigüedad. Respeta RLS.
- **Idempotente y reversible.**
  - Es un seed en el repo, por ejemplo `seeds/demo/`, con un comando para cargar y otro para limpiar solo los datos de demo de esa clínica.
  - Se puede correr dos veces sin duplicar nada.
  - Las fechas son relativas a hoy, para que al volver a correrlo la historia siga actual.
- **Despliegue.** Solo después de las 19:00 hora de Costa Rica, sin tocar `FE_CR_CLAVE_CIFRADO`.

## Verificación e informe

- Conteos por entidad, en local y en producción.
- Cero ítems sin CABYS y cero CABYS inexistentes.
- Confirmación de que no se envió ningún correo ni aviso.
- Lista de pantallas recorridas, indicando si quedaron con datos.
- Lo que quedó pendiente para mañana, si algo quedó.
- Los comandos de cargar y limpiar.
