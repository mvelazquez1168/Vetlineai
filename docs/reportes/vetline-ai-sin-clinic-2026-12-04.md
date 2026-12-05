# Vetline Ai sin Vetline Clinic conserva todas sus funciones — punto 20

**Fecha:** 2026-12-04 · **Rama:** `integracion/2026-11-28`

---

## El requisito, y por qué no es teórico

Una clínica que contrata **solo Vetline Ai** —todos los módulos de Clinic apagados— tiene que
conservar lo que pagó: agentes por médico, casos, consumo de IA, recargas, planes, facturación de
la suscripción y notificaciones.

No es una hipótesis: **VetGlobal, en producción, no tiene ni una fila en `tenant_modulos`**, y
Medicavet tampoco las tenía hasta hace unos días. Vetline Clinic se construyó sobre el mismo
backend y la misma base, y cada módulo nuevo agregó su `requiereModulo(...)`. El riesgo no es que
algo de Clinic se vea de más: es que algo de **Vetline Ai** pase a depender de un módulo que esa
clínica no contrató, y que el síntoma aparezca en su pantalla.

## Qué se encontró

**Nada roto.** Con una clínica sin un solo módulo, las 18 llamadas de Vetline Ai responden y
ninguna contesta `MODULO_NO_HABILITADO`; las cinco de Clinic contestan 403 con ese código, que es
exactamente lo que tienen que hacer; el menú no ofrece ninguna entrada de Clinic y la pantalla de
Inicio no se ofrece cuando no hay nada que resumir.

Lo que sí dejó este punto es **la prueba que lo dice**, y que de ahora en más falla si alguien
mete una dependencia nueva.

## El verificador

`backend/src/scripts/verificar_vetline_ai_solo.ts`, **sin `--transpile-only`**, en
`antes-del-despliegue` como paso `vetline-ai-solo`. **54 aserciones.**

Monta una clínica de prueba **sin ninguna fila en `tenant_modulos`**, con su suscripción y dos
sesiones reales —un médico y una administradora, con token de Keycloak de verdad, por el mismo
camino que `acceso-por-rol`: invitación, aceptación, token—.

### 1. Vetline Ai responde (18 endpoints)

| Qué | Endpoint |
|---|---|
| La sesión | `/auth/me` (médico y administradora) |
| Los agentes del médico | `/workspace/agentes` |
| Sus casos y sus pacientes | `/workspace/casos?agenteId=…`, `/workspace/pacientes` |
| Su consumo de IA | `/workspace/consumo` |
| Clientes y pacientes | `/propietarios?buscar=`, `/pacientes?buscar=` |
| Catálogos | `/razas?especie=canina`, `/medicamentos?buscar=` |
| La campana | `/notificaciones` |
| El chat del equipo | `/chat/conversaciones` |
| Personal y agentes | `/admin/medicos`, `/admin/agentes` |
| Plan, consumo, suscripción y cupos | `/admin/plan-consumo`, `/admin/estado-suscripcion`, `/admin/cupos` |
| Planes y pagos | `/planes`, `/pagos/metodos`, `/pagos/paquetes-recarga`, `/pagos/recargas` |

Cada uno con **dos** aserciones: que no conteste `MODULO_NO_HABILITADO` —se mira el **código**, no
el número, porque un 403 por permiso es otra cosa— y que **responda de verdad**, ni 404 ni 500.

### 2. Y lo de Clinic sigue cerrado

Caja, inventario, finanzas, facturación electrónica y la bandeja del CRM: **403
`MODULO_NO_HABILITADO`**. Sin esta mitad, el verificador pasaría igual el día que alguien le saque
el `requiereModulo` a un router entero.

### 3. El menú

Se lee `AppShell.tsx` y se exige que **toda opción de un área de Clinic declare su `modulo`**: sin
esa declaración la opción se muestra siempre, y la clínica vería una pantalla que su plan no
incluye. Se comprueba además que ningún `modulo:` del menú esté inventado —uno que no exista en el
backend se mostraría siempre— y que «Inicio» solo se ofrezca cuando hay algún módulo.

**La guarda se vio fallar**: con una opción `/ventas/prueba-falsa` sin `modulo:` metida a mano en
`AppShell.tsx`, el verificador la señaló por nombre. Después se restauró el archivo.

## Dos cosas que esta prueba aprendió de sí misma

1. **Un 404 no es un «pasó».** La primera versión listaba `/admin/consumo`, `/admin/suscripcion`,
   `/informes` y `/recetas`: **ninguna de las cuatro es una ruta de este backend**. Las cuatro
   contestaban 404 «no existe» y las cuatro aserciones daban OK sin haber probado nada. Se
   cambiaron por las reales —medidas en los routers— y se agregó la aserción que exige una
   respuesta entre 200 y 399.
2. **El médico invitado no nace con agentes, y está bien.** La prueba daba por hecho lo contrario y
   falló con cero. La asignación automática existe **solo para el médico que registra la clínica**
   (`asignarAgenteAlRegistrante`, documentado así desde agosto); al que entra por invitación se los
   asigna el administrador. El fixture ahora hace eso: habilita un agente en la clínica y se lo
   asigna con `actualizarAccesosMedico`, la misma función que usa la pantalla del administrador —y
   comprueba que eso funcione **sin ningún módulo de Clinic**.

También quedó claro que **una clínica sin suscripción no existe**: sin ella, `/admin/plan-consumo`,
`/admin/cupos` y `/workspace/consumo` contestan 404 «no se encontró la suscripción». No es un
defecto; es que el fixture tenía que parecerse a una clínica de verdad.

## Lo que NO se verificó

- **No hubo pasada por navegador.** El menú se comprueba leyendo su lista en el código, que es más
  completo que mirar una pantalla, pero no es lo mismo que verlo.
- **No se tocó ninguna clínica de producción.** La prueba crea la suya y la borra.
