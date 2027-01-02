/* Studio Composer - GitHub Releases Update Checker */
(function (root) {
    "use strict";
    const req = typeof require === "function" ? require : (typeof window !== "undefined" && typeof window.require === "function" ? window.require : null);
    const fs = req ? req("fs") : null;
    const path = req ? req("path") : null;
    const https = req ? req("https") : null;
    const cp = req ? req("child_process") : null;

    const GITHUB_OWNER = "BeratGul";
    const GITHUB_REPO = "studio-composer";
    const DEFAULT_RELEASES_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
    const MANIFEST_PATH = "/download/update-manifest.json";

    function parseSemver(raw) {
        const clean = String(raw || "").trim().replace(/^v/i, "").split("-")[0];
        if (!/^\d+(?:\.\d+){0,3}$/.test(clean)) return null;
        const parts = clean.split(".").map(Number);
        if (parts.some(n => n > 2147483647)) return null;
        while (parts.length < 4) parts.push(0);
        return parts;
    }

    function compareSemver(a, b) {
        const pa = parseSemver(a);
        const pb = parseSemver(b);
        if (!pa || !pb) return 0;
        for (let i = 0; i < pa.length; i++) {
            if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
        }
        return 0;
    }

    function readGitHeadCommit(extRoot) {
        if (!fs || !path || !extRoot) return "";
        try {
            const gitDir = path.join(extRoot, ".git");
            const headPath = path.join(gitDir, "HEAD");
            if (!fs.existsSync(headPath)) return "";
            const headText = fs.readFileSync(headPath, "utf8").trim();
            if (/^[0-9a-f]{40}$/i.test(headText)) return headText.toLowerCase();
            const refMatch = /^ref:\s*(.+)$/.exec(headText);
            if (!refMatch) return "";
            const refRel = refMatch[1].trim();
            const looseRef = path.join(gitDir, refRel.replace(/\//g, path.sep));
            if (fs.existsSync(looseRef)) {
                const sha = fs.readFileSync(looseRef, "utf8").trim();
                if (/^[0-9a-f]{40}$/i.test(sha)) return sha.toLowerCase();
            }
            const packedRefs = path.join(gitDir, "packed-refs");
            if (fs.existsSync(packedRefs)) {
                const lines = fs.readFileSync(packedRefs, "utf8").split(/\r?\n/);
                for (const line of lines) {
                    if (!line || line.startsWith("#") || line.startsWith("^")) continue;
                    const parts = line.trim().split(/\s+/);
                    if (parts.length >= 2 && parts[1] === refRel && /^[0-9a-f]{40}$/i.test(parts[0])) {
                        return parts[0].toLowerCase();
                    }
                }
            }
        } catch (_e) {}
        return "";
    }

    function getLocalBuildInfo(extRoot) {
        let version = "1.0.1";
        let commit = "";
        let builtAt = "";
        if (fs && path && extRoot) {
            try {
                const manifestPath = path.join(extRoot, "CSXS", "manifest.xml");
                if (fs.existsSync(manifestPath)) {
                    const xml = fs.readFileSync(manifestPath, "utf8");
                    const m = /ExtensionBundleVersion="([^"]+)"/.exec(xml);
                    if (m && m[1]) version = m[1].trim();
                }
            } catch (_e) {}
            try {
                const versionPath = path.join(extRoot, "client", "version.json");
                if (fs.existsSync(versionPath)) {
                    const parsed = JSON.parse(fs.readFileSync(versionPath, "utf8"));
                    if (parsed && typeof parsed === "object") {
                        if (typeof parsed.version === "string" && parsed.version.trim()) version = parsed.version.trim();
                        if (typeof parsed.commit === "string" && /^[0-9a-f]{7,40}$/i.test(parsed.commit.trim())) {
                            commit = parsed.commit.trim().toLowerCase();
                        }
                        if (typeof parsed.builtAt === "string") builtAt = parsed.builtAt.trim();
                    }
                }
            } catch (_e2) {}
            const gitSha = readGitHeadCommit(extRoot);
            if (gitSha) commit = gitSha;
        }
        return { version, commit, builtAt };
    }

    function fetchJson(url, headers, timeoutMs, redirectsLeft) {
        return new Promise((resolve) => {
            const left = typeof redirectsLeft === "number" ? redirectsLeft : 5;
            if (!https) {
                resolve({ ok: false, status: 0, error: "Node HTTPS unavailable" });
                return;
            }
            let parsed;
            try {
                parsed = new URL(url);
            } catch (e) {
                resolve({ ok: false, status: 0, error: "Invalid URL" });
                return;
            }
            if (parsed.protocol !== "https:") {
                resolve({ ok: false, status: 0, error: "Unsupported protocol" });
                return;
            }
            let settled = false;
            const done = (val) => {
                if (settled) return;
                settled = true;
                resolve(val);
            };
            // CEP's Chromium URL is not a Node URL. Pass text to select the URL overload.
            const reqObj = https.get(parsed.href, {
                headers: Object.assign({ "User-Agent": "StudioComposer-UpdateChecker/1.0" }, headers || {})
            }, (res) => {
                const status = res.statusCode || 0;
                if (status >= 300 && status < 400 && res.headers && res.headers.location && left > 0) {
                    res.resume();
                    let nextUrl = res.headers.location;
                    try { nextUrl = new URL(nextUrl, parsed).toString(); } catch (_e) {}
                    fetchJson(nextUrl, headers, timeoutMs, left - 1).then(done);
                    return;
                }
                const chunks = [];
                let total = 0;
                const MAX_BYTES = 1048576;
                res.on("data", (chunk) => {
                    total += chunk.length;
                    if (total <= MAX_BYTES) chunks.push(chunk);
                });
                res.on("end", () => {
                    if (status < 200 || status >= 300) {
                        done({ ok: false, status, error: `HTTP ${status}` });
                        return;
                    }
                    try {
                        const txt = Buffer.concat(chunks).toString("utf8").replace(/^\uFEFF/, "");
                        done({ ok: true, status, data: JSON.parse(txt) });
                    } catch (parseErr) {
                        done({ ok: false, status, error: "Invalid JSON response" });
                    }
                });
                res.on("error", (err) => done({ ok: false, status, error: err && err.message ? err.message : String(err) }));
            });
            reqObj.setTimeout(timeoutMs || 6000, () => {
                try { reqObj.destroy(); } catch (_e) {}
                done({ ok: false, status: 0, error: "Request timed out" });
            });
            reqObj.on("error", (err) => done({ ok: false, status: 0, error: err && err.message ? err.message : String(err) }));
        });
    }

    async function checkForUpdates(opts) {
        const o = opts || {};
        const local = o.localInfo || getLocalBuildInfo(o.extRoot || "");
        const owner = o.owner || GITHUB_OWNER;
        const repo = o.repo || GITHUB_REPO;
        const fetcher = typeof o.fetchJson === "function" ? o.fetchJson : fetchJson;
        const ghHeaders = {
            Accept: "application/vnd.github+json",
            "User-Agent": `StudioComposer/${local.version}`
        };

        const apiBase = `https://api.github.com/repos/${owner}/${repo}`;
        const fallbackReleaseUrl = `https://github.com/${owner}/${repo}/releases/latest`;

        const relRes = await fetcher(apiBase + "/releases/latest", ghHeaders, 6000);
        if (relRes && relRes.ok && relRes.data && relRes.data.tag_name) {
            const rawTag = String(relRes.data.tag_name).trim();
            const cleanVer = rawTag.replace(/^v/i, "");
            if (compareSemver(cleanVer, local.version) > 0) {
                return {
                    ok: true,
                    hasUpdate: true,
                    source: "github_release",
                    updateKey: `release:${rawTag}`,
                    label: `v${cleanVer}`,
                    remoteVersion: cleanVer,
                    localVersion: local.version,
                    localCommit: local.commit,
                    releaseUrl: (typeof relRes.data.html_url === "string" && /^https:\/\//i.test(relRes.data.html_url))
                        ? relRes.data.html_url
                        : fallbackReleaseUrl,
                    summary: typeof relRes.data.name === "string" ? relRes.data.name.trim() : `Studio Composer v${cleanVer}`
                };
            }
            if (parseSemver(cleanVer)) {
                return { ok: true, hasUpdate: false, source: "github_release", localVersion: local.version, localCommit: local.commit };
            }
        }

        // The release asset remains available when the anonymous API quota is exhausted.
        const manifestUrl = o.manifestUrl || fallbackReleaseUrl + MANIFEST_PATH;
        if (manifestUrl) {
            const manifestRes = await fetcher(manifestUrl, { Accept: "application/json" }, 6000);
            if (manifestRes && manifestRes.ok && manifestRes.data && typeof manifestRes.data === "object") {
                const m = manifestRes.data;
                const remVer = typeof m.version === "string" ? m.version.trim().replace(/^v/i, "") : "";
                const remCommit = typeof m.commit === "string" ? m.commit.trim().toLowerCase() : "";
                const remBuiltAt = typeof m.builtAt === "string" ? m.builtAt.trim() : "";
                const relUrl = (typeof m.releaseUrl === "string" && /^https:\/\//i.test(m.releaseUrl))
                    ? m.releaseUrl
                    : fallbackReleaseUrl;

                if (remVer && compareSemver(remVer, local.version) > 0) {
                    return {
                        ok: true,
                        hasUpdate: true,
                        source: "github_manifest",
                        updateKey: `release:v${remVer}`,
                        label: `v${remVer}`,
                        remoteVersion: remVer,
                        remoteCommit: remCommit,
                        localVersion: local.version,
                        localCommit: local.commit,
                        releaseUrl: relUrl,
                        summary: typeof m.summary === "string" ? m.summary.trim() : ""
                    };
                }
                if (parseSemver(remVer) && parseSemver(local.version) && compareSemver(remVer, local.version) === 0 &&
                    remCommit && local.commit && !remCommit.startsWith(local.commit) && !local.commit.startsWith(remCommit)) {
                    const isNewerBuild = Date.parse(remBuiltAt) > Date.parse(local.builtAt);
                    if (isNewerBuild) {
                        return {
                            ok: true,
                            hasUpdate: true,
                            source: "github_manifest",
                            updateKey: `commit:${remCommit.slice(0, 12)}`,
                            label: remCommit.slice(0, 7),
                            remoteVersion: remVer || local.version,
                            remoteCommit: remCommit,
                            localVersion: local.version,
                            localCommit: local.commit,
                            releaseUrl: relUrl,
                            summary: typeof m.summary === "string" ? m.summary.trim() : ""
                        };
                    }
                }
                return {
                    ok: true,
                    hasUpdate: false,
                    source: "github_manifest",
                    localVersion: local.version,
                    localCommit: local.commit
                };
            }
        }

        return {
            ok: false,
            hasUpdate: false,
            localVersion: local.version,
            localCommit: local.commit,
            error: (relRes && relRes.error) || "Unable to reach update server"
        };
    }

    function findLocalInstallerExe(extRoot, localAppDataDir) {
        if (!fs || !path) return "";
        // Launch outside support_files so Windows can replace the runtime during an update.
        const name = "StudioComposerInstaller.exe";
        if (extRoot && localAppDataDir) {
            const bundled = path.join(extRoot, "support_files", name);
            if (fs.existsSync(bundled)) {
                let staging;
                try {
                    fs.mkdirSync(localAppDataDir, { recursive: true });
                    const cached = path.join(localAppDataDir, name);
                    staging = fs.mkdtempSync(path.join(localAppDataDir, ".manager-"));
                    const next = path.join(staging, name);
                    fs.copyFileSync(bundled, next, fs.constants.COPYFILE_EXCL);
                    fs.renameSync(next, cached);
                    return cached;
                } catch (_e) {
                    // A running legacy manager may lock its EXE. Prefer the release page.
                    return "";
                } finally {
                    if (staging) {
                        try { fs.rmSync(staging, { recursive: true, force: true }); } catch (_e) {}
                    }
                }
            }
        }
        const candidates = [];
        if (extRoot) candidates.push(path.join(extRoot, "installer", "StudioComposerInstaller.exe"));
        if (localAppDataDir) candidates.push(path.join(localAppDataDir, "StudioComposerInstaller.exe"));
        for (const p of candidates) {
            try {
                if (p && fs.existsSync(p)) return p;
            } catch (_e) {}
        }
        return "";
    }

    function startDetached(executable, args, windowsHide) {
        if (!cp || typeof cp.spawn !== "function") return Promise.resolve(false);
        return new Promise(resolve => {
            try {
                const child = cp.spawn(executable, args, { detached: true, stdio: "ignore", windowsHide });
                child.once("error", () => resolve(false));
                child.once("spawn", () => {
                    child.unref();
                    resolve(true);
                });
            } catch (_error) {
                resolve(false);
            }
        });
    }

    async function launchUpdateAction(opts) {
        const o = opts || {};
        const installerExe = findLocalInstallerExe(o.extRoot, o.localAppDataDir);
        if (installerExe && await startDetached(installerExe, [], false)) {
            return { ok: true, mode: "installer", path: installerExe };
        }
        const rawUrl = (o.releaseUrl && /^https:\/\//i.test(String(o.releaseUrl))) ? String(o.releaseUrl) : DEFAULT_RELEASES_URL;
        try {
            const cep = root && root.__adobe_cep__;
            if (cep && typeof cep.openURLInDefaultBrowser === "function") {
                const status = cep.openURLInDefaultBrowser(rawUrl);
                if (status == null || status === 0 || status === "0" || status === true) {
                    return { ok: true, mode: "browser", url: rawUrl };
                }
            }
        } catch (_error) {}
        if (await startDetached("explorer.exe", [rawUrl], true)) {
            return { ok: true, mode: "browser", url: rawUrl };
        }
        return { ok: false, error: "Could not open updater or browser" };
    }

    const api = {
        GITHUB_OWNER,
        GITHUB_REPO,
        DEFAULT_RELEASES_URL,
        parseSemver,
        compareSemver,
        readGitHeadCommit,
        getLocalBuildInfo,
        checkForUpdates,
        findLocalInstallerExe,
        launchUpdateAction
    };

    if (root) root.SCUpdateChecker = api;
    if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
