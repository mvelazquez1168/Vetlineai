import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Button } from "../../components/ui";
import { EstadoDeBajaDeAvisos, bajaAvisosApi } from "../../lib/fidelizacionApi";

// ---------------------------------------------------------------------
// «DEJAR DE RECIBIR ESTOS AVISOS» — la página del pie del correo
//
// Sin sesión y sin menú, como la firma a distancia y las cuatro páginas
// de respuesta: la abre el cliente de la clínica desde el enlace que le
// llegó, y no tiene cuenta en Vetline.
//
// ---------------------------------------------------------------------
// LAS TRES COSAS QUE ESTA PANTALLA TIENE QUE HACER BIEN
// ---------------------------------------------------------------------
//
// 1. **NO DAR DE BAJA SOLA.** Abrir la página no cambia nada: hace falta
//    apretar el botón. Los antivirus de correo abren los enlaces por su
//    cuenta para revisarlos, y una baja en el GET habría dado de baja a
//    media lista sin que nadie hiciera clic.
//
// 2. **DECIR QUÉ SIGUE LLEGANDO.** «Dejar de recibir avisos» asusta: la
//    persona puede pensar que ya no le va a llegar su factura ni el
//    resultado del laboratorio. Esta pantalla lo dice antes y después de
//    apretar el botón.
//
// 3. **PODER VOLVER ATRÁS, acá mismo.** El mismo enlace sirve para
//    reactivar. Quien apretó por error no tiene que llamar a la clínica.
// ---------------------------------------------------------------------

export function BajaDeAvisos() {
  const { token = "" } = useParams();
  const [estado, setEstado] = useState<EstadoDeBajaDeAvisos | null>(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    bajaAvisosApi
      .abrir(token)
      .then(setEstado)
      .catch(() => setEstado({ valido: false, mensaje: "No se pudo abrir el enlace." }))
      .finally(() => setCargando(false));
  }, [token]);

  async function cambiar(recibir: boolean) {
    setGuardando(true);
    setError(null);
    try {
      const r = await bajaAvisosApi.cambiar(token, recibir);
      setMensaje(r.mensaje);
      setEstado((anterior) => (anterior ? { ...anterior, recibe: r.recibe } : anterior));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo registrar su decisión.");
    } finally {
      setGuardando(false);
    }
  }

  if (cargando) {
    return (
      <Marco>
        <p className="text-center text-sm text-text-muted">Un momento…</p>
      </Marco>
    );
  }

  if (!estado?.valido) {
    return (
      <Marco>
        <p className="text-center text-sm text-text-primary">
          {estado?.mensaje ?? "Este enlace no es válido."}
        </p>
        <p className="mt-3 text-center text-xs text-text-muted">
          Si quiere dejar de recibir avisos, responda el correo y lo registramos nosotros.
        </p>
      </Marco>
    );
  }

  const saludo = estado.nombre ? `Hola ${estado.nombre},` : "Hola,";
  const clinica = estado.clinica?.nombre ?? "su veterinaria";

  return (
    <Marco clinica={estado.clinica}>
      <p className="text-sm text-text-primary">{saludo}</p>

      {estado.recibe ? (
        <>
          <p className="mt-3 text-sm text-text-primary">
            Hoy le enviamos avisos automáticos sobre sus mascotas: cuándo les toca una vacuna o
            una desparasitación, el recordatorio de una cita y alguna novedad de {clinica}.
          </p>
          <p className="mt-3 text-sm text-text-muted">
            Si los deja de recibir, sus documentos le siguen llegando igual: su factura, una
            receta, un resultado de laboratorio o un certificado.
          </p>
          <div className="mt-5">
            <Button variant="secondary" onClick={() => cambiar(false)} disabled={guardando}>
              {guardando ? "Un momento…" : "Dejar de recibir estos avisos"}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-3 text-sm text-text-primary">
            {mensaje ??
              `No le estamos enviando avisos automáticos. Sus documentos —factura, receta, resultados— le siguen llegando.`}
          </p>
          <div className="mt-5">
            <Button onClick={() => cambiar(true)} disabled={guardando}>
              {guardando ? "Un momento…" : "Quiero volver a recibirlos"}
            </Button>
          </div>
        </>
      )}

      {estado.recibe && mensaje ? (
        <p className="mt-4 text-sm text-text-primary">{mensaje}</p>
      ) : null}
      {error ? <p className="mt-4 text-sm text-danger">{error}</p> : null}

      <p className="mt-6 text-center text-xs text-text-muted">
        Si prefiere hablar con alguien, escríbale directamente a {clinica}.
      </p>
    </Marco>
  );
}

// El mismo marco que las páginas de respuesta: tarjeta centrada, logo de
// la clínica arriba y nada más. No se reusa el de `RespuestaPublica`
// porque es local a ese archivo; promoverlo a un componente compartido
// es un cambio que toca esa pantalla, y no es lo que este trabajo pide.
function Marco({
  clinica,
  children,
}: {
  clinica?: { nombre: string; logoUrl: string | null };
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md rounded-2xl border border-black/5 bg-surface p-6 shadow-sm">
        {clinica ? (
          <div className="mb-5 flex flex-col items-center gap-2">
            {clinica.logoUrl ? (
              <img
                src={clinica.logoUrl}
                alt={clinica.nombre}
                className="max-h-14 max-w-[70%] object-contain"
              />
            ) : null}
            <p className="text-sm font-semibold text-text-primary">{clinica.nombre}</p>
          </div>
        ) : null}
        {children}
      </div>
    </div>
  );
}
