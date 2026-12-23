/**
 * features/folders/folder-panel.js
 * Sección «Fuentes» del Centro de configuración: el usuario elige UNA vez la carpeta de ruteos, de
 * status, de PDFs y de facturación de SU equipo; la app las recuerda (folder-store.js) y las busca con
 * el mismo criterio que el Bridge (folder-finder.js). Cada fila dice su estado (Conectada / Falta
 * permiso / Bloqueada / Sin elegir) y QUÉ está usando para el día elegido (folder-usage.js).
 *
 * También pinta el avance («Falta configurar 2 de 4», puntitos) en el banner de la configuración y
 * en la pastilla de Preparación, y lo anuncia con el evento `sd:folders` ({detail:{ready,chosen,total}}).
 *
 * PERMISOS (dic-2026): Edge recuerda la carpeta pero pide el permiso de lectura otra vez en cada
 * sesión, y solo deja preguntar con un clic reciente (casi siempre UNA carpeta por clic). Por eso:
 *   - cada fila muestra su estado y, si falta, un botón «Dar permiso» (un clic = una pregunta);
 *   - «Buscar y cargar» (Preparación) lanza TODAS las preguntas a la vez (no una tras otra: esperar la
 *     primera gastaba el clic y las demás fallaban en silencio) y a la que no se pudo preguntar la nombra;
 *   - si el selector de carpetas es rechazado, se dice por qué (describePickError): nunca mudo.
 *
 * Expone un «proveedor» con la misma forma que el del Bridge para que bridge-panel.js
 * trate igual a las dos fuentes:  has(kind) · find(kind, iso) → {found, folder, files:File[]}
 */
import { FOLDER_KINDS, findInFolder } from './folder-finder.js';
import {
  saveFolder, loadSaved, resetStore, repairStore, describeStorage, requestPersistence, pickFolder, ensureRead, readPermission,
  describePickError, folderPickerSupported,
} from './folder-store.js';
import { withTimeout } from '../../utils/timeout.js';
import { escH } from '../../utils/dom.js';
import { launchProtocol, waitForCopy } from './copy-now.js';
import { describeUsage } from './folder-usage.js';
import { WorkDay, WORKDAY_EVENT } from '../work-day.js';
import { Motion } from '../../theme-engine/motion.js';

export const FOLDERS_EVENT = 'sd:folders';

const FOLDERS = {
  ruteo:  { label: 'Ruteo',              hint: 'la carpeta RUTEOS (la que trae «12 DICIEMBRE», «11 NOVIEMBRE»…)' },
  status: { label: 'Status de despacho', hint: 'la carpeta STATUS RUTA (la que trae «12 STATUS … DICIEMBRE 2026»)' },
  pdfs:   { label: 'PDFs de cargas',     hint: 'la carpeta que trae las «SW 49», «SW 50»…' },
  facturacion: {
    label: 'Facturación',
    hint: 'la carpeta FACTURACION que llena la copia automática (por defecto, Documentos\\SmartDispatch\\FACTURACION)',
    note: '¿Aún no existe? Abre «Activar copia automatica de facturacion.cmd» (carpeta bridge) una sola vez en esta PC.',
  },
};

/** Chip de cada estado: [texto, tono]. */
const CHIPS = { empty: ['Sin elegir', ''], ok: ['Conectada', 'ok'], warn: ['Falta permiso', 'warn'], err: ['Bloqueada', 'err'] };

const MSG_DENIED = 'Edge tiene bloqueado el acceso: pulsa «Cambiar» en esa carpeta y vuelve a elegirla.';
const MSG_PROMPT = 'Falta tu permiso: abre «Configuración» y pulsa «Dar permiso» (Edge pregunta una carpeta por clic).';

