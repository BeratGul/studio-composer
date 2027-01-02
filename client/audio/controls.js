"use strict";
window.SCPanelFactories.sliders = function createSliders(panel) {
    const { state } = panel.model;
    const { dom } = panel;
    const { syncCustomFormIcons } = panel.ui;
    const { saveConfig } = panel.config;
    const { preWarmModifiedAudioInRam } = panel.audioRender;
    const {
        previewAudio, syncPreviewVolumeVisuals, applyPreviewVolume, fadePreviewVolume,
        applyAudioPlaybackPitchSettings, getAudioResumeStartRatio, startAudioPreview,
        stopAudioPreview
    } = panel.playback;
    const { updateDockDurationDisplay, renderWaveformRangeAndMarker } = panel.marks;

    function bindAudioControls() {
        // Bottom Waveform Player Dock Controls
        dom.btnPlayerPlayStop.addEventListener("click", () => {
            if (!state.selectedAsset || state.selectedAsset.type !== "audio") return;
            if (!previewAudio.paused) {
                stopAudioPreview();
            } else {
                const card = dom.assetGrid.querySelector(".grid-view-item.grid-view-item_selected");
                startAudioPreview(state.selectedAsset, card, getAudioResumeStartRatio());
            }
        });

        dom.btnPlayerRestart.addEventListener("click", () => {
            if (!state.selectedAsset || state.selectedAsset.type !== "audio") return;
            const card = dom.assetGrid.querySelector(".grid-view-item.grid-view-item_selected");
            startAudioPreview(state.selectedAsset, card, state.audioInRatio !== null ? state.audioInRatio : 0);
        });

        dom.btnPlayerMute.addEventListener("click", () => {
            state.previewMuted = !state.previewMuted;
            syncPreviewVolumeVisuals();
            fadePreviewVolume();
            saveConfig("prefs");
        });

        let volumeTooltipHideTimer = null;
        let isDraggingVolumeSlider = false;
        let volumeDragPointerId = null;
        let volumeDragStartX0 = 0;
        let volumeDragTravel = 60;
        let volumeFineActive = false;
        let volumeFineAnchorX = 0;
        let volumeFineAnchorVal = 0;

        function computeLinearVolumePct(clientX) {
            const dx = Math.max(0, Math.min(volumeDragTravel, clientX - volumeDragStartX0));
            return Math.round((dx / Math.max(1, volumeDragTravel)) * 100);
        }

        function updateVolumeSliderTooltip(showNow, autoHideDelayMs) {
            if (!dom.volumeSliderTooltip || !dom.previewVolumeSlider) return;
            const pct = Math.max(0, Math.min(100, Math.round(Number(dom.previewVolumeSlider.value) || 0)));
            const sliderW = dom.previewVolumeSlider.offsetWidth || 73;
            const thumbW = 11;
            const centerX = (thumbW / 2) + (pct / 100) * Math.max(0, sliderW - thumbW);
            dom.volumeSliderTooltip.textContent = pct + "%";
            const tipW = dom.volumeSliderTooltip.offsetWidth || 34;
            dom.volumeSliderTooltip.style.left = Math.round(centerX - tipW / 2) + "px";

            if (volumeTooltipHideTimer) {
                clearTimeout(volumeTooltipHideTimer);
                volumeTooltipHideTimer = null;
            }
            if (showNow) {
                dom.volumeSliderTooltip.classList.add("visible");
                if (autoHideDelayMs > 0) {
                    volumeTooltipHideTimer = setTimeout(() => {
                        volumeTooltipHideTimer = null;
                        if (!isDraggingVolumeSlider && dom.volumeSliderTooltip) {
                            dom.volumeSliderTooltip.classList.remove("visible");
                        }
                    }, autoHideDelayMs);
                }
            }
        }

        function applyVolumePercent(pct, showTooltip, hideDelayMs, persist) {
            const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
            dom.previewVolumeSlider.value = String(clamped);
            state.previewVolume = clamped / 100;
            applyPreviewVolume();
            updateVolumeSliderTooltip(showTooltip, hideDelayMs);
            if (persist) saveConfig("prefs");
        }

        dom.previewVolumeSlider.addEventListener("pointerdown", (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            const rect = dom.previewVolumeSlider.getBoundingClientRect();
            volumeDragTravel = Math.max(1, Math.round(rect.width) - 13);
            volumeDragStartX0 = Math.round(rect.left + 6.5);
            isDraggingVolumeSlider = true;
            volumeDragPointerId = e.pointerId;
            dom.previewVolumeSlider.classList.add("is-dragging");
            try { dom.previewVolumeSlider.setPointerCapture(e.pointerId); } catch (err) {}
            if (e.shiftKey) {
                volumeFineActive = true;
                volumeFineAnchorX = e.clientX;
                volumeFineAnchorVal = Math.round(Number(dom.previewVolumeSlider.value) || 0);
                updateVolumeSliderTooltip(true, 0);
            } else {
                volumeFineActive = false;
                applyVolumePercent(computeLinearVolumePct(e.clientX), true, 0, false);
            }
        });

        dom.previewVolumeSlider.addEventListener("pointermove", (e) => {
            if (!isDraggingVolumeSlider) return;
            if (e.shiftKey) {
                if (!volumeFineActive) {
                    volumeFineActive = true;
                    volumeFineAnchorX = e.clientX;
                    volumeFineAnchorVal = Math.round(Number(dom.previewVolumeSlider.value) || 0);
                }
                const nextPct = Math.round(volumeFineAnchorVal + (e.clientX - volumeFineAnchorX) / 2);
                applyVolumePercent(nextPct, true, 0, false);
            } else {
                volumeFineActive = false;
                applyVolumePercent(computeLinearVolumePct(e.clientX), true, 0, false);
            }
        });

        const endVolumeSliderDrag = (e) => {
            if (!isDraggingVolumeSlider) return;
            isDraggingVolumeSlider = false;
            volumeFineActive = false;
            dom.previewVolumeSlider.classList.remove("is-dragging");
            try {
                const pid = (e && e.pointerId !== undefined) ? e.pointerId : volumeDragPointerId;
                if (pid !== null && pid !== undefined && dom.previewVolumeSlider.hasPointerCapture(pid)) {
                    dom.previewVolumeSlider.releasePointerCapture(pid);
                }
            } catch (err) {}
            volumeDragPointerId = null;
            saveConfig("prefs");
            updateVolumeSliderTooltip(true, 65);
        };

        dom.previewVolumeSlider.addEventListener("pointerup", endVolumeSliderDrag);
        dom.previewVolumeSlider.addEventListener("pointercancel", endVolumeSliderDrag);
        window.addEventListener("pointerup", endVolumeSliderDrag);
        window.addEventListener("pointercancel", endVolumeSliderDrag);

        dom.previewVolumeSlider.addEventListener("input", () => {
            applyVolumePercent(dom.previewVolumeSlider.value, true, isDraggingVolumeSlider ? 0 : 320, false);
        });

        dom.previewVolumeSlider.addEventListener("change", () => {
            applyVolumePercent(dom.previewVolumeSlider.value, true, isDraggingVolumeSlider ? 0 : 65, true);
        });

        // Double-clicking volume slider resets to default (100% = original loudness)
        dom.previewVolumeSlider.addEventListener("dblclick", () => {
            applyVolumePercent(100, true, 320, true);
        });

        // Module 5: Pitch Slider Range (-16 to +16) & Scrubbable Number Input
        const PITCH_MIN = -16;
        const PITCH_MAX = 16;

        function clampPitchValue(rawVal) {
            const num = Math.round(Number(rawVal) || 0);
            return Math.max(PITCH_MIN, Math.min(PITCH_MAX, num));
        }

        function setAudioPitchValue(newPitchVal, commitAndRestartPreview = false) {
            const clamped = clampPitchValue(newPitchVal);
            const changed = state.audioPitch !== clamped;
            state.audioPitch = clamped;
            if (dom.pitchSlider) {
                dom.pitchSlider.value = String(clamped);
            }
            if (dom.pitchValueLabel && !dom.pitchValueLabel.querySelector("input")) {
                dom.pitchValueLabel.textContent = String(clamped);
            }
            if (changed) {
                state.cachedModifiedAudioPath = null;
                applyAudioPlaybackPitchSettings();
                updateDockDurationDisplay();
            }
            if (commitAndRestartPreview) {
                preWarmModifiedAudioInRam();
                if (state.selectedAsset && state.selectedAsset.type === "audio") {
                    const card = dom.assetGrid.querySelector(".grid-view-item.grid-view-item_selected");
                    startAudioPreview(state.selectedAsset, card, state.audioInRatio !== null ? state.audioInRatio : 0);
                }
            }
        }

        let pitchTooltipHideTimer = null;
        let isDraggingPitchSlider = false;

        function updatePitchSliderTooltip(showNow, autoHideDelayMs) {
            if (!dom.pitchSliderTooltip || !dom.pitchSlider) return;
            const val = clampPitchValue(dom.pitchSlider.value);
            const ratio = (val - PITCH_MIN) / Math.max(1, PITCH_MAX - PITCH_MIN);
            const sliderW = dom.pitchSlider.offsetWidth || 100;
            const thumbW = 11;
            const centerX = (thumbW / 2) + ratio * Math.max(0, sliderW - thumbW);
            dom.pitchSliderTooltip.textContent = String(val);
            const tipW = dom.pitchSliderTooltip.offsetWidth || 24;
            dom.pitchSliderTooltip.style.left = Math.round(centerX - tipW / 2) + "px";

            if (pitchTooltipHideTimer) {
                clearTimeout(pitchTooltipHideTimer);
                pitchTooltipHideTimer = null;
            }
            if (showNow) {
                dom.pitchSliderTooltip.classList.add("visible");
                if (autoHideDelayMs > 0) {
                    pitchTooltipHideTimer = setTimeout(() => {
                        pitchTooltipHideTimer = null;
                        if (!isDraggingPitchSlider && dom.pitchSliderTooltip) {
                            dom.pitchSliderTooltip.classList.remove("visible");
                        }
                    }, autoHideDelayMs);
                }
            }
        }

        dom.pitchSlider.addEventListener("pointerdown", () => {
            isDraggingPitchSlider = true;
            updatePitchSliderTooltip(true, 0);
        });

        window.addEventListener("pointerup", () => {
            if (!isDraggingPitchSlider) return;
            isDraggingPitchSlider = false;
            updatePitchSliderTooltip(true, 65);
        });

        window.addEventListener("pointercancel", () => {
            if (!isDraggingPitchSlider) return;
            isDraggingPitchSlider = false;
            updatePitchSliderTooltip(true, 65);
        });

        dom.pitchSlider.addEventListener("input", () => {
            setAudioPitchValue(dom.pitchSlider.value, false);
            updatePitchSliderTooltip(true, isDraggingPitchSlider ? 0 : 320);
        });

        dom.pitchSlider.addEventListener("change", () => {
            setAudioPitchValue(dom.pitchSlider.value, true);
        });

        // Double-clicking pitch slider resets to default (0)
        dom.pitchSlider.addEventListener("dblclick", () => {
            if (state.audioPitch !== 0) {
                setAudioPitchValue(0, true);
            }
            updatePitchSliderTooltip(true, 320);
        });

        // Module 5: Premiere Pro / After Effects style horizontal number scrubber + double-click manual entry on #pitchValueLabel
        if (dom.pitchValueLabel) {
            let isScrubbingPitch = false;
            let scrubStartClientX = 0;
            let scrubStartPitch = 0;
            let scrubMoved = false;

            const onPitchScrubMove = (moveEvent) => {
                if (!isScrubbingPitch) return;
                const dx = moveEvent.clientX - scrubStartClientX;
                if (Math.abs(dx) >= 2) {
                    scrubMoved = true;
                }
                // 4px of horizontal pointer movement = 1 semitone step
                const deltaSteps = Math.round(dx / 4);
                const nextPitch = clampPitchValue(scrubStartPitch + deltaSteps);
                if (nextPitch !== state.audioPitch) {
                    setAudioPitchValue(nextPitch, false);
                }
            };

            const onPitchScrubUp = () => {
                if (!isScrubbingPitch) return;
                isScrubbingPitch = false;
                dom.pitchValueLabel.classList.remove("scrubbing");
                document.body.style.cursor = "";
                window.removeEventListener("mousemove", onPitchScrubMove, true);
                window.removeEventListener("mouseup", onPitchScrubUp, true);
                window.removeEventListener("blur", onPitchScrubUp);

                if (scrubMoved) {
                    setAudioPitchValue(state.audioPitch, true);
                }
            };

            dom.pitchValueLabel.addEventListener("mousedown", (e) => {
                if (e.button !== 0) return;
                if (dom.pitchValueLabel.querySelector("input")) return;
                e.preventDefault();
                isScrubbingPitch = true;
                scrubStartClientX = e.clientX;
                scrubStartPitch = state.audioPitch;
                scrubMoved = false;
                dom.pitchValueLabel.classList.add("scrubbing");
                document.body.style.cursor = "ew-resize";

                window.addEventListener("mousemove", onPitchScrubMove, true);
                window.addEventListener("mouseup", onPitchScrubUp, true);
                window.addEventListener("blur", onPitchScrubUp);
            });

            dom.pitchValueLabel.addEventListener("dblclick", (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (dom.pitchValueLabel.querySelector("input")) return;

                const previousPitch = state.audioPitch;
                const input = document.createElement("input");
                input.type = "text";
                input.className = "waveform-pitch-value__input";
                input.value = String(previousPitch);

                dom.pitchValueLabel.textContent = "";
                dom.pitchValueLabel.appendChild(input);
                input.focus();
                input.select();

                let finished = false;
                const finishInput = (commit) => {
                    if (finished) return;
                    finished = true;
                    const rawText = input.value.trim();
                    if (input.parentNode === dom.pitchValueLabel) {
                        dom.pitchValueLabel.removeChild(input);
                    }
                    if (commit && rawText !== "" && !isNaN(Number(rawText))) {
                        const clamped = clampPitchValue(Number(rawText));
                        dom.pitchValueLabel.textContent = String(clamped);
                        setAudioPitchValue(clamped, clamped !== previousPitch);
                    } else {
                        dom.pitchValueLabel.textContent = String(state.audioPitch);
                    }
                };

                input.addEventListener("keydown", (ke) => {
                    ke.stopPropagation();
                    if (ke.key === "Enter") {
                        ke.preventDefault();
                        finishInput(true);
                    } else if (ke.key === "Escape") {
                        ke.preventDefault();
                        finishInput(false);
                    }
                });

                input.addEventListener("blur", () => {
                    finishInput(true);
                });
            });
        }

        // Hover + Mouse Wheel Scrolling to Adjust Any Slider (Zoom, Volume, Pitch, & Edit Inspector Sliders)
        let lastSliderMouseX = -1;
        let lastSliderMouseY = -1;
        function updateSliderThumbHover(slider, clientX, clientY) {
            if (!slider) return;
            const rect = slider.getBoundingClientRect();
            const min = slider.min !== "" ? Number(slider.min) : 0;
            const max = slider.max !== "" ? Number(slider.max) : 100;
            const val = Number(slider.value);
            const ratio = max > min ? Math.max(0, Math.min(1, (val - min) / (max - min))) : 0;
            const thumbX = rect.left + 5.5 + ratio * Math.max(0, rect.width - 11);
            const thumbY = rect.top + rect.height / 2;
            const nearThumb = Math.abs(clientX - thumbX) <= 9 && Math.abs(clientY - thumbY) <= 9;
            slider.classList.toggle("thumb-hover", nearThumb);
        }

        document.addEventListener("mousemove", (e) => {
            lastSliderMouseX = e.clientX;
            lastSliderMouseY = e.clientY;
            const slider = e.target && e.target.closest ? e.target.closest('input[type="range"]') : null;
            document.querySelectorAll('input[type="range"].thumb-hover').forEach((el) => {
                if (el !== slider) el.classList.remove("thumb-hover");
            });
            if (slider) updateSliderThumbHover(slider, e.clientX, e.clientY);
        });

        let sliderWheelChangeTimer = null;
        document.addEventListener("wheel", (e) => {
            let slider = e.target && e.target.closest ? e.target.closest('input[type="range"]') : null;
            if (!slider && e.target && e.target.closest) {
                const wrap = e.target.closest(".tree-panel-bottom__slider");
                if (wrap) slider = wrap.querySelector('input[type="range"]');
            }
            if (!slider || slider.disabled) return;
            e.preventDefault();
            e.stopPropagation();

            const min = slider.min !== "" ? Number(slider.min) : 0;
            const max = slider.max !== "" ? Number(slider.max) : 100;
            let step;
            if (slider.id === "previewVolumeSlider") {
                step = 5;
            } else if (slider.step && slider.step !== "any") {
                step = Number(slider.step);
            } else {
                step = (max - min) / 20 || 1;
            }
            if (!step || !isFinite(step)) step = 1;

            // Scroll up (deltaY < 0) increases slider value; scroll down (deltaY > 0) decreases it
            const dir = e.deltaY < 0 ? 1 : (e.deltaY > 0 ? -1 : 0);
            if (dir === 0) return;

            const current = Number(slider.value);
            let nextVal;
            if (slider.id === "previewVolumeSlider") {
                if (e.shiftKey) {
                    nextVal = Math.max(min, Math.min(max, current + dir));
                } else if (dir > 0) {
                    nextVal = Math.min(max, Math.floor(current / 5) * 5 + 5);
                } else {
                    nextVal = Math.max(min, Math.ceil(current / 5) * 5 - 5);
                }
            } else {
                const rawNext = Math.max(min, Math.min(max, current + dir * step));
                const stepStr = String(step);
                const decimals = stepStr.includes(".") ? stepStr.split(".")[1].length : 0;
                nextVal = Number(rawNext.toFixed(decimals));
            }

            if (nextVal === current) return;
            slider.value = String(nextVal);
            slider.dispatchEvent(new Event("input", { bubbles: true }));
            updateSliderThumbHover(slider, e.clientX || lastSliderMouseX, e.clientY || lastSliderMouseY);

            if (sliderWheelChangeTimer) clearTimeout(sliderWheelChangeTimer);
            sliderWheelChangeTimer = setTimeout(() => {
                sliderWheelChangeTimer = null;
                slider.dispatchEvent(new Event("change", { bubbles: true }));
            }, 180);
        }, { passive: false });

        dom.chkReverseAudio.addEventListener("change", () => {
            state.audioReverse = dom.chkReverseAudio.checked;
            if (state.audioMarkerRatio !== null) {
                state.audioMarkerRatio = 1 - state.audioMarkerRatio;
            }
            const prevIn = state.audioInRatio;
            const prevOut = state.audioOutRatio;
            state.audioInRatio = prevOut !== null ? (1 - prevOut) : null;
            state.audioOutRatio = prevIn !== null ? (1 - prevIn) : null;
            syncCustomFormIcons();
            dom.dockWaveformSvgWrap.classList.toggle("reversed", state.audioReverse);
            renderWaveformRangeAndMarker();
            preWarmModifiedAudioInRam();
            if (state.selectedAsset && state.selectedAsset.type === "audio") {
                const card = dom.assetGrid.querySelector(".grid-view-item.grid-view-item_selected");
                startAudioPreview(state.selectedAsset, card, state.audioInRatio !== null ? state.audioInRatio : 0);
            }
        });
    }

    return { bindAudioControls };
};
