"use strict";
window.SCPanelFactories.waveformDrag = function createWaveformDrag(panel) {
    const { state } = panel.model;
    const { dom } = panel;
    const { previewAudio, getMinAudioInOutRatioGap, startAudioPreview, stopAudioPreview } = panel.playback;
    const {
        syncDockCurrentTimeDisplay, setAudioPlayheadRatio, renderWaveformRangeAndMarker,
        syncAudioCardInOutOverlay, persistCurrentAudioMarker, getCurrentAudioOriginalInOut,
        persistCurrentAudioInOut, setAudioMarkerAt, clearAudioMarker, clearAudioInOut,
        clearAllAudioMarks
    } = panel.marks;
    const { openContextMenuAt } = panel.menus;

    let playheadMarkedDuringDrag = false;

    function bindWaveformGestures() {
        let isDraggingPlayhead = false;
        let playheadDragMoved = false;

        let playheadDownX = 0;

        function computeWaveformRatioFromClientX(clientX) {
            if (!dom.dockWaveformTimeline) return 0;
            const rect = dom.dockWaveformTimeline.getBoundingClientRect();
            const w = Math.max(1, rect.width);
            return Math.max(0, Math.min(1, (clientX - rect.left) / w));
        }

        const waveformHitTarget = dom.dockWaveformBox || dom.dockWaveformTimeline;
        if (waveformHitTarget) {
            waveformHitTarget.addEventListener("pointerdown", (e) => {
                if (e.button !== 0 || !state.selectedAsset || state.selectedAsset.type !== "audio") return;
                e.preventDefault();
                if (document.activeElement && document.activeElement !== document.body && typeof document.activeElement.blur === "function") {
                    document.activeElement.blur();
                }
                if (typeof window.focus === "function") window.focus();
                isDraggingPlayhead = true;
                playheadDragMoved = false;
                playheadMarkedDuringDrag = false;
                playheadDownX = e.clientX;
                if (!previewAudio.paused) stopAudioPreview();
                if (dom.dockWaveformTimeline) dom.dockWaveformTimeline.classList.add("is-scrubbing");
                try { waveformHitTarget.setPointerCapture(e.pointerId); } catch (err) {}
                setAudioPlayheadRatio(computeWaveformRatioFromClientX(e.clientX), true);
            });

            waveformHitTarget.addEventListener("pointermove", (e) => {
                if (!isDraggingPlayhead) return;
                if (Math.abs(e.clientX - playheadDownX) >= 4) playheadDragMoved = true;
                setAudioPlayheadRatio(computeWaveformRatioFromClientX(e.clientX), true);
            });

            const finishPlayheadDrag = (e) => {
                if (!isDraggingPlayhead) return;
                isDraggingPlayhead = false;
                if (dom.dockWaveformTimeline) dom.dockWaveformTimeline.classList.remove("is-scrubbing");
                try {
                    if (e && e.pointerId !== undefined && waveformHitTarget.hasPointerCapture(e.pointerId)) {
                        waveformHitTarget.releasePointerCapture(e.pointerId);
                    }
                } catch (err) {}
                if (!playheadDragMoved && !playheadMarkedDuringDrag && state.selectedAsset && state.selectedAsset.type === "audio") {
                    const card = dom.assetGrid.querySelector(".grid-view-item.grid-view-item_selected");
                    startAudioPreview(state.selectedAsset, card, state.audioPlayheadRatio);
                }
            };

            waveformHitTarget.addEventListener("pointerup", finishPlayheadDrag);
            waveformHitTarget.addEventListener("pointercancel", finishPlayheadDrag);

            waveformHitTarget.addEventListener("contextmenu", (e) => {
                if (!state.selectedAsset || state.selectedAsset.type !== "audio") return;
                e.preventDefault();
                e.stopPropagation();
                const hasMarker = state.audioMarkerRatio !== null;
                const hasInOut = state.audioInRatio !== null || state.audioOutRatio !== null;
                const menuItems = [];
                if (hasMarker) menuItems.push({ label: "Clear Marker", action: clearAudioMarker });
                if (hasInOut) menuItems.push({ label: "Clear In and Out", action: clearAudioInOut });
                if (hasMarker && hasInOut) menuItems.push({ label: "Clear All", action: clearAllAudioMarks });
                if (menuItems.length === 0) return;
                openContextMenuAt(e.clientX, e.clientY, menuItems);
            });
        }

        if (dom.dockMarkerHead) {
            dom.dockMarkerHead.addEventListener("pointerdown", (e) => {
                if (e.button !== 0 || !state.selectedAsset || state.selectedAsset.type !== "audio") return;
                e.preventDefault();
                e.stopPropagation();
                panel.marks.setMarkerDrag(true);
                dom.dockMarkerHead.classList.add("is-dragging");
                try { dom.dockMarkerHead.setPointerCapture(e.pointerId); } catch (err) {}
                setAudioMarkerAt(computeWaveformRatioFromClientX(e.clientX), false);
                syncDockCurrentTimeDisplay(true);
            });

            dom.dockMarkerHead.addEventListener("pointermove", (e) => {
                if (!panel.marks.isDraggingMarkerHead) return;
                e.stopPropagation();
                setAudioMarkerAt(computeWaveformRatioFromClientX(e.clientX), false);
                syncDockCurrentTimeDisplay();
            });

            const finishMarkerHeadDrag = (e) => {
                if (!panel.marks.isDraggingMarkerHead) return;
                if (e && typeof e.stopPropagation === "function") e.stopPropagation();
                panel.marks.setMarkerDrag(false);
                dom.dockMarkerHead.classList.remove("is-dragging");
                try {
                    if (e && e.pointerId !== undefined && dom.dockMarkerHead.hasPointerCapture(e.pointerId)) {
                        dom.dockMarkerHead.releasePointerCapture(e.pointerId);
                    }
                } catch (err) {}
                syncDockCurrentTimeDisplay(true);
                persistCurrentAudioMarker(true);
            };

            dom.dockMarkerHead.addEventListener("pointerup", finishMarkerHeadDrag);
            dom.dockMarkerHead.addEventListener("pointercancel", finishMarkerHeadDrag);
            dom.dockMarkerHead.addEventListener("lostpointercapture", finishMarkerHeadDrag);
        }

        if (dom.dockInHandle) {
            dom.dockInHandle.addEventListener("pointerdown", (e) => {
                if (e.button !== 0 || !state.selectedAsset || state.selectedAsset.type !== "audio") return;
                e.preventDefault();
                e.stopPropagation();
                panel.marks.setInDrag(true);
                dom.dockInHandle.classList.add("is-dragging");
                try { dom.dockInHandle.setPointerCapture(e.pointerId); } catch (err) {}
                syncDockCurrentTimeDisplay(true);
            });

            dom.dockInHandle.addEventListener("pointermove", (e) => {
                if (!panel.marks.isDraggingInHandle) return;
                e.stopPropagation();
                const minGap = getMinAudioInOutRatioGap();
                const maxIn = state.audioOutRatio !== null ? Math.max(0, state.audioOutRatio - minGap) : Math.max(0, 1 - minGap);
                state.audioInRatio = Math.max(0, Math.min(maxIn, computeWaveformRatioFromClientX(e.clientX)));
                renderWaveformRangeAndMarker();
                syncDockCurrentTimeDisplay();
                if (state.selectedAsset) {
                    syncAudioCardInOutOverlay(state.selectedAsset.normPath, getCurrentAudioOriginalInOut());
                }
            });

            const finishInHandleDrag = (e) => {
                if (!panel.marks.isDraggingInHandle) return;
                if (e && typeof e.stopPropagation === "function") e.stopPropagation();
                panel.marks.setInDrag(false);
                dom.dockInHandle.classList.remove("is-dragging");
                try {
                    if (e && e.pointerId !== undefined && dom.dockInHandle.hasPointerCapture(e.pointerId)) {
                        dom.dockInHandle.releasePointerCapture(e.pointerId);
                    }
                } catch (err) {}
                syncDockCurrentTimeDisplay(true);
                persistCurrentAudioInOut(true);
            };

            dom.dockInHandle.addEventListener("pointerup", finishInHandleDrag);
            dom.dockInHandle.addEventListener("pointercancel", finishInHandleDrag);
            dom.dockInHandle.addEventListener("lostpointercapture", finishInHandleDrag);
        }

        if (dom.dockOutHandle) {
            dom.dockOutHandle.addEventListener("pointerdown", (e) => {
                if (e.button !== 0 || !state.selectedAsset || state.selectedAsset.type !== "audio") return;
                e.preventDefault();
                e.stopPropagation();
                panel.marks.setOutDrag(true);
                dom.dockOutHandle.classList.add("is-dragging");
                try { dom.dockOutHandle.setPointerCapture(e.pointerId); } catch (err) {}
                syncDockCurrentTimeDisplay(true);
            });

            dom.dockOutHandle.addEventListener("pointermove", (e) => {
                if (!panel.marks.isDraggingOutHandle) return;
                e.stopPropagation();
                const minGap = getMinAudioInOutRatioGap();
                const minOut = state.audioInRatio !== null ? Math.min(1, state.audioInRatio + minGap) : Math.min(1, minGap);
                state.audioOutRatio = Math.max(minOut, Math.min(1, computeWaveformRatioFromClientX(e.clientX)));
                renderWaveformRangeAndMarker();
                syncDockCurrentTimeDisplay();
                if (state.selectedAsset) {
                    syncAudioCardInOutOverlay(state.selectedAsset.normPath, getCurrentAudioOriginalInOut());
                }
            });

            const finishOutHandleDrag = (e) => {
                if (!panel.marks.isDraggingOutHandle) return;
                if (e && typeof e.stopPropagation === "function") e.stopPropagation();
                panel.marks.setOutDrag(false);
                dom.dockOutHandle.classList.remove("is-dragging");
                try {
                    if (e && e.pointerId !== undefined && dom.dockOutHandle.hasPointerCapture(e.pointerId)) {
                        dom.dockOutHandle.releasePointerCapture(e.pointerId);
                    }
                } catch (err) {}
                syncDockCurrentTimeDisplay(true);
                persistCurrentAudioInOut(true);
            };

            dom.dockOutHandle.addEventListener("pointerup", finishOutHandleDrag);
            dom.dockOutHandle.addEventListener("pointercancel", finishOutHandleDrag);
            dom.dockOutHandle.addEventListener("lostpointercapture", finishOutHandleDrag);
        }

        let isDraggingRangeGrabber = false;
        let grabStartX = 0;
        let grabStartIn = 0;
        let grabSpan = 0;
        if (dom.dockRangeGrabber) {
            dom.dockRangeGrabber.addEventListener("pointerdown", (e) => {
                if (e.button !== 0 || !state.selectedAsset || state.selectedAsset.type !== "audio") return;
                e.preventDefault();
                e.stopPropagation();
                isDraggingRangeGrabber = true;
                grabStartX = e.clientX;
                grabStartIn = state.audioInRatio !== null ? state.audioInRatio : 0;
                const grabStartOut = state.audioOutRatio !== null ? state.audioOutRatio : 1;
                grabSpan = Math.max(getMinAudioInOutRatioGap(), grabStartOut - grabStartIn);
                dom.dockRangeGrabber.classList.add("is-dragging");
                if (dom.dockWaveformTimeline) dom.dockWaveformTimeline.classList.add("is-grabbing");
                try { dom.dockRangeGrabber.setPointerCapture(e.pointerId); } catch (err) {}
            });

            dom.dockRangeGrabber.addEventListener("pointermove", (e) => {
                if (!isDraggingRangeGrabber || !dom.dockWaveformTimeline) return;
                e.stopPropagation();
                const rect = dom.dockWaveformTimeline.getBoundingClientRect();
                const deltaRatio = (e.clientX - grabStartX) / Math.max(1, rect.width);
                const newIn = Math.max(0, Math.min(1 - grabSpan, grabStartIn + deltaRatio));
                state.audioInRatio = newIn;
                state.audioOutRatio = Math.min(1, newIn + grabSpan);
                renderWaveformRangeAndMarker();
                if (state.selectedAsset) {
                    syncAudioCardInOutOverlay(state.selectedAsset.normPath, getCurrentAudioOriginalInOut());
                }
            });

            const finishRangeGrabDrag = (e) => {
                if (!isDraggingRangeGrabber) return;
                e.stopPropagation();
                isDraggingRangeGrabber = false;
                dom.dockRangeGrabber.classList.remove("is-dragging");
                if (dom.dockWaveformTimeline) dom.dockWaveformTimeline.classList.remove("is-grabbing");
                try {
                    if (e && e.pointerId !== undefined && dom.dockRangeGrabber.hasPointerCapture(e.pointerId)) {
                        dom.dockRangeGrabber.releasePointerCapture(e.pointerId);
                    }
                } catch (err) {}
                persistCurrentAudioInOut(true);
            };

            dom.dockRangeGrabber.addEventListener("pointerup", finishRangeGrabDrag);
            dom.dockRangeGrabber.addEventListener("pointercancel", finishRangeGrabDrag);
        }
    }

    function markDuringDrag() {
        playheadMarkedDuringDrag = true;
    }

    return { bindWaveformGestures, markDuringDrag };
};
