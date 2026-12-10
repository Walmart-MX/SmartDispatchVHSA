/**
 * features/bridge/bridge-client.js
 * Cliente del SmartDispatch Bridge (bridge/sd-bridge.ps1): un mini-servicio local
 * en 127.0.0.1 que sabe encontrar los archivos del día en OneDrive y EMAIL_PROD
 * (el navegador no puede explorar carpetas por su cuenta).
 *
 * Solo transporte: no toca State ni el DOM. El panel (bridge-panel.js) decide qué
 * hacer con los archivos. Credenciales (puerto + token) en localStorage — el token
 * lo genera el Bridge la primera vez y vive solo en esta máquina; el Bridge mismo lo
 * entrega al abrir la app (ver parsePairing), pegarlo a mano queda solo como respaldo.
 */
const STORE_KEY    = 'sd_bridge';
let _pairedThisLoad = false;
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

/**
 * EMPAREJAMIENTO AUTOMÁTICO: el Bridge abre la app con "#sdbridge=<puerto>:<token>" (ver
 * Get-PairingUrl en sd-bridge.ps1). El fragmento nunca viaja por red, así que el token pasa del
 * Bridge al navegador sin que nadie lo copie y sin tocar ningún servidor.
 * @returns {{port:number, token:string}|null}
 */
export function parsePairing(hash) {
  const m = String(hash || '').match(/[#&]sdbridge=(\d{2,5}):([0-9a-f]{16,})/i);
  return m ? { port: Number(m[1]), token: m[2] } : null;
}

/** Si la URL trae el emparejamiento: lo guarda y lo borra de la barra (no queda en el historial). */
export function pairFromUrl(loc = location, hist = history) {
  const pair = parsePairing(loc.hash);
  if (!pair) return null;
  saveConfig(pair);
  hist.replaceState(null, '', loc.pathname + loc.search);
  _pairedThisLoad = true;
  return pair;
}

/** ¿Esta carga de la app se emparejó con el Bridge? (el panel lo usa para avisar; pairFromUrl corre antes, en init). */
export const pairedThisLoad = () => _pairedThisLoad;

/** "YYYY-MM-DD" en hora LOCAL (toISOString() usa UTC y de noche daría el día siguiente). */
export function fechaISO(date) {
  const p = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

async function call(cfg, path, params = {}, signal) {
  let res;
  try {
    res = await fetch(`http://127.0.0.1:${cfg.port}${path}?${new URLSearchParams(params)}`,
                      { headers: { 'X-SD-Token': cfg.token }, signal });
  } catch {
    // fetch() no distingue "apagado" de "el navegador lo bloqueó": se mencionan las dos causas reales.
    throw new BridgeError('down', 'No pude conectar con el Bridge. Revisa que esté abierto («Iniciar SmartDispatch Bridge.cmd») '
      + 'y que Edge permita a este sitio acceder a la red local (candado de la barra de direcciones → Permisos; si te lo pregunta, elige Permitir).');
  }
  if (res.status === 401) throw new BridgeError('token', 'El Bridge rechazó el token. Cierra «Iniciar SmartDispatch Bridge.cmd» y ábrelo de nuevo: abre esta página ya reconectada (o pega el token a mano).');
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

/** @returns {Promise<{username:string, givenName:string, surname:string}>} cuenta de Windows + nombre en el directorio (vacío sin AD). */
export async function whoami(cfg, signal) {
  return (await call(cfg, '/v1/whoami', {}, signal)).json();
}

/**
 * PRIMER INICIO PRELLENADO: perfil sugerido (nombre y nombre en CAPTURA) a partir de lo que dice
 * el Bridge. Puro, para probarlo. Solo si la cuenta de Windows ES la que entró a la app: en una
 * terminal compartida nunca se pone el nombre de otra persona.
 * @returns {{displayName:string, captureName:string}|null}
 */
export function profileFromWhoami(who, username) {
  const norm = s => String(s ?? '').trim().toLowerCase();
  const given = String(who?.givenName ?? '').trim();
  if (!given || norm(who?.username) !== norm(username)) return null;
  const surname = String(who.surname ?? '').trim();
  return {
    displayName: `${given} ${surname}`.trim().slice(0, 60),     // maxlength de #authProfileDisplay
    captureName: given.split(/\s+/)[0].toUpperCase().slice(0, 20) // maxlength de #authProfileCapture
  };
}

/**
 * Perfil corporativo de `username` o null (sin Bridge, sin AD, otra cuenta, sin permiso de red
 * local, tiempo agotado…). Nunca lanza ni bloquea el login: el primer inicio sigue como siempre.
 * 6 s: da tiempo a contestar el aviso de "red local" de Edge, que aparece justo en esta primera llamada.
 */
export async function corporateProfile(username, timeoutMs = 6000) {
  const cfg = loadConfig();
  if (!cfg) return null;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try { return profileFromWhoami(await whoami(cfg, abort.signal), username); }
  catch { return null; }
  finally { clearTimeout(timer); }
}
