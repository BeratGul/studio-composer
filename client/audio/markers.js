"use strict";
window.SCPanelFactories.marks = function createMarks(panel) {
    const { hasNode, evalHostScript } = panel.environment;
    const { state } = panel.model;
    const { dom } = panel;
    const { toFileUrl } = panel.ui;
    const { saveConfig } = panel.config;
    const { scheduleSaveWaveformCache, getWaveformCacheKey } = panel.waveformCache;
    const { previewAudio, getAudioEffectiveDuration, getMinAudioInOutRatioGap, stopAudioPreview } = panel.playback;

    const xmpMarkerCache = new Map();

    const cardXmpProbeQueue = [];
    const pendingCardXmpProbeKeys = new Set();
    let cardXmpProbeScheduled = false;
    const CARD_XMP_PROBE_BATCH = 3;
    const CARD_INOUT_SVG_NS = "http://www.w3.org/2000/svg";
    const CARD_INOUT_DIM_COLOR = "#676767";
    const CARD_INOUT_ACTIVE_COLOR = "#ffffff";
    let cardInOutGradSeq = 0;

    let lastRenderedTimecode = "";
    let isDraggingMarkerHead = false;
    let isDraggingInHandle = false;
    let isDraggingOutHandle = false;

    function resetHandleDrags() {
        isDraggingMarkerHead = false;
        isDraggingInHandle = false;
        isDraggingOutHandle = false;
    }

    function updateDockDurationDisplay() {
        if (!state.selectedAsset || state.selectedAsset.type !== "audio") return;
        const effectiveDur = getAudioEffectiveDuration();
        const inR = state.audioInRatio !== null ? state.audioInRatio : 0;
        const outR = state.audioOutRatio !== null ? state.audioOutRatio : 1;
        const spanRatio = Math.max(0, outR - inR);
        dom.playerTotalDuration.textContent = formatTimecode(effectiveDur * spanRatio);
    }

    function syncDockCurrentTimeDisplay(force = false) {
        if (!dom.playerCurrentTime) return;
        const showMarker = isDraggingMarkerHead && state.audioMarkerRatio !== null;
        const showIn = !showMarker && isDraggingInHandle && state.audioInRatio !== null;
        const showOut = !showMarker && !showIn && isDraggingOutHandle && state.audioOutRatio !== null;
        const showRange = showIn || showOut;
        const mode = showMarker ? "marker" : (showIn ? "in" : (showOut ? "out" : ""));
        dom.playerCurrentTime.classList.toggle("is-marker-time", showMarker);
        dom.playerCurrentTime.classList.toggle("is-range-time", showRange);
        if (dom.playerTimeModeIcon) {
            if (mode) {
                if (dom.playerTimeModeIcon.getAttribute("data-mode") !== mode) {
                    dom.playerTimeModeIcon.setAttribute("data-mode", mode);
                }
            } else if (dom.playerTimeModeIcon.hasAttribute("data-mode")) {
                dom.playerTimeModeIcon.removeAttribute("data-mode");
            }
        }
        const displayRatio = showMarker
            ? state.audioMarkerRatio
            : (showIn ? state.audioInRatio : (showOut ? state.audioOutRatio : (state.audioPlayheadRatio || 0)));
        const tc = formatTimecode(displayRatio * getAudioEffectiveDuration());
        if (force || tc !== lastRenderedTimecode) {
            lastRenderedTimecode = tc;
            dom.playerCurrentTime.textContent = tc;
        }
    }

    function setAudioPlayheadRatio(ratio, syncAudioEl = false) {
        const clamped = Math.max(0, Math.min(1, Number(ratio) || 0));
        state.audioPlayheadRatio = clamped;
        const dockWidth = dom.dockWaveformTimeline ? (dom.dockWaveformTimeline.clientWidth || 1) : 1;
        if (dom.dockPlayhead) {
            dom.dockPlayhead.style.transform = `translateX(${(clamped * Math.max(0, dockWidth - 2)).toFixed(1)}px)`;
        }
        syncDockCurrentTimeDisplay(!syncAudioEl);
        if (syncAudioEl && previewAudio.duration && isFinite(previewAudio.duration)) {
            previewAudio.currentTime = clamped * previewAudio.duration;
        }
    }

    function renderWaveformRangeAndMarker() {
        const inR = state.audioInRatio;
        const outR = state.audioOutRatio;
        const markerR = state.audioMarkerRatio;

        if (dom.dockRangeDimLeft) {
            if (inR !== null && inR > 0) {
                dom.dockRangeDimLeft.classList.remove("hidden");
                dom.dockRangeDimLeft.style.width = `${(inR * 100).toFixed(4)}%`;
            } else {
                dom.dockRangeDimLeft.classList.add("hidden");
            }
        }
        if (dom.dockRangeDimRight) {
            if (outR !== null && outR < 1) {
                dom.dockRangeDimRight.classList.remove("hidden");
                dom.dockRangeDimRight.style.width = `${((1 - outR) * 100).toFixed(4)}%`;
            } else {
                dom.dockRangeDimRight.classList.add("hidden");
            }
        }
        if (dom.dockRangeGrabber) {
            if (inR !== null || outR !== null) {
                const effIn = inR !== null ? inR : 0;
                const effOut = outR !== null ? outR : 1;
                dom.dockRangeGrabber.classList.remove("hidden");
                dom.dockRangeGrabber.style.left = `${(effIn * 100).toFixed(4)}%`;
                dom.dockRangeGrabber.style.width = `${(Math.max(0, effOut - effIn) * 100).toFixed(4)}%`;
            } else {
                dom.dockRangeGrabber.classList.add("hidden");
            }
        }
        if (dom.dockInHandle) {
            if (inR !== null) {
                dom.dockInHandle.classList.remove("hidden");
                dom.dockInHandle.style.left = `${(inR * 100).toFixed(4)}%`;
            } else {
                dom.dockInHandle.classList.add("hidden");
            }
        }
        if (dom.dockOutHandle) {
            if (outR !== null) {
                dom.dockOutHandle.classList.remove("hidden");
                dom.dockOutHandle.style.left = `${(outR * 100).toFixed(4)}%`;
            } else {
                dom.dockOutHandle.classList.add("hidden");
            }
        }
        if (dom.dockMarker) {
            if (markerR !== null) {
                dom.dockMarker.classList.remove("hidden");
                dom.dockMarker.style.left = `${(markerR * 100).toFixed(3)}%`;
            } else {
                dom.dockMarker.classList.add("hidden");
            }
        }
        updateDockDurationDisplay();
    }

    function readCachedAudioXmpMarker(asset, knownDurationSec) {
        if (!window.SCXmpMarker || !asset || asset.type !== "audio" || !asset.path) return null;
        const key = getWaveformCacheKey(asset);
        if (xmpMarkerCache.has(key)) {
            const cached = xmpMarkerCache.get(key);
            if (!cached || cached.ratio !== null || !(knownDurationSec > 0)) {
                return cached;
            }
        }
        const info = window.SCXmpMarker.readAudioXmpMarker(asset.path, knownDurationSec);
        if (xmpMarkerCache.size >= 2000) xmpMarkerCache.clear();
        xmpMarkerCache.set(key, info);
        return info;
    }

    function syncAudioAssetXmpMarker(asset, origRatio, allowUnlockRetry = true) {
        if (!window.SCXmpMarker || !asset || asset.type !== "audio" || !asset.path || !/\.wav$/i.test(asset.path)) {
            return;
        }
        const oldKey = getWaveformCacheKey(asset);
        const res = window.SCXmpMarker.writeAudioXmpMarker(asset.path, origRatio);
        if (!res || !res.ok) {
            if (res && res.reason === "locked" && allowUnlockRetry &&
                previewAudio.paused && panel.playback.previewAudioLoadedUrl === toFileUrl(asset.path)) {
                try {
                    panel.playback.releasePreviewSource();
                } catch (err) {}
                setTimeout(() => {
                    syncAudioAssetXmpMarker(asset, origRatio, false);
                }, 80);
            }
            return;
        }
        if (res.changed && typeof res.size === "number" && typeof res.mtimeMs === "number") {
            const flooredMtime = Math.floor(res.mtimeMs);
            asset.size = res.size;
            asset.mtimeMs = flooredMtime;
            if (Array.isArray(state.allAssets)) {
                for (let i = 0; i < state.allAssets.length; i++) {
                    const a = state.allAssets[i];
                    if (a && a !== asset && a.normPath === asset.normPath) {
                        a.size = res.size;
                        a.mtimeMs = flooredMtime;
                    }
                }
            }
            const newKey = getWaveformCacheKey(asset);
            if (panel.waveformCache.setMarker(newKey, origRatio, oldKey)) {
                scheduleSaveWaveformCache(asset.rootPath);
            }
            xmpMarkerCache.delete(oldKey);
            xmpMarkerCache.set(
                newKey,
                origRatio !== null ? { ratio: origRatio, seconds: null, source: "wav_pmx" } : null
            );
        }
    }

    function getKnownAudioMarkerRatio(asset) {
        if (!asset || asset.type !== "audio") return null;
        const key = getWaveformCacheKey(asset);
        if (xmpMarkerCache.has(key)) {
            const cached = xmpMarkerCache.get(key);
            if (cached && typeof cached.ratio === "number" && isFinite(cached.ratio)) {
                return Math.max(0, Math.min(1, cached.ratio));
            }
            // If cached as null (no embedded marker), check only in-app audioMarkersMap
            if (asset.normPath && state.audioMarkersMap && typeof state.audioMarkersMap[asset.normPath] === "number" && isFinite(state.audioMarkersMap[asset.normPath])) {
                return Math.max(0, Math.min(1, state.audioMarkersMap[asset.normPath]));
            }
            return null;
        }
        const wfEntry = panel.waveformCache.getEntry(key);
        if (wfEntry && typeof wfEntry.xmpMarkerRatio === "number" && isFinite(wfEntry.xmpMarkerRatio)) {
            return Math.max(0, Math.min(1, wfEntry.xmpMarkerRatio));
        }
        if (asset.normPath && state.audioMarkersMap && typeof state.audioMarkersMap[asset.normPath] === "number" && isFinite(state.audioMarkersMap[asset.normPath])) {
            return Math.max(0, Math.min(1, state.audioMarkersMap[asset.normPath]));
        }
        return null;
    }

    function applyCardMarkerToElement(card, origRatio) {
        if (!card) return;
        const markerEl = card.querySelector(".card-waveform-marker");
        if (!markerEl) return;
        if (typeof origRatio === "number" && isFinite(origRatio)) {
            const clamped = Math.max(0, Math.min(1, origRatio));
            markerEl.classList.remove("hidden");
            markerEl.style.left = `${(clamped * 100).toFixed(3)}%`;
        } else {
            markerEl.classList.add("hidden");
        }
    }

    function syncAudioCardMarkerOverlay(normPath, origRatio) {
        if (!dom.assetGrid || !normPath) return;
        const cards = dom.assetGrid.querySelectorAll('.grid-view-item[data-type="audio"]');
        for (let i = 0; i < cards.length; i++) {
            const c = cards[i];
            if (c.dataset.normPath === normPath) {
                applyCardMarkerToElement(c, origRatio);
            }
        }
    }

    function applyCardInOutToElement(card, inOut) {
        if (!card) return;
        const svg = card.querySelector(".card-waveform-svg-wrap svg");
        if (!svg) return;
        const norm = normalizeSavedAudioInOut(inOut);
        const hasRange = norm.in !== null || norm.out !== null;
        if (!hasRange) {
            svg.style.fill = "";
            const oldDefs = svg.querySelector("defs.sc-card-inout-defs");
            if (oldDefs && oldDefs.parentNode) {
                oldDefs.parentNode.removeChild(oldDefs);
            }
            return;
        }
        const effIn = norm.in !== null ? norm.in : 0;
        const effOut = norm.out !== null ? norm.out : 1;
        const inPct = `${(effIn * 100).toFixed(3)}%`;
        const outPct = `${(effOut * 100).toFixed(3)}%`;
        const leftColor = effIn > 0 ? CARD_INOUT_DIM_COLOR : CARD_INOUT_ACTIVE_COLOR;
        const rightColor = effOut < 1 ? CARD_INOUT_DIM_COLOR : CARD_INOUT_ACTIVE_COLOR;

        let defs = svg.querySelector("defs.sc-card-inout-defs");
        let grad = defs ? defs.querySelector("linearGradient") : null;
        let stops = grad ? grad.querySelectorAll("stop") : null;
        if (!defs || !grad || !stops || stops.length !== 4) {
            if (defs && defs.parentNode) defs.parentNode.removeChild(defs);
            defs = document.createElementNS(CARD_INOUT_SVG_NS, "defs");
            defs.setAttribute("class", "sc-card-inout-defs");
            grad = document.createElementNS(CARD_INOUT_SVG_NS, "linearGradient");
            grad.setAttribute("id", `scCardInOutGrad_${++cardInOutGradSeq}`);
            grad.setAttribute("gradientUnits", "userSpaceOnUse");
            grad.setAttribute("x1", "0");
            grad.setAttribute("y1", "0");
            grad.setAttribute("x2", "600");
            grad.setAttribute("y2", "0");
            for (let i = 0; i < 4; i++) {
                grad.appendChild(document.createElementNS(CARD_INOUT_SVG_NS, "stop"));
            }
            defs.appendChild(grad);
            svg.insertBefore(defs, svg.firstChild);
            stops = grad.querySelectorAll("stop");
        }
        const stopDefs = [
            [inPct, leftColor],
            [inPct, CARD_INOUT_ACTIVE_COLOR],
            [outPct, CARD_INOUT_ACTIVE_COLOR],
            [outPct, rightColor]
        ];
        for (let i = 0; i < 4; i++) {
            stops[i].setAttribute("offset", stopDefs[i][0]);
            stops[i].setAttribute("stop-color", stopDefs[i][1]);
        }
        svg.style.fill = `url(#${grad.id})`;
    }

    function syncAudioCardInOutOverlay(normPath, inOut) {
        if (!dom.assetGrid || !normPath) return;
        const cards = dom.assetGrid.querySelectorAll('.grid-view-item[data-type="audio"]');
        for (let i = 0; i < cards.length; i++) {
            const c = cards[i];
            if (c.dataset.normPath === normPath) {
                applyCardInOutToElement(c, inOut);
            }
        }
    }

    function scheduleCardXmpProbeFlush() {
        if (cardXmpProbeScheduled || cardXmpProbeQueue.length === 0) return;
        cardXmpProbeScheduled = true;
        if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
            window.requestIdleCallback(flushCardXmpProbeQueue, { timeout: 250 });
        } else {
            setTimeout(flushCardXmpProbeQueue, 16);
        }
    }

    function flushCardXmpProbeQueue() {
        cardXmpProbeScheduled = false;
        let processed = 0;
        while (processed < CARD_XMP_PROBE_BATCH && cardXmpProbeQueue.length > 0) {
            const job = cardXmpProbeQueue.shift();
            pendingCardXmpProbeKeys.delete(job.key);
            if (!job.card || !job.card.isConnected) continue;
            processed++;
            const cachedEntry = panel.waveformCache.getEntry(job.key);
            const cachedDur = (cachedEntry && cachedEntry.duration) ? cachedEntry.duration : 0;
            const info = readCachedAudioXmpMarker(job.asset, cachedDur);
            const xmpRatio = (info && typeof info.ratio === "number" && isFinite(info.ratio))
                ? Math.max(0, Math.min(1, info.ratio))
                : null;
            if (cachedEntry && cachedEntry.xmpMarkerRatio !== xmpRatio) {
                panel.waveformCache.setMarker(job.key, xmpRatio);
                scheduleSaveWaveformCache(job.asset.rootPath);
            }
            if (job.card.isConnected) {
                applyCardMarkerToElement(job.card, getKnownAudioMarkerRatio(job.asset));
            }
        }
        if (cardXmpProbeQueue.length > 0) {
            scheduleCardXmpProbeFlush();
        }
    }

    function enqueueCardXmpMarkerProbe(asset, card) {
        if (!hasNode || !window.SCXmpMarker || !asset || asset.type !== "audio" || !card) return;
        const key = getWaveformCacheKey(asset);
        if (xmpMarkerCache.has(key)) return;
        if (panel.waveformCache.getEntry(key) && panel.waveformCache.getEntry(key).xmpMarkerRatio !== undefined) return;
        if (pendingCardXmpProbeKeys.has(key)) return;
        pendingCardXmpProbeKeys.add(key);
        cardXmpProbeQueue.push({ asset, card, key });
        scheduleCardXmpProbeFlush();
    }

    function persistCurrentAudioMarker(saveNow = true) {
        if (!state.selectedAsset || state.selectedAsset.type !== "audio" || !state.selectedAsset.normPath) return;
        if (!state.audioMarkersMap) state.audioMarkersMap = {};
        let origRatio = null;
        if (state.audioMarkerRatio !== null) {
            origRatio = Math.max(0, Math.min(1, state.audioReverse ? (1 - state.audioMarkerRatio) : state.audioMarkerRatio));
            state.audioMarkersMap[state.selectedAsset.normPath] = origRatio;
        } else {
            delete state.audioMarkersMap[state.selectedAsset.normPath];
        }
        const key = getWaveformCacheKey(state.selectedAsset);
        xmpMarkerCache.set(key, origRatio !== null ? { ratio: origRatio, seconds: null, source: "app" } : null);
        if (panel.waveformCache.setMarker(key, origRatio)) {
            if (saveNow) scheduleSaveWaveformCache(state.selectedAsset.rootPath);
        }
        syncAudioCardMarkerOverlay(state.selectedAsset.normPath, origRatio);
        if (saveNow) {
            saveConfig();
            syncAudioAssetXmpMarker(state.selectedAsset, origRatio, true);
        }
    }

    function normalizeSavedAudioInOut(entry) {
        if (!entry || typeof entry !== "object") return { in: null, out: null };
        const inVal = (typeof entry.in === "number" && isFinite(entry.in))
            ? Math.max(0, Math.min(1, entry.in))
            : null;
        const outVal = (typeof entry.out === "number" && isFinite(entry.out))
            ? Math.max(0, Math.min(1, entry.out))
            : null;
        if (inVal !== null && outVal !== null && inVal >= outVal) {
            return { in: null, out: null };
        }
        return { in: inVal, out: outVal };
    }

    function getCurrentAudioOriginalInOut() {
        const origIn = state.audioReverse
            ? (state.audioOutRatio !== null ? Math.max(0, Math.min(1, 1 - state.audioOutRatio)) : null)
            : (state.audioInRatio !== null ? Math.max(0, Math.min(1, state.audioInRatio)) : null);
        const origOut = state.audioReverse
            ? (state.audioInRatio !== null ? Math.max(0, Math.min(1, 1 - state.audioInRatio)) : null)
            : (state.audioOutRatio !== null ? Math.max(0, Math.min(1, state.audioOutRatio)) : null);
        return normalizeSavedAudioInOut({ in: origIn, out: origOut });
    }

    function persistCurrentAudioInOut(saveNow = true) {
        if (!state.selectedAsset || state.selectedAsset.type !== "audio" || !state.selectedAsset.normPath) return;
        if (!state.audioInOutMap) state.audioInOutMap = {};
        const norm = getCurrentAudioOriginalInOut();
        const hasRange = norm.in !== null || norm.out !== null;
        if (!hasRange) {
            delete state.audioInOutMap[state.selectedAsset.normPath];
        } else {
            state.audioInOutMap[state.selectedAsset.normPath] = norm;
        }
        syncAudioCardInOutOverlay(state.selectedAsset.normPath, hasRange ? norm : null);
        if (saveNow) {
            saveConfig();
        }
    }

    function setAudioMarkerAt(ratio, saveNow = true) {
        state.audioMarkerRatio = Math.max(0, Math.min(1, Number(ratio) || 0));
        renderWaveformRangeAndMarker();
        persistCurrentAudioMarker(saveNow);
    }

    function setAudioInAt(ratio) {
        const minGap = getMinAudioInOutRatioGap();
        const maxIn = Math.max(0, 1 - minGap);
        state.audioInRatio = Math.max(0, Math.min(maxIn, Number(ratio) || 0));
        if (state.audioOutRatio !== null && state.audioOutRatio < state.audioInRatio + minGap - 1e-9) {
            state.audioOutRatio = null;
        }
        renderWaveformRangeAndMarker();
        persistCurrentAudioInOut(true);
    }

    function setAudioOutAt(ratio) {
        const minGap = getMinAudioInOutRatioGap();
        const minOut = Math.min(1, minGap);
        state.audioOutRatio = Math.max(minOut, Math.min(1, Number(ratio) || 0));
        if (state.audioInRatio !== null && state.audioInRatio > state.audioOutRatio - minGap + 1e-9) {
            state.audioInRatio = null;
        }
        renderWaveformRangeAndMarker();
        persistCurrentAudioInOut(true);
    }

    function clearAudioMarker() {
        state.audioMarkerRatio = null;
        renderWaveformRangeAndMarker();
        persistCurrentAudioMarker(true);
    }

    function clearAudioIn() {
        state.audioInRatio = null;
        renderWaveformRangeAndMarker();
        persistCurrentAudioInOut(true);
    }

    function clearAudioOut() {
        state.audioOutRatio = null;
        renderWaveformRangeAndMarker();
        persistCurrentAudioInOut(true);
    }

    function clearAudioInOut() {
        state.audioInRatio = null;
        state.audioOutRatio = null;
        renderWaveformRangeAndMarker();
        persistCurrentAudioInOut(true);
    }

    function clearAllAudioMarks() {
        state.audioMarkerRatio = null;
        state.audioInRatio = null;
        state.audioOutRatio = null;
        renderWaveformRangeAndMarker();
        persistCurrentAudioInOut(false);
        persistCurrentAudioMarker(true);
    }

    function clearAudioMarksForAssets(assets, opts) {
        const list = Array.isArray(assets) ? assets.filter((a) => a && a.type === "audio" && a.normPath) : [];
        if (list.length === 0) return;
        const clearMarker = Boolean(opts && opts.marker);
        const clearInOut = Boolean(opts && opts.inOut);
        if (!clearMarker && !clearInOut) return;

        let configDirty = false;
        let selectedTouched = false;
        for (let i = 0; i < list.length; i++) {
            const a = list[i];
            const isSelected = Boolean(state.selectedAsset && state.selectedAsset.normPath === a.normPath);
            if (isSelected) selectedTouched = true;
            if (clearInOut) {
                if (isSelected) {
                    state.audioInRatio = null;
                    state.audioOutRatio = null;
                }
                if (state.audioInOutMap && Object.prototype.hasOwnProperty.call(state.audioInOutMap, a.normPath)) {
                    delete state.audioInOutMap[a.normPath];
                    configDirty = true;
                }
                syncAudioCardInOutOverlay(a.normPath, null);
            }
            if (clearMarker) {
                if (isSelected) {
                    if (!previewAudio.paused) stopAudioPreview();
                    state.audioMarkerRatio = null;
                }
                if (state.audioMarkersMap && Object.prototype.hasOwnProperty.call(state.audioMarkersMap, a.normPath)) {
                    delete state.audioMarkersMap[a.normPath];
                    configDirty = true;
                }
                const key = getWaveformCacheKey(a);
                xmpMarkerCache.set(key, null);
                if (panel.waveformCache.setMarker(key, null)) {
                    scheduleSaveWaveformCache(a.rootPath);
                }
                syncAudioCardMarkerOverlay(a.normPath, null);
                syncAudioAssetXmpMarker(a, null, true);
            }
        }
        if (selectedTouched) {
            renderWaveformRangeAndMarker();
        }
        if (configDirty) {
            saveConfig();
        }
    }

    function formatTimecode(seconds) {
        if (!seconds || !isFinite(seconds) || seconds < 0) return "00:00:00:00";
        const fps = Math.max(1, Math.round(state.sequenceFps || 30));
        const totalFrames = Math.floor((seconds + 1e-6) * (state.sequenceFps || 30));
        const ff = totalFrames % fps;
        const totalSec = Math.floor(totalFrames / fps);
        const ss = totalSec % 60;
        const mm = Math.floor(totalSec / 60) % 60;
        const hh = Math.floor(totalSec / 3600);
        return (
            String(hh).padStart(2, "0") + ":" +
            String(mm).padStart(2, "0") + ":" +
            String(ss).padStart(2, "0") + ":" +
            String(ff).padStart(2, "0")
        );
    }

    async function syncSequenceFps() {
        try {
            const raw = await evalHostScript("scGetActiveSequenceFps()");
            const parsed = JSON.parse(raw);
            if (parsed && parsed.ok && parsed.fps > 0) {
                state.sequenceFps = Number(parsed.fps);
                updateDockDurationDisplay();
            }
        } catch (e) {}
    }

    return {
        rememberMarker(key, info) { xmpMarkerCache.set(key, info); },
        forgetMarker(key) { xmpMarkerCache.delete(key); },
        cardXmpProbeQueue, pendingCardXmpProbeKeys, updateDockDurationDisplay,
        syncDockCurrentTimeDisplay, setAudioPlayheadRatio, renderWaveformRangeAndMarker,
        readCachedAudioXmpMarker, getKnownAudioMarkerRatio, applyCardMarkerToElement,
        syncAudioCardMarkerOverlay, applyCardInOutToElement, syncAudioCardInOutOverlay,
        enqueueCardXmpMarkerProbe, persistCurrentAudioMarker, normalizeSavedAudioInOut,
        getCurrentAudioOriginalInOut, persistCurrentAudioInOut, setAudioMarkerAt, setAudioInAt,
        setAudioOutAt, clearAudioMarker, clearAudioInOut, clearAllAudioMarks,
        clearAudioMarksForAssets, syncSequenceFps, formatTimecode,
        resetHandleDrags,
        setMarkerDrag(active) { isDraggingMarkerHead = active; },
        setInDrag(active) { isDraggingInHandle = active; },
        setOutDrag(active) { isDraggingOutHandle = active; },
        get isDraggingMarkerHead() { return isDraggingMarkerHead; },
        get isDraggingInHandle() { return isDraggingInHandle; },
        get isDraggingOutHandle() { return isDraggingOutHandle; }
    };
};
