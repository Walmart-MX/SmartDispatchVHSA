/**
 * theme-engine/themes/febrero.js — "San Valentín".
 * Ambiente: pétalos rosa + un corazón en el encabezado. Sin glow.
 */
export default {
  id: 'feb',
  label: 'San Valentín',
  tokens: {
    accent: '#D9547A',
  },
  ambient: {
    particles: { kind: 'petal', n: 8, colors: ['#F3A6BC', '#E77E9C'], size: [6, 9] },
    ornament: 'heart',
  },
};
