"use strict";
window.SCPanelFactories.ui = function createUi(panel) {
    const { ICONS } = panel.icons;
    const { dom } = panel;

    function injectStaticIcons() {
        document.getElementById("iconTopBurger").innerHTML = ICONS.burgerAe;
        document.getElementById("iconSettingsTop").innerHTML = ICONS.settings;
        const copyIconEl = document.getElementById("iconCopyFrame");
        if (copyIconEl) copyIconEl.innerHTML = ICONS.copyFrame;
        const pasteIconEl = document.getElementById("iconPasteImage");
        if (pasteIconEl) pasteIconEl.innerHTML = ICONS.pasteImage;
        document.getElementById("iconStarFilter").innerHTML = ICONS.star;
        const searchIconEl = document.getElementById("iconSearchInput");
        if (searchIconEl) {
            searchIconEl.innerHTML = ICONS.search;
        }
        let searchArrowEl = document.getElementById("iconSearchDropdownArrow");
        if (!searchArrowEl && dom.btnSearchFilterDropdown) {
            searchArrowEl = document.createElement("span");
            searchArrowEl.className = "icon search-bar__dropdown-arrow";
            searchArrowEl.id = "iconSearchDropdownArrow";
            dom.btnSearchFilterDropdown.appendChild(searchArrowEl);
        }
        if (searchArrowEl) {
            searchArrowEl.innerHTML = ICONS.searchDropdownArrow;
        }
        if (dom.pitchSlider) {
            dom.pitchSlider.min = "-16";
            dom.pitchSlider.max = "16";
        }
        document.getElementById("iconClearSearch").innerHTML = ICONS.clear;
        document.getElementById("iconResizerKebab").innerHTML = ICONS.kebab;
        dom.iconPlayerPlayStop.innerHTML = ICONS.play;
        document.getElementById("iconPlayerRestart").innerHTML = ICONS.restart;
        document.getElementById("iconPlayerVolume").innerHTML = ICONS.volume;
        document.querySelectorAll('[data-prefs-icon="folder"]').forEach((el) => {
            el.innerHTML = ICONS.folder;
        });
    }

    function syncCustomFormIcons() {
        document.querySelectorAll(".settings-checkbox-row").forEach((label) => {
            const input = label.querySelector('input[type="checkbox"]');
            const iconSpan = label.querySelector(".svg-checkbox-icon");
            if (input && iconSpan) {
                iconSpan.innerHTML = input.checked ? ICONS.checkboxChecked : ICONS.checkboxUnchecked;
            }
        });
        document.querySelectorAll(".settings-radio-row").forEach((label) => {
            const input = label.querySelector('input[type="radio"]');
            const iconSpan = label.querySelector(".svg-radio-icon");
            if (input && iconSpan) {
                iconSpan.innerHTML = input.checked ? ICONS.radioChecked : ICONS.radioUnchecked;
            }
        });
    }

    function createStyledCheckbox(checked, onChange, stopClickPropagation = false) {
        const label = document.createElement("label");
        label.className = "settings-checkbox-row sc-edit-checkbox";
        const chk = document.createElement("input");
        chk.type = "checkbox";
        chk.checked = Boolean(checked);
        const iconSpan = document.createElement("span");
        iconSpan.className = "svg-checkbox-icon";
        iconSpan.innerHTML = chk.checked ? ICONS.checkboxChecked : ICONS.checkboxUnchecked;
        if (stopClickPropagation) {
            label.addEventListener("click", (e) => e.stopPropagation());
        }
        chk.addEventListener("change", () => {
            iconSpan.innerHTML = chk.checked ? ICONS.checkboxChecked : ICONS.checkboxUnchecked;
            if (typeof onChange === "function") onChange(chk.checked);
        });
        label.appendChild(chk);
        label.appendChild(iconSpan);
        return label;
    }

    // ================= HELPERS =================
    let toastTimer = null;
    function showToast(msg) {
        dom.statusToast.textContent = msg;
        dom.statusToast.classList.remove("hidden");
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            dom.statusToast.classList.add("hidden");
        }, 2400);
    }

    function toFileUrl(filePath) {
        let norm = String(filePath || "");
        if (/^\\\\\?\\UNC\\/i.test(norm)) {
            norm = "\\\\" + norm.slice(8);
        } else if (/^\\\\\?\\/.test(norm)) {
            norm = norm.slice(4);
        }
        norm = norm.replace(/\\/g, "/");
        const encoded = encodeURI(norm).replace(/#/g, "%23").replace(/\?/g, "%3F");
        return norm.startsWith("//") ? ("file:" + encoded) : ("file:///" + encoded.replace(/^\/+/, ""));
    }

    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
    }

    function escapeAttr(str) {
        return escapeHtml(str).replace(/"/g, "&quot;");
    }

    return {
        injectStaticIcons, syncCustomFormIcons, createStyledCheckbox, showToast, toFileUrl,
        escapeHtml, escapeAttr
    };
};
