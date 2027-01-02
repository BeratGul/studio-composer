# Studio Composer — Project Context

## Overview

**Studio Composer** (`com.studio.StudioComposer`) is a standalone Adobe CEP extension for **Adobe Premiere Pro (`PPRO`)** and **Adobe After Effects (`AEFT`)**. It provides a dark Spectrum-styled asset browser, an interactive audio/video/MOGRT preview system, timeline insertion and track actions, a contextual **Edit** inspector, and **Settings** management.

- **Active Extension Root:** `C:\Program Files\Common Files\Adobe\CEP\extensions\com.studio.StudioComposer`
- The Windows helpers support clipboard images, shell thumbnails, Premiere commands and MOGRT export. See [helper source and provenance](support_files/README.md).

## Workspace Inventory

- **Root:**
  - `.debug` — CEP remote debugging ports (`PPRO`: `8095`, `AEFT`: `8096`)
  - `mimetype`
  - `AGENTS.md` — Auto-loaded project rules and non-negotiable guardrails
  - `PROJECT_CONTEXT.md` — Product scope, file inventory, data paths, and preferences
  - `ARCHITECTURE.md` — IPC, audio/WebGL2 pipelines, state persistence, and UI modules
  - `CONVENTIONS.md` — Code style, zero-build verification, and live CDP workflow
  - `CSXS/manifest.xml`
  - `.github/workflows/verify.yml` — Windows checks and release artifacts
- **`client/`** (CEP Chromium renderer):
  - `index.html` — Shell markup (Browse / Edit / Settings tabs, dock, `#contextMenu`, modals)
  - `styles.css` — Spectrum dark themes, card/dock layout, waveform & range styling, menus
  - `app.js` — Panel composition, event binding order and startup
  - `core/`, `audio/`, `library/`, `timeline/`, `ui/`, `preview/`, `edit/` — [Feature modules and ownership](ARCHITECTURE.md)
  - `hostContext.js` (`SCHostContext`) — Host app detection (`PPRO` / `AEFT`)
  - `stringSanitizer.js` (`SCStringSanitizer`) — Path, name, and display-string sanitization
  - `assetStorageManager.js` (`SCAssetStorageManager`) — Dual-tier path helpers (`getDualTierPaths`, `compareAudioQuality`)
  - `categoryTreeState.js` (`SCCategoryTreeState`) — Tree/category hierarchy helpers
  - `cepBridge.js` (`SCCepBridge`) — CEP `evalScript` and Node helper bridge
  - `aepTools.js` (`SCAepTools`) — Template metadata extraction and sequence preparation
  - `previewPlayer.js` (`SCPreviewPlayer`) — WebCodecs + single shared WebGL2 preview renderer
  - `clipboardImage.js` — System clipboard image paste support (`SC_Clipboard.exe`)
  - `colorPicker.js` — Custom color picker UI
  - `xmpMarker.js` (`SCXmpMarker`) — Fast RIFF `_PMX` XMP chunk reader & `<x:xmpmeta>` marker scanner
  - `timelineSaver.js` (`SCTimelineSaver`) — Timeline drag-to-save `.prproj` + `.scmeta.json` sidecar helper
  - `watcher.js` (`SCWatcher`) — Native recursive `fs.watch` for live Browse library folder auto-refresh (zero host Project Panel bin mutations)
  - `configSync.js` (`SCConfigSync`) — Shared library settings, cross-host merges, file locking and atomic saves
  - `updateChecker.js` (`SCUpdateChecker`) — Deferred GitHub Releases update checker powering top `#updateBanner` and `Preferences > General > Updates`
  - `fonts/` — Bundled `Adobe Clean` OTF fonts
- **`jsx/`** (Adobe ExtendScript — strict ES3):
  - `hostscript.jsx` — Host PPRO/AEFT timeline, sequence, bin, effect, and nesting actions
  - `sc-browser-ppro.jsx` — Premiere Pro helper/inspection script
- **`support_files/`**:
  - `pngExport.epr`, `SC Captions Compressed.epr`
  - `build.ps1` and C# sources for `SC_Clipboard`, `SC_PProCmd`, `SC_ExportMogrt` and `SC_ThumbGen`
