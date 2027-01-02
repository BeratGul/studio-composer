# Prefer an installed SDK. Support dotnet-install's per-user directory without changing PATH permanently.
function Get-ManagerSdk {
    $local = Join-Path $env:USERPROFILE '.dotnet\dotnet.exe'
    $system = Get-Command dotnet.exe -ErrorAction SilentlyContinue | Select-Object -First 1
    foreach ($path in @($system.Source, $local)) {
        if ($path -and (Test-Path -LiteralPath $path) -and ((& $path --list-sdks) -match '^1[0-9]\.')) {
            return $path
        }
    }
    throw 'Install .NET 10 SDK for Windows x64 to build Studio Composer Manager.'
}
