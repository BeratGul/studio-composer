# Studio Composer

Standalone Adobe CEP extension (`com.studio.studiocomposer`) for **Adobe Premiere Pro (24.0+)** and **Adobe After Effects (24.0+)** on Windows.

## Features

- **Browse Library:** Virtualized category/folder sidebar with color labels, focus mode, drag-and-drop category reordering (`My Library` on top by default, unified `Asset Pack` collapsed on initial launch), search/filtering, and favorites on top.
- **Previews & Audio Engine:** WebCodecs + shared WebGL2 preview player for `.webm` / MOGRT / video assets, stereo audio waveform cards with RIFF `_PMX` XMP & custom markers, In/Out range trimming, lazy pitch-shift & reverse rendering, and exact-grid volume control.
- **Timeline Workflows:** Direct timeline insertion and native drag-and-drop, Timeline Drag-to-Save (`.prproj` + `.scmeta.json` sidecar), Multi-Unnest with upper-track shifting and single-step native Undo, and contextual **Edit** inspector.
- **Watcher:** Native recursive `fs.watch` for live Browse folder auto-refresh with per-folder `Watch Folder` / `Stop Watching` controls and zero host Project Panel bin mutations.
- **Paster:** Copy current frame to clipboard (Premiere QE/EPR or After Effects selected-layers capture) and paste clipboard images to disk as sequential `image_001.png`, `image_002.png`, ... directly onto the timeline.
- **Preferences:** Premiere Pro–styled sidebar (`General`, `Adding media`, `Paster`, `Watcher`, `Storage`) with live hints and cache storage management.

## Installation (Windows)

### Option 1: Studio Composer Manager (Recommended)

Download and run `StudioComposerInstaller.exe` from [Releases](https://github.com/BeratGul/studio-composer/releases/latest) (or rebuild from source using the .NET 10 SDK and `powershell -NoProfile -ExecutionPolicy Bypass -File installer\build.ps1`).

- **One-click cloud install:** Clicking **Install** on **Studio Composer** or **Asset Pack** (or **Install All**) automatically downloads and verifies Studio Composer and the optional Asset Pack from separate GitHub Releases with live progress and SHA-256 checksum verification (local `.zip`/folder next to the `.exe` still takes priority if present).
- For a custom ZIP URL, enter the publisher's 64-digit SHA-256 in the installer. For a custom installer manifest set `extensionSha256` or `assetPackSha256` alongside each URL. Missing or invalid checksums stop the download. Local ZIP and folder imports remain available.
- A failed rollback may leave a `.sc-backup-<id>` directory in the extension folder. Keep it for recovery. Later operations leave these directories and older `.sc-backup` copies alone.
- **Automatic updates** check published GitHub Releases on startup. Unreleased commits do not trigger a notification. The panel launches the manager shipped with the installed release from a local copy. Use the [current manager](https://github.com/BeratGul/studio-composer/releases/latest/download/StudioComposerInstaller.exe) for both downloads. Older standalone installers may point to retired links.

### Option 2: Manual Installation

1. Place this repository at:
   ```text
   C:\Program Files\Common Files\Adobe\CEP\extensions\com.studio.StudioComposer
   ```
2. Enable unsigned CEP extensions in Windows Registry (`REG_SZ` value `PlayerDebugMode` = `1`):
   ```powershell
   foreach ($v in @("11", "12")) {
       New-Item -Path "HKCU:\Software\Adobe\CSXS.$v" -Force | Out-Null
       Set-ItemProperty -Path "HKCU:\Software\Adobe\CSXS.$v" -Name "PlayerDebugMode" -Value "1" -Type String
   }
   ```
3. Restart Premiere Pro or After Effects and open **Window > Extensions > Studio Composer**.

**Sound effects** are part of the optional **Asset Pack**. Install it in the Studio Composer installer, then open **Asset Pack > SFX > Essential Sound Effects** in the panel. The extension on its own contains no WAV files. Your own media folders work independently.

## Development and verification

See [the module map](ARCHITECTURE.md), [the project inventory](PROJECT_CONTEXT.md) and [development conventions](CONVENTIONS.md). The panel runs directly from `client/index.html`. Keep the nested client folders intact.

On Windows, use PowerShell 5.1, Node 24, the .NET 10 SDK (x64), the .NET Framework compiler and Chrome or Edge. Set `CHROME_PATH` if the browser lives outside its usual directory. The first command uses a disposable profile. The second adds the local full library checks and uses Adobe's bundled Node by default.

```powershell
.\tests\check.ps1 -Portable -Node node.exe
.\tests\check.ps1
```

The checks rebuild four helpers outside the extension, check JavaScript syntax, run the real feature modules, exercise both simulated Adobe hosts in a browser, test concurrent config writes and run the regression suite. The browser checks use a simulated CEP bridge and a timer for animation frames. For end-to-end testing in Premiere Pro or After Effects, see [the live checklist](CONVENTIONS.md).

### Sharing a library between Adobe panels

Open panels follow changes to the shared library and preferences automatically. Edits to different items merge. If two panels change the same setting before synchronization, the last save wins and the panel displays a conflict notice. A busy panel retries in the background. Leave it open until the other writer finishes. Closing both applications while the file is still locked can discard a pending change.

### Local release build

Start with a clean Git checkout. Choose an empty output folder outside the repository.

```powershell
.\installer\package.ps1 -Portable -Node node.exe -OutputDirectory ..\studio-composer-build
```

The script exports the exact commit, compiles the installer and helper programs, runs the checks, and verifies the expanded ZIP. It writes `StudioComposer.zip`, `StudioComposerInstaller.exe` and `build.json` with the commit, version and SHA-256 hashes. Omit `-Portable` to include the installed library tests. Neither build uploads anything.

[Windows CI](.github/workflows/verify.yml) runs the portable package command on pushes, pull requests and manual runs. Pushes and manual runs retain build artifacts for review. Public distribution remains a separate, explicit operation. `installer/publish-update.ps1` builds a new version and publishes the installer, ZIP and update manifest together on GitHub Releases. The manifest pins the extension ZIP and the separate Asset Pack index to their respective release tags.

### Asset Pack releases

Choose **Install Asset Pack** in Studio Composer Manager. It downloads up to three numbered parts in parallel from [the Asset Pack release](https://github.com/BeratGul/studio-composer/releases/tag/assets-v1.0), verifies each SHA-256 and joins the parts in order. It checks the complete ZIP before extraction. Allow space for the parts plus the ZIP, then the ZIP plus extracted content. Interrupted downloads remain under `%LOCALAPPDATA%\StudioComposer\.pack-downloads` for the next attempt. Successful assembly removes the parts.

Manager keeps unrecognized and changed pack files in %LOCALAPPDATA%\StudioComposer\Pack Recovery. Older packs without a file inventory are preserved in full during their first upgrade or removal. Review those files before deleting them to reclaim disk space. The pack menu can clear interrupted downloads.

To prepare a replacement pack, run `node installer/asset-pack.js <zip> <new-output-directory> <trusted-zip-sha256>`. Publish all numbered files and `asset-pack.json` under a new `assets-vX.Y` tag with `--latest=false`. Verify the public files against the index and keep the extension as Latest. Set the new tag and full ZIP hash in `installer/publish-update.ps1` and the fallback in `InstallerCore.cs`. Existing managers read the pack reference from the latest extension's update manifest. Reuse the same pack release for ordinary extension updates.
