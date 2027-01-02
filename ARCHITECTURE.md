# Studio Composer — Architecture

## Panel startup and ownership

`client/index.html` loads the shared browser libraries, the feature scripts, then `client/app.js`. Each feature registers a constructor on a temporary `window.SCPanelFactories` object. This preserves CEP classic scripts, file URLs and mixed Node contexts. Opening the panel requires no bundler, package installation or network access.

`createPanel` instantiates each feature once, in dependency order. It freezes the top-level references. Mutable model data belongs to that panel instance. Startup removes the temporary registry, restores preferences, binds listeners in the original order and defers the first scan until the first paint. Both the browser and the Node fixture use the same constructors.

| Directory | Main entry points | Responsibilities |
| --- | --- | --- |
| `core/` | `environment.js`, `state.js`, `configStore.js`, `eventBus.js`, `fileIO.js`, `updates.js` | Host capabilities, paths, per-panel state, settings, CEP subscriptions, atomic file writes and update UI |
| `audio/` | `audioEngine.js`, `audioRenderer.js`, `waveform.js`, `markers.js` | Playback, export, decode queue, timecode and XMP marks. Pointer input lives in `controls.js` and `waveformGestures.js`. |
| `library/` | `catalog.js`, `libraryScanner.js`, `assetPack.js`, `cacheManager.js`, `categoryManager.js`, `folderWatch.js` | Scan user roots, append optional pack media, rebuild indexes, manage cached waveforms and track folder changes. Rename, removal, reparenting and filtering have separate modules. |
| `timeline/` | `hostOperations.js`, `placement.js`, `dragDrop.js`, `dropTarget.js`, `premiereCommands.js` | Place assets, manage outbound drags and incoming drops, and coordinate the Premiere command helper. Clipboard and template handling live here too. |
| `ui/` | `dom.js`, `preferences.js`, `contextMenu.js`, `gridRenderer.js`, `treeRenderer.js` | DOM references, preferences, menus, virtualization, selection, cards, shortcuts and dialogs |
| `preview/` | `video.js`, `thumbnails.js`, `focus.js` | Video lifecycle, thumbnail queues, visibility handling and resource cleanup |
| `edit/` | `editor.js`, `inspector.js`, `propertyQueue.js` | Host selection, tab switching, property controls, ordered and coalesced host writes |

### Dependencies and lifetime

- The composition root wires features and startup only. Read an earlier feature's stable methods at construction. Resolve calls to later features inside event handlers, after composition has finished. Keep changing values behind getters or owner methods.
- `core/eventBus.js` tracks CEP subscriptions and unregisters each handler from the same bridge on unload. DOM handlers stay with the feature that implements them.
- `core/configStore.js` maps the model to persisted fields. The shared `configSync.js` library owns disk coordination and merge rules. Never persist OS handles, decoded audio, DOM references or transient drag state.
- `library/cacheManager.js` merges the supported cache locations and owns the waveform cache. Scanning passes valid keys and offline roots to the cache for pruning. A marker write can migrate an entry when the media file's timestamp changes. A storage switch waits for its queued snapshot. Only a confirmed local commit permits removal of the previous media cache. Closing skips completed timer writes.
- The optional pack index tracks file identity, size and timestamps. A changed tree invalidates both cached JSON and the index, including a previous sounds-only build. A missing focused folder returns the tree to the full library.
- `library/libraryScanner.js` checks direct and attached files with a single metadata lookup on success. It tracks normalized child paths in a set while merging virtual folders.
- `library/filters.js` builds category and folder sets once per selection. Each asset checks its path boundaries and virtual ancestors. Variant children still require the exact parent selection.
- `audio/waveform.js` shares a pending decode by normalized path, size and modification time. Watcher invalidation and closing the panel prevent late jobs from repopulating the cache. Waveform columns use proportional sample boundaries across the full clip. Existing cached SVGs keep their original shape until regenerated.
- `audio/audioRenderer.js` checks the Reverse URL cache again after awaiting decode. Replacing or evicting a URL revokes it. The unload handler releases remaining URLs and blocks new ones.
- `library/catalog.js` owns media classification, sorting, normalized watch paths and file keys. Both scanners use these helpers. `library/cacheManager.js` defines the waveform key used by playback, analysis and the watcher.
- `ui/preferences.js` applies loaded preferences after configuration is ready. `ui/gridRenderer.js` owns the mounted cards and layout of variant popovers. Cards receive variant controls at creation. Tree rows, drag previews and cards use `ui/icons.js` for asset icons.
- `timeline/hostOperations.js` tracks per-panel host activity, the progress overlay and paint scheduling. Each command sets its own flag and clears it on completion. Selection polling, shortcuts and folder refresh use the shared busy checks.
- Test new behavior with `tests/panelHarness.js`. Its fixture supports isolated host, filesystem and DOM boundaries. The browser tests load the panel through the actual HTML entry point in a temporary copy. They capture the composed panel during startup and exercise both host layouts with a simulated CEP bridge. Premiere tests execute the full JSX bundle in a VM with instrumented tracks and event handlers.

