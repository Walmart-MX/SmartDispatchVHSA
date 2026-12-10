/**
 * ui/fix-changes.js
 * "Cambios guardados" en Correcciones (oct-2026): cada guardado del día
 * con su ANTES (lo que detectó la app) y su DESPUÉS (lo que corregiste),
 * y un botón Deshacer.
 *
 * Antes State.edits ya guardaba el valor anterior y el nuevo de cada
 * corrección, pero no se mostraba en ningún lado. Para revisar o
 * arreglar un error de dedo había que buscar la fila en la Mesa de
 * Trabajo y abrir el panel completo.
 *
 * La sección es un <details> fijo en index.html: aquí solo se pinta el
 * contenido, así no se cierra cada vez que se vuelve a pintar la lista.
 * El clic de Deshacer vive en core/app.js con los demás de Correcciones.
 */
import { State } from '../core/state.js';
import { escH } from '../utils/dom.js';
import { groupEditActions } from '../editing/edit-history.js';
import { fieldLabel } from '../editing/editable-fields.js';

const findRow = rowId => State.merged.find(r => r._rowId === rowId) || null;

/** "(vacío)" en lugar de nada, para que se note que el dato faltaba. @private */
function valueHtml(value, tag) {
  return value ? `<${tag}>${escH(value)}</${tag}>` : `<${tag} class="fix-change-empty">vacío</${tag}>`;
}

/** "Entrega 1951" o "Entregas 1951, 3711", si se conoce el DETTE. @private */
function entregasHtml(rowIds) {
  const dettes = [...new Set(rowIds.map(id => String(findRow(id)?.DETTE || '').trim()).filter(Boolean))];
  if (!dettes.length) return '';
  return `<span class="fix-dette">${dettes.length > 1 ? 'Entregas' : 'Entrega'} ${escH(dettes.join(', '))}</span>`;
}

/** Una línea por guardado. @private */
function actionHtml(action) {
  const diff = action.changes.map(c => `
      <div class="fix-change-row" role="group" aria-label="${escH(`${fieldLabel(c.field)}: antes ${c.oldVal || 'vacío'}, después ${c.newVal || 'vacío'}`)}">
        <dt>${escH(fieldLabel(c.field))}</dt>
        <dd>${valueHtml(c.oldVal, 'del')}<span class="fix-change-arrow" aria-hidden="true">→</span>${valueHtml(c.newVal, 'ins')}</dd>
      </div>`).join('');
  const time = String(action.ts || '').split(', ').pop();
  const undo = action.blocker
    ? `<span class="fix-change-locked">${escH(action.blocker)}</span>`
    : `<button type="button" class="fix-undo-btn" data-undo-action="${escH(action.key)}">Deshacer</button>`;
  return `
    <li class="fix-change">
      <div class="fix-change-where"><span class="fix-ruta">${escH(action.ruta || '—')}</span>${entregasHtml(action.rowIds)}</div>
      <dl class="fix-change-diff">${diff}</dl>
      <span class="fix-change-meta">${escH(time)}${action.user ? ' · ' + escH(action.user) : ''}</span>
      ${undo}
    </li>`;
}

/** Pinta la sección; la oculta si todavía no hay correcciones. */
export function renderFixChanges() {
  const section = document.getElementById('fixChangesSection');
  const list    = document.getElementById('fixChangesList');
  const count   = document.getElementById('fixChangesCount');
  if (!section || !list || !count) return;

  const actions = State.merged.length ? groupEditActions(State.edits, findRow) : [];
  section.hidden = !actions.length;
  count.textContent = `${actions.length} ${actions.length === 1 ? 'cambio guardado' : 'cambios guardados'}`;
  list.innerHTML = actions.map(actionHtml).join('');
}
