// ---------------------------------------------------------------------
// VERIFICADOR DEL REPORTE DE GROOMING — pedido del 10 de diciembre
//
//   docker compose exec -T backend npx ts-node \
//     src/scripts/verificar_reporte_grooming.ts
//
// SIN `--transpile-only` a propósito: esa bandera apaga el chequeo de
// tipos y ya tapó cuatro defectos reales en el 06/08.
// ---------------------------------------------------------------------
//
// LO QUE DEFIENDE, Y POR QUÉ CADA COSA
//
//   1. **El grooming se reconoce por los tres criterios**: la línea de
//      negocio del servicio, el CABYS del aseo, y el nombre. El tercero
//      es el único que funciona en Medicavet hoy —los 197 servicios
//      siguen en «consulta» porque clasificarlos requiere que la
//      clínica los revise—, así que si se rompe, el reporte da cero y
//      parece que la clínica no hizo grooming.
//   2. **Lo que NO es grooming no entra.** Una consulta general en la
//      misma cuenta, el mismo día, no puede sumar al monto.
//   3. **La fecha viaja como texto.** Es la familia D-018: una columna
//      `date` convertida a `Date` sale del JSON como
//      «2026-12-08T00:00:00.000Z» y la pantalla mostró «Invalid Date»
//      ayer, en el reporte de atenciones, por exactamente esto.
//   4. **El ticket promedio es por cuenta, no por línea.** Dos líneas de
//      una misma cuenta son un ticket.
//   5. **Lo anulado no cuenta**: ni el cargo anulado ni la cuenta
//      anulada.
//   6. **El PDF sale sin «Invalid Date» ni «NaN»**, que es la forma en
//      que estos defectos llegan al papel.
// ---------------------------------------------------------------------

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { ZONA_POR_OMISION, fechaHoyEnZona } from "../fecha";
import { marcaDeLaClinica } from "../marca/marcaClinica";
import { obtenerDatosReporteGrooming } from "../reporteGroomingDatos";
import { generarPdfReporteGrooming } from "../reporteGroomingPdf";

const PREFIJO = "probe-reporte-groom";
const HOY = fechaHoyEnZona(ZONA_POR_OMISION);

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

