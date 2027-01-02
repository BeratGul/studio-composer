"use strict";
window.SCPanelFactories.media = function createMedia(panel) {
    const { hasNode, fs, path, cryptoNode, VIDEO_THUMBS_DIR } = panel.environment;
    const { dom } = panel;
    const { toFileUrl } = panel.ui;
    const { waveformQueue, waveformPending } = panel.waveforms;
    const { cardXmpProbeQueue, pendingCardXmpProbeKeys } = panel.marks;
    const { mogrtExtractQueue, mogrtExtractPending, videoThumbMemo, videoThumbQueue } = panel.thumbnails;

    let videoMountTimer = null;
    let webglPreviewEngine = null;
    let webglPreviewChecked = false;
    const videoPreviewAudio = new Audio();
    videoPreviewAudio.loop = true;

    function stopVideoPreviewAudio() {
        try {
            videoPreviewAudio.pause();
            if (videoPreviewAudio.getAttribute("src")) {
                videoPreviewAudio.removeAttribute("src");
                videoPreviewAudio.load();
            }
        } catch (e) {}
        if (webglPreviewEngine) webglPreviewEngine.setClock(null, null);
    }

    function getWebglPreviewEngine() {
        if (webglPreviewEngine) return webglPreviewEngine;
        if (webglPreviewChecked) return null;
        webglPreviewChecked = true;
        if (!window.SCPreviewPlayer || typeof window.SCPreviewPlayer.isSupported !== "function" || !window.SCPreviewPlayer.isSupported()) {
            return null;
        }
        if (!dom.gridViewContainer || !dom.gridScroller) return null;
        try {
            webglPreviewEngine = window.SCPreviewPlayer.createPreviewEngine({
                container: dom.gridViewContainer,
                scroller: dom.gridScroller,
                maxCacheEntries: 96,
                shouldPlay: () => panel.focus.shouldAllowVideoAutoPlay() && !(dom.viewBrowse && dom.viewBrowse.classList.contains("hidden")),
                onContextLost: () => {
                    webglPreviewEngine = null;
                },
                onFallback: (card) => {
                    if (!card || !card.isConnected) return;
                    card.dataset.webglFallback = "1";
                    delete card.dataset.webglRegistered;
                    const pBox = card.querySelector(".grid-view-item__preview");
                    if (pBox && !pBox.querySelector("img.grid-view-item-preview__poster")) {
                        const img = document.createElement("img");
                        img.className = "grid-view-item-preview__image grid-view-item-preview__poster";
                        img.draggable = false;
                        img.decoding = "async";
                        img.alt = "";
                        pBox.appendChild(img);
                    }
                    if (card.dataset.videoPath) ensureWebVideoPosterAsync(card.dataset.videoPath, card);
                    if (card.dataset.isVisible === "1" && panel.focus.shouldAllowVideoAutoPlay()) {
                        mountCardVideo(card, true);
                    }
                }
            });
            if (webglPreviewEngine) {
                webglPreviewEngine.setPaused(!panel.focus.shouldAllowVideoAutoPlay());
            }
        } catch (e) {
            webglPreviewEngine = null;
        }
        return webglPreviewEngine;
    }

    function isWebglWebmPath(mediaPath) {
        return Boolean(mediaPath && /\.webm$/i.test(mediaPath) && getWebglPreviewEngine());
    }

    const MAX_ACTIVE_CARD_VIDEOS = 28;
    const webPosterQueue = [];
    const webPosterMemo = new Map();
    let activeWebPosterGens = 0;
    const MAX_CONCURRENT_WEB_POSTERS = 2;
    let existingWebPosterSet = null;
    let sharedPosterCanvas = null;

    function getExistingWebPosterSet() {
        if (existingWebPosterSet !== null) return existingWebPosterSet;
        existingWebPosterSet = new Set();
        if (hasNode && VIDEO_THUMBS_DIR && fs.existsSync(VIDEO_THUMBS_DIR)) {
            try {
                for (const fname of fs.readdirSync(VIDEO_THUMBS_DIR)) {
                    existingWebPosterSet.add(fname);
                }
            } catch (e) {}
        }
        return existingWebPosterSet;
    }

    function hasWebVideoPosterCached(thumbPath) {
        if (!hasNode || !thumbPath) return false;
        return getExistingWebPosterSet().has(path.basename(thumbPath));
    }

    function savePosterFromVideoElement(vid, thumbPath) {
        if (!vid || !thumbPath || !hasNode || !VIDEO_THUMBS_DIR) return false;
        if (hasWebVideoPosterCached(thumbPath)) return true;
        try {
            const vw = vid.videoWidth || 0;
            const vh = vid.videoHeight || 0;
            if (vw < 2 || vh < 2) return false;
            const scale = Math.min(1, 320 / vw, 180 / vh);
            const cw = Math.max(1, Math.round(vw * scale));
            const ch = Math.max(1, Math.round(vh * scale));
            if (!sharedPosterCanvas) sharedPosterCanvas = document.createElement("canvas");
            sharedPosterCanvas.width = cw;
            sharedPosterCanvas.height = ch;
            const ctx = sharedPosterCanvas.getContext("2d");
            if (!ctx) return false;
            ctx.drawImage(vid, 0, 0, cw, ch);
            const dataUrl = sharedPosterCanvas.toDataURL("image/jpeg", 0.82);
            const b64 = dataUrl.split(",")[1];
            if (!b64) return false;
            if (!fs.existsSync(VIDEO_THUMBS_DIR)) {
                fs.mkdirSync(VIDEO_THUMBS_DIR, { recursive: true });
            }
            const tmpThumbPath = thumbPath + ".tmp";
            try {
                fs.writeFileSync(tmpThumbPath, Buffer.from(b64, "base64"));
                fs.renameSync(tmpThumbPath, thumbPath);
            } catch (writeErr) {
                try { if (fs.existsSync(tmpThumbPath)) fs.unlinkSync(tmpThumbPath); } catch (_e) {}
                throw writeErr;
            }
            getExistingWebPosterSet().add(path.basename(thumbPath));
            return true;
        } catch (e) {
            return false;
        }
    }

    function getWebVideoPosterCachePath(mediaPath) {
        if (!hasNode || !VIDEO_THUMBS_DIR || !mediaPath) return null;
        const hash = cryptoNode
            ? cryptoNode.createHash("md5").update(String(mediaPath).toLowerCase()).digest("hex").slice(0, 16)
            : String(mediaPath.length) + "_" + Math.abs(String(mediaPath).split("").reduce((a, c) => ((a << 5) - a + c.charCodeAt(0)) | 0, 0));
        return path.join(VIDEO_THUMBS_DIR, "vp_" + hash + ".jpg");
    }

    function applyPosterUrlToCards(cards, url) {
        if (!Array.isArray(cards) || !url) return;
        for (let i = 0; i < cards.length; i++) {
            const c = cards[i];
            if (c && c.isConnected) {
                const img = c.querySelector("img.grid-view-item-preview__poster");
                if (img && img.getAttribute("src") !== url) {
                    img.src = url;
                }
            }
        }
    }

    const failedWebPosters = new Set();

    function processWebPosterQueue() {
        while (activeWebPosterGens < MAX_CONCURRENT_WEB_POSTERS && webPosterQueue.length > 0) {
            const job = webPosterQueue.shift();
            const waitingList = webPosterMemo.get(job.thumbPath);
            if (!waitingList) continue;
            // Drop offscreen jobs immediately so fast scrolling never queues hundreds of hidden <video> decoders
            const connectedCards = waitingList.filter((c) => c && c.isConnected);
            if (connectedCards.length === 0) {
                webPosterMemo.delete(job.thumbPath);
                continue;
            }
            if (hasWebVideoPosterCached(job.thumbPath)) {
                webPosterMemo.delete(job.thumbPath);
                applyPosterUrlToCards(connectedCards, toFileUrl(job.thumbPath));
                continue;
            }
            webPosterMemo.set(job.thumbPath, connectedCards);
            activeWebPosterGens++;
            captureWebVideoPosterFrame(job.mediaPath, job.thumbPath).finally(() => {
                activeWebPosterGens--;
                const waiting = webPosterMemo.get(job.thumbPath) || [];
                webPosterMemo.delete(job.thumbPath);
                if (hasWebVideoPosterCached(job.thumbPath)) {
                    failedWebPosters.delete(job.thumbPath);
                    applyPosterUrlToCards(waiting, toFileUrl(job.thumbPath));
                } else {
                    // Negative-cache failed/unreadable clips so scroll ticks never infinite-loop them
                    failedWebPosters.add(job.thumbPath);
                }
                processWebPosterQueue();
            });
        }
    }

    function captureWebVideoPosterFrame(mediaPath, thumbPath) {
        return new Promise((resolve) => {
            const v = document.createElement("video");
            v.muted = true;
            v.playsInline = true;
            v.preload = "auto";
            let finished = false;
            const cleanup = () => {
                if (finished) return;
                finished = true;
                clearTimeout(timer);
                v.onloadedmetadata = null;
                v.onseeked = null;
                v.onloadeddata = null;
                v.onerror = null;
                try {
                    v.pause();
                    v.removeAttribute("src");
                    v.load();
                } catch (e) {}
                resolve();
            };
            const grabFrame = () => {
                if (finished) return;
                savePosterFromVideoElement(v, thumbPath);
                cleanup();
            };
            const timer = setTimeout(cleanup, 4000);
            v.onerror = cleanup;
            v.onloadedmetadata = () => {
                if (finished) return;
                const dur = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
                const targetTime = dur > 0.2 ? Math.min(1.0, Math.max(0.15, dur * 0.4)) : 0;
                if (targetTime > 0.01) {
                    v.onseeked = grabFrame;
                    try { v.currentTime = targetTime; } catch (e) { v.onloadeddata = grabFrame; }
                } else if (v.readyState >= 2) {
                    grabFrame();
                } else {
                    v.onloadeddata = grabFrame;
                }
            };
            v.src = toFileUrl(mediaPath);
        });
    }

    function ensureWebVideoPosterAsync(mediaPath, card) {
        if (!mediaPath || !card) return;
        const thumbPath = getWebVideoPosterCachePath(mediaPath);
        if (!thumbPath || failedWebPosters.has(thumbPath)) return;
        if (hasWebVideoPosterCached(thumbPath)) {
            applyPosterUrlToCards([card], toFileUrl(thumbPath));
            return;
        }
        if (webPosterMemo.has(thumbPath)) {
            const list = webPosterMemo.get(thumbPath);
            if (!list.includes(card)) list.push(card);
            return;
        }
        webPosterMemo.set(thumbPath, [card]);
        webPosterQueue.push({ mediaPath, thumbPath });
        processWebPosterQueue();
    }

    function clearPendingPreviewQueues() {
        webPosterQueue.length = 0;
        webPosterMemo.clear();
        for (let i = 0; i < waveformQueue.length; i++) {
            waveformPending.delete(waveformQueue[i].key);
        }
        waveformQueue.length = 0;
        videoThumbQueue.length = 0;
        videoThumbMemo.clear();
        mogrtExtractQueue.length = 0;
        mogrtExtractPending.clear();
        cardXmpProbeQueue.length = 0;
        pendingCardXmpProbeKeys.clear();
        if (videoMountTimer) {
            clearTimeout(videoMountTimer);
            videoMountTimer = null;
        }
    }

    function unmountCardVideo(card) {
        if (!card) return;
        const v = card.querySelector("video.grid-view-item-preview__video");
        if (!v) return;
        try {
            v.pause();
            v.removeAttribute("src");
            v.load();
            v.remove();
        } catch (e) {}
    }

    function disposeCardElement(card) {
        if (!card) return;
        if (webglPreviewEngine) {
            webglPreviewEngine.unregisterSlot(card);
        }
        delete card.dataset.webglRegistered;
        unmountCardVideo(card);
        const imgs = card.querySelectorAll("img");
        for (let i = 0; i < imgs.length; i++) {
            try { imgs[i].removeAttribute("src"); } catch (e) {}
        }
        card.remove();
    }

    function mountCardVideo(card, forceMount) {
        if (!card || !card.isConnected || !card.dataset.videoSrc) return null;
        if (dom.viewBrowse && dom.viewBrowse.classList.contains("hidden")) return null;
        if (!panel.focus.shouldAllowVideoAutoPlay()) return null;
        const previewBox = card.querySelector(".grid-view-item__preview");
        if (!previewBox) return null;
        let vid = previewBox.querySelector("video.grid-view-item-preview__video");
        if (vid) {
            if (vid.getAttribute("src") !== card.dataset.videoSrc) {
                vid.classList.remove("is-ready");
                vid.src = card.dataset.videoSrc;
            }
            if (vid.paused) vid.play().catch(() => {});
            return vid;
        }
        if (!forceMount && dom.assetGrid.querySelectorAll("video.grid-view-item-preview__video").length >= MAX_ACTIVE_CARD_VIDEOS) {
            return null;
        }
        vid = document.createElement("video");
        vid.className = "grid-view-item-preview__video";
        vid.draggable = false;
        vid.loop = true;
        vid.muted = true;
        vid.playsInline = true;
        vid.preload = "auto";
        const mediaPathForPoster = card.dataset.videoPath || "";
        const posterThumbPath = mediaPathForPoster ? getWebVideoPosterCachePath(mediaPathForPoster) : null;
        let posterCaptured = false;
        const markReady = () => {
            vid.classList.add("is-ready");
            // Reuse this already-decoded visible video frame for the JPEG poster cache instead of spawning a duplicate hidden <video>
            if (!posterCaptured && posterThumbPath && !hasWebVideoPosterCached(posterThumbPath)) {
                posterCaptured = true;
                if (savePosterFromVideoElement(vid, posterThumbPath)) {
                    applyPosterUrlToCards([card], toFileUrl(posterThumbPath));
                }
            }
        };
        vid.addEventListener("playing", markReady, { once: true });
        vid.addEventListener("loadeddata", markReady, { once: true });
        vid.src = card.dataset.videoSrc;
        previewBox.appendChild(vid);
        vid.play().catch(() => {});
        return vid;
    }

    function syncVisibleCardVideos() {
        videoMountTimer = null;
        if (!dom.assetGrid) return;
        const allowPlay = panel.focus.shouldAllowVideoAutoPlay() && !(dom.viewBrowse && dom.viewBrowse.classList.contains("hidden"));
        if (webglPreviewEngine) {
            webglPreviewEngine.setPaused(!allowPlay);
        }
        const visibleVideoCards = [];
        let selectedVisibleCard = null;
        for (const card of panel.grid.mountedGridCards.values()) {
            if (!card || !card.isConnected) continue;
            if (card.dataset.webglPath && !card.dataset.webglFallback) continue;
            if (card.dataset.isVisible !== "1") {
                unmountCardVideo(card);
                continue;
            }
            if (!card.dataset.videoSrc) continue;
            if (!allowPlay) {
                unmountCardVideo(card);
                if (card.dataset.videoPath) ensureWebVideoPosterAsync(card.dataset.videoPath, card);
                continue;
            }
            if (card.classList.contains("grid-view-item_selected")) {
                selectedVisibleCard = card;
            } else {
                visibleVideoCards.push(card);
            }
        }
        if (!allowPlay) return;
        if (selectedVisibleCard) {
            mountCardVideo(selectedVisibleCard, true);
        }
        for (let i = 0; i < visibleVideoCards.length; i++) {
            mountCardVideo(visibleVideoCards[i], false);
        }
    }

    function scheduleVisibleVideoMount(delayMs) {
        if (videoMountTimer) {
            clearTimeout(videoMountTimer);
            videoMountTimer = null;
        }
        if (delayMs <= 0) {
            syncVisibleCardVideos();
            return;
        }
        videoMountTimer = setTimeout(syncVisibleCardVideos, delayMs);
    }

    function releaseCardResources(containerEl) {
        clearPendingPreviewQueues();
        stopVideoPreviewAudio();
        for (const card of panel.grid.mountedGridCards.values()) {
            disposeCardElement(card);
        }
        panel.grid.mountedGridCards.clear();
        if (webglPreviewEngine) {
            webglPreviewEngine.clearAllSlots();
        }
        if (!containerEl) return;
        const leftoverVideos = containerEl.querySelectorAll("video");
        for (let i = 0; i < leftoverVideos.length; i++) {
            const v = leftoverVideos[i];
            try {
                v.pause();
                v.removeAttribute("src");
                v.load();
                v.remove();
            } catch (e) {}
        }
    }

    function stopVisualPreviews() {
        stopVideoPreviewAudio();
        if (videoMountTimer) {
            clearTimeout(videoMountTimer);
            videoMountTimer = null;
        }
        if (webglPreviewEngine) {
            webglPreviewEngine.setPaused(true);
        }
        for (const card of panel.grid.mountedGridCards.values()) {
            unmountCardVideo(card);
        }
    }

    return {
        videoPreviewAudio, stopVideoPreviewAudio, getWebglPreviewEngine, isWebglWebmPath,
        getExistingWebPosterSet, hasWebVideoPosterCached, getWebVideoPosterCachePath,
        applyPosterUrlToCards, failedWebPosters, ensureWebVideoPosterAsync, unmountCardVideo,
        disposeCardElement, mountCardVideo, scheduleVisibleVideoMount, releaseCardResources,
        stopVisualPreviews,
        get webglPreviewEngine() { return webglPreviewEngine; },
        get existingWebPosterSet() { return existingWebPosterSet; },
        clearPosterIndex() {
            existingWebPosterSet = null;
            failedWebPosters.clear();
        },
        disposeVideoEngine() {
            if (webglPreviewEngine) webglPreviewEngine.destroy();
            webglPreviewEngine = null;
        }
    };
};
