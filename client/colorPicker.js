/* Studio Composer - Native Premiere Pro Color Picker Modal */
(function () {
    "use strict";

    const FIELD_SIZE = 232;
    const STRIP_WIDTH = 16;
    const STRIP_HEIGHT = 232;
    const DIALOG_DESIGN_WIDTH = 480;
    const DIALOG_DESIGN_HEIGHT = 349;

    const HEX_COLOR_RE = /#([0-9a-f]{6}|[0-9a-f]{3})\b/i;

    const RADIO_UNCHECKED_SVG = `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4.9" fill="#0e0e0e" stroke="currentColor" stroke-width="2"/></svg>`;
    const RADIO_CHECKED_SVG = `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="5.9" fill="currentColor"/><circle cx="6" cy="6" r="1.95" fill="#0e0e0e"/></svg>`;

    const CHEVRON_LEFT_SVG = `<svg width="6" height="10" viewBox="0 0 6 10" fill="none" aria-hidden="true"><polyline points="1,1 5,5 1,9" stroke="#d8d8d8" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    const CHEVRON_RIGHT_SVG = `<svg width="6" height="10" viewBox="0 0 6 10" fill="none" aria-hidden="true"><polyline points="5,1 1,5 5,9" stroke="#d8d8d8" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

    function clamp(val, min, max) {
        if (!Number.isFinite(val)) return min;
        return val < min ? min : (val > max ? max : val);
    }

    function parseHexToRgb255(str) {
        const clean = String(str || "").trim();
        const m = clean.match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/i) || clean.match(HEX_COLOR_RE);
        if (!m) return undefined;
        const n = m[1].toLowerCase();
        if (n.length === 3) {
            return {
                r: 17 * parseInt(n[0], 16),
                g: 17 * parseInt(n[1], 16),
                b: 17 * parseInt(n[2], 16)
            };
        }
        if (n.length === 6) {
            return {
                r: parseInt(n.slice(0, 2), 16),
                g: parseInt(n.slice(2, 4), 16),
                b: parseInt(n.slice(4, 6), 16)
            };
        }
        return undefined;
    }

    function rgb255ToHexNoHash(rgb) {
        const r = clamp(Math.round(rgb.r), 0, 255).toString(16).padStart(2, "0");
        const g = clamp(Math.round(rgb.g), 0, 255).toString(16).padStart(2, "0");
        const b = clamp(Math.round(rgb.b), 0, 255).toString(16).padStart(2, "0");
        return (r + g + b).toUpperCase();
    }

    // HSB (h: 0..360, s: 0..100, v: 0..100) -> RGB (0..255 floats)
    function hsvToRgbInto(hDeg, sPct, vPct, out, idx) {
        const h = (((hDeg % 360) + 360) % 360) / 60;
        const s = clamp(sPct, 0, 100) / 100;
        const v = clamp(vPct, 0, 100) / 100;
        const i = Math.floor(h);
        const f = h - i;
        const p = v * (1 - s);
        const q = v * (1 - f * s);
        const t = v * (1 - (1 - f) * s);
        let r = 0, g = 0, b = 0;
        switch (i % 6) {
            case 0: r = v; g = t; b = p; break;
            case 1: r = q; g = v; b = p; break;
            case 2: r = p; g = v; b = t; break;
            case 3: r = p; g = q; b = v; break;
            case 4: r = t; g = p; b = v; break;
            case 5: r = v; g = p; b = q; break;
        }
        out[idx] = r * 255;
        out[idx + 1] = g * 255;
        out[idx + 2] = b * 255;
    }

    function hsvToRgb255(hDeg, sPct, vPct) {
        const tmp = [0, 0, 0];
        hsvToRgbInto(hDeg, sPct, vPct, tmp, 0);
        return {
            r: Math.round(tmp[0]),
            g: Math.round(tmp[1]),
            b: Math.round(tmp[2])
        };
    }

    function rgb255ToHsv(rgb) {
        const r = clamp(rgb.r, 0, 255) / 255;
        const g = clamp(rgb.g, 0, 255) / 255;
        const b = clamp(rgb.b, 0, 255) / 255;
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const d = max - min;
        let h = 0;
        if (d > 0) {
            if (max === r) h = ((g - b) / d) + (g < b ? 6 : 0);
            else if (max === g) h = ((b - r) / d) + 2;
            else h = ((r - g) / d) + 4;
            h *= 60;
        }
        return {
            h,
            s: max === 0 ? 0 : (d / max) * 100,
            v: max * 100
        };
    }

    // HSL (h: 0..360, s: 0..100, l: 0..100) -> RGB (0..255 floats)
    function hslToRgbInto(hDeg, sPct, lPct, out, idx) {
        const h = (((hDeg % 360) + 360) % 360) / 60;
        const s = clamp(sPct, 0, 100) / 100;
        const l = clamp(lPct, 0, 100) / 100;
        const c = (1 - Math.abs(2 * l - 1)) * s;
        const x = c * (1 - Math.abs((h % 2) - 1));
        const m = l - c / 2;
        let r = 0, g = 0, b = 0;
        switch (Math.floor(h) % 6) {
            case 0: r = c; g = x; b = 0; break;
            case 1: r = x; g = c; b = 0; break;
            case 2: r = 0; g = c; b = x; break;
            case 3: r = 0; g = x; b = c; break;
            case 4: r = x; g = 0; b = c; break;
            case 5: r = c; g = 0; b = x; break;
        }
        out[idx] = (r + m) * 255;
        out[idx + 1] = (g + m) * 255;
        out[idx + 2] = (b + m) * 255;
    }

    function hslToRgb255(hDeg, sPct, lPct) {
        const tmp = [0, 0, 0];
        hslToRgbInto(hDeg, sPct, lPct, tmp, 0);
        return {
            r: Math.round(tmp[0]),
            g: Math.round(tmp[1]),
            b: Math.round(tmp[2])
        };
    }

    function rgb255ToHsl(rgb) {
        const r = clamp(rgb.r, 0, 255) / 255;
        const g = clamp(rgb.g, 0, 255) / 255;
        const b = clamp(rgb.b, 0, 255) / 255;
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const l = (max + min) / 2;
        const d = max - min;
        let h = 0;
        let s = 0;
        if (d > 0) {
            s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
            if (max === r) h = ((g - b) / d) + (g < b ? 6 : 0);
            else if (max === g) h = ((b - r) / d) + 2;
            else h = ((r - g) / d) + 4;
            h *= 60;
        }
        return { h, s: s * 100, l: l * 100 };
    }

    // Studio-Swing Rec.601 YUV matching Premiere Pro Color Picker:
    // White (255,255,255) -> Y: 235, U: 0, V: 0; Black (0,0,0) -> Y: 16, U: 0, V: 0.
    function yuvToRgbInto(yVal, uVal, vVal, out, idx) {
        const y01 = (yVal - 16) / 219;
        const pb = uVal / 224;
        const pr = vVal / 224;
        const r = y01 + 1.402 * pr;
        const g = y01 - 0.7141362862010221 * pr - 0.3441362862010221 * pb;
        const b = y01 + 1.772 * pb;
        out[idx] = clamp(r * 255, 0, 255);
        out[idx + 1] = clamp(g * 255, 0, 255);
        out[idx + 2] = clamp(b * 255, 0, 255);
    }

    function yuvToRgb255(yVal, uVal, vVal) {
        const tmp = [0, 0, 0];
        yuvToRgbInto(yVal, uVal, vVal, tmp, 0);
        return {
            r: Math.round(tmp[0]),
            g: Math.round(tmp[1]),
            b: Math.round(tmp[2])
        };
    }

    function rgb255ToYuv(rgb) {
        const r = clamp(rgb.r, 0, 255) / 255;
        const g = clamp(rgb.g, 0, 255) / 255;
        const b = clamp(rgb.b, 0, 255) / 255;
        const y01 = 0.299 * r + 0.587 * g + 0.114 * b;
        const pb = (0.5 / 0.886) * (b - y01);
        const pr = (0.5 / 0.701) * (r - y01);
        return {
            y: clamp(16 + 219 * y01, 16, 235),
            u: clamp(224 * pb, -112, 112),
            v: clamp(224 * pr, -112, 112)
        };
    }

    // Declarative mode table describing strip (1D vertical) and field (2D canvas) for all 12 axes
    const MODE_SPECS = {
        "hsb-h": {
            getCoords: (s) => ({ stripT: s.hsv.h / 360, fieldX: s.hsv.s / 100, fieldY: s.hsv.v / 100 }),
            sampleStrip: (t, s, out, i) => hsvToRgbInto(t * 360, 100, 100, out, i),
            sampleField: (nx, ny, s, out, i) => hsvToRgbInto(s.hsv.h, nx * 100, ny * 100, out, i),
            applyStrip: (t, s, api) => api.setHsv({ ...s.hsv, h: t * 360 }),
            applyField: (nx, ny, s, api) => api.setHsv({ h: s.hsv.h, s: nx * 100, v: ny * 100 })
        },
        "hsb-s": {
            getCoords: (s) => ({ stripT: s.hsv.s / 100, fieldX: s.hsv.h / 360, fieldY: s.hsv.v / 100 }),
            sampleStrip: (t, s, out, i) => hsvToRgbInto(s.hsv.h, t * 100, s.hsv.v, out, i),
            sampleField: (nx, ny, s, out, i) => hsvToRgbInto(nx * 360, s.hsv.s, ny * 100, out, i),
            applyStrip: (t, s, api) => api.setHsv({ ...s.hsv, s: t * 100 }),
            applyField: (nx, ny, s, api) => api.setHsv({ h: nx * 360, s: s.hsv.s, v: ny * 100 })
        },
        "hsb-b": {
            getCoords: (s) => ({ stripT: s.hsv.v / 100, fieldX: s.hsv.h / 360, fieldY: s.hsv.s / 100 }),
            sampleStrip: (t, s, out, i) => hsvToRgbInto(s.hsv.h, s.hsv.s, t * 100, out, i),
            sampleField: (nx, ny, s, out, i) => hsvToRgbInto(nx * 360, ny * 100, s.hsv.v, out, i),
            applyStrip: (t, s, api) => api.setHsv({ ...s.hsv, v: t * 100 }),
            applyField: (nx, ny, s, api) => api.setHsv({ h: nx * 360, s: ny * 100, v: s.hsv.v })
        },
        "rgb-r": {
            getCoords: (s) => ({ stripT: s.rgb.r / 255, fieldX: s.rgb.b / 255, fieldY: s.rgb.g / 255 }),
            sampleStrip: (t, s, out, i) => { out[i] = t * 255; out[i + 1] = s.rgb.g; out[i + 2] = s.rgb.b; },
            sampleField: (nx, ny, s, out, i) => { out[i] = s.rgb.r; out[i + 1] = ny * 255; out[i + 2] = nx * 255; },
            applyStrip: (t, s, api) => api.setRgb({ r: Math.round(t * 255), g: s.rgb.g, b: s.rgb.b }),
            applyField: (nx, ny, s, api) => api.setRgb({ r: s.rgb.r, g: Math.round(ny * 255), b: Math.round(nx * 255) })
        },
        "rgb-g": {
            getCoords: (s) => ({ stripT: s.rgb.g / 255, fieldX: s.rgb.b / 255, fieldY: s.rgb.r / 255 }),
            sampleStrip: (t, s, out, i) => { out[i] = s.rgb.r; out[i + 1] = t * 255; out[i + 2] = s.rgb.b; },
            sampleField: (nx, ny, s, out, i) => { out[i] = ny * 255; out[i + 1] = s.rgb.g; out[i + 2] = nx * 255; },
            applyStrip: (t, s, api) => api.setRgb({ r: s.rgb.r, g: Math.round(t * 255), b: s.rgb.b }),
            applyField: (nx, ny, s, api) => api.setRgb({ r: Math.round(ny * 255), g: s.rgb.g, b: Math.round(nx * 255) })
        },
        "rgb-b": {
            getCoords: (s) => ({ stripT: s.rgb.b / 255, fieldX: s.rgb.r / 255, fieldY: s.rgb.g / 255 }),
            sampleStrip: (t, s, out, i) => { out[i] = s.rgb.r; out[i + 1] = s.rgb.g; out[i + 2] = t * 255; },
            sampleField: (nx, ny, s, out, i) => { out[i] = nx * 255; out[i + 1] = ny * 255; out[i + 2] = s.rgb.b; },
            applyStrip: (t, s, api) => api.setRgb({ r: s.rgb.r, g: s.rgb.g, b: Math.round(t * 255) }),
            applyField: (nx, ny, s, api) => api.setRgb({ r: Math.round(nx * 255), g: Math.round(ny * 255), b: s.rgb.b })
        },
        "hsl-h": {
            getCoords: (s) => ({ stripT: s.hsl.h / 360, fieldX: s.hsl.s / 100, fieldY: s.hsl.l / 100 }),
            sampleStrip: (t, s, out, i) => hslToRgbInto(t * 360, 100, 50, out, i),
            sampleField: (nx, ny, s, out, i) => hslToRgbInto(s.hsl.h, nx * 100, ny * 100, out, i),
            applyStrip: (t, s, api) => api.setHsl({ ...s.hsl, h: t * 360 }),
            applyField: (nx, ny, s, api) => api.setHsl({ h: s.hsl.h, s: nx * 100, l: ny * 100 })
        },
        "hsl-s": {
            getCoords: (s) => ({ stripT: s.hsl.s / 100, fieldX: s.hsl.h / 360, fieldY: s.hsl.l / 100 }),
            sampleStrip: (t, s, out, i) => hslToRgbInto(s.hsl.h, t * 100, s.hsl.l, out, i),
            sampleField: (nx, ny, s, out, i) => hslToRgbInto(nx * 360, s.hsl.s, ny * 100, out, i),
            applyStrip: (t, s, api) => api.setHsl({ ...s.hsl, s: t * 100 }),
            applyField: (nx, ny, s, api) => api.setHsl({ h: nx * 360, s: s.hsl.s, l: ny * 100 })
        },
        "hsl-l": {
            getCoords: (s) => ({ stripT: s.hsl.l / 100, fieldX: s.hsl.h / 360, fieldY: s.hsl.s / 100 }),
            sampleStrip: (t, s, out, i) => hslToRgbInto(s.hsl.h, s.hsl.s, t * 100, out, i),
            sampleField: (nx, ny, s, out, i) => hslToRgbInto(nx * 360, ny * 100, s.hsl.l, out, i),
            applyStrip: (t, s, api) => api.setHsl({ ...s.hsl, l: t * 100 }),
            applyField: (nx, ny, s, api) => api.setHsl({ h: nx * 360, s: ny * 100, l: s.hsl.l })
        },
        "yuv-y": {
            getCoords: (s) => ({ stripT: (s.yuv.y - 16) / 219, fieldX: (s.yuv.u + 112) / 224, fieldY: (s.yuv.v + 112) / 224 }),
            sampleStrip: (t, s, out, i) => yuvToRgbInto(16 + t * 219, s.yuv.u, s.yuv.v, out, i),
            sampleField: (nx, ny, s, out, i) => yuvToRgbInto(s.yuv.y, -112 + nx * 224, -112 + ny * 224, out, i),
            applyStrip: (t, s, api) => api.setYuv({ ...s.yuv, y: 16 + t * 219 }),
            applyField: (nx, ny, s, api) => api.setYuv({ y: s.yuv.y, u: -112 + nx * 224, v: -112 + ny * 224 })
        },
        "yuv-u": {
            getCoords: (s) => ({ stripT: (s.yuv.u + 112) / 224, fieldX: (s.yuv.v + 112) / 224, fieldY: (s.yuv.y - 16) / 219 }),
            sampleStrip: (t, s, out, i) => yuvToRgbInto(s.yuv.y, -112 + t * 224, s.yuv.v, out, i),
            sampleField: (nx, ny, s, out, i) => yuvToRgbInto(16 + ny * 219, s.yuv.u, -112 + nx * 224, out, i),
            applyStrip: (t, s, api) => api.setYuv({ ...s.yuv, u: -112 + t * 224 }),
            applyField: (nx, ny, s, api) => api.setYuv({ y: 16 + ny * 219, u: s.yuv.u, v: -112 + nx * 224 })
        },
        "yuv-v": {
            getCoords: (s) => ({ stripT: (s.yuv.v + 112) / 224, fieldX: (s.yuv.u + 112) / 224, fieldY: (s.yuv.y - 16) / 219 }),
            sampleStrip: (t, s, out, i) => yuvToRgbInto(s.yuv.y, s.yuv.u, -112 + t * 224, out, i),
            sampleField: (nx, ny, s, out, i) => yuvToRgbInto(16 + ny * 219, -112 + nx * 224, s.yuv.v, out, i),
            applyStrip: (t, s, api) => api.setYuv({ ...s.yuv, v: -112 + t * 224 }),
            applyField: (nx, ny, s, api) => api.setYuv({ y: 16 + ny * 219, u: -112 + nx * 224, v: s.yuv.v })
        }
    };

    // Scrubbable + click-to-type blue numeric hot-text matching Premiere Pro
    function createHotNumeric({ value, minValue, maxValue, unit = "", onChange }) {
        let curVal = Math.round(Number(value) || 0);
        let editing = false;
        let mouseDown = false;
        let movedEnough = false;
        let startPt = [0, 0];
        let prevPt = [0, 0];
        let accum = 0;
        let dragRawVal = curVal;
        let editStartVal = curVal;

        const root = document.createElement("div");
        root.className = "sc-cp-num";

        const input = document.createElement("input");
        input.type = "text";
        input.className = "sc-cp-num__input";

        const valDigitsEl = document.createElement("span");
        valDigitsEl.className = "sc-cp-num__digits";

        const valEl = document.createElement("span");
        valEl.className = "sc-cp-num__val";
        valEl.appendChild(valDigitsEl);

        if (unit) {
            const valUnitEl = document.createElement("span");
            valUnitEl.className = "sc-cp-num__unit";
            valUnitEl.textContent = ` ${unit}`;
            valEl.appendChild(valUnitEl);
        }

        const renderVal = (v) => {
            valDigitsEl.textContent = String(Math.round(v));
        };
        renderVal(curVal);

        const syncStateClasses = () => {
            root.classList.toggle("sc-cp-num_editing", editing);
            root.classList.toggle("sc-cp-num_dragging", movedEnough);
        };

        const parseTyped = (raw, fallback) => {
            const m = /(-?(?:[0-9]+(?:[.,][0-9]+)?|[.,][0-9]+))/.exec((raw || "").trim());
            const num = m ? parseFloat(m[1].replace(",", ".")) : fallback;
            return clamp(isNaN(num) ? 0 : Math.round(num), minValue, maxValue);
        };

        const commitEdit = () => {
            if (!editing) return;
            editing = false;
            syncStateClasses();
            const next = parseTyped(input.value, editStartVal);
            input.value = "";
            curVal = next;
            renderVal(curVal);
            onChange(curVal);
        };

        const cancelEdit = () => {
            if (!editing) return;
            editing = false;
            syncStateClasses();
            input.value = "";
            curVal = editStartVal;
            renderVal(curVal);
            onChange(curVal);
        };

        input.addEventListener("blur", () => {
            if (editing) commitEdit();
        });

        input.addEventListener("keydown", (e) => {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                e.stopPropagation();
                const step = (e.shiftKey ? 10 : 1) * (e.key === "ArrowUp" ? 1 : -1);
                const base = parseTyped(input.value, curVal);
                const next = clamp(base + step, minValue, maxValue);
                input.value = String(next);
                curVal = next;
                renderVal(curVal);
                onChange(curVal);
            } else if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                commitEdit();
            } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                cancelEdit();
            }
        });

        const onWinMove = (e) => {
            if (!mouseDown) return;
            if ((e.buttons & 1) === 0) {
                onWinUp();
                return;
            }
            const dx0 = e.clientX - startPt[0];
            const dy0 = e.clientY - startPt[1];
            if (!movedEnough && Math.hypot(dx0, dy0) >= 4) {
                movedEnough = true;
                syncStateClasses();
            }
            if (movedEnough) {
                const delta = (e.clientX - prevPt[0]) + (prevPt[1] - e.clientY);
                accum += delta * 0.6;
                if (Math.abs(accum) >= 1) {
                    const whole = accum > 0 ? Math.floor(accum) : Math.ceil(accum);
                    accum -= whole;
                    const step = whole * (e.shiftKey ? 10 : 1);
                    dragRawVal = clamp(dragRawVal + step, minValue, maxValue);
                    const next = Math.round(dragRawVal);
                    if (next !== curVal) {
                        curVal = next;
                        renderVal(curVal);
                        onChange(curVal);
                    }
                }
                prevPt = [e.clientX, e.clientY];
            }
        };

        const cleanupListeners = () => {
            window.removeEventListener("mousemove", onWinMove);
            window.removeEventListener("mouseup", onWinUp);
            window.removeEventListener("blur", onWinUp);
        };

        const onWinUp = () => {
            if (!mouseDown) return;
            cleanupListeners();
            const wasMoved = movedEnough;
            mouseDown = false;
            movedEnough = false;
            accum = 0;
            syncStateClasses();
            if (!wasMoved) {
                editing = true;
                editStartVal = curVal;
                input.value = String(Math.round(curVal));
                syncStateClasses();
                try {
                    input.focus();
                    input.select();
                } catch (err) {}
            }
        };

        valEl.addEventListener("mousedown", (e) => {
            if (e.button !== 0 || mouseDown) return;
            e.preventDefault();
            e.stopPropagation();
            mouseDown = true;
            movedEnough = false;
            startPt = [e.clientX, e.clientY];
            prevPt = [e.clientX, e.clientY];
            accum = 0;
            dragRawVal = curVal;
            window.addEventListener("mousemove", onWinMove);
            window.addEventListener("mouseup", onWinUp);
            window.addEventListener("blur", onWinUp);
        });

        root.appendChild(input);
        root.appendChild(valEl);

        return {
            el: root,
            setValue(v) {
                curVal = Math.round(Number(v) || 0);
                if (!mouseDown) dragRawVal = curVal;
                if (!editing) renderVal(curVal);
            },
            destroy: cleanupListeners
        };
    }

    let activeCleanup = null;

    function closeActive() {
        if (typeof activeCleanup === "function") {
            const fn = activeCleanup;
            activeCleanup = null;
            fn();
        }
    }

    function open(initialRgb255, onColorSelected) {
        closeActive();

        const startRgb = {
            r: clamp(Math.round(initialRgb255?.r ?? 255), 0, 255),
            g: clamp(Math.round(initialRgb255?.g ?? 255), 0, 255),
            b: clamp(Math.round(initialRgb255?.b ?? 255), 0, 255)
        };
        const origRgb = { ...startRgb };

        const pickerState = {
            mode: "hsb-h",
            rgb: { ...startRgb },
            hsv: rgb255ToHsv(startRgb),
            hsl: rgb255ToHsl(startRgb),
            yuv: rgb255ToYuv(startRgb)
        };

        let isDraggingField = false;
        let isDraggingStrip = false;
        let hexInputBlurred = true;
        let lastFieldRenderKey = "";
        let lastStripRenderKey = "";

        const colorApi = {
            setRgb(nextRgb) {
                const finalRgb = {
                    r: clamp(Math.round(nextRgb.r), 0, 255),
                    g: clamp(Math.round(nextRgb.g), 0, 255),
                    b: clamp(Math.round(nextRgb.b), 0, 255)
                };
                const prevHsvH = pickerState.hsv.h;
                const prevHslH = pickerState.hsl.h;
                pickerState.rgb = finalRgb;
                pickerState.hsv = rgb255ToHsv(finalRgb);
                pickerState.hsl = rgb255ToHsl(finalRgb);
                if (pickerState.hsv.s === 0 || pickerState.hsv.v === 0) pickerState.hsv.h = prevHsvH;
                if (pickerState.hsl.s === 0 || pickerState.hsl.l === 0 || pickerState.hsl.l === 100) pickerState.hsl.h = prevHslH;
                pickerState.yuv = rgb255ToYuv(finalRgb);
            },
            setHsv(nextHsv) {
                const h = clamp(nextHsv.h, 0, 360);
                const s = clamp(nextHsv.s, 0, 100);
                const v = clamp(nextHsv.v, 0, 100);
                const rawRgb = hsvToRgb255(h, s, v);
                pickerState.hsv = { h, s, v };
                pickerState.rgb = rawRgb;
                pickerState.hsl = rgb255ToHsl(rawRgb);
                if (pickerState.hsl.s === 0 || pickerState.hsl.l === 0 || pickerState.hsl.l === 100) pickerState.hsl.h = h;
                pickerState.yuv = rgb255ToYuv(rawRgb);
            },
            setHsl(nextHsl) {
                const h = clamp(nextHsl.h, 0, 360);
                const s = clamp(nextHsl.s, 0, 100);
                const l = clamp(nextHsl.l, 0, 100);
                const rawRgb = hslToRgb255(h, s, l);
                pickerState.hsl = { h, s, l };
                pickerState.rgb = rawRgb;
                pickerState.hsv = rgb255ToHsv(rawRgb);
                if (pickerState.hsv.s === 0 || pickerState.hsv.v === 0) pickerState.hsv.h = h;
                pickerState.yuv = rgb255ToYuv(rawRgb);
            },
            setYuv(nextYuv) {
                const y = clamp(nextYuv.y, 16, 235);
                const u = clamp(nextYuv.u, -112, 112);
                const v = clamp(nextYuv.v, -112, 112);
                const finalRgb = yuvToRgb255(y, u, v);
                const prevHsvH = pickerState.hsv.h;
                const prevHslH = pickerState.hsl.h;
                pickerState.yuv = { y, u, v };
                pickerState.rgb = finalRgb;
                pickerState.hsv = rgb255ToHsv(finalRgb);
                pickerState.hsl = rgb255ToHsl(finalRgb);
                if (pickerState.hsv.s === 0 || pickerState.hsv.v === 0) pickerState.hsv.h = prevHsvH;
                if (pickerState.hsl.s === 0 || pickerState.hsl.l === 0 || pickerState.hsl.l === 100) pickerState.hsl.h = prevHslH;
            }
        };

        // ================= DOM CONSTRUCTION (PREMIERE PRO EXACT LAYOUT) =================
        const modal = document.createElement("div");
        modal.className = "color-picker-modal";

        const dialog = document.createElement("div");
        dialog.className = "sc-cp-dialog";

        const bodyRow = document.createElement("div");
        bodyRow.className = "sc-cp-body";

        // ---- Left Column: 232x232 2D Field ----
        const leftCol = document.createElement("div");
        leftCol.className = "sc-cp-left-col";

        const fieldWrap = document.createElement("div");
        fieldWrap.className = "sc-cp-field";

        const fieldCanvas = document.createElement("canvas");
        fieldCanvas.width = FIELD_SIZE;
        fieldCanvas.height = FIELD_SIZE;
        fieldCanvas.className = "sc-cp-field__canvas";
        const fieldCtx = fieldCanvas.getContext("2d", { willReadFrequently: false });
        const fieldImgData = fieldCtx.createImageData(FIELD_SIZE, FIELD_SIZE);

        const fieldCursor = document.createElement("div");
        fieldCursor.className = "sc-cp-field__cursor";

        fieldWrap.appendChild(fieldCanvas);
        fieldWrap.appendChild(fieldCursor);

        leftCol.appendChild(fieldWrap);

        // ---- Middle: 16x232 1D Vertical Strip + Chevrons ----
        const stripCol = document.createElement("div");
        stripCol.className = "sc-cp-strip-col";

        const stripWrap = document.createElement("div");
        stripWrap.className = "sc-cp-strip";

        const stripCanvas = document.createElement("canvas");
        stripCanvas.width = STRIP_WIDTH;
        stripCanvas.height = STRIP_HEIGHT;
        stripCanvas.className = "sc-cp-strip__canvas";
        const stripCtx = stripCanvas.getContext("2d", { willReadFrequently: false });
        const stripImgData = stripCtx.createImageData(STRIP_WIDTH, STRIP_HEIGHT);

        const stripIndicator = document.createElement("div");
        stripIndicator.className = "sc-cp-strip__indicator";

        const chevLeft = document.createElement("span");
        chevLeft.className = "sc-cp-strip__chev sc-cp-strip__chev--left";
        chevLeft.innerHTML = CHEVRON_LEFT_SVG;

        const chevRight = document.createElement("span");
        chevRight.className = "sc-cp-strip__chev sc-cp-strip__chev--right";
        chevRight.innerHTML = CHEVRON_RIGHT_SVG;

        stripIndicator.appendChild(chevLeft);
        stripIndicator.appendChild(chevRight);

        stripWrap.appendChild(stripCanvas);
        stripWrap.appendChild(stripIndicator);
        stripCol.appendChild(stripWrap);

        // ---- Right Column: Dual Swatch + 2x6 Radio Controls + Hex + OK/Cancel ----
        const rightCol = document.createElement("div");
        rightCol.className = "sc-cp-right-col";

        const swatchBox = document.createElement("div");
        swatchBox.className = "sc-cp-swatch-box";
        const origHexStr = "#" + rgb255ToHexNoHash(origRgb);
        swatchBox.style.backgroundColor = origHexStr;

        const curSwatch = document.createElement("div");
        curSwatch.className = "sc-cp-swatch-box__cur";

        const origSwatch = document.createElement("div");
        origSwatch.className = "sc-cp-swatch-box__orig";
        origSwatch.style.backgroundColor = origHexStr;

        swatchBox.appendChild(curSwatch);
        swatchBox.appendChild(origSwatch);

        const radioColumns = document.createElement("div");
        radioColumns.className = "sc-cp-radio-cols";

        const radioButtons = new Map();
        const numericDestroyers = [];

        function buildAxisRow(def) {
            const row = document.createElement("div");
            row.className = "sc-cp-axis-row" + (def.groupGap ? " sc-cp-axis-row--gap" : "");

            const radioBtn = document.createElement("button");
            radioBtn.type = "button";
            radioBtn.className = "sc-cp-radio-btn";
            radioBtn.setAttribute("aria-label", def.mode);

            const radioIcon = document.createElement("span");
            radioIcon.className = "sc-cp-radio-btn__icon";
            radioIcon.innerHTML = def.mode === pickerState.mode ? RADIO_CHECKED_SVG : RADIO_UNCHECKED_SVG;

            const labelSpan = document.createElement("span");
            labelSpan.className = "sc-cp-axis-row__label";
            labelSpan.textContent = def.label;

            radioBtn.appendChild(radioIcon);
            radioBtn.appendChild(labelSpan);

            radioBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                try {
                    radioBtn.focus({ preventScroll: true });
                } catch (err) {
                    radioBtn.focus();
                }
                if (pickerState.mode !== def.mode) {
                    pickerState.mode = def.mode;
                    lastFieldRenderKey = "";
                    lastStripRenderKey = "";
                    syncUI(true);
                }
            });

            const numCtrl = createHotNumeric({
                value: def.getValue(),
                minValue: def.min,
                maxValue: def.max,
                unit: def.unit || "",
                onChange: (val) => {
                    def.onInput(val);
                    syncUI(true);
                }
            });
            numericDestroyers.push(numCtrl.destroy);

            radioButtons.set(def.mode, { icon: radioIcon, numCtrl, getValue: def.getValue });

            row.appendChild(radioBtn);
            row.appendChild(numCtrl.el);
            return row;
        }

        const leftAxisDefs = [
            { mode: "hsb-h", label: "H:", min: 0, max: 360, unit: "\u00B0", getValue: () => pickerState.hsv.h, onInput: (v) => colorApi.setHsv({ ...pickerState.hsv, h: v }) },
            { mode: "hsb-s", label: "S:", min: 0, max: 100, unit: "%", getValue: () => pickerState.hsv.s, onInput: (v) => colorApi.setHsv({ ...pickerState.hsv, s: v }) },
            { mode: "hsb-b", label: "B:", min: 0, max: 100, unit: "%", getValue: () => pickerState.hsv.v, onInput: (v) => colorApi.setHsv({ ...pickerState.hsv, v }) },
            { mode: "rgb-r", label: "R:", min: 0, max: 255, groupGap: true, getValue: () => pickerState.rgb.r, onInput: (v) => colorApi.setRgb({ ...pickerState.rgb, r: v }) },
            { mode: "rgb-g", label: "G:", min: 0, max: 255, getValue: () => pickerState.rgb.g, onInput: (v) => colorApi.setRgb({ ...pickerState.rgb, g: v }) },
            { mode: "rgb-b", label: "B:", min: 0, max: 255, getValue: () => pickerState.rgb.b, onInput: (v) => colorApi.setRgb({ ...pickerState.rgb, b: v }) }
        ];

        const rightAxisDefs = [
            { mode: "hsl-h", label: "H:", min: 0, max: 360, unit: "\u00B0", getValue: () => pickerState.hsl.h, onInput: (v) => colorApi.setHsl({ ...pickerState.hsl, h: v }) },
            { mode: "hsl-s", label: "S:", min: 0, max: 100, unit: "%", getValue: () => pickerState.hsl.s, onInput: (v) => colorApi.setHsl({ ...pickerState.hsl, s: v }) },
            { mode: "hsl-l", label: "L:", min: 0, max: 100, unit: "%", getValue: () => pickerState.hsl.l, onInput: (v) => colorApi.setHsl({ ...pickerState.hsl, l: v }) },
            { mode: "yuv-y", label: "Y:", min: 16, max: 235, groupGap: true, getValue: () => pickerState.yuv.y, onInput: (v) => colorApi.setYuv({ ...pickerState.yuv, y: v }) },
            { mode: "yuv-u", label: "U:", min: -112, max: 112, getValue: () => pickerState.yuv.u, onInput: (v) => colorApi.setYuv({ ...pickerState.yuv, u: v }) },
            { mode: "yuv-v", label: "V:", min: -112, max: 112, getValue: () => pickerState.yuv.v, onInput: (v) => colorApi.setYuv({ ...pickerState.yuv, v: v }) }
        ];

        const col1 = document.createElement("div");
        col1.className = "sc-cp-radio-col";
        for (const def of leftAxisDefs) col1.appendChild(buildAxisRow(def));

        const col2 = document.createElement("div");
        col2.className = "sc-cp-radio-col";
        for (const def of rightAxisDefs) col2.appendChild(buildAxisRow(def));

        radioColumns.appendChild(col1);
        radioColumns.appendChild(col2);

        // Hex input
        const hexRow = document.createElement("div");
        hexRow.className = "sc-cp-hex-row";

        const hashSpan = document.createElement("span");
        hashSpan.className = "sc-cp-hex-row__hash";
        hashSpan.textContent = "#";

        const hexInput = document.createElement("input");
        hexInput.type = "text";
        hexInput.className = "sc-cp-hex-row__input";
        hexInput.spellcheck = false;
        hexInput.maxLength = 7;

        hexRow.appendChild(hashSpan);
        hexRow.appendChild(hexInput);

        // OK / Cancel buttons (Spectrum Accent Blue pill + Secondary outline pill)
        const actionsRow = document.createElement("div");
        actionsRow.className = "sc-cp-actions";

        const okBtn = document.createElement("button");
        okBtn.type = "button";
        okBtn.className = "sc-cp-btn sc-cp-btn--ok";
        okBtn.textContent = "OK";

        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "sc-cp-btn sc-cp-btn--cancel";
        cancelBtn.textContent = "Cancel";

        actionsRow.appendChild(okBtn);
        actionsRow.appendChild(cancelBtn);

        rightCol.appendChild(swatchBox);
        rightCol.appendChild(radioColumns);
        rightCol.appendChild(hexRow);
        rightCol.appendChild(actionsRow);

        bodyRow.appendChild(leftCol);
        bodyRow.appendChild(stripCol);
        bodyRow.appendChild(rightCol);
        dialog.appendChild(bodyRow);
        modal.appendChild(dialog);

        // ================= CANVAS RENDERING (ZERO PER-PIXEL ALLOCATIONS) =================
        function renderFieldCanvas() {
            const spec = MODE_SPECS[pickerState.mode];
            const key = getFieldRenderKey();
            if (key === lastFieldRenderKey) return;
            lastFieldRenderKey = key;

            const data = fieldImgData.data;
            const tmp = [0, 0, 0];
            const denom = FIELD_SIZE - 1;
            let offset = 0;

            for (let y = 0; y < FIELD_SIZE; y++) {
                const ny = y / denom;
                for (let x = 0; x < FIELD_SIZE; x++) {
                    const nx = x / denom;
                    spec.sampleField(nx, ny, pickerState, tmp, 0);
                    data[offset] = tmp[0];
                    data[offset + 1] = tmp[1];
                    data[offset + 2] = tmp[2];
                    data[offset + 3] = 255;
                    offset += 4;
                }
            }
            fieldCtx.putImageData(fieldImgData, 0, 0);
        }

        function renderStripCanvas() {
            const spec = MODE_SPECS[pickerState.mode];
            const key = getStripRenderKey();
            if (key === lastStripRenderKey) return;
            lastStripRenderKey = key;

            const data = stripImgData.data;
            const tmp = [0, 0, 0];
            const denom = STRIP_HEIGHT - 1;

            for (let y = 0; y < STRIP_HEIGHT; y++) {
                const t = y / denom;
                spec.sampleStrip(t, pickerState, tmp, 0);
                const r = Math.round(tmp[0]);
                const g = Math.round(tmp[1]);
                const b = Math.round(tmp[2]);
                let rowOff = y * STRIP_WIDTH * 4;
                for (let x = 0; x < STRIP_WIDTH; x++) {
                    data[rowOff] = r;
                    data[rowOff + 1] = g;
                    data[rowOff + 2] = b;
                    data[rowOff + 3] = 255;
                    rowOff += 4;
                }
            }
            stripCtx.putImageData(stripImgData, 0, 0);
        }

        function getFieldRenderKey() {
            switch (pickerState.mode) {
                case "hsb-h": return `hsb-h|${pickerState.hsv.h.toFixed(2)}`;
                case "hsb-s": return `hsb-s|${pickerState.hsv.s.toFixed(2)}`;
                case "hsb-b": return `hsb-b|${pickerState.hsv.v.toFixed(2)}`;
                case "rgb-r": return `rgb-r|${pickerState.rgb.r}`;
                case "rgb-g": return `rgb-g|${pickerState.rgb.g}`;
                case "rgb-b": return `rgb-b|${pickerState.rgb.b}`;
                case "hsl-h": return `hsl-h|${pickerState.hsl.h.toFixed(2)}`;
                case "hsl-s": return `hsl-s|${pickerState.hsl.s.toFixed(2)}`;
                case "hsl-l": return `hsl-l|${pickerState.hsl.l.toFixed(2)}`;
                case "yuv-y": return `yuv-y|${pickerState.yuv.y.toFixed(2)}`;
                case "yuv-u": return `yuv-u|${pickerState.yuv.u.toFixed(2)}`;
                case "yuv-v": return `yuv-v|${pickerState.yuv.v.toFixed(2)}`;
                default: return pickerState.mode;
            }
        }

        function getStripRenderKey() {
            switch (pickerState.mode) {
                case "hsb-h": return "hsb-h";
                case "hsl-h": return "hsl-h";
                case "hsb-s": return `hsb-s|${pickerState.hsv.h.toFixed(2)}|${pickerState.hsv.v.toFixed(2)}`;
                case "hsb-b": return `hsb-b|${pickerState.hsv.h.toFixed(2)}|${pickerState.hsv.s.toFixed(2)}`;
                case "rgb-r": return `rgb-r|${pickerState.rgb.g}|${pickerState.rgb.b}`;
                case "rgb-g": return `rgb-g|${pickerState.rgb.r}|${pickerState.rgb.b}`;
                case "rgb-b": return `rgb-b|${pickerState.rgb.r}|${pickerState.rgb.g}`;
                case "hsl-s": return `hsl-s|${pickerState.hsl.h.toFixed(2)}|${pickerState.hsl.l.toFixed(2)}`;
                case "hsl-l": return `hsl-l|${pickerState.hsl.h.toFixed(2)}|${pickerState.hsl.s.toFixed(2)}`;
                case "yuv-y": return `yuv-y|${pickerState.yuv.u.toFixed(2)}|${pickerState.yuv.v.toFixed(2)}`;
                case "yuv-u": return `yuv-u|${pickerState.yuv.y.toFixed(2)}|${pickerState.yuv.v.toFixed(2)}`;
                case "yuv-v": return `yuv-v|${pickerState.yuv.y.toFixed(2)}|${pickerState.yuv.u.toFixed(2)}`;
                default: return pickerState.mode;
            }
        }

        let lastRenderedMode = null;
        function syncUI(updateHexInput) {
            renderFieldCanvas();
            renderStripCanvas();

            const spec = MODE_SPECS[pickerState.mode];
            const coords = spec.getCoords(pickerState);

            const cx = clamp(coords.fieldX, 0, 1) * (FIELD_SIZE - 1);
            const cy = clamp(coords.fieldY, 0, 1) * (FIELD_SIZE - 1);
            fieldCursor.style.left = `${cx}px`;
            fieldCursor.style.top = `${cy}px`;

            // Adaptive black/white cursor stroke matching Premiere Pro
            const lum = 0.299 * pickerState.rgb.r + 0.587 * pickerState.rgb.g + 0.114 * pickerState.rgb.b;
            fieldCursor.style.borderColor = lum > 135 ? "#000000" : "#ffffff";

            const sy = clamp(coords.stripT, 0, 1) * (STRIP_HEIGHT - 1);
            stripIndicator.style.top = `${sy}px`;

            const curHexNoHash = rgb255ToHexNoHash(pickerState.rgb);
            const curHex = "#" + curHexNoHash;
            curSwatch.style.backgroundColor = curHex;

            if (updateHexInput) {
                hexInput.value = curHexNoHash;
            }

            if (pickerState.mode !== lastRenderedMode) {
                lastRenderedMode = pickerState.mode;
                for (const [mode, entry] of radioButtons.entries()) {
                    entry.icon.innerHTML = mode === pickerState.mode ? RADIO_CHECKED_SVG : RADIO_UNCHECKED_SVG;
                }
            }
            for (const [, entry] of radioButtons.entries()) {
                entry.numCtrl.setValue(entry.getValue());
            }
        }

        function applyResponsiveScale() {
            const vw = modal.clientWidth || document.documentElement.clientWidth || window.innerWidth;
            const vh = modal.clientHeight || document.documentElement.clientHeight || window.innerHeight;
            const dw = dialog.offsetWidth || DIALOG_DESIGN_WIDTH;
            const dh = dialog.offsetHeight || DIALOG_DESIGN_HEIGHT;
            const availW = Math.max(240, vw - 16);
            const availH = Math.max(200, vh - 16);
            const scale = Math.min(1, availW / dw, availH / dh);
            const activeScale = scale < 0.999 ? scale : 1;
            const left = Math.max(0, Math.round((vw - dw * activeScale) / 2));
            const top = Math.max(0, Math.round((vh - dh * activeScale) / 2));
            dialog.style.left = `${left}px`;
            dialog.style.top = `${top}px`;
            dialog.style.transform = activeScale < 1 ? `scale(${activeScale.toFixed(4)})` : "";
        }

        // ================= POINTER & KEYBOARD INTERACTION =================
        const updateFromFieldPointer = (e) => {
            const rect = fieldCanvas.getBoundingClientRect();
            const nx = rect.width > 0 ? clamp((e.clientX - rect.left) / rect.width, 0, 1) : 0;
            const ny = rect.height > 0 ? clamp((e.clientY - rect.top) / rect.height, 0, 1) : 0;
            MODE_SPECS[pickerState.mode].applyField(nx, ny, pickerState, colorApi);
            syncUI(true);
        };

        const updateFromStripPointer = (e) => {
            const rect = stripCanvas.getBoundingClientRect();
            const t = rect.height > 0 ? clamp((e.clientY - rect.top) / rect.height, 0, 1) : 0;
            MODE_SPECS[pickerState.mode].applyStrip(t, pickerState, colorApi);
            syncUI(true);
        };

        const onWindowMouseUp = () => {
            isDraggingField = false;
            isDraggingStrip = false;
            window.removeEventListener("mousemove", onWindowMouseMove);
            window.removeEventListener("mouseup", onWindowMouseUp);
            window.removeEventListener("blur", onWindowMouseUp);
        };

        const onWindowMouseMove = (e) => {
            if ((e.buttons & 1) === 0) {
                onWindowMouseUp();
                return;
            }
            if (isDraggingField) updateFromFieldPointer(e);
            else if (isDraggingStrip) updateFromStripPointer(e);
        };

        const onDocumentKeyDown = (e) => {
            const targetEl = e.target instanceof Element ? e.target : null;
            const activeEl = document.activeElement instanceof Element ? document.activeElement : null;
            if ((targetEl && targetEl.classList.contains("sc-cp-num__input")) ||
                (activeEl && activeEl.classList.contains("sc-cp-num__input"))) {
                return;
            }
            if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                closeWithResult(undefined);
            } else if (e.key === "Enter") {
                if (targetEl && targetEl.closest(".sc-cp-btn")) {
                    return;
                }
                e.preventDefault();
                e.stopPropagation();
                if (document.activeElement === hexInput) {
                    const parsed = parseHexToRgb255(hexInput.value);
                    if (parsed) colorApi.setRgb(parsed);
                }
                closeWithResult({ ...pickerState.rgb });
            }
        };

        const clearRadioFocusOnOtherTarget = (e) => {
            const active = document.activeElement;
            if (!active || !active.classList || !active.classList.contains("sc-cp-radio-btn")) return;
            const targetRadio = e.target instanceof Element ? e.target.closest(".sc-cp-radio-btn") : null;
            if (targetRadio !== active) {
                active.blur();
            }
        };

        let resizeObserver = null;
        if (typeof window.ResizeObserver === "function") {
            resizeObserver = new window.ResizeObserver(applyResponsiveScale);
            resizeObserver.observe(modal);
        }

        const removeAllListeners = () => {
            modal.removeEventListener("mousedown", clearRadioFocusOnOtherTarget, true);
            modal.removeEventListener("click", clearRadioFocusOnOtherTarget, true);
            window.removeEventListener("mousemove", onWindowMouseMove);
            window.removeEventListener("mouseup", onWindowMouseUp);
            window.removeEventListener("blur", onWindowMouseUp);
            window.removeEventListener("resize", applyResponsiveScale);
            document.removeEventListener("keydown", onDocumentKeyDown, true);
            if (resizeObserver) {
                resizeObserver.disconnect();
                resizeObserver = null;
            }
            for (const destroy of numericDestroyers) destroy();
        };

        const cleanupOnly = () => {
            removeAllListeners();
            if (modal.parentNode) modal.parentNode.removeChild(modal);
            if (activeCleanup === cleanupOnly) activeCleanup = null;
        };

        const closeWithResult = (selectedRgb) => {
            cleanupOnly();
            if (typeof onColorSelected === "function") {
                onColorSelected(selectedRgb);
            }
        };

        fieldWrap.addEventListener("mousedown", (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            isDraggingStrip = false;
            isDraggingField = true;
            window.addEventListener("mousemove", onWindowMouseMove);
            window.addEventListener("mouseup", onWindowMouseUp);
            window.addEventListener("blur", onWindowMouseUp);
            updateFromFieldPointer(e);
        });

        stripWrap.addEventListener("mousedown", (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            isDraggingField = false;
            isDraggingStrip = true;
            window.addEventListener("mousemove", onWindowMouseMove);
            window.addEventListener("mouseup", onWindowMouseUp);
            window.addEventListener("blur", onWindowMouseUp);
            updateFromStripPointer(e);
        });

        origSwatch.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            colorApi.setRgb(origRgb);
            syncUI(true);
        });

        hexInput.addEventListener("input", () => {
            const parsed = parseHexToRgb255(hexInput.value);
            if (parsed) {
                colorApi.setRgb(parsed);
                syncUI(false);
            }
        });

        hexInput.addEventListener("blur", () => {
            hexInputBlurred = true;
            const parsed = parseHexToRgb255(hexInput.value);
            if (parsed) {
                colorApi.setRgb(parsed);
            }
            syncUI(true);
        });

        hexInput.addEventListener("click", () => {
            if (hexInputBlurred) {
                hexInputBlurred = false;
                setTimeout(() => {
                    try { hexInput.select(); } catch (err) {}
                }, 10);
            }
        });

        okBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            closeWithResult({ ...pickerState.rgb });
        });

        cancelBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            closeWithResult(undefined);
        });

        modal.addEventListener("mousedown", clearRadioFocusOnOtherTarget, true);
        modal.addEventListener("click", clearRadioFocusOnOtherTarget, true);
        window.addEventListener("resize", applyResponsiveScale);
        document.addEventListener("keydown", onDocumentKeyDown, true);

        activeCleanup = cleanupOnly;
        syncUI(true);
        document.body.appendChild(modal);
        applyResponsiveScale();
        requestAnimationFrame(applyResponsiveScale);

        return cleanupOnly;
    }

    const api = {
        open,
        parseHexToRgb255
    };
    if (typeof window !== "undefined") window.SCColorPicker = api;
    if (typeof module === "object" && module.exports) {
        module.exports = api;
    }
})();
