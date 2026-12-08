<#
  Copiar-Facturacion.ps1 - deja el REPORTE DE FACTURACION de cada dia en una carpeta normal.

  Por que existe: el reporte cae en EMAIL_PROD (~218 mil archivos sin extension, a las 21:00).
  El navegador no puede explorar esa carpeta, pero PowerShell si, en menos de un segundo y
  SIN leerla toda (ver sd-facturacion.ps1). Este script busca el reporte del dia y lo COPIA a
  una carpeta tuya; en SmartDispatch eliges esa carpeta una sola vez (Mis carpetas ->
  Facturacion) y la app lo carga igual que el ruteo o los PDFs. Sin servidor, sin token.

  Que hace:
    - Revisa los ultimos -Days dias (incluye hoy) y copia el reporte de cada uno como
      "FACTURACION dd-mm-aaaa.txt" (si ya esta al dia, no lo toca; si llego una version mas
      nueva del mismo dia, la reemplaza). Copia a un .tmp y renombra: la app nunca ve un
      archivo a medias.
    - SOLO LECTURA sobre EMAIL_PROD. Solo escribe dentro de la carpeta destino.
    - Deja el resultado de la ultima corrida en <destino>\ultima-copia.log.

  Uso:
    Copiar facturacion ahora.cmd                      (doble clic: copia y muestra el resultado)
    Activar copia automatica de facturacion.cmd       (doble clic, una sola vez: lo programa solo)
    powershell -File Copiar-Facturacion.ps1 [-Dest C:\ruta] [-Source \\servidor\EMAIL_PROD] [-Days 5] [-Quiet]
    powershell -File Copiar-Facturacion.ps1 -Instalar | -Desinstalar

  Programada (-Instalar): corre todos los dias a las 21:10 y al iniciar sesion (si la PC estaba
  apagada a las 21:10 se pone al corriente al prenderla). Hay que dejar esta carpeta donde esta.

  Desde la app (-Instalar tambien lo hace): registra el protocolo "smartdispatch-copia:" en el
  usuario actual (HKCU, sin administrador). Con eso el boton "Copiar ahora" de SmartDispatch
  (Mis carpetas -> Facturacion) ejecuta este mismo script. El comando registrado NO recibe la URL:
  ninguna pagina puede pasarle parametros; solo puede pedir "copia lo de siempre".
#>
param(
  [string]$Dest = '',
  [string]$Source = '',
  [int]$Days = 5,
  [switch]$Quiet,
  [switch]$Instalar,
  [switch]$Desinstalar,
  [string]$TaskName = 'SmartDispatch - Copiar facturacion',
  [string]$Protocol = 'smartdispatch-copia'
)

$ErrorActionPreference = 'Stop'
$script:Here = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $script:Here 'sd-facturacion.ps1')

function Write-Out([string]$msg) {
  $script:Lines += $msg
  if (-not $Quiet) { Write-Host $msg }
}

# Origen: -Source, o roots.facturacion del config del Bridge (si lo hay), o el EMAIL_PROD de siempre.
function Resolve-Source {
  if ($Source) { return $Source }
  $cfgPath = Join-Path $script:Here 'sd-bridge.config.json'
  if (Test-Path -LiteralPath $cfgPath) {
    try {
      $cfg = Get-Content -LiteralPath $cfgPath -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($cfg.roots.facturacion) { return [string]$cfg.roots.facturacion }
    } catch { }
  }
  return $script:DefaultFacturacionRoot
}

function Resolve-Dest {
  if ($Dest) { return $Dest }
  return (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'SmartDispatch\FACTURACION')
}

# Copia el reporte a "<destino>\FACTURACION dd-mm-aaaa.txt". Devuelve 'copiado' | 'al dia'.
function Copy-Report([IO.FileInfo]$src, [string]$target) {
  if (Test-Path -LiteralPath $target) {
    $cur = Get-Item -LiteralPath $target
    if ($cur.Length -eq $src.Length -and [math]::Abs(($cur.LastWriteTimeUtc - $src.LastWriteTimeUtc).TotalSeconds) -lt 2) { return 'al dia' }
  }
  $tmp = "$target.tmp"
  $in  = New-Object IO.FileStream($src.FullName, 'Open', 'Read', $script:ShareAll)
  try {
    $out = New-Object IO.FileStream($tmp, 'Create', 'Write', 'None')
    try { $in.CopyTo($out) } finally { $out.Dispose() }
  } finally { $in.Dispose() }
  (Get-Item -LiteralPath $tmp).LastWriteTimeUtc = $src.LastWriteTimeUtc
  Move-Item -LiteralPath $tmp -Destination $target -Force
  return 'copiado'
}

