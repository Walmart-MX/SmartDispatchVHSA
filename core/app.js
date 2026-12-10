/**
 * core/app.js
 * Bootstrap de SmartDispatch — punto de entrada de la aplicación.
 *
 * CAMBIO (rediseño completo — mockup jul-2026, Fases 1-4):
 *   Las 6 pantallas del mockup (Preparación, Mesa de Trabajo,
 *   Correcciones, Calidad, Exportación, Administración) ya tienen
 *   diseño propio — el mecanismo de "alias hacia #legacyPanel" de las
 *   fases anteriores se retira por completo: #legacyPanel ya no existe,
 *   su contenido se redistribuyó a sus pantallas definitivas (ver
 *   índice más abajo). goStep()/renderStepper() vuelven a su forma
 *   simple: togglear .screen y, si el id pertenece a STEPS (los 5
 *   pasos numerados), actualizar el indicador.
 *
 *   Dónde quedó cada pieza de #legacyPanel:
 *     - Botón de exportar (antes btnExport/btnExport2 duplicados) →
 *       UN solo #btnExport, ahora el CTA principal de la pantalla
 *       Exportación. btnExport2 se retira (ver ui.js).
 *     - #exportGate (incluye "Exportar de todas formas") → vive
 *       visible dentro de la pantalla Exportación, debajo del stage.
 *     - Resto de #svePanel (resumen/incidencias) → se conserva en el
 *       DOM permanentemente oculto (Correcciones ya cubre esa lista de
 *       forma accionable) — sigue existiendo porque ui.js/events.js/
 *       warn-modal.js leen sus IDs directamente.
 *     - Catálogo de operadores, catálogos maestros, caché de facturas →
 *       pantalla Administración, cada uno en su propia pestaña del
 *       admin-nav (ya no hay acordeones .cat-toggle ni pestañas
 *       .ref-tabs internas — el admin-nav las reemplaza).
 *     - Botón de Historial → sigue en el topbar Y se agrega un acceso
 *       directo en Administración → Historial (mismo Events.openHistory()).
 *
 * CAMBIO (jul-2026 — administración de catálogos maestros fila por fila):
 *   Se agrega wireCatalogAdmin(catalogId, containerId) — delegación de
 *   eventos GENÉRICA (un solo listener por contenedor) para los botones
 *   "+ Agregar"/"✕" que UI.renderCatalogAdmin() genera dinámicamente
 *   dentro de #mcVentanaAdmin/#mcPoolAdmin. No se listean los inputs
 *   individualmente porque UI.renderCatalogAdmin() los reconstruye una
 *   sola vez (guard por dataset.built) — igual patrón que el resto de
 *   la app usa para tablas dinámicas (ver mainTbody/fixList/catTbody).
 *
 * CAMBIO (Centro de Mantenimiento — Fase 2, jul-2026):
 *   El listener de adminNav gana una línea: al entrar al sub-panel
 *   'maint' se dispara Events.loadMaintenanceCenter() — igual criterio
 *   que Historial (Events.openHistory()), que también refresca sus
 *   datos cada vez que se abre en vez de cachear. Se agregan dos
 *   listeners nuevos: resolver una incidencia individual (delegado
 *   sobre #mcOpenTbody, mismo patrón que #catTbody/#mainTbody) y
 *   mostrar/ocultar el histórico de resueltas (#btnMcToggleResolved).
 *
 * CAMBIO (jul-2026 — confirmación de entregas sin PDF, "se quedó por
 * ocupación"):
 *   handleFixCardClick() gana un manejo nuevo, ANTES del de
 *   saveBtn/reviewBtn: el botón ".fix-confirm-btn" que
 *   UI._fixCardConfirm() genera para la regla SVE 'dette_sin_pdf' (ver
 *   sve.js). Pide confirmación explícita vía diálogo nativo (la acción
 *   es irreversible una vez exportado: elimina la fila por completo
 *   del Excel final y del historial de Supabase — ver
 *   processors/merge.js) y, si se confirma, delega en
 *   Events.confirmExcludedDette(ruta, dette). Mismo contenedor
 *   (#fixList/#fixInfoList) y mismo listener delegado que ya existía —
 *   no se agrega ningún listener nuevo al DOM, solo una rama más
 *   dentro del handler compartido.
 *
 * CAMBIO (jul-2026 — botón "Continuar a Exportación" tricolor):
 *   Se agrega el listener de #btnFixContinue (ver index.html/ui.js) —
 *   navega a la pantalla Exportación con goStep('export'), mismo
 *   mecanismo que btnGoQuality/btnGoTable. El color/estado del botón
 *   ya lo gobierna UI._updateFixContinueBtn() (llamado desde
 *   renderFixList()); este listener solo maneja la navegación, nunca
 *   bloquea el click — el gate real de exportación sigue viviendo,
 *   sin cambios, en la pantalla Exportación.
 *
 * CAMBIO (jul-2026 — captura dinámica de hasta 5 marchamos):
 *   handleFixCardClick() gana tres manejos nuevos para la tarjeta
 *   .fix-card-marchamo (ver ui.js → _fixCardMarchamo()/MULTI_RULES):
 *   "+ Agregar marchamo" (revela el siguiente input, hasta el máximo
 *   de slots vacíos que trae la tarjeta en data-fix-slots), "✕" por
 *   fila agregada (la quita y reactiva el botón de agregar si estaba
 *   deshabilitado por haber llegado al máximo), y "✓ Guardar" (junta
 *   los valores no vacíos de todos los inputs de la tarjeta y llama a
 *   EditSystem.quickFixMulti()). Los tres viven en el mismo listener
 *   delegado que ya existía sobre #fixList/#fixInfoList — ningún
 *   listener nuevo agregado al DOM. Deliberadamente usan clases CSS
 *   propias (.fix-marchamo-add/.fix-marchamo-remove/.fix-save-
 *   marchamo) distintas de .fix-save/.fix-review-btn para no colisionar
 *   con los checks existentes de esas clases más abajo en el mismo
 *   handler.
 *
 * CAMBIO (jul-2026 — simplificación del flujo, Etapa 4):
 *   Ver nota completa junto a STEPS más abajo. Tres ajustes de
 *   navegación, ninguno de lógica de negocio:
 *     1) El botón de Preparación (id conservado: btnGoTable — el
 *        nombre ya no describe su destino, se documenta aquí en vez de
 *        renombrarlo para minimizar el diff) ahora navega a
 *        goStep('fix') en vez de goStep('table') — el flujo diario
 *        pasa directo de Preparación a Correcciones.
 *     2) El listener de #adminNav gana un chequeo ANTES del toggle de
 *        paneles: cualquier botón con [data-admin-goto] navega
 *        directamente a esa pantalla (goStep) en vez de activar un
 *        sub-panel de Administración — usado por el nuevo acceso
 *        directo a Mesa de Trabajo.
 *     3) Se agrega el listener de #btnGoQualityHeader — mismo destino
 *        (goStep('quality')) que el #btnGoQuality ya existente dentro
 *        del estado vacío de Correcciones; ahora también accesible
 *        siempre, desde la cabecera, sin esperar a que no queden
 *        incidencias pendientes.
 *
 * CAMBIO (ago-2026 — "reabrir para corregir"):
 *   Se agrega el listener de #btnHistoryReopen, junto al de
 *   #btnHistoryRedownload — reutiliza Events._currentHistorySession
 *   (mismo dato ya fijado por selectHistorySession()/
 *   previewTodaySession()). Llama a Events.reopenSession(), cierra el
 *   modal de Historial y navega a Correcciones (goStep('fix')) para
 *   que el usuario continúe corrigiendo de inmediato. Ver
 *   events/events.js (reopenSession()/checkSources()) y ui/ui.js
 *   (renderFixList(), aviso contextual) para el resto del mecanismo.
 *
 * CAMBIO (ago-2026 — login como primera vista, sin "flash" de la app):
 *   La app entera (.shell) queda oculta por CSS hasta que
 *   <body> tenga la clase 'app-authed' (ver regla en index.html:
 *   body:not(.app-authed) .shell{display:none!important}). Se agrega
 *   document.body.classList.add('app-authed') en los TRES puntos donde
 *   ya se decidía "el usuario está autenticado, mostrar la app":
 *     1) init() → rama Auth.restoreSession() exitosa (sesión ya
 *        vigente en esta terminal, no requiere overlay de login)
 *     2) afterLoginSuccess() → login normal completado
 *     3) el submit handler de authFormProfile → primer login,
 *        tras confirmar perfil
 *   NO se toca la lógica de Auth/RPCs en absoluto — es un cambio
 *   puramente de visibilidad, complementario a UI.hideAuthOverlay()
 *   (que ya se llamaba en los mismos 3 puntos, salvo el 1, donde el
 *   overlay nunca llegó a mostrarse).
 *
 * CAMBIO (ago-2026 — cerrar el modal de configuración de usuario):
 *   UI.closeModal() ya existía pero no tenía ningún disparador en el
 *   DOM. Se agregan dos listeners nuevos, mismo patrón que
 *   #historyModalOverlay: click en el botón "×" (#btnCfgClose) y click
 *   en el "Cancelar" (#btnCfgCancel) → UI.closeModal(); click en el
 *   overlay FUERA de .modal-box (mismo filtro e.target === overlay que
 *   ya usan warnModalOverlay/routePickerOverlay/historyModalOverlay) →
 *   UI.closeModal(). No se toca el guardado (#nameModalBtn) en
 *   absoluto.
 *
 * CAMBIO (ago-2026 — validación informativa Excel vs PDF en
 * Preparación):
 *   Se agrega el listener de #btnScToggle → UI.toggleSourceCheckDetail()
 *   (ver ui.js/features/source-check.js). Simple toggle de visibilidad,
 *   sin ninguna llamada a Events — la tarjeta ya se actualiza sola
 *   desde Events.triggerMerge().
 *
 * CAMBIO (sep-2026 — captura rápida en el Centro de Mantenimiento):
 *   El listener delegado de #mcOpenTbody (antes solo resolvía
 *   incidencias con [data-mc-resolve]) gana dos ramas: el botón ✓ de
 *   captura rápida ([data-mc-fix-save], junta los inputs
 *   [data-mc-fix-input] de ESA fila y llama a
 *   Events.saveMaintenanceFix()) y la tecla Enter dentro de cualquiera
 *   de esos inputs (mismo efecto). Se agrega además el listener de
 *   #btnMcSaveAll, que junta TODAS las filas con algo capturado y las
 *   guarda por lote vía Events.saveAllMaintenanceFixes(). Una fila con
 *   campos obligatorios incompletos no se descarta en silencio: llega a
 *   Events y la validación de features/incidents/inline-fix.js reporta
 *   qué falta. Ver ui.js → renderMaintenanceCenter() para el HTML de
 *   cada celda de captura y features/incidents/inline-fix.js para la
 *   tabla de campos (INLINE_FIX).
 *
 * CAMBIO (dic-2026 — identidad Walmart + Centro de configuración):
 *   - La barra trae la pastilla del día operativo (WorkDay), el botón «Configuración» y un
 *     menú en el nombre del usuario con «Cerrar sesión» (features/account/).
 *   - goStep('config') abre el Centro de configuración (carpetas, mes en uso, copia de
 *     facturación); no mueve el stepper porque está fuera del flujo operativo.
 *   - Preparación es una TABLA de estado de fuentes (features/sources/): se reemplaza una
 *     fuente con su botón «Cargar archivo»; ya no existe el «modo reemplazo» ni #btnPrepReset.
 *
 * Dependencias: todos los módulos de la aplicación.
 */
