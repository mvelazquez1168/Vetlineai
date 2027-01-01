import { NextFunction, Request, Response, Router } from "express";
import { subidaEnMemoria } from "../almacenamiento/nombreSubido";
import { authenticate, withTenantClient } from "../middleware/auth";
import {
  itemsConCobertura,
  marcarItemConPaquete,
} from "../fidelizacion/paquetesEnAtencion";
import { exigirAlgunPermiso, exigirPermiso, soloPersonalDeLaClinica, tienePermiso } from "../permisos";
import {
  adendasDeAtencion,
  agregarAdenda,
  agregarProblema,
  alergiasDePaciente,
  avisosDeAlergia,
  cambiarEstadoProblema,
  ligarProblemaAAtencion,
  problemasDePaciente,
  registrarAlergia,
} from "../expediente/clinico";
import {
  analitosConHistoria,
  cambiarEstadoEstudio,
  cargarResultados,
  cerrarPendienteConResultado,
  estudiosDePaciente,
  estudiosSinVer,
  marcarEstudioVisto,
  solicitarEstudio,
  tendenciaDeAnalito,
} from "../expediente/laboratorio";
import {
  anularEstudio,
  editarEstudio,
  historialDelEstudio,
  quitarAdjunto,
} from "../expediente/estudioEdicion";
import {
  atenderHallazgo,
  groomingDePaciente,
  hallazgosPendientes,
  registrarGrooming,
} from "../expediente/grooming";
import {
  consentimiento,
  consentimientosDePaciente,
  firmarConsentimiento,
  guardarPlantilla,
  plantillas,
  prepararConsentimiento,
  sembrarPlantillasBase,
} from "../expediente/consentimientos";
import {
  consentimientoEnPdf,
  enviarConsentimientoAlCliente,
} from "../expediente/consentimientoPdf";
import { pedirFirmaADistancia } from "../expediente/firmaRemota";
import { opcionesParaAbrirCaso } from "../expediente/casoDesdeExpediente";
import { CasoNoPermitido, crearCasoDeVetlineAi } from "../casos/crearCaso";
import { documentosDePaciente, tiposDeDocumento } from "../expediente/documentos";
import { enLaClinicaAhora, deshacerSalida, marcarEstancia, registrarSalida } from "../expediente/estancia";
import { guardarBorrador, liberar, tomarOLatir } from "../expediente/borrador";
import { resumenDelExamen, tendenciaDeSignos } from "../expediente/examen";
import { examenEnPdf } from "../expediente/examenPdf";
import { atencionEnPdf } from "../expediente/atencionPdf";
import {
  resumenDeLaAtencion,
  resumenDeLaAtencionAnterior,
} from "../expediente/resumenAtencion";
import {
  abrirAtencion,
  atencionesIncompletas,
  CAMPOS_NUMERICOS,
  escalaDeCondicionCorporal,
  reglaDeCondicionCorporal,
  ConflictoDeVersionError,
  agregarDiagnostico,
  agregarItem,
  aplicarPlantilla,
  atencionCompleta,
  atencionEnCurso,
  avisosAlRecetar,
  cerrarAtencion,
  cuentaViva,
  guardarSoap,
  marcarSistema,
  quitarItem,
  resumenDelCierre,
} from "../expediente/atencion";
import { todosLosCatalogos } from "../expediente/catalogosClinicos";
import {
  emitirCertificadoVacunas,
  enviarCertificadoAlCliente,
} from "../expediente/certificadoVacunas";
import { puedeEnviar } from "../crm/consentimientos";
import { emitirNotificacion } from "../notificaciones";
import {
  AdjuntoNoDisponible,
  leerInforme,
  leerInformeAdjunto,
  SinInformeAdjunto,
} from "../expediente/labLectura";
import { almacenamientoPrivado } from "../almacenamiento";
import {
  CatalogoInvalido,
  agregarAnalito,
  asociarSinonimo,
  catalogoDeAnalitos,
  seriesDelPaciente,
} from "../expediente/labCatalogo";
import { llamarModeloLab, SinCreditoParaIa } from "../expediente/labModelo";
import {
  generarExplicacionCliente,
  generarInterpretacion,
  InterpretacionSinRevisar,
  interpretacionesDelEstudio,
  marcarExplicacionPublicada,
  NadaQueInterpretar,
  revisarInterpretacion,
  textoUtilizable,
  verInterpretacion,
} from "../expediente/labInterpretacion";

/**
 * El informe que se lee, en memoria y acotado.
 *
 * EN MEMORIA porque no se guarda: lo que se hace con el archivo es
 * leerlo y descartarlo —adjuntarlo es otro camino, el de `/archivos`—.
 * El tope de 15 MB es el mismo que usa el logo: un informe de
 * laboratorio pesa menos de uno, y lo que no cabe acá es un escaneo de
 * 200 páginas que además no se podría leer.
 */
const subirInforme = subidaEnMemoria({
  limits: { fileSize: 15 * 1024 * 1024 },
});
import {
  TipoClinico,
  estudiosDeAtencion,
  pedirEstudio,
  productosParaAtencion,
  protocolos,
  proximaSugerida,
  registrarHistorico,

} from "../expediente/preventivos";
import { enviarReceta, recetaDeAtencionEnPdf } from "../expediente/recetaPdf";
import {
  agregarLinea,
  quitarLinea,
  recetasAnteriores,
  repetirReceta,
  verReceta,
  confirmarLineasTranscritas,
  lineasSinConfirmar,
} from "../expediente/receta";
import {
  buscarEnHistoria,
  encabezadoDeExpediente,
  evolucion,
  fichaRacial,
  lineaDeTiempo,
} from "../expediente/resumen";
import {
  guardarValidacion,
  marcarObservacionRevisada,
  prepararValidacion,
  registrarConsumoDeValidacion,
  registrarValidacionEnLineaDeTiempo,
  validacionInsuficiente,
  validadorActivo,
} from "../expediente/validarRecetaDeLaConsulta";
import { mensajeRechazoGeneracion, verificarAntesDeGenerar } from "../tarifas";
import { conAlcanceTenant } from "../alcanceTenant";

// ---------------------------------------------------------------------
// API del EXPEDIENTE CLÍNICO (prompt 07, bloque A).
//
// PERMISOS, siguiendo la sección 1 del prompt ("lo clínico es del
// médico"):
//
//   * LEER el expediente: médico o administrador. La recepción necesita
//     el resumen, los preventivos y las alertas para atender el
//     teléfono.
//   * ESCRIBIR CONTENIDO CLÍNICO (problemas, alergias, adendas, cierre
//     de atención, laboratorio): SOLO médico. `soloMedico` lo impone.
//   * GROOMING: cualquiera del personal. Hoy el rol de groomer no
//     existe —el modelo de personas tiene médico y administrador— y
//     cuando el prompt 04 lo cree, este gate pasa a ser su permiso
//     nombrado. Está dicho acá para que ese día se encuentre.
//
// EL SALDO DEL CLIENTE en la franja de alertas va solo si quien mira es
// administrador: es un dato del cliente, no del paciente.
// ---------------------------------------------------------------------
export const expedienteRouter = Router();

expedienteRouter.use(authenticate, withTenantClient);

expedienteRouter.use(
  soloPersonalDeLaClinica(
  "El expediente clínico es del personal de la clínica."
)
);

// EL CONTENIDO CLÍNICO SE ESCRIBE CON SU PERMISO (prompt 04).
//
// `soloMedico` preguntaba por el booleano `es_medico`. Ahora pregunta
// por `expediente.escribir`, que en la matriz tiene el médico y nadie
// más —el mismo resultado de hoy—, con la diferencia de que los
// permisos clínicos están marcados **no configurables**: la clínica no
// puede dárselo a la recepción ni por error.
//
// Los tres permisos clínicos más finos se usan donde corresponden:
// firmar una atención, emitir una receta y registrar grooming. Existían
// en el catálogo del 04 y no los leía nadie.
const soloMedico = exigirPermiso("expediente.escribir");
/**
 * LO QUE SE COBRA LO PUEDE CARGAR LA RECEPCIÓN — prompt 18, §4.
 *
 * `atencion.cargar_items` viene APAGADO por omisión y se enciende por
 * rol. No es lo mismo que escribir el expediente: son los servicios y
 * los productos de la cuenta, con su precio, y cada ítem queda con
 * quién lo cargó. La receta NO entra acá: tiene su propia puerta, con
 * transcripción y confirmación del médico.
 */
const puedeCargarItems = exigirAlgunPermiso(["expediente.escribir", "atencion.cargar_items"]);
const puedeFirmar = exigirPermiso("expediente.firmar");
const puedeRecetar = exigirPermiso("receta.emitir");
const puedeGrooming = exigirPermiso("expediente.grooming");

function fallo(res: Response, err: unknown, contexto: string) {
  const e = err as { message?: string; code?: string };
  if (e.code && /^[0-9A-Z]{5}$/.test(e.code)) {
    console.error(contexto, err);
    return res.status(400).json({ error: e.message ?? "No se pudo completar la operación." });
  }
  res.status(400).json({ error: e.message ?? "No se pudo completar la operación." });
}

// =====================================================================
// EL EXPEDIENTE: encabezado, línea de tiempo, búsqueda, evolución
// =====================================================================
expedienteRouter.get("/pacientes/:id", async (req, res) => {
  try {
    res.json(
      await encabezadoDeExpediente(req.db!, req.params.id, {
        verSaldo: !!req.auth!.esAdminClinica,
      })
    );
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id");
  }
});

// ---------------------------------------------------------------------
// ABRIR UN CASO DE VETLINE AI DESDE EL EXPEDIENTE — el #79
//
// SOLO MÉDICOS. No es una cuestión de permisos finos: un caso de Vetline
// Ai lo abre quien va a razonar sobre el paciente, y el agente se
// asigna POR MÉDICO. Recepción no tiene agentes, así que para ella el
// botón no existiría igual; el gate explícito evita que el día que
// alguien le asigne un agente a una persona de recepción, la pantalla se
// le llene de botones que no le sirven.
// ---------------------------------------------------------------------
expedienteRouter.get("/pacientes/:id/caso-nuevo", async (req, res) => {
  if (!req.auth!.esMedico) {
    return res.status(403).json({ error: "Solo un médico abre un caso de Vetline Ai." });
  }
  try {
    res.json(
      await opcionesParaAbrirCaso(req.db!, {
        tenantId: req.auth!.tenantId!,
        pacienteId: req.params.id,
        personaId: req.auth!.userId,
      })
    );
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/caso-nuevo");
  }
});

