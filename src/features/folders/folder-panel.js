/**
 * features/folders/folder-panel.js
 * Sección "Mis carpetas" de la tarjeta "Cargar el día" (Preparación): el usuario elige
 * UNA vez la carpeta de ruteos, de status, de PDFs y de facturación de SU equipo; la app las
 * recuerda (folder-store.js) y las busca con el mismo criterio que el Bridge (folder-finder.js).
 *
 * MODO DE LA PANTALLA (#prepGrid[data-prep]) — el camino a futuro es que lo único que se arrastre
 * sea el WTMS, así que la pantalla cambia de "mood" según cuántas carpetas hay elegidas:
 *   setup : faltan carpetas -> la tarjeta INVITA a configurarlas (beneficios + progreso) y la
 *           carga manual se ve completa debajo;
 *   ready : las 4 elegidas  -> la tarjeta se vuelve un "listo, carga el día" compacto, el WTMS
 *           pasa a ser lo único protagonista y la carga manual se pliega.
 * El estilo vive en index.html (selectores [data-prep]); aquí solo se decide el modo.
 *
 * PERMISOS (dic-2026): Edge recuerda la carpeta pero pide el permiso de lectura otra vez en cada
 * sesión, y solo deja preguntar con un clic reciente (casi siempre UNA carpeta por clic). Por eso:
 *   - cada fila muestra su estado y, si falta, un botón «Dar permiso» (un clic = una pregunta);
 *   - «Buscar y cargar» lanza TODAS las preguntas a la vez (no una tras otra: esperar la primera
 *     gastaba el clic y las demás fallaban en silencio) y a la que no se pudo preguntar la nombra;
 *   - si el selector de carpetas es rechazado, se dice por qué (describePickError): nunca mudo.
 *
 * Expone un "proveedor" con la misma forma que el del Bridge para que bridge-panel.js
 * trate igual a las dos fuentes:  has(kind) · find(kind, iso) → {found, folder, files:File[]}
 */
import { FOLDER_KINDS, findInFolder } from './folder-finder.js';
import {
  saveFolder, loadFolder, pickFolder, ensureRead, readPermission, describePickError, folderPickerSupported,
} from './folder-store.js';
import { escH } from '../../utils/dom.js';
import { launchProtocol, waitForCopy } from './copy-now.js';
import { Motion } from '../../theme-engine/motion.js';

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

const MSG_DENIED = 'Edge tiene bloqueado el acceso: pulsa «Cambiar» abajo y vuelve a elegirla.';
const MSG_PROMPT = 'Falta tu permiso: pulsa «Dar permiso» abajo, en «Mis carpetas» (Edge pregunta una carpeta por clic).';

const $ = id => document.getElementById(id);
let _mode = null;
let _onChange = () => {};
let _handles = new Map();   // carpetas de la última pintura: así «Dar permiso» pregunta SIN esperar nada antes

async function loadAll() {
  const handles = new Map();
  for (const kind of FOLDER_KINDS) {
    const h = await loadFolder(kind).catch(() => null);
    if (h) handles.set(kind, h);
  }
  return handles;
}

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
  else showFolderMsg('Copia pedida. En unos segundos pulsa «Buscar y cargar» (dale permiso a la carpeta de Facturación para que aquí veas cuándo termina).', 'warn');
  if (summary) await render();   // ya hay archivo nuevo: refresca las filas
}

/** Cambia el "mood" de la pantalla (ver cabecera) y pinta progreso, chips y secciones plegables. */
function applyMode(handles, states) {
  const total = FOLDER_KINDS.length;
  const done = handles.size;
  const mode = done === total ? 'ready' : 'setup';
  const missing = [...states.values()].filter(s => s !== 'granted').length;
  const changed = mode !== _mode;
  const firstPaint = _mode === null;
  _mode = mode;

  const grid = $('prepGrid');
  if (grid) {
    grid.dataset.prep = mode;
    grid.dataset.perm = missing ? 'missing' : 'ok';
  }
  applyReadyCopy(missing);
  const text = $('folderProgressText');
  if (text) text.textContent = `${done} de ${total} carpetas elegidas`;
  const bar = $('folderBar');
  if (bar) {
    bar.setAttribute('aria-valuenow', String(done));
    bar.style.setProperty('--pct', `${(done / total) * 100}%`);
  }
  const chips = $('folderChips');
  if (chips) {
    chips.innerHTML = FOLDER_KINDS.filter(k => handles.has(k)).map(k => {
      const ok = states.get(k) === 'granted';
      return `
    <li class="hero-chip${ok ? '' : ' hero-chip-warn'}"><span aria-hidden="true">${ok ? '\u2713' : '\u26A0'}</span> ${FOLDERS[k].label} <small>«${escH(handles.get(k).name)}»</small>${ok ? '' : '<small> · falta permiso</small>'}</li>`;
    }).join('');
  }

  if (changed) {
    // setup: configuración y carga manual a la vista · ready: todo plegado (la carga manual sigue a un clic).
    if ($('folderSetup')) $('folderSetup').open = mode === 'setup';
    if ($('manualSources')) $('manualSources').open = mode === 'setup';
    if (!firstPaint && mode === 'ready') Motion.toast('¡Listo! Tus carpetas quedaron guardadas: desde ahora, un clic carga el día.', 'ok');
  }
}

