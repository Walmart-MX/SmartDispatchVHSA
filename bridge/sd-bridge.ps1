<#
  sd-bridge.ps1 — SmartDispatch Bridge
  Mini-servicio LOCAL que le sirve a SmartDispatch (el navegador no puede explorar
  carpetas por su cuenta) los archivos del dia desde OneDrive y EMAIL_PROD.

  Reglas de seguridad (no negociables):
    - Escucha SOLO en 127.0.0.1 y valida el encabezado Host (anti DNS-rebinding).
    - Todo (menos /v1/ping) exige el token del config en el encabezado X-SD-Token.
    - SOLO LECTURA. Nunca escribe, mueve ni borra nada.
    - /v1/file solo sirve rutas que /v1/find descubrio ANTES dentro de las carpetas
      del config: no existe forma de pedirle una ruta arbitraria.

  API:
    GET /v1/ping                               -> { ok, version, tokenOk }
    GET /v1/find?kind=K&fecha=YYYY-MM-DD       -> { kind, fecha, found, folder, files[], ms }
        K = ruteo | status | pdfs | facturacion | wtms
    GET /v1/file?kind=K&fecha=F&name=NOMBRE    -> bytes del archivo (find primero)
    GET /v1/whoami                             -> { username, givenName, surname }
        La cuenta de Windows que corre el Bridge + su nombre en el directorio corporativo
        (AD). Solo para PRELLENAR el primer inicio de sesion en la app; sin AD/VPN los
        nombres vienen vacios y la app sigue como siempre.

  Uso: doble clic a "Iniciar SmartDispatch Bridge.cmd". Primera vez: crea
  sd-bridge.config.json (con el token) y ABRE SmartDispatch en Edge ya emparejado:
  el token viaja en el #fragmento de la URL (nunca sale de este equipo) y la app lo
  guarda sola. Nadie copia ni pega nada.

  Parametros:
    -NoBrowser  no abre Edge (pruebas automaticas)
    -PrintUrl   imprime el enlace de emparejamiento y sale (respaldo si Edge no abre)
#>
param([string]$ConfigPath = '', [switch]$NoBrowser, [switch]$PrintUrl)

$ErrorActionPreference = 'Stop'
$script:Version = '1.0'
$script:Here    = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $ConfigPath) { $ConfigPath = Join-Path $script:Here 'sd-bridge.config.json' }

$script:Meses   = @('ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE')
$script:Served  = @{}   # "kind|fecha|name" -> ruta completa (lo descubierto por find)
$script:FactMem = @{}   # fecha -> FileInfo del reporte de facturacion ya identificado

# Origenes web que pueden hablar con el Bridge (CORS): la app publicada en GitHub Pages.
$script:DefaultOrigins = @('https://walmart-mx.github.io')
# Donde vive la app: la abre el Bridge al iniciar, ya emparejada (ver Get-PairingUrl).
$script:DefaultAppUrl  = 'https://walmart-mx.github.io/SmartDispatchVHSA/'

# Facturacion: el reporte de las 21:00 pesa MB; los demas correos de EMAIL_PROD no.
$script:FactMinBytes = 100KB
$script:FactMaxPeeks = 40
$script:PeekBytes    = 700

# Excel mantiene abierto el STATUS/RUTEO mientras se despacha, con permiso de BORRADO en su
# handle: para leerlo nuestro modo de comparticion tiene que incluir Delete (probado en
# tu maquina: ReadWrite solo falla, ReadWrite+Delete abre). Se lee lo ultimo GUARDADO.
$script:ShareAll = [IO.FileShare]'ReadWrite, Delete'

function Write-Log([string]$msg) { Write-Host ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $msg) }

# ----------------------------------------------------------------- config
function New-Token {
  $bytes = New-Object byte[] 24
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  return (($bytes | ForEach-Object { $_.ToString('x2') }) -join '')
}

