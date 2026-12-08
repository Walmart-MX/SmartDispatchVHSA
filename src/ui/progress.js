/**
 * ui/progress.js — barra de progreso de carga (#progBar), dic-2026.
 *
 * Antes cada cargador (PDFs, Excel, WTMS, Facturación) la prendía y apagaba por su cuenta: durante «Buscar y cargar»
 * parpadeaba entre fuentes, volvía a 0 % cinco veces y vivía arriba de la tabla, fuera de la vista.
 * Ahora:
 *   - Un LOTE (begin/step/done/end) junta las fuentes en UNA pasada de 0 a 100 %. Dentro del lote, lo que hagan los
 *     cargadores (show/set/hide) solo mueve el tramo de SU fuente y le pone el detalle («archivo 40 de 103»).
 *   - Fuera de un lote (cargar un archivo a mano) se comporta como siempre.
 *   - Al cerrar el lote queda «Listo» (verde, o ámbar si faltó algo) un momento y se va sola.
 * El aspecto (pegada bajo la barra superior, rayas animadas) vive en el CSS de .prog-bar (index.html).
 */
const DONE_MS = 1800;

let batch = null;     // { total, done, label, detail } mientras corre «Buscar y cargar»
let closeTimer = 0;

const $ = id => document.getElementById(id);

function open() {
  clearTimeout(closeTimer);
  $('progBar').classList.remove('done', 'partial');
  $('progBar').classList.add('on');
}

function close() {
  clearTimeout(closeTimer);
  $('progBar').classList.remove('on', 'done', 'partial');
}

/** fraction 0..1 · label null = no tocar el texto · pctText reemplaza el «NN %». */
function paint(fraction, label, pctText) {
  const pct = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
  $('progFill').style.width = `${pct}%`;
  $('progPct').textContent = pctText ?? `${pct}%`;
  $('progBar').querySelector('.prog-track')?.setAttribute('aria-valuenow', String(pct));
  if (label != null) $('progLabel').textContent = label;
}

function paintBatch(fraction) {
  const step = Math.min(batch.done + 1, batch.total);
  const detail = batch.detail ? ` — ${batch.detail}` : '';
  paint((batch.done + fraction) / batch.total, `Cargando ${batch.label || 'fuentes'} · ${step} de ${batch.total}${detail}`);
}

export const Progress = {
  show(label) {
    if (batch) { batch.detail = ''; paintBatch(0); return; }
    open();
    paint(0, label || 'Procesando…');
  },

  set(value, total, name) {
    if (batch) { batch.detail = name ? `${name} (${value} de ${total})` : ''; paintBatch(value / total); return; }
    paint(value / total, name ? `Procesando — ${name}` : null);
  },

  hide() {
    if (!batch) close();
  },

  /** Abre un lote de `total` fuentes. */
  begin(total) {
    batch = { total, done: 0, label: '', detail: '' };
    open();
    paintBatch(0);
  },

  /** Empieza la fuente `label` del lote. */
  step(label) {
    if (!batch) return;
    batch.label = label;
    batch.detail = '';
    paintBatch(0);
  },

  /** Terminó (bien o mal) la fuente en curso. */
  done() {
    if (!batch) return;
    batch.done += 1;
    batch.detail = '';
    paintBatch(0);
  },

  /** Cierra el lote: «Listo» un momento (verde si `complete`, ámbar si faltó algo) y se oculta. */
  end(text, complete) {
    if (!batch) return;
    batch = null;
    $('progBar').classList.add('done');
    $('progBar').classList.toggle('partial', !complete);
    paint(1, text, '');
    closeTimer = setTimeout(close, DONE_MS);
  },
};
