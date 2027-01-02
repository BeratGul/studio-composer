/* Studio Composer - String Sanitizer ("Branding" Cleanup Utility) */
(function (root, factory) {
    var api = factory();
    if (root) root.SCStringSanitizer = api;
    if (typeof module === "object" && module.exports) {
        module.exports = api;
    }
})(typeof window !== "undefined" ? window : globalThis, function () {
    "use strict";

    // Strict vendor suffix & branding removal regex
    const VENDOR_BRANDING_REGEX = /\s*(?:from\s+Mister\s+Horse(?:\s+V\s*\d+)?|by\s+Mister\s+Horse|-?\s*Mister\s+Horse|\(Mister\s+Horse\)|by\s+Mr\.?\s*Horse|-?\s*Mr\.?\s*Horse|\(Mr\.?\s*Horse\))/gi;
    const MH_PREVIEW_EXT_REGEX = /\.mhpreview\.webm$/i;
    const KNOWN_MEDIA_EXT_REGEX = /(\.(?:wav|mp3|aif|aiff|m4a|aac|flac|ogg|wma|mp4|mov|mkv|avi|m4v|mpg|mpeg|wmv|webm|mxf|png|jpg|jpeg|gif|webp|bmp|tif|tiff|psd|ai|eps|svg|tga|exr|hdr|mogrt|prproj|aep|aet|ffx|aegraphic|json|txt|srt|vtt))$/i;

    function stripVendorSuffix(text) {
        let matched = false;
        const stripped = text.replace(VENDOR_BRANDING_REGEX, () => {
            matched = true;
            return "";
        }).replace(/\s{2,}/g, " ");
        return (matched ? stripped.replace(/[\s\-_]+$/, "") : stripped).trim();
    }

    /**
     * Strips vendor branding suffixes from UI display titles, folder names, and metadata labels.
     * Preserves known file extensions when preserveExt !== false.
     * @param {string} rawLabel
     * @param {boolean} [preserveExt=true]
     * @returns {string}
     */
    function sanitizeDisplayName(rawLabel, preserveExt) {
        if (typeof rawLabel !== "string" || !rawLabel) return "";
        const keepExt = preserveExt !== false;
        if (keepExt && !MH_PREVIEW_EXT_REGEX.test(rawLabel)) {
            const extMatch = rawLabel.match(KNOWN_MEDIA_EXT_REGEX);
            if (extMatch) {
                const ext = extMatch[1];
                const stem = rawLabel.slice(0, rawLabel.length - ext.length);
                const cleanedStem = stripVendorSuffix(stem);
                return (cleanedStem || stem.trim()) + ext;
            }
        }
        const cleaned = stripVendorSuffix(rawLabel.replace(MH_PREVIEW_EXT_REGEX, ".webm"));
        return cleaned || rawLabel.trim();
    }

    /**
     * Sanitizes a folder or category title.
     * @param {string} rawFolderName
     * @returns {string}
     */
    function sanitizeFolderName(rawFolderName) {
        if (typeof rawFolderName !== "string" || !rawFolderName) return "";
        const cleaned = rawFolderName
            .replace(/\s+from\s+Mister\s+Horse(\s+V\s*\d+)?/gi, "$1")
            .replace(VENDOR_BRANDING_REGEX, "")
            .replace(/\s{2,}/g, " ")
            .replace(/[\s\-_]+$/, "")
            .trim();
        return cleaned || rawFolderName.trim();
    }

    /**
     * Recursively sanitizes an Asset Pack or property-tree JSON node structure in memory.
     * @param {any} node
     * @returns {any}
     */
    function sanitizeTreeNodesInPlace(node) {
        if (!node) return node;
        if (Array.isArray(node)) {
            for (let i = 0; i < node.length; i++) {
                sanitizeTreeNodesInPlace(node[i]);
            }
            return node;
        }
        if (typeof node === "object") {
            if (typeof node.name === "string") {
                node.name = Array.isArray(node.children) ? sanitizeFolderName(node.name) : sanitizeDisplayName(node.name);
            }
            if (typeof node.text === "string") {
                node.text = sanitizeDisplayName(node.text);
            }
            if (typeof node.selectedLayerName === "string") {
                node.selectedLayerName = sanitizeDisplayName(node.selectedLayerName);
            }
            if (node.item && typeof node.item === "object") {
                if (typeof node.item.videoPreview === "string") {
                    node.item.videoPreview = node.item.videoPreview.replace(MH_PREVIEW_EXT_REGEX, ".webm");
                }
            }
            if (Array.isArray(node.children)) {
                sanitizeTreeNodesInPlace(node.children);
            }
            if (Array.isArray(node.userPresets)) {
                sanitizeTreeNodesInPlace(node.userPresets);
            }
        }
        return node;
    }

    return {
        sanitizeDisplayName,
        sanitizeFolderName,
        sanitizeTreeNodesInPlace
    };
});
