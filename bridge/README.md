# SmartDispatch Bridge (opcional) y copia automática de facturación

> **Ya no hace falta el Bridge para lo de todos los días.** Ruteo, status, PDFs **y facturación** se
> cargan desde las carpetas que eliges **una sola vez** en la app (Preparación → «Mis carpetas»):
> sin servidor, sin token, sin permisos de red local. Lo único que se arrastra a mano es el
> **reporte WTMS**. El Bridge queda solo para quien quiera que también le busque el WTMS de Descargas.

## Facturación automática (recomendado, una sola vez por PC)
El reporte llega a `EMAIL_PROD` (~218 mil archivos sin extensión) hacia las 21:00. El navegador no
puede explorar esa carpeta, pero PowerShell sí, en menos de un segundo y **sin leerla toda**.
`Copiar-Facturacion.ps1` busca el reporte de cada día y lo **copia** a una carpeta normal
(`Documentos\SmartDispatch\FACTURACION\FACTURACION dd-mm-aaaa.txt`); la app lo lee como las demás.

1. Doble clic a **`Activar copia automatica de facturacion.cmd`** (una sola vez). Lo programa a las
   **21:10 todos los días** y **al iniciar sesión** (si la PC estaba apagada, se pone al corriente).
2. En SmartDispatch → «Mis carpetas» → **Facturación** → elige esa carpeta (una sola vez).
3. Listo: a partir de ahí, **Buscar y cargar** trae también la facturación.

Otros usos:
- **Por qué tarda lo que tarda:** lo caro no es leer sino **listar** `EMAIL_PROD` (~220 mil archivos en red).
  La forma normal (`EnumerateFiles`, `os.scandir`...) pide la carpeta en trocitos de ~4 KB: **57–70 s** cuando el
  servidor va lento (medido en dic-2026). El script la lista con `FindFirstFileEx` + `LARGE_FETCH` (bloques grandes)
  en código compilado: **~6 s**, y lo hace **una sola vez para todos los días**. Después solo lee la cabecera
  de 1 archivo por día (primero los de 1–10 MB; el reporte real pesa ~2.5–4 MB).
- **Botón «Copiar ahora» en la app** (Mis carpetas → Facturación): la app no puede ejecutar programas
  por sí sola, pero `Activar copia automatica de facturacion.cmd` también registra (solo para tu
  usuario, sin administrador) el protocolo `smartdispatch-copia:`; el botón lo abre y Windows corre
  este mismo script. La primera vez Edge pregunta si abre «Windows PowerShell»: elige **Abrir** y
  marca «Permitir siempre». El comando registrado **no recibe la URL**, así que ninguna página
  puede pasarle parámetros. Si tu administrador bloquea los protocolos externos en Edge, el botón
  no hará nada: usa `Copiar facturacion ahora.cmd`.
- **`Copiar facturacion ahora.cmd`**: copia ya (los últimos 5 días) y muestra el resultado. Úsalo si
  el reporte llegó tarde o si no activaste la tarea.
- `powershell -File Copiar-Facturacion.ps1 -Desinstalar` quita la tarea programada y el protocolo.
- Parámetros: `-Dest <carpeta>`, `-Source <EMAIL_PROD>`, `-Days <n>`, `-Quiet`.
- Es **solo lectura** sobre `EMAIL_PROD`. Copia a un `.tmp` y renombra (la app nunca ve un archivo
  a medias), no reescribe lo que ya está al día y deja el resultado en `ultima-copia.log` de la carpeta destino.
- Sin VPN/red corporativa no puede abrir `EMAIL_PROD`: lo dice y no copia nada (reintenta a la
  siguiente ejecución).
- Si algún día falla una carpeta o no hay reporte, la carga manual (arrastrar el archivo) sigue ahí.

> La regla de búsqueda vive en `sd-facturacion.ps1`, compartida con el Bridge (un solo lugar).
>
> El Bridge abre Edge en una pestaña normal; si la app está instalada, esa pestaña solo muestra
> «instala la app», **pero el token ya queda guardado**: abre la app instalada y listo.

Mini-servicio **local** que le sirve a SmartDispatch los archivos del día desde OneDrive y
`EMAIL_PROD`. El navegador no puede explorar carpetas por su cuenta; esto sí, sin instalar nada
(es un `.ps1` de PowerShell que ya trae Windows).

## Uso diario
1. Doble clic a **`Iniciar SmartDispatch Bridge.cmd`** y deja la ventana abierta (minimizada).
   Abre SmartDispatch en Edge **ya conectado** con el Bridge: no hay que copiar ni pegar nada.
2. En SmartDispatch, Preparación: elige el día y pulsa **Buscar y cargar**.
3. Solo el **reporte WTMS** se descarga a mano (queda en Descargas como `LoadPreview_*.csv`;
   el Bridge toma el más reciente de ese día). Si aún no lo bajas, esa fila dice "–" y lo arrastras.

