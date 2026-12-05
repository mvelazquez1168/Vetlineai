import { useEffect, useState } from "react";
import { AppClienteReservas } from "./AppClienteReservas";
import { AppClienteBanners } from "./AppClienteBanners";
import { AppClienteRetos } from "./AppClienteRetos";
import { AppClientePatrocinios } from "./AppClientePatrocinios";
import { AppClienteAsistente } from "./AppClienteAsistente";
import { useCambiosSinGuardar } from "../../hooks/useCambiosSinGuardar";
import { useFormularioSucio } from "../../hooks/useFormularioSucio";
import {
  Badge,
  Button,
  Input,
  LoadingState,
  PageHeader,
  useToast,
} from "../../components/ui";
import {
  ConfiguracionAppCliente,
  VersionDeTerminos,
  appClienteApi,
} from "../../lib/clinicaApi";
import { formatearFechaCorta } from "../../lib/formatFecha";
import { useAuth } from "../../hooks/useAuth";
import { copiarAlPortapapeles } from "../../lib/portapapeles";

// ---------------------------------------------------------------------
// CRM › APP DEL CLIENTE — fase 1, punto 3.
//
// Dos cosas: la dirección de la app de esta clínica, para compartirla, y
// los términos y la política de privacidad que sus clientes aceptan.
//
// LOS TEXTOS LOS REDACTA LA CLÍNICA. Nosotros ponemos un texto base
// editable —que incluye el aviso «Esta app no atiende emergencias» con
// el teléfono de su configuración— y la maquinaria de versiones. La
// clínica es la responsable de los datos de sus clientes; el texto que
// lo dice tiene que ser suyo.
//
// GUARDAR Y PUBLICAR SON DOS COSAS. Redactar un texto legal lleva
// varias vueltas, y cada guardado no puede hacer que 400 clientes vean
// una pantalla de aceptación. Mientras la versión está en borrador se
// sobrescribe; al publicarla, la siguiente empieza numerada aparte.
// ---------------------------------------------------------------------

