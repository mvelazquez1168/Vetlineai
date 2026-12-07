# Inventario del sistema — tarea M0.2

Levantado **en el navegador**, no leyendo el código: el menú se arma con tres cosas a la vez —los grupos de `AppShell`, los módulos habilitados de la clínica y los permisos del rol—, así que una lista sacada del código sería la de lo que *puede* aparecer. Esta es la de lo que **aparece**, con las ocho personas de Clinica Demo Vetline.

Se regenera con `cd docs/manual && npm run inventario` y después `node fuente/inventario-md.mjs`.

## Dónde entra cada rol

| Rol | Entra en | Opciones de menú que ve |
|---|---|---|
| Administrador | `/inicio` | 31 |
| Médico | `/workspace` | 16 |
| Recepción | `/agenda/calendario` | 12 |
| Caja | `/ventas/caja/2137f568-c9ad-47fe-8b6f-4a926b9ac816` | 12 |
| Farmacia | `/inventario` | 13 |
| Asistente técnico | `/agenda/calendario` | 9 |
| Estética | `/pacientes` | 8 |
| Contador | `/facturacion` | 12 |

## El menú, grupo por grupo, y quién ve cada opción

| Grupo | Opción | Lleva a | Admi | Médi | Rece | Caja | Farm | Asis | Esté | Cont |
|---|---|---|---|---|---|---|---|---|---|---|
| (sin título) | **Inicio** | `/inicio` | sí | sí | sí | sí | sí | sí | sí | sí |
|  | **Chat del equipo** | `/chat` | sí | sí | sí | sí | sí | sí | sí | sí |
| Clínica | **Agenda** | `/agenda` | sí | sí | sí | sí | — | sí | sí | — |
|  | **Pacientes** | `/pacientes` | sí | sí | sí | sí | sí | sí | sí | — |
|  | **Propietarios** | `/admin/propietarios` | sí | sí | sí | sí | sí | sí | sí | — |
| Comercial | **Caja** | `/ventas` | sí | sí | sí | sí | sí | — | — | sí |
|  | **CRM** | `/crm` | sí | — | sí | — | — | — | — | — |
|  | **App del cliente** | `/crm/app-cliente` | sí | — | — | — | — | — | — | — |
|  | **Facturación electrónica** | `/facturacion` | sí | sí | — | sí | sí | — | — | sí |
|  | **Inventario** | `/inventario` | sí | sí | — | sí | sí | sí | — | sí |
|  | **Medicamentos controlados** | `/inventario/controlados` | sí | sí | — | — | sí | — | — | — |
|  | **Finanzas** | `/finanzas` | sí | — | — | — | — | — | — | sí |
|  | **Resultados y rentabilidad** | `/finanzas/gestion` | sí | — | — | — | — | — | — | sí |
| Inteligencia | **Asesor de gestión** | `(abre un panel)` | sí | — | — | — | — | — | — | — |
|  | **Casos clínicos** | `/admin/casos` | sí | — | — | — | — | — | — | — |
|  | **Casos sin actividad** | `/admin/casos-sin-actividad` | sí | — | — | — | — | — | — | — |
|  | **Agentes IA** | `/admin/agentes` | sí | — | — | — | — | — | — | — |
| Administración | **Reportes** | `/reportes` | sí | sí | — | — | — | — | — | sí |
|  | **Iniciativas** | `/admin/iniciativas` | sí | — | — | — | — | — | — | — |
|  | **Fidelización** | `/admin/fidelizacion` | sí | — | sí | — | — | — | — | — |
|  | **Ventas y estacionalidad** | `/reportes/ventas-estacionalidad` | sí | — | — | — | — | — | — | sí |
|  | **Análisis** | `/reportes/analisis` | sí | — | — | — | — | — | — | — |
|  | **Personas** | `/admin/personas` | sí | sí | sí | sí | sí | sí | sí | sí |
|  | **Clínica** | `/admin/clinica` | sí | — | — | — | — | — | — | — |
|  | **Catálogos y cumplimiento** | `/admin/administracion` | sí | sí | — | — | sí | — | — | sí |
|  | **Envíos a clientes** | `/admin/envios` | sí | sí | sí | sí | sí | sí | sí | — |
|  | **Calidad de datos** | `/admin/calidad-datos` | sí | sí | sí | sí | sí | sí | sí | — |
|  | **Importar ventas de Digital Vet** | `/admin/importar-ventas` | sí | sí | sí | sí | sí | — | — | sí |
|  | **Migración y envíos** | `/admin/migracion` | sí | — | — | — | — | — | — | — |
|  | **Plan y suscripción** | `/admin/plan` | sí | — | — | — | — | — | — | — |
|  | **Estado de Vetline Clinic** | `/clinic` | sí | — | — | — | — | — | — | — |

Las abreviaturas de las columnas son, en orden: **Admi** Administrador, **Médi** Médico, **Rece** Recepción, **Caja** Caja, **Farm** Farmacia, **Asis** Asistente técnico, **Esté** Estética, **Cont** Contador.