const $ = id => document.getElementById(id);
let _onChange = () => {};
let _saved = new Map();     // carpetas recordadas por el navegador (IndexedDB)
const _session = new Map(); // elegidas pero NO guardables en esta PC: valen mientras la app siga abierta
let _handles = new Map();   // = recordadas + de sesión, de la última pintura: así «Dar permiso» pregunta SIN esperar nada antes
let _states = new Map();
let _prevChosen = null;
let _paintSeq = 0;
let _ready = Promise.resolve();   // la primera lectura de lo recordado (provider() la espera)
let _sync = null;
let _diag = null;           // detalle técnico de la falla actual: se arma una sola vez por falla
/** 'checking' (leyendo) · 'ok' · 'down' (el navegador no contesta o falla): la pantalla funciona en los tres. */
let _storage = { state: 'checking', problems: [] };

const READ_TIMEOUT_MS = 10_000;   // la pantalla NO espera esto: pinta las filas a los SLOW_MS
const SLOW_MS = 1500;
const SAVE_TIMEOUT_MS = 5000;
const REPAIR_TIMEOUT_MS = 8000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const mergedHandles = () => new Map([..._saved, ..._session]);

/** Lee lo recordado. Nunca lanza: deja el resultado en `_storage` (y lo que sí se pudo leer en `_saved`). */
async function syncSaved() {
  try {
    const { handles, failed } = await loadSaved(FOLDER_KINDS, READ_TIMEOUT_MS);
    _saved = handles;
    _storage = failed.length
      ? { state: 'down', problems: failed.map(({ kind, error }) => `${FOLDERS[kind].label}: ${error.message}`) }
      : { state: 'ok', problems: [] };
    if (_storage.state === 'ok' && _saved.size) requestPersistence();   // sin esperar: protege lo ya recordado sin volver a elegirlo
  } catch (error) {
    resetStore();   // la conexión pudo quedar colgada: el siguiente intento abre una nueva
    _storage = { state: 'down', problems: [error.message] };
  }
}
const syncOnce = () => (_sync ??= syncSaved().finally(() => { _sync = null; }));

function showFolderMsg(text, type = 'err') {
  const box = $('folderMsg');
  if (!box) return;
  box.textContent = text;
  box.dataset.type = type;
  box.hidden = !text;
}

/** «Copiar ahora»: pide la copia a Windows y muestra el resultado cuando el script termina (ver copy-now.js). */
async function onCopyNow() {
  const launchedAt = Date.now();
  launchProtocol();   // PRIMERO y síncrono: abrir un protocolo externo exige el clic reciente
  showFolderMsg('Pidiendo la copia a tu PC… Si Edge pregunta si abre «Windows PowerShell», elige Abrir (y marca «Permitir siempre»). EMAIL_PROD es enorme: puede tardar hasta ~1 minuto.', 'warn');
  const folder = _handles.get('facturacion');
  const canWatch = folder && (await readPermission(folder)) === 'granted';
  const { summary, timedOut } = canWatch ? await waitForCopy(folder, launchedAt) : { summary: null, timedOut: false };
  if (summary) showFolderMsg(`Copia terminada:\n${summary}`, 'ok');
  else if (timedOut) showFolderMsg('No vi que la copia terminara. Si Edge no preguntó nada, falta activarla: abre «Activar copia automatica de facturacion.cmd» (carpeta bridge) una sola vez.', 'err');
  else showFolderMsg('Copia pedida. En unos segundos pulsa «Buscar y cargar» en Preparación (dale permiso a la carpeta de Facturación para que aquí veas cuándo termina).', 'warn');
  if (summary) await render();   // ya hay archivo nuevo: refresca las filas
}

