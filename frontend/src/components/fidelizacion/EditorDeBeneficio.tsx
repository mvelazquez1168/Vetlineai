import { Card, CardDescription, CardTitle, Input, Select } from "../ui";
import {
  AlcanceDelDescuento,
  Beneficio,
  OpcionesDeReglas,
  TipoBeneficio,
} from "../../lib/fidelizacionApi";

// ---------------------------------------------------------------------
// EL EDITOR DE UN BENEFICIO — punto 15.5
//
// UN SOLO EDITOR para los tres lugares donde se configura un beneficio:
// el programa general, la regla por defecto y la regla de una línea de
// negocio. Antes vivía dentro de `ReferidosPestana` y solo conocía
// cuatro campos; las reglas por línea necesitan los mismos, así que
// copiarlo habría dejado dos formularios que prometen cosas distintas
// sobre la misma columna.
//
// LO QUE LA PANTALLA TIENE QUE DECIR, Y DICE:
//
//   · que el tope en colones y la protección de margen EXISTEN. Un
//     descuento del 20 % sobre alimento puede vender por debajo del
//     costo, y quien configura el programa no tiene por qué saberlo de
//     memoria;
//   · que lo que no se llena NO SE LIMITA. Un tope vacío es «sin
//     tope», no «el tope por omisión»;
//   · que el producto de regalo lo aporta la clínica y descarga
//     inventario. El aporte de un patrocinador llega con «comparte y
//     gana» y todavía no se puede elegir.
// ---------------------------------------------------------------------

export const ETIQUETA_TIPO_BENEFICIO: Record<TipoBeneficio, string> = {
  credito: "Crédito a favor en colones",
  descuento: "Descuento porcentual",
  servicio_gratis: "Un servicio gratis",
  sesion_extra: "Una sesión extra en un paquete vigente",
  producto_gratis: "Un producto del inventario gratis",
  ninguno: "Ninguno",
};

export function EditorDeBeneficio({
  titulo,
  descripcion,
  valor,
  onCambio,
  sufijo,
  opciones,
  compacto = false,
}: {
  titulo?: string;
  descripcion?: string;
  valor: Beneficio;
  onCambio: (b: Beneficio) => void;
  sufijo: string;
  opciones?: OpcionesDeReglas | null;
  /** Sin tarjeta: para usarlo dentro de la fila de una regla. */
  compacto?: boolean;
}) {
  const cuerpo = (
    <div className={compacto ? "flex flex-col gap-3" : "mt-3 flex flex-col gap-3"}>
      <Select
        label="Tipo de beneficio"
        name={`tipo-${sufijo}`}
        value={valor.tipo}
        onChange={(e) => onCambio({ ...valor, tipo: e.target.value as TipoBeneficio })}
        options={(Object.keys(ETIQUETA_TIPO_BENEFICIO) as TipoBeneficio[]).map((t) => ({
          value: t,
          label: ETIQUETA_TIPO_BENEFICIO[t],
        }))}
      />

      {valor.tipo === "credito" && (
        <Input
          label="Monto del crédito (₡)"
          name={`monto-${sufijo}`}
          type="number"
          value={valor.monto === undefined ? "" : String(valor.monto)}
          onChange={(e) =>
            onCambio({ ...valor, monto: e.target.value ? Number(e.target.value) : undefined })
          }
        />
      )}

      {valor.tipo === "descuento" && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              label="Descuento (%)"
              name={`porcentaje-${sufijo}`}
              type="number"
              value={valor.porcentaje === undefined ? "" : String(valor.porcentaje)}
              onChange={(e) =>
                onCambio({
                  ...valor,
                  porcentaje: e.target.value ? Number(e.target.value) : undefined,
                })
              }
            />
            <Input
              label="Tope en colones (opcional)"
              name={`tope-${sufijo}`}
              type="number"
              value={valor.topeColones === undefined ? "" : String(valor.topeColones)}
              onChange={(e) =>
                onCambio({
                  ...valor,
                  topeColones: e.target.value ? Number(e.target.value) : undefined,
                })
              }
            />
            <Input
              label="Margen mínimo a proteger (%)"
              name={`margen-${sufijo}`}
              type="number"
              value={valor.margenMinimoPct === undefined ? "" : String(valor.margenMinimoPct)}
              onChange={(e) =>
                onCambio({
                  ...valor,
                  margenMinimoPct: e.target.value ? Number(e.target.value) : undefined,
                })
              }
            />
          </div>
          <p className="text-xs text-text-muted">
            Sin tope, el 20 % de una cuenta de ₡300 000 son ₡60 000. Y con el margen mínimo en 15,
            la caja nunca deja el precio por debajo del costo más 15 %: es lo que protege a los
            productos de margen chico —el alimento—. Si la línea no tiene costo cargado, el
            beneficio se aplica igual y la caja avisa que no pudo verificar el margen.
          </p>
          <SelectorDeLineas
            etiqueta="Aplica solo a estas líneas de negocio (vacío = a todas)"
            sufijo={`aplica-${sufijo}`}
            valor={valor.aplicaA}
            opciones={opciones}
            onCambio={(a) => onCambio({ ...valor, aplicaA: a })}
          />
          <SelectorDeLineas
            etiqueta="Nunca aplica a estas líneas"
            sufijo={`excluye-${sufijo}`}
            valor={valor.excluye}
            opciones={opciones}
            onCambio={(a) => onCambio({ ...valor, excluye: a })}
          />
          <p className="text-xs text-text-muted">
            No se puede pasar del tope de descuento sin autorización de la clínica (Administración ›
            Políticas): al guardar se rechaza y se dice cuál es el tope. El programa de referidos no
            puede ser la puerta para saltearlo.
          </p>
        </>
      )}

      {valor.tipo === "servicio_gratis" && (
        <>
          <Select
            label="Qué servicio"
            name={`servicio-${sufijo}`}
            value={valor.servicioId ?? ""}
            onChange={(e) => onCambio({ ...valor, servicioId: e.target.value || undefined })}
            options={[
              { value: "", label: "Cualquier servicio (lo elige la caja)" },
              ...(opciones?.servicios ?? []).map((s) => ({ value: s.id, label: s.nombre })),
            ]}
          />
          <Input
            label="Valor máximo del regalo (₡, opcional)"
            name={`valormax-${sufijo}`}
            type="number"
            value={valor.valorMaximo === undefined ? "" : String(valor.valorMaximo)}
            onChange={(e) =>
              onCambio({
                ...valor,
                valorMaximo: e.target.value ? Number(e.target.value) : undefined,
              })
            }
          />
          <p className="text-xs text-text-muted">
            El valor máximo es lo que evita que «un grooming gratis» termine siendo el grooming de un
            San Bernardo. Si el servicio cuesta más, la caja descuenta hasta el máximo y el cliente
            paga la diferencia.
          </p>
        </>
      )}

      {valor.tipo === "sesion_extra" && (
        <p className="text-xs text-text-muted">
          Se agrega una sesión al paquete vigente del cliente. Si no tiene ninguno, queda como
          beneficio pendiente hasta que compre uno.
        </p>
      )}

      {valor.tipo === "producto_gratis" && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Select
              label="Qué producto"
              name={`producto-${sufijo}`}
              value={valor.productoId ?? ""}
              onChange={(e) => onCambio({ ...valor, productoId: e.target.value || undefined })}
              options={[
                { value: "", label: "Elija el producto" },
                ...(opciones?.productos ?? []).map((p) => ({ value: p.id, label: p.nombre })),
              ]}
            />
            <Input
              label="Cuántas unidades"
              name={`unidades-${sufijo}`}
              type="number"
              value={valor.unidades === undefined ? "" : String(valor.unidades)}
              onChange={(e) =>
                onCambio({
                  ...valor,
                  unidades: e.target.value ? Number(e.target.value) : undefined,
                })
              }
            />
            <Input
              label="Valor máximo (₡, opcional)"
              name={`valormaxp-${sufijo}`}
              type="number"
              value={valor.valorMaximo === undefined ? "" : String(valor.valorMaximo)}
              onChange={(e) =>
                onCambio({
                  ...valor,
                  valorMaximo: e.target.value ? Number(e.target.value) : undefined,
                })
              }
            />
          </div>
          <p className="text-xs text-text-muted">
            <strong>Lo aporta la clínica.</strong> El producto se carga en la cuenta como cualquier
            venta —así descarga inventario y queda su costo— y el beneficio lo deja en cero. El
            aporte de un patrocinador (un proveedor con su cupo y su vigencia) llega con «comparte y
            gana»; hasta entonces no se puede elegir.
          </p>
        </>
      )}
    </div>
  );

  if (compacto) return cuerpo;
  return (
    <Card>
      {titulo && <CardTitle>{titulo}</CardTitle>}
      {descripcion && <CardDescription>{descripcion}</CardDescription>}
      {cuerpo}
    </Card>
  );
}

