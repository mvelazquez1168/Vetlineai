# Vetline Clinic — Ajustes · Caja: lista de cuentas, anular y avisos · 1 dic 2026

> Prompt para Claude Code. Revisión de Miguel en el navegador. Recibió el aviso "Demo · Hugo Espinoza ya tiene la cuenta #2712 abierta" y no pudo encontrarla en la lista: está ordenada de la más vieja a la más nueva y paginada de 10 en 10.

## 1. Orden por defecto: la más reciente primero

- Orden por hora de apertura descendente.
- Se puede cambiar por antigüedad, monto o número, y el orden elegido se recuerda en el navegador.
- Cada fila muestra la **hora de apertura**: "hoy 10:42", "ayer 18:10" o "28 nov".

## 2. Filtros combinables, visibles arriba de la lista

- **Apertura:** hoy, ayer, últimos 7 días, más de N días (atrasadas) o un rango de fechas.
- **Origen:** atención, cita, mostrador o encargo.
- **Cliente:** con cliente o sin cliente (contado).
- **Abierta por:** usuario o cajero.
- **Médico** de la atención.
- **Monto:** con cargos o vacía.
- **Buscador:** número, cliente, cédula, teléfono o mascota, con la búsqueda tolerante común del sistema.

Una línea arriba dice cuántas cuentas cumplen los filtros, y hay un botón **"Limpiar filtros"**.

## 3. El aviso de cuenta duplicada lleva a la cuenta

- El aviso que sale al asociar un cliente con otra cuenta abierta trae **"Ir a la cuenta #N"** y **"Seguir en esta"**.
- Si la otra cuenta está vacía, ofrece **"Cerrar la #N y usar esta"**, con confirmación.

## 4. Los avisos no se quedan pegados

Hoy el aviso de error queda anclado hasta cerrarlo a mano y tapa la pantalla. Corrígelo en el componente común de avisos, no pantalla por pantalla:
- **Informativos:** se cierran solos a los 8 segundos; si el cursor está encima, esperan.
- **Con acción:** esperan hasta 20 segundos o hasta que se use la acción.
- Todos tienen **X** para cerrarlos antes.
- Un aviso repetido no se apila: se reinicia el que ya está.

## 5. Anular una cuenta

El estado `anulada` existe en `vta_cuentas`, pero no hay función ni botón para usarlo.

- **"Anular cuenta"** en el cobro y en la fila de la lista:
  - con permiso propio, motivo obligatorio y confirmación;
  - si tiene cargos, la pantalla dice cuántos y su total antes de confirmar;
  - los cargos ligados a atenciones vuelven a quedar pendientes de cobro en otra cuenta, sin perderse;
  - nada se borra, y queda en auditoría.
- **Acción masiva "Anular cuentas vacías de más de N días"**, con vista previa.

## 6. No crear cuentas vacías

- Abrir la pantalla de cobro no debe crear una cuenta en la base. La cuenta nace al agregar la primera línea o al asociar un cliente.
- En la prueba de Miguel se crearon 4 cuentas vacías en un minuto (#2707 a #2710).

## 7. Revisar la numeración de `vta_cuentas.numero`

- En All Pets conviven cuentas 7, 8 y 9 con 588, 619, 631 y 2698.
- Confirma que el número sea por clínica y de dónde salen los saltos. Si hay dos caminos que asignan número, que quede uno solo.

## 8. Las dos listas se distinguen a simple vista

Regla "Todo lleva color" de la guía rectora.

- **Cuentas por cobrar:** fondo tenue en ámbar o naranja, borde lateral grueso, ícono de reloj y título "Cuentas por cobrar (N)". Cada fila muestra su total como "por cobrar".
- **Cobrado en esta sesión:** fondo tenue en verde o azul, borde lateral grueso, ícono de check y el total en el título. Cada fila muestra medio de pago y "cobrado".
- Colores de la paleta, legibles en modo claro y oscuro. El estado se repite en palabras.

## Nota

Miguel anuló por SQL 17 cuentas de prueba de All Pets (#7, #8, #9, #588, #619, #631, #633, #2698, #2703, #2704, #2705, #2707–#2711 y #2713) con `estado = 'anulada'`, y puede haber borrado las anuladas vacías. Tenlo en cuenta si algún verificador cuenta cuentas.

## Verificación y entrega

- **Pruebas de pantalla:**
  - la cuenta recién abierta aparece primera;
  - cada filtro reduce la lista;
  - el botón del aviso abre la cuenta;
  - un aviso de error se cierra solo;
  - anular con y sin cargos;
  - abrir el cobro sin cargar nada no crea cuenta;
  - las dos listas tienen su color y título.
- Pasa el chequeo de estado asignable.
- Manual de caja actualizado.
- Un commit por sección. Nada a producción ni a `main`.