// ── Avance: banner de Configuración + banner de Preparación ──────────────────────────────
/** step: 'ok' (todo listo) · 'pick' (faltan carpetas por elegir) · 'grant' (elegidas, falta permiso). */
function summarize(states) {
  const total = FOLDER_KINDS.length;
  const chosen = _handles.size;
  const ready = [...states.values()].filter(state => state === 'granted').length;
  const missingNames = FOLDER_KINDS.filter(kind => !_handles.has(kind)).map(kind => FOLDERS[kind].label);
  const noPermission = chosen - ready;
  if (ready === total) {
    return { total, chosen, ready, step: 'ok', tone: 'ok', title: 'Todo configurado', sub: `${ready} de ${total} carpetas listas. Elige el día en Preparación y pulsa «Buscar y cargar».` };
  }
  if (chosen < total) {
    return { total, chosen, ready, step: 'pick', tone: 'warn', title: `Falta configurar ${total - chosen} de ${total}: ${missingNames.join(', ')}`,
      sub: 'Elígelas una sola vez: la app las recuerda hasta que cambie el año o una carpeta.' };
  }
  return { total, chosen, ready, step: 'grant', tone: 'warn', title: `Casi listo: falta permitir ${noPermission} carpeta${noPermission > 1 ? 's' : ''}`,
    sub: 'Pulsa «Dar permiso» en cada una. Si Edge te ofrece «Permitir en cada visita», acéptalo y no vuelve a preguntar.' };
}

/** Lo que cambia en Preparación: ahí el banner invita a ir a Configuración y, con todo listo, es un renglón. */
const PREP_COPY = {
  ok:    { title: s => `Carpetas listas · ${s.ready} de ${s.total}`, sub: '', action: 'Ver configuración' },
  pick:  { title: s => s.title, sub: 'Elígelas una sola vez y «Buscar y cargar» traerá solos el ruteo, el status y los PDFs del día.', action: 'Configurar ahora' },
  grant: { title: s => s.title, sub: 'Edge pide permiso una vez por sesión: entra y pulsa «Dar permiso» (o solo «Buscar y cargar»).', action: 'Dar permiso' },
};

/** Pinta UN banner de avance (el de Configuración o el de Preparación): mismo resumen, distinto texto. */
function paintBanner(banner, { tone, title, sub, dots }) {
  banner.dataset.tone = tone;
  banner.querySelector('[data-text]').textContent = title;
  const subEl = banner.querySelector('[data-sub]');
  subEl.textContent = sub;
  subEl.hidden = !sub;
  banner.querySelector('[data-dots]').innerHTML = dots;
}

function applySummary(states) {
  const base = summarize(states);
  const notice = storageNotice();
  // Con la memoria fallando manda el aviso; si ya está todo listo en sesión, solo se añade la advertencia.
  const summary = !notice ? base
    : base.tone === 'ok' ? { ...base, sub: `${base.sub} Esta PC no recuerda carpetas: habrá que elegirlas de nuevo al abrir la app.` }
    : { ...base, ...notice };
  const dots = FOLDER_KINDS.map(kind => {
    const state = !_handles.has(kind) ? '' : states.get(kind) === 'granted' ? 'on' : 'warn';
    return `<i class="${state}" title="${FOLDERS[kind].label}"></i>`;
  }).join('');
  const banner = $('cfgBanner');
  if (banner) {
    paintBanner(banner, { ...summary, dots });
    paintDiagnostics({ repair: _storage.state === 'down', details: _storage.state === 'down' || summary.chosen < summary.total });
    $('cfgBannerAction').hidden = summary.tone === 'ok';
  }
  const prep = $('prepFolders');
  if (prep) {
    const copy = PREP_COPY[summary.step];
    // Con la memoria fallando (notice) se cuenta tal cual; si no, el texto propio de Preparación.
    const own = notice && summary.tone !== 'ok' ? summary : { ...summary, title: copy.title(summary), sub: copy.sub };
    paintBanner(prep, { ...own, dots });
    prep.querySelector('[data-count]').textContent = `${summary.ready} de ${summary.total} listas`;
    const go = prep.querySelector('[data-setup-go]');
    go.textContent = notice && summary.tone !== 'ok' ? 'Revisar' : copy.action;
    go.className = `btn ${summary.tone === 'ok' ? 'btn-ghost btn-sm' : 'btn-primary'}`;
  }
  if (_prevChosen !== null && _prevChosen < summary.total && summary.chosen === summary.total && _storage.state === 'ok') {
    Motion.toast('¡Listo! Tus carpetas quedaron guardadas: desde ahora, un clic carga el día.', 'ok');
  }
  _prevChosen = summary.chosen;
  document.dispatchEvent(new CustomEvent(FOLDERS_EVENT, { detail: { ready: summary.ready, chosen: summary.chosen, total: summary.total } }));
}

