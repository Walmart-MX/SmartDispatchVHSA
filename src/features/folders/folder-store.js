/**
 * features/folders/folder-store.js
 * Carpetas del día que el usuario elige UNA vez por equipo (ruteos, status, PDFs, facturación).
 *
 * El navegador no deja escribir una ruta de texto, pero SÍ recuerda una carpeta
 * elegida con showDirectoryPicker(): el FileSystemDirectoryHandle se guarda en
 * IndexedDB (es clonable) y sobrevive a cerrar la app. Lo único que se repite por
 * sesión es el permiso de lectura (ensureRead), que Edge pide con un clic.
 *
 * Solo persistencia, selector y permisos: no busca archivos (folder-finder.js) ni toca el
 * DOM (folder-panel.js).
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
 * última vez ESE tipo de carpeta. Devuelve null SOLO si el usuario cancela; cualquier otro
 * rechazo del navegador (política de la empresa, carpeta del sistema...) se lanza para que la
 * pantalla lo explique con describePickError(): nunca un fallo mudo.
 */
export async function pickFolder(kind) {
  try {
    return await window.showDirectoryPicker({ id: kind, mode: 'read' });
  } catch (e) {
    if (e.name === 'AbortError') return null;
    throw e;
  }
}

/** Texto para el usuario cuando el navegador rechaza el selector. */
export function describePickError(e) {
  if (e?.name === 'SecurityError') {
    return 'Edge no dejó usar esa carpeta. Bloquea el Escritorio, Documentos o Descargas completos, las raíces de disco y las carpetas del sistema: elige una SUBCARPETA (p. ej. Documentos\\SmartDispatch\\FACTURACION). Si tampoco deja una subcarpeta común, tu administrador bloqueó el acceso a carpetas en Edge (política de la empresa).';
  }
  if (e?.name === 'NotAllowedError') {
    return 'Edge rechazó abrir el selector (ya había uno abierto o hace falta un clic nuevo). Inténtalo de nuevo.';
  }
  return `No pude abrir el selector de carpetas (${e?.name || 'error'}: ${e?.message || 'sin detalle'}).`;
}

/**
 * Estado del permiso de lectura SIN preguntar: 'granted' | 'prompt' | 'denied'.
 * ('prompt' = hay que pedirlo con un clic; 'denied' = el usuario o la empresa lo bloqueó.)
 */
export async function readPermission(handle) {
  try { return await handle.queryPermission({ mode: 'read' }); }
  catch { return 'denied'; }
}

/**
 * Pide el permiso de lectura si falta y devuelve el estado final: 'granted' | 'prompt' | 'denied'.
 * Edge solo deja preguntar con un clic reciente y casi siempre UNA carpeta por clic: si se
 * niega a preguntar devuelve 'prompt' ("aún falta preguntar"), que NO es lo mismo que 'denied'
 * ("bloqueado"): la pantalla le pide al usuario cosas distintas en cada caso.
 */
export async function ensureRead(handle) {
  const state = await readPermission(handle);
  if (state !== 'prompt') return state;
  try { return await handle.requestPermission({ mode: 'read' }); }
  catch { return 'prompt'; }
}
