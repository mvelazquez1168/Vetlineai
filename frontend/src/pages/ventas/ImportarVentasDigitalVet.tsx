import { useEffect, useRef, useState } from "react";
import { Button, Card, CardDescription, CardTitle, PageHeader, useToast } from "../../components/ui";
import { VistaPrevia, ImportacionDelHistorial, ventasDiariasApi } from "../../lib/ventasDiariasApi";
import { useDialogos } from "../../hooks/useDialogos";

// ---------------------------------------------------------------------
// IMPORTAR LAS VENTAS DEL DÍA DESDE DIGITAL VET — prompt 22.
//
// ---------------------------------------------------------------------
// POR QUÉ HAY UNA VISTA PREVIA Y NO UN BOTÓN DE «SUBIR»
// ---------------------------------------------------------------------
//
// Porque el archivo que Digital Vet exporta NO es necesariamente el que
// la persona pidió: exporta el resultado del último «Generar», no lo
// que está en pantalla. Alguien que cambia las fechas y aprieta
// exportar sin volver a generar se lleva el rango anterior.
//
// La vista previa muestra el rango REAL del archivo —calculado de sus
// filas, no preguntado— y el total. Si dice «del 1 al 30 de noviembre»
// cuando uno quería el 2 de diciembre, se ve antes de aplicar.
// ---------------------------------------------------------------------

