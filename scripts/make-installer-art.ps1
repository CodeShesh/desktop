<#
.SYNOPSIS
  Generates the branded NSIS installer bitmaps for Code Shesh.

.DESCRIPTION
  Renders two BMP files used by the Tauri/NSIS installer (wired through
  tauri.conf.json -> bundle.windows.nsis.headerImage / sidebarImage):

    header.bmp   150 x 57   dark-navy header band with the app logo.
    sidebar.bmp  164 x 314  vertical navy gradient for the Welcome/Finish
                            pages, logo centred in the upper third plus a
                            "Code Shesh" wordmark.

  Both are written as 24-bit BMPs (no alpha channel) so NSIS/MUI render them
  with a solid background instead of a black rectangle.

  Re-runnable: overwrites the outputs each time. Source logo is
  ui/assets/logo.png.

.EXAMPLE
  pwsh -File scripts/make-installer-art.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$ScriptDir  = Split-Path -Parent $MyInvocation.MyCommand.Path
$DesktopDir = Split-Path -Parent $ScriptDir
$LogoPath   = Join-Path $DesktopDir 'ui\assets\logo.png'
$OutDir     = Join-Path $DesktopDir 'src-tauri\installer\assets'

if (-not (Test-Path $LogoPath)) { throw "Logo not found at '$LogoPath'." }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$logo = [System.Drawing.Image]::FromFile($LogoPath)

function New-HighQualityGraphics([System.Drawing.Bitmap]$bmp) {
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode      = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode  = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode    = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.TextRenderingHint  = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit
  return $g
}

function Draw-LogoTile([System.Drawing.Graphics]$g, [int]$x, [int]$y, [int]$size, [int]$radius) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $radius * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $size - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $size - $d, $y + $size - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $size - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  $oldClip = $g.Clip
  $g.SetClip($path)
  $g.DrawImage($logo, $x, $y, $size, $size)
  $g.Clip = $oldClip
  $path.Dispose()
}

$hw = 150; $hh = 57
$header = New-Object System.Drawing.Bitmap($hw, $hh, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$g = New-HighQualityGraphics $header
$navy = [System.Drawing.Color]::FromArgb(0x0b, 0x12, 0x20)
$g.Clear($navy)
$tile = 40
$tx = [int](($hw - $tile) / 2)
$ty = [int](($hh - $tile) / 2)
Draw-LogoTile $g $tx $ty $tile 9
$g.Dispose()
$headerOut = Join-Path $OutDir 'header.bmp'
$header.Save($headerOut, [System.Drawing.Imaging.ImageFormat]::Bmp)
$header.Dispose()
Write-Host "Wrote $headerOut ($hw x $hh)" -ForegroundColor Green

$sw = 164; $sh = 314
$sidebar = New-Object System.Drawing.Bitmap($sw, $sh, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$g = New-HighQualityGraphics $sidebar
$top    = [System.Drawing.Color]::FromArgb(0x08, 0x0c, 0x14)
$bottom = [System.Drawing.Color]::FromArgb(0x1d, 0x3a, 0x8a)
$rect = New-Object System.Drawing.Rectangle(0, 0, $sw, $sh)
$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, $top, $bottom, 90)
$g.FillRectangle($brush, $rect)
$brush.Dispose()

$stile = 96
$stx = [int](($sw - $stile) / 2)
$sty = [int]($sh * 0.22)
Draw-LogoTile $g $stx $sty $stile 20

$wordFont = New-Object System.Drawing.Font('Segoe UI Semibold', 15, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(0xff, 0xff, 0xff))
$fmt = New-Object System.Drawing.StringFormat
$fmt.Alignment = [System.Drawing.StringAlignment]::Center
$textRect = New-Object System.Drawing.RectangleF(0, ($sty + $stile + 14), $sw, 28)
$g.DrawString('Code Shesh', $wordFont, $white, $textRect, $fmt)
$wordFont.Dispose(); $white.Dispose()
$g.Dispose()
$sidebarOut = Join-Path $OutDir 'sidebar.bmp'
$sidebar.Save($sidebarOut, [System.Drawing.Imaging.ImageFormat]::Bmp)
$sidebar.Dispose()
Write-Host "Wrote $sidebarOut ($sw x $sh)" -ForegroundColor Green

$logo.Dispose()
Write-Host "Installer art regenerated." -ForegroundColor Cyan
