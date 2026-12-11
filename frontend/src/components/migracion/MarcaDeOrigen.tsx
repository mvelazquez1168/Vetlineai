import { useAuth } from "../../hooks/useAuth";
import { etiquetaDeOrigen } from "../../lib/origenDeLosDatos";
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
  const { user } = useAuth();

  // EL NOMBRE —y la regla de la demostración— VIVEN EN UN SOLO LUGAR:
  // `etiquetaDeOrigen`. Devuelve `null` cuando no hay origen y cuando
  // estamos en la demostración, que para esta línea es lo mismo: no se
  // dibuja.
  //
  // EN LA DEMOSTRACIÓN NO SE MUESTRA.
  //
  // La marca existe para que el médico sepa si una raza escrita raro la
  // escribió alguien de la clínica o vino del sistema anterior. En la
  // clínica de demostración esa pregunta no tiene a quién hacérsela, y
  // en cambio le dice a quien está viendo la demo que los datos salieron
  // de otra parte —que es cierto, y que es exactamente lo que no debe
  // mostrar—.
  //
  // El dato NO se borra de la base: el `origen_sistema` sigue ahí y las
  // colas de migración lo siguen usando. Lo único que cambia es qué se
  // dice en la ficha.
  const sistema = etiquetaDeOrigen(origenSistema, user?.esDemostracion);
  if (!sistema) return null;

  return (
    <p className="mt-2 text-xs text-text-muted">
      Importado de <span className="font-semibold">{sistema}</span>
      {importadoEn ? ` el ${importadoEn.slice(0, 10)}` : ""}
      {origenId ? ` · allá era el ${origenId}` : ""}
      {expedienteAnterior ? ` · expediente anterior ${expedienteAnterior}` : ""}
    </p>
  );
}
