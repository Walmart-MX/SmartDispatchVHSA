/**
 * processors/ruteo-status.js
 * Reemplazo de las macros `ArbeyJr` + `POST_PROCESO_UNIFICADO_FINAL`
 * (MACRO DESPACHO V2.xlsm). Convierte la hoja CRUDA "RUTEO NUEVO " del
 * libro ESTATUS RUTAS (formato de dos niveles: una fila-encabezado por
 * ruta + filas de entrega) en la tabla plana "RUTEO NUEVO" que ya
 * consume el resto de la app (mismas columnas y tipos que producía la
 * macro). Validado fila por fila contra un resultado real de la macro
 * (ver docs/MACROS_REEMPLAZADAS.md).
 *
 * Es PURO: recibe la matriz de la hoja (array de arrays, `raw:true`,
 * horas como fracción de día) — quien lee el libro es excel.js.
 *
 * REGLAS (extraídas del VBA, no supuestas):
 *   - Una RUTA nueva la abre isRouteHeader() (ver su nota): ID numérico válido
 *     (utils/route-id.js), datos de ruta (seteo / TIF-FITO / CONGE-REFRI) y fila
 *     anterior sin entrega. "CONGELADO", "RESP", unidades y precintos en la columna
 *     RUTA son anotaciones: NUNCA parten una ruta (caso 2116 del 06-12-2026).
 *   - Datos de RUTA (cortina, unidad, setéo, horas, T.E/T.R, TIF/FITO)
 *     viven SOLO en la fila-encabezado y se repiten en cada entrega.
 *   - Entrega = fila con DETTE numérico y CAJAS que empieza con número
 *     (las filas "ENTREGA A TIENDA", separadores y marcas sueltas se
 *     descartan). CAJAS con texto ("3T" = 3 tarimas movidas por sistema,
 *     ej. ruta 6307/4914 del 22-10) se CONSERVA tal cual — el equipo
 *     necesita verlo así (la macro lo convertía en 3 con Val()).
 *   - SIN CAJAS (dic-2026, ruta 5405 del 09-12): una fila con DETTE numérico
 *     pero CAJAS vacía NO es entrega (la regla de arriba no cambia), pero ya
 *     no se pierde en silencio: sale en `sinCajas` para que la Validación de
 *     fuentes diga "está en el ruteo pero sin CAJAS" en vez de "solo en PDF".
 *   - TRACTOR = valor de la columna RUTA en la fila SIGUIENTE al
 *     encabezado; si está vacío, se usa la UNIDAD.
 *   - Horas (LLEGADA/SOLICITUD/FORMADO/ENRAMPE/RETIRO/CASETA):
 *     fecha = FECHA − (hora > 0.91666 ? 1 : 0) + hora  (una hora pasada
 *     de las 22:00 pertenece al día anterior). Vacío → VACÍO (decisión
 *     24-10: la macro ponía FECHA 00:00, un dato falso que además ensuciaba
 *     RETIRO VS DESPACHO — 7108 del 23-10).
 *   - SETEO: "3°C" según TIF/FITO → TIF|TIF/FITO=REFRI,
 *     FITO|N/A|NA|DIC=FRUTA, otro=REVISAR; "-22°C" = CONGE. "NA" sin
 *     diagonal = N/A (decisión 24-10; la macro daba REVISAR: 6406 del 22-10).
 *   - ENT1: "ENT1", "2", "3"… por ruta; el último lleva "U". Siempre TEXTO,
 *     igual que la macro (23-10: 92 filas salían como número). Ver ent1Label().
 *
 * DIFERENCIA INTENCIONAL con la macro: la macro rellenaba cualquier
 * celda vacía con la de arriba (podía copiar el T.E de OTRA ruta). Aquí
 * una celda vacía se queda vacía.
 *
 * Marca `_HUB_MARCA` ("DESCO MERIDA", "DESCO TUXTLA", "FRIALSA") en las
 * filas de rutas que descargan en un HUB — la usa processors/desco.js
 * (paso que antes era manual). La marca puede venir en la columna RUTA o
 * en la columna DETTE (ruta 6108 del 22-10: "FRIALSA" en DETTE).
 *
 * COLUMNAS FIJAS POR POSICIÓN (RUTEO_COLS, core/constants.js): el orden de
 * la hoja nunca cambia, los títulos sí (un título mal escrito dejaba sin
 * remolques). El título solo se compara para AVISAR y para reconocer el
 * formato crudo (basta la mitad en su lugar, ver isRuteoStatusHeader).
 */
