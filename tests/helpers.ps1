# Offline only. Never automate a running editor or access the system clipboard.
param([Parameter(Mandatory=$true)][string]$HelperDirectory)
$ErrorActionPreference = 'Stop'
$helpers = (Resolve-Path -LiteralPath $HelperDirectory).Path
$fixture = Join-Path ([IO.Path]::GetTempPath()) ("sc-helper-" + [Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($fixture)
try {
    & (Join-Path $helpers 'SC_Clipboard.exe') --selftest
    if ($LASTEXITCODE -ne 0) { throw 'Clipboard PNG self-test failed' }
    $result = & (Join-Path $helpers 'SC_PProCmd.exe') --selftest
    if ($LASTEXITCODE -ne 0 -or $result -notcontains 'SELFTEST_OK') { throw 'Premiere command self-test failed' }

    $exporter = Join-Path $helpers 'SC_ExportMogrt.exe'
    $reply = & $exporter
    if ($LASTEXITCODE -ne 1 -or ($reply | ConvertFrom-Json).message -ne 'Missing savedDir argument') {
        throw 'Unexpected MOGRT argument handling'
    }
    # Exercise file handling without invoking an export or opening an Adobe dialog.
    $type = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($exporter)).GetType('SCExportMogrt.Program')
    $flags = [Reflection.BindingFlags]'NonPublic,Static'
    $stem = $type.GetMethod('SanitizeFileStem', $flags).Invoke($null, @(' My:Clip*.. '))
    if ($stem -ne 'MyClip') { throw 'Invalid MOGRT name' }
    [IO.File]::WriteAllText((Join-Path $fixture 'MyClip.mogrt'), 'truncated')
    $next = $type.GetMethod('PickUniqueStem', $flags).Invoke($null, [string[]]@($fixture, $fixture, $stem))
    if ($next -ne 'MyClip 2') { throw 'MOGRT file collision' }
    $complete = $type.GetMethod('IsCompleteMogrtZip', $flags)
    if ($complete.Invoke($null, [string[]]@((Join-Path $fixture 'MyClip.mogrt')))) { throw 'Truncated file accepted' }

    Add-Type -AssemblyName System.Drawing
    $source = Join-Path $fixture 'test source.png'
    $target = Join-Path $fixture 'result.png'
    $image = [Drawing.Bitmap]::new(40, 30)
    try { $image.Save($source, [Drawing.Imaging.ImageFormat]::Png) } finally { $image.Dispose() }
    & (Join-Path $helpers 'SC_ThumbGen.exe') $source $target 32 24
    if ($LASTEXITCODE -ne 0) { throw "Windows thumbnail generation failed ($LASTEXITCODE)" }
    $image = [Drawing.Bitmap]::FromFile($target)
    try {
        if ($image.Width -lt 1 -or $image.Height -lt 1 -or $image.RawFormat.Guid -ne [Drawing.Imaging.ImageFormat]::Png.Guid) {
            throw 'Invalid thumbnail'
        }
    } finally { $image.Dispose() }
    Write-Host 'All four helper checks passed.'
} finally {
    Remove-Item -LiteralPath $fixture -Recurse -Force
}
