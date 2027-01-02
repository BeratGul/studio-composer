/* Studio Composer - Watcher (Browse Library Folder Auto-Refresh Engine)
 *
 * Watches disk folders added to Studio Composer's Browse library using native
 * recursive OS fs.watch with ancestor deduplication, unified ignore patterns,
 * silent filtering of unsupported extensions, lightweight write-stability
 * gating (0-byte / EBUSY deferral), and automatic offline-drive recovery.
 *
 * Pure Chromium/Node.js — zero Premiere Pro or After Effects host IPC calls
 * and zero Project Panel bin mutations.
 */
(function (root, factory) {
    var api = factory();
    if (root) root.SCWatcher = api;
    if (typeof module === "object" && module.exports) {
        module.exports = api;
    }
})(typeof window !== "undefined" ? window : globalThis, function () {
    "use strict";

    var DEFAULT_IGNORE_PATTERNS =
        ".tmp, .part, .crdownload, .download, .DS_Store, Thumbs.db, desktop.ini, " +
        "_Studio Composer Previews";

    function normalizeDirPath(p, pathMod) {
        if (!p) return "";
        var s = String(p).trim();
        if (!s) return "";
        if (pathMod && typeof pathMod.resolve === "function") {
            try { s = pathMod.resolve(s); } catch (_) {}
        }
        s = s.replace(/^\\\\\?\\UNC\\/i, "\\\\").replace(/^\\\\\?\\/, "").replace(/[\\/]+$/, "");
        if (/^[A-Za-z]:$/.test(s)) s += "\\";
        return s.toLowerCase();
    }

    function parseIgnorePatterns(rawStr) {
        var rules = {
            names: new Set(),
            exts: new Set(),
            regexes: []
        };
        if (!rawStr) return rules;
        var tokens = String(rawStr).split(/[,\r\n;]+/);
        for (var i = 0; i < tokens.length; i++) {
            var tok = tokens[i].trim();
            if (!tok) continue;
            var reMatch = tok.match(/^\/(.+)\/([gimsuy]*)$/);
            if (reMatch) {
                try {
                    var safeFlags = reMatch[2].replace(/[gy]/g, "");
                    rules.regexes.push(new RegExp(reMatch[1], safeFlags));
                    continue;
                } catch (_) {}
            }
            var low = tok.toLowerCase();
            if (low.startsWith("*.") && low.length > 2) {
                rules.exts.add(low.slice(1));
            } else if (low.startsWith(".") && low.indexOf("*") === -1 && low.indexOf("/") === -1 && low.indexOf("\\") === -1 && low.length > 1) {
                rules.exts.add(low);
                rules.names.add(low);
            } else if (low.indexOf("*") !== -1) {
                var escaped = low.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
                try { rules.regexes.push(new RegExp("^" + escaped + "$", "i")); } catch (_) {}
            } else {
                rules.names.add(low);
            }
        }
        return rules;
    }

    function isPathIgnored(relOrName, rules) {
        if (!relOrName) return true;
        var norm = String(relOrName).replace(/\\/g, "/");
        var parts = norm.split("/");
        for (var i = 0; i < parts.length; i++) {
            var seg = parts[i];
            if (!seg) continue;
            var low = seg.toLowerCase();
            if (seg.startsWith(".") && seg !== "." && seg !== "..") return true;
            if (seg.startsWith("~$") || low.endsWith(".tmp") || low.endsWith(".part") || low.endsWith(".crdownload") || low.endsWith(".download")) {
                return true;
            }
            if (rules) {
                if (rules.names.has(low)) return true;
                var dotIdx = low.lastIndexOf(".");
                if (dotIdx > 0 && rules.exts.has(low.slice(dotIdx))) return true;
                for (var r = 0; r < rules.regexes.length; r++) {
                    if (rules.regexes[r].test(seg) || rules.regexes[r].test(norm)) return true;
                }
            }
        }
        return false;
    }

    // Fast non-blocking write-lock probe: EBUSY / EACCES / EPERM indicates an active export/copy
    function getFileLockState(fsMod, filePath) {
        if (!fsMod || typeof fsMod.openSync !== "function") return "ok";
        var fd = -1;
        try {
            fd = fsMod.openSync(filePath, "r+");
            return "ok";
        } catch (err) {
            var code = err && err.code ? String(err.code).toUpperCase() : "";
            if (code === "ENOENT") return "missing";
            if (code === "EBUSY" || code === "EACCES" || code === "EPERM" || code === "EMFILE") {
                try {
                    var rfd = fsMod.openSync(filePath, "r");
                    try { fsMod.closeSync(rfd); } catch (_) {}
                    return code === "EBUSY" ? "busy" : "ok";
                } catch (errR) {
                    var rCode = errR && errR.code ? String(errR.code).toUpperCase() : "";
                    if (rCode === "ENOENT") return "missing";
                    return "busy";
                }
            }
            return "ok";
        } finally {
            if (fd !== -1) {
                try { fsMod.closeSync(fd); } catch (_) {}
            }
        }
    }

    function createWatchManager(options) {
        var opts = options || {};
        var fsMod = opts.fs || (typeof require === "function" ? require("fs") : null);
        var pathMod = opts.path || (typeof require === "function" ? require("path") : null);
        var browseDebounceMs = typeof opts.browseDebounceMs === "number" ? opts.browseDebounceMs : 400;
        var stabilityDelayMs = typeof opts.stabilityDelayMs === "number" ? opts.stabilityDelayMs : 450;
        var maxStabilityRetries = typeof opts.maxStabilityRetries === "number" ? opts.maxStabilityRetries : 12;
        var offlineRetryMs = typeof opts.offlineRetryMs === "number" ? opts.offlineRetryMs : 5000;

        var browseEnabled = opts.browseEnabled !== false;
        var ignoreRules = parseIgnorePatterns(opts.ignorePatterns !== undefined ? opts.ignorePatterns : DEFAULT_IGNORE_PATTERNS);
        var isBrowseMediaExt = typeof opts.isBrowseMediaExt === "function" ? opts.isBrowseMediaExt : null;
        var isTrackedBrowsePath = typeof opts.isTrackedBrowsePath === "function" ? opts.isTrackedBrowsePath : null;

        var browseRoots = new Map(); // normPath -> { path, normPath, status, lastError }
        var mutedRoots = new Set(Array.isArray(opts.mutedRoots) ? opts.mutedRoots.map(function (p) { return normalizeDirPath(p, pathMod); }).filter(Boolean) : []); // normPath set muted by user (deepest matching root wins over watched ancestor)
        var watchers = new Map();    // normPath -> { path, watcher }

        var browseDebounceTimer = null;
        var stabilityTimer = null;
        var recoveryTimer = null;
        var offlineTimer = null;
        var offlineCheckInFlight = false;
        var offlineBackoffMs = offlineRetryMs;
        var baseRecoveryMs = typeof opts.recoveryDelayMs === "number" ? opts.recoveryDelayMs : 2000;
        var recoveryBackoffMs = baseRecoveryMs;
        var disposed = false;

        var pendingRoots = new Set();
        var pendingPaths = new Set();
        var pendingDeletedPaths = new Set();
        var pendingRecovered = false;
        var unstableFiles = new Map(); // fullPath -> { watchNorm, size, mtimeMs, retries }

        function notifyStatus() {
            if (!disposed && typeof opts.onStatusChange === "function") {
                try { opts.onStatusChange(getStatusSnapshot()); } catch (_) {}
            }
        }

        function pathMatchesRoot(targetNorm, rootNorm) {
            if (!targetNorm || !rootNorm) return false;
            if (targetNorm === rootNorm) return true;
            var sep = rootNorm.endsWith("\\") || rootNorm.endsWith("/") ? "" : "\\";
            return targetNorm.startsWith(rootNorm + sep) || targetNorm.startsWith(rootNorm + "/");
        }

        function findCoveringAncestor(normPath, candidateSet) {
            var best = null;
            candidateSet.forEach(function (cand) {
                if (cand === normPath) return;
                if (pathMatchesRoot(normPath, cand)) {
                    if (!best || cand.length < best.length) best = cand;
                }
            });
            return best;
        }

        function isRootCoveredByWatcher(normPath) {
            if (watchers.has(normPath)) return true;
            var covered = false;
            watchers.forEach(function (_entry, wNorm) {
                if (pathMatchesRoot(normPath, wNorm)) covered = true;
            });
            return covered;
        }

        function isMutedPath(fullPath) {
            if (mutedRoots.size === 0 || !fullPath) return false;
            var norm = normalizeDirPath(fullPath, pathMod);
            if (!norm) return false;
            var bestLen = -1;
            var muted = false;
            browseRoots.forEach(function (_entry, r) {
                if (r.length > bestLen && pathMatchesRoot(norm, r)) {
                    bestLen = r.length;
                    muted = false;
                }
            });
            mutedRoots.forEach(function (r) {
                if (r.length > bestLen && pathMatchesRoot(norm, r)) {
                    bestLen = r.length;
                    muted = true;
                }
            });
            return muted;
        }

        function flushBrowseChange() {
            browseDebounceTimer = null;
            if (disposed || !browseEnabled) {
                pendingRoots.clear();
                pendingPaths.clear();
                pendingDeletedPaths.clear();
                return;
            }
            if (pendingRoots.size === 0 && pendingPaths.size === 0 && pendingDeletedPaths.size === 0) return;
            var payload = {
                roots: Array.from(pendingRoots),
                paths: Array.from(pendingPaths),
                deletedPaths: Array.from(pendingDeletedPaths),
                recovered: pendingRecovered
            };
            pendingRoots.clear();
            pendingPaths.clear();
            pendingDeletedPaths.clear();
            pendingRecovered = false;
            if (typeof opts.onBrowseChange === "function") {
                try { opts.onBrowseChange(payload); } catch (_) {}
            }
        }

        function scheduleBrowseRefresh(watchNorm, fullChanged, isGone, isRecovery) {
            if (disposed || !browseEnabled) return;
            if (watchNorm) pendingRoots.add(watchNorm);
            if (fullChanged) {
                pendingPaths.add(fullChanged);
                if (isGone) pendingDeletedPaths.add(fullChanged);
            }
            if (isRecovery) pendingRecovered = true;
            if (browseDebounceTimer) clearTimeout(browseDebounceTimer);
            browseDebounceTimer = setTimeout(flushBrowseChange, browseDebounceMs);
        }

        function checkUnstableFiles() {
            stabilityTimer = null;
            if (disposed || !browseEnabled || unstableFiles.size === 0) {
                unstableFiles.clear();
                return;
            }
            var stillPending = false;
            var readyAny = false;
            var entries = Array.from(unstableFiles.entries());
            for (var i = 0; i < entries.length; i++) {
                var fp = entries[i][0];
                var info = entries[i][1];
                var st = null;
                try { st = fsMod.statSync(fp); } catch (_) {}
                if (!st) {
                    // File disappeared while being written/copied
                    unstableFiles.delete(fp);
                    pendingRoots.add(info.watchNorm);
                    pendingPaths.add(fp);
                    pendingDeletedPaths.add(fp);
                    readyAny = true;
                    continue;
                }
                var sz = st.size || 0;
                var mt = st.mtimeMs || 0;
                var lock = sz > 0 ? getFileLockState(fsMod, fp) : "empty";
                var stable = (lock === "ok" && sz > 0 && sz === info.size && mt === info.mtimeMs);
                if (stable || info.retries >= maxStabilityRetries) {
                    unstableFiles.delete(fp);
                    pendingRoots.add(info.watchNorm);
                    pendingPaths.add(fp);
                    readyAny = true;
                } else {
                    if (sz !== info.size || mt !== info.mtimeMs) {
                        // Active growth resets retry budget so large exports never time out prematurely
                        info.retries = 0;
                    } else {
                        info.retries++;
                    }
                    info.size = sz;
                    info.mtimeMs = mt;
                    stillPending = true;
                }
            }
            if (readyAny) {
                if (browseDebounceTimer) clearTimeout(browseDebounceTimer);
                browseDebounceTimer = setTimeout(flushBrowseChange, Math.min(200, browseDebounceMs));
            }
            if (stillPending && !disposed) {
                stabilityTimer = setTimeout(checkUnstableFiles, stabilityDelayMs);
            }
        }

        function trackUnstableFile(fullPath, watchNorm, size, mtimeMs) {
            unstableFiles.set(fullPath, {
                watchNorm: watchNorm,
                size: size || 0,
                mtimeMs: mtimeMs || 0,
                retries: 0
            });
            if (!stabilityTimer && !disposed) {
                stabilityTimer = setTimeout(checkUnstableFiles, stabilityDelayMs);
            }
        }

        function handleFsEvent(watchNorm, watchPath, eventType, filename) {
            if (disposed || !browseEnabled) return;
            var relStr = filename ? String(filename) : "";
            if (relStr && isPathIgnored(relStr, ignoreRules)) return;

            var fullChanged = (relStr && pathMod) ? pathMod.join(watchPath, relStr) : watchPath;
            if (relStr && isMutedPath(fullChanged)) return;
            var matchedRoot = false;
            browseRoots.forEach(function (_entry, bNorm) {
                if (pathMatchesRoot(bNorm, watchNorm) || pathMatchesRoot(watchNorm, bNorm)) matchedRoot = true;
            });
            if (!matchedRoot) return;

            if (!relStr) {
                scheduleBrowseRefresh(watchNorm, "", false);
                return;
            }

            var stat = null;
            var isGone = false;
            var isDir = false;
            try {
                stat = fsMod.statSync(fullChanged);
                isDir = Boolean(stat && stat.isDirectory && stat.isDirectory());
            } catch (_) {
                isGone = true;
            }

            if (isDir) {
                // On Windows, writing an ignored/unsupported child file emits eventType="change" on its parent dir;
                // only treat directory creation/rename (eventType="rename") as a folder tree change.
                if (eventType === "change") return;
                scheduleBrowseRefresh(watchNorm, fullChanged, false);
                return;
            }

            var ext = pathMod ? pathMod.extname(relStr).toLowerCase() : "";
            var supported = Boolean(ext && (!isBrowseMediaExt || isBrowseMediaExt(ext)));

            if (isGone) {
                // Only refresh on delete/rename if it was a supported media file, a folder (no ext), or a tracked item
                var trackedGone = Boolean(!supported && ext && isTrackedBrowsePath && isTrackedBrowsePath(fullChanged));
                if (supported || !ext || trackedGone) {
                    unstableFiles.delete(fullChanged);
                    scheduleBrowseRefresh(watchNorm, fullChanged, true);
                }
                return;
            }

            // Silently ignore unsupported files (e.g. .txt, .pdf, .pkf, .asd, .zip); check tracked only if unsupported
            if (!supported && !(isTrackedBrowsePath && isTrackedBrowsePath(fullChanged))) return;

            // Write-stability gate: defer refresh if the file is 0 bytes or actively locked (EBUSY)
            var sz = stat ? (stat.size || 0) : 0;
            var mt = stat ? (stat.mtimeMs || 0) : 0;
            var lock = sz > 0 ? getFileLockState(fsMod, fullChanged) : "empty";
            if (lock !== "ok") {
                trackUnstableFile(fullChanged, watchNorm, sz, mt);
                return;
            }
            unstableFiles.delete(fullChanged);
            scheduleBrowseRefresh(watchNorm, fullChanged, false);
        }

        function scheduleWatcherRecovery() {
            if (recoveryTimer || disposed || !browseEnabled) return;
            var delay = recoveryBackoffMs;
            recoveryTimer = setTimeout(function () {
                recoveryTimer = null;
                if (disposed || !browseEnabled) return;
                var prevErrorRoots = [];
                browseRoots.forEach(function (entry, norm) {
                    if (entry.status === "error") prevErrorRoots.push(norm);
                });
                reconcileWatchers();
                var anyStillErr = false;
                for (var i = 0; i < prevErrorRoots.length; i++) {
                    var br = browseRoots.get(prevErrorRoots[i]);
                    if (br && (br.status === "watching" || br.status === "offline")) {
                        scheduleBrowseRefresh(prevErrorRoots[i], "", false, true);
                    } else if (br && br.status === "error") {
                        anyStillErr = true;
                    }
                }
                if (anyStillErr) {
                    recoveryBackoffMs = Math.min(30000, Math.min(Math.max(baseRecoveryMs * 15, baseRecoveryMs), Math.round(recoveryBackoffMs * 2)));
                } else {
                    recoveryBackoffMs = baseRecoveryMs;
                }
            }, delay);
        }

        function checkPathExistsAsync(p, cb) {
            if (fsMod && fsMod.promises && typeof fsMod.promises.access === "function") {
                fsMod.promises.access(p).then(
                    function () { cb(true); },
                    function () { cb(false); }
                );
                return;
            }
            var ok = false;
            try { ok = Boolean(fsMod && fsMod.existsSync(p)); } catch (_) {}
            cb(ok);
        }

        function scheduleOfflineCheck() {
            if (offlineTimer || offlineCheckInFlight || disposed || !browseEnabled) return;
            offlineTimer = setTimeout(function () {
                offlineTimer = null;
                if (disposed || !browseEnabled || offlineCheckInFlight) return;
                var offlineEntries = [];
                browseRoots.forEach(function (entry, norm) {
                    if (entry.status === "offline") offlineEntries.push({ norm: norm, path: entry.path });
                });
                if (offlineEntries.length === 0) {
                    offlineBackoffMs = offlineRetryMs;
                    return;
                }
                offlineCheckInFlight = true;
                var remaining = offlineEntries.length;
                var recoveredRoots = [];
                function onOneDone() {
                    remaining--;
                    if (remaining > 0) return;
                    offlineCheckInFlight = false;
                    if (disposed || !browseEnabled) return;
                    if (recoveredRoots.length > 0) {
                        offlineBackoffMs = offlineRetryMs;
                        reconcileWatchers();
                        for (var r = 0; r < recoveredRoots.length; r++) {
                            scheduleBrowseRefresh(recoveredRoots[r], "", false, true);
                        }
                    } else {
                        var maxBackoff = Math.min(30000, Math.max(offlineRetryMs * 6, offlineRetryMs));
                        offlineBackoffMs = Math.min(maxBackoff, Math.round(offlineBackoffMs * 2));
                        var stillOffline = false;
                        browseRoots.forEach(function (entry) {
                            if (entry.status === "offline") stillOffline = true;
                        });
                        if (stillOffline) scheduleOfflineCheck();
                    }
                }
                for (var i = 0; i < offlineEntries.length; i++) {
                    (function (item) {
                        checkPathExistsAsync(item.path, function (exists) {
                            if (exists) recoveredRoots.push(item.norm);
                            onOneDone();
                        });
                    })(offlineEntries[i]);
                }
            }, offlineBackoffMs);
        }

        function reconcileWatchers() {
            if (disposed || !fsMod) return;
            var desired = new Map(); // normPath -> rawPath
            var hasOffline = false;

            if (browseEnabled) {
                browseRoots.forEach(function (entry, norm) {
                    if (fsMod.existsSync(entry.path)) {
                        desired.set(norm, entry.path);
                    } else {
                        entry.status = "offline";
                        entry.lastError = "Folder not found on disk";
                        hasOffline = true;
                    }
                });
            }

            // Deduplicate nested roots: if parent is watched recursively, skip child watcher
            var desiredKeys = new Set(desired.keys());
            var minimalDesired = new Map();
            desired.forEach(function (rawPath, normPath) {
                if (!findCoveringAncestor(normPath, desiredKeys)) {
                    minimalDesired.set(normPath, rawPath);
                }
            });

            // Close watchers no longer needed
            watchers.forEach(function (entry, normPath) {
                if (!minimalDesired.has(normPath)) {
                    try { entry.watcher.close(); } catch (_) {}
                    watchers.delete(normPath);
                }
            });

            // Open watchers for new minimal roots
            var anyOpenError = false;
            minimalDesired.forEach(function (rawPath, normPath) {
                if (watchers.has(normPath)) return;
                try {
                    var w = fsMod.watch(rawPath, { recursive: true, persistent: false }, function (evType, fname) {
                        handleFsEvent(normPath, rawPath, evType, fname);
                    });
                    w.on("error", function (err) {
                        try { w.close(); } catch (_) {}
                        watchers.delete(normPath);
                        var isStillThere = false;
                        try { isStillThere = fsMod.existsSync(rawPath); } catch (_) {}
                        var errMsg = err && err.message ? err.message : "Watcher error";
                        browseRoots.forEach(function (br, bNorm) {
                            if (bNorm === normPath || pathMatchesRoot(bNorm, normPath)) {
                                br.status = isStillThere ? "error" : "offline";
                                br.lastError = isStillThere ? errMsg : "Folder not found on disk";
                            }
                        });
                        notifyStatus();
                        if (!isStillThere) {
                            scheduleBrowseRefresh(normPath, "", false, true);
                            scheduleOfflineCheck();
                        } else {
                            scheduleWatcherRecovery();
                        }
                    });
                    watchers.set(normPath, { path: rawPath, watcher: w });
                } catch (errOpen) {
                    anyOpenError = true;
                    var brErr = browseRoots.get(normPath);
                    if (brErr) {
                        brErr.status = "error";
                        brErr.lastError = errOpen && errOpen.message ? errOpen.message : "Cannot watch folder";
                    }
                }
            });

            // Refresh statuses for all Browse roots
            browseRoots.forEach(function (entry, norm) {
                if (!browseEnabled) {
                    entry.status = "paused";
                    entry.lastError = "";
                } else if (!fsMod.existsSync(entry.path)) {
                    entry.status = "offline";
                    entry.lastError = "Folder not found on disk";
                    hasOffline = true;
                } else if (isRootCoveredByWatcher(norm)) {
                    entry.status = "watching";
                    entry.lastError = "";
                } else {
                    entry.status = "error";
                    if (!entry.lastError) entry.lastError = "Watcher unavailable";
                    anyOpenError = true;
                }
            });

            if (anyOpenError && browseEnabled) {
                scheduleWatcherRecovery();
            } else {
                recoveryBackoffMs = baseRecoveryMs;
            }
            if (hasOffline && browseEnabled) {
                scheduleOfflineCheck();
            } else {
                offlineBackoffMs = offlineRetryMs;
                if (offlineTimer) {
                    clearTimeout(offlineTimer);
                    offlineTimer = null;
                }
            }
            notifyStatus();
        }

        function applyBrowseRoots(paths) {
            var next = new Map();
            if (Array.isArray(paths)) {
                for (var i = 0; i < paths.length; i++) {
                    var raw = paths[i];
                    if (!raw || String(raw).startsWith("virtual://")) continue;
                    var norm = normalizeDirPath(raw, pathMod);
                    if (!norm || next.has(norm)) continue;
                    var prev = browseRoots.get(norm);
                    next.set(norm, {
                        path: String(raw),
                        normPath: norm,
                        status: prev ? prev.status : "idle",
                        lastError: prev ? prev.lastError : ""
                    });
                }
            }
            browseRoots = next;
        }

        function setIgnorePatterns(raw) {
            ignoreRules = parseIgnorePatterns(raw !== undefined ? raw : DEFAULT_IGNORE_PATTERNS);
        }

        function setBrowseRoots(paths) {
            applyBrowseRoots(paths);
            reconcileWatchers();
        }

        function setEnabled(flags) {
            if (flags && typeof flags.browse === "boolean") browseEnabled = flags.browse;
            reconcileWatchers();
        }

        function configure(cfg) {
            if (!cfg || typeof cfg !== "object") return;
            if (cfg.ignorePatterns !== undefined) {
                ignoreRules = parseIgnorePatterns(cfg.ignorePatterns);
            }
            if (cfg.browseRoots !== undefined) applyBrowseRoots(cfg.browseRoots);
            if (Array.isArray(cfg.mutedRoots)) {
                mutedRoots = new Set(cfg.mutedRoots.map(function (p) { return normalizeDirPath(p, pathMod); }).filter(Boolean));
            }
            if (typeof cfg.browseEnabled === "boolean") browseEnabled = cfg.browseEnabled;
            reconcileWatchers();
        }

        function getStatusSnapshot() {
            var list = [];
            browseRoots.forEach(function (entry) {
                list.push({
                    path: entry.path,
                    normPath: entry.normPath,
                    status: entry.status,
                    lastError: entry.lastError
                });
            });
            return {
                watcherCount: watchers.size,
                browseEnabled: browseEnabled,
                browseRoots: list
            };
        }

        function dispose() {
            disposed = true;
            if (browseDebounceTimer) { clearTimeout(browseDebounceTimer); browseDebounceTimer = null; }
            if (stabilityTimer) { clearTimeout(stabilityTimer); stabilityTimer = null; }
            if (recoveryTimer) { clearTimeout(recoveryTimer); recoveryTimer = null; }
            if (offlineTimer) { clearTimeout(offlineTimer); offlineTimer = null; }
            pendingRoots.clear();
            pendingPaths.clear();
            pendingDeletedPaths.clear();
            unstableFiles.clear();
            watchers.forEach(function (entry) {
                try { entry.watcher.close(); } catch (_) {}
            });
            watchers.clear();
        }

        return {
            configure: configure,
            setIgnorePatterns: setIgnorePatterns,
            setBrowseRoots: setBrowseRoots,
            setEnabled: setEnabled,
            getStatusSnapshot: getStatusSnapshot,
            dispose: dispose
        };
    }

    return {
        DEFAULT_IGNORE_PATTERNS: DEFAULT_IGNORE_PATTERNS,
        normalizeDirPath: normalizeDirPath,
        parseIgnorePatterns: parseIgnorePatterns,
        isPathIgnored: isPathIgnored,
        getFileLockState: getFileLockState,
        createWatchManager: createWatchManager
    };
});
