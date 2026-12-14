// Verificador del CLIENTE DE LA CUENTA en caja (defecto del 2026-12-01,
// cuenta #2703).
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_cliente_de_la_cuenta.ts
//
// SIN --transpile-only.
//
// VA POR LA RED, con un usuario real de Keycloak, y llama EXACTAMENTE
// los endpoints que la pantalla de cobro llama, en el mismo orden. Es
// deliberado: el defecto que esto cubre existió porque todo lo que
// cuelga del cliente estaba probado por API —donde el cliente se pasa
// como parámetro— y nadie probó el camino en que la pantalla lo elige.
//
// Lo que esto NO es: una prueba de navegador. No hay navegador en este
// entorno. Que el control exista, esté rotulado y llame al backend lo
// verifica `verificar_estado_asignable.ts` leyendo la pantalla; que el
// flujo funcione de punta a punta lo verifica esto. Las dos juntas
// cubren el defecto; ninguna de las dos reemplaza a alguien mirando la
// pantalla.
//
// LOS SEIS FLUJOS QUE PIDIÓ MIGUEL:
//
//   1. asociar un cliente y ver sus paquetes;
//   2. vender un paquete y cobrarlo;
//   3. usar una sesión y ver la línea en ₡0;
//   4. aplicar un beneficio de referido;
//   5. pagar con saldo a favor;
//   6. una cuenta que viene de una atención llega con su cliente.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  abrirCuenta,
  agregarCargo,
  descartarCuentaVacia,
  NoSePuedeDescartar,
} from "../ventas/cuentas";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { crearInvitacion } from "../invitaciones";
import { calificarYOtorgar } from "../fidelizacion/referidos";
import { generarCertificadoPrueba } from "../facturacion/certificadoPrueba";
import { guardarCredenciales } from "../facturacion/credenciales";
import { buscarUsuarioKeycloakPorEmail, eliminarUsuarioKeycloak } from "../keycloakAdmin";

