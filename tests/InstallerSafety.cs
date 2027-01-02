using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using StudioComposerInstaller;

// Link against the real installer core. Only a loopback fixture and temporary folders are used.
internal static class InstallerSafety
{
    static int failures;
    static readonly byte[] Zip = Convert.FromBase64String("UEsFBgAAAAAAAAAAAAAAAAAAAAAAAA==");
    static void Check(bool success, string name)
    {
        Console.WriteLine((success ? "PASS " : "FAIL ") + name);
        if (!success) failures++;
    }

    static void DownloadTest(string dir, string hash, bool expected, string name, string mime = "application/zip")
    {
        var server = new TcpListener(IPAddress.Loopback, 0);
        server.Start();
        string url = "http://127.0.0.1:" + ((IPEndPoint)server.LocalEndpoint).Port + "/sample.zip";
        string dest = Path.Combine(dir, name + ".zip");
        var serve = Task.Run(delegate {
            try {
                using (var connection = server.AcceptTcpClient())
                using (var stream = connection.GetStream())
                {
                    stream.ReadTimeout = 3000;
                    var reader = new StreamReader(stream);
                    while (!String.IsNullOrEmpty(reader.ReadLine())) {}
                    byte[] b = Encoding.ASCII.GetBytes("HTTP/1.1 200 OK\r\nContent-Type: " + mime + "\r\nContent-Length: " + Zip.Length + "\r\nConnection: close\r\n\r\n");
                    stream.Write(b, 0, b.Length);
                    stream.Write(Zip, 0, Zip.Length);
                }
            } catch (SocketException) {} catch (ObjectDisposedException) {} catch (InvalidOperationException) {}
        });
        bool ok = false;
        try {
            using (var cancel = new CancellationTokenSource(5000))
            {
                var source = new PackageSource(SourceKind.Url, url, hash);
                typeof(InstallerCore).GetMethod("Download", BindingFlags.NonPublic | BindingFlags.Static)
                    .Invoke(null, new object[] { source, dest, null, cancel.Token });
                ok = true;
            }
        } catch (TargetInvocationException ex) {
            if (!(ex.InnerException is InstallerException)) throw;
            if (expected) Console.WriteLine(ex.InnerException.Message);
        } finally { server.Stop(); serve.Wait(5000); }
        bool invalid = hash == null || hash.Length != 64;
        Check(ok == expected && (!ok || Convert.ToBase64String(File.ReadAllBytes(dest)) == Convert.ToBase64String(Zip))
            && (!invalid || !File.Exists(dest)), name);
    }

    static void BuildAndDownloadMetadata(string dir)
    {
        string head = new string('a', 40);
        string prev = new string('b', 40);
        string repo = Path.Combine(dir, "metadata");
        Directory.CreateDirectory(Path.Combine(repo, "client"));
        Directory.CreateDirectory(Path.Combine(repo, @".git\logs"));
        Directory.CreateDirectory(Path.Combine(repo, @".git\refs\heads"));
        File.WriteAllText(Path.Combine(repo, @"client\version.json"),
            "{\"version\":\"2.3.4\",\"commit\":\"" + head + "\",\"builtAt\":\"2026-01-05T00:00:00Z\"}");
        var state = new InstallerState();
        typeof(InstallerCore).GetMethod("ReadLocalBuildInfo", BindingFlags.Static | BindingFlags.NonPublic)
            .Invoke(null, new object[] {repo, state});
        Check(state.ExtensionVersion == "2.3.4" && state.ExtensionCommit == head &&
            state.ExtensionBuiltAt == "2026-01-05T00:00:00Z", "packaged version and timestamp");
        string gitHead = Path.Combine(repo, @".git\HEAD");
        File.WriteAllText(gitHead, "ref: refs/heads/main\n");
        File.WriteAllText(Path.Combine(repo, @".git\refs\heads\main"), head);
        Check(InstallerCore.ReadGitHeadCommit(repo) == head, "installer resolves a named branch");
        File.WriteAllText(gitHead, prev);
        Check(InstallerCore.ReadGitHeadCommit(repo) == prev, "installer resolves detached HEAD");
        File.WriteAllText(Path.Combine(repo, @".git\logs\HEAD"), prev + " " + head + " test\n");
        Check(InstallerCore.GitLogContainsCommit(repo, prev) &&
            !InstallerCore.GitLogContainsCommit(repo, new string('d', 40)), "installer checks local commit history");

        Check(InstallerCore.DefaultAssetPackUrl == "https://github.com/BeratGul/studio-composer/releases/download/assets-v1.0/asset-pack.json", "separate GitHub asset release");
        const string release = "https://github.com/BeratGul/studio-composer/releases/latest/download/";
        Check(InstallerCore.DefaultExtensionUrl == release + "StudioComposer.zip", "GitHub release ZIP");
        Check(InstallerCore.DefaultRemoteManifestUrl == release + "update-manifest.json", "GitHub release manifest");
    }

