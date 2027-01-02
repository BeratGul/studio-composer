"use strict";
window.SCPanelFactories.catalog = function createCatalog(panel) {
    const { path, HOST_CTX, NAME_COLLATOR } = panel.environment;
    const { state } = panel.model;

    function getMediaType(ext) {
        return HOST_CTX.getMediaTypeForHost(ext);
    }

    function applyDirectoryOrder(nodeKey, dirs, treeMap, categoryId) {
        const getName = (d) => {
            if (treeMap && categoryId) {
                const inf = treeMap.get(categoryId + "::" + d);
                if (inf && inf.name) return inf.name;
            }
            const nk = categoryId ? (categoryId + "::" + d) : "";
            if (nk && state.customNodeNames && state.customNodeNames[nk]) {
                return state.customNodeNames[nk];
            }
            return path ? path.basename(d) : String(d);
        };
        dirs.sort((a, b) => NAME_COLLATOR.compare(getName(a), getName(b)));
        const custom = state.customSubdirOrder && state.customSubdirOrder[nodeKey];
        if (Array.isArray(custom) && custom.length > 0) {
            const rankMap = new Map();
            custom.forEach((p, idx) => rankMap.set(p.toLowerCase(), idx));
            dirs.sort((a, b) => {
                const rA = rankMap.has(a.toLowerCase()) ? rankMap.get(a.toLowerCase()) : 999999;
                const rB = rankMap.has(b.toLowerCase()) ? rankMap.get(b.toLowerCase()) : 999999;
                if (rA !== rB) return rA - rB;
                return NAME_COLLATOR.compare(getName(a), getName(b));
            });
        }
    }

    function normWatchPath(p) {
        if (!p) return "";
        if (window.SCWatcher && typeof window.SCWatcher.normalizeDirPath === "function") {
            return window.SCWatcher.normalizeDirPath(p, path);
        }
        return String(p).replace(/^\\\\\?\\/, "").replace(/[\\/]+$/, "").toLowerCase();
    }

    function getAssetTreeFileKey(asset, explicitCatId, explicitTreeFileKey) {
        if (explicitTreeFileKey) return explicitTreeFileKey;
        if (!asset) return null;
        if (asset.fileKey) return asset.fileKey;
        const targetCatId = explicitCatId || asset.categoryId || state.activeCategoryForAdd || "cat_mylibrary";
        const parentFolderKey = asset.isDirectCategoryFile
            ? null
            : (asset.folderPath ? (targetCatId + "::" + asset.folderPath) : null);
        return parentFolderKey
            ? (parentFolderKey + "::file::" + asset.path)
            : (targetCatId + "::file::" + asset.path);
    }

    return { getMediaType, applyDirectoryOrder, normWatchPath, getAssetTreeFileKey };
};
