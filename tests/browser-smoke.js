"use strict";

// Run the real HTML, CSS and classic scripts in a disposable Chromium profile.
// The CEP bridge is simulated. There is no Adobe session or Node access in the page.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { pathToFileURL } = require("node:url");
const { spawnSync } = require("node:child_process");
const { client } = require("./panelHarness");

function browserPath() {
    if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
    const folders = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA];
    const paths = folders.filter(Boolean).flatMap(dir => [
        path.join(dir, "Google", "Chrome", "Application", "chrome.exe"),
        path.join(dir, "Microsoft", "Edge", "Application", "msedge.exe")
    ]);
    return paths.find(file => fs.existsSync(file)) || "google-chrome";
}

function startProbe(appId, interactions, layout) {
    const errors = [];
    const listeners = new Map();
    let keys = [];
    // Headless --dump-dom advances timers independently of the compositor.
    window.requestAnimationFrame = fn => setTimeout(() => fn(performance.now()), 16);
    window.cancelAnimationFrame = id => clearTimeout(id);
    window.module = { exports: {} };
    window.__adobe_cep__ = {
        getHostEnvironment: () => JSON.stringify({ appId, appVersion: "26.0" }),
        evalScript(script, callback) { if (callback) queueMicrotask(() => callback("{}")); },
        addEventListener(type, handler) { listeners.set(type, handler); },
        removeEventListener(type, handler) {
            if (listeners.get(type) === handler) listeners.delete(type);
        },
        registerKeyEventsInterest(defs) { keys = JSON.parse(defs).map(key => key.keyCode); }
    };
    window.addEventListener("error", e => errors.push(e.message || e.target.src || e.target.href), true);
    window.addEventListener("unhandledrejection", e => errors.push(String(e.reason)));

    function exerciseUI() {
        const el = id => document.getElementById(id);
        const click = id => el(id).click();
        const visible = id => !el(id).classList.contains("hidden");
        const check = (ok, message) => { if (!ok) throw Error(message); };
        const change = (id, value) => {
            el(id).value = value;
            for (const type of ["input", "change"]) el(id).dispatchEvent(new Event(type, { bubbles: true }));
        };
        check(!window.SCPanelFactories, "factory registry leaked");
        check(document.body.dataset.host === appId, "wrong host");
        check(!visible("appLoadingOverlay"), "loading did not finish");
        check(el("folderTree").textContent.includes("My Library"), "missing library");
        click("tabEdit");
        check(visible("viewEdit"), "edit tab");
        click("tabBrowse");
        check(visible("viewBrowse"), "browse tab");
        click("btnSettingsTop");
        check(visible("viewSettings"), "settings panel");
        check([9,35,36,37,38,39,40].every(k => keys.includes(k)), "missing settings keys");
        const tabs = Array.from(document.querySelectorAll(".prefs-nav-item"));
        check(tabs.length >= 5, "missing preferences");
        for (const tab of tabs) {
            tab.click();
            check(tab.getAttribute("aria-selected") === "true", "preferences " + tab.dataset.prefsTab);
        }
        click("btnSettingsTop");
        check(!keys.includes(9) && !keys.includes(37) && [32,73,77,79,113].every(k => keys.includes(k)), "browse keys");
        change("searchInput", "sample");
        click("btnClearSearch");
        check(el("searchInput").value === "", "search reset");
        change("gridZoomSlider", "0.74");
        change("previewVolumeSlider", "42");
        const slider = el("previewVolumeSlider");
        for (const [type, x] of [["pointerdown", 10], ["pointermove", 14], ["pointerup", 14]]) {
            slider.dispatchEvent(new PointerEvent(type, {
                bubbles: true, button: 0, pointerId: 1, clientX: x, shiftKey: true
            }));
        }
        const config = JSON.parse(localStorage.getItem("studio_composer_config_v2"));
        check(config.gridScale === 0.74, "zoom persistence");
        check(config.previewVolume === 0.44, "fine volume drag " + config.previewVolume);
        const visibility = listeners.get("com.adobe.csxs.events.WindowVisibilityChanged");
        visibility({ data: "false" });
        visibility({ data: "true" });
        layout(check);
        interactions(window.__testPanel, appId, { check, el, visible, click, change });
        window.dispatchEvent(new Event("beforeunload"));
        check(listeners.size === 0, "CEP listener leak");
    }
    window.addEventListener("load", () => {
        setTimeout(() => {
            try { exerciseUI(); } catch (err) { errors.push(String(err.stack || err)); }
            setTimeout(() => {
                const result = document.createElement("output");
                result.id = "sc-browser-result";
                result.textContent = errors.length ? errors.join(" | ") : "PASS";
                document.body.appendChild(result);
            }, 100);
        }, 600);
    });
}

for (const host of ["PPRO", "AEFT"]) {
    test(host + " starts the real panel and handles navigation, sliders and teardown", t => {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sc-chrome-"));
        t.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }));
        const target = path.join(tmp, "client");
        fs.cpSync(client, target, { recursive: true });
        const entry = path.join(target, "index.html");
        const interactions = require("./browser-interactions");
        const script = "<script>(" + startProbe + ")(" + JSON.stringify(host) + "," + interactions + "," + require("./browser-layout") + ")</script>";
        // Observe the actual instance during composition in the temporary HTML only.
        const capture = "<script>{const f = SCPanelFactories.shortcuts; SCPanelFactories.shortcuts = p => { window.__testPanel = p; return f(p); };}</script>";
        const html = fs.readFileSync(entry, "utf8").replace("</head>", () => script + "</head>")
            .replace('<script src="./app.js">', tag => capture + tag);
        fs.writeFileSync(entry, html);
        const run = spawnSync(browserPath(), [
            "--headless", "--disable-background-networking", "--no-first-run", "--no-default-browser-check",
            "--user-data-dir=" + path.join(tmp, "profile"), "--window-size=780,720",
            "--virtual-time-budget=3000", "--dump-dom", pathToFileURL(entry).href
        ], { encoding: "utf8", timeout: 30000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
        if (run.error) throw run.error;
        assert.equal(run.status, 0, run.stderr);
        const result = run.stdout.match(/<output id="sc-browser-result">([^<]*)<\/output>/);
        assert.ok(result, "No browser result. " + run.stderr.slice(-500));
        assert.equal(result[1], "PASS");
    });
}
