import { useEffect, useState } from "react";
import { Button, Input, Modal, Select, useToast } from "../ui";
import { Badge } from "../ui/Badge";
import {
  AnalitoDeCatalogo,
  LecturaDeInforme,
  TipoResultadoAnalito,
  expedienteApi,
} from "../../lib/expedienteApi";

// ---------------------------------------------------------------------
// LEER UN INFORME Y REVISAR LOS VALORES — prompt 07e §1, con los
// ajustes del 2026-11-30.
//
// Dos pasos, y el segundo es el que importa: **nada se guarda hasta que
// el médico confirma**. La lectura propone; el médico corrige y acepta.
// Un decimal mal leído en un laboratorio no es un error cosmético.
//
// ---------------------------------------------------------------------
// LO QUE CAMBIÓ EL 2026-11-30, Y POR QUÉ
// ---------------------------------------------------------------------
//
// 1. SE LEE EL ARCHIVO QUE YA ESTÁ (§2). Lo que había pedía subir el
//    informe otra vez: el estudio se registraba con su PDF y, para
//    leerlo, el sistema pedía el PDF. Ahora, al abrirse, lee el adjunto
//    solo; «Subir otro informe» queda como opción secundaria.
//
// 2. LO QUE NO ES UN NÚMERO TAMBIÉN SE GUARDA (§3). Un cultivo, una
//    tinción, un KOH: el catálogo ahora dice cómo se mide cada analito
//    y la pantalla dibuja lo que corresponde —un selector para los
//    cualitativos, un cuadro de texto para los descriptivos—.
//
// 3. LO QUE NO CALZA SE RESUELVE ACÁ (§4). Cada resultado no reconocido
//    tiene tres salidas: agregarlo al catálogo, asociarlo a uno que ya
//    existe —y el sinónimo queda aprendido para la próxima lectura— o
//    guardarlo como nota del estudio. Antes era un callejón: se avisaba
//    «No se cargaron · 3» y «Confirmar los valores» quedaba apagado.
//
// 4. «CONFIRMAR» SE HABILITA SI HAY ALGO QUE GUARDAR, sea número, texto
//    o nota. Estaba atado a que hubiera valores numéricos.
//
// 5. SI EL INFORME ES DE OTRA COSA, SE AVISA (§5): un estudio
//    registrado como «Hemograma» cuyo informe es citología de piel está
//    mal clasificado, y eso ensucia todo lo que se agrupe por tipo.
// ---------------------------------------------------------------------

export interface LecturaDeInformeLabProps {
  abierto: boolean;
  estudioId: string;
  /** Para traer el catálogo con los rangos de su especie. */
  especie?: string | null;
  onCerrar: () => void;
  /** Al confirmar: los valores quedan cargados en el estudio. */
  onCargado: () => void;
}

interface FilaEditable {
  codigo: string;
  nombre: string;
  unidad: string | null;
  tipo: TipoResultadoAnalito;
  /** Para los numéricos. */
  valor: string;
  /** Para los cualitativos y los de texto. */
  texto: string;
  opciones: string[] | null;
  refMin: string;
  refMax: string;
  incluir: boolean;
  rangoDelInforme: boolean;
  /** `true` cuando lo propuso la lectura, no la persona. */
  delArchivo: boolean;
}

/** Qué hacer con un resultado que el catálogo no reconoce. */
type Destino = "nada" | "nuevo" | "asociar" | "nota";

interface Pendiente {
  etiqueta: string;
  valor: string;
  motivo: string;
  destino: Destino;
  /** Para «asociar»: a cuál. */
  analitoId: string;
  /** Para «nuevo»: el formulario corto. */
  nuevo: {
    nombre: string;
    tipo: TipoResultadoAnalito;
    unidad: string;
    opciones: string;
    valorNormal: string;
    grupo: string;
  };
}

const GRUPOS = [
  "hemograma",
  "quimica",
  "electrolitos",
  "endocrino",
  "urianalisis",
  "coprologico",
  "microbiologia",
  "citologia",
  "dermatologia",
  "otros",
];

