// ---------------------------------------------------------------------
// «IMPORTADO DE DIGITAL VET» — prompt 21 §8.
//
// Una línea discreta en la ficha del cliente y en la del paciente.
// Parece decorativa y no lo es: cuando un médico ve una raza escrita
// raro, una fecha de nacimiento imposible o un teléfono sin el 8
// adelante, lo primero que necesita saber es si eso lo escribió alguien
// de la clínica —y entonces hay que preguntarle— o si vino del sistema
// anterior —y entonces hay que corregirlo y listo.
//
// UN SOLO COMPONENTE PARA LAS DOS FICHAS: el texto y el formato de la
// fecha son los mismos, y dos copias serían dos textos que un día no
// coinciden.
// ---------------------------------------------------------------------

const NOMBRE_DEL_SISTEMA: Record<string, string> = {
  digital_vet: "Digital Vet",
};

export function MarcaDeOrigen({
  origenSistema,
  origenId,
  importadoEn,
  expedienteAnterior,
}: {
  origenSistema?: string | null;
  origenId?: string | null;
  importadoEn?: string | null;
  /** Solo pacientes: el número que traía y que chocaba con uno de acá. */
  expedienteAnterior?: string | null;
}) {
  if (!origenSistema) return null;
  const sistema = NOMBRE_DEL_SISTEMA[origenSistema] ?? origenSistema;

  return (
    <p className="mt-2 text-xs text-text-muted">
      Importado de <span className="font-semibold">{sistema}</span>
      {importadoEn ? ` el ${importadoEn.slice(0, 10)}` : ""}
      {origenId ? ` · allá era el ${origenId}` : ""}
      {expedienteAnterior ? ` · expediente anterior ${expedienteAnterior}` : ""}
    </p>
  );
}
