# Vetline Clinic — Relevamiento para soporte de varias sucursales

> **Regla de alcance.** Solo relevamiento: **no modifiques código, no crees migraciones, no despliegues.**
> El resultado es un informe. La construcción va en enero (ver `backlog.md`, «IMPORTANTE · Soporte para
> varias sucursales»).

## Por qué

Vetline Clinic hoy supone un solo local por clínica. Miguel lo quiere vender a cadenas. Antes de
construir hay que saber exactamente dónde hace falta la sede y en qué orden introducirla, para no
rehacer caja, inventario, compras y controlados.

## Lo que tiene que tener el informe (`docs/reportes/relevamiento-sucursales-<fecha>.md`)

1. **Inventario de dónde el sistema supone un solo local**, módulo por módulo, con archivo y tabla:
   agenda (salas, médicos, horarios, pedir cita), caja y facturación (sesiones, arqueo, consecutivos y
   terminales de Hacienda por sucursal), inventario (bodegas, existencias, traslados, bodega central),
   medicamentos controlados (resguardo y libro por establecimiento: hoy cuelga de una bodega), compras,
   personal y permisos, precios, reportes y dashboards, estacionalidad, asesor, CRM, campañas y avisos,
   app del cliente, configuración de la clínica (dirección, teléfono, horario, logo).
2. **El modelo propuesto**: tabla de sedes, qué cuelga de la sede y qué sigue siendo de la clínica
   (clientes, pacientes y expediente son de la clínica; ¿precios?, ¿catálogo?), cómo se elige la sede
   activa en la interfaz, permisos por sede, y cómo queda una clínica de un solo local (una sede por
   defecto, sin cambios visibles).
3. **La migración de los datos existentes**: cómo cada clínica actual pasa a tener una sede por
   defecto sin perder nada, y qué pasa con Medicavet en producción.
4. **El orden de construcción** en etapas pequeñas que se puedan desplegar por separado, empezando por
   la base (sedes + sede por defecto) y siguiendo por lo que más depende: inventario y bodegas, caja y
   consecutivos, controlados, compras, agenda, reportes y asesor, CRM y app.
5. **Riesgos y decisiones de producto** que Miguel tiene que tomar (por ejemplo: precios por sede o
   únicos; un cliente que se atiende en dos sedes; reportes consolidados y por sede; facturación con
   un emisor y varias terminales o varios emisores).
6. **Estimación por etapa.**

**Al terminar el informe, detente.**
