/* Studio Composer - Hardened CEP Host IPC Bridge & Escaping Helper */
(function (root) {
    "use strict";
    const hasNode = typeof window !== "undefined" && typeof window.require === "function";
    const path = hasNode ? window.require("path") : null;
    let hostReady = null;

    function escapeForExtendScript(val, quote = '"') {
        const s = String(val == null ? "" : val)
            .replace(/\\/g, "\\\\")
            .replace(/\r/g, "\\r")
            .replace(/\n/g, "\\n")
            .replace(/\u2028/g, "\\u2028")
            .replace(/\u2029/g, "\\u2029")
            .replace(/\u0000/g, "\\x00");
        return quote === "'" ? s.replace(/'/g, "\\'") : s.replace(/"/g, '\\"');
    }
    function ensureHostLoaded() {
        if (hostReady) return hostReady;
        let loadFailed = false;
        const pending = new Promise((resolve) => {
            if (window.__adobe_cep__ && typeof window.__adobe_cep__.evalScript === "function" && path) {
                let extDir = "";
                try {
                    if (typeof window.__adobe_cep__.getSystemPath === "function") {
                        let rawSys = String(window.__adobe_cep__.getSystemPath("extension") || "").replace(/^file:\/\/\/?/i, "");
                        try { rawSys = decodeURIComponent(rawSys); } catch (_eUri) {}
                        extDir = rawSys;
                    }
                } catch (e) {}
                if (!extDir) {
                    try {
                        extDir = path.dirname(path.dirname(decodeURIComponent(window.location.pathname).replace(/^\/([A-Za-z]:)/, "$1")));
                    } catch (e) {
                        loadFailed = true;
                        hostReady = null;
                        return resolve(false);
                    }
                }
                const hsPath = escapeForExtendScript(path.join(extDir, "jsx", "hostscript.jsx").replace(/\\/g, "/"), '"');
                let settled = false;
                const finishLoad = (ok) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    if (!ok) {
                        loadFailed = true;
                        hostReady = null;
                    }
                    resolve(Boolean(ok));
                };
                const timer = setTimeout(() => finishLoad(false), 10000);
                try {
                    window.__adobe_cep__.evalScript(`if (typeof scPlaceAsset !== "function" || typeof scLookupPProItemFast !== "function") { $.evalFile("${hsPath}"); }`, (res) => {
                        finishLoad(res !== "EvalScript error.");
                    });
                } catch (err) {
                    finishLoad(false);
                }
            } else if (window.__adobe_cep__ && typeof window.__adobe_cep__.evalScript === "function") {
                // Without Node path (e.g. manifest ScriptPath-only env), rely on manifest-loaded hostscript
                resolve(true);
            } else {
                loadFailed = true;
                hostReady = null;
                resolve(false);
            }
        });
        hostReady = loadFailed ? null : pending;
        return pending;
    }
    function evalHostScript(scriptStr, timeoutMs = 8000) {
        return ensureHostLoaded().then((loadedOk) => {
            if (!window.__adobe_cep__ || typeof window.__adobe_cep__.evalScript !== "function") {
                return '{"ok":false,"message":"Outside CEP"}';
            }
            if (!loadedOk) {
                return '{"ok":false,"message":"Host script failed to load"}';
            }
            return new Promise((resolve) => {
                let done = false;
                let timer = null;
                const finish = (res) => { if (!done) { done = true; if (timer !== null) clearTimeout(timer); resolve(res); } };
                if (timeoutMs > 0) {
                    timer = setTimeout(() => finish('{"ok":false,"message":"Host script timeout"}'), timeoutMs);
                }
                try { window.__adobe_cep__.evalScript(scriptStr, finish); }
                catch (err) { finish(JSON.stringify({ ok: false, message: String((err && err.message) || err) })); }
            });
        });
    }
    const api = { escapeForExtendScript, ensureHostLoaded, evalHostScript };
    if (root) root.SCCepBridge = api;
    if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
