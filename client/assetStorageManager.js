/* Studio Composer - Dual-Tier Asset Storage Manager & SFX Consolidation */
(function (root, factory) {
    var api = factory();
    if (root) root.SCAssetStorageManager = api;
    if (typeof module === "object" && module.exports) {
        module.exports = api;
    }
})(typeof window !== "undefined" ? window : globalThis, function () {
    "use strict";

    const hasNode = (typeof window !== "undefined" && typeof window.require === "function") ||
        (typeof process === "object" && process && process.versions && process.versions.node && typeof require === "function");
    const nodeRequire = (typeof window !== "undefined" && typeof window.require === "function")
        ? window.require
        : (typeof require === "function" ? require : null);
    const fs = hasNode && nodeRequire ? nodeRequire("fs") : null;
    const path = hasNode && nodeRequire ? nodeRequire("path") : null;
    const os = hasNode && nodeRequire ? nodeRequire("os") : null;

    /**
     * Resolves the extension bundle root directory (<ExtensionRoot>).
     */
    function getExtensionRootDir() {
        if (!hasNode) return "";
        try {
            if (typeof window !== "undefined" && window.location && window.location.pathname) {
                const decoded = decodeURIComponent(window.location.pathname).replace(/^\/([A-Za-z]:)/, "$1");
                return path.dirname(path.dirname(decoded));
            }
        } catch (e) {}
        return typeof __dirname === "string" && path ? path.dirname(__dirname) : "";
    }

    /**
     * Resolves the persistent OS USER_DATA base directory via CEP SystemPath.USER_DATA
     * (or APPDATA fallback) without any arbitrary drive scans.
     */
    function getUserDataBaseDir() {
        if (!hasNode) return "";
        try {
            if (typeof window !== "undefined" && window.__adobe_cep__ && typeof window.__adobe_cep__.getSystemPath === "function") {
                const sysUserData = window.__adobe_cep__.getSystemPath("userData");
                if (sysUserData) {
                    return path.normalize(sysUserData.replace(/^file:\/\/\/?/i, ""));
                }
            }
        } catch (e) {}
        return process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
    }

    /**
     * One-time safe migration from legacy StarterPack naming to AssetPack on disk.
     * Creates a silent Windows NTFS directory junction (StarterPack -> AssetPack) so existing
     * Premiere Pro / After Effects projects referencing StarterPack\Library\media stay online.
     */
    function migrateLegacyStarterPackOnDisk(localStudioComposerDir) {
        if (!hasNode || !fs || !path || !localStudioComposerDir) return { migratedDir: false, migratedTree: false, hasJunction: false };
        const assetPackDir = path.join(localStudioComposerDir, "AssetPack");
        const legacyDir = path.join(localStudioComposerDir, "StarterPack");
        const assetPackTree = path.join(localStudioComposerDir, "asset-pack-tree.json");
        const legacyTree = path.join(localStudioComposerDir, "starter-pack-tree.json");
        let migratedDir = false;
        let migratedTree = false;
        let hasJunction = false;

        try {
            let assetExists = false;
            try { assetExists = fs.existsSync(assetPackDir); } catch (_) {}
            let legacyStat = null;
            try { legacyStat = fs.lstatSync(legacyDir); } catch (_) {}

            if (!assetExists && legacyStat && legacyStat.isDirectory() && !legacyStat.isSymbolicLink()) {
                try {
                    fs.renameSync(legacyDir, assetPackDir);
                    assetExists = true;
                    legacyStat = null;
                    migratedDir = true;
                } catch (_) {}
            }
            if (assetExists && !legacyStat) {
                try {
                    fs.symlinkSync(assetPackDir, legacyDir, "junction");
                    hasJunction = true;
                } catch (_) {}
            } else if (legacyStat && legacyStat.isSymbolicLink()) {
                hasJunction = true;
            }
        } catch (_) {}

        try {
            if (!fs.existsSync(assetPackTree) && fs.existsSync(legacyTree)) {
                const raw = fs.readFileSync(legacyTree, "utf8");
                const updated = raw.replace(/StarterPack\/Previews\//g, "AssetPack/Previews/").replace(/StarterPack\\\\Previews\\\\/g, "AssetPack\\\\Previews\\\\");
                const tmpTree = `${assetPackTree}.${typeof process !== "undefined" ? process.pid : 0}.tmp`;
                fs.writeFileSync(tmpTree, updated, "utf8");
                fs.renameSync(tmpTree, assetPackTree);
                try { fs.unlinkSync(legacyTree); } catch (_) {}
                migratedTree = true;
            }
        } catch (_) {}

        return { migratedDir, migratedTree, hasJunction };
    }

    /**
     * Resolves the Asset Storage paths:
     * 1. Pre-packaged Asset Pack & SFX: %LOCALAPPDATA%/StudioComposer/
     * 2. Persistent AppData cache & User Library folders
     */
    function getDualTierPaths() {
        if (!hasNode) return null;
        const extRoot = getExtensionRootDir();
        const userDataBase = getUserDataBaseDir();
        const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");

        const localStudioComposerDir = path.join(localAppData, "StudioComposer");
        migrateLegacyStarterPackOnDisk(localStudioComposerDir);

        const canonicalAssetPackDir = path.join(localStudioComposerDir, "AssetPack");
        const legacyStarterPackDir = path.join(localStudioComposerDir, "StarterPack");
        const assetPackDir = fs.existsSync(canonicalAssetPackDir)
            ? canonicalAssetPackDir
            : (fs.existsSync(legacyStarterPackDir) ? legacyStarterPackDir : canonicalAssetPackDir);
        const assetPackPreviewsDir = path.join(assetPackDir, "Previews");
        const assetPackLibraryDir = path.join(assetPackDir, "Library");

        const canonicalTreeJson = path.join(localStudioComposerDir, "asset-pack-tree.json");
        const legacyTreeJson = path.join(localStudioComposerDir, "starter-pack-tree.json");
        const assetPackTreeJsonPath = fs.existsSync(canonicalTreeJson)
            ? canonicalTreeJson
            : (fs.existsSync(legacyTreeJson) ? legacyTreeJson : canonicalTreeJson);

        // The optional pack installs its audio beside the visual library.
        const essentialSoundsDir = path.join(localStudioComposerDir, "Essential Sound Effects");

        const userStudioComposerDir = path.join(userDataBase, "StudioComposer");
        const userMyLibraryDir = path.join(userStudioComposerDir, "MyLibrary");

        return {
            extRoot,
            userDataBase,
            localStudioComposerDir,
            assetPackDir,
            assetPackPreviewsDir,
            assetPackLibraryDir,
            assetPackTreeJsonPath,
            legacyStarterPackDir,
            legacyStarterPackTreeJsonPath: legacyTreeJson,
            essentialSoundsDir,
            userStudioComposerDir,
            userMyLibraryDir
        };
    }

    /**
     * Compares two audio files to determine if they are byte-identical or which one is higher quality.
     * - Returns "same" only when byte contents match.
     * - Prefers `.wav` (uncompressed PCM) over `.mp3`, or larger file size (higher bitrate/sample rate) when extensions match.
     */
    function compareAudioQuality(fileA, fileB) {
        try {
            const statA = fs.statSync(fileA);
            const statB = fs.statSync(fileB);
            if (statA.size === statB.size) {
                if (Buffer.compare(fs.readFileSync(fileA), fs.readFileSync(fileB)) === 0) {
                    return "same";
                }
            }
            const extA = path.extname(fileA).toLowerCase();
            const extB = path.extname(fileB).toLowerCase();
            if (extA === ".wav" && extB !== ".wav") return "first";
            if (extB === ".wav" && extA !== ".wav") return "second";
            return statA.size >= statB.size ? "first" : "second";
        } catch (e) {
            return "first";
        }
    }

    return {
        migrateLegacyStarterPackOnDisk,
        getDualTierPaths,
        compareAudioQuality
    };
});
