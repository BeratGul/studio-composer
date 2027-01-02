"use strict";
window.SCPanelFactories.thumbnails = function createThumbnails(panel) {
    const {
        hasNode, fs, path, childProcess, zlib, cryptoNode, MOGRT_THUMBS_DIR, VIDEO_THUMBS_DIR,
        THUMB_GEN_EXE
    } = panel.environment;
    const { toFileUrl, escapeAttr } = panel.ui;

    // Extract embedded thumb.mp4 or thumb.png from a .mogrt (ZIP archive) into MOGRT_THUMBS_DIR
    const mogrtPreviewMemo = new Map();
    function getMogrtCachePaths(mogrtPath) {
        const hash = cryptoNode
            ? cryptoNode.createHash("md5").update(mogrtPath.toLowerCase()).digest("hex").slice(0, 14)
            : String(mogrtPath.length);
        return {
            cachedMp4: path.join(MOGRT_THUMBS_DIR, hash + ".mp4"),
            cachedPng: path.join(MOGRT_THUMBS_DIR, hash + ".png")
        };
    }

    function getCachedMogrtPreviewSync(mogrtPath) {
        if (!hasNode || !fs || !MOGRT_THUMBS_DIR || !mogrtPath) return null;
        const mKey = String(mogrtPath).toLowerCase();
        if (mogrtPreviewMemo.has(mKey)) return mogrtPreviewMemo.get(mKey);
        try {
            const { cachedMp4, cachedPng } = getMogrtCachePaths(mogrtPath);
            if (fs.existsSync(cachedMp4) && fs.statSync(cachedMp4).size > 0) {
                const res = { previewPath: cachedMp4, previewType: "video" };
                mogrtPreviewMemo.set(mKey, res);
                return res;
            }
            if (fs.existsSync(cachedPng) && fs.statSync(cachedPng).size > 0) {
                const res = { previewPath: cachedPng, previewType: "image" };
                mogrtPreviewMemo.set(mKey, res);
                return res;
            }
        } catch (e) {}
        return null;
    }

    function extractMogrtPreviewFromBuffer(mogrtPath, buf) {
        if (!hasNode || !fs || !zlib || !MOGRT_THUMBS_DIR || !buf || !mogrtPath) return null;
        const mKey = String(mogrtPath).toLowerCase();
        try {
            const { cachedMp4, cachedPng } = getMogrtCachePaths(mogrtPath);
            // Locate End of Central Directory (EOCD) signature 0x06054b50
            let eocdPos = -1;
            const minPos = Math.max(0, buf.length - 65557);
            for (let i = buf.length - 22; i >= minPos; i--) {
                if (buf.readUInt32LE(i) === 0x06054b50) {
                    eocdPos = i;
                    break;
                }
            }
            if (eocdPos === -1) {
                mogrtPreviewMemo.set(mKey, null);
                return null;
            }

            const cdCount = buf.readUInt16LE(eocdPos + 10);
            const cdOffset = buf.readUInt32LE(eocdPos + 16);
            let ptr = cdOffset;
            let bestEntry = null;

            for (let i = 0; i < cdCount; i++) {
                if (ptr + 46 > buf.length || buf.readUInt32LE(ptr) !== 0x02014b50) break;
                const method = buf.readUInt16LE(ptr + 10);
                const compSize = buf.readUInt32LE(ptr + 20);
                const nameLen = buf.readUInt16LE(ptr + 28);
                const extraLen = buf.readUInt16LE(ptr + 30);
                const commentLen = buf.readUInt16LE(ptr + 32);
                const localHeaderOffset = buf.readUInt32LE(ptr + 42);
                if (ptr + 46 + nameLen + extraLen + commentLen > buf.length) break;
                const fileName = buf.toString("utf8", ptr + 46, ptr + 46 + nameLen);
                const lowerFileName = fileName.toLowerCase();

                if (
                    !lowerFileName.includes("__macosx") &&
                    !path.basename(lowerFileName).startsWith("._") &&
                    (lowerFileName.endsWith("thumb.mp4") || lowerFileName.endsWith("thumb.png"))
                ) {
                    const isVideo = lowerFileName.endsWith(".mp4");
                    if (!bestEntry || (isVideo && bestEntry.previewType !== "video")) {
                        bestEntry = {
                            method,
                            compSize,
                            localHeaderOffset,
                            previewType: isVideo ? "video" : "image",
                            outPath: isVideo ? cachedMp4 : cachedPng
                        };
                    }
                }
                ptr += 46 + nameLen + extraLen + commentLen;
            }

            if (!bestEntry) {
                mogrtPreviewMemo.set(mKey, null);
                return null;
            }

            const lh = bestEntry.localHeaderOffset;
            if (lh + 30 > buf.length || buf.readUInt32LE(lh) !== 0x04034b50) {
                mogrtPreviewMemo.set(mKey, null);
                return null;
            }
            const lhNameLen = buf.readUInt16LE(lh + 26);
            const lhExtraLen = buf.readUInt16LE(lh + 28);
            const dataStart = lh + 30 + lhNameLen + lhExtraLen;
            if (dataStart + bestEntry.compSize > buf.length) {
                mogrtPreviewMemo.set(mKey, null);
                return null;
            }
            const compData = buf.subarray(dataStart, dataStart + bestEntry.compSize);

            let rawData = null;
            if (bestEntry.method === 0) {
                rawData = compData;
            } else if (bestEntry.method === 8) {
                rawData = zlib.inflateRawSync(compData);
            }

            if (rawData && rawData.length > 0) {
                const tmpOut = bestEntry.outPath + ".tmp";
                try {
                    fs.writeFileSync(tmpOut, rawData);
                    fs.renameSync(tmpOut, bestEntry.outPath);
                } catch (writeErr) {
                    try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch (_e) {}
                    throw writeErr;
                }
                const res = { previewPath: bestEntry.outPath, previewType: bestEntry.previewType };
                mogrtPreviewMemo.set(mKey, res);
                return res;
            }
        } catch (e) {}

        mogrtPreviewMemo.set(mKey, null);
        return null;
    }

    function extractMogrtPreview(mogrtPath) {
        if (!hasNode || !fs || !zlib || !MOGRT_THUMBS_DIR || !mogrtPath) return null;
        const mKey = String(mogrtPath).toLowerCase();
        const cached = getCachedMogrtPreviewSync(mogrtPath);
        if (cached || mogrtPreviewMemo.has(mKey)) return cached;
        try {
            return extractMogrtPreviewFromBuffer(mogrtPath, fs.readFileSync(mogrtPath));
        } catch (e) {
            mogrtPreviewMemo.set(mKey, null);
            return null;
        }
    }

    const mogrtExtractQueue = [];
    const mogrtExtractPending = new Map();
    let activeMogrtExtracts = 0;

    function applyMogrtPreviewToCard(asset, card, extracted) {
        if (!asset || !extracted) return;
        asset.previewPath = extracted.previewPath;
        asset.previewType = extracted.previewType;
        if (!card || !card.isConnected) return;
        const previewBox = card.querySelector(".grid-view-item__preview");
        if (!previewBox) return;
        const url = toFileUrl(extracted.previewPath);
        if (extracted.previewType === "video") {
            card.dataset.videoPath = extracted.previewPath;
            card.dataset.videoSrc = url;
            const posterPath = panel.media.getWebVideoPosterCachePath(extracted.previewPath);
            const posterUrl = panel.media.hasWebVideoPosterCached(posterPath) ? toFileUrl(posterPath) : "";
            previewBox.innerHTML = `<img class="grid-view-item-preview__image grid-view-item-preview__poster" draggable="false" ${posterUrl ? `src="${escapeAttr(posterUrl)}"` : ""} decoding="async" alt="" />`;
            if (card.dataset.isVisible === "1") {
                if (!panel.focus.shouldAllowVideoAutoPlay() || !panel.media.mountCardVideo(card, card.classList.contains("grid-view-item_selected"))) {
                    panel.media.ensureWebVideoPosterAsync(extracted.previewPath, card);
                }
            }
        } else {
            previewBox.innerHTML = `<img class="grid-view-item-preview__image" draggable="false" src="${escapeAttr(url)}" decoding="async" alt="" />`;
        }
    }

    function processMogrtExtractQueue() {
        while (activeMogrtExtracts < 2 && mogrtExtractQueue.length > 0) {
            const job = mogrtExtractQueue.shift();
            const mKey = String(job.asset.path).toLowerCase();
            const waiting = mogrtExtractPending.get(mKey);
            if (!waiting) continue;
            const connected = waiting.filter((c) => c && c.isConnected);
            if (connected.length === 0) {
                mogrtExtractPending.delete(mKey);
                continue;
            }
            mogrtExtractPending.set(mKey, connected);
            activeMogrtExtracts++;
            fs.promises.readFile(job.asset.path).then((buf) => {
                const res = extractMogrtPreviewFromBuffer(job.asset.path, buf);
                const targets = mogrtExtractPending.get(mKey) || [];
                mogrtExtractPending.delete(mKey);
                if (res) {
                    for (const c of targets) applyMogrtPreviewToCard(job.asset, c, res);
                }
            }).catch(() => {
                mogrtPreviewMemo.set(mKey, null);
                mogrtExtractPending.delete(mKey);
            }).finally(() => {
                activeMogrtExtracts--;
                processMogrtExtractQueue();
            });
        }
    }

    function enqueueMogrtPreviewExtract(asset, card) {
        if (!hasNode || !fs || !zlib || !MOGRT_THUMBS_DIR || !asset || !asset.path) return;
        const mKey = String(asset.path).toLowerCase();
        const cached = getCachedMogrtPreviewSync(asset.path);
        if (cached) {
            applyMogrtPreviewToCard(asset, card, cached);
            return;
        }
        if (mogrtPreviewMemo.has(mKey)) return;
        if (mogrtExtractPending.has(mKey)) {
            const list = mogrtExtractPending.get(mKey);
            if (!list.includes(card)) list.push(card);
            return;
        }
        mogrtExtractPending.set(mKey, [card]);
        mogrtExtractQueue.push({ asset });
        processMogrtExtractQueue();
    }

    // Extract high-DPI 16:9 PNG thumbnail for user video files (HEVC, MP4, MOV, MKV, AVI, etc.) via SC_ThumbGen.exe
    const videoThumbMemo = new Map();
    const videoThumbQueue = [];
    const MAX_CONCURRENT_THUMB_GENS = 4;
    let activeThumbGens = 0;

    function getVideoThumbCachePath(asset) {
        if (!hasNode || !VIDEO_THUMBS_DIR || !asset || !asset.path) return null;
        const hash = cryptoNode
            ? cryptoNode.createHash("md5").update(asset.path.toLowerCase() + "|" + (asset.size || 0) + "|" + (asset.mtimeMs || 0)).digest("hex").slice(0, 16)
            : String(asset.path.length) + "_" + String(asset.mtimeMs || 0);
        return path.join(VIDEO_THUMBS_DIR, hash + ".png");
    }

    const failedVideoThumbs = new Set();
    const inFlightVideoThumbs = new Set();

    function processVideoThumbQueue() {
        while (activeThumbGens < MAX_CONCURRENT_THUMB_GENS && videoThumbQueue.length > 0) {
            const job = videoThumbQueue.shift();
            if (inFlightVideoThumbs.has(job.thumbPath)) continue;
            const waitingList = videoThumbMemo.get(job.thumbPath);
            if (!waitingList) continue;
            const connectedCards = waitingList.filter((c) => c && c.isConnected);
            if (connectedCards.length === 0) {
                videoThumbMemo.delete(job.thumbPath);
                continue;
            }
            videoThumbMemo.set(job.thumbPath, connectedCards);
            inFlightVideoThumbs.add(job.thumbPath);
            activeThumbGens++;
            try {
                if (!fs.existsSync(VIDEO_THUMBS_DIR)) {
                    fs.mkdirSync(VIDEO_THUMBS_DIR, { recursive: true });
                }
                childProcess.execFile(THUMB_GEN_EXE, [job.asset.path, job.thumbPath, "320", "180"], { windowsHide: true, timeout: 10000 }, (err) => {
                    activeThumbGens--;
                    inFlightVideoThumbs.delete(job.thumbPath);
                    const waitingCards = videoThumbMemo.get(job.thumbPath) || [];
                    videoThumbMemo.delete(job.thumbPath);
                    let validThumb = false;
                    if (!err && fs.existsSync(job.thumbPath)) {
                        try { validThumb = fs.statSync(job.thumbPath).size > 0; } catch (_) {}
                    }
                    if (validThumb) {
                        failedVideoThumbs.delete(job.thumbPath);
                        panel.media.getExistingWebPosterSet().add(path.basename(job.thumbPath));
                        job.asset.videoThumbPath = job.thumbPath;
                        const url = toFileUrl(job.thumbPath);
                        for (const c of waitingCards) {
                            if (c && c.isConnected) {
                                const img = c.querySelector("img.grid-view-item-preview__image");
                                if (img) img.src = url;
                            }
                        }
                    } else {
                        failedVideoThumbs.add(job.thumbPath);
                        try { if (fs.existsSync(job.thumbPath)) fs.unlinkSync(job.thumbPath); } catch (_) {}
                    }
                    processVideoThumbQueue();
                });
            } catch (e) {
                activeThumbGens--;
                inFlightVideoThumbs.delete(job.thumbPath);
                failedVideoThumbs.add(job.thumbPath);
                videoThumbMemo.delete(job.thumbPath);
            }
        }
    }

    function ensureVideoThumbnailAsync(asset, card) {
        if (!hasNode || !fs || !childProcess || !THUMB_GEN_EXE || !VIDEO_THUMBS_DIR || !fs.existsSync(THUMB_GEN_EXE)) return;
        const thumbPath = getVideoThumbCachePath(asset);
        if (!thumbPath || failedVideoThumbs.has(thumbPath)) return;

        if (panel.media.hasWebVideoPosterCached(thumbPath)) {
            asset.videoThumbPath = thumbPath;
            if (card && card.isConnected) {
                const img = card.querySelector("img.grid-view-item-preview__image");
                if (img) img.src = toFileUrl(thumbPath);
            }
            return;
        }

        if (videoThumbMemo.has(thumbPath)) {
            const list = videoThumbMemo.get(thumbPath);
            if (!list.includes(card)) list.push(card);
            return;
        }
        videoThumbMemo.set(thumbPath, [card]);
        if (!inFlightVideoThumbs.has(thumbPath)) {
            videoThumbQueue.push({ asset, thumbPath });
            processVideoThumbQueue();
        }
    }

    return {
        mogrtPreviewMemo, getMogrtCachePaths, getCachedMogrtPreviewSync, extractMogrtPreview,
        mogrtExtractQueue, mogrtExtractPending, applyMogrtPreviewToCard,
        enqueueMogrtPreviewExtract, videoThumbMemo, videoThumbQueue, getVideoThumbCachePath,
        failedVideoThumbs, ensureVideoThumbnailAsync
    };
};