/** El analito del catálogo más parecido a una etiqueta del informe. */
export function masParecido(
  etiqueta: string,
  catalogo: AnalitoDeCatalogo[]
): AnalitoDeCatalogo | null {
  const limpiar = (x: string) =>
    x
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9 ]/g, " ")
      .trim();
  const objetivo = limpiar(etiqueta);
  if (objetivo === "") return null;
  const palabras = objetivo.split(/\s+/).filter((p) => p.length >= 3);
  let mejor: AnalitoDeCatalogo | null = null;
  let mejorPuntaje = 0;
  for (const a of catalogo) {
    const nombre = limpiar(a.nombre);
    let puntaje = 0;
    if (nombre === objetivo) puntaje = 100;
    else if (nombre.includes(objetivo) || objetivo.includes(nombre)) puntaje = 60;
    else puntaje = palabras.filter((p) => nombre.includes(p)).length * 10;
    if (puntaje > mejorPuntaje) {
      mejorPuntaje = puntaje;
      mejor = a;
    }
  }
  // CON MENOS DE DIEZ NO SE SUGIERE NADA: una sugerencia mala es peor
  // que ninguna, porque invita a aceptarla sin mirar.
  return mejorPuntaje >= 10 ? mejor : null;
}

export function LecturaDeInformeLab({
  abierto,
  estudioId,
  especie,
  onCerrar,
  onCargado,
}: LecturaDeInformeLabProps) {
  const toast = useToast();
  const [leyendo, setLeyendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [lectura, setLectura] = useState<LecturaDeInforme | null>(null);
  const [filas, setFilas] = useState<FilaEditable[]>([]);
  const [pendientes, setPendientes] = useState<Pendiente[]>([]);
  const [catalogo, setCatalogo] = useState<AnalitoDeCatalogo[]>([]);
  const [subirOtro, setSubirOtro] = useState(false);
  const [sinAdjunto, setSinAdjunto] = useState(false);

  useEffect(() => {
    if (!abierto) return;
    expedienteApi
      .catalogoAnalitos(especie ?? null)
      .then((r) => setCatalogo(r.analitos))
      .catch(() => setCatalogo([]));
  }, [abierto, especie]);

  const acomodar = (r: LecturaDeInforme) => {
    setLectura(r);
    setFilas(
      r.reconocidos.map((f) => {
        const delCatalogo = catalogo.find((a) => a.codigo === f.codigo);
        return {
          codigo: f.codigo,
          nombre: f.nombre,
          unidad: f.unidad,
          tipo: f.tipoResultado ?? "numerico",
          valor: f.valor === null || f.valor === undefined ? "" : String(f.valor),
          texto: f.valorTexto ?? "",
          opciones: delCatalogo?.opciones ?? null,
          refMin:
            f.referencia?.minimo !== null && f.referencia?.minimo !== undefined
              ? String(f.referencia.minimo)
              : "",
          refMax:
            f.referencia?.maximo !== null && f.referencia?.maximo !== undefined
              ? String(f.referencia.maximo)
              : "",
          incluir: true,
          rangoDelInforme: f.referencia !== null,
          delArchivo: true,
        };
      })
    );
    setPendientes(
      r.noReconocidos.map((n) => {
        const sugerido = masParecido(n.etiqueta, catalogo);
        return {
          etiqueta: n.etiqueta,
          valor: n.valor,
          motivo: n.motivo,
          destino: "nada" as Destino,
          analitoId: sugerido?.id ?? "",
          nuevo: {
            nombre: n.etiqueta,
            // SI EL VALOR NO ES UN NÚMERO, el tipo propuesto no es
            // «numérico»: es lo que evita volver a crear un analito que
            // no puede recibir lo que el informe dijo.
            tipo: Number.isFinite(Number(n.valor.replace(",", ".")))
              ? ("numerico" as TipoResultadoAnalito)
              : ("cualitativo" as TipoResultadoAnalito),
            unidad: "",
            opciones: "negativo, positivo",
            valorNormal: "negativo",
            grupo: "otros",
          },
        };
      })
    );
    if (r.origen === "pdf_sin_texto") {
      toast.aviso("El informe no tiene texto que leer: capture los valores a mano.");
    }
  };

  /** Al abrir: se lee el archivo que el estudio YA tiene (§2). */
  useEffect(() => {
    if (!abierto || lectura || subirOtro || sinAdjunto || leyendo) return;
    setLeyendo(true);
    expedienteApi
      .leerAdjunto(estudioId)
      .then(acomodar)
      .catch((e) => {
        // SIN ADJUNTO NO ES UN ERROR: es un estudio que se capturó a
        // mano. Se ofrece subir el informe y listo.
        setSinAdjunto(true);
        const msg = e instanceof Error ? e.message : "";
        if (!/no tiene ningún informe adjunto|ya no está disponible/i.test(msg) && msg) {
          toast.error(msg);
        }
      })
      .finally(() => setLeyendo(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto, estudioId, catalogo.length]);

  const leerArchivo = async (archivo: File) => {
    setLeyendo(true);
    try {
      acomodar(await expedienteApi.leerInforme(estudioId, archivo));
      setSubirOtro(false);
      setSinAdjunto(false);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLeyendo(false);
    }
  };

  const cambiar = (i: number, campo: keyof FilaEditable, valor: string | boolean) =>
    setFilas((f) => f.map((x, j) => (j === i ? { ...x, [campo]: valor } : x)));

  const cambiarPendiente = (i: number, cambios: Partial<Pendiente>) =>
    setPendientes((p) => p.map((x, j) => (j === i ? { ...x, ...cambios } : x)));

  /** «Agregar al catálogo»: crea el analito y pasa el valor a esa fila. */
  const crearYCargar = async (i: number) => {
    const p = pendientes[i];
    try {
      const creado = await expedienteApi.agregarAnalito({
        nombre: p.nuevo.nombre,
        tipoResultado: p.nuevo.tipo,
        unidad: p.nuevo.unidad || null,
        opciones:
          p.nuevo.tipo === "cualitativo"
            ? p.nuevo.opciones.split(",").map((x) => x.trim()).filter(Boolean)
            : null,
        valorNormal: p.nuevo.tipo === "cualitativo" ? p.nuevo.valorNormal || null : null,
        grupo: p.nuevo.grupo,
      });
      setCatalogo((c) => [...c, creado]);
      // EL VALOR SE CARGA EN ESA MISMA FILA, que es lo que el §4 pide:
      // agregarlo al catálogo y tener que volver a escribir el valor
      // sería hacer el trabajo dos veces.
      setFilas((f) => [
        ...f,
        {
          codigo: creado.codigo,
          nombre: creado.nombre,
          unidad: creado.unidad,
          tipo: creado.tipoResultado,
          valor: creado.tipoResultado === "numerico" ? p.valor.replace(",", ".") : "",
          texto: creado.tipoResultado === "numerico" ? "" : p.valor,
          opciones: creado.opciones,
          refMin: creado.refMin === null ? "" : String(creado.refMin),
          refMax: creado.refMax === null ? "" : String(creado.refMax),
          incluir: true,
          rangoDelInforme: false,
          delArchivo: true,
        },
      ]);
      setPendientes((ps) => ps.filter((_, j) => j !== i));
      toast.exito(`«${creado.nombre}» quedó en el catálogo de la clínica.`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  /** «Asociar a un analito existente»: y el sinónimo queda aprendido. */
  const asociarYCargar = async (i: number) => {
    const p = pendientes[i];
    const a = catalogo.find((x) => x.id === p.analitoId);
    if (!a) {
      toast.aviso("Elija a cuál analito corresponde.");
      return;
    }
    try {
      await expedienteApi.asociarSinonimo(a.id, p.etiqueta);
      setFilas((f) => [
        ...f,
        {
          codigo: a.codigo,
          nombre: a.nombre,
          unidad: a.unidad,
          tipo: a.tipoResultado,
          valor: a.tipoResultado === "numerico" ? p.valor.replace(",", ".") : "",
          texto: a.tipoResultado === "numerico" ? "" : p.valor,
          opciones: a.opciones,
          refMin: a.refMin === null ? "" : String(a.refMin),
          refMax: a.refMax === null ? "" : String(a.refMax),
          incluir: true,
          rangoDelInforme: false,
          delArchivo: true,
        },
      ]);
      setPendientes((ps) => ps.filter((_, j) => j !== i));
      toast.exito(
        `«${p.etiqueta}» quedó asociado a «${a.nombre}»: la próxima lectura lo va a reconocer.`
      );
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const notas = pendientes.filter((p) => p.destino === "nota");
  const hayAlgoQueGuardar =
    filas.some((f) => f.incluir && (f.valor.trim() !== "" || f.texto.trim() !== "")) ||
    notas.length > 0;

  const confirmar = async () => {
    const aCargar = filas.filter(
      (f) => f.incluir && (f.valor.trim() !== "" || f.texto.trim() !== "")
    );
    if (aCargar.length === 0 && notas.length === 0) {
      toast.aviso("No hay nada que guardar.");
      return;
    }
    setGuardando(true);
    try {
      await expedienteApi.cargarResultados(estudioId, {
        resultados: aCargar.map((f) => ({
          codigo: f.codigo,
          analito: f.nombre,
          valor: f.tipo === "numerico" ? Number(f.valor.replace(",", ".")) : null,
          valorTexto: f.tipo === "numerico" ? null : f.texto,
          unidad: f.unidad,
          // VACÍO ES NULL, NO CERO. Un cero como mínimo vuelve normal
          // cualquier valor; como máximo, vuelve alterado a todos.
          refMin: f.refMin.trim() === "" ? null : Number(f.refMin.replace(",", ".")),
          refMax: f.refMax.trim() === "" ? null : Number(f.refMax.replace(",", ".")),
        })),
        // LAS NOTAS VAN A LAS OBSERVACIONES DEL ESTUDIO: es el lugar
        // que ya existe para lo que el informe dice y no es un analito.
        observaciones:
          notas.length > 0
            ? notas.map((n) => `${n.etiqueta}: ${n.valor}`).join("\n")
            : undefined,
      });
      toast.exito(
        aCargar.length > 0
          ? `Se cargaron ${aCargar.length} resultado(s).`
          : `Se guardaron ${notas.length} nota(s) del informe.`
      );
      setLectura(null);
      setFilas([]);
      setPendientes([]);
      onCargado();
      onCerrar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGuardando(false);
    }
  };

  const pedirArchivo = subirOtro || sinAdjunto || (!lectura && !leyendo);

  return (
    <Modal
      open={abierto}
      onClose={onCerrar}
      title="Revisar los valores del informe"
      description="Se leen del archivo y usted los revisa. Nada se guarda hasta que confirme."
      ancho="xl"
      hayCambios={filas.length > 0}
    >
      {leyendo && !lectura ? (
        <p className="py-6 text-sm text-text-muted">
          Leyendo el informe adjunto… Esto usa IA y tarda unos segundos.
        </p>
      ) : pedirArchivo && !lectura ? (
        <div className="space-y-3">
          {sinAdjunto && (
            <p className="rounded-lg bg-warning/15 px-3 py-2 text-sm text-text-primary">
              Este estudio no tiene un informe adjunto que leer. Suba el archivo —PDF o CSV— y se
              lee en el momento, o cierre y capture los valores a mano.
            </p>
          )}
          <input
            type="file"
            accept=".pdf,.csv,application/pdf,text/csv"
            disabled={leyendo}
            onChange={(e) => {
              const a = e.target.files?.[0];
              if (a) void leerArchivo(a);
            }}
            className="block w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm"
          />
          {leyendo && <p className="text-sm text-text-muted">Leyendo el informe…</p>}
          <p className="text-xs text-text-muted">
            Si el informe es un escaneo o una foto, no tiene texto que leer y los valores hay que
            capturarlos a mano. El archivo se adjunta igual.
          </p>
        </div>
      ) : lectura ? (
        <div className="space-y-4">
          {lectura.archivo && (
            <p className="text-xs text-text-muted">
              Leído de <strong>{lectura.archivo}</strong>, el archivo que ya estaba adjunto.
            </p>
          )}

          {/* EL TIPO QUE NO CALZA (§5): se avisa y se propone, no se
              cambia solo. El tipo lo eligió una persona. */}
          {lectura.tipoDiscrepa && (
            <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
              <p className="font-medium text-text-primary">
                El informe parece ser de «{lectura.tipoDetectado}».
              </p>
              <p className="text-text-secondary">
                El estudio está registrado con otro tipo. Puede guardar los valores igual y corregir
                el tipo del estudio desde su ficha.
              </p>
            </div>
          )}

          {lectura.avisos.length > 0 && (
            <div className="rounded-lg border border-warning/40 bg-warning/5 p-3">
              <ul className="list-disc pl-5 text-sm text-text-primary">
                {lectura.avisos.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </div>
          )}

          {filas.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-text-muted">
                Se leyeron {filas.length} valor(es) del informe · revíselos contra el papel
              </p>
              <div className="space-y-2">
                {filas.map((f, i) => (
                  <div
                    key={f.codigo}
                    className="rounded-lg border border-black/5 p-2"
                  >
                    <div className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={f.incluir}
                        aria-label={`Cargar ${f.nombre}`}
                        onChange={(e) => cambiar(i, "incluir", e.target.checked)}
                        className="mt-1"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-text-primary">
                          {f.nombre}
                          {f.delArchivo && (
                            <span className="ml-2 align-middle">
                              <Badge variant="info">leído del archivo</Badge>
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-text-muted">
                          {f.codigo}
                          {f.unidad ? ` · ${f.unidad}` : ""}
                          {f.tipo === "numerico" && !f.rangoDelInforme
                            ? " · el informe no traía rango"
                            : ""}
                        </p>
                      </div>
                    </div>

                    {/* CADA TIPO SE CAPTURA COMO ES: un selector para
                        las opciones cerradas, un cuadro de texto para
                        lo descriptivo, y el número con su rango. */}
                    <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_5rem_5rem]">
                      {f.tipo === "numerico" ? (
                        <>
                          <Input
                            label="Valor"
                            value={f.valor}
                            onChange={(e) => cambiar(i, "valor", e.target.value)}
                          />
                          <Input
                            label="Ref. mín."
                            value={f.refMin}
                            onChange={(e) => cambiar(i, "refMin", e.target.value)}
                          />
                          <Input
                            label="Ref. máx."
                            value={f.refMax}
                            onChange={(e) => cambiar(i, "refMax", e.target.value)}
                          />
                        </>
                      ) : f.tipo === "cualitativo" && (f.opciones ?? []).length > 0 ? (
                        <Select
                          label="Resultado"
                          name={`res-${f.codigo}`}
                          value={f.texto}
                          onChange={(e) => cambiar(i, "texto", e.target.value)}
                          options={[
                            { value: "", label: "Elija…" },
                            ...(f.opciones ?? []).map((o) => ({ value: o, label: o })),
                            // LO QUE EL INFORME DIJO, aunque no esté en
                            // la lista: no se fuerza a la opción más
                            // parecida, que sería inventar un resultado.
                            ...((f.texto && !(f.opciones ?? []).includes(f.texto)
                              ? [{ value: f.texto, label: `${f.texto} (del informe)` }]
                              : []) as Array<{ value: string; label: string }>),
                          ]}
                        />
                      ) : (
                        <label className="block sm:col-span-3">
                          <span className="mb-1 block text-sm font-medium text-text-primary">
                            Lo que dice el informe
                          </span>
                          <textarea
                            rows={2}
                            value={f.texto}
                            onChange={(e) => cambiar(i, "texto", e.target.value)}
                            className="w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
                          />
                        </label>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {pendientes.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-text-muted">
                No calzan con el catálogo · {pendientes.length}
              </p>
              <p className="mb-2 text-xs text-text-muted">
                Cada uno tiene tres salidas. Lo que deje sin resolver no se guarda.
              </p>
              <div className="space-y-2">
                {pendientes.map((p, i) => (
                  <div key={`${p.etiqueta}-${i}`} className="rounded-lg border border-black/5 p-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-sm font-medium text-text-primary">
                        {p.etiqueta}
                        <span className="ml-2 font-normal text-text-muted">
                          {p.valor || "sin valor"}
                        </span>
                      </p>
                      <span className="text-xs text-text-muted">{p.motivo}</span>
                    </div>

                    <div className="mt-2 flex flex-wrap gap-2">
                      {(
                        [
                          ["nuevo", "Agregar al catálogo"],
                          ["asociar", "Asociar a uno existente"],
                          ["nota", "Guardar como nota"],
                        ] as Array<[Destino, string]>
                      ).map(([d, etiqueta]) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() =>
                            cambiarPendiente(i, { destino: p.destino === d ? "nada" : d })
                          }
                          className={[
                            "rounded-full px-2 py-1 text-xs",
                            p.destino === d
                              ? "bg-primary text-sobre-primary"
                              : "border border-black/10 hover:bg-black/5",
                          ].join(" ")}
                        >
                          {etiqueta}
                        </button>
                      ))}
                    </div>

                    {p.destino === "nuevo" && (
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <Input
                          label="Nombre"
                          value={p.nuevo.nombre}
                          onChange={(e) =>
                            cambiarPendiente(i, { nuevo: { ...p.nuevo, nombre: e.target.value } })
                          }
                        />
                        <Select
                          label="Cómo se mide"
                          name={`tipo-${i}`}
                          value={p.nuevo.tipo}
                          onChange={(e) =>
                            cambiarPendiente(i, {
                              nuevo: { ...p.nuevo, tipo: e.target.value as TipoResultadoAnalito },
                            })
                          }
                          options={[
                            { value: "numerico", label: "Un número, con su rango" },
                            { value: "cualitativo", label: "Opciones cerradas" },
                            { value: "texto", label: "Texto libre" },
                          ]}
                        />
                        {p.nuevo.tipo === "numerico" && (
                          <Input
                            label="Unidad"
                            value={p.nuevo.unidad}
                            onChange={(e) =>
                              cambiarPendiente(i, { nuevo: { ...p.nuevo, unidad: e.target.value } })
                            }
                          />
                        )}
                        {p.nuevo.tipo === "cualitativo" && (
                          <>
                            <Input
                              label="Opciones, separadas por coma"
                              value={p.nuevo.opciones}
                              onChange={(e) =>
                                cambiarPendiente(i, {
                                  nuevo: { ...p.nuevo, opciones: e.target.value },
                                })
                              }
                            />
                            <Input
                              label="Cuál es la normal"
                              value={p.nuevo.valorNormal}
                              onChange={(e) =>
                                cambiarPendiente(i, {
                                  nuevo: { ...p.nuevo, valorNormal: e.target.value },
                                })
                              }
                            />
                          </>
                        )}
                        <Select
                          label="Grupo"
                          name={`grupo-${i}`}
                          value={p.nuevo.grupo}
                          onChange={(e) =>
                            cambiarPendiente(i, { nuevo: { ...p.nuevo, grupo: e.target.value } })
                          }
                          options={GRUPOS.map((g) => ({ value: g, label: g }))}
                        />
                        <div className="flex items-end">
                          <Button size="sm" onClick={() => void crearYCargar(i)}>
                            Agregarlo y cargar el valor
                          </Button>
                        </div>
                      </div>
                    )}

                    {p.destino === "asociar" && (
                      <div className="mt-2 flex flex-wrap items-end gap-2">
                        <div className="min-w-[16rem] flex-1">
                          <Select
                            label="¿A cuál corresponde?"
                            name={`asoc-${i}`}
                            value={p.analitoId}
                            onChange={(e) => cambiarPendiente(i, { analitoId: e.target.value })}
                            options={[
                              { value: "", label: "Elija el analito…" },
                              ...catalogo.map((a) => ({
                                value: a.id,
                                label: `${a.nombre} (${a.codigo})`,
                              })),
                            ]}
                          />
                        </div>
                        <Button size="sm" onClick={() => void asociarYCargar(i)}>
                          Asociar y cargar
                        </Button>
                        <p className="w-full text-xs text-text-muted">
                          El nombre queda aprendido: la próxima lectura de este laboratorio lo va a
                          reconocer solo.
                        </p>
                      </div>
                    )}

                    {p.destino === "nota" && (
                      <p className="mt-2 text-xs text-text-secondary">
                        Va a quedar en las observaciones del estudio, con su texto tal cual.
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {filas.length === 0 && pendientes.length === 0 && (
            <p className="text-sm text-text-muted">
              No se pudo leer ningún valor del informe. Capture los valores a mano.
            </p>
          )}

          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setLectura(null);
                setFilas([]);
                setPendientes([]);
                setSubirOtro(true);
              }}
            >
              Subir otro informe
            </Button>
            <Button onClick={() => void confirmar()} disabled={guardando || !hayAlgoQueGuardar}>
              {guardando ? "Cargando…" : "Confirmar los valores"}
            </Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
