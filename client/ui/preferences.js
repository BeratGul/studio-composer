"use strict";
window.SCPanelFactories.preferences = function createPreferences(panel) {
    const {
        hasNode, fs, path, childProcess, APP_DATA_DIR, LOCAL_PREVIEWS_DIR, MOGRT_THUMBS_DIR,
        VIDEO_THUMBS_DIR, EXT_ROOT_DIR, AE_EXTRACTED_DIR, PATCHED_MOGRT_CACHE_DIR,
        LOCAL_WAVEFORM_CACHE_PATH, LEGACY_WAVEFORM_CACHE_PATH, evalHostScript
    } = panel.environment;
    const { state } = panel.model;
    const { dom } = panel;
    const { syncCustomFormIcons, showToast } = panel.ui;
    const { isPreinstalledAssetsPath } = panel.templates;
    const { saveConfig } = panel.config;
    const { removeMediaFolderPreviewDirs, ensureWaveformCacheLoaded, flushWaveformCacheToDisk } = panel.waveformCache;
    const { waveformPending, failedWaveforms } = panel.waveforms;
    const { getRenderedAudioDir } = panel.audioRender;
    const { applyPreviewVolume, syncPreviewVolumeVisuals } = panel.playback;
    const { mogrtPreviewMemo, failedVideoThumbs } = panel.thumbnails;
    const { isPanelActive, stopAllPreviews, resumeAllVideoPreviews } = panel.focus;
    const { updateStorageStats, clearPatchedMogrtCache, cleanRenderedAudioFiles } = panel.storage;
    const { renderAssetGrid } = panel.grid;
    const { renderActiveLabelFilters, applyFiltersAndRenderGrid } = panel.filter;
    const { scanAllLibraryFolders } = panel.scan;
    const { syncIgnoreResetState } = panel.prefs;
    const { syncPastedImagePrefsUI } = panel.clipboard;
    const { applyWatchChange, setFolderWatched } = panel.watcher;
    const { runUpdateCheck } = panel.updates;
    const { revealInExplorer } = panel.menus;

    function applyLoadedPreferences() {
        if (dom.chkAddSound) dom.chkAddSound.checked = state.addSound;
        dom.gridZoomSlider.value = String(state.gridScale);
        dom.previewVolumeSlider.value = String(Math.round(state.previewVolume * 100));
        dom.chkStopPreviewInactive.checked = state.stopPreviewOnBlur;
        if (dom.chkShowFolderHeaders) dom.chkShowFolderHeaders.checked = state.showFolderHeaders;
        if (dom.chkFavoritesOnTop) dom.chkFavoritesOnTop.checked = state.favoritesOnTop;
        if (dom.chkAutoSwitchTabs) dom.chkAutoSwitchTabs.checked = state.autoSwitchTabs;
        if (dom.chkApplyVolumeOnAdd) dom.chkApplyVolumeOnAdd.checked = state.applyVolumeOnAdd;
        if (dom.chkDynamicWaveformVolume) dom.chkDynamicWaveformVolume.checked = state.dynamicWaveformVolume;
        if (dom.chkAddFromMarker) dom.chkAddFromMarker.checked = state.addFromMarker;
        if (dom.chkPasterEnabled) dom.chkPasterEnabled.checked = state.pasterEnabled;
        if (dom.chkPasterShowToasts) dom.chkPasterShowToasts.checked = state.pasterShowToasts;
        if (dom.chkPasterUseEpr) dom.chkPasterUseEpr.checked = state.pasterUseEpr;
        if (dom.chkPasterCopySelectedLayers) dom.chkPasterCopySelectedLayers.checked = state.pasterCopySelectedLayers;
        if (dom.chkWatchBrowseFolders) dom.chkWatchBrowseFolders.checked = state.watchBrowseFolders;
        if (dom.chkAutoWatchNewFolders) dom.chkAutoWatchNewFolders.checked = state.autoWatchNewFolders;
        if (dom.chkWatchShowToasts) dom.chkWatchShowToasts.checked = state.watchShowToasts;
        if (dom.chkCheckUpdates) dom.chkCheckUpdates.checked = state.checkUpdatesOnStartup;
        if (dom.watchIgnorePatternsInput) dom.watchIgnorePatternsInput.value = state.watchIgnorePatterns;
        dom.radioPreviewMediaFolder.checked = state.previewSaveLocation === "media_folder";
        dom.radioPreviewLocalCache.checked = state.previewSaveLocation === "local_cache";
        dom.radioFootageCopy.checked = state.footageSaveMode === "copy_to_project";
        dom.radioFootageLink.checked = state.footageSaveMode === "link_original";
        syncPastedImagePrefsUI();
        const rr = { local_cache: "radioRenderLocal", media_folder: "radioRenderMedia", project_folder: "radioRenderProject" };
        for (const k of Object.keys(rr)) {
            const el = document.getElementById(rr[k]);
            if (el) el.checked = state.renderedAudioLocation === k;
        }
        applyPreviewVolume();
        renderActiveLabelFilters();
    }

    const INDEX_KEYS = new Set([
        "categories", "categoryOrder", "virtualSubfoldersMap", "folderDirectFilesMap",
        "excludedSubdirsMap", "excludedFilesMap", "customSubdirOrder", "customNodeNames",
        "hiddenPrepackagedCategories", "hiddenPrepackagedSubfolders", "hiddenPrepackagedItems"
    ]);
    const VIEW_KEYS = new Set([
        "favorites", "favoritesOnTop", "showFolderHeaders", "focusedNodeId", "nodeLabels",
        "filterLabelColors", "audioMarkersMap", "audioInOutMap"
    ]);

    function applyRemoteChanges(keys) {
        // Rendering external changes must not trigger the local save handlers.
        applyLoadedPreferences();
        syncCustomFormIcons();
        if (keys.includes("gridScale")) {
            panel.grid.applyZoomScale(state.gridScale);
            panel.grid.ensureVisibleGridBatches();
        }
        const watchChanged = keys.some(k => k.startsWith("watch") || k === "unwatchedFolders");
        if (keys.some(k => INDEX_KEYS.has(k))) {
            scanAllLibraryFolders(null, false, { preserveScroll: true });
        } else {
            if (watchChanged) panel.watcher.syncWatchManagerFromState();
            if (keys.some(k => VIEW_KEYS.has(k))) {
                panel.tree.renderFolderTree();
                applyFiltersAndRenderGrid({ preserveScroll: true });
            }
        }
        if (watchChanged) panel.watcher.renderWatchSettingsUI();
    }

    function bindPreferences() {
        // Settings Screen Controls
        dom.chkStopPreviewInactive.addEventListener("change", () => {
            state.stopPreviewOnBlur = dom.chkStopPreviewInactive.checked;
            syncCustomFormIcons();
            saveConfig("prefs");
            if (state.stopPreviewOnBlur && !isPanelActive()) {
                stopAllPreviews();
            } else if (!state.stopPreviewOnBlur) {
                resumeAllVideoPreviews();
            }
        });

        if (dom.chkShowFolderHeaders) {
            dom.chkShowFolderHeaders.addEventListener("change", () => {
                state.showFolderHeaders = dom.chkShowFolderHeaders.checked;
                syncCustomFormIcons();
                saveConfig("prefs");
                applyFiltersAndRenderGrid();
            });
        }

        if (dom.chkFavoritesOnTop) {
            dom.chkFavoritesOnTop.addEventListener("change", () => {
                state.favoritesOnTop = dom.chkFavoritesOnTop.checked;
                syncCustomFormIcons();
                saveConfig("prefs");
                applyFiltersAndRenderGrid();
            });
        }

        if (dom.chkAutoSwitchTabs) {
            dom.chkAutoSwitchTabs.addEventListener("change", () => {
                state.autoSwitchTabs = dom.chkAutoSwitchTabs.checked;
                syncCustomFormIcons();
                saveConfig("prefs");
            });
        }

        if (dom.chkApplyVolumeOnAdd) {
            dom.chkApplyVolumeOnAdd.addEventListener("change", () => {
                state.applyVolumeOnAdd = dom.chkApplyVolumeOnAdd.checked;
                syncCustomFormIcons();
                saveConfig("prefs");
            });
        }

        if (dom.chkDynamicWaveformVolume) {
            dom.chkDynamicWaveformVolume.addEventListener("change", () => {
                state.dynamicWaveformVolume = dom.chkDynamicWaveformVolume.checked;
                syncCustomFormIcons();
                syncPreviewVolumeVisuals();
                saveConfig("prefs");
            });
        }

        if (dom.chkAddFromMarker) {
            dom.chkAddFromMarker.addEventListener("change", () => {
                state.addFromMarker = dom.chkAddFromMarker.checked;
                syncCustomFormIcons();
                saveConfig("prefs");
            });
        }

        dom.radioPreviewMediaFolder.addEventListener("change", () => {
            if (dom.radioPreviewMediaFolder.checked) {
                state.previewSaveLocation = "media_folder";
                syncCustomFormIcons();
                saveConfig("prefs");
                ensureWaveformCacheLoaded();
                flushWaveformCacheToDisk();
                updateStorageStats();
                showToast("Previews will be saved where media is located");
            }
        });

        dom.radioPreviewLocalCache.addEventListener("change", async () => {
            if (dom.radioPreviewLocalCache.checked) {
                state.previewSaveLocation = "local_cache";
                syncCustomFormIcons();
                saveConfig("prefs");
                ensureWaveformCacheLoaded();
                const destination = await flushWaveformCacheToDisk();
                if (state.previewSaveLocation !== "local_cache") return;
                if (destination === "local_cache") removeMediaFolderPreviewDirs();
                updateStorageStats();
                showToast(destination === "local_cache"
                    ? "Previews will be saved in local cache folder"
                    : "Could not transfer previews. Existing media caches were kept.");
            }
        });

        dom.radioFootageCopy.addEventListener("change", () => {
            if (dom.radioFootageCopy.checked) {
                state.footageSaveMode = "copy_to_project";
                syncCustomFormIcons();
                saveConfig("prefs");
            }
        });

        dom.radioFootageLink.addEventListener("change", () => {
            if (dom.radioFootageLink.checked) {
                state.footageSaveMode = "link_original";
                syncCustomFormIcons();
                saveConfig("prefs");
            }
        });

        if (dom.chkPasterEnabled) {
            dom.chkPasterEnabled.addEventListener("change", () => {
                state.pasterEnabled = dom.chkPasterEnabled.checked;
                syncPastedImagePrefsUI();
                saveConfig("prefs");
            });
        }
        if (dom.chkPasterShowToasts) {
            dom.chkPasterShowToasts.addEventListener("change", () => {
                state.pasterShowToasts = dom.chkPasterShowToasts.checked;
                saveConfig("prefs");
            });
        }
        if (dom.chkPasterUseEpr) {
            dom.chkPasterUseEpr.addEventListener("change", () => {
                state.pasterUseEpr = dom.chkPasterUseEpr.checked;
                saveConfig("prefs");
            });
        }
        if (dom.chkPasterCopySelectedLayers) {
            dom.chkPasterCopySelectedLayers.addEventListener("change", () => {
                state.pasterCopySelectedLayers = dom.chkPasterCopySelectedLayers.checked;
                saveConfig("prefs");
            });
        }
        if (dom.chkCheckUpdates) {
            dom.chkCheckUpdates.addEventListener("change", () => {
                state.checkUpdatesOnStartup = dom.chkCheckUpdates.checked;
                saveConfig("prefs");
                if (state.checkUpdatesOnStartup) {
                    runUpdateCheck({ manual: false });
                } else if (dom.updateBanner) {
                    dom.updateBanner.classList.add("hidden");
                }
            });
        }
        if (dom.btnCheckUpdatesNow) {
            dom.btnCheckUpdatesNow.addEventListener("click", () => {
                runUpdateCheck({ manual: true });
            });
        }
        if (dom.btnApplyUpdate) {
            const button = dom.btnApplyUpdate;
            button.addEventListener("click", async () => {
                if (button.disabled || !window.SCUpdateChecker || typeof window.SCUpdateChecker.launchUpdateAction !== "function") return;
                button.disabled = true;
                let result;
                try {
                    result = await window.SCUpdateChecker.launchUpdateAction({
                        extRoot: EXT_ROOT_DIR,
                        localAppDataDir: APP_DATA_DIR,
                        releaseUrl: panel.updates.latestUpdateInfo ? panel.updates.latestUpdateInfo.releaseUrl : ""
                    });
                } catch (_error) {
                    result = null;
                } finally {
                    button.disabled = false;
                }
                if (result && result.ok) {
                    showToast(result.mode === "installer" ? "Opening Studio Composer Manager..." : "Opening update page...");
                } else {
                    showToast("Could not open updater");
                }
            });
        }
        if (dom.btnDismissUpdate) {
            dom.btnDismissUpdate.addEventListener("click", () => {
                if (panel.updates.latestUpdateInfo && panel.updates.latestUpdateInfo.updateKey) {
                    state.dismissedUpdateKey = panel.updates.latestUpdateInfo.updateKey;
                    saveConfig("prefs");
                }
                if (dom.updateBanner) dom.updateBanner.classList.add("hidden");
            });
        }
        if (dom.radioPasteProject) {
            dom.radioPasteProject.addEventListener("change", () => {
                if (dom.radioPasteProject.checked) {
                    state.pastedImageLocation = "project_folder";
                    syncPastedImagePrefsUI();
                    syncCustomFormIcons();
                    saveConfig("prefs");
                }
            });
        }

        if (dom.radioPasteCustom) {
            dom.radioPasteCustom.addEventListener("change", () => {
                if (dom.radioPasteCustom.checked) {
                    state.pastedImageLocation = "custom_folder";
                    syncPastedImagePrefsUI();
                    syncCustomFormIcons();
                    saveConfig("prefs");
                }
            });
        }

        if (dom.btnChoosePasteFolder) {
            dom.btnChoosePasteFolder.addEventListener("click", async () => {
                const raw = await evalHostScript('scPickFolderDialog("Choose folder for pasted images")', 0);
                try {
                    const parsed = JSON.parse(raw);
                    const picked = parsed && parsed.ok
                        ? ((Array.isArray(parsed.paths) && parsed.paths[0]) || parsed.path || "")
                        : "";
                    if (picked) {
                        state.pastedImageCustomDir = picked;
                        state.pastedImageLocation = "custom_folder";
                        syncPastedImagePrefsUI();
                        syncCustomFormIcons();
                        saveConfig("prefs");
                        showToast("Custom paste folder updated");
                    }
                } catch (e) {}
            });
        }

        dom.btnClearWaveformCache.addEventListener("click", () => {
            panel.waveformCache.clearWaveformCache();
            waveformPending.clear();
            failedWaveforms.clear();
            panel.media.clearPosterIndex();
            failedVideoThumbs.clear();
            mogrtPreviewMemo.clear();
            if (hasNode) {
                for (const p of [LEGACY_WAVEFORM_CACHE_PATH, LOCAL_WAVEFORM_CACHE_PATH]) {
                    if (p && fs.existsSync(p)) {
                        try { fs.unlinkSync(p); } catch (e) {}
                    }
                }
                removeMediaFolderPreviewDirs();
                if (VIDEO_THUMBS_DIR && fs.existsSync(VIDEO_THUMBS_DIR)) {
                    try {
                        for (const f of fs.readdirSync(VIDEO_THUMBS_DIR)) {
                            if ((f.startsWith("vp_") && f.endsWith(".jpg")) || f.endsWith(".png")) {
                                try { fs.unlinkSync(path.join(VIDEO_THUMBS_DIR, f)); } catch (e) {}
                            }
                        }
                    } catch (e) {}
                }
                if (MOGRT_THUMBS_DIR && fs.existsSync(MOGRT_THUMBS_DIR)) {
                    try {
                        for (const f of fs.readdirSync(MOGRT_THUMBS_DIR)) {
                            if (f.endsWith(".mp4") || f.endsWith(".png")) {
                                try { fs.unlinkSync(path.join(MOGRT_THUMBS_DIR, f)); } catch (e) {}
                            }
                        }
                    } catch (e) {}
                }
            }
            renderAssetGrid(true);
            updateStorageStats();
            showToast("Rebuilding waveform preview cache...");
        });

        if (dom.btnRevealPreviewCache) {
            dom.btnRevealPreviewCache.addEventListener("click", () => {
                if (!hasNode || !childProcess) return;
                let dir = LOCAL_PREVIEWS_DIR;
                if (state.previewSaveLocation === "media_folder") {
                    let foundMediaDir = null;
                    for (const cat of state.categories) {
                        if (cat.isAssetPack || !Array.isArray(cat.folders)) continue;
                        for (const f of cat.folders) {
                            if (f && f.path && !f.isVirtual && !isPreinstalledAssetsPath(f.path) && fs.existsSync(f.path)) {
                                foundMediaDir = path.join(f.path, "_Studio Composer Previews");
                                break;
                            }
                        }
                        if (foundMediaDir) break;
                    }
                    if (foundMediaDir) dir = foundMediaDir;
                }
                if (dir) {
                    try {
                        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
                    } catch (e) {}
                    revealInExplorer(dir, true);
                }
            });
        }

        const radioRenderIds = [
            { id: "radioRenderLocal", val: "local_cache", msg: "Rendered audio will be saved in local cache folder" },
            { id: "radioRenderMedia", val: "media_folder", msg: "Rendered audio will be saved where media is located" },
            { id: "radioRenderProject", val: "project_folder", msg: "Rendered audio will be saved next to project file" }
        ];
        for (const rItem of radioRenderIds) {
            const rEl = document.getElementById(rItem.id);
            if (rEl) {
                rEl.addEventListener("change", () => {
                    if (rEl.checked) {
                        state.renderedAudioLocation = rItem.val;
                        syncCustomFormIcons();
                        saveConfig("prefs");
                        updateStorageStats();
                        showToast(rItem.msg);
                    }
                });
            }
        }

        const btnCleanRendered = document.getElementById("btnCleanRenderedAudio");
        if (btnCleanRendered) {
            btnCleanRendered.addEventListener("click", () => {
                cleanRenderedAudioFiles();
            });
        }

        const btnRevealRendered = document.getElementById("btnRevealRenderedAudio");
        if (btnRevealRendered) {
            btnRevealRendered.addEventListener("click", async () => {
                if (!hasNode || !childProcess) return;
                const dir = await getRenderedAudioDir(state.selectedAsset);
                if (dir) {
                    try {
                        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
                    } catch (e) {}
                    revealInExplorer(dir, true);
                }
            });
        }

        const btnClearPatchedMogrts = document.getElementById("btnClearPatchedMogrts");
        if (btnClearPatchedMogrts) {
            btnClearPatchedMogrts.addEventListener("click", clearPatchedMogrtCache);
        }
        const btnRevealPatchedMogrts = document.getElementById("btnRevealPatchedMogrts");
        if (btnRevealPatchedMogrts) {
            btnRevealPatchedMogrts.addEventListener("click", () => {
                if (!hasNode || !PATCHED_MOGRT_CACHE_DIR) return;
                try { if (!fs.existsSync(PATCHED_MOGRT_CACHE_DIR)) fs.mkdirSync(PATCHED_MOGRT_CACHE_DIR, { recursive: true }); } catch (e) {}
                revealInExplorer(PATCHED_MOGRT_CACHE_DIR, true);
            });
        }
        const btnRevealAeExtracted = document.getElementById("btnRevealAeExtracted");
        if (btnRevealAeExtracted) {
            btnRevealAeExtracted.addEventListener("click", () => {
                if (!hasNode || !AE_EXTRACTED_DIR) return;
                try { if (!fs.existsSync(AE_EXTRACTED_DIR)) fs.mkdirSync(AE_EXTRACTED_DIR, { recursive: true }); } catch (e) {}
                revealInExplorer(AE_EXTRACTED_DIR, true);
            });
        }
    }

    function bindWatcherPreferences() {
        if (dom.watchBrowseFoldersList) {
            dom.watchBrowseFoldersList.addEventListener("click", (e) => {
                const btn = e.target.closest('[data-watch-action="reveal"]');
                if (btn) revealInExplorer(btn.dataset.path, true);
            });
            dom.watchBrowseFoldersList.addEventListener("change", (e) => {
                if (e.target && e.target.dataset && e.target.dataset.watchAction === "toggle") {
                    setFolderWatched(e.target.dataset.path, e.target.checked);
                }
            });
        }
        if (dom.chkWatchBrowseFolders) {
            dom.chkWatchBrowseFolders.addEventListener("change", () => {
                state.watchBrowseFolders = dom.chkWatchBrowseFolders.checked;
                applyWatchChange(state.watchBrowseFolders);
            });
        }
        if (dom.chkAutoWatchNewFolders) {
            dom.chkAutoWatchNewFolders.addEventListener("change", () => {
                state.autoWatchNewFolders = dom.chkAutoWatchNewFolders.checked;
                saveConfig("prefs");
            });
        }
        if (dom.chkWatchShowToasts) {
            dom.chkWatchShowToasts.addEventListener("change", () => {
                state.watchShowToasts = dom.chkWatchShowToasts.checked;
                saveConfig("prefs");
            });
        }
        const commitIgnorePatterns = () => {
            if (!dom.watchIgnorePatternsInput) return;
            const next = dom.watchIgnorePatternsInput.value.trim();
            if (next === state.watchIgnorePatterns) return;
            state.watchIgnorePatterns = next;
            saveConfig("prefs");
            syncIgnoreResetState();
            scanAllLibraryFolders(panel.assetPack.cachedAssetPackRawJson, false, { preserveScroll: true });
            showToast("Ignored files updated");
        };
        if (dom.watchIgnorePatternsInput) {
            dom.watchIgnorePatternsInput.addEventListener("change", commitIgnorePatterns);
            dom.watchIgnorePatternsInput.addEventListener("keydown", (e) => {
                if (e.key !== "Escape") return; // Esc cancels the edit instead of closing Preferences
                e.stopPropagation();
                dom.watchIgnorePatternsInput.value = state.watchIgnorePatterns;
                dom.watchIgnorePatternsInput.blur();
            });
        }
        if (dom.btnWatchIgnoreReset) {
            dom.btnWatchIgnoreReset.addEventListener("click", () => {
                if (!dom.watchIgnorePatternsInput || !window.SCWatcher) return;
                dom.watchIgnorePatternsInput.value = window.SCWatcher.DEFAULT_IGNORE_PATTERNS;
                commitIgnorePatterns();
            });
        }
    }

    return { applyLoadedPreferences, applyRemoteChanges, bindPreferences, bindWatcherPreferences };
};
