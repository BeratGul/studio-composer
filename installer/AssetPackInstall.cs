using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Threading;

namespace StudioComposerInstaller
{
    public sealed partial class InstallerCore
    {

        // ------------------------------------------------------------------ Asset Pack

        public void InstallAssetPack(PackageSource source, IProgress<OpProgress> progress, CancellationToken ct)
        {
            string work = CreateWorkDir();
            bool keepWork = false;
            try
            {
                string payload = Path.Combine(work, "payload");
                if (source.Kind == SourceKind.Folder) StagePackFolder(source.Location, payload, progress, ct);
                else if (object.ReferenceEquals(source, BuiltInAssetPack))
                    StagePackZip(DownloadAssetPack(work, progress, ct), payload, progress, ct);
                else StagePackZip(ObtainZip(source, work, progress, ct), payload, progress, ct);
                ct.ThrowIfCancellationRequested();

                Report(progress, -1, "Checking pack files...", true);
                ValidatePack(payload, ct);
                // Swap AssetPack one child at a time so a package with only Library keeps existing Previews.
                List<string> units = new List<string>();
                string stagedPack = Path.Combine(payload, AssetPackName);
                if (Directory.Exists(stagedPack))
                {
                    foreach (string child in Directory.GetFileSystemEntries(stagedPack))
                        units.Add(Path.Combine(AssetPackName, Path.GetFileName(child)));
                }
                if (Directory.Exists(Path.Combine(payload, SoundsName))) units.Add(SoundsName);
                if (File.Exists(Path.Combine(payload, TreeFileName))) units.Add(TreeFileName);

                StageInventory(units, payload, ct);
                ct.ThrowIfCancellationRequested();
                Report(progress, -1, "Finishing...", false);
                CommitPack(units, payload, work);
                CreateStarterPackJunction();
            }
            catch (RollbackException)
            {
                keepWork = true;
                throw;
            }
            finally
            {
                if (!keepWork) RemoveWorkDir(work);
                else lock (ActiveWork) ActiveWork.Remove(work);
            }
        }

        public void UninstallAssetPack(IProgress<OpProgress> progress)
        {
            Report(progress, -1, "Removing files...", false);
            string work = CreateWorkDir();
            bool keepWork = false;
            try
            {
                List<string> units = new List<string>();
                foreach (string name in new string[] { TreeFileName, AssetPackName, SoundsName, InventoryName })
                {
                    if (FileOps.Exists(Path.Combine(LocalDataDir, name))) units.Add(name);
                }
                // Renaming everything out first means a locked file aborts before anything is deleted.
                CommitPack(units, null, work);
                ClearPackCache();

                string junction = Path.Combine(LocalDataDir, StarterPackName);
                if (FileOps.IsLink(junction)) FileOps.Delete(junction, null);
            }
            catch (RollbackException)
            {
                keepWork = true;
                throw;
            }
            finally
            {
                if (!keepWork) RemoveWorkDir(work);
                else lock (ActiveWork) ActiveWork.Remove(work);
            }
        }

        private sealed class PackLayout
        {
            /// <summary>Folder path or ZIP prefix whose children belong in AssetPack.</summary>
            public string Pack;
            /// <summary>True when Library and Previews sit beside unrelated files, so only those two are taken.</summary>
            public bool PackIsBare;
            public string Tree;
            public string Sounds;

            public bool IsEmpty
            {
                get { return Pack == null && Tree == null && Sounds == null; }
            }
        }

        private static PackLayout FindPackFolder(string folder)
        {
            if (!Directory.Exists(folder)) return null;
            PackLayout layout = ReadPackFolder(folder);
            if (layout == null)
            {
                foreach (string child in FileOps.ListDirectories(folder))
                {
                    layout = ReadPackFolder(child);
                    if (layout != null) break;
                }
            }
            return layout;
        }

        private static PackLayout ReadPackFolder(string folder)
        {
            PackLayout layout = new PackLayout();
            string nested = Path.Combine(folder, AssetPackName);
            if (Directory.Exists(Path.Combine(nested, "Library")) || Directory.Exists(Path.Combine(nested, "Previews")))
            {
                layout.Pack = nested;
            }
            else if (File.Exists(Path.Combine(folder, @"Library\manifest.json")))
            {
                layout.Pack = folder;
                layout.PackIsBare = true;
            }
            ReadPackSiblings(folder, layout);

            // The AssetPack folder itself was chosen: its tree file and sounds normally sit beside it.
            string parent = Path.GetDirectoryName(Path.GetFullPath(folder).TrimEnd('\\'));
            if (layout.PackIsBare && parent != null
                && string.Equals(Path.GetFileName(folder.TrimEnd('\\')), AssetPackName, StringComparison.OrdinalIgnoreCase))
            {
                ReadPackSiblings(parent, layout);
            }
            return layout.IsEmpty ? null : layout;
        }

        private static void ReadPackSiblings(string folder, PackLayout layout)
        {
            string tree = Path.Combine(folder, TreeFileName);
            string sounds = Path.Combine(folder, SoundsName);
            if (layout.Tree == null && File.Exists(tree)) layout.Tree = tree;
            if (layout.Sounds == null && Directory.Exists(sounds)) layout.Sounds = sounds;
        }

