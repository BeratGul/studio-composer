"use strict";
window.SCPanelFactories.premiere = function createPremiere(panel) {
    const { fs, childProcess, HOST_CTX, PPRO_CMD_EXE, EXPORT_MOGRT_EXE } = panel.environment;

    let pproCmdDaemon = null;
    let pproCmdDaemonBuf = "";
    let pproCmdCurrent = null;
    const pproCmdQueue = [];

    function runPProCmdOneShot(cmd) {
        return new Promise((resolve, reject) => {
            if (!childProcess || !PPRO_CMD_EXE || !fs.existsSync(PPRO_CMD_EXE)) {
                reject(new Error("SC_PProCmd.exe missing"));
                return;
            }
            childProcess.execFile(PPRO_CMD_EXE, [String(cmd)], { windowsHide: true, timeout: 10000 }, (err, stdout, stderr) => {
                if (err) {
                    reject(new Error((stderr || err.message || "").trim() || ("SC_PProCmd failed: " + cmd)));
                } else {
                    resolve(String(stdout || "").trim());
                }
            });
        });
    }

    let pproCmdFallbackInFlight = false;
    const PPRO_NON_RETRYABLE_TIMEOUT_CMDS = new Set(["paste", "group"]);

    function shutdownPProCmdDaemon() {
        const proc = pproCmdDaemon;
        pproCmdDaemon = null;
        pproCmdDaemonBuf = "";
        if (pproCmdCurrent) {
            const cur = pproCmdCurrent;
            pproCmdCurrent = null;
            if (cur.timer) clearTimeout(cur.timer);
            try { cur.reject(new Error("SC_PProCmd daemon shut down")); } catch (_) {}
        }
        while (pproCmdQueue.length > 0) {
            const q = pproCmdQueue.shift();
            if (q && q.timer) clearTimeout(q.timer);
            try { q.reject(new Error("SC_PProCmd daemon shut down")); } catch (_) {}
        }
        if (proc) {
            try {
                if (proc.stdin && !proc.stdin.destroyed) proc.stdin.write("quit\n");
            } catch (e) {}
            try { proc.kill(); } catch (e2) {}
        }
    }

    function killCurrentDaemonProc(proc) {
        if (pproCmdDaemon === proc) pproCmdDaemon = null;
        pproCmdDaemonBuf = "";
        if (proc) {
            try {
                if (proc.stdin && !proc.stdin.destroyed) proc.stdin.write("quit\n");
            } catch (e) {}
            try { proc.kill(); } catch (e2) {}
        }
    }

    function runFallbackAndPump(req) {
        pproCmdFallbackInFlight = true;
        runPProCmdOneShot(req.cmd)
            .then(req.resolve, req.reject)
            .finally(() => {
                pproCmdFallbackInFlight = false;
                pumpPProCmdQueue();
            });
    }

    function pumpPProCmdQueue() {
        if (pproCmdCurrent || pproCmdFallbackInFlight || pproCmdQueue.length === 0) return;
        if (!childProcess || !PPRO_CMD_EXE || !fs.existsSync(PPRO_CMD_EXE)) {
            while (pproCmdQueue.length > 0) {
                pproCmdQueue.shift().reject(new Error("SC_PProCmd.exe missing"));
            }
            return;
        }
        if (!pproCmdDaemon || pproCmdDaemon.killed || !pproCmdDaemon.stdin || pproCmdDaemon.stdin.destroyed) {
            pproCmdDaemonBuf = "";
            try {
                const proc = childProcess.spawn(PPRO_CMD_EXE, ["--daemon"], {
                    windowsHide: true,
                    stdio: ["pipe", "pipe", "ignore"]
                });
                pproCmdDaemon = proc;
                proc.stdout.setEncoding("utf8");
                proc.stdout.on("data", (chunk) => {
                    if (pproCmdDaemon !== proc) return;
                    pproCmdDaemonBuf += chunk;
                    let nlIdx;
                    while ((nlIdx = pproCmdDaemonBuf.indexOf("\n")) !== -1) {
                        const line = pproCmdDaemonBuf.slice(0, nlIdx).replace(/\r$/, "").trim();
                        pproCmdDaemonBuf = pproCmdDaemonBuf.slice(nlIdx + 1);
                        if (!line) continue;
                        const active = pproCmdCurrent;
                        if (active) {
                            pproCmdCurrent = null;
                            if (active.timer) clearTimeout(active.timer);
                            if (line === "OK") {
                                active.resolve("OK");
                            } else {
                                active.reject(new Error(line.replace(/^ERR:/, "").trim() || ("SC_PProCmd failed: " + active.cmd)));
                            }
                            pumpPProCmdQueue();
                        }
                    }
                });
                const onDaemonLost = () => {
                    // Only handle loss for the currently active daemon instance so delayed close on an old proc never hijacks a replacement
                    if (pproCmdDaemon !== proc) return;
                    pproCmdDaemon = null;
                    try { if (!proc.killed) proc.kill(); } catch (_) {}
                    const active = pproCmdCurrent;
                    if (active) {
                        pproCmdCurrent = null;
                        if (active.timer) clearTimeout(active.timer);
                        if (active.allowFallback && !PPRO_NON_RETRYABLE_TIMEOUT_CMDS.has(active.cmd)) {
                            runFallbackAndPump(active);
                            return;
                        }
                        active.reject(new Error("SC_PProCmd daemon closed"));
                    }
                    pumpPProCmdQueue();
                };
                if (proc.stdin) proc.stdin.on("error", onDaemonLost);
                proc.on("error", onDaemonLost);
                proc.on("close", onDaemonLost);
            } catch (eSpawn) {
                pproCmdDaemon = null;
                const next = pproCmdQueue.shift();
                if (next.allowFallback) {
                    runFallbackAndPump(next);
                } else {
                    next.reject(eSpawn);
                    pumpPProCmdQueue();
                }
                return;
            }
        }

        const activeProc = pproCmdDaemon;
        const req = pproCmdQueue.shift();
        pproCmdCurrent = req;
        req.timer = setTimeout(() => {
            if (pproCmdCurrent === req) {
                pproCmdCurrent = null;
                killCurrentDaemonProc(activeProc);
                // Never retry non-idempotent UI commands (paste/group/adjustmentlayer) after timeout: SendMessage may already have executed them
                if (req.allowFallback && !PPRO_NON_RETRYABLE_TIMEOUT_CMDS.has(req.cmd)) {
                    runFallbackAndPump(req);
                } else {
                    req.reject(new Error("SC_PProCmd timeout: " + req.cmd));
                    pumpPProCmdQueue();
                }
            }
        }, 10000);
        try {
            activeProc.stdin.write(String(req.cmd) + "\n");
        } catch (eWrite) {
            if (pproCmdCurrent === req) {
                pproCmdCurrent = null;
                clearTimeout(req.timer);
            }
            killCurrentDaemonProc(activeProc);
            if (req.allowFallback) {
                runFallbackAndPump(req);
            } else {
                req.reject(eWrite);
                pumpPProCmdQueue();
            }
        }
    }

    function sendPProDaemonCmd(cmd, allowFallback) {
        return new Promise((resolve, reject) => {
            if (!childProcess || !PPRO_CMD_EXE || !fs.existsSync(PPRO_CMD_EXE)) {
                reject(new Error("SC_PProCmd.exe missing"));
                return;
            }
            pproCmdQueue.push({
                cmd: String(cmd || "").trim(),
                allowFallback: Boolean(allowFallback),
                resolve,
                reject,
                timer: null
            });
            pumpPProCmdQueue();
        });
    }

    function runPProCmd(cmd) {
        return sendPProDaemonCmd(cmd, true);
    }

    function warmPProCmdDaemon() {
        if (!HOST_CTX.isPremiere || !childProcess || !PPRO_CMD_EXE || !fs.existsSync(PPRO_CMD_EXE)) return;
        sendPProDaemonCmd("warm", false).catch(() => {});
    }

    function runExportMogrt(savedDir, baseName) {
        return new Promise((resolve) => {
            if (!childProcess || !EXPORT_MOGRT_EXE || !fs.existsSync(EXPORT_MOGRT_EXE)) {
                resolve({ ok: false, disabled: true, message: "SC_ExportMogrt.exe missing" });
                return;
            }
            const args = [String(savedDir || "")];
            if (baseName) args.push(String(baseName));
            childProcess.execFile(EXPORT_MOGRT_EXE, args, { windowsHide: true, timeout: 18000 }, (err, stdout, stderr) => {
                const parsed = panel.environment.safeParseHostJson(String(stdout || "").trim());
                if (parsed) {
                    resolve(parsed);
                } else {
                    resolve({
                        ok: false,
                        disabled: false,
                        message: (stderr || (err && err.message) || "MOGRT export failed.").trim()
                    });
                }
            });
        });
    }

    return { shutdownPProCmdDaemon, runPProCmd, warmPProCmdDaemon, runExportMogrt };
};