/**
 * Crea el caso con el contexto clínico del expediente.
 *
 * NO DUPLICA LA CREACIÓN: llama a `crearCasoDeVetlineAi`, el mismo punto
 * que usa el wizard de «Nuevo caso», con sus seis comprobaciones.
 *
 * LO QUE AGREGA ES EL MOTIVO Y EL VÍNCULO: el motivo se arma con el
 * contexto del expediente —para que el médico no reescriba especie,
 * edad, peso, antecedentes y medicación— y el caso queda ligado a la
 * atención si se abrió desde una.
 */
expedienteRouter.post("/pacientes/:id/caso-nuevo", async (req, res) => {
  if (!req.auth!.esMedico) {
    return res.status(403).json({ error: "Solo un médico abre un caso de Vetline Ai." });
  }
  const agenteId = String(req.body?.agenteId ?? "");
  if (!agenteId) return res.status(400).json({ error: "Falta el agente." });

  try {
    const opciones = await opcionesParaAbrirCaso(req.db!, {
      tenantId: req.auth!.tenantId!,
      pacienteId: req.params.id,
      personaId: req.auth!.userId,
    });

    // EL CRÉDITO SE VUELVE A MIRAR ACÁ. La pantalla ya lo mostró, pero
    // entre que se dibujó el botón y el clic puede haberse agotado — y
    // el momento de decirlo es antes de crear el caso, no después de
    // que el médico escriba su primera pregunta.
    if (!opciones.credito.permitido) {
      return res.status(402).json({
        error: opciones.credito.motivo ?? "No hay crédito de IA disponible.",
      });
    }

    // EL MOTIVO: lo que el médico escribió, y si no escribió nada, el
    // motivo de consulta de la atención en curso. El contexto clínico va
    // aparte, como primer mensaje del caso: meterlo todo en `motivo`
    // dejaría la lista de casos con un párrafo de treinta líneas por
    // fila.
    const escrito = String(req.body?.motivo ?? "").trim();
    const motivo = escrito || "Caso abierto desde el expediente";

    const caso = await crearCasoDeVetlineAi(req.db!, {
      tenantId: req.auth!.tenantId!,
      personaId: req.auth!.userId,
      pacienteId: req.params.id,
      agenteId,
      motivo,
      atencionId: opciones.contexto.atencionAbiertaId,
    });

    res.status(201).json({
      caso,
      // EL CONTEXTO VIAJA DE VUELTA para que la pantalla lo mande como
      // primer mensaje del caso, por el camino que ya existe. Así el
      // consumo de IA pasa por el chat —con su registro de uso— y no por
      // una segunda puerta que nadie mide.
      contexto: opciones.contexto.texto,
      atencionId: opciones.contexto.atencionAbiertaId,
    });
  } catch (err) {
    if (err instanceof CasoNoPermitido) {
      return res.status(err.estado).json({ error: err.message });
    }
    fallo(res, err, "POST /expediente/pacientes/:id/caso-nuevo");
  }
});

expedienteRouter.get("/pacientes/:id/linea-de-tiempo", async (req, res) => {
  const q = req.query as Record<string, string | undefined>;
  try {
    res.json({
      eventos: await lineaDeTiempo(req.db!, req.params.id, {
        tipo: q.tipo || undefined,
        desde: q.desde || undefined,
        hasta: q.hasta || undefined,
        medicoId: q.medico || undefined,
      }),
    });
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/linea-de-tiempo");
  }
});

expedienteRouter.get("/pacientes/:id/buscar", async (req, res) => {
  try {
    res.json({
      coincidencias: await buscarEnHistoria(req.db!, req.params.id, String(req.query.q ?? "")),
    });
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/buscar");
  }
});

expedienteRouter.get("/pacientes/:id/evolucion", async (req, res) => {
  try {
    res.json({ puntos: await evolucion(req.db!, req.params.id) });
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/evolución");
  }
});

expedienteRouter.get("/pacientes/:id/ficha-racial", async (req, res) => {
  try {
    res.json(await fichaRacial(req.db!, req.params.id));
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/ficha-racial");
  }
});

// =====================================================================
// LISTA DE PROBLEMAS
// =====================================================================
expedienteRouter.get("/pacientes/:id/problemas", async (req, res) => {
  try {
    res.json({ problemas: await problemasDePaciente(req.db!, req.params.id) });
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/problemas");
  }
});

expedienteRouter.post("/pacientes/:id/problemas", soloMedico, async (req, res) => {
  try {
    res.status(201).json(
      await agregarProblema(req.db!, req.auth!.tenantId!, {
        ...req.body,
        pacienteId: req.params.id,
        personaId: req.auth!.userId,
      })
    );
  } catch (err) {
    fallo(res, err, "POST /expediente/pacientes/:id/problemas");
  }
});

expedienteRouter.put("/problemas/:id", soloMedico, async (req, res) => {
  try {
    await cambiarEstadoProblema(req.db!, req.auth!.tenantId!, req.params.id, req.body ?? {});
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "PUT /expediente/problemas/:id");
  }
});

expedienteRouter.post("/problemas/:id/atenciones", soloMedico, async (req, res) => {
  try {
    if (!req.body?.atencionId) return res.status(400).json({ error: "Falta la atención." });
    await ligarProblemaAAtencion(
      req.db!,
      req.auth!.tenantId!,
      req.params.id,
      req.body.atencionId
    );
    res.status(201).json({ ok: true });
  } catch (err) {
    fallo(res, err, "POST /expediente/problemas/:id/atenciones");
  }
});

// =====================================================================
// ALERGIAS
// =====================================================================
expedienteRouter.get("/pacientes/:id/alergias", async (req, res) => {
  try {
    res.json({ alergias: await alergiasDePaciente(req.db!, req.params.id) });
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/alergias");
  }
});

expedienteRouter.post("/pacientes/:id/alergias", soloMedico, async (req, res) => {
  try {
    res.status(201).json(
      await registrarAlergia(req.db!, req.auth!.tenantId!, {
        ...req.body,
        pacienteId: req.params.id,
        personaId: req.auth!.userId,
      })
    );
  } catch (err) {
    fallo(res, err, "POST /expediente/pacientes/:id/alergias");
  }
});

/**
 * `GET /pacientes/:id/avisos-alergia?nombre=&grupo=` — ¿es alérgico a
 * esto?
 *
 * Lo consulta la pantalla ANTES de confirmar una receta. Es una
 * consulta y no una validación que bloquee: la decisión de recetar
 * igual es del médico, y el aviso existe para que la tome sabiendo.
 */
expedienteRouter.get("/pacientes/:id/avisos-alergia", async (req, res) => {
  const q = req.query as Record<string, string | undefined>;
  try {
    res.json({
      avisos: await avisosDeAlergia(req.db!, req.params.id, {
        medicamentoId: q.medicamentoId || undefined,
        nombre: q.nombre || undefined,
        principioActivo: q.principioActivo || undefined,
        grupo: q.grupo || undefined,
      }),
    });
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/avisos-alergia");
  }
});

// =====================================================================
// ATENCIÓN: adendas
//
// EL CIERRE NO ESTÁ ACÁ. El bloque A tenía su propio
// `POST /atenciones/:id/cerrar` que solo firmaba, y al llegar el bloque
// B quedaron DOS rutas con la misma URL: Express atiende la primera, así
// que la pantalla nueva firmaba la atención y los cargos se quedaban
// afuera. Una atención cerrada sin su cuenta es plata que nadie va a
// cobrar. Ahora hay una sola, la de abajo, que hace el cierre completo.
// =====================================================================

expedienteRouter.get("/atenciones/:id/adendas", async (req, res) => {
  try {
    res.json({ adendas: await adendasDeAtencion(req.db!, req.params.id) });
  } catch (err) {
    fallo(res, err, "GET /expediente/atenciones/:id/adendas");
  }
});

expedienteRouter.post("/atenciones/:id/adendas", soloMedico, async (req, res) => {
  try {
    res.status(201).json(
      await agregarAdenda(req.db!, req.auth!.tenantId!, {
        ...req.body,
        atencionId: req.params.id,
        personaId: req.auth!.userId,
      })
    );
  } catch (err) {
    fallo(res, err, "POST /expediente/atenciones/:id/adendas");
  }
});

// =====================================================================
// LABORATORIO
// =====================================================================
expedienteRouter.get("/pacientes/:id/laboratorio", async (req, res) => {
  try {
    res.json({
      estudios: await estudiosDePaciente(req.db!, req.params.id),
      analitos: await analitosConHistoria(req.db!, req.params.id),
    });
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/laboratorio");
  }
});

/**
 * TODAS las series del paciente, en una llamada (§7).
 *
 * Reemplaza al par «lista de analitos + una llamada por botón»: para una
 * tabla de cuarenta analitos eso eran cuarenta viajes, y por eso la
 * pantalla mostraba botones en vez de una tabla.
 */
expedienteRouter.get("/pacientes/:id/laboratorio/analitica", async (req, res) => {
  try {
    res.json(await seriesDelPaciente(req.db!, req.auth!.tenantId!, req.params.id));
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/laboratorio/analitica");
  }
});

expedienteRouter.get("/pacientes/:id/laboratorio/tendencia/:codigo", async (req, res) => {
  try {
    res.json(await tendenciaDeAnalito(req.db!, req.params.id, req.params.codigo));
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/laboratorio/tendencia/:código");
  }
});

expedienteRouter.post("/pacientes/:id/laboratorio", soloMedico, async (req, res) => {
  try {
    res.status(201).json(
      await solicitarEstudio(req.db!, req.auth!.tenantId!, {
        ...req.body,
        pacienteId: req.params.id,
        personaId: req.auth!.userId,
      })
    );
  } catch (err) {
    fallo(res, err, "POST /expediente/pacientes/:id/laboratorio");
  }
});

// =====================================================================
// LECTURA E INTERPRETACIÓN CON IA (prompt 07e)
//
// TODO ES SOLO MÉDICO. El prompt es explícito: solo el rol médico pide,
// revisa y publica interpretaciones. No es una restricción de pantalla:
// quien firma una interpretación se hace responsable de ella.
// =====================================================================

/**
 * Lee un informe (PDF o CSV) y devuelve lo que llenará la revisión.
 *
 * NO PERSISTE NADA, y por eso es un POST que no crea un recurso: lo que
 * devuelve va a una pantalla donde el médico corrige antes de confirmar.
 * El archivo se adjunta por el camino de siempre (`/archivos`), aparte;
 * esto solo lee.
 */
