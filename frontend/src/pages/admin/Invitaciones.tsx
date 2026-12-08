import { PageHeader } from "../../components/ui";
import { useCambiosSinGuardar } from "../../hooks/useCambiosSinGuardar";
import { useFormularioSucio } from "../../hooks/useFormularioSucio";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card, CardTitle } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { Modal } from "../../components/ui/Modal";
import { Table, TableColumn } from "../../components/ui/Table";
import { clinicaApi, RolDeLaClinica } from "../../lib/clinicaApi";
import { formatearFechaCorta } from "../../lib/formatFecha";
import { useAuth } from "../../hooks/useAuth";
import { copiarAlPortapapeles } from "../../lib/portapapeles";
import {
  AccesoAgente,
  adminApi,
  ConteoCuposMedicos,
  EstadoSuscripcionResumen,
  InvitacionMedico,
  Medico,
} from "../../lib/adminApi";

export function Invitaciones({
  /**
   * Para dibujarla DENTRO de una pestaña (punto 6 del 2026-11-27).
   *
   * El encabezado lo pone el contenedor; repetirlo acá daría dos
   * títulos. Suelta, en su URL vieja, sigue trayendo el suyo.
   */
  sinEncabezado,
}: { sinEncabezado?: boolean } = {}) {
  // NUNCA SE PIERDEN DATOS AL SALIR (guia §4.7). El `ref` va en el
  // contenedor del formulario; lo marcado con `data-sin-guardar="no"`
  // —filtros y buscadores— no cuenta como cambio.
  const { ref: refSucio, hayCambios: hayCambiosSinGuardar } = useFormularioSucio();
  const { dialogo: dialogoSalida } = useCambiosSinGuardar({
    hayCambios: hayCambiosSinGuardar,
  });

  const { zonaHoraria, puede } = useAuth();
  // El enlace de alta es una credencial: solo lo ve quien administra al
  // personal, y pedirlo queda registrado (migración 170).
  const puedeAdministrarPersonas = puede("personas.administrar");
  // Lo último que se copió, para poder MOSTRARLO cuando el portapapeles
  // del navegador no está disponible. Un «Copiado» que no copió nada es
  // la peor versión de este botón.
  const [enlaceCopiado, setEnlaceCopiado] = useState<{
    id: string;
    url: string;
    copiado: boolean;
  } | null>(null);
  // La invitación que se acaba de crear, para ofrecer el enlace ahí
  // mismo. Sin esto, el único aviso de éxito era que el modal se cerrara.
  const [recienCreada, setRecienCreada] = useState<InvitacionMedico | null>(null);
  const [medicos, setMedicos] = useState<Medico[]>([]);
  const [nombreClinica, setNombreClinica] = useState("");
  const [cupos, setCupos] = useState<ConteoCuposMedicos | null>(null);
  const [estadoSuscripcion, setEstadoSuscripcion] = useState<EstadoSuscripcionResumen | null>(null);
  const [invitaciones, setInvitaciones] = useState<InvitacionMedico[]>([]);
  const [busqueda, setBusqueda] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  const [modalAbierto, setModalAbierto] = useState(false);
  const [email, setEmail] = useState("");
  const [nombreInvitacion, setNombreInvitacion] = useState("");
  const [invitando, setInvitando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accionInvitacionId, setAccionInvitacionId] = useState<string | null>(null);

  // Para la advertencia de excedente: cupos ya consumidos por OTROS
  // médicos (no cambian al togglear en este modal) + cupos incluidos y
  // precio del cupo extra del plan vigente.

  const cargar = () => {
    setIsLoading(true);
    Promise.all([
      adminApi.listarMedicos(),
      adminApi.obtenerCuposMedicos(),
      adminApi.listarInvitacionesMedicos(),
      adminApi.obtenerEstadoSuscripcion(),
      adminApi.obtenerClinica(),
    ])
      .then(([medicosData, cuposData, invitacionesData, estadoSuscripcionData, clinicaData]) => {
        setMedicos(medicosData.medicos);
        setCupos(cuposData.cupos);
        setInvitaciones(invitacionesData.invitaciones);
        setEstadoSuscripcion(estadoSuscripcionData);
        setNombreClinica(clinicaData.tenant.nombre);
      })
      .finally(() => setIsLoading(false));
  };

  useEffect(cargar, []);

  const sinCupo = !!cupos && cupos.disponibles <= 0;
  // Ajustes de recorrido, Paso 6 — durante la prueba el camino es
  // CONTRATAR un plan (todavía no hay ninguno pago), no CAMBIAR de uno.
  const enPrueba = estadoSuscripcion?.estado === "prueba";

  // LOS ROLES DE LA INVITACIÓN (prompt 04). Arranca en médico porque
  // esta pantalla es «Médicos e invitaciones» y ese es el caso
  // frecuente; el formulario deja elegir cualquiera de los ocho, y así
  // la invitación pasa a ser el camino de alta de TODO el personal y no
  // solo de los veterinarios.
  /**
   * NINGÚN ROL MARCADO AL EMPEZAR.
   *
   * Venía con «medico» puesto, y además el estado sobrevivía a cerrar el
   * panel sin invitar: la siguiente invitación abría con los roles de la
   * anterior. Así fue como dos invitaciones de Medicavet salieron con
   * los mismos cuatro roles sin que nadie los eligiera.
   *
   * Quien invita tiene que decir qué rol le da a esa persona. Un valor
   * por omisión en una decisión de permisos es un permiso que nadie
   * tomó.
   */
  const [rolesInvitacion, setRolesInvitacion] = useState<string[]>([]);
  const [rolesDisponibles, setRolesDisponibles] = useState<RolDeLaClinica[]>([]);

  useEffect(() => {
    clinicaApi
      .roles()
      .then((m) => setRolesDisponibles(m.roles))
      // Sin la lista, la invitación sigue siendo de médico: es el
      // comportamiento de antes del 04, no una pantalla rota.
      .catch(() => setRolesDisponibles([]));
  }, []);

  const invitaAUnMedico = rolesInvitacion.includes("medico");

  const handleInvitar = async () => {
    if (!email.trim()) return;
    setInvitando(true);
    setError(null);
    try {
      const creada = await adminApi.invitarMedico(email.trim(), nombreInvitacion, rolesInvitacion);
      setRecienCreada(creada.invitacion);
      setEnlaceCopiado(null);
      setModalAbierto(false);
      setEmail("");
      setNombreInvitacion("");
      setRolesInvitacion([]);
      cargar();
    } catch (err: any) {
      setError(err?.message ?? "No pudimos enviar la invitación.");
    } finally {
      setInvitando(false);
    }
  };

  // EL CUPO ES DE MÉDICOS. Invitar a la recepción con el cupo de
  // médicos agotado tiene que poder hacerse: no se cobra por ella.
  const sinCupoQueImporta = sinCupo && invitaAUnMedico;

  const handleCopiarEnlace = async (id: string) => {
    setAccionInvitacionId(id);
    setError(null);
    try {
      const r = await adminApi.enlaceDeInvitacion(id);
      const copiado = await copiarAlPortapapeles(r.url);
      setEnlaceCopiado({ id, url: r.url, copiado });
    } catch (err: any) {
      setError(err?.message ?? "No pudimos obtener el enlace de esa invitación.");
    } finally {
      setAccionInvitacionId(null);
    }
  };

  const handleReenviar = async (id: string) => {
    setAccionInvitacionId(id);
    try {
      await adminApi.reenviarInvitacionMedico(id);
      cargar();
    } finally {
      setAccionInvitacionId(null);
    }
  };

  const handleCancelar = async (id: string) => {
    setAccionInvitacionId(id);
    try {
      await adminApi.cancelarInvitacionMedico(id);
      cargar();
    } finally {
      setAccionInvitacionId(null);
    }
  };








  const columnasInvitaciones: TableColumn<InvitacionMedico>[] = [
    {
      key: "nombre",
      header: "Nombre",
      render: (i) => (i.nombre ? <span className="font-semibold text-text-primary">{i.nombre}</span> : <span className="text-text-muted">—</span>),
    },
    { key: "email", header: "Correo", render: (i) => i.email },
    {
      key: "estado",
      header: "Estado",
      render: (i) =>
        i.estado === "vencida" ? (
          <Badge variant="warning" dot>Vencida</Badge>
        ) : (
          <Badge variant="info" dot>Pendiente</Badge>
        ),
    },
    { key: "creadaEn", header: "Enviada", render: (i) => formatearFechaCorta(i.creadaEn, zonaHoraria) },
    { key: "venceEn", header: "Vence", render: (i) => formatearFechaCorta(i.venceEn, zonaHoraria) },
    {
      key: "acciones",
      header: "Acciones",
      render: (i) => (
        <div className="flex gap-3">
          {/* COPIAR EL ENLACE DE ALTA. En desarrollo el correo es
              simulado y este es el ÚNICO camino para completar el alta;
              en producción resuelve el correo que cayó en spam con la
              persona sentada al lado. Solo para quien administra al
              personal, y queda registrado quién lo copió. */}
          {puedeAdministrarPersonas && (
            <button
              onClick={() => handleCopiarEnlace(i.id)}
              disabled={accionInvitacionId === i.id}
              className="text-sm font-semibold text-accent hover:underline disabled:opacity-50"
              title="Copia el enlace de alta. Es una credencial de un solo uso: queda registrado quién lo copió."
            >
              {enlaceCopiado?.id === i.id && enlaceCopiado.copiado
                ? "Enlace copiado"
                : "Copiar enlace"}
            </button>
          )}
          <button
            onClick={() => handleReenviar(i.id)}
            disabled={accionInvitacionId === i.id}
            className="text-sm font-semibold text-accent hover:underline disabled:opacity-50"
          >
            Reenviar
          </button>
          <button
            onClick={() => handleCancelar(i.id)}
            disabled={accionInvitacionId === i.id}
            className="text-sm font-semibold text-error hover:underline disabled:opacity-50"
          >
            Cancelar
          </button>
        </div>
      ),
    },
  ];

  return (
    <div ref={refSucio as React.RefObject<HTMLDivElement>}>
      {dialogoSalida}
      {!sinEncabezado && (
        <PageHeader
          titulo="Invitaciones"
          icono="personas"
          modulo="admin"
        />
      )}
      <div className="flex items-center justify-between">
        <div>
          <p className="text-text-muted">{nombreClinica}</p>
        </div>
        <Button
          onClick={() => {
            // El panel abre limpio SIEMPRE, no solo después de invitar:
            // cerrarlo sin invitar dejaba los roles marcados.
            setEmail("");
            setNombreInvitacion("");
            setRolesInvitacion([]);
            setError(null);
            setModalAbierto(true);
          }}
        >
          + Invitar a alguien
        </Button>
      </div>

      {cupos && (
        <Card className="mt-6 flex items-center justify-between">
          <div>
            <CardTitle>Cupos de médicos</CardTitle>
            <p className="mt-1 text-sm text-text-muted">
              {cupos.medicosActivos} activo{cupos.medicosActivos === 1 ? "" : "s"}
              {cupos.invitacionesPendientes > 0 &&
                ` + ${cupos.invitacionesPendientes} invitación${cupos.invitacionesPendientes === 1 ? "" : "es"} pendiente${cupos.invitacionesPendientes === 1 ? "" : "s"}`}
              {" "}de {cupos.medicosContratados} contratado{cupos.medicosContratados === 1 ? "" : "s"}
            </p>
          </div>
          <Badge variant={sinCupo ? "warning" : "success"} dot>
            {cupos.disponibles > 0 ? `${cupos.disponibles} disponible${cupos.disponibles === 1 ? "" : "s"}` : "Sin cupo"}
          </Badge>
        </Card>
      )}

      <div className="mt-6">
        <Input
          placeholder="Buscar médico…"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
        />
      </div>


      {!isLoading && invitaciones.length > 0 && (
        <div className="mt-8">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-text-muted">
            Invitaciones pendientes
          </h2>
          {recienCreada && !enlaceCopiado && (
            <div className="mb-3 rounded-lg border border-primary-borde bg-primary-suave p-3">
              <p className="text-sm font-semibold text-text-primary">
                Invitación enviada a {recienCreada.email}.
              </p>
              <p className="mt-1 text-sm text-text-muted">
                Si el correo no llega —o está en desarrollo, donde el envío es simulado—, pásele
                el enlace de alta por un canal privado.
              </p>
              {puedeAdministrarPersonas && (
                <Button
                  variant="secondary"
                  className="mt-2"
                  onClick={() => handleCopiarEnlace(recienCreada.id)}
                  disabled={accionInvitacionId === recienCreada.id}
                >
                  Copiar enlace de alta
                </Button>
              )}
            </div>
          )}
          {enlaceCopiado && (
            <div className="mb-3 rounded-lg border border-primary-borde bg-primary-suave p-3">
              <p className="text-sm font-semibold text-text-primary">
                {enlaceCopiado.copiado
                  ? "Enlace copiado al portapapeles."
                  : "No se pudo copiar automáticamente — copialo de acá:"}
              </p>
              <p className="mt-1 break-all font-mono text-xs text-text-muted">
                {enlaceCopiado.url}
              </p>
              <p className="mt-2 text-xs text-text-muted">
                Sirve una sola vez y vence. Quien lo tenga crea la cuenta con los roles de esa
                invitación, así que mándelo por un canal privado. Quedó registrado que usted lo
                copiaste.
              </p>
            </div>
          )}
          <Table
            columns={columnasInvitaciones}
            data={invitaciones}
            rowKey={(i) => i.id}
            emptyMessage="No hay invitaciones pendientes."
          />
        </div>
      )}


      <Modal
        open={modalAbierto}
        onClose={() => setModalAbierto(false)}
        title="Invitar a alguien del equipo"
        description={
          sinCupoQueImporta
            ? enPrueba
              ? "Alcanzaste el límite de médicos de la prueba. Contrate un plan para invitar a más."
              : "Alcanzaste el límite de médicos de tu plan."
            : invitaAUnMedico
              ? "Le enviamos un enlace de un solo uso para que complete su alta con nombre, colegiatura y contraseña."
              : "Le enviamos un enlace de un solo uso para que complete su alta con nombre y contraseña. Sin rol de médico no se le pide colegiatura, y no consume cupo de tu plan."
        }
        footer={
          sinCupoQueImporta ? (
            <>
              <Button variant="secondary" onClick={() => setModalAbierto(false)}>
                Cerrar
              </Button>
              <Link to="/admin/plan-consumo/cambiar-plan">
                <Button onClick={() => setModalAbierto(false)}>{enPrueba ? "Contratar un plan" : "Ver planes"}</Button>
              </Link>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setModalAbierto(false)}>
                Cancelar
              </Button>
              <Button
                onClick={handleInvitar}
                disabled={invitando || !email.trim() || rolesInvitacion.length === 0}
              >
                {invitando ? "Enviando…" : "Enviar invitación"}
              </Button>
            </>
          )
        }
      >
        {sinCupoQueImporta ? (
          <p className="text-sm text-text-muted">
            Cambie de plan para poder invitar más médicos a tu clínica.
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            {rolesDisponibles.length > 0 && (
              <div>
                <p className="text-sm font-semibold text-text-primary">Con qué rol entra</p>
                <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                  {rolesDisponibles.map((r) => (
                    <label
                      key={r.codigo}
                      className="flex cursor-pointer items-start gap-2 rounded-lg border border-black/5 p-2 text-sm hover:bg-black/5"
                    >
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={rolesInvitacion.includes(r.codigo)}
                        onChange={(e) =>
                          setRolesInvitacion((previos) =>
                            e.target.checked
                              ? [...previos, r.codigo]
                              : previos.filter((c) => c !== r.codigo)
                          )
                        }
                      />
                      <span>
                        <span className="block font-medium text-primary">{r.nombre}</span>
                        {r.descripcion && (
                          <span className="block text-xs text-text-muted">{r.descripcion}</span>
                        )}
                      </span>
                    </label>
                  ))}
                </div>
                {rolesInvitacion.length === 0 && (
                  <p className="mt-1 text-xs text-error">
                    Elija al menos un rol: sin rol, entraría y no podría hacer nada.
                  </p>
                )}
              </div>
            )}
            <Input
              label="Nombre (opcional)"
              value={nombreInvitacion}
              onChange={(e) => setNombreInvitacion(e.target.value)}
              placeholder="Para identificarla en la lista de pendientes"
            />
            <Input
              label="Correo del médico"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {error && <p className="text-sm text-error">{error}</p>}
          </div>
        )}
      </Modal>

    </div>
  );
}