- The optional Asset Pack installs Essential Sound Effects in local app data. No sound library ships in the extension. Migration includes references in category file lists and folder attachments, even if the pack has not been installed yet.
- **`installer/`**:
  - StudioComposerInstaller.csproj builds the Windows WPF manager (C# 14, net48). App and InstallerCore provide startup and shared settings. Detection, Updates, Staging, FileOps, PackageValidation, ExtensionInstall, AssetPackInstall, PackRecovery and AssetPackDownload handle installation. MainWindow, ManagerOperations, ManagerDialogs, Controls, WindowsInterop, Theme.xaml, Theme.cs and ProductIcons implement the UI. Use build.ps1 for the EXE and package.ps1 for the tested runtime ZIP.
- **`tests/`**:
  - `check.ps1` — Local and portable verification entry point
  - `verify.js` — Regression checks and host-script simulations. `installedPack.js` checks the optional full library.
  - `panelHarness.js`, `panel.test.js`, `workflows.test.js`, `safety.test.js` — Isolated panel fixtures, workflows, audio and update checks
  - `browser-smoke.js`, `browser-layout.js`, `browser-interactions.js` — Headless browser checks of both Adobe panel layouts
  - `startup-load.test.js`, `video-load.test.js` — Initial indexing, GPU resource lifetimes and cache limits
  - `video-browser.js` — Optional Windows VP8/VP9 test with FFmpeg, WebCodecs and WebGL2 pixel readback
  - `audio-load.test.js`, `library-load.test.js` — Concurrent audio requests, cache lifetime, waveform boundaries and multi-folder filtering under load
  - `premiere.test.js`, `aep.test.js` — Premiere bundle behavior, AE point data and ZIP handling
  - `installer-safety.ps1`, `InstallerSafety.cs` — Compiled installer, WPF controls, temporary installs and loopback downloads
  - `config-integration.js`, `helpers.ps1`, `package.js` — Disk, live panel synchronization, contention, large-profile benchmark, compiled helpers and ZIP checks

## Persistent OS Data Paths

- **`%LOCALAPPDATA%\StudioComposer\`**:
  - `library-config-v2.json` — Main config, category order (`categoryOrder`), audio marks (`audioMarkersMap`, `audioInOutMap`), preferences
  - `asset-pack-tree.json` — Asset Pack tree state (auto-migrated from legacy `starter-pack-tree.json`)
  - `Essential Sound Effects\` — 1,066 WAV files across 38 folders
  - `AssetPack\Library\` (`manifest.json`, `media\`, `mogrts\`, `sequences\`, `fonts\`) & `AssetPack\Previews\` (`.webm`), with silent NTFS junction `StarterPack -> AssetPack` for legacy `.prproj` compatibility
  - `Previews\waveform-svg-cache-v2.json` — Cached stereo/mono waveform SVG paths
  - `RenderReceipts\` — Local records of generated audio files eligible for cleanup
  - `Previews\MogrtThumbs\`, `Previews\VideoThumbs\`, `Previews\Rendered\`, `Previews\PatchedMogrts\`, `Previews\AeExtracted\`
- **`%APPDATA%\StudioComposer\MyLibrary\`** — User library root (`USER_DATA` resolved via `cep.getSystemPath("userData")`)

## Key Capabilities

- **Browse Tab:** Category/folder sidebar (labels, focus mode, freely reorderable categories with `My Library` on top by default and optional `Asset Pack` collapsed on initial launch containing `Titles & Typography`, `Transitions`, `Graphic Components`, and `SFX > Essential Sound Effects`; per-folder `Watch Folder` / blue `Stop Watching` with right-aligned eye icons), search/filter bar, virtualized/cached media grid, favorites on top, WebM WebGL2 video hover/autoplay previews, stereo audio cards with XMP/custom markers and In/Out visual dimming.
- **Audio Dock & Transform Controls:** Play/Pause, `Space` toggle, click/drag scrub, draggable In/Out handles plus middle `.waveform-range-grabber`, Pitch shifter (`#pitchSlider`), Reverse (`#chkReverseAudio`), Muted/Volume slider (`73px` exact integer grid + `Shift` fine mode), and Add/Insert to timeline or native drag-and-drop.
- **Contextual Selection Dock & Edit Tab:** Timeline context polling; `#btnDockUnnest` (with single-step native Undo) and `#btnDockDuplicate` visible for Nested Sequences (`tl.hasNestedSeq`); Edit inspector renders active clip controls (hiding redundant auto-generated `"Colors"` section on single-clip selection when another section already exposes a `Color` control).
- **Preferences Screen (Adobe Premiere Pro vertical sidebar: `General`, `Adding media`, `Paster`, `Watcher`, `Storage`):**
  - **General:** Playback & Browse checkboxes (`#chkStopPreviewInactive`, `#chkFavoritesOnTop`, `#chkDynamicWaveformVolume`, `#chkAutoSwitchTabs` — all default `true`), Asset Pack restore (`#btnResetToDefault`, `#hiddenAssetPackCount`).
  - **Adding media:** Audio placement checkboxes (`#chkApplyVolumeOnAdd`, `#chkAddFromMarker`), radio group with live hint for Footage import (`link_original` / `copy_to_project`).
  - **Paster:** Master enable checkbox (`#chkPasterEnabled`, hides Copy Frame / Paste Image footer controls when off), Show notification on copy and paste (`#chkPasterShowToasts`), host-specific Copy Frame options (`#chkPasterUseEpr` in PPRO, `#chkPasterCopySelectedLayers` in AEFT), and Save location (`project_folder` / `custom_folder` + picker); pasted images save as sequential `image_001.png`, `image_002.png`, ...
  - **Watcher:** Master Browse watch checkbox (`#chkWatchBrowseFolders`), Auto-watch newly added folders (`#chkAutoWatchNewFolders`), Show notifications (`#chkWatchShowToasts`), interactive Watched Folders table (`#watchBrowseFoldersList` with per-folder checkbox + status + Explorer reveal), Ignored files (`#watchIgnorePatternsInput` + `#btnWatchIgnoreReset`).
  - **Storage:** Live Disk Usage table & total (`#storageTotalInfo`, `#previewCacheInfo`, `#renderedAudioInfo`, `#patchedMogrtInfo`, `#aeExtractedInfo`) with Rebuild/Delete/Clear/Reveal actions, plus Save location radio groups for Waveform previews (`local_cache` / `media_folder`) and Rendered audio (`local_cache` / `media_folder` / `project_folder`).
