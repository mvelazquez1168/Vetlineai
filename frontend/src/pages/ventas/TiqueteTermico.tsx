import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button, LoadingState, useToast } from "../../components/ui";
import { formatearMonto, ventasApi } from "../../lib/ventasApi";

// ---------------------------------------------------------------------
// TIQUETE DE CAJA para impresora térmica de 80 mm.
//
// Se imprime DESDE EL NAVEGADOR con una hoja de estilos dedicada, no
// generando un PDF. El motivo es práctico: una térmica de 80 mm imprime
// lo que el navegador le manda a ese ancho sin márgenes, y un PDF de
// media carta en una térmica sale cortado o diminuto. Con
// `@page { size: 80mm auto }` el navegador hace lo correcto y el cajero
// no configura nada.
//
// QUÉ DICE lo decide el servidor (`datosDeTiquete`), no esta pantalla:
// si lo armara el navegador, una reimpresión podría decir algo distinto
// del original.
//
// =====================================================================
// LO QUE SE ARREGLÓ EL 2026-12-23, con el papel impreso en la mano
// =====================================================================
//
// Medicavet reportó cuatro cosas, y cada una tenía su causa:
//
// 1. **Se cortaban las primeras letras de la izquierda** («Caja»,
//    «Cajero», «Fecha», «Cuenta», «Cliente»). El papel mide 80 mm pero
//    el cabezal **no imprime los bordes**: el área útil son 72 mm. El
//    tiquete se dibujaba a 80 mm, así que los 4 mm de cada lado caían
//    fuera. Ahora el contenido mide 72 mm y va centrado en la página de
//    80, con un margen interno propio.
//
// 2. **Las líneas de guiones se partían en dos renglones.** Eran 42
//    guiones escritos a mano en una tipografía monoespaciada: cuando no
//    caben, el navegador los parte, y una línea separadora de dos
//    renglones se lee como un error de impresión. Ahora el separador es
//    un **borde de CSS**, que mide exactamente el ancho que hay y no se
//    puede partir.
//
// 3. **El texto salía tenue.** Dos causas sumadas: la letra era de 9 a
//    11 px —por debajo de lo que una térmica resuelve— y Courier New es
//    una tipografía de trazo fino. Ahora nada baja de 12 px, el peso
//    base es 600, las cifras van en 700, y todo es **negro puro**. Se
//    cambió el monoespaciado por una sans-serif del sistema: con Courier
//    a 12 px no caben 48 caracteres en 72 mm —su avance es 0,6 em—, así
//    que o se achicaba la letra o se perdía el ancho de línea. La
//    alineación de las dos columnas no dependía del monoespaciado: la
//    hace `justify-content: space-between`.
//
// 4. **La cédula salía vacía** («Céd.» y nada). Se imprimía la etiqueta
//    aunque el emisor no tuviera identificación cargada. Una etiqueta
//    sin dato no informa: ahora, sin cédula no hay línea.
//
// POR QUÉ UNA SOLA HOJA DE ESTILOS PARA PANTALLA Y PAPEL: la vista
// previa tiene que ser el papel. Mientras la pantalla usaba clases de
// Tailwind y la impresión otras reglas, lo que el cajero veía antes de
// apretar «Imprimir» no era lo que salía, y por eso el defecto llegó a
// producción sin que nadie lo notara.
// ---------------------------------------------------------------------

/**
 * El ancho útil de una térmica de 80 mm.
 *
 * No es 80: el cabezal deja un borde ciego a cada lado. 72 mm es el
 * valor que declaran las de 80 mm —576 puntos a 203 ppp— y es el que
 * Medicavet tiene. A 12 px entran unos 48 caracteres por línea, que es
 * la medida con la que está pensado el contenido.
 */
const ANCHO_UTIL_MM = 72;

