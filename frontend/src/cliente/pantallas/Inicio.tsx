import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BannerDelCliente, Inicio as DatosInicio, Mascota, Novedad, apiCliente } from "../apiCliente";
import { CarruselDeBanners } from "./Promociones";
import {
  AvisoSinConexion,
  ChipEstado,
  FotoDeMascota,
  IconoCampana,
  IconoFlecha,
  IconoJeringa,
  IconoReloj,
  Pantalla,
  descripcionDe,
} from "../componentes";
import { useMarca } from "../marca";

// ---------------------------------------------------------------------
// PANTALLA 3 · INICIO
//
// Saludo, y las mascotas activas en tarjetas con su foto, su especie, su
// raza, su edad y LO PRÓXIMO QUE NECESITA ATENCIÓN. Ese último renglón
// lo resuelve el backend con `preventivos_vigentes` y los umbrales de la
// clínica: la pantalla no compara ninguna fecha.
//
// QUÉ NO VA EN ESTA FASE, Y DÓNDE QUEDA SU LUGAR
//
// El punto 4 dice: «el carrusel de promociones y el bloque "Lo próximo"
// no van en esta fase. Deja su lugar previsto en el diseño, sin
// contenido de relleno. Tampoco la dosis de hoy».
//
// «Dejar el lugar previsto sin contenido de relleno» no puede ser un
// rectángulo gris que diga «próximamente»: eso es contenido de relleno.
// Lo que se hace es NO dibujar nada y que el orden del diseño quede
// intacto —el carrusel iba entre el saludo y las tarjetas, «Lo próximo»
// debajo— para que las fases 2 y 4 lo inserten sin mover nada de lo que
// ya está. Los comentarios de abajo marcan los dos lugares.
// ---------------------------------------------------------------------

function TarjetaDeMascota({ slug, m }: { slug: string; m: Mascota }) {
  return (
    <Link
      to={`/c/${slug}/mascotas/${m.id}`}
      className="flex flex-col gap-3.5 rounded-[18px] bg-surface p-4 text-text-primary no-underline"
    >
      <div className="flex items-center gap-3.5">
        <FotoDeMascota nombre={m.nombre} ruta={m.fotoUrl} slug={slug} lado={56} />
        <div className="flex flex-1 flex-col gap-0.5">
          <span className="text-[18px] font-bold">{m.nombre}</span>
          <span className="text-[13px] text-text-muted">
            {descripcionDe([m.raza ?? m.especie, m.edad])}
          </span>
        </div>
        <IconoFlecha className="text-text-muted" />
      </div>

      {/* LO PRÓXIMO QUE NECESITA ATENCIÓN, o «Todo al día». El diseño lo
          dibuja como una franja teñida con su ícono adentro de la
          tarjeta, y ese es el renglón que el punto 4 pide. */}
      <div
        className="flex items-center gap-2.5 rounded-[12px] px-3 py-2.5"
        style={{
          background:
            m.resumenPreventivo.tono === "ok"
              ? "rgb(var(--estado-ok-fondo))"
              : m.resumenPreventivo.tono === "aviso"
                ? "rgb(var(--estado-aviso-fondo))"
                : m.resumenPreventivo.tono === "alerta"
                  ? "rgb(var(--estado-alerta-fondo))"
                  : "rgb(var(--estado-neutro-fondo))",
          color:
            m.resumenPreventivo.tono === "ok"
              ? "rgb(var(--estado-ok-texto))"
              : m.resumenPreventivo.tono === "aviso"
                ? "rgb(var(--estado-aviso-texto))"
                : m.resumenPreventivo.tono === "alerta"
                  ? "rgb(var(--estado-alerta-texto))"
                  : "rgb(var(--estado-neutro-texto))",
        }}
      >
        <IconoJeringa className="shrink-0" />
        <span className="text-[14px]">{m.resumenPreventivo.texto}</span>
      </div>

      {/* FASE 2 · LA DOSIS DE HOY. Va DEBAJO del renglón del preventivo
          y no en su lugar: son dos cosas distintas —una vacuna que
          vence y una pastilla que hay que dar hoy— y el diseño las
          dibuja como dos franjas. */}
      {m.dosisPendientesHoy > 0 && (
        <div
          className="flex items-center gap-2.5 rounded-[12px] px-3 py-2.5"
          style={{
            background: "rgb(var(--estado-aviso-fondo))",
            color: "rgb(var(--estado-aviso-texto))",
          }}
        >
          <IconoReloj className="shrink-0" />
          <span className="text-[14px]">
            {m.dosisPendientesHoy === 1
              ? "Queda 1 dosis para hoy"
              : `Quedan ${m.dosisPendientesHoy} dosis para hoy`}
          </span>
        </div>
      )}
    </Link>
  );
}

