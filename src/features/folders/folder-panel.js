/**
 * features/folders/folder-panel.js
 * Sección "Mis carpetas" de la tarjeta "Cargar el día" (Preparación): el usuario elige
 * UNA vez la carpeta de ruteos, de status y de PDFs de SU equipo; la app las recuerda
 * (folder-store.js) y las busca con el mismo criterio que el Bridge (folder-finder.js).
 *
 * Expone un "proveedor" con la misma forma que el del Bridge para que bridge-panel.js
 * trate igual a las dos fuentes:  has(kind) · find(kind, iso) → {found, folder, files:File[]}
 */
import { FOLDER_KINDS, findInFolder } from './folder-finder.js';
import { saveFolder, loadFolder, pickFolder, ensureRead, folderPickerSupported } from './folder-store.js';
import { escH } from '../../utils/dom.js';

const FOLDERS = {
  ruteo:  { label: 'Ruteo',              hint: 'la carpeta RUTEOS (la que trae «12 DICIEMBRE», «11 NOVIEMBRE»…)' },
  status: { label: 'Status de despacho', hint: 'la carpeta STATUS RUTA (la que trae «12 STATUS … DICIEMBRE 2026»)' },
  pdfs:   { label: 'PDFs de cargas',     hint: 'la carpeta que trae las «SW 49», «SW 50»…' },
};

const $ = id => document.getElementById(id);

async function loadAll() {
  const handles = new Map();
  for (const kind of FOLDER_KINDS) {
    const h = await loadFolder(kind).catch(() => null);
    if (h) handles.set(kind, h);
  }
  return handles;
}

async function render() {
  const handles = await loadAll();
  $('folderList').innerHTML = FOLDER_KINDS.map(kind => {
    const name = handles.get(kind)?.name;
    return `
    <li class="folder-row" data-folder="${kind}">
      <div class="folder-info">
        <strong>${FOLDERS[kind].label}</strong>
        <span class="folder-name">${name ? `«${escH(name)}»` : 'sin elegir'}</span>
        <span class="folder-hint">Elige ${FOLDERS[kind].hint}</span>
      </div>
      <button type="button" class="btn btn-ghost btn-sm" data-pick="${kind}">${name ? 'Cambiar' : 'Elegir carpeta'}</button>
    </li>`;
  }).join('');
  const done = handles.size;
  $('folderSetupSummary').textContent = done === FOLDER_KINDS.length
    ? 'Mis carpetas (listas — cambiar)'
    : `Mis carpetas (${done} de ${FOLDER_KINDS.length} elegidas — elígelas una sola vez)`;
  if (done === 0) $('folderSetup').open = true;
}

async function onPick(kind) {
  const handle = await pickFolder(kind);
  if (!handle) return;
  await saveFolder(kind, handle);
  await render();
}

export const FolderPanel = {
  /** Pinta la sección y atiende "Elegir carpeta". Si el navegador no puede recordar carpetas, lo dice. */
  async wire() {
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
