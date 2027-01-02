"use strict";
window.SCPanelFactories.removal = function createRemoval(panel) {
    const { path, SAVED_ELEMENTS_DIR } = panel.environment;
    const { state } = panel.model;
    const { showToast } = panel.ui;
    const { saveConfig } = panel.config;
    const { openConfirmModal } = panel.dialogs;
    const { scanAllLibraryFolders } = panel.scan;

    function cleanupFolderTreeMetadataForPrefix(folderKeyPrefix, visited = null) {
        if (!folderKeyPrefix) return;
        const seen = visited || new Set();
        const prefixLower = String(folderKeyPrefix).toLowerCase();
        if (seen.has(prefixLower)) return;
        seen.add(prefixLower);

        const catId = String(folderKeyPrefix).split("::")[0];
        const nestedChildren = (state.virtualSubfoldersMap && Array.isArray(state.virtualSubfoldersMap[folderKeyPrefix]))
            ? state.virtualSubfoldersMap[folderKeyPrefix].slice()
            : [];

        const maps = [
            state.customNodeNames,
            state.nodeLabels,
            state.virtualSubfoldersMap,
            state.folderDirectFilesMap,
            state.excludedSubdirsMap,
            state.excludedFilesMap,
            state.customSubdirOrder
        ];
        for (const mapObj of maps) {
            if (!mapObj || typeof mapObj !== "object") continue;
            for (const k of Object.keys(mapObj)) {
                const kLower = k.toLowerCase();
                if (kLower === prefixLower || kLower.startsWith(prefixLower + "\\")) {
                    delete mapObj[k];
                }
            }
        }
        for (const child of nestedChildren) {
            if (child && child.path) {
                cleanupFolderTreeMetadataForPrefix(catId + "::" + child.path, seen);
            }
        }
    }

    function deleteSingleTreeNode(nodeKey, skipRescan = false) {
        if (!nodeKey) return;

        // Category node
        if (nodeKey.startsWith("cat_") && !nodeKey.includes("::")) {
            deleteCategory(nodeKey, skipRescan);
            return;
        }

        // File node in tree: "catId::file::filePath" or "catId::folderPath::file::filePath"
        if (nodeKey.includes("::file::")) {
            const fileMarkerIdx = nodeKey.indexOf("::file::");
            const leftPart = nodeKey.slice(0, fileMarkerIdx);
            const filePath = nodeKey.slice(fileMarkerIdx + "::file::".length);
            const catId = leftPart.includes("::") ? leftPart.split("::")[0] : leftPart;
            const parentFolderKey = leftPart.includes("::") ? leftPart : null;
            const cat = state.categories.find((c) => c.id === catId);

            // Soft-delete for pre-packaged (Asset Pack) item
            if ((cat && cat.isAssetPack) || catId.startsWith("cat_ap_")) {
                if (window.SCCategoryTreeState && typeof window.SCCategoryTreeState.hidePrepackagedItem === "function") {
                    window.SCCategoryTreeState.hidePrepackagedItem(state, nodeKey);
                }
                if (state.selectedAsset && String(state.selectedAsset.path).toLowerCase() === filePath.toLowerCase()) {
                    panel.selection.deselectAssetCard();
                }
                if (state.selectedNodeIds) state.selectedNodeIds.delete(nodeKey);
                if (state.selectedFolderIds) state.selectedFolderIds.delete(nodeKey);
                if (state.selectedGridNormPaths) state.selectedGridNormPaths.delete(filePath.toLowerCase());
                if (state.selectedTreeFileKey === nodeKey) state.selectedTreeFileKey = null;
                if (!skipRescan) {
                    saveConfig();
                    scanAllLibraryFolders();
                }
                return;
            }

            const fileLow = String(filePath).toLowerCase();
            const isOwnedSaved = Boolean(
                SAVED_ELEMENTS_DIR &&
                window.SCTimelineSaver &&
                typeof window.SCTimelineSaver.isOwnedTimelineElementPath === "function" &&
                window.SCTimelineSaver.isOwnedTimelineElementPath(filePath, SAVED_ELEMENTS_DIR)
            );
            const otherRefExists = state.categories.some((c) => c && c.id !== catId && Array.isArray(c.files) && c.files.some((fp) => String(fp).toLowerCase() === fileLow)) ||
                Boolean(state.folderDirectFilesMap && Object.keys(state.folderDirectFilesMap).some((pk) => pk !== parentFolderKey && Array.isArray(state.folderDirectFilesMap[pk]) && state.folderDirectFilesMap[pk].some((fp) => String(fp).toLowerCase() === fileLow)));
            if (isOwnedSaved && !otherRefExists && typeof window.SCTimelineSaver.deleteTimelineElementFilesIfOwned === "function") {
                const delRes = window.SCTimelineSaver.deleteTimelineElementFilesIfOwned(filePath, SAVED_ELEMENTS_DIR);
                if (!delRes || !delRes.deleted) {
                    showToast("Could not delete saved asset from disk (file may be in use)");
                    return;
                }
            }

            if (cat && Array.isArray(cat.files)) {
                cat.files = cat.files.filter((fp) => fp.toLowerCase() !== fileLow);
            }
            if (parentFolderKey) {
                if (state.folderDirectFilesMap && Array.isArray(state.folderDirectFilesMap[parentFolderKey])) {
                    state.folderDirectFilesMap[parentFolderKey] = state.folderDirectFilesMap[parentFolderKey].filter(
                        (fp) => fp.toLowerCase() !== fileLow
                    );
                }
                if (!state.excludedFilesMap) state.excludedFilesMap = {};
                if (!Array.isArray(state.excludedFilesMap[parentFolderKey])) {
                    state.excludedFilesMap[parentFolderKey] = [];
                }
                if (!state.excludedFilesMap[parentFolderKey].some((fp) => fp.toLowerCase() === fileLow)) {
                    state.excludedFilesMap[parentFolderKey].push(filePath);
                }
            }

            if (state.customNodeNames) delete state.customNodeNames[nodeKey];
            if (state.selectedAsset && String(state.selectedAsset.path).toLowerCase() === fileLow) {
                panel.selection.deselectAssetCard();
            }
            if (state.selectedNodeIds) state.selectedNodeIds.delete(nodeKey);
            if (state.selectedFolderIds) state.selectedFolderIds.delete(nodeKey);
            if (state.selectedGridNormPaths) state.selectedGridNormPaths.delete(fileLow);
            if (state.selectedTreeFileKey === nodeKey) state.selectedTreeFileKey = null;

            if (!skipRescan) {
                saveConfig();
                scanAllLibraryFolders(undefined, false, { preserveScroll: true });
            }
            return;
        }

        // Folder node in tree: "catId::folderPath"
        if (nodeKey.includes("::")) {
            const parts = nodeKey.split("::");
            const catId = parts[0];
            const folderPath = parts.slice(1).join("::");
            const cat = state.categories.find((c) => c.id === catId);
            const nodeEntry = state.folderTreeMap ? state.folderTreeMap.get(nodeKey) : null;
            const parentKey = nodeEntry && (nodeEntry.parentKey || nodeEntry.parentNodeKey)
                ? (nodeEntry.parentKey || nodeEntry.parentNodeKey)
                : null;

            // Soft-delete for pre-packaged (Asset Pack) subfolder
            if ((cat && cat.isAssetPack) || catId.startsWith("cat_ap_")) {
                if (window.SCCategoryTreeState && typeof window.SCCategoryTreeState.hidePrepackagedSubfolder === "function") {
                    window.SCCategoryTreeState.hidePrepackagedSubfolder(state, nodeKey);
                }
                if (state.focusedNodeId && String(state.focusedNodeId).toLowerCase().startsWith(nodeKey.toLowerCase())) {
                    state.focusedNodeId = null;
                }
                if (state.selectedNodeIds) state.selectedNodeIds.delete(nodeKey);
                if (state.selectedFolderIds) state.selectedFolderIds.delete(nodeKey);
                if (state.selectedNodeId === nodeKey) {
                    state.selectedNodeId = parentKey || catId;
                }
                if (!skipRescan) {
                    saveConfig();
                    scanAllLibraryFolders();
                }
                return;
            }

            let removedFromRoot = false;
            if (cat && Array.isArray(cat.folders)) {
                const beforeLen = cat.folders.length;
                cat.folders = cat.folders.filter((f) => String(f.path).toLowerCase() !== folderPath.toLowerCase());
                if (cat.folders.length !== beforeLen) removedFromRoot = true;
            }

            if (parentKey && state.virtualSubfoldersMap && Array.isArray(state.virtualSubfoldersMap[parentKey])) {
                state.virtualSubfoldersMap[parentKey] = state.virtualSubfoldersMap[parentKey].filter(
                    (f) => String(f.path).toLowerCase() !== folderPath.toLowerCase()
                );
            }
            // Also check all virtualSubfoldersMap lists in case parentKey wasn't in folderTreeMap
            if (state.virtualSubfoldersMap) {
                for (const pk of Object.keys(state.virtualSubfoldersMap)) {
                    if (pk.startsWith(catId + "::") && Array.isArray(state.virtualSubfoldersMap[pk])) {
                        state.virtualSubfoldersMap[pk] = state.virtualSubfoldersMap[pk].filter(
                            (f) => String(f.path).toLowerCase() !== folderPath.toLowerCase()
                        );
                    }
                }
            }

            if (!removedFromRoot && parentKey && !String(folderPath).startsWith("virtual://")) {
                if (!state.excludedSubdirsMap) state.excludedSubdirsMap = {};
                if (!Array.isArray(state.excludedSubdirsMap[parentKey])) {
                    state.excludedSubdirsMap[parentKey] = [];
                }
                if (!state.excludedSubdirsMap[parentKey].some((p) => p.toLowerCase() === folderPath.toLowerCase())) {
                    state.excludedSubdirsMap[parentKey].push(folderPath);
                }
            }

            cleanupFolderTreeMetadataForPrefix(nodeKey);
            if (state.focusedNodeId) {
                const fl = String(state.focusedNodeId).toLowerCase();
                const nl = nodeKey.toLowerCase();
                if (fl === nl || fl.startsWith(nl + "\\") || fl.startsWith(nl + "::file::")) {
                    state.focusedNodeId = null;
                }
            }
            if (state.selectedNodeIds) state.selectedNodeIds.delete(nodeKey);
            if (state.selectedFolderIds) state.selectedFolderIds.delete(nodeKey);
            if (state.selectedNodeId === nodeKey) {
                state.selectedNodeId = parentKey || catId;
            }

            if (!skipRescan) {
                saveConfig();
                scanAllLibraryFolders();
            }
        }
    }

    function collectOwnedSavedElementDeletions(targets) {
        if (!SAVED_ELEMENTS_DIR || !window.SCTimelineSaver || typeof window.SCTimelineSaver.isOwnedTimelineElementPath !== "function") {
            return [];
        }
        // Account for whole categories and folder subtrees selected alongside file nodes so mixed multi-select cannot bypass confirmation
        const removedWholeCatIds = new Set();
        const removedFolderKeysLow = new Set();
        const removedFolderPrefixesLow = [];
        const collectFolderSubtree = (folderKey) => {
            if (!folderKey) return;
            const low = String(folderKey).toLowerCase();
            if (removedFolderKeysLow.has(low)) return;
            removedFolderKeysLow.add(low);
            const catId = String(folderKey).split("::")[0];
            if (state.virtualSubfoldersMap && Array.isArray(state.virtualSubfoldersMap[folderKey])) {
                for (const child of state.virtualSubfoldersMap[folderKey]) {
                    if (child && child.path) collectFolderSubtree(catId + "::" + child.path);
                }
            }
        };

        const byPathLow = new Map();
        for (const nodeKey of (targets || [])) {
            if (!nodeKey) continue;
            if (nodeKey.startsWith("cat_") && !nodeKey.includes("::")) {
                const isProtected = nodeKey === "cat_mylibrary" ||
                    (window.SCCategoryTreeState && window.SCCategoryTreeState.isProtectedCategory(nodeKey));
                const catObj = state.categories.find((c) => c.id === nodeKey);
                const isAssetPack = (catObj && catObj.isAssetPack) || String(nodeKey).startsWith("cat_ap_");
                if (!isProtected && !isAssetPack) removedWholeCatIds.add(nodeKey);
                continue;
            }
            if (!nodeKey.includes("::file::")) {
                if (nodeKey.includes("::")) {
                    const catId = nodeKey.split("::")[0];
                    const catObj = state.categories.find((c) => c.id === catId);
                    if (!((catObj && catObj.isAssetPack) || String(catId).startsWith("cat_ap_"))) {
                        removedFolderPrefixesLow.push(String(nodeKey).toLowerCase());
                        collectFolderSubtree(nodeKey);
                    }
                }
                continue;
            }
            const fileMarkerIdx = nodeKey.indexOf("::file::");
            const leftPart = nodeKey.slice(0, fileMarkerIdx);
            const filePath = nodeKey.slice(fileMarkerIdx + "::file::".length);
            const catId = leftPart.includes("::") ? leftPart.split("::")[0] : leftPart;
            const parentFolderKey = leftPart.includes("::") ? leftPart : null;
            const cat = state.categories.find((c) => c.id === catId);
            if ((cat && cat.isAssetPack) || String(catId).startsWith("cat_ap_")) continue;
            if (!window.SCTimelineSaver.isOwnedTimelineElementPath(filePath, SAVED_ELEMENTS_DIR)) continue;

            const low = String(filePath).toLowerCase();
            if (!byPathLow.has(low)) {
                const customLabel = state.customNodeNames && state.customNodeNames[nodeKey];
                const fallbackName = path ? path.basename(filePath, path.extname(filePath)) : filePath;
                byPathLow.set(low, {
                    filePath,
                    displayName: String(customLabel || fallbackName || filePath),
                    removedCatIds: new Set(),
                    removedParentKeys: new Set()
                });
            }
            const entry = byPathLow.get(low);
            if (catId) entry.removedCatIds.add(catId);
            if (parentFolderKey) entry.removedParentKeys.add(parentFolderKey);
        }

        const willErase = [];
        for (const [low, entry] of byPathLow.entries()) {
            const survivesInCat = state.categories.some((c) =>
                c && !removedWholeCatIds.has(c.id) && !entry.removedCatIds.has(c.id) &&
                Array.isArray(c.files) && c.files.some((fp) => String(fp).toLowerCase() === low)
            );
            const survivesInFolder = Boolean(
                state.folderDirectFilesMap && Object.keys(state.folderDirectFilesMap).some((pk) => {
                    if (entry.removedParentKeys.has(pk)) return false;
                    const pkCatId = pk.split("::")[0];
                    if (removedWholeCatIds.has(pkCatId)) return false;
                    const pkLow = pk.toLowerCase();
                    if (removedFolderKeysLow.has(pkLow)) return false;
                    if (removedFolderPrefixesLow.some((pref) => pkLow === pref || pkLow.startsWith(pref + "\\"))) return false;
                    return Array.isArray(state.folderDirectFilesMap[pk]) &&
                        state.folderDirectFilesMap[pk].some((fp) => String(fp).toLowerCase() === low);
                })
            );
            if (!survivesInCat && !survivesInFolder) {
                willErase.push({ filePath: entry.filePath, displayName: entry.displayName });
            }
        }
        return willErase;
    }

    async function deleteSelectedTreeNodes(primaryNodeKey) {
        const activeSet = (state.selectedFolderIds && state.selectedFolderIds.size > 1 && primaryNodeKey && state.selectedFolderIds.has(primaryNodeKey))
            ? state.selectedFolderIds
            : state.selectedNodeIds;
        let targets = (activeSet && activeSet.size > 1 && primaryNodeKey && activeSet.has(primaryNodeKey))
            ? Array.from(activeSet)
            : (primaryNodeKey ? [primaryNodeKey] : []);
        if (targets.length === 1 && primaryNodeKey && primaryNodeKey.includes("::file::") && state.selectedGridNormPaths && state.selectedGridNormPaths.size > 1) {
            const matchedAssets = Array.isArray(state.filteredAssets)
                ? state.filteredAssets.filter((a) => a && state.selectedGridNormPaths.has(a.normPath))
                : [];
            const primaryInSelection = matchedAssets.some((a) => panel.catalog.getAssetTreeFileKey(a) === primaryNodeKey);
            if (primaryInSelection && matchedAssets.length > 1) {
                targets = matchedAssets.map((a) => panel.catalog.getAssetTreeFileKey(a)).filter(Boolean);
            }
        }
        if (targets.length === 0) return;

        const ownedDeletions = collectOwnedSavedElementDeletions(targets);
        if (ownedDeletions.length > 0) {
            const n = ownedDeletions.length;
            const erasedPathSet = new Set(ownedDeletions.map((d) => String(d.filePath).toLowerCase()));
            const otherCount = targets.filter((k) => {
                if (!k || !k.includes("::file::")) return true;
                const fp = k.slice(k.indexOf("::file::") + "::file::".length).toLowerCase();
                return !erasedPathSet.has(fp);
            }).length;
            const title = n === 1
                ? "Permanently Delete Saved Asset?"
                : `Permanently Delete ${n} Saved Assets?`;
            const detail = n === 1
                ? `"${ownedDeletions[0].displayName}" is stored in SavedElements. Removing it permanently deletes its project file, metadata, and preview from disk. This cannot be undone.`
                : `Removing these ${n} saved timeline assets permanently deletes their project files, metadata, and previews from disk. This cannot be undone.`;
            const extra = otherCount > 0 ? ` (${otherCount} other selected item(s) will only be unlinked from the library.)` : "";
            const confirmed = await openConfirmModal({
                title,
                message: detail + extra,
                confirmText: "Delete Permanently",
                danger: true
            });
            if (!confirmed) return;
        }

        for (const key of targets) {
            deleteSingleTreeNode(key, true);
        }
        saveConfig();
        scanAllLibraryFolders(undefined, false, { preserveScroll: true });
    }

    function deleteCategory(categoryId, skipRescan = false) {
        if (window.SCCategoryTreeState && window.SCCategoryTreeState.isProtectedCategory(categoryId)) return;
        if (categoryId === "cat_mylibrary") return;
        const cat = state.categories.find((c) => c.id === categoryId);
        if ((cat && cat.isAssetPack) || String(categoryId).startsWith("cat_ap_")) {
            if (window.SCCategoryTreeState && typeof window.SCCategoryTreeState.hidePrepackagedCategory === "function") {
                window.SCCategoryTreeState.hidePrepackagedCategory(state, categoryId);
            }
            if (state.focusedNodeId === categoryId || String(state.focusedNodeId).startsWith(categoryId + "::")) {
                state.focusedNodeId = null;
            }
            if (state.selectedNodeId === categoryId || String(state.selectedNodeId).startsWith(categoryId + "::")) {
                state.selectedNodeId = "cat_mylibrary";
                state.selectedNodeIds = new Set(["cat_mylibrary"]);
                state.selectedFolderIds = new Set();
                state.selectionAnchorNodeId = "cat_mylibrary";
            }
            if (!skipRescan) {
                saveConfig();
                scanAllLibraryFolders();
            }
            return;
        }
        state.categories = state.categories.filter((c) => c.id !== categoryId);
        if (Array.isArray(state.categoryOrder) && state.categoryOrder.length > 0) {
            state.categoryOrder = state.categoryOrder.filter((id) => id !== categoryId);
        }
        if (!state.categories.some((c) => c.id === "cat_mylibrary")) {
            state.categories.push({ id: "cat_mylibrary", name: "My Library", isProtected: true, folders: [], files: [] });
        }
        // Purge deleted category metadata so orphaned entries never leak fs.watch handles or stale labels
        const catPrefix = categoryId + "::";
        const catMaps = [
            state.virtualSubfoldersMap,
            state.folderDirectFilesMap,
            state.customNodeNames,
            state.nodeLabels,
            state.excludedSubdirsMap,
            state.excludedFilesMap,
            state.customSubdirOrder
        ];
        for (const m of catMaps) {
            if (!m || typeof m !== "object") continue;
            for (const k of Object.keys(m)) {
                if (k === categoryId || k === ("root::" + categoryId) || k.startsWith(catPrefix)) {
                    delete m[k];
                }
            }
        }
        if (state.expandedIds) {
            for (const k of Array.from(state.expandedIds)) {
                if (k === categoryId || k.startsWith(catPrefix)) state.expandedIds.delete(k);
            }
        }
        if (state.focusedNodeId === categoryId || String(state.focusedNodeId).startsWith(catPrefix)) {
            state.focusedNodeId = null;
        }
        if (state.selectedAsset && state.selectedAsset.categoryId === categoryId) {
            panel.selection.deselectAssetCard();
        }
        if (state.selectedNodeId === categoryId || String(state.selectedNodeId).startsWith(catPrefix)) {
            state.selectedNodeId = "cat_mylibrary";
            state.selectedNodeIds = new Set(["cat_mylibrary"]);
            state.selectedFolderIds = new Set();
            state.selectedTreeFileKey = null;
            state.selectionAnchorNodeId = "cat_mylibrary";
        }
        if (!skipRescan) {
            saveConfig();
            scanAllLibraryFolders();
        }
    }

    return { deleteSingleTreeNode, deleteSelectedTreeNodes, collectOwnedSavedElementDeletions };
};
