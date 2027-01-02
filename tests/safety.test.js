"use strict";
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const assert = require("node:assert/strict");
const { fixture } = require("./panelHarness");
const updates = require("../client/updateChecker");

function setup(t, confirm = async () => true, override = {}, hostEval) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sc-render-test-"));
    t.after(() => fs.rmSync(dir, { recursive:true, force:true }));
    const messages = [];
    const { panel, context } = fixture({
        require, process: { env:{ LOCALAPPDATA:dir }, pid:process.pid },
        addEventListener() {}, removeEventListener() {}
    }, {
        dialogs: { openConfirmModal:confirm },
        playback: { stopAudioPreview() {}, ...override },
        environment: { evalHostScript: hostEval || (async () => dir) },
        ui: { showToast: m => messages.push(m) }
    });
    Object.assign(context.document, { addEventListener() {}, removeEventListener() {}, body:{ appendChild() {} } });
    const source = path.join(dir, "my.wav");
    fs.writeFileSync(source, "source");
    const asset = { type:"audio", path:source, normPath:source.toLowerCase(), name:"my.wav", rootPath:dir };
    const state = panel.model.state;
    state.categories[0].folders.push({ path:dir });
    Object.assign(state, {selectedAsset:asset, audioPitch:12, audioReverse:true, addFromMarker:false, applyVolumeOnAdd:false});
    function warm() {
        panel.waveforms.decodedBufferCache.set(asset.normPath, {
            length:4, duration:4/48000, sampleRate:48000, numberOfChannels:1,
            getChannelData: () => Float32Array.of(0.2,-1,0.4,1)
        });
    }
    return { panel, context, state, asset, warm, messages };
}

test("clean only removes recorded renders across all three storage locations", async t => {
    const { panel, state, asset, warm } = setup(t);
    const renders = [], unrelated = [];
    warm();
    for (const mode of ["local_cache", "media_folder", "project_folder"]) {
        state.renderedAudioLocation = mode;
        const result = await panel.audioRender.renderModifiedAudioToWavFile(asset, 12, true);
        renders.push(result.path);
        const file = path.join(path.dirname(result.path), "private (Pitch +3)_12345678.wav");
        fs.writeFileSync(file, "user audio");
        unrelated.push(file);
    }
    assert.equal(new Set(renders).size, 3);
    await panel.storage.cleanRenderedAudioFiles();
    assert.ok(renders.every(f => !fs.existsSync(f)));
    assert.ok(unrelated.every(f => fs.existsSync(f)), "untracked audio was removed");
    assert.equal(fs.readFileSync(asset.path, "utf8"), "source");
});

test("a WAV replaced during confirmation survives cleanup", async t => {
    let output;
    const { panel, asset, warm } = setup(t, async () => {
        fs.unlinkSync(output);
        fs.writeFileSync(output, "replacement");
        return true;
    });
    warm();
    output = panel.audioRender.renderModifiedAudioToWavFileSync(asset, 12, true).path;
    await panel.storage.cleanRenderedAudioFiles();
    assert.equal(fs.readFileSync(output, "utf8"), "replacement");
});

test("a matching filename alone does not authorize overwriting a WAV", t => {
    const { panel, asset, warm } = setup(t);
    const dir = panel.environment.RENDERED_AUDIO_DIR;
    fs.mkdirSync(dir, {recursive:true});
    const collision = path.join(dir, panel.audioRender.getRenderedWavFileName(asset,12,true));
    fs.writeFileSync(collision, "other");
    warm();
    const result = panel.audioRender.renderModifiedAudioToWavFileSync(asset,12,true);
    assert.equal(fs.readFileSync(collision, "utf8"), "other");
    assert.notEqual(result.path, collision);
});

function drag(panel, assets) {
    const data = new Map();
    let cancelled = false;
    panel.drag.startGridDrag({
        clientX:10, clientY:10, preventDefault() { cancelled = true; },
        dataTransfer:{setData:(k,v) => data.set(k,v), setDragImage() {}}
    }, assets);
    return { cancelled, native:data.get("com.adobe.cep.dnd.file.0"), text:data.get("text/plain") };
}