import { Auth } from '../features/auth.js';
import { State } from './state.js';
import { UI, _setEvents } from '../ui/ui.js';
import { Events } from '../events/events.js';
import { DespachoPanel } from '../features/despacho-panel.js';
import { BridgePanel } from '../features/bridge/bridge-panel.js';
import { corporateProfile } from '../features/bridge/bridge-client.js';
import { EditSystem, _setRoutePicker } from '../editing/edit-system.js';
import { WarnModal, _setEvents as _setWarnModalEvents } from '../editing/warn-modal.js';
import { RoutePicker } from '../editing/route-picker.js';
import { FactCache } from '../features/fact-cache.js';
import { initCatalog } from '../features/catalog.js';
import { DispatchHistory } from '../features/dispatch-history.js';
import { CatalogStore } from '../features/catalogs/catalog-store.js';
import { CitaPatternStore } from '../features/citas/cita-pattern-store.js';
import { sampleCitaText } from '../features/citas/cita-pattern-registry.js';
import { Autosave } from '../features/autosave.js';
import { ConfirmDialog } from '../ui/confirm-dialog.js';
import { chooseRetornoFields, CANCEL_FIELD } from '../features/validation/retorno-dup.js';
import { MODE_MACRO, MODE_SIN_MACRO } from './constants.js';
import { ThemeEngine } from '../theme-engine/theme-engine.js';
import { Motion } from '../theme-engine/motion.js';
import { warnIfFiscalYearRunningOut } from './fiscal-calendar.js';
import { UserMenu } from '../features/account/user-menu.js';
import { signOut } from '../features/account/sign-out.js';
import { WorkDay } from '../features/work-day.js';
import { SourceTable } from '../features/sources/source-table.js';
import { ConfigScreen } from '../features/config/config-screen.js';

// ── Stepper — navegación entre pantallas ──
// CAMBIO (jul-2026 — simplificación del flujo, Etapa 4): STEPS baja de
// 5 a 3 entradas tras varios meses de uso real. Mesa de Trabajo y
// Calidad NO se eliminan — siguen siendo pantallas completas y
// funcionales (ver data-screen="table"/"quality" en index.html,
// goStep() sigue aceptando cualquier id) — solo salen del indicador
// numerado porque en el día a día no aportaban un paso obligatorio:
//   - Mesa de Trabajo: útil para buscar/editar CUALQUIER registro,
//     incluso uno sin incidencias, pero eso es una tarea ocasional, no
//     parte del flujo diario. Ahora se accede desde Administración
//     (ver adminNav más abajo, botón con data-admin-goto="table").
//   - Calidad: sus métricas siguen siendo útiles como diagnóstico,
//     pero el Dashboard es redundante con el contador/progreso de
//     Correcciones para la decisión diaria de "¿ya puedo exportar?"
//     — esa decisión ahora la resuelve el botón tricolor "Continuar a
//     Exportación" (ver ui.js → _updateFixContinueBtn(), Etapa 2).
//     Se agrega un acceso siempre visible "📊 Ver detalle de calidad"
//     en la cabecera de Correcciones (#btnGoQualityHeader) para quien
//     sí quiera profundizar.
// goStep()/renderStepper() NO cambian de comportamiento — goStep(id)
// ya toleraba ids fuera de STEPS (el indicador simplemente no se
// mueve), así que navegar a 'table'/'quality' sigue funcionando
// exactamente igual que antes.
const STEPS = [
  { id: 'prep',    label: 'Preparación' },
  { id: 'fix',     label: 'Correcciones' },
  { id: 'export',  label: 'Exportación' },
];
let currentStepIdx = 0;

function renderStepper() {
  const el = document.getElementById('stepper');
  if (!el) return;
  el.innerHTML = STEPS.map((s, i) => {
    const cls = i < currentStepIdx ? 'done' : i === currentStepIdx ? 'active' : '';
    const dotContent = i < currentStepIdx ? '✓' : (i + 1);
    const conn = i < STEPS.length - 1 ? '<div class="step-connector"></div>' : '';
    return `<div class="step ${cls}" data-goto="${s.id}"><div class="step-dot">${dotContent}</div><div class="step-label">${s.label}</div></div>${conn}`;
  }).join('');
  el.querySelectorAll('.step').forEach(elm => elm.addEventListener('click', () => goStep(elm.dataset.goto)));
}

