"use strict";

// CEP event subscriptions belong to one panel instance, including mixed-context hosts.
window.SCPanelFactories.events = function createEventBus() {
    const subscriptions = [];
    function bindCepEvent(type, handler) {
        const bridge = window.__adobe_cep__;
        if (!bridge || typeof bridge.addEventListener !== "function") return;
        try {
            bridge.addEventListener(type, handler);
            subscriptions.push({ bridge, type, handler });
        } catch (error) {
            console.warn("Cannot bind CEP event", type, error);
        }
    }

    function dispose() {
        for (const { bridge, type, handler } of subscriptions.splice(0)) {
            try {
                if (typeof bridge.removeEventListener === "function") bridge.removeEventListener(type, handler);
            } catch (error) {
                console.warn("Cannot remove CEP event", type, error);
            }
        }
    }

    return { bindCepEvent, dispose };
};
