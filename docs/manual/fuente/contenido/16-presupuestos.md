---
id: presupuestos
titulo: Presupuestos y encargos
icono: plan
resumen: Lo que se le promete al cliente antes de que sea una venta: la cotización y el pedido especial.
bajada: Dos cosas que todavía no son una venta: lo que algo va a costar, y lo que se le pidió al proveedor para un cliente.
origen: sistema
modulo: ventas
---

## Para qué sirve

Dos pantallas que comparten una idea: **algo prometido que todavía no se cobró ni movió
inventario**.

- Un **[[presupuesto]]** es lo que algo va a costar, por escrito y antes de hacerlo, para que el
  dueño decida.
- Un **encargo** es un producto que la clínica le pidió al proveedor **para un cliente concreto**:
  una marca que no maneja, un alimento especial.

**Quién lo usa.** Recepción y caja arman presupuestos y encargos; el médico arma el presupuesto
desde la [[atención]].

## Antes de empezar

:::antes
- El módulo **ventas** habilitado.
- Los [servicios y productos del catálogo](cap:puesta-en-marcha#7-los-servicios-y-sus-precios) con
  su [[precio]].
- La [política **Vigencia de los presupuestos**](cap:puesta-en-marcha#11-las-politicas), que fija
  cuántos días vale uno por omisión.
:::

## Presupuestos

{{captura presupuestos-lista | **Caja › Presupuestos**.}}

La pantalla lo dice de entrada, y conviene leerlo: «Cotizaciones entregadas a los clientes. **No
son [[comprobante electrónico|comprobantes electrónicos]] y no afectan el inventario hasta
convertirse**».

### Armar un presupuesto

{{captura presupuesto-nuevo | **Nuevo presupuesto**.}}

:::pasos
1. En **Caja › Presupuestos**, presione **+ Nuevo presupuesto**.
2. Elija el **Cliente** y, si corresponde, el **Paciente**.
3. Ponga la **Vigencia en días**, o déjela y toma la de la clínica.
4. En **Qué se cotiza**, elija **Un servicio**, **Un producto** o **Texto libre**.
5. Elija el ítem, la **Cantidad**, el **Precio unitario** y el **Descuento** si lo hay. Puede
   agregar una **Nota de la línea**.
6. **+ Agregar línea** por cada cosa más.
7. Escriba las **Observaciones del presupuesto**.
8. **Crear el presupuesto**.
:::

:::importante
**El precio queda congelado durante la vigencia.** Si el precio del catálogo sube al día
siguiente, el presupuesto entregado sigue valiendo lo que decía. Pasada la vigencia, convertirlo
pregunta con qué precio cobrar.
:::

### Convertirlo en cargos

Cuando el cliente acepta, el presupuesto se **convierte**: sus líneas pasan a ser [[cargo|cargos]]
de la [[cuenta]] del cliente y de ahí se cobran en la caja. Recién en ese momento el inventario se
mueve.

### Estados de un presupuesto

| Estado | Qué significa |
|---|---|
| **Borrador** | Se está armando. El cliente todavía no lo vio |
| **Entregado al cliente** | Se le pasó. Corre la vigencia |
| **Aceptado** | El cliente dijo que sí |
| **Rechazado** | Dijo que no |
| **Vencido** | Se pasó la vigencia sin respuesta |
| **Convertido en cargos** | Sus líneas ya están en la cuenta del cliente |

El filtro **Los que vencen en 5 días** deja a la vista los que conviene volver a llamar.

## Encargos

{{captura encargos-lista | **Caja › Encargos**.}}

Un encargo pasa por cuatro momentos: se pide, llega, se le avisa al cliente y se entrega.

:::pasos
1. En **Caja › Encargos**, presione **Nuevo encargo**.
2. Elija el cliente, el producto y la cantidad. Si dejó un [[anticipo]], regístrelo.
3. Cuando se le pide al proveedor, márquelo como **Pedir**.
4. Cuando llega, márquelo **recibido**.
   > **Al marcarlo recibido se reserva el stock**, y lo reservado no se le puede vender a otro: el
   > intento falla nombrando al cliente que lo espera.
5. Llame al cliente y marque **Avisé al cliente**.
6. Cuando viene a buscarlo, **Entregar**.
   > Ahí se cobra, y el [[anticipo]] que haya dejado se aplica.
:::

### Estados de un encargo

| Estado | Qué significa |
|---|---|
| **Pendiente de pedir** | Se anotó y todavía no se le pidió al proveedor |
| **Recibido — avisar al cliente** | Llegó y el stock quedó reservado |
| **Entregado** | El cliente se lo llevó |
| **Cancelado** | No se concretó. La reserva se libera |

:::consejo
Los que están en **Recibido** son la lista de a quién hay que llamar. El aviso automático llega
con el [CRM](cap:crm?); mientras tanto, esa lista es el recordatorio.
:::

:::consejo
**Un presupuesto aceptado llega solo a la caja.** No hay que volver a buscarlo: aparece entre las
cuentas con origen **presupuesto**, lista para cobrar.
:::

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| El intento de vender un producto falla nombrando a un cliente | Ese stock está reservado por un encargo | Véndale otro, o hable con el cliente que lo espera |
| «No son comprobantes electrónicos y no afectan el inventario hasta convertirse.» | Es la aclaración de la pantalla | No es un error |
| Un presupuesto vencido al convertirlo pregunta por el precio | Se pasó la vigencia y el precio pudo cambiar | Elija con qué precio cobrar |

## Preguntas frecuentes

**¿El presupuesto se le puede mandar al cliente?**
Sí, desde el presupuesto. También se imprime.

**¿Un presupuesto rechazado se borra?**
No. Queda con su estado, que es lo que después permite ver cuántos se aceptan y cuántos no.

**¿Puedo cotizar algo que no está en el catálogo?**
Sí: **Texto libre**. Lo que no va a poder es descontar inventario, porque no hay producto.

**El cliente dejó un anticipo por el encargo y después lo canceló.**
El [[anticipo]] queda como [[saldo]] a favor suyo y se aplica a la próxima cuenta.

:::sedes
El [[presupuesto]] es del cliente, que es de la clínica, así que se arma en una sede y se cobra en
otra.

El **encargo** reserva stock de una [[bodega]] concreta, así que se entrega **donde se reservó**.
:::

## Relacionado

- [Caja y cobros](cap:caja)
- [Hospitalización y cirugía](cap:estancia)
- [Inventario](cap:inventario?)
- [Compras y proveedores](cap:compras?)
