"use strict";
window.SCPanelFactories.audioRender = function createAudioRender(panel) {
    const { hasNode, fs, path, cryptoNode, APP_DATA_DIR, RENDERED_AUDIO_DIR, evalHostScript } = panel.environment;
    const { writeFileAtomicSync } = panel.files;
    const { state } = panel.model;
    const { toFileUrl } = panel.ui;
    const { isPreinstalledAssetsPath } = panel.templates;
    const { getWaveformCacheKey } = panel.waveformCache;
    const { cachedAudioBuffer, getOrDecodeAudioBuffer } = panel.waveforms;

    const reversedBlobUrlCache = new Map();
    const reversedVersions = new Map();
    let disposed = false;

    function disposeReversePreviews() {
        disposed = true;
        for (const key of reversedBlobUrlCache.keys()) forgetReverse(key);
    }

    function forgetReverse(pathKey) {
        const url = reversedBlobUrlCache.get(pathKey);
        if (url) {
            try { URL.revokeObjectURL(url); } catch (_) {}
        }
        reversedBlobUrlCache.delete(pathKey);
        reversedVersions.delete(pathKey);
    }

    function cachedReverse(asset) {
        return reversedVersions.get(asset.normPath) === getWaveformCacheKey(asset)
            ? reversedBlobUrlCache.get(asset.normPath) : null;
    }

    // ================= WAV ENCODER FOR PITCH & REVERSE PREVIEW / TIMELINE INSERTION =================
    function encodeAudioBufferToWavBuffer(audioBuffer, reverse, pitchSemitones) {
        const numCh = Math.min(2, audioBuffer.numberOfChannels);
        const sampleRate = audioBuffer.sampleRate;
        const rate = Math.pow(2, (pitchSemitones || 0) / 12);
        const srcLen = audioBuffer.length;
        const outLen = Math.max(1, Math.floor(srcLen / rate));

        const bytesPerSample = 2; // 16-bit PCM
        const blockAlign = numCh * bytesPerSample;
        const dataSize = outLen * blockAlign;
        const arrayBuf = new ArrayBuffer(44 + dataSize);
        const view = new DataView(arrayBuf);

        function writeStr(offset, str) {
            for (let i = 0; i < str.length; i++) {
                view.setUint8(offset + i, str.charCodeAt(i));
            }
        }

        writeStr(0, "RIFF");
        view.setUint32(4, 36 + dataSize, true);
        writeStr(8, "WAVE");
        writeStr(12, "fmt ");
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true); // PCM
        view.setUint16(22, numCh, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * blockAlign, true);
        view.setUint16(32, blockAlign, true);
        view.setUint16(34, 16, true);
        writeStr(36, "data");
        view.setUint32(40, dataSize, true);

        const chData = [];
        for (let c = 0; c < numCh; c++) {
            chData.push(audioBuffer.getChannelData(c));
        }

        let offset = 44;
        for (let i = 0; i < outLen; i++) {
            const srcPos = i * rate;
            const idx0 = Math.min(srcLen - 1, Math.floor(srcPos));
            const idx1 = Math.min(srcLen - 1, idx0 + 1);
            const frac = srcPos - idx0;

            const rIdx0 = reverse ? (srcLen - 1 - idx0) : idx0;
            const rIdx1 = reverse ? (srcLen - 1 - idx1) : idx1;

            for (let c = 0; c < numCh; c++) {
                const arr = chData[c];
                const sample = arr[rIdx0] + (arr[rIdx1] - arr[rIdx0]) * frac;
                const clamped = Math.max(-1, Math.min(1, sample));
                view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7FFF, true);
                offset += 2;
            }
        }

        return arrayBuf;
    }

    async function getReversedPreviewUrl(asset) {
        if (disposed) return null;
        const cached = cachedReverse(asset);
        if (cached) return cached;
        const version = getWaveformCacheKey(asset);
        const audioBuffer = await getOrDecodeAudioBuffer(asset);
        if (disposed || version !== getWaveformCacheKey(asset)) return null;
        if (!audioBuffer) return toFileUrl(asset.path);

        // Another caller can finish the same decode while we are awaiting it.
        const ready = cachedReverse(asset);
        if (ready) return ready;
        const wavArrayBuf = encodeAudioBufferToWavBuffer(audioBuffer, true, 0);
        const blob = new Blob([wavArrayBuf], { type: "audio/wav" });
        const blobUrl = URL.createObjectURL(blob);

        forgetReverse(asset.normPath);
        if (reversedBlobUrlCache.size > 4) forgetReverse(reversedBlobUrlCache.keys().next().value);
        reversedVersions.set(asset.normPath, version);
        reversedBlobUrlCache.set(asset.normPath, blobUrl);
        return blobUrl;
    }

    let cachedProjectDir = null;
    async function getProjectDir() {
        try {
            const p = await evalHostScript("scGetProjectDir()");
            const trimmed = typeof p === "string" ? p.trim() : "";
            if (trimmed && trimmed !== "EvalScript error." && !trimmed.startsWith("{") && (!hasNode || fs.existsSync(trimmed))) {
                cachedProjectDir = trimmed;
            } else {
                cachedProjectDir = null;
            }
        } catch (e) {
            cachedProjectDir = null;
        }
        return cachedProjectDir;
    }

    async function getRenderedAudioDir(asset) {
        if (state.renderedAudioLocation === "media_folder" && asset && asset.rootPath && !isPreinstalledAssetsPath(asset.rootPath) && fs.existsSync(asset.rootPath)) {
            return path.join(asset.rootPath, "_Studio Composer Previews", "Rendered");
        }
        if (state.renderedAudioLocation === "project_folder") {
            const pd = await getProjectDir();
            if (pd && fs.existsSync(pd)) return path.join(pd, "Studio Composer Rendered Audio");
        }
        return RENDERED_AUDIO_DIR;
    }

    // All folders that may contain rendered WAVs (for cleanup / stats)
    async function getAllRenderedAudioDirs() {
        const dirsByNorm = new Map();
        const addDir = (d) => {
            if (!d) return;
            try {
                const resolved = path.resolve(String(d));
                const key = resolved.toLowerCase();
                if (!dirsByNorm.has(key) && fs.existsSync(resolved)) dirsByNorm.set(key, resolved);
            } catch (e) {}
        };
        addDir(RENDERED_AUDIO_DIR);
        for (const cat of state.categories) {
            if (!cat || cat.isAssetPack) continue;
            for (const f of (cat.folders || [])) {
                if (!f || !f.path || f.isVirtual || isPreinstalledAssetsPath(f.path)) continue;
                addDir(path.join(f.path, "_Studio Composer Previews", "Rendered"));
            }
        }
        const pd = await getProjectDir();
        if (pd) addDir(path.join(pd, "Studio Composer Rendered Audio"));
        return Array.from(dirsByNorm.values());
    }

    // Keep ownership records outside media and project folders. Names alone cannot
    // distinguish a generated file from a user's recording or a replacement.
    function receiptPath(filePath) {
        const key = cryptoNode.createHash("sha256").update(path.resolve(filePath).toLowerCase()).digest("hex");
        return path.join(APP_DATA_DIR, "RenderReceipts", key + ".json");
    }

    function fileIdentity(filePath) {
        const st = fs.lstatSync(filePath, { bigint: true });
        if (!st.isFile() || st.nlink !== 1n) return null;
        return [st.dev, st.ino, st.birthtimeNs, st.mtimeNs, st.ctimeNs, st.size].join(":");
    }

    function ownedRender(filePath) {
        try {
            const record = JSON.parse(fs.readFileSync(receiptPath(filePath), "utf8"));
            if (!record.identity || record.path !== path.resolve(filePath).toLowerCase()) return null;
            return fileIdentity(filePath) === record.identity ? record : null;
        } catch (_) {
            return null;
        }
    }

    function deleteRecordedRender(item) {
        const current = ownedRender(item.filePath);
        if (!current || current.identity !== item.identity) return false;
        fs.unlinkSync(item.filePath);
        try { fs.unlinkSync(receiptPath(item.filePath)); } catch (_) {}
        return true;
    }

    function writeRender(filePath, wav) {
        // Exclusive creation also protects against a collision while decoding.
        fs.writeFileSync(filePath, Buffer.from(wav), { flag: "wx" });
        try {
            const identity = fileIdentity(filePath);
            if (!identity) return;
            const receipt = receiptPath(filePath);
            fs.mkdirSync(path.dirname(receipt), { recursive: true });
            const record = { path: path.resolve(filePath).toLowerCase(), identity };
            writeFileAtomicSync(receipt, Buffer.from(JSON.stringify(record), "utf8"));
        } catch (_) {
            // A valid render without a receipt is usable, but never eligible for automatic deletion.
        }
    }

    function renderDestination(dir, asset, pitch, reverse) {
        const name = getRenderedWavFileName(asset, pitch, reverse);
        for (let i = 0; i < 1000; i++) {
            const candidate = path.join(dir, i ? name.slice(0, -4) + " (" + i + ").wav" : name);
            if (!fs.existsSync(candidate) || isRenderedWavFresh(candidate, asset.path)) return candidate;
        }
        throw new Error("No free render filename.");
    }

    async function collectRenderedAudioStats() {
        const dirs = await getAllRenderedAudioDirs();
        const files = [];
        let bytes = 0;
        for (const d of dirs) {
            let entries = [];
            try { entries = fs.readdirSync(d); } catch (_) { continue; }
            for (const f of entries) {
                if (!/\.wav$/i.test(f)) continue;
                const fp = path.join(d, f);
                try {
                    const recorded = ownedRender(fp);
                    if (!recorded) continue;
                    const size = fs.statSync(fp).size;
                    files.push({ filePath: fp, size, identity: recorded.identity });
                    bytes += size;
                } catch (e) {}
            }
        }
        return { files, count: files.length, bytes };
    }

    function getRenderedAudioDirSync(asset) {
        if (!hasNode) return null;
        if (state.renderedAudioLocation === "media_folder" && asset && asset.rootPath && !isPreinstalledAssetsPath(asset.rootPath) && fs.existsSync(asset.rootPath)) {
            return path.join(asset.rootPath, "_Studio Composer Previews", "Rendered");
        }
        if (state.renderedAudioLocation === "project_folder" && cachedProjectDir && fs.existsSync(cachedProjectDir)) {
            return path.join(cachedProjectDir, "Studio Composer Rendered Audio");
        }
        return RENDERED_AUDIO_DIR;
    }

    function getRenderedWavFileName(asset, pitchSemitones, reverse) {
        const rawBase = path.basename(asset.rawFileName || asset.name, path.extname(asset.rawFileName || asset.name));
        const baseName = String(rawBase || "Audio").replace(/[<>:"/\\|?*\x00-\x1f]/g, " ").replace(/\s+/g, " ").trim() || "Audio";
        const tags = [];
        if (pitchSemitones !== 0) tags.push(`Pitch ${pitchSemitones > 0 ? "+" + pitchSemitones : pitchSemitones}`);
        if (reverse) tags.push("Reversed");
        const normKey = String(asset.normPath || asset.path || "").toLowerCase();
        const pathHash = cryptoNode
            ? cryptoNode.createHash("md5").update(normKey).digest("hex").slice(0, 8)
            : String(normKey.length);
        return `${baseName} (${tags.join(", ")})_${pathHash}.wav`;
    }

    function isRenderedWavFresh(outPath, sourcePath) {
        try {
            if (!ownedRender(outPath)) return false;
            const outSt = fs.statSync(outPath);
            return outSt.size > 44 && outSt.mtimeMs >= fs.statSync(sourcePath).mtimeMs;
        } catch (e) {
            return false;
        }
    }

    function renderModifiedAudioToWavFileSync(asset, pitchSemitones, reverse) {
        if (!hasNode || !asset || !asset.path) return null;
        const targetDir = getRenderedAudioDirSync(asset);
        if (!targetDir) return null;
        try {
            if (!fs.existsSync(targetDir)) {
                fs.mkdirSync(targetDir, { recursive: true });
            }
            const outPath = renderDestination(targetDir, asset, pitchSemitones, reverse);
            if (isRenderedWavFresh(outPath, asset.path)) {
                return { path: outPath };
            }
            const audioBuffer = cachedAudioBuffer(asset);
            if (!audioBuffer) return null;
            const wavArrayBuf = encodeAudioBufferToWavBuffer(audioBuffer, reverse, pitchSemitones);
            writeRender(outPath, wavArrayBuf);
            return { path: outPath };
        } catch (e) {
            return null;
        }
    }

    function preWarmModifiedAudioInRam() {
        state.cachedModifiedAudioPath = null;
        if (!state.selectedAsset || state.selectedAsset.type !== "audio") return;
        if (state.audioPitch === 0 && !state.audioReverse) return;
        if (!cachedAudioBuffer(state.selectedAsset)) {
            getOrDecodeAudioBuffer(state.selectedAsset).catch(() => {});
        }
    }

    async function renderModifiedAudioToWavFile(asset, pitchSemitones, reverse) {
        if (!hasNode || !asset || !asset.path) return null;
        const targetDir = await getRenderedAudioDir(asset);
        if (!targetDir) return null;
        if (!fs.existsSync(targetDir)) {
            fs.mkdirSync(targetDir, { recursive: true });
        }
        const outPath = renderDestination(targetDir, asset, pitchSemitones, reverse);
        const rate = Math.pow(2, (pitchSemitones || 0) / 12);

        // Reuse an existing render before decoding the full audio file
        if (isRenderedWavFresh(outPath, asset.path)) {
            const wfKey = getWaveformCacheKey(asset);
            const cachedBaseDur = (panel.waveformCache.getEntry(wfKey) && panel.waveformCache.getEntry(wfKey).duration) ? panel.waveformCache.getEntry(wfKey).duration : 0;
            if (cachedBaseDur > 0) {
                state.cachedModifiedAudioPath = outPath;
                return { path: outPath, duration: Number((cachedBaseDur / rate).toFixed(2)) };
            }
            const audioBuffer = await getOrDecodeAudioBuffer(asset);
            const dur = audioBuffer ? Number((audioBuffer.duration / rate).toFixed(2)) : 2.0;
            state.cachedModifiedAudioPath = outPath;
            return { path: outPath, duration: dur };
        }

        const audioBuffer = await getOrDecodeAudioBuffer(asset);
        if (!audioBuffer) return null;
        const newDuration = Number((audioBuffer.duration / rate).toFixed(2));

        const wavArrayBuf = encodeAudioBufferToWavBuffer(audioBuffer, reverse, pitchSemitones);
        writeRender(outPath, wavArrayBuf);
        state.cachedModifiedAudioPath = outPath;
        return { path: outPath, duration: newDuration };
    }

    return {
        reversedBlobUrlCache, cachedReverse, forgetReverse, disposeReversePreviews,
        getReversedPreviewUrl, getRenderedAudioDir,
        getAllRenderedAudioDirs, collectRenderedAudioStats, deleteRecordedRender, renderModifiedAudioToWavFileSync,
        preWarmModifiedAudioInRam, renderModifiedAudioToWavFile, encodeAudioBufferToWavBuffer,
        isRenderedWavFresh, getRenderedWavFileName
    };
};
