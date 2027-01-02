"use strict";
window.SCPanelFactories.focus = function createFocus(panel) {
    const { state } = panel.model;
    const { dom } = panel;
    const { decodedBufferCache } = panel.waveforms;
    const { disposeReversePreviews } = panel.audioRender;
    const { stopAudioPreview } = panel.playback;
    const { syncSequenceFps } = panel.marks;
    const { stopVideoPreviewAudio, scheduleVisibleVideoMount, releaseCardResources, stopVisualPreviews } = panel.media;

    const { bindCepEvent } = panel.events;

    // ================= AUTO-STOP PREVIEW WHEN PANEL LOSES FOCUS =================
    let isPanelFocused = typeof document.hasFocus === "function" ? document.hasFocus() : true;

    function isPanelActive() {
        const hasDocFocus = typeof document.hasFocus === "function" ? document.hasFocus() : isPanelFocused;
        return isPanelFocused && hasDocFocus && !document.hidden;
    }

    function shouldAllowVideoAutoPlay() {
        if (document.hidden) return false;
        return state.stopPreviewOnBlur ? isPanelActive() : true;
    }

    function stopAllPreviews() {
        stopAudioPreview();
        stopVisualPreviews();
        if (panel.playback.audioCtx && panel.playback.audioCtx.state === "running") {
            panel.playback.audioCtx.suspend().catch(() => {});
        }
        if (!state.selectedAsset || state.selectedAsset.type !== "audio") {
            decodedBufferCache.clear();
        }
    }

    function handlePanelFocusLost() {
        isPanelFocused = false;
        if (state.stopPreviewOnBlur) {
            stopAllPreviews();
        } else if (document.hidden) {
            stopVisualPreviews();
        }
    }

    function resumeAllVideoPreviews() {
        if (!shouldAllowVideoAutoPlay()) return;
        if (dom.viewBrowse && dom.viewBrowse.classList.contains("hidden")) return;
        if (panel.media.webglPreviewEngine) {
            panel.media.webglPreviewEngine.setPaused(false);
        }
        scheduleVisibleVideoMount(25);
    }

    function setupFocusLossAutoStop() {
        window.addEventListener("blur", () => {
            handlePanelFocusLost();
        });

        let lastFocusFpsSyncAt = 0;
        window.addEventListener("focus", () => {
            isPanelFocused = true;
            resumeAllVideoPreviews();
            if (Date.now() - lastFocusFpsSyncAt >= 10000) {
                lastFocusFpsSyncAt = Date.now();
                syncSequenceFps();
            }
        });

        window.addEventListener("mousedown", () => {
            const wasPaused = panel.media.webglPreviewEngine && typeof panel.media.webglPreviewEngine.getStats === "function" && panel.media.webglPreviewEngine.getStats().paused;
            if (!isPanelFocused || wasPaused) {
                isPanelFocused = true;
                resumeAllVideoPreviews();
                requestAnimationFrame(() => {
                    if (isPanelActive()) resumeAllVideoPreviews();
                });
            }
        }, { capture: true });

        document.addEventListener("visibilitychange", () => {
            if (document.hidden) {
                handlePanelFocusLost();
            } else {
                isPanelFocused = typeof document.hasFocus === "function" ? document.hasFocus() : true;
                resumeAllVideoPreviews();
            }
        });

        bindCepEvent("com.adobe.csxs.events.WindowVisibilityChanged", (evt) => {
            const visible = evt && (evt.data === true || evt.data === "true");
            if (visible) {
                isPanelFocused = typeof document.hasFocus === "function" ? document.hasFocus() : true;
                resumeAllVideoPreviews();
            } else {
                isPanelFocused = false;
                if (state.stopPreviewOnBlur) {
                    stopAllPreviews();
                } else {
                    stopVisualPreviews();
                }
            }
        });

        window.addEventListener("beforeunload", () => {
            panel.events.dispose();
            stopAudioPreview();
            stopVideoPreviewAudio();
            panel.drag.clearPendingTimelineProxyDrag();
            panel.waveformCache.disposeWaveformCache();
            releaseCardResources(dom.assetGrid);
            disposeReversePreviews();
            panel.waveforms.disposeDecodes();
            panel.media.disposeVideoEngine();
            state.allAssets = [];
            state.filteredAssets = [];
            if (state.assetsByPath) state.assetsByPath.clear();
            if (state.assetsByNormPath) state.assetsByNormPath.clear();
            if (state.folderTreeMap) state.folderTreeMap.clear();
        });
    }

    return {
        isPanelActive, shouldAllowVideoAutoPlay, stopAllPreviews,
        handlePanelFocusLost, resumeAllVideoPreviews, setupFocusLossAutoStop
    };
};
