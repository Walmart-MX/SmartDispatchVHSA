# SmartDispatch Bridge

Mini-servicio **local** que le sirve a SmartDispatch los archivos del día desde OneDrive y
`EMAIL_PROD`. El navegador no puede explorar carpetas por su cuenta; esto sí, sin instalar nada
(es un `.ps1` de PowerShell que ya trae Windows).

## Uso diario
1. Doble clic a **`Iniciar SmartDispatch Bridge.cmd`** y deja la ventana abierta (minimizada).
2. En SmartDispatch, Preparación: elige el día y pulsa **Buscar y cargar**.
3. Solo el **reporte WTMS** se descarga a mano (queda en Descargas como `LoadPreview_*.csv`;
   el Bridge toma el más reciente de ese día). Si aún no lo bajas, esa fila dice "–" y lo arrastras.

> Lee lo último **guardado**: si tienes el STATUS abierto en Excel, guarda antes de cargar.

## Primera vez
Al abrirlo crea `sd-bridge.config.json` (junto al script) con un **token** y lo copia al
portapapeles. En SmartDispatch abre "Conectar con el Bridge", pega el token y guarda. Una sola vez.

**Permiso de red local (una sola vez):** como la app vive en `https://walmart-mx.github.io` y el
Bridge en tu equipo, la primera vez que pulses **Buscar y cargar** Edge preguntará si el sitio puede
acceder a la red local / otros servicios del dispositivo: elige **Permitir**. Si lo negaste sin
querer: candado de la barra de direcciones → Permisos del sitio → Red local → Permitir.
El Bridge solo acepta peticiones de ese sitio (`allowedOrigins` en el config).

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
- `python tools/test_bridge.py` — hermética (carpetas falsas, incluye el candado de Excel y la seguridad).
- `uv run ... tools/e2e_bridge.py [AAAA-MM-DD]` — de punta a punta con tus carpetas reales y la app.
