using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace TftOverlay {
    internal sealed class HotkeyHostForm : Form {
        public const int WM_HOTKEY = 0x0312;
        public Action<int> OnHotkey;

        public HotkeyHostForm() {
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
            if (m.Msg == WM_HOTKEY && OnHotkey != null) {
                OnHotkey(m.WParam.ToInt32());
            }
            base.WndProc(ref m);
        }
    }

    internal static class Program {
        private const string MutexName = "Local\\TFT_RACE_OVERLAY_HOST_MUTEX";
        private const string StopEventName = "Local\\TFT_RACE_OVERLAY_HOST_STOP";
        private const string ShowHudEventName = "Local\\TFT_RACE_OVERLAY_HOST_SHOW_HUD";
        private const string BaseUrl = "http://127.0.0.1:3847";
        private const int HK_TOGGLE_HUD = 9101;
        private const int HK_LOCK_WIDGETS = 9102;
        private const int HK_CALIBRATE = 9103;
        private const int HK_TOGGLE_WIDGETS = 9104;

        private const uint MOD_ALT = 0x0001;
        private const uint MOD_CONTROL = 0x0002;
        private const uint MOD_SHIFT = 0x0004;
        private const uint MOD_NOREPEAT = 0x4000;
        private const uint VK_F8 = 0x77;
        private const uint VK_C = 0x43;
        private const uint VK_H = 0x48;

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
        [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsProc enumProc, IntPtr lParam);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
        [DllImport("user32.dll")] private static extern int GetWindowTextLength(IntPtr hWnd);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
        [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
        [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr hWnd);
        [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hWnd);
        [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hWnd);
        [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
        [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
        [DllImport("user32.dll")] private static extern int GetWindowLong(IntPtr hWnd, int nIndex);
        [DllImport("user32.dll")] private static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);
        [DllImport("user32.dll")] private static extern bool SetLayeredWindowAttributes(IntPtr hwnd, uint crKey, byte bAlpha, uint dwFlags);

        private static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
        private static readonly IntPtr HWND_NOTOPMOST = new IntPtr(-2);
        private const uint GW_OWNER = 4;
        private const int GWL_EXSTYLE = -20;
        private const int WS_EX_LAYERED = 0x80000;
        private const uint LWA_ALPHA = 0x2;
        private const uint SWP_NOMOVE = 0x0002;
        private const uint SWP_NOSIZE = 0x0001;
        private const uint SWP_NOACTIVATE = 0x0010;
        private const uint SWP_SHOWWINDOW = 0x0040;
        private const int SW_HIDE = 0;
        private const int SW_SHOWNOACTIVATE = 4;
        private const int SW_RESTORE = 9;

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool SetDllDirectory(string lpPathName);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

        [DllImport("user32.dll")]
        private static extern bool UnregisterHotKey(IntPtr hWnd, int id);

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

        private static string _appDir = "";
        private static string _libDir = "";
        private static string _depsDir = "";
        private static string _dataDir = "";
        private static string _logFile = "";

        [STAThread]
        private static int Main(string[] args) {
            EnableDpiAwareness();

            string exePath = Assembly.GetExecutingAssembly().Location;
            _libDir = Path.GetDirectoryName(exePath);
            _appDir = Path.GetFullPath(Path.Combine(_libDir, ".."));
            _depsDir = Path.Combine(_libDir, "overlay", "deps");
            _dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "TFT-FLEX", "data");
            try { Directory.CreateDirectory(_dataDir); } catch { }
            _logFile = Path.Combine(_dataDir, "overlay_host.log");

            // Resolve WebView2 managed + native DLLs cleanly from lib\overlay\deps\
            if (Directory.Exists(_depsDir)) {
                try { SetDllDirectory(_depsDir); } catch { }
            }
            AppDomain.CurrentDomain.AssemblyResolve += ResolveDepsAssembly;

            bool stopOnly = false;
            bool demoMode = false;
            bool smokeCheck = false;
            bool showHud = false;
            if (args != null) {
                for (int i = 0; i < args.Length; i++) {
                    string a = args[i] ?? "";
                    if (a.Equals("--stop", StringComparison.OrdinalIgnoreCase)) stopOnly = true;
                    else if (a.Equals("--demo", StringComparison.OrdinalIgnoreCase)) demoMode = true;
                    else if (a.Equals("--check", StringComparison.OrdinalIgnoreCase)) smokeCheck = true;
                    else if (a.Equals("--show-hud", StringComparison.OrdinalIgnoreCase)) showHud = true;
                }
            }

            if (stopOnly) {
                SignalStop();
                return 0;
            }

            if (smokeCheck) {
                string wvVer = CheckWebView2Version();
                Console.WriteLine("OVERLAY_HOST_CHECK deps=" + Directory.Exists(_depsDir) + " webview2=" + wvVer);
                return wvVer.StartsWith("ERR:") ? 1 : 0;
            }

            EventWaitHandle stopEvent = null;
            EventWaitHandle showHudEvent = null;
            Mutex mutex = null;
            bool ownsMutex = false;
            try {
                bool createdEv;
                stopEvent = new EventWaitHandle(false, EventResetMode.ManualReset, StopEventName, out createdEv);
                bool createdShowEv;
                showHudEvent = new EventWaitHandle(false, EventResetMode.AutoReset, ShowHudEventName, out createdShowEv);
                mutex = new Mutex(false, MutexName);
                try { ownsMutex = mutex.WaitOne(0); } catch (AbandonedMutexException) { ownsMutex = true; }
                if (!ownsMutex) {
                    if (showHud) {
                        SignalShowHud();
                        Log("SIGNAL_SHOW_HUD");
                    } else {
                        Log("ALREADY_RUNNING");
                    }
                    return 0;
                }
                stopEvent.Reset();
                showHudEvent.Reset();
            } catch (Exception ex) {
                Log("SYNC_ERR=" + ex.Message);
            }

            try {
                RunHostApp(stopEvent, showHudEvent, demoMode, showHud);
            } catch (Exception ex) {
                Log("FATAL=" + ex.ToString());
                return 1;
            } finally {
                if (mutex != null && ownsMutex) {
                    try { mutex.ReleaseMutex(); } catch { }
                }
            }
            return 0;
        }

        [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
        private static string CheckWebView2Version() {
            try {
                return CoreWebView2Environment.GetAvailableBrowserVersionString();
            } catch (Exception ex) {
                return "ERR:" + ex.Message;
            }
        }

        private static Assembly ResolveDepsAssembly(object sender, ResolveEventArgs e) {
            try {
                string simpleName = new AssemblyName(e.Name).Name + ".dll";
                string candidate = Path.Combine(_depsDir, simpleName);
                if (File.Exists(candidate)) return Assembly.LoadFrom(candidate);
            } catch { }
            return null;
        }

        private static void RunHostApp(EventWaitHandle stopEvent, EventWaitHandle showHudEvent, bool demoMode, bool showHudOnStart) {
            Log("START demo=" + demoMode);
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            string roisPath = Path.Combine(_libDir, "vision_rois.json");
            string calibPath = Path.Combine(_dataDir, "vision_calibration.json");
            OverlayRois rois = OverlayRois.Load(roisPath, calibPath);

            TftOverlayCanvas canvas = new TftOverlayCanvas(rois, calibPath);
            canvas.OnLog += delegate(string msg) { Log("CANVAS " + msg); };
            IntPtr unusedCanvasHandle = canvas.Handle;

            Dictionary<string, TftWidgetWindow> widgets = new Dictionary<string, TftWidgetWindow>(StringComparer.OrdinalIgnoreCase);
            widgets["pinned-comp"] = new TftWidgetWindow("pinned-comp", BaseUrl, new Size(720, 56), new Point(24, 20));
            widgets["carousel-items"] = new TftWidgetWindow("carousel-items", BaseUrl, new Size(304, 428), new Point(24, 180));
            widgets["loot-table"] = new TftWidgetWindow("loot-table", BaseUrl, new Size(340, 560), new Point(24, 460));

            HotkeyHostForm hkForm = new HotkeyHostForm();
            IntPtr hkHandle = hkForm.Handle;

            bool userVisible = true;
            bool lockClickThrough = false;
            bool lastExclusiveFs = false;
            string activeLockHotkey = "Alt+L";
            LiveSnapshot latestSnap = new LiveSnapshot();
            uint ownPid = (uint)Process.GetCurrentProcess().Id;
            Rectangle? demoRect = demoMode ? (Rectangle?)Screen.PrimaryScreen.WorkingArea : null;

            bool okF8 = RegisterHotKey(hkHandle, HK_TOGGLE_HUD, MOD_NOREPEAT, VK_F8);
            int errF8 = okF8 ? 0 : Marshal.GetLastWin32Error();
            bool okAltH = RegisterHotKey(hkHandle, HK_TOGGLE_WIDGETS, MOD_ALT | MOD_NOREPEAT, VK_H);
            int errAltH = okAltH ? 0 : Marshal.GetLastWin32Error();
            bool okAltC = RegisterHotKey(hkHandle, HK_CALIBRATE, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_C);
            int errAltC = okAltC ? 0 : Marshal.GetLastWin32Error();
            bool okLock = RegisterLockHotkey(hkHandle, activeLockHotkey);
            int errLock = okLock ? 0 : Marshal.GetLastWin32Error();
            Log(string.Format("HOTKEYS F8(HUD)={0}(err={1}) ALT_H(WIDGETS)={2}(err={3}) CTRL_ALT_C={4}(err={5}) LOCK({6})={7}(err={8})",
                okF8, errF8, okAltH, errAltH, okAltC, errAltC, activeLockHotkey, okLock, errLock));

            // Init SINGLE shared CoreWebView2Environment on the STA UI thread (never inside Task.Run -> avoids RPC_E_CHANGED_MODE)
            string wvUserData = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "TFT_RACE_WebView2");
            try { Directory.CreateDirectory(wvUserData); } catch { }

            CoreWebView2Environment sharedEnv = null;
            bool widgetsInitStarted = false;
            System.Windows.Forms.Timer initTimer = new System.Windows.Forms.Timer { Interval = 60 };
            initTimer.Tick += async delegate {
                if (widgetsInitStarted) return;
                widgetsInitStarted = true;
                initTimer.Stop();
                initTimer.Dispose();
                try {
                    sharedEnv = await CoreWebView2Environment.CreateAsync(null, wvUserData);
                    Log("SHARED_ENV_READY apt=" + Thread.CurrentThread.GetApartmentState());
                    foreach (KeyValuePair<string, TftWidgetWindow> kv in widgets) {
                        try {
                            TftWidgetWindow w = kv.Value;
                            w.OnPositionChanged += delegate(string wId, int nx, int ny) {
                                string json = string.Format("{{\"widgetLayout\":{{\"{0}\":{{\"x\":{1},\"y\":{2}}}}}}}", wId, nx, ny);
                                SseClient.PostJsonFireAndForget(BaseUrl + "/api/hud/state", json);
                            };
                            w.OnOpenMainApp += delegate(string tab) {
                                ToggleBigHud(false, latestSnap.HudOpacity, latestSnap.HudPinned);
                            };
                            w.OnWidgetCloseRequested += delegate(string wId) {
                                if (w.Visible) w.Hide();
                            };
                            IntPtr wh = w.Handle;
                            await w.InitAsync(sharedEnv);
                            Log("WIDGET_READY " + kv.Key);
                        } catch (Exception wex) {
                            Log("WIDGET_INIT_ERR " + kv.Key + "=" + wex.Message);
                        }
                    }
                } catch (Exception ex) {
                    Log("SHARED_ENV_ERR=" + ex.Message);
                }
            };
            initTimer.Start();

            Action initWidgetsAsync = delegate { };

            NotifyIcon tray = new NotifyIcon();
            tray.Text = "TFT RACE Overlay";
            try {
                string icoPath = Path.Combine(_appDir, "public", "tft-flex.ico");
                if (File.Exists(icoPath)) tray.Icon = new Icon(icoPath);
                else tray.Icon = SystemIcons.Application;
            } catch { tray.Icon = SystemIcons.Application; }
            ContextMenu menu = new ContextMenu();
            menu.MenuItems.Add("Ẩn/Hiện Cửa sổ to TFT RACE (F8)", delegate { ToggleBigHud(true, latestSnap.HudOpacity, latestSnap.HudPinned); });
            menu.MenuItems.Add("Ẩn/Hiện 3 Widget Overlay (Alt+H)", delegate { userVisible = !userVisible; });
            menu.MenuItems.Add("Khóa/Mở chuột Widget (Alt+L)", delegate {
                lockClickThrough = !lockClickThrough;
                foreach (var w in widgets.Values) w.SetClickThrough(lockClickThrough);
                SseClient.PostJsonFireAndForget(BaseUrl + "/api/hud/state", "{\"overlaySettings\":{\"lockedClickThrough\":" + (lockClickThrough ? "true" : "false") + "}}");
            });
            menu.MenuItems.Add("Hiệu chỉnh 10 giây (Alt+C)", delegate { ToggleCalibration(canvas); });
            menu.MenuItems.Add("-");
            menu.MenuItems.Add("Thoát Overlay", delegate { Application.ExitThread(); });
            tray.ContextMenu = menu;
            tray.Visible = true;

            SseClient sse = new SseClient(BaseUrl + "/api/hud/stream");
            sse.OnSnapshot += delegate(LiveSnapshot snap) {
                try {
                    hkForm.BeginInvoke((Action)delegate {
                        latestSnap = snap;
                        canvas.UpdateSnapshot(snap);

                        // Sync customizable lock hotkey if changed (never allow F9)
                        string desiredHk = snap.Settings.LockHotkey;
                        if (!string.IsNullOrWhiteSpace(desiredHk) &&
                            !desiredHk.Equals("F9", StringComparison.OrdinalIgnoreCase) &&
                            !desiredHk.Equals(activeLockHotkey, StringComparison.OrdinalIgnoreCase)) {
                            activeLockHotkey = desiredHk;
                            UnregisterHotKey(hkHandle, HK_LOCK_WIDGETS);
                            RegisterLockHotkey(hkHandle, activeLockHotkey);
                            Log("REBIND_LOCK_HK=" + activeLockHotkey);
                        }

                        foreach (KeyValuePair<string, TftWidgetWindow> kv in widgets) {
                            WidgetLayoutItem li;
                            if (snap.WidgetLayout.TryGetValue(kv.Key, out li)) {
                                kv.Value.ApplyLayout(li.X, li.Y, snap.HudOpacity);
                            } else {
                                kv.Value.ApplyOpacity(snap.HudOpacity);
                            }
                        }
                    });
                } catch { }
            };
            sse.Start();

            if (showHudOnStart) {
                System.Windows.Forms.Timer startHudTimer = new System.Windows.Forms.Timer { Interval = 450 };
                startHudTimer.Tick += delegate {
                    startHudTimer.Stop();
                    startHudTimer.Dispose();
                    ToggleBigHud(false, latestSnap.HudOpacity, latestSnap.HudPinned);
                    Log("SHOW_HUD_ON_START");
                };
                startHudTimer.Start();
            }

            string lastGameStateSig = "";
            Action syncVisibility = delegate {
                GameWindowState gs = GameWindowTracker.Query(demoRect, ownPid);
                string gsSig = string.Format("{0}|{1}|{2}|{3}|{4}x{5}", gs.Found, gs.IsForeground, gs.IsMinimized, gs.ExclusiveFullscreen, gs.ClientBounds.Width, gs.ClientBounds.Height);
                if (gsSig != lastGameStateSig) {
                    lastGameStateSig = gsSig;
                    Log("GAME_STATE " + gsSig);
                }
                if (gs.ExclusiveFullscreen != lastExclusiveFs) {
                    lastExclusiveFs = gs.ExclusiveFullscreen;
                    SseClient.PostJsonFireAndForget(BaseUrl + "/api/hud/state", "{\"exclusiveFullscreenDetected\":" + (lastExclusiveFs ? "true" : "false") + "}");
                    Log("EXCLUSIVE_FS=" + lastExclusiveFs);
                }

                bool showCanvas = userVisible && gs.Found && !gs.IsMinimized && gs.IsForeground && !gs.ExclusiveFullscreen;
                // Khi đang trong trận TFT: tự ẩn widget lúc Alt-Tab; khi ngoài trận: cho phép F8 bật/tắt widget ngay để test!
                bool showWidgets = gs.Found ? showCanvas : userVisible;

                canvas.SyncBounds(gs.ClientBounds, showCanvas);

                foreach (KeyValuePair<string, TftWidgetWindow> kv in widgets) {
                    bool enabled = IsWidgetEnabled(kv.Key, latestSnap);
                    if (showWidgets && enabled && !canvas.IsCalibrating) {
                        if (!kv.Value.Visible) kv.Value.Show();
                        kv.Value.BumpTopMost();
                    } else {
                        if (kv.Value.Visible) kv.Value.Hide();
                    }
                }
            };

            hkForm.OnHotkey = delegate(int id) {
                if (id == HK_TOGGLE_HUD) {
                    ToggleBigHud(true, latestSnap.HudOpacity, latestSnap.HudPinned);
                } else if (id == HK_TOGGLE_WIDGETS) {
                    userVisible = !userVisible;
                    syncVisibility();
                    Log("TOGGLE_WIDGETS=" + userVisible);
                } else if (id == HK_LOCK_WIDGETS) {
                    lockClickThrough = !lockClickThrough;
                    foreach (var w in widgets.Values) w.SetClickThrough(lockClickThrough);
                    SseClient.PostJsonFireAndForget(BaseUrl + "/api/hud/state", "{\"overlaySettings\":{\"lockedClickThrough\":" + (lockClickThrough ? "true" : "false") + "}}");
                    Log("LOCK_WIDGETS=" + lockClickThrough);
                } else if (id == HK_CALIBRATE) {
                    ToggleCalibration(canvas);
                }
            };

            System.Windows.Forms.Timer tick = new System.Windows.Forms.Timer { Interval = 300 };
            tick.Tick += delegate {
                if (stopEvent != null && stopEvent.WaitOne(0)) {
                    tick.Stop();
                    Application.ExitThread();
                    return;
                }
                if (showHudEvent != null && showHudEvent.WaitOne(0)) {
                    ToggleBigHud(false, latestSnap.HudOpacity, latestSnap.HudPinned);
                    Log("SHOW_HUD_SIGNALED");
                }
                syncVisibility();
            };
            tick.Start();
            initWidgetsAsync();

            try {
                Application.Run();
            } finally {
                try { tick.Stop(); tick.Dispose(); } catch { }
                try { sse.Dispose(); } catch { }
                try { UnregisterHotKey(hkHandle, HK_TOGGLE_HUD); } catch { }
                try { UnregisterHotKey(hkHandle, HK_TOGGLE_WIDGETS); } catch { }
                try { UnregisterHotKey(hkHandle, HK_LOCK_WIDGETS); } catch { }
                try { UnregisterHotKey(hkHandle, HK_CALIBRATE); } catch { }
                try { tray.Visible = false; tray.Dispose(); } catch { }
                foreach (var w in widgets.Values) {
                    try { w.Dispose(); } catch { }
                }
                try { canvas.Dispose(); } catch { }
                try { hkForm.Dispose(); } catch { }
                Log("EXIT");
            }
        }

        private static bool IsWidgetEnabled(string widgetId, LiveSnapshot snap) {
            WidgetLayoutItem li;
            if (snap.WidgetLayout.TryGetValue(widgetId, out li)) {
                return li.Enabled;
            }
            if (widgetId == "pinned-comp") return snap.Settings.PinnedBoard;
            if (widgetId == "carousel-items") return snap.Settings.CarouselGuide;
            if (widgetId == "loot-table") return snap.Settings.LootTable;
            return false;
        }

        private static void ToggleCalibration(TftOverlayCanvas canvas) {
            if (canvas.IsCalibrating) {
                canvas.ExitCalibrationMode(true);
                Log("CALIB_SAVED");
            } else {
                canvas.EnterCalibrationMode();
                Log("CALIB_ENTER");
            }
        }

        private static bool RegisterLockHotkey(IntPtr hWnd, string spec) {
            uint mods = MOD_NOREPEAT;
            uint vk = 0x4C; // 'L'
            string clean = string.IsNullOrWhiteSpace(spec) ? "Alt+L" : spec.Trim();
            string[] parts = clean.Split('+');
            bool hasMod = false;
            for (int i = 0; i < parts.Length; i++) {
                string p = parts[i].Trim().ToUpperInvariant();
                if (p == "ALT") { mods |= MOD_ALT; hasMod = true; }
                else if (p == "CTRL" || p == "CONTROL") { mods |= MOD_CONTROL; hasMod = true; }
                else if (p == "SHIFT") { mods |= MOD_SHIFT; hasMod = true; }
                else if (p.Length == 1 && p[0] >= 'A' && p[0] <= 'Z') { vk = (uint)p[0]; }
                else if (p.StartsWith("F") && p.Length <= 3) {
                    int fnum;
                    if (int.TryParse(p.Substring(1), out fnum) && fnum >= 1 && fnum <= 12 && fnum != 9) {
                        vk = (uint)(0x70 + (fnum - 1));
                    }
                }
            }
            if (!hasMod) mods |= MOD_ALT;
            return RegisterHotKey(hWnd, HK_LOCK_WIDGETS, mods, vk);
        }

        private static IntPtr _bigHudHwnd = IntPtr.Zero;
        private static bool _bigHudLaunching = false;

        private static void ToggleBigHud(bool allowHide, int opacityPct, bool topMost) {
            if (_bigHudHwnd == IntPtr.Zero || !IsWindow(_bigHudHwnd)) {
                _bigHudHwnd = FindBigHudWindow();
            }

            if (_bigHudHwnd != IntPtr.Zero) {
                bool vis = IsWindowVisible(_bigHudHwnd) && !IsIconic(_bigHudHwnd);
                if (vis && allowHide) {
                    ShowWindow(_bigHudHwnd, SW_HIDE);
                    Log("BIG_HUD -> HIDE");
                } else {
                    if (IsIconic(_bigHudHwnd)) ShowWindow(_bigHudHwnd, SW_RESTORE);
                    else ShowWindow(_bigHudHwnd, SW_SHOWNOACTIVATE);
                    ApplyBigHudStyle(_bigHudHwnd, opacityPct, topMost);
                    Log("BIG_HUD -> SHOW");
                }
                return;
            }

            if (_bigHudLaunching) return;
            _bigHudLaunching = true;
            LaunchBigHudBrowser();
            int attempts = 0;
            System.Windows.Forms.Timer poll = new System.Windows.Forms.Timer { Interval = 250 };
            poll.Tick += delegate {
                attempts++;
                IntPtr found = FindBigHudWindow();
                if (found != IntPtr.Zero) {
                    poll.Stop();
                    poll.Dispose();
                    _bigHudLaunching = false;
                    _bigHudHwnd = found;
                    DockBigHud(found, topMost);
                    ApplyBigHudStyle(found, opacityPct, topMost);
                    Log("BIG_HUD_LAUNCHED hWnd=" + found.ToInt64());
                } else if (attempts >= 28) {
                    poll.Stop();
                    poll.Dispose();
                    _bigHudLaunching = false;
                    Log("BIG_HUD_LAUNCH_TIMEOUT");
                }
            };
            poll.Start();
        }

        private static IntPtr FindBigHudWindow() {
            IntPtr found = IntPtr.Zero;
            EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
                if (GetWindow(hWnd, GW_OWNER) != IntPtr.Zero) return true;
                int len = GetWindowTextLength(hWnd);
                if (len <= 0) return true;
                StringBuilder sb = new StringBuilder(len + 1);
                GetWindowText(hWnd, sb, sb.Capacity);
                string title = sb.ToString();

                bool isHudLoadingUrl =
                    title.IndexOf("127.0.0.1:3847/?hud=1", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    title.IndexOf("localhost:3847/?hud=1", StringComparison.OrdinalIgnoreCase) >= 0;
                if (!isHudLoadingUrl) {
                    if (title.IndexOf("Mini HUD", StringComparison.OrdinalIgnoreCase) < 0) return true;
                    if (title.IndexOf("TFT RACE", StringComparison.OrdinalIgnoreCase) < 0 &&
                        title.IndexOf("TFT FLEX", StringComparison.OrdinalIgnoreCase) < 0 &&
                        title.IndexOf("— Mini HUD", StringComparison.OrdinalIgnoreCase) < 0 &&
                        title.IndexOf("- Mini HUD", StringComparison.OrdinalIgnoreCase) < 0) return true;
                }

                StringBuilder cls = new StringBuilder(128);
                GetClassName(hWnd, cls, cls.Capacity);
                if (cls.ToString().IndexOf("Chrome_WidgetWin", StringComparison.OrdinalIgnoreCase) < 0) return true;

                found = hWnd;
                return false;
            }, IntPtr.Zero);
            return found;
        }

        private static void DockBigHud(IntPtr hWnd, bool topMost) {
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            int w = Math.Min(wa.Width - 32, Math.Min(1140, Math.Max(860, (int)Math.Round(wa.Width * 0.62))));
            int h = Math.Min(wa.Height - 32, Math.Min(680, Math.Max(480, (int)Math.Round(w * 0.60))));
            int x = wa.Left + Math.Max(16, (wa.Width - w) / 2);
            int y = wa.Top + Math.Max(16, (wa.Height - h) / 2);
            SetWindowPos(hWnd, topMost ? HWND_TOPMOST : HWND_NOTOPMOST, x, y, w, h, SWP_SHOWWINDOW | SWP_NOACTIVATE);
        }

        private static void ApplyBigHudStyle(IntPtr hWnd, int opacityPct, bool topMost) {
            int op = Math.Min(100, Math.Max(55, opacityPct));
            byte alpha = (byte)Math.Round((op / 100.0) * 255.0);
            int ex = GetWindowLong(hWnd, GWL_EXSTYLE);
            if ((ex & WS_EX_LAYERED) == 0) SetWindowLong(hWnd, GWL_EXSTYLE, ex | WS_EX_LAYERED);
            SetLayeredWindowAttributes(hWnd, 0, alpha, LWA_ALPHA);
            if (topMost) {
                SetWindowPos(hWnd, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
                SetWindowPos(hWnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            } else {
                SetWindowPos(hWnd, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            }
        }

        private static void LaunchBigHudBrowser() {
            string hudUrl = BaseUrl + "/?hud=1";
            string hudProfile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "TFT_Tryhard_HUD_Profile");
            string[] candidates = new[] {
                @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
                @"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
                @"C:\Program Files\Google\Chrome\Application\chrome.exe",
                @"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
            };
            string browser = null;
            for (int i = 0; i < candidates.Length; i++) {
                if (File.Exists(candidates[i])) { browser = candidates[i]; break; }
            }
            try {
                if (!string.IsNullOrEmpty(browser)) {
                    Process.Start(new ProcessStartInfo {
                        FileName = browser,
                        Arguments = "--app=" + hudUrl + " --user-data-dir=\"" + hudProfile + "\" --window-size=1140,680",
                        UseShellExecute = false
                    });
                } else {
                    Process.Start(new ProcessStartInfo { FileName = hudUrl, UseShellExecute = true });
                }
            } catch { }
        }

        private static void OpenMainAppWindow() {
            try {
                string launcher = Path.Combine(_appDir, "TFT FLEX.exe");
                if (File.Exists(launcher)) {
                    Process.Start(new ProcessStartInfo { FileName = launcher, WorkingDirectory = _appDir, UseShellExecute = true });
                    return;
                }
                Process.Start(new ProcessStartInfo { FileName = BaseUrl, UseShellExecute = true });
            } catch { }
        }

        private static void SignalStop() {
            try {
                EventWaitHandle ev = EventWaitHandle.OpenExisting(StopEventName);
                ev.Set();
            } catch { }
        }

        private static void SignalShowHud() {
            try {
                using (EventWaitHandle ev = EventWaitHandle.OpenExisting(ShowHudEventName)) {
                    ev.Set();
                }
            } catch { }
        }

        private static void EnableDpiAwareness() {
            try { if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return; } catch { }
            try { SetProcessDPIAware(); } catch { }
        }

        private static void Log(string line) {
            if (string.IsNullOrEmpty(_logFile)) return;
            try {
                FileInfo fi = new FileInfo(_logFile);
                if (fi.Exists && fi.Length > 1024 * 1024) {
                    string old = _logFile + ".old";
                    if (File.Exists(old)) File.Delete(old);
                    File.Move(_logFile, old);
                }
                File.AppendAllText(_logFile, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + " " + line + Environment.NewLine, Encoding.UTF8);
            } catch { }
        }
    }
}
