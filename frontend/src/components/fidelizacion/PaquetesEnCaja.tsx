import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Card, CardDescription, CardTitle, Input, Select, useToast } from "../ui";
import {
  BeneficioPendiente,
  PaqueteDelCliente,
  Plantilla,
  paquetesApi,
  referidosApi,
} from "../../lib/fidelizacionApi";
import { workspaceApi } from "../../lib/workspaceApi";

// ---------------------------------------------------------------------
// LOS PAQUETES EN LA CAJA — prompt 15b, §A2, §A3 y §A4.
//
// Tres cosas, y las tres pasan en el mostrador con el cliente delante:
//
//   1. VER qué paquetes vigentes tiene el cliente al abrir su cuenta.
//      Sin esto, el cajero le cobra un baño que el cliente ya pagó.
//   2. USAR el paquete: si una línea de la cuenta está cubierta, el
//      botón la baja a ₡0 y descuenta la sesión. Va POR LÍNEA y no
//      automático al agregar: quien atiende tiene que poder decidir
//      —el cliente puede preferir pagar esta vez aparte y guardarse la
//      sesión—, y una línea que se pone en cero sola es la clase de
//      cosa que nadie nota hasta que cuadra mal la caja.
//   3. VENDER un paquete como una línea más de la cuenta.
//
// LO QUE NO HACE, A PROPÓSITO: no cobra. El paquete entra como cargo y
// la caja lo cobra con su flujo normal —medios de pago, vuelto,
// comprobante—. Un segundo camino de cobro para los paquetes sería un
// segundo lugar donde se puede equivocar el arqueo.
//
// SI LA CUENTA NO TIENE CLIENTE no se puede hacer nada de esto, y el
// panel lo dice en vez de desaparecer: un paquete es de un cliente, y
// una venta de mostrador sin cliente no tiene de dónde sacarlo.
// ---------------------------------------------------------------------

const colones = (n: number) =>
  new Intl.NumberFormat("es-CR", {
    style: "currency",
    currency: "CRC",
    maximumFractionDigits: 0,
  }).format(n);

export interface CargoParaPaquete {
  id: string;
  descripcion: string;
  precio_unitario: string;
  cantidad: string;
  servicio_id?: string | null;
  presentacion_id?: string | null;
  paciente_id?: string | null;
  /** Hace falta para saber si la línea todavía cuesta algo (§5). */
  descuento?: string | null;
}

interface CoberturaDeCargo {
  cargoId: string;
  valorReferencia: number;
  paqueteId: string;
  paqueteNombre: string;
  componenteId: string;
  componenteEtiqueta: string;
  disponible: number;
  venceEn: string;
  bloqueo: string | null;
  autorizable: boolean;
}

