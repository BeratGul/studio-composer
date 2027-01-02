"use strict";
window.SCPanelFactories.drag = function createDrag(panel) {
    const { hasNode, fs, path, os, escapeForExtendScript, evalHostScript } = panel.environment;
    const { getNativePremiereIcon } = panel.icons;
    const { state } = panel.model;
    const { showToast } = panel.ui;
    const { dom } = panel;
    const { ensureWaveformCacheLoaded, getWaveformCacheKey } = panel.waveformCache;
    const { renderModifiedAudioToWavFileSync } = panel.audioRender;
    const { getPitchRate, stopAudioPreview } = panel.playback;
    const { getKnownAudioMarkerRatio } = panel.marks;

    let emptyDragCanvas = null;
    let activeFloatingDragGhost = null;
    let activeGridDragAssets = null;
    let dragSourceInfo = null;
    let isDraggingOut = false;
    let outboundDragResetTimer = null;
    let timelineElementDroppedInternally = false;

    function hasOutboundDrag() {
        return Boolean(isDraggingOut || dragSourceInfo || (activeGridDragAssets && activeGridDragAssets.length));
    }

    function finishInternalDrop() {
        timelineElementDroppedInternally = true;
        clearPendingTimelineProxyDrag();
        resetOutboundDragState();
    }

    function startGridDrag(event, assets) {
        activeGridDragAssets = assets;
        startCepNativeFileDrag(event, assets);
    }

    function markOutboundDragStart() {
        isDraggingOut = true;
        if (outboundDragResetTimer) {
            clearTimeout(outboundDragResetTimer);
            outboundDragResetTimer = null;
        }
        if (dom.dropOverlay) {
            dom.dropOverlay.classList.add("hidden");
        }
    }

    function refreshOutboundDragActive() {
        if (!isDraggingOut) return;
        if (dom.dropOverlay) {
            dom.dropOverlay.classList.add("hidden");
        }
        if (outboundDragResetTimer) {
            clearTimeout(outboundDragResetTimer);
            outboundDragResetTimer = setTimeout(() => {
                resetOutboundDragState();
            }, 260);
        }
    }

    let pendingDragVolumeRatio = null;
    let pendingDragMarkerOffsetSec = 0;
    let pendingDragAudioPaths = [];
    let pendingTimelineProxyDrag = null;

    async function flushPendingDragVolumeSync() {
        if (pendingDragVolumeRatio === null && !(pendingDragMarkerOffsetSec > 0.001)) return;
        const vol = pendingDragVolumeRatio !== null ? pendingDragVolumeRatio : 1.0;
        const markerSec = pendingDragMarkerOffsetSec > 0.001 ? pendingDragMarkerOffsetSec : 0;
        const dragPaths = pendingDragAudioPaths.slice();
        pendingDragVolumeRatio = null;
        pendingDragMarkerOffsetSec = 0;
        pendingDragAudioPaths = [];
        if (vol >= 0.999 && markerSec <= 0.001) return;
        // Serialize drag polls so slow host responses never pile up concurrently
        const waits = [120, 260, 420];
        const pathsArg = dragPaths.length > 0 ? `"${escapeForExtendScript(JSON.stringify(dragPaths))}"` : '""';
        for (let wi = 0; wi < waits.length; wi++) {
            await new Promise((r) => setTimeout(r, waits[wi]));
            const isFinal = (wi === waits.length - 1);
            try {
                const raw = await evalHostScript(`scApplyVolumeToNewDragClips(${vol}, ${markerSec}, ${pathsArg}, ${isFinal})`, 8000);
                const parsed = JSON.parse(raw);
                if (parsed && parsed.applied > 0) return;
            } catch (e) {}
        }
    }

    async function pollAndSwapTimelineDropProxy(proxyInfo) {
        if (!proxyInfo || !proxyInfo.proxyBaseName || !proxyInfo.asset) return;
        const delays = [50, 140, 300, 550, 900];
        try {
            for (let di = 0; di < delays.length; di++) {
                await new Promise((r) => setTimeout(r, delays[di]));
                const allowFullScan = (di === delays.length - 1);
                try {
                    const raw = await evalHostScript(`scConsumeTimelineDropProxy("${escapeForExtendScript(proxyInfo.proxyBaseName)}", ${allowFullScan}, "${escapeForExtendScript(proxyInfo.proxyPath || "")}")`, 10000);
                    const parsed = panel.environment.safeParseHostJson(raw);
                    if (parsed && parsed.ok && parsed.found) {
                        await panel.placement.placeAssetInHost(proxyInfo.asset, {
                            targetInsertSec: parsed.dropStartSec,
                            targetVideoTrack: parsed.dropMediaType === "Video" ? parsed.dropTrackIndex : -1,
                            targetAudioTrack: parsed.dropMediaType === "Audio" ? parsed.dropTrackIndex : -1
                        });
                        return;
                    }
                } catch (e) {}
            }
        } finally {
            if (window.SCTimelineSaver && typeof window.SCTimelineSaver.cleanupDropProxyFile === "function") {
                window.SCTimelineSaver.cleanupDropProxyFile(proxyInfo.proxyPath, os.tmpdir());
            }
        }
    }

    function clearPendingTimelineProxyDrag() {
        if (pendingTimelineProxyDrag && window.SCTimelineSaver && typeof window.SCTimelineSaver.cleanupDropProxyFile === "function") {
            window.SCTimelineSaver.cleanupDropProxyFile(pendingTimelineProxyDrag.proxyPath, os.tmpdir());
        }
        pendingTimelineProxyDrag = null;
    }

    function handleTimelineProxyDragEnd(dragEndEvent) {
        if (pendingTimelineProxyDrag && !timelineElementDroppedInternally) {
            const proxyInfo = pendingTimelineProxyDrag;
            pendingTimelineProxyDrag = null;
            if (window.SCTimelineSaver && window.SCTimelineSaver.isDragReleasedOutsidePanel(dragEndEvent, window)) {
                pollAndSwapTimelineDropProxy(proxyInfo);
            } else {
                if (window.SCTimelineSaver && typeof window.SCTimelineSaver.cleanupDropProxyFile === "function") {
                    window.SCTimelineSaver.cleanupDropProxyFile(proxyInfo.proxyPath, os.tmpdir());
                }
            }
            return;
        }
        clearPendingTimelineProxyDrag();
    }

    function scheduleOutboundDragEnd() {
        flushPendingDragVolumeSync();
        if (outboundDragResetTimer) {
            clearTimeout(outboundDragResetTimer);
        }
        outboundDragResetTimer = setTimeout(() => {
            resetOutboundDragState();
        }, 260);
    }

    function resetOutboundDragState() {
        if (outboundDragResetTimer) {
            clearTimeout(outboundDragResetTimer);
            outboundDragResetTimer = null;
        }
        isDraggingOut = false;
        activeGridDragAssets = null;
        dragSourceInfo = null;
        cleanupFloatingDragGhost();
        if (dom.folderTree) {
            dom.folderTree.querySelectorAll(".drag-over-top, .drag-over-bottom, .drag-over-inside, .dragging-row").forEach((el) => {
                el.classList.remove("drag-over-top", "drag-over-bottom", "drag-over-inside", "dragging-row");
            });
        }
        if (dom.dropOverlay) {
            dom.dropOverlay.classList.add("hidden");
        }
    }

    function getEmptyDragCanvas() {
        if (!emptyDragCanvas) {
            emptyDragCanvas = document.createElement("canvas");
            emptyDragCanvas.width = 1;
            emptyDragCanvas.height = 1;
            emptyDragCanvas.style.position = "fixed";
            emptyDragCanvas.style.left = "-100px";
            emptyDragCanvas.style.top = "-100px";
            emptyDragCanvas.style.pointerEvents = "none";
            document.body.appendChild(emptyDragCanvas);
        }
        return emptyDragCanvas;
    }

    function updateFloatingDragGhostPosition(clientX, clientY) {
        if (!activeFloatingDragGhost) return;
        if (clientX <= 0 && clientY <= 0) return;
        activeFloatingDragGhost.style.transform = `translate(${Math.round(clientX + 14)}px, ${Math.round(clientY + 8)}px)`;
    }

    function onGlobalDragMoveForGhost(ev) {
        if (isDraggingOut) {
            refreshOutboundDragActive();
        }
        if (!activeFloatingDragGhost) return;
        updateFloatingDragGhostPosition(ev.clientX, ev.clientY);
    }

    function cleanupFloatingDragGhost() {
        if (activeFloatingDragGhost && activeFloatingDragGhost.parentNode) {
            activeFloatingDragGhost.parentNode.removeChild(activeFloatingDragGhost);
        }
        activeFloatingDragGhost = null;
        document.removeEventListener("drag", onGlobalDragMoveForGhost);
        window.removeEventListener("dragover", onGlobalDragMoveForGhost);
    }

    function needsAudioRender(asset) {
        return asset && asset.type === "audio" && state.selectedAsset &&
            state.selectedAsset.normPath === asset.normPath && (state.audioPitch !== 0 || state.audioReverse);
    }

    function resolveLocalDragFilePathSync(asset, usePackProxy) {
        if (asset?.isAssetPackItem && asset.type !== "audio") {
            if (!hasNode) return "";
            try {
                return panel.templates.resolvePackDragSource(asset, usePackProxy);
            } catch (_) {
                return "";
            }
        }
        if (!asset || !asset.path) return "";
        if (!needsAudioRender(asset)) return hasNode ? path.normalize(asset.path) : asset.path;
        state.cachedModifiedAudioPath = null;
        if (!hasNode) return "";
        const rendered = renderModifiedAudioToWavFileSync(asset, state.audioPitch || 0, Boolean(state.audioReverse));
        if (!rendered || !rendered.path || !fs.existsSync(rendered.path)) return "";
        state.cachedModifiedAudioPath = rendered.path;
        return path.normalize(rendered.path);
    }

    function startCepNativeFileDrag(e, assetsList) {
        if (!e || !e.dataTransfer || !Array.isArray(assetsList) || assetsList.length === 0) return;
        // CEP reads DataTransfer synchronously. Resolve the whole selection before
        // publishing anything, including for multi-file and tree drags.
        const paths = new Map();
        // Premiere does not place native MOGRT file drops on the timeline.
        // Capture the drop point with the same proxy used for saved timeline elements.
        const usePackProxy = Boolean(panel.environment.HOST_CTX.isPremiere &&
            assetsList.length === 1 && assetsList[0]?.isAssetPackItem && assetsList[0].type !== "audio" &&
            window.SCTimelineSaver?.createDropProxyFile);
        if (assetsList.some(item => item?.isAssetPackItem && item.type !== "audio")) {
            // Discard Chromium's default image/URL payload, including on cancellation.
            e.dataTransfer.clearData?.();
        }
        for (const item of assetsList) {
            const localPath = resolveLocalDragFilePathSync(item, usePackProxy);
            if (item?.isAssetPackItem && item.type !== "audio" && (!localPath || !fs.existsSync(localPath))) {
                e.preventDefault();
                resetOutboundDragState();
                const needsText = item.type === "font" && !(dom.animatedFontTextInput?.value ?? state.animatedFontText ?? "").trim();
                showToast(needsText ? "Write your text first" : "Could not prepare this Asset Pack item. Check the pack or try double-clicking.");
                return;
            }
            if (!localPath && needsAudioRender(item)) {
                e.preventDefault();
                resetOutboundDragState();
                if (hasNode && !panel.waveforms.cachedAudioBuffer(item)) {
                    showToast("Preparing modified audio. Drag again when ready.");
                    panel.waveforms.getOrDecodeAudioBuffer(item).then(buffer => {
                        if (state.selectedAsset?.normPath !== item.normPath || !needsAudioRender(item)) return;
                        showToast(buffer ? "Modified audio ready. Drag again." : "Unable to decode this audio for dragging.");
                    }).catch(() => showToast("Unable to decode this audio for dragging."));
                } else {
                    showToast("Cannot render modified audio. Check the render folder and disk space.");
                }
                return;
            }
            paths.set(item, localPath);
        }
        markOutboundDragStart();
        stopAudioPreview();

        const dragVol = state.applyVolumeOnAdd ? Math.max(0, Math.min(1, Number(state.previewVolume))) : 1;
        let markerOffsetSec = 0;
        if (assetsList.length === 1 && assetsList[0] && assetsList[0].type === "audio" && state.addFromMarker !== false) {
            const a = assetsList[0];
            const isSelAudio = Boolean(state.selectedAsset && state.selectedAsset.normPath === a.normPath);
            const ratio = (isSelAudio && state.audioMarkerRatio !== null)
                ? state.audioMarkerRatio
                : getKnownAudioMarkerRatio(a);
            if (typeof ratio === "number" && isFinite(ratio) && ratio > 0.001 && ratio <= 1) {
                ensureWaveformCacheLoaded();
                const wfEntry = panel.waveformCache.getEntry(getWaveformCacheKey(a));
                let effDur = (wfEntry && Number(wfEntry.duration) > 0) ? Number(wfEntry.duration) : 0;
                if (isSelAudio && state.audioPitch !== 0 && effDur > 0) {
                    const pitchRate = getPitchRate();
                    if (pitchRate > 0) effDur = effDur / pitchRate;
                }
                if (effDur > 0) {
                    markerOffsetSec = ratio * effDur;
                }
            }
        }
        pendingDragMarkerOffsetSec = markerOffsetSec > 0.001 ? markerOffsetSec : 0;
        if ((dragVol < 0.999 || pendingDragMarkerOffsetSec > 0.001) && assetsList.some((a) => a && a.type === "audio")) {
            pendingDragVolumeRatio = dragVol;
            evalHostScript("scBeginDragVolumeWatch()").catch(() => {});
        } else {
            pendingDragVolumeRatio = null;
        }

        try {
            e.dataTransfer.setData("application/x-studio-composer-internal", "1");
        } catch (err) {}

        const isSingleTimelineElementDrag = Boolean(assetsList.length === 1 && assetsList[0] && assetsList[0].isTimelineElement);
        clearPendingTimelineProxyDrag();
        const resolvedPaths = [];
        if (isSingleTimelineElementDrag || usePackProxy) {
            timelineElementDroppedInternally = false;
            if (hasNode && window.SCTimelineSaver && typeof window.SCTimelineSaver.createDropProxyFile === "function") {
                try {
                    const tlMeta = assetsList[0].timelineMeta || {};
                    const audioOnly = Boolean((Number(tlMeta.videoTracks) || 0) === 0 && (Number(tlMeta.audioTracks) || 0) > 0);
                    const options = { audioOnly, durationSec: Number(tlMeta.duration) || 5.0 };
                    if (usePackProxy) {
                        const entry = panel.templates.loadStandaloneManifest().items[assetsList[0].assetPackItemId];
                        options.fps = state.sequenceFps || 30;
                        options.sequence = Boolean(entry.sequenceMeta);
                        options.durationSec = entry.atlas
                            ? window.SCAepTools.animatedFontDuration(entry.fontMeta, dom.animatedFontTextInput?.value ?? state.animatedFontText)
                            : Number((entry.sequenceMeta || entry.mogrtInfo)?.duration);
                        if (!(options.durationSec > 0)) throw new Error("Missing Asset Pack duration");
                    }
                    const proxy = window.SCTimelineSaver.createDropProxyFile(os.tmpdir(), options);
                    pendingTimelineProxyDrag = Object.assign({ asset: { ...assetsList[0] } }, proxy);
                    e.dataTransfer.setData("com.adobe.cep.dnd.file.0", proxy.proxyPath);
                    resolvedPaths.push(proxy.proxyPath);
                    evalHostScript("scBeginTimelineDropProxyWatch()").catch(() => {});
                } catch (err) {
                    clearPendingTimelineProxyDrag();
                    e.preventDefault();
                    resetOutboundDragState();
                    showToast("Could not prepare the timeline drop.");
                    return;
                }
            }
        } else {
            timelineElementDroppedInternally = false;
            pendingDragAudioPaths = [];
            let fileIndex = 0;
            for (const item of assetsList) {
                if (!item) continue;
                const localPath = paths.get(item);
                if (localPath && (!hasNode || fs.existsSync(localPath))) {
                    try {
                        e.dataTransfer.setData(`com.adobe.cep.dnd.file.${fileIndex}`, localPath);
                    } catch (err) {}
                    resolvedPaths.push(localPath);
                    if (item.type === "audio") pendingDragAudioPaths.push(localPath);
                    fileIndex++;
                }
            }
        }

        if (resolvedPaths.length > 0) {
            if (pendingDragVolumeRatio === null) pendingDragAudioPaths = [];
            try {
                e.dataTransfer.setData("text/plain", resolvedPaths.join("\n"));
            } catch (err) {}
        } else {
            pendingDragAudioPaths = [];
        }
        e.dataTransfer.effectAllowed = "copyMove";

        try {
            e.dataTransfer.setDragImage(getEmptyDragCanvas(), 0, 0);
        } catch (err) {}

        cleanupFloatingDragGhost();
        const primary = assetsList[0];
        const ghost = document.createElement("div");
        ghost.className = "cep-drag-ghost-icon";
        ghost.innerHTML = `<span class="icon">${getNativePremiereIcon(primary ? primary.type : "audio", primary)}</span>` +
            (assetsList.length > 1 ? `<span class="cep-drag-ghost-icon__badge">${assetsList.length}</span>` : "");
        document.body.appendChild(ghost);
        activeFloatingDragGhost = ghost;
        updateFloatingDragGhostPosition(e.clientX, e.clientY);

        document.addEventListener("drag", onGlobalDragMoveForGhost);
        window.addEventListener("dragover", onGlobalDragMoveForGhost);
    }

    return {
        markOutboundDragStart, refreshOutboundDragActive, clearPendingTimelineProxyDrag,
        handleTimelineProxyDragEnd, scheduleOutboundDragEnd, resetOutboundDragState,
        cleanupFloatingDragGhost, startCepNativeFileDrag,
        startGridDrag, hasOutboundDrag, finishInternalDrop,
        beginTreeDrag(info) { dragSourceInfo = info; },
        endTreeDrag() { dragSourceInfo = null; },
        get activeGridDragAssets() { return activeGridDragAssets; },
        get dragSourceInfo() { return dragSourceInfo; },
        get isDraggingOut() { return isDraggingOut; }
    };
};
