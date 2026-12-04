import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Modal, useToast } from "../ui";
import { formatearFechaCorta } from "../../lib/formatFecha";
import {
  InformeParaElCliente,
  PiezaPublicable,
  appClienteExpedienteApi,
} from "../../lib/appClienteApi";
import { useAuth } from "../../hooks/useAuth";
import { useModulos } from "../../hooks/useModulos";

// ---------------------------------------------------------------------
// «PARA LA APP DEL CLIENTE» — fase 2, punto 7.
//
// Lo publicado, lo retenido y lo que falta publicar, con los botones
// que cambian cada uno.
//
// ---------------------------------------------------------------------
// EL PANEL SOLO APARECE SI LA CLÍNICA TIENE LA APP
// ---------------------------------------------------------------------
//
// Lo decide `useAuth().tieneModulo("app_cliente")` en quien lo monta, y
// el backend lo exige otra vez con `requiereModulo`. Las dos capas, como
// en todo el sistema: la pantalla para no mostrar algo inútil, el
// servidor para que no sirva de nada llamarlo igual.
//
// ---------------------------------------------------------------------
// RETIRAR NO DESENVÍA EL CORREO, Y LA PANTALLA LO DICE
// ---------------------------------------------------------------------
//
// Es la parte que un médico tiene que entender antes de tocar el botón:
// retirar saca la pieza de la app, y el aviso que ya salió por correo
// cuando se publicó no se puede recoger. Decirlo en el modal es la
// diferencia entre una expectativa cumplida y un reclamo.
// ---------------------------------------------------------------------

const ETIQUETA_TIPO: Record<string, string> = {
  informe: "Resumen de la visita",
  documento: "Documento",
  resultado: "Resultado de laboratorio",
};

function EstadoDePieza({ p }: { p: PiezaPublicable }) {
  if (p.estado === "publicado") {
    return (
      <Badge variant="success">
        {p.vistoEn ? "Publicado · lo leyó" : "Publicado · sin leer"}
      </Badge>
    );
  }
  if (p.estado === "retenido") return <Badge variant="warning">Retenido</Badge>;
  if (p.retiradoEn) return <Badge variant="neutral">Retirado</Badge>;
  return <Badge variant="neutral">Sin publicar</Badge>;
}