/**
 * Navega a cualquiera de las pantallas reales de la app. Si el id
 * pertenece a STEPS (los pasos numerados del flujo operativo), el
 * indicador del stepper se actualiza; Configuración ('config', que desde
 * dic-2026 incluye lo que era Administración) está fuera de ese flujo:
 * se abre con su botón de la barra, siempre en «Carpetas y día».
 */
function goStep(id) {
  const wasConfig = document.querySelector('.screen.active')?.dataset.screen === 'config';
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.dataset.screen === id));
  const idx = STEPS.findIndex(s => s.id === id);
  if (idx > -1) { currentStepIdx = idx; renderStepper(); }
  const configButton = document.getElementById('btnConfig');
  if (id === 'config') {
    configButton?.setAttribute('aria-current', 'page');
    if (!wasConfig) showConfigPanel('equipo');
    ConfigScreen.enter();
  }
  else configButton?.removeAttribute('aria-current');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/** Muestra un panel del menú de Configuración (data-admin) y carga lo que ese panel pide al abrirse. */
function showConfigPanel(panel) {
  document.querySelectorAll('#adminNav [data-admin]').forEach(b => {
    const on = b.dataset.admin === panel;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
  });
  document.querySelectorAll('.admin-panel').forEach(p => p.classList.toggle('active', p.dataset.adminPanel === panel));
  if (panel === 'maint') { Events.loadMaintenanceCenter(); Events.loadCitaPatterns(); }
  if (panel === 'users') refreshUsersAdmin();
}

/**
 * Delegación de eventos GENÉRICA para el panel de administración
 * fila-por-fila de un catálogo maestro (Ventana de Recibo / Pool Real).
 * Ver nota de cabecera "CAMBIO (jul-2026 — administración de catálogos
 * maestros fila por fila)". Un solo listener por contenedor cubre tanto
 * el botón "+ Agregar" (data-mc-role="add") como cualquier botón "✕"
 * de eliminar fila (data-mc-del="<uuid>") — ambos regenerados en cada
 * UI.renderCatalogAdmin(catalogId).
 * @param {string} catalogId — 'ventanaRecibo' | 'poolReal'
 * @param {string} containerId — id del contenedor en index.html
 */
function wireCatalogAdmin(catalogId, containerId) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.addEventListener('click', async e => {
    const addBtn = e.target.closest('[data-mc-role="add"]');
    if (addBtn) {
      const inputs = container.querySelectorAll('[data-mc-field]');
      const values = {};
      inputs.forEach(inp => { values[inp.dataset.mcField] = inp.value.trim(); });
      Events.addCatalogRow(catalogId, values).then(() => {
        // Limpia el formulario solo si el alta fue exitosa — si falló
        // (ej. faltó el índice requerido), el usuario conserva lo ya
        // capturado para corregir sin volver a escribir todo.
        const statusEl = container.querySelector('[data-mc-role="status"]');
        if (statusEl && statusEl.classList.contains('ok')) {
          inputs.forEach(inp => { inp.value = ''; });
        }
      });
      return;
    }
    const delBtn = e.target.closest('[data-mc-del]');
    if (delBtn) {
      const id = delBtn.dataset.mcDel;
      if (!id) return;
      const ok = await ConfirmDialog.confirm({
        title: '¿Eliminar este registro del catálogo?', body: 'Esta acción no se puede deshacer.',
        confirmLabel: 'Eliminar', danger: true
      });
      if (!ok) return;
      Events.deleteCatalogRow(catalogId, id);
    }
  });
}

/**
 * Inicializa la aplicación completa.
 */
let _activityWired = false;
let _pendingFirstLoginPassword = null;

function wireActivityTracking() {
  if (_activityWired) return;
  _activityWired = true;
  ['click', 'keydown'].forEach(evt => document.addEventListener(evt, () => Auth.touchActivity()));
}

function handleSessionExpired() {
  const known = Auth.getKnownUser();
  UI.showAuthKnown(known ? `${Auth.greeting()}, ${known.displayName}` : '—');
}

async function afterLoginSuccess(result) {
  if (result.isFirstLogin) {
    // Primer inicio prellenado: si el Bridge corre con ESTA misma cuenta, el nombre y la captura
    // salen del directorio corporativo (null = como siempre, con lo que tecleó el admin).
    const corp = await corporateProfile(result.user.username);
    UI.showAuthProfile({
      displayName: corp?.displayName ?? result.user.displayName,
      captureName: corp?.captureName ?? result.user.captureName,
      fromDirectory: !!corp
    });
    return;
  }
  _pendingFirstLoginPassword = null;
  UI.setUser(State.currentUser);
  _revealAppWithTransition();
  Auth.startExpiryWatch(handleSessionExpired);
  wireActivityTracking();
  await continueInit();
}
const AUTH_ERROR_MESSAGES = {
  user_not_found:     { title:'Usuario no encontrado',        body:'Tu usuario no se encuentra dado de alta. Contacta al administrador para solicitar tu alta.' },
  invalid_password:   { title:'Contraseña incorrecta',         body:'Verifica tu contraseña e intenta nuevamente.' },
  invalid_credentials:{ title:'Usuario o contraseña incorrectos', body:'Verifica tu usuario y tu contraseña e intenta nuevamente.' },
  inactive:           { title:'Cuenta inactiva',               body:'Esta cuenta está desactivada. Contacta al administrador para reactivarla.' },
  network:            { title:'Sin conexión',                  body:'No se pudo conectar con el servidor. Verifica tu conexión e intenta de nuevo.' },
  generic:            { title:'No se pudo iniciar sesión',     body:'Verifica tus datos e intenta nuevamente.' }
};

function _setAuthError(elId, code) {
  const el = document.getElementById(elId);
  if (!el) return;
  if (!code) { el.innerHTML = ''; return; }
  const msg = AUTH_ERROR_MESSAGES[code] || AUTH_ERROR_MESSAGES.generic;
  el.innerHTML = `<strong>${msg.title}</strong><span>${msg.body}</span>`;
}

function _setAuthButtonState(form, state) {
  const btn = form.querySelector('button[type="submit"]');
  if (!btn) return;
  if (state === 'loading') {
    btn.dataset.origText = btn.dataset.origText || btn.textContent;
    btn.disabled = true;
    btn.classList.remove('auth-success');
    btn.innerHTML = '<span class="auth-spinner"></span>Iniciando sesión…';
  } else if (state === 'success') {
    btn.disabled = true;
    btn.classList.add('auth-success');
    btn.textContent = '✓ ¡Bienvenido!';
  } else {
    btn.disabled = false;
    btn.classList.remove('auth-success');
    if (btn.dataset.origText) btn.textContent = btn.dataset.origText;
  }
}

function _revealAppWithTransition() {
  const overlay = document.getElementById('authOverlay');
  overlay.classList.add('authOverlay-leaving');
  setTimeout(() => {
    UI.hideAuthOverlay();
    overlay.classList.remove('authOverlay-leaving');
    document.body.classList.add('app-authed');
  }, 280);
}

let _authSubmitting = false;

