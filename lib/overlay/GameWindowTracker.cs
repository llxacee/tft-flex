using System;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;

namespace TftOverlay {
    [StructLayout(LayoutKind.Sequential)]
    public struct NativeRect {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct NativePoint {
        public int X;
        public int Y;
    }

    public sealed class GameWindowState {
        public bool Found;
        public bool IsForeground;
        public bool IsMinimized;
        public bool ExclusiveFullscreen;
        public IntPtr Hwnd;
        public Rectangle ClientBounds;
        public string Title = "";
    }

    public static class GameWindowTracker {
        private static readonly string[] MatchProcessNames = new[] {
            "TFTClient-Win64-Shipping",
            "League of Legends",
            "TFTGame",
            "TFTClient"
        };

        private const int QUNS_RUNNING_D3D_FULL_SCREEN = 3;

        [DllImport("user32.dll")]
        private static extern bool GetClientRect(IntPtr hWnd, out NativeRect lpRect);

        [DllImport("user32.dll")]
        private static extern bool ClientToScreen(IntPtr hWnd, ref NativePoint lpPoint);

        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr hWnd, out NativeRect lpRect);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        private static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("shell32.dll")]
        private static extern int SHQueryUserNotificationState(out int pquns);

        [DllImport("user32.dll")]
        private static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);

        [StructLayout(LayoutKind.Sequential)]
        private struct MONITORINFO {
            public int cbSize;
            public NativeRect rcMonitor;
            public NativeRect rcWork;
            public uint dwFlags;
        }

        [DllImport("user32.dll")]
        private static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);

        private const uint MONITOR_DEFAULTTONEAREST = 2;

        public static GameWindowState Query(Rectangle? demoRect = null, uint ownProcessId = 0) {
            if (demoRect.HasValue && demoRect.Value.Width >= 200 && demoRect.Value.Height >= 200) {
                return new GameWindowState {
                    Found = true,
                    IsForeground = true,
                    IsMinimized = false,
                    ExclusiveFullscreen = false,
                    Hwnd = IntPtr.Zero,
                    ClientBounds = demoRect.Value,
                    Title = "DEMO_OVERLAY_TARGET"
                };
            }

            GameWindowState state = new GameWindowState();
            IntPtr foundHwnd = IntPtr.Zero;
            string foundTitle = "";

            for (int i = 0; i < MatchProcessNames.Length; i++) {
                Process[] procs = null;
                try {
                    procs = Process.GetProcessesByName(MatchProcessNames[i]);
                    if (procs == null) continue;
                    for (int p = 0; p < procs.Length; p++) {
                        try {
                            IntPtr h = procs[p].MainWindowHandle;
                            if (h == IntPtr.Zero || !IsWindow(h) || !IsWindowVisible(h)) continue;
                            StringBuilder sb = new StringBuilder(256);
                            GetWindowText(h, sb, sb.Capacity);
                            string title = sb.ToString();
                            if (title.IndexOf("League of Legends", StringComparison.OrdinalIgnoreCase) >= 0 ||
                                title.IndexOf("Teamfight Tactics", StringComparison.OrdinalIgnoreCase) >= 0 ||
                                title.IndexOf("TFT", StringComparison.OrdinalIgnoreCase) >= 0 ||
                                MatchProcessNames[i].IndexOf("TFT", StringComparison.OrdinalIgnoreCase) >= 0) {
                                foundHwnd = h;
                                foundTitle = title;
                                break;
                            }
                        } catch { }
                    }
                } catch { }
                finally {
                    if (procs != null) {
                        for (int p = 0; p < procs.Length; p++) {
                            try { procs[p].Dispose(); } catch { }
                        }
                    }
                }
                if (foundHwnd != IntPtr.Zero) break;
            }

            if (foundHwnd == IntPtr.Zero) {
                return state;
            }

            state.Found = true;
            state.Hwnd = foundHwnd;
            state.Title = foundTitle;
            state.IsMinimized = IsIconic(foundHwnd);

            NativeRect cr;
            NativePoint pt = new NativePoint { X = 0, Y = 0 };
            if (GetClientRect(foundHwnd, out cr) && ClientToScreen(foundHwnd, ref pt)) {
                int w = cr.Right - cr.Left;
                int h = cr.Bottom - cr.Top;
                if (w > 100 && h > 100) {
                    state.ClientBounds = new Rectangle(pt.X, pt.Y, w, h);
                }
            }

            IntPtr fg = GetForegroundWindow();
            if (fg == foundHwnd) {
                state.IsForeground = true;
            } else if (fg != IntPtr.Zero && ownProcessId > 0) {
                uint fgPid;
                GetWindowThreadProcessId(fg, out fgPid);
                if (fgPid == ownProcessId) {
                    state.IsForeground = true;
                }
            }

            // Detect Exclusive Fullscreen safely via Shell notification state + monitor bounds
            if (state.IsForeground && !state.IsMinimized && state.ClientBounds.Width > 0) {
                int qstate;
                if (SHQueryUserNotificationState(out qstate) == 0 && qstate == QUNS_RUNNING_D3D_FULL_SCREEN) {
                    NativeRect wr;
                    if (GetWindowRect(foundHwnd, out wr)) {
                        IntPtr mon = MonitorFromWindow(foundHwnd, MONITOR_DEFAULTTONEAREST);
                        MONITORINFO mi = new MONITORINFO();
                        mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
                        if (GetMonitorInfo(mon, ref mi)) {
                            bool coversMonitor =
                                wr.Left <= mi.rcMonitor.Left &&
                                wr.Top <= mi.rcMonitor.Top &&
                                wr.Right >= mi.rcMonitor.Right &&
                                wr.Bottom >= mi.rcMonitor.Bottom;
                            if (coversMonitor) {
                                state.ExclusiveFullscreen = true;
                            }
                        }
                    }
                }
            }

            return state;
        }
    }
}
