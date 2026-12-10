/**
 * features/bridge/bridge-panel.js
 * «Buscar y cargar» (Preparación): busca los archivos del día y se los entrega a los MISMOS
 * manejadores que usa la carga manual — el procesamiento no cambia. El resultado de cada fuente se
 * escribe en su fila de la tabla «Estado de las fuentes» (data-origin).
 *
 * DE DÓNDE SALEN (por fuente, en este orden):
 *   1. CARPETA que el usuario eligió una vez en Configuración (folders/, sin instalar nada)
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
import { BridgeError, DEFAULT_PORT, loadConfig, saveConfig, pairedThisLoad, ping, find, download } from './bridge-client.js';
import { FolderPanel } from '../folders/folder-panel.js';
import { formatSize } from '../../utils/format.js';
import { Progress } from '../../ui/progress.js';

/** Orden de carga: el ruteo va antes que el status (el status elige su hoja por la fecha del ruteo). */
const SOURCES = [
  { kind: 'ruteo',       loader: 'xls',    label: 'Ruteo' },
  { kind: 'status',      loader: 'desp',   label: 'Status de despacho' },
  { kind: 'wtms',        loader: 'wtms',   label: 'Reporte WTMS',
    missing: 'No hay LoadPreview_*.csv de ese día en Descargas — descárgalo de WTMS y arrástralo a su fila.' },
  { kind: 'pdfs',        loader: 'pdf',    label: 'PDFs de cargas' },
  { kind: 'facturacion', loader: 'montos', label: 'Reporte de Facturación',
    missing: 'Aún no hay reporte de ese día: llega a las 21:00. Si ya llegó, cárgalo con «Cargar archivo» o arrástralo a su fila.' },
];
/**
 * Lo que dice la fila de una fuente CON carpeta cuando no hay de dónde buscarla. Las que no están aquí (WTMS,
 * Facturación) se cargan a mano y su fila ya lo dice (etiqueta «A mano»): no se les añade nada.
 */
const NO_SOURCE = {
  ruteo:  'Elige su carpeta en Configuración (una sola vez) o cárgalo con «Cargar archivo».',
  status: 'Elige su carpeta en Configuración (una sola vez) o cárgalo con «Cargar archivo».',
  pdfs:   'Elige su carpeta en Configuración (una sola vez) o cárgalos con «Carpeta del día».',
};

const $ = id => document.getElementById(id);
const rowOf = kind => $('bridgeList').querySelector(`[data-kind="${kind}"]`);
let _loaders = {};
let _busy = false;

/** Cierre de «Buscar y cargar»: si solo faltan las fuentes a mano, es un «Listo» que las nombra. → {text, ok} */
function outcome(loaded, manual) {
  const total = SOURCES.length;
  const toLoad = manual.filter(source => !rowOf(source.kind).classList.contains('done'));
  const have = loaded + manual.length - toLoad.length;
  if (have === total) return { text: `Listo · ${total} de ${total} fuentes cargadas`, ok: true };
  if (have + toLoad.length === total) {
    return { text: `Listo · ${have} de ${total} — a mano: ${toLoad.map(source => source.label).join(' y ')}`, ok: true };
  }
  return { text: `${have} de ${total} fuentes cargadas — revisa las filas que faltan`, ok: false };
}

/** Resultado del último intento de carga de UNA fuente, en su fila de la tabla (state: wait|run|ok|miss|err). */
function setRow(kind, state, text) {
  const row = rowOf(kind);
  row.dataset.load = state;
  row.querySelector('[data-origin]').textContent = text;
}

/** Limpia los resultados del intento anterior (las filas son fijas: viven en index.html). */
function renderRows() {
  for (const row of $('bridgeList').querySelectorAll('[data-kind]')) {
    row.dataset.load = 'wait';
    row.querySelector('[data-origin]').textContent = '';
  }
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
        || `No encontrado para ese día en «${found.folder}». Si cambió el año o la carpeta, elígela de nuevo en Configuración.`);
      return false;
    }
    const [first] = found.files;
    setRow(source.kind, 'ok', found.files.length > 1
      ? `${found.files.length} archivos · ${found.folder}`
      : `${first.name} · ${formatSize(first.size)}`);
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
  let loaded = 0;
  const manual = [];   // sin carpeta ni Bridge: se cargan a mano (su fila ya lo dice)
  try {
    // Primero lo que pide un clic reciente (permiso de las carpetas), después el resto.
    const folders = await FolderPanel.provider();
    const bridge  = await connectBridge();
    if (!folders.any() && !bridge) {
      showMessage('Aún no hay de dónde cargar: elige tus carpetas en Configuración (una sola vez), o conecta el Bridge con su token.');
      return;
    }
    Progress.begin(SOURCES.length);
    for (const source of SOURCES) {
      Progress.step(source.label);
      const provider = folders.has(source.kind) ? folders : bridge?.provider;
      let ok = false;
      if (provider) ok = await loadSource(provider, source, fecha);
      else if (bridge?.error) setRow(source.kind, 'err', bridge.error.message);
      else if (NO_SOURCE[source.kind]) setRow(source.kind, 'miss', NO_SOURCE[source.kind]);
      else manual.push(source);
      loaded += ok ? 1 : 0;
      Progress.done();
    }
    if (folders.pending.length) {
      const names = folders.pending.map(kind => SOURCES.find(source => source.kind === kind)?.label ?? kind);
      showMessage(`Falta permiso en: ${names.join(', ')}. Abre Configuración y pulsa «Dar permiso» (Edge pregunta una carpeta por clic).`);
    }
    if (bridge?.error) {
      showMessage(bridge.error.message, 'err');
      if (bridge.error.code === 'token') $('bridgeSetup').open = true;
    }
    const { text, ok } = outcome(loaded, manual);
    Motion.toast(text, ok ? 'ok' : 'info');
  } catch (e) {
    showMessage(e.message, 'err');
  } finally {
    const { text, ok } = outcome(loaded, manual);
    Progress.end(text, ok);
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
    if (!$('btnBridgeLoad')) return;
    $('bridgePort').value = loadConfig()?.port || DEFAULT_PORT;
    if (loadConfig()) $('bridgeSetupSummary').textContent = 'Bridge conectado (cambiar token)';
    if (paired) showMessage('Bridge conectado automáticamente. Ya puedes cargar el día.', 'ok');
    $('btnBridgeLoad').addEventListener('click', loadDay);
    $('btnBridgeSave').addEventListener('click', saveSetup);
    // Al elegir una carpeta, lo que dijo el último intento («elige tus carpetas», filas viejas) ya no aplica.
    FolderPanel.wire({ onChange: () => { showMessage(''); renderRows(); } });
  },
};
