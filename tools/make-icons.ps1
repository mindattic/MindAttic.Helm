<#
.SYNOPSIS
    Builds SideBar's icons from its logo, assets\logo-255x255.png (the sidebar wheel, owner 2026-12-13, M.ORCH-T4933).

.DESCRIPTION
    The logo is scaled onto a 256 white square (it is drawn on white, so it reads on a dark taskbar) and written as:
      assets\logo.png, assets\logo.ico                 the daemon's and UiHost's ApplicationIcon, the installer's
      assets\icons\electron.png, .ico, .icns           the Electron app's Linux, Windows and macOS icons (mindattic-electron.config.js)
    Each .ico holds a 256 PNG frame plus 128..16 DIB frames. The output is committed: run this again only when the logo changes.
#>
param([string]$Repo = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$assets = Join-Path $Repo 'assets'
$out = Join-Path $assets 'icons'
New-Item -ItemType Directory -Force $out | Out-Null

function New-Canvas([int]$s) {
    $b = New-Object Drawing.Bitmap $s, $s, ([Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [Drawing.Graphics]::FromImage($b)
    $g.SmoothingMode = 'AntiAlias'; $g.InterpolationMode = 'HighQualityBicubic'; $g.PixelOffsetMode = 'HighQuality'
    $g.Clear([Drawing.Color]::Transparent)
    $b; $g
}

# An .ico: 256 as a PNG frame, the smaller sizes as 32-bit DIBs (what every icon loader reads).
function Save-Ico($master, [string]$file) {
    $sizes = 256, 128, 64, 48, 32, 24, 16
    $frames = foreach ($s in $sizes) {
        $fb, $fg = New-Canvas $s
        $fg.DrawImage($master, 0, 0, $s, $s); $fg.Dispose()
        $ms = New-Object IO.MemoryStream
        if ($s -ge 256) { $fb.Save($ms, [Drawing.Imaging.ImageFormat]::Png) }
        else {
            $bw = New-Object IO.BinaryWriter $ms
            $maskRow = [int]([Math]::Ceiling($s / 32.0) * 4)
            $bw.Write([uint32]40); $bw.Write([int32]$s); $bw.Write([int32]($s * 2)); $bw.Write([uint16]1); $bw.Write([uint16]32)
            $bw.Write([uint32]0); $bw.Write([uint32]($s * $s * 4 + $maskRow * $s)); $bw.Write([int32]0); $bw.Write([int32]0)
            $bw.Write([uint32]0); $bw.Write([uint32]0)
            $data = $fb.LockBits((New-Object Drawing.Rectangle 0, 0, $s, $s), 'ReadOnly', [Drawing.Imaging.PixelFormat]::Format32bppArgb)
            $row = New-Object byte[] ($s * 4)
            for ($y = $s - 1; $y -ge 0; $y--) {
                [Runtime.InteropServices.Marshal]::Copy([IntPtr]($data.Scan0.ToInt64() + $y * $data.Stride), $row, 0, $row.Length)
                $bw.Write($row)
            }
            $fb.UnlockBits($data)
            $bw.Write((New-Object byte[] ($maskRow * $s)))
            $bw.Flush()
        }
        $fb.Dispose()
        , $ms.ToArray()
    }
    $fs = [IO.File]::Create($file)
    $w = New-Object IO.BinaryWriter $fs
    $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count)
    $offset = 6 + 16 * $sizes.Count
    for ($k = 0; $k -lt $sizes.Count; $k++) {
        $s = $sizes[$k]; $dim = if ($s -ge 256) { 0 } else { $s }
        $w.Write([byte]$dim); $w.Write([byte]$dim); $w.Write([byte]0); $w.Write([byte]0)
        $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$frames[$k].Length); $w.Write([uint32]$offset)
        $offset += $frames[$k].Length
    }
    foreach ($f in $frames) { $w.Write($f) }
    $w.Flush(); $fs.Dispose()
}

# A macOS .icns (M.ORCH-T4744): PNG entries at 256 (ic08), 128 (ic07), 64 (icp6), 32 (icp5) and 16 (icp4), each a big-endian
# type and length then the PNG, after the 'icns' magic and the file's length. No 512 or 1024: the master is 256, and a larger
# entry would only be an upscale.
function Save-Icns($master, [string]$file) {
    $types = [ordered]@{ ic08 = 256; ic07 = 128; icp6 = 64; icp5 = 32; icp4 = 16 }
    $entries = foreach ($type in $types.Keys) {
        $s = $types[$type]
        $fb, $fg = New-Canvas $s
        $fg.DrawImage($master, 0, 0, $s, $s); $fg.Dispose()
        $ms = New-Object IO.MemoryStream
        $fb.Save($ms, [Drawing.Imaging.ImageFormat]::Png); $fb.Dispose()
        , @($type, $ms.ToArray())
    }
    function Write-BigEndian([IO.BinaryWriter]$w, [uint32]$n) {
        $bytes = [BitConverter]::GetBytes($n); [Array]::Reverse($bytes); $w.Write($bytes)
    }
    $total = 8
    foreach ($e in $entries) { $total += 8 + $e[1].Length }
    $fs = [IO.File]::Create($file)
    $w = New-Object IO.BinaryWriter $fs
    $w.Write([Text.Encoding]::ASCII.GetBytes('icns')); Write-BigEndian $w $total
    foreach ($e in $entries) {
        $w.Write([Text.Encoding]::ASCII.GetBytes($e[0])); Write-BigEndian $w (8 + $e[1].Length); $w.Write($e[1])
    }
    $w.Flush(); $fs.Dispose()
}

$logo = [Drawing.Bitmap]::new((Join-Path $assets 'logo-255x255.png'))
$master, $g = New-Canvas 256
$g.FillRectangle([Drawing.Brushes]::White, 0, 0, 256, 256)
$g.DrawImage($logo, 0, 0, 256, 256); $g.Dispose(); $logo.Dispose()
$master.Save((Join-Path $assets 'logo.png'), [Drawing.Imaging.ImageFormat]::Png); 'wrote assets\logo.png'
Save-Ico $master (Join-Path $assets 'logo.ico'); 'wrote assets\logo.ico'
$master.Save((Join-Path $out 'electron.png'), [Drawing.Imaging.ImageFormat]::Png); 'wrote assets\icons\electron.png'
Save-Ico $master (Join-Path $out 'electron.ico'); 'wrote assets\icons\electron.ico'
Save-Icns $master (Join-Path $out 'electron.icns'); 'wrote assets\icons\electron.icns'
$master.Dispose()
