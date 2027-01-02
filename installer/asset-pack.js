"use strict";
// Prepare an independent GitHub Release from a ZIP, or verify existing numbered parts.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const [input, folder, expected] = process.argv.slice(2);
if (!folder || !/^[a-f0-9]{64}$/i.test(expected)) {
    throw Error("Usage: node installer/asset-pack.js <zip|--index> <directory> <expected SHA-256>");
}
const name = n => "AssetPack.zip." + String(n).padStart(3, "0");
const partSize = 1500000000;
const buffer = Buffer.alloc(1024 * 1024);
if (input !== "--index") {
    fs.mkdirSync(folder);
    const fd = fs.openSync(input, "r");
    try {
        let left = fs.fstatSync(fd).size;
        for (let n = 1; left > 0; n++) {
            const out = fs.openSync(path.join(folder, name(n)), "wx");
            try {
                let remaining = Math.min(left, partSize);
                while (remaining > 0) {
                    const bytes = fs.readSync(fd, buffer, 0, Math.min(buffer.length, remaining));
                    if (!bytes) throw Error("Unexpected end of input");
                    fs.writeFileSync(out, buffer.subarray(0, bytes));
                    remaining -= bytes;
                    left -= bytes;
                }
            } finally { fs.closeSync(out); }
        }
    } finally { fs.closeSync(fd); }
}
const full = createHash("sha256");
const parts = [];
const files = fs.readdirSync(folder).filter(f => /^AssetPack\.zip\.\d+$/.test(f)).sort();
if (!files.length || files.length > 128) throw Error("Invalid part count");
for (const file of files) {
    if (file !== name(parts.length + 1)) throw Error("Non-contiguous parts");
    const fd = fs.openSync(path.join(folder, file), "r");
    const hash = createHash("sha256");
    let size = 0;
    try {
        let bytes;
        while ((bytes = fs.readSync(fd, buffer, 0, buffer.length))) {
            size += bytes;
            const chunk = buffer.subarray(0, bytes);
            hash.update(chunk);
            full.update(chunk);
        }
    } finally { fs.closeSync(fd); }
    if (!size || size >= 2 ** 31) throw Error("Invalid release asset size");
    parts.push({size, sha256:hash.digest("hex")});
}
const sha256 = full.digest("hex");
if (sha256 !== expected.toLowerCase()) throw Error("Archive SHA-256 mismatch");
fs.writeFileSync(path.join(folder, "asset-pack.json"), JSON.stringify({ sha256, parts }, null, 2) + "\n", { flag:"wx" });
console.log("Verified", parts.length, "parts", sha256);
