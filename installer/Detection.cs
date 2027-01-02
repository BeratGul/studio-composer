using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text.RegularExpressions;
using System.Xml;
using Microsoft.Win32;

namespace StudioComposerInstaller
{
    public sealed partial class InstallerCore
    {

        // ------------------------------------------------------------------ Detection

        public InstallerState DetectState()
        {
            InstallerState state = new InstallerState();

            string manifest = Path.Combine(ExtensionDir, @"CSXS\manifest.xml");
            if (File.Exists(manifest) || File.Exists(Path.Combine(ExtensionDir, @"client\index.html")))
            {
                try { ValidateExtension(ExtensionDir); state.ExtensionInstalled = true; }
                catch (InstallerException) { state.ExtensionNeedsRepair = true; }
            }
            if (state.ExtensionInstalled)
            {
                string bundleId;
                string version;
                if (TryReadManifest(manifest, out bundleId, out version)) state.ExtensionVersion = version;
                ReadLocalBuildInfo(ExtensionDir, state);
            }
            state.ExtensionIsRepo = FileOps.Exists(Path.Combine(ExtensionDir, ".git"));
            if (state.ExtensionInstalled && state.ExtensionIsRepo)
            {
                string headCommit = ReadGitHeadCommit(ExtensionDir);
                if (!string.IsNullOrEmpty(headCommit)) state.ExtensionCommit = headCommit;
            }
            state.CsxsDebugEnabled = IsCsxsDebugEnabled();

            string packManifest = Path.Combine(AssetPackDir, @"Library\manifest.json");
            state.AssetPackInstalled = File.Exists(packManifest) && File.Exists(Path.Combine(LocalDataDir, TreeFileName));
            if (state.AssetPackInstalled)
            {
                state.AssetPackItemCount = CountManifestItems(packManifest);
                state.AssetPackInstalled = state.AssetPackItemCount > 0;
            }
            state.EssentialSoundsWavCount = CountWavFiles(SoundsDir);
            return state;
        }

        /// <summary>Total size of the pack on disk. Walks every file, so call it off the UI thread.</summary>
        public long MeasureAssetPack()
        {
            long total = FileOps.DirectorySize(AssetPackDir) + FileOps.DirectorySize(SoundsDir);
            FileInfo tree = new FileInfo(Path.Combine(LocalDataDir, TreeFileName));
            return tree.Exists ? total + tree.Length : total;
        }

        public static IList<string> GetRunningHosts()
        {
            List<string> hosts = new List<string>();
            foreach (Process process in Process.GetProcesses())
            {
                using (process)
                {
                    string name = process.ProcessName;
                    string host = null;
                    if (name.StartsWith("Adobe Premiere", StringComparison.OrdinalIgnoreCase)
                        && name.IndexOf("Elements", StringComparison.OrdinalIgnoreCase) < 0) host = "Adobe Premiere Pro";
                    else if (name.StartsWith("AfterFX", StringComparison.OrdinalIgnoreCase)) host = "Adobe After Effects";
                    if (host != null && !hosts.Contains(host)) hosts.Add(host);
                }
            }
            return hosts;
        }

