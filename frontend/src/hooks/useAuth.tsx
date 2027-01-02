import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { ApiError, apiFetch } from "../lib/api";
import { PreferenciaDeSonido } from "../lib/avisosQueSuenan";
import { fijarPreferenciaDeSonido } from "./useChatNoLeidos";
import { keycloakAuth, KeycloakTokenResponse } from "../lib/keycloakAuth";
import {
  decodeJwtPayload,
  guardarModulos,
  guardarPantallaInicio,
  leerPantallaInicioGuardada,
  guardarTokens,
  guardarUsuario,
  leerAccessToken,
  leerModulosGuardados,
  leerRefreshToken,
  leerUsuarioGuardado,
  limpiarSesion,
} from "../lib/session";

/**
 * Este hook es la ÚNICA puerta de entrada a la sesión en todo el frontend.
 * Ningún otro archivo debe saber CÓMO se obtiene o se guarda la sesión —
 * ahora es un access_token de Keycloak (antes era un JWT propio); el resto
 * de la app sigue consumiendo `useAuth()` exactamente igual que antes.
 */

export type Rol = "medico" | "admin_clinica" | "super_admin" | "soporte_senior" | "soporte";

export interface AuthUser {
  userId: string;
  tenantId: string | null;
  rol: Rol;
  esAdminClinica: boolean;
  /** Independiente de `rol`: una persona puede ser admin_clinica Y médico a
   *  la vez (clínica chica, caso normal). `rol` solo decide a dónde
   *  aterriza (admin_clinica tiene prioridad ahí) — cualquier gating de
   *  rutas debe usar `misRoles()` de este mismo archivo, no `rol` solo. */
  esMedico: boolean;
  /** Zona horaria IANA del tenant activo. null para staff_plataforma. */
  zonaHoraria: string | null;
  /**
   * La clínica es de DEMOSTRACIÓN (`tenants.es_demostracion`).
   *
   * No cambia qué se puede ver ni qué se puede hacer: cambia qué se
   * DICE. Hoy sirve para no mostrar «Importado de Digital Vet» en la
   * ficha, que es cierto pero que a un cliente que está viendo la demo
   * le sobra y lo confunde.
   */
  esDemostracion?: boolean;
  /** Roles de la clínica (`persona_roles`), prompt 04. */
  roles?: string[];
  /** Permisos efectivos, resueltos por el backend. Llegan como lista. */
  permisos?: string[];
  /** La entrada que corresponde a su rol (`roles.pantalla_inicio`). */
  pantallaDelRol?: string | null;
}

/**
 * Todos los roles que efectivamente tiene la sesión — a diferencia de
 * `user.rol` (que es un único valor, la pantalla de aterrizaje), esto
 * puede traer más de uno para una persona admin_clinica + médico. Staff de
 * plataforma (tenantId null) sigue siendo mutuamente excluyente por
 * diseño, así que ahí devuelve un solo elemento.
 */
export function misRoles(user: Pick<AuthUser, "tenantId" | "rol" | "esAdminClinica" | "esMedico">): Rol[] {
  if (user.tenantId === null) return [user.rol];
  const roles: Rol[] = [];
  if (user.esMedico) roles.push("medico");
  if (user.esAdminClinica) roles.push("admin_clinica");
  return roles;
}

/**
 * Los módulos de Vetline Clinic. Espejo del CHECK de
 * `tenant_modulos.modulo` y de `MODULOS` en backend/src/tenantModulos.ts.
 *
 * `crm` cubre campañas, recordatorios comerciales y oportunidades: son
 * piezas del CRM, no módulos aparte (guía rectora §7).
 */
export type Modulo =
  | "expediente"
  | "inventario"
  | "ventas"
  | "facturacion"
  | "crm"
  /** Finanzas y cuentas (prompt 10a). */
  | "finanzas"
  /** La app del cliente (PWA), fase 1. */
  | "app_cliente";

