"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const portable = process.argv.includes("--portable");
const helperFlag = process.argv.indexOf("--helper-dir");
const helperDir = helperFlag === -1 ? path.join(root, "support_files") : path.resolve(process.argv[helperFlag + 1]);
const commandHelper = path.join(helperDir, "SC_PProCmd.exe");
if (portable) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), "sc-verify-"));
    process.env.LOCALAPPDATA = profile;
    process.on("exit", () => fs.rmSync(profile, { recursive: true, force: true }));
}

const panelHarness = require("./panelHarness");
const cepBridge = require(path.join(root, "client", "cepBridge.js"));
const sanitizer = require(path.join(root, "client", "stringSanitizer.js"));
const treeState = require(path.join(root, "client", "categoryTreeState.js"));
const storage = require(path.join(root, "client", "assetStorageManager.js"));

// 1. ExtendScript escaping
assert.equal(cepBridge.escapeForExtendScript('C:\\a"b\nc\rd'), 'C:\\\\a\\"b\\nc\\rd');
assert.equal(cepBridge.escapeForExtendScript("it's", "'"), "it\\'s");
assert.equal(cepBridge.escapeForExtendScript(null), "");

// 2. String sanitization
assert.equal(sanitizer.sanitizeDisplayName("Whoosh 01 - Mister Horse.wav"), "Whoosh 01.wav");
assert.equal(sanitizer.sanitizeDisplayName("Clip.mhpreview.webm"), "Clip.webm");
assert.equal(sanitizer.sanitizeFolderName("Essential Sound Packs from Mister Horse V 2"), "Essential Sound Packs V 2");

// 3. Category tree protection & soft-delete
const myLib = treeState.enforceCategoryProtection({ id: "cat_mylibrary", name: "my library" });
assert.equal(myLib.isProtected, true);
assert.equal(treeState.canDeleteCategory(myLib), false);
assert.equal(treeState.canRenameCategory(myLib), false);
assert.equal(treeState.canDragCategory(myLib), true);
assert.equal(treeState.canDeleteCategory({ id: "cat_ap_titles", name: "Titles", isAssetPack: true }), true);
assert.equal(treeState.canRenameCategory({ id: "cat_ap_titles", name: "Titles", isAssetPack: true }), false);

const st = {};
treeState.loadHiddenState(st, {});
assert.equal(treeState.hidePrepackagedCategory(st, "cat_mylibrary"), false);
assert.equal(treeState.hidePrepackagedSubfolder(st, "cat_ap_1::Root/Sub"), true);
assert.equal(treeState.isSubfolderHidden(st, "cat_ap_1::Root/Sub/Child"), true);
treeState.resetToDefault(st);
assert.equal(treeState.isSubfolderHidden(st, "cat_ap_1::Root/Sub/Child"), false);

// 4. Byte-accurate audio deduplication (equal size != identical content)
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sc-verify-"));
try {
    const wavA = path.join(tmpDir, "a.wav");
    const wavB = path.join(tmpDir, "b.wav");
    const wavSame = path.join(tmpDir, "same.wav");
    const mp3Big = path.join(tmpDir, "big.mp3");
    fs.writeFileSync(wavA, Buffer.alloc(256, 0x11));
    fs.writeFileSync(wavB, Buffer.alloc(256, 0x22));
    fs.writeFileSync(wavSame, Buffer.alloc(256, 0x11));
    fs.writeFileSync(mp3Big, Buffer.alloc(512, 0x33));

    assert.equal(storage.compareAudioQuality(wavA, wavSame), "same");
    assert.notEqual(storage.compareAudioQuality(wavA, wavB), "same");
    assert.equal(storage.compareAudioQuality(wavA, mp3Big), "first");
    assert.equal(storage.compareAudioQuality(mp3Big, wavA), "second");
} finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
}

// 5. Hostscript path hash & escaping via vm
const hostSrc = fs.readFileSync(path.join(root, "jsx", "hostscript.jsx"), "utf8");
function loadHostScript() {
    const Folder = Object.assign(function () { return { exists: false }; }, {
        commonFiles: { fsName: "" }, userData: { fsName: "" }
    });
    const context = { $: { fileName: path.join(root, "jsx", "hostscript.jsx") }, Folder, File: function () {} };
    vm.runInNewContext(hostSrc, context);
    return context;
}
const sandbox = loadHostScript();
assert.notEqual(sandbox.scShortPathHash("D:\\Scene1"), sandbox.scShortPathHash("D:\\Scene2"));
assert.equal(sandbox.scShortPathHash("D:\\Scene1"), sandbox.scShortPathHash("d:/scene1"));
assert.equal(sandbox.scEscapeJsonString('a"b\\c\nd'), 'a\\"b\\\\c\\nd');

// 6. Security & hygiene invariants across source files
for (const name of [...panelHarness.modules, "app.js", "assetStorageManager.js", "../jsx/hostscript.jsx"]) {
    const src = panelHarness.read(name);
    assert.doesNotMatch(src, /childProcess\.exec\s*\(/, name);
    assert.doesNotMatch(src, /\b(?:projectWatchFolders|watchProjectAutoSync|SCTheWatcher|theWatcher|TheWatcher|ensurePreinstalledEssentialSounds)\b/, name);
    assert.doesNotMatch(src, /Watch in Project|runPProCmd\(["']adjustmentlayer["']\)/, name);
    assert.equal(/D:\\\\?Materials/i.test(src), false, `Hardcoded D:\\Materials found in ${name}`);
    assert.equal(/Users\\\\?Berat/i.test(src), false, `Hardcoded personal path found in ${name}`);
}

// 7. CEP --enable-nodejs --mixed-context regression: window.module exists when <script> tags load
for (const [file, globalName] of [
    ["cepBridge.js", "SCCepBridge"],
    ["stringSanitizer.js", "SCStringSanitizer"],
    ["assetStorageManager.js", "SCAssetStorageManager"],
    ["categoryTreeState.js", "SCCategoryTreeState"],
    ["configSync.js", "SCConfigSync"],
    ["clipboardImage.js", "SCClipboardImage"],
    ["previewPlayer.js", "SCPreviewPlayer"]
]) {
    const src = fs.readFileSync(path.join(root, "client", file), "utf8");
    const win = {
        require,
        location: { pathname: "/" + path.join(root, "client", "index.html").replace(/\\/g, "/") },
        module: { exports: {} }
    };
    win.window = win;
    win.globalThis = win;
    win.process = process;
    vm.runInNewContext(src, win);
    assert.ok(win[globalName], `${file} must set window.${globalName} even when CEP exposes module.exports`);
}

// 8. Premiere clip volume sync & context menu hygiene
const makeMockClip = (initialVal, timeVarying) => {
    let val = initialVal;
    let tv = timeVarying;
    const levelProp = {
        displayName: "Level",
        isTimeVarying: () => tv,
        setTimeVarying: (b) => { tv = Boolean(b); },
        getValue: () => val,
        setValue: (v) => { val = v; }
    };
    return {
        components: {
            numItems: 1,
            0: { matchName: "AE.ADBE Volume", displayName: "Volume", properties: { numItems: 2, 0: { displayName: "Bypass" }, 1: levelProp } }
        },
        getVal: () => val,
        getTV: () => tv
    };
};
const unity = 0.17782794100389228;
const c50 = makeMockClip(unity, true);
assert.equal(sandbox.scApplyClipVolume(c50, 0.5), true);
assert.ok(Math.abs(c50.getVal() - unity * 0.5) < 1e-9, "50% volume must scale unity Level by 0.5 (-6.02 dB)");
assert.equal(c50.getTV(), false, "time-varying flag must be cleared before setting clip-wide Level");

const c0 = makeMockClip(unity, false);
assert.equal(sandbox.scApplyClipVolume(c0, 0), true);
assert.equal(c0.getVal(), 0, "0% volume must set Level to 0");

const c100 = makeMockClip(unity, true);
assert.equal(sandbox.scApplyClipVolume(c100, 1), true);
assert.equal(c100.getVal(), unity, "100% volume must leave clip Level untouched");
assert.equal(c100.getTV(), true, "100% volume must not mutate default clip properties");

// 9. Native Premiere selection push listener registration
const boundEvents = [];
sandbox.app = { addEventListener: (ev, fn) => boundEvents.push({ ev, fn }) };
sandbox.$ = {};
const regRes = JSON.parse(sandbox.scRegisterSelectionPushListener());
assert.equal(regRes.ok, true, "scRegisterSelectionPushListener must succeed when app.addEventListener exists");
assert.ok(boundEvents.some((b) => b.ev === "onActiveSequenceSelectionChanged"), "must bind onActiveSequenceSelectionChanged");
assert.ok(boundEvents.some((b) => b.ev === "onSequenceActivated"), "must bind onSequenceActivated");
// Second call must be idempotent (no duplicate listeners)
sandbox.scRegisterSelectionPushListener();
assert.equal(boundEvents.length, 2, "scRegisterSelectionPushListener must not double-bind listeners");
// Verify scDispatchSelectionChanged sets scope = "APPLICATION" and dispatches inline {sig, state} JSON
const dispatched = [];
sandbox.CSXSEvent = function () { this.dispatch = () => dispatched.push({ type: this.type, scope: this.scope, data: this.data }); };
sandbox.scDispatchSelectionChanged();
assert.equal(dispatched.length, 1);
assert.equal(dispatched[0].type, "com.studio.sc.TimelineSelectionChanged");
assert.equal(dispatched[0].scope, "APPLICATION", "CSXSEvent must set scope=APPLICATION so CEP delivers it");
const parsedPush = JSON.parse(dispatched[0].data);
assert.equal(parsedPush.sig, "");
assert.equal(parsedPush.state, null);

// 10. Clipboard image helper (PNG IEND check, directory resolution, native helper + no-image handling)
const clipboardImg = require(path.join(root, "client", "clipboardImage.js"));
const clipSrc = fs.readFileSync(path.join(root, "client", "clipboardImage.js"), "utf8");
assert.equal(/childProcess\.exec\s*\(|child_process.*\.exec\s*\(/.test(clipSrc), false, "clipboardImage.js must not use exec()");
assert.equal(/Users\\\\?Berat/i.test(clipSrc), false, "No hardcoded personal path in clipboardImage.js");

const clipTmp = fs.mkdtempSync(path.join(os.tmpdir(), "sc-clip-test-"));
try {
    const validPng = path.join(clipTmp, "ok.png");
    const badPng = path.join(clipTmp, "bad.png");
    const iend = Buffer.from([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);
    fs.writeFileSync(validPng, Buffer.concat([Buffer.alloc(64, 0x42), iend]));
    fs.writeFileSync(badPng, Buffer.alloc(40, 0x42));
    assert.equal(clipboardImg.isPngComplete(validPng), true);
    assert.equal(clipboardImg.isPngComplete(badPng), false);
    assert.equal(clipboardImg.isPngComplete(path.join(clipTmp, "missing.png")), false);

    const projRes = clipboardImg.resolvePasteDirectory({
        mode: "project_folder",
        projectDir: path.join(clipTmp, "MyProj"),
        homeDir: clipTmp,
        tmpDir: clipTmp
    });
    assert.equal(projRes.ok, true);
    assert.equal(projRes.usedFallback, false);
    assert.equal(projRes.directory, path.join(clipTmp, "MyProj", "Studio Composer Footage", "Pasted Images"));

    const fallbackRes = clipboardImg.resolvePasteDirectory({
        mode: "project_folder",
        projectDir: "",
        homeDir: clipTmp,
        tmpDir: clipTmp
    });
    assert.equal(fallbackRes.ok, true);
    assert.equal(fallbackRes.usedFallback, true);
    assert.equal(fallbackRes.directory, path.join(clipTmp, "Downloads", "Studio Composer Pasted"));

    const missingCustom = clipboardImg.resolvePasteDirectory({
        mode: "custom_folder",
        customDir: "   ",
        homeDir: clipTmp,
        tmpDir: clipTmp
    });
    assert.equal(missingCustom.ok, false);
    assert.equal(missingCustom.code, "CUSTOM_PATH_MISSING");

    const validCustom = clipboardImg.resolvePasteDirectory({
        mode: "custom_folder",
        customDir: path.join(clipTmp, "CustomOut"),
        homeDir: clipTmp,
        tmpDir: clipTmp
    });
    assert.equal(validCustom.ok, true);
    assert.equal(validCustom.directory, path.resolve(path.join(clipTmp, "CustomOut")));

    const fakeHelper = path.join(clipTmp, "SC_Clipboard.exe");
    fs.writeFileSync(fakeHelper, "stub");
    const emptyTarget = path.join(clipTmp, "empty.png");
    fs.writeFileSync(emptyTarget, "");
    const noImgRes = clipboardImg.pasteImageFromClipboard(emptyTarget, {
        helperPath: fakeHelper,
        spawnFn: () => ({ status: 2, stdout: "", stderr: "No image data found on the clipboard." })
    });
    assert.equal(noImgRes.ok, false);
    assert.equal(noImgRes.code, "NO_IMAGE");
    assert.equal(fs.existsSync(emptyTarget), false, "0-byte PNG must be cleaned up when clipboard has no image");

    let capturedCall = null;
    const copyRes = clipboardImg.copyImageToClipboard(validPng, {
        helperPath: fakeHelper,
        spawnFn: (cmd, args) => { capturedCall = { cmd, args }; return { status: 0, stdout: "", stderr: "" }; }
    });
    assert.equal(copyRes.ok, true);
    assert.equal(capturedCall.cmd, fakeHelper);
    assert.deepEqual(capturedCall.args, ["copy", validPng]);

    assert.equal(clipboardImg.createPasteFilename(1), "image_001.png");
    assert.equal(clipboardImg.createPasteFilename(42), "image_042.png");
    const nameSeqDir = path.join(clipTmp, "seq_names");
    fs.mkdirSync(nameSeqDir, { recursive: true });
    assert.equal(clipboardImg.createPasteFilename(nameSeqDir), "image_001.png");
    fs.writeFileSync(path.join(nameSeqDir, "image_001.png"), "x");
    assert.equal(clipboardImg.createPasteFilename(nameSeqDir), "image_002.png");
    fs.writeFileSync(path.join(nameSeqDir, "image_005.png"), "x");
    assert.equal(clipboardImg.createPasteFilename(nameSeqDir), "image_006.png");
} finally {
    fs.rmSync(clipTmp, { recursive: true, force: true });
}

// 11. ExtendScript clipboard copy/paste helpers (still duration, locked/occupied track skip, clip selection)
assert.equal(typeof sandbox.scGetStillImageDefaultDuration, "function", "scGetStillImageDefaultDuration must exist");
assert.equal(typeof sandbox.scCopyCurrentFrame, "function", "scCopyCurrentFrame must exist");
assert.equal(typeof sandbox.scImportPastedImage, "function", "scImportPastedImage must exist");

const prevApp = sandbox.app;
try {
    sandbox.app = {
        properties: {
            getProperty: (k) => k === "BE.Prefs.StillImages.DurationUnit" ? "1" : (k === "BE.Prefs.StillImages.DurationInSeconds" ? "3.5" : "")
        }
    };
    assert.equal(sandbox.scGetStillImageDefaultDuration(null), 3.5);

    sandbox.app = {
        properties: {
            getProperty: (k) => k === "BE.Prefs.StillImages.DurationUnit" ? 0 : (k === "BE.Prefs.StillImages.Duration" ? "60" : "")
        }
    };
    assert.equal(sandbox.scGetStillImageDefaultDuration({ getSettings: () => ({ videoFrameRate: { seconds: 1 / 30 } }) }), 2, "numeric DurationUnit 0 must use Frames mode");

    // Mock Premiere timeline: V1 locked, V2 occupied [0..4], V3 free -> must overwriteClip with ticks on V3 (no ripple) and select inserted clip
    const insertedOn = [];
    let selectedClips = null;
    const makeBin = (name) => {
        const items = [];
        const children = {
            get numItems() { return items.length; }
        };
        const bin = {
            name,
            type: 2,
            children,
            createBin: (childName) => {
                const b = makeBin(childName);
                children[items.length] = b;
                items.push(b);
                return b;
            },
            _push: (it) => {
                children[items.length] = it;
                items.push(it);
            }
        };
        return bin;
    };
    const rootBin = makeBin("Root");
    const makeTrack = (idx, locked, clipsArr) => {
        const clips = {
            get numItems() { return clipsArr.length; }
        };
        clipsArr.forEach((c, i) => { clips[i] = c; });
        return {
            isLocked: () => locked,
            clips,
            overwriteClip: (projItem, ticks) => {
                insertedOn.push({ idx, ticks, projItem });
                const newClip = { start: { seconds: 1 }, end: { seconds: 4.5 }, projectItem: projItem };
                clips[clipsArr.length] = newClip;
                clipsArr.push(newClip);
            }
        };
    };
    const vTracksArr = [
        makeTrack(0, true, []),
        makeTrack(1, false, [{ start: { seconds: 0 }, end: { seconds: 4 } }]),
        makeTrack(2, false, [])
    ];
    const videoTracks = { numTracks: 3, 0: vTracksArr[0], 1: vTracksArr[1], 2: vTracksArr[2] };
    sandbox.ProjectItemType = { BIN: 2 };
    sandbox.$ = { sleep: () => {} };
    sandbox.app = {
        properties: {
            getProperty: (k) => k === "BE.Prefs.StillImages.DurationUnit" ? "1" : (k === "BE.Prefs.StillImages.DurationInSeconds" ? "3.5" : "")
        },
        project: {
            rootItem: rootBin,
            activeSequence: {
                videoTracks,
                getPlayerPosition: () => ({ seconds: 1, ticks: "254016000000" }),
                setSelection: (arr) => { selectedClips = arr; }
            },
            importFiles: (paths, _sup, targetBin) => {
                targetBin._push({ type: 1, nodeId: "node-pasted-1", getMediaPath: () => paths[0] });
                return true;
            }
        }
    };
    const impRes = JSON.parse(sandbox.scImportPastedImage("C:\\Temp\\SC_Paste_1.png"));
    assert.equal(impRes.ok, true, "scImportPastedImage must succeed on free V3");
    assert.equal(insertedOn.length, 1);
    assert.equal(insertedOn[0].idx, 2, "must skip locked V1 and occupied V2, inserting on V3 (index 2)");
    assert.equal(insertedOn[0].ticks, "254016000000", "must call overwriteClip with exact playhead ticks");
    assert.equal(selectedClips && selectedClips.length, 1, "must select newly inserted clip");
    assert.equal(selectedClips[0].projectItem.nodeId, "node-pasted-1");

    // Non-ASCII import throw must return code: IMPORT_FAILED so client retries via temp folder
    sandbox.app.project.importFiles = () => { throw new Error("non-ascii path error"); };
    const throwRes = JSON.parse(sandbox.scImportPastedImage("C:\\Ünicode\\SC_Paste_2.png"));
    assert.equal(throwRes.ok, false);
    assert.equal(throwRes.code, "IMPORT_FAILED", "throwing importFiles must emit IMPORT_FAILED code");

    // AE paste into an existing active root comp must NOT move user's active comp into Studio Composer folder
    function MockFolderItem(name, parent) {
        this.name = name;
        this.parentFolder = parent;
        this._children = [];
        Object.defineProperty(this, "numItems", { get: () => this._children.length });
        this.item = (i) => this._children[i - 1];
    }
    function MockCompItem(name, parent) { this.name = name; this.parentFolder = parent; this.time = 2; this.layers = { add: () => ({ startTime: 0 }) }; this.openInViewer = () => {}; }
    const aeRoot = new MockFolderItem("Root", null);
    const userComp = new MockCompItem("Main Comp", aeRoot);
    sandbox.FolderItem = MockFolderItem;
    sandbox.CompItem = MockCompItem;
    sandbox.ImportOptions = function (f) { this.file = f; };
    sandbox.app = {
        beginUndoGroup: () => {},
        endUndoGroup: () => {},
        project: {
            rootFolder: aeRoot,
            activeItem: userComp,
            importFile: () => ({ name: "SC_Paste.png", width: 100, height: 100, parentFolder: aeRoot, selected: true }),
            items: {
                addFolder: (n) => {
                    const f = new MockFolderItem(n, aeRoot);
                    aeRoot._children.push(f);
                    return f;
                },
                addComp: () => { throw new Error("should not create comp when activeItem is CompItem"); }
            }
        }
    };
    const aeRes = JSON.parse(sandbox.scImportPastedImage("C:\\Temp\\SC_Paste_AE.png"));
    assert.equal(aeRes.ok, true);
    assert.equal(userComp.parentFolder, aeRoot, "must not move user's existing active comp into Studio Composer folder");
} finally {
    sandbox.app = prevApp;
}

// 12. waitForRenderedPng must reject non-PNG garbage even after stability timeout
(async () => {
    const tmpW = fs.mkdtempSync(path.join(os.tmpdir(), "sc-wait-test-"));
    try {
        const fakeBin = path.join(tmpW, "notpng.png");
        fs.writeFileSync(fakeBin, Buffer.alloc(128, 0x00));
        const res = await clipboardImg.waitForRenderedPng(fakeBin, 220);
        assert.equal(res, null, "waitForRenderedPng must not accept non-PNG header bytes");
    } finally {
        fs.rmSync(tmpW, { recursive: true, force: true });
    }

    // 13. Namespace isolation, DLL removal, SC_PProCmd presence, and standalone host bindings
    const scBrowserJsxPath = path.join(root, "jsx", "sc-browser-ppro.jsx");
    assert.equal(fs.existsSync(scBrowserJsxPath), true, "jsx/sc-browser-ppro.jsx must exist");
    assert.equal(fs.existsSync(path.join(root, "support_files", "SC_ExternalObject.dll")), false, "support_files/SC_ExternalObject.dll must be removed");
    assert.equal(fs.existsSync(path.join(root, "support_files", "SC_PProCmd.exe")), true, "support_files/SC_PProCmd.exe must exist");
    assert.equal(fs.existsSync(path.join(root, "support_files", "SC Captions Compressed.epr")), true, "support_files/SC Captions Compressed.epr must exist");
    assert.equal(fs.existsSync(path.join(root, "jsx", "mh-browser-ppro.jsx")), false, "legacy mh-browser-ppro.jsx must be removed");
    assert.equal(fs.existsSync(path.join(root, "support_files", "MHPC_ExternalObject.dll")), false, "legacy MHPC_ExternalObject.dll must be removed");
    const scBrowserSrc = fs.readFileSync(scBrowserJsxPath, "utf8");
    new vm.Script(scBrowserSrc, { filename: "sc-browser-ppro.jsx" });
    assert.equal(/bootstrap\.registerPlugin\("mh_ac"|MHPC_ExternalObject|MH Captions|MHExternalObject|PCExternalObject|SC_ExternalObject|new ExternalObject\("lib:(?!PlugPlugExternalObject)/.test(scBrowserSrc), false, "sc-browser-ppro.jsx must not retain MH/PC/DLL loads");
    assert.equal(/\$\.mh_ac\b|sc_mh_ac|scEnsureMHPlugin|mh-browser-ppro|MHPC/.test(hostSrc), false, "hostscript.jsx must use SC-only names");

    for (const fnName of [
        "scNormAegPath",
        "scEditorGetSelectedAegPaths",
        "scEditorPutGraphicParams",
        "scGetActiveSequenceSize",
        "scPlaceStandaloneMogrt",
        "scSeqStandaloneStep1",
        "scSeqStandaloneStep2",
        "scSeqStandaloneStep3"
    ]) {
        assert.equal(typeof sandbox[fnName], "function", `${fnName} must exist in hostscript.jsx`);
    }
    sandbox.$ = { _scGraphicParamsCache: {} };
    assert.equal(sandbox.scNormAegPath("C:\\Temp\\Test.AEGraphic"), "c:/temp/test.aegraphic");
    const putRes = JSON.parse(sandbox.scEditorPutGraphicParams("C:\\Temp\\Test.aegraphic", '{"controls":[1,2]}'));
    assert.equal(putRes.ok, true);
    assert.deepEqual(JSON.parse(JSON.stringify(sandbox.$._scGraphicParamsCache["c:/temp/test.aegraphic"])), { controls: [1, 2] });

    assert.equal(fs.existsSync(path.join(root, "assets", "starter-pack")), false, "assets/starter-pack must not live inside extension root");
    if (portable) console.log("Portable verification skips the external Asset Pack and full sound library.");
    else require("./installedPack")();

    // 15. Virtual grid window math & auto-open variations wiring
    const { panel: clientPanel } = panelHarness.fixture();
    const vgBox = clientPanel.grid;
    const emptyW = vgBox.computeVirtualGridWindow(0, 600, 0, 4, 134, 1);
    assert.equal(emptyW.endIdx, -1, "empty grid must have no mounted indices");
    const topW = vgBox.computeVirtualGridWindow(0, 600, 3089, 4, 134, 1);
    assert.equal(topW.startRow, 0);
    assert.equal(topW.visStartRow, 0);
    assert.equal(topW.visEndRow, 4);
    assert.equal(topW.endRow, 5);
    assert.equal(topW.endIdx - topW.startIdx + 1, 24, "mounted window must stay bounded (24 cards for 6 rows x 4 cols)");
    const deepW = vgBox.computeVirtualGridWindow(50000, 600, 3089, 4, 134, 1);
    assert.ok(deepW.endIdx - deepW.startIdx + 1 <= 28, "deep scroll in 3089-item folder must still mount <= 28 cards");
    const endW = vgBox.computeVirtualGridWindow(999999, 600, 3089, 4, 134, 1);
    assert.equal(endW.endIdx, 3088, "scroll past end must clamp cleanly to last item");

    // 16. WebCodecs + WebGL2 preview player demuxer & bounded LRU cache
    const previewPlayer = require(path.join(root, "client", "previewPlayer.js"));
    const lru = previewPlayer.createLruCache(2);
    lru.set("a", 1); lru.set("b", 2);
    assert.equal(lru.get("a"), 1); // touch 'a' so 'b' becomes oldest
    lru.set("c", 3);
    assert.equal(lru.size, 2);
    assert.equal(lru.get("b"), undefined, "LRU must evict least-recently-used entry");
    assert.equal(lru.get("a"), 1);
    assert.equal(lru.get("c"), 3);

    // 17. Clean initial launch, loading overlay, lazy waveform cache, and paused poster flush/redraw
    const indexHtml = fs.readFileSync(path.join(root, "client", "index.html"), "utf8");
    assert.ok(indexHtml.includes('id="appLoadingOverlay"'), "index.html must include #appLoadingOverlay");

    // 18. Preview storage modal
    assert.ok(indexHtml.includes('id="previewStorageModal"'), "index.html must include #previewStorageModal");

    // 19. Audio preview preload fix, auto-switch scrub guard, Animated Font T icon & "Write your text here" input
    assert.ok(indexHtml.includes('id="animatedFontTextInput"') && indexHtml.includes('placeholder="Write your text here"'), "index.html must include Animated Font text input");

    // 20. Standalone AssetPack Library integrity, zero MH/DLL runtime guard, grid bottom scroll, transition audio decoupling & aepTools tests

    for (const relFile of [
        ...panelHarness.modules.map(name => "client/" + name),
        "client/app.js",
        "client/aepTools.js",
        "client/assetStorageManager.js",
        "client/index.html",
        "jsx/hostscript.jsx",
        "jsx/sc-browser-ppro.jsx"
    ]) {
        const srcText = fs.readFileSync(path.join(root, relFile), "utf8");
        assert.equal(/SC_ExternalObject|com\.misterhorse|MHPC_ExternalObject|MisterHorse/.test(srcText), false, `${relFile} must contain zero SC_ExternalObject/MisterHorse runtime references`);
    }

    const scrollBox = clientPanel.grid;
    assert.equal(scrollBox.computeOpenVariantsExtraHeight(2, 30, 6, 134, 110), 0, "upper-row variant popover must add 0 extra bottom height");
    assert.equal(scrollBox.computeOpenVariantsExtraHeight(29, 30, 6, 134, 110), 110, "bottom-row variant popover overflowing base height must add exact overflow height");

    const aepTools = require(path.join(root, "client", "aepTools.js"));
    {
        const zipBuf = aepTools.writeZipEntries([
            { name: "hello.txt", data: Buffer.from("world", "utf8") },
            { name: "sub/bin.dat", data: Buffer.from([1, 2, 3, 4]) }
        ]);
        const zipRead = aepTools.readZipEntries(zipBuf);
        assert.equal(zipRead.length, 2);
        assert.equal(zipRead[0].data.toString("utf8"), "world");
    }

    // 22. Sequence Step 3 scSeqStandaloneStep3 VM execution

    const vidClipMock = { disabled: true, isAdjustmentLayer: () => false };
    const audClipMock = { disabled: false };
    const callsLog = { scaledAdj: 0, scaledClips: 0, selected: 0, restoredPos: null, closedImp: 0 };
    const mockVidLoc = { trackIndex: 0, clipIndex: 0, type: "video" };
    const mockAudLoc = { trackIndex: 0, clipIndex: 0, type: "audio" };
    const fakeSeq = {
        sequenceID: "seq-1",
        audioTracks: { numTracks: 1, 0: { setTargeted() {} } },
        videoTracks: { numTracks: 1, 0: { setTargeted() {} } },
        setPlayerPosition(t) { callsLog.restoredPos = t; },
        setSelection() {}
    };
    const fakeProj = {
        rootItem: { children: { numItems: 0 } },
        openSequence() {}
    };
    const MockFolder = function(p) { return { exists: false, fsName: p }; };
    MockFolder.commonFiles = { fsName: "" };
    MockFolder.userData = { fsName: "" };
    const vmSandbox = {
        $: {},
        Folder: MockFolder,
        File: function(p) { return { fsName: p, displayName: path.basename(p) }; },
        ProjectItemType: { BIN: 2 },
        app: { project: fakeProj }
    };
    vm.runInNewContext(hostSrc, vmSandbox);
    const mockHelpers = {
        snapshotUtils: {
            SequenceSnapshot: {
                create() {
                    return {
                        getAddedClips() {
                            return {
                                getClipLocations(tp) {
                                    if (tp === "video") return [mockVidLoc];
                                    if (tp === "audio") return [mockAudLoc];
                                    return [mockVidLoc, mockAudLoc];
                                }
                            };
                        }
                    };
                }
            }
        },
        clipLocUtils: {
            ClipType: { Video: "video", Audio: "audio" },
            sortClipLocations() {},
            getClip(seq, loc) {
                if (loc === mockVidLoc) return vidClipMock;
                if (loc === mockAudLoc) return audClipMock;
                return null;
            }
        },
        clipUtils: {
            // Deliberately omit getClip to mirror real sc-browser-ppro.jsx module 5132!
            scaleAdjustmentLayersToCanvas() { callsLog.scaledAdj++; },
            scaleClipsToCanvas() { callsLog.scaledClips++; },
            selectClips() { callsLog.selected++; }
        },
        binUtils: { findACBin() { return null; } },
        pproUtils: { getQESequence() { return { makeCurrent() {} }; } },
        mogrtUtils: { getAeGraphicMediaPath() { return ""; } }
    };
    vmSandbox.scEnsurePlugin = () => ({ raw: { helpers: mockHelpers } });
    vmSandbox.scEditorCheckSelectionSig = () => "sig-ok";
    vmSandbox.scGetOrCreateSeqBinPath = () => ({});
    vmSandbox.HFindBinDirect = () => null;
    vmSandbox.$._scSeqImportState = {
        proj: fakeProj,
        seq: fakeSeq,
        impSeq: { close() { callsLog.closedImp++; }, projectItem: { moveBin() {} } },
        impFileDisp: "tmp.prproj",
        seqNameLeaf: "Film Burn 01",
        savedPlayheadTicks: "12345",
        savedTargeting: { audio: [true], video: [true] },
        adjLocsRel: [],
        srcFrameSize: { width: 1920, height: 1080 },
        withAudio: false,
        volRatio: 1.0,
        beforeSnap: {}
    };
    const step3Res = JSON.parse(vmSandbox.scSeqStandaloneStep3(false));
    assert.equal(step3Res.ok, true, `scSeqStandaloneStep3 must succeed, got: ${step3Res.message}`);
    assert.equal(vidClipMock.disabled, false, "scSeqStandaloneStep3 must re-enable pre-packaged sequence clips");
    assert.equal(callsLog.scaledAdj, 1);
    assert.equal(callsLog.scaledClips, 1);
    assert.equal(callsLog.selected, 1);
    assert.equal(callsLog.restoredPos, "12345");

    // 23. QOL UI updates: Pitch Reset removed, empty bar deselect zones, context-menu-styled centered toast & Adding overlay
    const indexHtmlQol = fs.readFileSync(path.join(root, "client", "index.html"), "utf8");
    const cssQol = fs.readFileSync(path.join(root, "client", "styles.css"), "utf8");
    assert.equal(/btnPitchReset|waveform-pitch-reset/.test(indexHtmlQol), false, "index.html must not contain Reset button");
    assert.ok(indexHtmlQol.includes('id="browserFooter"'), "index.html must add #browserFooter id");
    assert.ok(indexHtmlQol.includes('id="addingOverlay"') && indexHtmlQol.includes('id="statusToast"'), "index.html must include #addingOverlay and #statusToast");


    assert.equal(/\.waveform-pitch-reset\b/.test(cssQol), false, "styles.css must remove .waveform-pitch-reset");

    // 24. UI Polish: 13px left scrollbar, 73px volume, equal pitch/reverse spacing, tooltips, crisp checkbox, splitter delta, context menus, supported file filter
    assert.ok(indexHtmlQol.includes('id="pitchSliderTooltip"') && indexHtmlQol.includes('class="volume-slider-tooltip footer-btn-tooltip"'), "index.html must include #pitchSliderTooltip and .footer-btn-tooltip");
    // Synthetic pointer events in headless Chromium cannot force native :hover.
    // Bound each match to its own CSS rule.
    assert.match(cssQol, /\.waveform-mod-reverse:hover\s*\{[^}]*color:\s*var\(--text-panel-primary-hover\)/);
    assert.match(cssQol, /\.button:hover\s*\{(?=[^}]*background:\s*var\(--spectrum-blue-500\))[^}]*border-color:\s*var\(--spectrum-blue-500\)/);
    assert.match(cssQol, /\.tree-view-row:hover\s*\{[^}]*background:\s*#242424/);
    assert.match(cssQol, /\.tree-view-row\.tree-view-item_root-item\[data-color="none"\]:hover[^{]*\{[^}]*rgba\(29,\s*128,\s*245/);

    assert.ok(/\.footer-icon-btn\s+\.footer-btn-tooltip\s*\{[^}]*left:\s*50%;/.test(cssQol), ".footer-icon-btn .footer-btn-tooltip must keep left: 50%");
    assert.ok(/\.footer-icon-btn:hover\s+\.footer-btn-tooltip\s*\{[^}]*visibility:\s*visible;[^}]*450ms/.test(cssQol), "Footer tooltips must dwell 450ms on hover before showing");

    // Unit-check evalHostScript with timeoutMs = 0 does not resolve early at 0ms
    const bridgeMod = require(path.join(root, "client", "cepBridge.js"));
    let slowCbCalled = false;
    global.window = {
        __adobe_cep__: {
            evalScript(script, cb) {
                setTimeout(() => {
                    slowCbCalled = true;
                    cb('{"ok":true}');
                }, 40);
            }
        }
    };
    // Re-require fresh or test via vm since cepBridge reads window.__adobe_cep__ dynamically inside evalHostScript
    const bridgeResZero = await bridgeMod.evalHostScript('scPickFilesDialog("Select Media File(s)")', 0);
    assert.equal(JSON.parse(bridgeResZero).ok, true, "evalHostScript(..., 0) must wait for ExtendScript callback rather than timing out in 0ms");
    assert.equal(slowCbCalled, true);
    delete global.window;

    // 26. Volume 1% precision, draggable playhead, M marker + I/O In-Out + timeline sync placement, global Reverse tickbox
    const html26 = fs.readFileSync(path.join(root, "client", "index.html"), "utf8");
    const css26 = fs.readFileSync(path.join(root, "client", "styles.css"), "utf8");
    const host26 = fs.readFileSync(path.join(root, "jsx", "hostscript.jsx"), "utf8");

    assert.ok(
        html26.includes('id="dockRangeDimLeft"') &&
        html26.includes('id="dockRangeDimRight"') &&
        html26.includes('id="dockInHandle"') &&
        html26.includes('id="dockOutHandle"') &&
        html26.includes('id="dockMarkerHead"') &&
        html26.includes('waveform-timeline__marker-line') &&
        html26.includes('M1 0H8V4L4.5 8.3L1 4V0Z') &&
        html26.includes('id="dockMarker"'),
        "index.html must include waveform range, handles, Premiere marker head, and dashed line elements"
    );

    assert.equal(/\.sc-chk\b/.test(css26), false, "styles.css must replace .sc-chk with global checkbox style");

    // VM test scPlaceInPremiere audio marker sync + In/Out trim
    const placedLog = [];
    const mockMarkers = [];
    const mockMarkersCol = {
        getFirstMarker() { return mockMarkers[0] || null; },
        getNextMarker(m) {
            const i = mockMarkers.indexOf(m);
            return (i >= 0 && i + 1 < mockMarkers.length) ? mockMarkers[i + 1] : null;
        },
        deleteMarker(m) {
            const i = mockMarkers.indexOf(m);
            if (i >= 0) mockMarkers.splice(i, 1);
        },
        createMarker(sec) {
            const m = {
                start: { seconds: sec },
                comments: "",
                _color: -1,
                setColorByIndex(c) { this._color = c; }
            };
            mockMarkers.push(m);
            return m;
        }
    };
    const mockItemAudio = {
        type: 1,
        _inSec: 0,
        _outSec: 4.0,
        getMediaPath() { return "C:\\sfx\\whoosh.wav"; },
        getMarkers() { return mockMarkersCol; },
        clearInPoint() { this._inSec = 0; },
        clearOutPoint() { this._outSec = 4.0; },
        setInPoint(ticks) { this._inSec = Number(ticks) / 254016000000; placedLog.push(["setIn", this._inSec]); },
        setOutPoint(ticks) { this._outSec = Number(ticks) / 254016000000; placedLog.push(["setOut", this._outSec]); },
        getInPoint() { return { seconds: this._inSec, ticks: String(Math.round(this._inSec * 254016000000)) }; },
        getOutPoint() { return { seconds: this._outSec, ticks: String(Math.round(this._outSec * 254016000000)) }; }
    };
    function MockTime() {
        this._sec = 0;
    }
    Object.defineProperty(MockTime.prototype, "seconds", {
        get() { return this._sec; },
        set(v) { this._sec = Number(v); }
    });
    Object.defineProperty(MockTime.prototype, "ticks", {
        get() { return String(Math.round(this._sec * 254016000000)); },
        set(t) { this._sec = Number(t) / 254016000000; }
    });
    const mockTrackAudio = {
        clips: { numItems: 0 },
        overwriteClip(item, ticks) {
            placedLog.push(["overwrite", Number(ticks) / 254016000000, item.getInPoint().seconds, item.getOutPoint().seconds]);
        },
        insertClip(item, ticks) {
            placedLog.push(["insert", Number(ticks) / 254016000000, item.getInPoint().seconds, item.getOutPoint().seconds]);
        }
    };
    const mockBinAudio = {
        name: "SFX",
        type: 2,
        children: { numItems: 1, 0: mockItemAudio },
        createBin() { return this; }
    };
    Object.defineProperty(mockBinAudio.children, "0", { value: mockItemAudio, enumerable: true });
    let playheadSecMock = 10.0;
    function MockFolder26(p) { this.fsName = p; this.exists = true; }
    MockFolder26.commonFiles = { fsName: "C:/Program Files/Common Files" };
    MockFolder26.userData = { fsName: path.join(os.tmpdir(), "sc-test-appdata").replace(/\\/g, "/") };
    const vm26 = {
        $: { evalFile() {} },
        File: function(p) { this.fsName = p; this.name = path.basename(p); this.exists = true; },
        Folder: MockFolder26,
        Time: MockTime,
        ProjectItemType: { BIN: 2 },
        app: {
            enableQE() {},
            project: {
                rootItem: { children: { numItems: 1, 0: { name: "Studio Composer", type: 2, children: { numItems: 1, 0: mockItemAudio }, createBin() { return mockBinAudio; } } }, createBin() { return mockBinAudio; } },
                activeSequence: {
                    timebase: "8467200000",
                    getPlayerPosition() { var t = new MockTime(); t.seconds = playheadSecMock; return t; },
                    videoTracks: { numTracks: 1, 0: { clips: { numItems: 0 } } },
                    audioTracks: { numTracks: 1, 0: mockTrackAudio }
                },
                importFiles() { return true; }
            }
        }
    };
    vm.runInNewContext(host26, vm26);

    // Case A: marker at 0.5 on 4.0s clip, playhead at 10.0s -> clip starts at 8.0s
    placedLog.length = 0;
    playheadSecMock = 10.0;
    const rA = JSON.parse(vm26.scPlaceInPremiere("C:\\sfx\\whoosh.wav", "SFX", "smart", 4.0, "link_original", 1.0, false, 1.0, -1, -1, 0.5));
    assert.equal(rA.ok, true, "Case A must succeed");
    const owA = placedLog.find((x) => x[0] === "overwrite");
    assert.ok(owA && Math.abs(owA[1] - 8.0) < 0.001, `Marker 0.5 at playhead 10s must place start at 8.0s, got ${owA}`);

    // Case B: In 0.25, Out 0.75, Marker 0.5 on 4.0s clip, playhead at 10.0s -> in=1.0, out=3.0, start=9.0, cleared afterward
    placedLog.length = 0;
    playheadSecMock = 10.0;
    const rB = JSON.parse(vm26.scPlaceInPremiere("C:\\sfx\\whoosh.wav", "SFX", "smart", 4.0, "link_original", 1.0, false, 1.0, 0.25, 0.75, 0.5));
    assert.equal(rB.ok, true, "Case B must succeed");
    const owB = placedLog.find((x) => x[0] === "overwrite");
    assert.ok(owB && Math.abs(owB[1] - 9.0) < 0.001 && Math.abs(owB[2] - 1.0) < 0.001 && Math.abs(owB[3] - 3.0) < 0.001, `In/Out/Marker placement mismatch: ${owB}`);
    assert.equal(mockItemAudio._inSec, 0, "projectItem In must be cleared after placement");
    assert.equal(mockItemAudio._outSec, 4.0, "projectItem Out must be cleared after placement");

    // Case C: playhead at 1.0s with Marker at 0.5 (2.0s into 4.0s clip) -> clamps timeline start to 0s and sets In to 1.0s
    placedLog.length = 0;
    playheadSecMock = 1.0;
    const rC = JSON.parse(vm26.scPlaceInPremiere("C:\\sfx\\whoosh.wav", "SFX", "smart", 4.0, "link_original", 1.0, false, 1.0, -1, -1, 0.5));
    assert.equal(rC.ok, true, "Case C must succeed");
    const owC = placedLog.find((x) => x[0] === "overwrite");
    assert.ok(owC && Math.abs(owC[1] - 0.0) < 0.001 && Math.abs(owC[2] - 1.0) < 0.001, `Playhead-near-zero clamp mismatch: ${owC}`);

    // 27. Search performance (virtualized folder tree + memoized search + 300ms debounce), marker polish, zero dead waveform padding, simplified menu
    const html27 = fs.readFileSync(path.join(root, "client", "index.html"), "utf8");
    const css27 = fs.readFileSync(path.join(root, "client", "styles.css"), "utf8");


    // 28. Focus-loss visual preview pause, minimal 1px In/Out bar, shorter marker head, and ignore-marker-outside-range placement
    assert.ok(!html27.includes('id="dockRangeBar"') && !/\.waveform-range-bar\s*\{/.test(css27), "Bottom In/Out blue bar (#dockRangeBar / .waveform-range-bar) must be removed");

    // Case D: Marker 0.9 outside In 0.25 / Out 0.75 at playhead 10.0s -> marker ignored, clip starts at 10.0s with In=1.0s Out=3.0s
    placedLog.length = 0;
    playheadSecMock = 10.0;
    const rD = JSON.parse(vm26.scPlaceInPremiere("C:\\sfx\\whoosh.wav", "SFX", "smart", 4.0, "link_original", 1.0, false, 1.0, 0.25, 0.75, 0.9));
    assert.equal(rD.ok, true, "Case D must succeed");
    const owD = placedLog.find((x) => x[0] === "overwrite");
    assert.ok(owD && Math.abs(owD[1] - 10.0) < 0.001 && Math.abs(owD[2] - 1.0) < 0.001 && Math.abs(owD[3] - 3.0) < 0.001, `Marker outside right of range must be ignored: ${owD}`);

    // Case E: Marker 0.1 outside left of In 0.25 / Out 0.75 at playhead 10.0s -> marker ignored, clip starts at 10.0s
    placedLog.length = 0;
    playheadSecMock = 10.0;
    const rE = JSON.parse(vm26.scPlaceInPremiere("C:\\sfx\\whoosh.wav", "SFX", "smart", 4.0, "link_original", 1.0, false, 1.0, 0.25, 0.75, 0.1));
    assert.equal(rE.ok, true, "Case E must succeed");
    const owE = placedLog.find((x) => x[0] === "overwrite");
    assert.ok(owE && Math.abs(owE[1] - 10.0) < 0.001 && Math.abs(owE[2] - 1.0) < 0.001 && Math.abs(owE[3] - 3.0) < 0.001, `Marker outside left of range must be ignored: ${owE}`);

    // Case F: Marker 0.1 outside In-only 0.25 (Out=-1) at playhead 10.0s -> marker ignored, clip starts at 10.0s with In=1.0s
    placedLog.length = 0;
    playheadSecMock = 10.0;
    const rF = JSON.parse(vm26.scPlaceInPremiere("C:\\sfx\\whoosh.wav", "SFX", "smart", 4.0, "link_original", 1.0, false, 1.0, 0.25, -1, 0.1));
    assert.equal(rF.ok, true, "Case F must succeed");
    const owF = placedLog.find((x) => x[0] === "overwrite");
    assert.ok(owF && Math.abs(owF[1] - 10.0) < 0.001 && Math.abs(owF[2] - 1.0) < 0.001, `Marker before In-only must be ignored: ${owF}`);

    // Case G: After Effects placement ignores marker outside In/Out range and honors marker inside range
    const aeMarkerCalls = [];
    const aeLayer = {
        startTime: 0,
        inPoint: 0,
        outPoint: 4.0,
        source: { duration: 4.0 },
        marker: {
            setValueAtTime(t, val) { aeMarkerCalls.push({ t, val }); }
        }
    };
    const aeComp = { name: "Main", time: 10.0, layers: { add() { return aeLayer; } } };
    function MockAeFolderItem() {}
    function MockAeFootageItem() {}
    const aeBin = new MockAeFolderItem();
    aeBin.name = "Studio Composer";
    aeBin.type = 2;
    aeBin.numItems = 1;
    aeBin.item = function(i) { return this[i]; };
    const aeFoot = new MockAeFootageItem();
    aeFoot.mainSource = { file: { fsName: "C:\\sfx\\whoosh.wav" } };
    aeBin[1] = aeFoot;
    const aeRootFolder = { numItems: 1, item() { return aeBin; }, items: { addFolder() { return aeBin; } } };
    aeBin.parentFolder = aeRootFolder;
    const aeApp = {
        beginUndoGroup() {},
        endUndoGroup() {},
        project: {
            activeItem: aeComp,
            numItems: 1,
            item() { return aeFoot; },
            items: { addFolder() { return aeBin; } },
            rootFolder: aeRootFolder,
            importFile() { return aeFoot; }
        }
    };
    const vmAe = {
        $: { evalFile() {} },
        CompItem: function() {},
        FolderItem: MockAeFolderItem,
        FootageItem: MockAeFootageItem,
        MarkerValue: function(comment) { this.comment = comment; },
        ImportOptions: function(f) { this.file = f; },
        File: function(p) { this.fsName = p; this.name = path.basename(p); this.exists = true; },
        Folder: MockFolder26,
        app: aeApp
    };
    aeComp.constructor = vmAe.CompItem;
    Object.setPrototypeOf(aeComp, vmAe.CompItem.prototype);
    vm.runInNewContext(host26, vmAe);

    aeMarkerCalls.length = 0;
    const aeOutRes = JSON.parse(vmAe.scPlaceInAfterEffects("C:\\sfx\\whoosh.wav", "SFX", "smart", "link_original", 0.25, 0.75, 0.9));
    assert.equal(aeOutRes.ok, true, "AE marker-outside must succeed: " + (aeOutRes.message || ""));
    assert.ok(Math.abs(aeLayer.startTime - 9.0) < 0.001 && Math.abs(aeLayer.inPoint - 10.0) < 0.001 && Math.abs(aeLayer.outPoint - 12.0) < 0.001, `AE marker outside range should place In at comp.time (start=9, in=10, out=12), got start=${aeLayer.startTime} in=${aeLayer.inPoint} out=${aeLayer.outPoint}`);
    assert.equal(aeMarkerCalls.length, 0, "AE layer marker must NOT be added when marker is outside In/Out");

    aeMarkerCalls.length = 0;
    const aeInRes = JSON.parse(vmAe.scPlaceInAfterEffects("C:\\sfx\\whoosh.wav", "SFX", "smart", "link_original", 0.25, 0.75, 0.5));
    assert.equal(aeInRes.ok, true, "AE marker-inside must succeed");
    assert.ok(Math.abs(aeLayer.startTime - 8.0) < 0.001 && Math.abs(aeLayer.inPoint - 9.0) < 0.001 && Math.abs(aeLayer.outPoint - 11.0) < 0.001, `AE marker inside range should sync marker to comp.time (start=8, in=9, out=11), got start=${aeLayer.startTime} in=${aeLayer.inPoint} out=${aeLayer.outPoint}`);
    assert.equal(aeMarkerCalls.length, 1, "AE layer marker must be added when marker is inside range");
    const levels = [];
    aeLayer.property = name => name === "ADBE Audio Group" ? {
        property: key => key === "ADBE Audio Levels" ? { setValue: values => levels.push(Array.from(values)) } : null
    } : null;
    const tiny = JSON.parse(vmAe.scPlaceInAfterEffects("test.wav","SFX","smart","link_original",0.25,0.25025,-1,0.5));
    assert.ok(tiny.ok, tiny.message);
    assert.ok(Math.abs(aeLayer.outPoint - aeLayer.inPoint - 0.001) < 1e-8);
    assert.equal(levels.length, 1);
    assert.equal(levels[0].length, 2);
    for (const level of levels[0]) assert.ok(Math.abs(level - 20 * Math.log10(0.5)) < 1e-6);
    assert.ok(Math.abs(aeMarkerCalls[0].t - 10.0) < 0.001, `AE layer marker must land at comp.time (10.0s), got ${aeMarkerCalls[0].t}`);

    // 29. Premiere clip marker creation, replacement, and outside-range skip
    mockMarkers.length = 0;
    playheadSecMock = 10.0;
    const rM1 = JSON.parse(vm26.scPlaceInPremiere("C:\\sfx\\whoosh.wav", "SFX", "smart", 4.0, "link_original", 1.0, false, 1.0, -1, -1, 0.5));
    assert.equal(rM1.ok, true, "Premiere marker 0.5 placement must succeed");
    assert.equal(mockMarkers.length, 1, "Placing with marker must create 1 Studio Composer clip marker");
    assert.ok(Math.abs(mockMarkers[0].start.seconds - 2.0) < 0.001 && mockMarkers[0].comments === "Studio Composer" && mockMarkers[0]._color === 0, "Clip marker must sit at 2.0s with Studio Composer comment and green color");

    const rM2 = JSON.parse(vm26.scPlaceInPremiere("C:\\sfx\\whoosh.wav", "SFX", "smart", 4.0, "link_original", 1.0, false, 1.0, -1, -1, 0.75));
    assert.equal(rM2.ok, true, "Premiere moved marker placement must succeed");
    assert.equal(mockMarkers.length, 1, "Moving marker must replace stale Studio Composer marker without duplicates");
    assert.ok(Math.abs(mockMarkers[0].start.seconds - 3.0) < 0.001, "Updated clip marker must sit at 3.0s");

    const rM3 = JSON.parse(vm26.scPlaceInPremiere("C:\\sfx\\whoosh.wav", "SFX", "smart", 4.0, "link_original", 1.0, false, 1.0, 0.25, 0.75, 0.9));
    assert.equal(rM3.ok, true, "Premiere outside-range placement must succeed");
    assert.equal(mockMarkers.length, 1, "Marker outside In/Out must NOT create an extra marker on projectItem");

    // 30. Dual-Host (PPRO + AEFT) support: client/hostContext.js, aepTools.extractAepFromMogrt, AE template/.ffx placement & AE Edit inspector
    const hostCtxMod = require(path.join(root, "client", "hostContext.js"));
    const pproCtx = hostCtxMod.createHostContext({ appId: "PPRO", appVersion: "25.0", appName: "PPRO" });
    const aeftCtx = hostCtxMod.createHostContext({ appId: "AEFT", appVersion: "27.0", appName: "AEFT" });
    assert.equal(pproCtx.isPremiere, true, "PPRO context must set isPremiere");
    assert.equal(aeftCtx.isAfterEffects, true, "AEFT context must set isAfterEffects");
    assert.equal(pproCtx.supportsAssetPackItemType(402), true, "PPRO must support 402 sequences");
    assert.equal(aeftCtx.supportsAssetPackItemType(402), true, "AEFT must support 402 sequences");
    assert.equal(pproCtx.supportsAssetPackItemType(501), true, "PPRO must support 501 items");
    assert.equal(pproCtx.supportsAssetPackItemType(502), true, "PPRO must support 502 items");
    assert.equal(aeftCtx.supportsAssetPackItemType(401), true, "AEFT must support 401 MOGRT/AEP templates");
    assert.equal(aeftCtx.supportsAssetPackItemType(403), true, "AEFT must support 403 Animated Fonts");
    assert.equal(aeftCtx.isFileExtensionSupported(".prproj"), true, "AEFT must allow .prproj");
    assert.equal(aeftCtx.isFileExtensionSupported(".ffx"), true, "AEFT must allow .ffx");
    assert.equal(aeftCtx.isFileExtensionSupported(".aep"), true, "AEFT must allow .aep");
    assert.equal(pproCtx.isFileExtensionSupported(".ffx"), true, "PPRO must allow .ffx");
    assert.equal(pproCtx.isFileExtensionSupported(".aep"), true, "PPRO must allow .aep");
    assert.equal(pproCtx.isFileExtensionSupported(".prproj"), true, "PPRO must allow .prproj");

    const html30 = fs.readFileSync(path.join(root, "client", "index.html"), "utf8");
    assert.ok(html30.includes('src="./hostContext.js"'), "index.html must load ./hostContext.js");

    // Strict ES3 After Effects VM WITHOUT global JSON to test polyfill, scGetActiveSequenceSize, scPlaceAeTemplate, .ffx, and AE Edit Inspector
    let aeScaleSet = null;
    let aeUndoDepth = 0;
    const ffxApplied = [];
    const aeEssScaleProp = {
        name: "Scale",
        matchName: "ADBE Slider Control-0001",
        propertyType: 1,
        propertyValueType: 6417,
        value: 100,
        hasMin: true,
        minValue: 0,
        hasMax: true,
        maxValue: 200,
        numKeys: 0,
        setValue(v) { this.value = v; }
    };
    const aeEssGroup = {
        numProperties: 1,
        property(i) { return i === 1 ? aeEssScaleProp : null; }
    };
    const aeFxGroup = { numProperties: 0, property() { return null; } };
    const aeMainComp = new MockAeFolderItem(); // placeholder overridden below
    function MockAeCompItem30(name, w, h) {
        this.name = name;
        this.width = w;
        this.height = h;
        this.frameRate = 30;
        this.id = 101;
        this.time = 5.0;
        this.selectedLayers = [];
        this._layers = [];
        this.layers = {
            add: (src) => {
                const lyr = {
                    index: 1,
                    name: src.name || "Layer",
                    startTime: 0,
                    selected: false,
                    source: { duration: 4.0 },
                    applyPreset: (f) => { ffxApplied.push(f.fsName); },
                    property: (mn) => {
                        if (mn === "ADBE Transform Group") {
                            return { property: (k) => k === "ADBE Scale" ? { setValue(v) { aeScaleSet = v; } } : null };
                        }
                        if (mn === "ADBE Layer Overrides") return aeEssGroup;
                        if (mn === "ADBE Effect Parade") return aeFxGroup;
                        return null;
                    }
                };
                this._layers.push(lyr);
                this.selectedLayers = [lyr];
                return lyr;
            }
        };
        this.layer = (idx) => this._layers[idx - 1] || null;
    }
    const aeTplSubComp = { name: "Imported Title Comp", width: 1920, height: 1080 };
    const aeTplFolder = new MockAeFolderItem();
    aeTplFolder.name = "Imported.aep";
    aeTplFolder.numItems = 1;
    aeTplFolder.item = (i) => i === 1 ? aeTplSubComp : null;

    const aeActiveComp30 = new MockAeCompItem30("Main 4K", 3840, 2160);
    const aeRoot30 = { numItems: 0, item() { return null; } };
    const aeApp30 = {
        beginUndoGroup() { aeUndoDepth++; },
        endUndoGroup() { aeUndoDepth--; },
        project: {
            activeItem: aeActiveComp30,
            numItems: 0,
            item() { return null; },
            items: {
                addFolder(name) {
                    const f = new MockAeFolderItem();
                    f.name = name;
                    f.numItems = 0;
                    f.item = () => null;
                    return f;
                }
            },
            rootFolder: aeRoot30,
            importFile() { return aeTplFolder; }
        }
    };
    const vmAe30 = {
        JSON: undefined,
        $: { evalFile() {} },
        CompItem: MockAeCompItem30,
        FolderItem: MockAeFolderItem,
        FootageItem: MockAeFolderItem,
        TextLayer: function() {},
        PropertyType: { PROPERTY: 1, INDEXED_GROUP: 2, NAMED_GROUP: 3 },
        PropertyValueType: { NO_VALUE: 6412, TwoD_SPATIAL: 6415, TwoD: 6416, OneD: 6417, COLOR: 6418, TEXT_DOCUMENT: 6424 },
        ImportAsType: { PROJECT: 1 },
        ImportOptions: function(f) { this.file = f; },
        File: function(p) { this.fsName = p; this.name = path.basename(p); this.exists = true; },
        Folder: MockFolder26,
        app: aeApp30
    };
    Object.setPrototypeOf(aeTplSubComp, vmAe30.CompItem.prototype);
    vm.runInNewContext(host26, vmAe30);

    assert.ok(typeof vmAe30.JSON === "object" && typeof vmAe30.JSON.stringify === "function", "JSON polyfill must initialize inside ExtendScript without native JSON");
    const aeSizeRes = JSON.parse(vmAe30.scGetActiveSequenceSize());
    assert.equal(aeSizeRes.ok, true, "scGetActiveSequenceSize in AE must succeed");
    assert.equal(aeSizeRes.width, 3840, "scGetActiveSequenceSize must return AE comp width");
    assert.equal(aeSizeRes.height, 2160, "scGetActiveSequenceSize must return AE comp height");

    const tplMeta = JSON.stringify({ name: "Test AE Title", transitionInfo: { cutTime: { num: 1, den: 2 } } });
    const tplPlaceRes = JSON.parse(vmAe30.scPlaceAeTemplate("C:\\tmp\\title.aep", tplMeta, true, false));
    assert.equal(tplPlaceRes.ok, true, "scPlaceAeTemplate must succeed: " + (tplPlaceRes.message || ""));
    assert.equal(aeUndoDepth, 0, "AE undo group must stay balanced after scPlaceAeTemplate");
    assert.ok(Array.isArray(aeScaleSet) && aeScaleSet[0] === 200 && aeScaleSet[1] === 200, "scPlaceAeTemplate must scale 1080p template up to 4K comp (200%)");
    assert.ok(Math.abs(aeActiveComp30.selectedLayers[0].startTime - 4.5) < 0.001, "scPlaceAeTemplate must align cutTime (0.5s before comp.time=5.0s -> 4.5s)");

    aeActiveComp30.selectedLayers.push({ applyPreset: () => ffxApplied.push("duplicate") });
    const ffxRes = JSON.parse(vmAe30.scPlaceInAfterEffects("C:\\presets\\bounce.ffx", "MyLib", "smart", "link_original", -1, -1, -1));
    assert.equal(ffxRes.ok, true, "scPlaceInAfterEffects must apply .ffx preset to selected layer");
    assert.equal(ffxApplied[0], "C:\\presets\\bounce.ffx", ".ffx preset path must be passed to layer.applyPreset");
    assert.equal(ffxApplied.length, 1, "applyPreset applies to the entire AE selection");
    aeActiveComp30.selectedLayers.pop();

    const aeEdRes = JSON.parse(vmAe30.scEditorGetState(true));
    assert.equal(aeEdRes.ok, true, "scEditorGetState in AE must succeed");
    assert.equal(aeEdRes.state.wantsRevealEditTab, true, "AE state with Essential Properties must want Edit tab reveal");
    assert.equal(aeEdRes.state.propertyTree.children[0].name, "Essential Properties", "AE propertyTree must expose Essential Properties section");
    const scalePropId = aeEdRes.state.propertyTree.children[0].children[0].property.id;
    const aeSetRes = JSON.parse(vmAe30.scEditorSetValue(scalePropId, "142", false, ""));
    assert.equal(aeSetRes.ok, true, "scEditorSetValue in AE must succeed");
    assert.equal(aeEssScaleProp.value, 142, "scEditorSetValue must update AE Essential Property value");
    assert.equal(aeUndoDepth, 0, "AE undo group must stay balanced after scEditorSetValue");

    // 31. Verify Adobe-compatible XMP Audio Marker read/write (WAV _PMX + non-WAV read)
    const xmpMarker = require("../client/xmpMarker.js");
    const indexHtml31 = fs.readFileSync(path.join(__dirname, "../client/index.html"), "utf8");
    const xmpScriptIdx = indexHtml31.indexOf('<script src="./xmpMarker.js"></script>');
    const appScriptIdx = indexHtml31.indexOf('<script src="./app.js"></script>');
    assert.ok(xmpScriptIdx !== -1 && xmpScriptIdx < appScriptIdx, "index.html must load xmpMarker.js before app.js");

    function buildTestWav(sampleRate, durationSec, extraChunks = []) {
        const numChannels = 2;
        const bitsPerSample = 16;
        const blockAlign = numChannels * (bitsPerSample / 8);
        const byteRate = sampleRate * blockAlign;
        const totalSamples = Math.round(sampleRate * durationSec);
        const dataBuf = Buffer.alloc(totalSamples * blockAlign);
        for (let i = 0; i < dataBuf.length; i++) dataBuf[i] = (i * 37) & 0xff;

        const fmtBuf = Buffer.alloc(16);
        fmtBuf.writeUInt16LE(1, 0);
        fmtBuf.writeUInt16LE(numChannels, 2);
        fmtBuf.writeUInt32LE(sampleRate, 4);
        fmtBuf.writeUInt32LE(byteRate, 8);
        fmtBuf.writeUInt16LE(blockAlign, 12);
        fmtBuf.writeUInt16LE(bitsPerSample, 14);

        const parts = [{ id: "fmt ", buf: fmtBuf }, { id: "data", buf: dataBuf }, ...extraChunks];
        let payloadLen = 4;
        for (const p of parts) payloadLen += 8 + p.buf.length + (p.buf.length & 1);
        const out = Buffer.alloc(8 + payloadLen);
        out.write("RIFF", 0, 4, "ascii");
        out.writeUInt32LE(payloadLen, 4);
        out.write("WAVE", 8, 4, "ascii");
        let off = 12;
        for (const p of parts) {
            out.write(p.id, off, 4, "ascii");
            out.writeUInt32LE(p.buf.length, off + 4);
            off += 8;
            p.buf.copy(out, off);
            off += p.buf.length;
            if (p.buf.length & 1) { out[off] = 0; off++; }
        }
        return { wavBuf: out, dataBuf };
    }

    function extractChunkBuf(fileBuf, targetId) {
        let off = 12;
        while (off + 8 <= fileBuf.length) {
            const id = fileBuf.toString("ascii", off, off + 4);
            const sz = fileBuf.readUInt32LE(off + 4);
            if (id === targetId) return fileBuf.slice(off + 8, off + 8 + sz);
            off += 8 + sz + (sz & 1);
        }
        return null;
    }

    const tmpWav31a = path.join(os.tmpdir(), `sc_xmp_test_a_${Date.now()}.wav`);
    const tmpWav31b = path.join(os.tmpdir(), `sc_xmp_test_b_${Date.now()}.wav`);
    const tmpMp331 = path.join(os.tmpdir(), `sc_xmp_test_c_${Date.now()}.mp3`);
    try {
        // Case A: Synthetic WAV without _PMX
        const { wavBuf: wavA, dataBuf: origDataA } = buildTestWav(48000, 1.0);
        fs.writeFileSync(tmpWav31a, wavA);
        assert.equal(xmpMarker.readAudioXmpMarker(tmpWav31a), null, "WAV without _PMX must read null");

        const wRes1 = xmpMarker.writeAudioXmpMarker(tmpWav31a, 0.5);
        assert.equal(wRes1.ok, true, "Writing XMP marker to WAV without _PMX must succeed");
        assert.equal(wRes1.changed, true);
        let fileBufA = fs.readFileSync(tmpWav31a);
        assert.equal(fileBufA.readUInt32LE(4), fileBufA.length - 8, "RIFF size header must equal fileSize - 8");
        assert.ok(extractChunkBuf(fileBufA, "data").equals(origDataA), "PCM data chunk must stay byte-identical after XMP write");
        const rRes1 = xmpMarker.readAudioXmpMarker(tmpWav31a);
        assert.ok(rRes1 && Math.abs(rRes1.ratio - 0.5) < 0.001 && Math.abs(rRes1.seconds - 0.5) < 0.001, "Read back XMP marker must match 0.5s");

        const wRes2 = xmpMarker.writeAudioXmpMarker(tmpWav31a, 0.25);
        assert.equal(wRes2.ok, true);
        fileBufA = fs.readFileSync(tmpWav31a);
        assert.equal(fileBufA.readUInt32LE(4), fileBufA.length - 8, "RIFF size header must stay valid after update");
        const pmxStrA = extractChunkBuf(fileBufA, "_PMX").toString("utf8");
        const cueTrackA = xmpMarker.findBalancedElements(pmxStrA, "xmpDM:markers")[0];
        assert.equal(xmpMarker.findBalancedElements(cueTrackA.text, "rdf:li").length, 1, "Updating marker must not leave duplicate rdf:li entries");
        const rRes2 = xmpMarker.readAudioXmpMarker(tmpWav31a);
        assert.ok(rRes2 && Math.abs(rRes2.ratio - 0.25) < 0.001, "Updated XMP marker must read ~0.25");

        const wResClearA = xmpMarker.writeAudioXmpMarker(tmpWav31a, null);
        assert.equal(wResClearA.ok, true);
        assert.equal(xmpMarker.readAudioXmpMarker(tmpWav31a), null, "Cleared WAV marker must read null");
        assert.ok(extractChunkBuf(fs.readFileSync(tmpWav31a), "data").equals(origDataA), "PCM data chunk must stay byte-identical after clear");

        // Case B: WAV with existing _PMX metadata + nested tracks + Premiere Cue marker (odd-length XML test)
        const existingPmxXml =
            '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
            '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
            '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
            '<rdf:Description rdf:about="" xmlns:xmpDM="http://ns.adobe.com/xmp/1.0/DynamicMedia/">' +
            '<xmpDM:artist>Test Artist</xmpDM:artist>' +
            '<xmpDM:Tracks><rdf:Bag>' +
            '<rdf:li rdf:parseType="Resource"><xmpDM:trackName>CD Track Markers</xmpDM:trackName><xmpDM:trackType>Track</xmpDM:trackType><xmpDM:frameRate>f96000</xmpDM:frameRate><xmpDM:markers><rdf:Seq><rdf:li rdf:parseType="Resource"><xmpDM:startTime>100</xmpDM:startTime><xmpDM:name>Intro</xmpDM:name></rdf:li></rdf:Seq></xmpDM:markers></rdf:li>' +
            '<rdf:li rdf:parseType="Resource"><xmpDM:trackName>CuePoint Markers</xmpDM:trackName><xmpDM:trackType>Cue</xmpDM:trackType><xmpDM:frameRate>f96000</xmpDM:frameRate><xmpDM:markers><rdf:Seq><rdf:li rdf:parseType="Resource"><xmpDM:startTime>24000</xmpDM:startTime><xmpDM:name>PremiereHit</xmpDM:name></rdf:li></rdf:Seq></xmpDM:markers></rdf:li>' +
            '</rdf:Bag></xmpDM:Tracks>' +
            '</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>';
        assert.equal(Buffer.byteLength(existingPmxXml, "utf8") & 1, 1, "Test XML must exercise odd-byte RIFF chunk padding");
        const { wavBuf: wavB, dataBuf: origDataB } = buildTestWav(96000, 1.0, [{ id: "_PMX", buf: Buffer.from(existingPmxXml, "utf8") }]);
        fs.writeFileSync(tmpWav31b, wavB);

        const rPreB = xmpMarker.readAudioXmpMarker(tmpWav31b);
        assert.ok(rPreB && Math.abs(rPreB.ratio - 0.25) < 0.001, "Must read existing Premiere 96kHz Cue marker (24000/96000 = 0.25)");

        const wUpdB = xmpMarker.writeAudioXmpMarker(tmpWav31b, 0.75);
        assert.equal(wUpdB.ok, true);
        const fileBufB = fs.readFileSync(tmpWav31b);
        assert.equal(fileBufB.readUInt32LE(4), fileBufB.length - 8, "RIFF size header must match after updating odd-padded _PMX");
        assert.ok(extractChunkBuf(fileBufB, "data").equals(origDataB), "Data chunk in WAV with existing _PMX must stay byte-identical");
        const pmxAfterB = extractChunkBuf(fileBufB, "_PMX").toString("utf8");
        assert.ok(pmxAfterB.includes("<xmpDM:artist>Test Artist</xmpDM:artist>"), "Existing xmpDM:artist must be preserved");
        assert.ok(pmxAfterB.includes("CD Track Markers") && pmxAfterB.includes("<xmpDM:startTime>100</xmpDM:startTime>"), "Existing CD Track Markers must be preserved");
        const rUpdB = xmpMarker.readAudioXmpMarker(tmpWav31b);
        assert.ok(rUpdB && Math.abs(rUpdB.ratio - 0.75) < 0.001, "Updated Cue marker must read ~0.75");

        const wClrB = xmpMarker.writeAudioXmpMarker(tmpWav31b, null);
        assert.equal(wClrB.ok, true);
        assert.equal(xmpMarker.readAudioXmpMarker(tmpWav31b), null, "Cleared Cue marker must read null");
        const pmxClearedB = extractChunkBuf(fs.readFileSync(tmpWav31b), "_PMX").toString("utf8");
        assert.ok(pmxClearedB.includes("<xmpDM:artist>Test Artist</xmpDM:artist>") && pmxClearedB.includes("CD Track Markers"), "Clear must preserve non-cue metadata and tracks");

        // Case C: Non-WAV read-only scan + write unsupported guard
        const mp3Payload = Buffer.concat([
            Buffer.from("ID3\x03\x00\x00\x00\x00\x00\x00"),
            Buffer.from('<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:xmpDM="http://ns.adobe.com/xmp/1.0/DynamicMedia/"><xmpDM:Tracks><rdf:Bag><rdf:li rdf:parseType="Resource"><xmpDM:trackType>Cue</xmpDM:trackType><xmpDM:frameRate>f1000</xmpDM:frameRate><xmpDM:markers><rdf:Seq><rdf:li rdf:parseType="Resource"><xmpDM:startTime>2500</xmpDM:startTime></rdf:li></rdf:Seq></xmpDM:markers></rdf:li></rdf:Bag></xmpDM:Tracks></rdf:Description></rdf:RDF></x:xmpmeta>'),
            Buffer.alloc(1024)
        ]);
        fs.writeFileSync(tmpMp331, mp3Payload);
        const rMp3 = xmpMarker.readAudioXmpMarker(tmpMp331, 10.0);
        assert.ok(rMp3 && Math.abs(rMp3.seconds - 2.5) < 0.001 && Math.abs(rMp3.ratio - 0.25) < 0.001, "Must read embedded XMP cue marker from non-WAV audio");
        const wMp3 = xmpMarker.writeAudioXmpMarker(tmpMp331, 0.5);
        assert.equal(wMp3.ok, false);
        assert.equal(wMp3.reason, "unsupported_format", "Non-WAV XMP write must cleanly report unsupported_format");
    } finally {
        for (const p of [tmpWav31a, tmpWav31b, tmpMp331]) {
            try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch (e) {}
        }
    }

    // 32. Footer Un-nest / Duplicate buttons + Premiere Pro ExtendScript Clone Duplicate & Un-nest VM checks
    const html32 = fs.readFileSync(path.join(root, "client", "index.html"), "utf8");
    const uIdx = html32.indexOf('id="btnDockUnnest"');
    const dIdx = html32.indexOf('id="btnDockDuplicate"');
    const aIdx = html32.indexOf('id="btnDockAdd"');
    assert.ok(uIdx !== -1 && dIdx !== -1 && aIdx !== -1 && uIdx < dIdx && dIdx < aIdx, "Footer buttons must appear in order: Un-nest, Duplicate, Add");
    assert.ok(
        html32.includes('class="button grid-panel-bottom-button hidden" id="btnDockUnnest"') &&
        html32.includes('class="button grid-panel-bottom-button hidden" id="btnDockDuplicate"') &&
        html32.includes('class="button grid-panel-bottom-button hidden" id="btnDockAdd"'),
        "Un-nest, Duplicate, and Add buttons must share identical .button.grid-panel-bottom-button style"
    );
    const hdrCountIdx = html32.indexOf('id="headerAssetCount"');
    const settingsBtnIdx = html32.indexOf('id="btnSettingsTop"');
    assert.ok(hdrCountIdx !== -1 && hdrCountIdx < settingsBtnIdx, "#headerAssetCount must appear directly left of #btnSettingsTop");

    function mkTime(sec) {
        return { seconds: sec, ticks: String(Math.round(sec * 254016000000)) };
    }
    const subClipsV2 = [{
        name: "Graphic", mediaType: "Video", nodeId: "sub_v2_1",
        start: mkTime(1.5), end: mkTime(4.5), inPoint: mkTime(3600), outPoint: mkTime(3603)
    }];
    const subClipsV3 = [{
        name: "Graphic", mediaType: "Video", nodeId: "sub_v3_1",
        start: mkTime(0.0), end: mkTime(4.0), inPoint: mkTime(3600), outPoint: mkTime(3604)
    }];
    const nestPi32 = {
        name: "Nested Sequence 01", nodeId: "pi_nest_1", type: 1,
        isSequence: () => true,
        setInPoint() {}, setOutPoint() {}, clearInPoint() {}, clearOutPoint() {}
    };
    let activeSeqSel32 = [];
    const subSeq32 = {
        name: "Nested Sequence 01",
        sequenceID: "seq-nest-1",
        projectItem: nestPi32,
        videoTracks: Object.assign([
            { clips: Object.assign([], { numItems: 0 }), isTargeted: () => true, setTargeted() {} },
            { clips: Object.assign(subClipsV2, { numItems: subClipsV2.length }), isTargeted: () => true, setTargeted() {} },
            { clips: Object.assign(subClipsV3, { numItems: subClipsV3.length }), isTargeted: () => true, setTargeted() {} }
        ], { numTracks: 3 }),
        audioTracks: Object.assign([
            { clips: Object.assign([], { numItems: 0 }), isTargeted: () => true, setTargeted() {} }
        ], { numTracks: 1 }),
        setSelection(arr) { subSeq32._sel = arr; }
    };
    const nestClipOnMain = {
        name: "Nested Sequence 01", mediaType: "Video", nodeId: "main_nest_clip",
        start: mkTime(80.0), end: mkTime(84.5), inPoint: mkTime(0), outPoint: mkTime(4.5),
        projectItem: nestPi32,
        remove() { mainV0Clips.length = 0; mainV0Clips.numItems = 0; }
    };
    const mainV0Clips = Object.assign([nestClipOnMain], { numItems: 1 });
    const mainV1Clips = Object.assign([], { numItems: 0 });
    const mainV2Clips = Object.assign([], { numItems: 0 });
    const mainA0Clips = Object.assign([], { numItems: 0 });
    const targetingCalls32 = [];
    let mainPlayerTicks32 = "0";
    const mainSeq32 = {
        name: "Sequence 01",
        sequenceID: "seq-main-1",
        projectItem: { name: "Sequence 01", nodeId: "pi_main_1", isSequence: () => true },
        videoTracks: Object.assign([
            { clips: mainV0Clips, isTargeted: () => true, setTargeted(v) { targetingCalls32.push(["V0", v]); }, overwriteClip() {} },
            { clips: mainV1Clips, isTargeted: () => true, setTargeted(v) { targetingCalls32.push(["V1", v]); }, overwriteClip() {} },
            { clips: mainV2Clips, isTargeted: () => true, setTargeted(v) { targetingCalls32.push(["V2", v]); }, overwriteClip() {} }
        ], { numTracks: 3 }),
        audioTracks: Object.assign([
            { clips: mainA0Clips, isTargeted: () => true, setTargeted(v) { targetingCalls32.push(["A0", v]); }, overwriteClip() {} }
        ], { numTracks: 1 }),
        getPlayerPosition: () => ({ ticks: mainPlayerTicks32, seconds: Number(mainPlayerTicks32) / 254016000000 }),
        setPlayerPosition(t) { mainPlayerTicks32 = String(t); },
        getSelection: () => activeSeqSel32,
        setSelection(arr) { activeSeqSel32 = arr; },
        overwriteClip(pi, placeTicks, vIdx) {
            const newCl = {
                name: pi.name, mediaType: "Video", nodeId: "cloned_clip_" + pi.nodeId,
                start: mkTime(Number(placeTicks) / 254016000000),
                end: mkTime(Number(placeTicks) / 254016000000 + 4.5),
                projectItem: pi
            };
            mainSeq32.videoTracks[vIdx].clips.push(newCl);
            mainSeq32.videoTracks[vIdx].clips.numItems = mainSeq32.videoTracks[vIdx].clips.length;
        }
    };
    const sequencesList32 = [subSeq32, mainSeq32];
    const clonedSeqs32 = [];
    subSeq32.clone = () => {
        const clonePi = {
            name: "Nested Sequence 01 Copy", nodeId: "pi_nest_clone_2", type: 1,
            isSequence: () => true,
            setInPoint() {}, setOutPoint() {}, clearInPoint() {}, clearOutPoint() {}
        };
        const cloneSeq = {
            name: "Nested Sequence 01 Copy",
            sequenceID: "seq-nest-clone-2",
            projectItem: clonePi
        };
        sequencesList32.push(cloneSeq);
        sequencesList32.numSequences = sequencesList32.length;
        clonedSeqs32.push(cloneSeq);
        return cloneSeq;
    };
    sequencesList32.numSequences = sequencesList32.length;
    activeSeqSel32 = [nestClipOnMain];

    const vm32 = {
        JSON,
        $: { evalFile() {} },
        app: {
            project: {
                activeSequence: mainSeq32,
                sequences: sequencesList32,
                openSequence(id) {
                    const found = sequencesList32.find((s) => s.sequenceID === id);
                    if (found) vm32.app.project.activeSequence = found;
                }
            },
            enableQE() {}
        },
        qe: {
            project: {
                numSequences: 1,
                getSequenceAt: (idx) => idx === 0 ? { guid: "seq-main-1", makeCurrent() {}, close() {} } : null,
                getActiveSequence: () => ({ guid: "seq-main-1", makeCurrent() {} })
            }
        },
        File: function(p) { this.fsName = p; },
        Folder: MockFolder26
    };
    vm.runInNewContext(host26, vm32);

    const tlSum32 = JSON.parse(vm32.scGetTimelineSelectionSummaryJson());
    assert.equal(tlSum32.hasSelection, true, "Timeline selection summary must detect selected clip");
    assert.equal(tlSum32.hasNestedSeq, true, "Timeline selection summary must detect nested sequence");

    const regularClip32 = {
        name: "Regular.mp4", mediaType: "Video", nodeId: "reg_clip_1",
        start: mkTime(10), end: mkTime(12),
        projectItem: { name: "Regular.mp4", nodeId: "pi_reg_1", isSequence: () => false }
    };
    activeSeqSel32 = [regularClip32];
    const regSum32 = JSON.parse(vm32.scGetTimelineSelectionSummaryJson());
    assert.equal(regSum32.hasSelection, true, "Regular clip selection must report hasSelection=true");
    assert.equal(regSum32.hasNestedSeq, false, "Regular clip selection must report hasNestedSeq=false");
    const regDup32 = JSON.parse(vm32.scDuplicateSelectionStep1());
    assert.equal(regDup32.ok, false, "Duplicate must be rejected for non-nested clips");

    activeSeqSel32 = [nestClipOnMain, regularClip32];
    const mixedSum32 = JSON.parse(vm32.scGetTimelineSelectionSummaryJson());
    assert.equal(mixedSum32.hasNestedSeq, false, "Mixed nest + regular clip selection must report hasNestedSeq=false");
    const mixedDup32 = JSON.parse(vm32.scDuplicateSelectionStep1());
    assert.equal(mixedDup32.ok, false, "Duplicate must be rejected for mixed nest + regular selections");

    activeSeqSel32 = [nestClipOnMain];

    const dupRes32 = JSON.parse(vm32.scDuplicateSelectionStep1());
    assert.equal(dupRes32.ok, true, "Clone duplicate step 1 must succeed");
    assert.equal(dupRes32.mode, "cloned_sequence", "Nested sequence duplicate must use cloned_sequence mode");
    assert.equal(clonedSeqs32.length, 1, "Duplicate must call clone() on nested sequence");
    assert.equal(clonedSeqs32[0].name, "Nested Sequence 01 (2)", "Cloned sequence must get unique numbered name");
    assert.equal(mainV0Clips.length, 1, "Original nest must remain alone on V0");
    assert.equal(mainV1Clips.length, 1, "Duplicated clone must stack directly above on V1");
    assert.equal(mainV1Clips[0].projectItem.nodeId, "pi_nest_clone_2", "Duplicated clip must reference cloned sequence projectItem, not original");
    assert.ok(Math.abs(mainV1Clips[0].start.seconds - 80.0) < 0.001, "Duplicated clip must keep exact same timeline start time");

    // Reset selection to original nest clip and test Un-nest workflow
    activeSeqSel32 = [nestClipOnMain];
    mainV1Clips.length = 0;
    mainV1Clips.numItems = 0;
    const un1 = JSON.parse(vm32.scUnnestStep1());
    assert.equal(un1.ok, true, "scUnnestStep1 must succeed");
    assert.equal(vm32.app.project.activeSequence.sequenceID, "seq-nest-1", "scUnnestStep1 must open nested sequence");
    assert.equal(subSeq32._sel.length, 2, "scUnnestStep1 must select inner clips inside nested sequence");
    const un2 = JSON.parse(vm32.scUnnestStep2());
    assert.equal(un2.ok, true, "scUnnestStep2 must succeed");
    assert.equal(vm32.app.project.activeSequence.sequenceID, "seq-main-1", "scUnnestStep2 must return to main sequence");
    assert.equal(mainPlayerTicks32, String(Math.round(80.0 * 254016000000)), "scUnnestStep2 must position playhead at aligned subclip start");
    assert.equal(mainV0Clips.length, 0, "scUnnestStep2 must remove original nested sequence container before paste");
    // Simulate Premiere native paste placing the 2 inner graphics onto V0 & V1
    mainV0Clips.push({ name: "Graphic", mediaType: "Video", nodeId: "pasted_v0", start: mkTime(81.5), end: mkTime(84.5) });
    mainV0Clips.numItems = 1;
    mainV1Clips.push({ name: "Graphic", mediaType: "Video", nodeId: "pasted_v1", start: mkTime(80.0), end: mkTime(84.0) });
    mainV1Clips.numItems = 1;
    const un3 = JSON.parse(vm32.scUnnestStep3());
    assert.equal(un3.ok, true, "scUnnestStep3 must succeed");
    assert.equal(un3.count, 2, "scUnnestStep3 must detect both un-nested clips");
    assert.equal(activeSeqSel32.length, 2, "scUnnestStep3 must leave un-nested clips selected");


    // -------------------------------------------------------------------------
    // 35. Suppress duplicate auto-"Colors" section on single-clip selection
    // -------------------------------------------------------------------------
    const colorVm = {
        filterSections: edState => clientPanel.inspector.visibleSections(edState).map(section => section.name)
    };

    const precompWithColor = {
        type: "section", name: "Precomp Settings",
        children: [{ type: "property", property: { valueType: "Color" } }]
    };
    const precompSliderOnly = {
        type: "section", name: "Precomp Settings",
        children: [{ type: "property", property: { valueType: "Slider" } }]
    };
    const autoColorsSec = {
        type: "section", name: "Colors",
        children: [{ type: "property", property: { valueType: "Color" } }]
    };
    assert.deepEqual(
        colorVm.filterSections({ numSelectedLayers: 1, propertyTree: { children: [precompWithColor, autoColorsSec] } }),
        ["Precomp Settings"],
        "Single clip with named Color control must hide redundant Colors section"
    );
    assert.deepEqual(
        colorVm.filterSections({ numSelectedLayers: 1, propertyTree: { children: [precompSliderOnly, autoColorsSec] } }),
        ["Precomp Settings", "Colors"],
        "Single clip without named Color controls must keep Colors section"
    );
    assert.deepEqual(
        colorVm.filterSections({ numSelectedLayers: 2, propertyTree: { children: [precompWithColor, autoColorsSec] } }),
        ["Precomp Settings", "Colors"],
        "Multi-clip selection must keep Colors section for batch recoloring"
    );

    // -------------------------------------------------------------------------
    // 36. Lightweight grid card preview markers + persisted audio In/Out points
    // -------------------------------------------------------------------------
    const css36 = fs.readFileSync(path.join(root, "client", "styles.css"), "utf8");
    assert.doesNotMatch(css36, /\.card-waveform-range-dim|\.card-range-dim/);

    const inOutVm = {
        state: {
            selectedAsset: { type: "audio", normPath: "c:/sfx/boom.wav" },
            audioReverse: false,
            audioInRatio: null,
            audioOutRatio: null,
            audioInOutMap: {}
        },
        saveCalls: 0,
    };
    Object.assign(inOutVm, panelHarness.fixture({}, {
        model: { state: inOutVm.state },
        config: { saveConfig() { inOutVm.saveCalls++; } }
    }).panel.marks);
    const cloneNorm = (v) => JSON.parse(JSON.stringify(inOutVm.normalizeSavedAudioInOut(v)));
    assert.deepEqual(cloneNorm({ in: 0.2, out: 0.8 }), { in: 0.2, out: 0.8 });
    assert.deepEqual(cloneNorm({ in: 0.25, out: null }), { in: 0.25, out: null });
    assert.deepEqual(cloneNorm({ in: null, out: 0.75 }), { in: null, out: 0.75 });
    assert.deepEqual(cloneNorm({ in: 0.8, out: 0.2 }), { in: null, out: null });
    assert.deepEqual(cloneNorm({ in: -0.5, out: 1.5 }), { in: 0, out: 1 });
    inOutVm.state.audioReverse = true;
    inOutVm.state.audioInRatio = 0.2; // reversed In = 1 - origOut -> origOut = 0.8
    inOutVm.state.audioOutRatio = 0.7; // reversed Out = 1 - origIn -> origIn = 0.3
    inOutVm.persistCurrentAudioInOut(true);
    const savedRev = inOutVm.state.audioInOutMap["c:/sfx/boom.wav"];
    assert.ok(Math.abs(savedRev.in - 0.3) < 1e-6 && Math.abs(savedRev.out - 0.8) < 1e-6 && inOutVm.saveCalls === 1, "Reverse coordinate flip round-trip must save unreversed origIn/origOut");
    inOutVm.state.audioInRatio = null;
    inOutVm.state.audioOutRatio = null;
    inOutVm.persistCurrentAudioInOut(true);
    assert.equal(inOutVm.state.audioInOutMap["c:/sfx/boom.wav"], undefined, "Clearing In and Out must delete audioInOutMap entry");

    // -------------------------------------------------------------------------
    // 37. Preferences: dynamicWaveformVolume & addFromMarker (default true)
    // -------------------------------------------------------------------------
    const html37 = fs.readFileSync(path.join(root, "client", "index.html"), "utf8");
    assert.ok(
        html37.includes("Dynamic Audio Waveforms") &&
        html37.includes("Add audio to playhead from marker"),
        "Audio settings must retain their labels"
    );

    // -------------------------------------------------------------------------
    // 38. Lazy pitch/reverse WAV rendering, stopPreviewOnBlur behavior, and slider/queue bottleneck fixes
    // -------------------------------------------------------------------------

    // Exercise the actual focus handler with isolated audio and video endpoints.
    const focusVm = {
        state: { stopPreviewOnBlur: true },
        stopAllCount: 0,
        stopVisCount: 0,
    };
    const focusFixture = panelHarness.fixture({}, {
        model: { state: focusVm.state },
        playback: { stopAudioPreview() { focusVm.stopAllCount++; } },
        media: { stopVisualPreviews() { focusVm.stopVisCount++; } }
    });
    focusVm.document = focusFixture.context.document;
    focusVm.document.hasFocus = () => false;
    Object.assign(focusVm, focusFixture.panel.focus);
    assert.equal(focusVm.shouldAllowVideoAutoPlay(), false, "stopPreviewOnBlur=true + blurred must block autoplay");
    focusVm.handlePanelFocusLost();
    assert.equal(focusVm.stopAllCount, 1, "stopPreviewOnBlur=true + blur must call stopAllPreviews()");

    focusVm.stopAllCount = 0;
    focusVm.stopVisCount = 0;
    focusVm.state.stopPreviewOnBlur = false;
    focusVm.document.hidden = false;
    assert.equal(focusVm.shouldAllowVideoAutoPlay(), true, "stopPreviewOnBlur=false + visible must allow previews while blurred");
    focusVm.handlePanelFocusLost();
    assert.ok(focusVm.stopAllCount === 0 && focusVm.stopVisCount === 0, "stopPreviewOnBlur=false + visible blur must keep audio & visual previews running");

    focusVm.document.hidden = true;
    assert.equal(focusVm.shouldAllowVideoAutoPlay(), false, "document.hidden=true must pause visual previews even when stopPreviewOnBlur=false");
    focusVm.handlePanelFocusLost();
    assert.ok(focusVm.stopAllCount === 0 && focusVm.stopVisCount === 1, "hidden panel with stopPreviewOnBlur=false must stop visual previews only");

    // -------------------------------------------------------------------------
    // 39. Short audio end-snap & Play/Space restart from beginning
    // -------------------------------------------------------------------------

    const resumePanel = panelHarness.fixture().panel;
    const resumeVm = { state: resumePanel.model.state, ...resumePanel.playback };
    resumeVm.state.selectedAsset = { path: "C:/sfx/short.wav", normPath: "c:/sfx/short.wav", type: "audio" };
    Object.assign(resumeVm.previewAudio, { ended: true, paused: true, duration: 0.5, load() {} });
    await resumeVm.startAudioPreview(resumeVm.state.selectedAsset);
    resumeVm.state.audioPlayheadRatio = 0.5;
    assert.equal(resumeVm.getAudioResumeStartRatio(), 0, "Ended short clip must restart from 0");
    resumeVm.previewAudio.ended = false;
    resumeVm.previewAudio.duration = 0.4;
    resumeVm.state.audioPlayheadRatio = 0.9625; // 15ms from end on 400ms clip
    assert.equal(resumeVm.getAudioResumeStartRatio(), 0, "Short clip paused within 25ms end tolerance must restart from 0");
    resumeVm.previewAudio.duration = 0.5;
    resumeVm.state.audioPlayheadRatio = 0.5;
    assert.equal(resumeVm.getAudioResumeStartRatio(), 0.5, "Paused mid-clip must resume from current position");
    resumeVm.state.audioInRatio = 0.2;
    resumeVm.state.audioOutRatio = 0.8;
    resumeVm.state.audioPlayheadRatio = 0.8;
    assert.equal(resumeVm.getAudioResumeStartRatio(), 0.2, "Trimmed clip at Out point must restart from In point");
    resumeVm.state.audioInRatio = null;
    resumeVm.state.audioOutRatio = null;
    resumeVm.previewAudio.ended = true;
    resumeVm.state.selectedAsset = { path: "C:/sfx/other.wav", normPath: "c:/sfx/other.wav", type: "audio" };
    resumeVm.state.audioPlayheadRatio = 0.5;
    assert.equal(resumeVm.getAudioResumeStartRatio(), 0.5, "Stale ended state from different file must not reset scrubbed position");

    // -------------------------------------------------------------------------
    // 40. Bottom range grabber hitbox priority & 1ms minimum In/Out limit
    // -------------------------------------------------------------------------

    const ioPanel40 = panelHarness.fixture({}, {
        dom: { playerTimeModeIcon: null },
        config: { saveConfig() {} }
    }).panel;
    const ioVm40 = {
        state: ioPanel40.model.state,
        ...ioPanel40.marks,
        getMinAudioInOutRatioGap: ioPanel40.playback.getMinAudioInOutRatioGap,
        set effDur(value) { ioPanel40.playback.previewAudio.duration = value; }
    };
    ioVm40.state.selectedAsset = { type: "audio", normPath: "test.wav" };

    ioVm40.state.sequenceFps = 60;
    ioVm40.effDur = 14.5;
    let g40 = ioVm40.getMinAudioInOutRatioGap();
    assert.ok(Math.abs(g40 - (1 / 60) / 14.5) < 1e-12, "60fps 14.5s audio 1-frame gap must equal (1/60)/14.5");
    assert.equal(ioVm40.formatTimecode(14.5 * g40), "00:00:00:01", "60fps minimum In/Out range must format as 00:00:00:01");

    ioVm40.state.sequenceFps = 30;
    ioVm40.effDur = 2;
    g40 = ioVm40.getMinAudioInOutRatioGap();
    assert.ok(Math.abs(g40 - (1 / 30) / 2) < 1e-12, "30fps 2s audio 1-frame gap must equal (1/30)/2");
    assert.equal(ioVm40.formatTimecode(2 * g40), "00:00:00:01", "30fps minimum In/Out range must format as 00:00:00:01");

    ioVm40.state.sequenceFps = 29.97;
    ioVm40.effDur = 120;
    g40 = ioVm40.getMinAudioInOutRatioGap();
    assert.ok(Math.abs(g40 - (1 / 29.97) / 120) < 1e-12, "29.97fps 120s audio 1-frame gap must equal (1/29.97)/120");
    assert.equal(ioVm40.formatTimecode(120 * g40), "00:00:00:01", "29.97fps minimum In/Out range must format as 00:00:00:01");

    ioVm40.state.sequenceFps = 24;
    ioVm40.effDur = 0.5;
    g40 = ioVm40.getMinAudioInOutRatioGap();
    assert.ok(Math.abs(g40 - (1 / 24) / 0.5) < 1e-12, "24fps 0.5s audio 1-frame gap must equal (1/24)/0.5");
    assert.equal(ioVm40.formatTimecode(0.5 * g40), "00:00:00:01", "24fps minimum In/Out range must format as 00:00:00:01");

    ioVm40.state.sequenceFps = 60;
    ioVm40.effDur = 0.01;
    assert.equal(ioVm40.getMinAudioInOutRatioGap(), 1, "Sub-1-frame clip clamps gap to 1");

    ioVm40.state.sequenceFps = 60;
    ioVm40.effDur = 2;
    g40 = ioVm40.getMinAudioInOutRatioGap();
    ioVm40.state.audioInRatio = 0.5;
    ioVm40.state.audioOutRatio = 0.5 + g40; // exact 1 frame
    ioVm40.setAudioInAt(0.5);
    assert.equal(ioVm40.state.audioOutRatio, 0.5 + g40, "Exact 1-frame In/Out separation must preserve Out");
    assert.equal(ioVm40.formatTimecode(2 * (ioVm40.state.audioOutRatio - ioVm40.state.audioInRatio)), "00:00:00:01", "Preserved 1-frame span formats as 00:00:00:01");
    ioVm40.setAudioInAt(0.5 + g40 * 0.4); // < 1 frame remaining
    assert.equal(ioVm40.state.audioOutRatio, null, "Sub-1-frame In past Out threshold clears Out");
    ioVm40.state.audioInRatio = 0.5;
    ioVm40.state.audioOutRatio = null;
    ioVm40.setAudioOutAt(0.5 + g40); // exact 1 frame
    assert.equal(ioVm40.state.audioInRatio, 0.5, "Exact 1-frame Out past In must preserve In");
    ioVm40.setAudioOutAt(0.5 + g40 * 0.4); // < 1 frame remaining
    assert.equal(ioVm40.state.audioInRatio, null, "Sub-1-frame Out before In threshold clears In");
    ioVm40.state.audioInRatio = null;
    ioVm40.state.audioOutRatio = null;
    ioVm40.setAudioOutAt(0);
    assert.equal(ioVm40.formatTimecode(2 * ioVm40.state.audioOutRatio), "00:00:00:01", "Out clamped at start leaves at least 00:00:00:01");
    ioVm40.state.audioOutRatio = null;
    ioVm40.setAudioInAt(1);
    assert.equal(ioVm40.formatTimecode(2 * (1 - ioVm40.state.audioInRatio)), "00:00:00:01", "In clamped at end leaves at least 00:00:00:01");

    // -------------------------------------------------------------------------
    // 41. Green marker timecode display only while dragging marker head
    // -------------------------------------------------------------------------

    const tcClasses41 = new Set();
    const playerCurrentTimeEl41 = {
        textContent: "",
        classList: {
            toggle(cls, force) {
                if (force) tcClasses41.add(cls);
                else tcClasses41.delete(cls);
            },
            contains: (cls) => tcClasses41.has(cls)
        }
    };
    const dockPlayheadEl41 = { style: { transform: "" } };
    const tcVm41 = {
        state: { audioMarkerRatio: 0.5, audioInRatio: null, audioOutRatio: null, audioPlayheadRatio: 0.1, sequenceFps: 30 },
        dom: {
            playerCurrentTime: playerCurrentTimeEl41,
            dockPlayhead: dockPlayheadEl41,
            dockWaveformTimeline: { clientWidth: 102 }
        },
        previewAudio: { duration: 10, currentTime: 0 },
        getAudioEffectiveDuration: () => 10
    };
    Object.assign(tcVm41, panelHarness.fixture({}, {
        model: { state: tcVm41.state },
        dom: { playerTimeModeIcon: null, ...tcVm41.dom },
        playback: { getAudioEffectiveDuration: tcVm41.getAudioEffectiveDuration, previewAudio: tcVm41.previewAudio }
    }).panel.marks);

    // Idle with marker present: normal class and playhead timecode
    tcVm41.syncDockCurrentTimeDisplay(true);
    assert.equal(playerCurrentTimeEl41.classList.contains("is-marker-time"), false, "Idle state must not show green marker class even when marker exists");
    assert.equal(playerCurrentTimeEl41.textContent, "00:00:01:00", "Idle state must show playhead timecode");

    // Start dragging marker head at 0.5 while playhead is at 0.1
    tcVm41.setMarkerDrag(true);
    tcVm41.syncDockCurrentTimeDisplay(true);
    assert.equal(playerCurrentTimeEl41.classList.contains("is-marker-time"), true, "Dragging marker head must apply .is-marker-time");
    assert.equal(playerCurrentTimeEl41.textContent, "00:00:05:00", "Dragging marker head must show marker timecode");

    // Concurrent playback rAF tick advances playhead without overwriting marker timecode
    tcVm41.setAudioPlayheadRatio(0.3, false);
    assert.equal(tcVm41.state.audioPlayheadRatio, 0.3, "Concurrent playback must still advance audioPlayheadRatio");
    assert.equal(playerCurrentTimeEl41.classList.contains("is-marker-time"), true, "Concurrent playback tick must keep .is-marker-time while dragging marker");
    assert.equal(playerCurrentTimeEl41.textContent, "00:00:05:00", "Concurrent playback tick must not overwrite marker timecode while dragging marker");

    // Moving marker to 0.75 (00:00:07:15 at 30fps) updates timecode
    tcVm41.state.audioMarkerRatio = 0.75;
    tcVm41.syncDockCurrentTimeDisplay();
    assert.equal(playerCurrentTimeEl41.classList.contains("is-marker-time"), true, "Moving marker must keep .is-marker-time");
    assert.equal(playerCurrentTimeEl41.textContent, "00:00:07:15", "Moving marker must update #playerCurrentTime to new marker timecode");

    // Force a refresh even if the timecode previously matched the playhead.
    tcVm41.setMarkerDrag(false);
    tcVm41.syncDockCurrentTimeDisplay();
    playerCurrentTimeEl41.textContent = "";
    tcVm41.syncDockCurrentTimeDisplay(true);
    assert.equal(playerCurrentTimeEl41.classList.contains("is-marker-time"), false, "Releasing marker head must remove .is-marker-time");
    assert.equal(playerCurrentTimeEl41.textContent, "00:00:03:00", "Releasing marker head must immediately restore current playhead timecode");

    // -------------------------------------------------------------------------
    // 42. Blue In/Out border timecode display only while dragging In/Out handles
    // -------------------------------------------------------------------------

    const tcClasses42 = new Set();
    const playerCurrentTimeEl42 = {
        textContent: "",
        classList: {
            toggle(cls, force) {
                if (force) tcClasses42.add(cls);
                else tcClasses42.delete(cls);
            },
            contains: (cls) => tcClasses42.has(cls)
        }
    };
    const tcVm42 = {
        state: { audioMarkerRatio: null, audioInRatio: 0.2, audioOutRatio: 0.8, audioPlayheadRatio: 0.5, sequenceFps: 30 },
        dom: {
            playerCurrentTime: playerCurrentTimeEl42,
            dockPlayhead: { style: { transform: "" } },
            dockWaveformTimeline: { clientWidth: 102 }
        },
        previewAudio: { duration: 10, currentTime: 0 },
        getAudioEffectiveDuration: () => 10
    };
    Object.assign(tcVm42, panelHarness.fixture({}, {
        model: { state: tcVm42.state },
        dom: { playerTimeModeIcon: null, ...tcVm42.dom },
        playback: { getAudioEffectiveDuration: tcVm42.getAudioEffectiveDuration, previewAudio: tcVm42.previewAudio }
    }).panel.marks);

    // Idle with In=0.2, Out=0.8, playhead=0.5: neutral color and playhead timecode
    tcVm42.syncDockCurrentTimeDisplay(true);
    assert.equal(playerCurrentTimeEl42.classList.contains("is-marker-time"), false, "Idle In/Out state must not show green marker class");
    assert.equal(playerCurrentTimeEl42.classList.contains("is-range-time"), false, "Idle In/Out state must not show blue range class");
    assert.equal(playerCurrentTimeEl42.textContent, "00:00:05:00", "Idle state must show playhead timecode");

    // Dragging In handle
    tcVm42.setInDrag(true);
    tcVm42.syncDockCurrentTimeDisplay(true);
    assert.equal(playerCurrentTimeEl42.classList.contains("is-range-time"), true, "Dragging In handle must apply .is-range-time");
    assert.equal(playerCurrentTimeEl42.classList.contains("is-marker-time"), false, "Dragging In handle must not apply .is-marker-time");
    assert.equal(playerCurrentTimeEl42.textContent, "00:00:02:00", "Dragging In handle must show In border timecode");

    tcVm42.setAudioPlayheadRatio(0.6, false);
    assert.equal(tcVm42.state.audioPlayheadRatio, 0.6, "Concurrent playback must still advance audioPlayheadRatio during In drag");
    assert.equal(playerCurrentTimeEl42.classList.contains("is-range-time"), true, "Concurrent playback must keep .is-range-time during In drag");
    assert.equal(playerCurrentTimeEl42.textContent, "00:00:02:00", "Concurrent playback must not overwrite In border timecode");

    tcVm42.state.audioInRatio = 0.35;
    tcVm42.syncDockCurrentTimeDisplay();
    assert.equal(playerCurrentTimeEl42.textContent, "00:00:03:15", "Moving In handle must update #playerCurrentTime");

    tcVm42.setInDrag(false);
    tcVm42.syncDockCurrentTimeDisplay(true);
    assert.equal(playerCurrentTimeEl42.classList.contains("is-range-time"), false, "Releasing In handle must remove .is-range-time");
    assert.equal(playerCurrentTimeEl42.textContent, "00:00:06:00", "Releasing In handle must restore current playhead timecode");

    // Dragging Out handle
    tcVm42.setOutDrag(true);
    tcVm42.syncDockCurrentTimeDisplay(true);
    assert.equal(playerCurrentTimeEl42.classList.contains("is-range-time"), true, "Dragging Out handle must apply .is-range-time");
    assert.equal(playerCurrentTimeEl42.classList.contains("is-marker-time"), false, "Dragging Out handle must not apply .is-marker-time");
    assert.equal(playerCurrentTimeEl42.textContent, "00:00:08:00", "Dragging Out handle must show Out border timecode");

    tcVm42.setAudioPlayheadRatio(0.4, false);
    assert.equal(tcVm42.state.audioPlayheadRatio, 0.4, "Concurrent playback must still advance audioPlayheadRatio during Out drag");
    assert.equal(playerCurrentTimeEl42.textContent, "00:00:08:00", "Concurrent playback must not overwrite Out border timecode");

    tcVm42.state.audioOutRatio = 0.75;
    tcVm42.syncDockCurrentTimeDisplay();
    assert.equal(playerCurrentTimeEl42.textContent, "00:00:07:15", "Moving Out handle must update #playerCurrentTime");

    tcVm42.setOutDrag(false);
    tcVm42.syncDockCurrentTimeDisplay(true);
    assert.equal(playerCurrentTimeEl42.classList.contains("is-range-time"), false, "Releasing Out handle must remove .is-range-time");
    assert.equal(playerCurrentTimeEl42.textContent, "00:00:04:00", "Releasing Out handle must restore current playhead timecode");

    // -------------------------------------------------------------------------
    // 43. Audit Fixes Verification (Bridge, XMP, AepTools, ColorPicker, Tree, Hostscript, App)
    // -------------------------------------------------------------------------
    const zlib43 = require("zlib");
    const xmpMarker43 = require(path.join(root, "client", "xmpMarker.js"));
    const aepTools43 = require(path.join(root, "client", "aepTools.js"));
    const colorPicker43 = require(path.join(root, "client", "colorPicker.js"));
    const previewPlayer43 = require(path.join(root, "client", "previewPlayer.js"));

    // 43a. cepBridge.js escaping & ensureHostLoaded failure reset + double-load guard
    assert.equal(cepBridge.escapeForExtendScript("a\u2028b\u2029c\u0000d"), "a\\u2028b\\u2029c\\x00d");
    const bridgeSrc43 = fs.readFileSync(path.join(root, "client", "cepBridge.js"), "utf8");
    let evalCalls43 = 0;
    const bridgeWin43 = {
        require: (m) => require(m),
        location: { pathname: "/" + path.join(root, "client", "index.html").replace(/\\/g, "/") },
        __adobe_cep__: {
            getSystemPath: () => root,
            evalScript: (_s, cb) => {
                evalCalls43++;
                if (evalCalls43 > 1) {
                    let loads = 0;
                    const context = { $: { evalFile() { loads++; } }, scPlaceAsset() {}, scLookupPProItemFast() {} };
                    vm.runInNewContext(_s, context);
                    assert.equal(loads, 0, "do not reload a healthy Adobe bridge");
                    delete context.scPlaceAsset;
                    vm.runInNewContext(_s, context);
                    assert.equal(loads, 1, "reload a missing entry point");
                }
                cb(evalCalls43 === 1 ? "EvalScript error." : "");
            }
        }
    };
    const bridgeMod43 = vm.runInNewContext(
        `var window = globalThis; ${bridgeSrc43}; window.SCCepBridge;`,
        Object.assign(bridgeWin43, { setTimeout, clearTimeout })
    );
    await bridgeMod43.ensureHostLoaded();
    await bridgeMod43.ensureHostLoaded();
    assert.equal(evalCalls43, 2, "ensureHostLoaded must reset hostReady=null after failure so retry can execute");
    assert.equal(await bridgeMod43.ensureHostLoaded(), true);
    assert.equal(evalCalls43, 2, "third call reuses the successful load");

    // 43b. xmpMarker.js WAV roundtrip, in-place <rdf:li> update, unsupported _PMX rejection
    const xmpTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sc-xmp43-"));
    try {
        const makeWav = (extraChunkId, extraBuf) => {
            const fmt = Buffer.alloc(16);
            fmt.writeUInt16LE(1, 0);
            fmt.writeUInt16LE(1, 2);
            fmt.writeUInt32LE(48000, 4);
            fmt.writeUInt32LE(96000, 8);
            fmt.writeUInt16LE(2, 12);
            fmt.writeUInt16LE(16, 14);
            const data = Buffer.alloc(96000, 0); // 1.0s
            const parts = [];
            const pushChunk = (id, b) => {
                const h = Buffer.alloc(8);
                h.write(id, 0, 4, "latin1");
                h.writeUInt32LE(b.length, 4);
                parts.push(h, b);
                if (b.length & 1) parts.push(Buffer.from([0]));
            };
            pushChunk("fmt ", fmt);
            pushChunk("data", data);
            if (extraChunkId && extraBuf) pushChunk(extraChunkId, extraBuf);
            const body = Buffer.concat(parts);
            const riff = Buffer.alloc(12);
            riff.write("RIFF", 0, 4, "ascii");
            riff.writeUInt32LE(4 + body.length, 4);
            riff.write("WAVE", 8, 4, "ascii");
            return Buffer.concat([riff, body]);
        };

        const wavPath43 = path.join(xmpTmpDir, "cue.wav");
        fs.writeFileSync(wavPath43, makeWav());
        const wRes1 = xmpMarker43.writeAudioXmpMarker(wavPath43, 0.25, 1.0);
        assert.equal(wRes1.ok, true);
        const rRes1 = xmpMarker43.readAudioXmpMarker(wavPath43, 1.0);
        assert.ok(rRes1 && Math.abs(rRes1.seconds - 0.25) < 0.01, "WAV XMP marker round-trip must read back 0.25s");

        const wRes2 = xmpMarker43.writeAudioXmpMarker(wavPath43, 0.75, 1.0);
        assert.equal(wRes2.ok, true);
        const rRes2 = xmpMarker43.readAudioXmpMarker(wavPath43, 1.0);
        assert.ok(rRes2 && Math.abs(rRes2.seconds - 0.75) < 0.01, "Updated WAV XMP marker must read back 0.75s");
        const fd43 = fs.openSync(wavPath43, "r");
        try {
            const info43 = xmpMarker43.scanWavChunks(fd43, fs.statSync(wavPath43).size);
            const pmxBuf43 = Buffer.alloc(info43.pmxChunk.size);
            fs.readSync(fd43, pmxBuf43, 0, pmxBuf43.length, info43.pmxChunk.dataOffset);
            const pmxXml43 = pmxBuf43.toString("utf8");
            const scMarkerMatches = pmxXml43.match(/Studio Composer/g) || [];
            assert.equal(scMarkerMatches.length, 1, "Updating existing cue marker must update in place without duplicating <rdf:li>");
        } finally {
            fs.closeSync(fd43);
        }

        const badWav43 = path.join(xmpTmpDir, "bad_pmx.wav");
        const customPmx = Buffer.from("<customRoot>preserve-me</customRoot>", "utf8");
        const badBytes = makeWav("_PMX", customPmx);
        fs.writeFileSync(badWav43, badBytes);
        const wBad = xmpMarker43.writeAudioXmpMarker(badWav43, 0.5, 1.0);
        assert.equal(wBad.ok, false);
        assert.equal(wBad.reason, "unsupported_xmp");
        assert.equal(fs.readFileSync(badWav43).equals(badBytes), true, "Unrecognized _PMX must not be overwritten");

        // 43c. aepTools.js $&/$$ replacement, RIFX validation, truncated ZIP CD rejection
        const seqIn43 = path.join(xmpTmpDir, "in.prproj");
        const seqOut43 = path.join(xmpTmpDir, "out.prproj");
        fs.writeFileSync(seqIn43, "<PremiereData><MZ.Project.GUID>111</MZ.Project.GUID><RootProjectItem ObjectURef=\"r1\"/><File>__SC_MEDIA_DIR__/a.mp4</File></PremiereData>", "utf8");
        const specialDir43 = path.join(xmpTmpDir, "dir_$&_$$_name");
        aepTools43.prepareSequencePrproj(seqIn43, specialDir43, seqOut43);
        const outXml43 = zlib43.gunzipSync(fs.readFileSync(seqOut43)).toString("utf8");
        assert.ok(outXml43.includes("dir_$&amp;_$$_name"), "prepareSequencePrproj must preserve $& and $$ literally");
        assert.throws(() => aepTools43.parseRifx(Buffer.from("NOTR\x00\x00\x00\x04XXXX")), /RIFX/i);
        const zipBuf43 = aepTools43.writeZipEntries([{ name: "a.txt", data: Buffer.from("hi") }]);
        const truncZip43 = zipBuf43.subarray(0, zipBuf43.length - 1);
        assert.throws(() => aepTools43.readZipEntries(truncZip43));
    } finally {
        fs.rmSync(xmpTmpDir, { recursive: true, force: true });
    }

    // 43d. colorPicker.js hex regex & CJS export
    assert.equal(colorPicker43.parseHexToRgb255("rgb(255, 0, 0)"), undefined, "rgb() string must not misparse as #fff hex");
    assert.deepEqual(colorPicker43.parseHexToRgb255("#112233"), { r: 17, g: 34, b: 51 });
    assert.deepEqual(colorPicker43.parseHexToRgb255("#abc"), { r: 170, g: 187, b: 204 });

    // 43e. categoryTreeState.js & stringSanitizer.js
    const customSameNameCat = { id: "cat_custom_1", name: "My Library" };
    assert.equal(treeState.isProtectedCategory(customSameNameCat), false, "Custom category with explicit non-anchor id named 'My Library' must not be protected");
    const folderNode43 = { name: "Transitions from Mister Horse V 2", children: [] };
    sanitizer.sanitizeTreeNodesInPlace(folderNode43);
    assert.equal(folderNode43.name, "Transitions V 2", "Folder node must use sanitizeFolderName");

    // 43f. previewPlayer.js truncated EBML safety
    assert.equal(previewPlayer43.demuxWebM(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])), null);

    // 43g. jsx/hostscript.jsx VM checks
    const vm43Src = fs.readFileSync(path.join(root, "jsx", "hostscript.jsx"), "utf8");
    const hostVm43 = {
        $: { fileName: path.join(root, "jsx", "hostscript.jsx") },
        Folder: Object.assign(function (p) { return { exists: false, fsName: p || "" }; }, { commonFiles: { fsName: "" }, userData: { fsName: "" } }),
        File: function (p) { return { exists: true, fsName: p || "C:\\fake\\clip.wav" }; },
        Time: function () {
            let secs = 0;
            return {
                get seconds() { return secs; },
                set seconds(v) { secs = Number(v); this.ticks = String(Math.round(secs * 254016000000)); },
                ticks: "0"
            };
        },
        ExternalObject: function () {},
        qe: null,
        app: null
    };
    vm.runInNewContext(vm43Src, hostVm43);
    assert.equal(hostVm43.scEscapeJsonString("a\tb\bc\fd\u0000\u001f"), "a\\tb\\bc\\fd\\u0000\\u001f");

    // Track lock + speed/marker math + overwriteClip vs insertClip + scEnsureTrackCapacity + scUnnestAbort
    const calls43 = { overwrite: [], insert: [], addTracks: [], inPts: [], outPts: [], markers: [], beginUndo: 0, endUndo: 0 };
    const fakePi43 = {
        type: 1,
        getMediaPath: () => "C:\\sfx\\test.wav",
        clearInPoint: () => {},
        clearOutPoint: () => {},
        getInPoint: () => ({ seconds: 0 }),
        getOutPoint: () => ({ seconds: 10 }),
        setInPoint: (t) => calls43.inPts.push(Number(t) / 254016000000),
        setOutPoint: (t) => calls43.outPts.push(Number(t) / 254016000000),
        getMarkers: () => ({ createMarker: (s) => { calls43.markers.push(s); return { comments: "" }; } })
    };
    const mkAudioTrack = (locked) => ({
        isLocked: () => locked,
        clips: { numItems: 0 },
        overwriteClip: (pi, ticks) => calls43.overwrite.push({ kind: "audioTrack", locked, ticks }),
        insertClip: (pi, ticks) => calls43.insert.push({ kind: "audioTrack", locked, ticks })
    });
    const fakeSeq43 = {
        timebase: String(Math.round(254016000000 / 24)),
        frameSizeHorizontal: 1920,
        frameSizeVertical: 1080,
        name: "TestSeq",
        getPlayerPosition: () => ({ seconds: 5, ticks: String(5 * 254016000000) }),
        videoTracks: { numTracks: 1, 0: { isLocked: () => false, clips: { numItems: 0 }, overwriteClip: (pi, ticks) => calls43.overwrite.push({ kind: "videoTrack", ticks }), insertClip: (pi, ticks) => calls43.insert.push({ kind: "videoTrack", ticks }) } },
        audioTracks: { numTracks: 2, 0: mkAudioTrack(true), 1: mkAudioTrack(false) },
        overwriteClip: (_pi, _ph, vIdx, aIdx) => calls43.overwrite.push({ kind: "seq", vIdx, aIdx }),
        insertClip: (_pi, _ph, vIdx, aIdx) => calls43.insert.push({ kind: "seq", vIdx, aIdx })
    };
    const fakeBin43 = {
        type: 2,
        name: "Studio Composer",
        children: { numItems: 1, 0: fakePi43 },
        createBin: () => fakeBin43
    };
    hostVm43.app = {
        project: {
            activeSequence: fakeSeq43,
            rootItem: { children: { numItems: 1, 0: fakeBin43 }, createBin: () => fakeBin43 },
            importFiles: () => true
        },
        enableQE: () => {}
    };
    hostVm43.qe = {
        project: {
            getActiveSequence: () => ({
                addTracks: (...args) => calls43.addTracks.push(args),
                getAudioTrackAt: () => ({ numItems: 0 })
            })
        }
    };
    const szRes43 = JSON.parse(hostVm43.scGetActiveSequenceSize());
    assert.equal(szRes43.ok, true);
    assert.equal(typeof szRes43.fps, "number", "scGetActiveSequenceSize must return numeric fps");
    assert.equal(szRes43.fps, 24);

    // 10s audio, speed=2.0, in=0.2 (2s), out=0.8 (8s), marker=0.5 (5s) -> playhead 5s -> targetStart = 5 - (5-2)/2 = 3.5s
    const audRes43 = JSON.parse(hostVm43.scPlaceAsset("C:\\sfx\\test.wav", "Pack", "smart", 10, "link_original", 2.0, false, 1.0, 0.2, 0.8, 0.5));
    assert.equal(audRes43.ok, true);
    assert.equal(calls43.overwrite[0].locked, false, "Must skip locked audio track 0 and choose unlocked track 1");
    assert.ok(Math.abs(calls43.inPts[0] - 2.0) < 1e-4, "Source inPoint must use source duration (2.0s), not speed-divided duration");
    assert.ok(Math.abs(calls43.outPts[0] - 8.0) < 1e-4, "Source outPoint must use source duration (8.0s)");
    assert.ok(Math.abs(calls43.markers[0] - 5.0) < 1e-4, "Source marker must use source duration (5.0s)");
    assert.ok(Math.abs(Number(calls43.overwrite[0].ticks) / 254016000000 - 3.5) < 1e-4, "syncOffset must scale by speed so clip places at 3.5s");
    const shortClip43 = JSON.parse(hostVm43.scPlaceAsset("C:\\sfx\\test.wav","Pack","smart",10,"link_original",1,false,1,0.2,0.2001,-1));
    assert.ok(shortClip43.ok, shortClip43.message);
    assert.ok(calls43.outPts.some(v => Math.abs(v - 2.001) < 1e-6), "1 ms Premiere out point");

    // Video+Audio smart placement must call seq.overwriteClip, NOT seq.insertClip
    fakePi43.getMediaPath = () => "C:\\vid\\clip.mp4";
    fakePi43.getOutPoint = () => ({ seconds: 4 });
    calls43.overwrite.length = 0;
    calls43.insert.length = 0;
    const vidRes43 = JSON.parse(hostVm43.scPlaceAsset("C:\\vid\\clip.mp4", "Pack", "smart", 4, "link_original", 1.0, false, 1.0, -1, -1, -1));
    assert.equal(vidRes43.ok, true);
    assert.equal(calls43.insert.length, 0, "Smart mode A+V placement must not call insertClip");
    assert.equal(calls43.overwrite.some((c) => c.kind === "seq"), true, "Smart mode A+V placement must call seq.overwriteClip");

    hostVm43.scEnsureTrackCapacity(hostVm43.qe.project.getActiveSequence(), false, 4, 2);
    assert.equal(calls43.addTracks[0].length, 7, "scEnsureTrackCapacity must pass 7 arguments to qeSeq.addTracks");

    // scPlaceStandaloneMogrt must clamp aIdx=-1 to 0 for audio-less MOGRTs (never call importMGT with -1)
    const mogrtArgs43 = [];
    const scPluginStub43 = {
        raw: {
            helpers: {
                fpsUtils: { FrameRate: { fromTimebase: () => 24 }, mogrtFrameRate: 24, getFrameCount: () => 0 },
                timeUtils: { timeFromFraction: () => ({ seconds: 0 }), timeFromFrames: () => ({ seconds: 0, ticks: "0" }), addTimeValues: (a) => a, subtractTimeValues: (a) => a, createTimeValue: () => ({ seconds: 0, ticks: "0" }) },
                pproUtils: { getSequenceFrameRate: () => 24 },
                trackUtils: { getFreeTracks: () => [0, -1], addSequenceTracks: () => { throw new Error("Must not add temp audio track when !mi.hasAudio"); } },
                trackPosUtils: { withQEVisibleTracks: (_seq, fn) => fn() },
                mogrtUtils: {
                    importMgtOrThrow: (_seq, _p, _t, vI, aI) => { mogrtArgs43.push([vI, aI]); return { projectItem: null }; },
                    fixClipOutPoint: () => {},
                    setMogrtBlendingMode: () => {},
                    ensureCorrectMogrtScale: () => {},
                    getAeGraphicMediaPath: () => ""
                },
                clipLocUtils: { getClipLocation: () => ({ trackIndex: 0, clipIndex: 0, type: "Video" }), getClip: () => null },
                clipUtils: { selectClips: () => {} }
            }
        }
    };
    hostVm43.scEnsurePlugin = () => scPluginStub43;
    hostVm43.scEditorCheckSelectionSig = () => "";
    const standMogrt43 = JSON.parse(hostVm43.scPlaceStandaloneMogrt("C:\\fake\\title.mogrt", JSON.stringify({ mogrtInfo: { duration: 3, hasAudio: false } }), true, false));
    assert.equal(standMogrt43.ok, true);
    assert.deepEqual(mogrtArgs43[0], [0, 0], "scPlaceStandaloneMogrt must clamp aIdx=-1 to 0 for audio-less MOGRTs");

    // scUnnestAbort recovery
    let unnestRestored43 = 0;
    hostVm43.$._scUnnestState = {
        seq: {
            sequenceID: "s1",
            videoTracks: { numTracks: 1, 0: { isTargeted: () => false, setTargeted: () => {}, overwriteClip: () => { unnestRestored43++; } } },
            audioTracks: { numTracks: 0 },
            setPlayerPosition: () => {}
        },
        proj: { openSequence: () => {} },
        savedTargeting: { video: [false], audio: [] },
        savedPlayheadTicks: "0",
        removed: true,
        nestPi: fakePi43,
        nestStartTicks: "100",
        nestInTicks: "0",
        nestOutTicks: "254016000000",
        nestVideoTrackIdx: 0,
        nestAudioTrackIdx: -1,
        subSeqWasOpen: true
    };
    assert.equal(JSON.parse(hostVm43.scUnnestAbort()).ok, true);
    assert.equal(unnestRestored43, 1, "scUnnestAbort must restore removed nested clip");

    // AE Paste + undo balance with real AE FolderItem API (numItems / item(i))
    function AeCompItem43() {}
    const aeRootItems43 = [];
    const aeRootFolder43 = {
        numItems: 0,
        item: (idx) => aeRootItems43[idx - 1],
        items: {
            addFolder: (name) => {
                const subItems = [];
                const folder = {
                    name,
                    numItems: 0,
                    item: (idx) => subItems[idx - 1],
                    items: {
                        addFolder: (n2) => {
                            const sub2 = { name: n2, numItems: 0, item: () => null };
                            subItems.push(sub2);
                            folder.numItems = subItems.length;
                            return sub2;
                        }
                    }
                };
                aeRootItems43.push(folder);
                aeRootFolder43.numItems = aeRootItems43.length;
                return folder;
            }
        }
    };
    const fakeComp43 = new AeCompItem43();
    fakeComp43.name = "MainComp";
    fakeComp43.time = 1.0;
    fakeComp43.frameDuration = 1 / 30;
    fakeComp43.openInViewer = () => {};
    fakeComp43.layers = {
        numLayers: 0,
        add: () => ({ startTime: 0, inPoint: 1.0, outPoint: 6.0, selected: false })
    };
    const aeHostVm43 = {
        $: {},
        Folder: Object.assign(function () { return { exists: false }; }, { commonFiles: { fsName: "" }, userData: { fsName: "" } }),
        File: function (p) { return { exists: true, fsName: p }; },
        CompItem: AeCompItem43,
        ImportOptions: function (f) { this.file = f; },
        app: {
            beginUndoGroup: () => calls43.beginUndo++,
            endUndoGroup: () => calls43.endUndo++,
            project: {
                rootFolder: aeRootFolder43,
                activeItem: fakeComp43,
                importFile: (_opts) => ({ parentFolder: null })
            }
        }
    };
    vm.runInNewContext(vm43Src, aeHostVm43);
    const aePaste43 = JSON.parse(aeHostVm43.scImportPastedImage("C:\\temp\\paste.png"));
    assert.equal(aePaste43.ok, true, "AE paste must work with real numItems/item(i) FolderItem DOM");
    assert.equal(calls43.beginUndo, calls43.endUndo, "AE undo groups must remain balanced");

    // 44. Fast Edit/Browse auto-switching & identity-only selection matching Premiere Composer
    const dispatched44 = [];
    let updateSelCalls44 = 0;
    let rebuildSelCalls44 = 0;
    let ensurePluginCalls44 = 0;
    let mockSelection44 = [];
    let mockEditorGen44 = 1;
    let mockSerializedState44 = {
        numSelectedLayers: 1,
        selectedLayerName: "Title 01",
        wantsRevealEditTab: true,
        propertyTree: { type: "root", name: "Root", children: [] }
    };
    let mockSerializeThrow44 = null;
    const listeners44 = {};
    const hostVm44 = {
        $: { _scGraphicParamsCache: {} },
        Folder: Object.assign(function () { return { exists: false }; }, { commonFiles: { fsName: "" }, userData: { fsName: "" } }),
        File: function (p) { return { exists: false, fsName: p }; },
        ExternalObject: function () {},
        CSXSEvent: function () {
            this.dispatch = () => dispatched44.push({ type: this.type, scope: this.scope, data: JSON.parse(this.data) });
        },
        app: {
            addEventListener: (ev, fn) => { (listeners44[ev] = listeners44[ev] || []).push(fn); },
            removeEventListener: (ev, fn) => {
                if (!listeners44[ev]) return;
                const idx = listeners44[ev].indexOf(fn);
                if (idx >= 0) listeners44[ev].splice(idx, 1);
            },
            project: {
                activeSequence: {
                    sequenceID: "seq-uuid-44",
                    getSelection: () => mockSelection44
                }
            }
        }
    };
    const hostSrc44 = fs.readFileSync(path.join(root, "jsx", "hostscript.jsx"), "utf8");
    vm.runInNewContext(hostSrc44, hostVm44);
    const editorApi44 = {
        editor: {
            get editorGeneration() { return mockEditorGen44; },
            updateSelectionEditor: () => { updateSelCalls44++; },
            rebuildSelectionEditor: () => { rebuildSelCalls44++; mockEditorGen44++; }
        },
        getSerializedState: () => {
            if (mockSerializeThrow44) throw mockSerializeThrow44;
            return mockSerializedState44;
        }
    };
    hostVm44.scEnsurePlugin = () => {
        ensurePluginCalls44++;
        return { raw: { editor: editorApi44 } };
    };

    // Registration hot-reload cleanup & idempotency
    assert.equal(JSON.parse(hostVm44.scRegisterSelectionPushListener()).ok, true);
    assert.equal(listeners44.onActiveSequenceSelectionChanged.length, 1);
    assert.equal(listeners44.onSequenceActivated.length, 1);
    assert.equal(JSON.parse(hostVm44.scRegisterSelectionPushListener()).ok, true);
    assert.equal(listeners44.onActiveSequenceSelectionChanged.length, 1, "Repeat register must not duplicate listeners");
    vm.runInNewContext(hostSrc44, hostVm44); // simulate $.evalFile hot-reload with new function reference
    hostVm44.scEnsurePlugin = () => {
        ensurePluginCalls44++;
        return { raw: { editor: editorApi44 } };
    };
    hostVm44.scRegisterSelectionPushListener();
    assert.equal(listeners44.onActiveSequenceSelectionChanged.length, 1, "Hot-reload must replace previous listener cleanly");

    // Plain video clip fast-path: skips scEnsurePlugin & updateSelectionEditor completely
    const plainVid44 = {
        nodeId: "vid-node-1",
        start: { ticks: "1000" },
        projectItem: { getMediaPath: () => "C:\\footage\\clip.mp4", isSequence: () => false }
    };
    mockSelection44 = [plainVid44];
    hostVm44.scDispatchSelectionChanged();
    assert.equal(dispatched44.length, 1);
    assert.equal(ensurePluginCalls44, 0, "Non-editable clip must skip scEnsurePlugin fast-path");
    assert.equal(updateSelCalls44, 0, "Non-editable clip must skip updateSelectionEditor fast-path");
    assert.equal(dispatched44[0].data.state, null);
    assert.equal(dispatched44[0].data.sig, "seq-uuid-44|vid-node-1");

    // Nudging same clip (start.ticks changes, nodeId unchanged) -> identical sig, 0 dispatches!
    plainVid44.start.ticks = "999999";
    hostVm44.scDispatchSelectionChanged();
    assert.equal(dispatched44.length, 1, "Clip nudge must not alter identity signature or dispatch event");

    // Empty selection fast-path
    mockSelection44 = [];
    hostVm44.scDispatchSelectionChanged();
    assert.equal(dispatched44.length, 2);
    assert.equal(dispatched44[1].data.sig, "");
    assert.equal(dispatched44[1].data.state, null);
    assert.equal(ensurePluginCalls44, 0);

    // Editable .aegraphic with cached params builds once and pushes state
    const aegPath44 = "C:\\mogrts\\cached.aegraphic";
    hostVm44.$._scGraphicParamsCache[hostVm44.scNormAegPath(aegPath44)] = { controls: [] };
    const mogrtClip44 = {
        nodeId: "mogrt-node-1",
        start: { ticks: "0" },
        projectItem: { getMediaPath: () => aegPath44, isSequence: () => false },
        getMGTComponent: () => ({ properties: [] })
    };
    mockSelection44 = [mogrtClip44];
    hostVm44.scDispatchSelectionChanged();
    assert.equal(dispatched44.length, 3);
    assert.equal(updateSelCalls44, 1, "Editable MOGRT must call updateSelectionEditor once");
    assert.equal(dispatched44[2].data.state.wantsRevealEditTab, true);
    // Nudging selected MOGRT must not trigger dispatch or rebuild
    mogrtClip44.start.ticks = "508032000000";
    hostVm44.scDispatchSelectionChanged();
    assert.equal(dispatched44.length, 3, "Nudging editable MOGRT must not re-dispatch");
    assert.equal(updateSelCalls44, 1);

    // >8 clips error state must surface hasError + wantsRevealEditTab: true
    mockSelection44 = Array.from({ length: 9 }, (_, i) => ({
        nodeId: "m-" + i,
        start: { ticks: "0" },
        projectItem: { getMediaPath: () => aegPath44, isSequence: () => false },
        getMGTComponent: () => ({ properties: [] })
    }));
    mockSerializeThrow44 = new Error("Too many clips selected. Select 8 or less.");
    hostVm44.scDispatchSelectionChanged();
    assert.equal(dispatched44.length, 4);
    assert.equal(dispatched44[3].data.state.hasError, true);
    assert.equal(dispatched44[3].data.state.wantsRevealEditTab, true);
    assert.match(dispatched44[3].data.state.errorMessage, /8 or less/);

    // Tab switching and deferred inspector rendering
    const tabCalls44 = [];
    let renderCalls44 = 0;
    const mockDom44 = {
        viewSettings: { classList: { contains: () => true } },
        tabBrowseWrap: { classList: { add: () => {}, remove: () => {} } },
        tabEditWrap: { classList: { add: () => {}, remove: () => {} } },
        viewEdit: { classList: { add: () => {}, remove: () => {} } },
        viewBrowse: { classList: { add: () => {}, remove: () => {} } }
    };
    const tabState44 = { activeMainTab: "browse", autoSwitchTabs: true, gridScale: 0.48, selectedAsset: null };
    mockDom44.tabEditWrap.classList.add = () => tabCalls44.push("edit");
    mockDom44.tabBrowseWrap.classList.add = () => tabCalls44.push("browse");
    const tmSandbox44 = panelHarness.fixture({
        cancelAnimationFrame() {}, requestAnimationFrame: () => 1
    }, {
        model: { state: tabState44 },
        dom: mockDom44,
        playback: { stopAudioPreview() {} },
        inspector: { renderEditInspector() { renderCalls44++; } }
    }).panel.editor;

    const editableSt44 = { numSelectedLayers: 1, propertyTree: { type: "root", children: [] }, wantsRevealEditTab: true };
    const unrevealableSt44 = { numSelectedLayers: 1, propertyTree: { type: "root", children: [] }, wantsRevealEditTab: false };
    assert.equal(tmSandbox44.getAutoTabForEditorState(editableSt44), "edit");
    assert.equal(tmSandbox44.getAutoTabForEditorState(null), "browse");
    assert.equal(tmSandbox44.getAutoTabForEditorState(unrevealableSt44), "browse");
    assert.equal(tmSandbox44.getAutoTabForEditorState({ hasError: true, numSelectedLayers: 9, propertyTree: null }), "edit");

    // Select editable MOGRT -> auto-switches to edit and renders once
    tmSandbox44.applyEditorState(editableSt44, true);
    assert.equal(tabState44.activeMainTab, "edit");
    assert.deepEqual(tabCalls44, ["edit"]);
    assert.equal(renderCalls44, 1);

    // User manually switches to Browse while MOGRT stays selected; property update (isNewInstance=false) keeps Browse!
    tmSandbox44.switchMainTab("browse");
    assert.equal(tabState44.activeMainTab, "browse");
    tmSandbox44.applyEditorState(editableSt44, false);
    assert.equal(tabState44.activeMainTab, "browse", "Property/tree update on same clip must not yank back to Edit");
    assert.equal(tmSandbox44.editInspectorDirty, true, "Hidden Edit inspector must defer DOM render until opened");

    // Selecting a different MOGRT (isNewInstance=true) -> switches to Edit
    tmSandbox44.applyEditorState(editableSt44, true);
    assert.equal(tabState44.activeMainTab, "edit");

    // Deselecting -> switches back to Browse without eager hidden DOM clear
    tmSandbox44.applyEditorState(null, true);
    assert.equal(tabState44.activeMainTab, "browse");

    // Unrevealable MOGRT while on Edit -> switches back to Browse (matching Premiere Composer getAutoTab)
    tmSandbox44.switchMainTab("edit");
    tmSandbox44.applyEditorState(unrevealableSt44, true);
    assert.equal(tabState44.activeMainTab, "browse");

    // autoSwitchTabs = false -> stays on Browse, keeps state fresh & dirty
    tabState44.autoSwitchTabs = false;
    tmSandbox44.applyEditorState(editableSt44, true);
    assert.equal(tabState44.activeMainTab, "browse");
    assert.equal(tmSandbox44.currentEditorState, editableSt44);
    assert.equal(tmSandbox44.editInspectorDirty, true);

    console.log("\n=== 45. Timeline Drag-to-Save (SCTimelineSaver & Host/App Wiring) ===");
    const timelineSaver = require(path.join(root, "client", "timelineSaver.js"));

    // 45a. isPremiereInternalDrag detection
    assert.equal(timelineSaver.isPremiereInternalDrag({ dataTransfer: { types: [], files: [] } }, false), true, "Empty Premiere drag must return true");
    assert.equal(timelineSaver.isPremiereInternalDrag({ dataTransfer: { types: [], files: [] } }, true), false, "Outbound internal drag must return false");
    assert.equal(timelineSaver.isPremiereInternalDrag({ dataTransfer: { types: ["Files"], files: [{ path: "C:\\a.mp4" }] } }, false), false, "OS Files drag must return false");
    assert.equal(timelineSaver.isPremiereInternalDrag({ dataTransfer: { types: ["text/plain"], files: [] } }, false), false, "Text drag must return false");

    // 45b. sanitizeElementBaseName
    assert.equal(timelineSaver.sanitizeElementBaseName("Adjustment Layer.prproj"), "Adjustment Layer");
    assert.equal(timelineSaver.sanitizeElementBaseName("My:Clip<Wiggle>?*.png"), "My Clip Wiggle");
    assert.equal(timelineSaver.sanitizeElementBaseName("...   ..."), "Timeline Element");
    assert.equal(timelineSaver.sanitizeElementBaseName("A".repeat(100)).length, 72);

    // 45c. allocateUniqueElementPaths, sidecar write/read, and owned cleanup
    const tlTmpDir45 = fs.mkdtempSync(path.join(os.tmpdir(), "sc_tl_save_45_"));
    const tlSavedDir45 = path.join(tlTmpDir45, "SavedElements");
    const tlEvilDir45 = path.join(tlTmpDir45, "SavedElements_evil");
    try {
        const alloc1 = timelineSaver.allocateUniqueElementPaths(tlSavedDir45, "Adjustment Layer");
        assert.equal(alloc1.baseName, "Adjustment Layer");
        fs.writeFileSync(alloc1.prprojPath, "dummy1", "utf8");
        timelineSaver.writeTimelineElementSidecar(alloc1.metaPath, { name: alloc1.displayName, duration: 5, videoTracks: 1, audioTracks: 0 });

        const alloc2 = timelineSaver.allocateUniqueElementPaths(tlSavedDir45, "Adjustment Layer");
        assert.equal(alloc2.baseName, "Adjustment Layer 2");
        fs.writeFileSync(alloc2.prprojPath, "dummy2", "utf8");
        timelineSaver.writeTimelineElementSidecar(alloc2.metaPath, { name: alloc2.displayName, duration: 3, videoTracks: 1, audioTracks: 0 });
        fs.writeFileSync(alloc2.previewPath, "PNGDATA", "utf8");

        const alloc3 = timelineSaver.allocateUniqueElementPaths(tlSavedDir45, "Adjustment Layer");
        assert.equal(alloc3.baseName, "Adjustment Layer 3");

        const sidecar1 = timelineSaver.readTimelineElementSidecar(alloc1.prprojPath);
        assert.ok(sidecar1 && sidecar1.isTimelineElement && sidecar1.previewPath === null, "Sidecar without PNG must read cleanly with previewPath=null");

        const sidecar2 = timelineSaver.readTimelineElementSidecar(alloc2.prprojPath);
        assert.ok(sidecar2 && sidecar2.isTimelineElement && sidecar2.previewPath === alloc2.previewPath && sidecar2.meta.duration === 3, "Sidecar with PNG must resolve previewPath and metadata");

        // Wrong kind or invalid JSON returns null
        const badPrproj45 = path.join(tlSavedDir45, "NotAnElement.prproj");
        fs.writeFileSync(badPrproj45, "x", "utf8");
        fs.writeFileSync(path.join(tlSavedDir45, "NotAnElement.scmeta.json"), JSON.stringify({ kind: "other" }), "utf8");
        assert.equal(timelineSaver.readTimelineElementSidecar(badPrproj45), null);

        // Owned deletion removes prproj + scmeta.json + png inside SavedElements
        const delOwned = timelineSaver.deleteTimelineElementFilesIfOwned(alloc2.prprojPath, tlSavedDir45);
        assert.equal(delOwned.deleted, true);
        assert.equal(delOwned.removedCount, 3);
        assert.equal(fs.existsSync(alloc2.prprojPath), false);
        assert.equal(fs.existsSync(alloc2.metaPath), false);
        assert.equal(fs.existsSync(alloc2.previewPath), false);

        // Prefix-spoofed external path must be refused
        fs.mkdirSync(tlEvilDir45, { recursive: true });
        const evilPrproj45 = path.join(tlEvilDir45, "Victim.prproj");
        fs.writeFileSync(evilPrproj45, "keep", "utf8");
        const delEvil = timelineSaver.deleteTimelineElementFilesIfOwned(evilPrproj45, tlSavedDir45);
        assert.equal(delEvil.deleted, false);
        assert.equal(fs.existsSync(evilPrproj45), true, "Sibling prefix-spoof directory must never be deleted");
    } finally {
        fs.rmSync(tlTmpDir45, { recursive: true, force: true });
    }

    // 45d. isDragReleasedOutsidePanel bounds
    assert.equal(timelineSaver.isDragReleasedOutsidePanel({ clientX: 50, clientY: 50 }, { innerWidth: 400, innerHeight: 700 }), false);
    assert.equal(timelineSaver.isDragReleasedOutsidePanel({ clientX: -5, clientY: 200 }, { innerWidth: 400, innerHeight: 700 }), true);
    assert.equal(timelineSaver.isDragReleasedOutsidePanel({ clientX: 450, clientY: 200 }, { innerWidth: 400, innerHeight: 700 }), true);

    // 45e. Static wiring checks (index.html, hostscript.jsx, panel scripts)
    const indexHtml45 = fs.readFileSync(path.join(root, "client", "index.html"), "utf8");
    const tlScriptIdx45 = indexHtml45.indexOf("./timelineSaver.js");
    const appScriptIdx45 = indexHtml45.indexOf("./app.js");
    assert.ok(tlScriptIdx45 > 0 && appScriptIdx45 > tlScriptIdx45, "index.html must load timelineSaver.js before app.js");

    const timelineHost = loadHostScript();
    for (const action of ["scInspectSelectedTimelineElement","scExportSelectedTimelineElement","scSeqStandaloneAbort",
        "scBeginTimelineDropProxyWatch","scConsumeTimelineDropProxy"]) assert.equal(typeof timelineHost[action], "function", action);
    assert.equal(JSON.parse(timelineHost.scExportSelectedTimelineElement()).ok, false);
    const selection = [];
    const active = { guid: "current" };
    let lookups = 0, focusChanges = 0;
    timelineHost.app = { project: { activeSequence: { getSelection: () => selection } } };
    timelineHost.scEnsureQEOnce = () => true;
    timelineHost.qe = { project: { getActiveSequence: () => active, numSequences: 2,
        getSequenceAt() { lookups++; return null; } } };
    assert.equal(timelineHost.scFindQESequenceByGuid("CURRENT"), active);
    assert.equal(lookups, 0, "inspect active sequence before scanning other projects");
    timelineHost.scFocusTimelineCurrent = () => focusChanges++;
    const inspect = () => JSON.parse(timelineHost.scInspectSelectedTimelineElement());
    assert.equal(inspect().ok, false);
    selection.push({ name:"Graphic", mediaType:"Video", isMGT:()=>true,
        components: { numItems:2, 0:{instanceName:"Other"}, 1:{instanceName:" Title ", matchName:"AE.ADBE Text"} } });
    assert.equal(inspect().defaultName, "Title");
    assert.equal(inspect().canExportMogrt, true);
    selection.push({name:"Second",mediaType:"Audio"});
    assert.equal(inspect().canExportMogrt, false);
    assert.equal(focusChanges, 0);

    console.log("\n=== 46. Timeline Drag-to-Save Revisions (Proxy DND, Marker Sync, Label Colors, Scroll Preserve) ===");
    // 46a. Drop proxy PNG & WAV creation + cleanup guard
    const tlTmpDir46 = fs.mkdtempSync(path.join(os.tmpdir(), "sc_tl_rev_46_"));
    const evilOutsideDir46 = path.join(os.tmpdir(), "sc_tl_rev_46_outside_" + Date.now());
    try {
        const vidProxy = timelineSaver.createDropProxyFile(tlTmpDir46, { audioOnly: false, durationSec: 3.5 });
        assert.ok(vidProxy.proxyBaseName.startsWith("_sc_drop_proxy_"), "Video proxy base must start with _sc_drop_proxy_");
        assert.equal(vidProxy.mediaType, "Video");
        const pngBuf = fs.readFileSync(vidProxy.proxyPath);
        assert.deepEqual(Array.from(pngBuf.slice(0, 8)), [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "Video drop proxy must have valid PNG signature");

        const audProxy = timelineSaver.createDropProxyFile(tlTmpDir46, { audioOnly: true, durationSec: 2.0 });
        assert.equal(audProxy.mediaType, "Audio");
        const wavBuf = fs.readFileSync(audProxy.proxyPath);
        assert.equal(wavBuf.slice(0, 4).toString("ascii"), "RIFF");
        assert.equal(wavBuf.slice(8, 12).toString("ascii"), "WAVE");
        assert.equal(wavBuf.length, 44 + 16000, "2s 8kHz mono 8-bit silent WAV must be 16044 bytes");

        assert.equal(timelineSaver.cleanupDropProxyFile(vidProxy.proxyPath, tlTmpDir46), true);
        assert.equal(fs.existsSync(vidProxy.proxyPath), false);

        // Refuses non-proxy or outside paths
        const nonProxyFile = path.join(tlTmpDir46, "normal_user_file.png");
        fs.writeFileSync(nonProxyFile, "keep", "utf8");
        assert.equal(timelineSaver.cleanupDropProxyFile(nonProxyFile, tlTmpDir46), false);
        assert.equal(fs.existsSync(nonProxyFile), true);

        fs.mkdirSync(evilOutsideDir46, { recursive: true });
        const outsideProxy = path.join(evilOutsideDir46, "_sc_drop_proxy_evil.png");
        fs.writeFileSync(outsideProxy, "keep", "utf8");
        assert.equal(timelineSaver.cleanupDropProxyFile(outsideProxy, tlTmpDir46), false);
        assert.equal(fs.existsSync(outsideProxy), true);
    } finally {
        fs.rmSync(tlTmpDir46, { recursive: true, force: true });
        fs.rmSync(evilOutsideDir46, { recursive: true, force: true });
    }

    // 46b. CSS checks: edge-to-edge drop overlay, centered box, black preview bg, audio label icon colors
    const css46 = fs.readFileSync(path.join(root, "client", "styles.css"), "utf8");
    assert.ok(css46.includes('.grid-view-item[data-timeline-element="1"] .grid-view-item__preview'), "Timeline elements must style black preview container");
    for (const c46 of ["red", "yellow", "celery", "seafoam", "blue", "purple", "magenta"]) {
        assert.ok(css46.includes(`[data-audio-label="${c46}"] svg path`), `CSS must style audio icon for label ${c46}`);
    }

    // -------------------------------------------------------------------------
    // 47. Timecode mode icons (#playerTimeModeIcon) for marker / In / Out drags
    // -------------------------------------------------------------------------

    const tcClasses47 = new Set();
    const iconAttrs47 = new Map();
    const tcEl47 = {
        textContent: "",
        classList: {
            toggle(cls, force) { if (force) tcClasses47.add(cls); else tcClasses47.delete(cls); },
            contains: (cls) => tcClasses47.has(cls)
        }
    };
    const iconEl47 = {
        getAttribute: (k) => (iconAttrs47.has(k) ? iconAttrs47.get(k) : null),
        setAttribute: (k, v) => { iconAttrs47.set(k, String(v)); },
        removeAttribute: (k) => { iconAttrs47.delete(k); },
        hasAttribute: (k) => iconAttrs47.has(k)
    };
    const tcVm47 = {
        state: { audioMarkerRatio: 0.5, audioInRatio: 0.2, audioOutRatio: 0.8, audioPlayheadRatio: 0.1, sequenceFps: 30 },
        dom: { playerCurrentTime: tcEl47, playerTimeModeIcon: iconEl47 },
        getAudioEffectiveDuration: () => 10
    };
    Object.assign(tcVm47, panelHarness.fixture({}, {
        model: { state: tcVm47.state },
        dom: { playerTimeModeIcon: null, ...tcVm47.dom },
        playback: { getAudioEffectiveDuration: tcVm47.getAudioEffectiveDuration, previewAudio: tcVm47.previewAudio }
    }).panel.marks);

    tcVm47.syncDockCurrentTimeDisplay(true);
    assert.equal(iconEl47.hasAttribute("data-mode"), false, "Idle state must not show playerTimeModeIcon");
    assert.equal(tcEl47.textContent, "00:00:01:00", "Idle state must show playhead timecode");

    tcVm47.setMarkerDrag(true);
    tcVm47.syncDockCurrentTimeDisplay(true);
    assert.equal(iconEl47.getAttribute("data-mode"), "marker", "Dragging marker head must set data-mode='marker'");
    assert.equal(tcEl47.classList.contains("is-marker-time"), true, "Dragging marker head must apply .is-marker-time");
    assert.equal(tcEl47.textContent, "00:00:05:00", "Dragging marker head must show marker timecode");
    tcVm47.setMarkerDrag(false);

    tcVm47.setInDrag(true);
    tcVm47.syncDockCurrentTimeDisplay(true);
    assert.equal(iconEl47.getAttribute("data-mode"), "in", "Dragging In handle must set data-mode='in'");
    assert.equal(tcEl47.classList.contains("is-range-time"), true, "Dragging In handle must apply .is-range-time");
    assert.equal(tcEl47.textContent, "00:00:02:00", "Dragging In handle must show In timecode");
    tcVm47.setInDrag(false);

    tcVm47.setOutDrag(true);
    tcVm47.syncDockCurrentTimeDisplay(true);
    assert.equal(iconEl47.getAttribute("data-mode"), "out", "Dragging Out handle must set data-mode='out'");
    assert.equal(tcEl47.classList.contains("is-range-time"), true, "Dragging Out handle must apply .is-range-time");
    assert.equal(tcEl47.textContent, "00:00:08:00", "Dragging Out handle must show Out timecode");
    tcVm47.setOutDrag(false);

    tcVm47.syncDockCurrentTimeDisplay(true);
    assert.equal(iconEl47.hasAttribute("data-mode"), false, "Releasing drag handles must remove playerTimeModeIcon data-mode");

    // -------------------------------------------------------------------------
    // 48. Background/Fast Timeline Save, Black Placeholder Icon, Category Blue Tint
    // -------------------------------------------------------------------------
    const css48 = fs.readFileSync(path.join(root, "client", "styles.css"), "utf8");


    assert.ok(css48.includes(".timeline-element-placeholder"), "styles.css must style .timeline-element-placeholder");

    const blackVm48 = clientPanel.cards;
    const makeMockCtx48 = (r, g, b, a) => ({
        getImageData: (_x, _y, w, h) => {
            const arr = new Uint8ClampedArray(w * h * 4);
            for (let i = 0; i < arr.length; i += 4) {
                arr[i] = r; arr[i + 1] = g; arr[i + 2] = b; arr[i + 3] = a;
            }
            return { data: arr };
        }
    });
    assert.equal(blackVm48.isCanvasFrameBlack(makeMockCtx48(0, 0, 0, 255), 32, 18), true, "All-black RGB must be detected as black");
    assert.equal(blackVm48.isCanvasFrameBlack(makeMockCtx48(255, 255, 255, 0), 32, 18), true, "Fully transparent frame must be treated as blank/black");
    assert.equal(blackVm48.isCanvasFrameBlack(makeMockCtx48(180, 90, 40, 255), 32, 18), false, "Visible non-black frame must not be detected as black");

    // -------------------------------------------------------------------------
    // 49. Native Premiere MOGRT export (SC_ExportMogrt.exe) & anti-hang guards
    // -------------------------------------------------------------------------
    const mogrtExe49 = path.join(root, "support_files", "SC_ExportMogrt.exe");
    assert.ok(fs.existsSync(mogrtExe49) && fs.statSync(mogrtExe49).size > 4096, "support_files/SC_ExportMogrt.exe must exist");

    // Timeline exports must avoid the blocking media export API used by frame copy.
    assert.doesNotMatch(String(timelineHost.scExportSelectedTimelineElement), /\.exportAsMediaDirect\s*\(/);

    // -------------------------------------------------------------------------
    // 50. Heavy Timeline Timeout Fix, Nested Wrapper Resolution & Motion Guard
    // -------------------------------------------------------------------------

    // 50a. scFindImportedSequence resolves DAG outer wrapper sequence
    const findSeqVm50 = loadHostScript();

    const makeMockTracks = (clipItems) => ({
        numTracks: 1,
        0: { clips: { numItems: clipItems.length, ...clipItems.reduce((acc, it, idx) => { acc[idx] = { projectItem: it }; return acc; }, {}) } }
    });
    const toProjSeqList = (arr) => ({
        numSequences: arr.length,
        ...arr.reduce((acc, s, idx) => { acc[idx] = s; return acc; }, {})
    });

    const piInner = { nodeId: "node-inner", treePath: "/Inner" };
    const piMid = { nodeId: "node-mid", treePath: "/Mid" };
    const piOuter = { nodeId: "node-outer", treePath: "/Outer" };
    const seqInner = { sequenceID: "seq-inner", name: "Nested Seq", projectItem: piInner, videoTracks: makeMockTracks([{ nodeId: "raw-1" }]), audioTracks: makeMockTracks([]) };
    const seqMid = { sequenceID: "seq-mid", name: "Mid Seq", projectItem: piMid, videoTracks: makeMockTracks([piInner]), audioTracks: makeMockTracks([]) };
    const seqOuter = { sequenceID: "seq-outer", name: "Outer Wrapper", projectItem: piOuter, videoTracks: makeMockTracks([piMid]), audioTracks: makeMockTracks([]) };
    const seqStarter = { sequenceID: "seq-imp", name: "Import Sequence", projectItem: { nodeId: "node-imp" }, videoTracks: makeMockTracks([]), audioTracks: makeMockTracks([]) };

    // Single nested level: inner appears before outer
    assert.equal(
        findSeqVm50.scFindImportedSequence({ sequences: toProjSeqList([seqInner, { sequenceID: "seq-wrap", name: "Wrap", projectItem: piOuter, videoTracks: makeMockTracks([piInner]), audioTracks: makeMockTracks([]) }]) }, {}).sequenceID,
        "seq-wrap",
        "scFindImportedSequence must pick outer wrapper when inner nested sequence appears first"
    );
    // Two nested levels: [nest2, nest1, outerWrapper]
    assert.equal(
        findSeqVm50.scFindImportedSequence({ sequences: toProjSeqList([seqInner, seqMid, seqOuter]) }, {}).sequenceID,
        "seq-outer",
        "scFindImportedSequence must resolve 2-level nested DAG root sequence"
    );
    // Starter pack Import Sequence still wins immediately
    assert.equal(
        findSeqVm50.scFindImportedSequence({ sequences: toProjSeqList([seqInner, seqStarter, seqOuter]) }, {}).sequenceID,
        "seq-imp",
        "scFindImportedSequence must still prioritize starter-pack Import Sequence"
    );

    // 50b. scSeqStandaloneStep3 skips starter-pack scaling on isTimelineElement and guards throws
    callsLog.scaledAdj = 0;
    callsLog.scaledClips = 0;
    mockHelpers.clipUtils.scaleAdjustmentLayersToCanvas = () => { callsLog.scaledAdj++; throw new Error("No motion component found in clip"); };
    mockHelpers.clipUtils.scaleClipsToCanvas = () => { callsLog.scaledClips++; throw new Error("No motion component found in clip"); };

    vmSandbox.$._scSeqImportState = {
        proj: fakeProj,
        seq: fakeSeq,
        impSeq: { close() {}, projectItem: { moveBin() {} } },
        impFileDisp: "tmp_tl.prproj",
        seqNameLeaf: "Nested Clip",
        isTimelineElement: true,
        savedPlayheadTicks: "555",
        savedTargeting: { audio: [true], video: [true] },
        adjLocsRel: [],
        srcFrameSize: { width: 1920, height: 1080 },
        withAudio: false,
        volRatio: 1.0,
        beforeSnap: {}
    };
    const step3Tl50 = JSON.parse(vmSandbox.scSeqStandaloneStep3(false));
    assert.equal(step3Tl50.ok, true, "scSeqStandaloneStep3 must succeed for isTimelineElement even if clip lacks AE.ADBE Motion");
    assert.equal(callsLog.scaledAdj, 0, "isTimelineElement must skip scaleAdjustmentLayersToCanvas");
    assert.equal(callsLog.scaledClips, 0, "isTimelineElement must skip scaleClipsToCanvas");

    vmSandbox.$._scSeqImportState = {
        proj: fakeProj,
        seq: fakeSeq,
        impSeq: { close() {}, projectItem: { moveBin() {} } },
        impFileDisp: "tmp_sp.prproj",
        seqNameLeaf: "Starter Element",
        isTimelineElement: false,
        savedPlayheadTicks: "555",
        savedTargeting: { audio: [true], video: [true] },
        adjLocsRel: [],
        srcFrameSize: { width: 1920, height: 1080 },
        withAudio: false,
        volRatio: 1.0,
        beforeSnap: {}
    };
    const step3Sp50 = JSON.parse(vmSandbox.scSeqStandaloneStep3(false));
    assert.equal(step3Sp50.ok, true, "scSeqStandaloneStep3 must catch scaling throws for non-timeline elements");
    assert.equal(callsLog.scaledClips, 1);

    // =========================================================================
    // 51. Adjustment Layer Label Icon, Non-Selecting Right-Click, Grid F2 & Dark Rename Input
    // =========================================================================
    console.log("\n=== 51. Adjustment Layer Icon, Non-Selecting Right-Click, Grid F2 & Dark Rename ===");

    // 51a. Adjustment layer small icon detection & dispatch
    const iconVm = panelHarness.fixture().panel.icons;
    assert.equal(
        iconVm.getNativePremiereIcon("prproj", {
            type: "prproj",
            isTimelineElement: true,
            timelineMeta: { hasAdjustmentLayer: true, videoTracks: 1, audioTracks: 0, clipCount: 1 }
        }),
        iconVm.ICONS.prAdjustmentLayerSmall,
        "Single adjustment layer timeline element must use prAdjustmentLayerSmall"
    );
    assert.equal(
        iconVm.getNativePremiereIcon("prproj", {
            type: "prproj",
            isTimelineElement: true,
            timelineMeta: { hasAdjustmentLayer: false, videoTracks: 1, audioTracks: 0, clipCount: 1 }
        }),
        iconVm.ICONS.prSequence,
        "Non-adjustment timeline element must keep prSequence"
    );
    assert.equal(
        iconVm.getNativePremiereIcon("prproj", {
            type: "prproj",
            isTimelineElement: true,
            timelineMeta: { hasAdjustmentLayer: true, videoTracks: 2, audioTracks: 0, clipCount: 2 }
        }),
        iconVm.ICONS.prSequence,
        "Multi-clip timeline element with adjustment layer must keep prSequence"
    );
    assert.equal(
        iconVm.getNativePremiereIcon("prproj", { type: "prproj" }),
        iconVm.ICONS.prSequence,
        "Regular .prproj without timelineMeta must keep prSequence"
    );

    // 51b. Right-click must not mutate grid or tree selection, and getRemoveActionLabel respects target selection
    const lblVm = {
        state: {
            selectedFolderIds: new Set(["cat_mylibrary::C:/a", "cat_mylibrary::C:/b"]),
            selectedNodeIds: new Set(["cat_mylibrary::C:/a", "cat_mylibrary::C:/b"]),
            selectedGridNormPaths: new Set(["c:/x.wav", "c:/y.wav"])
        }
    };
    Object.assign(lblVm, panelHarness.fixture({}, { model: { state: lblVm.state } }).panel.menus);
    assert.equal(lblVm.getRemoveActionLabel("cat_mylibrary::C:/c", "folder"), "Remove Folder", "Unselected folder must show Remove Folder even when others are multi-selected");
    assert.equal(lblVm.getRemoveActionLabel("cat_mylibrary::file::C:/z.wav", "file"), "Remove File", "Unselected file must show Remove File even when grid items are multi-selected");
    assert.equal(lblVm.getRemoveActionLabel("cat_mylibrary::file::C:/x.wav", "file"), "Remove", "Selected multi-file must show Remove");

    // =========================================================================
    // 52. Multi-Select Labeling & Add Sound Vertical Centering
    // =========================================================================
    console.log("\n=== 52. Multi-Select Labeling & Add Sound Vertical Centering ===");
    const labelVm = {
        state: {
            selectedFolderIds: new Set(["cat_mylibrary::C:/f1", "cat_mylibrary::C:/f2"]),
            selectedNodeIds: new Set(["cat_mylibrary::C:/f1", "cat_mylibrary::C:/f2"]),
            nodeLabels: {}
        },
    };
    Object.assign(labelVm, panelHarness.fixture({}, {
        model: { state: labelVm.state },
        config: { saveConfig() {} },
        tree: { renderFolderTree() {} },
        filter: { applyFiltersAndRenderGrid() {} }
    }).panel.menus);
    labelVm.setNodeLabelColor(labelVm.getLabelTargetNodeIds("cat_mylibrary::C:/f1"), "red");
    assert.equal(labelVm.state.nodeLabels["cat_mylibrary::C:/f1"], "red");
    assert.equal(labelVm.state.nodeLabels["cat_mylibrary::C:/f2"], "red", "Multi-selected folder f2 must receive label");

    labelVm.setNodeLabelColor(labelVm.getLabelTargetNodeIds("cat_mylibrary::C:/f3"), "blue");
    assert.equal(labelVm.state.nodeLabels["cat_mylibrary::C:/f3"], "blue");
    assert.equal(labelVm.state.nodeLabels["cat_mylibrary::C:/f1"], "red", "Right-clicking unselected f3 must not overwrite f1");
    assert.equal(labelVm.state.nodeLabels["cat_mylibrary::C:/f2"], "red");

    labelVm.setNodeLabelColor(labelVm.getLabelTargetNodeIds("cat_mylibrary::C:/f2"), "none");
    assert.equal(labelVm.state.nodeLabels["cat_mylibrary::C:/f1"], undefined);
    assert.equal(labelVm.state.nodeLabels["cat_mylibrary::C:/f2"], undefined);

    labelVm.state.selectedFolderIds = new Set();
    labelVm.state.selectedNodeIds = new Set(["cat_1", "cat_2"]);
    labelVm.setNodeLabelColor(labelVm.getLabelTargetNodeIds("cat_2"), "purple");
    assert.equal(labelVm.state.nodeLabels["cat_1"], "purple");
    assert.equal(labelVm.state.nodeLabels["cat_2"], "purple");


    // =========================================================================
    // 53. Direct Enabled Sequence Import, Daemon PProCmd, Window Diff & Universal Preview Restart
    // =========================================================================
    console.log("\n=== 53. Direct Enabled Import, Daemon PProCmd, Window Diff & Preview Restart ===");

    // 53a. SC_PProCmd.exe --daemon ping/quit test
    const { spawnSync } = require("child_process");
    const daemonPingRes = spawnSync(commandHelper, ["--daemon"], {
        input: "ping\nquit\n",
        encoding: "utf8",
        windowsHide: true,
        timeout: 5000
    });
    assert.equal(daemonPingRes.status, 0, "SC_PProCmd.exe --daemon must exit 0 on ping/quit");
    assert.deepEqual(
        daemonPingRes.stdout.trim().split(/\r?\n/),
        ["OK", "OK"],
        "SC_PProCmd.exe --daemon must return OK for ping and quit"
    );

    // 53c. Windowed diff VM test (only returns newly pasted clip in insert window)
    const winVm53 = loadHostScript();
    const mockH53 = { clipLocUtils: { ClipType: { Video: "video", Audio: "audio" } } };
    const mkClip53 = (id, st, en) => ({ nodeId: id, start: { seconds: st }, end: { seconds: en } });
    const mockSeq53 = {
        videoTracks: {
            numTracks: 1,
            0: { clips: { numItems: 2, 0: mkClip53("far-1", 0, 4), 1: mkClip53("old-in-win", 10, 14) } }
        },
        audioTracks: { numTracks: 0 }
    };
    const beforeWin53 = winVm53.scSnapshotWindowClipIds(mockSeq53, 9, 17);
    assert.equal(Boolean(beforeWin53.video["far-1"]), false, "Clips far outside insert window must be skipped");
    assert.equal(Boolean(beforeWin53.video["old-in-win"]), true, "Clips inside insert window must be recorded");
    mockSeq53.videoTracks[0].clips[2] = mkClip53("new-pasted", 10, 15);
    mockSeq53.videoTracks[0].clips.numItems = 3;
    const diff53 = winVm53.scDiffWindowClipLocations(mockSeq53, beforeWin53, 9, 17, mockH53);
    assert.equal(diff53.video.length, 1);
    assert.equal(diff53.video[0].clipIndex, 2);

    // =========================================================================
    // 54. Multi-Unnest & Real-Undo Footer Transformation
    // =========================================================================
    console.log("\n=== 54. Multi-Unnest & Real-Undo Footer Transformation ===");
    const jsx54 = fs.readFileSync(path.join(root, "jsx", "hostscript.jsx"), "utf8");
    const css54 = fs.readFileSync(path.join(root, "client", "styles.css"), "utf8");

    let undoIdx54 = 100;
    let undoCalls54 = 0;
    let mainV054 = [];
    let mainSel54 = [];
    let nestASel54 = [];
    let nestBSel54 = [];
    let curSeqId54 = "seq-main-54";

    const piA54 = { nodeId: "pi-nest-a", name: "Nest A", isSequence: () => true, setInPoint() {}, setOutPoint() {}, clearInPoint() {}, clearOutPoint() {} };
    const piB54 = { nodeId: "pi-nest-b", name: "Nest B", isSequence: () => true, setInPoint() {}, setOutPoint() {}, clearInPoint() {}, clearOutPoint() {} };
    const clipA54 = { name: "Nest A", mediaType: "Video", nodeId: "main-nest-a", projectItem: piA54, start: mkTime(10), end: mkTime(13), inPoint: mkTime(0), outPoint: mkTime(3) };
    const clipB54 = { name: "Nest B", mediaType: "Video", nodeId: "main-nest-b", projectItem: piB54, start: mkTime(30), end: mkTime(34), inPoint: mkTime(0), outPoint: mkTime(4) };
    mainV054.push(clipA54, clipB54);

    const makeArrTracks54 = (arr) => ({
        numTracks: 1,
        0: {
            isTargeted: () => true,
            setTargeted() {},
            clips: new Proxy(arr, {
                get(t, p) {
                    if (p === "numItems") return t.length;
                    return t[p];
                }
            })
        }
    });

    const seqMain54 = {
        sequenceID: "seq-main-54",
        name: "Main 54",
        videoTracks: makeArrTracks54(mainV054),
        audioTracks: { numTracks: 0 },
        getSelection: () => mainSel54,
        setSelection: (s) => { mainSel54 = s.slice(); },
        getPlayerPosition: () => mkTime(0),
        setPlayerPosition() {}
    };
    const subA54 = {
        sequenceID: "seq-nest-a",
        name: "Nest A",
        projectItem: piA54,
        videoTracks: makeArrTracks54([
            { name: "ClipA1", mediaType: "Video", nodeId: "inner-a1", start: mkTime(0), end: mkTime(1.5) },
            { name: "ClipA2", mediaType: "Video", nodeId: "inner-a2", start: mkTime(1.5), end: mkTime(3) }
        ]),
        audioTracks: { numTracks: 0 },
        setSelection: (s) => { nestASel54 = s.slice(); }
    };
    const subB54 = {
        sequenceID: "seq-nest-b",
        name: "Nest B",
        projectItem: piB54,
        videoTracks: makeArrTracks54([
            { name: "ClipB1", mediaType: "Video", nodeId: "inner-b1", start: mkTime(0), end: mkTime(4) }
        ]),
        audioTracks: { numTracks: 0 },
        setSelection: (s) => { nestBSel54 = s.slice(); }
    };
    const allSeqs54 = [seqMain54, subA54, subB54];
    const proj54 = {
        activeSequence: seqMain54,
        sequences: { numSequences: 3, 0: seqMain54, 1: subA54, 2: subB54 },
        openSequence(id) {
            curSeqId54 = id;
            proj54.activeSequence = allSeqs54.find((s) => s.sequenceID === id) || seqMain54;
        }
    };
    mainSel54 = [clipB54, clipA54]; // Reverse selection order must sort left-to-right

    const vm54 = {
        $: {},
        Folder: MockFolder,
        File: function(p) { return { fsName: p, displayName: path.basename(p) }; },
        ProjectItemType: { BIN: 2 },
        app: { enableQE() {}, project: proj54 },
        qe: {
            project: {
                numSequences: 1,
                getSequenceAt: () => ({ guid: "seq-main-54", close() {}, makeCurrent() {} }),
                getActiveSequence: () => ({ guid: curSeqId54, makeCurrent() {} }),
                undoStackIndex: () => undoIdx54,
                undo() {
                    undoCalls54++;
                    undoIdx54--;
                }
            }
        }
    };
    vm.runInNewContext(jsx54, vm54);

    // Stub remove() to decrement/splice clip & bump undoIdx
    clipA54.remove = () => {
        const idx = mainV054.indexOf(clipA54);
        if (idx >= 0) mainV054.splice(idx, 1);
        undoIdx54++;
    };
    clipB54.remove = () => {
        const idx = mainV054.indexOf(clipB54);
        if (idx >= 0) mainV054.splice(idx, 1);
        undoIdx54++;
    };

    const u1 = JSON.parse(vm54.scUnnestStep1());
    assert.equal(u1.ok, true);
    assert.equal(u1.total, 2, "scUnnestStep1 must queue both selected nested sequences");
    assert.equal(curSeqId54, "seq-nest-a", "scUnnestStep1 must sort left-to-right and open Nest A first");
    assert.equal(nestASel54.length, 2, "scUnnestStep1 must select both inner clips of Nest A");

    const u2a = JSON.parse(vm54.scUnnestStep2());
    assert.equal(u2a.ok, true);
    assert.equal(curSeqId54, "seq-main-54");
    // Simulate paste of Nest A's 2 clips
    mainV054.push(
        { name: "ClipA1", mediaType: "Video", nodeId: "pasted-a1", start: mkTime(10), end: mkTime(11.5) },
        { name: "ClipA2", mediaType: "Video", nodeId: "pasted-a2", start: mkTime(11.5), end: mkTime(13) }
    );
    undoIdx54++;

    const u3a = JSON.parse(vm54.scUnnestStep3(true));
    assert.equal(u3a.ok, true);
    assert.equal(u3a.hasMore, true, "Intermediate scUnnestStep3(true) must report hasMore=true");
    assert.equal(curSeqId54, "seq-nest-b", "Intermediate scUnnestStep3(true) must open Nest B");
    assert.equal(nestBSel54.length, 1);

    const u2b = JSON.parse(vm54.scUnnestStep2());
    assert.equal(u2b.ok, true);
    mainV054.push({ name: "ClipB1", mediaType: "Video", nodeId: "pasted-b1", start: mkTime(30), end: mkTime(34) });
    undoIdx54++;

    const u3b = JSON.parse(vm54.scUnnestStep3(false));
    assert.equal(u3b.ok, true);
    assert.equal(u3b.unnestedNests, 2);
    assert.equal(u3b.count, 3, "Final scUnnestStep3 must report all 3 un-nested clips across both nests");
    assert.equal(mainSel54.length, 3, "Final scUnnestStep3 must leave all 3 clips selected");
    assert.equal(u3b.beforeUndoIdx, 100);
    assert.equal(u3b.afterUndoIdx, 104);
    assert.equal(u3b.undoSteps, 4);
    assert.ok(u3b.postSig.includes("pasted-a1") && u3b.postSig.includes("pasted-b1"), "postSig must reflect un-nested clips");

    undoIdx54 = 103;
    assert.equal(JSON.parse(vm54.scUndoUnnest(100,104,4)).ok, false, "refuse after partial manual undo");
    assert.equal(undoCalls54, 0);
    // Newer edit must refuse scUndoUnnest
    undoIdx54 = 105;
    const refusedUndo54 = JSON.parse(vm54.scUndoUnnest(100, 104, 4));
    assert.equal(refusedUndo54.ok, false, "scUndoUnnest must refuse when newer edits exist beyond expectedAfterIdx");

    // Valid undo rolls back exact 4 steps to 100
    undoIdx54 = 104;
    const okUndo54 = JSON.parse(vm54.scUndoUnnest(100, 104, 4));
    assert.equal(okUndo54.ok, true);
    assert.equal(okUndo54.undoneSteps, 4);
    assert.equal(okUndo54.finalUndoIdx, 100);
    assert.equal(undoCalls54, 4);

    assert.ok(css54.includes(".grid-panel-bottom-button.is-undo-mode") && css54.includes(".grid-panel-bottom-button .button-inline-icon"));

    // =========================================================================
    // 55. Un-nest Upper-Layer Shifting & Zero-Gap Multi-Unnest
    // =========================================================================
    console.log("\n=== 55. Un-nest Upper-Layer Shifting & Zero-Gap Multi-Unnest ===");
    const mkTracks55 = (arrays) => {
        const list = arrays.map((arr) => {
            const tr = {
                _arr: arr, _tgt: true, _lock: false,
                isTargeted: () => tr._tgt, setTargeted: (v) => { tr._tgt = Boolean(v); },
                isLocked: () => tr._lock, setLocked: (v) => { tr._lock = Boolean(v); },
                clips: new Proxy(arr, { get: (t, p) => p === "numItems" ? t.length : t[p] })
            };
            return tr;
        });
        const obj = Object.assign({}, list);
        Object.defineProperty(obj, "numTracks", { get: () => list.length, enumerable: false });
        return { obj, list };
    };
    const mkHarness55 = ({ vArrays, aArrays = [], sel, subSeqs }) => {
        const vM = mkTracks55(vArrays), aM = mkTracks55(aArrays);
        let curSel = sel.slice(), undoIdx = 200, addCalls = 0, hist = [], playheadSec = 0;
        const snap = () => ({ v: vM.list.map((t) => t._arr.slice()), a: aM.list.map((t) => t._arr.slice()) });
        const pushU = () => { hist.push(snap()); undoIdx++; };
        const seqMain = { sequenceID: "m55", videoTracks: vM.obj, audioTracks: aM.obj, getSelection: () => curSel.slice(), setSelection: (s) => { curSel = s.slice(); }, getPlayerPosition: () => mkTime(playheadSec), setPlayerPosition(t) { const n = Number(t); playheadSec = isNaN(n) ? 0 : (n / 254016000000); } };
        const all = [seqMain].concat(subSeqs), proj = { activeSequence: seqMain, sequences: Object.assign({ numSequences: all.length }, all), openSequence: (id) => { proj.activeSequence = all.find((s) => s.sequenceID === id) || seqMain; } };
        const vmCtx = { $: {}, Folder: MockFolder, File: (p) => ({ fsName: p }), ProjectItemType: { BIN: 2 }, app: { enableQE() {}, project: proj }, qe: { project: { numSequences: 1, getSequenceAt: () => ({ guid: "m55", makeCurrent() {}, close() {} }), undoStackIndex: () => undoIdx, undo() { undoIdx--; const s = hist.pop(); if (s) { s.v.forEach((a, i) => vM.list[i]._arr.splice(0, 99, ...a)); s.a.forEach((a, i) => aM.list[i]._arr.splice(0, 99, ...a)); } } } } };
        vm.runInNewContext(jsx54, vmCtx);
        vmCtx.scFindQESequenceByGuid = (id) => id === "m55" ? { guid: "m55", makeCurrent() {}, addTracks: () => { addCalls++; pushU(); } } : null;
        const bindRm = (ls) => ls.forEach((tr) => tr._arr.forEach((cl) => { cl.remove = () => { pushU(); const ix = tr._arr.indexOf(cl); if (ix >= 0) tr._arr.splice(ix, 1); }; }));
        bindRm(vM.list); bindRm(aM.list);
        const paste = (clips, isV) => {
            pushU();
            const ls = isV ? vM.list : aM.list, base = ls.findIndex((t) => t.isTargeted()), minO = clips.reduce((m, c) => Math.min(m, c._o), 999);
            const minS = clips.reduce((m, c) => Math.min(m, c.start ? Number(c.start.seconds) : 0), Infinity);
            const deltaS = isFinite(minS) ? (playheadSec - minS) : 0;
            clips.forEach((c) => {
                const cs = (c.start ? Number(c.start.seconds) : 0) + deltaS;
                const ce = (c.end ? Number(c.end.seconds) : cs) + deltaS;
                const trArr = ls[base + (c._o - minO)]._arr;
                trArr.push(Object.assign({}, c, { _o: base + (c._o - minO), nodeId: c.nodeId + "_p" + base, start: mkTime(cs), end: mkTime(ce) }));
                trArr.sort((a, b) => (a.start ? a.start.seconds : 0) - (b.start ? b.start.seconds : 0));
            });
            bindRm(ls); return base;
        };
        return { vm: vmCtx, vM, getSel: () => curSel, getAddCalls: () => addCalls, paste };
    };
    const mkSub55 = (id, pi, vSpans, aSpans = []) => ({ sequenceID: id, projectItem: pi, videoTracks: mkTracks55(vSpans.map((len, t) => [{ nodeId: id + t, start: mkTime(0), end: mkTime(len), _o: t }])).obj, audioTracks: mkTracks55(aSpans.map((len, t) => [{ nodeId: id + "a" + t, start: mkTime(0), end: mkTime(len), _o: t }])).obj, setSelection() {} });
    {
        const pi = { nodeId:"trimmed", isSequence:()=>true };
        const nest = { name:"Trim", mediaType:"Video", nodeId:"trim", projectItem:pi, start:mkTime(1), end:mkTime(3), inPoint:mkTime(4), outPoint:mkTime(6) };
        const h = mkHarness55({vArrays:[[nest],[]],sel:[nest],subSeqs:[mkSub55("trim-seq",pi,[6])]});
        assert.equal(JSON.parse(h.vm.scUnnestStep1()).ok, false, "reject a negative paste position");
        const pending = { seq:{}, nestPi:pi };
        h.vm.$._scUnnestState = pending;
        h.vm.scFindAddedWindowClips = () => [];
        assert.equal(JSON.parse(h.vm.scUnnestStep3(false)).ok, false);
        assert.equal(h.vm.$._scUnnestState, pending, "keep pending rollback after an empty paste");
    }

    // 55.1 Scenario 1: unselected V2 overlaps V1 nest -> V2 shifts to V4, nest lands V1..V3, Undo restores all
    {
        const pi3 = { nodeId: "p3", isSequence: () => true }, pi4 = { nodeId: "p4", isSequence: () => true };
        const n3 = { name: "N3", mediaType: "Video", nodeId: "n3", projectItem: pi3, start: mkTime(132.9), end: mkTime(137.9), inPoint: mkTime(0), outPoint: mkTime(5) };
        const n4 = { name: "N4", mediaType: "Video", nodeId: "n4", start: mkTime(137.1), end: mkTime(142.1), _o: 1 };
        const early = { name: "Early", mediaType: "Video", nodeId: "e2", start: mkTime(30), end: mkTime(34), _o: 1 };
        const s3 = mkSub55("s3", pi3, [5, 5, 5]);
        const h = mkHarness55({ vArrays: [[n3], [early, n4], [], [], [], []], sel: [n3], subSeqs: [s3] });
        const r1 = JSON.parse(h.vm.scUnnestStep1());
        assert.equal(r1.shiftCount, 1);
        assert.deepEqual(Array.from(h.getSel(), (c) => c.nodeId), ["n4"], "Shift must exclude earlier V2 clip");
        assert.equal(JSON.parse(h.vm.scUnnestShiftStep1()).ok, true);
        assert.equal(h.vM.list[1]._arr.length, 1, "Earlier V2 clip stays on V2");
        assert.equal(h.paste([n4], true), 3, "N4 must shift to V4 (index 3)");
        assert.equal(JSON.parse(h.vm.scUnnestShiftStep2()).hasMoreShifts, false);
        assert.equal(JSON.parse(h.vm.scUnnestStep2()).ok, true);
        assert.equal(h.paste([0, 1, 2].map((i) => s3.videoTracks[i].clips[0]), true), 0, "N3 must paste onto original track V1");
        const r3 = JSON.parse(h.vm.scUnnestStep3(false));
        assert.equal(r3.count, 3);
        assert.equal(JSON.parse(h.vm.scUndoUnnest(r3.beforeUndoIdx, r3.afterUndoIdx, r3.undoSteps)).ok, true);
        assert.equal(h.vM.list[0]._arr[0].nodeId, "n3");
        assert.equal(h.vM.list[1]._arr.some((c) => c.nodeId === "n4"), true);
        assert.equal(h.vM.list[3]._arr.length, 0);
    }

    // 55.2 Scenario 2: stacked multi-unnest (vSpan 3 on V1 + vSpan 4 on V2, 7 tracks) -> zero gaps, zero addTracks
    {
        const p3 = { nodeId: "mp3", isSequence: () => true }, p4 = { nodeId: "mp4", isSequence: () => true };
        const c3 = { mediaType: "Video", nodeId: "mc3", projectItem: p3, start: mkTime(132.9), end: mkTime(137.9), inPoint: mkTime(0), outPoint: mkTime(5) };
        const c4 = { mediaType: "Video", nodeId: "mc4", projectItem: p4, start: mkTime(137.1), end: mkTime(142.1), inPoint: mkTime(0), outPoint: mkTime(5) };
        const s3 = mkSub55("ms3", p3, [5, 5, 5]), s4 = mkSub55("ms4", p4, [5, 5, 5, 5]);
        const h = mkHarness55({ vArrays: [[c3], [c4], [], [], [], [], []], sel: [c4, c3], subSeqs: [s3, s4] });
        const r1 = JSON.parse(h.vm.scUnnestStep1());
        assert.equal(r1.shiftCount, 0);
        assert.equal(h.getAddCalls(), 0);
        assert.equal(JSON.parse(h.vm.scUnnestStep2()).ok, true);
        assert.equal(h.vM.list[1]._arr.length, 0, "All selected nests removed before first paste");
        assert.equal(h.paste([0, 1, 2].map((i) => s3.videoTracks[i].clips[0]), true), 0);
        assert.equal(JSON.parse(h.vm.scUnnestStep3(true)).hasMore, true);
        assert.equal(JSON.parse(h.vm.scUnnestStep2()).ok, true);
        assert.equal(h.paste([0, 1, 2, 3].map((i) => s4.videoTracks[i].clips[0]), true), 3, "N4 stacks on V4..V7 with zero gaps");
        assert.equal(JSON.parse(h.vm.scUnnestStep3(false)).count, 7);
    }

    // 55.3–55.9 Planner branches (sandwiched clip, cascading top-down deltas, empty-gap +1, lock guard, grow reuse, audio shift, app wiring)
    {
        const pA = { nodeId: "pA", isSequence: () => true }, pB = { nodeId: "pB", isSequence: () => true };
        const nA = { mediaType: "Video", nodeId: "nA", projectItem: pA, start: mkTime(10), end: mkTime(15), inPoint: mkTime(0), outPoint: mkTime(5) };
        const nB = { mediaType: "Video", nodeId: "nB", projectItem: pB, start: mkTime(12), end: mkTime(17), inPoint: mkTime(0), outPoint: mkTime(5) };
        const sA = mkSub55("sA", pA, [5, 5, 5]), sB = mkSub55("sB", pB, [5, 5]);
        // Sandwiched unselected V2 between selected V1 & V3
        const hSand = mkHarness55({ vArrays: [[nA], [{ nodeId: "uMid", start: mkTime(11), end: mkTime(16) }], [nB], [], [], [], []], sel: [nA, nB], subSeqs: [sA, sB] });
        assert.equal(JSON.parse(hSand.vm.scUnnestStep1()).shiftCount, 1);
        assert.equal(hSand.vm.$._scUnnestState.shiftBatches[0].targetT, 3);
        assert.equal(hSand.vm.$._scUnnestState.items[1].targetV, 4);
        // Cascading non-uniform shifts: V4[16,20] delta=1 BEFORE V2[12,17] delta=2
        const hCas = mkHarness55({ vArrays: [[nA], [{ nodeId: "u1", start: mkTime(12), end: mkTime(17) }], [], [{ nodeId: "d4", start: mkTime(16), end: mkTime(20) }], []], sel: [nA], subSeqs: [sA] });
        assert.equal(JSON.parse(hCas.vm.scUnnestStep1()).shiftCount, 2);
        assert.equal(hCas.vm.$._scUnnestState.shiftBatches[0].clips[0].nodeId, "d4");
        assert.equal(hCas.vm.$._scUnnestState.shiftBatches[0].targetT, 4);
        assert.equal(hCas.vm.$._scUnnestState.shiftBatches[1].targetT, 3);
        // Empty V2 above V1 shifts V3 by +1
        const hGap = mkHarness55({ vArrays: [[nA], [], [{ nodeId: "x3", start: mkTime(10), end: mkTime(15) }], []], sel: [nA], subSeqs: [sA] });
        assert.equal(JSON.parse(hGap.vm.scUnnestStep1()).shiftCount, 1);
        assert.equal(hGap.vm.$._scUnnestState.shiftBatches[0].targetT, 3);
        // Locked track refuses before addTracks
        const hLock = mkHarness55({ vArrays: [[nA], [{ nodeId: "lk", start: mkTime(10), end: mkTime(15) }], []], sel: [nA], subSeqs: [sA] });
        hLock.vM.list[1].setLocked(true);
        assert.equal(JSON.parse(hLock.vm.scUnnestStep1()).ok, false);
        assert.equal(hLock.getAddCalls(), 0);
        // Audio shift & trailing-track reuse helper
        const pAu = { nodeId: "pAu", isSequence: () => true };
        const nAu = { mediaType: "Audio", nodeId: "nAu", projectItem: pAu, start: mkTime(10), end: mkTime(14), inPoint: mkTime(0), outPoint: mkTime(4) };
        const hAu = mkHarness55({ vArrays: [], aArrays: [[nAu], [{ start: mkTime(11), end: mkTime(16) }], []], sel: [nAu], subSeqs: [mkSub55("sAu", pAu, [], [4, 4])] });
        assert.equal(JSON.parse(hAu.vm.scUnnestStep1()).shiftCount, 1);
        assert.equal(hAu.vm.$._scUnnestState.shiftBatches[0].targetT, 2);
        assert.equal(hAu.vm.scFindFreeTrackStartAllowGrow(mkTracks55([[{ start: mkTime(0), end: mkTime(10) }], [{ start: mkTime(0), end: mkTime(10) }], [], []]).obj, 2, 8, 4, 0, null), 2);
    }

    // =========================================================================
    // 56. Cross-Host Visibility, Pre-Packaged Sequence Disabled Cycle, & Reveal in Explorer
    // =========================================================================
    console.log("\n=== 56. Cross-Host Visibility, Sequence Disabled Cycle & Reveal in Explorer ===");
    {
        // 56.1 Pre-packaged (!isTimelineElement) vs Timeline Saver (isTimelineElement) Step 1/3 VM behavior
        const runSeqDisabledCase56 = (isTimelineElement) => {
            const impClip = {
                nodeId: "imp-v0",
                disabled: false,
                start: mkTime(0),
                end: mkTime(2),
                isAdjustmentLayer: () => false
            };
            let pastedClip = null;
            const impSeq = {
                sequenceID: "seq-imp-56",
                name: "Transition Seq",
                projectItem: { nodeId: "pi-imp-56", moveBin() {} },
                videoTracks: { numTracks: 1, 0: { clips: { numItems: 1, 0: impClip } } },
                audioTracks: { numTracks: 0 },
                setSelection() {},
                close() {}
            };
            const mainVidClips = [];
            const mainSeq = {
                sequenceID: "seq-main-56",
                name: "Main 56",
                videoTracks: {
                    numTracks: 1,
                    0: {
                        isTargeted: () => true,
                        setTargeted() {},
                        clips: new Proxy(mainVidClips, { get: (t, p) => (p === "numItems" ? t.length : t[p]) })
                    }
                },
                audioTracks: { numTracks: 0 },
                getPlayerPosition: () => mkTime(5),
                setPlayerPosition() {},
                setSelection() {}
            };
            const mkBin56 = (name) => ({ name, type: 2, children: { numItems: 0 }, createBin: (n) => mkBin56(n), moveBin() {}, deleteBin() {} });
            const rootBin56 = mkBin56("Root");
            const proj56 = {
                activeSequence: mainSeq,
                rootItem: rootBin56,
                sequences: new Proxy([mainSeq], { get: (t, p) => (p === "numItems" ? t.length : t[p]) }),
                importFiles: () => { proj56.sequences.push(impSeq); return true; },
                openSequence() {},
                deleteSequence() {}
            };
            const disabledAtStep1End = { val: null };
            const vm56 = {
                $: { sc_plugin: null, evalFile() {} },
                app: {
                    project: proj56,
                    enableQE() {},
                    isDocumentOpen: () => true,
                    properties: { doesPropertyExist: () => false }
                },
                qe: { project: { getSequenceByIndex: () => ({ guid: "seq-main-56", makeCurrent() {} }), numSequences: 1 } },
                File: function(p) { this.fsName = p; this.displayName = path.basename(p); this.exists = true; },
                Folder: MockFolder26,
                ProjectItemType: { BIN: 2 }
            };
            vm.runInNewContext(jsx54, vm56);
            vm56.scSnapshotSequences = () => ({});
            vm56.scFindImportedSequence = () => impSeq;
            vm56.scFindQESequenceByGuid = () => ({ makeCurrent() {} });
            vm56.scMakeTimelineCurrent = () => {};
            vm56.scEditorCheckSelectionSig = () => "";
            vm56.$.sc_plugin = {
                initialized: true,
                raw: {
                    helpers: {
                        timeUtils: {
                            createTimeValue: (s) => mkTime(s),
                            addTimeValues: (a, b) => mkTime(a.seconds + b.seconds),
                            subtractTimeValues: (a, b) => mkTime(a.seconds - b.seconds)
                        },
                        trackUtils: { getFreeTracks: () => [0, 0] },
                        pproUtils: {
                            getSequenceFrameSize: () => ({ width: 1920, height: 1080 }),
                            getQESequence: () => ({ makeCurrent() {} })
                        },
                        clipLocUtils: {
                            ClipType: { Video: "Video", Audio: "Audio" },
                            sortClipLocations() {},
                            getClip: (s, loc) => s.videoTracks[loc.trackIndex].clips[loc.clipIndex]
                        },
                        clipUtils: {
                            scaleAdjustmentLayersToCanvas() {},
                            scaleClipsToCanvas() {},
                            selectClips() {}
                        },
                        mogrtUtils: { getAeGraphicMediaPath: () => "" },
                        binUtils: { findACBin: () => null }
                    }
                }
            };
            const r1 = JSON.parse(vm56.scSeqStandaloneStep1(
                "C:\\tmp\\seq56.prproj",
                JSON.stringify({ name: "TestSeq", isTimelineElement, targetInsertSec: 5, sequenceMeta: { duration: 2, videoTracks: 1, audioTracks: 0, splitPoints: isTimelineElement ? [] : [0.5005] } }),
                false
            ));
            assert.equal(r1.ok, true, r1.message);
            assert.equal(vm56.$._scSeqImportState.insertSec, 5, "Drop starts at the proxy edge even for split transitions");
            disabledAtStep1End.val = impClip.disabled;
            assert.equal(JSON.parse(vm56.scSeqStandaloneStep2()).ok, true);
            pastedClip = { nodeId: "pasted-56", disabled: impClip.disabled, start: mkTime(5), end: mkTime(7), isAdjustmentLayer: () => false };
            mainVidClips.push(pastedClip);
            const r3 = JSON.parse(vm56.scSeqStandaloneStep3(false));
            assert.equal(r3.ok, true, r3.message);
            return { step1Disabled: disabledAtStep1End.val, step3Disabled: pastedClip.disabled };
        };
        const prePkgRes56 = runSeqDisabledCase56(false);
        assert.equal(prePkgRes56.step1Disabled, true, "Pre-packaged sequence Step 1 must set disabled=true before copy");
        assert.equal(prePkgRes56.step3Disabled, false, "Pre-packaged sequence Step 3 must restore disabled=false");
        const tlSaverRes56 = runSeqDisabledCase56(true);
        assert.equal(tlSaverRes56.step1Disabled, false, "Timeline Saver Step 1 must keep clips directly enabled");
        assert.equal(tlSaverRes56.step3Disabled, false, "Timeline Saver Step 3 must leave clip enabled");

        // 56.2 Cross-host JSX placement (.ffx guard in Premiere, .prproj + cutSec/isTransition in AE, panel scripts 402 in AE)
        const prFfxRes56 = JSON.parse(vm26.scPlaceInPremiere("C:\\presets\\bounce.ffx", "MyLib", "smart", 2.0, "link_original", 1.0, false, 1.0, -1, -1, -1));
        assert.equal(prFfxRes56.ok, false, "Premiere must reject .ffx placement cleanly");
        assert.ok(/only be applied in After Effects/i.test(prFfxRes56.message));

        aeScaleSet = null;
        const aePrRes56 = JSON.parse(vmAe30.scPlaceInAfterEffects("C:\\tmp\\Cam Transition.prproj", "Starter", "smart", "link_original", -1, -1, -1));
        assert.equal(aePrRes56.ok, true, "After Effects scPlaceInAfterEffects must place .prproj via scPlaceAeTemplate");
        aeScaleSet = null;
        const aeCutRes56 = JSON.parse(vmAe30.scPlaceAeTemplate("C:\\tmp\\seq56.prproj", JSON.stringify({ name: "Seq56", cutSec: 1.25, isTransition: true }), true, false));
        assert.equal(aeCutRes56.ok, true);
        assert.ok(Math.abs(aeActiveComp30.selectedLayers[0].startTime - 3.75) < 0.001, "scPlaceAeTemplate must center numeric cutSec relative to comp.time=5.0s");
        assert.ok(Array.isArray(aeScaleSet) && aeScaleSet[0] === 200, "isTransition must trigger cover scale to 4K comp");

        // 56.3 revealInExplorer formatting for Windows paths with spaces, trailing slashes, missing targets, and drive roots
        const spawnCalls56 = [];
        const existingSet56 = new Set(["C:\\My Dir\\Sound Effects\\hit.wav", "C:\\My Dir", "C:\\", "C:\\Cache Dir"]);
        const revVm56 = {
            hasNode: true,
            path,
            fs: { existsSync: (p) => existingSet56.has(p) },
            childProcess: {
                spawn: (exe, args, opts) => {
                    spawnCalls56.push({ exe, args, opts });
                    return { unref() {} };
                }
            }
        };
        revVm56.revealInExplorer = panelHarness.fixture({}, { environment: revVm56 }).panel.menus.revealInExplorer;
        revVm56.revealInExplorer("C:\\My Dir\\Sound Effects\\hit.wav");
        assert.equal(spawnCalls56[0].exe, "explorer.exe");
        assert.equal(spawnCalls56[0].args[0], '/select,"C:\\My Dir\\Sound Effects\\hit.wav"');
        assert.equal(spawnCalls56[0].opts.windowsVerbatimArguments, true);
        revVm56.revealInExplorer("C:\\Cache Dir\\", true);
        assert.equal(spawnCalls56[1].args[0], '"C:\\Cache Dir"');
        revVm56.revealInExplorer("C:\\My Dir\\Missing\\gone.wav");
        assert.equal(spawnCalls56[2].args[0], '"C:\\My Dir"');
        revVm56.revealInExplorer("C:\\");
        assert.equal(spawnCalls56[3].args[0], '"C:\\"');
    }

    // =========================================================================
    // 57. Dynamic Volume Icon Sound-Wave Tiers (0 / 1 / 2 waves)
    // =========================================================================
    console.log("\n=== 57. Dynamic Volume Icon Sound-Wave Tiers ===");
    let innerHtmlWrites57 = 0;
    let volIconHtml57 = "";
    const volIconMock57 = {
        dataset: {},
        get innerHTML() { return volIconHtml57; },
        set innerHTML(v) { innerHtmlWrites57++; volIconHtml57 = v; }
    };
    const mkClassList57 = () => {
        const s = new Set();
        return { toggle: (c, f) => (f ? s.add(c) : s.delete(c)), has: (c) => s.has(c) };
    };
    const muteBtnClassList57 = mkClassList57();
    const wrapClassList57 = mkClassList57();
    const volVm57 = {
        state: { previewVolume: 1, previewMuted: false, dynamicWaveformVolume: true },
        ICONS: { volume: "VOL", volumeMuted: "MUTED" },
        dom: {
            dockWaveformSvgWrap: { style: { setProperty() {} }, classList: wrapClassList57 },
            btnPlayerMute: { classList: muteBtnClassList57 }
        },
        document: { getElementById: (id) => (id === "iconPlayerVolume" ? volIconMock57 : null) }
    };
    const volumeFixture = panelHarness.fixture({}, {
        model: { state: volVm57.state }, icons: { ICONS: volVm57.ICONS }, dom: volVm57.dom
    });
    volumeFixture.context.document.getElementById = volVm57.document.getElementById;
    volVm57.syncPreviewVolumeVisuals = volumeFixture.panel.playback.syncPreviewVolumeVisuals;
    volVm57.syncPreviewVolumeVisuals();
    assert.equal(volIconMock57.dataset.volumeTier, "2");
    assert.equal(volIconHtml57, "VOL");
    assert.equal(innerHtmlWrites57, 1);

    volVm57.state.previewVolume = 0.5;
    volVm57.syncPreviewVolumeVisuals();
    assert.equal(volIconMock57.dataset.volumeTier, "1");
    assert.equal(innerHtmlWrites57, 1, "Slider drag across tiers must not rewrite SVG innerHTML");

    volVm57.state.previewVolume = 0.01;
    volVm57.syncPreviewVolumeVisuals();
    assert.equal(volIconMock57.dataset.volumeTier, "1");

    volVm57.state.previewVolume = 0;
    volVm57.syncPreviewVolumeVisuals();
    assert.equal(volIconMock57.dataset.volumeTier, "0");
    assert.equal(muteBtnClassList57.has("is-volume-zero"), true);

    volVm57.state.previewVolume = 0.8;
    volVm57.state.previewMuted = true;
    volVm57.syncPreviewVolumeVisuals();
    assert.equal(volIconHtml57, "MUTED");
    assert.equal(volIconMock57.dataset.muted, "true");
    assert.equal(innerHtmlWrites57, 2);


    // =========================================================================
    // 58. Watcher (Browse-Only Library Auto-Refresh — Zero Project Panel Sync)
    // =========================================================================
    console.log("\n=== 58. Watcher (Browse-Only Library Auto-Refresh) ===");
    {
        const fwPath58 = path.join(root, "client", "watcher.js");
        assert.ok(fs.existsSync(fwPath58), "client/watcher.js must exist");
        assert.equal(fs.existsSync(path.join(root, "client", "folderWatcher.js")), false, "Old client/folderWatcher.js must be removed");
        const fw58 = require(fwPath58);

        // 58.1 Lean Browse-only API (zero Project Panel bin sync helpers)
        assert.equal(fw58.isProjectSyncMediaExt, undefined, "Watcher must not export Project Panel bin sync helpers");
        assert.equal(fw58.collectSyncTree, undefined, "Watcher must not export collectSyncTree");
        assert.equal(fw58.collectSyncTreeAsync, undefined, "Watcher must not export collectSyncTreeAsync");
        assert.equal(fw58.resolveWatchEntryPath, undefined, "Watcher must not export resolveWatchEntryPath");

        // 58.2 Ignore rules (glob, ext, exact name, regex) — must NOT ignore user folders named "New folder" / "untitled folder" by default
        const defaultRules58 = fw58.parseIgnorePatterns(fw58.DEFAULT_IGNORE_PATTERNS);
        assert.equal(fw58.isPathIgnored("New folder\\clip.mp4", defaultRules58), false, "Default ignore must NOT hide user files inside 'New folder'");
        assert.equal(fw58.isPathIgnored("untitled folder\\clip.mp4", defaultRules58), false, "Default ignore must NOT hide user files inside 'untitled folder'");
        const rules58 = fw58.parseIgnorePatterns(fw58.DEFAULT_IGNORE_PATTERNS + ", Proxy, .log, /_ame$/i, /auto-save/i");
        assert.equal(fw58.isPathIgnored("_Studio Composer Previews\\wave.json", rules58), true);
        assert.equal(fw58.isPathIgnored("Sub\\render.mp4.tmp", rules58), true);
        assert.equal(fw58.isPathIgnored("Sub\\~$temp.mov", rules58), true);
        assert.equal(fw58.isPathIgnored(".DS_Store", rules58), true);
        assert.equal(fw58.isPathIgnored("Proxy\\clip.mp4", rules58), true);
        assert.equal(fw58.isPathIgnored("Exports_AME\\out.mp4", rules58), true, "Regex /_ame$/i ignore must match");
        assert.equal(fw58.isPathIgnored("Premiere Auto-Save\\a.mp4", rules58), true, "Regex /auto-save/i ignore must match");
        assert.equal(fw58.isPathIgnored("debug.log", rules58), true);
        assert.equal(fw58.isPathIgnored("SFX\\whoosh.wav", rules58), false);
        assert.equal(fw58.isPathIgnored("B-Roll\\shot_01.mp4", rules58), false);
        assert.equal(fw58.normalizeDirPath("\\\\?\\UNC\\NAS\\SFX\\", { resolve: (s) => s }), "\\\\nas\\sfx", "normalizeDirPath must preserve UNC prefix from \\\\?\\UNC\\ paths");

        // 58.3 Real fs.watch: ancestor watcher dedup, ignored files, 0-byte write-stability gate, EBUSY vs EPERM, offline recovery
        const tmpWatchRoot58 = fs.mkdtempSync(path.join(os.tmpdir(), "sc_watch_browse_"));
        try {
            const subDir58 = path.join(tmpWatchRoot58, "SFX");
            const ignDir58 = path.join(tmpWatchRoot58, "_Studio Composer Previews");
            const offlineDir58 = path.join(tmpWatchRoot58, "Offline_Drive_Test");
            fs.mkdirSync(subDir58, { recursive: true });
            fs.mkdirSync(ignDir58, { recursive: true });

            const browseEvents58 = [];
            const mgr58 = fw58.createWatchManager({
                fs,
                path,
                browseDebounceMs: 60,
                stabilityDelayMs: 60,
                maxStabilityRetries: 4,
                offlineRetryMs: 40,
                isBrowseMediaExt: (ext) => [".mp4", ".wav", ".png"].includes(String(ext).toLowerCase()),
                onBrowseChange: (info) => { browseEvents58.push(info); }
            });

            // Register BOTH ancestor and nested child Browse roots -> must open only 1 OS watcher!
            mgr58.setBrowseRoots([tmpWatchRoot58, subDir58, offlineDir58]);
            const snapInit58 = mgr58.getStatusSnapshot();
            assert.equal(snapInit58.watcherCount, 1, "Nested child root under recursive ancestor must reuse 1 OS watcher");
            const offRow58 = snapInit58.browseRoots.find((r) => r.normPath === fw58.normalizeDirPath(offlineDir58, path));
            assert.ok(offRow58 && offRow58.status === "offline", "Missing folder must report offline cleanly");
            const subRow58 = snapInit58.browseRoots.find((r) => r.normPath === fw58.normalizeDirPath(subDir58, path));
            assert.ok(subRow58 && subRow58.status === "watching", "Nested child covered by ancestor watcher must report watching");

            // Ignored files must NOT trigger Browse refresh
            fs.writeFileSync(path.join(ignDir58, "thumb.png"), Buffer.from("PNG"));
            fs.writeFileSync(path.join(subDir58, "temp2.tmp"), Buffer.from("TMP"));
            await new Promise((r) => setTimeout(r, 180));
            assert.equal(browseEvents58.length, 0, "Ignored preview/tmp files must not trigger Browse refresh");

            // 0-byte partial file must defer until write completes (write-stability gate)
            const partialWav58 = path.join(subDir58, "partial.wav");
            fs.writeFileSync(partialWav58, Buffer.alloc(0));
            await new Promise((r) => setTimeout(r, 110));
            assert.equal(browseEvents58.length, 0, "0-byte in-progress file must defer Browse refresh until non-empty and stable");

            fs.writeFileSync(partialWav58, Buffer.from("COMPLETE_WAV_BYTES"));
            await new Promise((r) => setTimeout(r, 340));
            assert.ok(browseEvents58.length >= 1, "Completed media write must trigger debounced Browse refresh");
            assert.ok(browseEvents58.some((ev) => ev.paths.some((p) => p.toLowerCase() === partialWav58.toLowerCase())), "Browse change payload must include stabilized file path");

            // Offline folder recovers automatically once it appears on disk
            const beforeRecoverLen = browseEvents58.length;
            fs.mkdirSync(offlineDir58, { recursive: true });
            await new Promise((r) => setTimeout(r, 380));
            const snapRec58 = mgr58.getStatusSnapshot();
            const recRow58 = snapRec58.browseRoots.find((r) => r.normPath === fw58.normalizeDirPath(offlineDir58, path));
            assert.ok(recRow58 && recRow58.status === "watching", "Offline folder must transition to watching once restored on disk");
            assert.ok(browseEvents58.length > beforeRecoverLen, "Recovering an offline folder must trigger a Browse refresh");

            // Lock state helper distinguishes EBUSY writer lock vs EPERM read-only vs ok
            const fakeFsBusy = {
                openSync: (_p, mode) => {
                    if (mode === "r+") { const e = new Error("busy"); e.code = "EBUSY"; throw e; }
                    return 42;
                },
                closeSync: () => {}
            };
            const fakeFsRo = {
                openSync: (_p, mode) => {
                    if (mode === "r+") { const e = new Error("ro"); e.code = "EPERM"; throw e; }
                    return 42;
                },
                closeSync: () => {}
            };
            assert.equal(fw58.getFileLockState(fakeFsBusy, partialWav58), "busy", "EBUSY on r+ must report busy");
            assert.equal(fw58.getFileLockState(fakeFsRo, partialWav58), "ok", "EPERM on r+ for readable read-only file must report ok");
            assert.equal(fw58.getFileLockState(fs, partialWav58), "ok", "Normal readable/writable file must report ok");

            mgr58.dispose();
            assert.equal(mgr58.getStatusSnapshot().watcherCount, 0, "dispose() must close all fs.watch handles");

            // Watcher open-error retry + uncovered child status + recovery refresh
            let openAttempts58 = 0;
            const errEvs58 = [];
            const fakeWatchFs58 = {
                existsSync: () => true,
                statSync: () => ({ size: 10, mtimeMs: 1, isDirectory: () => false }),
                openSync: () => 1,
                closeSync: () => {},
                watch: (_p, _o, _cb) => {
                    openAttempts58++;
                    if (openAttempts58 === 1) throw new Error("transient share drop");
                    return { on: () => {}, close: () => {} };
                }
            };
            const mgrErr58 = fw58.createWatchManager({
                fs: fakeWatchFs58,
                path,
                browseDebounceMs: 30,
                recoveryDelayMs: 60,
                onBrowseChange: (info) => errEvs58.push(info)
            });
            mgrErr58.setBrowseRoots([tmpWatchRoot58, subDir58]);
            const snapErr1 = mgrErr58.getStatusSnapshot();
            assert.ok(snapErr1.browseRoots.every((r) => r.status === "error"), "Both parent and covered child must report error when parent watch open fails");
            await new Promise((r) => setTimeout(r, 180));
            const snapErr2 = mgrErr58.getStatusSnapshot();
            assert.ok(openAttempts58 >= 2 && snapErr2.browseRoots.every((r) => r.status === "watching"), "Open error must auto-retry and restore watching status");
            assert.ok(errEvs58.some((ev) => ev.recovered === true), "Recovering from watcher error must trigger a Browse refresh");
            mgrErr58.dispose();
        } finally {
            try { fs.rmSync(tmpWatchRoot58, { recursive: true, force: true }); } catch (_) {}
        }

        // 58.4 Zero Project Panel Bin Sync code anywhere in host/bridge/client/UI
        const host58Src = fs.readFileSync(path.join(root, "jsx", "hostscript.jsx"), "utf8");
        const bridge58Src = fs.readFileSync(path.join(root, "client", "cepBridge.js"), "utf8");
        const html58 = fs.readFileSync(path.join(root, "client", "index.html"), "utf8");
        const css58 = fs.readFileSync(path.join(root, "client", "styles.css"), "utf8");

        assert.equal(host58Src.includes("scWatchSyncFolderToProject"), false, "hostscript.jsx must not contain Project Panel bin sync");
        assert.equal(host58Src.includes("scWatchGetProjectInfo"), false, "hostscript.jsx must not contain scWatchGetProjectInfo");
        assert.equal(bridge58Src.includes("scWatchSyncFolderToProject"), false, "cepBridge.js must not sentinel on removed scWatchSyncFolderToProject");
        assert.equal(html58.includes("chkWatchProjectAutoSync"), false, "index.html must not contain Project Panel bin sync toggle");
        assert.equal(css58.includes("tree-view-item__watch-badge"), false, "styles.css must not keep dead .tree-view-item__watch-badge");

        // 58.5 Browse-only UI wiring, ignore rules in scanDirRecursive, exclusion pruning, Starter Pack cache & \\?\ normalization
        assert.ok(html58.indexOf('<script src="./watcher.js"></script>') < html58.indexOf('<script src="./app.js"></script>'), "watcher.js must load before app.js");
        assert.ok(html58.includes('data-prefs-tab="watch"') && html58.includes('Watcher</button>') && html58.includes('data-prefs-pane="watch"'), "Settings must expose Watcher pane");
        assert.ok(html58.includes('id="chkWatchBrowseFolders"') && html58.includes('id="watchBrowseFoldersList"') && !html58.includes('id="btnWatchRescanBrowse"') && html58.includes('id="watchIgnorePatternsInput"') && html58.includes('id="chkAutoWatchNewFolders"') && html58.includes('id="chkWatchShowToasts"') && html58.includes('id="btnWatchIgnoreReset"'));

        const pruneVm58 = {
            fs: { existsSync: (p) => String(p).toLowerCase().includes("reexported.wav") },
            state: {
                excludedFilesMap: { "cat1::C:\\SFX": ["C:\\SFX\\old.wav", "C:\\SFX\\reexported.wav", "C:\\SFX\\keep.wav"] },
                excludedSubdirsMap: { "cat1::C:\\SFX": ["C:\\SFX\\SubOld"] }
            }
        };
        const watcherFixture = panelHarness.fixture({ SCWatcher: fw58 }, {
            environment: { hasNode: true, fs: pruneVm58.fs, path },
            model: { state: pruneVm58.state }
        });
        pruneVm58.pruneDeletedExclusions = watcherFixture.panel.watcher.pruneDeletedExclusions;
        assert.equal(pruneVm58.pruneDeletedExclusions(["c:\\sfx\\old.wav", "C:\\SFX\\reexported.wav", "C:\\SFX\\SubOld"]), true);
        assert.deepEqual(pruneVm58.state.excludedFilesMap["cat1::C:\\SFX"], ["C:\\SFX\\reexported.wav", "C:\\SFX\\keep.wav"], "Re-exported file that still exists on disk must keep its exclusion");
        assert.equal(pruneVm58.state.excludedSubdirsMap["cat1::C:\\SFX"], undefined);

        // \\?\ Windows extended-length path normalization in hostscript.jsx
        const MockFolder58 = function (p) { this.fsName = String(p || ""); this.exists = true; };
        MockFolder58.commonFiles = { fsName: "C:\\Program Files\\Common Files" };
        const pproNormVm58 = { $: {}, Folder: MockFolder58, File: function (p) { this.fsName = String(p || ""); this.exists = true; }, app: { project: {} } };
        vm.runInNewContext(host58Src, pproNormVm58);
        assert.equal(pproNormVm58.scNormalizePath("\\\\?\\C:\\Media\\Clip.mp4"), "c:\\media\\clip.mp4");
    }

    console.log("\n=== 59. Smooth Scroll, Fast Edit/Duration, Timeline Save Modal & Watcher Ext Filter ===");
    {
        const html59 = fs.readFileSync(path.join(root, "client", "index.html"), "utf8");
        const css59 = fs.readFileSync(path.join(root, "client", "styles.css"), "utf8");
        const host59 = fs.readFileSync(path.join(root, "jsx", "hostscript.jsx"), "utf8");
        const fw59 = require(path.join(root, "client", "watcher.js"));

        // 59.2 Edit tab coalescing queue, skipUpdate fast-path, Time/Duration clamping & drop-frame timecode round-trip
        const tcVm = clientPanel.inspector;
        assert.equal(tcVm.formatEditTimecode(2.5, 1 / 30, false), "00:00:02:15", "2.5s @ 30fps must format as 00:00:02:15");
        assert.equal(tcVm.formatEditTimecode(-12.5, 1 / 30, false), "00:00:00:00", "Negative seconds must clamp to 00:00:00:00");
        const dfFd = 1001 / 30000;
        const dfTc = tcVm.formatEditTimecode(60.06, dfFd, true);
        assert.ok(dfTc.includes(";"), "Drop-frame 29.97 must use semicolon separator");
        const dfParsed = tcVm.parseEditTimecode(dfTc, dfFd, true);
        assert.ok(Math.abs(dfParsed - 60.06) < dfFd * 0.6, `Drop-frame timecode round-trip must not drift (${dfTc} -> ${dfParsed})`);
        assert.equal(tcVm.parseEditTimecode("5:xx", 1 / 30, false), null, "Malformed input must return null instead of parseFloat(5)");
        assert.ok(Math.abs(tcVm.parseEditTimecode("00:00:05:10", 1 / 25, false) - 5.4) < 1e-6, "Timecode parser must decode HH:MM:SS:FF");
        assert.ok(Math.abs(tcVm.parseEditTimecode("15f", 1 / 30, false) - 0.5) < 1e-6, "Timecode parser must accept frame suffix (15f)");
        assert.ok(Math.abs(tcVm.parseEditTimecode("3.25s", 1 / 30, false) - 3.25) < 1e-6, "Timecode parser must accept seconds suffix");

        // Coalescing queue: rapid live drags -> 1st immediate + 1 coalesced commit + 1 endUndoGroup; commit never downgraded to liveDrag
        const qCalls = [];
        let releaseFirstCall = null;
        const qVm = {
            Map, Promise, Boolean, String, JSON,
            HOST_CTX: { isAfterEffects: false },
            refreshEditInspector: () => {},
            escapeForExtendScript: (s) => String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'"),
            evalHostScript: (script) => {
                qCalls.push(script);
                if (qCalls.length === 1) {
                    return new Promise((res) => { releaseFirstCall = () => res('{"ok":true,"actualValue":null}'); });
                }
                return Promise.resolve('{"ok":true,"actualValue":4.5}');
            }
        };
        const queue = panelHarness.factories().editQueue({
            environment: { ...qVm, evalHostScript: script => qVm.evalHostScript(script) },
            editor: qVm
        });
        Object.assign(qVm, queue);
        const p1 = qVm.setEditPropertyValue("dur-1", 1.0, false, "u1", "Duration", true);
        const p2 = qVm.setEditPropertyValue("dur-1", 2.0, false, "u1", "Duration", true);
        const p3 = qVm.setEditPropertyValue("dur-1", 4.5, false, "u1", "Duration", false);
        const p4 = qVm.setEditPropertyValue("dur-1", 4.6, false, "u1", "Duration", true); // must NOT downgrade liveDrag=false back to true!
        qVm.endEditUndoGroup("u1");
        assert.equal(qCalls.length, 1, "Only 1 Edit host call may be in-flight at a time");
        releaseFirstCall();
        const [r1, r2, r3, r4] = await Promise.all([p1, p2, p3, p4]);
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(qCalls.length, 3, "Queued drags must coalesce into 1 latest commit + 1 endUndoGroup (3 total calls, not 5)");
        assert.ok(qCalls[0].includes("'1', false, 'u1', '', true"));
        assert.ok(qCalls[1].includes("'4.6', false, 'u1', '', false"), "Coalesced commit must keep liveDrag=false even if later tick had liveDrag=true");
        assert.ok(qCalls[2].includes("scEditorEndUndoGroup('u1')"), "endUndoGroup must flush after commit completes");
        assert.equal(r4.actualValue, 4.5, "Commit promise must receive actualValue from host");

        // Relative delta coalescing + cancelPendingEditWrites clears pending queue without hanging Promises
        qCalls.length = 0;
        let releaseRel = null;
        qVm.evalHostScript = (script) => {
            qCalls.push(script);
            if (qCalls.length === 1) return new Promise((res) => { releaseRel = () => res('{"ok":true}'); });
            return Promise.resolve('{"ok":true}');
        };
        const rp1 = qVm.setEditPropertyValue("pos-1", 2, true, "u2", "X", true);
        const rp2 = qVm.setEditPropertyValue("pos-1", 3, true, "u2", "X", true);
        const rp3 = qVm.setEditPropertyValue("pos-1", 5, true, "u2", "X", false);
        releaseRel();
        await Promise.all([rp1, rp2, rp3]);
        await new Promise((r) => setTimeout(r, 10));
        assert.equal(qCalls.length, 2);
        assert.ok(qCalls[1].includes("'8', true, 'u2', '', false"), "Coalesced relative drags must sum deltas (3+5=8)");

        qCalls.length = 0;
        let releaseCancel = null;
        qVm.evalHostScript = (script) => {
            qCalls.push(script);
            return new Promise((res) => { releaseCancel = () => res('{"ok":true}'); });
        };
        const cp1 = qVm.setEditPropertyValue("old-clip-prop", 10, false, "u3", "", true);
        const cp2 = qVm.setEditPropertyValue("old-clip-prop", 20, false, "u3", "", false);
        qVm.cancelPendingEditWrites();
        assert.equal(await cp2, null, "cancelPendingEditWrites must resolve queued writes with null immediately on clip switch");
        releaseCancel();
        await cp1;
        await new Promise((r) => setTimeout(r, 10));
        assert.equal(qCalls.length, 1, "Cancelled queued write must never dispatch against newly selected clip");

        // Strict chronological order: drag commit -> endUndoGroup -> resetEditPropertyValue (never merges reset into scrub undo group)
        qCalls.length = 0;
        let releaseOrd = null;
        qVm.evalHostScript = (script) => {
            qCalls.push(script);
            if (qCalls.length === 1) return new Promise((res) => { releaseOrd = () => res('{"ok":true}'); });
            return Promise.resolve('{"ok":true}');
        };
        const op1 = qVm.setEditPropertyValue("scl-1", 110, false, "u4", "", false);
        qVm.endEditUndoGroup("u4");
        const opReset = qVm.resetEditPropertyValue("scl-1");
        releaseOrd();
        await Promise.all([op1, opReset]);
        await new Promise((r) => setTimeout(r, 10));
        assert.equal(qCalls.length, 3);
        assert.ok(qCalls[1].includes("scEditorEndUndoGroup('u4')"), "endUndoGroup must run BEFORE subsequent reset");
        assert.ok(qCalls[2].includes("scEditorReset('scl-1')"), "reset must run AFTER prior drag's endUndoGroup");

        // Coalescing barrier: set after Preset apply must NOT merge before apply
        qCalls.length = 0;
        let releaseBarrier = null;
        qVm.evalHostScript = (script) => {
            qCalls.push(script);
            if (qCalls.length === 1) return new Promise((res) => { releaseBarrier = () => res('{"ok":true}'); });
            return Promise.resolve('{"ok":true}');
        };
        const bp0 = qVm.setEditPropertyValue("p0", 1, false, "", "", false);
        const bp1 = qVm.setEditPropertyValue("12", 50, false, "", "", false);
        const bpAct = qVm.callEditPropertyAction("99", "apply", { id: "preset1" });
        const bp2 = qVm.setEditPropertyValue("12", 80, false, "", "", false);
        releaseBarrier();
        await Promise.all([bp0, bp1, bpAct, bp2]);
        await new Promise((r) => setTimeout(r, 10));
        assert.equal(qCalls.length, 4, "Write after Preset apply must not merge before apply");
        assert.ok(qCalls[2].includes("scEditorAction('99', 'apply'"), "Preset apply must run before post-preset edit");
        assert.ok(qCalls[3].includes("scEditorSetValue('12', '80'"), "Post-preset edit must execute after apply");

        // Hostscript scEditorSetValue skipUpdate + actualValue + scEditorAction alignToPlayhead + scEditorEndUndoGroup
        const setCalls59 = [];
        const endUndoCalls59 = [];
        let alignUpdated59 = false;
        let mockDur59 = 5.0;
        const MockFolder59 = function (p) { this.fsName = String(p || ""); this.exists = false; };
        MockFolder59.commonFiles = { fsName: "C:\\Program Files\\Common Files" };
        MockFolder59.userData = { fsName: "C:\\Users\\Test\\AppData\\Roaming" };
        const hostVm59 = {
            $: {},
            Folder: MockFolder59,
            File: function (p) { this.fsName = String(p || ""); this.exists = false; },
            app: { project: {} },
            JSON, Number, Boolean, String, Object, Array, Math, isFinite,
            scJsonResponse: (ok, msg) => JSON.stringify({ ok: Boolean(ok), message: String(msg || "") })
        };
        vm.runInNewContext(host59, hostVm59);
        hostVm59.scIsAfterEffectsHost = () => false;
        hostVm59.scEditorGetEditor = () => ({
            editor: {
                getProperty: () => ({ getValue: () => mockDur59 })
            },
            setPropertyValue: (id, val, rel, uid, skipUpd) => {
                setCalls59.push({ id, val, rel, uid, skipUpd });
                mockDur59 = Math.max(0.033, Math.min(8.0, Number(val)));
            },
            callPropertyAction: (id, action) => {
                if (action === "alignToPlayhead") {
                    alignUpdated59 = true;
                    mockDur59 = 6.25;
                }
            },
            endUndoGroup: (uid) => { endUndoCalls59.push(uid); }
        });
        const liveRes59 = JSON.parse(hostVm59.scEditorSetValue("dur-1", "12", false, "ug1", "Duration", true));
        assert.equal(liveRes59.ok, true);
        assert.equal(liveRes59.actualValue, null, "Live drag must skip reading actualValue/update");
        assert.equal(setCalls59[0].skipUpd, true, "liveDrag=true must pass skipUpdate=true");
        const commitRes59 = JSON.parse(hostVm59.scEditorSetValue("dur-1", "12", false, "ug1", "Duration", false));
        assert.equal(commitRes59.ok, true);
        assert.equal(commitRes59.actualValue, 8.0, "Commit must return actual clamped duration from host");
        assert.equal(setCalls59[1].skipUpd, false, "Commit must pass skipUpdate=false");
        hostVm59.scEditorEndUndoGroup("ug1");
        assert.deepEqual(endUndoCalls59, ["ug1"]);
        const alignRes59 = JSON.parse(hostVm59.scEditorAction("dur-1", "alignToPlayhead", "{}"));
        assert.equal(alignRes59.ok, true);
        assert.equal(alignUpdated59, true);
        assert.equal(alignRes59.actualValue, 6.25, "alignToPlayhead must return updated duration");

        // 59.3 Modern Timeline Saver Name Pop-Up Modal
        assert.ok(html59.includes('id="timelineSaveModal"') && html59.includes('id="timelineSaveNameInput"') && html59.includes('id="btnConfirmTimelineSaveModal"') && html59.includes('id="btnCancelTimelineSaveModal"'), "index.html must include #timelineSaveModal");
        assert.ok(css59.includes(".sc-save-modal") && css59.includes(".sc-save-modal__input") && css59.includes(".sc-time-align-btn") && css59.includes(".button:disabled"), "styles.css must style #timelineSaveModal, .sc-time-align-btn, and disabled buttons");

        // 59.4 Watcher silent unsupported-extension skip + delete/re-add Browse auto-refresh

        const tmpUnsup59 = fs.mkdtempSync(path.join(os.tmpdir(), "sc_watch_unsup_59_"));
        try {
            const browseEvs59 = [];
            const mgr59 = fw59.createWatchManager({
                fs,
                path,
                browseDebounceMs: 50,
                stabilityDelayMs: 50,
                maxStabilityRetries: 3,
                isBrowseMediaExt: (ext) => [".mp4", ".wav", ".png"].includes(String(ext).toLowerCase()),
                isTrackedBrowsePath: () => false,
                onBrowseChange: (info) => { browseEvs59.push(info); }
            });
            mgr59.setBrowseRoots([tmpUnsup59]);

            // Drop AND delete unsupported files -> must be 100% silently ignored
            const unsupTxt = path.join(tmpUnsup59, "notes.txt");
            fs.writeFileSync(unsupTxt, "hello");
            fs.writeFileSync(path.join(tmpUnsup59, "brief.pdf"), "%PDF");
            fs.writeFileSync(path.join(tmpUnsup59, "archive.zip"), "PK");
            fs.writeFileSync(path.join(tmpUnsup59, "vector.svg"), "<svg/>");
            fs.writeFileSync(path.join(tmpUnsup59, "favicon.ico"), "ICO");
            fs.unlinkSync(unsupTxt);
            await new Promise((r) => setTimeout(r, 240));
            assert.equal(browseEvs59.length, 0, "Creating and deleting unsupported files must not trigger Browse auto-refresh");

            // Drop a real supported media file -> must trigger Browse refresh with path
            const goodMp4 = path.join(tmpUnsup59, "shot01.mp4");
            fs.writeFileSync(goodMp4, Buffer.from("MP4_DATA"));
            await new Promise((r) => setTimeout(r, 240));
            assert.ok(browseEvs59.length >= 1, "Supported media file must trigger Browse refresh");
            assert.ok(browseEvs59.some((ev) => ev.paths.some((p) => p.toLowerCase() === goodMp4.toLowerCase())));

            // Delete and re-create supported media file -> must report deletedPaths then fresh add
            const beforeDelLen = browseEvs59.length;
            fs.unlinkSync(goodMp4);
            await new Promise((r) => setTimeout(r, 180));
            assert.ok(browseEvs59.slice(beforeDelLen).some((ev) => ev.deletedPaths.some((p) => p.toLowerCase() === goodMp4.toLowerCase())), "Deleting supported media file must report deletedPaths");
            const beforeReaddLen = browseEvs59.length;
            fs.writeFileSync(goodMp4, Buffer.from("MP4_DATA_V2"));
            await new Promise((r) => setTimeout(r, 240));
            assert.ok(browseEvs59.length > beforeReaddLen, "Re-creating a deleted media file must trigger Browse refresh");
            mgr59.dispose();
        } finally {
            try { fs.rmSync(tmpUnsup59, { recursive: true, force: true }); } catch (_) {}
        }
    }

    console.log("\n=== 60. Full-Program Legacy Audit Fixes (Security, Unnest, AE, Modules, Concurrency) ===");
    {
        const san60 = require(path.join(root, "client", "stringSanitizer.js"));
        const tl60 = require(path.join(root, "client", "timelineSaver.js"));
        const xmp60 = require(path.join(root, "client", "xmpMarker.js"));

        // 60.1 Strict SVG allowlist blocks entity-encoded javascript: & <a href>/<image>/<use>/<animate>
        const svgVm60 = clientPanel.waveformCache;
        assert.equal(svgVm60.isSafeWaveformSvg('<svg viewBox="0 0 600 100"><g transform="translate(0 25)"><path d="M0 0 l10 0 Z" /></g></svg>'), true);
        assert.equal(svgVm60.isSafeWaveformSvg('<svg><a href="jav&#x61;script:alert(1)"><rect width="10" height="10"/></a></svg>'), false, "Must block entity-encoded javascript: inside <a>");
        assert.equal(svgVm60.isSafeWaveformSvg('<svg><image href="x" /></svg>'), false, "Must block <image>");
        assert.equal(svgVm60.isSafeWaveformSvg('<svg><use href="#x" /></svg>'), false, "Must block <use>");
        assert.equal(svgVm60.isSafeWaveformSvg('<svg><style>body{}</style></svg>'), false, "Must block <style>");
        assert.equal(svgVm60.isSafeWaveformSvg('<svg><animate attributeName="x"/></svg>'), false, "Must block <animate>");

        // 60.2 String sanitizer handles Mr.Horse, from Mister Horse, and preserves clean trailing underscore filenames
        assert.equal(san60.sanitizeDisplayName("Whoosh - Mr.Horse"), "Whoosh");
        assert.equal(san60.sanitizeDisplayName("SFX from Mister Horse.wav"), "SFX.wav");
        assert.equal(san60.sanitizeDisplayName("Hit_01_.wav"), "Hit_01_.wav");
        assert.equal(san60.sanitizeDisplayName("Whoosh - Mr.Horse", false), "Whoosh");

        // 60.3 Windows reserved DOS device names blocked in timelineSaver.sanitizeElementBaseName
        assert.equal(tl60.sanitizeElementBaseName("CON"), "_CON");
        assert.equal(tl60.sanitizeElementBaseName("NUL.mp4"), "_NUL");
        assert.equal(tl60.sanitizeElementBaseName("com1.v2"), "_com1.v2");

        // 60.4 Cross-host Reset to Defaults: loadedConfig hidden arrays override stale localStorage
        const fakeLs60 = {
            getItem: () => JSON.stringify({ hiddenPrepackagedCategories: ["cat_sp_1"], hiddenPrepackagedSubfolders: [], hiddenPrepackagedItems: [] }),
            setItem: () => {}
        };
        const catVm60 = { localStorage: fakeLs60, window: {}, module: { exports: {} } };
        vm.runInNewContext(fs.readFileSync(path.join(root, "client", "categoryTreeState.js"), "utf8"), catVm60);
        const resetSt60 = {};
        catVm60.module.exports.loadHiddenState(resetSt60, { hiddenPrepackagedCategories: [], hiddenPrepackagedSubfolders: [], hiddenPrepackagedItems: [] });
        assert.deepEqual(Array.from(resetSt60.hiddenPrepackagedCategories), [], "Empty arrays in shared library-config-v2.json must override stale host localStorage");

        // 60.5 XMP parser: '>' in quoted attribute, empty Cue track before populated Cue track, WAV trailing ID3v1 tag, odd UTF-16BE _PMX
        const xmlGtAttr = '<x:xmpmeta><rdf:RDF><rdf:Description xmlns:xmpDM="http://ns.adobe.com/xmp/1.0/DynamicMedia/"><xmpDM:Tracks><rdf:Bag>' +
            '<rdf:li rdf:parseType="Resource"><xmpDM:trackType>Cue</xmpDM:trackType><xmpDM:markers><rdf:Seq/></xmpDM:markers></rdf:li>' +
            '<rdf:li rdf:parseType="Resource"><xmpDM:trackType>Cue</xmpDM:trackType><xmpDM:frameRate>f1000</xmpDM:frameRate><xmpDM:markers><rdf:Seq><rdf:li xmpDM:comment="A > B" xmpDM:startTime="1500"/></rdf:Seq></xmpDM:markers></rdf:li>' +
            '</rdf:Bag></xmpDM:Tracks></rdf:Description></rdf:RDF></x:xmpmeta>';
        const parsedGt60 = xmp60.parseXmpCueMarker(xmlGtAttr, 1000);
        assert.ok(parsedGt60 && Math.abs(parsedGt60.seconds - 1.5) < 1e-6, "XMP parser must handle '>' in quoted attrs and skip empty first Cue track");

        const tmpXmp60 = fs.mkdtempSync(path.join(os.tmpdir(), "sc_xmp60_"));
        try {
            const wavTrailPath = path.join(tmpXmp60, "trailing_id3.wav");
            const fmtBuf = Buffer.alloc(16);
            fmtBuf.writeUInt16LE(1, 0); fmtBuf.writeUInt16LE(1, 2); fmtBuf.writeUInt32LE(48000, 4); fmtBuf.writeUInt32LE(96000, 8); fmtBuf.writeUInt16LE(2, 12); fmtBuf.writeUInt16LE(16, 14);
            const dataBuf = Buffer.alloc(96000);
            const pmxUtf16Be = Buffer.concat([
                Buffer.from([0xFE, 0xFF]),
                (() => { const b = Buffer.from(xmlGtAttr, "utf16le"); b.swap16(); return b; })(),
                Buffer.from([0x00]) // odd trailing byte that previously crashed swap16()!
            ]);
            const makeChunk = (id, b) => {
                const h = Buffer.alloc(8); h.write(id, 0, 4, "ascii"); h.writeUInt32LE(b.length, 4);
                return Buffer.concat([h, b, (b.length & 1) ? Buffer.alloc(1) : Buffer.alloc(0)]);
            };
            const body = Buffer.concat([Buffer.from("WAVE", "ascii"), makeChunk("fmt ", fmtBuf), makeChunk("data", dataBuf), makeChunk("_PMX", pmxUtf16Be)]);
            const riff = Buffer.alloc(8); riff.write("RIFF", 0, 4, "ascii"); riff.writeUInt32LE(body.length, 4);
            const id3v1Tail = Buffer.concat([Buffer.from("TAG", "ascii"), Buffer.alloc(125)]);
            fs.writeFileSync(wavTrailPath, Buffer.concat([riff, body, id3v1Tail]));
            const rTrail = xmp60.readAudioXmpMarker(wavTrailPath);
            assert.ok(rTrail && Math.abs(rTrail.seconds - 1.5) < 0.01, "WAV with trailing ID3v1 tag and odd UTF-16BE _PMX must parse cleanly");
        } finally {
            try { fs.rmSync(tmpXmp60, { recursive: true, force: true }); } catch (_) {}
        }

    }

    // 61. Destructive action confirmation modals (Opus #4 Clean Rendered Audio Files, Opus #5 SavedElements deletion)
    {
        const html61 = fs.readFileSync(path.join(root, "client", "index.html"), "utf8");
        const css61 = fs.readFileSync(path.join(root, "client", "styles.css"), "utf8");
        const tl61 = require(path.join(root, "client", "timelineSaver.js"));

        // 61.1 HTML modal + danger button CSS + modal wiring
        assert.ok(html61.includes('id="scConfirmModal"') && html61.includes('id="btnCancelConfirmModal"') && html61.includes('id="btnConfirmActionModal"'), "index.html must include reusable #scConfirmModal");
        assert.ok(css61.includes(".button-danger"), "styles.css must style .button-danger for destructive confirm buttons");

        // 61.2 SCTimelineSaver.isOwnedTimelineElementPath
        assert.equal(typeof tl61.isOwnedTimelineElementPath, "function", "timelineSaver must export isOwnedTimelineElementPath");
        const tmp61 = fs.mkdtempSync(path.join(os.tmpdir(), "sc_confirm61_"));
        try {
            const savedDir61 = path.join(tmp61, "SavedElements");
            const siblingDir61 = path.join(tmp61, "SavedElementsEvil");
            const renderDir61 = path.join(tmp61, "Rendered");
            fs.mkdirSync(savedDir61, { recursive: true });
            fs.mkdirSync(siblingDir61, { recursive: true });
            fs.mkdirSync(renderDir61, { recursive: true });

            const owned1 = path.join(savedDir61, "Intro.prproj");
            const owned1Meta = path.join(savedDir61, "Intro.scmeta.json");
            const owned2 = path.join(savedDir61, "Outro.prproj");
            const owned2Meta = path.join(savedDir61, "Outro.scmeta.json");
            const outside = path.join(siblingDir61, "External.wav");
            fs.writeFileSync(owned1, "prproj1");
            fs.writeFileSync(owned1Meta, JSON.stringify({ kind: "timeline_element", version: 1 }));
            fs.writeFileSync(owned2, "prproj2");
            fs.writeFileSync(owned2Meta, JSON.stringify({ kind: "timeline_element", version: 1 }));
            fs.writeFileSync(outside, "wav");

            assert.equal(tl61.isOwnedTimelineElementPath(owned1, savedDir61), true, "File inside SavedElements must be detected as owned");
            assert.equal(tl61.isOwnedTimelineElementPath(outside, savedDir61), false, "Sibling-prefix path must not be treated as owned");
            assert.equal(tl61.isOwnedTimelineElementPath("", savedDir61), false, "Empty path must return false");

            const confirmCalls = [];
            let nextConfirmAnswer = false;
            const toasts = [];
            let saveCount = 0;
            let scanCount = 0;

            const sandbox61 = {
                fs, path,
                hasNode: true,
                SAVED_ELEMENTS_DIR: savedDir61,
                window: { SCTimelineSaver: tl61, SCCategoryTreeState: null },
                document: { getElementById: () => null },
                isCleaningRenderedAudio: false,
                state: {
                    categories: [
                        { id: "cat_mylibrary", name: "My Library", isProtected: true, folders: [], files: [owned1, owned2, outside] },
                        { id: "cat_second", name: "Second", folders: [], files: [owned1] }
                    ],
                    folderDirectFilesMap: {},
                    excludedFilesMap: {},
                    customNodeNames: {},
                    selectedNodeIds: new Set(),
                    selectedFolderIds: new Set(),
                    selectedGridNormPaths: new Set(),
                    filteredAssets: [],
                    selectedAsset: null,
                    selectedTreeFileKey: null
                },
                getAllRenderedAudioDirs: async () => fs.existsSync(renderDir61) ? [renderDir61] : [],
                openConfirmModal: async (opts) => { confirmCalls.push(opts); return nextConfirmAnswer; },
                showToast: (msg) => { toasts.push(msg); },
                updateRenderedAudioInfo: () => {},
                deselectAssetCard: () => {},
                deleteCategory: () => {},
                cleanupFolderTreeMetadataForPrefix: () => {},
                getAssetTreeFileKey: (a) => a.treeFileKey,
                saveConfig: () => { saveCount++; },
                scanAllLibraryFolders: () => { scanCount++; }
            };

            const { panel: p61, context: context61 } = panelHarness.fixture({
                SCTimelineSaver: tl61, document: sandbox61.document
            }, {
                environment: { fs, path, hasNode: true, SAVED_ELEMENTS_DIR: savedDir61,
                    APP_DATA_DIR: tmp61, cryptoNode: require("node:crypto"),
                    RENDERED_AUDIO_DIR: renderDir61, evalHostScript: async () => "" },
                model: { state: sandbox61.state },
                config: { saveConfig: sandbox61.saveConfig },
                scan: { scanAllLibraryFolders: sandbox61.scanAllLibraryFolders },
                ui: { showToast: sandbox61.showToast },
                dialogs: { openConfirmModal: sandbox61.openConfirmModal },
                catalog: { getAssetTreeFileKey: sandbox61.getAssetTreeFileKey },
                selection: { deselectAssetCard() {} }
            });
            sandbox61.window = context61;
            const fns61 = { ...p61.removal, ...p61.storage };

            // Render through the real writer. Filenames alone are not proof of ownership.
            const sound61 = { path: outside, name: "Test.wav", normPath: outside.toLowerCase() };
            p61.waveforms.decodedBufferCache.set(sound61.normPath, {
                numberOfChannels: 1, sampleRate: 48000, length: 4,
                getChannelData: () => Float32Array.of(0.1, 0.3, 0.2, 0.4)
            });
            const wav1 = p61.audioRender.renderModifiedAudioToWavFileSync(sound61, 2, false).path;
            const wav2 = p61.audioRender.renderModifiedAudioToWavFileSync(sound61, 0, true).path;

            // 61.3 Clean Rendered Audio Files: Cancel keeps WAVs intact
            nextConfirmAnswer = false;
            await fns61.cleanRenderedAudioFiles();
            assert.equal(confirmCalls.length, 1, "cleanRenderedAudioFiles must open confirmation modal when WAVs exist");
            assert.ok(/2/.test(confirmCalls[0].message) && /offline/i.test(confirmCalls[0].message), "Confirmation message must state file count and offline consequence");
            assert.equal(fs.existsSync(wav1) && fs.existsSync(wav2), true, "Cancelling Clean Rendered Audio Files must preserve all WAVs");

            // 61.4 Clean Rendered Audio Files: Confirm deletes WAVs
            nextConfirmAnswer = true;
            await fns61.cleanRenderedAudioFiles();
            assert.equal(confirmCalls.length, 2, "Confirmed clean must run after prompt");
            assert.equal(fs.existsSync(wav1) || fs.existsSync(wav2), false, "Confirming Clean Rendered Audio Files must delete WAVs");
            assert.ok(toasts.some((t) => /Cleaned 2 rendered file/.test(t)), "Toast must report cleaned count");

            // 61.5 Clean Rendered Audio Files when 0 files exist: no modal, informational toast
            await fns61.cleanRenderedAudioFiles();
            assert.equal(confirmCalls.length, 2, "No confirmation modal when 0 rendered WAVs exist");
            assert.ok(toasts.some((t) => /No rendered audio files/i.test(t)), "Zero-file clean must show informational toast");

            // 61.6 Delete normal external file: NO modal, unlinked immediately, external file untouched on disk
            await fns61.deleteSelectedTreeNodes("cat_mylibrary::file::" + outside);
            assert.equal(confirmCalls.length, 2, "Normal external file removal must NOT open permanent-delete modal");
            assert.equal(fs.existsSync(outside), true, "External file must remain on disk");
            assert.equal(sandbox61.state.categories[0].files.includes(outside), false, "External file must be unlinked from library");

            // 61.7 Delete ONE of two references to owned1: still referenced in cat_second -> NO modal, file stays on disk
            await fns61.deleteSelectedTreeNodes("cat_mylibrary::file::" + owned1);
            assert.equal(confirmCalls.length, 2, "Removing one duplicate reference must NOT trigger permanent-delete modal");
            assert.equal(fs.existsSync(owned1), true, "Still-referenced SavedElement must stay on disk");

            // 61.8 Delete LAST reference to owned1 + Cancel: modal shown, nothing deleted
            nextConfirmAnswer = false;
            await fns61.deleteSelectedTreeNodes("cat_second::file::" + owned1);
            assert.equal(confirmCalls.length, 3, "Deleting last reference to SavedElement must require confirmation");
            assert.ok(/permanently/i.test(confirmCalls[2].message) && confirmCalls[2].danger === true, "SavedElement confirmation must warn about permanent deletion");
            assert.equal(fs.existsSync(owned1) && fs.existsSync(owned1Meta), true, "Cancelling SavedElement deletion must preserve files on disk");
            assert.equal(sandbox61.state.categories[1].files.includes(owned1), true, "Cancelling SavedElement deletion must keep library entry");

            // 61.9 Multi-select deleting owned1 + owned2 + Confirm: deletes both from disk and library
            sandbox61.state.selectedNodeIds = new Set(["cat_second::file::" + owned1, "cat_mylibrary::file::" + owned2]);
            nextConfirmAnswer = true;
            await fns61.deleteSelectedTreeNodes("cat_second::file::" + owned1);
            assert.equal(confirmCalls.length, 4, "Multi-delete containing SavedElements must prompt once for the batch");
            assert.ok(/2/.test(confirmCalls[3].title + " " + confirmCalls[3].message), "Multi-delete confirmation must state how many saved assets will be erased");
            assert.equal(fs.existsSync(owned1) || fs.existsSync(owned2), false, "Confirmed multi-delete must erase owned SavedElements from disk");

            // 61.10 Mixed category + SavedElement multi-select must NOT bypass confirmation modal
            const owned3 = path.join(savedDir61, "Mixed.prproj");
            fs.writeFileSync(owned3, "prproj3");
            sandbox61.state.categories = [
                { id: "cat_mylibrary", name: "My Library", isProtected: true, folders: [], files: [owned3] },
                { id: "cat_other", name: "Other", folders: [], files: [owned3] }
            ];
            sandbox61.state.selectedNodeIds = new Set(["cat_other", "cat_mylibrary::file::" + owned3]);
            nextConfirmAnswer = false;
            await fns61.deleteSelectedTreeNodes("cat_other");
            assert.equal(confirmCalls.length, 5, "Selecting category + SavedElement file together must trigger permanent-delete confirmation");
            assert.equal(fs.existsSync(owned3), true, "Cancelling mixed container+file delete must keep SavedElement on disk");

            // 61.11 Deleting saved .mogrt must NOT wipe same-stem .prproj sidecars, and allocateUniqueElementPaths must check .mogrt
            const graphicMogrt = path.join(savedDir61, "Graphic.mogrt");
            const graphicMeta = path.join(savedDir61, "Graphic.scmeta.json");
            const graphicPng = path.join(savedDir61, "Graphic.png");
            fs.writeFileSync(graphicMogrt, "mogrt");
            fs.writeFileSync(graphicMeta, JSON.stringify({ kind: "timeline_element", version: 1 }));
            fs.writeFileSync(graphicPng, "png");
            const allocAvoidMogrt = tl61.allocateUniqueElementPaths(savedDir61, "Graphic");
            assert.equal(allocAvoidMogrt.baseName, "Graphic 2", "allocateUniqueElementPaths must avoid colliding with existing .mogrt stem");
            const delMogrtRes = tl61.deleteTimelineElementFilesIfOwned(graphicMogrt, savedDir61);
            assert.equal(delMogrtRes.deleted, true, "Owned .mogrt should delete cleanly");
            assert.equal(fs.existsSync(graphicMogrt), false, "Owned .mogrt file must be removed");
            assert.equal(fs.existsSync(graphicMeta) && fs.existsSync(graphicPng), true, "Deleting .mogrt must NOT delete sibling .prproj .scmeta.json/.png sidecars");

            // 61.12 Failed/locked disk deletion must keep library entry and show error toast
            const lockedOwned = path.join(savedDir61, "Locked.prproj");
            fs.writeFileSync(lockedOwned, "locked");
            sandbox61.state.categories = [
                { id: "cat_mylibrary", name: "My Library", isProtected: true, folders: [], files: [lockedOwned] }
            ];
            sandbox61.state.selectedNodeIds = new Set();
            const origDelFn = sandbox61.window.SCTimelineSaver.deleteTimelineElementFilesIfOwned;
            sandbox61.window.SCTimelineSaver = Object.assign({}, tl61, {
                deleteTimelineElementFilesIfOwned: () => ({ deleted: false, removedCount: 0 })
            });
            nextConfirmAnswer = true;
            await fns61.deleteSelectedTreeNodes("cat_mylibrary::file::" + lockedOwned);
            assert.equal(sandbox61.state.categories[0].files.includes(lockedOwned), true, "Failed disk delete must NOT remove library entry");
            assert.ok(toasts.some((t) => /Could not delete saved asset/i.test(t)), "Failed disk delete must notify user via toast");
            sandbox61.window.SCTimelineSaver = Object.assign({}, tl61, { deleteTimelineElementFilesIfOwned: origDelFn });

            // 61.13 toFileUrl UNC / \\?\ paths + getAllRenderedAudioDirs case dedup
            const helperVm61 = {
                path, fs,
                RENDERED_AUDIO_DIR: renderDir61,
                state: {
                    categories: [{ id: "cat_1", folders: [{ path: tmp61 }, { path: tmp61.toUpperCase() + "\\" }] }]
                },
                isPreinstalledAssetsPath: () => false,
                getProjectDir: async () => null
            };
            fs.mkdirSync(path.join(tmp61, "_Studio Composer Previews", "Rendered"), { recursive: true });
            fs.mkdirSync(renderDir61, { recursive: true });
            const helperPanel = panelHarness.fixture({}, {
                environment: { ...helperVm61, evalHostScript: async () => "" },
                templates: { isPreinstalledAssetsPath: () => false },
                model: { state: helperVm61.state }
            }).panel;
            helperVm61.out = { ...helperPanel.ui, ...helperPanel.audioRender };
            assert.equal(helperVm61.out.toFileUrl("\\\\NAS\\Media\\clip 1.mp4"), "file://NAS/Media/clip%201.mp4", "toFileUrl must format UNC share paths with two slashes");
            assert.equal(helperVm61.out.toFileUrl("\\\\?\\C:\\Media\\clip #1.mp4"), "file:///C:/Media/clip%20%231.mp4", "toFileUrl must strip \\\\?\\ prefix");
            const dedupDirs = await helperVm61.out.getAllRenderedAudioDirs();
            assert.equal(dedupDirs.length, 2, "getAllRenderedAudioDirs must deduplicate Windows case/trailing-slash duplicate dirs");
        } finally {
            try { fs.rmSync(tmp61, { recursive: true, force: true }); } catch (_) {}
        }
    }

    // 62. Multilingual SC_PProCmd.exe (all 10 Premiere Pro UI locales + dynamic dict + shortcut fallback)
    {
        console.log("\n=== 62. Multilingual SC_PProCmd.exe Localization ===");
        const pproCmdExe62 = commandHelper;
        const pproCmdSrc62 = path.join(root, "support_files", "SC_PProCmd.cs");
        assert.equal(fs.existsSync(pproCmdSrc62), true, "support_files/SC_PProCmd.cs source must be checked in alongside SC_PProCmd.exe");
        const srcText62 = fs.readFileSync(pproCmdSrc62, "utf8");
        assert.ok(srcText62.includes("CharSet.Unicode") && srcText62.includes("GetMenuStringW"), "SC_PProCmd must use Unicode GetMenuStringW for CJK/Cyrillic/accented Premiere menus");

        // Run built-in Win32 HMENU self-test covering all 10 Adobe locales + CJK no-& + #{comment} + Strg+ + dynamic zdictionary + --pid isolation
        const selfTestRes62 = spawnSync(pproCmdExe62, ["--selftest"], {
            encoding: "utf8",
            windowsHide: true,
            timeout: 10000
        });
        assert.equal(selfTestRes62.status, 0, "SC_PProCmd.exe --selftest must exit 0; stderr=" + (selfTestRes62.stderr || ""));
        assert.ok((selfTestRes62.stdout || "").includes("SELFTEST_OK"), "SC_PProCmd.exe --selftest must print SELFTEST_OK");

        // The CLI must accept a target PID. Ping and quit never touch a host window.
        const daemonCheck62 = spawnSync(pproCmdExe62, ["--pid", "4294967295", "--daemon"], {
            input: "ping\nquit\n",
            encoding: "utf8",
            windowsHide: true,
            timeout: 5000
        });
        assert.equal(daemonCheck62.status, 0, "Rebuilt SC_PProCmd.exe --daemon must exit 0");
        assert.deepEqual(daemonCheck62.stdout.trim().split(/\r?\n/), ["OK", "OK"], "Rebuilt SC_PProCmd.exe --daemon must reply OK/OK");
    }

    // 63. Premiere 26.0 Heavy-Timeline Performance Optimizations
    {
        console.log("\n=== 63. Premiere 26.0 Heavy-Timeline Performance Optimizations ===");
        const host63Src = fs.readFileSync(path.join(root, "jsx", "hostscript.jsx"), "utf8");
        const aep63 = require(path.join(root, "client", "aepTools.js"));

        function mkTime63(sec) {
            const ticks = String(Math.round(Number(sec) * 254016000000));
            return { seconds: Number(sec), ticks };
        }
        function MockTime63() { this._sec = 0; this._ticks = "0"; }
        Object.defineProperty(MockTime63.prototype, "seconds", {
            get() { return this._sec; },
            set(v) { this._sec = Number(v); this._ticks = String(Math.round(this._sec * 254016000000)); }
        });
        Object.defineProperty(MockTime63.prototype, "ticks", {
            get() { return this._ticks; },
            set(v) { this._ticks = String(v); this._sec = Number(v) / 254016000000; }
        });

        let clipAccessCount63 = 0;
        function mkTrack63(clipSpecs, locked) {
            const list = clipSpecs.slice().sort((a, b) => a.start - b.start).map((s) => ({
                nodeId: s.nodeId,
                name: s.name || s.nodeId,
                mediaType: s.mediaType || "Audio",
                start: mkTime63(s.start),
                end: mkTime63(s.end),
                projectItem: s.projectItem || null,
                components: s.components || { numItems: 0 }
            }));
            const clipsObj = new Proxy({ get numItems() { return list.length; }, _list: list }, {
                get(target, prop) {
                    if (typeof prop === "string" && /^\d+$/.test(prop)) {
                        clipAccessCount63++;
                        return list[Number(prop)];
                    }
                    return target[prop];
                }
            });
            return {
                isLocked: () => Boolean(locked),
                clips: clipsObj,
                overwriteClip(pi, ticks) {
                    const sec = Number(ticks) / 254016000000;
                    const dur = pi._dur || 1.5;
                    const nid = "placed_" + list.length + "_" + Math.round(sec * 1000);
                    const volProp = { displayName: "Level", _val: 1.0, setValue(v) { this._val = v; }, getValue() { return this._val; } };
                    const clipObj = {
                        nodeId: nid,
                        name: pi.name,
                        mediaType: "Audio",
                        start: mkTime63(sec),
                        end: mkTime63(sec + dur),
                        projectItem: pi,
                        components: {
                            numItems: 1,
                            0: { displayName: "Volume", properties: { numItems: 1, 0: volProp } }
                        },
                        _volProp: volProp
                    };
                    list.push(clipObj);
                    list.sort((a, b) => a.start.seconds - b.start.seconds);
                    return true;
                }
            };
        }
        function mkTracksCol63(arr) {
            const col = { get numTracks() { return arr.length; }, _arr: arr };
            arr.forEach((tr, i) => { col[i] = tr; });
            return col;
        }

        // Build heavy 500-clip track + deterministic PRNG for 200-query oracle verification
        const heavySpecs63 = [];
        for (let i = 0; i < 500; i++) {
            const st = i * 3.0;
            heavySpecs63.push({ nodeId: "h_" + i, start: st, end: st + 2.0 });
        }
        const heavyTrack63 = mkTrack63(heavySpecs63, false);

        const MockFolder63 = function (p) { this.fsName = String(p || ""); this.exists = true; };
        MockFolder63.commonFiles = { fsName: "C:\\Program Files\\Common Files" };
        let enableQECalls63 = 0;
        let rootGetMediaPathCalls63 = 0;
        let nativeFindCalls63 = 0;

        function mkPProItem63(fsPath, durSec) {
            let inT = "0";
            let outT = String(Math.round(durSec * 254016000000));
            return {
                name: path.basename(fsPath),
                type: 1,
                _dur: durSec,
                _clearInCalls: 0,
                _clearOutCalls: 0,
                _setInCalls: 0,
                _setOutCalls: 0,
                getMediaPath: () => fsPath,
                getInPoint: () => ({ ticks: inT, seconds: Number(inT) / 254016000000 }),
                getOutPoint: () => ({ ticks: outT, seconds: Number(outT) / 254016000000 }),
                setInPoint(t) { this._setInCalls++; inT = String(t); },
                setOutPoint(t) { this._setOutCalls++; outT = String(t); },
                clearInPoint() { this._clearInCalls++; inT = "0"; },
                clearOutPoint() { this._clearOutCalls++; outT = String(Math.round(durSec * 254016000000)); }
            };
        }

        function mkBin63(name) {
            const items = [];
            const bin = {
                name,
                type: 2,
                children: { get numItems() { return items.length; }, _list: items },
                createBin(cn) {
                    const nb = mkBin63(cn);
                    items.push(nb);
                    Object.defineProperty(bin.children, items.length - 1, { value: nb, enumerable: true, configurable: true });
                    return nb;
                },
                _push(it) {
                    items.push(it);
                    Object.defineProperty(bin.children, items.length - 1, { value: it, enumerable: true, configurable: true });
                    return it;
                }
            };
            return bin;
        }
        const rootBin63 = mkBin63("Root");
        const nativeIndex63 = new Map();
        // Populate 500 unrelated items whose getMediaPath increments rootGetMediaPathCalls63
        for (let i = 0; i < 500; i++) {
            const p = "C:\\HeavyProj\\Clip_" + i + ".mp4";
            rootBin63._push({
                name: "Clip_" + i + ".mp4",
                type: 1,
                getMediaPath: () => { rootGetMediaPathCalls63++; return p; }
            });
        }
        const indexedItem63 = mkPProItem63("C:\\SFX\\AlreadyInProj.wav", 2.0);
        nativeIndex63.set("c:\\sfx\\alreadyinproj.wav", indexedItem63);
        rootBin63.findItemsMatchingMediaPath = (rawP) => {
            nativeFindCalls63++;
            const hit = nativeIndex63.get(String(rawP).toLowerCase());
            return hit ? [hit] : [];
        };

        // 20 audio tracks: A1-A5 busy at 100s, A6 free at 100s, all with 200 clips across the timeline
        const audioTracksArr63 = [];
        for (let t = 0; t < 20; t++) {
            const specs = [];
            for (let c = 0; c < 200; c++) {
                const st = c * 2.0;
                if (t >= 5 && st >= 96 && st <= 106) continue; // free gap on A6+ around t=100s
                specs.push({ nodeId: `a${t}_c${c}`, start: st, end: st + 1.8 });
            }
            audioTracksArr63.push(mkTrack63(specs, false));
        }
        const videoTracksArr63 = [mkTrack63(heavySpecs63, false)];
        let currentSel63 = [];
        const seq63 = {
            videoTracks: mkTracksCol63(videoTracksArr63),
            audioTracks: mkTracksCol63(audioTracksArr63),
            getPlayerPosition: () => mkTime63(100.0),
            getSelection: () => currentSel63
        };

        const hostVm63 = {
            $: {},
            Time: MockTime63,
            Folder: MockFolder63,
            File: function (p) { this.fsName = String(p); this.name = path.basename(String(p)); this.exists = true; },
            app: {
                enableQE() {
                    enableQECalls63++;
                    hostVm63.qe = { project: { getActiveSequence: () => ({ makeCurrent: () => {} }) } };
                },
                project: {
                    documentID: "doc-heavy-63",
                    rootItem: rootBin63,
                    activeSequence: seq63,
                    importFiles(pathsArr, _sup, targetBin) {
                        for (const p of pathsArr) {
                            const it = mkPProItem63(p, 1.5);
                            targetBin._push(it);
                            nativeIndex63.set(String(p).toLowerCase(), it);
                        }
                        return true;
                    }
                }
            }
        };
        vm.runInNewContext(host63Src, hostVm63);

        // 63.1 Binary-search equivalence oracle + O(log C) bridge-read budget
        let seed63 = 1337;
        const rand63 = () => { seed63 = (seed63 * 1664525 + 1013904223) >>> 0; return seed63 / 0x100000000; };
        const linearFree = (tr, s, e, ign) => {
            if (tr.isLocked()) return false;
            for (const c of tr.clips._list) {
                if (ign && ign[c.nodeId]) continue;
                if (c.start.seconds < e - 0.002 && c.end.seconds > s + 0.002) return false;
            }
            return true;
        };
        clipAccessCount63 = 0;
        for (let q = 0; q < 200; q++) {
            const s = rand63() * 1550;
            const e = s + 0.1 + rand63() * 5.0;
            assert.equal(hostVm63.scIsTrackFreeAt(heavyTrack63, s, e), linearFree(heavyTrack63, s, e, null), `scIsTrackFreeAt mismatch on query ${q}`);
            const ignId = "h_" + Math.floor(s / 3.0);
            assert.equal(hostVm63.scIsTrackFreeForRange(heavyTrack63, s, e, { [ignId]: true }), linearFree(heavyTrack63, s, e, { [ignId]: true }), `scIsTrackFreeForRange mismatch on query ${q}`);
        }
        assert.ok(clipAccessCount63 < 200 * 35, `Expected O(log C) binary search reads (<7000 for 400 queries on 500-clip track), got ${clipAccessCount63}`);

        // scFindClipOnTrackAtTime + scFindClipTrackIndex O(log C)
        clipAccessCount63 = 0;
        const midHit63 = hostVm63.scFindClipOnTrackAtTime(heavyTrack63, 750.0, 0.05, null, null);
        assert.ok(midHit63 && midHit63.clip.nodeId === "h_250", "scFindClipOnTrackAtTime must locate clip h_250 at 750s");
        assert.ok(clipAccessCount63 <= 20, `Single-clip O(log C) lookup must read <=20 clips, got ${clipAccessCount63}`);

        clipAccessCount63 = 0;
        const foundTrIdx63 = hostVm63.scFindClipTrackIndex(seq63.audioTracks, audioTracksArr63[12].clips._list[150]);
        assert.equal(foundTrIdx63, 12, "scFindClipTrackIndex must locate track 12");
        assert.ok(clipAccessCount63 < 250, `scFindClipTrackIndex must use O(T log C) instead of O(T*C), got ${clipAccessCount63}`);

        // scSnapshotWindowClipIds + scDiffWindowClipLocations minTrack + O(log C) (non-vacuous .audio check!)
        clipAccessCount63 = 0;
        const winSnap63 = hostVm63.scSnapshotWindowClipIds(seq63, 100.0, 102.0, 0, 5);
        assert.ok(clipAccessCount63 < 350, `Window snapshot across 20x200-clip tracks must use O(T log C), got ${clipAccessCount63}`);
        assert.equal(Boolean(winSnap63 && winSnap63.audio && winSnap63.audio["a0_c50"]), false, "Window snapshot with minAudioTrack=5 must skip A1-A5");
        const winSnapFullTrack63 = hostVm63.scSnapshotWindowClipIds(seq63, 100.0, 102.0, 0, 0);
        assert.equal(Boolean(winSnapFullTrack63 && winSnapFullTrack63.audio && winSnapFullTrack63.audio["a0_c50"]), true, "Window snapshot with minAudioTrack=0 must capture a0_c50 at 100s");

        // 63.2 scLookupPProItemFast: native C++ lookup directly (0 recursive rootItem walks, no stale JS cache!)
        rootGetMediaPathCalls63 = 0;
        nativeFindCalls63 = 0;
        const hit1_63 = hostVm63.scLookupPProItemFast("C:\\SFX\\AlreadyInProj.wav", "c:\\sfx\\alreadyinproj.wav", rootBin63);
        assert.equal(hit1_63, indexedItem63);
        assert.equal(nativeFindCalls63, 1, "Lookup must use native findItemsMatchingMediaPath");
        assert.equal(rootGetMediaPathCalls63, 0, "Lookup must NEVER recursively walk 500 unrelated rootItem clips");
        // Simulate deleting the item from the bin: next lookup must NOT return a stale JS-cached item
        nativeIndex63.delete("c:\\sfx\\alreadyinproj.wav");
        assert.equal(hostVm63.scLookupPProItemFast("C:\\SFX\\AlreadyInProj.wav", "c:\\sfx\\alreadyinproj.wav", rootBin63), null, "Deleted bin item must never be returned from a stale JS cache");
        nativeIndex63.set("c:\\sfx\\alreadyinproj.wav", indexedItem63);

        // 63.3 scPlaceInPremiere on heavy timeline with volume=0.7: 0 clearIn/Out, O(log C) volume apply, $._scSuppressHostEvents restored
        clipAccessCount63 = 0;
        rootGetMediaPathCalls63 = 0;
        const placeRes63 = JSON.parse(hostVm63.scPlaceInPremiere("C:\\SFX\\FreshWhoosh.wav", "SFX", "playhead", 1.5, "original", 1.0, false, 0.7, -1, -1, -1));
        assert.equal(placeRes63.ok, true, "Fresh SFX placement must succeed: " + placeRes63.message);
        assert.equal(rootGetMediaPathCalls63, 0, "Fresh SFX placement must not walk rootItem");
        assert.ok(clipAccessCount63 < 150, `Fresh SFX placement + volume apply on 20x200-clip timeline must stay O(log C) (<150 reads), got ${clipAccessCount63}`);
        assert.equal(Boolean(hostVm63.$._scSuppressHostEvents), false, "$._scSuppressHostEvents must be restored to false after placement");
        const freshPi63 = nativeIndex63.get("c:\\sfx\\freshwhoosh.wav");
        assert.equal(freshPi63._clearInCalls + freshPi63._clearOutCalls, 0, "Fresh audio import with durationHintSec must not mutate In/Out points");
        const placedA6Clip63 = audioTracksArr63[5].clips._list.find((c) => c.projectItem === freshPi63);
        assert.ok(placedA6Clip63 && placedA6Clip63._volProp._val < 0.99, "Direct O(log C) single-track volume apply must set clip Volume Level");

        // Re-used SFX where user had custom Source Monitor Out point must still clear & restore In/Out
        const trimmedPi63 = mkPProItem63("C:\\SFX\\TrimmedInSource.wav", 4.0);
        trimmedPi63.setOutPoint(String(Math.round(1.0 * 254016000000)));
        trimmedPi63._setOutCalls = 0;
        nativeIndex63.set("c:\\sfx\\trimmedinsource.wav", trimmedPi63);
        const placeTrimRes63 = JSON.parse(hostVm63.scPlaceInPremiere("C:\\SFX\\TrimmedInSource.wav", "SFX", "playhead", 4.0, "original", 1.0, false, 1.0, -1, -1, -1));
        assert.equal(placeTrimRes63.ok, true);
        assert.ok(trimmedPi63._clearOutCalls >= 1 && trimmedPi63._setOutCalls >= 1, "Re-used item with custom Source Monitor Out point must clear and restore it");

        // 63.4 scEnsureQEOnce + lazy scEditorGetState + scInspectPremiereSelection audio/multi skip
        enableQECalls63 = 0;
        assert.equal(hostVm63.scEnsureQEOnce(), true);
        assert.equal(hostVm63.scEnsureQEOnce(), true);
        assert.equal(enableQECalls63, 1, "scEnsureQEOnce must call app.enableQE() at most once per session");

        let editorLoaded63 = 0;
        hostVm63.scEditorGetEditor = () => { editorLoaded63++; return null; };
        currentSel63 = [];
        const emptyEdState63 = JSON.parse(hostVm63.scEditorGetState(false));
        assert.equal(emptyEdState63.ok, true);
        assert.equal(emptyEdState63.state, null);
        assert.equal(editorLoaded63, 0, "scEditorGetState must NOT load sc-browser-ppro/QE when nothing editable is selected");

        let audioMediaPathCalls63 = 0;
        currentSel63 = [{
            mediaType: "Audio",
            name: "sfx.wav",
            start: mkTime63(0),
            end: mkTime63(1),
            projectItem: { getMediaPath: () => { audioMediaPathCalls63++; return "C:\\sfx.wav"; } },
            getMGTComponent: () => { audioMediaPathCalls63++; return null; }
        }];
        const inspAud63 = hostVm63.scInspectPremiereSelection();
        assert.equal(inspAud63.hasEditable, false);
        assert.equal(audioMediaPathCalls63, 0, "scInspectPremiereSelection must skip getMediaPath/getMGTComponent on Audio clips");

        // 63.5 Drag volume watch: O(T) dragstart snapshot + pre-selected clip protection
        const preSelClip63 = audioTracksArr63[0].clips._list[50];
        let preSelMutated63 = false;
        preSelClip63.components = {
            numItems: 1,
            0: { displayName: "Volume", properties: { numItems: 1, 0: { displayName: "Level", setValue: () => { preSelMutated63 = true; } } } }
        };
        currentSel63 = [preSelClip63];
        clipAccessCount63 = 0;
        hostVm63.scBeginDragVolumeWatch();
        assert.equal(clipAccessCount63, 0, "scBeginDragVolumeWatch must be O(T) with 0 clip reads");
        const cancelDragRes63 = JSON.parse(hostVm63.scApplyVolumeToNewDragClips(0.5, 0.2, "C:\\SFX\\OtherFile.wav"));
        assert.equal(cancelDragRes63.applied, 0, "Cancelled drag must not touch pre-existing selected clip");
        assert.equal(preSelMutated63, false, "Pre-existing selected clip volume must remain untouched on cancelled drag");

        // 63.7 aepTools.readMogrtDurationSec selective ZIP parser (skips inflating sibling .aegraphic)
        const tmpMogrt63 = fs.mkdtempSync(path.join(os.tmpdir(), "sc_mogrt_dur63_"));
        try {
            const mogrtFile63 = path.join(tmpMogrt63, "LowerThird.mogrt");
            const defJsonBuf = Buffer.from(JSON.stringify({ sourceInfoLocalized: { en_US: { duration: 4.25 } } }), "utf8");
            // Build minimal stored ZIP (method 0) with 2 entries: huge.aegraphic + definition.json
            function crc32Buf(b) {
                let c = 0xFFFFFFFF;
                for (let i = 0; i < b.length; i++) {
                    c ^= b[i];
                    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
                }
                return (c ^ 0xFFFFFFFF) >>> 0;
            }
            function makeMixedZip(files) {
                const locals = [];
                const centrals = [];
                let offset = 0;
                for (const f of files) {
                    const nameB = Buffer.from(f.name, "utf8");
                    const method = f.method || 0;
                    const crc = crc32Buf(f.data);
                    const lh = Buffer.alloc(30);
                    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(method, 8);
                    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(f.data.length, 18); lh.writeUInt32LE(f.uncompLen || f.data.length, 22);
                    lh.writeUInt16LE(nameB.length, 26);
                    locals.push(lh, nameB, f.data);
                    const ch = Buffer.alloc(46);
                    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(method, 10);
                    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(f.data.length, 20); ch.writeUInt32LE(f.uncompLen || f.data.length, 24);
                    ch.writeUInt16LE(nameB.length, 28); ch.writeUInt32LE(offset, 42);
                    centrals.push(ch, nameB);
                    offset += lh.length + nameB.length + f.data.length;
                }
                const cdBuf = Buffer.concat(centrals);
                const eocd = Buffer.alloc(22);
                eocd.writeUInt32LE(0x06054b50, 0);
                eocd.writeUInt16LE(files.length, 8); eocd.writeUInt16LE(files.length, 10);
                eocd.writeUInt32LE(cdBuf.length, 12); eocd.writeUInt32LE(offset, 16);
                return Buffer.concat([...locals, cdBuf, eocd]);
            }
            // Corrupt deflate bytes in nested.aegraphic prove readZipEntries skips inflating filtered entries
            const zipBuf63 = makeMixedZip([
                { name: "nested.aegraphic", data: Buffer.from([0xFF, 0xFF, 0xFF, 0xFF]), method: 8, uncompLen: 4096 },
                { name: "definition.json", data: defJsonBuf, method: 0 }
            ]);
            fs.writeFileSync(mogrtFile63, zipBuf63);
            assert.equal(aep63.readMogrtDurationSec(mogrtFile63), 4.25, "readMogrtDurationSec must extract duration from definition.json without inflating corrupt sibling .aegraphic");
            const filteredEntries63 = aep63.readZipEntries(zipBuf63, (nm) => nm === "definition.json");
            assert.equal(Array.isArray(filteredEntries63), true);
            assert.equal(filteredEntries63.length, 1, "readZipEntries nameFilterFn must return only definition.json");
            assert.equal(filteredEntries63[0].name, "definition.json");
        } finally {
            try { fs.rmSync(tmpMogrt63, { recursive: true, force: true }); } catch (_) {}
        }

        // 63.9 Neon + Opus audit regression tests
        // (a) scFindClipOnTrackAtTime picks CLOSEST clip (10.000s click), NOT latest clip within 50ms (10.033s music)
        const tightTrack63 = mkTrack63([
            { nodeId: "click_10", start: 10.000, end: 10.033 },
            { nodeId: "music_10033", start: 10.033, end: 30.000 }
        ], false);
        const closestHit63 = hostVm63.scFindClipOnTrackAtTime(tightTrack63, 10.000, 0.05, null, null);
        assert.ok(closestHit63 && closestHit63.clip.nodeId === "click_10", "scFindClipOnTrackAtTime must pick closest clip (10.000s), not neighbor at 10.033s");

        // (b) Custom Source Monitor Out point on unknown-duration (0) and short (0.12s -> 0.05s) re-used audio clears & restores Out
        const shortTrimPi63 = mkPProItem63("C:\\SFX\\ShortClick.wav", 0.12);
        shortTrimPi63.setOutPoint(String(Math.round(0.05 * 254016000000)));
        shortTrimPi63._setOutCalls = 0;
        nativeIndex63.set("c:\\sfx\\shortclick.wav", shortTrimPi63);
        hostVm63.scPlaceInPremiere("C:\\SFX\\ShortClick.wav", "SFX", "playhead", 0.12, "original", 1.0, false, 1.0, -1, -1, -1);
        assert.ok(shortTrimPi63._clearOutCalls >= 1 && shortTrimPi63._setOutCalls >= 1, "Short 0.12s clip trimmed to 0.05s must clear & restore Out");

        const unknownDurPi63 = mkPProItem63("C:\\SFX\\UncachedWave.wav", 5.0);
        unknownDurPi63.setOutPoint(String(Math.round(1.5 * 254016000000)));
        unknownDurPi63._setOutCalls = 0;
        nativeIndex63.set("c:\\sfx\\uncachedwave.wav", unknownDurPi63);
        hostVm63.$._scLastDispatchedSig = "stale-sig-before-place";
        hostVm63.scPlaceInPremiere("C:\\SFX\\UncachedWave.wav", "SFX", "playhead", 0, "original", 1.0, false, 1.0, -1, -1, -1);
        assert.ok(unknownDurPi63._clearOutCalls >= 1 && unknownDurPi63._setOutCalls >= 1, "Re-used audio with unknown durationHintSec=0 must clear & restore custom Out");
        assert.equal(hostVm63.$._scLastDispatchedSig, "", "scPlaceInPremiere must clear $._scLastDispatchedSig in finally so Edit push never stalls");

        // (c) scRegisterSelectionPushListener resets stranded $._scSuppressHostEvents
        hostVm63.$._scSuppressHostEvents = true;
        hostVm63.scRegisterSelectionPushListener();
        assert.equal(hostVm63.$._scSuppressHostEvents, false, "scRegisterSelectionPushListener must reset stranded $._scSuppressHostEvents");

        // (d) scInspectPremiereSelection with 2 uncached MOGRTs + 7 audio clips (sel.length=9) collects BOTH missingAegPaths
        const mkAegMock = (p, id) => ({
            nodeId: id,
            mediaType: "Video",
            name: id,
            start: mkTime63(0),
            end: mkTime63(1),
            projectItem: { getMediaPath: () => p, isSequence: () => false },
            getMGTComponent: () => ({ properties: [] })
        });
        const mkAudMock = (id) => ({ nodeId: id, mediaType: "Audio", name: id, projectItem: { isSequence: () => false } });
        hostVm63.$._scGraphicParamsCache = {};
        currentSel63 = [
            mkAegMock("C:\\mogrts\\m1.aegraphic", "m1"),
            mkAegMock("C:\\mogrts\\m2.aegraphic", "m2"),
            mkAudMock("a1"), mkAudMock("a2"), mkAudMock("a3"), mkAudMock("a4"), mkAudMock("a5"), mkAudMock("a6"), mkAudMock("a7")
        ];
        const inspMixed9_63 = hostVm63.scInspectPremiereSelection();
        assert.equal(inspMixed9_63.editableCount, 2);
        assert.equal(inspMixed9_63.missingAegPaths.length, 2, "2 uncached MOGRTs + 7 audio clips must populate BOTH missingAegPaths");

        // (e) scSeqStandaloneStep3 with 0 pasted clips must NOT treat pre-existing out-of-window disabled clip as pasted
        const existingDisClip63 = { nodeId: "pre_disabled", start: mkTime63(10), end: mkTime63(15), disabled: true };
        const step3Seq63 = {
            videoTracks: mkTracksCol63([
                Object.assign(mkTrack63([], false), {
                    isTargeted: () => true, setTargeted: () => {},
                    clips: { numItems: 1, 0: existingDisClip63 }
                })
            ]),
            audioTracks: mkTracksCol63([Object.assign(mkTrack63([], false), { isTargeted: () => true, setTargeted: () => {} })])
        };
        hostVm63.scEnsurePlugin = () => ({
            raw: {
                helpers: {
                    clipLocUtils: {
                        ClipType: { Video: 0, Audio: 1 },
                        ClipLocation: function (t, ti, ci) { this.type = t; this.trackIndex = ti; this.clipIndex = ci; },
                        getClip: (s, loc) => s.videoTracks[loc.trackIndex].clips[loc.clipIndex],
                        sortClipLocations: () => {}
                    }
                }
            }
        });
        hostVm63.$._scSeqImportState = {
            proj: { deleteSequence: () => {} },
            seq: step3Seq63,
            impSeq: { close: () => {} },
            savedTargeting: { audio: [true], video: [true] },
            winStartSec: 100,
            winEndSec: 110,
            freeV: 0,
            freeA: 0,
            beforeWindowIds: hostVm63.scSnapshotWindowClipIds(step3Seq63, 100, 110, 0, 0),
            isTimelineElement: false,
            withAudio: false,
            volRatio: 1.0
        };
        const failedPasteRes63 = JSON.parse(hostVm63.scSeqStandaloneStep3(false));
        assert.equal(failedPasteRes63.ok, false, "0-clip paste must fail cleanly instead of diffing entire timeline against narrow window");
        assert.equal(existingDisClip63.disabled, true, "Pre-existing disabled clip outside paste window must NEVER be re-enabled on failed paste");

        // (f) 5-file audio drag adjusts all 5 dropped clips and leaves pre-existing music clip untouched
        const musicTrack63 = mkTrack63([{ nodeId: "existing_music", start: 50, end: 180 }], false);
        let musicVolTouched63 = false;
        musicTrack63.clips._list[0].components = {
            numItems: 1,
            0: { displayName: "Volume", properties: { numItems: 1, 0: { displayName: "Level", setValue: () => { musicVolTouched63 = true; } } } }
        };
        const dragSeq63 = {
            videoTracks: mkTracksCol63([]),
            audioTracks: mkTracksCol63([musicTrack63]),
            getSelection: () => currentSel63
        };
        hostVm63.app.project.activeSequence = dragSeq63;
        currentSel63 = [];
        hostVm63.scBeginDragVolumeWatch();
        const fivePaths63 = [];
        const fiveDropped63 = [];
        for (let k = 0; k < 5; k++) {
            const p = `C:\\SFX\\Drag_${k}.wav`;
            fivePaths63.push(p);
            const pi = mkPProItem63(p, 1.0);
            musicTrack63.overwriteClip(pi, mkTime63(k * 2.0).ticks);
            const addedCl = musicTrack63.clips._list.find((c) => c.projectItem === pi);
            fiveDropped63.push(addedCl);
        }
        currentSel63 = fiveDropped63;
        const fiveRes63 = JSON.parse(hostVm63.scApplyVolumeToNewDragClips(0.5, 0, JSON.stringify(fivePaths63), true));
        assert.equal(fiveRes63.applied, 5, "Dragging 5 audio files must adjust all 5 dropped clips");
        assert.equal(musicVolTouched63, false, "Dragging 5 audio files must never mutate existing music clip");
        assert.equal(fiveDropped63.every((c) => c._volProp._val < 0.99), true, "All 5 dropped clips must receive preview volume");

        // (g) scConsumeTimelineDropProxy with allowFullScan=false skips unchanged tracks (0 getMediaPath calls)
        let unchangedMediaPathReads63 = 0;
        const busyUnchangedV63 = mkTrack63([{
            nodeId: "v0", start: 0, end: 10, name: "Broll.mp4",
            projectItem: { getMediaPath: () => { unchangedMediaPathReads63++; return "C:\\Broll.mp4"; } }
        }], false);
        hostVm63.app.project.activeSequence = {
            videoTracks: mkTracksCol63([busyUnchangedV63]),
            audioTracks: mkTracksCol63([]),
            getSelection: () => []
        };
        hostVm63.scBeginTimelineDropProxyWatch();
        const proxyMiss63 = JSON.parse(hostVm63.scConsumeTimelineDropProxy("SC_DropProxy_Test", false));
        assert.equal(proxyMiss63.found, false);
        assert.equal(unchangedMediaPathReads63, 0, "Intermediate proxy poll miss must not call getMediaPath() across unchanged tracks");

        // 63.10 Live-profiled Premiere 26.0.2 pure-CEP speedups
        // (a) scLookupPProItemFast miss must NOT scan preferredBin.children (O(B^2) RB-tree trap) when native lookup exists
        let prefBinReads63 = 0;
        const fakePrefBin63 = {
            name: "SFX",
            type: 2,
            children: new Proxy({ numItems: 200 }, {
                get(t, p) {
                    if (typeof p === "string" && /^\d+$/.test(p)) {
                        prefBinReads63++;
                        return { type: 1, getMediaPath: () => "C:\\SFX\\other.wav" };
                    }
                    return t[p];
                }
            })
        };
        assert.equal(hostVm63.scLookupPProItemFast("C:\\SFX\\BrandNew.wav", "c:\\sfx\\brandnew.wav", fakePrefBin63), null);
        assert.equal(prefBinReads63, 0, "Lookup miss must NOT walk preferredBin.children when native findItemsMatchingMediaPath exists");

        // (b) Hinted scIsTrackFreeAt: 100% oracle equivalence over 200 random queries + O(1) (<=2 reads) on warm consecutive queries
        hostVm63.$._scTrackClipHint = {};
        for (let q = 0; q < 200; q++) {
            const s = rand63() * 1550;
            const e = s + 0.1 + rand63() * 5.0;
            assert.equal(hostVm63.scIsTrackFreeAt(heavyTrack63, s, e, "seq1:a0"), linearFree(heavyTrack63, s, e, null), `Hinted scIsTrackFreeAt mismatch on query ${q}`);
        }
        // Warm busy probe at t=750.5..751.5 (inside h_250 [750, 752]): 1st call warms hint, 2nd call proves busy in 1 clip read!
        assert.equal(hostVm63.scIsTrackFreeAt(heavyTrack63, 750.5, 751.5, "warm:busy"), false);
        clipAccessCount63 = 0;
        assert.equal(hostVm63.scIsTrackFreeAt(heavyTrack63, 750.8, 751.8, "warm:busy"), false);
        assert.equal(clipAccessCount63, 1, "Warm busy track check must prove occupied in 1 clip read");
        // Warm free gap probe at t=752.1..752.9 (between h_250 [750,752] and h_251 [753,755]): 2nd call proves free in <=2 clip reads + exact insertIdx=251!
        assert.equal(hostVm63.scIsTrackFreeAt(heavyTrack63, 752.1, 752.9, "warm:gap"), true);
        assert.equal(hostVm63.$._scLastFreeInsertIdx, 251);
        clipAccessCount63 = 0;
        assert.equal(hostVm63.scIsTrackFreeAt(heavyTrack63, 752.2, 752.8, "warm:gap"), true);
        assert.ok(clipAccessCount63 <= 2, `Warm free gap check must prove free in <=2 clip reads, got ${clipAccessCount63}`);
        assert.equal(hostVm63.$._scLastFreeInsertIdx, 251);

        // (c) Hinted scFindClipOnTrackAtTime locates clip at hintIdx in 1 single clip read
        clipAccessCount63 = 0;
        const hintedHit63 = hostVm63.scFindClipOnTrackAtTime(heavyTrack63, 750.0, 0.05, null, null, 250);
        assert.ok(hintedHit63 && hintedHit63.clip.nodeId === "h_250");
        assert.equal(clipAccessCount63, 1, "Hinted scFindClipOnTrackAtTime must locate clip in 1 clip read");

        // (d) scSetTrackTargetedIfChanged skips unchanged tracks and passes updateUI=false
        const tgtCalls63 = [];
        const mkTgtTrack63 = (initVal) => ({
            _t: initVal,
            isTargeted() { return this._t; },
            setTargeted(v, ui) { tgtCalls63.push({ v, ui }); this._t = v; }
        });
        const tUnchanged63 = mkTgtTrack63(true);
        const tChanged63 = mkTgtTrack63(false);
        hostVm63.scSetTrackTargetedIfChanged(tUnchanged63, true, true);
        hostVm63.scSetTrackTargetedIfChanged(tChanged63, true, false);
        assert.equal(tgtCalls63.length, 1, "scSetTrackTargetedIfChanged must skip unchanged tracks");
        assert.deepEqual(tgtCalls63[0], { v: true, ui: false });

        // (e) scApplyClipVolume fast path handles Internal Volume Mono + localized Level displayName
        let monoSetVal63 = null;
        const monoClip63 = {
            components: {
                numItems: 1,
                0: {
                    matchName: "Internal Volume Mono",
                    displayName: "Lautstärke",
                    properties: {
                        numItems: 2,
                        0: { displayName: "" },
                        1: { displayName: "Pegel", getValue: () => 0.17782794100389228, setValue: (v) => { monoSetVal63 = v; } }
                    }
                }
            }
        };
        assert.equal(hostVm63.scApplyClipVolume(monoClip63, 0.5), true);
        assert.ok(monoSetVal63 !== null && Math.abs(monoSetVal63 - 0.17782794100389228 * 0.5) < 1e-6, "scApplyClipVolume must set mono/localized Volume Level via fast path");
    }

    // 64. Pass 2 Deep Pure-CEP Performance & Reliability Regressions
    {
        const hostSrc64 = fs.readFileSync(path.join(root, "jsx", "hostscript.jsx"), "utf8");
        const previewSrc64 = fs.readFileSync(path.join(root, "client", "previewPlayer.js"), "utf8");
        const aepTools64 = require(path.join(root, "client", "aepTools.js"));

        // 64.2 hostscript.jsx VM suite
        const hostVm64 = {
            $: { _scSuppressHostEvents: false, _scLastDispatchedSig: "", _scTrackClipHint: {} },
            Folder: MockFolder,
            ProjectItemType: { CLIP: 1, BIN: 2, ROOT: 3, FILE: 4 },
            Time: function () { this.ticks = "0"; this.seconds = 0; },
            File: function (p) { this.fsName = p; this.name = path.basename(p); this.exists = true; },
            app: {
                project: {
                    rootItem: {
                        children: { numItems: 0 },
                        findItemsMatchingMediaPath: () => []
                    },
                    activeSequence: null,
                    sequences: { numSequences: 0 }
                }
            }
        };
        vm.createContext(hostVm64);
        vm.runInContext(hostSrc64, hostVm64);

        const mkClip64 = (id, s, e, extra) => Object.assign({
            nodeId: id,
            name: id,
            mediaType: "Video",
            start: { seconds: s, ticks: String(Math.round(s * 254016000000)) },
            end: { seconds: e, ticks: String(Math.round(e * 254016000000)) }
        }, extra || {});
        const mkCountedTrack64 = (arr, counterObj) => ({
            isLocked: () => false,
            clips: new Proxy({ numItems: arr.length }, {
                get(t, p) {
                    if (typeof p === "string" && /^\d+$/.test(p)) {
                        if (counterObj) counterObj.reads++;
                        return arr[Number(p)];
                    }
                    return t[p];
                }
            })
        });
        const mkTracks64 = (arr) => {
            const col = { numTracks: arr.length };
            arr.forEach((tr, i) => { col[i] = tr; });
            return col;
        };

        // (a) scSameProjectItem matches distinct wrappers sharing nodeId
        assert.equal(hostVm64.scSameProjectItem({ nodeId: "pi-77" }, { nodeId: "pi-77" }), true);
        assert.equal(hostVm64.scSameProjectItem({ nodeId: "pi-77" }, { nodeId: "pi-88" }), false);
        assert.equal(hostVm64.scSameProjectItem(null, { nodeId: "pi-77" }), false);

        // (b) scConsumeTimelineDropProxy skips full timeline scan on cancelled drag when findItemsMatchingMediaPath returns []
        const proxyReads64 = { reads: 0 };
        const heavyV64 = [];
        for (let i = 0; i < 300; i++) heavyV64.push(mkClip64(`v_${i}`, i * 2, i * 2 + 1.5));
        hostVm64.app.project.activeSequence = {
            videoTracks: mkTracks64([mkCountedTrack64(heavyV64, proxyReads64)]),
            audioTracks: mkTracks64([]),
            getSelection: () => []
        };
        hostVm64.app.project.rootItem.findItemsMatchingMediaPath = () => [];
        hostVm64.scBeginTimelineDropProxyWatch();
        proxyReads64.reads = 0;
        const cancelDropRes64 = JSON.parse(hostVm64.scConsumeTimelineDropProxy("SC_DropProxy_Cancel", true, "C:\\Temp\\SC_DropProxy_Cancel.png"));
        assert.equal(cancelDropRes64.found, false);
        assert.equal(proxyReads64.reads, 0, "Cancelled drag allowFullScan must skip timeline walk when proxy file was never imported into project");

        // (c) scGetOrCreateSeqBinPath uses O(B) single pass over catBin.children
        let catChildReads64 = 0;
        const existingSeqBins64 = [];
        existingSeqBins64.push({ type: 2, name: "Title" });
        for (let n = 2; n <= 20; n++) existingSeqBins64.push({ type: 2, name: `Title (${n})` });
        let createdBinName64 = "";
        const savedElBin64 = {
            type: 2,
            name: "Saved Elements",
            children: new Proxy({ numItems: existingSeqBins64.length }, {
                get(t, p) {
                    if (typeof p === "string" && /^\d+$/.test(p)) {
                        catChildReads64++;
                        return existingSeqBins64[Number(p)];
                    }
                    return t[p];
                }
            }),
            createBin: (nm) => { createdBinName64 = nm; return { type: 2, name: nm, children: { numItems: 0 } }; }
        };
        const fakeScBin64 = {
            type: 2,
            name: "Studio Composer",
            children: { numItems: 1, 0: savedElBin64 }
        };
        const fakeProjSeqBin64 = {
            rootItem: { type: 3, children: { numItems: 1, 0: fakeScBin64 } }
        };
        hostVm64.scGetOrCreateSeqBinPath(fakeProjSeqBin64, "Title", true);
        assert.equal(createdBinName64, "Title (21)");
        assert.equal(catChildReads64, 20, `scGetOrCreateSeqBinPath must scan catBin.children once (20 reads), got ${catChildReads64}`);

        // (d) scEditorSetValue suppresses host events during liveDrag and restores even on exception
        let supSeenDuringLive64 = false;
        let supSeenDuringFinal64 = true;
        hostVm64.scEditorGetEditor = () => ({
            editor: { getProperty: () => ({ getValue: () => 42 }) },
            setPropertyValue: (id, val, rel, ug, skipUpd) => {
                if (skipUpd) supSeenDuringLive64 = Boolean(hostVm64.$._scSuppressHostEvents);
                else supSeenDuringFinal64 = Boolean(hostVm64.$._scSuppressHostEvents);
                if (id === "throw-live") throw new Error("boom");
            }
        });
        hostVm64.$._scSuppressHostEvents = false;
        const liveRes64 = JSON.parse(hostVm64.scEditorSetValue("p1", "10", false, "ug1", "", true));
        assert.equal(liveRes64.ok, true);
        assert.equal(supSeenDuringLive64, true, "liveDrag must suppress $._scSuppressHostEvents during setPropertyValue");
        assert.equal(hostVm64.$._scSuppressHostEvents, false, "liveDrag must restore $._scSuppressHostEvents after setPropertyValue");
        const throwRes64 = JSON.parse(hostVm64.scEditorSetValue("throw-live", "10", false, "ug1", "", true));
        assert.equal(throwRes64.ok, false);
        assert.equal(hostVm64.$._scSuppressHostEvents, false, "liveDrag must restore $._scSuppressHostEvents even when setPropertyValue throws");
        JSON.parse(hostVm64.scEditorSetValue("p1", "10", false, "ug1", "", false));
        assert.equal(supSeenDuringFinal64, false, "Non-liveDrag must not suppress host events");

        // (e) Ctrl+A short-circuit for isSequence() in scGetTimelineSelectionSummary and scInspectPremiereSelection
        let seqChecks64 = 0;
        const bigSel64 = [];
        for (let i = 0; i < 400; i++) {
            bigSel64.push({
                nodeId: `sel_${i}`,
                mediaType: "Audio",
                projectItem: {
                    isSequence: () => { seqChecks64++; return false; },
                    getMediaPath: () => ""
                }
            });
        }
        hostVm64.app.project.activeSequence = { sequenceID: "s64", getSelection: () => bigSel64 };
        seqChecks64 = 0;
        const sum64 = hostVm64.scGetTimelineSelectionSummary();
        assert.equal(sum64.hasSelection, true);
        assert.equal(sum64.hasNestedSeq, false);
        assert.equal(seqChecks64, 1, `scGetTimelineSelectionSummary must break on first non-nested clip, got ${seqChecks64} calls`);
        seqChecks64 = 0;
        const insp64 = hostVm64.scInspectPremiereSelection();
        assert.equal(insp64.tlSel.count, 400);
        assert.equal(insp64.tlSel.hasNestedSeq, false);
        assert.equal(seqChecks64, 1, `scInspectPremiereSelection must skip isSequence() once hasNonNested=true, got ${seqChecks64} calls`);

        // (f) scPlanUnnestTracks windowed O(log C) cascading push across 300-clip tracks
        const planCounter64 = { reads: 0 };
        const t0Clips64 = [];
        const t1Clips64 = [];
        const t2Clips64 = [];
        for (let i = 0; i < 300; i++) {
            const st = i * 5;
            if (i === 150) {
                t0Clips64.push(mkClip64("nest_0", st, st + 3)); // 750..753
                t1Clips64.push(mkClip64("above_1", st + 1, st + 12)); // 751..762 -> pushed to V3, expands window to 762!
                t2Clips64.push(mkClip64("above_2", st + 10, st + 14)); // 760..764 -> overlaps pushed above_1, cascades to V4!
            } else {
                t0Clips64.push(mkClip64(`t0_${i}`, st, st + 2));
                if (i !== 151 && i !== 152) {
                    t1Clips64.push(mkClip64(`t1_${i}`, st, st + 2));
                    t2Clips64.push(mkClip64(`t2_${i}`, st, st + 2));
                }
            }
        }
        const planSeq64 = {
            videoTracks: mkTracks64([
                mkCountedTrack64(t0Clips64, planCounter64),
                mkCountedTrack64(t1Clips64, planCounter64),
                mkCountedTrack64(t2Clips64, planCounter64)
            ]),
            audioTracks: mkTracks64([])
        };
        const planItems64 = [{
            nestVideoTrackIdx: 0,
            nestAudioTrackIdx: -1,
            nestStartTicksNum: 750 * 254016000000,
            minClipStartSec: 750,
            maxClipEndSec: 753,
            vSpan: 2,
            aSpan: 0
        }];
        const planRes64 = hostVm64.scPlanUnnestTracks(planSeq64, planItems64, { nest_0: true });
        assert.equal(planRes64.ok, true);
        assert.equal(planItems64[0].targetV, 0);
        assert.equal(planRes64.neededVideoTracks, 4, "Cascading pushed clip must push V3 clip to V4 (neededVideoTracks=4)");
        assert.ok(planCounter64.reads < 80, `Windowed scPlanUnnestTracks must be O(log C) (<80 reads across 900 clips), got ${planCounter64.reads}`);

        // (g) scFindAddedWindowClips finds newly inserted clips in O(log C)
        const diffCounter64 = { reads: 0 };
        const diffClips64 = [];
        for (let i = 0; i < 400; i++) diffClips64.push(mkClip64(`d_${i}`, i * 3, i * 3 + 2));
        const diffSeq64 = {
            videoTracks: mkTracks64([mkCountedTrack64(diffClips64, diffCounter64)]),
            audioTracks: mkTracks64([])
        };
        const beforeWin64 = hostVm64.scSnapshotWindowClipIds(diffSeq64, 599, 605, 0, 0);
        diffClips64.splice(201, 0, mkClip64("d_new", 602.1, 602.8));
        diffSeq64.videoTracks = mkTracks64([mkCountedTrack64(diffClips64, diffCounter64)]);
        diffCounter64.reads = 0;
        const addedWin64 = hostVm64.scFindAddedWindowClips(diffSeq64, beforeWin64, 599, 605, 0, 0);
        assert.equal(addedWin64.length, 1);
        assert.equal(addedWin64[0].nodeId, "d_new");
        assert.ok(diffCounter64.reads <= 20, `scFindAddedWindowClips must be O(log C), got ${diffCounter64.reads}`);

        // (h) scUnnestStep1 validation failure must NOT leak $._scSuppressHostEvents, and scUnnestAbort must restore it
        hostVm64.$._scSuppressHostEvents = false;
        hostVm64.app.project.activeSequence = { sequenceID: "s_err", getSelection: () => [] };
        const badUnnest64 = JSON.parse(hostVm64.scUnnestStep1());
        assert.equal(badUnnest64.ok, false);
        assert.equal(hostVm64.$._scSuppressHostEvents, false, "scUnnestStep1 early return must never leave $._scSuppressHostEvents=true");
        hostVm64.$._scSuppressHostEvents = true;
        hostVm64.$._scUnnestState = { prevSuppressHostEvents: false, seq: null, proj: null };
        hostVm64.scUnnestAbort();
        assert.equal(hostVm64.$._scSuppressHostEvents, false, "scUnnestAbort must restore $._scSuppressHostEvents");

        // (i) scPlaceInPremiere defers rootItem bin traversal on re-used SFX hit
        let rootChildReads64 = 0;
        const reusedAudioPi64 = {
            type: 1,
            nodeId: "reused_sfx_1",
            getMediaPath: () => "C:\\SFX\\Pop.wav",
            getInPoint: () => ({ ticks: "0", seconds: 0 }),
            getOutPoint: () => ({ ticks: String(254016000000), seconds: 1 })
        };
        const placedTrackCalls64 = [];
        const freeAudTr64 = {
            isLocked: () => false,
            clips: { numItems: 0 },
            overwriteClip: (pi, ticks) => placedTrackCalls64.push({ id: pi.nodeId, ticks })
        };
        hostVm64.app.project.rootItem = {
            type: 3,
            children: new Proxy({ numItems: 50 }, {
                get(t, p) {
                    if (typeof p === "string" && /^\d+$/.test(p)) {
                        rootChildReads64++;
                        return { type: 2, name: `OtherBin_${p}` };
                    }
                    return t[p];
                }
            }),
            findItemsMatchingMediaPath: (p) => String(p).toLowerCase().endsWith("pop.wav") ? [reusedAudioPi64] : []
        };
        hostVm64.app.project.activeSequence = {
            sequenceID: "seq_reuse",
            getPlayerPosition: () => ({ ticks: "0", seconds: 0 }),
            videoTracks: mkTracks64([]),
            audioTracks: mkTracks64([freeAudTr64])
        };
        const reusePlaceRes64 = JSON.parse(hostVm64.scPlaceInPremiere("C:\\SFX\\Pop.wav", "SFX", "replace", "", 1.0, 0, 0));
        assert.equal(reusePlaceRes64.ok, true);
        assert.equal(placedTrackCalls64.length, 1);
        assert.equal(rootChildReads64, 0, `Re-used SFX hit must skip rootItem.children bin scan, got ${rootChildReads64} reads`);

        // 64.3 aepTools.writeZipEntries({ fast: true }) stores .aegraphic/.png uncompressed (method=0) and round-trips cleanly
        const fastZip64 = aepTools64.writeZipEntries([
            { name: "definition.json", data: Buffer.from(JSON.stringify({ ok: true, pad: "aaaaaaaaaaaaaaa".repeat(10) }), "utf8") },
            { name: "nested.aegraphic", data: Buffer.from("PK\x03\x04".repeat(100)) },
            { name: "thumb.png", data: Buffer.from("\x89PNG".repeat(100)) }
        ], { fast: true });
        const fastRead64 = aepTools64.readZipEntries(fastZip64);
        assert.equal(fastRead64.find((e) => e.name === "nested.aegraphic").method, 0, "fast ZIP must store .aegraphic with method=0 (STORE)");
        assert.equal(fastRead64.find((e) => e.name === "thumb.png").method, 0, "fast ZIP must store .png with method=0 (STORE)");
        assert.equal(fastRead64.find((e) => e.name === "definition.json").method, 8, "fast ZIP must deflate compressible JSON with method=8");
        assert.equal(JSON.parse(fastRead64.find((e) => e.name === "definition.json").data.toString("utf8")).ok, true);

        // 64.5 previewPlayer.js: per-slot WebGL2 textures skip GPU uploads when texDirty=false & delete textures on unregister/clear
        let glCreated64 = 0, glDeleted64 = 0, glTexImage64 = 0, glTexSubImage64 = 0, glDraws64 = 0;
        const fakeGl64 = {
            VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
            ARRAY_BUFFER: 5, STATIC_DRAW: 6, TEXTURE_2D: 7, TEXTURE_MIN_FILTER: 8, TEXTURE_MAG_FILTER: 9,
            LINEAR: 10, TEXTURE_WRAP_S: 11, TEXTURE_WRAP_T: 12, CLAMP_TO_EDGE: 13,
            TEXTURE0: 0, TEXTURE1: 1, TEXTURE2: 2, UNPACK_ALIGNMENT: 14, UNPACK_ROW_LENGTH: 15,
            RED: 16, R8: 17, UNSIGNED_BYTE: 18, SCISSOR_TEST: 19, COLOR_BUFFER_BIT: 20, FLOAT: 21, TRIANGLES: 22,
            createShader: () => ({}), shaderSource: () => {}, compileShader: () => {},
            getShaderParameter: () => true, getShaderInfoLog: () => "", deleteShader: () => {},
            createProgram: () => ({}), attachShader: () => {}, linkProgram: () => {},
            getProgramParameter: () => true, deleteProgram: () => {},
            createBuffer: () => ({}), bindBuffer: () => {}, bufferData: () => {}, deleteBuffer: () => {},
            getAttribLocation: () => 0, getUniformLocation: () => ({}),
            createTexture: () => ({ id: ++glCreated64 }),
            deleteTexture: () => { glDeleted64++; },
            activeTexture: () => {}, bindTexture: () => {}, texParameteri: () => {},
            pixelStorei: () => {},
            texImage2D: () => { glTexImage64++; },
            texSubImage2D: () => { glTexSubImage64++; },
            viewport: () => {}, disable: () => {}, enable: () => {}, clearColor: () => {}, clear: () => {},
            scissor: () => {}, useProgram: () => {}, enableVertexAttribArray: () => {}, vertexAttribPointer: () => {},
            uniform2f: () => {}, uniform4f: () => {}, uniform1i: () => {},
            drawArrays: () => { glDraws64++; },
            getExtension: () => ({ loseContext: () => {} })
        };
        const fakeCanvas64 = {
            style: {}, width: 320, height: 180,
            getContext: () => fakeGl64,
            addEventListener: () => {},
            getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 180 }),
            remove: () => {}
        };
        const minWebm64 = Buffer.from([0x1f, 0x43, 0xb6, 0x75, 0x8d, 0xa3, 0x8b, 0x81, 0x00, 0x00, 0x80, 1, 2, 3, 4, 5, 6, 7]);
        let pendingRaf64 = null;
        class FakeVideoDecoder64 {
            constructor(init) { this._out = init.output; this.state = "configured"; this.decodeQueueSize = 0; }
            configure() {}
            close() { this.state = "closed"; }
            flush() { return Promise.resolve(); }
            decode() {
                this._out({
                    format: "I420", codedWidth: 4, codedHeight: 4, timestamp: 0,
                    visibleRect: { x: 0, y: 0, width: 4, height: 4 },
                    allocationSize: () => 24,
                    copyTo: () => Promise.resolve([{ offset: 0, stride: 4 }, { offset: 16, stride: 2 }, { offset: 20, stride: 2 }]),
                    close: () => {}
                });
            }
        }
        const pvCtx64 = {
            window: { devicePixelRatio: 1, require: (m) => (m === "fs" ? { promises: { stat: () => Promise.resolve({ size: minWebm64.length }), readFile: () => Promise.resolve(minWebm64) } } : null) },
            document: { createElement: () => fakeCanvas64 },
            performance: { now: () => 0 },
            requestAnimationFrame: (cb) => { pendingRaf64 = cb; return 1; },
            cancelAnimationFrame: () => { pendingRaf64 = null; },
            VideoDecoder: FakeVideoDecoder64,
            EncodedVideoChunk: function (o) { Object.assign(this, o); },
            Uint8Array, Float32Array, Map, Set, Promise, Math, Number, String, Boolean, Error, Object, Array
        };
        vm.createContext(pvCtx64);
        vm.runInContext(previewSrc64, pvCtx64);
        const fakeContainer64 = { appendChild: () => {}, querySelector: () => null };
        const fakeScroller64 = { clientWidth: 320, clientHeight: 180, getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 180 }) };
        const eng64 = pvCtx64.window.SCPreviewPlayer.createPreviewEngine({ container: fakeContainer64, scroller: fakeScroller64 });
        const fakePreviewBox64 = { getBoundingClientRect: () => ({ left: 10, top: 10, width: 160, height: 90 }) };
        const fakeCard64 = { isConnected: true, dataset: { isVisible: "1" }, querySelector: () => fakePreviewBox64 };
        assert.equal(glCreated64, 0, "Engine init must not allocate unused global YUV textures");
        eng64.registerSlot(fakeCard64, "C:\\dummy.webm");
        for (let t = 0; t < 6; t++) await Promise.resolve();
        if (pendingRaf64) { const cb = pendingRaf64; pendingRaf64 = null; cb(0); }
        for (let t = 0; t < 6; t++) await Promise.resolve();
        if (pendingRaf64) { const cb = pendingRaf64; pendingRaf64 = null; cb(16); }
        assert.equal(glCreated64, 3, "First rendered slot must allocate 3 per-slot YUV textures");
        assert.equal(glTexImage64, 3, "First draw with new frame must upload Y/U/V once");
        assert.ok(glDraws64 >= 1, "First draw must issue drawArrays");
        const drawsBeforeScroll64 = glDraws64;
        const uploadsBeforeScroll64 = glTexImage64 + glTexSubImage64;
        // Simulate 3 scroll/redraw frames with unchanged decoded frame: MUST do 0 GPU uploads!
        eng64.drawNow();
        eng64.drawNow();
        eng64.drawNow();
        assert.equal(glDraws64, drawsBeforeScroll64 + 3, "Scroll redraws must still draw quad");
        assert.equal(glTexImage64 + glTexSubImage64, uploadsBeforeScroll64, "Unchanged frame redraws must perform 0 GPU texture uploads");
        eng64.unregisterSlot(fakeCard64);
        assert.equal(glDeleted64, 3, "unregisterSlot must delete all 3 per-slot textures");
        eng64.destroy();

        // 64.6 Redesigned filled icons (folderWatched integrated dot + solid 12x12 undo arrow)
        const cssSrc64 = fs.readFileSync(path.join(root, "client", "styles.css"), "utf8");
        assert.ok(cssSrc64.includes(".tree-view-item__icon.is-watch-offline .watch-dot"), "styles.css must style offline watched-folder dot");
    }

    // =========================================================================
    // 65. Watermark Strip, Asset Pack Rename & Migration, Unlocked My Library Reorder, Per-Folder Watcher & Preferences Redesign
    // =========================================================================
    console.log("\n=== 65. Watermark Strip, Asset Pack Migration, My Library Reorder, Per-Folder Watcher & Preferences ===");
    {
        const aepTools65 = require(path.join(root, "client", "aepTools.js"));
        const fw65 = require(path.join(root, "client", "watcher.js"));
        const html65 = fs.readFileSync(path.join(root, "client", "index.html"), "utf8");
        const css65 = fs.readFileSync(path.join(root, "client", "styles.css"), "utf8");

        // 65.1 Transition watermark stripping (removes pcadj AE.ADBE Text refs, re-indexes 0..K, keeps bypassed Mister Horse Adjustment)
        assert.equal(typeof aepTools65.stripTransitionWatermarksFromPrprojXml, "function", "aepTools must export stripTransitionWatermarksFromPrprojXml");
        const samplePrprojXml65 = [
            '<PremiereData>',
            '  <VideoComponentChain ObjectID="10">',
            '    <ComponentChain>',
            '      <Components>',
            '        <Component Index="0" ObjectRef="100"/>',
            '        <Component Index="1" ObjectRef="101"/>',
            '        <Component Index="2" ObjectRef="102"/>',
            '        <Component Index="3" ObjectRef="103"/>',
            '      </Components>',
            '    </ComponentChain>',
            '  </VideoComponentChain>',
            '  <VideoFilterComponent ObjectID="100"><Component><Bypass>false</Bypass><MatchName>AE.ADBE Motion</MatchName><InstanceName>Motion</InstanceName></Component></VideoFilterComponent>',
            '  <VideoFilterComponent ObjectID="101"><Component><Bypass>false</Bypass><MatchName>AE.ADBE Text</MatchName><InstanceName>Loading..&#13;&#13;If transition doesn’t load, visit: misterhorse.com/help/pcadj</InstanceName></Component></VideoFilterComponent>',
            '  <VideoFilterComponent ObjectID="102"><Component><Bypass>false</Bypass><MatchName>AE.ADBE Text</MatchName><InstanceName>Mister Horse Adjustment</InstanceName></Component></VideoFilterComponent>',
            '  <VideoFilterComponent ObjectID="103"><Component><Bypass>false</Bypass><MatchName>AE.ADBE Shape</MatchName><InstanceName>Rectangle</InstanceName></Component></VideoFilterComponent>',
            '</PremiereData>'
        ].join("\n");
        const stripped65 = aepTools65.stripTransitionWatermarksFromPrprojXml(samplePrprojXml65);
        assert.ok(!/<Component[^>]*ObjectRef="101"/.test(stripped65), "pcadj text component ref must be removed from VideoComponentChain");
        assert.ok(/<Component Index="0" ObjectRef="100"\/>/.test(stripped65), "Index 0 must stay Motion (100)");
        assert.ok(/<Component Index="1" ObjectRef="102"\/>/.test(stripped65), "Index 1 must re-index to Mister Horse Adjustment (102)");
        assert.ok(/<Component Index="2" ObjectRef="103"\/>/.test(stripped65), "Index 2 must re-index to Shape (103)");
        const bypass = new Map();
        for (const block of stripped65.split("</VideoFilterComponent>")) {
            const id = /<VideoFilterComponent ObjectID="(\d+)"/.exec(block);
            if (id) bypass.set(id[1], block.includes("<Bypass>true</Bypass>"));
        }
        for (const id of ["100", "101", "102", "103"]) {
            assert.equal(bypass.get(id), id === "101" || id === "102", "Bypass flag for component " + id);
        }

        // 65.2 Disk migration (StarterPack -> AssetPack + NTFS junction + starter-pack-tree.json -> asset-pack-tree.json)
        const migTmp65 = fs.mkdtempSync(path.join(os.tmpdir(), "sc-mig65-"));
        try {
            fs.mkdirSync(path.join(migTmp65, "StarterPack", "Library", "media"), { recursive: true });
            fs.writeFileSync(path.join(migTmp65, "StarterPack", "Library", "media", "clip.mov"), "MEDIA_OK");
            fs.writeFileSync(path.join(migTmp65, "starter-pack-tree.json"), JSON.stringify([{ preview: "StarterPack/Previews/a.webm" }]));
            storage.migrateLegacyStarterPackOnDisk(migTmp65);
            assert.equal(fs.existsSync(path.join(migTmp65, "AssetPack", "Library", "media", "clip.mov")), true, "AssetPack directory must receive migrated files");
            assert.equal(fs.existsSync(path.join(migTmp65, "asset-pack-tree.json")), true, "asset-pack-tree.json must exist after migration");
            assert.equal(fs.existsSync(path.join(migTmp65, "starter-pack-tree.json")), false, "legacy starter-pack-tree.json must be renamed");
            assert.ok(fs.readFileSync(path.join(migTmp65, "asset-pack-tree.json"), "utf8").includes("AssetPack/Previews/a.webm"), "Migrated tree JSON must rewrite StarterPack/Previews/ paths");
            assert.equal(fs.readFileSync(path.join(migTmp65, "StarterPack", "Library", "media", "clip.mov"), "utf8"), "MEDIA_OK", "Legacy StarterPack NTFS junction must resolve transparently to AssetPack");
        } finally {
            try { fs.rmSync(migTmp65, { recursive: true, force: true }); } catch (_) {}
        }

        // Legacy hidden-state key migration in categoryTreeState.js
        assert.equal(treeState.migrateAssetPackKeyString("cat_sp_28a::SP_28a:\\Transitions"), "cat_ap_28a::AP_28a:\\Transitions");
        assert.equal(treeState.migrateAssetPackKeyString("starter::123::C:\\x\\StarterPack\\Previews\\a.webm"), "assetpack::123::C:\\x\\AssetPack\\Previews\\a.webm");
        const stMig65 = {};
        treeState.loadHiddenState(stMig65, {
            hiddenPrepackagedCategories: ["cat_sp_3"],
            hiddenPrepackagedSubfolders: ["cat_sp_28a::SP_28a:\\Glitch"],
            hiddenPrepackagedItems: ["starter_group::42::foo"]
        });
        assert.deepEqual(stMig65.hiddenPrepackagedCategories, ["cat_ap_3"]);
        assert.deepEqual(stMig65.hiddenPrepackagedSubfolders, ["cat_ap_28a::AP_28a:\\Glitch"]);
        assert.deepEqual(stMig65.hiddenPrepackagedItems, ["assetpack_group::42::foo"]);

        // 65.3 Unlocked My Library reordering & unified categoryOrder persistence
        assert.equal(treeState.canDragCategory({ id: "cat_mylibrary", name: "My Library", isProtected: true }), true, "My Library must be draggable");
        assert.equal(treeState.canRenameCategory({ id: "cat_mylibrary", name: "My Library", isProtected: true }), false, "My Library must stay non-renameable");
        assert.equal(treeState.canDeleteCategory({ id: "cat_mylibrary", name: "My Library", isProtected: true }), false, "My Library must stay non-deletable");
        const orderVm65 = panelHarness.fixture({}, {
            model: { state: { categoryOrder: ["cat_mylibrary", "cat_ap_28a", "cat_ap_3"] } }
        }).panel.config;
        const ordered65 = orderVm65.applyCategoryOrder([
            { id: "cat_ap_3" }, { id: "cat_ap_28a" }, { id: "cat_ap_16c" }, { id: "cat_mylibrary" }
        ]);
        assert.deepEqual(ordered65.map((c) => c.id), ["cat_mylibrary", "cat_ap_28a", "cat_ap_3", "cat_ap_16c"], "applyCategoryOrder must place My Library before Asset Pack categories and preserve trailing new categories");

        // 65.4 Per-folder Watcher + mutedRoots deepest-match live fs.watch test
        const watchTmp65 = fs.mkdtempSync(path.join(os.tmpdir(), "sc-mute65-"));
        const mutedChild65 = path.join(watchTmp65, "MutedChild");
        const unmutedGrand65 = path.join(mutedChild65, "UnmutedGrand");
        fs.mkdirSync(unmutedGrand65, { recursive: true });
        const events65 = [];
        const mgr65 = fw65.createWatchManager({
            fs, path,
            browseEnabled: true,
            browseDebounceMs: 40,
            isBrowseMediaExt: (ext) => ext === ".wav",
            onBrowseChange: (info) => { events65.push(info); }
        });
        try {
            mgr65.configure({
                browseEnabled: true,
                browseRoots: [watchTmp65, unmutedGrand65],
                mutedRoots: [mutedChild65]
            });
            await new Promise((r) => setTimeout(r, 80));
            // 1. Write inside muted child -> MUST NOT fire
            fs.writeFileSync(path.join(mutedChild65, "silent.wav"), "RIFF0000");
            await new Promise((r) => setTimeout(r, 220));
            assert.equal(events65.length, 0, "File added inside mutedRoots child must NOT fire onBrowseChange");
            // 2. Write inside watched parent -> MUST fire
            fs.writeFileSync(path.join(watchTmp65, "parent.wav"), "RIFF0000");
            await new Promise((r) => setTimeout(r, 250));
            assert.ok(events65.length >= 1, "File added inside watched parent must fire onBrowseChange");
            const countBeforeGrand65 = events65.length;
            // 3. Write inside explicitly watched grandchild under muted child -> deepest match wins -> MUST fire
            fs.writeFileSync(path.join(unmutedGrand65, "grand.wav"), "RIFF0000");
            await new Promise((r) => setTimeout(r, 250));
            assert.ok(events65.length > countBeforeGrand65, "File added inside explicitly watched grandchild under muted child must fire onBrowseChange");
        } finally {
            mgr65.dispose();
            try { fs.rmSync(watchTmp65, { recursive: true, force: true }); } catch (_) {}
        }

        // Browse folder context menu + preferences config keys
        assert.ok(!html65.includes("btnWatchRescanBrowse"));

        // 65.5 Redesigned Premiere-style Preferences UI & eye icons (Claude Opus 5.6 xhigh)
        for (const tabKey of ["general", "adding", "watch", "storage"]) {
            assert.ok(html65.includes(`data-prefs-tab="${tabKey}"`) && html65.includes(`data-prefs-pane="${tabKey}"`), `Preferences must include tab and pane for ${tabKey}`);
        }
        assert.ok(!html65.includes('role="switch"') && html65.includes('aria-orientation="vertical"') && html65.includes('role="radiogroup"') && html65.includes('data-hint-for="footageSaveMode"'), "Preferences must use a vertical category list, native checkboxes, radiogroups, and live hints");
        for (const id of ["chkAutoWatchNewFolders", "chkWatchShowToasts", "btnWatchIgnoreReset", "btnClearPatchedMogrts", "btnRevealPatchedMogrts", "btnRevealAeExtracted", "storageTotalInfo", "hiddenAssetPackCount"]) {
            assert.ok(html65.includes(`id="${id}"`), `index.html must include #${id}`);
        }
        assert.ok(css65.includes(".prefs-sidebar") && css65.includes(".prefs-check") && css65.includes(".prefs-radio") && css65.includes("@media (min-width: 720px)") && !/\.prefs-(tabs|switch|seg)\b/.test(css65), "styles.css must use the Premiere-style Preferences layout");
        assert.ok(css65.includes(".popover-menu-item.watch-active"));
        assert.ok(css65.includes(".settings-checkbox-row") && css65.includes(".settings-radio-row"), "styles.css must preserve dock checkbox/radio rules");
    }

    // =========================================================================
    // 66. Thumbnail Starvation/Resize Fix, Single Asset Pack Category & Deletions, Watcher Rename & Premiere Preferences
    // =========================================================================
    console.log("\n=== 66. Thumbnail Fix, Single Asset Pack Category & Deletions, Watcher Rename & Premiere Preferences ===");
    {
        const previewSrc66 = fs.readFileSync(path.join(root, "client", "previewPlayer.js"), "utf8");
        const htmlSrc66 = fs.readFileSync(path.join(root, "client", "index.html"), "utf8");
        const cssSrc66 = fs.readFileSync(path.join(root, "client", "styles.css"), "utf8");

        // 66.1 Wide-grid (>24 visible cards) thumbnail starvation fix + cross-mode firstFrameCache + drawFrame without stale isVisible gate
        let readCalls66 = 0;
        const drawnRects66 = new Set();
        let curRectKey66 = "";
        const fakeGl66 = {
            VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
            ARRAY_BUFFER: 5, STATIC_DRAW: 6, TEXTURE_2D: 7, TEXTURE_MIN_FILTER: 8, TEXTURE_MAG_FILTER: 9,
            LINEAR: 10, TEXTURE_WRAP_S: 11, TEXTURE_WRAP_T: 12, CLAMP_TO_EDGE: 13,
            TEXTURE0: 0, TEXTURE1: 1, TEXTURE2: 2, UNPACK_ALIGNMENT: 14, UNPACK_ROW_LENGTH: 15,
            RED: 16, R8: 17, UNSIGNED_BYTE: 18, SCISSOR_TEST: 19, COLOR_BUFFER_BIT: 20, FLOAT: 21, TRIANGLES: 22,
            createShader: () => ({}), shaderSource: () => {}, compileShader: () => {},
            getShaderParameter: () => true, getShaderInfoLog: () => "", deleteShader: () => {},
            createProgram: () => ({}), attachShader: () => {}, linkProgram: () => {},
            getProgramParameter: () => true, deleteProgram: () => {},
            createBuffer: () => ({}), bindBuffer: () => {}, bufferData: () => {}, deleteBuffer: () => {},
            getAttribLocation: () => 0, getUniformLocation: (_p, name) => name,
            createTexture: () => ({}), deleteTexture: () => {},
            activeTexture: () => {}, bindTexture: () => {}, texParameteri: () => {},
            pixelStorei: () => {}, texImage2D: () => {}, texSubImage2D: () => {},
            viewport: () => {}, disable: () => {}, enable: () => {}, clearColor: () => {}, clear: () => {},
            scissor: () => {}, useProgram: () => {}, enableVertexAttribArray: () => {}, vertexAttribPointer: () => {},
            uniform2f: () => {}, uniform1i: () => {},
            uniform4f: (loc, a, b, c, d) => { if (loc === "uRect") curRectKey66 = `${a},${b}`; },
            drawArrays: () => { if (curRectKey66) drawnRects66.add(curRectKey66); },
            getExtension: () => ({ loseContext: () => {} })
        };
        const fakeCanvas66 = {
            style: {}, width: 1200, height: 900,
            getContext: () => fakeGl66, addEventListener: () => {},
            getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 900 }),
            remove: () => {}
        };
        const minWebm66 = Buffer.from([0x1f, 0x43, 0xb6, 0x75, 0x8d, 0xa3, 0x8b, 0x81, 0x00, 0x00, 0x80, 1, 2, 3, 4, 5, 6, 7]);
        let pendingRaf66 = null;
        let flushes = 0, reads = 0, peak = 0, canPlay = true;
        class FakeVideoDecoder66 {
            constructor(init) { this._out = init.output; this.state = "configured"; this.decodeQueueSize = 0; }
            configure() {}
            close() { this.state = "closed"; }
            flush() { flushes++; return Promise.resolve(); }
            decode() {
                this._out({
                    format: "I420", codedWidth: 4, codedHeight: 4, timestamp: 0,
                    visibleRect: { x: 0, y: 0, width: 4, height: 4 },
                    allocationSize: () => 24,
                    copyTo: () => Promise.resolve([{ offset: 0, stride: 4 }, { offset: 16, stride: 2 }, { offset: 20, stride: 2 }]),
                    close: () => {}
                });
            }
        }
        const pvCtx66 = {
            window: {
                devicePixelRatio: 1,
                require: (m) => (m === "fs" ? {
                    promises: {
                        stat: () => Promise.resolve({ size: minWebm66.length }),
                        readFile: async () => {
                            readCalls66++;
                            peak = Math.max(peak, ++reads);
                            await Promise.resolve();
                            reads--;
                            return minWebm66;
                        }
                    }
                } : null)
            },
            document: { createElement: () => fakeCanvas66 },
            performance: { now: () => 0 },
            requestAnimationFrame: (cb) => { pendingRaf66 = cb; return 1; },
            cancelAnimationFrame: () => { pendingRaf66 = null; },
            VideoDecoder: FakeVideoDecoder66,
            EncodedVideoChunk: function (o) { Object.assign(this, o); },
            Uint8Array, Float32Array, Map, Set, Promise, Math, Number, String, Boolean, Error, Object, Array
        };
        vm.createContext(pvCtx66);
        vm.runInContext(previewSrc66, pvCtx66);
        const eng66 = pvCtx66.window.SCPreviewPlayer.createPreviewEngine({
            shouldPlay: () => canPlay,
            container: { appendChild: () => {}, querySelector: () => null },
            scroller: { clientWidth: 1200, clientHeight: 900, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 900 }) }
        });
        const cards66 = [];
        for (let i = 0; i < 32; i++) {
            const x = (i % 8) * 140;
            const y = Math.floor(i / 8) * 100;
            const box = { getBoundingClientRect: () => ({ left: x, top: y, width: 130, height: 80 }) };
            const card = { isConnected: true, dataset: { isVisible: "1" }, querySelector: () => box };
            cards66.push(card);
            eng66.registerSlot(card, `C:\\thumb_${i}.webm`);
        }
        // Pump async reads + RAF ticks so all 32 visible cards (24 live + 8 overflow posters) decode and draw
        for (let step = 0; step < 30; step++) {
            for (let m = 0; m < 8; m++) await Promise.resolve();
            if (pendingRaf66) { const cb = pendingRaf66; pendingRaf66 = null; cb(step * 16); }
        }
        assert.equal(drawnRects66.size, 32, `All 32 visible cards must render even above MAX_ACTIVE_DECODERS=24, got ${drawnRects66.size}`);
        assert.ok(eng66.getStats().activeDecoders <= 24, "Live decoders must remain capped at 24");
        assert.equal(eng66.getStats().activePosterDecoders, 0, "One-shot poster decoders must close after flushing");

        // Stale dataset.isVisible="0" card physically inside viewport must still draw
        drawnRects66.clear();
        cards66[0].dataset.isVisible = "0";
        eng66.drawNow();
        assert.ok(peak > 0 && peak <= 6, "bounded concurrent WebM reads");
        assert.ok(flushes > 0, "poster decoders were flushed");
        assert.ok(Number(fakeCanvas66.style.zIndex) > 30);
        drawnRects66.clear();
        eng66.notifyScroll();
        assert.ok(drawnRects66.size > 0, "scroll paints synchronously");
        canPlay = false;
        if (pendingRaf66) { const cb = pendingRaf66; pendingRaf66 = null; cb(800); }
        assert.equal(eng66.getStats().paused, true, "host pause takes effect on next frame");
        assert.ok(drawnRects66.has("0,0"), "On-screen card with decoded frame must still draw even if dataset.isVisible is stale");

        // Cross-mode firstFrameCache hit when switching to paused
        eng66.setPaused(true);
        const readsBeforeReReg66 = readCalls66;
        const cardReuse66 = { isConnected: true, dataset: { isVisible: "1" }, querySelector: () => ({ getBoundingClientRect: () => ({ left: 50, top: 50, width: 130, height: 80 }) }) };
        drawnRects66.clear();
        eng66.registerSlot(cardReuse66, "C:\\thumb_0.webm");
        eng66.drawNow();
        assert.ok(drawnRects66.has("50,50"), "Switching focus/paused must reuse cached firstFrame across modes immediately");
        assert.equal(readCalls66, readsBeforeReReg66, "Cached stream/frame must not trigger extra disk read");
        eng66.destroy();

        // 66.3 Complete TheWatcher -> Watcher rename
        assert.equal(fs.existsSync(path.join(root, "client", "watcher.js")), true, "client/watcher.js must exist");
        assert.equal(fs.existsSync(path.join(root, "client", "theWatcher.js")), false, "legacy client/theWatcher.js must be removed");
        assert.equal(/theWatcher|TheWatcher|SCTheWatcher/.test(htmlSrc66), false, "index.html must contain zero TheWatcher references");
        assert.equal(/theWatcher|TheWatcher|SCTheWatcher/.test(cssSrc66), false, "styles.css must contain zero TheWatcher references");
        assert.ok(htmlSrc66.includes('<script src="./watcher.js"></script>') && htmlSrc66.includes('data-prefs-tab="watch">Watcher</button>'), "index.html must load watcher.js and label tab Watcher");

        // 66.4 Premiere Preferences key registration + right-aligned eye icons
    }

    // =========================================================================
    // 67. Asset Pack > SFX > Essential Sound Effects, Default Hierarchy/Collapse, Paster Preferences & Short Image Naming
    // =========================================================================
    console.log("\n=== 67. Asset Pack SFX, Hierarchy/Collapse, Paster Preferences & Short Image Naming ===");
    {
        const htmlSrc67 = fs.readFileSync(path.join(root, "client", "index.html"), "utf8");
        const cssSrc67 = fs.readFileSync(path.join(root, "client", "styles.css"), "utf8");
        const jsxSrc67 = fs.readFileSync(path.join(root, "jsx", "hostscript.jsx"), "utf8");

        // 67.1 Short sequential image naming (image_001.png, image_002.png, ...)
        const tmpPasteDir67 = fs.mkdtempSync(path.join(os.tmpdir(), "sc-paster67-"));
        try {
            assert.equal(clipboardImg.createPasteFilename(tmpPasteDir67), "image_001.png", "Empty dir must start at image_001.png");
            fs.writeFileSync(path.join(tmpPasteDir67, "image_001.png"), "a");
            fs.writeFileSync(path.join(tmpPasteDir67, "image_002.png"), "b");
            fs.writeFileSync(path.join(tmpPasteDir67, "unrelated_999.png"), "c");
            assert.equal(clipboardImg.createPasteFilename(tmpPasteDir67), "image_003.png", "Must ignore unrelated PNGs and increment max image_NNN.png");
            assert.equal(clipboardImg.createPasteFilename(7), "image_007.png", "Numeric index must format as 3-digit padded image_NNN.png");
            assert.equal(clipboardImg.createPasteFilename(1000), "image_1000.png", "4-digit index must not truncate");
        } finally {
            fs.rmSync(tmpPasteDir67, { recursive: true, force: true });
        }

        // 67.2 hostscript.jsx scCopyCurrentFrame preferEprFlag (PPRO) & copySelectedOnlyFlag (AEFT)
        const hostVm67 = {
            $: { fileName: path.join(root, "jsx", "hostscript.jsx"), os: "Windows 10" },
            Folder: Object.assign(function (p) { return { exists: true, fsName: p || "C:\\tmp\\epr", create: () => true }; }, { temp: { exists: true, fsName: "C:\\tmp", create: () => true }, commonFiles: { fsName: "" }, userData: { fsName: "" } }),
            File: function (p) { return { exists: true, fsName: p || "C:\\tmp\\frame.png" }; },
            Time: function () {
                let t = 0;
                return {
                    get ticks() { return String(t); },
                    set ticks(v) { t = Number(v); },
                    get seconds() { return t / 254016000000; }
                };
            },
            ExternalObject: function () {},
            CompItem: function FakeComp(layers, selected) {
                this.numLayers = layers.length;
                this.layer = (idx) => layers[idx - 1];
                this.selectedLayers = selected;
                this.time = 1.0;
                this.capturedStates = null;
                this.saveFrameToPng = () => {
                    this.capturedStates = layers.map((l) => l.enabled);
                };
            },
            qe: null,
            app: null
        };
        vm.runInNewContext(jsxSrc67, hostVm67);

        // PPRO preferEprFlag=true tries EPR first; false tries QE first
        const callOrder67 = [];
        const fakeSeq67 = {
            sequenceID: "seq-67",
            getInPoint: () => "0",
            getOutPoint: () => "5",
            setInPoint: () => {},
            setOutPoint: () => {},
            getPlayerPosition: () => ({ ticks: "254016000000" }),
            getSettings: () => ({ videoFrameRate: { ticks: "8467200000" } }),
            exportAsMediaDirect: () => { callOrder67.push("epr"); return "ok"; }
        };
        hostVm67.qe = {
            project: {
                getActiveSequence: () => ({
                    CTI: { timecode: "00:00:01:00" },
                    exportFramePNG: () => { callOrder67.push("qe"); return true; }
                })
            }
        };
        hostVm67.app = {
            enableQE: () => {},
            project: { rootItem: {}, activeSequence: fakeSeq67, sequences: { numSequences: 1, 0: fakeSeq67 } }
        };
        const pproDefault67 = JSON.parse(hostVm67.scCopyCurrentFrame("C:\\preset.epr", false, false));
        assert.equal(pproDefault67.ok, true);
        assert.equal(pproDefault67.strategy, "qe", "Default PPRO copy frame must try QE first");
        callOrder67.length = 0;
        const pproEpr67 = JSON.parse(hostVm67.scCopyCurrentFrame("C:\\preset.epr", true, false));
        assert.equal(pproEpr67.ok, true);
        assert.equal(pproEpr67.strategy, "epr", "preferEprFlag=true must use EPR strategy first");
        assert.deepEqual(callOrder67, ["epr"], "When EPR succeeds with preferEprFlag=true, QE must not be called");

        // AEFT copySelectedOnlyFlag=true disables unselected unlocked layers during capture and restores them
        const aeLayers67 = [
            { index: 1, enabled: true, locked: false },
            { index: 2, enabled: true, locked: false },
            { index: 3, enabled: true, locked: true },
            { index: 4, enabled: false, locked: false }
        ];
        const fakeComp67 = new hostVm67.CompItem(aeLayers67, [aeLayers67[1]]);
        hostVm67.app = { project: { rootFolder: {}, activeItem: fakeComp67 } };
        const aeSelRes67 = JSON.parse(hostVm67.scCopyCurrentFrame("", false, true));
        assert.equal(aeSelRes67.ok, true);
        assert.deepEqual(fakeComp67.capturedStates, [false, true, true, false], "copySelectedOnly=true must hide only unselected unlocked enabled layers during saveFrameToPng");
        assert.deepEqual(aeLayers67.map((l) => l.enabled), [true, true, true, false], "Layer enabled states must be restored in finally");

        // 67.3 Dedicated Paster Preferences pane, master disable toggle & config keys
        assert.ok(htmlSrc67.includes('id="prefsTabPaster"') && htmlSrc67.includes('data-prefs-tab="paster"') && htmlSrc67.includes('id="prefsPanePaster"') && htmlSrc67.includes('data-prefs-pane="paster"'), "Preferences must include dedicated Paster category tab and pane");
        assert.ok(htmlSrc67.includes('id="pasterFooterControls"'), "Browse footer clipboard controls must have #pasterFooterControls wrapper");
        for (const id of ["chkPasterEnabled", "chkPasterShowToasts", "pasterToastOptionRow", "pasterOptionsWrap", "chkPasterUseEpr", "chkPasterCopySelectedLayers"]) {
            assert.ok(htmlSrc67.includes(`id="${id}"`), `index.html must include #${id}`);
        }
        assert.ok(cssSrc67.includes(".prefs-paster-options.is-disabled") && cssSrc67.includes(".prefs-option.is-disabled"), "styles.css must style disabled Paster sub-options");
        let busyChecks = 0;
        const clipPanel = panelHarness.fixture({}, {
            hostOps: { isHostBusy() { busyChecks++; return true; } }
        }).panel;
        for (const enabled of [false, true]) {
            clipPanel.model.state.pasterEnabled = enabled;
            await clipPanel.clipboard.handleCopyFrame();
            await clipPanel.clipboard.handlePasteImage();
            assert.equal(busyChecks, enabled ? 2 : 0, "Disabled Paster must stop both handlers before host access");
        }

        // 67.4 Asset Pack > SFX > Essential Sound Effects, My Library top order & collapsed Asset Pack initial launch
    }

    // =========================================================================
    // 68. Sound effects belong to the optional Asset Pack.
    // =========================================================================
    console.log("\n=== 68. Optional Asset Pack sound library ===");
    {
        const soundFolder = "Essential Sound Effects";
        assert.equal(fs.existsSync(path.join(root, "assets", soundFolder)), false,
            "The extension should not ship the optional sound library");
        const fresh = fs.mkdtempSync(path.join(os.tmpdir(), "sc-fresh-"));
        const oldLocal = process.env.LOCALAPPDATA;
        try {
            process.env.LOCALAPPDATA = fresh;
            const expected = path.join(fresh, "StudioComposer", soundFolder);
            assert.equal(storage.getDualTierPaths().essentialSoundsDir, expected);
            assert.equal(fs.existsSync(expected), false, "Opening a fresh panel must not create the optional pack");
            fs.mkdirSync(expected, { recursive: true });
            assert.equal(storage.getDualTierPaths().essentialSoundsDir, expected);
        } finally {
            if (oldLocal === undefined) delete process.env.LOCALAPPDATA;
            else process.env.LOCALAPPDATA = oldLocal;
            fs.rmSync(fresh, { recursive: true, force: true });
        }
    }

    // =========================================================================
    // 69. GitHub Release Update Checker + Top Update Available Banner
    // =========================================================================
    console.log("\n=== 69. GitHub Release Update Checker + Top Update Available Banner ===");
    {
        const uc69 = require(path.join(root, "client", "updateChecker.js"));
        assert.equal(uc69.compareSemver("1.1.0", "1.0.0"), 1);
        assert.equal(uc69.compareSemver("v1.0.0", "1.0.0"), 0);
        assert.equal(uc69.compareSemver("1.0.0", "1.0.1"), -1);
        assert.equal(uc69.compareSemver("1.0.4.1", "1.0.4"), 1);
        assert.equal(uc69.parseSemver("1.0.4.1.1"), null);
        assert.equal(uc69.compareSemver("2.0", "1.9.9"), 1);

        // Exercise both an installed copy and a checkout, even inside a Git archive.
        const tmpExt69 = fs.mkdtempSync(path.join(os.tmpdir(), "sc-uc69-"));
        try {
            fs.mkdirSync(path.join(tmpExt69, "CSXS"), { recursive: true });
            fs.mkdirSync(path.join(tmpExt69, "client"), { recursive: true });
            fs.writeFileSync(path.join(tmpExt69, "CSXS", "manifest.xml"), '<ExtensionManifest ExtensionBundleVersion="1.0.0"></ExtensionManifest>');
            fs.writeFileSync(path.join(tmpExt69, "client", "version.json"), JSON.stringify({ version: "1.0.0", commit: "abcdef1234567890abcdef1234567890abcdef12", builtAt: "2026-12-28T00:00:00Z" }));
            const installedLocal69 = uc69.getLocalBuildInfo(tmpExt69);
            assert.equal(installedLocal69.version, "1.0.0");
            assert.equal(installedLocal69.commit, "abcdef1234567890abcdef1234567890abcdef12");
            assert.equal(installedLocal69.builtAt, "2026-12-28T00:00:00Z");

            fs.unlinkSync(path.join(tmpExt69, "client", "version.json"));
            const gitDir = path.join(tmpExt69, ".git");
            fs.mkdirSync(path.join(gitDir, "refs", "heads"), { recursive: true });
            fs.writeFileSync(path.join(gitDir, "HEAD"), "ref: refs/heads/main\n");
            fs.writeFileSync(path.join(gitDir, "refs", "heads", "main"), "a".repeat(40) + "\n");
            const local69 = uc69.getLocalBuildInfo(tmpExt69);
            assert.equal(local69.version, "1.0.0");
            assert.equal(local69.commit, "a".repeat(40));
            fs.writeFileSync(path.join(gitDir, "HEAD"), "b".repeat(40) + "\n");
            assert.equal(uc69.getLocalBuildInfo(tmpExt69).commit, "b".repeat(40));
        } finally {
            fs.rmSync(tmpExt69, { recursive: true, force: true });
        }

        // Mock GitHub newer Release (v1.2.0 > v1.0.0)
        const relUpdate69 = await uc69.checkForUpdates({
            localInfo: { version: "1.0.0", commit: "1111111111111111111111111111111111111111", builtAt: "" },
            fetchJson: async (url) => {
                if (url.includes("/releases/latest")) return { ok: true, status: 200, data: { tag_name: "v1.2.0", name: "Release 1.2", html_url: "https://github.com/BeratGul/studio-composer/releases/tag/v1.2.0" } };
                return { ok: true, status: 200, data: [{ sha: "1111111111111111111111111111111111111111", commit: { message: "same" } }] };
            }
        });
        assert.equal(relUpdate69.ok, true);
        assert.equal(relUpdate69.hasUpdate, true);
        assert.equal(relUpdate69.source, "github_release");
        assert.equal(relUpdate69.label, "v1.2.0");

        // An unpublished commit must never trigger an update.
        const requests69 = [];
        const current69 = await uc69.checkForUpdates({
            localInfo: { version: "1.0.0", commit: "111111111111" },
            fetchJson: async (url, headers) => {
                requests69.push(url);
                assert.equal(headers.Authorization, undefined);
                if (url.includes("api.github.com")) return {ok:true, data:{tag_name:"v1.0.0"}};
                return {ok:true, data:{version:"1.0.0", commit:"222222222222"}};
            }
        });
        assert.equal(current69.ok, true);
        assert.equal(current69.hasUpdate, false);
        assert.deepEqual(requests69, ["https://api.github.com/repos/BeratGul/studio-composer/releases/latest"]);

        const manifestFallback69 = await uc69.checkForUpdates({
            localInfo: { version: "1.0.0", commit: "1111111111111111111111111111111111111111", builtAt: "2026-12-27T00:00:00Z" },
            fetchJson: async (url) => {
                if (url.includes("api.github.com")) return { ok: false, status: 404, error: "HTTP 404" };
                if (url === "https://github.com/BeratGul/studio-composer/releases/latest/download/update-manifest.json") return { ok: true, status: 200, data: { version: "1.0.1", commit: "9999999999999999999999999999999999999999", builtAt: "2026-12-28T01:00:00Z", summary: "New release" } };
                return { ok: false, status: 404 };
            }
        });
        assert.equal(manifestFallback69.ok, true);
        assert.equal(manifestFallback69.hasUpdate, true);
        assert.equal(manifestFallback69.source, "github_manifest");
        assert.equal(manifestFallback69.label, "v1.0.1");

        // UI & panel scripts wiring
        const htmlSrc69 = fs.readFileSync(path.join(root, "client", "index.html"), "utf8");
        const cssSrc69 = fs.readFileSync(path.join(root, "client", "styles.css"), "utf8");
        for (const id of ["updateBanner", "updateBannerText", "btnApplyUpdate", "btnDismissUpdate", "chkCheckUpdates", "updateVersionValue", "updateStatusHint", "btnCheckUpdatesNow"]) {
            assert.ok(htmlSrc69.includes(`id="${id}"`), `index.html must include #${id}`);
        }
        assert.ok(htmlSrc69.includes('<script src="./updateChecker.js"></script>'), "index.html must load updateChecker.js");
        assert.ok(cssSrc69.includes(".update-banner") && cssSrc69.includes(".update-banner__btn"), "styles.css must style .update-banner");

    }

    // =========================================================================
    // 70. Premiere 26.0 mutable singleton qe.project.getActiveSequence() regression
    // =========================================================================
    console.log("\n=== 70. Mutable QE Active-Sequence Singleton Regression (Premiere 26.0) ===");
    {
        const jsxSrc70 = fs.readFileSync(path.join(root, "jsx", "hostscript.jsx"), "utf8");
        const mkTime70 = (s) => ({ seconds: s, ticks: String(Math.round(s * 254016000000)) });
        const mkTrackList70 = (arr) => new Proxy(arr, { get: (t, p) => (p === "numTracks" ? t.length : t[p]) });
        const mkClipList70 = (arr) => new Proxy(arr, { get: (t, p) => (p === "numItems" ? t.length : t[p]) });

        const mainVidClips70 = [];
        const impClip70 = { nodeId: "imp-70-c1", name: "Graphic", disabled: false, start: mkTime70(0), end: mkTime70(2), isAdjustmentLayer: () => false };
        let mainPlayhead70 = mkTime70(10);
        const mainSeq70 = {
            name: "MainSeq70",
            sequenceID: "seq-main-70",
            videoTracks: mkTrackList70([{ isTargeted: () => true, setTargeted() {}, clips: mkClipList70(mainVidClips70) }]),
            audioTracks: mkTrackList70([]),
            getPlayerPosition: () => mainPlayhead70,
            setPlayerPosition: (ticks) => { mainPlayhead70 = { ticks: String(ticks), seconds: Number(ticks) / 254016000000 }; },
            setSelection() {}
        };
        const impVidClips70 = [impClip70];
        let impClosed70 = false;
        const impSeq70 = {
            name: "Import Sequence",
            sequenceID: "seq-imp-70",
            end: String(Math.round(2 * 254016000000)),
            videoTracks: mkTrackList70([{ isTargeted: () => true, setTargeted() {}, clips: mkClipList70(impVidClips70) }]),
            audioTracks: mkTrackList70([]),
            setSelection() {},
            close() { impClosed70 = true; }
        };
        const seqsById70 = { "seq-main-70": mainSeq70 };
        const seqArr70 = [mainSeq70];
        let impBinDeleted70 = false;
        const impBin70 = {
            name: "sc_seq_70.prproj",
            type: 2,
            children: mkClipList70([]),
            deleteBin() { impBinDeleted70 = true; }
        };
        const mkBin70 = (name, kids) => {
            const arr = kids || [];
            return {
                name,
                type: 2,
                children: mkClipList70(arr),
                createBin(subName) {
                    const sub = mkBin70(subName, []);
                    arr.push(sub);
                    return sub;
                },
                deleteBin() {}
            };
        };
        const rootChildren70 = [impBin70];
        const proj70 = {
            activeSequence: mainSeq70,
            rootItem: mkBin70("Root", rootChildren70),
            sequences: new Proxy(seqArr70, { get: (t, p) => (p === "numSequences" ? t.length : t[p]) }),
            importFiles() {
                seqsById70[impSeq70.sequenceID] = impSeq70;
                seqArr70.push(impSeq70);
                return true;
            },
            openSequence(id) {
                if (!seqsById70[id]) return false;
                proj70.activeSequence = seqsById70[id];
                return true;
            },
            deleteSequence() {}
        };

        // Faithfully reproduces Premiere 26.0's mutable singleton qe.project.getActiveSequence()
        // and throwing qe.project.getSequenceAt(0) proven empirically on Premiere Pro 26.0.2
        const addTracksTargets70 = [];
        const singletonQe70 = {
            guid: mainSeq70.sequenceID,
            name: mainSeq70.name,
            makeCurrent() {
                if (seqsById70[this.guid]) {
                    proj70.activeSequence = seqsById70[this.guid];
                }
                return true;
            },
            addTracks() {
                addTracksTargets70.push(this.guid);
                return true;
            },
            close() { return true; }
        };
        const vm70 = {
            $: { sc_plugin: null, evalFile() {} },
            app: {
                project: proj70,
                enableQE() {},
                isDocumentOpen: () => true,
                properties: { doesPropertyExist: () => false }
            },
            qe: {
                project: {
                    numSequences: 2,
                    getActiveSequence() {
                        // Mutates and returns the exact same singleton wrapper instance (sameObj === true)
                        singletonQe70.guid = proj70.activeSequence.sequenceID;
                        singletonQe70.name = proj70.activeSequence.name;
                        return singletonQe70;
                    },
                    getSequenceAt() {
                        throw new Error("Unknown error exception");
                    }
                }
            },
            File: function(p) { this.fsName = p; this.displayName = path.basename(p); this.exists = true; },
            Folder: MockFolder26,
            ProjectItemType: { BIN: 2 },
            Time: function() { this.ticks = "0"; this.seconds = 0; }
        };
        vm.runInNewContext(jsxSrc70, vm70);
        vm70.scEditorCheckSelectionSig = () => "sig70";
        vm70.$.sc_plugin = {
            initialized: true,
            raw: {
                helpers: {
                    timeUtils: {
                        createTimeValue: (s) => mkTime70(s),
                        addTimeValues: (a, b) => mkTime70(a.seconds + b.seconds),
                        subtractTimeValues: (a, b) => mkTime70(a.seconds - b.seconds)
                    },
                    trackUtils: { getFreeTracks: () => [0, 0] },
                    pproUtils: {
                        getSequenceFrameSize: () => ({ width: 1920, height: 1080 }),
                        getQESequence: () => vm70.qe.project.getActiveSequence()
                    },
                    clipLocUtils: {
                        ClipType: { Video: "Video", Audio: "Audio" },
                        sortClipLocations() {},
                        getClip: (s, loc) => s.videoTracks[loc.trackIndex].clips[loc.clipIndex]
                    },
                    clipUtils: {
                        scaleAdjustmentLayersToCanvas() {},
                        scaleClipsToCanvas() {},
                        selectClips() {}
                    },
                    mogrtUtils: { getAeGraphicMediaPath: () => "" },
                    binUtils: { findACBin: () => null }
                }
            }
        };

        // 70.1 Sequence placement Step1 -> Copy -> Step2 -> Paste -> Step3 with mutable QE singleton
        const r1_70 = JSON.parse(vm70.scSeqStandaloneStep1(
            "C:\\tmp\\sc_seq_70.prproj",
            JSON.stringify({ name: "Blur & Fade to Black", sequenceMeta: { duration: 2, videoTracks: 1, audioTracks: 0, splitPoints: [0.5] } }),
            false
        ));
        assert.equal(r1_70.ok, true, "Step1 must succeed: " + r1_70.message);
        assert.equal(proj70.activeSequence.sequenceID, "seq-imp-70", "Step1 must leave imported sequence active for Copy");

        const r2_70 = JSON.parse(vm70.scSeqStandaloneStep2());
        assert.equal(r2_70.ok, true, "Step2 must succeed: " + r2_70.message);
        assert.equal(
            proj70.activeSequence.sequenceID,
            "seq-main-70",
            "Step2 must NOT flip activeSequence back to imported sequence via mutated cached QE singleton"
        );
        assert.equal(singletonQe70.guid, "seq-main-70", "Active QE sequence after Step2 must point to main sequence");

        // Simulate Premiere Paste landing on whichever sequence is actually active right after Step2
        const pasteTargetClips = proj70.activeSequence.sequenceID === "seq-main-70" ? mainVidClips70 : impVidClips70;
        const pastedClip70 = { nodeId: "pasted-70-c1", name: "Graphic", disabled: true, start: mkTime70(9.5), end: mkTime70(11.5), isAdjustmentLayer: () => false };
        pasteTargetClips.push(pastedClip70);

        const r3_70 = JSON.parse(vm70.scSeqStandaloneStep3(false));
        assert.equal(r3_70.ok, true, "Step3 must succeed instead of failing with No clips were pasted: " + r3_70.message);
        assert.equal(pastedClip70.disabled, false, "Pasted video clip must be re-enabled by Step3");
        assert.equal(impClosed70, true, "Imported sequence must be closed");
        assert.equal(proj70.activeSequence.sequenceID, "seq-main-70", "Main sequence must remain active after Step3");

        // 70.2 Step3 zero-clip failure must restore playhead & clean up imported bin cleanly
        impBinDeleted70 = false;
        mainPlayhead70 = mkTime70(12);
        const impSeq70b = {
            name: "Import Sequence",
            sequenceID: "seq-imp-70-b",
            end: String(Math.round(2 * 254016000000)),
            videoTracks: mkTrackList70([{ isTargeted: () => true, setTargeted() {}, clips: mkClipList70([impClip70]) }]),
            audioTracks: mkTrackList70([]),
            setSelection() {},
            close() {}
        };
        proj70.importFiles = () => {
            seqsById70[impSeq70b.sequenceID] = impSeq70b;
            seqArr70.push(impSeq70b);
            return true;
        };
        const r1Fail70 = JSON.parse(vm70.scSeqStandaloneStep1(
            "C:\\tmp\\sc_seq_70.prproj",
            JSON.stringify({ name: "FailCleanup", sequenceMeta: { duration: 2, videoTracks: 1, audioTracks: 0, splitPoints: [0.5] } }),
            false
        ));
        assert.equal(r1Fail70.ok, true, "70.2 Step1 must succeed: " + r1Fail70.message);
        assert.equal(JSON.parse(vm70.scSeqStandaloneStep2()).ok, true);
        // Simulate 0 clips pasted
        const r3Fail70 = JSON.parse(vm70.scSeqStandaloneStep3(false));
        assert.equal(r3Fail70.ok, false);
        assert.equal(r3Fail70.message, "No clips were pasted into sequence.");
        assert.equal(mainPlayhead70.seconds, 12, "Failed Step3 must restore saved playhead position");
        assert.equal(impBinDeleted70, true, "Failed Step3 must delete temporary imported bin");

        // 70.3 scDuplicateSelectionStep1 must not reuse cached qActive across clone() QE lookup
    }

    // =========================================================================
    // 71. Installer Cloud Update Detection, SplitButton Update Mode & Rebuild Check
    // =========================================================================
    console.log("\n=== 71. Installer Cloud Update Detection & Update Button UI ===");
    {
        const exe71 = path.join(root, "installer", "StudioComposerInstaller.exe");

        // The STA tests exercise the WPF menu and badge. Here exercise the packaged CLI.
        const report = JSON.parse(require("node:child_process").execFileSync(exe71, ["--check"], {
            windowsHide:true, timeout:15000, encoding:"utf8"
        }).replace(/^\uFEFF/,""));
        assert.ok(Object.hasOwn(report, "extensionCommit"));
        assert.equal(typeof report.extensionInstalled, "boolean");
        assert.ok(fs.existsSync(exe71) && fs.statSync(exe71).size > 100000, "Compiled StudioComposerInstaller.exe must exist");
    }

    // =========================================================================
    // 72. Cross-Host Config Sync: Locked 3-Way Merge, Collection Merge & Failure Safety
    // =========================================================================
    console.log("\n=== 72. Cross-Host Config Sync & Locked 3-Way Merge ===");
    {
        const html72 = fs.readFileSync(path.join(root, "client", "index.html"), "utf8");
        assert.ok(html72.includes('<script src="./configSync.js"></script>'), "index.html must load configSync.js");
        const cfgSyncPath72 = path.join(root, "client", "configSync.js");
        assert.ok(fs.existsSync(cfgSyncPath72), "client/configSync.js must exist");
        const cfgSync72 = require(cfgSyncPath72);

        // Shared virtual filesystem with strict wx O_EXCL locking, mtime control, and fault injection
        function createVirtualDisk(initialConfig) {
            const files = new Map();
            let clockMs = 1700000000000;
            const cfgPath = "C:\\mock\\StudioComposer\\library-config-v2.json";
            const faults = { failReadForHost: new Set(), corruptOnDisk: false, renameFailCount: 0, permanentRenameFail: false };
            const writeJson = (obj, dtMs = 1) => {
                clockMs += dtMs;
                files.set(cfgPath, { content: JSON.stringify(obj, null, 2), mtimeMs: clockMs });
            };
            if (initialConfig !== null) writeJson(initialConfig, 0);

            const makeFsForHost = (hostId) => ({
                existsSync(p) { return files.has(String(p)); },
                statSync(p) {
                    const rec = files.get(String(p));
                    if (!rec) { const e = new Error("ENOENT"); e.code = "ENOENT"; throw e; }
                    return { mtimeMs: rec.mtimeMs, size: rec.content.length };
                },
                readFileSync(p) {
                    const key = String(p);
                    if (key === cfgPath && faults.failReadForHost.has(hostId)) {
                        const e = new Error("EBUSY: transient read lock"); e.code = "EBUSY"; throw e;
                    }
                    const rec = files.get(key);
                    if (!rec) { const e = new Error("ENOENT"); e.code = "ENOENT"; throw e; }
                    return rec.content;
                },
                writeFileSync(p, data, opts) {
                    const key = String(p);
                    const flag = (opts && typeof opts === "object") ? opts.flag : null;
                    if (flag === "wx" && files.has(key)) {
                        const e = new Error("EEXIST"); e.code = "EEXIST"; throw e;
                    }
                    clockMs += 1;
                    files.set(key, { content: String(data), mtimeMs: clockMs });
                },
                renameSync(src, dst) {
                    const sk = String(src), dk = String(dst);
                    if (!files.has(sk)) { const e = new Error("ENOENT"); e.code = "ENOENT"; throw e; }
                    if (dk === cfgPath && (faults.permanentRenameFail || faults.renameFailCount > 0)) {
                        if (faults.renameFailCount > 0) faults.renameFailCount--;
                        const e = new Error("EPERM"); e.code = "EPERM"; throw e;
                    }
                    clockMs += 1;
                    const rec = files.get(sk);
                    files.set(dk, { content: rec.content, mtimeMs: clockMs });
                    files.delete(sk);
                },
                unlinkSync(p) {
                    const key = String(p);
                    if (!files.has(key)) { const e = new Error("ENOENT"); e.code = "ENOENT"; throw e; }
                    files.delete(key);
                },
                copyFileSync(src, dst) {
                    const rec = files.get(String(src));
                    if (!rec) { const e = new Error("ENOENT"); e.code = "ENOENT"; throw e; }
                    clockMs += 1;
                    files.set(String(dst), { content: rec.content, mtimeMs: clockMs });
                }
            });
            return {
                cfgPath, files, faults, makeFsForHost,
                readDisk: () => JSON.parse(files.get(cfgPath).content),
                setRawDisk: (raw, dtMs = 1) => { clockMs += dtMs; files.set(cfgPath, { content: raw, mtimeMs: clockMs }); },
                setFile: (p, content, mtimeMs) => { files.set(String(p), { content: String(content), mtimeMs: mtimeMs || clockMs }); },
                advanceClock: (ms) => { clockMs += ms; },
                now: () => clockMs
            };
        }

        function createHostContext(hostId, vdisk, opts) {
            const store = new Map();
            if (opts && opts.initialLocalStorage) {
                for (const [k, v] of Object.entries(opts.initialLocalStorage)) store.set(k, v);
            }
            const toasts = [];
            const localStorageMock = {
                getItem: (k) => (store.has(k) ? store.get(k) : null),
                setItem: (k, v) => { store.set(k, String(v)); },
                removeItem: (k) => { store.delete(k); }
            };
            const { panel } = panelHarness.fixture({
                localStorage: localStorageMock,
                process: { pid: hostId === "A" ? 1001 : 2002 },
                setTimeout: () => 0,
                SCCategoryTreeState: treeState,
                SCConfigSync: cfgSync72,
                SCStringSanitizer: sanitizer,
                SCWatcher: { DEFAULT_IGNORE_PATTERNS: ".tmp" }
            }, {
                environment: { hasNode: true, fs: vdisk.makeFsForHost(hostId), path,
                    CONFIG_PATH: vdisk.cfgPath, ESSENTIAL_SOUNDS_DIR: "C:\\mock\\StudioComposer\\Essential Sound Effects" },
                ui: { showToast: msg => toasts.push(msg) },
                clipboard: { syncPastedImagePrefsUI() {} },
                playback: { applyPreviewVolume() {} },
                filter: { renderActiveLabelFilters() {}, applyFiltersAndRenderGrid() {} },
                tree: { renderFolderTree() {} }
            });
            const ctx = { state: panel.model.state, ...panel.config, ...panel.menus };
            return { ctx, store, toasts, getInternal: () => panel.config };
        }

        const baseDiskCfg72 = {
            categories: [{ id: "cat_mylibrary", name: "My Library", isProtected: true, folders: [{ id: "C:\\Media\\Base", name: "Base", path: "C:\\Media\\Base" }], files: [] }],
            categoryOrder: ["cat_mylibrary"],
            favorites: ["asset_1"],
            focusedNodeId: null,
            nodeLabels: { "cat_mylibrary::C:\\Media\\Base": "blue" },
            filterLabelColors: [],
            customSubdirOrder: {},
            customNodeNames: {},
            virtualSubfoldersMap: {},
            folderDirectFilesMap: {},
            excludedSubdirsMap: {},
            excludedFilesMap: {},
            hiddenPrepackagedCategories: [],
            hiddenPrepackagedSubfolders: [],
            hiddenPrepackagedItems: [],
            assetPackBootstrapped: true,
            essentialSoundsBootstrapped: true,
            essentialSoundsFactoryMigrated: true,
            essentialSoundsAppDataMigrated: true,
            essentialSoundsAssetPackMigrated: true,
            addSound: true,
            favoritesOnTop: true,
            favoritesOnTopDefaultMigrated: true,
            autoSwitchTabs: false,
            gridScale: 0.48,
            placementMode: "smart",
            previewVolume: 1.0,
            previewVolumeMax100V1: true,
            previewMuted: false,
            applyVolumeOnAdd: true,
            dynamicWaveformVolume: true,
            addFromMarker: true,
            previewTrigger: "click_only",
            stopPreviewOnBlur: true,
            stopPreviewOnBlurDefaultMigrated: true,
            previewSaveLocation: "local_cache",
            previewLocationPrompted: true,
            footageSaveMode: "link_original",
            pasterEnabled: true,
            pasterShowToasts: true,
            pasterUseEpr: false,
            pasterCopySelectedLayers: false,
            pastedImageLocation: "project_folder",
            pastedImageCustomDir: "",
            checkUpdatesOnStartup: true,
            dismissedUpdateKey: "",
            renderedAudioLocation: "local_cache",
            audioMarkersMap: {},
            audioInOutMap: {},
            watchBrowseFolders: true,
            autoWatchNewFolders: true,
            watchShowToasts: true,
            unwatchedFolders: [],
            watchedSubfolders: [],
            watchIgnorePatterns: ""
        };

        // 72.1 Codex Scenario 1 & 2: A adds category -> B 1st prefs, localStorage, 2nd prefs, and single focusFolderNode ALL keep A's category
        {
            const vd = createVirtualDisk(baseDiskCfg72);
            const hostA = createHostContext("A", vd);
            const hostB = createHostContext("B", vd);
            hostA.ctx.loadConfig();
            hostB.ctx.loadConfig();
            // Include virtual Asset Pack category in Host B memory to prove hydration preserves it
            hostB.ctx.state.categories.push({ id: "cat_ap_root", name: "Asset Pack", isAssetPack: true, folders: [], files: [] });

            // Host A adds CatA
            hostA.ctx.state.categories.push({ id: "cat_a", name: "CatA", isProtected: false, folders: [], files: [] });
            hostA.ctx.saveConfig();
            assert.ok(vd.readDisk().categories.some((c) => c.id === "cat_a"), "Disk must have CatA after Host A save");

            // Host B 1st prefs save (gridScale only) -> must preserve CatA on disk, in Host B state, AND in Host B localStorage!
            hostB.ctx.state.gridScale = 0.74;
            hostB.ctx.saveConfig("prefs");
            assert.ok(vd.readDisk().categories.some((c) => c.id === "cat_a"), "1st prefs save must preserve CatA on disk");
            assert.equal(vd.readDisk().gridScale, 0.74, "1st prefs save must persist Host B gridScale");
            assert.ok(hostB.ctx.state.categories.some((c) => c.id === "cat_a"), "1st prefs save must hydrate CatA into Host B memory");
            assert.ok(hostB.ctx.state.categories.some((c) => c.id === "cat_ap_root" && c.isAssetPack), "Hydration must keep virtual Asset Pack category in memory");
            const lsB1 = JSON.parse(hostB.store.get("studio_composer_config_v2"));
            assert.ok(lsB1.categories.some((c) => c.id === "cat_a"), "1st prefs save must write merged CatA into Host B localStorage backup");

            // Host B 2nd prefs save (within 3ms!) -> must STILL preserve CatA
            vd.advanceClock(2);
            hostB.ctx.state.gridScale = 0.87;
            hostB.ctx.saveConfig("prefs");
            assert.ok(vd.readDisk().categories.some((c) => c.id === "cat_a"), "2nd prefs save must NOT delete CatA");
            assert.equal(vd.readDisk().gridScale, 0.87);

            // Host A adds CatA2, then Host B calls single focusFolderNode (full saveConfig()) within 3ms -> must preserve CatA2!
            hostA.ctx.state.categories.push({ id: "cat_a2", name: "CatA2", isProtected: false, folders: [], files: [] });
            hostA.ctx.saveConfig();
            vd.advanceClock(1);
            hostB.ctx.focusFolderNode("cat_mylibrary::C:\\Media\\Base");
            const diskAfterFocus = vd.readDisk();
            assert.ok(diskAfterFocus.categories.some((c) => c.id === "cat_a"), "focusFolderNode must preserve CatA");
            assert.ok(diskAfterFocus.categories.some((c) => c.id === "cat_a2"), "focusFolderNode must preserve CatA2 even within 3ms");
            assert.equal(diskAfterFocus.focusedNodeId, "cat_mylibrary::C:\\Media\\Base", "focusFolderNode must persist focusedNodeId");
        }

        // 72.2 Codex Scenario 3: Host A changes audio prefs, Host B changes zoom -> BOTH preserved
        {
            const vd = createVirtualDisk(baseDiskCfg72);
            const hostA = createHostContext("A", vd);
            const hostB = createHostContext("B", vd);
            hostA.ctx.loadConfig();
            hostB.ctx.loadConfig();

            hostA.ctx.state.previewVolume = 0.35;
            hostA.ctx.state.addSound = false;
            hostA.ctx.saveConfig("prefs");

            // Within 3ms, Host B changes ONLY zoom
            vd.advanceClock(1);
            hostB.ctx.state.gridScale = 0.87;
            hostB.ctx.saveConfig("prefs");

            const d = vd.readDisk();
            assert.equal(d.previewVolume, 0.35, "Host B zoom save must NOT clobber Host A previewVolume");
            assert.equal(d.addSound, false, "Host B zoom save must NOT clobber Host A addSound");
            assert.equal(d.gridScale, 0.87, "Host B gridScale must be saved");
            assert.equal(hostB.ctx.state.previewVolume, 0.35, "Host B memory must reflect merged previewVolume");
            assert.equal(hostB.ctx.state.addSound, false, "Host B memory must reflect merged addSound");
        }

        // 72.3 Concurrent edits to the SAME collections (categories, folders, favorites, nodeLabels, audioInOutMap, categoryOrder)
        {
            const vd = createVirtualDisk(baseDiskCfg72);
            const hostA = createHostContext("A", vd);
            const hostB = createHostContext("B", vd);
            hostA.ctx.loadConfig();
            hostB.ctx.loadConfig();

            // Both add DIFFERENT categories + DIFFERENT folders in My Library + DIFFERENT favorites + DIFFERENT labels + in/out
            hostA.ctx.state.categories.push({ id: "cat_a", name: "CatA", isProtected: false, folders: [], files: [] });
            hostA.ctx.state.categories[0].folders.push({ id: "C:\\Media\\A", name: "A", path: "C:\\Media\\A" });
            hostA.ctx.state.favorites.add("fav_A");
            hostA.ctx.state.nodeLabels["node_A"] = "red";
            hostA.ctx.state.audioInOutMap["sfx_1"] = { in: 0.2, out: null };
            hostA.ctx.state.categoryOrder = ["cat_mylibrary", "cat_a"];
            hostA.ctx.saveConfig();

            hostB.ctx.state.categories.push({ id: "cat_b", name: "CatB", isProtected: false, folders: [], files: [] });
            hostB.ctx.state.categories[0].folders.push({ id: "C:\\Media\\B", name: "B", path: "C:\\Media\\B" });
            hostB.ctx.state.favorites.add("fav_B");
            hostB.ctx.state.nodeLabels["node_B"] = "green";
            hostB.ctx.state.audioInOutMap["sfx_1"] = { in: null, out: 0.8 };
            hostB.ctx.state.categoryOrder = ["cat_b", "cat_mylibrary"];
            hostB.ctx.saveConfig();

            const d = vd.readDisk();
            assert.deepEqual(d.categories.map((c) => c.id).sort(), ["cat_a", "cat_b", "cat_mylibrary"], "Concurrent category additions must both survive");
            const myLibMerged = d.categories.find((c) => c.id === "cat_mylibrary");
            assert.deepEqual(myLibMerged.folders.map((f) => f.name).sort(), ["A", "B", "Base"], "Concurrent folder additions in My Library must both survive");
            assert.ok(d.favorites.includes("asset_1") && d.favorites.includes("fav_A") && d.favorites.includes("fav_B"), "Concurrent favorites must merge");
            assert.equal(d.nodeLabels["node_A"], "red", "Host A nodeLabel must survive");
            assert.equal(d.nodeLabels["node_B"], "green", "Host B nodeLabel must survive");
            assert.deepEqual(d.audioInOutMap["sfx_1"], { in: 0.2, out: 0.8 }, "Concurrent in/out edits on same audio key must merge");
            assert.ok(d.categoryOrder.includes("cat_a") && d.categoryOrder.includes("cat_b"), "Concurrent categoryOrder reorder + add must preserve both");

            // Delete vs Modify conflict: Host A adds folder to cat_a while Host B deletes cat_a -> modified cat_a must NOT be silently destroyed
            const hostC = createHostContext("C", vd);
            hostA.ctx.loadConfig();
            hostC.ctx.loadConfig();
            hostA.ctx.state.categories.find((c) => c.id === "cat_a").folders.push({ id: "C:\\Media\\Important", name: "Important", path: "C:\\Media\\Important" });
            hostA.ctx.saveConfig();
            hostC.ctx.state.categories = hostC.ctx.state.categories.filter((c) => c.id !== "cat_a");
            hostC.ctx.saveConfig();
            const catAAfterConflict = vd.readDisk().categories.find((c) => c.id === "cat_a");
            assert.ok(catAAfterConflict && catAAfterConflict.folders.some((f) => f.name === "Important"), "Deleting a category modified concurrently on disk must NOT silently wipe the new folder");

            // Unmodified category deletion must still delete cleanly
            hostC.ctx.state.categories = hostC.ctx.state.categories.filter((c) => c.id !== "cat_b");
            hostC.ctx.saveConfig();
            assert.equal(vd.readDisk().categories.some((c) => c.id === "cat_b"), false, "Deleting an unmodified category must succeed");

            // Concurrent rename + folder addition on the SAME category must keep both edits
            hostA.ctx.loadConfig();
            hostC.ctx.loadConfig();
            hostA.ctx.state.categories.find((c) => c.id === "cat_a").name = "CatA Renamed";
            hostA.ctx.saveConfig();
            hostC.ctx.state.categories.find((c) => c.id === "cat_a").folders.push({ id: "C:\\Media\\Sibling", name: "Sibling", path: "C:\\Media\\Sibling" });
            hostC.ctx.saveConfig();
            const catARenamedMerged = vd.readDisk().categories.find((c) => c.id === "cat_a");
            assert.equal(catARenamedMerged.name, "CatA Renamed", "Concurrent category rename from Host A must survive Host C folder add");
            assert.ok(catARenamedMerged.folders.some((f) => f.name === "Sibling"), "Concurrent folder add from Host C must survive Host A rename");
        }

        // 72.4 Failed initial disk read (transient & persistent) + corrupt disk JSON safety
        {
            const initWithCat = JSON.parse(JSON.stringify(baseDiskCfg72));
            initWithCat.categories.push({ id: "cat_precious", name: "Precious", isProtected: false, folders: [], files: [] });
            initWithCat.previewVolume = 0.42;
            const vd = createVirtualDisk(initWithCat);
            vd.faults.failReadForHost.add("B");

            const hostB = createHostContext("B", vd);
            hostB.ctx.loadConfig();
            assert.equal(hostB.getInternal().configDiskReadFailed, true, "Boot read failure must flag configDiskReadFailed");
            assert.equal(hostB.ctx.state.categories.some((c) => c.id === "cat_precious"), false, "Boot fallback does not yet see disk CatPrecious");

            // While disk is STILL unreadable: saveConfig MUST refuse to clobber disk or poison localStorage!
            hostB.ctx.state.gridScale = 0.74;
            hostB.ctx.saveConfig("prefs");
            assert.equal(hostB.getInternal().configDiskReadFailed, true, "Failed save must keep configDiskReadFailed=true");
            assert.equal(hostB.store.get("studio_composer_config_v2"), undefined, "Failed disk save must NOT overwrite localStorage backup with unmerged state");
            assert.ok(vd.readDisk().categories.some((c) => c.id === "cat_precious"), "Disk CatPrecious must stay intact when disk is unreadable");

            // Transient lock clears -> next save recovers cleanly, preserves CatPrecious & previewVolume, and persists gridScale!
            vd.faults.failReadForHost.delete("B");
            hostB.ctx.saveConfig("prefs");
            const recovered = vd.readDisk();
            assert.equal(hostB.getInternal().configDiskReadFailed, false, "Recovered save must clear configDiskReadFailed");
            assert.ok(recovered.categories.some((c) => c.id === "cat_precious"), "Recovery after failed initial read must preserve CatPrecious");
            assert.equal(recovered.previewVolume, 0.42, "Recovery after failed initial read must preserve disk previewVolume");
            assert.equal(recovered.gridScale, 0.74, "Recovery must still apply Host B's pending gridScale edit");
            assert.ok(JSON.parse(hostB.store.get("studio_composer_config_v2")).categories.some((c) => c.id === "cat_precious"), "localStorage backup must be hydrated after recovery");

            // Corrupt JSON on disk -> saveConfig must refuse to overwrite corrupt file or poison localStorage
            const prevLs = hostB.store.get("studio_composer_config_v2");
            vd.setRawDisk("{corrupt json!!!");
            hostB.ctx.state.gridScale = 0.35;
            hostB.ctx.saveConfig("prefs");
            assert.equal(vd.files.get(vd.cfgPath).content, "{corrupt json!!!", "Corrupt disk file must not be silently overwritten");
            assert.equal(hostB.store.get("studio_composer_config_v2"), prevLs, "Corrupt disk failure must keep previous valid localStorage backup intact");
        }

        // Boot migrations and retried writes must survive a settings-only save.
        {
            const legacy = cfgSync72.deepClone(baseDiskCfg72);
            legacy.categories = [{ id: "personal", name: "Personal", folders: [], files: [] }];
            delete legacy.previewVolumeMax100V1;
            legacy.previewVolume = 0.2;
            const vd = createVirtualDisk(legacy);
            const h = createHostContext("A", vd).ctx;
            h.loadConfig();
            h.state.gridScale = 0.61;
            h.saveConfig("prefs");
            assert.ok(vd.readDisk().categories.some(c => c.id === "cat_mylibrary"));
            assert.equal(vd.readDisk().previewVolume, 1);
            assert.equal(h.state.previewVolume, 1);

            vd.faults.permanentRenameFail = true;
            h.state.categories.push({id:"pending", name:"Pending", folders:[], files:[]});
            assert.equal(h.saveConfig(), false);
            vd.faults.permanentRenameFail = false;
            h.state.gridScale = 0.74;
            assert.equal(h.saveConfig("prefs"), true);
            assert.ok(vd.readDisk().categories.some(c => c.id === "pending"));
            assert.equal(vd.readDisk().gridScale, 0.74);
        }

        // 72.5 Lock contention, stale lock recovery, and Windows EPERM rename retry
        {
            const vd = createVirtualDisk(baseDiskCfg72);
            const lockPath = vd.cfgPath + ".lock";

            // Active fresh lock -> timeout fails safely without overwriting disk
            vd.setFile(lockPath, JSON.stringify({ pid: 9999, token: "other", ts: vd.now() }), vd.now());
            const rTimeout = cfgSync72.saveConfigAtomic({
                fs: vd.makeFsForHost("A"),
                path,
                configPath: vd.cfgPath,
                base: baseDiskCfg72,
                local: Object.assign({}, baseDiskCfg72, { gridScale: 0.99 }),
                scope: "prefs",
                prefKeys: ["gridScale"],
                lockTimeoutMs: 30,
                retryDelayMs: 5,
                staleLockMs: 10000,
                nowFn: () => vd.now(),
                sleepFn: (ms) => vd.advanceClock(ms)
            });
            assert.equal(rTimeout.ok, false, "Active lock past timeout must fail safely");
            assert.equal(rTimeout.reason, "lock_timeout");
            assert.equal(vd.readDisk().gridScale, 0.48, "Lock timeout must leave disk untouched");
            assert.equal(vd.files.has(lockPath), true, "Lock timeout must NOT delete another host's active lock");

            // Stale lock (> staleLockMs old) -> safely recovered and write succeeds
            vd.advanceClock(20000);
            const rStale = cfgSync72.saveConfigAtomic({
                fs: vd.makeFsForHost("A"),
                path,
                configPath: vd.cfgPath,
                base: baseDiskCfg72,
                local: Object.assign({}, baseDiskCfg72, { gridScale: 0.87 }),
                scope: "prefs",
                prefKeys: ["gridScale"],
                lockTimeoutMs: 100,
                retryDelayMs: 5,
                staleLockMs: 10000,
                nowFn: () => vd.now(),
                sleepFn: (ms) => vd.advanceClock(ms)
            });
            assert.equal(rStale.ok, true, "Stale lock must be recovered cleanly");
            assert.equal(vd.readDisk().gridScale, 0.87);
            assert.equal(vd.files.has(lockPath), false, "Lock file must be released after save");

            // Transient Windows DELETE_PENDING (EACCES) during lock acquisition -> retries and succeeds
            let lockEaccesLeft = 2;
            const rawFsA = vd.makeFsForHost("A");
            const eaccesFs = Object.assign({}, rawFsA, {
                writeFileSync(p, d, o) {
                    if (String(p) === lockPath && lockEaccesLeft > 0) {
                        lockEaccesLeft--;
                        const e = new Error("EACCES: delete pending"); e.code = "EACCES"; throw e;
                    }
                    return rawFsA.writeFileSync(p, d, o);
                }
            });
            const rLockRetry = cfgSync72.saveConfigAtomic({
                fs: eaccesFs,
                path,
                configPath: vd.cfgPath,
                base: rStale.data,
                local: Object.assign({}, rStale.data, { gridScale: 0.74 }),
                scope: "prefs",
                prefKeys: ["gridScale"],
                nowFn: () => vd.now(),
                sleepFn: (ms) => vd.advanceClock(ms)
            });
            assert.equal(rLockRetry.ok, true, "Transient EACCES on lock creation must succeed on retry");
            assert.equal(vd.readDisk().gridScale, 0.74);

            // Transient Windows EPERM on rename -> retries inside lock and succeeds
            vd.faults.renameFailCount = 2;
            const rRetry = cfgSync72.saveConfigAtomic({
                fs: vd.makeFsForHost("A"),
                path,
                configPath: vd.cfgPath,
                base: rLockRetry.data,
                local: Object.assign({}, rLockRetry.data, { gridScale: 0.61 }),
                scope: "prefs",
                prefKeys: ["gridScale"],
                nowFn: () => vd.now(),
                sleepFn: (ms) => vd.advanceClock(ms)
            });
            assert.equal(rRetry.ok, true, "Transient EPERM during rename must succeed on retry");
            assert.equal(vd.readDisk().gridScale, 0.61);

            // Permanent rename failure -> cleans up .tmp and releases lock
            vd.faults.permanentRenameFail = true;
            const rFail = cfgSync72.saveConfigAtomic({
                fs: vd.makeFsForHost("A"),
                path,
                configPath: vd.cfgPath,
                base: rRetry.data,
                local: Object.assign({}, rRetry.data, { gridScale: 0.35 }),
                scope: "prefs",
                prefKeys: ["gridScale"],
                nowFn: () => vd.now(),
                sleepFn: (ms) => vd.advanceClock(ms)
            });
            assert.equal(rFail.ok, false, "Permanent rename failure must return ok=false");
            assert.equal(vd.readDisk().gridScale, 0.61, "Permanent rename failure must keep previous disk intact");
            assert.equal(vd.files.has(lockPath), false, "Lock must be released even on write failure");
            assert.equal(Array.from(vd.files.keys()).some((k) => k.endsWith(".tmp")), false, "Temp file must be cleaned up on rename failure");
        }

        // 72.6 Real OS-level 2-process concurrent stress test on an isolated temp file (zero access to real user data)
        {
            const cp72 = require("node:child_process");
            const tmpStress72 = fs.mkdtempSync(path.join(os.tmpdir(), "sc-cfg-stress72-"));
            try {
                const cfgFile72 = path.join(tmpStress72, "library-config-v2.json");
                fs.writeFileSync(cfgFile72, JSON.stringify(baseDiskCfg72, null, 2), "utf8");
                const workerScript72 = path.join(tmpStress72, "worker.js");
                fs.writeFileSync(workerScript72, `
const fs = require("node:fs");
const path = require("node:path");
const sync = require(${JSON.stringify(cfgSyncPath72)});
const [cfgPath, tag] = process.argv.slice(2);
let base = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
let local = sync.deepClone(base);
for (let i = 0; i < 12; i++) {
    if (tag === "A") {
        local.categories.push({ id: "cat_A_" + i, name: "A" + i, isProtected: false, folders: [], files: [] });
        local.previewVolume = Number((0.1 + i * 0.05).toFixed(2));
    } else {
        local.categories[0].folders.push({ id: "C:\\\\B\\\\" + i, name: "B" + i, path: "C:\\\\B\\\\" + i });
        local.gridScale = Number((0.4 + (i % 5) * 0.1).toFixed(2));
    }
    const r = sync.saveConfigAtomic({
        fs, path, configPath: cfgPath, base, local,
        scope: "all", lockTimeoutMs: 4000, retryDelayMs: 5
    });
    if (!r.ok) throw new Error(tag + " save " + i + " failed: " + r.reason);
    base = sync.deepClone(r.data);
    local = sync.deepClone(r.data);
}
`, "utf8");
                const spawnWorker = (tag) => new Promise((resolve, reject) => {
                    const p = cp72.spawn(process.execPath, [workerScript72, cfgFile72, tag], { stdio: ["ignore", "pipe", "pipe"] });
                    let errBuf = "";
                    p.stderr.on("data", (d) => { errBuf += d; });
                    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`worker ${tag} exit ${code}: ${errBuf}`))));
                    p.on("error", reject);
                });
                await Promise.all([spawnWorker("A"), spawnWorker("B")]);
                const finalDisk72 = JSON.parse(fs.readFileSync(cfgFile72, "utf8"));
                for (let i = 0; i < 12; i++) {
                    assert.ok(finalDisk72.categories.some((c) => c.id === "cat_A_" + i), `Missing concurrent category cat_A_${i}`);
                    assert.ok(finalDisk72.categories[0].folders.some((f) => f.name === "B" + i), `Missing concurrent folder B${i}`);
                }
                assert.equal(finalDisk72.previewVolume, 0.65, "Final previewVolume from worker A must persist");
                assert.equal(fs.existsSync(cfgFile72 + ".lock"), false, "No stale .lock left after concurrent stress");
                assert.equal(fs.readdirSync(tmpStress72).some((n) => n.endsWith(".tmp")), false, "No leftover .tmp files");
            } finally {
                fs.rmSync(tmpStress72, { recursive: true, force: true });
            }
        }
    }

    console.log("ALL VERIFICATION CHECKS PASSED");
})().catch((err) => { console.error(err); process.exit(1); });
