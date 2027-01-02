"use strict";
window.SCPanelFactories.model = function createModel() {
    const DEFAULT_CATEGORIES = [
        { id: "cat_mylibrary", name: "My Library", isProtected: true, folders: [], files: [] }
    ];

    const LEGACY_BUILTIN_CAT_IDS = new Set([
        "cat_titles",
        "cat_transitions",
        "cat_graphics",
        "cat_sounds"
    ]);

    const LABEL_COLORS = [
        { id: "none", color: "none", name: "No label" },
        { id: "red", color: "red", name: "Red" },
        { id: "yellow", color: "yellow", name: "Yellow" },
        { id: "celery", color: "celery", name: "Green" },
        { id: "seafoam", color: "seafoam", name: "Seafoam" },
        { id: "blue", color: "blue", name: "Blue" },
        { id: "purple", color: "purple", name: "Purple" },
        { id: "magenta", color: "magenta", name: "Magenta" }
    ];

    const state = {
        categories: JSON.parse(JSON.stringify(DEFAULT_CATEGORIES)),
        expandedIds: new Set(["cat_mylibrary"]),
        selectedNodeId: null,
        focusedNodeId: null,             // Focus Folder mode (Screenshot 2)
        nodeLabels: {},                  // Map<nodeId, colorName> (Screenshots 1 & 2)
        filterLabelColors: new Set(),    // Active color label filters from Search bar dropdown
        customSubdirOrder: {},           // Map<parentNodeKey, Array<dirPath>> for drag-and-drop subfolder ordering
        categoryOrder: [],               // Persisted unified order of category IDs (My Library + custom + Asset Pack)
        assetPackBootstrapped: false,
        essentialSoundsBootstrapped: false,
        essentialSoundsFactoryMigrated: false,
        essentialSoundsAppDataMigrated: false,
        essentialSoundsAssetPackMigrated: false,
        animatedFontText: "",
        addSound: true,                  // Add sound toggle for transitions / MOGRTs with containsAudio
        selectedTreeFileKey: null,
        activeCategoryForAdd: "cat_mylibrary",
        filterFavoritesOnly: false,
        showFolderHeaders: true,
        favoritesOnTop: true,            // Settings -> Show favorited assets on top (default true!)
        autoSwitchTabs: true,            // Edit menu -> Switch Tabs Automatically (Screenshot 3)
        searchQuery: "",
        gridScale: 0.48,                 // 0.35 (4 in row) .. 1.0 (2 in row), step 0.13
        placementMode: "smart",          // "smart" | "ripple"
        previewVolume: 1.0,              // 0..1 (100% = original/timeline loudness = maximum)
        previewMuted: false,
        applyVolumeOnAdd: true,          // General -> Apply preview volume slider to added audio
        dynamicWaveformVolume: true,     // General -> Dynamic Audio Waveforms
        addFromMarker: true,             // General -> Add audio to playhead from marker
        previewTrigger: "click_only",
        stopPreviewOnBlur: true,         // General -> Stop preview when panel is not active
        previewSaveLocation: "local_cache", // "local_cache" | "media_folder"
        previewLocationPrompted: false,
        footageSaveMode: "link_original",// "link_original" | "copy_to_project"
        pasterEnabled: true,             // Paster -> Enable Paster (Copy Frame & Paste Image buttons)
        pasterShowToasts: true,          // Paster -> Show notification on copy and paste
        pasterUseEpr: false,             // Paster (PPRO) -> Use Media Encoder preset (EPR) for Copy Frame
        pasterCopySelectedLayers: false, // Paster (AEFT) -> Copy selected layers only
        pastedImageLocation: "project_folder", // "project_folder" | "custom_folder"
        pastedImageCustomDir: "",
        checkUpdatesOnStartup: true,     // General -> Updates -> Check for updates on startup
        dismissedUpdateKey: "",          // Last update key dismissed by user
        renderedAudioLocation: "local_cache", // "local_cache" | "media_folder" | "project_folder" (pitched/reversed WAVs)
        activeMainTab: "browse",         // "browse" | "edit"
        sequenceFps: 30,                 // Active Premiere Pro sequence framerate (synced dynamically)
        audioPitch: 0,                   // -16 .. +16 semitones
        audioReverse: false,             // Reverse audio toggle
        audioPlayheadRatio: 0,           // 0 .. 1 current dock waveform playhead position
        audioMarkerRatio: null,          // 0 .. 1 sync marker ratio (M) or null
        audioInRatio: null,              // 0 .. 1 source In ratio (I) or null
        audioOutRatio: null,             // 0 .. 1 source Out ratio (O) or null
        audioMarkersMap: {},             // Map<normPath, 0..1> persisted marker position per audio file
        audioInOutMap: {},               // Map<normPath, { in: number|null, out: number|null }> persisted In/Out points in original unreversed coords
        favorites: new Set(),
        allAssets: [],
        assetsByPath: new Map(),
        assetsByNormPath: new Map(),
        filteredAssets: [],
        renderedCount: 0,
        selectedAsset: null,
        timelineSelInfo: { hasSelection: false, hasNestedSeq: false, count: 0 },
        pendingUnnestUndo: null,
        variantsOpenNormPath: null,
        variantsOpenPopoverHeight: 0,
        selectedFolderIds: new Set(),
        selectedNodeIds: new Set(),
        selectionAnchorNodeId: null,
        selectedGridNormPaths: new Set(),
        gridSelectionAnchorNormPath: null,
        editingNodeKey: null,
        editingNodeIsNew: false,
        customNodeNames: {},
        virtualSubfoldersMap: {},
        folderDirectFilesMap: {},
        excludedSubdirsMap: {},
        excludedFilesMap: {},
        hiddenPrepackagedCategories: [],
        hiddenPrepackagedSubfolders: [],
        hiddenPrepackagedItems: [],
        watchBrowseFolders: true,
        autoWatchNewFolders: true,
        watchShowToasts: true,
        unwatchedFolders: [],
        watchedSubfolders: [],
        watchIgnorePatterns: (window.SCWatcher && window.SCWatcher.DEFAULT_IGNORE_PATTERNS) || ".tmp, .part, .crdownload, .download, .DS_Store, Thumbs.db, desktop.ini, _Studio Composer Previews",
        cachedModifiedAudioPath: null,
        folderTreeMap: new Map()         // Map<nodeKey, { key, path, name, categoryId, childrenDirs: [], files: [] }>
    };

    return { DEFAULT_CATEGORIES, LEGACY_BUILTIN_CAT_IDS, LABEL_COLORS, state };
};