    static void RecoveryTest(string dir, bool remove)
    {
        string target = Path.Combine(dir, remove ? "remove" : "install");
        string staged = Path.Combine(dir, "staged");
        string saved = Path.Combine(target, ".sc-backup", "client", "data.txt");
        Directory.CreateDirectory(Path.GetDirectoryName(saved));
        Directory.CreateDirectory(Path.Combine(target, "client"));
        Directory.CreateDirectory(Path.Combine(staged, "client"));
        File.WriteAllText(saved, "last good copy");
        File.WriteAllText(Path.Combine(target, "client", "app.js"), "current");
        File.WriteAllText(Path.Combine(staged, "client", "app.js"), "replacement");
        if (remove) InstallerCore.RemoveExtension(target);
        else InstallerCore.CommitExtension(staged, target);
        string live = Path.Combine(target, "client", "app.js");
        Check(remove ? !File.Exists(live) : File.ReadAllText(live) == "replacement",
            remove ? "normal removal completed" : "normal upgrade completed");
        Check(File.Exists(saved) && File.ReadAllText(saved) == "last good copy",
            "previous backup survives " + (remove ? "removal" : "installation"));
    }

    // Construct the real controls on the STA. Never Show the window, fire Loaded,
    // request an update, install a package or touch the user's profile.
    static void InstallerMenu(string dir)
    {
        var window = new MainWindow(new InstallerCore(dir, dir, dir));
        Check(window.Icon != null, "manager exposes a window icon");
        foreach (int size in new[] { 16, 46, 256 })
        {
            byte[] logo = new byte[size * size * 4], pack = new byte[logo.Length];
            ProductIcons.Render(size, false).CopyPixels(logo, size * 4, 0);
            ProductIcons.Render(size, true).CopyPixels(pack, size * 4, 0);
            Check(logo[3] == 0 && pack[3] == 0 && logo[(size * size / 2 + size / 2) * 4 + 3] == 255 &&
                !System.Linq.Enumerable.SequenceEqual(logo, pack), "distinct rounded product icons at " + size);
        }
        const BindingFlags flags = BindingFlags.Instance | BindingFlags.NonPublic;
        var view = typeof(MainWindow);
        var state = new InstallerState { ExtensionInstalled = true, ExtensionVersion = "1.0.0" };
        var update = new UpdateCheckResult { Checked = true, UpdateAvailable = true, RemoteVersion = "2.0.0" };
        view.GetField("state", flags).SetValue(window, state);
        view.GetField("updateInfo", flags).SetValue(window, update);
        var row = (ItemRow)view.GetField("extensionRow", flags).GetValue(window);
        foreach (string style in new[] { "Secondary", "Round", "Accent", "Danger", "SplitLeftSecondary", "SplitRightSecondary", "SplitLeftAccent", "SplitRightAccent" })
        {
            var button = new System.Windows.Controls.Button { Style = Theme.GetStyle(style) };
            button.ApplyTemplate();
            var fill = (System.Windows.Controls.Border)System.Windows.Media.VisualTreeHelper.GetChild(button, 0);
            Check(fill.BorderThickness == new System.Windows.Thickness(0) && button.FocusVisualStyle != null,
                "borderless button with keyboard focus feedback: " + style);
        }
        foreach (bool available in new[] {true,false})
        {
            update.UpdateAvailable = available;
            view.GetMethod("UpdateView", flags).Invoke(window, null);
            var menu = (System.Collections.Generic.IList<MenuEntry>)view.GetMethod("ExtensionMenu", flags).Invoke(window, null);
            bool canUpdate = false, canRemove = false;
            foreach (var item in menu)
            {
                if (item == null || !item.IsEnabled || item.Invoke == null) continue;
                if (item.Header == "Update Now") canUpdate = true;
                if (item.Header == "Uninstall") canRemove = true;
            }
            Check(canUpdate == available && (!available || canRemove), "available update actions " + available);
            Check((Convert.ToString(row.Split.Primary.Content) == "Update") == available, "primary update action " + available);
        }
        var badge = (string)view.GetMethod("FormatUpdateBadge", BindingFlags.NonPublic | BindingFlags.Static)
            .Invoke(null, new object[] { update, state.ExtensionVersion });
        Check(badge.Contains("2.0.0"), "update badge names the remote version");
    }