import { stripAccents } from '../utils/format.js';
import { operativeDateTime } from '../utils/date.js';
import { colLetter } from '../utils/sheet.js';
import { isRouteId } from '../utils/route-id.js';
import { RUTEO_COLS as C } from '../core/constants.js';

const norm = h => String(h ?? '').toUpperCase().replace(/[.\s]/g, '');
const has  = v => v !== '' && v !== null && v !== undefined;
const isNum = v => typeof v === 'number' && isFinite(v);
/** CAJAS de una entrega: número, o texto que empieza con número ("3T"). */
const isCajas = v => isNum(v) || /^\d/.test(String(v ?? '').trim());

/** Mínimo de títulos en su posición para reconocer el formato crudo (el ya procesado por la macro coincide en 1). */
const RAW_MIN_MATCHES = Math.ceil(Object.keys(C).length / 2);

/** Títulos que no coinciden con su posición: ['F dice "REMOLQUE" (esperaba UNIDAD)']. */
export function ruteoHeaderWarnings(headerRow) {
  return Object.entries(C)
    .filter(([title, i]) => norm(headerRow?.[i]) !== norm(title))
    .map(([title, i]) => `${colLetter(i)} dice "${String(headerRow?.[i] ?? '').trim()}" (esperaba ${title})`);
}

/** ¿Esta fila de encabezado es la hoja cruda de ESTATUS RUTAS? (tolera títulos cambiados) */
export function isRuteoStatusHeader(headerRow) {
  return Object.keys(C).length - ruteoHeaderWarnings(headerRow).length >= RAW_MIN_MATCHES;
}

/**
 * Etiqueta ENT1 de la entrega i (0-based) de `total`: "ENT1", "2", …, "nU".
 * Única fuente de la regla — también la usa desco.js al renumerar.
 */
export function ent1Label(i, total) {
  if (i === 0) return 'ENT1';
  return i === total - 1 ? `${i + 1}U` : String(i + 1);
}

/**
 * FECHA operativa: la trae el nombre del archivo ("RUTEO 20-10-2026.xlsx")
 * y si no, hoy. La macro usaba TODAY() a ciegas.
 * @returns {{date: Date, fromName: boolean}}
 */
export function resolveFecha(fileName, now = new Date()) {
  const m = String(fileName || '').match(/(\d{1,2})[-_.\/](\d{1,2})[-_.\/](\d{4})/);
  if (m) {
    const [dd, mm, yyyy] = [+m[1], +m[2], +m[3]];
    const d = new Date(yyyy, mm - 1, dd);
    if (d.getFullYear() === yyyy && d.getMonth() === mm - 1 && d.getDate() === dd) return { date: d, fromName: true };
  }
  return { date: new Date(now.getFullYear(), now.getMonth(), now.getDate()), fromName: false };
}

/** Hora (fracción de día) → Date ajustado por cruce de medianoche (regla en utils/date.js); vacía → ''. */
function adjustedTime(fecha, v) {
  return isNum(v) ? operativeDateTime(fecha, v) : '';
}

function mapSeteo(seteo, tifFito) {
  const s = String(seteo ?? '').trim();
  if (s === '-22°C') return 'CONGE';
  if (s !== '3°C') return seteo;
  switch (String(tifFito ?? '').trim().toUpperCase()) {
    case 'TIF': case 'TIF/FITO': return 'REFRI';
    case 'FITO': case 'N/A': case 'NA': case 'DIC': return 'FRUTA';
    default: return 'REVISAR';
  }
}

/**
 * Marca de HUB en una celda ("DESCO MÉRIDA" → "DESCO MERIDA",
 * "FRIALSA" → "FRIALSA"); null si la celda no es una marca.
 * @private
 */
function hubMarker(v) {
  const s = stripAccents(String(v ?? '')).trim().toUpperCase().replace(/\s+/g, ' ');
  return /^DESCO\s+\S/.test(s) || s === 'FRIALSA' ? s : null;
}

/**
 * Campos de RUTA (no de entrega) de una fila plana: salen del encabezado y se repiten
 * en cada entrega (ver `base` en flattenRuteoStatus). Los usa pdf-only.js para que una
 * entrega incluida a mano herede los datos de su ruta. Si `base` cambia, cambia aquí.
 */
export const ROUTE_FIELDS = [
  'SETEO', 'TRACTOR', 'UNIDAD', 'CORTINA', 'LLEGADA', 'T.E', 'T.R',
  'SOLICITUD', 'FORMADO', 'ENRAMPE', 'RETIRO', 'CASETA', 'TIF/FITO', '_HUB_MARCA'
];

