using System;

namespace StudioComposerInstaller
{
    public enum SourceKind
    {
        Zip,
        Folder,
        Url
    }

    public sealed class PackageSource
    {
        public readonly SourceKind Kind;
        public readonly string Location;
        public readonly string Sha256;

        public PackageSource(SourceKind kind, string location, string sha256)
        {
            Kind = kind;
            Location = location;
            Sha256 = sha256;
        }
    }

    public sealed class OpProgress
    {
        /// <summary>0..1, or negative when the amount of work is unknown.</summary>
        public readonly double Fraction;
        public readonly string Text;
        public readonly bool CanCancel;

        public OpProgress(double fraction, string text, bool canCancel)
        {
            Fraction = fraction;
            Text = text;
            CanCancel = canCancel;
        }
    }

    public sealed class InstallerState
    {
        public bool ExtensionNeedsRepair;
        public bool ExtensionInstalled;
        public string ExtensionVersion;
        public string ExtensionCommit;
        public string ExtensionBuiltAt;
        public bool ExtensionIsRepo;
        public bool CsxsDebugEnabled;
        public bool AssetPackInstalled;
        public int AssetPackItemCount;
        public int EssentialSoundsWavCount;
    }

    public sealed class RemoteManifest
    {
        public string Version;
        public string Commit;
        public string BuiltAt;
        public string Summary;
        public PackageSource ExtensionSource;
        public PackageSource AssetPackSource;
    }

    public sealed class UpdateCheckResult
    {
        public bool Checked;
        public bool UpdateAvailable;
        public string RemoteVersion;
        public string RemoteCommit;
        public string Summary;
        public PackageSource ExtensionSource;
    }

    /// <summary>An error whose message is already written for the user.</summary>
    public class InstallerException : Exception
    {
        public InstallerException(string message) : base(message) { }
        public InstallerException(string message, Exception inner) : base(message, inner) { }
    }

    /// <summary>A failed change that could not be undone; the previous files are kept in the backup folder.</summary>
    public sealed class RollbackException : InstallerException
    {
        public RollbackException(string message, Exception inner) : base(message, inner) { }
    }
}
