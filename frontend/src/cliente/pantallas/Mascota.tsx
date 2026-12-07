import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ErrorSinConexion,
  Ficha,
  LineaPreventiva,
  apiCliente,
  guardar,
  leerGuardado,
} from "../apiCliente";
import {
  AvisoDeError,
  AvisoSinConexion,
  ChipEstado,
  FotoDeMascota,
  IconoCamara,
  IconoDeSeccion,
  IconoDocumento,
  IconoEscudo,
  IconoEstetoscopio,
  IconoFlecha,
  IconoFrasco,
  IconoJeringa,
  Pantalla,
  Separador,
  conMayuscula,
  descripcionDe,
  fechaCorta,
} from "../componentes";
import { useMarca } from "../marca";
import { recortarEnCirculo } from "../recorteDeFoto";

// ---------------------------------------------------------------------
// PANTALLA 4 · FICHA DE LA MASCOTA
//
// Foto (que el cliente puede cambiar), nombre, especie, raza, sexo,
// edad, último peso con su fecha, las vacunas con su estado y la
// desparasitación.
//
// LO QUE NO ESTÁ, Y NO ES UN OLVIDO: las visitas, los documentos y los
// resultados de laboratorio son de la fase 2, y el punto 5 pide
// explícitamente «no muestres la sección vacía». El diseño las dibuja
// como una tercera tarjeta; acá esa tarjeta no existe todavía.
//
// Y NADA INTERNO: lo que llega del backend es un conjunto cerrado de
// campos (ver `appCliente/datos.ts`). Esta pantalla no puede mostrar una
// nota clínica porque no la recibe.
// ---------------------------------------------------------------------

/** La foto que se sube: 5 MB es el tope del servidor; acá se reduce antes. */
const LADO_DE_LA_FOTO = 640;

function FilaPreventiva({ l }: { l: LineaPreventiva }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex flex-col gap-0.5">
        <span className="text-[15px] font-semibold">
          {l.etiqueta}
          {/* LA MARCA «HISTÓRICO» SE DICE. Es una dosis que la clínica no
              aplicó: el cliente la declaró. Presentarla como propia sería
              hacerle creer que la clínica la vio. */}
          {l.historico && (
            <span className="ml-1.5 text-[12px] font-semibold text-text-muted">
              (declarada por usted)
            </span>
          )}
        </span>
        <span className="text-[13px] text-text-muted">
          Aplicada {fechaCorta(l.ultimaAplicacion)}
          {l.proxima ? ` · Próxima ${fechaCorta(l.proxima)}` : ""}
        </span>
      </div>
      <ChipEstado tono={l.tono}>{l.etiquetaEstado}</ChipEstado>
    </div>
  );
}

/** Una fila de la tarjeta de secciones, con su «Nuevo» si corresponde. */
function SeccionDeLaFicha({
  a,
  titulo,
  detalle,
  nuevos,
  icono,
}: {
  a: string;
  titulo: string;
  detalle: string;
  nuevos: number;
  /** El ícono de la sección, en su círculo de tono suave. */
  icono: React.ReactNode;
}) {
  return (
    <Link
      to={a}
      className="flex min-h-11 items-center justify-between gap-3 text-text-primary no-underline"
    >
      <IconoDeSeccion>{icono}</IconoDeSeccion>
      <div className="flex flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-semibold">{titulo}</span>
        <span className="text-[13px] text-text-muted">
          {detalle}
          {nuevos > 0 ? ` · ${nuevos} ${nuevos === 1 ? "nuevo" : "nuevos"}` : ""}
        </span>
      </div>
      <div className="flex items-center gap-2">
        {nuevos > 0 && (
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{ background: "rgb(var(--color-accent))" }}
          />
        )}
        <IconoFlecha className="text-text-muted" />
      </div>
    </Link>
  );
}