function New-DefaultConfig {
  $od = Join-Path $env:USERPROFILE 'OneDrive - Walmart Inc'
  $tp = Join-Path $od 'Transportes Perecederos 2022 - Archivos de Luis Alberto Colin Hidalgo\TRANSPORTES 2026'
  return [ordered]@{
    port  = 47615
    token = (New-Token)
    appUrl = $script:DefaultAppUrl
    allowedOrigins = @($script:DefaultOrigins)
    roots = [ordered]@{
      ruteos      = Join-Path $tp 'RUTEOS'
      status      = Join-Path $tp 'DESPACHO\STATUS RUTA'
      pdfs        = Join-Path $od 'Archivos de Victor Hugo Munguia Jeronimo - 2026'
      facturacion = '\\MX04659w8000d2a.s04659.MX.wal-mart.com\EMAIL_PROD'
      wtms        = Join-Path $env:USERPROFILE 'Downloads'
    }
  }
}

function Read-Config {
  if (-not (Test-Path -LiteralPath $ConfigPath)) {
    $cfg = New-DefaultConfig
    $cfg | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $ConfigPath -Encoding UTF8
    Write-Log "Config creada: $ConfigPath"
  }
  return (Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json)
}

# Enlace que empareja la app con ESTE Bridge: el token va en el #fragmento, que el navegador
# jamas envia por red (ni a GitHub Pages) y la app borra de la URL al leerlo (bridge-client.js).
function Get-PairingUrl($cfg) {
  $base = if ($cfg.appUrl) { [string]$cfg.appUrl } else { $script:DefaultAppUrl }
  return ('{0}#sdbridge={1}:{2}' -f $base.Split('#')[0], $cfg.port, $cfg.token)
}

function Open-App($cfg) {
  $url = Get-PairingUrl $cfg
  Write-Log 'Abriendo SmartDispatch ya emparejado con este Bridge...'
  try { Start-Process 'msedge' -ArgumentList $url }
  catch {
    try { Start-Process $url }   # sin Edge: el navegador predeterminado
    catch { Write-Log 'No pude abrir el navegador. Ejecuta el .ps1 con -PrintUrl y abre ese enlace.' }
  }
}

# ------------------------------------------------------------ utilidades
function ConvertTo-FileRow($fi) {
  return @{ name = $fi.Name; size = $fi.Length; modified = $fi.LastWriteTime.ToString('s') }
}

function Register-Served([string]$kind, [string]$fecha, $fi) {
  $script:Served["$kind|$fecha|$($fi.Name)"] = $fi.FullName
}

function Get-MonthFolder([datetime]$d) { return ('{0:00} {1}' -f $d.Month, $script:Meses[$d.Month - 1]) }

function Get-FilesSafe([string]$dir, [string]$filter) {
  if (-not (Test-Path -LiteralPath $dir -PathType Container)) { return @() }
  return @(Get-ChildItem -LiteralPath $dir -Filter $filter -File -ErrorAction SilentlyContinue |
           Where-Object { -not $_.Name.StartsWith('~$') })
}

function New-Found([string]$folder, $fileInfos) {
  # Where-Object descarta el $null que produce una busqueda sin resultados (@($null) tendria 1 elemento).
  return @{ folder = $folder; infos = @($fileInfos | Where-Object { $_ }) }
}

# ------------------------------------------------------------- busquedas
# Cada Find-* devuelve @{ folder; infos[] } (infos = FileInfo). Las carpetas del
# dia son DIRECTAS (sin recorrer miles de archivos): se calcula el nombre esperado.

function Find-Ruteo($cfg, [datetime]$d) {
  $name = 'RUTEO {0:dd-MM-yyyy}*.xls*' -f $d
  $root = $cfg.roots.ruteos
  $month = Join-Path $root (Get-MonthFolder $d)
  $hits = Get-FilesSafe $month $name
  if (-not $hits.Count -and (Test-Path -LiteralPath $root -PathType Container)) {
    # Respaldo: otra carpeta del anio (p. ej. el ruteo quedo en el mes vecino).
    foreach ($sub in Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue) {
      $hits = Get-FilesSafe $sub.FullName $name
      if ($hits.Count) { $month = $sub.FullName; break }
    }
  }
  return (New-Found $month ($hits | Sort-Object LastWriteTime -Descending | Select-Object -First 1))
}

