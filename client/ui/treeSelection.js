"use strict";
window.SCPanelFactories.treeClicks = function createTreeClicks(panel) {
    const { state } = panel.model;
    const { dom } = panel;
    const { startAudioPreview, stopAudioPreview } = panel.playback;
    const { mountedGridCards, updateVirtualGridWindow, setCardVariantsOpenState, closeAllVariantDropdowns } = panel.grid;
    const { isTreeRowSelected, renderVisibleTreeWindow, renderFolderTree } = panel.tree;
    const { applyFiltersAndRenderGrid, toggleFavorite } = panel.filter;
    const { promptAddFolder } = panel.imports;
    const { selectAssetCard, deselectAssetCard, deselectTreeAndAsset } = panel.selection;
    const { placeAssetInHost } = panel.placement;
    const {
        unfocusFolderNode, showEmptyTreeContextMenu, showCategoryContextMenu,
        showFolderContextMenu, showAssetContextMenu
    } = panel.menus;

    function findTreeRowByNodeKey(nodeKey) {
        if (!nodeKey || !dom.folderTree) return null;
        const rows = dom.folderTree.querySelectorAll(".tree-view-row[data-node-key]");
        for (let i = 0; i < rows.length; i++) {
            if (rows[i].getAttribute("data-node-key") === nodeKey) {
                return rows[i];
            }
        }
        return null;
    }

    function getVisibleFolderNodeKeysInOrder() {
        if (panel.tree.virtualTreeRows.length > 0) {
            const keys = [];
            for (let i = 0; i < panel.tree.virtualTreeRows.length; i++) {
                const r = panel.tree.virtualTreeRows[i];
                if (r.nodeKey && (r.dragType === "root-folder" || r.dragType === "sub-folder")) {
                    keys.push(r.nodeKey);
                }
            }
            return keys;
        }
        const rows = dom.folderTree.querySelectorAll(".tree-view-row[data-node-key]");
        const keys = [];
        for (let i = 0; i < rows.length; i++) {
            const dragType = rows[i].getAttribute("data-drag-type");
            const k = rows[i].getAttribute("data-node-key");
            if (k && (dragType === "root-folder" || dragType === "sub-folder")) {
                keys.push(k);
            }
        }
        return keys;
    }

    function buildTreeDragItemDescriptorFromNodeKey(nodeKey) {
        if (!nodeKey) return null;
        const row = findTreeRowByNodeKey(nodeKey);
        if (row) {
            return {
                nodeKey,
                type: row.getAttribute("data-drag-type") || (nodeKey.includes("::file::") ? "tree-file" : "root-folder"),
                parent: row.getAttribute("data-drag-parent") || "",
                id: row.getAttribute("data-drag-id") || "",
                categoryId: row.getAttribute("data-category-id") || (nodeKey.includes("::") ? nodeKey.split("::")[0] : nodeKey),
                folderPath: row.getAttribute("data-folder-path") || "",
                filePath: row.getAttribute("data-tree-file-path") || ""
            };
        }
        if (nodeKey.includes("::file::")) {
            const idx = nodeKey.indexOf("::file::");
            const parentPart = nodeKey.slice(0, idx);
            const fp = nodeKey.slice(idx + "::file::".length);
            const catId = parentPart.includes("::") ? parentPart.split("::")[0] : parentPart;
            return {
                nodeKey,
                type: "tree-file",
                parent: parentPart,
                id: fp,
                categoryId: catId,
                folderPath: "",
                filePath: fp
            };
        }
        if (nodeKey.includes("::")) {
            const parts = nodeKey.split("::");
            const catId = parts[0];
            const fPath = parts.slice(1).join("::");
            const entry = state.folderTreeMap ? state.folderTreeMap.get(nodeKey) : null;
            const parentKey = (entry && (entry.parentNodeKey || entry.parentKey)) ? (entry.parentNodeKey || entry.parentKey) : catId;
            const isRootFolder = Boolean(entry ? (entry.isRoot || !entry.parentNodeKey || entry.parentNodeKey === catId) : false);
            return {
                nodeKey,
                type: isRootFolder ? "root-folder" : "sub-folder",
                parent: parentKey,
                id: fPath,
                categoryId: catId,
                folderPath: fPath,
                filePath: ""
            };
        }
        return {
            nodeKey,
            type: "category",
            parent: "categories",
            id: nodeKey,
            categoryId: nodeKey,
            folderPath: "",
            filePath: ""
        };
    }

    function toggleExpansion(id) {
        if (state.expandedIds.has(id)) state.expandedIds.delete(id);
        else state.expandedIds.add(id);
        panel.config.saveCategoryExpansion(id);
        panel.assetPack.saveExpansion(id);
    }

    function bindTreeSelection() {
        function getVisibleTreeNodeKeysInOrder() {
            if (panel.tree.virtualTreeRows.length > 0) {
                const keys = [];
                for (let i = 0; i < panel.tree.virtualTreeRows.length; i++) {
                    const k = panel.tree.virtualTreeRows[i].nodeKey;
                    if (k) keys.push(k);
                }
                return keys;
            }
            const rows = dom.folderTree.querySelectorAll(".tree-view-row[data-node-key]");
            const keys = [];
            for (let i = 0; i < rows.length; i++) {
                const k = rows[i].getAttribute("data-node-key");
                if (k) keys.push(k);
            }
            return keys;
        }

        if (dom.folderTree) {
            let virtualTreeScrollRaf = null;
            dom.folderTree.addEventListener("scroll", () => {
                if (virtualTreeScrollRaf) return;
                virtualTreeScrollRaf = requestAnimationFrame(() => {
                    virtualTreeScrollRaf = null;
                    renderVisibleTreeWindow(false);
                });
            });
        }

        // Left Tree View Clicks (Module 4: Multi-Folder Selection via selectedFolderIds with Ctrl/Cmd & Shift)
        dom.folderTree.addEventListener("click", (e) => {
            if (e.target.closest(".tree-inline-rename-input")) {
                e.stopPropagation();
                return;
            }

            const unfocusBtn = e.target.closest("[data-unfocus-folder]");
            if (unfocusBtn) {
                e.stopPropagation();
                unfocusFolderNode();
                return;
            }

            const treeFavBtn = e.target.closest("[data-tree-fav]");
            if (treeFavBtn) {
                e.stopPropagation();
                toggleFavorite(treeFavBtn.getAttribute("data-tree-fav"));
                return;
            }

            const catMenuBtn = e.target.closest("[data-category-menu]");
            if (catMenuBtn) {
                e.stopPropagation();
                const catId = catMenuBtn.getAttribute("data-category-menu");
                const r = catMenuBtn.getBoundingClientRect();
                showCategoryContextMenu(r.left, r.bottom + 2, catId);
                return;
            }

            const folderMenuBtn = e.target.closest("[data-folder-menu]");
            if (folderMenuBtn) {
                e.stopPropagation();
                const catId = folderMenuBtn.getAttribute("data-category-id");
                const fPath = folderMenuBtn.getAttribute("data-folder-path");
                const isRoot = folderMenuBtn.getAttribute("data-is-root") === "1";
                const r = folderMenuBtn.getBoundingClientRect();
                showFolderContextMenu(r.left, r.bottom + 2, catId, fPath, isRoot);
                return;
            }

            const fileMenuBtn = e.target.closest("[data-file-menu]");
            if (fileMenuBtn) {
                e.stopPropagation();
                const fPath = fileMenuBtn.getAttribute("data-file-menu");
                const catId = fileMenuBtn.getAttribute("data-category-id");
                const isDirect = fileMenuBtn.getAttribute("data-is-direct-file") === "1";
                const rowEl = fileMenuBtn.closest("[data-tree-file-key]");
                const treeFileKey = rowEl ? rowEl.getAttribute("data-tree-file-key") : null;
                const asset = state.assetsByPath.get(fPath) || state.allAssets.find((a) => a.path === fPath && (!catId || a.categoryId === catId));
                if (asset) {
                    const r = fileMenuBtn.getBoundingClientRect();
                    const rowRect = (fileMenuBtn.closest(".tree-view-row") || fileMenuBtn).getBoundingClientRect();
                    const x = r.width > 0 ? r.left : (rowRect.right - 24);
                    const y = r.height > 0 ? (r.bottom + 2) : (rowRect.bottom + 2);
                    showAssetContextMenu(x, y, asset, catId, isDirect, treeFileKey);
                }
                return;
            }

            const addRow = e.target.closest("[data-add-to-category]");
            if (addRow) {
                const catId = addRow.getAttribute("data-add-to-category");
                promptAddFolder(catId);
                return;
            }

            const expandToggle = e.target.closest("[data-toggle-expand]");
            if (expandToggle) {
                e.stopPropagation();
                const id = expandToggle.getAttribute("data-toggle-expand");
                toggleExpansion(id);
                renderFolderTree();
                return;
            }

            const isToggleSelect = Boolean(e.ctrlKey || e.metaKey);
            const isRangeSelect = Boolean(e.shiftKey);
            if (!state.selectedNodeIds) state.selectedNodeIds = new Set();
            if (!state.selectedFolderIds) state.selectedFolderIds = new Set();

            const fileRow = e.target.closest("[data-tree-file-key]");
            if (fileRow) {
                const fileKey = fileRow.getAttribute("data-tree-file-key");
                const filePath = fileRow.getAttribute("data-tree-file-path");
                const parentNode = fileRow.getAttribute("data-parent-node");
                const asset = state.assetsByPath.get(filePath);

                // Double-clicking a file in the left hierarchy works identically to double-clicking a preview card!
                if (e.detail >= 2 && asset) {
                    stopAudioPreview();
                    placeAssetInHost(asset);
                    return;
                }

                state.selectedFolderIds.clear();

                if (isRangeSelect && state.selectionAnchorNodeId) {
                    const visibleKeys = getVisibleTreeNodeKeysInOrder();
                    const anchorIdx = visibleKeys.indexOf(state.selectionAnchorNodeId);
                    const targetIdx = visibleKeys.indexOf(fileKey);
                    if (anchorIdx !== -1 && targetIdx !== -1) {
                        const start = Math.min(anchorIdx, targetIdx);
                        const end = Math.max(anchorIdx, targetIdx);
                        if (!isToggleSelect) state.selectedNodeIds.clear();
                        for (let i = start; i <= end; i++) {
                            state.selectedNodeIds.add(visibleKeys[i]);
                        }
                    } else {
                        state.selectedNodeIds = new Set([fileKey]);
                        state.selectionAnchorNodeId = fileKey;
                    }
                } else if (isToggleSelect) {
                    if (state.selectedNodeIds.has(fileKey)) {
                        state.selectedNodeIds.delete(fileKey);
                    } else {
                        state.selectedNodeIds.add(fileKey);
                    }
                    state.selectionAnchorNodeId = fileKey;
                } else {
                    state.selectedNodeIds = new Set([fileKey]);
                    state.selectionAnchorNodeId = fileKey;
                }

                state.selectedTreeFileKey = fileKey;
                const needReFilter = state.selectedNodeId !== parentNode;
                state.selectedNodeId = parentNode;

                // Update selection classes in place on the tree so the DOM element is not destroyed mid-double-click
                dom.folderTree.querySelectorAll(".tree-view-row[data-node-key]").forEach((el) => {
                    const k = el.getAttribute("data-node-key");
                    const sel = isTreeRowSelected(k);
                    el.classList.toggle("tree-view-item_selected", sel);
                    const ov = el.querySelector(".item-color-overlay");
                    if (ov) ov.classList.toggle("item-color-overlay_selected", sel);
                });

                if (needReFilter) {
                    applyFiltersAndRenderGrid();
                }

                if (asset) {
                    const assetIdx = state.filteredAssets.findIndex((a) => a.normPath === asset.normPath || a.path === filePath);
                    if (assetIdx !== -1 && dom.gridScroller) {
                        const rowH = panel.grid.lastAppliedRowHeight || 134;
                        const targetTop = panel.grid.revealAssetTop(assetIdx);
                        if (targetTop < dom.gridScroller.scrollTop || targetTop + rowH > dom.gridScroller.scrollTop + dom.gridScroller.clientHeight) {
                            dom.gridScroller.scrollTop = targetTop;
                        }
                        updateVirtualGridWindow(false, false);
                    }
                    let matchingCard = assetIdx !== -1 ? (mountedGridCards.get(assetIdx) || null) : null;
                    if (!matchingCard) {
                        const cards = dom.assetGrid.querySelectorAll(".grid-view-item");
                        for (let i = 0; i < cards.length; i++) {
                            if (cards[i].dataset.path === filePath) {
                                matchingCard = cards[i];
                                break;
                            }
                        }
                    }
                    const hasAssetVariants = Array.isArray(asset.variants) && asset.variants.length > 0;
                    if (hasAssetVariants && matchingCard && !isToggleSelect && !isRangeSelect) {
                        state.variantsOpenNormPath = asset.normPath;
                        setCardVariantsOpenState(matchingCard, true);
                        closeAllVariantDropdowns(matchingCard);
                    } else {
                        state.variantsOpenNormPath = null;
                        closeAllVariantDropdowns(null);
                    }
                    selectAssetCard(matchingCard, asset);
                    if (asset.type === "audio" && !isToggleSelect && !isRangeSelect) {
                        startAudioPreview(asset, matchingCard, 0);
                    }
                }
                return;
            }

            // Category / Folder Row Click Logic (Module 4: Multi-Folder Selection via selectedFolderIds)
            const selectRow = e.target.closest("[data-select-node]");
            if (selectRow) {
                const nodeId = selectRow.getAttribute("data-select-node");
                const isFocusHeader = selectRow.getAttribute("data-is-focus-header") === "1";
                const isFolderNode = Boolean(nodeId && nodeId.includes("::") && !nodeId.includes("::file::"));
                state.selectedTreeFileKey = null;

                if (nodeId && !nodeId.includes("::") && nodeId.startsWith("cat_")) {
                    const catObj = state.categories.find((c) => c.id === nodeId);
                    if (catObj && !catObj.isAssetPack) {
                        state.activeCategoryForAdd = nodeId;
                    }
                } else if (nodeId && nodeId.includes("::")) {
                    const catPart = nodeId.split("::")[0];
                    const catObj = state.categories.find((c) => c.id === catPart);
                    if (catObj && !catObj.isAssetPack) {
                        state.activeCategoryForAdd = catPart;
                    }
                }

                if (e.detail >= 2 && !isToggleSelect && !isRangeSelect) {
                    if (!isFocusHeader) {
                        toggleExpansion(nodeId);
                    }
                    if (state.selectedNodeId !== nodeId) {
                        deselectAssetCard();
                    }
                    state.selectedNodeId = nodeId;
                    state.selectedNodeIds = new Set([nodeId]);
                    state.selectedFolderIds = isFolderNode ? new Set([nodeId]) : new Set();
                    state.selectionAnchorNodeId = nodeId;
                } else if (isRangeSelect && state.selectionAnchorNodeId) {
                    const visibleKeys = isFolderNode ? getVisibleFolderNodeKeysInOrder() : getVisibleTreeNodeKeysInOrder();
                    let anchorIdx = visibleKeys.indexOf(state.selectionAnchorNodeId);
                    if (isFolderNode && anchorIdx === -1 && state.selectedFolderIds.size > 0) {
                        anchorIdx = visibleKeys.indexOf(Array.from(state.selectedFolderIds)[0]);
                    }
                    const targetIdx = visibleKeys.indexOf(nodeId);
                    if (anchorIdx !== -1 && targetIdx !== -1) {
                        const start = Math.min(anchorIdx, targetIdx);
                        const end = Math.max(anchorIdx, targetIdx);
                        if (!isToggleSelect) {
                            if (isFolderNode) state.selectedFolderIds.clear();
                            state.selectedNodeIds.clear();
                        }
                        for (let i = start; i <= end; i++) {
                            if (isFolderNode) state.selectedFolderIds.add(visibleKeys[i]);
                            state.selectedNodeIds.add(visibleKeys[i]);
                        }
                    } else {
                        if (isFolderNode) state.selectedFolderIds = new Set([nodeId]);
                        state.selectedNodeIds = new Set([nodeId]);
                        state.selectionAnchorNodeId = nodeId;
                    }
                    state.selectedNodeId = nodeId;
                } else if (isToggleSelect) {
                    if (isFolderNode) {
                        // Drop any non-folder items from selectedNodeIds so folder multi-select stays clean
                        for (const k of Array.from(state.selectedNodeIds)) {
                            if (!k.includes("::") || k.includes("::file::")) {
                                state.selectedNodeIds.delete(k);
                            }
                        }
                        if (state.selectedFolderIds.has(nodeId)) {
                            state.selectedFolderIds.delete(nodeId);
                            state.selectedNodeIds.delete(nodeId);
                            if (state.selectedNodeId === nodeId) {
                                const rem = Array.from(state.selectedFolderIds);
                                state.selectedNodeId = rem.length > 0 ? rem[rem.length - 1] : null;
                            }
                        } else {
                            state.selectedFolderIds.add(nodeId);
                            state.selectedNodeIds.add(nodeId);
                            state.selectedNodeId = nodeId;
                        }
                        state.selectionAnchorNodeId = nodeId;
                    } else {
                        state.selectedFolderIds.clear();
                        if (state.selectedNodeIds.has(nodeId)) {
                            state.selectedNodeIds.delete(nodeId);
                            if (state.selectedNodeId === nodeId) {
                                const rem = Array.from(state.selectedNodeIds);
                                state.selectedNodeId = rem.length > 0 ? rem[rem.length - 1] : null;
                            }
                        } else {
                            state.selectedNodeIds.add(nodeId);
                            state.selectedNodeId = nodeId;
                        }
                        state.selectionAnchorNodeId = nodeId;
                    }
                } else {
                    // Plain Click: Select single folder/category and clear previous multi-selections
                    deselectAssetCard();
                    state.selectedNodeId = nodeId;
                    state.selectedNodeIds = new Set([nodeId]);
                    state.selectedFolderIds = isFolderNode ? new Set([nodeId]) : new Set();
                    state.selectionAnchorNodeId = nodeId;
                }

                renderFolderTree();
                applyFiltersAndRenderGrid();
                return;
            }

            // Clicked on EMPTY AREA of the left folder tree -> Deselect everything!
            if (!e.target.closest(".tree-view-row")) {
                deselectTreeAndAsset();
            }
        });
    }

    function bindTreeMenu() {
        dom.folderTree.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            e.stopPropagation();

            const fileRow = e.target.closest("[data-tree-file-path]");
            if (fileRow) {
                const fileKey = fileRow.getAttribute("data-tree-file-key");
                const filePath = fileRow.getAttribute("data-tree-file-path");
                const catId = fileRow.getAttribute("data-category-id");
                const isDirect = fileRow.getAttribute("data-is-direct-file") === "1";
                const asset = state.assetsByPath.get(filePath) || state.allAssets.find((a) => a.path === filePath && (!catId || a.categoryId === catId));
                if (asset) showAssetContextMenu(e.clientX, e.clientY, asset, catId, isDirect, fileKey);
                return;
            }

            const row = e.target.closest("[data-select-node]");
            if (row) {
                const nodeId = row.getAttribute("data-select-node");
                if (!nodeId) return;
                if (nodeId.startsWith("cat_") && !nodeId.includes("::")) {
                    showCategoryContextMenu(e.clientX, e.clientY, nodeId);
                } else {
                    const catId = row.getAttribute("data-category-id");
                    const fPath = row.getAttribute("data-folder-path");
                    const isRoot = row.getAttribute("data-is-root") === "1";
                    showFolderContextMenu(e.clientX, e.clientY, catId, fPath, isRoot);
                }
                return;
            }

            showEmptyTreeContextMenu(e.clientX, e.clientY);
        });
    }

    return {
        findTreeRowByNodeKey, getVisibleFolderNodeKeysInOrder,
        buildTreeDragItemDescriptorFromNodeKey, bindTreeSelection, bindTreeMenu
    };
};
