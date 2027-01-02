using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;

namespace StudioComposerInstaller
{
    public sealed partial class InstallerCore
    {
        public const string ExtensionId = "com.studio.StudioComposer";
        public const string ElevatedInstallFlag = "--elevated-install-ext";
        public const string ElevatedUninstallFlag = "--elevated-uninstall-ext";

        public const int ExitOk = 0;
        public const int ExitFailed = 1;
        public const int ExitInvalidArguments = 2;
        public const int ExitAccessDenied = 3;
        public const int ExitFilesInUse = 4;
        public const int ExitDiskFull = 5;
        public const int ExitRollbackFailed = 6;

        public const string DefaultRemoteManifestUrl = "https://github.com/BeratGul/studio-composer/releases/latest/download/update-manifest.json";
        public const string DefaultExtensionUrl = "https://github.com/BeratGul/studio-composer/releases/latest/download/StudioComposer.zip";
        public const string DefaultAssetPackUrl = "https://github.com/BeratGul/studio-composer/releases/download/assets-v1.0/asset-pack.json";
        public const string DefaultAssetPackSha256 = "8dcc2e768a986f038874541ad35cc95141524ae24aac52a871a7bc4ad665614a";

        private const string AssetPackName = "AssetPack";
        private const string StarterPackName = "StarterPack";
        private const string TreeFileName = "asset-pack-tree.json";
        private const string SoundsName = "Essential Sound Effects";
        private const string StagingName = ".installer-staging";
        private const string IncomingName = ".sc-incoming";
        private const string BackupPrefix = ".sc-backup-";
        private const int StallTimeoutMs = 60000;
        private const int BufferSize = 1024 * 1024;

        // The only things that are ever written to or removed from the extension folder.
        private static readonly string[] RuntimeDirectories = { "CSXS", "client", "jsx", "support_files" };
        private static readonly string[] RuntimeFiles = { ".debug", "mimetype" };
        private static readonly string[] CsxsKeys = { @"Software\Adobe\CSXS.11", @"Software\Adobe\CSXS.12" };

        public readonly string ExtensionDir;
        public readonly string LocalDataDir;
        public readonly string AssetPackDir;
        public readonly string SoundsDir;
        public readonly string ConfigError;

        private readonly string exeDir;
        private readonly string stagingRoot;
        private static readonly PackageSource BuiltInExtension = new PackageSource(SourceKind.Url, DefaultExtensionUrl, null);
        private static readonly PackageSource BuiltInAssetPack = new PackageSource(SourceKind.Url, DefaultAssetPackUrl, DefaultAssetPackSha256);
        private readonly PackageSource remoteExtension;
        private readonly PackageSource remoteAssetPack;

        public InstallerCore()
            : this(
                DefaultExtensionDir,
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "StudioComposer"),
                Path.GetDirectoryName(ExecutablePath))
        {
        }

        /// <summary>Explicit locations, so tests can run against throwaway folders.</summary>
        public InstallerCore(string extensionDir, string localDataDir, string executableDir)
        {
            ExtensionDir = Path.GetFullPath(extensionDir);
            LocalDataDir = Path.GetFullPath(localDataDir);
            exeDir = Path.GetFullPath(executableDir);
            AssetPackDir = Path.Combine(LocalDataDir, AssetPackName);
            SoundsDir = Path.Combine(LocalDataDir, SoundsName);
            stagingRoot = Path.Combine(LocalDataDir, StagingName);

            string configPath = Path.Combine(exeDir, "installer-manifest.json");
            if (File.Exists(configPath))
            {
                try
                {
                    Dictionary<string, object> config =
                        ManagerJson.Parse(File.ReadAllText(configPath)) as Dictionary<string, object>;
                    if (config == null) throw new FormatException("expected a JSON object");
                    var extension = ReadRemoteSource(config, "extensionUrl", "extensionSha256");
                    var pack = ReadRemoteSource(config, "assetPackUrl", "assetPackSha256");
                    remoteExtension = extension;
                    remoteAssetPack = pack;
                }
                catch (Exception ex)
                {
                    ConfigError = string.Format("installer-manifest.json was ignored: {0}", ex.Message);
                }
            }
            if (remoteExtension == null && !string.IsNullOrEmpty(DefaultExtensionUrl))
                remoteExtension = BuiltInExtension;
            if (remoteAssetPack == null && !string.IsNullOrEmpty(DefaultAssetPackUrl))
                remoteAssetPack = BuiltInAssetPack;
        }

        public PackageSource RemoteExtensionSource
        {
            get { return remoteExtension; }
        }

        public static string DefaultExtensionDir
        {
            get
            {
                return Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.CommonProgramFiles),
                    @"Adobe\CEP\extensions\" + ExtensionId);
            }
        }

        private static string ExecutablePath
        {
#if NETFRAMEWORK
            get => typeof(InstallerCore).Assembly.Location;
#else
            get => Environment.ProcessPath;
#endif
        }

        // ------------------------------------------------------------------ Text

        private static void Report(IProgress<OpProgress> progress, double fraction, string text, bool canCancel)
        {
            if (progress != null) progress.Report(new OpProgress(fraction, text, canCancel));
        }

        public static string FormatBytes(long bytes)
        {
            string[] units = { "B", "KB", "MB", "GB", "TB" };
            double value = bytes;
            int unit = 0;
            while (value >= 1024 && unit < units.Length - 1)
            {
                value /= 1024;
                unit++;
            }
            return value.ToString(unit < 2 || value >= 100 ? "0" : "0.0", CultureInfo.InvariantCulture) + " " + units[unit];
        }

        public static string Describe(Exception ex)
        {
            AggregateException aggregate = ex as AggregateException;
            if (aggregate != null && aggregate.InnerException != null) return Describe(aggregate.GetBaseException());
            if (ex is InstallerException) return ex.Message;
            if (ex is InvalidDataException) return "The ZIP file is damaged or incomplete.";
            if (FileOps.IsAccessDenied(ex) || FileOps.IsSharingViolation(ex))
                return "Some files are in use or protected. Close Premiere Pro and After Effects, then try again.";
            if (FileOps.IsDiskFull(ex)) return "There is not enough free disk space.";
            return InnermostMessage(ex);
        }

        private static string InnermostMessage(Exception ex)
        {
            return ex.GetBaseException().Message;
        }

        /// <summary>Turns byte counts into throttled progress reports.</summary>
        private sealed class ProgressMeter
        {
            private readonly IProgress<OpProgress> sink;
            private readonly string verb;
            private readonly long total;
            private long done;
            private int lastTick;

            public ProgressMeter(IProgress<OpProgress> sink, string verb, long total)
            {
                this.sink = sink;
                this.verb = verb;
                this.total = total;
                lastTick = Environment.TickCount;
                Send();
            }

            public void Add(long bytes)
            {
                done += bytes;
                int now = Environment.TickCount;
                if (unchecked(now - lastTick) < 80 && done != total) return;
                lastTick = now;
                Send();
            }

            private void Send()
            {
                if (total <= 0)
                {
                    Report(sink, -1, string.Format("{0} ({1})...", verb, FormatBytes(done)), true);
                    return;
                }
                double fraction = Math.Min(1.0, (double)done / total);
                Report(sink, fraction, string.Format("{0} {1}% ({2} / {3})...",
                    verb, (int)(fraction * 100), FormatBytes(done), FormatBytes(total)), true);
            }
        }
    }
}
