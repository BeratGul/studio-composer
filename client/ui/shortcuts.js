"use strict";
window.SCPanelFactories.shortcuts = function createShortcuts(panel) {
    const { state } = panel.model;
    const { dom } = panel;
    const { previewAudio, getAudioResumeStartRatio, startAudioPreview, stopAudioPreview } = panel.playback;
    const { setAudioMarkerAt, setAudioInAt, setAudioOutAt } = panel.marks;
    const {
        selectPreviewStorageChoice, closePreviewStorageModal, closeConfirmModal, hasValidSaveName,
        closeTimelineSaveModal
    } = panel.dialogs;
    const { deleteSelectedTreeNodes } = panel.removal;
    const { getAssetTreeFileKey } = panel.catalog;
    const { startInlineRename, startInlineCardRename } = panel.rename;
    const { closeSettingsScreen } = panel.editor;
    const { isHostBusy } = panel.hostOps;
    const { hideContextMenu } = panel.menus;
    const { closeAllVariantDropdowns } = panel.grid;

    function bindShortcuts() {
        window.addEventListener("keydown", (e) => {
            if (document.querySelector(".color-picker-modal")) return;
            if (dom.scConfirmModal && !dom.scConfirmModal.classList.contains("hidden")) {
                if (e.key === "Escape") {
                    e.preventDefault();
                    closeConfirmModal(false);
                } else if (e.key === "Tab") {
                    e.preventDefault();
                    const nextBtn = (document.activeElement === dom.btnCancelConfirmModal)
                        ? dom.btnConfirmActionModal
                        : dom.btnCancelConfirmModal;
                    if (nextBtn && typeof nextBtn.focus === "function") nextBtn.focus();
                }
                return;
            }
            if (dom.categoryModal && !dom.categoryModal.classList.contains("hidden")) return;
            if (dom.timelineSaveModal && !dom.timelineSaveModal.classList.contains("hidden")) {
                if (e.key === "Escape") {
                    e.preventDefault();
                    closeTimelineSaveModal(null);
                } else if (e.key === "Enter" && document.activeElement !== dom.btnCancelTimelineSaveModal) {
                    e.preventDefault();
                    const val = dom.timelineSaveNameInput ? dom.timelineSaveNameInput.value.trim() : "";
                    if (hasValidSaveName(val)) closeTimelineSaveModal(val);
                }
                return;
            }
            if (dom.previewStorageModal && !dom.previewStorageModal.classList.contains("hidden")) {
                if (e.key === "Escape") {
                    e.preventDefault();
                    closePreviewStorageModal();
                } else if (e.key === "Enter") {
                    e.preventDefault();
                    const cb = panel.dialogs.previewStorageCallback;
                    const chosen = panel.dialogs.previewStorageSelectedChoice;
                    closePreviewStorageModal();
                    if (typeof cb === "function") cb(chosen);
                } else if (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight") {
                    e.preventDefault();
                    selectPreviewStorageChoice(panel.dialogs.previewStorageSelectedChoice === "local_cache" ? "media_folder" : "local_cache");
                }
                return;
            }
            if (state.editingNodeKey) return;
            if (dom.viewSettings && !dom.viewSettings.classList.contains("hidden")) {
                if (e.key === "Escape") {
                    e.preventDefault();
                    closeSettingsScreen();
                }
                return;
            }
            const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : "";
            const inputType = tag === "input" ? String(e.target.type || "text").toLowerCase() : "";
            const isTextEntry = tag === "textarea" || tag === "select" || (tag === "input" && !["range", "checkbox", "radio", "button"].includes(inputType));
            if (isTextEntry) return;

            if (e.key === "Escape" && state.variantsOpenNormPath) {
                e.preventDefault();
                state.variantsOpenNormPath = null;
                closeAllVariantDropdowns(null);
                return;
            }

            // All Browse-only shortcuts (Space/M/I/O/F2/Delete) must never fire while on Edit tab or during active host ops
            if (state.activeMainTab !== "browse" || isHostBusy()) return;

            if (e.code === "Space" && !e.ctrlKey && !e.metaKey && !e.altKey) {
                if (state.selectedAsset && state.selectedAsset.type === "audio") {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!previewAudio.paused) {
                        stopAudioPreview();
                    } else {
                        const card = dom.assetGrid.querySelector(".grid-view-item.grid-view-item_selected");
                        startAudioPreview(state.selectedAsset, card, getAudioResumeStartRatio());
                    }
                }
                return;
            }

            if (
                state.selectedAsset &&
                state.selectedAsset.type === "audio" &&
                !e.ctrlKey &&
                !e.metaKey &&
                !e.altKey
            ) {
                if (e.code === "KeyM") {
                    e.preventDefault();
                    panel.waveformDrag.markDuringDrag();
                    setAudioMarkerAt(state.audioPlayheadRatio);
                    return;
                }
                if (e.code === "KeyI") {
                    e.preventDefault();
                    panel.waveformDrag.markDuringDrag();
                    setAudioInAt(state.audioPlayheadRatio);
                    return;
                }
                if (e.code === "KeyO") {
                    e.preventDefault();
                    panel.waveformDrag.markDuringDrag();
                    setAudioOutAt(state.audioPlayheadRatio);
                    return;
                }
            }

            if (e.key === "F2" || e.keyCode === 113) {
                if (state.selectedTreeFileKey) {
                    if (state.selectedTreeFileKey.startsWith("cat_ap_")) return;
                    e.preventDefault();
                    startInlineRename(state.selectedTreeFileKey, false);
                    return;
                }
                if (state.selectedAsset) {
                    if (state.selectedAsset.isAssetPackItem) return;
                    const treeFileKey = getAssetTreeFileKey(state.selectedAsset);
                    if (!treeFileKey || treeFileKey.startsWith("cat_ap_")) return;
                    e.preventDefault();
                    startInlineCardRename(state.selectedAsset, treeFileKey);
                    return;
                }
                const targetKey = state.selectedNodeId;
                if (!targetKey) return;
                if (targetKey.startsWith("cat_") && !targetKey.includes("::")) {
                    const cat = state.categories.find((c) => c.id === targetKey);
                    const canRename = window.SCCategoryTreeState
                        ? window.SCCategoryTreeState.canRenameCategory(cat || targetKey)
                        : Boolean(cat && !cat.isAssetPack && targetKey !== "cat_mylibrary");
                    if (!canRename) return;
                } else if (targetKey.startsWith("cat_ap_")) {
                    return;
                }
                e.preventDefault();
                startInlineRename(targetKey, false);
            } else if (e.key === "Delete" || e.key === "Backspace") {
                let targetKey = state.selectedTreeFileKey;
                if (!targetKey && state.selectedAsset) {
                    targetKey = getAssetTreeFileKey(state.selectedAsset);
                }
                if (!targetKey) {
                    targetKey = state.selectedNodeId;
                }
                if (!targetKey) return;
                if (targetKey === "cat_mylibrary" || (window.SCCategoryTreeState && window.SCCategoryTreeState.isProtectedCategory(targetKey))) {
                    return;
                }
                e.preventDefault();
                deleteSelectedTreeNodes(targetKey);
            }
        });

        window.addEventListener("click", () => hideContextMenu());
    }

    return { bindShortcuts };
};
