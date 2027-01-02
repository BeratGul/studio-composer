using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;

namespace SCPProCmd
{
    internal sealed class MenuNameCatalog
    {
        public readonly HashSet<string> Edit = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        public readonly HashSet<string> Copy = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        public readonly HashSet<string> Paste = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        public readonly HashSet<string> Clip = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        public readonly HashSet<string> Group = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        public static void AddAll(HashSet<string> set, params string[] values)
        {
            for (int i = 0; i < values.Length; i++)
            {
                string cleaned = Program.CleanMenuText(values[i]);
                if (cleaned.Length > 0) set.Add(cleaned);
            }
        }
    }

    internal static class Program
    {
        private const uint WM_COMMAND = 0x0111;
        private const uint MF_BYPOSITION = 0x00000400;
        private const uint MF_STRING = 0x00000000;
        private const uint MF_POPUP = 0x00000010;
        private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
        private const uint TH32CS_SNAPPROCESS = 0x00000002;
        private static readonly IntPtr INVALID_HANDLE_VALUE = new IntPtr(-1);

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct PROCESSENTRY32W
        {
            public uint dwSize;
            public uint cntUsage;
            public uint th32ProcessID;
            public IntPtr th32DefaultHeapID;
            public uint th32ModuleID;
            public uint cntThreads;
            public uint th32ParentProcessID;
            public int pcPriClassBase;
            public uint dwFlags;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
            public string szExeFile;
        }

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        private static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern IntPtr GetMenu(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern int GetMenuItemCount(IntPtr hMenu);

        [DllImport("user32.dll")]
        private static extern uint GetMenuItemID(IntPtr hMenu, int nPos);

        [DllImport("user32.dll")]
        private static extern IntPtr GetSubMenu(IntPtr hMenu, int nPos);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "GetMenuStringW")]
        private static extern int GetMenuStringW(IntPtr hMenu, uint uIDItem, StringBuilder lpString, int cchMax, uint flags);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageW")]
        private static extern IntPtr SendMessageW(IntPtr hWnd, uint msg, UIntPtr wParam, IntPtr lParam);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr hObject);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "QueryFullProcessImageNameW", SetLastError = true)]
        private static extern bool QueryFullProcessImageNameW(IntPtr hProcess, uint dwFlags, StringBuilder lpExeName, ref int lpdwSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr CreateToolhelp32Snapshot(uint dwFlags, uint th32ProcessID);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "Process32FirstW", SetLastError = true)]
        private static extern bool Process32FirstW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "Process32NextW", SetLastError = true)]
        private static extern bool Process32NextW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);

        // Used strictly by --selftest to exercise real Win32 HMENU/GetMenuStringW resolution without Premiere running
        [DllImport("user32.dll")]
        private static extern IntPtr CreateMenu();

        [DllImport("user32.dll")]
        private static extern IntPtr CreatePopupMenu();

        [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "AppendMenuW")]
        private static extern bool AppendMenuW(IntPtr hMenu, uint uFlags, UIntPtr uIDNewItem, string lpNewItem);

        [DllImport("user32.dll")]
        private static extern bool DestroyMenu(IntPtr hMenu);

        private static readonly Regex CjkMnemonicWithAmpRegex = new Regex(@"[\(\uFF08]&[A-Za-z0-9][\)\uFF09]", RegexOptions.CultureInvariant);
        private static readonly Regex TrailingPlainMnemonicRegex = new Regex(@"\s*[\(\uFF08][A-Za-z0-9][\)\uFF09]\s*$", RegexOptions.CultureInvariant);
        private static readonly Regex MultiSpaceRegex = new Regex(@"\s+", RegexOptions.CultureInvariant);

        private static readonly MenuNameCatalog BuiltInCatalog = CreateBuiltInCatalog();

        private static uint _explicitTargetPid = 0;
        private static IntPtr _cachedHwnd = IntPtr.Zero;
        private static uint _cachedPid = 0;
        private static readonly Dictionary<string, uint> _cachedCmdIds = new Dictionary<string, uint>(StringComparer.OrdinalIgnoreCase);
        private static string _cachedDynamicDictDir = null;
        private static MenuNameCatalog _cachedDynamicCatalog = null;

        private static MenuNameCatalog CreateBuiltInCatalog()
        {
            // Verified against Adobe Premiere Pro 2026 & 2027 Dictionaries/*/zdictionary_PPRO_*.dat
            // Covers all 10 official Premiere UI locales (en_US, de_DE, es_ES, fr_FR, it_IT, ja_JP, ko_KR, pt_BR, ru_RU, zh_CN) + zh_TW.
            // Note: Traditional Chinese "複製" is intentionally omitted because it means "Duplicate" in Japanese Premiere.
            MenuNameCatalog c = new MenuNameCatalog();
            MenuNameCatalog.AddAll(c.Edit,
                "Edit", "Bearbeiten", "Edición", "Édition", "Edition", "Modifica", "編集", "편집", "Editar", "Изменить", "编辑", "編輯");
            MenuNameCatalog.AddAll(c.Copy,
                "Copy", "Kopieren", "Copiar", "Copier", "Copia", "コピー", "복사", "Копировать", "复制", "拷貝");
            MenuNameCatalog.AddAll(c.Paste,
                "Paste", "Einfügen", "Pegar", "Coller", "Incolla", "ペースト", "貼り付け", "붙여넣기", "Colar", "Вставить", "粘贴", "貼上");
            MenuNameCatalog.AddAll(c.Clip,
                "Clip", "Elément", "Élément", "クリップ", "클립", "Clipe", "Клип", "剪辑", "剪輯", "片段");
            MenuNameCatalog.AddAll(c.Group,
                "Group", "Gruppieren", "Agrupar", "Associer", "Raggruppa", "グループ化", "グループ", "그룹화", "그룹",
                "Группа", "Группировать", "编组", "群組");
            return c;
        }

        internal static string CleanMenuText(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return string.Empty;
            string s = raw;
            int commentIdx = s.IndexOf("#{comment}", StringComparison.Ordinal);
            if (commentIdx >= 0) s = s.Substring(0, commentIdx);
            int tabIdx = s.IndexOf('\t');
            if (tabIdx >= 0) s = s.Substring(0, tabIdx);

            // Strip CJK accelerator suffixes like "(&E)" before removing individual "&" mnemonics
            s = CjkMnemonicWithAmpRegex.Replace(s, string.Empty);
            s = s.Replace("&", string.Empty);
            s = s.Replace('\u2019', '\'').Replace('\u2018', '\'');
            s = s.Trim();
            s = s.TrimEnd('.', '\u2026', ' ', '\t');

            // If an OS/host stripped "&" before inserting into HMENU, strip trailing "(E)" when preceded by non-ASCII
            if (HasNonAscii(s))
            {
                s = TrailingPlainMnemonicRegex.Replace(s, string.Empty).TrimEnd('.', '\u2026', ' ', '\t');
            }
            return MultiSpaceRegex.Replace(s, " ").Trim();
        }

        private static bool HasNonAscii(string s)
        {
            for (int i = 0; i < s.Length; i++)
            {
                if (s[i] > 127) return true;
            }
            return false;
        }

        internal static string ExtractNormalizedShortcut(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return string.Empty;
            int tabIdx = raw.IndexOf('\t');
            if (tabIdx < 0 || tabIdx + 1 >= raw.Length) return string.Empty;
            string sc = raw.Substring(tabIdx + 1).Trim().ToUpperInvariant();
            sc = MultiSpaceRegex.Replace(sc, string.Empty);
            if (sc.StartsWith("STRG+", StringComparison.Ordinal))
            {
                sc = "CTRL+" + sc.Substring(5);
            }
            return sc;
        }

        private static string GetMenuItemRawText(IntPtr hMenu, int pos)
        {
            StringBuilder sb = new StringBuilder(256);
            int len = GetMenuStringW(hMenu, (uint)pos, sb, sb.Capacity, MF_BYPOSITION);
            if (len <= 0) return string.Empty;
            return sb.ToString();
        }

        private static bool IsValidCommandId(uint id)
        {
            return id != 0 && id != uint.MaxValue;
        }

        private static uint FindDirectChildByNames(IntPtr hSubMenu, HashSet<string> targetNames)
        {
            if (hSubMenu == IntPtr.Zero || targetNames == null || targetNames.Count == 0) return 0;
            int count = GetMenuItemCount(hSubMenu);
            for (int i = 0; i < count; i++)
            {
                string cleaned = CleanMenuText(GetMenuItemRawText(hSubMenu, i));
                if (cleaned.Length > 0 && targetNames.Contains(cleaned))
                {
                    uint id = GetMenuItemID(hSubMenu, i);
                    if (IsValidCommandId(id)) return id;
                }
            }
            return 0;
        }

        private static IntPtr FindSubMenuByNames(IntPtr hParentMenu, HashSet<string> targetNames)
        {
            if (hParentMenu == IntPtr.Zero || targetNames == null || targetNames.Count == 0) return IntPtr.Zero;
            int count = GetMenuItemCount(hParentMenu);
            for (int i = 0; i < count; i++)
            {
                IntPtr sub = GetSubMenu(hParentMenu, i);
                if (sub == IntPtr.Zero) continue;
                string cleaned = CleanMenuText(GetMenuItemRawText(hParentMenu, i));
                if (cleaned.Length > 0 && targetNames.Contains(cleaned))
                {
                    return sub;
                }
            }
            return IntPtr.Zero;
        }

        private static uint FindDirectChildByShortcut(IntPtr hSubMenu, string expectedShortcut)
        {
            if (hSubMenu == IntPtr.Zero || string.IsNullOrEmpty(expectedShortcut)) return 0;
            int count = GetMenuItemCount(hSubMenu);
            for (int i = 0; i < count; i++)
            {
                string sc = ExtractNormalizedShortcut(GetMenuItemRawText(hSubMenu, i));
                if (string.Equals(sc, expectedShortcut, StringComparison.Ordinal))
                {
                    uint id = GetMenuItemID(hSubMenu, i);
                    if (IsValidCommandId(id)) return id;
                }
            }
            return 0;
        }

        private static uint TryResolveByCatalog(IntPtr hMenu, string cmd, MenuNameCatalog catalog)
        {
            if (hMenu == IntPtr.Zero || catalog == null) return 0;
            if (cmd == "copy")
            {
                IntPtr editSub = FindSubMenuByNames(hMenu, catalog.Edit);
                return FindDirectChildByNames(editSub, catalog.Copy);
            }
            if (cmd == "paste")
            {
                IntPtr editSub = FindSubMenuByNames(hMenu, catalog.Edit);
                return FindDirectChildByNames(editSub, catalog.Paste);
            }
            if (cmd == "group")
            {
                IntPtr clipSub = FindSubMenuByNames(hMenu, catalog.Clip);
                return FindDirectChildByNames(clipSub, catalog.Group);
            }
            return 0;
        }

        private static uint TryResolveByShortcutFallback(IntPtr hMenu, string cmd, MenuNameCatalog primaryCatalog, MenuNameCatalog fallbackCatalog)
        {
            if (hMenu == IntPtr.Zero) return 0;
            int topCount = GetMenuItemCount(hMenu);
            if (cmd == "copy" || cmd == "paste")
            {
                string shortcut = cmd == "copy" ? "CTRL+C" : "CTRL+V";
                IntPtr editSub = primaryCatalog != null ? FindSubMenuByNames(hMenu, primaryCatalog.Edit) : IntPtr.Zero;
                if (editSub == IntPtr.Zero && fallbackCatalog != null) editSub = FindSubMenuByNames(hMenu, fallbackCatalog.Edit);
                if (editSub == IntPtr.Zero && topCount > 1) editSub = GetSubMenu(hMenu, 1);
                return FindDirectChildByShortcut(editSub, shortcut);
            }
            if (cmd == "group")
            {
                IntPtr clipSub = primaryCatalog != null ? FindSubMenuByNames(hMenu, primaryCatalog.Clip) : IntPtr.Zero;
                if (clipSub == IntPtr.Zero && fallbackCatalog != null) clipSub = FindSubMenuByNames(hMenu, fallbackCatalog.Clip);
                if (clipSub == IntPtr.Zero && topCount > 2) clipSub = GetSubMenu(hMenu, 2);
                return FindDirectChildByShortcut(clipSub, "CTRL+G");
            }
            return 0;
        }

        internal static MenuNameCatalog LoadPremiereDictionaries(string dictionariesRootDir)
        {
            MenuNameCatalog dyn = new MenuNameCatalog();
            if (string.IsNullOrEmpty(dictionariesRootDir) || !Directory.Exists(dictionariesRootDir)) return dyn;

            string[] files;
            try
            {
                files = Directory.GetFiles(dictionariesRootDir, "zdictionary_PPRO_*.dat", SearchOption.AllDirectories);
            }
            catch
            {
                return dyn;
            }

            for (int f = 0; f < files.Length; f++)
            {
                try
                {
                    using (StreamReader sr = new StreamReader(files[f], Encoding.UTF8, true))
                    {
                        string line;
                        while ((line = sr.ReadLine()) != null)
                        {
                            if (line.IndexOf("$$$/Premiere/Menu/MainMenu/", StringComparison.Ordinal) < 0) continue;
                            int eqIdx = line.IndexOf('=');
                            if (eqIdx <= 0 || eqIdx + 1 >= line.Length) continue;
                            string key = line.Substring(0, eqIdx).Trim().Trim('"');
                            string val = line.Substring(eqIdx + 1).Trim();
                            if (val.EndsWith("\"", StringComparison.Ordinal)) val = val.Substring(0, val.Length - 1);
                            string cleaned = CleanMenuText(val);
                            if (cleaned.Length == 0) continue;

                            if (key == "$$$/Premiere/Menu/MainMenu/Edit") dyn.Edit.Add(cleaned);
                            else if (key == "$$$/Premiere/Menu/MainMenu/Edit/Copy") dyn.Copy.Add(cleaned);
                            else if (key == "$$$/Premiere/Menu/MainMenu/Edit/Paste") dyn.Paste.Add(cleaned);
                            else if (key == "$$$/Premiere/Menu/MainMenu/Clip") dyn.Clip.Add(cleaned);
                            else if (key == "$$$/Premiere/Menu/MainMenu/Clip/Group") dyn.Group.Add(cleaned);
                        }
                    }
                }
                catch
                {
                    // Skip unreadable dictionary files
                }
            }
            return dyn;
        }

        private static string GetProcessDictionariesDir(uint pid)
        {
            if (pid == 0) return null;
            IntPtr hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
            if (hProc == IntPtr.Zero) return null;
            try
            {
                StringBuilder sb = new StringBuilder(1024);
                int size = sb.Capacity;
                if (!QueryFullProcessImageNameW(hProc, 0, sb, ref size) || size <= 0) return null;
                string exeDir = Path.GetDirectoryName(sb.ToString(0, size));
                if (string.IsNullOrEmpty(exeDir)) return null;
                string dictDir = Path.Combine(exeDir, "Dictionaries");
                return Directory.Exists(dictDir) ? dictDir : null;
            }
            catch
            {
                return null;
            }
            finally
            {
                CloseHandle(hProc);
            }
        }

        private static MenuNameCatalog GetCachedDynamicCatalog(string dictRootDir)
        {
            if (string.IsNullOrEmpty(dictRootDir)) return null;
            if (string.Equals(_cachedDynamicDictDir, dictRootDir, StringComparison.OrdinalIgnoreCase) && _cachedDynamicCatalog != null)
            {
                return _cachedDynamicCatalog;
            }
            _cachedDynamicDictDir = dictRootDir;
            _cachedDynamicCatalog = LoadPremiereDictionaries(dictRootDir);
            return _cachedDynamicCatalog;
        }

        internal static uint ResolveCommandId(IntPtr hMenu, string cmd, string dictRootDir)
        {
            if (hMenu == IntPtr.Zero || string.IsNullOrEmpty(cmd)) return 0;
            string normCmd = cmd.Trim().ToLowerInvariant();
            if (normCmd != "copy" && normCmd != "paste" && normCmd != "group") return 0;

            // Tier 1: Built-in verified Adobe 10-locale MainMenu catalog (zero disk I/O)
            uint id = TryResolveByCatalog(hMenu, normCmd, BuiltInCatalog);
            if (IsValidCommandId(id)) return id;

            // Tier 2: Dynamic lookup from Premiere's own Dictionaries/*/zdictionary_PPRO_*.dat (future locales)
            MenuNameCatalog dyn = GetCachedDynamicCatalog(dictRootDir);
            if (dyn != null)
            {
                id = TryResolveByCatalog(hMenu, normCmd, dyn);
                if (IsValidCommandId(id)) return id;
            }

            // Tier 3: Exact keyboard-shortcut suffix fallback (Ctrl+C / Ctrl+V / Ctrl+G) inside Edit/Clip
            return TryResolveByShortcutFallback(hMenu, normCmd, dyn, BuiltInCatalog);
        }

        private static uint FindAncestorPremierePid()
        {
            IntPtr snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if (snap == IntPtr.Zero || snap == INVALID_HANDLE_VALUE) return 0;
            try
            {
                Dictionary<uint, uint> parentMap = new Dictionary<uint, uint>();
                Dictionary<uint, string> nameMap = new Dictionary<uint, string>();
                PROCESSENTRY32W entry = new PROCESSENTRY32W();
                entry.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32W));
                if (Process32FirstW(snap, ref entry))
                {
                    do
                    {
                        parentMap[entry.th32ProcessID] = entry.th32ParentProcessID;
                        nameMap[entry.th32ProcessID] = entry.szExeFile ?? string.Empty;
                        entry.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32W));
                    } while (Process32NextW(snap, ref entry));
                }

                uint curPid = (uint)Process.GetCurrentProcess().Id;
                HashSet<uint> visited = new HashSet<uint>();
                for (int hop = 0; hop < 16; hop++)
                {
                    uint parentPid;
                    if (!parentMap.TryGetValue(curPid, out parentPid) || parentPid == 0 || !visited.Add(parentPid))
                    {
                        break;
                    }
                    string exeName;
                    if (nameMap.TryGetValue(parentPid, out exeName) &&
                        exeName.IndexOf("Premiere", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        return parentPid;
                    }
                    curPid = parentPid;
                }
            }
            catch { }
            finally
            {
                CloseHandle(snap);
            }
            return 0;
        }

        private static IntPtr FindMainWindowForPids(HashSet<uint> targetPids, out uint matchedPid)
        {
            IntPtr mainHwnd = IntPtr.Zero;
            uint foundPid = 0;
            if (targetPids == null || targetPids.Count == 0)
            {
                matchedPid = 0;
                return IntPtr.Zero;
            }
            EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
            {
                uint pid;
                GetWindowThreadProcessId(hWnd, out pid);
                if (!targetPids.Contains(pid)) return true;
                if (!IsWindowVisible(hWnd)) return true;
                if (GetMenu(hWnd) == IntPtr.Zero) return true;
                mainHwnd = hWnd;
                foundPid = pid;
                return false;
            }, IntPtr.Zero);
            matchedPid = foundPid;
            return mainHwnd;
        }

        private static IntPtr FindPremiereMainWindow(out uint foundPid)
        {
            foundPid = 0;

            // Strict PID mode when caller passed --pid <id>: never leak commands to another Premiere instance
            if (_explicitTargetPid != 0)
            {
                HashSet<uint> only = new HashSet<uint>();
                only.Add(_explicitTargetPid);
                return FindMainWindowForPids(only, out foundPid);
            }

            // Prefer the Premiere instance that owns this CEP panel (walks parent PID chain)
            uint ancestorPid = FindAncestorPremierePid();
            if (ancestorPid != 0)
            {
                HashSet<uint> ancSet = new HashSet<uint>();
                ancSet.Add(ancestorPid);
                IntPtr ancHwnd = FindMainWindowForPids(ancSet, out foundPid);
                if (ancHwnd != IntPtr.Zero) return ancHwnd;
                // Do not jump to a different Premiere version when our owning Premiere ancestor is known
                return IntPtr.Zero;
            }

            // Standalone CLI invocation (not launched from CEP): fall back to any visible Premiere Pro window
            HashSet<uint> premierePids = new HashSet<uint>();
            Process[] procs = Process.GetProcesses();
            for (int i = 0; i < procs.Length; i++)
            {
                Process p = procs[i];
                try
                {
                    if (p.ProcessName.IndexOf("Premiere", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        premierePids.Add((uint)p.Id);
                    }
                }
                catch { }
                finally
                {
                    try { p.Dispose(); } catch { }
                }
            }
            return FindMainWindowForPids(premierePids, out foundPid);
        }

        private static bool EnsureCachedWindow(out string err)
        {
            err = null;
            if (_cachedHwnd != IntPtr.Zero && IsWindow(_cachedHwnd) && IsWindowVisible(_cachedHwnd) && GetMenu(_cachedHwnd) != IntPtr.Zero)
            {
                return true;
            }
            uint pid;
            IntPtr hwnd = FindPremiereMainWindow(out pid);
            if (hwnd == IntPtr.Zero)
            {
                _cachedHwnd = IntPtr.Zero;
                _cachedPid = 0;
                _cachedCmdIds.Clear();
                err = "Premiere Pro window not found";
                return false;
            }
            if (hwnd != _cachedHwnd)
            {
                _cachedHwnd = hwnd;
                _cachedPid = pid;
                _cachedCmdIds.Clear();
            }
            return true;
        }

        private static bool ExecuteCommand(string rawCmd, out string err)
        {
            err = null;
            string cmd = (rawCmd ?? string.Empty).Trim().ToLowerInvariant();
            if (cmd == "ping") return true;

            if (cmd == "adjustmentlayer")
            {
                // Premiere's main menu only has File > New > Adjustment Layer (modal dialog), not timeline clip toggle cmd.clip.adjustmentlayer
                err = "Adjustment layer toggle is not available in Premiere main menu";
                return false;
            }

            if (!EnsureCachedWindow(out err)) return false;

            IntPtr hMenu = GetMenu(_cachedHwnd);
            if (hMenu == IntPtr.Zero)
            {
                _cachedHwnd = IntPtr.Zero;
                _cachedCmdIds.Clear();
                err = "Premiere Pro window not found";
                return false;
            }

            if (cmd == "warm")
            {
                string dictDir = GetProcessDictionariesDir(_cachedPid);
                string[] all = new string[] { "copy", "paste", "group" };
                for (int i = 0; i < all.Length; i++)
                {
                    if (!_cachedCmdIds.ContainsKey(all[i]))
                    {
                        uint cid = ResolveCommandId(hMenu, all[i], dictDir);
                        if (IsValidCommandId(cid)) _cachedCmdIds[all[i]] = cid;
                    }
                }
                return true;
            }

            if (cmd != "copy" && cmd != "paste" && cmd != "group")
            {
                err = "Menu command not found: " + rawCmd;
                return false;
            }

            uint cmdId;
            if (!_cachedCmdIds.TryGetValue(cmd, out cmdId) || !IsValidCommandId(cmdId))
            {
                string dictDir = GetProcessDictionariesDir(_cachedPid);
                cmdId = ResolveCommandId(hMenu, cmd, dictDir);
                if (!IsValidCommandId(cmdId))
                {
                    err = "Menu command not found: " + cmd;
                    return false;
                }
                _cachedCmdIds[cmd] = cmdId;
            }

            SendMessageW(_cachedHwnd, WM_COMMAND, new UIntPtr(cmdId), IntPtr.Zero);
            return true;
        }

        private static int RunDaemon()
        {
            string line;
            while ((line = Console.ReadLine()) != null)
            {
                string cmd = line.Trim().ToLowerInvariant();
                if (cmd.Length == 0) continue;
                if (cmd == "quit" || cmd == "exit")
                {
                    Console.Out.WriteLine("OK");
                    Console.Out.Flush();
                    return 0;
                }
                string err;
                if (ExecuteCommand(cmd, out err))
                {
                    Console.Out.WriteLine("OK");
                }
                else
                {
                    Console.Out.WriteLine("ERR:" + (err ?? "Unknown error"));
                }
                Console.Out.Flush();
            }
            return 0;
        }

        private static UIntPtr MenuHandleToUIntPtr(IntPtr h)
        {
            return IntPtr.Size == 8
                ? new UIntPtr(unchecked((ulong)h.ToInt64()))
                : new UIntPtr(unchecked((uint)h.ToInt32()));
        }

        private static IntPtr BuildSyntheticPremiereMenu(
            string fileLbl, string editLbl, string copyLbl, string pasteLbl, string clipLbl, string groupLbl, string extraEditTopLbl)
        {
            IntPtr bar = CreateMenu();
            IntPtr fileMenu = CreatePopupMenu();
            AppendMenuW(fileMenu, MF_STRING, new UIntPtr(1001), "Sequence...");
            AppendMenuW(bar, MF_POPUP, MenuHandleToUIntPtr(fileMenu), fileLbl);

            IntPtr editMenu = CreatePopupMenu();
            if (!string.IsNullOrEmpty(extraEditTopLbl))
            {
                // Trap item placed above Copy (e.g. Japanese "複製" = Duplicate)
                AppendMenuW(editMenu, MF_STRING, new UIntPtr(2050), extraEditTopLbl);
            }
            AppendMenuW(editMenu, MF_STRING, new UIntPtr(2001), copyLbl);
            AppendMenuW(editMenu, MF_STRING, new UIntPtr(2002), pasteLbl);
            // Trap: Paste Attributes with Ctrl+Alt+V must never be matched as Paste
            AppendMenuW(editMenu, MF_STRING, new UIntPtr(2099), "Paste Special\tCtrl+Alt+V");
            AppendMenuW(bar, MF_POPUP, MenuHandleToUIntPtr(editMenu), editLbl);

            IntPtr clipMenu = CreatePopupMenu();
            AppendMenuW(clipMenu, MF_STRING, new UIntPtr(3001), groupLbl);
            AppendMenuW(bar, MF_POPUP, MenuHandleToUIntPtr(clipMenu), clipLbl);
            return bar;
        }

        private static int RunSelfTest()
        {
            // Authentic strings straight from Adobe Premiere Pro 2026/2027 Dictionaries/*/zdictionary_PPRO_*.dat
            string[][] locales = new string[][]
            {
                new[] { "en_US", "&File", "&Edit", "Cop&y\tCtrl+C", "&Paste\tCtrl+V", "&Clip", "&Group\tCtrl+G", null },
                new[] { "de_DE", "&Datei", "B&earbeiten", "Kop&ieren\tStrg+C", "&Einf\u00FCgen\tStrg+V", "&Clip", "&Gruppieren\tStrg+G", null },
                new[] { "es_ES", "&Archivo", "&Edici\u00F3n", "Cop&iar\tCtrl+C", "&Pegar\tCtrl+V", "&Clip", "A&grupar\tCtrl+G", null },
                new[] { "fr_FR", "&Fichier", "&\u00C9dition", "Cop&ier\tCtrl+C", "C&oller\tCtrl+V", "E&l\u00E9ment", "&Associer\tCtrl+G", null },
                new[] { "it_IT", "&File", "&Modifica", "&Copia\tCtrl+C", "Inco&lla\tCtrl+V", "&Clip", "Ra&ggruppa\tCtrl+G", null },
                // Japanese includes "複製" (Duplicate) above Copy to verify Duplicate is never matched as Copy
                new[] { "ja_JP", "\u30D5\u30A1\u30A4\u30EB(&F)", "\u7DE8\u96C6(&E)", "\u30B3\u30D4\u30FC(&Y)\tCtrl+C", "\u30DA\u30FC\u30B9\u30C8(&P)\tCtrl+V", "\u30AF\u30EA\u30C3\u30D7(&C)", "\u30B0\u30EB\u30FC\u30D7\u5316(&G)\tCtrl+G", "\u8907\u88FD(&D)" },
                new[] { "ko_KR", "\uD30C\uC77C(&F)", "\uD3B8\uC9D1(&E)", "\uBCF5\uC0AC(&Y)\tCtrl+C", "\uBD99\uC5EC\uB123\uAE30(&P)\tCtrl+V", "\uD074\uB9BD(&C)", "\uADF8\uB8F9\uD654(&G)\tCtrl+G", null },
                new[] { "pt_BR", "&Arquivo", "&Editar", "Cop&iar\tCtrl+C", "Col&ar\tCtrl+V", "&Clipe", "&Agrupar\tCtrl+G", null },
                new[] { "ru_RU", "&\u0424\u0430\u0439\u043B", "&\u0418\u0437\u043C\u0435\u043D\u0438\u0442\u044C", "\u041A&\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C\tCtrl+C", "\u0412&\u0441\u0442\u0430\u0432\u0438\u0442\u044C\tCtrl+V", "&\u041A\u043B\u0438\u043F", "&\u0413\u0440\u0443\u043F\u043F\u0430\tCtrl+G", null },
                new[] { "zh_CN", "\u6587\u4EF6(&F)", "\u7F16\u8F91(&E)", "\u590D\u5236(&Y)\tCtrl+C", "\u7C98\u8D34(&P)\tCtrl+V", "\u526A\u8F91(&C)", "\u7F16\u7EC4(&G)\tCtrl+G", null },
                // Stripped-& CJK labels (e.g. OS stripped '&' before HMENU)
                new[] { "ja_JP_noamp", "\u30D5\u30A1\u30A4\u30EB(F)", "\u7DE8\u96C6(E)", "\u30B3\u30D4\u30FC(Y)", "\u30DA\u30FC\u30B9\u30C8(P)", "\u30AF\u30EA\u30C3\u30D7(C)", "\u30B0\u30EB\u30FC\u30D7\u5316(G)", null }
            };

            for (int i = 0; i < locales.Length; i++)
            {
                string[] L = locales[i];
                IntPtr bar = BuildSyntheticPremiereMenu(L[1], L[2], L[3], L[4], L[5], L[6], L[7]);
                try
                {
                    if (ResolveCommandId(bar, "copy", null) != 2001) { Console.Error.WriteLine("FAIL copy " + L[0]); return 1; }
                    if (ResolveCommandId(bar, "paste", null) != 2002) { Console.Error.WriteLine("FAIL paste " + L[0]); return 1; }
                    if (ResolveCommandId(bar, "group", null) != 3001) { Console.Error.WriteLine("FAIL group " + L[0]); return 1; }
                    if (ResolveCommandId(bar, "adjustmentlayer", null) != 0) { Console.Error.WriteLine("FAIL adjustmentlayer must not resolve main menu"); return 1; }
                }
                finally
                {
                    DestroyMenu(bar);
                }
            }

            // Tier 3 test: Unknown locale with Strg+ (German-style) and Ctrl+ shortcuts (no dictionary)
            IntPtr trBar = BuildSyntheticPremiereMenu(
                "&Dosya", "D&\u00FCzenle", "&Kopyala\tStrg+C", "&Yap\u0131\u015Ft\u0131r\tStrg+V",
                "&Klip", "&Grupla\tCtrl+G", null);
            try
            {
                if (ResolveCommandId(trBar, "copy", null) != 2001) { Console.Error.WriteLine("FAIL shortcut fallback copy"); return 1; }
                if (ResolveCommandId(trBar, "paste", null) != 2002) { Console.Error.WriteLine("FAIL shortcut fallback paste"); return 1; }
                if (ResolveCommandId(trBar, "group", null) != 3001) { Console.Error.WriteLine("FAIL shortcut fallback group"); return 1; }
            }
            finally
            {
                DestroyMenu(trBar);
            }

            // Tier 2 test: Unknown locale with NO shortcuts + Adobe #{comment} suffixes resolved via dynamic zdictionary_PPRO_*.dat
            string tmpDir = Path.Combine(Path.GetTempPath(), "sc_pprocmd_test_" + Guid.NewGuid().ToString("N"));
            try
            {
                string trDictDir = Path.Combine(tmpDir, "tr_TR");
                Directory.CreateDirectory(trDictDir);
                File.WriteAllText(Path.Combine(trDictDir, "zdictionary_PPRO_tr_TR.dat"),
                    "\"$$$/Premiere/Menu/MainMenu/Edit=D&\u00FCzenle#{comment}DVAGE-100\"\r\n" +
                    "\"$$$/Premiere/Menu/MainMenu/Edit/Copy=&Kopyala#{comment}DVAGE-101\"\r\n" +
                    "\"$$$/Premiere/Menu/MainMenu/Edit/Paste=&Yap\u0131\u015Ft\u0131r\"\r\n" +
                    "\"$$$/Premiere/Menu/MainMenu/Clip=&Klip\"\r\n" +
                    "\"$$$/Premiere/Menu/MainMenu/Clip/Group=&Grupla\"\r\n",
                    new UTF8Encoding(true));

                IntPtr trNoShortcutBar = BuildSyntheticPremiereMenu(
                    "&Dosya", "D&\u00FCzenle", "&Kopyala", "&Yap\u0131\u015Ft\u0131r",
                    "&Klip", "&Grupla", null);
                try
                {
                    if (ResolveCommandId(trNoShortcutBar, "copy", tmpDir) != 2001) { Console.Error.WriteLine("FAIL dict fallback copy"); return 1; }
                    if (ResolveCommandId(trNoShortcutBar, "paste", tmpDir) != 2002) { Console.Error.WriteLine("FAIL dict fallback paste"); return 1; }
                    if (ResolveCommandId(trNoShortcutBar, "group", tmpDir) != 3001) { Console.Error.WriteLine("FAIL dict fallback group"); return 1; }
                }
                finally
                {
                    DestroyMenu(trNoShortcutBar);
                }
            }
            finally
            {
                try { Directory.Delete(tmpDir, true); } catch { }
            }

            // Strict --pid isolation check: non-existent PID must fail rather than jumping to another Premiere window
            _explicitTargetPid = 999999;
            try
            {
                uint pidOut;
                if (FindPremiereMainWindow(out pidOut) != IntPtr.Zero)
                {
                    Console.Error.WriteLine("FAIL explicit --pid must not match unrelated windows");
                    return 1;
                }
            }
            finally
            {
                _explicitTargetPid = 0;
            }

            Console.Out.WriteLine("SELFTEST_OK");
            return 0;
        }

        private static int Main(string[] args)
        {
            try
            {
                Console.InputEncoding = new UTF8Encoding(false);
                Console.OutputEncoding = new UTF8Encoding(false);
            }
            catch { }

            if (args == null || args.Length == 0)
            {
                Console.Error.WriteLine("Usage: SC_PProCmd.exe [--pid <pid>] <copy|paste|group|--daemon>");
                return 1;
            }

            int argIdx = 0;
            if (args.Length >= 2 && string.Equals(args[0], "--pid", StringComparison.OrdinalIgnoreCase))
            {
                uint parsedPid;
                if (uint.TryParse(args[1], out parsedPid) && parsedPid > 0)
                {
                    _explicitTargetPid = parsedPid;
                }
                argIdx = 2;
            }

            if (argIdx >= args.Length)
            {
                Console.Error.WriteLine("Usage: SC_PProCmd.exe [--pid <pid>] <copy|paste|group|--daemon>");
                return 1;
            }

            string first = (args[argIdx] ?? string.Empty).Trim();
            if (string.Equals(first, "--daemon", StringComparison.OrdinalIgnoreCase))
            {
                return RunDaemon();
            }
            if (string.Equals(first, "--selftest", StringComparison.OrdinalIgnoreCase))
            {
                return RunSelfTest();
            }

            string err;
            if (ExecuteCommand(first, out err))
            {
                Console.Out.WriteLine("OK");
                return 0;
            }

            Console.Error.WriteLine(err ?? ("SC_PProCmd failed: " + first));
            return 1;
        }
    }
}