export function ImportarVentasDigitalVet() {
  const toast = useToast();
  const { pedirTexto, dialogos } = useDialogos();
  const entrada = useRef<HTMLInputElement>(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState<VistaPrevia | null>(null);
  const [trabajando, setTrabajando] = useState(false);
  const [historial, setHistorial] = useState<ImportacionDelHistorial[]>([]);
  const [faltantes, setFaltantes] = useState<string[]>([]);

  const recargar = () => {
    ventasDiariasApi
      .historial()
      .then((r) => {
        setHistorial(r.importaciones);
        setFaltantes(r.diasSinImportar);
      })
      .catch(() => undefined);
  };

  useEffect(recargar, []);

  const elegir = async (f: File | null) => {
    setArchivo(f);
    setPrevia(null);
    if (!f) return;
    setTrabajando(true);
    try {
      setPrevia(await ventasDiariasApi.previsualizar(f));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo leer el archivo.");
    } finally {
      setTrabajando(false);
    }
  };

  const aplicar = async () => {
    if (!archivo) return;
    setTrabajando(true);
    try {
      const r = await ventasDiariasApi.aplicar(archivo);
      toast.exito(
        `Importado: ${r.documentosCreados} documento(s)` +
          (r.documentosAnulados > 0 ? `, ${r.documentosAnulados} anulado(s)` : "") +
          (r.ligadosAUnaAtencion > 0
            ? `, ${r.ligadosAUnaAtencion} ligado(s) a una atención del día`
            : "")
      );
      setArchivo(null);
      setPrevia(null);
      if (entrada.current) entrada.current.value = "";
      recargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo importar.");
    } finally {
      setTrabajando(false);
    }
  };

  const deshacer = async (i: ImportacionDelHistorial) => {
    // EL MOTIVO ES OBLIGATORIO y el diálogo no deja confirmar sin él,
    // cosa que `prompt()` no sabía hacer: ahí se aceptaba la cadena vacía
    // y el `if` de abajo la descartaba EN SILENCIO —quien apretaba
    // «Aceptar» con el campo vacío no se enteraba de por qué no pasó
    // nada—.
    const motivo = await pedirTexto({
      titulo: `Deshacer la importación de ${i.archivo}`,
      detalle:
        "Se borran las ventas que esta subida creó. El motivo queda en el historial, así que " +
        "tiene que decir algo: al menos cinco caracteres.",
      etiquetaCampo: "¿Por qué se deshace?",
      marcador: "El archivo tenía los días cambiados",
      obligatorio: true,
      etiquetaConfirmar: "Deshacer la importación",
      peligro: true,
    });
    if (!motivo || motivo.trim().length < 5) return;
    try {
      const r = await ventasDiariasApi.deshacer(i.id, motivo.trim());
      toast.exito(`Deshecha: se borraron ${r.borradas} venta(s).`);
      recargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo deshacer.");
    }
  };

  const plata = (n: number) => `₡${Math.round(n).toLocaleString("es-CR")}`;

  return (
    <div>
      <PageHeader
        titulo="Importar ventas de Digital Vet"
        subtitulo="Mientras la caja siga en el otro sistema, las ventas del día entran acá."
        icono="caja"
        modulo="ventas"
      />

      {faltantes.length > 0 && (
        <div className="mb-4 rounded-lg bg-warning/10 p-4">
          <p className="text-sm font-semibold text-text-primary">
            {faltantes.length === 1
              ? "Falta importar un día."
              : `Faltan importar ${faltantes.length} días.`}
          </p>
          <p className="mt-1 text-sm text-text-secondary">
            {faltantes.slice(0, 8).join(" · ")}
            {faltantes.length > 8 ? " …" : ""}
          </p>
          <p className="mt-2 text-xs text-text-muted">
            Solo se cuentan los días hábiles anteriores a hoy: el día de hoy todavía no terminó.
          </p>
        </div>
      )}

      <Card>
        <CardTitle>Subir el archivo del día</CardTitle>
        <CardDescription>
          En Digital Vet: reporte <strong>Ventas detallado con precio costo</strong>, elija el día
          o el rango, apriete <strong>Generar</strong> y después exportar. El orden importa: Digital
          Vet exporta lo último que generó, no lo que está en pantalla.
        </CardDescription>
        <div className="mt-4">
          <input
            ref={entrada}
            type="file"
            accept=".xls,.xlsx,.htm,.html"
            onChange={(e) => void elegir(e.target.files?.[0] ?? null)}
            className="text-sm"
            data-sin-guardar="no"
          />
        </div>
      </Card>

      {trabajando && !previa && <p className="mt-4 text-sm text-text-muted">Leyendo el archivo…</p>}

      {previa && (
        <Card className="mt-4">
          <CardTitle>Lo que trae el archivo</CardTitle>
          {previa.problemas.map((p) => (
            <p key={p} className="mt-2 rounded-lg bg-warning/10 p-3 text-sm text-text-primary">
              {p}
            </p>
          ))}
          {previa.lineas > 0 && (
            <>
              <p className="mt-3 text-sm text-text-secondary">
                Del <strong>{previa.desde}</strong> al <strong>{previa.hasta}</strong> —{" "}
                {previa.lineas} líneas.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Dato n={previa.documentosNuevos} que="documentos nuevos" />
                <Dato n={previa.documentosRepetidos} que="ya estaban" />
                <Dato n={previa.clientesLigados} que="con cliente" />
                <Dato n={previa.clientesSinLigar} que="sin cliente" alerta={previa.clientesSinLigar > 0} />
              </div>
              <p className="mt-3 text-sm text-text-secondary">
                Total del archivo: <strong>{plata(previa.totalArchivo)}</strong>
                {previa.notasDeCredito > 0 && ` · ${previa.notasDeCredito} nota(s) de crédito`}
              </p>

              {previa.sinLigar.length > 0 && (
                <div className="mt-4">
                  <p className="text-sm font-semibold text-text-primary">
                    Estos clientes no se pudieron ligar
                  </p>
                  <p className="mt-1 text-xs text-text-muted">
                    La venta se importa igual, con el nombre tal como viene. Para ligarla hay que
                    crear el cliente o corregir su nombre, y volver a subir el archivo.
                  </p>
                  <ul className="mt-2 space-y-1">
                    {previa.sinLigar.slice(0, 12).map((c) => (
                      <li key={c.nombre} className="text-sm text-text-secondary">
                        {c.nombre} — {c.documentos} documento(s), {plata(c.total)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="mt-4">
                <Button onClick={aplicar} disabled={trabajando || previa.documentosNuevos === 0}>
                  {trabajando ? "Importando…" : `Importar ${previa.documentosNuevos} documento(s)`}
                </Button>
              </div>
            </>
          )}
        </Card>
      )}

      <Card className="mt-4">
        <CardTitle>Lo que se importó antes</CardTitle>
        {historial.length === 0 ? (
          <p className="mt-2 text-sm text-text-muted">Todavía no se importó ningún día.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {historial.map((i) => (
              <li
                key={i.id}
                className={[
                  "rounded-lg border border-black/5 p-3",
                  i.estado === "deshecha" ? "opacity-60" : "",
                ].join(" ")}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-text-primary">
                      {i.desde === i.hasta ? i.desde : `${i.desde} al ${i.hasta}`}
                      {i.estado === "deshecha" && " · DESHECHA"}
                    </p>
                    <p className="mt-1 text-xs text-text-muted">
                      {i.archivo} · {i.documentosNuevos} documento(s) · {plata(i.totalImportado)}
                      {i.totalImportado !== i.totalArchivo && (
                        <span className="text-warning">
                          {" "}
                          · el archivo decía {plata(i.totalArchivo)}
                        </span>
                      )}
                    </p>
                    <p className="mt-1 text-xs text-text-muted">
                      {i.subidaPor ?? "alguien"} · {i.subidaEn.slice(0, 16).replace("T", " ")}
                    </p>
                  </div>
                  {i.estado === "aplicada" && (
                    <Button variant="ghost" onClick={() => void deshacer(i)}>
                      Deshacer
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {dialogos}
    </div>
  );
}

function Dato({ n, que, alerta }: { n: number; que: string; alerta?: boolean }) {
  return (
    <div
      className={[
        "rounded-lg border border-black/5 p-3 text-center",
        alerta ? "bg-warning/10" : "bg-background",
      ].join(" ")}
    >
      <p className="text-2xl font-bold text-text-primary">{n}</p>
      <p className="text-xs text-text-muted">{que}</p>
    </div>
  );
}
