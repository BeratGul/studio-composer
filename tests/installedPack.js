"use strict";
// Test the optional local library. No paid assets are checked into the repository.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const storage = require("../client/assetStorageManager");
const previewPlayer = require("../client/previewPlayer");
const aepTools = require("../client/aepTools");

module.exports = function verifyInstalledPack() {
    const localSC = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "StudioComposer");
    const apPreviewsDir = path.join(localSC, "AssetPack", "Previews");
    const apTreePath = path.join(localSC, "asset-pack-tree.json");
    const apRaw = fs.readFileSync(apTreePath, "utf8");
    assert.equal(/mister\s*horse|Users\\\\Berat|Users\/Berat|mhpreview|Program Files/i.test(apRaw), false, "asset-pack-tree.json must not contain MH branding, personal paths, or Program Files paths");
    const apTree = JSON.parse(apRaw);
    assert.ok(Array.isArray(apTree) && apTree.length === 3, "asset-pack-tree.json must contain 3 top-level visual categories");
    assert.deepEqual(
        apTree.map((c) => [c.id, c.name]),
        [
            ["3", "Titles & Typography"],
            ["28a", "Transitions"],
            ["16c", "Graphic Components"]
        ]
    );
    const titlesNode = apTree[0];
    const animFontsNode = (titlesNode.children || []).find((c) => c.id === "14ba" && c.name === "Animated Fonts");
    assert.ok(animFontsNode && animFontsNode.type === 0, "Animated Fonts must be a folder inside Titles & Typography");
    assert.equal(animFontsNode.children.length, 5, "Animated Fonts must keep its 5 font families");
    let spItems = 0, missingPreview = 0, afItems = 0;
    const walkSp = (nodes, underAf) => {
        for (const n of nodes) {
            const isAf = underAf || n.id === "14ba";
            if (n.item) {
                spItems++;
                if (isAf) afItems++;
                if (n.item.videoPreview) {
                    const p = path.join(apPreviewsDir, path.basename(n.item.videoPreview));
                    if (!fs.existsSync(p)) missingPreview++;
                }
            }
            if (Array.isArray(n.children)) walkSp(n.children, isAf);
        }
    };
    walkSp(apTree, false);
    assert.equal(afItems, 21, "Animated Fonts inside Titles & Typography must contain all 21 items");
    assert.equal(spItems, 4706, `expected 4706 visual pre-packaged items after pruning Icons/Hand Drawn Stuff/8mm Film/3D Titles, got ${spItems}`);
    assert.equal(missingPreview, 0, "every pre-packaged videoPreview file must exist in %LOCALAPPDATA%/StudioComposer/AssetPack/Previews");

    const sfxDir = path.join(localSC, "Essential Sound Effects");
    let sfxWavCount = 0;
    const sfxTopDirs = fs.readdirSync(sfxDir, { withFileTypes: true }).filter((e) => e.isDirectory()).length;
    (function walkSfx(d) {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
            const fp = path.join(d, e.name);
            if (e.isDirectory()) walkSfx(fp);
            else if (/\.wav$/i.test(e.name)) sfxWavCount++;
        }
    })(sfxDir);
    assert.equal(sfxTopDirs, 38, "Essential Sound Effects folder must have 38 categories");
    assert.equal(sfxWavCount, 1066, "Essential Sound Effects folder must have all 1066 WAV files");

    const sampleWebmDir = apPreviewsDir;
    const firstWebm = fs.readdirSync(sampleWebmDir).find((f) => f.endsWith(".webm"));
    assert.ok(firstWebm, "sample .webm preview must exist");
    const rawWebm = fs.readFileSync(path.join(sampleWebmDir, firstWebm));
    const parsedWebm = previewPlayer.demuxWebM(new Uint8Array(rawWebm.buffer, rawWebm.byteOffset, rawWebm.byteLength));
    assert.ok(parsedWebm && parsedWebm.frames.length > 0, "demuxWebM must parse real pre-packaged .webm frames");
    assert.equal(parsedWebm.codec, "vp8");
    assert.ok(parsedWebm.width > 0 && parsedWebm.height > 0 && parsedWebm.durationMs > 0);
    assert.equal(parsedWebm.frames[0].isKey, true, "first frame must be a keyframe");

    const zlib = require("node:zlib");
    const libDir = path.join(localSC, "AssetPack", "Library");
    const manifestPath = path.join(libDir, "manifest.json");
    assert.equal(fs.existsSync(manifestPath), true, "AssetPack/Library/manifest.json must exist");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const manifestEntries = Object.entries(manifest.items || {});
    assert.equal(manifestEntries.length, 4706, "manifest.json must contain all 4706 materialized items after pruning");
    let missingLibFiles = 0;
    let sample401 = null;
    let sample402 = null;
    const fonts403 = {};
    for (const [id, ent] of manifestEntries) {
        if (ent.type === 401) {
            if (!fs.existsSync(path.join(libDir, ent.file))) missingLibFiles++;
            for (const af of (ent.additionalFootage || [])) {
                if (!fs.existsSync(path.join(libDir, "media", af.file))) missingLibFiles++;
            }
            if (!sample401) sample401 = ent;
        } else if (ent.type === 402) {
            if (!fs.existsSync(path.join(libDir, ent.file))) missingLibFiles++;
            for (const mf of (ent.mediaFiles || [])) {
                if (!fs.existsSync(path.join(libDir, "media", mf))) missingLibFiles++;
            }
            if (!sample402 || ((sample402.mediaFiles || []).length === 0 && (ent.mediaFiles || []).length > 0)) {
                sample402 = ent;
            }
        } else if (ent.type === 403) {
            if (!fs.existsSync(path.join(libDir, ent.atlas))) missingLibFiles++;
            if (/^Gloock$/i.test(ent.name)) fonts403.gloock = ent;
            if (/^Boldshak$/i.test(ent.name)) fonts403.boldshak = ent;
        }
    }
    assert.equal(missingLibFiles, 0, "all materialized manifest files and media dependencies must exist on disk");
    assert.ok(sample401 && sample402 && fonts403.gloock && fonts403.boldshak, "sample 401/402/403 entries must exist in manifest");

    const samplePrprojXml = zlib.gunzipSync(fs.readFileSync(path.join(libDir, sample402.file))).toString("utf8");
    assert.equal(/__SC_MEDIA_DIR__\\/.test(samplePrprojXml), true, "402 sequence .prproj must use __SC_MEDIA_DIR__ placeholder");
    assert.equal(/[\\\/]_stage[\\\/]/i.test(samplePrprojXml), false, "402 sequence .prproj must not contain staging paths");
    assert.equal(/(?:\/Users\/|[A-Za-z]:[\\\/])[^<"]*misterhorse/i.test(samplePrprojXml), false, "402 sequence .prproj must not contain MisterHorse filesystem paths");

    const tmpAepDir = fs.mkdtempSync(path.join(os.tmpdir(), "sc-pack-"));
    try {
        const realMogrtPath = path.join(libDir, sample401.file);
        const mogrtZip = aepTools.readZipEntries(fs.readFileSync(realMogrtPath));
        const aegEnt = mogrtZip.find((e) => /\.aegraphic$/i.test(e.name));
        const aepEnt = aepTools.readZipEntries(aegEnt.data).find((e) => /\.aep$/i.test(e.name));
        const parsedRifx = aepTools.parseRifx(aepEnt.data);
        const reserialized = aepTools.serializeRifx(parsedRifx);
        assert.equal(Buffer.compare(aepEnt.data, reserialized), 0, "RIFX parse/serialize must roundtrip identically byte-for-byte");

        const parsedParams = aepTools.parseAeGraphicParams(realMogrtPath);
        assert.ok(parsedParams && Array.isArray(parsedParams.controls) && parsedParams.controls.length > 0, "parseAeGraphicParams must extract controls from 401 mogrt");

        const patchedMogrt = path.join(tmpAepDir, "vertical.mogrt");
        aepTools.patchMogrtForResolution(realMogrtPath, 1080, 1920, patchedMogrt);
        const patchedParams = aepTools.parseAeGraphicParams(patchedMogrt);
        assert.equal(patchedParams.width, 1080);
        assert.equal(patchedParams.height, 1920);

        const preparedSeq = path.join(tmpAepDir, "prepared.prproj");
        const mediaTestDir = path.join(libDir, "media");
        aepTools.prepareSequencePrproj(path.join(libDir, sample402.file), mediaTestDir, preparedSeq);
        const prepXml = zlib.gunzipSync(fs.readFileSync(preparedSeq)).toString("utf8");
        assert.equal(/__SC_MEDIA_DIR__/.test(prepXml), false, "prepareSequencePrproj must replace __SC_MEDIA_DIR__ placeholders");
        assert.ok(prepXml.includes(path.resolve(mediaTestDir).replace(/&/g, "&amp;")) || (sample402.mediaFiles || []).length === 0);

        for (const [label, fEnt, txt] of [["Gloock", fonts403.gloock, "HELLO WORLD"], ["Boldshak", fonts403.boldshak, "TEST"]]) {
            const atlasPath = path.join(libDir, fEnt.atlas);
            const meta = aepTools.inspectFontAtlas(atlasPath);
            assert.ok(Object.keys(meta.glyphMap).length > 50, `${label} atlas must extract glyphMap`);
            const builtPath = path.join(tmpAepDir, `${label}.mogrt`);
            const built = aepTools.buildAnimatedFontMogrt(atlasPath, fEnt.fontMeta, txt, 1920, 1080, builtPath);
            assert.ok(built.mogrtInfo.duration > 1 && built.mogrtInfo.duration < 20, `${label} generated duration must be realistic`);
            const builtDef = JSON.parse(aepTools.readZipEntries(fs.readFileSync(builtPath)).find((e) => e.name === "definition.json").data.toString("utf8"));
            const silDur = Object.values(builtDef.sourceInfoLocalized || {})[0]?.duration;
            assert.ok(silDur && Math.abs((silDur.value / silDur.scale) - built.mogrtInfo.duration) < 0.05, `${label} sourceInfoLocalized.duration must match computed duration`);
            const fontParams = aepTools.parseAeGraphicParams(builtPath);
            assert.ok(fontParams.controls.length > 0, `${label} built mogrt must parse cleanly`);
        }

        // 21. Animated Font binary integrity across all 21 fonts (Sfdr trailers, per-glyph Layr/OvG2/ldta[64], 0-based CPrp indices, "Text" comp name)
        const walkRifx = (node, pred, out = []) => {
            if (!node) return out;
            if (pred(node)) out.push(node);
            if (node.children) for (const c of node.children) walkRifx(c, pred, out);
            return out;
        };
        const readUtf8 = (node) => (node && node.data ? node.data.toString("utf8").replace(/\0+$/, "") : "");
        const findMainComp = (rifxRoot) => {
            const items = walkRifx(rifxRoot, (n) => n.subType === "Item" && n.children && n.children.some((c) => c.subType === "CIF3" || c.subType === "CIF2" || c.subType === "CIFO"));
            let best = items[0], bestCount = -1;
            for (const it of items) {
                const cif = it.children.find((c) => c.subType === "CIF3") || it.children.find((c) => c.subType === "CIF2") || it.children.find((c) => c.subType === "CIFO");
                const cnt = cif ? cif.children.filter((c) => c.subType === "CCtl").length : 0;
                if (cnt > bestCount) { bestCount = cnt; best = it; }
            }
            return best;
        };
        const fixedLayers = new Set(["Duration - Controls", "Transform - Controls for Premiere", "Controller", "Root"]);
        const all403 = manifestEntries.filter(([, ent]) => ent.type === 403).map(([, ent]) => ent);
        assert.equal(all403.length, 21, "manifest must contain all 21 Animated Fonts");

        for (const fEnt of all403) {
            const textsToCheck = /Gloock|Sharpencil Light/i.test(fEnt.name) ? ["TEXT", "HELLO WORLD"] : ["TEXT"];
            const atlasPath = path.join(libDir, fEnt.atlas);
            for (const sampleText of textsToCheck) {
                const outMogrt = path.join(tmpAepDir, `${fEnt.name.replace(/[^a-z0-9]/gi, "_")}_${sampleText.replace(/\s+/g, "_")}.mogrt`);
                aepTools.buildAnimatedFontMogrt(atlasPath, fEnt.fontMeta, sampleText, 1920, 1080, outMogrt);
                const zEnts = aepTools.readZipEntries(fs.readFileSync(outMogrt));
                const zAeg = zEnts.find((e) => /\.aegraphic$/i.test(e.name));
                const zAep = aepTools.readZipEntries(zAeg.data).find((e) => /\.aep$/i.test(e.name));
                const rx = aepTools.parseRifx(zAep.data);

                // Every non-empty Sfdr must begin with LIST:Item (no orphaned leading trailers from unkept glyphs)
                for (const sfdr of walkRifx(rx, (n) => n.subType === "Sfdr")) {
                    if (sfdr.children && sfdr.children.length > 0) {
                        assert.equal(sfdr.children[0].subType, "Item", `${fEnt.name} (${sampleText}) non-empty Sfdr must start with LIST:Item`);
                    }
                }

                const mainComp = findMainComp(rx);
                assert.ok(mainComp, `${fEnt.name} must have mainComp`);
                assert.equal(readUtf8(mainComp.children.find((c) => c.tag === "Utf8")), "Text", `${fEnt.name} internal .aep comp name must stay "Text"`);

                const idToItem = new Map();
                for (const it of walkRifx(rx, (n) => n.subType === "Item")) {
                    const idta = it.children.find((c) => c.tag === "idta");
                    if (idta && idta.data.length >= 20) idToItem.set(idta.data.readUInt32BE(16), it);
                }

                const glyphLayrs = mainComp.children.filter((c) => c.subType === "Layr" && !fixedLayers.has(readUtf8(c.children.find((x) => x.tag === "Utf8"))));
                const expectedGlyphCount = sampleText.replace(/\s+/g, "").length;
                assert.equal(glyphLayrs.length, expectedGlyphCount, `${fEnt.name} (${sampleText}) glyph Layr count mismatch`);
                for (const gl of glyphLayrs) {
                    const nm = readUtf8(gl.children.find((x) => x.tag === "Utf8"));
                    const ldta = gl.children.find((x) => x.tag === "ldta");
                    const ldName = ldta.data.subarray(64, 96).toString("utf8").replace(/\0+$/, "");
                    assert.equal(ldName, nm, `${fEnt.name} (${sampleText}) ldta[64..95] "${ldName}" must match layer "${nm}"`);
                    const srcCompId = ldta.data.readUInt32BE(40);
                    const srcComp = idToItem.get(srcCompId);
                    assert.ok(srcComp, `${fEnt.name} (${sampleText}) missing glyph source comp ${srcCompId} for "${nm}"`);
                    const srcCif = srcComp.children.find((c) => c.subType === "CIF3");
                    const validUuids = new Set((srcCif ? srcCif.children : []).filter((c) => c.subType === "CCtl").map((c) => readUtf8(c.children.find((x) => x.tag === "Utf8"))));
                    for (const ov of walkRifx(gl, (n) => n.subType === "OvG2")) {
                        for (const u of walkRifx(ov, (n) => n.tag === "Utf8")) {
                            assert.ok(validUuids.has(readUtf8(u)), `${fEnt.name} (${sampleText}) Layr "${nm}" OvG2 UUID ${readUtf8(u)} must belong to compId ${srcCompId}`);
                        }
                    }
                }

                const ctrlLayr = mainComp.children.find((c) => c.subType === "Layr" && readUtf8(c.children.find((x) => x.tag === "Utf8")) === "Controller");
                const ctrlEp = ctrlLayr.children.find((c) => c.subType === "tdgp").children.find((c) => c.subType === "tdgp");
                let nonOffsetEffects = 0, offsetEffects = 0;
                for (let ei = 0; ei < ctrlEp.children.length; ei++) {
                    if (ctrlEp.children[ei].tag === "tdmn" && ctrlEp.children[ei + 1] && ctrlEp.children[ei + 1].subType === "sspc") {
                        const tdgpIn = ctrlEp.children[ei + 1].children.find((x) => x.subType === "tdgp");
                        const tdsnIn = tdgpIn ? tdgpIn.children.find((x) => x.tag === "tdsn") : null;
                        const dName = tdsnIn && tdsnIn.data.subarray(0, 4).toString("ascii") === "Utf8"
                            ? tdsnIn.data.subarray(8, 8 + tdsnIn.data.readUInt32BE(4)).toString("utf8").replace(/\0+$/, "")
                            : "";
                        if (dName.startsWith("Character Offsets : ")) offsetEffects++;
                        else nonOffsetEffects++;
                        ei++;
                    }
                }
                const totalEffects = nonOffsetEffects + offsetEffects;
                for (const cifTag of ["CIF2", "CIF3"]) {
                    const cifNode = mainComp.children.find((c) => c.subType === cifTag);
                    if (!cifNode) continue;
                    const charCctls = cifNode.children.filter((c) => {
                        if (c.subType !== "CCtl") return false;
                        const cps2 = c.children.find((x) => x.subType === "CpS2");
                        const nm = cps2 ? readUtf8(cps2.children.find((x) => x.tag === "Utf8")) : "";
                        return /^\d+\s-\s.$/.test(nm);
                    });
                    assert.equal(charCctls.length, offsetEffects, `${fEnt.name} ${cifTag} Character Offset CCtl count mismatch`);
                    charCctls.forEach((c, idx) => {
                        const cprp = c.children.find((x) => x.subType === "CPrp");
                        const refObj = JSON.parse(readUtf8(cprp.children.find((x) => x.tag === "Utf8")));
                        assert.equal(refObj["1"].index, nonOffsetEffects + idx, `${fEnt.name} ${cifTag} char ${idx} CPrp index must be 0-based`);
                        assert.ok(refObj["1"].index < totalEffects, `${fEnt.name} ${cifTag} char ${idx} CPrp index must not be OOB`);
                    });
                }
            }
        }
    } finally {
        fs.rmSync(tmpAepDir, { recursive: true, force: true });
    }

    // Test extractAepFromMogrt against a real AssetPack .mogrt if present on disk
    const sampleMogrtPath = path.join(localSC, "AssetPack", "Library", "mogrts", "00095514-7e1d-4837-b04a-076e14e7774b-pc.mogrt");
    if (fs.existsSync(sampleMogrtPath)) {
        const tmpExtDir = fs.mkdtempSync(path.join(os.tmpdir(), "sc_test_extract_"));
        try {
            const extInfo = aepTools.extractAepFromMogrt(sampleMogrtPath, tmpExtDir);
            assert.ok(extInfo && extInfo.aepPath && fs.existsSync(extInfo.aepPath), "extractAepFromMogrt must extract .aep file");
            const hdr = fs.readFileSync(extInfo.aepPath).slice(0, 4).toString("ascii");
            assert.equal(hdr, "RIFX", "Extracted .aep must have valid RIFX header");
        } finally {
            fs.rmSync(tmpExtDir, { recursive: true, force: true });
        }
    }

    const realTrans65 = path.join(localSC, "AssetPack", "Library", "sequences", "0079712a-1f60-47ea-915c-50bbd5543b61.prproj");
    if (fs.existsSync(realTrans65)) {
        const zlib65 = require("node:zlib");
        const rawBuf65 = fs.readFileSync(realTrans65);
        const xmlBuf65 = (rawBuf65[0] === 0x1f && rawBuf65[1] === 0x8b) ? zlib65.gunzipSync(rawBuf65) : rawBuf65;
        const realXml65 = xmlBuf65.toString("utf8");
        const realStripped65 = aepTools.stripTransitionWatermarksFromPrprojXml(realXml65);
        assert.equal(realStripped65, realXml65, "On-disk transition .prproj must already have zero active pcadj watermarks or un-bypassed adjustment markers");
    }

    // Real disk junction check on %LOCALAPPDATA%\StudioComposer
    assert.equal(fs.existsSync(path.join(localSC, "AssetPack", "Library", "manifest.json")), true, "Local AssetPack manifest must exist");
    assert.equal(fs.existsSync(path.join(localSC, "StarterPack", "Library", "manifest.json")), true, "Legacy StarterPack junction must keep existing project paths alive");

    // 66.2 Asset Pack consolidation into single category + permanent deletions on disk
    const apTree66 = JSON.parse(fs.readFileSync(path.join(localSC, "asset-pack-tree.json"), "utf8"));
    const tt66 = apTree66.find((n) => n.id === "3");
    const gc66 = apTree66.find((n) => n.id === "16c");
    const tr66 = apTree66.find((n) => n.id === "28a");
    assert.ok(tt66 && gc66 && tr66, "Titles & Typography, Graphic Components and Transitions branches must exist in asset-pack-tree.json");
    assert.equal(tt66.children.some((c) => c.id === "1e26" || /^3d\s*titles$/i.test(c.name)), false, "Titles & Typography/3D Titles must be permanently deleted");
    assert.equal(tt66.children.length, 7, "Titles & Typography must retain its remaining 7 folders");
    assert.equal(gc66.children.some((c) => c.id === "d11" || /^icons$/i.test(c.name)), false, "Graphic Components/Icons must be permanently deleted");
    assert.equal(gc66.children.some((c) => c.id === "2a05" || /^hand drawn stuff$/i.test(c.name)), false, "Graphic Components/Hand Drawn Stuff must be permanently deleted");
    const ov66 = gc66.children.find((c) => c.id === "29db");
    assert.ok(ov66 && ov66.children.length === 11, "Graphic Components/Overlays must stay intact with its remaining 11 subfolders");
    const ovNames66 = [];
    (function walkOv(n) { if (n.item) ovNames66.push(n.name); for (const c of (n.children || [])) walkOv(c); })(ov66);
    assert.equal(ovNames66.some((nm) => /^8mm\s+film/i.test(nm)), false, "Overlays must have zero items starting with 8mm film");
    assert.ok(ovNames66.includes("8mm Frame") && ovNames66.includes("8mm Notch"), "Overlays must preserve non-8mm-film items like 8mm Frame and 8mm Notch");
    assert.ok(tr66.children.some((c) => c.id === "186c"), "Transitions/Hand Drawn must remain untouched");

    // The optional installer and the panel agree on the sound library root.
    const pathsCurrent68 = storage.getDualTierPaths();
    assert.equal(pathsCurrent68.essentialSoundsDir.toLowerCase(), path.join(localSC, "Essential Sound Effects").toLowerCase(), "The SFX root must match the optional pack installation directory");
};
