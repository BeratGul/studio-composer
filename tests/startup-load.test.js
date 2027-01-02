"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path").win32;
const vm = require("node:vm");
const { fixture } = require("./panelHarness");

function boot() {
    let probes = 0;
    const fs = {
        existsSync(file) { probes++; return !file.endsWith("missing.wav"); },
        statSync(file) {
            probes++;
            if (file.endsWith("missing.wav")) throw Object.assign(Error("missing"), { code: "ENOENT" });
            return { size: 40, mtimeMs: 10 };
        }
    };
    const { panel, context } = fixture({}, {
        environment: { hasNode: true, fs, path },
        tree: { renderFolderTree() {} }, filter: { applyFiltersAndRenderGrid() {} },
        assetPack: { appendAssetPack() {} }, watcher: { syncWatchManagerFromState() {} }
    });
    const { state } = panel.model;
    const cat = state.categories[0];
    const start = () => panel.scan.scanAllLibraryFolders(null, true);
    return { state, cat, context, start, probes: () => probes };
}

test("first scan of 10,000 direct files probes each path once and skips missing entries", () => {
    const h = boot();
    h.cat.files = Array.from({length: 10000}, (_, i) => "C:\\FX\\sound" + i + ".wav");
    h.cat.files.push("C:\\FX\\missing.wav");
    h.start();
    assert.equal(h.state.allAssets.length, 10000);
    assert.equal(h.state.assetsByNormPath.get("c:\\fx\\sound1.wav").size, 40);
    assert.equal(h.cat._directFileAssets[2].name, "sound2.wav");
    assert.ok(h.probes() <= 10001, "probes: " + h.probes());
});

test("first scan indexes virtual siblings without repeatedly normalizing the entire child list", () => {
    const h = boot();
    const root = { name: "root", path: "virtual://collection", isVirtual: true };
    const key = h.cat.id + "::" + root.path;
    h.cat.folders = [root];
    const folders = Array.from({ length: 1500 }, (_, i) => ({
        name: "folder" + i, path: "virtual://folder" + i, isVirtual: true
    }));
    h.state.virtualSubfoldersMap = { [key]: [...folders, folders[1], root] };
    // Instrument just this panel's isolated realm. Count operations rather than timing CI.
    vm.runInContext('globalThis.folds = 0; const fold = String.prototype.toLowerCase;' +
        'String.prototype.toLowerCase = function () { folds++; return fold.call(this); };', h.context);
    h.start();
    const children = h.state.folderTreeMap.get(key).childrenDirs;
    assert.equal(children.length, 1500);
    assert.equal(children[10], "virtual://folder10");
    assert.ok(h.context.folds < 1500 * 30, "case folds: " + h.context.folds);
});

test("attached and direct files retain distinct folder placement and skip missing paths", () => {
    const h = boot();
    const root = { name: "Imported", path: "virtual://imported", isVirtual: true };
    const key = h.cat.id + "::" + root.path;
    h.cat.folders = [root];
    h.state.folderDirectFilesMap = { [key]: ["C:\\FX\\sound.wav", "C:\\FX\\missing.wav"] };
    h.cat.files = ["C:\\FX\\sound.wav"];
    h.start();
    assert.equal(h.state.allAssets.length, 1);
    assert.equal(h.state.folderTreeMap.get(key).files.length, 1);
    assert.ok(h.state.folderTreeMap.get(key).files[0].isAttachedFolderFile);
    assert.equal(h.cat._directFileAssets.length, 1);
    assert.ok(h.cat._directFileAssets[0].isDirectCategoryFile);
});