## Las pantallas, con su título real y sus pestañas

Recorridas con el administrador, que es quien ve todo el menú.

| Ruta | Título en pantalla | Pestañas |
|---|---|---|
| `/inicio` | Clinica Demo Vetline |  |
| `/chat` | Chat del equipo |  |
| `/agenda/calendario` | Calendario | Calendario · Centro de comando · Lista de espera · Horarios · Analíticas · Notificaciones |
| `/agenda/centro-comando` | Centro de comando diario | Calendario · Centro de comando · Lista de espera · Horarios · Analíticas · Notificaciones |
| `/agenda/lista-espera` | Lista de espera | Calendario · Centro de comando · Lista de espera · Horarios · Analíticas · Notificaciones |
| `/agenda/horarios` | Configuración de horarios | Calendario · Centro de comando · Lista de espera · Horarios · Analíticas · Notificaciones |
| `/agenda/analiticas` | Analíticas y reportes | Calendario · Centro de comando · Lista de espera · Horarios · Analíticas · Notificaciones |
| `/agenda/notificaciones` | Notificaciones de la plataforma | Calendario · Centro de comando · Lista de espera · Horarios · Analíticas · Notificaciones |
| `/pacientes` | Pacientes |  |
| `/admin/propietarios` | Propietarios |  |
| `/admin/casos` | Casos clínicos |  |
| `/admin/casos-sin-actividad` | Casos sin actividad |  |
| `/admin/agentes` | Mis agentes |  |
| `/workspace` | Te damos la bienvenida |  |
| `/ventas` | Caja principal | Caja del día · Cuentas de clientes · Presupuestos · Encargos · Contingencia · Reportes · Configuración |
| `/ventas/cuenta-corriente` | Cuenta corriente del cliente | Caja del día · Cuentas de clientes · Presupuestos · Encargos · Contingencia · Reportes · Configuración |
| `/ventas/encargos` | Encargos | Caja del día · Cuentas de clientes · Presupuestos · Encargos · Contingencia · Reportes · Configuración |
| `/ventas/aprobaciones` | Aprobaciones | Caja del día · Cuentas de clientes · Presupuestos · Encargos · Contingencia · Reportes · Configuración |
| `/ventas/contingencia` | Contingencia | Caja del día · Cuentas de clientes · Presupuestos · Encargos · Contingencia · Reportes · Configuración |
| `/ventas/reportes` | Reportes de ventas | Caja del día · Cuentas de clientes · Presupuestos · Encargos · Contingencia · Reportes · Configuración |
| `/ventas/configuracion` | Configuración de la caja | Caja del día · Cuentas de clientes · Presupuestos · Encargos · Contingencia · Reportes · Configuración |
| `/ventas/presupuestos` | Presupuestos | Caja del día · Cuentas de clientes · Presupuestos · Encargos · Contingencia · Reportes · Configuración |
| `/ventas/cobro` | _(sin título)_ |  |
| `/inventario` | Catálogo | Catálogo · Movimientos · Kardex · Toma física · Compras · Precios · Servicios · Bodegas |
| `/inventario/servicios` | Servicios | Catálogo · Movimientos · Kardex · Toma física · Compras · Precios · Servicios · Bodegas |
| `/inventario/bodegas` | Bodegas | Catálogo · Movimientos · Kardex · Toma física · Compras · Precios · Servicios · Bodegas |
| `/inventario/precios` | Listas de precio | Catálogo · Movimientos · Kardex · Toma física · Compras · Precios · Servicios · Bodegas |
| `/inventario/movimientos` | Movimientos | Catálogo · Movimientos · Kardex · Toma física · Compras · Precios · Servicios · Bodegas · Recientes · Pendientes de aprobación (2) |
| `/inventario/kardex` | Kardex | Catálogo · Movimientos · Kardex · Toma física · Compras · Precios · Servicios · Bodegas |
| `/inventario/compras` | Compras | Catálogo · Movimientos · Kardex · Toma física · Compras · Precios · Servicios · Bodegas |
| `/inventario/conteos` | Toma física | Catálogo · Movimientos · Kardex · Toma física · Compras · Precios · Servicios · Bodegas |
| `/inventario/alertas` | Alertas de inventario | Catálogo · Movimientos · Kardex · Toma física · Compras · Precios · Servicios · Bodegas |
| `/inventario/controlados` | Medicamentos controlados | Catálogo · Movimientos · Kardex · Toma física · Compras · Precios · Servicios · Bodegas · Libro de control · Frascos abiertos · Por entregar · Arqueos · Sustancias y resguardo |
| `/inventario/sin-clasificar` | Productos sin clasificar | Catálogo · Movimientos · Kardex · Toma física · Compras · Precios · Servicios · Bodegas |
| `/inventario/venta-mostrador` | Venta de mostrador |  |
| `/facturacion` | Comprobantes electrónicos |  |
| `/facturacion/emitir` | Emitir un comprobante |  |
| `/facturacion/recibidos` | Comprobantes recibidos |  |
| `/facturacion/emisor` | Emisor y credenciales |  |
| `/facturacion/perfiles` | Perfiles de facturación |  |
| `/finanzas` | Finanzas | Cuentas por pagar · Gastos · Cuentas por cobrar · Cierre del día · Para el contador |
| `/finanzas/gestion` | Resultados y rentabilidad | Resultados · Rentabilidad · Flujo de caja · Presupuesto · IVA del período · Simulador |
| `/crm` | CRM | Hoy · WhatsApp · Oportunidades · Por recuperar · Segmentos · Campañas |
| `/crm/app-cliente` | App del cliente |  |
| `/reportes` | Reportes | Clínica · Médicos |
| `/reportes/analisis` | Análisis y correlaciones | Salud del negocio · Afinidad · Gasto asociado · Temporal · Ingresos por línea |
| `/reportes/ventas-estacionalidad` | Ventas y estacionalidad | Resumen · Estacionalidad · Día y hora · Tendencia · Proyección · Calendario de picos |
| `/admin/iniciativas` | Iniciativas |  |
| `/admin/fidelizacion` | Fidelización | Programas · Tablero · Voz del cliente · Encuesta · Paquetes · Referidos |
| `/admin/personas` | Personas | Personal · Invitaciones · Roles y permisos |
| `/admin/clinica` | Clínica | Datos · Apariencia · Salas y equipos · Agenda · Notificaciones y servicios de IA · Políticas |
| `/admin/administracion` | Administración de la clínica | Catálogos · Calendario de eventos · Personal y turnos · Comisiones · Cumplimiento · Auditoría · Procedimientos |
| `/admin/envios` | Envíos a clientes |  |
| `/admin/calidad-datos` | Calidad de datos | Posibles duplicados · Productos sin clasificar · Fichas por completar · Oportunidades sin precio · Tarifas y precios · De la migración |
| `/admin/importar-ventas` | Importar ventas de Digital Vet |  |
| `/admin/migracion` | Migración y envíos |  |
| `/admin/plan` | Plan y suscripción | Plan y consumo · Facturación de la suscripción |
| `/admin/reporte-atenciones` | Reporte de atenciones |  |
| `/admin/salas-y-equipos` | Salas y equipos |  |
| `/clinic` | Vetline Clinic |  |
| `/mi-perfil/calendario` | Mi calendario |  |
| `/mi-perfil/contrasena` | _(sin título)_ |  |

