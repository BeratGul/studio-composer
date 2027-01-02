using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Globalization;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Shell;
using System.Windows.Threading;
using VectorPath = System.Windows.Shapes.Path;

namespace StudioComposerInstaller
{
    internal enum PickerMode
    {
        /// <summary>Use a detected package when there is one, otherwise offer every option.</summary>
        Auto,
        LocalOnly,
        UrlOnly
    }

    internal enum BannerKind
    {
        Success,
        Error,
        Neutral
    }

    internal sealed partial class MainWindow : Window
    {
        private const double TitleBarHeight = 38;
        private const double ResizeEdge = 6;

        private readonly InstallerCore core;
        private readonly Border frame = new Border();
        private readonly ItemRow extensionRow;
        private readonly ItemRow packRow;
        private readonly Button closeButton;
        private readonly Button refreshButton;
        private readonly Button installAllButton;
        private readonly Border banner = new Border();
        private readonly DispatcherTimer bannerTimer = new DispatcherTimer();
        private readonly Grid modalLayer = new Grid();

        private InstallerState state;
        private UpdateCheckResult updateInfo;
        private int updateCheckGeneration;
        private bool checkingUpdates;
        private long packSize = -1;
        private int measureGeneration;
        private bool flowActive;
        private bool closeWhenIdle;
        private CancellationTokenSource operation;
        private TaskCompletionSource<string> modalResult;

        public MainWindow(InstallerCore core)
        {
            this.core = core;

            Title = "Studio Composer";
            Icon = ProductIcons.Create(false);
            Width = 620;
            Height = 390;
            MinWidth = 540;
            MinHeight = 360;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            Background = Theme.Brush("#1E1E1E");
            Foreground = Theme.Brush("#EDEDED");
            FontFamily = Theme.Font;
            FontSize = 12;
            UseLayoutRounding = true;
            SnapsToDevicePixels = true;
            TextOptions.SetTextFormattingMode(this, TextFormattingMode.Display);

            WindowChrome chrome = new WindowChrome();
            chrome.CaptionHeight = TitleBarHeight - ResizeEdge;
            chrome.ResizeBorderThickness = new Thickness(ResizeEdge);
            chrome.GlassFrameThickness = new Thickness(1);
            chrome.CornerRadius = new CornerRadius(0);
            chrome.UseAeroCaptionButtons = false;
            WindowChrome.SetWindowChrome(this, chrome);

            extensionRow = new ItemRow("Studio Composer", Artwork.ExtensionTile(), "Extension");
            packRow = new ItemRow("Asset Pack", Artwork.PackTile(), "AssetPack");
            closeButton = Theme.Pill("Close", "Secondary", "CloseButton");
            refreshButton = Theme.Pill("Refresh", "Secondary", "RefreshButton");
            installAllButton = Theme.Pill("Install All", "Secondary", "InstallAllButton");

            Content = BuildLayout();
            WireEvents();
            UpdateView();
        }

        // ------------------------------------------------------------------ Layout

        private UIElement BuildLayout()
        {
            Grid root = new Grid();
            root.RowDefinitions.Add(Theme.FixedRow(TitleBarHeight));
            root.RowDefinitions.Add(Theme.StarRow());
            root.RowDefinitions.Add(Theme.FixedRow(54));

            StackPanel list = new StackPanel();
            list.Children.Add(SectionHeader("Extension"));
            list.Children.Add(extensionRow);
            list.Children.Add(SectionHeader("Packs"));
            list.Children.Add(packRow);

            banner.Margin = new Thickness(24, 0, 24, 6);
            banner.VerticalAlignment = VerticalAlignment.Bottom;
            banner.CornerRadius = new CornerRadius(6);
            banner.BorderThickness = new Thickness(1);
            banner.Padding = new Thickness(12, 7, 6, 7);
            banner.Visibility = Visibility.Collapsed;

            Grid body = new Grid();
            body.Children.Add(list);
            body.Children.Add(banner);

            modalLayer.Background = Theme.Brush("#B3101010");
            modalLayer.Visibility = Visibility.Collapsed;
            KeyboardNavigation.SetTabNavigation(modalLayer, KeyboardNavigationMode.Cycle);
            KeyboardNavigation.SetControlTabNavigation(modalLayer, KeyboardNavigationMode.Cycle);

            UIElement titleBar = BuildTitleBar();
            UIElement footer = BuildFooter();
            Grid.SetRow(body, 1);
            Grid.SetRow(footer, 2);
            Grid.SetRow(modalLayer, 1);
            Grid.SetRowSpan(modalLayer, 2);
            root.Children.Add(titleBar);
            root.Children.Add(body);
            root.Children.Add(footer);
            root.Children.Add(modalLayer);

            frame.Background = Theme.Brush("#1E1E1E");
            frame.BorderBrush = Theme.Brush("#2D2D2D");
            frame.BorderThickness = new Thickness(1);
            frame.Child = root;
            return frame;
        }

