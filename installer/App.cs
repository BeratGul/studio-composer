using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows;
using System.Windows.Threading;

[assembly: System.Runtime.CompilerServices.InternalsVisibleTo("InstallerSafety")]
[assembly: AssemblyTitle("Studio Composer Manager")]
[assembly: AssemblyProduct("Studio Composer")]
[assembly: AssemblyDescription("Installs and manages Studio Composer for Premiere Pro and After Effects")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]
#if NET10_0_OR_GREATER
[assembly: System.Runtime.Versioning.SupportedOSPlatform("windows")]
#endif
[assembly: ComVisible(false)]

namespace StudioComposerInstaller
{
    internal static class App
    {
        private const string MutexName = @"Local\StudioComposerInstaller";
        private const int StdOutputHandle = -11;
        private const int AttachParentProcess = -1;
        private const int SwRestore = 9;

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr GetStdHandle(int handle);

        [DllImport("kernel32.dll")]
        private static extern uint GetFileType(IntPtr handle);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AttachConsole(int processId);

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr window);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr window, int command);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr window);

        [STAThread]
        public static int Main(string[] args)
        {

            string command = args.Length > 0 ? args[0].ToLowerInvariant() : "";
            switch (command)
            {
                case "--check":
                    return RunCheck();
                case InstallerCore.ElevatedInstallFlag:
                    return args.Length == 3
                        ? InstallerCore.RunElevatedInstall(args[1], args[2])
                        : InstallerCore.ExitInvalidArguments;
                case InstallerCore.ElevatedUninstallFlag:
                    return args.Length == 2
                        ? InstallerCore.RunElevatedUninstall(args[1])
                        : InstallerCore.ExitInvalidArguments;
                default:
                    return RunWindow();
            }
        }

        private static int RunWindow()
        {
            bool isFirstInstance;
            using (Mutex mutex = new Mutex(true, MutexName, out isFirstInstance))
            {
                if (!isFirstInstance)
                {
                    ActivateRunningInstance();
                    return 0;
                }

                Application app = new Application();
                app.ShutdownMode = ShutdownMode.OnMainWindowClose;
                MainWindow window = new MainWindow(new InstallerCore());
                app.DispatcherUnhandledException += delegate(object sender, DispatcherUnhandledExceptionEventArgs e)
                {
                    // Before the window is up there is nowhere to show the error, so let it surface.
                    if (!window.IsLoaded) return;
                    e.Handled = true;
                    window.ShowError(e.Exception);
                };
                int exitCode = app.Run(window);
                GC.KeepAlive(mutex);
                return exitCode;
            }
        }

        private static void ActivateRunningInstance()
        {
            using (Process current = Process.GetCurrentProcess())
            {
                foreach (Process other in Process.GetProcessesByName(current.ProcessName))
                {
                    using (other)
                    {
                        if (other.Id == current.Id || other.SessionId != current.SessionId) continue;
                        IntPtr window = other.MainWindowHandle;
                        if (window == IntPtr.Zero) continue;
                        if (IsIconic(window)) ShowWindow(window, SwRestore);
                        SetForegroundWindow(window);
                        return;
                    }
                }
            }
        }

        private static int RunCheck()
        {
            InstallerCore core = new InstallerCore();
            InstallerState state = core.DetectState();

            Dictionary<string, object> sources = new Dictionary<string, object>();
            sources["extension"] = DescribeSource(core.DetectExtensionSource(false), core.ExtensionDir);
            sources["assetPack"] = DescribeSource(core.DetectAssetPackSource(), null);

            Dictionary<string, object> report = new Dictionary<string, object>();
            report["extensionNeedsRepair"] = state.ExtensionNeedsRepair;
            report["extensionInstalled"] = state.ExtensionInstalled;
            report["extensionVersion"] = state.ExtensionVersion;
            report["extensionCommit"] = state.ExtensionCommit;
            report["extensionPath"] = core.ExtensionDir;
            report["extensionIsGitWorkingCopy"] = state.ExtensionIsRepo;
            report["csxsDebugEnabled"] = state.CsxsDebugEnabled;
            report["assetPackInstalled"] = state.AssetPackInstalled;
            report["assetPackPath"] = core.AssetPackDir;
            report["assetPackItemCount"] = state.AssetPackItemCount;
            report["essentialSoundsWavCount"] = state.EssentialSoundsWavCount;
            report["runningAdobeHosts"] = InstallerCore.GetRunningHosts();
            report["detectedSources"] = sources;
            report["configError"] = core.ConfigError;

            WriteStandardOutput(ManagerJson.Serialize(report) + Environment.NewLine);
            return 0;
        }

        private static object DescribeSource(PackageSource source, string installedLocation)
        {
            if (source == null) return null;
            Dictionary<string, object> result = new Dictionary<string, object>();
            result["kind"] = source.Kind.ToString().ToLowerInvariant();
            result["location"] = source.Location;
            result["hasSha256"] = !string.IsNullOrEmpty(source.Sha256);
            result["isInstalledLocation"] = installedLocation != null
                && source.Kind == SourceKind.Folder
                && FileOps.SamePath(source.Location, installedLocation);
            return result;
        }

        // A winexe has no console of its own. Prefer a redirected handle (pipe or file)
        // and only attach to the parent console when there is none.
        private static void WriteStandardOutput(string text)
        {
            if (GetFileType(GetStdHandle(StdOutputHandle)) == 0) AttachConsole(AttachParentProcess);
            byte[] bytes = new UTF8Encoding(false).GetBytes(text);
            using (Stream output = Console.OpenStandardOutput())
            {
                output.Write(bytes, 0, bytes.Length);
                output.Flush();
            }
        }
    }
}
