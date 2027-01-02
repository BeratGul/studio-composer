"use strict";
// Optional Windows integration test. Requires FFmpeg with libvpx and a WebGL2
// browser. The normal test suite uses a deterministic decoder and GPU fixture.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { execFileSync } = require("node:child_process");

const browser = process.env.CHROME_PATH ||
    [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA]
        .filter(Boolean).flatMap(dir => [
            path.join(dir, "Google/Chrome/Application/chrome.exe"),
            path.join(dir, "Microsoft/Edge/Application/msedge.exe")
        ]).find(file => fs.existsSync(file));
assert.ok(browser, "Set CHROME_PATH to Chrome or Edge");

// Only the filesystem and animation clock are simulated inside the temporary page.
function prepare(base64) {
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    window.require = () => ({ promises: {
        stat: async () => ({ size: bytes.length }), readFile: async () => bytes
    } });
    window.requestAnimationFrame = fn => setTimeout(() => fn(performance.now()), 10);
    window.cancelAnimationFrame = clearTimeout;
    window.onerror = msg => { document.querySelector("output").textContent = String(msg); };
}

function exercise(iterations) {
    const result = document.querySelector("output");
    const container = document.querySelector("main");
    const card = container.querySelector("section");
    const engine = SCPreviewPlayer.createPreviewEngine({
        container, onFallback() { result.textContent = "Unexpected decoder fallback"; }
    });
    if (!engine) throw Error("WebGL2 unavailable");
    engine.setPaused(true);
    const gl = container.querySelector("canvas").getContext("webgl2");
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const backend = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : "WebGL2";
    let count = 0;
    function next() {
        engine.registerSlot(card, count + ".webm");
        let waits = 0;
        setTimeout(function inspect() {
            if (result.textContent !== "waiting") return;
            engine.drawNow();
            const pixel = new Uint8Array(4);
            gl.readPixels(32, 32, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
            const error = gl.getError();
            if (!error && !pixel[3] && waits++ < 300) return setTimeout(inspect, 10);
            if (error || !pixel.every(x => x >= 250)) {
                throw Error("Frame " + count + " RGBA " + pixel + " GL error " + error);
            }
            engine.unregisterSlot(card);
            const info = engine.getStats();
            if (info.slots || info.activeDecoders || info.activePosterDecoders ||
                info.firstFrameCacheSize > 256 || info.cacheSize > 128) throw Error(JSON.stringify(info));
            if (++count < iterations) next();
            else {
                engine.destroy();
                result.textContent = "PASS " + count + " frames on " + backend;
            }
        }, 70);
    }
    next();
}

const iterations = Number(process.argv[2] || 20);
assert.ok(Number.isInteger(iterations) && iterations >= 1 && iterations <= 1000);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sc-video-"));
try {
    fs.copyFileSync(require.resolve("../client/previewPlayer"), path.join(tmp, "previewPlayer.js"));
    for (const codec of ["libvpx", "libvpx-vp9"]) {
        const file = path.join(tmp, codec + ".webm");
        execFileSync("ffmpeg", ["-nostdin", "-loglevel", "error", "-f", "lavfi", "-i",
            "color=c=white:size=64x64:rate=10:duration=1", "-an", "-c:v", codec, "-pix_fmt", "yuv420p", file],
            { windowsHide: true, timeout: 15000 });
        const entry = path.join(tmp, "index.html");
        fs.writeFileSync(entry, '<!DOCTYPE html><main style="position:relative;width:64px;height:64px">' +
            '<section data-is-visible="1"><div class="grid-view-item__preview" style="width:64px;height:64px"></div>' +
            '</section></main><output>waiting</output><script>(' + prepare + ')("' + fs.readFileSync(file, "base64") +
            '")</script><script src="previewPlayer.js"></script><script>(' + exercise + ')(' + iterations + ')</script>');
        const html = execFileSync(browser, ["--headless", "--no-first-run", "--no-default-browser-check",
            "--disable-background-networking", "--user-data-dir=" + path.join(tmp, codec + "-profile"),
            "--virtual-time-budget=" + (iterations * 500 + 10000), "--dump-dom", pathToFileURL(entry).href],
            { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 90000, windowsHide: true });
        const message = html.match(/<output>([^<]*)<\/output>/)?.[1];
        assert.ok(message?.startsWith("PASS "), codec + " " + message);
        console.log(codec, message);
    }
} finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 4 });
}