> Lee lo último **guardado**: si tienes el STATUS abierto en Excel, guarda antes de cargar.

## Primera vez (automática)
Al abrirlo crea `sd-bridge.config.json` (junto al script) con un **token** — una clave secreta
de esta máquina que evita que otros programas usen el Bridge — y abre la app con un enlace que
lleva el token en el `#fragmento` (el navegador nunca lo envía por red, ni siquiera a GitHub
Pages; la app lo guarda y lo borra de la barra de direcciones). **Nadie escribe el token.**

Si Edge no abre (o quieres el enlace a mano): `powershell -File sd-bridge.ps1 -PrintUrl`.
Respaldo manual: en SmartDispatch abre "Conectar con el Bridge", pega el token del config.

**Permiso de red local (una sola vez):** como la app vive en `https://walmart-mx.github.io` y el
Bridge en tu equipo, la primera vez que pulses **Buscar y cargar** Edge preguntará si el sitio puede
acceder a la red local / otros servicios del dispositivo: elige **Permitir**. Si lo negaste sin
querer: candado de la barra de direcciones → Permisos del sitio → Red local → Permitir.
El Bridge solo acepta peticiones de ese sitio (`allowedOrigins` en el config).
(Ese permiso lo controla el navegador: la página no puede concederlo sola.)

## Primer inicio de sesión prellenado
En el primer login de un usuario, "Confirma tu perfil" trae su **nombre** y su **nombre en CAPTURA**
(`Eduardo Garcia` / `EDUARDO`) tomados del directorio corporativo (AD), en lugar de lo que tecleó
el admin al darlo de alta. Siempre editable. Reglas:
- Solo si la cuenta de Windows que corre el Bridge **es la misma** que entró a la app: en una
  terminal compartida nunca se pone el nombre de otra persona.
- Es `GET /v1/whoami` (pide token): devuelve solo `username`, `givenName` y `surname`. No expone
  correo, puesto ni nada más.
- Sin red corporativa/VPN, sin Bridge o sin el permiso de red local, todo sigue como antes (con lo
  que tecleó el admin). La consulta a AD tiene tope de 3 s.

## Qué busca (y dónde)
| Fuente | Cómo la encuentra |
|---|---|
| Ruteo | `RUTEOS\<MM MES>\RUTEO dd-mm-aaaa.xlsx` (si no está, revisa las demás carpetas del año) |
| Status | `STATUS RUTA\<MM> ... STATUS ... <MES> <año>.xls*` (ignora `~$` y la MACRO) |
| PDFs | `<carpeta de PDFs>\SW *\dd-mm-aaaa\*.pdf` |
| WTMS | `Descargas\LoadPreview_*.csv` más reciente de ese día operativo |
| Facturación | `EMAIL_PROD`: archivos grandes entre las 18:00 del día y las 12:00 del siguiente; se elige el que en su **cabecera** dice `RUN DATE: <día>` + `INVOICE DETAIL` (nunca se leen los ~200 mil archivos) |

Las rutas están en `sd-bridge.config.json` (`roots`). **Cada enero** cambia el año de `pdfs`
("... - 2026" → "... - 2027") y de `ruteos`/`status` si la carpeta lleva el año.

## Seguridad
- Solo escucha en `127.0.0.1`, valida `Host`, exige el token (`X-SD-Token`) en todo salvo `/v1/ping`
  y solo da permiso CORS a los orígenes de `allowedOrigins` (por defecto `https://walmart-mx.github.io`).
- **Solo lectura.** `/v1/file` solo sirve rutas que `/v1/find` descubrió antes en esas carpetas.
- `sd-bridge.config.json` trae tu token: está en `.gitignore`, no lo subas.

## Arrancar solo al iniciar sesión (opcional)
`Win+R` -> `shell:startup` -> crea un acceso directo a `Iniciar SmartDispatch Bridge.cmd`
(propiedades: Ejecutar "Minimizada").

## Pruebas
- `python tools/test_facturacion_copy.py` — hermética: copia, "al día", versión más nueva, modo silencioso, error de red y tarea programada (la crea y la borra).
- `python tools/test_bridge.py` — hermética (carpetas falsas, incluye el candado de Excel, la seguridad y el enlace de emparejamiento).
- `uv run ... tools/run_no_prod.py tools/<prueba>.py` — corre cualquier E2E con Supabase de producción **bloqueado** (varias pruebas cargan PDFs y la app escribe en `fact_cache`, tabla compartida).
- `uv run ... tools/e2e_bridge_pairing.py` — emparejamiento automático de punta a punta (Bridge real + app).
- `uv run ... tools/e2e_first_login_prefill.py` — primer inicio prellenado (Bridge real + AD + login; requiere red corporativa/VPN).
- `uv run ... tools/e2e_bridge.py [AAAA-MM-DD]` — de punta a punta con tus carpetas reales y la app.