function wireAuthForms() {
  document.getElementById('authFormKnown').addEventListener('submit', async e => {
    e.preventDefault();
    if (_authSubmitting) return;
    const known  = Auth.getKnownUser();
    const pass   = document.getElementById('authKnownPassword').value;
    document.getElementById('authKnownError').innerHTML = '';
    _authSubmitting = true;
    _setAuthButtonState(e.target, 'loading');
    const result = await Auth.login(known.username, pass);
    if (!result.ok) {
      _authSubmitting = false;
      _setAuthButtonState(e.target, 'idle');
      _setAuthError('authKnownError', result.error);
      return;
    }
    _setAuthButtonState(e.target, 'success');
    _pendingFirstLoginPassword = pass;
    await afterLoginSuccess(result);
    _authSubmitting = false;
  });

  document.getElementById('authChangeUser').addEventListener('click', () => {
    Auth.changeUser();
    UI.showAuthFull();
  });

  document.getElementById('authFormFull').addEventListener('submit', async e => {
    e.preventDefault();
    if (_authSubmitting) return;
    const user  = document.getElementById('authFullUsername').value.trim();
    const pass  = document.getElementById('authFullPassword').value;
    const errEl = document.getElementById('authFullError');
    errEl.innerHTML = '';
    if (!user || !pass) { errEl.innerHTML = '<strong>Completa usuario y contraseña.</strong>'; return; }
    _authSubmitting = true;
    _setAuthButtonState(e.target, 'loading');
    const result = await Auth.login(user, pass);
    if (!result.ok) {
      _authSubmitting = false;
      _setAuthButtonState(e.target, 'idle');
      _setAuthError('authFullError', result.error);
      return;
    }
    _setAuthButtonState(e.target, 'success');
    _pendingFirstLoginPassword = pass;
    await afterLoginSuccess(result);
    _authSubmitting = false;
  });

  document.getElementById('authFormProfile').addEventListener('submit', async e => {
    e.preventDefault();
    if (_authSubmitting) return;
    const displayName = document.getElementById('authProfileDisplay').value.trim();
    const captureName = document.getElementById('authProfileCapture').value.trim();
    const newPass      = document.getElementById('authProfileNewPassword').value;
    const errEl        = document.getElementById('authProfileError');
    errEl.textContent = '';
    if (!displayName || !captureName) { errEl.textContent = 'Completa ambos campos.'; return; }

    _authSubmitting = true;
    _setAuthButtonState(e.target, 'loading');

    const currentPass = _pendingFirstLoginPassword;
    const profResult  = await Auth.updateProfile(currentPass, displayName, captureName);
    if (!profResult.ok) {
      _authSubmitting = false;
      _setAuthButtonState(e.target, 'idle');
      errEl.textContent = 'No se pudo guardar tu perfil — intenta de nuevo.';
      return;
    }
    if (newPass) {
      const pwResult = await Auth.changePassword(currentPass, newPass);
      if (!pwResult.ok) errEl.textContent = 'Perfil guardado, pero no se pudo cambiar la contraseña.';
    }
    _pendingFirstLoginPassword = null;
    UI.setUser(State.currentUser);
    _setAuthButtonState(e.target, 'success');
    _revealAppWithTransition();
    Auth.startExpiryWatch(handleSessionExpired);
    wireActivityTracking();
    await continueInit();
    _authSubmitting = false;
  });
}

/**
 * Punto de entrada real. wireAuthForms() se engancha SIEMPRE, haya o no
 * sesión — el resto del bootstrap (continueInit) solo corre tras login
 * exitoso o sesión restaurada (login bloqueante, ver propuesta §17).
 */
export async function init() {
  warnIfFiscalYearRunningOut(); // pendiente recurrente — ver core/fiscal-calendar.js
  ConfirmDialog._wire();
  _setRoutePicker(RoutePicker);
  _setEvents(Events);
  _setWarnModalEvents(Events);

  UI.applyTheme(State.theme);

  // (El emparejamiento con el Bridge ya se guardó en index.html, antes del gate de instalación.)

  // Dynamic Experience — arranca el Theme Engine AQUÍ, antes de mostrar
  // cualquier vista de auth. Hasta ahora vivía en continueInit() (ver
  // comentario histórico más abajo) porque solo le pintaba cosas a
  // .shell, que de cualquier forma está oculto hasta el login — pero
  // desde que el login tiene su propia escena ambiental (#authAmbient/
  // #authOrnament/#authStrip, ver ambient/login-stage.js), ThemeEngine
  // tiene que haber corrido ANTES de que showAuthKnown()/showAuthFull()
  // revelen el overlay, o el login se ve pelón (sin --t-* en :root, sin
  // partículas, sin ornamento) aunque la sesión nunca se haya
  // restaurado. ThemeEngine.init() es idempotente (ver sus propios
  // guards internos), así que ya no hace falta llamarlo de nuevo en
  // continueInit() — un solo arranque cubre login y app autenticada.
  ThemeEngine.init();

  wireAuthForms();

  if (Auth.restoreSession()) {
    UI.setUser(State.currentUser);
    // NUEVO (ago-2026 — login como primera vista): sesión ya vigente en
    // esta terminal — el overlay de login nunca llega a mostrarse, pero
    // .shell seguía oculto por CSS hasta este punto (ver regla nueva en
    // index.html). Se revela aquí, antes de continueInit(), para que la
    // app aparezca de inmediato sin esperar ningún dato de red.
    document.body.classList.add('app-authed');
    Auth.startExpiryWatch(handleSessionExpired);
    wireActivityTracking();
    await continueInit();
    return;
  }

  const known = Auth.getKnownUser();
  if (known) UI.showAuthKnown(`${Auth.greeting()}, ${known.displayName}`);
  else       UI.showAuthFull();
  // continueInit() se dispara desde wireAuthForms() tras login exitoso.
}

/**
 * Bootstrap completo de la aplicación — antes vivía como el cuerpo de
 * init(). Se extrae sin cambios de comportamiento salvo los señalados:
 * ya no llama UI.applyTheme/UI.setUser(String) (resuelto antes de
 * llegar aquí) y el nameInput/first-run modal de nombre libre se
 * retiran (reemplazados por el flujo de auth de arriba).
 */