const ESTILOS_TIQUETE = `
#tiquete {
  width: ${ANCHO_UTIL_MM}mm;
  box-sizing: border-box;
  /* El margen interno que pidió Medicavet: separa el texto del borde
     del papel sin comerse ancho de línea. */
  padding: 3mm 2mm;
  margin: 0 auto;
  background: #fff;
  color: #000;
  font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif;
  font-size: 12px;
  line-height: 1.35;
  /* MÁS GRUESO QUE ANTES. Una térmica quema puntos: un trazo fino sale
     gris aunque el color sea negro. */
  font-weight: 600;
  /* Los nombres largos de producto se parten POR PALABRAS, nunca a la
     mitad de una. La regla break-word --sin comillas invertidas, que
     esto vive dentro de una plantilla de texto-- solo corta una palabra
     que no entre
     entera en el renglón, que es lo correcto para un nombre raro. */
  overflow-wrap: break-word;
  word-break: normal;
}

/* NEGRO PURO, SIN GRISES, Y QUE EL NAVEGADOR NO LO ACLARE. Chrome
   "optimiza" los fondos y los colores al imprimir; esto se lo prohíbe. */
#tiquete, #tiquete * {
  color: #000 !important;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}

/* EL SEPARADOR ES UN BORDE, no una fila de guiones: mide exactamente el
   ancho disponible y no se puede partir en dos renglones. */
.tk-sep {
  border-top: 1px solid #000;
  margin: 2mm 0;
}

/* Una fila de dos columnas: etiqueta a la izquierda, dato a la derecha.
   La etiqueta puede envolver; el dato nunca, para que una cifra no
   quede cortada en dos renglones. */
.tk-fila {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 3mm;
}
.tk-fila > :last-child {
  white-space: nowrap;
  text-align: right;
}

/* LAS CIFRAS, EN NEGRITA. Es lo que el cliente busca con la vista. */
.tk-monto { font-weight: 700; }

.tk-centro { text-align: center; }
.tk-grande { font-size: 14px; font-weight: 700; }
.tk-clave { word-break: break-all; }

@media print {
  @page { size: 80mm auto; margin: 0; }
  body * { visibility: hidden; }
  #tiquete, #tiquete * { visibility: visible; }
  #tiquete {
    position: absolute;
    left: 0;
    top: 0;
    /* Centrado dentro de los 80 mm del papel: los 4 mm de cada lado son
       justamente el borde que el cabezal no alcanza. */
    margin: 0 4mm;
  }
  .no-imprimir { display: none !important; }
}
`;

/** El separador: un borde, no guiones. */
function Separador() {
  return <div className="tk-sep" />;
}

/** Una fila de etiqueta y dato, con el dato en negrita si es dinero. */
function Fila({
  etiqueta,
  children,
  monto = false,
  destacada = false,
}: {
  etiqueta: string;
  children: React.ReactNode;
  monto?: boolean;
  destacada?: boolean;
}) {
  return (
    <div className={`tk-fila${destacada ? " tk-grande" : ""}`}>
      <span>{etiqueta}</span>
      <span className={monto ? "tk-monto" : undefined}>{children}</span>
    </div>
  );
}

