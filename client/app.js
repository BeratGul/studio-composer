/* Studio Composer — panel composition and startup. Factories load in index.html. */
(function () {
    "use strict";

    function createPanel(factories) {
        const panel = {};
        panel.environment = factories.environment();
        panel.files = factories.files(panel);
        panel.icons = factories.icons();
        panel.events = factories.events();
        panel.model = factories.model();
        panel.dom = factories.dom();
        panel.ui = factories.ui(panel);
        panel.hostOps = factories.hostOps(panel);
        panel.templates = factories.templates(panel);
        panel.premiere = factories.premiere(panel);
        panel.catalog = factories.catalog(panel);
        panel.config = factories.config(panel);
        panel.waveformCache = factories.waveformCache(panel);
        panel.waveforms = factories.waveforms(panel);
        panel.audioRender = factories.audioRender(panel);
        panel.playback = factories.playback(panel);
        panel.marks = factories.marks(panel);
        panel.thumbnails = factories.thumbnails(panel);
        panel.media = factories.media(panel);
        panel.focus = factories.focus(panel);
        panel.dialogs = factories.dialogs(panel);
        panel.storage = factories.storage(panel);
        panel.grid = factories.grid(panel);
        panel.tree = factories.tree(panel);
        panel.filter = factories.filter(panel);
        panel.assetPack = factories.assetPack(panel);
        panel.scan = factories.scan(panel);
        panel.reparent = factories.reparent(panel);
        panel.imports = factories.imports(panel);
        panel.removal = factories.removal(panel);
        panel.rename = factories.rename(panel);
        panel.editQueue = factories.editQueue(panel);
        panel.inspector = factories.inspector(panel);
        panel.editor = factories.editor(panel);
        panel.prefs = factories.prefs(panel);
        panel.clipboard = factories.clipboard(panel);
        panel.drag = factories.drag(panel);
        panel.selection = factories.selection(panel);
        panel.placement = factories.placement(panel);
        panel.watcher = factories.watcher(panel);
        panel.updates = factories.updates(panel);
        panel.menus = factories.menus(panel);
        panel.cards = factories.cards(panel);
        panel.navigation = factories.navigation(panel);
        panel.treeClicks = factories.treeClicks(panel);
        panel.treeDrop = factories.treeDrop(panel);
        panel.sliders = factories.sliders(panel);
        panel.waveformDrag = factories.waveformDrag(panel);
        panel.dock = factories.dock(panel);
        panel.drop = factories.drop(panel);
        panel.preferences = factories.preferences(panel);
        panel.modalEvents = factories.modalEvents(panel);
        panel.shortcuts = factories.shortcuts(panel);
        return Object.freeze(panel);
    }

    function setupEventListeners(panel) {
        panel.navigation.bindNavigation();
        panel.treeClicks.bindTreeSelection();
        panel.treeDrop.bindTreeDrop();
        panel.treeClicks.bindTreeMenu();
        panel.navigation.bindGridToolbar();
        panel.sliders.bindAudioControls();
        panel.waveformDrag.bindWaveformGestures();
        panel.dock.bindDockActions();
        panel.navigation.bindSplitter();
        panel.drop.bindDropTarget();
        panel.preferences.bindPreferences();
        panel.modalEvents.bindCategoryDialog();
        panel.preferences.bindWatcherPreferences();
        panel.modalEvents.bindModalControls();
        panel.shortcuts.bindShortcuts();
    }

    function start(panel) {
        const { hasNode, fs, HOST_CTX, ASSET_PACK_TREE_PATH } = panel.environment;
        const { state } = panel.model;
        const { dom } = panel;
        const { injectStaticIcons, syncCustomFormIcons } = panel.ui;
        const { shutdownPProCmdDaemon, warmPProCmdDaemon } = panel.premiere;
        const { ensureAppDataDir, loadConfig } = panel.config;
        const { setAudioPlayheadRatio, syncSequenceFps } = panel.marks;
        const { setupFocusLossAutoStop } = panel.focus;
        const { syncScrollbarState, applyZoomScale } = panel.grid;
        const { renderVisibleTreeWindow } = panel.tree;
        const { scanAllLibraryFolders } = panel.scan;
        const { setupEditorBridgeListeners } = panel.editor;
        const { setupWatcherManager } = panel.watcher;
        const { scheduleStartupUpdateCheck } = panel.updates;

        injectStaticIcons();
        ensureAppDataDir();
        loadConfig();
        panel.preferences.applyLoadedPreferences();
        syncCustomFormIcons();
        applyZoomScale(state.gridScale);
        setupEventListeners(panel);
        setupFocusLossAutoStop();
        if (HOST_CTX.isPremiere) {
            window.addEventListener("beforeunload", shutdownPProCmdDaemon);
            setTimeout(() => { warmPProCmdDaemon(); }, 1500);
        }
        setupWatcherManager();
        panel.config.startConfigSync(panel.preferences.applyRemoteChanges);
        window.addEventListener("beforeunload", panel.config.disposeConfigSync);
        scheduleStartupUpdateCheck();
        window.addEventListener("beforeunload", panel.watcher.disposeWatcherManager);

        // Observe outer gridViewContainer (NOT gridScroller) so scrollbar appearance never causes jitter!
        if (typeof ResizeObserver !== "undefined" && dom.gridViewContainer) {
            let resizeRaf = null;
            const ro = new ResizeObserver(() => {
                if (resizeRaf) cancelAnimationFrame(resizeRaf);
                resizeRaf = requestAnimationFrame(() => {
                    applyZoomScale(state.gridScale);
                    if (typeof renderVisibleTreeWindow === "function") renderVisibleTreeWindow(false);
                    syncScrollbarState();
                    if (state.selectedAsset && state.selectedAsset.type === "audio" && typeof setAudioPlayheadRatio === "function") {
                        setAudioPlayheadRatio(state.audioPlayheadRatio || 0, false);
                    }
                    if (panel.media.webglPreviewEngine) panel.media.webglPreviewEngine.requestRedraw();
                });
            });
            ro.observe(dom.gridViewContainer);
            if (dom.folderTree) ro.observe(dom.folderTree);
        }

        // Let CEP paint the dark panel + "Loading..." overlay on frame 1 before reading & indexing the library asynchronously
        requestAnimationFrame(() => {
            setTimeout(async () => {
                try {
                    let preloadedAssetPackJson = null;
                    if (hasNode && fs && fs.promises && ASSET_PACK_TREE_PATH && fs.existsSync(ASSET_PACK_TREE_PATH)) {
                        try {
                            preloadedAssetPackJson = await fs.promises.readFile(ASSET_PACK_TREE_PATH, "utf8");
                        } catch (e) {}
                    }
                    scanAllLibraryFolders(preloadedAssetPackJson, true);
                } finally {
                    if (dom.appLoadingOverlay) {
                        dom.appLoadingOverlay.classList.add("hidden");
                    }
                }
                syncSequenceFps();
                setupEditorBridgeListeners();
            }, 0);
        });
    }

    if (typeof window !== "undefined") {
        const panel = createPanel(window.SCPanelFactories);
        delete window.SCPanelFactories;
        start(panel);
    } else {
        module.exports = { createPanel, setupEventListeners, start };
    }
})();