expedienteRouter.post(
  "/laboratorio/:id/leer-informe",
  soloMedico,
  subirInforme.single("archivo"),
  async (req, res) => {
    try {
      const archivo = (req as unknown as { file?: { buffer: Buffer; originalname: string } }).file;
      if (!archivo) return res.status(400).json({ error: "Falta el archivo del informe." });

      const esp = await req.db!.query<{ especie: string | null; tipo_estudio: string }>(
        `SELECT p.especie, e.tipo_estudio
           FROM exp_estudios_lab e JOIN pacientes p ON p.id = e.paciente_id
          WHERE e.id = $1`,
        [req.params.id]
      );

      const resultado = await leerInforme(
        req.db!,
        {
          contenido: archivo.buffer,
          nombreArchivo: archivo.originalname,
          especie: esp.rows[0]?.especie ?? null,
          // CON EL TENANT, el catálogo trae los analitos propios de la
          // clínica y los sinónimos ya aprendidos (§4).
          tenantId: req.auth!.tenantId!,
          tipoEstudio: esp.rows[0]?.tipo_estudio ?? null,
        },
        (prompt) =>
          llamarModeloLab(
            req.db!,
            {
              tenantId: req.auth!.tenantId!,
              personaId: req.auth!.userId ?? null,
              funcion: "lectura_labs",
              // La lectura devuelve JSON con treinta analitos: con 1200
              // se corta a la mitad y el JSON queda inválido.
              maxTokens: 2500,
            },
            prompt
          )
      );
      res.json(resultado);
    } catch (err) {
      if (err instanceof SinCreditoParaIa) {
        return res.status(402).json({ error: err.message, motivo: err.motivo });
      }
      fallo(res, err, "POST /expediente/laboratorio/:id/leer-informe");
    }
  }
);

/**
 * Lee el informe QUE YA ESTÁ ADJUNTO al estudio (§2 de los ajustes del
 * 2026-11-30).
 *
 * EL DEFECTO QUE CIERRA: se registraba el estudio con su PDF y, para
 * leerlo, el sistema pedía **volver a subir el informe**. El archivo
 * estaba ahí —`archivos.estudio_lab_id`, desde la migración 123— y
 * nadie lo iba a buscar.
 *
 * NO DUPLICA LA LECTURA: llama al mismo `leerInforme` con el contenido
 * que saca del almacenamiento. Lo único distinto es de dónde salen los
 * bytes.
 */
expedienteRouter.post("/laboratorio/:id/leer-adjunto", soloMedico, async (req, res) => {
  try {
    const resultado = await leerInformeAdjunto(
      req.db!,
      req.auth!.tenantId!,
      req.params.id,
      (prompt) =>
        llamarModeloLab(
          req.db!,
          {
            tenantId: req.auth!.tenantId!,
            personaId: req.auth!.userId ?? null,
            funcion: "lectura_labs",
            maxTokens: 2500,
          },
          prompt
        )
    );
    res.json(resultado);
  } catch (err) {
    // LOS DOS «NO HAY ARCHIVO» SON 404 Y NO 500: no hay nada roto, falta
    // el informe. Los distingue el mensaje, que es lo que ve el médico.
    if (err instanceof SinInformeAdjunto || err instanceof AdjuntoNoDisponible) {
      return res.status(404).json({ error: err.message });
    }
    if (err instanceof SinCreditoParaIa) {
      return res.status(402).json({ error: err.message, motivo: err.motivo });
    }
    fallo(res, err, "POST /expediente/laboratorio/:id/leer-adjunto");
  }
});

// --- El catálogo de analitos (§3 y §4) --------------------------------

expedienteRouter.get("/laboratorio/catalogo", async (req, res) => {
  try {
    res.json({
      analitos: await catalogoDeAnalitos(
        req.db!,
        req.auth!.tenantId!,
        typeof req.query.especie === "string" ? req.query.especie : null
      ),
    });
  } catch (err) {
    fallo(res, err, "GET /expediente/laboratorio/catalogo");
  }
});

/**
 * Agregar un analito desde el modal de carga.
 *
 * NO ES SOLO MÉDICO: el §4 dice «pueden usarlo el médico o el
 * administrador». Quien carga un informe en el mostrador también
 * necesita poder resolver un nombre que el catálogo no tiene, y lo que
 * crea es una fila de catálogo, no un dato clínico.
 */
expedienteRouter.post("/laboratorio/catalogo", async (req, res) => {
  try {
    res.status(201).json(
      await agregarAnalito(req.db!, req.auth!.tenantId!, req.auth!.userId ?? null, {
        codigo: req.body?.codigo ?? null,
        nombre: String(req.body?.nombre ?? ""),
        tipoResultado: req.body?.tipoResultado ?? "numerico",
        unidad: req.body?.unidad ?? null,
        refMin: req.body?.refMin ?? null,
        refMax: req.body?.refMax ?? null,
        opciones: Array.isArray(req.body?.opciones) ? req.body.opciones : null,
        valorNormal: req.body?.valorNormal ?? null,
        grupo: req.body?.grupo ?? null,
        especie: req.body?.especie ?? null,
      })
    );
  } catch (err) {
    if (err instanceof CatalogoInvalido) {
      return res.status(400).json({ error: err.message });
    }
    fallo(res, err, "POST /expediente/laboratorio/catalogo");
  }
});

expedienteRouter.post("/laboratorio/catalogo/sinonimo", async (req, res) => {
  try {
    res.json(
      await asociarSinonimo(req.db!, req.auth!.tenantId!, req.auth!.userId ?? null, {
        analitoId: String(req.body?.analitoId ?? ""),
        texto: String(req.body?.texto ?? ""),
      })
    );
  } catch (err) {
    if (err instanceof CatalogoInvalido) {
      return res.status(400).json({ error: err.message });
    }
    fallo(res, err, "POST /expediente/laboratorio/catalogo/sinonimo");
  }
});

/** Pide la interpretación. Nace SIN REVISAR. */
expedienteRouter.post("/laboratorio/:id/interpretar", soloMedico, async (req, res) => {
  try {
    const i = await generarInterpretacion(
      req.db!,
      req.auth!.tenantId!,
      req.params.id,
      req.auth!.userId!,
      (prompt) =>
        llamarModeloLab(
          req.db!,
          {
            tenantId: req.auth!.tenantId!,
            personaId: req.auth!.userId ?? null,
            funcion: "interpretacion_labs",
            maxTokens: 1500,
          },
          prompt
        )
    );
    res.status(201).json({ interpretacion: i });
  } catch (err) {
    // SIN NADA QUE INTERPRETAR NO ES UN ERROR y no se cobró nada: se
    // responde 200 con el motivo y la lista de lo que quedó afuera, que
    // es lo que la pantalla tiene que mostrar.
    if (err instanceof NadaQueInterpretar) {
      return res.json({
        interpretacion: null,
        motivo: err.message,
        noInterpretados: err.noInterpretados,
      });
    }
    if (err instanceof SinCreditoParaIa) {
      return res.status(402).json({ error: err.message, motivo: err.motivo });
    }
    fallo(res, err, "POST /expediente/laboratorio/:id/interpretar");
  }
});

/** Las interpretaciones de un estudio, la más nueva primero. */
expedienteRouter.get("/laboratorio/:id/interpretaciones", soloMedico, async (req, res) => {
  try {
    res.json({
      interpretaciones: await interpretacionesDelEstudio(
        req.db!,
        req.auth!.tenantId!,
        req.params.id
      ),
    });
  } catch (err) {
    fallo(res, err, "GET /expediente/laboratorio/:id/interpretaciones");
  }
});

/** Guarda el texto editado y la marca revisada. Idempotente en el revisor. */
expedienteRouter.post(
  "/laboratorio/interpretaciones/:intId/revisar",
  soloMedico,
  async (req, res) => {
    try {
      const texto = String(req.body?.texto ?? "").trim();
      if (!texto) {
        return res.status(400).json({ error: "Falta el texto revisado." });
      }
      const i = await revisarInterpretacion(
        req.db!,
        req.auth!.tenantId!,
        req.params.intId,
        req.auth!.userId!,
        texto
      );
      if (!i) return res.status(404).json({ error: "Esa interpretación no existe." });
      res.json({ interpretacion: i });
    } catch (err) {
      fallo(res, err, "POST /expediente/laboratorio/interpretaciones/:intId/revisar");
    }
  }
);

/** Genera la explicación para el dueño. Exige que esté revisada. */
expedienteRouter.post(
  "/laboratorio/interpretaciones/:intId/explicacion",
  soloMedico,
  async (req, res) => {
    try {
      const i = await generarExplicacionCliente(
        req.db!,
        req.auth!.tenantId!,
        req.params.intId,
        (prompt) =>
          llamarModeloLab(
            req.db!,
            {
              tenantId: req.auth!.tenantId!,
              personaId: req.auth!.userId ?? null,
              funcion: "explicacion_cliente_labs",
              maxTokens: 600,
            },
            prompt
          )
      );
      if (!i) return res.status(404).json({ error: "Esa interpretación no existe." });
      res.json({ interpretacion: i });
    } catch (err) {
      if (err instanceof InterpretacionSinRevisar) {
        return res.status(409).json({ error: err.message });
      }
      if (err instanceof SinCreditoParaIa) {
        return res.status(402).json({ error: err.message, motivo: err.motivo });
      }
      fallo(res, err, "POST /expediente/laboratorio/interpretaciones/:intId/explicacion");
    }
  }
);

/**
 * Le publica la explicación al dueño.
 *
 * POR EL MECANISMO ÚNICO: `puedeEnviar()` decide y `emitirNotificacion`
 * despacha (contrato C4 de los pilares). Hasta que exista la app del
 * cliente del 17, esto es el canal.
 */
