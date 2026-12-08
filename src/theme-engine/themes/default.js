/**
 * theme-engine/themes/default.js
 * Tema base = IDENTIDAD WALMART (dic-2026): navy + azul + spark amarillo. Es el ÚNICO
 * tema que define los colores de la app (ver applyTheme() en theme-engine.js): los
 * temas de cada mes aportan solo EFECTOS (partículas, luces, ornamento), nunca colores
 * globales. Sin ambiente propio: es el piso neutro al que cualquier peso desconocido cae.
 *
 * Contrato de un tema (dato puro, sin lógica — ver theme-engine.js):
 *   id, label,
 *   tokens: { accent } — color de su muestra en el selector de temas. El tema base
 *           además define la marca: { accent2, tint, tintD, wash, washD }.
 *   ambient: { glow?, strip?, particles?, ornament? } — opcional.
 */
export default {
  id: 'default',
  label: 'Walmart',
  tokens: {
    accent: '#FFC220',   // spark
    accent2: '#2A8703',  // verde
    tint: '#001E60',     // barra superior (claro)
    tintD: '#00143F',    // barra superior (oscuro)
    wash: '#F3F6FB',     // fondo (claro)
    washD: '#000F2B',    // fondo (oscuro)
  },
  ambient: null, // sin partículas/tiras/ornamentos — tema neutro
};
