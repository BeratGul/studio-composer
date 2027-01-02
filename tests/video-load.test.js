"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const { setImmediate: settle } = require("node:timers/promises");

const source = fs.readFileSync(require.resolve("../client/previewPlayer"), "utf8");
const webm = Buffer.from([0x1f, 0x43, 0xb6, 0x75, 0x8d, 0xa3, 0x8b, 0x81, 0, 0, 0x80, 1, 2, 3, 4, 5, 6, 7]);
const bounds = () => ({ left: 0, top: 0, width: 160, height: 90, right: 160, bottom: 90 });

function harness(opts = {}) {
    const textures = new Set(), decoders = new Set(), shaders = new Set();
    const raf = new Map(), events = {}, fallback = [];
    let next = 0, time = 0, copies = 0;
    function allocate(set) { const obj = {}; set.add(obj); return obj; }
    const uploads = [], crop = [];
    const gl = new Proxy({
        getUniformLocation: (_, name) => name,
        uniform4f(loc, ...args) { if (loc === "uUvRect") crop.push(args); },
        texImage2D(target, level, format, w, h) { uploads.push([w, h]); },
        createShader: () => allocate(shaders), deleteShader: s => shaders.delete(s),
        getShaderParameter: () => !(opts.fragmentError && shaders.size === 2),
        getProgramParameter: () => true, getExtension: () => null,
        createTexture: () => allocate(textures), deleteTexture: t => textures.delete(t)
    }, { get: (obj, key) => obj[key] || (() => {}) });
    const canvas = { style: {}, getContext: () => gl, getBoundingClientRect: bounds, remove() {},
        addEventListener(name, fn) { events[name] = fn; } };
    class Decoder {
        constructor(init) { this.init = init; this.decodeQueueSize = 0; decoders.add(this); }
        configure() { if (opts.configError) throw Error("unsupported"); this.state = "configured"; }
        close() { decoders.delete(this); this.state = "closed"; }
        flush() { return Promise.resolve(); }
        decode() {
            this.init.output({
                format: "I420", codedWidth: opts.padded ? 8 : 4, codedHeight: opts.padded ? 8 : 4, timestamp: 0,
                visibleRect: { x: opts.padded ? 2 : 0, y: 0, width: 4, height: 4 },
                allocationSize: () => 24, close() {},
                copyTo() {
                    copies++;
                    if (opts.copyError) throw Error("frame copy failed");
                    if (opts.rejectCopy) return Promise.reject(Error("frame copy rejected"));
                    return Promise.resolve([{ offset: 0, stride: 4 }, { offset: 16, stride: 2 }, { offset: 20, stride: 2 }]);
                }
            });
        }
    }
    const promises = { stat: async () => ({ size: webm.length }), readFile: opts.read || (async () => webm) };
    const ctx = {
        window: { devicePixelRatio: 1, require: name => name === "fs" ? { promises } : require(name) },
        document: { createElement: () => canvas }, performance: { now: () => time },
        requestAnimationFrame(fn) { raf.set(++next, fn); return next; },
        cancelAnimationFrame(id) { raf.delete(id); },
        VideoDecoder: Decoder, EncodedVideoChunk: class {}
    };
    vm.runInNewContext(source, ctx, { filename: "previewPlayer.js" });
    const create = () => ctx.window.SCPreviewPlayer.createPreviewEngine({
        container: { appendChild() {}, querySelector: () => null },
        onFallback: card => fallback.push(card), ...opts.engine
    });
    if (opts.fragmentError) return { create, shaders };
    const engine = create();
    function add(path = "sample.webm") {
        const card = { isConnected: true, dataset: { isVisible: "1" }, querySelector: () => ({ getBoundingClientRect: bounds }) };
        assert.ok(engine.registerSlot(card, path));
        return card;
    }
    async function run(count = 3) {
        await settle();
        for (let i = 0; i < count; i++) {
            const current = [...raf.values()];
            raf.clear();
            time += 40;
            for (const fn of current) fn(time);
            await settle();
        }
    }
    return { engine, uploads, crop, textures, decoders, events, raf, add, run, fallback, copies: () => copies };
}

test("detached playing cards release GPU textures and decoder without an explicit unregister", async () => {
    const h = harness();
    const card = h.add();
    await h.run();
    assert.equal(h.textures.size, 3);
    card.isConnected = false;
    await h.run();
    assert.equal(h.decoders.size, 0);
    assert.equal(h.textures.size, 0);
    assert.equal(h.engine.getStats().slots, 0);
    assert.equal(h.raf.size, 0);
});

test("a card removed before its first frame cannot schedule an idle animation loop", async () => {
    const h = harness();
    h.add().isConnected = false;
    await h.run(12);
    assert.equal(h.raf.size, 0);
    assert.equal(h.engine.getStats().slots, 0);
});

