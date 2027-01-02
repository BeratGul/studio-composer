using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Threading;

namespace StudioComposerInstaller
{
    public sealed partial class InstallerCore
    {

        // ------------------------------------------------------------------ Extension

        public void InstallExtension(PackageSource source, IProgress<OpProgress> progress, CancellationToken ct)
        {
            RejectLinkedTarget(ExtensionDir);
            string work = CreateWorkDir();
            try
            {
                string staged = Path.Combine(work, "extension");
                if (source.Kind == SourceKind.Folder)
                {
                    StageExtensionFolder(source.Location, staged, progress, ct);
                }
                else
                {
                    StageExtensionZip(ObtainZip(source, work, progress, ct), staged, progress, ct);
                }
                ValidateExtension(staged);
                ct.ThrowIfCancellationRequested();

                Report(progress, -1, "Copying files...", false);
                RunWithElevationFallback(
                    progress,
                    delegate { CommitExtension(staged, ExtensionDir); },
                    string.Format("{0} \"{1}\" \"{2}\"", ElevatedInstallFlag, staged, ExtensionDir));
                EnableCsxsDebugMode();
                CacheInstallerCopy();
            }
            finally
            {
                RemoveWorkDir(work);
            }
        }

        private void CacheInstallerCopy()
        {
            try
            {
                string self = ExecutablePath;
                if (string.IsNullOrEmpty(self) || !File.Exists(self)) return;
                string cached = Path.Combine(LocalDataDir, "StudioComposerInstaller.exe");
                if (FileOps.SamePath(self, cached)) return;
                Directory.CreateDirectory(LocalDataDir);
                File.Copy(self, cached, true);
            }
            catch (Exception)
            {
                // Best effort so Studio Composer's in-app Update button can launch the manager directly.
            }
        }

        public void UninstallExtension(IProgress<OpProgress> progress)
        {
            Report(progress, -1, "Removing files...", false);
            RunWithElevationFallback(
                progress,
                delegate { RemoveExtension(ExtensionDir); },
                string.Format("{0} \"{1}\"", ElevatedUninstallFlag, ExtensionDir));
        }

        private void StageExtensionFolder(string folder, string staged, IProgress<OpProgress> progress, CancellationToken ct)
        {
            string root = null;
            if (IsExtensionFolder(folder)) root = folder;
            else
            {
                foreach (string child in FileOps.ListDirectories(folder))
                {
                    if (!IsExtensionFolder(child)) continue;
                    root = child;
                    break;
                }
            }
            if (root == null) throw new InstallerException("That folder does not contain the Studio Composer extension.");
            if (FileOps.SamePath(root, ExtensionDir))
                throw new InstallerException("That folder is the installed extension itself. Choose a different copy to install from.");

            List<CopyItem> items = new List<CopyItem>();
            foreach (string name in RuntimeDirectories) FileOps.Collect(Path.Combine(root, name), name, items, ct);
            foreach (string name in RuntimeFiles) FileOps.Collect(Path.Combine(root, name), name, items, ct);
            CopyItems(items, staged, "Copying", progress, ct);
        }

        internal static void StageExtensionZip(string zipPath, string staged, IProgress<OpProgress> progress, CancellationToken ct)
        {
            using (ZipArchive zip = ZipFile.OpenRead(zipPath))
            {
                // Accept archives with a wrapper folder by using the shallowest CSXS/manifest.xml.
                const string marker = "CSXS/manifest.xml";
                string prefix = null;
                foreach (ZipArchiveEntry entry in zip.Entries)
                {
                    string name = NormalizeEntryName(entry.FullName);
                    if (!name.EndsWith(marker, StringComparison.OrdinalIgnoreCase)) continue;
                    string candidate = name.Substring(0, name.Length - marker.Length);
                    if (candidate.Length > 0 && !candidate.EndsWith("/", StringComparison.Ordinal)) continue;
                    if (prefix == null || candidate.Length < prefix.Length) prefix = candidate;
                }
                if (prefix == null) throw new InstallerException("That ZIP file does not contain the Studio Composer extension.");

                ExtractZip(zip, staged, delegate(string name)
                {
                    if (!name.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) return null;
                    string relative = name.Substring(prefix.Length);
                    return IsRuntimePath(relative) ? relative : null;
                }, progress, ct);
            }
        }

