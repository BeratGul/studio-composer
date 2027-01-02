# Build from checked-in C# into a separate directory. Keep installed helpers untouched.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$OutputDirectory
)

$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw "C# compiler missing at $compiler" }
$dir = [IO.Directory]::CreateDirectory($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDirectory)).FullName
if ($dir.TrimEnd('\') -eq $PSScriptRoot.TrimEnd('\')) { throw 'Choose a separate build directory.' }
foreach ($name in 'SC_PProCmd', 'SC_ExportMogrt', 'SC_ThumbGen', 'SC_Clipboard') {
    $dest = Join-Path $dir "$name.exe"
    $source = Join-Path $PSScriptRoot "$name.cs"
    & $compiler /nologo /noconfig /target:exe /optimize+ /platform:x64 /codepage:65001 /warn:4 /reference:System.dll /reference:System.Core.dll /reference:System.Drawing.dll /reference:System.Windows.Forms.dll "/out:$dest" $source
    if ($LASTEXITCODE -ne 0) { throw "Failed to compile $name" }
    Write-Host "Built $name.exe"
}
