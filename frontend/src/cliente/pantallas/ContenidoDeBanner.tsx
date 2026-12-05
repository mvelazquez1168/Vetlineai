import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { apiCliente } from "../apiCliente";
import { AvisoDeError, BotonPrincipal, BotonVolver, Pantalla } from "../componentes";
import { useMarca } from "../marca";

// ---------------------------------------------------------------------
// LA PÁGINA DE DETALLE DE UN BANNER — prompt 17, destino tipo 1.
//
// ---------------------------------------------------------------------
// EL TEXTO SE DIBUJA, NO SE INYECTA
// ---------------------------------------------------------------------
//
// El editor de la clínica guarda texto con formato básico —títulos,
// negritas, listas, enlaces— y acá se interpreta a mano. NO se usa
// `dangerouslySetInnerHTML`: lo que la clínica escriba termina en el
// teléfono de un cliente, y el día que alguien pegue algo de otra
// página estaría pegando su JavaScript también.
//
// El formato es el mismo que ya se usa en el informe del expediente:
// `##` para un título, `**` para negrita, `- ` para una lista y
// `[texto](https://…)` para un enlace. No es Markdown entero; es lo que
// hace falta para escribir una promoción.
// ---------------------------------------------------------------------

/** Las negritas y los enlaces de una línea. */
function conFormato(linea: string, clave: string): React.ReactNode {
  const partes: React.ReactNode[] = [];
  const patron = /(\*\*[^*]+\*\*)|(\[[^\]]+\]\(https:\/\/[^)\s]+\))/g;
  let ultimo = 0;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = patron.exec(linea)) !== null) {
    if (m.index > ultimo) partes.push(linea.slice(ultimo, m.index));
    if (m[1]) {
      partes.push(<strong key={`${clave}-b${n}`}>{m[1].slice(2, -2)}</strong>);
    } else if (m[2]) {
      const corte = m[2].indexOf("](");
      const texto = m[2].slice(1, corte);
      const url = m[2].slice(corte + 2, -1);
      partes.push(
        // `rel="noopener noreferrer"` SIEMPRE: el enlace lo escribió la
        // clínica, pero la página de destino no es nuestra.
        <a
          key={`${clave}-a${n}`}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-primary underline"
        >
          {texto}
        </a>
      );
    }
    ultimo = m.index + m[0].length;
    n += 1;
  }
  if (ultimo < linea.length) partes.push(linea.slice(ultimo));
  return partes;
}

function Cuerpo({ texto }: { texto: string }) {
  const lineas = texto.split("\n");
  const salida: React.ReactNode[] = [];
  let lista: string[] = [];

  const cerrarLista = (i: number) => {
    if (lista.length === 0) return;
    salida.push(
      <ul key={`ul${i}`} className="m-0 flex list-disc flex-col gap-1 pl-5 text-[15px] leading-relaxed">
        {lista.map((x, j) => (
          <li key={j}>{conFormato(x, `l${i}-${j}`)}</li>
        ))}
      </ul>
    );
    lista = [];
  };

  lineas.forEach((cruda, i) => {
    const l = cruda.trimEnd();
    if (l.startsWith("- ")) {
      lista.push(l.slice(2));
      return;
    }
    cerrarLista(i);
    if (l.trim() === "") return;
    if (l.startsWith("## ")) {
      salida.push(
        <h2 key={i} className="m-0 mt-2 text-[18px] font-bold leading-tight">
          {conFormato(l.slice(3), `h${i}`)}
        </h2>
      );
      return;
    }
    salida.push(
      <p key={i} className="m-0 text-[15px] leading-relaxed text-text-tenue-fuerte">
        {conFormato(l, `p${i}`)}
      </p>
    );
  });
  cerrarLista(lineas.length);
  return <div className="flex flex-col gap-3">{salida}</div>;
}

export function ContenidoDeBanner() {
  const marca = useMarca();
  const navegar = useNavigate();
  const { id } = useParams();
  const [datos, setDatos] = useState<{
    titulo: string;
    cuerpo: string;
    imagenUrl: string | null;
    accion: string | null;
    accionRef: string | null;
    boton: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let vivo = true;
    apiCliente
      .contenidoDeBanner(marca.slug, id)
      .then((r) => {
        if (!vivo) return;
        setDatos(r);
        // SE CUENTA AL ABRIRLO, que es lo que el punto 4 pide: «si el
        // destino es una página de detalle, también se registra si el
        // contenido se abrió».
        void apiCliente
          .eventoDeBanner(marca.slug, id, "contenido_abierto", "promociones")
          .catch(() => undefined);
      })
      .catch((err) => {
        if (vivo) setError(err instanceof Error ? err.message : "No se pudo cargar.");
      });
    return () => {
      vivo = false;
    };
  }, [marca.slug, id]);

  return (
    <Pantalla slug={marca.slug}>
      <div className="tope-seguro flex flex-col gap-4 px-6 pb-8">
        <BotonVolver a={`/c/${marca.slug}/promociones`} />
        {error && <AvisoDeError>{error}</AvisoDeError>}
        {datos && (
          <>
            {datos.imagenUrl && (
              <img
                src={datos.imagenUrl}
                alt=""
                className="h-[160px] w-full rounded-[18px] object-cover"
              />
            )}
            <h1 className="m-0 text-[24px] font-bold leading-tight">{datos.titulo}</h1>
            <Cuerpo texto={datos.cuerpo} />
            {/* EL BOTÓN FINAL, si el banner lo tiene (punto 3). */}
            {datos.accion === "reservar" && (
              <BotonPrincipal
                onClick={() =>
                  navegar(
                    `/c/${marca.slug}/pedir-cita${
                      datos.accionRef ? `?servicio=${datos.accionRef}` : ""
                    }`
                  )
                }
              >
                {datos.boton}
              </BotonPrincipal>
            )}
            {datos.accion === "comparte_y_gana" && (
              <BotonPrincipal onClick={() => navegar(`/c/${marca.slug}/comparte-y-gana`)}>
                {datos.boton}
              </BotonPrincipal>
            )}
            {datos.accion === "invitar" && (
              <BotonPrincipal onClick={() => navegar(`/c/${marca.slug}/invitar`)}>
                {datos.boton}
              </BotonPrincipal>
            )}
            {datos.accion === "paquete" && datos.accionRef && (
              <BotonPrincipal
                onClick={() => navegar(`/c/${marca.slug}/paquetes/${datos.accionRef}`)}
              >
                {datos.boton}
              </BotonPrincipal>
            )}
          </>
        )}
      </div>
    </Pantalla>
  );
}
