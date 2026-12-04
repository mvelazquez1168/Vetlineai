import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ErrorDeApi,
  ErrorSinConexion,
  FichaParaElegir,
  apiCliente,
  guardarToken,
} from "../apiCliente";
import {
  AvisoDeError,
  AvisoInformativo,
  BotonPrincipal,
  IconoFlecha,
  IconoHuella,
} from "../componentes";
import { useMarca } from "../marca";

// ---------------------------------------------------------------------
// PANTALLA 1 · ENTRAR
//
// Tres pasos en una sola pantalla, y el diseño solo dibuja el segundo
// (el de las seis casillas), porque es el que tiene estructura. El
// primero —escribir el correo— y el tercero —elegir ficha cuando el
// correo es de una familia— comparten el mismo marco: el logo arriba, el
// título, el campo, el botón y el aviso del pie.
//
// LA DIRECCIÓN QUE SE MUESTRA ES LA REAL. El mockup escribe
// `medicavet.vetlineai.com` debajo del logo; la app vive en
// `app.vetlineai.com/c/<clínica>` (decisión 1 de la fase 0), así que lo
// que se escribe es `window.location.host` + la ruta. Poner la del
// mockup sería poner una dirección que no existe.
// ---------------------------------------------------------------------

type Paso =
  | { cual: "correo" }
  | { cual: "codigo"; email: string }
  | { cual: "elegir"; email: string; codigo: string; fichas: FichaParaElegir[] };

