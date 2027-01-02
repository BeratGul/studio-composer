/**
 * categoryTreeState.js
 * Manages category tree permissions, immutability of "My Library",
 * soft-delete state for pre-packaged categories/subfolders/items,
 * and "Reset to Default" factory restoration.
 */
(function (root) {
  "use strict";

  var MY_LIBRARY_ID = "cat_mylibrary";
  var STORAGE_KEY_HIDDEN_PREPACKAGED = "sc_hidden_prepackaged_state_v1";

  /**
   * Returns true if the given category or ID is the protected "My Library" anchor node.
   * @param {object|string} categoryOrId
   * @returns {boolean}
   */
  function isProtectedCategory(categoryOrId) {
    if (!categoryOrId) return false;
    if (typeof categoryOrId === "string") {
      return categoryOrId === MY_LIBRARY_ID;
    }
    var hasExplicitId = Boolean(categoryOrId.id);
    return Boolean(
      categoryOrId.id === MY_LIBRARY_ID ||
        categoryOrId.isProtected === true ||
        (!hasExplicitId && String(categoryOrId.name || "").trim().toLowerCase() === "my library")
    );
  }

  /**
   * Enforces `isProtected: true` on the "My Library" category object.
   * @param {object} cat
   * @returns {object}
   */
  function enforceCategoryProtection(cat) {
    if (!cat || typeof cat !== "object") return cat;
    var hasExplicitId = Boolean(cat.id);
    if (cat.id === MY_LIBRARY_ID || (!hasExplicitId && String(cat.name || "").trim().toLowerCase() === "my library")) {
      cat.id = MY_LIBRARY_ID;
      cat.name = "My Library";
      cat.isProtected = true;
    } else {
      cat.isProtected = Boolean(cat.isProtected);
    }
    return cat;
  }

  /**
   * Returns whether a category is allowed to be deleted (or soft-deleted if pre-packaged).
   * "My Library" can NEVER be deleted.
   * Pre-packaged categories ("Titles & Typography", "Transitions", "Graphic Components")
   * and custom user categories CAN be deleted.
   * @param {object|string} cat
   * @returns {boolean}
   */
  function canDeleteCategory(cat) {
    if (!cat) return false;
    if (isProtectedCategory(cat)) return false;
    return true;
  }

  function migrateAssetPackKeyString(val) {
    if (typeof val !== "string" || !val) return val;
    var s = val;
    if (s.indexOf("root::cat_sp_") === 0) {
      s = "root::cat_ap_" + s.slice("root::cat_sp_".length);
    } else if (s.indexOf("cat_sp_") === 0) {
      s = "cat_ap_" + s.slice("cat_sp_".length);
    }
    s = s.replace(/::SP_([a-zA-Z0-9_-]+):/g, "::AP_$1:").replace(/::sp_([a-zA-Z0-9_-]+):/g, "::ap_$1:");
    s = s.replace(/^SP_([a-zA-Z0-9_-]+):/g, "AP_$1:").replace(/^sp_([a-zA-Z0-9_-]+):/g, "ap_$1:");
    if (s.indexOf("starter_group::") === 0) {
      s = "assetpack_group::" + s.slice("starter_group::".length);
    } else if (s.indexOf("starter::") === 0) {
      s = "assetpack::" + s.slice("starter::".length);
    }
    s = s.replace(/([\\/])StarterPack([\\/]Previews[\\/])/g, "$1AssetPack$2");
    s = s.replace(/([\\/])starterpack([\\/]previews[\\/])/g, "$1assetpack$2");
    return s;
  }

  /**
   * Returns whether a category is allowed to be renamed.
   * "My Library" and pre-packaged Asset Pack categories CANNOT be renamed.
   * @param {object|string} cat
   * @returns {boolean}
   */
  function canRenameCategory(cat) {
    if (!cat) return false;
    if (isProtectedCategory(cat)) return false;
    if (typeof cat === "object" && (cat.isAssetPack || cat.isStarterPack)) return false;
    if (typeof cat === "string" && (String(cat).indexOf("cat_ap_") === 0 || String(cat).indexOf("cat_sp_") === 0)) return false;
    return true;
  }

  /**
   * Returns whether a category root node is allowed to be dragged for reordering.
   * All categories, including "My Library", can be freely reordered.
   * @param {object|string} cat
   * @returns {boolean}
   */
  function canDragCategory(cat) {
    return Boolean(cat);
  }

  /**
   * Normalizes an array of strings into a deduplicated string array.
   * @param {any} arr
   * @returns {string[]}
   */
  function normalizeStringArray(arr) {
    if (!Array.isArray(arr)) return [];
    var seen = new Set();
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var val = String(arr[i] || "").trim();
      if (val && !seen.has(val)) {
        seen.add(val);
        out.push(val);
      }
    }
    return out;
  }

  /**
   * Initializes or merges `hiddenPrepackagedCategories`, `hiddenPrepackagedSubfolders`,
   * and `hiddenPrepackagedItems` onto `state` from both `localStorage` and `loadedConfig`.
   * @param {object} state
   * @param {object} [loadedConfig]
   */
  function loadHiddenState(state, loadedConfig) {
    var localData = null;
    try {
      if (typeof localStorage !== "undefined") {
        var raw = localStorage.getItem(STORAGE_KEY_HIDDEN_PREPACKAGED);
        if (raw) localData = JSON.parse(raw);
      }
    } catch (_) {}

    var getArr = function (obj, key) {
      return (obj && Array.isArray(obj[key])) ? obj[key] : [];
    };
    var hasConfigHidden = Boolean(
      loadedConfig && (
        Array.isArray(loadedConfig.hiddenPrepackagedCategories) ||
        Array.isArray(loadedConfig.hiddenPrepackagedSubfolders) ||
        Array.isArray(loadedConfig.hiddenPrepackagedItems)
      )
    );
    // Shared library-config-v2.json is authoritative across Premiere/AE so Reset to Defaults isn't resurrected by stale localStorage
    var sourceObj = hasConfigHidden ? loadedConfig : localData;
    state.hiddenPrepackagedCategories = normalizeStringArray(getArr(sourceObj, "hiddenPrepackagedCategories").map(migrateAssetPackKeyString));
    state.hiddenPrepackagedSubfolders = normalizeStringArray(getArr(sourceObj, "hiddenPrepackagedSubfolders").map(migrateAssetPackKeyString));
    state.hiddenPrepackagedItems = normalizeStringArray(getArr(sourceObj, "hiddenPrepackagedItems").map(migrateAssetPackKeyString));
  }

  /**
   * Persists the current soft-delete state to `localStorage`.
   * @param {object} state
   */
  function saveHiddenState(state) {
    if (!state) return;
    state.hiddenPrepackagedCategories = normalizeStringArray(state.hiddenPrepackagedCategories);
    state.hiddenPrepackagedSubfolders = normalizeStringArray(state.hiddenPrepackagedSubfolders);
    state.hiddenPrepackagedItems = normalizeStringArray(state.hiddenPrepackagedItems);

    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(
          STORAGE_KEY_HIDDEN_PREPACKAGED,
          JSON.stringify({
            hiddenPrepackagedCategories: state.hiddenPrepackagedCategories,
            hiddenPrepackagedSubfolders: state.hiddenPrepackagedSubfolders,
            hiddenPrepackagedItems: state.hiddenPrepackagedItems,
          })
        );
      }
    } catch (_) {}
  }

  function addUniqueHiddenKey(state, listProp, rawKey) {
    if (!state || !rawKey) return false;
    if (!Array.isArray(state[listProp])) state[listProp] = [];
    var key = String(rawKey).trim();
    if (!key) return false;
    if (state[listProp].indexOf(key) === -1) state[listProp].push(key);
    saveHiddenState(state);
    return true;
  }

  function hidePrepackagedCategory(state, categoryId) {
    if (isProtectedCategory(categoryId)) return false;
    return addUniqueHiddenKey(state, "hiddenPrepackagedCategories", categoryId);
  }

  function hidePrepackagedSubfolder(state, nodeKey) {
    return addUniqueHiddenKey(state, "hiddenPrepackagedSubfolders", nodeKey);
  }

  function hidePrepackagedItem(state, itemKey) {
    return addUniqueHiddenKey(state, "hiddenPrepackagedItems", itemKey);
  }

  /**
   * Checks whether a pre-packaged category ID is currently soft-deleted (hidden).
   * @param {object} state
   * @param {string} categoryId
   * @returns {boolean}
   */
  function isCategoryHidden(state, categoryId) {
    if (!state || !Array.isArray(state.hiddenPrepackagedCategories)) return false;
    return state.hiddenPrepackagedCategories.indexOf(String(categoryId || "").trim()) !== -1;
  }

  /**
   * Checks whether a pre-packaged subfolder nodeKey (or any of its ancestor subfolder keys) is hidden.
   * @param {object} state
   * @param {string} nodeKey
   * @returns {boolean}
   */
  function isSubfolderHidden(state, nodeKey) {
    if (!state || !Array.isArray(state.hiddenPrepackagedSubfolders) || !nodeKey) return false;
    var key = String(nodeKey).trim();
    for (var i = 0; i < state.hiddenPrepackagedSubfolders.length; i++) {
      var hiddenKey = state.hiddenPrepackagedSubfolders[i];
      if (key === hiddenKey || key.indexOf(hiddenKey + "\\") === 0 || key.indexOf(hiddenKey + "/") === 0) {
        return true;
      }
    }
    return false;
  }

  /**
   * Checks whether a pre-packaged item is hidden directly or via a hidden parent subfolder.
   * @param {object} state
   * @param {string} itemKey
   * @param {string} [parentSubfolderNodeKey]
   * @returns {boolean}
   */
  function isItemHidden(state, itemKey, parentSubfolderNodeKey) {
    if (!state) return false;
    if (parentSubfolderNodeKey && isSubfolderHidden(state, parentSubfolderNodeKey)) {
      return true;
    }
    if (!Array.isArray(state.hiddenPrepackagedItems) || !itemKey) return false;
    return state.hiddenPrepackagedItems.indexOf(String(itemKey).trim()) !== -1;
  }

  /**
   * Restores all soft-deleted pre-packaged categories, subfolders, and items
   * back to their factory default state while preserving "My Library" and all user assets intact.
   * @param {object} state
   */
  function resetToDefault(state) {
    if (!state) return;
    state.hiddenPrepackagedCategories = [];
    state.hiddenPrepackagedSubfolders = [];
    state.hiddenPrepackagedItems = [];
    saveHiddenState(state);
  }

  var api = {
    migrateAssetPackKeyString: migrateAssetPackKeyString,
    isProtectedCategory: isProtectedCategory,
    enforceCategoryProtection: enforceCategoryProtection,
    canDeleteCategory: canDeleteCategory,
    canRenameCategory: canRenameCategory,
    canDragCategory: canDragCategory,
    loadHiddenState: loadHiddenState,
    saveHiddenState: saveHiddenState,
    hidePrepackagedCategory: hidePrepackagedCategory,
    hidePrepackagedSubfolder: hidePrepackagedSubfolder,
    hidePrepackagedItem: hidePrepackagedItem,
    isCategoryHidden: isCategoryHidden,
    isSubfolderHidden: isSubfolderHidden,
    isItemHidden: isItemHidden,
    resetToDefault: resetToDefault,
  };
  if (root) root.SCCategoryTreeState = api;
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
