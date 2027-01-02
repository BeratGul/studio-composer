"use strict";

// A cached pack can be reused across user-folder scans. Each scan owns its result arrays.
window.SCPanelFactories.assetPack = function createAssetPack(panel) {
    const {
        hasNode, fs, path, HOST_CTX, IGNORED_PREVIEW_DIRS, ESSENTIAL_SOUNDS_DIR,
        ASSET_PACK_PREVIEWS_DIR, ASSET_PACK_TREE_PATH, NAME_COLLATOR
    } = panel.environment;
    const { state } = panel.model;
    const { applyCategoryOrder } = panel.config;
    const { getMediaType, applyDirectoryOrder } = panel.catalog;
    let cachedAssetPackRawJson = null;
    let cachedAssetPackBuild = null;
    let treeRevision = null;
    const expansionKey = "studio_composer_asset_pack_expanded_v1";
    const packRoot = "cat_ap_root";

    function isPackNode(id) {
        return id === packRoot || (typeof id === "string" && id.startsWith(packRoot + "::"));
    }

    function restoreExpansion() {
        if (!state.categories.some(cat => cat.id === packRoot)) return;
        try {
            const saved = JSON.parse(window.localStorage.getItem(expansionKey) || "[]");
            if (!Array.isArray(saved)) return;
            for (const id of saved) {
                if (id === packRoot || (isPackNode(id) && state.folderTreeMap.has(id))) {
                    state.expandedIds.add(id);
                }
            }
        } catch (_) {} // Keep the first-launch defaults if storage is unavailable.
    }

    function saveExpansion(id) {
        if (!isPackNode(id)) return;
        try {
            const expanded = Array.from(state.expandedIds).filter(isPackNode);
            window.localStorage.setItem(expansionKey, JSON.stringify(expanded));
        } catch (_) {} // The current panel still works without persistent storage.
    }

    function readTreeRevision() {
        if (!hasNode || !ASSET_PACK_TREE_PATH || !fs.existsSync(ASSET_PACK_TREE_PATH)) return null;
        try {
            const { size, mtimeMs, ctimeMs, ino } = fs.statSync(ASSET_PACK_TREE_PATH);
            return [size, mtimeMs, ctimeMs, ino].join(":");
        } catch (_) {
            return null;
        }
    }

    function appendAssetPack({ assets, treeMap, seenAssetKeys }, preloadedAssetPackRawJson) {
        // Load Asset Pack from %LOCALAPPDATA%\StudioComposer\asset-pack-tree.json (cached across user-folder rescans)
        const revision = readTreeRevision();
        const activeAssetPackTreePath = revision === null ? null : ASSET_PACK_TREE_PATH;
        const hasEssentialSounds = Boolean(hasNode && ESSENTIAL_SOUNDS_DIR && fs.existsSync(ESSENTIAL_SOUNDS_DIR));
        // Invalidate both the raw tree and the built index on install, replacement or removal.
        if (revision !== treeRevision) {
            if (preloadedAssetPackRawJson === cachedAssetPackRawJson) preloadedAssetPackRawJson = null;
            treeRevision = revision;
            cachedAssetPackRawJson = null;
            cachedAssetPackBuild = null;
        }
        if (activeAssetPackTreePath || preloadedAssetPackRawJson || hasEssentialSounds) {
            try {
                const apOrderEntries = state.customSubdirOrder
                    ? Object.entries(state.customSubdirOrder).filter(([k]) => k.startsWith("cat_ap_") || k.startsWith("root::cat_ap_"))
                    : [];
                const apHiddenKey = JSON.stringify([
                    hasEssentialSounds,
                    state.hiddenPrepackagedCategories || [],
                    state.hiddenPrepackagedSubfolders || [],
                    state.hiddenPrepackagedItems || [],
                    apOrderEntries
                ]);
                const hasFreshRaw = Boolean(typeof preloadedAssetPackRawJson === "string" && preloadedAssetPackRawJson.length > 0 && preloadedAssetPackRawJson !== cachedAssetPackRawJson);
                if (!hasFreshRaw && cachedAssetPackBuild && cachedAssetPackBuild.hiddenKey === apHiddenKey) {
                    for (const [k, v] of cachedAssetPackBuild.treeEntries) {
                        treeMap.set(k, Object.assign({}, v, {
                            childrenDirs: Array.isArray(v.childrenDirs) ? v.childrenDirs.slice() : v.childrenDirs,
                            files: Array.isArray(v.files) ? v.files.slice() : v.files
                        }));
                    }
                    for (let si = 0; si < cachedAssetPackBuild.assets.length; si++) {
                        const sa = cachedAssetPackBuild.assets[si];
                        const dedupe = sa.categoryId + "::" + sa.normPath;
                        if (!seenAssetKeys.has(dedupe)) {
                            seenAssetKeys.add(dedupe);
                            assets.push(sa);
                        }
                    }
                    const clonedCats = cachedAssetPackBuild.cats.map((c) => Object.assign({}, c, {
                        folders: Array.isArray(c.folders) ? c.folders.slice() : []
                    }));
                    state.categories = applyCategoryOrder([...state.categories, ...clonedCats]);
                } else {
                    const rawApJson = (typeof preloadedAssetPackRawJson === "string" && preloadedAssetPackRawJson.length > 0)
                        ? preloadedAssetPackRawJson.replace(/^\uFEFF/, "")
                        : (cachedAssetPackRawJson || (activeAssetPackTreePath ? fs.readFileSync(activeAssetPackTreePath, "utf8").replace(/^\uFEFF/, "") : ""));
                    const apTree = rawApJson ? JSON.parse(rawApJson) : [];
                    cachedAssetPackRawJson = rawApJson || null;
                    cachedAssetPackBuild = null;
                    if (Array.isArray(apTree) && apTree.length > 0 && window.SCStringSanitizer && typeof window.SCStringSanitizer.sanitizeTreeNodesInPlace === "function") {
                        window.SCStringSanitizer.sanitizeTreeNodesInPlace(apTree);
                    }
                    if ((Array.isArray(apTree) && apTree.length > 0) || hasEssentialSounds) {
                        const assetPackCats = [];
                        const apTreeEntries = [];
                        const apAssetsBuilt = [];
                        const previewsRootDir = ASSET_PACK_PREVIEWS_DIR || "";
                        const assetPackPreviewSet = new Set();
                        if (previewsRootDir && fs.existsSync(previewsRootDir)) {
                            try {
                                for (const fname of fs.readdirSync(previewsRootDir)) assetPackPreviewSet.add(fname);
                            } catch (e) {}
                        }
                        const sanitizeDisplayFn = (window.SCStringSanitizer && window.SCStringSanitizer.sanitizeDisplayName)
                            ? window.SCStringSanitizer.sanitizeDisplayName
                            : (s) => s;
                        const sanitizeFolderFn = (window.SCStringSanitizer && window.SCStringSanitizer.sanitizeFolderName)
                            ? window.SCStringSanitizer.sanitizeFolderName
                            : (s) => s;
                        const isSubfolderHiddenFn = (nodeKey) =>
                            Boolean(window.SCCategoryTreeState && window.SCCategoryTreeState.isSubfolderHidden(state, nodeKey));
                        const isItemHiddenFn = (itemKey, parentNodeKey) =>
                            Boolean(window.SCCategoryTreeState && window.SCCategoryTreeState.isItemHidden(state, itemKey, parentNodeKey));

                        function makeAssetPackObj(leafNode, virtualPath, rootFolderObj, apCatId, customDisplayName) {
                            const it = leafNode.item || {};
                            const itType = Number(it.type) || 401;
                            if (!HOST_CTX.supportsAssetPackItemType(itType)) {
                                return null;
                            }
                            let assetType = "mogrt";
                            let filePath = it.videoPreview || it.sourceFilePath || (virtualPath + "\\" + leafNode.name);
                            let previewPath = null;
                            if (it.videoPreview && previewsRootDir) {
                                const cleanBase = path.basename(it.videoPreview).replace(/\.mhpreview\.webm$/i, ".webm");
                                const candidate = path.join(previewsRootDir, cleanBase);
                                if (assetPackPreviewSet.has(cleanBase) || fs.existsSync(candidate)) {
                                    previewPath = candidate;
                                    filePath = candidate;
                                }
                            }
                            let previewType = previewPath ? "video" : null;

                            if (itType === 101 && it.sourceFilePath) {
                                assetType = "audio";
                                filePath = it.sourceFilePath;
                            } else if (itType === 403 || itType === 11) {
                                assetType = "font";
                            } else if (itType === 402 || itType === 401) {
                                assetType = HOST_CTX.isAfterEffects ? "aep" : "prproj";
                            } else if (itType === 211 || itType === 404) {
                                assetType = HOST_CTX.isAfterEffects ? "aep" : "mogrt";
                            }

                            let size = 0;
                            let mtimeMs = 0;
                            if (assetType === "audio") {
                                if (Number(it.sourceFileSize) > 0) {
                                    size = Number(it.sourceFileSize);
                                } else if (fs.existsSync(filePath)) {
                                    try {
                                        const st = fs.statSync(filePath);
                                        size = st.size;
                                        mtimeMs = Math.floor(st.mtimeMs);
                                    } catch (e) {}
                                }
                            }

                            const normPath = ("assetpack::" + leafNode.id + "::" + filePath).toLowerCase();
                            const parentNodeKey = apCatId + "::" + virtualPath;
                            const fileKey = parentNodeKey + "::file::" + filePath;
                            const cleanLeafName = sanitizeDisplayFn(leafNode.name, false);
                            const cleanCustomName = sanitizeDisplayFn(customDisplayName || cleanLeafName, false);
                            return {
                                name: cleanCustomName,
                                variantShortName: cleanLeafName,
                                path: filePath,
                                normPath: normPath,
                                fileKey: fileKey,
                                parentNodeKey: parentNodeKey,
                                folderPath: virtualPath,
                                rootPath: rootFolderObj.path,
                                rootName: rootFolderObj.name,
                                categoryId: apCatId,
                                ext: assetType === "audio" ? ".wav" : (assetType === "prproj" ? ".prproj" : ".mogrt"),
                                type: assetType,
                                previewPath: previewPath,
                                previewType: previewType,
                                isAssetPackItem: true,
                                assetPackNodeId: String(leafNode.id),
                                assetPackItemId: it.id ? String(it.id) : "",
                                assetPackItemType: itType,
                                containsAudio: Boolean(itType === 402 || it.containsAudio),
                                mainVariant: Boolean(leafNode.mainVariant),
                                size: size,
                                mtimeMs: mtimeMs
                            };
                        }

                        function buildAssetPackSubtree(node, virtualPath, rootFolderObj, apCatId, parentNodeKey) {
                            const nodeKey = apCatId + "::" + virtualPath;
                            if (isSubfolderHiddenFn(nodeKey)) return;

                            const cleanNodeName = sanitizeFolderFn(node.name);
                            const nodeInfo = {
                                key: nodeKey,
                                path: virtualPath,
                                name: cleanNodeName,
                                parentNodeKey: parentNodeKey || apCatId,
                                categoryId: apCatId,
                                childrenDirs: [],
                                files: []
                            };
                            treeMap.set(nodeKey, nodeInfo);

                            if (Array.isArray(node.children)) {
                                for (const child of node.children) {
                                    const cleanChildName = sanitizeFolderFn(child.name);
                                    if (child.type === 0) {
                                        const childVirtualPath = virtualPath + "\\" + cleanChildName;
                                        const childNodeKey = apCatId + "::" + childVirtualPath;
                                        if (isSubfolderHiddenFn(childNodeKey)) continue;
                                        buildAssetPackSubtree(child, childVirtualPath, rootFolderObj, apCatId, nodeKey);
                                        const builtChild = treeMap.get(childNodeKey);
                                        if (builtChild && (builtChild.files.length > 0 || builtChild.childrenDirs.length > 0)) {
                                            nodeInfo.childrenDirs.push(childVirtualPath);
                                        } else {
                                            treeMap.delete(childNodeKey);
                                        }
                                    } else if (child.type === 1 && Array.isArray(child.children) && child.children.length > 0) {
                                        const childVirtualPath = virtualPath + "\\" + cleanChildName;
                                        const varNodeKey = apCatId + "::" + childVirtualPath;
                                        if (isSubfolderHiddenFn(varNodeKey)) continue;

                                        const variantsList = [];
                                        for (const vChild of child.children) {
                                            if (!vChild.item) continue;
                                            const vAsset = makeAssetPackObj(vChild, childVirtualPath, rootFolderObj, apCatId, `${cleanChildName} - ${sanitizeDisplayFn(vChild.name, false)}`);
                                            if (!vAsset) continue;
                                            if (isItemHiddenFn(vAsset.fileKey, varNodeKey) || isItemHiddenFn(vAsset.normPath, varNodeKey)) {
                                                continue;
                                            }
                                            vAsset.isVariantChild = true;
                                            vAsset.variantParentPath = childVirtualPath.toLowerCase();
                                            variantsList.push(vAsset);
                                        }

                                        if (variantsList.length === 0) continue;

                                        nodeInfo.childrenDirs.push(childVirtualPath);
                                        const varNodeInfo = {
                                            key: varNodeKey,
                                            path: childVirtualPath,
                                            name: cleanChildName,
                                            parentNodeKey: nodeKey,
                                            categoryId: apCatId,
                                            childrenDirs: [],
                                            files: []
                                        };
                                        treeMap.set(varNodeKey, varNodeInfo);
                                        apTreeEntries.push([varNodeKey, varNodeInfo]);

                                        for (const vAsset of variantsList) {
                                            varNodeInfo.files.push(vAsset);
                                            const vDedupe = apCatId + "::" + vAsset.normPath;
                                            if (!seenAssetKeys.has(vDedupe)) {
                                                seenAssetKeys.add(vDedupe);
                                                assets.push(vAsset);
                                                apAssetsBuilt.push(vAsset);
                                            }
                                        }

                                        const mainVar = variantsList.find((v) => v.mainVariant) || variantsList[0];
                                        const groupNormPath = ("assetpack_group::" + child.id + "::" + mainVar.path).toLowerCase();
                                        const groupFileKey = nodeKey + "::file::" + mainVar.path;
                                        if (!isItemHiddenFn(groupFileKey, nodeKey) && !isItemHiddenFn(groupNormPath, nodeKey)) {
                                            const groupAssetObj = {
                                                name: cleanChildName,
                                                path: mainVar.path,
                                                normPath: groupNormPath,
                                                fileKey: groupFileKey,
                                                parentNodeKey: nodeKey,
                                                folderPath: virtualPath,
                                                directOnlyFolder: true,
                                                variantGroupNodeKey: varNodeKey,
                                                variants: variantsList,
                                                activeVariantIndex: variantsList.indexOf(mainVar),
                                                rootPath: rootFolderObj.path,
                                                rootName: rootFolderObj.name,
                                                categoryId: apCatId,
                                                ext: mainVar.ext,
                                                type: mainVar.type,
                                                previewPath: mainVar.previewPath,
                                                previewType: mainVar.previewType,
                                                isAssetPackItem: true,
                                                assetPackNodeId: mainVar.assetPackNodeId,
                                                assetPackItemId: mainVar.assetPackItemId || "",
                                                assetPackItemType: mainVar.assetPackItemType,
                                                containsAudio: Boolean(mainVar.containsAudio),
                                                size: mainVar.size,
                                                mtimeMs: mainVar.mtimeMs
                                            };
                                            const gDedupe = apCatId + "::" + groupNormPath;
                                            if (!seenAssetKeys.has(gDedupe)) {
                                                seenAssetKeys.add(gDedupe);
                                                assets.push(groupAssetObj);
                                                apAssetsBuilt.push(groupAssetObj);
                                            }
                                            nodeInfo.files.push(groupAssetObj);
                                        }
                                    } else if (child.item) {
                                        const assetObj = makeAssetPackObj(child, virtualPath, rootFolderObj, apCatId, cleanChildName);
                                        if (!assetObj) continue;
                                        if (isItemHiddenFn(assetObj.fileKey, nodeKey) || isItemHiddenFn(assetObj.normPath, nodeKey)) {
                                            continue;
                                        }
                                        const dedupeKey = apCatId + "::" + assetObj.normPath;
                                        if (!seenAssetKeys.has(dedupeKey)) {
                                            seenAssetKeys.add(dedupeKey);
                                            assets.push(assetObj);
                                            apAssetsBuilt.push(assetObj);
                                        }
                                        nodeInfo.files.push(assetObj);
                                    }
                                }
                            }
                            applyDirectoryOrder(nodeKey, nodeInfo.childrenDirs);
                            if (nodeInfo.files.length > 0 || nodeInfo.childrenDirs.length > 0) {
                                apTreeEntries.push([nodeKey, nodeInfo]);
                            }
                        }

                        const apCatId = packRoot;
                        if (!window.SCCategoryTreeState || !window.SCCategoryTreeState.isCategoryHidden(state, apCatId)) {
                            const apCat = {
                                id: apCatId,
                                name: "Asset Pack",
                                isAssetPack: true,
                                isProtected: false,
                                folders: [],
                                files: [],
                                _directFileAssets: []
                            };

                            for (const topNode of apTree) {
                                if (topNode.name === "More" || topNode.name === "Automatic Captions") continue;
                                if (window.SCCategoryTreeState && window.SCCategoryTreeState.isCategoryHidden(state, "cat_ap_" + String(topNode.id))) {
                                    continue;
                                }
                                const cleanTopName = sanitizeFolderFn(topNode.name);
                                const rootVirtualPath = "AP_root:\\" + cleanTopName;
                                const rootNodeKey = apCatId + "::" + rootVirtualPath;
                                if (isSubfolderHiddenFn(rootNodeKey)) continue;
                                const rootObj = { id: rootVirtualPath, name: cleanTopName, path: rootVirtualPath };
                                buildAssetPackSubtree(topNode, rootVirtualPath, rootObj, apCatId, apCatId);
                                const builtRoot = treeMap.get(rootNodeKey);
                                if (builtRoot && (builtRoot.files.length > 0 || builtRoot.childrenDirs.length > 0)) {
                                    apCat.folders.push(rootObj);
                                } else {
                                    treeMap.delete(rootNodeKey);
                                }
                            }

                            // Mount Essential Sound Effects under Asset Pack > SFX > Essential Sound Effects
                            if (hasEssentialSounds) {
                                const sfxVirtualPath = "AP_root:\\SFX";
                                const sfxNodeKey = apCatId + "::" + sfxVirtualPath;
                                const eseNodeKey = apCatId + "::" + ESSENTIAL_SOUNDS_DIR;
                                if (!isSubfolderHiddenFn(sfxNodeKey) && !isSubfolderHiddenFn(eseNodeKey)) {
                                    const sfxRootObj = { id: sfxVirtualPath, name: "SFX", path: sfxVirtualPath };
                                    const eseRootObj = { id: ESSENTIAL_SOUNDS_DIR, name: "Essential Sound Effects", path: ESSENTIAL_SOUNDS_DIR };

                                    function buildAssetPackAudioSubtree(dirPath, parentKey, ancestors, displayOverride) {
                                        const nk = apCatId + "::" + dirPath;
                                        if (isSubfolderHiddenFn(nk)) return false;
                                        let entries = [];
                                        try { entries = fs.readdirSync(dirPath, { withFileTypes: true }); } catch (e) { return false; }
                                        const curAnc = [...ancestors, nk];
                                        const nodeInfo = {
                                            key: nk,
                                            path: dirPath,
                                            name: sanitizeFolderFn(displayOverride || path.basename(dirPath)),
                                            parentNodeKey: parentKey,
                                            categoryId: apCatId,
                                            childrenDirs: [],
                                            files: []
                                        };
                                        treeMap.set(nk, nodeInfo);
                                        for (let ei = 0; ei < entries.length; ei++) {
                                            const ent = entries[ei];
                                            const fp = path.join(dirPath, ent.name);
                                            if (ent.isDirectory()) {
                                                if (ent.name.startsWith(".") || IGNORED_PREVIEW_DIRS.has(ent.name.toLowerCase())) continue;
                                                if (buildAssetPackAudioSubtree(fp, nk, curAnc, null)) {
                                                    nodeInfo.childrenDirs.push(fp);
                                                }
                                            } else if (ent.isFile()) {
                                                const ext = path.extname(ent.name).toLowerCase();
                                                if (getMediaType(ext) !== "audio") continue;
                                                const fileKey = nk + "::file::" + fp;
                                                const normPath = fp.toLowerCase();
                                                if (isItemHiddenFn(fileKey, nk) || isItemHiddenFn(normPath, nk)) continue;
                                                let sz = 0, mt = 0;
                                                try { const st = fs.statSync(fp); sz = st.size; mt = Math.floor(st.mtimeMs); } catch (_) {}
                                                const assetObj = {
                                                    name: sanitizeDisplayFn(ent.name, true),
                                                    rawFileName: ent.name,
                                                    path: fp,
                                                    normPath: normPath,
                                                    fileKey: fileKey,
                                                    parentNodeKey: nk,
                                                    ancestorNodeKeys: curAnc.slice(),
                                                    folderPath: dirPath,
                                                    rootPath: eseRootObj.path,
                                                    rootName: eseRootObj.name,
                                                    categoryId: apCatId,
                                                    ext: ext,
                                                    type: "audio",
                                                    isAssetPackItem: true,
                                                    size: sz,
                                                    mtimeMs: mt
                                                };
                                                const dedupeKey = apCatId + "::" + normPath;
                                                if (!seenAssetKeys.has(dedupeKey)) {
                                                    seenAssetKeys.add(dedupeKey);
                                                    assets.push(assetObj);
                                                    apAssetsBuilt.push(assetObj);
                                                }
                                                nodeInfo.files.push(assetObj);
                                            }
                                        }
                                        applyDirectoryOrder(nk, nodeInfo.childrenDirs, treeMap, apCatId);
                                        nodeInfo.files.sort((a, b) => NAME_COLLATOR.compare(a.name, b.name));
                                        if (nodeInfo.files.length > 0 || nodeInfo.childrenDirs.length > 0) {
                                            apTreeEntries.push([nk, nodeInfo]);
                                            return true;
                                        }
                                        treeMap.delete(nk);
                                        return false;
                                    }

                                    if (buildAssetPackAudioSubtree(ESSENTIAL_SOUNDS_DIR, sfxNodeKey, [sfxNodeKey], "Essential Sound Effects")) {
                                        const sfxNodeInfo = {
                                            key: sfxNodeKey,
                                            path: sfxVirtualPath,
                                            name: "SFX",
                                            parentNodeKey: apCatId,
                                            categoryId: apCatId,
                                            childrenDirs: [ESSENTIAL_SOUNDS_DIR],
                                            files: []
                                        };
                                        treeMap.set(sfxNodeKey, sfxNodeInfo);
                                        apTreeEntries.push([sfxNodeKey, sfxNodeInfo]);
                                        apCat.folders.push(sfxRootObj);
                                    }
                                }
                            }

                            if (apCat.folders.length > 0) {
                                assetPackCats.push(apCat);
                            }
                        }

                        cachedAssetPackBuild = {
                            hiddenKey: apHiddenKey,
                            cats: assetPackCats,
                            treeEntries: apTreeEntries,
                            assets: apAssetsBuilt
                        };
                        state.categories = applyCategoryOrder([...state.categories, ...assetPackCats]);
                    }
                }
            } catch (e) {}
        }
    }

    return {
        appendAssetPack, restoreExpansion, saveExpansion,
        get cachedAssetPackRawJson() { return cachedAssetPackRawJson; }
    };
};
