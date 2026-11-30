# 15b — Paquetes prepagados y referidos

**Fecha:** 2026-11-30 · **Rama:** `integracion/2026-11-28` · **Prompt:**
`docs/prompts/vetline-clinic-15b-paquetes-y-referidos.md`
**Verificación:** `verificar_paquetes_y_referidos_15b.ts` → **76 aserciones, TODO OK** (sin
`--transpile-only`). Regresiones en verde: 10b (103), 15a, 16b (64, actualizado a 30 preguntas),
banco de ayuda 55/55, `antes-del-despliegue` y `npm run build` del frontend.

---

## 1. La idea que ordena todo

> El cliente paga antes de recibir el servicio, así que la clínica **se lo debe** hasta
> entregarlo. Lo cobrado y no consumido es un **pasivo**, no una ganancia. El ingreso se reconoce
> **al consumir**, por el **valor de referencia** de la sesión.

El verificador lo mide como identidad, no como opinión: **lo cobrado − el pasivo = el ingreso
reconocido**, exactamente, en todos los estados del paquete.

De ahí bajan las decisiones del resto del informe.

---

## 2. Lo construido

### Base de datos

| Migración | Qué trae |
|---|---|
| **191** | 11 tablas (`fid_paquete_plantillas`, `fid_paquete_componentes`, `fid_paquetes`, `fid_paquete_saldos`, `fid_paquete_consumos`, `fid_paquete_operaciones`, `fid_paquete_categorias`, `fid_referidos_config`, `fid_codigos_referido`, `fid_referidos`, `fid_beneficios`), `vta_anticipos.vence_en`, el estado `vencido` del anticipo, los **8 permisos** del §C y 3 políticas |
| **192** | Los 5 tipos de correo nuevos en el CHECK de `correos_enviados` |
| **193** | Los tipos de evento de la línea de tiempo (paquete vendido, consumido, congelado, vencido; referido registrado y premiado) |
| **194** | La **pregunta 30** del asesor (16b), que esperaba a este prompt |

### Backend

`fidelizacion/paquetes.ts` (economía, versionado, restricciones, venta) ·
`consumoPaquetes.ts` (cobertura, elección del paquete, consumo) ·
`operacionesPaquetes.ts` (congelar, reactivar, extender, transferir, reembolso, cancelar, ajustar,
vencimientos) · `referidos.ts` (configuración, código, registro, calificación, beneficios,
embajadores, reporte) · `avisosPaquetes.ts` (4 avisos) · `categoriasPaquete.ts` ·
`finanzas/paquetesPrepagados.ts` (pasivo, ingreso reconocido, rentabilidad por plantilla) ·
~30 endpoints en `fidelizacion.routes.ts` · 4 pasos nuevos en `jobs/fidelizacion.job.ts` ·
`routes/referidoPublico.routes.ts` (la página pública, sin sesión) ·
2 herramientas nuevas del asesor en `asesor/herramientas.ts`.

### Frontend

| Pantalla | Dónde |
|---|---|
| Catálogo de paquetes + **constructor con su economía** | Fidelización › Paquetes › Catálogo |
| Paquetes vendidos, con filtros, detalle, historial y las 5 operaciones | Fidelización › Paquetes › Vendidos |
| Pasivo, ingreso reconocido y rentabilidad por plantilla | Fidelización › Paquetes › Pasivo y rentabilidad |
| Configuración del programa de referidos | Fidelización › Referidos › El programa |
| Conversión, costo, alertas de abuso y embajadores | Fidelización › Referidos › Embajadores y conversión |
| **Paquetes del cliente en la caja**: ver, usar línea por línea y vender | Caja, entre la cuenta y el total |
| Paquetes, beneficios, código y referidos del cliente | Ficha del cliente › Paquetes y referidos |
| **Insignia** «quedan 3 de 5 · vence 15 may» | Cabecera del paciente |
| Página pública del enlace | `/r/referido/:codigo`, sin sesión |

### Manual y datos de demostración

`docs/ayuda/paquetes-prepagados.md` y `docs/ayuda/referidos.md` (en el índice; el banco de ayuda
sigue en 55/55). `npm run demo:paquetes` siembra las tres plantillas del §A1, los cinco estados de
paquete, el crédito usado en caja y un embajador con dos premiados y uno pendiente.

