using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

namespace TftHudHelper {
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    internal static class Native {
        public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll")]
        public static extern bool EnumWindows(EnumWindowsProc enumProc, IntPtr lParam);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll")]
        public static extern int GetWindowTextLength(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll")]
        public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

        [DllImport("user32.dll")]
        public static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool BringWindowToTop(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll")]
        public static extern int GetWindowLong(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll")]
        public static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);

        [DllImport("user32.dll")]
        public static extern bool SetLayeredWindowAttributes(IntPtr hwnd, uint crKey, byte bAlpha, uint dwFlags);

        [DllImport("user32.dll")]
        public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

        [DllImport("user32.dll")]
        public static extern bool UnregisterHotKey(IntPtr hWnd, int id);

        [DllImport("user32.dll")]
        public static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        public static extern bool SetProcessDpiAwarenessContext(IntPtr value);

        public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
        public static readonly IntPtr HWND_NOTOPMOST = new IntPtr(-2);
        public static readonly IntPtr HWND_TOP = new IntPtr(0);

        public const uint GW_OWNER = 4;
        public const int GWL_EXSTYLE = -20;
        public const int WS_EX_LAYERED = 0x80000;
        public const uint LWA_ALPHA = 0x2;

        public const uint SWP_NOMOVE = 0x0002;
        public const uint SWP_NOSIZE = 0x0001;
        public const uint SWP_NOACTIVATE = 0x0010;
        public const uint SWP_SHOWWINDOW = 0x0040;

        public const int SW_HIDE = 0;
        public const int SW_SHOW = 5;
        public const int SW_SHOWNOACTIVATE = 4;
        public const int SW_RESTORE = 9;
        public const int WM_HOTKEY = 0x0312;
        public const uint VK_F8 = 0x77;
        public const uint MOD_ALT = 0x0001;
        public const uint MOD_NOREPEAT = 0x4000;
    }

    internal sealed class HudHotkeyForm : Form {
        public Action<int> OnHotkey;

        public HudHotkeyForm() {
            this.ShowInTaskbar = false;
            this.FormBorderStyle = FormBorderStyle.FixedToolWindow;
            this.Opacity = 0;
            this.Width = 1;
            this.Height = 1;
            this.Left = -32000;
            this.Top = -32000;
        }

        protected override void SetVisibleCore(bool value) {
            base.SetVisibleCore(false);
        }

        protected override void WndProc(ref Message m) {
            if (m.Msg == Native.WM_HOTKEY && OnHotkey != null) {
                OnHotkey(m.WParam.ToInt32());
            }
            base.WndProc(ref m);
        }
    }

    internal static class Program {
        private const string StopEventName = "Local\\TFT_FLEX_HUD_HELPER_STOP";
        private const string MutexName = "Local\\TFT_FLEX_HUD_HELPER_MUTEX";
        private static string _stateFile = "";
        private static string _logFile = "";
        private static IntPtr _targetHwnd = IntPtr.Zero;
        private static int _lastOpacity = 96;
        private static bool _lastPinned = true;
        private static int _missingTicks = 0;
        private static int _hotkeyRetryTicks = 0;
        private static bool _regF8 = false;
        private static bool _regAltF8 = false;
        private static long _lastToggleTick = 0;
        private static HudHotkeyForm _hostForm = null;
        private static Mutex _instanceMutex = null;
        private static bool _ownsMutex = false;

        [STAThread]
        private static int Main(string[] args) {
            EnableDpiAwareness();

            bool showExistingOnly = false;
            string argPath = "";
            if (args != null && args.Length > 0) {
                string joined = string.Join(" ", args).Trim();
                if (joined.IndexOf("--show-existing", StringComparison.OrdinalIgnoreCase) >= 0) {
                    showExistingOnly = true;
                } else {
                    argPath = joined;
                }
            }

            string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            string fallbackDataDir = Path.Combine(appData, "TFT-FLEX", "data");
            try { Directory.CreateDirectory(fallbackDataDir); } catch { }
            string candDir = !string.IsNullOrEmpty(argPath) ? Path.GetDirectoryName(argPath) : "";
            if (!string.IsNullOrEmpty(argPath) && !string.IsNullOrEmpty(candDir) && Directory.Exists(candDir)) {
                _stateFile = argPath;
            } else {
                _stateFile = Path.Combine(fallbackDataDir, "hud_state.json");
            }

            string logDir = Path.GetDirectoryName(_stateFile);
            if (string.IsNullOrEmpty(logDir)) logDir = fallbackDataDir;
            try { Directory.CreateDirectory(logDir); } catch { }
            _logFile = Path.Combine(logDir, "hud_helper.log");

            if (showExistingOnly) {
                IntPtr existing = FindHudWindow(false);
                if (existing == IntPtr.Zero) return 1;
                _targetHwnd = existing;
                SyncHudState(true);
                ShowHudWindow(existing);
                DockHudWindow(existing);
                Log("SHOW_EXISTING hWnd=" + existing.ToInt64());
                return 0;
            }

            EventWaitHandle stopEvent = null;
            try {
                bool createdEvent;
                stopEvent = new EventWaitHandle(false, EventResetMode.ManualReset, StopEventName, out createdEvent);
                _instanceMutex = new Mutex(false, MutexName);
                try {
                    _ownsMutex = _instanceMutex.WaitOne(0);
                } catch (AbandonedMutexException) {
                    _ownsMutex = true;
                }
                if (!_ownsMutex) {
                    stopEvent.Set();
                    try {
                        _ownsMutex = _instanceMutex.WaitOne(3500);
                    } catch (AbandonedMutexException) {
                        _ownsMutex = true;
                    }
                    if (!_ownsMutex) {
                        Log("MUTEX_BUSY_EXIT");
                        return 0;
                    }
                }
                stopEvent.Reset();
            } catch (Exception ex) {
                Log("SYNC_ERR=" + ex.Message);
            }

            Log("START state=" + _stateFile);

            for (int i = 0; i < 100; i++) {
                if (stopEvent != null && stopEvent.WaitOne(0)) {
                    Log("STOP_DURING_WAIT");
                    ReleaseInstanceMutex();
                    return 0;
                }
                _targetHwnd = FindHudWindow(true);
                if (_targetHwnd != IntPtr.Zero) break;
                if (i == 10) DumpChromeWindows();
                Thread.Sleep(250);
            }
            if (_targetHwnd == IntPtr.Zero) {
                _targetHwnd = FindHudWindow(false);
            }

            if (_targetHwnd == IntPtr.Zero) {
                DumpChromeWindows();
                Log("NOT_FOUND_EXIT");
                ReleaseInstanceMutex();
                return 0;
            }

            DockHudWindow(_targetHwnd);
            ApplyHudStyle(_targetHwnd, ToAlpha(_lastOpacity), _lastPinned);
            SyncHudState(true);

            _hostForm = new HudHotkeyForm();
            IntPtr handle = _hostForm.Handle;

            int errF8 = 0;
            int errAltF8 = 0;
            for (int attempt = 0; attempt < 5; attempt++) {
                if (!_regF8) {
                    _regF8 = RegisterHotKeyWithFallback(handle, 9001, 0, Native.VK_F8, out errF8);
                }
                if (!_regAltF8) {
                    _regAltF8 = RegisterHotKeyWithFallback(handle, 9002, Native.MOD_ALT, Native.VK_F8, out errAltF8);
                }
                if (_regF8 && _regAltF8) break;
                Thread.Sleep(120);
            }

            Log(string.Format("REGISTER_F8={0} err={1} REGISTER_ALT_F8={2} errAlt={3}", _regF8, errF8, _regAltF8, errAltF8));

            System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();

            _hostForm.OnHotkey = delegate(int id) {
                long nowTick = Environment.TickCount & Int32.MaxValue;
                if (Math.Abs(nowTick - _lastToggleTick) < 150) {
                    return;
                }
                _lastToggleTick = nowTick;

                if (!Native.IsWindow(_targetHwnd)) {
                    _targetHwnd = FindHudWindow(false);
                    if (_targetHwnd == IntPtr.Zero) {
                        Log("HOTKEY_WINDOW_GONE");
                        CleanupAndExit(timer, handle);
                        return;
                    }
                }

                bool vis = Native.IsWindowVisible(_targetHwnd) && !Native.IsIconic(_targetHwnd);
                if (vis) {
                    Native.ShowWindow(_targetHwnd, Native.SW_HIDE);
                    Log("TOGGLE -> HIDE id=" + id);
                } else {
                    ShowHudWindow(_targetHwnd);
                    Log("TOGGLE -> SHOW id=" + id);
                }
            };

            timer.Interval = 300;
            timer.Tick += delegate(object sender, EventArgs e) {
                if (stopEvent != null && stopEvent.WaitOne(0)) {
                    Log("STOP_SIGNALED");
                    CleanupAndExit(timer, handle);
                    return;
                }

                if (!_regF8 || !_regAltF8) {
                    _hotkeyRetryTicks++;
                    if (_hotkeyRetryTicks >= 10) {
                        _hotkeyRetryTicks = 0;
                        int retryErr;
                        if (!_regF8 && RegisterHotKeyWithFallback(handle, 9001, 0, Native.VK_F8, out retryErr)) {
                            _regF8 = true;
                            Log("RECOVERED_F8");
                        }
                        if (!_regAltF8 && RegisterHotKeyWithFallback(handle, 9002, Native.MOD_ALT, Native.VK_F8, out retryErr)) {
                            _regAltF8 = true;
                            Log("RECOVERED_ALT_F8");
                        }
                    }
                }

                if (!Native.IsWindow(_targetHwnd)) {
                    IntPtr re = FindHudWindow(false);
                    if (re != IntPtr.Zero) {
                        _targetHwnd = re;
                        _missingTicks = 0;
                        Log("REBOUND_HUD hWnd=" + _targetHwnd.ToInt64());
                    } else {
                        _missingTicks++;
                        if (_missingTicks >= 12) {
                            Log("WINDOW_CLOSED");
                            CleanupAndExit(timer, handle);
                            return;
                        }
                        return;
                    }
                } else {
                    _missingTicks = 0;
                }

                SyncHudState(false);
            };
            timer.Start();

            Application.Run();
            GC.KeepAlive(_hostForm);
            ReleaseInstanceMutex();
            return 0;
        }

        private static bool RegisterHotKeyWithFallback(IntPtr handle, int id, uint modifiers, uint vk, out int lastErr) {
            if (Native.RegisterHotKey(handle, id, modifiers | Native.MOD_NOREPEAT, vk)) {
                lastErr = 0;
                return true;
            }
            if (Native.RegisterHotKey(handle, id, modifiers, vk)) {
                lastErr = 0;
                return true;
            }
            lastErr = Marshal.GetLastWin32Error();
            return false;
        }

        private static void EnableDpiAwareness() {
            try {
                if (Native.SetProcessDpiAwarenessContext(new IntPtr(-4))) return;
            } catch {
            }
            try {
                Native.SetProcessDPIAware();
            } catch {
            }
        }

        private static double GetDpiScale() {
            try {
                using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) {
                    if (g.DpiX > 0) return Math.Max(1.0, g.DpiX / 96.0);
                }
            } catch {
            }
            return 1.0;
        }

        private static void DockHudWindow(IntPtr hWnd) {
            double scale = GetDpiScale();
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            int pad = (int)Math.Round(16 * scale);
            int maxAvailW = Math.Max(480, wa.Width - (pad * 2));
            int maxAvailH = Math.Max(320, wa.Height - (pad * 2));

            int minW = (int)Math.Round(860 * scale);
            int maxW = (int)Math.Round(1140 * scale);
            int targetW = (int)Math.Round(wa.Width * 0.62);
            int hudWidth = Math.Min(maxAvailW, Math.Min(maxW, Math.Max(minW, targetW)));

            // Landscape aspect ratio (~16:10)
            int minH = (int)Math.Round(480 * scale);
            int maxH = (int)Math.Round(680 * scale);
            int targetH = (int)Math.Round(hudWidth * 0.60);
            int hudHeight = Math.Min(maxAvailH, Math.Min(maxH, Math.Max(minH, targetH)));

            if (hudHeight >= hudWidth) {
                hudHeight = Math.Max(320, (int)Math.Round(hudWidth * 0.62));
            }

            int hudX = wa.Left + Math.Max(pad, (wa.Width - hudWidth) / 2);
            int hudY = wa.Top + Math.Max(pad, (wa.Height - hudHeight) / 2);

            Native.SetWindowPos(
                hWnd,
                _lastPinned ? Native.HWND_TOPMOST : Native.HWND_TOP,
                hudX, hudY, hudWidth, hudHeight,
                Native.SWP_SHOWWINDOW | Native.SWP_NOACTIVATE
            );
        }

        private static void ShowHudWindow(IntPtr hWnd) {
            if (Native.IsIconic(hWnd)) {
                Native.ShowWindow(hWnd, Native.SW_RESTORE);
            } else if (_lastPinned) {
                Native.ShowWindow(hWnd, Native.SW_SHOWNOACTIVATE);
            } else {
                Native.ShowWindow(hWnd, Native.SW_SHOW);
            }

            if (_lastPinned) {
                // Bump Z-order cleanly above Borderless game windows
                Native.SetWindowPos(hWnd, Native.HWND_NOTOPMOST, 0, 0, 0, 0, Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_NOACTIVATE);
                Native.SetWindowPos(hWnd, Native.HWND_TOPMOST, 0, 0, 0, 0, Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_NOACTIVATE);
            } else {
                Native.SetWindowPos(hWnd, Native.HWND_TOP, 0, 0, 0, 0, Native.SWP_NOMOVE | Native.SWP_NOSIZE);
                Native.BringWindowToTop(hWnd);
            }
            ApplyHudStyle(hWnd, ToAlpha(_lastOpacity), _lastPinned);
        }

        private static void ReleaseInstanceMutex() {
            if (_instanceMutex != null && _ownsMutex) {
                try { _instanceMutex.ReleaseMutex(); } catch { }
                _ownsMutex = false;
            }
        }

        private static void CleanupAndExit(System.Windows.Forms.Timer timer, IntPtr handle) {
            try { timer.Stop(); } catch { }
            try { Native.UnregisterHotKey(handle, 9001); } catch { }
            try { Native.UnregisterHotKey(handle, 9002); } catch { }
            ReleaseInstanceMutex();
            Application.ExitThread();
        }

        private static byte ToAlpha(int opacityPct) {
            if (opacityPct < 55) opacityPct = 55;
            if (opacityPct > 100) opacityPct = 100;
            return (byte)Math.Round((opacityPct / 100.0) * 255.0);
        }

        private static void DumpChromeWindows() {
            Native.EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
                if (Native.GetWindow(hWnd, Native.GW_OWNER) != IntPtr.Zero) return true;
                StringBuilder cls = new StringBuilder(128);
                Native.GetClassName(hWnd, cls, cls.Capacity);
                string className = cls.ToString();
                if (className.IndexOf("Chrome_WidgetWin", StringComparison.OrdinalIgnoreCase) < 0) return true;
                int len = Native.GetWindowTextLength(hWnd);
                StringBuilder sb = new StringBuilder(len + 1);
                if (len > 0) Native.GetWindowText(hWnd, sb, sb.Capacity);
                RECT rc;
                Native.GetWindowRect(hWnd, out rc);
                Log(string.Format("CAND_WIN hWnd={0} vis={1} rect={2}x{3} title={4}",
                    hWnd.ToInt64(), Native.IsWindowVisible(hWnd), rc.Right - rc.Left, rc.Bottom - rc.Top, sb.ToString()));
                return true;
            }, IntPtr.Zero);
        }

