/* Studio Composer - Low-Memory WebCodecs + Single-WebGL2-Canvas WebM Preview Engine */
(function (root, factory) {
    var api = factory();
    if (root) root.SCPreviewPlayer = api;
    if (typeof module === "object" && module.exports) {
        module.exports = api;
    }
})(typeof window !== "undefined" ? window : globalThis, function () {
    "use strict";

    const hasNode = (typeof window !== "undefined" && typeof window.require === "function") ||
        (typeof process === "object" && process && process.versions && process.versions.node && typeof require === "function");
    const nodeRequire = (typeof window !== "undefined" && typeof window.require === "function")
        ? window.require
        : (typeof require === "function" ? require : null);
    const fs = hasNode && nodeRequire ? nodeRequire("fs") : null;

    // --- Minimal EBML/WebM Demuxer (VP8 & VP9 single video track) ---
    function readVintId(buf, pos, end) {
        const limit = end !== undefined ? Math.min(buf.length, end) : buf.length;
        if (pos >= limit) return null;
        const b = buf[pos];
        let len = 1;
        let mask = 0x80;
        while (len <= 4 && !(b & mask)) {
            len++;
            mask >>= 1;
        }
        if (len > 4 || pos + len > limit || mask === 0) return null;
        let val = 0;
        for (let i = 0; i < len; i++) {
            val = (val << 8) | buf[pos + i];
        }
        return { val, len };
    }

    function readVintSize(buf, pos, end) {
        const limit = end !== undefined ? Math.min(buf.length, end) : buf.length;
        if (pos >= limit) return null;
        const b = buf[pos];
        let len = 1;
        let mask = 0x80;
        while (len <= 8 && !(b & mask)) {
            len++;
            mask >>= 1;
        }
        if (len > 8 || pos + len > limit || mask === 0) return null;
        let val = b & (mask - 1);
        let allOnes = (val === mask - 1);
        for (let i = 1; i < len; i++) {
            const nb = buf[pos + i];
            if (nb !== 0xff) allOnes = false;
            val = val * 256 + nb;
        }
        return { val: allOnes ? -1 : val, len };
    }

    function readUint(buf, pos, len) {
        let v = 0;
        for (let i = 0; i < len; i++) {
            v = v * 256 + buf[pos + i];
        }
        return v;
    }

    function demuxWebM(buf) {
        if (!buf || buf.length < 16) return null;
        let timecodeScale = 1000000;
        let width = 320;
        let height = 180;
        let videoTrack = 1;
        let codec = "vp8";
        let unsupportedCodec = false;
        const frames = [];

        function parseRange(start, end, clusterTc, depth) {
            if (depth > 24) return;
            let pos = start;
            let curClusterTc = clusterTc;
            while (pos < end) {
                const id = readVintId(buf, pos, end);
                if (!id) break;
                pos += id.len;
                if (pos >= end) break;
                const sz = readVintSize(buf, pos, end);
                if (!sz) break;
                pos += sz.len;
                if (pos > end) break;
                const elemEnd = sz.val < 0 ? end : Math.min(end, pos + sz.val);

                if (id.val === 0x18538067 || id.val === 0x1549a966 || id.val === 0x1654ae6b || id.val === 0xa0) {
                    parseRange(pos, elemEnd, curClusterTc, depth + 1);
                } else if (id.val === 0xae) {
                    let tp = pos;
                    let tn = 0;
                    let tt = 0;
                    let cid = "";
                    let w = 0;
                    let h = 0;
                    while (tp < elemEnd) {
                        const tid = readVintId(buf, tp, elemEnd);
                        if (!tid) break;
                        tp += tid.len;
                        if (tp >= elemEnd) break;
                        const tsz = readVintSize(buf, tp, elemEnd);
                        if (!tsz) break;
                        tp += tsz.len;
                        if (tp > elemEnd) break;
                        const tend = tsz.val < 0 ? elemEnd : Math.min(elemEnd, tp + tsz.val);
                        if (tid.val === 0xd7) {
                            tn = readUint(buf, tp, tend - tp);
                        } else if (tid.val === 0x83) {
                            tt = readUint(buf, tp, tend - tp);
                        } else if (tid.val === 0x86) {
                            let s = "";
                            for (let k = tp; k < tend; k++) s += String.fromCharCode(buf[k]);
                            cid = s;
                        } else if (tid.val === 0xe0) {
                            let vp = tp;
                            while (vp < tend) {
                                const vid = readVintId(buf, vp, tend);
                                if (!vid) break;
                                vp += vid.len;
                                if (vp >= tend) break;
                                const vsz = readVintSize(buf, vp, tend);
                                if (!vsz) break;
                                vp += vsz.len;
                                if (vp > tend) break;
                                const vend = vsz.val < 0 ? tend : Math.min(tend, vp + vsz.val);
                                if (vid.val === 0xb0) w = readUint(buf, vp, vend - vp);
                                else if (vid.val === 0xba) h = readUint(buf, vp, vend - vp);
                                vp = vend;
                            }
                        }
                        tp = tend;
                    }
                    if (tt === 1) {
                        videoTrack = tn || 1;
                        if (w > 0) width = w;
                        if (h > 0) height = h;
                        if (cid.indexOf("VP9") !== -1) codec = "vp09.00.10.08";
                        else if (cid.indexOf("VP8") !== -1) codec = "vp8";
                        else unsupportedCodec = true;
                    }
                } else if (id.val === 0x2ad7b1) {
                    timecodeScale = readUint(buf, pos, elemEnd - pos) || 1000000;
                } else if (id.val === 0x1f43b675) {
                    if (sz.val < 0) {
                        // Unknown-size Cluster (common in piped/FFmpeg WebMs): iterate flat instead of recursing past depth 24
                        curClusterTc = 0;
                        continue;
                    }
                    parseRange(pos, elemEnd, 0, depth + 1);
                } else if (id.val === 0xe7) {
                    curClusterTc = readUint(buf, pos, elemEnd - pos);
                } else if (id.val === 0xa3 || id.val === 0xa1) {
                    const trk = readVintSize(buf, pos, elemEnd);
                    if (trk && trk.val === videoTrack) {
                        const p = pos + trk.len;
                        if (p + 3 < elemEnd) {
                            const relTc = (buf[p] << 8) | buf[p + 1];
                            const signedRel = relTc >= 0x8000 ? relTc - 0x10000 : relTc;
                            const flags = buf[p + 2];
                            // Skip laced blocks (rare in VP8 previews)
                            const lacing = (flags >> 1) & 0x03;
                            if (lacing === 0) {
                                const isKey = id.val === 0xa3 ? Boolean(flags & 0x80) : (frames.length === 0);
                                const tsUs = Math.max(0, Math.round(((curClusterTc + signedRel) * timecodeScale) / 1000));
                                frames.push({
                                    tsUs,
                                    isKey,
                                    // Copy only video payload bytes so raw Buffer (including audio tracks) can be GC'd
                                    data: buf.slice(p + 3, elemEnd)
                                });
                            }
                        }
                    }
                }
                if (elemEnd <= pos && sz.val !== 0) break;
                pos = elemEnd;
            }
        }

        parseRange(0, buf.length, 0, 0);
        if (unsupportedCodec || frames.length === 0) return null;
        const firstKeyIdx = frames.findIndex((f) => f && f.isKey);
        if (firstKeyIdx < 0) return null;

        let avgStepMs = 33.33;
        if (frames.length > 1) {
            const spanMs = (frames[frames.length - 1].tsUs - frames[0].tsUs) / 1000;
            if (spanMs > 0) avgStepMs = Math.max(16, Math.min(200, spanMs / (frames.length - 1)));
        }
        const durationMs = Math.max(avgStepMs, (frames[frames.length - 1].tsUs / 1000) + avgStepMs);
        return { width, height, codec, frames, firstKeyIdx, durationMs, avgStepMs };
    }

    // Strictly bounded LRU cache for parsed WebM streams & cached first frames
    function createLruCache(maxEntries, maxBytes = Infinity) {
        const map = new Map();
        let bytes = 0;
        function remove(key) {
            const entry = map.get(key);
            if (entry) {
                bytes -= entry.size;
                map.delete(key);
            }
        }
        return {
            get(key) {
                const entry = map.get(key);
                if (!entry) return undefined;
                map.delete(key);
                map.set(key, entry);
                return entry.value;
            },
            set(key, value, size = 0) {
                remove(key);
                if (size > maxBytes) return;
                map.set(key, { value, size });
                bytes += size;
                while (map.size && (map.size > maxEntries || bytes > maxBytes)) {
                    remove(map.keys().next().value);
                }
            },
            delete: remove,
            clear() {
                map.clear();
                bytes = 0;
            },
            get size() { return map.size; },
            get bytes() { return bytes; }
        };
    }

    const VERT_SRC = `#version 300 es
    in vec2 aPos;
    uniform vec4 uRect;     // x, y, w, h in CSS px (top-left origin)
    uniform vec2 uCanvas;   // canvas CSS width, height
    uniform vec4 uUvRect;   // u0, v0, uScale, vScale for object-fit: cover
    out vec2 vUv;
    out vec2 vCssPos;
    void main() {
        vec2 css = uRect.xy + aPos * uRect.zw;
        vCssPos = css;
        vec2 clip = (css / uCanvas) * 2.0 - 1.0;
        gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
        vUv = uUvRect.xy + aPos * uUvRect.zw;
    }`;

    const FRAG_SRC = `#version 300 es
    precision mediump float;
    uniform sampler2D uY;
    uniform sampler2D uU;
    uniform sampler2D uV;
    uniform vec4 uOcc; // occluder rect (left, top, right, bottom) in CSS px; zero-area disables
    in vec2 vUv;
    in vec2 vCssPos;
    out vec4 outColor;
    void main() {
        if (uOcc.z > uOcc.x && uOcc.w > uOcc.y &&
            vCssPos.x >= uOcc.x && vCssPos.x <= uOcc.z &&
            vCssPos.y >= uOcc.y && vCssPos.y <= uOcc.w) {
            discard;
        }
        float y = (texture(uY, vUv).r - 0.062745) * 1.164384;
        float u = texture(uU, vUv).r - 0.501961;
        float v = texture(uV, vUv).r - 0.501961;
        vec3 rgb = vec3(
            y + 1.596027 * v,
            y - 0.391762 * u - 0.812968 * v,
            y + 2.017232 * u
        );
        outColor = vec4(clamp(rgb, 0.0, 1.0), 1.0);
    }`;

    function isSupported() {
        if (typeof window === "undefined" || typeof document === "undefined") return false;
        if (typeof VideoDecoder === "undefined" || typeof EncodedVideoChunk === "undefined") return false;
        if (!hasNode || !fs || !fs.promises) return false;
        try {
            const c = document.createElement("canvas");
            const gl = c.getContext("webgl2");
            if (!gl) return false;
            const ext = gl.getExtension("WEBGL_lose_context");
            if (ext) ext.loseContext();
            return true;
        } catch (e) {
            return false;
        }
    }

    function createPreviewEngine(options) {
        const container = options && options.container;
        const scroller = options && options.scroller;
        const onFallback = options && options.onFallback;
        const onContextLost = options && options.onContextLost;
        const shouldPlay = options && typeof options.shouldPlay === "function" ? options.shouldPlay : null;
        const maxCache = (options && options.maxCacheEntries) || 128;
        const MAX_CONCURRENT_READS = 6;
        const MAX_ACTIVE_DECODERS = 24;
        const MAX_POSTER_DECODERS = 6;
        // Count encoded stream bytes and raw poster bytes separately. Active
        // slots may still render a large file without adding it to either LRU.
        const maxStreamBytes = options.maxStreamBytes ?? 64 * 1024 * 1024;
        const maxPosterBytes = options.maxPosterBytes ?? 64 * 1024 * 1024;
        const cache = createLruCache(maxCache, maxStreamBytes);
        const firstFrameCache = createLruCache(256, maxPosterBytes);
        const inFlightReads = new Map();
        const readQueue = [];
        let activeReads = 0;
        let activeDecoders = 0;
        let activePosterDecoders = 0;
        let contextLost = false;
        const slots = new Map(); // cardEl -> slot

        const canvas = document.createElement("canvas");
        canvas.className = "sc-preview-webgl-canvas";
        canvas.style.position = "absolute";
        canvas.style.top = "0";
        canvas.style.left = "0";
        canvas.style.width = "100%";
        canvas.style.height = "100%";
        canvas.style.pointerEvents = "none";
        canvas.style.zIndex = "32"; // Above .variants-open (30), below .drop-overlay (50); uOcc punches out dropdown menu

        const gl = canvas.getContext("webgl2", {
            alpha: true,
            antialias: false,
            depth: false,
            stencil: false,
            premultipliedAlpha: true,
            preserveDrawingBuffer: false
        });
        if (!gl) {
            return null;
        }

        function compileShader(type, src) {
            const sh = gl.createShader(type);
            gl.shaderSource(sh, src);
            gl.compileShader(sh);
            if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
                const msg = gl.getShaderInfoLog(sh);
                gl.deleteShader(sh);
                throw new Error("Shader compile error: " + msg);
            }
            return sh;
        }

        const prog = gl.createProgram();
        let vs;
        let fsSh;
        try {
            vs = compileShader(gl.VERTEX_SHADER, VERT_SRC);
            fsSh = compileShader(gl.FRAGMENT_SHADER, FRAG_SRC);
        } catch (err) {
            if (vs) gl.deleteShader(vs);
            try { gl.deleteProgram(prog); } catch (e) {}
            throw err;
        }
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fsSh);
        gl.linkProgram(prog);
        gl.deleteShader(vs);
        gl.deleteShader(fsSh);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            try { gl.deleteProgram(prog); } catch (e) {}
            return null;
        }
        container.appendChild(canvas);
        canvas.addEventListener("webglcontextlost", (e) => {
            e.preventDefault();
            if (destroyed || contextLost) return;
            contextLost = true;
            const affectedCards = Array.from(slots.keys());
            for (const card of affectedCards) {
                const slot = slots.get(card);
                if (slot) {
                    slot.failed = true;
                    closeSlotDecoder(slot);
                }
                if (typeof onFallback === "function") onFallback(card);
            }
            if (typeof onContextLost === "function") {
                try { onContextLost(); } catch (_) {}
            }
            destroy();
        });

        const quadBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
            0, 0,  1, 0,  0, 1,
            0, 1,  1, 0,  1, 1
        ]), gl.STATIC_DRAW);

        const aPos = gl.getAttribLocation(prog, "aPos");
        const uRect = gl.getUniformLocation(prog, "uRect");
        const uCanvas = gl.getUniformLocation(prog, "uCanvas");
        const uUvRect = gl.getUniformLocation(prog, "uUvRect");
        const uOcc = gl.getUniformLocation(prog, "uOcc");
        const uY = gl.getUniformLocation(prog, "uY");
        const uU = gl.getUniformLocation(prog, "uU");
        const uV = gl.getUniformLocation(prog, "uV");

        function createPlaneTexture() {
            const tex = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            return tex;
        }

        function releaseSlotTextures(slot) {
            if (!slot) return;
            if (!contextLost) {
                try {
                    if (slot.texY) gl.deleteTexture(slot.texY);
                    if (slot.texU) gl.deleteTexture(slot.texU);
                    if (slot.texV) gl.deleteTexture(slot.texV);
                } catch (e) {}
            }
            slot.texY = null;
            slot.texU = null;
            slot.texV = null;
            if (slot.texDims) {
                slot.texDims.y.w = 0; slot.texDims.y.h = 0;
                slot.texDims.u.w = 0; slot.texDims.u.h = 0;
                slot.texDims.v.w = 0; slot.texDims.v.h = 0;
            }
            slot.texDirty = Boolean(slot.hasFrame && slot.yuvBuf);
        }

        let paused = false;
        let destroyed = false;
        let rafId = null;
        let needsDraw = false;
        let canvasCssW = 0;
        let canvasCssH = 0;
        let canvasDpr = 1;
        let clockCard = null;
        let clockFn = null;

        function ensureCanvasSize() {
            // Measure canvas itself (padding-box inside .grid-view) to avoid permanent 1px border-box offset
            const rect = canvas.getBoundingClientRect();
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            const cw = Math.max(1, Math.round(rect.width));
            const ch = Math.max(1, Math.round(rect.height));
            const pw = Math.round(cw * dpr);
            const ph = Math.round(ch * dpr);
            if (canvas.width !== pw || canvas.height !== ph || canvasCssW !== cw || canvasCssH !== ch) {
                canvas.width = pw;
                canvas.height = ph;
                canvasCssW = cw;
                canvasCssH = ch;
                canvasDpr = dpr;
                needsDraw = true;
            }
            return rect;
        }

        function normPathKey(filePath) {
            return String(filePath || "").toLowerCase();
        }

        function hasLiveSlotForPath(pathKey) {
            for (const slot of slots.values()) {
                if (!slot.destroyed && !slot.failed && slot.pathKey === pathKey) return true;
            }
            return false;
        }

        // A replacement registration may start another read before the old one completes.
        function isCurrentRead(job) {
            return inFlightReads.get(job.pathKey) === job;
        }

        function finishRead(job, value) {
            if (isCurrentRead(job)) inFlightReads.delete(job.pathKey);
            job.resolve(value);
        }

        function pumpReadQueue() {
            while (activeReads < MAX_CONCURRENT_READS && readQueue.length > 0) {
                const job = readQueue.shift();
                if (!isCurrentRead(job) || destroyed || contextLost || !hasLiveSlotForPath(job.pathKey)) {
                    finishRead(job, null);
                    continue;
                }
                const cachedNow = cache.get(job.pathKey);
                if (cachedNow !== undefined) {
                    finishRead(job, cachedNow);
                    continue;
                }
                activeReads++;
                fs.promises.stat(job.filePath).then((st) => {
                    if (!isCurrentRead(job) || destroyed || contextLost || !st || st.size > 8 * 1024 * 1024 || !hasLiveSlotForPath(job.pathKey)) return null;
                    return fs.promises.readFile(job.filePath).then((raw) => {
                        if (!isCurrentRead(job) || destroyed || contextLost || !hasLiveSlotForPath(job.pathKey)) return null;
                        const u8 = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
                        const parsed = demuxWebM(u8);
                        if (parsed) cache.set(job.pathKey, parsed, raw.byteLength);
                        return parsed;
                    });
                }).catch(() => null).then((res) => {
                    finishRead(job, res);
                }).finally(() => {
                    activeReads--;
                    pumpReadQueue();
                });
            }
        }

        function loadParsedWebM(filePath) {
            const pathKey = normPathKey(filePath);
            const cached = cache.get(pathKey);
            if (cached !== undefined) return Promise.resolve(cached);
            let job = inFlightReads.get(pathKey);
            if (!job) {
                job = { filePath, pathKey };
                job.promise = new Promise(resolve => { job.resolve = resolve; });
                inFlightReads.set(pathKey, job);
                readQueue.push(job);
                pumpReadQueue();
            }
            return job.promise;
        }

        function getFirstFrameCacheKey(pathKey, isPausedMode) {
            return (isPausedMode ? "p|" : "0|") + pathKey;
        }

        function closeSlotDecoder(slot) {
            if (slot.lastSkippedFrame) {
                try { slot.lastSkippedFrame.close(); } catch (e) {}
                slot.lastSkippedFrame = null;
            }
            if (slot.decoder) {
                try { slot.decoder.close(); } catch (e) {}
                slot.decoder = null;
                if (slot.decoderKind === "poster") {
                    activePosterDecoders = Math.max(0, activePosterDecoders - 1);
                } else {
                    activeDecoders = Math.max(0, activeDecoders - 1);
                }
                slot.decoderKind = "";
            }
            slot.flushing = false;
            slot.posterTargetUs = 0;
        }

        function failSlot(slot) {
            if (slot.destroyed || slot.failed || contextLost) return;
            slot.failed = true;
            unregisterSlot(slot.card);
            if (slot.card.isConnected && typeof onFallback === "function") onFallback(slot.card);
        }

        async function copyVideoFrameToSlot(slot, frame, capturePausedMode) {
            const generation = slot.generation;
            slot.copiesInFlight++;
            try {
                const need = frame.allocationSize();
                // allocationSize() and copyTo() default to the visible rectangle.
                // Padded VP9 frames can have a much larger coded width than the copied stride.
                const w = frame.visibleRect ? frame.visibleRect.width : frame.codedWidth;
                const h = frame.visibleRect ? frame.visibleRect.height : frame.codedHeight;
                // Copy into an isolated staging buffer so drawFrame() and concurrent output() never race
                const stagingBuf = (slot.copiesInFlight === 1 && slot.stagingBuf && slot.stagingBuf !== slot.yuvBuf && slot.stagingBuf !== slot.cachedFirstBuf && slot.stagingBuf.byteLength >= need)
                    ? slot.stagingBuf
                    : new Uint8Array(need);
                const layout = await frame.copyTo(stagingBuf);
                if (slot.destroyed || contextLost || generation !== slot.generation) return;
                if (!layout || layout.length < 3) {
                    failSlot(slot);
                    return;
                }
                // Swap staging buffer into active yuvBuf while retaining previous non-cached buffer as next staging buffer
                if (slot.yuvBuf && slot.yuvBuf !== slot.cachedFirstBuf) {
                    slot.stagingBuf = slot.yuvBuf;
                }
                slot.yuvBuf = stagingBuf;
                slot.yuvW = w;
                slot.yuvH = h;
                slot.yOff = layout[0].offset;
                slot.yStride = layout[0].stride;
                slot.uOff = layout[1].offset;
                slot.uStride = layout[1].stride;
                slot.vOff = layout[2].offset;
                slot.vStride = layout[2].stride;
                const ffKey = getFirstFrameCacheKey(slot.pathKey, capturePausedMode);
                if (!slot.hasFrame && need <= maxPosterBytes && !firstFrameCache.get(ffKey)) {
                    const copySlice = stagingBuf.slice(0, need);
                    firstFrameCache.set(ffKey, {
                        yuvBuf: copySlice,
                        yuvW: w,
                        yuvH: h,
                        yOff: slot.yOff,
                        yStride: slot.yStride,
                        uOff: slot.uOff,
                        uStride: slot.uStride,
                        vOff: slot.vOff,
                        vStride: slot.vStride
                    }, need);
                }
                slot.texDirty = true;
                slot.hasFrame = true;
                needsDraw = true;
                scheduleTick();
            } catch (e) {
                if (generation === slot.generation) failSlot(slot);
            } finally {
                slot.copiesInFlight--;
                try { frame.close(); } catch (_) {}
            }
        }

        function openSlotDecoder(slot, mode) {
            if (slot.destroyed || !slot.parsed || slot.decoder || contextLost) return;
            const kind = mode === "poster" ? "poster" : "live";
            if (kind === "poster") {
                if (activePosterDecoders >= MAX_POSTER_DECODERS) return;
            } else if (activeDecoders >= MAX_ACTIVE_DECODERS) {
                return;
            }
            let dec;
            try {
                dec = new VideoDecoder({
                    output: (frame) => {
                        if (slot.destroyed || contextLost || slot.decoder !== dec) {
                            try { frame.close(); } catch (e) {}
                            return;
                        }
                        // Reject unsupported pixel formats cleanly so card falls back to <video> instead of staying blank
                        if (frame.format !== "I420" && frame.format !== "I420A") {
                            try { frame.close(); } catch (e) {}
                            failSlot(slot);
                            return;
                        }
                        // During one-shot mid-clip poster seek, hold latest intermediate frame until targetTs arrives (handles fast VP8 worker drain AND VP9 alt-ref tails)
                        if (slot.flushing && slot.posterTargetUs > 0 && frame.timestamp < slot.posterTargetUs) {
                            if (slot.lastSkippedFrame) {
                                try { slot.lastSkippedFrame.close(); } catch (e) {}
                            }
                            slot.lastSkippedFrame = frame;
                            return;
                        }
                        if (slot.lastSkippedFrame) {
                            try { slot.lastSkippedFrame.close(); } catch (e) {}
                            slot.lastSkippedFrame = null;
                        }
                        copyVideoFrameToSlot(slot, frame, slot.flushing ? slot.posterCapturePaused : paused);
                    },
                    error: () => {
                        if (slot.decoder === dec) failSlot(slot);
                    }
                });
                dec.configure({
                    codec: slot.parsed.codec,
                    codedWidth: slot.parsed.width,
                    codedHeight: slot.parsed.height,
                    hardwareAcceleration: "prefer-software"
                });
                slot.generation++;
                slot.decoder = dec;
                slot.decoderKind = kind;
                if (kind === "poster") activePosterDecoders++;
                else activeDecoders++;
                slot.frameIdx = slot.parsed.firstKeyIdx || 0;
                slot.flushing = false;
            } catch (e) {
                if (dec && slot.decoder !== dec) {
                    try { dec.close(); } catch (_) {}
                }
                failSlot(slot);
            }
        }

        function feedFrame(slot, idx) {
            if (!slot.decoder || slot.decoder.state !== "configured" || !slot.parsed) return false;
            const fr = slot.parsed.frames[idx];
            if (!fr) return false;
            try {
                slot.decoder.decode(new EncodedVideoChunk({
                    type: fr.isKey ? "key" : "delta",
                    timestamp: fr.tsUs,
                    data: fr.data
                }));
                slot.frameIdx = idx + 1;
                return true;
            } catch (e) {
                failSlot(slot);
                return false;
            }
        }

        function decodeSinglePoster(slot) {
            openSlotDecoder(slot, "poster");
            if (!slot.decoder) return;
            const frames = slot.parsed.frames;
            const startIdx = slot.parsed.firstKeyIdx || 0;
            const capturePaused = paused;
            const targetIdx = capturePaused
                ? Math.max(startIdx, Math.min(frames.length - 1, Math.min(14, Math.floor(frames.length * 0.35))))
                : startIdx;
            slot.posterCapturePaused = capturePaused;
            slot.posterTargetUs = capturePaused && frames[targetIdx] ? frames[targetIdx].tsUs : 0;
            let fedAny = false;
            for (let fi = startIdx; fi <= targetIdx; fi++) {
                if (!feedFrame(slot, fi)) break;
                fedAny = true;
            }
            if (!slot.decoder) return;
            if (!fedAny) {
                failSlot(slot);
                return;
            }
            slot.flushing = true;
            const flushingDec = slot.decoder;
            // One-shot flush: emit final poster (or fallback to lastSkippedFrame on VP9 alt-ref tail) and always close decoder cleanly
            try {
                slot.decoder.flush().then(() => {
                    if (slot.destroyed || contextLost || slot.decoder !== flushingDec) return;
                    if (!slot.hasFrame && slot.lastSkippedFrame) {
                        const fallbackFrame = slot.lastSkippedFrame;
                        slot.lastSkippedFrame = null;
                        copyVideoFrameToSlot(slot, fallbackFrame, capturePaused);
                    } else if (!slot.hasFrame && slot.copiesInFlight === 0) {
                        // Corrupt or 0-frame WebM: fail over cleanly instead of spinning 60fps VideoDecoder allocations
                        failSlot(slot);
                    }
                }).catch(() => {
                    if (!slot.destroyed && slot.decoder === flushingDec && !slot.hasFrame && slot.copiesInFlight === 0) {
                        failSlot(slot);
                    }
                }).finally(() => {
                    if (!slot.destroyed && slot.decoder === flushingDec) {
                        closeSlotDecoder(slot);
                        scheduleTick();
                    }
                });
            } catch (e) {
                failSlot(slot);
            }
        }

        function stepSlot(slot, now, hasVisibleNeedingPoster) {
            if (slot.destroyed || slot.failed || !slot.parsed || contextLost || slot.flushing) return;
            if (!slot.card.isConnected) return;
            if (slot.card.dataset.isVisible !== "1") {
                if (slot.decoder && slot.decoderKind === "live") {
                    closeSlotDecoder(slot);
                }
                if (!slot.hasFrame && !slot.decoder && slot.copiesInFlight === 0 && !hasVisibleNeedingPoster) {
                    decodeSinglePoster(slot);
                }
                return;
            }

            if (paused) {
                if (!slot.hasFrame && !slot.decoder && slot.copiesInFlight === 0) {
                    decodeSinglePoster(slot);
                }
                return;
            }

            if (!slot.decoder) {
                openSlotDecoder(slot, "live");
                if (!slot.decoder) {
                    // Live decoder budget full (e.g. wide 4K grid): still decode a crisp thumbnail via the dedicated poster pool
                    if (!slot.hasFrame && slot.copiesInFlight === 0) {
                        decodeSinglePoster(slot);
                    }
                    return;
                }
                slot.startTimeMs = now;
                feedFrame(slot, slot.parsed.firstKeyIdx || 0);
                return;
            }

            if (slot.decoder.decodeQueueSize > 2) return;

            const frames = slot.parsed.frames;
            const startKey = slot.parsed.firstKeyIdx || 0;
            const durMs = slot.parsed.durationMs;
            let targetMs = (now - slot.startTimeMs);
            if (slot.card === clockCard && typeof clockFn === "function") {
                const extMs = clockFn();
                if (extMs !== null && extMs !== undefined && isFinite(extMs)) {
                    targetMs = extMs;
                    slot.startTimeMs = now - extMs;
                }
            }
            if (targetMs >= durMs) {
                targetMs = targetMs % durMs;
                slot.startTimeMs = now - targetMs;
                slot.frameIdx = startKey;
            } else if (slot.lastTargetMs !== undefined && slot.lastTargetMs >= 0 && targetMs + 50 < slot.lastTargetMs) {
                slot.frameIdx = startKey;
            }
            slot.lastTargetMs = targetMs;
            if (slot.frameIdx >= frames.length) {
                if (targetMs < (frames[frames.length - 1].tsUs / 1000)) {
                    slot.frameIdx = startKey;
                } else {
                    return;
                }
            }

            // Decode up to 2 frames per tick to stay in sync without spiking CPU
            let decodedThisTick = 0;
            while (slot.frameIdx < frames.length && decodedThisTick < 2) {
                const fr = frames[slot.frameIdx];
                if ((fr.tsUs / 1000) > targetMs && slot.hasFrame) break;
                if (!feedFrame(slot, slot.frameIdx)) break;
                decodedThisTick++;
            }
        }

        function uploadPlane(texUnit, tex, dimObj, w, h, stride, data, offset) {
            gl.activeTexture(texUnit);
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, stride);
            const slice = data.subarray(offset, offset + stride * h);
            if (dimObj.w === w && dimObj.h === h) {
                gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RED, gl.UNSIGNED_BYTE, slice);
            } else {
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, slice);
                dimObj.w = w;
                dimObj.h = h;
            }
        }

        function drawFrame() {
            const cRect = ensureCanvasSize();
            const sRect = scroller ? scroller.getBoundingClientRect() : cRect;
            const scLeft = Math.max(0, Math.floor((sRect.left - cRect.left) * canvasDpr));
            const scWidth = Math.max(0, Math.floor((scroller ? scroller.clientWidth : cRect.width) * canvasDpr));
            const scTop = Math.max(0, Math.floor((sRect.top - cRect.top) * canvasDpr));
            const scHeight = Math.max(0, Math.floor((scroller ? scroller.clientHeight : cRect.height) * canvasDpr));

            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.disable(gl.SCISSOR_TEST);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);

            if (slots.size === 0 || scWidth <= 0 || scHeight <= 0) {
                needsDraw = false;
                return;
            }

            // Occlude open variations dropdown so cards underneath never paint over it
            let occX = 0, occY = 0, occR = 0, occB = 0;
            const openPop = container.querySelector(".grid-view-item.variants-open .grid-view-item__variations:not(.hidden)");
            if (openPop) {
                const pr = openPop.getBoundingClientRect();
                occX = pr.left - cRect.left;
                occY = pr.top - cRect.top;
                occR = pr.right - cRect.left;
                occB = pr.bottom - cRect.top;
            }

            gl.enable(gl.SCISSOR_TEST);
            gl.scissor(scLeft, Math.max(0, canvas.height - scTop - scHeight), scWidth, scHeight);

            gl.useProgram(prog);
            gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
            gl.enableVertexAttribArray(aPos);
            gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
            gl.uniform2f(uCanvas, canvasCssW, canvasCssH);
            gl.uniform4f(uOcc, occX, occY, occR, occB);
            gl.uniform1i(uY, 0);
            gl.uniform1i(uU, 1);
            gl.uniform1i(uV, 2);

            let didUpload = false;
            for (const slot of slots.values()) {
                if (slot.destroyed || !slot.hasFrame || !slot.yuvBuf || !slot.previewBox || !slot.card.isConnected) continue;
                const r = slot.previewBox.getBoundingClientRect();
                if (r.width <= 1 || r.height <= 1) continue;
                const x = r.left - cRect.left;
                const y = r.top - cRect.top;
                if (y + r.height < 0 || y > canvasCssH) continue;

                const w = slot.yuvW;
                const h = slot.yuvH;
                const cw = (w + 1) >> 1;
                const ch = (h + 1) >> 1;
                if (!slot.texY) {
                    slot.texY = createPlaneTexture();
                    slot.texU = createPlaneTexture();
                    slot.texV = createPlaneTexture();
                    slot.texDirty = true;
                }
                if (slot.texDirty) {
                    uploadPlane(gl.TEXTURE0, slot.texY, slot.texDims.y, w, h, slot.yStride, slot.yuvBuf, slot.yOff);
                    uploadPlane(gl.TEXTURE1, slot.texU, slot.texDims.u, cw, ch, slot.uStride, slot.yuvBuf, slot.uOff);
                    uploadPlane(gl.TEXTURE2, slot.texV, slot.texDims.v, cw, ch, slot.vStride, slot.yuvBuf, slot.vOff);
                    slot.texDirty = false;
                    didUpload = true;
                } else {
                    gl.activeTexture(gl.TEXTURE0);
                    gl.bindTexture(gl.TEXTURE_2D, slot.texY);
                    gl.activeTexture(gl.TEXTURE1);
                    gl.bindTexture(gl.TEXTURE_2D, slot.texU);
                    gl.activeTexture(gl.TEXTURE2);
                    gl.bindTexture(gl.TEXTURE_2D, slot.texV);
                }

                // The texture already starts at the visible origin. Only apply object-fit: cover.
                const srcAspect = w / Math.max(1, h);
                const dstAspect = r.width / Math.max(1, r.height);
                const uS = Math.min(1, dstAspect / srcAspect);
                const vS = Math.min(1, srcAspect / dstAspect);
                const u0 = (1 - uS) * 0.5;
                const v0 = (1 - vS) * 0.5;

                gl.uniform4f(uRect, x, y, r.width, r.height);
                gl.uniform4f(uUvRect, u0, v0, uS, vS);
                gl.drawArrays(gl.TRIANGLES, 0, 6);
            }

            if (didUpload) gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
            gl.disable(gl.SCISSOR_TEST);
            needsDraw = false;
        }

        function tick(now) {
            rafId = null;
            if (destroyed || contextLost) return;
            if (!paused && shouldPlay && !shouldPlay()) {
                paused = true;
                for (const slot of slots.values()) {
                    if (slot.decoder && !slot.flushing) closeSlotDecoder(slot);
                }
                needsDraw = true;
            }
            let anyAnimating = false;
            // Prune before the poster and animation eligibility checks, including
            // slots still waiting for I/O or a decoder flush.
            for (const card of slots.keys()) {
                if (!card.isConnected) unregisterSlot(card);
            }
            let anyPendingDecode = false;
            let hasVisibleNeedingPoster = false;
            for (const slot of slots.values()) {
                if (!slot.destroyed && !slot.failed && slot.parsed && !slot.hasFrame && slot.card.dataset.isVisible === "1") {
                    hasVisibleNeedingPoster = true;
                    break;
                }
            }
            // Prioritize visible slots first so capped VideoDecoder slots go to on-screen cards before overscan
            for (const slot of slots.values()) {
                if (slot.card.dataset.isVisible === "1") {
                    stepSlot(slot, now, hasVisibleNeedingPoster);
                    if (!slot.destroyed && !slot.failed) {
                        if (!paused && slot.decoderKind === "live") anyAnimating = true;
                        else if (slot.parsed && !slot.hasFrame && !slot.decoder && slot.copiesInFlight === 0 && activePosterDecoders < MAX_POSTER_DECODERS) {
                            anyPendingDecode = true;
                        }
                    }
                }
            }
            for (const slot of slots.values()) {
                if (slot.card.dataset.isVisible !== "1") {
                    stepSlot(slot, now, hasVisibleNeedingPoster);
                    if (!slot.destroyed && !slot.failed && !slot.hasFrame && slot.parsed && !slot.decoder && slot.copiesInFlight === 0 && !hasVisibleNeedingPoster && activePosterDecoders < MAX_POSTER_DECODERS) {
                        anyPendingDecode = true;
                    }
                }
            }
            if (needsDraw || anyAnimating) {
                drawFrame();
            }
            if (anyAnimating || needsDraw || anyPendingDecode) {
                scheduleTick();
            }
        }

        function scheduleTick() {
            if (!destroyed && !contextLost && rafId === null) {
                rafId = requestAnimationFrame(tick);
            }
        }

        function registerSlot(card, filePath) {
            if (destroyed || contextLost || !card || !filePath) return false;
            const pathKey = normPathKey(filePath);
            const prev = slots.get(card);
            if (prev && prev.pathKey === pathKey && !prev.failed) {
                needsDraw = true;
                scheduleTick();
                return true;
            }
            if (prev) unregisterSlot(card);

            const previewBox = card.querySelector(".grid-view-item__preview");
            if (!previewBox) return false;

            const cachedFirst = firstFrameCache.get(getFirstFrameCacheKey(pathKey, paused))
                || firstFrameCache.get(getFirstFrameCacheKey(pathKey, !paused));
            const slot = {
                card,
                previewBox,
                filePath,
                pathKey,
                parsed: null,
                decoder: null,
                decoderKind: "",
                flushing: false,
                posterCapturePaused: false,
                lastSkippedFrame: null,
                copiesInFlight: 0,
                stagingBuf: null,
                yuvBuf: cachedFirst ? cachedFirst.yuvBuf : null,
                cachedFirstBuf: cachedFirst ? cachedFirst.yuvBuf : null,
                yuvW: cachedFirst ? cachedFirst.yuvW : 0,
                yuvH: cachedFirst ? cachedFirst.yuvH : 0,
                yOff: cachedFirst ? cachedFirst.yOff : 0,
                yStride: cachedFirst ? cachedFirst.yStride : 0,
                uOff: cachedFirst ? cachedFirst.uOff : 0,
                uStride: cachedFirst ? cachedFirst.uStride : 0,
                vOff: cachedFirst ? cachedFirst.vOff : 0,
                vStride: cachedFirst ? cachedFirst.vStride : 0,
                hasFrame: Boolean(cachedFirst),
                texY: null,
                texU: null,
                texV: null,
                texDims: { y: { w: 0, h: 0 }, u: { w: 0, h: 0 }, v: { w: 0, h: 0 } },
                texDirty: Boolean(cachedFirst),
                frameIdx: 0,
                posterTargetUs: 0,
                startTimeMs: performance.now(),
                failed: false,
                generation: 0,
                destroyed: false
            };
            slots.set(card, slot);
            if (cachedFirst) {
                needsDraw = true;
                scheduleTick();
            }

            loadParsedWebM(filePath).then((parsed) => {
                if (slot.destroyed || destroyed || contextLost) return;
                if (!parsed) {
                    failSlot(slot);
                    return;
                }
                slot.parsed = parsed;
                slot.frameIdx = parsed.firstKeyIdx || 0;
                slot.startTimeMs = performance.now();
                needsDraw = true;
                scheduleTick();
            });

            return true;
        }

        function unregisterSlot(card) {
            const slot = slots.get(card);
            if (!slot) return;
            slot.destroyed = true;
            closeSlotDecoder(slot);
            releaseSlotTextures(slot);
            slot.yuvBuf = null;
            slot.stagingBuf = null;
            slot.cachedFirstBuf = null;
            slot.parsed = null;
            slots.delete(card);
            if (clockCard === card) {
                clockCard = null;
                clockFn = null;
            }
            needsDraw = true;
            scheduleTick();
        }

        function invalidatePath(filePath) {
            if (!filePath) return;
            const pathKey = normPathKey(filePath);
            inFlightReads.delete(pathKey);
            cache.delete(pathKey);
            firstFrameCache.delete(getFirstFrameCacheKey(pathKey, false));
            firstFrameCache.delete(getFirstFrameCacheKey(pathKey, true));
            for (const slot of Array.from(slots.values())) {
                if (slot.pathKey !== pathKey) continue;
                unregisterSlot(slot.card);
                if (slot.card.isConnected) registerSlot(slot.card, filePath);
            }
        }

        function drawNow() {
            if (destroyed || contextLost) return;
            drawFrame();
        }

        function notifyScroll() {
            if (destroyed || contextLost) return;
            // Draw immediately in the same scroll frame so WebGL thumbnails stay pixel-locked to DOM cards (zero after-image)
            drawFrame();
            let needTick = !paused;
            if (!needTick) {
                for (const slot of slots.values()) {
                    if (!slot.destroyed && !slot.failed && !slot.hasFrame) {
                        needTick = true;
                        break;
                    }
                }
            }
            if (needTick) scheduleTick();
        }

        function setPaused(nextPaused) {
            const p = Boolean(nextPaused);
            if (paused === p) return;
            paused = p;
            if (paused) {
                for (const slot of slots.values()) {
                    if (slot.decoder && !slot.flushing) closeSlotDecoder(slot);
                }
            }
            needsDraw = true;
            scheduleTick();
        }

        function setClock(card, fn) {
            clockCard = card || null;
            clockFn = typeof fn === "function" ? fn : null;
        }

        function requestRedraw() {
            needsDraw = true;
            scheduleTick();
        }

        function restartSlot(card) {
            const slot = slots.get(card);
            if (!slot || slot.destroyed || slot.failed) return false;
            slot.startTimeMs = performance.now();
            slot.frameIdx = 0;
            slot.lastTargetMs = -1;
            if (slot.decoder) {
                closeSlotDecoder(slot);
            }
            // If all live animation decoders are occupied, evict one non-selected slot so the chosen card always animates
            if (!paused && activeDecoders >= MAX_ACTIVE_DECODERS) {
                for (const other of slots.values()) {
                    if (other !== slot && other.card !== clockCard && other.decoder && other.decoderKind === "live") {
                        closeSlotDecoder(other);
                        break;
                    }
                }
            }
            needsDraw = true;
            scheduleTick();
            return true;
        }

        function clearAllSlots() {
            for (const slot of slots.values()) {
                slot.destroyed = true;
                closeSlotDecoder(slot);
                releaseSlotTextures(slot);
                slot.yuvBuf = null;
                slot.stagingBuf = null;
                slot.cachedFirstBuf = null;
                slot.parsed = null;
            }
            slots.clear();
            clockCard = null;
            clockFn = null;
            needsDraw = true;
            if (!destroyed && !contextLost) drawFrame();
        }

        function destroy() {
            if (destroyed) return;
            destroyed = true;
            if (rafId !== null) {
                cancelAnimationFrame(rafId);
                rafId = null;
            }
            clearAllSlots();
            cache.clear();
            firstFrameCache.clear();
            for (const job of readQueue) job.resolve(null);
            inFlightReads.clear();
            readQueue.length = 0;
            try {
                gl.deleteBuffer(quadBuf);
                gl.deleteProgram(prog);
                const ext = gl.getExtension("WEBGL_lose_context");
                if (ext) ext.loseContext();
            } catch (e) {}
            canvas.remove();
        }

        return {
            registerSlot,
            unregisterSlot,
            restartSlot,
            invalidatePath,
            drawNow,
            notifyScroll,
            setPaused,
            setClock,
            requestRedraw,
            clearAllSlots,
            destroy,
            getStats: () => ({
                slots: slots.size, activeDecoders, activePosterDecoders, paused, contextLost,
                cacheSize: cache.size, cacheBytes: cache.bytes,
                firstFrameCacheSize: firstFrameCache.size, firstFrameCacheBytes: firstFrameCache.bytes
            })
        };
    }

    return {
        demuxWebM,
        createLruCache,
        isSupported,
        createPreviewEngine
    };
});
