"use strict";
window.SCPanelFactories.waveforms = function createWaveforms(panel) {
    const { hasNode, fs, path } = panel.environment;
    const { state } = panel.model;
    const { dom } = panel;
    const { ensureWaveformCacheLoaded, scheduleSaveWaveformCache, getWaveformCacheKey } = panel.waveformCache;

    let decodedBufferCache = new Map();  // Cache recent AudioBuffers for instant Reverse/Pitch

    let waveformQueue = [];
    let activeDecoders = 0;
    const MAX_CONCURRENT_DECODERS = 3;

    let pendingNonWavXmpMarker = null;  // { path, seconds } while waiting for non-WAV duration decode

    // ================= CONTINUOUS FILLED POLYGON WAVEFORM GENERATOR & AUDIO DECODER =================
    function getLoadingWaveformSvg() {
        return `<svg preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 100">
            <g transform="translate(0 25) scale(1 0.25)"><path d="M0 0 l600 0 l0 -1 l-600 0 Z"/></g>
            <g transform="translate(0 75) scale(1 0.25)"><path d="M0 0 l600 0 l0 -1 l-600 0 Z"/></g>
        </svg>`;
    }

    const waveformPending = new Map(); // key -> Set<cardEl>
    const failedWaveforms = new Set();

    function enqueueWaveformDecode(asset, card) {
        ensureWaveformCacheLoaded();
        const key = getWaveformCacheKey(asset);
        if (panel.waveformCache.getEntry(key)) {
            if (card) {
                const wrap = card.querySelector(".card-waveform-svg-wrap");
                if (wrap) {
                    wrap.innerHTML = panel.waveformCache.getEntry(key).svg;
                    panel.marks.applyCardInOutToElement(card, state.audioInOutMap && state.audioInOutMap[asset.normPath]);
                }
            }
            return;
        }
        if (failedWaveforms.has(key)) return;
        if (waveformPending.has(key)) {
            if (card) waveformPending.get(key).add(card);
            return;
        }
        const cardSet = new Set();
        if (card) cardSet.add(card);
        waveformPending.set(key, cardSet);
        waveformQueue.push({ asset, key });
        processWaveformQueue();
    }

    function processWaveformQueue() {
        if (!hasNode) return;
        while (activeDecoders < MAX_CONCURRENT_DECODERS && waveformQueue.length > 0) {
            const job = waveformQueue.shift();
            const waitingSet = waveformPending.get(job.key);
            if (!waitingSet) continue;
            const connectedCards = [];
            waitingSet.forEach((c) => { if (c && c.isConnected) connectedCards.push(c); });
            if (connectedCards.length === 0 && !(state.selectedAsset && state.selectedAsset.path === job.asset.path)) {
                waveformPending.delete(job.key);
                continue;
            }
            if (panel.waveformCache.getEntry(job.key)) {
                waveformPending.delete(job.key);
                for (const c of connectedCards) {
                    const wrap = c.querySelector(".card-waveform-svg-wrap");
                    if (wrap) {
                        wrap.innerHTML = panel.waveformCache.getEntry(job.key).svg;
                        panel.marks.applyCardInOutToElement(c, state.audioInOutMap && state.audioInOutMap[job.asset.normPath]);
                    }
                }
                continue;
            }
            activeDecoders++;
            decodeContinuousWaveformSvg(job.asset)
                .then((result) => {
                    const targets = waveformPending.get(job.key);
                    waveformPending.delete(job.key);
                    if (result) {
                        failedWaveforms.delete(job.key);
                        if (hasNode && window.SCXmpMarker && result.xmpMarkerRatio === undefined) {
                            const xmpInfo = panel.marks.readCachedAudioXmpMarker(job.asset, result.duration || 0);
                            result.xmpMarkerRatio = (xmpInfo && typeof xmpInfo.ratio === "number" && isFinite(xmpInfo.ratio))
                                ? Math.max(0, Math.min(1, xmpInfo.ratio))
                                : null;
                        }
                        panel.waveformCache.putEntry(job.key, result);
                        scheduleSaveWaveformCache(job.asset.rootPath);
                        if (targets) {
                            targets.forEach((c) => {
                                if (c && c.isConnected) {
                                    const wrap = c.querySelector(".card-waveform-svg-wrap");
                                    if (wrap) wrap.innerHTML = result.svg;
                                    panel.marks.applyCardInOutToElement(c, state.audioInOutMap && state.audioInOutMap[job.asset.normPath]);
                                    panel.marks.applyCardMarkerToElement(c, panel.marks.getKnownAudioMarkerRatio(job.asset));
                                }
                            });
                        }
                        if (state.selectedAsset && state.selectedAsset.path === job.asset.path) {
                            dom.dockWaveformSvgWrap.innerHTML = result.svg;
                            if (pendingNonWavXmpMarker &&
                                pendingNonWavXmpMarker.path === job.asset.path &&
                                result.duration > 0) {
                                const xmpRatio = Math.max(0, Math.min(1, pendingNonWavXmpMarker.seconds / result.duration));
                                pendingNonWavXmpMarker = null;
                                state.audioMarkerRatio = state.audioReverse ? (1 - xmpRatio) : xmpRatio;
                                result.xmpMarkerRatio = xmpRatio;
                                panel.marks.rememberMarker(getWaveformCacheKey(job.asset), {
                                    ratio: xmpRatio,
                                    seconds: result.duration * xmpRatio,
                                    durationSec: result.duration,
                                    source: "embedded_xmp"
                                });
                                panel.marks.syncAudioCardMarkerOverlay(job.asset.normPath, xmpRatio);
                                panel.marks.renderWaveformRangeAndMarker();
                            } else {
                                panel.marks.updateDockDurationDisplay();
                            }
                        }
                    } else {
                        failedWaveforms.add(job.key);
                    }
                })
                .catch(() => {
                    waveformPending.delete(job.key);
                    failedWaveforms.add(job.key);
                })
                .finally(() => {
                    activeDecoders--;
                    processWaveformQueue();
                });
        }
    }

    function roundAdaptive(val) {
        return Math.abs(val) < 5 ? Math.round(val * 10) / 10 : Math.round(val);
    }

    const COMPRESSED_AUDIO_DECODE_EXTS = new Set([".mp3", ".aac", ".m4a", ".ogg", ".opus", ".wma", ".flac"]);

    const pendingDecodes = new Map();
    const bufferVersions = new WeakMap();

    function cachedAudioBuffer(asset) {
        const buffer = decodedBufferCache.get(asset.normPath);
        if (!buffer || !bufferVersions.has(buffer)) return buffer;
        return bufferVersions.get(buffer) === getWaveformCacheKey(asset) ? buffer : null;
    }

    function invalidateDecode(pathKey) {
        pendingDecodes.delete(pathKey);
        decodedBufferCache.delete(pathKey);
    }

    async function getOrDecodeAudioBuffer(asset) {
        if (!asset) return null;
        const cached = cachedAudioBuffer(asset);
        if (cached) return cached;
        if (!hasNode) return null;
        const pathKey = asset.normPath;
        const version = getWaveformCacheKey(asset);
        const prior = pendingDecodes.get(pathKey);
        if (prior && prior.version === version) return prior.promise;
        const job = { version };
        pendingDecodes.set(pathKey, job);
        try {
            job.promise = decodeFile(asset, job);
            return await job.promise;
        } finally {
            if (pendingDecodes.get(pathKey) === job) pendingDecodes.delete(pathKey);
        }
    }

    async function decodeFile(asset, job) {
        // Cap compressed audio at 20MB (1-hour 128kbps MP3 is ~58MB -> ~1.4GB decoded PCM) and uncompressed WAV/AIFF at 75MB
        const ext = path ? path.extname(String(asset.path || "")).toLowerCase() : "";
        const maxDecodeBytes = COMPRESSED_AUDIO_DECODE_EXTS.has(ext) ? (20 * 1024 * 1024) : (75 * 1024 * 1024);
        if (asset.size > maxDecodeBytes) return null;

        const audioCtx = panel.playback.getAudioContext();
        const buf = await fs.promises.readFile(asset.path);
        if (pendingDecodes.get(asset.normPath) !== job) return null;
        const arrayBuffer = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
        if (pendingDecodes.get(asset.normPath) !== job) return null;
        bufferVersions.set(audioBuffer, job.version);
        if (decodedBufferCache.size > 4) {
            const oldestKey = decodedBufferCache.keys().next().value;
            decodedBufferCache.delete(oldestKey);
        }
        decodedBufferCache.set(asset.normPath, audioBuffer);
        return audioBuffer;
    }

    async function decodeContinuousWaveformSvg(asset) {
        try {
            const audioBuffer = await getOrDecodeAudioBuffer(asset);
            if (!audioBuffer) return null;

            const totalSamples = audioBuffer.length;
            if (!totalSamples) return null;
            const numChannels = Math.min(2, audioBuffer.numberOfChannels);
            const channels = [];

            for (let ch = 0; ch < numChannels; ch++) {
                const data = audioBuffer.getChannelData(ch);
                const minMax = [];
                // Use proportional boundaries so no tail samples are discarded.
                // For sub-600-sample clips repeat samples across the full viewBox.
                for (let column = 0; column < 600; column++) {
                    const start = Math.floor(column * totalSamples / 600);
                    const end = Math.max(start + 1, Math.floor((column + 1) * totalSamples / 600));
                    let minVal = Infinity;
                    let maxVal = -Infinity;
                    for (let i = start; i < end; i++) {
                        const s = data[i];
                        if (s < minVal) minVal = s;
                        if (s > maxVal) maxVal = s;
                    }
                    minMax.push(minVal, maxVal);
                }
                channels.push(minMax);
            }

            // Do not retain large decoded PCM buffers in RAM merely from background SVG generation
            if (!state.selectedAsset || state.selectedAsset.normPath !== asset.normPath) {
                if (decodedBufferCache.get(asset.normPath) === audioBuffer) decodedBufferCache.delete(asset.normPath);
            }

            if (channels.length === 1) {
                channels.push(channels[0]);
            }

            const gElements = [];
            const chCount = channels.length;

            for (let o = 0; o < chCount; o++) {
                const r = channels[o];
                const numPoints = r.length / 2;
                const cmds = [];
                const scale = 99;
                let prev = null;
                let runLen = 0;

                for (let c = 0; c < numPoints; c++) {
                    const minSample = r[2 * c];
                    const maxSample = r[2 * c + 1];
                    let yMin = roundAdaptive(minSample * scale);
                    const yMax = roundAdaptive(maxSample * scale);
                    if (yMax - yMin < 1) {
                        yMin = yMax - 1;
                    }
                    if (prev) {
                        const dy = yMin - prev[1];
                        if (dy === 0 && runLen >= 1) {
                            runLen++;
                            cmds[cmds.length - 1] = `l${runLen} 0`;
                        } else {
                            runLen = dy === 0 ? 1 : 0;
                            cmds.push(`l${c - prev[0]} ${+dy.toFixed(1)}`);
                        }
                        prev[0] = c;
                        prev[1] = yMin;
                    } else {
                        cmds.push(`M${c} ${yMin}`);
                        prev = [c, yMin];
                    }
                }

                runLen = 0;
                for (let c = numPoints - 1; c >= 0; c--) {
                    const maxSample = r[2 * c + 1];
                    const yMax = roundAdaptive(maxSample * scale);
                    const dy = yMax - prev[1];
                    if (dy === 0 && runLen >= 1) {
                        runLen++;
                        cmds[cmds.length - 1] = `l${-runLen} 0`;
                    } else {
                        runLen = dy === 0 ? 1 : 0;
                        cmds.push(`l${c - prev[0]} ${+dy.toFixed(1)}`);
                    }
                    prev[0] = c;
                    prev[1] = yMax;
                }

                cmds.push("Z");
                const transform = `translate(0 ${((o + 0.5) * (100 / chCount)).toFixed(2)}) scale(1 ${((1 / chCount) * 0.5).toFixed(2)})`;
                gElements.push(`<g transform="${transform}"><path d="${cmds.join(" ")}" /></g>`);
            }

            const svg = `<svg preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 100">${gElements.join("")}</svg>`;
            return {
                duration: Number(audioBuffer.duration.toFixed(2)),
                svg: svg
            };
        } catch (e) {
            return null;
        }
    }

    return {
        decodedBufferCache, waveformQueue, getLoadingWaveformSvg,
        waveformPending, failedWaveforms, enqueueWaveformDecode, getOrDecodeAudioBuffer,
        roundAdaptive, cachedAudioBuffer, invalidateDecode,
        disposeDecodes() { pendingDecodes.clear(); decodedBufferCache.clear(); },
        deferXmpMarker(marker) { pendingNonWavXmpMarker = marker; }
    };
};