## Pantallas que reportaron algo mientras cargaban

No todas son defectos —varias son del servidor de desarrollo—, pero quedan anotadas:

- `/workspace`
  - HTTP 403 http://localhost:4300/api/workspace/me
  - consola: Failed to load resource: the server responded with a status of 403 (Forbidden)
  - HTTP 403 http://localhost:4300/api/workspace/agentes
  - consola: Failed to load resource: the server responded with a status of 403 (Forbidden)
  - HTTP 403 http://localhost:4300/api/workspace/me
  - consola: Failed to load resource: the server responded with a status of 403 (Forbidden)
- `/inventario/precios`
  - consola: Warning: Encountered two children with the same key, `%s`. Keys should be unique so that components maintain their identity across updates. Non-unique keys may cause children to be duplicated and/or o
  - consola: Warning: Encountered two children with the same key, `%s`. Keys should be unique so that components maintain their identity across updates. Non-unique keys may cause children to be duplicated and/or o
  - consola: Warning: Encountered two children with the same key, `%s`. Keys should be unique so that components maintain their identity across updates. Non-unique keys may cause children to be duplicated and/or o
  - consola: Warning: Encountered two children with the same key, `%s`. Keys should be unique so that components maintain their identity across updates. Non-unique keys may cause children to be duplicated and/or o
- `/crm/app-cliente`
  - HTTP 500 http://localhost:5191/api/app-cliente/publico/imagen/banners%2F6fe3d9f0-7823-4cd3-b48a-8a232ddff83b%2Fb4ef0cf6-01a6-4d16-966c-443645ed7670.webp
  - consola: Failed to load resource: the server responded with a status of 500 (Internal Server Error)
  - HTTP 500 http://localhost:5191/api/app-cliente/publico/imagen/banners%2F6fe3d9f0-7823-4cd3-b48a-8a232ddff83b%2F0079080c-350c-443b-8985-f19b9e511448.png
  - consola: Failed to load resource: the server responded with a status of 500 (Internal Server Error)
- `/mi-perfil/calendario`
  - consola: Failed to load resource: net::ERR_FAILED
  - consola: Error al cargar los avisos de consumo: ApiError: No se pudo conectar con el servidor. No se guardó nada; intente de nuevo.
    at pedir (http://localhost:5191/src/lib/api.ts:26:34)
    at async apiFet
