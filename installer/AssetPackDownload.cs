using System;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using System.Text.RegularExpressions;

namespace StudioComposerInstaller
{
    public sealed partial class InstallerCore
    {
        internal sealed class Part
        {
            public long size { get; set; }
            public string sha256 { get; set; }
        }

        internal sealed class PackIndex
        {
            public string sha256 { get; set; }
            public Part[] parts { get; set; }
        }

        private string DownloadAssetPack(string work, IProgress<OpProgress> progress, CancellationToken ct)
        {
            Report(progress, -1, "Checking Asset Pack...", true);
            RemoteManifest update = FetchRemoteManifest(ct);
            ct.ThrowIfCancellationRequested();
            PackageSource source = update == null || update.AssetPackSource == null ? BuiltInAssetPack : update.AssetPackSource;
            if (!Regex.IsMatch(source.Location, @"\Ahttps://github\.com/BeratGul/studio-composer/releases/download/assets-v[0-9.]+/asset-pack\.json\z")
                || !IsValidSha256(source.Sha256)) throw new InstallerException("Invalid Asset Pack release.");

            string zip = Path.Combine(work, "download.zip");
            string cache = Path.Combine(LocalDataDir, ".pack-downloads", source.Sha256.ToLowerInvariant());
            using (HttpClient client = new HttpClient())
            {
                client.DefaultRequestHeaders.UserAgent.ParseAdd("StudioComposerInstaller/1.0");
                client.Timeout = Timeout.InfiniteTimeSpan;
                client.MaxResponseContentBufferSize = 65536;
                string json;
                using (var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct))
                {
                    timeout.CancelAfter(StallTimeoutMs);
                    using (var response = client.GetAsync(source.Location, timeout.Token).GetAwaiter().GetResult())
                        json = response.EnsureSuccessStatusCode().Content.ReadAsStringAsync().GetAwaiter().GetResult();
                }
                PackIndex index = ManagerJson.Deserialize<PackIndex>(json);
                lock (CacheLock) AssemblePack(client, new Uri(source.Location), index, source.Sha256, cache, zip, progress, ct);
            }
            return zip;
        }

