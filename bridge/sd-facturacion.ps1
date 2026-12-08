<#
  sd-facturacion.ps1 - localiza el REPORTE DE FACTURACION de uno o varios dias dentro de EMAIL_PROD.

  Lo comparten sd-bridge.ps1 y Copiar-Facturacion.ps1 (se cargan "con punto":  . .\sd-facturacion.ps1)
  para que la regla viva en UN solo lugar. No se ejecuta solo. Solo lectura.

  EMAIL_PROD tiene ~220 mil archivos SIN extension en un solo nivel y es una carpeta de RED. Lo caro
  no es leer, es LISTAR: la forma normal (.NET EnumerateFiles, os.scandir de Python...) pide la carpeta
  en trocitos de ~4 KB y tarda de 1 a 1.5 MINUTOS cuando el servidor va lento. Medido (dic-2026):
      FindFirstFile estandar ........ 57-70 s       FindFirstFileEx + LARGE_FETCH + info basica ... 5.5-6.3 s
  Por eso el listado es UN solo recorrido, en codigo compilado (SdFastScan), pidiendo bloques grandes,
  y sirve para TODOS los dias que se busquen a la vez (nunca un listado por dia).

  Regla de busqueda (dia D; el reporte llega ~21:00 de D):
    1. Se quedan los archivos de >=100 KB modificados entre las 18:00 de D y las 12:00 del dia siguiente.
    2. Primero se miran los que pesan lo que pesa el reporte (1-10 MB; los reales son ~2.5-4 MB): suele
       ser UNO por dia. Solo si ahi no aparece se revisan, de mayor a menor, los demas (respaldo para un
       reporte atipicamente chico).
    3. De cada candidato se lee solo la CABECERA (700 bytes) y se queda el que dice
         " RUN DATE: 2026-12-02 RUN TIME: 21:00   INVOICE DETAIL"  +  "Report id : RPinvdtl"
       con RUN DATE = ese dia (si hay varios, la hora de corrida mas tarde).
#>

# Donde cae el reporte (club 4659). Cada equipo puede cambiarlo en roots.facturacion del config.
$script:DefaultFacturacionRoot = '\\MX04659w8000d2a.s04659.MX.wal-mart.com\EMAIL_PROD'

$script:FactFloorBytes = 100KB   # nada menor llega al listado de candidatos
$script:FactMinBytes   = 1MB     # banda "pesa como el reporte" (los reales: ~2.5-4 MB)
$script:FactMaxBytes   = 10MB
$script:FactMaxPeeks   = 20      # cabeceras que se leen como maximo por banda y por dia
$script:PeekBytes      = 700

# Excel mantiene abierto el STATUS/RUTEO mientras se despacha, con permiso de BORRADO en su
# handle: para leerlo nuestro modo de comparticion tiene que incluir Delete (probado en
# tu maquina: ReadWrite solo falla, ReadWrite+Delete abre). Se lee lo ultimo GUARDADO.
$script:ShareAll = [IO.FileShare]'ReadWrite, Delete'

# Listado en codigo compilado: FindFirstFileEx con FIND_FIRST_EX_LARGE_FETCH (bloques grandes: ~11x menos
# viajes por la red) y FindExInfoBasic (sin nombres cortos 8.3). Devuelve SOLO los candidatos.
if (-not ('SdFastScan' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public sealed class SdEntry {
  public string Name; public long Length; public DateTime LastWrite;
}

public static class SdFastScan {
  // Pack = 4: WIN32_FIND_DATA usa FILETIME (2 x DWORD, alineado a 4); sin esto el `long` mete 4 bytes de
  // relleno y tamano y fecha se leen corridos.
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode, Pack = 4)]
  struct FindData {
    public uint attrs; public long created, accessed, written;
    public uint sizeHigh, sizeLow, res0, res1;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string name;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 14)] public string alt;
  }
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern IntPtr FindFirstFileExW(string path, int infoLevel, out FindData data, int searchOp, IntPtr filter, int flags);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool FindNextFileW(IntPtr h, out FindData data);
  [DllImport("kernel32.dll")] static extern bool FindClose(IntPtr h);

  // Archivos de la carpeta con >= minBytes cuya fecha de modificacion cae en alguna ventana [from, to)
  // (FILETIME en UTC). `total` = cuantos archivos hay en la carpeta.
  public static List<SdEntry> Scan(string dir, long minBytes, long[] fromUtc, long[] toUtc, out int total) {
    total = 0;
    var hits = new List<SdEntry>();
    FindData d;
    IntPtr h = FindFirstFileExW(dir.TrimEnd('\\') + "\\*", 1 /* FindExInfoBasic */, out d, 0, IntPtr.Zero, 2 /* LARGE_FETCH */);
    if (h == new IntPtr(-1)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
    try {
      do {
        if ((d.attrs & 0x10) != 0) continue;                       // carpetas no
        total++;
        long size = ((long)d.sizeHigh << 32) | d.sizeLow;
        if (size < minBytes) continue;
        for (int i = 0; i < fromUtc.Length; i++) {
          if (d.written >= fromUtc[i] && d.written < toUtc[i]) {
            hits.Add(new SdEntry { Name = d.name, Length = size, LastWrite = DateTime.FromFileTimeUtc(d.written).ToLocalTime() });
            break;
          }
        }
      } while (FindNextFileW(h, out d));
    } finally { FindClose(h); }
    return hits;
  }
}
'@
}

