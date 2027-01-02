"use strict";
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const client = path.join(__dirname, "..", "client");
const read = rel => fs.readFileSync(path.join(client, rel), "utf8").replace(/\r\n?/g, "\n");
const scripts = Array.from(read("index.html").matchAll(/<script\s+src="\.\/([^"]+)"/g), m => m[1]);
const modules = scripts.filter(name => name.includes("/"));
assert.equal(new Set(scripts).size, scripts.length, "duplicate panel script");
assert.equal(scripts.at(-1), "app.js", "load the entry point last");
for (const file of scripts) {
    assert.match(file, /^(?:[\w-]+\/)*[\w-]+\.js$/);
    assert.ok(fs.existsSync(path.join(client, file)), "Missing script: " + file);
}

const compiled = new Map();
function loadScript(file, context) {
    if (!compiled.has(file)) compiled.set(file, new vm.Script(read(file), { filename: file }));
    return compiled.get(file).runInContext(context);
}
function factories(globals = {}) {
    const ctx = vm.createContext(globals);
    ctx.window = ctx;
    for (const file of modules) loadScript(file, ctx);
    const registry = ctx.SCPanelFactories;
    assert.equal(Object.keys(registry).length, modules.length, "every feature must register once");
    return registry;
}
module.exports = { client, read, scripts, modules, factories, loadScript };

/** Create the same feature graph as CEP, with isolated browser state and injectable host edges. */
function fixture(globals = {}, overrides = {}) {
    const element = () => ({
        value: "", checked: false, textContent: "", dataset: {}, style: { setProperty() {} },
        classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
        addEventListener() {}, querySelectorAll() { return []; }, querySelector() { return null; }
    });
    const context = {
        Audio: class { addEventListener() {} pause() {} },
        document: { getElementById: element, querySelectorAll: () => [], createElement: element },
        SCHostContext: require("../client/hostContext.js"),
        location: { pathname: path.join(client, "index.html") },
        console, setTimeout, clearTimeout, Buffer, ...globals
    };
    const registry = factories(context);
    for (const [key, patch] of Object.entries(overrides)) {
        const original = registry[key];
        assert.equal(typeof original, "function", "Unknown feature " + key);
        registry[key] = panel => Object.assign(original(panel), patch);
    }
    const panel = require("../client/app.js").createPanel(registry);
    return { panel, context };
}
module.exports.fixture = fixture;