        private UIElement BuildTitleBar()
        {
            StackPanel brand = new StackPanel();
            brand.Orientation = Orientation.Horizontal;
            brand.VerticalAlignment = VerticalAlignment.Center;
            brand.Margin = new Thickness(14, 0, 0, 0);
            brand.Children.Add(Artwork.TitleMark());
            TextBlock name = Theme.Text("Studio Composer", 12.5, "#EDEDED");
            name.Margin = new Thickness(9, 0, 7, 0);
            brand.Children.Add(name);
            brand.Children.Add(Theme.Text("Manager", 12.5, "#7A7A7A"));

            Button minimize = CaptionButton("M0,5 L10,5", "CaptionButton", "Minimize");
            minimize.Click += delegate { WindowState = WindowState.Minimized; };
            Button close = CaptionButton("M0,0 L10,10 M10,0 L0,10", "CaptionClose", "Close window");
            close.Click += delegate { Close(); };
            StackPanel buttons = new StackPanel();
            buttons.Orientation = Orientation.Horizontal;
            buttons.HorizontalAlignment = HorizontalAlignment.Right;
            buttons.Children.Add(minimize);
            buttons.Children.Add(close);

            Grid bar = new Grid();
            bar.Background = Theme.Brush("#141414");
            bar.Children.Add(brand);
            bar.Children.Add(buttons);
            return bar;
        }

        private static Button CaptionButton(string geometry, string style, string name)
        {
            VectorPath glyph = Artwork.Line(geometry, "#CFCFCF", 1);
            glyph.Width = 10;
            glyph.Height = 10;
            // Glyphs are drawn on a 10x10 grid; half-pixel offsets would blur the minus sign.
            RenderOptions.SetEdgeMode(glyph, style == "CaptionButton" ? EdgeMode.Aliased : EdgeMode.Unspecified);

            Button button = new Button();
            button.Style = Theme.GetStyle(style);
            button.Width = 46;
            button.Height = TitleBarHeight;
            button.Content = glyph;
            button.IsTabStop = false;
            AutomationProperties.SetName(button, name);
            WindowChrome.SetIsHitTestVisibleInChrome(button, true);
            return button;
        }

        private static UIElement SectionHeader(string text)
        {
            TextBlock label = Theme.Text(text, 11.5, "#9A9A9A");
            label.FontWeight = FontWeights.SemiBold;
            label.VerticalAlignment = VerticalAlignment.Center;
            label.Margin = new Thickness(24, 0, 0, 0);
            Border header = new Border();
            header.Height = 28;
            header.Background = Theme.Brush("#181818");
            header.BorderBrush = Theme.Brush("#262626");
            header.BorderThickness = new Thickness(0, 1, 0, 1);
            header.Child = label;
            return header;
        }

        private UIElement BuildFooter()
        {
            refreshButton.Margin = new Thickness(0, 0, 12, 0);
            StackPanel right = new StackPanel();
            right.Orientation = Orientation.Horizontal;
            right.HorizontalAlignment = HorizontalAlignment.Right;
            right.Children.Add(refreshButton);
            right.Children.Add(installAllButton);

            closeButton.HorizontalAlignment = HorizontalAlignment.Left;
            Grid content = new Grid();
            content.Margin = new Thickness(24, 0, 24, 0);
            content.VerticalAlignment = VerticalAlignment.Center;
            content.Children.Add(closeButton);
            content.Children.Add(right);

            Border footer = new Border();
            footer.Background = Theme.Brush("#181818");
            footer.BorderBrush = Theme.Brush("#262626");
            footer.BorderThickness = new Thickness(0, 1, 0, 0);
            footer.Child = content;
            return footer;
        }

