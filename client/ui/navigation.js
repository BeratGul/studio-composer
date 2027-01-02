"use strict";
window.SCPanelFactories.navigation = function createNavigation(panel) {
    const { state } = panel.model;
    const { dom } = panel;
    const { saveConfig } = panel.config;
    const { scheduleVirtualGridScrollUpdate, ensureVisibleGridBatches, applyZoomScale } = panel.grid;
    const { applyFiltersAndRenderGrid, toggleFilterLabelColor, showSearchFilterMenu } = panel.filter;
    const { switchMainTab, refreshEditInspector, openSettingsScreen, closeSettingsScreen } = panel.editor;
    const { setActivePreferencesTab, syncPrefsHints } = panel.prefs;
    const { handleCopyFrame, handlePasteImage } = panel.clipboard;
    const { resetOutboundDragState } = panel.drag;
    const { deselectAssetCard, deselectTreeAndAsset, getSplitBoundaryX } = panel.selection;
    const { showEditTabMenu, showEmptyTreeContextMenu } = panel.menus;

    function bindNavigation() {
        dom.tabBrowse.addEventListener("click", () => {
            if (!dom.viewSettings.classList.contains("hidden")) {
                state.activeMainTab = "browse";
                closeSettingsScreen();
                return;
            }
            switchMainTab("browse");
        });

        dom.tabEdit.addEventListener("click", () => {
            if (!dom.viewSettings.classList.contains("hidden")) {
                state.activeMainTab = "edit";
                closeSettingsScreen();
                refreshEditInspector(false);
                return;
            }
            switchMainTab("edit");
            refreshEditInspector(false);
        });

        dom.btnSettingsTop.addEventListener("click", (e) => {
            e.stopPropagation();
            if (!dom.viewSettings.classList.contains("hidden")) {
                closeSettingsScreen();
            } else {
                openSettingsScreen();
            }
        });

        if (dom.prefsSidebar) {
            dom.prefsSidebar.addEventListener("click", (e) => {
                const btn = e.target && e.target.closest ? e.target.closest(".prefs-nav-item") : null;
                if (!btn) return;
                const tabKey = btn.getAttribute("data-prefs-tab");
                if (tabKey) setActivePreferencesTab(tabKey);
            });
            dom.prefsSidebar.addEventListener("keydown", (e) => {
                const rows = Array.from(dom.prefsSidebar.querySelectorAll(".prefs-nav-item"));
                const i = rows.indexOf(document.activeElement);
                const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rows.length - 1 }[e.key];
                if (i === -1 || next === undefined) return;
                e.preventDefault();
                const btn = rows[Math.max(0, Math.min(rows.length - 1, next))];
                setActivePreferencesTab(btn.getAttribute("data-prefs-tab"));
                btn.focus();
            });
        }
        if (dom.viewSettings) {
            dom.viewSettings.addEventListener("change", syncPrefsHints);
        }

        dom.btnTopMenu.addEventListener("click", (e) => {
            e.stopPropagation();
            const r = dom.btnTopMenu.getBoundingClientRect();
            showEditTabMenu(r.left, r.bottom + 4);
        });

        dom.btnFilterFavorites.addEventListener("click", () => {
            state.filterFavoritesOnly = !state.filterFavoritesOnly;
            dom.btnFilterFavorites.classList.toggle("active", state.filterFavoritesOnly);
            applyFiltersAndRenderGrid();
        });

        if (dom.btnSearchFilterDropdown) {
            dom.btnSearchFilterDropdown.addEventListener("click", (e) => {
                e.stopPropagation();
                const r = dom.btnSearchFilterDropdown.getBoundingClientRect();
                showSearchFilterMenu(r.left, r.bottom + 4);
            });
        }

        if (dom.activeLabelFilters) {
            dom.activeLabelFilters.addEventListener("click", (e) => {
                const pill = e.target.closest("[data-remove-label-filter]");
                if (pill) {
                    e.stopPropagation();
                    const col = pill.getAttribute("data-remove-label-filter");
                    toggleFilterLabelColor(col);
                }
            });
        }

        // Filter both left tree and right grid, debounced at 300ms while typing
        let searchFilterTimer = null;
        dom.searchInput.addEventListener("input", () => {
            state.searchQuery = dom.searchInput.value;
            dom.btnClearSearch.classList.toggle("hidden", state.searchQuery.length === 0);
            if (searchFilterTimer) clearTimeout(searchFilterTimer);
            searchFilterTimer = setTimeout(() => {
                searchFilterTimer = null;
                applyFiltersAndRenderGrid();
            }, 300);
        });

        dom.btnClearSearch.addEventListener("click", () => {
            dom.searchInput.value = "";
            state.searchQuery = "";
            dom.btnClearSearch.classList.add("hidden");
            if (searchFilterTimer) { clearTimeout(searchFilterTimer); searchFilterTimer = null; }
            applyFiltersAndRenderGrid();
        });

        // Clicking empty area in Right Previews Grid deselects any selected item!
        dom.gridScroller.addEventListener("click", (e) => {
            if (!e.target.closest(".grid-view-item")) {
                deselectAssetCard();
            }
        });

        // Empty-area clicks in top bar & bottom footer: left of splitter deselects folder/category + asset; right deselects asset only.
        if (dom.mainHeaderBar) {
            dom.mainHeaderBar.addEventListener("click", (e) => {
                if (!dom.viewBrowse || dom.viewBrowse.classList.contains("hidden")) return;
                if (e.target.closest("button, input, label, a, .buttons-bar-tab, .buttons-bar__user-menu")) return;
                if (e.clientX <= getSplitBoundaryX()) deselectTreeAndAsset();
                else deselectAssetCard();
            });
        }
        if (dom.browserFooter) {
            dom.browserFooter.addEventListener("click", (e) => {
                if (!dom.viewBrowse || dom.viewBrowse.classList.contains("hidden")) return;
                if (e.target.closest("button, input, label, a, .tree-panel-bottom__slider, .tree-panel-bottom__clipboard, .grid-panel-bottom__actions")) return;
                if (e.clientX <= getSplitBoundaryX()) deselectTreeAndAsset();
                else deselectAssetCard();
            });
        }

        // Feature 3: Suppress default Chromium browser context menu ("Back", "Forward", "Print...", "View page source")
        // on empty preview canvas space and globally across the CEP panel.
        if (dom.gridViewContainer) {
            dom.gridViewContainer.addEventListener("contextmenu", (e) => {
                if (!e.target.closest(".grid-view-item")) {
                    e.preventDefault();
                    e.stopPropagation();
                    showEmptyTreeContextMenu(e.clientX, e.clientY);
                }
            });
        }
        document.addEventListener("contextmenu", (e) => {
            const tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : "";
            if (tag === "INPUT" || tag === "TEXTAREA") return;
            e.preventDefault();
        });
    }

    function bindGridToolbar() {
        dom.gridZoomSlider.addEventListener("input", () => {
            applyZoomScale(Number(dom.gridZoomSlider.value));
            ensureVisibleGridBatches();
        });

        dom.gridZoomSlider.addEventListener("change", () => {
            saveConfig("prefs");
        });

        if (dom.btnCopyFrame) {
            dom.btnCopyFrame.addEventListener("click", () => { handleCopyFrame(); });
        }
        if (dom.btnPasteImage) {
            dom.btnPasteImage.addEventListener("click", () => { handlePasteImage(); });
        }

        dom.gridScroller.addEventListener("scroll", () => {
            scheduleVirtualGridScrollUpdate();
        });
    }

    function bindSplitter() {
        // Splitter Resizer (Curtain can be moved all the way to the right; delta tracks grab offset without jumping)
        let isResizing = false;
        let resizeStartX = 0;
        let resizeStartW = 245;
        dom.paneSplitter.addEventListener("mousedown", (e) => {
            e.preventDefault();
            isResizing = true;
            resizeStartX = e.clientX;
            resizeStartW = dom.sidebarPane.getBoundingClientRect().width;
            dom.paneSplitter.classList.add("dragging");
        });

        window.addEventListener("mousemove", (e) => {
            if (panel.drag.isDraggingOut && e.buttons === 0) {
                resetOutboundDragState();
            }
            if (!isResizing) return;
            const newW = Math.max(165, Math.min(window.innerWidth - 10, Math.round(resizeStartW + (e.clientX - resizeStartX))));
            dom.sidebarPane.style.width = newW + "px";
        });

        const stopResizingOnly = () => {
            if (isResizing) {
                isResizing = false;
                dom.paneSplitter.classList.remove("dragging");
            }
        };
        const stopResizingAndOutboundDrag = () => {
            if (panel.drag.isDraggingOut || panel.drag.dragSourceInfo) {
                resetOutboundDragState();
            }
            stopResizingOnly();
        };
        window.addEventListener("mouseup", stopResizingAndOutboundDrag);
        // Do not wipe active outbound drag on blur (dragging a card toward Premiere blurs the CEP panel)
        window.addEventListener("blur", stopResizingOnly);
    }

    return { bindNavigation, bindGridToolbar, bindSplitter };
};
