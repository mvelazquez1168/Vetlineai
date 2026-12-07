# V-015 — A la pantalla de cobro se llega por donde sea

**7 de diciembre de 2026.** Rama `integracion/2026-11-28`. Sin migración y sin backend nuevo: el
defecto era que la pantalla preguntaba la cosa equivocada.

---

## Qué pasaba

`Caja › Cobro` tomaba la sesión de caja **de la dirección**:

```ts
const sesionId = parametros.get("sesion") ?? "";
```

y el botón de cobrar vivía de eso:

```ts
disabled={!sesionId || !totales || totales.saldo <= 0}
```

**Dos caminos reales llegan ahí sin el parámetro**, y el segundo es el que duele:

1. el buscador {{Ctrl+K}} → **«Cobrar»** (`lib/comandos.ts`), que navega a `/ventas/cobro`;
2. **«Nueva venta»** en la pantalla del tiquete recién impreso (`TiqueteTermico.tsx`) — justo lo
   que el cajero aprieta después de cada venta.

Por cualquiera de los dos, con la caja abierta y una cuenta cargada, la pantalla decía **«Sin
sesión de caja: abra una para poder cobrar»** y **Cobrar (F4) quedaba muerto**. No era un aviso
cosmético: no había forma de cobrar sin volver a entrar por Caja del día.

## Qué se cambió

**La sesión abierta es un hecho de la clínica, no de la dirección.** Si la dirección la trae, se
usa —así el enlace sigue sirviendo para apuntar a una caja concreta—; si no la trae, **se
pregunta**, con la misma consulta que ya usa «Caja del día»:

```ts
ventasApi.cajas().then((r) =>
  setSesionId(r.cajas.find((c) => c.sesion_abierta)?.sesion_abierta ?? "")
);
```

No se duplicó nada: es el mismo endpoint y el mismo criterio que `CajaDelDia.tsx`.

**Y el aviso dejó de mentir medio segundo.** Mientras busca dice «Buscando la caja abierta…»;
«Sin sesión de caja» solo sale cuando de verdad no hay ninguna abierta. Un aviso que aparece y
desaparece solo enseña a ignorarlo.

## Lo que NO se cambió, a propósito

- **El botón sigue exigiendo una sesión.** Cobrar sin sesión de caja no es algo que haya que
  permitir: lo que estaba mal era no encontrarla, no exigirla.
- **Ni Ctrl+K ni «Nueva venta» pasan ahora el parámetro.** Se podría haber parchado cada camino
  agregándoselo, y habría sido la tercera copia de «cuál es la caja abierta» —y el cuarto camino
  que alguien agregue mañana volvería a fallar—. Lo que se arregló es la pantalla.

## Verificación

**En el navegador**, con la caja de la clínica abierta:

| Camino | Antes | Ahora |
|---|---|---|
| `/ventas/cobro?sesion=…` | sin aviso, Cobrar habilitado | igual |
| `/ventas/cobro` **sin parámetro** | **«Sin sesión de caja», Cobrar muerto** | sin aviso, Cobrar habilitado |

`tsc` del frontend y del backend limpios; cadena completa en verde.

## Manual

`docs/ayuda/caja-arqueo-vales-y-datafono.md`, sección **Cobrar**: dice que a la pantalla se llega
por los tres caminos, qué significa «Buscando la caja abierta…», y deja escrito que antes no era
así —para quien recuerde el comportamiento viejo y crea que todavía lo tiene.
