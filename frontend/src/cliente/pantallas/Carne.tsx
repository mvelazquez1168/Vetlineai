import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  Carne as DatosCarne,
  ErrorSinConexion,
  apiCliente,
  descargarAutenticado,
  guardar,
  leerGuardado,
} from "../apiCliente";
import {
  AvisoDeError,
  AvisoSinConexion,
  FotoDeMascota,
  IconoFlecha,
  descripcionDe,
  conMayuscula,
  fechaCorta,
} from "../componentes";
import { useMarca } from "../marca";
import { QrDelCarne } from "../qr";

// ---------------------------------------------------------------------
// PANTALLA 5 · CARNÉ DE VACUNAS
//
// La única pantalla de la app con fondo oscuro: el diseño pone el carné
// como una tarjeta blanca sobre verde #12302F, para que se lea como un
// documento y no como otra pantalla más.
//
// Los dos botones del pie son los del diseño: «Descargar PDF» en blanco
// y «Compartir» en naranja.
//
// COMPARTIR USA EL MENÚ DEL TELÉFONO (`navigator.share`), que es lo que
// el punto 6 pide. Donde no existe —un escritorio—, el botón copia el
// enlace de verificación, que es lo útil que queda: mandárselo a la
// guardería por donde sea.
// ---------------------------------------------------------------------

/** Ver la nota de la tabla, más abajo. */
const COLUMNAS_DEL_CARNE = "1.4fr 1fr 1fr";

