# Builds StudioComposerInstaller.exe with the C# 5 compiler that ships with Windows.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File installer\build.ps1

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$framework = Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319'
$wpf = Join-Path $framework 'WPF'
$iconPath = Join-Path $root 'StudioComposer.ico'
$exePath = Join-Path $root 'StudioComposerInstaller.exe'

Add-Type -AssemblyName System.Drawing

$iconRefs = 'WindowsBase.dll','PresentationCore.dll' | ForEach-Object { Join-Path $wpf $_ }
Add-Type -AssemblyName WindowsBase,PresentationCore
Add-Type -Path (Join-Path $root 'ProductIcons.cs') -ReferencedAssemblies ($iconRefs + @('System.dll','System.Xaml.dll'))

function New-IconBitmap([int]$size) {
    $source = [StudioComposerInstaller.ProductIcons]::Render($size, $false)
    $bitmap = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $area = New-Object System.Drawing.Rectangle 0, 0, $size, $size
    $data = $bitmap.LockBits($area, [System.Drawing.Imaging.ImageLockMode]::WriteOnly, $bitmap.PixelFormat)
    try {
        $pixels = New-Object System.Windows.Media.Imaging.FormatConvertedBitmap $source, ([System.Windows.Media.PixelFormats]::Bgra32), $null, 0
        $pixels.CopyPixels([System.Windows.Int32Rect]::Empty, $data.Scan0, ($data.Stride * $size), $data.Stride)
    } finally { $bitmap.UnlockBits($data) }
    return $bitmap
}

# 256 px is stored as PNG. Smaller sizes use 32-bit bitmaps, which every icon reader understands.
function Get-IconImageBytes($bitmap) {
    $stream = New-Object System.IO.MemoryStream
    if ($bitmap.Width -ge 256) {
        $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
    }
    else {
        $size = $bitmap.Width
        $writer = New-Object System.IO.BinaryWriter $stream
        $writer.Write([int]40)
        $writer.Write([int]$size)
        $writer.Write([int]($size * 2))
        $writer.Write([int16]1)
        $writer.Write([int16]32)
        for ($i = 0; $i -lt 6; $i++) { $writer.Write([int]0) }

        $area = New-Object System.Drawing.Rectangle 0, 0, $size, $size
        $data = $bitmap.LockBits($area, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, $bitmap.PixelFormat)
        $row = New-Object byte[] ($size * 4)
        for ($y = $size - 1; $y -ge 0; $y--) {
            [System.Runtime.InteropServices.Marshal]::Copy([IntPtr]($data.Scan0.ToInt64() + $y * $data.Stride), $row, 0, $row.Length)
            $writer.Write($row)
        }
        $bitmap.UnlockBits($data)

        # The 1-bit mask is unused because the bitmap has an alpha channel, but it must be present.
        $maskStride = [int]([Math]::Ceiling($size / 32.0) * 4)
        $writer.Write((New-Object byte[] ($maskStride * $size)))
        $writer.Flush()
    }
    return ,$stream.ToArray()
}

function Write-Icon([string]$path) {
    $sizes = 16, 20, 24, 32, 40, 48, 64, 96, 128, 256
    $images = New-Object 'System.Collections.Generic.List[byte[]]'
    foreach ($size in $sizes) {
        $bitmap = New-IconBitmap $size
        $images.Add([byte[]](Get-IconImageBytes $bitmap))
        $bitmap.Dispose()
    }

    $stream = New-Object System.IO.MemoryStream
    $writer = New-Object System.IO.BinaryWriter $stream
    $writer.Write([int16]0)
    $writer.Write([int16]1)
    $writer.Write([int16]$sizes.Count)
    $offset = 6 + 16 * $sizes.Count
    for ($i = 0; $i -lt $sizes.Count; $i++) {
        $dimension = [byte]($sizes[$i] % 256)
        $writer.Write($dimension)
        $writer.Write($dimension)
        $writer.Write([int16]0)
        $writer.Write([int16]1)
        $writer.Write([int16]32)
        $writer.Write([int]$images[$i].Length)
        $writer.Write([int]$offset)
        $offset += $images[$i].Length
    }
    foreach ($image in $images) { $writer.Write($image) }
    $writer.Flush()
    [System.IO.File]::WriteAllBytes($path, $stream.ToArray())
}

Write-Icon $iconPath
$project = Join-Path $root 'StudioComposerInstaller.csproj'
. (Join-Path $root 'sdk.ps1')
& (Get-ManagerSdk) build $project -c Release --nologo --source https://api.nuget.org/v3/index.json
if ($LASTEXITCODE) { throw 'Manager SDK build failed.' }
$built = Join-Path $root 'bin\Release\net48\StudioComposerInstaller.exe'
if ($env:SC_SIGN_CERT) {
    $cert = Get-ChildItem Cert:\CurrentUser\My,Cert:\LocalMachine\My -CodeSigningCert |
        Where-Object { $_.Thumbprint -eq $env:SC_SIGN_CERT -and $_.HasPrivateKey } | Select-Object -First 1
    if (!$cert -or !$env:SC_TIMESTAMP_URL) { throw 'Signing requires an available certificate and SC_TIMESTAMP_URL.' }
    $signature = Set-AuthenticodeSignature -LiteralPath $built -Certificate $cert -HashAlgorithm SHA256 -TimestampServer $env:SC_TIMESTAMP_URL
    if ($signature.Status -ne 'Valid' -or !$signature.TimeStamperCertificate) { throw 'Signature verification failed.' }
} elseif ($env:SC_REQUIRE_SIGNATURE -eq '1') { throw 'SC_SIGN_CERT is required.' }
else { Write-Warning 'Unsigned local build.' }

Copy-Item -LiteralPath $built -Destination $exePath -Force
$bytes = (Get-Item -LiteralPath $exePath).Length
Write-Host ('Built {0} ({1:N1} KB)' -f $exePath, ($bytes / 1KB))
exit 0
