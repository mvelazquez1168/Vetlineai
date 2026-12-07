---
id: proceso-recepcion
titulo: Un día de recepción
icono: agenda
resumen: De la llamada que pide la cita hasta que el cliente sale con su comprobante.
bajada: El recorrido completo visto desde el mostrador, con las dos cosas que lo trancan si nadie las hace.
origen: sistema
modulo: expediente
---

## El recorrido

{{esquema proceso-dia-de-recepcion | Un día de recepción, de la cita al comprobante.}}

## Paso a paso, y dónde está cada cosa

| # | Qué se hace | Dónde | Detalle |
|---|---|---|---|
| 1 | **Agendar la cita** | Agenda › Calendario | [Agendar una cita](cap:agenda) |
| 2 | **Confirmación y recordatorio** | Salen solos | [Recordatorios y envíos](cap:envios) |
| 3 | **Marcar que llegó** | Agenda › Centro de comando | [Agenda y citas](cap:agenda) |
| 4 | **Atender** | Expediente | [Expediente y atención](cap:expediente) |
| 5 | **Cerrar la atención** | Expediente | [Expediente y atención](cap:expediente) |
| 6 | **Cobrar** | Caja › Caja del día | [Caja](cap:caja) |
| 7 | **Emitir el comprobante** | Sale del cobro | [Facturación electrónica](cap:facturacion) |
| 8 | **Programar lo que sigue** | Sale solo | [Preventivos](cap:preventivos) · [Recordatorios](cap:envios) |

## Las dos cosas que trancan el día

:::importante
**La atención sin cerrar.** Mientras el médico no cierre, **la cuenta no entra a caja y el
inventario no se descarga**. Es la causa número uno de que un cliente espere en el mostrador con
todo hecho y la caja en blanco. Aparece contada en la [bandeja del día](cap:reportes#la-bandeja-del-dia):
«10 atención(es) sin cerrar».

**El cliente sin identificar.** Una venta sin cliente cobra igual, pero después **no entra en
ningún análisis** ni dispara ningún recordatorio.
:::

## Cuando no sale así

| Lo que pasa | Qué hacer |
|---|---|
| El cliente llega sin cita | Agende en el momento, o cárguelo a la [lista de espera](cap:agenda) |
| No vino | Márquelo como inasistencia **con su motivo**: de ahí sale el reporte de inasistencias |
| Quiere mover la hora | Reprogramar avisa al cliente solo |
| Pide precio antes de decidir | Ármele un [presupuesto](cap:presupuestos), que después se convierte en cuenta |
| Paga una parte | El [[saldo]] queda en su [cuenta corriente](cap:caja) |
| Es la primera vez | Créelo como cliente y cargue la mascota antes de agendar: [Clientes y pacientes](cap:pacientes) |

## Relacionado

- [Agenda y citas](cap:agenda)
- [Clientes y pacientes](cap:pacientes)
- [Caja](cap:caja)
- [Una consulta completa](cap:proceso-consulta)
