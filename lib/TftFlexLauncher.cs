using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Threading;

namespace TftFlexLauncher {
    internal static class Program {
        private const string HealthUrl = "http://127.0.0.1:3847/api/health";
        private const string AppUrl = "http://127.0.0.1:3847";

        [STAThread]
        private static void Main() {
            string appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
            if (!IsServerAlive()) {
                string nodeExe = FindNodeExe(appDir);
                if (!string.IsNullOrEmpty(nodeExe)) {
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
                    for (int i = 0; i < 30; i++) {
                        Thread.Sleep(250);
                        if (IsServerAlive()) break;
                    }
                }
            }

            string browserExe = FindAppBrowser();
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

        private static string FindAppBrowser() {
            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string[] candidates = new[] {
                Path.Combine(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(pf, "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(pf86, "Google", "Chrome", "Application", "chrome.exe")
            };
            foreach (string c in candidates) {
                if (File.Exists(c)) return c;
            }
            return null;
        }
    }
}