function Find-Status($cfg, [datetime]$d) {
  $root = $cfg.roots.status
  $mes  = $script:Meses[$d.Month - 1]
  $rx   = '^{0:00} .*STATUS.* {1} {2}\.xls[xmb]?$' -f $d.Month, $mes, $d.Year
  $hits = Get-FilesSafe $root '*.xls*' | Where-Object { $_.Name -match $rx }
  return (New-Found $root ($hits | Sort-Object LastWriteTime -Descending | Select-Object -First 1))
}

function Find-Pdfs($cfg, [datetime]$d) {
  $root = $cfg.roots.pdfs
  $day  = '{0:dd-MM-yyyy}' -f $d
  if (Test-Path -LiteralPath $root -PathType Container) {
    foreach ($sw in Get-ChildItem -LiteralPath $root -Directory -Filter 'SW *' -ErrorAction SilentlyContinue) {
      $folder = Join-Path $sw.FullName $day
      $pdfs = Get-FilesSafe $folder '*.pdf'
      if ($pdfs.Count) { return (New-Found $folder ($pdfs | Sort-Object Name)) }
    }
  }
  return (New-Found '' @())
}

function Find-Wtms($cfg, [datetime]$d) {
  # El WTMS es lo unico que se descarga a mano: el .csv mas reciente de ese dia operativo.
  $from = $d.Date.AddHours(6); $to = $d.Date.AddDays(1).AddHours(12)
  $hits = Get-FilesSafe $cfg.roots.wtms 'LoadPreview_*.csv' |
          Where-Object { $_.LastWriteTime -ge $from -and $_.LastWriteTime -lt $to }
  return (New-Found $cfg.roots.wtms ($hits | Sort-Object LastWriteTime -Descending | Select-Object -First 1))
}

function Read-Head([string]$path, [int]$count) {
  $fs = New-Object IO.FileStream($path, 'Open', 'Read', $script:ShareAll)
  try {
    $buf = New-Object byte[] $count
    $n = $fs.Read($buf, 0, $count)
    return [Text.Encoding]::ASCII.GetString($buf, 0, $n)
  } finally { $fs.Dispose() }
}

# EMAIL_PROD: ~200 mil archivos sin extension. Se listan UNA vez (streaming), se
# filtra por hora y tamano, y se identifica el reporte por su CABECERA:
#   " RUN DATE: 2026-12-02 RUN TIME: 21:00   INVOICE DETAIL"  + "Report id : RPinvdtl"
function Find-Facturacion($cfg, [datetime]$d) {
  $key = '{0:yyyy-MM-dd}' -f $d
  $mem = $script:FactMem[$key]
  if ($mem -and (Test-Path -LiteralPath $mem.FullName)) { return (New-Found $cfg.roots.facturacion @($mem)) }

  $root = $cfg.roots.facturacion
  if (-not (Test-Path -LiteralPath $root -PathType Container)) { return (New-Found '' @()) }
  $from = $d.Date.AddHours(18); $to = $d.Date.AddDays(1).AddHours(12)
  $cands = New-Object 'System.Collections.Generic.List[IO.FileInfo]'
  $dir = New-Object IO.DirectoryInfo $root
  foreach ($fi in $dir.EnumerateFiles()) {
    if ($fi.Length -ge $script:FactMinBytes) {
      $t = $fi.LastWriteTime
      if ($t -ge $from -and $t -lt $to) { $cands.Add($fi) }
    }
  }
  $best = $null; $bestRun = ''
  foreach ($fi in ($cands | Sort-Object Length -Descending | Select-Object -First $script:FactMaxPeeks)) {
    $head = Read-Head $fi.FullName $script:PeekBytes
    if (-not ($head -match 'INVOICE DETAIL' -or $head -match 'RPinvdtl')) { continue }
    if (-not ($head -match 'RUN DATE:\s*(\d{4}-\d{2}-\d{2})\s+RUN TIME:\s*(\d{2}:\d{2})')) { continue }
    if ($Matches[1] -ne $key) { continue }
    $run = $Matches[2]
    if (-not $best -or $run -gt $bestRun) { $best = $fi; $bestRun = $run }
  }
  if ($best) { $script:FactMem[$key] = $best }
  return (New-Found $root $best)
}

