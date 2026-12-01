# Vetline Clinic — Garantía · Una clínica solo con Vetline Ai conserva todas sus funciones · 1 dic 2026

> Prompt para Claude Code. **Va junto con la regresión de agentes por médico**, en el mismo trabajo y con la misma prioridad.

## Por qué

Al reorganizar la administración para Vetline Clinic se perdió al menos una función de Vetline Ai: la asignación de agentes a los médicos. Una clínica puede contratar **solo Vetline Ai**, sin ningún módulo de Vetline Clinic, y en ese caso todas las capacidades de Vetline Ai tienen que estar disponibles y a la vista. Esto no es un caso borde, es una configuración soportada del producto.

## 1. Montar el caso real

Crea o usa una clínica de prueba con **todos los módulos de Vetline Clinic deshabilitados** (con `npm run habilitar-modulo -- <tenant> <modulo> --deshabilitar`), con un administrador de clínica y un médico. Déjala sembrada como dato de demostración: «Clínica Solo Vetline Ai».

## 2. Inventario de funciones de Vetline Ai

Releva desde el historial y el código todas las funciones que Vetline Ai tenía antes de Vetline Clinic, y anota en la bitácora una tabla con:
- la función;
- dónde estaba antes (ruta o pantalla);
- dónde está hoy;
- si un administrador y un médico de la clínica «Solo Vetline Ai» llegan a ella desde la interfaz.

Como mínimo debe cubrir:
- **Personas y médicos:** invitar, roles, desactivar y **asignar agentes por médico**.
- **Agentes de IA:** activar y desactivar, cupos del plan y casos procesados.
- **Área de trabajo del médico:** agentes, casos y casos sin actividad.
- **Plan y consumo de IA:** consumo del mes, saldo, historial, **recargar**, **autorecarga**, **cambiar plan** y **exportar**.
- **Facturación de la suscripción** y medio de pago.
- **Notificaciones** a clientes: vacunas, desparasitaciones y citas.
- **Agenda** de Vetline Ai.
- **Pacientes y propietarios** con los datos básicos que pide Vetline Ai.
- **Reporte de atenciones.**
- **Apariencia y marca** de la clínica.
- Cualquier otra función que aparezca en el relevamiento.

## 3. Que todo sea alcanzable sin los módulos de Clinic

- **El menú se arma según los módulos habilitados.** Sin módulos de Clinic, el administrador ve un menú con todas las funciones de Vetline Ai de la tabla, y ninguna opción que lleve a una pantalla de un módulo apagado.
- **Ninguna ruta de Vetline Ai** puede depender de `requiereModulo()` de un módulo de Clinic. Si una pantalla de administración compartida (Personas, Clínica, Plan) mezcla partes de Clinic, esas partes se ocultan cuando el módulo está apagado y el resto sigue funcionando.
- **El área de trabajo** (`/workspace`) enlaza a la administración que corresponde: "Panel de administración" lleva a pantallas que existen para esa clínica.
- **Los mensajes de ayuda** nombran pantallas que existen. Ninguno remite a "Gestión de Médicos" ni a otra pantalla retirada.

## 4. Que no vuelva a pasar

- Agrega a `antes-del-despliegue` un verificador que, con la clínica «Solo Vetline Ai», recorra la tabla de funciones por HTTP y por lectura de las rutas del menú. Falla si alguna función queda sin entrada o devuelve un error por módulo apagado.
- La regla nueva de la guía rectora («Vetline Ai solo es una configuración soportada») aplica a todo cambio futuro.

## Verificación y entrega

- **Pruebas de pantalla** con la clínica «Solo Vetline Ai», como administrador:
  - asignar un agente a un médico;
  - ver el consumo;
  - abrir recargar, autorecarga y cambiar plan;
  - ver la facturación;
  - configurar notificaciones.
- **Como médico:** entrar al área de trabajo, ver sus agentes y abrir un caso.
- La tabla de funciones queda en `docs/reportes/` como referencia.
- Commit. Nada a producción ni a `main`.
