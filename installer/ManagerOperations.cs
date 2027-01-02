using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;

namespace StudioComposerInstaller
{
    internal sealed partial class MainWindow
    {
        private async Task RefreshState()
        {
            state = await Task.Run(() => core.DetectState());
            updateInfo = null;
            UpdateView();
            MeasurePack();
            CheckForUpdatesAsync();
        }

        private async void CheckForUpdatesAsync()
        {
            int generation = ++updateCheckGeneration;
            InstallerState snapshot = state;
            if (snapshot == null || !snapshot.ExtensionInstalled)
            {
                checkingUpdates = false;
                return;
            }
            checkingUpdates = true;
            UpdateCheckResult result = await Task.Run(() => core.CheckForExtensionUpdate(snapshot, CancellationToken.None));
            if (generation != updateCheckGeneration) return;
            checkingUpdates = false;
            updateInfo = result;
            UpdateView();
        }

        private bool HasExtensionUpdate()
        {
            return state != null && state.ExtensionInstalled && updateInfo != null && updateInfo.UpdateAvailable;
        }

        private Task<bool> UpdateExtension()
        {
            PackageSource cloud = (updateInfo != null && updateInfo.ExtensionSource != null)
                ? updateInfo.ExtensionSource
                : core.RemoteExtensionSource;
            return InstallExtensionFromSource(cloud, true);
        }

        private async void MeasurePack()
        {
            int generation = ++measureGeneration;
            packSize = -1;
            if (!state.AssetPackInstalled && state.EssentialSoundsWavCount == 0) return;
            long size = await Task.Run(() => core.MeasureAssetPack());
            if (generation == measureGeneration) packSize = size;
        }

        private async Task InstallAll()
        {
            if (!state.ExtensionInstalled)
            {
                if (!await InstallExtension(PickerMode.Auto)) return;
            }
            else if (HasExtensionUpdate())
            {
                if (!await UpdateExtension()) return;
            }
            if (!state.AssetPackInstalled) await InstallPack(PickerMode.Auto);
        }

        private async Task<bool> InstallExtension(PickerMode mode)
        {
            PackageSource source = null;
            if (mode == PickerMode.Auto) source = await Task.Run(() => core.DetectExtensionSource(true));
            if (source == null) source = await PickSource(true, mode);
            if (source == null) return false;
            return await InstallExtensionFromSource(source, state != null && state.ExtensionInstalled);
        }

        private async Task<bool> InstallExtensionFromSource(PackageSource source, bool isUpdate)
        {
            if (source == null) return false;

            if (state.ExtensionIsRepo)
            {
                string choice = await ShowModal(
                    "Replace files in a Git working copy?",
                    Theme.Paragraph("The extension folder contains a .git folder. Its client, jsx, CSXS, support_files and assets folders will be replaced, including changes you have not committed."),
                    null,
                    new ModalButton("Cancel", "cancel", "Secondary", true, false),
                    new ModalButton("Replace", "ok", "Danger", false, false));
                if (choice != "ok") return false;
            }
            if (!await ConfirmHostsClosed()) return false;

            return await RunOperation(
                extensionRow,
                "Preparing...",
                (progress, ct) => core.InstallExtension(source, progress, ct),
                () => isUpdate
                    ? "Studio Composer was updated. Restart Premiere Pro or After Effects to load it."
                    : "Studio Composer is installed. Restart Premiere Pro or After Effects to load it.");
        }

        private async Task<bool> UninstallExtension()
        {
            string text = "This removes the extension from Premiere Pro and After Effects. Your library, settings and Asset Pack stay on this computer.";
            if (state.ExtensionIsRepo)
                text += "\n\nThis folder is a Git working copy. Its client, jsx, CSXS, support_files and assets folders will be deleted, including changes you have not committed. The .git and installer folders are kept.";
            string choice = await ShowModal(
                "Uninstall Studio Composer?",
                Theme.Paragraph(text),
                null,
                new ModalButton("Cancel", "cancel", "Secondary", true, false),
                new ModalButton("Uninstall", "ok", "Danger", false, false));
            if (choice != "ok") return false;
            if (!await ConfirmHostsClosed()) return false;

            return await RunOperation(
                extensionRow,
                "Removing files...",
                (progress, ct) => core.UninstallExtension(progress),
                () => "Studio Composer was uninstalled.");
        }

