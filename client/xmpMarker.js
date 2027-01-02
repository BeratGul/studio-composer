(function (root) {
    "use strict";

    let fs = null;
    let crypto = null;
    if (typeof require === "function") {
        try { fs = require("fs"); } catch (e) {}
        try { crypto = require("crypto"); } catch (e) {}
    } else if (root && root.cep_node && typeof root.cep_node.require === "function") {
        try { fs = root.cep_node.require("fs"); } catch (e) {}
        try { crypto = root.cep_node.require("crypto"); } catch (e) {}
    }

    const COMMENT_LABEL = "Studio Composer";
    const MAX_XMP_SCAN_BYTES = 262144;
    const RIFF_COPY_CHUNK_BYTES = 65536;

    function clamp01(val) {
        const n = Number(val);
        if (!isFinite(n)) return 0;
        return Math.max(0, Math.min(1, n));
    }

    function decodeXmlEntities(str) {
        if (!str) return "";
        return String(str)
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&quot;/g, "\"")
            .replace(/&apos;/g, "'")
            .replace(/&amp;/g, "&");
    }

    function escapeRegExp(str) {
        return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    function generateGuid() {
        if (crypto && typeof crypto.randomUUID === "function") {
            return crypto.randomUUID();
        }
        return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
            const r = (Math.random() * 16) | 0;
            const v = c === "x" ? r : (r & 0x3) | 0x8;
            return v.toString(16);
        });
    }

    /**
     * Parses Adobe XMP frame rate formats such as "f96000", "f48000s2", or "48000".
     * Returns { rate, scale } or null when invalid.
     */
    function parseXmpFrameRate(raw) {
        if (raw === undefined || raw === null) return null;
        const s = String(raw).trim();
        if (!s) return null;
        let m = /^f(\d+)(?:s(\d+))?$/i.exec(s);
        if (m) {
            const rate = Number(m[1]);
            const scale = m[2] ? Number(m[2]) : 1;
            if (isFinite(rate) && rate > 0 && isFinite(scale) && scale > 0) {
                return { rate: rate, scale: scale };
            }
            return null;
        }
        m = /^(\d+(?:\.\d+)?)$/.exec(s);
        if (m) {
            const num = Number(m[1]);
            if (isFinite(num) && num > 0) return { rate: num, scale: 1 };
        }
        return null;
    }

    /**
     * Finds top-level balanced XML elements matching tagName, tracking nested depth.
     */
    function findBalancedElements(xml, tagName) {
        const results = [];
        if (!xml || !tagName) return results;
        const openRe = new RegExp("<" + escapeRegExp(tagName) + "(?=[\\s>/])", "g");
        const tokenRe = new RegExp("<(\\/?)" + escapeRegExp(tagName) + "(?=[\\s>/])", "g");
        let pos = 0;
        while (pos < xml.length) {
            openRe.lastIndex = pos;
            const first = openRe.exec(xml);
            if (!first) break;
            const start = first.index;
            let depth = 0;
            tokenRe.lastIndex = start;
            let matched = false;
            let tok;
            while ((tok = tokenRe.exec(xml)) !== null) {
                const isClose = tok[1] === "/";
                // Skip '>' inside quoted attribute values (e.g. xmpDM:comment="A > B")
                let gtIdx = -1;
                let inQuote = "";
                for (let qi = tok.index; qi < xml.length; qi++) {
                    const ch = xml[qi];
                    if (inQuote) {
                        if (ch === inQuote) inQuote = "";
                    } else if (ch === '"' || ch === "'") {
                        inQuote = ch;
                    } else if (ch === ">") {
                        gtIdx = qi;
                        break;
                    }
                }
                if (gtIdx === -1) break;
                const tagEndBefore = xml.slice(tok.index, gtIdx).trimEnd();
                const isSelfClosing = !isClose && tagEndBefore.endsWith("/");
                if (isClose) {
                    depth--;
                    if (depth === 0) {
                        const end = gtIdx + 1;
                        results.push({
                            start: start,
                            end: end,
                            text: xml.slice(start, end),
                            selfClosing: false
                        });
                        pos = end;
                        matched = true;
                        break;
                    }
                } else {
                    if (depth === 0 && isSelfClosing) {
                        const end = gtIdx + 1;
                        results.push({
                            start: start,
                            end: end,
                            text: xml.slice(start, end),
                            selfClosing: true
                        });
                        pos = end;
                        matched = true;
                        break;
                    }
                    if (!isSelfClosing) depth++;
                }
                tokenRe.lastIndex = gtIdx + 1;
            }
            if (!matched) {
                pos = start + 1;
            }
        }
        return results;
    }

    function extractXmpField(fragment, fieldName) {
        if (!fragment || !fieldName) return null;
        const esc = escapeRegExp(fieldName);
        const elemRe = new RegExp("<(?:xmpDM:)?(" + esc + ")\\b[^>]*>([\\s\\S]*?)<\\/(?:xmpDM:)?\\1>", "i");
        const elemMatch = elemRe.exec(fragment);
        if (elemMatch) {
            return decodeXmlEntities(elemMatch[2].trim());
        }
        const attrRe = new RegExp("\\b(?:xmpDM:)?(?:" + esc + ")\\s*=\\s*\"([^\"]*)\"", "i");
        const attrMatch = attrRe.exec(fragment);
        if (attrMatch) {
            return decodeXmlEntities(attrMatch[1]);
        }
        const singleAttrRe = new RegExp("\\b(?:xmpDM:)?(?:" + esc + ")\\s*=\\s*'([^']*)'", "i");
        const singleAttrMatch = singleAttrRe.exec(fragment);
        if (singleAttrMatch) {
            return decodeXmlEntities(singleAttrMatch[1]);
        }
        return null;
    }

    function parseXmpCueMarker(xml, fallbackSampleRate) {
        if (!xml || typeof xml !== "string") return null;
        const tracksElems = findBalancedElements(xml, "xmpDM:Tracks");
        if (!tracksElems.length) return null;
        const bagElems = findBalancedElements(tracksElems[0].text, "rdf:Bag");
        const trackItems = findBalancedElements(bagElems.length ? bagElems[0].text : tracksElems[0].text, "rdf:li");
        if (!trackItems.length) return null;

        let chosenCueTrack = null;
        let sawAnyCueTrack = false;
        let firstWithMarkers = null;
        for (let i = 0; i < trackItems.length; i++) {
            const tr = trackItems[i];
            const tType = (extractXmpField(tr.text, "trackType") || "").trim().toLowerCase();
            const tName = (extractXmpField(tr.text, "trackName") || "").trim().toLowerCase();
            const mContainers = findBalancedElements(tr.text, "xmpDM:markers");
            let hasActualMarkers = false;
            if (mContainers.length > 0) {
                const seqCheck = findBalancedElements(mContainers[0].text, "rdf:Seq");
                const liCheck = findBalancedElements(seqCheck.length ? seqCheck[0].text : mContainers[0].text, "rdf:li");
                hasActualMarkers = liCheck.length > 0;
            }
            const isCue = tType === "cue" || tName.indexOf("cue") !== -1;
            if (isCue) {
                sawAnyCueTrack = true;
                if (hasActualMarkers) {
                    chosenCueTrack = tr;
                    break;
                }
            } else if (!firstWithMarkers && hasActualMarkers) {
                firstWithMarkers = tr;
            }
        }
        const chosenTrack = sawAnyCueTrack ? chosenCueTrack : firstWithMarkers;
        if (!chosenTrack) return null;

        const markersContainers = findBalancedElements(chosenTrack.text, "xmpDM:markers");
        if (!markersContainers.length) return null;
        const seqElems = findBalancedElements(markersContainers[0].text, "rdf:Seq");
        const markerItems = findBalancedElements(seqElems.length ? seqElems[0].text : markersContainers[0].text, "rdf:li");
        if (!markerItems.length) return null;

        const frameRateStr = extractXmpField(chosenTrack.text, "frameRate");
        const fr = parseXmpFrameRate(frameRateStr) || {
            rate: (isFinite(fallbackSampleRate) && fallbackSampleRate > 0) ? fallbackSampleRate : 1000,
            scale: 1
        };

        let fallbackCandidate = null;
        for (let i = 0; i < markerItems.length; i++) {
            const itemText = markerItems[i].text;
            const stRaw = extractXmpField(itemText, "startTime");
            if (stRaw === null || stRaw === "") continue;
            const startTime = Number(stRaw);
            if (!isFinite(startTime) || startTime < 0) continue;

            const comment = extractXmpField(itemText, "comment") || "";
            const name = extractXmpField(itemText, "name") || "";
            const seconds = (startTime * fr.scale) / fr.rate;
            const candidate = {
                seconds: seconds,
                startTime: startTime,
                frameRateStr: frameRateStr || ("f" + fr.rate + (fr.scale !== 1 ? "s" + fr.scale : "")),
                comment: comment,
                name: name,
                trackCount: trackItems.length
            };
            if (comment.trim().toLowerCase() === COMMENT_LABEL.toLowerCase() ||
                name.trim().toLowerCase() === COMMENT_LABEL.toLowerCase()) {
                return candidate;
            }
            if (!fallbackCandidate) fallbackCandidate = candidate;
        }
        return fallbackCandidate;
    }

    /**
     * Walks RIFF/WAVE chunk headers via pread seeks without loading audio data into RAM.
     */
    function scanWavChunks(fd, fileSize) {
        if (!fs || fd === null || fd === undefined || !isFinite(fileSize) || fileSize < 12) return null;
        const riffHdr = Buffer.alloc(12);
        if (fs.readSync(fd, riffHdr, 0, 12, 0) < 12) return null;
        if (riffHdr.toString("ascii", 0, 4) !== "RIFF" || riffHdr.toString("ascii", 8, 12) !== "WAVE") {
            return null;
        }

        const riffDeclaredSize = riffHdr.readUInt32LE(4);
        // Bound traversal to declared RIFF size so trailing ID3v1/pad bytes after WAVE never fail parsing
        const scanEnd = (riffDeclaredSize >= 4 && (8 + riffDeclaredSize) <= fileSize)
            ? (8 + riffDeclaredSize)
            : fileSize;

        const chunks = [];
        let sampleRate = 0;
        let byteRate = 0;
        let numChannels = 0;
        let bitsPerSample = 0;
        let dataSize = 0;
        let pmxChunk = null;

        let offset = 12;
        const chunkHdr = Buffer.alloc(8);
        while (offset + 8 <= scanEnd) {
            const nRead = fs.readSync(fd, chunkHdr, 0, 8, offset);
            if (nRead < 8) break;
            const id = chunkHdr.toString("latin1", 0, 4);
            const size = chunkHdr.readUInt32LE(4);
            const dataOffset = offset + 8;
            if (dataOffset + size > scanEnd) return null;
            const paddedSize = size + (size & 1);
            const entry = {
                id: id,
                headerOffset: offset,
                dataOffset: dataOffset,
                size: size,
                paddedSize: (dataOffset + paddedSize <= scanEnd) ? paddedSize : size
            };
            chunks.push(entry);

            if (id === "fmt " && size >= 16) {
                const fmtBuf = Buffer.alloc(Math.min(size, 40));
                if (fs.readSync(fd, fmtBuf, 0, fmtBuf.length, dataOffset) >= 16) {
                    numChannels = fmtBuf.readUInt16LE(2);
                    sampleRate = fmtBuf.readUInt32LE(4);
                    byteRate = fmtBuf.readUInt32LE(8);
                    bitsPerSample = fmtBuf.readUInt16LE(14);
                }
            } else if (id === "data") {
                dataSize = size;
            } else if (id === "_PMX") {
                pmxChunk = entry;
            }

            const nextOffset = dataOffset + paddedSize;
            if (nextOffset <= offset) break;
            offset = nextOffset;
        }

        const durationSec = (byteRate > 0 && dataSize > 0) ? (dataSize / byteRate) : 0;
        return {
            sampleRate: sampleRate,
            byteRate: byteRate,
            numChannels: numChannels,
            bitsPerSample: bitsPerSample,
            dataSize: dataSize,
            durationSec: durationSec,
            pmxChunk: pmxChunk,
            chunks: chunks
        };
    }

    function readPmxXmlFromFd(fd, pmxChunk) {
        if (!pmxChunk || pmxChunk.size <= 0 || pmxChunk.size > 16 * 1024 * 1024) return null;
        const buf = Buffer.alloc(pmxChunk.size);
        const bytesRead = fs.readSync(fd, buf, 0, pmxChunk.size, pmxChunk.dataOffset);
        if (bytesRead <= 0) return null;
        if (bytesRead >= 2 && buf[0] === 0xFF && buf[1] === 0xFE) {
            return buf.toString("utf16le", 2, bytesRead).replace(/\0+$/, "");
        }
        if (bytesRead >= 2 && buf[0] === 0xFE && buf[1] === 0xFF) {
            const evenLen = (bytesRead - 2) & ~1;
            if (evenLen <= 0) return "";
            const swapped = Buffer.from(buf.subarray(2, 2 + evenLen));
            swapped.swap16();
            return swapped.toString("utf16le").replace(/\0+$/, "");
        }
        return buf.toString("utf8", 0, bytesRead).replace(/\0+$/, "");
    }

    function readAudioXmpMarker(filePath, knownDurationSec) {
        if (!fs || !filePath) return null;
        let fd = null;
        try {
            const st = fs.statSync(filePath);
            if (!st || !st.isFile() || st.size < 16) return null;
            const isWav = /\.wav$/i.test(filePath);
            fd = fs.openSync(filePath, "r");

            if (isWav) {
                const info = scanWavChunks(fd, st.size);
                if (!info || !info.pmxChunk) return null;
                const xml = readPmxXmlFromFd(fd, info.pmxChunk);
                if (!xml) return null;
                const parsed = parseXmpCueMarker(xml, info.sampleRate);
                if (!parsed) return null;
                const durationSec = info.durationSec > 0 ? info.durationSec : (Number(knownDurationSec) || 0);
                if (!(durationSec > 0)) return null;
                return {
                    seconds: parsed.seconds,
                    ratio: clamp01(parsed.seconds / durationSec),
                    durationSec: durationSec,
                    sampleRate: info.sampleRate,
                    source: "wav_pmx"
                };
            }

            // Read head + tail slices for embedded Adobe XMP packets in MP3/AIFF/M4A/FLAC/OGG
            const headLen = Math.min(st.size, MAX_XMP_SCAN_BYTES);
            const headBuf = Buffer.alloc(headLen);
            fs.readSync(fd, headBuf, 0, headLen, 0);
            const slices = [headBuf.toString("utf8")];
            if (st.size > headLen) {
                const tailOffset = Math.max(headLen, st.size - MAX_XMP_SCAN_BYTES);
                const tailLen = st.size - tailOffset;
                if (tailLen > 0) {
                    const tailBuf = Buffer.alloc(tailLen);
                    fs.readSync(fd, tailBuf, 0, tailLen, tailOffset);
                    slices.push(tailBuf.toString("utf8"));
                }
            }

            for (let s = 0; s < slices.length; s++) {
                const text = slices[s];
                const startIdx = text.indexOf("<x:xmpmeta");
                if (startIdx === -1) continue;
                const endIdx = text.indexOf("</x:xmpmeta>", startIdx);
                if (endIdx === -1) continue;
                const xmlPacket = text.slice(startIdx, endIdx + "</x:xmpmeta>".length);
                const parsed = parseXmpCueMarker(xmlPacket, 48000);
                if (!parsed) continue;
                const dur = Number(knownDurationSec) || 0;
                return {
                    seconds: parsed.seconds,
                    ratio: dur > 0 ? clamp01(parsed.seconds / dur) : null,
                    durationSec: dur,
                    source: "embedded_xmp"
                };
            }
            return null;
        } catch (err) {
            return null;
        } finally {
            if (fd !== null) {
                try { fs.closeSync(fd); } catch (e) {}
            }
        }
    }

    function buildMarkerLiXml(startTime, guid) {
        return `<rdf:li rdf:parseType="Resource"><xmpDM:startTime>${startTime}</xmpDM:startTime><xmpDM:comment>${COMMENT_LABEL}</xmpDM:comment><xmpDM:guid>${guid}</xmpDM:guid></rdf:li>`;
    }

    function buildCueTrackLiXml(frameRateStr, startTime, guid) {
        return `<rdf:li rdf:parseType="Resource"><xmpDM:trackName>CuePoint Markers</xmpDM:trackName><xmpDM:trackType>Cue</xmpDM:trackType><xmpDM:frameRate>${frameRateStr}</xmpDM:frameRate><xmpDM:markers><rdf:Seq>${buildMarkerLiXml(startTime, guid)}</rdf:Seq></xmpDM:markers></rdf:li>`;
    }

    function ensureRdfDescriptionOpen(xml) {
        const descOpenMatch = /<rdf:Description\b([^>]*?)(\/?)>/i.exec(xml);
        if (!descOpenMatch) return null;
        let attrs = descOpenMatch[1] || "";
        const isSelfClosing = descOpenMatch[2] === "/";
        if (!/\bxmlns:xmpDM\s*=/.test(attrs)) {
            attrs += ' xmlns:xmpDM="http://ns.adobe.com/xmp/1.0/DynamicMedia/"';
        }
        const replacement = isSelfClosing
            ? `<rdf:Description${attrs}></rdf:Description>`
            : `<rdf:Description${attrs}>`;
        return xml.slice(0, descOpenMatch.index) + replacement + xml.slice(descOpenMatch.index + descOpenMatch[0].length);
    }

    function updateXmlField(fragment, fieldName, value) {
        const escName = escapeRegExp(fieldName);
        const elemRe = new RegExp(`(<(?:xmpDM:)?${escName}\\b[^>]*>)[\\s\\S]*?(<\\/(?:xmpDM:)?${escName}>)`, "i");
        if (elemRe.test(fragment)) {
            return fragment.replace(elemRe, `$1${value}$2`);
        }
        const dqRe = new RegExp(`(\\b(?:xmpDM:)?${escName}\\s*=\\s*")[^"]*(")`, "i");
        if (dqRe.test(fragment)) {
            return fragment.replace(dqRe, `$1${value}$2`);
        }
        const sqRe = new RegExp(`(\\b(?:xmpDM:)?${escName}\\s*=\\s*')[^']*(')`, "i");
        if (sqRe.test(fragment)) {
            return fragment.replace(sqRe, `$1${value}$2`);
        }
        return null;
    }

    function updateExistingMarkerFragment(liText, startTime, guid) {
        let updated = liText;
        const innerDescElems = findBalancedElements(updated, "rdf:Description");
        if (innerDescElems.length > 0) {
            const desc = innerDescElems[0];
            let dText = desc.text;
            const applyInDesc = (fld, val) => {
                const res = updateXmlField(dText, fld, val);
                if (res !== null) {
                    dText = res;
                } else if (desc.selfClosing || /\/>\s*$/.test(dText.trim())) {
                    dText = dText.replace(/\s*\/>\s*$/, ` xmpDM:${fld}="${val}"/>`);
                } else {
                    dText = dText.replace(/<\/rdf:Description>\s*$/i, `<xmpDM:${fld}>${val}</xmpDM:${fld}></rdf:Description>`);
                }
            };
            applyInDesc("startTime", startTime);
            applyInDesc("comment", COMMENT_LABEL);
            if (!/<xmpDM:guid\b/i.test(dText) && !/\bxmpDM:guid\s*=/i.test(dText)) {
                applyInDesc("guid", guid);
            }
            return updated.slice(0, desc.start) + dText + updated.slice(desc.end);
        }

        if (/\/>\s*$/.test(updated.trim())) {
            let expanded = updated;
            const stRes = updateXmlField(expanded, "startTime", startTime);
            expanded = stRes !== null ? stRes : expanded.replace(/\s*\/>\s*$/, ` xmpDM:startTime="${startTime}"/>`);
            const cmtRes = updateXmlField(expanded, "comment", COMMENT_LABEL);
            expanded = cmtRes !== null ? cmtRes : expanded.replace(/\s*\/>\s*$/, ` xmpDM:comment="${COMMENT_LABEL}"/>`);
            if (!/<xmpDM:guid\b/i.test(expanded) && !/\bxmpDM:guid\s*=/i.test(expanded)) {
                expanded = expanded.replace(/\s*\/>\s*$/, ` xmpDM:guid="${guid}"/>`);
            }
            if (!/\brdf:parseType\s*=/.test(expanded)) {
                expanded = expanded.replace(/^<rdf:li\b/i, '<rdf:li rdf:parseType="Resource"');
            }
            return expanded;
        }

        const stRes = updateXmlField(updated, "startTime", startTime);
        updated = stRes !== null ? stRes : updated.replace(/<\/rdf:li>\s*$/i, `<xmpDM:startTime>${startTime}</xmpDM:startTime></rdf:li>`);
        const cmtRes = updateXmlField(updated, "comment", COMMENT_LABEL);
        updated = cmtRes !== null ? cmtRes : updated.replace(/<\/rdf:li>\s*$/i, `<xmpDM:comment>${COMMENT_LABEL}</xmpDM:comment></rdf:li>`);
        if (!/<xmpDM:guid\b/i.test(updated) && !/\bxmpDM:guid\s*=/i.test(updated)) {
            updated = updated.replace(/<\/rdf:li>\s*$/i, `<xmpDM:guid>${guid}</xmpDM:guid></rdf:li>`);
        }
        return updated;
    }

    function expandSelfClosingTag(xml, elem, tagName) {
        if (!elem.selfClosing) return elem;
        let innerOpen = elem.text.replace(/\s*\/>\s*$/, ">");
        if (tagName === "rdf:li" && !/\brdf:parseType\s*=/.test(innerOpen)) {
            innerOpen = innerOpen.replace(/^<rdf:li\b/i, '<rdf:li rdf:parseType="Resource"');
        }
        const expanded = innerOpen + "</" + tagName + ">";
        return {
            start: elem.start,
            end: elem.start + expanded.length,
            text: expanded,
            selfClosing: false,
            _rawOriginalLen: elem.text.length
        };
    }

    function upsertXmpCueMarkerXml(existingXml, markerSec, sampleRate) {
        const sr = (isFinite(sampleRate) && sampleRate > 0) ? Math.round(sampleRate) : 48000;

        if (markerSec === null || markerSec === undefined) {
            if (!existingXml || typeof existingXml !== "string") {
                return { xml: null, changed: false };
            }
            const tracksElems = findBalancedElements(existingXml, "xmpDM:Tracks");
            if (!tracksElems.length) return { xml: existingXml, changed: false };
            const tracksElem = tracksElems[0];
            const bagElems = findBalancedElements(tracksElem.text, "rdf:Bag");
            const container = bagElems.length ? bagElems[0] : tracksElem;
            const trackItems = findBalancedElements(container.text, "rdf:li");

            let cueTrack = null;
            for (let i = 0; i < trackItems.length; i++) {
                const tType = (extractXmpField(trackItems[i].text, "trackType") || "").trim().toLowerCase();
                const tName = (extractXmpField(trackItems[i].text, "trackName") || "").trim().toLowerCase();
                if (tType === "cue" || tName.indexOf("cue") !== -1) {
                    cueTrack = trackItems[i];
                    break;
                }
            }
            if (!cueTrack) return { xml: existingXml, changed: false };

            const markersElems = findBalancedElements(cueTrack.text, "xmpDM:markers");
            if (!markersElems.length) return { xml: existingXml, changed: false };
            const markersElem = markersElems[0];
            const seqElems = findBalancedElements(markersElem.text, "rdf:Seq");
            if (!seqElems.length) return { xml: existingXml, changed: false };
            const seqElem = seqElems[0];
            const markerItems = findBalancedElements(seqElem.text, "rdf:li");
            if (!markerItems.length) return { xml: existingXml, changed: false };

            const scIndices = [];
            for (let i = 0; i < markerItems.length; i++) {
                const comment = (extractXmpField(markerItems[i].text, "comment") || "").trim().toLowerCase();
                const name = (extractXmpField(markerItems[i].text, "name") || "").trim().toLowerCase();
                if (comment === COMMENT_LABEL.toLowerCase() || name === COMMENT_LABEL.toLowerCase()) {
                    scIndices.push(i);
                }
            }

            let removeSet = null;
            if (scIndices.length > 0) {
                removeSet = new Set(scIndices);
            } else if (markerItems.length === 1) {
                removeSet = new Set([0]);
            } else {
                return { xml: existingXml, changed: false };
            }

            let newSeqText = "";
            let cursor = 0;
            for (let i = 0; i < markerItems.length; i++) {
                const item = markerItems[i];
                newSeqText += seqElem.text.slice(cursor, item.start);
                if (!removeSet.has(i)) {
                    newSeqText += item.text;
                }
                cursor = item.end;
            }
            newSeqText += seqElem.text.slice(cursor);

            const absSeqStart = tracksElem.start + (bagElems.length ? bagElems[0].start : 0) + cueTrack.start + markersElem.start + seqElem.start;
            const absSeqEnd = absSeqStart + seqElem.text.length;
            const updatedXml = existingXml.slice(0, absSeqStart) + newSeqText + existingXml.slice(absSeqEnd);
            return { xml: updatedXml, changed: updatedXml !== existingXml };
        }

        const safeSec = Math.max(0, Number(markerSec) || 0);
        const guid = generateGuid();

        const hasExistingContent = typeof existingXml === "string" && existingXml.trim().length > 0;
        if (!existingXml || typeof existingXml !== "string" || !/<rdf:Description\b/i.test(existingXml)) {
            if (hasExistingContent) {
                return { xml: existingXml, changed: false, unsupported: true };
            }
            const frameRateStr = "f" + sr;
            const startTime = Math.round(safeSec * sr);
            const packet =
                `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>\n` +
                `<x:xmpmeta xmlns:x="adobe:ns:meta/">\n` +
                ` <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">\n` +
                `  <rdf:Description rdf:about="" xmlns:xmpDM="http://ns.adobe.com/xmp/1.0/DynamicMedia/">\n` +
                `   <xmpDM:Tracks>\n` +
                `    <rdf:Bag>\n` +
                `     ${buildCueTrackLiXml(frameRateStr, startTime, guid)}\n` +
                `    </rdf:Bag>\n` +
                `   </xmpDM:Tracks>\n` +
                `  </rdf:Description>\n` +
                ` </rdf:RDF>\n` +
                `</x:xmpmeta>\n` +
                `<?xpacket end="w"?>`;
            return { xml: packet, changed: true };
        }

        const xmlWithNs = ensureRdfDescriptionOpen(existingXml);
        if (!xmlWithNs) return { xml: existingXml, changed: false };

        const tracksElems = findBalancedElements(xmlWithNs, "xmpDM:Tracks");
        if (!tracksElems.length) {
            const frameRateStr = "f" + sr;
            const startTime = Math.round(safeSec * sr);
            const newTracksBlock = `<xmpDM:Tracks><rdf:Bag>${buildCueTrackLiXml(frameRateStr, startTime, guid)}</rdf:Bag></xmpDM:Tracks>`;
            const firstDesc = findBalancedElements(xmlWithNs, "rdf:Description")[0];
            const closeDescIdx = firstDesc ? firstDesc.text.lastIndexOf("</rdf:Description>") : -1;
            if (!firstDesc || closeDescIdx === -1) return { xml: existingXml, changed: false };
            const absCloseIdx = firstDesc.start + closeDescIdx;
            const updatedXml = xmlWithNs.slice(0, absCloseIdx) + newTracksBlock + xmlWithNs.slice(absCloseIdx);
            return { xml: updatedXml, changed: true };
        }

        const tracksElem = expandSelfClosingTag(xmlWithNs, tracksElems[0], "xmpDM:Tracks");
        const tracksRawLen = tracksElem._rawOriginalLen || tracksElem.text.length;
        const bagElems = findBalancedElements(tracksElem.text, "rdf:Bag");

        if (!bagElems.length) {
            const frameRateStr = "f" + sr;
            const startTime = Math.round(safeSec * sr);
            const newBag = `<rdf:Bag>${buildCueTrackLiXml(frameRateStr, startTime, guid)}</rdf:Bag>`;
            const closeIdx = tracksElem.text.lastIndexOf("</xmpDM:Tracks>");
            const newTracksText = tracksElem.text.slice(0, closeIdx) + newBag + tracksElem.text.slice(closeIdx);
            const updatedXml = xmlWithNs.slice(0, tracksElem.start) + newTracksText + xmlWithNs.slice(tracksElem.start + tracksRawLen);
            return { xml: updatedXml, changed: true };
        }

        const bagElem = expandSelfClosingTag(tracksElem.text, bagElems[0], "rdf:Bag");
        const bagRawLen = bagElem._rawOriginalLen || bagElem.text.length;
        const trackItems = findBalancedElements(bagElem.text, "rdf:li");

        let cueTrack = null;
        for (let i = 0; i < trackItems.length; i++) {
            const tType = (extractXmpField(trackItems[i].text, "trackType") || "").trim().toLowerCase();
            const tName = (extractXmpField(trackItems[i].text, "trackName") || "").trim().toLowerCase();
            if (tType === "cue" || tName.indexOf("cue") !== -1) {
                cueTrack = trackItems[i];
                break;
            }
        }

        if (!cueTrack) {
            const frameRateStr = "f" + sr;
            const startTime = Math.round(safeSec * sr);
            const newTrackLi = buildCueTrackLiXml(frameRateStr, startTime, guid);
            const closeBagIdx = bagElem.text.lastIndexOf("</rdf:Bag>");
            const newBagText = bagElem.text.slice(0, closeBagIdx) + newTrackLi + bagElem.text.slice(closeBagIdx);
            const absBagStart = tracksElem.start + bagElem.start;
            const updatedXml = xmlWithNs.slice(0, absBagStart) + newBagText + xmlWithNs.slice(absBagStart + bagRawLen);
            return { xml: updatedXml, changed: true };
        }

        const expandedCueTrack = expandSelfClosingTag(bagElem.text, cueTrack, "rdf:li");
        const cueTrackRawLen = expandedCueTrack._rawOriginalLen || expandedCueTrack.text.length;
        const frameRateRaw = extractXmpField(expandedCueTrack.text, "frameRate");
        const fr = parseXmpFrameRate(frameRateRaw) || { rate: sr, scale: 1 };
        const startTime = Math.max(0, Math.round((safeSec * fr.rate) / fr.scale));

        const markersElems = findBalancedElements(expandedCueTrack.text, "xmpDM:markers");
        let newCueTrackText;
        if (!markersElems.length) {
            const markersBlock = `<xmpDM:markers><rdf:Seq>${buildMarkerLiXml(startTime, guid)}</rdf:Seq></xmpDM:markers>`;
            const closeLiIdx = expandedCueTrack.text.lastIndexOf("</rdf:li>");
            newCueTrackText = expandedCueTrack.text.slice(0, closeLiIdx) + markersBlock + expandedCueTrack.text.slice(closeLiIdx);
        } else {
            const markersElem = expandSelfClosingTag(expandedCueTrack.text, markersElems[0], "xmpDM:markers");
            const markersRawLen = markersElem._rawOriginalLen || markersElem.text.length;
            const seqElems = findBalancedElements(markersElem.text, "rdf:Seq");
            let newMarkersText;
            if (!seqElems.length) {
                const seqBlock = `<rdf:Seq>${buildMarkerLiXml(startTime, guid)}</rdf:Seq>`;
                const closeMarkersIdx = markersElem.text.lastIndexOf("</xmpDM:markers>");
                newMarkersText = markersElem.text.slice(0, closeMarkersIdx) + seqBlock + markersElem.text.slice(closeMarkersIdx);
            } else {
                const seqElem = expandSelfClosingTag(markersElem.text, seqElems[0], "rdf:Seq");
                const seqRawLen = seqElem._rawOriginalLen || seqElem.text.length;
                const markerItems = findBalancedElements(seqElem.text, "rdf:li");

                let targetIdx = -1;
                for (let i = 0; i < markerItems.length; i++) {
                    const c = (extractXmpField(markerItems[i].text, "comment") || "").trim().toLowerCase();
                    const n = (extractXmpField(markerItems[i].text, "name") || "").trim().toLowerCase();
                    if (c === COMMENT_LABEL.toLowerCase() || n === COMMENT_LABEL.toLowerCase()) {
                        targetIdx = i;
                        break;
                    }
                }
                if (targetIdx === -1 && markerItems.length === 1) {
                    targetIdx = 0;
                }

                let newSeqText;
                if (targetIdx !== -1) {
                    const target = markerItems[targetIdx];
                    const updatedItemText = updateExistingMarkerFragment(target.text, startTime, guid);
                    newSeqText = seqElem.text.slice(0, target.start) + updatedItemText + seqElem.text.slice(target.end);
                } else {
                    const closeSeqIdx = seqElem.text.lastIndexOf("</rdf:Seq>");
                    newSeqText = seqElem.text.slice(0, closeSeqIdx) + buildMarkerLiXml(startTime, guid) + seqElem.text.slice(closeSeqIdx);
                }
                newMarkersText = markersElem.text.slice(0, seqElem.start) + newSeqText + markersElem.text.slice(seqElem.start + seqRawLen);
            }
            newCueTrackText = expandedCueTrack.text.slice(0, markersElem.start) + newMarkersText + expandedCueTrack.text.slice(markersElem.start + markersRawLen);
        }

        const absTrackStart = tracksElem.start + bagElem.start + cueTrack.start;
        const updatedXml = xmlWithNs.slice(0, absTrackStart) + newCueTrackText + xmlWithNs.slice(absTrackStart + cueTrackRawLen);
        return { xml: updatedXml, changed: true };
    }

    function copyFdRange(srcFd, dstFd, offset, byteCount, copyBuf) {
        let remaining = byteCount;
        let pos = offset;
        while (remaining > 0) {
            const toRead = Math.min(remaining, copyBuf.length);
            const nRead = fs.readSync(srcFd, copyBuf, 0, toRead, pos);
            if (nRead <= 0) throw new Error("Unexpected EOF while copying WAV chunk");
            let written = 0;
            while (written < nRead) {
                written += fs.writeSync(dstFd, copyBuf, written, nRead - written);
            }
            pos += nRead;
            remaining -= nRead;
        }
    }

    function writeAudioXmpMarker(filePath, markerRatio) {
        if (!fs || !filePath) return { ok: false, reason: "fs_unavailable" };
        if (!/\.wav$/i.test(filePath)) return { ok: false, reason: "unsupported_format" };

        let targetPath = filePath;
        try {
            if (typeof fs.realpathSync === "function") {
                targetPath = fs.realpathSync(filePath);
            }
        } catch (e) {}

        let srcFd = null;
        let dstFd = null;
        let tmpPath = null;
        try {
            const st = fs.statSync(targetPath);
            if (!st || !st.isFile() || st.size < 12) {
                return { ok: false, reason: "invalid_file" };
            }
            srcFd = fs.openSync(targetPath, "r");
            const info = scanWavChunks(srcFd, st.size);
            if (!info || !(info.sampleRate > 0) || !(info.durationSec > 0)) {
                return { ok: false, reason: "invalid_wav" };
            }

            const existingXml = info.pmxChunk ? readPmxXmlFromFd(srcFd, info.pmxChunk) : null;
            const markerSec = (markerRatio === null || markerRatio === undefined)
                ? null
                : clamp01(markerRatio) * info.durationSec;

            const upserted = upsertXmpCueMarkerXml(existingXml, markerSec, info.sampleRate);
            if (upserted.unsupported) {
                return { ok: false, reason: "unsupported_xmp", changed: false };
            }
            if (!upserted.changed) {
                return { ok: true, changed: false };
            }

            const pmxBuf = upserted.xml ? Buffer.from(upserted.xml, "utf8") : Buffer.alloc(0);
            const pmxPad = pmxBuf.length & 1;

            let nonPmxBytes = 0;
            const keptChunks = [];
            for (let i = 0; i < info.chunks.length; i++) {
                const c = info.chunks[i];
                if (c.id === "_PMX") continue;
                const copyPadded = c.size + (c.size & 1);
                nonPmxBytes += 8 + copyPadded;
                keptChunks.push(c);
            }

            const pmxTotalBytes = pmxBuf.length > 0 ? (8 + pmxBuf.length + pmxPad) : 0;
            const newRiffSize = 4 + nonPmxBytes + pmxTotalBytes;
            if (newRiffSize > 0xFFFFFFFF) {
                return { ok: false, reason: "file_too_large" };
            }

            // Fast-fail before full-file copy if target WAV is write-locked by Premiere/OS
            let probeFd = null;
            try {
                probeFd = fs.openSync(targetPath, "r+");
            } catch (lockErr) {
                return { ok: false, reason: (lockErr && lockErr.code) ? String(lockErr.code) : "locked" };
            } finally {
                if (probeFd !== null) {
                    try { fs.closeSync(probeFd); } catch (_c) {}
                }
            }

            tmpPath = `${targetPath}.sc_xmp_${typeof process !== "undefined" ? process.pid : 0}_${Date.now()}.tmp`;
            dstFd = fs.openSync(tmpPath, "w");

            const riffHdr = Buffer.alloc(12);
            riffHdr.write("RIFF", 0, 4, "ascii");
            riffHdr.writeUInt32LE(newRiffSize, 4);
            riffHdr.write("WAVE", 8, 4, "ascii");
            fs.writeSync(dstFd, riffHdr, 0, 12);

            const copyBuf = Buffer.alloc(RIFF_COPY_CHUNK_BYTES);
            const hdrBuf = Buffer.alloc(8);
            const zeroPad = Buffer.from([0]);

            for (let i = 0; i < keptChunks.length; i++) {
                const c = keptChunks[i];
                hdrBuf.write(c.id, 0, 4, "latin1");
                hdrBuf.writeUInt32LE(c.size, 4);
                fs.writeSync(dstFd, hdrBuf, 0, 8);
                if (c.size > 0) {
                    copyFdRange(srcFd, dstFd, c.dataOffset, c.size, copyBuf);
                }
                if (c.size & 1) {
                    fs.writeSync(dstFd, zeroPad, 0, 1);
                }
            }

            if (pmxBuf.length > 0) {
                hdrBuf.write("_PMX", 0, 4, "ascii");
                hdrBuf.writeUInt32LE(pmxBuf.length, 4);
                fs.writeSync(dstFd, hdrBuf, 0, 8);
                let written = 0;
                while (written < pmxBuf.length) {
                    written += fs.writeSync(dstFd, pmxBuf, written, pmxBuf.length - written);
                }
                if (pmxPad) {
                    fs.writeSync(dstFd, zeroPad, 0, 1);
                }
            }

            try { fs.fsyncSync(dstFd); } catch (eSync) {}
            fs.closeSync(srcFd);
            srcFd = null;
            fs.closeSync(dstFd);
            dstFd = null;

            try {
                fs.renameSync(tmpPath, targetPath);
                tmpPath = null;
            } catch (renameErr) {
                const code = renameErr && renameErr.code ? renameErr.code : "";
                if (code === "EBUSY" || code === "EPERM" || code === "EACCES") {
                    return { ok: false, reason: "locked", code: code };
                }
                return { ok: false, reason: "write_error", code: code, message: renameErr.message };
            }

            let newStat = { size: 0, mtimeMs: Date.now() };
            try { newStat = fs.statSync(targetPath); } catch (eStat) {}
            return {
                ok: true,
                changed: true,
                size: newStat.size,
                mtimeMs: newStat.mtimeMs
            };
        } catch (err) {
            const code = err && err.code ? err.code : "";
            if (code === "EBUSY" || code === "EPERM" || code === "EACCES" || code === "EROFS") {
                return { ok: false, reason: "locked", code: code };
            }
            return { ok: false, reason: "write_error", code: code, message: err.message };
        } finally {
            if (srcFd !== null) {
                try { fs.closeSync(srcFd); } catch (e) {}
            }
            if (dstFd !== null) {
                try { fs.closeSync(dstFd); } catch (e) {}
            }
            if (tmpPath) {
                try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (e) {}
            }
        }
    }

    const api = {
        COMMENT_LABEL: COMMENT_LABEL,
        parseXmpFrameRate: parseXmpFrameRate,
        findBalancedElements: findBalancedElements,
        extractXmpField: extractXmpField,
        parseXmpCueMarker: parseXmpCueMarker,
        scanWavChunks: scanWavChunks,
        upsertXmpCueMarkerXml: upsertXmpCueMarkerXml,
        readAudioXmpMarker: readAudioXmpMarker,
        writeAudioXmpMarker: writeAudioXmpMarker
    };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = api;
    }
    if (root && typeof root === "object") {
        root.SCXmpMarker = api;
    }
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