/** Entrega = fila con DETTE numérico y CAJAS que empieza con número. Única definición. */
const isEntrega = r => isNum(r[C.DETTE]) && isCajas(r[C.CAJAS]);
/** Tiene tienda (DETTE numérico) pero le faltan las CAJAS: parece entrega y no lo es. */
const isSinCajas = r => isNum(r[C.DETTE]) && !isCajas(r[C.CAJAS]);

/** Columnas que SOLO la fila-encabezado de una ruta real trae llenas (seteo y tipo de carga). */
const ROUTE_EVIDENCE = [C.SETEO, C['TIF/FITO'], C['CONGE/REFRI']];

/**
 * ¿La fila `r` abre una ruta nueva? (blindaje dic-2026, caso real 2116 del 06-12)
 *
 * Parecer encabezado (CORTINA llena, o ruta válida + CONGE/REFRI) NO basta: en
 * la 2116 la fila "CONGELADO" traía un número suelto en CORTINA y partía la
 * ruta en dos. Se exige además una de dos:
 *   - encabezado COMPLETO: ID válido (utils/route-id.js) + datos de ruta
 *     (seteo / TIF-FITO / CONGE-REFRI), o
 *   - SEPARACIÓN — la fila anterior no es una entrega (en blanco o con notas tipo
 *     "40FT" / "ENTREGA A TIENDA"; las rutas reales siempre vienen separadas) — y
 *     al menos ID válido o datos de ruta. Así una ruta con el ID mal escrito
 *     SIGUE saliendo (como "Ruta sin PDF"): un humano debe corregirla.
 * Lo demás son anotaciones en medio de una ruta y NO la parten.
 * @private
 */
function isRouteHeader(r, prevRow) {
  const validId = isRouteId(r[C.RUTA]);
  const looksLikeHeader = has(r[C.CORTINA]) || (validId && has(r[C['CONGE/REFRI']]));
  if (!looksLikeHeader) return false;
  const evidence = ROUTE_EVIDENCE.some(col => has(r[col]));
  if (validId && evidence) return true;
  const separated = !prevRow || !isEntrega(prevRow);
  return separated && (validId || evidence);
}

/**
 * ¿La fila `r` es la PRIMERA mitad de un encabezado partido en dos filas? (dic-2026,
 * caso real 6407 del 10-12: el ID y la unidad en una fila y la cortina, el seteo y
 * las horas en la de abajo, con la columna RUTA vacía — el equipo juntó dos rutas a
 * mano: "SE FACTURA EN RUTA 6406 Y FISICAMENTE SE VA EN RUTA 6407".)
 *
 * Ninguna de las dos mitades pasa isRouteHeader() sola (la 1ª no trae cortina ni
 * datos de ruta; la 2ª no trae ID válido y su fila anterior es entrega), así que
 * la ruta entera se pegaba a la anterior y desaparecía. Se exige: ID válido sin
 * datos de ruta aquí, fila anterior que no es entrega (ruta recién separada) y,
 * abajo, CORTINA + datos de ruta con la columna RUTA vacía.
 * @private
 */
function isSplitHeader(r, next, prevRow) {
  if (!next || !isRouteId(r[C.RUTA]) || has(r[C.CORTINA])) return false;
  if (ROUTE_EVIDENCE.some(col => has(r[col]))) return false;
  if (prevRow && isEntrega(prevRow)) return false;
  return has(next[C.CORTINA]) && !has(next[C.RUTA]) && ROUTE_EVIDENCE.some(col => has(next[col]));
}

/** Encabezado de una ruta partida: datos de ruta de la 2ª fila + ID y unidad de la 1ª. @private */
function mergeSplitHeader(first, second) {
  const head = [...second];
  head[C.RUTA] = first[C.RUTA];
  head[C.UNIDAD] = first[C.UNIDAD];
  return head;
}

/**
 * Agrupa las filas en rutas: { groups: [{ head, next, body, hub }], avisos }.
 *  - Fila con CORTINA que NO es encabezado → se queda en la ruta anterior (la más
 *    cercana) y se avisa.
 *  - Entregas ANTES de la primera ruta (antes se descartaban sin avisar) → se
 *    unen a la primera ruta (la más cercana) y se avisa.
 *  - Encabezado partido en dos filas (isSplitHeader) → una sola ruta; las dos filas
 *    son entregas de ella.
 * @private
 */