---

## 3. Los defectos reales encontrados

### 3.1 El flujo de caja proyectado del 10b devolvía cero

`finanzas/flujoCaja.ts` filtraba `vta_cobros.estado = 'cobrado'`, y el CHECK de la tabla solo
admite `'aplicado'` y `'anulado'`. **No fallaba: devolvía cero.** La posición de caja derivada y la
venta semanal proyectada daban 0, así que la proyección mostraba solo lo comprometido —y un cero es
un número creíble en una clínica nueva, así que nadie lo habría notado—. El mismo error estaba en
tres consultas de `referidos.ts`, recién escritas. Lo encontró el verificador del 15b al insertar
un cobro de prueba y chocar contra el CHECK.

### 3.2 El consumo del paquete contaba el ingreso dos veces

Encontrado **al sembrar la demostración**, no leyendo. `consumir()` registraba el consumo contra el
cargo pero **no le bajaba el precio**. Como el ingreso de un cargo ahora suma el valor reconocido
del paquete (`finanzas/costos.ts`), la misma sesión se contaba dos veces: ₡10 000 como venta de
mostrador y ₡8 000 como ingreso del paquete.

Corregido: el cargo baja a **₡0** —el precio, no un descuento del 100 %, para no ensuciar los
reportes de descuentos con algo que la clínica no regaló— y solo si la cuenta sigue abierta; si ya
estaba cobrada, el consumo se registra igual y el aviso lo dice. Aserción §21 del verificador.

### 3.3 Un porcentaje con dos decimales que siempre son cero

«10.00 % de descuento» en el texto del beneficio: Postgres devuelve `10.00` y el texto se armaba
sin formatear.

### 3.4 Un tipo que mentía

`RestriccionIncumplida { motivo: string }` en `paquetes.ts`: la función devuelve `string[]`, no
objetos. Nadie usaba el tipo, pero el frontend lo copió y escribió `x.motivo ?? String(x)` para
cubrirse de las dos formas. Se borró el tipo y el cliente declara `string[]`
([[feedback-nombres-y-etiquetas-deben-describir-lo-real]]).

### 3.5 Un texto de pantalla que prometía otra cosa

La pantalla de referidos decía que un descuento por encima del tope de la clínica «se recorta al
tope». No: **se rechaza** con el número del tope en el mensaje. Corregido el texto, no el código:
rechazar es lo correcto.

---

## 4. Las decisiones

1. **El crédito a favor no es una tabla nueva**: es un `vta_anticipos` con `sesion_id` nulo. La
   caja ya sabe aplicar `anticipo` como medio interno, ya verifica el saldo y ya lo descuenta (el
   08b cerró ese defecto), y con `sesion_id` nulo el arqueo no lo cuenta como plata que entró. Lo
   único que le faltaba a la tabla era el **vencimiento**, y se agregó *nullable*: un anticipo que
   el cliente entregó en efectivo no vence; un beneficio que la clínica regaló, sí.
2. **Las plantillas se versionan.** Cambiar precio o componentes crea una versión nueva y los
   paquetes vendidos apuntan a la suya.
3. **El valor de referencia se congela al vender.** Con el paquete a ₡40 000 sobre ₡50 000 de
   lista, cada baño vale ₡8 000, y con eso se reconoce el ingreso y se calcula el reembolso.
4. **Primero el paquete que vence antes.** Al revés, el cliente perdería sesiones de uno mientras
   gasta las del otro.
5. **Usar el paquete es un botón, no un automatismo.** El cliente puede preferir pagar esta vez
   aparte y guardarse la sesión, y una línea que se pone en cero sola es lo que nadie nota hasta
   que el arqueo no cuadra.
6. **El intervalo mínimo se respeta y se puede autorizar con motivo**: es la indicación del
   producto, no una regla administrativa.
7. **Las cinco operaciones exigen motivo** (≥ 4 caracteres). Un paquete extendido tres veces sin
   motivo es un paquete que alguien regaló.
8. **Cancelar no devuelve dinero**: deja el paquete cancelado y el monto asentado. Entregarlo pasa
   por la caja o la facturación. Como crédito sí, porque eso no es entregar dinero: es reconocer
   una deuda.
