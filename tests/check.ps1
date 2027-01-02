# Run from PowerShell 5.1. The default also checks the locally installed full Asset Pack.
[CmdletBinding()]
param(
    [switch]$Portable,
    [string]$Node = 'C:\Program Files\Adobe\Adobe Creative Cloud Experience\libs\node.exe',
    [string]$HelperDirectory
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$nodePath = (Get-Command $Node -CommandType Application | Select-Object -First 1).Source
function Invoke-NodeCheck([string[]]$Arguments) {
    & $nodePath @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Node check failed with exit code $LASTEXITCODE for $Arguments" }
}
$buildHere = -not $HelperDirectory
if ($buildHere) {
    $HelperDirectory = Join-Path ([IO.Path]::GetTempPath()) ("sc-check-" + [Guid]::NewGuid().ToString('N'))
} else {
    $HelperDirectory = (Resolve-Path -LiteralPath $HelperDirectory).Path
}
Push-Location -LiteralPath $root
try {
    if ($buildHere) { & .\support_files\build.ps1 -OutputDirectory $HelperDirectory }
    & .\tests\helpers.ps1 -HelperDirectory $HelperDirectory
    & .\tests\installer-safety.ps1
    Get-ChildItem -LiteralPath 'client','tests' -Filter '*.js' -Recurse -File | ForEach-Object {
        Invoke-NodeCheck @('--check', $_.FullName)
    }
    $behavior = @(Get-ChildItem -LiteralPath 'tests' -Filter '*.test.js' -File | Sort-Object Name | ForEach-Object { $_.FullName })
    Invoke-NodeCheck (@('--test', 'tests/browser-smoke.js') + $behavior)
    Invoke-NodeCheck @('tests/config-integration.js')
    $verification = @('tests/verify.js', '--helper-dir', $HelperDirectory)
    if ($Portable) { $verification += '--portable' }
    Invoke-NodeCheck $verification
} finally {
    Pop-Location
    if ($buildHere -and (Test-Path -LiteralPath $HelperDirectory)) {
        Remove-Item -LiteralPath $HelperDirectory -Recurse -Force
    }
}
