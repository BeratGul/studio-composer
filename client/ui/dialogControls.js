"use strict";
window.SCPanelFactories.modalEvents = function createModalEvents(panel) {
    const { dom } = panel;
    const {
        closeCategoryModal, selectPreviewStorageChoice, closePreviewStorageModal,
        closeConfirmModal, hasValidSaveName, syncTimelineSaveConfirmState, closeTimelineSaveModal,
        openResetConfirmModal
    } = panel.dialogs;

    function bindCategoryDialog() {
        dom.btnCancelCategoryModal.addEventListener("click", closeCategoryModal);
        dom.btnConfirmCategoryModal.addEventListener("click", () => {
            if (panel.dialogs.modalCallback) panel.dialogs.modalCallback(dom.categoryModalInput.value);
            closeCategoryModal();
        });
        dom.categoryModalInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                if (panel.dialogs.modalCallback) panel.dialogs.modalCallback(dom.categoryModalInput.value);
                closeCategoryModal();
            } else if (e.key === "Escape") {
                closeCategoryModal();
            }
        });

        if (dom.btnResetToDefault) {
            dom.btnResetToDefault.addEventListener("click", () => {
                openResetConfirmModal();
            });
        }
    }

    function bindModalControls() {
        if (dom.previewStorageModal) {
            const optionBtns = dom.previewStorageModal.querySelectorAll(".sc-storage-option");
            optionBtns.forEach((btn) => {
                btn.addEventListener("click", () => {
                    selectPreviewStorageChoice(btn.getAttribute("data-storage-choice"));
                });
                btn.addEventListener("dblclick", () => {
                    const cb = panel.dialogs.previewStorageCallback;
                    const chosen = btn.getAttribute("data-storage-choice") === "media_folder" ? "media_folder" : "local_cache";
                    closePreviewStorageModal();
                    if (typeof cb === "function") cb(chosen);
                });
            });
            dom.previewStorageModal.addEventListener("click", (e) => {
                if (e.target === dom.previewStorageModal) closePreviewStorageModal();
            });
        }
        if (dom.btnCancelPreviewStorageModal) {
            dom.btnCancelPreviewStorageModal.addEventListener("click", closePreviewStorageModal);
        }
        if (dom.btnConfirmPreviewStorageModal) {
            dom.btnConfirmPreviewStorageModal.addEventListener("click", () => {
                const cb = panel.dialogs.previewStorageCallback;
                const chosen = panel.dialogs.previewStorageSelectedChoice;
                closePreviewStorageModal();
                if (typeof cb === "function") cb(chosen);
            });
        }

        if (dom.timelineSaveModal) {
            dom.timelineSaveModal.addEventListener("click", (e) => {
                if (e.target === dom.timelineSaveModal) closeTimelineSaveModal(null);
            });
        }
        if (dom.btnCancelTimelineSaveModal) {
            dom.btnCancelTimelineSaveModal.addEventListener("click", () => closeTimelineSaveModal(null));
        }
        if (dom.btnConfirmTimelineSaveModal) {
            dom.btnConfirmTimelineSaveModal.addEventListener("click", () => {
                const val = dom.timelineSaveNameInput ? dom.timelineSaveNameInput.value.trim() : "";
                if (!hasValidSaveName(val)) return;
                closeTimelineSaveModal(val);
            });
        }
        if (dom.timelineSaveNameInput) {
            dom.timelineSaveNameInput.addEventListener("input", syncTimelineSaveConfirmState);
        }

        if (dom.scConfirmModal) {
            dom.scConfirmModal.addEventListener("click", (e) => {
                if (e.target === dom.scConfirmModal) closeConfirmModal(false);
            });
        }
        if (dom.btnCancelConfirmModal) {
            dom.btnCancelConfirmModal.addEventListener("click", () => closeConfirmModal(false));
        }
        if (dom.btnConfirmActionModal) {
            dom.btnConfirmActionModal.addEventListener("click", () => closeConfirmModal(true));
        }
    }

    return { bindCategoryDialog, bindModalControls };
};
