# «DESPLEGADO» con una migración fallida — punto 1 de la cola del 3 de diciembre

Rama `integracion/2026-11-28`. **Sin despliegue propio**: se estrena en el despliegue del punto 3,
como pide la cola.

---

## 1. Por qué `set -euo pipefail` no alcanzaba

El guion tiene `set -euo pipefail` desde el primer día. El 4 de diciembre, desplegando `ebfbc72`, la
migración 236 falló y el guion siguió hasta el final y anunció **DESPLEGADO**.

El paso 5 era:

```sh
$SSH "... node dist/migrate.js 2>&1 | tail -15"
```

**Esa tubería no corre en ese intérprete.** Corre en el shell del servidor, al que `ssh` le pasa la
cadena entera. El `pipefail` de arriba gobierna el guion local y no al de allá; lo que `ssh` devuelve
es el código del último comando de la tubería remota, que es `tail`, y `tail` siempre sale 0.

**No se arregló poniendo `pipefail` del otro lado.** Se podía, y se descartó: `pipefail` es de bash y
el shell remoto es el de inicio de sesión del usuario. El día que sea `dash` el arreglo dejaría de
existir en silencio, que es la misma forma del defecto. Cada tubería remota que importa ahora
**guarda su salida en un archivo, se queda con `$?` y sale con ese código**, que funciona en
cualquier shell POSIX.

---

## 2. Las cuatro tuberías revisadas, no solo la del paso 5

| Paso | Tubería | Qué se hizo |
|---|---|---|
| **5. Migraciones** | `migrate.js 2>&1 \| tail -15` | **El defecto.** Guarda la salida, se queda con `$?`, sale con él, y tiene su propio camino de fallo que imprime «NO está desplegado» y corta con `exit 1` |
| **0. Espacio** | `df \| tail \| tr` | Si `df` fallaba, `tr` devolvía 0 y la cadena vacía, y el guion seguía con un número que no existe. Ahora el código es el de `df`, y además aborta si el valor viene vacío |
| **4. Compose** | `config \| grep` | El código era el del `grep`. Ahora un compose inválido imprime el error y aborta en el paso 4, no dos pasos más adelante |
| **6. Estado** | `ps \| grep \| awk` ×2 | **Se quedan como estaban, con `\|\| true` y el motivo escrito**: si la cadena falla, `awk` no imprime nada, la variable queda vacía y la comparación lo trata como «no está corriendo», que es la conclusión correcta cuando no se puede saber. El `\|\| true` está para que `set -e` no corte antes de llegar a esa conclusión |
| **7. Limpieza** | cinco tuberías | Se quedan como estaban: el bloque entero cierra con `\|\| echo "(la limpieza falló; no afecta al despliegue)"` |

Cuando la migración falla, el guion ahora imprime además cómo volver atrás y dónde está el respaldo
de antes de migrar.

---

## 3. La prueba

**`verificar_guion_de_despliegue.ts`**, nuevo, **16 aserciones**, enganchado a
`antes-del-despliegue`.

**No comprueba el guion leyéndolo y nada más.** Arma una **migración que falla de verdad** —un `.sql`
con una tabla que no existe, en un directorio temporal— y corre el `migrate.ts` **real** por las dos
formas:

| | Código de salida |
|---|---|
| Corrida directa | **1** |
| **La forma vieja** (`… \| tail -15`) | **0** ← el defecto, ejecutado y visto |
| **La forma nueva** | **1**, y el mensaje de error sigue apareciendo |
| La forma nueva sin nada por aplicar | **0** — no inventa fallos |

No toca la base: el `.sql` falla dentro de su transacción, `migrate.ts` hace ROLLBACK y la migración
**no queda registrada** (lo comprueba una aserción). El archivo vive en un temporal que se borra.

Después de eso, las aserciones sobre el guion: que el paso 5 use la forma nueva, que el camino de
fallo termine en `exit 1` **antes** del anuncio de DESPLEGADO, y que **ninguna tubería quede sin
declarar** de quién es su código de salida — con cinco formas aceptadas y su motivo, de modo que una
tubería nueva haga fallar el verificador hasta que alguien se pregunte lo mismo. El defecto no fue
una línea mal escrita: fue una tubería que pasó sin que nadie se hiciera esa pregunta.

También exige que **el encabezado siga citando la forma vieja**: sin esa cita, el próximo la vuelve a
escribir.

**Guarda vista fallar.** Devolviendo el paso 5 a la forma vieja, caen 5 aserciones: la de la forma
vieja, las dos de la forma nueva, la del `exit 1` y la del barrido de tuberías, que señala la línea
251 por su número.

---

## 4. Qué mirar

Nada en el navegador: esto es el guion de despliegue. Se ve en el **próximo despliegue** (el del
punto 3): el paso 5 tiene que seguir mostrando el final del registro de migraciones igual que antes,
y si alguna vez falla, cortar ahí sin imprimir `DESPLEGADO`.