const API = process.env.API_URL ?? "http://localhost:4000/api";
const PREFIJO = "probe-cliente-cuenta";
const CORREO = `${PREFIJO}-cajera@probe.test`;

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total++;
  console.log(`  ${cond ? "OK   " : "FALLO"}  ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

interface Respuesta {
  estado: number;
  cuerpo: Record<string, unknown>;
}

let token = "";

async function pedir(
  ruta: string,
  opciones: { metodo?: string; cuerpo?: unknown } = {}
): Promise<Respuesta> {
  const r = await fetch(`${API}${ruta}`, {
    method: opciones.metodo ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(opciones.cuerpo ? { "Content-Type": "application/json" } : {}),
    },
    body: opciones.cuerpo ? JSON.stringify(opciones.cuerpo) : undefined,
  });
  let cuerpo: Record<string, unknown> = {};
  try {
    cuerpo = (await r.json()) as Record<string, unknown>;
  } catch {
    cuerpo = {};
  }
  return { estado: r.status, cuerpo };
}

async function limpiar() {
  const u = await buscarUsuarioKeycloakPorEmail(CORREO).catch(() => null);
  if (u) await eliminarUsuarioKeycloak(u).catch(() => {});
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_cliente_de_la_cuenta");

  try {
    await fetch(`${API}/salud`);
  } catch {
    console.error(`No hay servidor en ${API}: fetch failed`);
    console.error("Esta prueba va POR LA RED a propósito. Levantá el backend y volvé a correrla.");
    process.exit(1);
  }

  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  // Los modulos reales del CHECK: no hay «caja» ni «fidelizacion»
  // sueltos —la caja es parte de ventas y la fidelizacion del CRM—.
  for (const m of ["ventas", "crm", "expediente", "inventario", "facturacion"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
       VALUES ($1,$2,'habilitado') ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }

  // EL EMISOR DE FACTURACION, porque cobrar emite un comprobante.
  //
  // No es decorado del fixture: sin emisor el cobro falla con «la
  // clinica no tiene configurado el emisor», y esa es justamente la
  // ultima milla del flujo que se esta probando. Mismo molde que
  // `verificar_ventas_caja.ts`, con un certificado de prueba generado.
  const emisorId = (
    await pool.query<{ id: string }>(
      `INSERT INTO fact_emisores (tenant_id, tipo_identificacion, numero_identificacion, nombre,
                                  codigo_actividad_economica, ubicacion_provincia, ubicacion_canton,
                                  ubicacion_distrito, ubicacion_otras_senas, correo,
                                  proveedor_sistemas, ambiente_activo)
       VALUES ($1,'02','3101777999','Clinica de Prueba Cliente S.A.','750000','1','01','01',
               '200 metros norte','probe@cuenta.test','3101999999','pruebas') RETURNING id`,
      [tenantId]
    )
  ).rows[0].id;
  const cert = generarCertificadoPrueba({ nombreComun: "PRUEBA CUENTA (FIRMA)" });
  await guardarCredenciales(pool, {
    tenantId,
    emisorId,
    ambiente: "pruebas",
    usuarioApi: "cpj-3-101-777999@stag.comprobanteselectronicos.go.cr",
    passwordApi: "clave",
    llaveP12: cert.p12,
    pinLlave: cert.pin,
  });

  try {
    // --- La cajera, con un token real -------------------------------
    //
    // Con los roles que la pantalla de cobro necesita de verdad: cobrar,
    // vender paquetes y ver la ficha del cliente. Un usuario desechable,
    // nunca uno existente.
    const inv = await crearInvitacion(
      pool,
      tenantId,
      `${PREFIJO} clínica`,
      null,
      CORREO,
      "Cajera de prueba",
      ["recepcion", "admin_clinica"]
    );
    if (!inv.ok) throw new Error(`no se pudo invitar: ${inv.motivo}`);
    const aceptada = await fetch(`${API}/invitaciones/${inv.invitacion.token}/aceptar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nombre: "Cajera de prueba", password: "PruebaCaja123!" }),
    });
    const sesion = (await aceptada.json()) as { access_token?: string; error?: string };
    if (!sesion.access_token) {
      throw new Error(`la invitación no devolvió token: ${sesion.error ?? "sin motivo"}`);
    }
    token = sesion.access_token;

    // --- El escenario, en la base -----------------------------------
    const base = await conAlcanceTenant(tenantId, async (db) => {
      const medico = await db.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, es_medico, colegiatura, password_hash)
         VALUES ($1,'Dra. de Caja',$2,true,'VET-CAJA','x') RETURNING id`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      );
      const quienRefiere = await db.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Quien refiere','88880001') RETURNING id`,
        [tenantId]
      );
      // La identificacion es «ambos o ninguno»: el tipo y el numero van
      // juntos, porque un numero sin tipo no se puede validar ni facturar.
      const cliente = await db.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono,
                                   tipo_identificacion_id, numero_identificacion)
         VALUES ($1,'Marta de la Cuenta','88880002',
                 (SELECT id FROM tipos_identificacion WHERE codigo = '01' LIMIT 1),
                 '111222333')
         RETURNING id`,
        [tenantId]
      );
      const paciente = await db.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
         VALUES ($1,$2,'Nubecita','Canino',1) RETURNING id`,
        [tenantId, cliente.rows[0].id]
      );
      // La bodega y la caja, que el cobro necesita.
      const bodega = await db.query<{ id: string }>(
        `INSERT INTO inv_bodegas (tenant_id, nombre, codigo, es_default)
         VALUES ($1,'Principal','PRIN',true) RETURNING id`,
        [tenantId]
      );
      const caja = await db.query<{ id: string }>(
        `INSERT INTO vta_cajas (tenant_id, nombre, bodega_id, activo)
         VALUES ($1,'Caja 1',$2,true) RETURNING id`,
        [tenantId, bodega.rows[0].id]
      );
      // El servicio que el paquete cubre.
      const servicio = await db.query<{ id: string }>(
        `INSERT INTO inv_servicios
           (tenant_id, codigo, nombre, precio, linea_negocio, activo, codigo_cabys)
         VALUES ($1,'SRV-BANO','Baño completo',12000,'grooming',true,'8312300000000')
         RETURNING id`,
        [tenantId]
      );
      return {
        medicoId: medico.rows[0].id,
        clienteId: cliente.rows[0].id,
        quienRefiereId: quienRefiere.rows[0].id,
        pacienteId: paciente.rows[0].id,
        cajaId: caja.rows[0].id,
        servicioId: servicio.rows[0].id,
      };
    });

    // La sesión de caja, por HTTP: es lo que hace el cajero al llegar.
    const abierta = await pedir("/ventas/sesiones", {
      metodo: "POST",
      cuerpo: { cajaId: base.cajaId, montoInicial: 50000 },
    });
    assert(abierta.estado === 201 || abierta.estado === 200, "la sesión de caja abre", abierta.estado);
    const sesionId = String((abierta.cuerpo as { id?: string }).id ?? "");

    // =================================================================
    // =================================================================
    // EL REFERIDO SE REGISTRA ANTES DE TODO LO DEMÁS.
    //
    // No es un detalle del orden: un referido es un cliente NUEVO, y
    // `registrar` rechaza con «ese cliente ya tenía historia en la
    // clínica» en cuanto tiene una cuenta o un cobro. Registrarlo
    // después de venderle un paquete probaría el rechazo, no el premio.
    //
    // El beneficio queda PENDIENTE acá y se gana con la primera compra
    // (sección 6).
    const config = await pedir("/fidelizacion/referidos/configuracion", {
      metodo: "POST",
      // La forma real de `ConfigReferidos`: el beneficio es un objeto
      // con su tipo, no dos campos planos.
      cuerpo: {
        activo: true,
        beneficioRefiere: { tipo: "credito", monto: 3000 },
        // 10 % y no 20: el tope de descuento de la clinica es 10 % y
        // guardar la configuracion lo valida. Es una regla del sistema
        // funcionando, no un limite de la prueba.
        beneficioReferido: { tipo: "descuento", porcentaje: 10 },
        montoMinimo: null,
        diasParaCalificar: 90,
        beneficioVenceDias: 180,
      },
    });
    assert(
      config.estado === 200 && (config.cuerpo as { activo?: boolean }).activo === true,
      "el programa de referidos se enciende y queda encendido",
      { estado: config.estado, cuerpo: config.cuerpo }
    );

    const registrado = await pedir("/fidelizacion/referidos/registrar", {
      metodo: "POST",
      cuerpo: { quienRefiereId: base.quienRefiereId, referidoId: base.clienteId },
    });
    // SE MIRA EL CUERPO Y NO SOLO EL CODIGO: `registrar` contesta 200
    // tambien cuando RECHAZA —«ese cliente ya esta registrado», «mismo
    // contacto»— con el motivo adentro. Afirmar sobre el 200 habria
    // dado por bueno un rechazo.
    assert(
      (registrado.cuerpo as { estado?: string }).estado === "pendiente",
      "se registra que a esta clienta la refirió otro, y queda pendiente de calificar",
      registrado.cuerpo
    );

    console.log("\n=== 1. Asociar un cliente a la cuenta y ver sus paquetes ===");

    // La cuenta nace SIN cliente: es la venta de mostrador, el caso del
    // defecto.
    const nueva = await pedir("/ventas/cuentas", {
      metodo: "POST",
      cuerpo: { sesionId },
    });
    const cuentaId = String((nueva.cuerpo as { id?: string }).id ?? "");
    assert(cuentaId !== "", "la cuenta de mostrador abre sin cliente", nueva.estado);

    const sinCliente = await pedir(`/ventas/cuentas/${cuentaId}`);
    assert(
      (sinCliente.cuerpo.cuenta as { propietario_id: string | null }).propietario_id === null,
      "y nace con el cliente en nulo, como la abre la pantalla",
      (sinCliente.cuerpo.cuenta as { propietario_id: string | null }).propietario_id
    );

    // EL BUSCADOR, por el nombre de la MASCOTA. Es lo que el prompt pide
    // y lo que una clínica usa: el cliente se nombra por su animal.
    //
    // PEGABA A `/facturacion/clientes`, que el 9 de diciembre se
    // ELIMINO. Vivia detras de `requiereModulo("facturacion")` y ese
    // modulo esta apagado en Medicavet y en la demo hasta enero, asi que
    // el buscador de cliente de cinco pantallas recibia 403 y mostraba
    // cero resultados. De quien es la cuenta no es una pregunta de
    // facturacion electronica.
    //
    // Este verificador lo habria atrapado el 8 de diciembre si hubiera
    // pegado al endpoint que usa la pantalla en vez de a uno que
    // funcionaba porque el verificador habilita todos los modulos.
    const porMascota = await pedir("/propietarios/buscar?q=Nubecita");
    const encontrados = (porMascota.cuerpo.propietarios ?? []) as Array<{
      id: string;
      nombre: string;
      paciente_coincide: string | null;
    }>;
    assert(
      encontrados.some((c) => c.id === base.clienteId),
      "SE ENCUENTRA AL CLIENTE POR EL NOMBRE DE SU MASCOTA",
      encontrados.map((c) => c.nombre)
    );
    assert(
      encontrados.find((c) => c.id === base.clienteId)?.paciente_coincide === "Nubecita",
      "y se dice por qué apareció: «dueño de Nubecita»",
      encontrados.find((c) => c.id === base.clienteId)?.paciente_coincide
    );

    // ASIGNARLO. Es el llamado que la pantalla había perdido.
    const asignado = await pedir(`/ventas/cuentas/${cuentaId}/cliente`, {
      metodo: "PATCH",
      cuerpo: { propietarioId: base.clienteId },
    });
    assert(asignado.estado === 200, "el cliente se asigna a la cuenta", asignado.estado);

    const releida = await pedir(`/ventas/cuentas/${cuentaId}`);
    const cuentaConCliente = releida.cuerpo.cuenta as {
      propietario_id: string | null;
      cliente_nombre: string | null;
    };
    assert(
      cuentaConCliente.propietario_id === base.clienteId &&
        cuentaConCliente.cliente_nombre === "Marta de la Cuenta",
      "QUEDA GUARDADO EN LA CUENTA: al recargar la pantalla sigue asociado",
      cuentaConCliente
    );

    const paquetesDelCliente = await pedir(`/fidelizacion/paquetes/cliente/${base.clienteId}`);
    assert(
      paquetesDelCliente.estado === 200 && Array.isArray(paquetesDelCliente.cuerpo.paquetes),
      "y se pueden pedir sus paquetes: es lo que la pantalla hace al elegirlo",
      paquetesDelCliente.estado
    );

    // =================================================================
    console.log("\n=== 2. Vender un paquete y cobrarlo ===");

    const plantilla = await pedir("/fidelizacion/paquetes/plantillas", {
      metodo: "POST",
      cuerpo: {
        codigo: "BANO5",
        nombre: "Cinco baños",
        categoria: "grooming",
        precio: 50000,
        alcance: "compartido",
        vigenciaDias: 180,
        vigenciaDesde: "compra",
        alVencer: "se_pierde",
        cancelacion: "completo",
        facturaAl: "vender",
        lineaNegocio: "grooming",
        // Hacienda lo exige en cada línea del comprobante, y el cargo
        // del paquete es una línea: sin esto la venta falla al cobrar.
        codigoCabys: "8312300000000",
        componentes: [{ etiqueta: "Baño completo", servicioId: base.servicioId, cantidad: 5 }],
      },
    });
    const plantillaId = String((plantilla.cuerpo as { id?: string }).id ?? "");
    assert(plantillaId !== "", "hay una plantilla de paquete para vender", plantilla.estado);

    const vendido = await pedir("/fidelizacion/paquetes/vender", {
      metodo: "POST",
      cuerpo: {
        plantillaId,
        cuentaId,
        propietarioId: base.clienteId,
        pacienteId: base.pacienteId,
        origen: "mostrador",
      },
    });
    assert(
      vendido.estado === 200 || vendido.estado === 201,
      "SE VENDE EL PAQUETE desde la caja, con el cliente de la cuenta",
      vendido.cuerpo
    );
    const paqueteId = String((vendido.cuerpo as { id?: string }).id ?? "");

    const conPaquete = await pedir(`/ventas/cuentas/${cuentaId}`);
    const cargosDelPaquete = (conPaquete.cuerpo.cargos ?? []) as Array<{
      descripcion: string;
      precio_unitario: string;
    }>;
    assert(
      cargosDelPaquete.some((c) => /baños/i.test(c.descripcion)),
      "y el paquete entra como línea de la cuenta, para cobrarse",
      cargosDelPaquete.map((c) => c.descripcion)
    );

    // =================================================================
    console.log("\n=== 3. Usar una sesión del paquete: la línea en ₡0 ===");

    const cargoServicio = await pedir(`/ventas/cuentas/${cuentaId}/cargos`, {
      metodo: "POST",
      cuerpo: {
        origen: "mostrador",
        servicioId: base.servicioId,
        pacienteId: base.pacienteId,
        cantidad: 1,
      },
    });
    const cargoId = String((cargoServicio.cuerpo as { id?: string }).id ?? "");
    assert(cargoId !== "", "se carga un baño a la cuenta", cargoServicio.estado);

    const cobertura = await pedir(
      `/fidelizacion/paquetes/cobertura?propietarioId=${base.clienteId}` +
        `&pacienteId=${base.pacienteId}&servicioId=${base.servicioId}`
    );
    // LA COBERTURA DICE QUÉ COMPONENTE DEL PAQUETE CUBRE LA LÍNEA, y es
    // de ahí de donde la pantalla saca el `componenteId`: un paquete de
    // cinco baños y tres consultas tiene dos componentes, y consumir sin
    // decir cuál sería adivinar.
    const cubre = ((cobertura.cuerpo.coberturas ?? []) as Array<{
      paqueteId: string;
      componenteId: string;
      cargoId: string | null;
    }>).find((c) => c.paqueteId === paqueteId);
    assert(
      cobertura.estado === 200 && cubre !== undefined,
      "el paquete del cliente cubre ese servicio: la pantalla lo ofrece",
      cobertura.cuerpo.coberturas
    );

    const consumido = await pedir("/fidelizacion/paquetes/consumir", {
      metodo: "POST",
      cuerpo: {
        paqueteId,
        componenteId: cubre?.componenteId,
        cargoId,
        pacienteId: base.pacienteId,
        cantidad: 1,
        servicioId: base.servicioId,
      },
    });
    assert(
      consumido.estado === 200,
      "se usa una sesión del paquete contra esa línea",
      consumido.cuerpo
    );

    const trasConsumo = await pedir(`/ventas/cuentas/${cuentaId}`);
    const enCero = ((trasConsumo.cuerpo.cargos ?? []) as Array<{
      id: string;
      precio_unitario: string;
      descripcion: string;
    }>).find((c) => c.id === cargoId);
    assert(
      Number(enCero?.precio_unitario) === 0,
      "Y LA LÍNEA QUEDA EN ₡0: ya estaba pagada con el paquete",
      enCero
    );

    // =================================================================
    console.log("\n=== 4. Pagar con saldo a favor ===");

    // El anticipo: plata que el cliente dejó antes. Se escribe por la
    // base porque su pantalla es otra; lo que se prueba acá es que la
    // caja la ENCUENTRE a partir del cliente de la cuenta.
    await conAlcanceTenant(tenantId, (db) =>
      db.query(
        // `vta_anticipos` no tiene columna `saldo`: el saldo a favor es
        // `monto - aplicado` sobre los que están `disponible`. Ver
        // `credito.ts::saldoAFavor` — un segundo lugar donde viviera el
        // saldo sería un segundo lugar donde se puede desincronizar.
        `INSERT INTO vta_anticipos
           (tenant_id, propietario_id, monto, aplicado, estado, motivo, medio, moneda,
            recibido_por)
         VALUES ($1,$2,40000,0,'disponible','Adelanto de prueba','01','CRC',$3)`,
        [tenantId, base.clienteId, base.medicoId]
      )
    );

    const corriente = await pedir(`/ventas/clientes/${base.clienteId}/cuenta-corriente`);
    assert(
      corriente.estado === 200 && Number(corriente.cuerpo.saldoAFavor ?? 0) === 40000,
      "LA CAJA VE EL SALDO A FAVOR del cliente de la cuenta",
      corriente.cuerpo.saldoAFavor
    );

    const totales = (await pedir(`/ventas/cuentas/${cuentaId}`)).cuerpo.totales as {
      total: number;
    };
    // SALDO A FAVOR MÁS EFECTIVO. Es el caso real —el saldo casi nunca
    // alcanza justo— y prueba algo que un pago de un medio solo no
    // prueba: que el anticipo conviva con otro medio en el mismo cobro.
    const conSaldo = Math.min(40000, Number(totales.total));
    const resto = Number(totales.total) - conSaldo;
    const medios: Array<Record<string, unknown>> = [
      { medio: "anticipo", moneda: "CRC", monto: conSaldo },
    ];
    if (resto > 0) medios.push({ medio: "01", moneda: "CRC", monto: resto });
    const cobrado = await pedir(`/ventas/cuentas/${cuentaId}/cobrar`, {
      metodo: "POST",
      cuerpo: { sesionId, tipoComprobante: "04", medios },
    });
    assert(
      cobrado.estado === 200 || cobrado.estado === 201,
      "SE COBRA CON EL SALDO A FAVOR: el medio de pago que el cliente en nulo volvía inusable",
      cobrado.cuerpo
    );

    const tras = await pedir(`/ventas/clientes/${base.clienteId}/cuenta-corriente`);
    assert(
      Number(tras.cuerpo.saldoAFavor ?? 0) < 40000,
      "y el saldo a favor bajó: la plata se usó de verdad",
      tras.cuerpo.saldoAFavor
    );

    // =================================================================
    console.log("\n=== 5. Una cuenta que viene de una atención llega con su cliente ===");

    const deLaAtencion = await pedir("/ventas/cuentas", {
      metodo: "POST",
      cuerpo: { propietarioId: base.clienteId, sesionId },
    });
    const cuentaAtencionId = String((deLaAtencion.cuerpo as { id?: string }).id ?? "");
    const cuentaAtencion = (await pedir(`/ventas/cuentas/${cuentaAtencionId}`)).cuerpo.cuenta as {
      propietario_id: string | null;
      cliente_nombre: string | null;
    };
    assert(
      cuentaAtencion.propietario_id === base.clienteId &&
        cuentaAtencion.cliente_nombre === "Marta de la Cuenta",
      "una cuenta abierta con su dueño LLEGA con el cliente puesto, sin tocar nada",
      cuentaAtencion
    );

    // Y la pantalla no lo puede perder: el invariante de la cuenta
    // única del cliente avisa en vez de repartir los cargos.
    const otraDelMismo = await pedir("/ventas/cuentas", { metodo: "POST", cuerpo: { sesionId } });
    const otraId = String((otraDelMismo.cuerpo as { id?: string }).id ?? "");
    const choque = await pedir(`/ventas/cuentas/${otraId}/cliente`, {
      metodo: "PATCH",
      cuerpo: { propietarioId: base.clienteId },
    });
    assert(
      choque.estado >= 400 && /ya tiene la cuenta/i.test(String(choque.cuerpo.error ?? "")),
      "y asignarle el mismo cliente a DOS cuentas abiertas se avisa, no se hace en silencio",
      choque.cuerpo.error
    );

    // «Venta sin cliente (contado)»: un caso legítimo, no un error.
    const sinNadie = await pedir(`/ventas/cuentas/${otraId}/cliente`, {
      metodo: "PATCH",
      cuerpo: { propietarioId: null },
    });
    assert(
      sinNadie.estado === 200,
      "«venta sin cliente (contado)» se guarda como tal: es un caso del mostrador",
      sinNadie.cuerpo
    );
    // =================================================================
    console.log("\n=== 6. Aplicar un beneficio de referido ===");

    // EL BENEFICIO NACE PENDIENTE Y SE GANA CON LA PRIMERA COMPRA.
    //
    // La calificacion va DESPUES del cobro —es la regla del 15b:
    // `calificarYOtorgar` busca un cobro aplicado del referido dentro
    // del plazo— y el REGISTRO va antes de todo, porque un referido es
    // un cliente NUEVO y `registrar` lo rechaza en cuanto tiene
    // historia. Las dos mitades no se pueden juntar: moverlas juntas
    // fue lo que hizo fallar esta seccion mientras se escribia.
    await conAlcanceTenant(tenantId, (db) => calificarYOtorgar(db, tenantId));

    const conBeneficios = await pedir(`/fidelizacion/paquetes/cliente/${base.clienteId}`);
    const beneficios = (conBeneficios.cuerpo.beneficios ?? []) as Array<{
      id: string;
      descripcion?: string;
    }>;
    assert(
      beneficios.length > 0,
      "LOS BENEFICIOS DEL CLIENTE LLEGAN A LA CAJA: es lo que el cliente en nulo tapaba",
      beneficios.length
    );

    if (beneficios.length > 0) {
      // Una cuenta NUEVA: la de antes se cerró con el cobro. Es también
      // el caso real —el beneficio se usa en la visita siguiente—.
      const siguiente = await pedir("/ventas/cuentas", {
        metodo: "POST",
        cuerpo: { propietarioId: base.clienteId, sesionId },
      });
      const cuentaSiguienteId = String((siguiente.cuerpo as { id?: string }).id ?? "");
      const otroCargo = await pedir(`/ventas/cuentas/${cuentaSiguienteId}/cargos`, {
        metodo: "POST",
        cuerpo: {
          origen: "servicio",
          servicioId: base.servicioId,
          pacienteId: base.pacienteId,
          cantidad: 1,
        },
      });
      const aplicado = await pedir(
        `/fidelizacion/referidos/beneficios/${beneficios[0].id}/aplicar`,
        {
          metodo: "POST",
          cuerpo: { cargoId: (otroCargo.cuerpo as { id?: string }).id },
        }
      );
      assert(
        aplicado.estado === 200,
        "y el beneficio se aplica a una línea de la cuenta",
        aplicado.cuerpo
      );
    }

    // =================================================================
    console.log("\n=== La cuenta que no llego a tener nada se descarta ===");
    // =================================================================
    //
    // Pedido de Medicavet: «no crear cuentas vacias». Medido en produccion
    // el 14 de diciembre: 2 cuentas abiertas sin un solo cargo, y ninguna
    // cobrada vacia. Cada una se lleva un numero del consecutivo y queda
    // en la lista de cuentas abiertas molestando a quien cobra.
    //
    // DESCARTAR NO ES CERRAR: cerrar es lo que hace el cobro, y una cuenta
    // cerrada en cero es una venta de cero que despues sale en los
    // reportes. Se borra, y su numero vuelve a estar disponible.
    await conAlcanceTenant(tenantId, async (db) => {
      const vacia = await abrirCuenta(db, tenantId, {});
      const r = await descartarCuentaVacia(db, tenantId, vacia.id);
      assert(r.numero === vacia.numero, "la cuenta vacia se descarta", r);
      const quedan = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM vta_cuentas WHERE id = $1`,
        [vacia.id]
      );
      assert(quedan.rows[0].n === "0", "y no queda la fila: se borra, no se cierra en cero");

      // EL NUMERO VUELVE. No hay nada fiscal en juego: el consecutivo de
      // vta_cuentas es interno y el de Hacienda es el del comprobante.
      const siguiente = await abrirCuenta(db, tenantId, {});
      assert(
        siguiente.numero === vacia.numero,
        "el numero vuelve a estar disponible: no se gasta uno por abrir y arrepentirse",
        { descartado: vacia.numero, siguiente: siguiente.numero }
      );

      // CON UN CARGO, NO. Y el mensaje dice cuantos y de que.
      const srv = await db.query<{ id: string }>(
        `SELECT id FROM inv_servicios WHERE tenant_id = $1 AND activo LIMIT 1`,
        [tenantId]
      );
      await agregarCargo(db, tenantId, {
        cuentaId: siguiente.id,
        servicioId: srv.rows[0].id,
        cantidad: 1,
        precioUnitario: 1000,
        origen: "mostrador",
      } as never);
      let motivo = "";
      try {
        await descartarCuentaVacia(db, tenantId, siguiente.id);
      } catch (e) {
        motivo = e instanceof NoSePuedeDescartar ? (e as Error).message : `otro error: ${String(e)}`;
      }
      assert(
        /no esta vacia|no está vacía/.test(motivo) && /1 cargos/.test(motivo),
        "con un cargo NO se descarta, y el mensaje dice cuantos y de que",
        motivo
      );

      // Y UNA COBRADA TAMPOCO, aunque no tenga cargos.
      await db.query(`UPDATE vta_cuentas SET estado = 'cobrada' WHERE id = $1`, [siguiente.id]);
      await db.query(`DELETE FROM vta_cargos WHERE cuenta_id = $1`, [siguiente.id]);
      let motivoCobrada = "";
      try {
        await descartarCuentaVacia(db, tenantId, siguiente.id);
      } catch (e) {
        motivoCobrada = e instanceof NoSePuedeDescartar ? (e as Error).message : String(e);
      }
      assert(
        /cobrada/.test(motivoCobrada),
        "una cuenta COBRADA no se descarta ni estando sin cargos: ya es parte de la historia",
        motivoCobrada
      );
      await db.query(`DELETE FROM vta_cuentas WHERE id = $1`, [siguiente.id]);
    });

  } finally {
    await limpiar();
    await pool.end();
  }

  console.log("\n" + (ok ? `TODO OK — ${total} aserciones.` : `HAY FALLOS — ${total} aserciones.`));
  process.exit(ok ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await limpiar().catch(() => {});
  process.exit(1);
});
