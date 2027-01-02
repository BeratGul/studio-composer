using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Threading;

namespace StudioComposerInstaller
{
    public sealed partial class InstallerCore
    {

        // ------------------------------------------------------------------ Shared steps

        /// <summary>
        /// Moves each unit out of liveRoot into backupRoot and, when fromRoot is given, moves its
        /// replacement in. Any failure puts everything back.
        /// </summary>
        private static void Swap(IList<string> units, string fromRoot, string liveRoot, string backupRoot)
        {
            List<string> backedUp = new List<string>();
            List<string> placed = new List<string>();
            try
            {
                foreach (string unit in units)
                {
                    string live = Path.Combine(liveRoot, unit);
                    if (FileOps.Exists(live))
                    {
                        string backup = Path.Combine(backupRoot, unit);
                        Directory.CreateDirectory(Path.GetDirectoryName(backup));
                        FileOps.Move(live, backup);
                        backedUp.Add(unit);
                    }
                    if (fromRoot != null)
                    {
                        Directory.CreateDirectory(Path.GetDirectoryName(live));
                        placed.Add(unit);
                        FileOps.Move(Path.Combine(fromRoot, unit), live);
                    }
                }
            }
            catch (Exception failure)
            {
                try
                {
                    foreach (string unit in placed) FileOps.Delete(Path.Combine(liveRoot, unit), null);
                    foreach (string unit in backedUp) FileOps.Move(Path.Combine(backupRoot, unit), Path.Combine(liveRoot, unit));
                }
                catch (Exception)
                {
                    throw new RollbackException(string.Format(
                        "The change failed part way. The previous files are in {0}.", backupRoot), failure);
                }
                throw;
            }
        }

        private static readonly HashSet<string> ActiveWork = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        internal string CreateWorkDir()
        {
            string work = Path.Combine(stagingRoot, Guid.NewGuid().ToString("N").Substring(0, 8));
            lock (ActiveWork)
            {
                Directory.CreateDirectory(work);
                ActiveWork.Add(work);
            }
            try { File.SetAttributes(stagingRoot, File.GetAttributes(stagingRoot) | FileAttributes.Hidden); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            return work;
        }

        internal void RemoveWorkDir(string work)
        {
            lock (ActiveWork) ActiveWork.Remove(work);
            // Once an operation has finished its backup is only rubbish. Renaming it lets
            // CleanStaleWork tell it apart from a backup left by a crash.
            string backup = Path.Combine(work, "backup");
            try { if (Directory.Exists(backup)) Directory.Move(backup, Path.Combine(work, "trash")); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            FileOps.TryDelete(work);
            FileOps.TryDeleteIfEmpty(stagingRoot);
            FileOps.TryDeleteIfEmpty(LocalDataDir);
        }

        /// <summary>Removes staging left by an interrupted run, except backups that may be the only copy.</summary>
        public void CleanStaleWork()
        {
            if (!Directory.Exists(stagingRoot)) return;
            foreach (string work in FileOps.ListDirectories(stagingRoot))
            {
                lock (ActiveWork)
                {
                    if (!ActiveWork.Contains(work) && !Directory.Exists(Path.Combine(work, "backup"))) FileOps.TryDelete(work);
                }
            }
            FileOps.TryDeleteIfEmpty(stagingRoot);
        }

        private static string NormalizeEntryName(string name)
        {
            name = name.Replace('\\', '/');
            while (name.StartsWith("./", StringComparison.Ordinal)) name = name.Substring(2);
            return name;
        }

        /// <param name="map">Returns the destination relative path for an entry, or null to skip it.</param>
        private static void ExtractZip(ZipArchive zip, string destination, Func<string, string> map,
            IProgress<OpProgress> progress, CancellationToken ct)
        {
            List<KeyValuePair<ZipArchiveEntry, string>> files = new List<KeyValuePair<ZipArchiveEntry, string>>();
            long total = 0;
            foreach (ZipArchiveEntry entry in zip.Entries)
            {
                string name = NormalizeEntryName(entry.FullName);
                if (name.EndsWith("/", StringComparison.Ordinal)) continue;
                string relative = map(name);
                if (relative == null) continue;
                // Every path is checked before the first byte is written.
                files.Add(new KeyValuePair<ZipArchiveEntry, string>(entry, ResolveInside(destination, relative)));
                total += entry.Length;
            }
            EnsureFreeSpace(destination, total);

            ProgressMeter meter = new ProgressMeter(progress, "Extracting", total);
            byte[] buffer = new byte[BufferSize];
            foreach (KeyValuePair<ZipArchiveEntry, string> file in files)
            {
                ct.ThrowIfCancellationRequested();
                using (Stream input = file.Key.Open()) WriteFile(input, file.Value, buffer, meter, ct);
                FileOps.TrySetLastWriteTime(file.Value, file.Key.LastWriteTime.UtcDateTime);
            }
        }

        /// <summary>Zip Slip guard: resolves a relative path and refuses anything that leaves the folder.</summary>
        internal static string ResolveInside(string folder, string relative)
        {
            string root = Path.GetFullPath(folder).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            string full = null;
            try
            {
                // A colon would address a drive or an alternate data stream.
                if (relative.IndexOf(':') < 0) full = Path.GetFullPath(Path.Combine(root, relative.Replace('/', '\\')));
            }
            catch (ArgumentException) { }
            catch (NotSupportedException) { }
            if (full == null || !full.StartsWith(root, StringComparison.OrdinalIgnoreCase))
                throw new InstallerException(string.Format("The ZIP file contains an unsafe path and was not installed: {0}", relative));
            return full;
        }

        private static void CopyItems(List<CopyItem> items, string destination, string verb,
            IProgress<OpProgress> progress, CancellationToken ct)
        {
            long total = 0;
            foreach (CopyItem item in items) total += item.Length;
            EnsureFreeSpace(destination, total);

            ProgressMeter meter = new ProgressMeter(progress, verb, total);
            byte[] buffer = new byte[BufferSize];
            foreach (CopyItem item in items)
            {
                ct.ThrowIfCancellationRequested();
                string target = Path.Combine(destination, item.Relative);
                using (FileStream input = new FileStream(FileOps.Long(item.Source), FileMode.Open, FileAccess.Read, FileShare.Read))
                    WriteFile(input, target, buffer, meter, ct);
                FileOps.TrySetLastWriteTime(target, item.LastWriteTimeUtc);
            }
        }

        private static void WriteFile(Stream input, string target, byte[] buffer, ProgressMeter meter, CancellationToken ct)
        {
            Directory.CreateDirectory(FileOps.Long(Path.GetDirectoryName(target)));
            using (FileStream output = new FileStream(FileOps.Long(target), FileMode.Create, FileAccess.Write, FileShare.None))
            {
                int read;
                while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
                {
                    ct.ThrowIfCancellationRequested();
                    output.Write(buffer, 0, read);
                    meter.Add(read);
                }
            }
        }

        private static void EnsureFreeSpace(string path, long needed)
        {
            long available;
            string root = Path.GetPathRoot(Path.GetFullPath(path));
            try { available = new DriveInfo(root).AvailableFreeSpace; }
            catch (ArgumentException) { return; }
            catch (IOException) { return; }
            catch (UnauthorizedAccessException) { return; }
            if (available < needed)
                throw new InstallerException(string.Format("Not enough space on {0} {1} needed, {2} free.",
                    root.TrimEnd('\\'), FormatBytes(needed), FormatBytes(available)));
        }
    }
}
