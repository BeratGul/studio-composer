"use strict";

// Classic CEP scripts register factories here. app.js creates one instance per panel.
window.SCPanelFactories = Object.create(null);
window.SCPanelFactories.environment = function createEnvironment() {
    const hasNode = typeof window.require === "function";
    const fs = hasNode ? window.require("fs") : null;
    const path = hasNode ? window.require("path") : null;
    const os = hasNode ? window.require("os") : null;
    const childProcess = hasNode ? window.require("child_process") : null;
    const zlib = hasNode ? window.require("zlib") : null;
    const cryptoNode = hasNode ? window.require("crypto") : null;

    const HOST_CTX = window.SCHostContext;
    if (!HOST_CTX) throw new Error("Load hostContext.js before creating the Studio Composer panel.");
    if (typeof document !== "undefined" && document.body) {
        document.body.dataset.host = HOST_CTX.hostId;
    }
    const ALL_SUPPORTED_FILE_EXTS = HOST_CTX.getSupportedFileExtensions();

    // Ignore internal preview cache directories when scanning user media folders
    const IGNORED_PREVIEW_DIRS = new Set([
        "_studio composer previews"
    ]);

    const APP_DATA_DIR = hasNode
        ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "StudioComposer")
        : null;
    const LOCAL_PREVIEWS_DIR = APP_DATA_DIR ? path.join(APP_DATA_DIR, "Previews") : null;
    const MOGRT_THUMBS_DIR = LOCAL_PREVIEWS_DIR ? path.join(LOCAL_PREVIEWS_DIR, "MogrtThumbs") : null;
    const VIDEO_THUMBS_DIR = LOCAL_PREVIEWS_DIR ? path.join(LOCAL_PREVIEWS_DIR, "VideoThumbs") : null;
    const RENDERED_AUDIO_DIR = LOCAL_PREVIEWS_DIR ? path.join(LOCAL_PREVIEWS_DIR, "Rendered") : null;
    const SAVED_ELEMENTS_DIR = APP_DATA_DIR ? path.join(APP_DATA_DIR, "SavedElements") : null;
    const EXT_ROOT_DIR = hasNode
        ? path.dirname(path.dirname(decodeURIComponent(window.location.pathname).replace(/^\/([A-Za-z]:)/, "$1")))
        : null;
    const THUMB_GEN_EXE = EXT_ROOT_DIR ? path.join(EXT_ROOT_DIR, "support_files", "SC_ThumbGen.exe") : null;
    const CONFIG_PATH = APP_DATA_DIR ? path.join(APP_DATA_DIR, "library-config-v2.json") : null;
    const DUAL_TIER_PATHS = (window.SCAssetStorageManager && typeof window.SCAssetStorageManager.getDualTierPaths === "function")
        ? window.SCAssetStorageManager.getDualTierPaths()
        : null;
    const ESSENTIAL_SOUNDS_DIR = (DUAL_TIER_PATHS && DUAL_TIER_PATHS.essentialSoundsDir)
        ? DUAL_TIER_PATHS.essentialSoundsDir
        : (APP_DATA_DIR ? path.join(APP_DATA_DIR, "Essential Sound Effects") : null);
    const ASSET_PACK_DIR = (DUAL_TIER_PATHS && DUAL_TIER_PATHS.assetPackDir)
        ? DUAL_TIER_PATHS.assetPackDir
        : (APP_DATA_DIR ? path.join(APP_DATA_DIR, "AssetPack") : null);
    const ASSET_PACK_PREVIEWS_DIR = (DUAL_TIER_PATHS && DUAL_TIER_PATHS.assetPackPreviewsDir)
        ? DUAL_TIER_PATHS.assetPackPreviewsDir
        : (ASSET_PACK_DIR ? path.join(ASSET_PACK_DIR, "Previews") : null);
    const ASSET_PACK_TREE_PATH = (DUAL_TIER_PATHS && DUAL_TIER_PATHS.assetPackTreeJsonPath)
        ? DUAL_TIER_PATHS.assetPackTreeJsonPath
        : (APP_DATA_DIR ? path.join(APP_DATA_DIR, "asset-pack-tree.json") : null);
    const ASSET_PACK_LIBRARY_DIR = (DUAL_TIER_PATHS && DUAL_TIER_PATHS.assetPackLibraryDir)
        ? DUAL_TIER_PATHS.assetPackLibraryDir
        : (ASSET_PACK_DIR ? path.join(ASSET_PACK_DIR, "Library") : null);
    const ASSET_PACK_MANIFEST_PATH = ASSET_PACK_LIBRARY_DIR ? path.join(ASSET_PACK_LIBRARY_DIR, "manifest.json") : null;
    const ASSET_PACK_MEDIA_DIR = ASSET_PACK_LIBRARY_DIR ? path.join(ASSET_PACK_LIBRARY_DIR, "media") : null;
    const AE_EXTRACTED_DIR = LOCAL_PREVIEWS_DIR ? path.join(LOCAL_PREVIEWS_DIR, "AeExtracted") : null;
    const PPRO_CMD_EXE = EXT_ROOT_DIR ? path.join(EXT_ROOT_DIR, "support_files", "SC_PProCmd.exe") : null;
    const EXPORT_MOGRT_EXE = EXT_ROOT_DIR ? path.join(EXT_ROOT_DIR, "support_files", "SC_ExportMogrt.exe") : null;

    const NAME_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
    const PATCHED_MOGRT_CACHE_DIR = LOCAL_PREVIEWS_DIR
        ? path.join(LOCAL_PREVIEWS_DIR, "PatchedMogrts")
        : null;

    const LOCAL_WAVEFORM_CACHE_PATH = LOCAL_PREVIEWS_DIR
        ? path.join(LOCAL_PREVIEWS_DIR, "waveform-svg-cache-v2.json")
        : null;
    const LEGACY_WAVEFORM_CACHE_PATH = APP_DATA_DIR
        ? path.join(APP_DATA_DIR, "waveform-svg-cache-v2.json")
        : null;

    function safeParseHostJson(raw) {
        if (typeof raw !== "string") return null;
        try {
            return JSON.parse(raw);
        } catch (e) {
            return null;
        }
    }

    const escapeForExtendScript = (val, quote) => window.SCCepBridge.escapeForExtendScript(val, quote);
    const evalHostScript = (scriptStr, timeoutMs = 8000) => window.SCCepBridge.evalHostScript(scriptStr, timeoutMs);

    return {
        hasNode, fs, path, os, childProcess, zlib, cryptoNode, HOST_CTX, ALL_SUPPORTED_FILE_EXTS,
        IGNORED_PREVIEW_DIRS, APP_DATA_DIR, LOCAL_PREVIEWS_DIR, MOGRT_THUMBS_DIR, VIDEO_THUMBS_DIR,
        RENDERED_AUDIO_DIR, SAVED_ELEMENTS_DIR, EXT_ROOT_DIR, THUMB_GEN_EXE, CONFIG_PATH,
        DUAL_TIER_PATHS, ESSENTIAL_SOUNDS_DIR, ASSET_PACK_DIR, ASSET_PACK_PREVIEWS_DIR,
        ASSET_PACK_TREE_PATH, ASSET_PACK_LIBRARY_DIR, ASSET_PACK_MANIFEST_PATH,
        ASSET_PACK_MEDIA_DIR, AE_EXTRACTED_DIR, PPRO_CMD_EXE, EXPORT_MOGRT_EXE, NAME_COLLATOR,
        PATCHED_MOGRT_CACHE_DIR, LOCAL_WAVEFORM_CACHE_PATH, LEGACY_WAVEFORM_CACHE_PATH,
        escapeForExtendScript, evalHostScript, safeParseHostJson
    };
};
