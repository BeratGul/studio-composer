"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const zlib = require("node:zlib");
const tools = require("../client/aepTools");

// Exercise the private effect writer without adding a production export.
// Replace only the module boundary in a separate VM.
function loadTools(compression = zlib) {
    const file = require.resolve("../client/aepTools");
    const source = fs.readFileSync(file, "utf8");
    const context = {
        Buffer, process: { versions: process.versions },
        require: name => name === "zlib" ? compression : require(name)
    };
    const end = source.lastIndexOf("return {");
    assert.ok(end >= 0);
    vm.runInNewContext(source.slice(0, end) +
        "globalThis.writePoint = setEffectPointDisplayNameAndIndex;\n" +
        source.slice(end), context, { filename: file });
    return context;
}

test("animated font placement writes nested AE point offsets without modifying other data", () => {
    const point = Buffer.alloc(16);
    const other = Buffer.alloc(8, 7);
    const effect = { sspc: { children: [
        { subType: "tdgp", children: [{ tag: "cdat", data: point }] },
        { tag: "cdat", data: other }
    ] } };
    const { writePoint } = loadTools();
    writePoint(effect, "A", -12.25, 43.5);
    writePoint(effect, "A", NaN, 0);
    assert.equal(point.readDoubleBE(0), -12.25);
    assert.equal(point.readDoubleBE(8), 43.5);
    assert.deepEqual(other, Buffer.alloc(8, 7));
});

test("a mismatched ZIP directory checksum rejects a readable entry", () => {
    const zip = tools.writeZipEntries([{ name: "definition.json", data: Buffer.from("{}") }]);
    const directory = zip.readUInt32LE(zip.length - 22 + 16);
    assert.equal(zip.readUInt32LE(directory), 0x02014b50);
    zip[directory + 16] ^= 1;
    assert.throws(() => tools.readZipEntries(zip), /CRC-32.*definition\.json/);
});

test("inflation passes a bounded output size to zlib and propagates a size error", () => {
    // Use a small stand-in limit to avoid allocating a 256 MiB test fixture.
    const zip = tools.writeZipEntries([{ name: "test.txt", data: Buffer.alloc(1024, 65) }]);
    const { SCAepTools } = loadTools({
        inflateRawSync(bytes, options) {
            assert.ok(options?.maxOutputLength > 0 && options.maxOutputLength <= 256 * 1024 * 1024);
            return zlib.inflateRawSync(bytes, { maxOutputLength: 512 });
        }
    });
    assert.throws(() => SCAepTools.readZipEntries(zip), { code: "ERR_BUFFER_TOO_LARGE" });
});
