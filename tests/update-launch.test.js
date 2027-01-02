"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const vm = require("node:vm");
const { loadScript, fixture } = require("./panelHarness");

function updater(spawn, openURLInDefaultBrowser) {
    const context = vm.createContext({
        require(name) {
            if (name === "child_process") return { spawn };
            if (name === "fs") return { existsSync: () => true };
            return require(name);
        },
        __adobe_cep__: { openURLInDefaultBrowser }
    });
    context.window = context;
    loadScript("updateChecker.js", context);
    return context.SCUpdateChecker;
}

test("update waits for Manager spawn before announcing success", async () => {
    const child = new EventEmitter();
    let detached = false;
    child.unref = () => { detached = true; };
    const checker = updater(() => child);
    const pending = checker.launchUpdateAction({ extRoot: "panel" });
    assert.equal(detached, false);
    child.emit("spawn");
    assert.equal((await pending).mode, "installer");
    assert.equal(detached, true);
});

test("async Manager error opens the release page exactly once", async () => {
    const child = new EventEmitter();
    const urls = [];
    const checker = updater(() => child, url => { urls.push(url); return 0; });
    const pending = checker.launchUpdateAction({ extRoot: "panel" });
    child.emit("error", new Error("EACCES"));
    assert.equal((await pending).mode, "browser");
    assert.deepEqual(urls, [checker.DEFAULT_RELEASES_URL]);
});

test("failed Manager and browser launches return failure without an uncaught error", async () => {
    let calls = 0;
    const checker = updater(() => {
        if (++calls === 1) throw new Error("Manager unavailable");
        const child = new EventEmitter();
        queueMicrotask(() => child.emit("error", new Error("browser unavailable")));
        return child;
    }, () => 1);
    const result = await checker.launchUpdateAction({ extRoot: "panel" });
    assert.equal(calls, 2);
    assert.equal(result.ok, false);
});

test("without CEP the release URL is passed as a single browser argument", async () => {
    const releaseUrl = "https://github.com/BeratGul/studio-composer/releases/latest";
    const checker = updater((exe, args) => {
        assert.equal(exe, "explorer.exe");
        assert.deepEqual([...args], [releaseUrl]);
        const child = new EventEmitter();
        child.unref = () => {};
        queueMicrotask(() => child.emit("spawn"));
        return child;
    });
    const result = await checker.launchUpdateAction({ releaseUrl });
    assert.equal(result.mode, "browser");
});

test("update button waits for fallback and re-enables after a failed attempt", async () => {
    const messages = [];
    const { promise, resolve } = Promise.withResolvers();
    const { panel } = fixture({ SCUpdateChecker: { launchUpdateAction: () => promise } },
        { ui: { showToast: message => messages.push(message) } });
    let click;
    const button = panel.dom.btnApplyUpdate;
    button.addEventListener = (type, listener) => { if (type === "click") click = listener; };
    panel.preferences.bindPreferences();
    const pending = click();
    assert.equal(button.disabled, true);
    assert.deepEqual(messages, []);
    resolve({ ok: false });
    await pending;
    assert.equal(button.disabled, false);
    assert.deepEqual(messages, ["Could not open updater"]);
});
