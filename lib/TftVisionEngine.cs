using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace TftVisionEngine {
    internal struct RoiF {
        public float X, Y, W, H;
        public RoiF(float x, float y, float w, float h) { X = x; Y = y; W = w; H = h; }
        public Rectangle ToRect(int cw, int ch) {
            int x = Math.Max(0, Math.Min(cw - 1, (int)Math.Round(X * cw)));
            int y = Math.Max(0, Math.Min(ch - 1, (int)Math.Round(Y * ch)));
            int w = Math.Max(1, Math.Min(cw - x, (int)Math.Round(W * cw)));
            int h = Math.Max(1, Math.Min(ch - y, (int)Math.Round(H * ch)));
            return new Rectangle(x, y, w, h);
        }
        public Rectangle ToSubRect(Rectangle parent) {
            return new Rectangle(
                parent.X + (int)Math.Round(X * parent.Width),
                parent.Y + (int)Math.Round(Y * parent.Height),
                Math.Max(1, (int)Math.Round(W * parent.Width)),
                Math.Max(1, (int)Math.Round(H * parent.Height))
            );
        }
    }

    internal sealed class IndexEntry {
        public byte Group; // 1=shop_tile, 2=item, 3=augment, 4=trait_glyph
        public byte Meta;  // cost (1..7), itemCat (1..5), augRarity (1=Silver,2=Gold,3=Prismatic)
        public string ApiName = "";
        public ulong DHash;
        public byte[] HsvHist; // 48 bytes (for group 1..3), empty for group 4
        public byte[] RgbThumb; // (16*10*3) for group 1, (12*12*3) for groups 2/3, (16*16) bytes mask for group 4
        public float[] NormVec; // zero-mean unit-norm 256 vector for group 4 trait silhouettes
        public int ThumbW;
        public int ThumbH;
    }

    internal sealed class MatchResult {
        public string ApiName = "";
        public byte Meta;
        public float Score; // 0..1 higher is better
    }

    internal sealed class VisionRois {
        public RoiF ShopContainer = new RoiF(0.249f, 0.858f, 0.522f, 0.134f);
        public RoiF[] ShopSlots = new RoiF[] {
            new RoiF(0.249f, 0.858f, 0.100f, 0.134f),
            new RoiF(0.354f, 0.858f, 0.100f, 0.134f),
            new RoiF(0.460f, 0.858f, 0.100f, 0.134f),
            new RoiF(0.565f, 0.858f, 0.100f, 0.134f),
            new RoiF(0.671f, 0.858f, 0.100f, 0.134f)
        };
        public RoiF ShopTileCrop = new RoiF(0.42f, 0.05f, 0.56f, 0.72f);
        public RoiF ShopCostBorderCrop = new RoiF(0.04f, 0.88f, 0.92f, 0.08f);
        public RoiF ShopStarCueCrop = new RoiF(0.72f, 0.02f, 0.25f, 0.32f);

        public RoiF ArmoryContainer = new RoiF(0.185f, 0.785f, 0.630f, 0.210f);
        public RoiF ArmoryAnchor = new RoiF(0.420f, 0.795f, 0.160f, 0.045f);
        public float ArmorySlotW = 0.0360f;
        public float ArmorySlotH = 0.0639f;
        public float ArmorySlotPitch = 0.1256f;
        public float ArmoryCenterY = 0.8615f;

        public RoiF AugContainer = new RoiF(0.1800f, 0.2600f, 0.6400f, 0.4900f);
        public RoiF AugCollapseCheck = new RoiF(0.4480f, 0.8970f, 0.1040f, 0.0520f);
        public RoiF[] AugCards = new RoiF[] {
            new RoiF(0.1880f, 0.2685f, 0.1760f, 0.4715f),
            new RoiF(0.4120f, 0.2685f, 0.1760f, 0.4715f),
            new RoiF(0.6360f, 0.2685f, 0.1760f, 0.4715f)
        };
        public RoiF AugIconCrop = new RoiF(0.2396f, 0.0923f, 0.5208f, 0.3456f);
        public RoiF AugBorderCrop = new RoiF(0.2396f, 0.0923f, 0.5208f, 0.3456f);

        // Tủ đồ 2D bên trái (tính theo chiều cao ClientRect để luôn vuông trên 16:9 / 16:10 / 21:9)
        public float BenchCol0XByH = 0.0130f;
        public float BenchCol1XByH = 0.0648f;
        public float BenchStartYByH = 0.2444f;
        public float BenchSlotSizeByH = 0.0352f;
        public float BenchPitchYByH = 0.0500f;
        public int BenchRows = 10;
        public float BenchMinScore = 0.82f;

        // Cột Tộc Hệ bên trái (v2.2, tự dịch phải khi cột 2 tủ đồ mở)
        public float TraitCx1ColByH = 0.0759f;
        public float TraitCx2ColByH = 0.1259f;
        public float TraitStartYByH = 0.2630f;
        public float TraitPitchYByH = 0.0490f;
        public float TraitGlyphSizeByH = 0.0194f;
        public float TraitHexSizeByH = 0.0296f;
        public int TraitMaxRows = 10;
        public float TraitMinScore = 0.72f;

        public static VisionRois Load(string roisPath, string calibPath) {
            VisionRois r = new VisionRois();
            JavaScriptSerializer js = new JavaScriptSerializer();
            LoadBase(r, roisPath, js);
            LoadCalib(r, calibPath, js);
            return r;
        }

        private static void LoadBase(VisionRois r, string path, JavaScriptSerializer js) {
            if (string.IsNullOrEmpty(path) || !File.Exists(path)) return;
            try {
                var root = js.DeserializeObject(File.ReadAllText(path, Encoding.UTF8)) as Dictionary<string, object>;
                if (root == null) return;
                var shop = GetDict(root, "shop");
                if (shop != null) {
                    ReadRect(shop, "container", ref r.ShopContainer);
                    ReadRect(shop, "tileCrop", ref r.ShopTileCrop);
                    ReadRect(shop, "costBorderCrop", ref r.ShopCostBorderCrop);
                    ReadRect(shop, "starCueCrop", ref r.ShopStarCueCrop);
                    object[] slots = GetArr(shop, "slots");
                    if (slots != null && slots.Length == 5) {
                        for (int i = 0; i < 5; i++) ReadRectDict(slots[i] as Dictionary<string, object>, ref r.ShopSlots[i]);
                    }
                }
                var arm = GetDict(root, "armory");
                if (arm != null) {
                    ReadRect(arm, "container", ref r.ArmoryContainer);
                    ReadRect(arm, "anchor", ref r.ArmoryAnchor);
                    var sz = GetDict(arm, "slotSize");
                    if (sz != null) { r.ArmorySlotW = GetF(sz, "w", r.ArmorySlotW); r.ArmorySlotH = GetF(sz, "h", r.ArmorySlotH); }
                    r.ArmorySlotPitch = GetF(arm, "slotPitch", r.ArmorySlotPitch);
                    r.ArmoryCenterY = GetF(arm, "centerY", r.ArmoryCenterY);
                }
                var aug = GetDict(root, "augments");
                if (aug != null) {
                    ReadRect(aug, "container", ref r.AugContainer);
                    ReadRect(aug, "collapseCheck", ref r.AugCollapseCheck);
                    ReadRect(aug, "iconCrop", ref r.AugIconCrop);
                    ReadRect(aug, "borderCrop", ref r.AugBorderCrop);
                    object[] cards = GetArr(aug, "cards");
                    if (cards != null && cards.Length == 3) {
                        for (int i = 0; i < 3; i++) ReadRectDict(cards[i] as Dictionary<string, object>, ref r.AugCards[i]);
                    }
                }
                var bench = GetDict(root, "itemBench");
                if (bench != null) {
                    r.BenchCol0XByH = GetF(bench, "col0XByH", r.BenchCol0XByH);
                    r.BenchCol1XByH = GetF(bench, "col1XByH", r.BenchCol1XByH);
                    r.BenchStartYByH = GetF(bench, "startYByH", r.BenchStartYByH);
                    r.BenchSlotSizeByH = GetF(bench, "slotSizeByH", r.BenchSlotSizeByH);
                    r.BenchPitchYByH = GetF(bench, "pitchYByH", r.BenchPitchYByH);
                    r.BenchRows = Math.Max(1, Math.Min(12, (int)Math.Round(GetF(bench, "rows", r.BenchRows))));
                    r.BenchMinScore = GetF(bench, "minScore", r.BenchMinScore);
                }
                var tr = GetDict(root, "traitPanel");
                if (tr != null) {
                    r.TraitCx1ColByH = GetF(tr, "cx1ColByH", r.TraitCx1ColByH);
                    r.TraitCx2ColByH = GetF(tr, "cx2ColByH", r.TraitCx2ColByH);
                    r.TraitStartYByH = GetF(tr, "startYByH", r.TraitStartYByH);
                    r.TraitPitchYByH = GetF(tr, "pitchYByH", r.TraitPitchYByH);
                    r.TraitGlyphSizeByH = GetF(tr, "glyphSizeByH", r.TraitGlyphSizeByH);
                    r.TraitHexSizeByH = GetF(tr, "hexSizeByH", r.TraitHexSizeByH);
                    r.TraitMaxRows = Math.Max(1, Math.Min(12, (int)Math.Round(GetF(tr, "maxRows", r.TraitMaxRows))));
                    r.TraitMinScore = GetF(tr, "minScore", r.TraitMinScore);
                }
            } catch { }
        }

        private static void LoadCalib(VisionRois r, string path, JavaScriptSerializer js) {
            if (string.IsNullOrEmpty(path) || !File.Exists(path)) return;
            try {
                var root = js.DeserializeObject(File.ReadAllText(path, Encoding.UTF8)) as Dictionary<string, object>;
                if (root == null) return;
                RoiF box = new RoiF();
                if (ReadRect(root, "shop", ref box)) {
                    r.ShopContainer = box;
                    float gap = box.W * 0.011f;
                    float sw = (box.W - gap * 4f) / 5f;
                    for (int i = 0; i < 5; i++) r.ShopSlots[i] = new RoiF(box.X + i * (sw + gap), box.Y, sw, box.H);
                }
                if (ReadRect(root, "armory", ref box)) {
                    r.ArmoryContainer = box;
                    r.ArmoryCenterY = box.Y + box.H * 0.364f;
                    r.ArmorySlotH = box.H * 0.304f;
                    r.ArmorySlotW = r.ArmorySlotH * 0.5625f;
                    r.ArmorySlotPitch = r.ArmorySlotW * 3.49f;
                }
                if (ReadRect(root, "augments", ref box)) {
                    r.AugContainer = box;
                    float padX = box.W * 0.0125f;
                    float cw = box.W * 0.2750f;
                    float gap = box.W * 0.0750f;
                    float cy = box.Y + box.H * 0.0173f;
                    float ch = box.H * 0.9622f;
                    for (int i = 0; i < 3; i++) r.AugCards[i] = new RoiF(box.X + padX + i * (cw + gap), cy, cw, ch);
                }
            } catch { }
        }

        public Rectangle GetBenchSlotRect(int col, int row, int ch) {
            float xByH = (col == 0) ? BenchCol0XByH : BenchCol1XByH;
            int x = (int)Math.Round(xByH * ch);
            int y = (int)Math.Round((BenchStartYByH + row * BenchPitchYByH) * ch);
            int sz = Math.Max(14, (int)Math.Round(BenchSlotSizeByH * ch));
            return new Rectangle(x, y, sz, sz);
        }

        public Rectangle GetBenchContainerRect(int cw, int ch) {
            int x = Math.Max(0, (int)Math.Round((BenchCol0XByH - 0.008f) * ch));
            int y = Math.Max(0, (int)Math.Round((BenchStartYByH - 0.008f) * ch));
            int right = Math.Min(cw, (int)Math.Round((BenchCol1XByH + BenchSlotSizeByH + 0.008f) * ch));
            int bottom = Math.Min(ch, (int)Math.Round((BenchStartYByH + (BenchRows - 1) * BenchPitchYByH + BenchSlotSizeByH + 0.008f) * ch));
            return new Rectangle(x, y, Math.Max(20, right - x), Math.Max(20, bottom - y));
        }

        public Rectangle GetTraitContainerRect(int cw, int ch) {
            int x = Math.Max(0, (int)Math.Round((TraitCx1ColByH - TraitHexSizeByH) * ch));
            int y = Math.Max(0, (int)Math.Round((TraitStartYByH - TraitHexSizeByH) * ch));
            int right = Math.Min(cw, (int)Math.Round((TraitCx2ColByH + TraitHexSizeByH) * ch));
            int bottom = Math.Min(ch, (int)Math.Round((TraitStartYByH + (TraitMaxRows - 1) * TraitPitchYByH + TraitHexSizeByH) * ch));
            return new Rectangle(x, y, Math.Max(24, right - x), Math.Max(24, bottom - y));
        }

        public Rectangle GetArmorySlotRect(int idx, int total, int cw, int ch) {
            if (total < 1) total = 1;
            float sw = ArmorySlotW * cw;
            float sh = ArmorySlotH * ch;
            float pitch = ArmorySlotPitch * cw;
            float totalSpan = (total - 1) * pitch + sw;
            float startX = (ArmoryContainer.X + ArmoryContainer.W * 0.5f) * cw - totalSpan * 0.5f;
            float cy = ArmoryCenterY * ch;
            return new Rectangle((int)Math.Round(startX + idx * pitch), (int)Math.Round(cy - sh * 0.5f), Math.Max(16, (int)Math.Round(sw)), Math.Max(16, (int)Math.Round(sh)));
        }

        private static Dictionary<string, object> GetDict(Dictionary<string, object> d, string k) {
            return (d != null && d.ContainsKey(k)) ? d[k] as Dictionary<string, object> : null;
        }
        private static object[] GetArr(Dictionary<string, object> d, string k) {
            if (d == null || !d.ContainsKey(k)) return null;
            if (d[k] is object[]) return (object[])d[k];
            ArrayList al = d[k] as ArrayList;
            return al != null ? al.ToArray() : null;
        }
        private static bool ReadRect(Dictionary<string, object> p, string k, ref RoiF target) {
            return ReadRectDict(GetDict(p, k), ref target);
        }
        private static bool ReadRectDict(Dictionary<string, object> d, ref RoiF target) {
            if (d == null) return false;
            float w = GetF(d, "w", 0f), h = GetF(d, "h", 0f);
            if (w <= 0.01f || h <= 0.01f) return false;
            target = new RoiF(GetF(d, "x", 0f), GetF(d, "y", 0f), w, h);
            return true;
        }
        private static float GetF(Dictionary<string, object> d, string k, float fb) {
            if (d == null || !d.ContainsKey(k) || d[k] == null) return fb;
            try { return Convert.ToSingle(d[k], System.Globalization.CultureInfo.InvariantCulture); } catch { return fb; }
        }
    }

    internal static class Program {
        private const string MutexName = "Local\\TFT_RACE_VISION_ENGINE_MUTEX";
        private const string StopEventName = "Local\\TFT_RACE_VISION_ENGINE_STOP";
        private const string CvPostUrl = "http://127.0.0.1:3847/api/live/cv-event";
        private const int SHOP_THUMB_W = 16;
        private const int SHOP_THUMB_H = 10;
        private const int ICON_THUMB_W = 12;
        private const int ICON_THUMB_H = 12;
        private static readonly byte[] MAGIC = new byte[] { (byte)'T', (byte)'F', (byte)'T', (byte)'I' };

        [StructLayout(LayoutKind.Sequential)]
        private struct NRect { public int Left, Top, Right, Bottom; }
        [StructLayout(LayoutKind.Sequential)]
        private struct NPoint { public int X, Y; }

        [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr hWnd, out NRect lpRect);
        [DllImport("user32.dll")] private static extern bool ClientToScreen(IntPtr hWnd, ref NPoint lpPoint);
        [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
        [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr hWnd);
        [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hWnd);
        [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hWnd);

        private static readonly string[] MatchProcessNames = new[] { "TFTClient-Win64-Shipping", "League of Legends", "TFTGame", "TFTClient" };
        private static string _lastBoundSig = "";
        private static string _libDir = "";
        private static string _dataDir = "";
        private static string _logFile = "";

        [STAThread]
        private static int Main(string[] args) {
            string exePath = System.Reflection.Assembly.GetExecutingAssembly().Location;
            _libDir = Path.GetDirectoryName(exePath);
            _dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "TFT-FLEX", "data");
            try { Directory.CreateDirectory(_dataDir); } catch { }
            _logFile = Path.Combine(_dataDir, "vision_engine.log");

            if (args != null && args.Length > 0) {
                if (args[0].Equals("--stop", StringComparison.OrdinalIgnoreCase)) {
                    try { EventWaitHandle.OpenExisting(StopEventName).Set(); } catch { }
                    return 0;
                }
                if (args[0].Equals("--build-index", StringComparison.OrdinalIgnoreCase) && args.Length >= 3) {
                    return BuildIndexCli(args[1], args[2]);
                }
                if (args[0].Equals("--test-image", StringComparison.OrdinalIgnoreCase) && args.Length >= 2) {
                    string debugOut = null;
                    for (int i = 2; i < args.Length - 1; i++) {
                        if (args[i].Equals("--debug-out", StringComparison.OrdinalIgnoreCase)) debugOut = args[i + 1];
                    }
                    return TestImageCli(args[1], debugOut);
                }
            }

            EventWaitHandle stopEvent = null;
            Mutex mutex = null;
            bool ownsMutex = false;
            try {
                bool createdEv;
                stopEvent = new EventWaitHandle(false, EventResetMode.ManualReset, StopEventName, out createdEv);
                mutex = new Mutex(false, MutexName);
                try { ownsMutex = mutex.WaitOne(0); } catch (AbandonedMutexException) { ownsMutex = true; }
                if (!ownsMutex) return 0;
                stopEvent.Reset();
            } catch { }

            try {
                RunLiveLoop(stopEvent);
            } catch (Exception ex) {
                Log("FATAL=" + ex.Message);
                return 1;
            } finally {
                if (mutex != null && ownsMutex) {
                    try { mutex.ReleaseMutex(); } catch { }
                }
            }
            return 0;
        }

        // =========================================================================
        // CLI: --build-index <manifest.json> <icon_index.bin>
        // =========================================================================
        private static int BuildIndexCli(string manifestPath, string outBinPath) {
            if (!File.Exists(manifestPath)) {
                Console.Error.WriteLine("Missing manifest: " + manifestPath);
                return 1;
            }
            JavaScriptSerializer js = new JavaScriptSerializer { MaxJsonLength = 16 * 1024 * 1024 };
            object[] rawList = js.DeserializeObject(File.ReadAllText(manifestPath, Encoding.UTF8)) as object[];
            if (rawList == null) {
                ArrayList al = js.DeserializeObject(File.ReadAllText(manifestPath, Encoding.UTF8)) as ArrayList;
                if (al != null) rawList = al.ToArray();
            }
            if (rawList == null) return 1;

            List<IndexEntry> entries = new List<IndexEntry>();
            for (int i = 0; i < rawList.Length; i++) {
                var d = rawList[i] as Dictionary<string, object>;
                if (d == null) continue;
                byte group = Convert.ToByte(d["group"]);
                byte meta = Convert.ToByte(d["meta"]);
                string apiName = Convert.ToString(d["apiName"]);
                string imgPath = Convert.ToString(d["path"]);
                if (string.IsNullOrEmpty(apiName) || string.IsNullOrEmpty(imgPath) || !File.Exists(imgPath)) continue;

                try {
                    using (Bitmap bmp = new Bitmap(imgPath)) {
                        if (group == 4) {
                            byte[] mask = ExtractTraitRefMaskBytes(bmp);
                            entries.Add(new IndexEntry {
                                Group = 4, Meta = meta, ApiName = apiName,
                                DHash = 0, HsvHist = new byte[0], RgbThumb = mask, ThumbW = 16, ThumbH = 16
                            });
                        } else {
                            int tw = (group == 1) ? SHOP_THUMB_W : ICON_THUMB_W;
                            int th = (group == 1) ? SHOP_THUMB_H : ICON_THUMB_H;
                            Rectangle srcRect = new Rectangle(0, 0, bmp.Width, bmp.Height);
                            if (group == 1) {
                                // Crop right half of shop card art (avoid left trait icons/text overlay & bottom name/cost bar)
                                srcRect = new Rectangle(
                                    (int)Math.Round(bmp.Width * 0.42),
                                    (int)Math.Round(bmp.Height * 0.05),
                                    Math.Max(8, (int)Math.Round(bmp.Width * 0.56)),
                                    Math.Max(8, (int)Math.Round(bmp.Height * 0.72))
                                );
                            }
                            IndexEntry ent = ExtractFeatures(bmp, srcRect, group, meta, apiName, tw, th);
                            entries.Add(ent);
                        }
                    }
                } catch { }
            }

            string tmp = outBinPath + ".tmp";
            using (FileStream fs = File.Create(tmp))
            using (BinaryWriter bw = new BinaryWriter(fs, Encoding.UTF8)) {
                bw.Write(MAGIC);
                bw.Write((uint)2); // version 2 (supports group=4 trait glyphs)
                bw.Write((uint)entries.Count);
                for (int i = 0; i < entries.Count; i++) {
                    IndexEntry e = entries[i];
                    byte[] nameBytes = Encoding.UTF8.GetBytes(e.ApiName);
                    bw.Write(e.Group);
                    bw.Write(e.Meta);
                    bw.Write((ushort)nameBytes.Length);
                    bw.Write(nameBytes);
                    bw.Write(e.DHash);
                    if (e.Group != 4) bw.Write(e.HsvHist);
                    bw.Write(e.RgbThumb);
                }
            }
            if (File.Exists(outBinPath)) File.Delete(outBinPath);
            File.Move(tmp, outBinPath);
            Log("INDEX_BUILT count=" + entries.Count + " path=" + outBinPath);
            return 0;
        }

        private static List<IndexEntry> LoadIndex(string binPath) {
            List<IndexEntry> list = new List<IndexEntry>();
            if (string.IsNullOrEmpty(binPath) || !File.Exists(binPath)) return list;
            using (FileStream fs = File.OpenRead(binPath))
            using (BinaryReader br = new BinaryReader(fs, Encoding.UTF8)) {
                byte[] magic = br.ReadBytes(4);
                if (magic.Length != 4 || magic[0] != MAGIC[0] || magic[1] != MAGIC[1] || magic[2] != MAGIC[2] || magic[3] != MAGIC[3]) {
                    return list;
                }
                uint ver = br.ReadUInt32();
                if (ver != 1 && ver != 2) return list;
                uint count = br.ReadUInt32();
                for (uint i = 0; i < count; i++) {
                    byte group = br.ReadByte();
                    byte meta = br.ReadByte();
                    ushort nlen = br.ReadUInt16();
                    string api = Encoding.UTF8.GetString(br.ReadBytes(nlen));
                    ulong dhash = br.ReadUInt64();
                    if (group == 4) {
                        byte[] mask = br.ReadBytes(256);
                        float[] raw = new float[256];
                        for (int k = 0; k < 256; k++) raw[k] = mask[k] / 255f;
                        list.Add(new IndexEntry {
                            Group = 4, Meta = meta, ApiName = api,
                            DHash = 0, HsvHist = new byte[0], RgbThumb = mask,
                            NormVec = ZeroMeanUnitNorm(raw), ThumbW = 16, ThumbH = 16
                        });
                    } else {
                        byte[] hist = br.ReadBytes(48);
                        int tw = (group == 1) ? SHOP_THUMB_W : ICON_THUMB_W;
                        int th = (group == 1) ? SHOP_THUMB_H : ICON_THUMB_H;
                        byte[] thumb = br.ReadBytes(tw * th * 3);
                        list.Add(new IndexEntry {
                            Group = group, Meta = meta, ApiName = api,
                            DHash = dhash, HsvHist = hist, RgbThumb = thumb, ThumbW = tw, ThumbH = th
                        });
                    }
                }
            }
            return list;
        }

        // =========================================================================
        // CLI: --test-image <path> [--debug-out <out.png>]
        // =========================================================================
        private static int TestImageCli(string imgPath, string debugOutPath) {
            if (!File.Exists(imgPath)) {
                Console.Error.WriteLine("Image not found: " + imgPath);
                return 1;
            }
            string indexPath = Path.Combine(_dataDir, "icon_index.bin");
            string roisPath = Path.Combine(_libDir, "vision_rois.json");
            string calibPath = Path.Combine(_dataDir, "vision_calibration.json");
            List<IndexEntry> index = LoadIndex(indexPath);
            VisionRois rois = VisionRois.Load(roisPath, calibPath);

            Stopwatch sw = Stopwatch.StartNew();
            using (Bitmap frame = new Bitmap(imgPath)) {
                // Trong Mùa 19, kiểm tra 3 Lõi trước -> tránh nhận nhầm nền bàn cờ tối thành Shop
                var augs = DetectAugments(frame, rois, index);
                bool augVis = Convert.ToBoolean(augs["visible"]);
                var armory = augVis
                    ? new Dictionary<string, object> { { "visible", false }, { "items", new List<Dictionary<string, object>>() } }
                    : DetectArmory(frame, rois, index);
                bool armVis = Convert.ToBoolean(armory["visible"]);
                // Kho Vũ Khí Mùa 19 đè lên vùng Shop; nút xanh thu gọn 3 Lõi nằm đè lên ô Shop giữa -> chặn nhận nhầm Shop
                bool collapseBtnVis = IsAugmentCollapseButtonVisible(frame, rois);
                var shop = (augVis || armVis || collapseBtnVis)
                    ? new Dictionary<string, object> { { "visible", false }, { "slots", new List<Dictionary<string, object>>() } }
                    : DetectShop(frame, rois, index);
                // Tủ đồ 2D bên trái (bị làm tối khi mở/thu gọn 3 Lõi nên chặn cả collapseBtnVis)
                var bench = (augVis || collapseBtnVis)
                    ? new Dictionary<string, object> { { "visible", false }, { "occupiedCol0", 0 }, { "slots", new List<Dictionary<string, object>>() }, { "items", new List<string>() } }
                    : DetectItemBench(frame, rois, index);
                int occ0 = bench.ContainsKey("occupiedCol0") ? Convert.ToInt32(bench["occupiedCol0"]) : 0;
                var traits = (augVis || collapseBtnVis)
                    ? new Dictionary<string, object> { { "visible", false }, { "traits", new List<Dictionary<string, object>>() } }
                    : DetectTraits(frame, rois, index, occ0 >= rois.BenchRows);
                var equipped = (augVis || collapseBtnVis)
                    ? new Dictionary<string, object> { { "visible", false }, { "bars", 0 }, { "items", new List<string>() }, { "slots", new List<Dictionary<string, object>>() } }
                    : DetectEquippedItems(frame, index);
                sw.Stop();

                JavaScriptSerializer js = new JavaScriptSerializer();
                var result = new Dictionary<string, object> {
                    { "ok", true },
                    { "imageSize", frame.Width + "x" + frame.Height },
                    { "indexCount", index.Count },
                    { "elapsedMs", sw.ElapsedMilliseconds },
                    { "shop", shop },
                    { "armory", armory },
                    { "augments", augs },
                    { "itemBench", bench },
                    { "activeTraits", traits },
                    { "equipped", equipped }
                };
                string json = js.Serialize(result);
                Console.WriteLine(json);
                Log("TEST_IMAGE " + json);

                if (!string.IsNullOrEmpty(debugOutPath)) {
                    SaveDebugOverlayImage(frame, rois, shop, armory, augs, bench, traits, equipped, debugOutPath);
                }
            }
            return 0;
        }

        private static void SaveDebugOverlayImage(
            Bitmap src, VisionRois rois,
            Dictionary<string, object> shop,
            Dictionary<string, object> armory,
            Dictionary<string, object> augs,
            Dictionary<string, object> bench,
            Dictionary<string, object> traits,
            Dictionary<string, object> equipped,
            string outPath) {
            using (Bitmap outBmp = new Bitmap(src.Width, src.Height, PixelFormat.Format32bppArgb))
            using (Graphics g = Graphics.FromImage(outBmp))
            using (Font f = new Font("Segoe UI", 11f, FontStyle.Bold)) {
                g.DrawImage(src, 0, 0, src.Width, src.Height);
                int cw = src.Width, ch = src.Height;

                // Draw Shop slots only when Shop is visible
                var shopSlots = shop["slots"] as List<Dictionary<string, object>>;
                if (Convert.ToBoolean(shop["visible"]) && shopSlots != null) {
                    using (Pen p = new Pen(Color.Cyan, 2.5f)) {
                        for (int i = 0; i < rois.ShopSlots.Length; i++) {
                            Rectangle r = rois.ShopSlots[i].ToRect(cw, ch);
                            g.DrawRectangle(p, r);
                        }
                        foreach (var s in shopSlots) {
                            int idx = Convert.ToInt32(s["idx"]);
                            Rectangle r = rois.ShopSlots[idx].ToRect(cw, ch);
                            string lbl = s["champApi"] + " (" + s["cost"] + "v " + s["score"] + ")" + (Convert.ToBoolean(s["starCue"]) ? " ★" : "");
                            g.FillRectangle(new SolidBrush(Color.FromArgb(210, 5, 12, 22)), r.X, r.Y - 22, 185, 20);
                            g.DrawString(lbl, f, Brushes.Cyan, r.X + 3, r.Y - 21);
                        }
                    }
                }

                // Draw Armory slots
                var armItems = armory["items"] as List<Dictionary<string, object>>;
                if (armItems != null && armItems.Count > 0) {
                    using (Pen p = new Pen(Color.Gold, 2.5f)) {
                        foreach (var a in armItems) {
                            int idx = Convert.ToInt32(a["idx"]);
                            Rectangle r = rois.GetArmorySlotRect(idx, armItems.Count, cw, ch);
                            g.DrawRectangle(p, r);
                            string lbl = a["itemApi"] + " (" + a["score"] + ")";
                            g.FillRectangle(new SolidBrush(Color.FromArgb(210, 5, 12, 22)), r.X, r.Y - 20, 140, 18);
                            g.DrawString(lbl, f, Brushes.Gold, r.X + 2, r.Y - 20);
                        }
                    }
                }

                // Draw Augment cards
                var augCards = augs["cards"] as List<Dictionary<string, object>>;
                if (augCards != null && augCards.Count > 0) {
                    using (Pen p = new Pen(Color.Magenta, 2.5f))
                    using (Pen iconPen = new Pen(Color.Lime, 2f)) {
                        foreach (var c in augCards) {
                            int idx = Convert.ToInt32(c["idx"]);
                            Rectangle r = rois.AugCards[idx].ToRect(cw, ch);
                            Rectangle ir = rois.AugIconCrop.ToSubRect(r);
                            g.DrawRectangle(p, r);
                            g.DrawRectangle(iconPen, ir);
                            string lbl = c["augApi"] + " [" + c["rarity"] + " " + c["score"] + "]";
                            g.FillRectangle(new SolidBrush(Color.FromArgb(225, 5, 12, 22)), r.X, r.Bottom + 6, r.Width, 24);
                            g.DrawString(lbl, f, Brushes.Violet, r.X + 4, r.Bottom + 7);
                        }
                    }
                }

                // Draw item bench slots
                var benchSlots = bench != null && bench.ContainsKey("slots") ? bench["slots"] as List<Dictionary<string, object>> : null;
                if (benchSlots != null && benchSlots.Count > 0) {
                    using (Pen bp = new Pen(Color.LimeGreen, 2f))
                    using (Font bf = new Font("Segoe UI", 8.5f, FontStyle.Bold)) {
                        foreach (var bs in benchSlots) {
                            int col = Convert.ToInt32(bs["col"]);
                            int row = Convert.ToInt32(bs["row"]);
                            Rectangle r = rois.GetBenchSlotRect(col, row, ch);
                            g.DrawRectangle(bp, r);
                            string lbl = Convert.ToString(bs["itemApi"]).Replace("DA_Component_", "").Replace("DA_", "") + " " + bs["score"];
                            int lx = r.Right + 4 + (col == 0 && benchSlots.Exists(z => Convert.ToInt32(z["col"]) == 1) ? 58 : 0);
                            g.FillRectangle(new SolidBrush(Color.FromArgb(220, 5, 12, 22)), lx, r.Y + 8, 175, 17);
                            g.DrawString(lbl, bf, Brushes.LimeGreen, lx + 3, r.Y + 9);
                        }
                    }
                }

                // Draw detected trait hexagons
                var traitList = traits != null && traits.ContainsKey("traits") ? traits["traits"] as List<Dictionary<string, object>> : null;
                if (traitList != null && traitList.Count > 0) {
                    int occCol0 = bench != null && bench.ContainsKey("occupiedCol0") ? Convert.ToInt32(bench["occupiedCol0"]) : 0;
                    int cx = (int)Math.Round(((occCol0 >= rois.BenchRows) ? rois.TraitCx2ColByH : rois.TraitCx1ColByH) * ch);
                    int gsz = Math.Max(16, (int)Math.Round(rois.TraitGlyphSizeByH * ch));
                    using (Pen tp = new Pen(Color.DeepSkyBlue, 2f))
                    using (Font tf = new Font("Segoe UI", 8.5f, FontStyle.Bold)) {
                        foreach (var tr in traitList) {
                            int row = Convert.ToInt32(tr["row"]);
                            int cy = (int)Math.Round((rois.TraitStartYByH + row * rois.TraitPitchYByH) * ch);
                            Rectangle r = new Rectangle(cx - gsz / 2, cy - gsz / 2, gsz, gsz);
                            g.DrawRectangle(tp, r);
                            string lbl = Convert.ToString(tr["traitApi"]).Replace("DA_", "").Replace("19", "") + " [" + tr["tier"] + " " + tr["score"] + "]";
                            g.FillRectangle(new SolidBrush(Color.FromArgb(220, 5, 12, 22)), r.Right + 28, r.Y, 170, 17);
                            g.DrawString(lbl, tf, Brushes.DeepSkyBlue, r.Right + 31, r.Y + 1);
                        }
                    }
                }

                // Draw equipped items detected under green player HP bars (v2.3)
                var eqSlots = equipped != null && equipped.ContainsKey("slots") ? equipped["slots"] as List<Dictionary<string, object>> : null;
                if (eqSlots != null && eqSlots.Count > 0) {
                    using (Pen ep = new Pen(Color.Orange, 2f))
                    using (Font ef = new Font("Segoe UI", 8.5f, FontStyle.Bold))
                    using (SolidBrush ebg = new SolidBrush(Color.FromArgb(220, 5, 12, 22))) {
                        foreach (var es in eqSlots) {
                            Rectangle r = new Rectangle(Convert.ToInt32(es["x"]), Convert.ToInt32(es["y"]), Convert.ToInt32(es["sz"]), Convert.ToInt32(es["sz"]));
                            g.DrawRectangle(ep, r);
                            string lbl = Convert.ToString(es["itemApi"]).Replace("DA_Artifact_", "").Replace("DA_Component_", "").Replace("DA_", "") + " " + es["score"];
                            g.FillRectangle(ebg, r.X, r.Bottom + 2, 130, 15);
                            g.DrawString(lbl, ef, Brushes.Orange, r.X + 2, r.Bottom + 2);
                        }
                    }
                }

                outBmp.Save(outPath, ImageFormat.Png);
            }
        }

        // =========================================================================
        // Live Passive Loop (0% CPU when game absent or Alt-Tabbed)
        // =========================================================================
        private static void RunLiveLoop(EventWaitHandle stopEvent) {
            string indexPath = Path.Combine(_dataDir, "icon_index.bin");
            string roisPath = Path.Combine(_libDir, "vision_rois.json");
            string calibPath = Path.Combine(_dataDir, "vision_calibration.json");
            List<IndexEntry> index = LoadIndex(indexPath);
            VisionRois rois = VisionRois.Load(roisPath, calibPath);
            DateTime lastIndexWrite = File.Exists(indexPath) ? File.GetLastWriteTimeUtc(indexPath) : DateTime.MinValue;
            DateTime lastCalibWrite = File.Exists(calibPath) ? File.GetLastWriteTimeUtc(calibPath) : DateTime.MinValue;
            Log("LIVE_START indexCount=" + index.Count);

            JavaScriptSerializer js = new JavaScriptSerializer();
            string lastShopSig = "";
            string lastArmorySig = "";
            string lastAugSig = "";
            string lastBenchSig = "";
            string lastTraitsSig = "";
            string lastEquipSig = "";
            string pendingAugSig = "";
            int pendingAugCount = 0;
            string pendingBenchSig = "";
            int pendingBenchCount = 0;
            string pendingTraitsSig = "";
            int pendingTraitsCount = 0;
            string pendingEquipSig = "";
            int pendingEquipCount = 0;
            int lastOccCol0 = 0;
            int tickCount = 0;

            while (true) {
                if (stopEvent != null && stopEvent.WaitOne(280)) break;

                // Reload index/calibration if updated on disk
                if (++tickCount % 15 == 0) {
                    if (File.Exists(indexPath)) {
                        DateTime w = File.GetLastWriteTimeUtc(indexPath);
                        if (w != lastIndexWrite) { lastIndexWrite = w; index = LoadIndex(indexPath); Log("INDEX_RELOADED count=" + index.Count); }
                    }
                    if (File.Exists(calibPath)) {
                        DateTime cw = File.GetLastWriteTimeUtc(calibPath);
                        if (cw != lastCalibWrite) { lastCalibWrite = cw; rois = VisionRois.Load(roisPath, calibPath); Log("CALIB_RELOADED"); }
                    }
                }

                Rectangle bounds;
                if (!TryGetActiveGameClientBounds(out bounds) || index.Count == 0) {
                    // Sleep cleanly at ~0% CPU when not in active TFT window
                    Thread.Sleep(450);
                    continue;
                }

                try {
                    // 1. Augments gatekeeper FIRST (when 3 Augments open, darkened arena floor must NOT trigger Shop)
                    bool augVisibleNow = lastAugSig.Length > 0;
                    if (tickCount % 2 == 0 || augVisibleNow || !string.IsNullOrEmpty(pendingAugSig)) {
                        using (Bitmap augBmp = CaptureRegion(bounds.X + (int)(rois.AugContainer.X * bounds.Width),
                                                             bounds.Y + (int)(rois.AugContainer.Y * bounds.Height),
                                                             (int)(rois.AugContainer.W * bounds.Width),
                                                             (int)(rois.AugContainer.H * bounds.Height))) {
                            var aug = DetectAugmentsFromContainer(augBmp, rois, index);
                            bool augVis = Convert.ToBoolean(aug["visible"]);
                            string augSig = augVis ? BuildAugIdentitySig(aug) : "";
                            augVisibleNow = augVis;
                            if (!augVis && lastAugSig.Length > 0) {
                                // Hide badges IMMEDIATELY when Augment picker collapses to view board
                                lastAugSig = "";
                                pendingAugSig = "";
                                pendingAugCount = 0;
                                aug["type"] = "augments";
                                PostJson(CvPostUrl, js.Serialize(aug));
                            } else if (augVis && augSig != lastAugSig) {
                                // Temporal smoothing on IDENTITY only (never compare floating score -> avoids shimmer deadlock!)
                                if (augSig == pendingAugSig) {
                                    pendingAugCount++;
                                    if (pendingAugCount >= 2) {
                                        lastAugSig = augSig;
                                        pendingAugCount = 0;
                                        aug["type"] = "augments";
                                        PostJson(CvPostUrl, js.Serialize(aug));
                                    }
                                } else {
                                    pendingAugSig = augSig;
                                    pendingAugCount = 1;
                                }
                            } else if (augVis && augSig == lastAugSig) {
                                pendingAugSig = "";
                                pendingAugCount = 0;
                            }
                        }
                    }

                    // 2. Armory gatekeeper EVERY tick (fast ~0.5ms flat-dark check -> zero 1-frame false Shop box when Armory opens!)
                    bool armVisibleNow = false;
                    if (augVisibleNow) {
                        if (lastArmorySig.Length > 0) {
                            lastArmorySig = "";
                            var emptyArm = new Dictionary<string, object> { { "type", "armory" }, { "visible", false }, { "items", new List<Dictionary<string, object>>() } };
                            PostJson(CvPostUrl, js.Serialize(emptyArm));
                        }
                    } else {
                        using (Bitmap armBmp = CaptureRegion(bounds.X + (int)(rois.ArmoryContainer.X * bounds.Width),
                                                             bounds.Y + (int)(rois.ArmoryContainer.Y * bounds.Height),
                                                             (int)(rois.ArmoryContainer.W * bounds.Width),
                                                             (int)(rois.ArmoryContainer.H * bounds.Height))) {
                            var arm = DetectArmoryFromContainer(armBmp, rois, index);
                            armVisibleNow = Convert.ToBoolean(arm["visible"]);
                            string armSig = armVisibleNow ? BuildArmoryIdentitySig(arm) : "";
                            if (armSig != lastArmorySig) {
                                lastArmorySig = armSig;
                                arm["type"] = "armory";
                                PostJson(CvPostUrl, js.Serialize(arm));
                            }
                        }
                    }

                    // 3. Capture Shop region (suppress while Augments, Armory, OR blue Augment collapse button is visible)
                    bool collapseBtnNow = false;
                    if (!augVisibleNow && !armVisibleNow) {
                        Rectangle cr = rois.AugCollapseCheck.ToRect(bounds.Width, bounds.Height);
                        using (Bitmap cBmp = CaptureRegion(bounds.X + cr.X, bounds.Y + cr.Y, cr.Width, cr.Height)) {
                            collapseBtnNow = MeasureAugCollapseBlueRatio(cBmp, new Rectangle(0, 0, cBmp.Width, cBmp.Height)) >= 0.22f;
                        }
                    }
                    if (augVisibleNow || armVisibleNow || collapseBtnNow) {
                        if (lastShopSig.Length > 0) {
                            lastShopSig = "";
                            var emptyShop = new Dictionary<string, object> { { "type", "shop" }, { "visible", false }, { "slots", new List<Dictionary<string, object>>() } };
                            PostJson(CvPostUrl, js.Serialize(emptyShop));
                        }
                    } else {
                        using (Bitmap shopBmp = CaptureRegion(bounds.X + (int)(rois.ShopContainer.X * bounds.Width),
                                                              bounds.Y + (int)(rois.ShopContainer.Y * bounds.Height),
                                                              (int)(rois.ShopContainer.W * bounds.Width),
                                                              (int)(rois.ShopContainer.H * bounds.Height))) {
                            var shop = DetectShopFromContainer(shopBmp, rois, index);
                            bool shopVis = Convert.ToBoolean(shop["visible"]);
                            string shopSig = shopVis ? BuildShopIdentitySig(shop) : "";
                            if (shopSig != lastShopSig) {
                                lastShopSig = shopSig;
                                shop["type"] = "shop";
                                PostJson(CvPostUrl, js.Serialize(shop));
                            }
                        }
                    }
                    // 4. Left 2D Item Bench & Trait Panel: scan ~1 Hz when Augments picker is closed/not collapsed; 3-frame identity smoothing
                    if (!augVisibleNow && !collapseBtnNow && (tickCount % 4 == 0 || !string.IsNullOrEmpty(pendingBenchSig) || !string.IsNullOrEmpty(pendingTraitsSig))) {
                        Rectangle bc = rois.GetBenchContainerRect(bounds.Width, bounds.Height);
                        using (Bitmap benchBmp = CaptureRegion(bounds.X + bc.X, bounds.Y + bc.Y, bc.Width, bc.Height)) {
                            var bench = DetectItemBenchFromContainer(benchBmp, bc.X, bc.Y, bounds.Height, rois, index);
                            lastOccCol0 = bench.ContainsKey("occupiedCol0") ? Convert.ToInt32(bench["occupiedCol0"]) : 0;
                            bool benchVis = Convert.ToBoolean(bench["visible"]);
                            string benchSig = benchVis ? BuildBenchIdentitySig(bench) : "";
                            if (benchSig != lastBenchSig) {
                                if (benchSig == pendingBenchSig) {
                                    pendingBenchCount++;
                                    // Yêu cầu ổn định 3 khung (~3s) để tránh lướt soi nhà địch làm sai Tủ đồ của mình
                                    if (pendingBenchCount >= 3) {
                                        lastBenchSig = benchSig;
                                        pendingBenchCount = 0;
                                        bench["type"] = "bench";
                                        PostJson(CvPostUrl, js.Serialize(bench));
                                    }
                                } else {
                                    pendingBenchSig = benchSig;
                                    pendingBenchCount = 1;
                                }
                            } else {
                                pendingBenchSig = "";
                                pendingBenchCount = 0;
                            }
                        }

                        Rectangle tc = rois.GetTraitContainerRect(bounds.Width, bounds.Height);
                        using (Bitmap traitBmp = CaptureRegion(bounds.X + tc.X, bounds.Y + tc.Y, tc.Width, tc.Height)) {
                            var tr = DetectTraitsFromContainer(traitBmp, tc.X, tc.Y, bounds.Height, rois, index, lastOccCol0 >= rois.BenchRows);
                            bool trVis = Convert.ToBoolean(tr["visible"]);
                            string trSig = trVis ? BuildTraitsIdentitySig(tr) : "";
                            if (trSig != lastTraitsSig) {
                                if (trSig == pendingTraitsSig) {
                                    pendingTraitsCount++;
                                    if (pendingTraitsCount >= 2) {
                                        lastTraitsSig = trSig;
                                        pendingTraitsCount = 0;
                                        tr["type"] = "traits";
                                        PostJson(CvPostUrl, js.Serialize(tr));
                                    }
                                } else {
                                    pendingTraitsSig = trSig;
                                    pendingTraitsCount = 1;
                                }
                            } else {
                                pendingTraitsSig = "";
                                pendingTraitsCount = 0;
                            }
                        }
                    }
                    // 5. Equipped items on player units (under green HP bars, v2.3): scan ~0.5 Hz when Augments closed
                    if (!augVisibleNow && (tickCount % 6 == 0 || !string.IsNullOrEmpty(pendingEquipSig))) {
                        Rectangle er = new Rectangle(
                            bounds.X + (int)(bounds.Width * 0.14f),
                            bounds.Y + (int)(bounds.Height * 0.18f),
                            Math.Max(64, (int)(bounds.Width * 0.70f)),
                            Math.Max(64, (int)(bounds.Height * 0.62f))
                        );
                        using (Bitmap boardBmp = CaptureRegion(er.X, er.Y, er.Width, er.Height)) {
                            var eq = DetectEquippedItemsInRegion(boardBmp, bounds.Height, index, er.X - bounds.X, er.Y - bounds.Y);
                            bool eqVis = Convert.ToBoolean(eq["visible"]);
                            string eqSig = eqVis ? BuildEquippedIdentitySig(eq) : "";
                            if (eqVis && eqSig != lastEquipSig) {
                                if (eqSig == pendingEquipSig) {
                                    pendingEquipCount++;
                                    if (pendingEquipCount >= 2) {
                                        lastEquipSig = eqSig;
                                        pendingEquipCount = 0;
                                        eq["type"] = "equipped";
                                        PostJson(CvPostUrl, js.Serialize(eq));
                                    }
                                } else {
                                    pendingEquipSig = eqSig;
                                    pendingEquipCount = 1;
                                }
                            } else if (!eqVis) {
                                pendingEquipSig = "";
                                pendingEquipCount = 0;
                            }
                        }
                    }
                } catch { }
            }
        }

        private static string BuildShopIdentitySig(Dictionary<string, object> shop) {
            var slots = shop["slots"] as List<Dictionary<string, object>>;
            if (slots == null || slots.Count == 0) return "";
            StringBuilder sb = new StringBuilder();
            foreach (var s in slots) sb.Append(s["idx"]).Append(':').Append(s["champApi"]).Append(':').Append(s["starCue"]).Append('|');
            return sb.ToString();
        }
        private static string BuildArmoryIdentitySig(Dictionary<string, object> arm) {
            var items = arm["items"] as List<Dictionary<string, object>>;
            if (items == null || items.Count == 0) return "";
            StringBuilder sb = new StringBuilder();
            foreach (var it in items) sb.Append(it["idx"]).Append(':').Append(it["itemApi"]).Append('|');
            return sb.ToString();
        }
        private static string BuildAugIdentitySig(Dictionary<string, object> aug) {
            var cards = aug["cards"] as List<Dictionary<string, object>>;
            if (cards == null || cards.Count == 0) return "";
            StringBuilder sb = new StringBuilder();
            foreach (var c in cards) sb.Append(c["idx"]).Append(':').Append(c["augApi"]).Append(':').Append(c["rarity"]).Append('|');
            return sb.ToString();
        }
        private static string BuildBenchIdentitySig(Dictionary<string, object> bench) {
            var slots = bench["slots"] as List<Dictionary<string, object>>;
            if (slots == null || slots.Count == 0) return "";
            StringBuilder sb = new StringBuilder();
            foreach (var s in slots) sb.Append(s["col"]).Append(',').Append(s["row"]).Append(':').Append(s["itemApi"]).Append('|');
            return sb.ToString();
        }
        private static string BuildEquippedIdentitySig(Dictionary<string, object> eq) {
            var units = eq.ContainsKey("units") ? eq["units"] as List<Dictionary<string, object>> : null;
            if (units != null && units.Count > 0) {
                var uSigs = new List<string>();
                foreach (var u in units) {
                    var list = u.ContainsKey("items") ? u["items"] as List<string> : null;
                    if (list == null || list.Count == 0) continue;
                    var cp = new List<string>(list);
                    cp.Sort(StringComparer.Ordinal);
                    uSigs.Add(string.Join("+", cp.ToArray()));
                }
                uSigs.Sort(StringComparer.Ordinal);
                return string.Join("|", uSigs.ToArray());
            }
            var items = eq["items"] as List<string>;
            if (items == null || items.Count == 0) return "";
            var sorted = new List<string>(items);
            sorted.Sort(StringComparer.Ordinal);
            return string.Join("|", sorted.ToArray());
        }

        // =========================================================================
        // Equipped 2D Item Icons Under Green Player HP Bars (v2.3 — 7/7 verified)
        // =========================================================================
        private struct HpBarBox { public int X1, X2, Y1, Y2; }

        private static Dictionary<string, object> DetectEquippedItems(Bitmap fullFrame, List<IndexEntry> index) {
            Rectangle er = new Rectangle(
                (int)(fullFrame.Width * 0.14f),
                (int)(fullFrame.Height * 0.18f),
                Math.Max(64, (int)(fullFrame.Width * 0.70f)),
                Math.Max(64, (int)(fullFrame.Height * 0.62f))
            );
            using (Bitmap sub = CropBitmap(fullFrame, er)) {
                return DetectEquippedItemsInRegion(sub, fullFrame.Height, index, er.X, er.Y);
            }
        }

        private static unsafe Dictionary<string, object> DetectEquippedItemsInRegion(Bitmap bmp, int clientH, List<IndexEntry> index, int offX, int offY) {
            float scale = clientH / 1080f;
            int minBarW = Math.Max(28, (int)Math.Round(42f * scale));
            int maxBarW = Math.Max(50, (int)Math.Round(110f * scale));
            int maxGap = Math.Max(2, (int)Math.Round(4f * scale));

            var rawBars = new List<HpBarBox>();
            BitmapData bd = bmp.LockBits(new Rectangle(0, 0, bmp.Width, bmp.Height), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try {
                byte* basePtr = (byte*)bd.Scan0;
                int stride = bd.Stride;
                int w = bmp.Width, h = bmp.Height;
                for (int y = 0; y < h; y += 2) {
                    byte* row = basePtr + y * stride;
                    int inRun = -1, lastG = -1, gCnt = 0;
                    for (int x = 0; x <= w; x++) {
                        bool isG = false;
                        if (x < w) {
                            int b = row[x * 3];
                            int gr = row[x * 3 + 1];
                            int r = row[x * 3 + 2];
                            isG = (gr >= 115 && r <= 85 && b <= 85 && (gr - r) >= 55);
                        }
                        if (isG) {
                            if (inRun < 0) { inRun = x; gCnt = 0; }
                            lastG = x;
                            gCnt++;
                        } else if (inRun >= 0 && (x - lastG > maxGap || x == w)) {
                            int bw = lastG - inRun + 1;
                            if (bw >= minBarW && bw <= maxBarW && gCnt >= bw * 0.65f) {
                                rawBars.Add(new HpBarBox { X1 = inRun, X2 = lastG, Y1 = y, Y2 = y });
                            }
                            inRun = -1;
                        }
                    }
                }
            } finally {
                bmp.UnlockBits(bd);
            }

            // Merge adjacent horizontal rows belonging to the same HP bar
            var bars = new List<HpBarBox>();
            int mergeX = Math.Max(10, (int)Math.Round(18f * scale));
            int mergeY = Math.Max(6, (int)Math.Round(12f * scale));
            for (int i = 0; i < rawBars.Count; i++) {
                HpBarBox rb = rawBars[i];
                bool merged = false;
                for (int j = 0; j < bars.Count; j++) {
                    HpBarBox m = bars[j];
                    if (Math.Abs(rb.X1 - m.X1) <= mergeX && rb.Y1 >= m.Y1 - 4 && rb.Y1 <= m.Y2 + mergeY) {
                        m.X1 = Math.Min(m.X1, rb.X1);
                        m.X2 = Math.Max(m.X2, rb.X2);
                        m.Y2 = Math.Max(m.Y2, rb.Y2);
                        bars[j] = m;
                        merged = true;
                        break;
                    }
                }
                if (!merged) bars.Add(rb);
            }

            // Lọc chiều cao hợp lệ của thanh máu xanh TFT (~4..14px @1080p) và chặn khung rác khi chuyển cảnh (>18 thanh máu)
            int maxBarH = Math.Max(14, (int)Math.Round(18f * scale));
            bars.RemoveAll(b => (b.Y2 - b.Y1) > maxBarH);
            if (bars.Count > 18) {
                return new Dictionary<string, object> {
                    { "visible", false },
                    { "bars", bars.Count },
                    { "items", new List<string>() },
                    { "units", new List<Dictionary<string, object>>() },
                    { "slots", new List<Dictionary<string, object>>() }
                };
            }

            var slotsOut = new List<Dictionary<string, object>>();
            var unitsOut = new List<Dictionary<string, object>>();
            var uniqueItems = new List<string>();
            var seen = new HashSet<string>(StringComparer.Ordinal);
            int slotSz = Math.Max(14, (int)Math.Round(23f * scale));
            int pitchX = Math.Max(15, (int)Math.Round(26f * scale));
            int dxBase = (int)Math.Round(-9f * scale);
            int dyMin = Math.Max(4, (int)Math.Round(6f * scale));
            int dyMax = Math.Max(dyMin + 1, (int)Math.Round(10f * scale));

            for (int bi = 0; bi < bars.Count; bi++) {
                HpBarBox bar = bars[bi];
                var barItems = new List<string>();
                for (int s = 0; s < 3; s++) {
                    float bestScore = 0f;
                    string bestApi = "";
                    int bestX = 0, bestY = 0;

                    for (int dy = dyMin; dy <= dyMax; dy++) {
                        int sx = bar.X1 + dxBase + s * pitchX;
                        int sy = bar.Y2 + dy;
                        Rectangle box = new Rectangle(sx, sy, slotSz, slotSz);
                        if (box.X < 1 || box.Y < 1 || box.Right >= bmp.Width - 1 || box.Bottom >= bmp.Height - 1) continue;
                        if (!HasEquippedBoxBorder(bmp, box)) continue;
                        Rectangle inner = new Rectangle(sx + 1, sy + 1, Math.Max(8, slotSz - 2), Math.Max(8, slotSz - 2));
                        if (MeasureLumaStd(bmp, inner) < 18f) continue;

                        IndexEntry probe = ExtractFeatures(bmp, inner, 2, 0, "", ICON_THUMB_W, ICON_THUMB_H);
                        MatchResult best = FindBestMatch(probe, index, 2, -1);
                        if (best != null && best.Score > bestScore) {
                            bestScore = best.Score;
                            bestApi = best.ApiName;
                            bestX = sx;
                            bestY = sy;
                        }
                    }

                    if (!string.IsNullOrEmpty(bestApi) && bestScore >= 0.80f) {
                        barItems.Add(bestApi);
                        slotsOut.Add(new Dictionary<string, object> {
                            { "bar", bi },
                            { "x", offX + bestX },
                            { "y", offY + bestY },
                            { "sz", slotSz },
                            { "itemApi", bestApi },
                            { "score", Math.Round(bestScore, 3) }
                        });
                        if (seen.Add(bestApi)) uniqueItems.Add(bestApi);
                    }
                }
                if (barItems.Count > 0) {
                    unitsOut.Add(new Dictionary<string, object> {
                        { "bar", bi },
                        { "x", offX + bar.X1 },
                        { "y", offY + bar.Y2 },
                        { "items", barItems }
                    });
                }
            }

            return new Dictionary<string, object> {
                { "visible", uniqueItems.Count > 0 },
                { "bars", bars.Count },
                { "items", uniqueItems },
                { "units", unitsOut },
                { "slots", slotsOut }
            };
        }

        private static bool HasEquippedBoxBorder(Bitmap bmp, Rectangle r) {
            int dt = 0, db = 0, dl = 0, dr = 0, tot = 0;
            for (int i = 0; i < r.Width; i += 2) {
                Color ct = bmp.GetPixel(r.X + i, r.Y);
                Color cb = bmp.GetPixel(r.X + i, Math.Min(bmp.Height - 1, r.Bottom));
                if (ct.R < 38 && ct.G < 38 && ct.B < 38) dt++;
                if (cb.R < 38 && cb.G < 38 && cb.B < 38) db++;
                tot++;
            }
            for (int i = 0; i < r.Height; i += 2) {
                Color cl = bmp.GetPixel(Math.Max(0, r.X - 1), r.Y + i);
                Color cr = bmp.GetPixel(Math.Min(bmp.Width - 1, r.Right), r.Y + i);
                if (cl.R < 38 && cl.G < 38 && cl.B < 38) dl++;
                if (cr.R < 38 && cr.G < 38 && cr.B < 38) dr++;
            }
            return tot >= 5 && (dt >= tot * 0.55f || db >= tot * 0.55f) && (dl >= 4 || dr >= 4);
        }

        private static string BuildTraitsIdentitySig(Dictionary<string, object> tr) {
            var list = tr["traits"] as List<Dictionary<string, object>>;
            if (list == null || list.Count == 0) return "";
            StringBuilder sb = new StringBuilder();
            foreach (var t in list) sb.Append(t["row"]).Append(':').Append(t["traitApi"]).Append(':').Append(t["tier"]).Append('|');
            return sb.ToString();
        }

        private static bool TryGetActiveGameClientBounds(out Rectangle bounds) {
            bounds = Rectangle.Empty;
            IntPtr fg = GetForegroundWindow();
            if (fg == IntPtr.Zero) return false;
            uint fgPid = 0;
            GetWindowThreadProcessId(fg, out fgPid);
            for (int i = 0; i < MatchProcessNames.Length; i++) {
                Process[] procs = null;
                try {
                    procs = Process.GetProcessesByName(MatchProcessNames[i]);
                    for (int p = 0; p < procs.Length; p++) {
                        IntPtr h = procs[p].MainWindowHandle;
                        bool isMatch = (h == fg) || (fgPid > 0 && (uint)procs[p].Id == fgPid && IsWindow(fg));
                        if (isMatch) {
                            IntPtr target = (h == fg || h == IntPtr.Zero) ? fg : h;
                            if (IsWindow(target) && IsWindowVisible(target) && !IsIconic(target)) {
                                NRect cr;
                                NPoint pt = new NPoint();
                                if (GetClientRect(target, out cr) && ClientToScreen(target, ref pt)) {
                                    int w = cr.Right - cr.Left, ht = cr.Bottom - cr.Top;
                                    if (w >= 640 && ht >= 360) {
                                        bounds = new Rectangle(pt.X, pt.Y, w, ht);
                                        string sig = MatchProcessNames[i] + "@" + pt.X + "," + pt.Y + " " + w + "x" + ht;
                                        if (sig != _lastBoundSig) { _lastBoundSig = sig; Log("GAME_BOUND " + sig); }
                                        return true;
                                    }
                                }
                            }
                        }
                    }
                } catch { }
                finally {
                    if (procs != null) for (int p = 0; p < procs.Length; p++) try { procs[p].Dispose(); } catch { }
                }
            }
            if (_lastBoundSig.Length > 0) { _lastBoundSig = ""; Log("GAME_UNBOUND"); }
            return false;
        }

        private static Bitmap CaptureRegion(int x, int y, int w, int h) {
            Bitmap bmp = new Bitmap(Math.Max(1, w), Math.Max(1, h), PixelFormat.Format24bppRgb);
            using (Graphics g = Graphics.FromImage(bmp)) {
                g.CopyFromScreen(x, y, 0, 0, bmp.Size, CopyPixelOperation.SourceCopy);
            }
            return bmp;
        }

        // =========================================================================
        // Detectors: 1) Shop 5 Slots, 2) Armory, 3) Augments (Silver/Gold/Prismatic)
        // =========================================================================
        // =========================================================================
        // Trait Panel Silhouette Detector (v2.2 — 15/15 verified on real Set 19)
        // =========================================================================
        private static Dictionary<string, object> DetectTraits(Bitmap fullFrame, VisionRois rois, List<IndexEntry> index, bool twoColBench) {
            Rectangle tc = rois.GetTraitContainerRect(fullFrame.Width, fullFrame.Height);
            using (Bitmap sub = CropBitmap(fullFrame, tc)) {
                return DetectTraitsFromContainer(sub, tc.X, tc.Y, fullFrame.Height, rois, index, twoColBench);
            }
        }

        private static Dictionary<string, object> DetectTraitsFromContainer(Bitmap containerBmp, int offX, int offY, int clientH, VisionRois rois, List<IndexEntry> index, bool twoColBench) {
            var traitsOut = new List<Dictionary<string, object>>();
            int cx = (int)Math.Round((twoColBench ? rois.TraitCx2ColByH : rois.TraitCx1ColByH) * clientH) - offX;
            int gsz = Math.Max(14, (int)Math.Round(rois.TraitGlyphSizeByH * clientH));
            int hsz = Math.Max(22, (int)Math.Round(rois.TraitHexSizeByH * clientH));
            int misses = 0;

            for (int row = 0; row < rois.TraitMaxRows; row++) {
                int cy = (int)Math.Round((rois.TraitStartYByH + row * rois.TraitPitchYByH) * clientH) - offY;
                Rectangle hexRect = new Rectangle(cx - hsz / 2, cy - hsz / 2, hsz, hsz);
                if (hexRect.X < 0 || hexRect.Y < 0 || hexRect.Right > containerBmp.Width || hexRect.Bottom > containerBmp.Height) break;

                string tier = ClassifyTraitHexTier(containerBmp, hexRect);
                if (tier == "empty") {
                    if (++misses >= 2) break;
                    continue;
                }
                bool isActive = (tier != "inactive");

                float bestS = -1f;
                string bestApi = "";
                int[] sizes = new[] { gsz, gsz + Math.Max(2, (int)Math.Round(clientH * 0.0028f)) };
                for (int si = 0; si < sizes.Length; si++) {
                    int ssz = sizes[si];
                    for (int dy = -1; dy <= 1; dy++) {
                        for (int dx = -1; dx <= 1; dx++) {
                            Rectangle box = new Rectangle(cx + dx - ssz / 2, cy + dy - ssz / 2, ssz, ssz);
                            if (box.X < 0 || box.Y < 0 || box.Right > containerBmp.Width || box.Bottom > containerBmp.Height) continue;
                            float[] gv = ExtractTraitGameVec(containerBmp, box);
                            for (int i = 0; i < index.Count; i++) {
                                IndexEntry e = index[i];
                                if (e.Group != 4 || e.NormVec == null) continue;
                                float dot = Dot256(gv, e.NormVec);
                                // Active hexes render DARK glyphs on bright metal; Inactive render BRIGHT glyphs on dark slate
                                float score = isActive ? -dot : dot;
                                if (score > bestS) { bestS = score; bestApi = e.ApiName; }
                            }
                        }
                    }
                }

                if (!string.IsNullOrEmpty(bestApi) && bestS >= rois.TraitMinScore) {
                    misses = 0;
                    traitsOut.Add(new Dictionary<string, object> {
                        { "row", row },
                        { "traitApi", bestApi },
                        { "tier", tier },
                        { "active", isActive },
                        { "score", Math.Round(bestS, 3) }
                    });
                } else {
                    if (++misses >= 2) break;
                }
            }

            return new Dictionary<string, object> {
                { "visible", traitsOut.Count > 0 },
                { "traits", traitsOut }
            };
        }

        private static string ClassifyTraitHexTier(Bitmap b, Rectangle r) {
            float sr = 0, sg = 0, sb = 0; int n = 0;
            int step = Math.Max(1, r.Width / 12);
            for (int y = r.Top; y < r.Bottom; y += step) {
                for (int x = r.Left; x < r.Right; x += step) {
                    Color c = b.GetPixel(x, y);
                    if (c.R > 45 || c.G > 45 || c.B > 45) { sr += c.R; sg += c.G; sb += c.B; n++; }
                }
            }
            if (n < 8) return "empty";
            sr /= n; sg /= n; sb /= n;
            float h, s, v;
            RgbToHsv(sr, sg, sb, out h, out s, out v);
            float mx = Math.Max(sr, Math.Max(sg, sb));
            if (s < 0.14f && mx < 105f) return "inactive";
            if (sr - sb >= 40f && sg >= 110f && sr >= 130f) return "gold";
            if (sr - sb >= 25f) return "bronze";
            if (s >= 0.35f && h >= 165f && h <= 325f) return "prismatic";
            if (mx >= 110f) return "silver";
            return "inactive";
        }

        private static byte[] ExtractTraitRefMaskBytes(Bitmap b) {
            int x1 = b.Width, y1 = b.Height, x2 = 0, y2 = 0;
            for (int y = 0; y < b.Height; y++) {
                for (int x = 0; x < b.Width; x++) {
                    Color c = b.GetPixel(x, y);
                    float v = (c.A / 255f) * ((c.R + c.G + c.B) / 765f);
                    if (v > 0.25f) {
                        if (x < x1) x1 = x; if (x > x2) x2 = x;
                        if (y < y1) y1 = y; if (y > y2) y2 = y;
                    }
                }
            }
            Rectangle crop = (x2 > x1 && y2 > y1) ? new Rectangle(x1, y1, x2 - x1 + 1, y2 - y1 + 1) : new Rectangle(0, 0, b.Width, b.Height);
            int side = Math.Max(crop.Width, crop.Height);
            byte[] outBytes = new byte[256];
            using (Bitmap sq = new Bitmap(side, side, PixelFormat.Format32bppArgb))
            using (Bitmap rz = new Bitmap(16, 16, PixelFormat.Format32bppArgb)) {
                using (Graphics g = Graphics.FromImage(sq)) {
                    g.Clear(Color.Black);
                    g.DrawImage(b, new Rectangle((side - crop.Width) / 2, (side - crop.Height) / 2, crop.Width, crop.Height), crop, GraphicsUnit.Pixel);
                }
                using (Graphics g = Graphics.FromImage(rz)) {
                    g.InterpolationMode = InterpolationMode.Bilinear;
                    g.DrawImage(sq, new Rectangle(0, 0, 16, 16), new Rectangle(0, 0, side, side), GraphicsUnit.Pixel);
                }
                for (int y = 0; y < 16; y++) {
                    for (int x = 0; x < 16; x++) {
                        Color c = rz.GetPixel(x, y);
                        float v = (c.A / 255f) * ((c.R + c.G + c.B) / 765f);
                        outBytes[y * 16 + x] = (byte)Math.Max(0, Math.Min(255, (int)Math.Round(v * 255f)));
                    }
                }
            }
            return outBytes;
        }

        private static float[] ExtractTraitGameVec(Bitmap b, Rectangle r) {
            float[] raw = new float[256];
            using (Bitmap rz = new Bitmap(16, 16, PixelFormat.Format24bppRgb)) {
                using (Graphics g = Graphics.FromImage(rz)) {
                    g.InterpolationMode = InterpolationMode.Bilinear;
                    g.DrawImage(b, new Rectangle(0, 0, 16, 16), r, GraphicsUnit.Pixel);
                }
                for (int y = 0; y < 16; y++) {
                    for (int x = 0; x < 16; x++) {
                        Color c = rz.GetPixel(x, y);
                        raw[y * 16 + x] = (0.299f * c.R + 0.587f * c.G + 0.114f * c.B) / 255f;
                    }
                }
            }
            return ZeroMeanUnitNorm(raw);
        }

        private static float[] ZeroMeanUnitNorm(float[] v) {
            float mean = 0f;
            for (int i = 0; i < v.Length; i++) mean += v[i];
            mean /= v.Length;
            float[] outV = new float[v.Length];
            float norm = 0f;
            for (int i = 0; i < v.Length; i++) {
                float d = v[i] - mean;
                outV[i] = d;
                norm += d * d;
            }
            norm = (float)Math.Sqrt(norm);
            if (norm < 1e-5f) return outV;
            for (int i = 0; i < v.Length; i++) outV[i] /= norm;
            return outV;
        }

        private static float Dot256(float[] a, float[] b) {
            float s = 0f;
            for (int i = 0; i < 256; i++) s += a[i] * b[i];
            return s;
        }

        private static Dictionary<string, object> DetectItemBench(Bitmap fullFrame, VisionRois rois, List<IndexEntry> index) {
            Rectangle bc = rois.GetBenchContainerRect(fullFrame.Width, fullFrame.Height);
            using (Bitmap sub = CropBitmap(fullFrame, bc)) {
                return DetectItemBenchFromContainer(sub, bc.X, bc.Y, fullFrame.Height, rois, index);
            }
        }

        private static Dictionary<string, object> DetectItemBenchFromContainer(Bitmap containerBmp, int offX, int offY, int clientH, VisionRois rois, List<IndexEntry> index) {
            var slotsOut = new List<Dictionary<string, object>>();
            var uniqueItems = new List<string>();
            var seen = new HashSet<string>(StringComparer.Ordinal);
            int col0Occupied = 0;

            for (int col = 0; col < 2; col++) {
                // Theo chuẩn UI Riot: cột 2 chỉ mở khi cột 1 đã kín cả 10/10 ô (tránh quét nhầm cột Tộc Hệ)
                if (col == 1 && col0Occupied < rois.BenchRows) break;

                for (int row = 0; row < rois.BenchRows; row++) {
                    Rectangle vr = rois.GetBenchSlotRect(col, row, clientH);
                    Rectangle r = new Rectangle(vr.X - offX, vr.Y - offY, vr.Width, vr.Height);
                    if (r.X < 0 || r.Y < 0 || r.Right > containerBmp.Width || r.Bottom > containerBmp.Height) continue;

                    Rectangle inner = r;
                    int inset = Math.Max(1, (int)Math.Round(r.Width * 0.03));
                    inner.Inflate(-inset, -inset);

                    float meanLuma = MeasureLumaMean(containerBmp, inner);
                    float stdLuma = MeasureLumaStd(containerBmp, inner);
                    if (meanLuma < 16f || stdLuma < 15f) continue;

                    if (col == 0) col0Occupied++;

                    IndexEntry probe = ExtractFeatures(containerBmp, inner, 2, 0, "", ICON_THUMB_W, ICON_THUMB_H);
                    MatchResult best = FindBestMatch(probe, index, 2, -1);
                    if (best == null || best.Score < rois.BenchMinScore) continue;

                    slotsOut.Add(new Dictionary<string, object> {
                        { "col", col },
                        { "row", row },
                        { "itemApi", best.ApiName },
                        { "score", Math.Round(best.Score, 3) }
                    });
                    if (seen.Add(best.ApiName)) {
                        uniqueItems.Add(best.ApiName);
                    }
                }
            }

            return new Dictionary<string, object> {
                { "visible", slotsOut.Count > 0 },
                { "occupiedCol0", col0Occupied },
                { "slots", slotsOut },
                { "items", uniqueItems }
            };
        }

        private static Dictionary<string, object> DetectShop(Bitmap fullFrame, VisionRois rois, List<IndexEntry> index) {
            Rectangle cont = rois.ShopContainer.ToRect(fullFrame.Width, fullFrame.Height);
            using (Bitmap sub = CropBitmap(fullFrame, cont)) {
                return DetectShopFromContainer(sub, rois, index);
            }
        }

        private static Dictionary<string, object> DetectShopFromContainer(Bitmap containerBmp, VisionRois rois, List<IndexEntry> index) {
            var slotsOut = new List<Dictionary<string, object>>();
            float contX = rois.ShopContainer.X;
            float contW = Math.Max(0.01f, rois.ShopContainer.W);
            int nonEmptyTiles = 0;
            int validCostSlots = 0;

            for (int i = 0; i < 5; i++) {
                float relX = (rois.ShopSlots[i].X - contX) / contW;
                float relW = rois.ShopSlots[i].W / contW;
                Rectangle slotRect = new Rectangle(
                    Math.Max(0, (int)Math.Round(relX * containerBmp.Width)),
                    0,
                    Math.Max(8, Math.Min(containerBmp.Width, (int)Math.Round(relW * containerBmp.Width))),
                    containerBmp.Height
                );
                if (slotRect.Right > containerBmp.Width) slotRect.Width = containerBmp.Width - slotRect.X;
                if (slotRect.Width < 16 || slotRect.Height < 16) continue;

                Rectangle tileRect = rois.ShopTileCrop.ToSubRect(slotRect);
                // Skip empty/bought slots (very low variance & dark)
                float stdLuma = MeasureLumaStd(containerBmp, tileRect);
                if (stdLuma < 12f) continue;
                nonEmptyTiles++;

                Rectangle borderRect = rois.ShopCostBorderCrop.ToSubRect(slotRect);
                int detectedCost = ClassifyCostBorder(containerBmp, borderRect);
                if (detectedCost > 0) validCostSlots++;

                IndexEntry probe = ExtractFeatures(containerBmp, tileRect, 1, (byte)detectedCost, "", SHOP_THUMB_W, SHOP_THUMB_H);
                MatchResult best = FindBestShopMatch(probe, index, detectedCost);
                // Ngưỡng chặt 0.775f (thật: 0.784..0.846; nhiễu: 0.733..0.769); nếu viền giá 1 ô bị ánh sáng che thì vẫn nhận >= 0.790f (Scene Gatekeeper bên dưới đã chặn kéo unit bán!)
                float minReq = detectedCost > 0 ? 0.775f : 0.790f;
                if (best != null && best.Score >= minReq) {
                    Rectangle starRect = rois.ShopStarCueCrop.ToSubRect(slotRect);
                    bool starCue = DetectStarUpgradeCue(containerBmp, starRect);
                    slotsOut.Add(new Dictionary<string, object> {
                        { "idx", i },
                        { "champApi", best.ApiName },
                        { "cost", best.Meta > 0 ? (int)best.Meta : Math.Max(1, detectedCost) },
                        { "starCue", starCue },
                        { "score", Math.Round(best.Score, 3) }
                    });
                }
            }

            // Scene Gatekeeper chống kéo unit lên bán (vùng Shop biến thành thanh bán tướng -> mất viền giá 1-5 vàng)
            if (validCostSlots < 1 || (nonEmptyTiles >= 3 && validCostSlots < 2)) {
                return new Dictionary<string, object> {
                    { "visible", false },
                    { "slots", new List<Dictionary<string, object>>() }
                };
            }

            return new Dictionary<string, object> {
                { "visible", slotsOut.Count > 0 },
                { "slots", slotsOut }
            };
        }

        private static Dictionary<string, object> DetectArmory(Bitmap fullFrame, VisionRois rois, List<IndexEntry> index) {
            Rectangle cont = rois.ArmoryContainer.ToRect(fullFrame.Width, fullFrame.Height);
            using (Bitmap sub = CropBitmap(fullFrame, cont)) {
                return DetectArmoryFromContainer(sub, rois, index);
            }
        }

        private static Dictionary<string, object> DetectArmoryFromContainer(Bitmap containerBmp, VisionRois rois, List<IndexEntry> index) {
            // Scene Gatekeeper: Cho phép 1 trong 2 cánh nền tối phẳng (tránh bị widget "Đi chợ" đặt ở góc phải/trái che mất)
            Rectangle leftWing = new Rectangle((int)(containerBmp.Width * 0.02f), (int)(containerBmp.Height * 0.35f), Math.Max(8, (int)(containerBmp.Width * 0.06f)), Math.Max(8, (int)(containerBmp.Height * 0.40f)));
            Rectangle rightWing = new Rectangle((int)(containerBmp.Width * 0.92f), (int)(containerBmp.Height * 0.35f), Math.Max(8, (int)(containerBmp.Width * 0.06f)), Math.Max(8, (int)(containerBmp.Height * 0.40f)));
            bool leftFlatDark = MeasureLumaMean(containerBmp, leftWing) <= 42f && MeasureLumaStd(containerBmp, leftWing) <= 16f;
            bool rightFlatDark = MeasureLumaMean(containerBmp, rightWing) <= 42f && MeasureLumaStd(containerBmp, rightWing) <= 16f;
            Rectangle trayTop = new Rectangle((int)(containerBmp.Width * 0.14f), (int)(containerBmp.Height * 0.17f), Math.Max(8, (int)(containerBmp.Width * 0.18f)), Math.Max(6, (int)(containerBmp.Height * 0.06f)));
            bool trayTopDark = MeasureLumaMean(containerBmp, trayTop) <= 46f && MeasureLumaStd(containerBmp, trayTop) <= 22f;
            if ((!leftFlatDark && !rightFlatDark) || (!leftFlatDark && !trayTopDark)) {
                return new Dictionary<string, object> { { "visible", false }, { "items", new List<Dictionary<string, object>>() } };
            }

            // Try candidate slot counts (4, 3, 5, 2) and pick the highest average confidence match above threshold
            var bestItems = new List<Dictionary<string, object>>();
            float bestAvg = 0f;
            int[] counts = new[] { 4, 3, 5, 2 };
            float contW = Math.Max(0.01f, rois.ArmoryContainer.W);
            float contH = Math.Max(0.01f, rois.ArmoryContainer.H);
            int virtualW = (int)Math.Round(containerBmp.Width / contW);
            int virtualH = (int)Math.Round(containerBmp.Height / contH);
            int offX = (int)Math.Round(rois.ArmoryContainer.X * virtualW);
            int offY = (int)Math.Round(rois.ArmoryContainer.Y * virtualH);

            for (int ci = 0; ci < counts.Length; ci++) {
                int cnt = counts[ci];
                var cand = new List<Dictionary<string, object>>();
                float sumScore = 0f;
                bool valid = true;

                for (int i = 0; i < cnt; i++) {
                    Rectangle vr = rois.GetArmorySlotRect(i, cnt, virtualW, virtualH);
                    Rectangle r = new Rectangle(vr.X - offX, vr.Y - offY, vr.Width, vr.Height);
                    if (r.X < 0 || r.Y < 0 || r.Right > containerBmp.Width || r.Bottom > containerBmp.Height) {
                        valid = false;
                        break;
                    }
                    if (MeasureLumaStd(containerBmp, r) < 16f) { valid = false; break; }
                    // Cắt đúng viền đen ~8.7% (6px / 69px ở 1080p) quanh icon Kho Vũ Khí -> khớp 0.94+ với PNG gốc
                    Rectangle inner = r;
                    int inset = Math.Max(2, (int)Math.Round(r.Width * 0.087));
                    inner.Inflate(-inset, -inset);
                    IndexEntry probe = ExtractFeatures(containerBmp, inner, 2, 0, "", ICON_THUMB_W, ICON_THUMB_H);
                    MatchResult best = FindBestMatch(probe, index, 2, -1);
                    if (best == null || best.Score < 0.80f) { valid = false; break; }
                    sumScore += best.Score;
                    cand.Add(new Dictionary<string, object> {
                        { "idx", i },
                        { "itemApi", best.ApiName },
                        { "score", Math.Round(best.Score, 3) }
                    });
                }

                if (valid && cand.Count == cnt) {
                    float avg = sumScore / cnt;
                    if (bestItems.Count == 0 || (cnt > bestItems.Count && avg >= 0.84f) || (cnt == bestItems.Count && avg > bestAvg)) {
                        bestAvg = avg;
                        bestItems = cand;
                    }
                }
            }

            return new Dictionary<string, object> {
                { "visible", bestItems.Count > 0 },
                { "items", bestItems }
            };
        }

        private static Dictionary<string, object> DetectAugments(Bitmap fullFrame, VisionRois rois, List<IndexEntry> index) {
            Rectangle cont = rois.AugContainer.ToRect(fullFrame.Width, fullFrame.Height);
            using (Bitmap sub = CropBitmap(fullFrame, cont)) {
                return DetectAugmentsFromContainer(sub, rois, index);
            }
        }

        private static Dictionary<string, object> DetectAugmentsFromContainer(Bitmap containerBmp, VisionRois rois, List<IndexEntry> index) {
            var cardsOut = new List<Dictionary<string, object>>();
            float contX = rois.AugContainer.X, contY = rois.AugContainer.Y;
            float contW = Math.Max(0.01f, rois.AugContainer.W), contH = Math.Max(0.01f, rois.AugContainer.H);

            for (int i = 0; i < 3; i++) {
                RoiF card = rois.AugCards[i];
                Rectangle cardRect = new Rectangle(
                    Math.Max(0, (int)Math.Round(((card.X - contX) / contW) * containerBmp.Width)),
                    Math.Max(0, (int)Math.Round(((card.Y - contY) / contH) * containerBmp.Height)),
                    Math.Max(16, (int)Math.Round((card.W / contW) * containerBmp.Width)),
                    Math.Max(16, (int)Math.Round((card.H / contH) * containerBmp.Height))
                );
                if (cardRect.Right > containerBmp.Width) cardRect.Width = containerBmp.Width - cardRect.X;
                if (cardRect.Bottom > containerBmp.Height) cardRect.Height = containerBmp.Height - cardRect.Y;

                // Gatekeeper 1: Thẻ lõi Mùa 19 có phần thân nền xanh navy rất tối (~85-92% pixel tối chấm bi)
                Rectangle bodyRect = new Rectangle(
                    cardRect.X + (int)(cardRect.Width * 0.14f),
                    cardRect.Y + (int)(cardRect.Height * 0.47f),
                    Math.Max(8, (int)(cardRect.Width * 0.72f)),
                    Math.Max(8, (int)(cardRect.Height * 0.42f))
                );
                float bodyLuma = MeasureLumaMean(containerBmp, bodyRect);
                float darkNavyPct = MeasureDarkNavyRatio(containerBmp, bodyRect);
                if (bodyLuma > 75f || darkNavyPct < 0.50f) {
                    return new Dictionary<string, object> { { "visible", false }, { "cards", new List<Dictionary<string, object>>() } };
                }

                Rectangle iconRect = rois.AugIconCrop.ToSubRect(cardRect);
                if (MeasureLumaStd(containerBmp, iconRect) < 18f) {
                    return new Dictionary<string, object> { { "visible", false }, { "cards", new List<Dictionary<string, object>>() } };
                }

                // Mùa 19: Khung loa tím/xanh giống nhau ở cả 3 bậc -> nhận diện bậc theo màu pixel sáng bên trong icon
                byte rarity = ClassifyAugmentIconRarity(containerBmp, iconRect);

                IndexEntry probe = ExtractFeatures(containerBmp, iconRect, 3, rarity, "", ICON_THUMB_W, ICON_THUMB_H);
                MatchResult best = FindBestAugmentMatch(probe, index, rarity);
                if (best == null || best.Score < 0.78f) {
                    return new Dictionary<string, object> { { "visible", false }, { "cards", new List<Dictionary<string, object>>() } };
                }
                byte finalRarity = best.Meta > 0 ? best.Meta : (rarity > 0 ? rarity : (byte)1);
                string rarityStr = finalRarity == 3 ? "Prismatic" : finalRarity == 2 ? "Gold" : "Silver";

                // Gatekeeper 2: Trong TFT không bao giờ xuất hiện 2 lõi trùng nhau cùng lúc
                for (int k = 0; k < cardsOut.Count; k++) {
                    if (Convert.ToString(cardsOut[k]["augApi"]) == best.ApiName) {
                        return new Dictionary<string, object> { { "visible", false }, { "cards", new List<Dictionary<string, object>>() } };
                    }
                }

                cardsOut.Add(new Dictionary<string, object> {
                    { "idx", i },
                    { "augApi", best.ApiName },
                    { "rarity", rarityStr },
                    { "score", Math.Round(best.Score, 3) }
                });
            }

            return new Dictionary<string, object> {
                { "visible", cardsOut.Count == 3 },
                { "cards", cardsOut }
            };
        }

        // =========================================================================
        // Unsafe Fast Feature Extraction & Matching
        // =========================================================================
        private static unsafe IndexEntry ExtractFeatures(Bitmap src, Rectangle crop, byte group, byte meta, string apiName, int tw, int th) {
            Rectangle safe = Rectangle.Intersect(new Rectangle(0, 0, src.Width, src.Height), crop);
            if (safe.Width < 2 || safe.Height < 2) safe = new Rectangle(0, 0, src.Width, src.Height);

            byte[] thumb = new byte[tw * th * 3];
            byte[] hist = new byte[48];
            int[] hBins = new int[16];
            int[] sBins = new int[8];
            int[] vBins = new int[8];
            int[] gridSum = new int[16];
            int[] gridCnt = new int[16];

            using (Bitmap resized = new Bitmap(tw, th, PixelFormat.Format24bppRgb)) {
                using (Graphics g = Graphics.FromImage(resized)) {
                    g.InterpolationMode = InterpolationMode.Bilinear;
                    g.DrawImage(src, new Rectangle(0, 0, tw, th), safe, GraphicsUnit.Pixel);
                }
                BitmapData bd = resized.LockBits(new Rectangle(0, 0, tw, th), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
                try {
                    byte* basePtr = (byte*)bd.Scan0;
                    int stride = bd.Stride;
                    int pIdx = 0;
                    for (int y = 0; y < th; y++) {
                        byte* row = basePtr + y * stride;
                        int gy = Math.Min(3, (y * 4) / th);
                        for (int x = 0; x < tw; x++) {
                            int b = row[x * 3];
                            int gr = row[x * 3 + 1];
                            int r = row[x * 3 + 2];
                            thumb[pIdx++] = (byte)r;
                            thumb[pIdx++] = (byte)gr;
                            thumb[pIdx++] = (byte)b;

                            float h, s, v;
                            RgbToHsv(r, gr, b, out h, out s, out v);
                            int hb = Math.Min(15, (int)(h / 22.5f));
                            int sb = Math.Min(7, (int)(s * 8f));
                            int vb = Math.Min(7, (int)(v * 8f));
                            hBins[hb]++;
                            sBins[sb]++;
                            vBins[vb]++;

                            int gx = Math.Min(3, (x * 4) / tw);
                            int luma = (r * 77 + gr * 150 + b * 29) >> 8;
                            gridSum[gy * 4 + gx] += luma;
                            gridCnt[gy * 4 + gx]++;
                        }
                    }
                } finally {
                    resized.UnlockBits(bd);
                }
            }

            float totalPx = Math.Max(1f, tw * th);
            for (int i = 0; i < 16; i++) hist[i] = (byte)Math.Min(255, (int)Math.Round((hBins[i] / totalPx) * 255f * 2f));
            for (int i = 0; i < 8; i++) hist[16 + i] = (byte)Math.Min(255, (int)Math.Round((sBins[i] / totalPx) * 255f * 2f));
            for (int i = 0; i < 8; i++) hist[24 + i] = (byte)Math.Min(255, (int)Math.Round((vBins[i] / totalPx) * 255f * 2f));
            for (int i = 0; i < 16; i++) hist[32 + i] = (byte)(gridCnt[i] > 0 ? gridSum[i] / gridCnt[i] : 0);

            ulong dhash = ComputeDHash64(src, safe);
            return new IndexEntry {
                Group = group, Meta = meta, ApiName = apiName,
                DHash = dhash, HsvHist = hist, RgbThumb = thumb, ThumbW = tw, ThumbH = th
            };
        }

        private static unsafe ulong ComputeDHash64(Bitmap src, Rectangle safe) {
            ulong hash = 0;
            using (Bitmap gray = new Bitmap(9, 8, PixelFormat.Format24bppRgb)) {
                using (Graphics g = Graphics.FromImage(gray)) {
                    g.InterpolationMode = InterpolationMode.Bilinear;
                    g.DrawImage(src, new Rectangle(0, 0, 9, 8), safe, GraphicsUnit.Pixel);
                }
                BitmapData bd = gray.LockBits(new Rectangle(0, 0, 9, 8), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
                try {
                    byte* basePtr = (byte*)bd.Scan0;
                    int stride = bd.Stride;
                    int bit = 0;
                    for (int y = 0; y < 8; y++) {
                        byte* row = basePtr + y * stride;
                        for (int x = 0; x < 8; x++) {
                            int l1 = (row[x * 3 + 2] * 77 + row[x * 3 + 1] * 150 + row[x * 3] * 29) >> 8;
                            int l2 = (row[(x + 1) * 3 + 2] * 77 + row[(x + 1) * 3 + 1] * 150 + row[(x + 1) * 3] * 29) >> 8;
                            if (l1 > l2) hash |= (1UL << bit);
                            bit++;
                        }
                    }
                } finally {
                    gray.UnlockBits(bd);
                }
            }
            return hash;
        }

        private static MatchResult FindBestShopMatch(IndexEntry probe, List<IndexEntry> index, int detectedCost) {
            MatchResult bestAny = null;
            float bestAdjusted = -1f;
            int n = index.Count;
            for (int i = 0; i < n; i++) {
                IndexEntry cand = index[i];
                if (cand.Group != 1 || cand.ThumbW != probe.ThumbW || cand.ThumbH != probe.ThumbH) continue;
                float raw = ComputeSimilarity(probe, cand);
                // Ưu tiên nhẹ đúng giá tiền thay vì khóa cứng (tránh trượt tướng 1v/2v/3v khi đổi ánh sáng viền)
                float costBonus = (detectedCost > 0 && cand.Meta == detectedCost) ? 0.055f : 0f;
                float adj = raw + costBonus;
                if (adj > bestAdjusted) {
                    bestAdjusted = adj;
                    bestAny = new MatchResult { ApiName = cand.ApiName, Meta = cand.Meta, Score = raw };
                }
            }
            return bestAny;
        }

        private static unsafe float ComputeSimilarity(IndexEntry probe, IndexEntry cand) {
            int rgbLen = cand.RgbThumb.Length;
            int rgbDiff = 0;
            fixed (byte* pThumb = probe.RgbThumb)
            fixed (byte* cThumb = cand.RgbThumb) {
                for (int k = 0; k < rgbLen; k++) {
                    int d = pThumb[k] - cThumb[k];
                    rgbDiff += d >= 0 ? d : -d;
                }
            }
            float rgbSim = 1f - (rgbDiff / (rgbLen * 255f));

            int histDiff = 0;
            fixed (byte* pHist = probe.HsvHist)
            fixed (byte* cHist = cand.HsvHist) {
                for (int k = 0; k < 48; k++) {
                    int d = pHist[k] - cHist[k];
                    histDiff += d >= 0 ? d : -d;
                }
            }
            float histSim = 1f - (histDiff / (48f * 255f));
            float hashSim = 1f - (PopCount64(probe.DHash ^ cand.DHash) / 64f);
            // Thẻ Shop (group=1) căn khít khung pixel & chung nền xám-xanh -> ưu tiên RGB không gian (tránh nhầm Renata/Karthus)
            if (cand.Group == 1) {
                return rgbSim * 0.78f + histSim * 0.12f + hashSim * 0.10f;
            }
            return rgbSim * 0.55f + histSim * 0.25f + hashSim * 0.20f;
        }

        private static MatchResult FindBestMatch(IndexEntry probe, List<IndexEntry> index, byte group, int metaFilter) {
            MatchResult best = null;
            int n = index.Count;
            for (int i = 0; i < n; i++) {
                IndexEntry cand = index[i];
                if (cand.Group != group) continue;
                if (metaFilter > 0 && cand.Meta != metaFilter) continue;
                if (cand.ThumbW != probe.ThumbW || cand.ThumbH != probe.ThumbH) continue;
                float total = ComputeSimilarity(probe, cand);
                if (best == null || total > best.Score) {
                    best = new MatchResult { ApiName = cand.ApiName, Meta = cand.Meta, Score = total };
                }
            }
            return best;
        }

        private static int PopCount64(ulong v) {
            int c = 0;
            while (v != 0) { v &= (v - 1); c++; }
            return c;
        }

        private static int ClassifyCostBorder(Bitmap bmp, Rectangle rect) {
            float avgR, avgG, avgB;
            SampleAvgRgb(bmp, rect, out avgR, out avgG, out avgB);
            float h, s, v;
            RgbToHsv(avgR, avgG, avgB, out h, out s, out v);
            // Set 19 real RGB calibrated: 1-cost dark slate (23,40,50 -> v~0.20-0.25), 2-cost dark emerald (18,59,43 -> h~156, s~0.70)
            if (s < 0.24f) return 1;                                    // Gray (1-cost)
            if (h >= 120f && h <= 178f && s >= 0.45f) return 2;         // Green/Emerald (2-cost)
            if (h >= 182f && h <= 228f && v < 0.31f && s < 0.62f) return 1; // Dark slate-blue (1-cost Set 19!)
            if (h >= 185f && h <= 245f) return 3;                       // Bright Blue (3-cost)
            if (h >= 255f && h <= 325f) return 4;                       // Purple (4-cost)
            if (h >= 28f && h <= 65f) return 5;                         // Gold (5-cost)
            return 0; // Unknown -> allow all costs
        }

        private static MatchResult FindBestAugmentMatch(IndexEntry probe, List<IndexEntry> index, byte detectedRarity) {
            MatchResult bestAny = null;
            float bestAdjusted = -1f;
            int n = index.Count;
            for (int i = 0; i < n; i++) {
                IndexEntry cand = index[i];
                if (cand.Group != 3 || cand.ThumbW != probe.ThumbW || cand.ThumbH != probe.ThumbH) continue;
                float raw = ComputeSimilarity(probe, cand);
                // Ưu tiên nhẹ đúng bậc màu icon thay vì khóa cứng
                float bonus = (detectedRarity > 0 && cand.Meta == detectedRarity) ? 0.045f : 0f;
                float adj = raw + bonus;
                if (adj > bestAdjusted) {
                    bestAdjusted = adj;
                    bestAny = new MatchResult { ApiName = cand.ApiName, Meta = cand.Meta, Score = raw };
                }
            }
            return bestAny;
        }

        private static byte ClassifyAugmentIconRarity(Bitmap bmp, Rectangle rect) {
            Rectangle safe = Rectangle.Intersect(new Rectangle(0, 0, bmp.Width, bmp.Height), rect);
            if (safe.Width < 12 || safe.Height < 12) return 0;
            // Loại bỏ 4 góc ngoài (tránh dính khung loa tím ở góc ảnh vuông)
            float cx = safe.X + safe.Width * 0.5f;
            float cy = safe.Y + safe.Height * 0.5f;
            float maxR = Math.Min(safe.Width, safe.Height) * 0.46f;
            float maxRSq = maxR * maxR;
            int sx = Math.Max(1, safe.Width / 28);
            int sy = Math.Max(1, safe.Height / 28);
            int bright = 0, gold = 0, silver = 0, prism = 0;
            for (int y = safe.Top; y < safe.Bottom; y += sy) {
                float dy = y - cy;
                for (int x = safe.Left; x < safe.Right; x += sx) {
                    float dx = x - cx;
                    if (dx * dx + dy * dy > maxRSq) continue;
                    Color c = bmp.GetPixel(x, y);
                    float h, s, v;
                    RgbToHsv(c.R, c.G, c.B, out h, out s, out v);
                    if (v < 0.38f) continue;
                    bright++;
                    if (s >= 0.35f && h >= 28f && h <= 68f) gold++;
                    else if (s < 0.28f) silver++;
                    else if (s >= 0.35f) prism++;
                }
            }
            if (bright < 24) return 0;
            float bf = bright;
            if (gold / bf >= 0.45f) return 2;   // Gold
            if (silver / bf >= 0.50f) return 1; // Silver
            if (prism / bf >= 0.35f) return 3;  // Prismatic
            return 0;
        }

        private static float MeasureDarkNavyRatio(Bitmap bmp, Rectangle rect) {
            Rectangle safe = Rectangle.Intersect(new Rectangle(0, 0, bmp.Width, bmp.Height), rect);
            if (safe.Width < 2 || safe.Height < 2) return 0f;
            int dark = 0, cnt = 0;
            int sx = Math.Max(1, safe.Width / 16);
            int sy = Math.Max(1, safe.Height / 16);
            for (int y = safe.Top; y < safe.Bottom; y += sy) {
                for (int x = safe.Left; x < safe.Right; x += sx) {
                    Color c = bmp.GetPixel(x, y);
                    if (c.R < 40 && c.G < 40 && c.B < 80) dark++;
                    cnt++;
                }
            }
            return cnt > 0 ? (dark / (float)cnt) : 0f;
        }

        private static bool DetectStarUpgradeCue(Bitmap bmp, Rectangle rect) {
            Rectangle safe = Rectangle.Intersect(new Rectangle(0, 0, bmp.Width, bmp.Height), rect);
            if (safe.Width < 4 || safe.Height < 4) return false;
            int brightGoldOrCyan = 0;
            int total = 0;
            int stepX = Math.Max(1, safe.Width / 12);
            int stepY = Math.Max(1, safe.Height / 12);
            for (int y = safe.Top; y < safe.Bottom; y += stepY) {
                for (int x = safe.Left; x < safe.Right; x += stepX) {
                    Color c = bmp.GetPixel(x, y);
                    float h, s, v;
                    RgbToHsv(c.R, c.G, c.B, out h, out s, out v);
                    bool isGoldSparkle = (h >= 38f && h <= 60f && s >= 0.65f && v >= 0.86f);
                    bool isCyanSparkle = (h >= 172f && h <= 202f && s >= 0.65f && v >= 0.86f);
                    if (isGoldSparkle || isCyanSparkle) brightGoldOrCyan++;
                    total++;
                }
            }
            return total > 0 && (brightGoldOrCyan / (float)total) >= 0.42f;
        }

        private static void SampleAvgRgb(Bitmap bmp, Rectangle rect, out float avgR, out float avgG, out float avgB) {
            Rectangle safe = Rectangle.Intersect(new Rectangle(0, 0, bmp.Width, bmp.Height), rect);
            avgR = 0; avgG = 0; avgB = 0;
            if (safe.Width < 1 || safe.Height < 1) return;
            int cnt = 0;
            int sx = Math.Max(1, safe.Width / 10);
            int sy = Math.Max(1, safe.Height / 4);
            for (int y = safe.Top; y < safe.Bottom; y += sy) {
                for (int x = safe.Left; x < safe.Right; x += sx) {
                    Color c = bmp.GetPixel(x, y);
                    avgR += c.R; avgG += c.G; avgB += c.B;
                    cnt++;
                }
            }
            if (cnt > 0) { avgR /= cnt; avgG /= cnt; avgB /= cnt; }
        }

        private static float MeasureLumaMean(Bitmap bmp, Rectangle rect) {
            Rectangle safe = Rectangle.Intersect(new Rectangle(0, 0, bmp.Width, bmp.Height), rect);
            if (safe.Width < 2 || safe.Height < 2) return 0f;
            float sum = 0f;
            int cnt = 0;
            int sx = Math.Max(1, safe.Width / 12);
            int sy = Math.Max(1, safe.Height / 12);
            for (int y = safe.Top; y < safe.Bottom; y += sy) {
                for (int x = safe.Left; x < safe.Right; x += sx) {
                    Color c = bmp.GetPixel(x, y);
                    sum += (c.R * 0.299f + c.G * 0.587f + c.B * 0.114f);
                    cnt++;
                }
            }
            return cnt > 0 ? sum / cnt : 0f;
        }

        private static float MeasureLumaStd(Bitmap bmp, Rectangle rect) {
            Rectangle safe = Rectangle.Intersect(new Rectangle(0, 0, bmp.Width, bmp.Height), rect);
            if (safe.Width < 2 || safe.Height < 2) return 0f;
            float sum = 0f, sumSq = 0f;
            int cnt = 0;
            int sx = Math.Max(1, safe.Width / 10);
            int sy = Math.Max(1, safe.Height / 10);
            for (int y = safe.Top; y < safe.Bottom; y += sy) {
                for (int x = safe.Left; x < safe.Right; x += sx) {
                    Color c = bmp.GetPixel(x, y);
                    float l = (c.R * 0.299f + c.G * 0.587f + c.B * 0.114f);
                    sum += l; sumSq += l * l; cnt++;
                }
            }
            if (cnt < 2) return 0f;
            float mean = sum / cnt;
            float variance = Math.Max(0f, (sumSq / cnt) - mean * mean);
            return (float)Math.Sqrt(variance);
        }

        private static Bitmap CropBitmap(Bitmap src, Rectangle rect) {
            Rectangle safe = Rectangle.Intersect(new Rectangle(0, 0, src.Width, src.Height), rect);
            if (safe.Width < 1 || safe.Height < 1) safe = new Rectangle(0, 0, src.Width, src.Height);
            Bitmap dst = new Bitmap(safe.Width, safe.Height, PixelFormat.Format24bppRgb);
            using (Graphics g = Graphics.FromImage(dst)) {
                g.DrawImage(src, new Rectangle(0, 0, safe.Width, safe.Height), safe, GraphicsUnit.Pixel);
            }
            return dst;
        }

        private static void RgbToHsv(float r, float g, float b, out float h, out float s, out float v) {
            float rf = r / 255f, gf = g / 255f, bf = b / 255f;
            float max = Math.Max(rf, Math.Max(gf, bf));
            float min = Math.Min(rf, Math.Min(gf, bf));
            float delta = max - min;
            v = max;
            s = max <= 0.0001f ? 0f : delta / max;
            if (delta <= 0.0001f) h = 0f;
            else if (max == rf) h = 60f * (((gf - bf) / delta) % 6f);
            else if (max == gf) h = 60f * (((bf - rf) / delta) + 2f);
            else h = 60f * (((rf - gf) / delta) + 4f);
            if (h < 0f) h += 360f;
        }

        private static bool IsAugmentCollapseButtonVisible(Bitmap fullFrame, VisionRois rois) {
            Rectangle cr = rois.AugCollapseCheck.ToRect(fullFrame.Width, fullFrame.Height);
            return MeasureAugCollapseBlueRatio(fullFrame, cr) >= 0.22f;
        }

        private static float MeasureAugCollapseBlueRatio(Bitmap bmp, Rectangle rect) {
            Rectangle safe = Rectangle.Intersect(new Rectangle(0, 0, bmp.Width, bmp.Height), rect);
            if (safe.Width < 4 || safe.Height < 4) return 0f;
            int blue = 0, tot = 0;
            int sx = Math.Max(1, safe.Width / 28);
            int sy = Math.Max(1, safe.Height / 14);
            for (int y = safe.Top; y < safe.Bottom; y += sy) {
                for (int x = safe.Left; x < safe.Right; x += sx) {
                    Color c = bmp.GetPixel(x, y);
                    if (c.R < 70 && c.G > 65 && c.B > 95 && (c.B - c.R) > 35) blue++;
                    tot++;
                }
            }
            return tot > 0 ? (blue / (float)tot) : 0f;
        }

        private static void PostJson(string url, string json) {
            try {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
                req.Method = "POST";
                req.ContentType = "application/json; charset=utf-8";
                req.Timeout = 900;
                byte[] bytes = Encoding.UTF8.GetBytes(json ?? "{}");
                req.ContentLength = bytes.Length;
                using (Stream st = req.GetRequestStream()) st.Write(bytes, 0, bytes.Length);
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse()) { }
                if (json != null && json.Contains("\"visible\":true")) {
                    Log("CV_POST " + (json.Length > 360 ? json.Substring(0, 360) + "..." : json));
                }
            } catch (Exception ex) {
                Log("CV_POST_ERR " + ex.Message);
            }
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
