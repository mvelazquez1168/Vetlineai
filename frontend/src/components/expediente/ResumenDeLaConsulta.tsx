import { ResumenDeLaAtencion } from "../../lib/expedienteApi";
import { formatearFecha, formatearFechaCorta } from "../../lib/formatFecha";
import { formatearMonto } from "../../lib/ventasApi";
import { useAuth } from "../../hooks/useAuth";
import { etiquetaDeOrigen } from "../../lib/origenDeLosDatos";
import { Badge } from "../ui/Badge";

// ---------------------------------------------------------------------
// LA CONSULTA, PARA LEERLA — cola C, punto 15
// ---------------------------------------------------------------------
//
// Una atención cerrada se veía en el MISMO formulario con el que se
// escribió, con los campos deshabilitados. Eso sirve para comprobar qué
// se tecleó; no sirve para leer la visita: hay que recorrer catorce
// cajas de texto y trece sistemas para saber qué le pasó al paciente.
//
// Esto es la lectura, y se dibuja en DOS lugares con el mismo
// componente:
//
//   · la atención cerrada, arriba de todo;
//   · el panel «la consulta anterior» al abrir una nueva, en versión
//     corta (`compacto`).
//
// NO ES UN FORMULARIO DESHABILITADO. No hay ni un campo: es texto. Un
// formulario gris invita a intentar escribir en él y después avisa que
// no se puede; un texto no promete nada que no vaya a cumplir.
//
// EL ORDEN Y EL CONTENIDO NO SE DECIDEN ACÁ: vienen armados de
// `resumenDeLaAtencion` en el backend, que es el mismo que arma el PDF.
// Si esta pantalla ordenara lo suyo, el papel y la pantalla podrían
// decir cosas distintas de la misma visita.
//
// LO QUE ESTÁ VACÍO NO SE DIBUJA. Una consulta de control legítima
// puede no tener examen por sistemas ni receta; una pantalla con nueve
// secciones que dicen «—» obliga a buscar entre guiones las dos que
// tienen algo.
// ---------------------------------------------------------------------

/** Una sección con título, que no existe si no hay nada que poner. */
function Seccion({
  titulo,
  children,
  hay,
}: {
  titulo: string;
  hay: boolean;
  children: React.ReactNode;
}) {
  if (!hay) return null;
  return (
    <section className="mt-4">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{titulo}</h4>
      <div className="mt-1 text-sm text-text-primary">{children}</div>
    </section>
  );
}

/** Un párrafo que respeta los saltos de línea que escribió el médico. */
function Parrafo({ children }: { children: React.ReactNode }) {
  return <p className="whitespace-pre-wrap">{children}</p>;
}

