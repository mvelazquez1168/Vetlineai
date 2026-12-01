import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

// ---------------------------------------------------------------------
// ESLINT ACOTADO A LAS REGLAS DE LOS HOOKS — defecto del 2026-11-27.
//
// `AtencionActual.tsx` tenía un `if (cargando) return <LoadingState/>`
// ANTES de tres hooks. El primer render llamaba tres hooks menos que el
// segundo, React tiraba «Rendered more hooks than during the previous
// render» y la ficha del paciente entera quedaba en blanco. Un defecto
// que una regla de linter detecta en un segundo y que nadie ve leyendo
// un archivo de 1.200 líneas.
//
// POR QUÉ SOLO ESTAS DOS REGLAS, a propósito: el proyecto no tenía
// ESLint. Encender el preset completo sobre 400 archivos ya escritos
// deja miles de avisos, y un linter con miles de avisos es un linter
// que nadie mira y que no puede romper el build. Estas dos no son
// estilo: son correcciones de defectos que dejan la pantalla en blanco
// o congelan datos viejos. Se suman más cuando alguien quiera pagar la
// limpieza de las que faltan.
// ---------------------------------------------------------------------

export default [
  {
    ignores: ["dist/**", "dev-dist/**", "node_modules/**", "scripts/**", "*.config.js"],
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: { "react-hooks": reactHooks },
    rules: {
      // Rompe el build: un hook condicional es una pantalla en blanco.
      "react-hooks/rules-of-hooks": "error",
      // Avisa, no rompe: hay dependencias omitidas a propósito en el
      // código ya escrito y arreglarlas a ciegas cambia comportamiento.
      "react-hooks/exhaustive-deps": "warn",

      // «HOY» NO SE CALCULA EN UTC — D-010, 2026-11-30.
      //
      // `new Date().toISOString().slice(0, 10)` da el día en UTC. En
      // Costa Rica eso significa que entre las 18:00 y la medianoche
      // «hoy» es MAÑANA: una cita del día desaparecía de la lista, el
      // mes en curso pasaba a ser el siguiente y una iniciativa medida
      // hoy no entraba en el resumen de la mañana.
      //
      // El patrón se escribe más corto que la forma correcta, y por eso
      // aparecía en 26 lugares del backend y 18 del frontend. Esta regla
      // es lo que impide que vuelva: `fechaHoyEnZona(zonaHoraria)` en el
      // frontend, `hoyEnLaClinica(db, tenantId)` en el backend.
      //
      // ROMPE EL BUILD, no avisa: es un defecto de datos, no de estilo.
      "no-restricted-syntax": [
        "error",
        {
          selector:
            // `new Date()` SIN ARGUMENTOS, que es «ahora». Un
            // `new Date(unaFecha).toISOString().slice(0, 10)` es otra
            // cosa —dar formato a una fecha ya calculada— y es correcto:
            // la primera versión de esta regla los marcaba a los dos.
            "CallExpression[callee.property.name='slice']" +
            "[callee.object.callee.property.name='toISOString']" +
            "[callee.object.callee.object.callee.name='Date']" +
            "[callee.object.callee.object.arguments.length=0]",
          message:
            "«hoy» en UTC (D-010). Use fechaHoyEnZona(zonaHoraria) de lib/formatFecha: " +
            "new Date().toISOString().slice(0, 10) da el día en UTC, y en Costa Rica " +
            "entre las 18:00 y la medianoche eso es mañana.",
        },
      ],
    },
  },
];
