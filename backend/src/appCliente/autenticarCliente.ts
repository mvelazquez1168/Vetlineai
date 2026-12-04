import { NextFunction, Request, Response } from "express";
import { PoolClient } from "pg";
import { tenantPool } from "../db";
import { enSerie } from "../clienteEnSerie";
import { moduloHabilitado } from "../tenantModulos";
import { resolverSesion } from "./sesion";

// ---------------------------------------------------------------------
// `autenticarCliente` — el hermano de `authenticate`, no una rama suya.
//
// ---------------------------------------------------------------------
// POR QUÉ UN MIDDLEWARE APARTE Y UN TIPO APARTE
// ---------------------------------------------------------------------
//
// Se podría haber ampliado `AuthPayload` con un `esCliente: true` y
// reusar `authenticate`. Eso habría puesto al cliente **a un `if` de
// distancia** del personal de la clínica, en un objeto que leen unos
// cien chequeos repartidos por sesenta routers. El día que uno de esos
// chequeos pregunte por `tenantId` y no por el rol, el cliente entra.
//
// Así que son dos mundos sin puente:
//
//   · `req.auth`    → personal de la clínica, token de Keycloak;
//   · `req.cliente` → un cliente, token opaco nuestro.
//
// Ningún endpoint de la clínica mira `req.cliente`, y este middleware
// nunca escribe `req.auth`. Un endpoint de la clínica llamado con un
// token de cliente ni siquiera llega a preguntarse quién es: la firma no
// es de Keycloak y `authenticate` corta con 401.
//
// ---------------------------------------------------------------------
// EL MÓDULO SE MIRA ACÁ, NO SOLO EN LA RUTA
// ---------------------------------------------------------------------
//
// El punto 1 del prompt pide que con el módulo apagado «ningún endpoint
// de la app responda datos». Un `requiereModulo("app_cliente")` montado
// en el router alcanzaría para las rutas de hoy; ponerlo también en la
// autenticación hace que una sesión YA ABIERTA deje de servir en el
// momento en que la clínica apaga el módulo, sin esperar los treinta
// días. Y cubre de entrada cualquier ruta que las fases 2, 3 y 4
// agreguen.
// ---------------------------------------------------------------------

export interface ClientePayload {
  sesionId: string;
  tenantId: string;
  propietarioId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** La sesión de un CLIENTE de la clínica. Nunca convive con `req.auth`. */
      cliente?: ClientePayload;
    }
  }
}

function tokenDeLaSolicitud(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith("Bearer ")) return header.slice("Bearer ".length).trim();
  return null;
}

/**
 * Autentica al cliente y abre la transacción con su alcance.
 *
 * Hace de una vez lo que en el lado de la clínica son dos middlewares
 * (`authenticate` + `withTenantClient`), porque acá no hay ningún caso
 * sin tenant: un cliente SIEMPRE pertenece a una clínica. Separarlos
 * sería dejar la puerta abierta a montar uno sin el otro.
 *
 * ADEMÁS DE `app.tenant_id`, PONE `app.propietario_id`.
 *
 * La RLS de esta base aísla por CLÍNICA, no por cliente: un
 * `WHERE paciente_id = $1` al que se le olvide el dueño deja a un
 * cliente leer la mascota de su vecino de la misma clínica, y la RLS no
 * diría nada. Dejar el dueño en la sesión de Postgres permite que ese
 * aislamiento viva también en la base, y no solo en el `WHERE` de cada
 * consulta. Las dos capas, como en el resto del proyecto.
 */
export function autenticarCliente(req: Request, res: Response, next: NextFunction) {
  const token = tokenDeLaSolicitud(req);
  if (!token) {
    return res.status(401).json({ error: "Su sesión no está iniciada.", code: "SIN_SESION" });
  }

  resolverSesion(token)
    .then(async (sesion) => {
      if (!sesion) {
        return res.status(401).json({
          error: "Su sesión venció o se cerró. Vuelva a entrar con su correo.",
          code: "SESION_INVALIDA",
        });
      }

      const client = await tenantPool.connect();
      let soltado = false;
      const soltar = async (confirmar: boolean) => {
        if (soltado) return;
        soltado = true;
        try {
          await client.query(confirmar ? "COMMIT" : "ROLLBACK");
          client.release();
        } catch (err) {
          console.error(
            `autenticarCliente: falló el ${confirmar ? "COMMIT" : "ROLLBACK"} — se descarta la conexión`,
            err
          );
          client.release(err instanceof Error ? err : new Error(String(err)));
          throw err;
        }
      };

      // LA RESPUESTA SALE DESPUÉS DEL COMMIT, igual que en
      // `withTenantClient` y por el mismo defecto medido ahí: un 201 que
      // llega antes del COMMIT hace que la operación siguiente no vea la
      // fila que acaba de crear. Acá importa para «subir la foto y
      // volver a leer la ficha».
      const sendOriginal = res.send.bind(res);
      let yaInterceptado = false;
      res.send = function interceptar(this: Response, body?: unknown) {
        if (yaInterceptado || soltado) return sendOriginal(body);
        yaInterceptado = true;
        soltar(res.statusCode < 500)
          .then(() => sendOriginal(body))
          .catch(() => {
            if (res.headersSent) return;
            res.status(500);
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            sendOriginal(
              JSON.stringify({
                error: "No se pudo confirmar la operación. No se guardó nada — intente de nuevo.",
              })
            );
          });
        return res;
      } as typeof res.send;

      res.on("finish", () => void soltar(res.statusCode < 500).catch(() => {}));
      res.on("close", () => void soltar(false).catch(() => {}));

      try {
        await client.query("BEGIN");
        await client.query("SELECT set_config('app.tenant_id', $1, true)", [sesion.tenantId]);
        await client.query("SELECT set_config('app.propietario_id', $1, true)", [
          sesion.propietarioId,
        ]);
        const db: PoolClient = enSerie(client);

        // EL MÓDULO. Con la app apagada la sesión no sirve, y la
        // respuesta no dice si la clínica existe ni si tuvo la app
        // alguna vez.
        if (!(await moduloHabilitado(db, sesion.tenantId, "app_cliente"))) {
          res.status(403).json({
            error: "Esta clínica todavía no tiene su app.",
            code: "APP_NO_DISPONIBLE",
          });
          return;
        }

        req.cliente = sesion;
        req.db = db;
        next();
      } catch (err) {
        await soltar(false);
        next(err);
      }
    })
    .catch(next);
}

/**
 * Guarda explícita para las rutas de la app.
 *
 * Existe por lo mismo que `soloPersonalDeLaClinica()` del otro lado: que
 * una ruta montada por error en el router equivocado falle con un 403
 * explicado, en vez de leer `req.auth` —que ahí no está— y morir con un
 * «Cannot read properties of undefined».
 */
export function soloCliente(req: Request, res: Response, next: NextFunction) {
  if (!req.cliente) {
    return res.status(403).json({ error: "Esta sección es de la app del cliente." });
  }
  // Y AL REVÉS: si por alguna razón conviven las dos sesiones en la
  // misma solicitud, se corta. No debería poder pasar —son dos
  // middlewares que nunca se montan juntos— y precisamente por eso, si
  // pasa, es un error de montaje y no algo que haya que resolver
  // eligiendo una.
  if (req.auth) {
    console.error(
      "app-cliente: una solicitud llegó con sesión de clínica Y de cliente a la vez. " +
        "Es un error de montaje de rutas."
    );
    return res.status(500).json({ error: "Error interno de configuración de la ruta." });
  }
  next();
}
