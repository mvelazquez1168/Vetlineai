import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { DatosPublicosDelCodigo, referidosApi } from "../../lib/fidelizacionApi";

// ---------------------------------------------------------------------
// LA PÁGINA PÚBLICA DEL ENLACE DE REFERIDO — prompt 15b, §B2.
//
// La abre alguien que todavía NO es cliente de la clínica: le llegó un
// mensaje de un conocido con un enlace. Las cuatro cosas que tiene que
// hacer bien son las mismas que las páginas públicas del 15a, con una
// quinta propia:
//
//   1. LLEVAR LA MARCA DE LA CLÍNICA, no la de Vetline. Quien abre esto
//      no sabe qué es Vetline: conoce (o está por conocer) la
//      veterinaria.
//   2. SER CORTA Y SERVIR EN UN CELULAR CON UNA MANO.
//   3. DECIR QUÉ PASÓ CUANDO EL ENLACE NO SIRVE sin culpar a nadie.
//   4. NO MOSTRAR NADA DE NADIE. Solo el nombre de pila de quien
//      refiere. El enlace puede estar reenviado en un grupo de
//      WhatsApp: ver el razonamiento completo en
//      `routes/referidoPublico.routes.ts`.
//   5. **DEJAR EL CÓDIGO A LA VISTA Y DECIR QUÉ HACER CON ÉL.** Es lo
//      único que esta página tiene que lograr: que la persona llegue a
//      la clínica MENCIONANDO el código. Abrir el enlace no registra
//      nada —el alta del cliente con el código es lo que registra—, así
//      que si la página no deja claro «mencione este código», el
//      programa no funciona.
//
// POR QUÉ NO HAY BOTÓN DE «AGENDAR» QUE AGENDE: no existe (todavía) una
// pantalla pública de agenda —el prompt 05 es lo que falta de la
// agenda—, y un botón que prometa cita y abra un teléfono sería una
// mentira amable. Lo que hay son los dos caminos que la clínica sí
// atiende: llamar y escribir, con el mensaje ya redactado e incluyendo
// el código para que no haya que copiarlo.
//
// SIN AppShell Y SIN MENÚ, como la firma a distancia: un menú en una
// página pública invita a tocar cosas que no existen.
// ---------------------------------------------------------------------

interface TemaPublico {
  primario?: string;
  logoUrl?: string | null;
  nombreClinica?: string;
}

/** El número de teléfono, sin nada que `tel:` ni WhatsApp no entiendan. */
function soloDigitos(t: string): string {
  return t.replace(/[^\d+]/g, "");
}

/**
 * El enlace de WhatsApp. `wa.me` quiere el número SIN el «+» y sin
 * espacios, y un número de Costa Rica guardado como «8888-8888» no
 * lleva código de país: se le pone 506 cuando tiene ocho dígitos.
 *
 * Si no se puede armar algo razonable, devuelve `null` y el botón no se
 * dibuja. Un botón de WhatsApp que abre un chat con un número inválido
 * es peor que no tenerlo.
 */
function enlaceWhatsApp(telefono: string | null, mensaje: string): string | null {
  if (!telefono) return null;
  const n = soloDigitos(telefono).replace(/^\+/, "");
  const conPais = n.length === 8 ? `506${n}` : n;
  if (conPais.length < 10) return null;
  return `https://wa.me/${conPais}?text=${encodeURIComponent(mensaje)}`;
}