export function Entrar() {
  const marca = useMarca();
  const navegar = useNavigate();
  const [paso, setPaso] = useState<Paso>({ cual: "correo" });
  const [email, setEmail] = useState("");
  const [digitos, setDigitos] = useState<string[]>(["", "", "", "", "", ""]);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const casillas = useRef<Array<HTMLInputElement | null>>([]);

  const codigo = digitos.join("");

  function manejarFallo(err: unknown) {
    if (err instanceof ErrorSinConexion) {
      setError("No hay conexión. Revise su internet e intente de nuevo.");
      return;
    }
    setError(err instanceof ErrorDeApi ? err.message : "No se pudo completar. Intente de nuevo.");
  }

  async function pedirCodigo(correo: string) {
    setCargando(true);
    setError(null);
    try {
      const r = await apiCliente.pedirCodigo(marca.slug, correo);
      setAviso(r.mensaje);
      setPaso({ cual: "codigo", email: correo });
      setDigitos(["", "", "", "", "", ""]);
      // El foco a la primera casilla: en un teléfono, lo siguiente es
      // escribir seis dígitos, y hacer que el cliente toque el campo es
      // un toque de más en cada intento.
      setTimeout(() => casillas.current[0]?.focus(), 50);
    } catch (err) {
      manejarFallo(err);
    } finally {
      setCargando(false);
    }
  }

  async function entrar(correo: string, cod: string, propietarioId?: string) {
    setCargando(true);
    setError(null);
    try {
      const r = await apiCliente.entrar(marca.slug, correo, cod, propietarioId);
      if ("elegir" in r) {
        setPaso({ cual: "elegir", email: correo, codigo: cod, fichas: r.elegir });
        return;
      }
      guardarToken(marca.slug, r.token);
      // A la raíz de la app y no directo a Inicio: el marco decide si
      // hay términos nuevos que aceptar antes (pantalla 2).
      navegar(`/c/${marca.slug}`, { replace: true });
    } catch (err) {
      manejarFallo(err);
      // Un código equivocado limpia las casillas: dejarlas con los
      // dígitos mal puestos obliga a borrarlos de a uno.
      setDigitos(["", "", "", "", "", ""]);
      setTimeout(() => casillas.current[0]?.focus(), 50);
    } finally {
      setCargando(false);
    }
  }

  /**
   * Las seis casillas.
   *
   * PEGAR UN CÓDIGO COMPLETO FUNCIONA: en un teléfono, el gesto natural
   * es copiarlo del correo y pegarlo, y seis campos de un dígito lo
   * rompen. Acá, si llega más de un carácter se reparte entre las
   * casillas desde la actual.
   */
  function escribirDigito(indice: number, valor: string) {
    const limpio = valor.replace(/\D/g, "");
    if (limpio === "") {
      const copia = [...digitos];
      copia[indice] = "";
      setDigitos(copia);
      return;
    }
    const copia = [...digitos];
    for (let i = 0; i < limpio.length && indice + i < 6; i++) {
      copia[indice + i] = limpio[i];
    }
    setDigitos(copia);
    const siguiente = Math.min(5, indice + limpio.length);
    casillas.current[siguiente]?.focus();
    // COMPLETO = ENTRAR, sin botón. Es lo que hace cualquier app de
    // códigos y es lo que evita el sexto toque.
    if (copia.every((d) => d !== "")) {
      void entrar(paso.cual === "codigo" ? paso.email : email, copia.join(""));
    }
  }

  function borrarAtras(indice: number, tecla: string) {
    if (tecla !== "Backspace" || digitos[indice] !== "") return;
    casillas.current[Math.max(0, indice - 1)]?.focus();
  }

  const direccion = `${window.location.host}/c/${marca.slug}`;

  return (
    <div className="tope-seguro col-telefono flex min-h-[100dvh] flex-col gap-7 px-6 pb-7">
      {/* El encabezado con el logo o, si la clínica no cargó uno, el
          cuadrado con la huella: el diseño pone una marca arriba siempre,
          y un hueco en blanco en la primera pantalla es peor que un
          ícono genérico. */}
      <div className="flex flex-col items-center gap-3 pt-6">
        {marca.logoUrl ? (
          <img
            src={marca.logoUrl}
            alt={marca.nombre}
            className="max-h-[72px] max-w-[220px] object-contain"
          />
        ) : (
          <div className="flex h-16 w-16 items-center justify-center rounded-[18px] bg-primary text-sobre-primary">
            <IconoHuella tamano={34} />
          </div>
        )}
        <div className="text-[26px] font-extrabold tracking-tight">{marca.nombre}</div>
        <div className="text-[13px] text-text-muted">{direccion}</div>
      </div>

      {paso.cual === "correo" && (
        <>
          <div className="flex flex-col gap-2">
            <h1 className="m-0 text-[24px] font-bold leading-tight">Entre con su correo</h1>
            <p className="m-0 text-[15px] leading-relaxed text-text-tenue-fuerte">
              Le enviamos un código de {marca.minutosDelCodigo} minutos. No hace falta contraseña.
            </p>
          </div>

          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void pedirCodigo(email);
            }}
          >
            <div className="flex flex-col gap-2.5">
              <label htmlFor="correo" className="text-[14px] font-semibold">
                Correo
              </label>
              <input
                id="correo"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="usted@correo.com"
                className="h-[54px] rounded-[12px] border-2 bg-surface px-4 text-[16px] text-text-primary"
                style={{ borderColor: "rgb(var(--color-borde-fuerte))" }}
              />
            </div>
            {error && <AvisoDeError>{error}</AvisoDeError>}
            <BotonPrincipal type="submit" cargando={cargando} deshabilitado={email.trim() === ""}>
              Enviarme el código
            </BotonPrincipal>
          </form>
        </>
      )}

      {paso.cual === "codigo" && (
        <>
          <div className="flex flex-col gap-2">
            <h1 className="m-0 text-[24px] font-bold leading-tight">Revise su correo</h1>
            <p className="m-0 text-[15px] leading-relaxed text-text-tenue-fuerte">
              Le enviamos un código de 6 dígitos a{" "}
              <strong className="text-text-primary">{paso.email}</strong>. Vence en{" "}
              {marca.minutosDelCodigo} minutos.
            </p>
          </div>

          <div className="flex flex-col gap-2.5">
            <label htmlFor="codigo-1" className="text-[14px] font-semibold">
              Código
            </label>
            <div className="grid grid-cols-6 gap-2">
              {digitos.map((d, i) => (
                <input
                  key={i}
                  id={`codigo-${i + 1}`}
                  ref={(el) => {
                    casillas.current[i] = el;
                  }}
                  value={d}
                  onChange={(e) => escribirDigito(i, e.target.value)}
                  onKeyDown={(e) => borrarAtras(i, e.key)}
                  inputMode="numeric"
                  autoComplete={i === 0 ? "one-time-code" : "off"}
                  maxLength={6}
                  aria-label={`Dígito ${i + 1}`}
                  className={`casilla-codigo ${d ? "llena" : ""}`}
                />
              ))}
            </div>
          </div>

          {error && <AvisoDeError>{error}</AvisoDeError>}
          {!error && aviso && (
            <p className="m-0 text-center text-[13px] text-text-muted">{aviso}</p>
          )}

          <BotonPrincipal
            cargando={cargando}
            deshabilitado={codigo.length < 6}
            onClick={() => void entrar(paso.email, codigo)}
          >
            Entrar
          </BotonPrincipal>

          <div className="flex flex-col items-center gap-2.5 text-[14px]">
            <span className="text-text-tenue-fuerte">
              ¿No le llegó? Revise la carpeta de correo no deseado.
            </span>
            <div className="flex gap-5">
              <button
                type="button"
                className="min-h-11 font-semibold text-primary"
                onClick={() => void pedirCodigo(paso.email)}
              >
                Reenviar código
              </button>
              <button
                type="button"
                className="min-h-11 font-semibold text-primary"
                onClick={() => {
                  setPaso({ cual: "correo" });
                  setError(null);
                  setAviso(null);
                }}
              >
                Usar otro correo
              </button>
            </div>
          </div>
        </>
      )}

      {paso.cual === "elegir" && (
        <>
          <div className="flex flex-col gap-2">
            <h1 className="m-0 text-[24px] font-bold leading-tight">¿Cuál es usted?</h1>
            <p className="m-0 text-[15px] leading-relaxed text-text-tenue-fuerte">
              Ese correo está en más de una ficha de {marca.nombre}. Elija la suya.
            </p>
          </div>
          <div className="flex flex-col gap-3">
            {paso.fichas.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => void entrar(paso.email, paso.codigo, f.id)}
                className="flex min-h-[64px] items-center justify-between gap-3 rounded-[18px] bg-surface px-4 py-3 text-left"
              >
                <span className="flex flex-col gap-0.5">
                  <span className="text-[16px] font-bold">{f.nombre}</span>
                  <span className="text-[13px] text-text-muted">
                    {f.mascotas === 0
                      ? "Sin mascotas activas"
                      : `${f.mascotas} ${f.mascotas === 1 ? "mascota" : "mascotas"}`}
                  </span>
                </span>
                <IconoFlecha className="text-text-muted" />
              </button>
            ))}
          </div>
          {error && <AvisoDeError>{error}</AvisoDeError>}
        </>
      )}

      <div className="mt-auto">
        <AvisoInformativo>
          Use el correo que tiene registrado en la clínica. Si cambió de correo, pídale a la
          recepción que lo actualice.
        </AvisoInformativo>
      </div>
    </div>
  );
}
