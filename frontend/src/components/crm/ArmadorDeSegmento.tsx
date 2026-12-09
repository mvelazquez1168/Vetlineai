import { useEffect, useState } from "react";
import { Button, Input, Modal, Select, useToast } from "../ui";
import { Condicion, Regla, crmGestionApi } from "../../lib/crmGestionApi";

// ---------------------------------------------------------------------
// «NUEVO SEGMENTO» — hallazgo 8
//
// ---------------------------------------------------------------------
// QUÉ FALTABA, Y QUÉ NO
// ---------------------------------------------------------------------
//
// El backend sabe guardar, editar y borrar segmentos con reglas desde el
// prompt 14, con dieciocho condiciones distintas. La pantalla mostraba
// **los cuatro sugeridos de fábrica y nada más**: no había botón, ni
// formulario, ni forma de llegar a esa capacidad.
//
// Así que acá no se construye ningún motor: se construye la puerta.
//
// ---------------------------------------------------------------------
// LO QUE ESTE ARMADOR HACE, Y EL LÍMITE QUE TIENE
// ---------------------------------------------------------------------
//
// Una **lista plana** de condiciones unidas por «se cumplen todas» o «se
// cumple alguna». Eso cubre los ejemplos del pedido —«Perros · senior ·
// sin visita hace más de 180 días · con correo»— y las cuatro reglas de
// fábrica.
//
// **NO arma grupos anidados** («(A y B) o (C y D)»), que el motor sí
// acepta. Es una decisión, no un olvido: una interfaz de paréntesis
// anidados es otro trabajo entero, y un segmento mal agrupado da una
// lista de clientes equivocada sin que nada falle. Un segmento con
// anidamiento se puede guardar desde otra pantalla —el asesor lo hace— y
// este armador **lo muestra como solo lectura** en vez de aplanarlo y
// cambiar lo que significa.
//
// LA VISTA PREVIA ES EL NÚMERO REAL, calculado por el backend con la
// misma función que evalúa el segmento guardado. No es una estimación.
// ---------------------------------------------------------------------

/** Las condiciones que este armador sabe editar, en lenguaje de pantalla. */
const CAMPOS: Array<{
  campo: Condicion["campo"];
  etiqueta: string;
  /** Qué controles pide. */
  forma:
    | "valores"
    | "comparacion"
    | "si_no"
    | "texto"
    | "meses"
    | "linea_comparacion"
    | "linea_si_no";
  /** Para los de lista cerrada. */
  opciones?: Array<{ value: string; label: string }>;
  unidad?: string;
}> = [
  {
    campo: "especie",
    etiqueta: "Especie de alguna de sus mascotas",
    forma: "valores",
    opciones: [
      { value: "canino", label: "Perro" },
      { value: "felino", label: "Gato" },
      { value: "otro", label: "Otra" },
    ],
  },
  { campo: "raza", etiqueta: "Raza (parte del nombre)", forma: "texto" },
  {
    campo: "etapa_vida",
    etiqueta: "Etapa de vida",
    forma: "valores",
    opciones: [
      { value: "cachorro", label: "Cachorro" },
      { value: "adulto", label: "Adulto" },
      { value: "senior", label: "Senior" },
    ],
  },
  { campo: "dias_sin_visita", etiqueta: "Días sin visitar", forma: "comparacion", unidad: "días" },
  { campo: "visitas", etiqueta: "Cantidad de visitas", forma: "comparacion", unidad: "visitas" },
  { campo: "cantidad_mascotas", etiqueta: "Cantidad de mascotas", forma: "comparacion", unidad: "mascotas" },
  { campo: "preventivos_vencidos", etiqueta: "Preventivos vencidos", forma: "comparacion", unidad: "vencidos" },
  // «SIN VACUNAS DESDE» ES OTRA PREGUNTA QUE «PREVENTIVOS VENCIDOS».
  // Ese cuenta lo que ya venció según la fecha recomendada, y no ve al
  // paciente que nunca tuvo una vacuna registrada —no tiene nada que
  // vencer—. Este mira hacia atrás, que es la pregunta de una campaña de
  // recuperación.
  {
    campo: "sin_vacunas_desde",
    etiqueta: "Sin vacunas desde hace",
    forma: "meses",
    unidad: "meses",
  },
  { campo: "saldo", etiqueta: "Saldo pendiente", forma: "comparacion", unidad: "colones" },
  { campo: "gasto_linea", etiqueta: "Gasto en una línea", forma: "linea_comparacion", unidad: "colones" },
  { campo: "usa_linea", etiqueta: "Usa una línea de negocio", forma: "linea_si_no" },
  {
    campo: "consentimiento",
    etiqueta: "Consintió recibir mensajes",
    forma: "si_no",
    opciones: [
      { value: "salud", label: "de salud" },
      { value: "promociones", label: "de promociones" },
    ],
  },
  {
    campo: "canal_preferido",
    etiqueta: "Canal que prefiere",
    forma: "valores",
    opciones: [
      { value: "correo", label: "Correo" },
      { value: "whatsapp", label: "WhatsApp" },
    ],
  },
  {
    campo: "riesgo_abandono",
    etiqueta: "Riesgo de abandono",
    forma: "valores",
    opciones: [
      { value: "alto", label: "Alto" },
      { value: "medio", label: "Medio" },
      { value: "bajo", label: "Bajo" },
      { value: "sin_historial", label: "Sin historial" },
    ],
  },
  { campo: "texto", etiqueta: "El nombre o el contacto contiene", forma: "texto" },
];

