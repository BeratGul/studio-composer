"use strict";

// Executed inside Chromium on the two real panel layouts. Keep helpers local to this function.
module.exports = function interactions(panel, host, { check, el, visible, click, change }) {
    const { model: { state }, dom, marks, menus, selection, playback } = panel;
    const premiere = host === "PPRO";
    const key = code => window.dispatchEvent(new KeyboardEvent("keydown", {
        code, key: code.replace("Key", "").toLowerCase(), bubbles: true, cancelable: true
    }));
    const rightClick = target => target.dispatchEvent(new MouseEvent("contextmenu", {
        bubbles: true, cancelable: true, clientX: 15, clientY: 20
    }));
    function menu(open, present, absent = []) {
        menus.hideContextMenu();
        open();
        const text = dom.contextMenu.textContent;
        for (const label of present) check(text.includes(label), "missing " + label + " in " + text);
        for (const label of [...absent, "Open in Source Monitor", "Re-render All Previews", "Reset to Default"]) {
            check(!text.includes(label), "unexpected " + label + " in " + text);
        }
        menus.hideContextMenu();
    }

    check(!state.selectedAsset && state.selectedNodeId == null, "startup selection");
    check(state.dynamicWaveformVolume && state.addFromMarker, "audio defaults");
    const category = "cat_mylibrary";
    const asset = { type: "audio", name: "bell.wav", path: "C:/FX/bell.wav", normPath: "c:/fx/bell.wav",
        categoryId: category, size: 400, mtimeMs: 7, rootPath: "C:/FX", parentNodeKey: category };
    const showFile = () => menus.showAssetContextMenu(10, 15, asset, category, true);
    menu(() => rightClick(dom.gridViewContainer), ["Add File", "Add Folder", "New Category", "Clear all labels"], ["New Category..."]);
    menu(() => menus.showCategoryContextMenu(10, 15, category), ["Clear all labels", "Focus Category", "New Category"]);
    menu(() => menus.showFolderContextMenu(10, 15, category, "C:/FX", true),
        ["Add File", "Focus Folder"], ["Clear all labels", "Add Folder"]);
    menu(showFile, ["Add to Favorites"], ["Clear all labels", "Add File", "Add Folder", "Clear Marker", "Clear In and Out", "Clear All"]);
    selection.applyTimelineSelectionInfo({ hasSelection: true, hasNestedSeq: true, count: 1 });
    check(visible("btnDockDuplicate") === premiere && visible("btnDockUnnest") === premiere, "nested timeline actions");
    selection.applyTimelineSelectionInfo(null);
    state.pendingUnnestUndo = { postSig: "after" };
    selection.syncGridFooterActions();
    check(visible("btnDockUnnest") === premiere && !visible("btnDockDuplicate"), "undo availability");
    if (premiere) check(dom.btnDockUnnest.classList.contains("is-undo-mode") && dom.btnDockUnnest.textContent.includes("Undo"), "undo button");
    selection.maybeClearPendingUnnestUndo("changed");
    check(!visible("btnDockUnnest"), "stale undo");
    // Read the final style of the volume tiers without depending on a frame clock.
    const noFade = document.createElement("style");
    noFade.textContent = "#iconPlayerVolume path, #iconPlayerVolume *, #btnPlayerMute { transition: none !important; }";
    document.head.append(noFade);
    const wave = dom.dockWaveformSvgWrap;
    const sample = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    sample.innerHTML = '<g><path d="M0 0 L5 10"/></g>';
    const preview = wave.cloneNode(false);
    preview.removeAttribute("id");
    preview.append(sample);
    document.body.append(preview);
    for (const [value, tier] of [[0,"0"], [1,"1"], [50,"1"], [51,"2"], [100,"2"]]) {
        change("previewVolumeSlider", String(value));
        check(el("iconPlayerVolume").dataset.volumeTier === tier, "wave tier " + value);
        for (const n of [1, 2]) {
            const part = el("iconPlayerVolume").querySelector(".vol-wave-" + n);
            check(getComputedStyle(part).opacity === (Number(tier) >= n ? "1" : "0"), "wave opacity " + n + " at " + value);
        }
        if (value === 0) check(getComputedStyle(dom.btnPlayerMute).color === "rgb(106, 106, 106)", "zero color");
        if (value === 50) {
            preview.style.cssText = wave.style.cssText;
            const path = getComputedStyle(sample.querySelector("path"));
            check(path.transformBox === "view-box" && path.transformOrigin === "0px 0px" &&
                new DOMMatrix(path.transform).d === 0.5, "rendered waveform scale " + path.transform);
        }
        check(dom.btnPlayerMute.classList.contains("is-volume-zero") === (value === 0), "zero volume");
        check(Number(dom.dockWaveformSvgWrap.style.getPropertyValue("--waveform-volume-scale")) === value / 100, "wave scale");
    }
    click("btnPlayerMute");
    change("previewVolumeSlider", "35");
    check(getComputedStyle(dom.btnPlayerMute).color === "rgb(229, 72, 77)", "muted volume alert");
    preview.className = wave.className;
    check(getComputedStyle(sample).fill === "rgb(106, 106, 106)" &&
        getComputedStyle(wave).color === "rgb(106, 106, 106)", "muted waveform");
    preview.remove();
    noFade.remove();
    check(state.previewMuted && dom.btnPlayerMute.classList.contains("is-volume-alert") &&
        dom.dockWaveformSvgWrap.classList.contains("is-muted"), "volume change unmuted audio");
    click("btnPlayerMute");
    state.dynamicWaveformVolume = false;
    playback.syncPreviewVolumeVisuals();
    check(dom.dockWaveformSvgWrap.style.getPropertyValue("--waveform-volume-scale") === "1", "fixed waveform");
    state.dynamicWaveformVolume = true;

    state.selectedAsset = asset;
    panel.waveformCache.putEntry(panel.waveformCache.getWaveformCacheKey(asset), { duration: 10, svg: "" });
    selection.syncGridFooterActions();
    check(visible("btnDockAdd"), "add action for selected asset");
    document.activeElement.blur();
    state.activeMainTab = "edit";
    key("KeyM");
    check(state.audioMarkerRatio === null, "Edit incorrectly handled Browse shortcut");
    state.activeMainTab = "browse";
    for (const [code, ratio] of [["KeyI", 0.25], ["KeyO", 0.8], ["KeyM", 0.4]]) {
        marks.setAudioPlayheadRatio(ratio, false);
        key(code);
    }
    check(state.audioInRatio === 0.25 && state.audioOutRatio === 0.8 && state.audioMarkerRatio === 0.4, "I/O/M shortcuts");
    menu(showFile, ["Clear Marker", "Clear In and Out", "Clear All"], ["Clear all labels"]);
    menu(() => rightClick(dom.dockWaveformBox || dom.dockWaveformTimeline),
        ["Clear Marker", "Clear In and Out", "Clear All"], ["Add File", "Remove from Favorites"]);
    const timeline = dom.dockWaveformTimeline;
    timeline.getBoundingClientRect = () => ({ left: 0, width: 1000 });
    const pointer = (element, type, clientX) => element.dispatchEvent(new PointerEvent(type, {
        bubbles:true, cancelable:true, pointerId:3, button:0, clientX
    }));
    function slide(handle, start, end) {
        pointer(handle, "pointerdown", start);
        pointer(handle, "pointermove", end);
        if (handle === dom.dockRangeGrabber) {
            check(getComputedStyle(handle, "::before").cursor === "grabbing" &&
                getComputedStyle(timeline).cursor === "grabbing", "drag cursor");
        } else {
            const mode = handle === dom.dockMarkerHead ? "marker" : handle === dom.dockInHandle ? "in" : "out";
            const color = mode === "marker" ? "rgb(47, 179, 124)" : "rgb(64, 150, 243)";
            const icon = el("playerTimeModeIcon");
            check(icon.dataset.mode === mode && getComputedStyle(icon).color === color &&
                getComputedStyle(el("playerCurrentTime")).color === color, mode + " drag timecode");
        }
        pointer(handle, "pointerup", end);
    }
    slide(dom.dockRangeGrabber, 400, 500);
    check(Math.abs(state.audioInRatio - 0.35) < 1e-6 && Math.abs(state.audioOutRatio - 0.9) < 1e-6, "range span");
    slide(dom.dockInHandle, 350, 250);
    slide(dom.dockOutHandle, 900, 800);
    slide(dom.dockMarkerHead, 400, 200);
    check(state.audioMarkerRatio === 0.2, "marker drag");
    slide(dom.dockMarkerHead, 200, 400);
    check(!marks.isDraggingMarkerHead && !marks.isDraggingInHandle && !marks.isDraggingOutHandle, "drag release");
    state.audioReverse = true;
    marks.persistCurrentAudioInOut();
    marks.persistCurrentAudioMarker();
    const saved = JSON.parse(localStorage.getItem("studio_composer_config_v2"));
    const range = saved.audioInOutMap[asset.normPath];
    check(Math.abs(range.in - 0.2) < 1e-7 && range.out === 0.75 && saved.audioMarkersMap[asset.normPath] === 0.6, "unreversed positions");
    const card = document.createElement("div");
    card.innerHTML = '<div class="card-waveform-svg-wrap"><svg viewBox="0 0 600 100"></svg></div>';
    marks.applyCardInOutToElement(card, range);
    const gradient = card.querySelector("linearGradient");
    check(gradient && gradient.namespaceURI === "http://www.w3.org/2000/svg" &&
        gradient.getAttribute("gradientUnits") === "userSpaceOnUse" && gradient.getAttribute("x1") === "0" &&
        gradient.getAttribute("x2") === "600", "SVG user-space gradient");
    const offsets = Array.from(gradient.querySelectorAll("stop"), s => parseFloat(s.getAttribute("offset")));
    check(offsets.includes(20) && offsets.includes(75), "gradient offsets " + offsets);
    marks.applyCardInOutToElement(card, null);
    check(!card.querySelector("linearGradient") && !card.querySelector("svg").style.fill, "clearing range");
    for (const [mode, set] of [["marker", marks.setMarkerDrag], ["in", marks.setInDrag], ["out", marks.setOutDrag]]) {
        set(true);
        marks.syncDockCurrentTimeDisplay(true);
        check(dom.playerTimeModeIcon.dataset.mode === mode, mode + " icon");
        check(dom.playerCurrentTime.classList.contains(mode === "marker" ? "is-marker-time" : "is-range-time"), mode + " time");
        marks.resetHandleDrags();
        marks.syncDockCurrentTimeDisplay(true);
        check(!dom.playerTimeModeIcon.hasAttribute("data-mode"), "stale mode");
    }
    marks.clearAudioMarker();
    menu(showFile, ["Clear In and Out"], ["Clear Marker", "Clear All"]);
    marks.clearAudioInOut();
    menu(showFile, [], ["Clear Marker", "Clear In and Out", "Clear All"]);
    state.selectedNodeId = category;
    dom.browserFooter.dispatchEvent(new MouseEvent("click", {bubbles: true, clientX: 1}));
    check(!state.selectedNodeId && !state.selectedAsset, "empty footer deselection");
    for (const enabled of [false, true]) {
        state.pasterEnabled = enabled;
        panel.clipboard.syncPastedImagePrefsUI();
        check(visible("pasterFooterControls") === enabled && dom.chkPasterUseEpr.disabled === !enabled, "paster toggles");
    }
    const icons = panel.icons.ICONS;
    check(panel.icons.getNativePremiereIcon("font") === icons.animatedFont && !!icons.animatedFont, "font icon");
    const svg = name => new DOMParser().parseFromString(icons[name], "image/svg+xml").documentElement;
    check(svg("volume").querySelector(".vol-wave-1") && svg("volume").querySelector(".vol-wave-2"), "volume artwork");
    check(svg("prAdjustmentLayerSmall").getAttribute("viewBox") === "4 4 16 16", "adjustment layer artwork");
    check(svg("checkboxChecked").getAttribute("viewBox") === "0 0 10 8", "checkmark artwork");
    for (const name of ["copyFrame","pasteImage"]) check(svg(name).getAttribute("width") === "19", name);
    const parent = "cat_ap_root::SFX";
    state.nodeLabels[parent] = "red";
    const labeled = { ...asset, ancestorNodeKeys:[parent, parent + "/Child"] };
    check(panel.tree.getAssetEffectiveColor(labeled) === "red", "label inheritance");
    const image = i => ({...asset, type:"image", path:"C:/FX/" + i + ".png", normPath:"c:/fx/" + i + ".png",
        name:"Image " + i, isDirectCategoryFile:true });
    state.filteredAssets = Array.from({length:2000}, (_,i) => image(i));
    state.filteredAssets[0].variants = [image(0),image(1)];
    state.assets = state.filteredAssets;
    panel.grid.renderAssetGrid(true);
    const cards = () => dom.assetGrid.querySelectorAll(".grid-view-item");
    check(cards().length > 0 && cards().length < 200, "virtual grid " + cards().length);
    const first = cards()[0];
    first.click();
    check(first.classList.contains("variants-open"), "variant list");
    const selected = state.selectedAsset;
    rightClick(cards()[1]);
    check(state.selectedAsset === selected && selected != null, "right click changed selection");
    menus.hideContextMenu();
    window.dispatchEvent(new KeyboardEvent("keydown", { key:"F2", bubbles:true }));
    const rename = dom.assetGrid.querySelector("input.grid-inline-rename-input");
    check(rename && document.activeElement === rename, "F2 inline rename");
    rename.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape", bubbles:true}));
    dom.gridScroller.scrollTop = 2400;
    dom.gridScroller.dispatchEvent(new Event("scroll"));
    check(!first.isConnected && cards().length < 200 && cards().length > 0, "scroll must replace the mounted window");
    const top = dom.gridScroller.scrollTop;
    panel.grid.renderAssetGrid(true, true);
    check(top > 0 && dom.gridScroller.scrollTop === top, "preserved scroll");

    check(state.showFolderHeaders && dom.chkShowFolderHeaders.checked, "folder headers default");
    state.selectedNodeId = category;
    state.selectedFolderIds = new Set();
    state.selectedNodeIds = new Set([category]);
    const keys = ["Zeta", "Alpha", "More", "Nested"].map(name => {
        const key = category + "::" + name;
        state.folderTreeMap.set(key, { name, parentNodeKey: category, categoryId: category, files: [], childrenDirs: [] });
        return key;
    });
    state.folderTreeMap.get(keys[3]).parentNodeKey = keys[1];
    state.nodeLabels[category] = "blue";
    state.nodeLabels[keys[1]] = "red";
    const items = Array.from({ length: 2000 }, (_, i) => ({
        ...image(i), parentNodeKey: keys[i === 0 ? 0 : i === 1 ? 1 : i < 4 ? 3 : 2]
    }));
    state.filteredAssets = items;
    panel.grid.renderAssetGrid(true);
    const headers = () => Array.from(dom.assetGrid.querySelectorAll(".grid-folder-header"));
    const title = b => b.querySelector(".grid-folder-header__name").textContent;
    const firstHeader = () => headers().find(b => title(b) === "Zeta");
    const secondHeader = () => headers().find(b => title(b) === "Alpha");
    const cardAt = i => panel.grid.mountedGridCards.get(i);
    check(title(headers()[0]) === "Zeta" && title(headers()[1]) === "Alpha", "existing order");
    check(!headers().some(b => title(b) === "Nested") &&
        secondHeader().querySelector(".grid-folder-header__count").textContent === "3", "one level only");
    secondHeader().click();
    check(!cardAt(1) && !cardAt(2) && !cardAt(3), "fold includes descendants");
    secondHeader().click();
    const tint = button => button.querySelector(".item-color-overlay");
    check(firstHeader().querySelector(".grid-folder-header__folder svg"), "folder icon");
    check(tint(firstHeader()).dataset.color === "blue" && tint(secondHeader()).dataset.color === "red",
        "inherited and explicit folder labels");
    check(getComputedStyle(tint(secondHeader())).borderLeftColor === "rgb(215, 25, 19)", "folder label stripe");
    check(firstHeader().offsetHeight === 30 && firstHeader().offsetWidth > dom.assetGrid.clientWidth - 5, "folder bar size");
    check(cardAt(0).offsetTop >= firstHeader().offsetHeight &&
        secondHeader().offsetTop >= cardAt(0).offsetTop + cardAt(0).offsetHeight &&
        cardAt(1).offsetLeft === 0, "folder row break");
    firstHeader().click();
    check(!cardAt(0) && firstHeader().getAttribute("aria-expanded") === "false", "fold group");
    check(panel.grid.revealAssetTop(0) === cardAt(0).offsetTop, "reveal folded asset");
    panel.grid.applyZoomScale(1);
    check(cardAt(1).offsetTop > secondHeader().offsetTop, "grouped zoom");
    dom.gridScroller.scrollTop = dom.gridScroller.scrollHeight;
    panel.grid.updateVirtualGridWindow(false, true);
    check(!!cardAt(1999) && !firstHeader() && cards().length < 200, "grouped virtual scroll");
    state.selectedNodeId = keys[1];
    state.selectedNodeIds = new Set([keys[1]]);
    state.filteredAssets = items.slice(1, 4);
    panel.grid.renderAssetGrid(true);
    check(headers().length === 1 && title(headers()[0]) === "Nested" &&
        cardAt(0).offsetTop === 0 && cardAt(1).offsetTop > headers()[0].offsetTop, "one level after navigation");
    check(tint(headers()[0]).dataset.color === "red", "nested folder inherits label");
    delete state.nodeLabels[keys[1]];
    delete state.nodeLabels[category];
    panel.grid.renderAssetGrid(true);
    check(tint(headers()[0]).dataset.color === "none", "cleared folder label");
    dom.chkShowFolderHeaders.click();
    check(!state.showFolderHeaders && !panel.config.buildPersistedConfigData().showFolderHeaders, "save preference");
    state.filteredAssets = items;
    panel.grid.renderAssetGrid(true);
    check(!headers().length && cardAt(0).offsetTop === 0, "flat grid restored");
};