// ---------------------------------------------------------------------
// «LO PRÓXIMO» (fase 2, punto 6).
//
// El lugar que la fase 1 dejó marcado. Muestra lo que el médico
// publicó y el cliente todavía no abrió: un informe, un documento, un
// resultado.
//
// SOLO LO NO LEÍDO, y lo resuelve el servidor. Un bloque que acumula
// todo deja de mirarse, y lo que este tiene que lograr es que el
// informe de ayer se lea una vez.
// ---------------------------------------------------------------------

const ETIQUETA_NOVEDAD: Record<Novedad["tipo"], string> = {
  informe: "Resumen de la visita",
  documento: "Documento de la clínica",
  resultado: "Resultado de laboratorio",
};

function rutaDeNovedad(slug: string, n: Novedad): string {
  if (n.tipo === "informe") return `/c/${slug}/informes/${n.referenciaId}`;
  if (n.tipo === "documento") return `/c/${slug}/mascotas/${n.pacienteId}/documentos`;
  return `/c/${slug}/mascotas/${n.pacienteId}/resultados`;
}

function LoProximo({ slug, novedades }: { slug: string; novedades: Novedad[] }) {
  if (novedades.length === 0) return null;
  return (
    <div className="flex flex-col gap-2.5">
      <h2 className="m-0 text-[16px] font-bold">Lo próximo</h2>
      {novedades.map((n) => (
        <Link
          key={`${n.tipo}-${n.referenciaId}`}
          to={rutaDeNovedad(slug, n)}
          className="flex flex-col gap-1.5 rounded-[18px] p-4 no-underline"
          style={{
            background: "rgb(var(--color-primary))",
            color: "rgb(var(--color-sobre-primary))",
          }}
        >
          <span className="text-[12px] font-semibold tracking-wide opacity-80">NUEVO</span>
          <span className="text-[16px] font-bold">
            {ETIQUETA_NOVEDAD[n.tipo]} de {n.pacienteNombre}
          </span>
          <span className="text-[13px] opacity-90">
            {[n.detalle, n.titulo].filter(Boolean).join(" · ")} · Toque para leerlo
          </span>
        </Link>
      ))}
    </div>
  );
}

