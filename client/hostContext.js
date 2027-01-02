/* Studio Composer - Client Host Context Detection & Cross-Host Capability Filter */
(function (root, factory) {
    var api = factory();
    if (root) root.SCHostContext = api;
    if (typeof module === "object" && module.exports) {
        module.exports = api;
    }
})(typeof window !== "undefined" ? window : globalThis, function () {
    "use strict";

    const AUDIO_EXTS = new Set([".mp3", ".wav", ".flac", ".ogg", ".m4a", ".aac", ".aif", ".aiff", ".wma"]);
    const VIDEO_EXTS = new Set([".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v", ".mpg", ".mpeg", ".wmv"]);
    const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg", ".psd", ".ai", ".eps", ".tif", ".tiff", ".tga", ".dpx", ".ico"]);
    const MOGRT_EXTS = new Set([".mogrt"]);
    const SEQUENCE_EXTS = new Set([".prproj"]);
    const AEP_EXTS = new Set([".aep", ".aet"]);
    const FFX_EXTS = new Set([".ffx"]);

    function detectHost(overrideEnv) {
        let env = overrideEnv;
        if (!env && typeof window !== "undefined" && window.__adobe_cep__ && typeof window.__adobe_cep__.getHostEnvironment === "function") {
            try {
                const raw = window.__adobe_cep__.getHostEnvironment();
                env = typeof raw === "string" ? JSON.parse(raw) : raw;
            } catch (e) {
                env = null;
            }
        }
        const rawId = env && env.appId ? String(env.appId).toUpperCase() : "PPRO";
        const hostId = rawId === "AEFT" ? "AEFT" : "PPRO";
        const appVersion = env && env.appVersion ? String(env.appVersion) : "";
        const appName = env && env.appName ? String(env.appName) : (hostId === "AEFT" ? "AEFT" : "PPRO");
        return { hostId, appVersion, appName };
    }

    function normalizeExt(ext) {
        if (!ext) return "";
        const s = String(ext).trim().toLowerCase();
        return s.startsWith(".") ? s : "." + s;
    }

    function createHostContext(overrideEnv) {
        const info = detectHost(overrideEnv);
        const hostId = info.hostId;
        const isAfterEffects = hostId === "AEFT";
        const isPremiere = hostId === "PPRO";
        const displayName = isAfterEffects ? "After Effects" : "Premiere Pro";

        function supportsAssetPackItemType() {
            return true;
        }

        function getMediaTypeForHost(ext) {
            const e = normalizeExt(ext);
            if (AUDIO_EXTS.has(e)) return "audio";
            if (VIDEO_EXTS.has(e)) return "video";
            if (IMAGE_EXTS.has(e)) return "image";
            if (MOGRT_EXTS.has(e)) return "mogrt";
            if (SEQUENCE_EXTS.has(e)) return "prproj";
            if (AEP_EXTS.has(e)) return "aep";
            if (FFX_EXTS.has(e)) return "ffx";
            return null;
        }

        function isFileExtensionSupported(ext) {
            return getMediaTypeForHost(ext) !== null;
        }

        function getSupportedFileExtensions() {
            const list = [...AUDIO_EXTS, ...VIDEO_EXTS, ...IMAGE_EXTS, ...MOGRT_EXTS, ...SEQUENCE_EXTS, ...AEP_EXTS, ...FFX_EXTS];
            return list.map((ext) => ext.slice(1));
        }

        return {
            hostId,
            isPremiere,
            isAfterEffects,
            appVersion: info.appVersion,
            appName: info.appName,
            displayName,
            supportsAssetPackItemType,
            getMediaTypeForHost,
            isFileExtensionSupported,
            getSupportedFileExtensions
        };
    }

    const singleton = createHostContext();

    return Object.assign({}, singleton, {
        AUDIO_EXTS,
        VIDEO_EXTS,
        IMAGE_EXTS,
        MOGRT_EXTS,
        SEQUENCE_EXTS,
        AEP_EXTS,
        FFX_EXTS,
        detectHost,
        createHostContext
    });
});