        private static IntPtr FindHudWindow(bool requireVisible) {
            IntPtr found = IntPtr.Zero;
            Native.EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
                if (Native.GetWindow(hWnd, Native.GW_OWNER) != IntPtr.Zero) return true;
                if (requireVisible && !Native.IsWindowVisible(hWnd)) return true;

                int len = Native.GetWindowTextLength(hWnd);
                if (len <= 0) return true;
                StringBuilder sb = new StringBuilder(len + 1);
                Native.GetWindowText(hWnd, sb, sb.Capacity);
                string title = sb.ToString();

                bool isHudLoadingUrl =
                    title.IndexOf("127.0.0.1:3847/?hud=1", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    title.IndexOf("localhost:3847/?hud=1", StringComparison.OrdinalIgnoreCase) >= 0;

                if (!isHudLoadingUrl) {
                    if (title.IndexOf("Mini HUD", StringComparison.OrdinalIgnoreCase) < 0) return true;
                    if (title.IndexOf("TFT RACE", StringComparison.OrdinalIgnoreCase) < 0 &&
                        title.IndexOf("TFT FLEX", StringComparison.OrdinalIgnoreCase) < 0 &&
                        title.IndexOf("TFT Tryhard Hub", StringComparison.OrdinalIgnoreCase) < 0 &&
                        title.IndexOf("— Mini HUD", StringComparison.OrdinalIgnoreCase) < 0 &&
                        title.IndexOf("- Mini HUD", StringComparison.OrdinalIgnoreCase) < 0) return true;
                }

                StringBuilder cls = new StringBuilder(128);
                Native.GetClassName(hWnd, cls, cls.Capacity);
                string className = cls.ToString();
                if (className.IndexOf("ConsoleWindowClass", StringComparison.OrdinalIgnoreCase) >= 0) return true;
                if (className.IndexOf("Chrome_WidgetWin", StringComparison.OrdinalIgnoreCase) < 0) return true;

                RECT rc;
                if (!Native.GetWindowRect(hWnd, out rc)) return true;
                int w = rc.Right - rc.Left;
                int h = rc.Bottom - rc.Top;
                if (w < 200 || h < 200) return true;

                found = hWnd;
                Log(string.Format("FOUND_HUD hWnd={0} class={1} rect={2}x{3} title={4}", hWnd.ToInt64(), className, w, h, title));
                return false;
            }, IntPtr.Zero);
            return found;
        }

        private static void ApplyHudStyle(IntPtr hWnd, byte alpha, bool topMost) {
            int ex = Native.GetWindowLong(hWnd, Native.GWL_EXSTYLE);
            if ((ex & Native.WS_EX_LAYERED) == 0) {
                Native.SetWindowLong(hWnd, Native.GWL_EXSTYLE, ex | Native.WS_EX_LAYERED);
            }
            Native.SetLayeredWindowAttributes(hWnd, 0, alpha, Native.LWA_ALPHA);
            Native.SetWindowPos(
                hWnd,
                topMost ? Native.HWND_TOPMOST : Native.HWND_NOTOPMOST,
                0, 0, 0, 0,
                Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_NOACTIVATE
            );
        }

        private static void SyncHudState(bool forceApply) {
            if (string.IsNullOrEmpty(_stateFile) || !File.Exists(_stateFile)) return;
            try {
                string raw = File.ReadAllText(_stateFile, Encoding.UTF8);
                int op = _lastOpacity;
                bool pin = _lastPinned;

                Match opM = Regex.Match(raw, "\"opacity\"\\s*:\\s*(\\d+)");
                if (opM.Success) {
                    int parsed;
                    if (int.TryParse(opM.Groups[1].Value, out parsed)) {
                        if (parsed < 55) parsed = 55;
                        if (parsed > 100) parsed = 100;
                        op = parsed;
                    }
                }
                Match pinM = Regex.Match(raw, "\"pinned\"\\s*:\\s*(true|false)", RegexOptions.IgnoreCase);
                if (pinM.Success) {
                    pin = string.Equals(pinM.Groups[1].Value, "true", StringComparison.OrdinalIgnoreCase);
                }

                if (forceApply || op != _lastOpacity || pin != _lastPinned) {
                    _lastOpacity = op;
                    _lastPinned = pin;
                    ApplyHudStyle(_targetHwnd, ToAlpha(op), pin);
                }
            } catch {
            }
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
