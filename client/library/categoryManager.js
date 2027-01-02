"use strict";
window.SCPanelFactories.imports = function createImports(panel) {
    const { hasNode, fs, path, ALL_SUPPORTED_FILE_EXTS, NAME_COLLATOR, evalHostScript } = panel.environment;
    const { state } = panel.model;
    const { dom } = panel;
    const { syncCustomFormIcons } = panel.ui;
    const { saveConfig } = panel.config;
    const { loadWaveformCache } = panel.waveformCache;
    const { openCategoryModal, openPreviewStorageModal } = panel.dialogs;
    const { renderFolderTree } = panel.tree;
    const { applyFiltersAndRenderGrid } = panel.filter;
    const { getMediaType, normWatchPath } = panel.catalog;
    const { scanAllLibraryFolders } = panel.scan;
    const { isDescendantFolderKey } = panel.reparent;

    // ================= ADD FOLDERS, ADD FILES, VIRTUAL FOLDERS, REPARENTING & CATEGORIES =================
    async function promptAddFolder(targetCategoryId, targetFolderKey = null) {
        const catId = targetCategoryId || state.activeCategoryForAdd || "cat_mylibrary";

        if (window.cep && window.cep.fs && typeof window.cep.fs.showOpenDialogEx === "function") {
            const res = window.cep.fs.showOpenDialogEx(true, true, "Select Media Folder(s)", "", []);
            if (res && Array.isArray(res.data) && res.data.length > 0) {
                const validPaths = res.data.filter(Boolean);
                if (validPaths.length > 0) {
                    importBatchPathsToTarget(validPaths, catId, targetFolderKey);
                    return;
                }
            }
            return;
        }

        const raw = await evalHostScript('scPickFolderDialog("Select Media Folder(s)")', 0);
        try {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.ok) {
                const paths = Array.isArray(parsed.paths) && parsed.paths.length > 0
                    ? parsed.paths
                    : (parsed.path ? [parsed.path] : []);
                if (paths.length > 0) {
                    importBatchPathsToTarget(paths, catId, targetFolderKey);
                    return;
                }
            }
        } catch (e) {}
    }

    let _isPickingFiles = false;
    async function promptAddFiles(targetCategoryId, targetFolderKey = null) {
        if (_isPickingFiles) return;
        const catId = targetCategoryId || state.activeCategoryForAdd || "cat_mylibrary";

        if (window.__adobe_cep__ && typeof window.__adobe_cep__.evalScript === "function") {
            _isPickingFiles = true;
            try {
                const raw = await evalHostScript('scPickFilesDialog("Select Media File(s)")', 0);
                const parsed = JSON.parse(raw);
                if (parsed && parsed.ok && Array.isArray(parsed.paths) && parsed.paths.length > 0) {
                    importBatchPathsToTarget(parsed.paths, catId, targetFolderKey);
                }
            } catch (e) {
            } finally {
                _isPickingFiles = false;
            }
            return;
        }

        if (window.cep && window.cep.fs && typeof window.cep.fs.showOpenDialogEx === "function") {
            const res = window.cep.fs.showOpenDialogEx(true, false, "Select Media File(s)", "", ALL_SUPPORTED_FILE_EXTS, "Supported Media");
            if (res && Array.isArray(res.data) && res.data.length > 0) {
                importBatchPathsToTarget(res.data, catId, targetFolderKey);
            }
            return;
        }
        promptAddFolder(catId, targetFolderKey);
    }

    function hasImportablePaths(rawPaths) {
        if (!hasNode || !Array.isArray(rawPaths) || rawPaths.length === 0) return false;
        for (const rawPath of rawPaths) {
            if (!rawPath) continue;
            const cleanPath = path.normalize(String(rawPath).replace(/^file:\/\/\/?/i, "").replace(/\//g, "\\"));
            if (!fs.existsSync(cleanPath)) continue;
            try {
                if (fs.statSync(cleanPath).isDirectory()) return true;
            } catch (e) {}
            const ext = path.extname(cleanPath).toLowerCase();
            if (getMediaType(ext)) return true;
        }
        return false;
    }

    function importBatchPathsToTarget(rawPaths, categoryId, parentFolderKey = null, opts = null) {
        if (!hasNode || !Array.isArray(rawPaths) || rawPaths.length === 0) return;
        const skipStoragePrompt = Boolean(opts && opts.skipStoragePrompt);
        if (!skipStoragePrompt) {
            if (!state.previewLocationPrompted && hasImportablePaths(rawPaths)) {
                openPreviewStorageModal((chosenMode) => {
                    state.previewSaveLocation = chosenMode;
                    state.previewLocationPrompted = true;
                    if (dom.radioPreviewMediaFolder) dom.radioPreviewMediaFolder.checked = chosenMode === "media_folder";
                    if (dom.radioPreviewLocalCache) dom.radioPreviewLocalCache.checked = chosenMode === "local_cache";
                    syncCustomFormIcons();
                    saveConfig();
                    importBatchPathsToTarget(rawPaths, categoryId, parentFolderKey);
                });
                return;
            }
        }
        let cat = state.categories.find((c) => c.id === categoryId);
        // Never import user OS files into read-only Asset Pack categories; redirect cleanly to My Library
        if (!cat || cat.isAssetPack) {
            cat = state.categories.find((c) => c.id === "cat_mylibrary") || state.categories.find((c) => !c.isAssetPack);
            parentFolderKey = null;
        }
        if (!cat) return;
        if (parentFolderKey && !parentFolderKey.startsWith(cat.id + "::")) {
            parentFolderKey = null;
        }
        if (!Array.isArray(cat.files)) cat.files = [];
        if (!Array.isArray(cat.folders)) cat.folders = [];
        if (!state.virtualSubfoldersMap) state.virtualSubfoldersMap = {};
        if (!state.folderDirectFilesMap) state.folderDirectFilesMap = {};
        if (!state.excludedSubdirsMap) state.excludedSubdirsMap = {};
        if (!state.excludedFilesMap) state.excludedFilesMap = {};

        const rootsBefore = new Set(panel.watcher.collectBrowseFolderRoots().map(normWatchPath));
        let addedCount = 0;
        let lastSelectedKey = parentFolderKey || cat.id;

        for (const rawPath of rawPaths) {
            if (!rawPath) continue;
            const cleanPath = path.normalize(String(rawPath).replace(/^file:\/\/\/?/i, "").replace(/\//g, "\\"));
            if (!fs.existsSync(cleanPath)) continue;

            let isDir = false;
            try {
                isDir = fs.statSync(cleanPath).isDirectory();
            } catch (e) {}

            if (isDir) {
                if (parentFolderKey && parentFolderKey.includes("::")) {
                    // Prevent attaching a folder onto itself or any of its own descendants (fixes self-drop stack overflow)
                    const candidateNodeKey = cat.id + "::" + cleanPath;
                    if (isDescendantFolderKey(parentFolderKey, candidateNodeKey, cleanPath)) {
                        continue;
                    }
                    if (!Array.isArray(state.virtualSubfoldersMap[parentFolderKey])) {
                        state.virtualSubfoldersMap[parentFolderKey] = [];
                    }
                    const list = state.virtualSubfoldersMap[parentFolderKey];
                    if (Array.isArray(state.excludedSubdirsMap[parentFolderKey])) {
                        state.excludedSubdirsMap[parentFolderKey] = state.excludedSubdirsMap[parentFolderKey].filter(
                            (p) => p.toLowerCase() !== cleanPath.toLowerCase()
                        );
                    }
                    const exists = list.some((f) => String(f.path).toLowerCase() === cleanPath.toLowerCase());
                    const sanitizeFolderFn = (window.SCStringSanitizer && window.SCStringSanitizer.sanitizeFolderName)
                        ? window.SCStringSanitizer.sanitizeFolderName
                        : (s) => s;
                    if (!exists) {
                        list.push({
                            id: cleanPath,
                            name: sanitizeFolderFn(path.basename(cleanPath) || cleanPath),
                            path: cleanPath,
                            isVirtual: false
                        });
                        if (!rootsBefore.has(normWatchPath(cleanPath))) panel.watcher.markFolderWatched(cleanPath, state.autoWatchNewFolders);
                        addedCount++;
                    }
                    state.expandedIds.add(cat.id);
                    state.expandedIds.add(parentFolderKey);
                    lastSelectedKey = cat.id + "::" + cleanPath;
                } else {
                    const alreadyInCat = cat.folders.some((f) => String(f.path).toLowerCase() === cleanPath.toLowerCase());
                    const sanitizeFolderFn = (window.SCStringSanitizer && window.SCStringSanitizer.sanitizeFolderName)
                        ? window.SCStringSanitizer.sanitizeFolderName
                        : (s) => s;
                    if (!alreadyInCat) {
                        const newFolderObj = {
                            id: cleanPath,
                            name: sanitizeFolderFn(path.basename(cleanPath) || cleanPath),
                            path: cleanPath
                        };
                        const customKey = "root::" + cat.id;
                        const hasCustomOrder = state.customSubdirOrder && Array.isArray(state.customSubdirOrder[customKey]);
                        if (!hasCustomOrder) {
                            let insertIdx = cat.folders.findIndex(
                                (f) => NAME_COLLATOR.compare(f.name, newFolderObj.name) > 0
                            );
                            if (insertIdx === -1) cat.folders.push(newFolderObj);
                            else cat.folders.splice(insertIdx, 0, newFolderObj);
                        } else {
                            cat.folders.push(newFolderObj);
                        }
                        if (!rootsBefore.has(normWatchPath(cleanPath))) panel.watcher.markFolderWatched(cleanPath, state.autoWatchNewFolders);
                        addedCount++;
                    }
                    state.expandedIds.add(cat.id);
                    lastSelectedKey = cat.id + "::" + cleanPath;
                }
            } else {
                const ext = path.extname(cleanPath).toLowerCase();
                if (!getMediaType(ext)) continue;

                if (parentFolderKey && parentFolderKey.includes("::")) {
                    if (!Array.isArray(state.folderDirectFilesMap[parentFolderKey])) {
                        state.folderDirectFilesMap[parentFolderKey] = [];
                    }
                    if (Array.isArray(state.excludedFilesMap[parentFolderKey])) {
                        state.excludedFilesMap[parentFolderKey] = state.excludedFilesMap[parentFolderKey].filter(
                            (p) => p.toLowerCase() !== cleanPath.toLowerCase()
                        );
                    }
                    const list = state.folderDirectFilesMap[parentFolderKey];
                    if (!list.some((fp) => fp.toLowerCase() === cleanPath.toLowerCase())) {
                        list.push(cleanPath);
                        addedCount++;
                    }
                    state.expandedIds.add(cat.id);
                    state.expandedIds.add(parentFolderKey);
                    lastSelectedKey = parentFolderKey;
                } else {
                    if (!cat.files.some((fp) => fp.toLowerCase() === cleanPath.toLowerCase())) {
                        cat.files.push(cleanPath);
                        addedCount++;
                    }
                    state.expandedIds.add(cat.id);
                    lastSelectedKey = cat.id;
                }
            }
        }

        if (addedCount > 0) {
            const stayOnSameNode = (lastSelectedKey === state.selectedNodeId);
            state.selectedNodeId = lastSelectedKey;
            state.selectedNodeIds = new Set([lastSelectedKey]);
            state.selectedFolderIds = (lastSelectedKey && lastSelectedKey.includes("::") && !lastSelectedKey.includes("::file::"))
                ? new Set([lastSelectedKey])
                : new Set();
            state.selectionAnchorNodeId = lastSelectedKey;
            state.selectedTreeFileKey = null;
            saveConfig();
            if (!panel.waveformCache.waveformCacheLoaded || !(opts && opts.skipWaveformReload)) {
                loadWaveformCache();
            }
            scanAllLibraryFolders(undefined, false, { preserveScroll: Boolean(stayOnSameNode || (opts && opts.preserveScroll)) });
        }
    }

    // Feature 4: Virtual 'New Folder' Creation with Pre-highlighted Input (NEVER opens an OS dialog)
    function createNewVirtualFolder(targetCategoryId, parentFolderKey = null) {
        let cat = state.categories.find((c) => c.id === targetCategoryId);
        if (!cat || cat.isAssetPack) {
            cat = state.categories.find((c) => c.id === (state.activeCategoryForAdd || "cat_mylibrary"))
                || state.categories.find((c) => !c.isAssetPack);
        }
        if (!cat) return;

        const vPath = "virtual://folder_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7);
        const newFolderObj = {
            id: vPath,
            name: "New Folder",
            path: vPath,
            isVirtual: true
        };

        if (!state.virtualSubfoldersMap) state.virtualSubfoldersMap = {};
        if (!state.customNodeNames) state.customNodeNames = {};

        if (parentFolderKey && parentFolderKey.includes("::")) {
            if (!Array.isArray(state.virtualSubfoldersMap[parentFolderKey])) {
                state.virtualSubfoldersMap[parentFolderKey] = [];
            }
            state.virtualSubfoldersMap[parentFolderKey].push(newFolderObj);
            state.expandedIds.add(cat.id);
            state.expandedIds.add(parentFolderKey);
        } else {
            if (!Array.isArray(cat.folders)) cat.folders = [];
            cat.folders.push(newFolderObj);
            state.expandedIds.add(cat.id);
        }

        const newNodeKey = cat.id + "::" + vPath;
        state.customNodeNames[newNodeKey] = "New Folder";
        state.selectedNodeId = newNodeKey;
        state.selectedNodeIds = new Set([newNodeKey]);
        state.selectedFolderIds = new Set([newNodeKey]);
        state.selectionAnchorNodeId = newNodeKey;
        state.selectedTreeFileKey = null;
        state.editingNodeKey = newNodeKey;
        state.editingNodeIsNew = true;

        saveConfig();
        scanAllLibraryFolders();
    }

    function createNewCategory() {
        openCategoryModal("New Category", "", (name) => {
            if (!name.trim()) return;
            const trimmed = name.trim();
            const id = "cat_" + Date.now();
            const newCat = { id, name: trimmed, folders: [], files: [] };
            const hasCustomCatOrder = (Array.isArray(state.categoryOrder) && state.categoryOrder.length > 0) ||
                (state.customSubdirOrder && state.customSubdirOrder["categories"] === true);
            if (!hasCustomCatOrder) {
                let insertIdx = state.categories.findIndex(
                    (c) => !c.isAssetPack && c.id !== "cat_mylibrary" && NAME_COLLATOR.compare(c.name, trimmed) > 0
                );
                if (insertIdx === -1) state.categories.push(newCat);
                else state.categories.splice(insertIdx, 0, newCat);
            } else {
                state.categories.push(newCat);
                state.categoryOrder = state.categories.map((c) => c.id);
            }
            state.expandedIds.add(id);
            state.selectedNodeId = id;
            state.selectedNodeIds = new Set([id]);
            state.selectedFolderIds = new Set();
            state.selectionAnchorNodeId = id;
            state.selectedTreeFileKey = null;
            saveConfig();
            renderFolderTree();
            applyFiltersAndRenderGrid();
        });
    }

    return {
        promptAddFolder, promptAddFiles, importBatchPathsToTarget, createNewVirtualFolder,
        createNewCategory
    };
};
