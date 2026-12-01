-- ---------------------------------------------------------------------
-- 210 — EL TAMAÑO DEL ARCHIVO (chat 18: adjuntos que se puedan abrir)
--
-- «PDF: ícono con nombre y tamaño. Otros archivos: nombre, tamaño y
-- botón de descarga.»
--
-- `archivos` guarda nombre, tipo y url, y NO el tamaño: hasta ahora
-- nadie lo mostraba. Decirlo importa antes de tocar un adjunto —abrir un
-- PDF de 40 MB desde el teléfono de la clínica no es lo mismo que uno de
-- 200 kB— y es el dato que permite decidir si conviene esperar.
--
-- SE LLENA AL SUBIR, de ahora en adelante. Las filas viejas quedan en
-- NULL y la pantalla no inventa: muestra el nombre sin el tamaño. Se
-- podría recorrer el almacenamiento para completarlas, y no se hace: son
-- adjuntos que ya se abren igual, y una migración que lee un bucket
-- entero es una migración que puede quedarse a mitad.
-- ---------------------------------------------------------------------

ALTER TABLE archivos ADD COLUMN IF NOT EXISTS tamano_bytes BIGINT;

COMMENT ON COLUMN archivos.tamano_bytes IS
  'Tamaño en bytes, escrito al subir. NULL en los archivos anteriores a la migración 210.';
