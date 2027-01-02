"use strict";
window.SCPanelFactories.templates = function createTemplates(panel) {
    const {
        hasNode, fs, path, os, cryptoNode, EXT_ROOT_DIR, ESSENTIAL_SOUNDS_DIR, ASSET_PACK_DIR,
        ASSET_PACK_PREVIEWS_DIR, ASSET_PACK_MANIFEST_PATH, PATCHED_MOGRT_CACHE_DIR,
        escapeForExtendScript, evalHostScript
    } = panel.environment;

    let standaloneManifestCache = null;
    function loadStandaloneManifest() {
        if (standaloneManifestCache) return standaloneManifestCache;
        if (!hasNode || !ASSET_PACK_MANIFEST_PATH || !fs.existsSync(ASSET_PACK_MANIFEST_PATH)) return null;
        try {
            standaloneManifestCache = JSON.parse(fs.readFileSync(ASSET_PACK_MANIFEST_PATH, "utf8"));
        } catch (e) {
            standaloneManifestCache = null;
        }
        return standaloneManifestCache;
    }

    // Asset Pack cards use asset.path for playback. Only the manifest identifies
    // the importable file, and CEP needs that path before dragstart returns.
    function resolvePackDragSource(asset, validateOnly = false) {
        const { ASSET_PACK_LIBRARY_DIR: library, ASSET_PACK_MEDIA_DIR: media,
            LOCAL_PREVIEWS_DIR, AE_EXTRACTED_DIR, HOST_CTX } = panel.environment;
        const entry = panel.templates.loadStandaloneManifest()?.items?.[asset.assetPackItemId];
        if (!library || !entry) return "";
        const font = Boolean(entry.atlas);
        const relative = font ? entry.atlas : entry.file;
        if (!relative || path.isAbsolute(relative)) return "";
        const source = path.resolve(library, relative);
        const rel = path.relative(library, source);
        if (rel.startsWith("..") || path.isAbsolute(rel)) return "";
        const ext = path.extname(source).toLowerCase();
        if (ext !== (Number(entry.type) === 402 ? ".prproj" : ".mogrt")) return "";
        const stat = fs.statSync(source);
        if (!stat.isFile() || !stat.size) return "";
        if (!font && ext === ".mogrt" && !HOST_CTX.isAfterEffects) return source;

        const text = font ? (panel.dom.animatedFontTextInput?.value ?? panel.model.state.animatedFontText ?? "") : "";
        if (font && !text.trim()) return "";
        if (validateOnly) return source;
        const key = cryptoNode.createHash("sha256")
            .update(JSON.stringify([source, stat.mtimeMs, stat.size, text])).digest("hex");
        let file = source;
        if (font || ext === ".prproj") {
            // Publish complete files only. The drop target may open them after dragend.
            const dir = path.join(LOCAL_PREVIEWS_DIR, "PackDrag");
            file = path.join(dir, key + ext);
            if (!fs.existsSync(file)) {
                fs.mkdirSync(dir, { recursive: true });
                const tmp = file + "." + cryptoNode.randomUUID() + ".tmp";
                try {
                    if (font) window.SCAepTools.buildAnimatedFontMogrt(source, entry.fontMeta, text, 1920, 1080, tmp);
                    else window.SCAepTools.prepareSequencePrproj(source, media, tmp);
                    fs.renameSync(tmp, file);
                } finally {
                    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
                }
            }
        }
        if (HOST_CTX.isAfterEffects && ext === ".mogrt") {
            const result = window.SCAepTools.extractAepFromMogrt(file, path.join(AE_EXTRACTED_DIR, key));
            return result?.aepPath || "";
        }
        return file;
    }

    async function ensureGraphicParamsCachedForPaths(paths) {
        if (!hasNode || !window.SCAepTools || !Array.isArray(paths) || paths.length === 0) return false;
        let anyPushed = false;
        for (const p of paths) {
            if (!p || !fs.existsSync(p)) continue;
            try {
                const params = window.SCAepTools.parseAeGraphicParams(p);
                const call = `scEditorPutGraphicParams("${escapeForExtendScript(p)}", "${escapeForExtendScript(JSON.stringify(params))}")`;
                await evalHostScript(call);
                anyPushed = true;
            } catch (e) {}
        }
        return anyPushed;
    }

    const PREINSTALLED_NORM_BASES = hasNode
        ? [ESSENTIAL_SOUNDS_DIR, ASSET_PACK_PREVIEWS_DIR, ASSET_PACK_DIR, EXT_ROOT_DIR]
            .filter(Boolean)
            .map((b) => path.resolve(b).toLowerCase())
        : [];

    function isPreinstalledAssetsPath(targetPath) {
        if (!hasNode || !targetPath) return false;
        const normTarget = path.resolve(String(targetPath)).toLowerCase();
        for (let i = 0; i < PREINSTALLED_NORM_BASES.length; i++) {
            const normBase = PREINSTALLED_NORM_BASES[i];
            if (normTarget === normBase || normTarget.startsWith(normBase + path.sep)) return true;
        }
        return false;
    }

    function prunePatchedMogrtCache(dir, maxEntries) {
        try {
            const names = fs.readdirSync(dir).filter((n) => n.endsWith(".mogrt"));
            if (names.length <= maxEntries) return;
            const entries = names.map((n) => {
                const full = path.join(dir, n);
                let mt = 0;
                try { mt = fs.statSync(full).mtimeMs; } catch (_) {}
                return { full, mt };
            }).sort((a, b) => a.mt - b.mt);
            const dropCount = entries.length - maxEntries;
            for (let i = 0; i < dropCount; i++) {
                try { fs.unlinkSync(entries[i].full); } catch (_) {}
            }
        } catch (_) {}
    }

    function getOrBuildPatchedMogrt(srcMogrtPath, targetW, targetH, tmpFiles) {
        if (PATCHED_MOGRT_CACHE_DIR && cryptoNode) {
            try {
                const stMgt = fs.statSync(srcMogrtPath);
                const keyHash = cryptoNode.createHash("sha1")
                    .update(`${path.resolve(srcMogrtPath).toLowerCase()}|${Math.floor(stMgt.mtimeMs)}|${stMgt.size}|${targetW}x${targetH}`)
                    .digest("hex");
                const cachedPath = path.join(PATCHED_MOGRT_CACHE_DIR, `${keyHash}.mogrt`);
                if (!fs.existsSync(cachedPath)) {
                    fs.mkdirSync(PATCHED_MOGRT_CACHE_DIR, { recursive: true });
                    const tmpPatch = `${cachedPath}.${process.pid}.${Date.now()}.tmp`;
                    window.SCAepTools.patchMogrtForResolution(srcMogrtPath, targetW, targetH, tmpPatch);
                    try {
                        fs.renameSync(tmpPatch, cachedPath);
                    } catch (_) {
                        if (fs.existsSync(tmpPatch)) {
                            if (!fs.existsSync(cachedPath)) fs.copyFileSync(tmpPatch, cachedPath);
                            try { fs.unlinkSync(tmpPatch); } catch (__) {}
                        }
                    }
                    prunePatchedMogrtCache(PATCHED_MOGRT_CACHE_DIR, 64);
                }
                return cachedPath;
            } catch (_) {}
        }
        const fallbackOut = path.join(os.tmpdir(), `sc_mgt_${Date.now()}_${Math.floor(Math.random() * 100000)}.mogrt`);
        if (Array.isArray(tmpFiles)) tmpFiles.push(fallbackOut);
        window.SCAepTools.patchMogrtForResolution(srcMogrtPath, targetW, targetH, fallbackOut);
        return fallbackOut;
    }

    const userMogrtDurationCache = new Map();

    function getUserMogrtDurationSec(asset) {
        if (!asset || !asset.path || !window.SCAepTools || typeof window.SCAepTools.readMogrtDurationSec !== "function") return 0;
        let freshMtime = Number(asset.mtimeMs) || 0;
        if (hasNode && fs) {
            try { freshMtime = fs.statSync(asset.path).mtimeMs || freshMtime; } catch (_) {}
        }
        const key = String(asset.normPath || asset.path).toLowerCase() + "|" + Math.floor(freshMtime);
        if (userMogrtDurationCache.has(key)) return userMogrtDurationCache.get(key);
        const dur = window.SCAepTools.readMogrtDurationSec(asset.path) || 0;
        if (userMogrtDurationCache.size > 500) userMogrtDurationCache.clear();
        userMogrtDurationCache.set(key, dur);
        return dur;
    }

    return {
        loadStandaloneManifest, resolvePackDragSource, ensureGraphicParamsCachedForPaths, isPreinstalledAssetsPath,
        getOrBuildPatchedMogrt, getUserMogrtDurationSec
    };
};