expedienteRouter.post(
  "/laboratorio/interpretaciones/:intId/publicar",
  soloMedico,
  async (req, res) => {
    try {
      const i = await verInterpretacion(req.db!, req.auth!.tenantId!, req.params.intId);
      if (!i) return res.status(404).json({ error: "Esa interpretación no existe." });
      // Exige revisada: lanza si no lo está.
      textoUtilizable(i);
      if (!i.explicacion_cliente) {
        return res.status(409).json({
          error: "Primero genere la explicación para el dueño, y léala antes de publicarla.",
        });
      }

      const datos = await req.db!.query<{
        paciente_id: string;
        propietario_id: string | null;
        paciente: string;
      }>(
        `SELECT p.id AS paciente_id, p.propietario_id, p.nombre AS paciente
           FROM exp_lab_interpretaciones li JOIN pacientes p ON p.id = li.paciente_id
          WHERE li.id = $1`,
        [req.params.intId]
      );
      const d = datos.rows[0];
      if (!d?.propietario_id) {
        return res.status(409).json({
          error: "El paciente no tiene un cliente asociado: no hay a quién publicárselo.",
        });
      }

      const veredicto = await puedeEnviar(req.db!, {
        tenantId: req.auth!.tenantId!,
        propietarioId: d.propietario_id,
        pacienteId: d.paciente_id,
        finalidad: "salud",
        tipo: "resultado_laboratorio",
      });
      if (!veredicto.puede) {
        return res.status(409).json({
          error: `No se le puede escribir al cliente: ${veredicto.explicacion ?? veredicto.motivo}. Entrégueselo en mano.`,
        });
      }

      await emitirNotificacion(req.db!, {
        tenantId: req.auth!.tenantId!,
        tipo: "resultado_laboratorio",
        destinatarioTipo: "propietario",
        destinatarioId: d.propietario_id,
        pacienteId: d.paciente_id,
        asunto: `Resultado del laboratorio de ${d.paciente}`,
        contenido: i.explicacion_cliente,
        datosCorreo: {
          nombrePaciente: d.paciente,
          texto: i.explicacion_cliente,
        },
      });
      await marcarExplicacionPublicada(req.db!, req.auth!.tenantId!, req.params.intId);
      res.json({ publicada: true });
    } catch (err) {
      if (err instanceof InterpretacionSinRevisar) {
        return res.status(409).json({ error: err.message });
      }
      fallo(res, err, "POST /expediente/laboratorio/interpretaciones/:intId/publicar");
    }
  }
);

expedienteRouter.put("/laboratorio/:id/estado", soloMedico, async (req, res) => {
  try {
    await cambiarEstadoEstudio(req.db!, req.params.id, req.body?.estado);
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "PUT /expediente/laboratorio/:id/estado");
  }
});

expedienteRouter.post("/laboratorio/:id/resultados", soloMedico, async (req, res) => {
  const b = req.body ?? {};
  try {
    if (!Array.isArray(b.resultados) || b.resultados.length === 0) {
      return res.status(400).json({ error: "No hay resultados que cargar." });
    }
    const cargado = await cargarResultados(
      req.db!,
      req.auth!.tenantId!,
      req.params.id,
      b.resultados,
      { fechaMuestra: b.fechaMuestra, observaciones: b.observaciones }
    );

    // INTERPRETAR AL CONFIRMAR, SI LA CLÍNICA LO PIDIÓ (07e, §2).
    //
    // DESACTIVADO POR DEFECTO (migración 180): una llamada al modelo por
    // cada estudio confirmado es plata que la clínica no pidió gastar.
    //
    // Y SI FALLA, NO FALLA LA CARGA. Los resultados ya están guardados y
    // son el dato clínico; la interpretación es apoyo. Que no haya
    // crédito, o que el modelo no conteste, no puede hacer que el médico
    // crea que no se cargó el laboratorio.
    let interpretacionAutomatica: string | null = null;
    try {
      const flag = await req.db!.query<{ activo: boolean }>(
        `SELECT lab_interpretar_al_confirmar AS activo
           FROM exp_parametros_clinicos WHERE tenant_id = $1`,
        [req.auth!.tenantId!]
      );
      if (flag.rows[0]?.activo) {
        const i = await generarInterpretacion(
          req.db!,
          req.auth!.tenantId!,
          req.params.id,
          req.auth!.userId!,
          (prompt) =>
            llamarModeloLab(
              req.db!,
              {
                tenantId: req.auth!.tenantId!,
                personaId: req.auth!.userId ?? null,
                funcion: "interpretacion_labs",
                maxTokens: 1500,
              },
              prompt
            )
        );
        interpretacionAutomatica = i.id;
      }
    } catch (err) {
      console.warn(
        "[laboratorio] la interpretación automática no salió (los resultados sí se cargaron):",
        err instanceof Error ? err.message : err
      );
    }

    res.json({ ...cargado, interpretacionAutomatica });
  } catch (err) {
    fallo(res, err, "POST /expediente/laboratorio/:id/resultados");
  }
});

/**
 * Cerrar un pendiente con su resultado (anexo 07-03, A6).
 *
 * Los archivos se suben aparte, por `POST /api/archivos` con
 * `estudioLabId`: el punto de subida del sistema es uno solo.
 */
expedienteRouter.post("/laboratorio/:id/resultado", soloMedico, async (req, res) => {
  try {
    await cerrarPendienteConResultado(req.db!, req.auth!.tenantId!, req.params.id, {
      fechaMuestra: req.body?.fechaMuestra ?? null,
      observaciones: req.body?.observaciones ?? null,
    });
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "POST /expediente/laboratorio/:id/resultado");
  }
});

expedienteRouter.post("/laboratorio/:id/visto", soloMedico, async (req, res) => {
  try {
    await marcarEstudioVisto(req.db!, req.params.id, req.auth!.userId!);
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "POST /expediente/laboratorio/:id/visto");
  }
});

// --- LOS MEDICOS DE LA CLINICA ---------------------------------------
//
// No existia un endpoint de «listar medicos» que un medico pudiera
// llamar: el unico era GET /admin/medicos, solo para administradores.
// El frontend lo rodeaba derivando la lista de GET /horarios, con un
// comentario que decia que era un rodeo —y que deja afuera a cualquier
// medico sin horario configurado—.
//
// Hace falta de verdad en el selector «Medico que lo pidio» al corregir
// un estudio: quien corrige suele ser el medico, y el desplegable le
// salia vacio (403 en la consola).
//
// Devuelve id y nombre, nada mas: no es la pantalla de personal.

expedienteRouter.get('/medicos', async (req, res) => {
  try {
    const r = await req.db!.query(
      `SELECT id, nombre FROM personas
        WHERE tenant_id = $1 AND es_medico AND estado = 'activo'
        ORDER BY nombre`,
      [req.auth!.tenantId!]
    );
    res.json({ medicos: r.rows });
  } catch (err) {
    fallo(res, err, 'GET /expediente/medicos');
  }
});

// --- CORREGIR UN ESTUDIO CARGADO (puntos del 2026-12-08) -------------
//
// La puerta NO es `soloMedico`: un administrador de la clínica también
// corrige y anula, y quién puede tocar CADA estudio lo resuelve
// `estudioEdicion` (el médico que lo cargó, o un administrador). Poner
// `soloMedico` acá dejaría afuera justamente a quien arregla lo que el
// médico no puede.

expedienteRouter.patch('/laboratorio/:id', async (req, res) => {
  try {
    res.json(
      await editarEstudio(req.db!, req.params.id, req.body ?? {}, {
        personaId: req.auth!.userId!,
        esAdminClinica: !!req.auth!.esAdminClinica,
      })
    );
  } catch (err) {
    fallo(res, err, 'PATCH /expediente/laboratorio/:id');
  }
});

expedienteRouter.post('/laboratorio/:id/anular', async (req, res) => {
  try {
    await anularEstudio(req.db!, req.params.id, req.body?.motivo ?? '', {
      personaId: req.auth!.userId!,
      esAdminClinica: !!req.auth!.esAdminClinica,
    });
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, 'POST /expediente/laboratorio/:id/anular');
  }
});

expedienteRouter.get('/laboratorio/:id/cambios', async (req, res) => {
  try {
    res.json({ cambios: await historialDelEstudio(req.db!, req.params.id) });
  } catch (err) {
    fallo(res, err, 'GET /expediente/laboratorio/:id/cambios');
  }
});

expedienteRouter.delete('/laboratorio/:id/adjuntos/:archivoId', async (req, res) => {
  try {
    await quitarAdjunto(req.db!, req.params.id, req.params.archivoId, {
      personaId: req.auth!.userId!,
      esAdminClinica: !!req.auth!.esAdminClinica,
    });
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, 'DELETE /expediente/laboratorio/:id/adjuntos/:archivoId');
  }
});

/** Los resultados que llegaron y nadie miró: el aviso al médico. */
expedienteRouter.get("/laboratorio/sin-ver", async (req, res) => {
  try {
    res.json({ estudios: await estudiosSinVer(req.db!) });
  } catch (err) {
    fallo(res, err, "GET /expediente/laboratorio/sin-ver");
  }
});

// =====================================================================
// GROOMING
// =====================================================================
expedienteRouter.get("/pacientes/:id/grooming", async (req, res) => {
  try {
    res.json({ grooming: await groomingDePaciente(req.db!, req.params.id) });
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/grooming");
  }
});

expedienteRouter.post("/pacientes/:id/grooming", async (req, res) => {
  try {
    res.status(201).json(
      await registrarGrooming(req.db!, req.auth!.tenantId!, {
        ...req.body,
        pacienteId: req.params.id,
        groomerId: req.body?.groomerId ?? req.auth!.userId,
      })
    );
  } catch (err) {
    fallo(res, err, "POST /expediente/pacientes/:id/grooming");
  }
});

expedienteRouter.get("/grooming/hallazgos", async (req, res) => {
  try {
    res.json({
      hallazgos: await hallazgosPendientes(
        req.db!,
        (req.query.paciente as string) || undefined
      ),
    });
  } catch (err) {
    fallo(res, err, "GET /expediente/grooming/hallazgos");
  }
});

expedienteRouter.post("/grooming/hallazgos/:id/atender", puedeGrooming, async (req, res) => {
  try {
    await atenderHallazgo(req.db!, req.params.id, req.auth!.userId!, req.body?.atencionId);
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "POST /expediente/grooming/hallazgos/:id/atender");
  }
});

// =====================================================================
// CONSENTIMIENTOS
// =====================================================================
expedienteRouter.get("/consentimientos/plantillas", async (req, res) => {
  try {
    res.json({ plantillas: await plantillas(req.db!, req.auth!.tenantId!) });
  } catch (err) {
    fallo(res, err, "GET /expediente/consentimientos/plantillas");
  }
});

expedienteRouter.post("/consentimientos/plantillas", async (req, res) => {
  try {
    res.status(201).json(await guardarPlantilla(req.db!, req.auth!.tenantId!, req.body ?? {}));
  } catch (err) {
    fallo(res, err, "POST /expediente/consentimientos/plantillas");
  }
});

/** Siembra las cuatro plantillas base. Idempotente. */
expedienteRouter.post("/consentimientos/plantillas/base", async (req, res) => {
  try {
    res.json(await sembrarPlantillasBase(req.db!, req.auth!.tenantId!));
  } catch (err) {
    fallo(res, err, "POST /expediente/consentimientos/plantillas/base");
  }
});

