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
 * SIN CAJAS (dic-2026, ruta 5405 del 09-12): la ruta entera venía en el ruteo sin
 * CAJAS, ruteo-status.js no la tomó como entregas y sus 5 tiendas salían "solo en
 * PDF" — cierto para la app, engañoso para el equipo. Cada solo-PDF trae ahora
 * `sinCajas` (está en State.xlsSinCajas) para mostrarla aparte. diffCount NO cambia.
 *
 * Dependencias:
 *   - State (core/state.js) — lee State.xlsData / State.xlsSinCajas / State.pdfData / State.pdfSinDatos / State.pdfConteo / State.includedPdfOnly
 *   - excelEntregaKey, pdfBlocks (processors/pdf-only.js) — claves y bloques compartidos con merge.js
 *   - COL_RUTA (core/constants.js)
 */
import { State } from '../core/state.js';
import { excelEntregaKey, pdfBlocks } from '../processors/pdf-only.js';
import { COL_RUTA } from '../core/constants.js';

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
 * SOLO EN PDF (dic-2026): cada una trae `included` (decisión del usuario,
 * State.includedPdfOnly — ver processors/pdf-only.js). Las incluidas YA NO
 * cuentan como diferencia: son una decisión tomada, no un pendiente.
 *
 * @returns {null|{
 *   excelCount:number, pdfCount:number, matchCount:number, diffCount:number,
 *   missingInPdf:string[], onlyInPdf:Array<{key:string,label:string,included:boolean,sinCajas:boolean}>,
 *   rutasSinPdf:Array<{ruta:string, entregas:number, archivo:string|null}>,
 *   pdfConteo:Array<{archivo:string, ruta:string, declaradas:number, leidas:number}>,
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
    if (String(row[COL_RUTA] || '').trim()) excelKeys.add(excelEntregaKey(row));
  }

  const blocks   = pdfBlocks();
  const pdfKeys  = new Set(blocks.map(b => b.key));
  const pdfRutas = new Set(blocks.map(b => String(b.block.ruta).trim()));

  const missingAll   = [...excelKeys].filter(k => !pdfKeys.has(k));
  const onlyInPdf    = [...pdfKeys].filter(k => !excelKeys.has(k))
    .map(key => ({
      key, label: _fmtKey(key),
      included: State.includedPdfOnly.has(key),
      sinCajas: State.xlsSinCajas.has(key)   // sí está en el ruteo, pero sin CAJAS
    }));
  const matchCount   = excelKeys.size - missingAll.length;
  const diffCount    = missingAll.length + onlyInPdf.filter(o => !o.included).length;

  const missingInPdf = [];
  const sinPdf = new Map();   // ruta → entregas del Excel (en orden del Excel)
  for (const key of missingAll) {
    const ruta = key.split('||')[0];
    if (pdfRutas.has(ruta)) missingInPdf.push(key);
    else sinPdf.set(ruta, (sinPdf.get(ruta) || 0) + 1);
  }

  // PDFs cuyo conteo declarado no cuadra con lo leído (State.pdfConteo). Es una alerta
  // APARTE de diffCount: cuando la fila perdida es la que el Excel ya había quitado
  // (dropSinPdf), Excel y PDF "concilian" perfecto y aun así falta una entrega.
  const pdfConteo = [...State.pdfConteo].map(([archivo, c]) => ({ archivo, ...c }));

  return {
    excelCount: excelKeys.size,
    pdfCount:   pdfKeys.size,
    matchCount,
    diffCount,
    missingInPdf: missingInPdf.map(_fmtKey),
    onlyInPdf,
    rutasSinPdf:  [...sinPdf].map(([ruta, entregas]) => ({ ruta, entregas, archivo: _archivoSinDatos(ruta) })),
    pdfConteo,
    status: diffCount === 0 && !pdfConteo.length ? 'ok' : 'warn'
  };
}