        // ------------------------------------------------------------------ Events

        private void WireEvents()
        {
            closeButton.Click += delegate { Close(); };
            refreshButton.Click += delegate { HideBanner(); Run(RefreshState); };
            installAllButton.Click += delegate { Run(InstallAll); };

            extensionRow.Split.Primary.Click += delegate
            {
                if (!state.ExtensionInstalled) Run(() => InstallExtension(PickerMode.Auto));
                else if (HasExtensionUpdate()) Run(UpdateExtension);
                else Run(UninstallExtension);
            };
            packRow.Split.Primary.Click += delegate
            {
                if (state.AssetPackInstalled) Run(UninstallPack);
                else Run(() => InstallPack(PickerMode.Auto));
            };
            extensionRow.Split.BuildMenu = ExtensionMenu;
            packRow.Split.BuildMenu = PackMenu;
            extensionRow.BuildInfo = ExtensionInfo;
            packRow.BuildInfo = PackInfo;
            extensionRow.CancelRequested += CancelOperation;
            packRow.CancelRequested += CancelOperation;

            bannerTimer.Interval = TimeSpan.FromSeconds(8);
            bannerTimer.Tick += delegate { HideBanner(); };

            SourceInitialized += OnSourceInitialized;
            Closing += OnClosing;
            Loaded += delegate
            {
                if (core.ConfigError != null) ShowBanner(BannerKind.Error, core.ConfigError);
                Run(async () => { await Task.Run(() => core.CleanStaleWork()); await RefreshState(); });
            };
        }

        /// <summary>Runs one user action at a time and reports anything it throws.</summary>
        private async void Run(Func<Task> action)
        {
            if (flowActive) return;
            flowActive = true;
            UpdateActions();
            try
            {
                await action();
            }
            catch (Exception ex)
            {
                ShowError(ex);
            }
            flowActive = false;
            UpdateActions();
        }

        private void OnSourceInitialized(object sender, EventArgs e)
        {
            IntPtr handle = new WindowInteropHelper(this).Handle;

            // There is no maximize button, so also turn off double-click and Win+Up maximizing.
            int style = NativeMethods.GetWindowLong(handle, NativeMethods.GwlStyle);
            NativeMethods.SetWindowLong(handle, NativeMethods.GwlStyle, style & ~NativeMethods.WsMaximizeBox);

            NativeMethods.TrySetWindowAttribute(handle, NativeMethods.DwmUseImmersiveDarkMode, 1);
            NativeMethods.TrySetWindowAttribute(handle, NativeMethods.DwmWindowCornerPreference, 2);
            // Windows 11 draws the border itself, following its rounded corners.
            if (NativeMethods.TrySetWindowAttribute(handle, NativeMethods.DwmBorderColor, 0x002D2D2D))
                frame.BorderThickness = new Thickness(0);
        }

        private void OnClosing(object sender, CancelEventArgs e)
        {
            if (operation == null) return;
            e.Cancel = true;
            if (!closeWhenIdle) ConfirmCloseWhileBusy();
        }

        private async void ConfirmCloseWhileBusy()
        {
            string choice = await ShowModal(
                "Stop and close?",
                Theme.Paragraph("A change is still in progress. It will be stopped safely before the window closes."),
                null,
                new ModalButton("Keep Running", "keep", "Secondary", true, false),
                new ModalButton("Stop and Close", "stop", "Accent", false, true));
            if (choice != "stop") return;
            closeWhenIdle = true;
            if (operation == null) Close();
            else CancelOperation();
        }

        private void CancelOperation()
        {
            CancellationTokenSource current = operation;
            // Cancelling can close a network connection, so keep it off the UI thread.
            if (current != null) Task.Run(() => current.Cancel());
        }

        // ------------------------------------------------------------------ Actions