expedienteRouter.get("/pacientes/:id/consentimientos", async (req, res) => {
  try {
    res.json({ consentimientos: await consentimientosDePaciente(req.db!, req.params.id) });
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/consentimientos");
  }
});

/** El texto ya resuelto, para mostrarlo antes de firmar. */
expedienteRouter.get("/pacientes/:id/consentimientos/preparar", async (req, res) => {
  try {
    res.json(
      await prepararConsentimiento(req.db!, req.auth!.tenantId!, {
        plantillaId: String(req.query.plantilla ?? ""),
        pacienteId: req.params.id,
        procedimiento: (req.query.procedimiento as string) || undefined,
        medicoId: req.auth!.esMedico ? req.auth!.userId : undefined,
      })
    );
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/consentimientos/preparar");
  }
});

expedienteRouter.post("/pacientes/:id/consentimientos", async (req, res) => {
  try {
    const firmado = await firmarConsentimiento(
      req.db!,
      req.auth!.tenantId!,
      { ...req.body, pacienteId: req.params.id },
      {
        // LA EVIDENCIA SE TOMA DEL SERVIDOR, no del cuerpo: el
        // dispositivo y la IP los pone la solicitud, y el testigo es
        // quien está con la sesión abierta. Si vinieran en el cuerpo,
        // serían tres datos que el navegador puede inventar.
        relacion: req.body?.relacion,
        autorizadoPor: req.body?.autorizadoPor,
        dispositivo: req.get("user-agent") ?? null,
        ip: req.ip ?? null,
        testigoId: req.auth!.userId,
      }
    );

    // EL PDF SE LE MANDA AL CLIENTE, si se le puede escribir. No se
    // frena la firma si el envío no se puede hacer: el consentimiento
    // ya está firmado y el documento se puede imprimir.
    let envio: { enviado: boolean; motivo?: string } = { enviado: false };
    try {
      const c = await consentimiento(req.db!, firmado.id);
      const pac = await req.db!.query<{ propietario_id: string | null; nombre: string }>(
        `SELECT propietario_id, nombre FROM pacientes WHERE id = $1`,
        [req.params.id]
      );
      envio = await enviarConsentimientoAlCliente(req.db!, req.auth!.tenantId!, {
        consentimientoId: firmado.id,
        pacienteId: req.params.id,
        propietarioId: pac.rows[0]?.propietario_id ?? null,
        titulo: c.titulo,
        pacienteNombre: pac.rows[0]?.nombre ?? "",
      });
    } catch (err) {
      console.error("[consentimientos] no se pudo enviar el PDF al cliente", err);
      envio = { enviado: false, motivo: "No se pudo enviar el correo." };
    }

    res.status(201).json({ ...firmado, envio });
  } catch (err) {
    fallo(res, err, "POST /expediente/pacientes/:id/consentimientos");
  }
});

// EL PDF DEL CONSENTIMIENTO, con el texto, la firma, la evidencia y la
// huella. Se genera al vuelo: el documento es reproducible desde la
// fila, y guardar una copia sería un segundo original.
// --- IMÁGENES Y DOCUMENTOS (revisión del 2026-11-27) -------------

/** El catálogo de tipos de documento de la clínica. */
expedienteRouter.get("/tipos-documento", async (req, res) => {
  try {
    res.json({ tipos: await tiposDeDocumento(req.db!, req.auth!.tenantId!) });
  } catch (err) {
    fallo(res, err, "GET /expediente/tipos-documento");
  }
});

/** La galería del paciente, con sus filtros y el origen de cada cosa. */
expedienteRouter.get("/pacientes/:id/documentos", async (req, res) => {
  try {
    res.json({
      documentos: await documentosDePaciente(req.db!, req.params.id, {
        tipo: (req.query.tipo as string) || undefined,
        desde: (req.query.desde as string) || undefined,
        hasta: (req.query.hasta as string) || undefined,
      }),
    });
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/documentos");
  }
});

