"use strict";
window.SCPanelFactories.placement = function createPlacement(panel) {
    const {
        fs, path, os, cryptoNode, HOST_CTX, LOCAL_PREVIEWS_DIR, ASSET_PACK_LIBRARY_DIR,
        ASSET_PACK_MEDIA_DIR, AE_EXTRACTED_DIR, escapeForExtendScript, evalHostScript, safeParseHostJson
    } = panel.environment;
    const { activity, isHostBusy, setAddingOverlay, waitForNextPaint } = panel.hostOps;
    const { state } = panel.model;
    const { dom } = panel;
    const { showToast } = panel.ui;
    const {
        loadStandaloneManifest, ensureGraphicParamsCachedForPaths, getOrBuildPatchedMogrt,
        getUserMogrtDurationSec
    } = panel.templates;
    const { runPProCmd } = panel.premiere;
    const { ensureWaveformCacheLoaded, getWaveformCacheKey } = panel.waveformCache;
    const { renderModifiedAudioToWavFile } = panel.audioRender;
    const { getPitchRate, stopAudioPreview } = panel.playback;
    const { updateDockDurationDisplay } = panel.marks;
    const { stopVideoPreviewAudio } = panel.media;
    const { handlePanelFocusLost } = panel.focus;
    const { triggerPostAddEditReveal } = panel.editor;
    const { clearPendingUnnestUndo } = panel.selection;

    // ================= HOST TIMELINE PLACEMENT + FOCUS TRANSFER =================

    function releasePanelFocus() {
        try {
            if (window.__adobe_cep__ && typeof window.__adobe_cep__.invokeSync === "function") {
                window.__adobe_cep__.invokeSync("loseFocus", "");
                handlePanelFocusLost();
            }
        } catch (e) {}
    }

    async function runStandaloneSequencePlacement(seqOut, seqMetaStr, withAudio, errorLabel) {
        try {
            const r1 = safeParseHostJson(await evalHostScript(`scSeqStandaloneStep1("${escapeForExtendScript(seqOut)}", "${escapeForExtendScript(seqMetaStr)}", ${Boolean(withAudio)})`, 60000));
            if (!r1 || !r1.ok) {
                await evalHostScript("scSeqStandaloneAbort()", 10000).catch(() => {});
                showToast((r1 && r1.message) || `${errorLabel} preparation failed.`);
                return null;
            }
            await runPProCmd("copy");
            const r2 = safeParseHostJson(await evalHostScript("scSeqStandaloneStep2()", 30000));
            if (!r2 || !r2.ok) {
                await evalHostScript("scSeqStandaloneAbort()", 10000).catch(() => {});
                showToast((r2 && r2.message) || "Sequence target prepare failed.");
                return null;
            }
            await runPProCmd("paste");
            if ((Number(r1.clipCount) || 0) > 1) {
                try { await runPProCmd("group"); } catch (_eGrp) {}
            }
            let r3 = safeParseHostJson(await evalHostScript("scSeqStandaloneStep3(false)", 60000));
            if (!r3 || !r3.ok) {
                await evalHostScript("scSeqStandaloneAbort()", 10000).catch(() => {});
                showToast((r3 && r3.message) || `${errorLabel} finalization failed.`);
                return null;
            }
            if (Array.isArray(r3.aegPaths) && r3.aegPaths.length > 0) {
                await ensureGraphicParamsCachedForPaths(r3.aegPaths);
            }
            return r3;
        } catch (seqErr) {
            await evalHostScript("scSeqStandaloneAbort()", 10000).catch(() => {});
            showToast((seqErr && seqErr.message) ? seqErr.message : `Failed to place ${errorLabel.toLowerCase()}.`);
            return null;
        }
    }

    async function placeAssetInHost(asset, overrideModeOrOpts) {
        if (!asset || isHostBusy()) return;
        clearPendingUnnestUndo();
        const placementOpts = (overrideModeOrOpts && typeof overrideModeOrOpts === "object") ? overrideModeOrOpts : null;
        const overrideMode = (typeof overrideModeOrOpts === "string") ? overrideModeOrOpts : (placementOpts ? placementOpts.mode : null);
        activity.placingAsset = true;
        try {
            stopAudioPreview();
            stopVideoPreviewAudio();
            const selCard = dom.assetGrid.querySelector(".grid-view-item.grid-view-item_selected");
            if (selCard) {
                const v = selCard.querySelector("video");
                if (v) v.muted = true;
            }

            if (document.activeElement && typeof document.activeElement.blur === "function") {
                document.activeElement.blur();
            }

            const rawMode = overrideMode || state.placementMode || "smart";
            const mode = (rawMode === "overwrite" || rawMode === "ripple") ? rawMode : "smart";
            const isCurrentSelectedAudio = state.selectedAsset && state.selectedAsset.path === asset.path && asset.type === "audio";
            const speed = isCurrentSelectedAudio ? getPitchRate() : 1.0;
            const reverse = isCurrentSelectedAudio ? Boolean(state.audioReverse) : false;
            const volumeRatio = (asset.type === "audio" && state.applyVolumeOnAdd) ? Math.max(0, Math.min(1, Number(state.previewVolume))) : 1;

            // Asset Pack non-audio items (MOGRTs, Sequences, Animated Fonts) — 100% standalone via local Library + SCAepTools + SC_PProCmd.exe
            // Note: Asset Pack audio (type === "audio") has a direct disk path in asset.path, so we route it
            // through scPlaceAsset with "link_original" so it links the original file directly without copying to the project folder!
            if (asset.isAssetPackItem && asset.type !== "audio") {
                const itType = Number(asset.assetPackItemType) || 401;
                let customFontText = "";
                if (itType === 403 || itType === 11 || asset.type === "font") {
                    customFontText = (dom.animatedFontTextInput ? dom.animatedFontTextInput.value : state.animatedFontText) || "";
                    if (customFontText.length === 0) {
                        showToast("Write your text first");
                        if (dom.animatedFontTextInput) dom.animatedFontTextInput.focus();
                        return;
                    }
                }
                const manifest = loadStandaloneManifest();
                const entry = (manifest && manifest.items && asset.assetPackItemId)
                    ? manifest.items[String(asset.assetPackItemId)]
                    : null;
                if (!entry || !window.SCAepTools) {
                    showToast("Asset Pack item not found in standalone library.");
                    return;
                }
                setAddingOverlay(true, "Adding...");
                await waitForNextPaint();
                const dropTarget = {};
                if (Number.isFinite(placementOpts?.targetInsertSec)) {
                    dropTarget.targetInsertSec = placementOpts.targetInsertSec;
                    dropTarget.targetVideoTrack = placementOpts.targetVideoTrack;
                }
                const needsSeqSize = HOST_CTX.isAfterEffects || itType !== 402;
                let seqInfo = { ok: true, width: 1920, height: 1080 };
                if (needsSeqSize) {
                    const seqRaw = await evalHostScript("scGetActiveSequenceSize()");
                    seqInfo = safeParseHostJson(seqRaw);
                    if (!seqInfo || !seqInfo.ok) {
                        showToast((seqInfo && seqInfo.message) || "Please open a sequence first.");
                        return;
                    }
                }

                const withAud = asset.containsAudio ? Boolean(state.addSound) : true;
                const tmpFiles = [];
                let importedOk = false;
                let parsedFinal = null;
                try {
                    if (HOST_CTX.isAfterEffects) {
                        const aeExtractRoot = AE_EXTRACTED_DIR || path.join(os.tmpdir(), "sc_ae_extracted");
                        if (itType === 403 || itType === 11 || asset.type === "font") {
                            const atlasPath = path.join(ASSET_PACK_LIBRARY_DIR, entry.atlas);
                            const fontOut = path.join(os.tmpdir(), `sc_font_${Date.now()}_${Math.floor(Math.random() * 100000)}.mogrt`);
                            tmpFiles.push(fontOut);
                            const built = window.SCAepTools.buildAnimatedFontMogrt(atlasPath, entry.fontMeta, customFontText, seqInfo.width, seqInfo.height, fontOut);
                            const fontKey = `${atlasPath.toLowerCase()}|${customFontText}|${seqInfo.width}x${seqInfo.height}`;
                            const fontHash = cryptoNode
                                ? cryptoNode.createHash("md5").update(fontKey).digest("hex").slice(0, 16)
                                : `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
                            const fontExtractDir = path.join(aeExtractRoot, "font_" + fontHash);
                            const extRes = window.SCAepTools.extractAepFromMogrt(fontOut, fontExtractDir);
                            if (!extRes || !extRes.aepPath) {
                                showToast("Failed to extract After Effects font composition.");
                                return;
                            }
                            const metaStr = JSON.stringify({
                                name: customFontText + " - " + (entry.name || "Animated Font"),
                                compName: extRes.compName || "Text",
                                mogrtInfo: built.mogrtInfo
                            });
                            const resRaw = await evalHostScript(`scPlaceAeTemplate("${escapeForExtendScript(extRes.aepPath)}", "${escapeForExtendScript(metaStr)}", true, true)`, 60000);
                            parsedFinal = safeParseHostJson(resRaw);
                            if (!parsedFinal || !parsedFinal.ok) {
                                showToast((parsedFinal && parsedFinal.message) || "Animated Font import failed.");
                                return;
                            }
                            importedOk = true;
                        } else if (itType === 402) {
                            const srcSeqPath = path.join(ASSET_PACK_LIBRARY_DIR, entry.file);
                            const itemHash = String(asset.assetPackItemId || path.basename(entry.file, ".prproj")).replace(/[^a-zA-Z0-9_-]/g, "_");
                            fs.mkdirSync(aeExtractRoot, { recursive: true });
                            const seqOut = path.join(aeExtractRoot, `seq_${itemHash}.prproj`);
                            window.SCAepTools.prepareSequencePrproj(srcSeqPath, ASSET_PACK_MEDIA_DIR, seqOut);
                            const splitPts = (entry.sequenceMeta && Array.isArray(entry.sequenceMeta.splitPoints)) ? entry.sequenceMeta.splitPoints : [];
                            const cutSec = Number(splitPts[0]) || 0;
                            const aeSeqMeta = JSON.stringify({
                                name: entry.name,
                                compName: entry.name,
                                cutSec,
                                isTransition: splitPts.length > 0,
                                volumeRatio: 1.0
                            });
                            const resRaw = await evalHostScript(`scPlaceAeTemplate("${escapeForExtendScript(seqOut)}", "${escapeForExtendScript(aeSeqMeta)}", ${withAud}, false)`, 60000);
                            parsedFinal = safeParseHostJson(resRaw);
                            if (!parsedFinal || !parsedFinal.ok) {
                                showToast((parsedFinal && parsedFinal.message) || "Premiere Sequence import failed in After Effects.");
                                return;
                            }
                            importedOk = true;
                        } else {
                            const srcMogrtPath = path.join(ASSET_PACK_LIBRARY_DIR, entry.file);
                            const itemHash = String(asset.assetPackItemId || path.basename(entry.file, ".mogrt")).replace(/[^a-zA-Z0-9_-]/g, "_");
                            const extDir = path.join(aeExtractRoot, itemHash);
                            const extRes = window.SCAepTools.extractAepFromMogrt(srcMogrtPath, extDir);
                            if (!extRes || !extRes.aepPath) {
                                showToast("No After Effects project found inside template.");
                                return;
                            }
                            const aeMetaStr = JSON.stringify({
                                name: entry.name,
                                compName: extRes.compName || "",
                                mediaDir: ASSET_PACK_MEDIA_DIR,
                                mogrtInfo: entry.mogrtInfo,
                                transitionInfo: entry.transitionInfo,
                                additionalFootage: entry.additionalFootage,
                                volumeRatio: 1.0
                            });
                            const resRaw = await evalHostScript(`scPlaceAeTemplate("${escapeForExtendScript(extRes.aepPath)}", "${escapeForExtendScript(aeMetaStr)}", ${withAud}, false)`, 60000);
                            parsedFinal = safeParseHostJson(resRaw);
                            if (!parsedFinal || !parsedFinal.ok) {
                                showToast((parsedFinal && parsedFinal.message) || "After Effects template import failed.");
                                return;
                            }
                            importedOk = true;
                        }
                    } else if (itType === 403 || itType === 11 || asset.type === "font") {
                        const atlasPath = path.join(ASSET_PACK_LIBRARY_DIR, entry.atlas);
                        const fontOut = path.join(os.tmpdir(), `sc_font_${Date.now()}_${Math.floor(Math.random() * 100000)}.mogrt`);
                        tmpFiles.push(fontOut);
                        const built = window.SCAepTools.buildAnimatedFontMogrt(atlasPath, entry.fontMeta, customFontText, seqInfo.width, seqInfo.height, fontOut);
                        const metaStr = JSON.stringify({ ...dropTarget, name: entry.name, mogrtInfo: built.mogrtInfo });
                        const resRaw = await evalHostScript(`scPlaceStandaloneMogrt("${escapeForExtendScript(fontOut)}", "${escapeForExtendScript(metaStr)}", true, true)`, 60000);
                        parsedFinal = safeParseHostJson(resRaw);
                        if (!parsedFinal || !parsedFinal.ok) {
                            showToast((parsedFinal && parsedFinal.message) || "Animated Font import failed.");
                            return;
                        }
                        if (parsedFinal.aegPath) await ensureGraphicParamsCachedForPaths([parsedFinal.aegPath]);
                        importedOk = true;
                    } else if (itType === 402) {
                        const srcSeqPath = path.join(ASSET_PACK_LIBRARY_DIR, entry.file);
                        const seqOut = path.join(os.tmpdir(), `sc_seq_${Date.now()}_${Math.floor(Math.random() * 100000)}.prproj`);
                        tmpFiles.push(seqOut);
                        window.SCAepTools.prepareSequencePrproj(srcSeqPath, ASSET_PACK_MEDIA_DIR, seqOut);
                        const seqMetaStr = JSON.stringify({ ...dropTarget, name: entry.name, sequenceMeta: entry.sequenceMeta, volumeRatio: 1.0 });
                        const r3 = await runStandaloneSequencePlacement(seqOut, seqMetaStr, withAud, "Sequence");
                        if (!r3) return;
                        parsedFinal = r3;
                        importedOk = true;
                    } else {
                        const srcMogrtPath = path.join(ASSET_PACK_LIBRARY_DIR, entry.file);
                        let mogrtToImport = srcMogrtPath;
                        if (seqInfo.width !== 1920 || seqInfo.height !== 1080) {
                            mogrtToImport = getOrBuildPatchedMogrt(srcMogrtPath, seqInfo.width, seqInfo.height, tmpFiles);
                        }
                        const mgtMetaStr = JSON.stringify({
                            ...dropTarget,
                            name: entry.name,
                            mediaDir: ASSET_PACK_MEDIA_DIR,
                            mogrtInfo: entry.mogrtInfo,
                            transitionInfo: entry.transitionInfo,
                            additionalFootage: entry.additionalFootage,
                            volumeRatio: 1.0
                        });
                        const resRaw = await evalHostScript(`scPlaceStandaloneMogrt("${escapeForExtendScript(mogrtToImport)}", "${escapeForExtendScript(mgtMetaStr)}", ${withAud}, false)`, 60000);
                        parsedFinal = safeParseHostJson(resRaw);
                        if (!parsedFinal || !parsedFinal.ok) {
                            showToast((parsedFinal && parsedFinal.message) || "Template import failed.");
                            return;
                        }
                        if (parsedFinal.needsGroup) {
                            try { await runPProCmd("group"); } catch (_eMgtGrp) {}
                        }
                        if (parsedFinal.aegPath) await ensureGraphicParamsCachedForPaths([parsedFinal.aegPath]);
                        importedOk = true;
                    }
                } finally {
                    for (const tf of tmpFiles) {
                        try { if (fs.existsSync(tf)) fs.unlinkSync(tf); } catch (e) {}
                    }
                }

                releasePanelFocus();
                if (importedOk) {
                    const hasEditableAeg = Boolean(
                        HOST_CTX.isAfterEffects ||
                        (parsedFinal && parsedFinal.aegPath) ||
                        (parsedFinal && Array.isArray(parsedFinal.aegPaths) && parsedFinal.aegPaths.length > 0)
                    );
                    if (hasEditableAeg) {
                        const postSig = (parsedFinal && typeof parsedFinal.sig === "string") ? parsedFinal.sig : "";
                        await triggerPostAddEditReveal(postSig, !HOST_CTX.isAfterEffects);
                    }
                }
                return;
            }

            if (HOST_CTX.isPremiere && asset.type === "prproj" && asset.isTimelineElement && window.SCAepTools && typeof window.SCAepTools.prepareSequencePrproj === "function") {
                setAddingOverlay(true, "Adding...");
                await waitForNextPaint();
                const seqOut = path.join(os.tmpdir(), `sc_tlel_${Date.now()}_${Math.floor(Math.random() * 100000)}.prproj`);
                let parsedTl = null;
                let placedOk = false;
                try {
                    window.SCAepTools.prepareSequencePrproj(asset.path, path.dirname(asset.path), seqOut);
                    const tlMeta = asset.timelineMeta || {};
                    const markerOffsetSec = Number(tlMeta.markerOffsetSec) || 0;
                    const seqMetaObj = {
                        name: asset.name,
                        isTimelineElement: true,
                        sequenceMeta: {
                            duration: Number(tlMeta.duration) || 5.0,
                            videoTracks: Number(tlMeta.videoTracks) || 0,
                            audioTracks: Number(tlMeta.audioTracks) || 0,
                            splitPoints: markerOffsetSec > 0.001 ? [markerOffsetSec] : []
                        },
                        volumeRatio: 1.0
                    };
                    if (placementOpts) {
                        if (typeof placementOpts.targetInsertSec === "number" && isFinite(placementOpts.targetInsertSec)) {
                            seqMetaObj.targetInsertSec = placementOpts.targetInsertSec;
                        }
                        if (typeof placementOpts.targetVideoTrack === "number" && placementOpts.targetVideoTrack >= 0) {
                            seqMetaObj.targetVideoTrack = placementOpts.targetVideoTrack;
                        }
                        if (typeof placementOpts.targetAudioTrack === "number" && placementOpts.targetAudioTrack >= 0) {
                            seqMetaObj.targetAudioTrack = placementOpts.targetAudioTrack;
                        }
                    }
                    const seqMetaStr = JSON.stringify(seqMetaObj);
                    parsedTl = await runStandaloneSequencePlacement(seqOut, seqMetaStr, true, "Element");
                    if (!parsedTl) return;
                    placedOk = true;
                } finally {
                    try { if (fs.existsSync(seqOut)) fs.unlinkSync(seqOut); } catch (e) {}
                }
                releasePanelFocus();
                if (placedOk && parsedTl && Array.isArray(parsedTl.aegPaths) && parsedTl.aegPaths.length > 0) {
                    const postSig = (typeof parsedTl.sig === "string") ? parsedTl.sig : "";
                    await triggerPostAddEditReveal(postSig, true);
                }
                return;
            } else if (HOST_CTX.isAfterEffects && asset.type === "prproj" && asset.isTimelineElement && window.SCAepTools && typeof window.SCAepTools.prepareSequencePrproj === "function") {
                setAddingOverlay(true, "Adding...");
                await waitForNextPaint();
                const aeUserDir = LOCAL_PREVIEWS_DIR
                    ? path.join(LOCAL_PREVIEWS_DIR, "AeExtracted")
                    : path.join(os.tmpdir(), "sc_ae_extracted");
                fs.mkdirSync(aeUserDir, { recursive: true });
                const tlHash = cryptoNode
                    ? cryptoNode.createHash("md5").update(asset.path.toLowerCase()).digest("hex").slice(0, 14)
                    : String(asset.path.length);
                const seqOut = path.join(aeUserDir, `tl_${tlHash}.prproj`);
                window.SCAepTools.prepareSequencePrproj(asset.path, path.dirname(asset.path), seqOut);
                const tlMetaStr = JSON.stringify({
                    name: asset.name.replace(/\.prproj$/i, ""),
                    cutSec: Number((asset.timelineMeta || {}).markerOffsetSec) || 0
                });
                const rawAeTl = await evalHostScript(`scPlaceAeTemplate("${escapeForExtendScript(seqOut)}", "${escapeForExtendScript(tlMetaStr)}", true, false)`, 60000);
                try {
                    if (window.__adobe_cep__ && typeof window.__adobe_cep__.invokeSync === "function") {
                        window.__adobe_cep__.invokeSync("loseFocus", "");
                        handlePanelFocusLost();
                    }
                } catch (e) {}
                const parsedAeTl = safeParseHostJson(rawAeTl);
                if (parsedAeTl && parsedAeTl.ok === false && parsedAeTl.message) {
                    showToast(parsedAeTl.message);
                } else if (parsedAeTl && parsedAeTl.ok) {
                    await triggerPostAddEditReveal(parsedAeTl.sig || "");
                }
                return;
            }

            // Unmodified audio links the original file directly. Pitched / reversed audio is pre-rendered to a WAV
            // so Premiere never needs to render speed/reverse itself (no red render bar).
            // Delay overlay 120ms so fast SFX/video adds pay 0ms paint wait and never flicker
            let fastAddOverlayTimer = setTimeout(() => {
                fastAddOverlayTimer = null;
                if (activity.placingAsset) setAddingOverlay(true, "Adding...");
            }, 120);
            try {
            const rawFootageMode = asset.type === "audio" ? "link_original" : (state.footageSaveMode || "link_original");
            const footageMode = rawFootageMode === "copy_to_project" ? "copy_to_project" : "link_original";
            if (asset.type === "audio") ensureWaveformCacheLoaded();
            const key = getWaveformCacheKey(asset);
            let targetFilePath = asset.path;
            const rawCachedDur = Number(panel.waveformCache.getEntry(key) && panel.waveformCache.getEntry(key).duration);
            let cachedDur = (isFinite(rawCachedDur) && rawCachedDur > 0) ? rawCachedDur : 0;
            if (cachedDur <= 0 && asset.type === "mogrt" && HOST_CTX.isPremiere) {
                cachedDur = getUserMogrtDurationSec(asset);
            }
            let hostSpeed = speed;
            let hostReverse = reverse;
            const hasAudioMarks = asset.type === "audio" && isCurrentSelectedAudio;
            const inR = (hasAudioMarks && state.audioInRatio !== null) ? state.audioInRatio : -1;
            const outR = (hasAudioMarks && state.audioOutRatio !== null) ? state.audioOutRatio : -1;
            let markerR = (hasAudioMarks && state.addFromMarker && state.audioMarkerRatio !== null) ? state.audioMarkerRatio : -1;
            if (markerR >= 0 && (inR >= 0 || outR >= 0)) {
                const effInR = inR >= 0 ? inR : 0;
                const effOutR = outR >= 0 ? outR : 1;
                if (markerR < effInR - 0.0001 || markerR > effOutR + 0.0001) {
                    markerR = -1;
                }
            }
            if (HOST_CTX.isAfterEffects && asset.type === "mogrt" && window.SCAepTools && typeof window.SCAepTools.extractAepFromMogrt === "function") {
                const aeUserDir = LOCAL_PREVIEWS_DIR
                    ? path.join(LOCAL_PREVIEWS_DIR, "AeExtracted")
                    : path.join(os.tmpdir(), "sc_ae_extracted");
                const uHash = cryptoNode
                    ? cryptoNode.createHash("md5").update(asset.path.toLowerCase()).digest("hex").slice(0, 14)
                    : String(asset.path.length);
                const extUser = window.SCAepTools.extractAepFromMogrt(asset.path, path.join(aeUserDir, "user_" + uHash));
                if (extUser && extUser.aepPath) {
                    const userMetaStr = JSON.stringify({ name: asset.name.replace(/\.mogrt$/i, ""), compName: extUser.compName || "" });
                    const rawAeMgt = await evalHostScript(`scPlaceAeTemplate("${escapeForExtendScript(extUser.aepPath)}", "${escapeForExtendScript(userMetaStr)}", true, false)`, 60000);
                    try {
                        if (window.__adobe_cep__ && typeof window.__adobe_cep__.invokeSync === "function") {
                            window.__adobe_cep__.invokeSync("loseFocus", "");
                            handlePanelFocusLost();
                        }
                    } catch (e) {}
                    try {
                        const pAeMgt = JSON.parse(rawAeMgt);
                        if (pAeMgt && pAeMgt.ok === false && pAeMgt.message) {
                            showToast(pAeMgt.message);
                        } else if (pAeMgt && pAeMgt.ok) {
                            await triggerPostAddEditReveal(pAeMgt.sig || "");
                        }
                    } catch (e) {}
                    return;
                }
            }
            if (asset.type === "audio" && isCurrentSelectedAudio && (state.audioPitch !== 0 || state.audioReverse)) {
                const rendered = await renderModifiedAudioToWavFile(asset, state.audioPitch || 0, Boolean(state.audioReverse));
                if (rendered) {
                    targetFilePath = rendered.path;
                    cachedDur = rendered.duration;
                    hostSpeed = 1.0;
                    hostReverse = false;
                }
            }

            const escapedPath = escapeForExtendScript(targetFilePath);
            const escapedPack = escapeForExtendScript(asset.rootName || "Studio Composer");

            const callStr = `scPlaceAsset("${escapedPath}", "${escapedPack}", "${mode}", ${cachedDur}, "${footageMode}", ${hostSpeed}, ${hostReverse}, ${volumeRatio}, ${inR}, ${outR}, ${markerR})`;
            const rawRes = await evalHostScript(callStr, 60000);

            try {
                if (window.__adobe_cep__ && typeof window.__adobe_cep__.invokeSync === "function") {
                    window.__adobe_cep__.invokeSync("loseFocus", "");
                    handlePanelFocusLost();
                }
            } catch (e) {}

            try {
                const parsed = JSON.parse(rawRes);
                if (parsed && parsed.ok === false && parsed.message) {
                    showToast(parsed.message);
                } else {
                    if (parsed && parsed.fps > 0) {
                        state.sequenceFps = Number(parsed.fps);
                        updateDockDurationDisplay();
                    }
                    if (asset.type === "mogrt" || (HOST_CTX.isAfterEffects && (asset.type === "aep" || asset.type === "prproj" || asset.type === "ffx"))) {
                        triggerPostAddEditReveal((parsed && parsed.sig) ? parsed.sig : "");
                    }
                }
            } catch (e) {}
            } finally {
                if (fastAddOverlayTimer) { clearTimeout(fastAddOverlayTimer); fastAddOverlayTimer = null; }
            }
        } catch (placeErr) {
            showToast((placeErr && placeErr.message) ? placeErr.message : "Failed to place asset.");
        } finally {
            setAddingOverlay(false);
            setTimeout(() => { activity.placingAsset = false; }, 120);
        }
    }

    return { placeAssetInHost };
};
