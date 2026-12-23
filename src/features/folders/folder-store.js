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
import { withTimeout } from '../../utils/timeout.js';

const DB_NAME = 'sd_folders';
const STORE   = 'handles';

let _db = null;   // UNA conexión compartida: abrir una por lectura multiplicaba las ocasiones de que el navegador se atorara

function openDb() {
  _db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      req.result.onversionchange = () => { req.result.close(); _db = null; };   // no estorba a otra ventana ni a repairStore()
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  }).catch(error => { _db = null; throw error; });
  return _db;
}

/** Olvida la conexión (por si quedó colgada): la siguiente lectura abre una nueva. */
export function resetStore() { _db = null; }

/** Una transacción de un solo paso: `step(store)` devuelve la petición cuyo resultado se entrega. */
async function run(mode, step) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx  = db.transaction(STORE, mode);
    const req = step(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror    = () => reject(tx.error);
    tx.onabort    = () => reject(tx.error || new Error('el navegador canceló la lectura'));
  });
}

export const saveFolder = (kind, handle) => run('readwrite', s => s.put(handle, kind));
export const loadFolder = kind => run('readonly', s => s.get(kind));

/**
 * Lee las carpetas recordadas. Abrir la memoria y leer cada carpeta llevan SU PROPIO tope: si algo se atora, el
 * error dice qué fue («Abrir la memoria…» o «Leer «ruteo»…»), y si una sola carpeta falla las demás llegan igual.
 * @returns {Promise<{handles: Map<string, FileSystemDirectoryHandle>, failed: {kind: string, error: Error}[]}>}
 */
export async function loadSaved(kinds, ms) {
  await withTimeout(openDb(), ms, 'Abrir la memoria de carpetas');
  const handles = new Map();
  const failed = [];
  await Promise.all(kinds.map(async kind => {
    try {
      const handle = await withTimeout(loadFolder(kind), ms, `Leer «${kind}»`);
      if (handle) handles.set(kind, handle);
    } catch (error) {
      failed.push({ kind, error });
    }
  }));
  return { handles, failed };
}

/**
 * Borra la memoria de carpetas (por si quedó dañada) para que se vuelva a crear limpia. Cuesta volver a elegir las
 * carpetas, por eso solo se llama a petición del usuario.
 */
export function repairStore() {
  resetStore();
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror   = () => reject(req.error);
    req.onblocked = () => reject(new Error('otra ventana de SmartDispatch tiene abierta la memoria de carpetas'));
  });
}

/**
 * Pide al navegador que NO desaloje las carpetas recordadas cuando falte espacio en disco (sin esto el almacenamiento
 * es «best-effort»). En Chromium/Edge no muestra ningún diálogo: lo decide por heurística (app instalada, uso frecuente...).
 * Nunca lanza ni se atora. @returns {Promise<boolean|null>} true/false = ¿quedó persistente?; null = sin soporte o sin respuesta.
 */
export function requestPersistence() {
  const storage = navigator.storage;
  if (!storage?.persist) return Promise.resolve(null);
  const ask = async () => (await storage.persisted()) || storage.persist();
  return withTimeout(ask(), 1500, 'Almacenamiento persistente').catch(() => null);
}

/** Datos técnicos de la PC para quien no puede abrir las herramientas del navegador. Nunca se atora (cada dato tiene tope). */
export async function describeStorage() {
  const quick = promise => withTimeout(Promise.resolve(promise), 1500, 'dato').catch(() => null);
  const edge = navigator.userAgent.match(/Edg\/([\d.]+)/);
  const databases = await quick(indexedDB.databases?.());
  const estimate = await quick(navigator.storage?.estimate?.());
  const persisted = await quick(navigator.storage?.persisted?.());
  return [
    edge ? `Edge ${edge[1]}` : navigator.userAgent.slice(0, 60),
    window.matchMedia('(display-mode: standalone)').matches ? 'app instalada' : 'pestaña',
    databases ? `bases: ${databases.map(db => `${db.name} v${db.version}`).join(', ') || 'ninguna'}` : 'bases: sin respuesta',
    estimate ? `datos del sitio ${Math.round(estimate.usage / 1048576)} MB de ${Math.round(estimate.quota / 1073741824)} GB` : 'datos del sitio: sin respuesta',
    `almacenamiento persistente: ${persisted == null ? 'sin respuesta' : persisted ? 'sí' : 'no'}`,
    `abierta desde ${location.origin}${location.pathname}`,   // cada dirección tiene su propia memoria de carpetas
  ].join(' · ');
}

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
