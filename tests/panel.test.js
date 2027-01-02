"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { setImmediate: nextTurn } = require("node:timers/promises");
const { fixture, client, modules } = require("./panelHarness");
const { createHostContext } = require("../client/hostContext");
const bridge = require("../client/cepBridge");

function profile(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sc-panel-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return { dir, globals: { require, process: { env: { LOCALAPPDATA: dir } } } };
}

test("every feature in the client folders is loaded once and composed", () => {
    const paths = fs.readdirSync(client, { recursive: true })
        .map(name => name.replaceAll("\\", "/"))
        .filter(name => name.includes("/") && name.endsWith(".js"));
    assert.deepEqual(paths.sort(), [...modules].sort());
    const { panel, context } = fixture();
    assert.deepEqual(Object.keys(panel).sort(), Object.keys(context.SCPanelFactories).sort());
    assert.ok(Object.isFrozen(panel));
    for (const [key, feature] of Object.entries(panel)) assert.ok(feature, key);
});

test("panel instances keep host, selection, drag and preview state separate", () => {
    const premiere = fixture().panel;
    const ae = fixture({ SCHostContext: createHostContext({ appId: "AEFT" }) }).panel;
    assert.ok(premiere.environment.HOST_CTX.isPremiere);
    assert.ok(ae.environment.HOST_CTX.isAfterEffects);
    premiere.model.state.categories[0].files.push("clip.wav");
    premiere.model.state.favorites.add("asset");
    premiere.drag.beginTreeDrag({ id: "library" });
    premiere.waveforms.decodedBufferCache.set("clip", {});
    assert.equal(ae.model.state.categories[0].files.length, 0);
    assert.equal(ae.model.state.favorites.size, 0);
    assert.equal(ae.drag.dragSourceInfo, null);
    assert.equal(ae.waveforms.decodedBufferCache.size, 0);
    premiere.drag.endTreeDrag();
    assert.equal(premiere.drag.dragSourceInfo, null);
});

test("CEP listeners unsubscribe from the original bridge exactly once", () => {
    const calls = [];
    const cep = {
        addEventListener: (...args) => calls.push(["add", ...args]),
        removeEventListener: (...args) => calls.push(["remove", ...args])
    };
    const { panel, context } = fixture({ __adobe_cep__: cep });
    const listener = () => {};
    panel.events.bindCepEvent("WindowVisibilityChanged", listener);
    delete context.__adobe_cep__;
    panel.events.dispose();
    panel.events.dispose();
    assert.deepEqual(calls, [
        ["add", "WindowVisibilityChanged", listener],
        ["remove", "WindowVisibilityChanged", listener]
    ]);
});

test("scan indexes media once, ignores generated previews and retains offline waveform data", t => {
    const { dir, globals } = profile(t);
    const media = path.join(dir, "Müzik");
    const offline = path.join(dir, "offline");
    const file = path.join(media, "a.WAV");
    for (const name of ["_Studio Composer Previews", ".history", "Take 10", "Take 2"]) {
        fs.mkdirSync(path.join(media, name), { recursive: true });
        fs.writeFileSync(path.join(media, name, "still.jpg"), "image");
    }
    fs.writeFileSync(file, "test");
    fs.writeFileSync(path.join(media, "notes.txt"), "text");
    const calls = [];
    const { panel } = fixture(globals, {
        tree: { renderFolderTree() { calls.push("tree"); } },
        filter: { applyFiltersAndRenderGrid() { calls.push("grid"); } },
        watcher: { syncWatchManagerFromState() { calls.push("watcher"); } },
        waveformCache: { scheduleSaveWaveformCache() { calls.push("save"); } }
    });
    const { state } = panel.model;
    const cat = state.categories[0];
    cat.folders.push({ name: "Online", path: media }, { name: "Offline", path: offline });
    cat.files.push(file);
    panel.waveformCache.clearWaveformCache();
    const offlineKey = offline.toLowerCase() + "\\saved.wav|42|123";
    const cache = panel.waveformCache;
    cache.putEntry(offlineKey, { duration: 10 });
    cache.putEntry("stale.wav|40|9", { duration: 2 });
    panel.scan.scanAllLibraryFolders(null, true);
    assert.deepEqual(calls, ["save", "tree", "grid", "watcher"]);
    assert.equal(state.allAssets.length, 3);
    const asset = state.assetsByPath.get(file);
    assert.equal(asset.type, "audio");
    assert.equal(state.assetsByNormPath.get(file.toLowerCase()), asset);
    assert.equal(state.expandedIds.has(cat.id), true);
    const tree = state.folderTreeMap.get(cat.id + "::" + media);
    assert.deepEqual(Array.from(tree.childrenDirs, entry => path.basename(entry)), ["Take 2", "Take 10"]);
    assert.equal(cache.getEntry(offlineKey).duration, 10);
    assert.equal(cache.getEntry("stale.wav|40|9"), undefined);
    fs.unlinkSync(file);
    cat.files = [];
    panel.scan.scanAllLibraryFolders(null, false);
    assert.equal(state.assetsByPath.has(file), false);
    assert.equal(state.allAssets.length, 2);
});

