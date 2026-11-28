import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { LoadingState } from "../components/ui/LoadingState";

// ---------------------------------------------------------------------
// VERIFICAR UN CERTIFICADO DE VACUNAS — la página del QR.
//
// La abre quien RECIBE el certificado: una guardería, un hotel de
// mascotas, un criadero, quien revisa papeles en una frontera. No tiene
// cuenta en el sistema y no la va a tener.
//
// Por eso, igual que la firma a distancia:
//
//   * no tiene el marco de la aplicación, ni menú, ni nada que insinúe
//     que hay más para ver;
//   * no usa `useAuth` ni el token de sesión. Si alguien abre el enlace
//     en un navegador donde está la sesión de la clínica, no cambia
//     nada de lo que ve;
//   * **muestra lo que el papel decía, ni un dato más.** El servidor
//     devuelve el contenido GUARDADO el día de la emisión, no una
//     consulta nueva al expediente. Así, un certificado de marzo no
//     filtra lo que pasó en abril.
//
// LO QUE ESTA PÁGINA TIENE QUE RESPONDER, y nada más que eso: ¿lo emitió
// esta clínica?, ¿cuándo?, ¿para qué paciente?, ¿qué dosis dice? Y
// cuáles de esas dosis son HISTÓRICAS —las que la clínica no aplicó—,
// porque es la única parte del papel que distingue un certificado
// honesto de uno que presenta como propio lo que el cliente contó.
// ---------------------------------------------------------------------

const API = (import.meta.env.VITE_API_URL as string) ?? "/api";

interface Dosis {
  fecha: string;
  tipo: string;
  producto: string;
  lote: string | null;
  proxima: string | null;
  aplicadaPor: string | null;
  historico: boolean;
}

interface Contenido {
  clinica: { nombre: string; direccion: string | null; telefono: string | null };
  paciente: {
    nombre: string;
    especie: string | null;
    raza: string | null;
    sexo: string | null;
    fechaNacimiento: string | null;
    microchip: string | null;
    expediente: number | null;
  };
  propietario: { nombre: string; identificacion: string | null };
  medico: { nombre: string; colegiatura: string | null };
  dosis: Dosis[];
  emitidoEn: string;
}

interface Respuesta {
  valido: boolean;
  emitidoEn?: string;
  huella?: string;
  contenido?: Contenido;
}

function fechaLarga(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("es-CR", { day: "numeric", month: "long", year: "numeric" });
}

