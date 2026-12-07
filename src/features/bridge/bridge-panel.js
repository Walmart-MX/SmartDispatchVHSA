/**
 * features/bridge/bridge-panel.js
 * Tarjeta "Cargar el día desde OneDrive" (Preparación). Busca los archivos del día y se
 * los entrega a los MISMOS manejadores que usa el arrastre manual — el procesamiento no cambia.
 *
 * DE DÓNDE SALEN (por fuente, en este orden):
 *   1. CARPETA que el usuario eligió una vez en "Mis carpetas" (folders/, sin instalar nada)
 *      — ruteo, status, PDFs y facturación (esta última la deja bridge/Copiar-Facturacion.ps1).
 *   2. BRIDGE (bridge-client.js), opcional y en retirada — solo para quien aún lo use; el
 *      único que alcanza el WTMS de Descargas, que el navegador no puede explorar.
 *   3. Nada: la fila dice que se arrastre a mano.
 * Los dos proveedores tienen la misma forma: find(kind, iso) → {found, folder, files:File[]}.
 *
 * El reporte WTMS siempre se descarga a mano de WTMS; el Bridge solo lo recoge de Descargas.
 *
 * Los manejadores se inyectan en wire() (events.js y despacho-panel.js
 * importan módulos de UI; evitamos importarlos aquí — mismo patrón que
 * DespachoPanel.wire).
 */
import { Motion } from '../../theme-engine/motion.js';
import { BridgeError, DEFAULT_PORT, loadConfig, saveConfig, pairedThisLoad, fechaISO, ping, find, download } from './bridge-client.js';
import { FolderPanel } from '../folders/folder-panel.js';

/** Orden de carga: el ruteo va antes que el status (el status elige su hoja por la fecha del ruteo). */
const SOURCES = [
  { kind: 'ruteo',       loader: 'xls',    label: 'Ruteo' },
  { kind: 'status',      loader: 'desp',   label: 'Status de despacho' },
  { kind: 'wtms',        loader: 'wtms',   label: 'Reporte WTMS',
    missing: 'No hay LoadPreview_*.csv de ese día en Descargas — descárgalo de WTMS y arrástralo a su tarjeta (es lo único manual).' },
  { kind: 'pdfs',        loader: 'pdf',    label: 'PDFs de cargas' },
  { kind: 'facturacion', loader: 'montos', label: 'Reporte de Facturación',
    missing: 'Aún no hay reporte de ese día: llega a las 21:00. Si ya llegó, ejecuta «Copiar facturacion ahora.cmd» (carpeta bridge) o arrástralo.' },
];
/** Lo que dice la fila cuando ninguna fuente puede buscar ese archivo. */
const NO_SOURCE = {
  ruteo:       'Elige su carpeta en «Mis carpetas» (una sola vez) o arrástralo a su tarjeta.',
  status:      'Elige su carpeta en «Mis carpetas» (una sola vez) o arrástralo a su tarjeta.',
  pdfs:        'Elige su carpeta en «Mis carpetas» (una sola vez) o arrástralos a su tarjeta.',
  wtms:        'Arrástralo a su tarjeta: es lo único que se arrastra (descárgalo de WTMS).',
  facturacion: 'Elige su carpeta en «Mis carpetas» (la que llena la copia automática de facturación) o arrástralo a su tarjeta.',
};
const ICONS = { wait: '\u00B7', run: '\u2026', ok: '\u2713', miss: '\u2013', err: '\u2717' };

const $ = id => document.getElementById(id);
let _loaders = {};
let _busy = false;

const kb = bytes => bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** Día operativo por defecto: de madrugada todavía se trabaja el día anterior. */
function defaultDate(now = new Date()) {
  const d = new Date(now);
  if (d.getHours() < 6) d.setDate(d.getDate() - 1);
  return d;
}

function setRow(kind, state, text) {
  const row = $('bridgeList').querySelector(`[data-kind="${kind}"]`);
  row.dataset.state = state;
  row.querySelector('.bridge-ico-st').textContent = ICONS[state];
  row.querySelector('.bridge-row-txt').textContent = text;
}

function renderRows() {
  $('bridgeList').innerHTML = SOURCES.map(s => `
    <li class="bridge-row" data-kind="${s.kind}" data-state="wait">
      <span class="bridge-ico-st" aria-hidden="true">${ICONS.wait}</span>
      <strong>${s.label}</strong>
      <span class="bridge-row-txt"></span>
    </li>`).join('');
}

function showMessage(text, type = 'warn') {
  const box = $('bridgeMsg');
  box.textContent = text;
  box.dataset.type = type;
  box.hidden = !text;
}

/** Proveedor del Bridge con la misma forma que el de carpetas (descarga los archivos que find() descubre). */
function bridgeProvider(cfg) {
  return {
    async find(kind, fecha) {
      const found = await find(cfg, kind, fecha);
      const files = [];
      for (const info of found.found ? found.files : []) files.push(await download(cfg, kind, fecha, info.name));
      return { found: found.found, folder: found.folder, files };
    },
  };
}