test("the extension has no sounds until the optional pack is installed", t => {
    const { dir, globals } = profile(t);
    const { panel } = fixture(globals, {
        tree: { renderFolderTree() {} },
        filter: { applyFiltersAndRenderGrid() {} },
        watcher: { syncWatchManagerFromState() {} }
    });
    const { state } = panel.model;
    const { ESSENTIAL_SOUNDS_DIR: sounds, ASSET_PACK_TREE_PATH: tree } = panel.environment;
    assert.equal(sounds, path.join(dir, "StudioComposer", "Essential Sound Effects"));
    panel.scan.scanAllLibraryFolders(null, true);
    assert.equal(state.allAssets.length, 0);
    assert.equal(state.categories.some(cat => cat.isAssetPack), false);

    const sound = path.join(sounds, "Click", "Sample.wav");
    fs.mkdirSync(path.dirname(sound), { recursive: true });
    fs.writeFileSync(sound, "test");
    panel.scan.scanAllLibraryFolders(null, true);
    assert.equal(state.allAssets.length, 1);
    assert.equal(state.allAssets[0].path, sound);
    assert.equal(state.allAssets[0].type, "audio");
    assert.equal(state.categories.filter(cat => cat.isAssetPack).length, 1);
    assert.ok(!state.expandedIds.has("cat_ap_root"));
    assert.ok(state.folderTreeMap.has("cat_ap_root::AP_root:\\SFX"));

    // A watcher scan may pass the previous raw JSON during a pack update.
    const visual = name => JSON.stringify([{ id: 1, name: "Titles", children: [
        { id: 2, name, type: 2, item: { type: 211 } }
    ] }]);
    fs.writeFileSync(tree, visual("Demo"));
    panel.scan.scanAllLibraryFolders(null, false);
    assert.ok(state.allAssets.some(a => a.name === "Demo"));
    fs.writeFileSync(tree, visual("Replacement"));
    panel.scan.scanAllLibraryFolders(panel.assetPack.cachedAssetPackRawJson, false);
    assert.ok(state.allAssets.some(a => a.name === "Replacement"));
    assert.ok(!state.allAssets.some(a => a.name === "Demo"));

    // An already-indexed visual tree must not mask removal or reinstallation of the sounds.
    fs.writeFileSync(tree, "[]");
    panel.scan.scanAllLibraryFolders(null, false);
    assert.equal(state.allAssets.length, 1);
    fs.renameSync(sounds, sounds + ".offline");
    panel.scan.scanAllLibraryFolders(null, false);
    assert.equal(state.assetsByPath.has(sound), false);
    assert.equal(state.categories.some(cat => cat.isAssetPack), false);
    fs.renameSync(sounds + ".offline", sounds);
    panel.scan.scanAllLibraryFolders(null, false);
    assert.equal(state.allAssets.length, 1);
    fs.unlinkSync(tree);
    fs.renameSync(sounds, sounds + ".offline");
    panel.scan.scanAllLibraryFolders(panel.assetPack.cachedAssetPackRawJson, false);
    assert.equal(state.allAssets.length, 0);
    assert.equal(state.categories.some(cat => cat.isAssetPack), false);
});

