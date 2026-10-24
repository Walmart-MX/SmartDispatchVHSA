/**
 * features/validation/retorno-dup.js
 * ID de RETORNO duplicado: una ruta con MÁS DE UN ID de retorno.
 *
 * Origen: WTMS genera a veces dos cargas de retorno para la misma ida y el
 * Reporte WTMS las trae juntas en "Siguiente Carga" ("1234,4321" — ver
 * processors/wtms.js). Solo uno va con la ruta; el otro hay que pedir que
 * lo cancelen en WTMS.
 *
 * Reglas (las usa features/validation/sve.js):
 *   - RULE_RETORNO_DUP (CRÍTICA, la PRIMERA que se evalúa): bloquea la
 *     exportación SIN opción de forzarla hasta que el usuario elige el ID
 *     (ver events.js → finalizeAndExport / handleForceExport).
 *   - RULE_RETORNO_CANCEL (INFORMATIVA): recordatorio de los ID descartados,
 *     guardados en row._ID_RETORNO_CANCELAR al elegir (core/app.js).
 *
 * PURO: sin DOM ni State — recibe filas de State.merged.
 */
import { getMapped } from '../../core/constants.js';

export const RULE_RETORNO_DUP    = 'dup_id_retorno';
export const RULE_RETORNO_CANCEL = 'retorno_cancelar';
export const RETORNO_DUP_LEGEND  = 'Decide cuál ID va con la ruta y solicita la cancelación del otro.';

/** Campo donde quedan los ID descartados (pendientes de pedir su cancelación). */
export const CANCEL_FIELD = '_ID_RETORNO_CANCELAR';

const SEPARATORS = /[\s,;/|]+/;

/** "1234, 4321" → ['1234', '4321'] (sin vacíos ni repetidos). */
export function splitRetornoIds(value) {
  return [...new Set(String(value ?? '').split(SEPARATORS).map(s => s.trim()).filter(Boolean))];
}

/** Agrupa por ruta los ID que trae `field`: [{ ruta, ids, rowIds }] (rowIds = TODAS las filas de la ruta). @private */
function groupIdsByRuta(rows, field) {
  const groups = new Map();
  for (const row of rows) {
    const ruta = String(getMapped(row, 'RUTA') ?? '').trim();
    if (!groups.has(ruta)) groups.set(ruta, { ruta, ids: new Set(), rowIds: [] });
    const g = groups.get(ruta);
    splitRetornoIds(row[field]).forEach(id => g.ids.add(id));
    if (row._rowId) g.rowIds.push(row._rowId);
  }
  return [...groups.values()].map(g => ({ ruta: g.ruta, ids: [...g.ids], rowIds: g.rowIds }));
}

/** Rutas con más de un ID de retorno: [{ ruta, ids, rowIds }]. */
export function findRetornoDups(rows) {
  return groupIdsByRuta(rows || [], '_ID_RETORNO').filter(g => g.ids.length > 1);
}

/** Rutas con ID descartados pendientes de cancelación: [{ ruta, ids, rowIds }]. */
export function pendingCancellations(rows) {
  return groupIdsByRuta(rows || [], CANCEL_FIELD).filter(g => g.ids.length > 0);
}

/** Campos a guardar cuando el usuario se queda con `keepId` de entre `ids`. */
export function chooseRetornoFields(keepId, ids) {
  return { _ID_RETORNO: keepId, [CANCEL_FIELD]: ids.filter(id => id !== keepId).join(', ') };
}