export function Mascota() {
  const marca = useMarca();
  const { id = "" } = useParams();
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [guardadoEn, setGuardadoEn] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const archivo = useRef<HTMLInputElement | null>(null);
  const [asistenteDisponible, setAsistenteDisponible] = useState(false);

  async function cargar() {
    try {
      const r = await apiCliente.mascota(marca.slug, id);
      setFicha(r.mascota);
      setGuardadoEn(null);
      guardar(marca.slug, `mascota:${id}`, r.mascota);
    } catch (err) {
      // SIN CONEXIÓN: lo último que se vio, con su aviso. Con cualquier
      // otro error, el error — no tiene sentido mostrar datos viejos
      // cuando el servidor contestó algo.
      if (err instanceof ErrorSinConexion) {
        const g = leerGuardado<Ficha>(marca.slug, `mascota:${id}`);
        if (g) {
          setFicha(g.datos);
          setGuardadoEn(g.cuando);
          return;
        }
      }
      setError(err instanceof Error ? err.message : "No se pudo cargar la mascota.");
    }
  }

  useEffect(() => {
    void cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marca.slug, id]);

  useEffect(() => {
    let vivo = true;
    apiCliente
      .asistente(marca.slug)
      .then((r) => vivo && setAsistenteDisponible(r.disponible))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [marca.slug]);

  async function cambiarFoto(entrada: File) {
    setSubiendo(true);
    setError(null);
    try {
      // EL RECORTE Y LA REDUCCIÓN SON EN EL TELÉFONO. El backend no
      // tiene ninguna biblioteca de imágenes, y una foto de un celular
      // moderno pesa 4 MB y mide 4000 px: subirla entera para mostrar un
      // círculo de 88 px es gastarle los datos al cliente. Ver
      // `recorteDeFoto.ts`.
      const recortada = await recortarEnCirculo(entrada, LADO_DE_LA_FOTO);
      await apiCliente.subirFoto(marca.slug, id, recortada, "foto.jpg");
      await cargar();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudo guardar la foto. Intente con otra."
      );
    } finally {
      setSubiendo(false);
    }
  }

  if (error && !ficha) {
    return (
      <Pantalla slug={marca.slug}>
        <div className="tope-seguro flex flex-col gap-4 px-5 pb-6">
          <Link
            to={`/c/${marca.slug}/inicio`}
            aria-label="Volver"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-text-primary no-underline"
          >
            <IconoFlecha className="rotate-180" />
          </Link>
          <AvisoDeError>{error}</AvisoDeError>
        </div>
      </Pantalla>
    );
  }

  if (!ficha) {
    return (
      <Pantalla slug={marca.slug}>
        <div className="tope-seguro px-5 pb-6 text-[14px] text-text-muted">Un momento…</div>
      </Pantalla>
    );
  }

  return (
    <Pantalla
      slug={marca.slug}
      titulo={ficha.nombre}
      bajada={descripcionDe([ficha.raza ?? ficha.especie, conMayuscula(ficha.sexo), ficha.edad])}
      volverA={`/c/${marca.slug}/inicio`}
      montado
    >
      <div className="flex flex-col gap-3.5 px-5 pb-6">
        {guardadoEn && <AvisoSinConexion cuando={guardadoEn} />}

        {/* LA FOTO, MONTADA SOBRE EL BORDE DE LA FRANJA. El nombre y la
            raza ya están arriba, en el encabezado: acá queda la foto
            grande y lo que cambia —el peso—, que es lo que el dueño
            viene a mirar. */}
        <div className="foto-montada flex items-end gap-4">
          <div className="relative shrink-0">
            {/* El anillo blanco la separa del degradado: sin él, una
                foto oscura se funde con una marca oscura. */}
            <span
              className="block rounded-full"
              style={{ padding: 4, background: "rgb(var(--color-surface))" }}
            >
              <FotoDeMascota nombre={ficha.nombre} ruta={ficha.fotoUrl} slug={marca.slug} lado={96} />
            </span>
            {/* CAMBIAR LA FOTO: sin conexión no se puede, y el botón lo
                dice apagándose. «Nada se edita sin conexión» (punto 7). */}
            <button
              type="button"
              aria-label="Cambiar foto"
              disabled={subiendo || guardadoEn !== null}
              onClick={() => archivo.current?.click()}
              className="absolute -bottom-0.5 -right-0.5 flex h-[34px] w-[34px] items-center justify-center rounded-full bg-primary text-sobre-primary disabled:opacity-50"
              style={{ border: "3px solid rgb(var(--color-background))" }}
            >
              <IconoCamara />
            </button>
            <input
              ref={archivo}
              type="file"
              // `capture` NO se fuerza: con `capture="environment"`,
              // Android abre la cámara directo y no deja elegir de la
              // galería. El punto 5 pide las dos cosas, así que se deja
              // que el teléfono ofrezca el menú.
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void cambiarFoto(f);
              }}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1 pb-1">
            {ficha.pesoKg !== null && (
              <span className="text-[15px] font-bold text-text-primary">
                {ficha.pesoKg.toLocaleString("es", { maximumFractionDigits: 1 })} kg
              </span>
            )}
            {ficha.pesoKg !== null && ficha.pesoFecha && (
              <span className="text-[13px] text-text-muted">
                pesado el {fechaCorta(ficha.pesoFecha)}
              </span>
            )}
          </div>
        </div>

        {subiendo && (
          <div className="text-[13px] font-semibold text-primary">Guardando la foto…</div>
        )}
        {error && <AvisoDeError>{error}</AvisoDeError>}

        {/* VACUNAS */}
        <div className="flex flex-col gap-3 rounded-[18px] bg-surface p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <IconoDeSeccion tamano={36}>
                <IconoJeringa tamano={18} />
              </IconoDeSeccion>
              <h2 className="m-0 text-[16px] font-bold">Vacunas</h2>
            </div>
            {ficha.tieneCarne && (
              <Link
                to={`/c/${marca.slug}/mascotas/${ficha.id}/carne`}
                className="flex min-h-11 items-center gap-1.5 text-[14px] font-bold text-primary no-underline"
              >
                Ver carné
                <IconoFlecha tamano={18} />
              </Link>
            )}
          </div>
          {ficha.vacunas.length === 0 && (
            <span className="text-[14px] text-text-muted">
              Todavía no hay vacunas registradas en {marca.nombre}.
            </span>
          )}
          {ficha.vacunas.map((v, i) => (
            <div key={v.serie} className="flex flex-col gap-3">
              {i > 0 && <Separador />}
              <FilaPreventiva l={v} />
            </div>
          ))}
        </div>

        {/* DESPARASITACIÓN */}
        <div className="flex flex-col gap-3 rounded-[18px] bg-surface p-4">
          <div className="flex items-center gap-2.5">
            <IconoDeSeccion tamano={36}>
              <IconoEscudo tamano={18} />
            </IconoDeSeccion>
            <h2 className="m-0 text-[16px] font-bold">Desparasitación</h2>
          </div>
          {ficha.desparasitaciones.length === 0 && (
            <span className="text-[14px] text-text-muted">
              Todavía no hay desparasitaciones registradas.
            </span>
          )}
          {ficha.desparasitaciones.map((d, i) => (
            <div key={d.serie} className="flex flex-col gap-3">
              {i > 0 && <Separador />}
              <FilaPreventiva l={d} />
            </div>
          ))}
        </div>

        {/* FASE 2 · VISITAS, DOCUMENTOS Y RESULTADOS.
            Una tarjeta con tres filas, como el diseño. CADA FILA SOLO
            APARECE SI HAY ALGO: una sección que diga «0 documentos» es
            una sección vacía, y el punto 5 de la fase 1 pedía no
            dibujarlas. */}
        {(ficha.visitas.total > 0 ||
          ficha.documentos.total > 0 ||
          ficha.resultados.total > 0) && (
          <div className="flex flex-col gap-3 rounded-[18px] bg-surface p-4">
            {ficha.visitas.total > 0 && (
              <SeccionDeLaFicha
                a={`/c/${marca.slug}/mascotas/${ficha.id}/visitas`}
                titulo="Visitas"
                icono={<IconoEstetoscopio />}
                detalle={`${ficha.visitas.total} ${ficha.visitas.total === 1 ? "resumen" : "resúmenes"}`}
                nuevos={ficha.visitas.nuevos}
              />
            )}
            {ficha.documentos.total > 0 && (
              <>
                {ficha.visitas.total > 0 && <Separador />}
                <SeccionDeLaFicha
                  a={`/c/${marca.slug}/mascotas/${ficha.id}/documentos`}
                  titulo="Documentos de la clínica"
                icono={<IconoDocumento />}
                  detalle={`${ficha.documentos.total} ${ficha.documentos.total === 1 ? "documento" : "documentos"}`}
                  nuevos={ficha.documentos.nuevos}
                />
              </>
            )}
            {ficha.resultados.total > 0 && (
              <>
                {(ficha.visitas.total > 0 || ficha.documentos.total > 0) && <Separador />}
                <SeccionDeLaFicha
                  a={`/c/${marca.slug}/mascotas/${ficha.id}/resultados`}
                  titulo="Resultados de laboratorio"
                icono={<IconoFrasco />}
                  detalle={`${ficha.resultados.total} ${ficha.resultados.total === 1 ? "estudio" : "estudios"}`}
                  nuevos={ficha.resultados.nuevos}
                />
              </>
            )}
          </div>
        )}

        {/* LA RECETA, cuando hay alguna dosis para hoy. El acceso
            completo está adentro del informe de su visita; este atajo
            existe porque la dosis de hoy es lo que se busca con una
            mano. */}
        {ficha.dosisPendientesHoy > 0 && (
          <Link
            to={`/c/${marca.slug}/mascotas/${ficha.id}/receta`}
            className="flex items-center justify-between gap-3 rounded-[18px] p-4 no-underline"
            style={{
              background: "rgb(var(--estado-aviso-fondo))",
              color: "rgb(var(--estado-aviso-texto))",
            }}
          >
            <span className="text-[15px] font-semibold">
              {ficha.dosisPendientesHoy === 1
                ? "Queda 1 dosis para hoy"
                : `Quedan ${ficha.dosisPendientesHoy} dosis para hoy`}
            </span>
            <IconoFlecha tamano={18} />
          </Link>
        )}

        {/* EL ASISTENTE (pantalla 21). La entrada EXISTE SOLO SI la
            clínica lo tiene encendido y hay saldo: el backend contesta
            `disponible: false` en los dos casos y acá no se dibuja
            nada. Un botón gris con «no disponible» le contaría al
            cliente un problema de la clínica que no es suyo. */
        }
        {asistenteDisponible && (
          <Link
            to={`/c/${marca.slug}/mascotas/${ficha.id}/asistente`}
            className="flex items-center justify-between gap-3 rounded-[18px] bg-surface p-4 no-underline"
          >
            <div className="flex flex-col gap-0.5">
              <span className="text-[15px] font-semibold">Consultar al asistente</span>
              <span className="text-[13px] text-text-tenue-fuerte">
                Orienta con lo que la clínica tiene registrado. No reemplaza a la veterinaria.
              </span>
            </div>
            <IconoFlecha tamano={18} />
          </Link>
        )}
      </div>
    </Pantalla>
  );
}
