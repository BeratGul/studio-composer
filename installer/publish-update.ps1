# Publish the verified installer, runtime and update manifest together on GitHub.
# For an offline build use installer\package.ps1 instead.
[CmdletBinding()]
param(
    [string]$Node = 'C:\Program Files\Adobe\Adobe Creative Cloud Experience\libs\node.exe'
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path $PSScriptRoot -Parent

$AssetPackTag = 'assets-v1.0'
$AssetPackSha256  = '8dcc2e768a986f038874541ad35cc95141524ae24aac52a871a7bc4ad665614a'
$GitHubRepo       = 'BeratGul/studio-composer'

$tmp = Join-Path ([IO.Path]::GetTempPath()) ("sc-publish-" + [Guid]::NewGuid().ToString('N'))
try {
    & (Join-Path $PSScriptRoot 'package.ps1') -OutputDirectory $tmp -Node $Node
    $info = [IO.File]::ReadAllText((Join-Path $tmp 'build.json')) | ConvertFrom-Json
    $version = $info.version
    $tag = "v$version"
    $commitSha = $info.commit
    $builtAt = $info.builtAt
    $commitMsg = git -C $repoRoot log -1 --pretty=%s $commitSha
    if ($LASTEXITCODE -ne 0) { throw 'Cannot read the release commit.' }
    $zipSha256 = $info.extensionSha256
    $zipPath = Join-Path $tmp 'StudioComposer.zip'
    $exePath = Join-Path $tmp 'StudioComposerInstaller.exe'
    $manifestOut = Join-Path $tmp 'update-manifest.json'
    if ((Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash -ne $zipSha256 -or
        (Get-FileHash -LiteralPath $exePath -Algorithm SHA256).Hash -ne $info.installerSha256) {
        throw 'Release artifact changed since verification.'
    }
    $null = Get-Command gh -ErrorAction Stop
    # Fail before publishing the manager if the referenced release is incomplete.
    $pack = gh release view $AssetPackTag --repo $GitHubRepo --json isDraft,assets | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or !$pack -or $pack.isDraft) { throw 'Publish the Asset Pack first.' }
    $indexUrl = "https://github.com/$GitHubRepo/releases/download/$AssetPackTag/asset-pack.json"
    $index = Invoke-RestMethod -Uri $indexUrl -TimeoutSec 30
    if ($index.sha256 -ne $AssetPackSha256 -or !$index.parts.Count) { throw 'Unexpected Asset Pack index.' }
    for ($i = 0; $i -lt $index.parts.Count; $i++) {
        $name = 'AssetPack.zip.{0:000}' -f ($i + 1)
        $asset = $pack.assets | Where-Object { $_.name -eq $name }
        if (!$asset -or $asset.size -ne $index.parts[$i].size -or $asset.digest -ne ('sha256:' + $index.parts[$i].sha256)) {
            throw "Missing or inconsistent release asset: $name"
        }
    }
    $manifestJson = [ordered]@{
        version         = $version
        commit          = $commitSha
        builtAt         = $builtAt
        summary         = $commitMsg
        releaseUrl      = "https://github.com/$GitHubRepo/releases/tag/$tag"
        extensionUrl    = "https://github.com/$GitHubRepo/releases/download/$tag/StudioComposer.zip"
        extensionSha256 = $zipSha256
        installerSha256 = $info.installerSha256
        assetPackManifestUrl = $indexUrl
        assetPackSha256 = $AssetPackSha256
    } | ConvertTo-Json -Depth 4
    [IO.File]::WriteAllText($manifestOut, $manifestJson, [Text.UTF8Encoding]::new($false))

    # Do not overwrite an existing release or change its hashes.
    gh release create $tag "$exePath" "$zipPath" "$manifestOut" --repo $GitHubRepo --target $commitSha --title "Studio Composer $tag" --notes "$commitMsg"
    if ($LASTEXITCODE -ne 0) { throw "GitHub release creation failed. Check the tag and any draft before retrying." }

    Write-Host "PUBLISHED_OK version=$version commit=$($commitSha.Substring(0,7)) zipSha256=$zipSha256"
} finally {
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force }
}
