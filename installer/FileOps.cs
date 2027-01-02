using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;

namespace StudioComposerInstaller
{
    internal sealed class CopyItem
    {
        public string Source;
        public string Relative;
        public long Length;
        public DateTime LastWriteTimeUtc;
    }

    /// <summary>File helpers that never follow junctions when deleting and tolerate long paths.</summary>
    internal static class FileOps
    {
        private const int ErrorAccessDenied = 5;
        private const int ErrorNotSameDevice = 17;
        private const int ErrorSharingViolation = 32;
        private const int ErrorLockViolation = 33;
        private const int ErrorHandleDiskFull = 39;
        private const int ErrorDiskFull = 112;

        public static string Long(string path)
        {
            if (path.Length < 240 || path.StartsWith(@"\\?\", StringComparison.Ordinal)) return path;
            return path.StartsWith(@"\\", StringComparison.Ordinal) ? @"\\?\UNC\" + path.Substring(2) : @"\\?\" + path;
        }

        public static bool SamePath(string a, string b)
        {
            return string.Equals(
                Path.GetFullPath(a).TrimEnd('\\'),
                Path.GetFullPath(b).TrimEnd('\\'),
                StringComparison.OrdinalIgnoreCase);
        }

        private static bool TryGetAttributes(string path, out FileAttributes attributes)
        {
            attributes = 0;
            try
            {
                attributes = File.GetAttributes(Long(path));
                return true;
            }
            catch (FileNotFoundException) { return false; }
            catch (DirectoryNotFoundException) { return false; }
        }

        /// <summary>True for files, folders and links, including links whose target is gone.</summary>
        public static bool Exists(string path)
        {
            FileAttributes attributes;
            return TryGetAttributes(path, out attributes);
        }

        public static bool IsLink(string path)
        {
            FileAttributes attributes;
            return TryGetAttributes(path, out attributes) && (attributes & FileAttributes.ReparsePoint) != 0;
        }

        public static IEnumerable<string> ListDirectories(string folder)
        {
            try { return Directory.GetDirectories(folder); }
            catch (IOException) { return new string[0]; }
            catch (UnauthorizedAccessException) { return new string[0]; }
        }

        public static void Delete(string path, Action onFileDeleted)
        {
            FileAttributes attributes;
            if (!TryGetAttributes(path, out attributes)) return;
            if ((attributes & FileAttributes.ReadOnly) != 0)
                File.SetAttributes(Long(path), attributes & ~FileAttributes.ReadOnly);

            if ((attributes & FileAttributes.Directory) == 0)
            {
                File.Delete(Long(path));
                if (onFileDeleted != null) onFileDeleted();
                return;
            }
            // For a junction this removes only the link; the target is never entered.
            if ((attributes & FileAttributes.ReparsePoint) == 0)
            {
                foreach (FileSystemInfo child in new DirectoryInfo(Long(path)).GetFileSystemInfos())
                    Delete(child.FullName, onFileDeleted);
            }
            for (int attempt = 0; ; attempt++)
            {
                try
                {
                    Directory.Delete(Long(path), false);
                    return;
                }
                catch (IOException)
                {
                    // Explorer or an indexer can hold a deleted child open for a moment.
                    if (attempt >= 4) throw;
                    Thread.Sleep(60);
                }
            }
        }

        public static bool TryDelete(string path)
        {
            try
            {
                Delete(path, null);
                return true;
            }
            catch (IOException) { return false; }
            catch (UnauthorizedAccessException) { return false; }
        }

        public static void TryDeleteIfEmpty(string folder)
        {
            try
            {
                if (Directory.Exists(folder) && !IsLink(folder) && Directory.GetFileSystemEntries(folder).Length == 0)
                    Directory.Delete(folder, false);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        public static void Move(string source, string target)
        {
            FileAttributes attributes = File.GetAttributes(Long(source));
            if ((attributes & FileAttributes.Directory) == 0)
            {
                File.Move(Long(source), Long(target));
                return;
            }
            try
            {
                Directory.Move(Long(source), Long(target));
            }
            catch (IOException ex)
            {
                // Only happens when the user has redirected a data folder to another drive with a junction.
                if (ErrorCode(ex) != ErrorNotSameDevice) throw;
                CopyTree(source, target);
                Delete(source, null);
            }
        }

        /// <summary>Copies a file or folder. Links are refused, so an elevated copy cannot be redirected.</summary>
        public static void CopyTree(string source, string target)
        {
            FileAttributes attributes = File.GetAttributes(Long(source));
            if ((attributes & FileAttributes.ReparsePoint) != 0)
                throw new InstallerException(string.Format("Unexpected link in the package: {0}", source));
            if ((attributes & FileAttributes.Directory) == 0)
            {
                Directory.CreateDirectory(Long(Path.GetDirectoryName(target)));
                File.Copy(Long(source), Long(target), true);
                return;
            }
            Directory.CreateDirectory(Long(target));
            foreach (FileSystemInfo child in new DirectoryInfo(Long(source)).GetFileSystemInfos())
                CopyTree(child.FullName, Path.Combine(target, child.Name));
        }

        /// <summary>Lists the files at path (a file or a folder). Linked subfolders are not followed.</summary>
        public static void Collect(string path, string relative, List<CopyItem> items, CancellationToken ct)
        {
            ct.ThrowIfCancellationRequested();
            FileInfo file = new FileInfo(Long(path));
            if (file.Exists)
            {
                AddItem(file, relative, items);
                return;
            }
            DirectoryInfo folder = new DirectoryInfo(Long(path));
            if (!folder.Exists) return;
            foreach (FileSystemInfo child in folder.GetFileSystemInfos())
            {
                string childRelative = Path.Combine(relative, child.Name);
                FileInfo childFile = child as FileInfo;
                if (childFile != null) AddItem(childFile, childRelative, items);
                else if ((child.Attributes & FileAttributes.ReparsePoint) == 0) Collect(child.FullName, childRelative, items, ct);
            }
        }

        private static void AddItem(FileInfo file, string relative, List<CopyItem> items)
        {
            CopyItem item = new CopyItem();
            item.Source = file.FullName;
            item.Relative = relative;
            item.Length = file.Length;
            item.LastWriteTimeUtc = file.LastWriteTimeUtc;
            items.Add(item);
        }

        public static long DirectorySize(string folder)
        {
            long total = 0;
            try
            {
                foreach (FileSystemInfo child in new DirectoryInfo(Long(folder)).EnumerateFileSystemInfos())
                {
                    FileInfo file = child as FileInfo;
                    if (file != null) total += file.Length;
                    else if ((child.Attributes & FileAttributes.ReparsePoint) == 0) total += DirectorySize(child.FullName);
                }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            return total;
        }

        public static int CountFiles(string folder)
        {
            List<CopyItem> items = new List<CopyItem>();
            Collect(folder, "", items, CancellationToken.None);
            return items.Count;
        }

        public static void TrySetLastWriteTime(string path, DateTime utc)
        {
            try { File.SetLastWriteTimeUtc(Long(path), utc); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            catch (ArgumentException) { }
        }

        private static int ErrorCode(Exception ex)
        {
            return ex.HResult & 0xFFFF;
        }

        // Directory.Move reports "access denied" as a plain IOException, so the type alone is not enough.
        public static bool IsAccessDenied(Exception ex)
        {
            return ex is UnauthorizedAccessException || (ex is IOException && ErrorCode(ex) == ErrorAccessDenied);
        }

        public static bool IsSharingViolation(Exception ex)
        {
            return ex is IOException && (ErrorCode(ex) == ErrorSharingViolation || ErrorCode(ex) == ErrorLockViolation);
        }

        public static bool IsDiskFull(Exception ex)
        {
            return ex is IOException && (ErrorCode(ex) == ErrorDiskFull || ErrorCode(ex) == ErrorHandleDiskFull);
        }
    }
}
