/**
 * utils/route-id.js
 * ÚNICA regla de "¿esto es un número de ruta?" del Excel ESTATUS RUTAS.
 *
 * Un número de ruta es NUMÉRICO (3-5 dígitos: "2116", "7113") y, a veces, lo
 * acompaña un separador (guion o punto) con más dígitos: "3215-1" (dividida),
 * "1205-1206" (unificada), "2116-", "2116.1". Cualquier otra cosa en la
 * columna RUTA es una ANOTACIÓN del operador, no una ruta: "CONGELADO",
 * "RESP", "DESCO MERIDA", una unidad ("TB-04") o un precinto ("1219226").
 *
 * Caso real (06-12-2026): "CONGELADO" con un número suelto en CORTINA partía
 * la ruta 2116 en dos y nacía una "ruta CONGELADO sin PDF".
 */
const ROUTE_ID_RE = /^\d{3,5}(?:[-.]\d{0,5})?$/;

/** @param {*} value  celda de la columna RUTA (número o texto) */
export function isRouteId(value) {
  return ROUTE_ID_RE.test(String(value ?? '').trim());
}
