using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace TftGameWatcher {
    [ComImport]
    [Guid("00021401-0000-0000-C000-000000000046")]
    internal class ShellLink {
    }

    [ComImport]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    [Guid("000214F9-0000-0000-C000-000000000046")]
    internal interface IShellLinkW {
        void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszFile, int cchMaxPath, IntPtr pfd, int fFlags);
        void GetIDList(out IntPtr ppidl);
        void SetIDList(IntPtr pidl);
        void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszName, int cchMaxName);
        void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string pszName);
        void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszDir, int cchMaxPath);
        void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string pszDir);
        void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszArgs, int cchMaxPath);
        void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string pszArgs);
        void GetHotkey(out short pwHotkey);
        void SetHotkey(short wHotkey);
        void GetShowCmd(out int piShowCmd);
        void SetShowCmd(int iShowCmd);
        void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszIconPath, int cchIconPath, out int piIcon);
        void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string pszIconPath, int iIcon);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string pszPathRel, int dwReserved);
        void Resolve(IntPtr hwnd, int fFlags);
        void SetPath([MarshalAs(UnmanagedType.LPWStr)] string pszFile);
    }

    internal sealed class WatcherConfig {
        public bool Enabled = false;
        public string Trigger = "client";
        public string Target = "hud";
    }

    internal static class Program {
        private const string MutexName = "Local\\TFT_FLEX_GAME_WATCHER_MUTEX";
        private const string StopEventName = "Local\\TFT_FLEX_GAME_WATCHER_STOP";
        private const string HealthUrl = "http://127.0.0.1:3847/api/health";
        private const string HudLaunchUrl = "http://127.0.0.1:3847/api/hud/launch";

        private static string _appDir = "";
        private static string _settingsFile = "";
        private static string _logFile = "";

        [STAThread]
        private static int Main(string[] args) {
            string exePath = System.Reflection.Assembly.GetExecutingAssembly().Location;
            string exeDir = Path.GetDirectoryName(exePath);
            _appDir = Path.GetFullPath(Path.Combine(exeDir, ".."));
            string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            string dataDir = Path.Combine(appData, "TFT-FLEX", "data");
            try { Directory.CreateDirectory(dataDir); } catch { }
            _settingsFile = Path.Combine(dataDir, "user_settings.json");
            _logFile = Path.Combine(dataDir, "game_watcher.log");

            if (HasArg(args, "--install-startup")) {
                return InstallStartupShortcut(exePath) ? 0 : 1;
            }
            if (HasArg(args, "--remove-startup")) {
                RemoveStartupShortcut();
                return 0;
            }
            if (HasArg(args, "--stop")) {
                SignalStopAndWait();
                return 0;
            }

            EventWaitHandle stopEvent = null;
            Mutex instanceMutex = null;
            bool ownsMutex = false;

            try {
                bool createdEv;
                stopEvent = new EventWaitHandle(false, EventResetMode.ManualReset, StopEventName, out createdEv);
                instanceMutex = new Mutex(false, MutexName);
                try {
                    ownsMutex = instanceMutex.WaitOne(0);
                } catch (AbandonedMutexException) {
                    ownsMutex = true;
                }
                if (!ownsMutex) {
                    stopEvent.Set();
                    try {
                        ownsMutex = instanceMutex.WaitOne(3500);
                    } catch (AbandonedMutexException) {
                        ownsMutex = true;
                    }
                }
                stopEvent.Reset();
            } catch (Exception ex) {
                Log("INIT_SYNC_ERR=" + ex.Message);
            }

            try {
                WatcherConfig cfg = ReadConfig();
                if (!cfg.Enabled) {
                    Log("DISABLED_EXIT");
                    return 0;
                }

                Log(string.Format("START enabled={0} trigger={1} target={2}", cfg.Enabled, cfg.Trigger, cfg.Target));

                bool wasRunning = IsTargetGameRunning(cfg.Trigger);
                DateTime lastTriggerUtc = DateTime.MinValue;

                while (true) {
                    if (stopEvent != null && stopEvent.WaitOne(3000)) {
                        Log("STOP_SIGNALED");
                        break;
                    }

                    cfg = ReadConfig();
                    if (!cfg.Enabled) {
                        Log("DISABLED_EXIT");
                        break;
                    }

                    bool isRunning = IsTargetGameRunning(cfg.Trigger);
                    if (isRunning && !wasRunning) {
                        if ((DateTime.UtcNow - lastTriggerUtc).TotalSeconds >= 15) {
                            lastTriggerUtc = DateTime.UtcNow;
                            Log(string.Format("GAME_DETECTED trigger={0} target={1}", cfg.Trigger, cfg.Target));
                            TriggerAppLaunch(cfg.Target);
                        }
                    }
                    wasRunning = isRunning;
                }
            } finally {
                if (instanceMutex != null && ownsMutex) {
                    try { instanceMutex.ReleaseMutex(); } catch { }
                }
            }

            return 0;
        }

        private static bool HasArg(string[] args, string flag) {
            if (args == null) return false;
            for (int i = 0; i < args.Length; i++) {
                if (string.Equals(args[i], flag, StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        private static string GetStartupShortcutPath() {
            string startupDir = Environment.GetFolderPath(Environment.SpecialFolder.Startup);
            return Path.Combine(startupDir, "TFT FLEX Auto-Launch.lnk");
        }

        private static bool InstallStartupShortcut(string exePath) {
            try {
                string lnkPath = GetStartupShortcutPath();
                string startupDir = Path.GetDirectoryName(lnkPath);
                if (!string.IsNullOrEmpty(startupDir)) {
                    Directory.CreateDirectory(startupDir);
                }
                string localIcon = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "TFT_FLEX",
                    "tft-flex-v2.ico"
                );
                string fallbackIcon = Path.Combine(_appDir, "public", "tft-flex.ico");
                string iconPath = File.Exists(localIcon) ? localIcon : (File.Exists(fallbackIcon) ? fallbackIcon : exePath);

                IShellLinkW link = (IShellLinkW)new ShellLink();
                link.SetPath(exePath);
                link.SetWorkingDirectory(Path.GetDirectoryName(exePath));
                link.SetDescription("Tu dong mo TFT FLEX khi khoi dong DTCL");
                link.SetIconLocation(iconPath, 0);

                IPersistFile file = (IPersistFile)link;
                file.Save(lnkPath, false);
                Log("STARTUP_INSTALLED path=" + lnkPath);
                return File.Exists(lnkPath);
            } catch (Exception ex) {
                Log("STARTUP_INSTALL_ERR=" + ex.Message);
                return false;
            }
        }

        private static void RemoveStartupShortcut() {
            try {
                string lnkPath = GetStartupShortcutPath();
                if (File.Exists(lnkPath)) {
                    File.Delete(lnkPath);
                    Log("STARTUP_REMOVED");
                }
            } catch (Exception ex) {
                Log("STARTUP_REMOVE_ERR=" + ex.Message);
            }
        }

        private static void SignalStopAndWait() {
            try {
                EventWaitHandle ev = EventWaitHandle.OpenExisting(StopEventName);
                ev.Set();
                try {
                    Mutex m = Mutex.OpenExisting(MutexName);
                    if (m.WaitOne(2500)) {
                        try { m.ReleaseMutex(); } catch { }
                    }
                } catch {
                }
            } catch {
            }
        }

        private static WatcherConfig ReadConfig() {
            WatcherConfig cfg = new WatcherConfig();
            if (string.IsNullOrEmpty(_settingsFile) || !File.Exists(_settingsFile)) {
                return cfg;
            }
            try {
                string raw = File.ReadAllText(_settingsFile, Encoding.UTF8);
                Match enM = Regex.Match(raw, "\"autoLaunchEnabled\"\\s*:\\s*(true|false)", RegexOptions.IgnoreCase);
                if (enM.Success) {
                    cfg.Enabled = string.Equals(enM.Groups[1].Value, "true", StringComparison.OrdinalIgnoreCase);
                }
                Match trM = Regex.Match(raw, "\"autoLaunchTrigger\"\\s*:\\s*\"([^\"]+)\"", RegexOptions.IgnoreCase);
                if (trM.Success) {
                    string val = trM.Groups[1].Value.Trim().ToLowerInvariant();
                    cfg.Trigger = (val == "match") ? "match" : "client";
                }
                Match tgM = Regex.Match(raw, "\"autoLaunchTarget\"\\s*:\\s*\"([^\"]+)\"", RegexOptions.IgnoreCase);
                if (tgM.Success) {
                    string val = tgM.Groups[1].Value.Trim().ToLowerInvariant();
                    cfg.Target = (val == "app") ? "app" : "hud";
                }
            } catch {
            }
            return cfg;
        }

        private static bool HasAnyProcess(string processName) {
            Process[] list = null;
            try {
                list = Process.GetProcessesByName(processName);
                return list != null && list.Length > 0;
            } catch {
                return false;
            } finally {
                if (list != null) {
                    for (int i = 0; i < list.Length; i++) {
                        try { list[i].Dispose(); } catch { }
                    }
                }
            }
        }

        private static bool IsTargetGameRunning(string trigger) {
            if (trigger == "match") {
                return HasAnyProcess("League of Legends");
            }
            return HasAnyProcess("LeagueClientUx") || HasAnyProcess("League of Legends");
        }

        private static bool EnsureServerRunning() {
            if (IsServerAlive()) return true;
            string nodeExe = FindNodeExe(_appDir);
            if (string.IsNullOrEmpty(nodeExe)) {
                Log("NODE_MISSING");
                return false;
            }
            try {
                Process.Start(new ProcessStartInfo {
                    FileName = nodeExe,
                    Arguments = "server.js",
                    WorkingDirectory = _appDir,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                });
            } catch (Exception ex) {
                Log("SERVER_START_ERR=" + ex.Message);
                return false;
            }
            for (int i = 0; i < 35; i++) {
                Thread.Sleep(250);
                if (IsServerAlive()) return true;
            }
            Log("SERVER_TIMEOUT");
            return false;
        }

        private static void TriggerAppLaunch(string target) {
            if (target == "app") {
                string launcherExe = Path.Combine(_appDir, "TFT FLEX.exe");
                if (File.Exists(launcherExe)) {
                    try {
                        Process.Start(new ProcessStartInfo {
                            FileName = launcherExe,
                            WorkingDirectory = _appDir,
                            UseShellExecute = true
                        });
                        Log("LAUNCHED_MAIN_APP");
                        return;
                    } catch (Exception ex) {
                        Log("LAUNCH_APP_ERR=" + ex.Message);
                    }
                }
            }

            if (!EnsureServerRunning()) return;
            try {
                var req = (HttpWebRequest)WebRequest.Create(HudLaunchUrl);
                req.Method = "POST";
                req.ContentType = "application/json";
                req.Timeout = 5000;
                byte[] bytes = Encoding.UTF8.GetBytes("{}");
                req.ContentLength = bytes.Length;
                using (Stream st = req.GetRequestStream()) {
                    st.Write(bytes, 0, bytes.Length);
                }
                using (var resp = (HttpWebResponse)req.GetResponse()) {
                    Log("LAUNCHED_HUD status=" + (int)resp.StatusCode);
                }
            } catch (Exception ex) {
                Log("LAUNCH_HUD_ERR=" + ex.Message);
            }
        }

        private static bool IsServerAlive() {
            try {
                var req = (HttpWebRequest)WebRequest.Create(HealthUrl);
                req.Timeout = 1200;
                req.Method = "GET";
                using (var resp = (HttpWebResponse)req.GetResponse()) {
                    return resp.StatusCode == HttpStatusCode.OK;
                }
            } catch {
                return false;
            }
        }

        private static string FindNodeExe(string appDir) {
            string bundled = Path.Combine(appDir, "runtime", "node.exe");
            if (File.Exists(bundled)) return bundled;
            string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[] candidates = new[] {
                Path.Combine(localApp, "Programs", "nodejs", "node.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "nodejs", "node.exe")
            };
            foreach (string c in candidates) {
                if (File.Exists(c)) return c;
            }
            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string dir in pathEnv.Split(Path.PathSeparator)) {
                if (string.IsNullOrWhiteSpace(dir)) continue;
                try {
                    string full = Path.Combine(dir.Trim(), "node.exe");
                    if (File.Exists(full)) return full;
                } catch {
                }
            }
            return null;
        }

        private static void Log(string line) {
            if (string.IsNullOrEmpty(_logFile)) return;
            try {
                File.AppendAllText(
                    _logFile,
                    DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + " " + line + Environment.NewLine,
                    Encoding.UTF8
                );
            } catch {
            }
        }
    }
}