        private async Task<bool> InstallPack(PickerMode mode)
        {
            PackageSource source = null;
            if (mode == PickerMode.Auto) source = await Task.Run(() => core.DetectAssetPackSource());
            if (source == null) source = await PickSource(false, mode);
            if (source == null) return false;

            return await RunOperation(
                packRow,
                "Preparing...",
                (progress, ct) => core.InstallAssetPack(source, progress, ct),
                () => core.RecoveryMessage ?? (state.AssetPackInstalled
                    ? "The Asset Pack is installed. Reopen the Studio Composer panel to see it."
                    : "The files were installed, but this package is not a complete Asset Pack, so visual assets will not appear."));
        }

        private async Task<bool> UninstallPack()
        {
            string size = packSize > 0 ? string.Format(" (up to {0})", InstallerCore.FormatBytes(packSize)) : "";
            string choice = await ShowModal(
                "Uninstall Asset Pack?",
                Theme.Paragraph(string.Format(
                    "This deletes the downloaded titles, transitions, graphics and sound effects{0}. Projects that use these files will show them as offline.\n\nUnrecognized or modified files, including older packs without an inventory, are saved in Pack Recovery. Your personal library and settings are kept.", size)),
                null,
                new ModalButton("Cancel", "cancel", "Secondary", true, false),
                new ModalButton("Uninstall", "ok", "Danger", false, false));
            if (choice != "ok") return false;

            return await RunOperation(
                packRow,
                "Removing files...",
                (progress, ct) => core.UninstallAssetPack(progress),
                () => core.RecoveryMessage ?? "The Asset Pack was uninstalled.");
        }

        private Task FixDebugMode()
        {
            InstallerCore.EnableCsxsDebugMode();
            ShowBanner(BannerKind.Success, "CSXS debug mode is on. Restart Premiere Pro or After Effects to apply it.");
            return RefreshState();
        }

        private static void OpenFolder(string folder)
        {
            Process.Start("explorer.exe", "\"" + folder + "\"");
        }

        private async Task<bool> ConfirmHostsClosed()
        {
            while (true)
            {
                IList<string> hosts = await Task.Run(() => InstallerCore.GetRunningHosts());
                if (hosts.Count == 0) return true;
                string names = string.Join(" and ", hosts);
                string choice = await ShowModal(
                    string.Format("Close {0} first", names),
                    Theme.Paragraph(string.Format(
                        "{0} {1} running and may be using the extension files. Save your work, close {2}, then try again.",
                        names, hosts.Count == 1 ? "is" : "are", hosts.Count == 1 ? "it" : "them")),
                    null,
                    new ModalButton("Cancel", "cancel", "Secondary", true, false),
                    new ModalButton("Continue Anyway", "continue", "Secondary", false, false),
                    new ModalButton("Try Again", "retry", "Accent", false, true));
                if (choice == "continue") return true;
                if (choice != "retry") return false;
            }
        }

        /// <param name="successText">Evaluated after the state has been refreshed.</param>
        private async Task<bool> RunOperation(ItemRow row, string startText,
            Action<IProgress<OpProgress>, CancellationToken> work, Func<string> successText)
        {
            CancellationTokenSource current = new CancellationTokenSource();
            operation = current;
            HideBanner();
            row.BeginProgress(startText);
            Progress<OpProgress> progress = new Progress<OpProgress>(delegate(OpProgress update)
            {
                if (operation == current) row.ShowProgress(update);
            });

            Exception error = null;
            try
            {
                await Task.Run(() => work(progress, current.Token));
            }
            catch (Exception ex)
            {
                error = ex;
            }

            operation = null;
            if (closeWhenIdle)
            {
                Close();
                return false;
            }
            try
            {
                await RefreshState();
            }
            catch (Exception ex)
            {
                if (error == null) error = ex;
            }
            row.EndProgress();

            if (error == null) ShowBanner(BannerKind.Success, successText());
            else if (error is OperationCanceledException) ShowBanner(BannerKind.Neutral, "Cancelled. Nothing was changed.");
            else ShowError(error);
            return error == null;
        }
    }
}