export function Carne() {
  const marca = useMarca();
  const { id = "" } = useParams();
  const [carne, setCarne] = useState<DatosCarne | null>(null);
  const [guardadoEn, setGuardadoEn] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trabajando, setTrabajando] = useState<"pdf" | "compartir" | null>(null);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    let vivo = true;
    apiCliente
      .carne(marca.slug, id)
      .then((c) => {
        if (!vivo) return;
        setCarne(c);
        setGuardadoEn(null);
        guardar(marca.slug, `carne:${id}`, c);
      })
      .catch((err) => {
        if (!vivo) return;
        // EL CARNÉ SIN CONEXIÓN es uno de los dos que el punto 7 nombra
        // («muestra lo último que vio: mascotas y carné»). Lo guardado
        // sirve: el QR que ya se emitió sigue valiendo, porque el token
        // está dentro de la URL guardada.
        if (err instanceof ErrorSinConexion) {
          const g = leerGuardado<DatosCarne>(marca.slug, `carne:${id}`);
          if (g) {
            setCarne(g.datos);
            setGuardadoEn(g.cuando);
            return;
          }
        }
        setError(err instanceof Error ? err.message : "No se pudo cargar el carné.");
      });
    return () => {
      vivo = false;
    };
  }, [marca.slug, id]);

  async function descargarPdf() {
    setTrabajando("pdf");
    setError(null);
    try {
      const r = await descargarAutenticado(
        marca.slug,
        `/api/app-cliente/mi/mascotas/${id}/carne.pdf`
      );
      if (!r) {
        setError("No se pudo generar el PDF. Intente de nuevo.");
        return;
      }
      // Un ancla con `download` y no `window.open`: en iOS, abrir un
      // blob en una pestaña nueva lo muestra sin nombre de archivo y sin
      // forma de guardarlo.
      const a = document.createElement("a");
      a.href = r.url;
      a.download = r.nombre;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // La URL local se revoca DESPUÉS del clic, con un margen: hacerlo
      // en la misma vuelta cancela la descarga en Safari.
      setTimeout(() => URL.revokeObjectURL(r.url), 10_000);
    } catch {
      setError("No se pudo generar el PDF. Intente de nuevo.");
    } finally {
      setTrabajando(null);
    }
  }

  async function compartir() {
    if (!carne) return;
    setTrabajando("compartir");
    setError(null);
    try {
      const texto =
        `Carné de vacunas de ${carne.paciente.nombre} — ${carne.clinica.nombre}. ` +
        `Se puede verificar acá:`;
      if (navigator.share) {
        await navigator.share({
          title: `Carné de vacunas de ${carne.paciente.nombre}`,
          text: texto,
          url: carne.urlVerificacion,
        });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(`${texto} ${carne.urlVerificacion}`);
        setCopiado(true);
        setTimeout(() => setCopiado(false), 4000);
      }
    } catch {
      // Cancelar el menú de compartir tira una excepción. No es un
      // error: el cliente cambió de idea.
    } finally {
      setTrabajando(null);
    }
  }

  const volver = `/c/${marca.slug}/mascotas/${id}`;

  return (
    <div
      className="col-telefono flex min-h-[100dvh] flex-col gap-4 px-5"
      style={{ background: "rgb(var(--color-carne-fondo))" }}
    >
      <div className="tope-seguro flex items-center gap-3">
        <Link
          to={volver}
          aria-label="Volver"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white no-underline"
          style={{ background: "rgb(var(--color-carne-boton))" }}
        >
          <IconoFlecha className="rotate-180" />
        </Link>
        <h1 className="m-0 text-[20px] font-bold text-white">Carné de vacunas</h1>
      </div>

      {guardadoEn && <AvisoSinConexion cuando={guardadoEn} />}
      {error && <AvisoDeError>{error}</AvisoDeError>}

      {carne && (
        <div className="flex flex-col overflow-hidden rounded-[22px] bg-surface">
          {/* La franja con la marca de la clínica. */}
          <div
            className="flex items-center justify-between px-4 py-4"
            style={{ background: "rgb(var(--color-primary))" }}
          >
            {marca.logoUrl ? (
              <img
                src={marca.logoUrl}
                alt={carne.clinica.nombre}
                className="max-h-[32px] max-w-[160px] object-contain"
              />
            ) : (
              <div className="text-[17px] font-extrabold tracking-tight text-sobre-primary">
                {carne.clinica.nombre}
              </div>
            )}
            <span className="text-[12px] font-semibold text-sobre-primary/80">
              Clínica veterinaria
            </span>
          </div>

          <div className="flex flex-col gap-4 p-4.5" style={{ padding: 18 }}>
            <div className="flex items-center gap-3.5">
              {/* LA FOTO DE LA MASCOTA. El `contenido` guardado del
                  carné no la lleva —es un documento de texto, y
                  congelar una imagen dentro de él no tendría sentido—,
                  así que se arma la ruta desde el id. Si la mascota no
                  tiene foto, el endpoint responde 404 y el componente
                  cae al círculo con la huella, que es lo que el diseño
                  muestra en ese caso. */}
              <FotoDeMascota
                nombre={carne.paciente.nombre}
                ruta={`/api/app-cliente/mi/mascotas/${id}/foto`}
                slug={marca.slug}
                lado={60}
              />
              <div className="flex flex-col gap-0.5">
                <span className="text-[20px] font-bold">{carne.paciente.nombre}</span>
                <span className="text-[13px] text-text-muted">
                  {descripcionDe([
                    carne.paciente.especie,
                    carne.paciente.raza,
                    conMayuscula(carne.paciente.sexo),
                  ])}
                </span>
                <span className="text-[13px] text-text-muted">
                  Responsable: {carne.responsable.nombre}
                </span>
              </div>
            </div>

            {/* LA TABLA: vacuna · aplicada · próxima. Tres columnas, como
                el diseño. Las desparasitaciones entran en la misma tabla
                porque una guardería las pide junto con las vacunas, y
                están etiquetadas. */}
            <div
              className="flex flex-col rounded-[14px] border"
              style={{ borderColor: "rgb(var(--color-borde))" }}
            >
              {/* LAS TRES COLUMNAS NO SON IGUALES, y el diseño las dibuja
                  así porque sus ejemplos son cortos («Antirrábica»,
                  «Múltiple»). Con un nombre real —«Desparasitación
                  interna»— un tercio exacto se monta encima de la
                  fecha: visto en el navegador. La primera columna lleva
                  1,4 partes y las fechas, una cada una. */}
              <div
                className="grid border-b px-3 py-2.5 text-[11px] font-bold tracking-wide text-text-muted"
                style={{
                  borderColor: "rgb(var(--color-borde))",
                  gridTemplateColumns: COLUMNAS_DEL_CARNE,
                }}
              >
                <span>VACUNA</span>
                <span>APLICADA</span>
                <span>PRÓXIMA</span>
              </div>
              {carne.dosis.length === 0 && (
                <div className="px-3 py-3 text-[13px] text-text-muted">
                  Sin aplicaciones registradas.
                </div>
              )}
              {carne.dosis.map((d, i) => (
                <div
                  key={`${d.etiqueta}-${d.aplicada}`}
                  className={`grid px-3 py-[11px] text-[13px] ${
                    i < carne.dosis.length - 1 ? "border-b" : ""
                  }`}
                  style={{
                    borderColor: "rgb(var(--color-borde))",
                    gridTemplateColumns: COLUMNAS_DEL_CARNE,
                  }}
                >
                  <span className="break-words pr-2 font-semibold">
                    {d.etiqueta}
                    {d.historico && (
                      <span className="block text-[11px] font-normal text-text-muted">
                        declarada por usted
                      </span>
                    )}
                  </span>
                  <span>{fechaCorta(d.aplicada)}</span>
                  <span>{fechaCorta(d.proxima)}</span>
                </div>
              ))}
            </div>

            <div className="flex items-center gap-3.5">
              <QrDelCarne url={carne.urlVerificacion} lado={112} />
              <span className="text-[13px] leading-relaxed text-text-tenue-fuerte">
                Al escanearlo, quien lo revise ve este carné verificado por la clínica, sin datos de
                contacto.
              </span>
            </div>
          </div>
        </div>
      )}

      <div className="pie-seguro mt-auto grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => void descargarPdf()}
          disabled={!carne || guardadoEn !== null || trabajando !== null}
          className="h-[52px] rounded-[14px] bg-surface text-[15px] font-bold text-text-primary disabled:opacity-50"
        >
          {trabajando === "pdf" ? "Generando…" : "Descargar PDF"}
        </button>
        <button
          type="button"
          onClick={() => void compartir()}
          disabled={!carne || trabajando !== null}
          className="h-[52px] rounded-[14px] text-[15px] font-bold disabled:opacity-50"
          style={{ background: "#F07B3F", color: "#2A1004" }}
        >
          {copiado ? "Enlace copiado" : "Compartir"}
        </button>
      </div>
      {/* SIN CONEXIÓN NO SE DESCARGA EL PDF —lo genera el servidor— pero
          el carné SÍ se ve y el QR sigue valiendo. Decirlo es la
          diferencia entre un botón que no responde y uno que explica. */}
      {guardadoEn && (
        <p className="m-0 pb-2 text-center text-[12px] text-white/70">
          El PDF se descarga cuando vuelva la conexión. El código QR de arriba ya sirve.
        </p>
      )}
    </div>
  );
}
