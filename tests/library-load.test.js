"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { fixture } = require("./panelHarness");

function library() {
    const { panel } = fixture({}, { grid: { renderAssetGrid() {} } });
    const { state } = panel.model;
    return function select(items, ...nodes) {
        state.allAssets = items;
        state.selectedFolderIds = new Set(nodes);
        panel.filter.applyFiltersAndRenderGrid();
        return state.filteredAssets.map(item => item.normPath);
    };
}

test("multiple folders respect path boundaries, virtual ancestry, direct files and variant rules", () => {
    const select = library();
    const row = (normPath, props) => ({ normPath, categoryId: "cat_a", folderPath: "C:\\FX", ...props });
    const rows = [
        row("parent", { name: "Bell", variants: [{}] }),
        row("child", { folderPath: "C:\\FX\\Bell", isVariantChild: true, variantParentPath: "c:\\fx\\bell" }),
        row("similar", { folderPath: "C:\\FX2" }),
        row("direct", { isDirectCategoryFile: true }),
        row("virtual", { folderPath: "D:\\abc", ancestorNodeKeys: ["cat_a::virtual://BeLl"] }),
        row("parent"), row("other", { categoryId: "cat_b" })
    ];
    assert.deepEqual(select(rows, "cat_a::C:\\fx", "cat_a::virtual://bell"), ["parent", "virtual"]);
    assert.deepEqual(select(rows, "cat_a::C:\\fx\\bell"), ["child"]);
    assert.deepEqual(select(rows, "cat_a", "cat_b::C:\\FX"), ["parent", "similar", "direct", "virtual", "other"]);
    assert.deepEqual(select(rows, "cat_a::C:\\FX2"), ["similar"]);
});

test("20,000 assets and 100 selected folders read each folder path a bounded number of times", () => {
    const select = library();
    let reads = 0;
    const rows = Array.from({ length: 20000 }, (_, i) => ({
        normPath: String(i), categoryId: "cat_a",
        get folderPath() { reads++; return "C:\\FX\\" + i + "\\nested"; }
    }));
    const folders = Array.from({ length: 100 }, (_, i) => "cat_a::C:\\fx\\" + i);
    assert.equal(select(rows, ...folders).length, 100);
    assert.ok(reads <= rows.length * 2, "folder reads: " + reads);
});
