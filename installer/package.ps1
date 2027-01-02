# Build and test a committed snapshot. This command has no upload or release step.
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$OutputDirectory,
    [string]$Node = 'C:\Program Files\Adobe\Adobe Creative Cloud Experience\libs\node.exe',
    [switch]$Portable
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$repo = Split-Path $PSScriptRoot -Parent
$dest = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDirectory)
if (Test-Path -LiteralPath $dest) {
    if (-not (Test-Path -LiteralPath $dest -PathType Container) -or (Get-ChildItem -LiteralPath $dest -Force)) {
        throw 'Choose an empty output directory.'
    }
}

$sha = git -C $repo rev-parse --verify HEAD
if ($LASTEXITCODE -ne 0 -or $sha -notmatch '^[0-9a-f]{40}$') { throw 'Cannot resolve the source commit.' }
function Assert-CleanSnapshot {
    $status = git -C $repo status --porcelain=v1 --untracked-files=all
    if ($LASTEXITCODE -ne 0 -or $status) { throw 'Commit or set aside pending changes before packaging.' }
    $current = git -C $repo rev-parse --verify HEAD
    if ($LASTEXITCODE -ne 0 -or $current -ne $sha) { throw 'HEAD changed during packaging.' }
}
Assert-CleanSnapshot

$temp = Join-Path ([IO.Path]::GetTempPath()) ("sc-package-" + [Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($temp)
try {
    $source = Join-Path $temp 'source'
    $archive = Join-Path $temp 'source.zip'
    $stage = Join-Path $temp 'runtime'
    $artifacts = Join-Path $temp 'artifacts'
    $helpers = Join-Path $stage 'support_files'
    $zip = Join-Path $artifacts 'StudioComposer.zip'
    [void][IO.Directory]::CreateDirectory($helpers)
    [void][IO.Directory]::CreateDirectory($artifacts)

    & git -C $repo archive --format=zip "--output=$archive" $sha -- CSXS client jsx support_files .debug mimetype installer tests
    if ($LASTEXITCODE -ne 0) { throw 'Cannot export the committed sources.' }
    [IO.Compression.ZipFile]::ExtractToDirectory($archive, $source)
    $manifest = [xml][IO.File]::ReadAllText((Join-Path $source 'CSXS\manifest.xml'))
    $version = [string]$manifest.ExtensionManifest.ExtensionBundleVersion
    if ($version -notmatch '^\d+\.\d+\.\d+(\.\d+)?$') { throw 'Unexpected bundle version.' }

    foreach ($item in 'CSXS','client','jsx','.debug','mimetype') {
        Copy-Item -LiteralPath (Join-Path $source $item) -Destination $stage -Recurse -Force
    }
    Get-ChildItem -LiteralPath (Join-Path $source 'support_files') -Filter '*.epr' -File |
        Copy-Item -Destination $helpers
    & (Join-Path $source 'support_files\build.ps1') -OutputDirectory $helpers
    & (Join-Path $source 'installer\build.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'Installer build failed.' }
    Copy-Item -LiteralPath (Join-Path $source 'installer\StudioComposerInstaller.exe') -Destination $artifacts
    Copy-Item -LiteralPath (Join-Path $artifacts 'StudioComposerInstaller.exe') -Destination $helpers
    & (Join-Path $source 'tests\check.ps1') -Node $Node -HelperDirectory $helpers -Portable:$Portable

    $stamp = [ordered]@{
        version = $version
        commit = $sha
        builtAt = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ')
    }
    $utf8 = [Text.UTF8Encoding]::new($false)
    [IO.File]::WriteAllText((Join-Path $stage 'client\version.json'), ($stamp | ConvertTo-Json -Compress), $utf8)
    [IO.Compression.ZipFile]::CreateFromDirectory($stage, $zip, [IO.Compression.CompressionLevel]::Optimal, $false)
    $expanded = Join-Path $temp 'verify'
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $expanded)
    & $Node (Join-Path $source 'tests\package.js') $expanded $sha
    if ($LASTEXITCODE -ne 0) { throw 'Runtime archive verification failed.' }
    $stamp.extensionSha256 = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $stamp.installerSha256 = (Get-FileHash -LiteralPath (Join-Path $artifacts 'StudioComposerInstaller.exe') -Algorithm SHA256).Hash.ToLowerInvariant()
    [IO.File]::WriteAllText((Join-Path $artifacts 'build.json'), ($stamp | ConvertTo-Json), $utf8)
    Assert-CleanSnapshot
    [void][IO.Directory]::CreateDirectory($dest)
    foreach ($artifact in Get-ChildItem -LiteralPath $artifacts -File) {
        [IO.File]::Copy($artifact.FullName, (Join-Path $dest $artifact.Name), $false)
    }
    Write-Host "PACKAGED_OK commit=$sha sha256=$($stamp.extensionSha256)"
} finally {
    Remove-Item -LiteralPath $temp -Recurse -Force
}
