/**
 * features/folders/folder-usage.js
 * «EN USO» de cada fuente en el Centro de configuración: qué mes/semana y qué archivo está
 * leyendo la app para el DÍA ELEGIDO. Así se ve de un vistazo si una carpeta «conectada»
 * realmente tiene lo de este mes (p. ej. el año cambió y falta la carpeta nueva).
 * Solo lee (usa folder-finder.js, el mismo criterio que «Buscar y cargar»); no toca State ni el DOM.
 *
 * describeUsage(kind, handle, iso) → { tone: 'ok'|'warn', text: string, extra: string[] }
 */
import { findInFolder } from './folder-finder.js';
import { readLastCopy } from './copy-now.js';
import { dayFileText, monthLabel, fiscalLabel } from '../work-day.js';
import { formatSize } from '../../utils/format.js';

const ok = (text, extra = []) => ({ tone: 'ok', text, extra });
const warn = (text, extra = []) => ({ tone: 'warn', text, extra });
const segment = (path, index) => path.split('\\')[index] ?? path;
const lastSegment = path => path.split('\\').at(-1);
const pad = number => String(number).padStart(2, '0');
/** '07-12-2026 21:11' */
const stamp = date => `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;

/** Días ('AAAA-MM-DD') con reporte ya copiado en la carpeta de facturación, de menor a mayor. */
async function copiedDays(handle) {
  const days = [];
  for await (const entry of handle.values()) {
    const match = entry.kind === 'file' && entry.name.match(/^FACTURACION (\d{2})-(\d{2})-(\d{4})\.txt$/i);
    if (match) days.push(`${match[3]}-${match[2]}-${match[1]}`);
  }
  return days.sort();
}

/** Líneas extra de Facturación: cuántos días del mes ya están copiados y cuándo corrió la última copia. */
async function facturacionExtra(handle, iso) {
  const month = iso.slice(0, 7);
  const days = (await copiedDays(handle)).filter(day => day.startsWith(month));
  const extra = [days.length
    ? `Copiados en ${monthLabel(iso)}: ${days.length} día${days.length > 1 ? 's' : ''} · último ${dayFileText(days.at(-1))}`
    : `Aún no hay días copiados en ${monthLabel(iso)}`];
  const last = await readLastCopy(handle);
  if (last) {
    const done = last.summary.split('\n').find(line => line.startsWith('Listo'));
    extra.push(`Última copia: ${stamp(last.at)}${done ? ` · ${done}` : ''}`);
  }
  return extra;
}

const DESCRIBE = {
  ruteo: (found, iso) => found.found
    ? ok(`${lastSegment(found.folder)} · ${found.files[0].name} · ${formatSize(found.files[0].size)}`)
    : warn(`Sin ruteo del ${dayFileText(iso)} en «${lastSegment(found.folder)}»`),
  status: (found, iso) => found.found
    ? ok(`${found.files[0].name} · ${formatSize(found.files[0].size)}`)
    : warn(`Sin STATUS de ${monthLabel(iso)} en «${found.folder}»`),
  pdfs: (found, iso) => found.found
    ? ok(`${segment(found.folder, 1)} · ${found.files.length} PDF${found.files.length > 1 ? 's' : ''} del ${dayFileText(iso)}`)
    : warn(`Sin PDFs del ${dayFileText(iso)}${fiscalLabel(iso) ? ` (${fiscalLabel(iso)})` : ''}`),
  facturacion: (found, iso) => found.found
    ? ok(`${found.files[0].name} · ${formatSize(found.files[0].size)}`)
    : warn(`Aún no hay reporte del ${dayFileText(iso)} (llega a las 21:00)`),
};

export async function describeUsage(kind, handle, iso) {
  const found = await findInFolder(kind, handle, iso);
  const usage = DESCRIBE[kind](found, iso);
  if (kind === 'facturacion') usage.extra = await facturacionExtra(handle, iso);
  return usage;
}
