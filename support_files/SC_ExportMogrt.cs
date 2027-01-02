// Recovered from the Studio Composer SC_ExportMogrt.exe assembly for source builds.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace SCExportMogrt
{
    internal class Program
    {
        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        private struct RECT
        {
            public int Left;

            public int Top;

            public int Right;

            public int Bottom;
        }

        private const int GWL_EXSTYLE = -20;

        private const long WS_EX_LAYERED = 524288L;

        private const uint LWA_ALPHA = 2u;

        private const int DWMWA_TRANSITIONS_FORCEDISABLED = 3;

        private const uint WM_CLOSE = 16u;

        private const uint WM_GETTEXT = 13u;

        private const uint WM_KEYDOWN = 256u;

        private const uint WM_KEYUP = 257u;

        private const uint WM_COMMAND = 273u;

        private const uint WM_INITMENUPOPUP = 279u;

        private const uint EM_SETSEL = 177u;

        private const uint EM_REPLACESEL = 194u;

        private const int VK_RETURN = 13;

        private const int VK_ESCAPE = 27;

        private const uint MF_GRAYED = 1u;

        private const uint MF_DISABLED = 2u;

        private const uint MF_BYCOMMAND = 0u;

        private const uint MF_BYPOSITION = 1024u;

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool EnumChildWindows(IntPtr hWndParent, EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        private static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        private static extern IntPtr GetMenu(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern int GetMenuItemCount(IntPtr hMenu);

        [DllImport("user32.dll")]
        private static extern IntPtr GetSubMenu(IntPtr hMenu, int nPos);

        [DllImport("user32.dll")]
        private static extern uint GetMenuItemID(IntPtr hMenu, int nPos);

        [DllImport("user32.dll")]
        private static extern uint GetMenuState(IntPtr hMenu, uint uId, uint uFlags);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetMenuString(IntPtr hMenu, uint uIDItem, StringBuilder lpString, int nMaxCount, uint uFlag);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageW")]
        private static extern IntPtr SendMessageStr(IntPtr hWnd, uint Msg, IntPtr wParam, string lParam);

        [DllImport("user32.dll")]
        private static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
        private static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
        private static extern IntPtr SetWindowLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

        [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
        private static extern int GetWindowLong32(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", EntryPoint = "SetWindowLongW")]
        private static extern int SetWindowLong32(IntPtr hWnd, int nIndex, int dwNewLong);

        [DllImport("user32.dll")]
        private static extern bool SetLayeredWindowAttributes(IntPtr hwnd, uint crKey, byte bAlpha, uint dwFlags);

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int dwAttribute, ref int pvAttribute, int cbAttribute);

        private static long GetWindowLongPtrCompat(IntPtr hWnd, int nIndex)
        {
            if (IntPtr.Size == 8)
            {
                return GetWindowLongPtr64(hWnd, nIndex).ToInt64();
            }
            return GetWindowLong32(hWnd, nIndex);
        }

        private static void SetWindowLongPtrCompat(IntPtr hWnd, int nIndex, long dwNewLong)
        {
            if (IntPtr.Size == 8)
            {
                SetWindowLongPtr64(hWnd, nIndex, new IntPtr(dwNewLong));
            }
            else
            {
                SetWindowLong32(hWnd, nIndex, (int)dwNewLong);
            }
        }

        private static void HideDialogVisually(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd))
            {
                return;
            }
            try
            {
                int pvAttribute = 1;
                DwmSetWindowAttribute(hwnd, 3, ref pvAttribute, Marshal.SizeOf(typeof(int)));
            }
            catch
            {
            }
            try
            {
                long windowLongPtrCompat = GetWindowLongPtrCompat(hwnd, -20);
                if ((windowLongPtrCompat & 0x80000) == 0)
                {
                    SetWindowLongPtrCompat(hwnd, -20, windowLongPtrCompat | 0x80000);
                }
                SetLayeredWindowAttributes(hwnd, 0u, 0, 2u);
            }
            catch
            {
            }
        }

        private static void RestoreDialogVisibility(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd))
            {
                return;
            }
            try
            {
                SetLayeredWindowAttributes(hwnd, 0u, byte.MaxValue, 2u);
            }
            catch
            {
            }
        }

        private static string GetWinText(IntPtr hwnd)
        {
            StringBuilder stringBuilder = new StringBuilder(512);
            GetWindowText(hwnd, stringBuilder, stringBuilder.Capacity);
            return stringBuilder.ToString();
        }

        private static string GetWinClass(IntPtr hwnd)
        {
            StringBuilder stringBuilder = new StringBuilder(256);
            GetClassName(hwnd, stringBuilder, stringBuilder.Capacity);
            return stringBuilder.ToString();
        }

        private static void PostReturnKey(IntPtr hwnd)
        {
            PostMessage(hwnd, 256u, new IntPtr(13), IntPtr.Zero);
            PostMessage(hwnd, 257u, new IntPtr(13), IntPtr.Zero);
        }

        private static void SafeCloseDialog(IntPtr hwnd)
        {
            if (!(hwnd == IntPtr.Zero) && IsWindow(hwnd))
            {
                PostMessage(hwnd, 16u, IntPtr.Zero, IntPtr.Zero);
                Thread.Sleep(50);
                if (IsWindow(hwnd) && IsWindowVisible(hwnd))
                {
                    PostMessage(hwnd, 256u, new IntPtr(27), IntPtr.Zero);
                    PostMessage(hwnd, 257u, new IntPtr(27), IntPtr.Zero);
                    Thread.Sleep(80);
                }
                if (IsWindow(hwnd) && IsWindowVisible(hwnd))
                {
                    RestoreDialogVisibility(hwnd);
                }
            }
        }

        private static string JsonEscape(string s)
        {
            if (s == null)
            {
                return "";
            }
            StringBuilder stringBuilder = new StringBuilder();
            foreach (char c in s)
            {
                switch (c)
                {
                case '\\':
                    stringBuilder.Append("\\\\");
                    continue;
                case '"':
                    stringBuilder.Append("\\\"");
                    continue;
                case '\r':
                    stringBuilder.Append("\\r");
                    continue;
                case '\n':
                    stringBuilder.Append("\\n");
                    continue;
                case '\t':
                    stringBuilder.Append("\\t");
                    continue;
                }
                if (c < ' ')
                {
                    stringBuilder.Append("\\u");
                    int num = c;
                    stringBuilder.Append(num.ToString("x4"));
                }
                else
                {
                    stringBuilder.Append(c);
                }
            }
            return stringBuilder.ToString();
        }

        private static int Emit(bool ok, bool disabled, string message, string mogrtPath, string displayName)
        {
            string value = string.Format("{{\"ok\":{0},\"disabled\":{1},\"message\":\"{2}\",\"mogrtPath\":\"{3}\",\"displayName\":\"{4}\"}}", ok ? "true" : "false", disabled ? "true" : "false", JsonEscape(message), JsonEscape(mogrtPath), JsonEscape(displayName));
            Console.OutputEncoding = Encoding.UTF8;
            Console.WriteLine(value);
            if (!ok)
            {
                return 1;
            }
            return 0;
        }

        private static bool FindPremiereWindow(out uint pid, out IntPtr mainHwnd, out uint exportCmdId, out IntPtr parentSubMenu, out int subMenuPos)
        {
            pid = 0u;
            mainHwnd = IntPtr.Zero;
            exportCmdId = 0u;
            parentSubMenu = IntPtr.Zero;
            subMenuPos = -1;
            List<uint> candidatePids = new List<uint>();
            Process[] processes = Process.GetProcesses();
            for (int i = 0; i < processes.Length; i++)
            {
                try
                {
                    string processName = processes[i].ProcessName;
                    if (processName.IndexOf("Premiere Pro", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        candidatePids.Add((uint)processes[i].Id);
                    }
                }
                catch
                {
                }
            }
            if (candidatePids.Count == 0)
            {
                return false;
            }
            uint foundPid = 0u;
            IntPtr foundHwnd = IntPtr.Zero;
            uint foundCmdId = 0u;
            IntPtr foundSubMenu = IntPtr.Zero;
            int foundPos = -1;
            EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
            {
                if (!IsWindowVisible(hWnd))
                {
                    return true;
                }
                uint lpdwProcessId;
                GetWindowThreadProcessId(hWnd, out lpdwProcessId);
                if (!candidatePids.Contains(lpdwProcessId))
                {
                    return true;
                }
                IntPtr menu = GetMenu(hWnd);
                if (menu == IntPtr.Zero)
                {
                    return true;
                }
                if (SearchMenuForExport(hWnd, menu, out foundCmdId, out foundSubMenu, out foundPos))
                {
                    foundPid = lpdwProcessId;
                    foundHwnd = hWnd;
                    return false;
                }
                return true;
            }, IntPtr.Zero);
            if (foundHwnd == IntPtr.Zero || foundCmdId == 0)
            {
                return false;
            }
            pid = foundPid;
            mainHwnd = foundHwnd;
            exportCmdId = foundCmdId;
            parentSubMenu = foundSubMenu;
            subMenuPos = foundPos;
            return true;
        }

        private static bool SearchMenuForExport(IntPtr ownerHwnd, IntPtr hMenu, out uint cmdId, out IntPtr parentSubMenu, out int menuPos)
        {
            cmdId = 0u;
            parentSubMenu = IntPtr.Zero;
            menuPos = -1;
            int menuItemCount = GetMenuItemCount(hMenu);
            for (int i = 0; i < menuItemCount; i++)
            {
                StringBuilder stringBuilder = new StringBuilder(256);
                GetMenuString(hMenu, (uint)i, stringBuilder, stringBuilder.Capacity, 1024u);
                string text = stringBuilder.ToString().Replace("&", "");
                if (text.IndexOf("Export As Motion Graphics Template", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    uint menuItemID = GetMenuItemID(hMenu, i);
                    if (menuItemID != uint.MaxValue && menuItemID != 0)
                    {
                        cmdId = menuItemID;
                        parentSubMenu = hMenu;
                        menuPos = i;
                        return true;
                    }
                }
                IntPtr subMenu = GetSubMenu(hMenu, i);
                if (subMenu != IntPtr.Zero && SearchMenuForExport(ownerHwnd, subMenu, out cmdId, out parentSubMenu, out menuPos))
                {
                    return true;
                }
            }
            return false;
        }

        private static IntPtr FindDialogByTitle(uint targetPid, string titleSubstring, bool requireVisible)
        {
            IntPtr match = IntPtr.Zero;
            EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
            {
                if (requireVisible && !IsWindowVisible(hWnd))
                {
                    return true;
                }
                uint lpdwProcessId;
                GetWindowThreadProcessId(hWnd, out lpdwProcessId);
                if (lpdwProcessId != targetPid)
                {
                    return true;
                }
                string winText = GetWinText(hWnd);
                if (winText.IndexOf(titleSubstring, StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    match = hWnd;
                    return false;
                }
                return true;
            }, IntPtr.Zero);
            return match;
        }

        private static IntPtr FindSecondaryPopup(uint targetPid, IntPtr mainHwnd, IntPtr dlgHwnd)
        {
            IntPtr match = IntPtr.Zero;
            EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
            {
                if (!IsWindowVisible(hWnd))
                {
                    return true;
                }
                if (hWnd == mainHwnd || hWnd == dlgHwnd)
                {
                    return true;
                }
                uint lpdwProcessId;
                GetWindowThreadProcessId(hWnd, out lpdwProcessId);
                if (lpdwProcessId != targetPid)
                {
                    return true;
                }
                string winText = GetWinText(hWnd);
                if (string.IsNullOrEmpty(winText))
                {
                    return true;
                }
                if (winText.IndexOf("Export To Motion Graphics Template", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    return true;
                }
                if (winText.IndexOf("Export As Motion Graphics Template", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    return true;
                }
                if (winText.IndexOf("Compatibility Warning", StringComparison.OrdinalIgnoreCase) >= 0 || winText.IndexOf("Error", StringComparison.OrdinalIgnoreCase) >= 0 || winText.IndexOf("Invalid", StringComparison.OrdinalIgnoreCase) >= 0 || winText.IndexOf("Illegal", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    match = hWnd;
                    return false;
                }
                return true;
            }, IntPtr.Zero);
            return match;
        }

        private static IntPtr FindTopmostEditChild(IntPtr dlgHwnd)
        {
            IntPtr best = IntPtr.Zero;
            int bestTop = int.MaxValue;
            EnumChildWindows(dlgHwnd, delegate(IntPtr hChild, IntPtr lParam)
            {
                string winClass = GetWinClass(hChild);
                if (!string.Equals(winClass, "Edit", StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }
                if (!IsWindowVisible(hChild))
                {
                    return true;
                }
                RECT lpRect;
                if (GetWindowRect(hChild, out lpRect))
                {
                    int num = lpRect.Right - lpRect.Left;
                    int num2 = lpRect.Bottom - lpRect.Top;
                    if (num >= 40 && num2 >= 10 && lpRect.Top < bestTop)
                    {
                        bestTop = lpRect.Top;
                        best = hChild;
                    }
                }
                return true;
            }, IntPtr.Zero);
            return best;
        }

        private static string SanitizeFileStem(string raw)
        {
            if (string.IsNullOrEmpty(raw))
            {
                return "Graphic";
            }
            char[] invalidFileNameChars = Path.GetInvalidFileNameChars();
            StringBuilder stringBuilder = new StringBuilder(raw.Length);
            foreach (char c in raw)
            {
                bool flag = false;
                for (int j = 0; j < invalidFileNameChars.Length; j++)
                {
                    if (c == invalidFileNameChars[j])
                    {
                        flag = true;
                        break;
                    }
                }
                if (!flag && c >= ' ')
                {
                    stringBuilder.Append(c);
                }
            }
            string text = stringBuilder.ToString().Trim().TrimEnd('.');
            if (string.IsNullOrEmpty(text))
            {
                return "Graphic";
            }
            if (text.Length > 80)
            {
                text = text.Substring(0, 80).Trim().TrimEnd('.');
            }
            if (!string.IsNullOrEmpty(text))
            {
                return text;
            }
            return "Graphic";
        }

        private static string PickUniqueStem(string savedDir, string templatesDir, string desiredStem)
        {
            string text = desiredStem;
            int num = 2;
            while (File.Exists(Path.Combine(savedDir, text + ".mogrt")) || File.Exists(Path.Combine(templatesDir, text + ".mogrt")))
            {
                text = desiredStem + " " + num;
                num++;
            }
            return text;
        }

        private static bool IsCompleteMogrtZip(string path)
        {
            try
            {
                FileInfo fileInfo = new FileInfo(path);
                if (!fileInfo.Exists || fileInfo.Length < 100)
                {
                    return false;
                }
                using (FileStream fileStream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
                {
                    byte[] array = new byte[4];
                    if (fileStream.Read(array, 0, 4) != 4)
                    {
                        return false;
                    }
                    if (array[0] != 80 || array[1] != 75)
                    {
                        return false;
                    }
                    int num = (int)Math.Min(fileStream.Length, 65558L);
                    fileStream.Seek(fileStream.Length - num, SeekOrigin.Begin);
                    byte[] array2 = new byte[num];
                    int num2 = fileStream.Read(array2, 0, num);
                    if (num2 < 22)
                    {
                        return false;
                    }
                    for (int num3 = num2 - 22; num3 >= 0; num3--)
                    {
                        if (array2[num3] == 80 && array2[num3 + 1] == 75 && array2[num3 + 2] == 5 && array2[num3 + 3] == 6)
                        {
                            return true;
                        }
                    }
                }
            }
            catch
            {
                return false;
            }
            return false;
        }

        private static bool MoveWithRetries(string srcPath, string dstPath, out string err)
        {
            err = "";
            for (int i = 0; i < 6; i++)
            {
                try
                {
                    if (File.Exists(dstPath))
                    {
                        File.Delete(dstPath);
                    }
                    File.Move(srcPath, dstPath);
                    return true;
                }
                catch (Exception ex)
                {
                    err = ex.Message;
                    Thread.Sleep(80);
                }
            }
            try
            {
                File.Copy(srcPath, dstPath, true);
                for (int j = 0; j < 6; j++)
                {
                    try
                    {
                        File.Delete(srcPath);
                    }
                    catch
                    {
                        Thread.Sleep(80);
                        continue;
                    }
                    break;
                }
                return File.Exists(dstPath);
            }
            catch (Exception ex2)
            {
                err = ex2.Message;
                return false;
            }
        }

        private static int Main(string[] args)
        {
            SetProcessDPIAware();
            if (args.Length < 1 || string.IsNullOrEmpty(args[0]))
            {
                return Emit(false, false, "Missing savedDir argument", "", "");
            }
            string savedDir = args[0];
            string raw = ((args.Length >= 2) ? args[1] : "Graphic");
            if (!Directory.Exists(savedDir))
            {
                Directory.CreateDirectory(savedDir);
            }
            string templatesDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Adobe", "Common", "Motion Graphics Templates");
            if (!Directory.Exists(templatesDir))
            {
                Directory.CreateDirectory(templatesDir);
            }
            uint pid;
            IntPtr mainHwnd;
            uint exportCmdId;
            IntPtr parentSubMenu;
            int subMenuPos;
            if (!FindPremiereWindow(out pid, out mainHwnd, out exportCmdId, out parentSubMenu, out subMenuPos))
            {
                return Emit(false, false, "Premiere Pro window or Export menu item not found", "", "");
            }
            SendMessage(mainHwnd, 279u, parentSubMenu, new IntPtr(subMenuPos));
            uint menuState = GetMenuState(parentSubMenu, exportCmdId, 0u);
            if ((menuState & 3) != 0)
            {
                return Emit(false, true, "Export As Motion Graphics Template is disabled", "", "");
            }
            string desiredStem = SanitizeFileStem(raw);
            string uniqueStem = PickUniqueStem(savedDir, templatesDir, desiredStem);
            string exportPath = Path.Combine(templatesDir, uniqueStem + ".mogrt");
            string savedPath = Path.Combine(savedDir, uniqueStem + ".mogrt");
            PostMessage(mainHwnd, 273u, new IntPtr(exportCmdId), IntPtr.Zero);
            IntPtr dialog = IntPtr.Zero;
            Stopwatch dialogTimer = Stopwatch.StartNew();
            while (dialogTimer.ElapsedMilliseconds < 3500)
            {
                dialog = FindDialogByTitle(pid, "Export As Motion Graphics Template", false);
                if (dialog != IntPtr.Zero)
                {
                    HideDialogVisually(dialog);
                    break;
                }
                Thread.Sleep(2);
            }
            if (dialog == IntPtr.Zero)
            {
                return Emit(false, false, "Export As Motion Graphics Template dialog did not open", "", "");
            }
            IntPtr nameField = IntPtr.Zero;
            Stopwatch nameTimer = Stopwatch.StartNew();
            while (nameTimer.ElapsedMilliseconds < 2500)
            {
                HideDialogVisually(dialog);
                nameField = FindTopmostEditChild(dialog);
                if (nameField != IntPtr.Zero)
                {
                    break;
                }
                Thread.Sleep(10);
            }
            if (nameField == IntPtr.Zero)
            {
                SafeCloseDialog(dialog);
                return Emit(false, false, "Name edit control not found in Export dialog", "", "");
            }
            Thread.Sleep(30);
            HideDialogVisually(dialog);
            SendMessage(nameField, 177u, IntPtr.Zero, new IntPtr(-1));
            SendMessageStr(nameField, 194u, new IntPtr(1), uniqueStem);
            Thread.Sleep(20);
            PostReturnKey(dialog);
            PostReturnKey(nameField);
            HideDialogVisually(dialog);
            Stopwatch exportTimer = Stopwatch.StartNew();
            bool exportComplete = false;
            string dialogError = "";
            while (exportTimer.ElapsedMilliseconds < 15000)
            {
                if (dialog != IntPtr.Zero && IsWindow(dialog))
                {
                    HideDialogVisually(dialog);
                }
                IntPtr popup = FindSecondaryPopup(pid, mainHwnd, dialog);
                if (popup != IntPtr.Zero)
                {
                    string winText = GetWinText(popup);
                    if (winText.IndexOf("Compatibility Warning", StringComparison.OrdinalIgnoreCase) < 0)
                    {
                        SafeCloseDialog(popup);
                        dialogError = "Export blocked by dialog: " + winText;
                        break;
                    }
                    PostReturnKey(popup);
                    Thread.Sleep(100);
                }
                if (IsCompleteMogrtZip(exportPath))
                {
                    exportComplete = true;
                    break;
                }
                Thread.Sleep(40);
            }
            if (!exportComplete)
            {
                if (dialog != IntPtr.Zero && IsWindow(dialog))
                {
                    SafeCloseDialog(dialog);
                }
                return Emit(false, false, string.IsNullOrEmpty(dialogError) ? "Timed out waiting for MOGRT export" : dialogError, "", "");
            }
            Thread.Sleep(60);
            string err;
            if (!MoveWithRetries(exportPath, savedPath, out err))
            {
                return Emit(false, false, "Failed moving MOGRT: " + err, "", "");
            }
            return Emit(true, false, "", savedPath, uniqueStem);
        }
    }
}
