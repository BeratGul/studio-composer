"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { setImmediate: tick } = require("node:timers/promises");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { fixture } = require("./panelHarness");

function profile(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "sc-behavior-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    return { root, globals: { require, process: { env: { LOCALAPPDATA: root }, platform: "win32" } } };
}

function clock() {
    const timers = new Map();
    return {
        timers,
        setTimeout(fn, delay) { timers.set(fn, delay); return fn; },
        clearTimeout(fn) { timers.delete(fn); },
        run(delay) {
            const due = [...timers].filter(([, ms]) => ms === delay);
            for (const [fn] of due) { timers.delete(fn); fn(); }
            return due.length;
        }
    };
}

test("host file picker allows a long dialog and falls back to the filtered CEP picker only without JSX", async () => {
    const calls = [];
    const { panel, context } = fixture({
        __adobe_cep__: { evalScript() {} },
        cep: { fs: { showOpenDialogEx: (...args) => calls.push(args) } }
    }, { environment: { evalHostScript: async (...args) => { calls.push(args); return "{}"; } } });
    await Promise.all([panel.imports.promptAddFiles(), panel.imports.promptAddFiles()]);
    assert.equal(calls.length, 1);
    assert.match(calls[0][0], /^scPickFilesDialog\(/);
    assert.equal(calls[0][1], 0);
    delete context.__adobe_cep__;
    await panel.imports.promptAddFiles();
    const [multi, folder,,, extensions] = calls[1];
    assert.ok(multi && !folder);
    for (const ext of ["wav", "mp4", "mogrt"]) assert.ok(extensions.includes(ext), ext);
});

test("first import asks once, honors storage choice and never duplicates a file", t => {
    const { root, globals } = profile(t);
    const audio = path.join(root, "one.wav");
    fs.writeFileSync(audio, "fixture");
    const prompts = [];
    const { panel } = fixture(globals, {
        config: { saveConfig() {} }, ui: { showToast() {} },
        scan: { scanAllLibraryFolders() {} },
        dialogs: { openPreviewStorageModal: cb => prompts.push(cb) }
    });
    const add = () => panel.imports.importBatchPathsToTarget([audio], "cat_mylibrary");
    add();
    assert.equal(prompts.length, 1);
    assert.equal(panel.model.state.categories[0].files.length, 0);
    prompts[0]("local_cache");
    add();
    assert.equal(prompts.length, 1);
    assert.equal(panel.model.state.previewSaveLocation, "local_cache");
    assert.deepEqual(Array.from(panel.model.state.categories[0].files), [audio]);
});

function placement(handler) {
    const timer = clock();
    const calls = [], overlay = [], renders = [], messages = [], focus = [];
    const { panel } = fixture({ ...timer, SCCepBridge: require("../client/cepBridge"), __adobe_cep__: { invokeSync: event => focus.push(event) } }, {
        environment: { evalHostScript: async (script, ms) => {
            calls.push({ script, ms });
            return handler ? handler(script) : '{"ok":true,"fps":24}';
        } },
        playback: { stopAudioPreview() {} }, media: { stopVideoPreviewAudio() {} },
        ui: { showToast: msg => messages.push(msg) },
        focus: { handlePanelFocusLost: () => focus.push("lost") },
        editor: { triggerPostAddEditReveal() {} },
        marks: { updateDockDurationDisplay() {} },
        hostOps: { setAddingOverlay: active => overlay.push(active) },
        templates: { getUserMogrtDurationSec: () => 6.25 },
        waveformCache: { ensureWaveformCacheLoaded() {}, getEntry: () => null },
        audioRender: { renderModifiedAudioToWavFile: async (a,p,r) => {
            renders.push([a.name, p, r]); return { path: "done.wav", duration: 1.5 };
        } }
    });
    function args() {
        assert.equal(calls.length, 1, messages.join(" "));
        assert.equal(calls[0].ms, 60000);
        assert.ok(calls[0].script.startsWith("scPlaceAsset("));
        return JSON.parse("[" + calls[0].script.slice("scPlaceAsset(".length, -1) + "]");
    }
    return { panel, timer, state: panel.model.state, args, overlay, renders, messages, focus };
}

for (const type of ["audio", "video", "mogrt"]) {
    test(type + " placement passes the correct media, duration, volume and trim to Adobe", async () => {
        const { panel, state, args, renders, overlay, focus } = placement();
        const a = { name: "source", type, path: "source." + type };
        Object.assign(state, { selectedAsset:a, applyVolumeOnAdd:true, previewVolume:0.6, audioPitch:12,
            audioReverse:true, audioInRatio:0.1, audioOutRatio:0.8, audioMarkerRatio:0.5, footageSaveMode:"copy_to_project" });
        await panel.placement.placeAssetInHost(a);
        const result = args();
        if (type === "audio") {
            assert.deepEqual(renders, [["source",12,true]]);
            assert.equal(result[0], "done.wav");
            assert.deepEqual(result.slice(3), [1.5,"link_original",1,false,0.6,0.1,0.8,0.5]);
        } else {
            assert.deepEqual(renders, []);
            assert.equal(result[0], a.path);
            if (type === "mogrt") assert.equal(result[3], 6.25);
            assert.deepEqual(result.slice(5), [1,false,1,-1,-1,-1]);
        }
        assert.deepEqual(focus, ["loseFocus","lost"]);
        assert.deepEqual(overlay, [false]);
    });
}

test("a stalled placement blocks reentry, shows delayed feedback and releases on failure", async () => {
    let reject;
    const { panel, timer, overlay, messages } = placement(() => new Promise((_,fail) => { reject = fail; }));
    const asset = { type:"video", path:"video.mp4" };
    const job = panel.placement.placeAssetInHost(asset);
    await tick();
    assert.ok(panel.hostOps.isHostBusy());
    assert.deepEqual(overlay, []);
    for (const wait of [...timer.timers.values()]) timer.run(wait);
    assert.deepEqual(overlay, [true]);
    reject(Error("host offline"));
    await job;
    timer.run(120);
    assert.deepEqual(overlay, [true,false]);
    assert.ok(messages.includes("host offline"));
    assert.ok(!panel.hostOps.isHostBusy());
});

test("manual check resurfaces a dismissed update and simultaneous checks share one request", async () => {
    let requests = 0, accept;
    const timer = clock();
    const saved = [];
    const { panel } = fixture({ ...timer, SCUpdateChecker: { checkForUpdates() {
        requests++; return new Promise(resolve => { accept = resolve; });
    } } }, { environment:{ hasNode:true }, ui:{showToast(){}}, config:{saveConfig: s => saved.push(s)} });
    const { state } = panel.model;
    const { updates, dom } = panel;
    const banner = new Set(["hidden"]);
    dom.updateBanner.classList = banner;
    banner.remove = key => banner.delete(key);
    state.checkUpdatesOnStartup = false;
    updates.scheduleStartupUpdateCheck();
    assert.equal(timer.timers.size, 0);
    state.checkUpdatesOnStartup = true;
    state.dismissedUpdateKey = "version2";
    updates.scheduleStartupUpdateCheck();
    assert.equal(timer.run(2500), 1);
    await updates.runUpdateCheck();
    assert.equal(requests, 1);
    const next = {ok:true, hasUpdate:true, updateKey:"version2", label:"2.0"};
    accept(next);
    await tick();
    assert.ok(banner.has("hidden"));
    await updates.runUpdateCheck();
    assert.equal(requests, 1);
    const manual = updates.runUpdateCheck({manual:true});
    assert.equal(dom.btnCheckUpdatesNow.disabled, true);
    accept(next);
    await manual;
    assert.equal(dom.btnCheckUpdatesNow.disabled, false);
    assert.equal(requests, 2);
    assert.equal(state.dismissedUpdateKey, "");
    assert.deepEqual(saved, ["prefs"]);
    assert.ok(!banner.has("hidden"));
    assert.ok(dom.updateBannerText.textContent.includes("2.0"));
});

test("folder watcher filters unsupported media and defers a tree refresh while renaming", t => {
    const { globals, root } = profile(t);
    let hooks, renders = 0, disposed = 0;
    const { panel } = fixture({ ...globals, SCWatcher: { createWatchManager(options) {
        hooks = options;
        return { configure() {}, dispose() { disposed++; } };
    } } }, { tree:{renderFolderTree(){ renders++; }}, config:{saveConfig() {}} });
    panel.dom.viewSettings.classList.contains = () => true;
    const { state } = panel.model;
    state.categories[0].folders.push({path:root});
    panel.watcher.setupWatcherManager();
    assert.equal(hooks.isBrowseMediaExt(".wav"), true);
    assert.equal(hooks.isBrowseMediaExt(".tmp"), false);
    state.editingNodeKey = "folder";
    hooks.onStatusChange();
    assert.equal(renders,0);
    state.editingNodeKey = null;
    hooks.onStatusChange();
    assert.equal(renders,1);
    panel.watcher.markFolderWatched(root,false);
    assert.equal(panel.watcher.isFolderEffectivelyWatched(root),false);
    panel.watcher.markFolderWatched(root,true);
    assert.equal(panel.watcher.isFolderEffectivelyWatched(root),true);
    panel.watcher.disposeWatcherManager();
    assert.equal(disposed,1);
});

test("search coalesces keystrokes and clear cancels a pending query", () => {
    const timer = clock(), results = [];
    const { panel, context } = fixture(timer, {
        filter: { applyFiltersAndRenderGrid: () => results.push(panel.model.state.searchQuery) }
    });
    let input, clear;
    context.document.addEventListener = () => {};
    panel.dom.searchInput.addEventListener = (name, cb) => { if (name === "input") input = cb; };
    panel.dom.btnClearSearch.addEventListener = (name, cb) => { if (name === "click") clear = cb; };
    panel.navigation.bindNavigation();
    for (const value of ["s","so","sound"]) {
        panel.dom.searchInput.value = value;
        input();
    }
    assert.deepEqual(results, []);
    assert.equal(timer.run(300), 1);
    assert.deepEqual(results, ["sound"]);
    input();
    clear();
    assert.equal(timer.run(300), 0);
    assert.deepEqual(results, ["sound",""]);
});

test("Premiere command timeout cannot paste or group twice, and stale daemon events cannot consume a new reply", async () => {
    const timer = clock(), processes = [], writes = [], oneShot = [];
    const childProcess = {
        spawn(exe,args,opts) {
            assert.equal(opts.stdio[2], "ignore");
            const proc = Object.assign(new EventEmitter(), {
                stdout: Object.assign(new EventEmitter(), { setEncoding() {} }),
                stdin: Object.assign(new EventEmitter(), { write(s) { writes.push(s.trim()); }, end() {} }),
                kill() { this.killed = true; }
            });
            processes.push(proc);
            return proc;
        },
        execFile(exe,args,opts,cb) { oneShot.push(args[0]); cb(null,"OK"); }
    };
    const { panel } = fixture(timer, { environment: { childProcess, fs:{existsSync:()=>true}, PPRO_CMD_EXE:"stub" } });
    for (const name of ["paste","group"]) {
        const promise = panel.premiere.runPProCmd(name);
        assert.equal(timer.run(10000), 1);
        await assert.rejects(promise, /timeout/);
    }
    const next = panel.premiere.runPProCmd("copy");
    processes[0].emit("close");
    processes[0].stdout.emit("data","ERR:stale\n");
    processes.at(-1).stdout.emit("data","OK\n");
    assert.equal(await next, "OK");
    assert.deepEqual(writes.filter(cmd => cmd !== "quit"), ["paste","group","copy"]);
    assert.deepEqual(oneShot, []);
    panel.premiere.shutdownPProCmdDaemon();
});

test("preview snaps to Out on ended, cancels the animation and restarts at In", async () => {
    const events = {}, frames = new Set(), seeks = [];
    let loads = 0;
    class Audio {
        constructor() { this.duration = 1; this.paused = true; }
        addEventListener(key,fn) { events[key] = fn; }
        getAttribute(key) { return this[key]; }
        load() { loads++; this.onloadedmetadata(); }
        play() { this.paused = false; return Promise.resolve(); }
        pause() { this.paused = true; }
    }
    const { panel } = fixture({
        Audio, requestAnimationFrame(fn) { frames.add(fn); return fn; }, cancelAnimationFrame(fn) { frames.delete(fn); }
    }, {
        marks: { setAudioPlayheadRatio(r) { seeks.push(r); panel.model.state.audioPlayheadRatio = r; } },
        ui: { toFileUrl:p => p }
    });
    const { state } = panel.model;
    const asset = { type:"audio", path:"a.wav", normPath:"a.wav" };
    Object.assign(state, { selectedAsset:asset, audioInRatio:0.15, audioOutRatio:0.8, stopPreviewOnBlur:false });
    await panel.playback.startAudioPreview(asset, null, 0.35);
    const player = panel.playback.previewAudio;
    assert.equal(player.preload, "auto");
    assert.equal(player.currentTime, 0.35);
    assert.equal(frames.size,1);
    player.paused = true;
    events.ended();
    assert.equal(frames.size,0);
    assert.equal(seeks.at(-1),0.8);
    await panel.playback.startAudioPreview(asset, null, panel.playback.getAudioResumeStartRatio());
    assert.equal(player.currentTime,0.15);
    assert.equal(loads,1);
    panel.playback.stopAudioPreview();
});

test("blur follows the preference, hidden panels stop visuals, focus bursts only resync FPS once", () => {
    const events = {}, ceps = {};
    let audio = 0, video = 0, fps = 0;
    const { panel, context } = fixture({
        addEventListener(name,fn) { events[name] = fn; },
        __adobe_cep__: { addEventListener(name,fn) { ceps[name] = fn; } }
    }, { playback:{stopAudioPreview(){audio++;}}, media:{ stopVisualPreviews(){video++;}, scheduleVisibleVideoMount(){} },
        marks:{syncSequenceFps(){fps++;}} });
    context.document.addEventListener = (name,fn) => { events[name] = fn; };
    panel.focus.setupFocusLossAutoStop();
    const state = panel.model.state;
    state.stopPreviewOnBlur = false;
    events.blur();
    assert.ok(panel.focus.shouldAllowVideoAutoPlay());
    assert.equal(audio + video, 0);
    context.document.hidden = true;
    events.visibilitychange();
    assert.ok(!panel.focus.shouldAllowVideoAutoPlay());
    assert.equal(video,1);
    context.document.hidden = false;
    events.focus(); events.focus();
    assert.equal(fps,1);
    state.stopPreviewOnBlur = true;
    ceps["com.adobe.csxs.events.WindowVisibilityChanged"]({data:"false"});
    assert.ok(!panel.focus.shouldAllowVideoAutoPlay());
    assert.equal(audio,1);
    assert.equal(video,2);
});

test("removed audio cards skip decoding and XMP reads, then a mounted copy can request the file again", t => {
    const { globals, root } = profile(t);
    const idle = [];
    const reads = [];
    const { panel } = fixture({
        ...globals,
        requestIdleCallback: fn => idle.push(fn),
        SCXmpMarker: { readAudioXmpMarker(file) { reads.push(file); return null; } }
    }, { waveformCache: { ensureWaveformCacheLoaded() {}, getEntry() {} } });
    const file = path.join(root, "gone.wav");
    const asset = { type: "audio", path: file, normPath: file, size: 32, mtimeMs: 1 };
    const card = { isConnected: false, querySelector() { return null; } };
    panel.waveforms.enqueueWaveformDecode(asset, card);
    assert.equal(panel.waveforms.waveformPending.size, 0);
    assert.equal(panel.waveforms.failedWaveforms.size, 0);
    panel.marks.enqueueCardXmpMarkerProbe(asset, card);
    idle.shift()();
    assert.deepEqual(reads, []);
    card.isConnected = true;
    panel.marks.enqueueCardXmpMarkerProbe(asset, card);
    panel.marks.enqueueCardXmpMarkerProbe(asset, card);
    idle.shift()();
    assert.deepEqual(reads, [file]);
});

test("releasing the grid cancels pending work without dropping in-flight waveform subscribers", () => {
    const timer = clock();
    const { panel } = fixture(timer);
    const { waveforms, thumbnails, marks, media } = panel;
    const key = "old";
    const queues = [
        [waveforms.waveformQueue, waveforms.waveformPending],
        [thumbnails.videoThumbQueue, thumbnails.videoThumbMemo],
        [thumbnails.mogrtExtractQueue, thumbnails.mogrtExtractPending],
        [marks.cardXmpProbeQueue, marks.pendingCardXmpProbeKeys]
    ];
    for (const [queue, pending] of queues) {
        queue.push({ key });
        if (pending.add) pending.add(key);
        else pending.set(key, []);
    }
    waveforms.waveformPending.set("active", new Set());
    media.scheduleVisibleVideoMount(100);
    assert.equal(timer.timers.size, 1);
    media.releaseCardResources(null);
    assert.equal(timer.timers.size, 0);
    for (const [queue, pending] of queues) {
        assert.equal(queue.length, 0);
        assert.equal(pending.has(key), false);
    }
    assert.equal(waveforms.waveformPending.has("active"), true);
});