export function Inicio({
  datos,
  guardadoEn,
}: {
  datos: DatosInicio;
  /** Si está, los datos salieron del teléfono y no de la red. */
  guardadoEn: string | null;
}) {
  const marca = useMarca();
  const primerNombre = datos.cliente.nombre.trim().split(/\s+/)[0] || "";
  const [banners, setBanners] = useState<BannerDelCliente[]>([]);
  const [sinLeer, setSinLeer] = useState(0);

  useEffect(() => {
    let vivo = true;
    apiCliente
      .banners(marca.slug, "inicio")
      .then((r) => vivo && setBanners(r.banners))
      .catch(() => {
        /* sin promociones la pantalla se dibuja igual */
      });
    // EL PUNTO DE LA CAMPANA, aparte. Si falla no se dibuja: un
    // contador que no se pudo leer es cero y no un error en pantalla.
    apiCliente
      .avisosSinLeer(marca.slug)
      .then((r) => vivo && setSinLeer(r.sinLeer))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [marca.slug]);

  return (
    // `conCinta={false}`: Inicio pone la suya, alta, con el logo y el
    // saludo encima. Dos cintas serían dos franjas pegadas.
    <Pantalla slug={marca.slug} conCinta={false}>
      <div className="cinta-marca cinta-marca-alta" aria-hidden="true" />
      <div className="sobre-la-cinta flex flex-col gap-4 px-6 pb-6">
        {/* SOBRE LA CINTA, EL TEXTO VA EN `sobre-primary`: el color que
            `tema.ts` calculó para que se lea encima del primario, sea
            este el celeste de una clínica o el amarillo de otra. */}
        <div className="flex items-center justify-between text-sobre-primary">
          {marca.logoUrl ? (
            <img
              src={marca.logoUrl}
              alt={marca.nombre}
              className="max-h-[36px] max-w-[180px] object-contain"
            />
          ) : (
            <div className="text-[18px] font-extrabold tracking-tight">{marca.nombre}</div>
          )}
          {/* LA CAMPANA (pantalla 16, fase 4). El punto sale del conteo
              real de `notificaciones` sin leer: no hay un contador
              propio que pueda discrepar con lo que muestra la lista. */}
          <Link
            to={`/c/${marca.slug}/avisos`}
            aria-label={sinLeer > 0 ? `Avisos, ${sinLeer} sin leer` : "Avisos"}
            className="relative flex h-11 w-11 items-center justify-center text-sobre-primary no-underline"
          >
            <IconoCampana />
            {sinLeer > 0 && (
              <span
                aria-hidden="true"
                className="absolute right-[9px] top-[8px] h-[10px] w-[10px] rounded-full border-2"
                style={{
                  // SOBRE LA CINTA, EL PUNTO NO PUEDE SER DEL COLOR DE
                  // LA CINTA. Era `bg-primary` con borde del fondo: en
                  // Inicio ahora está justamente encima del primario, y
                  // desaparecía. Se invierte: relleno del color que se
                  // lee encima, borde del primario.
                  background: "rgb(var(--color-sobre-primary))",
                  borderColor: "rgb(var(--color-primary))",
                }}
              />
            )}
          </Link>
        </div>

        <h1 className="m-0 text-[26px] font-bold leading-tight text-sobre-primary">
          {primerNombre ? `Hola, ${primerNombre}` : "Hola"}
        </h1>

        {guardadoEn && <AvisoSinConexion cuando={guardadoEn} />}

        {/* EL CARRUSEL DE PROMOCIONES (prompt 17). Se pide aparte y no
            dentro de `/mi/inicio`: un banner que tarda no puede
            retrasar la pantalla donde el dueño viene a ver si su perro
            tiene una vacuna vencida. Si falla, no se dibuja nada. */}
        <CarruselDeBanners banners={banners} />
        {/* LA ENTRADA A LA PANTALLA 17, y solo si hay algo que ver: un
            enlace a una lista vacía es una promesa incumplida. */}
        {banners.length > 0 && (
          <Link
            to={`/c/${marca.slug}/promociones`}
            className="-mt-1 flex min-h-11 items-center justify-between text-[14px] font-semibold text-primary no-underline"
          >
            Ver todas las promociones
            <IconoFlecha tamano={18} />
          </Link>
        )}

        <div className="flex flex-col gap-3">
          {datos.mascotas.length === 0 && (
            <div className="rounded-[18px] bg-surface p-4 text-[14px] leading-relaxed text-text-tenue-fuerte">
              Todavía no hay ninguna mascota activa en su ficha de {marca.nombre}. Si cree que falta
              alguna, avísele a la recepción.
            </div>
          )}
          {datos.mascotas.map((m) => (
            <TarjetaDeMascota key={m.id} slug={marca.slug} m={m} />
          ))}
        </div>

        <LoProximo slug={marca.slug} novedades={datos.loProximo} />

        {datos.mascotasInactivas.length > 0 && (
          <Link
            to={`/c/${marca.slug}/mascotas`}
            className="flex min-h-11 items-center justify-between rounded-[14px] bg-surface px-4 text-[14px] font-semibold text-text-primary no-underline"
          >
            {datos.mascotasInactivas.length === 1
              ? "Ver 1 mascota que ya no está activa"
              : `Ver ${datos.mascotasInactivas.length} mascotas que ya no están activas`}
            <IconoFlecha tamano={18} className="text-text-muted" />
          </Link>
        )}

        {datos.clinica.telefono && (
          <a
            href={`tel:${datos.clinica.telefono}`}
            className="flex min-h-11 items-center justify-center gap-2 rounded-[14px] bg-surface px-4 text-[14px] font-semibold text-primary no-underline"
          >
            Llamar a {datos.clinica.nombre}
          </a>
        )}
      </div>
    </Pantalla>
  );
}

/** El listado de la pestaña «Mascotas», con las inactivas en su sección. */
export function Mascotas({
  datos,
  guardadoEn,
}: {
  datos: DatosInicio;
  guardadoEn: string | null;
}) {
  const marca = useMarca();
  return (
    <Pantalla slug={marca.slug}>
      <div className="tope-seguro flex flex-col gap-4 px-6 pb-6">
        <h1 className="m-0 text-[26px] font-bold leading-tight">Mis mascotas</h1>
        {guardadoEn && <AvisoSinConexion cuando={guardadoEn} />}

        <div className="flex flex-col gap-3">
          {datos.mascotas.map((m) => (
            <TarjetaDeMascota key={m.id} slug={marca.slug} m={m} />
          ))}
        </div>

        {/* LAS FALLECIDAS O INACTIVAS, EN UNA SECCIÓN APARTE (punto 4).
            No se esconden —son las mascotas de esta persona y su
            historia sigue ahí— y no se mezclan con las activas, que es
            lo que haría que un aviso de vacuna apareciera para un animal
            que ya no está. */}
        {datos.mascotasInactivas.length > 0 && (
          <div className="flex flex-col gap-3 pt-2">
            <h2 className="m-0 text-[16px] font-bold text-text-muted">Ya no están activas</h2>
            {datos.mascotasInactivas.map((m) => (
              <Link
                key={m.id}
                to={`/c/${marca.slug}/mascotas/${m.id}`}
                className="flex items-center gap-3.5 rounded-[18px] bg-surface p-4 text-text-primary no-underline"
              >
                <div className="opacity-60">
                  <FotoDeMascota nombre={m.nombre} ruta={m.fotoUrl} slug={marca.slug} lado={48} />
                </div>
                <div className="flex flex-1 flex-col gap-0.5">
                  <span className="text-[16px] font-bold">{m.nombre}</span>
                  <span className="text-[13px] text-text-muted">
                    {descripcionDe([m.raza ?? m.especie, m.edad])}
                  </span>
                </div>
                <ChipEstado tono="neutro">
                  {m.estado === "fallecido" ? "Falleció" : "Inactiva"}
                </ChipEstado>
              </Link>
            ))}
          </div>
        )}
      </div>
    </Pantalla>
  );
}
