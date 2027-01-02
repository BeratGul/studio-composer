"use strict";
window.SCPanelFactories.config = function createConfig(panel) {
    const {
        hasNode, fs, path, APP_DATA_DIR, LOCAL_PREVIEWS_DIR, MOGRT_THUMBS_DIR, VIDEO_THUMBS_DIR,
        EXT_ROOT_DIR, CONFIG_PATH, DUAL_TIER_PATHS, ESSENTIAL_SOUNDS_DIR
    } = panel.environment;
    const { DEFAULT_CATEGORIES, LEGACY_BUILTIN_CAT_IDS, state } = panel.model;
    const { dom } = panel;
    const { normWatchPath } = panel.catalog;
    const { showToast } = panel.ui;

    // Keep explicit category choices local to this panel, separate from library sync.
    const categoryKey = "studio_composer_category_expanded_v1:";
    function startsExpanded(category) {
        if (category.isAssetPack) return false;
        try {
            return window.localStorage.getItem(categoryKey + category.id) !== "0";
        } catch (_) {
            return true;
        }
    }

    function saveCategoryExpansion(id) {
        if (!state.categories.some(cat => cat.id === id && !cat.isAssetPack)) return;
        try {
            window.localStorage.setItem(categoryKey + id, state.expandedIds.has(id) ? "1" : "0");
        } catch (_) {} // Toggling still works for this session.
    }

    function ensureAppDataDir() {
        if (!hasNode || !APP_DATA_DIR) return;
        try {
            if (!fs.existsSync(APP_DATA_DIR)) {
                fs.mkdirSync(APP_DATA_DIR, { recursive: true });
            }
            if (LOCAL_PREVIEWS_DIR && !fs.existsSync(LOCAL_PREVIEWS_DIR)) {
                fs.mkdirSync(LOCAL_PREVIEWS_DIR, { recursive: true });
            }
            if (MOGRT_THUMBS_DIR && !fs.existsSync(MOGRT_THUMBS_DIR)) {
                fs.mkdirSync(MOGRT_THUMBS_DIR, { recursive: true });
            }
            if (VIDEO_THUMBS_DIR && !fs.existsSync(VIDEO_THUMBS_DIR)) {
                fs.mkdirSync(VIDEO_THUMBS_DIR, { recursive: true });
            }
            // Rendered (pitched / reversed) audio folder is created lazily only when a modified sound is added
        } catch (e) {}
    }

    // Older panels keyed sounds by their location inside the extension. Remap only
    // that exact tree, even if the optional download has not been installed yet.
    function migrateBundledSoundReferences() {
        if (!EXT_ROOT_DIR || !ESSENTIAL_SOUNDS_DIR) return false;
        const oldRoot = path.join(EXT_ROOT_DIR, "assets", "Essential Sound Effects").toLowerCase();
        if (oldRoot === ESSENTIAL_SOUNDS_DIR.toLowerCase()) return false;
        let changed = false;

        function remap(key, normalized = false) {
            if (typeof key !== "string") return key;
            return key.split("::").map(part => {
                const lower = part.replace(/\//g, "\\").toLowerCase();
                if (lower !== oldRoot && !lower.startsWith(oldRoot + "\\")) return part;
                changed = true;
                const next = ESSENTIAL_SOUNDS_DIR + part.slice(oldRoot.length).replace(/\//g, "\\");
                return normalized ? next.toLowerCase() : next;
            }).join("::");
        }

        // A sound dragged into a category or folder is stored as a direct path.
        // Deduplicate only remapped sounds, preserving unrelated entries and order.
        function migrateFiles(files) {
            if (!Array.isArray(files)) return files;
            const moved = new Set();
            const mapped = files.map(file => {
                const next = remap(file);
                if (next !== file) moved.add(next.toLowerCase());
                return next;
            });
            if (!moved.size) return files;
            const seen = new Set();
            return mapped.filter(file => {
                if (typeof file !== "string") return true;
                const key = file.replace(/\//g, "\\").toLowerCase();
                if (!moved.has(key)) return true;
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });
        }

        for (const category of state.categories) category.files = migrateFiles(category.files);
        const direct = state.folderDirectFilesMap;
        for (const key of Object.keys(direct || {})) direct[key] = migrateFiles(direct[key]);

        state.favorites = new Set(Array.from(state.favorites, key => remap(key, true)));
        state.focusedNodeId = remap(state.focusedNodeId);
        for (const field of ["hiddenPrepackagedItems", "hiddenPrepackagedSubfolders"]) {
            if (Array.isArray(state[field])) {
                state[field] = [...new Set(state[field].map(key => remap(key, typeof key === "string" && !key.includes("::"))))];
            }
        }
        for (const field of ["audioMarkersMap", "audioInOutMap", "nodeLabels", "customNodeNames", "customSubdirOrder"]) {
            const entries = state[field];
            if (!entries) continue;
            const normalized = field === "audioMarkersMap" || field === "audioInOutMap";
            for (const key of Object.keys(entries)) {
                const next = remap(key, normalized);
                if (field === "customSubdirOrder" && Array.isArray(entries[key])) {
                    entries[key] = entries[key].map(value => remap(value));
                }
                if (next === key) continue;
                // A user may already have changed the same sound in the full pack.
                if (!Object.prototype.hasOwnProperty.call(entries, next)) entries[next] = entries[key];
                delete entries[key];
            }
        }
        return changed;
    }

    function cleanupLegacyMyLibraryEssentialSounds(myLib) {
        if (!hasNode || !myLib) return false;
        myLib.isProtected = true;
        myLib.name = "My Library";
        if (!Array.isArray(myLib.folders)) myLib.folders = [];

        const obsoleteSfxPaths = new Set();
        if (EXT_ROOT_DIR) {
            obsoleteSfxPaths.add(path.join(EXT_ROOT_DIR, "assets", "starter-pack", "sfx").toLowerCase());
            obsoleteSfxPaths.add(path.join(EXT_ROOT_DIR, "assets", "Essential Sound Effects").toLowerCase());
        }
        const roamingMyLib = DUAL_TIER_PATHS && DUAL_TIER_PATHS.userMyLibraryDir ? DUAL_TIER_PATHS.userMyLibraryDir : null;
        if (roamingMyLib) obsoleteSfxPaths.add(path.join(roamingMyLib, "Essential Sound Pack").toLowerCase());
        const targetLower = ESSENTIAL_SOUNDS_DIR ? ESSENTIAL_SOUNDS_DIR.toLowerCase() : "";

        let changed = false;
        const filteredFolders = [];
        for (const f of myLib.folders) {
            if (!f || !f.path) continue;
            const pLower = String(f.path).toLowerCase();
            if (f.isPreinstalledSfx || (targetLower && pLower === targetLower) || obsoleteSfxPaths.has(pLower)) {
                changed = true;
                if (state.customNodeNames) delete state.customNodeNames["cat_mylibrary::" + f.path];
                continue;
            }
            filteredFolders.push(f);
        }
        if (changed) myLib.folders = filteredFolders;

        const customKey = "root::cat_mylibrary";
        if (state.customSubdirOrder && Array.isArray(state.customSubdirOrder[customKey])) {
            const beforeLen = state.customSubdirOrder[customKey].length;
            state.customSubdirOrder[customKey] = state.customSubdirOrder[customKey].filter((p) => {
                const low = String(p || "").toLowerCase();
                return low && low !== targetLower && !obsoleteSfxPaths.has(low);
            });
            if (state.customSubdirOrder[customKey].length !== beforeLen) changed = true;
        }

        if (ESSENTIAL_SOUNDS_DIR && targetLower) {
            const oldNodePrefix = ("cat_mylibrary::" + ESSENTIAL_SOUNDS_DIR).toLowerCase();
            const migrateNodeToAssetPack = (k) => {
                if (typeof k !== "string") return k;
                if (k.toLowerCase() === oldNodePrefix || k.toLowerCase().startsWith(oldNodePrefix + "\\")) {
                    return "cat_ap_root::" + k.slice("cat_mylibrary::".length);
                }
                return k;
            };
            if (state.focusedNodeId) {
                const mf = migrateNodeToAssetPack(state.focusedNodeId);
                if (mf !== state.focusedNodeId) { state.focusedNodeId = mf; changed = true; }
            }
            if (state.nodeLabels && typeof state.nodeLabels === "object") {
                for (const k of Object.keys(state.nodeLabels)) {
                    const nk = migrateNodeToAssetPack(k);
                    if (nk !== k) {
                        state.nodeLabels[nk] = state.nodeLabels[k];
                        delete state.nodeLabels[k];
                        changed = true;
                    }
                }
            }
        }

        if (Array.isArray(state.hiddenPrepackagedCategories)) {
            const beforeH = state.hiddenPrepackagedCategories.length;
            state.hiddenPrepackagedCategories = state.hiddenPrepackagedCategories.filter((id) => id !== "cat_ap_2936" && id !== "cat_sp_2936");
            if (state.hiddenPrepackagedCategories.length !== beforeH) changed = true;
        }
        if (state.favorites && ESSENTIAL_SOUNDS_DIR && obsoleteSfxPaths.size > 0) {
            const nextFavs = new Set();
            for (const fav of state.favorites) {
                let mappedFav = fav;
                for (const leg of obsoleteSfxPaths) {
                    if (fav.startsWith(leg + "\\") || fav.startsWith(leg + "/")) {
                        mappedFav = path.join(ESSENTIAL_SOUNDS_DIR, fav.slice(leg.length + 1)).toLowerCase();
                        changed = true;
                        break;
                    }
                }
                nextFavs.add(mappedFav);
            }
            state.favorites = nextFavs;
        }
        return changed;
    }

    let configDiskReadFailed = false;
    let lastConfigBaseline = null;
    let lastDiskText;
    let retryTimer = null;
    let retryStarted = 0;
    let pendingScope = null;
    let disposed = false;
    let changeListener = null;
    let fileWatcher = null;
    let refreshTimer = null;

    function getConfigSyncModule() {
        if (typeof window !== "undefined" && window.SCConfigSync) return window.SCConfigSync;
        if (hasNode && typeof require === "function") {
            try {
                if (typeof EXT_ROOT_DIR === "string" && EXT_ROOT_DIR && path) {
                    return require(path.join(EXT_ROOT_DIR, "client", "configSync.js"));
                }
                return require("./configSync.js");
            } catch (_e) {}
        }
        return null;
    }

    function migrateAssetPackKey(val) {
        let s = (window.SCCategoryTreeState && typeof window.SCCategoryTreeState.migrateAssetPackKeyString === "function")
            ? window.SCCategoryTreeState.migrateAssetPackKeyString(val)
            : val;
        if (typeof s !== "string" || !s) return s;
        if (s.startsWith("root::cat_sp_")) s = "root::cat_ap_" + s.slice("root::cat_sp_".length);
        else if (s.startsWith("cat_sp_")) s = "cat_ap_" + s.slice("cat_sp_".length);
        s = s.replace(/::SP_([a-zA-Z0-9_-]+):/g, "::AP_$1:").replace(/::sp_([a-zA-Z0-9_-]+):/g, "::ap_$1:");
        s = s.replace(/^SP_([a-zA-Z0-9_-]+):/g, "AP_$1:").replace(/^sp_([a-zA-Z0-9_-]+):/g, "ap_$1:");
        if (s.startsWith("starter_group::")) s = "assetpack_group::" + s.slice("starter_group::".length);
        else if (s.startsWith("starter::")) s = "assetpack::" + s.slice("starter::".length);
        s = s.replace(/([\\/])StarterPack([\\/]Previews[\\/])/g, "$1AssetPack$2");
        s = s.replace(/([\\/])starterpack([\\/]previews[\\/])/g, "$1assetpack$2");
        // Migrate former 3 top-level Asset Pack categories into the unified cat_ap_root ("Asset Pack") hierarchy
        const topBranchMap = {
            "3": "Titles & Typography",
            "28a": "Transitions",
            "16c": "Graphic Components"
        };
        const exactCatMatch = s.match(/^cat_ap_(3|28a|16c)$/);
        if (exactCatMatch) {
            return `cat_ap_root::AP_root:\\${topBranchMap[exactCatMatch[1]]}`;
        }
        const subNodeMatch = s.match(/^cat_ap_(3|28a|16c)::AP_(?:3|28a|16c):\\([\s\S]+)$/i);
        if (subNodeMatch) {
            return `cat_ap_root::AP_root:\\${topBranchMap[subNodeMatch[1]]}\\${subNodeMatch[2]}`;
        }
        return s;
    }

    function migrateAssetPackMapKeys(obj, migrateValues = false) {
        if (!obj || typeof obj !== "object") return {};
        const out = {};
        for (const k of Object.keys(obj)) {
            const nk = migrateAssetPackKey(k);
            let v = obj[k];
            if (migrateValues && Array.isArray(v)) v = v.map((item) => (typeof item === "string" ? migrateAssetPackKey(item) : item));
            out[nk] = v;
        }
        return out;
    }

    function applyCategoryOrder(categoriesList) {
        if (!Array.isArray(categoriesList) || categoriesList.length <= 1) return categoriesList;
        if (!Array.isArray(state.categoryOrder) || state.categoryOrder.length === 0) return categoriesList;
        const rankMap = new Map();
        state.categoryOrder.forEach((id, idx) => {
            if (id && !rankMap.has(id)) rankMap.set(id, idx);
        });
        return categoriesList
            .map((c, origIdx) => ({ c, origIdx, rank: rankMap.has(c.id) ? rankMap.get(c.id) : 999999 }))
            .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.origIdx - b.origIdx))
            .map((x) => x.c);
    }

    function loadConfig() {
        let loaded = null;
        configDiskReadFailed = false;
        if (hasNode && CONFIG_PATH && fs.existsSync(CONFIG_PATH)) {
            const syncMod = getConfigSyncModule();
            if (syncMod && typeof syncMod.readConfigFileSafe === "function") {
                const diskRes = syncMod.readConfigFileSafe(fs, CONFIG_PATH, { retries: 3, retryDelayMs: 10 });
                if (diskRes.ok && diskRes.exists) {
                    loaded = diskRes.data;
                    lastDiskText = diskRes.raw;
                } else if (!diskRes.ok) {
                    configDiskReadFailed = true;
                    if (diskRes.reason === "disk_corrupt") {
                        try {
                            const bakPath = `${CONFIG_PATH}.corrupt.${Date.now()}.bak`;
                            fs.copyFileSync(CONFIG_PATH, bakPath);
                        } catch (_bak) {}
                        setTimeout(() => {
                            if (dom.statusToast) showToast("Library config was unreadable; backed up before recovery.");
                        }, 300);
                    }
                }
            } else {
                let rawDisk = null;
                try {
                    rawDisk = fs.readFileSync(CONFIG_PATH, "utf8");
                } catch (readErr) {
                    // Transient lock (AV/other Adobe host): never overwrite disk config on boot
                    configDiskReadFailed = true;
                }
                if (rawDisk !== null) {
                    try {
                        loaded = JSON.parse(rawDisk);
                    } catch (parseErr) {
                        configDiskReadFailed = true;
                        try {
                            const bakPath = `${CONFIG_PATH}.corrupt.${Date.now()}.bak`;
                            fs.copyFileSync(CONFIG_PATH, bakPath);
                        } catch (_bak) {}
                        setTimeout(() => {
                            if (dom.statusToast) showToast("Library config was unreadable; backed up before recovery.");
                        }, 300);
                    }
                }
            }
        }
        if (!loaded) {
            try {
                const raw = localStorage.getItem("studio_composer_config_v2");
                if (raw) loaded = JSON.parse(raw);
            } catch (e) {}
        }

        if (loaded && Array.isArray(loaded.categories) && loaded.categories.length > 0) {
            const sanitizeFolderFn = (window.SCStringSanitizer && window.SCStringSanitizer.sanitizeFolderName)
                ? window.SCStringSanitizer.sanitizeFolderName
                : (s) => s;
            const targetEssentialLow = (hasNode && ESSENTIAL_SOUNDS_DIR) ? ESSENTIAL_SOUNDS_DIR.toLowerCase() : "";
            const mappedCats = loaded.categories
                .map((cat) => {
                    const isMyLib = cat.id === "cat_mylibrary" || String(cat.name || "").trim().toLowerCase() === "my library";
                    const normalizedFolders = Array.isArray(cat.folders)
                        ? cat.folders
                            .filter((f) => {
                                if (!f || !f.path) return false;
                                if (isMyLib && (f.isPreinstalledSfx || (targetEssentialLow && String(f.path).toLowerCase() === targetEssentialLow))) {
                                    return false;
                                }
                                return true;
                            })
                            .map((f) => Object.assign({}, f, { name: sanitizeFolderFn(f.name) }))
                        : [];
                    return {
                        id: isMyLib ? "cat_mylibrary" : cat.id,
                        name: isMyLib ? "My Library" : sanitizeFolderFn(cat.name),
                        isProtected: isMyLib ? true : Boolean(cat.isProtected),
                        folders: normalizedFolders,
                        files: Array.isArray(cat.files)
                            ? cat.files.filter((fp) => Boolean(fp))
                            : []
                    };
                })
                .filter((cat) => {
                    // Automatically strip old empty default categories so only My Library + user categories remain
                    if (LEGACY_BUILTIN_CAT_IDS.has(cat.id) && cat.folders.length === 0 && cat.files.length === 0) {
                        return false;
                    }
                    return true;
                });

            state.categories = mappedCats.length > 0
                ? mappedCats
                : JSON.parse(JSON.stringify(DEFAULT_CATEGORIES));

            // Always ensure My Library (cat_mylibrary) exists and is marked protected
            let myLibCat = state.categories.find((c) => c.id === "cat_mylibrary");
            if (!myLibCat) {
                myLibCat = { id: "cat_mylibrary", name: "My Library", isProtected: true, folders: [], files: [] };
                state.categories.unshift(myLibCat);
            } else {
                myLibCat.name = "My Library";
                myLibCat.isProtected = true;
            }

            // Restore category choices only. The scanner handles Asset Pack folders separately.
            state.expandedIds = new Set(state.categories.filter(startsExpanded).map((c) => c.id));
            if (Array.isArray(loaded.favorites)) state.favorites = new Set(loaded.favorites.map(migrateAssetPackKey));
            state.selectedNodeId = null;
            state.selectedNodeIds = new Set();
            state.selectedFolderIds = new Set();
            state.selectionAnchorNodeId = null;
            if ("focusedNodeId" in loaded) state.focusedNodeId = loaded.focusedNodeId ? migrateAssetPackKey(loaded.focusedNodeId) : loaded.focusedNodeId;
            if (loaded.nodeLabels && typeof loaded.nodeLabels === "object") state.nodeLabels = migrateAssetPackMapKeys(loaded.nodeLabels);
            if (Array.isArray(loaded.filterLabelColors)) state.filterLabelColors = new Set(loaded.filterLabelColors);
            if (loaded.customSubdirOrder && typeof loaded.customSubdirOrder === "object") state.customSubdirOrder = migrateAssetPackMapKeys(loaded.customSubdirOrder, true);
            if (Array.isArray(loaded.categoryOrder)) {
                const seenOrd = new Set();
                state.categoryOrder = [];
                for (const rawId of loaded.categoryOrder) {
                    const base = (window.SCCategoryTreeState && typeof window.SCCategoryTreeState.migrateAssetPackKeyString === "function")
                        ? window.SCCategoryTreeState.migrateAssetPackKeyString(rawId)
                        : rawId;
                    if (!base) continue;
                    const mapped = /^cat_ap_(3|28a|16c)$/.test(base) ? "cat_ap_root" : base;
                    if (!seenOrd.has(mapped)) {
                        seenOrd.add(mapped);
                        state.categoryOrder.push(mapped);
                    }
                }
            }
            if (loaded.customNodeNames && typeof loaded.customNodeNames === "object") state.customNodeNames = migrateAssetPackMapKeys(loaded.customNodeNames);
            if (loaded.virtualSubfoldersMap && typeof loaded.virtualSubfoldersMap === "object") state.virtualSubfoldersMap = migrateAssetPackMapKeys(loaded.virtualSubfoldersMap);
            if (loaded.folderDirectFilesMap && typeof loaded.folderDirectFilesMap === "object") state.folderDirectFilesMap = migrateAssetPackMapKeys(loaded.folderDirectFilesMap);
            if (loaded.excludedSubdirsMap && typeof loaded.excludedSubdirsMap === "object") state.excludedSubdirsMap = migrateAssetPackMapKeys(loaded.excludedSubdirsMap);
            if (loaded.excludedFilesMap && typeof loaded.excludedFilesMap === "object") state.excludedFilesMap = migrateAssetPackMapKeys(loaded.excludedFilesMap);
            if (typeof loaded.assetPackBootstrapped === "boolean") state.assetPackBootstrapped = loaded.assetPackBootstrapped;
            else if (typeof loaded.starterPackBoostrapped === "boolean") state.assetPackBootstrapped = loaded.starterPackBoostrapped;
            if (typeof loaded.essentialSoundsBootstrapped === "boolean") state.essentialSoundsBootstrapped = loaded.essentialSoundsBootstrapped;
            if (typeof loaded.essentialSoundsFactoryMigrated === "boolean") state.essentialSoundsFactoryMigrated = loaded.essentialSoundsFactoryMigrated;
            if (typeof loaded.essentialSoundsAppDataMigrated === "boolean") state.essentialSoundsAppDataMigrated = loaded.essentialSoundsAppDataMigrated;
            if (typeof loaded.essentialSoundsAssetPackMigrated === "boolean") state.essentialSoundsAssetPackMigrated = loaded.essentialSoundsAssetPackMigrated;
            if (typeof loaded.addSound === "boolean") state.addSound = loaded.addSound;
            // Default Show Favorited Assets on Top to true unless explicitly saved with the new default flag
            state.showFolderHeaders = loaded.showFolderHeaders !== false;
            if (loaded.favoritesOnTopDefaultMigrated === true && typeof loaded.favoritesOnTop === "boolean") {
                state.favoritesOnTop = loaded.favoritesOnTop;
            } else {
                state.favoritesOnTop = true;
            }
            if (typeof loaded.autoSwitchTabs === "boolean") state.autoSwitchTabs = loaded.autoSwitchTabs;
            if (typeof loaded.gridScale === "number" && loaded.gridScale >= 0.35 && loaded.gridScale <= 1.05) {
                const steps = [0.35, 0.48, 0.61, 0.74, 0.87, 1];
                let nearest = 0.48;
                let minDiff = Infinity;
                for (const st of steps) {
                    const d = Math.abs(loaded.gridScale - st);
                    if (d < minDiff) {
                        minDiff = d;
                        nearest = st;
                    }
                }
                state.gridScale = nearest;
            }
            state.placementMode = "smart";
            if (typeof loaded.previewVolume === "number") state.previewVolume = Math.max(0, Math.min(1, loaded.previewVolume));
            // One-time migration: reset preview volume to unity gain (100% = timeline loudness, right end of slider)
            if (!loaded.previewVolumeMax100V1) { state.previewVolume = 1.0; state.previewVolumeMax100V1 = true; }
            else state.previewVolumeMax100V1 = true;
            if (typeof loaded.previewMuted === "boolean") state.previewMuted = loaded.previewMuted;
            if (typeof loaded.applyVolumeOnAdd === "boolean") state.applyVolumeOnAdd = loaded.applyVolumeOnAdd;
            if (typeof loaded.dynamicWaveformVolume === "boolean") state.dynamicWaveformVolume = loaded.dynamicWaveformVolume;
            if (typeof loaded.addFromMarker === "boolean") state.addFromMarker = loaded.addFromMarker;
            state.previewTrigger = "click_only";
            if (loaded.stopPreviewOnBlurDefaultMigrated === true && typeof loaded.stopPreviewOnBlur === "boolean") {
                state.stopPreviewOnBlur = loaded.stopPreviewOnBlur;
            } else {
                state.stopPreviewOnBlur = true;
            }
            if (loaded.previewSaveLocation === "media_folder" || loaded.previewSaveLocation === "local_cache") {
                state.previewSaveLocation = loaded.previewSaveLocation;
            }
            if (typeof loaded.previewLocationPrompted === "boolean") {
                state.previewLocationPrompted = loaded.previewLocationPrompted;
            }
            if (loaded.footageSaveMode === "copy_to_project" || loaded.footageSaveMode === "link_original") {
                state.footageSaveMode = loaded.footageSaveMode;
            }
            if (typeof loaded.pasterEnabled === "boolean") {
                state.pasterEnabled = loaded.pasterEnabled;
            }
            if (typeof loaded.pasterShowToasts === "boolean") {
                state.pasterShowToasts = loaded.pasterShowToasts;
            }
            if (typeof loaded.pasterUseEpr === "boolean") {
                state.pasterUseEpr = loaded.pasterUseEpr;
            }
            if (typeof loaded.pasterCopySelectedLayers === "boolean") {
                state.pasterCopySelectedLayers = loaded.pasterCopySelectedLayers;
            }
            if (loaded.pastedImageLocation === "project_folder" || loaded.pastedImageLocation === "custom_folder") {
                state.pastedImageLocation = loaded.pastedImageLocation;
            }
            if (typeof loaded.pastedImageCustomDir === "string") {
                state.pastedImageCustomDir = loaded.pastedImageCustomDir;
            }
            if (typeof loaded.checkUpdatesOnStartup === "boolean") {
                state.checkUpdatesOnStartup = loaded.checkUpdatesOnStartup;
            }
            if (typeof loaded.dismissedUpdateKey === "string") {
                state.dismissedUpdateKey = loaded.dismissedUpdateKey;
            }
            if (typeof loaded.renderedAudioLocation === "string" && ["local_cache", "media_folder", "project_folder"].includes(loaded.renderedAudioLocation)) {
                state.renderedAudioLocation = loaded.renderedAudioLocation;
            }
            if (loaded.audioMarkersMap && typeof loaded.audioMarkersMap === "object") {
                state.audioMarkersMap = loaded.audioMarkersMap;
            }
            if (loaded.audioInOutMap && typeof loaded.audioInOutMap === "object") {
                state.audioInOutMap = loaded.audioInOutMap;
            }
            if (typeof loaded.watchBrowseFolders === "boolean") {
                state.watchBrowseFolders = loaded.watchBrowseFolders;
            }
            if (typeof loaded.autoWatchNewFolders === "boolean") {
                state.autoWatchNewFolders = loaded.autoWatchNewFolders;
            }
            if (typeof loaded.watchShowToasts === "boolean") {
                state.watchShowToasts = loaded.watchShowToasts;
            }
            if (Array.isArray(loaded.unwatchedFolders)) {
                state.unwatchedFolders = loaded.unwatchedFolders.map(normWatchPath).filter(Boolean);
            }
            if (Array.isArray(loaded.watchedSubfolders)) {
                state.watchedSubfolders = loaded.watchedSubfolders.filter(Boolean);
            }
            if (typeof loaded.watchIgnorePatterns === "string") {
                const legacyDefaults = new Set([
                    ".tmp, .part, .crdownload, .download, .DS_Store, Thumbs.db, desktop.ini, _Studio Composer Previews, Adobe Premiere Pro Auto-Save",
                    ".tmp, .part, .crdownload, .download, .DS_Store, Thumbs.db, desktop.ini, New folder, untitled folder, _Studio Composer Previews, Adobe Premiere Pro Auto-Save",
                    ".tmp, .part, .crdownload, .download, .DS_Store, Thumbs.db, desktop.ini, New folder, untitled folder, _Studio Composer Previews, Studio Composer Rendered Audio, Studio Composer Footage, Adobe Premiere Pro Auto-Save",
                    ".tmp, .part, .crdownload, .download, .DS_Store, Thumbs.db, desktop.ini, New folder, untitled folder, _Studio Composer Previews"
                ]);
                if (legacyDefaults.has(loaded.watchIgnorePatterns) && window.SCWatcher) {
                    state.watchIgnorePatterns = window.SCWatcher.DEFAULT_IGNORE_PATTERNS;
                } else {
                    state.watchIgnorePatterns = loaded.watchIgnorePatterns;
                }
            }
        }

        if (window.SCCategoryTreeState && typeof window.SCCategoryTreeState.loadHiddenState === "function") {
            window.SCCategoryTreeState.loadHiddenState(state, loaded);
        }

        // Compare migrations against the saved values, not their normalized versions.
        // Untouched defaults for missing keys must not clobber another host's edits.
        lastConfigBaseline = buildPersistedConfigData();
        if (!configDiskReadFailed && loaded && Array.isArray(loaded.categories) && loaded.categories.length) {
            for (const key of Object.keys(lastConfigBaseline)) {
                if (Object.prototype.hasOwnProperty.call(loaded, key)) {
                    lastConfigBaseline[key] = JSON.parse(JSON.stringify(loaded[key]));
                }
            }
        }

        // One-time migration: move legacy "Essential Sound Effects" out of "My Library" (now mounted under Asset Pack > SFX)
        if (hasNode && !configDiskReadFailed) {
            const myLib = state.categories.find((c) => c.id === "cat_mylibrary");
            const cleaned = myLib ? cleanupLegacyMyLibraryEssentialSounds(myLib) : false;
            const movedSounds = migrateBundledSoundReferences();
            if (cleaned || movedSounds || !state.essentialSoundsAssetPackMigrated) {
                state.essentialSoundsAppDataMigrated = true;
                state.essentialSoundsBootstrapped = true;
                state.essentialSoundsAssetPackMigrated = true;
                saveConfig();
            }
        }
    }

    const PREF_CONFIG_KEYS = [
        "addSound", "showFolderHeaders", "favoritesOnTop", "favoritesOnTopDefaultMigrated", "autoSwitchTabs", "gridScale",
        "placementMode", "previewVolume", "previewVolumeMax100V1", "previewMuted", "applyVolumeOnAdd",
        "dynamicWaveformVolume", "addFromMarker", "previewTrigger", "stopPreviewOnBlur",
        "stopPreviewOnBlurDefaultMigrated", "previewSaveLocation", "previewLocationPrompted",
        "footageSaveMode", "pasterEnabled", "pasterShowToasts", "pasterUseEpr", "pasterCopySelectedLayers", "pastedImageLocation", "pastedImageCustomDir", "checkUpdatesOnStartup", "dismissedUpdateKey", "renderedAudioLocation",
        "watchBrowseFolders", "autoWatchNewFolders", "watchShowToasts", "unwatchedFolders", "watchedSubfolders", "watchIgnorePatterns"
    ];

    function buildPersistedConfigData(snapshot = true) {
        const syncMod = getConfigSyncModule();
        const enforceFn = (window.SCCategoryTreeState && typeof window.SCCategoryTreeState.enforceCategoryProtection === "function")
            ? window.SCCategoryTreeState.enforceCategoryProtection
            : null;
        const raw = {
            categories: state.categories
                .filter((c) => c && !c.isAssetPack)
                .map((c) => (enforceFn ? enforceFn(c) : c)),
            categoryOrder: Array.isArray(state.categoryOrder) ? state.categoryOrder : [],
            favorites: Array.from(state.favorites || []),
            focusedNodeId: state.focusedNodeId,
            nodeLabels: state.nodeLabels || {},
            filterLabelColors: Array.from(state.filterLabelColors || []),
            customSubdirOrder: state.customSubdirOrder || {},
            customNodeNames: state.customNodeNames || {},
            virtualSubfoldersMap: state.virtualSubfoldersMap || {},
            folderDirectFilesMap: state.folderDirectFilesMap || {},
            excludedSubdirsMap: state.excludedSubdirsMap || {},
            excludedFilesMap: state.excludedFilesMap || {},
            hiddenPrepackagedCategories: state.hiddenPrepackagedCategories || [],
            hiddenPrepackagedSubfolders: state.hiddenPrepackagedSubfolders || [],
            hiddenPrepackagedItems: state.hiddenPrepackagedItems || [],
            assetPackBootstrapped: state.assetPackBootstrapped,
            essentialSoundsBootstrapped: state.essentialSoundsBootstrapped,
            essentialSoundsFactoryMigrated: state.essentialSoundsFactoryMigrated,
            essentialSoundsAppDataMigrated: state.essentialSoundsAppDataMigrated,
            essentialSoundsAssetPackMigrated: state.essentialSoundsAssetPackMigrated,
            addSound: state.addSound,
            showFolderHeaders: state.showFolderHeaders,
            favoritesOnTop: state.favoritesOnTop,
            favoritesOnTopDefaultMigrated: true,
            autoSwitchTabs: state.autoSwitchTabs,
            gridScale: state.gridScale,
            placementMode: state.placementMode,
            previewVolume: state.previewVolume,
            previewVolumeMax100V1: true,
            previewMuted: state.previewMuted,
            applyVolumeOnAdd: state.applyVolumeOnAdd,
            dynamicWaveformVolume: state.dynamicWaveformVolume,
            addFromMarker: state.addFromMarker,
            previewTrigger: state.previewTrigger,
            stopPreviewOnBlur: state.stopPreviewOnBlur,
            stopPreviewOnBlurDefaultMigrated: true,
            previewSaveLocation: state.previewSaveLocation,
            previewLocationPrompted: state.previewLocationPrompted,
            footageSaveMode: state.footageSaveMode,
            pasterEnabled: state.pasterEnabled,
            pasterShowToasts: state.pasterShowToasts,
            pasterUseEpr: state.pasterUseEpr,
            pasterCopySelectedLayers: state.pasterCopySelectedLayers,
            pastedImageLocation: state.pastedImageLocation,
            pastedImageCustomDir: state.pastedImageCustomDir,
            checkUpdatesOnStartup: state.checkUpdatesOnStartup,
            dismissedUpdateKey: state.dismissedUpdateKey,
            renderedAudioLocation: state.renderedAudioLocation,
            audioMarkersMap: state.audioMarkersMap || {},
            audioInOutMap: state.audioInOutMap || {},
            watchBrowseFolders: state.watchBrowseFolders,
            autoWatchNewFolders: state.autoWatchNewFolders,
            watchShowToasts: state.watchShowToasts,
            unwatchedFolders: Array.isArray(state.unwatchedFolders) ? state.unwatchedFolders : [],
            watchedSubfolders: Array.isArray(state.watchedSubfolders) ? state.watchedSubfolders : [],
            watchIgnorePatterns: state.watchIgnorePatterns
        };
        // A synchronous transaction can read the live view. Only snapshots that
        // outlive the transaction must own a deep copy.
        if (!snapshot) return raw;
        return (syncMod && typeof syncMod.deepClone === "function")
            ? syncMod.deepClone(raw)
            : JSON.parse(JSON.stringify(raw));
    }

    function hydrateStateFromMergedConfig(merged) {
        if (!merged || typeof merged !== "object") return;
        const syncMod = getConfigSyncModule();
        const clone = (v) => (syncMod && typeof syncMod.deepClone === "function" ? syncMod.deepClone(v) : JSON.parse(JSON.stringify(v)));
        const enforceFn = (window.SCCategoryTreeState && typeof window.SCCategoryTreeState.enforceCategoryProtection === "function")
            ? window.SCCategoryTreeState.enforceCategoryProtection
            : null;

        if (Array.isArray(merged.categoryOrder)) state.categoryOrder = merged.categoryOrder.slice();
        if (Array.isArray(merged.categories)) {
            const existingAssetPacks = Array.isArray(state.categories)
                ? state.categories.filter((c) => c && c.isAssetPack)
                : [];
            const prevUserIds = new Set(
                (Array.isArray(state.categories) ? state.categories : [])
                    .filter((c) => c && !c.isAssetPack)
                    .map((c) => c.id)
            );
            const nextUserCats = merged.categories
                .filter((c) => c && typeof c === "object" && !c.isAssetPack)
                .map((c) => {
                    const copy = clone(c);
                    if (!Array.isArray(copy.folders)) copy.folders = [];
                    if (!Array.isArray(copy.files)) copy.files = [];
                    return enforceFn ? enforceFn(copy) : copy;
                });
            if (state.expandedIds instanceof Set) {
                for (let i = 0; i < nextUserCats.length; i++) {
                    if (nextUserCats[i].id && !prevUserIds.has(nextUserCats[i].id) && startsExpanded(nextUserCats[i])) {
                        state.expandedIds.add(nextUserCats[i].id);
                    }
                }
            }
            state.categories = applyCategoryOrder([...nextUserCats, ...existingAssetPacks]);
        }
        if (Array.isArray(merged.favorites)) state.favorites = new Set(merged.favorites);
        if ("focusedNodeId" in merged) state.focusedNodeId = merged.focusedNodeId;
        if (merged.nodeLabels && typeof merged.nodeLabels === "object") state.nodeLabels = clone(merged.nodeLabels);
        if (Array.isArray(merged.filterLabelColors)) state.filterLabelColors = new Set(merged.filterLabelColors);
        if (merged.customSubdirOrder && typeof merged.customSubdirOrder === "object") state.customSubdirOrder = clone(merged.customSubdirOrder);
        if (merged.customNodeNames && typeof merged.customNodeNames === "object") state.customNodeNames = clone(merged.customNodeNames);
        if (merged.virtualSubfoldersMap && typeof merged.virtualSubfoldersMap === "object") state.virtualSubfoldersMap = clone(merged.virtualSubfoldersMap);
        if (merged.folderDirectFilesMap && typeof merged.folderDirectFilesMap === "object") state.folderDirectFilesMap = clone(merged.folderDirectFilesMap);
        if (merged.excludedSubdirsMap && typeof merged.excludedSubdirsMap === "object") state.excludedSubdirsMap = clone(merged.excludedSubdirsMap);
        if (merged.excludedFilesMap && typeof merged.excludedFilesMap === "object") state.excludedFilesMap = clone(merged.excludedFilesMap);
        if (Array.isArray(merged.hiddenPrepackagedCategories)) state.hiddenPrepackagedCategories = merged.hiddenPrepackagedCategories.slice();
        if (Array.isArray(merged.hiddenPrepackagedSubfolders)) state.hiddenPrepackagedSubfolders = merged.hiddenPrepackagedSubfolders.slice();
        if (Array.isArray(merged.hiddenPrepackagedItems)) state.hiddenPrepackagedItems = merged.hiddenPrepackagedItems.slice();
        if (merged.audioMarkersMap && typeof merged.audioMarkersMap === "object") state.audioMarkersMap = clone(merged.audioMarkersMap);
        if (merged.audioInOutMap && typeof merged.audioInOutMap === "object") state.audioInOutMap = clone(merged.audioInOutMap);
        for (const k of ["assetPackBootstrapped", "essentialSoundsBootstrapped", "essentialSoundsFactoryMigrated", "essentialSoundsAppDataMigrated", "essentialSoundsAssetPackMigrated"]) {
            if (typeof merged[k] === "boolean") state[k] = merged[k];
        }
        for (let i = 0; i < PREF_CONFIG_KEYS.length; i++) {
            const pk = PREF_CONFIG_KEYS[i];
            if (!(pk in merged) || pk === "favoritesOnTopDefaultMigrated" || pk === "previewVolumeMax100V1" || pk === "stopPreviewOnBlurDefaultMigrated") continue;
            state[pk] = Array.isArray(merged[pk]) ? merged[pk].slice() : merged[pk];
        }
    }

    function changedKeys(local, merged, sync) {
        return Object.keys(local).filter(k => Object.prototype.hasOwnProperty.call(merged, k) &&
            !sync.deepEqual(local[k], merged[k]));
    }

    function refreshFromDisk() {
        if (disposed || !changeListener) return;
        const sync = getConfigSyncModule();
        if (!sync) return;
        const disk = sync.readConfigFileSafe(fs, CONFIG_PATH, { retries: 0, skipRaw: lastDiskText });
        if (!disk.ok || !disk.exists) return;
        const active = document.activeElement;
        if (state.editingNodeKey || active?.isContentEditable ||
            (active && (active.tagName === "TEXTAREA" || (active.tagName === "INPUT" && ["text", "number"].includes(active.type))))) {
            // Don't replace an in-progress rename or uncommitted form value.
            scheduleRefresh(500);
            return;
        }
        if (!Array.isArray(disk.data.categories) || !disk.data.categories.length ||
            !disk.data.categories.every(c => c && typeof c.id === "string" && c.id)) return;
        const local = buildPersistedConfigData(false);
        // Keep unsaved local edits in the view, but only acknowledge the remote
        // snapshot as persisted. A later save must still include those edits.
        const conflicts = [];
        const merged = sync.mergeConfigThreeWay(lastConfigBaseline, local, disk.data, {
            prefKeys: PREF_CONFIG_KEYS, conflicts
        });
        if (conflicts.length && dom.statusToast) {
            showToast("Settings conflict with another panel. Your pending edit was kept.");
        }
        const keys = changedKeys(local, merged, sync);
        if (keys.length) hydrateStateFromMergedConfig(merged);
        for (const key of Object.keys(local)) {
            if (Object.prototype.hasOwnProperty.call(disk.data, key)) lastConfigBaseline[key] = disk.data[key];
        }
        lastDiskText = disk.raw;
        configDiskReadFailed = false;
        try { localStorage.setItem("studio_composer_config_v2", disk.raw); } catch (_) {}
        if (keys.length) changeListener(keys);
    }

    function scheduleRefresh(delay = 80) {
        if (disposed || refreshTimer !== null) return;
        refreshTimer = setTimeout(() => {
            refreshTimer = null;
            refreshFromDisk();
        }, typeof delay === "number" ? delay : 80);
    }

    function startConfigSync(listener) {
        if (!hasNode || !CONFIG_PATH || !fs || !lastConfigBaseline || changeListener || disposed) return;
        changeListener = listener;
        // Atomic replacement changes the file identity. Observe its parent, not
        // the old file handle. A focus event also catches missed OS events.
        try {
            const target = path.basename(CONFIG_PATH).toLowerCase();
            fileWatcher = fs.watch(path.dirname(CONFIG_PATH), { persistent: false }, (_, name) => {
                if (!name || String(name).toLowerCase() === target) scheduleRefresh();
            });
            fileWatcher.on("error", () => {
                if (fileWatcher) fileWatcher.close();
                fileWatcher = null;
            });
        } catch (_) {}
        window.addEventListener?.("focus", scheduleRefresh);
        scheduleRefresh();
    }

    function disposeConfigSync() {
        disposed = true;
        changeListener = null;
        window.removeEventListener?.("focus", scheduleRefresh);
        if (fileWatcher) fileWatcher.close();
        fileWatcher = null;
        clearTimeout(refreshTimer);
        // Timers cannot run once CEP closes. Give an in-flight writer one
        // bounded grace period only during shutdown, then report failure.
        clearTimeout(retryTimer);
        if (pendingScope) saveConfig(pendingScope);
    }

    function scheduleRetry(scope, res) {
        if (disposed || !res) return false;
        const busy = res.reason === "lock_timeout" || res.reason === "lock_lost";
        const transient = res.error && ["EBUSY", "EPERM", "EACCES"].includes(res.error.code);
        if (!busy && !transient) return false;
        if (!retryStarted) retryStarted = Date.now();
        const elapsed = Date.now() - retryStarted;
        // Stay responsive even if the other host was suspended. Allow the
        // normal 15 second stale-lock recovery to run before giving up.
        if (elapsed >= (busy ? 16500 : 800)) return false;
        pendingScope = scope;
        retryTimer = setTimeout(() => saveConfig(scope), elapsed < 300 ? 40 : 250);
        return true;
    }

    function saveConfig(scope = "all") {
        if (retryTimer !== null) clearTimeout(retryTimer);
        retryTimer = null;
        if (pendingScope === "all") scope = "all";
        pendingScope = null;
        const data = buildPersistedConfigData(false);
        const syncMod = getConfigSyncModule();
        const enforceFn = (window.SCCategoryTreeState && typeof window.SCCategoryTreeState.enforceCategoryProtection === "function")
            ? window.SCCategoryTreeState.enforceCategoryProtection
            : null;
        let outData = data;
        let savedToDisk = false;
        let serialized;

        if (hasNode && CONFIG_PATH) {
            if (syncMod && typeof syncMod.saveConfigAtomic === "function") {
                // Preserve pending migrations or edits left by a failed full save.
                // Hydrating from a prefs-only merge would discard them.
                const pendingLibraryEdits = scope === "prefs" && lastConfigBaseline &&
                    Object.keys(data).some(k => !PREF_CONFIG_KEYS.includes(k) &&
                        !syncMod.deepEqual(data[k], lastConfigBaseline[k]));
                const res = syncMod.saveConfigAtomic({
                    fs,
                    path,
                    configPath: CONFIG_PATH,
                    base: lastConfigBaseline,
                    knownRaw: lastDiskText,
                    lockTimeoutMs: disposed ? 120 : 0,
                    readRetries: disposed ? 1 : 0,
                    renameRetries: disposed ? 1 : 0,
                    local: data,
                    scope: pendingLibraryEdits ? "all" : scope,
                    prefKeys: PREF_CONFIG_KEYS,
                    configDiskReadFailed,
                    enforceCategoryProtection: enforceFn,
                    pid: typeof process !== "undefined" && process.pid ? process.pid : 0
                });
                if (!res || !res.ok) {
                    if (res && (res.reason === "disk_read_error" || res.reason === "disk_corrupt")) {
                        configDiskReadFailed = true;
                    }
                    if (scheduleRetry(scope, res)) return false;
                    retryStarted = 0;
                    if (dom.statusToast) showToast("Failed to save library config");
                    return false;
                }
                outData = res.data;
                savedToDisk = true;
                configDiskReadFailed = false;
                retryStarted = 0;
                serialized = lastDiskText = res.raw;
                if (scope === "prefs" && !pendingLibraryEdits && !res.diskChanged && res.mergedFromDisk && lastConfigBaseline) {
                    // The exact bytes read under the lock match our baseline. Avoid
                    // rebuilding all categories and file arrays for a slider edit.
                    for (const k of PREF_CONFIG_KEYS) lastConfigBaseline[k] = syncMod.deepClone(data[k]);
                } else {
                    const keys = changeListener ? changedKeys(data, outData, syncMod) : [];
                    hydrateStateFromMergedConfig(outData);
                    lastConfigBaseline = buildPersistedConfigData();
                    if (keys.length) setTimeout(() => changeListener?.(keys), 0);
                }
                if (res.conflicts?.length && dom.statusToast) {
                    showToast("Settings conflict with another panel. Your latest edit was saved.");
                }
            } else {
                // An incomplete installation must never bypass the shared lock.
                if (dom.statusToast) showToast("Config sync is unavailable. Please reload Studio Composer.");
                return false;
            }
        } else {
            savedToDisk = true;
            lastConfigBaseline = (syncMod && typeof syncMod.deepClone === "function")
                ? syncMod.deepClone(outData)
                : JSON.parse(JSON.stringify(outData));
        }

        if (savedToDisk) {
            if (window.SCCategoryTreeState && typeof window.SCCategoryTreeState.saveHiddenState === "function") {
                window.SCCategoryTreeState.saveHiddenState(state);
            }
            try {
                localStorage.setItem("studio_composer_config_v2", serialized || JSON.stringify(outData));
            } catch (e) {}
        }
        return savedToDisk;
    }

    return {
        ensureAppDataDir, applyCategoryOrder, loadConfig, saveConfig, buildPersistedConfigData,
        startConfigSync, disposeConfigSync, startsExpanded, saveCategoryExpansion,
        get configDiskReadFailed() { return configDiskReadFailed; }
    };
};