export function TiqueteTermico() {
  const { id = "" } = useParams();
  const navegar = useNavigate();
  const toast = useToast();
  const [datos, setDatos] = useState<Awaited<ReturnType<typeof ventasApi.tiquete>> | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    ventasApi
      .tiquete(id)
      .then(setDatos)
      .catch((err) => toast.error(err.message))
      .finally(() => setCargando(false));
  }, [id]);

  if (cargando) return <LoadingState forma="tarjetas" cantidad={1} />;
  if (!datos) return <p className="text-sm text-text-muted">No se pudo cargar el tiquete.</p>;

  const c = datos.cobro as Record<string, string | number | null>;
  const desglose = datos.desgloseIva ?? [];
  const huboDevolucion = Number(c.iva_devuelto ?? 0) > 0;

  return (
    <div>
      <style>{ESTILOS_TIQUETE}</style>

      <div className="no-imprimir">
        <Link to="/ventas" className="text-sm text-text-muted hover:text-primary">
          ← Caja
        </Link>
        {/* LAS DOS ACCIONES, ARRIBA Y JUNTAS (§2 del prompt del
            2026-12-01). «Nueva venta» no existía: después de cobrar, el
            camino de vuelta a la caja era el enlace de migas o el botón
            de atrás del navegador, y el cajero que atiende al siguiente
            cliente lo hace treinta veces por día.

            Van en el encabezado y no al pie del tiquete a propósito: el
            tiquete mide lo que mide el papel y lo que hay debajo se ve
            recién después de desplazarse. */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-bold text-primary">Tiquete de caja</h2>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => navegar("/ventas/cobro")}>
              Nueva venta
            </Button>
            <Button onClick={() => window.print()}>Imprimir</Button>
          </div>
        </div>
        <p className="mt-1 text-xs text-text-muted">
          Se imprime a {ANCHO_UTIL_MM} mm, que es el ancho que de verdad alcanza el cabezal de una
          térmica de 80 mm. Lo que se ve acá es del tamaño del papel.
        </p>
      </div>

      <div id="tiquete" className="mt-6 border border-black/10">
        <div className="tk-centro">
          <p className="tk-grande">{String(c.emisor_nombre ?? c.clinica ?? "")}</p>
          {/* SIN CÉDULA NO HAY LÍNEA. Antes salía «Céd.» y nada detrás:
              una etiqueta sin dato no informa, y en el papel parecía un
              campo que no se llenó. */}
          {c.emisor_identificacion && <p>Céd. {String(c.emisor_identificacion)}</p>}
          {c.ubicacion_otras_senas && <p>{String(c.ubicacion_otras_senas)}</p>}
          {c.telefono_numero && <p>Tel. {String(c.telefono_numero)}</p>}
          {c.emisor_correo && <p>{String(c.emisor_correo)}</p>}
        </div>

        <Separador />
        <Fila etiqueta="Caja">{String(c.caja ?? "")}</Fila>
        <Fila etiqueta="Cajero">{String(c.cajero ?? "—")}</Fila>
        {/* LA FECHA EN SU PROPIA LÍNEA. Con hora incluida son unos 20
            caracteres, y al lado de la etiqueta empujaba la fila hasta
            pasarse del ancho. */}
        <p>Fecha</p>
        <p className="tk-monto">{new Date(String(c.creado_en)).toLocaleString("es-CR")}</p>
        {c.cuenta_numero !== null && c.cuenta_numero !== undefined && (
          <Fila etiqueta="Cuenta">#{String(c.cuenta_numero)}</Fila>
        )}
        {/* EL CLIENTE, EN LÍNEA PROPIA: un nombre completo no cabe al
            lado de su etiqueta, y partido a la derecha queda ilegible. */}
        {c.cliente_nombre && (
          <>
            <p>Cliente</p>
            <p className="tk-monto">{String(c.cliente_nombre)}</p>
          </>
        )}

        <Separador />
        {datos.lineas.map((l, i) => {
          const cant = Number(l.cantidad);
          const precio = Number(l.precio_unitario);
          const desc = Number(l.descuento ?? 0);
          return (
            <div key={i} style={{ marginTop: i === 0 ? 0 : "1.5mm" }}>
              {/* El nombre del producto, en su propia línea y partido
                  por palabras completas. */}
              <p>{String(l.descripcion)}</p>
              <div className="tk-fila">
                <span>
                  {cant} x {formatearMonto(precio)}
                  {desc > 0 ? ` −${formatearMonto(desc)}` : ""}
                </span>
                <span className="tk-monto">{formatearMonto(cant * precio - desc)}</span>
              </div>
            </div>
          );
        })}

        <Separador />
        {c.total_venta_neta !== null && c.total_venta_neta !== undefined && (
          <Fila etiqueta="Venta neta" monto>
            {formatearMonto(String(c.total_venta_neta))}
          </Fila>
        )}
        {Number(c.total_descuentos ?? 0) > 0 && (
          <Fila etiqueta="Descuentos" monto>
            −{formatearMonto(String(c.total_descuentos))}
          </Fila>
        )}
        {/* EL IVA, ABIERTO POR TARIFA (20/12).

            Antes había una sola línea «Impuesto» con todo junto, y con eso
            no se puede saber qué parte de la venta pagó 13 % y qué parte
            estaba exenta: ni el cliente que reclama, ni el contador que
            concilia.

            Se muestra el desglose cuando el servidor lo manda; si no
            --un tiquete viejo, una respuesta sin el campo-- queda la
            línea única de siempre, que es mejor que no mostrar nada. */}
        {desglose.length > 0 ? (
          desglose.map((d) => (
            <div key={d.codigo}>
              <Fila etiqueta={d.tarifa > 0 ? `Gravado ${d.tarifa} %` : "Exento"} monto>
                {formatearMonto(String(d.base))}
              </Fila>
              {d.tarifa > 0 && (
                <Fila etiqueta={`IVA ${d.tarifa} %`} monto>
                  {formatearMonto(String(d.impuesto))}
                </Fila>
              )}
            </div>
          ))
        ) : c.total_impuesto !== null && c.total_impuesto !== undefined ? (
          <Fila etiqueta="Impuesto" monto>
            {formatearMonto(String(c.total_impuesto))}
          </Fila>
        ) : null}
        {/* EL IVA DEVUELTO POR PAGO CON TARJETA (Ley 9635 art. 11).

            Va DESPUÉS del IVA y ANTES del total, que es el orden en que
            se lee la cuenta: esto se cobró, esto no se le cobra, esto
            pagó. El IVA de arriba queda entero a propósito --la clínica
            lo declara igual-- y lo que baja es el total.

            LA ETIQUETA SE ACORTÓ (23/12): «IVA devuelto por pago con
            tarjeta» son 34 caracteres y, con su cifra al lado, no entra
            en 48. Queda «IVA devuelto (tarjeta)», que dice lo mismo, y
            la explicación completa vive en el manual.

            Solo aparece si hubo devolución: una línea en cero haría
            preguntar por qué está en cero. */}
        {huboDevolucion && (
          <Fila etiqueta="IVA devuelto (tarjeta)" monto>
            −{formatearMonto(String(c.iva_devuelto))}
          </Fila>
        )}
        <div style={{ marginTop: "1.5mm" }}>
          <Fila etiqueta={huboDevolucion ? "TOTAL COBRADO" : "TOTAL"} monto destacada>
            {formatearMonto(String(c.total))}
          </Fila>
        </div>

        <Separador />
        {datos.medios.map((m, i) => (
          <div key={i}>
            <Fila etiqueta={String(m.medio_nombre ?? m.medio)} monto>
              {formatearMonto(String(m.monto), String(m.moneda))}
              {m.moneda !== "CRC" && ` = ${formatearMonto(String(m.monto_crc))}`}
            </Fila>
            {m.referencia && <p>Ref. {String(m.referencia)}</p>}
          </div>
        ))}
        {Number(c.vuelto_crc ?? 0) > 0 && (
          <div style={{ marginTop: "1.5mm" }}>
            <Fila etiqueta="VUELTO" monto destacada>
              {formatearMonto(String(c.vuelto_crc))}
            </Fila>
          </div>
        )}

        {c.clave && (
          <>
            <Separador />
            <p className="tk-centro">Comprobante electrónico</p>
            <p className="tk-centro tk-monto">{String(c.consecutivo)}</p>
            {/* LA CLAVE SÍ SE PARTE A LA MITAD DE LA PALABRA: son 50
                dígitos seguidos, no hay espacios donde cortar, y lo que
                importa es poder transcribirla entera. */}
            <p className="tk-centro tk-clave">{String(c.clave)}</p>
            {/* LA MONEDA DE EMISIÓN, cuando no es la de la caja. El
                tiquete está todo en colones —es lo que entró al cajón—,
                pero el comprobante puede estar emitido en dólares, y el
                cliente que lo va a consultar en el portal de Hacienda
                tiene que poder reconocer el monto que va a ver ahí. */}
            {c.moneda_comprobante && String(c.moneda_comprobante) !== "CRC" && (
              <p className="tk-centro" style={{ marginTop: "1.5mm" }}>
                Emitido en {String(c.moneda_comprobante)} por{" "}
                {formatearMonto(String(c.total_comprobante), String(c.moneda_comprobante))} · tipo
                de cambio {formatearMonto(String(c.tipo_cambio))}
              </p>
            )}
            <p className="tk-centro" style={{ marginTop: "1.5mm" }}>
              {String(c.estado_comprobante) === "aceptado"
                ? "Aceptado por Hacienda"
                : `Estado: ${String(c.estado_comprobante ?? "")}`}
            </p>
            {/* El QR lo genera el facturador en su PDF. Acá va la clave
                en texto, que es lo que la consulta pública necesita:
                dibujar un QR distinto del que ya existe sería tener dos
                formas del mismo dato. */}
            <p className="tk-centro" style={{ marginTop: "1.5mm" }}>
              Consulte el comprobante con esta clave en el portal de Hacienda.
            </p>
          </>
        )}

        {/* EL DOCUMENTO INTERNO, cuando la clínica tiene el envío a
            Hacienda apagado (pantallas de caja, 2/3).

            SE ESCRIBÍA Y NO SE VEÍA: `cobrar` numera la fila desde el
            15/12 y el tiquete nunca la mostró, así que el cajero
            entregaba un papel sin número y sin decir qué era.

            VA DONDE IRÍA LA CLAVE y es excluyente con ella: una venta
            tiene comprobante electrónico o documento interno, nunca los
            dos. Y DICE QUE NO TIENE VALOR FISCAL, con todas las letras:
            un papel con número y sin esa línea se parece demasiado a una
            factura, y el cliente lo va a guardar creyendo que lo es. */}
        {!c.clave && c.documento_interno_numero && (
          <>
            <Separador />
            <p className="tk-centro tk-monto">DOCUMENTO INTERNO</p>
            <p className="tk-centro tk-monto">N.º {String(c.documento_interno_numero)}</p>
            <p className="tk-centro" style={{ marginTop: "1.5mm" }}>
              SIN VALOR FISCAL. No es una factura electrónica y no se declaró a Hacienda.
            </p>
            <p className="tk-centro" style={{ marginTop: "1.5mm" }}>
              Si necesita factura electrónica, pídala en la clínica.
            </p>
          </>
        )}

        <p className="tk-centro" style={{ marginTop: "2mm" }}>
          ¡Gracias!
        </p>
      </div>
    </div>
  );
}
