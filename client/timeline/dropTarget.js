"use strict";
window.SCPanelFactories.drop = function createDrop(panel) {
    const {
        hasNode, fs, path, zlib, HOST_CTX, SAVED_ELEMENTS_DIR, EXT_ROOT_DIR, EXPORT_MOGRT_EXE,
        escapeForExtendScript, evalHostScript, safeParseHostJson
    } = panel.environment;
    const { state } = panel.model;
    const { dom } = panel;
    const { showToast, toFileUrl } = panel.ui;
    const { runExportMogrt } = panel.premiere;
    const { extractMogrtPreview } = panel.thumbnails;
    const { isAnyModalOpen, promptTimelineSaveNameModal } = panel.dialogs;
    const { importBatchPathsToTarget } = panel.imports;
    const { refreshOutboundDragActive, hasOutboundDrag, finishInternalDrop } = panel.drag;
    const { clearPendingUnnestUndo, selectAssetCard } = panel.selection;
    const { activity, isHostBusy, setAddingOverlay, waitForNextPaint } = panel.hostOps;
    const { isCanvasFrameBlack } = panel.cards;
    const { clearTreeDragIndicators } = panel.tree;

    async function flattenPreviewPngOnBlack(pngPath) {
        if (!hasNode || !pngPath || !fs.existsSync(pngPath)) return false;
        try {
            const img = new Image();
            await new Promise((resolve, reject) => {
                let settled = false;
                const t = setTimeout(() => {
                    if (!settled) { settled = true; reject(new Error("PNG load timeout")); }
                }, 4000);
                img.onload = () => {
                    if (!settled) { settled = true; clearTimeout(t); resolve(); }
                };
                img.onerror = (err) => {
                    if (!settled) { settled = true; clearTimeout(t); reject(err); }
                };
                img.src = toFileUrl(pngPath) + "?t=" + Date.now();
            });
            const natW = img.naturalWidth || 0;
            const natH = img.naturalHeight || 0;
            if (natW <= 0 || natH <= 0) return false;
            const maxW = 640;
            const scale = natW > maxW ? (maxW / natW) : 1;
            const w = Math.max(1, Math.round(natW * scale));
            const h = Math.max(1, Math.round(natH * scale));
            const canvas = document.createElement("canvas");
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext("2d");
            if (!ctx) return false;
            ctx.fillStyle = "#000000";
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            if (isCanvasFrameBlack(ctx, w, h)) {
                try { fs.unlinkSync(pngPath); } catch (_eDel) {}
                return false;
            }
            const dataUrl = canvas.toDataURL("image/png");
            const b64 = dataUrl.replace(/^data:image\/png;base64,/, "");
            const tmpPng = pngPath + ".tmp";
            fs.writeFileSync(tmpPng, Buffer.from(b64, "base64"));
            fs.renameSync(tmpPng, pngPath);
            return true;
        } catch (e) {
            return false;
        }
    }

    function isExternalOsFileDrag(e) {
        if (hasOutboundDrag()) {
            return false;
        }
        if (!e.dataTransfer || !e.dataTransfer.types) return false;
        const types = Array.from(e.dataTransfer.types);
        return types.includes("Files");
    }

    function isPremiereTimelineDrag(e) {
        if (!HOST_CTX.isPremiere || !window.SCTimelineSaver) return false;
        const isOutboundActive = hasOutboundDrag();
        return window.SCTimelineSaver.isPremiereInternalDrag(e, isOutboundActive);
    }

    async function saveSelectedTimelineElementToTarget(targetCatId, targetFolderKey) {
        if (isHostBusy() || !hasNode || !window.SCTimelineSaver || !SAVED_ELEMENTS_DIR) return;
        clearPendingUnnestUndo();
        activity.savingElement = true;
        try {
            setAddingOverlay(true, "Inspecting selection...");
            await waitForNextPaint();
            const inspRaw = await evalHostScript("scInspectSelectedTimelineElement()", 15000);
            const insp = safeParseHostJson(inspRaw);
            if (!insp || !insp.ok) {
                showToast((insp && insp.message) || "Select clip(s) on the timeline first.");
                return;
            }

            const sanitizedDefault = window.SCTimelineSaver.sanitizeElementBaseName(insp.defaultName);
            const useMogrt = Boolean(HOST_CTX.isPremiere && insp.canExportMogrt && EXPORT_MOGRT_EXE && fs.existsSync(EXPORT_MOGRT_EXE));
            setAddingOverlay(false);
            const rawChosenName = await promptTimelineSaveNameModal({
                defaultName: sanitizedDefault,
                clipCount: Number(insp.clipCount) || 1,
                isMogrt: useMogrt
            });
            if (!rawChosenName) return;
            const chosenName = window.SCTimelineSaver.sanitizeElementBaseName(rawChosenName);
            const userCustomizedName = chosenName !== sanitizedDefault;

            // Abort safely if timeline selection changed or cleared while modal was open
            if (insp.sig) {
                const postModalSig = await evalHostScript("scEditorCheckSelectionSig()", 4000);
                if (typeof postModalSig === "string" && postModalSig !== insp.sig) {
                    showToast("Timeline selection changed — save cancelled.");
                    return;
                }
            }

            setAddingOverlay(true, "Saving asset...");
            await waitForNextPaint();

            if (useMogrt) {
                try { await evalHostScript("scMakeTimelineCurrent()", 3000); } catch (_eFocusTl) {}
                const mogrtRes = await runExportMogrt(SAVED_ELEMENTS_DIR, chosenName);
                if (mogrtRes && mogrtRes.ok && mogrtRes.mogrtPath && fs.existsSync(mogrtRes.mogrtPath)) {
                    extractMogrtPreview(mogrtRes.mogrtPath);
                    importBatchPathsToTarget([mogrtRes.mogrtPath], targetCatId, targetFolderKey, {
                        skipStoragePrompt: true,
                        preserveScroll: true,
                        skipWaveformReload: true
                    });
                    const addedNorm = mogrtRes.mogrtPath.toLowerCase();
                    const addedAsset = state.assetsByNormPath ? state.assetsByNormPath.get(addedNorm) : null;
                    if (addedAsset && dom.assetGrid) {
                        const cardEl = Array.from(dom.assetGrid.querySelectorAll(".grid-view-item")).find(
                            (el) => el._asset && el._asset.normPath === addedNorm
                        );
                        if (cardEl) selectAssetCard(cardEl, addedAsset, null);
                    }
                    showToast(`Saved "${mogrtRes.displayName || path.basename(mogrtRes.mogrtPath, ".mogrt")}"`);
                    return;
                }
                if (mogrtRes && !mogrtRes.disabled) {
                    showToast(mogrtRes.message || "Failed to export Motion Graphics Template.");
                    return;
                }
            }

            const alloc = window.SCTimelineSaver.allocateUniqueElementPaths(SAVED_ELEMENTS_DIR, chosenName);
            const eprPath = EXT_ROOT_DIR ? path.join(EXT_ROOT_DIR, "support_files", "pngExport.epr") : "";
            const expRaw = await evalHostScript(
                `scExportSelectedTimelineElement("${escapeForExtendScript(alloc.prprojPath)}", "${escapeForExtendScript(eprPath)}", "${escapeForExtendScript(alloc.previewBaseNoExt)}", "${escapeForExtendScript(alloc.displayName)}")`,
                60000
            );
            const exp = safeParseHostJson(expRaw);
            if (!exp || !exp.ok || !fs.existsSync(alloc.prprojPath)) {
                // Clean up any preview PNG written before exportAsProject failed so it cannot pollute Browse or watched bins
                try { if (alloc.previewPath && fs.existsSync(alloc.previewPath)) fs.unlinkSync(alloc.previewPath); } catch (_eCleanPng) {}
                showToast((exp && exp.message) || "Failed to export timeline selection.");
                return;
            }

            if (!userCustomizedName && insp.defaultName === "Graphic" && zlib) {
                try {
                    const prXml = zlib.gunzipSync(fs.readFileSync(alloc.prprojPath)).toString("utf8");
                    const instMatch = prXml.match(/<InstanceName>([^<]+)<\/InstanceName>/);
                    if (instMatch && instMatch[1] && instMatch[1].trim() && instMatch[1].trim() !== "Graphic") {
                        alloc.displayName = instMatch[1].trim();
                    }
                } catch (_eXml) {}
            }

            // Write .scmeta.json BEFORE flattening/finalizing <stem>.png so Project-watched folders never import the sidecar preview PNG
            window.SCTimelineSaver.writeTimelineElementSidecar(alloc.metaPath, {
                name: alloc.displayName,
                duration: exp.duration,
                videoTracks: exp.videoTracks,
                audioTracks: exp.audioTracks,
                hasAdjustmentLayer: Boolean(exp.hasAdjustmentLayer),
                clipCount: exp.clipCount,
                markerOffsetSec: Number(exp.markerOffsetSec) || 0,
                createdAt: Date.now()
            });

            if (!exp.previewSkippedBlank && exp.previewPath && window.SCClipboardImage && typeof window.SCClipboardImage.waitForRenderedPng === "function") {
                try {
                    const renderedPng = await window.SCClipboardImage.waitForRenderedPng(exp.previewPath, 2500);
                    if (renderedPng && fs.existsSync(renderedPng)) {
                        const normRendered = path.resolve(renderedPng).toLowerCase();
                        const normAllocPrev = path.resolve(alloc.previewPath).toLowerCase();
                        if (normRendered !== normAllocPrev) {
                            fs.copyFileSync(renderedPng, alloc.previewPath);
                        }
                        await flattenPreviewPngOnBlack(alloc.previewPath);
                    }
                } catch (_ePng) {}
            }

            importBatchPathsToTarget([alloc.prprojPath], targetCatId, targetFolderKey, {
                skipStoragePrompt: true,
                preserveScroll: true,
                skipWaveformReload: true
            });

            const addedNorm = alloc.prprojPath.toLowerCase();
            const addedAsset = state.assetsByNormPath ? state.assetsByNormPath.get(addedNorm) : null;
            if (addedAsset && dom.assetGrid) {
                const cardEl = Array.from(dom.assetGrid.querySelectorAll(".grid-view-item")).find(
                    (el) => el._asset && el._asset.normPath === addedNorm
                );
                if (cardEl) selectAssetCard(cardEl, addedAsset, null);
            }
            showToast(`Saved "${alloc.displayName}"`);
        } catch (err) {
            showToast((err && err.message) ? err.message : "Failed to save timeline asset.");
        } finally {
            setAddingOverlay(false);
            activity.savingElement = false;
        }
    }

    function bindDropTarget() {
        // Module 1: Drag & Drop Overlay Suppression (Outbound vs Inbound)

        function setDropOverlayText(mode) {
            if (!dom.dropOverlay) return;
            const titleEl = dom.dropOverlay.querySelector(".drop-title");
            const subEl = dom.dropOverlay.querySelector(".drop-subtitle");
            if (mode === "timeline") {
                if (titleEl) titleEl.textContent = "Drop Here";
                if (subEl) subEl.textContent = "Save as reusable asset";
            } else {
                if (titleEl) titleEl.textContent = "Drop Folders Here";
                if (subEl) subEl.textContent = "Add to your selected Category";
            }
        }

        window.addEventListener("dragenter", (e) => {
            if (isAnyModalOpen()) {
                dom.dropOverlay.classList.add("hidden");
                return;
            }
            if (hasOutboundDrag()) {
                refreshOutboundDragActive();
                dom.dropOverlay.classList.add("hidden");
                return;
            }
            if (dom.folderTree && e.target && dom.folderTree.contains(e.target)) {
                dom.dropOverlay.classList.add("hidden");
                return;
            }
            if (isExternalOsFileDrag(e)) {
                e.preventDefault();
                setDropOverlayText("files");
                dom.dropOverlay.classList.remove("hidden");
            } else if (isPremiereTimelineDrag(e)) {
                e.preventDefault();
                if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
                setDropOverlayText("timeline");
                dom.dropOverlay.classList.remove("hidden");
            }
        });

        window.addEventListener("dragover", (e) => {
            if (isAnyModalOpen()) {
                dom.dropOverlay.classList.add("hidden");
                return;
            }
            if (hasOutboundDrag()) {
                refreshOutboundDragActive();
                e.preventDefault();
                if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
                dom.dropOverlay.classList.add("hidden");
                return;
            }
            if (dom.folderTree && e.target && dom.folderTree.contains(e.target)) {
                dom.dropOverlay.classList.add("hidden");
                return;
            }
            if (isExternalOsFileDrag(e)) {
                e.preventDefault();
                setDropOverlayText("files");
                dom.dropOverlay.classList.remove("hidden");
                return;
            }
            if (isPremiereTimelineDrag(e)) {
                e.preventDefault();
                if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
                setDropOverlayText("timeline");
                dom.dropOverlay.classList.remove("hidden");
                return;
            }
            dom.dropOverlay.classList.add("hidden");
        });

        window.addEventListener("dragleave", (e) => {
            if (hasOutboundDrag()) {
                refreshOutboundDragActive();
                return;
            }
            if (e.relatedTarget === null) {
                dom.dropOverlay.classList.add("hidden");
                clearTreeDragIndicators();
            }
        });

        window.addEventListener("drop", (e) => {
            clearTreeDragIndicators();
            if (isAnyModalOpen()) {
                e.preventDefault();
                dom.dropOverlay.classList.add("hidden");
                return;
            }
            if (hasOutboundDrag()) {
                e.preventDefault();
                dom.dropOverlay.classList.add("hidden");
                finishInternalDrop();
                return;
            }
            e.preventDefault();
            dom.dropOverlay.classList.add("hidden");
            if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                const droppedPaths = [];
                for (let i = 0; i < e.dataTransfer.files.length; i++) {
                    const f = e.dataTransfer.files[i];
                    if (f && f.path) droppedPaths.push(f.path);
                }
                if (droppedPaths.length > 0) {
                    const targetFolderKey = (state.selectedNodeId && state.selectedNodeId.includes("::")) ? state.selectedNodeId : null;
                    const targetCatId = targetFolderKey
                        ? targetFolderKey.split("::")[0]
                        : ((state.selectedNodeId && state.selectedNodeId.startsWith("cat_")) ? state.selectedNodeId : state.activeCategoryForAdd);
                    importBatchPathsToTarget(droppedPaths, targetCatId, targetFolderKey);
                }
            } else if (isPremiereTimelineDrag(e)) {
                const hitRow = (e.target && typeof e.target.closest === "function")
                    ? e.target.closest("[data-node-key], [data-category-id]")
                    : null;
                const hitNodeKey = hitRow ? (hitRow.getAttribute("data-node-key") || "") : "";
                const hitCatId = hitRow ? (hitRow.getAttribute("data-category-id") || "") : "";
                let targetFolderKey = hitNodeKey && hitNodeKey.includes("::") && !hitNodeKey.includes("::file::")
                    ? hitNodeKey
                    : ((state.selectedNodeId && state.selectedNodeId.includes("::")) ? state.selectedNodeId : null);
                let targetCatId = hitCatId || (targetFolderKey
                    ? targetFolderKey.split("::")[0]
                    : ((state.selectedNodeId && state.selectedNodeId.startsWith("cat_")) ? state.selectedNodeId : state.activeCategoryForAdd));
                const resolvedCat = state.categories.find((c) => c.id === targetCatId);
                if (!resolvedCat || resolvedCat.isAssetPack) {
                    targetCatId = "cat_mylibrary";
                    targetFolderKey = null;
                }
                saveSelectedTimelineElementToTarget(targetCatId, targetFolderKey);
            }
        });
    }

    return {
        isExternalOsFileDrag, isPremiereTimelineDrag, saveSelectedTimelineElementToTarget,
        bindDropTarget
    };
};
