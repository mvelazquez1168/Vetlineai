# Montserrat

Dos archivos y no ocho: en Google Fonts (v31) Montserrat es una **fuente variable**, así que el
mismo `.woff2` sirve todos los pesos. Los ocho que se bajaron primero —uno por peso y subconjunto—
tenían dos sumas MD5 distintas en total, una por subconjunto. Se quedan los dos y se declaran con
`font-weight: 100 900`, que es lo que hace que el navegador interpole el peso pedido.

| Archivo | Subconjunto | Para qué |
|---|---|---|
| `montserrat-latin.woff2` | latin | el texto del manual |
| `montserrat-latin-ext.woff2` | latin-ext | tildes y caracteres que el subconjunto latino básico no trae |

Bajados de `fonts.gstatic.com` el 2026-12-06 con el `@font-face` que devuelve
`https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700`. Montserrat es de
Julieta Ulanovsky y está bajo la SIL Open Font License 1.1, que permite incrustarla.

`montserrat.css` queda como referencia: de ahí salen los `unicode-range` de `indice.json`, que el
generador copia tal cual al HTML. Sin ellos el navegador baja los dos subconjuntos siempre.