test("short clips restart at In and keep a one-frame gap when pitched", () => {
    const { panel } = fixture();
    const { state } = panel.model;
    const asset = { normPath: "a", type: "audio", path: "a.wav", size: 1, mtimeMs: 2 };
    panel.waveformCache.putEntry(panel.waveformCache.getWaveformCacheKey(asset), { duration: 0.4 });
    Object.assign(state, {
        selectedAsset: asset, sequenceFps: 25, audioPitch: 12,
        audioInRatio: 0.1, audioOutRatio: 0.8, audioPlayheadRatio: 0.76
    });
    assert.equal(panel.playback.getAudioEffectiveDuration(), 0.2);
    assert.ok(Math.abs(panel.playback.getMinAudioInOutRatioGap() - 0.2) < 1e-9);
    assert.equal(panel.playback.getAudioResumeStartRatio(), 0.1);
    state.audioPlayheadRatio = 0.6;
    assert.equal(panel.playback.getAudioResumeStartRatio(), 0.6);
});

test("a live volume change holds the audio gain before applying exponential smoothing", () => {
    const calls = [];
    const gain = {
        setValueAtTime(...args) { calls.push(["initial", ...args]); },
        cancelAndHoldAtTime(...args) { calls.push(["hold", ...args]); },
        setTargetAtTime(...args) { calls.push(["target", ...args]); }
    };
    class AudioContext {
        currentTime = 12;
        state = "running";
        createMediaElementSource() { return { connect() {} }; }
        createGain() { return { gain, connect() {} }; }
    }
    const { panel } = fixture({ AudioContext });
    Object.assign(panel.playback.previewAudio, { volume: 0.75, paused: false });
    panel.model.state.previewMuted = true;
    panel.playback.fadePreviewVolume(35);
    assert.deepEqual(calls, [["initial", 0.75, 12], ["hold", 12], ["target", 0, 12, 0.035]]);
});

test("warming stays in RAM and rendering applies both pitch and reverse to the samples", t => {
    const { dir, globals } = profile(t);
    const { panel } = fixture(globals);
    const source = path.join(dir, "Voice.wav");
    fs.writeFileSync(source, "untouched");
    const asset = { name: path.basename(source), path: source, normPath: source.toLowerCase(), type: "audio" };
    Object.assign(panel.model.state, { selectedAsset: asset, audioPitch: 12, audioReverse: true });
    panel.waveforms.decodedBufferCache.set(asset.normPath, {
        numberOfChannels: 1, sampleRate: 48000, length: 4,
        getChannelData: () => Float32Array.of(0.2, -1, 0.4, 1)
    });
    panel.audioRender.preWarmModifiedAudioInRam();
    assert.deepEqual(fs.readdirSync(dir), ["Voice.wav"]);
    const rendered = panel.audioRender.renderModifiedAudioToWavFileSync(asset, 12, true);
    assert.equal(path.dirname(rendered.path), panel.environment.RENDERED_AUDIO_DIR);
    const wav = fs.readFileSync(rendered.path);
    assert.equal(wav.toString("ascii", 0, 4), "RIFF");
    assert.equal(wav.toString("ascii", 8, 12), "WAVE");
    assert.equal(wav.readUInt32LE(24), 48000);
    assert.equal(wav.readUInt32LE(40), 4);
    assert.deepEqual([wav.readInt16LE(44), wav.readInt16LE(46)], [32767, -32768]);
    assert.equal(fs.readFileSync(source, "utf8"), "untouched");
    assert.deepEqual(fs.readdirSync(path.dirname(rendered.path)), [path.basename(rendered.path)]);
});

test("edits serialize host calls, merge pending slider ticks and recover after a rejected call", async () => {
    const calls = [];
    const { panel } = fixture({
        SCCepBridge: {
            ...bridge,
            evalHostScript: script => new Promise((resolve, reject) => calls.push({ script, resolve, reject }))
        }
    });
    const queue = panel.editQueue;
    const first = queue.setEditPropertyValue("opacity", 10);
    const second = queue.setEditPropertyValue("opacity", 20);
    const third = queue.setEditPropertyValue("opacity", 30);
    assert.equal(calls.length, 1);
    calls[0].reject(new Error("disconnected"));
    assert.equal(await first, null);
    await nextTurn();
    assert.equal(calls.length, 2);
    assert.ok(calls[1].script.includes("'30'"));
    calls[1].resolve("31");
    assert.deepEqual(await Promise.all([second, third]), [31, 31]);
    await nextTurn();
    assert.equal(queue.editQueueInFlight, false);
});

