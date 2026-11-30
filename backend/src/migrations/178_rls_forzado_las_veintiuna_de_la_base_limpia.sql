-- =====================================================================
-- VetPlatform — Migración 178
-- RLS forzado en 21 tablas que SOLO estaban sin forzar en una base nueva.
--
-- CÓMO APARECIÓ, y es la parte que importa. Consolidando para el
-- despliegue (2026-11-28) se creó una base vacía y se le aplicaron las
-- 177 migraciones en orden, para ver qué sale de verdad de este repo.
-- La auditoría de aislamiento, corrida contra esa base, dio 21 tablas
-- con `tenant_id` y RLS habilitado pero NO FORZADO. Contra la base de
-- desarrollo, la MISMA auditoría da cero.
--
-- O sea: en desarrollo alguien las forzó a mano, y las migraciones nunca
-- lo hicieron. El entorno de desarrollo estaba mejor que lo que el repo
-- produce, y por eso el defecto era invisible: toda verificación corría
-- sobre la base buena. Un despliegue nuevo —que es exactamente lo que se
-- está preparando— habría nacido con esas 21 tablas sin forzar.
--
-- Es el mismo problema que quedó anotado en el relevamiento de
-- reproducibilidad: el valor de aplicar las migraciones sobre una base
-- vacía no es que pasen, es que lo que sale sea igual a lo que ya
-- tenemos. Acá no lo era.
--
-- QUÉ CAMBIA REALMENTE: lo mismo que midió la 085, y no se vuelve a
-- medir porque esa medición sigue valiendo. Como `postgres`
-- (superusuario con BypassRLS, el rol del pool admin) FORCE no alcanza,
-- así que ningún job se rompe. Como `vetplatform_app` —el rol de
-- TENANT_DATABASE_URL, que no es dueño de las tablas— RLS ya se aplicaba
-- entero. Es defensa en profundidad para el día en que la conexión de la
-- aplicación deje de ser superusuario: ahí FORCE es lo único que impide
-- que el dueño de las tablas se saltee sus propias políticas.
--
-- Las 21 van escritas una por una, con el criterio de siempre: una
-- migración tiene que hacer lo mismo cada vez que se aplique, y un DO
-- block que recorra el esquema haría cosas distintas según cuándo corra.
-- `FORCE` es idempotente, así que aplicarla sobre la base de desarrollo
-- —donde ya están forzadas— no cambia nada.
-- =====================================================================

-- El expediente y la agenda del paciente.
ALTER TABLE pacientes                     FORCE ROW LEVEL SECURITY;
ALTER TABLE propietarios                  FORCE ROW LEVEL SECURITY;
ALTER TABLE citas                          FORCE ROW LEVEL SECURITY;
ALTER TABLE cuidados_preventivos           FORCE ROW LEVEL SECURITY;
ALTER TABLE recetas                        FORCE ROW LEVEL SECURITY;
ALTER TABLE lista_espera                   FORCE ROW LEVEL SECURITY;
ALTER TABLE salas                          FORCE ROW LEVEL SECURITY;
ALTER TABLE horarios_configuracion         FORCE ROW LEVEL SECURITY;

-- El personal y lo que hace.
ALTER TABLE personas                       FORCE ROW LEVEL SECURITY;
ALTER TABLE bitacora_auditoria             FORCE ROW LEVEL SECURITY;

-- Vetline Ai: los casos, los informes y los agentes de la clínica.
ALTER TABLE casos                          FORCE ROW LEVEL SECURITY;
ALTER TABLE informes_generados             FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant_agentes                 FORCE ROW LEVEL SECURITY;
ALTER TABLE medicamentos                   FORCE ROW LEVEL SECURITY;

-- Avisos al cliente y su configuración.
ALTER TABLE notificaciones                 FORCE ROW LEVEL SECURITY;
ALTER TABLE configuracion_notificaciones   FORCE ROW LEVEL SECURITY;
ALTER TABLE notificaciones_uso             FORCE ROW LEVEL SECURITY;

-- Suscripción, cobros y consumo. Son datos de la clínica aunque los
-- escriba la plataforma: una clínica no puede ver los cobros de otra.
ALTER TABLE cobros                         FORCE ROW LEVEL SECURITY;
ALTER TABLE eventos_facturacion            FORCE ROW LEVEL SECURITY;
ALTER TABLE uso_api                        FORCE ROW LEVEL SECURITY;
ALTER TABLE solicitudes_activacion         FORCE ROW LEVEL SECURITY;
