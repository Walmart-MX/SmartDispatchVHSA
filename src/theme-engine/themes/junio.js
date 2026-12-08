/**
 * theme-engine/themes/junio.js — "Inicio de verano".
 * Ambiente: glow cian + destellos blancos.
 */
export default {
  id: 'jun',
  label: 'Inicio de verano',
  tokens: {
    accent: '#17A9BF',
  },
  ambient: {
    glow: ['#7FE3F0', '90% -15%'],
    particles: { kind: 'spark', n: 6, colors: ['#FFFFFF'], size: [2, 3] },
    ornament: 'sun',
  },
};
