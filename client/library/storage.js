"use strict";
window.SCPanelFactories.storage = function createStorage(panel) {
    const {
        hasNode, fs, path, MOGRT_THUMBS_DIR, VIDEO_THUMBS_DIR, AE_EXTRACTED_DIR,
        PATCHED_MOGRT_CACHE_DIR, LOCAL_WAVEFORM_CACHE_PATH
    } = panel.environment;
    const { state } = panel.model;
    const { showToast } = panel.ui;
    const { getMediaFolderCacheFilePath } = panel.waveformCache;
    const { collectRenderedAudioStats, deleteRecordedRender } = panel.audioRender;
    const { openConfirmModal } = panel.dialogs;

    function formatBytes(b) {
        if (b >= 1073741824) return `${(b / 1073741824).toFixed(1)} GB`;
        if (b >= 1048576) return `${(b / 1048576).toFixed(1)} MB`;
        return `${Math.ceil(b / 1024)} KB`;
    }

    async function measurePaths(targets) {
        const stack = targets.filter(Boolean);
        let bytes = 0, count = 0;
        while (stack.length) {
            const p = stack.pop();
            try {
                const st = await fs.promises.stat(p);
                if (st.isDirectory()) {
                    for (const name of await fs.promises.readdir(p)) stack.push(path.join(p, name));
                } else {
                    bytes += st.size;
                    count++;
                }
            } catch (_) {}
        }
        return { bytes, count };
    }

    let storageStatsGen = 0;
    async function updateStorageStats() {
        const totalEl = document.getElementById("storageTotalInfo");
        if (!hasNode || !totalEl) return;
        const gen = ++storageStatsGen;
        const previewPaths = [LOCAL_WAVEFORM_CACHE_PATH, VIDEO_THUMBS_DIR, MOGRT_THUMBS_DIR];
        if (state.previewSaveLocation === "media_folder") {
            for (const root of panel.watcher.collectBrowseFolderRoots()) previewPaths.push(getMediaFolderCacheFilePath(root));
        }
        const show = async (infoId, work, clearBtnId, withCount) => {
            const { bytes, count } = await work;
            if (gen !== storageStatsGen) return 0;
            const infoEl = document.getElementById(infoId);
            const files = withCount ? `${count} file${count === 1 ? "" : "s"}, ` : "";
            if (infoEl) infoEl.textContent = count > 0 ? files + formatBytes(bytes) : "Empty";
            if (clearBtnId) {
                const btnEl = document.getElementById(clearBtnId);
                if (btnEl) btnEl.disabled = count === 0;
            }
            return bytes;
        };
        const sizes = await Promise.all([
            show("previewCacheInfo", measurePaths(previewPaths)),
            show("renderedAudioInfo", collectRenderedAudioStats(), "btnCleanRenderedAudio", true),
            show("patchedMogrtInfo", measurePaths([PATCHED_MOGRT_CACHE_DIR]), "btnClearPatchedMogrts", true),
            show("aeExtractedInfo", measurePaths([AE_EXTRACTED_DIR]))
        ]);
        if (gen === storageStatsGen) totalEl.textContent = formatBytes(sizes.reduce((a, b) => a + b, 0));
    }

    // Keep this name: cleanRenderedAudioFiles() calls it and verify.js stubs it
    function updateRenderedAudioInfo() {
        return updateStorageStats();
    }

    function clearPatchedMogrtCache() {
        if (!hasNode || !PATCHED_MOGRT_CACHE_DIR || panel.hostOps.isHostBusy()) return;
        let cleared = 0;
        try {
            for (const f of fs.readdirSync(PATCHED_MOGRT_CACHE_DIR)) {
                if (!f.endsWith(".mogrt")) continue;
                try { fs.unlinkSync(path.join(PATCHED_MOGRT_CACHE_DIR, f)); cleared++; } catch (_) {}
            }
        } catch (_) {}
        showToast(`Cleared ${cleared} resized MOGRT${cleared === 1 ? "" : "s"}`);
        updateStorageStats();
    }

    let isCleaningRenderedAudio = false;

    async function cleanRenderedAudioFiles() {
        if (!hasNode || isCleaningRenderedAudio) return;
        isCleaningRenderedAudio = true;
        try {
            const stats = await collectRenderedAudioStats();
            if (stats.count === 0) {
                showToast("No rendered audio files to clean");
                updateRenderedAudioInfo();
                return;
            }
            const mbStr = (stats.bytes / 1048576).toFixed(1);
            const confirmed = await openConfirmModal({
                title: "Clean Rendered Audio Files?",
                message: `Permanently delete ${stats.count} rendered WAV file(s) (${mbStr} MB) from local cache, media folders, and the active project folder? Pitched or reversed clips using them in open or closed projects will go offline.`,
                confirmText: "Delete Permanently",
                danger: true
            });
            if (!confirmed) return;

            let count = 0, bytes = 0;
            for (const item of stats.files) {
                try {
                    if (!deleteRecordedRender(item)) continue;
                    bytes += item.size;
                    count++;
                } catch (e) {}
            }
            const skipped = stats.count - count;
            showToast(`Cleaned ${count} rendered file(s) (${formatBytes(bytes)})` + (skipped ? `. Kept ${skipped} changed or unavailable file(s).` : ""));
            updateRenderedAudioInfo();
        } finally {
            isCleaningRenderedAudio = false;
        }
    }

    return { updateStorageStats, clearPatchedMogrtCache, cleanRenderedAudioFiles };
};