export function PaquetesEnCaja({
  propietarioId,
  cuentaId,
  cargos,
  onCambio,
  plantillaSugerida,
}: {
  propietarioId: string | null;
  cuentaId: string | null;
  cargos: CargoParaPaquete[];
  onCambio: () => void;
  /**
   * El paquete que el buscador de la caja eligió (ajustes del
   * 2026-11-30, §6).
   *
   * El buscador único de la caja encuentra productos, servicios y
   * paquetes, pero un paquete NO se puede agregar desde ahí: necesita
   * la mascota y pasa por sus restricciones. Así que el buscador lo
   * preselecciona acá, que es donde eso ya está resuelto, en vez de
   * duplicar la venta de paquetes en la pantalla de cobro.
   */
  plantillaSugerida?: string | null;
}) {
  const toast = useToast();
  const [paquetes, setPaquetes] = useState<PaqueteDelCliente[]>([]);
  const [beneficios, setBeneficios] = useState<BeneficioPendiente[]>([]);
  const [coberturas, setCoberturas] = useState<CoberturaDeCargo[]>([]);
  const [plantillas, setPlantillas] = useState<Plantilla[]>([]);
  const [vendiendo, setVendiendo] = useState(false);
  const [plantillaId, setPlantillaId] = useState("");
  const [pacienteId, setPacienteId] = useState("");
  const [restricciones, setRestricciones] = useState<string[]>([]);
  const [autorizando, setAutorizando] = useState<CoberturaDeCargo | null>(null);
  // QUE LINEA PARA QUE BENEFICIO (§5). Un objeto y no un solo id: puede
  // haber dos beneficios pendientes y cada uno va a una linea distinta.
  const [lineaDelBeneficio, setLineaDelBeneficio] = useState<Record<string, string>>({});
  const [aplicando, setAplicando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");
  // LAS MASCOTAS DEL CLIENTE se piden acá y no se reciben por prop: la
  // pantalla de caja no las necesita para nada más, y pedirlas desde
  // afuera obligaría a cada pantalla que use este panel a saber de
  // dónde salen.
  const [mascotas, setMascotas] = useState<Array<{ id: string; nombre: string }>>([]);

  useEffect(() => {
    if (plantillaSugerida) setPlantillaId(plantillaSugerida);
  }, [plantillaSugerida]);

  useEffect(() => {
    if (!propietarioId) {
      setMascotas([]);
      return;
    }
    workspaceApi
      .listarPacientesDePropietario(propietarioId)
      .then((r) => setMascotas(r.pacientes.map((p) => ({ id: p.id, nombre: p.nombre }))))
      .catch(() => setMascotas([]));
  }, [propietarioId]);

  const cargar = useCallback(() => {
    if (!propietarioId) {
      setPaquetes([]);
      setBeneficios([]);
      setCoberturas([]);
      return;
    }
    paquetesApi
      .delCliente(propietarioId)
      .then((r) => {
        setPaquetes(r.paquetes.filter((p) => p.estado === "vigente"));
        setBeneficios(r.beneficios);
      })
      .catch(() => {
        // Un error acá no puede trabar la caja: el cobro tiene que poder
        // seguir sin los paquetes.
        setPaquetes([]);
        setBeneficios([]);
      });
  }, [propietarioId]);

  useEffect(cargar, [cargar]);

  // LA COBERTURA, línea por línea. Solo las que todavía tienen precio:
  // una línea ya en ₡0 es una que ya se usó del paquete.
  useEffect(() => {
    if (!propietarioId) return;
    const candidatos = cargos.filter(
      (c) => Number(c.precio_unitario) > 0 && (c.servicio_id || c.presentacion_id)
    );
    if (candidatos.length === 0) {
      setCoberturas([]);
      return;
    }
    let vivo = true;
    Promise.all(
      candidatos.map((c) =>
        paquetesApi
          .cobertura({
            propietarioId,
            pacienteId: c.paciente_id ?? null,
            servicioId: c.servicio_id ?? null,
            presentacionId: c.presentacion_id ?? null,
          })
          .then((r) => (r.coberturas[0] ? { ...r.coberturas[0], cargoId: c.id } : null))
          .catch(() => null)
      )
    ).then((rs) => {
      if (vivo) setCoberturas(rs.filter((x): x is CoberturaDeCargo => x !== null));
    });
    return () => {
      vivo = false;
    };
  }, [propietarioId, cargos]);

  useEffect(() => {
    paquetesApi
      .plantillas(true)
      .then((r) => setPlantillas(r.plantillas.filter((p) => p.activa)))
      .catch(() => setPlantillas([]));
  }, []);

  // LAS RESTRICCIONES, antes de vender: especie, edad, tamaño. Se
  // consultan al elegir la plantilla y la mascota, para que el cajero
  // no se entere recién al apretar «Agregar».
  useEffect(() => {
    if (!plantillaId) {
      setRestricciones([]);
      return;
    }
    paquetesApi
      .restricciones(plantillaId, pacienteId || null)
      .then((r) => setRestricciones(r.incumplidas))
      .catch(() => setRestricciones([]));
  }, [plantillaId, pacienteId]);

  const usar = async (c: CoberturaDeCargo, autorizar = false, motivoAutorizacion?: string) => {
    try {
      const r = await paquetesApi.consumir({
        paqueteId: c.paqueteId,
        componenteId: c.componenteId,
        cargoId: c.cargoId,
        pacienteId: cargos.find((x) => x.id === c.cargoId)?.paciente_id ?? null,
        cantidad: 1,
        servicioId: cargos.find((x) => x.id === c.cargoId)?.servicio_id ?? null,
        presentacionId: cargos.find((x) => x.id === c.cargoId)?.presentacion_id ?? null,
        autorizar,
        autorizacionMotivo: motivoAutorizacion,
      });
      toast.exito(
        r.agotado
          ? `Listo. Con este uso el paquete se terminó: ofrézcale la renovación.`
          : `Listo: la línea queda en ₡0 y le quedan ${r.disponible}.`
      );
      for (const a of r.avisos) toast.aviso(a);
      setAutorizando(null);
      setMotivo("");
      cargar();
      onCambio();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo usar el paquete.");
    }
  };

  // LAS LINEAS A LAS QUE SE PUEDE APLICAR: las que todavia cuestan algo.
  // Una linea que un paquete ya bajo a cero no admite un beneficio
  // encima —no hay nada que descontar— y ofrecerla seria ofrecer un
  // error.
  const cargosCobrables = cargos.filter(
    (c) => Number(c.cantidad) * Number(c.precio_unitario) - Number(c.descuento ?? 0) > 0
  );

  const aplicarBeneficio = async (beneficioId: string) => {
    const cargoId = lineaDelBeneficio[beneficioId];
    if (!cargoId) return;
    setAplicando(beneficioId);
    try {
      const r = await referidosApi.aplicarBeneficio(beneficioId, cargoId);
      toast.exito(r.lectura ?? "Beneficio aplicado.");
      onCambio();
      cargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo aplicar el beneficio.");
    } finally {
      setAplicando(null);
    }
  };

  const vender = async () => {
    if (!propietarioId || !cuentaId || !plantillaId) return;
    setVendiendo(true);
    try {
      const r = await paquetesApi.vender({
        plantillaId,
        cuentaId,
        propietarioId,
        pacienteId: pacienteId || null,
        origen: "mostrador",
      });
      toast.exito(`«${r.nombre}» agregado a la cuenta. Vence el ${r.vence}.`);
      setPlantillaId("");
      setPacienteId("");
      cargar();
      onCambio();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo agregar el paquete.");
    } finally {
      setVendiendo(false);
    }
  };

  return (
    <Card>
      <CardTitle>Paquetes del cliente</CardTitle>
      <CardDescription>
        {propietarioId
          ? "Lo que el cliente ya pagó y todavía no usó, y lo que de esta cuenta se puede cubrir con eso."
          : "Asocie el cliente a la cuenta para ver sus paquetes y poder venderle uno."}
      </CardDescription>

      {propietarioId && (
        <div className="mt-3 flex flex-col gap-4">
          {paquetes.length === 0 ? (
            <p className="text-sm text-text-muted">No tiene paquetes vigentes.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {paquetes.map((p) => (
                <li key={p.id} className="text-sm">
                  <Badge variant="info">{p.insignia}</Badge>{" "}
                  <span className="text-text-muted">
                    {p.paciente ?? "cualquier mascota"} · se le debe {colones(Number(p.pasivo))}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {/* LOS BENEFICIOS, APLICABLES (revisión de la tarde del
              2026-11-30, §5).

              Hasta hoy esto era un cartel: decía «20 % de descuento en
              su primera visita» y no había forma de aplicarlo. El cajero
              lo leía, no podía hacer nada, y el cliente se iba pagando
              el total.

              AHORA SE ELIGE LA LÍNEA. No se aplica a la cuenta entera
              porque un beneficio de «un servicio de regalo» es de UN
              servicio, y repartirlo entre todas las líneas sería
              inventar un criterio. */}
          {beneficios.length > 0 && (
            <div className="rounded-lg bg-success/15 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Beneficios por aplicar en este cobro
              </p>
              {beneficios.map((b) => (
                <div key={b.id} className="mt-2">
                  <p className="text-sm font-medium text-text-primary">{b.texto}</p>
                  {cargosCobrables.length === 0 ? (
                    <p className="text-xs text-text-muted">
                      Cargue primero lo que se lleva: el beneficio se aplica a una línea.
                    </p>
                  ) : (
                    <div className="mt-1 flex flex-wrap items-end gap-2">
                      <div className="min-w-[220px] flex-1">
                        <Select
                          label="¿A cuál línea?"
                          name={`beneficio-${b.id}`}
                          value={lineaDelBeneficio[b.id] ?? ""}
                          onChange={(e) =>
                            setLineaDelBeneficio((previo) => ({
                              ...previo,
                              [b.id]: e.target.value,
                            }))
                          }
                          options={[
                            { value: "", label: "Elija la línea…" },
                            ...cargosCobrables.map((c) => ({
                              value: c.id,
                              label: `${c.descripcion} — ${colones(
                                Number(c.cantidad) * Number(c.precio_unitario)
                              )}`,
                            })),
                          ]}
                        />
                      </div>
                      <Button
                        size="sm"
                        disabled={!lineaDelBeneficio[b.id] || aplicando === b.id}
                        onClick={() => void aplicarBeneficio(b.id)}
                      >
                        {aplicando === b.id ? "Aplicando…" : "Aplicar"}
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* USAR DEL PAQUETE, línea por línea */}
          {coberturas.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold text-text-primary">
                Esta cuenta tiene {coberturas.length} línea
                {coberturas.length === 1 ? "" : "s"} que el paquete cubre
              </p>
              {coberturas.map((c) => {
                const cargo = cargos.find((x) => x.id === c.cargoId);
                return (
                  <div
                    key={c.cargoId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-background px-3 py-2"
                  >
                    <div>
                      <p className="text-sm font-medium text-text-primary">
                        {cargo?.descripcion ?? c.componenteEtiqueta}
                      </p>
                      <p className="text-xs text-text-muted">
                        {c.paqueteNombre} · quedan {c.disponible} · vence el {c.venceEn}
                        {c.bloqueo ? ` · ${c.bloqueo}` : ""}
                      </p>
                    </div>
                    {c.bloqueo ? (
                      c.autorizable ? (
                        <Button variant="secondary" size="sm" onClick={() => setAutorizando(c)}>
                          Autorizar y usar
                        </Button>
                      ) : (
                        <Badge variant="warning">No se puede usar</Badge>
                      )
                    ) : (
                      <Button size="sm" onClick={() => usar(c)}>
                        Usar del paquete
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {autorizando && (
            <div className="rounded-lg bg-warning/20 p-3">
              <p className="text-sm font-semibold text-text-primary">
                {autorizando.bloqueo}
              </p>
              <p className="text-xs text-text-muted">
                El intervalo mínimo es la indicación del producto, no una regla administrativa.
                Usarlo antes queda registrado con su nombre y su motivo.
              </p>
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <Input
                  label="Motivo"
                  name="motivoAutorizacion"
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                />
                <Button
                  size="sm"
                  disabled={motivo.trim().length < 4}
                  onClick={() => usar(autorizando, true, motivo)}
                >
                  Autorizar y usar
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setAutorizando(null)}>
                  No
                </Button>
              </div>
            </div>
          )}

          {/* VENDER UN PAQUETE */}
          {cuentaId && plantillas.length > 0 && (
            <div className="border-t border-black/5 pt-3">
              <p className="text-sm font-semibold text-text-primary">Venderle un paquete</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                <Select
                  label="Paquete"
                  name="plantillaPaquete"
                  value={plantillaId}
                  onChange={(e) => setPlantillaId(e.target.value)}
                  options={[
                    { value: "", label: "Elegir…" },
                    ...plantillas.map((p) => ({
                      value: p.id,
                      label: `${p.nombre} — ${colones(Number(p.precio))}`,
                    })),
                  ]}
                />
                <Select
                  label="Para cuál mascota"
                  name="pacientePaquete"
                  value={pacienteId}
                  onChange={(e) => setPacienteId(e.target.value)}
                  options={[
                    { value: "", label: "Cualquiera del cliente" },
                    ...mascotas.map((m) => ({ value: m.id, label: m.nombre })),
                  ]}
                />
                <div className="flex items-end">
                  <Button
                    onClick={vender}
                    disabled={!plantillaId || vendiendo || restricciones.length > 0}
                  >
                    {vendiendo ? "Agregando…" : "Agregar a la cuenta"}
                  </Button>
                </div>
              </div>
              {restricciones.length > 0 && (
                <div className="mt-2 rounded-lg bg-error/15 px-3 py-2">
                  <p className="text-sm font-semibold text-text-primary">
                    A esa mascota no se le puede vender este paquete:
                  </p>
                  <ul className="list-inside list-disc text-sm text-text-primary">
                    {restricciones.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
