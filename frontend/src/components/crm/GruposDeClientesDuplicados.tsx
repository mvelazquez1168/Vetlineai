import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Badge, Button, Card, CardDescription, CardTitle, useToast } from "../ui";
import { crmApi, GrupoDeClientes } from "../../lib/crmApi";

// =====================================================================
// GRUPOS DE CLIENTES DUPLICADOS — punto 4 de la cola del 16/12
// =====================================================================
//
// EL BACKEND YA ESTABA DESPLEGADO desde `98c2b89` y no tenía pantalla.
// Por la §12 de la guía rectora, una función a la que no se llega no
// existe: `gruposDeClientesDuplicados` y `unir-grupo` llevaban un día
// corriendo en producción sin que nadie pudiera usarlos.
//
// POR QUÉ GRUPOS Y NO PARES, que es lo que esta misma pantalla mostraba
// para clientes: tres fichas de la misma persona producen tres pares
// sueltos, y unirlos de a dos deja la tercera apuntando a una ficha ya
// absorbida —el backend la rechaza y el usuario no entiende por qué—. El
// endpoint une **todas contra la que queda**, de a una, y para en la
// primera que falle.
//
// LA ELECCIÓN SIGUE SIENDO CAMPO POR CAMPO, que es el argumento de la
// pantalla de pares y no se pierde acá: el duplicado típico tiene la
// cédula en la ficha vieja y el teléfono actual en la nueva. Lo que se
// elige son dos cosas distintas: **cuál ficha queda** (es la que
// conserva el id, y por lo tanto los enlaces) y **con qué dato se queda
// en cada campo**.
// =====================================================================

const COLOR_CONFIANZA: Record<string, "success" | "warning" | "error" | "neutral"> = {
  alta: "success",
  media: "warning",
  baja: "neutral",
  // CONTRADICTORIO NO ES «BAJA»: dos fichas que coinciden en el nombre y
  // traen cédulas distintas no son poco probables, son **probablemente
  // dos personas**. Va en rojo y sin botón de unir.
  contradictorio: "error",
};

/** Los campos que se eligen uno por uno, con su etiqueta. */
const CAMPOS: Array<{ campo: "nombre" | "telefono" | "email" | "direccion"; etiqueta: string }> = [
  { campo: "nombre", etiqueta: "Nombre" },
  { campo: "telefono", etiqueta: "Teléfono" },
  { campo: "email", etiqueta: "Correo" },
  { campo: "direccion", etiqueta: "Dirección" },
];

