# Habilitar y deshabilitar módulos de Vetline Clinic

> Documento de **operación de plataforma**, no de la clínica. Lo lee quien administra Vetline, no
> quien trabaja en una veterinaria.

## Para qué sirve

Decidir qué módulos de Vetline Clinic tiene cada clínica: **expediente, inventario, ventas,
facturación, CRM y finanzas**. Es lo que se contrata y lo que se cobra.

Una clínica puede tener **solo Vetline Ai**, sin ningún módulo de Clinic. No es un estado a medias:
es una configuración soportada y la lista de clínicas lo muestra así.

## Quién puede hacerlo

**Solo el administrador de plataforma** —`super_admin` o `soporte_senior`—. Nunca un administrador
de clínica: si intenta llamar al endpoint con su sesión, recibe **403**.

Eso no es un detalle de permisos, es el motivo por el que esto estuvo primero solo en un comando: lo
que no puede pasar es que una clínica se habilite módulos a sí misma. La protección está en tres
lugares a la vez —el rol de la ruta, el pool administrativo del servidor y la pantalla de la clínica,
que es de solo lectura—.

## Paso a paso

1. **Administrador de plataforma › Clínicas** › abra la clínica.
2. Pestaña **Módulos**.
3. Cada módulo tiene su estado y su interruptor. Debajo dice **de qué se alimenta** y **qué se apaga
   con él**.
4. **Habilitar** o **Deshabilitar**. Si el cambio arrastra otros módulos, aparece la confirmación
   con la lista exacta y un campo de motivo.
5. El cambio queda en **Quién lo cambió**, con autor, fecha, origen y motivo.

## De qué se alimenta cada módulo

| Módulo | Se alimenta de |
|---|---|
| Expediente | — |
| Inventario | — |
| Ventas | Inventario, Expediente |
| Facturación | Ventas |
| CRM | Ventas, Expediente |
| Finanzas | Ventas, Inventario |

**Esto no es una lista de requisitos técnicos.** El relevamiento del 1.º de diciembre de 2026
encontró que **ninguna combinación está técnicamente prohibida**: un cargo de caja puede ser manual,
la facturación emite sin pasar por una cuenta y finanzas sin ventas muestra ceros.

Lo que la tabla describe es **de dónde saca sus datos cada módulo**. Encender ventas sin inventario
deja una caja donde todo se escribe a mano; encender finanzas sin ventas deja tableros en cero.
Ninguna de las dos cosas está bloqueada —hay clínicas que contratan una parte y nada más— y por eso
el sistema **ofrece, advierte y pide confirmación** en vez de impedirlo.

## Qué pasa al deshabilitar

- **No se borra ningún dato.** Las tablas quedan como están.
- El **menú y las rutas** del módulo se ocultan para esa clínica, y el backend responde que el
  módulo no está habilitado si alguien llega por una URL guardada.
- Los **procesos automáticos** del módulo se detienen para esa clínica: el recálculo nocturno de
  análisis y de estacionalidad deja de recorrerla.
- Al **volver a habilitarlo**, todo reaparece como estaba.

## Cuándo lo ve la clínica

**Al refrescar la pantalla, sin volver a iniciar sesión.** La sesión relee sus módulos de la base al
cargar.

> Hasta el 1.º de diciembre de 2026 esto no era cierto: los módulos se guardaban en el navegador y
> solo se refrescaban al iniciar sesión, así que habilitar uno no se veía hasta que alguien cerrara
> sesión. Con el módulo habilitándose por comando el efecto se notaba menos; con un interruptor en
> la pantalla, no se le puede pedir a la clínica que reentre.

## El comando, como respaldo

```
npm run habilitar-modulo <tenantId> <modulo> [--deshabilitar] [--si] [--motivo "texto"]
```

Pasa por **la misma función** que la pantalla: la misma validación de dependencias y el mismo
registro de auditoría, con `origen: comando`.

Sin `--si`, cuando el cambio arrastra otros módulos **imprime qué se va a arrastrar y no hace
nada**. Es el equivalente de la pantalla preguntando, y sirve igual para quien opera de madrugada
sin nadie a quien consultar.

## Preguntas frecuentes

**Apagué un módulo por error. ¿Perdí los datos?**
No. Vuelva a encenderlo y todo reaparece. Apagar solo esconde y detiene.

**¿Por qué me pregunta si quiero apagar tres módulos cuando toqué uno?**
Porque los otros dos se alimentan de él. La confirmación dice exactamente cuáles. Si solo quiere
apagar uno, apague el que se alimenta y no el que alimenta.

**Una clínica sin ningún módulo, ¿está mal configurada?**
No. Es una clínica que contrató **solo Vetline Ai**, y todas las funciones de Vetline Ai —agentes,
casos, informes— le siguen andando igual.

**¿Puedo habilitar facturación sin ventas?**
Sí, con la confirmación. Queda una clínica que emite comprobantes pero no cobra desde la caja: es
raro y está permitido, porque hay casos reales.
