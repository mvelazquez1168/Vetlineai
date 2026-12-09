// ---------------------------------------------------------------------
// LOS COLONES, FORMATEADOS UNA SOLA VEZ
// ---------------------------------------------------------------------
//
// Es el gemelo de `backend/src/colones.ts`, del lado del navegador.
//
// Por qué existe: un dato en dos lugares es un defecto aunque hoy
// coincidan, y lo caro es que la divergencia no rompe nada visible.
// «₡1 234» y «₡1.234,00» en dos pantallas del mismo sistema no tiran un
// error: solo hacen que el usuario desconfíe de los dos números.
//
// ---------------------------------------------------------------------
// LO QUE TODAVÍA NO USA ESTO (queda anotado, no corregido)
// ---------------------------------------------------------------------
//
//   · `formatearMonto` en `facturacionCrApi.ts`, `inventarioApi.ts` y
//     `ventasApi.ts` — tres copias, y NO son iguales entre sí: toman una
//     moneda y una de ellas redondea distinto. Unificarlas toca las
//     pantallas de facturación, inventario y ventas, que es más de lo
//     que el punto 22 autoriza.
//
// Se reportaron; no se tocaron.
// ---------------------------------------------------------------------

const FORMATO = new Intl.NumberFormat("es-CR", {
  style: "currency",
  currency: "CRC",
  // SIN CÉNTIMOS: el colón no los usa en la práctica, y la factura
  // electrónica de Hacienda redondea a la unidad.
  maximumFractionDigits: 0,
});

/** `12345` → `₡12 345`. */
export function colones(n: number): string {
  return FORMATO.format(n);
}
