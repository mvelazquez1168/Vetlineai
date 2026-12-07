import React, { useCallback, useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import {
  ErrorSinConexion,
  EstadoDeAceptacion,
  Inicio as DatosInicio,
  apiCliente,
  guardar,
  leerGuardado,
  tokenGuardado,
} from "./apiCliente";
import { ProveedorDeMarca, useMarcaDeLaClinica } from "./marca";
import { Entrar } from "./pantallas/Entrar";
import { Terminos } from "./pantallas/Terminos";
import { Inicio, Mascotas } from "./pantallas/Inicio";
import { Mascota } from "./pantallas/Mascota";
import { Carne } from "./pantallas/Carne";
import { Visitas } from "./pantallas/Visitas";
import { Informe } from "./pantallas/Informe";
import { Documentos } from "./pantallas/Documentos";
import { Receta } from "./pantallas/Receta";
import { Resultados } from "./pantallas/Resultados";
import { Seguimiento } from "./pantallas/Seguimiento";
import { Cuenta } from "./pantallas/Cuenta";
import { Citas } from "./pantallas/Citas";
import { PedirCita } from "./pantallas/PedirCita";
import { Promociones } from "./pantallas/Promociones";
import { CompartirYGanar } from "./pantallas/CompartirYGanar";
import { MisPremios } from "./pantallas/MisPremios";
import { ContenidoDeBanner } from "./pantallas/ContenidoDeBanner";
import { PaquetesYPagos } from "./pantallas/PaquetesYPagos";
import { Avisos } from "./pantallas/Avisos";
import { Invitar } from "./pantallas/Invitar";
import { PaqueteOfrecido } from "./pantallas/PaqueteOfrecido";
import { Asistente } from "./pantallas/Asistente";
import { CarnePublico } from "./pantallas/CarnePublico";
import { AvisoDeError } from "./componentes";
import { AvisoDeVersionNueva } from "./AvisoDeVersionNueva";
import "./cliente.css";

// ---------------------------------------------------------------------
// EL SERVICE WORKER DE LA APP DEL CLIENTE VIVE EN `/c/`
// ---------------------------------------------------------------------
//
// Hasta acá la app del cliente NO registraba ninguno: el único que se
// registraba era el de la app de la clínica (`components/PwaPrompts`,
// montado en `src/main.tsx`), con alcance `/`. Dos consecuencias:
//
//   · el teléfono de un cliente terminaba con el service worker del
//     SISTEMA DE LA CLÍNICA controlando sus pantallas, con el armazón
//     de esa app precargado;
//   · los avisos push —`public/push-sw.js`, que `workbox.importScripts`
//     engancha al worker generado— nunca llegaban a registrarse para un
//     cliente.
//
// Se registra el MISMO archivo con alcance `/c/`. Un service worker
// puede tomar cualquier alcance igual o por debajo de su propia ruta, y
// `/sw.js` está en la raíz, así que `/c/` está permitido sin cabeceras
// extra. Entre dos registros, el navegador le da la página al de alcance
// MÁS ESPECÍFICO: las pantallas de `/c/…` quedan con este y las del
// sistema de la clínica con el otro.
//
// SOLO EN PRODUCCIÓN. En desarrollo `vite-plugin-pwa` sirve su propio
// worker en `/dev-sw.js?dev-sw` con alcance `/`, y registrar además
// `/sw.js` —que en desarrollo no existe— dejaría un error en la consola
// de cada carga.
// ---------------------------------------------------------------------
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker
      .register("/sw.js", { scope: "/c/" })
      .catch((err) => console.error("[app-cliente] el service worker no se registró:", err));
  });
}

