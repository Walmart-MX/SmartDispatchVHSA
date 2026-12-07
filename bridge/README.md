# SmartDispatch Bridge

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
- `python tools/test_bridge.py` — hermética (carpetas falsas, incluye el candado de Excel, la seguridad y el enlace de emparejamiento).
- `uv run ... tools/e2e_bridge_pairing.py` — emparejamiento automático de punta a punta (Bridge real + app).
- `uv run ... tools/e2e_first_login_prefill.py` — primer inicio prellenado (Bridge real + AD + login; requiere red corporativa/VPN).
- `uv run ... tools/e2e_bridge.py [AAAA-MM-DD]` — de punta a punta con tus carpetas reales y la app.
