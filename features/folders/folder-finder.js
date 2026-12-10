/**
 * features/folders/folder-finder.js
 * Encuentra los archivos de un día dentro de una carpeta elegida por el usuario.
 * Es el mismo criterio que bridge/sd-bridge.ps1 (Find-Ruteo / Find-Status / Find-Pdfs),
 * pero corriendo en el navegador sobre FileSystemDirectoryHandle: sin Bridge, sin token.
 *
 * Solo lee. No toca State ni el DOM. `root` puede ser cualquier FileSystemDirectoryHandle
 * (en las pruebas, uno de OPFS: misma API que una carpeta real).
 *
 * Carpetas raíz que espera cada tipo:
 *   ruteo  : la que contiene las carpetas de mes ("12 DICIEMBRE") con "RUTEO dd-mm-aaaa.xlsx"
 *   status : la que contiene "12 STATUS ... DICIEMBRE 2026.xlsm"
 *   pdfs   : la que contiene las carpetas "SW 49" (cada una con "dd-mm-aaaa\*.pdf")
 *   facturacion : APAGADA (ver FACTURACION_BY_FOLDER). La que llena bridge/Copiar-Facturacion.ps1 con
 *                 "FACTURACION dd-mm-aaaa.txt"
 *
 * TOPE DE ELEMENTOS (dic-2026): recorrer una carpeta con dir.values() es una llamada al proceso del navegador POR
 * ENTRADA. Una carpeta de facturación apuntando a EMAIL_PROD (~218 mil archivos) congelaba Edge minutos: se atoraban
 * IndexedDB, el selector de carpetas y todo lo demás. Ninguna carpeta correcta pasa de unas decenas de elementos.
 */
const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO',
               'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];

/** "2026-12-04" → partes de texto, sin pasar por Date (no hay zona horaria que estorbe). */
function dayParts(iso) {
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw new Error('fecha invalida (usa AAAA-MM-DD)');
  const [, yyyy, mm, dd] = m;
  return { yyyy, mm, dd, mes: MESES[Number(mm) - 1] };
}

const result = (folder, files) => ({ found: files.length > 0, folder, files });

const MAX_ENTRIES = 3000;

/** dir.values() con tope: si la carpeta es enorme, se dice en vez de congelar el navegador. */
async function* entriesOf(dir) {
  let seen = 0;
  for await (const handle of dir.values()) {
    if (++seen > MAX_ENTRIES) {
      throw new Error(`La carpeta «${dir.name}» tiene más de ${MAX_ENTRIES} elementos: no es la correcta. Elige la carpeta que corresponde.`);
    }
    yield handle;
  }
}

/** Subcarpeta por nombre, o null si no existe. */
async function subdir(dir, name) {
  try { return await dir.getDirectoryHandle(name); }
  catch (e) { if (e.name === 'NotFoundError') return null; throw e; }
}

/** Archivos de `dir` cuyo nombre cumple `accept` (ignora los temporales "~$" de Excel). */
async function filesIn(dir, accept) {
  if (!dir) return [];
  const out = [];
  for await (const h of entriesOf(dir)) {
    if (h.kind === 'file' && !h.name.startsWith('~$') && accept.test(h.name)) out.push(await h.getFile());
  }
  return out;
}

const newest = files => [...files].sort((a, b) => b.lastModified - a.lastModified).slice(0, 1);

async function findRuteo(root, p) {
  const accept = new RegExp(`^RUTEO ${p.dd}-${p.mm}-${p.yyyy}.*\\.xls`, 'i');
  let folder = `${p.mm} ${p.mes}`;
  let hits = await filesIn(await subdir(root, folder), accept);
  if (!hits.length) {
    // Respaldo: el ruteo quedó en otra carpeta del año (p. ej. el mes vecino).
    for await (const sub of entriesOf(root)) {
      if (sub.kind !== 'directory') continue;
      hits = await filesIn(sub, accept);
      if (hits.length) { folder = sub.name; break; }
    }
  }
  return result(`${root.name}\\${folder}`, newest(hits));
}

async function findStatus(root, p) {
  // Solo el STATUS del mes y año: así no se confunde con la MACRO ni con otro mes.
  const accept = new RegExp(`^${p.mm} .*STATUS.* ${p.mes} ${p.yyyy}\\.xls[xmb]?$`, 'i');
  return result(root.name, newest(await filesIn(root, accept)));
}

async function findPdfs(root, p) {
  const day = `${p.dd}-${p.mm}-${p.yyyy}`;
  for await (const sw of entriesOf(root)) {
    if (sw.kind !== 'directory' || !/^SW /i.test(sw.name)) continue;
    const pdfs = await filesIn(await subdir(sw, day), /\.pdf$/i);
    if (pdfs.length) return result(`${root.name}\\${sw.name}\\${day}`, pdfs.sort((a, b) => a.name.localeCompare(b.name)));
  }
  return result(root.name, []);
}

async function findFacturacion(root, p) {
  // Nombre que deja Copiar-Facturacion.ps1; el contenido lo valida el procesador de la app.
  const accept = new RegExp(`^FACTURACION ${p.dd}-${p.mm}-${p.yyyy}\.txt$`, 'i');
  return result(root.name, newest(await filesIn(root, accept)));
}

/**
 * Facturación por carpeta: APAGADA de momento (dic-2026). Con ella en false ninguna pantalla la muestra y NADA
 * la lee, aunque la PC tenga una carpeta de facturación guardada de antes. El reporte se sigue cargando a mano
 * («Cargar archivo» / arrastrar a su fila) y por el Bridge, que lee con PowerShell sin tocar el navegador.
 * Para volver a encenderla basta ponerla en true; el tope de MAX_ENTRIES ya protege el recorrido.
 */
export const FACTURACION_BY_FOLDER = false;

const FINDERS = { ruteo: findRuteo, status: findStatus, pdfs: findPdfs, ...(FACTURACION_BY_FOLDER && { facturacion: findFacturacion }) };

/** Tipos de fuente que se pueden buscar en una carpeta (ruteo, status, pdfs y, si está encendida, facturacion). */
export const FOLDER_KINDS = Object.keys(FINDERS);

/**
 * @param {string} kind  'ruteo' | 'status' | 'pdfs'
 * @param {FileSystemDirectoryHandle} root
 * @param {string} iso   'AAAA-MM-DD'
 * @returns {Promise<{found:boolean, folder:string, files:File[]}>}
 */
export async function findInFolder(kind, root, iso) {
  const finder = FINDERS[kind];
  if (!finder) throw new Error(`kind desconocido: ${kind}`);
  return finder(root, dayParts(iso));
}