async function continueInit() {
  Motion.wireButtonRipple(); // idempotente — ver nota en motion.js

  renderStepper();

  // FactCache viene de Supabase PAGINADO (puede tardar segundos): corre en
  // paralelo para no retrasar la app. Se FUSIONA en vez de
  // reemplazar (FactCache.save() escribe optimista en el mismo Map) y, si el
  // operador ya cargó archivos mientras tanto, se vuelve a cruzar.
  const factCacheReady = Promise.all([FactCache.load(), FactCache.loadLog()]).then(([cache, log]) => {
    cache.forEach((v, k) => { if (!State.factCache.has(k)) State.factCache.set(k, v); });
    State.factCacheLog = log;
    UI.renderCacheHistory();
    if (State.xlsData?.length || State.pdfData.size) Events.triggerMerge();
  }).catch(e => console.warn('[FactCache] No se pudo cargar al arrancar:', e));

  Events.setupDrop('dropPDF', 'filePDF', Events.handlePDFs.bind(Events));
  // CARPETA PRIMERO (nov-2026): input aparte (webkitdirectory) disparado
  // por el botón principal de la tarjeta; los archivos sueltos son el botón
  // secundario. Arrastrar una carpeta a la tarjeta también funciona
  // (Events.setupDrop la recorre). El filtro ida/retorno corre DENTRO de
  // Events.handlePDFs() (ver processors/pdf-trip-type.js), así que
  // comparte el mismo camino sin importar como se eligieron los archivos.
  const filePDFFolder = document.getElementById('filePDFFolder');
  // Los botones «Carpeta del día» / «Archivos sueltos» abren estos inputs vía data-load (features/sources/source-table.js).
  filePDFFolder.addEventListener('change', () => {
    Events.handlePDFs([...filePDFFolder.files]);
    filePDFFolder.value = '';
  });
  Events.setupDrop('dropXLS', 'fileXLS', Events.handleXLS.bind(Events));
  Events.setupDrop('dropWTMS', 'fileWTMS', Events.handleWTMS.bind(Events));
  Events.setupDrop('dropMONTOS', 'fileMONTOS', Events.handleInvoiceReport.bind(Events));
  // Status de despacho: toda la tarjeta acepta arrastrar el STATUS del mes.
  Events.setupDrop('dropDESP', 'fileDESP', files => DespachoPanel.handleFile(files));
  DespachoPanel.wire({ onChange: () => Events.triggerMerge() });
  // Día operativo: sugiere HOY, pinta la pastilla de la barra y avisa de cada cambio (features/work-day.js).
  WorkDay.wire();
  // Carga automatica del dia desde OneDrive/EMAIL_PROD (dic-2026): mismos manejadores que el arrastre manual.
  BridgePanel.wire({
    xls:    files => Events.handleXLS(files),
    desp:   files => DespachoPanel.handleFile(files),
    wtms:   files => Events.handleWTMS(files),
    pdf:    files => Events.handlePDFs(files),
    montos: files => Events.handleInvoiceReport(files),
  });

  // MODO SIN MACRO / MACRO (oct-2026 — ver features/source-mode.js): la app
  // arranca SIEMPRE en sin macro, sin preguntar. El modo macro es una salida
  // secundaria para casos puntuales (enlace discreto en Preparación).
  UI.applySourceMode(State.mode);
  document.getElementById('btnUseMacro').addEventListener('click', () => Events.setMode(MODE_MACRO));
  document.getElementById('btnUseSinMacro').addEventListener('click', () => Events.setMode(MODE_SIN_MACRO));

  document.getElementById('btnGoTable').addEventListener('click', () => goStep('fix'));

  // ── Tabla de fuentes (Preparación): «Cargar archivo» por fila (con aviso si ya hay correcciones)
  // y «Reiniciar fuentes». Ver features/sources/source-table.js.
  SourceTable.wire();
  document.getElementById('btnSrcReset').addEventListener('click', async () => {
    const ok = await ConfirmDialog.confirm({
      title: '¿Reiniciar las fuentes?', body: 'Se borrará todo lo cargado en esta sesión.',
      confirmLabel: 'Reiniciar todo', danger: true
    });
    if (!ok) return;
    DespachoPanel.reset();
    UI.resetAll();
  });

  // NUEVO (ago-2026 — validación Excel vs PDF): simple toggle de
  // visibilidad del detalle de diferencias — la tarjeta en sí ya se
  // actualiza sola desde Events.triggerMerge(), este listener no llama
  // a Events en absoluto.
  document.getElementById('btnScToggle')?.addEventListener('click', () => UI.toggleSourceCheckDetail());

  // NUEVO (dic-2026 — entregas solo en PDF): una casilla por entrega, un solo
  // listener por delegación (el detalle se vuelve a pintar tras cada merge).
  document.getElementById('scDetail')?.addEventListener('change', e => {
    const box = e.target.closest?.('input[data-pdf-only]');
    if (box) Events.setPdfOnlyIncluded(box.dataset.pdfOnly, box.checked);
  });

  document.getElementById('btnExport').addEventListener('click', () => Events.handleExport());

  document.getElementById('btnTheme').addEventListener('click', () =>
    ThemeEngine.setMode(State.theme === 'dark' ? 'light' : 'dark'));

  // Modo (Automático/Claro/Oscuro) — fija sd_theme_mode, nunca toca
  // data-theme directamente (eso lo resuelve ThemeEngine → UI.applyTheme).
  document.querySelectorAll('#cfgModeOpts .theme-opt[data-mode]').forEach(el => {
    el.addEventListener('click', () => ThemeEngine.setMode(el.dataset.mode));
  });
  // Intensidad (Sutil/Intenso) — el grupo "Tema" (#cfgThemeOpts) se
  // genera Y se cablea solo, dentro de ThemeEngine.init() (ver
  // theme-engine.js — renderThemeOptionsGrid()), porque su contenido es
  // dinámico (uno por entrada de theme-registry.js).
  document.querySelectorAll('#cfgIntensityOpts .theme-opt[data-intensity]').forEach(el => {
    el.addEventListener('click', () => ThemeEngine.setIntensity(el.dataset.intensity));
  });

  // Menú del usuario (el nombre, arriba a la derecha): cuenta y apariencia, configuración,
  // cambiar de usuario y CERRAR SESIÓN (features/account/).
  const openAccount = () => {
    UI.openModal();
    ThemeEngine.syncControls(); // refleja Tema/Modo/Intensidad por si nada los recalculó desde el último cambio
  };
  UserMenu.wire({
    account: openAccount,
    config: () => goStep('config'),
    switchUser: () => signOut({ switchUser: true }),
    logout: () => signOut(),
  });
  // Centro de configuración: botón de la barra y cualquier enlace con data-open-screen.
  ConfigScreen.wire({ goTo: goStep, openAppearance: openAccount });
  document.getElementById('btnConfig').addEventListener('click', () => goStep('config'));
  document.getElementById('tbDay').addEventListener('click', () => {
    goStep('prep');
    document.getElementById('bridgeDate').focus();
  });
  document.addEventListener('click', event => {
    const link = event.target.closest('[data-open-screen]');
    if (link) goStep(link.dataset.openScreen);
  });

  // ── Configuración — Mi cuenta (reemplaza el guardado de nombre libre) ──
  document.getElementById('nameModalBtn').addEventListener('click', async () => {
    const displayName     = document.getElementById('cfgDisplayName').value.trim();
    const captureName     = document.getElementById('cfgCaptureName').value.trim();
    const currentPassword = document.getElementById('cfgCurrentPassword').value;
    const newPassword     = document.getElementById('cfgNewPassword').value;
    const statusEl = document.getElementById('cfgStatus');

    if (!displayName || !captureName) {
      statusEl.textContent = 'Completa nombre y nombre en CAPTURA.'; statusEl.style.color = 'var(--red)'; return;
    }
    if (!currentPassword) {
      statusEl.textContent = 'Ingresa tu contraseña actual para guardar cambios.'; statusEl.style.color = 'var(--red)'; return;
    }
    statusEl.textContent = 'Guardando…'; statusEl.style.color = '';

    const profResult = await Auth.updateProfile(currentPassword, displayName, captureName);
    if (!profResult.ok) {
      statusEl.textContent = profResult.error === 'invalid_password' ? 'Contraseña actual incorrecta.' : 'No se pudo guardar.';
      statusEl.style.color = 'var(--red)';
      return;
    }
    if (newPassword) {
      const pwResult = await Auth.changePassword(currentPassword, newPassword);
      if (!pwResult.ok) {
        statusEl.textContent = 'Nombre guardado, pero no se pudo cambiar la contraseña.'; statusEl.style.color = 'var(--amber-ink)'; return;
      }
    }
    UI.setUser(State.currentUser);
    statusEl.textContent = '✓ Cambios guardados'; statusEl.style.color = 'var(--green)';
    document.getElementById('cfgCurrentPassword').value = '';
    document.getElementById('cfgNewPassword').value     = '';
  });

  // ── NUEVO (ago-2026 — cerrar el modal de configuración de usuario) ──
  // UI.closeModal() ya existía pero no tenía ningún disparador en el
  // DOM. Mismo patrón que #historyModalOverlay/#warnModalOverlay/
  // #routePickerOverlay: botón "×", botón "Cancelar" y click en el
  // overlay fuera de .modal-box — ninguno guarda cambios.
  document.getElementById('btnCfgClose')?.addEventListener('click', () => UI.closeModal());
  document.getElementById('btnCfgCancel')?.addEventListener('click', () => UI.closeModal());
  document.getElementById('nameModal').addEventListener('click', e => {
    if (e.target === document.getElementById('nameModal')) UI.closeModal();
  });

  document.getElementById('tableSearch').addEventListener('input', e => UI.setTableSearch(e.target.value));
  document.getElementById('filterChips').addEventListener('click', e => {
    const btn = e.target.closest('.fchip');
    if (!btn) return;
    UI.setTableFilter(btn.dataset.filter);
  });

  document.getElementById('mainTbody').addEventListener('click', e => {
    const btn = e.target.closest('.row-edit-btn');
    if (!btn) return;
    EditSystem.locateAndEdit(btn.dataset.editRuta, '', JSON.stringify([btn.dataset.editRowid]));
  });

  const btnGoFix = document.getElementById('btnGoFix');
  if (btnGoFix) btnGoFix.addEventListener('click', () => goStep('fix'));

  // ── Correcciones sin mouse (oct-2026) ──
  // Al guardar, el foco pasa a la tarjeta que queda en el mismo lugar, así
  // la siguiente corrección es escribir + Enter sin tocar el mouse.
  const focusFixCardAt = (listId, position) => {
    const cards = document.querySelectorAll(`#${listId} .fix-card`);
    const target = cards[Math.min(position, cards.length - 1)];
    const control = target?.querySelector('.fix-input, button');
    (control || document.getElementById('btnFixContinue'))?.focus();
  };
  /** Anima, guarda y enfoca la siguiente de la misma lista. `commit` devuelve true si cambió algo. */
  const saveFixCard = (card, btn, commit) => {
    const list = card.parentElement;
    const position = [...list.children].indexOf(card);
    Motion.runSaveSequence(card, btn, () => {
      // Sin cambio real no se revalida y la tarjeta quedaba colapsada (invisible) con la incidencia viva.
      if (!commit()) UI.renderFixList();
      focusFixCardAt(list.id, Math.max(position, 0));
    });
  };

  const handleFixCardClick = async e => {
    // ID de retorno duplicado (features/validation/retorno-dup.js, ui/retorno-dup-ui.js)
    const pickBtn = e.target.closest('.fix-retorno-pick');
    if (pickBtn) {
      const keep   = pickBtn.dataset.retornoKeep;
      const ids    = JSON.parse(pickBtn.dataset.retornoIds || '[]');
      const rowIds = JSON.parse(pickBtn.dataset.fixRowids || '[]');
      const drop   = ids.filter(id => id !== keep).join(', ');
      const ok = await ConfirmDialog.confirm({
        title: `¿El ID ${keep} es el retorno de esta ruta?`,
        body: `Se quedará ${keep} en todas sus entregas. Después solicita en WTMS la cancelación de ${drop}: queda como recordatorio en Correcciones.`,
        confirmLabel: `Quedarme con ${keep}`
      });
      if (!ok) return;
      saveFixCard(pickBtn.closest('.fix-card'), pickBtn, () => EditSystem.quickFixMulti(rowIds, chooseRetornoFields(keep, ids)));
      return;
    }
    const cancelDoneBtn = e.target.closest('.fix-retorno-done');
    if (cancelDoneBtn) {
      EditSystem.clearField(JSON.parse(cancelDoneBtn.dataset.fixRowids || '[]'), CANCEL_FIELD);
      return;
    }
    const confirmBtn = e.target.closest('.fix-confirm-btn');
    if (confirmBtn) {
      const ruta  = confirmBtn.dataset.confirmRuta;
      const dette = confirmBtn.dataset.confirmDette;
      const ok = await ConfirmDialog.confirm({
        title: `¿Confirmas que la entrega ${dette || '—'} de la ruta ${ruta} NO se realizará?`,
        body: 'Se eliminará por completo del archivo final y del historial de Supabase — esta acción no se puede deshacer una vez exportado el día.',
        confirmLabel: 'Confirmar y eliminar', danger: true
      });
      if (!ok) return;
      Events.confirmExcludedDette(ruta, dette);
      return;
    }
    const addMarchBtn = e.target.closest('[data-fix-role="add-marchamo"]');
    if (addMarchBtn) {
      const card     = addMarchBtn.closest('.fix-card-marchamo');
      const rowsWrap = card.querySelector('[data-fix-role="rows"]');
      const slots    = JSON.parse(card.dataset.fixSlots || '[]');
      const current  = rowsWrap.querySelectorAll('.fix-marchamo-row').length;
      if (current >= slots.length) return;
      const nextSlot = slots[current];
      const row = document.createElement('div');
      row.className = 'fix-marchamo-row';
      row.dataset.slot = nextSlot;
      row.innerHTML =
        `<input class="fix-input fix-marchamo-input" data-field="${nextSlot}" placeholder="Número de marchamo…">` +
        `<button type="button" class="fix-marchamo-remove" data-fix-role="remove-marchamo">✕</button>`;
      rowsWrap.appendChild(row);
      row.querySelector('input').focus();
      if (current + 1 >= slots.length) addMarchBtn.disabled = true;
      return;
    }
    const removeMarchBtn = e.target.closest('[data-fix-role="remove-marchamo"]');
    if (removeMarchBtn) {
      const card = removeMarchBtn.closest('.fix-card-marchamo');
      removeMarchBtn.closest('.fix-marchamo-row').remove();
      const addBtn = card.querySelector('[data-fix-role="add-marchamo"]');
      if (addBtn) addBtn.disabled = false;
      return;
    }
    const saveMarchBtn = e.target.closest('[data-fix-role="save-marchamo"]');
    if (saveMarchBtn) {
      const card   = saveMarchBtn.closest('.fix-card-marchamo');
      const inputs = card.querySelectorAll('.fix-marchamo-input');
      const fields = {};
      inputs.forEach(inp => { const val = inp.value.trim(); if (val) fields[inp.dataset.field] = val; });
      if (!Object.keys(fields).length) {
        const first = card.querySelector('.fix-marchamo-input');
        if (first) { first.focus(); first.classList.add('fix-input-error'); Motion.shake(card); }
        return;
      }
      const rowIds = JSON.parse(card.dataset.fixRowids || '[]');
      saveFixCard(card, saveMarchBtn, () => EditSystem.quickFixMulti(rowIds, fields));
      return;
    }
    const saveBtn = e.target.closest('.fix-save');
    if (saveBtn) {
      const card  = saveBtn.closest('.fix-card');
      const input = card.querySelector('.fix-input');
      if (!input.value.trim()) { input.focus(); input.classList.add('fix-input-error'); Motion.shake(card); return; }
      const rowIds = JSON.parse(saveBtn.dataset.fixRowids || '[]');
      const fixKey = saveBtn.dataset.fixKey;
      const fixVal = input.value;
      saveFixCard(card, saveBtn, () => EditSystem.quickFix(rowIds, fixKey, fixVal));
      return;
    }
    const reviewBtn = e.target.closest('.fix-review-btn');
    if (reviewBtn) {
      EditSystem.locateAndEdit(reviewBtn.dataset.locateRuta, reviewBtn.dataset.locateField, reviewBtn.dataset.locateIds || '[]');
    }
  };
  document.getElementById('fixList').addEventListener('click', handleFixCardClick);
  document.getElementById('fixInfoList').addEventListener('click', handleFixCardClick);

  // Enter en cualquier campo de una tarjeta = su botón Guardar (el mismo
  // camino que el clic: validación, animación y foco a la siguiente).
  const saveFixCardOnEnter = e => {
    if (e.key !== 'Enter' || e.isComposing || !e.target.matches('.fix-input')) return;
    const saveBtn = e.target.closest('.fix-card')?.querySelector('.fix-save, [data-fix-role="save-marchamo"]');
    if (!saveBtn) return;
    e.preventDefault();
    saveBtn.click();
  };
  document.getElementById('fixList').addEventListener('keydown', saveFixCardOnEnter);
  document.getElementById('fixInfoList').addEventListener('keydown', saveFixCardOnEnter);

  // Deshacer un guardado desde "Cambios guardados" (ui/fix-changes.js).
  document.getElementById('fixChangesList').addEventListener('click', e => {
    const undoBtn = e.target.closest('[data-undo-action]');
    if (!undoBtn) return;
    const done = EditSystem.undoAction(undoBtn.dataset.undoAction);
    Motion.toast(done ? 'Se deshizo el cambio; la incidencia vuelve a la lista si sigue aplicando.' : 'Ese cambio ya no se puede deshacer.', done ? 'ok' : 'warn');
  });

  const btnGoQuality = document.getElementById('btnGoQuality');
  // (nov-2026) Calidad vive ahora en el paso Exportación — ver index.html.
  if (btnGoQuality) btnGoQuality.addEventListener('click', () => goStep('export'));
  document.getElementById('btnGoQualityHeader')?.addEventListener('click', () => goStep('export'));
  document.getElementById('btnFixContinue')?.addEventListener('click', () => goStep('export'));

  document.getElementById('btnCelebrateClose')?.addEventListener('click', () => {
    UI.hideCelebrate();
    goStep('prep');
  });

    document.getElementById('adminNav').addEventListener('click', e => {
    const gotoBtn = e.target.closest('[data-admin-goto]');
    if (gotoBtn) { goStep(gotoBtn.dataset.adminGoto); return; }
    const btn = e.target.closest('[data-admin]');   // «Mi cuenta y apariencia» abre su modal (config-screen.js), no un panel
    if (btn) showConfigPanel(btn.dataset.admin);
  });
  document.getElementById('mcVentanaFile').addEventListener('change', function() {
    Events.importMasterCatalog('ventanaRecibo', this.files[0]); this.value = '';
  });
  document.getElementById('mcPoolFile').addEventListener('change', function() {
    Events.importMasterCatalog('poolReal', this.files[0]); this.value = '';
  });

  wireCatalogAdmin('ventanaRecibo', 'mcVentanaAdmin');
  wireCatalogAdmin('poolReal', 'mcPoolAdmin');

  document.getElementById('btnCatAdd').addEventListener('click',     () => Events.addCatalogEntry());
  document.getElementById('catLicInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') Events.addCatalogEntry();
  });
  document.getElementById('catImportFile').addEventListener('change', function() {
    Events.importCatalog(this.files[0]); this.value = '';
  });
  document.getElementById('catTbody').addEventListener('click', e => {
    const btn = e.target.closest('.btn-del');
    if (!btn) return;
    Events.delOp(btn.dataset.delOp);
  });

  // ── Administración — Usuarios (NUEVO) ──
  document.getElementById('btnUserAdd').addEventListener('click', async () => {
    const username    = document.getElementById('userUsernameInput').value.trim();
    const password    = document.getElementById('userPasswordInput').value;
    const displayName = document.getElementById('userDisplayInput').value.trim();
    const captureName = document.getElementById('userCaptureInput').value.trim();
    if (!username || !password || !displayName || !captureName) {
      UI.setUsersStatus('Completa todos los campos.', 'err'); return;
    }
    if (!(await ensureAdminSession())) return;
    UI.setUsersStatus('Creando…', 'ok');
    const result = await Auth.adminCreateUser(username, password, displayName, captureName);
    if (!result.ok) {
      UI.setUsersStatus(result.error === 'duplicate_username' ? 'Ese usuario ya existe.' : 'Error al crear usuario', 'err');
      return;
    }
    ['userUsernameInput','userPasswordInput','userDisplayInput','userCaptureInput'].forEach(id => document.getElementById(id).value = '');
    UI.setUsersStatus('✓ Usuario creado', 'ok');
    await refreshUsersAdmin();
  });
  document.getElementById('usersTbody').addEventListener('click', async e => {
    const toggleBtn = e.target.closest('[data-user-toggle]');
    if (toggleBtn) {
      if (!(await ensureAdminSession())) return;
      const active = toggleBtn.dataset.userToggle === 'activate';
      await Auth.adminSetActive(toggleBtn.dataset.userId, active);
      await refreshUsersAdmin();
      return;
    }
    const resetBtn = e.target.closest('[data-user-reset]');
    if (resetBtn) {
      if (!(await ensureAdminSession())) return;
      const newPass = await ConfirmDialog.prompt({
        title: 'Restablecer contraseña', body: 'Nueva contraseña temporal para este usuario:',
        placeholder: 'Nueva contraseña', confirmLabel: 'Guardar'
      });
      if (!newPass) return;
      await Auth.adminResetPassword(resetBtn.dataset.userId, newPass);
      UI.setUsersStatus('Contraseña restablecida', 'ok');
    }
  });

  // ── Centro de Mantenimiento — resolver + captura rápida (sep-2026) ──
  // Ver nota de cabecera "CAMBIO (sep-2026 — captura rápida...)".
  const mcTbody = document.getElementById('mcOpenTbody');

  /** Junta { columna: texto } de los inputs de captura de UNA incidencia. */
  const collectFixValues = id => {
    const values = {};
    mcTbody.querySelectorAll(`[data-mc-fix-input="${CSS.escape(id)}"]`).forEach(inp => {
      values[inp.dataset.mcCol] = inp.value;
    });
    return values;
  };
  const hasAnyValue = values => Object.values(values).some(v => String(v).trim());

  mcTbody.addEventListener('click', async e => {
    const fixBtn = e.target.closest('[data-mc-fix-save]');
    if (fixBtn) {
      const id     = fixBtn.dataset.mcFixSave;
      const values = collectFixValues(id);
      if (!hasAnyValue(values)) {
        mcTbody.querySelector(`[data-mc-fix-input="${CSS.escape(id)}"]`)?.focus();
        return;
      }
      Events.saveMaintenanceFix(id, values);
      return;
    }
    const btn = e.target.closest('[data-mc-resolve]');
    if (!btn) return;
    const ok = await ConfirmDialog.confirm({
      title: '¿Marcar esta incidencia como resuelta?', body: 'Esta acción no se puede deshacer manualmente.',
      confirmLabel: 'Marcar resuelta', danger: false
    });
    if (!ok) return;
    Events.resolveIncident(btn.dataset.mcResolve);
  });
  mcTbody.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const inp = e.target.closest('[data-mc-fix-input]');
    if (!inp) return;
    const id     = inp.dataset.mcFixInput;
    const values = collectFixValues(id);
    if (hasAnyValue(values)) Events.saveMaintenanceFix(id, values);
  });
  document.getElementById('btnMcSaveAll')?.addEventListener('click', () => {
    const ids = [...new Set([...mcTbody.querySelectorAll('[data-mc-fix-input]')].map(inp => inp.dataset.mcFixInput))];
    const entries = ids
      .map(id => ({ id, values: collectFixValues(id) }))
      .filter(en => hasAnyValue(en.values));
    Events.saveAllMaintenanceFixes(entries);
  });
  document.getElementById('btnMcToggleResolved').addEventListener('click', () => Events.toggleResolvedIncidents());

  // ── Variantes de Cita (Fase 1, oct-2026) ──
  // Vista previa en vivo — se recalcula con cualquier cambio del
  // formulario, usando sampleCitaText() (features/citas/cita-pattern-
  // registry.js) para que el operador vea el formato resultante SIN
  // leer ni escribir una regex.
  const citaForm    = document.getElementById('citaPatternForm');
  const citaPreview = document.getElementById('citaPatternPreview');
  const citaHasTime = document.getElementById('citaPatternHasTime');
  const citaTimeWrap = document.getElementById('citaPatternTimeSepWrap');

  const updateCitaPreview = () => {
    if (!citaForm || !citaPreview) return;
    const fd = new FormData(citaForm);
    citaPreview.textContent = sampleCitaText({
      date_order: fd.get('date_order'),
      date_sep: fd.get('date_sep'),
      year_digits: fd.get('year_digits'),
      allow_single_digit: fd.get('allow_single_digit') === 'on',
      has_time: fd.get('has_time') === 'on',
      time_sep: fd.get('time_sep'),
    });
  };
  if (citaForm) {
    citaForm.addEventListener('input', updateCitaPreview);
    citaForm.addEventListener('change', updateCitaPreview);
    updateCitaPreview();
  }
  if (citaHasTime && citaTimeWrap) {
    citaHasTime.addEventListener('change', () => {
      citaTimeWrap.style.display = citaHasTime.checked ? '' : 'none';
    });
  }
  if (citaForm) {
    citaForm.addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(citaForm);
      Events.addCitaPattern({
        label: fd.get('label'),
        date_order: fd.get('date_order'),
        date_sep: fd.get('date_sep'),
        year_digits: fd.get('year_digits'),
        allow_single_digit: fd.get('allow_single_digit') === 'on',
        has_time: fd.get('has_time') === 'on',
        time_sep: fd.get('time_sep'),
        example_text: fd.get('example_text'),
      });
      citaForm.reset();
      if (citaTimeWrap) citaTimeWrap.style.display = 'none';
      updateCitaPreview();
    });
  }
  document.getElementById('citaPatternTbody')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-cita-pattern-delete]');
    if (!btn) return;
    Events.deleteCitaPattern(btn.dataset.citaPatternDelete);
  });

  document.getElementById('btnCacheHistClear').addEventListener('click', async () => {
    const ok = await ConfirmDialog.confirm({
      title: '¿Eliminar todo el caché histórico de facturas?', body: 'Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar todo', danger: true
    });
    if (!ok) return;
    await FactCache.clear();
    await FactCache.clearLog();
    UI.renderCacheHistory();
  });

  document.getElementById('wmReview').addEventListener('click', () => WarnModal.review());
  document.getElementById('wmExport').addEventListener('click', () => WarnModal.exportAnyway());
  document.getElementById('warnModalOverlay').addEventListener('click', e => {
    if (e.target === document.getElementById('warnModalOverlay')) WarnModal.close();
  });

  document.getElementById('rpOptions').addEventListener('click', e => {
    const opt = e.target.closest('.route-picker-opt');
    if (!opt) return;
    RoutePicker._pick(opt.dataset.rowid);
  });
  document.getElementById('rpCancel').addEventListener('click', () => RoutePicker.close());
  document.getElementById('routePickerOverlay').addEventListener('click', e => {
    if (e.target === document.getElementById('routePickerOverlay')) RoutePicker.close();
  });

  document.getElementById('btnEditSave').addEventListener('click',   () => EditSystem.saveAndRevalidate());
  document.getElementById('btnEditCancel').addEventListener('click', () => EditSystem.close());
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { EditSystem.close(); WarnModal.close(); RoutePicker.close(); UI.closeModal(); }
  });

  document.getElementById('btnHistoryOpen').addEventListener('click', () => Events.openHistory());
  document.getElementById('btnHistoryClose').addEventListener('click', () =>
    document.getElementById('historyModalOverlay').classList.add('hidden'));
  document.getElementById('historyModalOverlay').addEventListener('click', e => {
    if (e.target === document.getElementById('historyModalOverlay')) document.getElementById('historyModalOverlay').classList.add('hidden');
  });
  document.getElementById('historyList').addEventListener('click', e => {
    const item = e.target.closest('[data-session-id]');
    if (!item) return;
    Events.selectHistorySession(item.dataset.sessionId);
  });
  document.getElementById('btnHistoryBack').addEventListener('click', () => {
    document.getElementById('historyListView').style.display = '';
    document.getElementById('historyPreviewView').style.display = 'none';
  });
  document.getElementById('btnHistoryRedownload').addEventListener('click', () => Events.redownloadHistorySession());

  document.getElementById('btnHistoryReopen')?.addEventListener('click', async () => {
    if (!Events._currentHistorySession) return;
    await Events.reopenSession(Events._currentHistorySession.id);
    document.getElementById('historyModalOverlay').classList.add('hidden');
    goStep('fix');
  });

  document.getElementById('btnTodayPreview').addEventListener('click', () => Events.previewTodaySession());
  document.getElementById('btnTodayRedownload').addEventListener('click', () => Events.redownloadToday());

  UI.setActionsEnabled(false);
  UI.resetFixPeak();
  UI.resetQualityBaseline();
  UI.renderSourceSummary();
  UI.renderTable();
  UI.renderFixList();
  UI.renderQualityScreen();
  UI.renderExportScreen();
  UI.updateHealthRail();
  UI.applyMode();

  UI.setCatStatus('Cargando catálogo…', 'ok');
  const catResult = await initCatalog();
  UI.renderCatalog();
  UI.setCatStatus(catResult.msg, catResult.ok ? 'ok' : 'err');

  await CatalogStore.loadAll();
  await CitaPatternStore.loadAll();
  UI.renderCatalogMasterStatus('ventanaRecibo');
  UI.renderCatalogMasterStatus('poolReal');
  UI.renderCatalogAdmin('ventanaRecibo');
  UI.renderCatalogAdmin('poolReal');

  const todaySession = await DispatchHistory.getTodaySession();
  State.todaySession = todaySession;
  UI.renderTodayBanner(todaySession);
  UI.applyMode();

  // El caché de facturas tiene que estar en memoria antes de recuperar el
  // Autosave, para que el cruce que dispara la recuperación ya lo use.
  await factCacheReady;

  // NUEVO — recuperación de Autosave (ver features/autosave.js). Va al
  // final de continueInit(), con todo ya pintado/cableado, para que
  // Events.restoreAutosave() encuentre la UI lista para re-renderizar
  // encima. Si el usuario descarta, se limpia el snapshot de una vez
  // (evita volver a preguntar en el próximo refresh de esta misma sesión
  // ya descartada).
  const snapshot = Autosave.peek();
  if (snapshot) {
    const mins = Math.max(1, Math.round((Date.now() - snapshot.savedAt) / 60000));
    const recover = await ConfirmDialog.confirm({
      title: 'Se encontró una sesión sin guardar',
      body: `Hay ${snapshot.rowCount} fila(s) y ${snapshot.editCount} corrección(es) manual(es) ` +
            `de hace ${mins} minuto(s)${snapshot.savedBy ? ` (usuario: ${snapshot.savedBy})` : ''}, ` +
            `sin exportar. ¿Deseas recuperarla y continuar donde te quedaste?`,
      confirmLabel: 'Recuperar', cancelLabel: 'Descartar'
    });
    if (recover) Events.restoreAutosave();
    else Autosave.clear();
  }

  // First-run/nameModal de nombre libre — RETIRADO. La identidad ahora
  // se resuelve por completo en el flujo de auth, antes de llegar aquí.
}

