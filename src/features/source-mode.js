/**
 * features/source-mode.js
 * Modo de carga del Excel de rutas: MODO SIN MACRO (principal) y MODO MACRO
 * (secundario, solo para casos puntuales).
 *
 *   - sinmacro : ESTATUS RUTAS crudo (solo ruteo). La app hace el trabajo de
 *                las macros; no hay concentrado, el GLS sale del Reporte de
 *                Facturación. Es el modo con el que SIEMPRE arranca la app.
 *   - macro    : Excel ya procesado por la macro (RUTEO NUEVO + CONCENTRADO
 *                FACTURAS). Se queda como salida de emergencia: se activa a
 *                mano desde Preparación ("Usar modo macro") y dura solo esa
 *                sesión.
 *
 * CAMBIO (oct-2026): ya no hay modal al abrir. La app arranca en sin macro y
 * el modo macro es una opción discreta. No se recuerda en el equipo: al
 * reabrir la app vuelve a sin macro (salvo que se recupere un Autosave hecho
 * en modo macro; ese snapshot trae su modo, ver features/autosave.js).
 *
 * Dependencias: State, MODE_MACRO / MODE_SIN_MACRO (core/constants.js)
 */
import { State } from '../core/state.js';
import { MODE_MACRO, MODE_SIN_MACRO } from '../core/constants.js';

/** Aplica el modo a la sesión. Ignora valores inválidos (nunca deja basura en State). */
export function setSourceMode(mode) {
  if (mode !== MODE_MACRO && mode !== MODE_SIN_MACRO) return;
  State.mode = mode;
}
