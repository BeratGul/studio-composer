"use strict";
window.SCPanelFactories.prefs = function createPrefs(panel) {
    const { state } = panel.model;
    const { dom } = panel;
    const { updateStorageStats } = panel.storage;

    // ================= NAVIGATION & EVENT LISTENERS =================
    let activePrefsTab = "general";

    function setActivePreferencesTab(tabKey) {
        if (!dom.viewSettings) return;
        activePrefsTab = tabKey || "general";
        dom.viewSettings.querySelectorAll(".prefs-nav-item").forEach((btn) => {
            const on = btn.getAttribute("data-prefs-tab") === activePrefsTab;
            btn.classList.toggle("prefs-nav-item_active", on);
            btn.setAttribute("aria-selected", String(on));
            btn.tabIndex = on ? 0 : -1;
        });
        dom.viewSettings.querySelectorAll(".prefs-pane").forEach((pane) => {
            pane.classList.toggle("hidden", pane.getAttribute("data-prefs-pane") !== activePrefsTab);
        });
        const content = dom.viewSettings.querySelector(".prefs-content");
        if (content) content.scrollTop = 0;
        if (activePrefsTab === "storage") updateStorageStats();
    }

    function syncPrefsHints() {
        if (!dom.viewSettings) return;
        dom.viewSettings.querySelectorAll("[data-hint-for]").forEach((el) => {
            const sel = dom.viewSettings.querySelector(`input[name="${el.getAttribute("data-hint-for")}"]:checked`);
            el.textContent = sel ? sel.getAttribute("data-hint") : "";
        });
    }

    function syncHiddenAssetPackCount() {
        const el = document.getElementById("hiddenAssetPackCount");
        if (!el) return;
        const n = [state.hiddenPrepackagedCategories, state.hiddenPrepackagedSubfolders, state.hiddenPrepackagedItems]
            .reduce((sum, list) => sum + (list || []).length, 0);
        el.textContent = n > 0 ? `${n} hidden` : "";
    }

    function syncIgnoreResetState() {
        if (dom.btnWatchIgnoreReset && window.SCWatcher) {
            dom.btnWatchIgnoreReset.disabled = state.watchIgnorePatterns === window.SCWatcher.DEFAULT_IGNORE_PATTERNS;
        }
    }

    return { setActivePreferencesTab, syncPrefsHints, syncHiddenAssetPackCount, syncIgnoreResetState,
        get activePrefsTab() { return activePrefsTab; }
    };
};