// ---------------------------------------------------------------------
// LA APP DEL CLIENTE — raíz.
//
// `BrowserRouter` y no el router de datos de `main.tsx`: ese existe por
// `useBlocker` (la regla de «nunca se pierden datos al salir de una
// pantalla»), y acá no hay ningún formulario largo que se pueda perder.
// La única escritura es la foto, que se sube en el momento.
//
// ---------------------------------------------------------------------
// DOS ÁRBOLES, Y UNO NO LLEVA CLÍNICA
// ---------------------------------------------------------------------
//
//   · `/c/<clínica>/...` — la app. Todo depende del slug;
//   · `/carne/<token>` — la página pública del QR. Quien la abre NO sabe
//     de qué clínica es y no tiene por qué: el token lo dice. Por eso
//     está fuera de `/c/` y no lleva marca, ni barra, ni sesión.
// ---------------------------------------------------------------------

/**
 * El marco de una clínica: resuelve el slug, aplica su color y su
 * manifiesto, y decide qué se puede ver.
 *
 * EL ORDEN DE LAS TRES PUERTAS, que es lo que hay que leer con atención:
 *
 *   1. ¿existe esta clínica y tiene la app encendida? Si no, la página
 *      neutra — y dice lo mismo para una clínica que no existe que para
 *      una que no contrató el módulo;
 *   2. ¿hay sesión? Si no, la pantalla de entrar;
 *   3. ¿aceptó la versión vigente de los términos? Si no, la pantalla 2.
 *      El backend es el que decide esto: la app no compara versiones.
 */
