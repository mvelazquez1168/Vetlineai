import { useState } from "react";
import { Button, Card, CardDescription, CardTitle, Input, PageHeader, useToast } from "../components/ui";
import { useCambiosSinGuardar } from "../hooks/useCambiosSinGuardar";
import { apiFetch } from "../lib/api";
import { getStoredToken } from "../hooks/useAuth";
import { MINIMO_CARACTERES_CONTRASENA, largoSuficiente } from "../lib/contrasena";

// ---------------------------------------------------------------------
// MI PERFIL › CAMBIAR CONTRASEÑA — D-013
//
// ---------------------------------------------------------------------
// LO QUE FALTABA
// ---------------------------------------------------------------------
//
// No había ninguna forma de cambiar la propia contraseña estando dentro.
// Las únicas dos eran «olvidé mi contraseña» —que manda un correo y un
// enlace, para alguien que NO puede entrar— y pedirle al administrador
// que la restablezca. Quien simplemente quiere cambiarla tenía que
// fingir que la había olvidado.
//
// ---------------------------------------------------------------------
// PIDE LA ACTUAL, Y NO ES UN TRÁMITE
// ---------------------------------------------------------------------
//
// La pantalla se usa en la computadora del mostrador, que queda con la
// sesión abierta. Sin la contraseña actual, cualquiera que pase por ahí
// se queda con la cuenta de la persona que dejó la sesión puesta. El
// backend la comprueba contra Keycloak; acá no se valida nada de eso,
// porque validarlo en el navegador sería teatro.
//
// EL MÍNIMO SÍ SE DICE ACÁ —ocho caracteres— para no hacer ir y volver
// al servidor por algo que se ve escribiendo. Pero el que manda es el
// backend: esta comprobación es una cortesía, no la regla.
// ---------------------------------------------------------------------

export function MiContrasena() {
  const toast = useToast();
  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [confirmacion, setConfirmacion] = useState("");
  const [guardando, setGuardando] = useState(false);

  // SALIR CON LA CONTRASEÑA A MEDIO ESCRIBIR. El aviso NO ofrece
  // guardar: una contraseña a medias no se guarda, que es el mismo
  // criterio de la pantalla de «establecer contraseña nueva».
  const { dialogo } = useCambiosSinGuardar({
    hayCambios: actual !== "" || nueva !== "" || confirmacion !== "",
    queSePierde: "La contraseña que estaba escribiendo.",
  });

  const corta = nueva !== "" && !largoSuficiente(nueva);
  const noCoinciden = confirmacion !== "" && nueva !== confirmacion;
  const igualALaActual = nueva !== "" && nueva === actual;
  const puede =
    actual !== "" && largoSuficiente(nueva) && nueva === confirmacion && !igualALaActual;

  const guardar = async () => {
    setGuardando(true);
    try {
      await apiFetch<{ ok: true }>("/auth/mi-contrasena", {
        method: "POST",
        token: getStoredToken(),
        body: JSON.stringify({ actual, nueva }),
      });
      setActual("");
      setNueva("");
      setConfirmacion("");
      toast.exito(
        "Contraseña cambiada. La próxima vez que entre, use la nueva — y le llega un correo avisándole."
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo cambiar la contraseña.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div>
      {dialogo}
      <PageHeader
        variante="compacta"
        titulo="Cambiar contraseña"
        icono="ajustes"
        padre={{ a: "/mi-perfil/calendario", etiqueta: "Mi perfil" }}
      />

      <Card className="mt-4 max-w-xl">
        <CardTitle>Su contraseña</CardTitle>
        <CardDescription>
          Es la que usa para entrar a Vetline. Para cambiarla hace falta la actual: la pantalla se
          usa en computadoras compartidas, y sin eso alcanzaría con encontrar una sesión abierta.
        </CardDescription>

        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (puede) void guardar();
          }}
        >
          <Input
            name="contrasena-actual"
            label="Contraseña actual"
            type="password"
            autoComplete="current-password"
            value={actual}
            onChange={(e) => setActual(e.target.value)}
          />
          <Input
            name="contrasena-nueva"
            label="Contraseña nueva"
            type="password"
            autoComplete="new-password"
            value={nueva}
            onChange={(e) => setNueva(e.target.value)}
            error={
              corta
                ? `Al menos ${MINIMO_CARACTERES_CONTRASENA} caracteres.`
                : igualALaActual
                  ? "Es la misma que tiene ahora."
                  : undefined
            }
          />
          <Input
            name="contrasena-confirmacion"
            label="Repítala"
            type="password"
            autoComplete="new-password"
            value={confirmacion}
            onChange={(e) => setConfirmacion(e.target.value)}
            error={noCoinciden ? "Las dos no coinciden." : undefined}
          />

          <p className="text-xs text-text-muted">
            Las demás sesiones suyas —otra computadora, el teléfono— siguen abiertas. Si cambió la
            contraseña porque sospecha que alguien entró a su cuenta, avísele al administrador de la
            clínica para cerrarlas.
          </p>

          <Button type="submit" disabled={!puede || guardando}>
            {guardando ? "Cambiando…" : "Cambiar contraseña"}
          </Button>
        </form>
      </Card>
    </div>
  );
}
