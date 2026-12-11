import { useCallback, useEffect, useState } from "react";
import { expedienteApi, ResumenDeLaAtencion } from "../../lib/expedienteApi";
import { descargarConSesion } from "../../lib/descargas";
import { Button } from "../ui/Button";
import { Card, CardDescription, CardTitle } from "../ui/Card";
import { Input } from "../ui/Input";
import { useToast } from "../ui/Toast";
import { ResumenDeLaConsulta } from "./ResumenDeLaConsulta";

// ---------------------------------------------------------------------
// LA CONSULTA CERRADA, EN MODO LECTURA — cola C, punto 15
// ---------------------------------------------------------------------
//
// Tres cosas que faltaban, y las tres salen del mismo pedido:
//
//   1. **El resumen**: la visita leída de corrido en vez del formulario
//      con el que se escribió, deshabilitado.
//   2. **El PDF**: el papel para el dueño que lo pide y para el colega
//      a quien se deriva el paciente.
//   3. **La adenda**: lo único que se le puede agregar a una consulta
//      firmada, con su historial.
//
// SOBRE LA ADENDA, Y POR QUÉ APARECE RECIÉN HOY: el backend la tenía
// completa desde el bloque A del 07 —tabla, endpoint, validación de que
// lleve motivo y de que la atención esté cerrada— y el cliente de la
// API también. **Ninguna pantalla la llamaba.** Mientras tanto la
// atención cerrada decía «la corrección es una adenda» sin ofrecer
// ninguna forma de escribirla: el sistema nombraba una salida que no
// existía. Por la §12 de la guía, algo a lo que no se llega no existe.
//
// LA ADENDA NO ES UN COMENTARIO, Y POR ESO LLEVA MOTIVO. Es contenido
// clínico que se agrega después de la firma; el motivo es lo que
// explica por qué se agregó, y sin eso un expediente auditado no puede
// distinguir una corrección legítima de una edición tardía. El motivo
// lo exige el backend, no esta pantalla.
// ---------------------------------------------------------------------

