import ReactMarkdown, { Components } from "react-markdown";
// GFM SIN LA PIEZA DE AUTOENLACES, que lanza en Safari anterior a la
// 16.4 (lookbehind). El porque entero, en `lib/markdownGfm.ts`.
import { remarkGfmSinAutoenlaces } from "../../lib/markdownGfm";

// ---------------------------------------------------------------------
// TEXTO CON FORMATO — el único renderizador de Markdown del sistema.
//
// POR QUÉ EXISTE ESTE ARCHIVO (revisión del 2026-11-30, §1): el mapa de
// componentes vivía dentro de `caso/MensajesLista.tsx`, así que el
// recuadro de predisposiciones raciales de la atención no tenía cómo
// reusarlo y mostraba el documento en un `<pre>` monoespaciado con las
// marcas de Markdown crudas (`#`, `**`). Dos renderizadores del mismo
// Markdown son dos tipografías distintas para el mismo contenido.
//
// LAS CLASES NO SON DECORACIÓN: Tailwind «desnuda» los elementos por
// defecto (preflight), así que sin este mapa los títulos y las listas
// pierden tamaño, márgenes y viñetas. Si se saca, el texto se ve como un
// párrafo corrido.
// ---------------------------------------------------------------------

const COMPONENTES_MARKDOWN: Components = {
  h1: ({ children }) => (
    <h1 className="mb-1.5 mt-3 text-base font-bold text-primary first:mt-0">{children}</h1>
  ),
  h2: ({ children }) => (
    <h2 className="mb-1.5 mt-3 text-sm font-bold text-primary first:mt-0">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="mb-1 mt-2.5 text-sm font-semibold text-primary first:mt-0">{children}</h3>
  ),
  p: ({ children }) => <p className="mb-2 leading-relaxed last:mb-0">{children}</p>,
  strong: ({ children }) => <strong className="font-bold text-primary">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  ul: ({ children }) => (
    <ul className="mb-2 list-outside list-disc space-y-1 pl-5 last:mb-0">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="mb-2 list-outside list-decimal space-y-1 pl-5 last:mb-0">{children}</ol>
  ),
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  a: ({ children, href }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-accent underline hover:no-underline"
    >
      {children}
    </a>
  ),
  code: ({ children }) => (
    <code className="rounded bg-black/5 px-1 py-0.5 font-mono text-xs">{children}</code>
  ),
  pre: ({ children }) => (
    <pre className="mb-2 overflow-x-auto rounded-lg bg-black/5 p-3 font-mono text-xs last:mb-0">
      {children}
    </pre>
  ),
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-accent/40 pl-3 text-text-muted">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-3 border-black/10" />,
  table: ({ children }) => (
    <div className="mb-2 overflow-x-auto last:mb-0">
      <table className="w-full border-collapse text-xs">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border border-black/10 bg-black/5 px-2 py-1 text-left font-bold text-primary">
      {children}
    </th>
  ),
  td: ({ children }) => <td className="border border-black/10 px-2 py-1">{children}</td>,
};

export function TextoMarkdown({
  children,
  className = "",
}: {
  children: string;
  className?: string;
}) {
  return (
    <div className={`text-sm text-text-primary ${className}`.trim()}>
      <ReactMarkdown remarkPlugins={[remarkGfmSinAutoenlaces]} components={COMPONENTES_MARKDOWN}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
