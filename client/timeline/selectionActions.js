"use strict";
window.SCPanelFactories.dock = function createDock(panel) {
    const { HOST_CTX, evalHostScript, safeParseHostJson } = panel.environment;
    const { state } = panel.model;
    const { dom } = panel;
    const { syncCustomFormIcons, showToast } = panel.ui;
    const { runPProCmd } = panel.premiere;
    const { saveConfig } = panel.config;
    const { videoPreviewAudio, stopVideoPreviewAudio } = panel.media;
    const { shouldAllowVideoAutoPlay } = panel.focus;
    const { rememberSelection } = panel.editor;
    const { clearPendingUnnestUndo, syncGridFooterActions, refreshTimelineSelectionSummary } = panel.selection;
    const { activity, isHostBusy, setAddingOverlay, waitForNextPaint } = panel.hostOps;
    const { placeAssetInHost } = panel.placement;

    function bindDockActions() {
        if (dom.chkAddSound) {
            dom.chkAddSound.addEventListener("change", () => {
                state.addSound = dom.chkAddSound.checked;
                syncCustomFormIcons();
                saveConfig();
                const selCard = dom.assetGrid.querySelector(".grid-view-item.grid-view-item_selected");
                if (selCard && state.selectedAsset && state.selectedAsset.containsAudio) {
                    const wantSound = Boolean(state.addSound);
                    if (selCard.dataset.webglPath && !selCard.dataset.webglFallback) {
                        if (wantSound && selCard.dataset.videoSrc && shouldAllowVideoAutoPlay()) {
                            videoPreviewAudio.src = selCard.dataset.videoSrc;
                            videoPreviewAudio.muted = false;
                            videoPreviewAudio.volume = 1.0;
                            videoPreviewAudio.play().catch(() => {});
                            if (panel.media.webglPreviewEngine) {
                                panel.media.webglPreviewEngine.setClock(selCard, () => (!videoPreviewAudio.paused && videoPreviewAudio.readyState >= 2) ? videoPreviewAudio.currentTime * 1000 : null);
                            }
                        } else {
                            stopVideoPreviewAudio();
                        }
                    } else {
                        const vid = selCard.querySelector("video");
                        if (vid) {
                            vid.muted = !wantSound;
                            vid.volume = wantSound ? 1.0 : 0;
                        }
                    }
                }
            });
        }

        if (dom.animatedFontTextInput) {
            dom.animatedFontTextInput.addEventListener("input", () => {
                state.animatedFontText = dom.animatedFontTextInput.value;
            });
            dom.animatedFontTextInput.addEventListener("keydown", (e) => {
                if (e.key === "Escape") {
                    e.stopPropagation();
                    dom.animatedFontTextInput.blur();
                }
            });
        }

        if (dom.animatedFontForm) {
            dom.animatedFontForm.addEventListener("submit", (e) => {
                e.preventDefault();
                if (state.selectedAsset) {
                    placeAssetInHost(state.selectedAsset);
                }
            });
        }

        dom.btnDockAdd.addEventListener("click", () => {
            if (state.selectedAsset) {
                placeAssetInHost(state.selectedAsset);
            }
        });

        async function runDuplicateSelection() {
            if (isHostBusy() || HOST_CTX.isAfterEffects || !window.__adobe_cep__) return;
            clearPendingUnnestUndo();
            activity.timelineOp = true;
            try {
                const r1 = JSON.parse(await evalHostScript("scDuplicateSelectionStep1()", 60000));
                if (!r1 || !r1.ok) {
                    showToast((r1 && r1.message) || "Duplicate failed.");
                    return;
                }
                await refreshTimelineSelectionSummary();
            } catch (err) {
                showToast("Duplicate failed: " + (err && err.message ? err.message : String(err)));
            } finally {
                activity.timelineOp = false;
            }
        }

        async function runUndoUnnest() {
            const pending = state.pendingUnnestUndo;
            if (isHostBusy() || !pending || HOST_CTX.isAfterEffects || !window.__adobe_cep__) return;
            activity.timelineOp = true;
            try {
                const res = safeParseHostJson(await evalHostScript(
                    `scUndoUnnest(${Number(pending.beforeUndoIdx)}, ${Number(pending.afterUndoIdx)}, ${Math.max(1, Number(pending.undoSteps) || 1)})`,
                    30000
                ));
                clearPendingUnnestUndo();
                await refreshTimelineSelectionSummary();
                if (!res || !res.ok) {
                    showToast((res && res.message) || "Undo un-nest failed.");
                    return;
                }
            } catch (err) {
                clearPendingUnnestUndo();
                showToast("Undo un-nest failed: " + (err && err.message ? err.message : String(err)));
            } finally {
                activity.timelineOp = false;
            }
        }

        async function runUnnestSelection() {
            const hasSelectedNest = Boolean(state.timelineSelInfo && state.timelineSelInfo.hasNestedSeq);
            if (state.pendingUnnestUndo && !hasSelectedNest) {
                return runUndoUnnest();
            }
            if (isHostBusy() || HOST_CTX.isAfterEffects || !window.__adobe_cep__) return;
            clearPendingUnnestUndo();
            activity.timelineOp = true;
            let step1Ok = false;
            try {
                setAddingOverlay(true, "Un-nesting...");
                await waitForNextPaint();
                const r1 = safeParseHostJson(await evalHostScript("scUnnestStep1()", 60000));
                if (!r1 || !r1.ok) {
                    showToast((r1 && r1.message) || "Un-nest preparation failed.");
                    return;
                }
                step1Ok = true;
                const shiftCount = Math.max(0, Number(r1.shiftCount) || 0);
                for (let sIdx = 0; sIdx < shiftCount; sIdx++) {
                    await runPProCmd("copy");
                    const rs1 = safeParseHostJson(await evalHostScript("scUnnestShiftStep1()", 30000));
                    if (!rs1 || !rs1.ok) {
                        await evalHostScript("scUnnestAbort()", 10000).catch(() => {});
                        showToast((rs1 && rs1.message) || "Un-nest layer shift failed.");
                        return;
                    }
                    await runPProCmd("paste");
                    const rs2 = safeParseHostJson(await evalHostScript("scUnnestShiftStep2()", 30000));
                    if (!rs2 || !rs2.ok) {
                        await evalHostScript("scUnnestAbort()", 10000).catch(() => {});
                        showToast((rs2 && rs2.message) || "Un-nest layer shift finalization failed.");
                        return;
                    }
                }
                const total = Math.max(1, Number(r1.total) || 1);
                let finalRes = null;
                for (let idx = 0; idx < total; idx++) {
                    await runPProCmd("copy");
                    const r2 = safeParseHostJson(await evalHostScript("scUnnestStep2()", 30000));
                    if (!r2 || !r2.ok) {
                        await evalHostScript("scUnnestAbort()", 10000).catch(() => {});
                        showToast((r2 && r2.message) || "Un-nest target prepare failed.");
                        return;
                    }
                    await runPProCmd("paste");
                    const hasMore = idx < total - 1;
                    const r3 = safeParseHostJson(await evalHostScript(hasMore ? "scUnnestStep3(true)" : "scUnnestStep3(false)", 60000));
                    if (!r3 || !r3.ok) {
                        await evalHostScript("scUnnestAbort()", 10000).catch(() => {});
                        showToast((r3 && r3.message) || "Un-nest finalization failed.");
                        return;
                    }
                    finalRes = r3;
                }
                step1Ok = false;
                if (finalRes && Number(finalRes.undoSteps) > 0 && finalRes.postSig) {
                    state.pendingUnnestUndo = {
                        beforeUndoIdx: Number(finalRes.beforeUndoIdx),
                        afterUndoIdx: Number(finalRes.afterUndoIdx),
                        undoSteps: Number(finalRes.undoSteps),
                        postSig: String(finalRes.postSig)
                    };
                    rememberSelection(finalRes.postSig);
                } else {
                    state.pendingUnnestUndo = null;
                }
                await refreshTimelineSelectionSummary();
                syncGridFooterActions();
            } catch (err) {
                if (step1Ok) {
                    await evalHostScript("scUnnestAbort()", 10000).catch(() => {});
                }
                showToast("Un-nest failed: " + (err && err.message ? err.message : String(err)));
            } finally {
                setAddingOverlay(false);
                activity.timelineOp = false;
            }
        }

        if (dom.btnDockDuplicate) {
            dom.btnDockDuplicate.addEventListener("click", runDuplicateSelection);
        }
        if (dom.btnDockUnnest) {
            dom.btnDockUnnest.addEventListener("click", runUnnestSelection);
        }
    }

    return { bindDockActions };
};