function MarcoDeLaClinica() {
  const { slug } = useParams();
  const ubicacion = useLocation();
  const navegar = useNavigate();

  // EL TOQUE EN UN AVISO PUSH. El service worker no puede navegar la
  // app: lo que hace es enfocar la ventana y mandar el destino por
  // `postMessage`. Acá se traduce a una navegación del router, que es
  // lo que evita recargar la app entera cuando ya estaba abierta.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const alMensaje = (e: MessageEvent) => {
      const datos = e.data as { tipo?: string; destino?: string | null } | null;
      // EL DESTINO VIENE RELATIVO A LA APP («/avisos»), no absoluto:
      // el backend no sabe bajo qué clínica está abierta la ventana.
      // Sin el prefijo, `navegar("/avisos")` saldría de `/c/<slug>/` y
      // caería en la página neutra.
      if (datos?.tipo === "vetline:ir" && typeof datos.destino === "string" && slug) {
        navegar(`/c/${slug}${datos.destino}`);
      }
    };
    navigator.serviceWorker.addEventListener("message", alMensaje);
    return () => navigator.serviceWorker.removeEventListener("message", alMensaje);
  }, [navegar, slug]);
  const estado = useMarcaDeLaClinica(slug);
  const [sesion, setSesion] = useState<string | null>(() => (slug ? tokenGuardado(slug) : null));
  const [aceptacion, setAceptacion] = useState<EstadoDeAceptacion | null>(null);
  const [inicio, setInicio] = useState<{ datos: DatosInicio; guardadoEn: string | null } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  // El token se vuelve a leer en cada navegación: `Entrar` lo guarda y
  // navega, y así el marco se entera sin que haya que pasarle nada.
  useEffect(() => {
    if (slug) setSesion(tokenGuardado(slug));
  }, [slug, ubicacion.key]);

  const cargar = useCallback(async () => {
    if (!slug || !tokenGuardado(slug)) return;
    setError(null);
    try {
      const a = await apiCliente.terminos(slug);
      setAceptacion(a);
      // Los datos de Inicio se piden una vez para el marco y los usan
      // tres pantallas (Inicio, Mascotas y el nombre de Cuenta): son la
      // misma consulta y pedirla tres veces en un teléfono con datos
      // móviles se nota.
      const i = await apiCliente.inicio(slug);
      setInicio({ datos: i, guardadoEn: null });
      guardar(slug, "inicio", i);
    } catch (err) {
      if (err instanceof ErrorSinConexion) {
        const g = leerGuardado<DatosInicio>(slug, "inicio");
        if (g) {
          setInicio({ datos: g.datos, guardadoEn: g.cuando });
          // SIN CONEXIÓN NO SE PIDE ACEPTAR NADA: no se puede saber si
          // hay una versión nueva, y bloquear la app con una pantalla de
          // términos que no se puede aceptar la dejaría inservible justo
          // cuando el modo sin conexión tiene que servir.
          setAceptacion({ terminos: null, aceptado: true });
          return;
        }
      }
      if (err instanceof Error && "estado" in err && (err as { estado: number }).estado === 401) {
        setSesion(null);
        return;
      }
      setError(err instanceof Error ? err.message : "No se pudo cargar la app.");
    }
  }, [slug]);

  useEffect(() => {
    if (sesion) void cargar();
    else {
      setAceptacion(null);
      setInicio(null);
    }
  }, [sesion, cargar]);

  if (estado.cargando) {
    return <Esperando />;
  }
  if (!estado.existe) {
    return <SinApp sinConexion={estado.sinConexion === true} />;
  }

  const marca = estado.marca;

  // SIN SESIÓN: entrar. Y la página pública del carné no pasa por acá
  // (vive fuera de `/c/`), así que no hay ninguna ruta de la app que se
  // pueda ver sin estar adentro.
  if (!sesion) {
    return (
      <ProveedorDeMarca marca={marca}>
        <Entrar />
      </ProveedorDeMarca>
    );
  }

  if (error) {
    return (
      <ProveedorDeMarca marca={marca}>
        <div className="col-telefono tope-seguro px-5 pb-6">
          <AvisoDeError>{error}</AvisoDeError>
        </div>
      </ProveedorDeMarca>
    );
  }

  if (!aceptacion || !inicio) {
    return <Esperando />;
  }

  // TÉRMINOS PENDIENTES: la pantalla 2, y nada más. No se puede saltear
  // navegando a otra ruta porque esto está antes de `<Routes>`.
  const leyendoTerminos = ubicacion.pathname.endsWith("/terminos");
  if (aceptacion.terminos && (!aceptacion.aceptado || leyendoTerminos)) {
    return (
      <ProveedorDeMarca marca={marca}>
        <Terminos
          terminos={aceptacion.terminos}
          alAceptar={() => {
            // Se vuelve a preguntar al backend en vez de asumir: la
            // aceptación es la que vale y el estado de la pantalla no es
            // la fuente.
            void cargar();
          }}
        />
      </ProveedorDeMarca>
    );
  }

  return (
    <ProveedorDeMarca marca={marca}>
      {/* Dentro del proveedor de marca: la barra usa el color de la
          clínica. Y dentro del router, porque se esconde según la
          pantalla. */}
      <AvisoDeVersionNueva />
      <Routes>
        <Route index element={<Navigate to="inicio" replace />} />
        <Route
          path="inicio"
          element={<Inicio datos={inicio.datos} guardadoEn={inicio.guardadoEn} />}
        />
        <Route
          path="mascotas"
          element={<Mascotas datos={inicio.datos} guardadoEn={inicio.guardadoEn} />}
        />
        <Route path="mascotas/:id" element={<Mascota />} />
        <Route path="mascotas/:id/carne" element={<Carne />} />
        {/* FASE 2 · después de la visita. */}
        <Route path="mascotas/:id/visitas" element={<Visitas />} />
        <Route path="mascotas/:id/documentos" element={<Documentos />} />
        <Route path="mascotas/:id/resultados" element={<Resultados />} />
        <Route path="mascotas/:id/receta" element={<Receta />} />
        <Route path="informes/:id" element={<Informe />} />
        <Route path="seguimiento" element={<Seguimiento />} />
        {/* FASE 3 · citas y cuenta. */}
        <Route path="citas" element={<Citas />} />
        <Route path="pedir-cita" element={<PedirCita />} />
        {/* PROMPT 17b · el reto y sus premios. */}
        <Route path="comparte-y-gana" element={<CompartirYGanar />} />
        <Route path="premios" element={<MisPremios />} />
        {/* PROMPT 17 · promociones. */}
        <Route path="promociones" element={<Promociones />} />
        <Route path="promociones/:id" element={<ContenidoDeBanner />} />
        {/* FASE 4 · pagos, avisos, invitaciones y asistente. */}
        <Route path="paquetes-y-pagos" element={<PaquetesYPagos />} />
        <Route path="avisos" element={<Avisos />} />
        <Route path="invitar" element={<Invitar />} />
        <Route path="paquetes/:id" element={<PaqueteOfrecido />} />
        <Route path="mascotas/:id/asistente" element={<Asistente />} />
        <Route path="cuenta" element={<Cuenta nombre={inicio.datos.cliente.nombre} />} />
        {/* Cualquier otra cosa, a Inicio: un enlace viejo o una ruta de
            una fase que todavía no existe no puede dejar la app en
            blanco. */}
        <Route path="*" element={<Navigate to="inicio" replace />} />
      </Routes>
    </ProveedorDeMarca>
  );
}