const LINEAS = [
  { value: "consulta", label: "Consulta" },
  { value: "farmacia", label: "Farmacia" },
  { value: "laboratorio", label: "Laboratorio" },
  { value: "imagen", label: "Imagen" },
  { value: "cirugia", label: "Cirugía" },
  { value: "grooming", label: "Grooming" },
  { value: "hospitalizacion", label: "Hospitalización" },
  { value: "tienda", label: "Tienda" },
];

/** La regla como la edita esta pantalla: una lista plana y su unión. */
interface ReglaPlana {
  union: "todas" | "alguna";
  condiciones: Condicion[];
}

/**
 * Convierte una regla guardada en la forma plana, si se puede.
 *
 * DEVUELVE `null` CUANDO NO SE PUEDE —hay anidamiento o un `no`— y la
 * pantalla lo dice en vez de aplanarla: aplanar «(A y B) o C» a «A y B y
 * C» cambia a quién incluye el segmento, y nadie se daría cuenta.
 */
export function aPlana(regla: Regla): ReglaPlana | null {
  const esCondicion = (r: Regla): r is Condicion => "campo" in r;
  if (esCondicion(regla)) return { union: "todas", condiciones: [regla] };
  if ("todas" in regla || "alguna" in regla) {
    const lista = "todas" in regla ? regla.todas : regla.alguna;
    if (!lista.every(esCondicion)) return null;
    return {
      union: "todas" in regla ? "todas" : "alguna",
      condiciones: lista as Condicion[],
    };
  }
  return null;
}

function aRegla(plana: ReglaPlana): Regla {
  if (plana.condiciones.length === 1) return plana.condiciones[0];
  return plana.union === "todas"
    ? { todas: plana.condiciones }
    : { alguna: plana.condiciones };
}

/** Una condición nueva con valores por omisión usables. */
function condicionNueva(campo: Condicion["campo"]): Condicion {
  switch (campo) {
    case "especie":
      return { campo: "especie", valores: ["canino"] };
    case "raza":
      return { campo: "raza", valores: [""] };
    case "etapa_vida":
      return { campo: "etapa_vida", valores: ["senior"] };
    case "dias_sin_visita":
      return { campo: "dias_sin_visita", op: "mayor", valor: 180 };
    case "visitas":
      return { campo: "visitas", op: "mayor", valor: 1 };
    case "cantidad_mascotas":
      return { campo: "cantidad_mascotas", op: "mayor", valor: 1 };
    case "preventivos_vencidos":
      return { campo: "preventivos_vencidos", op: "mayor", valor: 0 };
    // DOCE MESES por omisión: la vacuna anual es la que se olvida, y
    // «hace un año» es el corte que una clínica usa para una campaña de
    // recuperación.
    case "sin_vacunas_desde":
      return { campo: "sin_vacunas_desde", meses: 12 };
    case "saldo":
      return { campo: "saldo", op: "mayor", valor: 0 };
    case "gasto_linea":
      return { campo: "gasto_linea", linea: "consulta", op: "mayor", valor: 0 };
    case "usa_linea":
      return { campo: "usa_linea", linea: "grooming", op: "si" };
    case "consentimiento":
      return { campo: "consentimiento", finalidad: "promociones", op: "si" };
    case "canal_preferido":
      return { campo: "canal_preferido", valores: ["correo"] };
    case "riesgo_abandono":
      return { campo: "riesgo_abandono", niveles: ["alto"] };
    default:
      return { campo: "texto", valor: "" };
  }
}

