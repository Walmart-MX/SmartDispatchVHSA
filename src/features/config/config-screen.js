/**
 * features/config/config-screen.js
 * CENTRO DE CONFIGURACIÓN (pantalla propia, junto a los pasos): todo lo que se elige UNA vez y se
 * recuerda en este equipo. Se compone de:
 *   - banner de avance «Falta configurar 2 de 4» y las filas de carpetas con su «En uso»
 *     → features/folders/folder-panel.js (+ folder-usage.js);
 *   - «Mes y día en uso»: el día operativo (por defecto HOY, lo cambia Preparación), su mes y su
 *     semana fiscal → aquí;
 *   - Apariencia (tema, modo, intensidad) → el modal «Mi cuenta y apariencia» que ya existía;
 *   - Avanzado: Bridge (opcional) → features/bridge/bridge-panel.js.
 */
import { WorkDay, WORKDAY_EVENT, dayFileText, monthLabel, fiscalLabel } from '../work-day.js';
import { FolderPanel } from '../folders/folder-panel.js';

const $ = id => document.getElementById(id);
let _entering = Promise.resolve();   // la relectura de carpetas que lanzó la última entrada a la pantalla

function paintMonth(iso) {
  $('cfgDay').textContent = dayFileText(iso) || '—';
  $('cfgMonthName').textContent = monthLabel(iso) || '—';
  $('cfgWeek').textContent = fiscalLabel(iso) || 'sin calendario fiscal';
}

/** Lleva el foco a lo primero que falta (elegir una carpeta o dar un permiso). */
function focusFirstPending() {
  const target = document.querySelector('[data-folder][data-tone="empty"] [data-pick], [data-folder][data-tone="warn"] [data-grant]');
  target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  target?.focus({ preventScroll: true });
}

export const ConfigScreen = {
  /** @param {{goTo:(screen:string)=>void, openAppearance:()=>void}} actions */
  wire({ goTo, openAppearance }) {
    paintMonth(WorkDay.iso());
    document.addEventListener(WORKDAY_EVENT, event => paintMonth(event.detail.iso));
    $('cfgChangeDay').addEventListener('click', () => { goTo('prep'); $('bridgeDate').focus(); });
    $('cfgAppearance').addEventListener('click', openAppearance);
    $('cfgBannerAction').addEventListener('click', focusFirstPending);
    // Banner de Preparación: lleva a Configuración y deja el foco en lo primero que falta.
    $('prepFolders')?.querySelector('[data-setup-go]').addEventListener('click', async () => {
      goTo('config');
      await _entering;
      focusFirstPending();
    });
  },

  /** Al entrar a la pantalla: relee permisos y archivos (Edge puede haberlos cambiado desde la última vez). */
  enter() {
    paintMonth(WorkDay.iso());
    return (_entering = FolderPanel.refresh());
  },
};
