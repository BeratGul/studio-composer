"use strict";
window.SCPanelFactories.playback = function createPlayback(panel) {
    const { ICONS } = panel.icons;
    const { state } = panel.model;
    const { dom } = panel;
    const { toFileUrl } = panel.ui;
    const { getWaveformCacheKey } = panel.waveformCache;
    const { cachedReverse, getReversedPreviewUrl } = panel.audioRender;

    let audioCtx = null;

    // Shared Audio Player
    const previewAudio = new Audio();
    previewAudio.preload = "none";
    let previewGainNode = null;          // Web Audio gain stage for sample-accurate click-free fades
    let previewGainNodeFailed = false;
    let previewGainTarget = null;
    let previewAudioLoadedUrl = "";      // URL last assigned to previewAudio.src (un-normalized)

    function syncPreviewVolumeVisuals() {
        const sliderLevel = Math.max(0, Math.min(1, Number(state.previewVolume) || 0));
        const waveformScale = state.dynamicWaveformVolume ? sliderLevel : 1;
        const isMuted = !!state.previewMuted;
        const isZero = sliderLevel <= 0;
        if (dom.dockWaveformSvgWrap) {
            dom.dockWaveformSvgWrap.style.setProperty("--waveform-volume-scale", String(waveformScale));
            dom.dockWaveformSvgWrap.classList.toggle("is-muted", isMuted);
        }
        if (dom.btnPlayerMute) {
            dom.btnPlayerMute.classList.toggle("is-volume-alert", isMuted);
            dom.btnPlayerMute.classList.toggle("is-volume-zero", !isMuted && isZero);
        }
        const volTier = isZero ? "0" : (sliderLevel <= 0.5 ? "1" : "2");
        const volIconEl = document.getElementById("iconPlayerVolume");
        if (volIconEl) {
            const mutedFlag = String(isMuted);
            if (volIconEl.dataset.muted !== mutedFlag) {
                volIconEl.innerHTML = isMuted ? ICONS.volumeMuted : ICONS.volume;
                volIconEl.dataset.muted = mutedFlag;
            }
            volIconEl.dataset.volumeTier = volTier;
        }
    }

    function getAudioContext() {
        if (!audioCtx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            audioCtx = new AudioCtx();
        }
        return audioCtx;
    }

    function releasePreviewSource() {
        previewAudio.removeAttribute("src");
        previewAudio.load();
        previewAudioLoadedUrl = "";
    }

    function ensurePreviewGainNode(initialGainOverride) {
        if (previewGainNode) return true;
        if (previewGainNodeFailed) return false;
        try {
            getAudioContext();
            const src = audioCtx.createMediaElementSource(previewAudio);
            previewGainNode = audioCtx.createGain();
            const fallbackInit = state.previewMuted ? 0 : Math.max(0, Math.min(1, state.previewVolume));
            const initGain = typeof initialGainOverride === "number"
                ? Math.max(0, Math.min(1, initialGainOverride))
                : fallbackInit;
            previewGainNode.gain.setValueAtTime(initGain, audioCtx.currentTime);
            previewGainTarget = initGain;
            src.connect(previewGainNode);
            previewGainNode.connect(audioCtx.destination);
            previewAudio.volume = 1;
            return true;
        } catch (e) {
            previewGainNode = null;
            previewGainNodeFailed = true;
            return false;
        }
    }

    // Smooth gain smoothing: sample-accurate exponential RC filter (setTargetAtTime) starts from exact live audio-thread sample without cliff-drop.
    let volumeFadeRafId = 0;
    function rampPreviewGain(target, timeConstantSec) {
        const clamped = Math.max(0, Math.min(1, Number(target) || 0));
        previewGainTarget = clamped;
        if (volumeFadeRafId) {
            cancelAnimationFrame(volumeFadeRafId);
            volumeFadeRafId = 0;
        }
        if (previewGainNode && audioCtx) {
            if (!previewAudio.paused && audioCtx.state === "suspended") {
                audioCtx.resume().catch(() => {});
            }
            const param = previewGainNode.gain;
            const now = audioCtx.currentTime;
            if (typeof param.cancelAndHoldAtTime === "function") {
                param.cancelAndHoldAtTime(now);
            } else {
                const cur = param.value;
                param.cancelScheduledValues(now);
                param.setValueAtTime(cur, now);
            }
            if (timeConstantSec > 0 && !previewAudio.paused) {
                param.setTargetAtTime(clamped, now, timeConstantSec);
            } else {
                param.setValueAtTime(clamped, now);
            }
            previewAudio.volume = 1;
            return;
        }
        if (timeConstantSec <= 0 || previewAudio.paused) {
            previewAudio.volume = clamped;
            return;
        }
        const from = previewAudio.volume;
        if (from === clamped) return;
        const durationMs = timeConstantSec * 3000;
        const t0 = performance.now();
        const step = (now) => {
            const k = Math.min(1, (now - t0) / durationMs);
            previewAudio.volume = from + (clamped - from) * k;
            if (k < 1) volumeFadeRafId = requestAnimationFrame(step);
            else {
                volumeFadeRafId = 0;
                previewAudio.volume = clamped;
            }
        };
        volumeFadeRafId = requestAnimationFrame(step);
    }

    // Preview volume runs 0..100% (100% = unity gain = same loudness as on the timeline).
    function applyPreviewVolume() {
        const v = state.previewMuted ? 0 : Math.max(0, Math.min(1, state.previewVolume));
        syncPreviewVolumeVisuals();
        if (previewGainNode && previewGainTarget === v) {
            if (!previewAudio.paused && audioCtx && audioCtx.state === "suspended") {
                audioCtx.resume().catch(() => {});
            }
            return;
        }
        rampPreviewGain(v, !previewAudio.paused ? 0.012 : 0);
    }

    // Anti-pop mute/unmute: sample-accurate 35ms RC time constant (~105ms perceptual fade) via GainNode.
    function fadePreviewVolume(timeConstantMs = 35) {
        const to = state.previewMuted ? 0 : Math.max(0, Math.min(1, state.previewVolume));
        if (!previewAudio.paused) ensurePreviewGainNode(previewAudio.volume);
        rampPreviewGain(to, !previewAudio.paused ? (timeConstantMs / 1000) : 0);
    }

    let activePlayingCard = null;
    let playheadRafId = null;

    // ================= SELECTION, DESELECTION & BOTTOM WAVEFORM PLAYER DOCK =================
    function getPitchRate() {
        return Math.pow(2, (state.audioPitch || 0) / 12);
    }

    function getAudioEffectiveDuration() {
        if (!state.selectedAsset || state.selectedAsset.type !== "audio") return 0;
        const key = getWaveformCacheKey(state.selectedAsset);
        const baseDur = (panel.waveformCache.getEntry(key) && panel.waveformCache.getEntry(key).duration)
            ? panel.waveformCache.getEntry(key).duration
            : (previewAudio.duration || 0);
        return baseDur / getPitchRate();
    }

    function getMinAudioInOutRatioGap() {
        const dur = getAudioEffectiveDuration();
        const fps = (state.sequenceFps && isFinite(state.sequenceFps) && state.sequenceFps > 0) ? state.sequenceFps : 30;
        if (dur > 0 && isFinite(dur)) {
            return Math.min(1, (1 / fps) / dur);
        }
        return 0.0001;
    }

    // ================= AUDIO PREVIEW & PLAYHEAD SYNC (WITH PITCH & REVERSE) =================
    function applyAudioPlaybackPitchSettings() {
        const rate = getPitchRate();
        if ("preservesPitch" in previewAudio) previewAudio.preservesPitch = false;
        if ("webkitPreservesPitch" in previewAudio) previewAudio.webkitPreservesPitch = false;
        previewAudio.playbackRate = rate;
        previewAudio.defaultPlaybackRate = rate;
    }

    function getAudioResumeStartRatio() {
        const minR = state.audioInRatio !== null ? state.audioInRatio : 0;
        const maxR = state.audioOutRatio !== null ? state.audioOutRatio : 1;
        const expectedUrl = state.selectedAsset
            ? (state.audioReverse ? cachedReverse(state.selectedAsset) : toFileUrl(state.selectedAsset.path))
            : "";
        const isSameLoadedMedia = Boolean(expectedUrl) && previewAudioLoadedUrl === expectedUrl;
        if (isSameLoadedMedia && previewAudio.ended) {
            return minR;
        }
        const effDur = getAudioEffectiveDuration()
            || ((isSameLoadedMedia && previewAudio.duration && isFinite(previewAudio.duration) && previewAudio.duration > 0) ? previewAudio.duration : 0);
        const endEps = effDur > 0 ? Math.max(0.002, Math.min(0.05, 0.025 / effDur)) : 0.002;
        const curR = state.audioPlayheadRatio || 0;
        if (curR >= maxR - endEps || curR < minR) {
            return minR;
        }
        return curR;
    }

    let audioPlayToken = 0;

    async function startAudioPreview(asset, card, startRatio) {
        if (!asset) return;
        const myToken = ++audioPlayToken;
        const targetUrl = state.audioReverse
            ? await getReversedPreviewUrl(asset)
            : toFileUrl(asset.path);
        if (myToken !== audioPlayToken || !targetUrl) return;

        if (activePlayingCard && activePlayingCard !== card) {
            activePlayingCard.classList.remove("playing");
        }
        activePlayingCard = card;
        if (card) card.classList.add("playing");

        // Compare against the URL we assigned ourselves: previewAudio.src returns a browser-normalized
        // (re-encoded) URL that never string-matches toFileUrl() for paths with spaces/unicode, which made
        // Play always reload the file and restart from 0 instead of resuming.
        if (previewAudioLoadedUrl !== targetUrl || previewAudio.getAttribute("src") !== targetUrl) {
            previewAudioLoadedUrl = targetUrl;
            previewAudio.preload = "auto";
            previewAudio.onloadedmetadata = () => {
                if (myToken !== audioPlayToken) return;
                applyAudioPlaybackPitchSettings();
                panel.marks.updateDockDurationDisplay();
                ensurePreviewGainNode();
                if (audioCtx && audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
                applyPreviewVolume();
                const dur = previewAudio.duration || 0;
                if (dur && isFinite(dur)) {
                    const targetR = startRatio != null
                        ? Math.max(0, Math.min(1, startRatio))
                        : (state.audioInRatio !== null ? state.audioInRatio : 0);
                    previewAudio.currentTime = targetR * dur;
                    panel.marks.setAudioPlayheadRatio(targetR, false);
                }
                previewAudio.play().catch(() => {});
                dom.iconPlayerPlayStop.innerHTML = ICONS.stop;
                startPlayheadAnimation();
            };
            previewAudio.src = targetUrl;
            ensurePreviewGainNode();
            applyPreviewVolume();
            previewAudio.load();
        } else {
            applyAudioPlaybackPitchSettings();
            panel.marks.updateDockDurationDisplay();
            ensurePreviewGainNode();
            if (audioCtx && audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
            applyPreviewVolume();
            const dur = previewAudio.duration || 0;
            if (dur && isFinite(dur)) {
                const targetR = startRatio == null
                    ? getAudioResumeStartRatio()
                    : Math.max(0, Math.min(1, startRatio));
                previewAudio.currentTime = targetR * dur;
                panel.marks.setAudioPlayheadRatio(targetR, false);
            }
            if (previewAudio.paused) {
                previewAudio.play().catch(() => {});
            }
            dom.iconPlayerPlayStop.innerHTML = ICONS.stop;
            startPlayheadAnimation();
        }
    }

    function stopAudioPreview() {
        audioPlayToken++;
        previewAudio.onloadedmetadata = null;
        previewAudio.pause();
        dom.iconPlayerPlayStop.innerHTML = ICONS.play;
        if (playheadRafId) {
            cancelAnimationFrame(playheadRafId);
            playheadRafId = null;
        }
        if (activePlayingCard) {
            activePlayingCard.classList.remove("playing");
            activePlayingCard = null;
        }
    }

    function startPlayheadAnimation() {
        if (playheadRafId) cancelAnimationFrame(playheadRafId);
        function step() {
            if (previewAudio.ended) {
                const endR = state.audioOutRatio !== null ? state.audioOutRatio : 1;
                panel.marks.setAudioPlayheadRatio(endR, false);
                dom.iconPlayerPlayStop.innerHTML = ICONS.play;
                playheadRafId = null;
                return;
            }
            if (previewAudio.paused) {
                dom.iconPlayerPlayStop.innerHTML = ICONS.play;
                playheadRafId = null;
                return;
            }
            if (state.stopPreviewOnBlur && !panel.focus.isPanelActive()) {
                panel.focus.stopAllPreviews();
                return;
            }
            const cur = previewAudio.currentTime || 0;
            const dur = previewAudio.duration || 1;
            let ratio = Math.max(0, Math.min(1, cur / dur));

            if (state.audioOutRatio !== null && ratio >= state.audioOutRatio) {
                ratio = state.audioOutRatio;
                try { previewAudio.currentTime = ratio * dur; } catch (e) {}
                panel.marks.setAudioPlayheadRatio(ratio, false);
                stopAudioPreview();
                return;
            }

            panel.marks.setAudioPlayheadRatio(ratio, false);
            playheadRafId = requestAnimationFrame(step);
        }
        playheadRafId = requestAnimationFrame(step);
    }

    previewAudio.addEventListener("ended", () => {
        if (playheadRafId) {
            cancelAnimationFrame(playheadRafId);
            playheadRafId = null;
        }
        const endR = state.audioOutRatio !== null ? state.audioOutRatio : 1;
        panel.marks.setAudioPlayheadRatio(endR, false);
        dom.iconPlayerPlayStop.innerHTML = ICONS.play;
        if (activePlayingCard) {
            activePlayingCard.classList.remove("playing");
            activePlayingCard = null;
        }
    });

    return {
        previewAudio, syncPreviewVolumeVisuals, applyPreviewVolume, fadePreviewVolume,
        getPitchRate, getAudioEffectiveDuration, getMinAudioInOutRatioGap,
        applyAudioPlaybackPitchSettings, getAudioResumeStartRatio, startAudioPreview,
        stopAudioPreview, rampPreviewGain,
        getAudioContext, releasePreviewSource,
        get audioCtx() { return audioCtx; },
        get previewAudioLoadedUrl() { return previewAudioLoadedUrl; }
    };
};