9. **El tope de descuento de la clínica también rige en los referidos.** Si no, el programa sería
   la forma de saltearlo. La demostración lo respeta: siembra 10 % y no 20 %, porque el tope de la
   clínica de demostración es 10 % — **no se sube la política para que quepa el ejemplo**.
10. **El código del referido sale del id, no del azar.** El mismo cliente genera siempre el mismo
    código, así que dos pantallas no crean dos.
11. **La página pública expone menos que las páginas por token del 15a**, porque un código como
    LAURA-4821 es adivinable: solo el nombre de pila de quien refiere, el beneficio y los datos de
    la clínica. **No escribe nada**: abrir el enlace no registra al referido —si lo hiciera, el
    programa premiaría a quien reenvía mensajes—.
12. **El beneficio se otorga al calificar, no al registrar.** Otorgar al registrar sería regalarlo
    a quien se dio de alta y nunca volvió.
13. **El momento de facturación queda configurable y marcado** («Confirme esta opción con su
    contador»), como pide el §G: es una decisión fiscal, no de software.

---

## 5. Lo que la demostración destapó del entorno

- **La clínica de demostración tiene 273 cuentas abiertas** repartidas entre 37 de sus 42
  clientes, y al menos una con un cargo **sin código CABYS**. `abrirCuenta` —con razón— reutiliza
  la cuenta abierta del cliente, así que vender un paquete a uno de esos clientes metía el paquete
  en una cuenta vieja y el cobro arrastraba sus cargos a la misma factura: el facturador rechazó el
  comprobante entero. Por eso el sembrador **crea sus propios cinco clientes**. Queda anotado como
  defecto del dato de demostración, no del código: una cuenta abierta con un cargo sin CABYS es una
  factura que va a fallar en el mostrador el día que alguien la cobre.
- **El facturador abre su propia transacción** (`emitir` usa `conAlcanceTenant`), así que crear un
  cliente y cobrarle en la misma transacción falla con una violación de llave foránea sobre
  `fact_comprobantes.receptor_propietario_id`. Es la familia del «commit diferido» ya anotada en el
  repositorio; el sembrador separa las transacciones y lo deja escrito.

---

## 6. Lo que NO quedó hecho

| Qué | Estado | Por qué |
|---|---|---|
| **«Usar del paquete» en la atención** (§A3) | **Falta** | Está en la caja, que es donde el cargo existe. En la atención hay que engancharlo en `AccionesClinicas` y no se hizo. El consumo funciona; lo que falta es el botón en esa pantalla. |
| **Vender un paquete desde la atención** (§A2, «opcionalmente») | **Falta** | El backend lo soporta (`origen: "atencion"`, `atencionId`) y la plantilla tiene `venderEnAtencion`; falta la UI. |
| **Marca de paquete en la agenda** (§A4) | **Falta** | La cita no muestra todavía que el servicio tiene paquete. |
| **Transferir y ajustar desde la pantalla** | **Parcial** | Los endpoints están y el verificador los prueba; la pantalla de vendidos ofrece congelar, reactivar, extender y cancelar. Transferir y ajustar se hacen por API. |
| **Beneficios adicionales mientras el paquete esté vigente** (10 % en alimento) | **Parcial** | El campo `beneficios` existe en la plantilla y se guarda; la caja todavía no los aplica solos. |
| **Verificación en navegador** | **No hecha** | Nada de este prompt se abrió en un navegador: se verificó con el verificador, la API real, la base y los datos de demostración sembrados por el camino real (cuenta → cargo → cobro). |

---

## 7. Pendientes de Miguel

- **Confirmar con el contador** el momento de facturación de los paquetes (al vender o al
  consumir). Es lo único del prompt que el software deja abierto a propósito.
- **Mirar en el navegador** las tres pestañas de paquetes, las dos de referidos, la caja con un
  cliente con paquete y la página pública del enlace (`/r/referido/<código>` con un código de la
  demostración).
- **Decidir qué hacer con las 273 cuentas abiertas de la clínica de demostración**, y en
  particular con la que tiene un cargo sin CABYS.
- **Revisar el texto de la pregunta 30 del asesor** junto con las otras 29.
