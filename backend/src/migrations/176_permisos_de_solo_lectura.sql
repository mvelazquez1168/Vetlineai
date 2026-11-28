-- ---------------------------------------------------------------------
-- 176 — DOS PERMISOS DE SOLO LECTURA QUE FALTABAN
--
-- Los reporté el 2026-11-27 construyendo las pantallas por rol, y
-- Miguel los decidió el 28:
--
--   · `personas.ver` — el nombre, el rol y el contacto interno del
--     equipo. VA A TODOS LOS ROLES. Quien atiende el teléfono tiene que
--     poder decir «hoy está la doctora Ramírez» sin pedirle a nadie que
--     abra Administración, y quien está en la caja tiene que saber a
--     qué médico le corresponde una comisión.
--   · `procedimientos.ver` — el catálogo de procedimientos, solo
--     lectura. VA A RECEPCIÓN, que es quien agenda: para dar una cita
--     de «limpieza dental» hay que saber que existe y cuánto dura.
--
-- LO QUE NO CAMBIA: `personas.administrar` y `procedimientos.editar`
-- siguen siendo de administración. Ver no es tocar — y esa es
-- exactamente la distinción que faltaba: hasta hoy la única forma de
-- ver el equipo era poder desactivarlo, así que la lista completa
-- quedaba de admin.
--
-- Mientras tanto, el backend dejaba `GET /clinica/personas` SIN NINGÚN
-- permiso (cualquiera de la clínica la veía) y el frontend escondía la
-- pantalla detrás de `personas.administrar`. Las dos mitades decían
-- cosas distintas; a partir de acá las dos dicen `personas.ver`.
-- ---------------------------------------------------------------------

INSERT INTO permisos (codigo, nombre, modulo, configurable, orden)
VALUES
  ('personas.ver', 'Ver el equipo de la clínica', 'admin', false, 71),
  ('procedimientos.ver', 'Ver los procedimientos de la clínica', 'admin', false, 98)
ON CONFLICT (codigo) DO NOTHING;

-- `personas.ver` PARA TODOS LOS ROLES. Se escribe con un SELECT sobre
-- `roles` y no con una lista a mano, para no olvidarse de ninguno de
-- los ocho. Alcanza a los roles que existen hoy: uno nuevo decide sus
-- permisos cuando se crea.
INSERT INTO rol_permisos (rol, permiso)
SELECT r.codigo, 'personas.ver' FROM roles r
ON CONFLICT DO NOTHING;

-- `procedimientos.ver` para recepción —que agenda— y para quienes ya
-- pueden editarlos: poder editar algo que no se puede ver no tendría
-- sentido, y hoy la pantalla se abre con el permiso de edición.
INSERT INTO rol_permisos (rol, permiso)
SELECT r.codigo, 'procedimientos.ver'
  FROM roles r
 WHERE r.codigo = 'recepcion'
    OR EXISTS (
         SELECT 1 FROM rol_permisos rp
          WHERE rp.rol = r.codigo AND rp.permiso = 'procedimientos.editar'
       )
ON CONFLICT DO NOTHING;
