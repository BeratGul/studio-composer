"use strict";
window.SCPanelFactories.clipboard = function createClipboard(panel) {
    const { hasNode, fs, path, os, EXT_ROOT_DIR, escapeForExtendScript, evalHostScript } = panel.environment;
    const { state } = panel.model;
    const { dom } = panel;
    const { showToast } = panel.ui;
    const { activity, isHostBusy } = panel.hostOps;
    const { syncPrefsHints } = panel.prefs;

    function syncPastedImagePrefsUI() {
        const enabled = state.pasterEnabled !== false;
        const isCustom = state.pastedImageLocation === "custom_folder";
        if (dom.pasterFooterControls) {
            dom.pasterFooterControls.classList.toggle("hidden", !enabled);
        }
        if (dom.chkPasterEnabled) dom.chkPasterEnabled.checked = enabled;
        if (dom.chkPasterShowToasts) {
            dom.chkPasterShowToasts.checked = state.pasterShowToasts !== false;
            dom.chkPasterShowToasts.disabled = !enabled;
        }
        if (dom.pasterToastOptionRow) {
            dom.pasterToastOptionRow.classList.toggle("is-disabled", !enabled);
        }
        if (dom.pasterOptionsWrap) {
            dom.pasterOptionsWrap.classList.toggle("is-disabled", !enabled);
            dom.pasterOptionsWrap.querySelectorAll("input, button").forEach((el) => {
                el.disabled = !enabled;
            });
        }
        if (dom.chkPasterUseEpr) dom.chkPasterUseEpr.checked = Boolean(state.pasterUseEpr);
        if (dom.chkPasterCopySelectedLayers) dom.chkPasterCopySelectedLayers.checked = Boolean(state.pasterCopySelectedLayers);
        if (dom.radioPasteProject) dom.radioPasteProject.checked = !isCustom;
        if (dom.radioPasteCustom) dom.radioPasteCustom.checked = isCustom;
        if (dom.pasteCustomPathDisplay) {
            dom.pasteCustomPathDisplay.value = state.pastedImageCustomDir || "";
            dom.pasteCustomPathDisplay.title = state.pastedImageCustomDir || "";
        }
        if (dom.pasteCustomPathRow) {
            dom.pasteCustomPathRow.classList.toggle("is-disabled", !isCustom);
        }
        syncPrefsHints();
    }

    function setClipboardBusy(busy) {
        activity.clipboard = busy;
        if (dom.btnCopyFrame) dom.btnCopyFrame.classList.toggle("is-busy", busy);
        if (dom.btnPasteImage) dom.btnPasteImage.classList.toggle("is-busy", busy);
    }

    async function handleCopyFrame() {
        if (!state.pasterEnabled || isHostBusy()) return;
        const clipApi = window.SCClipboardImage;
        if (!clipApi || !hasNode) {
            showToast("Clipboard helper unavailable");
            return;
        }
        setClipboardBusy(true);
        let tempPngPath = "";
        let hostExportPath = "";
        let tempOutDir = "";
        try {
            const eprPath = EXT_ROOT_DIR ? path.join(EXT_ROOT_DIR, "support_files", "pngExport.epr") : "";
            const raw = await evalHostScript(
                `scCopyCurrentFrame("${escapeForExtendScript(eprPath)}", ${Boolean(state.pasterUseEpr)}, ${Boolean(state.pasterCopySelectedLayers)})`,
                15000
            );
            let parsed = null;
            try { parsed = JSON.parse(raw); } catch (_e) {}
            if (!parsed || !parsed.ok) {
                showToast((parsed && parsed.message) || "Could not export current frame");
                return;
            }
            tempOutDir = parsed.outputDirectory || "";
            hostExportPath = parsed.path || "";
            const waitTarget = tempOutDir
                ? { outputDirectory: tempOutDir, expectedPath: parsed.expectedPath }
                : hostExportPath;
            tempPngPath = await clipApi.waitForRenderedPng(waitTarget, 10000);
            if (!tempPngPath) {
                showToast("Timed out waiting for exported frame");
                return;
            }
            const copyRes = clipApi.copyImageToClipboard(tempPngPath);
            if (!copyRes.ok || state.pasterShowToasts) {
                showToast(copyRes.message || (copyRes.ok ? "Frame copied to clipboard" : "Failed to copy frame"));
            }
        } catch (err) {
            showToast("Failed to copy frame");
        } finally {
            for (const p of [tempPngPath, hostExportPath]) {
                if (p) {
                    try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch (_e) {}
                }
            }
            if (tempOutDir) {
                try {
                    const resolvedOut = path.resolve(tempOutDir).toLowerCase();
                    const tmpPrefix = path.resolve(os.tmpdir()).toLowerCase() + path.sep;
                    if (resolvedOut.startsWith(tmpPrefix) && fs.existsSync(tempOutDir)) {
                        fs.rmSync(tempOutDir, { recursive: true, force: true });
                    }
                } catch (_e) {}
            }
            setClipboardBusy(false);
        }
    }

    async function handlePasteImage() {
        if (!state.pasterEnabled || isHostBusy()) return;
        const clipApi = window.SCClipboardImage;
        if (!clipApi || !hasNode) {
            showToast("Clipboard helper unavailable");
            return;
        }
        setClipboardBusy(true);
        try {
            let projectDir = "";
            if (state.pastedImageLocation !== "custom_folder") {
                try {
                    const rawDir = await evalHostScript("scGetProjectDir()", 4000);
                    const trimmedDir = rawDir ? String(rawDir).trim() : "";
                    if (trimmedDir && trimmedDir !== "undefined" && trimmedDir !== "EvalScript error." && !trimmedDir.startsWith("{") && fs.existsSync(trimmedDir)) {
                        projectDir = trimmedDir;
                    }
                } catch (_e) {}
            }

            const dirRes = clipApi.resolvePasteDirectory({
                mode: state.pastedImageLocation,
                customDir: state.pastedImageCustomDir,
                projectDir
            });
            if (!dirRes.ok) {
                showToast(dirRes.message || "Could not resolve paste folder");
                return;
            }

            const filename = clipApi.createPasteFilename(dirRes.directory);
            const destPath = path.join(dirRes.directory, filename);
            const tmpFallbackDir = path.join(os.tmpdir(), "StudioComposer_Paste");
            let writtenPath = destPath;
            let pasteRes = clipApi.pasteImageFromClipboard(destPath);

            if (!pasteRes.ok && pasteRes.code !== "NO_IMAGE") {
                try {
                    if (!fs.existsSync(tmpFallbackDir)) fs.mkdirSync(tmpFallbackDir, { recursive: true });
                    const tmpPath = path.join(tmpFallbackDir, filename);
                    const fbRes = clipApi.pasteImageFromClipboard(tmpPath);
                    if (fbRes.ok) {
                        pasteRes = fbRes;
                        writtenPath = tmpPath;
                        try {
                            fs.copyFileSync(tmpPath, destPath);
                            if (fs.existsSync(destPath) && fs.statSync(destPath).size > 0) {
                                writtenPath = destPath;
                                try { fs.unlinkSync(tmpPath); } catch (_u) {}
                            }
                        } catch (_copyErr) {}
                    }
                } catch (_fbErr) {}
            }

            if (!pasteRes.ok) {
                showToast(pasteRes.message || "No image on clipboard");
                return;
            }

            let rawImport = await evalHostScript(`scImportPastedImage("${escapeForExtendScript(writtenPath)}")`, 15000);
            let impParsed = null;
            try { impParsed = JSON.parse(rawImport); } catch (_e) {}

            // Non-ASCII path fallback: retry import from ASCII temp folder if primary import failed
            let tmpImportPath = "";
            if ((!impParsed || !impParsed.ok) && impParsed && impParsed.code === "IMPORT_FAILED" && !writtenPath.startsWith(tmpFallbackDir)) {
                try {
                    if (!fs.existsSync(tmpFallbackDir)) fs.mkdirSync(tmpFallbackDir, { recursive: true });
                    tmpImportPath = path.join(tmpFallbackDir, filename);
                    fs.copyFileSync(writtenPath, tmpImportPath);
                    rawImport = await evalHostScript(`scImportPastedImage("${escapeForExtendScript(tmpImportPath)}")`, 15000);
                    try { impParsed = JSON.parse(rawImport); } catch (_e) {}
                    if (impParsed && impParsed.ok) {
                        // Primary path wasn't imported; remove orphaned duplicate
                        try { if (fs.existsSync(writtenPath)) fs.unlinkSync(writtenPath); } catch (_uOrig) {}
                    }
                } catch (_retryErr) {}
            }

            if (impParsed && impParsed.ok) {
                if (state.pasterShowToasts) showToast(impParsed.message || "Image pasted to timeline");
            } else {
                // Clean up newly created paste PNGs on failed host import so user folders aren't polluted
                for (const fp of [writtenPath, tmpImportPath]) {
                    if (fp) {
                        try { if (fs.existsSync(fp)) fs.unlinkSync(fp); } catch (_uFail) {}
                    }
                }
                showToast((impParsed && impParsed.message) || "Failed to paste image");
            }
        } catch (err) {
            showToast("Failed to paste image");
        } finally {
            setClipboardBusy(false);
        }
    }

    return { syncPastedImagePrefsUI, handleCopyFrame, handlePasteImage };
};
