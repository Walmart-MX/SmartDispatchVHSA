/**
 * sw.js — Service Worker de SmartDispatch (CeDis VHSA)
 *
 * Estrategia (deliberadamente simple, sin build step, consistente con
 * el resto del proyecto):
 *
 *  1) SHELL_ASSETS: un puñado de archivos fijos (entrada de la app,
 *     manifest, iconos, librerías vendorizadas) se precachean en
 *     `install`. Es la lista mínima para que la app arranque offline.
 *
 *  2) Todo lo demás del mismo origen (src/**, estilos, etc.) va RED PRIMERO
 *     revalidando siempre con el servidor (cache:'no-cache' = petición
 *     condicional, 304 si no cambió) y se guarda lo último que llegó; solo
 *     si NO hay red se sirve lo guardado (offline). Antes era
 *     stale-while-revalidate sobre la cache HTTP: GitHub Pages usa
 *     max-age=600 y, tras publicar, la PWA mezclaba archivos nuevos con
 *     viejos hasta 10 min. Si mañana se agrega un archivo nuevo en src/,
 *     NO hay que tocar este service worker — se auto-registra solo.
 *
 *  3) Llamadas a Supabase (otro origen) NUNCA se tocan — pasan directo
 *     a la red. Los datos de despacho son en vivo, cachearlos sería
 *     mostrar información vieja a quien la necesita fresca.
 *
 * Para forzar que los clientes recojan una versión nueva del shell,
 * subí el número en CACHE_VERSION — los caches viejos se borran solos
 * en `activate`.
 */

