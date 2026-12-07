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
 * Expone un "proveedor" con la misma forma que el del Bridge para que bridge-panel.js
 * trate igual a las dos fuentes:  has(kind) · find(kind, iso) → {found, folder, files:File[]}
 */
import { FOLDER_KINDS, findInFolder } from './folder-finder.js';
import { saveFolder, loadFolder, pickFolder, ensureRead, folderPickerSupported } from './folder-store.js';
import { escH } from '../../utils/dom.js';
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

const $ = id => document.getElementById(id);
let _mode = null;
let _onChange = () => {};

async function loadAll() {
  const handles = new Map();
  for (const kind of FOLDER_KINDS) {
    const h = await loadFolder(kind).catch(() => null);
    if (h) handles.set(kind, h);
  }
  return handles;
}

/** Cambia el "mood" de la pantalla (ver cabecera) y pinta progreso, chips y secciones plegables. */
function applyMode(handles) {
  const total = FOLDER_KINDS.length;
  const done = handles.size;
  const mode = done === total ? 'ready' : 'setup';
  const changed = mode !== _mode;
  const firstPaint = _mode === null;
  _mode = mode;

  $('prepGrid').dataset.prep = mode;
  $('folderProgressText').textContent = `${done} de ${total} carpetas elegidas`;
  $('folderBar').setAttribute('aria-valuenow', String(done));
  $('folderBar').style.setProperty('--pct', `${(done / total) * 100}%`);
  $('folderChips').innerHTML = FOLDER_KINDS.filter(k => handles.has(k)).map(k => `
    <li class="hero-chip"><span aria-hidden="true">\u2713</span> ${FOLDERS[k].label} <small>«${escH(handles.get(k).name)}»</small></li>`).join('');

  if (changed) {
    // setup: configuración y carga manual a la vista · ready: todo plegado (la carga manual sigue a un clic).
    $('folderSetup').open = mode === 'setup';
    $('manualSources').open = mode === 'setup';
    if (!firstPaint && mode === 'ready') Motion.toast('¡Listo! Tus carpetas quedaron guardadas: desde ahora, un clic carga el día.', 'ok');
  }
}

async function render() {
  const handles = await loadAll();
  $('folderList').innerHTML = FOLDER_KINDS.map(kind => {
    const name = handles.get(kind)?.name;
    const { label, hint, note } = FOLDERS[kind];
    return `
    <li class="folder-row" data-folder="${kind}">
      <div class="folder-info">
        <strong>${label}</strong>
        <span class="folder-name">${name ? `«${escH(name)}»` : 'sin elegir'}</span>
        <span class="folder-hint">Elige ${hint}</span>
        ${note && !name ? `<span class="folder-hint folder-note">${note}</span>` : ''}
      </div>
      <button type="button" class="btn ${name ? 'btn-ghost' : 'btn-amber'} btn-sm" data-pick="${kind}">${name ? 'Cambiar' : 'Elegir carpeta'}</button>
    </li>`;
  }).join('');
  $('folderSetupSummary').textContent = handles.size === FOLDER_KINDS.length
    ? 'Mis carpetas (listas — cambiar)'
    : `Mis carpetas (${handles.size} de ${FOLDER_KINDS.length} elegidas — elígelas una sola vez)`;
  applyMode(handles);
}

async function onPick(kind) {
  const handle = await pickFolder(kind);
  if (!handle) return;
  await saveFolder(kind, handle);
  await render();
  _onChange();   // el panel de carga limpia avisos que ya no aplican
}

export const FolderPanel = {
  /**
   * Pinta la sección y atiende "Elegir carpeta". Si el navegador no puede recordar carpetas, lo dice.
   * @param {{onChange?: () => void}} [opts]  se llama cada vez que el usuario elige una carpeta
   */
  async wire({ onChange } = {}) {
    _onChange = onChange || _onChange;
    if (!$('folderSetup')) return;
    if (!folderPickerSupported()) {
      $('folderSetupSummary').textContent = 'Mis carpetas (este navegador no puede recordarlas — usa Microsoft Edge)';
      return;
    }
    $('folderList').addEventListener('click', e => {
      const btn = e.target.closest('[data-pick]');
      if (btn) onPick(btn.dataset.pick);
    });
    await render();
  },

  /**
   * Proveedor con las carpetas elegidas. Pide el permiso de lectura de TODAS al principio:
   * debe llamarse en el clic de "Buscar y cargar" (el permiso exige un gesto reciente).
   * @returns {Promise<{has:(kind:string)=>boolean, any:()=>boolean, find:Function}>}
   */
  async provider() {
    const granted = new Map();
    const denied = new Set();
    for (const [kind, handle] of await loadAll()) {
      if (await ensureRead(handle)) granted.set(kind, handle); else denied.add(kind);
    }
    return {
      has: kind => granted.has(kind) || denied.has(kind),
      any: () => granted.size + denied.size > 0,
      async find(kind, iso) {
        if (denied.has(kind)) {
          throw new Error(`Sin permiso para leer la carpeta de ${FOLDERS[kind].label}: pulsa «Buscar y cargar» otra vez y elige Permitir.`);
        }
        return findInFolder(kind, granted.get(kind), iso);
      },
    };
  },
};
