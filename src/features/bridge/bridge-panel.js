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

/** Orden de carga: el ruteo va antes que el status (el status elige su hoja por la fecha del ruteo). */
const SOURCES = [
  { kind: 'ruteo',       loader: 'xls',    label: 'Ruteo' },
  { kind: 'status',      loader: 'desp',   label: 'Status de despacho' },
  { kind: 'wtms',        loader: 'wtms',   label: 'Reporte WTMS',
    missing: 'No hay LoadPreview_*.csv de ese día en Descargas — descárgalo de WTMS y cárgalo en su fila (es lo único manual).' },
  { kind: 'pdfs',        loader: 'pdf',    label: 'PDFs de cargas' },
  { kind: 'facturacion', loader: 'montos', label: 'Reporte de Facturación',
    missing: 'Aún no hay reporte de ese día: llega a las 21:00. Si ya llegó, pulsa «Copiar ahora» en Configuración → Facturación (o cárgalo con «Cargar archivo»).' },
];
/** Lo que dice la fila cuando ninguna fuente puede buscar ese archivo. */
const NO_SOURCE = {
  ruteo:       'Elige su carpeta en Configuración (una sola vez) o cárgalo con «Cargar archivo».',
  status:      'Elige su carpeta en Configuración (una sola vez) o cárgalo con «Cargar archivo».',
  pdfs:        'Elige su carpeta en Configuración (una sola vez) o cárgalos con «Carpeta del día».',
  wtms:        'Cárgalo con «Cargar archivo» o arrástralo a su fila: es lo único manual (descárgalo de WTMS).',
  facturacion: 'Elige su carpeta en Configuración (la que llena la copia automática de facturación) o cárgalo con «Cargar archivo».',
};

const $ = id => document.getElementById(id);
let _loaders = {};
let _busy = false;

/** Resultado del último intento de carga de UNA fuente, en su fila de la tabla (state: wait|run|ok|miss|err). */
function setRow(kind, state, text) {
  const row = $('bridgeList').querySelector(`[data-kind="${kind}"]`);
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
  try {
    // Primero lo que pide un clic reciente (permiso de las carpetas), después el resto.
    const folders = await FolderPanel.provider();
    const bridge  = await connectBridge();
    if (!folders.any() && !bridge) {
      showMessage('Aún no hay de dónde cargar: elige tus carpetas en Configuración (una sola vez), o conecta el Bridge con su token.');
      return;
    }
    let loaded = 0;
    for (const source of SOURCES) {
      const provider = folders.has(source.kind) ? folders : bridge?.provider;
      let ok = false;
      if (provider) ok = await loadSource(provider, source, fecha);
      else if (bridge?.error) setRow(source.kind, 'err', bridge.error.message);
      else setRow(source.kind, 'miss', NO_SOURCE[source.kind]);
      loaded += ok ? 1 : 0;
    }
    if (folders.pending.length) {
      const names = folders.pending.map(kind => SOURCES.find(source => source.kind === kind)?.label ?? kind);
      showMessage(`Falta permiso en: ${names.join(', ')}. Abre Configuración y pulsa «Dar permiso» (Edge pregunta una carpeta por clic).`);
    }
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
