/**
 * ui/source-check-detail.js
 * HTML del detalle de la tarjeta "Validación de fuentes" (Preparación).
 * Puro: recibe el resultado de compareExcelPdf() y devuelve un string — sin
 * tocar el DOM ni State. Los checkboxes de "solo en PDF" (y de "en el ruteo
 * pero sin CAJAS", que son solo-PDF con `sinCajas`) llevan
 * data-pdf-only="ruta||destino"; core/app.js los atiende por delegación
 * (un solo listener en #scDetail, no uno por casilla).
 */
import { escH } from '../utils/dom.js';

const plural = (n, word, many = `${word}s`) => `${n} ${n !== 1 ? many : word}`;

const group = (title, bodyHtml) => `
  <div class="sc-detail-group">
    <div class="sc-detail-group-title">${title}</div>
    ${bodyHtml}
  </div>`;

const list = items => `<div class="sc-detail-list">${items.join('<br>')}</div>`;

function sinPdfItem(s) {
  return `Ruta ${escH(s.ruta)} · ${plural(s.entregas, 'entrega')} — `
    + (s.archivo ? `su PDF (${escH(s.archivo)}) se cargó, pero no se pudo leer` : 'no se cargó su PDF');
}

/** PDF cuyo total declarado no cuadra con las filas que se pudieron leer. */
function conteoItem(c) {
  const falta = c.declaradas - c.leidas;
  return `<b>${escH(c.archivo)}</b> declara ${plural(c.declaradas, 'orden', 'ordenes')} de compra y se leyeron ${c.leidas}`
    + (falta > 0 ? ` — ${falta === 1 ? 'falta 1 entrega' : `faltan ${falta} entregas`}: revisa el PDF contra el Excel` : ' — revisa el PDF');
}

/** Casilla "Incluir" de una entrega que viene solo en el PDF. */
function onlyInPdfItem(o) {
  return `<label class="sc-pdf-only">
    <input type="checkbox" data-pdf-only="${escH(o.key)}"${o.included ? ' checked' : ''}>
    Incluir <b>${escH(o.label)}</b>
  </label>`;
}

/** Grupo de casillas "Incluir" (solo-PDF y sin-CAJAS comparten formato y listener): "Título (n) — qué hacer". */
const pdfOnlyGroup = (title, hint, items) => items.length
  ? group(`${title} (${items.length}) — ${hint}`,
          `<div class="sc-detail-list sc-pdf-only-list">${items.map(onlyInPdfItem).join('')}</div>`)
  : '';

/** Rutas (sin repetir, en orden) de las entregas que el ruteo trae sin CAJAS y nadie ha incluido. */
const rutasSinCajas = result => [...new Set((result.onlyInPdf || [])
  .filter(o => o.sinCajas && !o.included).map(o => o.key.split('||')[0]))];

/**
 * Frase para el resumen de la tarjeta (va antes de "Revisa la lista…"); '' si no aplica.
 * @param {object} result — salida de compareExcelPdf() (no null)
 */
export function sinCajasNote(result) {
  const rutas = rutasSinCajas(result);
  if (!rutas.length) return '';
  const lista = rutas.slice(0, 8).join(', ') + (rutas.length > 8 ? '…' : '');
  return `${rutas.length === 1 ? 'La ruta' : 'Las rutas'} ${lista} ${rutas.length === 1 ? 'está' : 'están'} en el ruteo pero sin CAJAS: `
    + 'llena la columna CAJAS del Excel y vuelve a cargarlo. ';
}

/**
 * @param {object} result — salida de compareExcelPdf() (no null)
 * @returns {string} HTML del detalle; '' si no hay nada que mostrar
 */
export function sourceCheckDetailHtml(result) {
  const conteo = result.pdfConteo || [];
  const sinPdf = result.rutasSinPdf || [];
  const solo   = result.onlyInPdf   || [];
  return (conteo.length ? group(`PDFs con conteo que no cuadra (${conteo.length})`, list(conteo.map(conteoItem))) : '')
    + (sinPdf.length ? group(`Rutas sin PDF (${sinPdf.length})`, list(sinPdf.map(sinPdfItem))) : '')
    + (result.missingInPdf.length
        ? group(`Faltantes en PDF (${result.missingInPdf.length})`, list(result.missingInPdf.map(v => escH(v))))
        : '')
    + pdfOnlyGroup('En el ruteo pero sin CAJAS', 'llena las CAJAS en el Excel y vuelve a cargarlo, o márcalas para incluirlas',
                   solo.filter(o => o.sinCajas))
    + pdfOnlyGroup('Encontradas solo en PDF', 'marca las que quieras incluir', solo.filter(o => !o.sinCajas));
}