/** Hoy en `YYYY-MM-DD`, para el valor inicial de la vigencia. */
function hoy(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

export function AppCliente() {
  // NUNCA SE PIERDEN DATOS AL SALIR (guía §4.7). Acá importa más que en
  // la mayoría de las pantallas: lo que se escribe es una política de
  // privacidad de dos mil palabras, y perderla por tocar otra opción
  // del menú sería perder una tarde.
  const { ref: refSucio, hayCambios } = useFormularioSucio();
  const { dialogo: dialogoSalida } = useCambiosSinGuardar({ hayCambios });
  const toast = useToast();
  // La zona de la clínica: una fecha de calendario sin zona se corre un
  // día al formatearla, y `formatFecha.ts` existe justamente para eso.
  const { zonaHoraria } = useAuth();
  const [config, setConfig] = useState<ConfiguracionAppCliente | null>(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [resumen, setResumen] = useState("");
  const [terminos, setTerminos] = useState("");
  const [privacidad, setPrivacidad] = useState("");
  const [vigenteDesde, setVigenteDesde] = useState(hoy());

  async function cargar() {
    setCargando(true);
    try {
      const c = await appClienteApi.configuracion();
      setConfig(c);
      // SE EDITA EL ÚLTIMO BORRADOR si lo hay; si no, se parte de la
      // última versión publicada; y si tampoco hay, del texto base.
      // Nunca de una hoja en blanco: nadie redacta una política de
      // privacidad desde cero en un campo de texto.
      const ultima = c.versiones[0];
      const base = ultima ?? c.textoBase;
      setResumen(base.resumen);
      setTerminos(base.terminos);
      setPrivacidad(base.privacidad);
      setVigenteDesde(ultima && !ultima.publicado ? ultima.vigenteDesde : hoy());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo cargar la configuración.");
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    void cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function guardar(publicar: boolean) {
    setGuardando(true);
    try {
      const r = await appClienteApi.guardarTerminos({
        resumen,
        terminos,
        privacidad,
        vigenteDesde,
        publicar,
      });
      toast.exito(
        publicar
          ? `Versión ${r.version} publicada. Sus clientes la van a aceptar al entrar a la app.`
          : `Versión ${r.version} guardada como borrador. Todavía no la ve nadie.`
      );
      await cargar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudieron guardar los términos.");
    } finally {
      setGuardando(false);
    }
  }

  if (cargando) return <LoadingState forma="tabla" />;
  if (!config) return null;

  const vigente = config.versiones.find((v) => v.publicado);
  const borrador = config.versiones[0]?.publicado === false ? config.versiones[0] : null;

  return (
    <div className="space-y-6" ref={refSucio}>
      {dialogoSalida}
      <PageHeader
        titulo="App del cliente"
        subtitulo="La dirección de su app, lo que sus clientes pueden pedir y los términos que aceptan al entrar."
      />

      {/* LAS RESERVAS VAN ARRIBA DE LOS TÉRMINOS porque la bandeja de
          solicitudes es lo único de esta pantalla que hay que mirar
          todos los días. Los términos se escriben una vez. */}
      <AppClienteReservas />

      {/* LOS BANNERS (prompt 17). Van después de las reservas y antes
          de los términos: publicar una promoción es algo que se hace
          seguido, y los términos se escriben una vez. */}
      <AppClienteBanners />

      <AppClienteRetos />

      {/* LOS PATROCINIOS (fase 4, punto 4b). Van junto a los retos: un
          patrocinio existe para los premios de un reto. */}
      <AppClientePatrocinios />

      {/* EL ASISTENTE (fase 4, punto 4). */}
      <AppClienteAsistente />

      {/* LA DIRECCIÓN. Es lo primero que la clínica necesita —para
          pegarla en su Instagram o imprimirla en el mostrador— y no hay
          ningún otro lugar donde se pueda ver. */}
      <div className="rounded-2xl border border-black/5 bg-surface p-6">
        <h2 className="text-lg font-bold text-primary">La dirección de su app</h2>
        <p className="mt-1 text-sm text-text-muted">
          Compártala con sus clientes. Entran con el correo que tienen registrado acá y un código
          de 6 dígitos: no hay contraseña que recordar ni cuenta que crear.
        </p>
        {config.direccion ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <code className="rounded-lg bg-background px-4 py-2.5 text-sm font-semibold">
              {config.direccion}
            </code>
            <Button
              variant="secondary"
              onClick={async () => {
                if (await copiarAlPortapapeles(config.direccion!)) {
                  toast.exito("Dirección copiada.");
                } else {
                  toast.error("No se pudo copiar. Selecciónela y cópiela a mano.");
                }
              }}
            >
              Copiar
            </Button>
          </div>
        ) : (
          <p className="mt-4 text-sm text-warning">
            Esta clínica todavía no tiene dirección de app. Contacte a soporte.
          </p>
        )}
      </div>

      {/* LAS VERSIONES PUBLICADAS. */}
      {config.versiones.length > 0 && (
        <div className="rounded-2xl border border-black/5 bg-surface p-6">
          <h2 className="text-lg font-bold text-primary">Versiones</h2>
          <table className="mt-4 w-full text-left text-sm">
            <thead className="text-xs uppercase text-text-muted">
              <tr>
                <th className="pb-2">Versión</th>
                <th className="pb-2">Vigente desde</th>
                <th className="pb-2">Estado</th>
                <th className="pb-2">La aceptaron</th>
              </tr>
            </thead>
            <tbody>
              {config.versiones.map((v: VersionDeTerminos) => (
                <tr key={v.id} className="border-t border-black/5">
                  <td className="py-2 font-semibold">{v.version}</td>
                  <td className="py-2">{formatearFechaCorta(v.vigenteDesde, zonaHoraria)}</td>
                  <td className="py-2">
                    {v.publicado ? (
                      <Badge variant="success">Publicada</Badge>
                    ) : (
                      <Badge variant="neutral">Borrador</Badge>
                    )}
                  </td>
                  <td className="py-2">
                    {v.publicado ? `${v.aceptaciones} ${v.aceptaciones === 1 ? "cliente" : "clientes"}` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* EL EDITOR. */}
      <div className="rounded-2xl border border-black/5 bg-surface p-6">
        <h2 className="text-lg font-bold text-primary">
          {borrador
            ? `Borrador de la versión ${borrador.version}`
            : vigente
              ? `Nueva versión (la ${vigente.version + 1})`
              : "Primera versión"}
        </h2>
        <p className="mt-1 text-sm text-text-muted">
          Al publicar una versión nueva, sus clientes la ven y la aceptan la próxima vez que entren
          a la app. Lo que ya aceptaron queda registrado con su número de versión y su fecha.
        </p>

        <div className="mt-5 space-y-5">
          <div>
            <label className="text-sm font-semibold text-text-primary" htmlFor="resumen">
              Resumen (una línea por punto)
            </label>
            <p className="mb-2 mt-1 text-xs text-text-muted">
              Es lo que el cliente lee en la pantalla, antes de los textos completos. Tiene que
              incluir el aviso «Esta app no atiende emergencias»: es lo único que impide que alguien
              espere una urgencia por acá.
            </p>
            <textarea
              id="resumen"
              value={resumen}
              onChange={(e) => setResumen(e.target.value)}
              rows={6}
              className="w-full rounded-lg border border-black/10 bg-background/60 px-4 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="text-sm font-semibold text-text-primary" htmlFor="terminos">
              Términos de uso
            </label>
            <textarea
              id="terminos"
              value={terminos}
              onChange={(e) => setTerminos(e.target.value)}
              rows={14}
              className="mt-2 w-full rounded-lg border border-black/10 bg-background/60 px-4 py-2.5 font-mono text-xs"
            />
          </div>

          <div>
            <label className="text-sm font-semibold text-text-primary" htmlFor="privacidad">
              Política de privacidad
            </label>
            <textarea
              id="privacidad"
              value={privacidad}
              onChange={(e) => setPrivacidad(e.target.value)}
              rows={14}
              className="mt-2 w-full rounded-lg border border-black/10 bg-background/60 px-4 py-2.5 font-mono text-xs"
            />
          </div>

          <Input
            label="Vigente desde"
            type="date"
            value={vigenteDesde}
            onChange={(e) => setVigenteDesde(e.target.value)}
            className="max-w-[220px]"
          />

          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" disabled={guardando} onClick={() => void guardar(false)}>
              Guardar borrador
            </Button>
            <Button disabled={guardando} onClick={() => void guardar(true)}>
              Publicar
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