expedienteRouter.get("/consentimientos/:id/pdf", async (req, res) => {
  try {
    const c = await consentimiento(req.db!, req.params.id);
    const pdf = await consentimientoEnPdf(req.db!, req.auth!.tenantId!, c as never);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="consentimiento-${req.params.id.slice(0, 8)}.pdf"`
    );
    res.send(pdf);
  } catch (err) {
    fallo(res, err, "GET /expediente/consentimientos/:id/pdf");
  }
});

// FIRMA A DISTANCIA: se le manda el enlace al cliente.
expedienteRouter.post("/pacientes/:id/consentimientos/a-distancia", async (req, res) => {
  try {
    const r = await pedirFirmaADistancia(req.db!, req.auth!.tenantId!, {
      pacienteId: req.params.id,
      plantillaId: req.body?.plantillaId ?? null,
      atencionId: req.body?.atencionId ?? null,
      titulo: req.body?.titulo,
      texto: req.body?.texto,
      canal: req.body?.canal,
      solicitadoPor: req.auth!.userId,
    });
    // EL ENLACE NO SE DEVUELVE a la pantalla: el que tiene que abrirlo
    // es el cliente, por su canal. Devolverlo acá invitaría a que
    // alguien lo abra desde el mostrador y firme por él, que es
    // exactamente lo que la firma a distancia tiene que evitar.
    res.status(201).json({
      id: r.id,
      canal: r.canal,
      destino: `…${r.destino.slice(-4)}`,
      vence: r.vence,
    });
  } catch (err) {
    fallo(res, err, "POST /expediente/pacientes/:id/consentimientos/a-distancia");
  }
});

expedienteRouter.get("/consentimientos/:id", async (req, res) => {
  try {
    res.json({ consentimiento: await consentimiento(req.db!, req.params.id) });
  } catch (err) {
    fallo(res, err, "GET /expediente/consentimientos/:id");
  }
});

// =====================================================================
// LA ATENCIÓN QUE GENERA CARGOS — bloque B
//
// Todo acá es `soloMedico`: registrar lo que pasó en una consulta y
// firmarlo es un acto clínico. La única lectura abierta a la
// administración es la cuenta viva, que la recepción necesita para
// decirle al cliente cuánto va a pagar.
// =====================================================================

expedienteRouter.post("/atenciones", soloMedico, async (req, res) => {
  try {
    const atencion = await abrirAtencion(req.db!, req.auth!.tenantId!, {
      ...req.body,
      medicoId: req.auth!.userId,
    });
    res.status(atencion.creada ? 201 : 200).json({ atencion });
  } catch (err) {
    fallo(res, err, "POST /expediente/atenciones");
  }
});

/**
 * ¿Hay una atención empezada de este paciente? Va ANTES de
 * `/atenciones/:id` por el orden de rutas de Express: con el orden al
 * revés, "plantillas" entraría como un id.
 */
expedienteRouter.get("/pacientes/:id/atencion-en-curso", async (req, res) => {
  try {
    const id = await atencionEnCurso(req.db!, req.params.id);
    res.json({ atencionId: id, detalle: id ? await atencionCompleta(req.db!, id) : null });
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/atención-en-curso");
  }
});

// ---------------------------------------------------------------------
// LOS TIPOS DE CONSULTA SALEN DEL MISMO CATÁLOGO QUE LOS MOTIVOS
// ---------------------------------------------------------------------
//
// Antes esta ruta devolvía las PLANTILLAS, y la pantalla usaba sus
// códigos como si fueran la lista de tipos de consulta. Al lado vivía el
// catálogo `motivo_consulta`, editable por la clínica y sin un solo
// lector. Dos listas para lo mismo, y ya divergidas: `urgencia` en una,
// `emergencia` en la otra (lo unifica la migración 291).
//
// Ahora la lista es el catálogo, y la plantilla es un atributo de cada
// entrada: `plantilla_id` dice si ese tipo precarga sistemas y textos, o
// si abre la atención en blanco. Un motivo sin plantilla es válido.
//
// Se devuelve también como `plantillas` --el nombre viejo-- para no
// romper ninguna pantalla que todavía lo pida; las dos claves son el
// MISMO arreglo, no dos consultas.
expedienteRouter.get("/atenciones/tipos-de-consulta", async (req, res) => {
  try {
    const r = await req.db!.query(
      `SELECT c.codigo AS tipo_consulta,
              c.etiqueta AS nombre,
              c.orden,
              p.id AS plantilla_id,
              COALESCE(p.sistemas, '{}') AS sistemas,
              p.id IS NOT NULL AS tiene_plantilla
         FROM exp_catalogos_clinicos c
         LEFT JOIN LATERAL (
           SELECT pa.id, pa.sistemas
             FROM exp_plantillas_atencion pa
            WHERE pa.tipo_consulta = c.codigo AND pa.activo
            ORDER BY (pa.tenant_id IS NOT NULL) DESC
            LIMIT 1
         ) p ON true
        WHERE c.tipo = 'motivo_consulta'
          AND c.activo
          AND (c.tenant_id IS NOT NULL
               OR NOT EXISTS (SELECT 1 FROM exp_catalogos_clinicos propio
                               WHERE propio.tipo = 'motivo_consulta'
                                 AND propio.tenant_id IS NOT NULL
                                 AND propio.activo))
        ORDER BY c.orden, c.etiqueta`
    );
    res.json({ tipos: r.rows, plantillas: r.rows });
  } catch (err) {
    fallo(res, err, "GET /expediente/atenciones/tipos-de-consulta");
  }
});

/**
 * LAS CONSULTAS CERRADAS A MEDIO LLENAR — D-042.
 *
 * VA ANTES DE `/atenciones/:id`, Y ESTO NO ES UN DETALLE DE ESTILO.
 * Express resuelve por ORDEN DE REGISTRO, así que con esta ruta
 * declarada después, «incompletas» entra como `:id`, se intenta leer
 * como uuid y la pantalla muestra
 * «invalid input syntax for type uuid: "incompletas"» sobre una lista
 * vacía. Pasó: se desplegó así y estuvo roto en producción.
 *
 * El comentario que lo advertía ya existía —debajo de la ruta que
 * tapaba—, lo cual no sirvió de nada: por eso ahora lo comprueba
 * `verificar_rutas_unicas`.
 *
 * No es soloMedico: quien arquea el armario de controlados y quien
 * revisa la calidad del expediente no siempre es quien atiende.
 */
expedienteRouter.get("/atenciones/incompletas", async (req, res) => {
  try {
    res.json({
      atenciones: await atencionesIncompletas(req.db!, {
        desde: typeof req.query.desde === "string" ? req.query.desde : null,
        soloControlados: req.query.soloControlados === "true",
      }),
    });
  } catch (err) {
    fallo(res, err, "GET /expediente/atenciones/incompletas");
  }
});

expedienteRouter.get("/atenciones/:id", async (req, res) => {
  try {
    res.json(await atencionCompleta(req.db!, req.params.id));
  } catch (err) {
    fallo(res, err, "GET /expediente/atenciones/:id");
  }
});

/**
 * Guardado automático del SOAP. La pantalla manda solo lo que cambió, y
 * esto no exige nada: una atención a medio escribir es el estado normal
 * de una consulta en curso.
 */
expedienteRouter.patch("/atenciones/:id", soloMedico, async (req, res) => {
  try {
    // `version` es opcional para no romper a nadie: el cliente que no
    // la manda escribe como antes. La pantalla de la atencion si la
    // manda (anexo 07-03, A4).
    const { version, ...campos } = (req.body ?? {}) as Record<string, unknown>;
    const r = await guardarSoap(
      req.db!,
      req.params.id,
      campos,
      typeof version === "number" ? version : undefined,
      // QUIÉN GUARDA. Sin esto, dos pestañas de la misma persona se
      // bloquean entre sí para siempre (incidente del 16/12).
      req.auth!.userId
    );
    res.json({ guardado: true, ...r });
  } catch (err) {
    if (err instanceof ConflictoDeVersionError) {
      // 409 CON LOS VALORES DEL SERVIDOR: el medico tiene que poder
      // comparar lo suyo con lo que llego, no solo enterarse de que
      // hubo un choque.
      // SE REGISTRA, y hace falta: el 16 de diciembre este 409 dejó una
      // atención sin poder guardarse 19 minutos y en los registros no
      // había ni una línea. Buscar «CONFLICTO_DE_VERSION» daba cero y
      // eso no probaba nada.
      console.warn(
        `[atencion] conflicto de versión en ${req.params.id}: ` +
          `la pantalla mandó una versión vieja y el servidor está en ${err.versionActual}`
      );
      return res.status(409).json({
        error: err.message,
        codigo: "CONFLICTO_DE_VERSION",
        versionActual: err.versionActual,
        valores: err.valores,
      });
    }
    fallo(res, err, "PATCH /expediente/atenciones/:id");
  }
});

// ---------------------------------------------------------------------
// EL LATIDO: quien tiene la atencion abierta (anexo 07-03, A4)
// ---------------------------------------------------------------------

/**
 * Tomar la atencion o renovar el latido.
 *
 * La pantalla lo llama al abrir y cada 30 s. Si contesta `mio: false`,
 * entra en modo lectura y dice de quien es.
 */
expedienteRouter.post("/atenciones/:id/latido", soloMedico, async (req, res) => {
  try {
    res.json(
      await tomarOLatir(req.db!, req.auth!.tenantId!, {
        documentoTipo: "atencion",
        documentoId: req.params.id,
        personaId: req.auth!.userId!,
      })
    );
  } catch (err) {
    fallo(res, err, "POST /expediente/atenciones/:id/latido");
  }
});

/** Lo que se esta escribiendo y todavia no llego a la atencion. */
expedienteRouter.put("/atenciones/:id/borrador", soloMedico, async (req, res) => {
  try {
    await guardarBorrador(req.db!, req.auth!.tenantId!, {
      documentoTipo: "atencion",
      documentoId: req.params.id,
      personaId: req.auth!.userId!,
      contenido: (req.body?.contenido ?? {}) as Record<string, unknown>,
    });
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "PUT /expediente/atenciones/:id/borrador");
  }
});

/** Soltarla al salir. Si no se llama, el latido vence solo. */
expedienteRouter.delete("/atenciones/:id/latido", soloMedico, async (req, res) => {
  try {
    await liberar(req.db!, {
      documentoTipo: "atencion",
      documentoId: req.params.id,
      personaId: req.auth!.userId!,
    });
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "DELETE /expediente/atenciones/:id/latido");
  }
});

expedienteRouter.post("/atenciones/:id/plantilla", soloMedico, async (req, res) => {
  try {
    res.json(
      await aplicarPlantilla(
        req.db!,
        req.auth!.tenantId!,
        req.params.id,
        String(req.body.tipoConsulta ?? "")
      )
    );
  } catch (err) {
    fallo(res, err, "POST /expediente/atenciones/:id/plantilla");
  }
});

expedienteRouter.put("/atenciones/:id/sistemas/:sistema", soloMedico, async (req, res) => {
  try {
    await marcarSistema(
      req.db!,
      req.auth!.tenantId!,
      req.params.id,
      decodeURIComponent(req.params.sistema),
      req.body.estado,
      req.body.nota
    );
    res.json({ guardado: true });
  } catch (err) {
    fallo(res, err, "PUT /expediente/atenciones/:id/sistemas/:sistema");
  }
});

expedienteRouter.post("/atenciones/:id/diagnosticos", soloMedico, async (req, res) => {
  try {
    res.status(201).json(
      await agregarDiagnostico(req.db!, req.auth!.tenantId!, {
        ...req.body,
        atencionId: req.params.id,
        personaId: req.auth!.userId,
      })
    );
  } catch (err) {
    fallo(res, err, "POST /expediente/atenciones/:id/diagnósticos");
  }
});

expedienteRouter.post("/atenciones/:id/items", puedeCargarItems, async (req, res) => {
  try {
    res
      .status(201)
      .json(
        await agregarItem(
          req.db!,
          req.auth!.tenantId!,
          req.params.id,
          req.body,
          req.auth!.userId
        )
      );
  } catch (err) {
    fallo(res, err, "POST /expediente/atenciones/:id/items");
  }
});

expedienteRouter.delete("/atenciones/:id/items/:itemId", puedeCargarItems, async (req, res) => {
  try {
    await quitarItem(req.db!, req.auth!.tenantId!, req.params.id, req.params.itemId);
    res.json({ quitado: true });
  } catch (err) {
    fallo(res, err, "DELETE /expediente/atenciones/:id/items/:itemId");
  }
});

// =====================================================================
// LAS ACCIONES EXPLICITAS DE LA ATENCION — prompt 07c
//
// Una ruta por cada cosa que el medico hace, en vez de una sola puerta
// con una casilla escondida adentro. El cargo y el stock siguen saliendo
// por donde salian: lo que cambia es que ahora se puede NOMBRAR lo que
// se hizo.
// =====================================================================

/** Los catalogos clinicos de la clinica: vias, frecuencias, unidades de
 *  dosis, sistemas del examen. Los usa la receta y el examen fisico. */
expedienteRouter.get("/catalogos-clinicos", async (req, res) => {
  try {
    res.json(await todosLosCatalogos(req.db!));
  } catch (err) {
    fallo(res, err, "GET /expediente/catalogos-clínicos");
  }
});

/** Los productos que ofrece cada accion, ya filtrados por su tipo clinico. */
expedienteRouter.get("/catalogo-clinico", async (req, res) => {
  try {
    const tipo = req.query.tipo as TipoClinico | undefined;
    res.json({
      productos: await productosParaAtencion(req.db!, {
        tipoClinico: tipo,
        // LOS SIN CLASIFICAR TAMBIEN (defecto del 2026-11-27, punto 3).
        // La migracion 115 dejo `tipo_clinico` en NULL en todo lo que no
        // era evidente: con el catalogo real cargado, la receta ofrecia
        // UN producto de 897. Un dato que falta no puede esconder el
        // producto. Vienen con su etiqueta y se pueden clasificar desde
        // la misma pantalla.
        incluirSinClasificar: true,
        // La accion "Producto" muestra lo que NO tiene accion propia.
        excluir: tipo ? undefined : ["vacuna", "antiparasitario"],
        busqueda: (req.query.q as string) || undefined,
        limite: req.query.q ? 40 : 100,
        uso: req.query.uso === "consumo" ? "consumo" : "venta",
      }),
    });
  } catch (err) {
    fallo(res, err, "GET /expediente/catalogo-clínico");
  }
});

/** Cuando toca la proxima, segun el protocolo de la clinica. */
// --- El certificado de vacunas (prompt 07, construido el 2026-11-28) -
//
// Se emite y se descarga en la misma llamada: un certificado que se
// guarda pero no se baja es un papel que nadie tiene. La fila queda para
// que el QR pueda verificarlo.
expedienteRouter.get("/pacientes/:id/certificado-vacunas.pdf", async (req, res) => {
  try {
    const cert = await emitirCertificadoVacunas(
      req.db!,
      req.auth!.tenantId!,
      req.params.id,
      req.auth!.userId!
    );
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${cert.nombreArchivo}"`);
    res.send(cert.buffer);
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/certificado-vacunas.pdf");
  }
});

expedienteRouter.post("/pacientes/:id/certificado-vacunas/enviar", async (req, res) => {
  try {
    const cert = await emitirCertificadoVacunas(
      req.db!,
      req.auth!.tenantId!,
      req.params.id,
      req.auth!.userId!
    );
    const nombre = await req.db!.query<{ nombre: string }>(
      `SELECT nombre FROM pacientes WHERE id = $1`,
      [req.params.id]
    );
    const envio = await enviarCertificadoAlCliente(req.db!, req.auth!.tenantId!, {
      certificadoId: cert.id,
      pacienteId: req.params.id,
      pacienteNombre: nombre.rows[0]?.nombre ?? "el paciente",
      urlVerificacion: cert.urlVerificacion,
    });
    res.json({ ...envio, urlVerificacion: cert.urlVerificacion });
  } catch (err) {
    fallo(res, err, "POST /expediente/pacientes/:id/certificado-vacunas/enviar");
  }
});

expedienteRouter.get("/proxima-sugerida", async (req, res) => {
  try {
    res.json(
      (await proximaSugerida(req.db!, {
        tipo: req.query.tipo as "vacunacion" | "desparasitacion" | "limpieza_dental",
        especie: (req.query.especie as string) || null,
        productoId: (req.query.productoId as string) || null,
        nombre: (req.query.nombre as string) || null,
        // DESDE CUÁNDO SE CUENTA. La función ya lo aceptaba y esta ruta
        // no lo pasaba, así que siempre contaba desde hoy: un histórico
        // de hace once meses quedaba venciendo dentro de un año en vez
        // del mes que viene. Es el mismo criterio que ya aplica
        // `registrarHistorico`, que sí lo pasa.
        desde: (req.query.desde as string) || undefined,
      })) ?? { fecha: null, meses: null, origen: null }
    );
  } catch (err) {
    fallo(res, err, "GET /expediente/próxima-sugerida");
  }
});