test("After Effects commits the final change without sending intermediate drag ticks", async () => {
    const calls = [];
    const { panel } = fixture({
        SCHostContext: createHostContext({ appId: "AEFT" }),
        SCCepBridge: { ...bridge, async evalHostScript(script) { calls.push(script); return "50"; } }
    });
    const set = panel.editQueue.setEditPropertyValue;
    assert.equal(await set("width", 30, false, "group", "", true), null);
    assert.equal(calls.length, 0);
    assert.equal(await set("width", 50, false, "group"), 50);
    assert.equal(calls.length, 1);
});

test("waveform cache loads lazily, validates entries and migrates markers across file changes", async t => {
    const { globals } = profile(t);
    const { panel } = fixture(globals);
    const cache = panel.waveformCache;
    const { LOCAL_WAVEFORM_CACHE_PATH: file, LEGACY_WAVEFORM_CACHE_PATH: legacy } = panel.environment;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const svg = '<svg viewBox="0 0 600 100"><path d="M0 0"/></svg>';
    fs.writeFileSync(legacy, JSON.stringify({ previous: { svg, duration: 1 } }));
    const current = JSON.stringify({ previous: { svg, duration: 2 }, invalid: { svg: "bad" } });
    fs.writeFileSync(file, current);
    await cache.flushWaveformCacheToDisk();
    assert.equal(fs.readFileSync(file, "utf8"), current);
    cache.ensureWaveformCacheLoaded();
    assert.equal(cache.getEntry("invalid"), undefined);
    assert.equal(cache.getEntry("previous").duration, 2);
    assert.ok(cache.setMarker("next", 0.75, "previous"));
    assert.equal(cache.getEntry("previous"), undefined);
    assert.equal(cache.setMarker("absent", 0.1), false);
    await cache.flushWaveformCacheToDisk();
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), {
        next: { svg, duration: 2, xmpMarkerRatio: 0.75 }
    });
    cache.disposeWaveformCache();
    assert.equal(cache.waveformCacheLoaded, false);
    assert.equal(cache.getEntry("next"), undefined);
});

test("an interrupted atomic write preserves the prior file and removes the temporary file", t => {
    const { dir, globals } = profile(t);
    const target = path.join(dir, "render.wav");
    fs.writeFileSync(target, "old");
    const io = Object.create(fs);
    io.renameSync = () => { throw new Error("busy"); };
    const { panel } = fixture(globals, { environment: { fs: io } });
    assert.throws(() => panel.files.writeFileAtomicSync(target, Buffer.from("new")), /busy/);
    assert.equal(fs.readFileSync(target, "utf8"), "old");
    assert.deepEqual(fs.readdirSync(dir), ["render.wav"]);
});

test("Edit shows the host-specific placeholder and reports host errors", () => {
    for (const appId of ["AEFT", "PPRO"]) {
        const { panel } = fixture({ SCHostContext: createHostContext({ appId }) });
        const message = panel.dom.editEmptyMessage;
        panel.inspector.renderEditInspector({ hasError: true, errorMessage: "Cannot read selection" });
        assert.equal(message.textContent, "Cannot read selection");
        panel.inspector.renderEditInspector(null);
        assert.equal(message.textContent, appId === "AEFT"
            ? "No editable layer selected in the composition." : "No editable item selected in the timeline.");
    }
});

test("missing focused folders fall back to My Library, existing folders keep focus", t => {
    const { dir, globals } = profile(t);
    const { panel } = fixture({ ...globals, requestAnimationFrame() {} }, {
        filter: { applyFiltersAndRenderGrid() {} }, watcher: { syncWatchManagerFromState() {} }
    });
    const { state } = panel.model;
    const sounds = path.join(dir, "StudioComposer", "Essential Sound Effects");
    panel.dom.folderTree.closest = () => null;
    const key = "cat_ap_root::" + sounds;
    state.focusedNodeId = key;
    panel.scan.scanAllLibraryFolders(null, true);
    assert.equal(state.focusedNodeId, null);
    assert.ok(panel.tree.virtualTreeRows.some(row => row.nodeKey === "cat_mylibrary"));
    fs.mkdirSync(sounds, { recursive: true });
    fs.writeFileSync(path.join(sounds, "sound.wav"), "test");
    state.focusedNodeId = key;
    panel.scan.scanAllLibraryFolders(null, false);
    assert.equal(state.focusedNodeId, key);
    assert.equal(panel.tree.virtualTreeRows[0].nodeKey, key);
});

