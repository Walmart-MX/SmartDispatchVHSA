/**
 * features/bridge/bridge-client.js
 * Cliente del SmartDispatch Bridge (bridge/sd-bridge.ps1): un mini-servicio local
 * en 127.0.0.1 que sabe encontrar los archivos del día en OneDrive y EMAIL_PROD
 * (el navegador no puede explorar carpetas por su cuenta).
 *
 * Solo transporte: no toca State ni el DOM. El panel (bridge-panel.js) decide qué
 * hacer con los archivos. Credenciales (puerto + token) en localStorage — el token
 * lo genera el Bridge la primera vez y vive solo en esta máquina.
 */
const STORE_KEY    = 'sd_bridge';
export const DEFAULT_PORT = 47615;

/** code: 'down' (no responde) · 'token' (rechazado) · 'server' (error del Bridge). */
export class BridgeError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export function loadConfig() {
  try {
    const cfg = JSON.parse(localStorage.getItem(STORE_KEY));
    return cfg?.token ? { port: Number(cfg.port) || DEFAULT_PORT, token: cfg.token } : null;
  } catch { return null; }
}

export function saveConfig({ port, token }) {
  localStorage.setItem(STORE_KEY, JSON.stringify({ port: Number(port) || DEFAULT_PORT, token: String(token).trim() }));
}

/** "YYYY-MM-DD" en hora LOCAL (toISOString() usa UTC y de noche daría el día siguiente). */
export function fechaISO(date) {
  const p = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

async function call(cfg, path, params = {}) {
  let res;
  try {
    res = await fetch(`http://127.0.0.1:${cfg.port}${path}?${new URLSearchParams(params)}`,
                      { headers: { 'X-SD-Token': cfg.token } });
  } catch {
    // fetch() no distingue "apagado" de "el navegador lo bloqueó": se mencionan las dos causas reales.
    throw new BridgeError('down', 'No pude conectar con el Bridge. Revisa que esté abierto («Iniciar SmartDispatch Bridge.cmd») '
      + 'y que Edge permita a este sitio acceder a la red local (candado de la barra de direcciones → Permisos; si te lo pregunta, elige Permitir).');
  }
  if (res.status === 401) throw new BridgeError('token', 'El Bridge rechazó el token: copia el que aparece en su configuración.');
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new BridgeError('server', body.error || `El Bridge respondió ${res.status}`);
  }
  return res;
}

/** @returns {Promise<{ok:boolean, version:string, tokenOk:boolean}>} */
export async function ping(cfg) {
  return (await call(cfg, '/v1/ping')).json();
}

/** @returns {Promise<{found:boolean, folder:string, files:{name:string,size:number}[], ms:number}>} */
export async function find(cfg, kind, fecha) {
  return (await call(cfg, '/v1/find', { kind, fecha })).json();
}

/** Baja un archivo ya descubierto por find() y lo devuelve como File (igual que uno arrastrado). */
export async function download(cfg, kind, fecha, name) {
  const res = await call(cfg, '/v1/file', { kind, fecha, name });
  return new File([await res.blob()], name);
}
