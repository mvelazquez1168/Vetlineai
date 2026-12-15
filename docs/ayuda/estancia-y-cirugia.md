<!-- ayuda preguntas="cómo registro una hospitalización|cómo marco que un paciente quedó internado|cómo doy de alta a un internado|dónde veo quién está internado|cómo cobro una cirugía" -->
# Estancia y cirugía

## Para qué sirve

Llevar al paciente que **se queda**: la cirugía, la internación y todo lo que se le hace mientras
está adentro, cargado a su cuenta a medida que pasa.

## Cuándo se usa

Desde que el paciente entra a quirófano o queda internado, hasta que se va de alta.

## Quién puede usarla

El médico abre y cierra la atención; el resto del equipo carga lo que se le va haciendo, si tiene
el permiso de cargar ítems en una atención abierta.

## Paso a paso

1. **Antes**: ármele un [presupuesto](presupuestos.md) y hágalo
   [firmar el consentimiento](consentimientos-firma.md). Las dos cosas van **antes**, no después.
2. Abra la **atención** del paciente y márquela como **estancia**.
3. Durante la internación, cargue lo que se le hace: insumos, medicación, estudios, días de
   estancia. Cada cosa entra en su cuenta y descuenta inventario.
4. **Dar el alta**, con las indicaciones y el control.
5. La cuenta se cobra en [caja](caja-arqueo-vales-y-datafono.md), menos el anticipo si lo hubo.

## Un ejemplo con números

Una castración con internación de un día:

```
Consentimiento informado para anestesia · firmado por Ana María Rodríguez · 26 nov 2026
Castración de perro                                        ₡85 000
Insumos del quirófano (alcohol, algodón, jeringas)            ₡725
Día de estancia                                            ₡18 000
Anticipo recibido                                         -₡40 000
Por cobrar                                                 ₡63 725
```

## Qué pasa después

- Lo que se carga **sale de una bodega** y descuenta existencia.
- Si se usó un [medicamento controlado](medicamentos-controlados.md), queda su asiento en el libro
  **y la atención no cierra sin su dosis, su lote y su frasco**.
- El paciente internado aparece en **En la clínica ahora**, en Inicio y en la caja.

## Preguntas frecuentes y errores comunes

**El paciente lleva horas adentro y el sistema dice «sin salida registrada».**
Es el aviso de **En la clínica ahora**: si ya se fue, **Marcar salida**; si se quedó internado,
márquelo como estancia desde su atención.

**La cirugía se complicó y va a costar más de lo presupuestado.**
Avísele al dueño antes. Un presupuesto superado sin aviso es un reclamo seguro.

**Sobró anestésico en la jeringa.**
Se registra como **merma, con testigo**. Sin eso el libro de controlados no cuadra nunca.

**El dueño no puede venir a firmar.**
El consentimiento tiene una **página pública de un solo uso** que se le manda.

**¿Puedo cobrar antes de que se vaya?**
Sí: un **anticipo**. El saldo queda en su cuenta y se termina de cobrar al alta.
