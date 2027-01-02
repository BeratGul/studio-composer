using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace StudioComposerInstaller
{
    public sealed partial class InstallerCore
    {

        private static readonly Regex HexShaRegex = new Regex("^[0-9a-f]{7,40}$", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private static void ReadLocalBuildInfo(string extensionDir, InstallerState state)
        {
            string versionPath = Path.Combine(extensionDir, @"client\version.json");
            if (!File.Exists(versionPath)) return;
            try
            {
                Dictionary<string, object> parsed =
                    ManagerJson.Parse(File.ReadAllText(versionPath, Encoding.UTF8)) as Dictionary<string, object>;
                if (parsed == null) return;
                string ver = ReadString(parsed, "version");
                if (!string.IsNullOrEmpty(ver)) state.ExtensionVersion = ver;
                string commit = ReadString(parsed, "commit");
                if (!string.IsNullOrEmpty(commit) && HexShaRegex.IsMatch(commit)) state.ExtensionCommit = commit.ToLowerInvariant();
                string builtAt = ReadString(parsed, "builtAt");
                if (!string.IsNullOrEmpty(builtAt)) state.ExtensionBuiltAt = builtAt;
            }
            catch (Exception) { }
        }

        internal static string ReadGitHeadCommit(string repoDir)
        {
            try
            {
                string gitDir = Path.Combine(repoDir, ".git");
                string headPath = Path.Combine(gitDir, "HEAD");
                if (!File.Exists(headPath)) return null;
                string headText = File.ReadAllText(headPath, Encoding.UTF8).Trim();
                if (HexShaRegex.IsMatch(headText)) return headText.ToLowerInvariant();
                if (!headText.StartsWith("ref:", StringComparison.OrdinalIgnoreCase)) return null;
                string refRel = headText.Substring(4).Trim();
                string looseRef = Path.Combine(gitDir, refRel.Replace('/', Path.DirectorySeparatorChar));
                if (File.Exists(looseRef))
                {
                    string sha = File.ReadAllText(looseRef, Encoding.UTF8).Trim();
                    if (HexShaRegex.IsMatch(sha)) return sha.ToLowerInvariant();
                }
                string packedPath = Path.Combine(gitDir, "packed-refs");
                if (File.Exists(packedPath))
                {
                    foreach (string rawLine in File.ReadAllLines(packedPath, Encoding.UTF8))
                    {
                        string line = rawLine.Trim();
                        if (line.Length == 0 || line[0] == '#' || line[0] == '^') continue;
                        string[] parts = line.Split(new char[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
                        if (parts.Length >= 2 && string.Equals(parts[1], refRel, StringComparison.Ordinal) && HexShaRegex.IsMatch(parts[0]))
                            return parts[0].ToLowerInvariant();
                    }
                }
            }
            catch (Exception) { }
            return null;
        }

        internal static bool GitLogContainsCommit(string repoDir, string commit)
        {
            if (string.IsNullOrEmpty(repoDir) || string.IsNullOrEmpty(commit)) return false;
            string needle = commit.Trim().ToLowerInvariant();
            if (needle.Length < 7) return false;
            try
            {
                string logPath = Path.Combine(repoDir, @".git\logs\HEAD");
                if (!File.Exists(logPath)) return false;
                string text = File.ReadAllText(logPath, Encoding.UTF8);
                return text.IndexOf(needle, StringComparison.OrdinalIgnoreCase) >= 0;
            }
            catch (Exception) { return false; }
        }

        private static string ReadString(Dictionary<string, object> dict, string key)
        {
            object value;
            if (dict == null || !dict.TryGetValue(key, out value)) return null;
            string s = value as string;
            return string.IsNullOrWhiteSpace(s) ? null : s.Trim();
        }

        public static int CompareSemver(string a, string b)
        {
            int[] pa = ParseSemver(a);
            int[] pb = ParseSemver(b);
            if (pa == null || pb == null) return 0;
            for (int i = 0; i < pa.Length; i++)
            {
                if (pa[i] != pb[i]) return pa[i] > pb[i] ? 1 : -1;
            }
            return 0;
        }

        private static int[] ParseSemver(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return null;
            string clean = raw.Trim();
            if (clean.StartsWith("v", StringComparison.OrdinalIgnoreCase)) clean = clean.Substring(1);
            int dash = clean.IndexOf('-');
            if (dash >= 0) clean = clean.Substring(0, dash);
            string[] tokens = clean.Split('.');
            if (tokens.Length > 4) return null;
            int[] parts = new int[4];
            for (int i = 0; i < tokens.Length; i++)
            {
                int n;
                if (!int.TryParse(tokens[i], NumberStyles.None, CultureInfo.InvariantCulture, out n) || n < 0) return null;
                parts[i] = n;
            }
            return parts;
        }

        public static bool CommitsMatch(string a, string b)
        {
            if (string.IsNullOrWhiteSpace(a) || string.IsNullOrWhiteSpace(b)) return false;
            string ca = a.Trim().ToLowerInvariant();
            string cb = b.Trim().ToLowerInvariant();
            int len = Math.Min(ca.Length, cb.Length);
            if (len < 7) return false;
            return string.Equals(ca.Substring(0, len), cb.Substring(0, len), StringComparison.Ordinal);
        }

        public static UpdateCheckResult EvaluateExtensionUpdate(InstallerState state, RemoteManifest remote, bool remoteInLocalGitHistory)
        {
            UpdateCheckResult res = new UpdateCheckResult();
            if (remote == null || ParseSemver(remote.Version) == null || remote.ExtensionSource == null ||
                remote.ExtensionSource.Kind != SourceKind.Url || ParseHttpUrl(remote.ExtensionSource.Location) == null ||
                !IsValidSha256(remote.ExtensionSource.Sha256)) return res;
            res.Checked = true;
            res.RemoteVersion = remote.Version;
            res.RemoteCommit = remote.Commit;
            res.Summary = remote.Summary;
            res.ExtensionSource = remote.ExtensionSource;

            if (state == null || !state.ExtensionInstalled) return res;

            int cmp = CompareSemver(remote.Version, state.ExtensionVersion);
            if (cmp > 0)
            {
                res.UpdateAvailable = true;
                return res;
            }
            if (cmp < 0) return res;

            if (ParseSemver(remote.Version) == null || ParseSemver(state.ExtensionVersion) == null ||
                string.IsNullOrEmpty(remote.Commit) || CommitsMatch(state.ExtensionCommit, remote.Commit) ||
                (state.ExtensionIsRepo && remoteInLocalGitHistory)) return res;

            // A different commit alone does not establish which build came later.
            DateTimeOffset installed, published;
            const DateTimeStyles style = DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal;
            res.UpdateAvailable =
                DateTimeOffset.TryParse(state.ExtensionBuiltAt, CultureInfo.InvariantCulture, style, out installed) &&
                DateTimeOffset.TryParse(remote.BuiltAt, CultureInfo.InvariantCulture, style, out published) &&
                published > installed;
            return res;
        }

        public UpdateCheckResult CheckForExtensionUpdate(InstallerState state, CancellationToken ct)
        {
            RemoteManifest remote = FetchRemoteManifest(ct);
            if (remote == null) return new UpdateCheckResult();
            bool inHistory = state != null && state.ExtensionIsRepo
                && !CommitsMatch(state.ExtensionCommit, remote.Commit)
                && GitLogContainsCommit(ExtensionDir, remote.Commit);
            return EvaluateExtensionUpdate(state, remote, inHistory);
        }

        public static Uri ParseHttpUrl(string text)
        {
            Uri uri;
            if (string.IsNullOrWhiteSpace(text) || !Uri.TryCreate(text.Trim(), UriKind.Absolute, out uri)) return null;
            return uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps ? uri : null;
        }

        private static string ObtainZip(PackageSource source, string work, IProgress<OpProgress> progress, CancellationToken ct)
        {
            if (source.Kind == SourceKind.Zip)
            {
                if (!File.Exists(source.Location)) throw new InstallerException("The ZIP file no longer exists.");
                return source.Location;
            }
            string file = Path.Combine(work, "download.zip");
            Download(source, file, progress, ct);
            return file;
        }

        public static RemoteManifest FetchRemoteManifest(CancellationToken ct)
        {
            if (string.IsNullOrEmpty(DefaultRemoteManifestUrl)) return null;
            try
            {
                using (HttpClient client = new HttpClient())
                using (CancellationTokenSource cts = CancellationTokenSource.CreateLinkedTokenSource(ct))
                {
                    cts.CancelAfter(6000);
                    client.DefaultRequestHeaders.UserAgent.ParseAdd("StudioComposerInstaller/1.0");
                    Uri manifestUri = new Uri(DefaultRemoteManifestUrl);
                    using (HttpResponseMessage res = client.GetAsync(manifestUri, cts.Token).GetAwaiter().GetResult())
                    {
                        if (!res.IsSuccessStatusCode) return null;
                        string json = res.Content.ReadAsStringAsync().GetAwaiter().GetResult();
                        if (string.IsNullOrWhiteSpace(json) || json.Length > 65536) return null;
                        return ParseRemoteManifestJson(json);
                    }
                }
            }
            catch (Exception)
            {
                return null;
            }
        }

        internal static RemoteManifest ParseRemoteManifestJson(string json)
        {
            if (string.IsNullOrWhiteSpace(json)) return null;
            Dictionary<string, object> config =
                ManagerJson.Parse(json) as Dictionary<string, object>;
            if (config == null) return null;
            RemoteManifest manifest = new RemoteManifest();
            manifest.Version = ReadString(config, "version");
            string commit = ReadString(config, "commit");
            if (!string.IsNullOrEmpty(commit) && HexShaRegex.IsMatch(commit)) manifest.Commit = commit.ToLowerInvariant();
            manifest.BuiltAt = ReadString(config, "builtAt");
            manifest.Summary = ReadString(config, "summary");
            try { manifest.ExtensionSource = ReadRemoteSource(config, "extensionUrl", "extensionSha256"); } catch (Exception) { }
            try { manifest.AssetPackSource = ReadRemoteSource(config, "assetPackManifestUrl", "assetPackSha256"); } catch (Exception) { }
            return manifest;
        }

        private static PackageSource TryRefreshFromRemoteManifest(PackageSource source, CancellationToken ct)
        {
            if (source == null || source.Kind != SourceKind.Url || string.IsNullOrEmpty(DefaultRemoteManifestUrl)) return source;
            // Never replace an explicitly supplied URL/checksum pair with a refreshed manifest.
            if (!object.ReferenceEquals(source, BuiltInExtension)) return source;
            RemoteManifest remote = FetchRemoteManifest(ct);
            PackageSource refreshed = remote == null ? null : remote.ExtensionSource;
            return refreshed != null && IsValidSha256(refreshed.Sha256) ? refreshed : source;
        }

        private static void Download(PackageSource source, string file, IProgress<OpProgress> progress, CancellationToken ct)
        {
            Report(progress, -1, "Connecting...", true);
            PackageSource effective = TryRefreshFromRemoteManifest(source, ct);
            if (!IsValidSha256(effective.Sha256))
                throw new InstallerException("A verified SHA-256 checksum is required. Refresh the cloud manifest or provide a trusted checksum for the ZIP.");
            Uri uri = ParseHttpUrl(effective.Location);
            if (uri == null) throw new InstallerException("The download link is not a valid HTTP or HTTPS address.");

            using (HttpClient client = new HttpClient())
            using (CancellationTokenSource stall = CancellationTokenSource.CreateLinkedTokenSource(ct))
            using (SHA256 hasher = SHA256.Create())
            {
                client.Timeout = Timeout.InfiniteTimeSpan;
                client.DefaultRequestHeaders.UserAgent.ParseAdd("StudioComposerInstaller/1.0");
                stall.CancelAfter(StallTimeoutMs);
                try
                {
                    using (HttpResponseMessage response = client.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, stall.Token).GetAwaiter().GetResult())
                    {
                        if (!response.IsSuccessStatusCode)
                            throw new InstallerException(string.Format("The server answered {0} {1}.",
                                (int)response.StatusCode, response.ReasonPhrase));

                        if (response.Content.Headers.ContentType != null &&
                            string.Equals(response.Content.Headers.ContentType.MediaType, "text/html", StringComparison.OrdinalIgnoreCase))
                            throw new InstallerException("Expected a ZIP file. Use a direct download link.");

                        long total = response.Content.Headers.ContentLength ?? -1L;
                        if (total > 0) EnsureFreeSpace(file, total);
                        ProgressMeter meter = new ProgressMeter(progress, "Downloading", total);
                        long received = 0;

                        // A blocked network read ignores the token, so closing the response is what unblocks it.
                        using (stall.Token.Register(delegate { response.Dispose(); }))
                        using (Stream body = response.Content.ReadAsStreamAsync().GetAwaiter().GetResult())
                        using (FileStream output = new FileStream(file, FileMode.Create, FileAccess.Write, FileShare.None))
                        {
                            byte[] buffer = new byte[81920];
                            int read;
                            while ((read = body.Read(buffer, 0, buffer.Length)) > 0)
                            {
                                stall.Token.ThrowIfCancellationRequested();
                                stall.CancelAfter(StallTimeoutMs);
                                if (received == 0 && (buffer[0] != 'P' || (read > 1 && buffer[1] != 'K')))
                                    throw new InstallerException("The link did not return a ZIP file. Use a direct download link.");
                                output.Write(buffer, 0, read);
                                hasher.TransformBlock(buffer, 0, read, null, 0);
                                received += read;
                                meter.Add(read);
                            }
                        }
                        stall.Token.ThrowIfCancellationRequested();
                        if (received == 0 || (total > 0 && received != total))
                            throw new InstallerException("The download was incomplete. Try again.");
                    }
                }
                catch (Exception ex)
                {
                    if (ex is InstallerException || FileOps.IsDiskFull(ex)) throw;
                    if (ct.IsCancellationRequested) throw new OperationCanceledException(ct);
                    if (stall.IsCancellationRequested) throw new InstallerException("The download timed out. Check the connection and try again.", ex);
                    throw new InstallerException(string.Format("The download failed: {0}", InnermostMessage(ex)), ex);
                }

                hasher.TransformFinalBlock(new byte[0], 0, 0);
                string actual = BitConverter.ToString(hasher.Hash).Replace("-", "");
                if (!string.Equals(actual, effective.Sha256, StringComparison.OrdinalIgnoreCase))
                    throw new InstallerException("The download does not match its expected checksum, so it was discarded.");
            }
        }
    }
}
