/**
 * theme-engine/themes/septiembre.js — "Mes Patrio".
 * Ambiente: banderines verde/blanco/rojo (strip — Fase 3) + glow verde
 * + escudo/banderita en el encabezado.
 */
export default {
  id: 'sep',
  label: 'Mes Patrio',
  tokens: {
    accent: '#1E9E6B',
  },
  ambient: {
    glow: ['#1E9E6B', '0% -20%'],
    strip: { type: 'flags', colors: ['#1E9E6B', '#FFFFFF', '#C8202F'] },
    ornament: 'flag',
  },
};
