using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Threading;

namespace StudioComposerInstaller
{
    public sealed partial class InstallerCore
    {
        private const string InventoryName = ".pack-inventory";
        public string RecoveryMessage { get; private set; }
        internal string CacheDir { get { return Path.Combine(LocalDataDir, ".pack-downloads"); } }
        private static readonly object CacheLock = new object();

        internal void ClearPackCache()
        {
            lock (CacheLock)
                if (FileOps.Exists(CacheDir)) FileOps.Delete(CacheDir, null);
        }

        private static string Digest(string path)
        {
            using (var sha = SHA256.Create())
            using (var input = File.OpenRead(FileOps.Long(path)))
                return BitConverter.ToString(sha.ComputeHash(input)).Replace("-", "");
        }

        private static Dictionary<string,string> Inventory(string root)
        {
            var result = new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
            string path = Path.Combine(root, InventoryName);
            if (File.Exists(path) && !FileOps.IsLink(path))
                foreach (string line in File.ReadLines(path))
                    if (line.Length > 65 && line[64] == '\t' && IsValidSha256(line.Substring(0, 64)))
                        result[line.Substring(65)] = line.Substring(0, 64);
            return result;
        }

        private void StageInventory(List<string> units, string payload, CancellationToken ct)
        {
            var known = Inventory(LocalDataDir);
            foreach (string unit in units)
            {
                foreach (string path in new List<string>(known.Keys))
                    if (path.Equals(unit, StringComparison.OrdinalIgnoreCase) ||
                        path.StartsWith(unit + "\\", StringComparison.OrdinalIgnoreCase)) known.Remove(path);
                var files = new List<CopyItem>();
                FileOps.Collect(Path.Combine(payload, unit), unit, files, ct);
                foreach (var file in files)
                {
                    ct.ThrowIfCancellationRequested();
                    known[file.Relative] = Digest(file.Source);
                }
            }
            using (var writer = new StreamWriter(Path.Combine(payload, InventoryName)))
                foreach (var entry in known) writer.WriteLine(entry.Value + "\t" + entry.Key);
            units.Add(InventoryName);
        }

        // Walk actual directory entries, never paths supplied by the inventory.
        private static void PruneKnown(DirectoryInfo folder, string relative, Dictionary<string,string> known)
        {
            foreach (var child in folder.GetFileSystemInfos())
            {
                if ((child.Attributes & FileAttributes.ReparsePoint) != 0) continue;
                string name = Path.Combine(relative, child.Name);
                var sub = child as DirectoryInfo;
                string digest;
                if (sub != null) PruneKnown(sub, name, known);
                else if (name == InventoryName || (known.TryGetValue(name, out digest) && digest == Digest(child.FullName)))
                    child.Delete();
            }
            FileOps.TryDeleteIfEmpty(folder.FullName);
        }

        private void CommitPack(List<string> units, string payload, string work)
        {
            RecoveryMessage = null;
            string backup = Path.Combine(work, "backup");
            Swap(units, payload, LocalDataDir, backup);
            if (!Directory.Exists(backup)) return;
            // Move the whole backup out of disposable staging before pruning.
            // Missing inventory (legacy install) means preserve everything.
            string root = Path.Combine(LocalDataDir, "Pack Recovery");
            string saved = Path.Combine(root, Path.GetFileName(work));
            bool moved = false;
            try
            {
                Directory.CreateDirectory(root);
                Directory.Move(backup, saved);
                moved = true;
                PruneKnown(new DirectoryInfo(FileOps.Long(saved)), "", Inventory(saved));
                FileOps.TryDeleteIfEmpty(root);
            }
            catch (Exception ex)
            {
                if (!moved)
                    throw new RollbackException("Pack changed. Previous files remain in " + backup, ex);
                RecoveryMessage = "Pack changed. Check preserved files in " + saved;
                return;
            }
            if (Directory.Exists(saved)) RecoveryMessage = "Pack changed. Previous files saved in " + saved;
        }
    }
}
