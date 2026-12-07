/**
 * features/folders/folder-store.js
 * Carpetas del día que el usuario elige UNA vez por equipo (ruteos, status, PDFs).
 *
 * El navegador no deja escribir una ruta de texto, pero SÍ recuerda una carpeta
 * elegida con showDirectoryPicker(): el FileSystemDirectoryHandle se guarda en
 * IndexedDB (es clonable) y sobrevive a cerrar la app. Lo único que se repite por
 * sesión es el permiso de lectura (ensureRead), que Edge pide con un clic.
 *
 * Solo persistencia y permisos: no busca archivos (folder-finder.js) ni toca el DOM
 * (folder-panel.js).
 */
const DB_NAME = 'sd_folders';
const STORE   = 'handles';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror   = () => reject(req.error);
  });
}

/** Una transacción de un solo paso: `step(store)` devuelve la petición cuyo resultado se entrega. */
async function run(mode, step) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx  = db.transaction(STORE, mode);
    const req = step(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(req.result); };
    tx.onerror    = () => { db.close(); reject(tx.error); };
  });
}

export const saveFolder   = (kind, handle) => run('readwrite', s => s.put(handle, kind));
export const loadFolder   = kind => run('readonly', s => s.get(kind));
export const forgetFolder = kind => run('readwrite', s => s.delete(kind));

/** ¿Este navegador puede recordar carpetas? (Edge/Chrome sí; Firefox/Safari no). */
export const folderPickerSupported = () => typeof window.showDirectoryPicker === 'function';

/**
 * Abre el selector de carpetas. `id` hace que el selector arranque donde se eligió la
 * última vez ESE tipo de carpeta. Devuelve null si el usuario cancela.
 */
export async function pickFolder(kind) {
  try {
    return await window.showDirectoryPicker({ id: kind, mode: 'read' });
  } catch (e) {
    if (e.name === 'AbortError') return null;
    throw e;
  }
}

/**
 * ¿Tenemos permiso de lectura sobre la carpeta? Si falta lo pide — eso exige un clic
 * reciente del usuario, por eso se llama al principio del manejador del botón.
 */
export async function ensureRead(handle) {
  const opts = { mode: 'read' };
  if ((await handle.queryPermission(opts)) === 'granted') return true;
  try { return (await handle.requestPermission(opts)) === 'granted'; }
  catch { return false; }   // sin clic reciente el navegador se niega: se pide de nuevo al pulsar
}
