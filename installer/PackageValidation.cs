using System;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading;
using System.Xml;

namespace StudioComposerInstaller
{
    public sealed partial class InstallerCore
    {
        private static void RequireFile(string root, string name)
        {
            string path = ResolveInside(root, name);
            var file = new FileInfo(FileOps.Long(path));
            if (!file.Exists || file.Length == 0) throw new InstallerException("Missing or empty file: " + name);
        }

        private static object ReadMetadata(string path)
        {
            const int limit = 32 * 1024 * 1024;
            if (!File.Exists(path) || new FileInfo(path).Length > limit)
                throw new InstallerException("Missing or oversized metadata: " + Path.GetFileName(path));
            try { return ManagerJson.Parse(File.ReadAllText(path)); }
            catch (Exception ex) { throw new InstallerException("Invalid metadata: " + Path.GetFileName(path), ex); }
        }

        private static void CheckRuntimeFiles(string root)
        {
            foreach (string file in new[] { "client/app.js", "client/styles.css", "jsx/hostscript.jsx",
                "jsx/sc-browser-ppro.jsx", "support_files/SC_Clipboard.exe", "support_files/SC_PProCmd.exe",
                "support_files/pngExport.epr", "support_files/SC Captions Compressed.epr",
                "support_files/SC_ThumbGen.exe", "support_files/SC_ExportMogrt.exe" })
                RequireFile(root, file);
            var xml = new XmlDocument { XmlResolver = null };
            try
            {
                using (var reader = XmlReader.Create(Path.Combine(root, "CSXS/manifest.xml"),
                    new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null }))
                    xml.Load(reader);
            }
            catch (XmlException ex) { throw new InstallerException("Invalid extension manifest.", ex); }
            string version = xml.DocumentElement.GetAttribute("ExtensionBundleVersion");
            if (ParseSemver(version) == null) throw new InstallerException("Invalid extension version.");
            foreach (string tag in new[] { "MainPath", "ScriptPath" })
            {
                XmlNodeList paths = xml.GetElementsByTagName(tag);
                if (paths.Count == 0) throw new InstallerException("Missing " + tag);
                foreach (XmlNode path in paths) RequireFile(root, path.InnerText.Trim());
            }
            string client = Path.Combine(root, "client");
            string stamp = Path.Combine(client, "version.json");
            if (File.Exists(stamp) && ReadString(ReadMetadata(stamp) as Dictionary<string, object>, "version") != version)
                throw new InstallerException("Panel and extension versions disagree.");
            bool app = false;
            string html = File.ReadAllText(Path.Combine(client, "index.html"));
            foreach (Match m in Regex.Matches(html, @"<(?:script|link)\b[^>]*?\s(?:src|href)\s*=\s*[""']([^""']+)[""']", RegexOptions.IgnoreCase))
            {
                string name = m.Groups[1].Value.Split('?', '#')[0];
                RequireFile(client, name);
                if (FileOps.SamePath(ResolveInside(client, name), Path.Combine(client, "app.js"))) app = true;
            }
            if (!app) throw new InstallerException("Panel entry point missing.");
        }

        private static void CheckTree(object[] nodes, Dictionary<string, object> items, HashSet<string> found)
        {
            if (nodes == null) throw new InstallerException("Invalid Asset Pack tree.");
            foreach (object node in nodes)
            {
                var row = node as Dictionary<string, object>;
                object item, children;
                if (row == null) throw new InstallerException("Invalid Asset Pack node.");
                if (row.TryGetValue("children", out children)) CheckTree(children as object[], items, found);
                if (!row.TryGetValue("item", out item) || item == null) continue;
                string id = ReadString(item as Dictionary<string, object>, "id");
                if (id == null || !items.ContainsKey(id)) throw new InstallerException("Unknown Asset Pack item.");
                found.Add(id);
            }
        }

        internal void ValidatePack(string payload, CancellationToken ct)
        {
            string staged = Path.Combine(payload, AssetPackName, "Library");
            string tree = Path.Combine(payload, TreeFileName);
            bool libraryChanged = Directory.Exists(staged);
            string sounds = Path.Combine(payload, SoundsName);
            bool hasSounds = Directory.Exists(sounds);
            if (hasSounds && CountWavFiles(sounds) == 0) throw new InstallerException("Empty sound pack.");
            if (!libraryChanged && !File.Exists(tree))
            {
                if (hasSounds || Directory.Exists(Path.Combine(payload, AssetPackName, "Previews"))) return;
                throw new InstallerException("No usable Asset Pack files.");
            }
            string library = libraryChanged ? staged : Path.Combine(AssetPackDir, "Library");
            var manifest = ReadMetadata(Path.Combine(library, "manifest.json")) as Dictionary<string, object>;
            object value;
            var items = manifest != null && manifest.TryGetValue("items", out value) ? value as Dictionary<string, object> : null;
            if (items == null || items.Count == 0) throw new InstallerException("Invalid Asset Pack manifest.");
            foreach (var entry in items.Values)
            {
                ct.ThrowIfCancellationRequested();
                var item = entry as Dictionary<string, object>;
                string file = ReadString(item, "file") ?? ReadString(item, "atlas");
                if (file == null) throw new InstallerException("Missing Asset Pack file reference.");
                RequireFile(library, file);
            }
            var found = new HashSet<string>();
            CheckTree(ReadMetadata(File.Exists(tree) ? tree : Path.Combine(LocalDataDir, TreeFileName)) as object[], items, found);
            if (found.Count != items.Count) throw new InstallerException("Incomplete Asset Pack tree.");
        }
    }
}