function packFixture(t, hostEval) {
    const env = setup(t, undefined, {}, hostEval);
    const { panel, context } = env;
    const root = panel.environment.ASSET_PACK_LIBRARY_DIR;
    fs.mkdirSync(root, { recursive: true });
    const preview = path.join(root, "sample.webm");
    fs.writeFileSync(preview, "preview");
    const items = {
        title: { type: 401, file: "title.mogrt" },
        alt: { type: 401, file: "alt.mogrt", mogrtInfo:{duration:1.06666666666667} },
        seq: { type: 402, file: "cut.prproj", sequenceMeta:{duration:1.83516666666667} },
        font: { type: 403, atlas: "font.atlas.mogrt", fontMeta: {} },
        bad: { type: 401, file: "sample.webm" },
        missing: { type: 401, file: "absent.mogrt" }
    };
    fs.writeFileSync(panel.environment.ASSET_PACK_MANIFEST_PATH, JSON.stringify({items}));
    for (const name of ["title.mogrt", "alt.mogrt", "font.atlas.mogrt", "cut.prproj"]) {
        fs.writeFileSync(path.join(root, name), name);
    }
    const item = assetPackItemId => ({
        path: preview, previewPath: preview, normPath: "assetpack::" + assetPackItemId,
        isAssetPackItem: true, assetPackItemId, type: assetPackItemId === "font" ? "font" : "prproj"
    });
    context.SCAepTools = require("../client/aepTools");
    return { ...env, item, root };
}

test("Asset Pack video proxies match sequence, MOGRT and text timing at 23.976 fps", t => {
    const {panel, context, item, state} = packFixture(t);
    panel.environment.HOST_CTX = {isPremiere:true};
    context.SCTimelineSaver = require("../client/timelineSaver");
    state.sequenceFps = 23.976;
    const manifest = panel.templates.loadStandaloneManifest();
    manifest.items.font.fontMeta = {glyphMap:{A:{compId:1}},durBase:1,durSlope:0.5};
    panel.dom.animatedFontTextInput.value = "A A";
    for (const [id, expected] of [["seq",44],["alt",25],["font",47]]) {
        const file = drag(panel, [item(id)]).native;
        try {
            assert.equal(path.extname(file), ".avi");
            const data = fs.readFileSync(file);
            assert.equal(data.toString("ascii", 8, 12), "AVI ");
            const stream = data.indexOf("strh") + 8;
            assert.equal(data.readUInt32LE(stream + 20), 1001);
            assert.equal(data.readUInt32LE(stream + 24), 24000);
            assert.equal(data.readUInt32LE(stream + 32), expected);
            assert.equal(data.readUInt32LE(data.indexOf("idx1") + 4), expected * 16);
        } finally {
            panel.drag.clearPendingTimelineProxyDrag();
        }
        assert.equal(fs.existsSync(file), false);
    }
});

test("Premiere replaces the temporary drop with the original variant on the dropped track", async t => {
    const {panel, context, item} = packFixture(t, async code => JSON.stringify({
        ok:true, found:code.startsWith("scConsumeTimelineDropProxy("),
        dropStartSec:12.5, dropTrackIndex:2, dropMediaType:"Video"
    }));
    panel.environment.HOST_CTX = {isPremiere:true};
    context.SCCepBridge = {escapeForExtendScript: String};
    panel.environment.safeParseHostJson = JSON.parse;
    const calls = [];
    const cleaned = new Promise(resolve => {
        context.SCTimelineSaver = {
            createDropProxyFile: () => ({proxyPath:"marker.png", proxyBaseName:"marker"}),
            isDragReleasedOutsidePanel: () => true,
            cleanupDropProxyFile: resolve
        };
    });
    panel.placement.placeAssetInHost = (asset, target) => calls.push([asset.assetPackItemId, {...target}]);
    const card = item("alt");
    assert.equal(drag(panel, [card]).native, "marker.png");
    card.assetPackItemId = "title";
    panel.drag.handleTimelineProxyDragEnd({});
    assert.equal(await cleaned, "marker.png");
    assert.deepEqual(calls, [["alt", {targetInsertSec:12.5, targetVideoTrack:2, targetAudioTrack:-1}]]);
});

