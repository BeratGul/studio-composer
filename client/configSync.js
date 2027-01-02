/**
 * configSync.js
 * Cross-host safe persistence for library-config-v2.json:
 * - O_EXCL ("wx") inter-process file lock with stale-lock recovery
 * - 3-way diff/merge against per-host baseline (prefs & full saves, same-collection merges)
 * - Atomic tmp+rename write with Windows EPERM/EBUSY retry
 * - Fail-safe protection against unreadable/corrupt disk configs
 */
(function (root) {
    "use strict";

    const TRANSIENT_FS_CODES = new Set(["EBUSY", "EPERM", "EACCES"]);
    const FIELD_MERGE_KINDS = {
        categories: "categories",
        categoryOrder: "string_array_cs",
        favorites: "string_array_cs",
        filterLabelColors: "string_array_cs",
        hiddenPrepackagedCategories: "string_array_cs",
        hiddenPrepackagedSubfolders: "string_array_cs",
        hiddenPrepackagedItems: "string_array_cs",
        unwatchedFolders: "string_array_ci",
        watchedSubfolders: "string_array_ci",
        nodeLabels: "map_scalar",
        customNodeNames: "map_scalar",
        audioMarkersMap: "map_scalar",
        audioInOutMap: "map_object",
        customSubdirOrder: "map_string_array_cs",
        folderDirectFilesMap: "map_string_array_ci",
        excludedSubdirsMap: "map_string_array_ci",
        excludedFilesMap: "map_string_array_ci",
        virtualSubfoldersMap: "map_folder_array"
    };

    let tmpCounter = 0;
    const sleepBuf = (typeof SharedArrayBuffer === "function" && typeof Atomics === "object" && typeof Atomics.wait === "function")
        ? new Int32Array(new SharedArrayBuffer(4))
        : null;

    function defaultSleepSync(ms) {
        const waitMs = Math.max(1, Math.floor(Number(ms) || 1));
        if (sleepBuf) {
            try {
                Atomics.wait(sleepBuf, 0, 0, waitMs);
                return;
            } catch (_e) {}
        }
        const until = Date.now() + waitMs;
        while (Date.now() < until) {}
    }

    function isPlainObject(val) {
        return Boolean(val && typeof val === "object" && !Array.isArray(val));
    }

    function hasOwn(obj, key) {
        return Boolean(obj && Object.prototype.hasOwnProperty.call(obj, key));
    }

    function deepClone(val) {
        if (val === null || val === undefined || typeof val !== "object") return val;
        if (Array.isArray(val)) return val.map(deepClone);
        const out = {};
        const keys = Object.keys(val);
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            out[k] = deepClone(val[k]);
        }
        return out;
    }

    function deepEqual(a, b) {
        if (a === b) return true;
        if (typeof a === "number" && typeof b === "number" && isNaN(a) && isNaN(b)) return true;
        if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
        const aArr = Array.isArray(a);
        const bArr = Array.isArray(b);
        if (aArr !== bArr) return false;
        if (aArr) {
            if (a.length !== b.length) return false;
            for (let i = 0; i < a.length; i++) {
                if (!deepEqual(a[i], b[i])) return false;
            }
            return true;
        }
        const aKeys = Object.keys(a);
        const bKeys = Object.keys(b);
        if (aKeys.length !== bKeys.length) return false;
        for (let i = 0; i < aKeys.length; i++) {
            const k = aKeys[i];
            if (!hasOwn(b, k) || !deepEqual(a[k], b[k])) return false;
        }
        return true;
    }

    function hasReorderedCommon(baseKeys, localKeys) {
        if (!baseKeys.length || !localKeys.length) return false;
        const baseSet = new Set(baseKeys);
        const localSet = new Set(localKeys);
        const commonBase = [];
        for (let i = 0; i < baseKeys.length; i++) {
            if (localSet.has(baseKeys[i])) commonBase.push(baseKeys[i]);
        }
        const commonLocal = [];
        for (let i = 0; i < localKeys.length; i++) {
            if (baseSet.has(localKeys[i])) commonLocal.push(localKeys[i]);
        }
        if (commonBase.length !== commonLocal.length) return false;
        for (let i = 0; i < commonBase.length; i++) {
            if (commonBase[i] !== commonLocal[i]) return true;
        }
        return false;
    }

    function mergeStringArray3Way(baseArr, localArr, diskArr, caseInsensitive) {
        const bList = Array.isArray(baseArr) ? baseArr : [];
        const lList = Array.isArray(localArr) ? localArr : [];
        const dList = Array.isArray(diskArr) ? diskArr : [];
        const keyOf = (s) => (caseInsensitive ? String(s).toLowerCase() : String(s));

        const dedup = (arr) => {
            const keys = [];
            const vals = [];
            const seen = new Set();
            for (let i = 0; i < arr.length; i++) {
                const v = arr[i];
                if (v === null || v === undefined) continue;
                const k = keyOf(v);
                if (!seen.has(k)) {
                    seen.add(k);
                    keys.push(k);
                    vals.push(v);
                }
            }
            return { keys, vals, set: seen };
        };

        const b = dedup(bList);
        const l = dedup(lList);
        const d = dedup(dList);

        const removedLocal = new Set();
        for (const k of b.set) if (!l.set.has(k)) removedLocal.add(k);
        const removedDisk = new Set();
        for (const k of b.set) if (!d.set.has(k)) removedDisk.add(k);

        const out = [];
        const outSeen = new Set();
        const pushUnique = (v) => {
            const k = keyOf(v);
            if (!outSeen.has(k)) {
                outSeen.add(k);
                out.push(v);
            }
        };

        if (hasReorderedCommon(b.keys, l.keys)) {
            for (let i = 0; i < l.vals.length; i++) {
                if (!removedDisk.has(l.keys[i])) pushUnique(l.vals[i]);
            }
            for (let i = 0; i < d.vals.length; i++) {
                if (!b.set.has(d.keys[i])) pushUnique(d.vals[i]);
            }
        } else {
            for (let i = 0; i < d.vals.length; i++) {
                if (!removedLocal.has(d.keys[i])) pushUnique(d.vals[i]);
            }
            for (let i = 0; i < l.vals.length; i++) {
                if (!b.set.has(l.keys[i])) pushUnique(l.vals[i]);
            }
        }
        return out;
    }

    function getFolderKey(folderObj) {
        if (!folderObj || typeof folderObj !== "object") return "";
        const raw = folderObj.path || folderObj.id || "";
        return String(raw).trim().toLowerCase();
    }

    function getCategoryKey(catObj) {
        if (!catObj || typeof catObj !== "object" || !catObj.id) return "";
        return String(catObj.id);
    }

    function mergePlainObject3Way(baseObj, localObj, diskObj) {
        if (!isPlainObject(localObj) || !isPlainObject(diskObj)) {
            return deepClone(localObj);
        }
        const bObj = isPlainObject(baseObj) ? baseObj : null;
        const out = {};
        const keySet = new Set(Object.keys(diskObj));
        for (const k of Object.keys(localObj)) keySet.add(k);
        if (bObj) for (const k of Object.keys(bObj)) keySet.add(k);

        for (const k of keySet) {
            const inB = Boolean(bObj && hasOwn(bObj, k));
            const inL = hasOwn(localObj, k);
            const inD = hasOwn(diskObj, k);
            if (!bObj) {
                if (inL && inD) {
                    const lv = localObj[k];
                    const dv = diskObj[k];
                    out[k] = (lv === null || lv === undefined) && (dv !== null && dv !== undefined)
                        ? deepClone(dv)
                        : deepClone(lv);
                } else if (inL) {
                    out[k] = deepClone(localObj[k]);
                } else if (inD) {
                    out[k] = deepClone(diskObj[k]);
                }
                continue;
            }
            const localUnchanged = (inL === inB) && (!inL || deepEqual(localObj[k], bObj[k]));
            const diskUnchanged = (inD === inB) && (!inD || deepEqual(diskObj[k], bObj[k]));
            if (localUnchanged) {
                if (inD) out[k] = deepClone(diskObj[k]);
            } else if (diskUnchanged) {
                if (inL) out[k] = deepClone(localObj[k]);
            } else if (inL) {
                out[k] = deepClone(localObj[k]);
            } else if (inD) {
                out[k] = deepClone(diskObj[k]);
            }
        }
        return out;
    }

    function mergeKeyedObjects3Way(baseArr, localArr, diskArr, getKey, mergeItemFn) {
        const index = (arr) => {
            const keys = [];
            const map = new Map();
            const list = Array.isArray(arr) ? arr : [];
            for (let i = 0; i < list.length; i++) {
                const item = list[i];
                const k = getKey(item);
                if (!k || map.has(k)) continue;
                keys.push(k);
                map.set(k, item);
            }
            return { keys, map };
        };

        const b = index(baseArr);
        const l = index(localArr);
        const d = index(diskArr);

        const resolved = new Map();
        const allKeys = new Set([...d.keys, ...l.keys, ...b.keys]);
        for (const id of allKeys) {
            const inB = b.map.has(id);
            const inL = l.map.has(id);
            const inD = d.map.has(id);
            const bItem = b.map.get(id);
            const lItem = l.map.get(id);
            const dItem = d.map.get(id);

            if (inL && inD) {
                if (inB && deepEqual(lItem, bItem)) resolved.set(id, deepClone(dItem));
                else if (inB && deepEqual(dItem, bItem)) resolved.set(id, deepClone(lItem));
                else resolved.set(id, mergeItemFn(inB ? bItem : null, lItem, dItem));
            } else if (inL && !inD) {
                // Keep newly added local item OR locally modified item even if disk deleted it
                if (!inB || !deepEqual(lItem, bItem)) resolved.set(id, deepClone(lItem));
            } else if (!inL && inD) {
                // Keep newly added disk item OR concurrently modified disk item even if local deleted it
                if (!inB || !deepEqual(dItem, bItem)) resolved.set(id, deepClone(dItem));
            }
        }

        const primaryOrder = hasReorderedCommon(b.keys, l.keys) ? l.keys : d.keys;
        const secondaryOrder = primaryOrder === l.keys ? d.keys : l.keys;
        const out = [];
        const emitted = new Set();
        const emit = (id) => {
            if (resolved.has(id) && !emitted.has(id)) {
                emitted.add(id);
                out.push(resolved.get(id));
            }
        };
        for (let i = 0; i < primaryOrder.length; i++) emit(primaryOrder[i]);
        for (let i = 0; i < secondaryOrder.length; i++) emit(secondaryOrder[i]);
        for (const id of resolved.keys()) emit(id);
        return out;
    }

    function mergeCategoryItem(baseCat, localCat, diskCat, enforceFn) {
        const bCat = isPlainObject(baseCat) ? baseCat : null;
        const out = deepClone(diskCat);
        const scalarKeys = new Set([...Object.keys(diskCat), ...Object.keys(localCat)]);
        if (bCat) for (const k of Object.keys(bCat)) scalarKeys.add(k);
        scalarKeys.delete("folders");
        scalarKeys.delete("files");

        for (const k of scalarKeys) {
            const inB = Boolean(bCat && hasOwn(bCat, k));
            const inL = hasOwn(localCat, k);
            const inD = hasOwn(diskCat, k);
            if (inB && inL === inB && (!inL || deepEqual(localCat[k], bCat[k]))) {
                if (inD) out[k] = deepClone(diskCat[k]);
                else delete out[k];
            } else if (inL) {
                out[k] = deepClone(localCat[k]);
            }
        }

        out.folders = mergeKeyedObjects3Way(
            bCat ? bCat.folders : [],
            localCat.folders,
            diskCat.folders,
            getFolderKey,
            mergePlainObject3Way
        );
        out.files = mergeStringArray3Way(
            bCat ? bCat.files : [],
            localCat.files,
            diskCat.files,
            true
        );
        return typeof enforceFn === "function" ? enforceFn(out) : out;
    }

    function mergeMap3Way(baseMap, localMap, diskMap, valueKind) {
        const bMap = isPlainObject(baseMap) ? baseMap : {};
        const lMap = isPlainObject(localMap) ? localMap : {};
        const dMap = isPlainObject(diskMap) ? diskMap : {};
        const out = {};
        const keys = new Set([...Object.keys(dMap), ...Object.keys(lMap), ...Object.keys(bMap)]);

        for (const m of keys) {
            const inB = hasOwn(bMap, m);
            const inL = hasOwn(lMap, m);
            const inD = hasOwn(dMap, m);
            const localUnchanged = (inL === inB) && (!inL || deepEqual(lMap[m], bMap[m]));
            const diskUnchanged = (inD === inB) && (!inD || deepEqual(dMap[m], bMap[m]));

            if (localUnchanged) {
                if (inD) out[m] = deepClone(dMap[m]);
            } else if (diskUnchanged) {
                if (inL) out[m] = deepClone(lMap[m]);
            } else if (inL && inD) {
                if (valueKind === "string_array_ci") {
                    out[m] = mergeStringArray3Way(inB ? bMap[m] : [], lMap[m], dMap[m], true);
                } else if (valueKind === "string_array_cs") {
                    out[m] = mergeStringArray3Way(inB ? bMap[m] : [], lMap[m], dMap[m], false);
                } else if (valueKind === "folder_array") {
                    out[m] = mergeKeyedObjects3Way(inB ? bMap[m] : [], lMap[m], dMap[m], getFolderKey, mergePlainObject3Way);
                } else if (valueKind === "object") {
                    out[m] = mergePlainObject3Way(inB ? bMap[m] : null, lMap[m], dMap[m]);
                } else {
                    out[m] = deepClone(lMap[m]);
                }
            } else if (inL && !inD) {
                out[m] = deepClone(lMap[m]);
            } else if (!inL && inD) {
                out[m] = deepClone(dMap[m]);
            }
        }
        return out;
    }

    function mergeFieldValue(key, baseVal, hasBase, localVal, diskVal, hasDisk, enforceFn) {
        if (hasBase && deepEqual(localVal, baseVal)) {
            return hasDisk ? deepClone(diskVal) : deepClone(localVal);
        }
        if (hasBase && hasDisk && deepEqual(diskVal, baseVal)) {
            return deepClone(localVal);
        }
        if (!hasDisk) {
            return deepClone(localVal);
        }
        const kind = FIELD_MERGE_KINDS[key] || "scalar";
        if (kind === "categories") {
            const mergedCats = mergeKeyedObjects3Way(
                hasBase ? baseVal : [],
                localVal,
                diskVal,
                getCategoryKey,
                (bC, lC, dC) => mergeCategoryItem(bC, lC, dC, enforceFn)
            );
            return typeof enforceFn === "function" ? mergedCats.map((c) => enforceFn(c)) : mergedCats;
        }
        if (kind === "string_array_cs") return mergeStringArray3Way(hasBase ? baseVal : [], localVal, diskVal, false);
        if (kind === "string_array_ci") return mergeStringArray3Way(hasBase ? baseVal : [], localVal, diskVal, true);
        if (kind === "map_scalar") return mergeMap3Way(hasBase ? baseVal : {}, localVal, diskVal, "scalar");
        if (kind === "map_object") return mergeMap3Way(hasBase ? baseVal : {}, localVal, diskVal, "object");
        if (kind === "map_string_array_cs") return mergeMap3Way(hasBase ? baseVal : {}, localVal, diskVal, "string_array_cs");
        if (kind === "map_string_array_ci") return mergeMap3Way(hasBase ? baseVal : {}, localVal, diskVal, "string_array_ci");
        if (kind === "map_folder_array") return mergeMap3Way(hasBase ? baseVal : {}, localVal, diskVal, "folder_array");
        return deepClone(localVal);
    }

    function mergeConfigThreeWay(base, local, disk, opts) {
        const o = opts || {};
        const enforceFn = typeof o.enforceCategoryProtection === "function" ? o.enforceCategoryProtection : null;
        if (!isPlainObject(disk)) {
            const fresh = deepClone(local || {});
            if (enforceFn && Array.isArray(fresh.categories)) {
                fresh.categories = fresh.categories.map((c) => enforceFn(c));
            }
            return fresh;
        }

        // A freshly parsed disk object is private to this transaction. Public callers
        // still get an independent result without a second copy of every merged field.
        const out = o.ownDisk ? disk : {};
        const prefOnly = o.scope === "prefs" && Array.isArray(o.prefKeys);
        const allowedKeys = prefOnly ? o.prefKeys : Object.keys(local || {});
        const baseObj = isPlainObject(base) ? base : null;

        if (!o.ownDisk) {
            const keys = new Set(allowedKeys);
            for (const k of Object.keys(disk)) {
                if (!keys.has(k) || !hasOwn(local, k)) out[k] = deepClone(disk[k]);
            }
        }
        for (let i = 0; i < allowedKeys.length; i++) {
            const k = allowedKeys[i];
            if (!hasOwn(local, k)) continue;
            const hasBase = Boolean(baseObj && hasOwn(baseObj, k));
            const hasDisk = hasOwn(disk, k);
            if (hasBase && hasDisk && o.conflicts && o.prefKeys?.includes(k) &&
                !FIELD_MERGE_KINDS[k] && !deepEqual(local[k], baseObj[k]) &&
                !deepEqual(disk[k], baseObj[k]) && !deepEqual(disk[k], local[k])) {
                o.conflicts.push(k);
            }
            out[k] = mergeFieldValue(
                k,
                hasBase ? baseObj[k] : undefined,
                hasBase,
                local[k],
                hasDisk ? disk[k] : undefined,
                hasDisk,
                enforceFn
            );
        }

        if (enforceFn && Array.isArray(out.categories)) {
            out.categories = out.categories.map((c) => enforceFn(c));
        }
        return out;
    }

    function readConfigFileSafe(fsMod, configPath, opts) {
        const o = opts || {};
        const retries = typeof o.retries === "number" ? Math.max(0, o.retries) : 3;
        const retryDelayMs = typeof o.retryDelayMs === "number" ? Math.max(1, o.retryDelayMs) : 12;
        const sleepFn = typeof o.sleepFn === "function" ? o.sleepFn : defaultSleepSync;

        let lastErr = null;
        for (let attempt = 0; attempt <= retries; attempt++) {
            try {
                // Only ENOENT means absent. A failed access check can also mean EACCES.
                const raw = fsMod.readFileSync(configPath, "utf8");
                if (raw === o.skipRaw && typeof raw === "string") return { ok: true, unchanged: true };
                let mtimeMs = 0;
                try { mtimeMs = Math.floor(fsMod.statSync(configPath).mtimeMs || 0); } catch (_st) {}
                try {
                    const parsed = JSON.parse(raw);
                    if (!isPlainObject(parsed)) {
                        return { ok: false, exists: true, reason: "disk_corrupt", raw, error: new Error("Config root is not a JSON object") };
                    }
                    return { ok: true, exists: true, data: parsed, raw, mtimeMs };
                } catch (parseErr) {
                    return { ok: false, exists: true, reason: "disk_corrupt", raw, error: parseErr };
                }
            } catch (readErr) {
                if (readErr && readErr.code === "ENOENT") {
                    return { ok: true, exists: false, data: null, mtimeMs: 0 };
                }
                lastErr = readErr;
                if (attempt < retries && readErr && TRANSIENT_FS_CODES.has(readErr.code)) {
                    sleepFn(retryDelayMs);
                    continue;
                }
                break;
            }
        }
        return { ok: false, exists: true, reason: "disk_read_error", error: lastErr };
    }

    function acquireFileLock(fsMod, lockPath, opts) {
        const o = opts || {};
        const timeoutMs = typeof o.lockTimeoutMs === "number" ? Math.max(0, o.lockTimeoutMs) : 600;
        const retryDelayMs = typeof o.retryDelayMs === "number" ? Math.max(1, o.retryDelayMs) : 10;
        const staleLockMs = typeof o.staleLockMs === "number" ? Math.max(500, o.staleLockMs) : 15000;
        const nowFn = typeof o.nowFn === "function" ? o.nowFn : Date.now;
        const sleepFn = typeof o.sleepFn === "function" ? o.sleepFn : defaultSleepSync;
        const pid = (typeof o.pid === "number") ? o.pid : (typeof process !== "undefined" && process.pid ? process.pid : 0);

        const startMs = nowFn();
        const token = `${pid}_${startMs}_${++tmpCounter}_${Math.random().toString(36).slice(2, 8)}`;

        while (true) {
            const attemptNow = nowFn();
            const payload = JSON.stringify({ pid, token, ts: attemptNow });
            try {
                fsMod.writeFileSync(lockPath, payload, { encoding: "utf8", flag: "wx" });
                return { ok: true, lockPath, token };
            } catch (err) {
                const code = err && err.code;
                const isExists = code === "EEXIST";
                const isTransient = Boolean(code && TRANSIENT_FS_CODES.has(code));
                if (!isExists && !isTransient) {
                    return { ok: false, reason: "lock_error", error: err };
                }

                const now = nowFn();
                if (isExists) {
                    // Inspect lock age and atomically move aside only if provably stale
                    let lockTs = null;
                    try {
                        const st = fsMod.statSync(lockPath);
                        if (st && isFinite(st.mtimeMs)) lockTs = st.mtimeMs;
                    } catch (_stErr) {}
                    try {
                        const parsed = JSON.parse(fsMod.readFileSync(lockPath, "utf8"));
                        if (parsed && typeof parsed.ts === "number" && isFinite(parsed.ts)) {
                            lockTs = lockTs === null ? parsed.ts : Math.max(lockTs, parsed.ts);
                        }
                    } catch (_rdErr) {}

                    if (lockTs !== null && (now - lockTs) >= staleLockMs) {
                        const staleTmp = `${lockPath}.stale.${token}`;
                        try {
                            fsMod.renameSync(lockPath, staleTmp);
                            try { fsMod.unlinkSync(staleTmp); } catch (_uStale) {}
                            continue;
                        } catch (renErr) {
                            if (renErr && renErr.code === "ENOENT") continue;
                        }
                    }
                }

                const elapsed = now - startMs;
                if (elapsed >= timeoutMs) {
                    return { ok: false, reason: isExists ? "lock_timeout" : "lock_error", error: err };
                }
                sleepFn(Math.min(retryDelayMs, Math.max(1, timeoutMs - elapsed)));
            }
        }
    }

    function releaseFileLock(fsMod, lockHandle, sleepFn) {
        if (!lockHandle || !lockHandle.ok || !lockHandle.lockPath) return;
        const pause = typeof sleepFn === "function" ? sleepFn : defaultSleepSync;
        try {
            const raw = fsMod.readFileSync(lockHandle.lockPath, "utf8");
            const parsed = JSON.parse(raw);
            if (!parsed || parsed.token !== lockHandle.token) return;
        } catch (_e) {
            return;
        }
        for (let attempt = 0; attempt < 4; attempt++) {
            try {
                fsMod.unlinkSync(lockHandle.lockPath);
                return;
            } catch (uErr) {
                if (!uErr || uErr.code === "ENOENT") return;
                if (attempt < 3 && TRANSIENT_FS_CODES.has(uErr.code)) {
                    pause(5);
                    continue;
                }
                return;
            }
        }
    }

    function saveConfigAtomic(opts) {
        const o = opts || {};
        const fsMod = o.fs;
        const pathMod = o.path;
        const configPath = o.configPath;
        if (!fsMod || !configPath) {
            return { ok: false, reason: "invalid_args" };
        }

        const nowFn = typeof o.nowFn === "function" ? o.nowFn : Date.now;
        const sleepFn = typeof o.sleepFn === "function" ? o.sleepFn : defaultSleepSync;
        const pid = (typeof o.pid === "number") ? o.pid : (typeof process !== "undefined" && process.pid ? process.pid : 0);
        const renameRetries = typeof o.renameRetries === "number" ? Math.max(0, o.renameRetries) : 6;
        const renameRetryDelayMs = typeof o.renameRetryDelayMs === "number" ? Math.max(1, o.renameRetryDelayMs) : 15;
        const lockPath = `${configPath}.lock`;

        const lock = acquireFileLock(fsMod, lockPath, {
            lockTimeoutMs: o.lockTimeoutMs,
            retryDelayMs: o.retryDelayMs,
            staleLockMs: o.staleLockMs,
            nowFn,
            sleepFn,
            pid
        });
        if (!lock.ok) {
            return { ok: false, reason: lock.reason, error: lock.error };
        }

        let tmpPath = null;
        try {
            const readRes = readConfigFileSafe(fsMod, configPath, {
                retries: o.readRetries ?? 3,
                retryDelayMs: 10,
                sleepFn
            });
            if (!readRes.ok) {
                return { ok: false, reason: readRes.reason, error: readRes.error };
            }

            if (!readRes.exists && o.configDiskReadFailed && pathMod) {
                const parentDir = pathMod.dirname(configPath);
                if (parentDir && !fsMod.existsSync(parentDir)) {
                    return { ok: false, reason: "disk_read_error", error: new Error("Config directory unavailable") };
                }
            }

            const mergedFromDisk = Boolean(readRes.exists && readRes.data);
            const conflicts = [];
            const diskChanged = readRes.raw !== o.knownRaw;
            const outData = mergeConfigThreeWay(o.base, o.local, readRes.data, {
                scope: o.scope || "all",
                prefKeys: o.prefKeys,
                enforceCategoryProtection: o.enforceCategoryProtection,
                ownDisk: true,
                conflicts
            });

            tmpPath = `${configPath}.${pid}_${nowFn()}_${++tmpCounter}.tmp`;
            const raw = JSON.stringify(outData);
            fsMod.writeFileSync(tmpPath, raw, "utf8");

            let renameErr = null;
            for (let attempt = 0; attempt <= renameRetries; attempt++) {
                try {
                    // A suspended Adobe process may resume after stale-lock recovery.
                    if (JSON.parse(fsMod.readFileSync(lockPath, "utf8")).token !== lock.token) {
                        return { ok: false, reason: "lock_lost" };
                    }
                    fsMod.renameSync(tmpPath, configPath);
                    renameErr = null;
                    tmpPath = null;
                    break;
                } catch (err) {
                    renameErr = err;
                    if (attempt < renameRetries && err && TRANSIENT_FS_CODES.has(err.code)) {
                        sleepFn(renameRetryDelayMs);
                        continue;
                    }
                    break;
                }
            }
            if (renameErr) {
                return { ok: false, reason: "write_error", error: renameErr };
            }

            let mtimeMs = 0;
            try { mtimeMs = Math.floor(fsMod.statSync(configPath).mtimeMs || 0); } catch (_st) {}
            return { ok: true, data: outData, raw, diskChanged, conflicts, mergedFromDisk, mtimeMs };
        } catch (err) {
            return { ok: false, reason: "write_error", error: err };
        } finally {
            if (tmpPath) {
                try { if (fsMod.existsSync(tmpPath)) fsMod.unlinkSync(tmpPath); } catch (_uTmp) {}
            }
            releaseFileLock(fsMod, lock, sleepFn);
        }
    }

    const api = {
        deepClone,
        deepEqual,
        mergeStringArray3Way,
        mergeKeyedObjects3Way,
        mergeMap3Way,
        mergeConfigThreeWay,
        readConfigFileSafe,
        acquireFileLock,
        releaseFileLock,
        saveConfigAtomic
    };

    if (root) root.SCConfigSync = api;
    if (typeof module === "object" && module.exports) {
        module.exports = api;
    }
})(typeof window !== "undefined" ? window : globalThis);
