"use strict";
window.SCPanelFactories.editor = function createEditor(panel) {
    const { HOST_CTX, evalHostScript } = panel.environment;
    const { state } = panel.model;
    const { dom } = panel;
    const { syncCustomFormIcons } = panel.ui;
    const { ensureGraphicParamsCachedForPaths } = panel.templates;
    const { decodedBufferCache } = panel.waveforms;
    const { stopAudioPreview } = panel.playback;
    const { stopVisualPreviews } = panel.media;
    const { bindCepEvent } = panel.events;
    const { stopAllPreviews, resumeAllVideoPreviews } = panel.focus;
    const { applyZoomScale } = panel.grid;
    const { cancelPendingEditWrites } = panel.editQueue;
    const { renderEditInspector } = panel.inspector;

    let currentEditorState = null;
    let lastSelectionSig = null;
    let isRefreshingEdit = false;

    let browsePostSwitchRaf = null;
    let editPostSwitchRaf = null;
    let editInspectorDirty = false;

    function switchMainTab(tabName) {
        if (pendingRevealRetryTimer) {
            clearTimeout(pendingRevealRetryTimer);
            pendingRevealRetryTimer = null;
        }
        pendingRevealEditUntil = 0;
        if (browsePostSwitchRaf !== null) {
            cancelAnimationFrame(browsePostSwitchRaf);
            browsePostSwitchRaf = null;
        }
        if (editPostSwitchRaf !== null) {
            cancelAnimationFrame(editPostSwitchRaf);
            editPostSwitchRaf = null;
        }
        const settingsHidden = dom.viewSettings.classList.contains("hidden");
        if (tabName === "edit") {
            state.activeMainTab = "edit";
            if (settingsHidden) {
                dom.tabEditWrap.classList.add("buttons-bar-tab_active");
                dom.tabBrowseWrap.classList.remove("buttons-bar-tab_active");
                dom.viewEdit.classList.remove("hidden");
                dom.viewBrowse.classList.add("hidden");
                if (editInspectorDirty) {
                    editInspectorDirty = false;
                    renderEditInspector(currentEditorState);
                }
            }
            stopAudioPreview();
            editPostSwitchRaf = requestAnimationFrame(() => {
                editPostSwitchRaf = null;
                if (state.activeMainTab !== "edit") return;
                stopVisualPreviews();
                if (panel.playback.audioCtx && panel.playback.audioCtx.state === "running") {
                    panel.playback.audioCtx.suspend().catch(() => {});
                }
                if (!state.selectedAsset || state.selectedAsset.type !== "audio") {
                    decodedBufferCache.clear();
                }
            });
        } else {
            state.activeMainTab = "browse";
            if (settingsHidden) {
                dom.tabBrowseWrap.classList.add("buttons-bar-tab_active");
                dom.tabEditWrap.classList.remove("buttons-bar-tab_active");
                dom.viewBrowse.classList.remove("hidden");
                dom.viewEdit.classList.add("hidden");
            }
            browsePostSwitchRaf = requestAnimationFrame(() => {
                browsePostSwitchRaf = null;
                if (state.activeMainTab !== "browse" || !dom.viewSettings.classList.contains("hidden")) return;
                if (editInspectorDirty && !currentEditorState) {
                    editInspectorDirty = false;
                    renderEditInspector(null);
                }
                const curW = dom.gridViewContainer ? dom.gridViewContainer.clientWidth : 0;
                const curH = (dom.gridScroller && dom.gridScroller.clientHeight) || (dom.gridViewContainer ? dom.gridViewContainer.clientHeight : 0);
                if (!panel.grid.lastAppliedColsKey || (curW > 0 && curW !== panel.grid.lastAppliedGridWidth) || (curH > 0 && curH !== panel.grid.lastAppliedGridHeight)) {
                    applyZoomScale(state.gridScale);
                }
                resumeAllVideoPreviews();
            });
        }
    }

    let lastKnownHasLayers = false;
    let pendingEditRefresh = false;
    let pendingFromSelectionEvent = false;
    let pendingForceRebuild = false;
    let pendingSkipAegScan = true;
    let pendingRevealEditUntil = 0;
    let pendingRevealRetryTimer = null;
    let lastPushAppliedAt = 0;
    let lastSelectedClipKey = "";
    let editorInstanceId = 0;
    let lastAppliedInstanceId = 0;
    let isEditPointerDragging = false;
    let isPollingSelectionSig = false;

    function isUserEditingInspector() {
        if (isEditPointerDragging) return true;
        const inspectorEl = document.getElementById("editInspector");
        const active = document.activeElement;
        if (!inspectorEl || !active || !inspectorEl.contains(active)) return false;
        const tag = active.tagName;
        return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    }

    function getSelectionClipKey(sig) {
        return String(sig || "");
    }

    function getAutoTabForEditorState(st) {
        if (!st) return "browse";
        if (st.hasError) return "edit";
        if (Number(st.numSelectedLayers) > 0 && Boolean(st.propertyTree) && st.wantsRevealEditTab === true) {
            return "edit";
        }
        return "browse";
    }

    function applyEditorState(st, isNewInstance = false, forceAutoSwitch = false) {
        if (isNewInstance) {
            editorInstanceId++;
            if (typeof cancelPendingEditWrites === "function") cancelPendingEditWrites();
        }
        const instanceChanged = editorInstanceId !== lastAppliedInstanceId;
        const autoTab = getAutoTabForEditorState(st);
        const nowHasLayers = Boolean(st && Number(st.numSelectedLayers) > 0 && st.propertyTree);
        const wantRevealFromAdd = state.autoSwitchTabs && pendingRevealEditUntil > 0 && Date.now() < pendingRevealEditUntil;
        currentEditorState = st;
        lastKnownHasLayers = nowHasLayers;
        lastAppliedInstanceId = editorInstanceId;

        if (state.autoSwitchTabs) {
            if ((forceAutoSwitch || instanceChanged) && state.activeMainTab !== autoTab) {
                switchMainTab(autoTab);
            } else if (wantRevealFromAdd && autoTab === "edit" && state.activeMainTab !== "edit") {
                switchMainTab("edit");
            }
        }
        if (autoTab === "edit") {
            pendingRevealEditUntil = 0;
            if (pendingRevealRetryTimer) {
                clearTimeout(pendingRevealRetryTimer);
                pendingRevealRetryTimer = null;
            }
        }

        if (state.activeMainTab === "edit") {
            editInspectorDirty = false;
            renderEditInspector(st);
        } else {
            editInspectorDirty = true;
        }
    }

    async function refreshEditInspector(fromSelectionEvent = false, forceRebuild = fromSelectionEvent, skipAegScan = false) {
        if (isRefreshingEdit) {
            if (!pendingEditRefresh) pendingSkipAegScan = skipAegScan;
            else pendingSkipAegScan = pendingSkipAegScan && skipAegScan;
            pendingEditRefresh = true;
            if (fromSelectionEvent) pendingFromSelectionEvent = true;
            if (forceRebuild) pendingForceRebuild = true;
            return;
        }
        isRefreshingEdit = true;
        const reqSig = lastSelectionSig;
        const reqStart = performance.now();
        try {
            let cachedAny = false;
            if (!HOST_CTX.isAfterEffects && !skipAegScan) {
                try {
                    const missingRaw = await evalHostScript("scEditorGetSelectedAegPaths()");
                    const missingPaths = JSON.parse(missingRaw || "[]");
                    if (Array.isArray(missingPaths) && missingPaths.length > 0) {
                        cachedAny = await ensureGraphicParamsCachedForPaths(missingPaths);
                    }
                } catch (eMissing) {}
            }
            const raw = await evalHostScript(`scEditorGetState(${Boolean(forceRebuild || cachedAny)})`);
            if (lastPushAppliedAt > reqStart && lastSelectionSig !== reqSig) {
                return;
            }
            let parsed = null;
            try { parsed = JSON.parse(raw); } catch (e) {}
            const st = parsed && parsed.ok ? parsed.state : null;
            applyEditorState(st, fromSelectionEvent);
        } catch (e) {
        } finally {
            isRefreshingEdit = false;
            if (pendingEditRefresh) {
                const nextFromSelection = pendingFromSelectionEvent;
                const nextForceRebuild = pendingForceRebuild;
                const nextSkipAegScan = pendingSkipAegScan;
                pendingEditRefresh = false;
                pendingFromSelectionEvent = false;
                pendingForceRebuild = false;
                pendingSkipAegScan = true;
                refreshEditInspector(nextFromSelection, nextForceRebuild, nextSkipAegScan);
            }
        }
    }

    async function triggerPostAddEditReveal(parsedSig, skipAegScan = false) {
        const targetKey = getSelectionClipKey(parsedSig);
        if (state.autoSwitchTabs && state.activeMainTab === "edit" && lastKnownHasLayers && (!targetKey || lastSelectedClipKey === targetKey)) {
            return;
        }
        if (state.autoSwitchTabs) {
            pendingRevealEditUntil = Date.now() + 2500;
        }
        await refreshEditInspector(true, true, Boolean(skipAegScan));
        if (parsedSig && lastKnownHasLayers) {
            lastSelectionSig = parsedSig;
            lastSelectedClipKey = getSelectionClipKey(parsedSig);
        }
        if (state.autoSwitchTabs && state.activeMainTab !== "edit" && Date.now() < pendingRevealEditUntil) {
            if (pendingRevealRetryTimer) clearTimeout(pendingRevealRetryTimer);
            pendingRevealRetryTimer = setTimeout(async () => {
                pendingRevealRetryTimer = null;
                if (!state.autoSwitchTabs || state.activeMainTab === "edit" || Date.now() >= pendingRevealEditUntil) return;
                await refreshEditInspector(true, true, Boolean(skipAegScan));
                if (state.autoSwitchTabs && state.activeMainTab !== "edit" && Date.now() < pendingRevealEditUntil) {
                    pendingRevealRetryTimer = setTimeout(() => {
                        pendingRevealRetryTimer = null;
                        if (state.autoSwitchTabs && state.activeMainTab !== "edit" && Date.now() < pendingRevealEditUntil) {
                            refreshEditInspector(true, true, Boolean(skipAegScan));
                        }
                    }, 350);
                }
            }, 180);
        }
    }

    // CEP hands unregistered keys to the host, so claim navigation keys only while Preferences is open
    function registerPanelKeyInterest(prefsOpen) {
        try {
            if (!window.__adobe_cep__ || typeof window.__adobe_cep__.registerKeyEventsInterest !== "function") return;
            const keysToRegister = [8, 13, 27, 46, 113]; // Backspace, Enter, Escape, Delete, F2
            const playMarkKeys = [32, 73, 77, 79]; // Space, I, M, O
            const prefsNavKeys = prefsOpen ? [9, 35, 36, 37, 38, 39, 40] : []; // Tab, End, Home, arrows
            const keyDefs = [];
            for (const kc of keysToRegister) {
                keyDefs.push({ keyCode: kc });
                keyDefs.push({ keyCode: kc, shiftKey: true });
                keyDefs.push({ keyCode: kc, ctrlKey: true });
            }
            for (const kc of playMarkKeys.concat(prefsNavKeys)) {
                keyDefs.push({ keyCode: kc });
                keyDefs.push({ keyCode: kc, shiftKey: true });
            }
            window.__adobe_cep__.registerKeyEventsInterest(JSON.stringify(keyDefs));
        } catch (e) {}
    }

    function setupEditorBridgeListeners() {
        registerPanelKeyInterest(false);

        const isInvalidHostSig = (s) => typeof s !== "string" || s === "EvalScript error." || s.startsWith('{"ok":false');
        const editInspectorEl = document.getElementById("editInspector");
        const clearEditDragState = () => { isEditPointerDragging = false; };
        if (editInspectorEl) {
            editInspectorEl.addEventListener("pointerdown", (e) => {
                if (e.button !== 0) return;
                if (e.target && e.target.tagName === "SELECT") return;
                isEditPointerDragging = true;
            });
        }
        window.addEventListener("pointerup", clearEditDragState);
        window.addEventListener("pointercancel", clearEditDragState);
        window.addEventListener("mouseup", clearEditDragState);
        window.addEventListener("blur", clearEditDragState);
        window.addEventListener("contextmenu", clearEditDragState);
        document.addEventListener("visibilitychange", clearEditDragState);

        if (window.__adobe_cep__ && typeof window.__adobe_cep__.addEventListener === "function") {
            let instanceFallbackTimer = null;
            const onInstanceReplaced = () => {
                if (panel.hostOps.isTimelineBusy()) return;
                if (state.activeMainTab !== "edit" && !state.autoSwitchTabs) return;
                // If TimelineSelectionChanged already pushed the inline state moments ago, skip extra IPC
                if (performance.now() - lastPushAppliedAt < 80) return;
                if (instanceFallbackTimer) clearTimeout(instanceFallbackTimer);
                instanceFallbackTimer = setTimeout(async () => {
                    instanceFallbackTimer = null;
                    if (panel.hostOps.isTimelineBusy()) return;
                    if (performance.now() - lastPushAppliedAt < 80) return;
                    const sig = await evalHostScript("scEditorCheckSelectionSig()");
                    if (isInvalidHostSig(sig)) return;
                    const nextClipKey = getSelectionClipKey(sig);
                    const selectionIdentityChanged = nextClipKey !== lastSelectedClipKey;
                    lastSelectionSig = sig;
                    lastSelectedClipKey = nextClipKey;
                    panel.selection.maybeClearPendingUnnestUndo(sig);
                    refreshEditInspector(selectionIdentityChanged, false);
                }, 30);
            };
            const onPropertyTreeChanged = () => {
                refreshEditInspector(false, false);
            };
            const onPropertyValueChanged = () => {
                if (state.activeMainTab === "edit" && !document.querySelector(".color-picker-modal") && !isUserEditingInspector()) {
                    refreshEditInspector(false, false);
                }
            };
            bindCepEvent("com.studio.sc.Editor.CurrentInstanceReplaced", onInstanceReplaced);
            bindCepEvent("com.studio.sc.Editor.PropertyTreeChanged", onPropertyTreeChanged);
            bindCepEvent("com.studio.sc.Editor.PropertyValueChanged", onPropertyValueChanged);

            // Zero-round-trip native Premiere Pro selection push (CEP may deliver ev.data as pre-parsed Object OR JSON string)
            bindCepEvent("com.studio.sc.TimelineSelectionChanged", (ev) => {
                let payload = null;
                let rawStr = "";
                if (ev && ev.data && typeof ev.data === "object") {
                    payload = ev.data;
                } else if (ev && typeof ev.data === "string") {
                    rawStr = ev.data;
                    if (rawStr[0] === "{") {
                        try { payload = JSON.parse(rawStr); } catch (e) {}
                    }
                }
                const nextSig = (payload && typeof payload.sig === "string") ? payload.sig : rawStr;
                panel.selection.maybeClearPendingUnnestUndo(nextSig);
                if (payload && payload.tlSel) {
                    panel.selection.applyTimelineSelectionInfo(payload.tlSel);
                } else {
                    panel.selection.refreshTimelineSelectionSummary();
                }
                if (instanceFallbackTimer) {
                    clearTimeout(instanceFallbackTimer);
                    instanceFallbackTimer = null;
                }
                if (payload && typeof payload.sig === "string") {
                    const nextClipKey = getSelectionClipKey(payload.sig);
                    const selectionIdentityChanged = nextClipKey !== lastSelectedClipKey;
                    lastSelectionSig = payload.sig;
                    lastSelectedClipKey = nextClipKey;
                    lastPushAppliedAt = performance.now();
                    if (Array.isArray(payload.missingAegPaths) && payload.missingAegPaths.length > 0) {
                        const reqSig = payload.sig;
                        ensureGraphicParamsCachedForPaths(payload.missingAegPaths).then(() => {
                            if (lastSelectionSig !== reqSig) return;
                            refreshEditInspector(selectionIdentityChanged, true, true);
                        });
                        return;
                    }
                    applyEditorState(payload.state || null, selectionIdentityChanged);
                } else {
                    const nextClipKey = getSelectionClipKey(rawStr);
                    const selectionIdentityChanged = nextClipKey !== lastSelectedClipKey;
                    lastSelectionSig = rawStr;
                    lastSelectedClipKey = nextClipKey;
                    refreshEditInspector(selectionIdentityChanged, true);
                }
            });
        }

        // Register native push listener + populate Edit/footer state silently on initial boot
        let selectionPushRegistered = false;
        evalHostScript("scRegisterSelectionPushListener()").then((rawReg) => {
            const pReg = panel.environment.safeParseHostJson(rawReg);
            if (HOST_CTX.isPremiere && pReg && pReg.ok) selectionPushRegistered = true;
        });
        panel.selection.refreshTimelineSelectionSummary();
        evalHostScript("scEditorCheckSelectionSig()").then((sig) => {
            lastSelectionSig = sig || "";
            lastSelectedClipKey = getSelectionClipKey(sig || "");
            refreshEditInspector(false);
        });

        // Poll selection changes: AE lacks native push events (500ms); Premiere falls back to 2500ms only if push registration failed
        setInterval(async () => {
            if (selectionPushRegistered && HOST_CTX.isPremiere) return;
            if (isRefreshingEdit || isPollingSelectionSig || isEditPointerDragging || panel.editQueue.editQueueInFlight || panel.hostOps.isHostBusy() || document.hidden) return;
            isPollingSelectionSig = true;
            try {
                const sig = await evalHostScript("scEditorCheckSelectionSig()");
                if (isInvalidHostSig(sig)) return;
                if (sig !== lastSelectionSig) {
                    const nextClipKey = getSelectionClipKey(sig);
                    const selectionIdentityChanged = nextClipKey !== lastSelectedClipKey;
                    lastSelectionSig = sig;
                    lastSelectedClipKey = nextClipKey;
                    panel.selection.maybeClearPendingUnnestUndo(sig);
                    panel.selection.refreshTimelineSelectionSummary();
                    if (state.activeMainTab === "edit" || state.autoSwitchTabs) {
                        refreshEditInspector(selectionIdentityChanged);
                    }
                }
            } finally {
                isPollingSelectionSig = false;
            }
        }, HOST_CTX.isAfterEffects ? 500 : 2500);
    }

    function openSettingsScreen() {
        stopAllPreviews();
        if (dom.chkStopPreviewInactive) dom.chkStopPreviewInactive.checked = state.stopPreviewOnBlur;
        if (dom.chkShowFolderHeaders) dom.chkShowFolderHeaders.checked = state.showFolderHeaders;
        if (dom.chkFavoritesOnTop) dom.chkFavoritesOnTop.checked = state.favoritesOnTop;
        if (dom.chkAutoSwitchTabs) dom.chkAutoSwitchTabs.checked = state.autoSwitchTabs;
        if (dom.chkApplyVolumeOnAdd) dom.chkApplyVolumeOnAdd.checked = state.applyVolumeOnAdd;
        if (dom.chkDynamicWaveformVolume) dom.chkDynamicWaveformVolume.checked = state.dynamicWaveformVolume;
        if (dom.chkAddFromMarker) dom.chkAddFromMarker.checked = state.addFromMarker;
        if (dom.chkWatchBrowseFolders) dom.chkWatchBrowseFolders.checked = state.watchBrowseFolders;
        if (dom.chkAutoWatchNewFolders) dom.chkAutoWatchNewFolders.checked = state.autoWatchNewFolders;
        if (dom.chkWatchShowToasts) dom.chkWatchShowToasts.checked = state.watchShowToasts;
        if (dom.chkCheckUpdates) dom.chkCheckUpdates.checked = state.checkUpdatesOnStartup;
        if (dom.watchIgnorePatternsInput) dom.watchIgnorePatternsInput.value = state.watchIgnorePatterns;
        syncCustomFormIcons();
        panel.clipboard.syncPastedImagePrefsUI();
        panel.updates.syncUpdatePrefsUI();
        panel.prefs.syncHiddenAssetPackCount();
        panel.prefs.syncIgnoreResetState();
        panel.watcher.renderWatchSettingsUI();
        dom.tabBrowseWrap.classList.remove("buttons-bar-tab_active");
        dom.tabEditWrap.classList.remove("buttons-bar-tab_active");
        if (dom.btnSettingsTop) dom.btnSettingsTop.classList.add("buttons-bar__user-menu_active");
        dom.viewBrowse.classList.add("hidden");
        dom.viewEdit.classList.add("hidden");
        dom.viewSettings.classList.remove("hidden");
        panel.prefs.setActivePreferencesTab(panel.prefs.activePrefsTab);
        registerPanelKeyInterest(true);
    }

    function closeSettingsScreen() {
        registerPanelKeyInterest(false);
        dom.viewSettings.classList.add("hidden");
        if (dom.btnSettingsTop) dom.btnSettingsTop.classList.remove("buttons-bar__user-menu_active");
        if (state.activeMainTab === "edit") {
            dom.tabEditWrap.classList.add("buttons-bar-tab_active");
            dom.tabBrowseWrap.classList.remove("buttons-bar-tab_active");
            dom.viewEdit.classList.remove("hidden");
            dom.viewBrowse.classList.add("hidden");
            if (editInspectorDirty) {
                editInspectorDirty = false;
                renderEditInspector(currentEditorState);
            }
        } else {
            dom.tabBrowseWrap.classList.add("buttons-bar-tab_active");
            dom.tabEditWrap.classList.remove("buttons-bar-tab_active");
            dom.viewBrowse.classList.remove("hidden");
            dom.viewEdit.classList.add("hidden");
            if (browsePostSwitchRaf !== null) {
                cancelAnimationFrame(browsePostSwitchRaf);
            }
            browsePostSwitchRaf = requestAnimationFrame(() => {
                browsePostSwitchRaf = null;
                if (state.activeMainTab !== "browse" || !dom.viewSettings.classList.contains("hidden")) return;
                const curW = dom.gridViewContainer ? dom.gridViewContainer.clientWidth : 0;
                const curH = (dom.gridScroller && dom.gridScroller.clientHeight) || (dom.gridViewContainer ? dom.gridViewContainer.clientHeight : 0);
                if (!panel.grid.lastAppliedColsKey || (curW > 0 && curW !== panel.grid.lastAppliedGridWidth) || (curH > 0 && curH !== panel.grid.lastAppliedGridHeight)) {
                    applyZoomScale(state.gridScale);
                }
                resumeAllVideoPreviews();
            });
        }
    }

    function rememberSelection(signature) {
        lastSelectionSig = String(signature);
        lastSelectedClipKey = getSelectionClipKey(signature);
    }

    return {
        getAutoTabForEditorState, applyEditorState,
        get editInspectorDirty() { return editInspectorDirty; },
        get currentEditorState() { return currentEditorState; },
        switchMainTab, rememberSelection, refreshEditInspector, triggerPostAddEditReveal,
        setupEditorBridgeListeners, openSettingsScreen, closeSettingsScreen
    };
};
