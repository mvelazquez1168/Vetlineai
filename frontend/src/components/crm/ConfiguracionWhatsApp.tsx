import { useEffect, useState } from "react";
import { Button, Card, CardDescription, CardTitle, Input, Select, useToast } from "../ui";
import { useCambiosSinGuardar } from "../../hooks/useCambiosSinGuardar";
import { ConfiguracionDeTipoWa, ConfiguracionWa, whatsappApi } from "../../lib/whatsappApi";
import { etiquetaDeTipoDeAviso } from "../../lib/etiquetas";

// ---------------------------------------------------------------------
// CONFIGURACIÓN DEL CANAL DE WHATSAPP — prompt 20, §7
//
// Va dentro de Administración › Notificaciones, que es donde ya se
// configura cada aviso. Una pantalla aparte haría que la clínica tuviera
// que configurar el mismo aviso en dos lugares.
//
// LO QUE SE CONFIGURA POR TIPO, y por qué cada cosa:
//
//   · **el canal** — correo, WhatsApp asistido o los dos. El respaldo
//     por correo cuando el cliente no tiene teléfono está dentro de
//     «WhatsApp asistido», no es una opción aparte;
//   · **la prioridad** — en qué orden recepción despacha la bandeja. Sin
//     esto, el orden sería el de creación, o sea el del job;
//   · **el tope diario** — cuántos de ese tipo se crean por día.
//     Protege a recepción y al cliente;
//   · **el vencimiento** — a las cuántas horas deja de servir mandarlo.
//     La confirmación de una cita de hoy no sirve mañana;
//   · **la plantilla** — corta, en usted, con sus variables;
//   · **la categoría** — servicio o promocional, que decide si cuenta
//     para el tope de frecuencia del cliente.
//
// GUARDA POR TIPO, con su botón, y no todo junto: son doce formularios
// independientes y un «guardar todo» obligaría a leer doce filas para
// cambiar una.
// ---------------------------------------------------------------------

