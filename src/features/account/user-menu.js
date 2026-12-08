/**
 * features/account/user-menu.js
 * Menú del usuario (arriba a la derecha): el nombre dejó de ser decoración y abre un menú con
 * «Mi cuenta y apariencia», «Centro de configuración», «Cambiar de usuario» y «Cerrar sesión».
 * Accesible: botón con aria-haspopup/expanded, Esc cierra y devuelve el foco, flechas recorren
 * las opciones, un clic afuera cierra. No sabe NADA de sesiones: recibe las acciones (cableadas
 * en core/app.js), como el resto de los paneles.
 */
const $ = id => document.getElementById(id);
const entries = () => [...$('userMenu').querySelectorAll('[role="menuitem"]')];

function setOpen(open, { returnFocus = false } = {}) {
  $('userMenu').hidden = !open;
  $('tbUser').setAttribute('aria-expanded', String(open));
  if (open) entries()[0]?.focus();
  else if (returnFocus) $('tbUser').focus();
}

/** Mueve el foco entre las opciones con las flechas (circular). */
function moveFocus(step) {
  const items = entries();
  const next = (items.indexOf(document.activeElement) + step + items.length) % items.length;
  items[next].focus();
}

export const UserMenu = {
  /** @param {{account:Function, config:Function, switchUser:Function, logout:Function}} actions */
  wire(actions) {
    $('tbUser').addEventListener('click', () => setOpen($('userMenu').hidden));
    for (const [id, action] of [['umAccount', actions.account], ['umConfig', actions.config],
                                ['umSwitch', actions.switchUser], ['umLogout', actions.logout]]) {
      $(id).addEventListener('click', () => { setOpen(false); action(); });
    }
    document.addEventListener('click', event => {
      if (!$('userMenu').hidden && !event.target.closest('.tb-user-wrap')) setOpen(false);
    });
    $('tbUser').addEventListener('keydown', event => {
      if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); }
    });
    $('userMenu').addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false, { returnFocus: true }); }
      else if (event.key === 'ArrowDown') { event.preventDefault(); moveFocus(1); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); moveFocus(-1); }
      else if (event.key === 'Tab') setOpen(false);
    });
  },
};