    static string Digest(byte[] data)
    {
        using (var sha = System.Security.Cryptography.SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(data)).Replace("-", "");
    }

    sealed class PackServer : System.Net.Http.HttpMessageHandler
    {
        public int requests, resumed;
        public bool corrupt, ignoreRange;
        protected override Task<System.Net.Http.HttpResponseMessage> SendAsync(System.Net.Http.HttpRequestMessage request, CancellationToken ct)
        {
            Interlocked.Increment(ref requests);
            var bytes = Encoding.ASCII.GetBytes(request.RequestUri.AbsolutePath.EndsWith(".001") ? "abc" : "def");
            if (corrupt) bytes[2] = 0;
            var result = new System.Net.Http.HttpResponseMessage(HttpStatusCode.OK);
            if (request.Headers.Range != null && !ignoreRange)
            {
                if (request.Headers.Range.ToString() != "bytes=1-") throw new Exception("Unexpected offset");
                Interlocked.Increment(ref resumed);
                result.StatusCode = HttpStatusCode.PartialContent;
                result.Content = new System.Net.Http.ByteArrayContent(bytes, 1, 2);
                result.Content.Headers.ContentRange = new System.Net.Http.Headers.ContentRangeHeaderValue(1, 2, 3);
            }
            else result.Content = new System.Net.Http.ByteArrayContent(bytes);
            return Task.FromResult(result);
        }
    }

    static void PackTests(string dir)
    {
        string cache = Path.Combine(dir, "parts");
        string outFile = Path.Combine(dir, "assembled.zip");
        var index = new InstallerCore.PackIndex {
            sha256 = Digest(Encoding.ASCII.GetBytes("abcdef")),
            parts = new[] {
                new InstallerCore.Part { size = 3, sha256 = Digest(Encoding.ASCII.GetBytes("abc")) },
                new InstallerCore.Part { size = 3, sha256 = Digest(Encoding.ASCII.GetBytes("def")) }
            }
        };
        var server = new PackServer();
        using (var client = new System.Net.Http.HttpClient(server))
        {
            Action run = () => InstallerCore.AssemblePack(client, new Uri(InstallerCore.DefaultAssetPackUrl), index,
                index.sha256, cache, outFile, null, CancellationToken.None);
            Directory.CreateDirectory(cache);
            File.WriteAllText(Path.Combine(cache, "AssetPack.zip.001"), "a");
            File.WriteAllText(Path.Combine(cache, "AssetPack.zip.002"), "def");
            run();
            Check(server.resumed == 1 && server.requests == 1 && File.ReadAllText(outFile) == "abcdef"
                && !Directory.Exists(cache), "resume a partial part, reuse a complete part and clean up");
            File.Delete(outFile);
            Directory.CreateDirectory(cache);
            File.WriteAllText(Path.Combine(cache, "AssetPack.zip.001"), "x");
            File.WriteAllText(Path.Combine(cache, "AssetPack.zip.002"), "bad");
            server.ignoreRange = true;
            run();
            Check(server.requests == 3 && File.ReadAllText(outFile) == "abcdef", "restart ignored range and repair bad cache");
            File.Delete(outFile);
            server.corrupt = true;
            bool rejected = false;
            try { run(); } catch (InstallerException) { rejected = true; }
            Check(rejected && !File.Exists(outFile), "reject corrupted part before assembly");
            server.corrupt = false;
            index.sha256 = new string('0', 64);
            rejected = false;
            try { run(); } catch (InstallerException) { rejected = true; }
            Check(rejected, "reject incorrect full archive hash");
        }
    }

    static void Put(string root, string name, string text)
    {
        string path = Path.Combine(root, name);
        Directory.CreateDirectory(Path.GetDirectoryName(path));
        File.WriteAllText(path, text);
    }

