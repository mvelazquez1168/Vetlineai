/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/react" />

/**
 * La fecha del build, inyectada por `vite.config.ts`.
 *
 * Es lo que la app del cliente muestra en Cuenta como «versión
 * instalada». Una fecha y no un número: lo que una persona necesita
 * decir por teléfono es «la mía es del 7 de diciembre».
 */
declare const __VERSION_APP__: string;