        private static bool IsRuntimePath(string relative)
        {
            foreach (string name in RuntimeDirectories)
            {
                if (relative.StartsWith(name + "/", StringComparison.OrdinalIgnoreCase)) return true;
            }
            foreach (string name in RuntimeFiles)
            {
                if (string.Equals(relative, name, StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        internal static void ValidateExtension(string folder)
        {
            if (!IsExtensionFolder(folder))
                throw new InstallerException("The package is not a complete Studio Composer extension.");
            CheckRuntimeFiles(folder);
        }

        private static List<string> RuntimeUnits(string root)
        {
            List<string> units = new List<string>();
            foreach (string name in RuntimeDirectories) if (FileOps.Exists(Path.Combine(root, name))) units.Add(name);
            foreach (string name in RuntimeFiles) if (FileOps.Exists(Path.Combine(root, name))) units.Add(name);
            return units;
        }

        /// <summary>
        /// Copies the staged files next to the live ones and swaps them in with renames, so a failure
        /// leaves the previous version working. Anything outside the runtime list is never touched.
        /// </summary>
        internal static void CommitExtension(string staged, string target)
        {
            RejectLinkedTarget(target);
            string incoming = Path.Combine(target, IncomingName);
            string backup = Path.Combine(target, BackupPrefix + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(target);
            try
            {
                FileOps.Delete(incoming, null);
                List<string> units = RuntimeUnits(staged);
                foreach (string unit in units)
                    FileOps.CopyTree(Path.Combine(staged, unit), Path.Combine(incoming, unit));
                Swap(units, incoming, target, backup);
                FileOps.TryDelete(backup);
            }
            finally
            {
                FileOps.TryDelete(incoming);
                FileOps.TryDeleteIfEmpty(target);
            }
        }

        private static void RejectLinkedTarget(string target)
        {
            if (FileOps.IsLink(target))
                throw new InstallerException("The extension folder is a link to another location. Uninstall it first, then install again.");
        }

        internal static void RemoveExtension(string target)
        {
            if (!FileOps.Exists(target)) return;
            if (FileOps.IsLink(target))
            {
                FileOps.Delete(target, null);
                return;
            }
            string backup = Path.Combine(target, BackupPrefix + Guid.NewGuid().ToString("N"));
            FileOps.Delete(Path.Combine(target, IncomingName), null);
            Swap(RuntimeUnits(target), null, target, backup);
            FileOps.Delete(backup, null);
            // An empty folder is harmless, so failing to remove it is not worth a permission prompt.
            FileOps.TryDeleteIfEmpty(target);
        }

        // ------------------------------------------------------------------ Elevation

        private void RunWithElevationFallback(IProgress<OpProgress> progress, Action direct, string elevatedArguments)
        {
            if (CanWriteExtensionDir())
            {
                try
                {
                    direct();
                    return;
                }
                catch (Exception ex)
                {
                    if (ex is RollbackException || !FileOps.IsAccessDenied(ex)) throw;
                }
            }

            // The elevated helper only accepts the real location, so do not prompt for anything else.
            if (!FileOps.SamePath(ExtensionDir, DefaultExtensionDir))
                throw new UnauthorizedAccessException("Access to the extension folder was denied.");

            Report(progress, -1, "Waiting for administrator permission...", false);
            ProcessStartInfo info = new ProcessStartInfo(ExecutablePath, elevatedArguments);
            info.UseShellExecute = true;
            info.Verb = "runas";
            info.WindowStyle = ProcessWindowStyle.Hidden;

            int exitCode;
            try
            {
                using (Process process = Process.Start(info))
                {
                    process.WaitForExit();
                    exitCode = process.ExitCode;
                }
            }
            catch (Win32Exception ex)
            {
                if (ex.NativeErrorCode == 1223)
                    throw new InstallerException("Administrator permission was declined.", ex);
                throw;
            }

            switch (exitCode)
            {
                case ExitOk:
                    return;
                case ExitAccessDenied:
                case ExitFilesInUse:
                    throw new InstallerException("Some extension files are in use. Close Premiere Pro and After Effects, then try again.");
                case ExitDiskFull:
                    throw new InstallerException("There is not enough free disk space.");
                case ExitRollbackFailed:
                    throw new InstallerException(string.Format(
                        "The change failed part way. Recovery files are in a {0} folder under {1}.", BackupPrefix + "*", ExtensionDir));
                default:
                    throw new InstallerException(string.Format("The administrator step failed (code {0}).", exitCode));
            }
        }

        public static int RunElevatedInstall(string staged, string target)
        {
            return RunElevated(target, delegate
            {
                ValidateExtension(staged);
                CommitExtension(staged, DefaultExtensionDir);
            });
        }

        public static int RunElevatedUninstall(string target)
        {
            return RunElevated(target, delegate { RemoveExtension(DefaultExtensionDir); });
        }

        private static int RunElevated(string target, Action action)
        {
            try
            {
                // Never let a command line point the elevated process at any other folder.
                if (!FileOps.SamePath(target, DefaultExtensionDir)) return ExitInvalidArguments;
                action();
                return ExitOk;
            }
            catch (RollbackException) { return ExitRollbackFailed; }
            catch (Exception ex)
            {
                if (FileOps.IsAccessDenied(ex)) return ExitAccessDenied;
                if (FileOps.IsSharingViolation(ex)) return ExitFilesInUse;
                if (FileOps.IsDiskFull(ex)) return ExitDiskFull;
                return ExitFailed;
            }
        }

        private bool CanWriteExtensionDir()
        {
            string folder = ExtensionDir;
            while (folder != null && !Directory.Exists(folder)) folder = Path.GetDirectoryName(folder);
            if (folder == null) return false;
            string probe = Path.Combine(folder, ".sc-write-test-" + Guid.NewGuid().ToString("N"));
            try
            {
                using (new FileStream(probe, FileMode.CreateNew, FileAccess.Write, FileShare.None, 1, FileOptions.DeleteOnClose)) { }
                return true;
            }
            catch (UnauthorizedAccessException) { return false; }
            catch (IOException) { return false; }
        }
    }
}