function haceDias(n: number): string {
  const d = new Date(`${HOY}T12:00:00Z`);
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

async function limpiar() {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_reporte_grooming");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const modulo of ["expediente", "ventas"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
       VALUES ($1,$2,'habilitado') ON CONFLICT DO NOTHING`,
      [tenantId, modulo]
    );
  }
  const groomerId = (
    await pool.query<{ id: string }>(
      `INSERT INTO personas
         (tenant_id, nombre, email, es_medico, es_admin_clinica, estado, password_hash)
       VALUES ($1,'Paulina Rojas',$2,false,false,'activo','sin-login') RETURNING id`,
      [tenantId, `${PREFIJO}-groomer@probe.test`]
    )
  ).rows[0].id;

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      const propietarioId = (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono)
           VALUES ($1,'Dueña de prueba','88887777') RETURNING id`,
          [tenantId]
        )
      ).rows[0].id;
      const pacienteId = (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes
             (tenant_id, propietario_id, numero_expediente, nombre, especie, raza, estado)
           VALUES ($1,$2,9911,'Nala','Canino','Schnauzer','activo') RETURNING id`,
          [tenantId, propietarioId]
        )
      ).rows[0].id;

      // --- LOS TRES CAMINOS DE RECONOCIMIENTO -----------------------
      //
      // Uno por línea de negocio, uno por CABYS y uno que SOLO se
      // reconoce por el nombre: el tercero es el caso de Medicavet.
      let siguienteCodigo = 0;
      const servicio = async (
        nombre: string,
        linea: string,
        cabys: string | null,
        precio: number
      ): Promise<string> => {
        siguienteCodigo += 1;
        return (
          await db.query<{ id: string }>(
            `INSERT INTO inv_servicios
               (tenant_id, codigo, nombre, linea_negocio, codigo_cabys, precio, activo)
             VALUES ($1,$2,$3,$4,$5,$6,true) RETURNING id`,
            [tenantId, `GRM-${siguienteCodigo}`, nombre, linea, cabys, precio]
          )
        ).rows[0].id;
      };

      const porLinea = await servicio("Spa de temporada", "grooming", null, 10000);
      // «consulta» Y NO NULL: `inv_servicios.linea_negocio` es NOT NULL,
      // que es justamente por lo que los 197 de Medicavet están en
      // «consulta» y no vacíos. Este caso prueba que el CABYS del aseo
      // manda aunque la línea diga otra cosa.
      const porCabys = await servicio("Aseo general", "consulta", "8612900000300", 8000);
      // EL CASO MEDICAVET: nombre de grooming, línea «consulta», sin CABYS.
      const porNombre = await servicio("GROOMING COMPLETO PERRO GRANDE", "consulta", null, 18947);
      // Y UNA CONSULTA DE VERDAD, que no tiene que entrar.
      const noEsGrooming = await servicio("CONSULTA GENERAL", "consulta", null, 15000);

      let siguienteNumero = 0;
      const cuenta = async (dia: string, estado: string): Promise<string> => {
        siguienteNumero += 1;
        return (
          await db.query<{ id: string }>(
            `INSERT INTO vta_cuentas
               (tenant_id, numero, propietario_id, estado, abierta_en, cerrada_en)
             VALUES ($1,$2,$3,$4,$5::date + time '14:00', $5::date + time '15:00') RETURNING id`,
            [tenantId, siguienteNumero, propietarioId, estado, dia]
          )
        ).rows[0].id;
      };

      const cargo = async (
        cuentaId: string,
        servicioId: string,
        descripcion: string,
        precio: number,
        extra?: { realizadoPor?: string; anulado?: boolean }
      ): Promise<void> => {
        await db.query(
          `INSERT INTO vta_cargos
             (tenant_id, cuenta_id, origen, servicio_id, descripcion, paciente_id,
              cantidad, precio_unitario, realizado_por, anulado_en)
           VALUES ($1,$2,'mostrador',$3,$4,$5,1,$6,$7,$8)`,
          [
            tenantId,
            cuentaId,
            servicioId,
            descripcion,
            pacienteId,
            precio,
            extra?.realizadoPor ?? null,
            extra?.anulado ? new Date() : null,
          ]
        );
      };

      // UNA CUENTA COBRADA CON DOS LÍNEAS DE GROOMING: es UN ticket.
      const cuentaCobrada = await cuenta(haceDias(3), "cobrada");
      await cargo(cuentaCobrada, porNombre, "GROOMING COMPLETO PERRO GRANDE", 18947, {
        realizadoPor: groomerId,
      });
      await cargo(cuentaCobrada, porCabys, "Aseo general", 8000, { realizadoPor: groomerId });
      // Y una consulta en la misma cuenta, que NO es grooming.
      await cargo(cuentaCobrada, noEsGrooming, "CONSULTA GENERAL", 15000);

      // UNA CUENTA ABIERTA: grooming hecho y sin cobrar.
      const cuentaAbierta = await cuenta(haceDias(2), "abierta");
      await cargo(cuentaAbierta, porLinea, "Spa de temporada", 10000);

      // LO QUE NO TIENE QUE CONTAR: un cargo anulado y una cuenta anulada.
      await cargo(cuentaCobrada, porLinea, "Spa anulado", 99999, { anulado: true });
      const cuentaAnulada = await cuenta(haceDias(1), "anulada");
      await cargo(cuentaAnulada, porLinea, "Spa de cuenta anulada", 77777);

      // --- EL REPORTE -----------------------------------------------
      const datos = await obtenerDatosReporteGrooming(
        db,
        { desde: haceDias(10), hasta: HOY },
        { zona: ZONA_POR_OMISION }
      );

      assert(datos.total === 3, "cuenta las 3 líneas de grooming del rango", datos.total);
      assert(
        datos.filas.every((f) => f.servicio !== "CONSULTA GENERAL"),
        "y la consulta general de la misma cuenta no entra"
      );
      assert(
        !datos.filas.some((f) => f.servicio.includes("anulado")),
        "ni el cargo anulado ni la cuenta anulada entran"
      );
      assert(
        Number(datos.montoTotal) === 18947 + 8000 + 10000,
        "el monto total suma solo lo del grooming vivo",
        datos.montoTotal
      );

      const porCriterio = new Map(datos.filas.map((f) => [f.servicio, f.reconocidoPor]));
      assert(
        porCriterio.get("Spa de temporada") === "linea",
        "reconoce por línea de negocio",
        porCriterio.get("Spa de temporada")
      );
      assert(
        porCriterio.get("Aseo general") === "cabys",
        "reconoce por el CABYS del aseo de mascotas",
        porCriterio.get("Aseo general")
      );
      assert(
        porCriterio.get("GROOMING COMPLETO PERRO GRANDE") === "nombre",
        "y reconoce por el nombre lo que quedó en «consulta» — el caso Medicavet",
        porCriterio.get("GROOMING COMPLETO PERRO GRANDE")
      );
      assert(
        datos.reconocidasPorNombre === 1,
        "y dice cuántas entraron solo por el nombre",
        datos.reconocidasPorNombre
      );

      // LA FECHA, COMO TEXTO. Es el defecto de ayer.
      assert(
        datos.filas.every((f) => typeof f.fecha === "string"),
        "la fecha viaja como texto, no como Date"
      );
      assert(
        datos.filas.every((f) => /^\d{4}-\d{2}-\d{2}$/.test(f.fecha)),
        "y es un día, sin hora ni zona pegada",
        datos.filas.map((f) => f.fecha)
      );

      // EL TICKET PROMEDIO: dos cuentas, no tres líneas.
      assert(
        Number(datos.ticketPromedio) === Math.round((18947 + 8000 + 10000) / 2),
        "el ticket promedio divide por cuenta, no por línea",
        datos.ticketPromedio
      );

      assert(
        datos.porEstadoPago.find((e) => e.estado === "cobrada")?.cantidad === 2 &&
          datos.porEstadoPago.find((e) => e.estado === "abierta")?.cantidad === 1,
        "separa lo cobrado de lo pendiente de cobro",
        datos.porEstadoPago
      );
      assert(
        datos.porServicio.length === 3,
        "el desglose por servicio tiene las tres líneas",
        datos.porServicio.map((s) => s.servicio)
      );
      assert(
        datos.porQuienLoHizo.length === 1 && datos.porQuienLoHizo[0].cantidad === 2,
        "y agrupa por quién lo hizo cuando el cargo lo registra",
        datos.porQuienLoHizo
      );
      assert(
        datos.quienes.length === 1 && datos.quienes[0].id === groomerId,
        "el filtro de quién ofrece solo a quien hizo grooming en el rango",
        datos.quienes
      );
      assert(
        datos.filas.every((f) => f.pacienteNombre === "Nala" && f.numeroExpediente === 9911),
        "cada línea trae su paciente con su expediente"
      );
      assert(
        datos.filas.every((f) => f.propietarioId === propietarioId),
        "y su propietario, para que el enlace a la ficha funcione"
      );

      // EL FILTRO POR QUIÉN LO HIZO.
      const soloGroomer = await obtenerDatosReporteGrooming(
        db,
        { desde: haceDias(10), hasta: HOY },
        { realizadoPor: groomerId, zona: ZONA_POR_OMISION }
      );
      assert(soloGroomer.total === 2, "el filtro por quién lo hizo deja 2", soloGroomer.total);

      // EL RANGO: un día donde no hubo grooming da cero, no todo.
      const vacio = await obtenerDatosReporteGrooming(
        db,
        { desde: haceDias(30), hasta: haceDias(20) },
        { zona: ZONA_POR_OMISION }
      );
      assert(vacio.total === 0 && vacio.montoTotal === "0", "un rango sin grooming da cero", vacio.total);

      // --- EL PDF ---------------------------------------------------
      const buffer = await generarPdfReporteGrooming(
        {
          ...datos,
          clinica: {
            nombre: "Clínica de prueba",
            nombre_fiscal: null,
            numero_identificacion: null,
            tipo_identificacion_etiqueta: null,
          },
          rango: { desde: haceDias(10), hasta: HOY },
          generadoPor: "Paulina Rojas",
          generadoEn: new Date(),
          zonaHoraria: ZONA_POR_OMISION,
        },
        await marcaDeLaClinica(db, tenantId),
        "Paulina Rojas"
      );
      assert(buffer.length > 2000, "el PDF se genera y pesa algo", `${buffer.length} bytes`);
      const texto = buffer.toString("latin1");
      assert(!texto.includes("Invalid Date"), "y no dice «Invalid Date» en ninguna parte");
      assert(!texto.includes("NaN"), "ni «NaN»");
    });
    // =================================================================
    console.log("\n7. EL MES EN CURSO, Y UN RANGO QUE LLEGA AL FUTURO");
    // =================================================================
    //
    // DEFECTO REAL QUE ESTO CIERRA (12 de diciembre): el reporte entero
    // devolvía «Error al generar el reporte» con CUALQUIER rango —42P18,
    // «could not determine data type of parameter $1»— desde que se
    // agregó la consulta del último día con ventas. Dos días caído, y en
    // pantalla parecía un problema del rango elegido.
    //
    // LAS SECCIONES DE ARRIBA YA LO ATRAPABAN: este verificador falla
    // entero contra el código roto. Lo que faltó no fue una aserción,
    // fue correrlo. Así que esta sección agrega lo que el prompt pide
    // —el mes en curso y un rango que llega al futuro— y lo prueba
    // explícitamente, para que el día que alguien lea el verificador vea
    // que el caso de Miguel está nombrado.
    await conAlcanceTenant(tenantId, async (db) => {
      const primeroDelMes = `${HOY.slice(0, 7)}-01`;
      const finDelMes = `${HOY.slice(0, 7)}-31`;
      const rangos: Array<{ desde: string; hasta: string; que: string }> = [
        { desde: primeroDelMes, hasta: finDelMes, que: "el mes en curso, hasta el 31" },
        { desde: primeroDelMes, hasta: HOY, que: "del 1 a hoy" },
        { desde: HOY, hasta: HOY, que: "un solo día: hoy" },
        { desde: "2030-01-01", hasta: "2030-12-31", que: "un año entero en el futuro" },
        { desde: HOY, hasta: primeroDelMes, que: "al revés: hasta antes que desde" },
      ];
      for (const r of rangos) {
        let fallo: string | null = null;
        let lineas = -1;
        try {
          const d = await obtenerDatosReporteGrooming(db, r, { zona: ZONA_POR_OMISION });
          lineas = d.lineas;
        } catch (err) {
          fallo = (err as Error).message;
        }
        assert(fallo === null, `el reporte carga con ${r.que}`, fallo ?? `${lineas} línea(s)`);
      }

      // Y QUE EL ÚLTIMO DÍA CON VENTAS SEA EL QUE ES, no solo que no
      // falle: la consulta que tumbó el reporte es justo la que lo
      // calcula, y un arreglo que la dejara devolviendo null pasaría la
      // aserción de arriba sin servir para nada.
      const delMes = await obtenerDatosReporteGrooming(
        db,
        { desde: primeroDelMes, hasta: finDelMes },
        { zona: ZONA_POR_OMISION }
      );
      assert(
        delMes.ultimoDiaConVentas !== null,
        "y dice cuál fue el último día con ventas",
        delMes.ultimoDiaConVentas
      );
      assert(
        typeof delMes.ultimoDiaConVentas === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(delMes.ultimoDiaConVentas),
        "como texto «aaaa-mm-dd», no como Date (familia D-018)",
        delMes.ultimoDiaConVentas
      );
      // EL FUTURO NO INVENTA VENTAS. Un rango de 2030 no puede traer un
      // último día con ventas de 2030.
      const futuro = await obtenerDatosReporteGrooming(
        db,
        { desde: "2030-01-01", hasta: "2030-12-31" },
        { zona: ZONA_POR_OMISION }
      );
      assert(
        futuro.lineas === 0,
        "un rango en el futuro no trae ninguna línea",
        futuro.lineas
      );
    });

  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(ok ? `\nTODO OK — ${total} aserciones` : `\nHUBO FALLOS — ${total} aserciones`);
  process.exit(ok ? 0 : 1);
}

void main();
