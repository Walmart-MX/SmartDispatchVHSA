/**
 * features/sources/source-table.js
 * Tabla «Estado de las fuentes» (Preparación): cada fila tiene su botón «Cargar archivo»
 * (data-load="<id del input>") que abre el selector de ESA fuente; arrastrar sobre la fila lo
 * resuelve Events.setupDrop (core/app.js). Los chips de estado los pinta ui.js → setSourceStatus().
 *
 * Reemplazar una fuente que ya está cargada vuelve a cruzar todo (runMerge reconstruye
 * State.merged desde cero), así que si ya hay correcciones manuales se avisa ANTES de abrir el
 * selector — la misma protección que tenía el antiguo «modo reemplazo».
 */
import { State } from '../../core/state.js';
import { ConfirmDialog } from '../../ui/confirm-dialog.js';

/** «Ver detalle»: abre/cierra una fila ya cargada (sources.css la contrae a un renglón). */
function moreButton(row) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'src-more';
  button.title = 'Ver detalle';
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-label', `Ver detalle de ${row.querySelector('.src-name strong').textContent}`);
  button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';
  button.addEventListener('click', () => button.setAttribute('aria-expanded', String(row.classList.toggle('open'))));
  return button;
}

export const SourceTable = {
  wire() {
    for (const row of document.querySelectorAll('#bridgeList .src-row')) row.querySelector('.src-actions').append(moreButton(row));
    document.getElementById('bridgeList').addEventListener('click', async event => {
      const button = event.target.closest('[data-load]');
      if (!button) return;
      if (button.closest('.src-row').classList.contains('done') && State.edits.length) {
        const ok = await ConfirmDialog.confirm({
          title: `Ya hiciste ${State.edits.length} corrección(es) manual(es)`,
          body: 'Al reemplazar una fuente se vuelve a cruzar todo y esas correcciones podrían perderse. ¿Continuar?',
          confirmLabel: 'Continuar', danger: true,
        });
        if (!ok) return;
      }
      document.getElementById(button.dataset.load).click();
    });
  },
};