function Esperando() {
  return (
    <div className="col-telefono tope-seguro px-6 pb-6 text-[14px] text-text-muted">
      Un momento…
    </div>
  );
}

/**
 * LA PÁGINA NEUTRA (punto 1 del prompt).
 *
 * «Esta clínica todavía no tiene su app» — el texto es el del prompt. Se
 * muestra igual para una clínica que no existe, para una que existe sin
 * el módulo encendido y para un slug mal escrito: distinguirlos
 * convertiría esta página en un directorio de clínicas de Vetline.
 *
 * Lo que SÍ se distingue es no haber podido preguntar. Ver abajo.
 */
function SinApp({ sinConexion = false }: { sinConexion?: boolean }) {
  // NO SON LA MISMA PANTALLA, aunque se parezcan.
  //
  // «No pude preguntar» decía «esta clínica no tiene app», y eso mandó
  // a revisar módulos y slugs que estaban bien (2026-12-04). Distinguir
  // las dos cosas no convierte esto en un directorio de clínicas: sigue
  // sin decir si la clínica existe.
  if (sinConexion) {
    return (
      <div className="col-telefono tope-seguro flex min-h-[100dvh] flex-col justify-center gap-3 px-6 pb-10">
        <h1 className="m-0 text-[22px] font-bold leading-tight">No hay conexión</h1>
        <p className="m-0 text-[15px] leading-relaxed text-text-tenue-fuerte">
          No pudimos comunicarnos con el servidor, así que todavía no sabemos de qué clínica es
          esta app. Revise su conexión y vuelva a abrirla.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-2 min-h-12 rounded-2xl bg-primary px-5 text-[15px] font-bold text-sobre-primary"
        >
          Reintentar
        </button>
      </div>
    );
  }
  return (
    <div className="col-telefono tope-seguro flex min-h-[100dvh] flex-col justify-center gap-3 px-6 pb-10">
      <h1 className="m-0 text-[22px] font-bold leading-tight">
        Esta clínica todavía no tiene su app
      </h1>
      <p className="m-0 text-[15px] leading-relaxed text-text-tenue-fuerte">
        Si llegó acá por un enlace que le dio su veterinaria, revise que esté completo. Si el enlace
        está bien, pregúntele a la clínica: puede que todavía no la haya activado.
      </p>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        {/* La página pública del QR, fuera de `/c/`. */}
        <Route path="/carne/:token" element={<CarnePublico />} />
        <Route path="/c/:slug/*" element={<MarcoDeLaClinica />} />
        {/* `/c` sin clínica, o cualquier otra cosa que nginx mande acá.
            No se redirige a la app de la clínica: son dos apps distintas
            y un cliente perdido no tiene nada que hacer en el panel del
            personal. */}
        <Route path="*" element={<SinApp />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>
);
