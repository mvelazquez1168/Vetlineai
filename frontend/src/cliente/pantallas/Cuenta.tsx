import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { versionInstalada } from "../AvisoDeVersionNueva";
import { CuentaDelCliente, TerminosVigentes, apiCliente, olvidarToken } from "../apiCliente";
import { olvidarFotos } from "../fotoAutenticada";
import {
  AvisoDeError,
  BotonPrincipal,
  IconoFlecha,
  IconoPersona,
  Pantalla,
  fechaCorta,
} from "../componentes";
import { useMarca } from "../marca";
import { olvidarPush } from "../push";

// ---------------------------------------------------------------------
// PANTALLA 14 · MI CUENTA
//
// En la fase 1 esta pantalla era el lugar donde estaba «cerrar sesión»
// y nada más: lo demás del diseño no existía todavía y poner controles
// apagados habría sido contenido de relleno. La fase 3 trae el resto.
//
// CÓMO SE INSTALA LA APP, acá: es el lugar natural —no hay otro en la
// fase 1— y en iPhone hace falta decirlo, porque Safari no ofrece
// instalar nada: hay que tocar «Compartir» y «Agregar a inicio». Un
// cliente que no lo sabe usa la app desde el navegador para siempre.
// ---------------------------------------------------------------------

/** `true` cuando la app ya está instalada y corriendo a pantalla completa. */
function yaEstaInstalada(): boolean {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    // iOS no soporta `display-mode: standalone` en Safari viejo y usa
    // esta propiedad no estándar.
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function esIphone(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

// ---------------------------------------------------------------------
// LO QUE LA FASE 3 AGREGA A ESTA PANTALLA
// ---------------------------------------------------------------------
//
// Mis datos (teléfono y dirección directo, el correo con código), mis
// mascotas y los cuatro interruptores de recordatorios.
//
// LOS INTERRUPTORES SON EL CONSENTIMIENTO DEL CRM, no una copia: lo que
// el cliente apaga acá la clínica lo ve apagado en su ficha y
// `puedeEnviar()` lo respeta. Por eso no hay un «guardar»: cada
// interruptor es una decisión y se registra cuando se toma, con su
// fuente («respuesta_cliente») y en el historial que es la prueba
// legal.
//
// «PAQUETES Y PAGOS» E «INVITE A UN AMIGO» NO ESTÁN, y el prompt lo
// pide así: son de la fase 4. Una entrada apagada que no lleva a
// ninguna parte es peor que no tenerla.
// ---------------------------------------------------------------------

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-[18px] bg-surface p-4">
      <h2 className="m-0 text-[16px] font-bold">{titulo}</h2>
      {children}
    </div>
  );
}