        private void UpdateView()
        {
            UpdateActions();
            if (state == null)
            {
                extensionRow.SetStatus("Premiere Pro & After Effects", "Checking...", "#5A5A5A");
                packRow.SetStatus("Titles, Transitions, Graphics & SFX", "Checking...", "#5A5A5A");
                return;
            }

            if (state.ExtensionInstalled)
            {
                string description = string.IsNullOrEmpty(state.ExtensionVersion)
                    ? "Premiere Pro & After Effects"
                    : string.Format("v{0} \u00B7 Premiere Pro & After Effects", state.ExtensionVersion);
                if (HasExtensionUpdate())
                {
                    string tag = FormatUpdateBadge(updateInfo, state.ExtensionVersion);
                    extensionRow.SetStatus(description, tag, "#2F8BFF");
                    extensionRow.Split.SetMode(SplitButtonMode.Update);
                }
                else
                {
                    if (!state.CsxsDebugEnabled)
                        extensionRow.SetStatus(description, "Installed \u00B7 CSXS debug mode is off", "#D29922");
                    else if (updateInfo != null && updateInfo.Checked)
                        extensionRow.SetStatus(description, "Up to date", "#2EA043");
                    else
                        extensionRow.SetStatus(description, "Installed", "#2EA043");
                    extensionRow.Split.SetMode(SplitButtonMode.Installed);
                }
            }
            else
            {
                extensionRow.SetStatus("Premiere Pro & After Effects", state.ExtensionNeedsRepair ? "Repair required" : "Not installed", state.ExtensionNeedsRepair ? "#D29922" : "#888888");
                extensionRow.Split.SetMode(SplitButtonMode.Install);
            }

            string status;
            string dot = "#888888";
            if (state.AssetPackInstalled)
            {
                dot = "#2EA043";
                status = state.EssentialSoundsWavCount > 0
                    ? string.Format(CultureInfo.InvariantCulture, "Installed ({0:N0} items \u00B7 {1:N0} SFX)",
                        state.AssetPackItemCount, state.EssentialSoundsWavCount)
                    : string.Format(CultureInfo.InvariantCulture, "Installed ({0:N0} items)", state.AssetPackItemCount);
            }
            else if (state.EssentialSoundsWavCount > 0)
            {
                status = string.Format(CultureInfo.InvariantCulture, "Sound effects only ({0:N0} SFX)", state.EssentialSoundsWavCount);
            }
            else status = "Optional \u00B7 Includes sound effects";
            packRow.SetStatus("Titles, Transitions, Graphics & SFX", status, dot);
            packRow.Split.SetInstalled(state.AssetPackInstalled);
        }

        private void UpdateActions()
        {
            bool idle = !flowActive && state != null;
            extensionRow.Split.IsEnabled = idle;
            packRow.Split.IsEnabled = idle;
            extensionRow.InfoButton.IsEnabled = state != null;
            packRow.InfoButton.IsEnabled = state != null;
            refreshButton.IsEnabled = !flowActive;
            installAllButton.IsEnabled = idle && (!state.ExtensionInstalled || !state.AssetPackInstalled);
        }

        private static string FormatUpdateBadge(UpdateCheckResult info, string localVersion)
        {
            if (info == null) return "Update available";
            if (!string.IsNullOrEmpty(info.RemoteVersion) && InstallerCore.CompareSemver(info.RemoteVersion, localVersion) > 0)
                return string.Format("Update available (v{0})", info.RemoteVersion);
            if (!string.IsNullOrEmpty(info.RemoteCommit) && info.RemoteCommit.Length >= 7)
                return string.Format("Update available ({0})", info.RemoteCommit.Substring(0, 7));
            return "Update available";
        }

        private IList<MenuEntry> ExtensionMenu()
        {
            List<MenuEntry> entries = new List<MenuEntry>();
            if (HasExtensionUpdate())
                entries.Add(new MenuEntry("Update Now", true, () => Run(UpdateExtension)));
            else if (state.ExtensionInstalled)
                entries.Add(new MenuEntry("Reinstall / Update", true, () => Run(() => InstallExtensionFromSource(core.RemoteExtensionSource, true))));
            entries.Add(new MenuEntry("Install from ZIP / Folder...", true, () => Run(() => InstallExtension(PickerMode.LocalOnly))));
            entries.Add(new MenuEntry("Install from URL...", true, () => Run(() => InstallExtension(PickerMode.UrlOnly))));
            if (state.ExtensionInstalled)
            {
                entries.Add(null);
                entries.Add(new MenuEntry("Fix CSXS Debug Mode", true, () => Run(FixDebugMode)));
                entries.Add(new MenuEntry("Open Folder", true, () => OpenFolder(core.ExtensionDir)));
                if (HasExtensionUpdate())
                {
                    entries.Add(null);
                    entries.Add(new MenuEntry("Uninstall", true, () => Run(UninstallExtension)));
                }
            }
            return entries;
        }

