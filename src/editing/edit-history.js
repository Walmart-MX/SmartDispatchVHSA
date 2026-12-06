/**
 * editing/edit-history.js
 * Historial de correcciones del día, agrupado por ACCIÓN (oct-2026).
 *
 * Una acción = un guardado del usuario: una tarjeta rápida, los
 * marchamos de una entrega, el panel completo o la elección del ID de
 * retorno. Puede tocar varios campos y varias filas, como el operador de
 * 3 entregas de la misma ruta, o _ID_RETORNO + _ID_RETORNO_CANCELAR. Por
 * eso deshacer es por acción y no por campo: deshacer la mitad de una
 * decisión dejaría datos que nadie eligió.
 *
 * PURO: sin DOM ni State. Recibe State.edits y una función para buscar
 * filas, así que se puede probar sin la app.
 */

/** Licencia: applyFieldEdit la propaga a otras filas y al catálogo sin dejar registro, así que no se puede revertir con exactitud. */
const NOT_UNDOABLE = new Set(['_LIC']);

/** Registros viejos (autoguardado de antes de oct-2026) no traen `action`; ahí agrupa el timestamp compartido. */
export function editActionKey(edit) {
  return edit.action != null ? `a${edit.action}` : `t${edit.ts}|${edit.ruta}`;
}

/**
 * Por qué una acción NO se puede deshacer, o null si sí se puede.
 * @param {Array<object>} records — registros de State.edits de UNA acción
 * @param {(rowId:string) => object|null} findRow
 * @returns {string|null}
 */
export function undoBlocker(records, findRow) {
  if (records.some(e => NOT_UNDOABLE.has(e.field))) return 'La licencia se copió al catálogo; corrígela en Catálogos';
  for (const e of records) {
    const row = findRow(e.rowId);
    if (!row) return 'La entrega ya no está en el archivo';
    if (String(row[e.field] ?? '') !== e.newVal) return 'Se volvió a editar después';
  }
  return null;
}

/**
 * Agrupa State.edits en acciones, de la más reciente a la más vieja.
 * @param {Array<object>} edits — State.edits
 * @param {(rowId:string) => object|null} findRow
 * @returns {Array<{key:string, ruta:string, ts:string, user:string,
 *   rowIds:string[], changes:Array<{field:string, oldVal:string, newVal:string}>,
 *   blocker:string|null}>}
 *   changes trae un elemento por campo distinto. Si la acción tocó varias
 *   filas con el mismo cambio, como el operador de 3 entregas, se muestra
 *   una sola vez.
 */
export function groupEditActions(edits, findRow) {
  const groups = new Map();
  for (const e of edits || []) {
    const key = editActionKey(e);
    if (!groups.has(key)) groups.set(key, { key, ruta: e.ruta, ts: e.ts, user: e.user, records: [] });
    groups.get(key).records.push(e);
  }
  return [...groups.values()].reverse().map(({ records, ...g }) => {
    const changes = new Map();
    records.forEach(e => {
      const id = `${e.field}|${e.oldVal}|${e.newVal}`;
      if (!changes.has(id)) changes.set(id, { field: e.field, oldVal: e.oldVal, newVal: e.newVal });
    });
    return {
      ...g,
      rowIds: [...new Set(records.map(e => e.rowId))],
      changes: [...changes.values()],
      blocker: undoBlocker(records, findRow),
    };
  });
}
