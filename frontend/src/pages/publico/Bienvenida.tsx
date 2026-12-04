import { Link } from "react-router-dom";

// ---------------------------------------------------------------------
// LA PÁGINA PÚBLICA DE INICIO — punto 14, parte 2.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTÁ ACÁ Y NO EN vetlineai.com
// ---------------------------------------------------------------------
//
// Google pide, para revisar la app, una página de inicio pública en el
// dominio, con enlaces visibles a los términos y a la privacidad. El
// prompt decía «servida en vetlineai.com o en la raíz que el
// relevamiento muestre posible sin tocar DNS».
//
// Medido: `vetlineai.com` resuelve a **208.91.197.13**, que no es
// nuestro servidor —es la página de estacionamiento del registrador— y
// `app.vetlineai.com` resuelve a **44.197.21.104**, que sí lo es. Poner
// algo en la raíz exigiría cambiar un registro de DNS, y eso está
// prohibido en este trabajo. Así que la página vive en
// `app.vetlineai.com/bienvenida`, que es la raíz que de verdad
// controlamos.
//
// NO TOCA EL CAMINO DE ENTRADA. `/` sigue llevando al sistema o al
// inicio de sesión como siempre: convertir la raíz de la aplicación en
// una página de presentación habría cambiado lo que ve todos los días
// quien trabaja en la clínica, por un requisito de Google.
//
// SIN DATOS INVENTADOS. El correo de contacto es el que ya usan todos
// los correos de producción (`soporte@vetlineai.com`). No hay teléfono
// ni dirección física porque no los tengo, y Google no los exige;
// queda anotado en el informe por si Miguel quiere agregarlos.
// ---------------------------------------------------------------------

export function Bienvenida() {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-black/5 bg-surface">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <img
              src="/brand/logo-horizontal-claro.svg"
              alt="Vetline Ai"
              className="h-8 w-auto"
            />
          </div>
          <Link
            to="/login"
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
          >
            Entrar al sistema
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-14">
        <h1 className="font-display text-4xl leading-tight text-primary sm:text-5xl">
          El software de la clínica veterinaria, con inteligencia artificial de apoyo
        </h1>
        <p className="mt-6 max-w-2xl text-lg text-text-secondary">
          Vetline Ai reúne en un solo lugar el expediente clínico, la agenda, el inventario, la caja
          y la facturación electrónica de una clínica veterinaria, y agrega agentes de inteligencia
          artificial que acompañan al médico en el razonamiento clínico.
        </p>
        <p className="mt-3 max-w-2xl text-sm text-text-muted">
          La inteligencia artificial es una herramienta de apoyo: <strong>no sustituye</strong> el
          criterio del médico veterinario a cargo, que conserva la responsabilidad de cada caso.
        </p>

        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[
            {
              titulo: "Expediente clínico",
              texto:
                "La historia completa del paciente: consultas, vacunas, estudios de laboratorio, recetas y documentos.",
            },
            {
              titulo: "Agenda y recordatorios",
              texto:
                "Citas, horarios por médico y avisos al cliente cuando le toca la próxima vacuna o desparasitación.",
            },
            {
              titulo: "Google Calendar",
              texto:
                "Cada médico puede conectar su propio calendario de Google: lo que se agenda en Vetline aparece ahí, y lo que cambia ahí entra en Vetline.",
            },
            {
              titulo: "Inventario y caja",
              texto:
                "Existencias, vencimientos, compras, ventas del día y cierre de caja con su arqueo.",
            },
            {
              titulo: "Factura electrónica",
              texto:
                "Comprobantes electrónicos de Costa Rica, con su catálogo CABYS y la firma del emisor.",
            },
            {
              titulo: "Agentes de IA",
              texto:
                "Apoyo al razonamiento clínico, con la información del propio expediente y fuentes veterinarias.",
            },
          ].map((c) => (
            <div key={c.titulo} className="rounded-xl border border-black/5 bg-surface p-5">
              <h2 className="text-sm font-bold text-primary">{c.titulo}</h2>
              <p className="mt-2 text-sm text-text-muted">{c.texto}</p>
            </div>
          ))}
        </div>

        <section className="mt-14 rounded-xl border border-black/5 bg-surface p-6">
          <h2 className="text-lg font-bold text-primary">Quiénes somos</h2>
          <p className="mt-2 text-sm text-text-secondary">
            Vetline Ai es un producto de <strong>Solutech S.A.</strong>, Costa Rica.
          </p>
          <p className="mt-2 text-sm text-text-secondary">
            Escríbanos a{" "}
            <a
              href="mailto:soporte@vetlineai.com"
              className="font-semibold text-accent hover:underline"
            >
              soporte@vetlineai.com
            </a>
            .
          </p>
        </section>

        <section className="mt-8">
          <h2 className="text-lg font-bold text-primary">Sus datos</h2>
          <p className="mt-2 max-w-3xl text-sm text-text-secondary">
            Los datos clínicos de una clínica son de esa clínica: ninguna otra los ve. No se venden
            ni se usan para publicidad.
          </p>
          <div className="mt-4 flex flex-wrap gap-4 text-sm font-semibold">
            <Link to="/legal?doc=terminos_condiciones" className="text-accent hover:underline">
              Términos y Condiciones
            </Link>
            <Link to="/legal?doc=politica_privacidad" className="text-accent hover:underline">
              Política de Privacidad
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-black/5 bg-surface">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-6 py-6 text-xs text-text-muted">
          <span>Vetline Ai — Solutech S.A., Costa Rica</span>
          <span className="flex gap-4">
            <Link to="/legal?doc=terminos_condiciones" className="hover:underline">
              Términos
            </Link>
            <Link to="/legal?doc=politica_privacidad" className="hover:underline">
              Privacidad
            </Link>
            <a href="mailto:soporte@vetlineai.com" className="hover:underline">
              Contacto
            </a>
          </span>
        </div>
      </footer>
    </div>
  );
}