        public static bool IsCsxsDebugEnabled()
        {
            foreach (string path in CsxsKeys)
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(path))
                {
                    if (key == null || !"1".Equals(key.GetValue("PlayerDebugMode") as string)) return false;
                }
            }
            return true;
        }

        /// <summary>Per-user setting, so it must only ever run in the non-elevated process.</summary>
        public static void EnableCsxsDebugMode()
        {
            foreach (string path in CsxsKeys)
            {
                using (RegistryKey key = Registry.CurrentUser.CreateSubKey(path))
                {
                    if (key == null) throw new InstallerException("Could not write the CSXS debug setting to the registry.");
                    key.SetValue("PlayerDebugMode", "1", RegistryValueKind.String);
                }
            }
        }

        /// <param name="excludeInstalledLocation">Skip the installed folder itself, which cannot be its own update source.</param>
        public PackageSource DetectExtensionSource(bool excludeInstalledLocation)
        {
            string zip = Path.Combine(exeDir, "StudioComposer.zip");
            if (File.Exists(zip)) return new PackageSource(SourceKind.Zip, zip, null);

            List<string> candidates = new List<string>();
            candidates.Add(Path.Combine(exeDir, "StudioComposer"));
            candidates.Add(Path.Combine(exeDir, ExtensionId));
            candidates.Add(exeDir);
            candidates.AddRange(FileOps.ListDirectories(exeDir));
            string parent = Path.GetDirectoryName(exeDir);
            if (parent != null) candidates.Add(parent);

            foreach (string candidate in candidates)
            {
                if (!IsExtensionFolder(candidate)) continue;
                if (excludeInstalledLocation && FileOps.SamePath(candidate, ExtensionDir)) continue;
                return new PackageSource(SourceKind.Folder, candidate, null);
            }
            return remoteExtension;
        }

        public PackageSource DetectAssetPackSource()
        {
            foreach (string name in new string[] { "AssetPack.zip", "StudioComposer_AssetPack.zip" })
            {
                string zip = Path.Combine(exeDir, name);
                if (File.Exists(zip)) return new PackageSource(SourceKind.Zip, zip, null);
            }
            string folder = Path.Combine(exeDir, AssetPackName);
            if (!FileOps.SamePath(folder, AssetPackDir) && FindPackFolder(folder) != null)
                return new PackageSource(SourceKind.Folder, folder, null);
            return remoteAssetPack;
        }

        internal static bool IsValidSha256(string value)
        {
            return value != null && Regex.IsMatch(value, @"\A[0-9a-fA-F]{64}\z");
        }

        private static PackageSource ReadRemoteSource(Dictionary<string, object> config, string urlKey, string hashKey)
        {
            object url;
            object hash;
            config.TryGetValue(urlKey, out url);
            config.TryGetValue(hashKey, out hash);
            string address = url as string;
            if (url == null && hash == null) return null;
            if (string.IsNullOrWhiteSpace(address) || !IsValidSha256(hash as string)) throw new FormatException(urlKey + " requires a URL and SHA-256.");
            if (ParseHttpUrl(address) == null) throw new FormatException(urlKey + " is not an HTTP or HTTPS address");
            string sha256 = hash as string;
            return new PackageSource(SourceKind.Url, address.Trim(), string.IsNullOrWhiteSpace(sha256) ? null : sha256.Trim());
        }

        private static bool IsExtensionFolder(string folder)
        {
            string manifest = Path.Combine(folder, @"CSXS\manifest.xml");
            if (!File.Exists(manifest) || !File.Exists(Path.Combine(folder, @"client\index.html"))) return false;
            string bundleId;
            string version;
            return TryReadManifest(manifest, out bundleId, out version)
                && string.Equals(bundleId, ExtensionId, StringComparison.OrdinalIgnoreCase);
        }

        private static bool TryReadManifest(string path, out string bundleId, out string version)
        {
            bundleId = null;
            version = null;
            XmlReaderSettings settings = new XmlReaderSettings();
            settings.DtdProcessing = DtdProcessing.Prohibit;
            settings.XmlResolver = null;
            try
            {
                using (FileStream stream = File.OpenRead(path))
                using (XmlReader reader = XmlReader.Create(stream, settings))
                {
                    reader.MoveToContent();
                    bundleId = reader.GetAttribute("ExtensionBundleId");
                    version = reader.GetAttribute("ExtensionBundleVersion");
                }
                return bundleId != null;
            }
            catch (XmlException) { return false; }
            catch (IOException) { return false; }
            catch (UnauthorizedAccessException) { return false; }
        }

        /// <summary>
        /// Counts the direct children of the root "items" object (or array) without building
        /// the whole document in memory. JSON structure is ASCII, so scanning UTF-8 bytes is safe.
        /// </summary>
        internal static int CountManifestItems(string path)
        {
            const int MaxKeyLength = 16;
            try
            {
                using (FileStream stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite, 65536))
                {
                    byte[] buffer = new byte[65536];
                    char[] key = new char[MaxKeyLength];
                    int keyLength = 0;
                    int depth = 0;
                    int separators = 0;
                    bool inString = false;
                    bool escaped = false;
                    bool itemsIsNext = false;
                    bool inItems = false;
                    bool hasContent = false;
                    int read;
                    while ((read = stream.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        for (int i = 0; i < read; i++)
                        {
                            char c = (char)buffer[i];
                            if (inString)
                            {
                                if (escaped) escaped = false;
                                else if (c == '\\') escaped = true;
                                else if (c == '"') inString = false;
                                else if (depth == 1)
                                {
                                    if (keyLength < MaxKeyLength) key[keyLength] = c;
                                    keyLength++;
                                }
                                continue;
                            }
                            if (c == ' ' || c == '\t' || c == '\r' || c == '\n') continue;
                            if (inItems && c != ']' && c != '}') hasContent = true;
                            switch (c)
                            {
                                case '"':
                                    inString = true;
                                    if (depth == 1) keyLength = 0;
                                    break;
                                case ':':
                                    if (depth == 1) itemsIsNext = keyLength == 5 && new string(key, 0, 5) == "items";
                                    break;
                                case ',':
                                    if (inItems && depth == 2) separators++;
                                    break;
                                case '{':
                                case '[':
                                    depth++;
                                    if (depth == 2 && itemsIsNext)
                                    {
                                        inItems = true;
                                        itemsIsNext = false;
                                    }
                                    break;
                                case '}':
                                case ']':
                                    depth--;
                                    if (inItems && depth == 1)
                                        return hasContent ? separators + 1 : 0;
                                    break;
                            }
                        }
                    }
                }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            return 0;
        }

        private static int CountWavFiles(string folder)
        {
            if (!Directory.Exists(folder)) return 0;
            int count = 0;
            try
            {
                foreach (string file in Directory.EnumerateFiles(folder, "*.wav", SearchOption.AllDirectories)) count++;
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            return count;
        }
    }
}