const CACHE_VERSION = 'v41'; // dic-2026 (v41: CARPETAS RECORDADAS MAS DURADERAS Y DIAGNOSTICAS -- folder-store.js#requestPersistence pide navigator.storage.persist() (Edge ya no desaloja las carpetas guardadas cuando falta espacio) tras guardar una carpeta y al leer carpetas recordadas; el detalle tecnico (origen desde el que se abrio la app, almacenamiento persistente si/no, Edge, bases, espacio) ahora tambien sale cuando faltan carpetas por elegir, no solo cuando IndexedDB falla (el boton Reparar sigue SOLO con la memoria caida). folder-store.js y folder-panel.js deben llegar juntos. Vigila tools/e2e_folders.py y tools/e2e_config_resilience.py. v40: LOGIN LEGIBLE Y DE LA APP -- en tema claro el texto de Usuario/Contrasena se tecleaba blanco sobre blanco (los alias --surface2/--text3... se resolvian en <html>, claros, mientras el overlay redefinia --text claro); ahora #authOverlay lleva data-theme="dark" (paleta navy de la app, siempre oscuro), boton Ingresar azul marino con anillo de contraste, caret/autofill oscuros y contornos >= 3:1. index.html y theme-engine.css deben llegar juntos. Vigila tools/e2e_theme_engine.py. v39: REPORTE DE FACTURACION en espanol (DETALLE FACTURA, '#CD:' en vez de 'DC#:') ya se detecta; v38: ENCABEZADO PARTIDO -- una ruta cuyo ID y cuya cortina/seteo vienen en dos filas distintas (caso 6407 del 10-12) se pegaba a la ruta anterior y sus entregas salian 'solo en PDF'; ahora ruteo-status.js la lee como una ruta, y 'Incluir' (pdf-only.js) hereda los datos de ruta del ruteo. v37: REDISENO -- (1) carpetas muy visibles: banner grande de Falta configurar en Preparacion (como el Centro de control CCP) que baja a un renglon verde con todo listo; (2) Status sin el resumen de columnas/vista previa; (3) WTMS y Facturacion con etiqueta A mano y textos al dia; (4) Administracion se fusiona en Configuracion (menu lateral por grupos, sin btnAdmin); (5) [hidden] siempre oculta (Reparar y reintentar fantasma). v36: v36: RUTA SIN CAJAS -- una ruta del ruteo con tiendas (DETTE) pero sin CAJAS ya no sale como "Encontradas solo en PDF": la Validacion de fuentes la muestra aparte como "En el ruteo pero sin CAJAS" y el resumen nombra la ruta (caso real 5405 del 09-12; ruteo-status.js devuelve sinCajas, State.xlsSinCajas, source-check.js, ui/source-check-detail.js). No cambia que entra al despacho. v35: PULIDO VISUAL -- (1) barra superior adaptable (container queries: entre ~900 y ~1300 px se desbordaba y el menu de usuario quedaba fuera) y, en la app instalada con los botones de ventana encima (window-controls-overlay), hace de BARRA DE TITULO: deja libre la zona de los botones y todo su fondo arrastra la ventana (core/topbar-frame.js + app-region en shell.css); (2) barra de progreso de «Buscar y cargar» como UN lote de 0 a 100 %, pegada bajo la barra superior y con «Listo» al final (ui/progress.js); (3) las fuentes ya cargadas se CONTRAEN a un renglon con «Ver detalle» (sources.css + source-table.js); (4) iconos SVG en la barra (sin emojis) y chip «Completo» con una sola senal. v34: FACTURACION POR CARPETA APAGADA + TOPE DE ELEMENTOS -- en una PC se congelaba Edge (IndexedDB sin contestar, selector de carpetas rechazado, «Reparar» sin respuesta): recorrer con dir.values() una carpeta de facturacion apuntando a EMAIL_PROD (~218 mil archivos) es una llamada al navegador POR ENTRADA y se repetia en cada pintura de Configuracion y en cada «Buscar y cargar». FACTURACION_BY_FOLDER=false (folder-finder.js): ninguna pantalla la muestra y nada la lee aunque haya una carpeta guardada de antes; el reporte se carga con «Cargar archivo»/arrastrando a su fila y por el Bridge (PowerShell, no toca el navegador). Ademas TODO recorrido de carpeta tiene tope de 3000 elementos y explica «no es la correcta». Para reencenderla: poner el interruptor en true (e2e_folders.py ya prueba ese camino). index.html, folder-finder.js y bridge-panel.js deben llegar juntos. v33: LA MEMORIA DE CARPETAS (IndexedDB) SE ATORABA EN UNA PC EXTERNA -- Configuracion mostraba «No pude leer las carpetas guardadas» y desaparecian las filas «Elegir carpeta». Ahora las filas SIEMPRE se pintan (leer IndexedDB ya no bloquea: aviso «Leyendo…» a los 1.5 s, tope de 10 s por etapa y por carpeta), una carpeta que no se puede recordar se usa igual mientras la app este abierta, hay boton «Reparar y reintentar» (borra la base sd_folders) y un detalle tecnico en pantalla (Edge, bases, espacio) porque no se puede abrir DevTools en esa PC. folder-store.js usa UNA conexion compartida. index.html, folder-panel.js, folder-store.js y utils/timeout.js deben llegar juntos. v32: ARCHIVOS MEZCLADOS TRAS PUBLICAR -- la PWA usaba stale-while-revalidate sobre la cache HTTP normal: GitHub Pages sirve con max-age=600, asi que tras publicar el primer arranque mezclaba archivos nuevos con viejos (index.html nuevo + bridge-panel.js viejo: Configuracion se quedaba en «Revisando tus carpetas…» para siempre). Ahora el SW va RED PRIMERO con cache:'no-cache' (peticion condicional: 304 si no cambio) y solo sirve lo guardado si no hay red; el precache usa cache:'reload'. Ademas folder-panel.js ya no se queda mudo (tope de 5 s al leer IndexedDB, errores visibles, aviso si no se puede guardar una carpeta) e index.html avisa si el JS de Configuracion no corrio en 8 s. index.html, sw.js y folder-panel.js deben llegar juntos. Vigila tools/e2e_config_resilience.py. v31: REDISENO WALMART + CENTRO DE CONFIGURACION -- paleta Walmart fija (navy #001E60, spark #FFC220, azul #0053E2; los meses solo aportan EFECTOS: luces, particulas, ornamentos; modo oscuro navy); barra con pastilla del dia operativo (features/work-day.js), boton Configuracion y menu del usuario con CERRAR SESION y Cambiar de usuario (features/account/user-menu.js y sign-out.js); pantalla nueva Centro de configuracion (features/config/) con carpetas, mes/semana en uso y archivo EN USO de cada fuente (features/folders/folder-usage.js; folder-panel.js ya no pinta en Preparacion); Preparacion pasa de tarjetas de arrastre a una TABLA de estado de fuentes con 'Cargar archivo' por fila, arrastre sobre la fila y chips de conciliacion Ruteo/PDFs (features/sources/); se retira el modo 'Reemplazar fuentes' y #btnPrepReset; la barra pasa a dos filas en pantallas angostas. index.html, core/app.js, ui/ui.js, folder-panel.js, bridge-panel.js y las hojas ui/shell.css, features/sources/sources.css y features/config/config.css deben llegar JUNTOS (app.js busca #btnConfig/#userMenu/#btnSrcReset y bridge-panel.js #btnBridgeLoad). Vigila tools/e2e_redesign.py, e2e_folders.py, e2e_bridge.py y e2e_theme_engine.py. v30: BUSQUEDA DE FACTURACION RAPIDA -- listar EMAIL_PROD (220 mil archivos en red) tardaba 57-70 s con EnumerateFiles/scandir y el copiador lo hacia UNA VEZ POR DIA (5 dias = ~5 min); ahora bridge/sd-facturacion.ps1 lo lista con FindFirstFileEx+LARGE_FETCH en codigo compilado (~6 s), UNA sola vez para todos los dias, y mira primero los archivos de 1-10 MB (1 cabecera por dia en vez de 17-34). "Copiar ahora" (folders/copy-now.js) abre el protocolo SINCRONO en el clic y luego espera a ultima-copia.log para mostrar el resultado por dia. index.html, folder-panel.js y copy-now.js deben llegar juntos; bridge/ se reparte con sd-facturacion.ps1 y Copiar-Facturacion.ps1 nuevos. Vigila tools/test_facturacion_copy.py y tools/e2e_folders.py. v29: PERMISOS Y SELECTOR DE CARPETAS -- ensureRead devuelve 'granted'|'prompt'|'denied'; provider() lanza TODAS las preguntas de permiso a la vez (antes una tras otra: Edge solo deja preguntar con un clic reciente y las demas carpetas quedaban 'sin permiso' SIN preguntar); cada fila de Mis carpetas muestra su estado y boton "Dar permiso"; el selector rechazado (SecurityError por politica/carpeta del sistema) ahora explica por que en vez de fallar mudo; la tarjeta dice "Casi listo: falta permitir N" en vez de "Todo listo"; boton "Copiar ahora" (protocolo smartdispatch-copia: que registra Copiar-Facturacion.ps1 -Instalar). index.html, folder-panel.js, folder-store.js y bridge-panel.js deben llegar juntos. Vigila tools/e2e_folders.py ([2b]) y tools/test_facturacion_copy.py. v28: PANTALLA EN DOS MODOS + FACTURACION POR CARPETA -- #prepGrid[data-prep]: sin las 4 carpetas la tarjeta INVITA ("Configura una vez, olvidate", beneficios, progreso) y la carga manual se ve completa; con las 4 pasa a "Todo listo" compacto, el WTMS es el unico protagonista (siempre se arrastra) y la carga manual se pliega (se abre sola si una fuente falla). Facturacion ya no necesita el Bridge: bridge/Copiar-Facturacion.ps1 (tarea programada 21:10) copia el reporte a Documentos\SmartDispatch\FACTURACION y folder-finder.js lo busca como "FACTURACION dd-mm-aaaa.txt" (4a carpeta). index.html, folder-panel.js, folder-finder.js y bridge-panel.js deben llegar juntos. Vigila tools/e2e_folders.py y tools/test_facturacion_copy.py. v27: CARPETAS RECORDADAS -- la tarjeta "Cargar el dia" busca ruteo/status/PDFs en carpetas que el usuario elige UNA vez (features/folders/: folder-store.js IndexedDB + permisos, folder-finder.js, folder-panel.js; bridge-panel.js las usa primero y el Bridge queda OPCIONAL para facturacion/WTMS) y el emparejamiento del Bridge se guarda ANTES del gate de instalacion (index.html; antes el gate impedia init() y el token nunca se guardaba): index.html, app.js y bridge-panel.js deben llegar juntos con la carpeta src/features/folders/. Vigila tools/e2e_folders.py. v26: BLINDAJE DE RUTAS -- "CONGELADO" con un numero suelto en CORTINA ya no parte la ruta 2116 en dos: ruteo-status.js#isRouteHeader exige ID numerico (nuevo utils/route-id.js) + datos de ruta + fila anterior sin entrega, une lo dudoso a la ruta mas cercana y avisa en la etiqueta del Excel (excel.js): ruteo-status.js, excel.js y route-id.js deben llegar juntos. Vigila tools/e2e_ruta_fantasma.py. v25: PRIMER INICIO PRELLENADO -- el Bridge expone /v1/whoami (usuario + nombre de AD) y core/app.js lo usa en afterLoginSuccess (bridge-client.js corporateProfile/profileFromWhoami, ui.js showAuthProfile, leyenda #authProfileSource en index.html: app.js, ui.js, bridge-client.js e index.html deben llegar juntos). El emparejamiento del Bridge ahora corre al ARRANCAR (init), antes del login. Vigila tools/e2e_first_login_prefill.py. v24: Bridge se empareja SOLO -- sd-bridge.ps1 abre la app con #sdbridge=puerto:token y bridge-client.js (parsePairing/pairFromUrl) + bridge-panel.js lo guardan y limpian la URL; ya nadie pega el token. Vigila tools/e2e_bridge_pairing.py. v23: dia 04-12, ruta 7113 -- processors/pdf.js ROW_RE: la factura de la fila del PDF es OPCIONAL y de cualquier largo (WTMS deja teclear a mano la del HUB: "465900", "123456", vacia...); antes la fila se perdia y la ruta quedaba sin su entrega (HUB FRIALSA 29999141), tambien en 6303 y 1407. Alerta de CONTEO: el PDF declara "Total de ordenes de compra: N" y si se leyeron otras, la Validacion de fuentes avisa aunque Excel y PDF concilien (State.pdfConteo; pdf.js, events.js, state.js, source-check.js, source-check-detail.js y ui.js deben llegar juntos). Vigila tools/e2e_hub_factura_corta.py y tools/e2e_conteo_pdf.py. v22: dia 03-12, HUB 29999265 a ruta alterna ignorada (pdf.js); entregas SOLO EN PDF con casilla "Incluir" en Validacion de fuentes (processors/pdf-only.js, ui/source-check-detail.js; merge.js, source-check.js, events.js, edit-system.js y core/app.js deben llegar juntos). Carga automatica del dia: features/bridge/bridge-client.js y bridge-panel.js + tarjeta #bridgeCard de index.html + BridgePanel.wire en core/app.js (index.html y app.js deben llegar juntos o app.js busca #bridgeCard); el servicio local vive en bridge/. v21: dia 29-11, Dynamic Experience a produccion -- theme-engine.css tenia "--t-*/" dentro del comentario de cabecera: cerraba el comentario y, con un parentesis suelto, el navegador descartaba la HOJA COMPLETA (0 reglas): sin velo, glow, luna ni tira fija; la capa ambiental empujaba el topbar. Ornamento flag = circulos emoji (Windows no dibuja la bandera, salia "MX"); ornamentos apilados con grid (no se parten); ornamento del login dimensionado por font-size/--orn-n y anclado al borde de #authBox. Vigila tools/e2e_theme_engine.py. v20: dia 28-11, decision de Eduardo -- entrega con varias facturas (HUB DESCO): TARIMAS suma las filas con factura distinta (pdf.js _dedupeByDestino, la misma factura repetida no cuenta doble) y MONTO FACTURA suma todas sus facturas (merge.js montoEntrega, rows[].facturas). v19: dia 28-11 ruta 1104 -- facturas de viaje repetido "04659..." (processors/factura.js): pdf.js ya no pierde el PDF entero por una factura rara (ROW_RE 8-12 digitos) y merge.js busca monto/GLS con la factura original; Validacion de fuentes lista aparte las rutas sin PDF y los PDFs cargados que no se pudieron leer (State.pdfSinDatos). v18: dia 27-11 UI -- Preparacion: tarjeta de PDFs con carpeta del dia como accion principal + arrastrar carpetas (utils/drop-files.js); validacion de fuentes como banner verde/rojo con diferencias abiertas; Calidad fusionada en el paso Exportacion. v17: dia 27-11 -- processors/pdf.js matchCitaDate(): la cita estandar acepta ano de 2 digitos ("28/11/26 9:10", capturista SARA) sin variante en Supabase; pdf-stride.js la reutiliza. v16: dia 26-11 -- processors/pdf.js: ruta del nombre de archivo sin sufijo ("6218 IDA.pdf" = 6218), destino HUB del PDF (esHub) y marchamos tachados a mano (Ink) se anulan; processors/desco.js: ruta HUB si el PDF trae "CeDis HUB" aunque falte la marca del RUTEO; variantes de cita sin digitos pegados. v15: el cache de facturas se alimenta del Reporte de Facturacion (events.js feedFactCache, unico escritor); merge.js dayFact() -- la fuente del dia gana sobre el cache. v14: modo sin macro = principal, sin modal al abrir; modo macro queda como opcion secundaria (enlace "Usar modo macro" en Preparacion). Se borra ui/mode-modal.js; index.html y core/app.js deben llegar juntos o app.js busca #btnUseMacro / #btnUseSinMacro. v13: Correcciones -- Enter guarda y enfoca la siguiente, seccion "Cambios guardados" con antes/despues y Deshacer (ui/fix-changes.js, editing/edit-history.js, editing/editable-fields.js); index.html y core/app.js deben llegar juntos o #fixChangesList no existe. v12: citas de Edge con espaciado entre letras -- processors/pdf.js lee /Contents de la anotacion (annotationText), no el dibujo; sin subir la version el parser viejo seguia saliendo del cache. v11: horas vacias del ruteo = vacio, TIF/FITO NA = FRUTA, ENT1 texto. v10: columnas FIJAS por posicion en ruteo y Status (utils/sheet.js); Status se sube como archivo .xlsm (features/despacho-panel.js, processors/despacho.js; se retira paste.js). v9: export sin +6 h (ExcelJS/UTC); marca HUB en DETTE; CAJAS '3T'; entregas sin PDF se quitan; modal de modo antes de la app y en cada apertura. v8: processors/desco.js -- las CAJAS del HUB ahora suman las de las tiendas desconsolidadas. v7: modo macro / sin macro -- features/source-mode.js + ui/mode-modal.js; se retira shipment-status.js. v6: se eliminan las macros -- processors/ruteo-status.js y desco.js; fuerza a los clientes a traer los modulos nuevos. v5: processors/unified-routes.js -- asigna bloque->ruta de PDFs unificados segun el Excel. v4: fix de particion por remolque en rutas unificadas con tiendas, processors/pdf.js -- evita que stale-while-revalidate siga sirviendo el parser viejo desde cache). v3: se agrega vendor/exceljs.min.js (export.js ahora escribe el xlsx con ExcelJS) -- fuerza a los clientes ya instalados a traer la librería nueva.
const SHELL_CACHE = `smartdispatch-shell-${CACHE_VERSION}`;
const RUNTIME_CACHE = `smartdispatch-runtime-${CACHE_VERSION}`;

const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './vendor/pdf.min.js',
  './vendor/pdf.worker.min.js',
  './vendor/xlsx.full.min.js',
  './vendor/exceljs.min.js',
  './vendor/supabase-js.min.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      // cache:'reload' = directo al servidor (no a la cache HTTP): el precache nunca guarda una version vieja.
      .then((cache) => cache.addAll(SHELL_ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== SHELL_CACHE && key !== RUNTIME_CACHE)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

function isSameOrigin(url) {
  return url.origin === self.location.origin;
}

/** Red primero (revalidando); sin red, lo guardado. Ver la nota de la cabecera. */
function networkFirst(request) {
  return caches.open(RUNTIME_CACHE).then((cache) =>
    fetch(request, { cache: 'no-cache' })
      .then((response) => {
        if (response && response.ok) {
          cache.put(request, response.clone());
        }
        return response;
      })
      .catch(() => cache.match(request, { ignoreSearch: request.mode === 'navigate' })
        .then((cached) => cached || caches.match(request, { ignoreSearch: true }))   // incluye el precache del shell
        .then((cached) => cached || Response.error()))
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (!isSameOrigin(url)) return; // Supabase y cualquier otro origen: directo a red.

  event.respondWith(networkFirst(request));
});
