"use strict";
window.SCPanelFactories.reparent = function createReparent(panel) {
    const { path } = panel.environment;
    const { state } = panel.model;
    const { saveConfig } = panel.config;
    const { scanAllLibraryFolders } = panel.scan;

    function isDescendantFolderKey(destFolderKey, ancestorNodeKey, ancestorFolderPath) {
        if (!destFolderKey || !ancestorNodeKey) return false;
        const destLow = String(destFolderKey).toLowerCase();
        const ancLow = String(ancestorNodeKey).toLowerCase();
        if (destLow === ancLow || destLow.startsWith(ancLow + "\\") || destLow.startsWith(ancLow + "/")) return true;
        if (ancestorFolderPath) {
            const destPathLow = String(destFolderKey).split("::").slice(1).join("::").toLowerCase();
            const ancPathLow = String(ancestorFolderPath).toLowerCase();
            if (destPathLow === ancPathLow || destPathLow.startsWith(ancPathLow + "\\") || destPathLow.startsWith(ancPathLow + "/")) {
                return true;
            }
        }
        // Walk tree parentNodeKey chain upward to catch virtual & reparented folder cycles
        if (state.folderTreeMap) {
            const seen = new Set();
            let curKey = destFolderKey;
            while (curKey && !seen.has(curKey.toLowerCase())) {
                const curLow = curKey.toLowerCase();
                if (curLow === ancLow) return true;
                seen.add(curLow);
                const entry = state.folderTreeMap.get(curKey);
                if (!entry) break;
                curKey = entry.parentNodeKey || entry.parentKey || "";
            }
        }
        return false;
    }

    function migrateFolderKeyMetadata(oldFolderKey, newFolderKey, visited = null) {
        if (!oldFolderKey || !newFolderKey || oldFolderKey === newFolderKey) return;
        const seen = visited || new Set();
        if (seen.has(oldFolderKey)) return;
        seen.add(oldFolderKey);

        // Snapshot nested virtual/reparented child folders before migrating keys so nested virtual:// subtrees follow cleanly
        const oldCatId = oldFolderKey.split("::")[0];
        const newCatId = newFolderKey.split("::")[0];
        const nestedChildren = (oldCatId !== newCatId && state.virtualSubfoldersMap && Array.isArray(state.virtualSubfoldersMap[oldFolderKey]))
            ? state.virtualSubfoldersMap[oldFolderKey].slice()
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
                if (k === oldFolderKey) {
                    mapObj[newFolderKey] = mapObj[k];
                    delete mapObj[k];
                } else if (k.startsWith(oldFolderKey + "\\")) {
                    const suffix = k.slice(oldFolderKey.length);
                    mapObj[newFolderKey + suffix] = mapObj[k];
                    delete mapObj[k];
                } else if (k.startsWith(oldFolderKey + "::file::")) {
                    const suffix = k.slice(oldFolderKey.length);
                    mapObj[newFolderKey + suffix] = mapObj[k];
                    delete mapObj[k];
                }
            }
        }
        if (state.expandedIds && state.expandedIds.has(oldFolderKey)) {
            state.expandedIds.delete(oldFolderKey);
            state.expandedIds.add(newFolderKey);
        }
        for (const child of nestedChildren) {
            if (child && child.path) {
                migrateFolderKeyMetadata(oldCatId + "::" + child.path, newCatId + "::" + child.path, seen);
            }
        }
    }

    // Feature 5 & 6 / Module 4: Cross-Category & Cross-Folder Batch Reparenting
    function reparentTreeNodesToTarget(itemsToMove, destCategoryId, destFolderKey = null, insertBeforeId = null, insertAfterFlag = false) {
        if (!Array.isArray(itemsToMove) || itemsToMove.length === 0) return false;
        const destCat = state.categories.find((c) => c.id === destCategoryId);
        if (!destCat || destCat.isAssetPack) return false;

        if (!Array.isArray(destCat.folders)) destCat.folders = [];
        if (!Array.isArray(destCat.files)) destCat.files = [];
        if (!state.virtualSubfoldersMap) state.virtualSubfoldersMap = {};
        if (!state.folderDirectFilesMap) state.folderDirectFilesMap = {};
        if (!state.excludedSubdirsMap) state.excludedSubdirsMap = {};
        if (!state.excludedFilesMap) state.excludedFilesMap = {};

        let movedAny = false;
        const newSelectedKeys = [];
        let currentInsertAnchorId = insertBeforeId;
        let currentInsertAfter = Boolean(insertAfterFlag);

        for (const item of itemsToMove) {
            if (!item) continue;

            if (item.type === "root-folder" || item.type === "sub-folder") {
                const folderPath = item.folderPath || item.id;
                const srcCatId = item.categoryId || (item.nodeKey ? item.nodeKey.split("::")[0] : "");
                const oldNodeKey = item.nodeKey || (srcCatId + "::" + folderPath);
                if (!folderPath || String(srcCatId).startsWith("cat_ap_")) continue;

                // Prevent dropping a folder into itself or any of its own descendants (including virtual:// and reparented chains)
                if (destFolderKey && isDescendantFolderKey(destFolderKey, oldNodeKey, folderPath)) {
                    continue;
                }

                const existingEntry = state.folderTreeMap ? state.folderTreeMap.get(oldNodeKey) : null;
                const folderDisplayName = (state.customNodeNames && state.customNodeNames[oldNodeKey])
                    || (existingEntry && existingEntry.name)
                    || path.basename(folderPath)
                    || "New Folder";
                const isVirtual = Boolean(
                    (existingEntry && existingEntry.isVirtual) ||
                    String(folderPath).startsWith("virtual://")
                );

                // 1. Remove from old parent (root category folders or parent folder's virtualSubfoldersMap)
                const srcCat = state.categories.find((c) => c.id === srcCatId);
                let wasInSrcRoot = false;
                if (srcCat && Array.isArray(srcCat.folders)) {
                    const idx = srcCat.folders.findIndex((f) => String(f.path).toLowerCase() === String(folderPath).toLowerCase());
                    if (idx !== -1) {
                        srcCat.folders.splice(idx, 1);
                        wasInSrcRoot = true;
                    }
                }
                const entryParent = existingEntry && (existingEntry.parentNodeKey || existingEntry.parentKey);
                const oldParentKey = (entryParent && entryParent.includes("::") ? entryParent : null) || (item.parent && item.parent.includes("::") ? item.parent : null);
                if (oldParentKey && state.virtualSubfoldersMap[oldParentKey]) {
                    state.virtualSubfoldersMap[oldParentKey] = state.virtualSubfoldersMap[oldParentKey].filter(
                        (f) => String(f.path).toLowerCase() !== String(folderPath).toLowerCase()
                    );
                }
                for (const pk of Object.keys(state.virtualSubfoldersMap)) {
                    if (pk.startsWith(srcCatId + "::") && Array.isArray(state.virtualSubfoldersMap[pk])) {
                        state.virtualSubfoldersMap[pk] = state.virtualSubfoldersMap[pk].filter(
                            (f) => String(f.path).toLowerCase() !== String(folderPath).toLowerCase()
                        );
                    }
                }
                if (!wasInSrcRoot && oldParentKey && !isVirtual) {
                    if (!Array.isArray(state.excludedSubdirsMap[oldParentKey])) {
                        state.excludedSubdirsMap[oldParentKey] = [];
                    }
                    if (!state.excludedSubdirsMap[oldParentKey].some((p) => p.toLowerCase() === String(folderPath).toLowerCase())) {
                        state.excludedSubdirsMap[oldParentKey].push(folderPath);
                    }
                }

                // 2. Migrate metadata if category changed
                const newNodeKey = destCat.id + "::" + folderPath;
                if (oldNodeKey !== newNodeKey) {
                    migrateFolderKeyMetadata(oldNodeKey, newNodeKey);
                }
                if (state.customNodeNames && !state.customNodeNames[newNodeKey] && isVirtual) {
                    state.customNodeNames[newNodeKey] = folderDisplayName;
                }

                const folderObj = {
                    id: folderPath,
                    name: folderDisplayName,
                    path: folderPath,
                    isVirtual
                };

                // 3. Insert into destination folder or destination category root
                if (destFolderKey && destFolderKey.includes("::")) {
                    if (!Array.isArray(state.virtualSubfoldersMap[destFolderKey])) {
                        state.virtualSubfoldersMap[destFolderKey] = [];
                    }
                    if (Array.isArray(state.excludedSubdirsMap[destFolderKey])) {
                        state.excludedSubdirsMap[destFolderKey] = state.excludedSubdirsMap[destFolderKey].filter(
                            (p) => p.toLowerCase() !== String(folderPath).toLowerCase()
                        );
                    }
                    const destList = state.virtualSubfoldersMap[destFolderKey];
                    const existingIdx = destList.findIndex((f) => String(f.path).toLowerCase() === String(folderPath).toLowerCase());
                    if (existingIdx !== -1) destList.splice(existingIdx, 1);

                    if (currentInsertAnchorId) {
                        let targetIdx = destList.findIndex((f) => String(f.path).toLowerCase() === String(currentInsertAnchorId).toLowerCase());
                        if (targetIdx !== -1) {
                            if (currentInsertAfter) targetIdx++;
                            destList.splice(targetIdx, 0, folderObj);
                            // Advance anchor so subsequent items in batch maintain their top-to-bottom order
                            currentInsertAnchorId = folderPath;
                            currentInsertAfter = true;
                        } else {
                            destList.push(folderObj);
                        }
                    } else {
                        destList.push(folderObj);
                    }
                    state.expandedIds.add(destCat.id);
                    state.expandedIds.add(destFolderKey);
                } else {
                    const existingIdx = destCat.folders.findIndex((f) => String(f.path).toLowerCase() === String(folderPath).toLowerCase());
                    if (existingIdx !== -1) destCat.folders.splice(existingIdx, 1);

                    if (currentInsertAnchorId) {
                        let targetIdx = destCat.folders.findIndex((f) => String(f.path).toLowerCase() === String(currentInsertAnchorId).toLowerCase());
                        if (targetIdx !== -1) {
                            if (currentInsertAfter) targetIdx++;
                            destCat.folders.splice(targetIdx, 0, folderObj);
                            currentInsertAnchorId = folderPath;
                            currentInsertAfter = true;
                        } else {
                            destCat.folders.push(folderObj);
                        }
                        if (!state.customSubdirOrder) state.customSubdirOrder = {};
                        state.customSubdirOrder["root::" + destCat.id] = destCat.folders.map((f) => f.path);
                    } else {
                        destCat.folders.push(folderObj);
                    }
                    state.expandedIds.add(destCat.id);
                }

                newSelectedKeys.push(newNodeKey);
                movedAny = true;
            } else if (item.type === "tree-file" || item.type === "grid-file") {
                const filePath = item.filePath || item.id;
                const srcCatId = item.categoryId || "";
                const srcParentNode = item.parent || "";
                if (!filePath) continue;

                // Remove from old location
                const srcCat = state.categories.find((c) => c.id === srcCatId);
                if (srcCat && Array.isArray(srcCat.files)) {
                    srcCat.files = srcCat.files.filter((fp) => fp.toLowerCase() !== String(filePath).toLowerCase());
                }
                if (srcParentNode && srcParentNode.includes("::")) {
                    if (Array.isArray(state.folderDirectFilesMap[srcParentNode])) {
                        state.folderDirectFilesMap[srcParentNode] = state.folderDirectFilesMap[srcParentNode].filter(
                            (fp) => fp.toLowerCase() !== String(filePath).toLowerCase()
                        );
                    }
                    if (!Array.isArray(state.excludedFilesMap[srcParentNode])) {
                        state.excludedFilesMap[srcParentNode] = [];
                    }
                    if (!state.excludedFilesMap[srcParentNode].some((fp) => fp.toLowerCase() === String(filePath).toLowerCase())) {
                        state.excludedFilesMap[srcParentNode].push(filePath);
                    }
                }

                // Add to new destination
                if (destFolderKey && destFolderKey.includes("::")) {
                    if (!Array.isArray(state.folderDirectFilesMap[destFolderKey])) {
                        state.folderDirectFilesMap[destFolderKey] = [];
                    }
                    if (Array.isArray(state.excludedFilesMap[destFolderKey])) {
                        state.excludedFilesMap[destFolderKey] = state.excludedFilesMap[destFolderKey].filter(
                            (fp) => fp.toLowerCase() !== String(filePath).toLowerCase()
                        );
                    }
                    if (!state.folderDirectFilesMap[destFolderKey].some((fp) => fp.toLowerCase() === String(filePath).toLowerCase())) {
                        state.folderDirectFilesMap[destFolderKey].push(filePath);
                    }
                    state.expandedIds.add(destCat.id);
                    state.expandedIds.add(destFolderKey);
                    newSelectedKeys.push(destFolderKey + "::file::" + filePath);
                } else {
                    if (!destCat.files.some((fp) => fp.toLowerCase() === String(filePath).toLowerCase())) {
                        destCat.files.push(filePath);
                    }
                    state.expandedIds.add(destCat.id);
                    newSelectedKeys.push(destCat.id + "::file::" + filePath);
                }

                // Migrate custom display name for the file if renamed
                const oldFileKey = item.nodeKey;
                const newFileKey = newSelectedKeys[newSelectedKeys.length - 1];
                if (oldFileKey && newFileKey && oldFileKey !== newFileKey && state.customNodeNames && state.customNodeNames[oldFileKey]) {
                    state.customNodeNames[newFileKey] = state.customNodeNames[oldFileKey];
                    delete state.customNodeNames[oldFileKey];
                }

                movedAny = true;
            }
        }

        if (movedAny) {
            if (newSelectedKeys.length > 0) {
                state.selectedNodeIds = new Set(newSelectedKeys);
                const folderKeysOnly = newSelectedKeys.filter((k) => k.includes("::") && !k.includes("::file::"));
                state.selectedFolderIds = new Set(folderKeysOnly);
                const firstKey = newSelectedKeys[0];
                if (!firstKey.includes("::file::")) {
                    state.selectedNodeId = firstKey;
                    state.selectedTreeFileKey = null;
                } else {
                    state.selectedTreeFileKey = firstKey;
                    state.selectedNodeId = destFolderKey || destCat.id;
                }
            }
            saveConfig();
            scanAllLibraryFolders();
        }
        return movedAny;
    }

    return { isDescendantFolderKey, reparentTreeNodesToTarget };
};