/** Con las 4 elegidas pero sin todos los permisos, la tarjeta NO dice "todo listo": dice qué falta. */
function applyReadyCopy(missing) {
  const ribbon = $('heroReadyRibbon');
  if (!ribbon) return;
  ribbon.classList.toggle('hero-ribbon-ok', missing === 0);
  ribbon.textContent = missing ? 'Falta permiso' : 'Configurado';
  $('heroReadyTitle').textContent = missing
    ? `Casi listo: falta permitir ${missing} carpeta${missing > 1 ? 's' : ''}`
    : 'Todo listo para cargar el día';
  $('heroReadySub').textContent = missing
    ? 'Pulsa «Buscar y cargar» o «Dar permiso» en cada carpeta. Si Edge te ofrece «Permitir en cada visita», acéptalo y no vuelve a preguntar.'
    : 'Solo falta arrastrar el reporte WTMS.';
}

/** Línea de estado de UNA carpeta elegida (vacía si todo bien) y el botón que corresponde. */
function permissionUi(kind, state) {
  if (state === 'granted' || !state) return { note: '', grant: '' };
  const denied = state === 'denied';
  return {
    note: `<span class="folder-hint folder-warn">\u26A0 ${denied
      ? 'Edge tiene bloqueada esta carpeta: pulsa «Cambiar» y vuelve a elegirla.'
      : 'Falta tu permiso en esta sesión (Edge lo pide una vez por carpeta).'}</span>`,
    grant: denied ? '' : `<button type="button" class="btn btn-amber btn-sm" data-grant="${kind}">Dar permiso</button>`,
  };
}

async function render() {
  _handles = await loadAll();
  const states = new Map();
  for (const [kind, handle] of _handles) states.set(kind, await readPermission(handle));

  $('folderList').innerHTML = FOLDER_KINDS.map(kind => {
    const name = _handles.get(kind)?.name;
    const { label, hint, note } = FOLDERS[kind];
    const perm = permissionUi(kind, states.get(kind));
    return `
    <li class="folder-row" data-folder="${kind}">
      <div class="folder-info">
        <strong>${label}</strong>
        <span class="folder-name">${name ? `«${escH(name)}»` : 'sin elegir'}</span>
        <span class="folder-hint">Elige ${hint}</span>
        ${perm.note}
        ${note && !name ? `<span class="folder-hint folder-note">${note}</span>` : ''}
      </div>
      <div class="folder-actions">
        ${kind === 'facturacion' && name ? '<button type="button" class="btn btn-ghost btn-sm" data-copy>Copiar ahora</button>' : ''}
        ${perm.grant}
        <button type="button" class="btn ${name ? 'btn-ghost' : 'btn-amber'} btn-sm" data-pick="${kind}">${name ? 'Cambiar' : 'Elegir carpeta'}</button>
      </div>
    </li>`;
  }).join('');
  $('folderSetupSummary').textContent = _handles.size === FOLDER_KINDS.length
    ? 'Mis carpetas (listas — cambiar)'
    : `Mis carpetas (${_handles.size} de ${FOLDER_KINDS.length} elegidas — elígelas una sola vez)`;
  applyMode(_handles, states);
  return states;
}

async function onPick(kind) {
  showFolderMsg('');
  let handle;
  try { handle = await pickFolder(kind); }
  catch (e) { showFolderMsg(describePickError(e)); return; }
  if (!handle) return;
  await saveFolder(kind, handle);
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

export const FolderPanel = {
  /**
   * Pinta la sección y atiende «Elegir carpeta» / «Dar permiso». Si el navegador no puede recordar
   * carpetas, lo dice.
   * @param {{onChange?: () => void}} [opts]  se llama cada vez que cambia lo elegido o permitido
   */
  async wire({ onChange } = {}) {
    _onChange = onChange || _onChange;
    if (!$('folderSetup')) return;
    if (!folderPickerSupported()) {
      $('folderSetupSummary').textContent = 'Mis carpetas (este navegador no puede recordarlas — usa Microsoft Edge)';
      return;
    }
    $('folderList').addEventListener('click', e => {
      const pick = e.target.closest('[data-pick]');
      if (pick) return onPick(pick.dataset.pick);
      const grant = e.target.closest('[data-grant]');
      if (grant) return onGrant(grant.dataset.grant);
      if (e.target.closest('[data-copy]')) onCopyNow();
    });
    await render();
  },

  /**
   * Proveedor con las carpetas elegidas. Lanza TODAS las preguntas de permiso a la vez, en el
   * clic de «Buscar y cargar» (cada pregunta exige un gesto reciente y esperar una antes de lanzar
   * la siguiente lo gastaba). A lo que no se pudo permitir se le deja su fila con «Dar permiso».
   * @returns {Promise<{has:(kind:string)=>boolean, any:()=>boolean, find:Function}>}
   */
  async provider() {
    const handles = await loadAll();
    const states = new Map(await Promise.all([...handles].map(async ([kind, h]) => [kind, await ensureRead(h)])));
    if ([...states.values()].some(s => s !== 'granted')) {
      await render();                                  // deja visibles los «Dar permiso»
      if ($('folderSetup')) $('folderSetup').open = true;
    }
    return {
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
