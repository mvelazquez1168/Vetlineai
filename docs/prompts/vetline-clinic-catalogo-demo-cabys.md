# URGENTE — Catálogo de productos y servicios con CABYS en la clínica de demostración

**Sesión:** Principal
**Prioridad:** antes que cualquier otra tarea de la cola. Miguel tiene una demostración mañana por la mañana.
**Plazo:** debe quedar cargado esta noche, en producción y en el ambiente local.

## Resultado esperado

La clínica de demostración (la de la Dra. Demo Vetline) tiene un catálogo completo y realista de una veterinaria en Costa Rica. Lo verifica cualquier pantalla: Catálogo, Inventario, la consulta al prescribir, caja, paquetes y reportes muestran datos con sentido.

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

Cada producto tiene código CABYS, presentación, unidad, costo, precio, IVA según su CABYS, existencia inicial y mínimo. Debe cubrir estas familias:

- Vacunas caninas y felinas.
- Antiparasitarios internos y externos (pipetas, tabletas, collares).
- Antibióticos, antiinflamatorios y otros medicamentos.
- Alimentos secos y húmedos, regulares y de prescripción.
- Higiene y shampoo.
- Accesorios.
- Material médico de consumo.

Marca 3 o 4 productos como controlados, para que el libro de controlados tenga qué mostrar.

### Inventario con escenas visibles

El inventario debe mostrar situaciones que se vean en la demostración:

- Algunos productos bajo mínimo.
- Algunos con lote por vencer en los próximos 30 días.
- Uno vencido.

### Paquetes

Que existan 3 o 4 paquetes armados con esos servicios: grooming mensual, preventivo anual, chequeo anual y plan cachorro.

## Reglas

- **CABYS reales.** Cada código existe en el catálogo CABYS que ya tiene el sistema, o en el oficial de Hacienda si el sistema no lo trae, y corresponde de verdad al producto o servicio. El IVA sale del CABYS, no se inventa. Si un ítem no tiene un CABYS claro, se deja fuera; no se fuerza.
- **Datos de demostración, no reales.** No se copia nada del catálogo, los precios ni los costos de Medicavet. Las marcas y presentaciones son las que se venden comúnmente en Costa Rica, y los precios son verosímiles en colones.
- **Solo la clínica de demostración.** El script resuelve la clínica por su identificador, verifica que no sea Medicavet y se detiene si lo es o si encuentra ambigüedad. Respeta RLS.
- **Idempotente.** Debe poder correrse dos veces sin duplicar nada, con upsert por código interno. Va como seed en el repo, por ejemplo `seeds/demo/catalogo-cabys`, y se ejecuta con un comando.
- **Despliegue.** Si hace falta, solo esta noche (después de las 19:00 hora de Costa Rica, ya cumplido) y sin tocar `FE_CR_CLAVE_CIFRADO`.
- **Sin efectos colaterales.** No se dispara ningún aviso ni correo a clientes.

## Verificación

- Conteo por tipo y por familia, en local y en producción.
- Cero ítems sin CABYS. Cero CABYS que no existan en el catálogo.
- Una venta de prueba en la demo calcula bien el IVA de un servicio y de un producto.
- La consulta encuentra los medicamentos al prescribir.
- Al terminar, el informe incluye:
  - los conteos;
  - los ítems que quedaron fuera por no tener un CABYS claro;
  - el comando para volver a correr el seed.