/** Lo que el banner debe decir cuando la memoria de carpetas no está al 100% (null = todo bien). */
function storageNotice() {
  if (_storage.state === 'checking') {
    return { tone: 'warn', title: 'Leyendo tus carpetas guardadas…',
      sub: 'El navegador tarda en contestar. Ya puedes elegir carpetas: se usarán mientras la app esté abierta.' };
  }
  if (_storage.state === 'down') {
    return { tone: 'err', title: 'No pude leer las carpetas guardadas',
      sub: `${_storage.problems.join(' · ')}. Puedes elegir carpetas y usarlas mientras la app esté abierta, pero esta PC no las recordará.` };
  }
  return null;
}

/**
 * Detalle técnico (no se puede abrir DevTools en una PC ajena): cuando la memoria falla o faltan carpetas por elegir
 * (¿se borró la memoria? ¿otra dirección?). El botón «Reparar» va SOLO con la memoria caída.
 */
function paintDiagnostics({ repair: showRepair, details }) {
  const repair = $('cfgBannerRepair');
  const box = $('cfgBannerDiag');
  if (repair) repair.hidden = !showRepair;
  if (!box) return;
  box.hidden = !details;
  if (!details) { _diag = null; return; }
  if (_diag === null) {
    _diag = 'Detalle técnico: reuniendo…';
    describeStorage().then(text => { _diag = `Detalle técnico: ${text}`; box.textContent = _diag; });
  }
  box.textContent = _diag;
}

// ── Filas ───────────────────────────────────────────────────────────────────────────────
/** Línea de estado de UNA carpeta elegida (vacía si todo bien) y el botón que corresponde. */
function permissionUi(kind, state) {
  if (state === 'granted' || !state) return { note: '', grant: '' };
  const denied = state === 'denied';
  return {
    note: `<span class="cfg-row-warn">\u26A0 ${denied
      ? 'Edge tiene bloqueada esta carpeta: pulsa «Cambiar» y vuelve a elegirla.'
      : 'Falta tu permiso en esta sesión (Edge lo pide una vez por carpeta).'}</span>`,
    grant: denied ? '' : `<button type="button" class="btn btn-amber btn-sm" data-grant="${kind}">Dar permiso</button>`,
  };
}

function rowHtml(kind, handle, state) {
  const { label, hint, note } = FOLDERS[kind];
  const tone = !handle ? 'empty' : state === 'granted' ? 'ok' : state === 'denied' ? 'err' : 'warn';
  const [chipText, chipTone] = CHIPS[tone];
  const perm = permissionUi(kind, state);
  return `
    <li class="cfg-row" data-folder="${kind}" data-tone="${tone}">
      <div class="cfg-row-main">
        <div class="cfg-row-title"><strong>${label}</strong><span class="chip-state ${chipTone}">${chipText}</span></div>
        ${handle ? `<div class="cfg-row-folder">«${escH(handle.name)}»</div>` : ''}
        <div class="cfg-row-usage" data-usage hidden></div>
        <div class="cfg-row-hint">Elige ${hint}</div>
        ${perm.note}
        ${note && !handle ? `<div class="cfg-row-hint cfg-row-note">${note}</div>` : ''}
      </div>
      <div class="cfg-row-actions">
        ${kind === 'facturacion' && handle ? '<button type="button" class="btn btn-ghost btn-sm" data-copy>Copiar ahora</button>' : ''}
        ${perm.grant}
        <button type="button" class="btn ${handle ? 'btn-ghost' : 'btn-amber'} btn-sm" data-pick="${kind}">${handle ? 'Cambiar' : 'Elegir carpeta'}</button>
      </div>
    </li>`;
}

