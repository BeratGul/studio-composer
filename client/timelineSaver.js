/* Studio Composer - Timeline Drag-to-Save Helper */
(function (root, factory) {
    var api = factory();
    if (root) root.SCTimelineSaver = api;
    if (typeof module === "object" && module.exports) {
        module.exports = api;
    }
})(typeof window !== "undefined" ? window : globalThis, function () {
    "use strict";

    let fs = null;
    let path = null;
    let zlib = null;
    if (typeof require === "function") {
        try { fs = require("fs"); } catch (e) {}
        try { path = require("path"); } catch (e) {}
        try { zlib = require("zlib"); } catch (e) {}
    }

    const STRIP_EXT_RE = /\.(prproj|mogrt|mp4|mov|mkv|avi|webm|png|jpg|jpeg|webp|psd|ai|wav|mp3|aac|m4a|flac|ogg|aif|aiff)$/i;
    const ILLEGAL_WIN_RE = /[<>:"/\\|?*\x00-\x1f]/g;

    function isPremiereInternalDrag(e, isOutboundActive) {
        if (isOutboundActive) return false;
        if (!e || !e.dataTransfer) return false;
        const types = e.dataTransfer.types ? Array.from(e.dataTransfer.types) : [];
        if (types.length > 0) return false;
        const filesLen = e.dataTransfer.files ? e.dataTransfer.files.length : 0;
        return filesLen === 0;
    }

    const WIN_RESERVED_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;

    function sanitizeElementBaseName(rawName) {
        let s = String(rawName || "");
        s = s.replace(STRIP_EXT_RE, "");
        s = s.replace(ILLEGAL_WIN_RE, " ");
        s = s.replace(/\s+/g, " ").trim();
        s = s.replace(/^[.\s]+|[.\s]+$/g, "");
        if (s && WIN_RESERVED_RE.test(s)) {
            s = "_" + s;
        }
        if (s.length > 72) {
            s = s.slice(0, 72).replace(/[.\s]+$/g, "");
        }
        return s || "Timeline Element";
    }

    function getSidecarPaths(prprojPath) {
        if (!path || !prprojPath) {
            return { metaPath: "", previewPath: "" };
        }
        const resolved = path.resolve(String(prprojPath));
        const dir = path.dirname(resolved);
        const ext = path.extname(resolved);
        const stem = path.basename(resolved, ext);
        return {
            metaPath: path.join(dir, stem + ".scmeta.json"),
            previewPath: path.join(dir, stem + ".png")
        };
    }

    function allocateUniqueElementPaths(savedDir, rawName) {
        if (!fs || !path) throw new Error("Node fs/path unavailable");
        const dir = path.resolve(String(savedDir));
        fs.mkdirSync(dir, { recursive: true });
        const base = sanitizeElementBaseName(rawName);

        let idx = 1;
        while (true) {
            const candidateBase = idx === 1 ? base : `${base} ${idx}`;
            const prprojPath = path.join(dir, candidateBase + ".prproj");
            const mogrtPath = path.join(dir, candidateBase + ".mogrt");
            const metaPath = path.join(dir, candidateBase + ".scmeta.json");
            const previewPath = path.join(dir, candidateBase + ".png");
            if (!fs.existsSync(prprojPath) && !fs.existsSync(mogrtPath) && !fs.existsSync(metaPath)) {
                return {
                    displayName: candidateBase,
                    baseName: candidateBase,
                    prprojPath,
                    metaPath,
                    previewPath,
                    previewBaseNoExt: path.join(dir, candidateBase)
                };
            }
            idx++;
        }
    }

    function writeTimelineElementSidecar(metaPath, metaObj) {
        if (!fs || !path) throw new Error("Node fs/path unavailable");
        const resolved = path.resolve(String(metaPath));
        const payload = Object.assign({}, metaObj || {}, {
            version: 1,
            kind: "timeline_element"
        });
        const tmpPath = `${resolved}.${typeof process !== "undefined" ? process.pid : 0}_${Date.now()}.tmp`;
        try {
            fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), "utf8");
            fs.renameSync(tmpPath, resolved);
        } catch (err) {
            try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (_) {}
            throw err;
        }
        return resolved;
    }

    function readTimelineElementSidecar(prprojPath) {
        if (!fs || !path || !prprojPath) return null;
        try {
            const { metaPath, previewPath } = getSidecarPaths(prprojPath);
            if (!metaPath || !fs.existsSync(metaPath)) return null;
            const raw = fs.readFileSync(metaPath, "utf8");
            const meta = JSON.parse(raw);
            if (!meta || meta.kind !== "timeline_element") return null;

            let hasPng = false;
            try {
                if (previewPath && fs.existsSync(previewPath)) {
                    const st = fs.statSync(previewPath);
                    hasPng = st.isFile() && st.size > 0;
                }
            } catch (e) {}

            return {
                isTimelineElement: true,
                meta,
                previewPath: hasPng ? previewPath : null
            };
        } catch (e) {
            return null;
        }
    }

    function resolveOwnedTimelineElementPath(prprojPath, savedElementsDir) {
        if (!fs || !path || !prprojPath || !savedElementsDir) {
            return null;
        }
        const safeReal = (p) => {
            try { return typeof fs.realpathSync === "function" ? fs.realpathSync(p) : path.resolve(p); } catch (_) { return path.resolve(p); }
        };
        const resolvedRoot = safeReal(String(savedElementsDir));
        const resolvedPrproj = path.resolve(String(prprojPath));
        const realPrproj = fs.existsSync(resolvedPrproj)
            ? safeReal(resolvedPrproj)
            : path.join(safeReal(path.dirname(resolvedPrproj)), path.basename(resolvedPrproj));
        const prefix = resolvedRoot.endsWith(path.sep) ? resolvedRoot : resolvedRoot + path.sep;
        if (!realPrproj.toLowerCase().startsWith(prefix.toLowerCase())) {
            return null;
        }
        return realPrproj;
    }

    function isOwnedTimelineElementPath(filePath, savedElementsDir) {
        return Boolean(resolveOwnedTimelineElementPath(filePath, savedElementsDir));
    }

    function deleteTimelineElementFilesIfOwned(prprojPath, savedElementsDir) {
        const realPrproj = resolveOwnedTimelineElementPath(prprojPath, savedElementsDir);
        if (!realPrproj) {
            return { deleted: false, removedCount: 0 };
        }

        const isPrproj = path.extname(realPrproj).toLowerCase() === ".prproj";
        const { metaPath, previewPath } = isPrproj ? getSidecarPaths(realPrproj) : { metaPath: "", previewPath: "" };
        let removedCount = 0;
        // Delete main file first; if write-locked by Premiere/AE, keep sidecars intact instead of orphaning the main asset
        if (fs.existsSync(realPrproj)) {
            try {
                fs.unlinkSync(realPrproj);
                removedCount++;
            } catch (eLock) {
                return { deleted: false, removedCount: 0 };
            }
        }
        for (const p of [metaPath, previewPath]) {
            if (!p) continue;
            try {
                if (fs.existsSync(p)) {
                    fs.unlinkSync(p);
                    removedCount++;
                }
            } catch (e) {}
        }
        return { deleted: true, removedCount };
    }

    function isDragReleasedOutsidePanel(dragEndEvent, win) {
        if (!dragEndEvent || !win) return false;
        const x = Number(dragEndEvent.clientX);
        const y = Number(dragEndEvent.clientY);
        const w = Number(win.innerWidth);
        const h = Number(win.innerHeight);
        if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h)) return false;
        return x <= 0 || y <= 0 || x >= w || y >= h;
    }

    const CRC_TABLE = (() => {
        const t = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) {
                c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
            }
            t[n] = c >>> 0;
        }
        return t;
    })();

    function crc32(buf) {
        let c = 0xffffffff;
        for (let i = 0; i < buf.length; i++) {
            c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
        }
        return (c ^ 0xffffffff) >>> 0;
    }

    function makePngChunk(type, data) {
        const typeBuf = Buffer.from(type, "ascii");
        const lenBuf = Buffer.alloc(4);
        lenBuf.writeUInt32BE(data.length, 0);
        const crcBuf = Buffer.alloc(4);
        crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
        return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
    }

    function buildMinimalBlackPngBuffer() {
        if (!zlib) throw new Error("Node zlib unavailable");
        const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        const ihdr = Buffer.alloc(13);
        ihdr.writeUInt32BE(16, 0);
        ihdr.writeUInt32BE(16, 4);
        ihdr[8] = 8;  // bit depth
        ihdr[9] = 6;  // RGBA
        ihdr[10] = 0;
        ihdr[11] = 0;
        ihdr[12] = 0;

        const rowStride = 1 + 16 * 4;
        const raw = Buffer.alloc(16 * rowStride, 0);
        for (let y = 0; y < 16; y++) {
            const rowOff = y * rowStride;
            raw[rowOff] = 0;
            for (let x = 0; x < 16; x++) {
                raw[rowOff + 1 + x * 4 + 3] = 255;
            }
        }
        const idatData = zlib.deflateSync(raw);
        return Buffer.concat([
            sig,
            makePngChunk("IHDR", ihdr),
            makePngChunk("IDAT", idatData),
            makePngChunk("IEND", Buffer.alloc(0))
        ]);
    }

    // A still inherits Premiere's default still duration. A silent, uncompressed
    // AVI supplies the exact frame count without a codec or external encoder.
    function buildTimedVideo(duration, fps, sequence) {
        const ntsc = Math.round(fps * 1.001) / 1.001;
        const scale = Math.abs(fps - ntsc) < 0.0001 ? 1001 : 10000;
        const rate = Math.round(fps * scale);
        const frames = Math.max(1, sequence ? Math.round(duration * rate / scale)
            : Math.floor(duration * rate / scale + 1e-6));
        if (!Number.isFinite(frames) || frames > 30000 || rate <= 0) throw new Error("Invalid proxy timing");
        const size = 16, bytes = size * size * 3;
        function words(...values) {
            const b = Buffer.alloc(values.length * 4);
            values.forEach((v, i) => b.writeUInt32LE(v, i * 4));
            return b;
        }
        function chunk(id, ...parts) {
            const length = parts.reduce((n, p) => n + p.length, 0);
            return Buffer.concat([Buffer.from(id), words(length), ...parts]);
        }
        const main = chunk("avih", words(Math.round(1e6 * scale / rate), Math.ceil(bytes * fps),
            0, 0x10, frames, 0, 1, bytes, size, size, 0, 0, 0, 0));
        const stream = chunk("strh", Buffer.from("vidsDIB "), words(0, 0, 0, scale, rate,
            0, frames, bytes, 0xffffffff, 0, 0, size * 65537));
        const format = chunk("strf", words(40, size, size, (24 << 16) | 1, 0, bytes, 0, 0, 0, 0));
        const header = chunk("LIST", Buffer.from("hdrl"), main, chunk("LIST", Buffer.from("strl"), stream, format));
        const frame = chunk("00db", Buffer.alloc(bytes));
        const data = Buffer.alloc(frames * frame.length, frame);
        const index = Buffer.alloc(frames * 16);
        for (let i = 0; i < frames; i++) {
            index.write("00db", i * 16);
            index.writeUInt32LE(0x10, i * 16 + 4);
            index.writeUInt32LE(4 + i * frame.length, i * 16 + 8);
            index.writeUInt32LE(bytes, i * 16 + 12);
        }
        return chunk("RIFF", Buffer.from("AVI "), header, chunk("LIST", Buffer.from("movi"), data), chunk("idx1", index));
    }

    function buildSilentWavBuffer(durationSec) {
        const dur = Math.max(0.5, Math.min(60, Number(durationSec) || 2.0));
        const sampleRate = 8000;
        const dataSize = Math.max(1, Math.round(dur * sampleRate));
        const header = Buffer.alloc(44);
        header.write("RIFF", 0, 4, "ascii");
        header.writeUInt32LE(36 + dataSize, 4);
        header.write("WAVE", 8, 4, "ascii");
        header.write("fmt ", 12, 4, "ascii");
        header.writeUInt32LE(16, 16);
        header.writeUInt16LE(1, 20);
        header.writeUInt16LE(1, 22);
        header.writeUInt32LE(sampleRate, 24);
        header.writeUInt32LE(sampleRate, 28);
        header.writeUInt16LE(1, 32);
        header.writeUInt16LE(8, 34);
        header.write("data", 36, 4, "ascii");
        header.writeUInt32LE(dataSize, 40);
        const pcm = Buffer.alloc(dataSize, 0x80);
        return Buffer.concat([header, pcm]);
    }

    let lastSweep = 0;
    function videoProxyDirectory(root) {
        const dir = path.join(root, "StudioComposer-Drop");
        fs.mkdirSync(dir, { recursive: true });
        if (fs.lstatSync(dir).isSymbolicLink()) throw new Error("Unexpected proxy directory");
        // Premiere can keep files locked until the project closes.
        const now = Date.now();
        if (now - lastSweep > 3600000) {
            lastSweep = now;
            for (const name of fs.readdirSync(dir)) {
                if (!/^_sc_drop_proxy_\d{13}_\d{1,5}\.avi$/.test(name)) continue;
                const file = path.join(dir, name);
                try {
                    const stat = fs.lstatSync(file);
                    if (stat.isFile() && now - stat.mtimeMs > 86400000) cleanupDropProxyFile(file, dir);
                } catch (_) { /* A concurrent panel may have removed it. */ }
            }
        }
        return dir;
    }

    function createDropProxyFile(tempDir, opts) {
        if (!fs || !path) throw new Error("Node fs/path unavailable");
        const dir = path.resolve(String(tempDir));
        fs.mkdirSync(dir, { recursive: true });
        const stem = `_sc_drop_proxy_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
        const audioOnly = Boolean(opts && opts.audioOnly);
        if (audioOnly) {
            const proxyPath = path.join(dir, stem + ".wav");
            fs.writeFileSync(proxyPath, buildSilentWavBuffer(opts && opts.durationSec));
            return { proxyPath, proxyBaseName: stem, mediaType: "Audio" };
        }
        if (opts?.fps > 0 && opts.durationSec > 0) {
            const proxyPath = path.join(videoProxyDirectory(dir), stem + ".avi");
            fs.writeFileSync(proxyPath, buildTimedVideo(opts.durationSec, opts.fps, opts.sequence));
            return { proxyPath, proxyBaseName: stem, mediaType: "Video" };
        }
        const proxyPath = path.join(dir, stem + ".png");
        fs.writeFileSync(proxyPath, buildMinimalBlackPngBuffer());
        return { proxyPath, proxyBaseName: stem, mediaType: "Video" };
    }

    function cleanupDropProxyFile(proxyPath, allowedTempDir) {
        if (!fs || !path || !proxyPath || !allowedTempDir) return false;
        try {
            const resolved = path.resolve(String(proxyPath));
            const rootDir = path.resolve(String(allowedTempDir));
            const prefix = rootDir.endsWith(path.sep) ? rootDir : rootDir + path.sep;
            if (!resolved.toLowerCase().startsWith(prefix.toLowerCase())) return false;
            if (!path.basename(resolved).startsWith("_sc_drop_proxy_")) return false;
            if (fs.existsSync(resolved)) {
                fs.unlinkSync(resolved);
                return true;
            }
        } catch (e) {}
        return false;
    }

    return {
        isPremiereInternalDrag,
        sanitizeElementBaseName,
        allocateUniqueElementPaths,
        getSidecarPaths,
        writeTimelineElementSidecar,
        readTimelineElementSidecar,
        isOwnedTimelineElementPath,
        deleteTimelineElementFilesIfOwned,
        isDragReleasedOutsidePanel,
        createDropProxyFile,
        cleanupDropProxyFile
    };
});