export function ConfiguracionWhatsApp() {
  const toast = useToast();
  const [cfg, setCfg] = useState<ConfiguracionWa | null>(null);
  const [numero, setNumero] = useState("");
  const [codigoPais, setCodigoPais] = useState("");
  // EL INTERRUPTOR DEL CANAL (punto 22). Apagado en todas las clínicas
  // al unir la rama: nada sale por WhatsApp hasta que la clínica lo
  // enciende acá.
  const [activo, setActivo] = useState(false);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [borrador, setBorrador] = useState<ConfiguracionDeTipoWa | null>(null);
  // LA VISTA PREVIA GUARDA EL VEREDICTO, no solo el texto: desde el
  // 15/12 una plantilla que no se resuelve NO SE ENVÍA, y eso hay que
  // verlo al escribirla. Antes, una plantilla rota se previsualizaba
  // como una caja vacía con «0 caracteres» y sin ninguna explicación.
  const [previa, setPrevia] = useState<Awaited<
    ReturnType<typeof whatsappApi.vistaPrevia>
  > | null>(null);
  const [ocupado, setOcupado] = useState(false);

  // SALIR CON UN TIPO A MEDIO CONFIGURAR. El aviso ofrece guardar, que
  // es lo que la persona quería hacer: lo editado es un formulario
  // completo —canal, prioridad, tope, vencimiento, plantilla— y
  // perderlo por un clic en el menú es media hora de trabajo.
  const hayCambios =
    borrador !== null &&
    JSON.stringify(borrador) !==
      JSON.stringify(
        cfg?.tipos.find((t) => t.tipo === borrador.tipo) ?? null
      );
  const { dialogo } = useCambiosSinGuardar({
    hayCambios:
      hayCambios ||
      numero !== (cfg?.clinica.numero ?? "") ||
      codigoPais !== (cfg?.clinica.codigo ?? "") ||
      activo !== (cfg?.clinica.activo ?? false),
    queSePierde: "La configuración del canal de WhatsApp que estaba editando.",
    onGuardar: async () => {
      if (hayCambios && borrador) await whatsappApi.guardarTipo(borrador.tipo, borrador);
      await whatsappApi.guardarClinica(numero || null, codigoPais || null, activo);
    },
  });

  const recargar = () => {
    whatsappApi
      .configuracion()
      .then((r) => {
        setCfg(r);
        setNumero(r.clinica.numero ?? "");
        setCodigoPais(r.clinica.codigo ?? "");
        setActivo(r.clinica.activo === true);
      })
      .catch(() => setCfg(null));
  };

  useEffect(recargar, []);

  if (!cfg) return null;

  const abrir = (t: ConfiguracionDeTipoWa) => {
    setAbierto(t.tipo);
    setBorrador({ ...t, plantilla: t.plantilla ?? cfg.plantillasPorOmision[t.tipo] ?? "" });
    setPrevia(null);
  };

  const guardar = async () => {
    if (!borrador) return;
    setOcupado(true);
    try {
      await whatsappApi.guardarTipo(borrador.tipo, borrador);
      toast.exito("Guardado.");
      setAbierto(null);
      recargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setOcupado(false);
    }
  };

  const verPrevia = async () => {
    if (!borrador?.plantilla) return;
    try {
      setPrevia(await whatsappApi.vistaPrevia(borrador.plantilla));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo ver la vista previa.");
    }
  };

  return (
    <Card className="mt-4">
      {dialogo}
      <CardTitle>WhatsApp asistido</CardTitle>
      <CardDescription>
        El sistema arma cada mensaje y recepción lo envía con un clic desde la bandeja del CRM. No
        hay integración con la API de WhatsApp: el mensaje sale del WhatsApp Business de la clínica,
        así que no cuesta nada por mensaje y una persona lo revisa antes.
      </CardDescription>

      {/* --- EL INTERRUPTOR, Y QUE SE VEA QUE ESTÁ APAGADO ---

          Sin esto la pantalla miente: los diez tipos dicen «WhatsApp» y
          no sale ni un mensaje. La configuración por tipo de abajo es lo
          que la clínica QUIERE; esto es lo que PASA. */}
      <div
        className={`mt-4 rounded-xl border p-3 ${
          cfg.clinica.activo
            ? "border-success/30 bg-success/5"
            : "border-warning/30 bg-warning/5"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-text-primary">
              {cfg.clinica.activo
                ? "El canal de WhatsApp está encendido"
                : "El canal de WhatsApp está apagado"}
            </p>
            <p className="text-xs text-text-muted">
              {cfg.clinica.activo
                ? "Los avisos configurados abajo con WhatsApp se arman en CRM › WhatsApp para que recepción los despache."
                : "Mientras esté apagado, todos los avisos salen por correo como hasta hoy y la bandeja de CRM › WhatsApp queda vacía. La configuración de abajo se guarda y empieza a valer cuando lo encienda."}
            </p>
          </div>
          <label className="flex shrink-0 items-center gap-2 text-sm text-text-primary">
            <input
              type="checkbox"
              checked={activo}
              onChange={(e) => setActivo(e.target.checked)}
            />
            Despachar avisos por WhatsApp
          </label>
        </div>
        {activo && !numero.trim() && (
          <p className="mt-2 text-xs text-error">
            Para encenderlo hace falta el número de WhatsApp de la clínica.
          </p>
        )}
      </div>

      {/* --- El número de la clínica --- */}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Input
          name="wa-numero"
          label="Número de WhatsApp de la clínica"
          value={numero}
          onChange={(e) => setNumero(e.target.value)}
          placeholder="8812-3456"
        />
        <Input
          name="wa-codigo-pais"
          label="Código de país (solo si no es el de la clínica)"
          value={codigoPais}
          onChange={(e) => setCodigoPais(e.target.value)}
          placeholder={cfg.clinica.pais === "CR" ? "506" : ""}
        />
      </div>
      <p className="mt-1 text-xs text-text-muted">
        El número se muestra en los mensajes y los correos. El código de país solo hace falta si los
        teléfonos de sus clientes no son del país de la clínica
        {cfg.clinica.pais ? ` (${cfg.clinica.pais})` : ""}.
      </p>
      <Button
        variant="secondary"
        className="mt-2"
        disabled={ocupado}
        onClick={async () => {
          setOcupado(true);
          try {
            await whatsappApi.guardarClinica(numero || null, codigoPais || null, activo);
            toast.exito("Guardado.");
            recargar();
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "No se pudo guardar.");
          } finally {
            setOcupado(false);
          }
        }}
      >
        Guardar el número y el canal
      </Button>

      {/* --- Los tipos --- */}
      <p className="mt-5 text-sm font-semibold text-text-primary">Por tipo de aviso</p>
      <ul className="mt-2 divide-y divide-black/5 rounded-xl border border-black/5">
        {cfg.tipos.map((t) => (
          <li key={t.tipo} className="p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-text-primary">
                  {etiquetaDeTipoDeAviso(t.tipo)}
                </p>
                <p className="text-xs text-text-muted">
                  {t.canal === "correo"
                    ? "Solo correo"
                    : t.canal === "ambos"
                      ? "Correo y WhatsApp"
                      : "WhatsApp (con respaldo por correo)"}
                  {t.canalEfectivo !== t.canal ? " — hoy sale por correo: el canal está apagado" : ""}
                  {" · "}
                  prioridad {t.prioridad} · vence a las {t.venceEnHoras} h
                  {t.topeDiario > 0 ? ` · tope ${t.topeDiario}/día` : " · sin tope"}
                  {t.categoria === "promocional" ? " · promocional" : ""}
                </p>
              </div>
              <Button variant="ghost" onClick={() => abrir(t)}>
                {abierto === t.tipo ? "Cerrar" : "Configurar"}
              </Button>
            </div>

            {abierto === t.tipo && borrador && (
              <div className="mt-3 space-y-3 rounded-lg bg-background p-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select
                    name={`canal-${t.tipo}`}
                    label="Por dónde sale"
                    value={borrador.canal}
                    onChange={(e) =>
                      setBorrador({
                        ...borrador,
                        canal: e.target.value as ConfiguracionDeTipoWa["canal"],
                      })
                    }
                    options={[
                      { value: "correo", label: "Solo correo" },
                      { value: "whatsapp_asistido", label: "WhatsApp (respaldo por correo)" },
                      { value: "ambos", label: "Correo y WhatsApp" },
                    ]}
                  />
                  <Select
                    name={`categoria-${t.tipo}`}
                    label="Categoría"
                    value={borrador.categoria}
                    onChange={(e) =>
                      setBorrador({
                        ...borrador,
                        categoria: e.target.value as ConfiguracionDeTipoWa["categoria"],
                      })
                    }
                    options={[
                      { value: "servicio", label: "Servicio" },
                      { value: "promocional", label: "Promocional" },
                    ]}
                  />
                  <Input
                    name={`prioridad-${t.tipo}`}
                    label="Prioridad (menor = primero)"
                    value={String(borrador.prioridad)}
                    onChange={(e) =>
                      setBorrador({ ...borrador, prioridad: Number(e.target.value) || 0 })
                    }
                  />
                  <Input
                    name={`vence-${t.tipo}`}
                    label="Vence a las (horas)"
                    value={String(borrador.venceEnHoras)}
                    onChange={(e) =>
                      setBorrador({ ...borrador, venceEnHoras: Number(e.target.value) || 1 })
                    }
                  />
                  <Input
                    name={`tope-${t.tipo}`}
                    label="Tope por día (0 = sin tope)"
                    value={String(borrador.topeDiario)}
                    onChange={(e) =>
                      setBorrador({ ...borrador, topeDiario: Number(e.target.value) || 0 })
                    }
                  />
                </div>

                <label className="block text-sm">
                  <span className="font-semibold text-text-primary">Plantilla del mensaje</span>
                  <textarea
                    className="mt-1 w-full rounded-lg border border-black/10 bg-surface px-3 py-2 text-sm"
                    rows={4}
                    value={borrador.plantilla ?? ""}
                    onChange={(e) => setBorrador({ ...borrador, plantilla: e.target.value })}
                  />
                </label>
                <p className="text-xs text-text-muted">
                  Variables: {cfg.variables.map((v) => `{{${v.clave}}}`).join(", ")}. Lo que no se
                  pueda reemplazar queda visible en el mensaje, para que se note antes de enviarlo.
                </p>

                <div className="flex flex-wrap gap-2">
                  <Button onClick={guardar} disabled={ocupado}>
                    Guardar este tipo
                  </Button>
                  <Button variant="secondary" onClick={verPrevia}>
                    Ver cómo queda
                  </Button>
                </div>

                {previa && previa.seEnviaria && (
                  <div className="rounded-lg border border-black/10 bg-surface p-2">
                    <p className="whitespace-pre-line text-xs text-text-primary">{previa.texto}</p>
                    <p className="mt-1 text-xs text-text-muted">
                      {previa.caracteres} caracteres
                      {previa.caracteres > 300 && " — para WhatsApp conviene menos de 300"}
                    </p>
                  </div>
                )}

                {/*
                  LA PLANTILLA ROTA SE DICE ACÁ, que es donde se puede
                  arreglar. Si no se resuelve ni con datos de ejemplo, no
                  se va a resolver con ningún cliente: el aviso quedaría
                  frenado para todos los de ese tipo, todos los días.
                */}
                {previa && !previa.seEnviaria && (
                  <div className="rounded-lg border border-warning/40 bg-warning/10 p-2">
                    <p className="text-xs font-medium text-text-primary">
                      Así no se va a enviar a nadie.
                    </p>
                    <p className="mt-1 text-xs text-text-secondary">{previa.motivo}</p>
                    {previa.variablesDesconocidas.length > 0 && (
                      <p className="mt-1 text-xs text-text-secondary">
                        {previa.variablesDesconocidas.length === 1
                          ? "Esta variable no existe: "
                          : "Estas variables no existen: "}
                        {previa.variablesDesconocidas.map((v) => `{{${v}}}`).join(", ")}. Revise
                        cómo está escrita o quítela.
                      </p>
                    )}
                    {/*
                      LAS QUE EXISTEN PERO ESTE AVISO NO TRAE son otra
                      cosa: la variable está bien escrita y este tipo de
                      aviso no la tiene. Se saca del texto, no se corrige.
                    */}
                    {previa.variablesQueFaltan.filter(
                      (v) => !previa.variablesDesconocidas.includes(v)
                    ).length > 0 && (
                      <p className="mt-1 text-xs text-text-secondary">
                        Este aviso no trae{" "}
                        {previa.variablesQueFaltan
                          .filter((v) => !previa.variablesDesconocidas.includes(v))
                          .map((v) => `{{${v}}}`)
                          .join(", ")}
                        . Sáquela del mensaje o elija otra.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
