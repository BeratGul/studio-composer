"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { EventEmitter } = require("node:events");
const { Readable } = require("node:stream");
const { loadScript } = require("./panelHarness");

// CEP exposes Chromium's URL to scripts. Node 17 treats that object as
// request options and the following headers object as the listener.
class PanelURL {
    constructor(input, base) {
        const url = new URL(input, base);
        this.href = url.href;
        this.protocol = url.protocol;
    }
    toString() { return this.href; }
}

function check(responses, calls) {
    const https = {
        get(url, options, listener) {
            const req = new EventEmitter();
            req.setTimeout = () => {};
            req.once("response", typeof url === "string" || url instanceof URL ? listener : options);
            calls.push({ url, headers: options.headers });
            const { status, body, location } = responses.shift();
            const res = Readable.from([Buffer.from(JSON.stringify(body || {}))]);
            res.statusCode = status;
            res.headers = { location };
            queueMicrotask(() => req.emit("response", res));
            return req;
        }
    };
    const context = vm.createContext({
        URL: PanelURL, Buffer,
        require: name => name === "https" ? https : require(name)
    });
    context.window = context;
    loadScript("updateChecker.js", context);
    return context.SCUpdateChecker.checkForUpdates({ localInfo: { version: "1.0.0" } });
}

test("CEP checks GitHub with a Node-compatible URL and release headers", async () => {
    const calls = [];
    const result = await check([{ status: 200, body: { tag_name: "v1.0.0" } }], calls);
    assert.equal(result.ok, true);
    assert.equal(result.hasUpdate, false);
    assert.equal(calls[0].url, "https://api.github.com/repos/BeratGul/studio-composer/releases/latest");
    assert.equal(calls[0].headers.Accept, "application/vnd.github+json");
});

test("CEP follows relative redirects when falling back to the release manifest", async () => {
    const calls = [];
    const result = await check([
        { status: 403 },
        { status: 302, location: "/download/update.json?asset=1" },
        { status: 200, body: { version: "1.1.0" } }
    ], calls);
    assert.equal(result.hasUpdate, true);
    assert.equal(result.source, "github_manifest");
    assert.equal(calls[2].url, "https://github.com/download/update.json?asset=1");
    assert.equal(calls[2].headers.Accept, "application/json");
});