        private void StagePackFolder(string folder, string payload, IProgress<OpProgress> progress, CancellationToken ct)
        {
            PackLayout layout = FindPackFolder(folder);
            if (layout == null) throw new InstallerException("That folder does not contain the Studio Composer Asset Pack.");
            if ((layout.Pack != null && FileOps.SamePath(layout.Pack, AssetPackDir))
                || (layout.Sounds != null && FileOps.SamePath(layout.Sounds, SoundsDir)))
                throw new InstallerException("That folder is the installed Asset Pack itself. Choose a different copy to install from.");

            Report(progress, -1, "Reading files...", true);
            List<CopyItem> items = new List<CopyItem>();
            if (layout.Pack != null)
            {
                if (layout.PackIsBare)
                {
                    FileOps.Collect(Path.Combine(layout.Pack, "Library"), AssetPackName + @"\Library", items, ct);
                    FileOps.Collect(Path.Combine(layout.Pack, "Previews"), AssetPackName + @"\Previews", items, ct);
                }
                else FileOps.Collect(layout.Pack, AssetPackName, items, ct);
            }
            if (layout.Sounds != null) FileOps.Collect(layout.Sounds, SoundsName, items, ct);
            if (layout.Tree != null) FileOps.Collect(layout.Tree, TreeFileName, items, ct);
            CopyItems(items, payload, "Copying", progress, ct);
        }

        private static void StagePackZip(string zipPath, string payload, IProgress<OpProgress> progress, CancellationToken ct)
        {
            Report(progress, -1, "Reading archive...", true);
            using (ZipArchive zip = ZipFile.OpenRead(zipPath))
            {
                List<string> names = new List<string>();
                List<string> prefixes = new List<string>();
                prefixes.Add("");
                HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (ZipArchiveEntry entry in zip.Entries)
                {
                    string name = NormalizeEntryName(entry.FullName);
                    names.Add(name);
                    int slash = name.IndexOf('/');
                    if (slash > 0 && seen.Add(name.Substring(0, slash + 1))) prefixes.Add(name.Substring(0, slash + 1));
                }

                PackLayout layout = null;
                foreach (string prefix in prefixes)
                {
                    layout = ReadPackNames(names, prefix);
                    if (!layout.IsEmpty) break;
                }
                if (layout.IsEmpty) throw new InstallerException("That ZIP file does not contain the Studio Composer Asset Pack.");

                ExtractZip(zip, payload, delegate(string name)
                {
                    if (layout.Tree != null && string.Equals(name, layout.Tree, StringComparison.OrdinalIgnoreCase)) return TreeFileName;
                    if (layout.Sounds != null && name.StartsWith(layout.Sounds, StringComparison.OrdinalIgnoreCase))
                        return SoundsName + "/" + name.Substring(layout.Sounds.Length);
                    if (layout.Pack != null && name.StartsWith(layout.Pack, StringComparison.OrdinalIgnoreCase))
                    {
                        string relative = name.Substring(layout.Pack.Length);
                        if (!layout.PackIsBare
                            || relative.StartsWith("Library/", StringComparison.OrdinalIgnoreCase)
                            || relative.StartsWith("Previews/", StringComparison.OrdinalIgnoreCase))
                            return AssetPackName + "/" + relative;
                    }
                    return null;
                }, progress, ct);
            }
        }

        private static PackLayout ReadPackNames(List<string> names, string prefix)
        {
            const StringComparison Ignore = StringComparison.OrdinalIgnoreCase;
            PackLayout layout = new PackLayout();
            foreach (string name in names)
            {
                if (!name.StartsWith(prefix, Ignore)) continue;
                string relative = name.Substring(prefix.Length);
                // Requiring Library or Previews keeps a wrapper that is also called AssetPack from matching.
                if (relative.StartsWith("AssetPack/Library/", Ignore) || relative.StartsWith("AssetPack/Previews/", Ignore))
                {
                    layout.Pack = prefix + "AssetPack/";
                    layout.PackIsBare = false;
                }
                else if (layout.Pack == null && string.Equals(relative, "Library/manifest.json", Ignore))
                {
                    layout.Pack = prefix;
                    layout.PackIsBare = true;
                }
                else if (string.Equals(relative, TreeFileName, Ignore)) layout.Tree = name;
                else if (relative.StartsWith(SoundsName + "/", Ignore)) layout.Sounds = prefix + SoundsName + "/";
            }
            return layout;
        }

        // Existing projects reference StarterPack\..., so keep that name working (see client\assetStorageManager.js).
        private void CreateStarterPackJunction()
        {
            string junction = Path.Combine(LocalDataDir, StarterPackName);
            if (!Directory.Exists(AssetPackDir) || FileOps.Exists(junction)) return;
            ProcessStartInfo info = new ProcessStartInfo(
                Path.Combine(Environment.SystemDirectory, "cmd.exe"),
                string.Format("/c mklink /J \"{0}\" \"{1}\"", junction, AssetPackDir));
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            using (Process process = Process.Start(info)) process.WaitForExit();
            // Best effort: the extension creates the same junction itself on its next start.
        }
    }
}
