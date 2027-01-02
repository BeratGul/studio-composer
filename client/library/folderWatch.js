"use strict";
window.SCPanelFactories.watcher = function createWatcher(panel) {
    const { hasNode, fs, path } = panel.environment;
    const { ICONS } = panel.icons;
    const { state } = panel.model;
    const { dom } = panel;
    const { showToast, escapeHtml, escapeAttr } = panel.ui;
    const { isPreinstalledAssetsPath } = panel.templates;
    const { saveConfig } = panel.config;
    const { getWaveformCacheKey } = panel.waveformCache;
    const { invalidateDecode, failedWaveforms } = panel.waveforms;
    const { forgetReverse } = panel.audioRender;
    const { previewAudio } = panel.playback;
    const { forgetMarker } = panel.marks;
    const { mogrtPreviewMemo, getMogrtCachePaths } = panel.thumbnails;
    const { videoPreviewAudio, getWebVideoPosterCachePath, failedWebPosters } = panel.media;
    const { isAnyModalOpen } = panel.dialogs;
    const { renderFolderTree } = panel.tree;
    const { getMediaType, normWatchPath } = panel.catalog;
    const { scanAllLibraryFolders } = panel.scan;
    const { syncGridFooterActions } = panel.selection;

    // ================= WATCHER (BROWSE LIBRARY AUTO-REFRESH) =================

    let watcherManager = null;
    let deferredBrowseWatchTimer = null;
    let pendingBrowseChangeInfo = null;

    function isBrowseUiBusyForAutoRefresh() {
        return Boolean(
            state.editingNodeKey ||
            isAnyModalOpen() ||
            panel.drag.isDraggingOut ||
            panel.marks.isDraggingMarkerHead ||
            panel.marks.isDraggingInHandle ||
            panel.marks.isDraggingOutHandle ||
            panel.hostOps.isHostBusy() ||
            !previewAudio.paused ||
            !videoPreviewAudio.paused ||
            (dom.contextMenu && !dom.contextMenu.classList.contains("hidden"))
        );
    }

    function mergeBrowseChangeInfo(base, incoming) {
        const roots = new Set((base && base.roots) || []);
        const paths = new Set((base && base.paths) || []);
        const deletedPaths = new Set((base && base.deletedPaths) || []);
        const recovered = Boolean((base && base.recovered) || (incoming && incoming.recovered));
        if (incoming) {
            for (const r of (incoming.roots || [])) roots.add(r);
            for (const p of (incoming.paths || [])) paths.add(p);
            for (const d of (incoming.deletedPaths || [])) deletedPaths.add(d);
        }
        return { roots: Array.from(roots), paths: Array.from(paths), deletedPaths: Array.from(deletedPaths), recovered };
    }

    function pruneDeletedExclusions(deletedPaths) {
        if (!Array.isArray(deletedPaths) || deletedPaths.length === 0) return false;
        // Keep exclusions for files that were atomically deleted-and-rewritten (re-exported)
        const trulyGone = (hasNode && fs) ? deletedPaths.filter((p) => {
            try { return !fs.existsSync(p); } catch (_) { return false; }
        }) : deletedPaths;
        const delSet = new Set(trulyGone.map((p) => normWatchPath(p)).filter(Boolean));
        if (delSet.size === 0) return false;
        let pruned = false;
        for (const mapObj of [state.excludedFilesMap, state.excludedSubdirsMap]) {
            if (!mapObj || typeof mapObj !== "object") continue;
            for (const k of Object.keys(mapObj)) {
                if (!Array.isArray(mapObj[k])) continue;
                const filtered = mapObj[k].filter((p) => !delSet.has(normWatchPath(p)));
                if (filtered.length !== mapObj[k].length) {
                    pruned = true;
                    if (filtered.length > 0) mapObj[k] = filtered;
                    else delete mapObj[k];
                }
            }
        }
        return pruned;
    }

    function runSafeBrowseAutoRefresh(changeInfo) {
        if (changeInfo) {
            pendingBrowseChangeInfo = mergeBrowseChangeInfo(pendingBrowseChangeInfo, changeInfo);
        }
        if (isBrowseUiBusyForAutoRefresh()) {
            if (deferredBrowseWatchTimer) clearTimeout(deferredBrowseWatchTimer);
            deferredBrowseWatchTimer = setTimeout(() => {
                deferredBrowseWatchTimer = null;
                runSafeBrowseAutoRefresh(null);
            }, 700);
            return;
        }
        const batch = pendingBrowseChangeInfo || { roots: [], paths: [], deletedPaths: [], recovered: false };
        pendingBrowseChangeInfo = null;

        if (pruneDeletedExclusions(batch.deletedPaths)) {
            saveConfig();
        }

        const changedRoots = (batch.roots || []).map((r) => normWatchPath(r)).filter(Boolean);
        const changedFileNorms = new Set();
        let hasRootWideOrDirChange = Boolean(batch.recovered || !Array.isArray(batch.paths) || batch.paths.length === 0);
        if (!hasRootWideOrDirChange && Array.isArray(batch.paths)) {
            for (const p of batch.paths) {
                const np = normWatchPath(p);
                if (!np) continue;
                const ext = path ? path.extname(p) : "";
                if (!ext || panel.scan.userFolderNormSet.has(np)) {
                    hasRootWideOrDirChange = true;
                    break;
                }
                changedFileNorms.add(np);
            }
        }
        const matchesChangedRoot = (p) => {
            if (changedRoots.length === 0) return true;
            const np = normWatchPath(p);
            if (!np) return false;
            return changedRoots.some((r) => {
                if (np === r) return true;
                const sep = (r.endsWith("\\") || r.endsWith("/")) ? "" : "\\";
                return np.startsWith(r + sep) || np.startsWith(r + "/");
            });
        };

        // Pre-evict stale caches only for modified or deleted user assets
        const prevUserNorms = new Set();
        if (state.assetsByNormPath && hasNode && fs) {
            state.assetsByNormPath.forEach((a, k) => {
                if (!a || a.isAssetPackItem || isPreinstalledAssetsPath(a.path)) return;
                prevUserNorms.add(k);
                if (hasRootWideOrDirChange) {
                    if (!matchesChangedRoot(a.path)) return;
                } else if (!changedFileNorms.has(normWatchPath(a.path))) {
                    return;
                }
                let changed = false;
                try {
                    const st = fs.statSync(a.path);
                    if (Math.floor(st.mtimeMs || 0) !== Math.floor(a.mtimeMs || 0) || (st.size || 0) !== (a.size || 0)) {
                        changed = true;
                    }
                } catch (_) {
                    changed = true;
                }
                if (!changed) return;
                invalidateDecode(k);
                forgetReverse(k);
                const wfKey = getWaveformCacheKey(a);
                forgetMarker(wfKey);
                failedWaveforms.delete(wfKey);
                if (typeof mogrtPreviewMemo !== "undefined" && mogrtPreviewMemo) mogrtPreviewMemo.delete(k);
                if (a.type === "mogrt") {
                    const { cachedMp4, cachedPng } = getMogrtCachePaths(a.path);
                    for (const mp of [cachedMp4, cachedPng]) {
                        try { if (mp && fs.existsSync(mp)) fs.unlinkSync(mp); } catch (_) {}
                    }
                    const mPoster = cachedMp4 ? getWebVideoPosterCachePath(cachedMp4) : null;
                    if (mPoster) {
                        failedWebPosters.delete(mPoster);
                        if (panel.media.existingWebPosterSet) panel.media.existingWebPosterSet.delete(path.basename(mPoster));
                        try { if (fs.existsSync(mPoster)) fs.unlinkSync(mPoster); } catch (_) {}
                    }
                }
                if (panel.media.webglPreviewEngine && typeof panel.media.webglPreviewEngine.invalidatePath === "function") {
                    panel.media.webglPreviewEngine.invalidatePath(a.path);
                }
                const posterPath = getWebVideoPosterCachePath(a.path);
                if (posterPath) {
                    failedWebPosters.delete(posterPath);
                    if (panel.media.existingWebPosterSet) panel.media.existingWebPosterSet.delete(path.basename(posterPath));
                    try { if (fs.existsSync(posterPath)) fs.unlinkSync(posterPath); } catch (_) {}
                }
            });
        }
        const prevSelNorm = (state.selectedAsset && !state.selectedAsset.isAssetPackItem) ? state.selectedAsset.normPath : null;
        scanAllLibraryFolders(null, false, { preserveScroll: true });

        if (batch.recovered) {
            if (state.watchShowToasts) showToast("Watcher: watched folder reconnected");
        } else if (state.watchShowToasts) {
            let addedCount = 0;
            if (state.assetsByNormPath) {
                state.assetsByNormPath.forEach((a, k) => {
                    if (a && !a.isAssetPackItem && !isPreinstalledAssetsPath(a.path) && !prevUserNorms.has(k)) {
                        addedCount++;
                    }
                });
            }
            if (addedCount > 0) {
                showToast(`Watcher: added ${addedCount} new file${addedCount === 1 ? "" : "s"}`);
            }
        }

        if (prevSelNorm && state.selectedAsset && state.selectedAsset.normPath === prevSelNorm) {
            const fresh = state.assetsByNormPath ? state.assetsByNormPath.get(prevSelNorm) : null;
            if (fresh) {
                state.selectedAsset = fresh;
            } else {
                state.selectedAsset = null;
                if (dom.bottomInspector) dom.bottomInspector.classList.add("hidden");
                syncGridFooterActions();
            }
        }
    }

    function watchPathMatchesRoot(childNorm, rootNorm) {
        if (!childNorm || !rootNorm) return false;
        if (childNorm === rootNorm) return true;
        const sep = (rootNorm.endsWith("\\") || rootNorm.endsWith("/")) ? "" : "\\";
        return childNorm.startsWith(rootNorm + sep) || childNorm.startsWith(rootNorm + "/");
    }

    function collectBrowseFolderRoots() {
        if (!hasNode) return [];
        const roots = [];
        const seen = new Set();
        const addRoot = (p) => {
            if (!p || String(p).startsWith("virtual://") || isPreinstalledAssetsPath(p)) return;
            const norm = normWatchPath(p);
            if (!norm || seen.has(norm)) return;
            seen.add(norm);
            roots.push(p);
        };
        for (const cat of state.categories) {
            if (!cat || cat.isAssetPack || !Array.isArray(cat.folders)) continue;
            for (const f of cat.folders) {
                if (f && f.path && !f.isVirtual) addRoot(f.path);
            }
        }
        if (state.virtualSubfoldersMap && typeof state.virtualSubfoldersMap === "object") {
            for (const list of Object.values(state.virtualSubfoldersMap)) {
                if (!Array.isArray(list)) continue;
                for (const sub of list) {
                    if (sub && sub.path && !sub.isVirtual) addRoot(sub.path);
                }
            }
        }
        return roots;
    }

    function collectBrowseWatchRoots() {
        const out = [];
        const seen = new Set();
        const baseRoots = collectBrowseFolderRoots();
        const baseNorms = baseRoots.map(normWatchPath).filter(Boolean);
        const unwatchedSet = new Set((state.unwatchedFolders || []).map(normWatchPath).filter(Boolean));
        for (const r of baseRoots) {
            const n = normWatchPath(r);
            if (!n || seen.has(n) || unwatchedSet.has(n)) continue;
            seen.add(n);
            out.push(r);
        }
        for (const sub of (state.watchedSubfolders || [])) {
            const n = normWatchPath(sub);
            if (!n || seen.has(n) || unwatchedSet.has(n)) continue;
            if (!baseNorms.some((bn) => watchPathMatchesRoot(n, bn))) continue;
            seen.add(n);
            out.push(sub);
        }
        return out;
    }

    function isFolderEffectivelyWatched(folderPath) {
        const norm = normWatchPath(folderPath);
        if (!norm) return false;
        const activeRoots = collectBrowseWatchRoots().map(normWatchPath).filter(Boolean);
        const muted = (state.unwatchedFolders || []).map(normWatchPath).filter(Boolean);
        let bestLen = -1;
        let watched = false;
        for (const r of activeRoots) {
            if (r.length > bestLen && watchPathMatchesRoot(norm, r)) {
                bestLen = r.length;
                watched = true;
            }
        }
        for (const m of muted) {
            if (m.length >= bestLen && watchPathMatchesRoot(norm, m)) {
                bestLen = m.length;
                watched = false;
            }
        }
        return watched;
    }

    function markFolderWatched(folderPath, watched) {
        const norm = normWatchPath(folderPath);
        if (!norm) return;
        const off = new Set((state.unwatchedFolders || []).map(normWatchPath).filter(Boolean));
        if (watched) {
            off.delete(norm);
            state.unwatchedFolders = Array.from(off);
            if (!isFolderEffectivelyWatched(folderPath)) {
                const subs = Array.isArray(state.watchedSubfolders) ? state.watchedSubfolders.slice() : [];
                if (!subs.some((s) => normWatchPath(s) === norm)) subs.push(folderPath);
                state.watchedSubfolders = subs;
            } else if (Array.isArray(state.watchedSubfolders) && state.watchedSubfolders.length > 0) {
                state.watchedSubfolders = state.watchedSubfolders.filter((s) => {
                    const sn = normWatchPath(s);
                    if (!sn || sn === norm) return false;
                    if (!watchPathMatchesRoot(sn, norm)) return true;
                    return Array.from(off).some((m) => m.length > norm.length && watchPathMatchesRoot(sn, m));
                });
            }
        } else {
            off.add(norm);
            state.unwatchedFolders = Array.from(off);
            if (Array.isArray(state.watchedSubfolders) && state.watchedSubfolders.length > 0) {
                state.watchedSubfolders = state.watchedSubfolders.filter((s) => !watchPathMatchesRoot(normWatchPath(s), norm));
            }
        }
    }

    // Turning watching on picks up anything missed; the scan ends with syncWatchManagerFromState()
    function applyWatchChange(turnedOn) {
        saveConfig("prefs");
        if (turnedOn && state.watchBrowseFolders) {
            scanAllLibraryFolders(null, false, { preserveScroll: true });
        } else {
            syncWatchManagerFromState();
            if (!state.editingNodeKey) renderFolderTree();
        }
        if (dom.viewSettings && !dom.viewSettings.classList.contains("hidden")) {
            renderWatchSettingsUI();
        }
    }

    function setFolderWatched(folderPath, watched) {
        markFolderWatched(folderPath, watched);
        applyWatchChange(watched);
    }

    function syncWatchManagerFromState() {
        if (!watcherManager || typeof watcherManager.configure !== "function") return;
        watcherManager.configure({
            ignorePatterns: state.watchIgnorePatterns,
            browseRoots: collectBrowseWatchRoots(),
            mutedRoots: state.unwatchedFolders,
            browseEnabled: Boolean(state.watchBrowseFolders)
        });
    }

    function disposeWatcherManager() {
        if (deferredBrowseWatchTimer) clearTimeout(deferredBrowseWatchTimer);
        deferredBrowseWatchTimer = null;
        pendingBrowseChangeInfo = null;
        if (watcherManager) watcherManager.dispose();
        watcherManager = null;
    }

    function setupWatcherManager() {
        if (!hasNode || !window.SCWatcher || typeof window.SCWatcher.createWatchManager !== "function") return;
        if (watcherManager) return;
        watcherManager = window.SCWatcher.createWatchManager({
            fs,
            path,
            browseEnabled: state.watchBrowseFolders,
            ignorePatterns: state.watchIgnorePatterns,
            mutedRoots: state.unwatchedFolders,
            isBrowseMediaExt: (ext) => Boolean(getMediaType(ext)),
            isTrackedBrowsePath: (fullPath) => {
                const n = normWatchPath(fullPath);
                if (!n) return false;
                if (state.assetsByNormPath && state.assetsByNormPath.has(n)) return true;
                return panel.scan.userFolderNormSet.has(n);
            },
            onBrowseChange: (info) => {
                runSafeBrowseAutoRefresh(info);
            },
            onStatusChange: () => {
                if (dom.viewSettings && !dom.viewSettings.classList.contains("hidden")) {
                    renderWatchSettingsUI();
                }
                if (!state.editingNodeKey) {
                    renderFolderTree();
                }
            }
        });
    }

    const WATCH_STATUS_LABELS = { watching: "Watching", offline: "Offline", paused: "Paused", error: "Error", off: "Not watched" };

    function renderWatchSettingsUI() {
        const list = dom.watchBrowseFoldersList;
        if (!list) return;
        const baseFolders = collectBrowseFolderRoots();
        const baseNorms = new Set(baseFolders.map(normWatchPath).filter(Boolean));
        const folders = baseFolders.slice();
        for (const sub of (state.watchedSubfolders || [])) {
            const sn = normWatchPath(sub);
            if (!sn || baseNorms.has(sn)) continue;
            if (!Array.from(baseNorms).some((bn) => watchPathMatchesRoot(sn, bn))) continue;
            baseNorms.add(sn);
            folders.push(sub);
        }
        if (folders.length === 0) {
            list.innerHTML = `<div class="watch-folder-empty">No folders yet. Add a folder in Browse and it will show up here.</div>`;
            return;
        }
        const snap = watcherManager ? watcherManager.getStatusSnapshot() : { browseRoots: [] };
        const byNorm = new Map((snap.browseRoots || []).map((r) => [r.normPath, r]));
        const active = list.contains(document.activeElement) ? document.activeElement : null;
        const focusKey = active ? [active.dataset.watchAction, active.dataset.path] : null;

        list.innerHTML = folders.map((p) => {
            const watched = isFolderEffectivelyWatched(p);
            const entry = byNorm.get(normWatchPath(p));
            const status = !watched ? "off" : ((entry && WATCH_STATUS_LABELS[entry.status]) ? entry.status : "paused");
            const name = (path ? path.basename(p) : p) || p;
            const error = status === "error" && entry && entry.lastError
                ? `<span class="watch-folder-row__error">${escapeHtml(entry.lastError)}</span>` : "";
            return `
            <div class="prefs-table__row watch-folder-row">
                <label class="prefs-option watch-folder-row__toggle">
                    <input type="checkbox" class="prefs-check" data-watch-action="toggle" data-path="${escapeAttr(p)}" aria-label="Watch ${escapeAttr(name)}" ${watched ? "checked" : ""} />
                    <span class="prefs-option__text">
                        <span class="watch-folder-row__name" title="${escapeAttr(name)}">${escapeHtml(name)}</span>
                        <span class="watch-folder-row__path" title="${escapeAttr(p)}">${escapeHtml(p)}</span>
                        ${error}
                    </span>
                </label>
                <span class="watch-folder-status is-${status}">${WATCH_STATUS_LABELS[status]}</span>
                <button class="prefs-icon-btn" type="button" data-watch-action="reveal" data-path="${escapeAttr(p)}" title="Reveal in Explorer" aria-label="Reveal ${escapeAttr(name)} in Explorer"><span class="icon">${ICONS.folder}</span></button>
            </div>`;
        }).join("");

        // Status changes re-render the list, so keep keyboard focus in place
        if (focusKey) {
            const el = Array.from(list.querySelectorAll("[data-watch-action]"))
                .find((n) => n.dataset.watchAction === focusKey[0] && n.dataset.path === focusKey[1]);
            if (el) el.focus();
        }
    }

    return {
        collectBrowseFolderRoots, isFolderEffectivelyWatched, markFolderWatched,
        applyWatchChange, setFolderWatched, syncWatchManagerFromState, setupWatcherManager,
        renderWatchSettingsUI, pruneDeletedExclusions, disposeWatcherManager,
        get watcherManager() { return watcherManager; }
    };
};
