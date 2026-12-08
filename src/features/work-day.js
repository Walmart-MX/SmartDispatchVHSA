/**
 * features/work-day.js
 * DÍA OPERATIVO en uso: el que elige Preparación (campo #bridgeDate) y que el resto de la app
 * muestra (pastilla amarilla de la barra, «mes en uso» del Centro de configuración).
 *
 * Por defecto SUGIERE HOY (de madrugada todavía se trabaja el día anterior): así lo hacía ya
 * «Cargar el día»; ahora vive aquí para que barra, Preparación y Configuración lean lo mismo.
 * Cada cambio de día se anuncia con el evento `sd:workday` ({detail:{iso}}) en `document`.
 */
import { fechaISO } from './bridge/bridge-client.js';
import { getFiscalWeek } from '../core/fiscal-calendar.js';

const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
export const WORKDAY_EVENT = 'sd:workday';

/** Día operativo por defecto: de madrugada (antes de las 6) todavía se trabaja el día anterior. */
export function defaultDate(now = new Date()) {
  const day = new Date(now);
  if (day.getHours() < 6) day.setDate(day.getDate() - 1);
  return day;
}

/** 'AAAA-MM-DD' → {yyyy, mm, dd} como texto (sin pasar por Date: no hay zona horaria que estorbe). */
function parts(iso) {
  const match = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? { yyyy: match[1], mm: match[2], dd: match[3] } : null;
}

/** '07 DIC 2026' — la pastilla de la barra. */
export function dayPillText(iso) {
  const p = parts(iso);
  return p ? `${p.dd} ${MESES[Number(p.mm) - 1].slice(0, 3)} ${p.yyyy}` : 'Elegir día';
}

/** 'DICIEMBRE 2026' */
export function monthLabel(iso) {
  const p = parts(iso);
  return p ? `${MESES[Number(p.mm) - 1]} ${p.yyyy}` : '';
}

/** '04-12-2026' (el formato de los nombres de archivo). */
export function dayFileText(iso) {
  const p = parts(iso);
  return p ? `${p.dd}-${p.mm}-${p.yyyy}` : '';
}

/** 'SW 49' (semana fiscal Walmart del día) o null si el año fiscal no está configurado. */
export function fiscalLabel(iso) {
  const p = parts(iso);
  if (!p) return null;
  try { return `SW ${getFiscalWeek(new Date(Number(p.yyyy), Number(p.mm) - 1, Number(p.dd))).sw}`; }
  catch { return null; }
}

const input = () => document.getElementById('bridgeDate');

export const WorkDay = {
  /** Día elegido (AAAA-MM-DD); si el campo está vacío, el sugerido. */
  iso: () => input()?.value || fechaISO(defaultDate()),

  /** Sugiere el día, pinta la pastilla de la barra y anuncia cada cambio. */
  wire() {
    const field = input();
    if (!field) return;
    if (!field.value) field.value = fechaISO(defaultDate());
    const announce = () => {
      const iso = WorkDay.iso();
      const pill = document.getElementById('tbDay');
      if (pill) pill.textContent = dayPillText(iso);
      document.dispatchEvent(new CustomEvent(WORKDAY_EVENT, { detail: { iso } }));
    };
    field.addEventListener('change', announce);
    announce();
  },
};