test("grid and tree drag use manifest files, including the chosen variant, never WebM", t => {
    const { panel, root, item } = packFixture(t);
    const title = item("title");
    const expected = path.join(root, "title.mogrt");
    assert.equal(drag(panel, [title]).native, expected);
    title.assetPackItemId = "alt";
    const data = new Map();
    panel.drag.startCepNativeFileDrag({dataTransfer:{setData:(k,v)=>data.set(k,v)}}, [title, item("title")]);
    const alt = path.join(root, "alt.mogrt");
    assert.equal(data.get("com.adobe.cep.dnd.file.0"), alt);
    assert.equal(data.get("com.adobe.cep.dnd.file.1"), expected);
    assert.equal(data.get("text/plain"), alt + "\n" + expected);
    assert.equal(title.path, path.join(root, "sample.webm"));
});

test("unavailable pack sources cancel the entire drag, ordinary WebMs still work", t => {
    const { panel, item } = packFixture(t);
    for (const id of ["bad", "missing", "unknown"]) {
        assert.deepEqual(drag(panel, [item("title"), item(id)]),
            {cancelled:true, native:undefined, text:undefined});
        assert.equal(panel.drag.hasOutboundDrag(), false);
    }
    const video = { ...item("title"), type:"video", isAssetPackItem:false };
    assert.equal(drag(panel, [video]).native, video.path);
});

test("pack sequence drag prepares a project with media paths and leaves the source intact", t => {
    const { panel, item, root } = packFixture(t);
    const source = path.join(root, "cut.prproj");
    fs.writeFileSync(source, "<Path>__SC_MEDIA_DIR__</Path>");
    const result = drag(panel, [item("seq")]);
    assert.equal(path.extname(result.native), ".prproj");
    assert.notEqual(result.native, source);
    assert.ok(require("node:zlib").gunzipSync(fs.readFileSync(result.native)).toString().includes(panel.environment.ASSET_PACK_MEDIA_DIR));
    assert.equal(fs.readFileSync(source, "utf8"), "<Path>__SC_MEDIA_DIR__</Path>");
});

test("animated fonts use current text and AE drags use extracted projects", t => {
    const { panel, context, item } = packFixture(t);
    context.SCAepTools = {
        buildAnimatedFontMogrt(src, meta, text, w, h, out) { fs.writeFileSync(out, text); },
        extractAepFromMogrt(src, dir) {
            fs.mkdirSync(dir, {recursive:true});
            const aepPath = path.join(dir, "sample.aep");
            fs.writeFileSync(aepPath, "AE");
            return { aepPath };
        }
    };
    panel.dom.animatedFontTextInput.value = "";
    assert.equal(drag(panel, [item("font")]).cancelled, true);
    for (const text of ["ABC", "XYZ"]) {
        panel.dom.animatedFontTextInput.value = text;
        assert.equal(fs.readFileSync(drag(panel, [item("font")]).native, "utf8"), text);
    }
    panel.environment.HOST_CTX = {isAfterEffects:true};
    assert.equal(path.extname(drag(panel, [item("title")]).native), ".aep");
});

for (const [pitch, reverse] of [[12,false], [0,true], [12,true]]) {
    test("cold modified drag cancels before setting any file path, then succeeds " + [pitch,reverse], t => {
        const { panel, state, asset, warm, messages } = setup(t);
        Object.assign(state, {audioPitch:pitch,audioReverse:reverse});
        const cold = drag(panel, [asset]);
        assert.deepEqual(cold, {cancelled:true,native:undefined,text:undefined});
        assert.equal(panel.drag.hasOutboundDrag(), false);
        assert.ok(messages.length);
        warm();
        const stalePath = path.join(path.dirname(asset.path), "stale.wav");
        state.cachedModifiedAudioPath = stalePath;
        fs.writeFileSync(stalePath, "old render");
        const ready = drag(panel,[asset]);
        assert.notEqual(ready.native, stalePath);
        assert.equal(ready.cancelled, false);
        assert.notEqual(ready.native,asset.path);
        assert.equal(ready.native,ready.text);
        const wav = fs.readFileSync(ready.native);
        assert.equal(wav.readUInt32LE(40),pitch ? 4 : 8);
        if (reverse) assert.equal(wav.readInt16LE(44),32767);
    });
}

