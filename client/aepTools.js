/* Studio Composer - Pure Node.js ZIP / RIFX(.aep) / MOGRT / PRPROJ / Animated Font Engine */
(function (root, factory) {
    var api = factory();
    if (root) root.SCAepTools = api;
    if (typeof module === "object" && module.exports) {
        module.exports = api;
    }
})(typeof window !== "undefined" ? window : globalThis, function () {
    "use strict";

    const hasNode = (typeof window !== "undefined" && typeof window.require === "function") ||
        (typeof process === "object" && process && process.versions && process.versions.node && typeof require === "function");
    const nodeRequire = (typeof window !== "undefined" && typeof window.require === "function")
        ? window.require
        : (typeof require === "function" ? require : null);
    const fs = hasNode && nodeRequire ? nodeRequire("fs") : null;
    const path = hasNode && nodeRequire ? nodeRequire("path") : null;
    const zlib = hasNode && nodeRequire ? nodeRequire("zlib") : null;
    const crypto = hasNode && nodeRequire ? nodeRequire("crypto") : null;

    // ================= ZERO-DEPENDENCY IN-MEMORY ZIP READER / WRITER =================
    const CRC_TABLE = (() => {
        const tbl = new Uint32Array(256);
        for (let i = 0; i < 256; i++) {
            let c = i;
            for (let k = 0; k < 8; k++) {
                c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
            }
            tbl[i] = c >>> 0;
        }
        return tbl;
    })();

    function crc32(buf) {
        let crc = 0xffffffff;
        for (let i = 0; i < buf.length; i++) {
            crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
        }
        return (crc ^ 0xffffffff) >>> 0;
    }

    /**
     * Reads all file entries from a ZIP Buffer using the Central Directory (handles data descriptors safely).
     * Returns Array<{ name: string, data: Buffer, method: number }>.
     */
    function readZipEntries(buf, nameFilterFn) {
        if (!zlib) throw new Error("Node zlib unavailable");
        if (!Buffer.isBuffer(buf) || buf.length < 22) {
            throw new Error("Invalid ZIP buffer");
        }
        // Locate End of Central Directory (0x06054b50) scanning backward up to 64KB + 22 bytes
        const minOff = Math.max(0, buf.length - 65557);
        let eocdOff = -1;
        for (let i = buf.length - 22; i >= minOff; i--) {
            if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) {
                const cmtLen = buf.readUInt16LE(i + 20);
                if (i + 22 + cmtLen === buf.length) {
                    eocdOff = i;
                    break;
                }
            }
        }
        if (eocdOff < 0) throw new Error("ZIP EOCD signature not found");

        const totalEntries = buf.readUInt16LE(eocdOff + 10);
        const cdOffset = buf.readUInt32LE(eocdOff + 16);
        const entries = [];
        let pos = cdOffset;

        for (let i = 0; i < totalEntries; i++) {
            if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) {
                throw new Error("Corrupt ZIP Central Directory entry");
            }
            const method = buf.readUInt16LE(pos + 10);
            const expectedCrc = buf.readUInt32LE(pos + 16);
            const compSize = buf.readUInt32LE(pos + 20);
            const nameLen = buf.readUInt16LE(pos + 28);
            const extraLen = buf.readUInt16LE(pos + 30);
            const cmtLen = buf.readUInt16LE(pos + 32);
            const localOff = buf.readUInt32LE(pos + 42);
            if (pos + 46 + nameLen + extraLen + cmtLen > buf.length) {
                throw new Error("Truncated ZIP Central Directory entry");
            }
            const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
            pos += 46 + nameLen + extraLen + cmtLen;

            if (typeof nameFilterFn === "function" && !nameFilterFn(name)) {
                continue;
            }

            if (localOff + 30 > buf.length || buf.readUInt32LE(localOff) !== 0x04034b50) {
                throw new Error("Corrupt ZIP local file header for " + name);
            }
            const lNameLen = buf.readUInt16LE(localOff + 26);
            const lExtraLen = buf.readUInt16LE(localOff + 28);
            const dataStart = localOff + 30 + lNameLen + lExtraLen;
            if (dataStart + compSize > buf.length) {
                throw new Error("Truncated ZIP entry data for " + name);
            }
            const compSlice = buf.subarray(dataStart, dataStart + compSize);

            if (name.endsWith("/") && compSize === 0) {
                entries.push({ name, data: Buffer.alloc(0), method });
                continue;
            }
            let data;
            if (method === 0) {
                data = Buffer.from(compSlice);
            } else if (method === 8) {
                data = zlib.inflateRawSync(compSlice, { maxOutputLength: 256 * 1024 * 1024 });
            } else {
                throw new Error(`Unsupported ZIP compression method ${method} for ${name}`);
            }
            if (crc32(data) !== expectedCrc) {
                throw new Error(`CRC-32 mismatch for ZIP entry ${name}`);
            }
            entries.push({ name, data, method });
        }
        return entries;
    }

    /**
     * Writes an array of { name, data, method? } into a valid ZIP Buffer (UTF-8 filenames, CRC-32 verified).
     * When opts.fast is true, stores already-compressed nested/media entries uncompressed and uses fast deflate (level 1).
     */
    function writeZipEntries(entries, opts) {
        if (!zlib) throw new Error("Node zlib unavailable");
        const fast = Boolean(opts && opts.fast);
        const deflateLevel = fast ? 1 : 6;
        const localParts = [];
        const cdParts = [];
        let offset = 0;

        for (const ent of entries) {
            const nameBuf = Buffer.from(ent.name, "utf8");
            const raw = Buffer.isBuffer(ent.data) ? ent.data : Buffer.from(ent.data);
            const isPrecompressed = fast && /\.(aegraphic|png|jpe?g|webp|mp4|webm|mov|mp3|aac|ogg|wav|zip|mogrt)$/i.test(ent.name);
            const wantStore = ent.method === 0 || raw.length === 0 || isPrecompressed;
            let comp = wantStore ? raw : zlib.deflateRawSync(raw, { level: deflateLevel });
            let method = wantStore ? 0 : 8;
            if (!wantStore && comp.length >= raw.length) {
                comp = raw;
                method = 0;
            }
            const crc = crc32(raw);

            const lfh = Buffer.alloc(30);
            lfh.writeUInt32LE(0x04034b50, 0);
            lfh.writeUInt16LE(20, 4);
            lfh.writeUInt16LE(0x0800, 6); // UTF-8 bit
            lfh.writeUInt16LE(method, 8);
            lfh.writeUInt16LE(0, 10);
            lfh.writeUInt16LE(0x5421, 12);
            lfh.writeUInt32LE(crc, 14);
            lfh.writeUInt32LE(comp.length, 18);
            lfh.writeUInt32LE(raw.length, 22);
            lfh.writeUInt16LE(nameBuf.length, 26);
            lfh.writeUInt16LE(0, 28);

            localParts.push(lfh, nameBuf, comp);

            const cdh = Buffer.alloc(46);
            cdh.writeUInt32LE(0x02014b50, 0);
            cdh.writeUInt16LE(20, 4);
            cdh.writeUInt16LE(20, 6);
            cdh.writeUInt16LE(0x0800, 8);
            cdh.writeUInt16LE(method, 10);
            cdh.writeUInt16LE(0, 12);
            cdh.writeUInt16LE(0x5421, 14);
            cdh.writeUInt32LE(crc, 16);
            cdh.writeUInt32LE(comp.length, 20);
            cdh.writeUInt32LE(raw.length, 24);
            cdh.writeUInt16LE(nameBuf.length, 28);
            cdh.writeUInt16LE(0, 30);
            cdh.writeUInt16LE(0, 32);
            cdh.writeUInt16LE(0, 34);
            cdh.writeUInt16LE(0, 36);
            cdh.writeUInt32LE(0, 38);
            cdh.writeUInt32LE(offset, 42);

            cdParts.push(cdh, nameBuf);
            offset += 30 + nameBuf.length + comp.length;
        }

        const cdBuf = Buffer.concat(cdParts);
        const eocd = Buffer.alloc(22);
        eocd.writeUInt32LE(0x06054b50, 0);
        eocd.writeUInt16LE(0, 4);
        eocd.writeUInt16LE(0, 6);
        eocd.writeUInt16LE(entries.length, 8);
        eocd.writeUInt16LE(entries.length, 10);
        eocd.writeUInt32LE(cdBuf.length, 12);
        eocd.writeUInt32LE(offset, 16);
        eocd.writeUInt16LE(0, 20);

        return Buffer.concat([...localParts, cdBuf, eocd]);
    }

    // ================= AFTER EFFECTS RIFX (.aep) PARSER & SERIALIZER =================
    function isValidRifxSubchunks(buf, start, end) {
        if (start === end) return true;
        let off = start;
        let count = 0;
        while (off + 8 <= end) {
            for (let i = 0; i < 4; i++) {
                const c = buf[off + i];
                if (c < 0x20 || c > 0x7e) return false;
            }
            const tag = buf.subarray(off, off + 4).toString("ascii");
            const size = buf.readUInt32BE(off + 4);
            const dataStart = off + 8;
            if (dataStart + size > end) return false;
            if ((tag === "LIST" || tag === "RIFX") && size < 4) return false;
            count++;
            const nextOff = dataStart + size + (size & 1);
            if (nextOff > end) return nextOff - 1 === end && (size & 1) === 1;
            off = nextOff;
        }
        return count > 0 && off === end;
    }

    function parseRifxRange(buf, start, end) {
        const nodes = [];
        let off = start;
        while (off + 8 <= end) {
            const tag = buf.subarray(off, off + 4).toString("ascii");
            const size = buf.readUInt32BE(off + 4);
            const dataStart = off + 8;
            const dataEnd = Math.min(end, dataStart + size);
            if (tag === "RIFX" || tag === "LIST") {
                if (dataEnd - dataStart < 4) {
                    throw new Error(`Truncated ${tag} chunk (${dataEnd - dataStart} bytes)`);
                }
                const subType = buf.subarray(dataStart, dataStart + 4).toString("ascii");
                if (subType === "btdk" || !isValidRifxSubchunks(buf, dataStart + 4, dataEnd)) {
                    nodes.push({
                        tag,
                        subType,
                        rawBody: Buffer.from(buf.subarray(dataStart + 4, dataEnd))
                    });
                } else {
                    nodes.push({
                        tag,
                        subType,
                        children: parseRifxRange(buf, dataStart + 4, dataEnd)
                    });
                }
            } else {
                nodes.push({
                    tag,
                    data: Buffer.from(buf.subarray(dataStart, dataEnd))
                });
            }
            off = dataEnd + (size & 1);
        }
        return nodes;
    }

    function parseRifx(buf) {
        const roots = parseRifxRange(buf, 0, buf.length);
        if (roots.length === 0 || roots[0].tag !== "RIFX") throw new Error("Empty or invalid RIFX buffer");
        return roots[0];
    }

    function serializeRifx(node) {
        if (node.rawBody !== undefined) {
            const body = Buffer.concat([Buffer.from(node.subType, "ascii"), node.rawBody]);
            const pad = (body.length & 1) ? Buffer.alloc(1, 0) : Buffer.alloc(0);
            const hdr = Buffer.alloc(8);
            hdr.write(node.tag, 0, 4, "ascii");
            hdr.writeUInt32BE(body.length, 4);
            return Buffer.concat([hdr, body, pad]);
        }
        if (node.children) {
            const inner = [Buffer.from(node.subType, "ascii")];
            for (let i = 0; i < node.children.length; i++) {
                inner.push(serializeRifx(node.children[i]));
            }
            const body = Buffer.concat(inner);
            const pad = (body.length & 1) ? Buffer.alloc(1, 0) : Buffer.alloc(0);
            const hdr = Buffer.alloc(8);
            hdr.write(node.tag, 0, 4, "ascii");
            hdr.writeUInt32BE(body.length, 4);
            return Buffer.concat([hdr, body, pad]);
        }
        const raw = node.data || Buffer.alloc(0);
        const pad = (raw.length & 1) ? Buffer.alloc(1, 0) : Buffer.alloc(0);
        const hdr = Buffer.alloc(8);
        hdr.write(node.tag, 0, 4, "ascii");
        hdr.writeUInt32BE(raw.length, 4);
        return Buffer.concat([hdr, raw, pad]);
    }

    function cloneRifxNode(node) {
        if (node.rawBody !== undefined) {
            return {
                tag: node.tag,
                subType: node.subType,
                rawBody: Buffer.from(node.rawBody)
            };
        }
        if (node.children) {
            return {
                tag: node.tag,
                subType: node.subType,
                children: node.children.map(cloneRifxNode)
            };
        }
        return {
            tag: node.tag,
            data: Buffer.from(node.data)
        };
    }

    function findRifxNodes(node, pred, out = []) {
        if (!node) return out;
        if (pred(node)) out.push(node);
        if (node.children) {
            for (const c of node.children) findRifxNodes(c, pred, out);
        }
        return out;
    }

    function readUtf8Chunk(node) {
        if (!node || !node.data) return "";
        return node.data.toString("utf8").replace(/\0+$/, "");
    }

    function makeUtf8Chunk(str) {
        return { tag: "Utf8", data: Buffer.from(String(str), "utf8") };
    }

    function makeTdsnChunk(str) {
        // After Effects tdsn chunks embed ASCII "Utf8" + uint32BE(byteLen) + UTF-8 string
        const sBuf = Buffer.from(String(str), "utf8");
        const out = Buffer.alloc(8 + sBuf.length);
        out.write("Utf8", 0, 4, "ascii");
        out.writeUInt32BE(sBuf.length, 4);
        sBuf.copy(out, 8);
        return { tag: "tdsn", data: out };
    }

    function readTdsnChunk(node) {
        if (!node || !node.data || node.data.length < 8) return "";
        if (node.data.subarray(0, 4).toString("ascii") === "Utf8") {
            const len = node.data.readUInt32BE(4);
            return node.data.subarray(8, Math.min(node.data.length, 8 + len)).toString("utf8").replace(/\0+$/, "");
        }
        return node.data.toString("utf8").replace(/\0+$/, "");
    }

    // ================= PURE-NODE AE GRAPHIC PARAMS EXTRACTOR =================
    function colorFloatsToHex(buf) {
        if (!buf || buf.length < 12) return "000000";
        const hexByte = (v) => {
            const clamped = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
            return Math.round(clamped * 255).toString(16).padStart(2, "0");
        };
        return hexByte(buf.readFloatBE(0)) + hexByte(buf.readFloatBE(4)) + hexByte(buf.readFloatBE(8));
    }

    function extractAepBufferFromFile(filePathOrBuf) {
        let rawBuf;
        if (Buffer.isBuffer(filePathOrBuf)) {
            rawBuf = filePathOrBuf;
        } else {
            if (!fs) throw new Error("Node fs unavailable");
            rawBuf = fs.readFileSync(String(filePathOrBuf));
        }
        const entries = readZipEntries(rawBuf);
        const aegEntry = entries.find((e) => /\.aegraphic$/i.test(e.name));
        const aegEntries = aegEntry ? readZipEntries(aegEntry.data) : entries;
        const aepEntry = aegEntries.find((e) => /\.aep$/i.test(e.name));
        if (!aepEntry) throw new Error("No .aep entry found inside AE graphic archive");
        return aepEntry.data;
    }

    function findMainCapsuleCompAndCif(rifxRoot) {
        const itemsWithCif = findRifxNodes(rifxRoot, (n) => {
            if (n.subType !== "Item" || !n.children) return false;
            return n.children.some((c) => c.subType === "CIF3" || c.subType === "CIF2" || c.subType === "CIFO");
        });
        if (itemsWithCif.length === 0) {
            throw new Error("No Essential Graphics CIF container found in .aep");
        }
        // Choose the comp Item that owns the CIF3 (or CIF2/CIFO) with the largest number of CCtl children
        let bestItem = itemsWithCif[0];
        let bestCif = null;
        let bestCount = -1;
        for (const item of itemsWithCif) {
            const cif = item.children.find((c) => c.subType === "CIF3")
                || item.children.find((c) => c.subType === "CIF2")
                || item.children.find((c) => c.subType === "CIFO");
            const count = cif ? cif.children.filter((c) => c.subType === "CCtl").length : 0;
            if (count > bestCount || (count === bestCount && item.children.some((c) => c.subType === "cdta"))) {
                bestCount = count;
                bestItem = item;
                bestCif = cif;
            }
        }
        return { compItem: bestItem, cif: bestCif };
    }

    function parseCCtlNode(cctl) {
        const kids = cctl.children || [];
        const cps2 = kids.find((c) => c.subType === "CpS2") || kids.find((c) => c.subType === "CapS");
        const nameUtf8 = (cps2 && Array.isArray(cps2.children)) ? cps2.children.find((c) => c.tag === "Utf8") : null;
        const name = nameUtf8 ? readUtf8Chunk(nameUtf8) : "";
        const idNode = kids.find((c) => c.tag === "Utf8");
        const id = idNode ? readUtf8Chunk(idNode) : "";
        const ctypNode = kids.find((c) => c.tag === "CTyp");
        const type = ctypNode && ctypNode.data.length >= 4 ? ctypNode.data.readUInt32BE(0) : 0;

        const cvalNode = kids.find((c) => c.tag === "CVal");
        const cdefNode = kids.find((c) => c.tag === "CDef");
        const valNode = cdefNode || cvalNode;
        const sminNode = kids.find((c) => c.tag === "Smin");
        const smaxNode = kids.find((c) => c.tag === "Smax");
        const stvcNode = kids.find((c) => c.subType === "StVc");

        switch (type) {
            case 1: { // Checkbox
                const b = valNode && valNode.data.length >= 1 ? valNode.data[valNode.data.length - 1] !== 0 : false;
                return { type: 1, id, name, default: b };
            }
            case 2: { // Slider
                const defVal = valNode && valNode.data.length >= 8 ? valNode.data.readDoubleBE(0) : 0;
                const sliderMin = sminNode && sminNode.data.length >= 8 ? sminNode.data.readDoubleBE(0) : 0;
                const sliderMax = smaxNode && smaxNode.data.length >= 8 ? smaxNode.data.readDoubleBE(0) : 100;
                return { type: 2, id, name, sliderMin, sliderMax, default: defVal };
            }
            case 3: { // Angle
                const defVal = valNode && valNode.data.length >= 8 ? valNode.data.readDoubleBE(0) : 0;
                return { type: 3, id, name, default: defVal };
            }
            case 4: { // Color (4 float32 RGBA BE -> 6-char lowercase hex)
                return { type: 4, id, name, default: colorFloatsToHex(valNode ? valNode.data : null) };
            }
            case 5:
            case 9: { // Point2D / Point2DExt
                const x = valNode && valNode.data.length >= 16 ? valNode.data.readDoubleBE(0) : 0;
                const y = valNode && valNode.data.length >= 16 ? valNode.data.readDoubleBE(8) : 0;
                return { type, id, name, default: { x, y } };
            }
            case 6: { // Text
                const ctypIdx = kids.findIndex((c) => c.tag === "CTyp");
                const afterUtf8s = [];
                for (let i = Math.max(0, ctypIdx + 1); i < kids.length; i++) {
                    if (kids[i].tag === "Utf8") afterUtf8s.push(readUtf8Chunk(kids[i]));
                }
                const textEditValue = afterUtf8s.length >= 2 ? afterUtf8s[1] : (afterUtf8s[0] || "");
                let fonteditinfo = {};
                const fontJsonStr = afterUtf8s.find((s) => s.startsWith("{") && s.includes("capPropFontEdit"));
                if (fontJsonStr) {
                    try { fonteditinfo = JSON.parse(fontJsonStr); } catch (e) {}
                }
                return {
                    type: 6,
                    id,
                    name,
                    default: { textEditValue, fonteditinfo }
                };
            }
            case 8: { // Comment (including mhpc-meta base64 JSON)
                const ctypIdx = kids.findIndex((c) => c.tag === "CTyp");
                const afterUtf8s = [];
                for (let i = Math.max(0, ctypIdx + 1); i < kids.length; i++) {
                    if (kids[i].tag === "Utf8") afterUtf8s.push(readUtf8Chunk(kids[i]));
                }
                const comment = afterUtf8s.length >= 2 ? afterUtf8s[1] : (afterUtf8s[0] || "");
                return { type: 8, id, name, comment };
            }
            case 10: { // Group
                const children = (stvcNode && Array.isArray(stvcNode.children))
                    ? stvcNode.children.filter((c) => c.tag === "Utf8").map(readUtf8Chunk)
                    : [];
                return { type: 10, id, name, children };
            }
            case 13: { // Dropdown (RIFX stores 1-based index; Editor expects 0-based default)
                const rawIdx = valNode && valNode.data.length >= 4 ? valNode.data.readUInt32BE(0) : 1;
                const defIdx = Math.max(0, rawIdx - 1);
                const items = (stvcNode && Array.isArray(stvcNode.children))
                    ? stvcNode.children.filter((c) => c.tag === "Utf8").map(readUtf8Chunk)
                    : [];
                return { type: 13, id, name, default: defIdx, items };
            }
            case 14: { // Media replacement
                return { type: 14, id, name };
            }
            default: {
                return { type, id, name };
            }
        }
    }

    /**
     * Parses a .aegraphic (or .mogrt) file and returns { name, id, width, height, controls }
     * matching MHPC's Content.getAeGraphicParams output.
     */
    function parseAeGraphicParams(filePathOrBuf) {
        const aepBuf = extractAepBufferFromFile(filePathOrBuf);
        const rifxRoot = parseRifx(aepBuf);
        const { compItem, cif } = findMainCapsuleCompAndCif(rifxRoot);

        const nameNode = compItem.children.find((c) => c.tag === "Utf8");
        const idtaNode = compItem.children.find((c) => c.tag === "idta");
        const cdtaNode = compItem.children.find((c) => c.tag === "cdta");

        const name = nameNode ? readUtf8Chunk(nameNode) : "";
        const id = idtaNode && idtaNode.data.length >= 20 ? idtaNode.data.readUInt32BE(16) : 0;
        const width = cdtaNode && cdtaNode.data.length >= 144 ? cdtaNode.data.readUInt16BE(140) : 1920;
        const height = cdtaNode && cdtaNode.data.length >= 144 ? cdtaNode.data.readUInt16BE(142) : 1080;

        const controls = cif
            ? cif.children.filter((c) => c.subType === "CCtl").map(parseCCtlNode)
            : [];

        return { name, id, width, height, controls };
    }

    // ================= MOGRT RESOLUTION PATCHER (1920x1080 -> WxH) =================
    function patchCenterPointsInRifxCifs(compItem, oldW, oldH, newW, newH) {
        const oldHalfX = oldW * 0.5;
        const oldHalfY = oldH * 0.5;
        const newHalfX = newW * 0.5;
        const newHalfY = newH * 0.5;
        const cifs = compItem.children.filter((c) => c.subType === "CIFO" || c.subType === "CIF2" || c.subType === "CIF3");
        for (const cif of cifs) {
            for (const cctl of cif.children) {
                if (cctl.subType !== "CCtl" || !cctl.children) continue;
                const ctyp = cctl.children.find((c) => c.tag === "CTyp");
                const t = ctyp && ctyp.data.length >= 4 ? ctyp.data.readUInt32BE(0) : 0;
                if (t !== 5 && t !== 9) continue;
                for (const tagName of ["CVal", "CDef"]) {
                    const node = cctl.children.find((c) => c.tag === tagName);
                    if (node && node.data.length === 16) {
                        const x = node.data.readDoubleBE(0);
                        const y = node.data.readDoubleBE(8);
                        if (Math.abs(x - oldHalfX) < 1e-6 && Math.abs(y - oldHalfY) < 1e-6) {
                            node.data.writeDoubleBE(newHalfX, 0);
                            node.data.writeDoubleBE(newHalfY, 8);
                        }
                    }
                }
            }
        }
    }

    function patchDefinitionJsonForResolution(defObj, oldW, oldH, newW, newH) {
        const resSuffixRe = new RegExp(`\\b${oldW}x${oldH}\\b`, "g");
        const nextSuffix = `${newW}x${newH}`;
        if (typeof defObj.capsuleName === "string") {
            defObj.capsuleName = defObj.capsuleName.replace(resSuffixRe, nextSuffix);
        }
        if (defObj.capsuleNameLocalized && Array.isArray(defObj.capsuleNameLocalized.strDB)) {
            for (const entry of defObj.capsuleNameLocalized.strDB) {
                if (entry && typeof entry.str === "string") {
                    entry.str = entry.str.replace(resSuffixRe, nextSuffix);
                }
            }
        }
        const oldHalfX = oldW * 0.5;
        const oldHalfY = oldH * 0.5;
        if (Array.isArray(defObj.clientControls)) {
            for (const ctrl of defObj.clientControls) {
                if ((ctrl.type === 5 || ctrl.type === 9) && ctrl.value &&
                    Math.abs(Number(ctrl.value.x) - oldHalfX) < 1e-6 &&
                    Math.abs(Number(ctrl.value.y) - oldHalfY) < 1e-6) {
                    ctrl.value.x = newW * 0.5;
                    ctrl.value.y = newH * 0.5;
                }
            }
        }
        if (defObj.sourceInfoLocalized && typeof defObj.sourceInfoLocalized === "object") {
            for (const sil of Object.values(defObj.sourceInfoLocalized)) {
                if (!sil || typeof sil !== "object") continue;
                if (typeof sil.name === "string") sil.name = sil.name.replace(resSuffixRe, nextSuffix);
                if (sil.framesize && sil.framesize.size) {
                    sil.framesize.size.x = newW;
                    sil.framesize.size.y = newH;
                }
                if (sil.capsuleparams) {
                    try {
                        const isStr = typeof sil.capsuleparams === "string";
                        const cp = isStr ? JSON.parse(sil.capsuleparams) : sil.capsuleparams;
                        if (cp && Array.isArray(cp.capParams)) {
                            for (const p of cp.capParams) {
                                if (Array.isArray(p.capPropDefault) && p.capPropDefault.length === 2 &&
                                    Math.abs(Number(p.capPropDefault[0]) - oldHalfX) < 1e-6 &&
                                    Math.abs(Number(p.capPropDefault[1]) - oldHalfY) < 1e-6) {
                                    p.capPropDefault[0] = newW * 0.5;
                                    p.capPropDefault[1] = newH * 0.5;
                                }
                            }
                            if (isStr) sil.capsuleparams = JSON.stringify(cp);
                        }
                    } catch (e) {}
                }
            }
        }
        return defObj;
    }

    /**
     * Produces a sequence-resolution-matched .mogrt at outMogrtPath (copies untouched if resolution already matches).
     */
    function patchMogrtForResolution(srcMogrtPath, targetWidth, targetHeight, outMogrtPath) {
        if (!fs) throw new Error("Node fs unavailable");
        const w = Math.max(16, Math.min(30000, Math.round(Number(targetWidth) || 1920)));
        const h = Math.max(16, Math.min(30000, Math.round(Number(targetHeight) || 1080)));
        if (w === 1920 && h === 1080) {
            if (path.resolve(srcMogrtPath) !== path.resolve(outMogrtPath)) {
                fs.copyFileSync(srcMogrtPath, outMogrtPath);
            }
            return outMogrtPath;
        }
        const mogrtEntries = readZipEntries(fs.readFileSync(srcMogrtPath));
        for (const ent of mogrtEntries) {
            if (ent.name === "definition.json") {
                const defObj = patchDefinitionJsonForResolution(JSON.parse(ent.data.toString("utf8")), 1920, 1080, w, h);
                ent.data = Buffer.from(JSON.stringify(defObj), "utf8");
            } else if (/\.aegraphic$/i.test(ent.name)) {
                const aegEntries = readZipEntries(ent.data);
                for (const sub of aegEntries) {
                    if (/\.aep$/i.test(sub.name)) {
                        const rifx = parseRifx(sub.data);
                        const { compItem } = findMainCapsuleCompAndCif(rifx);
                        const cdta = compItem.children.find((c) => c.tag === "cdta");
                        if (cdta && cdta.data.length >= 144) {
                            cdta.data.writeUInt16BE(w, 140);
                            cdta.data.writeUInt16BE(h, 142);
                        }
                        patchCenterPointsInRifxCifs(compItem, 1920, 1080, w, h);
                        sub.data = serializeRifx(rifx);
                    }
                }
                ent.data = writeZipEntries(aegEntries, { fast: true });
            }
        }
        fs.writeFileSync(outMogrtPath, writeZipEntries(mogrtEntries, { fast: true }));
        return outMogrtPath;
    }

    // ================= SEQUENCE .PRPROJ PREPARER =================
    function escapeXmlText(str) {
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&apos;");
    }

    function randomUuid() {
        if (crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
        return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
        });
    }

    /**
     * Strips Mister Horse fallback notice Text layers ("If transition doesn't load, visit: misterhorse.com/help/pcadj")
     * from Premiere .prproj XML component chains while keeping bypassed "Mister Horse Adjustment" scale markers intact.
     */
    function stripTransitionWatermarksFromPrprojXml(xml) {
        if (typeof xml !== "string" || !xml) return xml;
        if (!/misterhorse\.com\/help\/pcadj|mister horse adjustment|if\s+(?:the\s+)?transition\s+(?:isn.t|doesn.t)/i.test(xml)) {
            return xml;
        }
        const removedIds = new Set();
        const noticeRe = /misterhorse\.com\/help\/pcadj|if\s+(?:the\s+)?transition\s+(?:isn[\u2019']t|doesn[\u2019']t)/i;
        const mhAdjRe = /mister horse adjustment/i;

        let out = xml.replace(
            /<VideoFilterComponent\s+ObjectID="(\d+)"[^>]*>[\s\S]*?<\/VideoFilterComponent>/g,
            (block, objId) => {
                if (!block.includes("<MatchName>AE.ADBE Text</MatchName>")) return block;
                const instMatch = block.match(/<InstanceName>([\s\S]*?)<\/InstanceName>/);
                const instText = instMatch ? instMatch[1] : "";
                if (noticeRe.test(instText)) {
                    removedIds.add(objId);
                    return block
                        .replace(/<Bypass>false<\/Bypass>/, "<Bypass>true</Bypass>")
                        .replace(/<InstanceName>[\s\S]*?<\/InstanceName>/, "<InstanceName></InstanceName>");
                }
                if (mhAdjRe.test(instText)) {
                    // Keep invisible marker for scaleAdjustmentLayersToCanvas(), but guarantee Bypass=true so text never renders
                    return block.replace(/<Bypass>false<\/Bypass>/, "<Bypass>true</Bypass>");
                }
                return block;
            }
        );

        if (removedIds.size > 0) {
            out = out.replace(
                /(<Components\b[^>]*>)([\s\S]*?)(<\/Components>)/g,
                (full, openTag, inner, closeTag) => {
                    let changed = false;
                    const kept = [];
                    const compTagRe = /[ \t]*<Component\s+Index="\d+"\s+ObjectRef="(\d+)"\s*\/>/g;
                    let m;
                    while ((m = compTagRe.exec(inner)) !== null) {
                        if (removedIds.has(m[1])) {
                            changed = true;
                        } else {
                            kept.push(m[1]);
                        }
                    }
                    if (!changed) return full;
                    const indentMatch = inner.match(/\r?\n([ \t]+)<Component\b/);
                    const eol = inner.includes("\r\n") ? "\r\n" : "\n";
                    const indent = indentMatch ? indentMatch[1] : "\t\t\t\t";
                    const closeIndentMatch = inner.match(/\r?\n([ \t]+)$/);
                    const closeIndent = closeIndentMatch ? closeIndentMatch[1] : "\t\t\t";
                    const rebuilt = kept.map((ref, idx) => `${indent}<Component Index="${idx}" ObjectRef="${ref}"/>`).join(eol);
                    return rebuilt ? `${openTag}${eol}${rebuilt}${eol}${closeIndent}${closeTag}` : `${openTag}${eol}${closeIndent}${closeTag}`;
                }
            );
        }
        return out;
    }

    /**
     * Expands __SC_MEDIA_DIR__ placeholders, strips transition notice watermarks, and refreshes project GUIDs
     * inside a standalone .prproj sequence template.
     */
    function prepareSequencePrproj(srcPrprojPath, mediaDir, outPrprojPath) {
        if (!fs || !zlib) throw new Error("Node fs/zlib unavailable");
        const raw = fs.readFileSync(srcPrprojPath);
        let xml = (raw[0] === 0x1f && raw[1] === 0x8b) ? zlib.gunzipSync(raw).toString("utf8") : raw.toString("utf8");
        xml = stripTransitionWatermarksFromPrprojXml(xml);
        const normMediaDir = path.resolve(mediaDir);
        const xmlMediaDir = escapeXmlText(normMediaDir);
        xml = xml.replace(/__SC_MEDIA_DIR__/g, () => xmlMediaDir);

        // Give each imported project unique project & root GUIDs so Premiere never collides across repeated imports
        const newProjGuid = randomUuid();
        const newRootGuid = randomUuid();
        xml = xml.replace(/<MZ\.Project\.GUID>[^<]+<\/MZ\.Project\.GUID>/, `<MZ.Project.GUID>${newProjGuid}</MZ.Project.GUID>`);
        const rootRefMatch = xml.match(/<RootProjectItem ObjectURef="([^"]+)"\/>/);
        if (rootRefMatch) {
            const oldRoot = rootRefMatch[1];
            xml = xml.split(oldRoot).join(newRootGuid);
        }

        fs.writeFileSync(outPrprojPath, zlib.gzipSync(Buffer.from(xml, "utf8"), { level: 1 }));
        return outPrprojPath;
    }

    // ================= STANDALONE ANIMATED FONT (.MOGRT) BUILDER =================
    const TURKISH_UPPER_FALLBACK = {
        "Ç": "C", "ç": "c",
        "Ğ": "G", "ğ": "g",
        "İ": "I", "ı": "i",
        "Ö": "O", "ö": "o",
        "Ş": "S", "ş": "s",
        "Ü": "U", "ü": "u"
    };

    function resolveGlyphKeyForChar(ch, glyphMap) {
        if (glyphMap[ch]) return ch;
        const altCase = ch.toUpperCase();
        if (glyphMap[altCase]) return altCase;
        const altLow = ch.toLowerCase();
        if (glyphMap[altLow]) return altLow;
        const tr = TURKISH_UPPER_FALLBACK[ch];
        if (tr) {
            if (glyphMap[tr]) return tr;
            const trU = tr.toUpperCase();
            if (glyphMap[trU]) return trU;
            const trL = tr.toLowerCase();
            if (glyphMap[trL]) return trL;
        }
        return null;
    }

    /**
     * Parses a pre-exported Animated Font atlas .mogrt into glyph precomp lookup metadata so we can
     * construct arbitrary text MOGRTs on the fly without Animation Composer.
     */
    function inspectFontAtlas(atlasMogrtPath) {
        const aepBuf = extractAepBufferFromFile(atlasMogrtPath);
        const rifx = parseRifx(aepBuf);
        const { compItem, cif } = findMainCapsuleCompAndCif(rifx);

        // Map every Item by compId and extract glyph layers directly from mainComp (works across numeric & hand-drawn naming)
        const idToItem = new Map();
        const items = findRifxNodes(rifx, (n) => n.subType === "Item");
        for (const it of items) {
            const idtaNode = it.children.find((c) => c.tag === "idta");
            if (idtaNode && idtaNode.data.length >= 20) {
                idToItem.set(idtaNode.data.readUInt32BE(16), it);
            }
        }

        const fixedLayerNames = new Set(["Duration - Controls", "Transform - Controls for Premiere", "Controller", "Root"]);
        const glyphMap = {};
        const allGlyphCompIdSet = new Set();
        let atlasLayerCount = 0;
        for (const c of compItem.children) {
            if (c.subType !== "Layr" || !c.children) continue;
            const uNode = c.children.find((x) => x.tag === "Utf8");
            const ldtaNode = c.children.find((x) => x.tag === "ldta");
            if (!uNode || !ldtaNode || ldtaNode.data.length < 44) continue;
            const layerName = readUtf8Chunk(uNode);
            if (!layerName || fixedLayerNames.has(layerName)) continue;
            atlasLayerCount++;
            const compId = ldtaNode.data.readUInt32BE(40);
            const srcItem = idToItem.get(compId);
            if (!srcItem) continue;
            const srcNameNode = srcItem.children.find((x) => x.tag === "Utf8");
            const srcCdtaNode = srcItem.children.find((x) => x.tag === "cdta");
            allGlyphCompIdSet.add(compId);
            if (!glyphMap[layerName]) {
                glyphMap[layerName] = {
                    compName: srcNameNode ? readUtf8Chunk(srcNameNode) : layerName,
                    compId,
                    width: srcCdtaNode && srcCdtaNode.data.length >= 142 ? srcCdtaNode.data.readUInt16BE(140) : 0
                };
            }
        }

        // Compute existing atlas Character Offsets so we know kerning/pair offsets & controller effect order
        const defJsonEntry = readZipEntries(fs.readFileSync(atlasMogrtPath)).find((e) => e.name === "definition.json");
        const defObj = defJsonEntry ? JSON.parse(defJsonEntry.data.toString("utf8")) : {};
        const metaCtrl = (defObj.clientControls || []).find((c) => c.type === 8 && c.uiName?.strDB?.[0]?.str === "mhpc-meta");
        const rawMeta = typeof metaCtrl?.value === "string"
            ? metaCtrl.value
            : metaCtrl?.value?.strDB?.[0]?.str;
        let metaObj = {};
        if (typeof rawMeta === "string" && rawMeta.length > 0) {
            try { metaObj = JSON.parse(Buffer.from(rawMeta, "base64").toString("utf8")); } catch (e) {}
        }
        const dIfRaw = Number(metaObj.dIf) || 0;
        const dOfRaw = Number(metaObj.dOf) || 0;
        const divisor = atlasLayerCount > 0 ? atlasLayerCount : 1;
        return {
            fontName: metaObj.afn || compItem.children.find((c) => c.tag === "Utf8") && readUtf8Chunk(compItem.children.find((c) => c.tag === "Utf8")) || "",
            afid: metaObj.afid || "",
            glyphMap,
            allGlyphCompIds: Array.from(allGlyphCompIdSet),
            fps: metaObj.fps || 15,
            dIf: dIfRaw || 25,
            dOf: dOfRaw || 26,
            dIfPerChar: dIfRaw > 0 ? (dIfRaw / divisor) : 25,
            dOfPerChar: dOfRaw > 0 ? (dOfRaw / divisor) : 26,
            defDur: Number(metaObj.defDur) || 0,
            atlasCharCount: atlasLayerCount,
            controlsCount: cif ? cif.children.filter((c) => c.subType === "CCtl").length : 0
        };
    }

    function patchCdatPointsRecursive(node, offsetX, offsetY) {
        if (!node) return;
        if (node.tag === "cdat" && node.data && node.data.length === 16) {
            node.data.writeDoubleBE(offsetX, 0);
            node.data.writeDoubleBE(offsetY, 8);
            return;
        }
        if (Array.isArray(node.children)) {
            for (const ch of node.children) {
                patchCdatPointsRecursive(ch, offsetX, offsetY);
            }
        }
    }

    function setEffectPointDisplayNameAndIndex(effectPair, newDisplayName, offsetX, offsetY) {
        const sspc = effectPair.sspc;
        if (!sspc || !Array.isArray(sspc.children)) return;
        const tdgp = sspc.children.find((c) => c.subType === "tdgp");
        if (tdgp && Array.isArray(tdgp.children)) {
            const tdsnIdx = tdgp.children.findIndex((c) => c.tag === "tdsn");
            if (tdsnIdx >= 0) {
                tdgp.children[tdsnIdx] = makeTdsnChunk(newDisplayName);
            }
        }
        if (typeof offsetX === "number" && typeof offsetY === "number" && isFinite(offsetX) && isFinite(offsetY)) {
            // Write glyph offset into AE effect cdat chunks so After Effects direct .aep import preserves spaces & kerning
            patchCdatPointsRecursive(sspc, offsetX, offsetY);
        }
    }

    function setCCtlNameAndId(cctl, displayName, newUuid, newEffectIndex, offsetX, offsetY) {
        for (const ch of cctl.children) {
            if (ch.subType === "CpS2" || ch.subType === "CapS") {
                const uIdx = ch.children.findIndex((x) => x.tag === "Utf8");
                if (uIdx >= 0) ch.children[uIdx] = makeUtf8Chunk(displayName);
            }
        }
        const idIdx = cctl.children.findIndex((x) => x.tag === "Utf8");
        if (idIdx >= 0) cctl.children[idIdx] = makeUtf8Chunk(newUuid);

        for (const tagName of ["CVal", "CDef"]) {
            const node = cctl.children.find((x) => x.tag === tagName);
            if (node && node.data.length === 16) {
                node.data.writeDoubleBE(offsetX, 0);
                node.data.writeDoubleBE(offsetY, 8);
            }
        }
        const cprp = cctl.children.find((x) => x.subType === "CPrp");
        if (cprp) {
            // Preserve template CCId & CLId (they already match mainCompId & Controller layerId)
            const uIdx = cprp.children.findIndex((x) => x.tag === "Utf8");
            if (uIdx >= 0) {
                const propRef = {
                    "0": { index: 4294967295, matchName: "ADBE Effect Parade" },
                    "1": { index: newEffectIndex, matchName: "ADBE Point Control" },
                    "2": { index: 1, matchName: "ADBE Point Control-0001" }
                };
                cprp.children[uIdx] = makeUtf8Chunk(JSON.stringify(propRef));
            }
        }
    }

    function updateMetaCommentInCif(cif, metaJsonStr) {
        const b64 = Buffer.from(metaJsonStr, "utf8").toString("base64");
        for (const cctl of cif.children) {
            if (cctl.subType !== "CCtl") continue;
            const cps2 = cctl.children.find((x) => x.subType === "CpS2");
            const nm = cps2 && cps2.children.find((x) => x.tag === "Utf8");
            if (nm && readUtf8Chunk(nm) === "mhpc-meta") {
                const ctypIdx = cctl.children.findIndex((x) => x.tag === "CTyp");
                let replaced = 0;
                for (let i = Math.max(0, ctypIdx + 1); i < cctl.children.length; i++) {
                    if (cctl.children[i].tag === "Utf8" && replaced < 2) {
                        cctl.children[i] = makeUtf8Chunk(b64);
                        replaced++;
                    }
                }
            }
        }
    }

    function animatedFontLayout(fontMeta, rawText) {
        const inputText = String(rawText || "Text").replace(/[\r\n]+/g, " ");

        const glyphMap = (fontMeta && fontMeta.glyphMap) || {};
        const spaceWidth = Number(fontMeta && fontMeta.spaceWidth) > 0 ? Number(fontMeta.spaceWidth) : 236;
        const kerning = (fontMeta && fontMeta.kerning) || {};

        // Build concrete sequence of visible characters + accumulated leading spaces before each visible char
        const tokens = [];
        let pendingSpaces = 0;
        let prevVisibleKey = null;
        for (let i = 0; i < inputText.length; i++) {
            const ch = inputText[i];
            if (ch === " " || ch === "\t") {
                pendingSpaces += 1;
                prevVisibleKey = null;
                continue;
            }
            const resolved = resolveGlyphKeyForChar(ch, glyphMap);
            if (!resolved) {
                // Unknown symbol falls back to space gap
                pendingSpaces += 1;
                prevVisibleKey = null;
                continue;
            }
            let xOff = pendingSpaces * spaceWidth;
            if (pendingSpaces === 0 && prevVisibleKey && kerning[prevVisibleKey + resolved] !== undefined) {
                xOff = kerning[prevVisibleKey + resolved];
            }
            tokens.push({
                displayChar: resolved,
                compId: glyphMap[resolved].compId,
                offsetX: xOff,
                offsetY: 0
            });
            pendingSpaces = 0;
            prevVisibleKey = resolved;
        }
        if (tokens.length === 0) {
            // Fallback single glyph if string was whitespace only
            const firstKey = Object.keys(glyphMap)[0];
            if (!firstKey) throw new Error("Font atlas has no glyphs");
            tokens.push({ displayChar: firstKey, compId: glyphMap[firstKey].compId, offsetX: 0, offsetY: 0 });
        }

        const fps = Number(fontMeta?.fps) || 15;
        const charCount = tokens.length;
        const perInFrames = Number(fontMeta?.dIfPerChar ?? fontMeta?.dIf ?? 25);
        const perOutFrames = Number(fontMeta?.dOfPerChar ?? fontMeta?.dOf ?? 26);
        const outDIf = Math.round(perInFrames * charCount);
        const outDOf = Math.round(perOutFrames * charCount);
        const durBase = (fontMeta && typeof fontMeta.durBase === "number") ? fontMeta.durBase : 2.0;
        const durSlope = (fontMeta && typeof fontMeta.durSlope === "number") ? fontMeta.durSlope : ((perInFrames + perOutFrames) / (fps * 6));
        const exactDur = durBase + durSlope * charCount;
        return { inputText, glyphMap, tokens, fps, outDIf, outDOf, exactDur };
    }

    /**
     * Generates a ready-to-import Animated Font .mogrt from an Atlas .mogrt + fontMeta for arbitrary custom text!
     * Returns { file: outMogrtPath, mogrtInfo }.
     */
    function buildAnimatedFontMogrt(atlasMogrtPath, fontMeta, rawText, targetWidth, targetHeight, outMogrtPath) {
        if (!fs) throw new Error("Node fs unavailable");
        const w = Math.max(16, Math.min(30000, Math.round(Number(targetWidth) || 1920)));
        const h = Math.max(16, Math.min(30000, Math.round(Number(targetHeight) || 1080)));
        const { inputText, glyphMap, tokens, fps, outDIf, outDOf, exactDur } = animatedFontLayout(fontMeta, rawText);
        const mogrtEntries = readZipEntries(fs.readFileSync(atlasMogrtPath));
        const aegEntry = mogrtEntries.find((e) => /\.aegraphic$/i.test(e.name));
        const defEntry = mogrtEntries.find((e) => e.name === "definition.json");
        if (!aegEntry || !defEntry) throw new Error("Malformed font atlas mogrt");

        const aegEntries = readZipEntries(aegEntry.data);
        const aepEntry = aegEntries.find((e) => /\.aep$/i.test(e.name));
        if (!aepEntry) throw new Error("Missing .aep in font atlas mogrt");

        const rifx = parseRifx(aepEntry.data);
        const { compItem } = findMainCapsuleCompAndCif(rifx);

        // 1. Prune unused glyph precomp Items AND their sibling trailer chunks from Sfdr folders
        const neededCompIds = new Set(tokens.map((t) => t.compId));
        const allAtlasGlyphCompIds = new Set(
            (fontMeta && Array.isArray(fontMeta.allGlyphCompIds) && fontMeta.allGlyphCompIds.length > 0)
                ? fontMeta.allGlyphCompIds
                : Object.values(glyphMap).map((g) => g.compId)
        );
        const allFolders = findRifxNodes(rifx, (n) => n.subType === "Sfdr" && Array.isArray(n.children));
        for (const sfdr of allFolders) {
            const nextChildren = [];
            let curItemGroup = null;
            const flushGroup = () => {
                if (!curItemGroup) return;
                const itemNode = curItemGroup[0];
                const idta = itemNode.children ? itemNode.children.find((x) => x.tag === "idta") : null;
                const cid = idta && idta.data.length >= 20 ? idta.data.readUInt32BE(16) : -1;
                if (!allAtlasGlyphCompIds.has(cid) || neededCompIds.has(cid)) {
                    nextChildren.push(...curItemGroup);
                }
                curItemGroup = null;
            };
            for (const c of sfdr.children) {
                if (c.subType === "Item") {
                    flushGroup();
                    curItemGroup = [c];
                } else if (curItemGroup) {
                    // Sibling trailer chunk (LIST:FEE , fvdv..fifl) belonging to curItemGroup
                    curItemGroup.push(c);
                } else {
                    nextChildren.push(c);
                }
            }
            flushGroup();
            sfdr.children = nextChildren;
        }

        // 2. Locate main comp layers: Duration, Transform, Controller, Root, and per-char glyph Layr(s)
        const mainCompId = compItem.children.find((c) => c.tag === "idta").data.readUInt32BE(16);
        const compCdta = compItem.children.find((c) => c.tag === "cdta");
        if (compCdta && compCdta.data.length >= 144) {
            compCdta.data.writeUInt16BE(w, 140);
            compCdta.data.writeUInt16BE(h, 142);
        }
        const compNameNode = compItem.children.find((c) => c.tag === "Utf8");
        const fontDisplayName = (fontMeta && fontMeta.fontName) || (compNameNode ? readUtf8Chunk(compNameNode) : "Animated Font");

        const fixedLayerGroups = [];
        const glyphGroupsByChar = new Map();
        let templateGlyphGroup = null;
        let controllerLayr = null;
        const nonLayrBefore = [];
        const nonLayrAfter = [];
        const mcKids = compItem.children;
        let idxCursor = 0;
        while (idxCursor < mcKids.length && mcKids[idxCursor].subType !== "Layr") {
            nonLayrBefore.push(mcKids[idxCursor]);
            idxCursor++;
        }
        while (idxCursor < mcKids.length && mcKids[idxCursor].subType === "Layr") {
            const group = [mcKids[idxCursor]];
            idxCursor++;
            while (
                idxCursor < mcKids.length &&
                mcKids[idxCursor].subType !== "Layr" &&
                mcKids[idxCursor].subType !== "DLay" &&
                mcKids[idxCursor].subType !== "CIFO" &&
                mcKids[idxCursor].subType !== "CIF2" &&
                mcKids[idxCursor].subType !== "CIF3" &&
                mcKids[idxCursor].subType !== "Gide"
            ) {
                group.push(mcKids[idxCursor]);
                idxCursor++;
            }
            const nm = readUtf8Chunk(group[0].children.find((x) => x.tag === "Utf8"));
            if (nm === "Controller") controllerLayr = group[0];
            if (["Duration - Controls", "Transform - Controls for Premiere", "Controller", "Root"].includes(nm)) {
                fixedLayerGroups.push(group);
            } else {
                if (!templateGlyphGroup) templateGlyphGroup = group;
                if (nm && !glyphGroupsByChar.has(nm)) glyphGroupsByChar.set(nm, group);
            }
        }
        while (idxCursor < mcKids.length) {
            nonLayrAfter.push(mcKids[idxCursor]);
            idxCursor++;
        }
        if (!templateGlyphGroup || !controllerLayr) {
            throw new Error("Font atlas missing template glyph or Controller layer");
        }
        let baseLayerId = 0x00f00000;
        const usedIds = new Set(fixedLayerGroups.map((g) => g[0].children.find((x) => x.tag === "ldta").data.readUInt32BE(0)));
        while (usedIds.has(baseLayerId)) baseLayerId++;

        // 3. Find Controller layer ID and Effect Parade Character Offsets template effect!
        const controllerLayerId = controllerLayr.children.find((x) => x.tag === "ldta").data.readUInt32BE(0);
        const ctrlOuterTdgp = controllerLayr.children.find((x) => x.subType === "tdgp");
        const ctrlEffectParade = ctrlOuterTdgp.children.find((x) => x.subType === "tdgp");
        const epChildren = ctrlEffectParade.children;
        // Pair up tdmn + sspc entries inside epChildren
        const nonOffsetEffects = [];
        let templateOffsetPair = null;
        let groupEndNode = null;
        for (let i = 0; i < epChildren.length; i++) {
            const c = epChildren[i];
            if (c.tag === "tdmn" && readUtf8Chunk(c) === "ADBE Group End") {
                groupEndNode = c;
                continue;
            }
            if (c.tag === "tdmn" && i + 1 < epChildren.length && epChildren[i + 1].subType === "sspc") {
                const pair = { tdmn: c, sspc: epChildren[i + 1] };
                const tdgpInner = pair.sspc.children.find((x) => x.subType === "tdgp");
                const tdsnInner = tdgpInner ? tdgpInner.children.find((x) => x.tag === "tdsn") : null;
                const dName = tdsnInner ? readTdsnChunk(tdsnInner) : "";
                if (dName.startsWith("Character Offsets : ")) {
                    if (!templateOffsetPair) templateOffsetPair = pair;
                } else {
                    nonOffsetEffects.push(pair);
                }
                i++;
            } else if (c.tag === "tdsb" || c.tag === "tdsn") {
                // Header nodes before first tdmn
                nonOffsetEffects.push({ raw: c });
            }
        }
        if (!templateOffsetPair || !groupEndNode) {
            throw new Error("Controller Effect Parade missing Character Offsets template");
        }

        // Compute 0-based starting effect index (skip tdsb/tdsn non-effect header nodes!)
        const baseEffectCount = nonOffsetEffects.filter((x) => !x.raw).length;
        const nextEpChildren = [];
        for (const item of nonOffsetEffects) {
            if (item.raw) nextEpChildren.push(item.raw);
            else nextEpChildren.push(item.tdmn, item.sspc);
        }

        const clonedGlyphChunks = [];
        const charOffsetSpecs = [];
        for (let idx = 0; idx < tokens.length; idx++) {
            const tok = tokens[idx];
            // Clone each glyph's own Layr + trailer chunks so OvG2 Essential Property UUIDs & ldta[64..95] match its source comp
            const matchedGroup = glyphGroupsByChar.get(tok.displayChar);
            const grp = (matchedGroup || templateGlyphGroup).map(cloneRifxNode);
            const layr = grp[0];
            const ldta = layr.children.find((x) => x.tag === "ldta");
            while (usedIds.has(baseLayerId)) baseLayerId++;
            ldta.data.writeUInt32BE(baseLayerId, 0);
            usedIds.add(baseLayerId);
            baseLayerId++;
            if (!matchedGroup) {
                ldta.data.writeUInt32BE(tok.compId, 40);
                if (ldta.data.length >= 96) {
                    ldta.data.fill(0, 64, 96);
                    ldta.data.write(tok.displayChar, 64, 31, "utf8");
                }
                const uIdx = layr.children.findIndex((x) => x.tag === "Utf8");
                if (uIdx >= 0) layr.children[uIdx] = makeUtf8Chunk(tok.displayChar);
            }
            clonedGlyphChunks.push(...grp);

            // Clone Controller Effect Parade Character Offset point control
            const pair = {
                tdmn: cloneRifxNode(templateOffsetPair.tdmn),
                sspc: cloneRifxNode(templateOffsetPair.sspc)
            };
            const cLabel = `${idx + 1} - ${tok.displayChar}`;
            setEffectPointDisplayNameAndIndex(pair, `Character Offsets : ${cLabel}`, tok.offsetX, tok.offsetY);
            nextEpChildren.push(pair.tdmn, pair.sspc);

            charOffsetSpecs.push({
                uuid: randomUuid(),
                label: cLabel,
                effectIndex: baseEffectCount + idx,
                offsetX: tok.offsetX,
                offsetY: tok.offsetY
            });
        }
        nextEpChildren.push(groupEndNode);
        ctrlEffectParade.children = nextEpChildren;

        // 4. Rebuild compItem.children with fixedLayerGroups + clonedGlyphChunks
        const flattenedFixed = [];
        for (const fg of fixedLayerGroups) flattenedFixed.push(...fg);
        compItem.children = [...nonLayrBefore, ...flattenedFixed, ...clonedGlyphChunks, ...nonLayrAfter];

        // 5. Compute text-length-scaled Duration metadata matching Animation Composer linear formulas
        const computedMeta = {
            defDur: exactDur,
            maxDur: 3600,
            pIgnC: ["*Character Offsets*"],
            afid: fontMeta?.afid || "",
            afn: fontDisplayName,
            it: "af",
            txt: inputText,
            dIf: outDIf,
            dOf: outDOf,
            fps
        };
        const metaJsonStr = JSON.stringify(computedMeta);

        // 6. Update CIFO / CIF2 / CIF3 Character Offsets CCtls + mhpc-meta in RIFX
        let cif3FinalControls = null;
        for (const c of compItem.children) {
            if (c.subType !== "CIFO" && c.subType !== "CIF2" && c.subType !== "CIF3") continue;
            const nextCctls = [];
            let charGrp = null;
            let charCtrlTemplate = null;
            let firstCharCtrlPos = -1;
            for (const item of c.children) {
                if (item.subType !== "CCtl") {
                    nextCctls.push(item);
                    continue;
                }
                const cps2 = item.children.find((x) => x.subType === "CpS2");
                const nmNode = cps2 && cps2.children.find((x) => x.tag === "Utf8");
                const nm = nmNode ? readUtf8Chunk(nmNode) : "";
                if (nm === "Character Offsets") {
                    charGrp = item;
                    nextCctls.push(item);
                    continue;
                }
                if (/^\d+\s-\s.$/.test(nm)) {
                    if (!charCtrlTemplate) charCtrlTemplate = item;
                    if (firstCharCtrlPos < 0) firstCharCtrlPos = nextCctls.length;
                    continue;
                }
                nextCctls.push(item);
            }
            if (charGrp && charCtrlTemplate) {
                const stvc = charGrp.children.find((x) => x.subType === "StVc");
                if (stvc) {
                    stvc.children = [
                        { tag: "StVS", data: (() => { const b = Buffer.alloc(4); b.writeUInt32LE(charOffsetSpecs.length, 0); return b; })() },
                        ...charOffsetSpecs.map((s) => makeUtf8Chunk(s.uuid))
                    ];
                }
                const insertPos = nextCctls.indexOf(charGrp) + 1;
                const clonedCctls = charOffsetSpecs.map((s) => {
                    const node = cloneRifxNode(charCtrlTemplate);
                    setCCtlNameAndId(node, s.label, s.uuid, s.effectIndex, s.offsetX, s.offsetY);
                    return node;
                });
                nextCctls.splice(insertPos, 0, ...clonedCctls);
            } else if (charCtrlTemplate && firstCharCtrlPos >= 0) {
                const clonedCctls = charOffsetSpecs.map((s) => {
                    const node = cloneRifxNode(charCtrlTemplate);
                    setCCtlNameAndId(node, s.label, s.uuid, s.effectIndex, s.offsetX, s.offsetY);
                    return node;
                });
                nextCctls.splice(firstCharCtrlPos, 0, ...clonedCctls);
            }
            c.children = nextCctls;
            const cctlCount = nextCctls.filter((x) => x.subType === "CCtl").length;
            const ccctNode = nextCctls.find((x) => x.tag === "CcCt");
            if (ccctNode && ccctNode.data && ccctNode.data.length >= 4) {
                ccctNode.data.writeUInt32BE(cctlCount, 0);
            }
            updateMetaCommentInCif(c, metaJsonStr);
            if (c.subType === "CIF3") {
                cif3FinalControls = c.children.filter((x) => x.subType === "CCtl").map(parseCCtlNode);
            }
        }
        patchCenterPointsInRifxCifs(compItem, 1920, 1080, w, h);

        // 7. Rebuild definition.json (including sourceInfoLocalized capsuleparams!) to match updated CCtls & metadata cleanly
        const defObj = JSON.parse(defEntry.data.toString("utf8"));
        const newCapsuleName = `${inputText} - ${fontDisplayName} ${w}x${h}`;
        defObj.capsuleID = randomUuid();
        defObj.capsuleName = newCapsuleName;
        if (defObj.capsuleNameLocalized && Array.isArray(defObj.capsuleNameLocalized.strDB)) {
            for (const entry of defObj.capsuleNameLocalized.strDB) {
                if (entry) entry.str = newCapsuleName;
            }
        }
        const metaB64 = Buffer.from(metaJsonStr, "utf8").toString("base64");
        if (Array.isArray(defObj.clientControls) && cif3FinalControls) {
            // Preserve base non-char-offset clientControls, replacing Character Offsets children & mhpc-meta!
            const baseControls = defObj.clientControls.filter((c) => !/^\d+\s-\s.$/.test(c.uiName?.strDB?.[0]?.str || ""));
            const charGrpDef = baseControls.find((c) => c.type === 10 && c.uiName?.strDB?.[0]?.str === "Character Offsets");
            const templateDefCtrl = defObj.clientControls.find((c) => /^\d+\s-\s.$/.test(c.uiName?.strDB?.[0]?.str || ""));
            if (charGrpDef && templateDefCtrl) {
                charGrpDef.value = charOffsetSpecs.map((s) => s.uuid);
                const ins = baseControls.indexOf(charGrpDef) + 1;
                const newDefs = charOffsetSpecs.map((s) => {
                    const copy = JSON.parse(JSON.stringify(templateDefCtrl));
                    copy.id = s.uuid;
                    copy.value = { x: s.offsetX, y: s.offsetY };
                    if (copy.uiName && Array.isArray(copy.uiName.strDB)) {
                        for (const se of copy.uiName.strDB) se.str = s.label;
                    }
                    return copy;
                });
                baseControls.splice(ins, 0, ...newDefs);
            }
            const metaDef = baseControls.find((c) => c.type === 8 && c.uiName?.strDB?.[0]?.str === "mhpc-meta");
            if (metaDef) {
                if (metaDef.value && Array.isArray(metaDef.value.strDB)) {
                    for (const se of metaDef.value.strDB) se.str = metaB64;
                } else if (typeof metaDef.value === "string") {
                    metaDef.value = metaB64;
                }
            }
            const durDef = baseControls.find((c) => c.type === 2 && c.uiName?.strDB?.[0]?.str === "Duration");
            if (durDef) durDef.value = exactDur;
            defObj.clientControls = baseControls;
        }
        if (defObj.sourceInfoLocalized && typeof defObj.sourceInfoLocalized === "object") {
            for (const sil of Object.values(defObj.sourceInfoLocalized)) {
                if (!sil || typeof sil !== "object") continue;
                sil.name = newCapsuleName;
                if (sil.duration && typeof sil.duration === "object") {
                    const durScale = Number(sil.duration.scale) || 254016000000;
                    sil.duration.value = Math.round(exactDur * durScale);
                }
                if (sil.framesize && sil.framesize.size) {
                    sil.framesize.size.x = w;
                    sil.framesize.size.y = h;
                }
                if (sil.capsuleparams) {
                    try {
                        const isStr = typeof sil.capsuleparams === "string";
                        const cp = isStr ? JSON.parse(sil.capsuleparams) : sil.capsuleparams;
                        if (cp && Array.isArray(cp.capParams)) {
                            const baseParams = cp.capParams.filter((p) => !/^\d+\s-\s.$/.test(p.capPropUIName || ""));
                            const charGrpParam = baseParams.find((p) => p.capPropUIName === "Character Offsets");
                            const tplParam = cp.capParams.find((p) => /^\d+\s-\s.$/.test(p.capPropUIName || ""));
                            if (charGrpParam && tplParam) {
                                charGrpParam.capPropDefault = charOffsetSpecs.map((s) => s.uuid);
                                const ins = baseParams.indexOf(charGrpParam) + 1;
                                const newParams = charOffsetSpecs.map((s) => ({
                                    ...tplParam,
                                    capPropDefault: [s.offsetX, s.offsetY],
                                    capPropMatchName: s.uuid,
                                    capPropUIName: s.label
                                }));
                                baseParams.splice(ins, 0, ...newParams);
                            }
                            const metaParam = baseParams.find((p) => p.capPropUIName === "mhpc-meta");
                            if (metaParam) metaParam.capPropDefault = metaB64;
                            const durParam = baseParams.find((p) => p.capPropUIName === "Duration");
                            if (durParam && typeof durParam.capPropDefault === "number") durParam.capPropDefault = exactDur;
                            cp.capParams = baseParams;
                            if (isStr) sil.capsuleparams = JSON.stringify(cp);
                        }
                    } catch (e) {}
                }
            }
        }
        patchDefinitionJsonForResolution(defObj, 1920, 1080, w, h);

        aepEntry.data = serializeRifx(rifx);
        aegEntry.data = writeZipEntries(aegEntries, { fast: true });
        defEntry.data = Buffer.from(JSON.stringify(defObj), "utf8");
        fs.writeFileSync(outMogrtPath, writeZipEntries(mogrtEntries, { fast: true }));

        return {
            file: outMogrtPath,
            mogrtInfo: {
                duration: exactDur,
                width: w,
                height: h,
                hasAudio: false,
                durationControl: exactDur,
                meta: computedMeta
            }
        };
    }

    /**
     * Extracts the embedded `.aep` project and any bundled `.aegraphic` support files
     * from a `.mogrt` archive into `destDir` so After Effects can import it natively.
     */
    function extractAepFromMogrt(mogrtPath, destDir) {
        if (!hasNode || !fs || !path || !mogrtPath || !destDir) return null;
        if (!fs.existsSync(mogrtPath)) return null;

        const mogrtEntries = readZipEntries(fs.readFileSync(mogrtPath));
        const aegEntry = mogrtEntries.find((e) => /\.aegraphic$/i.test(e.name));
        if (!aegEntry) return null;

        let compName = "";
        const defEntry = mogrtEntries.find((e) => path.basename(e.name).toLowerCase() === "definition.json");
        if (defEntry && defEntry.data) {
            try {
                const defObj = JSON.parse(defEntry.data.toString("utf8"));
                if (defObj && typeof defObj.capsuleName === "string" && defObj.capsuleName.trim()) {
                    compName = defObj.capsuleName.trim();
                } else if (defObj && defObj.sourceInfoLocalized && typeof defObj.sourceInfoLocalized === "object") {
                    for (const sil of Object.values(defObj.sourceInfoLocalized)) {
                        if (sil && typeof sil.name === "string" && sil.name.trim()) {
                            compName = sil.name.trim();
                            break;
                        }
                    }
                }
            } catch (eDef) {}
        }

        const aegEntries = readZipEntries(aegEntry.data);
        const aepEntry = aegEntries.find((e) => /\.aep$/i.test(e.name));
        if (!aepEntry) return null;

        if (!fs.existsSync(destDir)) {
            fs.mkdirSync(destDir, { recursive: true });
        }

        const srcMtimeMs = (() => {
            try { return fs.statSync(mogrtPath).mtimeMs || 0; } catch (_) { return 0; }
        })();
        const needsWrite = (targetFile, dataLen) => {
            try {
                if (!fs.existsSync(targetFile)) return true;
                const st = fs.statSync(targetFile);
                return st.size !== dataLen || (srcMtimeMs > 0 && st.mtimeMs < srcMtimeMs);
            } catch (_) {
                return true;
            }
        };

        const aepBaseName = path.basename(aepEntry.name);
        const aepPath = path.join(destDir, aepBaseName);
        if (needsWrite(aepPath, aepEntry.data.length)) {
            fs.writeFileSync(aepPath, aepEntry.data);
        }

        const destResolved = path.resolve(destDir);
        const destResolvedLower = destResolved.toLowerCase();
        for (const entry of aegEntries) {
            if (entry === aepEntry) continue;
            if (!entry.name || entry.name.endsWith("/") || /exportreport\.txt$/i.test(entry.name)) continue;
            const cleanRel = String(entry.name).replace(/\\/g, "/").replace(/^\/+/, "");
            if (!cleanRel) continue;
            const outPath = path.resolve(destDir, cleanRel);
            const relFromDest = path.relative(destResolved, outPath);
            if (!relFromDest || relFromDest === "." || relFromDest.startsWith("..") || path.isAbsolute(relFromDest) || outPath.toLowerCase() === destResolvedLower) {
                continue;
            }
            const parentDir = path.dirname(outPath);
            if (!fs.existsSync(parentDir)) {
                fs.mkdirSync(parentDir, { recursive: true });
            }
            if (needsWrite(outPath, entry.data.length)) {
                fs.writeFileSync(outPath, entry.data);
            }
        }

        return { aepPath, compName, destDir };
    }

    /**
     * Reads only `definition.json` from a `.mogrt` archive and returns its duration in seconds (0 if unavailable).
     * Avoids inflating the embedded `.aegraphic` / video entries so Premiere can pick a free track without scanning to 1e9.
     */
    function readMogrtDurationSec(mogrtPath) {
        if (!hasNode || !fs || !path || !mogrtPath) return 0;
        try {
            if (!fs.existsSync(mogrtPath)) return 0;
            const entries = readZipEntries(fs.readFileSync(mogrtPath), (n) => path.basename(n).toLowerCase() === "definition.json");
            const defEntry = entries && entries[0];
            if (!defEntry || !defEntry.data) return 0;
            const defObj = JSON.parse(defEntry.data.toString("utf8"));
            if (!defObj || typeof defObj !== "object") return 0;
            if (defObj.sourceInfoLocalized && typeof defObj.sourceInfoLocalized === "object") {
                for (const sil of Object.values(defObj.sourceInfoLocalized)) {
                    if (!sil || typeof sil !== "object") continue;
                    const dur = sil.duration;
                    if (dur && typeof dur === "object") {
                        const val = Number(dur.value);
                        const scale = Number(dur.scale);
                        if (isFinite(val) && isFinite(scale) && val > 0 && scale > 0) {
                            return Number((val / scale).toFixed(3));
                        }
                    } else if (typeof dur === "number" && isFinite(dur) && dur > 0) {
                        return Number(dur.toFixed(3));
                    }
                }
            }
            if (typeof defObj.duration === "number" && isFinite(defObj.duration) && defObj.duration > 0) {
                return Number(defObj.duration.toFixed(3));
            }
        } catch (_) {}
        return 0;
    }

    return {
        readZipEntries,
        writeZipEntries,
        parseRifx,
        serializeRifx,
        parseAeGraphicParams,
        patchMogrtForResolution,
        stripTransitionWatermarksFromPrprojXml,
        prepareSequencePrproj,
        inspectFontAtlas,
        animatedFontDuration: (meta, text) => animatedFontLayout(meta, text).exactDur,
        buildAnimatedFontMogrt,
        extractAepFromMogrt,
        readMogrtDurationSec
    };
});
