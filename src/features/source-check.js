/**
 * features/source-check.js
 * SOURCE CHECK — comparador liviano e informativo entre las rutas/entregas
 * detectadas en el Excel macro (RUTEO NUEVO) y las detectadas en los PDFs
 * de carga. Pensado para dar visibilidad temprana en Preparación —
 * disponible en cuanto Excel + PDF están cargados, sin esperar a las
 * otras 2 fuentes obligatorias (WTMS / Status de despacho).
 *
 * NO ES LA FUENTE DE VERDAD DE INTEGRIDAD — esa sigue siendo
 * features/validation/sve.js (reglas 'pdf_ambiguous' / 'dette_sin_pdf'),
 * que corre sobre el resultado real de processors/merge.js, con toda su
 * lógica de prioridad de match, fallback seguro por ruta y distinción
 * ambigüedad-real vs entrega-ausente. Este módulo es deliberadamente más
 * simple: compara únicamente por clave "ruta||entrega", sin reproducir
 * esa lógica — el objetivo es un vistazo rápido en Preparación, no una
 * segunda fuente de verdad. Por diseño es puramente informativo: nunca
 * escribe en State, nunca bloquea el merge ni la exportación (ver
 * events.js/ui.js, que solo lo usan para pintar una tarjeta).
 *
 * Clave de comparación:
 *   - Excel: ruta + (DETTE.1 || DETTE) — mismo criterio de campo que ya
 *     usa processors/merge.js para armar _rowId.
 *   - PDF: ruta + destino, deduplicado por REFERENCIA de objeto — un
 *     mismo bloque de State.pdfData puede estar indexado dos veces
 *     (por factura y por destino, ver events.js → handlePDFs()); sin
 *     este dedupe un mismo bloque físico se contaría dos veces. Mismo
 *     truco que ya usa merge.js en su fallback por ruta.
 *
 * Función pura de solo lectura sobre State — no lo muta, no importa
 * Supabase, no participa en runMerge()/runSVE()/exportación.
 *
 * RUTAS SIN PDF (nov-2026, día 28-11): una ruta del Excel sin NINGÚN bloque
 * de PDF ya no se pierde entre las entregas sueltas de "Faltantes en PDF" —
 * se reporta aparte, una vez por ruta (`rutasSinPdf`), y dice si su PDF ni
 * siquiera se cargó o si se cargó pero no se pudo leer (State.pdfSinDatos,
 * caso real 1104.pdf con facturas "04659…"). diffCount NO cambia: sigue
 * contando cada entrega faltante, solo cambia cómo se agrupan para mostrarlas.
 *
 * Dependencias:
 *   - State (core/state.js) — lee State.xlsData / State.pdfData / State.pdfSinDatos
 *   - COL_RUTA, COL_DETTE_E, COL_DETTE_F (core/constants.js)
 */
import { State } from '../core/state.js';
import { COL_RUTA, COL_DETTE_E, COL_DETTE_F } from '../core/constants.js';

/** Formatea una clave interna "ruta||entrega" a texto legible "ruta · entrega". @private */
function _fmtKey(key) {
  const [ruta, entrega] = key.split('||');
  return entrega ? `${ruta} · ${entrega}` : ruta;
}

/**
 * Archivo PDF que se cargó para `ruta` pero no dio entregas, o null. Un PDF
 * unificado ("1205-1206.pdf") cuenta para ambas rutas. @private
 */
function _archivoSinDatos(ruta) {
  for (const [archivo, base] of State.pdfSinDatos) {
    if (base === ruta || base.split('-').includes(ruta)) return archivo;
  }
  return null;
}

/**
 * Compara Excel vs PDF por clave ruta+entrega.
 *
 * @returns {null|{
 *   excelCount:number, pdfCount:number, matchCount:number, diffCount:number,
 *   missingInPdf:string[], onlyInPdf:string[],
 *   rutasSinPdf:Array<{ruta:string, entregas:number, archivo:string|null}>,
 *   status:'ok'|'warn'
 * }} — null si falta el Excel o no se intentó cargar ningún PDF.
 *   missingInPdf/onlyInPdf ya vienen formateados para mostrar tal cual
 *   en la UI ("ruta · entrega"). missingInPdf solo trae entregas de rutas
 *   que SÍ tienen PDF; las rutas sin ningún PDF van en rutasSinPdf
 *   (archivo = PDF cargado pero ilegible, null = no se cargó).
 */
export function compareExcelPdf() {
  const hayPdf = State.pdfData.size > 0 || State.pdfSinDatos.size > 0;
  if (!State.xlsData || !State.xlsData.length || !hayPdf) return null;

  const excelKeys = new Set();
  for (const row of State.xlsData) {
    const ruta = String(row[COL_RUTA] || '').trim();
    if (!ruta) continue;
    const detteF  = String(row[COL_DETTE_F] || '').trim();
    const detteE  = String(row[COL_DETTE_E] || '').trim();
    const entrega = detteF || detteE;
    excelKeys.add(ruta + '||' + entrega);
  }

  const seen = new Set();
  const pdfKeys = new Set();
  const pdfRutas = new Set();
  for (const [, block] of State.pdfData) {
    if (seen.has(block)) continue;
    seen.add(block);
    const ruta = String(block.ruta || '').trim();
    if (!ruta) continue;
    pdfRutas.add(ruta);
    pdfKeys.add(ruta + '||' + String(block.destino || '').trim());
  }

  const missingAll   = [...excelKeys].filter(k => !pdfKeys.has(k));
  const onlyInPdf    = [...pdfKeys].filter(k => !excelKeys.has(k));
  const matchCount   = excelKeys.size - missingAll.length;
  const diffCount    = missingAll.length + onlyInPdf.length;

  const missingInPdf = [];
  const sinPdf = new Map();   // ruta → entregas del Excel (en orden del Excel)
  for (const key of missingAll) {
    const ruta = key.split('||')[0];
    if (pdfRutas.has(ruta)) missingInPdf.push(key);
    else sinPdf.set(ruta, (sinPdf.get(ruta) || 0) + 1);
  }

  return {
    excelCount: excelKeys.size,
    pdfCount:   pdfKeys.size,
    matchCount,
    diffCount,
    missingInPdf: missingInPdf.map(_fmtKey),
    onlyInPdf:    onlyInPdf.map(_fmtKey),
    rutasSinPdf:  [...sinPdf].map(([ruta, entregas]) => ({ ruta, entregas, archivo: _archivoSinDatos(ruta) })),
    status: diffCount === 0 ? 'ok' : 'warn'
  };
}