/** Llena «En uso» de cada fila para el día elegido (solo carpetas con permiso: no se pregunta nada). */
async function refreshUsage() {
  const iso = WorkDay.iso();
  await Promise.all(FOLDER_KINDS.map(async kind => {
    const slot = document.querySelector(`[data-folder="${kind}"] [data-usage]`);
    if (!slot) return;
    if (!_handles.has(kind) || _states.get(kind) !== 'granted') { slot.hidden = true; return; }
    try {
      const { tone, text, extra } = await describeUsage(kind, _handles.get(kind), iso);
      slot.dataset.tone = tone;
      slot.innerHTML = `<span class="cfg-usage-main"><b>En uso:</b> ${escH(text)}</span>${extra.map(line => `<span class="cfg-usage-extra">${escH(line)}</span>`).join('')}`;
    } catch (error) {
      slot.dataset.tone = 'warn';
      slot.textContent = `No pude leer la carpeta: ${error.message}`;
    }
    slot.hidden = false;
  }));
}

/** Pinta filas, avance y «En uso» con lo que YA se sabe (no toca IndexedDB): la pantalla nunca queda esperándola. */
async function render() {
  const seq = ++_paintSeq;
  const handles = mergedHandles();
  const states = new Map(await Promise.all([...handles].map(async ([kind, handle]) => [kind, await readPermission(handle)])));
  if (seq !== _paintSeq) return _states;   // ya hay una pintura más nueva
  _handles = handles;
  _states = states;
  $('folderList').innerHTML = FOLDER_KINDS.map(kind => rowHtml(kind, _handles.get(kind), _states.get(kind))).join('');
  applySummary(_states);
  refreshUsage();   // sin esperar: las filas ya se ven, «En uso» llega enseguida
  return _states;
}

/** Lee lo recordado y pinta. Lo normal (IndexedDB contesta en milisegundos) es UNA pintura; si tarda, se pinta ya y de nuevo al llegar. */
async function load() {
  _storage = { state: 'checking', problems: [] };
  const sync = syncOnce();
  let settled = false;
  sync.then(() => { settled = true; });
  await Promise.race([sync, sleep(SLOW_MS)]);
  await render();
  if (!settled) { await sync; await render(); }
}

async function onPick(kind) {
  showFolderMsg('');
  let handle;
  try { handle = await pickFolder(kind); }
  catch (error) { showFolderMsg(describePickError(error)); return; }
  if (!handle) return;
  try {
    await withTimeout(saveFolder(kind, handle), SAVE_TIMEOUT_MS, 'El navegador');
    _saved.set(kind, handle);
    _session.delete(kind);
    requestPersistence();   // sin esperar: que Edge no desaloje la carpeta recién recordada
  } catch (error) {
    resetStore();
    _session.set(kind, handle);   // no se pudo recordar: se usa igual mientras la app esté abierta
    showFolderMsg(`No pude guardar la carpeta en este navegador (${error.message}). La usaré mientras la app esté abierta; al cerrarla habrá que elegirla de nuevo.`, 'warn');
  }
  await render();
  _onChange();   // el panel de carga limpia avisos que ya no aplican
}

/** «Dar permiso»: un clic = una pregunta de Edge (por eso no se espera nada antes de preguntar). */
async function onGrant(kind) {
  const handle = _handles.get(kind);
  if (!handle) return;
  const state = await ensureRead(handle);
  await render();
  showFolderMsg(state === 'granted' ? ''
    : state === 'denied' ? MSG_DENIED
    : 'Edge no llegó a preguntar. Pulsa «Dar permiso» otra vez.');
  if (state === 'granted') _onChange();
}