    static void RegressionTests(string dir)
    {
        string runtime = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "../../../.."));
        InstallerCore.ValidateExtension(runtime);
        Check(true, "complete source runtime accepted");
        string data = Path.Combine(dir, "data"), bin = Path.Combine(dir, "bin"), ext = Path.Combine(dir, "ext");
        Put(bin, "installer-manifest.json", "{\"extensionUrl\":\"https://example.org/a\",\"extensionSha256\":\"" +
            Digest(Zip) + "\",\"assetPackUrl\":\"bad\"}");
        var core = new InstallerCore(ext, data, bin);
        Check(core.ConfigError != null && core.RemoteExtensionSource.Location == InstallerCore.DefaultExtensionUrl, "atomic configuration");
        string active = core.CreateWorkDir();
        Put(data, ".installer-staging/old/backup/keep", "backup");
        Put(data, ".installer-staging/stale/download", "old");
        core.CleanStaleWork();
        Check(Directory.Exists(active) && !Directory.Exists(Path.Combine(data, ".installer-staging/stale")) &&
            File.Exists(Path.Combine(data, ".installer-staging/old/backup/keep")), "cleanup skips active work and backups");
        core.RemoveWorkDir(active);

        Put(ext, "CSXS/manifest.xml", "<ExtensionManifest ExtensionBundleId=\"com.studio.StudioComposer\" ExtensionBundleVersion=\"1.0.4\"/>");
        Put(ext, "client/index.html", "<script src=\"app.js\"></script>");
        Check(core.DetectState().ExtensionNeedsRepair && !core.DetectState().ExtensionInstalled, "incomplete runtime requires repair");
        string zip = Path.Combine(bin, "bad.zip");
        System.IO.Compression.ZipFile.CreateFromDirectory(ext, zip);
        Put(ext, "client/app.js", "prior");
        bool rejected = false;
        try
        {
            string stage = Path.Combine(dir, "extension-stage");
            InstallerCore.StageExtensionZip(zip, stage, null, CancellationToken.None);
            InstallerCore.ValidateExtension(stage);
        }
        catch (InstallerException) { rejected = true; }
        Check(rejected && File.ReadAllText(Path.Combine(ext, "client/app.js")) == "prior", "incomplete extension rejected before commit");

        foreach (string name in new[] { "CSXS/manifest.xml", "client/index.html", "client/styles.css",
            "jsx/hostscript.jsx", "jsx/sc-browser-ppro.jsx", "support_files/SC_Clipboard.exe", "support_files/SC_PProCmd.exe",
            "support_files/SC_ThumbGen.exe", "support_files/SC_ExportMogrt.exe", "support_files/pngExport.epr",
            "support_files/SC Captions Compressed.epr" })
            Put(ext, name, name.StartsWith("CSXS/") || name.EndsWith(".html") ? File.ReadAllText(Path.Combine(runtime, name)) : "test");
        Check(core.DetectState().ExtensionNeedsRepair, "missing referenced scripts require repair");
        Put(ext, "client/index.html", "<script src=\"app.js\"></script>");
        Check(core.DetectState().ExtensionInstalled, "complete runtime accepted");
        Put(ext, "client/version.json", "{\"version\":\"0.0.1\"}");
        Check(core.DetectState().ExtensionNeedsRepair, "inconsistent version stamp rejected");

        string src = Path.Combine(dir, "fixture");
        const string lib = "AssetPack/Library/", sounds = "Essential Sound Effects/";
        Put(data, lib + "prior", "original");
        Put(src, lib + "only.txt", "missing manifest");
        string pack = Path.Combine(bin, "bad-pack.zip");
        System.IO.Compression.ZipFile.CreateFromDirectory(src, pack);
        Put(src, lib + "manifest.json", "{\"items\":{\"id\":{\"file\":\"one.bin\"}}}");
        Put(src, "asset-pack-tree.json", "[{\"item\":{\"id\":\"id\"}}]");
        var folder = new PackageSource(SourceKind.Folder, src, null);
        foreach (var source in new[] { new PackageSource(SourceKind.Zip, pack, null), folder })
        {
            rejected = false;
            try { core.InstallAssetPack(source, null, CancellationToken.None); } catch (InstallerException) { rejected = true; }
            Check(rejected && File.ReadAllText(Path.Combine(data, lib + "prior")) == "original", "invalid pack preserves library " + source.Kind);
        }
        Put(src, lib + "one.bin", "good");
        Put(src, sounds + "original.wav", "sound");
        Put(src, sounds + "changed.wav", "sound");
        core.InstallAssetPack(folder, null, CancellationToken.None);
        Check(core.DetectState().AssetPackInstalled && core.RecoveryMessage != null, "complete pack installed with legacy recovery");
        Put(data, sounds + "changed.wav", "modified");
        Put(data, sounds + "custom.wav", "custom");
        string partial = Path.Combine(dir, "partial");
        Put(partial, "AssetPack/Previews/preview.png", "preview");
        core.InstallAssetPack(new PackageSource(SourceKind.Folder, partial, null), null, CancellationToken.None);
        Check(File.Exists(Path.Combine(data, lib + "one.bin")), "preview-only update keeps library");
        Put(core.CacheDir, "old/AssetPack.zip.001", "resume");
        core.CleanStaleWork();
        Check(Directory.Exists(core.CacheDir), "startup preserves resumable parts");
        core.UninstallAssetPack(null);
        string saved = Path.Combine(data, "Pack Recovery");
        Check(!Directory.Exists(core.CacheDir) && !Directory.Exists(core.AssetPackDir), "uninstall clears cached downloads and pack");
        Check(Directory.GetFiles(saved, "*", SearchOption.AllDirectories).Length == 3 &&
            File.ReadAllText(Directory.GetFiles(saved, "changed.wav", SearchOption.AllDirectories)[0]) == "modified" &&
            File.ReadAllText(Directory.GetFiles(saved, "custom.wav", SearchOption.AllDirectories)[0]) == "custom", "only legacy, modified and added files recovered");
    }

    [STAThread]
    static int Main()
    {
        string dir = Directory.CreateDirectory(Path.Combine(Path.GetTempPath(), "sc-safety-" + Guid.NewGuid().ToString("N"))).FullName;
        try {
            RegressionTests(dir);
            BuildAndDownloadMetadata(dir);
            PackTests(dir);
            InstallerMenu(dir);
            DownloadTest(dir, Digest(Zip), false, "reject HTML instead of following forms", "text/html");
            DownloadTest(dir, null, false, "missing checksum");
            DownloadTest(dir, "bad", false, "invalid checksum");
            DownloadTest(dir, new string('0', 64), false, "checksum mismatch");
            using (var sha = System.Security.Cryptography.SHA256.Create())
                DownloadTest(dir, BitConverter.ToString(sha.ComputeHash(Zip)).Replace("-", ""), true, "matching checksum");
            var state = new InstallerState { ExtensionInstalled = true, ExtensionVersion = "2.0.0",
                ExtensionCommit = "1111111111", ExtensionBuiltAt = "2026-05-01T00:00:00Z" };
            var remote = new RemoteManifest { Version = "2.0.0", Commit = "2222222222", BuiltAt = "2026-04-01T00:00:00Z" };
            Check(!InstallerCore.EvaluateExtensionUpdate(state, remote, false).UpdateAvailable, "older build ignored");
            var missing = InstallerCore.ParseRemoteManifestJson("{\"version\":\"3.0.0\"}");
            Check(!InstallerCore.EvaluateExtensionUpdate(state, missing, false).Checked, "version alone is not an installable update");
            Check(InstallerCore.CompareSemver("1.0.4.1", "1.0.4") > 0, "fourth version component");
            remote.ExtensionSource = new PackageSource(SourceKind.Url, InstallerCore.DefaultExtensionUrl, Digest(Zip));
            Check(!InstallerCore.EvaluateExtensionUpdate(state, remote, false).UpdateAvailable, "older valid build ignored");
            remote.BuiltAt = null;
            Check(!InstallerCore.EvaluateExtensionUpdate(state, remote, false).UpdateAvailable, "undated build ignored");
            remote.BuiltAt = "2026-06-01T00:00:00Z";
            Check(InstallerCore.EvaluateExtensionUpdate(state, remote, false).UpdateAvailable, "newer build detected");
            remote.Version = "1.0.0";
            Check(!InstallerCore.EvaluateExtensionUpdate(state, remote, false).UpdateAvailable, "older release ignored");
            RecoveryTest(dir, false);
            RecoveryTest(dir, true);
            return failures;
        } finally { Directory.Delete(dir, true); }
    }
}
