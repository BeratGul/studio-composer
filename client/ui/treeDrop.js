"use strict";
window.SCPanelFactories.treeDrop = function createTreeDrop(panel) {
    const { state } = panel.model;
    const { dom } = panel;
    const { saveConfig } = panel.config;
    const { renderFolderTree, clearTreeDragIndicators } = panel.tree;
    const { reparentTreeNodesToTarget } = panel.reparent;
    const { importBatchPathsToTarget } = panel.imports;
    const {
        markOutboundDragStart, refreshOutboundDragActive, finishInternalDrop,
        handleTimelineProxyDragEnd, scheduleOutboundDragEnd, resetOutboundDragState,
        cleanupFloatingDragGhost, startCepNativeFileDrag
    } = panel.drag;
    const {
        findTreeRowByNodeKey, getVisibleFolderNodeKeysInOrder,
        buildTreeDragItemDescriptorFromNodeKey
    } = panel.treeClicks;

    function bindTreeDrop() {
        // Feature 5 & 6 / Module 4: Hold & Drag Reordering, Cross-Category Reparenting, and Batch Dragging

        function resolveTreeDropAction(e) {
            const isGridDrag = Boolean(panel.drag.activeGridDragAssets && panel.drag.activeGridDragAssets.length > 0);
            if (!panel.drag.dragSourceInfo && !isGridDrag) return null;

            const hoveredRow = e.target && e.target.closest ? e.target.closest(".tree-view-row") : null;

            // When dragging a Category header, reorder categories only
            if (panel.drag.dragSourceInfo && panel.drag.dragSourceInfo.type === "category") {
                if (window.SCCategoryTreeState && !window.SCCategoryTreeState.canDragCategory(panel.drag.dragSourceInfo.id)) {
                    return null;
                }
                const candidates = dom.folderTree.querySelectorAll(`[data-drag-type="category"]`);
                let bestAction = null;
                let bestDist = Infinity;
                const considerEdge = (edgeY, indicatorRow, targetId, insertAfter) => {
                    const dist = Math.abs(e.clientY - edgeY);
                    if (dist < bestDist) {
                        bestDist = dist;
                        bestAction = { mode: "reorder-category", row: indicatorRow, targetId, insertAfter };
                    }
                };
                for (let i = 0; i < candidates.length; i++) {
                    const row = candidates[i];
                    const rowId = row.getAttribute("data-drag-id");
                    if (rowId === panel.drag.dragSourceInfo.id) continue;
                    const topRect = row.getBoundingClientRect();
                    considerEdge(topRect.top, row, rowId, false);
                    considerEdge(topRect.bottom, row, rowId, true);
                    let lastRow = row;
                    while (lastRow.nextElementSibling && !lastRow.nextElementSibling.classList.contains("tree-view-item_root-item")) {
                        lastRow = lastRow.nextElementSibling;
                    }
                    if (lastRow !== row) {
                        considerEdge(lastRow.getBoundingClientRect().bottom, lastRow, rowId, true);
                    }
                }
                return bestAction;
            }

            // When dragging folders or files (either from tree or from preview grid)
            if (hoveredRow) {
                const rowNodeKey = hoveredRow.getAttribute("data-node-key") || hoveredRow.getAttribute("data-select-node") || "";
                const rowDragType = hoveredRow.getAttribute("data-drag-type") || "";
                const rowCatId = hoveredRow.getAttribute("data-category-id") || (rowNodeKey.includes("::") ? rowNodeKey.split("::")[0] : rowNodeKey);
                const rowFolderPath = hoveredRow.getAttribute("data-folder-path") || "";
                const addCatAttr = hoveredRow.getAttribute("data-add-to-category");

                if (addCatAttr) {
                    return {
                        mode: "reparent-into",
                        row: hoveredRow,
                        destCategoryId: addCatAttr,
                        destFolderKey: null
                    };
                }

                // Prevent dropping onto one of the dragged rows itself
                if (panel.drag.dragSourceInfo && Array.isArray(panel.drag.dragSourceInfo.items)) {
                    if (panel.drag.dragSourceInfo.items.some((it) => it.nodeKey === rowNodeKey)) {
                        return null;
                    }
                }

                const rect = hoveredRow.getBoundingClientRect();
                const relY = e.clientY - rect.top;
                const height = Math.max(1, rect.height);

                // Reject drops onto any Asset Pack category, subfolder, or file row
                if (String(rowCatId).startsWith("cat_ap_")) return null;
                const rowCatObj = state.categories.find((c) => c.id === rowCatId);
                if (rowCatObj && rowCatObj.isAssetPack) return null;

                // Hovering over a Category header -> drop inside that Category
                if (rowDragType === "category" || (rowNodeKey.startsWith("cat_") && !rowNodeKey.includes("::"))) {
                    return {
                        mode: "reparent-into",
                        row: hoveredRow,
                        destCategoryId: rowNodeKey,
                        destFolderKey: null
                    };
                }

                // Hovering over a Folder row (root-folder or sub-folder)
                if (rowDragType === "root-folder" || rowDragType === "sub-folder") {
                    const folderKey = rowCatId + "::" + rowFolderPath;
                    const parentKey = hoveredRow.getAttribute("data-drag-parent") || rowCatId;

                    // Middle 50% of the folder row -> drop INSIDE this folder (as a subfolder / child file)
                    // Top 25% or Bottom 25% (when dragging folders) -> insert BEFORE / AFTER this folder in its parent!
                    const isDraggingFoldersOnly = Boolean(
                        panel.drag.dragSourceInfo &&
                        Array.isArray(panel.drag.dragSourceInfo.items) &&
                        panel.drag.dragSourceInfo.items.every((it) => it.type === "root-folder" || it.type === "sub-folder")
                    );

                    if (isDraggingFoldersOnly && (relY < height * 0.25 || relY > height * 0.75)) {
                        const insertAfter = relY > height * 0.5;
                        const destFolderKey = parentKey.includes("::") ? parentKey : null;
                        return {
                            mode: "reparent-sibling",
                            row: hoveredRow,
                            destCategoryId: rowCatId,
                            destFolderKey,
                            insertBeforeId: rowFolderPath,
                            insertAfter
                        };
                    }

                    return {
                        mode: "reparent-into",
                        row: hoveredRow,
                        destCategoryId: rowCatId,
                        destFolderKey: folderKey
                    };
                }

                // Hovering over a File row in the tree -> drop into that file's parent folder/category
                if (rowDragType === "tree-file") {
                    const parentNode = hoveredRow.getAttribute("data-parent-node") || rowCatId;
                    const destFolderKey = parentNode.includes("::") ? parentNode : null;
                    return {
                        mode: "reparent-into",
                        row: hoveredRow,
                        destCategoryId: rowCatId,
                        destFolderKey
                    };
                }
            }

            return null;
        }

        dom.folderTree.addEventListener("dragstart", (e) => {
            if (e.target.closest(".tree-inline-rename-input")) {
                e.preventDefault();
                return;
            }
            const row = e.target.closest("[data-drag-type]");
            if (!row) return;

            markOutboundDragStart();

            const rowNodeKey = row.getAttribute("data-node-key") || row.getAttribute("data-select-node") || "";
            const rowType = row.getAttribute("data-drag-type");

            if (rowType === "category" && (window.SCCategoryTreeState && !window.SCCategoryTreeState.canDragCategory(rowNodeKey))) {
                e.preventDefault();
                resetOutboundDragState();
                return;
            }

            // Module 4: If the dragged folder is part of a multi-folder selection, bind all selected folders in rendered order
            let selectedKeys = [];
            if ((rowType === "root-folder" || rowType === "sub-folder") && rowNodeKey) {
                const isPartOfMultiFolder = Boolean(
                    (state.selectedFolderIds && state.selectedFolderIds.has(rowNodeKey) && state.selectedFolderIds.size > 1) ||
                    (state.selectedNodeIds && state.selectedNodeIds.has(rowNodeKey) && state.selectedNodeIds.size > 1)
                );
                if (isPartOfMultiFolder) {
                    const visibleFolders = getVisibleFolderNodeKeysInOrder();
                    for (const fk of visibleFolders) {
                        if ((state.selectedFolderIds && state.selectedFolderIds.has(fk)) ||
                            (state.selectedNodeIds && state.selectedNodeIds.has(fk))) {
                            selectedKeys.push(fk);
                        }
                    }
                    // Also include any selected folder keys that might be inside collapsed parents
                    const allSelectedFolders = state.selectedFolderIds && state.selectedFolderIds.size > 0
                        ? Array.from(state.selectedFolderIds)
                        : Array.from(state.selectedNodeIds || []).filter((k) => k.includes("::") && !k.includes("::file::"));
                    for (const fk of allSelectedFolders) {
                        if (!selectedKeys.includes(fk)) selectedKeys.push(fk);
                    }
                }
            } else if (rowNodeKey && state.selectedNodeIds && state.selectedNodeIds.has(rowNodeKey) && state.selectedNodeIds.size > 1) {
                selectedKeys = Array.from(state.selectedNodeIds).filter((k) => {
                    if (rowType === "category") return k.startsWith("cat_") && !k.includes("::");
                    return !k.startsWith("cat_") || k.includes("::");
                });
            }

            if (selectedKeys.length === 0 && rowNodeKey) {
                selectedKeys = [rowNodeKey];
                state.selectedNodeIds = new Set([rowNodeKey]);
                if (rowType === "root-folder" || rowType === "sub-folder") {
                    state.selectedFolderIds = new Set([rowNodeKey]);
                }
                state.selectionAnchorNodeId = rowNodeKey;
            }

            const items = selectedKeys.map((k) => buildTreeDragItemDescriptorFromNodeKey(k)).filter(Boolean);

            panel.drag.beginTreeDrag({
                type: rowType,
                parent: row.getAttribute("data-drag-parent") || "",
                id: row.getAttribute("data-drag-id"),
                nodeKey: rowNodeKey,
                items
            });

            for (const it of items) {
                const rEl = findTreeRowByNodeKey(it.nodeKey);
                if (rEl) rEl.classList.add("dragging-row");
            }
            row.classList.add("dragging-row");

            // Feature 2: If dragging file row(s) from the tree, also populate CEP native file drag data
            // so the user can drag files from the left tree directly onto the Premiere Pro timeline!
            const fileItems = items.filter((it) => it.type === "tree-file" && it.filePath);
            if (fileItems.length > 0) {
                const fileAssets = fileItems
                    .map((it) => state.assetsByPath.get(it.filePath))
                    .filter(Boolean);
                if (fileAssets.length > 0) {
                    startCepNativeFileDrag(e, fileAssets);
                    return;
                }
            }

            if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = "copyMove";
                try {
                    e.dataTransfer.setData("text/plain", JSON.stringify(items.map((it) => it.nodeKey)));
                } catch (err) {}
            }
        });

        function resolveExternalSidebarDropTarget(e) {
            if (!e || !e.target || typeof e.target.closest !== "function") return null;
            const row = e.target.closest(".tree-view-row[data-node-key]");
            if (!row || !dom.folderTree.contains(row)) return null;
            const nodeKey = row.getAttribute("data-node-key") || "";
            const catId = row.getAttribute("data-category-id") || (nodeKey.includes("::") ? nodeKey.split("::")[0] : nodeKey);
            const dragType = row.getAttribute("data-drag-type") || "";
            const cat = state.categories.find((c) => c.id === catId);
            if (!cat || cat.isAssetPack || catId.startsWith("cat_ap_")) return null;

            if (dragType === "tree-file") {
                const parentKey = row.getAttribute("data-parent-node") || catId;
                const parentRow = (typeof findTreeRowByNodeKey === "function" ? findTreeRowByNodeKey(parentKey) : null) ||
                    dom.folderTree.querySelector(`.tree-view-row[data-node-key="${CSS.escape ? CSS.escape(parentKey) : parentKey}"]`) ||
                    row;
                return {
                    row: parentRow,
                    targetCatId: catId,
                    targetFolderKey: (parentKey && parentKey.includes("::") && !parentKey.includes("::file::")) ? parentKey : null
                };
            }
            if (dragType === "category") {
                return { row, targetCatId: nodeKey, targetFolderKey: null };
            }
            if (nodeKey.includes("::") && !nodeKey.includes("::file::")) {
                return { row, targetCatId: catId, targetFolderKey: nodeKey };
            }
            return { row, targetCatId: catId, targetFolderKey: null };
        }

        dom.folderTree.addEventListener("dragenter", (e) => {
            if (panel.drop.isExternalOsFileDrag(e) || panel.drop.isPremiereTimelineDrag(e)) {
                e.preventDefault();
                e.stopPropagation();
                if (dom.dropOverlay) dom.dropOverlay.classList.add("hidden");
            }
        });

        dom.folderTree.addEventListener("dragover", (e) => {
            const isGridDrag = Boolean(panel.drag.activeGridDragAssets && panel.drag.activeGridDragAssets.length > 0);
            if (!panel.drag.dragSourceInfo && !isGridDrag) {
                if (panel.drop.isExternalOsFileDrag(e) || panel.drop.isPremiereTimelineDrag(e)) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
                    if (dom.dropOverlay) dom.dropOverlay.classList.add("hidden");
                    const extTarget = resolveExternalSidebarDropTarget(e);
                    dom.folderTree.querySelectorAll(".drag-over-top, .drag-over-bottom, .drag-over-inside").forEach((el) => {
                        if (!extTarget || el !== extTarget.row) {
                            el.classList.remove("drag-over-top", "drag-over-bottom", "drag-over-inside");
                        }
                    });
                    if (extTarget && extTarget.row) {
                        extTarget.row.classList.remove("drag-over-top", "drag-over-bottom");
                        extTarget.row.classList.add("drag-over-inside");
                    }
                }
                return;
            }

            refreshOutboundDragActive();
            e.preventDefault();
            e.stopPropagation();
            if (e.dataTransfer) e.dataTransfer.dropEffect = "move";

            const action = resolveTreeDropAction(e);
            dom.folderTree.querySelectorAll(".drag-over-top, .drag-over-bottom, .drag-over-inside").forEach((el) => {
                if (!action || el !== action.row) {
                    el.classList.remove("drag-over-top", "drag-over-bottom", "drag-over-inside");
                }
            });

            if (action && action.row) {
                if (action.mode === "reparent-into") {
                    action.row.classList.remove("drag-over-top", "drag-over-bottom");
                    action.row.classList.add("drag-over-inside");
                } else {
                    action.row.classList.remove("drag-over-inside");
                    action.row.classList.toggle("drag-over-top", !action.insertAfter);
                    action.row.classList.toggle("drag-over-bottom", Boolean(action.insertAfter));
                }
            }
        });

        dom.folderTree.addEventListener("dragleave", (e) => {
            if (!e.relatedTarget || !dom.folderTree.contains(e.relatedTarget)) {
                clearTreeDragIndicators();
            }
        });

        dom.folderTree.addEventListener("drop", (e) => {
            const isGridDrag = Boolean(panel.drag.activeGridDragAssets && panel.drag.activeGridDragAssets.length > 0);
            if (!panel.drag.dragSourceInfo && !isGridDrag) {
                if (panel.drop.isExternalOsFileDrag(e) || panel.drop.isPremiereTimelineDrag(e)) {
                    e.preventDefault();
                    e.stopPropagation();
                    const extTarget = resolveExternalSidebarDropTarget(e);
                    clearTreeDragIndicators();
                    if (dom.dropOverlay) dom.dropOverlay.classList.add("hidden");
                    const fallbackCatId = "cat_mylibrary";
                    const targetCatId = extTarget ? extTarget.targetCatId : fallbackCatId;
                    const targetFolderKey = extTarget ? extTarget.targetFolderKey : null;
                    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                        const droppedPaths = [];
                        for (let i = 0; i < e.dataTransfer.files.length; i++) {
                            const f = e.dataTransfer.files[i];
                            if (f && f.path) droppedPaths.push(f.path);
                        }
                        if (droppedPaths.length > 0) {
                            importBatchPathsToTarget(droppedPaths, targetCatId, targetFolderKey);
                        }
                    } else if (panel.drop.isPremiereTimelineDrag(e)) {
                        panel.drop.saveSelectedTimelineElementToTarget(targetCatId, targetFolderKey);
                    }
                }
                return;
            }

            e.preventDefault();
            e.stopPropagation();

            const action = resolveTreeDropAction(e);
            if (action) {
                if (action.mode === "reorder-category" && panel.drag.dragSourceInfo) {
                    const { targetId, insertAfter } = action;
                    if (targetId && targetId !== panel.drag.dragSourceInfo.id) {
                        const fromIdx = state.categories.findIndex((c) => c.id === panel.drag.dragSourceInfo.id);
                        if (fromIdx !== -1) {
                            const [moved] = state.categories.splice(fromIdx, 1);
                            let toIdx = state.categories.findIndex((c) => c.id === targetId);
                            if (toIdx !== -1) {
                                if (insertAfter) toIdx++;
                                state.categories.splice(toIdx, 0, moved);
                                state.categoryOrder = state.categories.map((c) => c.id);
                                if (!state.customSubdirOrder) state.customSubdirOrder = {};
                                state.customSubdirOrder["categories"] = true;
                                saveConfig();
                                renderFolderTree();
                            }
                        }
                    }
                } else if (action.mode === "reparent-into" || action.mode === "reparent-sibling") {
                    let itemsToMove = [];
                    if (panel.drag.dragSourceInfo && Array.isArray(panel.drag.dragSourceInfo.items) && panel.drag.dragSourceInfo.items.length > 0) {
                        itemsToMove = panel.drag.dragSourceInfo.items;
                    } else if (isGridDrag) {
                        itemsToMove = panel.drag.activeGridDragAssets.map((asset) => ({
                            type: "grid-file",
                            filePath: asset.path,
                            id: asset.path,
                            categoryId: asset.categoryId,
                            parent: asset.isDirectCategoryFile ? asset.categoryId : (asset.categoryId + "::" + asset.folderPath),
                            nodeKey: asset.isDirectCategoryFile
                                ? (asset.categoryId + "::file::" + asset.path)
                                : (asset.categoryId + "::" + asset.folderPath + "::file::" + asset.path)
                        }));
                    }

                    // If reordering physical subfolders within the exact same physical parent directory
                    const isSamePhysicalParentReorder = Boolean(
                        action.mode === "reparent-sibling" &&
                        itemsToMove.length === 1 &&
                        itemsToMove[0].type === "sub-folder" &&
                        action.destFolderKey &&
                        itemsToMove[0].parent === action.destFolderKey &&
                        state.folderTreeMap &&
                        state.folderTreeMap.has(action.destFolderKey)
                    );

                    if (isSamePhysicalParentReorder) {
                        const parentNode = state.folderTreeMap.get(action.destFolderKey);
                        if (parentNode && Array.isArray(parentNode.childrenDirs)) {
                            const arr = parentNode.childrenDirs;
                            const fromIdx = arr.indexOf(itemsToMove[0].id);
                            if (fromIdx !== -1) {
                                const [moved] = arr.splice(fromIdx, 1);
                                let toIdx = arr.indexOf(action.insertBeforeId);
                                if (toIdx !== -1) {
                                    if (action.insertAfter) toIdx++;
                                    arr.splice(toIdx, 0, moved);
                                    if (!state.customSubdirOrder) state.customSubdirOrder = {};
                                    state.customSubdirOrder[action.destFolderKey] = arr.slice();
                                    saveConfig();
                                    renderFolderTree();
                                }
                            }
                        }
                    } else {
                        reparentTreeNodesToTarget(
                            itemsToMove,
                            action.destCategoryId,
                            action.destFolderKey,
                            action.mode === "reparent-sibling" ? action.insertBeforeId : null,
                            action.mode === "reparent-sibling" ? Boolean(action.insertAfter) : false
                        );
                    }
                }
            }

            clearTreeDragIndicators();
            finishInternalDrop();
        });

        dom.folderTree.addEventListener("dragend", (e) => {
            clearTreeDragIndicators();
            cleanupFloatingDragGhost();
            handleTimelineProxyDragEnd(e);
            panel.drag.endTreeDrag();
            scheduleOutboundDragEnd();
        });
    }

    return { bindTreeDrop };
};