test("failed decoder configuration releases the decoder and falls back once", async () => {
    const h = harness({ configError: true });
    h.add();
    await h.run();
    assert.equal(h.fallback.length, 1);
    assert.equal(h.decoders.size, 0);
});

for (const mode of ["copyError", "rejectCopy"]) {
    test(mode + " falls back once and stops scheduling frame copies", async () => {
        const h = harness({ [mode]: true });
        h.add();
        await h.run(12);
        assert.equal(h.fallback.length, 1);
        assert.equal(h.copies(), 1);
        assert.equal(h.decoders.size, 0);
        assert.equal(h.raf.size, 0);
    });
}

test("fragment compilation failure also frees the compiled vertex shader", () => {
    const h = harness({ fragmentError: true });
    assert.throws(h.create, /Shader compile/);
    assert.equal(h.shaders.size, 0);
});

test("invalidating a pending WebM read forces a fresh read for the next registration", async () => {
    let release, reads = 0;
    const h = harness({ read() {
        if (++reads === 1) return new Promise(resolve => { release = resolve; });
        return Promise.resolve(webm);
    } });
    const card = h.add();
    await settle();
    h.engine.unregisterSlot(card);
    h.engine.invalidatePath("sample.webm");
    h.add();
    await h.run();
    release(Buffer.alloc(0));
    await h.run();
    assert.equal(reads, 2);
    assert.equal(h.fallback.length, 0);
    assert.equal(h.textures.size, 3);
    h.engine.destroy();
});

test("repeated scroll and teardown release every registered texture and decoder", async () => {
    const h = harness();
    for (let i = 0; i < 100; i++) {
        const card = h.add(i + ".webm");
        await h.run();
        assert.equal(h.textures.size, 3);
        h.engine.unregisterSlot(card);
        assert.equal(h.textures.size, 0);
        assert.equal(h.decoders.size, 0);
    }
    h.engine.destroy();
    assert.equal(h.raf.size, 0);
});

test("video caches respect byte budgets and discard invalidated entries", async () => {
    const h = harness({ engine: { maxStreamBytes: 2 * webm.length, maxPosterBytes: 24 } });
    for (let i = 0; i < 8; i++) {
        const card = h.add(i + ".webm");
        await h.run();
        h.engine.unregisterSlot(card);
    }
    const info = h.engine.getStats();
    assert.equal(info.cacheSize, 2);
    assert.equal(info.firstFrameCacheSize, 1);
    assert.equal(info.cacheBytes, 2 * webm.length);
    assert.equal(info.firstFrameCacheBytes, 24);
    h.engine.invalidatePath("7.webm");
    assert.equal(h.engine.getStats().firstFrameCacheBytes, 0);
    assert.equal(h.engine.getStats().cacheBytes, webm.length);
    h.engine.destroy();
    assert.equal(h.engine.getStats().cacheBytes, 0);
});

test("a frame larger than its cache budget still renders without evicting other resources", async () => {
    const h = harness({ engine: { maxStreamBytes: 1, maxPosterBytes: 1 } });
    h.add();
    await h.run();
    assert.equal(h.textures.size, 3);
    assert.equal(h.engine.getStats().cacheSize, 0);
    assert.equal(h.engine.getStats().firstFrameCacheSize, 0);
    h.engine.destroy();
});

test("a decoder callback from a previous playback cannot close the replacement decoder", async () => {
    const h = harness();
    const card = h.add();
    await h.run();
    const old = [...h.decoders][0];
    h.engine.restartSlot(card);
    await h.run();
    assert.ok(!h.decoders.has(old));
    old.init.error(Error("late error"));
    assert.equal(h.fallback.length, 0);
    assert.equal(h.decoders.size, 1);
    h.engine.destroy();
});

test("a lost context switches live cards to fallback and cancels the animation loop", async () => {
    const h = harness();
    h.add();
    await h.run();
    h.events.webglcontextlost({ preventDefault() {} });
    assert.equal(h.fallback.length, 1);
    assert.equal(h.decoders.size, 0);
    assert.equal(h.engine.getStats().slots, 0);
    assert.equal(h.raf.size, 0);
    h.engine.destroy();
});

test("padded video uses the copied visible rectangle for both GPU uploads and crop", async () => {
    const h = harness({ padded: true });
    const card = h.add();
    await h.run();
    assert.deepEqual(h.uploads, [[4, 4], [2, 2], [2, 2]]);
    assert.deepEqual(h.crop[0], [0, 0.21875, 1, 0.5625]);
    h.engine.unregisterSlot(card);
    h.add();
    h.engine.drawNow();
    assert.deepEqual(h.uploads.slice(3), [[4, 4], [2, 2], [2, 2]]);
    h.engine.destroy();
});
