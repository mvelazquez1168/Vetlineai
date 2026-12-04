import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { CarnePublico as Datos, apiCliente } from "../apiCliente";
import { IconoCheck, conMayuscula, descripcionDe, fechaCorta } from "../componentes";

// ---------------------------------------------------------------------
// LA PÁGINA DEL QR — SIN SESIÓN Y SIN DATOS DE CONTACTO.
//
// La abre quien escanea el carné: una guardería, un hotel de mascotas,
// un criadero. No tiene cuenta y no la va a tener.
//
// QUÉ MUESTRA Y QUÉ NO. Solo lo que el backend devuelve, que es el
// contenido GUARDADO el día que se emitió el carné —no una consulta
// nueva al expediente—: el nombre de la clínica, la mascota, el nombre
// del responsable y la tabla. Ni correo, ni teléfono, ni dirección, ni
// cédula, ni ningún identificador interno. Eso se garantiza en el
// servidor (ver `appCliente/carne.ts`), no acá: una pantalla que elige
// qué esconder es una pantalla que algún día va a mostrar de más.
//
// VIVE FUERA DE `/c/<clínica>`. Su ruta es `/carne/<token>` y no lleva
// el slug: quien escanea no sabe de qué clínica es, y el token ya lo
// dice. Poner el slug en la URL habría sido un dato más en un enlace que
// se comparte por WhatsApp.
// ---------------------------------------------------------------------

/** Las mismas proporciones que la tabla de la app: ver `Carne.tsx`. */
const COLUMNAS_DEL_CARNE = "1.4fr 1fr 1fr";

export function CarnePublico() {
  const { token = "" } = useParams();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [fallo, setFallo] = useState(false);

  useEffect(() => {
    let vivo = true;
    apiCliente
      .carnePublico(token)
      .then((d) => {
        if (vivo) setDatos(d);
      })
      .catch(() => {
        if (vivo) setFallo(true);
      });
    return () => {
      vivo = false;
    };
  }, [token]);

  if (fallo) {
    return (
      <Marco>
        <p className="m-0 text-[15px] leading-relaxed">
          No se pudo verificar el carné. Revise su conexión e intente de nuevo.
        </p>
      </Marco>
    );
  }

  if (!datos) {
    return (
      <Marco>
        <p className="m-0 text-[15px] text-text-muted">Verificando…</p>
      </Marco>
    );
  }

  if (!datos.valido) {
    return (
      <Marco>
        <h1 className="m-0 text-[20px] font-bold">Este carné no es válido</h1>
        {/* NO SE DISTINGUE «no existe» de «fue revocado», y es
            deliberado: decir «existía y lo revocaron» confirmaría que
            ese animal es paciente de esa clínica, que es justo lo que no
            tiene que poder averiguar quien prueba enlaces. */}
        <p className="m-0 text-[15px] leading-relaxed text-text-tenue-fuerte">
          El enlace no corresponde a ningún carné vigente. Puede estar vencido, puede haber sido
          dado de baja por la clínica, o el código puede estar mal escrito. Pídale a la persona que
          se lo compartió un carné nuevo.
        </p>
      </Marco>
    );
  }

  return (
    <Marco>
      <div className="flex items-center gap-2.5">
        <span
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
          style={{
            background: "rgb(var(--estado-ok-fondo))",
            color: "rgb(var(--estado-ok-texto))",
          }}
        >
          <IconoCheck tamano={16} />
        </span>
        <div className="flex flex-col">
          <span className="text-[16px] font-bold">Carné verificado</span>
          <span className="text-[13px] text-text-muted">
            Emitido por {datos.clinica.nombre} el {fechaCorta(datos.emitidoEn)}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-0.5">
        <span className="text-[22px] font-bold">{datos.paciente.nombre}</span>
        <span className="text-[13px] text-text-muted">
          {descripcionDe([
            datos.paciente.especie,
            datos.paciente.raza,
            conMayuscula(datos.paciente.sexo),
          ])}
        </span>
        <span className="text-[13px] text-text-muted">
          Responsable: {datos.responsable.nombre}
        </span>
      </div>

      <div
        className="flex flex-col rounded-[14px] border"
        style={{ borderColor: "rgb(var(--color-borde))" }}
      >
        <div
          className="grid border-b px-3 py-2.5 text-[11px] font-bold tracking-wide text-text-muted"
          style={{
            borderColor: "rgb(var(--color-borde))",
            gridTemplateColumns: COLUMNAS_DEL_CARNE,
          }}
        >
          <span>VACUNA</span>
          <span>APLICADA</span>
          <span>PRÓXIMA</span>
        </div>
        {datos.dosis.map((d, i) => (
          <div
            key={`${d.etiqueta}-${d.aplicada}`}
            className={`grid px-3 py-[11px] text-[13px] ${
              i < datos.dosis.length - 1 ? "border-b" : ""
            }`}
            style={{
              borderColor: "rgb(var(--color-borde))",
              gridTemplateColumns: COLUMNAS_DEL_CARNE,
            }}
          >
            <span className="break-words pr-2 font-semibold">
              {d.etiqueta}
              {d.historico && (
                <span className="block text-[11px] font-normal text-text-muted">
                  declarada por el responsable
                </span>
              )}
            </span>
            <span>{fechaCorta(d.aplicada)}</span>
            <span>{fechaCorta(d.proxima)}</span>
          </div>
        ))}
      </div>

      <p className="m-0 text-[12px] leading-relaxed text-text-muted">
        Esta página muestra el carné tal como lo emitió la clínica, sin datos de contacto del
        responsable. Las aplicaciones marcadas como declaradas por el responsable no las aplicó esta
        clínica.
      </p>
    </Marco>
  );
}

function Marco({ children }: { children: React.ReactNode }) {
  return (
    <div className="col-telefono tope-seguro flex min-h-[100dvh] flex-col gap-4 px-5 pb-8">
      <div className="flex flex-col gap-4 rounded-[22px] bg-surface p-5">{children}</div>
    </div>
  );
}
