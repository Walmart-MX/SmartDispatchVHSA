/**
 * ui/source-check-detail.js
 * HTML del detalle de la tarjeta "Validación de fuentes" (Preparación).
 * Puro: recibe el resultado de compareExcelPdf() y devuelve un string — sin
 * tocar el DOM ni State. Los checkboxes de "solo en PDF" llevan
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
    + (solo.length
        ? group(`Encontradas solo en PDF (${solo.length}) — marca las que quieras incluir`,
                `<div class="sc-detail-list sc-pdf-only-list">${solo.map(onlyInPdfItem).join('')}</div>`)
        : '');
}
