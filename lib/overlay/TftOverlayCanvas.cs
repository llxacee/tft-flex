using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace TftOverlay {
    public struct RoiRectF {
        public float X;
        public float Y;
        public float W;
        public float H;

        public RoiRectF(float x, float y, float w, float h) {
            X = x; Y = y; W = w; H = h;
        }

        public Rectangle ToPixelRect(int cw, int ch) {
            return new Rectangle(
                (int)Math.Round(X * cw),
                (int)Math.Round(Y * ch),
                Math.Max(1, (int)Math.Round(W * cw)),
                Math.Max(1, (int)Math.Round(H * ch))
            );
        }
    }

    public sealed class OverlayRois {
        public RoiRectF ShopContainer = new RoiRectF(0.249f, 0.858f, 0.522f, 0.134f);
        public RoiRectF[] ShopSlots = new RoiRectF[] {
            new RoiRectF(0.249f, 0.858f, 0.100f, 0.134f),
            new RoiRectF(0.354f, 0.858f, 0.100f, 0.134f),
            new RoiRectF(0.460f, 0.858f, 0.100f, 0.134f),
            new RoiRectF(0.565f, 0.858f, 0.100f, 0.134f),
            new RoiRectF(0.671f, 0.858f, 0.100f, 0.134f)
        };
        public RoiRectF ArmoryContainer = new RoiRectF(0.185f, 0.785f, 0.630f, 0.210f);
        public float ArmorySlotW = 0.0360f;
        public float ArmorySlotH = 0.0639f;
        public float ArmorySlotPitch = 0.1256f;
        public float ArmoryCenterY = 0.8615f;

        public RoiRectF AugmentsContainer = new RoiRectF(0.1800f, 0.2600f, 0.6400f, 0.4900f);
        public RoiRectF[] AugmentCards = new RoiRectF[] {
            new RoiRectF(0.1880f, 0.2685f, 0.1760f, 0.4715f),
            new RoiRectF(0.4120f, 0.2685f, 0.1760f, 0.4715f),
            new RoiRectF(0.6360f, 0.2685f, 0.1760f, 0.4715f)
        };

        public static OverlayRois Load(string roisJsonPath, string calibrationJsonPath) {
            OverlayRois r = new OverlayRois();
            JavaScriptSerializer js = new JavaScriptSerializer();
            TryApplyJson(r, roisJsonPath, js);
            TryApplyCalibration(r, calibrationJsonPath, js);
            return r;
        }

        private static void TryApplyJson(OverlayRois r, string path, JavaScriptSerializer js) {
            if (string.IsNullOrEmpty(path) || !File.Exists(path)) return;
            try {
                Dictionary<string, object> root = js.DeserializeObject(File.ReadAllText(path, Encoding.UTF8)) as Dictionary<string, object>;
                if (root == null) return;

                Dictionary<string, object> shop = root.ContainsKey("shop") ? root["shop"] as Dictionary<string, object> : null;
                if (shop != null) {
                    RoiRectF tmp;
                    if (TryReadRect(shop, "container", out tmp)) r.ShopContainer = tmp;
                    if (shop.ContainsKey("slots")) {
                        object[] arr = ToObjArray(shop["slots"]);
                        if (arr != null && arr.Length == 5) {
                            for (int i = 0; i < 5; i++) {
                                RoiRectF sr;
                                if (TryParseRectDict(arr[i] as Dictionary<string, object>, out sr)) r.ShopSlots[i] = sr;
                            }
                        }
                    }
                }

                Dictionary<string, object> arm = root.ContainsKey("armory") ? root["armory"] as Dictionary<string, object> : null;
                if (arm != null) {
                    RoiRectF tmp;
                    if (TryReadRect(arm, "container", out tmp)) r.ArmoryContainer = tmp;
                    Dictionary<string, object> sz = arm.ContainsKey("slotSize") ? arm["slotSize"] as Dictionary<string, object> : null;
                    if (sz != null) {
                        r.ArmorySlotW = GetFloat(sz, "w", r.ArmorySlotW);
                        r.ArmorySlotH = GetFloat(sz, "h", r.ArmorySlotH);
                    }
                    r.ArmorySlotPitch = GetFloat(arm, "slotPitch", r.ArmorySlotPitch);
                    r.ArmoryCenterY = GetFloat(arm, "centerY", r.ArmoryCenterY);
                }

                Dictionary<string, object> aug = root.ContainsKey("augments") ? root["augments"] as Dictionary<string, object> : null;
                if (aug != null) {
                    RoiRectF tmp;
                    if (TryReadRect(aug, "container", out tmp)) r.AugmentsContainer = tmp;
                    if (aug.ContainsKey("cards")) {
                        object[] arr = ToObjArray(aug["cards"]);
                        if (arr != null && arr.Length == 3) {
                            for (int i = 0; i < 3; i++) {
                                RoiRectF cr;
                                if (TryParseRectDict(arr[i] as Dictionary<string, object>, out cr)) r.AugmentCards[i] = cr;
                            }
                        }
                    }
                }
            } catch { }
        }

        private static void TryApplyCalibration(OverlayRois r, string path, JavaScriptSerializer js) {
            if (string.IsNullOrEmpty(path) || !File.Exists(path)) return;
            try {
                Dictionary<string, object> root = js.DeserializeObject(File.ReadAllText(path, Encoding.UTF8)) as Dictionary<string, object>;
                if (root == null) return;
                RoiRectF sr, ar, gr;
                if (TryReadRect(root, "shop", out sr)) {
                    r.ApplyShopContainer(sr);
                }
                if (TryReadRect(root, "armory", out ar)) {
                    r.ApplyArmoryContainer(ar);
                }
                if (TryReadRect(root, "augments", out gr)) {
                    r.ApplyAugmentsContainer(gr);
                }
            } catch { }
        }

        public void ApplyShopContainer(RoiRectF box) {
            ShopContainer = box;
            float slotGap = box.W * 0.011f;
            float slotW = (box.W - slotGap * 4f) / 5f;
            for (int i = 0; i < 5; i++) {
                ShopSlots[i] = new RoiRectF(box.X + i * (slotW + slotGap), box.Y, slotW, box.H);
            }
        }

        public void ApplyArmoryContainer(RoiRectF box) {
            ArmoryContainer = box;
            ArmoryCenterY = box.Y + box.H * 0.364f;
            ArmorySlotH = box.H * 0.304f;
            ArmorySlotW = ArmorySlotH * 0.5625f;
            ArmorySlotPitch = ArmorySlotW * 3.49f;
        }

        public void ApplyAugmentsContainer(RoiRectF box) {
            AugmentsContainer = box;
            float padX = box.W * 0.0125f;
            float cardW = box.W * 0.2750f;
            float gap = box.W * 0.0750f;
            float cardY = box.Y + box.H * 0.0173f;
            float cardH = box.H * 0.9622f;
            for (int i = 0; i < 3; i++) {
                AugmentCards[i] = new RoiRectF(box.X + padX + i * (cardW + gap), cardY, cardW, cardH);
            }
        }

        public Rectangle GetArmorySlotPixelRect(int idx, int totalCount, int cw, int ch) {
            if (totalCount < 1) totalCount = 1;
            float sw = ArmorySlotW * cw;
            float sh = ArmorySlotH * ch;
            float pitch = ArmorySlotPitch * cw;
            float totalSpan = (totalCount - 1) * pitch + sw;
            float startX = (ArmoryContainer.X + ArmoryContainer.W * 0.5f) * cw - totalSpan * 0.5f;
            float cy = ArmoryCenterY * ch;
            return new Rectangle(
                (int)Math.Round(startX + idx * pitch),
                (int)Math.Round(cy - sh * 0.5f),
                Math.Max(20, (int)Math.Round(sw)),
                Math.Max(20, (int)Math.Round(sh))
            );
        }

        public string ToCalibrationJson() {
            var dict = new Dictionary<string, object> {
                { "shop", new Dictionary<string, object> { { "x", Math.Round(ShopContainer.X, 4) }, { "y", Math.Round(ShopContainer.Y, 4) }, { "w", Math.Round(ShopContainer.W, 4) }, { "h", Math.Round(ShopContainer.H, 4) } } },
                { "armory", new Dictionary<string, object> { { "x", Math.Round(ArmoryContainer.X, 4) }, { "y", Math.Round(ArmoryContainer.Y, 4) }, { "w", Math.Round(ArmoryContainer.W, 4) }, { "h", Math.Round(ArmoryContainer.H, 4) } } },
                { "augments", new Dictionary<string, object> { { "x", Math.Round(AugmentsContainer.X, 4) }, { "y", Math.Round(AugmentsContainer.Y, 4) }, { "w", Math.Round(AugmentsContainer.W, 4) }, { "h", Math.Round(AugmentsContainer.H, 4) } } }
            };
            return new JavaScriptSerializer().Serialize(dict);
        }

        private static object[] ToObjArray(object v) {
            if (v is object[]) return (object[])v;
            ArrayList al = v as ArrayList;
            return al != null ? al.ToArray() : null;
        }

        private static bool TryReadRect(Dictionary<string, object> parent, string key, out RoiRectF rect) {
            rect = new RoiRectF();
            if (parent == null || !parent.ContainsKey(key)) return false;
            return TryParseRectDict(parent[key] as Dictionary<string, object>, out rect);
        }

        private static bool TryParseRectDict(Dictionary<string, object> d, out RoiRectF rect) {
            rect = new RoiRectF();
            if (d == null) return false;
            rect.X = GetFloat(d, "x", 0f);
            rect.Y = GetFloat(d, "y", 0f);
            rect.W = GetFloat(d, "w", 0f);
            rect.H = GetFloat(d, "h", 0f);
            return rect.W > 0.01f && rect.H > 0.01f;
        }

        private static float GetFloat(Dictionary<string, object> d, string key, float fallback) {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return fallback;
            try { return Convert.ToSingle(d[key], System.Globalization.CultureInfo.InvariantCulture); } catch { return fallback; }
        }
    }

    public sealed class TftOverlayCanvas : Form {
        private const int GWL_EXSTYLE = -20;
        private const int WS_EX_LAYERED = 0x00080000;
        private const int WS_EX_TRANSPARENT = 0x00000020;
        private const int WS_EX_TOPMOST = 0x00000008;
        private const int WS_EX_TOOLWINDOW = 0x00000080;
        private const int WS_EX_NOACTIVATE = 0x08000000;
        private const byte AC_SRC_OVER = 0x00;
        private const byte AC_SRC_ALPHA = 0x01;
        private const uint ULW_ALPHA = 0x00000002;

        [StructLayout(LayoutKind.Sequential)]
        private struct BLENDFUNCTION {
            public byte BlendOp;
            public byte BlendFlags;
            public byte SourceConstantAlpha;
            public byte AlphaFormat;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct SIZE {
            public int cx;
            public int cy;
        }

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool UpdateLayeredWindow(
            IntPtr hwnd, IntPtr hdcDst, ref NativePoint pptDst, ref SIZE psize,
            IntPtr hdcSrc, ref NativePoint pptSrc, uint crKey, ref BLENDFUNCTION pblend, uint dwFlags);

        [DllImport("user32.dll")]
        private static extern IntPtr GetDC(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

        [DllImport("gdi32.dll")]
        private static extern IntPtr CreateCompatibleDC(IntPtr hDC);

        [DllImport("gdi32.dll")]
        private static extern bool DeleteDC(IntPtr hdc);

        [DllImport("gdi32.dll")]
        private static extern IntPtr SelectObject(IntPtr hDC, IntPtr hObject);

        [DllImport("gdi32.dll")]
        private static extern bool DeleteObject(IntPtr hObject);

        [DllImport("user32.dll")]
        private static extern int GetWindowLong(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll")]
        private static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        private static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
        private const uint SWP_NOSIZE = 0x0001;
        private const uint SWP_NOMOVE = 0x0002;
        private const uint SWP_NOACTIVATE = 0x0010;
        private const uint SWP_SHOWWINDOW = 0x0040;

        public event Action<string> OnLog;
        private string _lastDrawLogSig = "";

        private LiveSnapshot _snapshot = new LiveSnapshot();
        private OverlayRois _rois;
        private readonly string _calibrationPath;
        private Rectangle _currentBounds = Rectangle.Empty;
        private bool _calibrating = false;
        private string _dragTarget = null; // "shop" | "armory" | "augments"
        private bool _dragResize = false;
        private Point _dragStartMouse;
        private RoiRectF _dragStartRoi;
        private string _lastRenderHash = "";

        public event Action<string> OnCalibrationSaved;

        public bool IsCalibrating { get { return _calibrating; } }

        public TftOverlayCanvas(OverlayRois rois, string calibrationPath) {
            _rois = rois ?? new OverlayRois();
            _calibrationPath = calibrationPath;

            this.FormBorderStyle = FormBorderStyle.None;
            this.ShowInTaskbar = false;
            this.TopMost = true;
            this.StartPosition = FormStartPosition.Manual;
            this.DoubleBuffered = false;
            this.Text = "TFT RACE Overlay Canvas";
        }

        protected override CreateParams CreateParams {
            get {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
                return cp;
            }
        }

        protected override bool ShowWithoutActivation {
            get { return true; }
        }

        public void SetClickThrough(bool clickThrough) {
            if (!this.IsHandleCreated) return;
            int ex = GetWindowLong(this.Handle, GWL_EXSTYLE);
            if (clickThrough) {
                ex |= WS_EX_TRANSPARENT | WS_EX_NOACTIVATE;
            } else {
                ex &= ~(WS_EX_TRANSPARENT | WS_EX_NOACTIVATE);
            }
            SetWindowLong(this.Handle, GWL_EXSTYLE, ex);
        }

        public void UpdateSnapshot(LiveSnapshot snap) {
            if (snap == null) return;
            _snapshot = snap;
            RenderIfDirty(false);
        }

        public void BumpTopMost() {
            if (!this.IsHandleCreated || !this.Visible) return;
            SetWindowPos(this.Handle, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }

        public void SyncBounds(Rectangle bounds, bool visible) {
            if (!visible || bounds.Width < 200 || bounds.Height < 200) {
                if (this.Visible) this.Hide();
                return;
            }
            bool wasHidden = !this.Visible;
            bool moved = bounds != _currentBounds;
            _currentBounds = bounds;
            if (wasHidden) {
                this.Show();
            }
            if (moved || wasHidden) {
                SetWindowPos(this.Handle, HWND_TOPMOST, bounds.X, bounds.Y, bounds.Width, bounds.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
                RenderIfDirty(true);
            } else {
                BumpTopMost();
            }
        }

        public void EnterCalibrationMode() {
            _calibrating = true;
            SetClickThrough(false);
            RenderIfDirty(true);
        }

        public void ExitCalibrationMode(bool save) {
            _calibrating = false;
            _dragTarget = null;
            if (save && !string.IsNullOrEmpty(_calibrationPath)) {
                try {
                    string dir = Path.GetDirectoryName(_calibrationPath);
                    if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                    string json = _rois.ToCalibrationJson();
                    File.WriteAllText(_calibrationPath, json, Encoding.UTF8);
                    Action<string> ev = OnCalibrationSaved;
                    if (ev != null) ev(json);
                } catch { }
            }
            SetClickThrough(true);
            RenderIfDirty(true);
        }

        protected override void OnMouseDown(MouseEventArgs e) {
            if (!_calibrating || e.Button != MouseButtons.Left || _currentBounds.Width < 100) return;
            int cw = _currentBounds.Width;
            int ch = _currentBounds.Height;
            string[] keys = new[] { "augments", "armory", "shop" };
            for (int i = 0; i < keys.Length; i++) {
                RoiRectF rf = GetRoiByKey(keys[i]);
                Rectangle pr = rf.ToPixelRect(cw, ch);
                if (pr.Contains(e.Location)) {
                    _dragTarget = keys[i];
                    _dragStartMouse = e.Location;
                    _dragStartRoi = rf;
                    Rectangle handle = new Rectangle(pr.Right - 22, pr.Bottom - 22, 24, 24);
                    _dragResize = handle.Contains(e.Location);
                    this.Capture = true;
                    break;
                }
            }
        }

        protected override void OnMouseMove(MouseEventArgs e) {
            if (!_calibrating || _dragTarget == null || _currentBounds.Width < 100) return;
            float dx = (e.X - _dragStartMouse.X) / (float)_currentBounds.Width;
            float dy = (e.Y - _dragStartMouse.Y) / (float)_currentBounds.Height;
            RoiRectF next = _dragStartRoi;
            if (_dragResize) {
                next.W = Math.Max(0.08f, Math.Min(1f - next.X, _dragStartRoi.W + dx));
                next.H = Math.Max(0.06f, Math.Min(1f - next.Y, _dragStartRoi.H + dy));
            } else {
                next.X = Math.Max(0f, Math.Min(1f - next.W, _dragStartRoi.X + dx));
                next.Y = Math.Max(0f, Math.Min(1f - next.H, _dragStartRoi.Y + dy));
            }
            SetRoiByKey(_dragTarget, next);
            RenderIfDirty(true);
        }

        protected override void OnMouseUp(MouseEventArgs e) {
            if (_dragTarget != null) {
                _dragTarget = null;
                this.Capture = false;
            }
        }

        private RoiRectF GetRoiByKey(string key) {
            if (key == "shop") return _rois.ShopContainer;
            if (key == "armory") return _rois.ArmoryContainer;
            return _rois.AugmentsContainer;
        }

        private void SetRoiByKey(string key, RoiRectF rect) {
            if (key == "shop") _rois.ApplyShopContainer(rect);
            else if (key == "armory") _rois.ApplyArmoryContainer(rect);
            else _rois.ApplyAugmentsContainer(rect);
        }

        private string ComputeRenderHash() {
            if (_calibrating) return "CALIB_" + _currentBounds.Width + "x" + _currentBounds.Height + "_" + _rois.ToCalibrationJson();
            OverlaySettingsModel st = _snapshot.Settings;
            return string.Format("{0}|{1}x{2}|{3}|{4}|{5}|{6}|{7}|{8}|{9}|{10}",
                _snapshot.Version, _currentBounds.Width, _currentBounds.Height,
                _snapshot.ShopVisible && st.ShopHighlight,
                st.StarCue,
                _snapshot.ArmoryVisible && st.ArmoryTier,
                _snapshot.AugmentsVisible && st.AugmentTier,
                _snapshot.ShopSlots.Count, _snapshot.ArmoryItems.Count, _snapshot.AugmentCards.Count,
                _snapshot.HudOpacity);
        }

        public void RenderIfDirty(bool force) {
            if (!this.IsHandleCreated || _currentBounds.Width < 200 || _currentBounds.Height < 200) return;
            string hash = ComputeRenderHash();
            if (!force && hash == _lastRenderHash) return;
            _lastRenderHash = hash;

            int cw = _currentBounds.Width;
            int ch = _currentBounds.Height;
            using (Bitmap bmp = new Bitmap(cw, ch, PixelFormat.Format32bppPArgb))
            using (Graphics g = Graphics.FromImage(bmp)) {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
                g.Clear(Color.Transparent);

                if (_calibrating) {
                    DrawCalibrationBoxes(g, cw, ch);
                } else {
                    OverlaySettingsModel st = _snapshot.Settings;
                    if (_snapshot.ShopVisible && st.ShopHighlight) {
                        DrawShopHighlights(g, cw, ch, st.StarCue);
                    }
                    if (_snapshot.ArmoryVisible && st.ArmoryTier) {
                        DrawArmoryBadges(g, cw, ch);
                    }
                    if (_snapshot.AugmentsVisible && st.AugmentTier) {
                        DrawAugmentBadges(g, cw, ch);
                    }
                }

                PushBitmapToLayeredWindow(bmp, _currentBounds.X, _currentBounds.Y);
            }
        }

        private void DrawShopHighlights(Graphics g, int cw, int ch, bool showStarCue) {
            for (int i = 0; i < _snapshot.ShopSlots.Count; i++) {
                ShopSlotModel slot = _snapshot.ShopSlots[i];
                if (slot.Idx < 0 || slot.Idx >= _rois.ShopSlots.Length) continue;
                // Chỉ khoanh sáng & gắn nhãn ★ NÂNG cho tướng nằm trong đội hình / Team Planner đã ghim
                if (!slot.InPinnedComp) continue;

                Rectangle r = _rois.ShopSlots[slot.Idx].ToPixelRect(cw, ch);
                r.Inflate(-2, -2);

                Color borderColor = Color.FromArgb(245, 34, 211, 238); // cyan core
                string tag = "KHUNG";
                if (slot.HighlightRole == "carry") {
                    borderColor = Color.FromArgb(255, 251, 191, 36); // phoenix gold
                    tag = "CHỦ LỰC";
                } else if (slot.HighlightRole == "reroll") {
                    borderColor = Color.FromArgb(255, 232, 121, 249); // prismatic purple
                    tag = "ROLL 3★";
                }

                using (GraphicsPath path = RoundedRect(r, 8))
                using (Pen glowPen = new Pen(Color.FromArgb(115, borderColor.R, borderColor.G, borderColor.B), 9f))
                using (Pen mainPen = new Pen(borderColor, 3.2f)) {
                    g.DrawPath(glowPen, path);
                    g.DrawPath(mainPen, path);
                }

                if (slot.InPinnedComp) {
                    DrawPill(g, r.X + 6, Math.Max(2, r.Y - 18), tag, Color.FromArgb(230, 8, 17, 32), borderColor, Color.White, 9.5f);
                }

                if (showStarCue && slot.StarCue) {
                    DrawPill(g, r.Right - 64, Math.Max(2, r.Y - 18), "★ NÂNG", Color.FromArgb(245, 245, 158, 11), Color.FromArgb(255, 253, 224, 71), Color.FromArgb(255, 5, 12, 22), 9.5f);
                }
            }
        }

        private void DrawArmoryBadges(Graphics g, int cw, int ch) {
            int total = _snapshot.ArmoryItems.Count;
            if (total == 0) return;
            for (int i = 0; i < total; i++) {
                ArmoryItemModel it = _snapshot.ArmoryItems[i];
                Rectangle r = _rois.GetArmorySlotPixelRect(it.Idx, total, cw, ch);
                // Badge S/A/B/C ở góc trên trái của từng ô Kho Vũ Khí
                DrawTierBadge(g, r.X - 6, r.Y - 6, it.Tier, 28);
            }
        }

        private void DrawAugmentBadges(Graphics g, int cw, int ch) {
            for (int i = 0; i < _snapshot.AugmentCards.Count; i++) {
                AugmentCardModel card = _snapshot.AugmentCards[i];
                if (card.Idx < 0 || card.Idx >= _rois.AugmentCards.Length) continue;
                Rectangle r = _rois.AugmentCards[card.Idx].ToPixelRect(cw, ch);
                int cx = r.X + r.Width / 2;
                int badgeSize = 36;
                // Khe giữa đáy thẻ Lõi (y=0.740) và nút Đổi lại (y=0.789) ~53px ở 1080p -> đặt badge + lý do gọn ngang không che nút
                int y = Math.Min(ch - badgeSize - 10, r.Bottom + 8);

                if (!string.IsNullOrEmpty(card.Reason)) {
                    string shortReason = card.Reason.Length > 28 ? card.Reason.Substring(0, 27) + "…" : card.Reason;
                    using (Font f = new Font("Segoe UI", 8.8f, FontStyle.Bold)) {
                        SizeF sz = g.MeasureString(shortReason, f);
                        int pillW = (int)Math.Ceiling(sz.Width) + 12;
                        int totalW = badgeSize + 6 + pillW;
                        int startX = Math.Max(4, Math.Min(cw - totalW - 4, cx - totalW / 2));
                        DrawTierBadge(g, startX, y, card.Tier, badgeSize);
                        DrawPill(g, startX + badgeSize + 6, y + 6, shortReason, Color.FromArgb(230, 8, 17, 32), Color.FromArgb(190, 34, 211, 238), Color.White, 8.8f);
                    }
                } else {
                    DrawTierBadge(g, cx - badgeSize / 2, y, card.Tier, badgeSize);
                }
            }
        }

        private void DrawCalibrationBoxes(Graphics g, int cw, int ch) {
            using (SolidBrush dim = new SolidBrush(Color.FromArgb(100, 5, 12, 22))) {
                g.FillRectangle(dim, 0, 0, cw, ch);
            }
            DrawPill(g, cw / 2 - 220, 22, "HIỆU CHỈNH 10 GIÂY (Alt+C): Kéo khung / kéo góc dưới phải rồi nhấn Alt+C để LƯU", Color.FromArgb(245, 11, 23, 42), Color.FromArgb(255, 251, 191, 36), Color.FromArgb(255, 253, 224, 71), 10.5f);

            DrawCalibRect(g, _rois.AugmentsContainer.ToPixelRect(cw, ch), "3 LÕI NÂNG CẤP", Color.FromArgb(255, 192, 132, 252));
            DrawCalibRect(g, _rois.ArmoryContainer.ToPixelRect(cw, ch), "KHO VŨ KHÍ", Color.FromArgb(255, 251, 191, 36));
            DrawCalibRect(g, _rois.ShopContainer.ToPixelRect(cw, ch), "CỬA HÀNG 5 Ô", Color.FromArgb(255, 34, 211, 238));
        }

        private void DrawCalibRect(Graphics g, Rectangle r, string label, Color clr) {
            using (SolidBrush fill = new SolidBrush(Color.FromArgb(42, clr.R, clr.G, clr.B)))
            using (Pen border = new Pen(clr, 2.5f)) {
                border.DashStyle = DashStyle.Dash;
                g.FillRectangle(fill, r);
                g.DrawRectangle(border, r);
            }
            DrawPill(g, r.X + 6, r.Y + 6, label, Color.FromArgb(230, 5, 12, 22), clr, clr, 10f);
            using (SolidBrush handle = new SolidBrush(clr)) {
                g.FillRectangle(handle, r.Right - 16, r.Bottom - 16, 16, 16);
            }
        }

        private static void DrawTierBadge(Graphics g, int x, int y, string tier, int size) {
            string t = string.IsNullOrEmpty(tier) ? "B" : tier.ToUpperInvariant();
            Color bg1, bg2, fg, border;
            if (t == "S") {
                bg1 = Color.FromArgb(255, 255, 81, 47);
                bg2 = Color.FromArgb(255, 251, 191, 36);
                fg = Color.FromArgb(255, 5, 12, 22);
                border = Color.FromArgb(255, 254, 240, 138);
            } else if (t == "A") {
                bg1 = Color.FromArgb(245, 8, 145, 178);
                bg2 = Color.FromArgb(245, 34, 211, 238);
                fg = Color.FromArgb(255, 5, 12, 22);
                border = Color.FromArgb(255, 165, 243, 252);
            } else if (t == "B") {
                bg1 = Color.FromArgb(235, 15, 23, 42);
                bg2 = Color.FromArgb(235, 30, 41, 59);
                fg = Color.FromArgb(255, 253, 224, 71);
                border = Color.FromArgb(255, 245, 158, 11);
            } else {
                bg1 = Color.FromArgb(230, 30, 41, 59);
                bg2 = Color.FromArgb(230, 51, 65, 85);
                fg = Color.FromArgb(255, 203, 213, 225);
                border = Color.FromArgb(255, 148, 163, 184);
            }

            Rectangle rect = new Rectangle(x, y, size, size);
            using (GraphicsPath p = RoundedRect(rect, 6))
            using (LinearGradientBrush br = new LinearGradientBrush(rect, bg1, bg2, 135f))
            using (Pen pen = new Pen(border, 2f))
            using (Font f = new Font("Segoe UI", size * 0.44f, FontStyle.Bold))
            using (SolidBrush tb = new SolidBrush(fg)) {
                g.FillPath(br, p);
                g.DrawPath(pen, p);
                using (StringFormat sf = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center }) {
                    g.DrawString(t, f, tb, rect, sf);
                }
            }
        }

        private static void DrawPill(Graphics g, int x, int y, string text, Color bg, Color border, Color fg, float fontSize) {
            using (Font f = new Font("Segoe UI", fontSize, FontStyle.Bold)) {
                SizeF sz = g.MeasureString(text, f);
                Rectangle rect = new Rectangle(x, y, (int)Math.Ceiling(sz.Width) + 12, (int)Math.Ceiling(sz.Height) + 4);
                using (GraphicsPath p = RoundedRect(rect, 5))
                using (SolidBrush br = new SolidBrush(bg))
                using (Pen pen = new Pen(border, 1.4f))
                using (SolidBrush tb = new SolidBrush(fg)) {
                    g.FillPath(br, p);
                    g.DrawPath(pen, p);
                    using (StringFormat sf = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center }) {
                        g.DrawString(text, f, tb, rect, sf);
                    }
                }
            }
        }

        private static GraphicsPath RoundedRect(Rectangle bounds, int radius) {
            int d = radius * 2;
            GraphicsPath path = new GraphicsPath();
            path.AddArc(bounds.X, bounds.Y, d, d, 180, 90);
            path.AddArc(bounds.Right - d, bounds.Y, d, d, 270, 90);
            path.AddArc(bounds.Right - d, bounds.Bottom - d, d, d, 0, 90);
            path.AddArc(bounds.X, bounds.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }

        private void PushBitmapToLayeredWindow(Bitmap bmp, int screenX, int screenY) {
            IntPtr screenDc = IntPtr.Zero;
            IntPtr memDc = IntPtr.Zero;
            IntPtr hBitmap = IntPtr.Zero;
            IntPtr oldBitmap = IntPtr.Zero;
            try {
                screenDc = GetDC(IntPtr.Zero);
                memDc = CreateCompatibleDC(screenDc);
                hBitmap = bmp.GetHbitmap(Color.FromArgb(0));
                oldBitmap = SelectObject(memDc, hBitmap);

                SIZE size = new SIZE { cx = bmp.Width, cy = bmp.Height };
                NativePoint src = new NativePoint { X = 0, Y = 0 };
                NativePoint dst = new NativePoint { X = screenX, Y = screenY };
                BLENDFUNCTION blend = new BLENDFUNCTION {
                    BlendOp = AC_SRC_OVER,
                    BlendFlags = 0,
                    SourceConstantAlpha = 255,
                    AlphaFormat = AC_SRC_ALPHA
                };
                bool ok = UpdateLayeredWindow(this.Handle, screenDc, ref dst, ref size, memDc, ref src, 0, ref blend, ULW_ALPHA);
                int err = ok ? 0 : Marshal.GetLastWin32Error();
                string drawSig = string.Format("ULW ok={0} err={1} shop={2} arm={3} aug={4}",
                    ok, err,
                    _snapshot.ShopVisible ? _snapshot.ShopSlots.Count : 0,
                    _snapshot.ArmoryVisible ? _snapshot.ArmoryItems.Count : 0,
                    _snapshot.AugmentsVisible ? _snapshot.AugmentCards.Count : 0);
                if ((!ok || drawSig.Contains("shop=0 arm=0 aug=0") == false) && drawSig != _lastDrawLogSig) {
                    _lastDrawLogSig = drawSig;
                    Action<string> lg = OnLog;
                    if (lg != null) lg(drawSig);
                }
            } finally {
                if (oldBitmap != IntPtr.Zero && memDc != IntPtr.Zero) SelectObject(memDc, oldBitmap);
                if (hBitmap != IntPtr.Zero) DeleteObject(hBitmap);
                if (memDc != IntPtr.Zero) DeleteDC(memDc);
                if (screenDc != IntPtr.Zero) ReleaseDC(IntPtr.Zero, screenDc);
            }
        }
    }
}