function groupRoutes(grid, headerIdx) {
  const groups = [];
  const avisos = [];
  let lead = [];                        // filas previas a la primera ruta
  let cur = null;
  let splitSecondRow = -1;              // 2ª mitad de un encabezado partido: ya pertenece a su ruta
  const openRoute = (head, next) => {
    const huerfanas = lead.filter(isEntrega).length;
    if (huerfanas) avisos.push(`${huerfanas} entregas sin ruta (antes de la ${head[C.RUTA]}) se unieron a la ruta ${head[C.RUTA]}`);
    groups.push(cur = { head, next, body: lead, hub: null });
    lead = [];
  };
  for (let i = headerIdx + 1; i < grid.length; i++) {
    const r = grid[i];
    if (i === splitSecondRow) {
      // ya cubierta por isSplitHeader(): ni abre ruta ni se avisa
    } else if (isRouteHeader(r, grid[i - 1])) {
      openRoute(r, grid[i + 1]);
    } else if (isSplitHeader(r, grid[i + 1], grid[i - 1])) {
      openRoute(mergeSplitHeader(r, grid[i + 1]), grid[i + 1]);
      splitSecondRow = i + 1;
    } else if (has(r[C.CORTINA])) {
      avisos.push(`fila ${i + 1} («${String(r[C.RUTA] ?? '').trim()}») no es una ruta${cur ? `: se unió a la ruta ${cur.head[C.RUTA]}` : ''}`);
    }
    (cur ? cur.body : lead).push(r);
  }
  for (const g of groups) g.hub = g.body.map(r => hubMarker(r[C.RUTA]) || hubMarker(r[C.DETTE])).find(Boolean) || null;
  return { groups, avisos };
}

/**
 * @param {Array<Array>} grid   matriz de la hoja alineada a la columna A (incluye encabezado)
 * @param {{fecha: Date}} opts
 * @returns {{rows: Array<object>, rutas: number, warnings: string[], avisos: string[],
 *   sinCajas: Array<{RUTA, DETTE}>}}
 *   warnings = títulos cambiados; avisos = filas que NO se tomaron como ruta (ver groupRoutes);
 *   sinCajas = filas con DETTE y sin CAJAS que se dejaron fuera, con forma de fila
 *   (RUTA/DETTE) para que excelEntregaKey() (processors/pdf-only.js) les saque la clave
 * @throws {Error} si el encabezado no es el formato crudo
 */
export function flattenRuteoStatus(grid, { fecha }) {
  const headerIdx = grid.findIndex(isRuteoStatusHeader);
  if (headerIdx < 0) throw new Error('La hoja no tiene el orden de ESTATUS RUTAS (A CORTINA · E RUTA · H DETTE · L CAJAS…).');
  const warnings = ruteoHeaderWarnings(grid[headerIdx]);

  const fechaDMY = { dd: fecha.getDate(), mm: fecha.getMonth() + 1, yyyy: fecha.getFullYear() };
  const out = [];
  const sinCajas = [];
  const { groups, avisos } = groupRoutes(grid, headerIdx);

  for (const g of groups) {
    const h = g.head;
    const tractorRaw = g.next && !has(g.next[C.CORTINA]) ? g.next[C.RUTA] : '';
    const unidad  = h[C.UNIDAD];
    const tifFito = h[C['TIF/FITO']];
    const base = {
      RUTA: h[C.RUTA],
      SETEO: mapSeteo(h[C.SETEO], tifFito),
      TRACTOR: has(tractorRaw) ? tractorRaw : unidad,
      UNIDAD: unidad,
      CORTINA: h[C.CORTINA],
      LLEGADA: adjustedTime(fecha, h[C.LLEGA]),
      'T.E': h[C['T.E.']],
      'T.R': h[C['T.R.']],
      SOLICITUD: adjustedTime(fecha, h[C.SOLICITUD]),
      FORMADO: adjustedTime(fecha, h[C.FORMADO]),
      ENRAMPE: adjustedTime(fecha, h[C.ENRAMPE]),
      RETIRO: adjustedTime(fecha, h[C.RETIRO]),
      CASETA: adjustedTime(fecha, h[C.CASETA]),
      'TIF/FITO': tifFito
    };
    g.body.filter(isSinCajas).forEach(r => sinCajas.push({ RUTA: h[C.RUTA], DETTE: r[C.DETTE] }));
    const entregas = g.body.filter(isEntrega);
    entregas.forEach((r, i) => {
      out.push({
        FECHA: new Date(fecha), DETTE: r[C.DETTE], CAJAS: r[C.CAJAS],
        ENT1: ent1Label(i, entregas.length),
        ...base, _FECHA_DMY: { ...fechaDMY }, ...(g.hub ? { _HUB_MARCA: g.hub } : {})
      });
    });
  }
  return { rows: out, rutas: groups.length, warnings, avisos, sinCajas };
}
