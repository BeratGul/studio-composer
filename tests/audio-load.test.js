"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setImmediate: tick } = require("node:timers/promises");
const { fixture } = require("./panelHarness");

const clip = { type: "audio", path: "A.wav", normPath: "a.wav", size: 40, mtimeMs: 100 };
function setup() {
    const live = new Set(), data = new Float32Array(1199);
    const stats = { reads: 0, decodes: 0, urls: 0 };
    const audio = {
        async decodeAudioData() {
            stats.decodes++;
            return { length: data.length, numberOfChannels: 1, sampleRate: 48000,
                duration: data.length / 48000, getChannelData: () => data };
        }
    };
    const events = {};
    const { panel, context } = fixture({
        addEventListener(name, fn) { events[name] = fn; },
        Blob, URL: {
            createObjectURL() { const id = "blob:" + ++stats.urls; live.add(id); return id; },
            revokeObjectURL(id) { live.delete(id); }
        }
    }, {
        environment: { hasNode: true, path: require("node:path"), fs: {
            promises: { async readFile() { stats.reads++; return Buffer.alloc(40); } }
        } },
        playback: { getAudioContext: () => audio },
        waveformCache: { ensureWaveformCacheLoaded() {}, scheduleSaveWaveformCache() {} }
    });
    context.document.addEventListener = () => {};
    panel.focus.setupFocusLossAutoStop();
    return { panel, data, stats, live, audio, close: events.beforeunload };
}

test("a burst of warmups and preview requests reads and decodes one version once", async () => {
    const { panel, stats } = setup();
    panel.model.state.selectedAsset = clip;
    panel.model.state.audioReverse = true;
    for (let i = 0; i < 30; i++) panel.audioRender.preWarmModifiedAudioInRam();
    await panel.waveforms.getOrDecodeAudioBuffer(clip);
    assert.deepEqual(stats, { reads: 1, decodes: 1, urls: 0 });
});

test("overlapping Reverse previews retain one URL with a matching owner", async () => {
    const { panel, stats, live } = setup();
    const urls = await Promise.all(Array.from({ length: 12 }, () => panel.audioRender.getReversedPreviewUrl(clip)));
    assert.equal(stats.urls, 1);
    assert.equal(new Set(urls).size, 1);
    assert.deepEqual(live, new Set(panel.audioRender.reversedBlobUrlCache.values()));
});

test("a failed shared decode can retry", async () => {
    const { panel, audio, stats } = setup();
    const decode = audio.decodeAudioData;
    audio.decodeAudioData = async () => { throw Error("broken"); };
    await assert.rejects(panel.waveforms.getOrDecodeAudioBuffer(clip), /broken/);
    audio.decodeAudioData = decode;
    assert.ok(await panel.waveforms.getOrDecodeAudioBuffer(clip));
    assert.equal(stats.reads, 2);
});

test("the last sample of a short sound affects the waveform even between bucket boundaries", async () => {
    async function draw(last) {
        const { panel, data } = setup();
        data[data.length - 1] = last;
        panel.waveforms.enqueueWaveformDecode(clip, { isConnected: true, querySelector() { return null; } });
        await tick();
        const cache = panel.waveformCache;
        const entry = cache.getEntry(cache.getWaveformCacheKey(clip));
        assert.ok(entry?.svg);
        return entry.svg;
    }
    assert.notEqual(await draw(0), await draw(1));
});

test("a newer file at the same path replaces decoded data and revokes the old URL", async () => {
    const { panel, live, stats } = setup();
    const old = await panel.audioRender.getReversedPreviewUrl(clip);
    const updated = { ...clip, mtimeMs: 101 };

    const next = await panel.audioRender.getReversedPreviewUrl(updated);
    assert.notEqual(next, old);
    assert.deepEqual([...live], [next]);
    assert.equal(stats.decodes, 2);
});

test("a late decode cannot overwrite a newer version of the same file", async () => {
    const { panel, audio } = setup();
    const decode = audio.decodeAudioData;
    let finish;
    audio.decodeAudioData = () => new Promise(resolve => { finish = resolve; });
    const old = panel.waveforms.getOrDecodeAudioBuffer(clip);
    await tick();
    audio.decodeAudioData = decode;
    const updated = { ...clip, size: 120 };
    const current = await panel.waveforms.getOrDecodeAudioBuffer(updated);
    finish(await decode());
    assert.equal(await old, null);
    assert.equal(await panel.waveforms.getOrDecodeAudioBuffer(updated), current);
});

test("closing during a decode leaves no late audio buffer or blob", async () => {
    const { panel, live, close } = setup();
    const request = panel.audioRender.getReversedPreviewUrl(clip);
    close();
    await request;
    assert.equal(panel.waveforms.decodedBufferCache.size, 0);
    assert.equal(live.size, 0);
});

test("repeated Reverse use evicts old URLs and keeps the live set bounded", async () => {
    const { panel, live } = setup();
    for (let i = 0; i < 200; i++) {
        const asset = { ...clip, path: i + ".wav", normPath: i + ".wav" };
        await Promise.all(Array.from({ length: 6 }, () => panel.audioRender.getReversedPreviewUrl(asset)));
        assert.ok(live.size <= 5);
        assert.deepEqual(live, new Set(panel.audioRender.reversedBlobUrlCache.values()));
    }
});

test("closing during a warm Reverse request cannot recreate a blob after cleanup", async () => {
    const { panel, live, close } = setup();
    await panel.waveforms.getOrDecodeAudioBuffer(clip);
    const request = panel.audioRender.getReversedPreviewUrl(clip);
    close();
    await request;
    assert.equal(live.size, 0);
});
