/**
 * processors/factura.js
 * Regla ÚNICA del formato de factura del CeDis — la usan pdf.js (validar lo
 * que se lee del PDF) y merge.js (buscar monto/GLS en el Reporte de
 * Facturación y en el caché de facturas).
 *
 * Formato base: 4659 + 6 dígitos (ej. "4659086270").
 *
 * VIAJE REPETIDO (nov-2026, día 28-11, ruta 1104): cuando una carga se
 * documenta dos veces, a la factura le ponen un "0" (y a veces un "1") al
 * INICIO para que el sistema de pagos no la tome como duplicada:
 * "04659086270". Es una práctica válida, no un error de captura:
 *   - FAC. se exporta tal cual viene en el PDF (con el prefijo — es lo que
 *     distingue el viaje en pagos).
 *   - Para cruzar con el Reporte de Facturación / caché se usa la factura
 *     original (facturaKey), que es como el mainframe la conoce.
 *
 * Dependencias: ninguna.
 */

/** Factura válida: 4659 + 6 dígitos, opcionalmente con el prefijo 0/1 de viaje repetido. */
const FACT_RE = /^[01]?4659\d{6}$/;

/** Prefijo de viaje repetido: captura la factura original (sin el 0/1). @private */
const REPEAT_PREFIX_RE = /^[01](4659\d{6})$/;

/** ¿La factura tiene un formato reconocido? */
export function isValidFactura(s) {
  return FACT_RE.test(String(s ?? '').trim());
}

/**
 * Llave de cruce de una factura: la original sin el prefijo de viaje
 * repetido ("04659086270" → "4659086270"). Cualquier otro valor se
 * devuelve tal cual (recortado) — nunca se adivina.
 */
export function facturaKey(s) {
  const raw = String(s ?? '').trim();
  const m = raw.match(REPEAT_PREFIX_RE);
  return m ? m[1] : raw;
}