export function PanelConsultaCerrada({
  atencionId,
  esMedico,
  completaPorDefecto = false,
}: {
  atencionId: string;
  /** Solo un médico firma contenido clínico; el endpoint es `soloMedico`. */
  esMedico: boolean;
  /**
   * Si arranca en la atención completa en vez del resumen.
   *
   * En la pestaña de la atención arranca en el resumen: es lo que se lee
   * todos los días. En el panel de detalle de la línea de tiempo
   * arranca completa, porque ahí la pantalla ya es ancha y lo que se
   * pidió es «el mismo contenido que *Ver la atención completa*».
   */
  completaPorDefecto?: boolean;
}) {
  const toast = useToast();
  const [resumen, setResumen] = useState<ResumenDeLaAtencion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [descargando, setDescargando] = useState(false);
  const [desplegarAdenda, setDesplegarAdenda] = useState(false);
  // SI SE ESTÁ VIENDO LA ATENCIÓN COMPLETA. Arranca en el resumen:
  // es lo que se lee todos los días, y la completa es para cuando
  // alguien necesita el respaldo entero.
  const [completa, setCompleta] = useState(completaPorDefecto);
  const [motivo, setMotivo] = useState("");
  const [texto, setTexto] = useState("");
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(() => {
    let vivo = true;
    expedienteApi
      .resumenDeLaAtencion(atencionId)
      .then((r) => {
        if (!vivo) return;
        setResumen(r);
        setError(null);
      })
      // Una falla NO se dibuja como una consulta vacía: eso diría que
      // ese día no se le hizo nada al paciente.
      .catch((e: unknown) => {
        if (vivo) setError(e instanceof Error ? e.message : "No se pudo leer la consulta.");
      });
    return () => {
      vivo = false;
    };
  }, [atencionId]);

  useEffect(() => cargar(), [cargar]);

  const descargar = async (): Promise<void> => {
    setDescargando(true);
    try {
      await descargarConSesion(
        `/expediente/atenciones/${atencionId}/consulta.pdf`,
        "consulta.pdf"
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo generar el PDF.");
    } finally {
      setDescargando(false);
    }
  };

  const guardarAdenda = async (): Promise<void> => {
    setGuardando(true);
    try {
      await expedienteApi.agregarAdenda(atencionId, { motivo, texto });
      setDesplegarAdenda(false);
      setMotivo("");
      setTexto("");
      toast.exito("Adenda agregada.");
      // SE RECARGA EL RESUMEN, no se mete la adenda en el estado a mano:
      // la lista que se ve tiene que ser la que quedó guardada, con su
      // autor y su hora puestos por la base.
      cargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo agregar la adenda.");
    } finally {
      setGuardando(false);
    }
  };

  if (error) {
    return (
      <Card>
        <CardTitle>La consulta</CardTitle>
        <p className="mt-1 text-sm text-error">{error}</p>
      </Card>
    );
  }
  if (!resumen) return null;

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle>La consulta</CardTitle>
            <CardDescription>
              Lo que se firmó, de corrido. Lo firmado no se edita: la corrección es una adenda.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* VER LA ATENCIÓN COMPLETA (pedido del 10 de diciembre).
                El mismo bloque, con el examen sistema por sistema, los
                consentimientos firmados y los adjuntos. Es un
                interruptor y no otra pantalla: lo que se lee es la misma
                consulta, con más o menos detalle. */}
            <Button variant="secondary" onClick={() => setCompleta((v) => !v)}>
              {completa ? "Ver el resumen" : "Ver la atención completa"}
            </Button>
            <Button variant="secondary" onClick={() => void descargar()} disabled={descargando}>
              {descargando ? "Generando…" : "Descargar o imprimir"}
            </Button>
            {esMedico && (
              <Button variant="secondary" onClick={() => setDesplegarAdenda((v) => !v)}>
                Agregar una adenda
              </Button>
            )}
          </div>
        </div>
        {/* LA ADENDA SE DESPLIEGA ACÁ, NO EN UN MODAL.
            Porque este panel se dibuja en dos lugares: en la pestaña de
            la atención y DENTRO del modal que abre la línea de tiempo
            para leer una consulta vieja. Un modal dentro de un modal es
            una pila que hay que mantener; un bloque que se abre funciona
            igual en los dos lados. */}
        {desplegarAdenda && (
          <div className="mt-3 space-y-3 rounded-lg border border-black/10 bg-black/5 p-3">
            <p className="text-xs text-text-muted">
              Lo que se agrega después de firmar queda como adenda, con su motivo, su autor y su
              hora. No modifica lo firmado.
            </p>
            <Input
              label="Motivo"
              placeholder="Resultado de laboratorio que llegó después"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
            />
            <div className="flex flex-col gap-1.5">
              <label htmlFor="adenda-texto" className="text-sm font-semibold text-text-primary">
                Qué se agrega
              </label>
              <textarea
                id="adenda-texto"
                rows={4}
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                className="rounded-lg border border-black/10 bg-background px-4 py-2.5 text-sm text-text-primary focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDesplegarAdenda(false)}>
                Cancelar
              </Button>
              <Button
                onClick={() => void guardarAdenda()}
                // LOS DOS CAMPOS SON OBLIGATORIOS, y el botón lo dice
                // antes de intentarlo: el backend rechaza una adenda sin
                // motivo o sin texto, y hacer el viaje para recibir el
                // error es peor que no dejar apretar.
                disabled={guardando || motivo.trim() === "" || texto.trim() === ""}
              >
                {guardando ? "Guardando…" : "Agregar la adenda"}
              </Button>
            </div>
          </div>
        )}
        <div className="mt-3">
          <ResumenDeLaConsulta resumen={resumen} completa={completa} />
        </div>
      </Card>

    </>
  );
}