# ------------------------------------------------------------------ HTTP
function Test-Origin([string]$origin, $cfg) {
  # Apps servidas desde localhost/127.0.0.1 (pruebas) siempre; el resto, solo lo listado.
  if ($origin -match '^http://(127\.0\.0\.1|localhost)(:\d+)?$') { return $true }
  $allowed = if ($cfg.allowedOrigins) { @($cfg.allowedOrigins) } else { $script:DefaultOrigins }
  return ($allowed -contains $origin)
}

function Set-Cors($req, $res, $cfg) {
  $origin = [string]$req.Headers['Origin']
  if ($origin -and (Test-Origin $origin $cfg)) {
    $res.Headers['Access-Control-Allow-Origin']          = $origin
    $res.Headers['Vary']                                 = 'Origin'
    $res.Headers['Access-Control-Allow-Headers']         = 'X-SD-Token'
    $res.Headers['Access-Control-Allow-Methods']         = 'GET, OPTIONS'
    $res.Headers['Access-Control-Allow-Private-Network'] = 'true'
    $res.Headers['Access-Control-Max-Age']               = '600'
  }
}

function Send-Json($res, [int]$status, $obj) {
  $bytes = [Text.Encoding]::UTF8.GetBytes(($obj | ConvertTo-Json -Depth 6 -Compress))
  $res.StatusCode = $status
  $res.ContentType = 'application/json; charset=utf-8'
  $res.ContentLength64 = $bytes.Length
  $res.OutputStream.Write($bytes, 0, $bytes.Length)
}

function Send-File($res, [string]$path) {
  $fs = New-Object IO.FileStream($path, 'Open', 'Read', $script:ShareAll)   # ver nota de ShareAll
  try {
    $res.StatusCode = 200
    $res.ContentType = 'application/octet-stream'
    $res.ContentLength64 = $fs.Length
    $fs.CopyTo($res.OutputStream)
  } finally { $fs.Dispose() }
}

function Test-Token($req, $cfg) {
  $sent = [string]$req.Headers['X-SD-Token']
  return ($sent.Length -gt 0 -and $sent -ceq [string]$cfg.token)
}

