/**
 * ui/retorno-dup-ui.js
 * Tarjetas de Correcciones para el ID de RETORNO duplicado
 * (reglas en features/validation/retorno-dup.js). Los clics los atiende
 * core/app.js → handleFixCardClick (mismo patrón que el resto de #fixList).
 *
 *   - retornoDupCard: un botón por ID ("Quedarme con 1234") + la leyenda.
 *   - retornoCancelCard: recordatorio del ID descartado + "Ya la solicité".
 */
import { escH } from '../utils/dom.js';
import { RETORNO_DUP_LEGEND } from '../features/validation/retorno-dup.js';

const idsOf   = issue => String(issue.extra || '').split(',').filter(Boolean);
const rowIdsOf = issue => escH(JSON.stringify(issue.rowIds || []));

/** Tarjeta CRÍTICA: elegir el ID de retorno de la ruta. */
export function retornoDupCard(issue) {
  const ids    = idsOf(issue);
  const idsAttr = escH(JSON.stringify(ids));
  const ruta   = escH(issue.ruta || '\u2014');
  return `
    <div class="fix-card fix-card-retorno" role="group" aria-label="Ruta ${ruta}: elegir el ID de retorno">
      <div class="fix-ruta">${ruta}</div>
      <div class="fix-field-info fix-retorno-info">
        <div class="fix-field-label">ID de retorno duplicado</div>
        <div class="fix-field-desc">${escH(issue.desc)}</div>
        <div class="fix-retorno-legend">${escH(RETORNO_DUP_LEGEND)}</div>
      </div>
      <div class="fix-retorno-choices">
        ${ids.map(id => `<button type="button" class="fix-retorno-pick" data-retorno-keep="${escH(id)}"
            data-retorno-ids="${idsAttr}" data-fix-rowids="${rowIdsOf(issue)}"
            aria-label="Ruta ${ruta}: quedarme con el ID ${escH(id)}">Quedarme con ${escH(id)}</button>`).join('')}
      </div>
    </div>`;
}

/** Tarjeta INFORMATIVA: pedir la cancelación de los ID descartados. */
export function retornoCancelCard(issue) {
  const ruta = escH(issue.ruta || '\u2014');
  return `
    <div class="fix-card info fix-card-retorno-cancel">
      <div class="fix-ruta">${ruta}</div>
      <div class="fix-field-info fix-retorno-info">
        <div class="fix-field-label">Cancelaci\u00f3n pendiente</div>
        <div class="fix-field-desc">${escH(issue.desc)}</div>
      </div>
      <button type="button" class="fix-review-btn fix-retorno-done" data-fix-rowids="${rowIdsOf(issue)}"
        aria-label="Ruta ${ruta}: ya solicit\u00e9 la cancelaci\u00f3n">Ya la solicit\u00e9</button>
    </div>`;
}
