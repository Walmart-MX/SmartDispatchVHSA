/**
 * processors/pdf-only.js
 * ENTREGAS "SOLO EN PDF" (dic-2026, decisión de Eduardo): una entrega que
 * viene en el PDF de carga pero NO en el Excel de rutas antes se quedaba
 * fuera sin más. Ahora la tarjeta "Validación de fuentes" deja decidir, una
 * por una, si se INCLUYE en el despacho (State.includedPdfOnly).
 *
 * Cómo se incluye: se fabrica una fila sintética con el mismo formato que
 * una fila del Excel (ruta, DETTE, factura, fecha) y se le entrega a
 * runMerge() junto con las reales. Así el match con el PDF, el enrichment,
 * el SVE y la exportación corren SIN cambios — no hay una segunda tubería.
 *
 * Este módulo es la ÚNICA fuente de:
 *   - la clave de entrega "ruta||entrega" (Excel y PDF comparten criterio),
 *   - los bloques únicos del PDF (State.pdfData indexa el mismo objeto por
 *     factura y por destino — se dedupe por referencia),
 *   - cuántas filas debe tener State.merged (screenCount, regla K del SVE).
 *
 * Funciones puras de solo lectura sobre State. Dependencias: State,
 * COL_* (core/constants.js).
 */
import { State } from '../core/state.js';
import { COL_RUTA, COL_DETTE_E, COL_DETTE_F, COL_FACT } from '../core/constants.js';
import { ROUTE_FIELDS } from './ruteo-status.js';

/** Campos de fecha que el resto de la tubería lee de una fila del Excel (ver COL_MAP['FECHA']). */
const DATE_FIELDS = ['FECHA', '_FECHA_DMY', '_FECHA_TEXT'];

const clean = v => String(v || '').trim();

/** Clave "ruta||entrega" de una fila del Excel — entrega = DETTE.1 || DETTE (igual que merge.js). */
export function excelEntregaKey(row) {
  const entrega = clean(row[COL_DETTE_F]) || clean(row[COL_DETTE_E]);
  return clean(row[COL_RUTA]) + '||' + entrega;
}

/** Clave "ruta||destino" de un bloque del PDF. */
export function pdfEntregaKey(block) {
  return clean(block.ruta) + '||' + clean(block.destino);
}

/** Bloques únicos de State.pdfData con ruta, en orden de carga: [{ key, block }]. */
export function pdfBlocks() {
  const seen = new Set();
  const out = [];
  for (const [, block] of State.pdfData) {
    if (seen.has(block) || !clean(block.ruta)) continue;
    seen.add(block);
    out.push({ key: pdfEntregaKey(block), block });
  }
  return out;
}

/** Bloques del PDF cuya entrega no está en el Excel: [{ key, block }]. [] si no hay Excel. */
export function pdfOnlyBlocks() {
  if (!State.xlsData || !State.xlsData.length) return [];
  const excelKeys = new Set(State.xlsData.map(excelEntregaKey));
  return pdfBlocks().filter(({ key }) => !excelKeys.has(key));
}

/**
 * Fila sintética (formato Excel) para un bloque solo-PDF; la fecha se hereda del día cargado.
 *
 * Si la ruta SÍ está en el ruteo (le falta esa entrega, p. ej. sin CAJAS), hereda sus datos de
 * RUTA (cortina, seteo, tractor, horas… — ROUTE_FIELDS) de la primera fila de esa ruta: antes
 * "Incluir" las dejaba vacías y parecía que ignoraba el ruteo (caso 6407 del 10-12).
 * Si la ruta no está en el ruteo, no hay de dónde heredar.
 */
function syntheticRow(block, baseRow) {
  const row = { _pdfOnly: true };
  DATE_FIELDS.forEach(f => { if (baseRow[f] !== undefined) row[f] = baseRow[f]; });
  const ruta = clean(block.ruta);
  const sibling = State.xlsData.find(r => clean(r[COL_RUTA]) === ruta);
  if (sibling) ROUTE_FIELDS.forEach(f => { if (sibling[f] !== undefined) row[f] = sibling[f]; });
  row[COL_RUTA]    = ruta;
  row[COL_DETTE_E] = clean(block.destino);
  row[COL_DETTE_F] = clean(block.destino);
  row[COL_FACT]    = clean(block.factura);
  return row;
}

/** Filas sintéticas de las entregas solo-PDF que el usuario decidió incluir. */
export function includedPdfOnlyRows() {
  if (!State.includedPdfOnly.size) return [];
  return pdfOnlyBlocks()
    .filter(({ key }) => State.includedPdfOnly.has(key))
    .map(({ block }) => syntheticRow(block, State.xlsData[0]));
}

/**
 * Filas que entran a runMerge(): las del Excel + las solo-PDF incluidas,
 * cada una pegada a la última fila de su misma ruta (o al final si la ruta
 * no existe en el Excel) para que el orden de exportación siga por ruta.
 */
export function rowsForMerge() {
  const extra = includedPdfOnlyRows();
  if (!extra.length) return State.xlsData;
  const rows = [...State.xlsData];
  for (const row of extra) {
    const ruta = clean(row[COL_RUTA]);
    let last = -1;
    rows.forEach((r, i) => { if (clean(r[COL_RUTA]) === ruta) last = i; });
    rows.splice(last < 0 ? rows.length : last + 1, 0, row);
  }
  return rows;
}

/**
 * Entregas que deben quedar en State.merged ANTES de exclusiones (regla K
 * del SVE): filas del Excel + solo-PDF incluidas. 0 si no hay Excel.
 */
export function screenCount() {
  return State.xlsData ? State.xlsData.length + includedPdfOnlyRows().length : 0;
}
