import { useEffect, useState } from "react";
import { Badge, Button, Card, CardDescription, CardTitle, Modal, useToast } from "../ui";
import { facturacionCrApi } from "../../lib/facturacionCrApi";

// ---------------------------------------------------------------------
// «¿ESTA CLÍNICA MANDA COMPROBANTES A HACIENDA?» — pantallas de caja, 1/3
// ---------------------------------------------------------------------
//
// El backend está desde el 15/12 (`GET` y `PUT /envio-a-hacienda`,
// `apagadoPorLaClinica`, el documento interno) y **ninguna pantalla lo
// llamaba**: el interruptor que destraba la marcha blanca de Medicavet
// solo se podía mover con una llamada a mano.
//
// ---------------------------------------------------------------------
// DOS APAGADOS QUE SE PARECEN Y NO SON LO MISMO
// ---------------------------------------------------------------------
//
// · LO APAGÓ LA CLÍNICA: la caja funciona, cada venta queda con un
//   documento interno y nada sale a Hacienda. Se puede volver a encender
//   desde acá.
// · LO BLOQUEÓ LA PLATAFORMA: algo está mal --falta el certificado, la
//   clave venció, Hacienda rechaza-- y la clínica NO lo puede levantar.
//
// La pantalla los distingue y en el segundo caso **no muestra el botón**:
// ofrecer un botón que va a fallar es peor que no ofrecerlo, porque deja
// a quien lo aprieta pensando que el problema es suyo.
//
// ---------------------------------------------------------------------
// APAGAR PIDE CONFIRMACIÓN; ENCENDER, NO
// ---------------------------------------------------------------------
//
// Apagar cambia lo que la clínica le entrega al cliente --un documento
// interno en vez de una factura electrónica-- y eso no se descubre hasta
// que alguien reclama. Encender es volver a lo normal.
//
// Y LO QUE PASÓ MIENTRAS ESTUVO APAGADO NO SE MANDA DESPUÉS: emitir esas
// ventas al encender duplicaría el ingreso declarado, porque el cobro ya
// quedó registrado. Lo dice el aviso, antes de apretar.
// ---------------------------------------------------------------------

export function InterruptorDeEnvio() {
  const toast = useToast();
  const [estado, setEstado] = useState<{
    encendido: boolean;
    apagadoPorLaClinica: boolean;
    motivo: string | null;
  } | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  const cargar = () => {
    facturacionCrApi
      .envioAHacienda()
      .then(setEstado)
      .catch((e: Error) => toast.error(e.message));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(cargar, []);

  const cambiar = async (encendido: boolean) => {
    setOcupado(true);
    try {
      const r = await facturacionCrApi.cambiarEnvioAHacienda(encendido);
      // EL AVISO DEL BACKEND SE MUESTRA TAL CUAL: dice qué pasa con las
      // ventas de ahora en más y qué pasa con las de antes, y volver a
      // redactarlo acá serían dos textos que un día no coinciden.
      toast.exito(r.aviso ?? (encendido ? "Envío encendido." : "Envío apagado."));
      setConfirmando(false);
      cargar();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  if (!estado) return <p className="text-sm text-text-muted">Leyendo el interruptor…</p>;

  const bloqueadoPorLaPlataforma = !estado.encendido && !estado.apagadoPorLaClinica;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>
            Enviar comprobantes a Hacienda{" "}
            <Badge variant={estado.encendido ? "success" : "warning"}>
              {estado.encendido ? "encendido" : "apagado"}
            </Badge>
          </CardTitle>
          <CardDescription>
            Con el envío apagado, la caja cobra igual y cada venta queda con un documento interno
            sin valor fiscal. Es lo que permite empezar a cobrar antes de terminar de configurar la
            facturación electrónica.
          </CardDescription>
        </div>
        {/* SIN BOTÓN CUANDO EL BLOQUEO NO ES DE LA CLÍNICA. */}
        {!bloqueadoPorLaPlataforma && (
          <Button
            variant={estado.encendido ? "secondary" : "primary"}
            disabled={ocupado}
            onClick={() => (estado.encendido ? setConfirmando(true) : void cambiar(true))}
          >
            {estado.encendido ? "Apagar el envío" : "Encender el envío"}
          </Button>
        )}
      </div>

      {bloqueadoPorLaPlataforma && (
        <div className="mt-3 rounded-xl border border-error/40 bg-error/10 p-3 text-sm text-text-secondary">
          <p className="font-semibold text-text-primary">
            Este bloqueo no lo puso la clínica, así que no se levanta desde acá.
          </p>
          <p className="mt-1">{estado.motivo}</p>
        </div>
      )}

      {!estado.encendido && estado.apagadoPorLaClinica && (
        <p className="mt-3 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-text-secondary">
          Al encenderlo, el envío arranca desde la venta siguiente:{" "}
          <strong>lo que se cobró mientras estuvo apagado no se manda hacia atrás</strong>, porque
          emitirlo después duplicaría el ingreso declarado.
        </p>
      )}

      <Modal
        open={confirmando}
        onClose={() => setConfirmando(false)}
        title="¿Apagar el envío a Hacienda?"
        ancho="md"
      >
        <p className="text-sm text-text-secondary">
          La caja sigue funcionando y se puede cobrar igual. Lo que cambia es lo que recibe el
          cliente: un <strong>documento interno sin valor fiscal</strong> en vez de una factura
          electrónica.
        </p>
        <p className="mt-2 text-sm text-text-secondary">
          Y lo que se cobre mientras esté apagado <strong>no se manda después</strong>: al volver a
          encenderlo, el envío arranca desde la venta siguiente.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmando(false)} disabled={ocupado}>
            Cancelar
          </Button>
          <Button variant="danger" onClick={() => void cambiar(false)} disabled={ocupado}>
            {ocupado ? "Apagando…" : "Sí, apagar el envío"}
          </Button>
        </div>
      </Modal>
    </Card>
  );
}