/**
 * Las líneas de negocio, con casillas.
 *
 * SON CASILLAS Y NO UN `select` MÚLTIPLE porque un `select` múltiple en
 * el celular del mostrador es inusable: hay que saber que se mantiene
 * apretado para elegir dos.
 */
function SelectorDeLineas({
  etiqueta,
  sufijo,
  valor,
  opciones,
  onCambio,
}: {
  etiqueta: string;
  sufijo: string;
  valor: AlcanceDelDescuento | undefined;
  opciones?: OpcionesDeReglas | null;
  onCambio: (a: AlcanceDelDescuento | undefined) => void;
}) {
  const lineas = valor?.lineas ?? [];
  const alternar = (codigo: string) => {
    const siguiente = lineas.includes(codigo)
      ? lineas.filter((l) => l !== codigo)
      : [...lineas, codigo];
    // VACÍO ES «SIN RESTRICCIÓN», y se guarda como ausencia y no como
    // lista vacía: `{ lineas: [] }` y `undefined` tendrían que
    // significar lo mismo, y dos formas de decir lo mismo terminan
    // divergiendo.
    const resto = { ...(valor ?? {}) };
    delete resto.lineas;
    const quedaAlgo = siguiente.length > 0 || Object.values(resto).some((v) => (v ?? []).length);
    onCambio(quedaAlgo ? { ...resto, ...(siguiente.length ? { lineas: siguiente } : {}) } : undefined);
  };

  if (!opciones?.lineasNegocio?.length) return null;
  return (
    <div>
      <p className="text-xs font-semibold text-text-primary">{etiqueta}</p>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        {opciones.lineasNegocio.map((l) => (
          <label key={`${sufijo}-${l.codigo}`} className="flex items-center gap-1 text-sm">
            <input
              type="checkbox"
              checked={lineas.includes(l.codigo)}
              onChange={() => alternar(l.codigo)}
            />
            <span>{l.nombre}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
