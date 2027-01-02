"use strict";
window.SCPanelFactories.hostOps = function createHostOperations(panel) {
    const { dom } = panel;

    // Each command owns one flag. Editor polling and the watcher read the same live state.
    const activity = { placingAsset: false, timelineOp: false, savingElement: false, clipboard: false };

    function isTimelineBusy() {
        return activity.timelineOp || activity.savingElement;
    }

    function isHostBusy() {
        return activity.placingAsset || activity.clipboard || isTimelineBusy();
    }

    function setAddingOverlay(visible, text = "Adding...") {
        if (!dom.addingOverlay) return;
        if (dom.addingOverlayText && text) dom.addingOverlayText.textContent = text;
        dom.addingOverlay.classList.toggle("hidden", !visible);
    }

    function waitForNextPaint() {
        return new Promise((resolve) => {
            const fallback = setTimeout(resolve, 35);
            requestAnimationFrame(() => {
                clearTimeout(fallback);
                setTimeout(resolve, 0);
            });
        });
    }

    return { activity, isTimelineBusy, isHostBusy, setAddingOverlay, waitForNextPaint };
};