function Copy-Days([string]$root, [string]$dest) {
  if (-not (Test-Path -LiteralPath $root -PathType Container)) {
    Write-Out "No puedo abrir $root  (revisa que estes en la red corporativa o la VPN)."
    return 2
  }
  New-Item -ItemType Directory -Path $dest -Force | Out-Null
  $today = (Get-Date).Date
  $days = @(($Days - 1)..0 | ForEach-Object { $today.AddDays(-$_) })
  Write-Out 'Buscando en EMAIL_PROD (220 mil archivos; un solo recorrido, de unos segundos a ~1 minuto si el servidor va lento)...'
  $clock = [Diagnostics.Stopwatch]::StartNew()
  $reports = Find-FacturaReports $root $days     # UN listado para todos los dias (antes: uno por dia)
  $scan = $clock.Elapsed.TotalSeconds
  foreach ($d in $days) {
    $label = '{0:dd-MM-yyyy}' -f $d
    $report = $reports['{0:yyyy-MM-dd}' -f $d]
    if (-not $report) { Write-Out "$label  sin reporte todavia"; continue }
    $result = Copy-Report $report (Join-Path $dest "FACTURACION $label.txt")
    Write-Out ("{0}  {1}  ({2:N1} MB, corrida de las {3:HH:mm})" -f $label, $result, ($report.Length / 1MB), $report.LastWriteTime)
  }
  Write-Out ("Listo en {0:N0} s (busqueda: {1:N0} s)." -f $clock.Elapsed.TotalSeconds, $scan)
  return 0
}

# ------------------------------------------------------------ tarea programada
function Install-DailyTask {
  $taskArgs = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}" -Quiet' -f $PSCommandPath
  if ($Dest)   { $taskArgs += ' -Dest "{0}"' -f $Dest }
  if ($Source) { $taskArgs += ' -Source "{0}"' -f $Source }
  $action   = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $taskArgs
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
  $daily    = New-ScheduledTaskTrigger -Daily -At '21:10'
  $logon    = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
  $desc     = 'SmartDispatch: copia el reporte de facturacion del dia (EMAIL_PROD) a una carpeta local.'
  try {
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger @($daily, $logon) -Settings $settings -Description $desc -Force | Out-Null
    Write-Out 'Programada: todos los dias a las 21:10 y al iniciar sesion.'
  } catch {
    # Algunas PCs no dejan crear el disparador "al iniciar sesion" sin permisos de administrador.
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $daily -Settings $settings -Description $desc -Force | Out-Null
    Write-Out 'Programada: todos los dias a las 21:10 (esta PC no permite "al iniciar sesion"; si estaba apagada, usa "Copiar facturacion ahora").'
  }
  Register-CopyProtocol $taskArgs
}

# "smartdispatch-copia:" -> este script (mismos argumentos que la tarea). Solo HKCU: no pide administrador.
function Register-CopyProtocol([string]$taskArgs) {
  $key = "HKCU:\Software\Classes\$Protocol"
  New-Item -Path "$key\shell\open\command" -Force | Out-Null
  Set-ItemProperty -Path $key -Name '(default)' -Value 'URL:SmartDispatch copiar facturacion'
  Set-ItemProperty -Path $key -Name 'URL Protocol' -Value ''
  Set-ItemProperty -Path "$key\shell\open\command" -Name '(default)' -Value ('powershell.exe ' + $taskArgs)
  Write-Out 'SmartDispatch ya puede pedir "Copiar ahora" desde la app (Edge preguntara la primera vez).'
}

function Uninstall-DailyTask {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Out 'Tarea programada eliminada.'
  } else { Write-Out 'No habia tarea programada.' }
  Remove-Item -Path "HKCU:\Software\Classes\$Protocol" -Recurse -Force -ErrorAction SilentlyContinue
}

# ------------------------------------------------------------------- principal
$script:Lines = @()
$destDir = Resolve-Dest
$code = 0
try {
  if ($Desinstalar) { Uninstall-DailyTask }
  else {
    if ($Instalar) { Install-DailyTask }
    Write-Out "Origen:  $(Resolve-Source)"
    Write-Out "Destino: $destDir"
    $code = Copy-Days (Resolve-Source) $destDir
    if ($code -eq 0 -and $Instalar) { Write-Out 'Listo. En SmartDispatch: Mis carpetas -> Facturacion -> elige la carpeta Destino (una sola vez).' }
  }
} catch {
  Write-Out "ERROR: $($_.Exception.Message)"
  $code = 1
}
if (-not $Desinstalar -and (Test-Path -LiteralPath $destDir -PathType Container)) {
  ("{0:yyyy-MM-dd HH:mm:ss}`r`n{1}" -f (Get-Date), ($script:Lines -join "`r`n")) | Set-Content -LiteralPath (Join-Path $destDir 'ultima-copia.log') -Encoding UTF8
}
exit $code
