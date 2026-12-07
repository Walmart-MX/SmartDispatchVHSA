<#
  sd-facturacion.ps1 - localiza el REPORTE DE FACTURACION de un dia dentro de EMAIL_PROD.

  Lo comparten sd-bridge.ps1 y Copiar-Facturacion.ps1 (se cargan "con punto":  . .\sd-facturacion.ps1)
  para que la regla viva en UN solo lugar. No se ejecuta solo.

  EMAIL_PROD tiene ~218 mil archivos SIN extension. Nunca se leen todos:
    1. se listan UNA vez (streaming, sin abrirlos) y se filtran por hora y tamano:
       el reporte de las 21:00 cae entre las 18:00 del dia y las 12:00 del siguiente y pesa MB;
    2. de los candidatos mas grandes (max. 40) solo se lee la CABECERA (700 bytes):
         " RUN DATE: 2026-12-02 RUN TIME: 21:00   INVOICE DETAIL"  +  "Report id : RPinvdtl"
       y se queda el que dice RUN DATE = ese dia (si hay varios, la hora de corrida mas tarde).
  Solo lectura.
#>

# Donde cae el reporte (club 4659). Cada equipo puede cambiarlo en roots.facturacion del config.
$script:DefaultFacturacionRoot = '\\MX04659w8000d2a.s04659.MX.wal-mart.com\EMAIL_PROD'

# El reporte de las 21:00 pesa MB; los demas correos de EMAIL_PROD no.
$script:FactMinBytes = 100KB
$script:FactMaxPeeks = 40
$script:PeekBytes    = 700

# Excel mantiene abierto el STATUS/RUTEO mientras se despacha, con permiso de BORRADO en su
# handle: para leerlo nuestro modo de comparticion tiene que incluir Delete (probado en
# tu maquina: ReadWrite solo falla, ReadWrite+Delete abre). Se lee lo ultimo GUARDADO.
$script:ShareAll = [IO.FileShare]'ReadWrite, Delete'

function Read-Head([string]$path, [int]$count) {
  $fs = New-Object IO.FileStream($path, 'Open', 'Read', $script:ShareAll)
  try {
    $buf = New-Object byte[] $count
    $n = $fs.Read($buf, 0, $count)
    return [Text.Encoding]::ASCII.GetString($buf, 0, $n)
  } finally { $fs.Dispose() }
}

# FileInfo del reporte del dia $d, o $null (sin carpeta, sin reporte todavia...).
function Find-FacturaReport([string]$root, [datetime]$d) {
  if (-not (Test-Path -LiteralPath $root -PathType Container)) { return $null }
  $key  = '{0:yyyy-MM-dd}' -f $d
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
  return $best
}