expedienteRouter.get("/protocolos", async (req, res) => {
  try {
    res.json({ protocolos: await protocolos(req.db!) });
  } catch (err) {
    fallo(res, err, "GET /expediente/protocolos");
  }
});

/** El registro historico: una vacuna puesta antes o en otro lugar. */
expedienteRouter.post("/pacientes/:id/preventivo-historico", soloMedico, async (req, res) => {
  try {
    res.status(201).json(
      await registrarHistorico(
        req.db!,
        req.auth!.tenantId!,
        { ...req.body, pacienteId: req.params.id },
        req.auth!.userId!
      )
    );
  } catch (err) {
    fallo(res, err, "POST /expediente/pacientes/:id/preventivo-histórico");
  }
});

// --- La receta -------------------------------------------------------

expedienteRouter.get("/atenciones/:id/receta", async (req, res) => {
  try {
    res.json(await verReceta(req.db!, req.auth!.tenantId!, req.params.id));
  } catch (err) {
    fallo(res, err, "GET /expediente/atenciones/:id/receta");
  }
});

// LA RECETA LA ESCRIBE EL MÉDICO, O LA TRANSCRIBE QUIEN ÉL LE PIDIÓ
// (prompt 18, §4).
//
// Entra quien pueda emitir recetas Y TAMBIÉN quien tenga
// `atencion.cargar_items`. La diferencia no está en la puerta sino en la
// MARCA: si la persona no puede emitir recetas, la línea queda
// «transcrita, pendiente de confirmación» y la atención no cierra hasta
// que el médico la confirme.
//
// LA MARCA LA DECIDE EL SERVIDOR a partir del permiso, no el cuerpo de la
// solicitud. Si viniera del cliente, un médico podría marcar su propia
// receta como transcrita —y entonces nadie tendría que confirmarla— o
// una recepción podría mandarla sin marca.
expedienteRouter.post(
  "/atenciones/:id/receta/lineas",
  exigirAlgunPermiso(["receta.emitir", "atencion.cargar_items"]),
  async (req, res) => {
    try {
      const esTranscripcion = !tienePermiso(req, "receta.emitir");
      res.status(201).json(
        await agregarLinea(
          req.db!,
          req.auth!.tenantId!,
          req.params.id,
          req.body,
          req.auth!.userId,
          esTranscripcion
        )
      );
    } catch (err) {
      fallo(res, err, "POST /expediente/atenciones/:id/receta/lineas");
    }
  }
);

// EL MÉDICO CONFIRMA lo transcrito: sin cuerpo, confirma todas; con
// `lineaId`, solo esa. Corregir una línea es quitarla y escribirla de
// nuevo, que es lo que ya hace la pantalla de receta.
expedienteRouter.post(
  "/atenciones/:id/receta/confirmar",
  puedeRecetar,
  async (req, res) => {
    try {
      res.json(
        await confirmarLineasTranscritas(
          req.db!,
          req.auth!.tenantId!,
          req.params.id,
          req.auth!.userId,
          req.body?.lineaId ?? null
        )
      );
    } catch (err) {
      fallo(res, err, "POST /expediente/atenciones/:id/receta/confirmar");
    }
  }
);

// Lo que falta confirmar, para que la pantalla lo pueda mostrar antes de
// intentar cerrar y recibir un error.
expedienteRouter.get("/atenciones/:id/receta/sin-confirmar", async (req, res) => {
  try {
    res.json({ lineas: await lineasSinConfirmar(req.db!, req.params.id) });
  } catch (err) {
    fallo(res, err, "GET /expediente/atenciones/:id/receta/sin-confirmar");
  }
});

expedienteRouter.delete("/atenciones/:id/receta/lineas/:lineaId", puedeRecetar, async (req, res) => {
  try {
    await quitarLinea(req.db!, req.params.id, req.params.lineaId);
    res.json({ quitada: true });
  } catch (err) {
    fallo(res, err, "DELETE /expediente/atenciones/:id/receta/lineas/:lineaId");
  }
});

// --- Validar la receta con IA (punto 11 de la cola) ------------------
//
// OPCIONAL, SIEMPRE. No se valida sola, no bloquea emitir ni imprimir, y
// el botón solo se habilita con al menos una línea. El resultado es
// advisorio: la receta se emite igual, con o sin validación.
//
// EL REPARTO DE TRANSACCIONES es el del dictado y del chat, y existe por
// el defecto de `idle in transaction`: leer con la transacción de la
// solicitud, cerrarla, hablar con el modelo, y una transacción corta al
// final donde el resultado y el consumo van juntos.
expedienteRouter.post("/atenciones/:id/receta/validar", puedeRecetar, async (req, res) => {
  try {
    const tenantId = req.auth!.tenantId!;
    const preparacion = await prepararValidacion(req.db!, tenantId, req.params.id);
    if (!preparacion) {
      return res.status(404).json({ error: "Esa atención no existe." });
    }

    // FALTA ALGO: se contesta sin llamar al modelo y sin cobrar. Pedirle
    // al modelo que conteste «me falta el peso» es gastar crédito en una
    // respuesta que ya sabemos.
    if (preparacion.falta || !preparacion.contexto) {
      const validacion = validacionInsuficiente(preparacion.falta!);
      if (preparacion.recetaId) {
        await guardarValidacion(req.db!, preparacion.recetaId, validacion);
      }
      return res.json({ ...validacion, contexto: null });
    }

    // LA MISMA COMPUERTA QUE LAS OTRAS GENERACIONES, sin agente.
    const verificacion = await verificarAntesDeGenerar(req.db!, {
      tenantId,
      agenteId: null,
      tipoOperacion: "receta",
      disparadoPor: "usuario",
    });
    if (!verificacion.permitido) {
      return res.status(402).json({
        error: mensajeRechazoGeneracion(verificacion.motivo!),
        motivo: verificacion.motivo,
      });
    }

    const contexto = preparacion.contexto;
    await req.cerrarTransaccion!();

    const validador = validadorActivo();
    let resultado;
    try {
      resultado = await validador.validar(contexto);
    } catch (err) {
      console.error("POST /expediente/atenciones/:id/receta/validar — modelo", err);
      return res.status(502).json({
        error:
          "No se pudo validar la receta en este momento. La receta se puede emitir igual: " +
          "la validación es opcional.",
      });
    }

    await conAlcanceTenant(
      tenantId,
      async (db) => {
        await guardarValidacion(db, preparacion.recetaId, resultado.validacion);
        await registrarConsumoDeValidacion(db, {
          tenantId,
          personaId: req.auth!.userId ?? null,
          uso: resultado.uso,
        });
        // EN LA LÍNEA DE TIEMPO DEL PACIENTE: quién validó, cuándo y el
        // resumen. Lo pide el prompt, y es lo que permite saber seis
        // meses después que esta receta se revisó.
        await registrarValidacionEnLineaDeTiempo(db, {
          tenantId,
          pacienteId: preparacion.pacienteId,
          recetaId: preparacion.recetaId,
          personaId: req.auth!.userId ?? null,
          resumen: resultado.validacion.resumen_validacion,
        });
      },
      req.auth!.userId ?? null
    );

    // EL CONTEXTO VIAJA DE VUELTA para que la pantalla pueda mostrar
    // «qué se mandó a revisar». Es el mismo criterio que «Qué le llega
    // al agente» al abrir un caso: el médico ve lo que mandó.
    res.json({ ...resultado.validacion, contexto: contexto.partes, validador: validador.nombre });
  } catch (err) {
    fallo(res, err, "POST /expediente/atenciones/:id/receta/validar");
  }
});

/** Marcar una observación como revisada, con nota opcional. */
expedienteRouter.post(
  "/atenciones/:id/receta/validacion/:indice/revisada",
  puedeRecetar,
  async (req, res) => {
    try {
      const receta = await verReceta(req.db!, req.auth!.tenantId!, req.params.id);
      if (!receta.id) return res.status(404).json({ error: "Esta atención no tiene receta." });
      const persona = await req.db!.query<{ nombre: string }>(
        `SELECT nombre FROM personas WHERE id = $1`,
        [req.auth!.userId]
      );
      const actualizada = await marcarObservacionRevisada(req.db!, {
        recetaId: receta.id,
        indice: Number(req.params.indice),
        nota: typeof req.body?.nota === "string" && req.body.nota.trim() ? req.body.nota.trim() : null,
        personaId: req.auth!.userId ?? null,
        nombre: persona.rows[0]?.nombre ?? null,
      });
      if (!actualizada) {
        return res.status(404).json({ error: "Esa observación no está en la validación guardada." });
      }
      res.json(actualizada);
    } catch (err) {
      fallo(res, err, "POST /expediente/atenciones/:id/receta/validacion/:indice/revisada");
    }
  }
);

expedienteRouter.post("/atenciones/:id/receta/repetir", puedeRecetar, async (req, res) => {
  try {
    res.json(
      await repetirReceta(
        req.db!,
        req.auth!.tenantId!,
        req.params.id,
        req.body?.recetaId,
        req.auth!.userId
      )
    );
  } catch (err) {
    fallo(res, err, "POST /expediente/atenciones/:id/receta/repetir");
  }
});

expedienteRouter.get("/pacientes/:id/recetas", async (req, res) => {
  try {
    res.json({
      recetas: await recetasAnteriores(
        req.db!,
        req.params.id,
        (req.query.excluirAtencion as string) || undefined
      ),
    });
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/recetas");
  }
});

/** El PDF. Lo puede bajar cualquiera de la clinica: es el documento que
 *  se le entrega al propietario en el mostrador. */
expedienteRouter.get("/atenciones/:id/receta.pdf", async (req, res) => {
  try {
    const r = await recetaDeAtencionEnPdf(req.db!, req.params.id);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${r.nombreArchivo}"`);
    res.send(r.buffer);
  } catch (err) {
    fallo(res, err, "GET /expediente/atenciones/:id/receta.pdf");
  }
});

expedienteRouter.post("/atenciones/:id/receta/enviar", async (req, res) => {
  try {
    res.json(await enviarReceta(req.db!, req.auth!.tenantId!, req.params.id));
  } catch (err) {
    fallo(res, err, "POST /expediente/atenciones/:id/receta/enviar");
  }
});

// --- El estudio ------------------------------------------------------

expedienteRouter.post("/atenciones/:id/estudios", soloMedico, async (req, res) => {
  try {
    res
      .status(201)
      .json(
        await pedirEstudio(req.db!, req.auth!.tenantId!, req.params.id, req.body, req.auth!.userId!)
      );
  } catch (err) {
    fallo(res, err, "POST /expediente/atenciones/:id/estudios");
  }
});