export function GruposDeClientesDuplicados({
  puedeUnir,
  onConteo,
  onUnido,
}: {
  /** Unificar es del administrador, igual que lo exige el backend. */
  puedeUnir: boolean;
  /** Cuántos grupos hay, para que la pestaña lo muestre. */
  onConteo?: (n: number) => void;
  onUnido?: () => void;
}) {
  const toast = useToast();
  /**
   * «UNIR FICHAS» DESDE LA COLA DE LA MIGRACIÓN — Miguel, 17/12 04:0x.
   *
   * El aviso de «Posibles duplicados» de la cola de la importación no
   * tenía forma de unir. Ahora trae un botón que llega acá con
   * `?unir=<idA>,<idB>` y esta pantalla **abre sola ese grupo**.
   *
   * No une: deja la vista previa de siempre abierta, con la ficha
   * sugerida y los campos precargados. Unir mueve historia clínica y se
   * decide mirando los dos lados.
   */
  const [parametros] = useSearchParams();
  const pedidas = (parametros.get("unir") ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const [noEncontrado, setNoEncontrado] = useState(false);
  const [grupos, setGrupos] = useState<GrupoDeClientes[]>([]);
  const [enEspera, setEnEspera] = useState<Array<{ nombre: string; motivo: string }>>([]);
  const [cargando, setCargando] = useState(true);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [queQueda, setQueQueda] = useState<string | null>(null);
  const [elegido, setElegido] = useState<Record<string, unknown>>({});
  const [trabajando, setTrabajando] = useState(false);

  const cargar = () => {
    setCargando(true);
    crmApi
      .duplicadosClientesGrupos()
      .then((r) => {
        setGrupos(r.grupos);
        setEnEspera(r.enEspera ?? []);
        onConteo?.(r.grupos.length);
        // EL GRUPO QUE PIDIÓ LA URL, ABIERTO. Tiene que contener a LAS
        // DOS fichas: una sola coincidencia abriría un grupo que quizá no
        // es el que la persona venía a resolver.
        if (pedidas.length >= 2) {
          const suyo = r.grupos.find((g) =>
            pedidas.every((id) => g.fichas.some((x) => x.id === id))
          );
          if (suyo) abrirGrupo(suyo);
          // SE DICE CUANDO NO ESTÁ, en vez de dejar la lista como si el
          // botón no hubiera hecho nada: pasa cuando alguien ya marcó
          // «No son la misma persona», o cuando las dos fichas no
          // comparten ninguna de las cuatro señales del sistema.
          else setNoEncontrado(true);
        }
      })
      .catch((e: Error) => toast.error(e.message))
      .finally(() => setCargando(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(cargar, []);

  /**
   * Al abrir un grupo se precargan la ficha sugerida y, por cada campo,
   * **el primer valor que no esté vacío**. Así el caso corriente —una
   * ficha tiene el dato y la otra no— ya viene resuelto y solo hay que
   * tocar lo que de verdad está en disputa.
   */
  const abrirGrupo = (g: GrupoDeClientes) => {
    setAbierto(g.clave);
    setQueQueda(g.sugeridaId);
    const valores: Record<string, unknown> = {};
    for (const { campo } of CAMPOS) {
      const conDato = g.fichas.find((f) => f[campo]);
      if (conDato) valores[campo] = conDato[campo];
    }
    setElegido(valores);
  };

  const unir = async (g: GrupoDeClientes) => {
    const sobrevivienteId = queQueda ?? g.sugeridaId;
    const absorbidosIds = g.fichas.map((f) => f.id).filter((id) => id !== sobrevivienteId);
    if (absorbidosIds.length === 0) return;
    setTrabajando(true);
    try {
      const r = await crmApi.unirGrupoDeClientes({ sobrevivienteId, absorbidosIds, elegido });
      // LO QUE SE MOVIÓ, SUMADO POR TABLA. El endpoint devuelve un
      // resultado por ficha absorbida; mostrar tres líneas de «1 de
      // pacientes» no dice nada, el total sí.
      const movido: Record<string, number> = {};
      const conflictos: string[] = [];
      for (const d of r.detalle) {
        for (const [tabla, n] of Object.entries(d.movido)) {
          movido[tabla] = (movido[tabla] ?? 0) + n;
        }
        conflictos.push(...d.conflictos);
      }
      const resumen = Object.entries(movido)
        .map(([tabla, n]) => `${n} de ${tabla}`)
        .join(", ");
      toast.exito(
        `Unidas ${r.unidas + 1} fichas en una.` +
          (resumen ? ` Se movieron ${resumen}.` : "") +
          (conflictos.length ? ` ${[...new Set(conflictos)].join(" ")}` : "")
      );
      setAbierto(null);
      cargar();
      onUnido?.();
    } catch (e) {
      // El 409 del backend trae el motivo en castellano: se muestra tal
      // cual, sin volver a traducirlo.
      toast.error((e as Error).message);
    } finally {
      setTrabajando(false);
    }
  };

  const noSonElMismo = async (ids: string[]) => {
    setTrabajando(true);
    try {
      await crmApi.descartarDuplicado("clientes", { ids });
      toast.exito("Anotado: no se va a volver a sugerir.");
      setAbierto(null);
      cargar();
      onUnido?.();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTrabajando(false);
    }
  };

  if (cargando) return <p className="text-sm text-text-muted">Buscando grupos…</p>;

  return (
    <div className="space-y-3">
      {noEncontrado && (
        <Card>
          <CardTitle>Esas dos fichas no están propuestas como la misma persona</CardTitle>
          <CardDescription>
            Vino de un aviso de la migración, pero acá no aparecen juntas. Puede ser porque alguien
            ya marcó «No son la misma persona», o porque no comparten ninguna de las cuatro señales
            del sistema —identificación, teléfono, correo o nombre—. Si de verdad es la misma
            persona, el camino es corregirle el dato que falta a una de las dos y volver.
          </CardDescription>
        </Card>
      )}
      {enEspera.length > 0 && (
        <Card>
          <CardTitle>En espera de una confirmación</CardTitle>
          <CardDescription>
            Estos grupos no se proponen hasta que alguien de la clínica lo confirme.
          </CardDescription>
          <ul className="mt-2 space-y-1 text-sm text-text-secondary">
            {enEspera.map((e) => (
              <li key={e.nombre}>
                <strong className="text-text-primary">{e.nombre}</strong> — {e.motivo}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {grupos.length === 0 ? (
        <Card>
          <CardTitle>No hay clientes repetidos</CardTitle>
          <CardDescription>
            Ninguna persona tiene más de una ficha según los cuatro criterios del sistema:
            identificación, teléfono, correo y nombre normalizado. Es la respuesta buena.
          </CardDescription>
        </Card>
      ) : (
        grupos.map((g) => {
          const estaAbierto = abierto === g.clave;
          const elegida = estaAbierto ? (queQueda ?? g.sugeridaId) : g.sugeridaId;
          const contradictorio = g.confianza === "contradictorio";
          return (
            <Card key={g.clave}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle>
                    {g.fichas[0]?.nombre ?? g.clave}{" "}
                    <span className="text-sm font-normal text-text-muted">
                      · {g.fichas.length} fichas
                    </span>
                  </CardTitle>
                  <CardDescription>{g.porque}</CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={COLOR_CONFIANZA[g.confianza] ?? "neutral"}>
                    confianza {g.confianza}
                  </Badge>
                  {g.ventasPorEnlazar > 0 && (
                    <Badge
                      variant="info"
                      title="Ventas importadas que quedaron sin ficha y que al unir el grupo pasarían a este cliente."
                    >
                      {g.ventasPorEnlazar} venta(s) por enlazar
                    </Badge>
                  )}
                  <Button variant="secondary" onClick={() => (estaAbierto ? setAbierto(null) : abrirGrupo(g))}>
                    {estaAbierto ? "Cerrar" : "Revisar"}
                  </Button>
                </div>
              </div>

              {estaAbierto && (
                <div className="mt-4 space-y-4">
                  {/* 1. CUÁL FICHA QUEDA */}
                  <div>
                    <p className="text-sm font-semibold text-text-primary">
                      1 · ¿Cuál ficha queda?
                    </p>
                    <p className="mb-2 text-sm text-text-secondary">
                      Las demás pasan a apuntar a esa, con toda su historia: mascotas, atenciones,
                      ventas y consentimientos.
                    </p>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-left text-text-muted">
                            <th className="py-1 pr-3">Queda</th>
                            <th className="py-1 pr-3">Nombre</th>
                            <th className="py-1 pr-3">Identificación</th>
                            <th className="py-1 pr-3">Teléfono</th>
                            <th className="py-1 pr-3">Correo</th>
                            <th className="py-1 pr-3">Mascotas</th>
                            <th className="py-1 pr-3">Ventas</th>
                            <th className="py-1">Creada</th>
                          </tr>
                        </thead>
                        <tbody>
                          {g.fichas.map((f) => (
                            <tr
                              key={f.id}
                              className={
                                f.id === elegida
                                  ? "bg-primary/5"
                                  : "border-t border-black/5"
                              }
                            >
                              <td className="py-1.5 pr-3">
                                <input
                                  type="radio"
                                  name={`queda-${g.clave}`}
                                  checked={f.id === elegida}
                                  onChange={() => setQueQueda(f.id)}
                                  aria-label={`Que quede la ficha de ${f.nombre}`}
                                />
                              </td>
                              <td className="py-1.5 pr-3 text-text-primary">
                                {f.nombre}
                                {f.id === g.sugeridaId && (
                                  <span
                                    className="ml-2 text-xs text-text-muted"
                                    title="La que más historia tiene. En Medicavet la ficha vieja suele ser la vacía."
                                  >
                                    (sugerida)
                                  </span>
                                )}
                              </td>
                              <td className="py-1.5 pr-3">{f.numeroIdentificacion ?? "—"}</td>
                              <td className="py-1.5 pr-3">{f.telefono ?? "—"}</td>
                              <td className="py-1.5 pr-3">{f.email ?? "—"}</td>
                              <td className="py-1.5 pr-3">{f.pacientes}</td>
                              <td className="py-1.5 pr-3">{f.ventas}</td>
                              <td className="py-1.5">{f.creadoEn?.slice(0, 10) ?? "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* 2. CON QUÉ DATO SE QUEDA EN CADA CAMPO */}
                  <div>
                    <p className="text-sm font-semibold text-text-primary">
                      2 · ¿Con qué dato se queda en cada campo?
                    </p>
                    <p className="mb-2 text-sm text-text-secondary">
                      Viene precargado el primer valor que no está vacío. La identificación no se
                      elige: no puede haber dos distintas en un grupo que se une.
                    </p>
                    <div className="space-y-2">
                      {CAMPOS.map(({ campo, etiqueta }) => {
                        const valores = [...new Set(g.fichas.map((f) => f[campo]).filter(Boolean))];
                        if (valores.length === 0) return null;
                        return (
                          <div key={campo} className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="w-24 flex-shrink-0 text-text-muted">{etiqueta}</span>
                            {valores.map((v) => {
                              const activo = elegido[campo] === v;
                              return (
                                <button
                                  key={String(v)}
                                  type="button"
                                  onClick={() => setElegido((e) => ({ ...e, [campo]: v }))}
                                  className={`rounded-lg border px-2 py-1 text-left ${
                                    activo
                                      ? "border-primary bg-primary/10 text-text-primary"
                                      : "border-black/10 text-text-secondary hover:border-primary/40"
                                  }`}
                                >
                                  {String(v)}
                                </button>
                              );
                            })}
                            {/* UN SOLO VALOR NO ES UNA ELECCIÓN: se dice
                                que no hay nada que decidir, en vez de
                                mostrar un botón que no hace nada. */}
                            {valores.length === 1 && (
                              <span className="text-xs text-text-muted">
                                (solo una ficha lo tiene)
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* QUÉ VA A PASAR, DICHO ANTES DE APRETAR. Unir mueve
                      historia clínica de una persona a otra: quien lo
                      hace tiene que leer el número antes, no después. */}
                  <div className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-text-secondary">
                    Se unen <strong>{g.fichas.length}</strong> fichas en una:{" "}
                    {g.fichas.length - 1} pasan a la elegida con sus mascotas y su historia.
                    {g.ventasPorEnlazar > 0 && (
                      <> Además, {g.ventasPorEnlazar} venta(s) sin ficha quedarían enlazadas.</>
                    )}{" "}
                    La línea de tiempo del CRM no se toca: sigue mostrando los eventos de todas.
                    Deshacer existe, pero por otro camino —«Ya unificadas»—.
                  </div>

                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      variant="ghost"
                      onClick={() => noSonElMismo(g.fichas.map((f) => f.id))}
                      disabled={trabajando}
                    >
                      No son la misma persona
                    </Button>
                    {puedeUnir && !contradictorio && (
                      <Button onClick={() => unir(g)} disabled={trabajando}>
                        {trabajando ? "Uniendo…" : `Unir las ${g.fichas.length} fichas`}
                      </Button>
                    )}
                  </div>
                  {contradictorio && (
                    <p className="text-right text-sm text-error">
                      No se ofrece unir: las identificaciones se contradicen. Si de verdad es la
                      misma persona, corrija primero la cédula equivocada.
                    </p>
                  )}
                  {!puedeUnir && !contradictorio && (
                    <p className="text-right text-sm text-text-muted">
                      Unir fichas lo hace un administrador de la clínica.
                    </p>
                  )}
                </div>
              )}
            </Card>
          );
        })
      )}
    </div>
  );
}
