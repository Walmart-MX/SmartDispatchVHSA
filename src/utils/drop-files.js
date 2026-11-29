/**
 * src/utils/drop-files.js
 * Archivos de un drag & drop, entrando a las CARPETAS soltadas — nov-2026
 * ("carpeta del día" como opción principal de los PDFs de carga).
 *
 * `dataTransfer.files` solo trae la carpeta como una entrada vacía, sin su
 * contenido. Aquí se recorre con la API de entradas (webkitGetAsEntry, la
 * soportan Edge y Chrome) incluyendo subcarpetas, igual que el input
 * `webkitdirectory`. Sin carpetas en el drop, regresa `files` tal cual: el
 * camino de siempre no cambia para las otras tarjetas.
 *
 * Ojo: `items` y `files` solo se pueden leer DURANTE el evento drop, por eso
 * se leen antes del primer await.
 * @param {DataTransfer} dataTransfer
 * @returns {Promise<File[]>}
 */
export async function droppedFiles(dataTransfer) {
  const files = [...dataTransfer.files];
  const entries = [...(dataTransfer.items || [])]
    .filter(item => item.kind === 'file')
    .map(item => item.webkitGetAsEntry?.())
    .filter(Boolean);
  if (!entries.some(entry => entry.isDirectory)) return files;
  return (await Promise.all(entries.map(entryFiles))).flat();
}

/** @private Archivos de una entrada; si es carpeta, recursivo. */
async function entryFiles(entry) {
  if (entry.isFile) return [await new Promise((resolve, reject) => entry.file(resolve, reject))];
  const reader = entry.createReader();
  const children = [];
  // readEntries entrega por lotes (~100 en Chromium): se lee hasta un lote vacío.
  for (;;) {
    const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) break;
    children.push(...batch);
  }
  return (await Promise.all(children.map(entryFiles))).flat();
}
