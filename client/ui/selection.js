"use strict";
window.SCPanelFactories.selection = function createSelection(panel) {
    const { HOST_CTX, evalHostScript } = panel.environment;
    const { ICONS } = panel.icons;
    const { state } = panel.model;
    const { dom } = panel;
    const { syncCustomFormIcons } = panel.ui;
    const { ensureWaveformCacheLoaded, getWaveformCacheKey } = panel.waveformCache;
    const { getLoadingWaveformSvg, enqueueWaveformDecode } = panel.waveforms;
    const { stopAudioPreview } = panel.playback;
    const {
        updateDockDurationDisplay, setAudioPlayheadRatio, renderWaveformRangeAndMarker,
        readCachedAudioXmpMarker, applyCardMarkerToElement, normalizeSavedAudioInOut
    } = panel.marks;
    const { videoPreviewAudio, stopVideoPreviewAudio, getWebglPreviewEngine, mountCardVideo } = panel.media;
    const { shouldAllowVideoAutoPlay } = panel.focus;
    const { syncScrollbarState, closeAllVariantDropdowns } = panel.grid;
    const { renderFolderTree } = panel.tree;
    const { applyFiltersAndRenderGrid } = panel.filter;

    function syncGridCardSelectionClasses() {
        if (!dom.assetGrid) return;
        const cards = dom.assetGrid.querySelectorAll(".grid-view-item");
        for (let i = 0; i < cards.length; i++) {
            const c = cards[i];
            const np = c.dataset.normPath;
            const isSel = Boolean(
                (state.selectedGridNormPaths && state.selectedGridNormPaths.has(np)) ||
                (state.selectedAsset && state.selectedAsset.normPath === np)
            );
            c.classList.toggle("grid-view-item_selected", isSel);
            if (!isSel) {
                const v = c.querySelector("video");
                if (v) v.muted = true;
            }
        }
    }

    function clearPendingUnnestUndo() {
        if (!state.pendingUnnestUndo) return;
        state.pendingUnnestUndo = null;
        syncGridFooterActions();
    }

    function maybeClearPendingUnnestUndo(nextSig) {
        if (panel.hostOps.activity.timelineOp || !state.pendingUnnestUndo) return;
        if (!nextSig || String(nextSig) !== state.pendingUnnestUndo.postSig) {
            state.pendingUnnestUndo = null;
            syncGridFooterActions();
        }
    }

    function syncGridFooterActions() {
        const hasAsset = Boolean(state.selectedAsset);
        const tl = (!HOST_CTX.isAfterEffects && state.timelineSelInfo)
            ? state.timelineSelInfo
            : { hasSelection: false, hasNestedSeq: false, count: 0 };
        const showAdd = hasAsset;
        const showDuplicate = !HOST_CTX.isAfterEffects && Boolean(tl.hasNestedSeq);
        const showUnnest = !HOST_CTX.isAfterEffects && Boolean(tl.hasNestedSeq);
        const showUnnestUndo = !HOST_CTX.isAfterEffects && !showUnnest && Boolean(state.pendingUnnestUndo);

        if (dom.btnDockAdd) dom.btnDockAdd.classList.toggle("hidden", !showAdd);
        if (dom.btnDockDuplicate) dom.btnDockDuplicate.classList.toggle("hidden", !showDuplicate);
        if (dom.btnDockUnnest) {
            dom.btnDockUnnest.classList.toggle("hidden", !showUnnest && !showUnnestUndo);
            dom.btnDockUnnest.classList.toggle("is-undo-mode", showUnnestUndo);
            if (showUnnestUndo) {
                dom.btnDockUnnest.innerHTML = `<span class="icon button-inline-icon" aria-hidden="true">${ICONS.undo}</span><span>Undo</span>`;
            } else {
                dom.btnDockUnnest.textContent = "Un-nest";
            }
        }
        if (dom.gridFooterActions) {
            dom.gridFooterActions.classList.toggle("hidden", !showAdd && !showDuplicate && !showUnnest && !showUnnestUndo);
        }
        syncScrollbarState();
    }

    function applyTimelineSelectionInfo(tlSel) {
        if (HOST_CTX.isAfterEffects || !tlSel || typeof tlSel !== "object") {
            state.timelineSelInfo = { hasSelection: false, hasNestedSeq: false, count: 0 };
        } else {
            state.timelineSelInfo = {
                hasSelection: Boolean(tlSel.hasSelection),
                hasNestedSeq: Boolean(tlSel.hasNestedSeq),
                count: Number(tlSel.count) || 0
            };
            if (state.timelineSelInfo.hasNestedSeq && state.pendingUnnestUndo) {
                state.pendingUnnestUndo = null;
            }
        }
        syncGridFooterActions();
    }

    async function refreshTimelineSelectionSummary() {
        if (HOST_CTX.isAfterEffects || typeof window === "undefined" || !window.__adobe_cep__) {
            applyTimelineSelectionInfo(null);
            return state.timelineSelInfo;
        }
        try {
            const raw = await evalHostScript("scGetTimelineSelectionSummaryJson()");
            const parsed = raw ? JSON.parse(raw) : null;
            applyTimelineSelectionInfo(parsed);
        } catch (e) {}
        return state.timelineSelInfo;
    }

    function selectAssetCard(cardEl, asset, clickEvent) {
        const isDifferentAsset = !state.selectedAsset || state.selectedAsset.path !== asset.path;
        if (!state.selectedGridNormPaths) state.selectedGridNormPaths = new Set();

        if (clickEvent && (clickEvent.ctrlKey || clickEvent.metaKey)) {
            if (state.selectedGridNormPaths.has(asset.normPath) && state.selectedGridNormPaths.size > 1) {
                state.selectedGridNormPaths.delete(asset.normPath);
            } else {
                state.selectedGridNormPaths.add(asset.normPath);
            }
            state.gridSelectionAnchorNormPath = asset.normPath;
        } else if (clickEvent && clickEvent.shiftKey && state.gridSelectionAnchorNormPath) {
            const anchorIdx = state.filteredAssets.findIndex((a) => a.normPath === state.gridSelectionAnchorNormPath);
            const targetIdx = state.filteredAssets.findIndex((a) => a.normPath === asset.normPath);
            if (anchorIdx !== -1 && targetIdx !== -1) {
                const startIdx = Math.min(anchorIdx, targetIdx);
                const endIdx = Math.max(anchorIdx, targetIdx);
                state.selectedGridNormPaths.clear();
                for (let i = startIdx; i <= endIdx; i++) {
                    if (!panel.grid.isAssetFolded(state.filteredAssets[i])) {
                        state.selectedGridNormPaths.add(state.filteredAssets[i].normPath);
                    }
                }
            } else {
                state.selectedGridNormPaths = new Set([asset.normPath]);
                state.gridSelectionAnchorNormPath = asset.normPath;
            }
        } else {
            state.selectedGridNormPaths = new Set([asset.normPath]);
            state.gridSelectionAnchorNormPath = asset.normPath;
        }

        state.selectedAsset = asset;
        syncGridCardSelectionClasses();

        if (isDifferentAsset) {
            panel.marks.resetHandleDrags();
            if (dom.dockMarkerHead) dom.dockMarkerHead.classList.remove("is-dragging");
            if (dom.dockInHandle) dom.dockInHandle.classList.remove("is-dragging");
            if (dom.dockOutHandle) dom.dockOutHandle.classList.remove("is-dragging");
            if (dom.playerCurrentTime) {
                dom.playerCurrentTime.classList.remove("is-marker-time");
                dom.playerCurrentTime.classList.remove("is-range-time");
            }
            if (dom.playerTimeModeIcon) {
                dom.playerTimeModeIcon.removeAttribute("data-mode");
            }
            state.audioPitch = 0;
            state.audioReverse = false;
            state.audioPlayheadRatio = 0;
            panel.waveforms.deferXmpMarker(null);
            let savedMarker = null;
            let savedInOut = { in: null, out: null };
            if (asset.type === "audio") {
                const cachedEntry = panel.waveformCache.getEntry(getWaveformCacheKey(asset));
                const cachedDur = (cachedEntry && cachedEntry.duration) ? cachedEntry.duration : 0;
                const xmpInfo = readCachedAudioXmpMarker(asset, cachedDur);
                if (xmpInfo && typeof xmpInfo.ratio === "number" && isFinite(xmpInfo.ratio)) {
                    savedMarker = Math.max(0, Math.min(1, xmpInfo.ratio));
                } else {
                    if (xmpInfo && typeof xmpInfo.seconds === "number" && xmpInfo.seconds >= 0) {
                        panel.waveforms.deferXmpMarker({ path: asset.path, seconds: xmpInfo.seconds });
                    }
                    if (state.audioMarkersMap && typeof state.audioMarkersMap[asset.normPath] === "number") {
                        savedMarker = Math.max(0, Math.min(1, state.audioMarkersMap[asset.normPath]));
                    }
                }
                savedInOut = normalizeSavedAudioInOut(state.audioInOutMap && state.audioInOutMap[asset.normPath]);
                if (savedMarker !== null && cardEl) {
                    applyCardMarkerToElement(cardEl, savedMarker);
                }
            }
            state.audioMarkerRatio = savedMarker;
            state.audioInRatio = savedInOut.in;
            state.audioOutRatio = savedInOut.out;
            if (asset.type === "audio" && savedInOut.in !== null) {
                state.audioPlayheadRatio = savedInOut.in;
            }
            state.cachedModifiedAudioPath = asset.path;
            dom.pitchSlider.value = "0";
            dom.pitchValueLabel.textContent = "0";
            dom.chkReverseAudio.checked = false;
            dom.dockWaveformSvgWrap.classList.remove("reversed");
            syncCustomFormIcons();
            renderWaveformRangeAndMarker();
        }

        syncGridFooterActions();

        if (dom.dockAddSoundWrap) {
            if (asset && asset.containsAudio && asset.type !== "audio") {
                dom.dockAddSoundWrap.classList.remove("hidden");
                if (dom.chkAddSound) dom.chkAddSound.checked = state.addSound;
                syncCustomFormIcons();
            } else {
                dom.dockAddSoundWrap.classList.add("hidden");
            }
        }

        if (asset.type === "audio") {
            ensureWaveformCacheLoaded();
            stopVideoPreviewAudio();
            if (dom.animatedFontControlsSection) dom.animatedFontControlsSection.classList.add("hidden");
            dom.bottomInspector.classList.remove("hidden");
            dom.waveformPlayerSection.classList.remove("hidden");
            dom.dockSelectedName.textContent = ""; // Matches Animation Composer Screenshot 1
            const key = getWaveformCacheKey(asset);
            if (panel.waveformCache.getEntry(key)) {
                dom.dockWaveformSvgWrap.innerHTML = panel.waveformCache.getEntry(key).svg;
                updateDockDurationDisplay();
            } else {
                dom.dockWaveformSvgWrap.innerHTML = getLoadingWaveformSvg();
                enqueueWaveformDecode(asset, cardEl);
            }
            dom.dockWaveformSvgWrap.classList.toggle("reversed", state.audioReverse);
            renderWaveformRangeAndMarker();
            setAudioPlayheadRatio(state.audioPlayheadRatio || 0, false);
        } else {
            stopAudioPreview();
            dom.waveformPlayerSection.classList.add("hidden");
            const isAnimatedFont = asset.type === "font" || Number(asset.assetPackItemType) === 403 || Number(asset.assetPackItemType) === 11;
            if (isAnimatedFont && dom.animatedFontControlsSection) {
                dom.bottomInspector.classList.remove("hidden");
                dom.animatedFontControlsSection.classList.remove("hidden");
                if (dom.animatedFontTextInput) {
                    dom.animatedFontTextInput.value = state.animatedFontText || "";
                }
            } else {
                if (dom.animatedFontControlsSection) dom.animatedFontControlsSection.classList.add("hidden");
                dom.bottomInspector.classList.add("hidden");
            }
            dom.dockSelectedName.textContent = "";
            if (cardEl && cardEl.dataset.webglPath && !cardEl.dataset.webglFallback) {
                const glEng = getWebglPreviewEngine();
                if (glEng) {
                    glEng.registerSlot(cardEl, cardEl.dataset.webglPath);
                }
                const wantSound = Boolean(asset.containsAudio && state.addSound && shouldAllowVideoAutoPlay());
                if (wantSound && cardEl.dataset.videoSrc) {
                    if (videoPreviewAudio.getAttribute("src") !== cardEl.dataset.videoSrc || isDifferentAsset) {
                        videoPreviewAudio.src = cardEl.dataset.videoSrc;
                        try { videoPreviewAudio.currentTime = 0; } catch (e) {}
                    }
                    videoPreviewAudio.muted = false;
                    videoPreviewAudio.volume = 1.0;
                    videoPreviewAudio.play().catch(() => {});
                    if (panel.media.webglPreviewEngine) {
                        if (isDifferentAsset) panel.media.webglPreviewEngine.restartSlot(cardEl);
                        panel.media.webglPreviewEngine.setClock(cardEl, () => (!videoPreviewAudio.paused && videoPreviewAudio.readyState >= 2) ? videoPreviewAudio.currentTime * 1000 : null);
                    }
                } else {
                    stopVideoPreviewAudio();
                    if (panel.media.webglPreviewEngine) {
                        panel.media.webglPreviewEngine.setClock(null, null);
                        if (isDifferentAsset && shouldAllowVideoAutoPlay()) {
                            panel.media.webglPreviewEngine.restartSlot(cardEl);
                        }
                    }
                }
            } else if (cardEl && cardEl.dataset.videoSrc) {
                stopVideoPreviewAudio();
                const vid = shouldAllowVideoAutoPlay() ? mountCardVideo(cardEl, true) : null;
                if (vid) {
                    const wantSound = Boolean(asset.containsAudio && state.addSound);
                    vid.muted = !wantSound;
                    vid.volume = wantSound ? 1.0 : 0;
                    if (isDifferentAsset || vid.paused) {
                        try { vid.currentTime = 0; } catch (e) {}
                    }
                    vid.play().catch(() => {});
                }
            } else {
                stopVideoPreviewAudio();
                if (cardEl && isDifferentAsset && shouldAllowVideoAutoPlay()) {
                    const previewImg = cardEl.querySelector(".grid-view-item-preview__image");
                    const imgSrc = previewImg ? previewImg.getAttribute("src") : "";
                    if (imgSrc && /\.gif(\?|$)/i.test(imgSrc)) {
                        previewImg.setAttribute("src", imgSrc.split("?")[0] + "?r=" + Date.now());
                    }
                }
            }
        }
        syncScrollbarState();
    }

    function deselectAssetCard() {
        closeAllVariantDropdowns(null);
        stopAudioPreview();
        stopVideoPreviewAudio();
        panel.marks.resetHandleDrags();
        if (dom.dockMarkerHead) dom.dockMarkerHead.classList.remove("is-dragging");
        if (dom.dockInHandle) dom.dockInHandle.classList.remove("is-dragging");
        if (dom.dockOutHandle) dom.dockOutHandle.classList.remove("is-dragging");
        if (dom.playerCurrentTime) {
            dom.playerCurrentTime.classList.remove("is-marker-time");
            dom.playerCurrentTime.classList.remove("is-range-time");
        }
        if (dom.playerTimeModeIcon) {
            dom.playerTimeModeIcon.removeAttribute("data-mode");
        }
        state.selectedAsset = null;
        state.selectedTreeFileKey = null;
        state.cachedModifiedAudioPath = null;
        state.audioPlayheadRatio = 0;
        state.audioMarkerRatio = null;
        state.audioInRatio = null;
        state.audioOutRatio = null;
        renderWaveformRangeAndMarker();
        if (state.selectedGridNormPaths) state.selectedGridNormPaths.clear();
        state.gridSelectionAnchorNormPath = null;

        dom.assetGrid.querySelectorAll(".grid-view-item.grid-view-item_selected").forEach((prevCard) => {
            prevCard.classList.remove("grid-view-item_selected");
            const prevVid = prevCard.querySelector("video");
            if (prevVid) prevVid.muted = true;
        });

        const prevTreeFile = dom.folderTree.querySelector(".tree-file-row.tree-view-item_selected");
        if (prevTreeFile) prevTreeFile.classList.remove("tree-view-item_selected");

        if (dom.dockAddSoundWrap) dom.dockAddSoundWrap.classList.add("hidden");
        if (dom.animatedFontControlsSection) dom.animatedFontControlsSection.classList.add("hidden");
        dom.bottomInspector.classList.add("hidden");
        syncGridFooterActions();
    }

    function deselectTreeAndAsset() {
        const hadTreeSel = Boolean(
            state.selectedNodeId !== null ||
            (state.selectedNodeIds && state.selectedNodeIds.size > 0) ||
            (state.selectedFolderIds && state.selectedFolderIds.size > 0) ||
            state.selectedTreeFileKey
        );
        const hadAssetSel = Boolean(state.selectedAsset);
        if (!hadTreeSel && !hadAssetSel) return;
        state.selectedNodeId = null;
        state.selectedNodeIds = new Set();
        state.selectedFolderIds = new Set();
        state.selectedTreeFileKey = null;
        deselectAssetCard();
        renderFolderTree();
        applyFiltersAndRenderGrid({ preserveScroll: true });
    }

    function getSplitBoundaryX() {
        if (dom.paneSplitter) {
            const r = dom.paneSplitter.getBoundingClientRect();
            if (r.width > 0 || r.left > 0) return r.left + r.width * 0.5;
        }
        return dom.sidebarPane ? dom.sidebarPane.getBoundingClientRect().right : 245;
    }

    return {
        clearPendingUnnestUndo, maybeClearPendingUnnestUndo, syncGridFooterActions,
        applyTimelineSelectionInfo, refreshTimelineSelectionSummary, selectAssetCard,
        deselectAssetCard, deselectTreeAndAsset, getSplitBoundaryX
    };
};
