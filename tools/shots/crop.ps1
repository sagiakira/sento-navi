Add-Type -AssemblyName System.Drawing
$d = $PSScriptRoot
$out = Join-Path $PSScriptRoot '..\..\docs'
$out = (Get-ChildItem $out -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'make.js') }).FullName + '\project\img'
New-Item -ItemType Directory -Force $out | Out-Null
$jpg = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$p = New-Object System.Drawing.Imaging.EncoderParameters 1
$p.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]90)
foreach ($c in @(@('dash',0,0,1728,1080), @('public',0,1125,585,1090), @('search',0,0,585,1155), @('pc',0,0,1920,1272))) {
  $src = New-Object System.Drawing.Bitmap "$d\$($c[0]).png"
  $r = New-Object System.Drawing.Rectangle $c[1],$c[2],$c[3],$c[4]
  $b = $src.Clone($r, $src.PixelFormat)
  $b.Save("$out\$($c[0]).jpg", $jpg, $p); $b.Dispose(); $src.Dispose()
}
Get-ChildItem $out | Select-Object Name,Length