export function ArmadorDeSegmento({
  abierto,
  inicial,
  onCerrar,
  onGuardado,
}: {
  abierto: boolean;
  /** El segmento que se edita o duplica, si hay uno. */
  inicial?: { id?: string; nombre: string; descripcion: string | null; reglas: Regla } | null;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const toast = useToast();
  const [nombre, setNombre] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [plana, setPlana] = useState<ReglaPlana>({ union: "todas", condiciones: [] });
  const [noSePuedeEditar, setNoSePuedeEditar] = useState(false);
  const [vistaPrevia, setVistaPrevia] = useState<number | null>(null);
  const [calculando, setCalculando] = useState(false);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!abierto) return;
    setNombre(inicial?.nombre ?? "");
    setDescripcion(inicial?.descripcion ?? "");
    const convertida = inicial ? aPlana(inicial.reglas) : { union: "todas" as const, condiciones: [] };
    setNoSePuedeEditar(convertida === null);
    setPlana(convertida ?? { union: "todas", condiciones: [] });
    setVistaPrevia(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto, inicial?.id]);

  // LA VISTA PREVIA, CON ESPERA. Cada condición que se toca es una
  // consulta que recorre los clientes de la clínica; sin el retardo,
  // arrastrar un número dispara una por tecla.
  useEffect(() => {
    if (!abierto || plana.condiciones.length === 0) {
      setVistaPrevia(null);
      return;
    }
    setCalculando(true);
    const t = setTimeout(() => {
      crmGestionApi
        .evaluarSegmento(aRegla(plana), { pagina: 1 })
        .then((r) => setVistaPrevia(r.total))
        .catch(() => setVistaPrevia(null))
        .finally(() => setCalculando(false));
    }, 600);
    return () => clearTimeout(t);
  }, [abierto, plana]);

  if (!abierto) return null;

  const cambiar = (i: number, condicion: Condicion) =>
    setPlana((p) => ({
      ...p,
      condiciones: p.condiciones.map((c, n) => (n === i ? condicion : c)),
    }));

  const guardar = async () => {
    if (plana.condiciones.length === 0) {
      toast.error("Agregue al menos una condición: un segmento sin reglas son todos los clientes.");
      return;
    }
    setGuardando(true);
    try {
      await crmGestionApi.guardarSegmento({
        id: inicial?.id,
        nombre,
        descripcion: descripcion.trim() || null,
        reglas: aRegla(plana),
      });
      toast.exito(
        inicial?.id ? "Segmento actualizado." : "Segmento guardado: ya aparece en Nueva campaña."
      );
      onGuardado();
      onCerrar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar el segmento.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal
      open
      onClose={onCerrar}
      title={inicial?.id ? `Editar «${inicial.nombre}»` : "Nuevo segmento"}
    >
      {noSePuedeEditar ? (
        <div className="space-y-3">
          <p className="text-sm text-text-primary">
            <strong>Este segmento tiene condiciones agrupadas</strong> —del tipo «(A y B) o C»— y
            este formulario solo edita listas simples. Si lo aplanara, el segmento cambiaría a quién
            incluye sin que nada lo avise.
          </p>
          <p className="text-sm text-text-muted">
            Se puede duplicar para armar uno nuevo desde cero, o seguir usándolo como está.
          </p>
          <Button variant="ghost" onClick={onCerrar}>
            Cerrar
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <Input
            name="nombre-segmento"
            label="Nombre"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Perros senior sin chequeo"
          />
          <Input
            name="descripcion-segmento"
            label="Qué busca (opcional)"
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            placeholder="Para la campaña de geriátricos"
          />

          <div>
            <Select
              name="union-segmento"
              label="Un cliente entra si…"
              value={plana.union}
              onChange={(e) =>
                setPlana((p) => ({ ...p, union: e.target.value as "todas" | "alguna" }))
              }
              options={[
                { value: "todas", label: "se cumplen TODAS las condiciones" },
                { value: "alguna", label: "se cumple ALGUNA de las condiciones" },
              ]}
            />
          </div>

          <ul className="space-y-2">
            {plana.condiciones.map((c, i) => (
              <li key={i} className="rounded-lg border border-black/5 bg-background p-3">
                <EditorDeCondicion
                  condicion={c}
                  onCambiar={(nueva) => cambiar(i, nueva)}
                  onQuitar={() =>
                    setPlana((p) => ({
                      ...p,
                      condiciones: p.condiciones.filter((_, n) => n !== i),
                    }))
                  }
                />
              </li>
            ))}
          </ul>

          <Select
            name="agregar-condicion"
            label="Agregar condición"
            value=""
            onChange={(e) => {
              if (!e.target.value) return;
              setPlana((p) => ({
                ...p,
                condiciones: [...p.condiciones, condicionNueva(e.target.value as Condicion["campo"])],
              }));
            }}
            options={[
              { value: "", label: "Elija qué agregar" },
              ...CAMPOS.map((c) => ({ value: c.campo, label: c.etiqueta })),
            ]}
          />

          <div className="rounded-lg border border-info/30 bg-info/5 p-3 text-sm">
            {plana.condiciones.length === 0 ? (
              <span className="text-text-muted">
                Sin condiciones, el segmento son todos los clientes.
              </span>
            ) : calculando ? (
              <span className="text-text-muted">Contando…</span>
            ) : vistaPrevia === null ? (
              <span className="text-text-muted">No se pudo contar con estas condiciones.</span>
            ) : (
              <span className="text-text-primary">
                Hoy caen <strong>{vistaPrevia}</strong> cliente{vistaPrevia === 1 ? "" : "s"}. Es el
                número de verdad, calculado por el servidor — no una estimación.
              </span>
            )}
          </div>

          <div className="flex gap-2">
            <Button onClick={() => void guardar()} disabled={guardando || !nombre.trim()}>
              {guardando ? "Guardando…" : inicial?.id ? "Guardar cambios" : "Crear segmento"}
            </Button>
            <Button variant="ghost" onClick={onCerrar} disabled={guardando}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Los controles de una condición, según su forma. */
function EditorDeCondicion({
  condicion,
  onCambiar,
  onQuitar,
}: {
  condicion: Condicion;
  onCambiar: (c: Condicion) => void;
  onQuitar: () => void;
}) {
  const def = CAMPOS.find((c) => c.campo === condicion.campo);

  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm font-semibold text-text-primary">
          {def?.etiqueta ?? condicion.campo}
        </span>
        <Button variant="ghost" onClick={onQuitar}>
          Quitar
        </Button>
      </div>

      {/* LISTA CERRADA: varias opciones, al menos una marcada. */}
      {def?.forma === "valores" && def.opciones && (
        <div className="flex flex-wrap gap-3">
          {def.opciones.map((o) => {
            const actuales =
              condicion.campo === "riesgo_abandono"
                ? condicion.niveles
                : (condicion as { valores: string[] }).valores;
            const marcado = actuales.includes(o.value as never);
            return (
              <label key={o.value} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={marcado}
                  onChange={() => {
                    const siguiente = marcado
                      ? actuales.filter((v) => v !== o.value)
                      : [...actuales, o.value];
                    if (siguiente.length === 0) return; // sin ninguna, la condición no dice nada
                    onCambiar(
                      condicion.campo === "riesgo_abandono"
                        ? { campo: "riesgo_abandono", niveles: siguiente as never }
                        : ({ ...condicion, valores: siguiente } as Condicion)
                    );
                  }}
                />
                {o.label}
              </label>
            );
          })}
        </div>
      )}

      {def?.forma === "texto" && (
        <Input
          name={`cond-${condicion.campo}`}
          label=""
          value={
            condicion.campo === "texto"
              ? condicion.valor
              : ((condicion as { valores: string[] }).valores[0] ?? "")
          }
          onChange={(e) =>
            onCambiar(
              condicion.campo === "texto"
                ? { campo: "texto", valor: e.target.value }
                : ({ ...condicion, valores: [e.target.value] } as Condicion)
            )
          }
          placeholder={condicion.campo === "raza" ? "labrador" : "parte del nombre o del contacto"}
        />
      )}

      {def?.forma === "comparacion" && "op" in condicion && "valor" in condicion && (
        <div className="flex flex-wrap items-end gap-2">
          <Select
            name={`op-${condicion.campo}`}
            label=""
            value={condicion.op}
            onChange={(e) => onCambiar({ ...condicion, op: e.target.value } as Condicion)}
            options={[
              { value: "mayor", label: "más de" },
              { value: "menor", label: "menos de" },
              ...(condicion.campo === "cantidad_mascotas"
                ? [{ value: "igual", label: "exactamente" }]
                : []),
            ]}
          />
          <Input
            name={`valor-${condicion.campo}`}
            label=""
            type="number"
            value={String(condicion.valor)}
            onChange={(e) =>
              onCambiar({ ...condicion, valor: Number(e.target.value) || 0 } as Condicion)
            }
          />
          <span className="pb-2 text-sm text-text-muted">{def.unidad}</span>
        </div>
      )}

      {def?.forma === "meses" && "meses" in condicion && (
        <div className="flex flex-wrap items-end gap-2">
          <Input
            name={`meses-${condicion.campo}`}
            label=""
            type="number"
            value={String(condicion.meses)}
            onChange={(e) =>
              onCambiar({ ...condicion, meses: Number(e.target.value) || 0 } as Condicion)
            }
          />
          <span className="pb-2 text-sm text-text-muted">{def.unidad}</span>
        </div>
      )}

      {def?.forma === "si_no" && condicion.campo === "consentimiento" && (
        <div className="flex flex-wrap items-end gap-2">
          <Select
            name="finalidad-consentimiento"
            label=""
            value={condicion.finalidad}
            onChange={(e) =>
              onCambiar({ ...condicion, finalidad: e.target.value as "salud" | "promociones" })
            }
            options={def.opciones ?? []}
          />
          <Select
            name="op-consentimiento"
            label=""
            value={condicion.op}
            onChange={(e) => onCambiar({ ...condicion, op: e.target.value as "si" | "no" })}
            options={[
              { value: "si", label: "sí consintió" },
              { value: "no", label: "no consintió" },
            ]}
          />
        </div>
      )}

      {def?.forma === "linea_si_no" && condicion.campo === "usa_linea" && (
        <div className="flex flex-wrap items-end gap-2">
          <Select
            name="linea-usa"
            label=""
            value={condicion.linea}
            onChange={(e) => onCambiar({ ...condicion, linea: e.target.value })}
            options={LINEAS}
          />
          <Select
            name="op-usa-linea"
            label=""
            value={condicion.op}
            onChange={(e) => onCambiar({ ...condicion, op: e.target.value as "si" | "no" })}
            options={[
              { value: "si", label: "sí la usa" },
              { value: "no", label: "NO la usa" },
            ]}
          />
        </div>
      )}

      {def?.forma === "linea_comparacion" && condicion.campo === "gasto_linea" && (
        <div className="flex flex-wrap items-end gap-2">
          <Select
            name="linea-gasto"
            label=""
            value={condicion.linea}
            onChange={(e) => onCambiar({ ...condicion, linea: e.target.value })}
            options={LINEAS}
          />
          <Select
            name="op-gasto"
            label=""
            value={condicion.op}
            onChange={(e) => onCambiar({ ...condicion, op: e.target.value as "mayor" | "menor" })}
            options={[
              { value: "mayor", label: "más de" },
              { value: "menor", label: "menos de" },
            ]}
          />
          <Input
            name="valor-gasto"
            label=""
            type="number"
            value={String(condicion.valor)}
            onChange={(e) => onCambiar({ ...condicion, valor: Number(e.target.value) || 0 })}
          />
          <span className="pb-2 text-sm text-text-muted">colones</span>
        </div>
      )}
    </div>
  );
}
