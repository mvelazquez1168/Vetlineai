// ---------------------------------------------------------------------
// LOS ICONOS DEL MANUAL
//
// Dibujados aca, en SVG, y no tomados de una biblioteca: el archivo
// tiene que abrirse sin conexion, y una familia de iconos entera pesa
// mas que el manual. Son los mismos nombres que usa el sistema
// (`Icono.tsx`), para que la tarjeta de la portada y la opcion del menu
// de la aplicacion se reconozcan como la misma cosa.
//
// Todos con el mismo trazo (1,8), el mismo lienzo (24x24) y
// `currentColor`, asi que heredan el color de donde se pongan.
// ---------------------------------------------------------------------

const TRAZOS = {
  inicio: '<path d="M4 11.2 12 4l8 7.2"/><path d="M6.5 9.8V20h11V9.8"/><path d="M10 20v-5h4v5"/>',
  cita: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.8h17M8 3.2v3.6M16 3.2v3.6"/><path d="M8 13.5h3.5"/>',
  paciente:
    '<path d="M12 20.5c-3.2 0-5.8-1.9-5.8-4.2 0-2 1.7-3.3 3-4.4 1-.8 1.6-1.9 2.8-1.9s1.8 1.1 2.8 1.9c1.3 1.1 3 2.4 3 4.4 0 2.3-2.6 4.2-5.8 4.2z"/><ellipse cx="6.1" cy="8.6" rx="1.9" ry="2.4"/><ellipse cx="17.9" cy="8.6" rx="1.9" ry="2.4"/><ellipse cx="9.8" cy="4.8" rx="1.7" ry="2.2"/><ellipse cx="14.2" cy="4.8" rx="1.7" ry="2.2"/>',
  propietario:
    '<circle cx="12" cy="8" r="3.6"/><path d="M4.8 20.2c0-3.4 3.2-5.6 7.2-5.6s7.2 2.2 7.2 5.6"/>',
  personas:
    '<circle cx="9" cy="8.2" r="3.2"/><path d="M3 20c0-3.1 2.7-5.1 6-5.1s6 2 6 5.1"/><path d="M16.2 5.4a3.2 3.2 0 010 5.7M17.6 14.9c2 .6 3.4 2.3 3.4 4.4"/>',
  caja: '<rect x="3" y="6.2" width="18" height="11.6" rx="2.2"/><circle cx="12" cy="12" r="2.6"/><path d="M6.4 9.8v4.4M17.6 9.8v4.4"/>',
  comprobante:
    '<path d="M6 3.5h12v17l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4z"/><path d="M9 8.4h6M9 12h6M9 15.4h3.5"/>',
  recibidos:
    '<path d="M3.5 12.5 12 4l8.5 8.5"/><path d="M6 11v9h12v-9"/><path d="M12 7.5v8M9 12.5l3 3 3-3"/>',
  inventario:
    '<path d="M3.5 7.5 12 3.5l8.5 4v9L12 20.5l-8.5-4z"/><path d="M3.5 7.5 12 11.6l8.5-4.1M12 11.6v8.9"/>',
  producto: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  reportes: '<path d="M4 20V4"/><path d="M4 20h16"/><rect x="7" y="12" width="3.2" height="5"/><rect x="12.4" y="8.5" width="3.2" height="8.5"/><rect x="17.8" y="5.5" width="3.2" height="11.5" transform="translate(-1.5)"/>',
  finanzas: '<path d="M4 20V4M4 20h16"/><path d="M6.5 16.5 10.5 12l3 2.6L20 7.5"/><path d="M16.4 7.5H20v3.6"/>',
  crm: '<path d="M12 20.5s-7-4.1-7-9a4 4 0 017-2.6A4 4 0 0119 11.5c0 4.9-7 9-7 9z"/>',
  campana:
    '<path d="M6.5 10.3a5.5 5.5 0 0111 0c0 4 1.6 5.6 1.6 5.6H4.9s1.6-1.6 1.6-5.6z"/><path d="M10.2 19a2 2 0 003.6 0"/>',
  chat: '<path d="M20 12.4c0 3.8-3.6 6.9-8 6.9a9.6 9.6 0 01-2.6-.35L4.5 20.5l1.3-3.4A6.6 6.6 0 014 12.4c0-3.8 3.6-6.9 8-6.9s8 3.1 8 6.9z"/>',
  agente:
    '<rect x="4.5" y="7.5" width="15" height="11" rx="3"/><path d="M12 7.5V4.2M9.5 12.4v1.6M14.5 12.4v1.6M2.8 11.5v3M21.2 11.5v3"/><circle cx="12" cy="3.4" r="1.2"/>',
  medico:
    '<path d="M7 3.8v5.4a5 5 0 0010 0V3.8"/><path d="M5.2 3.8h3.6M15.2 3.8h3.6"/><path d="M12 14.2v2.4a3.4 3.4 0 006.8 0v-1.1"/><circle cx="18.8" cy="14.2" r="1.7"/>',
  clinico:
    '<path d="M12 4.2c-2.2 0-4 1.7-4 3.9v3.3a4.6 4.6 0 004.6 4.6h.4"/><path d="M5.6 12.4h4.8M7 4.2h2M15 4.2h2"/><path d="M16 4.2v6.2a3.4 3.4 0 01-3.4 3.4"/><circle cx="17.4" cy="17.4" r="2.6"/>',
  clinica:
    '<path d="M4 20.5V9.6L12 4l8 5.6v10.9"/><path d="M4 20.5h16"/><path d="M12 9.8v4.6M9.7 12.1h4.6"/>',
  ajustes:
    '<circle cx="12" cy="12" r="2.9"/><path d="M12 3.6v2.1M12 18.3v2.1M20.4 12h-2.1M5.7 12H3.6M17.9 6.1l-1.5 1.5M7.6 16.4l-1.5 1.5M17.9 17.9l-1.5-1.5M7.6 7.6 6.1 6.1"/>',
  plan: '<rect x="4" y="4.5" width="16" height="15" rx="2.5"/><path d="M8 9.2h8M8 13h8M8 16.5h4.5"/>',
  panel: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17M9.5 9.5v10"/>',
  hora: '<circle cx="12" cy="12" r="8.2"/><path d="M12 7.4V12l3 1.8"/>',
  aviso: '<path d="M12 3.6 21 19.8H3z"/><path d="M12 10v4.4M12 17.2v.3"/>',
  candado: '<rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 018 0v3"/>',
  idea: '<path d="M9 18.4h6M10 21.2h4"/><path d="M12 3a6 6 0 00-3.5 10.9c.6.5.9 1.2.9 1.9v.3h5.2v-.3c0-.7.3-1.4.9-1.9A6 6 0 0012 3z"/>',
  lista: '<path d="M4 6.2h10M4 12h10M4 17.8h7"/><path d="M18 5.4l1.9 2 3-3.4"/>',
  buscar: '<circle cx="10.8" cy="10.8" r="6.3"/><path d="M15.4 15.4 20 20"/>',
  sedes: '<path d="M3 20.5h18"/><path d="M5 20.5V10l4-3 4 3v10.5"/><path d="M13 20.5V13l3-2 3 2v7.5"/>',
  libro: '<path d="M4 5.2c2.7-1 5.3-1 8 0v14c-2.7-1-5.3-1-8 0z"/><path d="M12 5.2c2.7-1 5.3-1 8 0v14c-2.7-1-5.3-1-8 0z"/>',
  mapa: '<path d="M3.5 6.5 9 4.2l6 2.3 5.5-2.3v13L15 19.8l-6-2.3-5.5 2.3z"/><path d="M9 4.2v13.3M15 6.5v13.3"/>',
  teclado:
    '<rect x="2.8" y="6.2" width="18.4" height="11.6" rx="2.2"/><path d="M6.2 9.8h.01M9.4 9.8h.01M12.6 9.8h.01M15.8 9.8h.01M18.4 9.8h.01M6.2 13h.01M9.4 13h.01M12.6 13h.01M15.8 13h.01M18.4 13h.01M8.4 16h7.2"/>',
};

export function icono(nombre, clase = "icono") {
  const trazo = TRAZOS[nombre] ?? TRAZOS.panel;
  return (
    `<svg class="${clase}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ` +
    `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${trazo}</svg>`
  );
}

export const NOMBRES = Object.keys(TRAZOS);
