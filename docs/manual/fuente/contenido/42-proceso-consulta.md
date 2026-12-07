---
id: proceso-consulta
titulo: Una consulta completa
icono: expediente
resumen: Lo que pasa adentro del consultorio, de abrir la atención al cobro y los avisos.
bajada: El recorrido del médico, con lo que cada paso deja hecho en otras pantallas sin que nadie lo pida.
origen: sistema
modulo: expediente
---

## El recorrido

{{esquema proceso-consulta-completa | Una consulta completa, de la apertura al aviso.}}

## Paso a paso, y dónde está cada cosa

| # | Qué se hace | Detalle |
|---|---|---|
| 1 | **Abrir la atención** | [Expediente y atención](cap:expediente) |
| 2 | **Motivo, signos y examen** | [Expediente y atención](cap:expediente) · se puede [dictar](cap:expediente) |
| 3 | **Pedir estudios** | [Laboratorio e imagen](cap:laboratorio) |
| 4 | **Recetar** | [Receta](cap:receta) |
| 5 | **Aplicar preventivos** | [Preventivos](cap:preventivos) |
| 6 | **Firmar y cerrar** | [Expediente y atención](cap:expediente) |
| 7 | **Cobrar y facturar** | [Caja](cap:caja) · [Facturación](cap:facturacion) |
| 8 | **Avisos** | [Recordatorios y envíos](cap:envios) |

## Lo que cada paso deja hecho en otro lado

| Al hacer esto… | …pasa esto, sin pedirlo |
|---|---|
| Anotar **el peso de hoy** | Las dosis de la receta se calculan con ese peso, no con el del año pasado |
| **Recetar** | La validación avisa de dosis fuera de rango y de [[alergia\|alergias]] **antes** de emitir |
| **Aplicar una vacuna** | Baja la [[existencia]], carga el [[cargo]] y **programa la próxima fecha** |
| **Cerrar la atención** | La cuenta entra a caja y el inventario se descuenta |
| **Cobrar** | Se emite el comprobante y se le manda al cliente |
| **Terminar** | Se programan el seguimiento de cortesía y los controles |

## Las reglas que bloquean

:::importante
La atención **no cierra** en dos casos, y son los únicos:

1. **Hay líneas de receta transcritas sin confirmar** por el médico. Ver
   [el pedido «cárgale esto»](cap:chat#cuando-el-medico-pide-cargale-esto).
2. **Un [[medicamento controlado]] sin dosis, [[lote]] o frasco.**

Todo lo demás que falte —un control sin agendar, un cargo sin cobrar— **avisa y deja seguir**,
porque es trabajo pendiente de otra persona.
:::

## Cuando no sale así

| Lo que pasa | Qué hacer |
|---|---|
| El resultado del laboratorio llega después | Entra al expediente cuando llega; la atención se puede cerrar antes |
| El cliente no quiere la receta impresa | La [receta](cap:receta) es un documento: queda emitida igual |
| Hay que cobrar antes de terminar | Se puede cobrar un [anticipo](cap:caja) |
| La mascota falleció | Márquelo en la ficha: **corta los diez avisos**, sin excepción |
| Hace falta una segunda opinión | Abra un [caso con IA](cap:caso-ia) desde el expediente |

## Relacionado

- [Expediente y atención](cap:expediente)
- [Receta](cap:receta)
- [Preventivos](cap:preventivos)
- [Un día de recepción](cap:proceso-recepcion)
- [Una cirugía](cap:proceso-cirugia)
