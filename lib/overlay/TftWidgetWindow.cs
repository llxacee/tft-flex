using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace TftOverlay {
    public sealed class TftWidgetWindow : Form {
        private const int GWL_EXSTYLE = -20;
        private const int WS_EX_TRANSPARENT = 0x00000020;
        private const int WS_EX_TOPMOST = 0x00000008;
        private const int WS_EX_TOOLWINDOW = 0x00000080;
        private const int WS_EX_NOACTIVATE = 0x08000000;
        private const int WM_NCLBUTTONDOWN = 0x00A1;
        private const int HTCAPTION = 2;

        [StructLayout(LayoutKind.Sequential)]
        private struct MARGINS {
            public int Left;
            public int Right;
            public int Top;
            public int Bottom;
        }

        [DllImport("dwmapi.dll")]
        private static extern int DwmExtendFrameIntoClientArea(IntPtr hWnd, ref MARGINS pMarInset);

        [DllImport("user32.dll")]
        private static extern int GetWindowLong(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll")]
        private static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);

        [DllImport("user32.dll")]
        private static extern bool ReleaseCapture();

        [DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr hWnd, int Msg, int wParam, int lParam);

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        private static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
        private const uint SWP_NOMOVE = 0x0002;
        private const uint SWP_NOSIZE = 0x0001;
        private const uint SWP_NOACTIVATE = 0x0010;

        private readonly string _widgetId;
        private readonly string _url;
        private readonly WebView2 _webView;
        private bool _wvReady = false;
        private bool _clickThrough = false;
        private int _lastOpacity = 96;
        private Point _lastSavedPos;
        private bool _isDragging = false;
        private DateTime _lastDragEndUtc = DateTime.MinValue;
        private bool _initialLayoutApplied = false;
        private System.Windows.Forms.Timer _dragSaveTimer;

        public string WidgetId { get { return _widgetId; } }
        public event Action<string, int, int> OnPositionChanged;
        public event Action<string> OnOpenMainApp;
        public event Action<string> OnWidgetCloseRequested;

        public TftWidgetWindow(string widgetId, string baseUrl, Size initialSize, Point initialPos) {
            _widgetId = widgetId;
            _url = baseUrl.TrimEnd('/') + "/?widget=" + widgetId;
            _lastSavedPos = initialPos;

            this.FormBorderStyle = FormBorderStyle.None;
            this.ShowInTaskbar = false;
            this.TopMost = true;
            this.StartPosition = FormStartPosition.Manual;
            this.Location = initialPos;
            this.Size = initialSize;
            this.BackColor = Color.Black;
            this.Text = "TFT RACE Widget - " + widgetId;

            _webView = new WebView2 {
                Dock = DockStyle.Fill,
                DefaultBackgroundColor = Color.Transparent
            };
            this.Controls.Add(_webView);

            _dragSaveTimer = new System.Windows.Forms.Timer { Interval = 260 };
            _dragSaveTimer.Tick += delegate {
                _dragSaveTimer.Stop();
                if (_isDragging) return;
                CommitCurrentPosition();
            };

            this.ResizeBegin += delegate {
                _isDragging = true;
                if (_dragSaveTimer != null) _dragSaveTimer.Stop();
            };

            this.ResizeEnd += delegate {
                _isDragging = false;
                _lastDragEndUtc = DateTime.UtcNow;
                CommitCurrentPosition();
            };

            this.LocationChanged += delegate {
                if (!this.Visible || !_isDragging) return;
                // Không gửi HTTP liên tục khi đang kéo để tránh giật ngược do SSE echo
            };
        }

        private void CommitCurrentPosition() {
            if (!this.Visible) return;
            if (Math.Abs(this.Location.X - _lastSavedPos.X) >= 2 || Math.Abs(this.Location.Y - _lastSavedPos.Y) >= 2) {
                _lastSavedPos = this.Location;
                _lastDragEndUtc = DateTime.UtcNow;
                Action<string, int, int> handler = OnPositionChanged;
                if (handler != null) handler(_widgetId, this.Location.X, this.Location.Y);
            }
        }

        protected override CreateParams CreateParams {
            get {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
                return cp;
            }
        }

        protected override bool ShowWithoutActivation {
            get { return true; }
        }

        protected override void OnHandleCreated(EventArgs e) {
            base.OnHandleCreated(e);
            try {
                MARGINS m = new MARGINS { Left = -1, Right = -1, Top = -1, Bottom = -1 };
                DwmExtendFrameIntoClientArea(this.Handle, ref m);
            } catch { }
        }

        public async Task InitAsync(CoreWebView2Environment sharedEnv) {
            if (_wvReady) return;
            await _webView.EnsureCoreWebView2Async(sharedEnv);
            _webView.DefaultBackgroundColor = Color.Transparent;

            CoreWebView2 core = _webView.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.WebMessageReceived += HandleWebMessage;

            _wvReady = true;
            core.Navigate(_url);
            ApplyOpacity(_lastOpacity);
        }

        public void SetClickThrough(bool locked) {
            _clickThrough = locked;
            if (!this.IsHandleCreated) return;
            int ex = GetWindowLong(this.Handle, GWL_EXSTYLE);
            if (locked) {
                ex |= WS_EX_TRANSPARENT | WS_EX_NOACTIVATE;
            } else {
                ex &= ~WS_EX_TRANSPARENT;
                ex |= WS_EX_NOACTIVATE;
            }
            SetWindowLong(this.Handle, GWL_EXSTYLE, ex);
        }

        public void ApplyOpacity(int opacityPct) {
            int op = Math.Min(100, Math.Max(55, opacityPct));
            _lastOpacity = op;
            if (!_wvReady || _webView.CoreWebView2 == null) return;
            try {
                double cssOp = op / 100.0;
                string js = "document.documentElement.style.opacity='" + cssOp.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture) + "';";
                _webView.CoreWebView2.ExecuteScriptAsync(js);
            } catch { }
        }

        public void ApplyLayout(int x, int y, int opacityPct) {
            ApplyOpacity(opacityPct);
            // Bỏ qua cập nhật tọa độ từ SSE khi đang kéo hoặc vừa thả chuột xong (tránh giật do echo cũ)
            if (_isDragging) return;
            if (_initialLayoutApplied && (DateTime.UtcNow - _lastDragEndUtc).TotalMilliseconds < 1500) return;

            Rectangle va = SystemInformation.VirtualScreen;
            int maxX = Math.Max(va.Left, va.Right - Math.Max(60, this.Width));
            int maxY = Math.Max(va.Top, va.Bottom - Math.Max(40, this.Height));
            int minX = (string.Equals(_widgetId, "pinned-comp", StringComparison.OrdinalIgnoreCase)) ? va.Left - 12 : va.Left;
            int cx = Math.Max(minX, Math.Min(maxX, x));
            int cy = Math.Max(va.Top, Math.Min(maxY, y));
            if (!_initialLayoutApplied || Math.Abs(this.Location.X - cx) >= 2 || Math.Abs(this.Location.Y - cy) >= 2) {
                _initialLayoutApplied = true;
                _lastSavedPos = new Point(cx, cy);
                this.Location = _lastSavedPos;
            }
        }

        public void BumpTopMost() {
            if (!this.IsHandleCreated || !this.Visible) return;
            SetWindowPos(this.Handle, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }

        private void HandleWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e) {
            try {
                string raw = e.WebMessageAsJson;
                if (string.IsNullOrEmpty(raw)) return;
                JavaScriptSerializer js = new JavaScriptSerializer();
                var dict = js.DeserializeObject(raw) as System.Collections.Generic.Dictionary<string, object>;
                if (dict == null || !dict.ContainsKey("type")) return;
                string type = Convert.ToString(dict["type"]);

                if (type == "drag_start") {
                    if (_clickThrough) return;
                    this.BeginInvoke((Action)delegate {
                        _isDragging = true;
                        ReleaseCapture();
                        SendMessage(this.Handle, WM_NCLBUTTONDOWN, HTCAPTION, 0);
                        // SendMessage(WM_NCLBUTTONDOWN) blocks until mouse release -> safe to commit exact final position right here
                        _isDragging = false;
                        _lastDragEndUtc = DateTime.UtcNow;
                        CommitCurrentPosition();
                    });
                } else if (type == "open_app") {
                    string tab = dict.ContainsKey("tab") ? Convert.ToString(dict["tab"]) : "chotbai";
                    Action<string> h = OnOpenMainApp;
                    if (h != null) h(tab);
                } else if (type == "widget_close") {
                    Action<string> h = OnWidgetCloseRequested;
                    if (h != null) h(_widgetId);
                }
            } catch { }
        }

        protected override void Dispose(bool disposing) {
            if (disposing) {
                try { if (_dragSaveTimer != null) { _dragSaveTimer.Stop(); _dragSaveTimer.Dispose(); } } catch { }
                try { _webView.Dispose(); } catch { }
            }
            base.Dispose(disposing);
        }
    }
}