export function ReferidoPublico() {
  const { codigo = "" } = useParams();
  const [datos, setDatos] = useState<DatosPublicosDelCodigo | null>(null);
  const [tema, setTema] = useState<TemaPublico | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    let vivo = true;
    referidosApi
      .publico(codigo)
      .then((r) => {
        if (!vivo) return;
        if (r.valido && r.datos) {
          setDatos(r.datos);
          setTema((r.tema as TemaPublico) ?? null);
        } else {
          setMensaje(r.mensaje ?? "Este enlace no es válido.");
        }
      })
      .catch(() => {
        if (vivo) setMensaje("No se pudo abrir el enlace. Intente de nuevo en un momento.");
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [codigo]);

  const nombreClinica = datos?.clinica ?? tema?.nombreClinica ?? "";
  const textoDelMensaje = datos
    ? `Hola, ${datos.quienRefiere} me recomendó su veterinaria. Mi código de referido es ${datos.codigo}.`
    : "";

  const wa = enlaceWhatsApp(datos?.telefono ?? null, textoDelMensaje);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md rounded-2xl border border-black/5 bg-surface p-6 shadow-sm">
        {/* LA MARCA DE LA CLÍNICA. El color primario se aplica en línea
            y no con una clase del tema: esta página se abre sin sesión,
            así que el tema del AppShell —que es el que pinta las
            clases— nunca corrió. */}
        {(tema?.logoUrl || nombreClinica) && (
          <div className="mb-5 flex flex-col items-center gap-2">
            {tema?.logoUrl ? (
              <img
                src={tema.logoUrl}
                alt={nombreClinica}
                className="max-h-14 max-w-[70%] object-contain"
              />
            ) : null}
            {nombreClinica ? (
              <p className="text-sm font-semibold text-text-primary">{nombreClinica}</p>
            ) : null}
          </div>
        )}

        {cargando && <p className="text-center text-sm text-text-muted">Abriendo…</p>}

        {!cargando && mensaje && (
          <div className="text-center">
            <p className="text-base font-semibold text-text-primary">{mensaje}</p>
            <p className="mt-2 text-sm text-text-muted">
              Si alguien le compartió este enlace, pídale que se lo envíe de nuevo.
            </p>
          </div>
        )}

        {!cargando && datos && (
          <div className="flex flex-col gap-5">
            <div className="text-center">
              <h1
                className="text-xl font-bold"
                style={{ color: tema?.primario ?? undefined }}
              >
                {datos.quienRefiere} le recomendó {datos.clinica}
              </h1>
              {/* EL BENEFICIO SOLO SI EL PROGRAMA ESTÁ ENCENDIDO. Si la
                  clínica lo apagó, el código sigue sirviendo para que
                  sepamos quién lo trajo, pero la página NO promete nada:
                  prometer un beneficio que ya no se da es peor que no
                  mencionarlo. */}
              {datos.activo ? (
                <p className="mt-3 rounded-lg bg-success/15 px-4 py-3 text-sm font-semibold text-text-primary">
                  Su beneficio de bienvenida: {datos.beneficioTexto}
                </p>
              ) : (
                <p className="mt-3 text-sm text-text-muted">
                  Será muy bienvenido en la clínica. (El programa de referidos no está activo en
                  este momento.)
                </p>
              )}
            </div>

            <div className="rounded-lg bg-background px-4 py-3 text-center">
              <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Mencione este código al llegar
              </p>
              <p className="mt-1 font-mono text-lg font-bold text-text-primary">{datos.codigo}</p>
              <button
                type="button"
                className="mt-2 text-xs font-semibold text-primary hover:underline"
                onClick={() => {
                  // `navigator.clipboard` no existe en todo navegador
                  // ni en http sin localhost. Si no está, no se avisa
                  // nada: el código está escrito arriba y se puede
                  // copiar a mano.
                  navigator.clipboard
                    ?.writeText(datos.codigo)
                    .then(() => {
                      setCopiado(true);
                      window.setTimeout(() => setCopiado(false), 2500);
                    })
                    .catch(() => undefined);
                }}
              >
                {copiado ? "✓ Copiado" : "Copiar el código"}
              </button>
            </div>

            <div className="flex flex-col gap-2">
              {wa && (
                <a
                  href={wa}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg bg-primary px-4 py-3 text-center text-sm font-semibold text-white"
                >
                  Escribir por WhatsApp
                </a>
              )}
              {datos.telefono && (
                <a
                  href={`tel:${soloDigitos(datos.telefono)}`}
                  className="rounded-lg border border-black/10 px-4 py-3 text-center text-sm font-semibold text-text-primary"
                >
                  Llamar al {datos.telefono}
                </a>
              )}
              {datos.correo && (
                <a
                  href={`mailto:${datos.correo}?subject=${encodeURIComponent(
                    "Vengo referido"
                  )}&body=${encodeURIComponent(textoDelMensaje)}`}
                  className="rounded-lg border border-black/10 px-4 py-3 text-center text-sm font-semibold text-text-primary"
                >
                  Escribir un correo
                </a>
              )}
              {!datos.telefono && !datos.correo && (
                <p className="text-center text-sm text-text-muted">
                  Acérquese a la clínica y mencione el código.
                </p>
              )}
            </div>

            <p className="text-center text-xs text-text-muted">
              Este enlace no reserva una cita ni crea una cuenta: el código se registra cuando usted
              llega a la clínica.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