function cacheTransfer(t, io = fs, timers = {}) {
    const { dir, globals } = profile(t);
    const { panel } = fixture({
        ...globals, ...timers, require: name => name === "fs" ? io : require(name)
    }, {
        ui: { syncCustomFormIcons() {}, showToast() {} },
        config: { saveConfig() {} }, storage: { updateStorageStats() {} }
    });
    const { state } = panel.model;
    const media = path.join(dir, "Samples");
    state.categories[0].folders.push({ path: media });
    state.previewSaveLocation = "media_folder";
    const cache = panel.waveformCache;
    const source = cache.getMediaFolderCacheFilePath(media);
    fs.mkdirSync(path.dirname(source), { recursive: true });
    fs.writeFileSync(source, JSON.stringify({ sound: { svg: "<svg></svg>", duration: 4 } }));
    let transfer;
    const radio = panel.dom.radioPreviewLocalCache;
    radio.checked = true;
    radio.addEventListener = (type, fn) => { if (type === "change") transfer = fn; };
    panel.preferences.bindPreferences();
    return { source, target: panel.environment.LOCAL_WAVEFORM_CACHE_PATH, cache, transfer, state };
}

test("moving waveform previews only removes the source after a successful local commit", async t => {
    for (const result of ["success", "close", "error"]) {
        const io = result === "error" ? {
            ...fs, promises: { ...fs.promises, async rename() { throw new Error("Disk unavailable"); } }
        } : fs;
        const { source, target, cache, transfer } = cacheTransfer(t, io);
        const pending = transfer();
        if (result === "close") cache.disposeWaveformCache();
        await pending;
        const retained = result === "success" ? target : source;
        assert.equal(JSON.parse(fs.readFileSync(retained, "utf8")).sound.duration, 4);
        assert.equal(fs.existsSync(source), result !== "success");
        assert.ok(!fs.readdirSync(path.dirname(target)).some(name => name.endsWith(".tmp")));
    }
});

test("a location change waits for an in-flight media write and commits a fresh snapshot", async t => {
    const { source, target, cache, transfer } = cacheTransfer(t);
    cache.ensureWaveformCacheLoaded();
    const first = cache.flushWaveformCacheToDisk();
    cache.putEntry("second", { duration: 3, svg: "<svg></svg>" });
    await Promise.all([first, transfer()]);
    assert.equal(fs.existsSync(source), false);
    assert.equal(JSON.parse(fs.readFileSync(target, "utf8")).second.duration, 3);
});

test("closing after a completed timer write does not rewrite the waveform cache", async t => {
    let fire, writes = 0;
    const io = { ...fs, writeFileSync(...args) { writes++; fs.writeFileSync(...args); } };
    const { cache, target, state } = cacheTransfer(t, io, {
        setTimeout(fn) { fire = fn; return 1; }, clearTimeout() {}
    });
    state.previewSaveLocation = "local_cache";
    cache.ensureWaveformCacheLoaded();
    cache.scheduleSaveWaveformCache();
    await fire();
    assert.equal(JSON.parse(fs.readFileSync(target, "utf8")).sound.duration, 4);
    cache.disposeWaveformCache();
    assert.equal(writes, 0);
});

test("timeline commands block conflicting requests only in their panel and recover after errors", async () => {
    const calls = [];
    let rejectHost;
    const { panel } = fixture({ __adobe_cep__: {} }, {
        environment: { evalHostScript(script) {
            calls.push(script);
            return new Promise((resolve, reject) => { rejectHost = reject; });
        } },
        ui: { showToast() {} }
    });
    let duplicate;
    panel.dom.btnDockDuplicate.addEventListener = (type, fn) => { if (type === "click") duplicate = fn; };
    panel.dock.bindDockActions();
    const pending = duplicate();
    assert.equal(panel.hostOps.isTimelineBusy(), true);
    assert.equal(panel.hostOps.isHostBusy(), true);
    assert.equal(fixture().panel.hostOps.isHostBusy(), false);
    await duplicate();
    assert.deepEqual(calls, ["scDuplicateSelectionStep1()"]);
    rejectHost(new Error("Host unavailable"));
    await pending;
    assert.equal(panel.hostOps.isHostBusy(), false);
    assert.equal(panel.hostOps.isTimelineBusy(), false);
});

