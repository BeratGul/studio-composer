"use strict";
window.SCPanelFactories.menus = function createMenus(panel) {
    const { hasNode, fs, path, childProcess } = panel.environment;
    const { ICONS } = panel.icons;
    const { LABEL_COLORS, state } = panel.model;
    const { dom } = panel;
    const { syncCustomFormIcons, showToast, escapeAttr } = panel.ui;
    const { isPreinstalledAssetsPath } = panel.templates;
    const { saveConfig } = panel.config;
    const { getKnownAudioMarkerRatio, normalizeSavedAudioInOut, clearAudioMarksForAssets } = panel.marks;
    const { renderFolderTree } = panel.tree;
    const { applyFiltersAndRenderGrid, toggleFavorite } = panel.filter;
    const { promptAddFolder, promptAddFiles, createNewVirtualFolder, createNewCategory } = panel.imports;
    const { deleteSelectedTreeNodes } = panel.removal;
    const { getAssetTreeFileKey } = panel.catalog;
    const { startInlineRename, startInlineCardRename } = panel.rename;
    const { isFolderEffectivelyWatched, setFolderWatched } = panel.watcher;

    // ================= CONTEXT MENUS, PREVIEW RENDERING & COLOR LABELS =================
    function getLabelTargetNodeIds(primaryNodeId) {
        if (!primaryNodeId) return [];
        const activeSet = (state.selectedFolderIds && state.selectedFolderIds.size > 1 && state.selectedFolderIds.has(primaryNodeId))
            ? state.selectedFolderIds
            : state.selectedNodeIds;
        if (activeSet && activeSet.size > 1 && activeSet.has(primaryNodeId)) {
            return Array.from(activeSet);
        }
        return [primaryNodeId];
    }

    function setNodeLabelColor(nodeIdOrIds, colorName) {
        const ids = Array.isArray(nodeIdOrIds) ? nodeIdOrIds.filter(Boolean) : (nodeIdOrIds ? [nodeIdOrIds] : []);
        if (ids.length === 0) return;
        if (!state.nodeLabels) state.nodeLabels = {};
        for (let i = 0; i < ids.length; i++) {
            if (!colorName || colorName === "none") {
                delete state.nodeLabels[ids[i]];
            } else {
                state.nodeLabels[ids[i]] = colorName;
            }
        }
        saveConfig();
        renderFolderTree();
        applyFiltersAndRenderGrid({ preserveScroll: true });
    }

    function clearAllNodeLabels() {
        state.nodeLabels = {};
        saveConfig();
        renderFolderTree();
        applyFiltersAndRenderGrid({ preserveScroll: true });
    }

    function focusFolderNode(nodeId) {
        state.focusedNodeId = nodeId;
        state.selectedNodeId = nodeId;
        state.selectedTreeFileKey = null;
        saveConfig();
        renderFolderTree();
        applyFiltersAndRenderGrid({ preserveScroll: true });
    }

    function unfocusFolderNode() {
        state.focusedNodeId = null;
        saveConfig();
        renderFolderTree();
        applyFiltersAndRenderGrid({ preserveScroll: true });
    }

    function showEditTabMenu(x, y) {
        openContextMenuAt(x, y, [
            {
                label: "Switch Tabs Automatically",
                checked: state.autoSwitchTabs,
                selected: state.autoSwitchTabs,
                action: () => {
                    state.autoSwitchTabs = !state.autoSwitchTabs;
                    if (dom.chkAutoSwitchTabs) dom.chkAutoSwitchTabs.checked = state.autoSwitchTabs;
                    syncCustomFormIcons();
                    saveConfig("prefs");
                }
            }
        ]);
    }

    function showEmptyTreeContextMenu(x, y) {
        const targetCatId = "cat_mylibrary";
        openContextMenuAt(x, y, [
            { label: "Add File(s)", action: () => promptAddFiles(targetCatId, null) },
            { label: "Add Folder(s)", action: () => promptAddFolder(targetCatId, null) },
            { label: "New Folder", action: () => createNewVirtualFolder(targetCatId, null) },
            { divider: true },
            { label: "New Category", action: () => createNewCategory() },
            { divider: true },
            { label: "Clear all labels", action: () => clearAllNodeLabels() }
        ]);
    }

    function getRemoveActionLabel(targetKey, singleType) {
        const activeSet = (state.selectedFolderIds && state.selectedFolderIds.size > 1 && targetKey && state.selectedFolderIds.has(targetKey))
            ? state.selectedFolderIds
            : state.selectedNodeIds;
        if (activeSet && activeSet.size > 1 && targetKey && activeSet.has(targetKey)) {
            return "Remove";
        }
        if (singleType === "file" && targetKey && targetKey.includes("::file::") && state.selectedGridNormPaths && state.selectedGridNormPaths.size > 1) {
            const primaryFilePath = targetKey.split("::file::").slice(1).join("::file::").toLowerCase();
            if (state.selectedGridNormPaths.has(primaryFilePath)) {
                return "Remove";
            }
        }
        return singleType === "category" ? "Remove Category" : singleType === "folder" ? "Remove Folder" : "Remove File";
    }

    function getFocusActionLabel(targetKey, singleType) {
        const verb = state.focusedNodeId === targetKey ? "Unfocus" : "Focus";
        const noun = singleType === "category" ? "Category" : singleType === "folder" ? "Folder" : "Item";
        return `${verb} ${noun}`;
    }

    // Module 3: Folder & Category Context Menu Polish ("Add Folder(s)", remove "Reload All" & "Render Missing Previews")
    function showCategoryContextMenu(x, y, categoryId) {
        const cat = state.categories.find((c) => c.id === categoryId);
        const isAssetPack = Boolean(cat && cat.isAssetPack);
        const isMyLibrary = Boolean(
            categoryId === "cat_mylibrary" ||
            (window.SCCategoryTreeState && window.SCCategoryTreeState.isProtectedCategory(cat || categoryId))
        );
        const canRename = window.SCCategoryTreeState
            ? window.SCCategoryTreeState.canRenameCategory(cat || categoryId)
            : (!isAssetPack && !isMyLibrary);
        const canDelete = window.SCCategoryTreeState
            ? window.SCCategoryTreeState.canDeleteCategory(cat || categoryId)
            : !isMyLibrary;
        const items = [];

        if (!isAssetPack) {
            items.push({ label: "Add File(s)", action: () => promptAddFiles(categoryId, null) });
            items.push({ label: "Add Folder(s)", action: () => promptAddFolder(categoryId, null) });
            items.push({ label: "New Folder", action: () => createNewVirtualFolder(categoryId, null) });
            items.push({ divider: true });
        }

        if (canRename) {
            items.push({ label: "Rename", shortcut: "F2", action: () => startInlineRename(categoryId, false) });
        }
        if (canDelete) {
            items.push({ label: getRemoveActionLabel(categoryId, "category"), shortcut: "DEL", danger: true, action: () => deleteSelectedTreeNodes(categoryId) });
        }
        items.push({ label: "New Category", action: () => createNewCategory() });
        items.push({
            label: getFocusActionLabel(categoryId, "category"),
            action: () => {
                if (state.focusedNodeId === categoryId) unfocusFolderNode();
                else focusFolderNode(categoryId);
            }
        });
        items.push({ divider: true });
        items.push({ labelPickerForNode: categoryId });
        items.push({ label: "Clear all labels", action: () => clearAllNodeLabels() });

        openContextMenuAt(x, y, items);
    }

    // Module 3: Folder Context Menu Polish ("Add Folder(s)", per-folder Watcher toggle, no manual Rescan)
    function showFolderContextMenu(x, y, categoryId, folderPath, isRoot) {
        const nodeKey = categoryId + "::" + folderPath;
        const cat = state.categories.find((c) => c.id === categoryId);
        const isAssetPack = Boolean((cat && cat.isAssetPack) || String(categoryId).startsWith("cat_ap_"));
        const isVirtual = String(folderPath).startsWith("virtual://");
        const items = [];

        if (!isAssetPack) {
            items.push(
                { label: "Add File(s)", action: () => promptAddFiles(categoryId, nodeKey) },
                { divider: true },
                { label: "Rename", shortcut: "F2", action: () => startInlineRename(nodeKey, false) }
            );
        }
        items.push(
            {
                label: getRemoveActionLabel(nodeKey, "folder"),
                shortcut: "DEL",
                danger: true,
                action: () => deleteSelectedTreeNodes(nodeKey)
            },
            {
                label: getFocusActionLabel(nodeKey, "folder"),
                action: () => {
                    if (state.focusedNodeId === nodeKey) unfocusFolderNode();
                    else focusFolderNode(nodeKey);
                }
            }
        );

        if (!isVirtual && !isAssetPack) {
            items.push({ divider: true });
            if (!isPreinstalledAssetsPath(folderPath)) {
                const watched = isFolderEffectivelyWatched(folderPath);
                items.push({
                    label: watched ? "Stop Watching" : "Watch Folder",
                    watchActive: watched,
                    rightIcon: watched ? ICONS.watchEyeOff : ICONS.watchEye,
                    action: () => {
                        setFolderWatched(folderPath, !watched);
                        if (!watched && !state.watchBrowseFolders) {
                            showToast("Watching is paused in Preferences > Watcher");
                        }
                    }
                });
            }
            items.push({ label: "Reveal in Explorer", action: () => revealInExplorer(folderPath) });
        }

        items.push(
            { divider: true },
            { labelPickerForNode: nodeKey }
        );

        openContextMenuAt(x, y, items);
    }

    function showAssetContextMenu(x, y, asset, explicitCatId, isDirectFileOverride, explicitTreeFileKey) {
        const isFav = state.favorites.has(asset.normPath);
        const treeFileKey = getAssetTreeFileKey(asset, explicitCatId, explicitTreeFileKey);

        const items = [];
        if (!asset.isAssetPackItem) {
            items.push({
                label: "Rename",
                shortcut: "F2",
                action: () => {
                    if (explicitTreeFileKey) {
                        startInlineRename(treeFileKey, false);
                    } else {
                        startInlineCardRename(asset, treeFileKey);
                    }
                }
            });
            items.push({
                label: getRemoveActionLabel(treeFileKey, "file"),
                shortcut: "DEL",
                danger: true,
                action: () => deleteSelectedTreeNodes(treeFileKey)
            });
            items.push({ divider: true });
        } else {
            items.push({
                label: getRemoveActionLabel(treeFileKey, "file"),
                shortcut: "DEL",
                danger: true,
                action: () => deleteSelectedTreeNodes(treeFileKey)
            });
            items.push({ divider: true });
        }

        const gridSelectionAssets = (!explicitTreeFileKey && state.selectedGridNormPaths && state.selectedGridNormPaths.has(asset.normPath) && state.selectedGridNormPaths.size > 1)
            ? state.filteredAssets.filter((a) => a && a.type === "audio" && state.selectedGridNormPaths.has(a.normPath))
            : [];
        const targetAudioAssets = gridSelectionAssets.length > 0
            ? gridSelectionAssets
            : (asset.type === "audio" ? [asset] : []);

        let hasAnyMarker = false;
        let hasAnyInOut = false;
        for (let i = 0; i < targetAudioAssets.length; i++) {
            const a = targetAudioAssets[i];
            const isSel = Boolean(state.selectedAsset && state.selectedAsset.normPath === a.normPath);
            if (isSel) {
                if (state.audioMarkerRatio !== null) hasAnyMarker = true;
                if (state.audioInRatio !== null || state.audioOutRatio !== null) hasAnyInOut = true;
            } else {
                if (getKnownAudioMarkerRatio(a) !== null) hasAnyMarker = true;
                const savedRange = normalizeSavedAudioInOut(state.audioInOutMap && state.audioInOutMap[a.normPath]);
                if (savedRange.in !== null || savedRange.out !== null) hasAnyInOut = true;
            }
        }
        if (hasAnyMarker || hasAnyInOut) {
            if (hasAnyMarker) {
                items.push({ label: "Clear Marker", action: () => clearAudioMarksForAssets(targetAudioAssets, { marker: true }) });
            }
            if (hasAnyInOut) {
                items.push({ label: "Clear In and Out", action: () => clearAudioMarksForAssets(targetAudioAssets, { inOut: true }) });
            }
            if (hasAnyMarker && hasAnyInOut) {
                items.push({ label: "Clear All", action: () => clearAudioMarksForAssets(targetAudioAssets, { marker: true, inOut: true }) });
            }
            items.push({ divider: true });
        }

        items.push({ label: isFav ? "Remove from Favorites" : "Add to Favorites", action: () => toggleFavorite(asset.normPath) });
        if (!asset.isAssetPackItem && asset.path) {
            items.push({ label: "Reveal in Explorer", action: () => revealInExplorer(asset.path) });
        }
        openContextMenuAt(x, y, items);
    }

    function openContextMenuAt(x, y, menuItems) {
        dom.contextMenuContent.innerHTML = "";
        for (const item of menuItems) {
            if (item.divider) {
                const sep = document.createElement("div");
                sep.className = "popover-menu-separator";
                dom.contextMenuContent.appendChild(sep);
                continue;
            }
            if (item.labelPickerForNode) {
                const targetNodeId = item.labelPickerForNode;
                const targetNodeIds = getLabelTargetNodeIds(targetNodeId);
                let currentOwnColor = null;
                if (targetNodeIds.length > 0) {
                    const firstColor = (state.nodeLabels && state.nodeLabels[targetNodeIds[0]]) || "none";
                    const allSame = targetNodeIds.every((id) => ((state.nodeLabels && state.nodeLabels[id]) || "none") === firstColor);
                    if (allSame) currentOwnColor = firstColor;
                }
                const labelsRow = document.createElement("div");
                labelsRow.className = "folder-label-menu__labels";

                for (const swatch of LABEL_COLORS) {
                    const swatchBtn = document.createElement("div");
                    swatchBtn.className = "folder-label-menu-item";
                    if (currentOwnColor === swatch.color) {
                        swatchBtn.setAttribute("data-selected", "true");
                    }
                    swatchBtn.innerHTML = `<div class="folder-label-icon" data-color="${escapeAttr(swatch.color)}"></div>`;
                    swatchBtn.addEventListener("click", (e) => {
                        e.stopPropagation();
                        hideContextMenu();
                        setNodeLabelColor(targetNodeIds, swatch.color);
                    });
                    labelsRow.appendChild(swatchBtn);
                }
                dom.contextMenuContent.appendChild(labelsRow);
                continue;
            }

            const row = document.createElement("div");
            row.className = "popover-menu-item" + (item.danger ? " danger" : "") + (item.watchActive ? " watch-active" : "") + (item.colorFilterSwatch ? " filter-menu-item" : "");
            if (item.selected) {
                row.setAttribute("data-selected", "true");
            }

            if (item.checked) {
                const tick = document.createElement("span");
                tick.className = "popover-menu-item__tick-icon icon";
                tick.innerHTML = ICONS.tickTiny;
                row.appendChild(tick);
            }

            if (item.colorFilterSwatch) {
                const dot = document.createElement("div");
                dot.className = "folder-label-icon";
                dot.setAttribute("data-color", item.colorFilterSwatch);
                row.appendChild(dot);
            }

            const textSpan = document.createElement("span");
            textSpan.className = "popover-menu-item__text";
            const pluralMatch = typeof item.label === "string" && item.label.match(/^(.*?)(\(s\))$/);
            if (pluralMatch) {
                textSpan.appendChild(document.createTextNode(pluralMatch[1]));
                const mutedSpan = document.createElement("span");
                mutedSpan.className = "popover-menu-item__muted";
                mutedSpan.textContent = pluralMatch[2];
                textSpan.appendChild(mutedSpan);
            } else {
                textSpan.textContent = item.label;
            }
            row.appendChild(textSpan);

            if (item.shortcut) {
                const shortcutSpan = document.createElement("span");
                shortcutSpan.className = "popover-menu-item__shortcut";
                shortcutSpan.textContent = item.shortcut;
                row.appendChild(shortcutSpan);
            }
            if (item.rightIcon) {
                const iconSpan = document.createElement("span");
                iconSpan.className = "popover-menu-item__right-icon icon";
                iconSpan.setAttribute("aria-hidden", "true");
                iconSpan.innerHTML = item.rightIcon;
                row.appendChild(iconSpan);
            }

            row.addEventListener("click", (e) => {
                e.stopPropagation();
                hideContextMenu();
                item.action();
            });
            dom.contextMenuContent.appendChild(row);
        }

        dom.contextMenu.classList.remove("hidden");
        const menuW = dom.contextMenu.offsetWidth || 210;
        const menuH = dom.contextMenu.offsetHeight || 200;
        dom.contextMenu.style.left = Math.max(6, Math.min(x, window.innerWidth - menuW - 8)) + "px";
        dom.contextMenu.style.top = Math.max(6, Math.min(y, window.innerHeight - menuH - 8)) + "px";
    }

    function hideContextMenu() {
        dom.contextMenu.classList.add("hidden");
    }

    function revealInExplorer(targetPath, openFolder = false) {
        if (!hasNode || !childProcess || !targetPath) return;
        let resolved = path.resolve(String(targetPath));
        resolved = /^[a-zA-Z]:\\$/.test(resolved) ? resolved : resolved.replace(/[\\\/]+$/, "");
        if (fs && typeof fs.existsSync === "function" && !fs.existsSync(resolved)) {
            let cur = path.dirname(resolved);
            while (cur && !fs.existsSync(cur)) {
                const parent = path.dirname(cur);
                if (!parent || parent === cur) {
                    cur = "";
                    break;
                }
                cur = parent;
            }
            if (!cur) return;
            resolved = /^[a-zA-Z]:\\$/.test(cur) ? cur : cur.replace(/[\\\/]+$/, "");
            openFolder = true;
        }
        const arg = (openFolder || /^[a-zA-Z]:\\$/.test(resolved)) ? `"${resolved}"` : `/select,"${resolved}"`;
        childProcess.spawn("explorer.exe", [arg], { windowsVerbatimArguments: true, detached: true, stdio: "ignore" }).unref();
    }

    return {
        focusFolderNode, unfocusFolderNode, showEditTabMenu, showEmptyTreeContextMenu, showCategoryContextMenu,
        showFolderContextMenu, showAssetContextMenu, openContextMenuAt, hideContextMenu,
        getLabelTargetNodeIds, setNodeLabelColor, getRemoveActionLabel, revealInExplorer
    };
};