## IPC & Host Bridge

```
client/app.js + modules (CEP Chromium / Node enabled)
   |-- cepBridge.js (evalScript JSON payloads) --> jsx/hostscript.jsx + jsx/sc-browser-ppro.jsx (ES3)
   |-- child_process / fs -----------------------> support_files/SC_ThumbGen.exe, SC_PProCmd.exe, SC_ExportMogrt.exe, SC_Clipboard.exe
   '-- HTTP / WebCodecs / Web Audio / WebGL2 ----> previewPlayer.js + AudioContext + local %LOCALAPPDATA% caches
```

- **Host Context (`client/hostContext.js` / `SCHostContext`):** Distinguishes Premiere Pro (`PPRO`) and After Effects (`AEFT`) behavior across insertion, timeline polling, and Edit tab inspection.
- **Asset Storage (`client/assetStorageManager.js` / `SCAssetStorageManager`):**
  - `getDualTierPaths()` separates Asset Pack (`%LOCALAPPDATA%\StudioComposer\AssetPack\`, with automatic migration and silent NTFS junction from legacy `StarterPack\`) from User Data (`%APPDATA%\StudioComposer\MyLibrary\`).
  - `compareAudioQuality()` resolves lossless/higher-quality dual-tier matches.
- `client/aepTools.js` parses templates, prepares sequence media references and extracts After Effects assets. `client/timeline/premiereCommands.js` owns the Premiere helper processes.

## Audio engine in `client/audio/` and `client/xmpMarker.js`

### 1. Smooth Gain & Dynamic Waveform Visuals
- **Gain Smoothing (`ensurePreviewGainNode`, `rampPreviewGain`):**
  - Routes preview audio through a Web Audio `GainNode`.
  - Uses `cancelAndHoldAtTime(now)` followed by `setTargetAtTime(clamped, now, timeConstantSec)` (`35ms` for mute/unmute, `12ms` during slider drag).
  - **Never** use `linearRampToValueAtTime`: Chromium/CEP lacks an implicit steady-state anchor event, producing a single-sample cliff pop.
- **Volume Visual Sync (`syncPreviewVolumeVisuals`):**
  - Sets CSS custom property `--waveform-volume-scale` to `state.dynamicWaveformVolume ? sliderLevel : 1`.
  - Scales SVG `<g><path>` elements via `transform: scaleY(var(--waveform-volume-scale, 1)); transform-origin: 0 0; transform-box: view-box;`.
  - Renders `1px` stereo centerlines via `.dock-waveform-svg-wrap::before` and `::after` at `25%` / `75%` (`currentColor`).
  - Muted state adds `.is-muted` (`#6a6a6a` waveform) and `.is-volume-alert` (`#e5484d` mute icon); unmuted `0%` applies `.is-volume-zero` (`#6a6a6a` speaker icon). Dragging the slider does not auto-unmute.
- **Exact-Grid Volume Slider (`.waveform-audio-controls__volume-wrap`):**
  - Fixed `width: 73px` (`60px` travel with `13px` thumb) using pointer-capture integer-grid math (`dx / 60 * 100`) plus `Shift` fine mode (`2px = 1%`).
  - Native `<input type="range">` half-pixel rounding skips multiples of 5; do not replace pointer-capture grid math with a bare range input.

### 2. Short-Audio Playback & Restart Reliability
- **`getAudioResumeStartRatio()`:**
  - Checks asset-scoped `previewAudio.ended` and compares against a duration-scaled tolerance: `Math.max(0.002, Math.min(0.05, 0.025 / effDur))` (`25ms` against `getAudioEffectiveDuration()`).
- **`previewAudio` `"ended"` listener & `startPlayheadAnimation()`:**
  - Cancels `playheadRafId` and snaps the playhead/timecode cleanly to `endR` (`outRatio ?? 1`).
  - Prevents unusually short clips from ending 1 frame early or failing to restart from the beginning when pressing Play/`Space` again.

### 3. Lazy Pitch & Reverse Audio Rendering
- **RAM Pre-Warm (`preWarmModifiedAudioInRam`):**
  - Changing `#pitchSlider` or `#chkReverseAudio` only warms the 5-entry `decodedBufferCache` in memory; it never writes WAV files to disk during slider scrubs.
- **On-Demand Disk Export:**
  - `placeAssetInHost()` calls `renderModifiedAudioToWavFile()` when placing onto the timeline.
  - Native drag resolves all files before writing CEP drag data. If the edited audio is still decoding, cancel the whole drag, warm the buffer and ask the user to retry. A failed render cannot supply the original sound.
  - The renderer creates WAVs exclusively and records the normalized path and file identity under local `RenderReceipts`. Untracked or changed files keep their names and contents. Cleanup checks identity at listing and again after confirmation. Legacy WAVs without records remain on disk.
  - Do not reintroduce eager disk rendering on UI input or stale `cachedModifiedAudioPath` shortcuts that serve out-of-date pitch/reverse settings on drag.

### 4. Markers, In/Out Persistence & Card Overlays
- **XMP Reader (`client/xmpMarker.js` / `SCXmpMarker`):**
  - `scanWavChunks()` parses RIFF `_PMX` chunks with zero full-file read; non-WAV formats scan 256 KB head/tail windows for `<x:xmpmeta>`.
  - `resolveAudioMarkerRatio()` / `getKnownAudioMarkerRatio()` provide O(1) lookup for known markers; grid cards batch unknown probes via `CARD_XMP_PROBE_BATCH = 3` (`flushCardXmpProbeQueue`, guarding `card.isConnected`).
  - In `placeAssetInHost()`, `markerR` is gated by `state.addFromMarker`.
- **Persistence (`library-config-v2.json`):**
  - Premiere and After Effects use `client/configSync.js` to merge the panel’s edits against its previous snapshot and the latest disk state under a shared lock. Independent collection changes are combined. When both hosts change the same scalar preference, the last explicit save wins and the panel reports the conflict. Concurrent list changes use the collection merge rules. A deletion racing a modification keeps the modified record.
  - The panel makes one immediate lock attempt and coalesces busy saves. Retries read current state and preserve full library edits across settings changes. Timer retries allow stale lock recovery after 15 seconds. On unload only, a pending write has a final 120 ms lock budget. An unavailable disk or a lock that outlasts shutdown can still prevent persistence.
  - The config store watches the containing directory for atomic replacement and checks again on focus. It skips identical bytes, merges external data without writing it back, and defers refresh during text edits. Library changes rebuild the index with scroll preservation. Preference changes refresh controls without rescanning. The local backup follows successful writes and validated external snapshots.
  - Section 72 of `tests/verify.js` and `tests/config-integration.js` cover conflicts, migration, failure recovery and separate Node processes writing a temporary profile.
  - `state.audioMarkersMap` and `state.audioInOutMap` store `origIn` / `origOut` in unreversed `0..1` coordinates (`getCurrentAudioOriginalInOut()`, `normalizeSavedAudioInOut()`).
- **Card Visuals:**
  - Grid cards render `.card-waveform-marker` and `.card-scrub-playhead`, plus In/Out dimming via inline SVG `<defs class="sc-card-inout-defs"><linearGradient gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="600" y2="0">` (created with `createElementNS("http://www.w3.org/2000/svg", ...)`: `#676767` outside `[in, out]`, `#ffffff` inside), leaving the card background untouched. Re-applied on card creation, waveform decode completion, and live handle drags (`applyCardInOutToElement`, `syncAudioCardInOutOverlay`).
- **Dock Layering (`z-index` order):**
  - `.waveform-range-dim` (`3`) < `.waveform-timeline__marker` (`4`) < `.waveform-range-grabber__clip` (`5`, `#060606`, `6px`) < `.waveform-range-handle` (`6`, full height) < `.waveform-range-grabber::before` (`7`, transparent hitbox, `min-width: 14px`, `grab`/`grabbing`) < `.waveform-timeline__playhead` (`8`).

## Video Previews, Focus Handling & Queues

- **WebCodecs + Shared WebGL2 (`client/previewPlayer.js` / `SCPreviewPlayer`):**
  - Demuxes WebM/EBML (`VP8`/`VP9`) into `EncodedVideoChunk` instances decoded by `VideoDecoder`.
  - One shared WebGL2 canvas uses 24 live decoders and six poster decoders. The panel caches at most 96 streams (engine default 128) and 256 first frames. Each cache has a separate 64 MiB payload budget. Active slots, GPU allocations and object overhead are outside those budgets.
  - VideoFrame.copyTo copies the visible rectangle. The YUV upload uses the copied dimensions and plane strides, including when the codec pads the source. Detached cards and failed slots release textures and decoders. Each new read owns its cache entry so stale reads cannot replace it.
  - `ResizeObserver` and `applyZoomScale()` track both width and height (`lastAppliedGridHeight`) so vertical/horizontal panel resizes immediately mount and decode newly exposed rows whether focused or unfocused.
- **Panel Focus & Blur:**
  - `shouldAllowVideoAutoPlay()` returns `false` when `document.hidden`; otherwise returns `state.stopPreviewOnBlur ? isPanelActive() : true`.
  - `handlePanelFocusLost()`, CEP `WindowVisibilityChanged` (`evt.data === true || evt.data === "true"`), and `startPlayheadAnimation()` all honor `state.stopPreviewOnBlur` (stop on blur only when enabled).
- **Queue Hygiene:**
  - `processVideoThumbQueue()`, `processWebPosterQueue()`, and `flushCardXmpProbeQueue()` skip entries where `!card.isConnected`.
  - `clearPendingPreviewQueues()` clears all 4 async preview/probe queues.
  - Sliders only call `saveConfig()` on `change` / `pointerup` (never inside high-frequency `input` events).

## Context Menus, Timeline Dock & Edit Tab

- **Context Menus (`#contextMenu` in `client/ui/contextMenu.js` and `styles.css`):**
  - Category menu (`showCategoryContextMenu`): `"New Category"` above `"Focus Category"`, spacious `37px` swatch row above `"Clear all labels"`.
  - Folder menu (`showFolderContextMenu`): includes per-folder `"Watch Folder"` (open eye icon on right) / blue `"Stop Watching"` (slashed eye icon on right) for user disk folders (no manual `"Rescan Folder"`), omits `"Clear all labels"`, compact swatches (`26px`, `-2px` last-child margin).
  - Empty sidebar/grid space (`showEmptyTreeContextMenu`): includes `"Clear all labels"`.
  - File card menu (`showAssetContextMenu`): omits `"Open in Source Monitor"`; conditionally includes `"Clear Marker"`, `"Clear In and Out"`, and `"Clear All"` (`clearAudioMarksForAssets`) only when marks exist.
- **Selection Dock & Edit Tab:**
  - `#btnDockUnnest` and `#btnDockDuplicate` appear only when `tl.hasNestedSeq` is active (styled with `--spectrum-blue-600` `#066ce7`).
  - `renderEditInspector()` hides redundant auto-generated `"Colors"` on single-clip selection if another effect section already exposes a `Color` control.
- **Watcher (`client/watcher.js` / `SCWatcher`):**
  - Pure Chromium/Node.js native recursive `fs.watch` with ancestor deduplication, deepest-match `mutedRoots` per-folder opt-out/unmute support, unified Browse ignore patterns, `EBUSY`/0-byte write-stability gating, and automatic offline-drive recovery (zero Premiere/AE Project Panel bin creation or host polling).
  - Defers Browse auto-refresh during active previews, drags, placement, timeline ops, or open modals/menus; selectively invalidates modified/removed audio/XMP/MOGRT caches inside changed folder roots and skips rebuilding cached Asset Pack trees; re-enabling watching triggers an automatic catch-up scan.
- **Preferences & Category Order (`client/index.html`, `client/styles.css`, `client/ui/preferences.js`, `client/core/configStore.js`):**
  - Adobe Premiere Pro–styled Preferences screen with a vertical left category sidebar (`General`, `Adding media`, `Paster`, `Watcher`, `Storage`), native flat checkboxes/radios, live hints, flat list-box tables for Disk usage and Watched folders, Preferences-scoped CEP arrow-key registration (`registerPanelKeyInterest`), and `saveConfig("prefs")` cross-host-safe writes.
  - Dedicated `Paster` pane controls Copy Frame & Paste Image availability (`pasterEnabled`, hiding `#pasterFooterControls` when disabled), notifications (`pasterShowToasts`), host-specific Copy Frame behavior (`pasterUseEpr` in PPRO, `pasterCopySelectedLayers` in AEFT), and pasted image save location; `clipboardImage.createPasteFilename(targetDir)` assigns clean sequential names (`image_001.png`, `image_002.png`, ...).
  - The extension ZIP excludes audio assets. The optional Asset Pack provides the sound library in `%LOCALAPPDATA%\StudioComposer\Essential Sound Effects`. Existing favorites, labels, markers and ranges pointing at the old bundled folder migrate when the panel loads.
  - Pre-packaged assets live under a single `Asset Pack` category (`cat_ap_root`) with root folders `Titles & Typography`, `Transitions`, `Graphic Components`, and `SFX` (`Essential Sound Effects` mounted via `buildAssetPackAudioSubtree` with `normPath` preserved). Default hierarchy places `My Library` (`cat_mylibrary`) first (expanded) and `Asset Pack` below (collapsed on initial boot). All categories including `My Library` are freely draggable and persist unified `state.categoryOrder` across rescans and relaunches while keeping `My Library` locked against renaming and deletion.
- **Updates & Installer (`client/updateChecker.js`, `installer/`):**
  - SCUpdateChecker anonymously checks the latest GitHub Release and falls back to its update-manifest.json asset if the API is unavailable.
  - Displays a compact top `#updateBanner` (`Update available · ...`) with `Update` (launches cached `StudioComposerInstaller.exe` or opens the release URL) and persistent per-update dismiss (`dismissedUpdateKey`), plus `Preferences > General > Updates` (`#chkCheckUpdates`, `#btnCheckUpdatesNow`).
  - PackageValidation checks staged panel dependencies, version consistency and the pack manifest, file references and tree before replacement. PackRecovery swaps a SHA-256 inventory with each installation. Uninstall and upgrades move unrecognized or modified files to %LOCALAPPDATA%/StudioComposer/Pack Recovery, including entire legacy packs without inventory. Clear interrupted downloads from the pack menu. Version comparisons include an optional fourth number.
  - `installer/StudioComposerInstaller.exe` (.NET Framework 4.8 WPF) uses separate GitHub Releases for the extension and optional Asset Pack. The release manifest pins the pack index and complete archive hash. AssetPackDownload.cs resumes partial files, verifies part hashes and checks the combined ZIP before extraction. The panel copies the bundled manager outside the runtime before launching it so updates can replace support_files.