test("saving a timeline element pauses polling and blocks placement until the host replies", async t => {
    const { globals } = profile(t);
    let reply;
    const calls = [];
    const { panel } = fixture({ ...globals, SCTimelineSaver: {} }, {
        hostOps: { waitForNextPaint: nextTurn },
        environment: { evalHostScript(script) {
            calls.push(script);
            return new Promise(resolve => { reply = resolve; });
        } },
        ui: { showToast() {} }
    });
    const pending = panel.drop.saveSelectedTimelineElementToTarget("cat_mylibrary", null);
    await nextTurn();
    assert.equal(panel.hostOps.isTimelineBusy(), true);
    assert.equal(panel.hostOps.isHostBusy(), true);
    await panel.placement.placeAssetInHost({ type: "audio", path: "example.wav" });
    assert.deepEqual(calls, ["scInspectSelectedTimelineElement()"]);
    reply(JSON.stringify({ ok: false }));
    await pending;
    assert.equal(panel.hostOps.isHostBusy(), false);
});

test("grid closes other variant popovers and resets layout without altering another panel", () => {
    const { panel } = fixture();
    panel.dom.folderTree.closest = () => null;
    const { state } = panel.model;
    const makeCard = normPath => {
        const classes = new Set(["variants-open"]);
        return {
            dataset: { normPath }, querySelector() { return null; },
            classList: {
                contains: name => classes.has(name),
                toggle(name, on) { if (on) classes.add(name); else classes.delete(name); }
            }
        };
    };
    const first = makeCard("a"), second = makeCard("b");
    panel.grid.mountedGridCards.set(0, first);
    panel.grid.mountedGridCards.set(1, second);
    state.filteredAssets = [{ normPath: "a" }, { normPath: "b" }];
    state.variantsOpenPopoverHeight = 128;
    panel.grid.closeAllVariantDropdowns(second);
    assert.equal(first.classList.contains("variants-open"), false);
    assert.equal(second.classList.contains("variants-open"), true);
    assert.equal(state.variantsOpenNormPath, "b");
    const expandedHeight = parseInt(panel.dom.assetGrid.style.height, 10);
    panel.grid.closeAllVariantDropdowns(null);
    assert.equal(state.variantsOpenNormPath, null);
    assert.equal(state.variantsOpenPopoverHeight, 0);
    assert.ok(parseInt(panel.dom.assetGrid.style.height, 10) < expandedHeight);
    assert.equal(fixture().panel.grid.mountedGridCards.size, 0);
});

test("slider events preview continuously, save preferences on commit and reset volume on double click", () => {
    const saves = [], zoom = [];
    const { panel, context } = fixture({ addEventListener() {}, setTimeout() {} }, {
        config: { saveConfig: scope => saves.push(scope) },
        playback: { applyPreviewVolume() {} },
        grid: { applyZoomScale: value => zoom.push(value), ensureVisibleGridBatches() {} }
    });
    context.document.addEventListener = () => {};
    panel.dom.volumeSliderTooltip = null;
    function listen(input) {
        const callbacks = {};
        input.addEventListener = (event, handler) => { callbacks[event] = handler; };
        return (event, value) => {
            input.value = String(value);
            callbacks[event]();
        };
    }
    const scale = listen(panel.dom.gridZoomSlider);
    const volume = listen(panel.dom.previewVolumeSlider);
    panel.navigation.bindGridToolbar();
    panel.sliders.bindAudioControls();
    for (const step of [0.35, 0.48, 0.61]) scale("input", step);
    volume("input", 37);
    assert.deepEqual(zoom, [0.35, 0.48, 0.61]);
    assert.equal(panel.model.state.previewVolume, 0.37);
    assert.deepEqual(saves, []);
    scale("change", 0.61);
    volume("change", 37);
    assert.deepEqual(saves, ["prefs", "prefs"]);
    volume("dblclick", 37);
    assert.equal(panel.model.state.previewVolume, 1);
    assert.equal(saves.length, 3);
});

