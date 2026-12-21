-- =====================================================================
-- Migración 315 — QUIÉN HIZO EL ÚLTIMO GUARDADO DE LA ATENCIÓN
-- =====================================================================
--
-- INCIDENTE DEL 16 DE DICIEMBRE, Medicavet. Paris (expediente 2140):
-- Gabriela, Fiorela y Miguel tenían la atención abierta a la vez y
-- NINGUNO podía cerrarla. El modal decía «Falta la evaluación» aunque
-- habían escrito ahí.
--
-- Lo que la base mostró: `anamnesis` 386 caracteres, `plan_tratamiento`
-- 54, `motivo_consulta` 11 — y **`evaluacion` y `nota_medica` vacías**.
-- `version = 7`: siete guardados exitosos y después **ninguno durante 19
-- minutos**, con el latido vivo y alguien escribiendo.
--
-- ---------------------------------------------------------------------
-- POR QUÉ SE DETUVO
-- ---------------------------------------------------------------------
--
-- El autoguardado usa concurrencia optimista: manda la versión que cree
-- tener y el UPDATE lleva `AND version = $n`. Cuando dos pestañas
-- guardan, la segunda no coincide, recibe un 409 y **a partir de ahí
-- nada de lo que se escriba se sube nunca**: el número que manda ya no
-- va a coincidir y cada reintento falla igual.
--
-- EL CONTROL ESTÁ BIEN PENSADO PARA LO QUE FUE HECHO —dos médicos
-- discrepando sobre el mismo expediente— y está mal aplicado al caso que
-- de verdad ocurre: **la misma persona en dos pestañas**, o una recarga
-- en vuelo mientras se guarda. Ahí no hay nada que proteger: hay una
-- sola persona a la que no se le guarda nada.
--
-- Esta columna es lo que permite distinguir los dos casos. Sin ella, el
-- UPDATE no tiene forma de saber si quien tiene la versión vieja es la
-- misma persona que hizo el último guardado.
-- =====================================================================

ALTER TABLE atenciones
  ADD COLUMN IF NOT EXISTS version_persona UUID REFERENCES personas(id) ON DELETE SET NULL
    DEFERRABLE INITIALLY DEFERRED;

COMMENT ON COLUMN atenciones.version_persona IS
  'Quién hizo el último guardado del SOAP. Lo usa el control de concurrencia: una versión '
  'desactualizada de la MISMA persona se acepta —son sus dos pestañas, o una recarga en vuelo— y '
  'una de otra persona da conflicto, que es para lo que el control existe. Incidente del '
  '16/12/2026: sin esta distinción, dos pestañas de un mismo médico dejaban la atención sin poder '
  'guardar ni cerrar.';
