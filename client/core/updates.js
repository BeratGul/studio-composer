"use strict";
window.SCPanelFactories.updates = function createUpdates(panel) {
    const { hasNode, EXT_ROOT_DIR } = panel.environment;
    const { state } = panel.model;
    const { dom } = panel;
    const { showToast } = panel.ui;
    const { saveConfig } = panel.config;

    // ================= GITHUB / CLOUD UPDATE CHECKER =================
    let latestUpdateInfo = null;
    let updateCheckInFlight = false;
    let lastUpdateCheckMs = 0;
    const UPDATE_CHECK_COOLDOWN_MS = 15 * 60 * 1000;

    function syncUpdatePrefsUI() {
        const checker = window.SCUpdateChecker;
        const local = checker && typeof checker.getLocalBuildInfo === "function"
            ? checker.getLocalBuildInfo(EXT_ROOT_DIR)
            : { version: "1.0.0", commit: "" };
        if (dom.updateVersionValue) {
            dom.updateVersionValue.textContent = local.commit
                ? `v${local.version} (${local.commit.slice(0, 7)})`
                : `v${local.version}`;
        }
        if (!dom.updateStatusHint) return;
        if (updateCheckInFlight) {
            dom.updateStatusHint.textContent = "Checking for updates...";
        } else if (latestUpdateInfo && latestUpdateInfo.ok && latestUpdateInfo.hasUpdate) {
            const detail = latestUpdateInfo.label ? ` (${latestUpdateInfo.label})` : "";
            dom.updateStatusHint.textContent = `Update available${detail}.`;
        } else if (latestUpdateInfo && latestUpdateInfo.ok) {
            dom.updateStatusHint.textContent = "You're up to date.";
        } else if (latestUpdateInfo && latestUpdateInfo.error) {
            dom.updateStatusHint.textContent = `Could not check (${latestUpdateInfo.error}).`;
        } else {
            dom.updateStatusHint.textContent = "Not checked yet.";
        }
    }

    function renderUpdateBanner() {
        if (!dom.updateBanner || !dom.updateBannerText) return;
        const info = latestUpdateInfo;
        const dismissed = Boolean(info && info.updateKey && state.dismissedUpdateKey === info.updateKey);
        if (!info || !info.ok || !info.hasUpdate || dismissed) {
            dom.updateBanner.classList.add("hidden");
            return;
        }
        const suffix = info.label ? ` · ${info.label}` : "";
        dom.updateBannerText.textContent = `Update available${suffix}`;
        dom.updateBannerText.title = info.summary || `Update available${suffix}`;
        dom.updateBanner.classList.remove("hidden");
    }

    async function runUpdateCheck(opts) {
        const manual = Boolean(opts && opts.manual);
        const checker = window.SCUpdateChecker;
        if (!hasNode || !checker || typeof checker.checkForUpdates !== "function") return null;
        if (updateCheckInFlight) return latestUpdateInfo;
        const now = Date.now();
        if (!manual && lastUpdateCheckMs > 0 && (now - lastUpdateCheckMs) < UPDATE_CHECK_COOLDOWN_MS) {
            return latestUpdateInfo;
        }
        updateCheckInFlight = true;
        if (dom.btnCheckUpdatesNow) dom.btnCheckUpdatesNow.disabled = true;
        syncUpdatePrefsUI();
        try {
            const res = await checker.checkForUpdates({ extRoot: EXT_ROOT_DIR });
            latestUpdateInfo = res;
            lastUpdateCheckMs = Date.now();
            if (manual && res && res.ok && res.hasUpdate && res.updateKey === state.dismissedUpdateKey) {
                // Explicit manual check re-surfaces a previously dismissed update
                state.dismissedUpdateKey = "";
                saveConfig("prefs");
            }
            renderUpdateBanner();
            if (manual) {
                if (res && res.ok && res.hasUpdate) showToast(`Update available (${res.label || "new version"})`);
                else if (res && res.ok) showToast("Studio Composer is up to date");
                else showToast("Could not check for updates");
            }
            return res;
        } catch (err) {
            latestUpdateInfo = { ok: false, hasUpdate: false, error: err && err.message ? err.message : String(err) };
            return latestUpdateInfo;
        } finally {
            updateCheckInFlight = false;
            if (dom.btnCheckUpdatesNow) dom.btnCheckUpdatesNow.disabled = false;
            syncUpdatePrefsUI();
        }
    }

    function scheduleStartupUpdateCheck() {
        if (!hasNode || !state.checkUpdatesOnStartup) return;
        setTimeout(() => {
            if (state.checkUpdatesOnStartup) runUpdateCheck({ manual: false });
        }, 2500);
    }

    return { syncUpdatePrefsUI, runUpdateCheck, scheduleStartupUpdateCheck,
        get latestUpdateInfo() { return latestUpdateInfo; }
    };
};
