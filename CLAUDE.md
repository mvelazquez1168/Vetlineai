# Instrucciones del repositorio

Este repo contiene **Vetline Ai** (plataforma de asistencia clínica veterinaria con IA) y, en el
mismo backend y la misma base, **Vetline Clinic** (gestión de la clínica: expediente, agenda,
inventario, ventas y caja, facturación electrónica, campañas, dashboards y agente administrativo).

## Vetline Clinic — guía rectora

**Todo trabajo de Vetline Clinic se rige por `docs/prompts/vetline-clinic-00-guia-rectora.md`.**
Leela antes de empezar cualquier prompt de la serie `vetline-clinic-NN-*.md` y antes de tocar
código de los módulos de gestión. Fija la arquitectura no negociable (mismo repo/backend/base,
RLS forzada, `tenant_modulos`, transacciones cortas, reuso en vez de copia, reglas de dinero y
stock impuestas en la base), el modelo de dominio (el paciente como eje, la atención como bisagra,
línea de negocio en todo ingreso y salida), la experiencia de usuario, el orden de construcción y
cómo se trabaja.

Cuando un prompt puntual y la guía no coincidan, **gana el prompt puntual para ese alcance**, y la
diferencia se reporta para corregir la guía.

## Ningun despliegue sale sin correr los verificadores de lo que toca

Regla puesta el 12 de diciembre, despues de que el Reporte de Grooming estuviera **dos dias caido
con cualquier rango** —42P18, un parametro que la consulta no usaba— y de descubrir que
`verificar_reporte_grooming.ts` **ya lo atrapaba**: falla entero contra el codigo roto. No falto una
asercion. Falto correrlo.

- **Antes de desplegar**, correr los verificadores de **cada modulo que el cambio toca**. Para
  saber cuales son, `git diff --stat` contra lo que corre en produccion y de ahi a los
  `verificar_*` de esos modulos.
- **Sin `--transpile-only`**: esa bandera apaga el chequeo de tipos y ya tapo cuatro defectos
  reales.
- **El informe de despliegue dice cuales se corrieron y con que resultado**, con el numero de
  aserciones. «Corri los verificadores» no es un resultado; «30/30 en
  verificar_reporte_grooming.ts» si lo es.
- Si un verificador falla por algo **anterior** al cambio, se dice en el informe con la prueba de
  que es anterior —correrlo contra el commit de produccion— y se despliega igual. Lo que no se hace
  es desplegar sin saberlo.

## Regla que no tiene excepciones: la ventana de producción

**Entre las 07:00 y las 19:00 de Costa Rica no hay despliegues ni cambios de datos en
producción.** Es el horario en que Medicavet atiende, y una clínica con pacientes adentro no puede
quedarse sin sistema porque nosotros subimos algo.

Dentro de esa franja el trabajo es **en local**: construir, verificar y hacer commit. El despliegue
espera a las 19:00.

Qué queda afuera de la regla, porque no toca producción ni la interrumpe:

- leer producción (`SELECT`) para medir algo, cuando no hay otra forma de contestar la pregunta;
- trabajar en local, incluidos los cambios de datos en la base de desarrollo.

Y una consecuencia que ya costó una aclaración: **no se dice «desplegado» de algo que está nada más
que commiteado.** Si no se corrió `despliegue/desplegar.sh` y no se verificó la respuesta del sitio,
el estado es «hecho en local, sin desplegar». La hora de Costa Rica se lee con `date` a secas en
este shell (ver `docs/avance/` del 8 de diciembre): `TZ=` se ignora.

## No se despliega desde el arbol local sin comparar con el remoto

Regla puesta el 1 de enero, despues de que un despliegue mio **revirtiera en produccion** cuatro
commits que otra sesion habia subido a esta misma rama —entre ellos `136ae06`, la tarifa de IVA del
catalogo, ya desplegado por ellos—. Produccion estuvo ~20 minutos sin ese trabajo. Medicavet estaba
cerrada y no se perdio nada, pero la proxima vez puede no estarlo.

- **Antes de cada despliegue, `git fetch`** y comparar: `git log --oneline HEAD..origin/<rama>`. Si
  el remoto trae algo, **rebase primero** y se despliega desde ahi. Nunca desde el arbol local sin
  haber mirado.
- **Al terminar el rebase, revisar los numeros de migracion**: dos sesiones trabajando el mismo dia
  eligen el mismo numero. Paso con la 333 —`333_la_referencia_del_datafono_en_la_vista.sql` de la
  otra sesion y mi `333_punto_de_reorden_sugerido.sql`—.
- El informe de despliegue dice **desde que commit se desplego y que traia el remoto**.

## Nada que esté en produccion puede quedar solo en local

Regla permanente, puesta el 11 de diciembre despues de descubrir 68 commits sin subir, varios
de ellos ya corriendo en produccion. Un commit que solo existe en este disco no esta
respaldado, no lo ve nadie mas y no se puede revisar: si la maquina se pierde, se pierde
produccion con ella.

- **Despues de cada despliegue a produccion**, `git push` de la rama desplegada, **sin forzar**.
- **Al final de cada sesion o informe**, push de todo lo commiteado, aunque no se haya
  desplegado.
- **Antes de cada push**, comprobar que `datos-locales/` y cualquier archivo con datos reales
  siguen ignorados (`git check-ignore -v datos-locales/` y `git ls-files` sin nada real).
- **Cada informe lleva una linea**: «GitHub al dia: rama X, ultimo commit Y, 0 pendientes», o
  explica por que no.
- Las ramas de las otras sesiones —Multisede, Manual, Mayores— siguen la misma regla **con su
  propia rama**.

## Fuente de verdad del estado actual

`docs/relevamientos/modelo-compartido-gestion.md` — relevamiento verificado contra el código y
contra el esquema real de la base (entidades maestras, quién crea cada cosa, agenda, Keycloak,
multi-tenant, habilitación por tenant, Resend, despliegue, ficha del paciente, sistema de diseño y
riesgos de compartir la base). Consultalo antes de asumir qué existe.

Los cuatro `docs/inventario-*.md` están **desactualizados**: no los uses como fuente sin verificar
contra el código.

## Trabajo decidido y no hecho

`docs/BACKLOG.md` — lo aprobado que espera turno, con su fecha límite cuando la tiene. Es otra
cosa que los defectos: ahí está lo que falta, no lo que está mal.

## Defectos conocidos

`DEFECTOS_ABIERTOS.md` — defectos encontrados y **no corregidos**, con su criterio de cierre.
Incluye la regla de admisión R1: un resultado negativo de un verificador no es un defecto hasta que
alguien leyó la fuente y confirmó la ausencia.