        internal static void AssemblePack(HttpClient client, Uri indexUri, PackIndex index, string expected,
            string cache, string zip, IProgress<OpProgress> progress, CancellationToken ct)
        {
            if (index == null || !IsValidSha256(expected) || !string.Equals(index.sha256, expected, StringComparison.OrdinalIgnoreCase)
                || index.parts == null || index.parts.Length == 0 || index.parts.Length > 128)
                throw new InstallerException("Invalid Asset Pack index.");
            long total = 0, missing = 0;
            string[] paths = new string[index.parts.Length];
            for (int i = 0; i < paths.Length; i++)
            {
                Part p = index.parts[i];
                if (p == null || !IsValidSha256(p.sha256) || p.size <= 0 || p.size >= 2147483648L)
                    throw new InstallerException("Invalid Asset Pack part.");
                paths[i] = Path.Combine(cache, "AssetPack.zip." + (i + 1).ToString("000"));
                total += p.size;
                long have = File.Exists(paths[i]) ? new FileInfo(paths[i]).Length : 0;
                missing += have > p.size ? p.size : p.size - have;
            }
            EnsureFreeSpace(zip, total + missing);
            Directory.CreateDirectory(cache);
            ProgressMeter meter = new ProgressMeter(progress, "Downloading Asset Pack", total);
            try
            {
                Parallel.For(0, paths.Length, new ParallelOptions { MaxDegreeOfParallelism = 3, CancellationToken = ct }, i =>
                {
                    DownloadPart(client, new Uri(indexUri, Path.GetFileName(paths[i])), index.parts[i], paths[i], meter, ct);
                });
            }
            catch (AggregateException ex)
            {
                ct.ThrowIfCancellationRequested();
                throw new InstallerException("Asset Pack download interrupted. Retry to resume. " + InnermostMessage(ex), ex);
            }

            meter = new ProgressMeter(progress, "Verifying Asset Pack", total);
            using (var output = new FileStream(zip, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            using (var hash = SHA256.Create())
            {
                byte[] buffer = new byte[BufferSize];
                foreach (string path in paths)
                using (var input = File.OpenRead(path))
                {
                    int n;
                    while ((n = input.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        ct.ThrowIfCancellationRequested();
                        output.Write(buffer, 0, n);
                        hash.TransformBlock(buffer, 0, n, null, 0);
                        meter.Add(n);
                    }
                }
                hash.TransformFinalBlock(new byte[0], 0, 0);
                if (!string.Equals(BitConverter.ToString(hash.Hash).Replace("-", ""), expected, StringComparison.OrdinalIgnoreCase))
                    throw new InstallerException("Asset Pack archive checksum mismatch.");
            }
            foreach (string path in paths) FileOps.TryDelete(path);
            FileOps.TryDeleteIfEmpty(cache);
            FileOps.TryDeleteIfEmpty(Path.GetDirectoryName(cache));
        }

        private static void DownloadPart(HttpClient client, Uri uri, Part part, string path, ProgressMeter meter, CancellationToken ct)
        {
            using (var file = new FileStream(path, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None))
            {
                if (file.Length > part.size) file.SetLength(0);
                lock (meter) meter.Add(file.Length);
                byte[] buffer = new byte[256 * 1024];
                for (int attempt = 0; attempt < 2; attempt++)
                {
                    ct.ThrowIfCancellationRequested();
                    if (file.Length < part.size)
                    using (var timer = CancellationTokenSource.CreateLinkedTokenSource(ct))
                    using (var request = new HttpRequestMessage(HttpMethod.Get, uri))
                    {
                        timer.CancelAfter(StallTimeoutMs);
                        if (file.Length > 0) request.Headers.Range = new RangeHeaderValue(file.Length, null);
                        using (var r = client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timer.Token).GetAwaiter().GetResult())
                        using (timer.Token.Register(delegate { r.Dispose(); }))
                        {
                            if (r.StatusCode == HttpStatusCode.PartialContent)
                            {
                                var range = r.Content.Headers.ContentRange;
                                if (range == null || range.From != file.Length || range.To != part.size - 1 || range.Length != part.size)
                                    throw new InstallerException("Unexpected partial response.");
                            }
                            else if (r.StatusCode == HttpStatusCode.OK)
                            {
                                lock (meter) meter.Add(-file.Length);
                                file.SetLength(0);
                            }
                            else throw new InstallerException("Part download failed: HTTP " + (int)r.StatusCode);
                            file.Position = file.Length;
                            using (var input = r.Content.ReadAsStreamAsync().GetAwaiter().GetResult())
                            {
                                int n;
                                while ((n = input.Read(buffer, 0, buffer.Length)) > 0)
                                {
                                    timer.Token.ThrowIfCancellationRequested();
                                    timer.CancelAfter(StallTimeoutMs);
                                    if (file.Position + n > part.size) throw new InstallerException("Oversized Asset Pack part.");
                                    file.Write(buffer, 0, n);
                                    lock (meter) meter.Add(n);
                                }
                            }
                        }
                    }
                    if (file.Length != part.size) throw new InstallerException("Incomplete Asset Pack part.");
                    file.Position = 0;
                    using (var hash = SHA256.Create())
                    {
                        int count;
                        while ((count = file.Read(buffer, 0, buffer.Length)) > 0)
                        {
                            ct.ThrowIfCancellationRequested();
                            hash.TransformBlock(buffer, 0, count, null, 0);
                        }
                        hash.TransformFinalBlock(new byte[0], 0, 0);
                        if (string.Equals(BitConverter.ToString(hash.Hash).Replace("-", ""), part.sha256, StringComparison.OrdinalIgnoreCase)) return;
                    }
                    lock (meter) meter.Add(-file.Length);
                    file.SetLength(0);
                }
                throw new InstallerException("Asset Pack part checksum mismatch.");
            }
        }
    }
}
