"use strict";
window.SCPanelFactories.tree = function createTree(panel) {
    const { path } = panel.environment;
    const { ICONS, getNativePremiereIcon } = panel.icons;
    const { state } = panel.model;
    const { dom } = panel;
    const { normWatchPath } = panel.catalog;
    const { escapeHtml, escapeAttr } = panel.ui;
    const { syncScrollbarState } = panel.grid;

    // ================= LEFT TREE RENDERING (WITH FOCUS FOLDER, COLOR LABELS, DRAG-REORDER & FILE HIERARCHY) =================
    function getEffectiveNodeColor(nodeId, inheritedColor) {
        const own = state.nodeLabels && state.nodeLabels[nodeId];
        if (own && own !== "none") return own;
        return inheritedColor || "none";
    }

    function getFolderEffectiveColor(key) {
        const seen = new Set();
        while (key && !seen.has(key)) {
            const color = getEffectiveNodeColor(key, "none");
            if (color !== "none") return color;
            seen.add(key);
            key = state.folderTreeMap.get(key)?.parentNodeKey;
        }
        return "none";
    }

    function getAssetEffectiveColor(asset) {
        if (!asset) return "none";
        const catColor = getEffectiveNodeColor(asset.categoryId, "none");
        if (asset.isDirectCategoryFile) {
            const fileKey = asset.categoryId + "::file::" + asset.path;
            return getEffectiveNodeColor(fileKey, catColor);
        }
        // Walk ancestorNodeKeys when available (covers virtual parents like Asset Pack > SFX > Essential Sound Effects)
        let color = catColor;
        if (Array.isArray(asset.ancestorNodeKeys) && asset.ancestorNodeKeys.length > 0) {
            for (let i = 0; i < asset.ancestorNodeKeys.length; i++) {
                color = getEffectiveNodeColor(asset.ancestorNodeKeys[i], color);
            }
        } else if (asset.rootPath) {
            const rootKey = asset.categoryId + "::" + asset.rootPath;
            color = getEffectiveNodeColor(rootKey, color);
            if (asset.folderPath && asset.folderPath.length > asset.rootPath.length) {
                const relParts = asset.folderPath.slice(asset.rootPath.length).replace(/^\\+/, "").split("\\").filter(Boolean);
                let curPath = asset.rootPath;
                for (const part of relParts) {
                    curPath = curPath + "\\" + part;
                    color = getEffectiveNodeColor(asset.categoryId + "::" + curPath, color);
                }
            }
        }
        const fileKey = asset.categoryId + "::" + asset.folderPath + "::file::" + asset.path;
        return getEffectiveNodeColor(fileKey, color);
    }

    function subtreeMatchesLabelFilter(categoryId, folderPath, inheritedColor, memo = null, visited = null) {
        if (!state.filterLabelColors || state.filterLabelColors.size === 0) return true;
        const nodeKey = categoryId + "::" + folderPath;
        const nodeKeyLow = nodeKey.toLowerCase();
        if (visited && visited.has(nodeKeyLow)) return false;
        const memoKey = memo ? (nodeKey + "|" + (inheritedColor || "none")) : "";
        if (memo && memo.has(memoKey)) return memo.get(memoKey);
        const nextVisited = new Set(visited || []);
        nextVisited.add(nodeKeyLow);
        const effColor = getEffectiveNodeColor(nodeKey, inheritedColor);
        let matched = false;
        if (state.filterLabelColors.has(effColor)) {
            matched = true;
        } else {
            const info = state.folderTreeMap.get(nodeKey);
            if (info) {
                if (info.childrenDirs) {
                    for (const subDir of info.childrenDirs) {
                        if (subtreeMatchesLabelFilter(categoryId, subDir, effColor, memo, nextVisited)) {
                            matched = true;
                            break;
                        }
                    }
                }
                if (!matched && info.files) {
                    for (const f of info.files) {
                        const fk = nodeKey + "::file::" + f.path;
                        const fc = getEffectiveNodeColor(fk, effColor);
                        if (state.filterLabelColors.has(fc)) {
                            matched = true;
                            break;
                        }
                    }
                }
            }
        }
        if (memo) memo.set(memoKey, matched);
        return matched;
    }

    function categoryMatchesLabelFilter(cat, memo = null) {
        if (!state.filterLabelColors || state.filterLabelColors.size === 0) return true;
        const catColor = getEffectiveNodeColor(cat.id, "none");
        if (state.filterLabelColors.has(catColor)) return true;
        for (const rf of cat.folders) {
            if (subtreeMatchesLabelFilter(cat.id, rf.path, catColor, memo)) return true;
        }
        for (const df of (cat._directFileAssets || [])) {
            const fk = cat.id + "::file::" + df.path;
            if (state.filterLabelColors.has(getEffectiveNodeColor(fk, catColor))) return true;
        }
        return false;
    }

    function renderAddFolderRowHtml(categoryId, offsetDepth) {
        const padLeft = 29 + (offsetDepth || 0) * 20;
        return `
            <div class="tree-view-row add-folder-item" data-add-to-category="${escapeAttr(categoryId)}">
                <div class="add-folder-item__content" style="padding-left: ${padLeft}px;">
                    <div class="add-folder-item__icon"><span class="icon">${ICONS.folderAdd}</span></div>
                    <div class="add-folder-item__label">Add Folder</div>
                </div>
            </div>
        `;
    }

    function isTreeRowSelected(nodeKey) {
        if (state.selectedFolderIds && state.selectedFolderIds.has(nodeKey)) return true;
        if (state.selectedNodeIds && state.selectedNodeIds.has(nodeKey)) return true;
        if (state.selectedTreeFileKey && state.selectedTreeFileKey === nodeKey) return true;
        if (!state.selectedTreeFileKey && (!state.selectedFolderIds || state.selectedFolderIds.size === 0) && state.selectedNodeId === nodeKey) return true;
        return false;
    }

    function renderInlineLabelOrInputHtml(nodeKey, displayName) {
        if (state.editingNodeKey === nodeKey) {
            return `<input type="text" class="tree-inline-rename-input" data-inline-rename-key="${escapeAttr(nodeKey)}" value="${escapeAttr(displayName)}" spellcheck="false" />`;
        }
        return `<span class="tree-view-item__label">${escapeHtml(displayName)}</span>`;
    }

    const TREE_ROW_H_ROOT = 25;
    const TREE_ROW_H_NORMAL = 25;
    const TREE_VIRTUAL_OVERSCAN = 10;
    let virtualTreeRows = [];
    let virtualTreeTotalHeight = 0;
    let lastVirtualTreeRangeKey = "";

    function findVirtualTreeRowIndexForOffset(y) {
        let lo = 0;
        let hi = virtualTreeRows.length - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const r = virtualTreeRows[mid];
            if (r.top + r.height <= y) lo = mid + 1;
            else if (r.top > y) hi = mid - 1;
            else return mid;
        }
        return Math.max(0, Math.min(virtualTreeRows.length - 1, lo));
    }

    function renderVisibleTreeWindow(force = false) {
        if (!dom.folderTree) return;
        const total = virtualTreeRows.length;
        if (total === 0) {
            if (force || lastVirtualTreeRangeKey !== "empty") {
                lastVirtualTreeRangeKey = "empty";
                dom.folderTree.innerHTML = "";
                syncScrollbarState();
            }
            return;
        }

        if (force && state.editingNodeKey) {
            const editIdx = virtualTreeRows.findIndex((r) => r.nodeKey === state.editingNodeKey);
            if (editIdx >= 0) {
                const er = virtualTreeRows[editIdx];
                const vh = dom.folderTree.clientHeight || 400;
                if (er.top < dom.folderTree.scrollTop || er.top + er.height > dom.folderTree.scrollTop + vh) {
                    dom.folderTree.scrollTop = Math.max(0, er.top - Math.floor(vh / 2));
                }
            }
        }

        const scrollTop = Math.max(0, dom.folderTree.scrollTop || 0);
        const viewH = Math.max(TREE_ROW_H_NORMAL, dom.folderTree.clientHeight || 600);
        const firstVis = findVirtualTreeRowIndexForOffset(scrollTop);
        const lastVis = findVirtualTreeRowIndexForOffset(scrollTop + viewH);
        const startIdx = Math.max(0, firstVis - TREE_VIRTUAL_OVERSCAN);
        const endIdx = Math.min(total - 1, lastVis + TREE_VIRTUAL_OVERSCAN);
        const rangeKey = `${startIdx}:${endIdx}:${total}:${state.editingNodeKey || ""}`;
        if (!force && rangeKey === lastVirtualTreeRangeKey) return;
        lastVirtualTreeRangeKey = rangeKey;

        const topPad = startIdx > 0 ? virtualTreeRows[startIdx].top : 0;
        const lastRow = virtualTreeRows[endIdx];
        const bottomPad = endIdx < total - 1 ? Math.max(0, virtualTreeTotalHeight - (lastRow.top + lastRow.height)) : 0;

        const parts = [];
        if (topPad > 0) parts.push(`<div class="tree-virtual-spacer" style="height:${topPad}px"></div>`);
        for (let i = startIdx; i <= endIdx; i++) {
            parts.push(virtualTreeRows[i].renderHtml());
        }
        if (bottomPad > 0) parts.push(`<div class="tree-virtual-spacer" style="height:${bottomPad}px"></div>`);

        dom.folderTree.innerHTML = parts.join("");
        if (state.editingNodeKey) panel.rename.bindActiveInlineRenameInput();
        syncScrollbarState();
    }

    function renderDirectCategoryFilesHtml(cat, offsetDepth, inheritedColor, rowsOut, q = getTreeSearchQuery()) {
        const directFiles = cat._directFileAssets || [];
        const fileIndentPx = 29 + (offsetDepth || 0) * 20;
        const hasLabelFilter = state.filterLabelColors && state.filterLabelColors.size > 0;
        for (let i = 0; i < directFiles.length; i++) {
            const fileAsset = directFiles[i];
            if (!fileMatchesTreeSearch(fileAsset, q)) continue;
            const fileKey = cat.id + "::file::" + fileAsset.path;
            const effColor = getEffectiveNodeColor(fileKey, inheritedColor);
            if (hasLabelFilter && !state.filterLabelColors.has(effColor)) continue;
            rowsOut.push({
                nodeKey: fileKey,
                dragType: "tree-file",
                height: TREE_ROW_H_NORMAL,
                top: 0,
                renderHtml: () => {
                    const isFileSelected = isTreeRowSelected(fileKey);
                    const isStarred = state.favorites.has(fileAsset.normPath);
                    const isEditing = state.editingNodeKey === fileKey;
                    return `
                <div class="tree-view-row tree-file-row ${isFileSelected ? "tree-view-item_selected" : ""}"
                     draggable="${isEditing ? "false" : "true"}"
                     data-drag-type="tree-file"
                     data-drag-parent="${escapeAttr(cat.id)}"
                     data-drag-id="${escapeAttr(fileAsset.path)}"
                     data-node-key="${escapeAttr(fileKey)}"
                     data-color="${escapeAttr(effColor)}"
                     data-tree-file-key="${escapeAttr(fileKey)}"
                     data-tree-file-path="${escapeAttr(fileAsset.path)}"
                     data-category-id="${escapeAttr(cat.id)}"
                     data-is-direct-file="1"
                     data-parent-node="${escapeAttr(cat.id)}">
                    <div class="item-color-overlay ${isFileSelected ? "item-color-overlay_selected" : ""}" data-color="${escapeAttr(effColor)}"></div>
                    <button class="tree-view-item__favorite ${isStarred ? "active" : ""}"
                            data-tree-fav="${escapeAttr(fileAsset.normPath)}">
                        <span class="icon">${ICONS.star}</span>
                    </button>
                    <div class="tree-view-item__content" style="padding-left: ${fileIndentPx}px;">
                        <span class="tree-view-item__icon"${(fileAsset.type === "audio" && effColor && effColor !== "none") ? ` data-audio-label="${escapeAttr(effColor)}"` : ""}><span class="icon">${getNativePremiereIcon(fileAsset.type, fileAsset)}</span></span>
                        ${renderInlineLabelOrInputHtml(fileKey, fileAsset.name)}
                        <button class="tree-view-item-btn" data-file-menu="${escapeAttr(fileAsset.path)}" data-file-key="${escapeAttr(fileKey)}" data-category-id="${escapeAttr(cat.id)}" data-is-direct-file="1">
                            <span class="icon">${ICONS.meatballs}</span>
                        </button>
                    </div>
                </div>
            `;
                }
            });
        }
    }

    function getFocusBreadcrumbLabel(focusedNodeId) {
        if (!focusedNodeId) return "";
        if (!focusedNodeId.includes("::")) {
            const cat = state.categories.find((c) => c.id === focusedNodeId);
            return cat ? cat.name : focusedNodeId;
        }
        const parts = focusedNodeId.split("::");
        const catId = parts[0];
        const targetPath = parts.slice(1).join("::");
        const cat = state.categories.find((c) => c.id === catId);
        const catName = cat ? cat.name : "Library";
        const info = state.folderTreeMap.get(focusedNodeId);
        const rootFolder = cat && cat.folders.find((f) => targetPath.toLowerCase().startsWith(f.path.toLowerCase()));
        if (!rootFolder) return catName + " / " + ((info && info.name) || (path ? path.basename(targetPath) : targetPath));
        if (rootFolder.path.toLowerCase() === targetPath.toLowerCase()) {
            return catName + " / " + ((info && info.name) || rootFolder.name);
        }
        const rel = targetPath.slice(rootFolder.path.length).replace(/^\\+/, "").split("\\");
        return [catName, rootFolder.name, ...rel].join(" / ");
    }

    let watchedRootStatusMap = new Map();
    function refreshWatchedRootStatusMap() {
        watchedRootStatusMap = new Map();
        if (!panel.watcher.watcherManager || typeof panel.watcher.watcherManager.getStatusSnapshot !== "function") return;
        const snap = panel.watcher.watcherManager.getStatusSnapshot();
        const roots = (snap && Array.isArray(snap.browseRoots)) ? snap.browseRoots : [];
        for (let i = 0; i < roots.length; i++) {
            const entry = roots[i];
            if (!entry || !entry.path) continue;
            const norm = normWatchPath(entry.path);
            if (norm) watchedRootStatusMap.set(norm, entry);
        }
    }

    function clearTreeDragIndicators() {
        dom.folderTree.querySelectorAll(".drag-over-top, .drag-over-bottom, .drag-over-inside, .dragging-row").forEach((el) => {
            el.classList.remove("drag-over-top", "drag-over-bottom", "drag-over-inside", "dragging-row");
        });
    }

    function renderFolderTree() {
        refreshWatchedRootStatusMap();
        const rows = [];
        const q = getTreeSearchQuery();
        const searchMemo = q.length > 0 ? new Map() : null;
        const hasLabelFilter = state.filterLabelColors && state.filterLabelColors.size > 0;
        const labelMemo = hasLabelFilter ? new Map() : null;

        // If Focus Folder mode is active (Matches Animation Composer Screenshot 2)
        if (state.focusedNodeId) {
            const fId = state.focusedNodeId;
            const isCatFocus = !fId.includes("::");
            const catId = isCatFocus ? fId : fId.split("::")[0];
            const cat = state.categories.find((c) => c.id === catId);
            if (!cat || (!isCatFocus && !state.folderTreeMap.has(fId))) {
                state.focusedNodeId = null;
            } else {
                const catColor = getEffectiveNodeColor(catId, "none");
                const focusColor = isCatFocus ? catColor : getEffectiveNodeColor(fId, catColor);
                const label = getFocusBreadcrumbLabel(fId);

                rows.push({
                    nodeKey: fId,
                    dragType: "focus-header",
                    height: TREE_ROW_H_NORMAL,
                    top: 0,
                    renderHtml: () => {
                        const isSelected = isTreeRowSelected(fId);
                        return `
                    <div class="tree-view-row focus-folder-item ${isSelected ? "focus-folder-item_selected tree-view-item_selected" : ""}"
                         data-node-key="${escapeAttr(fId)}"
                         data-color="${escapeAttr(focusColor)}"
                         data-select-node="${escapeAttr(fId)}"
                         data-is-focus-header="1"
                         data-category-id="${escapeAttr(catId)}"
                         ${!isCatFocus ? `data-folder-path="${escapeAttr(fId.split("::").slice(1).join("::"))}"` : ""}>
                        <div class="item-color-overlay ${isSelected ? "item-color-overlay_selected" : ""}" data-color="${escapeAttr(focusColor)}"></div>
                        <div class="focus-folder-item__content">
                            <button class="focus-folder-item__button" data-unfocus-folder="1">
                                <span class="icon">${ICONS.folderLevelUp}</span>
                            </button>
                            <div class="focus-folder-item__label">${escapeHtml(label)}</div>
                            <button class="tree-view-item-btn"
                                    ${isCatFocus
                                        ? `data-category-menu="${escapeAttr(catId)}"`
                                        : `data-folder-menu="${escapeAttr(fId)}" data-folder-path="${escapeAttr(fId.split("::").slice(1).join("::"))}" data-category-id="${escapeAttr(catId)}" data-is-root="0"`}>
                                <span class="icon">${ICONS.meatballs}</span>
                            </button>
                        </div>
                    </div>
                `;
                    }
                });

                if (isCatFocus && cat) {
                    for (const rootFolder of cat.folders) {
                        renderFolderSubtreeHtml(cat.id, rootFolder.path, 0, rows, true, focusColor, cat.id, q, searchMemo, labelMemo);
                    }
                    renderDirectCategoryFilesHtml(cat, 0, focusColor, rows, q);
                    if (cat.id === "cat_mylibrary") {
                        rows.push({
                            nodeKey: null,
                            dragType: "add-folder",
                            height: TREE_ROW_H_NORMAL,
                            top: 0,
                            renderHtml: () => renderAddFolderRowHtml(cat.id, 0)
                        });
                    }
                } else {
                    const folderPath = fId.split("::").slice(1).join("::");
                    const info = state.folderTreeMap.get(fId);
                    if (info) {
                        if (info.childrenDirs) {
                            for (const subDir of info.childrenDirs) {
                                renderFolderSubtreeHtml(catId, subDir, 0, rows, false, focusColor, fId, q, searchMemo, labelMemo);
                            }
                        }
                        if (info.files && info.files.length > 0) {
                            renderFolderFilesListHtml(fId, info.files, 0, focusColor, rows, q);
                        }
                    } else if (folderPath) {
                        renderFolderSubtreeHtml(catId, folderPath, 0, rows, false, focusColor, fId, q, searchMemo, labelMemo);
                    }
                }

                let y = 0;
                for (let i = 0; i < rows.length; i++) {
                    rows[i].top = y;
                    y += rows[i].height;
                }
                virtualTreeRows = rows;
                virtualTreeTotalHeight = y;
                renderVisibleTreeWindow(true);
                return;
            }
        }

        // Standard Full Tree View
        const searching = q.length > 0;
        for (const cat of state.categories) {
            if (hasLabelFilter && !categoryMatchesLabelFilter(cat, labelMemo)) continue;
            if (searching && !categoryHasSearchMatch(cat, q, searchMemo)) continue;
            const isExpanded = searching || state.expandedIds.has(cat.id);
            const catColor = getEffectiveNodeColor(cat.id, "none");
            const canDragCat = window.SCCategoryTreeState
                ? window.SCCategoryTreeState.canDragCategory(cat)
                : true;

            rows.push({
                nodeKey: cat.id,
                dragType: "category",
                height: TREE_ROW_H_ROOT,
                top: 0,
                renderHtml: () => {
                    const isSelected = isTreeRowSelected(cat.id);
                    const isEditing = state.editingNodeKey === cat.id;
                    return `
                <div class="tree-view-row tree-view-item_root-item ${isSelected ? "tree-view-item_selected" : ""}"
                     draggable="${isEditing || !canDragCat ? "false" : "true"}"
                     data-node-key="${escapeAttr(cat.id)}"
                     data-drag-type="category"
                     data-drag-id="${escapeAttr(cat.id)}"
                     data-color="${escapeAttr(catColor)}"
                     data-select-node="${escapeAttr(cat.id)}"
                     data-category-id="${escapeAttr(cat.id)}">
                    <div class="item-color-overlay ${isSelected ? "item-color-overlay_selected" : ""}" data-color="${escapeAttr(catColor)}"></div>
                    <div class="tree-view-item__content">
                        <span class="tree-view-item__expand" data-toggle-expand="${escapeAttr(cat.id)}">
                            <span class="icon">${isExpanded ? ICONS.chevronDown : ICONS.chevronRight}</span>
                        </span>
                        ${renderInlineLabelOrInputHtml(cat.id, cat.name)}
                        <button class="tree-view-item-btn" data-category-menu="${escapeAttr(cat.id)}">
                            <span class="icon">${ICONS.meatballs}</span>
                        </button>
                    </div>
                </div>
            `;
                }
            });

            if (isExpanded) {
                for (const rootFolder of cat.folders) {
                    renderFolderSubtreeHtml(cat.id, rootFolder.path, 0, rows, true, catColor, cat.id, q, searchMemo, labelMemo);
                }
                renderDirectCategoryFilesHtml(cat, 0, catColor, rows, q);
                if (cat.id === "cat_mylibrary" && !searching) {
                    rows.push({
                        nodeKey: null,
                        dragType: "add-folder",
                        height: TREE_ROW_H_NORMAL,
                        top: 0,
                        renderHtml: () => renderAddFolderRowHtml(cat.id, 0)
                    });
                }
            }
        }

        let y = 0;
        for (let i = 0; i < rows.length; i++) {
            rows[i].top = y;
            y += rows[i].height;
        }
        virtualTreeRows = rows;
        virtualTreeTotalHeight = y;
        renderVisibleTreeWindow(true);
    }

    // ----- Tree search filtering (matches Animation Composer: tree shows only matching files & their folders) -----
    function getAssetNameLower(asset) {
        if (!asset) return "";
        if (asset._nameLower === undefined) {
            asset._nameLower = String(asset.name || "").toLowerCase();
        }
        return asset._nameLower;
    }

    function getAssetRootNameLower(asset) {
        if (!asset) return "";
        if (asset._rootNameLower === undefined) {
            asset._rootNameLower = String(asset.rootName || "").toLowerCase();
        }
        return asset._rootNameLower;
    }

    function getTreeSearchQuery() {
        return (state.searchQuery || "").trim().toLowerCase();
    }

    function fileMatchesTreeSearch(fileAsset, q = getTreeSearchQuery()) {
        if (!q) return true;
        return getAssetNameLower(fileAsset).includes(q);
    }

    function subtreeHasSearchMatch(nodeKey, depthGuard = 0, q = getTreeSearchQuery(), memo = null) {
        if (depthGuard > 64) return false;
        if (memo && memo.has(nodeKey)) return memo.get(nodeKey);
        const info = state.folderTreeMap.get(nodeKey);
        let matched = false;
        if (info) {
            if (info.files && info.files.some((f) => fileMatchesTreeSearch(f, q))) {
                matched = true;
            } else if (info.childrenDirs) {
                const catId = nodeKey.split("::")[0];
                for (const subDir of info.childrenDirs) {
                    if (subtreeHasSearchMatch(catId + "::" + subDir, depthGuard + 1, q, memo)) {
                        matched = true;
                        break;
                    }
                }
            }
        }
        if (memo) memo.set(nodeKey, matched);
        return matched;
    }

    function categoryHasSearchMatch(cat, q = getTreeSearchQuery(), memo = null) {
        for (const rf of cat.folders) {
            if (subtreeHasSearchMatch(cat.id + "::" + rf.path, 0, q, memo)) return true;
        }
        return (cat._directFileAssets || []).some((f) => fileMatchesTreeSearch(f, q));
    }

    function renderFolderFilesListHtml(nodeKey, files, depth, inheritedColor, rowsOut, q = getTreeSearchQuery()) {
        const fileIndentPx = 29 + depth * 20;
        const hasLabelFilter = state.filterLabelColors && state.filterLabelColors.size > 0;
        for (let i = 0; i < files.length; i++) {
            const fileAsset = files[i];
            if (!fileMatchesTreeSearch(fileAsset, q)) continue;
            const fileKey = nodeKey + "::file::" + fileAsset.path;
            const effColor = getEffectiveNodeColor(fileKey, inheritedColor);
            if (hasLabelFilter && !state.filterLabelColors.has(effColor)) continue;
            rowsOut.push({
                nodeKey: fileKey,
                dragType: "tree-file",
                height: TREE_ROW_H_NORMAL,
                top: 0,
                renderHtml: () => {
                    const isFileSelected = isTreeRowSelected(fileKey);
                    const isStarred = state.favorites.has(fileAsset.normPath);
                    const isEditing = state.editingNodeKey === fileKey;
                    return `
                <div class="tree-view-row tree-file-row ${isFileSelected ? "tree-view-item_selected" : ""}"
                     draggable="${isEditing ? "false" : "true"}"
                     data-drag-type="tree-file"
                     data-drag-parent="${escapeAttr(nodeKey)}"
                     data-drag-id="${escapeAttr(fileAsset.path)}"
                     data-node-key="${escapeAttr(fileKey)}"
                     data-color="${escapeAttr(effColor)}"
                     data-tree-file-key="${escapeAttr(fileKey)}"
                     data-tree-file-path="${escapeAttr(fileAsset.path)}"
                     data-category-id="${escapeAttr(fileAsset.categoryId || "")}"
                     data-parent-node="${escapeAttr(nodeKey)}">
                    <div class="item-color-overlay ${isFileSelected ? "item-color-overlay_selected" : ""}" data-color="${escapeAttr(effColor)}"></div>
                    <button class="tree-view-item__favorite ${isStarred ? "active" : ""}"
                            data-tree-fav="${escapeAttr(fileAsset.normPath)}">
                        <span class="icon">${ICONS.star}</span>
                    </button>
                    <div class="tree-view-item__content" style="padding-left: ${fileIndentPx}px;">
                        <span class="tree-view-item__icon"${(fileAsset.type === "audio" && effColor && effColor !== "none") ? ` data-audio-label="${escapeAttr(effColor)}"` : ""}><span class="icon">${getNativePremiereIcon(fileAsset.type, fileAsset)}</span></span>
                        ${renderInlineLabelOrInputHtml(fileKey, fileAsset.name)}
                        <button class="tree-view-item-btn" data-file-menu="${escapeAttr(fileAsset.path)}" data-file-key="${escapeAttr(fileKey)}" data-parent-node="${escapeAttr(nodeKey)}" data-category-id="${escapeAttr(fileAsset.categoryId || "")}">
                            <span class="icon">${ICONS.meatballs}</span>
                        </button>
                    </div>
                </div>
            `;
                }
            });
        }
    }

    function renderFolderSubtreeHtml(categoryId, folderPath, depth, rowsOut, isRootFolder, inheritedColor, parentNodeKey, q = getTreeSearchQuery(), searchMemo = null, labelMemo = null, visited = null) {
        if (depth > 48) return;
        const nodeKey = categoryId + "::" + folderPath;
        const nodeKeyLow = nodeKey.toLowerCase();
        if (visited && visited.has(nodeKeyLow)) return;
        const info = state.folderTreeMap.get(nodeKey);
        if (!info) return;
        const nextVisited = new Set(visited || []);
        nextVisited.add(nodeKeyLow);

        const hasLabelFilter = state.filterLabelColors && state.filterLabelColors.size > 0;
        if (hasLabelFilter && !subtreeMatchesLabelFilter(categoryId, folderPath, inheritedColor, labelMemo)) return;
        const searching = q.length > 0;
        if (searching && !subtreeHasSearchMatch(nodeKey, 0, q, searchMemo)) return;

        const hasSubdirs = info.childrenDirs && info.childrenDirs.length > 0;
        const hasFiles = info.files && info.files.length > 0;
        const isExpandable = hasSubdirs || hasFiles;
        const isExpanded = searching || state.expandedIds.has(nodeKey);
        const offsetPx = 5 + depth * 20;
        const effColor = getEffectiveNodeColor(nodeKey, inheritedColor);

        rowsOut.push({
            nodeKey,
            dragType: isRootFolder ? "root-folder" : "sub-folder",
            height: TREE_ROW_H_NORMAL,
            top: 0,
            renderHtml: () => {
                const isSelected = isTreeRowSelected(nodeKey);
                const isEditing = state.editingNodeKey === nodeKey;
                const watchInfo = (!info.isVirtual && !String(categoryId).startsWith("cat_ap_"))
                    ? watchedRootStatusMap.get(normWatchPath(folderPath))
                    : null;
                const watchStatus = watchInfo ? watchInfo.status : "";
                const showWatchedIcon = watchStatus === "watching" || watchStatus === "offline" || watchStatus === "error";
                const isWatchOffline = watchStatus === "offline" || watchStatus === "error";
                const folderIconSvg = showWatchedIcon ? ICONS.folderWatched : ICONS.folder;
                const folderIconTitle = showWatchedIcon
                    ? (isWatchOffline ? (watchInfo.lastError || "Watched folder offline") : "Auto-watched by Watcher")
                    : "";
                return `
            <div class="tree-view-row ${isSelected ? "tree-view-item_selected" : ""}"
                 draggable="${isEditing ? "false" : "true"}"
                 data-node-key="${escapeAttr(nodeKey)}"
                 data-drag-type="${isRootFolder ? "root-folder" : "sub-folder"}"
                 data-drag-parent="${escapeAttr(parentNodeKey || categoryId)}"
                 data-drag-id="${escapeAttr(folderPath)}"
                 data-color="${escapeAttr(effColor)}"
                 data-select-node="${escapeAttr(nodeKey)}"
                 data-folder-path="${escapeAttr(folderPath)}"
                 data-category-id="${escapeAttr(categoryId)}"
                 data-is-root="${isRootFolder ? "1" : "0"}">
                <div class="item-color-overlay ${isSelected ? "item-color-overlay_selected" : ""}" data-color="${escapeAttr(effColor)}"></div>
                <div class="tree-view-item__content" style="padding-left: ${offsetPx}px;">
                    <span class="tree-view-item__expand ${isExpandable ? "" : "invisible"}" data-toggle-expand="${escapeAttr(nodeKey)}">
                        <span class="icon">${isExpanded ? ICONS.chevronDown : ICONS.chevronRight}</span>
                    </span>
                    <span class="tree-view-item__icon${isWatchOffline ? " is-watch-offline" : ""}"${folderIconTitle ? ` title="${escapeAttr(folderIconTitle)}"` : ""}><span class="icon">${folderIconSvg}</span></span>
                    ${renderInlineLabelOrInputHtml(nodeKey, info.name)}
                    <button class="tree-view-item-btn"
                            data-folder-menu="${escapeAttr(nodeKey)}"
                            data-folder-path="${escapeAttr(folderPath)}"
                            data-parent-node="${escapeAttr(parentNodeKey || categoryId)}"
                            data-category-id="${escapeAttr(categoryId)}"
                            data-is-root="${isRootFolder ? "1" : "0"}">
                        <span class="icon">${ICONS.meatballs}</span>
                    </button>
                </div>
            </div>
        `;
            }
        });

        if (isExpanded) {
            if (hasSubdirs) {
                for (const subDir of info.childrenDirs) {
                    renderFolderSubtreeHtml(categoryId, subDir, depth + 1, rowsOut, false, effColor, nodeKey, q, searchMemo, labelMemo, nextVisited);
                }
            }

            if (hasFiles) {
                renderFolderFilesListHtml(nodeKey, info.files, depth + 1, effColor, rowsOut, q);
            }
        }
    }

    return {
        clearTreeDragIndicators, getAssetEffectiveColor, getFolderEffectiveColor, isTreeRowSelected, renderVisibleTreeWindow, renderFolderTree,
        getAssetNameLower, getAssetRootNameLower,
        get virtualTreeRows() { return virtualTreeRows; }
    };
};