interface AuthContextValue {
  user: AuthUser | null;
  tenantId: string | null;
  rol: Rol | null;
  esAdminClinica: boolean;
  esMedico: boolean;
  /**
   * Los roles de la persona en SU clínica (prompt 04): `recepcion`,
   * `caja`, `farmacia`… Son los de `persona_roles` y no los de Keycloak,
   * que solo distingue ADMIN de VETERINARIO.
   */
  rolesClinica: string[];
  /**
   * LO QUE ESTA PERSONA PUEDE HACER, resuelto por el backend contra la
   * base. Se usa para decidir qué menú y qué botones se dibujan.
   *
   * NO ES LA AUTORIZACIÓN: el backend vuelve a resolverlo en cada
   * request con `exigirPermiso`. Esto es nada más para no ofrecerle a
   * alguien un botón que le va a contestar 403.
   */
  puede: (codigo: string) => boolean;
  zonaHoraria: string | null;
  /** Módulos de Vetline Clinic habilitados en la clínica de la sesión. [] para staff de plataforma. */
  modulos: Modulo[];
  /**
   * La pantalla de entrada que ESTE usuario eligió, o null para «la que
   * corresponda». Vive en la base (`personas.pantalla_inicio`) y no en
   * el navegador: es del usuario, no del equipo desde el que entra.
   */
  pantallaInicio: string | null;
  /** Guarda la elección. `null` vuelve a la derivada del rol y los módulos. */
  elegirPantallaInicio: (ruta: string | null) => Promise<void>;
  /**
   * Si el chat del equipo suena para ESTE usuario, y con qué alcance.
   *
   * Vive en la base (`personas.chat_aviso_sonoro`) y no en el navegador,
   * por lo mismo que la pantalla de entrada: la misma persona entra
   * desde el mostrador y desde la sala.
   */
  avisoSonoro: PreferenciaDeSonido;
  elegirAvisoSonoro: (aviso: PreferenciaDeSonido) => Promise<void>;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  /**
   * Para flujos que ya obtuvieron un access_token/refresh_token reales de
   * Keycloak sin pasar por `login()` (ej. /registro-publico, que hace el
   * intercambio password grant del lado del backend inmediatamente
   * después de crear la clínica y devuelve esos tokens ya listos — acá
   * solo falta guardarlos y resolver la sesión, no volver a pedirle la
   * contraseña al usuario).
   */
  iniciarSesionConTokensKeycloak: (tokens: KeycloakTokenResponse) => Promise<AuthUser>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

// Roles de negocio que trae realm_access.roles del token de Keycloak — el
// resto (offline_access, uma_authorization, default-roles-*, etc.) son
// roles internos de Keycloak sin significado para esta app.
//
// Un ADMIN de clínica que además es médico (VETERINARIO) sigue aterrizando
// en /admin, mismo criterio que ya usaba el backend con es_admin_clinica —
// VETERINARIO solo decide el `rol` cuando no hay ADMIN ni SUPER_ADMIN.
// esAdminClinica en cambio es independiente del `rol` final: es true cada
// vez que el token trae ADMIN, ambos pueden convivir.
function mapearRol(roles: string[]): { rol: Rol; esAdminClinica: boolean } | null {
  const esAdminClinica = roles.includes("ADMIN");
  if (roles.includes("SUPER_ADMIN")) return { rol: "super_admin", esAdminClinica };
  if (esAdminClinica) return { rol: "admin_clinica", esAdminClinica: true };
  if (roles.includes("VETERINARIO")) return { rol: "medico", esAdminClinica };
  return null;
}

function isExpired(claims: { exp?: number } | null): boolean {
  if (!claims?.exp) return false;
  return Date.now() >= claims.exp * 1000;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [modulos, setModulos] = useState<Modulo[]>([]);
  const [pantallaInicio, setPantallaInicio] = useState<string | null>(null);
  const [avisoSonoro, setAvisoSonoro] = useState<PreferenciaDeSonido>("menciones");
  const [isLoading, setIsLoading] = useState(true);

  // Al montar, restauramos el snapshot ya resuelto (evita esperar un
  // viaje de red solo para pintar la UI) mientras el access_token siga
  // vigente. Si venció, no lo refrescamos acá — el interceptor central en
  // apiFetch (ver session.ts) se encarga apenas haya un request real, y si
  // el refresh falla ahí, limpia la sesión y redirige a /login.
  useEffect(() => {
    const accessToken = leerAccessToken();
    const claims = accessToken ? decodeJwtPayload(accessToken) : null;
    const snapshot = leerUsuarioGuardado<AuthUser>();

    if (accessToken && snapshot && claims && !isExpired(claims)) {
      setUser(snapshot);
      // UN SNAPSHOT DE ANTES DEL 04 no tiene permisos, y el menú ahora se
      // dibuja con ellos: sin esto, quien tenga la sesión abierta vería
      // una barra vacía hasta volver a entrar. Se completan de la base en
      // vez de dejar un camino de respaldo que lea los booleanos viejos,
      // que serían dos fuentes para lo mismo.
      if (snapshot.permisos === undefined) {
        apiFetch<{ roles: string[]; permisos: string[] }>("/clinica/mis-permisos", {
          token: accessToken,
        })
          .then((r) => {
            const completo = { ...snapshot, roles: r.roles, permisos: r.permisos };
            guardarUsuario(completo);
            setUser(completo);
          })
          .catch(() => {
            // Si falla, la sesión sigue andando: el backend es el que
            // autoriza, y el próximo login trae los permisos.
          });
      }
      // Se restaura lo ya resuelto para no esperar un viaje de red solo
      // para decidir qué secciones pintar.
      setModulos(leerModulosGuardados() as Modulo[]);

      // Y SE RELEE DE LA BASE, EN SEGUNDO PLANO (§4 del ajuste del
      // 2026-12-01).
      //
      // DEFECTO QUE ESTO CIERRA: el comentario que estaba acá decía
      // «habilitar un módulo se ve al recargar», y no era cierto —al
      // recargar se restauraba esta misma copia del navegador—. Los
      // módulos solo se refrescaban al volver a iniciar sesión, así que
      // el administrador de plataforma habilitaba finanzas y la clínica
      // seguía sin verlo hasta que alguien cerrara sesión. Con el módulo
      // habilitándose por comando el efecto se notaba menos; con un
      // interruptor en la pantalla, no se puede pedirle a la clínica que
      // reentre.
      //
      // Es una consulta corta y en segundo plano: el menú ya se pintó
      // con la copia, y si la lista cambió se vuelve a pintar. Si falla,
      // la sesión sigue con lo que tenía —el backend es el que autoriza
      // con `requiereModulo`, así que un menú de más no da acceso a
      // nada—.
      // LOS PERMISOS SE RELEEN ACÁ TAMBIÉN, Y NO SOLO LOS MÓDULOS.
      //
      // DEFECTO DEL 1 DE ENERO DE 2027. Esta misma llamada refrescaba
      // los módulos y **descartaba los permisos**, que `/auth/me` ya
      // devuelve en `auth.permisos`. Arriba, `permisos` solo se pedía
      // cuando el snapshot no los traía (`=== undefined`), o sea una
      // única vez para las sesiones viejas: una vez guardado el arreglo,
      // quedaba congelado hasta el siguiente inicio de sesión.
      //
      // Qué significa eso: TODO permiso nuevo es invisible para quien ya
      // tiene la sesión abierta. Miguel no veía «Duplicar» en las
      // plantillas con `catalogos.editar` concedido en la base; y lo
      // mismo le pasaba a `inventario.contar`, a `inventario.conteo_cerrar`
      // y al `caja.precio_editar` que se le dio a recepción —se concede
      // en la base y la pantalla sigue igual hasta que la persona cierra
      // sesión, que es justo lo que nadie hace—.
      //
      // Es el mismo defecto que el comentario de arriba describe para
      // los módulos, corregido para los módulos el 2026-12-01 y no para
      // los permisos. Ahora viajan juntos porque se refrescan juntos.
      apiFetch<{ modulos?: Modulo[]; auth?: { roles?: string[]; permisos?: string[] } }>(
        "/auth/me",
        { token: accessToken }
      )
        .then((me) => {
          const frescos = me.modulos ?? [];
          guardarModulos(frescos);
          setModulos(frescos);

          const permisos = me.auth?.permisos;
          if (permisos) {
            const roles = me.auth?.roles ?? snapshot.roles;
            // Solo se reescribe si CAMBIÓ: `setUser` con un objeto nuevo
            // vuelve a dibujar el árbol entero, y esto corre en cada
            // carga de la aplicación.
            const igual =
              JSON.stringify([...permisos].sort()) ===
              JSON.stringify([...(snapshot.permisos ?? [])].sort());
            if (!igual) {
              const completo = { ...snapshot, roles, permisos };
              guardarUsuario(completo);
              setUser(completo);
            }
          }
        })
        .catch(() => {
          // Ídem: lo que ya estaba sigue valiendo.
        });
      setPantallaInicio(leerPantallaInicioGuardada());
    } else {
      limpiarSesion();
    }
    setIsLoading(false);
  }, []);

  // Único lugar que efectivamente guarda tokens de Keycloak y resuelve la
  // sesión — tanto login() (que primero PIDE los tokens con email+password)
  // como iniciarSesionConTokensKeycloak() (que ya los recibe listos, ver
  // /registro-publico) terminan acá.
  const establecerSesionKeycloak = async (tokens: KeycloakTokenResponse): Promise<AuthUser> => {
    const claims = decodeJwtPayload(tokens.access_token);
    const roles = (claims?.realm_access?.roles as string[] | undefined) ?? [];
    const mapeo = claims ? mapearRol(roles) : null;
    if (!claims || !mapeo) {
      throw new ApiError(
        "Tu usuario no tiene un rol reconocido en Vetline Ai. Contacte a soporte.",
        403
      );
    }

    // Guardamos los tokens ANTES de llamar a /auth/me: apiFetch resuelve el
    // token vigente leyéndolo de acá (ver session.ts obtenerTokenValido),
    // no del valor que se le pasa literalmente.
    guardarTokens(tokens.access_token, tokens.refresh_token);

    // zonaHoraria no viaja en el token de Keycloak — se completa con lo que
    // el backend ya resuelve en GET /auth/me a partir de la persona y su
    // tenant reales. De paso, esta llamada confirma que el backend
    // efectivamente reconoce a este usuario de Keycloak (keycloak_user_id
    // vinculado) antes de dar la sesión por establecida: mejor fallar acá
    // con un mensaje claro que dejar entrar a alguien cuyo primer request
    // real le va a devolver 401 en todos lados.
    let me: {
      auth: AuthUser;
      modulos?: Modulo[];
      persona?: {
        pantalla_inicio?: string | null;
        chat_aviso_sonoro?: PreferenciaDeSonido | null;
      } | null;
    };
    try {
      me = await apiFetch<{
        auth: AuthUser;
        modulos?: Modulo[];
        persona?: {
        pantalla_inicio?: string | null;
        chat_aviso_sonoro?: PreferenciaDeSonido | null;
      } | null;
      }>("/auth/me", {
        token: tokens.access_token,
      });
    } catch (err) {
      limpiarSesion();
      throw err;
    }

    guardarUsuario(me.auth);
    // `?? []` y no un error: una sesión contra un backend que todavía no
    // devuelve `modulos` es una sesión sin módulos de Vetline Clinic, no
    // una sesión inválida.
    const modulosDeLaSesion = me.modulos ?? [];
    guardarModulos(modulosDeLaSesion);
    setUser(me.auth);
    setModulos(modulosDeLaSesion);
    guardarPantallaInicio(me.persona?.pantalla_inicio ?? null);
    setPantallaInicio(me.persona?.pantalla_inicio ?? null);
    // EL SONDEO DEL CHAT ES UN SINGLETON DE MÓDULO y no lee el contexto
    // de React: se le pasa la preferencia en cuanto se resuelve la
    // sesión. Sin esto, el aviso usaría el valor de arranque hasta que
    // el usuario tocara el control.
    const pref = me.persona?.chat_aviso_sonoro ?? "menciones";
    setAvisoSonoro(pref);
    fijarPreferenciaDeSonido(pref);
    return me.auth;
  };

  const login = async (email: string, password: string): Promise<AuthUser> => {
    const tokens: KeycloakTokenResponse = await keycloakAuth.login(email, password);
    return establecerSesionKeycloak(tokens);
  };

  const iniciarSesionConTokensKeycloak = (tokens: KeycloakTokenResponse): Promise<AuthUser> =>
    establecerSesionKeycloak(tokens);

  const logout = () => {
    const refreshToken = leerRefreshToken();
    limpiarSesion();
    setUser(null);
    setModulos([]);
    setPantallaInicio(null);
    if (refreshToken) {
      // Best-effort: invalida la sesión del lado de Keycloak, sin bloquear
      // el logout local si falla (ver keycloakAuth.ts).
      keycloakAuth.logout(refreshToken).catch(() => {});
    }
  };

  const elegirPantallaInicio = async (ruta: string | null) => {
    // Optimista: el menu se cierra con la eleccion ya puesta. Si el
    // guardado falla, se vuelve atras — la alternativa, esperar la
    // respuesta, hace que el clic parezca no haber pasado (es el mismo
    // problema que tenian las casillas de consentimientos del CRM).
    const previo = pantallaInicio;
    setPantallaInicio(ruta);
    guardarPantallaInicio(ruta);
    try {
      await apiFetch("/auth/mi-pantalla-inicio", {
        method: "PUT",
        token: getStoredToken(),
        body: JSON.stringify({ pantalla: ruta }),
      });
    } catch (err) {
      setPantallaInicio(previo);
      guardarPantallaInicio(previo);
      console.error("No se pudo guardar la pantalla de entrada:", err);
    }
  };

  const elegirAvisoSonoro = async (aviso: PreferenciaDeSonido) => {
    // Optimista y con vuelta atrás, igual que la pantalla de entrada:
    // esperar la respuesta hace que el clic parezca no haber pasado.
    const antes = avisoSonoro;
    setAvisoSonoro(aviso);
    fijarPreferenciaDeSonido(aviso);
    try {
      await apiFetch("/auth/mi-aviso-sonoro", {
        method: "PUT",
        token: getStoredToken(),
        body: JSON.stringify({ aviso }),
      });
    } catch (err) {
      setAvisoSonoro(antes);
      fijarPreferenciaDeSonido(antes);
      console.error("No se pudo guardar el aviso sonoro:", err);
    }
  };

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      tenantId: user?.tenantId ?? null,
      rol: user?.rol ?? null,
      esAdminClinica: user?.esAdminClinica ?? false,
      esMedico: user?.esMedico ?? false,
      rolesClinica: user?.roles ?? [],
      // Si la sesión es de antes del 04 y no trae permisos, `puede()`
      // dice que no a todo: la pantalla se ve sin botones y el siguiente
      // login los trae. Lo contrario —asumir que puede— ofrecería
      // acciones que el backend va a rechazar.
      puede: (codigo: string) => (user?.permisos ?? []).includes(codigo),
      zonaHoraria: user?.zonaHoraria ?? null,
      modulos,
      pantallaInicio,
      avisoSonoro,
      elegirAvisoSonoro,
      elegirPantallaInicio,
      isLoading,
      login,
      iniciarSesionConTokensKeycloak,
      logout,
    }),
    [user, modulos, pantallaInicio, isLoading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth debe usarse dentro de <AuthProvider>.");
  }
  return ctx;
}

/** Devuelve el token crudo guardado, para pasarlo a apiFetch en llamadas autenticadas. */
export function getStoredToken(): string | null {
  return leerAccessToken();
}
