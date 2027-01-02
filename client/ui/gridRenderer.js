"use strict";
window.SCPanelFactories.grid = function createGrid(panel) {
    const { state } = panel.model;
    const { dom } = panel;
    const { enqueueWaveformDecode } = panel.waveforms;
    const { getCachedMogrtPreviewSync, applyMogrtPreviewToCard, enqueueMogrtPreviewExtract } = panel.thumbnails;
    const {
        getWebglPreviewEngine, ensureWebVideoPosterAsync, unmountCardVideo, disposeCardElement,
        scheduleVisibleVideoMount, releaseCardResources
    } = panel.media;
    const { shouldAllowVideoAutoPlay } = panel.focus;

    // Track last applied grid dimensions to prevent scrollbar ResizeObserver oscillation (jitter)
    let lastAppliedColsKey = "";
    let lastAppliedRowHeight = 0;
    let lastAppliedGridWidth = 0;
    let lastAppliedGridHeight = 0;
    let lastAppliedColsCount = 3;
    let lastAppliedColWidths = [];
    let lastAppliedColLefts = [];
    const mountedGridCards = new Map();

    // ================= RIGHT PANE ASSET GRID RENDERING (TRUE VIRTUAL WINDOW) =================
    function computeVirtualGridWindow(scrollTop, viewHeight, totalItems, cols, rowHeight, overscan) {
        const safeTotal = Math.max(0, Number(totalItems) || 0);
        const safeCols = Math.max(1, Number(cols) || 1);
        const safeRowH = Math.max(1, Number(rowHeight) || 134);
        const safeOverscan = Math.max(0, Number(overscan) || 0);
        if (safeTotal === 0) {
            return { totalRows: 0, visStartRow: 0, visEndRow: -1, startRow: 0, endRow: -1, startIdx: 0, endIdx: -1 };
        }
        const totalRows = Math.ceil(safeTotal / safeCols);
        const top = Math.max(0, Number(scrollTop) || 0);
        const vh = Math.max(1, Number(viewHeight) || safeRowH);
        const visStartRow = Math.max(0, Math.min(totalRows - 1, Math.floor(top / safeRowH)));
        const visEndRow = Math.max(visStartRow, Math.min(totalRows - 1, Math.floor((top + vh) / safeRowH)));
        const startRow = Math.max(0, visStartRow - safeOverscan);
        const endRow = Math.min(totalRows - 1, visEndRow + safeOverscan);
        const startIdx = startRow * safeCols;
        const endIdx = Math.min(safeTotal - 1, (endRow + 1) * safeCols - 1);
        return { totalRows, visStartRow, visEndRow, startRow, endRow, startIdx, endIdx };
    }
    if (typeof window !== "undefined") window.scComputeVirtualGridWindow = computeVirtualGridWindow;

    function syncScrollbarState() {
        if (dom.gridViewContainer && dom.gridScroller) {
            const hasGridVScroll = (dom.gridScroller.offsetWidth - dom.gridScroller.clientWidth) > 2;
            dom.gridViewContainer.classList.toggle("has-vscroll", hasGridVScroll);
        }
        if (dom.folderTree) {
            const treePanel = dom.folderTree.closest(".content-browser__tree-panel");
            if (treePanel) {
                const hasTreeVScroll = (dom.folderTree.scrollHeight - dom.folderTree.clientHeight) > 1;
                treePanel.classList.toggle("has-vscroll", hasTreeVScroll);
            }
        }
    }

    function computeOpenVariantsExtraHeight(itemIndex, totalItems, cols, rowH, popHeight) {
        if (itemIndex < 0 || totalItems <= 0 || popHeight <= 0) return 0;
        const safeCols = Math.max(1, Number(cols) || 1);
        const safeRowH = Math.max(1, Number(rowH) || 134);
        const totalRows = Math.ceil(totalItems / safeCols);
        const baseGridHeight = Math.max(0, totalRows * safeRowH - 2);
        const row = Math.floor(itemIndex / safeCols);
        const cardBottom = row * safeRowH + Math.max(20, safeRowH - 2);
        return Math.max(0, (cardBottom + popHeight) - baseGridHeight);
    }
    if (typeof window !== "undefined") window.scComputeOpenVariantsExtraHeight = computeOpenVariantsExtraHeight;

    // Each consecutive folder run keeps its original asset indices, including pinned favorites.
    const headerStep = 32; // 30px header plus the same 2px gap as the cards.
    const folded = new Set();
    const mountedHeaders = new Map();
    let layout = null;

    function getLayout(cols, rowH) {
        const items = state.filteredAssets;
        if (layout && layout.items === items && layout.cols === cols && layout.rowH === rowH &&
            layout.enabled === state.showFolderHeaders) return layout;

        const groups = [];
        const keys = new Map();
        let height = 0;
        const selected = state.selectedFolderIds?.size ? state.selectedFolderIds : state.selectedNodeIds;
        const roots = new Set(Array.from(selected?.size ? selected : [state.selectedNodeId],
            id => id?.split("::file::")[0]).filter(Boolean));

        // Walk the actual tree so virtual folders and Asset Pack paths behave alike.
        // Files directly in the selection remain visible without a synthetic header.
        function childKey(item) {
            const origin = item.parentNodeKey || item.categoryId;
            if (keys.has(origin)) return keys.get(origin);
            let key = origin;
            const visited = new Set();
            while (key && !roots.has(key) && !visited.has(key)) {
                visited.add(key);
                const node = state.folderTreeMap.get(key);
                if (!node) break;
                if (roots.has(node.parentNodeKey)) {
                    keys.set(origin, key);
                    return key;
                }
                key = node.parentNodeKey;
            }
            keys.set(origin, null);
            return null;
        }

        if (state.showFolderHeaders && roots.size) {
            for (let start = 0; start < items.length;) {
                const key = childKey(items[start]);
                let end = start + 1;
                while (end < items.length && childKey(items[end]) === key) end++;
                const name = key && (state.customNodeNames[key] || state.folderTreeMap.get(key).name);
                const closed = Boolean(key && folded.has(key));
                const cardTop = height + (key ? headerStep : 0);
                groups.push({ key, name, start, end, top: height, cardTop, closed });
                height = cardTop + (closed ? 0 : Math.ceil((end - start) / cols) * rowH);
                start = end;
            }
            if (groups.length === 1 && !groups[0].key) groups.length = 0;
        }
        if (!groups.length) height = Math.ceil(items.length / cols) * rowH;
        layout = { items, cols, rowH, groups, keys, height, enabled: state.showFolderHeaders };
        return layout;
    }

    function assetPosition(idx, cols, rowH, reveal = false) {
        const group = getLayout(cols, rowH).groups.find(g => idx >= g.start && idx < g.end);
        if (reveal && group?.closed) {
            folded.delete(group.key);
            layout = null;
            syncVirtualGridTotalHeight();
            updateVirtualGridWindow(true, false);
            return assetPosition(idx, cols, rowH);
        }
        const offset = idx - (group?.start || 0);
        return (group ? group.cardTop : 0) + Math.floor(offset / cols) * rowH;
    }

    function revealAssetTop(idx) {
        return assetPosition(idx, lastAppliedColsCount, lastAppliedRowHeight || 134, true);
    }

    function isAssetFolded(asset) {
        return Boolean(layout?.groups.length && folded.has(layout.keys.get(asset.parentNodeKey || asset.categoryId)));
    }

    function createFolderHeader(group) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "grid-folder-header";
        button.style.top = group.top + "px";
        button.style.height = (headerStep - 2) + "px";
        button.setAttribute("aria-expanded", String(!group.closed));
        const overlay = document.createElement("span");
        overlay.className = "item-color-overlay";
        overlay.dataset.color = panel.tree.getFolderEffectiveColor(group.key);
        const folder = document.createElement("span");
        folder.className = "icon grid-folder-header__folder";
        folder.innerHTML = panel.icons.ICONS.folder;
        const arrow = document.createElement("span");
        arrow.className = "icon";
        arrow.innerHTML = group.closed ? panel.icons.ICONS.chevronRight : panel.icons.ICONS.chevronDown;
        const label = document.createElement("span");
        label.className = "grid-folder-header__name";
        label.textContent = group.name;
        button.title = group.name;
        button.append(overlay, arrow, folder);
        const count = document.createElement("span");
        count.className = "grid-folder-header__count";
        count.textContent = String(group.end - group.start);
        button.append(label, count);
        button.addEventListener("click", event => {
            event.stopPropagation();
            const hidesSelection = !group.closed && state.selectedGridNormPaths.size > 0 &&
                state.filteredAssets.some(item => layout.keys.get(item.parentNodeKey || item.categoryId) === group.key &&
                    state.selectedGridNormPaths.has(item.normPath));
            if (hidesSelection) panel.selection.deselectAssetCard();
            else closeAllVariantDropdowns();
            if (group.closed) folded.delete(group.key);
            else folded.add(group.key);
            layout = null;
            syncVirtualGridTotalHeight();
            updateVirtualGridWindow(true, false);
            mountedHeaders.get(group.start)?.focus({ preventScroll: true });
        });
        return button;
    }

    function visibleSlots(cols, rowH) {
        const top = dom.gridScroller.scrollTop;
        const height = dom.gridScroller.clientHeight || dom.gridViewContainer?.clientHeight || 600;
        const slots = new Map();
        const { groups, items } = getLayout(cols, rowH);
        function addRows(start, end, y) {
            const win = computeVirtualGridWindow(top - y, height + Math.min(0, top - y), end - start, cols, rowH, 3);
            for (let i = win.startIdx; i <= win.endIdx; i++) {
                const cardTop = y + Math.floor(i / cols) * rowH;
                slots.set(start + i, { top: cardTop, col: i % cols, visible: cardTop < top + height && cardTop + rowH > top });
            }
        }
        const headers = new Map();
        if (!groups.length) addRows(0, items.length, 0);
        else {
            const low = top - rowH * 3;
            const high = top + height + rowH * 3;
            // Locate the run intersecting the overscan range without visiting preceding folders.
            let lo = 0, hi = groups.length;
            while (lo + 1 < hi) {
                const mid = (lo + hi) >>> 1;
                if (groups[mid].top <= low) lo = mid;
                else hi = mid;
            }
            for (let i = lo; i < groups.length && groups[i].top < high; i++) {
                const group = groups[i];
                if (group.key && group.cardTop > low) headers.set(group.start, group);
                if (!group.closed && group.cardTop < high) addRows(group.start, group.end, group.cardTop);
            }
        }
        for (const [start, button] of mountedHeaders) {
            if (button._group !== headers.get(start)) {
                button.remove();
                mountedHeaders.delete(start);
            }
        }
        for (const [start, group] of headers) {
            if (mountedHeaders.has(start)) continue;
            const button = createFolderHeader(group);
            button._group = group;
            mountedHeaders.set(start, button);
            dom.assetGrid.appendChild(button);
        }
        return slots;
    }

    function getOpenVariantsExtraHeight(cols, rowH) {
        if (!state.variantsOpenNormPath || !dom.assetGrid) return 0;
        const idx = state.filteredAssets.findIndex((a) => a && a.normPath === state.variantsOpenNormPath);
        if (idx < 0) return 0;
        let popH = 0;
        const openPop = dom.assetGrid.querySelector(".grid-view-item.variants-open .grid-view-item__variations:not(.hidden)");
        if (openPop && openPop.offsetHeight > 0) {
            popH = openPop.offsetHeight + 8;
            state.variantsOpenPopoverHeight = popH;
        } else if (state.variantsOpenPopoverHeight > 0) {
            popH = state.variantsOpenPopoverHeight;
        } else {
            const openAsset = state.filteredAssets[idx];
            const vCount = openAsset && Array.isArray(openAsset.variants) ? openAsset.variants.length : 2;
            popH = Math.min(vCount, 4) * 26 + 38;
        }
        const current = getLayout(cols, rowH);
        if (current.groups.length) return Math.max(0, assetPosition(idx, cols, rowH) + rowH + popH - current.height);
        return computeOpenVariantsExtraHeight(idx, state.filteredAssets.length, cols, rowH, popH);
    }

    function syncVirtualGridTotalHeight() {
        if (!dom.assetGrid) return;
        const total = state.filteredAssets.length;
        if (total === 0) {
            dom.assetGrid.style.height = "0px";
            syncScrollbarState();
            return;
        }
        const cols = Math.max(1, lastAppliedColsCount || 3);
        const rowH = lastAppliedRowHeight || 134;
        const gridHeight = getLayout(cols, rowH).height;
        const extraH = getOpenVariantsExtraHeight(cols, rowH);
        dom.assetGrid.style.height = Math.max(0, gridHeight - 2 + extraH) + "px";
        syncScrollbarState();
    }

    function setCardVariantsOpenState(card, open) {
        if (!card) return;
        const pop = card.querySelector(".grid-view-item__variations");
        const btn = card.querySelector(".grid-view-item__label__variants");
        card.classList.toggle("variants-open", Boolean(open));
        if (pop) pop.classList.toggle("hidden", !open);
        if (btn) btn.classList.toggle("active", Boolean(open));
        if (panel.media.webglPreviewEngine) panel.media.webglPreviewEngine.requestRedraw();
    }

    function ensureOpenVariantsInView(card) {
        if (!card || !dom.gridScroller) return;
        const pop = card.querySelector(".grid-view-item__variations:not(.hidden)");
        if (!pop) return;
        const popRect = pop.getBoundingClientRect();
        const scRect = dom.gridScroller.getBoundingClientRect();
        if (popRect.bottom > scRect.bottom) {
            dom.gridScroller.scrollTop += Math.ceil(popRect.bottom - scRect.bottom + 6);
        }
    }

    function closeAllVariantDropdowns(exceptCard) {
        const keepNorm = exceptCard ? exceptCard.dataset.normPath : null;
        if (!keepNorm || state.variantsOpenNormPath !== keepNorm) {
            state.variantsOpenNormPath = keepNorm && exceptCard && exceptCard.classList.contains("variants-open") ? keepNorm : null;
        }
        if (!state.variantsOpenNormPath) {
            state.variantsOpenPopoverHeight = 0;
        }
        for (const c of mountedGridCards.values()) {
            if (c !== exceptCard && c.classList.contains("variants-open")) {
                setCardVariantsOpenState(c, false);
            }
        }
        syncVirtualGridTotalHeight();
    }

    // Cards receive only the operations they need to coordinate variant popovers.
    const variantControls = { setCardVariantsOpenState, closeAllVariantDropdowns, ensureOpenVariantsInView };

    function positionVirtualCard(card, slot, rowH) {
        const col = slot.col;
        const colW = (lastAppliedColWidths && lastAppliedColWidths[col]) ? lastAppliedColWidths[col] : 160;
        const colLeft = (lastAppliedColLefts && lastAppliedColLefts[col] !== undefined) ? lastAppliedColLefts[col] : (col * colW);
        card.style.top = slot.top + "px";
        card.style.left = colLeft + "px";
        card.style.width = Math.max(20, colW - 2) + "px";
        card.style.height = Math.max(20, rowH - 2) + "px";
    }

    function updateVirtualGridWindow(forceRelayout, isScrolling) {
        if (!dom.assetGrid || !dom.gridScroller) return;
        const total = state.filteredAssets.length;
        if (total === 0) return;

        const cols = Math.max(1, lastAppliedColsCount || 3);
        const rowH = lastAppliedRowHeight || 134;
        const slots = visibleSlots(cols, rowH);

        // Unmount every card outside the visible + 3-row overscan window to cap DOM nodes while pre-loading ahead of scroll
        for (const [idx, card] of mountedGridCards.entries()) {
            if (!slots.has(idx)) {
                disposeCardElement(card);
                mountedGridCards.delete(idx);
            }
        }

        const frag = document.createDocumentFragment();
        const newlyMounted = [];
        const allowPlay = shouldAllowVideoAutoPlay() && !(dom.viewBrowse && dom.viewBrowse.classList.contains("hidden"));
        const glEngine = getWebglPreviewEngine();
        if (glEngine) {
            glEngine.setPaused(!allowPlay);
        }

        for (const [idx, slot] of slots) {
            const inViewport = slot.visible;
            const existing = mountedGridCards.get(idx);
            if (existing) {
                existing.dataset.isVisible = inViewport ? "1" : "0";
                if (existing.dataset.webglPath && !existing.dataset.webglFallback && glEngine) {
                    if (existing.dataset.webglRegistered !== existing.dataset.webglPath) {
                        if (glEngine.registerSlot(existing, existing.dataset.webglPath)) {
                            existing.dataset.webglRegistered = existing.dataset.webglPath;
                        }
                    }
                } else if (!inViewport) {
                    unmountCardVideo(existing);
                } else if (existing.dataset.videoPath && !allowPlay) {
                    ensureWebVideoPosterAsync(existing.dataset.videoPath, existing);
                }
                if (forceRelayout) {
                    positionVirtualCard(existing, slot, rowH);
                }
                continue;
            }

            const asset = state.filteredAssets[idx];
            if (!asset) continue;
            const card = panel.cards.createAssetCardElement(asset, variantControls);
            card.dataset.isVisible = inViewport ? "1" : "0";
            positionVirtualCard(card, slot, rowH);
            mountedGridCards.set(idx, card);
            frag.appendChild(card);
            newlyMounted.push({ card, asset, inViewport });
        }

        if (newlyMounted.length > 0) {
            dom.assetGrid.appendChild(frag);
            for (let i = 0; i < newlyMounted.length; i++) {
                const { card, asset, inViewport } = newlyMounted[i];
                if (card.dataset.webglPath && !card.dataset.webglFallback && glEngine) {
                    if (glEngine.registerSlot(card, card.dataset.webglPath)) {
                        card.dataset.webglRegistered = card.dataset.webglPath;
                    }
                } else if (asset.type === "audio") {
                    enqueueWaveformDecode(asset, card);
                } else if (asset.type === "mogrt" && !asset.previewPath && !asset.isAssetPackItem) {
                    const cachedMogrt = getCachedMogrtPreviewSync(asset.path);
                    if (cachedMogrt) {
                        applyMogrtPreviewToCard(asset, card, cachedMogrt);
                    } else {
                        enqueueMogrtPreviewExtract(asset, card);
                    }
                } else if (inViewport && card.dataset.videoPath && !allowPlay) {
                    ensureWebVideoPosterAsync(card.dataset.videoPath, card);
                }
            }
        }
        state.renderedCount = mountedGridCards.size;

        if (glEngine) {
            if (isScrolling) {
                glEngine.notifyScroll();
            } else {
                glEngine.drawNow();
                glEngine.requestRedraw();
            }
        }

        // Mount fallback <video> elements promptly after scroll ticks
        scheduleVisibleVideoMount(isScrolling ? 40 : 16);
    }

    function scheduleVirtualGridScrollUpdate() {
        // Update virtual rows and redraw WebGL synchronously inside the scroll event to prevent after-image drift
        updateVirtualGridWindow(false, true);
    }

    function ensureVisibleGridBatches() {
        updateVirtualGridWindow(false, false);
    }

    function renderAssetGrid(resetScroll, preserveScroll = false) {
        if (resetScroll) {
            const prevScrollTop = (preserveScroll && dom.gridScroller) ? dom.gridScroller.scrollTop : 0;
            state.variantsOpenNormPath = null;
            state.variantsOpenPopoverHeight = 0;
            releaseCardResources(dom.assetGrid);
            dom.assetGrid.innerHTML = "";
            mountedHeaders.clear();
            layout = null;
            state.renderedCount = 0;
            syncVirtualGridTotalHeight();
            if (dom.gridScroller) {
                if (preserveScroll) {
                    const maxScroll = Math.max(0, dom.gridScroller.scrollHeight - dom.gridScroller.clientHeight);
                    dom.gridScroller.scrollTop = Math.max(0, Math.min(prevScrollTop, maxScroll));
                } else {
                    dom.gridScroller.scrollTop = 0;
                }
            }
        } else {
            syncVirtualGridTotalHeight();
        }

        if (state.filteredAssets.length === 0) {
            if (dom.gridEmptyMessage) {
                const q = state.searchQuery.trim();
                if (q.length > 0) {
                    dom.gridEmptyMessage.textContent = `No results found for "${q}".`;
                } else if (state.filterFavoritesOnly) {
                    dom.gridEmptyMessage.textContent = "No favorite items found.";
                } else {
                    dom.gridEmptyMessage.textContent = "Select an item on the left or type above to search.";
                }
                dom.gridEmptyMessage.classList.remove("hidden");
            }
            return;
        }

        if (dom.gridEmptyMessage) {
            dom.gridEmptyMessage.classList.add("hidden");
        }

        updateVirtualGridWindow(false, false);
    }

    /*
     * Staggered zoom logic:
     * - 6 discrete scale steps (5 staggered intervals): minValue=0.35, maxValue=1.0, step=0.13 (0.35, 0.48, 0.61, 0.74, 0.87, 1.0)
     * - Column count = Math.max(1, Math.round((containerWidth - 1 - 16) / (320 * scale)))
     * - Row height = Math.round(0.5625 * (minColW - 20)) + 44
     */
    function applyZoomScale(scaleVal) {
        const steps = [0.35, 0.48, 0.61, 0.74, 0.87, 1];
        const raw = Number(scaleVal) || 0.48;
        let s = 0.48;
        let minDiff = Infinity;
        for (const st of steps) {
            const d = Math.abs(raw - st);
            if (d < minDiff) {
                minDiff = d;
                s = st;
            }
        }
        state.gridScale = s;
        if (dom.gridZoomSlider && Number(dom.gridZoomSlider.value) !== s) {
            dom.gridZoomSlider.value = String(s);
        }

        const containerWidth = (dom.gridViewContainer && dom.gridViewContainer.clientWidth) || 480;
        const availW = Math.max(70, containerWidth - 14);
        const targetColW = 320 * s;

        const cols = Math.max(1, Math.round(availW / targetColW));
        const colWidths = [];
        const colWidthNums = [];
        const colLeftNums = [];
        let acc = 0;
        let leftPx = 0;
        const step = availW / cols;
        let minColW = Infinity;
        for (let i = 0; i < cols; i++) {
            const w = Math.round(acc + step) - Math.round(acc);
            acc += step;
            if (w < minColW) minColW = w;
            colWidths.push(w + "px");
            colWidthNums.push(w);
            colLeftNums.push(leftPx);
            leftPx += w;
        }
        const colsTemplate = colWidths.join(" ");
        const rowHeight = Math.max(58, Math.round(0.5625 * (minColW - 20)) + 44);
        const containerHeight = (dom.gridScroller && dom.gridScroller.clientHeight)
            || (dom.gridViewContainer && dom.gridViewContainer.clientHeight) || 0;
        lastAppliedColsCount = cols;
        lastAppliedColWidths = colWidthNums;
        lastAppliedColLefts = colLeftNums;
        lastAppliedGridWidth = containerWidth;
        const heightChanged = containerHeight !== lastAppliedGridHeight;
        lastAppliedGridHeight = containerHeight;

        if (colsTemplate !== lastAppliedColsKey || rowHeight !== lastAppliedRowHeight) {
            lastAppliedColsKey = colsTemplate;
            lastAppliedRowHeight = rowHeight;
            dom.assetGrid.style.setProperty("--grid-template-cols", colsTemplate);
            dom.assetGrid.style.setProperty("--card-height", rowHeight + "px");
            syncVirtualGridTotalHeight();
            updateVirtualGridWindow(true, false);
        } else if (heightChanged) {
            updateVirtualGridWindow(false, false);
        }
    }

    return {
        mountedGridCards, syncScrollbarState, updateVirtualGridWindow, revealAssetTop, isAssetFolded,
        setCardVariantsOpenState, closeAllVariantDropdowns,
        scheduleVirtualGridScrollUpdate, ensureVisibleGridBatches, renderAssetGrid, applyZoomScale,
        computeVirtualGridWindow, computeOpenVariantsExtraHeight,
        get lastAppliedColsKey() { return lastAppliedColsKey; },
        get lastAppliedRowHeight() { return lastAppliedRowHeight; },
        get lastAppliedGridWidth() { return lastAppliedGridWidth; },
        get lastAppliedGridHeight() { return lastAppliedGridHeight; },
        get lastAppliedColsCount() { return lastAppliedColsCount; }
    };
};
