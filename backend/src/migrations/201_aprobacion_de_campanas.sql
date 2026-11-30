-- ---------------------------------------------------------------------
-- 201 — La aprobación de campañas, configurable; y el CRM se mudó.
-- Revisión de la tarde del 2026-11-30, §2.
--
-- ---------------------------------------------------------------------
-- EL PROBLEMA QUE TENÍA LA REGLA DE CUATRO OJOS
-- ---------------------------------------------------------------------
--
-- `crm/campanas.ts` prohíbe aprobar una campaña que uno mismo creó: es
-- el criterio del arqueo de caja, y está bien. Pero era INCONDICIONAL, y
-- en una clínica donde la dueña es la única persona con permiso de
-- aprobación eso no es un control: es una campaña que nunca se puede
-- enviar. Sin nadie a quien pedírselo, la regla no protege, bloquea.
--
-- Tres modos, entonces:
--
--   · `obligatoria` — siempre la aprueba otra persona. Si no hay otra
--     persona con el permiso, la dirección puede aprobar la suya y
--     QUEDA REGISTRADO que se autoaprobó. La regla no se rompe en
--     silencio: se rompe anotándolo.
--   · `opcional` — quien la crea puede aprobarla. También queda
--     registrado: la autoaprobación es visible siempre, en los dos
--     modos.
--   · `automatica` (el valor por omisión) — la clínica no eligió, así
--     que decide su realidad: con UNA sola persona con permiso de
--     aprobación es `opcional`, y con dos o más es `obligatoria`.
--
-- POR QUÉ EL DEFECTO ES `automatica` Y NO UNO DE LOS DOS: el §2 pide
-- «opcional por defecto cuando la clínica tiene un solo usuario de
-- dirección». Eso no se puede escribir como un valor fijo —depende de
-- cuánta gente tenga la clínica, y eso cambia cuando contratan a
-- alguien—. Un defecto fijo quedaría mal en la mitad de las clínicas y
-- nadie lo revisaría.
-- ---------------------------------------------------------------------

INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, modulo, orden)
VALUES (
  'crm.aprobacion_campana',
  'Quién aprueba una campaña',
  'Una campaña aprobada ya no se edita, así que la aprobación es el punto donde alguien se hace '
  'responsable del texto que va a salir. «Obligatoria»: la revisa otra persona (el criterio de '
  'cuatro ojos del arqueo). «Opcional»: quien la armó puede aprobarla. «Automática»: con una sola '
  'persona con permiso de aprobación queda opcional, y con dos o más, obligatoria. En los tres '
  'casos, si alguien aprueba su propia campaña queda registrado.',
  'texto',
  'automatica',
  'crm',
  35
)
ON CONFLICT (clave) DO NOTHING;

-- ---------------------------------------------------------------------
-- LA MARCA DE AUTOAPROBACIÓN
-- ---------------------------------------------------------------------
--
-- No alcanza con `aprobada_por`: para saber si alguien aprobó la suya
-- habría que comparar con `creado_por`, y eso funciona hasta que la
-- persona que creó la campaña se da de baja y su fila cambia. Lo que
-- importa es el HECHO en el momento de aprobar, y los hechos se guardan.
ALTER TABLE crm_campanas
  ADD COLUMN IF NOT EXISTS autoaprobada BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS autoaprobada_motivo VARCHAR(40);

COMMENT ON COLUMN crm_campanas.autoaprobada IS
  'La aprobó la misma persona que la creó. Revisión de la tarde del 2026-11-30, §2.';
COMMENT ON COLUMN crm_campanas.autoaprobada_motivo IS
  'Por qué se permitió: «politica_opcional» o «sin_otro_aprobador».';

-- ---------------------------------------------------------------------
-- EL CRM SE MUDÓ DE `/admin/crm` A `/crm`
-- ---------------------------------------------------------------------
--
-- Las preguntas del asesor guardan la pantalla a la que llevan, y cuatro
-- de ellas apuntaban a la URL vieja. La redirección del frontend las
-- cubre, pero una fila con una URL muerta es una fila que algún día se
-- lee sin la redirección detrás —un correo, un informe, un enlace
-- copiado—.
--
-- LA COLUMNA SE LLAMA `contexto` Y GUARDA UNA PANTALLA. El nombre no
-- describe lo que tiene: se anota acá y no se renombra en esta
-- migración, porque un ALTER de nombre sobre una columna que el código
-- lee en cuatro lugares no es parte de este §.
UPDATE agente_preguntas
   SET contexto = replace(contexto, '/admin/crm', '/crm')
 WHERE contexto LIKE '/admin/crm%';

-- ---------------------------------------------------------------------
-- EL CHECK DE CUATRO OJOS, REEMPLAZADO (y esto lo encontró el verificador)
-- ---------------------------------------------------------------------
--
-- La regla no estaba solo en el código: la migración 184 la puso también
-- como CHECK en la base —`aprobada_por <> creado_por`—, que es
-- exactamente donde corresponde ponerla… mientras sea incondicional.
--
-- Al volverla configurable, ese CHECK dejaba la política a medias: la
-- pantalla decía «opcional», el módulo lo permitía, y la base rechazaba
-- el UPDATE con un error de constraint. Lo descubrió el verificador
-- nuevo en su sección 2, no una lectura del código.
--
-- EL CHECK NUEVO NO ES «NINGUNA REGLA»: sigue prohibiendo que alguien
-- apruebe su propia campaña SIN QUE QUEDE REGISTRADO. Es decir, la base
-- deja de ser quien decide si se permite —eso depende de la política y
-- de cuánta gente haya, dos cosas que un CHECK no puede mirar— y pasa a
-- garantizar lo que sí es invariante: que una autoaprobación esté
-- marcada.
--
-- Dicho al revés: `aprobada_por = creado_por` Y `autoaprobada = false`
-- es un estado imposible, y la base lo impide.
ALTER TABLE crm_campanas DROP CONSTRAINT IF EXISTS crm_campanas_cuatro_ojos;
ALTER TABLE crm_campanas
  ADD CONSTRAINT crm_campanas_autoaprobacion_marcada
  CHECK (
    aprobada_por IS NULL
    OR creado_por IS NULL
    OR aprobada_por <> creado_por
    OR autoaprobada
  );
