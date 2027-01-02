param([switch]$Prototype)
$ErrorActionPreference = 'Stop'
$project = Join-Path $PSScriptRoot 'InstallerSafety.csproj'
$framework = if ($Prototype) { 'net10.0-windows' } else { 'net48' }
if (!(Test-Path (Join-Path $PSScriptRoot '..\installer\StudioComposer.ico'))) {
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot '..\installer\build.ps1')
    if ($LASTEXITCODE) { throw 'Cannot prepare installer icon' }
}
. (Join-Path $PSScriptRoot '..\installer\sdk.ps1')
& (Get-ManagerSdk) build $project -c Release "-p:Prototype=$($Prototype.IsPresent)" --source https://api.nuget.org/v3/index.json
if ($LASTEXITCODE) { throw 'Cannot build installer tests' }
& (Join-Path $PSScriptRoot "bin\Release\$framework\InstallerSafety.exe")
if ($LASTEXITCODE) { throw 'Installer safety checks failed' }
