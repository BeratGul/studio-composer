# Studio Composer — Agent Rules

Onboarding docs live alongside this file and must stay synced with code changes:
- [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) — Inventory, OS paths (`%LOCALAPPDATA%\StudioComposer\`), and all 6 default-`true` General Preferences
- [ARCHITECTURE.md](ARCHITECTURE.md) — CEP/JSX bridge, audio GainNode/playback/rendering, WebCodecs/WebGL2, queues, menus
- [CONVENTIONS.md](CONVENTIONS.md) — ES3 JSX vs ES2022+ client rules, Adobe Node 24 verification, CDP live debug (`8095`/`8096`)

## Non-Negotiable Boundaries
- **Scope:** Primary extension root is `C:\Program Files\Common Files\Adobe\CEP\extensions\com.studio.StudioComposer`. Never reintroduce `MH*` binaries or `mh-browser-ppro.jsx`.
- **ExtendScript (`jsx/*.jsx`):** Strict **ES3 only** (`var`, `for` loops, no arrow functions, template strings, destructuring, trailing commas, or modern `Array` methods).
- **SVG Namespace:** Build SVG nodes (`<defs>`, `<linearGradient>`, `<g>`, `<path>`) with `document.createElementNS("http://www.w3.org/2000/svg", ...)`.

## Critical Invariants (Do Not Regress)
- **Preview Audio Gain:** `rampPreviewGain()` must use `cancelAndHoldAtTime` + `setTargetAtTime`. Never switch to `linearRampToValueAtTime` (causes CEP/Chromium click pops).
- **Exact-Grid Volume Slider:** `.waveform-audio-controls__volume-wrap` (`width: 73px`, `60px` travel) relies on pointer-capture integer-grid math (`Shift` = `2px/1%`) because native range inputs skip multiples of 5. Dragging volume never auto-unmutes; `syncPreviewVolumeVisuals()` drives `--waveform-volume-scale` (`.is-muted`, `.is-volume-alert`, `.is-volume-zero`).
- **Short-Audio Playback & Restart:** Keep duration-scaled tolerance (`Math.max(0.002, Math.min(0.05, 0.025 / effDur))`) in `getAudioResumeStartRatio()` and end-snap (`playheadRafId` cancel + `endR`) in `"ended"` / `startPlayheadAnimation()` so short clips do not stop 1 frame early or fail to restart.
- **Lazy Pitch/Reverse Export:** `preWarmModifiedAudioInRam()` only warms RAM. Write rendered WAVs to `Previews\Rendered\` strictly on placement (`placeAssetInHost`) or drag (`resolveLocalDragFilePathSync`). Never pre-render on slider input or cache a stale drag path.
- **Focus & Queues:** `shouldAllowVideoAutoPlay()`, `handlePanelFocusLost()`, `WindowVisibilityChanged`, and `startPlayheadAnimation()` must obey `state.stopPreviewOnBlur` (checked = stop on blur; unchecked = keep playing unless `document.hidden`). Skip `!card.isConnected` jobs in queues; clear all 4 queues via `clearPendingPreviewQueues()`. Persist sliders only on `change`/`pointerup`.
- **In/Out & Context Menus:** Store `origIn`/`origOut` unreversed (`0..1`) in `audioInOutMap`; card In/Out uses SVG `<linearGradient gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="600" y2="0">`. Keep `"Open in Source Monitor"` removed from file menus; show clear actions only when marks exist; keep `"Clear all labels"` off folder/file menus (present on category and empty left/right menus).

## Verification
Run via PowerShell 5.1 (`;` instead of `&&`) using Adobe's bundled Node 24 before claiming completion:
```powershell
$node = "C:\Program Files\Adobe\Adobe Creative Cloud Experience\libs\node.exe"
& $node --check client\app.js; if ($LASTEXITCODE -eq 0) { & $node tests\verify.js }
```
`tests/verify.js` must finish with `ALL VERIFICATION CHECKS PASSED`. For live Premiere (`8095`) or After Effects (`8096`) checks, run scripts from your artifact `scratch/` directory via CDP and clean up temp scripts and UI state afterward.
