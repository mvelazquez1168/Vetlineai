# Vetline Clinic — App del cliente: que se sienta de cada clínica

> **Regla de alcance.** Va **después de la fase 4**, en el mismo worktree y la misma rama. Haz solo esto
> y detente al terminar. No despliegues.

## El pedido de Miguel

La app funciona y sigue el recorrido, pero le faltan detalles estéticos que la hagan sentir **propia de
cada clínica**. Todo lo de abajo usa **los colores y el logo de la marca configurados por la clínica**
(el tema «Marca de la clínica» que ya existe), nunca colores fijos: Medicavet se tiene que ver Medicavet
y otra clínica, la suya.

## Lo que tiene que existir

1. **Una cinta de color de la marca en la parte superior** de cada pantalla: una franja con el color
   principal de la clínica (o un degradado suave entre el principal y el secundario) detrás del logo y el
   saludo en Inicio, y una más fina en las pantallas internas, junto al título y el botón de volver.
2. **La barra inferior de navegación con la marca**: el ícono y el texto de la pestaña activa en el color
   de la clínica, con un **indicador** (una cinta o píldora de color) que marque la pestaña activa, y un
   borde superior fino en el color de la marca. Las inactivas, en gris legible.
3. **El color de la marca en el sistema del teléfono**: `theme-color` del manifiesto y de la página con
   el color de la clínica (la barra de estado de Android y la de Safari toman ese color), y la pantalla de
   arranque con el logo y el color de la clínica.
4. **Ícono de la app** generado con el logo de la clínica sobre su color, en los tamaños que piden
   Android e iPhone (incluido el «maskable»), para que en la pantalla de inicio del teléfono se vea su
   marca y no la de Vetline.
5. **Contraste garantizado**: si el color de la clínica es claro, el texto sobre la cinta pasa a oscuro;
   si es oscuro, a blanco. Calculado (WCAG AA), no a ojo. Si la clínica no configuró colores, se usa el
   tema por defecto actual.
6. **Coherencia**: botones principales, chips de estado positivos y enlaces toman el color de la clínica
   donde hoy usan el verde azulado fijo del diseño, sin perder el contraste ni los colores de alerta
   (naranja y rojo siguen siendo de alerta, no de marca).

## Para que Miguel lo vea

Capturas de Inicio, una pantalla interna y la barra inferior **con dos marcas distintas**: la de la
Clinica Demo Vetline y una de prueba con un color claro (para ver el contraste). En el informe, dónde se
configuran los colores y el logo de la clínica.

## Pruebas y entrega

Verificador: el manifiesto y `theme-color` salen con el color de la clínica; el contraste del texto sobre
la cinta cumple AA con un color claro y uno oscuro; sin colores configurados, se usa el tema por defecto.
Cadena y build en verde. Informe. **Detente.**
