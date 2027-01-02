/* Studio Composer - Host ExtendScript for Premiere Pro (PPRO) & After Effects (AEFT) */

/* Strict ES3 JSON polyfill for After Effects ExtendScript (lacks built-in JSON) */
if (typeof JSON === "undefined") {
    var JSON = {};
    (function () {
        var rxEsc = /[\\"\u0000-\u001f\u007f-\u009f]/g;
        var escMap = { "\b": "\\b", "\t": "\\t", "\n": "\\n", "\f": "\\f", "\r": "\\r", '"': '\\"', "\\": "\\\\" };
        function quoteStr(s) {
            rxEsc.lastIndex = 0;
            return '"' + String(s).replace(rxEsc, function (ch) {
                if (escMap[ch]) return escMap[ch];
                return "\\u" + ("0000" + ch.charCodeAt(0).toString(16)).slice(-4);
            }) + '"';
        }
        function serializeVal(val) {
            if (val === null) return "null";
            var t = typeof val;
            if (t === "string") return quoteStr(val);
            if (t === "number") return isFinite(val) ? String(val) : "null";
            if (t === "boolean") return val ? "true" : "false";
            if (t === "object") {
                if (val instanceof Array) {
                    var arrOut = [];
                    for (var i = 0; i < val.length; i++) {
                        var itemStr = serializeVal(val[i]);
                        arrOut.push(itemStr === undefined ? "null" : itemStr);
                    }
                    return "[" + arrOut.join(",") + "]";
                }
                var objOut = [];
                for (var k in val) {
                    if (Object.prototype.hasOwnProperty.call(val, k)) {
                        var vStr = serializeVal(val[k]);
                        if (vStr !== undefined) objOut.push(quoteStr(k) + ":" + vStr);
                    }
                }
                return "{" + objOut.join(",") + "}";
            }
            return undefined;
        }
        JSON.stringify = function (val) {
            var res = serializeVal(val);
            return res === undefined ? "null" : res;
        };
        JSON.parse = function (txt) {
            var src = String(txt).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
            var rxOne = /^[\],:{}\s]*$/;
            var rxTwo = /\\(?:["\\\/bfnrt]|u[0-9a-fA-F]{4})/g;
            var rxThree = /"[^"\\\n\r]*"|true|false|null|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?/g;
            var rxFour = /(?:^|:|,)(?:\s*\[)+/g;
            if (rxOne.test(src.replace(rxTwo, "@").replace(rxThree, "]").replace(rxFour, ""))) {
                return eval("(" + src + ")");
            }
            throw new SyntaxError("JSON.parse");
        };
    })();
}

function scIsAfterEffectsHost() {
    return typeof app !== "undefined" && app.project && typeof app.project.importFile === "function" && typeof CompItem !== "undefined";
}

function scEscapeJsonString(str) {
    if (str === null || str === undefined) return "";
    return String(str).replace(/[\\"\u0000-\u001f]/g, function (ch) {
        if (ch === "\\") return "\\\\";
        if (ch === '"') return '\\"';
        if (ch === "\r") return "\\r";
        if (ch === "\n") return "\\n";
        if (ch === "\t") return "\\t";
        if (ch === "\b") return "\\b";
        if (ch === "\f") return "\\f";
        return "\\u" + ("0000" + ch.charCodeAt(0).toString(16)).slice(-4);
    });
}

function scJsonResponse(ok, message, extraJson) {
    var base = '{"ok":' + (ok ? "true" : "false") + ',"message":"' + scEscapeJsonString(message) + '"';
    if (extraJson) {
        base += "," + extraJson;
    }
    base += "}";
    return base;
}

function scNormalizePath(p) {
    if (!p) return "";
    return String(p).replace(/^\\\\\?\\/, "").replace(/\//g, "\\").toLowerCase();
}

function scIsAudioOnlyExtension(filePath) {
    var lower = String(filePath).toLowerCase();
    var audioExts = [".mp3", ".wav", ".flac", ".ogg", ".m4a", ".aac", ".aif", ".aiff", ".wma"];
    for (var i = 0; i < audioExts.length; i++) {
        if (lower.indexOf(audioExts[i], lower.length - audioExts[i].length) !== -1) {
            return true;
        }
    }
    return false;
}

function scIsStillImageExtension(filePath) {
    var lower = String(filePath).toLowerCase();
    return /\.(ai|eps|bmp|dib|rle|dpx|gif|ico|jpeg|jpg|jpe|jfif|png|psd|ptl|prtl|tga|tiff?|webp|svg)$/i.test(lower);
}

function scIsMogrtExtension(filePath) {
    return /\.mogrt$/i.test(String(filePath));
}

function scIsPrprojExtension(filePath) {
    return /\.prproj$/i.test(String(filePath));
}

function scIsAepExtension(filePath) {
    return /\.(aep|aet)$/i.test(String(filePath));
}

function scIsFfxExtension(filePath) {
    return /\.ffx$/i.test(String(filePath));
}

/* Get directory of the currently open Premiere Pro / After Effects project */
function scGetProjectDir() {
    try {
        if (typeof app !== "undefined" && app.project && app.project.path) {
            var pf = new File(app.project.path);
            if (pf.parent) return pf.parent.fsName;
        }
        if (typeof app !== "undefined" && app.project && app.project.file && app.project.file.parent) {
            return app.project.file.parent.fsName;
        }
    } catch (e) {}
    return "";
}

function scShortPathHash(str) {
    var s = scNormalizePath(str);
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0;
    }
    var hex = h.toString(16);
    while (hex.length < 8) hex = "0" + hex;
    return hex;
}

/* Resolve file to import based on footageSaveMode ("link_original" vs "copy_to_project") */
function scResolveFootageFile(sourceFile, projectDirPath) {
    if (!projectDirPath) return sourceFile;
    try {
        var projFolder = new Folder(projectDirPath);
        if (!projFolder.exists) return sourceFile;

        var targetDir = new Folder(projFolder.fsName + "/Studio Composer Footage");
        if (!targetDir.exists) {
            targetDir.create();
        }
        if (sourceFile.parent && scNormalizePath(sourceFile.parent.fsName) === scNormalizePath(targetDir.fsName)) {
            return sourceFile;
        }
        var rawName = decodeURI(sourceFile.name);
        var dotIdx = rawName.lastIndexOf(".");
        var dirHash = scShortPathHash(sourceFile.parent ? sourceFile.parent.fsName : sourceFile.fsName);
        var uniqueName = (dotIdx > 0)
            ? (rawName.substring(0, dotIdx) + "_" + dirHash + rawName.substring(dotIdx))
            : (rawName + "_" + dirHash);
        var destFile = new File(targetDir.fsName + "/" + uniqueName);
        var needCopy = !destFile.exists;
        if (!needCopy) {
            try {
                var srcLen = Number(sourceFile.length);
                var dstLen = Number(destFile.length);
                var srcMod = sourceFile.modified ? sourceFile.modified.getTime() : 0;
                var dstMod = destFile.modified ? destFile.modified.getTime() : 0;
                if (srcLen !== dstLen || (srcMod > 0 && dstMod > 0 && srcMod > dstMod)) {
                    needCopy = true;
                }
            } catch (eCmp) {
                needCopy = true;
            }
        }
        if (needCopy) {
            var copyOk = false;
            try { copyOk = Boolean(sourceFile.copy(destFile.fsName)); } catch (eCp) { copyOk = false; }
            if (!copyOk) {
                try { if (destFile.exists) destFile.remove(); } catch (eRmPartial) {}
                return sourceFile;
            }
        }
        if (destFile.exists) {
            return destFile;
        }
    } catch (e) {}
    return sourceFile;
}

/* Enable QE DOM at most once per ExtendScript session */
function scEnsureQEOnce() {
    try {
        if ((typeof qe === "undefined" || !qe || !qe.project) && typeof app !== "undefined" && typeof app.enableQE === "function") {
            app.enableQE();
        }
        return (typeof qe !== "undefined" && qe && qe.project) ? true : false;
    } catch (e) {}
    return false;
}

/* Get active QE sequence */
function scGetQESequence() {
    try {
        if (scEnsureQEOnce()) {
            return qe.project.getActiveSequence();
        }
    } catch (e) {}
    return null;
}

function scMakeTimelineCurrent() {
    try {
        var qeSeq = scGetQESequence();
        if (qeSeq && typeof qeSeq.makeCurrent === "function") {
            qeSeq.makeCurrent();
            return true;
        }
    } catch (e) {}
    return false;
}

/* Add new video and/or audio tracks to the active Premiere Pro sequence using QE DOM */
function scAddSequenceTracks(seq, numVideoToAdd, numAudioToAdd) {
    var vAdd = numVideoToAdd || 0;
    var aAdd = numAudioToAdd || 0;
    if (vAdd <= 0 && aAdd <= 0) return true;

    try {
        var numV = seq.videoTracks.numTracks;
        var numA = seq.audioTracks.numTracks;
        var audioTrackType = 1; // 1 = Standard Stereo track
        var qeSeq = scGetQESequence();
        if (qeSeq && typeof qeSeq.addTracks === "function") {
            qeSeq.addTracks(vAdd, numV, aAdd, audioTrackType, numA, 0, 0);
            return (seq.videoTracks.numTracks >= numV + vAdd) && (seq.audioTracks.numTracks >= numA + aAdd);
        }
    } catch (e) {}
    return false;
}

/* Native OS folder dialog via ExtendScript */
function scPickFolderDialog(promptText) {
    try {
        var folder = Folder.selectDialog(promptText || "Select Folder to Add to My Library");
        if (folder && folder.exists) {
            var escaped = scEscapeJsonString(folder.fsName);
            return scJsonResponse(true, "Folder selected", '"path":"' + escaped + '","paths":["' + escaped + '"]');
        }
        return scJsonResponse(false, "Cancelled");
    } catch (e) {
        return scJsonResponse(false, "Error opening folder dialog: " + e.toString());
    }
}

/* Native OS modern dark-mode file dialog via ExtendScript (File.openDialog with multi-select) */
function scPickFilesDialog(promptText) {
    try {
        var filterStr = "Supported Media:*.mp3;*.wav;*.flac;*.ogg;*.m4a;*.aac;*.aif;*.aiff;*.wma;*.mp4;*.mov;*.webm;*.mkv;*.avi;*.m4v;*.mpg;*.mpeg;*.wmv;*.png;*.jpg;*.jpeg;*.gif;*.webp;*.bmp;*.svg;*.psd;*.ai;*.eps;*.tif;*.tiff;*.tga;*.dpx;*.ico;*.mogrt;*.prproj;*.aep";
        var selected = File.openDialog(promptText || "Select Media Files", filterStr, true);
        if (!selected) {
            return scJsonResponse(false, "Cancelled");
        }
        var items = (selected instanceof Array) ? selected : [selected];
        var pathsJson = [];
        for (var i = 0; i < items.length; i++) {
            if (items[i] && items[i].fsName) {
                pathsJson.push('"' + scEscapeJsonString(items[i].fsName) + '"');
            }
        }
        if (pathsJson.length > 0) {
            return scJsonResponse(true, "Files selected", '"paths":[' + pathsJson.join(",") + ']');
        }
        return scJsonResponse(false, "Cancelled");
    } catch (e) {
        return scJsonResponse(false, "Error opening file dialog: " + e.toString());
    }
}

/* Find or create a bin in Premiere Pro */
function scFindOrCreatePProBin(parentBin, binName) {
    for (var i = 0; i < parentBin.children.numItems; i++) {
        var child = parentBin.children[i];
        if (child && child.type === 2 /* ProjectItemType.BIN */ && child.name === binName) {
            return child;
        }
    }
    return parentBin.createBin(binName);
}

/* Native C++ O(1) lookup for an already-imported Premiere Pro ProjectItem (avoids O(P) ExtendScript bridge walk) */
function scLookupPProItemFast(rawPath, targetNormPath, preferredBin) {
    if (!targetNormPath) return null;
    // 1. Native C++ index lookup (always reflects live bin state, zero stale-object risk, avoids O(B^2) preferredBin RB-tree walk)
    try {
        var rootBin = app && app.project ? app.project.rootItem : null;
        if (rootBin && typeof rootBin.findItemsMatchingMediaPath === "function") {
            var canonPath = String(rawPath);
            try {
                var fObj = new File(canonPath);
                if (fObj && fObj.fsName) canonPath = fObj.fsName;
            } catch (eFn) {}
            var hits = rootBin.findItemsMatchingMediaPath(canonPath, 1);
            if (hits && hits.length > 0) {
                for (var h = 0; h < hits.length; h++) {
                    var hit = hits[h];
                    if (!hit) continue;
                    try {
                        var hmp = hit.getMediaPath();
                        if (hmp && scNormalizePath(hmp) === targetNormPath) {
                            return hit;
                        }
                    } catch (eHm) {}
                }
            }
            return null;
        }
    } catch (eNat) {}

    // 2. Fallback when findItemsMatchingMediaPath is unavailable: check preferredBin only
    return scFindPProItemByPath(preferredBin, targetNormPath);
}

/* Search recursively inside a Premiere Pro bin for an already-imported file */
function scFindPProItemByPath(bin, targetNormPath) {
    if (!bin || !bin.children) return null;
    for (var i = 0; i < bin.children.numItems; i++) {
        var item = bin.children[i];
        if (!item) continue;
        if (item.type === 2 /* BIN */) {
            var found = scFindPProItemByPath(item, targetNormPath);
            if (found) return found;
        } else {
            try {
                var mediaPath = item.getMediaPath();
                if (mediaPath && scNormalizePath(mediaPath) === targetNormPath) {
                    return item;
                }
            } catch (e) {}
        }
    }
    return null;
}

/* Single-fetch O(log C) binary search on sorted Premiere track.clips: returns { index, clip } for last clip with start.seconds < limitSec */
function scFindLastClipStartingBeforeWithClip(clips, limitSec) {
    var n = clips ? clips.numItems : 0;
    if (n <= 0) return { index: -1, clip: null };
    var lo = 0;
    var hi = n - 1;
    var ans = -1;
    var ansClip = null;
    while (lo <= hi) {
        var mid = (lo + hi) >> 1;
        var cl = clips[mid];
        var cs = (cl && cl.start) ? Number(cl.start.seconds) : 0;
        if (cs < limitSec) {
            ans = mid;
            ansClip = cl;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return { index: ans, clip: ansClip };
}

/* O(log C) binary search on sorted Premiere track.clips: last index with start.seconds < limitSec */
function scFindLastClipStartingBefore(clips, limitSec) {
    return scFindLastClipStartingBeforeWithClip(clips, limitSec).index;
}

/* O(1) hinted / O(log C) lookup of the closest clip on a single track at a known start time */
function scFindClipOnTrackAtTime(track, targetSec, tolSec, excludeIds, matchNodeId, hintIdx) {
    if (!track || !track.clips) return null;
    var clips = track.clips;
    var n = clips.numItems;
    if (n <= 0) return null;
    var tol = (tolSec !== undefined && tolSec !== null) ? Number(tolSec) : 0.05;

    // Fast 1-call hint probe when caller knows expected insertion index (avoids ~10x ITrack::GetTrackItems vector copies)
    if (hintIdx !== undefined && hintIdx !== null && hintIdx >= 0 && hintIdx < n) {
        var hc = clips[hintIdx];
        if (hc && hc.start) {
            var hcs = Number(hc.start.seconds);
            var hExcluded = Boolean(excludeIds && hc.nodeId && excludeIds[String(hc.nodeId)]);
            if (matchNodeId && hc.nodeId && String(hc.nodeId) === String(matchNodeId)) {
                return { clip: hc, clipIndex: hintIdx };
            }
            if (!matchNodeId && !hExcluded && Math.abs(hcs - targetSec) <= 0.002) {
                return { clip: hc, clipIndex: hintIdx };
            }
        }
    }

    var searchRes = scFindLastClipStartingBeforeWithClip(clips, targetSec + tol);
    var idx = searchRes.index;
    var idxClip = searchRes.clip;
    if (idx < 0) idx = 0;
    // Check idx + 1 in case of floating-point boundary, then walk backwards picking the closest start time
    var startScan = (idx + 1 < n) ? (idx + 1) : idx;
    var bestMatch = null;
    var bestDist = tol + 1;
    for (var i = startScan; i >= 0; i--) {
        var cl = (i === searchRes.index && idxClip) ? idxClip : clips[i];
        if (!cl) continue;
        var cs = cl.start ? Number(cl.start.seconds) : 0;
        var ce = cl.end ? Number(cl.end.seconds) : cs;
        if (matchNodeId && cl.nodeId && String(cl.nodeId) === String(matchNodeId)) {
            return { clip: cl, clipIndex: i };
        }
        var dist = Math.abs(cs - targetSec);
        if (dist <= tol) {
            if (!(excludeIds && cl.nodeId && excludeIds[String(cl.nodeId)])) {
                if (dist < bestDist) {
                    bestDist = dist;
                    bestMatch = { clip: cl, clipIndex: i };
                    if (!matchNodeId && dist < 0.0001) return bestMatch;
                }
            }
        }
        if (ce < targetSec - tol) break;
    }
    return bestMatch;
}

/* Check if a Premiere Pro track is free around [startSec, endSec] in O(1) hinted / O(log C) single-fetch binary search */
function scIsTrackFreeAt(track, startSec, endSec, hintKey) {
    $._scLastFreeInsertIdx = -1;
    try {
        if (track.isLocked && track.isLocked()) {
            return false;
        }
    } catch (e) {}

    if (!track || !track.clips) {
        $._scLastFreeInsertIdx = 0;
        return true;
    }
    var clips = track.clips;
    var numClips = clips.numItems;
    if (numClips <= 0) {
        $._scLastFreeInsertIdx = 0;
        if (hintKey) {
            if (!$._scTrackClipHint) $._scTrackClipHint = {};
            $._scTrackClipHint[hintKey] = 0;
        }
        return true;
    }

    // Fast 1-2 call hint probe around previous playhead clip index (each clips[i] copies the full C++ track vector in Premiere)
    if (hintKey && $._scTrackClipHint && $._scTrackClipHint[hintKey] !== undefined) {
        var h = $._scTrackClipHint[hintKey];
        if (h >= 0 && h < numClips) {
            var hc = clips[h];
            if (hc && hc.start) {
                var hs = Number(hc.start.seconds);
                var he = hc.end ? Number(hc.end.seconds) : hs;
                if (hs < endSec - 0.002 && he > startSec + 0.002) {
                    return false;
                }
                if (he <= startSec + 0.002) {
                    if (h + 1 >= numClips) {
                        $._scLastFreeInsertIdx = numClips;
                        return true;
                    }
                    var hcNext = clips[h + 1];
                    if (hcNext && hcNext.start) {
                        var ns = Number(hcNext.start.seconds);
                        if (ns >= endSec - 0.002) {
                            $._scLastFreeInsertIdx = h + 1;
                            return true;
                        }
                        var ne = hcNext.end ? Number(hcNext.end.seconds) : ns;
                        if (ne > startSec + 0.002) {
                            $._scTrackClipHint[hintKey] = h + 1;
                            return false;
                        }
                    }
                } else if (hs >= endSec - 0.002) {
                    if (h === 0) {
                        $._scLastFreeInsertIdx = 0;
                        return true;
                    }
                    var hcPrev = clips[h - 1];
                    if (hcPrev && hcPrev.start) {
                        var pe = hcPrev.end ? Number(hcPrev.end.seconds) : Number(hcPrev.start.seconds);
                        if (pe <= startSec + 0.002) {
                            $._scTrackClipHint[hintKey] = h - 1;
                            $._scLastFreeInsertIdx = h;
                            return true;
                        }
                        if (Number(hcPrev.start.seconds) < endSec - 0.002) {
                            $._scTrackClipHint[hintKey] = h - 1;
                            return false;
                        }
                    }
                }
            }
        }
    }

    var found = scFindLastClipStartingBeforeWithClip(clips, endSec - 0.002);
    if (hintKey) {
        if (!$._scTrackClipHint) $._scTrackClipHint = {};
        $._scTrackClipHint[hintKey] = (found.index >= 0) ? found.index : 0;
    }
    if (found.index < 0) {
        $._scLastFreeInsertIdx = 0;
        return true;
    }
    var clip = found.clip;
    if (clip && clip.end && clip.end.seconds > (startSec + 0.002)) {
        return false;
    }
    $._scLastFreeInsertIdx = found.index + 1;
    return true;
}

/* Find first free video/audio tracks in [startSec, endSec], adding tracks if needed */
function scFindOrAddTracks(seq, startSec, endSec, needVideo, needAudio) {
    var vTracks = seq.videoTracks;
    var aTracks = seq.audioTracks;
    var numV = vTracks ? vTracks.numTracks : 0;
    var numA = aTracks ? aTracks.numTracks : 0;
    var chosenV = needVideo ? -1 : 0;
    var chosenA = needAudio ? -1 : 0;
    var videoInsertIdx = -1;
    var audioInsertIdx = -1;
    var seqKey = String(seq.sequenceID || seq.id || "s");
    var i;
    if (needVideo) {
        for (i = 0; i < numV; i++) {
            if (scIsTrackFreeAt(vTracks[i], startSec, endSec, seqKey + ":v" + i)) {
                chosenV = i;
                videoInsertIdx = $._scLastFreeInsertIdx;
                break;
            }
        }
    }
    if (needAudio) {
        for (i = 0; i < numA; i++) {
            if (scIsTrackFreeAt(aTracks[i], startSec, endSec, seqKey + ":a" + i)) {
                chosenA = i;
                audioInsertIdx = $._scLastFreeInsertIdx;
                break;
            }
        }
    }
    var addV = (needVideo && chosenV === -1) ? 1 : 0;
    var addA = (needAudio && chosenA === -1) ? 1 : 0;
    var failed = false;
    if (addV > 0 || addA > 0) {
        scAddSequenceTracks(seq, addV, addA);
        if (addV > 0) {
            if (seq.videoTracks.numTracks > numV) { chosenV = numV; videoInsertIdx = 0; }
            else failed = true;
        }
        if (addA > 0) {
            if (seq.audioTracks.numTracks > numA) { chosenA = numA; audioInsertIdx = 0; }
            else failed = true;
        }
    }
    return { videoTrack: chosenV, audioTrack: chosenA, videoInsertIdx: videoInsertIdx, audioInsertIdx: audioInsertIdx, failed: failed };
}

/* Ensure MOGRT clip scale is 100% */
function scEnsureCorrectMogrtScale(clip) {
    try {
        if (!clip || typeof clip.isMGT !== "function" || !clip.isMGT()) return;
        for (var i = 0; i < clip.components.numItems; i++) {
            var comp = clip.components[i];
            if (comp && comp.matchName === "AE.ADBE Motion" && comp.properties && comp.properties[1]) {
                if (comp.properties[1].getValue() != 100) {
                    comp.properties[1].setValue(100);
                }
                break;
            }
        }
    } catch (e) {}
}

/* Snapshot existing sequence IDs in the project */
function scSnapshotSequences(proj) {
    var map = {};
    if (!proj || !proj.sequences) return map;
    for (var i = 0; i < proj.sequences.numSequences; i++) {
        var s = proj.sequences[i];
        if (s && s.sequenceID) {
            map[s.sequenceID] = s;
        }
    }
    return map;
}

/* Find newly imported sequence after importFiles (resolves outer wrapper in nested-sequence projects) */
function scFindImportedSequence(proj, beforeMap) {
    if (!proj || !proj.sequences) return null;
    var newSeqs = [];
    for (var i = 0; i < proj.sequences.numSequences; i++) {
        var s = proj.sequences[i];
        if (!s || beforeMap[s.sequenceID]) continue;
        if (s.name === "Import Sequence") return s;
        newSeqs.push(s);
    }
    if (newSeqs.length === 0) return null;
    if (newSeqs.length === 1) return newSeqs[0];

    var nodeIdToSeqId = {};
    var treePathToSeqId = {};
    for (var ni = 0; ni < newSeqs.length; ni++) {
        var ns = newSeqs[ni];
        var seqId = String(ns.sequenceID || "");
        if (!seqId || !ns.projectItem) continue;
        if (ns.projectItem.nodeId !== undefined && ns.projectItem.nodeId !== null) {
            nodeIdToSeqId[String(ns.projectItem.nodeId)] = seqId;
        }
        if (ns.projectItem.treePath) {
            treePathToSeqId[String(ns.projectItem.treePath)] = seqId;
        }
    }

    var referencedAsChild = {};
    function markTrackChildren(tracks, parentId) {
        if (!tracks) return;
        for (var t = 0; t < tracks.numTracks; t++) {
            var tr = tracks[t];
            if (!tr || !tr.clips) continue;
            for (var c = 0; c < tr.clips.numItems; c++) {
                var cl = tr.clips[c];
                if (!cl || !cl.projectItem) continue;
                var childId = "";
                if (cl.projectItem.nodeId !== undefined && cl.projectItem.nodeId !== null) {
                    childId = nodeIdToSeqId[String(cl.projectItem.nodeId)] || "";
                }
                if (!childId && cl.projectItem.treePath) {
                    childId = treePathToSeqId[String(cl.projectItem.treePath)] || "";
                }
                if (childId && childId !== parentId) {
                    referencedAsChild[childId] = true;
                }
            }
        }
    }

    for (var pi = 0; pi < newSeqs.length; pi++) {
        var parentSeq = newSeqs[pi];
        var pId = String(parentSeq.sequenceID || "");
        markTrackChildren(parentSeq.videoTracks, pId);
        markTrackChildren(parentSeq.audioTracks, pId);
    }

    for (var ri = 0; ri < newSeqs.length; ri++) {
        var cand = newSeqs[ri];
        if (!referencedAsChild[String(cand.sequenceID || "")]) {
            return cand;
        }
    }
    return newSeqs[0];
}

/* Initialize or retrieve bundled timeline & MOGRT inspector bridge (isolated $.sc_plugin namespace) */
var SC_EXTENSION_ROOT = (function () {
    try {
        var f = new File($.fileName);
        if (f && f.exists && /hostscript\.jsx$/i.test(String(f.name || "")) && f.parent && f.parent.parent) {
            return f.parent.parent.fsName;
        }
    } catch (e) {}
    var commonFolder = new Folder(Folder.commonFiles.fsName + "/Adobe/CEP/extensions/com.studio.StudioComposer");
    if (commonFolder.exists) return commonFolder.fsName;
    return Folder.userData.fsName + "/Adobe/CEP/extensions/com.studio.StudioComposer";
})();

function scEnsurePlugin() {
    try {
        if (typeof $.sc_plugin === "undefined" || $.sc_plugin === null) {
            var bundledJsx = new File(SC_EXTENSION_ROOT + "/jsx/sc-browser-ppro.jsx");
            if (bundledJsx.exists) {
                $.evalFile(bundledJsx);
            }
        }
        if (typeof $.sc_plugin !== "undefined" && $.sc_plugin !== null) {
            if (!$.sc_plugin.initialized) {
                $.sc_plugin.initialize(SC_EXTENSION_ROOT);
            }
            return $.sc_plugin;
        }
    } catch (e) {}
    return null;
}

if (!$._scGraphicParamsCache) $._scGraphicParamsCache = {};

function scNormAegPath(p) {
    return String(p || "").replace(/\\/g, "/").toLowerCase();
}

function scCollectUncachedSelectedAegPaths() {
    var out = [];
    try {
        if (!app.project || !app.project.activeSequence) return out;
        var sel = app.project.activeSequence.getSelection();
        if (!sel || sel.length === 0) return out;
        var seen = {};
        for (var i = 0; i < sel.length; i++) {
            var c = sel[i];
            if (!c || !c.projectItem) continue;
            var mp = "";
            try { mp = String(c.projectItem.getMediaPath() || ""); } catch (eMp) { mp = ""; }
            if (!mp || !/\.aegraphic$/i.test(mp)) continue;
            var key = scNormAegPath(mp);
            if (!$._scGraphicParamsCache[key] && !seen[key]) {
                seen[key] = true;
                out.push(mp);
            }
        }
    } catch (e) {}
    return out;
}

function scEditorGetSelectedAegPaths() {
    if (scIsAfterEffectsHost()) return "[]";
    return JSON.stringify(scCollectUncachedSelectedAegPaths());
}

function scEditorPutGraphicParams(filePath, paramsJson) {
    if (scIsAfterEffectsHost()) return '{"ok":true}';
    try {
        var raw = String(filePath || "");
        var key = scNormAegPath(raw);
        var parsed = JSON.parse(String(paramsJson || "{}"));
        $._scGraphicParamsCache[key] = parsed;
        if (typeof $.sc_plugin !== "undefined" && $.sc_plugin && $.sc_plugin.raw && $.sc_plugin.raw.graphicParams) {
            var gc = $.sc_plugin.raw.graphicParams.graphicParamsCache;
            if (gc) {
                try { delete gc[raw]; } catch (e1) {}
                try { delete gc[key]; } catch (e2) {}
            }
        }
        return '{"ok":true}';
    } catch (e) {
        return scJsonResponse(false, "PutGraphicParams error: " + ((e && e.message) ? e.message : e.toString()));
    }
}

function scGetActiveSequenceSize() {
    try {
        if (scIsAfterEffectsHost()) {
            var aeComp = app.project.activeItem;
            if (!aeComp || !(aeComp instanceof CompItem)) {
                return scJsonResponse(false, "Please open a composition first.");
            }
            return JSON.stringify({
                ok: true,
                width: Number(aeComp.width) || 1920,
                height: Number(aeComp.height) || 1080,
                fps: Number(aeComp.frameRate) || 30,
                seqName: String(aeComp.name || "")
            });
        }
        var seq = (app && app.project) ? app.project.activeSequence : null;
        if (!seq) return scJsonResponse(false, "Please open a sequence first.");
        var tb = Number(seq.timebase);
        var fpsNum = (tb > 0 && isFinite(tb)) ? (Math.round((254016000000 / tb) * 10000) / 10000) : 30;
        return JSON.stringify({
            ok: true,
            width: Number(seq.frameSizeHorizontal) || 1920,
            height: Number(seq.frameSizeVertical) || 1080,
            fps: fpsNum,
            seqName: String(seq.name || "")
        });
    } catch (e) {
        return scJsonResponse(false, "Sequence size error: " + ((e && e.message) ? e.message : e.toString()));
    }
}

/* Only invoke track.setTargeted when the targeting state actually changes (avoids 30x+ UI-flush overhead on dense timelines) */
function scSetTrackTargetedIfChanged(track, want, currentKnown) {
    if (!track || typeof track.setTargeted !== "function") return;
    var cur = (currentKnown !== undefined && currentKnown !== null) ? Boolean(currentKnown) : null;
    if (cur === null && typeof track.isTargeted === "function") {
        try { cur = Boolean(track.isTargeted()); } catch (eGt) {}
    }
    if (cur === Boolean(want)) return;
    try { track.setTargeted(Boolean(want), false); } catch (eSt) {}
}

/* Apply linear volume ratio (0..1) to a Premiere Pro audio TrackItem via native Volume -> Level */
function scApplyClipVolume(clip, volumeRatio) {
    try {
        if (!clip || !clip.components) return false;
        var ratio = Number(volumeRatio);
        if (isNaN(ratio) || ratio < 0) ratio = 0;
        if (ratio > 1) ratio = 1;
        if (Math.abs(ratio - 1.0) <= 0.001) return true; // 100% = default 0 dB

        var levelProp = null;
        // Fast path: audio TrackItem components[0] is Volume (AE.ADBE Volume / Internal Volume Mono/Stereo) and properties[1] is Level
        var c0 = clip.components.numItems > 0 ? clip.components[0] : null;
        if (c0 && c0.properties && c0.properties.numItems > 1) {
            var m0 = String(c0.matchName || "");
            var d0 = String(c0.displayName || "");
            if (m0.indexOf("Volume") !== -1 || d0 === "Volume") {
                var p1 = c0.properties[1];
                if (p1 && (p1.displayName === "Level" || p1.displayName !== "")) {
                    levelProp = p1;
                }
            }
        }
        if (!levelProp) {
            for (var i = 0; i < clip.components.numItems; i++) {
                var comp = clip.components[i];
                if (!comp) continue;
                var mName = String(comp.matchName || "");
                var dName = String(comp.displayName || "");
                if (mName.indexOf("Volume") !== -1 || dName === "Volume") {
                    for (var p = 0; p < comp.properties.numItems; p++) {
                        var pr = comp.properties[p];
                        if (pr && (pr.displayName === "Level" || p === 1)) {
                            levelProp = pr;
                            if (pr.displayName === "Level") break;
                        }
                    }
                    if (levelProp) break;
                }
            }
        }
        if (levelProp) {
            try {
                if (typeof levelProp.isTimeVarying === "function" && levelProp.isTimeVarying()) {
                    levelProp.setTimeVarying(false);
                }
            } catch (eTv) {}
            var baseUnity = 0.17782794100389228; // 10^(-15/20) = 0 dB in Premiere Pro
            try {
                var cur = Number(levelProp.getValue());
                if (!isNaN(cur) && cur > 0.01 && cur < 0.99) {
                    baseUnity = cur;
                }
            } catch (eCur) {}
            var targetVal = Math.max(0, Math.min(1, baseUnity * ratio));
            levelProp.setValue(targetVal, true);
            return true;
        }
    } catch (e) {}
    return false;
}

var scPendingDragAudioSnap = null;
var scPendingDropProxySnap = null;

function scBeginDragVolumeWatch() {
    try {
        var seq = app.project && app.project.activeSequence;
        if (!seq || !seq.audioTracks) {
            scPendingDragAudioSnap = null;
            return scJsonResponse(true, "OK");
        }
        // Snapshot only per-track clip counts (O(T)) and currently selected clip IDs (O(1))
        var counts = [];
        var totalAudioClips = 0;
        for (var t = 0; t < seq.audioTracks.numTracks; t++) {
            var tr = seq.audioTracks[t];
            var cnt = (tr && tr.clips) ? tr.clips.numItems : 0;
            counts.push(cnt);
            totalAudioClips += cnt;
        }
        var preSelected = {};
        try {
            var curSel = seq.getSelection();
            if (curSel) {
                for (var s = 0; s < curSel.length; s++) {
                    if (curSel[s] && curSel[s].nodeId) preSelected[String(curSel[s].nodeId)] = true;
                }
            }
        } catch (eSel) {}
        scPendingDragAudioSnap = { counts: counts, totalAudioClips: totalAudioClips, preSelected: preSelected, handled: {} };
        return scJsonResponse(true, "OK");
    } catch (e) {
        scPendingDragAudioSnap = null;
        return scJsonResponse(false, e.toString());
    }
}

function scApplyDragAdjustToClip(tr, targetCl, vol, mOff, handledMap) {
    if (!targetCl) return false;
    if (targetCl.nodeId) handledMap[String(targetCl.nodeId)] = true;
    var didAct = false;
    if (mOff > 0.001) {
        try {
            var curStart = targetCl.start ? Number(targetCl.start.seconds) : 0;
            var shiftSec = Math.min(mOff, curStart);
            if (shiftSec > 0.001) {
                var movedOk = false;
                if (typeof targetCl.move === "function") {
                    try {
                        var dTime = new Time();
                        dTime.seconds = -shiftSec;
                        targetCl.move(dTime);
                        var afterStart = targetCl.start ? Number(targetCl.start.seconds) : curStart;
                        if (afterStart <= curStart - shiftSec * 0.5) {
                            movedOk = true;
                            didAct = true;
                        }
                    } catch (eMv) {}
                }
                if (!movedOk && tr && targetCl.projectItem && typeof tr.overwriteClip === "function") {
                    var pi = targetCl.projectItem;
                    var destSec = Math.max(0, curStart - shiftSec);
                    var newStart = new Time();
                    newStart.seconds = destSec;
                    targetCl.remove(false, false);
                    tr.overwriteClip(pi, newStart.ticks);
                    var movedHit = scFindClipOnTrackAtTime(tr, destSec, 0.05, handledMap, null);
                    if (movedHit && movedHit.clip) {
                        if (movedHit.clip.nodeId) handledMap[String(movedHit.clip.nodeId)] = true;
                        targetCl = movedHit.clip;
                        didAct = true;
                    }
                }
            }
        } catch (eSh) {}
    }
    if (vol < 0.999) {
        if (scApplyClipVolume(targetCl, vol)) {
            didAct = true;
        }
    }
    return didAct;
}

function scApplyVolumeToNewDragClips(volumeRatio, markerOffsetSec, expectedPathsArg, clearAfter) {
    try {
        var seq = app.project && app.project.activeSequence;
        if (!seq || !scPendingDragAudioSnap) {
            return scJsonResponse(false, "No pending drag snapshot", '"applied":0');
        }
        var snap = scPendingDragAudioSnap;
        var vol = (volumeRatio !== undefined && volumeRatio !== null && !isNaN(Number(volumeRatio))) ? Number(volumeRatio) : 1.0;
        var mOff = (markerOffsetSec !== undefined && markerOffsetSec !== null && !isNaN(Number(markerOffsetSec))) ? Number(markerOffsetSec) : 0;

        // Parse expected dragged path(s): accepts JSON array string or a single path string
        var expNormSet = {};
        var expCount = 0;
        if (expectedPathsArg) {
            var rawArg = String(expectedPathsArg);
            var parsedList = null;
            if (rawArg.charAt(0) === "[") {
                try { parsedList = JSON.parse(rawArg); } catch (eJson) { parsedList = null; }
            }
            if (parsedList && parsedList.length > 0) {
                for (var pIdx = 0; pIdx < parsedList.length; pIdx++) {
                    var np = scNormalizePath(parsedList[pIdx]);
                    if (np && !expNormSet[np]) {
                        expNormSet[np] = true;
                        expCount++;
                    }
                }
            } else {
                var singleNorm = scNormalizePath(rawArg);
                if (singleNorm) {
                    expNormSet[singleNorm] = true;
                    expCount = 1;
                }
            }
        }

        function getClipNormPath(cl) {
            try {
                if (cl && cl.projectItem && typeof cl.projectItem.getMediaPath === "function") {
                    var mp = cl.projectItem.getMediaPath();
                    if (mp) return scNormalizePath(mp);
                }
            } catch (eMp) {}
            return "";
        }

        function matchesExpected(cl) {
            if (expCount === 0) return true;
            var np = getClipNormPath(cl);
            return Boolean(np && expNormSet[np]);
        }

        // O(T) check whether any audio track gained clips since dragstart
        var curTotal = 0;
        var grownTracks = [];
        if (seq.audioTracks) {
            for (var gt = 0; gt < seq.audioTracks.numTracks; gt++) {
                var gTr = seq.audioTracks[gt];
                var gCnt = (gTr && gTr.clips) ? gTr.clips.numItems : 0;
                curTotal += gCnt;
                var prevC = (gt < snap.counts.length) ? snap.counts[gt] : 0;
                if (gCnt > prevC) grownTracks.push(gt);
            }
        }
        var audioCountGrew = (grownTracks.length > 0 || curTotal > (snap.totalAudioClips || 0));
        var applied = 0;

        // Fast path 1: Premiere selects freshly dropped clip(s) (O(S)); requires count growth so cancelled drags cannot mutate clicked existing clips
        if (audioCountGrew) {
            var sel = null;
            try { sel = seq.getSelection(); } catch (eSel) {}
            if (sel && sel.length > 0 && sel.length <= 64) {
                for (var s = 0; s < sel.length; s++) {
                    var scl = sel[s];
                    if (!scl || scl.mediaType !== "Audio") continue;
                    var snid = scl.nodeId ? String(scl.nodeId) : "";
                    if (snid && (snap.handled[snid] || (snap.preSelected && snap.preSelected[snid]))) continue;
                    if (!matchesExpected(scl)) continue;
                    var trIdx = scFindClipTrackIndex(seq.audioTracks, scl);
                    var trObj = (trIdx >= 0) ? seq.audioTracks[trIdx] : null;
                    if (scApplyDragAdjustToClip(trObj, scl, vol, mOff, snap.handled)) applied++;
                }
            }
        }

        // Fast path 2: on tracks whose clip count grew, mutate ONLY when an expected path has a unique unhandled match on that track
        if (applied === 0 && expCount > 0 && grownTracks.length > 0 && seq.audioTracks) {
            for (var gi = 0; gi < grownTracks.length; gi++) {
                var t = grownTracks[gi];
                var tr = seq.audioTracks[t];
                if (!tr || !tr.clips) continue;
                var matchesByPath = {};
                for (var c = tr.clips.numItems - 1; c >= 0; c--) {
                    var cand = tr.clips[c];
                    if (!cand) continue;
                    var cnid = cand.nodeId ? String(cand.nodeId) : "";
                    if (cnid && (snap.handled[cnid] || (snap.preSelected && snap.preSelected[cnid]))) continue;
                    var cNorm = getClipNormPath(cand);
                    if (!cNorm || !expNormSet[cNorm]) continue;
                    if (!matchesByPath[cNorm]) matchesByPath[cNorm] = [];
                    matchesByPath[cNorm].push(cand);
                }
                for (var pKey in matchesByPath) {
                    if (!matchesByPath.hasOwnProperty(pKey)) continue;
                    // Act only when unique on that track so an existing copy of the same sound is never corrupted
                    if (matchesByPath[pKey].length === 1) {
                        if (scApplyDragAdjustToClip(tr, matchesByPath[pKey][0], vol, mOff, snap.handled)) applied++;
                    }
                }
                snap.counts[t] = tr.clips.numItems;
            }
        }

        if (applied > 0 || clearAfter) {
            scPendingDragAudioSnap = null;
        }
        return scJsonResponse(applied > 0, applied > 0 ? ("Applied drag adjustments to " + applied + " clip(s)") : "No new clips yet", '"applied":' + applied);
    } catch (e) {
        if (clearAfter) scPendingDragAudioSnap = null;
        return scJsonResponse(false, e.toString(), '"applied":0');
    }
}

function scBeginTimelineDropProxyWatch() {
    try {
        var seq = app.project && app.project.activeSequence;
        if (!seq) {
            scPendingDropProxySnap = null;
            return scJsonResponse(false, "No active sequence");
        }
        // Snapshot only per-track clip counts (O(T)) instead of reading every clip nodeId across the timeline
        var vCounts = [];
        var aCounts = [];
        for (var vt = 0; vt < seq.videoTracks.numTracks; vt++) {
            vCounts.push((seq.videoTracks[vt] && seq.videoTracks[vt].clips) ? seq.videoTracks[vt].clips.numItems : 0);
        }
        for (var at = 0; at < seq.audioTracks.numTracks; at++) {
            aCounts.push((seq.audioTracks[at] && seq.audioTracks[at].clips) ? seq.audioTracks[at].clips.numItems : 0);
        }
        scPendingDropProxySnap = { vCounts: vCounts, aCounts: aCounts };
        return scJsonResponse(true, "OK");
    } catch (e) {
        scPendingDropProxySnap = null;
        return scJsonResponse(false, e.toString());
    }
}

function scConsumeTimelineDropProxy(proxyBaseName, allowFullScan, proxyPath) {
    try {
        var proj = app.project;
        var seq = proj && proj.activeSequence;
        if (!seq || !scPendingDropProxySnap || !proxyBaseName) {
            return JSON.stringify({ ok: true, found: false });
        }
        var needle = String(proxyBaseName).toLowerCase();
        var snap = scPendingDropProxySnap;

        function consumeClip(cl, tIdx, mediaType) {
            var dropStartSec = cl.start ? Number(cl.start.seconds) : 0;
            var dropStartTicks = cl.start ? String(cl.start.ticks) : "0";
            var proxyPi = cl.projectItem;
            try { cl.remove(false, false); } catch (eRm) {}
            if (proxyPi) {
                try {
                    var trashBin = proj.rootItem.createBin("__sc_proxy_trash");
                    if (trashBin) {
                        try { proxyPi.moveBin(trashBin); } catch (eMv) {}
                        try { trashBin.deleteBin(); } catch (eDb) {}
                    }
                } catch (eTr) {}
            }
            scPendingDropProxySnap = null;
            return {
                ok: true,
                found: true,
                dropStartSec: dropStartSec,
                dropStartTicks: dropStartTicks,
                dropTrackIndex: tIdx,
                dropMediaType: mediaType
            };
        }

        function isMatchingProxyClip(cl, checkMediaPath) {
            if (!cl) return false;
            var nm = String(cl.name || "").toLowerCase();
            if (nm.indexOf(needle) !== -1) return true;
            if (!checkMediaPath) return false;
            try {
                if (cl.projectItem && typeof cl.projectItem.getMediaPath === "function") {
                    var mp = String(cl.projectItem.getMediaPath() || "").toLowerCase();
                    if (mp.indexOf(needle) !== -1) return true;
                }
            } catch (eMp) {}
            return false;
        }

        // Fast path 1: Premiere auto-selects the dropped proxy clip (O(1))
        var sel = null;
        try { sel = seq.getSelection(); } catch (eSel) {}
        if (sel && sel.length > 0 && sel.length <= 4) {
            for (var s = 0; s < sel.length; s++) {
                var scl = sel[s];
                if (!isMatchingProxyClip(scl, true)) continue;
                var mType = (scl.mediaType === "Audio") ? "Audio" : "Video";
                var trArr = (mType === "Audio") ? seq.audioTracks : seq.videoTracks;
                var foundIdx = scFindClipTrackIndex(trArr, scl);
                return JSON.stringify(consumeClip(scl, foundIdx >= 0 ? foundIdx : 0, mType));
            }
        }

        // Fast path 2: scan tracks whose clip count grew; only scan unchanged tracks by clip.name on final overwrite check
        function matchTracks(tracks, prevCounts, mediaType, onlyChanged) {
            for (var t = 0; t < tracks.numTracks; t++) {
                var tr = tracks[t];
                if (!tr || !tr.clips) continue;
                var prevC = (prevCounts && t < prevCounts.length) ? prevCounts[t] : 0;
                if (onlyChanged && tr.clips.numItems <= prevC) continue;
                for (var c = tr.clips.numItems - 1; c >= 0; c--) {
                    var cl = tr.clips[c];
                    if (isMatchingProxyClip(cl, onlyChanged)) {
                        return consumeClip(cl, t, mediaType);
                    }
                }
            }
            return null;
        }
        var found = matchTracks(seq.videoTracks, snap.vCounts, "Video", true)
            || matchTracks(seq.audioTracks, snap.aCounts, "Audio", true);
        if (!found && allowFullScan) {
            var skipFullScan = false;
            if (proxyPath && proj.rootItem && typeof proj.rootItem.findItemsMatchingMediaPath === "function") {
                try {
                    var proxyProjHits = proj.rootItem.findItemsMatchingMediaPath(String(proxyPath), 1);
                    if (!proxyProjHits || proxyProjHits.length === 0) skipFullScan = true;
                } catch (eProxyHit) {}
            }
            if (!skipFullScan) {
                found = matchTracks(seq.videoTracks, snap.vCounts, "Video", false)
                    || matchTracks(seq.audioTracks, snap.aCounts, "Audio", false);
            }
            scPendingDropProxySnap = null;
        }
        if (found) return JSON.stringify(found);
        return JSON.stringify({ ok: true, found: false });
    } catch (e) {
        return scJsonResponse(false, "Drop proxy consume error: " + e.toString());
    }
}

/* Place an Asset Pack item (MOGRT 401, Sequence 402, Sound 101, Footage 102/103/104, Font 403) */
function scMogrtTimeToSeqTime(seq, H, timeVal) {
    var seqFps = H.fpsUtils.FrameRate.fromTimebase(seq.timebase);
    var frames = H.fpsUtils.getFrameCount(timeVal.seconds, H.fpsUtils.mogrtFrameRate, seqFps);
    return H.timeUtils.timeFromFrames(frames, H.pproUtils.getSequenceFrameRate(seq));
}

function scPlaceStandaloneMogrt(mogrtPath, metaJson, withAudioFlag, isFontFlag) {
    try {
        if (!app || !app.project || !app.project.activeSequence) {
            return scJsonResponse(false, "Please open a sequence first.");
        }
        var sc = scEnsurePlugin();
        var H = sc && sc.raw && sc.raw.helpers;
        if (!H) return scJsonResponse(false, "Standalone timeline helpers unavailable.");

        var seq = app.project.activeSequence;
        var meta = metaJson ? JSON.parse(String(metaJson)) : {};
        var mi = meta.mogrtInfo || {};
        var dur = Number(mi.duration) || 5.0;
        var addFoot = meta.additionalFootage || [];
        var withAud = (withAudioFlag === undefined) ? true : Boolean(withAudioFlag);
        var volRatio = (meta.volumeRatio !== undefined && meta.volumeRatio !== null && !isNaN(Number(meta.volumeRatio)))
            ? Math.max(0, Math.min(1, Number(meta.volumeRatio)))
            : 1.0;
        var needVol = (volRatio < 0.999) && withAud && !Boolean(isFontFlag);

        var hasDropStart = typeof meta.targetInsertSec === "number" && isFinite(meta.targetInsertSec);
        var playPos = hasDropStart
            ? H.timeUtils.createTimeValue(Math.max(0, meta.targetInsertSec))
            : seq.getPlayerPosition();
        var cutTimeVal = (meta.transitionInfo && meta.transitionInfo.cutTime)
            ? scMogrtTimeToSeqTime(seq, H, H.timeUtils.timeFromFraction(meta.transitionInfo.cutTime))
            : null;
        var insertTime = playPos;
        // A drop specifies the leading edge. Only playhead placement aligns the cut.
        if (!hasDropStart && cutTimeVal != null) {
            insertTime = (playPos.seconds >= cutTimeVal.seconds)
                ? H.timeUtils.subtractTimeValues(playPos, cutTimeVal)
                : H.timeUtils.createTimeValue(0);
        }

        var maxAfTrack = 0;
        for (var ai = 0; ai < addFoot.length; ai++) {
            if (addFoot[ai].track > maxAfTrack) maxAfTrack = addFoot[ai].track;
        }
        var needAudioTracks = (mi.hasAudio ? 1 : 0) + maxAfTrack;
        var freeTracks = H.trackUtils.getFreeTracks(seq, insertTime.seconds, dur, 1, needAudioTracks, !withAud);
        var vIdx = freeTracks[0];
        var aIdx = freeTracks[1];
        var safeVIdx = vIdx >= 0 ? vIdx : 0;
        if (typeof meta.targetVideoTrack === "number" &&
                scAreTrackRangeFree(seq.videoTracks, meta.targetVideoTrack, 1, insertTime.seconds, dur)) {
            safeVIdx = meta.targetVideoTrack;
        }
        var safeAIdx = aIdx >= 0 ? aIdx : 0;

        var insertedLocs = [];
        var prevSuppressMogrt = Boolean($._scSuppressHostEvents);
        $._scSuppressHostEvents = true;
        try {
            var needsQETrackOps = (!withAud && mi.hasAudio) || (cutTimeVal != null && cutTimeVal.seconds > 0);
            var runMogrtInsert = function () {
                var clip = null;
                if (withAud || !mi.hasAudio) {
                    clip = H.mogrtUtils.importMgtOrThrow(seq, String(mogrtPath), insertTime.ticks, safeVIdx, safeAIdx);
                } else {
                    var addedTmp = H.trackUtils.addSequenceTracks(seq, { audioTracks: 1 });
                    var tmpAudTrack = addedTmp[1];
                    try {
                        clip = H.mogrtUtils.importMgtOrThrow(seq, String(mogrtPath), insertTime.ticks, safeVIdx, tmpAudTrack);
                    } finally {
                        var qePos = H.trackPosUtils.getQETrackPosition(seq, H.clipLocUtils.ClipType.Audio, tmpAudTrack);
                        H.pproUtils.getQESequence(seq).removeAudioTrack(qePos);
                    }
                }
                if (mi.meta) {
                    H.mogrtUtils.fixClipOutPoint(clip, mi.meta);
                    H.mogrtUtils.setMogrtBlendingMode(clip, mi.meta);
                }
                H.mogrtUtils.ensureCorrectMogrtScale(clip);

                var fastVHit = scFindClipOnTrackAtTime(seq.videoTracks[safeVIdx], insertTime.seconds, 0.05, null, clip ? clip.nodeId : null);
                var firstLoc = fastVHit
                    ? { trackIndex: safeVIdx, clipIndex: fastVHit.clipIndex, type: H.clipLocUtils.ClipType.Video }
                    : H.clipLocUtils.getClipLocation(clip, seq);
                insertedLocs = [firstLoc];
                if (cutTimeVal != null && cutTimeVal.seconds > 0) {
                    var splitAt = H.timeUtils.addTimeValues(insertTime, cutTimeVal);
                    H.trackUtils.razorSequenceTrack(seq, H.clipLocUtils.ClipType.Video, safeVIdx, splitAt);
                    insertedLocs = [
                        firstLoc,
                        { trackIndex: firstLoc.trackIndex, clipIndex: firstLoc.clipIndex + 1, type: firstLoc.type }
                    ];
                }

                if (needVol && withAud && mi.hasAudio && seq.audioTracks[safeAIdx]) {
                    var mgtAudHit = scFindClipOnTrackAtTime(seq.audioTracks[safeAIdx], insertTime.seconds, 0.05, null, null);
                    if (mgtAudHit && mgtAudHit.clip) scApplyClipVolume(mgtAudHit.clip, volRatio);
                }

                if (withAud && addFoot.length > 0 && meta.mediaDir) {
                    var scBin = scFindOrCreatePProBin(app.project.rootItem, "Studio Composer");
                    var packsBin = scFindOrCreatePProBin(scBin, "Packs");
                    var assetsBin = scFindOrCreatePProBin(packsBin, "Assets");
                    for (var fi = 0; fi < addFoot.length; fi++) {
                        var af = addFoot[fi];
                        var wavPath = new File(String(meta.mediaDir).replace(/[\\\/]+$/, "") + "/" + af.file).fsName;
                        var wavNorm = scNormalizePath(wavPath);
                        var projItem = scLookupPProItemFast(wavPath, wavNorm, assetsBin);
                        if (!projItem) {
                            var prevAssetsCount = assetsBin.children.numItems;
                            app.project.importFiles([wavPath], true, assetsBin, false);
                            for (var ai2 = prevAssetsCount; ai2 < assetsBin.children.numItems; ai2++) {
                                var ach = assetsBin.children[ai2];
                                if (ach && ach.type !== 2) {
                                    try {
                                        if (scNormalizePath(ach.getMediaPath()) === wavNorm) {
                                            projItem = ach;
                                            break;
                                        }
                                    } catch (eAch) {}
                                }
                            }
                            if (!projItem) projItem = scLookupPProItemFast(wavPath, wavNorm, assetsBin);
                        }
                        if (projItem) {
                            var offsetVal = scMogrtTimeToSeqTime(seq, H, H.timeUtils.timeFromFraction(af.startTime));
                            var atTime = H.timeUtils.addTimeValues(insertTime, offsetVal);
                            var targetTrackIdx = (aIdx >= 0 ? aIdx : 0) + Math.max(0, (Number(af.track) || 1) - 1);
                            if (seq.audioTracks[targetTrackIdx] && typeof seq.audioTracks[targetTrackIdx].overwriteClip === "function") {
                                seq.audioTracks[targetTrackIdx].overwriteClip(projItem, atTime.ticks);
                            } else {
                                seq.overwriteClip(projItem, atTime, 0, targetTrackIdx);
                            }
                            var audHit = scFindClipOnTrackAtTime(seq.audioTracks[targetTrackIdx], atTime.seconds, 0.05, null, null);
                            if (audHit && audHit.clip) {
                                if (needVol) scApplyClipVolume(audHit.clip, volRatio);
                                insertedLocs.push({ trackIndex: targetTrackIdx, clipIndex: audHit.clipIndex, type: H.clipLocUtils.ClipType.Audio });
                            } else {
                                var audLoc = H.clipLocUtils.findClipLocationAtTime(seq, H.clipLocUtils.ClipType.Audio, targetTrackIdx, atTime);
                                if (audLoc) {
                                    if (needVol) {
                                        var aClFallback = H.clipLocUtils.getClip(seq, audLoc);
                                        if (aClFallback) scApplyClipVolume(aClFallback, volRatio);
                                    }
                                    insertedLocs.push(audLoc);
                                }
                            }
                        }
                    }
                }
                H.clipUtils.selectClips(seq, insertedLocs);
            };
            if (needsQETrackOps) {
                H.trackPosUtils.withQEVisibleTracks(seq, runMogrtInsert);
            } else {
                runMogrtInsert();
            }
        } finally {
            $._scSuppressHostEvents = prevSuppressMogrt;
        }

        scMakeTimelineCurrent();
        var aegPath = "";
        try {
            var selMainClip = H.clipLocUtils.getClip(seq, insertedLocs[0]);
            aegPath = H.mogrtUtils.getAeGraphicMediaPath(selMainClip) || "";
        } catch (eAeg) {}

        $._scLastDispatchedSig = "";
        return JSON.stringify({
            ok: true,
            needsGroup: insertedLocs.length > 1,
            aegPath: aegPath,
            sig: scEditorCheckSelectionSig()
        });
    } catch (e) {
        return scJsonResponse(false, "MOGRT import error: " + ((e && e.message) ? e.message : e.toString()));
    }
}

function scGetOrCreateSeqBinPath(proj, leafName, isTimelineElement) {
    var scBin = scFindOrCreatePProBin(proj.rootItem, "Studio Composer");
    var catBin = isTimelineElement
        ? scFindOrCreatePProBin(scBin, "Saved Elements")
        : scFindOrCreatePProBin(scFindOrCreatePProBin(scBin, "Packs"), "Sequences");
    var base = String(leafName || "Sequence");
    var seenBins = {};
    if (catBin && catBin.children) {
        for (var i = 0; i < catBin.children.numItems; i++) {
            var ch = catBin.children[i];
            if (ch && ch.type === ProjectItemType.BIN && ch.name) {
                seenBins[String(ch.name)] = true;
            }
        }
    }
    var cand = base;
    for (var n = 2; seenBins[cand]; n++) {
        cand = base + " (" + n + ")";
    }
    if (catBin && typeof catBin.createBin === "function") {
        try {
            var created = catBin.createBin(cand);
            if (created) return created;
        } catch (eCb) {}
    }
    return scFindOrCreatePProBin(catBin, cand);
}

function HFindBinDirect(parentBin, name) {
    if (!parentBin || !parentBin.children) return null;
    for (var i = 0; i < parentBin.children.numItems; i++) {
        var ch = parentBin.children[i];
        if (ch && ch.type === ProjectItemType.BIN && ch.name === name) return ch;
    }
    return null;
}

function scMergeBinContentsInto(srcBin, dstBin) {
    if (!srcBin || !dstBin) return;
    var items = [];
    for (var i = 0; i < srcBin.children.numItems; i++) {
        items.push(srcBin.children[i]);
    }
    for (var j = 0; j < items.length; j++) {
        var it = items[j];
        if (it.type === ProjectItemType.BIN) {
            var existing = HFindBinDirect(dstBin, it.name);
            if (existing) {
                scMergeBinContentsInto(it, existing);
            } else {
                it.moveBin(dstBin);
            }
        } else {
            it.moveBin(dstBin);
        }
    }
}

function scFindAdjRelLocs(impSeq, H) {
    var rels = [];
    var occTrackIdx = 0;
    for (var r = 0; r < impSeq.videoTracks.numTracks; r++) {
        var tr = impSeq.videoTracks[r];
        if (tr.clips.numItems > 0) {
            for (var o = 0; o < tr.clips.numItems; o++) {
                if (tr.clips[o].isAdjustmentLayer()) {
                    rels.push({ trackIndex: occTrackIdx, clipIndex: o, type: H.clipLocUtils.ClipType.Video });
                }
            }
            occTrackIdx++;
        }
    }
    return rels;
}

function scResolveRelClipLoc(vidLocs, rel) {
    var r = vidLocs[0].trackIndex;
    var n = vidLocs[0].clipIndex;
    var o = 0;
    var c = 0;
    for (var k = 0; k < vidLocs.length; k++) {
        var s = vidLocs[k];
        if (s.trackIndex > r) {
            o++;
            c = 0;
        } else if (s.clipIndex > n) {
            c++;
        }
        if (o === rel.trackIndex && c === rel.clipIndex) return s;
        r = s.trackIndex;
        n = s.clipIndex;
    }
    return null;
}

function scAreTrackRangeFree(tracks, startIdx, count, startSec, durSec) {
    if (!tracks || startIdx < 0 || count <= 0 || startIdx + count > tracks.numTracks) return false;
    var winStart = startSec + 0.001;
    var winEnd = startSec + durSec - 0.001;
    for (var i = 0; i < count; i++) {
        var tr = tracks[startIdx + i];
        if (!tr) return false;
        try { if (typeof tr.isLocked === "function" && tr.isLocked()) return false; } catch (eLk) {}
        if (!tr.clips || tr.clips.numItems <= 0) continue;
        var idx = scFindLastClipStartingBefore(tr.clips, winEnd);
        if (idx >= 0) {
            var cl = tr.clips[idx];
            if (cl && cl.end && cl.end.seconds > winStart) {
                return false;
            }
        }
    }
    return true;
}

function scSnapshotWindowClipIds(seq, winStartSec, winEndSec, minVideoTrack, minAudioTrack) {
    var out = { video: {}, audio: {} };
    if (!seq) return out;
    function scanTracks(tracks, bucket, startTrackIdx) {
        if (!tracks) return;
        var t0 = (startTrackIdx && startTrackIdx > 0) ? startTrackIdx : 0;
        for (var t = t0; t < tracks.numTracks; t++) {
            var tr = tracks[t];
            if (!tr || !tr.clips) continue;
            var clips = tr.clips;
            var n = clips.numItems;
            if (n <= 0) continue;
            // Self-contained O(log C) binary search: last clip with start.seconds <= winEndSec
            var lo = 0, hi = n - 1, ans = -1;
            while (lo <= hi) {
                var mid = (lo + hi) >> 1;
                var mCl = clips[mid];
                var mSt = (mCl && mCl.start && mCl.start.seconds !== undefined) ? Number(mCl.start.seconds) : 0;
                if (mSt <= winEndSec) { ans = mid; lo = mid + 1; }
                else { hi = mid - 1; }
            }
            for (var c = ans; c >= 0; c--) {
                var cl = clips[c];
                if (!cl || !cl.nodeId) continue;
                var enS = (cl.end && cl.end.seconds !== undefined) ? Number(cl.end.seconds) : 0;
                if (enS < winStartSec) break;
                bucket[String(cl.nodeId)] = true;
            }
        }
    }
    scanTracks(seq.videoTracks, out.video, minVideoTrack);
    scanTracks(seq.audioTracks, out.audio, minAudioTrack);
    return out;
}

function scDiffWindowClipLocations(seq, beforeIds, winStartSec, winEndSec, H, minVideoTrack, minAudioTrack) {
    var res = { all: [], video: [], audio: [] };
    if (!seq || !beforeIds) return res;
    function diffTracks(tracks, prevMap, clipType, outArr, startTrackIdx) {
        if (!tracks) return;
        var t0 = (startTrackIdx && startTrackIdx > 0) ? startTrackIdx : 0;
        for (var t = t0; t < tracks.numTracks; t++) {
            var tr = tracks[t];
            if (!tr || !tr.clips) continue;
            var clips = tr.clips;
            var n = clips.numItems;
            if (n <= 0) continue;
            var lo = 0, hi = n - 1, ans = -1;
            while (lo <= hi) {
                var mid = (lo + hi) >> 1;
                var mCl = clips[mid];
                var mSt = (mCl && mCl.start && mCl.start.seconds !== undefined) ? Number(mCl.start.seconds) : 0;
                if (mSt <= winEndSec) { ans = mid; lo = mid + 1; }
                else { hi = mid - 1; }
            }
            var trackHits = [];
            for (var c = ans; c >= 0; c--) {
                var cl = clips[c];
                if (!cl || !cl.nodeId) continue;
                var enS = (cl.end && cl.end.seconds !== undefined) ? Number(cl.end.seconds) : 0;
                if (enS < winStartSec) break;
                if (!prevMap[String(cl.nodeId)]) {
                    trackHits.push({ trackIndex: t, clipIndex: c, type: clipType });
                }
            }
            for (var k = trackHits.length - 1; k >= 0; k--) {
                outArr.push(trackHits[k]);
                res.all.push(trackHits[k]);
            }
        }
    }
    diffTracks(seq.videoTracks, beforeIds.video || {}, H.clipLocUtils.ClipType.Video, res.video, minVideoTrack);
    diffTracks(seq.audioTracks, beforeIds.audio || {}, H.clipLocUtils.ClipType.Audio, res.audio, minAudioTrack);
    return res;
}

function scSeqStandaloneStep1(prprojPath, metaJson, withAudioFlag) {
    try {
        if (!app || !app.project || !app.project.activeSequence) {
            return scJsonResponse(false, "Please open a sequence first.");
        }
        var sc = scEnsurePlugin();
        var H = sc && sc.raw && sc.raw.helpers;
        if (!H) return scJsonResponse(false, "Standalone sequence helpers unavailable.");

        var proj = app.project;
        var seq = proj.activeSequence;
        var meta = metaJson ? JSON.parse(String(metaJson)) : {};
        var sm = meta.sequenceMeta || {};
        var dur = Number(sm.duration) || 5.0;
        var vTracks = Number(sm.videoTracks) || 0;
        if (sm.videoTracks === undefined) vTracks = 1;
        var aTracks = Number(sm.audioTracks) || 0;
        var splitPoints = sm.splitPoints || [];
        var withAud = (withAudioFlag === undefined) ? true : Boolean(withAudioFlag);
        var volRatio = (meta.volumeRatio !== undefined && meta.volumeRatio !== null && !isNaN(Number(meta.volumeRatio)))
            ? Math.max(0, Math.min(1, Number(meta.volumeRatio)))
            : 1.0;

        var savedPlayhead = seq.getPlayerPosition();
        var hasTargetSec = (meta.targetInsertSec !== undefined && meta.targetInsertSec !== null && !isNaN(Number(meta.targetInsertSec)));
        var insertTime = hasTargetSec
            ? H.timeUtils.createTimeValue(Math.max(0, Number(meta.targetInsertSec)))
            : seq.getPlayerPosition();
        if ((!hasTargetSec || meta.isTimelineElement) && splitPoints.length > 0 && Number(splitPoints[0]) > 0) {
            var shiftedSec = Math.max(0, insertTime.seconds - Number(splitPoints[0]));
            insertTime = H.timeUtils.createTimeValue(shiftedSec);
        }

        var beforeSeqs = scSnapshotSequences(proj);
        var dupeKey = "BE.Project.CreateDupesOnImportPropertyKey";
        var resetDupe = false;
        $._scSuppressHostEvents = true;
        try {
            if (app.properties.doesPropertyExist(dupeKey) && !app.properties.isPropertyReadOnly(dupeKey)) {
                var dv = app.properties.getProperty(dupeKey);
                if (dv === true || dv === "true") {
                    app.properties.setProperty(dupeKey, "false", false, false);
                    resetDupe = true;
                }
            }
            proj.importFiles([new File(String(prprojPath)).fsName], true, proj.rootItem, false);
        } finally {
            if (resetDupe) {
                try { app.properties.setProperty(dupeKey, "true", false, false); } catch (eDp) {}
            }
        }

        var impSeq = scFindImportedSequence(proj, beforeSeqs);
        if (!impSeq) {
            $._scSuppressHostEvents = false;
            return scJsonResponse(false, "Unable to locate imported sequence.");
        }
        try {
            if (impSeq.end !== undefined && Number(impSeq.end) > 0) {
                var realImpDur = Number(impSeq.end) / 254016000000;
                if (realImpDur > dur) dur = realImpDur;
            }
        } catch (eImpEnd) {}

        var targetV = (meta.targetVideoTrack !== undefined && meta.targetVideoTrack !== null && !isNaN(Number(meta.targetVideoTrack)))
            ? Math.floor(Number(meta.targetVideoTrack))
            : -1;
        var targetA = (meta.targetAudioTrack !== undefined && meta.targetAudioTrack !== null && !isNaN(Number(meta.targetAudioTrack)))
            ? Math.floor(Number(meta.targetAudioTrack))
            : -1;
        var freeV = -1;
        var freeA = -1;
        var skipGetFreeV = false;
        var skipGetFreeA = false;
        if (targetV >= 0 && vTracks > 0) {
            if (targetV + vTracks > seq.videoTracks.numTracks) {
                scEnsureTrackCapacity(scFindQESequenceByGuid(seq.sequenceID) || scGetQESequence(), true, targetV + vTracks, seq.videoTracks.numTracks);
            }
            if (scAreTrackRangeFree(seq.videoTracks, targetV, vTracks, insertTime.seconds, dur)) {
                freeV = targetV;
                skipGetFreeV = true;
            }
        }
        if (targetA >= 0 && withAud && aTracks > 0) {
            if (targetA + aTracks > seq.audioTracks.numTracks) {
                scEnsureTrackCapacity(scFindQESequenceByGuid(seq.sequenceID) || scGetQESequence(), false, targetA + aTracks, seq.audioTracks.numTracks);
            }
            if (scAreTrackRangeFree(seq.audioTracks, targetA, aTracks, insertTime.seconds, dur)) {
                freeA = targetA;
                skipGetFreeA = true;
            }
        }
        var needAutoV = (vTracks > 0 && !skipGetFreeV) ? vTracks : 0;
        var needAutoA = (withAud && aTracks > 0 && !skipGetFreeA) ? aTracks : 0;
        if (needAutoV > 0 || needAutoA > 0) {
            var free = H.trackUtils.getFreeTracks(seq, insertTime.seconds, dur, needAutoV, needAutoA, true);
            if (!skipGetFreeV) freeV = free[0];
            if (!skipGetFreeA) freeA = free[1];
        }
        if (freeV < 0) freeV = 0;

        var savedTargeting = { audio: [], video: [] };
        for (var i = 0; i < seq.audioTracks.numTracks; i++) {
            var curA = Boolean(seq.audioTracks[i].isTargeted());
            savedTargeting.audio[i] = curA;
            scSetTrackTargetedIfChanged(seq.audioTracks[i], i >= (freeA >= 0 ? freeA : 0), curA);
        }
        for (var i2 = 0; i2 < seq.videoTracks.numTracks; i2++) {
            var curV = Boolean(seq.videoTracks[i2].isTargeted());
            savedTargeting.video[i2] = curV;
            scSetTrackTargetedIfChanged(seq.videoTracks[i2], i2 >= freeV, curV);
        }

        var isTlElem = Boolean(meta.isTimelineElement);
        var impClips = [];
        for (var iv = 0; iv < impSeq.videoTracks.numTracks; iv++) {
            var vTr = impSeq.videoTracks[iv];
            for (var vc = 0; vc < vTr.clips.numItems; vc++) {
                var vCl = vTr.clips[vc];
                if (!isTlElem) {
                    try { vCl.disabled = true; } catch (eDis1) {}
                }
                impClips.push(vCl);
            }
        }
        if (withAud) {
            for (var ia = 0; ia < impSeq.audioTracks.numTracks; ia++) {
                var aTr = impSeq.audioTracks[ia];
                for (var ac = 0; ac < aTr.clips.numItems; ac++) {
                    impClips.push(aTr.clips[ac]);
                }
            }
        }

        var adjLocsRel = scFindAdjRelLocs(impSeq, H);
        var srcFrameSize = H.pproUtils.getSequenceFrameSize(impSeq);
        var impFileDisp = new File(String(prprojPath)).displayName;

        $._scSuppressHostEvents = true;
        $._scSeqImportState = {
            proj: proj,
            seq: seq,
            impSeq: impSeq,
            impFileDisp: impFileDisp,
            seqNameLeaf: meta.name || "Sequence",
            isTimelineElement: isTlElem,
            clipCount: impClips.length,
            savedPlayheadTicks: savedPlayhead.ticks,
            insertTicks: insertTime.ticks,
            insertSec: insertTime.seconds,
            dur: dur,
            freeV: freeV,
            freeA: freeA >= 0 ? freeA : 0,
            savedTargeting: savedTargeting,
            adjLocsRel: adjLocsRel,
            srcFrameSize: srcFrameSize,
            withAudio: withAud,
            volRatio: volRatio
        };

        proj.openSequence(impSeq.sequenceID);
        /* Premiere QE getActiveSequence() reuses a mutable singleton wrapper; always resolve fresh after openSequence */
        var qeImp = scFindQESequenceByGuid(impSeq.sequenceID) || scGetQESequence();
        if (qeImp && typeof qeImp.makeCurrent === "function") qeImp.makeCurrent();
        impSeq.setSelection(impClips);
        return JSON.stringify({ ok: true, clipCount: impClips.length });
    } catch (e) {
        $._scSuppressHostEvents = false;
        return scJsonResponse(false, "Sequence Step 1 error: " + ((e && e.message) ? e.message : e.toString()));
    }
}

function scSeqStandaloneStep2() {
    try {
        var st = $._scSeqImportState;
        if (!st) return scJsonResponse(false, "Missing sequence import state.");
        st.proj.openSequence(st.seq.sequenceID);
        var qeMain = scFindQESequenceByGuid(st.seq.sequenceID) || scGetQESequence();
        if (qeMain && typeof qeMain.makeCurrent === "function") qeMain.makeCurrent();
        st.winStartSec = Math.max(0, (Number(st.insertSec) || 0) - 1.0);
        st.winEndSec = (Number(st.insertSec) || 0) + Math.max(Number(st.dur) || 5.0, 1.0) + 2.0;
        st.beforeWindowIds = scSnapshotWindowClipIds(st.seq, st.winStartSec, st.winEndSec, 0, 0);
        st.seq.setPlayerPosition(st.insertTicks);
        return '{"ok":true}';
    } catch (e) {
        $._scSuppressHostEvents = false;
        return scJsonResponse(false, "Sequence Step 2 error: " + ((e && e.message) ? e.message : e.toString()));
    }
}

function scSeqStandaloneStep3(afterAdjFlag) {
    try {
        var st = $._scSeqImportState;
        if (!st) return scJsonResponse(false, "Missing sequence import state.");
        var sc = scEnsurePlugin();
        var H = sc.raw.helpers;

        if (!afterAdjFlag) {
            for (var i = 0; i < st.seq.audioTracks.numTracks; i++) {
                var aTgt = st.savedTargeting.audio[i];
                scSetTrackTargetedIfChanged(st.seq.audioTracks[i], aTgt !== undefined ? aTgt : true, null);
            }
            for (var j = 0; j < st.seq.videoTracks.numTracks; j++) {
                var vTgt = st.savedTargeting.video[j];
                scSetTrackTargetedIfChanged(st.seq.videoTracks[j], vTgt !== undefined ? vTgt : true, null);
            }

            if (st.beforeWindowIds) {
                var diffRes = scDiffWindowClipLocations(st.seq, st.beforeWindowIds, st.winStartSec, st.winEndSec, H, 0, 0);
                st.addedAllLocs = diffRes.all;
                st.addedVidLocs = diffRes.video;
                st.addedAudLocs = diffRes.audio;
            } else {
                var afterSnap = H.snapshotUtils.SequenceSnapshot.create(st.seq);
                var added = afterSnap.getAddedClips(st.beforeSnap);
                st.addedAllLocs = added.getClipLocations();
                st.addedVidLocs = added.getClipLocations(H.clipLocUtils.ClipType.Video);
                st.addedAudLocs = added.getClipLocations(H.clipLocUtils.ClipType.Audio);
            }
            if ((!st.addedVidLocs || st.addedVidLocs.length === 0) && (!st.addedAudLocs || st.addedAudLocs.length === 0)) {
                try { st.impSeq.close(); } catch (eCl) {}
                if (typeof st.proj.deleteSequence === "function") {
                    try { st.proj.deleteSequence(st.impSeq); } catch (eDs0) {}
                }
                if (st.impFileDisp) {
                    try {
                        var impBinFail = HFindBinDirect(st.proj.rootItem, st.impFileDisp);
                        if (impBinFail) impBinFail.deleteBin();
                    } catch (eDb0) {}
                }
                try {
                    if (!st.proj.activeSequence || String(st.proj.activeSequence.sequenceID) !== String(st.seq.sequenceID)) {
                        st.proj.openSequence(st.seq.sequenceID);
                    }
                    if (st.savedPlayheadTicks) st.seq.setPlayerPosition(st.savedPlayheadTicks);
                } catch (ePh0) {}
                $._scSeqImportState = null;
                $._scSuppressHostEvents = false;
                return scJsonResponse(false, "No clips were pasted into sequence.");
            }
            var hasVidLocs = Boolean(st.addedVidLocs && st.addedVidLocs.length > 0);
            if (hasVidLocs) {
                H.clipLocUtils.sortClipLocations(st.addedVidLocs);
            }

            var impBin = HFindBinDirect(st.proj.rootItem, st.impFileDisp);
            try { st.impSeq.close(); } catch (eCl2) {}
            var dstSeqBin = scGetOrCreateSeqBinPath(st.proj, st.seqNameLeaf, st.isTimelineElement);
            if (impBin) {
                var innerAcBin = H.binUtils.findACBin(impBin) || HFindBinDirect(impBin, "Animation Composer") || impBin;
                scMergeBinContentsInto(innerAcBin, dstSeqBin);
                try { impBin.deleteBin(); } catch (eDel) {}
            } else if (st.impSeq && st.impSeq.projectItem) {
                try { st.impSeq.projectItem.moveBin(dstSeqBin); } catch (eMv) {}
            }
            if (st.isTimelineElement && typeof st.proj.deleteSequence === "function") {
                try { st.proj.deleteSequence(st.impSeq); } catch (eDs) {}
            }

            if (!st.proj.activeSequence || String(st.proj.activeSequence.sequenceID) !== String(st.seq.sequenceID)) {
                st.proj.openSequence(st.seq.sequenceID);
            }
            var qeMain3 = scFindQESequenceByGuid(st.seq.sequenceID) || scGetQESequence();
            if (qeMain3 && typeof qeMain3.makeCurrent === "function") qeMain3.makeCurrent();
            if (hasVidLocs) {
                if (!st.isTimelineElement) {
                    for (var ve = 0; ve < st.addedVidLocs.length; ve++) {
                        try {
                            var vClipEn = H.clipLocUtils.getClip(st.seq, st.addedVidLocs[ve]);
                            if (vClipEn) vClipEn.disabled = false;
                        } catch (eEn) {}
                    }
                }
            }
        }

        if (!st.isTimelineElement && st.addedVidLocs && st.addedVidLocs.length > 0) {
            try { H.clipUtils.scaleAdjustmentLayersToCanvas(st.seq, st.addedVidLocs); } catch (eScAdj) {}
            try { H.clipUtils.scaleClipsToCanvas(st.seq, st.addedVidLocs, st.srcFrameSize); } catch (eScCl) {}
        }
        if (st.volRatio < 0.999 && st.withAudio && st.addedAudLocs) {
            for (var au = 0; au < st.addedAudLocs.length; au++) {
                var aCl = H.clipLocUtils.getClip(st.seq, st.addedAudLocs[au]);
                if (aCl) scApplyClipVolume(aCl, st.volRatio);
            }
        }
        st.seq.setPlayerPosition(st.savedPlayheadTicks);
        H.clipUtils.selectClips(st.seq, st.addedAllLocs);

        var aegPaths = [];
        var seenAeg = {};
        if (st.addedVidLocs && st.addedVidLocs.length > 0) {
            for (var v = 0; v < st.addedVidLocs.length; v++) {
                try {
                    var vc = H.clipLocUtils.getClip(st.seq, st.addedVidLocs[v]);
                    var mp = H.mogrtUtils.getAeGraphicMediaPath(vc);
                    if (mp && !seenAeg[mp]) {
                        seenAeg[mp] = true;
                        aegPaths.push(mp);
                    }
                } catch (eMp) {}
            }
        }

        $._scSeqImportState = null;
        $._scSuppressHostEvents = false;
        $._scLastDispatchedSig = "";
        return JSON.stringify({
            ok: true,
            needsAdjustmentLayer: false,
            aegPaths: aegPaths,
            sig: scEditorCheckSelectionSig()
        });
    } catch (e) {
        $._scSeqImportState = null;
        $._scSuppressHostEvents = false;
        return scJsonResponse(false, "Sequence Step 3 error: " + ((e && e.message) ? e.message : e.toString()));
    }
}

function scSeqStandaloneAbort() {
    try {
        $._scSuppressHostEvents = false;
        var st = $._scSeqImportState;
        if (!st) return '{"ok":true}';
        if (st.seq && st.savedTargeting) {
            try {
                for (var i = 0; i < st.seq.audioTracks.numTracks; i++) {
                    var aTgt = st.savedTargeting.audio[i];
                    scSetTrackTargetedIfChanged(st.seq.audioTracks[i], aTgt !== undefined ? aTgt : true, null);
                }
                for (var j = 0; j < st.seq.videoTracks.numTracks; j++) {
                    var vTgt = st.savedTargeting.video[j];
                    scSetTrackTargetedIfChanged(st.seq.videoTracks[j], vTgt !== undefined ? vTgt : true, null);
                }
            } catch (eTgt) {}
        }
        if (st.impSeq) {
            try { st.impSeq.close(); } catch (eCl) {}
            if (st.proj && typeof st.proj.deleteSequence === "function") {
                try { st.proj.deleteSequence(st.impSeq); } catch (eDelSeq) {}
            }
        }
        if (st.proj && st.impFileDisp) {
            try {
                var impBin = HFindBinDirect(st.proj.rootItem, st.impFileDisp);
                if (impBin) impBin.deleteBin();
            } catch (eDelBin) {}
        }
        if (st.proj && st.seq) {
            try { st.proj.openSequence(st.seq.sequenceID); } catch (eOp) {}
            try { if (st.savedPlayheadTicks) st.seq.setPlayerPosition(st.savedPlayheadTicks); } catch (ePh) {}
        }
        $._scSeqImportState = null;
        scMakeTimelineCurrent();
        return '{"ok":true}';
    } catch (e) {
        $._scSeqImportState = null;
        return scJsonResponse(false, "Sequence abort error: " + ((e && e.message) ? e.message : e.toString()));
    }
}

function scInspectSelectedTimelineElement() {
    try {
        if (typeof app === "undefined" || !app.project || !app.project.activeSequence) {
            return scJsonResponse(false, "Please open a sequence first.");
        }
        var seq = app.project.activeSequence;
        var sel = seq.getSelection() || [];
        if (sel.length === 0) {
            return scJsonResponse(false, "Select clip(s) on the timeline first.");
        }
        var intrinsic = {
            "AE.ADBE Opacity": true,
            "AE.ADBE Motion": true,
            "AE.ADBE Volume": true
        };
        var defaultName = "Timeline Element";
        var canExportMogrt = false;
        if (sel.length === 1) {
            var cl = sel[0];
            var baseName = cl.name || "Timeline Element";
            var isAdj = (cl.isAdjustmentLayer && cl.isAdjustmentLayer()) ? true : false;
            var isMgt = (cl.isMGT && cl.isMGT()) ? true : false;
            if (isMgt && cl.mediaType !== "Audio") {
                canExportMogrt = true;
                if (baseName === "Graphic" && cl.components) {
                    var textInst = "";
                    var anyInst = "";
                    for (var mi = 0; mi < cl.components.numItems; mi++) {
                        var mComp = cl.components[mi];
                        if (mComp && mComp.matchName && intrinsic[mComp.matchName]) continue;
                        var instNm = (mComp && mComp.instanceName) ? String(mComp.instanceName).replace(/^\s+|\s+$/g, "") : "";
                        if (!instNm) continue;
                        if (mComp.matchName === "AE.ADBE Text" && !textInst) textInst = instNm;
                        if (!anyInst) anyInst = instNm;
                    }
                    if (textInst) baseName = textInst;
                    else if (anyInst) baseName = anyInst;
                }
            }
            if (isAdj && cl.components) {
                var firstFxName = "";
                for (var j = 0; j < cl.components.numItems; j++) {
                    var comp = cl.components[j];
                    if (comp && comp.matchName && !intrinsic[comp.matchName]) {
                        firstFxName = comp.displayName || "";
                        break;
                    }
                }
                defaultName = firstFxName ? (baseName + " - " + firstFxName) : baseName;
            } else {
                defaultName = baseName;
            }
        } else {
            var leadClip = sel[0];
            for (var i = 0; i < sel.length; i++) {
                if (sel[i] && sel[i].mediaType === "Video") {
                    leadClip = sel[i];
                    break;
                }
            }
            var leadName = (leadClip && leadClip.name) ? leadClip.name : "Timeline Element";
            defaultName = leadName + " (+" + (sel.length - 1) + ")";
        }
        var curSig = "";
        try { curSig = scInspectPremiereSelection().sig; } catch (eSig) {}
        return JSON.stringify({
            ok: true,
            defaultName: defaultName,
            clipCount: sel.length,
            canExportMogrt: canExportMogrt,
            sig: curSig
        });
    } catch (e) {
        return scJsonResponse(false, "Inspect selection error: " + ((e && e.message) ? e.message : e.toString()));
    }
}

function scExportSelectedTimelineElement(outPrprojPath, eprPresetPath, previewBaseNoExt, cleanSeqName) {
    var proj = (typeof app !== "undefined") ? app.project : null;
    var seq = proj ? proj.activeSequence : null;
    if (!seq) {
        return scJsonResponse(false, "Please open a sequence first.");
    }
    var origSeqId = String(seq.sequenceID);
    var sel = seq.getSelection() || [];
    if (sel.length === 0) {
        return scJsonResponse(false, "Select clip(s) on the timeline first.");
    }

    // Map selected clip nodeIds to track indices (O(log C) per clip for typical selections, single-pass fallback for huge selections)
    var nodeTrackMap = {};
    if (sel.length <= 24) {
        for (var si0 = 0; si0 < sel.length; si0++) {
            var sCl0 = sel[si0];
            if (!sCl0 || !sCl0.nodeId) continue;
            var sNid0 = String(sCl0.nodeId);
            if (nodeTrackMap[sNid0] !== undefined) continue;
            var trList0 = (String(sCl0.mediaType || "") === "Audio") ? seq.audioTracks : seq.videoTracks;
            var foundTr0 = scFindClipTrackIndex(trList0, sCl0);
            if (foundTr0 >= 0) nodeTrackMap[sNid0] = foundTr0;
        }
    } else {
        var wantedNodes = {};
        var remainingFind = 0;
        for (var si1 = 0; si1 < sel.length; si1++) {
            var sCl1 = sel[si1];
            if (sCl1 && sCl1.nodeId) {
                var sNid1 = String(sCl1.nodeId);
                if (!wantedNodes[sNid1]) {
                    wantedNodes[sNid1] = true;
                    remainingFind++;
                }
            }
        }
        if (remainingFind > 0) {
            for (var vt0 = 0; vt0 < seq.videoTracks.numTracks && remainingFind > 0; vt0++) {
                var vTr0 = seq.videoTracks[vt0];
                for (var vc0 = 0; vc0 < vTr0.clips.numItems && remainingFind > 0; vc0++) {
                    var vNid0 = String(vTr0.clips[vc0].nodeId || "");
                    if (wantedNodes[vNid0] && nodeTrackMap[vNid0] === undefined) {
                        nodeTrackMap[vNid0] = vt0;
                        remainingFind--;
                    }
                }
            }
            for (var at0 = 0; at0 < seq.audioTracks.numTracks && remainingFind > 0; at0++) {
                var aTr0 = seq.audioTracks[at0];
                for (var ac0 = 0; ac0 < aTr0.clips.numItems && remainingFind > 0; ac0++) {
                    var aNid0 = String(aTr0.clips[ac0].nodeId || "");
                    if (wantedNodes[aNid0] && nodeTrackMap[aNid0] === undefined) {
                        nodeTrackMap[aNid0] = at0;
                        remainingFind--;
                    }
                }
            }
        }
    }

    var origPlayheadTicks = String(seq.getPlayerPosition().ticks);
    var origInRaw = "-400000";
    var origOutRaw = "-400000";
    try { origInRaw = seq.getInPoint(); } catch (eGi) {}
    try { origOutRaw = seq.getOutPoint(); } catch (eGo) {}
    var inOutModified = false;

    function restoreInOut() {
        if (!inOutModified) return;
        try {
            var inNum = Number(origInRaw);
            var outNum = Number(origOutRaw);
            seq.setInPoint(isNaN(inNum) ? -400000 : inNum);
            seq.setOutPoint(isNaN(outNum) ? -400000 : outNum);
        } catch (eRio) {}
        inOutModified = false;
    }

    var origKeep = [];
    var keep = [];
    var keepNodeIds = {};
    var minStartSec = null;
    var maxEndSec = null;
    var minVTrack = -1;
    var maxVTrack = -1;
    var minATrack = -1;
    var maxATrack = -1;
    var hasAdjustmentLayer = false;
    var hasNonAdjVideo = false;
    var clipMarkerRelMin = null;

    for (var i = 0; i < sel.length; i++) {
        var cl = sel[i];
        var mt = cl.mediaType || "Video";
        var ti = (cl.nodeId && nodeTrackMap[String(cl.nodeId)] !== undefined) ? nodeTrackMap[String(cl.nodeId)] : -1;
        if (cl.nodeId) keepNodeIds[String(cl.nodeId)] = true;
        var stTicks = cl.start ? String(cl.start.ticks) : "0";
        var enTicks = cl.end ? String(cl.end.ticks) : "0";
        var stSec = cl.start ? Number(cl.start.seconds) : 0;
        var enSec = cl.end ? Number(cl.end.seconds) : 0;
        if (minStartSec === null || stSec < minStartSec) minStartSec = stSec;
        if (maxEndSec === null || enSec > maxEndSec) maxEndSec = enSec;
        if (mt === "Audio") {
            if (ti >= 0) {
                if (minATrack === -1 || ti < minATrack) minATrack = ti;
                if (ti > maxATrack) maxATrack = ti;
            }
        } else {
            if (ti >= 0) {
                if (minVTrack === -1 || ti < minVTrack) minVTrack = ti;
                if (ti > maxVTrack) maxVTrack = ti;
            }
        }
        var isAdj = (cl.isAdjustmentLayer && cl.isAdjustmentLayer()) ? true : false;
        if (isAdj) {
            hasAdjustmentLayer = true;
        } else if (mt !== "Audio") {
            hasNonAdjVideo = true;
        }
        var entry = {
            mediaType: mt,
            trackIndex: ti,
            name: cl.name,
            startTicks: stTicks,
            endTicks: enTicks,
            startSec: stSec,
            endSec: enSec,
            inSec: (cl.inPoint && cl.inPoint.seconds !== undefined) ? Number(cl.inPoint.seconds) : 0,
            outSec: (cl.outPoint && cl.outPoint.seconds !== undefined) ? Number(cl.outPoint.seconds) : 0,
            matched: false
        };
        keep.push(entry);
        origKeep.push(entry);
    }

    var duration = Math.max(0.1, (maxEndSec !== null && minStartSec !== null) ? (maxEndSec - minStartSec) : 5.0);
    var videoTracks = (maxVTrack >= minVTrack && minVTrack >= 0) ? (maxVTrack - minVTrack + 1) : 0;
    var audioTracks = (maxATrack >= minATrack && minATrack >= 0) ? (maxATrack - minATrack + 1) : 0;
    var allSelectedVideoAdj = (videoTracks > 0 && !hasNonAdjVideo);

    // Extract earliest clip marker or sequence marker inside selection range
    var markerOffsetSec = 0;
    if (minStartSec !== null && maxEndSec !== null) {
        try {
            for (var ki = 0; ki < sel.length; ki++) {
                var scl = sel[ki];
                var sk = origKeep[ki];
                if (!scl || !scl.projectItem || typeof scl.projectItem.getMarkers !== "function") continue;
                var cMarkers = scl.projectItem.getMarkers();
                if (!cMarkers) continue;
                var cm = cMarkers.getFirstMarker();
                while (cm) {
                    var cmSec = (cm.start && cm.start.seconds !== undefined) ? Number(cm.start.seconds) : -1;
                    if (cmSec >= sk.inSec - 0.0001 && cmSec <= sk.outSec + 0.0001) {
                        var relSec = (cmSec - sk.inSec) + (sk.startSec - minStartSec);
                        if (relSec > 0.001 && (clipMarkerRelMin === null || relSec < clipMarkerRelMin)) {
                            clipMarkerRelMin = relSec;
                        }
                    }
                    cm = cMarkers.getNextMarker(cm);
                }
            }
        } catch (eCm) {}
        if (clipMarkerRelMin !== null) {
            markerOffsetSec = clipMarkerRelMin;
        } else {
            try {
                if (seq.markers) {
                    var smk = seq.markers.getFirstMarker();
                    var seqMin = null;
                    while (smk) {
                        var smSec = (smk.start && smk.start.seconds !== undefined) ? Number(smk.start.seconds) : -1;
                        if (smSec > minStartSec + 0.001 && smSec <= maxEndSec + 0.001) {
                            var sRel = smSec - minStartSec;
                            if (seqMin === null || sRel < seqMin) seqMin = sRel;
                        }
                        smk = seq.markers.getNextMarker(smk);
                    }
                    if (seqMin !== null) markerOffsetSec = seqMin;
                }
            } catch (eSm) {}
        }
    }

    var usedSubsequence = false;
    var timeShiftSec = 0;

    function matchesKeepEntry(mt, ti, clip, usedMap) {
        var st = clip.start ? String(clip.start.ticks) : "0";
        var en = clip.end ? String(clip.end.ticks) : "0";
        var nm = clip.name;
        var cStSec = clip.start ? Number(clip.start.seconds) : 0;
        var cEnSec = clip.end ? Number(clip.end.seconds) : 0;
        for (var k = 0; k < keep.length; k++) {
            var item = keep[k];
            if (usedMap && usedMap[k]) continue;
            if (item.mediaType !== mt || item.trackIndex !== ti || item.name !== nm) continue;
            if (usedSubsequence) {
                var expSt = item.startSec - timeShiftSec;
                var expEn = item.endSec - timeShiftSec;
                if (Math.abs(cStSec - expSt) <= 0.05 && Math.abs(cEnSec - expEn) <= 0.05) {
                    if (usedMap) usedMap[k] = true;
                    return true;
                }
            } else if (item.startTicks === st && item.endTicks === en) {
                if (usedMap) usedMap[k] = true;
                return true;
            }
        }
        return false;
    }

    var previewPath = "";
    var previewSkippedBlank = false;
    var qeOk = false;

    var wantsPreview = Boolean(previewBaseNoExt && videoTracks > 0 && minStartSec !== null && maxEndSec !== null);
    var midSec = wantsPreview ? ((minStartSec + maxEndSec) / 2.0) : -1;
    var hasAnyBackdrop = false;
    var hasConflictAtMid = false;

    if (wantsPreview) {
        for (var avt = 0; avt < seq.videoTracks.numTracks; avt++) {
            var avTr = seq.videoTracks[avt];
            var avEndIdx = scFindLastClipStartingBefore(avTr.clips, maxEndSec + 0.002);
            for (var avc = avEndIdx; avc >= 0; avc--) {
                var avcl = avTr.clips[avc];
                if (!avcl) continue;
                var ast = avcl.start ? Number(avcl.start.seconds) : 0;
                var aen = avcl.end ? Number(avcl.end.seconds) : 0;
                if (aen < minStartSec - 0.002) break;
                if (avcl.nodeId && keepNodeIds[String(avcl.nodeId)]) continue;
                if (allSelectedVideoAdj && avt < minVTrack && ast < maxEndSec && aen > minStartSec) {
                    hasAnyBackdrop = true;
                }
                if (!avcl.disabled && ast <= midSec + 0.001 && aen >= midSec - 0.001) {
                    if (!allSelectedVideoAdj || avt >= minVTrack) {
                        hasConflictAtMid = true;
                    }
                }
            }
            try {
                if (avTr.transitions && avTr.transitions.numItems > 0) {
                    for (var ati = 0; ati < avTr.transitions.numItems; ati++) {
                        var atrn = avTr.transitions[ati];
                        if (atrn && atrn.start && atrn.end && atrn.start.seconds <= midSec + 0.001 && atrn.end.seconds >= midSec - 0.001) {
                            hasConflictAtMid = true;
                        }
                    }
                }
            } catch (eTrChk) {}
        }

        // Path A: Pure adjustment layer(s) with no lower backdrop produce a black frame — skip slow capture
        if (allSelectedVideoAdj && !hasAnyBackdrop) {
            previewSkippedBlank = true;
        } else if (!hasConflictAtMid) {
            // Path B: Capture directly on active sequence when no unselected clip/transition overlaps midpoint
            try {
                var midTB = new Time();
                midTB.seconds = midSec;
                seq.setPlayerPosition(midTB.ticks);
                var qeOrig = scFindQESequenceByGuid(origSeqId) || scGetQESequence();
                if (qeOrig && qeOrig.CTI && qeOrig.CTI.timecode && typeof qeOrig.exportFramePNG === "function") {
                    var nativeBaseB = new File(String(previewBaseNoExt)).fsName;
                    var startedB = qeOrig.exportFramePNG(qeOrig.CTI.timecode, nativeBaseB);
                    if (startedB !== false) {
                        previewPath = nativeBaseB + ".png";
                        qeOk = true;
                    }
                }
            } catch (ePrevB) {
            } finally {
                try { seq.setPlayerPosition(origPlayheadTicks); } catch (ePhB) {}
            }
        }
    }

    var tmpSeq = null;

    function isolateViaSubsequence() {
        var subCreated = null;
        if (minStartSec === null || maxEndSec === null || typeof seq.createSubsequence !== "function") {
            return null;
        }
        try {
            var beforeIds = {};
            for (var s = 0; s < proj.sequences.numSequences; s++) {
                beforeIds[proj.sequences[s].sequenceID] = true;
            }
            inOutModified = true;
            seq.setInPoint(minStartSec);
            seq.setOutPoint(maxEndSec);
            var actualInObj = (typeof seq.getInPointAsTime === "function") ? seq.getInPointAsTime() : null;
            var actualInSec = (actualInObj && actualInObj.seconds !== undefined) ? Number(actualInObj.seconds) : minStartSec;

            var retSeq = seq.createSubsequence(true);
            restoreInOut();

            if (retSeq && retSeq.sequenceID) {
                subCreated = retSeq;
            } else {
                for (var s2 = 0; s2 < proj.sequences.numSequences; s2++) {
                    var cand = proj.sequences[s2];
                    if (cand && !beforeIds[cand.sequenceID]) {
                        subCreated = cand;
                        break;
                    }
                }
            }
            if (!subCreated) return null;
            usedSubsequence = true;
            timeShiftSec = actualInSec;
            return subCreated;
        } catch (eSub) {
            restoreInOut();
            if (subCreated) {
                try { subCreated.close(); } catch (eClSub) {}
                if (typeof proj.deleteSequence === "function") {
                    try { proj.deleteSequence(subCreated); } catch (eDelSub) {}
                }
            }
            usedSubsequence = false;
            timeShiftSec = 0;
            return null;
        }
    }

    function isolateViaClone() {
        usedSubsequence = false;
        timeShiftSec = 0;
        var beforeIds = {};
        for (var s = 0; s < proj.sequences.numSequences; s++) {
            beforeIds[proj.sequences[s].sequenceID] = true;
        }
        seq.clone();
        for (var s2 = 0; s2 < proj.sequences.numSequences; s2++) {
            var cand = proj.sequences[s2];
            if (cand && !beforeIds[cand.sequenceID]) {
                return cand;
            }
        }
        return null;
    }

    function ensureOrigSequenceFocused() {
        try {
            if (!proj.activeSequence || String(proj.activeSequence.sequenceID) !== origSeqId) {
                if (tmpSeq) {
                    var qClInit = scFindQESequenceByGuid(tmpSeq.sequenceID);
                    if (qClInit && typeof qClInit.close === "function") {
                        try { qClInit.close(); } catch (eQcl0) {}
                    }
                }
                proj.openSequence(origSeqId);
            }
        } catch (eSw0) {}
    }

    function applyCleanTempName() {
        if (!tmpSeq || !cleanSeqName) return;
        try { tmpSeq.name = String(cleanSeqName); } catch (eRenSeq) {}
        try {
            if (tmpSeq.projectItem && String(tmpSeq.projectItem.name || "") !== String(cleanSeqName)) {
                tmpSeq.projectItem.name = String(cleanSeqName);
            }
        } catch (eRenPi) {}
    }

    function stripUnselectedFromTmp(keepBackdropBelowTrack) {
        var used = {};
        var remaining = 0;
        var bMinSec = (minStartSec !== null ? minStartSec : 0) - (usedSubsequence ? timeShiftSec : 0);
        var bMaxSec = (maxEndSec !== null ? maxEndSec : 0) - (usedSubsequence ? timeShiftSec : 0);
        for (var vt = 0; vt < tmpSeq.videoTracks.numTracks; vt++) {
            var vTr = tmpSeq.videoTracks[vt];
            for (var vc = vTr.clips.numItems - 1; vc >= 0; vc--) {
                var vcl = vTr.clips[vc];
                if (matchesKeepEntry("Video", vt, vcl, used)) {
                    remaining++;
                } else {
                    var keepForBackdrop = false;
                    if (keepBackdropBelowTrack >= 0 && vt < keepBackdropBelowTrack && vcl.start && vcl.end && minStartSec !== null && maxEndSec !== null) {
                        if (vcl.start.seconds < bMaxSec && vcl.end.seconds > bMinSec) {
                            keepForBackdrop = true;
                        }
                    }
                    if (!keepForBackdrop) {
                        vcl.remove(false, false);
                    }
                }
            }
        }
        for (var at = 0; at < tmpSeq.audioTracks.numTracks; at++) {
            var aTr = tmpSeq.audioTracks[at];
            for (var ac = aTr.clips.numItems - 1; ac >= 0; ac--) {
                var acl = aTr.clips[ac];
                if (matchesKeepEntry("Audio", at, acl, used)) {
                    remaining++;
                } else {
                    acl.remove(false, false);
                }
            }
        }
        return remaining;
    }

    var keptCount = 0;
    var prevSupExp = Boolean($._scSuppressHostEvents);
    $._scSuppressHostEvents = true;
    try {
        tmpSeq = isolateViaSubsequence();
        if (!tmpSeq) {
            tmpSeq = isolateViaClone();
        }
        if (!tmpSeq) {
            return scJsonResponse(false, "Failed to isolate active sequence for export.");
        }

        ensureOrigSequenceFocused();
        applyCleanTempName();

        // Stage 1: remove upper overlays (or all unselected if no backdrop needed for preview)
        var keepBackdropTrack = (wantsPreview && !previewSkippedBlank && !qeOk && allSelectedVideoAdj) ? minVTrack : -1;
        keptCount = stripUnselectedFromTmp(keepBackdropTrack);

        if (usedSubsequence && keptCount < keep.length) {
            try { tmpSeq.close(); } catch (eClRetry) {}
            if (typeof proj.deleteSequence === "function") {
                try { proj.deleteSequence(tmpSeq); } catch (eDelRetry) {}
            }
            tmpSeq = isolateViaClone();
            if (!tmpSeq) {
                return scJsonResponse(false, "Failed to clone active sequence for export.");
            }
            ensureOrigSequenceFocused();
            applyCleanTempName();
            keptCount = stripUnselectedFromTmp(keepBackdropTrack);
        }

        // Path C: Only open tmpSeq briefly to grab isolated thumbnail when active seq had conflicts or Path B failed
        if (wantsPreview && !previewSkippedBlank && !qeOk) {
            try {
                proj.openSequence(tmpSeq.sequenceID);
                var midT = new Time();
                midT.seconds = Math.max(0, midSec - (usedSubsequence ? timeShiftSec : 0));
                tmpSeq.setPlayerPosition(midT.ticks);
                var qeTmp = scFindQESequenceByGuid(tmpSeq.sequenceID) || scGetQESequence();
                if (qeTmp && typeof qeTmp.makeCurrent === "function") {
                    qeTmp.makeCurrent();
                }
                try {
                    if (qeTmp && qeTmp.CTI && qeTmp.CTI.timecode && typeof qeTmp.exportFramePNG === "function") {
                        var nativeBase = new File(String(previewBaseNoExt)).fsName;
                        var started = qeTmp.exportFramePNG(qeTmp.CTI.timecode, nativeBase);
                        if (started !== false) {
                            previewPath = nativeBase + ".png";
                            qeOk = true;
                        }
                    }
                } catch (eQe) {}
            } catch (ePrev) {
            } finally {
                // Switch focus back to active sequence BEFORE blocking exportAsProject (keep tmpSeq open until outer finally)
                try {
                    proj.openSequence(origSeqId);
                } catch (eSwBack) {}
            }
        }

        // Stage 2: finish removing temporary lower backdrop if Path C kept it
        if (keepBackdropTrack >= 0) {
            keptCount = stripUnselectedFromTmp(-1);
        }

        if (keptCount === 0) {
            return scJsonResponse(false, "Selected clips could not be isolated for export.");
        }

        var outFile = new File(String(outPrprojPath));
        if (outFile.parent && !outFile.parent.exists) {
            outFile.parent.create();
        }
        var expOk = tmpSeq.exportAsProject(outFile.fsName);
        if (expOk === false) {
            return scJsonResponse(false, "Premiere Pro exportAsProject returned false.");
        }

        return JSON.stringify({
            ok: true,
            duration: duration,
            videoTracks: videoTracks,
            audioTracks: audioTracks,
            hasAdjustmentLayer: hasAdjustmentLayer,
            clipCount: keptCount,
            markerOffsetSec: markerOffsetSec,
            previewSkippedBlank: previewSkippedBlank,
            previewPath: previewPath
        });
    } catch (eExp) {
        return scJsonResponse(false, "Export selection failed: " + ((eExp && eExp.message) ? eExp.message : eExp.toString()));
    } finally {
        restoreInOut();
        if (tmpSeq) {
            try { tmpSeq.close(); } catch (eClTmp) {}
            if (typeof proj.deleteSequence === "function") {
                try { proj.deleteSequence(tmpSeq); } catch (eDelTmp) {}
            }
        }
        try {
            if (!proj.activeSequence || String(proj.activeSequence.sequenceID) !== origSeqId) {
                proj.openSequence(origSeqId);
            }
        } catch (eOpOrig) {}
        try { seq.setPlayerPosition(origPlayheadTicks); } catch (ePhOrig) {}
        try {
            var toSel = [];
            for (var okIdx = 0; okIdx < origKeep.length; okIdx++) {
                var okItem = origKeep[okIdx];
                var rTracks = (okItem.mediaType === "Audio") ? seq.audioTracks : seq.videoTracks;
                if (okItem.trackIndex >= 0 && okItem.trackIndex < rTracks.numTracks) {
                    var rTr = rTracks[okItem.trackIndex];
                    var rIdx = scFindLastClipStartingBefore(rTr.clips, okItem.startSec + 0.05);
                    if (rIdx < 0 && rTr.clips.numItems > 0) rIdx = 0;
                    var rStartScan = (rIdx + 1 < rTr.clips.numItems) ? (rIdx + 1) : rIdx;
                    for (var rc = rStartScan; rc >= 0; rc--) {
                        var rcl = rTr.clips[rc];
                        if (!rcl) continue;
                        if (String(rcl.start.ticks) === okItem.startTicks && String(rcl.end.ticks) === okItem.endTicks && rcl.name === okItem.name) {
                            toSel.push(rcl);
                            break;
                        }
                        var rEnSec = rcl.end ? Number(rcl.end.seconds) : (rcl.start ? Number(rcl.start.seconds) : 0);
                        if (rEnSec < okItem.startSec - 0.05) break;
                    }
                }
            }
            if (toSel.length > 0) seq.setSelection(toSel);
        } catch (eSelOrig) {}
        $._scSuppressHostEvents = prevSupExp;
        $._scLastDispatchedSig = "";
    }
}

/* Locate QE audio track index matching seq.audioTracks[trackIdx] */
function scGetQEAudioTrackPosition(seq, qeSeq, trackIdx) {
    if (!seq || !qeSeq || trackIdx < 0 || trackIdx >= seq.audioTracks.numTracks) return trackIdx;
    var targetId = String(seq.audioTracks[trackIdx].id);
    var numQE = qeSeq.numAudioTracks;
    if (trackIdx < numQE) {
        try {
            if (String(qeSeq.getAudioTrackAt(trackIdx).id) === targetId) return trackIdx;
        } catch (e) {}
    }
    for (var i = 0; i < numQE; i++) {
        try {
            if (String(qeSeq.getAudioTrackAt(i).id) === targetId) return i;
        } catch (e) {}
    }
    return trackIdx;
}

/* Locate QE audio clip at { trackIndex, clipIndex } (skipping Empty items) */
function scGetQEAudioClip(seq, qeSeq, trackIdx, clipIdx) {
    try {
        var qePos = scGetQEAudioTrackPosition(seq, qeSeq, trackIdx);
        var qeTrack = qeSeq.getAudioTrackAt(qePos);
        if (!qeTrack) return null;
        var nonEmptyIdx = 0;
        for (var i = 0; i < qeTrack.numItems; i++) {
            var item = qeTrack.getItemAt(i);
            if (!item || item.type === "Empty") continue;
            if (nonEmptyIdx === clipIdx) {
                return item;
            }
            nonEmptyIdx++;
        }
    } catch (e) {}
    return null;
}

/* Return active sequence framerate in Premiere Pro (orAfter Effects comp framerate) */
function scGetActiveSequenceFps() {
    try {
        if (typeof app !== "undefined" && app.project) {
            if (app.project.activeSequence && app.project.activeSequence.timebase) {
                var tb = Number(app.project.activeSequence.timebase);
                if (tb > 0) {
                    var fps = 254016000000 / tb;
                    return scJsonResponse(true, "OK", '"fps":' + fps.toFixed(4));
                }
            }
            if (app.project.activeItem && app.project.activeItem.frameRate) {
                return scJsonResponse(true, "OK", '"fps":' + Number(app.project.activeItem.frameRate).toFixed(4));
            }
        }
    } catch (e) {}
    return scJsonResponse(true, "Default", '"fps":30');
}

/* Insert asset into Premiere Pro timeline or bin, adding new tracks if needed */
function scPlaceInPremiere(filePath, packName, placementMode, durationHintSec, footageSaveMode, speedVal, reverseFlag, volumeRatio, inRatio, outRatio, markerRatio) {
    if (!app.project) {
        return scJsonResponse(false, "No Premiere Pro project is open.");
    }

    var sourceFile = new File(filePath);
    if (!sourceFile.exists) {
        return scJsonResponse(false, "File not found on disk: " + filePath);
    }

    var seq = app.project.activeSequence;

    // shortcut: Premiere Pro has no native .ffx preset importer; replace if Adobe exposes one
    if (scIsFfxExtension(sourceFile.fsName)) {
        return scJsonResponse(false, "After Effects preset (.ffx) files can only be applied in After Effects.");
    }

    /* 1. Native .mogrt (Motion Graphics Template) import via seq.importMGT */
    if (scIsMogrtExtension(sourceFile.fsName)) {
        if (!seq) {
            return scJsonResponse(false, "Open a sequence in Premiere Pro to insert a .mogrt template.");
        }
        var prevSupMogrt = Boolean($._scSuppressHostEvents);
        $._scSuppressHostEvents = true;
        try {
            var playheadMogrt = seq.getPlayerPosition();
            var mStartSec = playheadMogrt.seconds;
            // When MOGRT duration is unknown (<= 0), require a track free from playhead to end so later clips are never overwritten
            var mEndSec = (durationHintSec && durationHintSec > 0) ? (mStartSec + durationHintSec) : 1e9;
            var mTracks = scFindOrAddTracks(seq, mStartSec, mEndSec, true, true);
            if (mTracks.failed) {
                return scJsonResponse(false, "Could not add a free track for MOGRT without overwriting existing clips.");
            }
            var chosenVM = mTracks.videoTrack;
            var chosenAM = mTracks.audioTrack;

            var mgtClip = seq.importMGT(sourceFile.fsName, playheadMogrt.ticks, chosenVM, chosenAM);
            if (!mgtClip) {
                return scJsonResponse(false, "Premiere Pro failed to import MOGRT: " + sourceFile.name);
            }
            scEnsureCorrectMogrtScale(mgtClip);
            scMakeTimelineCurrent();
            return scJsonResponse(true, "Added MOGRT to V" + (chosenVM + 1));
        } catch (e) {
            return scJsonResponse(false, "Failed to import MOGRT: " + e.toString());
        } finally {
            $._scSuppressHostEvents = prevSupMogrt;
            $._scLastDispatchedSig = "";
        }
    }

    var rootBin = app.project.rootItem;
    var targetBin = null;
    function resolveTargetBin() {
        if (targetBin) return targetBin;
        var mainBin = scFindOrCreatePProBin(rootBin, "Studio Composer");
        targetBin = mainBin;
        if (packName && packName.length > 0 && packName !== "All Media") {
            targetBin = scFindOrCreatePProBin(mainBin, packName);
        }
        return targetBin;
    }

    /* 2. Native .prproj / .aep project & sequence import */
    if (scIsPrprojExtension(sourceFile.fsName) || scIsAepExtension(sourceFile.fsName)) {
        var prevSupPr = Boolean($._scSuppressHostEvents);
        $._scSuppressHostEvents = true;
        try {
            var prBin = resolveTargetBin();
            var beforeSeqs = scSnapshotSequences(app.project);
            var okImport = app.project.importFiles([sourceFile.fsName], true, prBin, false);
            if (!okImport) {
                return scJsonResponse(false, "Premiere Pro failed to import project: " + sourceFile.name);
            }
            if (!seq) {
                scMakeTimelineCurrent();
                return scJsonResponse(true, "Imported project to Bin (" + prBin.name + ")");
            }
            var importedSeq = scFindImportedSequence(app.project, beforeSeqs);
            if (importedSeq && importedSeq.projectItem) {
                var playheadSeq = seq.getPlayerPosition();
                var sStart = playheadSeq.seconds;
                var impSeqDur = 0;
                try {
                    if (importedSeq.end !== undefined && Number(importedSeq.end) > 0) {
                        impSeqDur = Number(importedSeq.end) / 254016000000;
                    } else if (importedSeq.projectItem && typeof importedSeq.projectItem.getOutPoint === "function") {
                        var impOut = importedSeq.projectItem.getOutPoint();
                        if (impOut && impOut.seconds > 0) impSeqDur = impOut.seconds;
                    }
                } catch (eImpDur) {}
                var sEnd = impSeqDur > 0 ? (sStart + impSeqDur) : 1e9;
                var sTracks = scFindOrAddTracks(seq, sStart, sEnd, true, true);
                if (sTracks.failed) {
                    return scJsonResponse(false, "Could not add a free track for sequence without overwriting existing clips.");
                }
                var cV = sTracks.videoTrack;
                var cA = sTracks.audioTrack;
                try {
                    if (typeof seq.overwriteClip === "function") {
                        seq.overwriteClip(importedSeq.projectItem, playheadSeq, cV, cA);
                    } else {
                        seq.videoTracks[cV].overwriteClip(importedSeq.projectItem, playheadSeq.ticks);
                    }
                } catch (errInsert) {
                    seq.videoTracks[cV].overwriteClip(importedSeq.projectItem, playheadSeq.ticks);
                }
                scMakeTimelineCurrent();
                return scJsonResponse(true, "Added Sequence '" + importedSeq.name + "' to V" + (cV + 1));
            }
            scMakeTimelineCurrent();
            return scJsonResponse(true, "Imported '" + sourceFile.name + "' to Bin (" + prBin.name + ")");
        } catch (e) {
            return scJsonResponse(false, "Error importing project: " + e.toString());
        } finally {
            $._scSuppressHostEvents = prevSupPr;
            $._scLastDispatchedSig = "";
        }
    }

    var prevSuppressPlace = Boolean($._scSuppressHostEvents);
    $._scSuppressHostEvents = true;
    try {
        var f = sourceFile;
        if (footageSaveMode === "copy_to_project") {
            f = scResolveFootageFile(sourceFile, scGetProjectDir());
        }

        var normTarget = scNormalizePath(f.fsName);
        var isStillImg = scIsStillImageExtension(f.fsName);
        var isAudioOnly = scIsAudioOnlyExtension(f.fsName);
        var projectItem = scLookupPProItemFast(f.fsName, normTarget, null);
        if (!projectItem && !(rootBin && typeof rootBin.findItemsMatchingMediaPath === "function")) {
            projectItem = scLookupPProItemFast(f.fsName, normTarget, resolveTargetBin());
        }
        var itemExistedBefore = Boolean(projectItem);
        var savedItemIn = null;
        var savedItemOut = null;
        var savedItemInSec = 0;
        var savedItemOutSec = 0;
        var hasCachedItemInOut = false;
        var didMutateItemInOut = false;

        if (itemExistedBefore && !isStillImg) {
            try {
                var origIn = projectItem.getInPoint();
                var origOut = projectItem.getOutPoint();
                if (origIn && origIn.ticks !== undefined && origIn.seconds >= 0) {
                    savedItemIn = String(origIn.ticks);
                    savedItemInSec = Number(origIn.seconds);
                }
                if (origOut && origOut.ticks !== undefined && origOut.seconds > 0) {
                    savedItemOut = String(origOut.ticks);
                    savedItemOutSec = Number(origOut.seconds);
                }
                hasCachedItemInOut = true;
            } catch (eSavIO) {}
        }
        function restoreSavedItemInOut(pi) {
            if (!didMutateItemInOut || !pi || isStillImg) return;
            try {
                if (itemExistedBefore && savedItemIn !== null && typeof pi.setInPoint === "function") pi.setInPoint(savedItemIn, 4);
                else if (typeof pi.clearInPoint === "function") pi.clearInPoint();
                if (itemExistedBefore && savedItemOut !== null && typeof pi.setOutPoint === "function") pi.setOutPoint(savedItemOut, 4);
                else if (typeof pi.clearOutPoint === "function") pi.clearOutPoint();
            } catch (eRestIO) {}
        }

        if (!projectItem) {
            var impBin = resolveTargetBin();
            var prevBinCount = impBin && impBin.children ? impBin.children.numItems : 0;
            var importSuccess = app.project.importFiles([f.fsName], true, impBin, false);
            if (!importSuccess) {
                return scJsonResponse(false, "Premiere Pro failed to import file: " + f.fsName);
            }
            // Fast O(1) check of newly appended children in impBin before falling back to native lookup
            if (impBin && impBin.children) {
                for (var nc = prevBinCount; nc < impBin.children.numItems; nc++) {
                    var candNew = impBin.children[nc];
                    if (candNew && candNew.type !== 2) {
                        try {
                            if (scNormalizePath(candNew.getMediaPath()) === normTarget) {
                                projectItem = candNew;
                                break;
                            }
                        } catch (eCandN) {}
                    }
                }
            }
            if (!projectItem) {
                projectItem = scLookupPProItemFast(f.fsName, normTarget, impBin);
            }
        } else if (durationHintSec && durationHintSec > 0 && isAudioOnly) {
            try {
                var existingOutSec = hasCachedItemInOut ? savedItemOutSec : (projectItem.getOutPoint() ? Number(projectItem.getOutPoint().seconds) : 0);
                var existingInSec = hasCachedItemInOut ? savedItemInSec : (projectItem.getInPoint() ? Number(projectItem.getInPoint().seconds) : 0);
                var hasExistingCustomIn = Boolean(existingInSec > 0.001);
                if (existingOutSec > 0 && !hasExistingCustomIn && (durationHintSec - existingOutSec) > 0.25) {
                    projectItem.clearInPoint();
                    projectItem.clearOutPoint();
                    didMutateItemInOut = true;
                    hasCachedItemInOut = false;
                    var refreshedOut = projectItem.getOutPoint();
                    existingOutSec = refreshedOut ? Number(refreshedOut.seconds) : 0;
                    if (existingOutSec > 0 && (durationHintSec - existingOutSec) > 0.25) {
                        if (typeof projectItem.changeMediaPath === "function") {
                            projectItem.changeMediaPath(f.fsName, true);
                        }
                        projectItem.clearInPoint();
                        projectItem.clearOutPoint();
                        var afterRefreshOut = projectItem.getOutPoint();
                        if (afterRefreshOut && (durationHintSec - afterRefreshOut.seconds) > 0.25) {
                            var reimpBin = resolveTargetBin();
                            var prevCount2 = reimpBin.children.numItems;
                            app.project.importFiles([f.fsName], true, reimpBin, false);
                            for (var k = reimpBin.children.numItems - 1; k >= prevCount2; k--) {
                                var cand = reimpBin.children[k];
                                if (cand && cand.type !== 2) {
                                    try {
                                        if (scNormalizePath(cand.getMediaPath()) === normTarget && cand.getOutPoint().seconds > afterRefreshOut.seconds + 0.1) {
                                            projectItem = cand;
                                            itemExistedBefore = false;
                                            didMutateItemInOut = false;
                                            hasCachedItemInOut = false;
                                            break;
                                        }
                                    } catch (eCand) {}
                                }
                            }
                        }
                    }
                }
            } catch (eRefresh) {}
        }

        if (!projectItem) {
            return scJsonResponse(false, "Could not locate imported item in Premiere Pro project.");
        }

        if (!seq) {
            return scJsonResponse(true, "Imported to Bin (No active sequence open)");
        }

        var playhead = seq.getPlayerPosition();
        var startSec = playhead.seconds;
        var spd = (speedVal !== undefined && speedVal !== null && Number(speedVal) > 0) ? Number(speedVal) : 1.0;
        var rev = Boolean(reverseFlag);
        var volRatio = (volumeRatio !== undefined && volumeRatio !== null && !isNaN(Number(volumeRatio)))
            ? Math.max(0, Math.min(1, Number(volumeRatio)))
            : 1.0;
        var needVolumeAdjust = volRatio < 0.999;

        var clipDur = (durationHintSec && durationHintSec > 0) ? durationHintSec : 2.0;
        if (!isStillImg) {
            if (!itemExistedBefore && isAudioOnly && durationHintSec && durationHintSec > 0) {
                // Fresh audio import with known duration: avoid redundant clearInPoint/clearOutPoint DOM mutations
                clipDur = durationHintSec;
            } else {
                try {
                    var curInSec = hasCachedItemInOut ? savedItemInSec : 0;
                    var curOutSec = hasCachedItemInOut ? savedItemOutSec : 0;
                    if (!hasCachedItemInOut) {
                        var outPt0 = projectItem.getOutPoint();
                        var inPt0 = projectItem.getInPoint();
                        curInSec = inPt0 ? Number(inPt0.seconds) : 0;
                        curOutSec = outPt0 ? Number(outPt0.seconds) : 0;
                    }
                    var needsClear = false;
                    if (itemExistedBefore) {
                        if (curInSec > 0.001) {
                            needsClear = true;
                        } else if (durationHintSec && durationHintSec > 0) {
                            if (curOutSec > 0 && Math.abs(curOutSec - durationHintSec) > 0.02) needsClear = true;
                        } else {
                            // Unknown duration on re-used item: clear possible custom Source Monitor Out point
                            needsClear = true;
                        }
                    }
                    if (needsClear) {
                        projectItem.clearInPoint();
                        projectItem.clearOutPoint();
                        didMutateItemInOut = true;
                        var outPt = projectItem.getOutPoint();
                        var inPt = projectItem.getInPoint();
                        curOutSec = outPt ? Number(outPt.seconds) : 0;
                        curInSec = inPt ? Number(inPt.seconds) : 0;
                    }
                    if ((curOutSec - curInSec) > 0) {
                        clipDur = curOutSec - curInSec;
                    }
                } catch (e) {}
            }
        }

        var sourceDur = clipDur;
        if (isAudioOnly && spd > 0 && spd !== 1.0) {
            clipDur = clipDur / spd;
        }

        var endSec = startSec + clipDur;

        if (isAudioOnly) {
            var inR = (inRatio !== undefined && inRatio !== null && Number(inRatio) >= 0) ? Number(inRatio) : -1;
            var outR = (outRatio !== undefined && outRatio !== null && Number(outRatio) >= 0) ? Number(outRatio) : -1;
            var markerR = (markerRatio !== undefined && markerRatio !== null && Number(markerRatio) >= 0) ? Number(markerRatio) : -1;

            var fullDur = sourceDur;
            var timeScale = (spd > 0 && spd !== 1.0) ? spd : 1.0;
            var hasIn = (inR > 1e-6 && inR < 1 - 1e-6);
            var hasOut = (outR > 1e-6 && outR < 1 - 1e-6);
            var hasMarker = (markerR >= 0 && markerR <= 1);
            var effInSec = hasIn ? (inR * fullDur) : 0;
            var effOutSec = hasOut ? (outR * fullDur) : fullDur;
            if (effOutSec - effInSec < 0.000999) {
                effInSec = 0;
                effOutSec = fullDur;
                hasIn = false;
                hasOut = false;
            }
            var targetStartSec = startSec;
            var markerUsed = false;
            var usedMarkerSec = -1;
            if (hasMarker) {
                var markerSec = markerR * fullDur;
                var markerInsideRange = !(hasIn || hasOut) || (markerSec >= effInSec - 0.0001 && markerSec <= effOutSec + 0.0001);
                if (markerInsideRange) {
                    markerUsed = true;
                    usedMarkerSec = markerSec;
                    var syncOffset = (markerSec - effInSec) / timeScale;
                    if (syncOffset < 0) syncOffset = 0;
                    var maxSyncTimeline = (effOutSec - effInSec) / timeScale;
                    if (syncOffset > maxSyncTimeline) syncOffset = maxSyncTimeline;
                    var rawStartSec = startSec - syncOffset;
                    if (rawStartSec < 0) {
                        effInSec = effInSec + ((-rawStartSec) * timeScale);
                        if (effInSec > effOutSec - 0.001) effInSec = Math.max(0, effOutSec - 0.001);
                        hasIn = true;
                        targetStartSec = 0;
                    } else {
                        targetStartSec = rawStartSec;
                    }
                }
            }
            var placedDur = Math.max(0.001, effOutSec - effInSec);
            endSec = targetStartSec + Math.max(0.001, placedDur / timeScale);

            var placeTime = new Time();
            placeTime.seconds = targetStartSec;

            var audTracks = scFindOrAddTracks(seq, targetStartSec, endSec, false, true);
            var chosenTrackIndex = audTracks.audioTrack;

            var needSpeedOrRev = (Math.abs(spd - 1.0) > 0.001) || rev;
            var tempTrackIdx = -1;
            if (needSpeedOrRev && spd > 1.001 && placementMode !== "ripple") {
                var beforeTempNumA = seq.audioTracks.numTracks;
                if (scAddSequenceTracks(seq, 0, 1) && seq.audioTracks.numTracks > beforeTempNumA) {
                    tempTrackIdx = beforeTempNumA;
                }
            }

            var insertTrackIdx = (tempTrackIdx !== -1) ? tempTrackIdx : chosenTrackIndex;
            var targetTrack = seq.audioTracks[insertTrackIdx];

            try {
                if (hasIn) {
                    var tIn = new Time();
                    tIn.seconds = effInSec;
                    projectItem.setInPoint(tIn.ticks, 4);
                    didMutateItemInOut = true;
                }
                if (hasOut) {
                    var tOut = new Time();
                    tOut.seconds = effOutSec;
                    projectItem.setOutPoint(tOut.ticks, 4);
                    didMutateItemInOut = true;
                }

                if (markerUsed && usedMarkerSec >= 0) {
                    try {
                        if (typeof projectItem.getMarkers === "function") {
                            var pMarkers = projectItem.getMarkers();
                            if (pMarkers && typeof pMarkers.createMarker === "function") {
                                var hasSameMarker = false;
                                if (typeof pMarkers.getFirstMarker === "function" && typeof pMarkers.getNextMarker === "function") {
                                    var curM = pMarkers.getFirstMarker();
                                    var staleSC = [];
                                    while (curM) {
                                        var nextM = pMarkers.getNextMarker(curM);
                                        if (curM.comments === "Studio Composer") {
                                            if (curM.start && Math.abs(curM.start.seconds - usedMarkerSec) < 0.015) {
                                                hasSameMarker = true;
                                            } else {
                                                staleSC.push(curM);
                                            }
                                        }
                                        curM = nextM;
                                    }
                                    for (var sm = 0; sm < staleSC.length; sm++) {
                                        try { pMarkers.deleteMarker(staleSC[sm]); } catch (eDelM) {}
                                    }
                                }
                                if (!hasSameMarker) {
                                    var createdM = pMarkers.createMarker(usedMarkerSec);
                                    if (createdM) {
                                        createdM.comments = "Studio Composer";
                                        if (typeof createdM.setColorByIndex === "function") {
                                            try { createdM.setColorByIndex(0); } catch (eCol) {}
                                        }
                                    }
                                }
                            }
                        }
                    } catch (eMark) {}
                }

                if (placementMode === "ripple" && tempTrackIdx === -1) {
                    targetTrack.insertClip(projectItem, placeTime.ticks);
                } else {
                    targetTrack.overwriteClip(projectItem, placeTime.ticks);
                }

                restoreSavedItemInOut(projectItem);

                // O(1) hinted / O(log C) lookup on the known target track (avoids ~10x ITrack::GetTrackItems vector copies)
                var placedHintIdx = (tempTrackIdx !== -1) ? 0 : audTracks.audioInsertIdx;
                if (needSpeedOrRev || needVolumeAdjust) {
                    var placedAudHit = scFindClipOnTrackAtTime(targetTrack, targetStartSec, 0.05, null, null, placedHintIdx);
                    if (needSpeedOrRev && placedAudHit) {
                        var qeSeq = scGetQESequence();
                        if (qeSeq) {
                            var qeClip = scGetQEAudioClip(seq, qeSeq, insertTrackIdx, placedAudHit.clipIndex);
                            if (qeClip && typeof qeClip.setSpeed === "function") {
                                qeClip.setSpeed(spd, "", rev, false, false);
                                if (Math.abs(spd - 1.0) > 0.001) {
                                    qeClip.setSpeed(spd, "00;30;00;00", rev, false, false);
                                }
                            }
                            if (tempTrackIdx !== -1) {
                                var destQEPos = scGetQEAudioTrackPosition(seq, qeSeq, chosenTrackIndex);
                                var srcQEPos = scGetQEAudioTrackPosition(seq, qeSeq, tempTrackIdx);
                                if (qeClip && typeof qeClip.moveToTrack === "function" && destQEPos !== srcQEPos) {
                                    qeClip.moveToTrack(0, destQEPos - srcQEPos, "");
                                    if (typeof qeSeq.removeAudioTrack === "function") {
                                        qeSeq.removeAudioTrack(srcQEPos);
                                        tempTrackIdx = -1;
                                    }
                                    placedAudHit = scFindClipOnTrackAtTime(seq.audioTracks[chosenTrackIndex], targetStartSec, 0.05, null, null);
                                }
                            }
                        }
                    }
                    if (needVolumeAdjust && placedAudHit && placedAudHit.clip) {
                        scApplyClipVolume(placedAudHit.clip, volRatio);
                    }
                }
            } catch (eSpeed) {
                restoreSavedItemInOut(projectItem);
                if (tempTrackIdx !== -1) {
                    var qeClean = scGetQESequence();
                    if (qeClean && typeof qeClean.removeAudioTrack === "function") {
                        try {
                            qeClean.removeAudioTrack(scGetQEAudioTrackPosition(seq, qeClean, tempTrackIdx));
                        } catch (eClean) {}
                    }
                }
                return scJsonResponse(false, "Failed to insert audio clip: " + eSpeed.toString());
            }

            var seqFps = 30;
            try {
                if (seq.timebase && Number(seq.timebase) > 0) {
                    seqFps = 254016000000 / Number(seq.timebase);
                }
            } catch (eFps) {}

            return scJsonResponse(true, "Added to Audio Track A" + (chosenTrackIndex + 1), '"fps":' + seqFps.toFixed(4));
        } else {
            var hasAudio = false;
            try {
                if (!isStillImg) {
                    hasAudio = projectItem.getOutPoint(2).seconds > 0;
                }
            } catch (e) {}

            var vaTracks = scFindOrAddTracks(seq, startSec, endSec, true, hasAudio);
            if (vaTracks.failed) {
                restoreSavedItemInOut(projectItem);
                return scJsonResponse(false, "Could not add a free track without overwriting existing clips.");
            }
            var chosenVIndex = vaTracks.videoTrack;
            var chosenAIndex = vaTracks.audioTrack;

            if (hasAudio && typeof seq.overwriteClip === "function" && placementMode !== "ripple") {
                try {
                    seq.overwriteClip(projectItem, playhead, chosenVIndex, chosenAIndex);
                    restoreSavedItemInOut(projectItem);
                    if (needVolumeAdjust && seq.audioTracks[chosenAIndex]) {
                        var vAudHit = scFindClipOnTrackAtTime(seq.audioTracks[chosenAIndex], startSec, 0.05, null, null, vaTracks.audioInsertIdx);
                        if (vAudHit && vAudHit.clip) scApplyClipVolume(vAudHit.clip, volRatio);
                    }
                    return scJsonResponse(true, "Added to V" + (chosenVIndex + 1) + " / A" + (chosenAIndex + 1));
                } catch (e) {}
            }

            var targetVTrack = seq.videoTracks[chosenVIndex];
            if (placementMode === "ripple") {
                targetVTrack.insertClip(projectItem, playhead.ticks);
            } else {
                targetVTrack.overwriteClip(projectItem, playhead.ticks);
            }
            restoreSavedItemInOut(projectItem);
            if (hasAudio && needVolumeAdjust && seq.audioTracks) {
                var vAudHit2 = seq.audioTracks[chosenAIndex]
                    ? scFindClipOnTrackAtTime(seq.audioTracks[chosenAIndex], startSec, 0.05, null, null, vaTracks.audioInsertIdx)
                    : null;
                if (!vAudHit2 || !vAudHit2.clip || !scSameProjectItem(vAudHit2.clip.projectItem, projectItem)) {
                    vAudHit2 = null;
                    for (var at = 0; at < seq.audioTracks.numTracks; at++) {
                        if (at === chosenAIndex) continue;
                        var probeHit = scFindClipOnTrackAtTime(seq.audioTracks[at], startSec, 0.05, null, null);
                        if (probeHit && probeHit.clip && scSameProjectItem(probeHit.clip.projectItem, projectItem)) {
                            vAudHit2 = probeHit;
                            break;
                        }
                    }
                }
                if (vAudHit2 && vAudHit2.clip) scApplyClipVolume(vAudHit2.clip, volRatio);
            }

            return scJsonResponse(true, "Added to Video Track V" + (chosenVIndex + 1));
        }
    } finally {
        $._scSuppressHostEvents = prevSuppressPlace;
        $._scLastDispatchedSig = "";
    }
}

function scSameProjectItem(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    if (a.nodeId && b.nodeId && String(a.nodeId) === String(b.nodeId)) return true;
    return false;
}

function scFindOrCreateAeFolder(parentFolder, name) {
    if (!parentFolder || !app.project || !app.project.items) return null;
    for (var i = 1; i <= parentFolder.numItems; i++) {
        var it = parentFolder.item(i);
        if (it instanceof FolderItem && it.name === name) {
            return it;
        }
    }
    var created = app.project.items.addFolder(name);
    if (created && parentFolder !== app.project.rootFolder) {
        try { created.parentFolder = parentFolder; } catch (ePf) {}
    }
    return created;
}

function scFindPrimaryCompInFolder(folderItem, preferredName, isFontFlag) {
    if (!folderItem) return null;
    if (folderItem instanceof CompItem) return folderItem;
    var rootComps = [];
    var allComps = [];
    var walk = function (container, depth) {
        if (!container || typeof container.numItems !== "number") return;
        for (var i = 1; i <= container.numItems; i++) {
            var ch = container.item(i);
            if (ch instanceof CompItem) {
                if (depth === 0) rootComps.push(ch);
                allComps.push(ch);
            } else if (ch instanceof FolderItem) {
                walk(ch, depth + 1);
            }
        }
    };
    walk(folderItem, 0);

    var candidates = rootComps.length > 0 ? rootComps : allComps;
    if (candidates.length === 0) return null;

    var i;
    if (isFontFlag) {
        for (i = 0; i < candidates.length; i++) {
            if (String(candidates[i].name).toLowerCase() === "text") return candidates[i];
        }
    }
    if (preferredName) {
        var prefLower = String(preferredName).toLowerCase();
        for (i = 0; i < candidates.length; i++) {
            var cLower = String(candidates[i].name).toLowerCase();
            if (cLower === prefLower || cLower.indexOf(prefLower) !== -1 || prefLower.indexOf(cLower) !== -1) {
                return candidates[i];
            }
        }
    }
    for (i = 0; i < candidates.length; i++) {
        var nLow = String(candidates[i].name).toLowerCase();
        if (nLow !== "glyphs" && nLow !== "assets" && nLow.indexOf("pre-comp") === -1) {
            return candidates[i];
        }
    }
    return candidates[0];
}

function scAeResolveBlendingMode(modeName) {
    if (typeof BlendingMode === "undefined" || !modeName) return null;
    var m = String(modeName).toLowerCase();
    if (m === "screen" && BlendingMode.SCREEN !== undefined) return BlendingMode.SCREEN;
    if (m === "add" && BlendingMode.ADD !== undefined) return BlendingMode.ADD;
    if (m === "multiply" && BlendingMode.MULTIPLY !== undefined) return BlendingMode.MULTIPLY;
    if (m === "overlay" && BlendingMode.OVERLAY !== undefined) return BlendingMode.OVERLAY;
    if (m === "lighten" && BlendingMode.LIGHTEN !== undefined) return BlendingMode.LIGHTEN;
    if (m === "darken" && BlendingMode.DARKEN !== undefined) return BlendingMode.DARKEN;
    return null;
}

function scAeParseFractionSec(fracVal) {
    if (!fracVal) return 0;
    if (typeof fracVal === "number") return isFinite(fracVal) ? fracVal : 0;
    if (typeof fracVal === "object") {
        var num = Number(fracVal.num);
        var den = Number(fracVal.den);
        if (isFinite(num) && isFinite(den) && den > 0) return num / den;
    }
    return Number(fracVal) || 0;
}

function scPlaceAeTemplate(aepPath, metaJson, withAudioFlag, isFontFlag) {
    if (!app || !app.project) {
        return scJsonResponse(false, "No After Effects project is open.");
    }
    var comp = app.project.activeItem;
    if (!comp || !(comp instanceof CompItem)) {
        return scJsonResponse(false, "Please open a composition first.");
    }
    var tplFile = new File(aepPath);
    if (!tplFile.exists) {
        return scJsonResponse(false, "Template project not found: " + aepPath);
    }

    var meta = {};
    try { meta = metaJson ? JSON.parse(String(metaJson)) : {}; } catch (eM) { meta = {}; }
    var withAud = (withAudioFlag === undefined) ? true : Boolean(withAudioFlag);
    var isFont = Boolean(isFontFlag);

    app.beginUndoGroup("Add Asset - Studio Composer");
    try {
        var mainFolder = scFindOrCreateAeFolder(app.project.rootFolder, "Studio Composer");
        var tplFolder = scFindOrCreateAeFolder(mainFolder, "Templates");

        var io = new ImportOptions(tplFile);
        if (typeof ImportAsType !== "undefined" && ImportAsType.PROJECT !== undefined) {
            try {
                if (typeof io.canImportAs !== "function" || io.canImportAs(ImportAsType.PROJECT)) {
                    io.importAs = ImportAsType.PROJECT;
                }
            } catch (eIoType) {}
        }
        var imported = app.project.importFile(io);
        if (!imported) {
            return scJsonResponse(false, "Failed to import After Effects template: " + tplFile.name);
        }
        if (tplFolder) {
            try { imported.parentFolder = tplFolder; } catch (eMv) {}
        }

        var mainComp = (imported instanceof CompItem)
            ? imported
            : scFindPrimaryCompInFolder(imported, meta.compName || meta.name, isFont);
        if (!mainComp) {
            return scJsonResponse(false, "No composition found inside template: " + tplFile.name);
        }

        var layer = comp.layers.add(mainComp);
        if (meta.name) {
            try { layer.name = String(meta.name); } catch (eNm) {}
        }

        var cutSec = (meta.transitionInfo && meta.transitionInfo.cutTime)
            ? scAeParseFractionSec(meta.transitionInfo.cutTime)
            : (Number(meta.cutSec) > 0 ? Number(meta.cutSec) : 0);
        layer.startTime = (cutSec > 0) ? Math.max(0, comp.time - cutSec) : comp.time;

        var mw = Number(mainComp.width) || 0;
        var mh = Number(mainComp.height) || 0;
        if (mw > 0 && mh > 0 && (mw !== comp.width || mh !== comp.height)) {
            var isCover = Boolean(meta.transitionInfo || meta.isTransition);
            var scaleRatio = isCover
                ? Math.max(comp.width / mw, comp.height / mh)
                : Math.min(comp.width / mw, comp.height / mh);
            var pct = Math.round(scaleRatio * 10000) / 100;
            try {
                var trGrp = layer.property("ADBE Transform Group");
                var scProp = trGrp ? trGrp.property("ADBE Scale") : null;
                if (scProp && typeof scProp.setValue === "function") {
                    scProp.setValue([pct, pct]);
                }
            } catch (eSc) {}
        }

        if (meta.mogrtInfo && meta.mogrtInfo.meta && meta.mogrtInfo.meta.blendingMode) {
            var bm = scAeResolveBlendingMode(meta.mogrtInfo.meta.blendingMode);
            if (bm !== null) {
                try { layer.blendingMode = bm; } catch (eBm) {}
            }
        }

        var addFoot = meta.additionalFootage || [];
        if (withAud && addFoot.length > 0 && meta.mediaDir) {
            var packsFolder = scFindOrCreateAeFolder(mainFolder, "Packs");
            var assetsFolder = scFindOrCreateAeFolder(packsFolder, "Assets");
            var mediaBase = String(meta.mediaDir).replace(/[\\\/]+$/, "");
            for (var fi = 0; fi < addFoot.length; fi++) {
                var af = addFoot[fi];
                if (!af || !af.file) continue;
                var afPath = mediaBase + "/" + af.file;
                var afFile = new File(afPath);
                if (!afFile.exists) continue;
                var afNorm = scNormalizePath(afFile.fsName);
                var afItem = null;
                for (var pi = 1; pi <= app.project.numItems; pi++) {
                    var pit = app.project.item(pi);
                    if (pit instanceof FootageItem && pit.mainSource && pit.mainSource.file && scNormalizePath(pit.mainSource.file.fsName) === afNorm) {
                        afItem = pit;
                        break;
                    }
                }
                if (!afItem) {
                    afItem = app.project.importFile(new ImportOptions(afFile));
                    if (afItem && assetsFolder) {
                        try { afItem.parentFolder = assetsFolder; } catch (eApf) {}
                    }
                }
                if (afItem) {
                    var audLayer = comp.layers.add(afItem);
                    audLayer.startTime = layer.startTime + scAeParseFractionSec(af.startTime);
                    try { audLayer.moveAfter(layer); } catch (eOrd) {}
                }
            }
        }

        try {
            var prevSel = [];
            for (var s = 0; s < comp.selectedLayers.length; s++) {
                prevSel.push(comp.selectedLayers[s]);
            }
            for (var s2 = 0; s2 < prevSel.length; s2++) {
                prevSel[s2].selected = false;
            }
        } catch (eDesel) {}
        try { layer.selected = true; } catch (eSel) {}

        var outSig = scEditorCheckSelectionSig();
        return JSON.stringify({
            ok: true,
            message: "Added to Composition '" + comp.name + "'",
            layerName: String(layer.name || ""),
            sig: outSig
        });
    } catch (e) {
        return scJsonResponse(false, "After Effects template error: " + ((e && e.message) ? e.message : e.toString()));
    } finally {
        try { app.endUndoGroup(); } catch (eUndo) {}
    }
}

/* Insert asset into After Effects comp or project */
function scPlaceInAfterEffects(filePath, packName, placementMode, footageSaveMode, inRatio, outRatio, markerRatio, volumeRatio) {
    if (!app.project) {
        return scJsonResponse(false, "No After Effects project is open.");
    }

    var sourceFile = new File(filePath);
    if (!sourceFile.exists) {
        return scJsonResponse(false, "File not found on disk: " + filePath);
    }

    if (scIsFfxExtension(sourceFile.fsName)) {
        var ffxComp = app.project.activeItem;
        if (!ffxComp || !(ffxComp instanceof CompItem)) {
            return scJsonResponse(false, "Please open a composition first.");
        }
        var selLayers = ffxComp.selectedLayers;
        if (!selLayers || selLayers.length === 0) {
            return scJsonResponse(false, "Select a layer in your composition to apply this preset.");
        }
        app.beginUndoGroup("Apply Preset - Studio Composer");
        try {
            // AE's layer.applyPreset() acts on ALL selected layers at once; calling it once prevents N-times duplication
            selLayers[0].applyPreset(sourceFile);
            return JSON.stringify({
                ok: true,
                message: "Applied preset to " + selLayers.length + " layer(s)",
                sig: scEditorCheckSelectionSig()
            });
        } catch (eFfx) {
            return scJsonResponse(false, "Preset apply failed: " + ((eFfx && eFfx.message) ? eFfx.message : eFfx.toString()));
        } finally {
            try { app.endUndoGroup(); } catch (eUndoFfx) {}
        }
    }

    if (scIsAepExtension(sourceFile.fsName) || scIsPrprojExtension(sourceFile.fsName)) {
        var rawProjName = decodeURI(sourceFile.name).replace(/\.(aep|aet|prproj)$/i, "");
        return scPlaceAeTemplate(sourceFile.fsName, JSON.stringify({ name: rawProjName }), true, false);
    }

    var f = sourceFile;
    if (footageSaveMode === "copy_to_project") {
        f = scResolveFootageFile(sourceFile, scGetProjectDir());
    }

    app.beginUndoGroup("Add Asset - Studio Composer");
    try {
        var normTarget = scNormalizePath(f.fsName);
        var footageItem = null;
        var mainFolder = null;

        for (var i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (it instanceof FolderItem && it.name === "Studio Composer" && it.parentFolder === app.project.rootFolder) {
                mainFolder = it;
            }
            if (it instanceof FootageItem && it.mainSource && it.mainSource.file) {
                if (scNormalizePath(it.mainSource.file.fsName) === normTarget) {
                    footageItem = it;
                }
            }
        }

        if (!mainFolder) {
            mainFolder = app.project.items.addFolder("Studio Composer");
        }

        if (!footageItem) {
            var io = new ImportOptions(f);
            footageItem = app.project.importFile(io);
            if (footageItem) {
                footageItem.parentFolder = mainFolder;
            }
        }

        if (!footageItem) {
            return scJsonResponse(false, "Failed to import file into After Effects.");
        }

        var comp = app.project.activeItem;
        if (!comp || !(comp instanceof CompItem)) {
            return scJsonResponse(true, "Imported to Project (Open a composition to place on timeline)");
        }

        var targetItem = footageItem;
        if (footageItem instanceof FolderItem) {
            for (var cIdx = 1; cIdx <= footageItem.numItems; cIdx++) {
                if (footageItem.item(cIdx) instanceof CompItem) {
                    targetItem = footageItem.item(cIdx);
                    break;
                }
            }
        }

        var layer = comp.layers.add(targetItem);
        layer.startTime = comp.time;
        if (scIsAudioOnlyExtension(f.fsName) && layer.source && layer.source.duration > 0) {
            var aeDur = layer.source.duration;
            var aeInR = (inRatio !== undefined && inRatio !== null && Number(inRatio) >= 0) ? Number(inRatio) : -1;
            var aeOutR = (outRatio !== undefined && outRatio !== null && Number(outRatio) >= 0) ? Number(outRatio) : -1;
            var aeMarkerR = (markerRatio !== undefined && markerRatio !== null && Number(markerRatio) >= 0) ? Number(markerRatio) : -1;
            var aeHasIn = (aeInR > 1e-6 && aeInR < 1 - 1e-6);
            var aeHasOut = (aeOutR > 1e-6 && aeOutR < 1 - 1e-6);
            var aeInSec = aeHasIn ? (aeInR * aeDur) : 0;
            var aeOutSec = aeHasOut ? (aeOutR * aeDur) : aeDur;
            if (aeOutSec - aeInSec >= 0.000999) {
                var aeHasMarker = (aeMarkerR >= 0 && aeMarkerR <= 1);
                var aeMarkerSec = aeHasMarker ? (aeMarkerR * aeDur) : -1;
                var aeUseMarker = aeHasMarker && (!(aeHasIn || aeHasOut) || (aeMarkerSec >= aeInSec - 0.0001 && aeMarkerSec <= aeOutSec + 0.0001));
                if (aeUseMarker) {
                    layer.startTime = comp.time - aeMarkerSec;
                } else if (aeHasIn) {
                    layer.startTime = comp.time - aeInSec;
                }
                if (aeHasIn) layer.inPoint = layer.startTime + aeInSec;
                if (aeHasOut) layer.outPoint = layer.startTime + aeOutSec;
                if (aeUseMarker) {
                    try {
                        if (layer.marker && typeof layer.marker.setValueAtTime === "function" && typeof MarkerValue === "function") {
                            layer.marker.setValueAtTime(layer.startTime + aeMarkerSec, new MarkerValue(""));
                        }
                    } catch (eAeM) {}
                }
            }
            var aeVol = (volumeRatio !== undefined && volumeRatio !== null && !isNaN(Number(volumeRatio)))
                ? Math.max(0, Math.min(1, Number(volumeRatio)))
                : 1.0;
            if (aeVol < 0.999) {
                try {
                    var audioGrp = layer.property("ADBE Audio Group");
                    var audioLvl = audioGrp ? audioGrp.property("ADBE Audio Levels") : null;
                    if (audioLvl && typeof audioLvl.setValue === "function") {
                        var dbVal = aeVol <= 0.0001 ? -192 : (20 * Math.log(aeVol) / Math.LN10);
                        audioLvl.setValue([dbVal, dbVal]);
                    }
                } catch (eAeVol) {}
            }
        }

        return scJsonResponse(true, "Added to Composition '" + comp.name + "' at playhead");
    } catch (e) {
        return scJsonResponse(false, "After Effects error: " + e.toString());
    } finally {
        try { app.endUndoGroup(); } catch (eUndoAe) {}
    }
}

/* Unified entry point called from CEP panel */
function scPlaceAsset(filePath, packName, placementMode, durationHintSec, footageSaveMode, speedVal, reverseFlag, volumeRatio, inRatio, outRatio, markerRatio) {
    try {
        var saveMode = footageSaveMode || "link_original";
        if (scIsAudioOnlyExtension(filePath)) {
            saveMode = "link_original";
        }
        var spd = (speedVal !== undefined && speedVal !== null && Number(speedVal) > 0) ? Number(speedVal) : 1.0;
        var rev = Boolean(reverseFlag);
        var vol = (volumeRatio !== undefined && volumeRatio !== null && !isNaN(Number(volumeRatio))) ? Number(volumeRatio) : 1.0;
        var inR = (inRatio !== undefined && inRatio !== null) ? Number(inRatio) : -1;
        var outR = (outRatio !== undefined && outRatio !== null) ? Number(outRatio) : -1;
        var markerR = (markerRatio !== undefined && markerRatio !== null) ? Number(markerRatio) : -1;
        if (typeof app !== "undefined" && app.project && typeof app.project.importFiles === "function") {
            return scPlaceInPremiere(filePath, packName, placementMode, Number(durationHintSec) || 0, saveMode, spd, rev, vol, inR, outR, markerR);
        } else if (typeof app !== "undefined" && app.project && typeof app.project.importFile === "function") {
            return scPlaceInAfterEffects(filePath, packName, placementMode, saveMode, inR, outR, markerR, vol);
        } else {
            return scJsonResponse(false, "Unsupported host application.");
        }
    } catch (e) {
        return scJsonResponse(false, "Host script exception: " + e.toString());
    }
}

/* ================= EDIT TAB BRIDGE (Studio Composer property-tree editor) ================= */
function scEditorGetEditor() {
    if (scIsAfterEffectsHost()) return null;
    var sc = scEnsurePlugin();
    if (!sc || !sc.raw || !sc.raw.editor) return null;
    return sc.raw.editor;
}

/* Native After Effects Property Tree Inspector for Essential Properties, Text, and Effects */
function scAeMapPropertyType(prop, parentMatchName) {
    if (!prop) return null;
    var pvt = prop.propertyValueType;
    if (typeof PropertyValueType !== "undefined") {
        if (pvt === PropertyValueType.NO_VALUE || pvt === PropertyValueType.CUSTOM_VALUE || pvt === PropertyValueType.MARKER || pvt === PropertyValueType.SHAPE || pvt === PropertyValueType.LAYER_INDEX || pvt === PropertyValueType.MASK_INDEX) {
            return null;
        }
        if (pvt === PropertyValueType.TEXT_DOCUMENT) return "Text";
        if (pvt === PropertyValueType.COLOR) return "Color";
        if (pvt === PropertyValueType.TwoD || pvt === PropertyValueType.TwoD_SPATIAL || pvt === PropertyValueType.ThreeD || pvt === PropertyValueType.ThreeD_SPATIAL) {
            return "Point";
        }
    }
    var mn = String(prop.matchName || "");
    var pmn = String(parentMatchName || "");
    var nm = String(prop.name || "");
    if (mn === "ADBE Text Document") return "Text";
    if (mn.indexOf("Color") !== -1 || pmn === "ADBE Color Control" || /Color/i.test(nm) && (prop.value instanceof Array && prop.value.length >= 3)) return "Color";
    if (pmn === "ADBE Point Control" || pmn === "ADBE Point3D Control") return "Point";
    if (pmn === "ADBE Checkbox Control" || (mn.indexOf("Checkbox") !== -1)) return "Checkbox";
    if (pmn === "ADBE Angle Control" || /Angle|Rotation/i.test(nm)) return "Angle";
    return "Slider";
}

function scAeBuildPropNode(comp, layer, rootMatchName, pathIndices, prop, parentMatchName, counterObj) {
    if (!prop) return null;
    var pt = prop.propertyType;
    if (typeof PropertyType !== "undefined" && (pt === PropertyType.INDEXED_GROUP || pt === PropertyType.NAMED_GROUP)) {
        var groupChildren = [];
        for (var i = 1; i <= prop.numProperties; i++) {
            var ch = prop.property(i);
            var nextPath = pathIndices.slice(0);
            nextPath.push(i);
            var childNode = scAeBuildPropNode(comp, layer, rootMatchName, nextPath, ch, prop.matchName || parentMatchName, counterObj);
            if (childNode) groupChildren.push(childNode);
        }
        if (groupChildren.length === 0) return null;
        return {
            type: "group",
            name: String(prop.name || "Group"),
            children: groupChildren
        };
    }

    var vt = scAeMapPropertyType(prop, parentMatchName);
    if (!vt) return null;
    var rawVal;
    try { rawVal = prop.value; } catch (eVal) { return null; }

    var serializedVal = rawVal;
    var pDef = {};
    if (vt === "Text") {
        serializedVal = { text: (rawVal && rawVal.text !== undefined) ? String(rawVal.text) : String(rawVal || "") };
    } else if (vt === "Color") {
        serializedVal = (rawVal instanceof Array)
            ? [Number(rawVal[0]) || 0, Number(rawVal[1]) || 0, Number(rawVal[2]) || 0]
            : [1, 1, 1];
    } else if (vt === "Point") {
        serializedVal = (rawVal instanceof Array)
            ? [Number(rawVal[0]) || 0, Number(rawVal[1]) || 0]
            : [0, 0];
    } else if (vt === "Checkbox") {
        serializedVal = Boolean(Number(rawVal) >= 0.5 || rawVal === true);
    } else {
        serializedVal = Number(rawVal) || 0;
        if (prop.hasMin) pDef.sliderMin = Number(prop.minValue);
        if (prop.hasMax) pDef.sliderMax = Number(prop.maxValue);
    }

    counterObj.n += 1;
    var propId = "ae_" + counterObj.gen + "_" + counterObj.n;
    $._scAePropMap[propId] = {
        compId: comp.id,
        layerIndex: layer.index,
        rootMatchName: rootMatchName,
        pathIndices: pathIndices.slice(0),
        valueType: vt,
        is3D: Boolean(vt === "Point" && rawVal instanceof Array && rawVal.length >= 3)
    };

    return {
        type: "property",
        name: String(prop.name || "Property"),
        property: {
            id: propId,
            name: String(prop.name || "Property"),
            valueType: vt,
            value: serializedVal,
            def: pDef,
            resetSupported: false
        }
    };
}

function scAeCollectLayerState() {
    if (!app || !app.project) return null;
    var comp = app.project.activeItem;
    if (!comp || !(comp instanceof CompItem)) return null;
    var sel = comp.selectedLayers;
    if (!sel || sel.length === 0) return null;
    var layer = sel[0];

    $._scAePropMap = {};
    $._scAePropGen = ($._scAePropGen || 0) + 1;
    var counterObj = { n: 0, gen: $._scAePropGen };
    var sections = [];
    var i;

    try {
        var ess = layer.property("ADBE Layer Overrides");
        if (ess && ess.numProperties > 0) {
            var essChildren = [];
            for (i = 1; i <= ess.numProperties; i++) {
                var ep = ess.property(i);
                var en = scAeBuildPropNode(comp, layer, "ADBE Layer Overrides", [i], ep, "ADBE Layer Overrides", counterObj);
                if (en) essChildren.push(en);
            }
            if (essChildren.length > 0) {
                sections.push({ type: "section", name: "Essential Properties", expanded: true, children: essChildren });
            }
        }
    } catch (eEss) {}

    try {
        if (typeof TextLayer !== "undefined" && layer instanceof TextLayer) {
            var tp = layer.property("ADBE Text Properties");
            var td = tp ? tp.property("ADBE Text Document") : null;
            if (td) {
                var tn = scAeBuildPropNode(comp, layer, "ADBE Text Properties", ["ADBE Text Document"], td, "ADBE Text Properties", counterObj);
                if (tn) {
                    sections.push({ type: "section", name: "Text", expanded: true, children: [tn] });
                }
            }
        }
    } catch (eTxt) {}

    try {
        var fx = layer.property("ADBE Effect Parade");
        if (fx && fx.numProperties > 0) {
            var fxChildren = [];
            for (i = 1; i <= fx.numProperties; i++) {
                var eff = fx.property(i);
                var fxNode = scAeBuildPropNode(comp, layer, "ADBE Effect Parade", [i], eff, eff ? eff.matchName : "", counterObj);
                if (fxNode) fxChildren.push(fxNode);
            }
            if (fxChildren.length > 0) {
                sections.push({ type: "section", name: "Effects", expanded: true, children: fxChildren });
            }
        }
    } catch (eFx) {}

    var sig = scEditorCheckSelectionSig();
    return {
        numSelectedLayers: sel.length,
        selectedLayerName: String(layer.name || "Layer"),
        wantsRevealEditTab: sections.length > 0,
        instanceId: sig,
        propertyTree: {
            type: "root",
            name: "Root",
            children: sections
        }
    };
}

function scAeResolveMappedProp(meta) {
    if (!meta || !app || !app.project) return { comp: null, prop: null };
    var comp = app.project.activeItem;
    if (!comp || !(comp instanceof CompItem) || comp.id !== meta.compId) return { comp: null, prop: null };
    var layer = null;
    try { layer = comp.layer(meta.layerIndex); } catch (eL) { layer = null; }
    if (!layer) return { comp: comp, prop: null };
    var cur = layer.property(meta.rootMatchName);
    for (var i = 0; cur && i < meta.pathIndices.length; i++) {
        cur = cur.property(meta.pathIndices[i]);
    }
    return { comp: comp, prop: cur };
}

/* Single-pass Premiere selection inspector: identity-only sig (no start.ticks) + tlSel + editability pre-check */
function scInspectPremiereSelection() {
    var out = {
        sig: "",
        tlSel: { hasSelection: false, hasNestedSeq: false, count: 0 },
        hasEditable: false,
        editableCount: 0,
        missingAegPaths: []
    };
    try {
        if (scIsAfterEffectsHost() || !app || !app.project || !app.project.activeSequence) {
            return out;
        }
        var seq = app.project.activeSequence;
        var sel = seq.getSelection();
        if (!sel || sel.length === 0) return out;
        out.tlSel.hasSelection = true;
        out.tlSel.count = sel.length;
        var seqKey = String(seq.sequenceID || seq.id || "");
        var idParts = [];
        var nestedCount = 0;
        var hasNonNested = false;
        var seenAeg = {};
        var mgtProbes = 0;
        for (var i = 0; i < sel.length; i++) {
            var c = sel[i];
            if (!c) continue;
            idParts.push(String(c.nodeId || c.name || i));
            var pi = c.projectItem;
            if (!hasNonNested && pi && typeof pi.isSequence === "function" && pi.isSequence()) {
                nestedCount++;
                continue;
            }
            hasNonNested = true;
            if (!pi || c.mediaType === "Audio") continue;
            // Cap non-audio probes once >8 editable MOGRTs are confirmed or after 64 video probes (e.g. Ctrl+A)
            if (out.editableCount > 8 || (sel.length > 8 && mgtProbes >= 64)) continue;
            mgtProbes++;
            var mp = "";
            try { mp = String(pi.getMediaPath() || ""); } catch (eMp) { mp = ""; }
            if (mp && /\.aegraphic$/i.test(mp) && typeof c.getMGTComponent === "function" && c.getMGTComponent()) {
                out.hasEditable = true;
                out.editableCount++;
                var aegKey = scNormAegPath(mp);
                if (!$._scGraphicParamsCache[aegKey] && !seenAeg[aegKey]) {
                    seenAeg[aegKey] = true;
                    out.missingAegPaths.push(mp);
                }
            }
        }
        out.tlSel.hasNestedSeq = (nestedCount > 0 && !hasNonNested);
        out.sig = seqKey + "|" + idParts.join(",");
    } catch (e) {}
    return out;
}

/* Fast state capture: skips sc-browser-ppro bridge for non-editable clips and reuses warm state via editorGeneration */
function scEditorCaptureStateObj(forceRebuild, precomputedInfo) {
    if (scIsAfterEffectsHost()) {
        return scAeCollectLayerState();
    }
    var info = (precomputedInfo && typeof precomputedInfo === "object") ? precomputedInfo : scInspectPremiereSelection();
    if (!info.sig || !info.hasEditable) {
        $._scLastBuiltSig = "";
        return null;
    }
    var ed = scEditorGetEditor();
    if (!ed) return null;
    var curGen = (ed.editor && ed.editor.editorGeneration !== undefined) ? ed.editor.editorGeneration : null;
    var st = null;
    if (!forceRebuild && !$._scEditorDirty && info.sig === $._scLastBuiltSig && curGen !== null && curGen === $._scLastEditorGen) {
        try { st = ed.getSerializedState(); } catch (eCached) { st = null; }
        if (st && st.numSelectedLayers > 0 && st.propertyTree) {
            return st;
        }
    }
    if (ed.editor) {
        try {
            if (forceRebuild && typeof ed.editor.rebuildSelectionEditor === "function") {
                ed.editor.rebuildSelectionEditor();
            } else if (typeof ed.editor.updateSelectionEditor === "function") {
                ed.editor.updateSelectionEditor();
            }
            $._scEditorDirty = false;
        } catch (eUpd) {}
    }
    try {
        st = ed.getSerializedState();
    } catch (eSer) {
        st = {
            hasError: true,
            errorMessage: (eSer && eSer.message) ? String(eSer.message) : String(eSer),
            numSelectedLayers: info.editableCount,
            selectedLayerName: "",
            wantsRevealEditTab: true,
            propertyTree: null
        };
    }
    $._scLastBuiltSig = info.sig;
    $._scLastEditorGen = (ed.editor && ed.editor.editorGeneration !== undefined) ? ed.editor.editorGeneration : null;
    return st;
}

/* Returns {ok, state}. state is null/numSelectedLayers=0 when nothing editable is selected. */
function scEditorGetState(forceRebuild) {
    try {
        if (scIsAfterEffectsHost()) {
            return JSON.stringify({ ok: true, state: scAeCollectLayerState() });
        }
        // Defer loading sc-browser-ppro.jsx / QE until an editable .aegraphic clip is actually selected
        var st = scEditorCaptureStateObj(Boolean(forceRebuild));
        return JSON.stringify({ ok: true, state: st });
    } catch (e) {
        return scJsonResponse(false, "Editor error: " + e.toString());
    }
}

function scEditorSetValue(propId, valueJson, relative, undoGroupId, propNameHint, liveDrag) {
    try {
        if (scIsAfterEffectsHost()) {
            var meta = $._scAePropMap ? $._scAePropMap[String(propId)] : null;
            var resolved = scAeResolveMappedProp(meta);
            if (!resolved.prop) return scJsonResponse(false, "AE property not found");
            var aeVal = JSON.parse(valueJson);
            var targetProp = resolved.prop;
            var nextVal = aeVal;
            if (meta.valueType === "Text") {
                var td = targetProp.value;
                var txtStr = (aeVal && typeof aeVal === "object" && aeVal.text !== undefined) ? String(aeVal.text) : String(aeVal || "");
                if (td && typeof td === "object" && "text" in td) {
                    td.text = txtStr;
                    nextVal = td;
                } else {
                    nextVal = txtStr;
                }
            } else if (meta.valueType === "Checkbox") {
                nextVal = aeVal ? 1 : 0;
            } else if (meta.valueType === "Color") {
                nextVal = [Number(aeVal[0]) || 0, Number(aeVal[1]) || 0, Number(aeVal[2]) || 0, 1];
            } else if (meta.valueType === "Point") {
                if (meta.is3D) {
                    var curV = targetProp.value;
                    var curZ = (curV instanceof Array && curV.length >= 3) ? (Number(curV[2]) || 0) : 0;
                    nextVal = [Number(aeVal[0]) || 0, Number(aeVal[1]) || 0, (aeVal.length >= 3 && aeVal[2] !== undefined) ? (Number(aeVal[2]) || 0) : curZ];
                } else {
                    nextVal = [Number(aeVal[0]) || 0, Number(aeVal[1]) || 0];
                }
            } else {
                nextVal = Number(aeVal);
            }
            app.beginUndoGroup("Edit Property - Studio Composer");
            try {
                if (targetProp.numKeys > 0 && resolved.comp) {
                    targetProp.setValueAtTime(resolved.comp.time, nextVal);
                } else {
                    targetProp.setValue(nextVal);
                }
                var aeActual = null;
                try {
                    if (meta.valueType === "Slider" || meta.valueType === "Angle" || meta.valueType === "Time") {
                        aeActual = Number(targetProp.value);
                    }
                } catch (eActAe) {}
                return JSON.stringify({ ok: true, message: "OK", actualValue: aeActual });
            } catch (eAeSet) {
                return scJsonResponse(false, (eAeSet && eAeSet.message) ? eAeSet.message : eAeSet.toString());
            } finally {
                try { app.endUndoGroup(); } catch (eUndoSet) {}
            }
        }

        var ed = scEditorGetEditor();
        if (!ed) return scJsonResponse(false, "Editor bridge unavailable");
        var v = JSON.parse(valueJson);
        var targetId = String(propId);
        var skipUpd = Boolean(liveDrag);
        var prevSupEdit = Boolean($._scSuppressHostEvents);
        if (skipUpd) $._scSuppressHostEvents = true;
        try {
            ed.setPropertyValue(targetId, v, Boolean(relative), undoGroupId ? String(undoGroupId) : null, skipUpd);
        } finally {
            if (skipUpd) $._scSuppressHostEvents = prevSupEdit;
        }
        $._scEditorDirty = skipUpd;
        var actualVal = null;
        if (!skipUpd && ed.editor && typeof ed.editor.getProperty === "function") {
            try {
                var pObj = ed.editor.getProperty(targetId);
                if (pObj && typeof pObj.getValue === "function") {
                    actualVal = pObj.getValue();
                }
            } catch (eReadAct) {}
        }
        return JSON.stringify({ ok: true, message: "OK", actualValue: actualVal });
    } catch (e) {
        return scJsonResponse(false, (e && e.message) ? e.message : e.toString());
    }
}

function scEditorEndUndoGroup(undoGroupId) {
    try {
        if (scIsAfterEffectsHost() || !undoGroupId) return '{"ok":true}';
        var ed = scEditorGetEditor();
        if (ed && typeof ed.endUndoGroup === "function") {
            ed.endUndoGroup(String(undoGroupId));
        }
        return '{"ok":true}';
    } catch (e) {
        return '{"ok":true}';
    }
}

function scEditorReset(propId) {
    try {
        if (scIsAfterEffectsHost()) {
            return scJsonResponse(true, "OK");
        }
        var ed = scEditorGetEditor();
        if (!ed) return scJsonResponse(false, "Editor bridge unavailable");
        ed.resetPropertyValue(String(propId));
        return scJsonResponse(true, "OK");
    } catch (e) {
        return scJsonResponse(false, (e && e.message) ? e.message : e.toString());
    }
}

function scEditorCheckSelectionSig() {
    try {
        if (!app.project) return "";
        if (scIsAfterEffectsHost()) {
            var aeComp = app.project.activeItem;
            if (!aeComp || !(aeComp instanceof CompItem)) return "";
            var aeSel = aeComp.selectedLayers;
            if (!aeSel || aeSel.length === 0) return "";
            var aeParts = [];
            for (var k = 0; k < aeSel.length; k++) {
                aeParts.push(aeComp.id + ":" + aeSel[k].index + ":" + aeSel[k].name);
            }
            return aeParts.join("|");
        }
        return scInspectPremiereSelection().sig;
    } catch (e) {
        return "";
    }
}

function scDispatchSelectionChanged() {
    try {
        if ($._scSuppressHostEvents) return;
        if (typeof CSXSEvent === "undefined") {
            try { new ExternalObject("lib:PlugPlugExternalObject"); } catch (e0) {}
        }
        if (typeof CSXSEvent !== "undefined") {
            var info = scInspectPremiereSelection();
            if (info.sig === $._scLastDispatchedSig) return;
            $._scLastDispatchedSig = info.sig;
            var ev = new CSXSEvent();
            ev.type = "com.studio.sc.TimelineSelectionChanged";
            ev.scope = "APPLICATION";
            if (!info.sig || !info.hasEditable) {
                $._scLastBuiltSig = "";
                ev.data = JSON.stringify({ sig: info.sig, state: null, tlSel: info.tlSel });
            } else if (info.missingAegPaths.length > 0) {
                ev.data = JSON.stringify({ sig: info.sig, state: null, missingAegPaths: info.missingAegPaths, tlSel: info.tlSel });
            } else {
                ev.data = JSON.stringify({ sig: info.sig, state: scEditorCaptureStateObj(false, info), tlSel: info.tlSel });
            }
            ev.dispatch();
        }
    } catch (e) {}
}

function scRegisterSelectionPushListener() {
    try {
        // Clear any stranded suppression flag after a panel reload mid-operation
        $._scSuppressHostEvents = false;
        if (scIsAfterEffectsHost()) {
            return '{"ok":true,"host":"AEFT"}';
        }
        if (typeof app !== "undefined" && typeof app.addEventListener === "function") {
            if ($._scSelectionPushBound && $._scSelectionPushHandler === scDispatchSelectionChanged) {
                return '{"ok":true}';
            }
            if ($._scSelectionPushHandler && typeof app.removeEventListener === "function") {
                try { app.removeEventListener("onActiveSequenceSelectionChanged", $._scSelectionPushHandler); } catch (eRm1) {}
                try { app.removeEventListener("onSequenceActivated", $._scSelectionPushHandler); } catch (eRm2) {}
            }
            $._scSelectionPushHandler = scDispatchSelectionChanged;
            $._scSelectionPushBound = true;
            app.addEventListener("onActiveSequenceSelectionChanged", scDispatchSelectionChanged);
            app.addEventListener("onSequenceActivated", scDispatchSelectionChanged);
            return '{"ok":true}';
        }
    } catch (e) {}
    return '{"ok":false}';
}

function scEditorAction(propId, action, paramsJson) {
    try {
        var ed = scEditorGetEditor();
        if (!ed) return scJsonResponse(false, "Editor bridge unavailable");
        var p = paramsJson ? JSON.parse(paramsJson) : {};
        var r = ed.callPropertyAction(String(propId), String(action), p);
        var actualVal = null;
        if (String(action) === "alignToPlayhead" && ed.editor && typeof ed.editor.getProperty === "function") {
            try {
                var pObj = ed.editor.getProperty(String(propId));
                if (pObj && typeof pObj.getValue === "function") {
                    actualVal = pObj.getValue();
                }
            } catch (eActAlign) {}
        }
        return JSON.stringify({ ok: true, result: (r === undefined ? null : r), actualValue: actualVal });
    } catch (e) {
        return scJsonResponse(false, (e && e.message) ? e.message : e.toString());
    }
}

/* ================= CLIPBOARD FRAME COPY & IMAGE PASTE ================= */

function scGetStillImageDefaultDuration(seq) {
    var fallback = 5;
    try {
        if (typeof app !== "undefined" && app && app.properties && typeof app.properties.getProperty === "function") {
            var rawUnit = app.properties.getProperty("BE.Prefs.StillImages.DurationUnit");
            var unit = (rawUnit !== undefined && rawUnit !== null && rawUnit !== "") ? String(rawUnit) : "1";
            if (unit === "1") {
                var sec = parseFloat(String(app.properties.getProperty("BE.Prefs.StillImages.DurationInSeconds")));
                if (isFinite(sec) && sec > 0) return sec;
            } else {
                var frames = parseFloat(String(app.properties.getProperty("BE.Prefs.StillImages.Duration")));
                if (isFinite(frames) && frames > 0) {
                    try {
                        var s = seq && typeof seq.getSettings === "function" ? seq.getSettings() : null;
                        if (s && s.videoFrameRate && s.videoFrameRate.seconds > 0) {
                            return frames * s.videoFrameRate.seconds;
                        }
                    } catch (eS) {}
                    return frames / 30;
                }
            }
        }
    } catch (e) {}
    return fallback;
}

function scResolveActivePProSequence() {
    if (!app.project) return null;
    if (app.project.activeSequence) return app.project.activeSequence;
    try {
        var seqs = app.project.sequences;
        var count = seqs ? (seqs.numSequences || seqs.numItems || seqs.length || 0) : 0;
        for (var i = 0; i < count; i++) {
            var candidate = seqs[i];
            if (candidate && candidate.sequenceID && app.project.openSequence(candidate.sequenceID)) {
                return app.project.activeSequence;
            }
        }
    } catch (e) {}
    return null;
}

function scTempPngBase() {
    var sep = ($.os && $.os.indexOf("Windows") !== -1) ? "\\" : "/";
    var tmp = Folder.temp;
    if (!tmp.exists) tmp.create();
    var id = String(Math.floor(Math.random() * 1000000)) + "_" + String(new Date().getTime());
    return tmp.fsName + sep + "sc_frame_" + id;
}

function scCopyCurrentFrame(eprPresetPath, preferEprFlag, copySelectedOnlyFlag) {
    try {
        if (typeof app === "undefined" || !app.project) {
            return scJsonResponse(false, "No open project.");
        }
        var preferEpr = Boolean(preferEprFlag);
        var copySelectedOnly = Boolean(copySelectedOnlyFlag);

        /* Premiere Pro */
        if (app.project.rootItem) {
            var seq = scResolveActivePProSequence();
            if (!seq) {
                return scJsonResponse(false, "Open a sequence to copy a frame.");
            }
            var tempBase = scTempPngBase();
            var qeErrMsg = "";

            var tryQeExport = function () {
                try {
                    var qeSeq = scGetQESequence();
                    if (qeSeq && qeSeq.CTI && qeSeq.CTI.timecode && typeof qeSeq.exportFramePNG === "function") {
                        var nativeBase = new File(tempBase).fsName;
                        var started = qeSeq.exportFramePNG(qeSeq.CTI.timecode, nativeBase);
                        if (started !== false) {
                            return scJsonResponse(true, "Exported frame", '"path":"' + scEscapeJsonString(nativeBase + ".png") + '","strategy":"qe"');
                        }
                        qeErrMsg = "exportFramePNG returned false";
                    } else {
                        qeErrMsg = "QE exportFramePNG unavailable";
                    }
                } catch (eQe) {
                    qeErrMsg = eQe.toString();
                }
                return null;
            };

            var tryEprExport = function () {
                if (eprPresetPath && typeof seq.exportAsMediaDirect === "function") {
                    var presetFile = new File(eprPresetPath);
                    if (presetFile.exists) {
                        var origIn = parseFloat(String(seq.getInPoint()));
                        var origOut = parseFloat(String(seq.getOutPoint()));
                        var outDir = new Folder(tempBase + "_epr");
                        if (!outDir.exists) outDir.create();
                        var sep = ($.os && $.os.indexOf("Windows") !== -1) ? "\\" : "/";
                        var expectedPath = new File(outDir.fsName + sep + "frame.png").fsName;
                        try {
                            var pos = seq.getPlayerPosition();
                            var settings = seq.getSettings();
                            var curTicks = parseInt(String(pos.ticks), 10);
                            var frameTicks = parseInt(String(settings.videoFrameRate.ticks), 10);
                            var frameIdx = Math.max(0, Math.round(curTicks / frameTicks));
                            var inT = new Time();
                            inT.ticks = String(frameIdx * frameTicks);
                            var outT = new Time();
                            outT.ticks = String((frameIdx + 1) * frameTicks);
                            seq.setInPoint(inT.seconds);
                            seq.setOutPoint(outT.seconds);
                            var resEpr = seq.exportAsMediaDirect(expectedPath, presetFile.fsName, 1);
                            if (resEpr && String(resEpr).indexOf("error") === -1) {
                                return scJsonResponse(
                                    true,
                                    "Exported frame via EPR",
                                    '"outputDirectory":"' + scEscapeJsonString(outDir.fsName) + '","expectedPath":"' + scEscapeJsonString(expectedPath) + '","strategy":"epr"'
                                );
                            }
                        } finally {
                            try {
                                if (isFinite(origIn)) seq.setInPoint(origIn);
                                if (isFinite(origOut)) seq.setOutPoint(origOut);
                            } catch (eRest) {}
                        }
                    }
                }
                return null;
            };

            var firstRes = preferEpr ? tryEprExport() : tryQeExport();
            if (firstRes) return firstRes;
            var secondRes = preferEpr ? tryQeExport() : tryEprExport();
            if (secondRes) return secondRes;
            return scJsonResponse(false, "Could not export current frame (" + (qeErrMsg || "EPR failed") + ")");
        }

        /* After Effects */
        if (app.project.rootFolder) {
            if (!(app.project.activeItem instanceof CompItem) && app.activeViewer && app.activeViewer.setActive) {
                app.activeViewer.setActive();
            }
            var comp = app.project.activeItem;
            if (!comp || !(comp instanceof CompItem)) {
                return scJsonResponse(false, "Open a composition to copy a frame.");
            }
            var aePng = new File(scTempPngBase() + ".png");
            var hiddenLayers = [];
            if (copySelectedOnly && comp.selectedLayers && comp.selectedLayers.length > 0) {
                var selSet = {};
                for (var si = 0; si < comp.selectedLayers.length; si++) {
                    if (comp.selectedLayers[si]) selSet[String(comp.selectedLayers[si].index)] = true;
                }
                for (var li = 1; li <= comp.numLayers; li++) {
                    var lyr = comp.layer(li);
                    if (lyr && !selSet[String(lyr.index)] && lyr.enabled && !lyr.locked) {
                        try {
                            lyr.enabled = false;
                            hiddenLayers.push(lyr);
                        } catch (eVis) {}
                    }
                }
            }
            try {
                comp.saveFrameToPng(comp.time, aePng);
            } finally {
                for (var hi = 0; hi < hiddenLayers.length; hi++) {
                    try { hiddenLayers[hi].enabled = true; } catch (eResVis) {}
                }
            }
            return scJsonResponse(true, "Exported frame", '"path":"' + scEscapeJsonString(aePng.fsName) + '","strategy":"ae"');
        }

        return scJsonResponse(false, "Unsupported host application.");
    } catch (e) {
        return scJsonResponse(false, "Copy frame failed: " + e.toString());
    }
}

function scResolvePProImportedItem(targetBin, prevCount, mediaPath) {
    var attempts = 0;
    var normTarget = scNormalizePath(mediaPath);
    while (attempts < 15) {
        attempts++;
        if (targetBin && targetBin.children) {
            for (var i = prevCount; i < targetBin.children.numItems; i++) {
                if (targetBin.children[i]) return targetBin.children[i];
            }
        }
        try {
            if (app.project.rootItem && typeof app.project.rootItem.findItemsMatchingMediaPath === "function") {
                var found = app.project.rootItem.findItemsMatchingMediaPath(mediaPath, 1);
                var matched = null;
                if (found) {
                    if (found.length && found.length > 0) matched = found[0];
                    else if (typeof found.numItems === "number" && found.numItems > 0) matched = found[0] || found[1];
                    else if (typeof found.getMediaPath === "function") matched = found;
                }
                if (matched) {
                    try { matched.moveBin(targetBin); } catch (eM) {}
                    return matched;
                }
            }
        } catch (eF) {}
        if (typeof $ !== "undefined" && typeof $.sleep === "function") $.sleep(15);
    }
    return scLookupPProItemFast(mediaPath, normTarget, targetBin);
}

function scImportPastedImage(filePath) {
    try {
        if (typeof app === "undefined" || !app.project) {
            return scJsonResponse(false, "No open project.");
        }

        /* Premiere Pro */
        if (app.project.rootItem) {
            var seq = scResolveActivePProSequence();
            if (!seq) {
                return scJsonResponse(false, "Open a sequence to paste an image.");
            }
            var prevSupPaste = Boolean($._scSuppressHostEvents);
            $._scSuppressHostEvents = true;
            try {
                var mainBin = scFindOrCreatePProBin(app.project.rootItem, "Studio Composer");
                var pasteBin = scFindOrCreatePProBin(mainBin, "Pasted Images");
                var prevCount = (pasteBin && pasteBin.children) ? pasteBin.children.numItems : 0;

                /* Pass raw CEP path so non-ASCII Windows paths import reliably */
                var ok = false;
                try {
                    ok = app.project.importFiles([String(filePath)], true, pasteBin, false);
                } catch (eImp) {
                    return scJsonResponse(false, "Premiere Pro failed to import pasted image.", '"code":"IMPORT_FAILED"');
                }
                if (!ok) {
                    return scJsonResponse(false, "Premiere Pro failed to import pasted image.", '"code":"IMPORT_FAILED"');
                }

                var item = scResolvePProImportedItem(pasteBin, prevCount, String(filePath));
                if (!item) {
                    return scJsonResponse(false, "Could not locate imported image in project bin.", '"code":"IMPORT_FAILED"');
                }

                var pos = seq.getPlayerPosition();
                var startSec = pos.seconds;
                var durSec = scGetStillImageDefaultDuration(seq);
                var endSec = startSec + durSec;
                var vTracks = seq.videoTracks;
                var inserted = false;
                var targetTrack = null;
                var chosenIdx = -1;
                var chosenInsertIdx = -1;
                var pasteSeqKey = String(seq.sequenceID || seq.id || "");

                for (var v = 0; v < vTracks.numTracks && !inserted; v++) {
                    var tr = vTracks[v];
                    if (!tr) continue;
                    var locked = false;
                    try { if (typeof tr.isLocked === "function" && tr.isLocked()) locked = true; } catch (eL) {}
                    if (locked) continue;
                    if (scIsTrackFreeAt(tr, startSec, endSec, pasteSeqKey + "|V|" + v)) {
                        var hintIns = $._scLastFreeInsertIdx;
                        try {
                            tr.overwriteClip(item, pos.ticks);
                            inserted = true;
                            targetTrack = tr;
                            chosenIdx = v;
                            chosenInsertIdx = hintIns;
                        } catch (eIns) {}
                    }
                }

                if (!inserted) {
                    var beforeCount = vTracks.numTracks;
                    scAddSequenceTracks(seq, 1, 0);
                    if (seq.videoTracks.numTracks <= beforeCount) {
                        return scJsonResponse(false, "Could not add a video track for pasted image.");
                    }
                    chosenIdx = seq.videoTracks.numTracks - 1;
                    targetTrack = seq.videoTracks[chosenIdx];
                    targetTrack.overwriteClip(item, pos.ticks);
                    inserted = true;
                    chosenInsertIdx = 0;
                }

                /* Select newly inserted clip (O(1) hinted / O(log C) binary search) */
                try {
                    var newClip = null;
                    if (targetTrack && targetTrack.clips && targetTrack.clips.numItems > 0) {
                        var pHit = scFindClipOnTrackAtTime(targetTrack, startSec, 0.1, null, null, chosenInsertIdx >= 0 ? chosenInsertIdx : undefined);
                        if (pHit && pHit.clip) newClip = pHit.clip;
                        if (!newClip) {
                            for (var c2 = targetTrack.clips.numItems - 1; c2 >= 0; c2--) {
                                var cand2 = targetTrack.clips[c2];
                                if (cand2 && scSameProjectItem(cand2.projectItem, item)) {
                                    newClip = cand2;
                                    break;
                                }
                            }
                        }
                    }
                    if (newClip) {
                        if (typeof seq.setSelection === "function") {
                            seq.setSelection([newClip]);
                        } else if (typeof newClip.setSelected === "function") {
                            var prevSel = typeof seq.getSelection === "function" ? seq.getSelection() : null;
                            if (prevSel && prevSel.length) {
                                for (var s = 0; s < prevSel.length; s++) {
                                    if (prevSel[s] && typeof prevSel[s].setSelected === "function") prevSel[s].setSelected(0, 0);
                                }
                            }
                            newClip.setSelected(1, 1);
                        }
                    }
                } catch (eSel) {}

                scMakeTimelineCurrent();
                return scJsonResponse(true, "Pasted image to V" + (chosenIdx + 1), '"track":' + (chosenIdx + 1));
            } finally {
                $._scSuppressHostEvents = prevSupPaste;
                $._scLastDispatchedSig = "";
            }
        }

        /* After Effects */
        if (app.project.rootFolder) {
            app.beginUndoGroup("Paste Image - Studio Composer");
            try {
                var mainFolder = scFindOrCreateAeFolder(app.project.rootFolder, "Studio Composer");

                var imported = null;
                try {
                    imported = app.project.importFile(new ImportOptions(new File(filePath)));
                } catch (eAeImp) {
                    return scJsonResponse(false, "After Effects failed to import pasted image: " + eAeImp.toString(), '"code":"IMPORT_FAILED"');
                }
                if (!imported) {
                    return scJsonResponse(false, "After Effects failed to import pasted image.", '"code":"IMPORT_FAILED"');
                }
                imported.parentFolder = mainFolder;
                imported.selected = false;

                if (!(app.project.activeItem instanceof CompItem) && app.activeViewer && app.activeViewer.setActive) {
                    app.activeViewer.setActive();
                }
                var createdComp = !(app.project.activeItem instanceof CompItem);
                var comp = createdComp
                    ? app.project.items.addComp(imported.name, imported.width || 1920, imported.height || 1080, 1, 10, 30)
                    : app.project.activeItem;
                if (createdComp) comp.parentFolder = mainFolder;

                var layer = comp.layers.add(imported);
                layer.startTime = comp.time;
                comp.openInViewer();
                return scJsonResponse(true, "Pasted image into '" + comp.name + "'");
            } catch (eAe) {
                return scJsonResponse(false, "After Effects paste failed: " + eAe.toString());
            } finally {
                try { app.endUndoGroup(); } catch (eUndoPaste) {}
            }
        }

        return scJsonResponse(false, "Unsupported host application.");
    } catch (e) {
        return scJsonResponse(false, "Paste image failed: " + e.toString());
    }
}

/* ================= TIMELINE SELECTION SUMMARY, DUPLICATE & UN-NEST (PREMIERE PRO, ES3) ================= */
function scGetTimelineSelectionSummary() {
    var out = { hasSelection: false, hasNestedSeq: false, count: 0 };
    try {
        if (scIsAfterEffectsHost() || typeof app === "undefined" || !app.project || !app.project.activeSequence) {
            return out;
        }
        var sel = app.project.activeSequence.getSelection();
        if (!sel || sel.length === 0) return out;
        out.hasSelection = true;
        out.count = sel.length;
        var nestedCount = 0;
        var hasNonNested = false;
        for (var i = 0; i < sel.length; i++) {
            var c = sel[i];
            var pi = c ? c.projectItem : null;
            if (pi && typeof pi.isSequence === "function" && pi.isSequence()) {
                nestedCount++;
            } else {
                hasNonNested = true;
                break;
            }
        }
        out.hasNestedSeq = (nestedCount > 0 && !hasNonNested);
    } catch (e) {}
    return out;
}

function scGetTimelineSelectionSummaryJson() {
    return JSON.stringify(scGetTimelineSelectionSummary());
}

function scFindSequenceByProjectItem(proj, pi) {
    if (!proj || !proj.sequences || !pi) return null;
    var piNodeId = pi.nodeId ? String(pi.nodeId) : "";
    var piName = pi.name ? String(pi.name) : "";
    var fallback = null;
    for (var i = 0; i < proj.sequences.numSequences; i++) {
        var sq = proj.sequences[i];
        if (!sq) continue;
        if (piNodeId && sq.projectItem && String(sq.projectItem.nodeId || "") === piNodeId) {
            return sq;
        }
        if (!fallback && piName && String(sq.name || "") === piName) {
            fallback = sq;
        }
    }
    return fallback;
}

function scFindQESequenceByGuid(seqId) {
    try {
        if (!scEnsureQEOnce()) return null;
        var target = String(seqId || "").toLowerCase();
        var actQe = null;
        try { actQe = qe.project.getActiveSequence(); } catch (eAct) {}
        if (actQe && String(actQe.guid || "").toLowerCase() === target) {
            return actQe;
        }
        var num = qe.project.numSequences || 0;
        for (var i = 0; i < num; i++) {
            var qsq = null;
            try { qsq = qe.project.getSequenceAt(i); } catch (eAt) {}
            if (qsq && String(qsq.guid || "").toLowerCase() === target) {
                return qsq;
            }
        }
    } catch (e) {}
    return null;
}

function scUniqueSequenceName(proj, rawName) {
    var base = String(rawName || "Sequence")
        .replace(/\s+Copy(?:\s+\d+)?$/i, "")
        .replace(/\s+\(\d+\)$/, "");
    if (!base) base = "Sequence";
    var used = {};
    if (proj && proj.sequences) {
        for (var i = 0; i < proj.sequences.numSequences; i++) {
            var sq = proj.sequences[i];
            if (sq && sq.name) used[String(sq.name).toLowerCase()] = true;
        }
    }
    for (var n = 2; n < 500; n++) {
        var candidate = base + " (" + n + ")";
        if (!used[candidate.toLowerCase()]) return candidate;
    }
    return base + " (" + (new Date().getTime()) + ")";
}

function scFindAddedWindowClips(seq, beforeIds, winStartSec, winEndSec, minVideoTrack, minAudioTrack) {
    var added = [];
    if (!seq || !beforeIds) return added;
    function scanTracks(tracks, prevMap, startTrackIdx) {
        if (!tracks) return;
        var t0 = (startTrackIdx && startTrackIdx > 0) ? startTrackIdx : 0;
        for (var t = t0; t < tracks.numTracks; t++) {
            var tr = tracks[t];
            if (!tr || !tr.clips || tr.clips.numItems <= 0) continue;
            var clips = tr.clips;
            var idx = scFindLastClipStartingBefore(clips, winEndSec);
            var hits = [];
            for (var c = idx; c >= 0; c--) {
                var cl = clips[c];
                if (!cl || !cl.nodeId) continue;
                var enS = (cl.end && cl.end.seconds !== undefined) ? Number(cl.end.seconds) : 0;
                if (enS < winStartSec) break;
                if (!prevMap[String(cl.nodeId)]) hits.push(cl);
            }
            for (var k = hits.length - 1; k >= 0; k--) {
                added.push(hits[k]);
            }
        }
    }
    scanTracks(seq.videoTracks, beforeIds.video || {}, minVideoTrack);
    scanTracks(seq.audioTracks, beforeIds.audio || {}, minAudioTrack);
    return added;
}

function scFindClipTrackIndex(tracksObj, targetClip) {
    if (!tracksObj || !targetClip) return -1;
    var targetNode = targetClip.nodeId ? String(targetClip.nodeId) : "";
    var hasStart = Boolean(targetClip.start && targetClip.start.seconds !== undefined);
    var targetSec = hasStart ? Number(targetClip.start.seconds) : -1;
    for (var t = 0; t < tracksObj.numTracks; t++) {
        var tr = tracksObj[t];
        if (!tr || !tr.clips || tr.clips.numItems <= 0) continue;
        if (hasStart) {
            // O(log C) binary search near targetClip.start.seconds on sorted track.clips
            var idx = scFindLastClipStartingBefore(tr.clips, targetSec + 0.05);
            if (idx < 0) idx = 0;
            var startScan = (idx + 1 < tr.clips.numItems) ? (idx + 1) : idx;
            for (var i = startScan; i >= 0; i--) {
                var cl = tr.clips[i];
                if (!cl) continue;
                if (cl === targetClip || (targetNode && String(cl.nodeId || "") === targetNode)) {
                    return t;
                }
                var ce = cl.end ? Number(cl.end.seconds) : (cl.start ? Number(cl.start.seconds) : 0);
                if (ce < targetSec - 0.05) break;
            }
        } else {
            for (var c = 0; c < tr.clips.numItems; c++) {
                var cl2 = tr.clips[c];
                if (cl2 === targetClip || (targetNode && String(cl2.nodeId || "") === targetNode)) {
                    return t;
                }
            }
        }
    }
    return -1;
}

function scIsTrackFreeForRange(track, startSec, endSec, ignoreNodeIds) {
    if (!track || !track.clips) return false;
    try {
        if (typeof track.isLocked === "function" && track.isLocked()) return false;
    } catch (eLk) {}
    var clips = track.clips;
    var n = clips.numItems;
    if (n <= 0) return true;
    var idx = scFindLastClipStartingBefore(clips, endSec - 0.002);
    for (var i = idx; i >= 0; i--) {
        var c = clips[i];
        if (!c) continue;
        var ce = c.end ? Number(c.end.seconds) : (c.start ? Number(c.start.seconds) : 0);
        if (ce <= (startSec + 0.002)) break;
        if (ignoreNodeIds && c.nodeId && ignoreNodeIds[String(c.nodeId)]) continue;
        return false;
    }
    return true;
}

function scFindFreeTrackStart(tracksObj, startSec, endSec, spanCount, preferredIdx, ignoreNodeIds) {
    if (!tracksObj || spanCount <= 0) return 0;
    var num = tracksObj.numTracks;
    var maxStart = num - spanCount;
    if (maxStart < 0) return -1;

    function rangeOk(baseIdx) {
        for (var k = 0; k < spanCount; k++) {
            if (!scIsTrackFreeForRange(tracksObj[baseIdx + k], startSec, endSec, ignoreNodeIds)) {
                return false;
            }
        }
        return true;
    }

    var pref = (preferredIdx >= 0 && preferredIdx <= maxStart) ? preferredIdx : 0;
    if (rangeOk(pref)) return pref;
    for (var tUp = pref + 1; tUp <= maxStart; tUp++) {
        if (rangeOk(tUp)) return tUp;
    }
    for (var tDn = pref - 1; tDn >= 0; tDn--) {
        if (rangeOk(tDn)) return tDn;
    }
    return -1;
}

function scFindFreeTrackStartAllowGrow(tracksObj, startSec, endSec, spanCount, preferredIdx, ignoreNodeIds) {
    if (!tracksObj || spanCount <= 0) return 0;
    var existing = scFindFreeTrackStart(tracksObj, startSec, endSec, spanCount, preferredIdx, ignoreNodeIds);
    if (existing >= 0) return existing;
    var num = tracksObj.numTracks;
    for (var baseIdx = 0; baseIdx <= num; baseIdx++) {
        var checkEnd = Math.min(num, baseIdx + spanCount);
        var ok = true;
        for (var t = baseIdx; t < checkEnd; t++) {
            if (!scIsTrackFreeForRange(tracksObj[t], startSec, endSec, ignoreNodeIds)) {
                ok = false;
                break;
            }
        }
        if (ok) return baseIdx;
    }
    return num;
}

function scFindFreeTrackStartAbove(tracksObj, startSec, endSec, spanCount, minStartIdx, ignoreNodeIds) {
    if (!tracksObj || spanCount <= 0) return 0;
    var num = tracksObj.numTracks;
    var maxStart = num - spanCount;
    var startFrom = Math.max(0, Number(minStartIdx) || 0);
    if (startFrom > maxStart) return -1;

    for (var baseIdx = startFrom; baseIdx <= maxStart; baseIdx++) {
        var ok = true;
        for (var k = 0; k < spanCount; k++) {
            if (!scIsTrackFreeForRange(tracksObj[baseIdx + k], startSec, endSec, ignoreNodeIds)) {
                ok = false;
                break;
            }
        }
        if (ok) return baseIdx;
    }
    return -1;
}

function scEnsureTrackCapacity(qeSeq, isVideo, neededCount, currentCount) {
    if (!qeSeq || typeof qeSeq.addTracks !== "function") return;
    var delta = neededCount - currentCount;
    if (delta <= 0) return;
    try {
        if (isVideo) {
            qeSeq.addTracks(delta, currentCount, 0, 1, 0, 0, 0);
        } else {
            qeSeq.addTracks(0, 0, delta, 1, currentCount, 0, 0);
        }
    } catch (e) {}
}

function scCopyBasicTransformProps(srcClip, dstClip) {
    if (!srcClip || !dstClip || !srcClip.components || !dstClip.components) return;
    try {
        var targets = { "Motion": true, "Opacity": true };
        for (var s = 0; s < srcClip.components.numItems; s++) {
            var sComp = srcClip.components[s];
            var cname = String(sComp.displayName || "");
            if (!targets[cname]) continue;
            var dComp = null;
            for (var d = 0; d < dstClip.components.numItems; d++) {
                if (String(dstClip.components[d].displayName || "") === cname) {
                    dComp = dstClip.components[d];
                    break;
                }
            }
            if (!dComp) continue;
            for (var p = 0; p < sComp.properties.numItems; p++) {
                var sp = sComp.properties[p];
                var dp = (p < dComp.properties.numItems) ? dComp.properties[p] : null;
                if (!sp || !dp) continue;
                try {
                    if (typeof sp.isTimeVarying === "function" && sp.isTimeVarying()) continue;
                    var val = sp.getValue();
                    if (val !== undefined && val !== null && typeof dp.setValue === "function") {
                        dp.setValue(val, true);
                    }
                } catch (eProp) {}
            }
        }
    } catch (e) {}
}

function scCaptureTargeting(seq) {
    var tgt = { video: [], audio: [] };
    if (!seq) return tgt;
    for (var tv = 0; tv < seq.videoTracks.numTracks; tv++) {
        tgt.video[tv] = seq.videoTracks[tv].isTargeted();
    }
    for (var ta = 0; ta < seq.audioTracks.numTracks; ta++) {
        tgt.audio[ta] = seq.audioTracks[ta].isTargeted();
    }
    return tgt;
}

function scRestoreTargeting(seq, tgt) {
    if (!seq || !tgt) return;
    for (var tv = 0; tv < seq.videoTracks.numTracks; tv++) {
        var vVal = (tgt.video && tv < tgt.video.length) ? tgt.video[tv] : true;
        scSetTrackTargetedIfChanged(seq.videoTracks[tv], vVal, null);
    }
    for (var ta = 0; ta < seq.audioTracks.numTracks; ta++) {
        var aVal = (tgt.audio && ta < tgt.audio.length) ? tgt.audio[ta] : true;
        scSetTrackTargetedIfChanged(seq.audioTracks[ta], aVal, null);
    }
}

function scDuplicateSelectionStep1() {
    try {
        if (scIsAfterEffectsHost() || typeof app === "undefined" || !app.project || !app.project.activeSequence) {
            return scJsonResponse(false, "Please open a sequence first.");
        }
        var proj = app.project;
        var activeSeq = proj.activeSequence;
        var activeSeqId = activeSeq.sequenceID;
        var sel = activeSeq.getSelection();
        if (!sel || sel.length === 0) {
            return scJsonResponse(false, "Please select a clip on the timeline first.");
        }

        var nestedGroups = [];
        var groupIndexMap = {};
        var hasRegular = false;

        for (var i = 0; i < sel.length; i++) {
            var c = sel[i];
            if (!c) continue;
            var isAud = String(c.mediaType || "") === "Audio";
            var trIdx = isAud
                ? scFindClipTrackIndex(activeSeq.audioTracks, c)
                : scFindClipTrackIndex(activeSeq.videoTracks, c);

            var pi = c.projectItem;
            if (pi && typeof pi.isSequence === "function" && pi.isSequence()) {
                var gKey = String(pi.nodeId || pi.name || "") + "|" + (c.start ? c.start.ticks : "") + "|" + (c.end ? c.end.ticks : "");
                if (groupIndexMap[gKey] === undefined) {
                    groupIndexMap[gKey] = nestedGroups.length;
                    nestedGroups.push({
                        pi: pi,
                        videoClip: isAud ? null : c,
                        audioClip: isAud ? c : null,
                        vTrackIdx: (!isAud && trIdx >= 0) ? trIdx : -1,
                        aTrackIdx: (isAud && trIdx >= 0) ? trIdx : -1
                    });
                } else {
                    var grp = nestedGroups[groupIndexMap[gKey]];
                    if (isAud) {
                        grp.audioClip = c;
                        if (trIdx >= 0) grp.aTrackIdx = trIdx;
                    } else {
                        grp.videoClip = c;
                        if (trIdx >= 0) grp.vTrackIdx = trIdx;
                    }
                }
            } else {
                hasRegular = true;
            }
        }

        if (nestedGroups.length === 0 || hasRegular) {
            return scJsonResponse(false, "Please select a nested sequence on the timeline.");
        }

        /* Standalone Clone Mode for selected nested sequence(s) */
        var prevSupDup = Boolean($._scSuppressHostEvents);
        $._scSuppressHostEvents = true;
        var newlyPlaced = [];
        var clonedNames = [];

        try {
            for (var g = 0; g < nestedGroups.length; g++) {
                var ng = nestedGroups[g];
                var refClip = ng.videoClip || ng.audioClip;
                var srcSeq = scFindSequenceByProjectItem(proj, ng.pi);
                if (!srcSeq || typeof srcSeq.clone !== "function") {
                    return scJsonResponse(false, "Cannot locate source nested sequence to clone.");
                }

                var existingIds = {};
                for (var s = 0; s < proj.sequences.numSequences; s++) {
                    existingIds[String(proj.sequences[s].sequenceID)] = true;
                }

                var cloneResult = srcSeq.clone();
                var clonedSeq = (cloneResult && cloneResult.sequenceID && !existingIds[String(cloneResult.sequenceID)]) ? cloneResult : null;
                if (!clonedSeq) {
                    for (var s2 = 0; s2 < proj.sequences.numSequences; s2++) {
                        var cand = proj.sequences[s2];
                        if (cand && !existingIds[String(cand.sequenceID)]) {
                            clonedSeq = cand;
                            break;
                        }
                    }
                }
                if (!clonedSeq || !clonedSeq.projectItem) {
                    return scJsonResponse(false, "Cloning nested sequence did not produce a new sequence.");
                }

                var newName = scUniqueSequenceName(proj, srcSeq.name);
                try { clonedSeq.name = newName; } catch (eNm) {}
                if (clonedSeq.projectItem && String(clonedSeq.projectItem.name || "") !== newName) {
                    try { clonedSeq.projectItem.name = newName; } catch (ePiNm) {}
                }
                clonedNames.push(newName);

                /* If clone() opened the cloned sequence tab, close its QE tab and restore activeSeq */
                if (String(proj.activeSequence.sequenceID) !== String(activeSeqId)) {
                    var qCloned = scFindQESequenceByGuid(clonedSeq.sequenceID);
                    if (qCloned && typeof qCloned.close === "function") {
                        try { qCloned.close(); } catch (eQc) {}
                    }
                    proj.openSequence(activeSeqId);
                }

                var rStartSec = refClip.start ? Number(refClip.start.seconds) : 0;
                var rEndSec = refClip.end ? Number(refClip.end.seconds) : rStartSec;
                var rDurSec = Math.max(0.04, rEndSec - rStartSec);

                var prefV = ng.vTrackIdx >= 0 ? ng.vTrackIdx : 0;
                var prefA = ng.aTrackIdx >= 0 ? ng.aTrackIdx : 0;

                var placeStartSec = rStartSec;
                var placeEndSec = placeStartSec + rDurSec;
                var placeTicks = refClip.start ? String(refClip.start.ticks) : "0";

                var targetV = prefV;
                if (ng.videoClip) {
                    targetV = scFindFreeTrackStartAbove(activeSeq.videoTracks, placeStartSec, placeEndSec, 1, prefV + 1, null);
                    if (targetV < 0) {
                        targetV = activeSeq.videoTracks.numTracks;
                        scEnsureTrackCapacity(scFindQESequenceByGuid(activeSeqId) || scGetQESequence(), true, targetV + 1, activeSeq.videoTracks.numTracks);
                    }
                }

                var targetA = ng.audioClip
                    ? scFindFreeTrackStartAbove(activeSeq.audioTracks, placeStartSec, placeEndSec, 1, prefA + 1, null)
                    : scFindFreeTrackStart(activeSeq.audioTracks, placeStartSec, placeEndSec, 1, activeSeq.audioTracks.numTracks - 1, null);
                if (targetA < 0) {
                    targetA = activeSeq.audioTracks.numTracks;
                    scEnsureTrackCapacity(scFindQESequenceByGuid(activeSeqId) || scGetQESequence(), false, targetA + 1, activeSeq.audioTracks.numTracks);
                }

                var cPi = clonedSeq.projectItem;
                var hasInOut = refClip.inPoint && refClip.outPoint;
                if (hasInOut) {
                    try {
                        if (typeof cPi.setInPoint === "function") cPi.setInPoint(refClip.inPoint.ticks, 4);
                        if (typeof cPi.setOutPoint === "function") cPi.setOutPoint(refClip.outPoint.ticks, 4);
                    } catch (eIO) {}
                }

                var dupWinS = Math.max(0, placeStartSec - 0.5);
                var dupWinE = placeEndSec + 0.5;
                var beforePlace = scSnapshotWindowClipIds(activeSeq, dupWinS, dupWinE, 0, 0);
                if (ng.videoClip && typeof activeSeq.overwriteClip === "function") {
                    activeSeq.overwriteClip(cPi, placeTicks, targetV, targetA);
                } else if (ng.videoClip && activeSeq.videoTracks[targetV]) {
                    activeSeq.videoTracks[targetV].overwriteClip(cPi, placeTicks);
                } else if (ng.audioClip && activeSeq.audioTracks[targetA]) {
                    activeSeq.audioTracks[targetA].overwriteClip(cPi, placeTicks);
                }

                if (hasInOut) {
                    try {
                        if (typeof cPi.clearInPoint === "function") cPi.clearInPoint();
                        if (typeof cPi.clearOutPoint === "function") cPi.clearOutPoint();
                    } catch (eClr) {}
                }

                var addedForClone = scFindAddedWindowClips(activeSeq, beforePlace, dupWinS, dupWinE, 0, 0);
                for (var ac = 0; ac < addedForClone.length; ac++) {
                    var acItem = addedForClone[ac];
                    var acIsAud = String(acItem.mediaType || "") === "Audio";
                    if (acIsAud && !ng.audioClip) {
                        try { acItem.remove(false, false); } catch (eRmA) {}
                        continue;
                    }
                    if (!acIsAud && ng.videoClip) {
                        scCopyBasicTransformProps(ng.videoClip, acItem);
                    }
                    newlyPlaced.push(acItem);
                }
            }

            if (newlyPlaced.length > 0 && typeof activeSeq.setSelection === "function") {
                activeSeq.setSelection(newlyPlaced);
            }
        } finally {
            $._scSuppressHostEvents = prevSupDup;
            $._scLastDispatchedSig = "";
        }
        scDispatchSelectionChanged();
        return JSON.stringify({
            ok: true,
            mode: "cloned_sequence",
            count: newlyPlaced.length,
            names: clonedNames
        });
    } catch (e) {
        return scJsonResponse(false, "Duplicate step 1 error: " + ((e && e.message) ? e.message : e.toString()));
    }
}

function scGetUndoStackIndex() {
    try {
        if (scEnsureQEOnce() && typeof qe.project.undoStackIndex === "function") {
            var idx = Number(qe.project.undoStackIndex());
            if (!isNaN(idx)) return idx;
        }
    } catch (e) {}
    return null;
}

function scSyncUnnestCurrentItem(st) {
    if (!st || !st.items || st.itemIdx < 0 || st.itemIdx >= st.items.length) return;
    var cur = st.items[st.itemIdx];
    st.subSeq = cur.subSeq;
    st.subSeqWasOpen = cur.subSeqWasOpen;
    st.nestPi = cur.nestPi;
    st.nestStartTicks = cur.nestStartTicks;
    st.nestInTicks = cur.nestInTicks;
    st.nestOutTicks = cur.nestOutTicks;
    st.nestVideoTrackIdx = cur.nestVideoTrackIdx;
    st.nestAudioTrackIdx = cur.nestAudioTrackIdx;
    st.targetV = cur.targetV;
    st.targetA = cur.targetA;
    st.removeClips = cur.removeClips;
    st.removeIds = cur.removeIds;
    st.removed = cur.removed;
    st.minClipStartSec = cur.minClipStartSec;
    st.maxClipEndSec = cur.maxClipEndSec;
    st.vSpan = cur.vSpan;
    st.aSpan = cur.aSpan;
    st.pasteTicks = cur.pasteTicks;
}

function scPlanUnnestTracks(seq, items, allRemoveIds) {
    function isLocked(tr) {
        try { return !!(tr && typeof tr.isLocked === "function" && tr.isLocked()); } catch (e) { return false; }
    }
    function overlaps(aS, aE, bS, bE) {
        return aS < (bE - 0.002) && aE > (bS + 0.002);
    }
    function planDimension(tracksObj, isVideo) {
        var spanKey = isVideo ? "vSpan" : "aSpan";
        var origKey = isVideo ? "nestVideoTrackIdx" : "nestAudioTrackIdx";
        var targetKey = isVideo ? "targetV" : "targetA";
        var prefix = isVideo ? "V" : "A";
        var numTracks = tracksObj ? tracksObj.numTracks : 0;

        var anchored = [];
        var unanchored = [];
        var minOrigT = 999999;
        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            if ((Number(it[spanKey]) || 0) <= 0) {
                it[targetKey] = 0;
                continue;
            }
            var origT = Number(it[origKey]);
            if (!isNaN(origT) && origT >= 0) {
                anchored.push(it);
                if (origT < minOrigT) minOrigT = origT;
            } else {
                unanchored.push(it);
            }
        }

        var pushedRects = [];
        var moves = [];

        if (anchored.length > 0) {
            var anchoredByTrack = {};
            var winMinS = 1e12;
            var winMaxE = -1;
            for (var ai = 0; ai < anchored.length; ai++) {
                var aOrig = anchored[ai][origKey];
                (anchoredByTrack[aOrig] = anchoredByTrack[aOrig] || []).push(anchored[ai]);
                if (anchored[ai].minClipStartSec < winMinS) winMinS = anchored[ai].minClipStartSec;
                if (anchored[ai].maxClipEndSec > winMaxE) winMaxE = anchored[ai].maxClipEndSec;
            }
            for (var bk in anchoredByTrack) {
                if (anchoredByTrack.hasOwnProperty(bk) && anchoredByTrack[bk].length > 1) {
                    anchoredByTrack[bk].sort(function (a, b) { return a.nestStartTicksNum - b.nestStartTicksNum; });
                }
            }

            for (var t = minOrigT; t < numTracks; t++) {
                var bucket = anchoredByTrack[t];
                // Skip empty scan when nothing below pushed upward and no selected nest lives on track t
                if (pushedRects.length === 0 && !bucket) continue;

                var tr = tracksObj[t];
                var unmovedClipsOnT = [];
                if (tr && tr.clips && tr.clips.numItems > 0) {
                    var scanIdx = scFindLastClipStartingBefore(tr.clips, winMaxE + 0.002);
                    var trackWindow = [];
                    for (var ci = scanIdx; ci >= 0; ci--) {
                        var cl = tr.clips[ci];
                        if (!cl) continue;
                        var ceChk = cl.end ? Number(cl.end.seconds) : (cl.start ? Number(cl.start.seconds) : 0);
                        if (ceChk < winMinS - 0.002) break;
                        if (cl.nodeId && allRemoveIds && allRemoveIds[String(cl.nodeId)]) continue;
                        trackWindow.push(cl);
                    }
                    for (var wi = trackWindow.length - 1; wi >= 0; wi--) {
                        var wcl = trackWindow[wi];
                        var cs = wcl.start ? Number(wcl.start.seconds) : 0;
                        var ce = wcl.end ? Number(wcl.end.seconds) : cs;
                        var newT = t;
                        for (var pri = 0; pri < pushedRects.length; pri++) {
                            var pr = pushedRects[pri];
                            if (overlaps(pr.s, pr.e, cs, ce) && pr.topT > newT) newT = pr.topT;
                        }
                        if (newT > t) {
                            if (isLocked(tr)) {
                                return { ok: false, message: "Cannot un-nest: track " + prefix + (t + 1) + " is locked." };
                            }
                            var cTicks = wcl.start ? String(wcl.start.ticks) : String(Math.round(cs * 254016000000));
                            moves.push({ clip: wcl, origT: t, newT: newT, delta: newT - t, startTicksNum: Number(cTicks), startTicks: cTicks });
                            pushedRects.push({ s: cs, e: ce, minT: newT, topT: newT + 1 });
                            if (cs < winMinS) winMinS = cs;
                            if (ce > winMaxE) winMaxE = ce;
                        } else {
                            unmovedClipsOnT.push({ s: cs, e: ce });
                        }
                    }
                }

                if (bucket) {
                    for (var bi = 0; bi < bucket.length; bi++) {
                        var bItem = bucket[bi];
                        var bSpan = Number(bItem[spanKey]) || 0;
                        var nT = t;
                        for (var pri2 = 0; pri2 < pushedRects.length; pri2++) {
                            var pr2 = pushedRects[pri2];
                            if (overlaps(pr2.s, pr2.e, bItem.minClipStartSec, bItem.maxClipEndSec) && pr2.topT > nT) nT = pr2.topT;
                        }
                        if (nT === t) {
                            for (var ui = 0; ui < unmovedClipsOnT.length; ui++) {
                                if (overlaps(unmovedClipsOnT[ui].s, unmovedClipsOnT[ui].e, bItem.minClipStartSec, bItem.maxClipEndSec)) {
                                    nT = t + 1;
                                    break;
                                }
                            }
                        }
                        bItem[targetKey] = nT;
                        if (nT + bSpan > t + 1) {
                            pushedRects.push({ s: bItem.minClipStartSec, e: bItem.maxClipEndSec, minT: nT, topT: nT + bSpan });
                        }
                    }
                }
            }

            for (var mi = 0; mi < moves.length; mi++) {
                if (moves[mi].newT < numTracks && isLocked(tracksObj[moves[mi].newT])) {
                    return { ok: false, message: "Cannot un-nest: track " + prefix + (moves[mi].newT + 1) + " is locked." };
                }
            }
            for (var ai3 = 0; ai3 < anchored.length; ai3++) {
                var a3Span = Number(anchored[ai3][spanKey]) || 0;
                var a3Target = anchored[ai3][targetKey];
                for (var k = 0; k < a3Span; k++) {
                    if (a3Target + k < numTracks && isLocked(tracksObj[a3Target + k])) {
                        return { ok: false, message: "Cannot un-nest: track " + prefix + (a3Target + k + 1) + " is locked." };
                    }
                }
            }
        }

        // Top-down batches merging identical deltas minimize Premiere copy/paste IPC calls
        var batches = [];
        if (moves.length > 0) {
            moves.sort(function (a, b) {
                return (a.origT !== b.origT) ? (b.origT - a.origT) : (a.startTicksNum - b.startTicksNum);
            });
            var cur = null;
            for (var mbi = 0; mbi < moves.length; mbi++) {
                var m = moves[mbi];
                if (!cur || cur.delta !== m.delta) {
                    cur = { isVideo: isVideo, delta: m.delta, clips: [m.clip], minOrigT: m.origT, maxNewT: m.newT, targetT: m.newT, minStartTicksNum: m.startTicksNum, pasteTicks: m.startTicks };
                    batches.push(cur);
                } else {
                    cur.clips.push(m.clip);
                    if (m.origT < cur.minOrigT) { cur.minOrigT = m.origT; cur.targetT = m.origT + cur.delta; }
                    if (m.newT > cur.maxNewT) cur.maxNewT = m.newT;
                    if (m.startTicksNum < cur.minStartTicksNum) { cur.minStartTicksNum = m.startTicksNum; cur.pasteTicks = m.startTicks; }
                }
            }
        }

        if (unanchored.length > 0) {
            for (var ui2 = 0; ui2 < unanchored.length; ui2++) {
                var uItem = unanchored[ui2];
                var uSpan = Number(uItem[spanKey]) || 0;
                var uT = Math.max(0, scFindFreeTrackStartAllowGrow(tracksObj, uItem.minClipStartSec, uItem.maxClipEndSec, uSpan, 0, allRemoveIds));
                for (var pri3 = 0; pri3 < pushedRects.length; pri3++) {
                    var pr3 = pushedRects[pri3];
                    if (overlaps(pr3.s, pr3.e, uItem.minClipStartSec, uItem.maxClipEndSec) && uT < pr3.topT && (uT + uSpan) > (pr3.minT || 0)) {
                        uT = pr3.topT;
                        while (uT < numTracks) {
                            var blocked = false;
                            for (var uk = 0; uk < uSpan && (uT + uk) < numTracks; uk++) {
                                if (!scIsTrackFreeForRange(tracksObj[uT + uk], uItem.minClipStartSec, uItem.maxClipEndSec, allRemoveIds)) {
                                    uT = uT + uk + 1;
                                    blocked = true;
                                    break;
                                }
                            }
                            if (!blocked) break;
                        }
                        pri3 = -1;
                    }
                }
                uItem[targetKey] = uT;
                pushedRects.push({ s: uItem.minClipStartSec, e: uItem.maxClipEndSec, minT: uT, topT: uT + uSpan });
            }
        }

        var neededTracks = numTracks;
        for (var mj = 0; mj < moves.length; mj++) {
            if (moves[mj].newT + 1 > neededTracks) neededTracks = moves[mj].newT + 1;
        }
        for (var ij = 0; ij < items.length; ij++) {
            var itSpan = Number(items[ij][spanKey]) || 0;
            if (itSpan > 0 && ((Number(items[ij][targetKey]) || 0) + itSpan) > neededTracks) {
                neededTracks = (Number(items[ij][targetKey]) || 0) + itSpan;
            }
        }

        return { ok: true, batches: batches, neededTracks: neededTracks };
    }

    var vPlan = planDimension(seq.videoTracks, true);
    if (!vPlan.ok) return vPlan;
    var aPlan = planDimension(seq.audioTracks, false);
    if (!aPlan.ok) return aPlan;

    return {
        ok: true,
        shiftBatches: vPlan.batches.concat(aPlan.batches),
        neededVideoTracks: vPlan.neededTracks,
        neededAudioTracks: aPlan.neededTracks
    };
}

function scUnnestStep1() {
    try {
        if (scIsAfterEffectsHost() || typeof app === "undefined" || !app.project || !app.project.activeSequence) {
            return scJsonResponse(false, "Please open a sequence first.");
        }
        var proj = app.project;
        var activeSeq = proj.activeSequence;
        var sel = activeSeq.getSelection();
        if (!sel || sel.length === 0) {
            return scJsonResponse(false, "Please select a nested sequence on the timeline.");
        }

        var nestedGroups = [];
        var groupIndexMap = {};
        for (var i = 0; i < sel.length; i++) {
            var c = sel[i];
            if (!c) continue;
            var pi = c.projectItem;
            if (!pi || typeof pi.isSequence !== "function" || !pi.isSequence()) continue;
            var isAud = String(c.mediaType || "") === "Audio";
            var gKey = String(pi.nodeId || pi.name || "") + "|" + (c.start ? c.start.ticks : "") + "|" + (c.end ? c.end.ticks : "");
            if (groupIndexMap[gKey] === undefined) {
                groupIndexMap[gKey] = nestedGroups.length;
                nestedGroups.push({
                    pi: pi,
                    videoClip: isAud ? null : c,
                    audioClip: isAud ? c : null
                });
            } else {
                var grp = nestedGroups[groupIndexMap[gKey]];
                if (isAud && !grp.audioClip) grp.audioClip = c;
                if (!isAud && !grp.videoClip) grp.videoClip = c;
            }
        }

        if (nestedGroups.length === 0) {
            return scJsonResponse(false, "Selected clip is not a nested sequence.");
        }

        var preparedItems = [];
        var allRemoveIds = {};
        var wasOpenMap = {};
        var selfNestErr = false;

        for (var gi = 0; gi < nestedGroups.length; gi++) {
            var ng = nestedGroups[gi];
            var nestVidClip = ng.videoClip;
            var nestAudClip = ng.audioClip;
            var nestClip = nestVidClip || nestAudClip;
            if (!nestClip || !nestClip.projectItem) continue;

            var nestPi = nestClip.projectItem;
            var subSeq = scFindSequenceByProjectItem(proj, nestPi);
            if (!subSeq) {
                if (nestedGroups.length === 1) {
                    return scJsonResponse(false, "Could not locate nested sequence project item.");
                }
                continue;
            }
            var subSeqId = String(subSeq.sequenceID || "");
            if (subSeqId === String(activeSeq.sequenceID)) {
                selfNestErr = true;
                continue;
            }
            if (wasOpenMap[subSeqId] === undefined) {
                wasOpenMap[subSeqId] = (scFindQESequenceByGuid(subSeq.sequenceID) !== null);
            }

            var nestInSec = nestClip.inPoint ? Number(nestClip.inPoint.seconds) : 0;
            var nestOutSec = nestClip.outPoint ? Number(nestClip.outPoint.seconds) : 1e9;
            var nestInTicks = nestClip.inPoint ? Number(nestClip.inPoint.ticks) : 0;
            var nestStartTicks = nestClip.start ? Number(nestClip.start.ticks) : 0;

            var subClips = [];
            var minSubStartTicks = null;
            var minClipStartSec = 1e12;
            var maxClipEndSec = -1;
            var minV = 9999;
            var maxV = -1;
            var minA = 9999;
            var maxA = -1;

            for (var sv = 0; sv < subSeq.videoTracks.numTracks; sv++) {
                var vTr = subSeq.videoTracks[sv];
                if (!vTr || !vTr.clips || vTr.clips.numItems <= 0) continue;
                var vEndIdx = scFindLastClipStartingBefore(vTr.clips, nestOutSec - 0.002);
                var vHits = [];
                for (var vc = vEndIdx; vc >= 0; vc--) {
                    var vCl = vTr.clips[vc];
                    if (!vCl) continue;
                    var vcs = vCl.start ? Number(vCl.start.seconds) : 0;
                    var vce = vCl.end ? Number(vCl.end.seconds) : vcs;
                    if (vce <= nestInSec + 0.002) break;
                    if (vcs >= nestOutSec - 0.002) continue;
                    vHits.push({ cl: vCl, s: vcs, e: vce });
                }
                for (var vhi = vHits.length - 1; vhi >= 0; vhi--) {
                    var vh = vHits[vhi];
                    subClips.push(vh.cl);
                    if (sv < minV) minV = sv;
                    if (sv > maxV) maxV = sv;
                    var vTicks = vh.cl.start ? Number(vh.cl.start.ticks) : Math.round(vh.s * 254016000000);
                    if (minSubStartTicks === null || vTicks < minSubStartTicks) minSubStartTicks = vTicks;
                    var shiftedVs = Number(nestClip.start.seconds) + (vh.s - nestInSec);
                    var shiftedVe = Number(nestClip.start.seconds) + (vh.e - nestInSec);
                    if (shiftedVs < minClipStartSec) minClipStartSec = shiftedVs;
                    if (shiftedVe > maxClipEndSec) maxClipEndSec = shiftedVe;
                }
            }
            for (var sa = 0; sa < subSeq.audioTracks.numTracks; sa++) {
                var aTr = subSeq.audioTracks[sa];
                if (!aTr || !aTr.clips || aTr.clips.numItems <= 0) continue;
                var aEndIdx = scFindLastClipStartingBefore(aTr.clips, nestOutSec - 0.002);
                var aHits = [];
                for (var ac = aEndIdx; ac >= 0; ac--) {
                    var aCl = aTr.clips[ac];
                    if (!aCl) continue;
                    var acs = aCl.start ? Number(aCl.start.seconds) : 0;
                    var ace = aCl.end ? Number(aCl.end.seconds) : acs;
                    if (ace <= nestInSec + 0.002) break;
                    if (acs >= nestOutSec - 0.002) continue;
                    aHits.push({ cl: aCl, s: acs, e: ace });
                }
                for (var ahi = aHits.length - 1; ahi >= 0; ahi--) {
                    var ah = aHits[ahi];
                    subClips.push(ah.cl);
                    if (sa < minA) minA = sa;
                    if (sa > maxA) maxA = sa;
                    var aTicks = ah.cl.start ? Number(ah.cl.start.ticks) : Math.round(ah.s * 254016000000);
                    if (minSubStartTicks === null || aTicks < minSubStartTicks) minSubStartTicks = aTicks;
                    var shiftedAs = Number(nestClip.start.seconds) + (ah.s - nestInSec);
                    var shiftedAe = Number(nestClip.start.seconds) + (ah.e - nestInSec);
                    if (shiftedAs < minClipStartSec) minClipStartSec = shiftedAs;
                    if (shiftedAe > maxClipEndSec) maxClipEndSec = shiftedAe;
                }
            }

            if (subClips.length === 0) continue;

            var nestVIdx = nestVidClip ? scFindClipTrackIndex(activeSeq.videoTracks, nestVidClip) : -1;
            var nestAIdx = nestAudClip ? scFindClipTrackIndex(activeSeq.audioTracks, nestAudClip) : -1;
            var removeClips = [];
            var removeIds = {};
            if (nestVidClip) {
                removeClips.push(nestVidClip);
                if (nestVidClip.nodeId) {
                    removeIds[String(nestVidClip.nodeId)] = true;
                    allRemoveIds[String(nestVidClip.nodeId)] = true;
                }
            }
            if (nestAudClip) {
                removeClips.push(nestAudClip);
                if (nestAudClip.nodeId) {
                    removeIds[String(nestAudClip.nodeId)] = true;
                    allRemoveIds[String(nestAudClip.nodeId)] = true;
                }
            }
            /* Also catch linked clip on the other track even if user unlocked/selected only one half */
            try {
                if (typeof nestClip.getLinkedItems === "function") {
                    var linked = nestClip.getLinkedItems();
                    var linkedLen = linked ? (typeof linked.numItems === "number" ? linked.numItems : (linked.length || 0)) : 0;
                    if (linkedLen > 0) {
                        for (var li = 0; li < linkedLen; li++) {
                            var lc = linked[li];
                            if (lc && lc.nodeId && !removeIds[String(lc.nodeId)]) {
                                removeClips.push(lc);
                                removeIds[String(lc.nodeId)] = true;
                                allRemoveIds[String(lc.nodeId)] = true;
                                if (String(lc.mediaType || "") === "Audio" && nestAIdx < 0) {
                                    nestAIdx = scFindClipTrackIndex(activeSeq.audioTracks, lc);
                                } else if (String(lc.mediaType || "") === "Video" && nestVIdx < 0) {
                                    nestVIdx = scFindClipTrackIndex(activeSeq.videoTracks, lc);
                                }
                            }
                        }
                    }
                }
            } catch (eLnk) {}

            var vSpan = (maxV >= minV && minV >= 0) ? (maxV - minV + 1) : 0;
            var aSpan = (maxA >= minA && minA >= 0) ? (maxA - minA + 1) : 0;
            var rawPasteTicks = Math.round(nestStartTicks + (minSubStartTicks - nestInTicks));
            if (rawPasteTicks < -1000) {
                return scJsonResponse(false, "Cannot un-nest: head-trimmed inner clips would start before timeline 00:00.");
            }
            var pasteTicksNum = Math.max(0, rawPasteTicks);

            preparedItems.push({
                subSeq: subSeq,
                subSeqWasOpen: Boolean(wasOpenMap[subSeqId]),
                subClips: subClips,
                nestPi: nestPi,
                nestStartTicksNum: nestStartTicks,
                nestStartTicks: nestClip.start ? String(nestClip.start.ticks) : "0",
                nestInTicks: nestClip.inPoint ? String(nestClip.inPoint.ticks) : "0",
                nestOutTicks: nestClip.outPoint ? String(nestClip.outPoint.ticks) : "0",
                nestVideoTrackIdx: nestVIdx,
                nestAudioTrackIdx: nestAIdx,
                removeClips: removeClips,
                removeIds: removeIds,
                removed: false,
                minClipStartSec: minClipStartSec,
                maxClipEndSec: maxClipEndSec,
                vSpan: vSpan,
                aSpan: aSpan,
                pasteTicks: String(pasteTicksNum)
            });
        }

        if (preparedItems.length === 0) {
            if (selfNestErr) {
                return scJsonResponse(false, "Cannot un-nest the currently open sequence into itself.");
            }
            return scJsonResponse(false, "Nested sequence has no clips inside the trimmed range.");
        }

        preparedItems.sort(function (a, b) {
            var ta = a.nestVideoTrackIdx >= 0 ? a.nestVideoTrackIdx : (a.nestAudioTrackIdx >= 0 ? a.nestAudioTrackIdx : 9999);
            var tb = b.nestVideoTrackIdx >= 0 ? b.nestVideoTrackIdx : (b.nestAudioTrackIdx >= 0 ? b.nestAudioTrackIdx : 9999);
            if (ta !== tb) return ta - tb;
            return a.nestStartTicksNum - b.nestStartTicksNum;
        });

        var plan = scPlanUnnestTracks(activeSeq, preparedItems, allRemoveIds);
        if (!plan.ok) {
            return scJsonResponse(false, plan.message || "Unable to plan un-nest tracks.");
        }

        var beforeUndoIdx = scGetUndoStackIndex();
        var savedPlayhead = activeSeq.getPlayerPosition();
        var savedTargeting = scCaptureTargeting(activeSeq);
        var prevSupUnnest = Boolean($._scSuppressHostEvents);
        $._scSuppressHostEvents = true;

        var qActive = scFindQESequenceByGuid(activeSeq.sequenceID);
        if (plan.neededVideoTracks > activeSeq.videoTracks.numTracks) {
            scEnsureTrackCapacity(qActive, true, plan.neededVideoTracks, activeSeq.videoTracks.numTracks);
        }
        if (plan.neededAudioTracks > activeSeq.audioTracks.numTracks) {
            scEnsureTrackCapacity(qActive, false, plan.neededAudioTracks, activeSeq.audioTracks.numTracks);
        }

        var st = {
            proj: proj,
            seq: activeSeq,
            items: preparedItems,
            itemIdx: 0,
            shiftBatches: plan.shiftBatches,
            shiftIdx: 0,
            allNestsRemoved: false,
            allAddedClips: [],
            wasOpenMap: wasOpenMap,
            beforeUndoIdx: beforeUndoIdx,
            savedPlayheadTicks: savedPlayhead ? String(savedPlayhead.ticks) : "0",
            savedTargeting: savedTargeting,
            prevSuppressHostEvents: prevSupUnnest
        };
        scSyncUnnestCurrentItem(st);
        $._scUnnestState = st;

        if (st.shiftBatches.length > 0) {
            scMakeTimelineCurrent();
            activeSeq.setSelection(st.shiftBatches[0].clips);
            return JSON.stringify({ ok: true, total: preparedItems.length, index: 0, shiftCount: st.shiftBatches.length });
        }

        proj.openSequence(st.subSeq.sequenceID);
        var qSub = scFindQESequenceByGuid(st.subSeq.sequenceID);
        if (qSub && typeof qSub.makeCurrent === "function") {
            try { qSub.makeCurrent(); } catch (eQm) {}
        }
        st.subSeq.setSelection(preparedItems[0].subClips);
        return JSON.stringify({ ok: true, total: preparedItems.length, index: 0, shiftCount: 0 });
    } catch (e) {
        if (typeof prevSupUnnest !== "undefined") {
            $._scSuppressHostEvents = prevSupUnnest;
        }
        $._scUnnestState = null;
        return scJsonResponse(false, "Un-nest step 1 error: " + ((e && e.message) ? e.message : e.toString()));
    }
}

function scUnnestShiftStep1() {
    try {
        var st = $._scUnnestState;
        if (!st || !st.seq || !st.shiftBatches || st.shiftIdx >= st.shiftBatches.length) {
            return scJsonResponse(false, "Missing un-nest shift state.");
        }
        var batch = st.shiftBatches[st.shiftIdx];
        st.proj.openSequence(st.seq.sequenceID);
        scMakeTimelineCurrent();
        var qSeq = scFindQESequenceByGuid(st.seq.sequenceID);
        if (batch.isVideo) {
            if (batch.maxNewT + 1 > st.seq.videoTracks.numTracks) {
                scEnsureTrackCapacity(qSeq, true, batch.maxNewT + 1, st.seq.videoTracks.numTracks);
            }
        } else {
            if (batch.maxNewT + 1 > st.seq.audioTracks.numTracks) {
                scEnsureTrackCapacity(qSeq, false, batch.maxNewT + 1, st.seq.audioTracks.numTracks);
            }
        }

        var shiftMinS = 1e12;
        var shiftMaxE = -1;
        for (var bi0 = 0; bi0 < batch.clips.length; bi0++) {
            var bcl0 = batch.clips[bi0];
            if (!bcl0) continue;
            var bs0 = bcl0.start ? Number(bcl0.start.seconds) : 0;
            var be0 = bcl0.end ? Number(bcl0.end.seconds) : bs0;
            if (bs0 < shiftMinS) shiftMinS = bs0;
            if (be0 > shiftMaxE) shiftMaxE = be0;
        }
        if (shiftMaxE < 0) {
            shiftMinS = Math.max(0, (Number(batch.pasteTicks) || 0) / 254016000000);
            shiftMaxE = shiftMinS + 60;
        }
        st.shiftWinS = Math.max(0, shiftMinS - 1.0);
        st.shiftWinE = shiftMaxE + 2.0;

        for (var i = 0; i < batch.clips.length; i++) {
            try { batch.clips[i].remove(false, false); } catch (eRm) {}
        }

        st.shiftBeforeIds = scSnapshotWindowClipIds(st.seq, st.shiftWinS, st.shiftWinE, 0, 0);
        /* shortcut: shifts video clip only while leaving linked audio unmoved/unlinked, upgrade if Premiere adds vertical TrackItem move API */
        for (var tv = 0; tv < st.seq.videoTracks.numTracks; tv++) {
            var wantV = Boolean(batch.isVideo) && (tv >= batch.targetT);
            scSetTrackTargetedIfChanged(st.seq.videoTracks[tv], wantV, null);
        }
        for (var ta = 0; ta < st.seq.audioTracks.numTracks; ta++) {
            var wantA = (!batch.isVideo) && (ta >= batch.targetT);
            scSetTrackTargetedIfChanged(st.seq.audioTracks[ta], wantA, null);
        }

        st.seq.setPlayerPosition(batch.pasteTicks);
        return '{"ok":true}';
    } catch (e) {
        return scJsonResponse(false, "Un-nest shift step 1 error: " + ((e && e.message) ? e.message : e.toString()));
    }
}

function scUnnestShiftStep2() {
    try {
        var st = $._scUnnestState;
        if (!st || !st.seq || !st.shiftBatches) {
            return scJsonResponse(false, "Missing un-nest shift state.");
        }
        var added = scFindAddedWindowClips(st.seq, st.shiftBeforeIds || { video: {}, audio: {} }, st.shiftWinS || 0, st.shiftWinE || 1e9, 0, 0);
        if (added.length === 0) {
            return scJsonResponse(false, "Un-nest layer shift paste produced no clips.");
        }

        scRestoreTargeting(st.seq, st.savedTargeting);
        st.shiftIdx++;

        if (st.shiftIdx < st.shiftBatches.length) {
            scMakeTimelineCurrent();
            st.seq.setSelection(st.shiftBatches[st.shiftIdx].clips);
            return JSON.stringify({
                ok: true,
                hasMoreShifts: true,
                shiftIndex: st.shiftIdx
            });
        }

        st.proj.openSequence(st.subSeq.sequenceID);
        var qSub = scFindQESequenceByGuid(st.subSeq.sequenceID);
        if (qSub && typeof qSub.makeCurrent === "function") {
            try { qSub.makeCurrent(); } catch (eQm) {}
        }
        st.subSeq.setSelection(st.items[0].subClips);
        return JSON.stringify({
            ok: true,
            hasMoreShifts: false
        });
    } catch (e) {
        return scJsonResponse(false, "Un-nest shift step 2 error: " + ((e && e.message) ? e.message : e.toString()));
    }
}

function scRestoreSingleUnnestItem(seq, item) {
    if (!seq || !item || !item.nestPi) return;
    try {
        if (typeof item.nestPi.setInPoint === "function") item.nestPi.setInPoint(item.nestInTicks, 4);
        if (typeof item.nestPi.setOutPoint === "function") item.nestPi.setOutPoint(item.nestOutTicks, 4);
        if (item.nestVideoTrackIdx >= 0 && seq.videoTracks[item.nestVideoTrackIdx]) {
            seq.videoTracks[item.nestVideoTrackIdx].overwriteClip(item.nestPi, item.nestStartTicks);
        } else if (item.nestAudioTrackIdx >= 0 && seq.audioTracks[item.nestAudioTrackIdx]) {
            seq.audioTracks[item.nestAudioTrackIdx].overwriteClip(item.nestPi, item.nestStartTicks);
        }
    } catch (eRec) {} finally {
        try {
            if (typeof item.nestPi.clearInPoint === "function") item.nestPi.clearInPoint();
            if (typeof item.nestPi.clearOutPoint === "function") item.nestPi.clearOutPoint();
        } catch (eClr) {}
    }
}

function scRestoreUnnestClip(st) {
    if (!st || !st.seq) return;
    if (st.items && st.items.length > 0) {
        for (var i = 0; i < st.items.length; i++) {
            if (st.items[i] && st.items[i].removed) {
                scRestoreSingleUnnestItem(st.seq, st.items[i]);
            }
        }
        return;
    }
    scRestoreSingleUnnestItem(st.seq, st);
}

function scUnnestStep2() {
    try {
        var st = $._scUnnestState;
        if (!st || !st.seq) return scJsonResponse(false, "Missing un-nest state.");
        st.proj.openSequence(st.seq.sequenceID);
        scMakeTimelineCurrent();
        var qSeq = scFindQESequenceByGuid(st.seq.sequenceID);

        var freeV = (st.vSpan > 0)
            ? ((st.targetV !== undefined && st.targetV >= 0) ? st.targetV : 0)
            : 0;
        var freeA = (st.aSpan > 0)
            ? ((st.targetA !== undefined && st.targetA >= 0) ? st.targetA : 0)
            : 0;

        if (st.vSpan > 0 && freeV + st.vSpan > st.seq.videoTracks.numTracks) {
            scEnsureTrackCapacity(qSeq, true, freeV + st.vSpan, st.seq.videoTracks.numTracks);
        }
        if (st.aSpan > 0 && freeA + st.aSpan > st.seq.audioTracks.numTracks) {
            scEnsureTrackCapacity(qSeq, false, freeA + st.aSpan, st.seq.audioTracks.numTracks);
        }

        if (!st.allNestsRemoved) {
            if (st.items && st.items.length > 0) {
                for (var ii = 0; ii < st.items.length; ii++) {
                    var it = st.items[ii];
                    if (it.removeClips) {
                        for (var rci = 0; rci < it.removeClips.length; rci++) {
                            try { it.removeClips[rci].remove(false, false); } catch (eRmIt) {}
                        }
                    }
                    it.removed = true;
                }
            } else if (st.removeClips) {
                for (var i = 0; i < st.removeClips.length; i++) {
                    try { st.removeClips[i].remove(false, false); } catch (eRm) {}
                }
            }
            st.allNestsRemoved = true;
            st.removed = true;
        }

        var uPasteStartSec = (Number(st.pasteTicks) || 0) / 254016000000;
        var uSpanDur = Math.max(0.5, (Number(st.maxClipEndSec) || 0) - (Number(st.minClipStartSec) || 0));
        var uMinBase = (st.minClipStartSec !== undefined && st.minClipStartSec < uPasteStartSec) ? st.minClipStartSec : uPasteStartSec;
        var uMaxBase = (st.maxClipEndSec !== undefined && st.maxClipEndSec > (uPasteStartSec + uSpanDur)) ? st.maxClipEndSec : (uPasteStartSec + uSpanDur);
        st.unnestWinS = Math.max(0, uMinBase - 1.0);
        st.unnestWinE = uMaxBase + 2.0;
        st.beforeIds = scSnapshotWindowClipIds(st.seq, st.unnestWinS, st.unnestWinE, 0, 0);
        for (var tv = 0; tv < st.seq.videoTracks.numTracks; tv++) {
            var wantV = (st.vSpan > 0) && (tv >= freeV);
            scSetTrackTargetedIfChanged(st.seq.videoTracks[tv], wantV, null);
        }
        for (var ta = 0; ta < st.seq.audioTracks.numTracks; ta++) {
            var wantA = (st.aSpan > 0) && (ta >= freeA);
            scSetTrackTargetedIfChanged(st.seq.audioTracks[ta], wantA, null);
        }

        st.seq.setPlayerPosition(st.pasteTicks);
        return '{"ok":true}';
    } catch (e) {
        if ($._scUnnestState && $._scUnnestState.seq) {
            scRestoreTargeting($._scUnnestState.seq, $._scUnnestState.savedTargeting);
        }
        return scJsonResponse(false, "Un-nest step 2 error: " + ((e && e.message) ? e.message : e.toString()));
    }
}

function scUnnestStep3(hasMoreFlag) {
    try {
        var st = $._scUnnestState;
        if (!st || !st.seq) return scJsonResponse(false, "Missing un-nest state.");

        var added = scFindAddedWindowClips(st.seq, st.beforeIds || { video: {}, audio: {} }, st.unnestWinS || 0, st.unnestWinE || 1e9, 0, 0);
        if (added.length === 0 && st.nestPi) {
            // Keep $._scUnnestState intact so scUnnestAbort() performs full undo rollback across ALL selected nests & shifted layers
            return scJsonResponse(false, "Un-nest paste produced no clips; rolling back.");
        }

        if (!st.allAddedClips) st.allAddedClips = [];
        for (var ai = 0; ai < added.length; ai++) {
            st.allAddedClips.push(added[ai]);
        }

        if (Boolean(hasMoreFlag) && st.items && (st.itemIdx + 1) < st.items.length) {
            scRestoreTargeting(st.seq, st.savedTargeting);
            st.itemIdx++;
            scSyncUnnestCurrentItem(st);
            st.proj.openSequence(st.subSeq.sequenceID);
            var qNextSub = scFindQESequenceByGuid(st.subSeq.sequenceID);
            if (qNextSub && typeof qNextSub.makeCurrent === "function") {
                try { qNextSub.makeCurrent(); } catch (eQNext) {}
            }
            st.subSeq.setSelection(st.items[st.itemIdx].subClips);
            return JSON.stringify({
                ok: true,
                hasMore: true,
                index: st.itemIdx,
                count: added.length
            });
        }

        scRestoreTargeting(st.seq, st.savedTargeting);
        try { st.seq.setPlayerPosition(st.savedPlayheadTicks); } catch (ePh) {}

        var totalAdded = st.allAddedClips;
        if (totalAdded.length > 0 && typeof st.seq.setSelection === "function") {
            st.seq.setSelection(totalAdded);
        }

        var closedAny = false;
        if (st.items && st.items.length > 0) {
            var closedSeqIds = {};
            for (var ci = 0; ci < st.items.length; ci++) {
                var itemSub = st.items[ci].subSeq;
                if (!itemSub) continue;
                var sId = String(itemSub.sequenceID || "");
                var wasOpen = (st.wasOpenMap && sId) ? Boolean(st.wasOpenMap[sId]) : Boolean(st.items[ci].subSeqWasOpen);
                if (!wasOpen && !closedSeqIds[sId]) {
                    closedSeqIds[sId] = true;
                    var qSubItem = scFindQESequenceByGuid(itemSub.sequenceID);
                    if (qSubItem && typeof qSubItem.close === "function") {
                        try { qSubItem.close(); closedAny = true; } catch (eClIt) {}
                    }
                }
            }
        } else if (!st.subSeqWasOpen && st.subSeq) {
            var qSub = scFindQESequenceByGuid(st.subSeq.sequenceID);
            if (qSub && typeof qSub.close === "function") {
                try { qSub.close(); closedAny = true; } catch (eCl) {}
            }
        }
        if (closedAny || !st.proj.activeSequence || String(st.proj.activeSequence.sequenceID) !== String(st.seq.sequenceID)) {
            try { st.proj.openSequence(st.seq.sequenceID); } catch (eOp) {}
        }
        scMakeTimelineCurrent();

        var afterUndoIdx = scGetUndoStackIndex();
        var undoSteps = (st.beforeUndoIdx !== null && st.beforeUndoIdx !== undefined && afterUndoIdx !== null && afterUndoIdx > st.beforeUndoIdx)
            ? (afterUndoIdx - st.beforeUndoIdx)
            : 0;
        var postSig = "";
        try { postSig = scInspectPremiereSelection().sig || ""; } catch (eSig) { postSig = ""; }

        var unnestedNests = st.items ? st.items.length : 1;
        var beforeUndoVal = (st.beforeUndoIdx !== undefined) ? st.beforeUndoIdx : null;
        $._scSuppressHostEvents = Boolean(st.prevSuppressHostEvents);
        $._scUnnestState = null;
        $._scLastDispatchedSig = "";
        scDispatchSelectionChanged();
        return JSON.stringify({
            ok: true,
            count: totalAdded.length,
            unnestedNests: unnestedNests,
            beforeUndoIdx: beforeUndoVal,
            afterUndoIdx: afterUndoIdx,
            undoSteps: undoSteps,
            postSig: postSig
        });
    } catch (e) {
        // Keep $._scUnnestState intact so client's scUnnestAbort() can roll back all nests cleanly
        return scJsonResponse(false, "Un-nest step 3 error: " + ((e && e.message) ? e.message : e.toString()));
    }
}

function scUnnestAbort() {
    var st = $._scUnnestState;
    try {
        if (!st) return '{"ok":true}';
        var rolledBackViaUndo = false;
        if (st.beforeUndoIdx !== null && st.beforeUndoIdx !== undefined) {
            var targetUndo = Number(st.beforeUndoIdx);
            var curUndo = isNaN(targetUndo) ? null : scGetUndoStackIndex();
            if (curUndo !== null && curUndo > targetUndo) {
                var guard = 0;
                while (curUndo > targetUndo && guard < 100) {
                    try { qe.project.undo(); } catch (eUnd) { break; }
                    guard++;
                    var nextUndo = scGetUndoStackIndex();
                    if (nextUndo === null || nextUndo >= curUndo) break;
                    curUndo = nextUndo;
                }
                rolledBackViaUndo = (curUndo <= targetUndo);
            }
        }
        if (st.seq) {
            try { st.proj.openSequence(st.seq.sequenceID); } catch (eOp) {}
            scRestoreTargeting(st.seq, st.savedTargeting);
            try { st.seq.setPlayerPosition(st.savedPlayheadTicks); } catch (ePh) {}
            if (!rolledBackViaUndo && st.removed) {
                scRestoreUnnestClip(st);
            }
        }
        if (st.items && st.items.length > 0) {
            var closedSeqIds = {};
            for (var ci = 0; ci < st.items.length; ci++) {
                var itemSub = st.items[ci].subSeq;
                if (!itemSub) continue;
                var sId = String(itemSub.sequenceID || "");
                var wasOpen = (st.wasOpenMap && sId) ? Boolean(st.wasOpenMap[sId]) : Boolean(st.items[ci].subSeqWasOpen);
                if (!wasOpen && !closedSeqIds[sId]) {
                    closedSeqIds[sId] = true;
                    var qSubItem = scFindQESequenceByGuid(itemSub.sequenceID);
                    if (qSubItem && typeof qSubItem.close === "function") {
                        try { qSubItem.close(); } catch (eClIt) {}
                    }
                }
            }
        } else if (!st.subSeqWasOpen && st.subSeq) {
            var qSub = scFindQESequenceByGuid(st.subSeq.sequenceID);
            if (qSub && typeof qSub.close === "function") {
                try { qSub.close(); } catch (eCl) {}
            }
        }
        scMakeTimelineCurrent();
        return '{"ok":true}';
    } catch (e) {
        return scJsonResponse(false, "Un-nest abort error: " + ((e && e.message) ? e.message : e.toString()));
    } finally {
        $._scSuppressHostEvents = st ? Boolean(st.prevSuppressHostEvents) : false;
        $._scUnnestState = null;
        $._scLastDispatchedSig = "";
    }
}

function scUndoUnnest(targetUndoIdx, expectedAfterIdx, maxSteps) {
    try {
        var target = Number(targetUndoIdx);
        if (isNaN(target)) return scJsonResponse(false, "Invalid undo target index.");
        var curIdx = scGetUndoStackIndex();
        if (curIdx === null) return scJsonResponse(false, "Premiere undo stack is unavailable.");
        if (expectedAfterIdx !== null && expectedAfterIdx !== undefined && !isNaN(Number(expectedAfterIdx))) {
            if (curIdx !== Number(expectedAfterIdx)) {
                return scJsonResponse(false, "Cannot undo un-nest: timeline history changed.");
            }
        }
        var safeCap = Math.min(Math.max(1, Number(maxSteps) || 1), 100);
        var steps = 0;
        while (curIdx > target && steps < safeCap) {
            qe.project.undo();
            steps++;
            var nextIdx = scGetUndoStackIndex();
            if (nextIdx === null || nextIdx >= curIdx) break;
            curIdx = nextIdx;
        }
        scMakeTimelineCurrent();
        $._scLastDispatchedSig = "";
        scDispatchSelectionChanged();
        return JSON.stringify({
            ok: true,
            undoneSteps: steps,
            finalUndoIdx: curIdx
        });
    } catch (e) {
        return scJsonResponse(false, "Un-nest undo error: " + ((e && e.message) ? e.message : e.toString()));
    }
}
