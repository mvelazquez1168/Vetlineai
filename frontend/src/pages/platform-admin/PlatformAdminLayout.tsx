import { NavLink, Outlet } from "react-router-dom";
import { BackdropMenuMovil } from "../../components/BackdropMenuMovil";
import { BotonMenuMovil } from "../../components/BotonMenuMovil";
import { useAuth } from "../../hooks/useAuth";
import { decodeJwtPayload, leerAccessToken } from "../../lib/session";
import { useMenuColapsable } from "../../hooks/useMenuColapsable";

const NAV_ITEMS = [
  { to: "/platform-admin/dashboard", label: "Dashboard" },
  { to: "/platform-admin/clinicas", label: "Clínicas" },
  { to: "/platform-admin/agentes", label: "Agentes" },
  { to: "/platform-admin/base-conocimiento", label: "Base de Conocimiento", soloSenior: true },
  { to: "/platform-admin/auditoria", label: "Auditoría", soloSuperAdmin: true },
  { to: "/platform-admin/facturacion", label: "Facturación", soloSuperAdmin: true },
  { to: "/platform-admin/legal", label: "Legal", soloSuperAdmin: true },
  { to: "/platform-admin/tarifas", label: "Tarifas por token", soloSuperAdmin: true },
  { to: "/platform-admin/parametros", label: "Parámetros", soloSuperAdmin: true },
  { to: "/platform-admin/recargas-proveedor-ia", label: "Recargas del proveedor de IA", soloSuperAdmin: true },
  { to: "/platform-admin/saldo-proveedor-ia", label: "Saldo del proveedor de IA", soloSuperAdmin: true },
  { to: "/platform-admin/paises", label: "Directorio de países", soloSuperAdmin: true },
  { to: "/platform-admin/consumo-clinicas", label: "Consumo por clínica", soloSuperAdmin: true },
];

/**
 * El rol, dicho como lo diría una persona.
 *
 * Los tres roles de plataforma existen en el backend y hasta hoy ninguno
 * se mostraba: la barra traía un nivel fijo escrito a mano, igual para
 * los tres.
 */
const ETIQUETA_ROL: Record<string, string> = {
  super_admin: "Super admin",
  soporte_senior: "Soporte senior",
  soporte: "Soporte",
};

export function PlatformAdminLayout() {
  const { logout, rol } = useAuth();
  // Lo que Keycloak pone en el token. `name` cuando el usuario tiene
  // nombre y apellido cargados; `preferred_username` —que es el correo—
  // cuando no.
  const nombreDeLaSesion = (() => {
    const t = leerAccessToken();
    if (!t) return null;
    const c = decodeJwtPayload(t);
    return (c?.name as string) ?? (c?.preferred_username as string) ?? null;
  })();
  const { abierto, alternar, cerrar } = useMenuColapsable();

  // 'soporte' básico no ve Base de Conocimiento; Legal es todavía más
  // restrictivo (ni siquiera soporte_senior) — oculto del sidebar en ambos
  // casos, no solo bloqueado a nivel de ruta (ver ProtectedRoute en App.tsx).
  const navItems = NAV_ITEMS.filter(
    (item) =>
      (!item.soloSenior || rol !== "soporte") &&
      (!item.soloSuperAdmin || rol === "super_admin")
  );

  return (
    <div className="min-h-screen bg-background">
      <div className="bg-primary py-2 text-center text-xs font-bold uppercase tracking-widest text-white/80">
        Platform Admin • Privileged Access
      </div>

      <div className="flex">
        {abierto && <BackdropMenuMovil onClick={cerrar} claseTop="top-8" />}
        <aside
          className={[
            "fixed left-0 top-8 bottom-0 z-40 flex h-[calc(100vh-32px)] w-64 flex-shrink-0 flex-col justify-between overflow-y-auto bg-primary p-6 text-white transition-transform duration-200",
            abierto ? "translate-x-0" : "-translate-x-full",
            "md:static md:translate-x-0",
          ].join(" ")}
        >
          <div>
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent">
                <div className="h-3 w-3 rounded-full bg-white" />
              </div>
              <div>
                <p className="font-bold leading-tight">Vetline Ai</p>
                <p className="text-xs text-white/60">PLATFORM TEAM</p>
              </div>
            </div>

            <nav className="mt-10 flex flex-col gap-1" onClick={cerrar}>
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    [
                      "rounded-lg px-4 py-2.5 text-sm font-medium transition-colors",
                      isActive ? "bg-white/10 text-white" : "text-white/70 hover:bg-white/5",
                    ].join(" ")
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
          </div>

          {/* EL ROL REAL DE LA SESIÓN — defecto del 2026-12-01.
              Traía un nivel de soporte escrito a mano, igual para
              cualquiera. Un rótulo que siempre dice lo mismo no
              informa: informa mal, porque quien entra con el rol más
              básico se veía con el más alto.

              El nombre viejo no se escribe ni en este comentario: el
              chequeo de pantalla busca esa cadena en todo el archivo, y
              es a propósito.

              El NOMBRE sale del token —`name` o `preferred_username` de
              Keycloak— y no de la base: `staff_plataforma` no viaja en la
              sesión y pedirlo seria una consulta para pintar una línea.
              Si el token no lo trae, se muestra solo el rol en vez de un
              nombre inventado. */}
          <div className="border-t border-white/10 pt-4">
            {nombreDeLaSesion && (
              <p className="truncate text-sm font-semibold">{nombreDeLaSesion}</p>
            )}
            <p className="text-sm text-white/70">{ETIQUETA_ROL[rol ?? "soporte"] ?? rol}</p>
            <button onClick={logout} className="mt-2 text-sm text-white/60 hover:text-white">
              Cerrar sesión
            </button>
          </div>
        </aside>

        <main className="flex-1 overflow-y-auto p-10">
          <div className="mb-4 flex items-center gap-3 md:hidden">
            <BotonMenuMovil onClick={alternar} />
            <span className="text-sm font-semibold text-primary">Vetline Ai</span>
          </div>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