        private IList<MenuEntry> PackMenu()
        {
            List<MenuEntry> entries = new List<MenuEntry>();
            if (state.AssetPackInstalled)
                entries.Add(new MenuEntry("Reinstall", true, () => Run(() => InstallPack(PickerMode.Auto))));
            entries.Add(new MenuEntry("Install from ZIP / Folder...", true, () => Run(() => InstallPack(PickerMode.LocalOnly))));
            entries.Add(new MenuEntry("Install from URL...", true, () => Run(() => InstallPack(PickerMode.UrlOnly))));
            entries.Add(null);
            if (Directory.Exists(core.CacheDir)) entries.Add(new MenuEntry("Clear interrupted downloads", true, () => Run(async () => { await Task.Run(() => core.ClearPackCache()); await RefreshState(); })));
            string folder = Directory.Exists(core.AssetPackDir) ? core.AssetPackDir : core.LocalDataDir;
            entries.Add(new MenuEntry("Open Folder", Directory.Exists(folder), () => OpenFolder(folder)));
            if (!state.AssetPackInstalled && (state.EssentialSoundsWavCount > 0 || Directory.Exists(core.AssetPackDir)))
                entries.Add(new MenuEntry("Uninstall", true, () => Run(UninstallPack)));
            return entries;
        }

        private UIElement ExtensionInfo()
        {
            FactList facts = new FactList("Studio Composer");
            string verText = "Not installed";
            if (state.ExtensionInstalled)
            {
                verText = state.ExtensionVersion ?? "Unknown";
                if (!string.IsNullOrEmpty(state.ExtensionCommit) && state.ExtensionCommit.Length >= 7)
                    verText += " (" + state.ExtensionCommit.Substring(0, 7) + ")";
            }
            facts.Add("Version", verText);
            if (state.ExtensionInstalled)
            {
                string updText;
                if (checkingUpdates) updText = "Checking...";
                else if (HasExtensionUpdate())
                {
                    updText = FormatUpdateBadge(updateInfo, state.ExtensionVersion);
                    if (!string.IsNullOrEmpty(updateInfo.Summary)) updText += "\n" + updateInfo.Summary;
                }
                else if (updateInfo != null && updateInfo.Checked) updText = "Up to date";
                else updText = "Could not check (offline or unreachable)";
                facts.Add("Updates", updText);
            }
            facts.Add("Location", core.ExtensionDir);
            facts.Add("Debug mode", state.CsxsDebugEnabled
                ? "On (PlayerDebugMode, CSXS 11 and 12)"
                : "Off. Choose Fix CSXS Debug Mode if the panel does not load.");
            return facts;
        }

        private UIElement PackInfo()
        {
            FactList facts = new FactList("Asset Pack");
            facts.Add("Items", state.AssetPackInstalled
                ? state.AssetPackItemCount.ToString("N0", CultureInfo.InvariantCulture)
                : "Not installed");
            facts.Add("Sound effects", state.EssentialSoundsWavCount > 0
                ? string.Format(CultureInfo.InvariantCulture, "{0:N0} WAV files", state.EssentialSoundsWavCount)
                : "Install the optional Asset Pack to add sound effects.");
            if (state.AssetPackInstalled || state.EssentialSoundsWavCount > 0)
                facts.Add("Size", packSize >= 0 ? InstallerCore.FormatBytes(packSize) : "Calculating...");
            facts.Add("Location", core.AssetPackDir);
            return facts;
        }

        // ------------------------------------------------------------------ Banner

        public void ShowError(Exception error)
        {
            ShowBanner(BannerKind.Error, InstallerCore.Describe(error));
        }
    }
}
