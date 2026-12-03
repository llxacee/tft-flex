using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

namespace TftFlexLauncher {
    internal static class Program {
        private const string HealthUrl = "http://127.0.0.1:3847/api/health";
        private const string ShutdownUrl = "http://127.0.0.1:3847/api/internal/shutdown";
        private const string AppUrl = "http://127.0.0.1:3847";

        [STAThread]
        private static void Main() {
            string appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
            bool alive = EnsureFreshOrStopped(appDir);
            if (!alive) {
                string nodeExe = FindNodeExe(appDir);
                if (string.IsNullOrEmpty(nodeExe)) {
                    MessageBox.Show(
                        "Không tìm thấy môi trường chạy TFT FLEX trên máy.\nVui lòng tải lại bản đóng gói đầy đủ hoặc mở lại trợ lý để cài đặt tự động.",
                        "TFT FLEX",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return;
                }
                var psi = new ProcessStartInfo {
                    FileName = nodeExe,
                    Arguments = "server.js",
                    WorkingDirectory = appDir,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                };
                try {
                    Process.Start(psi);
                } catch {
                }
                for (int i = 0; i < 35; i++) {
                    Thread.Sleep(250);
                    if (IsServerAlive()) {
                        alive = true;
                        break;
                    }
                }
            }

            if (!alive) {
                MessageBox.Show(
                    "Không thể khởi động ứng dụng nền TFT FLEX.\nVui lòng đóng các cửa sổ cũ đang mở rồi thử bấm lại biểu tượng TFT FLEX nhé!",
                    "TFT FLEX",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning
                );
                return;
            }

            EnsureGameWatcher(appDir);

            string browserExe = FindAppBrowser();
            try {
                if (!string.IsNullOrEmpty(browserExe)) {
                    Process.Start(new ProcessStartInfo {
                        FileName = browserExe,
                        Arguments = "--app=" + AppUrl,
                        UseShellExecute = true
                    });
                } else {
                    Process.Start(new ProcessStartInfo {
                        FileName = AppUrl,
                        UseShellExecute = true
                    });
                }
            } catch {
                MessageBox.Show(
                    "Không mở được trình duyệt cho TFT FLEX.\nBạn có thể mở trình duyệt bất kỳ và truy cập http://127.0.0.1:3847",
                    "TFT FLEX",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning
                );
            }
        }

        private static void EnsureGameWatcher(string appDir) {
            try {
                string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
                string settingsPath = Path.Combine(appData, "TFT-FLEX", "data", "user_settings.json");
                if (!File.Exists(settingsPath)) {
                    string legacyPath = Path.Combine(appDir, "data", "user_settings.json");
                    if (File.Exists(legacyPath)) settingsPath = legacyPath;
                }
                if (!File.Exists(settingsPath)) return;
                string raw = File.ReadAllText(settingsPath, Encoding.UTF8);
                if (!Regex.IsMatch(raw, "\"autoLaunchEnabled\"\\s*:\\s*true", RegexOptions.IgnoreCase)) {
                    return;
                }
                string watcherExe = Path.Combine(appDir, "lib", "TftGameWatcher.exe");
                if (!File.Exists(watcherExe)) return;

                bool watcherRunning = false;
                try {
                    using (Mutex m = Mutex.OpenExisting("Local\\TFT_FLEX_GAME_WATCHER_MUTEX")) {
                        watcherRunning = (m != null);
                    }
                } catch {
                }

                if (!watcherRunning) {
                    Process.Start(new ProcessStartInfo {
                        FileName = watcherExe,
                        WorkingDirectory = Path.GetDirectoryName(watcherExe),
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        WindowStyle = ProcessWindowStyle.Hidden
                    });
                }
            } catch {
            }
        }

        private static bool EnsureFreshOrStopped(string appDir) {
            string healthBody;
            if (!TryGetHealth(out healthBody)) {
                return false;
            }
            long startedAtMs = 0;
            int pid = 0;
            Match mTime = Regex.Match(healthBody ?? "", "\"startedAtMs\"\\s*:\\s*(\\d+)");
            if (mTime.Success) long.TryParse(mTime.Groups[1].Value, out startedAtMs);
            Match mPid = Regex.Match(healthBody ?? "", "\"pid\"\\s*:\\s*(\\d+)");
            if (mPid.Success) int.TryParse(mPid.Groups[1].Value, out pid);

            long latestCodeMs = GetLatestServerCodeWriteMs(appDir);
            if (startedAtMs > 0 && startedAtMs >= latestCodeMs) {
                return true;
            }

            try {
                var req = (HttpWebRequest)WebRequest.Create(ShutdownUrl);
                req.Method = "POST";
                req.Timeout = 1000;
                req.ContentLength = 0;
                using (var resp = (HttpWebResponse)req.GetResponse()) { }
            } catch {
            }

            for (int i = 0; i < 10; i++) {
                Thread.Sleep(150);
                if (!IsServerAlive()) return false;
            }

            if (pid > 0) {
                try {
                    Process oldProc = Process.GetProcessById(pid);
                    if (oldProc != null && !oldProc.HasExited && oldProc.ProcessName.IndexOf("node", StringComparison.OrdinalIgnoreCase) >= 0) {
                        oldProc.Kill();
                        Thread.Sleep(300);
                    }
                } catch {
                }
            }
            return IsServerAlive();
        }

        private static long GetLatestServerCodeWriteMs(string appDir) {
            DateTime latest = DateTime.MinValue;
            try {
                string srv = Path.Combine(appDir, "server.js");
                if (File.Exists(srv)) {
                    DateTime t = File.GetLastWriteTimeUtc(srv);
                    if (t > latest) latest = t;
                }
                string libDir = Path.Combine(appDir, "lib");
                if (Directory.Exists(libDir)) {
                    foreach (string f in Directory.GetFiles(libDir, "*.js")) {
                        DateTime t = File.GetLastWriteTimeUtc(f);
                        if (t > latest) latest = t;
                    }
                }
            } catch {
            }
            if (latest == DateTime.MinValue) return 0;
            return (long)(latest - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
        }

        private static bool TryGetHealth(out string body) {
            body = null;
            try {
                var req = (HttpWebRequest)WebRequest.Create(HealthUrl);
                req.Timeout = 1200;
                req.Method = "GET";
                using (var resp = (HttpWebResponse)req.GetResponse()) {
                    if (resp.StatusCode != HttpStatusCode.OK) return false;
                    using (var sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8)) {
                        body = sr.ReadToEnd();
                    }
                    return true;
                }
            } catch {
                return false;
            }
        }

        private static bool IsServerAlive() {
            string unused;
            return TryGetHealth(out unused);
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

        private static string FindAppBrowser() {
            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[] candidates = new[] {
                Path.Combine(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(pf, "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(pf86, "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(localApp, "Google", "Chrome", "Application", "chrome.exe")
            };
            foreach (string c in candidates) {
                if (File.Exists(c)) return c;
            }
            return null;
        }
    }
}
