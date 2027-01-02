"use strict";
window.SCPanelFactories.cards = function createCards(panel) {
    const { ICONS, getNativePremiereIcon } = panel.icons;
    const { state } = panel.model;
    const { dom } = panel;
    const { toFileUrl, escapeHtml, escapeAttr } = panel.ui;
    const { ensureWaveformCacheLoaded, getWaveformCacheKey } = panel.waveformCache;
    const { cachedAudioBuffer, getLoadingWaveformSvg, getOrDecodeAudioBuffer } = panel.waveforms;
    const { startAudioPreview, stopAudioPreview } = panel.playback;
    const { getKnownAudioMarkerRatio, applyCardInOutToElement, enqueueCardXmpMarkerProbe } = panel.marks;
    const { getVideoThumbCachePath, ensureVideoThumbnailAsync } = panel.thumbnails;
    const {
        getWebglPreviewEngine, isWebglWebmPath, hasWebVideoPosterCached,
        getWebVideoPosterCachePath, applyPosterUrlToCards, ensureWebVideoPosterAsync,
        unmountCardVideo, mountCardVideo
    } = panel.media;
    const { shouldAllowVideoAutoPlay } = panel.focus;
    const { getAssetEffectiveColor, isTreeRowSelected, renderFolderTree } = panel.tree;
    const { applyFiltersAndRenderGrid, toggleFavorite } = panel.filter;
    const {
        markOutboundDragStart, handleTimelineProxyDragEnd, scheduleOutboundDragEnd,
        startGridDrag
    } = panel.drag;
    const { selectAssetCard } = panel.selection;
    const { placeAssetInHost } = panel.placement;
    const { showAssetContextMenu } = panel.menus;

    const timelineBlackPreviewCache = new Map();

    function isCanvasFrameBlack(ctx, w, h) {
        if (!ctx || w <= 0 || h <= 0) return false;
        const data = ctx.getImageData(0, 0, w, h).data;
        const total = w * h;
        const step = Math.max(1, Math.floor(total / 4096));
        let sampled = 0;
        let darkCount = 0;
        for (let idx = 0; idx < total; idx += step) {
            const p = idx * 4;
            const r = data[p];
            const g = data[p + 1];
            const b = data[p + 2];
            const a = data[p + 3];
            sampled++;
            if (a <= 10 || (r <= 10 && g <= 10 && b <= 10)) {
                darkCount++;
            }
        }
        return sampled > 0 && (darkCount / sampled) >= 0.998;
    }

    function getTimelineElementPlaceholderHtml(asset) {
        if (asset && asset.timelineMeta && Number(asset.timelineMeta.videoTracks) === 0 && Number(asset.timelineMeta.audioTracks) > 0) {
            return `<div class="card-waveform-svg-wrap" style="opacity:0.55;transform:scale(1.8);">${ICONS.prSound}</div>`;
        }
        return `<div class="timeline-element-placeholder" aria-hidden="true">${ICONS.prAdjustmentLayer}</div>`;
    }

    function createAssetCardElement(asset, variantControls) {
        const { setCardVariantsOpenState, closeAllVariantDropdowns, ensureOpenVariantsInView } = variantControls;
        const card = document.createElement("div");
        card.className = "grid-view-item";
        card.draggable = true;
        const isSelectedInGrid = (state.selectedGridNormPaths && state.selectedGridNormPaths.has(asset.normPath)) ||
            Boolean(state.selectedAsset && state.selectedAsset.normPath === asset.normPath);
        if (isSelectedInGrid) {
            card.classList.add("grid-view-item_selected");
        }
        card.dataset.path = asset.path;
        card.dataset.normPath = asset.normPath;
        card.dataset.type = asset.type;
        if (asset.isTimelineElement) {
            card.dataset.timelineElement = "1";
        }
        card.dataset.isVisible = "1";
        card._asset = asset;

        const isStarred = state.favorites.has(asset.normPath);
        const mediaTargetPath = asset.previewPath || asset.path;
        const fileUrl = toFileUrl(mediaTargetPath);
        const isUserVideoFile = asset.type === "video" && !asset.isAssetPackItem && !asset.previewPath;
        const isVideoPreview = !isUserVideoFile && (asset.type === "video" || asset.previewType === "video");
        const isImagePreview = asset.type === "image" || asset.previewType === "image" || isUserVideoFile;
        const hasVariants = Array.isArray(asset.variants) && asset.variants.length > 0;
        const previewCacheKey = (asset.isTimelineElement && asset.previewPath) ? (asset.previewPath + "|" + (asset.mtimeMs || 0)) : "";

        let previewHtml = "";
        let initialCardMarkerRatio = null;
        let usesTimelinePlaceholder = false;
        if (asset.type === "audio") {
            ensureWaveformCacheLoaded();
            const key = getWaveformCacheKey(asset);
            const cachedSvg = panel.waveformCache.getEntry(key) ? panel.waveformCache.getEntry(key).svg : getLoadingWaveformSvg();
            initialCardMarkerRatio = getKnownAudioMarkerRatio(asset);
            previewHtml = `<div class="card-waveform-svg-wrap">${cachedSvg}</div>`;
        } else if (isUserVideoFile) {
            const cachedThumb = asset.videoThumbPath || getVideoThumbCachePath(asset);
            const hasCachedThumb = hasWebVideoPosterCached(cachedThumb);
            const thumbUrl = hasCachedThumb ? toFileUrl(cachedThumb) : "";
            previewHtml = `<img class="grid-view-item-preview__image" draggable="false" ${thumbUrl ? `src="${escapeAttr(thumbUrl)}"` : ""} decoding="async" alt="" />`;
        } else if (isVideoPreview) {
            card.dataset.videoSrc = fileUrl;
            card.dataset.videoPath = mediaTargetPath;
            if (isWebglWebmPath(mediaTargetPath)) {
                card.dataset.webglPath = mediaTargetPath;
                previewHtml = "";
            } else {
                const posterPath = getWebVideoPosterCachePath(mediaTargetPath);
                const posterUrl = hasWebVideoPosterCached(posterPath) ? toFileUrl(posterPath) : "";
                previewHtml = `<img class="grid-view-item-preview__image grid-view-item-preview__poster" draggable="false" ${posterUrl ? `src="${escapeAttr(posterUrl)}"` : ""} decoding="async" alt="" />`;
            }
        } else if (isImagePreview) {
            if (asset.isTimelineElement && (!asset.previewPath || (previewCacheKey && timelineBlackPreviewCache.get(previewCacheKey) === true))) {
                previewHtml = getTimelineElementPlaceholderHtml(asset);
                usesTimelinePlaceholder = true;
            } else {
                previewHtml = `<img class="grid-view-item-preview__image" draggable="false" src="${escapeAttr(fileUrl)}" decoding="async" alt="" />`;
            }
        } else if (asset.isTimelineElement) {
            previewHtml = getTimelineElementPlaceholderHtml(asset);
            usesTimelinePlaceholder = true;
        } else {
            previewHtml = `<div class="card-waveform-svg-wrap" style="opacity:0.4;transform:scale(1.8);">${getNativePremiereIcon(asset.type, asset)}</div>`;
        }

        const isVariantsInitiallyOpen = hasVariants && state.variantsOpenNormPath === asset.normPath;
        if (isVariantsInitiallyOpen) {
            card.classList.add("variants-open");
        }

        let variationsPopoverHtml = "";
        if (hasVariants) {
            const activeIdx = typeof asset.activeVariantIndex === "number" ? asset.activeVariantIndex : 0;
            const rowsHtml = asset.variants.map((v, idx) => `
                <div class="grid-view-item__variation ${idx === activeIdx ? "grid-view-item__variation_selected" : ""}" data-variant-index="${idx}">
                    <span class="icon">${getNativePremiereIcon(v.type, v)}</span>
                    <span>${escapeHtml(v.variantShortName || v.name)}</span>
                </div>
            `).join("");
            variationsPopoverHtml = `
                <div class="grid-view-item__variations ${isVariantsInitiallyOpen ? "" : "hidden"}">
                    <div class="grid-view-item__variations-scroller">
                        ${rowsHtml}
                    </div>
                    <button type="button" class="grid-view-item__view-all-variations">View all at once</button>
                </div>
            `;
        }

        const audioLabelColor = asset.type === "audio" ? getAssetEffectiveColor(asset) : "none";
        card.innerHTML = `
            <div class="grid-view-item__preview${usesTimelinePlaceholder ? " has-placeholder" : ""}">
                ${previewHtml}
                ${asset.type === "audio" ? `<div class="card-waveform-marker${initialCardMarkerRatio === null ? " hidden" : ""}"${initialCardMarkerRatio !== null ? ` style="left:${(initialCardMarkerRatio * 100).toFixed(3)}%"` : ""}></div><div class="card-scrub-playhead"></div>` : ""}
            </div>
            <div class="grid-view-item__label">
                <span class="grid-view-item__label__icon"${(audioLabelColor && audioLabelColor !== "none") ? ` data-audio-label="${escapeAttr(audioLabelColor)}"` : ""}>${getNativePremiereIcon(asset.type, asset)}</span>
                <span class="grid-view-item__label__name">${escapeHtml(asset.name)}</span>
                ${hasVariants ? `<button type="button" class="grid-view-item__label__variants ${isVariantsInitiallyOpen ? "active" : ""}"><span class="icon">${ICONS.burgerAe}</span></button>` : ""}
                <button class="grid-view-item__label__favorite ${isStarred ? "active" : ""}">
                    <span class="icon">${ICONS.star}</span>
                </button>
            </div>
            ${variationsPopoverHtml}
        `;

        const previewBox = card.querySelector(".grid-view-item__preview");
        if (asset.isTimelineElement && previewCacheKey && !timelineBlackPreviewCache.has(previewCacheKey)) {
            const prevImg = previewBox ? previewBox.querySelector(".grid-view-item-preview__image") : null;
            if (prevImg) {
                const checkBlackPreview = () => {
                    try {
                        const c = document.createElement("canvas");
                        c.width = 32;
                        c.height = 18;
                        const cx = c.getContext("2d");
                        if (!cx) return;
                        cx.drawImage(prevImg, 0, 0, 32, 18);
                        const isBlk = isCanvasFrameBlack(cx, 32, 18);
                        timelineBlackPreviewCache.set(previewCacheKey, isBlk);
                        if (isBlk && previewBox) {
                            previewBox.classList.add("has-placeholder");
                            previewBox.innerHTML = getTimelineElementPlaceholderHtml(asset);
                        }
                    } catch (_eBlk) {}
                };
                if (prevImg.complete && prevImg.naturalWidth > 0) {
                    checkBlackPreview();
                } else {
                    prevImg.addEventListener("load", checkBlackPreview, { once: true });
                }
            }
        }
        if (asset.type === "audio") {
            applyCardInOutToElement(card, state.audioInOutMap && state.audioInOutMap[asset.normPath]);
            if (initialCardMarkerRatio === null) {
                enqueueCardXmpMarkerProbe(asset, card);
            }
        }
        if (isUserVideoFile) {
            ensureVideoThumbnailAsync(asset, card);
        }
        const favBtn = card.querySelector(".grid-view-item__label__favorite");
        const variantsBtn = card.querySelector(".grid-view-item__label__variants");
        const variationsWrap = card.querySelector(".grid-view-item__variations");

        favBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            toggleFavorite(asset.normPath);
        });

        if (hasVariants && variantsBtn && variationsWrap) {
            variantsBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                const isOpen = !variationsWrap.classList.contains("hidden");
                selectAssetCard(card, asset);
                if (isOpen) {
                    state.variantsOpenNormPath = null;
                    setCardVariantsOpenState(card, false);
                    closeAllVariantDropdowns(null);
                } else {
                    state.variantsOpenNormPath = asset.normPath;
                    setCardVariantsOpenState(card, true);
                    closeAllVariantDropdowns(card);
                }
            });

            variationsWrap.querySelectorAll("[data-variant-index]").forEach((vRow) => {
                vRow.addEventListener("click", (e) => {
                    e.stopPropagation();
                    const idx = Number(vRow.getAttribute("data-variant-index")) || 0;
                    const chosen = asset.variants[idx];
                    if (!chosen) return;
                    asset.activeVariantIndex = idx;
                    asset.path = chosen.path;
                    asset.previewPath = chosen.previewPath;
                    asset.previewType = chosen.previewType;
                    asset.assetPackNodeId = chosen.assetPackNodeId;
                    asset.assetPackItemId = chosen.assetPackItemId || "";
                    asset.assetPackItemType = chosen.assetPackItemType;
                    asset.containsAudio = Boolean(chosen.containsAudio);
                    variationsWrap.querySelectorAll(".grid-view-item__variation").forEach((el, i) => {
                        el.classList.toggle("grid-view-item__variation_selected", i === idx);
                    });
                    if (chosen.previewPath || chosen.path) {
                        const nextPath = chosen.previewPath || chosen.path;
                        const nextUrl = toFileUrl(nextPath);
                        card.dataset.videoPath = nextPath;
                        card.dataset.videoSrc = nextUrl;
                        if (isWebglWebmPath(nextPath) && !card.dataset.webglFallback) {
                            unmountCardVideo(card);
                            card.dataset.webglPath = nextPath;
                            const glEng = getWebglPreviewEngine();
                            if (glEng && glEng.registerSlot(card, nextPath)) {
                                card.dataset.webglRegistered = nextPath;
                            }
                        } else {
                            if (panel.media.webglPreviewEngine) panel.media.webglPreviewEngine.unregisterSlot(card);
                            delete card.dataset.webglPath;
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
                            const nextPoster = getWebVideoPosterCachePath(nextPath);
                            if (hasWebVideoPosterCached(nextPoster)) {
                                applyPosterUrlToCards([card], toFileUrl(nextPoster));
                            }
                            if (shouldAllowVideoAutoPlay()) {
                                mountCardVideo(card, true);
                            } else {
                                ensureWebVideoPosterAsync(nextPath, card);
                                unmountCardVideo(card);
                            }
                        }
                    }
                    state.variantsOpenNormPath = asset.normPath;
                    selectAssetCard(card, asset);
                });

                vRow.addEventListener("dblclick", (e) => {
                    e.stopPropagation();
                    const idx = Number(vRow.getAttribute("data-variant-index")) || 0;
                    const chosen = asset.variants[idx] || asset;
                    state.variantsOpenNormPath = null;
                    closeAllVariantDropdowns(null);
                    stopAudioPreview();
                    placeAssetInHost(chosen);
                });
            });

            const viewAllBtn = variationsWrap.querySelector(".grid-view-item__view-all-variations");
            if (viewAllBtn && asset.variantGroupNodeKey) {
                viewAllBtn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    state.variantsOpenNormPath = null;
                    closeAllVariantDropdowns(null);
                    const parts = asset.variantGroupNodeKey.split("::");
                    const catId = parts[0];
                    const fullVirtPath = parts.slice(1).join("::");
                    state.expandedIds.add(catId);
                    const subParts = fullVirtPath.split("\\");
                    let acc = subParts[0];
                    for (let i = 1; i < subParts.length; i++) {
                        state.expandedIds.add(catId + "::" + acc);
                        acc += "\\" + subParts[i];
                    }
                    state.selectedNodeId = asset.variantGroupNodeKey;
                    state.selectedNodeIds = new Set([asset.variantGroupNodeKey]);
                    state.selectionAnchorNodeId = asset.variantGroupNodeKey;
                    state.selectedTreeFileKey = null;
                    renderFolderTree();
                    applyFiltersAndRenderGrid();
                });
            }
        }

        if (isVideoPreview) {
            card.addEventListener("mouseenter", () => {
                if (card.dataset.webglPath && !card.dataset.webglFallback) return;
                if (card.dataset.isVisible === "1" && shouldAllowVideoAutoPlay() && !card.querySelector("video.grid-view-item-preview__video")) {
                    mountCardVideo(card, true);
                }
            });
        }

        card.addEventListener("click", (e) => {
            e.stopPropagation();
            if (state.selectedTreeFileKey) {
                state.selectedTreeFileKey = null;
                if (state.selectedNodeIds) {
                    for (const k of Array.from(state.selectedNodeIds)) {
                        if (k.includes("::file::")) state.selectedNodeIds.delete(k);
                    }
                    if (state.selectedNodeIds.size === 0 && state.selectedNodeId) {
                        state.selectedNodeIds.add(state.selectedNodeId);
                    }
                }
                if (dom.folderTree) {
                    dom.folderTree.querySelectorAll(".tree-view-row[data-node-key]").forEach((el) => {
                        const k = el.getAttribute("data-node-key");
                        const sel = isTreeRowSelected(k);
                        el.classList.toggle("tree-view-item_selected", sel);
                        const ov = el.querySelector(".item-color-overlay");
                        if (ov) ov.classList.toggle("item-color-overlay_selected", sel);
                    });
                }
            }
            const isMultiSelect = Boolean(e.ctrlKey || e.metaKey || e.shiftKey);
            if (hasVariants && !isMultiSelect) {
                state.variantsOpenNormPath = asset.normPath;
                setCardVariantsOpenState(card, true);
                closeAllVariantDropdowns(card);
                ensureOpenVariantsInView(card);
            } else {
                state.variantsOpenNormPath = null;
                closeAllVariantDropdowns(null);
            }
            selectAssetCard(card, asset, e);
            if (asset.type === "audio" && !isMultiSelect) {
                startAudioPreview(asset, card, state.audioInRatio !== null ? state.audioInRatio : 0);
            }
        });

        card.addEventListener("dblclick", (e) => {
            e.stopPropagation();
            state.variantsOpenNormPath = null;
            closeAllVariantDropdowns(null);
            stopAudioPreview();
            placeAssetInHost(asset);
        });

        // Native CEP Drag-and-Drop to Premiere Pro Timeline & Cross-Category/Folder Tree Drop
        card.addEventListener("dragstart", (e) => {
            markOutboundDragStart();
            if (!state.selectedGridNormPaths || !state.selectedGridNormPaths.has(asset.normPath)) {
                selectAssetCard(card, asset, null);
            }
            const dragAssets = (state.selectedGridNormPaths && state.selectedGridNormPaths.size > 1)
                ? state.filteredAssets.filter((a) => state.selectedGridNormPaths.has(a.normPath))
                : [asset];
            startGridDrag(e, dragAssets);
        });

        card.addEventListener("dragend", (e) => {
            handleTimelineProxyDragEnd(e);
            scheduleOutboundDragEnd();
        });

        if (asset.type === "audio") {
            // Only pre-decode audio buffer on mousedown when Pitch or Reverse is active
            card.addEventListener("mousedown", (e) => {
                if (e.button === 0 && (state.audioPitch !== 0 || state.audioReverse) && !cachedAudioBuffer(asset)) {
                    getOrDecodeAudioBuffer(asset).catch(() => {});
                }
            });
        }

        card.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            e.stopPropagation();
            showAssetContextMenu(e.clientX, e.clientY, asset);
        });

        return card;
    }

    return { isCanvasFrameBlack, createAssetCardElement };
};