function Get-Fecha($req) {
  $raw = [string]$req.QueryString['fecha']
  if ($raw -notmatch '^\d{4}-\d{2}-\d{2}$') { throw 'fecha invalida (usa YYYY-MM-DD)' }
  return [datetime]::ParseExact($raw, 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
}

$script:Finders = @{
  ruteo = ${function:Find-Ruteo}; status = ${function:Find-Status}; pdfs = ${function:Find-Pdfs}
  facturacion = ${function:Find-Facturacion}; wtms = ${function:Find-Wtms}
}

function Invoke-Find($req, $res, $cfg) {
  $kind = [string]$req.QueryString['kind']
  if (-not $script:Finders.ContainsKey($kind)) { Send-Json $res 400 @{ error = "kind desconocido: $kind" }; return }
  $d = Get-Fecha $req
  $fecha = '{0:yyyy-MM-dd}' -f $d
  $clock = [Diagnostics.Stopwatch]::StartNew()
  $found = & $script:Finders[$kind] $cfg $d
  $rows = @()
  foreach ($fi in $found.infos) { Register-Served $kind $fecha $fi; $rows += , (ConvertTo-FileRow $fi) }
  Write-Log ("find {0} {1}: {2} archivo(s) en {3} ms" -f $kind, $fecha, $rows.Count, $clock.ElapsedMilliseconds)
  Send-Json $res 200 @{ kind = $kind; fecha = $fecha; found = ($rows.Count -gt 0); folder = $found.folder; files = $rows; ms = $clock.ElapsedMilliseconds }
}

# Quien corre el Bridge: la cuenta de Windows y su nombre en el directorio corporativo (AD).
# Es lo MINIMO para prellenar el primer inicio (nombre y captura): no se expone correo, puesto
# ni nada mas. Sin red corporativa/VPN la consulta falla en silencio (3 s maximo) y solo
# viaja el usuario.
function Get-WhoAmI {
  $user = [string]$env:USERNAME
  $who = @{ username = $user; givenName = ''; surname = '' }
  try {
    # Escapa el filtro LDAP (RFC 4515): el usuario nunca debe poder alterar la consulta.
    $safe = $user -replace '\\','\5c' -replace '\*','\2a' -replace '\(','\28' -replace '\)','\29'
    $s = [adsisearcher]"(&(objectCategory=person)(objectClass=user)(samaccountname=$safe))"
    $s.ServerTimeLimit = [TimeSpan]::FromSeconds(3)
    $s.ClientTimeout   = [TimeSpan]::FromSeconds(3)
    $s.PropertiesToLoad.AddRange(@('givenname', 'sn'))
    $found = $s.FindOne()
    if ($found) {
      $who.givenName = [string]$found.Properties['givenname'][0]
      $who.surname   = [string]$found.Properties['sn'][0]
    }
  } catch { Write-Log "whoami: sin directorio ($($_.Exception.Message))" }
  return $who
}

function Invoke-File($req, $res) {
  $key = '{0}|{1}|{2}' -f $req.QueryString['kind'], $req.QueryString['fecha'], $req.QueryString['name']
  $path = $script:Served[$key]
  if (-not $path -or -not (Test-Path -LiteralPath $path -PathType Leaf)) {
    Send-Json $res 404 @{ error = 'archivo no encontrado: llama a /v1/find primero' }; return
  }
  Write-Log "file $key"
  Send-File $res $path
}

function Invoke-Request($ctx, $cfg) {
  $req = $ctx.Request; $res = $ctx.Response
  Set-Cors $req $res $cfg
  if ($req.HttpMethod -eq 'OPTIONS') { $res.StatusCode = 204; return }
  if ($req.Headers['Host'] -notmatch '^(127\.0\.0\.1|localhost)(:\d+)?$') { Send-Json $res 403 @{ error = 'host no permitido' }; return }
  if ($req.HttpMethod -ne 'GET') { Send-Json $res 405 @{ error = 'solo GET' }; return }

  $path = $req.Url.AbsolutePath
  if ($path -eq '/v1/ping') { Send-Json $res 200 @{ ok = $true; version = $script:Version; tokenOk = (Test-Token $req $cfg) }; return }
  if (-not (Test-Token $req $cfg)) { Send-Json $res 401 @{ error = 'token invalido' }; return }
  switch ($path) {
    '/v1/find' { Invoke-Find $req $res $cfg }
    '/v1/file' { Invoke-File $req $res }
    '/v1/whoami' { Send-Json $res 200 (Get-WhoAmI) }
    default    { Send-Json $res 404 @{ error = 'ruta desconocida' } }
  }
}

function Start-Bridge {
  $cfg = Read-Config
  if ($PrintUrl) { Write-Output (Get-PairingUrl $cfg); return }
  $listener = New-Object Net.HttpListener
  $listener.Prefixes.Add("http://127.0.0.1:$($cfg.port)/")
  $listener.Start()
  Write-Log "SmartDispatch Bridge $script:Version escuchando en http://127.0.0.1:$($cfg.port)/  (Ctrl+C para salir)"
  Write-Log "Config: $ConfigPath"
  if (-not $NoBrowser) { Open-App $cfg }
  try {
    while ($listener.IsListening) {
      $pending = $listener.GetContextAsync()
      while (-not $pending.AsyncWaitHandle.WaitOne(500)) { }   # permite Ctrl+C
      $ctx = $pending.Result
      try { Invoke-Request $ctx $cfg }
      catch {
        Write-Log "ERROR $($_.Exception.Message)"
        try { Send-Json $ctx.Response 500 @{ error = $_.Exception.Message } } catch { }
      }
      finally { try { $ctx.Response.OutputStream.Close() } catch { } }
    }
  } finally { $listener.Stop() }
}

Start-Bridge
