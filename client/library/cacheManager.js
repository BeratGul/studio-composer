"use strict";
window.SCPanelFactories.waveformCache = function createWaveformCache(panel) {
    const {
        hasNode, fs, path, LOCAL_PREVIEWS_DIR, LOCAL_WAVEFORM_CACHE_PATH,
        LEGACY_WAVEFORM_CACHE_PATH
    } = panel.environment;
    const { state } = panel.model;
    const { isPreinstalledAssetsPath } = panel.templates;

    let waveformSvgCache = Object.create(null);
    let waveformCacheLoaded = false;
    const dirtyMediaRootPaths = new Set();

    let cacheSaveTimer = null;

    // ================= PREVIEW CACHE STORAGE (LOCAL CACHE OR MEDIA FOLDER) =================
    function getWaveformCacheKey(asset) {
        return asset.normPath + "|" + asset.size + "|" + asset.mtimeMs;
    }

    function getMediaFolderPreviewDirPath(rootFolderPath) {
        if (!hasNode || !rootFolderPath) return null;
        return path.join(rootFolderPath, "_Studio Composer Previews");
    }

    function getMediaFolderCacheFilePath(rootFolderPath) {
        if (!hasNode || !rootFolderPath) return null;
        return path.join(rootFolderPath, "_Studio Composer Previews", "waveform-svg-cache-v2.json");
    }

    function removeMediaFolderPreviewDirs() {
        if (!hasNode) return;
        for (const cat of state.categories) {
            for (const folderObj of cat.folders) {
                if (!folderObj || !folderObj.path || isPreinstalledAssetsPath(folderObj.path)) continue;
                const mf = getMediaFolderCacheFilePath(folderObj.path);
                if (mf && fs.existsSync(mf)) {
                    try { fs.unlinkSync(mf); } catch (e) {}
                }
                const dir = getMediaFolderPreviewDirPath(folderObj.path);
                if (dir && fs.existsSync(dir)) {
                    // Keep rendered (pitched/reversed) WAVs: projects may still reference them. Use Settings → Clean.
                    try { fs.rmdirSync(dir); } catch (e) {}
                }
            }
        }
    }

    const ALLOWED_WAVEFORM_SVG_TAGS = new Set(["svg", "g", "path", "rect", "line", "polyline", "polygon"]);

    function isSafeWaveformSvg(svg) {
        if (typeof svg !== "string") return false;
        const trimmed = svg.trim();
        if (trimmed.length === 0 || !/^<svg\b/i.test(trimmed) || !/<\/svg>$/i.test(trimmed)) return false;
        // Strict allowlist against XSS in shared media caches: reject entities, links, event attrs, CSS urls, and non-geometry tags
        if (/[&]|\b(?:on[a-z]+|href|xlink:href|style)\s*=|javascript:|url\s*\(/i.test(trimmed)) return false;
        const tagRe = /<\/?([a-zA-Z][a-zA-Z0-9:-]*)\b/g;
        let m;
        while ((m = tagRe.exec(trimmed)) !== null) {
            if (!ALLOWED_WAVEFORM_SVG_TAGS.has(m[1].toLowerCase())) return false;
        }
        return true;
    }

    function mergeCacheFile(file) {
        if (!file || !fs.existsSync(file)) return;
        try {
            const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
            if (!parsed || typeof parsed !== "object") return;
            for (const [key, entry] of Object.entries(parsed)) {
                if (entry && isSafeWaveformSvg(entry.svg)) waveformSvgCache[key] = entry;
            }
        } catch (_) { /* A corrupt cache is regenerated from source media. */ }
    }

    function loadWaveformCache() {
        if (!hasNode) return;
        waveformCacheLoaded = true;
        waveformSvgCache = Object.create(null);
        mergeCacheFile(LEGACY_WAVEFORM_CACHE_PATH);
        mergeCacheFile(LOCAL_WAVEFORM_CACHE_PATH);
        for (const cat of state.categories) {
            for (const folder of cat.folders) mergeCacheFile(getMediaFolderCacheFilePath(folder.path));
        }
    }

    function setMarker(key, ratio, previousKey = key) {
        // Writing embedded metadata can change the size or mtime in the waveform key.
        if (previousKey !== key && waveformSvgCache[previousKey]) {
            waveformSvgCache[key] = waveformSvgCache[previousKey];
            delete waveformSvgCache[previousKey];
        }
        if (!waveformSvgCache[key]) return false;
        waveformSvgCache[key].xmpMarkerRatio = ratio;
        return true;
    }

    function prune(validKeys, offlineRoots) {
        let changed = false;
        for (const key of Object.keys(waveformSvgCache)) {
            if (validKeys.has(key)) continue;
            if (offlineRoots.some(root => key.startsWith(root.endsWith("\\") ? root : root + "\\") || key.startsWith(root + "|"))) continue;
            delete waveformSvgCache[key];
            changed = true;
        }
        return changed;
    }

    function ensureWaveformCacheLoaded() {
        if (!waveformCacheLoaded) {
            loadWaveformCache();
        }
    }

    function scheduleSaveWaveformCache(rootFolderPath) {
        if (!hasNode) return;
        if (rootFolderPath) {
            dirtyMediaRootPaths.add(rootFolderPath);
        }
        if (cacheSaveTimer !== null) clearTimeout(cacheSaveTimer);
        cacheSaveTimer = setTimeout(() => {
            cacheSaveTimer = null;
            return flushWaveformCacheToDisk();
        }, 1500);
    }

    let activeFlush = null;
    let queuedFlush = null;
    let writingLocalCache = false;
    let waveformFlushGen = 0;

    async function writeJsonAtomicAsync(targetPath, jsonStr, expectedGen) {
        const tmpPath = `${targetPath}.${typeof process !== "undefined" ? process.pid : 0}_${Date.now()}.tmp`;
        try {
            await fs.promises.writeFile(tmpPath, jsonStr, "utf8");
            if (expectedGen !== undefined && expectedGen !== waveformFlushGen) {
                try { await fs.promises.unlink(tmpPath); } catch (_) {}
                return false;
            }
            await fs.promises.rename(tmpPath, targetPath);
            return true;
        } catch (err) {
            try { await fs.promises.unlink(tmpPath); } catch (_) {}
            throw err;
        }
    }

    async function flushWaveformCacheToDisk() {
        if (!hasNode || !waveformCacheLoaded) return;
        if (cacheSaveTimer !== null) clearTimeout(cacheSaveTimer);
        cacheSaveTimer = null;
        const myGen = waveformFlushGen;
        // A location switch must await its own snapshot, even during an earlier save.
        if (activeFlush) {
            if (!queuedFlush) {
                queuedFlush = activeFlush.then(() => {
                    if (myGen !== waveformFlushGen) return false;
                    queuedFlush = null;
                    return flushWaveformCacheToDisk();
                });
            }
            return queuedFlush;
        }
        activeFlush = writeSnapshot(myGen);
        try {
            const saved = await activeFlush;
            return myGen === waveformFlushGen && saved;
        } finally {
            activeFlush = null;
        }
    }

    async function writeSnapshot(myGen) {
        try {
            if (state.previewSaveLocation === "media_folder") {
                const rootsToSave = new Set(dirtyMediaRootPaths);
                dirtyMediaRootPaths.clear();
                if (rootsToSave.size === 0) {
                    for (const cat of state.categories) {
                        for (const f of cat.folders) {
                            if (f && f.path && !isPreinstalledAssetsPath(f.path)) rootsToSave.add(f.path);
                        }
                    }
                }

                const allWritableFolderPrefixes = [];
                for (const cat of state.categories) {
                    for (const f of cat.folders) {
                        if (f && f.path && !f.isVirtual && !isPreinstalledAssetsPath(f.path)) {
                            allWritableFolderPrefixes.push(path.normalize(f.path).toLowerCase());
                        }
                    }
                }
                for (const rootPath of rootsToSave) {
                    if (myGen !== waveformFlushGen) return;
                    if (isPreinstalledAssetsPath(rootPath)) continue;
                    try {
                        if (!fs.existsSync(rootPath)) continue;
                        const previewDir = path.join(rootPath, "_Studio Composer Previews");
                        if (!fs.existsSync(previewDir)) {
                            fs.mkdirSync(previewDir, { recursive: true });
                        }
                        const basePrefix = path.normalize(rootPath).toLowerCase();
                        const prefix = basePrefix.endsWith(path.sep) ? basePrefix : (basePrefix + path.sep);
                        const subset = {};
                        for (const k of Object.keys(waveformSvgCache)) {
                            if (k.startsWith(prefix)) {
                                subset[k] = waveformSvgCache[k];
                            }
                        }
                        const cacheFile = path.join(previewDir, "waveform-svg-cache-v2.json");
                        await writeJsonAtomicAsync(cacheFile, JSON.stringify(subset), myGen);
                    } catch (e) {}
                }

                // Persist non-media-folder keys (e.g. pre-installed read-only factory SFX) in local cache so they are never lost
                if (myGen !== waveformFlushGen) return;
                const normalizedWritablePrefixes = allWritableFolderPrefixes.map((p) => p.endsWith(path.sep) ? p : (p + path.sep));
                const localRemainder = {};
                let hasRemainder = false;
                for (const k of Object.keys(waveformSvgCache)) {
                    if (!normalizedWritablePrefixes.some((p) => k.startsWith(p))) {
                        localRemainder[k] = waveformSvgCache[k];
                        hasRemainder = true;
                    }
                }
                if (hasRemainder && LOCAL_WAVEFORM_CACHE_PATH) {
                    try {
                        if (LOCAL_PREVIEWS_DIR && !fs.existsSync(LOCAL_PREVIEWS_DIR)) {
                            fs.mkdirSync(LOCAL_PREVIEWS_DIR, { recursive: true });
                        }
                        await writeJsonAtomicAsync(LOCAL_WAVEFORM_CACHE_PATH, JSON.stringify(localRemainder), myGen);
                    } catch (e) {}
                }
                return "media_folder";
            }

            dirtyMediaRootPaths.clear();
            if (!LOCAL_WAVEFORM_CACHE_PATH || myGen !== waveformFlushGen) return false;
            if (LOCAL_PREVIEWS_DIR && !fs.existsSync(LOCAL_PREVIEWS_DIR)) {
                fs.mkdirSync(LOCAL_PREVIEWS_DIR, { recursive: true });
            }
            writingLocalCache = true;
            const committed = await writeJsonAtomicAsync(LOCAL_WAVEFORM_CACHE_PATH, JSON.stringify(waveformSvgCache), myGen);
            return committed ? "local_cache" : false;
        } catch (_) {
            return false;
        } finally {
            writingLocalCache = false;
        }
    }

    function resetWaveformCache(loaded) {
        waveformFlushGen++;
        if (cacheSaveTimer !== null) clearTimeout(cacheSaveTimer);
        cacheSaveTimer = null;
        queuedFlush = null;
        dirtyMediaRootPaths.clear();
        waveformCacheLoaded = loaded;
        waveformSvgCache = Object.create(null);
    }

    function disposeWaveformCache() {
        if ((cacheSaveTimer !== null || writingLocalCache || queuedFlush) && hasNode && waveformCacheLoaded &&
            state.previewSaveLocation !== "media_folder" && LOCAL_WAVEFORM_CACHE_PATH) {
            try {
                panel.files.writeFileAtomicSync(LOCAL_WAVEFORM_CACHE_PATH, Buffer.from(JSON.stringify(waveformSvgCache), "utf8"));
            } catch (e) {}
        }
        resetWaveformCache(false);
    }

    return {
        getWaveformCacheKey, getMediaFolderCacheFilePath, removeMediaFolderPreviewDirs, loadWaveformCache,
        ensureWaveformCacheLoaded, scheduleSaveWaveformCache, flushWaveformCacheToDisk,
        isSafeWaveformSvg, disposeWaveformCache, clearWaveformCache() { resetWaveformCache(true); },
        getEntry(key) { return waveformSvgCache[key]; },
        putEntry(key, value) { waveformSvgCache[key] = value; },
        prune, setMarker,
        get waveformCacheLoaded() { return waveformCacheLoaded; }
    };
};
