/**
 * editing/editable-fields.js
 * Campos que el usuario puede corregir: clave en State.merged, etiqueta
 * y si es crítico. Antes vivía en edit-system.js. Se movió aquí (oct-2026)
 * porque ese módulo importa ui.js, y la lista de "Cambios guardados"
 * (ui/fix-changes.js) también necesita las etiquetas; importarlas desde
 * edit-system.js armaba un ciclo de imports. edit-system.js la re-exporta.
 */
import { CANCEL_FIELD } from '../features/validation/retorno-dup.js';

/** Campos editables del drawer — campo, etiqueta y si es crítico */
export const EDITABLE_FIELDS = [
  { key:'OPERADOR',    label:'Operador',        crit:true  },
  { key:'TARIMAS',     label:'Tarimas',          crit:true  },
  { key:'_LIC',        label:'Licencia',         crit:false },
  { key:'MARCHAMO 1',  label:'Marchamo 1',       crit:false },
  { key:'MARCHAMO 2',  label:'Marchamo 2',       crit:false },
  { key:'MARCHAMO 3',  label:'Marchamo 3',       crit:false },
  { key:'MARCHAMO 4',  label:'Marchamo 4',       crit:false },
  { key:'MARCHAMO 5',  label:'Marchamo 5',       crit:false },
  { key:'FAC_PDF',     label:'Factura',          crit:false },
  { key:'_ID_RETORNO', label:'ID RETORNO',       crit:false },
  { key:'_CARTA_PORTE',label:'CARTA PORTE',      crit:false },
  { key:'CITA',        label:'Cita',             crit:false },
  { key:'_HR_DESP',    label:'HR. Despacho',     crit:false },
  { key:'_CASETA',     label:'Salida Caseta',    crit:false },
  { key:'_WTMS',       label:'Usuario WTMS',     crit:false },
  { key:'_GLS',        label:'GLS de Embarque',  crit:false },
  { key:'_HORA_FACT',  label:'Hora Facturación', crit:false },
  { key:'_MONTO_FACTURA', label:'Monto Factura', crit:false },
];

/** Campos que se editan desde tarjetas propias y no están en el drawer. */
const EXTRA_LABELS = { [CANCEL_FIELD]: 'Cancelar en WTMS' };

const LABELS = new Map([...EDITABLE_FIELDS.map(f => [f.key, f.label]), ...Object.entries(EXTRA_LABELS)]);

/** Etiqueta legible de un campo; la clave cruda si no se conoce. */
export function fieldLabel(key) {
  return LABELS.get(key) || key;
}
