/**
 * features/bridge/bridge-panel.js
 * Tarjeta "Cargar el día desde OneDrive" (Preparación). Pide al Bridge
 * (bridge-client.js) los archivos del día y se los entrega a los MISMOS
 * manejadores que usa el arrastre manual — el procesamiento no cambia.
 *
 * Solo el reporte WTMS queda a mano (se descarga de WTMS): si no hay un
 * LoadPreview_*.csv de ese día en Descargas, la tarjeta lo dice sin drama.
 *
 * Los manejadores se inyectan en wire() (events.js y despacho-panel.js
 * importan módulos de UI; evitamos importarlos aquí — mismo patrón que
 * DespachoPanel.wire).
 */
import { Motion } from '../../theme-engine/motion.js';
import { BridgeError, DEFAULT_PORT, loadConfig, saveConfig, pairedThisLoad, fechaISO, ping, find, download } from './bridge-client.js';

/** Orden de carga: el ruteo va antes que el status (el status elige su hoja por la fecha del ruteo). */
const SOURCES = [
  { kind: 'ruteo',       loader: 'xls',    label: 'Ruteo' },
  { kind: 'status',      loader: 'desp',   label: 'Status de despacho' },
  { kind: 'wtms',        loader: 'wtms',   label: 'Reporte WTMS',
    missing: 'No hay LoadPreview_*.csv de ese día en Descargas — descárgalo de WTMS y arrástralo a su tarjeta (es lo único manual).' },
  { kind: 'pdfs',        loader: 'pdf',    label: 'PDFs de cargas' },
  { kind: 'facturacion', loader: 'montos', label: 'Reporte de Facturación',
    missing: 'Aún no llega el reporte de las 21:00 a EMAIL_PROD.' },
];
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

/** Busca y entrega UNA fuente. Devuelve true si cargó algo. */
async function loadSource(cfg, source, fecha) {
  setRow(source.kind, 'run', 'buscando…');
  const found = await find(cfg, source.kind, fecha);
  if (!found.found) { setRow(source.kind, 'miss', source.missing || 'No encontrado para ese día.'); return false; }

  const files = [];
  for (const [i, info] of found.files.entries()) {
    if (found.files.length > 1) setRow(source.kind, 'run', `leyendo ${i + 1}/${found.files.length}…`);
    files.push(await download(cfg, source.kind, fecha, info.name));
  }
  const first = found.files[0];
  setRow(source.kind, 'ok', found.files.length > 1
    ? `${found.files.length} archivos · ${found.folder}`
    : `${first.name} · ${kb(first.size)}`);
  await _loaders[source.loader](files);
  return true;
}

async function loadDay() {
  if (_busy) return;
  const cfg = loadConfig();
  if (!cfg) { $('bridgeSetup').open = true; showMessage('Aún no hay conexión con el Bridge: ábrelo con «Iniciar SmartDispatch Bridge.cmd» (abre esta página ya conectada). Respaldo: pega su token abajo.'); return; }
  const fecha = $('bridgeDate').value;
  if (!fecha) { showMessage('Elige el día.'); return; }

  _busy = true;
  $('btnBridgeLoad').disabled = true;
  showMessage('');
  renderRows();
  try {
    const hello = await ping(cfg);
    if (!hello.tokenOk) throw new BridgeError('token', 'El Bridge rechazó el token. Cierra «Iniciar SmartDispatch Bridge.cmd» y ábrelo de nuevo: abre esta página ya reconectada (o pega el token a mano).');
    let loaded = 0;
    for (const source of SOURCES) loaded += (await loadSource(cfg, source, fecha)) ? 1 : 0;
    Motion.toast(`${loaded} de ${SOURCES.length} fuentes cargadas desde OneDrive.`, loaded === SOURCES.length ? 'ok' : 'info');
  } catch (e) {
    showMessage(e.message, 'err');
    if (e.code === 'token') $('bridgeSetup').open = true;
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
    renderRows();
    $('bridgeDate').value = fechaISO(defaultDate());
    $('bridgePort').value = loadConfig()?.port || DEFAULT_PORT;
    if (loadConfig()) $('bridgeSetupSummary').textContent = 'Bridge conectado (cambiar token)';
    if (paired) showMessage('Bridge conectado automáticamente. Ya puedes cargar el día.', 'ok');
    $('btnBridgeLoad').addEventListener('click', loadDay);
    $('btnBridgeSave').addEventListener('click', saveSetup);
  },
};