/** Mis datos: lo que se cambia directo y lo que pide un código. */
function MisDatos({
  slug,
  cuenta,
  alCambiar,
}: {
  slug: string;
  cuenta: CuentaDelCliente["cuenta"];
  alCambiar: (c: CuentaDelCliente["cuenta"]) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [telefono, setTelefono] = useState(cuenta.telefono ?? "");
  const [direccion, setDireccion] = useState(cuenta.direccion ?? "");
  const [correoNuevo, setCorreoNuevo] = useState("");
  const [codigo, setCodigo] = useState("");
  const [paso, setPaso] = useState<"datos" | "codigo">("datos");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  // NUNCA SE PIERDEN DATOS AL SALIR (guía §4.7), con lo que se puede
  // acá. `useCambiosSinGuardar` usa `useBlocker`, que SOLO existe con
  // el router de datos, y la app del cliente usa `BrowserRouter` a
  // propósito (ver `main.tsx`). Lo que sí funciona sin router de datos
  // es el aviso del navegador al cerrar o recargar, y es la mitad que
  // cubre el accidente real: el dedo en el botón de atrás del teléfono
  // mientras se escribe la dirección.
  const hayCambios =
    telefono !== (cuenta.telefono ?? "") ||
    direccion !== (cuenta.direccion ?? "") ||
    correoNuevo.trim() !== "";
  useEffect(() => {
    if (!hayCambios) return;
    const alSalir = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", alSalir);
    return () => window.removeEventListener("beforeunload", alSalir);
  }, [hayCambios]);

  async function guardar() {
    setGuardando(true);
    setError(null);
    setOk(null);
    try {
      const r = await apiCliente.guardarDatos(slug, { telefono, direccion });
      alCambiar(r.cuenta);
      setOk("Guardado.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setGuardando(false);
    }
  }

  async function pedirCodigo() {
    setGuardando(true);
    setError(null);
    try {
      await apiCliente.pedirCodigoDeCorreo(slug, correoNuevo);
      setPaso("codigo");
      setOk(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo mandar el código.");
    } finally {
      setGuardando(false);
    }
  }

  async function confirmar() {
    setGuardando(true);
    setError(null);
    try {
      const r = await apiCliente.confirmarCorreo(slug, correoNuevo, codigo);
      alCambiar(r.cuenta);
      setPaso("datos");
      setCorreoNuevo("");
      setCodigo("");
      setOk("Su correo quedó cambiado.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo confirmar.");
    } finally {
      setGuardando(false);
    }
  }

  if (!abierto) {
    return (
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="flex min-h-11 w-full items-center justify-between rounded-[18px] bg-surface p-4 text-[15px] font-semibold"
      >
        Actualizar mis datos
        <IconoFlecha tamano={18} />
      </button>
    );
  }

  return (
    <Seccion titulo="Mis datos">
      {error && <AvisoDeError>{error}</AvisoDeError>}
      {ok && <span className="text-[13px] font-semibold text-primary">{ok}</span>}

      <label className="mt-1 text-[13px] text-text-muted" htmlFor="tel">
        Teléfono
      </label>
      <input
        id="tel"
        value={telefono}
        onChange={(e) => setTelefono(e.target.value)}
        inputMode="tel"
        className="rounded-[12px] border border-primary/15 bg-background p-2.5 text-[15px]"
      />
      <label className="mt-1 text-[13px] text-text-muted" htmlFor="dir">
        Dirección
      </label>
      <input
        id="dir"
        value={direccion}
        onChange={(e) => setDireccion(e.target.value)}
        className="rounded-[12px] border border-primary/15 bg-background p-2.5 text-[15px]"
      />
      <div className="mt-2">
        <BotonPrincipal onClick={() => void guardar()} cargando={guardando}>
          Guardar
        </BotonPrincipal>
      </div>

      <div className="mt-3 h-px" style={{ background: "rgb(var(--color-separador))" }} />

      <span className="mt-2 text-[13px] text-text-muted">Correo</span>
      <span className="text-[15px] font-semibold">{cuenta.email ?? "—"}</span>
      {/* EL PORQUÉ, ANTES DEL FORMULARIO. Pedir un código sin explicar
          por qué parece un trámite de más; dicho así, es evidente. */}
      <p className="m-0 text-[13px] leading-relaxed text-text-tenue-fuerte">
        Es con el que entra a la app, así que para cambiarlo le mandamos un código a la dirección
        nueva.
      </p>
      {paso === "datos" ? (
        <>
          <input
            value={correoNuevo}
            onChange={(e) => setCorreoNuevo(e.target.value)}
            inputMode="email"
            autoComplete="email"
            placeholder="correo nuevo"
            className="rounded-[12px] border border-primary/15 bg-background p-2.5 text-[15px]"
          />
          <button
            type="button"
            onClick={() => void pedirCodigo()}
            disabled={guardando || correoNuevo.trim() === ""}
            className="min-h-11 text-left text-[14px] font-semibold text-primary disabled:opacity-50"
          >
            Mandarme el código
          </button>
        </>
      ) : (
        <>
          <input
            value={codigo}
            onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            placeholder="000000"
            className="rounded-[12px] border border-primary/15 bg-background p-2.5 text-center text-[20px] font-bold tracking-[6px]"
          />
          <BotonPrincipal
            onClick={() => void confirmar()}
            cargando={guardando}
            deshabilitado={codigo.length < 6}
          >
            Confirmar el correo
          </BotonPrincipal>
          <button
            type="button"
            onClick={() => setPaso("datos")}
            className="min-h-11 text-[14px] font-semibold text-text-muted"
          >
            Usar otra dirección
          </button>
        </>
      )}
    </Seccion>
  );
}

/** Los cuatro interruptores. */
function Recordatorios({
  slug,
  avisos,
  alCambiar,
}: {
  slug: string;
  avisos: CuentaDelCliente["avisos"];
  alCambiar: (a: CuentaDelCliente["avisos"]) => void;
}) {
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function cambiar(grupo: string, activo: boolean) {
    setOcupado(grupo);
    setError(null);
    try {
      const r = await apiCliente.cambiarAviso(slug, grupo, activo);
      alCambiar(r.avisos);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cambiar.");
    } finally {
      setOcupado(null);
    }
  }

  return (
    <Seccion titulo="Recordatorios">
      {error && <AvisoDeError>{error}</AvisoDeError>}
      {avisos.map((a) => (
        // UN BOTÓN CON SU PERILLA, no un `input` con `appearance-none`.
        // La primera versión era eso y se veía como una píldora de
        // color: encendido y apagado se distinguían solo por el tono,
        // sin la bolita que dice de qué lado está. En una pantalla con
        // cuatro seguidos, eso es adivinar.
        <div
          key={a.grupo}
          className="flex min-h-11 items-center justify-between gap-3 text-[15px]"
        >
          <span id={`aviso-${a.grupo}`}>{a.etiqueta}</span>
          <button
            type="button"
            role="switch"
            aria-checked={a.activo}
            aria-labelledby={`aviso-${a.grupo}`}
            disabled={ocupado === a.grupo}
            onClick={() => void cambiar(a.grupo, !a.activo)}
            className={`relative h-[30px] w-[52px] shrink-0 rounded-full transition-colors disabled:opacity-50 ${
              a.activo ? "bg-primary" : "bg-primary/20"
            }`}
          >
            <span
              className={`absolute top-[3px] h-6 w-6 rounded-full bg-white shadow transition-all ${
                a.activo ? "left-[25px]" : "left-[3px]"
              }`}
            />
          </button>
        </div>
      ))}
      <p className="m-0 mt-1 text-[12px] leading-relaxed text-text-muted">
        Lo que apague acá su clínica lo ve apagado: no le va a llegar ese aviso por ningún medio.
      </p>
    </Seccion>
  );
}

export function Cuenta({ nombre }: { nombre: string }) {
  const marca = useMarca();
  const navegar = useNavigate();
  const [hayRetos, setHayRetos] = useState(false);
  const [terminos, setTerminos] = useState<TerminosVigentes | null>(null);
  const [saliendo, setSaliendo] = useState(false);
  const [datos, setDatos] = useState<CuentaDelCliente | null>(null);
  const instalada = yaEstaInstalada();

  useEffect(() => {
    let vivo = true;
    apiCliente
      .terminos(marca.slug)
      .then((e) => {
        if (vivo) setTerminos(e.terminos);
      })
      .catch(() => {
        /* sin conexión: la sección de términos no se dibuja */
      });
    void apiCliente
      .cuenta(marca.slug)
      .then((c) => {
        if (vivo) setDatos(c);
      })
      .catch(() => {
        /* sin conexión: queda lo mínimo, que es cerrar sesión */
      });
    return () => {
      vivo = false;
    };
  }, [marca.slug]);

  // ¿LA CLÍNICA TIENE «COMPARTE Y GANA»? Se pregunta por lo mismo que
  // dibuja esa pantalla: un reto vigente o un premio del cliente. Si
  // falla, la entrada no se muestra: una pantalla de más es peor que
  // una de menos cuando no se sabe si hay algo detrás.
  useEffect(() => {
    let vivo = true;
    apiCliente
      .retos(marca.slug)
      .then((r) => {
        if (vivo) setHayRetos(r.retos.length > 0 || r.premiosDisponibles > 0);
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [marca.slug]);

  async function salirDeTodo() {
    setSaliendo(true);
    try {
      // EL PUSH SE DA DE BAJA ANTES DE SOLTAR EL TOKEN: la llamada va
      // autenticada. Después del `olvidarToken` ya no habría con qué.
      await olvidarPush(marca.slug);
      await apiCliente.salirDeTodo(marca.slug).catch(() => undefined);
    } finally {
      olvidarToken(marca.slug);
      olvidarFotos();
      navegar(`/c/${marca.slug}`, { replace: true });
    }
  }

  async function salir() {
    setSaliendo(true);
    try {
      // Se avisa al servidor para que CIERRE la fila de la sesión: el
      // token es opaco y vive 30 días, así que borrarlo solo del
      // teléfono dejaría una sesión válida en la base. Si la llamada
      // falla —sin conexión— se borra igual del teléfono: lo que el
      // cliente pidió es dejar de estar adentro acá.
      await olvidarPush(marca.slug);
      await apiCliente.salir(marca.slug).catch(() => undefined);
    } finally {
      olvidarToken(marca.slug);
      olvidarFotos();
      navegar(`/c/${marca.slug}`, { replace: true });
    }
  }

  return (
    <Pantalla
      slug={marca.slug}
      titulo="Mi cuenta"
      volverA={`/c/${marca.slug}/inicio`}
      icono={<IconoPersona tamano={20} />}
    >
      <div className="flex flex-col gap-4 px-6 pb-6">

        <div className="flex flex-col gap-3 rounded-[18px] bg-surface p-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-[13px] text-text-muted">Usted es</span>
            <span className="text-[16px] font-bold">{nombre}</span>
          </div>
          <div className="h-px" style={{ background: "rgb(var(--color-separador))" }} />
          <div className="flex flex-col gap-0.5">
            <span className="text-[13px] text-text-muted">Su clínica</span>
            <span className="text-[16px] font-bold">{marca.nombre}</span>
            {marca.telefono && (
              <a
                href={`tel:${marca.telefono}`}
                className="mt-1 min-h-11 text-[14px] font-semibold text-primary no-underline"
              >
                Llamar al {marca.telefono}
              </a>
            )}
          </div>
        </div>

        {datos && (
          <MisDatos
            slug={marca.slug}
            cuenta={datos.cuenta}
            alCambiar={(c) => setDatos({ ...datos, cuenta: c })}
          />
        )}

        {datos && (
          <Seccion titulo="Mis mascotas">
            {datos.mascotas.activas.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => navegar(`/c/${marca.slug}/mascotas/${m.id}`)}
                className="flex min-h-11 items-center justify-between text-[15px] font-semibold"
              >
                {m.nombre}
                <IconoFlecha tamano={18} />
              </button>
            ))}
            {/* LAS QUE YA NO ESTÁN, APARTE Y SIN BOTÓN. El punto 3 lo
                pide separado; la ficha sigue existiendo y se llega por
                «Mascotas», pero la cuenta no es el lugar donde leer el
                nombre de la que se murió entre las demás. */}
            {datos.mascotas.otras.length > 0 && (
              <>
                <div className="mt-1 h-px" style={{ background: "rgb(var(--color-separador))" }} />
                <span className="mt-1 text-[13px] text-text-muted">Ya no están con usted</span>
                {datos.mascotas.otras.map((m) => (
                  <span key={m.id} className="text-[15px] text-text-tenue-fuerte">
                    {m.nombre}
                  </span>
                ))}
              </>
            )}
          </Seccion>
        )}

        {datos && (
          <Recordatorios
            slug={marca.slug}
            avisos={datos.avisos}
            alCambiar={(a) => setDatos({ ...datos, avisos: a })}
          />
        )}

        {/* FASE 4 · las entradas que faltaban en Mi cuenta. */}
        <div className="flex flex-col rounded-[18px] bg-surface px-4">
          {/* COMPARTE Y GANA, DESDE ACÁ Y SIEMPRE.

              Antes solo se llegaba tocando una promoción cuyo destino
              fuera «Comparte y gana». Sin una promoción así, el cliente
              no tenía forma de ver cuánto le falta ni de abrir sus
              premios —«Mis premios» cuelga de esa pantalla—, aunque ya
              hubiera ganado uno.

              Se muestra cuando la clínica TIENE el programa: hay un
              reto vigente o el cliente tiene premios. Un enlace a una
              pantalla que diría «esta clínica no tiene retos» sería la
              misma promesa incumplida que se evitó en Inicio. */}
          {hayRetos && (
            <button
              type="button"
              onClick={() => navegar(`/c/${marca.slug}/comparte-y-gana`)}
              className="flex min-h-[52px] items-center justify-between border-b border-black/5 text-[15px] font-semibold"
            >
              Comparte y gana
              <IconoFlecha tamano={18} />
            </button>
          )}
          <button
            type="button"
            onClick={() => navegar(`/c/${marca.slug}/paquetes-y-pagos`)}
            className="flex min-h-[52px] items-center justify-between border-b border-black/5 text-[15px] font-semibold"
          >
            Paquetes y pagos
            <IconoFlecha tamano={18} />
          </button>
          <button
            type="button"
            onClick={() => navegar(`/c/${marca.slug}/invitar`)}
            className="flex min-h-[52px] items-center justify-between text-[15px] font-semibold"
          >
            Invite a un amigo
            <IconoFlecha tamano={18} />
          </button>
        </div>

        {terminos && (
          <div className="flex flex-col gap-2 rounded-[18px] bg-surface p-4">
            <h2 className="m-0 text-[16px] font-bold">Términos y privacidad</h2>
            <span className="text-[13px] text-text-muted">
              Aceptó la versión {terminos.version}, vigente desde el{" "}
              {fechaCorta(terminos.vigenteDesde)}.
            </span>
            <button
              type="button"
              onClick={() => navegar(`/c/${marca.slug}/terminos`)}
              className="mt-1 flex min-h-11 items-center justify-between text-[14px] font-semibold text-primary"
            >
              Volver a leerlos
              <IconoFlecha tamano={18} />
            </button>
          </div>
        )}

        {!instalada && (
          <div className="flex flex-col gap-2 rounded-[18px] bg-surface p-4">
            <h2 className="m-0 text-[16px] font-bold">Tenga la app a mano</h2>
            {esIphone() ? (
              <p className="m-0 text-[14px] leading-relaxed text-text-tenue-fuerte">
                En iPhone: toque <strong>Compartir</strong> abajo en Safari (el cuadrado con la
                flecha hacia arriba) y después <strong>Agregar a inicio</strong>. Queda como una app
                más, con el ícono de {marca.nombre}.
              </p>
            ) : (
              <p className="m-0 text-[14px] leading-relaxed text-text-tenue-fuerte">
                En Android: toque el menú <strong>⋮</strong> de su navegador y después{" "}
                <strong>Instalar aplicación</strong> o <strong>Agregar a la pantalla de inicio</strong>.
              </p>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => void salir()}
          disabled={saliendo}
          className="mt-2 flex h-[52px] items-center justify-center rounded-[14px] bg-surface text-[15px] font-bold disabled:opacity-50"
          style={{ color: "rgb(var(--estado-alerta-texto))" }}
        >
          {saliendo ? "Cerrando…" : "Cerrar sesión"}
        </button>
        <p className="m-0 text-center text-[12px] leading-relaxed text-text-muted">
          Al cerrar la sesión se borra de este teléfono todo lo que la app había guardado para verse
          sin conexión.
        </p>
        {/* EL DE TODOS LOS DISPOSITIVOS, APARTE Y MÁS DISCRETO: se
            toca cuando se perdió un teléfono, no todos los días. */}
        <button
          type="button"
          onClick={() => void salirDeTodo()}
          disabled={saliendo}
          className="min-h-11 text-center text-[13px] font-semibold text-text-muted disabled:opacity-50"
        >
          Cerrar sesión en todos mis dispositivos
        </button>

        {/* LA VERSIÓN INSTALADA. Al final y en chico: no se mira nunca,
            salvo cuando alguien llama a la clínica porque «no le
            aparece» algo, y entonces es lo primero que hay que
            preguntar. Es la fecha del build, que es lo que una persona
            puede leer por teléfono. */}
        <p className="m-0 text-center text-[12px] text-text-muted">
          Versión instalada: {versionInstalada()}
        </p>
      </div>
    </Pantalla>
  );
}
