/**
 * theme-engine/themes/abril.js — "Primavera".
 * Ambiente: florecitas más coloridas que marzo.js (mismo ícono de
 * encabezado — 5 pétalos —, paleta de partículas distinta).
 */
export default {
  id: 'abr',
  label: 'Primavera',
  tokens: {
    accent: '#E0709F',
  },
  ambient: {
    particles: { kind: 'petal', n: 11, colors: ['#F6B4CF', '#CDB8FF', '#FFE28A'], size: [5, 8] },
    ornament: 'flower5',
  },
};
