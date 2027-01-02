/* Studio Composer - Native Windows Clipboard Image Helper */
(function (root) {
    "use strict";
    const req = typeof require === "function" ? require : (typeof window !== "undefined" && typeof window.require === "function" ? window.require : null);
    const fs = req ? req("fs") : null;
    const os = req ? req("os") : null;
    const path = req ? req("path") : null;
    const cp = req ? req("child_process") : null;

    const PNG_MAGIC = [0x89, 0x50, 0x4E, 0x47];
    const PNG_IEND = [0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130];

    const PS_COPY_SCRIPT = [
        "$ErrorActionPreference = 'Stop';",
        "Add-Type -AssemblyName System.Drawing;",
        "Add-Type -AssemblyName System.Windows.Forms;",
        "$f = $env:SC_CLIPBOARD_SOURCE;",
        "if ([string]::IsNullOrWhiteSpace($f)) { Write-Error 'Missing source path'; exit 1; }",
        "$img = [System.Drawing.Image]::FromFile((Get-Item -LiteralPath $f).FullName);",
        "try { [System.Windows.Forms.Clipboard]::SetImage($img); } finally { if ($img) { $img.Dispose(); } }",
        "exit 0;"
    ].join("\n");

    const PS_PASTE_SCRIPT = [
        "$ErrorActionPreference = 'Stop';",
        "Add-Type -AssemblyName System.Drawing;",
        "Add-Type -AssemblyName System.Windows.Forms;",
        "$f = $env:SC_CLIPBOARD_DEST;",
        "if ([string]::IsNullOrWhiteSpace($f)) { Write-Error 'Missing destination path'; exit 1; }",
        "$dir = [System.IO.Path]::GetDirectoryName($f);",
        "if (-not [string]::IsNullOrWhiteSpace($dir)) { [System.IO.Directory]::CreateDirectory($dir) | Out-Null; }",
        "$img = [System.Windows.Forms.Clipboard]::GetImage();",
        "if ($null -eq $img) { Write-Error 'No image data found on the clipboard.'; exit 2; }",
        "$bmp = $null;",
        "try { $bmp = New-Object System.Drawing.Bitmap($img); $bmp.Save($f, [System.Drawing.Imaging.ImageFormat]::Png); }",
        "finally { if ($bmp) { $bmp.Dispose(); } $img.Dispose(); }",
        "exit 0;"
    ].join("\n");

    function getExtensionRoot() {
        if (typeof window !== "undefined" && window.location && window.location.pathname && path) {
            let rawPath = window.location.pathname;
            try { rawPath = decodeURIComponent(rawPath); } catch (_eUri) {}
            const clientDir = path.dirname(rawPath.replace(/^\/([A-Za-z]:)/, "$1"));
            return path.dirname(clientDir);
        }
        return typeof __dirname === "string" && path ? path.dirname(__dirname) : "";
    }

    function getDefaultHelperPath() {
        const extRoot = getExtensionRoot();
        return extRoot && path ? path.join(extRoot, "support_files", "SC_Clipboard.exe") : "";
    }

    function getPowerShellExe() {
        const sysRoot = process.env.SystemRoot || process.env.windir;
        const full = sysRoot && path ? path.join(sysRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe") : "";
        return full && fs && fs.existsSync(full) ? full : "powershell.exe";
    }

    function hasNonEmptyFile(filePath) {
        try {
            return Boolean(filePath && fs && fs.existsSync(filePath) && fs.statSync(filePath).size > 0);
        } catch (_e) {
            return false;
        }
    }

    function removeIncompletePng(filePath) {
        try {
            if (filePath && fs && fs.existsSync(filePath) && !isPngComplete(filePath)) {
                fs.unlinkSync(filePath);
            }
        } catch (_e) {}
    }

    function ensureWritableDir(dirPath) {
        try {
            if (!fs.existsSync(dirPath)) {
                fs.mkdirSync(dirPath, { recursive: true });
            } else if (!fs.statSync(dirPath).isDirectory()) {
                return { ok: false, error: "Target path is not a directory" };
            }
            // Probe actual write permission (handles read-only Windows shares/ACLs where existsSync succeeds)
            if (path && typeof fs.writeFileSync === "function") {
                const probeFile = path.join(dirPath, `.sc_write_probe_${typeof process !== "undefined" ? process.pid : 0}_${Date.now()}.tmp`);
                fs.writeFileSync(probeFile, "");
                try { fs.unlinkSync(probeFile); } catch (_u) {}
            }
            return { ok: true };
        } catch (err) {
            return { ok: false, error: err && err.message ? err.message : String(err) };
        }
    }

    function isPngComplete(filePath) {
        try {
            if (!filePath || !fs || !fs.existsSync(filePath)) return false;
            const st = fs.statSync(filePath);
            if (st.size < 67) return false;
            const fd = fs.openSync(filePath, "r");
            const tail = Buffer.allocUnsafe(12);
            try {
                fs.readSync(fd, tail, 0, 12, st.size - 12);
            } finally {
                fs.closeSync(fd);
            }
            for (let i = 0; i < 12; i++) {
                if (tail[i] !== PNG_IEND[i]) return false;
            }
            return true;
        } catch (_e) {
            return false;
        }
    }

    function hasPngMagic(filePath) {
        try {
            if (!filePath || !fs || !fs.existsSync(filePath)) return false;
            const st = fs.statSync(filePath);
            if (st.size < 8) return false;
            const fd = fs.openSync(filePath, "r");
            const head = Buffer.allocUnsafe(4);
            try {
                fs.readSync(fd, head, 0, 4, 0);
            } finally {
                fs.closeSync(fd);
            }
            for (let i = 0; i < 4; i++) {
                if (head[i] !== PNG_MAGIC[i]) return false;
            }
            return true;
        } catch (_e) {
            return false;
        }
    }

    async function waitForRenderedPng(target, timeoutMs = 10000) {
        if (!target || !fs || !path) return null;
        const isDirTarget = typeof target === "object" && typeof target.outputDirectory === "string";
        const sizeState = Object.create(null);
        const deadline = Date.now() + timeoutMs;

        const checkCandidate = (p) => {
            if (!p || !fs.existsSync(p)) return null;
            if (isPngComplete(p)) return p;
            try {
                const sz = fs.statSync(p).size;
                const prev = sizeState[p];
                if (sz > 0 && prev && prev.size === sz) {
                    prev.stable += 1;
                    if (prev.stable >= 30 && hasPngMagic(p)) return p;
                } else {
                    sizeState[p] = { size: sz, stable: 0 };
                }
            } catch (_e) {}
            return null;
        };

        while (Date.now() <= deadline) {
            let candidates = [];
            if (isDirTarget) {
                if (target.expectedPath) candidates.push(target.expectedPath);
                try {
                    if (fs.existsSync(target.outputDirectory)) {
                        for (const name of fs.readdirSync(target.outputDirectory)) {
                            if (/\.png$/i.test(name)) candidates.push(path.join(target.outputDirectory, name));
                        }
                    }
                } catch (_e) {}
            } else if (typeof target === "string") {
                candidates = [target, target + ".png"];
            }
            const seen = new Set();
            for (const c of candidates) {
                if (!c || seen.has(c)) continue;
                seen.add(c);
                const ready = checkCandidate(c);
                if (ready) return ready;
            }
            await new Promise((r) => setTimeout(r, 25));
        }
        return null;
    }

    function resolvePasteDirectory(opts) {
        const o = opts || {};
        const mode = o.mode === "custom_folder" ? "custom_folder" : "project_folder";
        const homeDir = o.homeDir || (os ? os.homedir() : "");
        const tmpDir = o.tmpDir || (os ? os.tmpdir() : "");
        const fallbackDir = homeDir
            ? path.join(homeDir, "Downloads", "Studio Composer Pasted")
            : path.join(tmpDir, "StudioComposer_Paste");

        if (mode === "custom_folder") {
            const raw = String(o.customDir || "").trim();
            if (!raw) {
                return { ok: false, code: "CUSTOM_PATH_MISSING", message: "Choose a custom folder in Preferences first." };
            }
            const resolved = path.resolve(raw);
            const mk = ensureWritableDir(resolved);
            return mk.ok
                ? { ok: true, directory: resolved, usedFallback: false }
                : { ok: false, code: "DIR_NOT_WRITABLE", message: "Custom paste folder is not writable." };
        }

        const projDir = String(o.projectDir || "").trim();
        if (projDir) {
            const preferred = path.join(projDir, "Studio Composer Footage", "Pasted Images");
            if (ensureWritableDir(preferred).ok) {
                return { ok: true, directory: preferred, usedFallback: false };
            }
        }

        const fb = ensureWritableDir(fallbackDir);
        if (fb.ok) {
            return { ok: true, directory: fallbackDir, usedFallback: true };
        }
        const tmpFallback = path.join(tmpDir, "StudioComposer_Paste");
        if (ensureWritableDir(tmpFallback).ok) {
            return { ok: true, directory: tmpFallback, usedFallback: true };
        }
        return { ok: false, code: "DIR_NOT_WRITABLE", message: "Could not create a writable paste folder." };
    }

    function runPowerShell(script, envExtra, spawnFn) {
        const encoded = Buffer.from(script, "utf16le").toString("base64");
        return spawnFn(getPowerShellExe(), ["-Sta", "-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {
            encoding: "utf8",
            windowsHide: true,
            timeout: 5000,
            env: Object.assign({}, process.env, envExtra)
        });
    }

    function extractErrText(res) {
        return String((res && (res.stderr || res.stdout || (res.error && res.error.message))) || "").trim();
    }

    function copyImageToClipboard(sourcePath, opts) {
        if (!sourcePath || !fs || !cp) return { ok: false, message: "Clipboard helper unavailable outside CEP." };
        const o = opts || {};
        const spawnFn = o.spawnFn || cp.spawnSync;
        const helper = o.helperPath || getDefaultHelperPath();

        if (helper && fs.existsSync(helper)) {
            const res = spawnFn(helper, ["copy", sourcePath], { encoding: "utf8", windowsHide: true, timeout: 5000 });
            if (res && res.status === 0) {
                return { ok: true, message: "Frame copied to clipboard" };
            }
        }

        const psRes = runPowerShell(PS_COPY_SCRIPT, { SC_CLIPBOARD_SOURCE: sourcePath }, spawnFn);
        if (psRes && psRes.status === 0) {
            return { ok: true, message: "Frame copied to clipboard" };
        }
        return { ok: false, message: "Failed to copy frame to clipboard" };
    }

    function pasteImageFromClipboard(destPath, opts) {
        if (!destPath || !fs || !cp) return { ok: false, code: "UNAVAILABLE", message: "Clipboard helper unavailable outside CEP." };
        const o = opts || {};
        const spawnFn = o.spawnFn || cp.spawnSync;
        const helper = o.helperPath || getDefaultHelperPath();

        if (helper && fs.existsSync(helper)) {
            const res = spawnFn(helper, ["paste", destPath], { encoding: "utf8", windowsHide: true, timeout: 5000 });
            if (res && res.status === 0 && hasNonEmptyFile(destPath)) {
                return { ok: true, message: "Image pasted from clipboard" };
            }
            const errTxt = extractErrText(res);
            if ((res && res.status === 2) || /No image data found on the clipboard/i.test(errTxt)) {
                removeIncompletePng(destPath);
                return { ok: false, code: "NO_IMAGE", message: "No image on clipboard" };
            }
        }

        const psRes = runPowerShell(PS_PASTE_SCRIPT, { SC_CLIPBOARD_DEST: destPath }, spawnFn);
        if (psRes && psRes.status === 0 && hasNonEmptyFile(destPath)) {
            return { ok: true, message: "Image pasted from clipboard" };
        }
        removeIncompletePng(destPath);
        const psErr = extractErrText(psRes);
        if ((psRes && psRes.status === 2) || /No image data found on the clipboard/i.test(psErr)) {
            return { ok: false, code: "NO_IMAGE", message: "No image on clipboard" };
        }
        return { ok: false, code: "PASTE_FAILED", message: "Failed to read image from clipboard" };
    }

    function createPasteFilename(targetDirOrIndex) {
        const formatIndex = (n) => `image_${String(Math.max(1, Math.floor(n))).padStart(3, "0")}.png`;
        if (typeof targetDirOrIndex === "number" && isFinite(targetDirOrIndex)) {
            return formatIndex(targetDirOrIndex);
        }
        const dir = typeof targetDirOrIndex === "string" ? targetDirOrIndex.trim() : "";
        let maxNum = 0;
        if (dir && fs && path) {
            try {
                if (fs.existsSync(dir)) {
                    for (const entry of fs.readdirSync(dir)) {
                        const m = /^image_(\d+)\.png$/i.exec(entry);
                        if (m) {
                            const num = parseInt(m[1], 10);
                            if (isFinite(num) && num > maxNum) maxNum = num;
                        }
                    }
                }
            } catch (_e) {}
            let nextNum = maxNum + 1;
            let guard = 0;
            while (guard < 10000) {
                const candidate = formatIndex(nextNum);
                try {
                    if (!fs.existsSync(path.join(dir, candidate))) return candidate;
                } catch (_e2) {
                    return candidate;
                }
                nextNum++;
                guard++;
            }
        }
        return formatIndex(maxNum + 1);
    }

    const api = {
        isPngComplete,
        waitForRenderedPng,
        resolvePasteDirectory,
        copyImageToClipboard,
        pasteImageFromClipboard,
        createPasteFilename,
        getDefaultHelperPath
    };

    if (root) root.SCClipboardImage = api;
    if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