export function ResumenDeLaConsulta({
  resumen,
  compacto = false,
  completa = false,
}: {
  resumen: ResumenDeLaAtencion;
  /**
   * LA ATENCIÓN COMPLETA, en solo lectura.
   *
   * Tres diferencias con el resumen, y las tres son el pedido de Miguel
   * del 10 de diciembre:
   *
   *   · el examen va **sistema por sistema**, con normal, anormal y no
   *     evaluado. El resumen agrupa —«Resto sin alteraciones (11)»—
   *     porque para leer la visita alcanza; para un respaldo clínico no:
   *     hay que poder decir qué se miró;
   *   · aparecen los **consentimientos firmados**, con quién firmó;
   *   · aparecen los **adjuntos**, los de la atención y los de sus
   *     estudios.
   *
   * Es el mismo componente y no una pantalla aparte a propósito: una
   * segunda forma de dibujar la misma consulta es una segunda forma de
   * equivocarse, y ya pasó con el formato de las fechas.
   */
  completa?: boolean;
  /**
   * La versión corta, para «la consulta anterior»: motivo, examen,
   * diagnósticos, plan y receta. Sin lo cobrado ni los signos sueltos.
   *
   * Por qué menos y no todo: al abrir una consulta nueva el médico
   * necesita saber **qué le pasaba y qué se le hizo**, no revisar la
   * cuenta de la visita pasada. Y cuando sí la necesita, «Ver todo» en
   * el panel la abre completa ahí mismo.
   */
  compacto?: boolean;
}) {
  // LA ZONA DE LA CLINICA, NO LA DEL NAVEGADOR. `formatFecha` es el
  // unico punto de formateo del frontend y pide la zona explicita; una
  // fecha de calendario como «2026-11-12» la formatea sin convertirla,
  // que es lo que evita mostrar el 11 en Costa Rica.
  const { zonaHoraria, user } = useAuth();
  const r = resumen;
  const c = r.cabecera;

  // CÓMO SE NOMBRA EL SISTEMA DE ORIGEN, Y QUÉ SE DICE DE LO QUE NO
  // TRAJO.
  //
  // Una consulta importada no tiene examen por sistemas, consentimientos
  // ni adjuntos porque **el sistema anterior no los exporta**, no porque
  // el médico de ese día no haya mirado al paciente. Escribir
  // «no evaluado» ahí es afirmar algo sobre una visita de 2021 que nadie
  // puede saber, y queda en el expediente como si se hubiera omitido el
  // examen.
  //
  // La demostración usa el genérico, igual que `MarcaDeOrigen`: ahí la
  // marca del sistema de origen no se muestra.
  const nombreDelOrigen =
    etiquetaDeOrigen(c.origenSistema, user?.esDemostracion) ?? "Del sistema anterior";
  const sinDatoDelSistema = c.importada;
  const noSeRegistro = `No se registró en ${nombreDelOrigen === "Digital Vet" ? "Digital Vet" : "el sistema anterior"}`;
  // LO QUE FALTA SE DICE UNA VEZ AL PIE, no sección por sección. Siete
  // títulos con «no se registró» debajo esconden las tres que sí tienen
  // algo; una línea al final contesta la pregunta sin ocupar la pantalla.
  const noTrajoElSistema = completa && sinDatoDelSistema
    ? [
        r.examen.sinExaminar ? "el examen por sistemas" : null,
        r.signos.length === 0 ? "los signos" : null,
        r.consentimientos.length === 0 ? "los consentimientos" : null,
        r.adjuntos.length === 0 ? "los adjuntos" : null,
      ].filter((x): x is string => x !== null)
    : [];

  if (r.vacia) {
    return (
      <p className="text-sm text-text-muted">
        Esta consulta quedó sin nada escrito: no tiene motivo, examen, diagnóstico, receta ni cargos.
      </p>
    );
  }

  return (
    <div>
      {/* LA CABECERA DICE DE QUÉ VISITA SE TRATA. En el panel de la
          consulta anterior es lo primero que hay que saber —cuándo fue y
          con quién—, y en la atención cerrada confirma que se está
          leyendo la que se cree. */}
      <div className="flex flex-wrap items-center gap-2 text-sm text-text-muted">
        <span className="font-semibold text-text-primary">
          {c.fecha ? formatearFechaCorta(c.fecha, zonaHoraria) : "sin fecha"}
        </span>
        {c.tipoConsulta && <span>· {c.tipoConsulta.replace(/_/g, " ")}</span>}
        {c.medico && <span>· {c.medico}</span>}
        {c.esEstancia && <Badge variant="info">Estancia</Badge>}
        {!c.cerrada && <Badge variant="warning">Sin firmar</Badge>}
        {/* IMPORTADA NO ES UN DEFECTO, ES UN DATO: esa consulta la
            escribió otra persona en otro sistema, y quien la lee tiene
            derecho a saber por qué no tiene examen por sistemas.
            CON EL NOMBRE DEL SISTEMA, no «el sistema anterior»: el
            médico de Medicavet sabe qué es Digital Vet y lo reconoce al
            instante. En la demostración vuelve al genérico, que es la
            misma regla de `MarcaDeOrigen`: ahí la marca del sistema de
            origen no se muestra. */}
        {c.importada && <Badge variant="neutral">{nombreDelOrigen}</Badge>}
      </div>

      <Seccion titulo="Motivo" hay={Boolean(r.motivo.consulta || r.motivo.anamnesis)}>
        {r.motivo.consulta && <Parrafo>{r.motivo.consulta}</Parrafo>}
        {r.motivo.anamnesis && (
          <Parrafo>
            <span className="text-text-muted">{r.motivo.anamnesis}</span>
          </Parrafo>
        )}
      </Seccion>

      {!compacto && (
        <Seccion titulo="Signos" hay={r.signos.length > 0}>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {r.signos.map((s) => (
              <li key={s.etiqueta}>
                <span className="text-text-muted">{s.etiqueta}</span>{" "}
                <span className="font-medium">{s.valor}</span>
              </li>
            ))}
          </ul>
        </Seccion>
      )}

      {/* EL EXAMEN FÍSICO EN TEXTO LIBRE, antes del sistema por sistema.
          Es lo que el médico escribió de corrido, y va primero porque
          es su lectura del paciente entero; lo de abajo es el detalle.
          Faltaba: el formulario lo guardaba y la vista no lo mostraba. */}
      <Seccion titulo="Examen físico" hay={Boolean(r.examenGeneral)}>
        <Parrafo>{r.examenGeneral}</Parrafo>
      </Seccion>

      {/* EL EXAMEN, EN EL ORDEN DE LECTURA: primero lo anormal. Lo
          decide `resumenDelExamen` en el backend, no esta lista. */}
      <Seccion titulo="Revisión por sistemas" hay={!r.examen.sinExaminar}>
        {r.examen.anormales.map((a) => (
          <p key={a.sistema}>
            <span className="font-semibold">{a.sistema}:</span>{" "}
            {a.hallazgo ?? "anormal, sin detallar"}
          </p>
        ))}
        {/* EN LA VISTA COMPLETA, UNO POR UNO.
            El resumen agrupa los normales en una línea, y para leer la
            visita alcanza. Para un respaldo clínico no: hay que poder
            decir qué sistema se miró y qué sistema no, sin contar. */}
        {completa ? (
          <ul className="mt-1 space-y-0.5">
            {r.examen.normales.map((s) => (
              <li key={s} className="flex justify-between gap-4">
                <span>{s}</span>
                <span className="text-success">normal</span>
              </li>
            ))}
            {r.examen.noEvaluados.map((s) => (
              <li key={s} className="flex justify-between gap-4 text-text-muted">
                <span>{s}</span>
                <span>{sinDatoDelSistema ? noSeRegistro : "no evaluado"}</span>
              </li>
            ))}
          </ul>
        ) : (
          <>
            {r.examen.normales.length > 0 && (
              <p className="text-text-muted">
                {r.examen.anormales.length > 0
                  ? `Resto sin alteraciones (${r.examen.normales.length}).`
                  : `Sin alteraciones en ${r.examen.normales.length === 1 ? "el sistema examinado" : `los ${r.examen.normales.length} sistemas examinados`}.`}
              </p>
            )}
            {r.examen.noEvaluados.length > 0 && (
              <p className="text-text-muted">
                {sinDatoDelSistema ? `${noSeRegistro}: ` : "Sin evaluar: "}
                {r.examen.noEvaluados.join(", ")}.
              </p>
            )}
          </>
        )}
      </Seccion>

      <Seccion titulo="Diagnósticos" hay={r.diagnosticos.length > 0}>
        <ul className="list-disc pl-5">
          {r.diagnosticos.map((d, i) => (
            <li key={i}>
              {d.descripcion}
              {d.tipo && <span className="text-text-muted"> ({d.tipo.replace(/_/g, " ")})</span>}
            </li>
          ))}
        </ul>
      </Seccion>

      <Seccion titulo="Evaluación" hay={Boolean(r.evolucion.evaluacion)}>
        <Parrafo>{r.evolucion.evaluacion}</Parrafo>
      </Seccion>

      <Seccion titulo="Plan" hay={Boolean(r.evolucion.plan)}>
        <Parrafo>{r.evolucion.plan}</Parrafo>
      </Seccion>

      <Seccion titulo="Indicaciones para la casa" hay={Boolean(r.evolucion.indicacionesCliente)}>
        <Parrafo>{r.evolucion.indicacionesCliente}</Parrafo>
      </Seccion>

      {!compacto && (
        <Seccion titulo="Nota del médico" hay={Boolean(r.evolucion.notaMedica)}>
          <Parrafo>{r.evolucion.notaMedica}</Parrafo>
        </Seccion>
      )}

      <Seccion titulo="Lo que se recetó" hay={r.receta.length > 0}>
        <ul className="space-y-1">
          {r.receta.map((l, i) => (
            <li key={i}>
              <span className="font-medium">{l.medicamento}</span>
              <span className="text-text-muted">
                {" "}
                {[l.dosis, l.frecuencia, l.duracion].filter(Boolean).join(" · ") ||
                  "sin pauta escrita"}
              </span>
            </li>
          ))}
        </ul>
      </Seccion>

      <Seccion titulo="Vacunas y desparasitaciones" hay={r.preventivos.length > 0}>
        <ul className="list-disc pl-5">
          {r.preventivos.map((p, i) => (
            <li key={i}>
              {p.tipo.replace(/_/g, " ")}
              {p.detalle ? ` — ${p.detalle}` : ""}
              {p.proxima && <span className="text-text-muted"> · próxima {p.proxima}</span>}
            </li>
          ))}
        </ul>
      </Seccion>

      <Seccion titulo="Estudios" hay={r.estudios.length > 0}>
        <ul className="list-disc pl-5">
          {r.estudios.map((e, i) => (
            <li key={i}>
              {e.tipo}
              {e.laboratorio ? ` (${e.laboratorio})` : ""}
              <span className="text-text-muted"> — {e.estado.replace(/_/g, " ")}</span>
            </li>
          ))}
        </ul>
      </Seccion>

      <Seccion titulo="Control" hay={Boolean(r.control.fecha)}>
        <p>
          {/* CON EL FORMATO DEL SISTEMA. Antes se imprimía el valor
              crudo, y cuando el backend mandaba un `Date` la pantalla
              mostraba «Thu Dec 17 2026 00:00:00 GMT+0000».
              `formatearFechaCorta` ya sabe que una fecha sin hora no se
              convierte de zona: lo aprendió con un lote que vencía el
              26 y se mostraba venciendo el 25. */}
          {r.control.fecha ? formatearFechaCorta(r.control.fecha, zonaHoraria) : ""}
          {r.control.motivo ? ` — ${r.control.motivo}` : ""}
        </p>
      </Seccion>

      {/* EL MONTO SE FORMATEA CON EL DE CAJA (`ventasApi`), que es de
          donde sale la cuenta de la atencion. NO con uno nuevo: el
          frontend ya tiene TRES `formatearMonto` y uno de ellos
          —el de facturacion electronica— escribe «CRC 1 250,00» donde
          los otros dos escriben «₡1 250,00». Queda anotado en la
          bitacora del 9 de diciembre; agregar un cuarto habria sido
          empeorarlo. */}
      {!compacto && (
        <Seccion titulo="Lo atendido" hay={r.cobrado.items.length > 0}>
          <ul className="space-y-0.5">
            {r.cobrado.items.map((i, n) => (
              <li key={n} className="flex justify-between gap-4">
                <span>
                  {i.cantidad} × {i.descripcion}
                </span>
                <span className="tabular-nums text-text-muted">{formatearMonto(i.total)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-1 flex justify-between gap-4 border-t border-black/10 pt-1 font-semibold">
            <span>Total{r.cobrado.cuentaNumero ? ` · cuenta #${r.cobrado.cuentaNumero}` : ""}</span>
            <span className="tabular-nums">{formatearMonto(r.cobrado.total)}</span>
          </p>
        </Seccion>
      )}

      {/* LOS CONSENTIMIENTOS, solo en la vista completa: es lo primero
          que alguien busca cuando hay un problema —quién autorizó— y en
          el resumen de lectura diaria sería ruido. */}
      {completa && (
        <Seccion titulo="Consentimientos firmados" hay={r.consentimientos.length > 0}>
          <ul className="space-y-1">
            {r.consentimientos.map((co) => (
              <li key={co.id}>
                <span className="font-medium">{co.titulo}</span>
                <span className="text-text-muted">
                  {" "}
                  · firmado por {co.firmante}
                  {co.firmanteIdentificacion ? ` (${co.firmanteIdentificacion})` : ""} ·{" "}
                  {formatearFecha(co.firmadoEn, zonaHoraria, {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                  {co.testigo ? ` · testigo ${co.testigo}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </Seccion>
      )}

      {/* LOS ADJUNTOS. Se listan, no se incrustan: una radiografía
          dentro de este bloque lo volvería ilegible, y el enlace la
          abre con la sesión puesta. */}
      {completa && (
        <Seccion titulo="Adjuntos" hay={r.adjuntos.length > 0}>
          <ul className="space-y-0.5">
            {r.adjuntos.map((ad) => (
              <li key={ad.id} className="flex items-baseline gap-2">
                <span className="text-text-muted">{ad.esImagen ? "imagen" : "archivo"}</span>
                <span className="font-medium">{ad.nombre}</span>
                {ad.descripcion && <span className="text-text-muted">· {ad.descripcion}</span>}
                {ad.origen === "laboratorio" && (
                  <span className="text-text-muted">· del estudio</span>
                )}
              </li>
            ))}
          </ul>
        </Seccion>
      )}

      {/* LO QUE EL SISTEMA ANTERIOR NO TRAJO, dicho una sola vez.
          Sin esto, quien abre una consulta de 2021 en la vista completa
          no sabe si el examen falta porque no se hizo o porque no vino
          en la importación, y son dos cosas muy distintas en un
          expediente. */}
      {noTrajoElSistema.length > 0 && (
        <p className="mt-4 border-t border-black/10 pt-2 text-xs text-text-muted">
          {noSeRegistro} {noTrajoElSistema.join(", ").replace(/, ([^,]*)$/, " ni $1")}: el sistema
          anterior no los exporta. No quiere decir que no se hayan hecho.
        </p>
      )}

      {/* LAS ADENDAS VAN AL FINAL Y CON SU MOTIVO. Una adenda es lo que
          se agregó DESPUÉS de firmar; mezclarla con el cuerpo de la
          consulta borraría justamente ese dato. */}
      <Seccion titulo="Adendas" hay={r.adendas.length > 0}>
        <ul className="space-y-2">
          {r.adendas.map((a) => (
            <li key={a.id} className="rounded-lg bg-black/5 px-3 py-2">
              <p className="text-xs text-text-muted">
                {a.motivo} · {a.autor_nombre ?? "sin autor"} ·{" "}
                {formatearFecha(a.creado_en, zonaHoraria, {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </p>
              <Parrafo>{a.texto}</Parrafo>
            </li>
          ))}
        </ul>
      </Seccion>
    </div>
  );
}
