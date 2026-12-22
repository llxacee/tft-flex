using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace TftOverlay {
    public sealed class OverlaySettingsModel {
        public bool PinnedBoard = true;
        public bool AutoBenchItems = true;
        public bool AutoLootPopup = true;
        public bool MatchItems = true;
        public bool AugmentTier = true;
        public bool ArmoryTier = true;
        public bool CarouselGuide = true;
        public bool ShopHighlight = true;
        public bool StarCue = true;
        public bool LootTable = false;
        public string LockHotkey = "Alt+L";
        public bool LockedClickThrough = false;
        public bool ExclusiveFullscreenDetected = false;
    }

    public sealed class WidgetLayoutItem {
        public int X = 24;
        public int Y = 20;
        public int Opacity = 96;
        public bool Enabled = true;
    }

    public sealed class ShopSlotModel {
        public int Idx;
        public string ChampApi = "";
        public string Name = "";
        public int Cost = 1;
        public bool InPinnedComp;
        public bool IsCarry;
        public bool IsRerollTarget;
        public string HighlightRole = "";
        public bool StarCue;
    }

    public sealed class ArmoryItemModel {
        public int Idx;
        public string ItemApi = "";
        public string Name = "";
        public string Tier = "B";
        public string CraftHint = "";
    }

    public sealed class AugmentCardModel {
        public int Idx;
        public string AugApi = "";
        public string Name = "";
        public string Tier = "B";
        public string Reason = "";
    }

    public sealed class LiveSnapshot {
        public int Version = 0;
        public string PinnedCompId = "";
        public int HudOpacity = 96;
        public bool HudPinned = true;
        public OverlaySettingsModel Settings = new OverlaySettingsModel();
        public Dictionary<string, WidgetLayoutItem> WidgetLayout = new Dictionary<string, WidgetLayoutItem>(StringComparer.OrdinalIgnoreCase);
        public bool ShopVisible = false;
        public List<ShopSlotModel> ShopSlots = new List<ShopSlotModel>();
        public bool ArmoryVisible = false;
        public List<ArmoryItemModel> ArmoryItems = new List<ArmoryItemModel>();
        public bool AugmentsVisible = false;
        public List<AugmentCardModel> AugmentCards = new List<AugmentCardModel>();
    }

    public sealed class SseClient : IDisposable {
        private readonly string _streamUrl;
        private Thread _thread;
        private volatile bool _stop;
        private volatile int _lastVersion = -1;
        private HttpWebRequest _activeReq;

        public event Action<LiveSnapshot> OnSnapshot;
        public event Action<bool> OnConnectionChanged;

        public SseClient(string streamUrl) {
            _streamUrl = streamUrl;
        }

        public void Start() {
            if (_thread != null) return;
            _stop = false;
            _thread = new Thread(RunLoop) {
                IsBackground = true,
                Name = "TftOverlaySse"
            };
            _thread.Start();
        }

        public void Dispose() {
            _stop = true;
            try {
                if (_activeReq != null) _activeReq.Abort();
            } catch { }
            try {
                if (_thread != null && _thread.IsAlive) _thread.Join(800);
            } catch { }
        }

        private void RunLoop() {
            JavaScriptSerializer js = new JavaScriptSerializer { MaxJsonLength = 8 * 1024 * 1024 };
            while (!_stop) {
                bool connected = false;
                try {
                    HttpWebRequest req = (HttpWebRequest)WebRequest.Create(_streamUrl);
                    req.Method = "GET";
                    req.Accept = "text/event-stream";
                    req.ReadWriteTimeout = 30000;
                    req.Timeout = 10000;
                    req.KeepAlive = true;
                    _activeReq = req;

                    using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                    using (Stream st = resp.GetResponseStream())
                    using (StreamReader sr = new StreamReader(st, Encoding.UTF8)) {
                        connected = true;
                        RaiseConnected(true);
                        string curEvent = "";
                        StringBuilder dataBuf = new StringBuilder();
                        while (!_stop) {
                            string line = sr.ReadLine();
                            if (line == null) break;
                            if (line.Length == 0) {
                                if (curEvent == "live_update" && dataBuf.Length > 0) {
                                    string rawJson = dataBuf.ToString();
                                    TryDispatch(js, rawJson);
                                }
                                curEvent = "";
                                dataBuf.Length = 0;
                            } else if (line.StartsWith(":")) {
                                continue;
                            } else if (line.StartsWith("event:")) {
                                curEvent = line.Substring(6).Trim();
                            } else if (line.StartsWith("data:")) {
                                if (dataBuf.Length > 0) dataBuf.Append('\n');
                                dataBuf.Append(line.Substring(5).TrimStart());
                            }
                        }
                    }
                } catch {
                    // Retry cleanly
                } finally {
                    _activeReq = null;
                    if (connected) RaiseConnected(false);
                }

                if (!_stop) {
                    Thread.Sleep(1500);
                }
            }
        }

        private void RaiseConnected(bool ok) {
            Action<bool> handler = OnConnectionChanged;
            if (handler != null) {
                try { handler(ok); } catch { }
            }
        }

        private void TryDispatch(JavaScriptSerializer js, string json) {
            try {
                Dictionary<string, object> root = js.DeserializeObject(json) as Dictionary<string, object>;
                if (root == null) return;
                LiveSnapshot snap = ParseSnapshot(root);
                if (snap.Version > 0 && snap.Version == _lastVersion) return;
                _lastVersion = snap.Version;
                Action<LiveSnapshot> handler = OnSnapshot;
                if (handler != null) handler(snap);
            } catch { }
        }

        public static LiveSnapshot ParseSnapshot(Dictionary<string, object> root) {
            LiveSnapshot snap = new LiveSnapshot();
            snap.Version = GetInt(root, "version", 0);
            snap.PinnedCompId = GetString(root, "pinnedCompId", "");
            snap.HudOpacity = Clamp(GetInt(root, "hudOpacity", 96), 55, 100);
            snap.HudPinned = GetBool(root, "hudPinned", true);

            Dictionary<string, object> os = GetDict(root, "overlaySettings");
            if (os != null) {
                snap.Settings.PinnedBoard = GetBool(os, "pinnedBoard", true);
                snap.Settings.AutoBenchItems = GetBool(os, "autoBenchItems", true);
                snap.Settings.AutoLootPopup = GetBool(os, "autoLootPopup", true);
                snap.Settings.MatchItems = GetBool(os, "matchItems", true);
                snap.Settings.AugmentTier = GetBool(os, "augmentTier", true);
                snap.Settings.ArmoryTier = GetBool(os, "armoryTier", true);
                snap.Settings.CarouselGuide = GetBool(os, "carouselGuide", true);
                snap.Settings.ShopHighlight = GetBool(os, "shopHighlight", true);
                snap.Settings.StarCue = GetBool(os, "starCue", true);
                snap.Settings.LootTable = GetBool(os, "lootTable", false);
                snap.Settings.LockHotkey = GetString(os, "lockHotkey", "Alt+L");
                snap.Settings.LockedClickThrough = GetBool(os, "lockedClickThrough", false);
                snap.Settings.ExclusiveFullscreenDetected = GetBool(os, "exclusiveFullscreenDetected", false);
            }

            Dictionary<string, object> wl = GetDict(root, "widgetLayout");
            if (wl != null) {
                foreach (KeyValuePair<string, object> kv in wl) {
                    Dictionary<string, object> itemDict = kv.Value as Dictionary<string, object>;
                    if (itemDict == null) continue;
                    snap.WidgetLayout[kv.Key] = new WidgetLayoutItem {
                        X = GetInt(itemDict, "x", 24),
                        Y = GetInt(itemDict, "y", 20),
                        Opacity = Clamp(GetInt(itemDict, "opacity", 96), 55, 100),
                        Enabled = GetBool(itemDict, "enabled", true)
                    };
                }
            }

            Dictionary<string, object> cv = GetDict(root, "cvEvents");
            if (cv != null) {
                Dictionary<string, object> shop = GetDict(cv, "shop");
                if (shop != null) {
                    snap.ShopVisible = GetBool(shop, "visible", false);
                    object[] slots = GetArray(shop, "slots");
                    if (slots != null) {
                        for (int i = 0; i < slots.Length; i++) {
                            Dictionary<string, object> sd = slots[i] as Dictionary<string, object>;
                            if (sd == null) continue;
                            snap.ShopSlots.Add(new ShopSlotModel {
                                Idx = GetInt(sd, "idx", i),
                                ChampApi = GetString(sd, "champApi", ""),
                                Name = GetString(sd, "name", ""),
                                Cost = GetInt(sd, "cost", 1),
                                InPinnedComp = GetBool(sd, "inPinnedComp", false),
                                IsCarry = GetBool(sd, "isCarry", false),
                                IsRerollTarget = GetBool(sd, "isRerollTarget", false),
                                HighlightRole = GetString(sd, "highlightRole", ""),
                                StarCue = GetBool(sd, "starCue", false)
                            });
                        }
                    }
                }

                Dictionary<string, object> armory = GetDict(cv, "armory");
                if (armory != null) {
                    snap.ArmoryVisible = GetBool(armory, "visible", false);
                    object[] items = GetArray(armory, "items");
                    if (items != null) {
                        for (int i = 0; i < items.Length; i++) {
                            Dictionary<string, object> ad = items[i] as Dictionary<string, object>;
                            if (ad == null) continue;
                            snap.ArmoryItems.Add(new ArmoryItemModel {
                                Idx = GetInt(ad, "idx", i),
                                ItemApi = GetString(ad, "itemApi", ""),
                                Name = GetString(ad, "name", ""),
                                Tier = GetString(ad, "tier", "B"),
                                CraftHint = GetString(ad, "craftHint", "")
                            });
                        }
                    }
                }

                Dictionary<string, object> augs = GetDict(cv, "augments");
                if (augs != null) {
                    snap.AugmentsVisible = GetBool(augs, "visible", false);
                    object[] cards = GetArray(augs, "cards");
                    if (cards != null) {
                        for (int i = 0; i < cards.Length; i++) {
                            Dictionary<string, object> cd = cards[i] as Dictionary<string, object>;
                            if (cd == null) continue;
                            snap.AugmentCards.Add(new AugmentCardModel {
                                Idx = GetInt(cd, "idx", i),
                                AugApi = GetString(cd, "augApi", ""),
                                Name = GetString(cd, "name", ""),
                                Tier = GetString(cd, "tier", "B"),
                                Reason = GetString(cd, "reason", "")
                            });
                        }
                    }
                }
            }

            return snap;
        }

        public static void PostJsonFireAndForget(string url, string json) {
            ThreadPool.QueueUserWorkItem(delegate {
                try {
                    HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
                    req.Method = "POST";
                    req.ContentType = "application/json; charset=utf-8";
                    req.Timeout = 2500;
                    byte[] bytes = Encoding.UTF8.GetBytes(json ?? "{}");
                    req.ContentLength = bytes.Length;
                    using (Stream st = req.GetRequestStream()) {
                        st.Write(bytes, 0, bytes.Length);
                    }
                    using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse()) { }
                } catch { }
            });
        }

        private static int Clamp(int v, int min, int max) {
            if (v < min) return min;
            if (v > max) return max;
            return v;
        }

        private static Dictionary<string, object> GetDict(Dictionary<string, object> d, string key) {
            if (d == null || !d.ContainsKey(key)) return null;
            return d[key] as Dictionary<string, object>;
        }

        private static object[] GetArray(Dictionary<string, object> d, string key) {
            if (d == null || !d.ContainsKey(key)) return null;
            object v = d[key];
            if (v is object[]) return (object[])v;
            ArrayList al = v as ArrayList;
            if (al != null) return al.ToArray();
            return null;
        }

        private static string GetString(Dictionary<string, object> d, string key, string fallback) {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return fallback;
            return Convert.ToString(d[key]);
        }

        private static bool GetBool(Dictionary<string, object> d, string key, bool fallback) {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return fallback;
            try { return Convert.ToBoolean(d[key]); } catch { return fallback; }
        }

        private static int GetInt(Dictionary<string, object> d, string key, int fallback) {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return fallback;
            try { return Convert.ToInt32(Math.Round(Convert.ToDouble(d[key]))); } catch { return fallback; }
        }
    }
}