/** «Reparar y reintentar»: borra la memoria de carpetas (por si quedó dañada) y la lee de nuevo. */
async function onRepair() {
  showFolderMsg('Reparando la memoria de carpetas…', 'warn');
  try {
    await withTimeout(repairStore(), REPAIR_TIMEOUT_MS, 'El navegador');
  } catch (error) {
    showFolderMsg(`No pude repararla (${error.message}). Cierra todas las ventanas de Edge y abre la app de nuevo; si sigue igual, borra los datos del sitio en edge://settings/content/all.`);
    return;
  }
  _saved = new Map();
  _ready = load();
  await _ready;
  showFolderMsg(_storage.state === 'ok' ? 'Memoria reparada. Vuelve a elegir tus carpetas (hubo que borrar las que estaban guardadas).' : '', 'ok');
}

export const FolderPanel = {
  /**
   * Pinta la sección y atiende «Elegir carpeta» / «Dar permiso» / «Copiar ahora». Si el navegador no
   * puede recordar carpetas, lo dice.
   * @param {{onChange?: () => void}} [opts]  se llama cada vez que cambia lo elegido o permitido
   */
  async wire({ onChange } = {}) {
    _onChange = onChange || _onChange;
    if (!$('folderList')) return;
    if (!folderPickerSupported()) {
      const unsupported = { tone: 'err', title: 'Este navegador no puede recordar carpetas', dots: '',
        sub: 'Usa Microsoft Edge actualizado: sin eso hay que cargar a mano cada día.' };
      for (const banner of [$('cfgBanner'), $('prepFolders')]) if (banner) paintBanner(banner, unsupported);
      return;
    }
    $('folderList').addEventListener('click', event => {
      const pick = event.target.closest('[data-pick]');
      if (pick) return onPick(pick.dataset.pick);
      const grant = event.target.closest('[data-grant]');
      if (grant) return onGrant(grant.dataset.grant);
      if (event.target.closest('[data-copy]')) onCopyNow();
    });
    $('cfgBannerRepair')?.addEventListener('click', onRepair);
    document.addEventListener(WORKDAY_EVENT, () => refreshUsage());
    _ready = load();
    await _ready;
  },

  /** Vuelve a leer permisos y archivos (al entrar a la pantalla o al cambiar de día). */
  refresh: () => (!$('folderList') ? Promise.resolve() : _storage.state === 'ok' ? render() : (_ready = load())),   // si la memoria falló, reintenta

  /**
   * Proveedor con las carpetas elegidas. Lanza TODAS las preguntas de permiso a la vez, en el
   * clic de «Buscar y cargar» (cada pregunta exige un gesto reciente y esperar una antes de lanzar
   * la siguiente lo gastaba). A lo que no se pudo permitir se le deja su fila con «Dar permiso» y se
   * lista en `pending` (para que Preparación mande a Configuración).
   * @returns {Promise<{has:(kind:string)=>boolean, any:()=>boolean, find:Function, pending:string[]}>}
   */
  async provider() {
    await _ready;   // la primera lectura (ya tiene tope). NO se relee IndexedDB aquí: esperar gastaría el clic que Edge exige para preguntar permisos
    const handles = mergedHandles();
    const states = new Map(await Promise.all([...handles].map(async ([kind, handle]) => [kind, await ensureRead(handle)])));
    const pending = [...states].filter(([, state]) => state !== 'granted').map(([kind]) => kind);
    if (pending.length) await render();                // deja visibles los «Dar permiso»
    return {
      pending,
      has: kind => states.has(kind),
      any: () => states.size > 0,
      async find(kind, iso) {
        const state = states.get(kind);
        if (state === 'denied') throw new Error(MSG_DENIED);
        if (state !== 'granted') throw new Error(MSG_PROMPT);
        return findInFolder(kind, handles.get(kind), iso);
      },
    };
  },
};