export function VerificarCertificado() {
  const { token = "" } = useParams();
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    fetch(`${API}/certificado/${encodeURIComponent(token)}`)
      .then(async (r) => {
        const cuerpo = await r.json().catch(() => null);
        if (!r.ok) throw new Error(cuerpo?.error ?? "No se pudo verificar el certificado.");
        return cuerpo as Respuesta;
      })
      .then((d) => vivo && setDatos(d))
      .catch((e) => vivo && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      vivo = false;
    };
  }, [token]);

  if (error) {
    return (
      <Marco>
        <div className="rounded-lg border border-error/30 bg-error/5 p-4 text-sm text-text-primary">
          {error}
        </div>
      </Marco>
    );
  }
  if (!datos) {
    return (
      <Marco>
        <LoadingState etiqueta="Verificando el certificado…" cantidad={5} />
      </Marco>
    );
  }

  // Un token que no existe no es un error: es una respuesta. Quien tiene
  // el papel en la mano necesita leer «esto no lo emitimos nosotros».
  if (!datos.valido || !datos.contenido) {
    return (
      <Marco>
        <div className="rounded-lg border border-error/30 bg-error/5 p-5">
          <p className="text-lg font-semibold text-error">Este certificado no se pudo verificar</p>
          <p className="mt-2 text-sm text-text-primary">
            El código del documento no corresponde a ningún certificado emitido. Puede que el
            documento no sea auténtico, o que el código se haya copiado incompleto. Si lo escaneó,
            pruebe de nuevo; si lo escribió a mano, revise cada carácter.
          </p>
        </div>
      </Marco>
    );
  }

  const c = datos.contenido;
  const hayHistoricas = c.dosis.some((d) => d.historico);

  return (
    <Marco>
      <div className="rounded-lg border border-success/30 bg-success/5 p-5">
        <p className="text-lg font-semibold text-success">Certificado auténtico</p>
        <p className="mt-1 text-sm text-text-primary">
          Lo emitió <strong>{c.clinica.nombre}</strong> el {fechaLarga(datos.emitidoEn ?? c.emitidoEn)}
          . Lo que ve a continuación es exactamente lo que el documento decía el día que se emitió.
        </p>
      </div>

      <section className="mt-5 rounded-lg border border-primary-borde bg-surface p-5">
        <h2 className="text-base font-semibold text-text-primary">Paciente</h2>
        <dl className="mt-3 grid grid-cols-1 gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
          <Dato etiqueta="Nombre" valor={c.paciente.nombre} />
          <Dato etiqueta="Especie" valor={c.paciente.especie} />
          <Dato etiqueta="Raza" valor={c.paciente.raza} />
          <Dato etiqueta="Sexo" valor={c.paciente.sexo} />
          <Dato
            etiqueta="Fecha de nacimiento"
            valor={c.paciente.fechaNacimiento ? fechaLarga(c.paciente.fechaNacimiento) : null}
          />
          <Dato etiqueta="Microchip" valor={c.paciente.microchip} />
          <Dato
            etiqueta="Expediente"
            valor={c.paciente.expediente ? String(c.paciente.expediente) : null}
          />
          <Dato etiqueta="Propietario" valor={c.propietario.nombre} />
        </dl>
      </section>

      <section className="mt-5 rounded-lg border border-primary-borde bg-surface p-5">
        <h2 className="text-base font-semibold text-text-primary">
          Vacunas y desparasitaciones
        </h2>
        {c.dosis.length === 0 ? (
          <p className="mt-3 text-sm text-text-muted">
            El certificado no registra ninguna dosis.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead>
                <tr className="border-b border-primary-borde text-xs uppercase text-text-muted">
                  <th className="py-2 pr-3 font-semibold">Fecha</th>
                  <th className="py-2 pr-3 font-semibold">Tipo</th>
                  <th className="py-2 pr-3 font-semibold">Producto</th>
                  <th className="py-2 pr-3 font-semibold">Lote</th>
                  <th className="py-2 pr-3 font-semibold">Próxima</th>
                  <th className="py-2 font-semibold">Aplicó</th>
                </tr>
              </thead>
              <tbody>
                {c.dosis.map((d, i) => (
                  <tr key={i} className="border-b border-primary-borde/50 align-top">
                    <td className="py-2 pr-3 whitespace-nowrap">{fechaLarga(d.fecha)}</td>
                    <td className="py-2 pr-3 capitalize">{d.tipo}</td>
                    <td className="py-2 pr-3">
                      {d.producto}
                      {d.historico && (
                        <span className="ml-2 rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase text-warning ring-1 ring-warning/40">
                          histórico
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3">{d.lote ?? "—"}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {d.proxima ? fechaLarga(d.proxima) : "—"}
                    </td>
                    <td className="py-2">{d.aplicadaPor ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {hayHistoricas && (
          <p className="mt-3 rounded border border-warning/40 bg-warning/5 p-3 text-sm text-text-primary">
            Las dosis marcadas <strong>histórico</strong> no las aplicó esta clínica: las registró
            por lo que informó el propietario, con el documento que trajo de otra clínica. Figuran
            en el expediente, pero la clínica no las certifica como propias.
          </p>
        )}
      </section>

      <section className="mt-5 rounded-lg border border-primary-borde bg-surface p-5 text-sm">
        <h2 className="text-base font-semibold text-text-primary">Emitido por</h2>
        <p className="mt-2 text-text-primary">
          {c.medico.nombre}
          {c.medico.colegiatura && ` · colegiatura ${c.medico.colegiatura}`}
        </p>
        <p className="mt-1 text-text-muted">
          {c.clinica.nombre}
          {c.clinica.direccion && ` · ${c.clinica.direccion}`}
          {c.clinica.telefono && ` · ${c.clinica.telefono}`}
        </p>
        {datos.huella && (
          <p className="mt-3 break-all text-xs text-text-muted">
            Código de verificación del documento: {datos.huella.slice(0, 16).toUpperCase()}. Debe
            coincidir con el que está impreso junto al código de barras bidimensional.
          </p>
        )}
      </section>
    </Marco>
  );
}

function Marco({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background px-4 py-8">
      <div className="mx-auto w-full max-w-3xl">
        <p className="mb-5 text-sm font-semibold uppercase tracking-wide text-text-muted">
          Verificación de certificado
        </p>
        {children}
      </div>
    </div>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string | null }) {
  return (
    <div>
      <dt className="text-xs uppercase text-text-muted">{etiqueta}</dt>
      <dd className="text-text-primary">{valor || "—"}</dd>
    </div>
  );
}
