/**
 * features/account/sign-out.js
 * «Cerrar sesión» y «Cambiar de usuario» desde dentro de la app (antes solo existía «Cambiar
 * usuario» en la pantalla de ingreso, y Auth.logout() no la llamaba nadie).
 *
 *   Cerrar sesión      → Auth.logout(): conserva al usuario recordado (la terminal lo saluda
 *                        y solo pide su contraseña).
 *   Cambiar de usuario → Auth.changeUser(): borra todo rastro de identidad de esta terminal.
 *
 * Tras salir se recarga la página: es lo único que garantiza que NADA de la sesión anterior
 * (fuentes cargadas, token de admin, correcciones en memoria) llegue a la persona siguiente en
 * una terminal compartida. El trabajo sin exportar no se pierde: el Autosave lo conserva como
 * borrador y se ofrece recuperarlo al volver a entrar (con el nombre de quien lo guardó).
 */
import { Auth } from '../auth.js';
import { State } from '../../core/state.js';
import { ConfirmDialog } from '../../ui/confirm-dialog.js';

/** ¿Hay algo cargado o corregido que aún no se exportó? */
export const hasPendingWork = () => State.merged.length > 0 || State.edits.length > 0;

/** @param {{switchUser?: boolean}} [opts] @returns {Promise<boolean>} true si se cerró la sesión */
export async function signOut({ switchUser = false } = {}) {
  const pending = hasPendingWork();
  const ok = await ConfirmDialog.confirm({
    title: switchUser ? '¿Cambiar de usuario?' : '¿Cerrar sesión?',
    body: pending
      ? 'Tienes trabajo sin exportar. Queda guardado como borrador en este equipo y se te ofrecerá recuperarlo cuando alguien vuelva a entrar.'
      : switchUser
        ? 'Se olvidará el usuario de esta terminal y la siguiente persona entrará con su usuario y contraseña.'
        : 'Volverás a la pantalla de ingreso de esta terminal.',
    confirmLabel: switchUser ? 'Cambiar de usuario' : 'Cerrar sesión',
    cancelLabel: 'Cancelar',
    danger: pending,
  });
  if (!ok) return false;
  if (switchUser) Auth.changeUser(); else Auth.logout();
  location.reload();
  return true;
}