/** Conecta con el Bridge SOLO si hay token guardado. → {provider} | {error} | null (no hay Bridge). */
async function connectBridge() {
  const cfg = loadConfig();
  if (!cfg) return null;
  try {
    const hello = await ping(cfg);
    if (!hello.tokenOk) throw new BridgeError('token', 'El Bridge rechazó el token. Cierra «Iniciar SmartDispatch Bridge.cmd» y ábrelo de nuevo: abre esta página ya reconectada (o pega el token a mano).');
    return { provider: bridgeProvider(cfg) };
  } catch (error) { return { error }; }
}

/** Busca y entrega UNA fuente con `provider`. Devuelve true si cargó algo; nunca lanza (la fila lo cuenta). */
async function loadSource(provider, source, fecha) {
  setRow(source.kind, 'run', 'buscando…');
  try {
    const found = await provider.find(source.kind, fecha);
    if (!found.found) {
      setRow(source.kind, 'miss', source.missing
        || `No encontrado para ese día en «${found.folder}». Si cambió el año o la carpeta, elígela de nuevo en «Mis carpetas».`);
      return false;
    }
    const [first] = found.files;
    setRow(source.kind, 'ok', found.files.length > 1
      ? `${found.files.length} archivos · ${found.folder}`
      : `${first.name} · ${kb(first.size)}`);
    await _loaders[source.loader](found.files);
    return true;
  } catch (e) {
    setRow(source.kind, 'err', e.message);
    return false;
  }
}

async function loadDay() {
  if (_busy) return;
  const fecha = $('bridgeDate').value;
  if (!fecha) { showMessage('Elige el día.'); return; }

  _busy = true;
  $('btnBridgeLoad').disabled = true;
  showMessage('');
  renderRows();
  try {
    // Primero lo que pide un clic reciente (permiso de las carpetas), después el resto.
    const folders = await FolderPanel.provider();
    const bridge  = await connectBridge();
    if (!folders.any() && !bridge) {
      $('folderSetup').open = true;
      showMessage('Aún no hay de dónde cargar: elige tus carpetas en «Mis carpetas» (una sola vez), o conecta el Bridge con su token.');
      return;
    }
    let loaded = 0;
    let needManual = false;   // alguna fuente (salvo el WTMS, que siempre es manual) no se pudo cargar sola
    for (const source of SOURCES) {
      const provider = folders.has(source.kind) ? folders : bridge?.provider;
      let ok = false;
      if (provider) ok = await loadSource(provider, source, fecha);
      else if (bridge?.error) setRow(source.kind, 'err', bridge.error.message);
      else setRow(source.kind, 'miss', NO_SOURCE[source.kind]);
      loaded += ok ? 1 : 0;
      if (!ok && source.kind !== 'wtms') needManual = true;
    }
    if (needManual) $('manualSources').open = true;   // que la carga manual quede a la vista, no plegada
    if (bridge?.error) {
      showMessage(bridge.error.message, 'err');
      if (bridge.error.code === 'token') $('bridgeSetup').open = true;
    }
    Motion.toast(`${loaded} de ${SOURCES.length} fuentes cargadas.`, loaded === SOURCES.length ? 'ok' : 'info');
  } catch (e) {
    showMessage(e.message, 'err');
  } finally {
    _busy = false;
    $('btnBridgeLoad').disabled = false;
  }
}

function saveSetup() {
  // Campo vacío = conservar el token ya guardado (permite cambiar solo el puerto).
  const token = $('bridgeToken').value.trim() || loadConfig()?.token;
  if (!token) { showMessage('Pega el token del Bridge.'); return; }
  saveConfig({ port: $('bridgePort').value, token });
  $('bridgeToken').value = '';
  $('bridgeSetup').open = false;
  $('bridgeSetupSummary').textContent = 'Bridge conectado (cambiar token)';
  showMessage('Token guardado. Ya puedes cargar el día.', 'ok');
}

export const BridgePanel = {
  /** loaders: { xls, desp, wtms, pdf, montos } — cada uno recibe un arreglo de File. */
  wire(loaders) {
    _loaders = loaders;
    // El emparejamiento ya se guardó al arrancar la app (init en core/app.js, antes del login).
    const paired = pairedThisLoad();
    if (!$('bridgeCard')) return;
    // La lista de fuentes aparece al CARGAR (loadDay); antes sería ruido que repite «Mis carpetas».
    $('bridgeDate').value = fechaISO(defaultDate());
    $('bridgePort').value = loadConfig()?.port || DEFAULT_PORT;
    if (loadConfig()) $('bridgeSetupSummary').textContent = 'Bridge conectado (cambiar token)';
    if (paired) showMessage('Bridge conectado automáticamente. Ya puedes cargar el día.', 'ok');
    $('btnBridgeLoad').addEventListener('click', loadDay);
    $('btnBridgeSave').addEventListener('click', saveSetup);
    // Al elegir una carpeta, lo que dijo el último intento («elige tus carpetas», filas viejas) ya no aplica.
    FolderPanel.wire({ onChange: () => { showMessage(''); $('bridgeList').innerHTML = ''; } });
  },
};
