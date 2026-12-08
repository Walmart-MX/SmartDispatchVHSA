/**
 * core/topbar-frame.js — geometría de la barra superior (dic-2026).
 *
 * 1. BOTONES DE VENTANA ENCIMA. manifest.json pide display_override «window-controls-overlay»: en la app instalada
 *    Edge quita su barra de título y pinta minimizar/maximizar/cerrar (y su menú) ENCIMA de la página. Antes nada lo
 *    tenía en cuenta: tapaban el lado derecho de .topbar (menú de usuario) y la ventana solo se podía arrastrar en el
 *    pedacito que Edge reserva. Aquí se publica el rectángulo libre que da el navegador como html.wco +
 *    --wco-left/--wco-right, y se actualiza en cada `geometrychange` (cambiar tamaño, o activar/desactivar el modo con
 *    el botón ˄ de Edge). shell.css deja libre esa zona y vuelve ARRASTRABLE el fondo de la barra (app-region).
 * 2. ALTO REAL DE LA BARRA (--topbar-h): en pantallas angostas pasa a dos filas; lo que se pega debajo (barra de
 *    progreso, cajón de edición) usa esta medida en vez de suponer 60 px.
 *
 * Fuera de la app instalada no hay windowControlsOverlay: solo corre la parte 2. `overlay` se inyecta en las pruebas.
 */
export function initTopbarFrame(overlay = navigator.windowControlsOverlay) {
  const root = document.documentElement;
  const topbar = document.querySelector('.topbar');

  if (topbar) {
    new ResizeObserver(() => root.style.setProperty('--topbar-h', `${topbar.offsetHeight}px`)).observe(topbar);
  }
  if (!overlay) return;

  const apply = () => {
    root.classList.toggle('wco', overlay.visible);
    if (!overlay.visible) return;
    const free = overlay.getTitlebarAreaRect();
    root.style.setProperty('--wco-left', `${Math.max(0, free.x)}px`);
    root.style.setProperty('--wco-right', `${Math.max(0, root.clientWidth - free.x - free.width)}px`);
  };
  overlay.addEventListener('geometrychange', apply);
  window.addEventListener('resize', apply);   // la barra de desplazamiento cambia clientWidth sin geometrychange
  apply();
}
