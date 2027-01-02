// Real filesystem and child-process tests. Each run creates a disposable profile.
"use strict";
const fs = require("node:fs"),
    path = require("node:path"),
    os = require("node:os");
const { fork } = require("node:child_process");
const { fixture } = require("./panelHarness");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(predicate) {
    const end = Date.now() + 2500;
    while (!predicate() && Date.now() < end) await sleep(25);
}
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), "sc-test-"));
const file = (dir) => path.join(dir, "StudioComposer", "library-config-v2.json");
const read = (dir) => JSON.parse(fs.readFileSync(file(dir), "utf8"));
const cat = (id) => ({ id, name: id, folders: [], files: [], isProtected: id === "cat_mylibrary" });
const has = (obj, id) => obj.categories.some((c) => c.id === id);
function seed(dir) {
    const data = {
        categories: [cat("cat_mylibrary")],
        favorites: [],
        essentialSoundsAssetPackMigrated: true,
        previewVolumeMax100V1: true,
        previewVolume: 1,
        gridScale: 1,
        watchBrowseFolders: true
    };
    fs.mkdirSync(path.dirname(file(dir)), { recursive: true });
    fs.writeFileSync(file(dir), JSON.stringify(data));
}
function host(dir, failFirst = false) {
    const store = new Map(),
        messages = [];
    const io = Object.create(fs);
    if (failFirst)
        io.readFileSync = (f, ...rest) => {
            if (f === file(dir) && failFirst) {
                failFirst = false;
                throw Object.assign(Error("locked"), { code: "EBUSY" });
            }
            return fs.readFileSync(f, ...rest);
        };
    const { panel } = fixture(
        {
            process: { env: { LOCALAPPDATA: dir }, pid: process.pid, platform: process.platform },
            require: (n) => (n === "fs" ? io : n === "child_process" ? {} : require(n)),
            localStorage: { setItem: (k, v) => store.set(k, v), getItem: (k) => store.get(k) || null },
            SCCategoryTreeState: require("../client/categoryTreeState"),
            SCStringSanitizer: require("../client/stringSanitizer"),
            SCConfigSync: require("../client/configSync")
        },
        {
            ui: { showToast: (msg) => messages.push(msg) },
            clipboard: { syncPastedImagePrefsUI() {} },
            playback: { applyPreviewVolume() {} },
            filter: { renderActiveLabelFilters() {}, applyFiltersAndRenderGrid() {} },
            tree: { renderFolderTree() {} }
        }
    );
    if (panel.environment.CONFIG_PATH !== file(dir)) throw Error("Unexpected config path");
    panel.config.loadConfig();
    return {
        panel,
        state: panel.model.state,
        saveConfig: panel.config.saveConfig,
        focusFolderNode: panel.menus.focusFolderNode,
        messages,
        io,
        backup: () => JSON.parse(store.get("studio_composer_config_v2") || "null")
    };
}
function add(h, id = "extra") {
    h.state.categories.push(cat(id));
    h.saveConfig();
}
function zoom(h, z = 0.61) {
    h.state.gridScale = z;
    h.saveConfig("prefs");
}
function volume(h, v = 0.4) {
    h.state.previewVolume = v;
    h.saveConfig("prefs");
}
if (process.argv[2] === "child") {
    const h = host(process.argv[3]);
    process.on("message", async (action) => {
        if (action === "zoom") zoom(h);
        else volume(h);
        await sleep(900);
        process.send(h.messages, () => process.disconnect());
    });
    process.send("ready");
} else if (process.argv[2] === "benchmark") {
    const dir = folder();
    try {
        seed(dir);
        const a = host(dir);
        a.state.categories[0].files = Array.from({ length: 50000 }, (_, i) => "C:/Audio/Foley/clip-" + i + ".wav");
        a.saveConfig();
        const samples = [];
        for (let i = 0; i < 11; ++i) {
            const start = performance.now();
            zoom(a, (70 + i) / 100);
            samples.push(performance.now() - start);
        }
        samples.sort((a,b) => a - b);
        if (read(dir).categories[0].files.length !== 50000 || read(dir).gridScale !== 0.8) throw Error("lost data");
        fs.writeFileSync(file(dir) + ".lock", JSON.stringify({ token: "busy", ts: Date.now() }));
        const start = performance.now();
        zoom(a, 0.48);
        console.log("50k paths, 11 saves, median ms", samples[5].toFixed(1), "busy lock ms", (performance.now()-start).toFixed(1));
        fs.unlinkSync(file(dir) + ".lock");
        a.panel.config.disposeConfigSync();
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
} else
    main().catch((e) => {
        console.error(e);
        process.exitCode = 2;
    });
async function main() {
    let passed = 0,
        failed = 0;
    function check(label, ok) {
        console.log(ok ? "PASS" : "FAIL", label);
        if (ok) passed++;
        else failed++;
    }
    async function scenario(run) {
        const dir = folder();
        try {
            seed(dir);
            const a = host(dir),
                b = host(dir);
            await sleep(15);
            await run(a, b, () => read(dir), dir);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }
    {
        const dir = folder();
        try {
            seed(dir);
            const sounds = "Essential Sound Effects";
            const old = path.resolve(__dirname, "..", "assets", sounds);
            const current = path.join(dir, "StudioComposer", sounds);
            const legacy = path.join(old, "Click", "Mouse.wav").toLowerCase();
            const installed = path.join(current, "Click", "Mouse.wav").toLowerCase();
            const custom = path.join(old + " Personal", "Mouse.wav").toLowerCase();
            const node = base => "cat_ap_root::" + path.join(base, "Click");
            const key = base => node(base) + "::file::" + path.join(base, "Click", "Mouse.wav");
            const data = {
                ...read(dir),
                categories: [
                    cat("cat_mylibrary"),
                    { ...cat("sounds"), files: [legacy, custom, installed] }
                ],
                folderDirectFilesMap: { "sounds::virtual://pins": [legacy.replaceAll("\\", "/"), custom] },
                favorites: [legacy, custom],
                nodeLabels: { [key(old)]: "red" },
                focusedNodeId: node(old),
                audioMarkersMap: { [legacy]: 0.45, [installed]: 0.6 },
                audioInOutMap: { [legacy]: { in: 0.2, out: 0.8 } },
                hiddenPrepackagedItems: [key(old)]
            };
            fs.writeFileSync(file(dir), JSON.stringify(data));
            const migrated = host(dir).state;
            check("old SFX favorites move without changing user folders",
                migrated.favorites.has(installed) && migrated.favorites.has(custom) && !migrated.favorites.has(legacy));
            const direct = migrated.categories.find(c => c.id === "sounds").files;
            const pinned = migrated.folderDirectFilesMap["sounds::virtual://pins"];
            check("bundled SFX in user categories and attached folders migrate only once",
                [direct, pinned].every(files => files.length === 2 &&
                    files[0].toLowerCase() === installed && files[1] === custom));
            check("existing pack markers win on collisions",
                migrated.audioMarkersMap[installed] === 0.6 && !(legacy in migrated.audioMarkersMap));
            check("old SFX In and Out follow the pack path", migrated.audioInOutMap[installed]?.out === 0.8);
            check("SFX labels, focus and hidden entries follow the pack path",
                migrated.nodeLabels[key(current)] === "red" && migrated.focusedNodeId === node(current) &&
                migrated.hiddenPrepackagedItems.includes(key(current)));
            const saved = read(dir);
            host(dir);
            check("SFX migration persists without a pack download and is idempotent",
                saved.favorites.includes(installed) && !fs.existsSync(current) &&
                saved.categories.find(c => c.id === "sounds").files[0].toLowerCase() === installed &&
                saved.folderDirectFilesMap["sounds::virtual://pins"][0].toLowerCase() === installed &&
                JSON.stringify(read(dir)) === JSON.stringify(saved));
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }
    await scenario(async (a, b, r) => {
        add(a);
        await sleep(15);
        zoom(b);
        check(
            "first settings write preserves category and saves zoom",
            has(r(), "extra") && r().gridScale === 0.61
        );
        check("local fallback preserves category", !!b.backup() && has(b.backup(), "extra"));
        check("memory sees the new category", has(b.state, "extra"));
        zoom(b, 0.87);
        check("second settings write preserves category", has(r(), "extra") && r().gridScale === 0.87);
    });
    await scenario((a, b, r) => {
        add(a);
        b.focusFolderNode("cat_mylibrary");
        check("focus and category", has(r(), "extra") && r().focusedNodeId === "cat_mylibrary");
    });
    await scenario((a, b, r) => {
        volume(a);
        zoom(b);
        check("independent settings", r().gridScale === 0.61 && r().previewVolume === 0.4);
    });
    await scenario((a, b, r, dir) => {
        const t = fs.statSync(file(dir)).mtimeMs;
        add(a);
        fs.utimesSync(file(dir), new Date(t + 3), new Date(t + 3));
        zoom(b);
        check("3ms mtime gap", has(r(), "extra") && r().gridScale === 0.61);
    });
    await scenario((a, b, r, dir) => {
        add(a);
        const c = host(dir, true);
        zoom(c);
        check("failed startup read preserves disk", has(r(), "extra"));
    });
    await scenario((a, b, r) => {
        add(a, "A");
        add(b, "B");
        check("two independent category additions", has(r(), "A") && has(r(), "B"));
    });
    await scenario((a, b, r) => {
        a.state.favorites.add("X");
        a.saveConfig();
        b.state.favorites.add("Y");
        b.saveConfig();
        check("two favorites", r().favorites.includes("X") && r().favorites.includes("Y"));
    });
    await scenario((a, b, r) => {
        a.state.categories[0].files.push("a.wav");
        a.saveConfig();
        b.state.categories[0].files.push("b.wav");
        b.saveConfig();
        check("same category, independent file additions", r().categories[0].files.length === 2);
    });
    await scenario((a, b, r, dir) => {
        fs.writeFileSync(file(dir), "{partial");
        zoom(b);
        check("unreadable JSON not overwritten", fs.readFileSync(file(dir), "utf8") === "{partial");
    });
    await scenario((a, b, r, dir) => {
        add(a);
        b.io.renameSync = () => {
            throw Object.assign(Error("blocked"), { code: "EACCES" });
        };
        zoom(b);
        check("failed rename preserves disk", has(r(), "extra") && r().gridScale === 1);
        delete b.io.renameSync;
        zoom(b, 0.74);
        check("can retry after error", has(r(), "extra") && r().gridScale === 0.74);
    });
    await scenario((a, b, r, dir) => {
        add(a, "X");
        const c = host(dir),
            d = host(dir);
        c.state.categories = c.state.categories.filter((x) => x.id !== "X");
        c.saveConfig();
        add(d, "Y");
        check("deletion survives unrelated addition", !has(r(), "X") && has(r(), "Y"));
    });
    await scenario((a, b, r) => {
        a.state.nodeLabels["one"] = "blue";
        a.saveConfig();
        b.state.nodeLabels["two"] = "red";
        b.saveConfig();
        check("independent labels", r().nodeLabels.one === "blue" && r().nodeLabels.two === "red");
    });
    await scenario((a, b, r, dir) => {
        const state = r();
        state.futureKey = { a: 1 };
        fs.writeFileSync(file(dir), JSON.stringify(state));
        zoom(a);
        check("unknown fields survive", r().futureKey?.a === 1);
    });
    await scenario((a, b, r, dir) => {
        const stale = host(dir);
        add(a);
        zoom(stale);
        stale.state.categories[0].files.push("new.wav");
        stale.saveConfig();
        const h = host(dir);
        check(
            "edit then reload",
            has(h.state, "extra") && h.state.categories[0].files.includes("new.wav") && h.state.gridScale === 0.61
        );
    });
    await scenario((a, b, r, dir) => {
        const before = fs.readFileSync(file(dir), "utf8");
        b.io.readFileSync = () => {
            throw Object.assign(Error("busy"), { code: "EBUSY" });
        };
        zoom(b);
        check("blocked read during save", fs.readFileSync(file(dir), "utf8") === before);
        delete b.io.readFileSync;
    });
    await scenario((a, b, r, dir) => {
        const blank = folder();
        try {
            fs.mkdirSync(path.dirname(file(blank)), { recursive: true });
            const fresh = host(blank);
            add(fresh);
            zoom(fresh);
            const again = host(blank);
            check("fresh profile persists", has(again.state, "extra") && again.state.gridScale === 0.61);
        } finally {
            fs.rmSync(blank, { recursive: true, force: true });
        }
    });
    await scenario((a, b, r, dir) => {
        const asset = { ...cat("cat_ap_root"), isAssetPack: true };
        b.state.categories.push(asset);
        add(a);
        zoom(b);
        check("Asset Pack retained in memory only", b.state.categories.includes(asset) && !has(r(), "cat_ap_root"));
    });
    await scenario((a, b, r, dir) => {
        add(a, "old");
        const c = host(dir),
            d = host(dir);
        c.state.categories[1].name = "renamed";
        c.saveConfig();
        d.state.categories[1].files.push("clip.wav");
        d.saveConfig();
        const result = r().categories.find((x) => x.id === "old");
        check("rename and file add coexist", result?.name === "renamed" && result.files.includes("clip.wav"));
    });
    await scenario((a, b, r, dir) => {
        a.state.categories[0].folders.push({ path: "C:/demo", name: "Demo", id: "demo" });
        a.saveConfig();
        const c = host(dir),
            d = host(dir);
        c.state.categories[0].folders[0].name = "Edited";
        c.saveConfig();
        d.state.categories[0].folders.push({ path: "C:/new", name: "New", id: "new" });
        d.saveConfig();
        const folders = r().categories[0].folders;
        check("folder rename and add", folders.length === 2 && folders.some((f) => f.name === "Edited"));
    });
    await scenario((a, b, r, dir) => {
        a.state.favorites.add("old");
        a.saveConfig();
        const c = host(dir),
            d = host(dir);
        c.state.favorites.delete("old");
        c.saveConfig();
        d.state.favorites.add("new");
        d.saveConfig();
        check("favorite removal and addition", r().favorites.length === 1 && r().favorites[0] === "new");
    });
    await scenario((a, b, r, dir) => {
        a.state.audioMarkersMap = { first: 0.42 };
        a.saveConfig();
        b.state.audioMarkersMap = { second: 0.7 };
        b.saveConfig();
        check(
            "independent audio markers",
            r().audioMarkersMap.first === 0.42 && r().audioMarkersMap.second === 0.7
        );
    });
    await scenario((a, b, r, dir) => {
        const lock = file(dir) + ".lock";
        const token = JSON.stringify({ pid: process.pid, token: "other", ts: Date.now() });
        fs.writeFileSync(lock, token);
        zoom(a);
        check(
            "respect foreign lock",
            fs.existsSync(lock) && fs.readFileSync(lock, "utf8") === token && r().gridScale === 1
        );
        if (fs.existsSync(lock)) fs.unlinkSync(lock);
        zoom(a, 0.87);
        check("retry after release", r().gridScale === 0.87);
    });
    await scenario((a, b, r, dir) => {
        add(a, "extra");
        const c = host(dir),
            d = host(dir);
        c.state.categories[1].files.push("protected.wav");
        c.saveConfig();
        d.state.categories.pop();
        d.saveConfig();
        check(
            "stale delete cannot erase another edit",
            r().categories.some((x) => x.files.includes("protected.wav"))
        );
    });
    await scenario((a, b, r, dir) => {
        const old = r();
        old.categories = [cat("personal")];
        old.previewVolume = 0.2;
        delete old.previewVolumeMax100V1;
        fs.writeFileSync(file(dir), JSON.stringify(old));
        const c = host(dir);
        zoom(c);
        check("legacy profile keeps My Library after save", has(c.state, "cat_mylibrary"));
        check("legacy volume migration survives save", c.state.previewVolume === 1 && r().previewVolume === 1);
    });
    await scenario((a, b, r, dir) => {
        add(a, "existing");
        const c = host(dir);
        c.io.renameSync = () => {
            throw Error("busy");
        };
        add(c, "pending");
        delete c.io.renameSync;
        zoom(c);
        c.saveConfig();
        check(
            "failed library mutation survives intervening settings save",
            has(r(), "pending") && has(r(), "existing")
        );
    });
    await scenario((a, b, r, dir) => {
        const lock = file(dir) + ".lock";
        b.io.writeFileSync = (f, ...args) => {
            fs.writeFileSync(f, ...args);
            if (f.endsWith(".tmp"))
                fs.writeFileSync(lock, JSON.stringify({ token: "replacement", ts: Date.now() }));
        };
        zoom(b);
        check(
            "writer losing lock stops before rename",
            r().gridScale === 1 &&
                fs.existsSync(lock) &&
                JSON.parse(fs.readFileSync(lock, "utf8")).token === "replacement"
        );
    });
    await scenario(async (a, b, r, dir) => {
        const lock = file(dir) + ".lock";
        fs.writeFileSync(lock, JSON.stringify({token:"other", ts: Date.now()}));
        const start = performance.now();
        add(a, "queued");
        zoom(a, 0.89);
        check("contended saves return promptly without writing", performance.now() - start < 250 && !has(r(), "queued"));
        fs.unlinkSync(lock);
        add(b, "other");
        await waitFor(() => has(r(), "queued"));
        check("automatic retry preserves both hosts and newest pending prefs", has(r(), "queued") && has(r(), "other") && r().gridScale === 0.89);
        a.panel.config.disposeConfigSync();
    });
    await scenario(async (a, b, r, dir) => {
        const updates = [];
        b.panel.config.startConfigSync(keys => updates.push(keys));
        try {
            add(a, "remote");
            await waitFor(() => has(b.state, "remote"));
            check("atomic rename updates the second open panel without another save", has(b.state,"remote") && updates.length === 1);
            b.state.categories.push(cat("unsaved"));
            zoom(a, 0.67);
            await waitFor(() => b.state.gridScale === 0.67);
            check("live refresh preserves pending local data without writing back", b.state.gridScale === 0.67 && has(b.state,"unsaved") && !has(r(),"unsaved"));
            b.saveConfig();
            await sleep(250);
            check("no self feedback after save", has(r(),"unsaved") && updates.length === 2);
        } finally { b.panel.config.disposeConfigSync(); }
        zoom(a, 0.94);
        await sleep(200);
        check("closed panel stops receiving external changes", b.state.gridScale === 0.67);
    });
    await scenario(async (a, b, r, dir) => {
        b.panel.config.startConfigSync(() => {});
        try {
            b.state.editingNodeKey = "cat_mylibrary";
            add(a, "during-rename");
            await sleep(200);
            check("an active rename delays remote rendering", !has(b.state, "during-rename"));
            b.state.editingNodeKey = null;
            await waitFor(() => has(b.state, "during-rename"));
            check("remote edits arrive after rename", has(b.state, "during-rename"));
            const valid = r();
            fs.writeFileSync(file(dir), "{invalid");
            await sleep(200);
            check("invalid external data preserves the last good view and backup",
                has(b.state, "during-rename") && has(b.backup(), "during-rename"));
            valid.categories = valid.categories.filter(c => c.id !== "during-rename");
            fs.writeFileSync(file(dir), JSON.stringify(valid));
            await waitFor(() => !has(b.state, "during-rename"));
            check("remote deletion arrives after recovery", !has(b.state, "during-rename"));
            zoom(b, 0.61);
            check("preference write cannot revive a remotely deleted category", !has(r(), "during-rename"));
        } finally {
            b.panel.config.disposeConfigSync();
        }
    });
    await scenario(async (a, b, r, dir) => {
        const lock = file(dir) + ".lock";
        fs.writeFileSync(lock, JSON.stringify({token:"other", ts:Date.now()}));
        add(a, "closing");
        fs.unlinkSync(lock);
        a.panel.config.disposeConfigSync();
        check("closing flushes the pending edit after lock release", has(r(), "closing"));
        const before = fs.readFileSync(file(dir), "utf8");
        a.state.gridScale = 0.35;
        await sleep(150);
        check("no retry after dispose", fs.readFileSync(file(dir), "utf8") === before);
    });
    await scenario((a,b,r) => {
        zoom(a, 0.43);
        zoom(b, 0.81);
        check("same preference resolves to latest explicit edit and signals a conflict", r().gridScale === 0.81 && b.messages.some(m => /conflict/i.test(m)));
    });
    await scenario(async (a, b, r, dir) => {
        const children = ["zoom", "volume"].map(() => fork(__filename, ["child", dir], { timeout: 8000 }));
        const message = (c) =>
            new Promise((resolve, reject) => {
                c.once("message", resolve);
                c.once("error", reject);
                c.once("exit", (code) => reject(Error("worker exited unexpectedly: " + code)));
            });
        try {
            await Promise.all(children.map(message));
            const done = Promise.all(children.map(message));
            children[0].send("zoom");
            children[1].send("volume");
            await done;
            check("two processes write different settings", r().gridScale === 0.61 && r().previewVolume === 0.4);
            check(
                "no lock or temp left behind",
                fs.readdirSync(path.dirname(file(dir))).every((n) => !/(lock|tmp)$/.test(n))
            );
        } finally {
            for (const c of children) if (c.connected) c.kill();
        }
    });
    console.log({ passed, failed });
    if (failed) process.exitCode = 1;
}
