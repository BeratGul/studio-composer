"use strict";
// Check the expanded shipping ZIP against the exact source snapshot used by the tests.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { scripts } = require("./panelHarness");
const [dir, sha] = process.argv.slice(2);
const root = path.resolve(__dirname, "..");
const files = folder => fs.readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter(item => item.isFile())
    .map(item => path.relative(folder, path.join(item.parentPath, item.name)).replaceAll("\\", "/"));

const expected = files(root).filter(name => /^(CSXS|client|jsx)\/|^support_files\/[^/]+\.epr$/.test(name));
expected.push(".debug", "mimetype");
for (const name of expected) {
    const contents = fs.readFileSync(path.join(dir, name));
    if (name !== "client/version.json") {
        assert.ok(contents.equals(fs.readFileSync(path.join(root, name))), "Archive changed " + name);
    }
}
for (const helper of ["SC_PProCmd", "SC_ExportMogrt", "SC_Clipboard", "SC_ThumbGen"]) {
    const name = "support_files/" + helper + ".exe";
    assert.ok(fs.statSync(path.join(dir, name)).size > 4096, "Missing compiled " + helper);
    expected.push(name);
}
const manager = "support_files/StudioComposerInstaller.exe";
expected.push(manager);
assert.ok(fs.readFileSync(path.join(dir, manager)).equals(fs.readFileSync(path.join(root, "installer/StudioComposerInstaller.exe"))));
const stamp = JSON.parse(fs.readFileSync(path.join(dir, "client/version.json"), "utf8"));
assert.equal(stamp.commit, sha);
assert.ok(Number.isFinite(Date.parse(stamp.builtAt)));
const xml = fs.readFileSync(path.join(dir, "CSXS/manifest.xml"), "utf8");
assert.ok(xml.includes('ExtensionBundleVersion="' + stamp.version + '"'));
const actual = files(dir);
assert.ok(!actual.some(name => name.startsWith("assets/") || /\.wav$/i.test(name)), "Sounds belong to the optional Asset Pack");
assert.deepEqual(actual.sort(), [...new Set([...expected, "client/version.json"])].sort());
for (const name of scripts) assert.ok(actual.includes("client/" + name), name);
assert.equal(actual.some(name => /\.(cs|ps1|bak|log|tmp)$/i.test(name)), false);
console.log("Verified", actual.length, "runtime files including", scripts.length, "panel scripts.");
