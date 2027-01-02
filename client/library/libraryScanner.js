"use strict";
window.SCPanelFactories.scan = function createScan(panel) {
    const { hasNode, fs, path, IGNORED_PREVIEW_DIRS, NAME_COLLATOR } = panel.environment;
    const { state } = panel.model;
    const { dom } = panel;
    const { scheduleSaveWaveformCache, getWaveformCacheKey } = panel.waveformCache;
    const { getCachedMogrtPreviewSync } = panel.thumbnails;
    const { renderVisibleTreeWindow, renderFolderTree } = panel.tree;
    const { applyFiltersAndRenderGrid } = panel.filter;
    const { getMediaType, applyDirectoryOrder, normWatchPath } = panel.catalog;
    const { appendAssetPack } = panel.assetPack;

    let userFolderNormSet = new Set();

    function scanAllLibraryFolders(preloadedAssetPackRawJson, isInitialBoot, opts = null) {
        if (!hasNode) {
            renderFolderTree();
            applyFiltersAndRenderGrid(opts);
            return;
        }
        const preserveScroll = Boolean(opts && opts.preserveScroll);
        const prevTreeScrollTop = (preserveScroll && dom.folderTree) ? dom.folderTree.scrollTop : null;

        const index = { assets: [], treeMap: new Map(), seenAssetKeys: new Set() };
        const offlineRootPrefixes = scanUserFolders(index);
        appendAssetPack(index, preloadedAssetPackRawJson);
        publishIndex(index, offlineRootPrefixes);

        if (isInitialBoot) {
            state.expandedIds = new Set(state.categories.filter(panel.config.startsExpanded).map((c) => c.id));
            panel.assetPack.restoreExpansion();
        }

        renderFolderTree();
        if (prevTreeScrollTop !== null && dom.folderTree) {
            const maxTreeScroll = Math.max(0, dom.folderTree.scrollHeight - dom.folderTree.clientHeight);
            dom.folderTree.scrollTop = Math.max(0, Math.min(prevTreeScrollTop, maxTreeScroll));
            renderVisibleTreeWindow(true);
        }
        applyFiltersAndRenderGrid({ preserveScroll });
        panel.watcher.syncWatchManagerFromState();
    }

    function scanUserFolders({ assets, treeMap, seenAssetKeys }) {
        function createScannedFileAsset(fullPath, dirPath, rootFolderObj, categoryId, parentNodeKey, ancestorKeys, extraProps) {
            const ext = path.extname(fullPath).toLowerCase();
            const mediaType = getMediaType(ext);
            if (!mediaType) return null;

            let size = 0;
            let mtimeMs = 0;
            try {
                const st = fs.statSync(fullPath);
                size = st.size;
                mtimeMs = Math.floor(st.mtimeMs);
            } catch (e) {
                // On a metadata error preserve reachable files, as for directory entries.
                const explicit = extraProps?.isDirectCategoryFile || extraProps?.isAttachedFolderFile;
                if (explicit && (e.code === "ENOENT" || e.code === "ENOTDIR" || !fs.existsSync(fullPath))) return null;
            }

            const isDirectCat = Boolean(extraProps && extraProps.isDirectCategoryFile);
            const fileKey = isDirectCat
                ? (categoryId + "::file::" + fullPath)
                : (parentNodeKey + "::file::" + fullPath);
            const defaultName = path.basename(fullPath);
            const sanitizeDisplayFn = (window.SCStringSanitizer && window.SCStringSanitizer.sanitizeDisplayName)
                ? window.SCStringSanitizer.sanitizeDisplayName
                : (s) => s;
            const rawDisplayName = (state.customNodeNames && state.customNodeNames[fileKey]) || defaultName;
            const displayName = sanitizeDisplayFn(rawDisplayName, true);
            const normPath = fullPath.toLowerCase();

            const assetObj = Object.assign({
                name: displayName,
                rawFileName: defaultName,
                path: fullPath,
                normPath: normPath,
                fileKey: fileKey,
                parentNodeKey: parentNodeKey,
                ancestorNodeKeys: Array.isArray(ancestorKeys) ? ancestorKeys.slice() : [],
                folderPath: dirPath,
                rootPath: rootFolderObj ? rootFolderObj.path : dirPath,
                rootName: rootFolderObj ? rootFolderObj.name : "",
                categoryId: categoryId,
                ext: ext,
                type: mediaType,
                size: size,
                mtimeMs: mtimeMs
            }, extraProps || {});

            if (mediaType === "mogrt") {
                const cached = getCachedMogrtPreviewSync(fullPath);
                if (cached) {
                    assetObj.previewPath = cached.previewPath;
                    assetObj.previewType = cached.previewType;
                }
            } else if (mediaType === "prproj" && window.SCTimelineSaver && typeof window.SCTimelineSaver.readTimelineElementSidecar === "function") {
                const sidecar = window.SCTimelineSaver.readTimelineElementSidecar(fullPath);
                if (sidecar && sidecar.isTimelineElement) {
                    assetObj.isTimelineElement = true;
                    assetObj.timelineMeta = sidecar.meta;
                    if (!(state.customNodeNames && state.customNodeNames[fileKey]) && sidecar.meta && sidecar.meta.name) {
                        assetObj.name = sanitizeDisplayFn(sidecar.meta.name, true);
                    }
                    if (sidecar.previewPath) {
                        assetObj.previewPath = sidecar.previewPath;
                        assetObj.previewType = "image";
                    }
                }
            }
            return assetObj;
        }

        const scannedNodeKeysLower = new Set();
        const scanIgnoreRules = (window.SCWatcher && typeof window.SCWatcher.parseIgnorePatterns === "function")
            ? window.SCWatcher.parseIgnorePatterns(state.watchIgnorePatterns)
            : null;
        const isScanEntryIgnored = (name) => Boolean(
            scanIgnoreRules && window.SCWatcher && typeof window.SCWatcher.isPathIgnored === "function" &&
            window.SCWatcher.isPathIgnored(name, scanIgnoreRules)
        );

        function scanDirRecursive(dirPath, rootFolderObj, categoryId, explicitName, isVirtualFlag, ancestorKeys, parentNodeKey, depth = 0, visitedRealPaths = null) {
            if (depth > 48) return;
            const nodeKey = categoryId + "::" + dirPath;
            const nodeKeyLow = nodeKey.toLowerCase();
            if (treeMap.has(nodeKey) || scannedNodeKeysLower.has(nodeKeyLow)) return;

            const isVirtual = Boolean(isVirtualFlag || String(dirPath).startsWith("virtual://"));
            let nextVisitedReal = visitedRealPaths;
            if (!isVirtual) {
                let realLow = "";
                try {
                    realLow = (typeof fs.realpathSync === "function" ? fs.realpathSync(dirPath) : path.resolve(dirPath)).toLowerCase();
                } catch (_) {
                    realLow = path.resolve(dirPath).toLowerCase();
                }
                if (visitedRealPaths && visitedRealPaths.has(realLow)) return;
                nextVisitedReal = new Set(visitedRealPaths || []);
                nextVisitedReal.add(realLow);
            }
            scannedNodeKeysLower.add(nodeKeyLow);

            let entries = [];
            if (!isVirtual) {
                try {
                    entries = fs.readdirSync(dirPath, { withFileTypes: true });
                } catch (e) {
                    return;
                }
            }

            const sanitizeFolderFn = (window.SCStringSanitizer && window.SCStringSanitizer.sanitizeFolderName)
                ? window.SCStringSanitizer.sanitizeFolderName
                : (s) => s;
            const rawName = explicitName || (dirPath === rootFolderObj.path ? rootFolderObj.name : (isVirtual ? "New Folder" : path.basename(dirPath)));
            const displayName = sanitizeFolderFn((state.customNodeNames && state.customNodeNames[nodeKey]) || rawName);
            const currentAncestors = [...(ancestorKeys || []), nodeKey];

            const nodeInfo = {
                key: nodeKey,
                path: dirPath,
                name: displayName,
                isVirtual: isVirtual,
                parentNodeKey: parentNodeKey || categoryId,
                categoryId: categoryId,
                childrenDirs: [],
                files: []
            };
            treeMap.set(nodeKey, nodeInfo);

            const excludedDirs = new Set(
                ((state.excludedSubdirsMap && state.excludedSubdirsMap[nodeKey]) || []).map((p) => String(p).toLowerCase())
            );
            const excludedFiles = new Set(
                ((state.excludedFilesMap && state.excludedFilesMap[nodeKey]) || []).map((p) => String(p).toLowerCase())
            );
            const seenFilesInNode = new Set();

            for (let i = 0; i < entries.length; i++) {
                const entry = entries[i];
                const fullPath = path.join(dirPath, entry.name);

                if (entry.isDirectory()) {
                    const lowerName = entry.name.toLowerCase();
                    if (entry.name.startsWith(".") || IGNORED_PREVIEW_DIRS.has(lowerName) || excludedDirs.has(fullPath.toLowerCase()) || isScanEntryIgnored(entry.name)) {
                        continue;
                    }
                    nodeInfo.childrenDirs.push(fullPath);
                    scanDirRecursive(fullPath, rootFolderObj, categoryId, entry.name, false, currentAncestors, nodeKey, depth + 1, nextVisitedReal);
                } else if (entry.isFile()) {
                    if (excludedFiles.has(fullPath.toLowerCase()) || isScanEntryIgnored(entry.name)) continue;
                    const assetObj = createScannedFileAsset(fullPath, dirPath, rootFolderObj, categoryId, nodeKey, currentAncestors, null);
                    if (!assetObj) continue;

                    const dedupeKey = categoryId + "::" + assetObj.normPath;
                    if (!seenAssetKeys.has(dedupeKey)) {
                        seenAssetKeys.add(dedupeKey);
                        assets.push(assetObj);
                    }
                    seenFilesInNode.add(assetObj.normPath);
                    nodeInfo.files.push(assetObj);
                }
            }

            // Merge any virtual subfolders or cross-category/cross-folder reparented folders attached to this nodeKey
            const attachedSubfolders = (state.virtualSubfoldersMap && state.virtualSubfoldersMap[nodeKey]) || [];
            const childPaths = attachedSubfolders.length
                ? new Set(nodeInfo.childrenDirs.map(p => p.toLowerCase())) : null;
            for (const subObj of attachedSubfolders) {
                if (!subObj || !subObj.path) continue;
                const subIsVirtual = Boolean(subObj.isVirtual || String(subObj.path).startsWith("virtual://"));
                if (!subIsVirtual && !fs.existsSync(subObj.path)) continue;
                const childPath = String(subObj.path).toLowerCase();
                if (excludedDirs.has(childPath)) continue;
                const subNodeKeyLow = (categoryId + "::" + subObj.path).toLowerCase();
                // Skip cyclic references (self/ancestor/already-scanned node) before pushing into childrenDirs
                if (scannedNodeKeysLower.has(subNodeKeyLow) || currentAncestors.some((ak) => String(ak).toLowerCase() === subNodeKeyLow)) continue;
                if (!childPaths.has(childPath)) {
                    childPaths.add(childPath);
                    nodeInfo.childrenDirs.push(subObj.path);
                }
                scanDirRecursive(subObj.path, rootFolderObj, categoryId, subObj.name, subIsVirtual, currentAncestors, nodeKey, depth + 1, nextVisitedReal);
            }

            // Merge any files directly added or dragged into this folder
            const attachedFiles = (state.folderDirectFilesMap && state.folderDirectFilesMap[nodeKey]) || [];
            for (const filePath of attachedFiles) {
                if (!filePath || excludedFiles.has(String(filePath).toLowerCase())) continue;
                const assetObj = createScannedFileAsset(filePath, dirPath, rootFolderObj, categoryId, nodeKey, currentAncestors, {
                    isAttachedFolderFile: true
                });
                if (!assetObj) continue;
                const dedupeKey = categoryId + "::" + assetObj.normPath;
                if (!seenAssetKeys.has(dedupeKey)) {
                    seenAssetKeys.add(dedupeKey);
                    assets.push(assetObj);
                }
                if (!seenFilesInNode.has(assetObj.normPath)) {
                    seenFilesInNode.add(assetObj.normPath);
                    nodeInfo.files.push(assetObj);
                }
            }

            applyDirectoryOrder(nodeKey, nodeInfo.childrenDirs, treeMap, categoryId);
            nodeInfo.files.sort((a, b) => NAME_COLLATOR.compare(a.name, b.name));
        }

        // Remove any previous in-memory Asset Pack categories before re-populating
        state.categories = state.categories.filter((c) => !c.isAssetPack);

        const offlineRootPrefixes = [];
        for (const cat of state.categories) {
            if (!Array.isArray(cat.files)) cat.files = [];
            if (!Array.isArray(cat.folders)) cat.folders = [];
            for (const folderObj of cat.folders) {
                if (!folderObj || !folderObj.path) continue;
                const isVirt = Boolean(folderObj.isVirtual || String(folderObj.path).startsWith("virtual://"));
                if (isVirt || fs.existsSync(folderObj.path)) {
                    scanDirRecursive(folderObj.path, folderObj, cat.id, folderObj.name, isVirt, [], cat.id);
                } else {
                    offlineRootPrefixes.push(String(folderObj.path).toLowerCase());
                }
            }
            // Scan direct files added via "AddFile(s)" on a category
            const catDirectFiles = [];
            for (const filePath of cat.files) {
                if (!filePath) continue;
                const assetObj = createScannedFileAsset(
                    filePath,
                    path.dirname(filePath),
                    { path: path.dirname(filePath), name: cat.name },
                    cat.id,
                    cat.id,
                    [],
                    { isDirectCategoryFile: true }
                );
                if (!assetObj) continue;
                const dedupeKey = cat.id + "::" + assetObj.normPath;
                if (!seenAssetKeys.has(dedupeKey)) {
                    seenAssetKeys.add(dedupeKey);
                    assets.push(assetObj);
                }
                catDirectFiles.push(assetObj);
            }
            catDirectFiles.sort((a, b) => NAME_COLLATOR.compare(a.name, b.name));
            cat._directFileAssets = catDirectFiles;
        }

        return offlineRootPrefixes;
    }

    function publishIndex({ assets, treeMap }, offlineRootPrefixes) {
        state.allAssets = assets;
        state.assetsByPath = new Map();
        state.assetsByNormPath = new Map();
        const validWaveformKeys = panel.waveformCache.waveformCacheLoaded ? new Set() : null;
        for (let i = 0; i < assets.length; i++) {
            const a = assets[i];
            if (a.path && !state.assetsByPath.has(a.path)) state.assetsByPath.set(a.path, a);
            if (a.normPath) state.assetsByNormPath.set(a.normPath, a);
            if (validWaveformKeys && a.type === "audio") validWaveformKeys.add(getWaveformCacheKey(a));
        }
        if (assets.length && validWaveformKeys && panel.waveformCache.prune(validWaveformKeys, offlineRootPrefixes)) {
            scheduleSaveWaveformCache();
        }
        state.folderTreeMap = treeMap;
        userFolderNormSet = new Set();
        for (const [tk, entry] of treeMap.entries()) {
            if (tk && String(tk).startsWith("cat_ap_")) continue;
            if (entry && entry.path && !String(entry.path).startsWith("virtual://")) {
                const nf = normWatchPath(entry.path);
                if (nf) userFolderNormSet.add(nf);
            }
        }
    }

    return {
        scanAllLibraryFolders,
        get userFolderNormSet() { return userFolderNormSet; }
    };
};