export function PanelAppDelCliente({
  pacienteId,
  atencionId,
  onInformeSinGuardar,
}: {
  pacienteId: string;
  /** Cuando se dibuja dentro de una atención, su informe se edita acá. */
  atencionId?: string;
  /**
   * Avisa a la pantalla que hay un informe escrito y sin guardar.
   *
   * POR QUÉ ESTE PANEL NO LLAMA A `useCambiosSinGuardar` ÉL MISMO: el
   * router admite UN bloqueo por ruta, y las dos pantallas donde este
   * panel se dibuja ya tienen el suyo. Un segundo `useBlocker` no
   * agregaría un segundo aviso: pelearía con el primero.
   *
   * En la ficha del paciente no hace falta: el panel vive dentro del
   * contenedor que `useFormularioSucio` mira, así que sus campos ya
   * cuentan. En la atención sí, porque ahí el aviso se decide por el
   * estado del autoguardado —que no sabe nada de este informe—.
   */
  onInformeSinGuardar?: (hay: boolean) => void;
}) {
  const toast = useToast();
  const { puede, zonaHoraria } = useAuth();
  const { tieneModulo } = useModulos();
  const [piezas, setPiezas] = useState<PiezaPublicable[]>([]);
  const [informe, setInforme] = useState<InformeParaElCliente | null>(null);
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [editando, setEditando] = useState(false);
  const [borrador, setBorrador] = useState({
    queEncontramos: "",
    queHacemos: "",
    cuandoLlamar: "",
    proximoControl: "",
  });
  const [aRetirar, setARetirar] = useState<PiezaPublicable | null>(null);
  const [motivo, setMotivo] = useState("");

  const puedeEditar = puede("expediente.escribir");

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const p = await appClienteExpedienteApi.panel(pacienteId);
      setPiezas(p.piezas);
      if (atencionId) {
        const i = await appClienteExpedienteApi.informe(atencionId);
        setInforme(i.informe);
        setBorrador({
          queEncontramos: i.informe.queEncontramos,
          queHacemos: i.informe.queHacemos,
          cuandoLlamar: i.informe.cuandoLlamar,
          proximoControl: i.informe.proximoControl,
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo cargar el panel de la app.");
    } finally {
      setCargando(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pacienteId, atencionId]);

  // EL BOOLEANO EN LAS DEPENDENCIAS, NO LA FUNCIÓN. `useModulos()`
  // devuelve un objeto nuevo en cada render, así que `tieneModulo` tiene
  // una identidad distinta cada vez: con la función en la lista, el
  // efecto se volvía a disparar en cada render, `cargar()` ponía
  // `cargando = true` otra vez y el panel NO SE DIBUJABA NUNCA —se
  // quedaba en su `if (cargando) return null`— mientras le pegaba a la
  // API en un bucle. No se veía en ningún verificador: la API contesta
  // bien, es la pantalla la que no llega a pintarse.
  const hayModulo = tieneModulo("app_cliente");
  useEffect(() => {
    if (hayModulo) void cargar();
    else setCargando(false);
  }, [cargar, hayModulo]);

  // LO ESCRITO Y SIN GUARDAR, hacia arriba. Se compara contra el
  // informe que vino del servidor y no contra «el editor está abierto»:
  // abrirlo para leer y cerrarlo sin tocar nada no es un cambio.
  const informeSinGuardar =
    editando &&
    informe !== null &&
    (borrador.queEncontramos !== informe.queEncontramos ||
      borrador.queHacemos !== informe.queHacemos ||
      borrador.cuandoLlamar !== informe.cuandoLlamar ||
      borrador.proximoControl !== informe.proximoControl);
  useEffect(() => {
    onInformeSinGuardar?.(informeSinGuardar);
    // Al desmontarse, lo que había dejó de poder perderse.
    return () => onInformeSinGuardar?.(false);
  }, [informeSinGuardar, onInformeSinGuardar]);

  // EL PANEL NO EXISTE SIN EL MÓDULO. No un cartel que invite a
  // contratarlo: esta es la pantalla del médico atendiendo, y no es el
  // lugar para vender nada.
  if (!hayModulo) return null;
  if (cargando) return null;

  async function accion(p: PiezaPublicable, accion: "publicar" | "retirar" | "retener") {
    setOcupado(true);
    try {
      await appClienteExpedienteApi.cambiarPublicacion(p.tipo, p.referenciaId, accion, motivo || null);
      toast.exito(
        accion === "publicar"
          ? "Publicado. El cliente ya lo ve en su app."
          : accion === "retirar"
            ? "Retirado. El cliente dejó de verlo."
            : "Retenido. El cliente no lo ve hasta que usted lo decida."
      );
      setARetirar(null);
      setMotivo("");
      await cargar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo cambiar la publicación.");
    } finally {
      setOcupado(false);
    }
  }

  async function generarBorrador() {
    if (!atencionId) return;
    setOcupado(true);
    try {
      const r = await appClienteExpedienteApi.generarBorrador(atencionId);
      setBorrador({
        queEncontramos: r.informe.queEncontramos,
        queHacemos: r.informe.queHacemos,
        cuandoLlamar: r.informe.cuandoLlamar,
        proximoControl: r.informe.proximoControl,
      });
      setInforme(r.informe);
      setEditando(true);
      toast.aviso(r.aviso);
    } catch (err) {
      const e = err as { estado?: number; message?: string; cuerpo?: { sugerencia?: string } };
      if (e.estado === 402) {
        // SIN SALDO NO ES UN ERROR DE LA PANTALLA: el punto 1 dice que
        // el médico puede escribirlo a mano, y eso es lo que se ofrece.
        toast.aviso(`${e.message} ${e.cuerpo?.sugerencia ?? ""}`.trim());
        setEditando(true);
        return;
      }
      toast.error(e.message ?? "No se pudo generar el borrador.");
    } finally {
      setOcupado(false);
    }
  }

  async function guardar() {
    if (!atencionId) return;
    setOcupado(true);
    try {
      const r = await appClienteExpedienteApi.guardarInforme(atencionId, borrador);
      setInforme(r.informe);
      setEditando(false);
      toast.exito("Guardado. Todavía no lo ve el cliente: para eso, publíquelo.");
      await cargar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setOcupado(false);
    }
  }

  const piezaDelInforme = informe
    ? piezas.find((p) => p.tipo === "informe" && p.referenciaId === informe.id)
    : null;

  return (
    <div className="rounded-2xl border border-black/5 bg-surface p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-primary">Para la app del cliente</h3>
          <p className="mt-1 text-sm text-text-muted">
            El cliente solo ve lo que usted publique. Nada sale del expediente por su cuenta.
          </p>
        </div>
      </div>

      {/* EL INFORME DE ESTA ATENCIÓN, con su editor. */}
      {atencionId && informe && (
        <div className="mt-4 rounded-xl border border-black/5 bg-background/50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold">Resumen de la visita</span>
            {piezaDelInforme && <EstadoDePieza p={piezaDelInforme} />}
          </div>

          {!editando ? (
            <>
              {informe.queEncontramos || informe.queHacemos ? (
                <div className="mt-3 space-y-2 text-sm">
                  {informe.queEncontramos && (
                    <p className="m-0">
                      <span className="font-semibold">Qué encontramos: </span>
                      {informe.queEncontramos}
                    </p>
                  )}
                  {informe.queHacemos && (
                    <p className="m-0">
                      <span className="font-semibold">Qué vamos a hacer: </span>
                      {informe.queHacemos}
                    </p>
                  )}
                  {informe.cuandoLlamar && (
                    <p className="m-0">
                      <span className="font-semibold">Llame si: </span>
                      {informe.cuandoLlamar}
                    </p>
                  )}
                </div>
              ) : (
                <p className="mt-3 text-sm text-text-muted">
                  Todavía no hay resumen. Genérelo con IA a partir de su atención, o escríbalo.
                </p>
              )}
              {informe.generadoConIa && (
                <p className="mt-2 text-xs text-text-muted">
                  El borrador lo escribió el modelo a partir de su atención
                  {informe.revisadoNombre ? `, y lo revisó ${informe.revisadoNombre}` : ""}.
                </p>
              )}
              {puedeEditar && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="secondary" disabled={ocupado} onClick={() => void generarBorrador()}>
                    Generar borrador con IA
                  </Button>
                  <Button variant="ghost" disabled={ocupado} onClick={() => setEditando(true)}>
                    Escribir o corregir
                  </Button>
                </div>
              )}
            </>
          ) : (
            <div className="mt-3 space-y-3">
              {(
                [
                  ["queEncontramos", "Qué encontramos"],
                  ["queHacemos", "Qué vamos a hacer"],
                  ["cuandoLlamar", "Llame a la clínica si… (una señal por línea)"],
                  ["proximoControl", "Próximo control"],
                ] as const
              ).map(([clave, etiqueta]) => (
                <div key={clave}>
                  <label className="text-xs font-semibold text-text-primary">{etiqueta}</label>
                  <textarea
                    value={borrador[clave]}
                    onChange={(e) => setBorrador({ ...borrador, [clave]: e.target.value })}
                    rows={clave === "proximoControl" ? 2 : 3}
                    className="mt-1 w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
                  />
                </div>
              ))}
              <div className="flex gap-2">
                <Button disabled={ocupado} onClick={() => void guardar()}>
                  Guardar
                </Button>
                <Button variant="ghost" disabled={ocupado} onClick={() => setEditando(false)}>
                  Cancelar
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TODAS LAS PIEZAS DE ESTA MASCOTA. */}
      <div className="mt-4 space-y-2">
        {piezas.length === 0 && (
          <p className="text-sm text-text-muted">
            Todavía no hay nada para publicarle a este cliente.
          </p>
        )}
        {piezas.map((p) => (
          <div
            key={`${p.tipo}-${p.referenciaId}`}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/5 px-4 py-3"
          >
            <div className="flex flex-col gap-0.5">
              <span className="text-sm font-semibold">
                {p.titulo}
                {/* LA FECHA, ESCRITA COMO EN EL RESTO DEL SISTEMA. El
                    backend la manda aparte justamente para esto: venía
                    pegada al título y en ISO. */}
                {p.fecha ? (
                  <span className="font-normal text-text-muted">
                    {" "}
                    · {formatearFechaCorta(p.fecha, zonaHoraria)}
                  </span>
                ) : null}
              </span>
              <span className="text-xs text-text-muted">
                {ETIQUETA_TIPO[p.tipo] ?? p.tipo}
                {p.publicadoNombre ? ` · publicado por ${p.publicadoNombre}` : ""}
                {p.notaInterna ? ` · ${p.notaInterna}` : ""}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <EstadoDePieza p={p} />
              {puedeEditar && p.estado !== "publicado" && (
                <Button variant="secondary" disabled={ocupado} onClick={() => void accion(p, "publicar")}>
                  Publicar
                </Button>
              )}
              {puedeEditar && p.estado === "publicado" && (
                <Button variant="ghost" disabled={ocupado} onClick={() => setARetirar(p)}>
                  Retirar
                </Button>
              )}
              {puedeEditar && p.estado === "borrador" && (
                <Button variant="ghost" disabled={ocupado} onClick={() => void accion(p, "retener")}>
                  No publicar todavía
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>

      <Modal
        open={aRetirar !== null}
        onClose={() => setARetirar(null)}
        title="Retirar de la app del cliente"
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed">
            El cliente deja de ver «{aRetirar?.titulo}» en su app.
          </p>
          {/* LO QUE YA SALIÓ NO SE DESENVÍA, y se dice antes de tocar el
              botón. Ver el encabezado. */}
          <p className="text-sm leading-relaxed text-text-muted">
            El correo que se le mandó al publicarlo <strong>no se puede recoger</strong>. Si hace
            falta, llámelo.
          </p>
          <div>
            <label className="text-xs font-semibold text-text-primary">
              Motivo (interno, el cliente no lo ve)
            </label>
            <input
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              className="mt-1 w-full rounded-lg border border-black/10 bg-background/60 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-3">
            <Button variant="ghost" onClick={() => setARetirar(null)} disabled={ocupado}>
              Cancelar
            </Button>
            <Button onClick={() => aRetirar && void accion(aRetirar, "retirar")} disabled={ocupado}>
              Retirar
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
