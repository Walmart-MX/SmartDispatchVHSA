/**
 * features/folders/copy-now.js
 * «Copiar ahora» (fila Facturación de «Mis carpetas»): pide a Windows que ejecute
 * bridge/Copiar-Facturacion.ps1 y ESPERA a que termine, para que el usuario vea el resultado en vez
 * de preguntarse si pasó algo (la copia corre oculta y EMAIL_PROD es enorme: de unos segundos a ~1 min).
 *
 * Cómo: un enlace al protocolo `smartdispatch-copia:` (lo registra «Activar copia automatica de
 * facturacion.cmd», una vez, en el usuario actual). Cómo sabe que terminó: el script deja
 * `ultima-copia.log` en la carpeta de facturación al acabar; aquí se mira que cambie su fecha.
 * Sin permiso de lectura de esa carpeta solo se pide la copia (no se puede esperar).
 */
export const COPY_URL = 'smartdispatch-copia:run';   // sin parámetros: el comando registrado no recibe la URL
const LOG_NAME = 'ultima-copia.log';

/** Abre el protocolo como lo haría un clic en un enlace (Edge pregunta la primera vez).
 *  Debe llamarse SÍNCRONO dentro del clic: lanzar un protocolo externo exige un gesto reciente. */
export function launchProtocol() {
  const link = document.createElement('a');
  link.href = COPY_URL;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

async function readLog(dir) {
  try {
    const file = await (await dir.getFileHandle(LOG_NAME)).getFile();
    return { at: file.lastModified, text: await file.text() };
  } catch { return null; }   // todavía no existe
}

/** Última copia hecha (por la tarea programada o por «Copiar ahora»): {at: Date, summary} o null si nunca corrió. */
export async function readLastCopy(dir) {
  const log = await readLog(dir);
  return log ? { at: new Date(log.at), summary: summarizeLog(log.text) } : null;
}

/** Líneas que importan del log: un renglón por día, el tiempo total y cualquier problema. */
export function summarizeLog(text) {
  return String(text).split(/\r?\n/)
    .filter(line => /^\d{2}-\d{2}-\d{4}\s/.test(line) || /^(Listo|ERROR|No puedo)/.test(line))
    .map(line => line.replace(/\s{2,}/g, ' · ').trim())
    .join('\n');
}

/**
 * Espera a que el script termine: su `ultima-copia.log` queda con fecha posterior al lanzamiento.
 * @param {FileSystemDirectoryHandle} dir  carpeta de facturación (con permiso de lectura)
 * @param {number} launchedAt  Date.now() de cuando se abrió el protocolo
 * @returns {Promise<{summary: string|null, timedOut: boolean}>}  summary = resumen del log si terminó
 */
export async function waitForCopy(dir, launchedAt, { timeoutMs = 150_000, everyMs = 1_500 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, everyMs));
    const log = await readLog(dir);
    if (log && log.at >= launchedAt - 2_000) return { summary: summarizeLog(log.text), timedOut: false };   // 2 s: relojes de archivos gruesos
  }
  return { summary: null, timedOut: true };
}