/**
 * Guard de "step-up auth" para el panel de Usuarios: si ya hay un
 * token de admin vigente en esta pestaña (Auth.hasAdminSession()) no
 * hace nada; si no, pide la propia contraseña del usuario logueado y
 * la cambia por un token via Auth.adminLogin(). Ver docs/fix_admin_session_tokens.sql
 * y la nota de cabecera de features/auth.js para el porque de este paso.
 * @returns {Promise<boolean>} true si queda una sesion de admin vigente.
 */
async function ensureAdminSession() {
  if (Auth.hasAdminSession()) return true;
  const password = await ConfirmDialog.prompt({
    title: 'Confirma tu contraseña',
    body: 'Para administrar usuarios necesitamos reconfirmar tu identidad.',
    placeholder: 'Tu contraseña', confirmLabel: 'Continuar', inputType: 'password'
  });
  if (!password) return false;
  const result = await Auth.adminLogin(password);
  if (!result.ok) {
    UI.setUsersStatus(
      result.error === 'not_admin' ? 'Tu usuario no tiene permisos de administrador.' : 'Contraseña incorrecta.',
      'err'
    );
    return false;
  }
  return true;
}

async function refreshUsersAdmin() {
  if (!(await ensureAdminSession())) { UI.renderUsersAdmin([]); return; }
  const users = await Auth.adminListUsers();
  UI.renderUsersAdmin(users);
}