function Read-Head([string]$path, [int]$count) {
  $fs = New-Object IO.FileStream($path, 'Open', 'Read', $script:ShareAll)
  try {
    $buf = New-Object byte[] $count
    $n = $fs.Read($buf, 0, $count)
    return [Text.Encoding]::ASCII.GetString($buf, 0, $n)
  } finally { $fs.Dispose() }
}

# De los candidatos, el que en su CABECERA dice INVOICE DETAIL con RUN DATE = $key (mas tarde si hay varios).
function Select-ReportByHeader([string]$root, [string]$key, $candidates) {
  $best = $null; $bestRun = ''
  foreach ($c in ($candidates | Select-Object -First $script:FactMaxPeeks)) {
    $head = Read-Head (Join-Path $root $c.Name) $script:PeekBytes
    if (-not ($head -match 'INVOICE DETAIL' -or $head -match 'RPinvdtl')) { continue }
    if (-not ($head -match 'RUN DATE:\s*(\d{4}-\d{2}-\d{2})\s+RUN TIME:\s*(\d{2}:\d{2})')) { continue }
    if ($Matches[1] -ne $key) { continue }
    $run = $Matches[2]
    if (-not $best -or $run -gt $bestRun) { $best = $c; $bestRun = $run }
  }
  return $best
}

# Hashtable 'yyyy-MM-dd' -> FileInfo del reporte de ese dia (solo los dias que se encontraron).
# UN listado de la carpeta para todos los dias.
function Find-FacturaReports([string]$root, [datetime[]]$days) {
  $found = @{}
  if (-not $days -or -not (Test-Path -LiteralPath $root -PathType Container)) { return $found }
  $fromUtc = [long[]]@($days | ForEach-Object { $_.Date.AddHours(18).ToFileTimeUtc() })
  $toUtc   = [long[]]@($days | ForEach-Object { $_.Date.AddDays(1).AddHours(12).ToFileTimeUtc() })
  $total = 0
  $entries = [SdFastScan]::Scan($root, [long]$script:FactFloorBytes, $fromUtc, $toUtc, [ref]$total)
  foreach ($d in $days) {
    $key  = '{0:yyyy-MM-dd}' -f $d
    $from = $d.Date.AddHours(18); $to = $d.Date.AddDays(1).AddHours(12)
    $mine = @($entries | Where-Object { $_.LastWrite -ge $from -and $_.LastWrite -lt $to } | Sort-Object Length -Descending)
    $isBand = { param($e) $e.Length -ge $script:FactMinBytes -and $e.Length -le $script:FactMaxBytes }
    $best = Select-ReportByHeader $root $key @($mine | Where-Object { & $isBand $_ })
    if (-not $best) { $best = Select-ReportByHeader $root $key @($mine | Where-Object { -not (& $isBand $_) }) }
    if ($best) { $found[$key] = New-Object IO.FileInfo (Join-Path $root $best.Name) }
  }
  return $found
}

# FileInfo del reporte del dia $d, o $null (sin carpeta, sin reporte todavia...).
function Find-FacturaReport([string]$root, [datetime]$d) {
  return (Find-FacturaReports $root @($d))['{0:yyyy-MM-dd}' -f $d]
}