test("unmodified audio can still be dragged without a decoded buffer", t => {
    const { panel, state, asset } = setup(t);
    Object.assign(state,{audioPitch:0,audioReverse:false});
    assert.equal(drag(panel,[asset]).native,asset.path);
});

function manifestUpdate(version, builtAt, localDate, commit="222222222222") {
    return updates.checkForUpdates({
        localInfo:{version:"2.0.0",commit:"111111111111",builtAt:localDate},
        manifestUrl:"mock",
        fetchJson: async url => url === "mock" ? {ok:true,data:{version,builtAt,commit}} : {ok:false}
    }).then(result => result.hasUpdate);
}

test("release manifest never offers a downgrade even with a newer build timestamp", async () => {
    assert.equal(await manifestUpdate("1.0.0","",""),false);
    assert.equal(await manifestUpdate("1.9.9","2027-01-01","2026-01-01"),false);
    assert.equal(await manifestUpdate("2.1.0","",""),true);
});

test("same-version release manifest builds require a different commit and verifiably newer timestamp", async () => {
    assert.equal(await manifestUpdate("2.0.0","",""),false);
    assert.equal(await manifestUpdate("2.0.0","invalid","2026-01-01"),false);
    assert.equal(await manifestUpdate("2.0.0","2026-02-01","2026-01-01"),true);
    assert.equal(await manifestUpdate("2.0.0","2026-02-01","2026-01-01","1111111"),false);
    assert.equal(await manifestUpdate("2.0.0","2026-01-01T11:00:00+03:00","2026-01-01T09:00:00Z"),false);
});

test("a mixed drag cannot publish a partial selection and can retry after the decoder finishes", async t => {
    let decoded;
    const finished = new Promise(resolve => { decoded = resolve; });
    const { panel, asset } = setup(t, undefined, { getAudioContext: () => ({
        async decodeAudioData() {
            decoded();
            return { length:4, sampleRate:48000, numberOfChannels:1, getChannelData:() => Float32Array.of(0,1,0,-1) };
        }
    }) });
    const other = { type:"video", path:asset.path + ".mp4", normPath:asset.normPath + ".mp4" };
    fs.writeFileSync(other.path, "other");
    const result = drag(panel, [other,asset]);
    assert.deepEqual(result, {cancelled:true,native:undefined,text:undefined});
    await finished;
    await new Promise(resolve => setImmediate(resolve));
    const paths = drag(panel, [other,asset]).text.split("\n");
    assert.equal(paths[0], other.path);
    assert.notEqual(paths[1], asset.path);
    assert.equal(fs.readFileSync(paths[1], "ascii").slice(0,4), "RIFF");
});

test("a blocked output folder cancels drag without falling back to unmodified audio", t => {
    const { panel, asset, warm } = setup(t);
    const dir = panel.environment.RENDERED_AUDIO_DIR;
    fs.mkdirSync(path.dirname(dir), {recursive:true});
    fs.writeFileSync(dir, "blocked");
    warm();
    assert.deepEqual(drag(panel, [asset]), {cancelled:true,native:undefined,text:undefined});
    assert.equal(fs.readFileSync(dir, "utf8"), "blocked");
});

test("a changed render remains untouched after the user confirms cleanup", async t => {
    const { panel, asset, warm } = setup(t);
    warm();
    const output = panel.audioRender.renderModifiedAudioToWavFileSync(asset,12,true).path;
    fs.appendFileSync(output, "user edits");
    await panel.storage.cleanRenderedAudioFiles();
    assert.ok(fs.readFileSync(output,"utf8").endsWith("user edits"));
});

test("a packaged manager supersedes the cached legacy EXE outside the runtime", t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sc-manager-"));
    t.after(() => fs.rmSync(dir, { recursive:true, force:true }));
    const data = path.join(dir, "data");
    const helpers = path.join(dir, "support_files");
    const name = "StudioComposerInstaller.exe";
    fs.mkdirSync(data);
    fs.mkdirSync(helpers);
    fs.writeFileSync(path.join(data, name), "legacy");
    fs.writeFileSync(path.join(helpers, name), "current");
    assert.equal(updates.findLocalInstallerExe(dir, data), path.join(data, name));
    assert.deepEqual(fs.readdirSync(data), [name]);
    assert.equal(fs.readFileSync(path.join(data, name), "utf8"), "current");
});
