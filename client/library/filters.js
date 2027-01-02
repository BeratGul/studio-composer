"use strict";
window.SCPanelFactories.filter = function createFilter(panel) {
    const { LABEL_COLORS, state } = panel.model;
    const { dom } = panel;
    const { escapeAttr } = panel.ui;
    const { saveConfig } = panel.config;
    const { renderAssetGrid } = panel.grid;
    const { getAssetEffectiveColor, renderFolderTree, getAssetNameLower, getAssetRootNameLower } = panel.tree;

    // ================= FILTERING & SEARCHING =================
    let lastTreeSearchQuery = "";
    function updateHeaderAssetCount(hasActiveFilter) {
        if (!dom.headerAssetCount) return;
        let count = 0;
        if (hasActiveFilter) {
            count = Array.isArray(state.filteredAssets) ? state.filteredAssets.length : 0;
        } else if (Array.isArray(state.allAssets)) {
            const seen = new Set();
            for (let i = 0; i < state.allAssets.length; i++) {
                const it = state.allAssets[i];
                if (!it || it.isVariantChild) continue;
                const key = it.normPath || it.path;
                if (key) {
                    if (seen.has(key)) continue;
                    seen.add(key);
                }
                count++;
            }
        }
        dom.headerAssetCount.textContent = count === 1 ? "1 asset" : (count.toLocaleString("en-US") + " assets");
    }

    function applyFiltersAndRenderGrid(opts = null) {
        const preserveScroll = Boolean(opts && opts.preserveScroll);
        const q = state.searchQuery.trim().toLowerCase();
        // Animation Composer also filters the left tree while searching
        if (q !== lastTreeSearchQuery) {
            lastTreeSearchQuery = q;
            if (dom.folderTree) dom.folderTree.scrollTop = 0;
            renderFolderTree();
        }
        const sel = state.selectedNodeId;
        const favOnly = state.filterFavoritesOnly;
        const hasLabelFilter = state.filterLabelColors && state.filterLabelColors.size > 0;

        const activeSelectedNodes = [];
        if (state.selectedFolderIds && state.selectedFolderIds.size > 0) {
            for (const fk of state.selectedFolderIds) {
                activeSelectedNodes.push(fk);
            }
        } else if (state.selectedNodeIds && state.selectedNodeIds.size > 0) {
            for (const nk of state.selectedNodeIds) {
                if (nk.includes("::file::")) {
                    const pIdx = nk.indexOf("::file::");
                    activeSelectedNodes.push(nk.slice(0, pIdx));
                } else {
                    activeSelectedNodes.push(nk);
                }
            }
        } else if (sel) {
            activeSelectedNodes.push(sel);
        }

        if (activeSelectedNodes.length === 0 && q.length === 0 && !favOnly && !hasLabelFilter) {
            state.filteredAssets = [];
            updateHeaderAssetCount(false);
            renderAssetGrid(true, preserveScroll);
            return;
        }

        if (sel && sel.includes("::")) {
            state.activeCategoryForAdd = sel.split("::")[0];
        } else if (sel && sel.startsWith("cat_")) {
            state.activeCategoryForAdd = sel;
        }

        // Index the selection once. A library scan then depends on the depth of
        // each asset's path, even when hundreds of sibling folders are selected.
        const categories = new Set();
        const folders = new Map();
        let unrestricted = false;
        for (const id of activeSelectedNodes) {
            const split = id ? id.indexOf("::") : -1;
            if (split === -1) {
                if (id && id.startsWith("cat_")) categories.add(id);
                else unrestricted = true;
                continue;
            }
            const cat = id.slice(0, split);
            if (!folders.has(cat)) folders.set(cat, new Set());
            folders.get(cat).add(id.slice(split + 2).toLowerCase());
        }

        function matchesSelection(item) {
            if (unrestricted || (!item.isVariantChild && categories.has(item.categoryId))) return true;
            const selected = folders.get(item.categoryId);
            if (!selected || item.isDirectCategoryFile) return false;
            const folder = String(item.folderPath || "").toLowerCase();
            const group = item.variants ? (item.folderPath + "\\" + item.name).toLowerCase() : null;
            function matches(key) {
                return key !== group && (!item.isVariantChild || key === item.variantParentPath) && selected.has(key);
            }
            if (matches(folder)) return true;
            for (let i = folder.lastIndexOf("\\"); i >= 0; i = folder.lastIndexOf("\\", i - 1)) {
                if (matches(folder.slice(0, i))) return true;
                if (i === 0) break;
            }
            if (Array.isArray(item.ancestorNodeKeys)) {
                const prefix = item.categoryId.toLowerCase() + "::";
                for (const ancestor of item.ancestorNodeKeys) {
                    const key = String(ancestor).toLowerCase();
                    if (key.startsWith(prefix) && matches(key.slice(prefix.length))) return true;
                }
            }
            return false;
        }

        const seenFilteredPaths = new Set();
        const matched = state.allAssets.filter((item) => {
            if (favOnly && !state.favorites.has(item.normPath)) return false;
            if (activeSelectedNodes.length > 0) {
                if (!matchesSelection(item)) return false;
            } else if (item.isVariantChild) {
                return false;
            }
            if (hasLabelFilter) {
                const effColor = getAssetEffectiveColor(item);
                if (!state.filterLabelColors.has(effColor)) return false;
            }
            if (q.length > 0) {
                if (!getAssetNameLower(item).includes(q) && !getAssetRootNameLower(item).includes(q)) {
                    return false;
                }
            }
            if (seenFilteredPaths.has(item.normPath)) return false;
            seenFilteredPaths.add(item.normPath);
            return true;
        });

        // Sort favorited assets to the top of the right-hand grid if enabled in Settings
        if (state.favoritesOnTop && state.favorites && state.favorites.size > 0) {
            matched.sort((a, b) => {
                const aFav = state.favorites.has(a.normPath) ? 1 : 0;
                const bFav = state.favorites.has(b.normPath) ? 1 : 0;
                return bFav - aFav;
            });
        }

        state.filteredAssets = matched;
        updateHeaderAssetCount(true);
        renderAssetGrid(true, preserveScroll);
    }

    // ================= FAVORITES & JITTER-FREE CALIBRATED ZOOM SLIDER =================
    function toggleFavorite(normPath) {
        if (state.favorites.has(normPath)) {
            state.favorites.delete(normPath);
        } else {
            state.favorites.add(normPath);
        }
        saveConfig();

        const isFav = state.favorites.has(normPath);
        dom.folderTree.querySelectorAll(`[data-tree-fav]`).forEach((btn) => {
            if (btn.getAttribute("data-tree-fav") === normPath) {
                btn.classList.toggle("active", isFav);
            }
        });
        dom.assetGrid.querySelectorAll(".grid-view-item").forEach((card) => {
            if (card.dataset.normPath === normPath) {
                const favBtn = card.querySelector(".grid-view-item__label__favorite");
                if (favBtn) favBtn.classList.toggle("active", isFav);
            }
        });

        if (state.filterFavoritesOnly || state.favoritesOnTop) {
            applyFiltersAndRenderGrid({ preserveScroll: true });
        }
    }

    function renderActiveLabelFilters() {
        if (!dom.activeLabelFilters) return;
        const colors = Array.from(state.filterLabelColors || []);
        if (colors.length === 0) {
            dom.activeLabelFilters.innerHTML = "";
            dom.activeLabelFilters.classList.add("hidden");
            return;
        }
        dom.activeLabelFilters.classList.remove("hidden");
        dom.activeLabelFilters.innerHTML = colors.map((c) => `
            <div class="active-label-button" data-remove-label-filter="${escapeAttr(c)}">
                <div class="folder-label-icon" data-color="${escapeAttr(c)}"></div>
                <svg class="active-label-button__icon" width="10" height="10" viewBox="0 0 10 10" fill="none">
                    <path d="M8.63636 9.00005L1.36359 1.00001" stroke-width="2"/>
                    <path d="M8.99999 1.36364L0.999947 8.63641" stroke-width="2"/>
                </svg>
            </div>
        `).join("");
    }

    function toggleFilterLabelColor(colorName) {
        if (!state.filterLabelColors) state.filterLabelColors = new Set();
        if (state.filterLabelColors.has(colorName)) {
            state.filterLabelColors.delete(colorName);
        } else {
            state.filterLabelColors.add(colorName);
        }
        saveConfig();
        renderActiveLabelFilters();
        renderFolderTree();
        applyFiltersAndRenderGrid({ preserveScroll: true });
    }

    function clearAllLabelFilters() {
        if (!state.filterLabelColors) state.filterLabelColors = new Set();
        state.filterLabelColors.clear();
        saveConfig();
        renderActiveLabelFilters();
        renderFolderTree();
        applyFiltersAndRenderGrid({ preserveScroll: true });
    }

    function showSearchFilterMenu(x, y) {
        const items = [
            {
                label: "Clear all filters",
                action: () => clearAllLabelFilters()
            },
            { divider: true }
        ];
        for (const swatch of LABEL_COLORS) {
            if (swatch.color === "none") continue;
            items.push({
                label: swatch.name,
                colorFilterSwatch: swatch.color,
                checked: state.filterLabelColors && state.filterLabelColors.has(swatch.color),
                selected: state.filterLabelColors && state.filterLabelColors.has(swatch.color),
                action: () => toggleFilterLabelColor(swatch.color)
            });
        }
        panel.menus.openContextMenuAt(x, y, items);
    }

    return {
        applyFiltersAndRenderGrid, toggleFavorite, renderActiveLabelFilters,
        toggleFilterLabelColor, showSearchFilterMenu
    };
};