expedienteRouter.get("/atenciones/:id/estudios", async (req, res) => {
  try {
    res.json({ estudios: await estudiosDeAtencion(req.db!, req.params.id) });
  } catch (err) {
    fallo(res, err, "GET /expediente/atenciones/:id/estudios");
  }
});

/**
 * LAS REGLAS DE LOS CAMPOS NUMÉRICOS, para que la pantalla valide igual.
 *
 * Es la MISMA tabla que usa el guardado: la pantalla no la copia, la
 * pide. Sin esto habría dos listas de rangos y un día dirían cosas
 * distintas --y la que manda es la del servidor, así que alguien vería
 * «38 está bien» y el guardado lo rechazaría--.
 *
 * Sin permiso propio: son rangos, no datos de nadie.
 *
 * LA CONDICIÓN CORPORAL SALE DE LA POLÍTICA DE LA CLÍNICA, no de la
 * tabla: su rango es 1–5 o 1–9 según cómo mida cada clínica, y la
 * pantalla tiene que decir lo mismo que el guardado.
 */
expedienteRouter.get("/reglas-de-campos", async (req, res) => {
  try {
    const escala = await escalaDeCondicionCorporal(req.db!, req.auth!.tenantId!);
    res.json({
      numericos: {
        ...CAMPOS_NUMERICOS,
        condicion_corporal: reglaDeCondicionCorporal(escala),
      },
    });
  } catch (err) {
    fallo(res, err, "GET /expediente/reglas-de-campos");
  }
});

/** Lo que va a pasar al cerrar. Se lee ANTES de confirmar. */
expedienteRouter.get("/atenciones/:id/resumen-cierre", async (req, res) => {
  try {
    // QUIEN PREGUNTA VIAJA AL RESUMEN. Sin esto, una persona no medica
    // ve los mismos impedimentos clinicos que un medico y se pone a
    // llenar campos que igual no va a poder firmar.
    res.json(
      await resumenDelCierre(req.db!, req.params.id, { esMedico: !!req.auth!.esMedico })
    );
  } catch (err) {
    fallo(res, err, "GET /expediente/atenciones/:id/resumen-cierre");
  }
});

/** La cuenta viva: la recepción también la lee, así que no es soloMedico. */
expedienteRouter.get("/atenciones/:id/cuenta", async (req, res) => {
  try {
    res.json(await cuentaViva(req.db!, req.params.id));
  } catch (err) {
    fallo(res, err, "GET /expediente/atenciones/:id/cuenta");
  }
});

/**
 * El aviso de alergia ANTES de confirmar la receta. Es una consulta, no
 * un freno: el médico puede tener una razón para recetar igual, pero no
 * puede no saberlo.
 */
expedienteRouter.get("/pacientes/:id/avisos-receta", async (req, res) => {
  try {
    const presentacionId = String(req.query.presentacionId ?? "");
    if (!presentacionId) {
      return res.status(400).json({ error: "Falta la presentación a recetar." });
    }
    res.json({ avisos: await avisosAlRecetar(req.db!, req.params.id, presentacionId) });
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/avisos-receta");
  }
});


// =====================================================================
// EL EXAMEN QUE SE LEE Y LAS TENDENCIAS — anexo del 07, A1
// =====================================================================

/**
 * El examen en PDF, con la marca de la clínica (anexo 07-03, A1).
 *
 * No es soloMedico, igual que el PDF de la receta: lo imprime quien
 * atiende al cliente en el mostrador.
 */
/**
 * LA CONSULTA, PARA LEERLA — cola C, punto 15.
 *
 * Lo mismo que muestra la pantalla cuando la atencion esta cerrada y lo
 * mismo que imprime el PDF de abajo: una sola armada, tres usos.
 *
 * No es soloMedico: leer una consulta ya escrita es lo que hace quien
 * atiende al cliente en el mostrador cuando pregunta que le pusieron a
 * su perro el mes pasado.
 */
expedienteRouter.get("/atenciones/:id/resumen", async (req, res) => {
  try {
    res.json(await resumenDeLaAtencion(req.db!, req.auth!.tenantId!, req.params.id));
  } catch (err) {
    fallo(res, err, "GET /expediente/atenciones/:id/resumen");
  }
});

/**
 * LA CONSULTA ANTERIOR DE UN PACIENTE.
 *
 * El `?excluir=` es la atencion que se esta escribiendo ahora: sin eso,
 * al abrir una atencion nueva el panel se mostraria a si mismo.
 *
 * Devuelve `null` —y no 404— cuando el paciente no tiene ninguna
 * consulta cerrada antes de esta. Que sea la primera visita no es un
 * error: es el caso de todo paciente nuevo.
 */
expedienteRouter.get("/pacientes/:id/atencion-anterior", async (req, res) => {
  try {
    const r = await resumenDeLaAtencionAnterior(
      req.db!,
      req.auth!.tenantId!,
      req.params.id,
      typeof req.query.excluir === "string" ? req.query.excluir : null
    );
    res.json({ anterior: r });
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/atencion-anterior");
  }
});

/**
 * La consulta completa en PDF, con la marca de la clinica.
 *
 * No es soloMedico, igual que los otros cuatro PDF del expediente: lo
 * imprime quien esta en el mostrador.
 */
expedienteRouter.get("/atenciones/:id/consulta.pdf", async (req, res) => {
  try {
    const r = await atencionEnPdf(req.db!, req.auth!.tenantId!, req.params.id);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${r.nombreArchivo}"`);
    res.send(r.buffer);
  } catch (err) {
    fallo(res, err, "GET /expediente/atenciones/:id/consulta.pdf");
  }
});

expedienteRouter.get("/atenciones/:id/examen.pdf", async (req, res) => {
  try {
    const r = await examenEnPdf(req.db!, req.auth!.tenantId!, req.params.id);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${r.nombreArchivo}"`);
    res.send(r.buffer);
  } catch (err) {
    fallo(res, err, "GET /expediente/atenciones/:id/examen.pdf");
  }
});

/** El examen ordenado: primero lo anormal, después el resto. */
expedienteRouter.get("/atenciones/:id/examen", async (req, res) => {
  try {
    res.json(await resumenDelExamen(req.db!, req.params.id));
  } catch (err) {
    fallo(res, err, "GET /expediente/atenciones/:id/examen");
  }
});

/**
 * Peso, temperatura y condición corporal a lo largo de las visitas.
 *
 * No es soloMedico: la recepción ve la ficha, y el peso de un paciente
 * no es información que haya que esconderle a quien lo pesa.
 */
expedienteRouter.get("/pacientes/:id/tendencia-signos", async (req, res) => {
  try {
    res.json({ tendencias: await tendenciaDeSignos(req.db!, req.params.id) });
  } catch (err) {
    fallo(res, err, "GET /expediente/pacientes/:id/tendencia-signos");
  }
});

// =====================================================================
// INGRESO, SALIDA Y ESTANCIA — anexo del 07, A2
// =====================================================================

/**
 * Quién está en la clínica ahora.
 *
 * NO es soloMedico, y es el punto: la pregunta la hace la recepción.
 */
expedienteRouter.get("/en-la-clinica", async (req, res) => {
  try {
    res.json({ pacientes: await enLaClinicaAhora(req.db!) });
  } catch (err) {
    fallo(res, err, "GET /expediente/en-la-clínica");
  }
});

/** Marcar la salida del paciente. La registra quien lo ve irse. */
expedienteRouter.post("/atenciones/:id/salida", async (req, res) => {
  try {
    res.json(await registrarSalida(req.db!, req.params.id, req.body?.cuando ?? null));
  } catch (err) {
    fallo(res, err, "POST /expediente/atenciones/:id/salida");
  }
});

/** Deshacerla: alguien la marcó y el paciente seguía adentro. */
expedienteRouter.delete("/atenciones/:id/salida", async (req, res) => {
  try {
    await deshacerSalida(req.db!, req.params.id);
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "DELETE /expediente/atenciones/:id/salida");
  }
});

/** El paciente se queda: observación, preparación quirúrgica, grooming. */
expedienteRouter.put("/atenciones/:id/estancia", soloMedico, async (req, res) => {
  try {
    await marcarEstancia(req.db!, req.params.id, Boolean(req.body?.esEstancia), req.body?.motivo);
    res.json({ ok: true });
  } catch (err) {
    fallo(res, err, "PUT /expediente/atenciones/:id/estancia");
  }
});

/**
 * EL CIERRE. Una sola llamada, una sola transacción: o pasa todo o no
 * pasa nada. Si falta stock devuelve el error de inventario tal cual —el
 * médico necesita saber de qué producto se trata, no un «no se pudo
 * cerrar»—.
 */
expedienteRouter.post("/atenciones/:id/cerrar", puedeFirmar, async (req, res) => {
  try {
    res.json(
      await cerrarAtencion(req.db!, req.auth!.tenantId!, req.params.id, {
        ...req.body,
        personaId: req.auth!.userId,
      })
    );
  } catch (err) {
    fallo(res, err, "POST /expediente/atenciones/:id/cerrar");
  }
});

// ---------------------------------------------------------------------
// LOS PAQUETES DENTRO DE LA ATENCIÓN — prompt 15b, §A3.
//
// Sin permiso propio: lo usa quien está atendiendo, y ya entró con
// `expediente.escribir` o con `atencion.cargar_items` para poder tener
// ítems en la atención. Lo que SÍ se verifica adentro es que el paquete
// cubra eso y esté vigente.
// ---------------------------------------------------------------------
expedienteRouter.get("/atenciones/:id/paquetes", async (req, res) => {
  try {
    res.json(await itemsConCobertura(req.db!, req.auth!.tenantId!, req.params.id));
  } catch (err) {
    fallo(res, err, "GET /expediente/atenciones/:id/paquetes");
  }
});

expedienteRouter.patch(
  "/atenciones/:id/items/:itemId/paquete",
  puedeCargarItems,
  async (req, res) => {
    try {
      await marcarItemConPaquete(
        req.db!,
        req.auth!.tenantId!,
        req.params.id,
        req.params.itemId,
        req.body?.paqueteId && req.body?.componenteId
          ? { paqueteId: String(req.body.paqueteId), componenteId: String(req.body.componenteId) }
          : null
      );
      res.json({ ok: true });
    } catch (err) {
      fallo(res, err, "PATCH /expediente/atenciones/:id/items/:itemId/paquete");
    }
  }
);
