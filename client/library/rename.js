"use strict";
window.SCPanelFactories.rename = function createRename(panel) {
    const { state } = panel.model;
    const { dom } = panel;
    const { saveConfig } = panel.config;
    const { mountedGridCards, updateVirtualGridWindow } = panel.grid;
    const { renderFolderTree } = panel.tree;
    const { applyFiltersAndRenderGrid } = panel.filter;
    const { scanAllLibraryFolders } = panel.scan;
    const { deleteSingleTreeNode } = panel.removal;

    function bindActiveInlineRenameInput() {
        if (!state.editingNodeKey || !dom.folderTree) return;
        const input = dom.folderTree.querySelector(".tree-inline-rename-input");
        if (!input) {
            // Clear stuck editingNodeKey if target row is collapsed or filtered out so hotkeys & Watcher never deadlock
            state.editingNodeKey = null;
            state.editingNodeIsNew = false;
            return;
        }
        const nodeKey = input.getAttribute("data-inline-rename-key") || state.editingNodeKey;
        let finished = false;

        const focusAndSelectAll = () => {
            try {
                input.focus();
                input.select();
                input.setSelectionRange(0, input.value.length);
            } catch (e) {}
        };
        focusAndSelectAll();
        requestAnimationFrame(focusAndSelectAll);
        setTimeout(focusAndSelectAll, 15);

        const stopEvent = (ev) => {
            ev.stopPropagation();
        };
        input.addEventListener("mousedown", stopEvent);
        input.addEventListener("click", stopEvent);
        input.addEventListener("dblclick", stopEvent);
        input.addEventListener("dragstart", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
        });
        input.addEventListener("contextmenu", stopEvent);

        input.addEventListener("keydown", (ev) => {
            ev.stopPropagation();
            if (ev.key === "Enter") {
                ev.preventDefault();
                if (finished) return;
                finished = true;
                commitInlineRename(nodeKey, input.value);
            } else if (ev.key === "Escape") {
                ev.preventDefault();
                if (finished) return;
                finished = true;
                cancelInlineRename(nodeKey);
            }
        });

        input.addEventListener("blur", () => {
            if (finished) return;
            finished = true;
            commitInlineRename(nodeKey, input.value);
        });
    }

    function startInlineRename(nodeKey, isNewFolderFlag) {
        if (!nodeKey) return;
        if (nodeKey.startsWith("cat_") && !nodeKey.includes("::")) {
            const cat = state.categories.find((c) => c.id === nodeKey);
            const canRename = window.SCCategoryTreeState
                ? window.SCCategoryTreeState.canRenameCategory(cat || nodeKey)
                : Boolean(cat && !cat.isAssetPack && nodeKey !== "cat_mylibrary");
            if (!canRename) return;
        } else if (nodeKey.startsWith("cat_ap_")) {
            return;
        }
        state.editingNodeKey = nodeKey;
        state.editingNodeIsNew = Boolean(isNewFolderFlag);
        renderFolderTree();
    }

    function startInlineCardRename(asset, treeFileKey) {
        if (!asset || !treeFileKey || !dom.assetGrid) return;
        let cardEl = Array.from(dom.assetGrid.querySelectorAll(".grid-view-item")).find(
            (el) => el._asset && el._asset.normPath === asset.normPath
        );
        if (!cardEl && dom.gridScroller && Array.isArray(state.filteredAssets)) {
            const assetIdx = state.filteredAssets.findIndex((a) => a && a.normPath === asset.normPath);
            if (assetIdx !== -1) {
                dom.gridScroller.scrollTop = panel.grid.revealAssetTop(assetIdx);
                updateVirtualGridWindow(false, false);
                cardEl = mountedGridCards.get(assetIdx) || Array.from(dom.assetGrid.querySelectorAll(".grid-view-item")).find(
                    (el) => el._asset && el._asset.normPath === asset.normPath
                );
            }
        }
        const nameEl = cardEl ? cardEl.querySelector(".grid-view-item__label__name") : null;
        if (!nameEl) {
            startInlineRename(treeFileKey, false);
            return;
        }
        if (nameEl.querySelector("input")) return;
        const origName = asset.name || "";
        const input = document.createElement("input");
        input.type = "text";
        input.className = "tree-inline-rename-input grid-inline-rename-input";
        input.value = origName;
        input.spellcheck = false;
        nameEl.classList.add("is-renaming");
        nameEl.textContent = "";
        nameEl.appendChild(input);
        state.editingNodeKey = treeFileKey;
        state.editingNodeIsNew = false;

        let finished = false;
        const focusSelect = () => {
            try {
                input.focus();
                input.select();
                input.setSelectionRange(0, input.value.length);
            } catch (e) {}
        };
        focusSelect();
        requestAnimationFrame(focusSelect);
        setTimeout(focusSelect, 15);

        const stop = (ev) => ev.stopPropagation();
        input.addEventListener("mousedown", stop);
        input.addEventListener("click", stop);
        input.addEventListener("dblclick", stop);
        input.addEventListener("contextmenu", stop);
        input.addEventListener("dragstart", (ev) => { ev.preventDefault(); ev.stopPropagation(); });

        input.addEventListener("keydown", (ev) => {
            ev.stopPropagation();
            if (ev.key === "Enter") {
                ev.preventDefault();
                if (finished) return;
                finished = true;
                nameEl.classList.remove("is-renaming");
                commitInlineRename(treeFileKey, input.value);
            } else if (ev.key === "Escape") {
                ev.preventDefault();
                if (finished) return;
                finished = true;
                state.editingNodeKey = null;
                state.editingNodeIsNew = false;
                nameEl.classList.remove("is-renaming");
                nameEl.textContent = origName;
            }
        });

        input.addEventListener("blur", () => {
            if (finished) return;
            finished = true;
            nameEl.classList.remove("is-renaming");
            commitInlineRename(treeFileKey, input.value);
        });
    }

    function commitInlineRename(nodeKey, rawNewValue) {
        const trimmed = String(rawNewValue || "").trim();
        state.editingNodeKey = null;
        state.editingNodeIsNew = false;

        if (!nodeKey) {
            renderFolderTree();
            return;
        }

        if (!state.customNodeNames) state.customNodeNames = {};

        if (nodeKey.startsWith("cat_") && !nodeKey.includes("::")) {
            const cat = state.categories.find((c) => c.id === nodeKey);
            const canRename = window.SCCategoryTreeState
                ? window.SCCategoryTreeState.canRenameCategory(cat || nodeKey)
                : Boolean(cat && !cat.isAssetPack && nodeKey !== "cat_mylibrary");
            if (cat && canRename && trimmed) {
                cat.name = trimmed;
            }
        } else if (nodeKey.includes("::file::")) {
            if (trimmed) {
                state.customNodeNames[nodeKey] = trimmed;
                for (const a of state.allAssets) {
                    if (a.fileKey === nodeKey || (a.categoryId + "::file::" + a.path) === nodeKey) {
                        a.name = trimmed;
                        a._nameLower = undefined;
                    }
                }
            }
        } else if (nodeKey.includes("::")) {
            const parts = nodeKey.split("::");
            const catId = parts[0];
            const folderPath = parts.slice(1).join("::");
            const finalName = trimmed || "New Folder";
            state.customNodeNames[nodeKey] = finalName;

            const cat = state.categories.find((c) => c.id === catId);
            if (cat && Array.isArray(cat.folders)) {
                const rf = cat.folders.find((f) => f.path.toLowerCase() === folderPath.toLowerCase());
                if (rf) rf.name = finalName;
            }
            if (state.virtualSubfoldersMap) {
                for (const pKey of Object.keys(state.virtualSubfoldersMap)) {
                    const arr = state.virtualSubfoldersMap[pKey];
                    if (Array.isArray(arr)) {
                        for (const sf of arr) {
                            if (sf && String(sf.path).toLowerCase() === folderPath.toLowerCase()) {
                                sf.name = finalName;
                            }
                        }
                    }
                }
            }
            const info = state.folderTreeMap.get(nodeKey);
            if (info) info.name = finalName;
        }

        saveConfig();
        renderFolderTree();
        applyFiltersAndRenderGrid({ preserveScroll: true });
    }

    function cancelInlineRename(nodeKey) {
        const wasNew = state.editingNodeIsNew;
        state.editingNodeKey = null;
        state.editingNodeIsNew = false;
        if (wasNew && nodeKey && nodeKey.includes("::") && !nodeKey.includes("::file::")) {
            deleteSingleTreeNode(nodeKey, true);
            saveConfig();
            scanAllLibraryFolders();
            return;
        }
        renderFolderTree();
    }

    return { bindActiveInlineRenameInput, startInlineRename, startInlineCardRename };
};
