"use strict";

// Called in Chromium after the panel is ready. Inspect the cascade on the
// rendered controls, including pseudo-elements that receive pointer events.
module.exports = function layout(check) {
    const find = selector => {
        const node = document.querySelector(selector);
        check(node, "missing " + selector);
        return node;
    };
    function expect(selector, values, pseudo = null) {
        const style = getComputedStyle(find(selector), pseudo);
        for (const [key, value] of Object.entries(values)) {
            check(style[key] === value, selector + (pseudo || "") + "." + key +
                " expected " + value + ", got " + style[key]);
        }
    }
    const green = "rgb(47, 179, 124)";
    check(document.querySelectorAll(".buttons-bar-tab").length === 2, "Browse and Edit tabs");
    find("#prefsPanePaster #pasterOptionsWrap");
    check(!find("#prefsPaneAdding").textContent.includes("Pasted images"), "duplicated Paster settings");
    for (const id of ["chkDynamicWaveformVolume", "chkAddFromMarker"]) {
        check(find("#" + id).defaultChecked, id + " default");
    }
    expect(".buttons-bar__asset-count", { opacity: "0.58" });
    expect(".tree-panel-bottom__clipboard", { marginLeft: "13px" });
    expect(".grid-panel-bottom__add-sound", { gap: "5px" });
    expect(".grid-panel-bottom__add-sound .settings-checkbox-label", { top: "1px" });
    expect(".drop-overlay", { top: "0px", bottom: "0px", left: "0px", right: "0px" });
    expect(".drop-overlay-box", { borderTopStyle: "dashed", borderTopWidth: "2px", justifyContent: "center" });
    for (const selector of [".status-toast", ".sc-adding-overlay .sc-adding-card"]) {
        expect(selector, { backgroundColor: "rgb(6, 6, 6)", borderTopColor: "rgb(39, 39, 39)",
            borderTopStyle: "solid", borderTopWidth: "1px" });
    }
    find(".sc-adding-card .sc-adding-spinner");
    for (const id of ["statusToast", "addingOverlay"]) {
        check(!find("#" + id).closest("#viewBrowse"), id + " must remain available outside Browse");
    }
    const toast = find(".status-toast");
    toast.classList.remove("hidden");
    const bounds = toast.getBoundingClientRect();
    check(Math.abs(bounds.left + bounds.width / 2 - innerWidth / 2) <= 1, "centered toast");
    toast.classList.add("hidden");

    expect(".bottom-inspector", { position: "relative", zIndex: "5" });
    expect(".waveform-audio-controls__volume-wrap", { width: "73px" });
    expect(".waveform-mod-reverse", { marginLeft: "0px" });
    expect(".waveform-mod-reverse .svg-checkbox-icon", { borderTopWidth: "2px", borderTopStyle: "solid" });
    const reverse = find(".waveform-mod-reverse input");
    reverse.click();
    expect(".waveform-mod-reverse .svg-checkbox-icon svg", { display: "block" });
    reverse.click();
    expect(".waveform-player__modifications", { backgroundColor: "rgb(29, 29, 29)" });
    expect("#dockWaveformBox", { padding: "0px", backgroundColor: "rgb(39, 39, 39)" });
    expect("#dockMarker", { pointerEvents: "none", zIndex: "4" });
    expect("#dockMarkerHead", { pointerEvents: "auto" });
    check(!getComputedStyle(find("#dockMarkerHead")).cursor.startsWith("grab"), "marker cursor");
    const shape = find("#dockMarkerHead svg path");
    check(shape.getAttribute("d") === "M1 0H8V4L4.5 8.3L1 4V0Z" &&
        getComputedStyle(shape).fill === green && getComputedStyle(shape).stroke === "none", "marker head");
    const line = getComputedStyle(find(".waveform-timeline__marker-line"));
    check(line.top === "14px" && line.backgroundImage.includes("repeating-linear-gradient") &&
        line.backgroundImage.includes(green), "marker dashes");
    expect(".waveform-timeline__playhead", { zIndex: "8" });
    for (const selector of ["#dockMarkerHead svg", ".waveform-timeline__marker-line", ".waveform-timeline__playhead"]) {
        const shadow = getComputedStyle(find(selector)).filter;
        check(shadow.includes("drop-shadow") && shadow.includes("16, 16, 16") &&
            shadow.includes(" 0px 0px"), selector + " contour " + shadow);
    }
    expect(".waveform-range-dim--left", { borderRightWidth: "0px" });
    expect(".waveform-range-dim--right", { borderLeftWidth: "0px" });
    for (const id of ["dockInHandle", "dockOutHandle", "dockMarkerHead", "dockRangeGrabber"]) {
        check(!find("#" + id).hasAttribute("title"), id + " has a native tooltip");
    }
    for (const selector of ["#dockInHandle", "#dockOutHandle"]) {
        expect(selector, { bottom: "0px", zIndex: "6", pointerEvents: "auto" });
        expect(selector, { bottom: "0px", pointerEvents: "none" }, "::after");
    }
    expect("#dockRangeGrabber", { height: "6px", pointerEvents: "none", zIndex: "auto", borderTopWidth: "0px" });
    expect("#dockRangeGrabber", { pointerEvents: "auto", cursor: "grab", minWidth: "14px", zIndex: "7" }, "::before");
    expect("#dockRangeGrabber .waveform-range-grabber__clip", {
        backgroundColor: "rgb(6, 6, 6)", pointerEvents: "none", overflow: "hidden"
    });
    check(find("#dockRangeGrabber").querySelectorAll(".waveform-range-grabber__dots circle").length === 3, "grabber dots");
    find(".waveform-player__current-row #playerTimeModeIcon + #playerCurrentTime");
    for (const mode of ["in", "out", "marker"]) find("#playerTimeModeIcon .time-icon-svg--" + mode);

    // These rows and card decorations only exist during drag or media playback.
    const sample = document.createElement("div");
    sample.innerHTML = '<div class="tree-view-row drag-over-inside"></div>' +
        '<div class="card-waveform-marker"></div><div class="card-scrub-playhead"></div>';
    document.body.prepend(sample);
    expect(".tree-view-row.drag-over-inside", { backgroundColor: "rgba(29, 128, 245, 0.22)", boxShadow: "none" });
    expect(".card-waveform-marker", { pointerEvents: "none", zIndex: "2" });
    expect(".card-waveform-marker", { backgroundColor: green }, "::before");
    check(getComputedStyle(find(".card-waveform-marker"), "::after").backgroundImage.includes(green), "card marker line");
    expect(".card-scrub-playhead", { zIndex: "3" });
    sample.id = "layout-fixture";
    sample.innerHTML = '<button class="button">OK</button>' +
        '<div class="tree-view-row tree-view-item_selected" data-color="none"></div>' +
        '<div class="folder-label-menu__labels"><div class="folder-label-menu-item" data-selected="true">' +
        '<span class="folder-label-icon"></span></div></div>';
    expect("#layout-fixture .button", { backgroundColor: "rgb(6, 108, 231)", borderTopColor: "rgb(6, 108, 231)",
        borderTopWidth: "1px", borderTopStyle: "solid" });
    expect("#layout-fixture .tree-view-row", { backgroundColor: "rgb(48, 48, 48)" });
    const row = sample.querySelector(".tree-view-row");
    row.classList.add("tree-view-item_root-item");
    check(getComputedStyle(row).backgroundImage.includes("29, 128, 245"), "selected root tint");
    expect("#layout-fixture .folder-label-menu__labels", { gap: "0px" });
    expect("#layout-fixture .folder-label-menu-item", { width: "24px", height: "26px" });
    check(getComputedStyle(sample.querySelector(".folder-label-icon")).boxShadow !== "none", "label focus ring");
    expect(".waveform-mod-reverse", { color: "rgb(208, 208, 208)" });
    expect(".tree-view", { width: "13px" }, "::-webkit-scrollbar");
    expect("#layout-fixture", { width: "14px" }, "::-webkit-scrollbar");
    const tip = find("#volumeSliderTooltip");
    tip.classList.remove("visible");
    tip.style.transition = "none";
    expect("#volumeSliderTooltip", { visibility: "hidden" });
    tip.classList.add("visible");
    expect("#volumeSliderTooltip", { visibility: "visible" });
    tip.classList.remove("visible");
    tip.style.removeProperty("transition");
    sample.remove();
};