test("remote preferences update the open controls without writes or a library scan", () => {
    const effects = [];
    const { panel } = fixture({}, {
        config: { saveConfig: () => effects.push("saved") },
        scan: { scanAllLibraryFolders: () => effects.push("scan") },
        grid: { applyZoomScale: v => effects.push(v), ensureVisibleGridBatches() {} },
        playback: { applyPreviewVolume() {} },
        clipboard: { syncPastedImagePrefsUI() {} },
        filter: { renderActiveLabelFilters() {}, applyFiltersAndRenderGrid: () => effects.push("grid") },
        tree: { renderFolderTree: () => effects.push("tree") }
    });
    Object.assign(panel.model.state, { previewVolume: 0.41, gridScale: 0.61, stopPreviewOnBlur: false });
    panel.preferences.applyRemoteChanges(["previewVolume", "gridScale", "stopPreviewOnBlur"]);
    assert.equal(panel.dom.previewVolumeSlider.value, "41");
    assert.equal(panel.dom.chkStopPreviewInactive.checked, false);
    assert.deepEqual(effects, [0.61]);
    panel.preferences.applyRemoteChanges(["favorites"]);
    panel.preferences.applyRemoteChanges(["categories", "favorites"]);
    assert.deepEqual(effects, [0.61, "tree", "grid", "scan"]);
});

function expansionProfile(t) {
    const { globals } = profile(t);
    const storage = new Map();
    const localStorage = { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) };
    function open(name = "Music") {
        const { panel } = fixture({ ...globals, localStorage }, {
            selection: { deselectAssetCard() {} },
            tree: { renderFolderTree() {} },
            filter: { applyFiltersAndRenderGrid() {} },
            watcher: { syncWatchManagerFromState() {} }
        });
        const sounds = panel.environment.ESSENTIAL_SOUNDS_DIR;
        fs.mkdirSync(sounds, { recursive: true });
        fs.writeFileSync(path.join(sounds, "Demo.wav"), "test");
        let click;
        panel.dom.folderTree.addEventListener = (type, cb) => { if (type === "click") click = cb; };
        panel.treeClicks.bindTreeSelection();
        panel.model.state.categories.push({ id: "cat_custom", name, folders: [], files: [] });
        panel.scan.scanAllLibraryFolders(null, true);
        return {
            expanded: panel.model.state.expandedIds,
            toggle(id, double = false) {
                const attr = double ? "data-select-node" : "data-toggle-expand";
                const row = { getAttribute: name => name === attr ? id : null };
                click({ detail: double ? 2 : 1, stopPropagation() {},
                    target: { closest: selector => selector === "[" + attr + "]" ? row : null } });
            }
        };
    }
    return { open, localStorage };
}

test("category expansion survives rename and restart without remembering user subfolders", t => {
    const { open } = expansionProfile(t);
    const library = "cat_mylibrary";
    const custom = "cat_custom";
    const folder = custom + "::virtual://folder";
    const first = open();
    assert.ok(first.expanded.has(library) && first.expanded.has(custom));
    first.toggle(folder);
    first.toggle(library);
    const second = open();
    assert.ok(!second.expanded.has(library));
    assert.ok(second.expanded.has(custom));
    assert.ok(!second.expanded.has(folder));
    second.toggle(custom, true);
    second.toggle(library);
    const third = open("Renamed");
    assert.ok(third.expanded.has(library));
    assert.ok(!third.expanded.has(custom));
    third.toggle(custom);
    assert.ok(open().expanded.has(custom));
});

test("Asset Pack remembers explicit root and nested toggles across new panels", t => {
    const { open, localStorage } = expansionProfile(t);
    const root = "cat_ap_root";
    const folder = root + "::AP_root:\\SFX";
    const first = open();
    assert.equal(first.expanded.has(root), false);
    first.toggle(root);
    first.toggle(folder);
    const second = open();
    assert.ok(second.expanded.has(root));
    assert.ok(second.expanded.has(folder));
    second.toggle(root, true);
    const third = open();
    assert.equal(third.expanded.has(root), false);
    assert.ok(third.expanded.has(folder));
    third.toggle(root);
    third.toggle(folder);
    const fourth = open();
    assert.ok(fourth.expanded.has(root));
    assert.equal(fourth.expanded.has(folder), false);
    assert.ok(fourth.expanded.has("cat_mylibrary"));
    localStorage.getItem = () => "{";
    localStorage.setItem = () => { throw new Error("unavailable"); };
    const recovery = open();
    assert.equal(recovery.expanded.has(root), false);
    recovery.toggle(root);
    assert.ok(recovery.expanded.has(root));
});
