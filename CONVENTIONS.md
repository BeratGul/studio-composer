# Studio Composer — Conventions & Verification

## Panel development

- Find the owner in [the module map](ARCHITECTURE.md). Keep feature logic in its directory and retain the documented startup order in `client/app.js`.
- Add a feature with one constructor registered in `window.SCPanelFactories`. Load it in `client/index.html` between the environment and the entry point. Instantiate it once in `createPanel` and bind its UI at the appropriate point in `setupEventListeners`.
- Keep CEP calls behind the bridge and host context, and the shared configuration merge in `client/configSync.js`. Avoid loading feature scripts with Node's process-wide module cache.
- Use LF for the scripts covered by `.gitattributes`. Run the portable tests on clean Windows checkouts.
- **Surgical Edits:** Locate targets first (`Select-String` / `rg`), inspect only the relevant slice, keep changes minimal, preserve existing comments/docstrings, and avoid new abstractions unless deduplicating logic.
- **Standalone Extension:** Never reintroduce `MH*` binaries or `mh-browser-ppro.jsx`.

## Language & Styling Rules

- **Client (`client/*.js`):** Modern Chromium ES2022+ with Node integration enabled (`require`, `fs`, `path`, `child_process`). SVG elements (`<defs>`, `<linearGradient>`, `<stop>`, `<g>`, `<path>`) **must** be created via `document.createElementNS("http://www.w3.org/2000/svg", tag)`—never HTML DOM elements.
- **ExtendScript (`jsx/*.jsx`):** Strict **ES3 only** inside Premiere Pro and After Effects hosts:
  - Use `var` (never `let` or `const`).
  - No arrow functions, template literals, destructuring, spread syntax, trailing commas, `Array.prototype.map`/`filter`/`forEach`, or `JSON` without guards/helpers.
- **CSS (`client/styles.css`):** Zero-build plain CSS using Spectrum dark palette variables (`:root` / `.theme-darkest`), including `--spectrum-blue-600` (`#066ce7`). Keep `.dock-waveform-svg-wrap`, `.waveform-range-*`, `.card-waveform-marker`, `.popover-menu-*`, and `.folder-label-menu-*` rules intact.

## Verification Workflow (Zero Build Step)

Standalone `node` may not be on `PATH`. Always use Adobe's bundled Node 24 binary (`C:\Program Files\Adobe\Adobe Creative Cloud Experience\libs\node.exe`) in PowerShell 5.1 (avoid `&&` chaining in PowerShell 5.1; use `;` with `$LASTEXITCODE`):

```powershell
$node = "C:\Program Files\Adobe\Adobe Creative Cloud Experience\libs\node.exe"
& $node --check client\app.js; if ($LASTEXITCODE -eq 0) { & $node tests\verify.js }
```

Run `.\tests\check.ps1` for all scripts, the isolated tests and local Asset Pack checks. Use `.\tests\check.ps1 -Portable -Node node.exe` on a fresh checkout without the external media library. Both modes need a Windows browser, the .NET 10 SDK, the .NET Framework compiler and Node 24. See [the build instructions](README.md).

The safety tests run against temporary folders. `tests/installer-safety.ps1` references the SDK manager project and checks downloads against a loopback-only ZIP fixture. `tests/safety.test.js` covers audio ownership, cold drags and cloud update ordering.

For a native video check, run `& $node tests/video-browser.js 500` in PowerShell with FFmpeg on PATH and Chrome or Edge available. It creates silent VP8 and VP9 fixtures in a temporary folder, checks a white pixel on each poster and verifies decoder cleanup. This optional test requires a working WebGL2 backend.

Run `node tests/config-integration.js benchmark` with Node 24 to measure eleven preference writes to a temporary 50,000-path profile and one contended write. Compare medians on the same machine. The contention measurement covers return to the caller. Persistence is verified separately after lock release in the integration tests.

Run `tests/check.ps1` after changing tests. It discovers all top-level `tests/*.test.js` files and runs the browser, config, installer, helper and verification suites. Running `tests/verify.js` alone covers only the regression checks in that script.

Use `panelHarness.fixture()` to exercise real features with isolated state. Keep files in a temporary profile. Check outputs, emitted host commands, writes and event counts. Use `browser-interactions.js` for DOM interactions in both host layouts. A performance test can count clip reads or mounted cards without depending on the machine's speed.

Keep source checks for structural requirements such as forbidden APIs, personal paths, script order, HTML identifiers and CSS selectors. Avoid matching function bodies, local names or indentation to predict behavior. Regular expressions can still check an actual result such as an error message or a generated command.

For panel changes, exercise storage switches during writes, temporary host failures and independent panel instances. Run the optional pack test with the sounds appearing before the visual index and check a second tree revision in the same session.

## Release checks in Adobe

1. Use a disposable project and the newly built extension. Compare Browse, Edit, Settings and search with both host IDs. Verify that opening and closing the panel leaves no duplicated handlers.
2. In each host, check short audio restart, mute, fine volume control with Shift, In/Out in reverse and the rendered file on timeline insert and drag.
3. Check grid scrolling, preview suspension and return from a hidden panel. Exercise a folder change and confirm the other host retains its edits after reopening.
4. In Premiere, verify command dispatch, sequence placement, video thumbnails and export of a sample graphic. Check the saved MOGRT by reopening it. Test copy and paste with a disposable transparent PNG and an empty target directory.
5. Review the version, commit and hashes in `build.json` before any public upload. The portable artifact is for review. The publication script runs the full library checks.

## Live CDP Debugging (`8095` PPRO / `8096` AEFT)

When Premiere Pro or After Effects is open, inspect live UI/runtime behavior via Chrome DevTools Protocol (`http://127.0.0.1:8095/json` for `PPRO`, `8096` for `AEFT`) rather than guessing:

1. Avoid `node -e` with complex JS in PowerShell (quoting issues); write temporary scripts to the conversation artifact `scratch/` folder and run them with Adobe's `node.exe`.
2. Reload client code via `Page.enable` -> `Page.reload({ ignoreCache: true })`, wait ~800–1000 ms for initialization.
3. Reload edited `.jsx` live via `Runtime.evaluate`:
   `window.__adobe_cep__.evalScript('$.evalFile("C:/Program Files/Common Files/Adobe/CEP/extensions/com.studio.StudioComposer/jsx/hostscript.jsx")')`
4. Drive UI with `Runtime.evaluate` / `Input.dispatchMouseEvent`, inspect `Page.captureScreenshot` PNGs, and restore any temporary UI toggles, test clips, and scratch scripts when done.

For signed installer builds set SC_SIGN_CERT to the code-signing certificate thumbprint and SC_TIMESTAMP_URL to the timestamp service. Set SC_REQUIRE_SIGNATURE=1 in release environments to reject unsigned builds. Local builds otherwise allow unsigned output.

Run installer/build.ps1 first to generate the icon. Run tests/installer-safety.ps1 -Prototype to exercise the alternate .NET 10 target. For a standalone comparison build use dotnet publish installer -c Release -p:Prototype=true -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=None --source https://api.nuget.org/v3/index.json. The normal package uses net48. The SDK resolver also checks %USERPROFILE%\.dotnet.
