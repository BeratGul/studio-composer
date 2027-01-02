"use strict";
window.SCPanelFactories.dialogs = function createDialogs(panel) {
    const { state } = panel.model;
    const { dom } = panel;
    const { showToast } = panel.ui;
    const { saveConfig } = panel.config;

    let modalCallback = null;

    function openCategoryModal(titleText, initialValue, onConfirm) {
        dom.categoryModalTitle.textContent = titleText;
        dom.categoryModalInput.value = initialValue || "";
        modalCallback = onConfirm;
        dom.categoryModal.classList.remove("hidden");
        setTimeout(() => dom.categoryModalInput.focus(), 20);
    }

    function closeCategoryModal() {
        dom.categoryModal.classList.add("hidden");
        modalCallback = null;
    }

    let previewStorageCallback = null;
    let previewStorageSelectedChoice = "local_cache";

    function selectPreviewStorageChoice(choice) {
        const normalized = choice === "media_folder" ? "media_folder" : "local_cache";
        previewStorageSelectedChoice = normalized;
        if (!dom.previewStorageModal) return;
        const cards = dom.previewStorageModal.querySelectorAll(".sc-storage-option");
        cards.forEach((btn) => {
            const isSel = btn.getAttribute("data-storage-choice") === normalized;
            btn.classList.toggle("sc-storage-option_selected", isSel);
            btn.setAttribute("aria-checked", isSel ? "true" : "false");
        });
    }

    function openPreviewStorageModal(onConfirm) {
        if (!dom.previewStorageModal) {
            if (typeof onConfirm === "function") onConfirm(state.previewSaveLocation || "local_cache");
            return;
        }
        previewStorageCallback = onConfirm;
        selectPreviewStorageChoice(state.previewSaveLocation === "media_folder" ? "media_folder" : "local_cache");
        dom.previewStorageModal.classList.remove("hidden");
        setTimeout(() => {
            if (dom.btnConfirmPreviewStorageModal && typeof dom.btnConfirmPreviewStorageModal.focus === "function") {
                dom.btnConfirmPreviewStorageModal.focus();
            }
        }, 20);
    }

    function closePreviewStorageModal() {
        if (dom.previewStorageModal) {
            dom.previewStorageModal.classList.add("hidden");
        }
        previewStorageCallback = null;
    }

    let timelineSaveModalResolver = null;
    let timelineSavePrevFocus = null;
    let confirmModalResolver = null;
    let confirmModalPrevFocus = null;

    function isAnyModalOpen() {
        return Boolean(
            (dom.scConfirmModal && !dom.scConfirmModal.classList.contains("hidden")) ||
            (dom.timelineSaveModal && !dom.timelineSaveModal.classList.contains("hidden")) ||
            (dom.previewStorageModal && !dom.previewStorageModal.classList.contains("hidden")) ||
            (dom.categoryModal && !dom.categoryModal.classList.contains("hidden")) ||
            document.querySelector(".color-picker-modal")
        );
    }

    function closeConfirmModal(confirmed) {
        if (dom.scConfirmModal) {
            dom.scConfirmModal.classList.add("hidden");
        }
        const prevFocus = confirmModalPrevFocus;
        confirmModalPrevFocus = null;
        if (prevFocus && prevFocus.isConnected && typeof prevFocus.focus === "function") {
            try { prevFocus.focus(); } catch (_) {}
        }
        const resolver = confirmModalResolver;
        confirmModalResolver = null;
        if (typeof resolver === "function") {
            resolver(Boolean(confirmed));
        }
    }

    function openConfirmModal(opts) {
        if (!dom.scConfirmModal) {
            return Promise.resolve(false);
        }
        if (confirmModalResolver) {
            closeConfirmModal(false);
        }
        const o = opts || {};
        return new Promise((resolve) => {
            confirmModalPrevFocus = document.activeElement;
            confirmModalResolver = resolve;
            if (dom.scConfirmTitle) dom.scConfirmTitle.textContent = String(o.title || "Confirm Action");
            if (dom.scConfirmMessage) dom.scConfirmMessage.textContent = String(o.message || "");
            if (dom.btnConfirmActionModal) {
                dom.btnConfirmActionModal.textContent = String(o.confirmText || "Confirm");
                dom.btnConfirmActionModal.classList.toggle("button-danger", o.danger !== false);
            }
            dom.scConfirmModal.classList.remove("hidden");
            // Focus Cancel synchronously so no 20ms window allows Space/Enter on the trigger behind the modal
            if (dom.btnCancelConfirmModal && typeof dom.btnCancelConfirmModal.focus === "function") {
                dom.btnCancelConfirmModal.focus();
            }
        });
    }

    function hasValidSaveName(raw) {
        const cleaned = String(raw || "")
            .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
            .replace(/\s+/g, " ")
            .replace(/^[.\s]+|[.\s]+$/g, "");
        return cleaned.length > 0;
    }

    function syncTimelineSaveConfirmState() {
        if (!dom.btnConfirmTimelineSaveModal || !dom.timelineSaveNameInput) return;
        dom.btnConfirmTimelineSaveModal.disabled = !hasValidSaveName(dom.timelineSaveNameInput.value);
    }

    function closeTimelineSaveModal(chosenName) {
        if (dom.timelineSaveModal) {
            dom.timelineSaveModal.classList.add("hidden");
        }
        const prevFocus = timelineSavePrevFocus;
        timelineSavePrevFocus = null;
        if (prevFocus && prevFocus.isConnected && typeof prevFocus.focus === "function") {
            try { prevFocus.focus(); } catch (_) {}
        }
        const resolver = timelineSaveModalResolver;
        timelineSaveModalResolver = null;
        if (typeof resolver === "function") {
            resolver(chosenName && hasValidSaveName(chosenName) ? String(chosenName).trim() : null);
        }
    }

    function promptTimelineSaveNameModal({ defaultName, clipCount, isMogrt }) {
        const cleanDefault = (window.SCTimelineSaver && typeof window.SCTimelineSaver.sanitizeElementBaseName === "function")
            ? window.SCTimelineSaver.sanitizeElementBaseName(defaultName)
            : (String(defaultName || "").trim() || "Timeline Element");
        if (!dom.timelineSaveModal || !dom.timelineSaveNameInput) {
            return Promise.resolve(cleanDefault);
        }
        if (timelineSaveModalResolver) {
            closeTimelineSaveModal(null);
        }
        return new Promise((resolve) => {
            timelineSavePrevFocus = document.activeElement;
            timelineSaveModalResolver = resolve;
            if (dom.timelineSaveSubtitle) {
                dom.timelineSaveSubtitle.textContent = isMogrt
                    ? "Motion Graphics Template (.mogrt)"
                    : (clipCount > 1 ? `${clipCount} timeline clips` : "1 timeline clip");
            }
            dom.timelineSaveNameInput.value = cleanDefault;
            syncTimelineSaveConfirmState();
            dom.timelineSaveModal.classList.remove("hidden");
            setTimeout(() => {
                if (dom.timelineSaveNameInput && !dom.timelineSaveModal.classList.contains("hidden")) {
                    dom.timelineSaveNameInput.focus();
                    dom.timelineSaveNameInput.select();
                }
            }, 20);
        });
    }

    async function openResetConfirmModal() {
        const confirmed = await openConfirmModal({
            title: "Restore Asset Pack?",
            message: 'All hidden Asset Pack categories, folders and items will come back. Your own files in "My Library" won\'t change.',
            confirmText: "Restore",
            danger: false
        });
        if (confirmed) performResetToDefault();
    }

    function performResetToDefault() {
        if (window.SCCategoryTreeState && typeof window.SCCategoryTreeState.resetToDefault === "function") {
            window.SCCategoryTreeState.resetToDefault(state);
        } else {
            state.hiddenPrepackagedCategories = [];
            state.hiddenPrepackagedSubfolders = [];
            state.hiddenPrepackagedItems = [];
        }
        panel.prefs.syncHiddenAssetPackCount();
        saveConfig();
        panel.scan.scanAllLibraryFolders();
        showToast("Asset Pack restored to default");
    }

    return {
        openCategoryModal, closeCategoryModal, selectPreviewStorageChoice, openPreviewStorageModal,
        closePreviewStorageModal, isAnyModalOpen, closeConfirmModal, openConfirmModal,
        hasValidSaveName, syncTimelineSaveConfirmState, closeTimelineSaveModal,
        promptTimelineSaveNameModal, openResetConfirmModal,
        get modalCallback() { return modalCallback; },
        get previewStorageCallback() { return previewStorageCallback; },
        get previewStorageSelectedChoice() { return previewStorageSelectedChoice; }
    };
};
