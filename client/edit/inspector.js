"use strict";
window.SCPanelFactories.inspector = function createInspector(panel) {
    const { HOST_CTX } = panel.environment;
    const { ICONS } = panel.icons;
    const { state } = panel.model;
    const { dom } = panel;
    const { createStyledCheckbox, showToast } = panel.ui;
    const {
        setEditPropertyValue, endEditUndoGroup, enqueueEditReset, resetEditPropertyValue,
        callEditPropertyAction
    } = panel.editQueue;

    // ================= EDIT TAB INSPECTOR (Timeline Clip Properties) =================
    const EYEDROPPER_SVG = `<svg width="16" height="16" viewBox="4 4 16 16" xmlns="http://www.w3.org/2000/svg"><path d="M18.2238 5.72785C17.2528 4.75301 15.6852 4.76176 14.7227 5.72785L12.4633 7.9958L11.9985 7.5293C11.7422 7.27199 11.3266 7.27199 11.0701 7.5293L9.94961 8.65425C9.6934 8.91156 9.69312 9.32884 9.94961 9.58615L10.4139 10.0524L6.3862 14.1497C6.05759 14.4797 5.87314 14.9265 5.87323 15.3922V16.3148L5.13495 17.4028C4.91675 17.7501 4.96734 18.2027 5.25636 18.4928L5.50546 18.7427C5.79448 19.0329 6.24538 19.0834 6.59127 18.8647L7.67544 18.1236H8.59473C8.82478 18.1236 9.05254 18.0781 9.26496 17.9898C9.47738 17.9014 9.67027 17.7721 9.83258 17.609L13.9152 13.5661L14.379 14.0321C14.6355 14.2894 15.0511 14.2894 15.3073 14.0321L16.4278 12.9071C16.6843 12.6498 16.684 12.2326 16.4278 11.9752L15.9644 11.5098L18.2238 9.24189C19.035 8.42784 19.4608 6.96956 18.2238 5.72785ZM9.21352 17.0427C9.04809 17.2087 8.82852 17.2453 8.59473 17.2453H7.42252L6.12452 18.1217L5.87542 17.8718L6.74877 16.5688V15.3922C6.74877 15.1576 6.83982 14.9371 7.00525 14.7709L11.033 10.6734L13.2962 12.9451L9.21352 17.0427Z"/></svg>`;

    const editExpandedNodes = new Map();

    function rgbArrayToHex(arr) {
        if (!Array.isArray(arr) || arr.length < 3) return "#ffffff";
        const toHex = (c) => {
            const v = Math.max(0, Math.min(255, Math.round(Number(c) * 255)));
            return v.toString(16).padStart(2, "0");
        };
        return "#" + toHex(arr[0]) + toHex(arr[1]) + toHex(arr[2]);
    }

    function formatEditNum(val, decimals) {
        const n = Number(val);
        if (!isFinite(n)) return "0";
        const d = typeof decimals === "number" ? decimals : 1;
        return Number(n.toFixed(d)).toString();
    }

    function formatEditTimecode(seconds, frameDuration, dropframe) {
        const sec = Math.max(0, Number(seconds) || 0);
        const fd = (typeof frameDuration === "number" && frameDuration > 0) ? frameDuration : (1 / (state.sequenceFps || 30));
        const fpsExact = 1 / fd;
        const fpsRound = Math.max(1, Math.round(fpsExact));
        let totalFrames = Math.max(0, Math.round(sec * fpsExact));
        const isDf = Boolean(dropframe) && (fpsRound === 30 || fpsRound === 60) && Math.abs(fpsExact - fpsRound) > 0.001;
        if (isDf) {
            const dropCount = fpsRound > 30 ? 4 : 2;
            const framesPer10Min = Math.round(600 * fpsExact);
            const framesPerMin = fpsRound * 60 - dropCount;
            const d10 = Math.floor(totalFrames / framesPer10Min);
            let rem = totalFrames % framesPer10Min;
            if (rem >= dropCount) {
                totalFrames += dropCount * (9 * d10 + Math.floor((rem - dropCount) / framesPerMin));
            } else {
                totalFrames += dropCount * 9 * d10;
            }
        }
        const frames = totalFrames % fpsRound;
        const totalSec = Math.floor(totalFrames / fpsRound);
        const ss = totalSec % 60;
        const mm = Math.floor(totalSec / 60) % 60;
        const hh = Math.floor(totalSec / 3600) % 24;
        const fPad = String(fpsRound - 1).length;
        const sep = isDf ? ";" : ":";
        return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}${sep}${String(frames).padStart(Math.max(2, fPad), "0")}`;
    }

    function parseEditTimecode(rawText, frameDuration, dropframe) {
        const s = String(rawText || "").trim();
        if (!s) return null;
        const fd = (typeof frameDuration === "number" && frameDuration > 0) ? frameDuration : (1 / (state.sequenceFps || 30));
        const fpsExact = 1 / fd;
        const fpsRound = Math.max(1, Math.round(fpsExact));
        const tcParts = s.split(/[:;]/);
        if (tcParts.length >= 2 && tcParts.length <= 4 && tcParts.every((p) => /^\d+$/.test(p))) {
            let hh = 0, mm = 0, ss = 0, ff = 0;
            if (tcParts.length === 4) {
                [hh, mm, ss, ff] = tcParts.map((x) => parseInt(x, 10));
            } else if (tcParts.length === 3) {
                [mm, ss, ff] = tcParts.map((x) => parseInt(x, 10));
            } else {
                [ss, ff] = tcParts.map((x) => parseInt(x, 10));
            }
            let totalFrames = ((hh * 3600) + (mm * 60) + ss) * fpsRound + ff;
            const isDf = (Boolean(dropframe) || s.includes(";")) && (fpsRound === 30 || fpsRound === 60) && Math.abs(fpsExact - fpsRound) > 0.001;
            if (isDf) {
                const dropCount = fpsRound > 30 ? 4 : 2;
                const totalMinutes = (hh * 60) + mm;
                totalFrames -= dropCount * (totalMinutes - Math.floor(totalMinutes / 10));
            }
            return Math.max(0, totalFrames) * fd;
        }
        const frameMatch = s.match(/^([+-]?\d+)\s*f$/i);
        if (frameMatch) {
            return parseInt(frameMatch[1], 10) * fd;
        }
        const secMatch = s.match(/^([+-]?(?:\d+\.?\d*|\.\d+))\s*s?$/i);
        if (!secMatch) return null;
        const secNum = Number(secMatch[1]);
        return isFinite(secNum) ? secNum : null;
    }

    function createScrubbableNumberSpan(initialVal, step, decimals, suffix, onChange, bounds = null) {
        const wrap = document.createElement("span");
        const minVal = (bounds && typeof bounds.min === "number" && isFinite(bounds.min)) ? bounds.min : -Infinity;
        const maxVal = (bounds && typeof bounds.max === "number" && isFinite(bounds.max)) ? bounds.max : Infinity;
        const snapStep = (bounds && typeof bounds.snap === "number" && bounds.snap > 0) ? bounds.snap : 0;
        const pxPerStep = (bounds && typeof bounds.pxPerStep === "number" && bounds.pxPerStep > 0) ? bounds.pxPerStep : 1;
        const inputClass = (bounds && bounds.inputClass) ? (" " + bounds.inputClass) : "";
        const formatFn = (bounds && typeof bounds.formatValue === "function")
            ? bounds.formatValue
            : ((v) => formatEditNum(v, decimals) + (suffix || ""));
        const parseFn = (bounds && typeof bounds.parseValue === "function")
            ? bounds.parseValue
            : ((txt) => {
                const p = parseFloat(String(txt || ""));
                return isFinite(p) ? p : null;
            });
        const clampVal = (v) => {
            let n = Number(v);
            if (!isFinite(n)) n = 0;
            if (snapStep > 0) n = Math.round(n / snapStep) * snapStep;
            if (n < minVal) n = minVal;
            if (n > maxVal) n = maxVal;
            return n;
        };

        let curVal = clampVal(initialVal);
        const span = document.createElement("span");
        span.className = "sc-value";
        const renderText = () => {
            span.textContent = formatFn(curVal);
        };
        renderText();

        let startX = 0;
        let lastX = 0;
        let unclampedVal = 0;
        let moved = false;

        span.addEventListener("mousedown", (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            startX = e.clientX;
            lastX = e.clientX;
            unclampedVal = curVal;
            moved = false;
            const undoId = "scrub_" + Date.now();

            const detachListeners = () => {
                window.removeEventListener("mousemove", onMove);
                window.removeEventListener("mouseup", onUp);
                window.removeEventListener("blur", onUp);
            };
            const onMove = (me) => {
                if (!wrap.isConnected) {
                    detachListeners();
                    return;
                }
                if (!moved && Math.abs(me.clientX - startX) > 2) {
                    moved = true;
                    lastX = startX;
                }
                if (!moved) return;
                const dxStep = me.clientX - lastX;
                lastX = me.clientX;
                const mult = me.shiftKey ? 10 : (me.altKey ? 0.2 : 1);
                unclampedVal += (dxStep / pxPerStep) * (step || 1) * mult;
                const next = clampVal(unclampedVal);
                if (next === curVal) return;
                curVal = next;
                renderText();
                onChange(curVal, undoId, false);
            };
            const onUp = () => {
                detachListeners();
                if (!wrap.isConnected) return;
                if (!moved) {
                    const inp = document.createElement("input");
                    inp.type = "text";
                    inp.className = "sc-value-input" + inputClass;
                    const initialText = (bounds && typeof bounds.formatValue === "function") ? formatFn(curVal) : formatEditNum(curVal, decimals);
                    inp.value = initialText;
                    wrap.replaceChild(inp, span);
                    inp.focus();
                    inp.select();
                    let committed = false;
                    const commit = () => {
                        if (committed) return;
                        committed = true;
                        const rawVal = inp.value.trim();
                        if (wrap.isConnected && rawVal !== initialText.trim()) {
                            const parsed = parseFn(rawVal);
                            if (parsed !== null && isFinite(parsed)) {
                                const next = clampVal(parsed);
                                if (next !== curVal) {
                                    curVal = next;
                                    renderText();
                                    onChange(curVal, "", true);
                                }
                            }
                        }
                        if (inp.parentNode === wrap) wrap.replaceChild(span, inp);
                    };
                    inp.addEventListener("keydown", (ke) => {
                        if (ke.key === "Enter") commit();
                        else if (ke.key === "Escape") {
                            committed = true;
                            if (inp.parentNode === wrap) wrap.replaceChild(span, inp);
                        }
                    });
                    inp.addEventListener("blur", commit);
                } else {
                    onChange(curVal, undoId, true);
                    endEditUndoGroup(undoId);
                }
            };
            window.addEventListener("mousemove", onMove);
            window.addEventListener("mouseup", onUp);
            window.addEventListener("blur", onUp);
        });

        wrap.appendChild(span);
        wrap.setValue = (v) => {
            curVal = clampVal(v);
            renderText();
        };
        return wrap;
    }

    function openColorPickerModal(initialRgb255, onColorSelected) {
        if (window.SCColorPicker && typeof window.SCColorPicker.open === "function") {
            return window.SCColorPicker.open(initialRgb255, onColorSelected);
        }
        return null;
    }

    function createColorPropertyControl(prop, nameSpan, depth) {
        const wrap = document.createElement("div");
        wrap.className = "color-property color-property_eye-dropper";

        let curArr = Array.isArray(prop.value) && prop.value.length >= 3
            ? [Number(prop.value[0]) || 0, Number(prop.value[1]) || 0, Number(prop.value[2]) || 0]
            : [1, 1, 1];

        const colorBtn = document.createElement("button");
        colorBtn.type = "button";
        colorBtn.className = "color-input";

        const updateSwatchAndLabel = (arr) => {
            curArr = [Number(arr[0]) || 0, Number(arr[1]) || 0, Number(arr[2]) || 0];
            const hex = rgbArrayToHex(curArr);
            colorBtn.style.setProperty("--color-input-value", hex);
            if (nameSpan && (!nameSpan.dataset.fixedLabel)) {
                nameSpan.textContent = hex.toLowerCase();
            }
        };
        if (nameSpan && nameSpan.textContent && !nameSpan.textContent.startsWith("#")) {
            nameSpan.dataset.fixedLabel = "1";
        }
        updateSwatchAndLabel(curArr);

        colorBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const initRgb255 = {
                r: Math.round(curArr[0] * 255),
                g: Math.round(curArr[1] * 255),
                b: Math.round(curArr[2] * 255)
            };
            openColorPickerModal(initRgb255, (selected) => {
                if (selected != null) {
                    const nextArr = [selected.r / 255, selected.g / 255, selected.b / 255];
                    const hintName = prop.name || "";
                    updateSwatchAndLabel(nextArr);
                    prop.value = nextArr;
                    setEditPropertyValue(prop.id, nextArr, false, "", hintName, false);
                }
            });
        });

        const eyeWrap = document.createElement("div");
        eyeWrap.className = "color-control-eye-dropper";

        const eyeBtn = document.createElement("button");
        eyeBtn.type = "button";
        eyeBtn.className = "sc-eyedropper";
        eyeBtn.innerHTML = EYEDROPPER_SVG;
        eyeBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            if (typeof window.EyeDropper === "function") {
                const ed = new window.EyeDropper();
                ed.open().then((res) => {
                    if (res && res.sRGBHex) {
                        const parsed = window.SCColorPicker && window.SCColorPicker.parseHexToRgb255(res.sRGBHex);
                        if (parsed) {
                            const nextArr = [parsed.r / 255, parsed.g / 255, parsed.b / 255];
                            const hintName = prop.name || "";
                            updateSwatchAndLabel(nextArr);
                            prop.value = nextArr;
                            setEditPropertyValue(prop.id, nextArr, false, "", hintName, false);
                        }
                    }
                }).catch(() => {});
            } else {
                colorBtn.click();
            }
        });
        eyeWrap.appendChild(eyeBtn);

        wrap.appendChild(colorBtn);
        wrap.appendChild(eyeWrap);
        return wrap;
    }

    function renderEditNode(node, depth) {
        if (!node || node.visible === false) return null;

        if (node.type === "section") {
            const secEl = document.createElement("div");
            secEl.className = "sc-section";
            const secKey = "sec_" + (node.id || "") + "_" + (node.name || "");
            const isExpanded = editExpandedNodes.has(secKey) ? editExpandedNodes.get(secKey) : (node.expanded !== false);

            const header = document.createElement("div");
            header.className = "sc-section__header";

            const expIcon = document.createElement("span");
            expIcon.className = "sc-expand";
            expIcon.innerHTML = isExpanded ? ICONS.chevronDown : ICONS.chevronRight;
            header.appendChild(expIcon);

            const nameSpan = document.createElement("span");
            nameSpan.className = "sc-section__name";
            nameSpan.textContent = node.name || "";
            header.appendChild(nameSpan);

            const children = Array.isArray(node.children) ? node.children : [];
            const presetProp = (node.property && (node.property.valueType === "PropertyTreePreset" || node.property.type === "PropertyTreePreset"))
                ? node.property
                : (children.find((c) => c.type === "property" && c.property && (c.property.valueType === "PropertyTreePreset" || c.property.type === "PropertyTreePreset")) || {}).property;

            if (presetProp) {
                const btnsWrap = document.createElement("div");
                btnsWrap.className = "sc-section__buttons";
                const presetBtn = document.createElement("button");
                presetBtn.type = "button";
                presetBtn.className = "sc-preset-btn";
                presetBtn.innerHTML = `<span>Presets</span><span class="sc-preset-btn__arrow">${ICONS.collapseDown}</span>`;
                presetBtn.addEventListener("click", async (e) => {
                    e.stopPropagation();
                    const r = presetBtn.getBoundingClientRect();
                    let presets = [];
                    try {
                        const rawRes = await callEditPropertyAction(presetProp.id, "getAvailablePresets", {});
                        const parsed = JSON.parse(rawRes);
                        if (parsed && parsed.ok && parsed.result) {
                            if (Array.isArray(parsed.result)) {
                                presets = parsed.result;
                            } else if (Array.isArray(parsed.result.presets)) {
                                presets = parsed.result.presets;
                            }
                        }
                    } catch (err) {}
                    const items = [];
                    if (presets.length > 0) {
                        for (const p of presets) {
                            const cleanPresetLabel = (window.SCStringSanitizer && window.SCStringSanitizer.sanitizeDisplayName)
                                ? window.SCStringSanitizer.sanitizeDisplayName(p.name || "Preset", false)
                                : (p.name || "Preset");
                            items.push({
                                label: cleanPresetLabel,
                                action: () => {
                                    callEditPropertyAction(presetProp.id, "apply", { id: p.id }).then(() => panel.editor.refreshEditInspector(false));
                                }
                            });
                        }
                        items.push({ divider: true });
                    }
                    const collectResettableIds = (n, out) => {
                        if (!n) return;
                        if (n.type === "property" && n.property && n.property.resetSupported && n.property.id !== undefined) {
                            out.push(n.property.id);
                        }
                        if (Array.isArray(n.children)) {
                            for (const c of n.children) collectResettableIds(c, out);
                        }
                    };
                    items.push({
                        label: "Reset All Properties",
                        action: async () => {
                            const ids = [];
                            collectResettableIds(node, ids);
                            await Promise.all(ids.map((id) => enqueueEditReset(id)));
                            panel.editor.refreshEditInspector(false);
                        }
                    });
                    panel.menus.openContextMenuAt(r.left, r.bottom + 2, items);
                });
                btnsWrap.appendChild(presetBtn);
                header.appendChild(btnsWrap);
            }

            const body = document.createElement("div");
            body.className = "sc-section__body";
            body.style.display = isExpanded ? "block" : "none";

            header.addEventListener("click", () => {
                const next = body.style.display === "none";
                editExpandedNodes.set(secKey, next);
                body.style.display = next ? "block" : "none";
                expIcon.innerHTML = next ? ICONS.chevronDown : ICONS.chevronRight;
            });

            for (const ch of children) {
                if (ch.property && ch.property === presetProp) continue;
                const childEl = renderEditNode(ch, 0);
                if (childEl) body.appendChild(childEl);
            }

            secEl.appendChild(header);
            secEl.appendChild(body);
            return secEl;
        }

        if (node.type === "group" || node.type === "color_group" || node.type === "text_properties_group") {
            const grpEl = document.createElement("div");
            grpEl.className = "sc-node sc-group";
            grpEl.style.setProperty("--depth", String(depth));
            const grpKey = "grp_" + (node.id || "") + "_" + (node.name || "");
            const isExpanded = editExpandedNodes.has(grpKey) ? editExpandedNodes.get(grpKey) : Boolean(node.expanded);

            const header = document.createElement("div");
            header.className = "sc-node__header";

            const labelWrap = document.createElement("div");
            labelWrap.className = "sc-node__label";

            const expIcon = document.createElement("span");
            expIcon.className = "sc-expand";
            expIcon.innerHTML = isExpanded ? ICONS.chevronDown : ICONS.chevronRight;
            labelWrap.appendChild(expIcon);

            const nameSpan = document.createElement("span");
            nameSpan.className = "sc-node__name";
            nameSpan.textContent = node.name || "";
            labelWrap.appendChild(nameSpan);
            header.appendChild(labelWrap);

            const ctrlWrap = document.createElement("div");
            ctrlWrap.className = "sc-node__control";

            const children = Array.isArray(node.children) ? node.children : [];
            let togglePropNode = null;
            const nodePropType = node.property ? (node.property.valueType || node.property.type) : "";
            const firstChildType = (children[0] && children[0].property) ? (children[0].property.valueType || children[0].property.type) : "";
            if (node.property && nodePropType === "Checkbox") {
                const grpProp = node.property;
                const chkWrap = createStyledCheckbox(grpProp.value, (checked) => {
                    grpProp.value = checked;
                    setEditPropertyValue(grpProp.id, checked, false, "", grpProp.name || "", false).then(() => panel.editor.refreshEditInspector(false));
                }, true);
                ctrlWrap.appendChild(chkWrap);
            } else if (node.hasEnabledCheckBox && children.length > 0 && children[0].type === "property" && firstChildType === "Checkbox") {
                togglePropNode = children[0];
                const chkWrap = createStyledCheckbox(togglePropNode.property.value, (checked) => {
                    setEditPropertyValue(togglePropNode.property.id, checked, false, "", togglePropNode.property.name || "", false).then(() => panel.editor.refreshEditInspector(false));
                }, true);
                ctrlWrap.appendChild(chkWrap);
            }
            header.appendChild(ctrlWrap);

            const body = document.createElement("div");
            body.className = "sc-group__body";
            body.style.display = isExpanded ? "block" : "none";

            header.addEventListener("click", () => {
                const next = body.style.display === "none";
                editExpandedNodes.set(grpKey, next);
                body.style.display = next ? "block" : "none";
                expIcon.innerHTML = next ? ICONS.chevronDown : ICONS.chevronRight;
            });

            for (const ch of children) {
                if (ch === togglePropNode) continue;
                const childEl = renderEditNode(ch, depth + 1);
                if (childEl) body.appendChild(childEl);
            }

            grpEl.appendChild(header);
            grpEl.appendChild(body);
            return grpEl;
        }

        if (node.type === "property" && node.property) {
            const prop = node.property;
            const pType = prop.valueType || prop.type || "";
            const pDef = prop.def || {};
            if (pType === "PropertyTreePreset") return null;

            const propEl = document.createElement("div");
            propEl.className = "sc-node sc-property";
            propEl.style.setProperty("--depth", String(depth));

            const header = document.createElement("div");
            header.className = "sc-node__header";

            const sliderMin = typeof pDef.sliderMin === "number" ? pDef.sliderMin : prop.minValue;
            const sliderMax = typeof pDef.sliderMax === "number" ? pDef.sliderMax : prop.maxValue;
            const hasExtra = (pType === "Slider" && typeof sliderMin === "number" && typeof sliderMax === "number") || pType === "Text";
            const propKey = "prop_" + prop.id;
            const isExpanded = editExpandedNodes.has(propKey) ? editExpandedNodes.get(propKey) : Boolean(node.expanded || pType === "Text");

            const labelWrap = document.createElement("div");
            labelWrap.className = "sc-node__label" + (hasExtra ? "" : " no-expand");

            let expIcon = null;
            if (hasExtra) {
                expIcon = document.createElement("span");
                expIcon.className = "sc-expand";
                expIcon.innerHTML = isExpanded ? ICONS.chevronDown : ICONS.chevronRight;
                labelWrap.appendChild(expIcon);
            }

            const nameSpan = document.createElement("span");
            nameSpan.className = "sc-node__name";
            if (pType === "Color" && (!node.name || /^Color\s*\d*$/i.test(node.name) || node.name.startsWith("#"))) {
                nameSpan.textContent = node.name && !node.name.startsWith("#") && depth > 0 ? node.name : rgbArrayToHex(prop.value);
            } else {
                nameSpan.textContent = node.name || "";
            }
            labelWrap.appendChild(nameSpan);
            header.appendChild(labelWrap);

            const ctrlWrap = document.createElement("div");
            ctrlWrap.className = "sc-node__control";

            let extraEl = null;

            if (pType === "Color") {
                ctrlWrap.appendChild(createColorPropertyControl(prop, nameSpan, depth));
            } else if (pType === "Time") {
                const frameDur = (typeof pDef.frameDuration === "number" && pDef.frameDuration > 0)
                    ? pDef.frameDuration
                    : (1 / (state.sequenceFps || 30));
                const dropframe = Boolean(pDef.dropframe);
                const minSec = Math.max(frameDur, typeof pDef.validMin === "number" ? pDef.validMin : 0);
                const maxSec = (typeof pDef.validMax === "number" && pDef.validMax > 0) ? pDef.validMax : Infinity;
                const timeSpan = createScrubbableNumberSpan(
                    Math.max(minSec, Number(prop.value) || minSec),
                    frameDur,
                    2,
                    "",
                    (newSec, undoId, isCommit) => {
                        prop.value = newSec;
                        setEditPropertyValue(prop.id, newSec, false, undoId, prop.name || "", !isCommit).then((res) => {
                            if (!isCommit || !res) return;
                            if (typeof res.actualValue === "number" && isFinite(res.actualValue) && res.actualValue > 0) {
                                prop.value = res.actualValue;
                                timeSpan.setValue(res.actualValue);
                            } else if (res.ok && res.actualValue == null) {
                                panel.editor.refreshEditInspector(false);
                            }
                        });
                    },
                    {
                        min: minSec,
                        max: maxSec,
                        snap: frameDur,
                        pxPerStep: 2,
                        inputClass: "sc-value-input_time",
                        formatValue: (sec) => formatEditTimecode(sec, frameDur, dropframe),
                        parseValue: (txt) => parseEditTimecode(txt, frameDur, dropframe)
                    }
                );
                ctrlWrap.appendChild(timeSpan);
                const hasAlignAction = Array.isArray(prop.actions) && prop.actions.includes("alignToPlayhead");
                if (hasAlignAction && !HOST_CTX.isAfterEffects) {
                    const alignBtn = document.createElement("button");
                    alignBtn.type = "button";
                    alignBtn.className = "sc-time-align-btn";
                    alignBtn.title = "Align duration to playhead";
                    alignBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M5 2H11V5.5L8 8.5L5 5.5V2Z" fill="currentColor"/><line x1="8" y1="8" x2="8" y2="14.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
                    alignBtn.addEventListener("click", (e) => {
                        e.stopPropagation();
                        callEditPropertyAction(prop.id, "alignToPlayhead", {}).then((raw) => {
                            const parsed = panel.environment.safeParseHostJson(raw);
                            if (parsed && parsed.result && parsed.result.aligned === false) {
                                showToast("Move playhead past clip start.");
                                return;
                            }
                            if (parsed && typeof parsed.actualValue === "number" && isFinite(parsed.actualValue) && parsed.actualValue > 0) {
                                prop.value = parsed.actualValue;
                                timeSpan.setValue(parsed.actualValue);
                            } else {
                                panel.editor.refreshEditInspector(false);
                            }
                        });
                    });
                    ctrlWrap.appendChild(alignBtn);
                }
            } else if (pType === "Slider") {
                const isPct = pDef.percent === true || prop.isPercent === true || /scale|opacity/i.test(node.name || "");
                const suffix = pDef.suffix || (isPct ? "%" : "");
                const decimals = typeof pDef.precision === "number" ? pDef.precision : 1;
                const validMin = typeof pDef.validMin === "number" ? pDef.validMin : undefined;
                const validMax = typeof pDef.validMax === "number" ? pDef.validMax : undefined;
                let rangeSlider = null;
                const numSpan = createScrubbableNumberSpan(prop.value, 1, decimals, suffix, (newVal, undoId, isCommit) => {
                    prop.value = newVal;
                    if (rangeSlider) rangeSlider.value = String(newVal);
                    setEditPropertyValue(prop.id, newVal, false, undoId, prop.name || "", !isCommit);
                }, { min: validMin, max: validMax });
                ctrlWrap.appendChild(numSpan);

                if (hasExtra) {
                    extraEl = document.createElement("div");
                    extraEl.className = "sc-node__extra";
                    extraEl.style.display = isExpanded ? "block" : "none";

                    rangeSlider = document.createElement("input");
                    rangeSlider.type = "range";
                    rangeSlider.className = "sc-slider native-zoom-slider";
                    rangeSlider.min = String(sliderMin);
                    rangeSlider.max = String(sliderMax);
                    rangeSlider.step = String((sliderMax - sliderMin) / 200 || 0.1);
                    rangeSlider.value = String(prop.value ?? 0);
                    let activeSliderUndoId = "";
                    let lastSliderCommittedVal = null;
                    const finishSliderCommit = () => {
                        if (!activeSliderUndoId) return;
                        const v = Number(rangeSlider.value);
                        prop.value = v;
                        numSpan.setValue(v);
                        const uid = activeSliderUndoId;
                        activeSliderUndoId = "";
                        lastSliderCommittedVal = v;
                        setEditPropertyValue(prop.id, v, false, uid, prop.name || "", false);
                        endEditUndoGroup(uid);
                    };
                    rangeSlider.addEventListener("input", () => {
                        if (!activeSliderUndoId) activeSliderUndoId = "slider_" + prop.id + "_" + Date.now();
                        lastSliderCommittedVal = null;
                        const v = Number(rangeSlider.value);
                        prop.value = v;
                        numSpan.setValue(v);
                        setEditPropertyValue(prop.id, v, false, activeSliderUndoId, prop.name || "", true);
                    });
                    rangeSlider.addEventListener("change", () => {
                        const v = Number(rangeSlider.value);
                        if (!activeSliderUndoId && lastSliderCommittedVal === v) {
                            lastSliderCommittedVal = null;
                            return;
                        }
                        lastSliderCommittedVal = null;
                        prop.value = v;
                        numSpan.setValue(v);
                        const uid = activeSliderUndoId;
                        activeSliderUndoId = "";
                        setEditPropertyValue(prop.id, v, false, uid, prop.name || "", false);
                        if (uid) endEditUndoGroup(uid);
                    });
                    rangeSlider.addEventListener("pointerup", finishSliderCommit);
                    rangeSlider.addEventListener("blur", finishSliderCommit);
                    extraEl.appendChild(rangeSlider);
                }
            } else if (pType === "Point") {
                // Preserve null on mixed multi-select axes so scrubbing X never overwrites Y with 0
                const pt = Array.isArray(prop.value) ? prop.value.slice() : [null, null];
                const xSpan = createScrubbableNumberSpan(pt[0] == null ? 0 : pt[0], 1, 1, "", (nx, undoId, isCommit) => {
                    pt[0] = nx;
                    setEditPropertyValue(prop.id, pt.slice(), false, undoId, prop.name || "", !isCommit);
                });
                const comma = document.createElement("span");
                comma.textContent = ",";
                comma.style.color = "var(--text-panel-secondary)";
                const ySpan = createScrubbableNumberSpan(pt[1] == null ? 0 : pt[1], 1, 1, "", (ny, undoId, isCommit) => {
                    pt[1] = ny;
                    setEditPropertyValue(prop.id, pt.slice(), false, undoId, prop.name || "", !isCommit);
                });
                ctrlWrap.appendChild(xSpan);
                ctrlWrap.appendChild(comma);
                ctrlWrap.appendChild(ySpan);
            } else if (pType === "Checkbox") {
                const chkWrap = createStyledCheckbox(prop.value, (checked) => {
                    prop.value = checked;
                    setEditPropertyValue(prop.id, checked, false, "", prop.name || "", false);
                }, false);
                ctrlWrap.appendChild(chkWrap);
            } else if (pType === "Angle") {
                const angSpan = createScrubbableNumberSpan(prop.value, 1, 1, "°", (na, undoId, isCommit) => {
                    prop.value = na;
                    setEditPropertyValue(prop.id, na, false, undoId, prop.name || "", !isCommit);
                });
                ctrlWrap.appendChild(angSpan);
            } else if (pType === "Dropdown") {
                const sel = document.createElement("select");
                sel.className = "sc-select";
                const items = Array.isArray(pDef.options) ? pDef.options : (Array.isArray(prop.items) ? prop.items : []);
                items.forEach((it, idx) => {
                    const opt = document.createElement("option");
                    opt.value = String(idx + 1);
                    opt.textContent = typeof it === "object" ? (it.text || it.name || String(idx + 1)) : String(it);
                    if (prop.value != null && Number(prop.value) === idx + 1) opt.selected = true;
                    sel.appendChild(opt);
                });
                sel.addEventListener("change", () => {
                    prop.value = Number(sel.value);
                    setEditPropertyValue(prop.id, Number(sel.value), false, "", prop.name || "", false);
                });
                ctrlWrap.appendChild(sel);
            } else if (pType === "Text") {
                extraEl = document.createElement("div");
                extraEl.className = "sc-node__extra";
                extraEl.style.display = isExpanded ? "block" : "none";
                const ta = document.createElement("textarea");
                ta.className = "sc-text";
                const curText = (prop.value && typeof prop.value === "object") ? (prop.value.text || "") : String(prop.value || "");
                ta.value = curText;
                ta.addEventListener("change", () => {
                    const nextVal = (prop.value && typeof prop.value === "object") ? Object.assign({}, prop.value, { text: ta.value }) : ta.value;
                    prop.value = nextVal;
                    setEditPropertyValue(prop.id, nextVal, false, "", prop.name || "", false);
                });
                extraEl.appendChild(ta);
            } else if (pType === "Comment") {
                const cmt = document.createElement("div");
                cmt.className = "sc-comment";
                cmt.textContent = String(prop.value || node.name || "");
                ctrlWrap.appendChild(cmt);
            } else if (typeof prop.value === "number") {
                const valSpan = createScrubbableNumberSpan(prop.value, 1, 2, "", (nv, undoId, isCommit) => {
                    prop.value = nv;
                    setEditPropertyValue(prop.id, nv, false, undoId, prop.name || "", !isCommit);
                }, { min: typeof pDef.validMin === "number" ? pDef.validMin : undefined, max: typeof pDef.validMax === "number" ? pDef.validMax : undefined });
                ctrlWrap.appendChild(valSpan);
            } else {
                const ro = document.createElement("span");
                ro.className = "sc-comment";
                ro.textContent = (prop.value && typeof prop.value === "object")
                    ? String(prop.value.name || prop.value.text || "")
                    : String(prop.value == null ? "" : prop.value);
                ctrlWrap.appendChild(ro);
            }

            header.appendChild(ctrlWrap);

            if (prop.resetSupported === true && pType !== "Comment") {
                const actionsWrap = document.createElement("div");
                actionsWrap.className = "sc-node__actions";
                const resetBtn = document.createElement("span");
                resetBtn.className = "sc-node__reset";
                resetBtn.textContent = "Reset";
                resetBtn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    resetEditPropertyValue(prop.id);
                });
                actionsWrap.appendChild(resetBtn);
                header.appendChild(actionsWrap);
            }

            if (hasExtra && extraEl) {
                labelWrap.addEventListener("click", () => {
                    const next = extraEl.style.display === "none";
                    editExpandedNodes.set(propKey, next);
                    extraEl.style.display = next ? "block" : "none";
                    if (expIcon) expIcon.innerHTML = next ? ICONS.chevronDown : ICONS.chevronRight;
                });
            }

            propEl.appendChild(header);
            if (extraEl) propEl.appendChild(extraEl);
            return propEl;
        }

        return null;
    }

    function nodeHasVisibleColorProperty(node) {
        if (!node || node.visible === false) return false;
        if (node.type === "property" && node.property) {
            const pType = node.property.valueType || node.property.type || "";
            return pType === "Color";
        }
        if (Array.isArray(node.children)) {
            for (const ch of node.children) {
                if (nodeHasVisibleColorProperty(ch)) return true;
            }
        }
        return false;
    }

    function isAutoColorsSectionNode(node) {
        if (!node || node.type !== "section" || String(node.name || "").trim() !== "Colors") return false;
        const kids = Array.isArray(node.children) ? node.children.filter((c) => c && c.visible !== false) : [];
        if (kids.length === 0) return true;
        return kids.every((c) => c.type === "property" && c.property && (c.property.valueType || c.property.type) === "Color");
    }

    function renderEditInspector(edState) {
        const inspectorEl = document.getElementById("editInspector");
        if (!inspectorEl) return;
        if (dom.editEmptyMessage) {
            dom.editEmptyMessage.textContent = HOST_CTX.isAfterEffects
                ? "No editable layer selected in the composition."
                : "No editable item selected in the timeline.";
        }

        if (edState && edState.hasError) {
            dom.viewEdit.classList.remove("has-editor");
            inspectorEl.classList.add("hidden");
            inspectorEl.innerHTML = "";
            if (dom.editEmptyMessage) {
                dom.editEmptyMessage.textContent = edState.errorMessage || "Too many clips selected.";
            }
            return;
        }

        if (!edState || !edState.numSelectedLayers || !edState.propertyTree) {
            dom.viewEdit.classList.remove("has-editor");
            inspectorEl.classList.add("hidden");
            inspectorEl.innerHTML = "";
            return;
        }

        dom.viewEdit.classList.add("has-editor");
        inspectorEl.classList.remove("hidden");
        inspectorEl.innerHTML = "";

        const clipHeader = document.createElement("div");
        clipHeader.className = "sc-editor__header";
        const prefix = document.createElement("span");
        prefix.className = "sc-editor__header-prefix";
        prefix.textContent = HOST_CTX.isAfterEffects ? "Layer:" : "Clip:";
        const layerLabel = document.createElement("span");
        layerLabel.className = "sc-editor__header-layer";
        layerLabel.textContent = edState.numSelectedLayers > 1
            ? `${edState.numSelectedLayers} ${HOST_CTX.isAfterEffects ? "layers" : "clips"} selected`
            : (edState.selectedLayerName || (HOST_CTX.isAfterEffects ? "Selected Layer" : "Selected Clip"));
        clipHeader.appendChild(prefix);
        clipHeader.appendChild(layerLabel);
        inspectorEl.appendChild(clipHeader);

        const contentEl = document.createElement("div");
        contentEl.className = "sc-editor__content";

        for (const child of visibleSections(edState)) {
            const el = renderEditNode(child, 0);
            if (el) contentEl.appendChild(el);
        }

        inspectorEl.appendChild(contentEl);
    }

    function visibleSections(edState) {
        const children = Array.isArray(edState.propertyTree.children) ? edState.propertyTree.children : [];
        const hideRedundantColors = Number(edState.numSelectedLayers) === 1 &&
            children.some(child => !isAutoColorsSectionNode(child) && nodeHasVisibleColorProperty(child));
        return hideRedundantColors ? children.filter(child => !isAutoColorsSectionNode(child)) : children;
    }

    return { renderEditInspector, visibleSections, formatEditTimecode, parseEditTimecode };
};
