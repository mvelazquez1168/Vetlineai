# Vetline Clinic — Ajuste · Habilitar módulos por clínica desde el Administrador de plataforma · 1 dic 2026

> Prompt para Claude Code. **Se revierte la decisión del prompt 01, punto 2**, de que los módulos de Vetline Clinic solo se habiliten por comando (`habilitarModulo.ts`). El administrador general de la plataforma debe poder hacerlo con un clic. El comando se conserva como respaldo de operación.

## Principio de seguridad (se mantiene)

El motivo original era que **el rol de la aplicación de una clínica no pueda habilitarse módulos a sí mismo**. Eso no cambia:
- Solo el **administrador de plataforma** puede hacerlo, nunca un administrador de clínica.
- El endpoint vive en las rutas de plataforma, protegido por ese rol, y escribe con el pool administrativo del lado del servidor, igual que el comando.
- La pantalla "Estado de Vetline Clinic" de la clínica sigue siendo solo de lectura.

## 1. La pantalla

En el **Administrador de plataforma › Clínicas**, al abrir una clínica, va la pestaña **"Módulos"**:
- una tarjeta por módulo (`expediente`, `inventario`, `ventas`, `facturacion`, `crm`, `finanzas` y los que existan en `tenantModulos.ts`), con nombre, descripción corta e **interruptor**;
- estado actual, y quién y cuándo lo cambió por última vez;
- en la lista de clínicas, una columna con los módulos habilitados (chips de color) y un filtro por módulo.

## 2. Dependencias

- Releva y declara en un solo lugar, junto a `MODULOS`, qué módulo depende de cuál. Por ejemplo, ventas depende de inventario y expediente, y facturación depende de ventas. Anota en la bitácora el mapa final.
- **Al habilitar** un módulo con dependencias apagadas, la pantalla ofrece habilitarlas en el mismo paso: "Ventas necesita Inventario y Expediente: se habilitarán los tres".
- **Al deshabilitar** un módulo del que otros dependen, la pantalla avisa cuáles se apagarán con él y pide confirmación.
- Nunca puede quedar una combinación inválida. El backend lo valida también, no solo la pantalla.

## 3. Qué pasa al deshabilitar

- **No se borra ningún dato.** El menú y las rutas del módulo se ocultan para esa clínica, y el gate `requiereModulo()` responde como hoy.
- Los procesos automáticos del módulo (envíos, jobs de fidelización, recordatorios de paquetes, etc.) se detienen para esa clínica mientras esté apagado. Revisa que cada job respete el estado del módulo.
- Al volver a habilitarlo, todo reaparece como estaba.
- La confirmación dice qué se deja de ver y que los datos se conservan.

## 4. Efecto inmediato

El cambio se refleja en la clínica sin que sus usuarios vuelvan a iniciar sesión: al refrescar, el menú ya cambió. Si hoy los módulos se cachean en el token o en la sesión, usa invalidación o una consulta corta.

## 5. Auditoría

Cada cambio queda registrado con clínica, módulo, acción, usuario de plataforma, fecha y motivo opcional. Se ve en la pestaña Módulos y en la auditoría de plataforma.

## 6. El comando

`npm run habilitar-modulo` se conserva, usa la misma validación de dependencias y deja el mismo registro de auditoría ("origen: comando").

## Verificación y entrega

- **Pruebas de pantalla:**
  - el administrador de plataforma deshabilita Finanzas en All Pets y el menú de la clínica ya no lo muestra al refrescar;
  - lo vuelve a habilitar y los datos siguen ahí;
  - deshabilitar Inventario avisa que se apagan Ventas y Facturación;
  - un administrador de clínica no ve ni puede llamar al endpoint (prueba HTTP con su token: 403).
- Pasa el chequeo de estado asignable.
- Manual de plataforma actualizado.
- Commit. Nada a producción ni a `main`.
