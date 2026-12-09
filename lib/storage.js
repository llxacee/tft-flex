const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const IS_SERVERLESS = Boolean(process.env.NETLIFY || process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const LEGACY_DATA_DIR = path.join(__dirname, '..', 'data');

function resolveDataDir() {
  if (IS_SERVERLESS) {
    return path.join(os.tmpdir(), 'tft-flex-cache');
  }
  if (process.platform === 'win32') {
    const appDataBase = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appDataBase, 'TFT-FLEX', 'data');
  }
  return path.join(os.homedir(), '.tft-flex', 'data');
}

const DATA_DIR = resolveDataDir();
const CDRAGON_DIR = path.join(DATA_DIR, 'cdragon');
const ICONS_DIR = path.join(CDRAGON_DIR, 'icons');
const SCREENSHOTS_DIR = path.join(DATA_DIR, 'screenshots');

const FILES = {
  comps: path.join(DATA_DIR, 'user_comps.json'),
  tiers: path.join(DATA_DIR, 'user_tiers.json'),
  matches: path.join(DATA_DIR, 'user_matches.json'),
  mistakes: path.join(DATA_DIR, 'user_mistakes.json'),
  settings: path.join(DATA_DIR, 'user_settings.json'),
  secrets: path.join(DATA_DIR, 'secrets.json'),
  chatHistory: path.join(DATA_DIR, 'chat_history.json'),
  gameData: path.join(CDRAGON_DIR, 'parsed_game_data.json'),
  itemStats: path.join(CDRAGON_DIR, 'item_stats.json'),
  unitStats: path.join(CDRAGON_DIR, 'unit_stats.json'),
  patchReport: path.join(CDRAGON_DIR, 'patch_report.json'),
  challengerTrack: path.join(DATA_DIR, 'challenger_track.json'),
  matchCache: path.join(DATA_DIR, 'challenger_match_cache.json'),
};

const CHALLENGER_FALLBACK_FILE = path.join(__dirname, '..', 'public', 'fallback-data', 'challenger-track.json');
const MATCH_CACHE_MAX_AGE_MS = 7 * 24 * 3600 * 1000;
const MATCH_CACHE_MAX_ENTRIES = 1500;

const DEFAULT_ERROR_TAGS = [
  {
    id: 'e_early_roll',
    phase: 'Đầu game',
    label: 'Xả tiền quá sớm',
    mitigation: 'Chỉ roll trước 3-2 nếu đang chuỗi thua sâu cần ổn định cặp đôi ở vòng 2, tuyệt đối không đốt sạch lợi tức khi chưa đủ điều kiện chốt bài.',
  },
  {
    id: 'e_no_slam',
    phase: 'Đầu game',
    label: 'Không slam đồ sớm',
    mitigation: 'Ghép ngay món đa dụng (Giáp Lửa, Thú Tượng, Nỏ Sét, Cuồng Đao, Bùa Đỏ) trước vòng 2-5 để giữ máu và ép nhịp lobby.',
  },
  {
    id: 'e_bad_aug',
    phase: 'Đầu game',
    label: 'Chọn sai lõi',
    mitigation: 'Đọc kỹ mảnh đồ đang có và số nhà tranh bài trước khi chốt lõi ở 2-1; ưu tiên lõi kinh tế khi form yếu và lõi combat khi đã đủ khung.',
  },
  {
    id: 'e_weak_board',
    phase: 'Đầu game',
    label: 'Giữ máu quá yếu / không nâng khung',
    mitigation: 'Mua đủ tướng 1-2 vàng 2 sao giữ máu ở vòng 2, giữ cặp trên hàng chờ thay vì cố giữ mốc 10 vàng sớm mà mất quá nhiều máu.',
  },
  {
    id: 'e_late_roll',
    phase: 'Giữa game',
    label: 'Roll muộn so với tempo lobby',
    mitigation: 'Kiểm tra lượng máu và sức mạnh các nhà ở 3-2 và 4-1; nếu cả lobby xả tiền ở 4-1 thì phải roll ngay vòng đó để không hết tướng trong bể.',
  },
  {
    id: 'e_contested',
    phase: 'Giữa game',
    label: 'Cố chấp bài bị tranh',
    mitigation: 'Soi hết 7 nhà ở 3-2 và 4-1; nếu có từ 2 nhà trở lên trùng chủ lực mà chưa ra sớm thì xoay sang bài Anti-Meta hoặc chủ lực phụ dùng chung đồ.',
  },
  {
    id: 'e_late_pivot',
    phase: 'Giữa game',
    label: 'Chuyển bài quá trễ',
    mitigation: 'Chuẩn bị sẵn 1-2 phương án chuyển bài trước vòng 4-1 để khi roll không ra bài chính là xoay khung ngay trong 1 vòng.',
  },
  {
    id: 'e_eco_crash',
    phase: 'Giữa game',
    label: 'Kinh tế vỡ ở vòng 3',
    mitigation: 'Không mua tướng linh tinh làm rớt mốc 30-40-50 vàng ở vòng 3 trừ khi máu tụt xuống mức báo động.',
  },
  {
    id: 'e_bad_pos',
    phase: 'Cuối game',
    label: 'Xếp bài thua combat cuối',
    mitigation: '5 giây cuối mỗi vòng đấu luôn soi nhà đối thủ mạnh nhất để né khống chế diện rộng và đảo góc chủ lực.',
  },
  {
    id: 'e_no_scout',
    phase: 'Cuối game',
    label: 'Không scout nhà đối thủ',
    mitigation: 'Tập thói quen đảo màn hình soi 7 nhà giữa mỗi vòng chuẩn bị để biết nhà nào sắp lên cấp và đổi hướng xếp bài.',
  },
  {
    id: 'e_greedy_lvl',
    phase: 'Cuối game',
    label: 'Tham lên cấp thay vì roll ổn định',
    mitigation: 'Khi máu xuống dưới 35, ưu tiên roll nâng 2 sao toàn bộ khung trước khi nghĩ đến việc lên cấp 9.',
  },
  {
    id: 'e_wrong_items',
    phase: 'Cuối game',
    label: 'Chia đồ sai chủ lực',
    mitigation: 'Dồn đủ 3 món chuẩn cho 1 chủ lực chính và 1 chống chịu chính thay vì rải mỗi tướng 1 món lẻ.',
  },
  {
    id: 'e_tilt_roll',
    phase: 'Tâm lý',
    label: 'Cay cú xả cạn tiền (Tilt roll)',
    mitigation: 'Sau một pha thua đau hoặc bị cướp tướng, hít thở 5 giây và giữ đúng kế hoạch mốc vàng, tuyệt đối không bấm roll vô thức.',
  },
  {
    id: 'e_unfocused',
    phase: 'Tâm lý',
    label: 'Mất tập trung / quên đổi vị trí',
    mitigation: 'Tắt thông báo gây xao nhãng khi vào top 4, chỉ tập trung quan sát vị trí các nhà còn lại ở những vòng quyết định.',
  },
  {
    id: 'e_autopilot',
    phase: 'Tâm lý',
    label: 'Đánh theo cảm tính thay vì đọc lobby',
    mitigation: 'Mỗi đầu vòng quái tự hỏi 2 câu: Mình đang mạnh hay yếu hơn lobby? Cần giữ tiền hay đẩy cấp?',
  },
];

let migrationChecked = false;

const PERSONAL_DATA_FILES = [
  'user_comps.json',
  'user_tiers.json',
  'user_matches.json',
  'user_mistakes.json',
  'user_settings.json',
  'secrets.json',
  'chat_history.json',
  'hud_state.json',
];

function hasAnyFilesInDir(dirPath) {
  try {
    if (!fs.existsSync(dirPath)) return false;
    const entries = fs.readdirSync(dirPath);
    return entries.some((name) => name !== '.gitkeep' && !name.endsWith('.log'));
  } catch {
    return false;
  }
}

function hasPersonalData(dirPath) {
  try {
    if (!fs.existsSync(dirPath)) return false;
    for (const file of PERSONAL_DATA_FILES) {
      if (fs.existsSync(path.join(dirPath, file))) return true;
    }
    if (hasAnyFilesInDir(path.join(dirPath, 'screenshots'))) return true;
    return false;
  } catch {
    return false;
  }
}

function copyDirMissingOnly(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === '.gitkeep' || entry.name.endsWith('.log')) continue;
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirMissingOnly(srcPath, destPath);
    } else if (entry.isFile()) {
      if (!fs.existsSync(destPath)) {
        try {
          fs.copyFileSync(srcPath, destPath);
        } catch {}
      }
    }
  }
}

function migrateLegacyDataIfNeeded() {
  if (migrationChecked) return;
  migrationChecked = true;
  if (IS_SERVERLESS) return;
  try {
    if (path.resolve(LEGACY_DATA_DIR) === path.resolve(DATA_DIR)) return;
    if (!fs.existsSync(LEGACY_DATA_DIR)) return;
    if (hasPersonalData(DATA_DIR)) return;

    const legacyHasData =
      hasPersonalData(LEGACY_DATA_DIR) ||
      fs.existsSync(path.join(LEGACY_DATA_DIR, 'cdragon', 'parsed_game_data.json'));
    if (!legacyHasData) return;

    copyDirMissingOnly(LEGACY_DATA_DIR, DATA_DIR);
    console.log(`[TFT FLEX] Da tu dong chuyen du lieu ca nhan sang: ${DATA_DIR}`);
  } catch (err) {
    console.error('[TFT FLEX] Khong the chuyen du lieu cu:', err?.message || err);
  }
}

function ensureDirs() {
  migrateLegacyDataIfNeeded();
  for (const dir of [DATA_DIR, CDRAGON_DIR, ICONS_DIR, SCREENSHOTS_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function readJson(filePath, fallback) {
  ensureDirs();
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJson(filePath, data) {
  ensureDirs();
  const content = JSON.stringify(data, null, 2);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, content, 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
    fs.writeFileSync(filePath, content, 'utf8');
  }
}

function getComps() {
  return readJson(FILES.comps, []);
}

function saveComps(comps) {
  writeJson(FILES.comps, Array.isArray(comps) ? comps : []);
}

function getTiers() {
  const raw = readJson(FILES.tiers, {});
  return {
    champions: raw.champions || {},
    items: raw.items || {},
    augments: raw.augments || {},
    emblems: raw.emblems || {},
    artifacts: raw.artifacts || {},
  };
}

function saveTiers(tiers) {
  writeJson(FILES.tiers, {
    champions: tiers.champions || {},
    items: tiers.items || {},
    augments: tiers.augments || {},
    emblems: tiers.emblems || {},
    artifacts: tiers.artifacts || {},
  });
}

function getMatches() {
  return readJson(FILES.matches, []);
}

function saveMatches(matches) {
  writeJson(FILES.matches, Array.isArray(matches) ? matches : []);
}

function getMistakes() {
  const data = readJson(FILES.mistakes, null);
  if (!data || !Array.isArray(data.errorTags) || data.errorTags.length === 0) {
    const initial = {
      errorTags: DEFAULT_ERROR_TAGS,
      pinnedRules: [
        'Luôn soi đủ 7 nhà ở 3-2 và 4-1 trước khi chốt bài.',
        'Đừng giữ 50 vàng nếu đang mất máu quá nhanh ở vòng 3.',
      ],
    };
    writeJson(FILES.mistakes, initial);
    return initial;
  }
  return {
    errorTags: data.errorTags,
    pinnedRules: Array.isArray(data.pinnedRules) ? data.pinnedRules : [],
  };
}

function saveMistakes(mistakes) {
  writeJson(FILES.mistakes, {
    errorTags: Array.isArray(mistakes.errorTags) ? mistakes.errorTags : DEFAULT_ERROR_TAGS,
    pinnedRules: Array.isArray(mistakes.pinnedRules) ? mistakes.pinnedRules : [],
  });
}

function getSettings() {
  const raw = readJson(FILES.settings, {});
  return {
    samplesDismissed: Boolean(raw.samplesDismissed),
    preferredModel: raw.preferredModel || '',
    riotId: raw.riotId || '',
    riotRegion: raw.riotRegion || 'VN2',
    riotProfile: raw.riotProfile || null,
    autoLaunchEnabled: Boolean(raw.autoLaunchEnabled),
    autoLaunchTrigger: raw.autoLaunchTrigger === 'match' ? 'match' : 'client',
    autoLaunchTarget: raw.autoLaunchTarget === 'app' ? 'app' : 'hud',
  };
}

function saveSettings(settings) {
  const current = getSettings();
  writeJson(FILES.settings, { ...current, ...settings });
}

function parseApiKeyList(input) {
  let rawItems = [];
  if (Array.isArray(input)) {
    rawItems = input;
  } else if (typeof input === 'string') {
    rawItems = input.split(/[\r\n,;]+/);
  }
  const seen = new Set();
  const out = [];
  for (const item of rawItems) {
    const clean = String(item || '').trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

function getSecrets() {
  const raw = readJson(FILES.secrets, { geminiApiKey: '', geminiApiKeys: [], activeGeminiKeyIndex: 0, riotApiKey: '' });
  const keys = Array.isArray(raw.geminiApiKeys) && raw.geminiApiKeys.length
    ? parseApiKeyList(raw.geminiApiKeys)
    : parseApiKeyList(raw.geminiApiKey || '');
  let activeIdx = Number.isInteger(raw.activeGeminiKeyIndex) ? raw.activeGeminiKeyIndex : 0;
  if (keys.length === 0) activeIdx = 0;
  else if (activeIdx < 0 || activeIdx >= keys.length) activeIdx = 0;

  return {
    geminiApiKey: keys[activeIdx] || '',
    geminiApiKeys: keys,
    activeGeminiKeyIndex: activeIdx,
    riotApiKey: String(raw.riotApiKey || '').trim(),
  };
}

function saveSecrets(secrets) {
  const current = getSecrets();
  let nextKeys = current.geminiApiKeys;
  let nextActiveIdx = current.activeGeminiKeyIndex;

  if (secrets.geminiApiKeys !== undefined) {
    nextKeys = parseApiKeyList(secrets.geminiApiKeys);
    nextActiveIdx = 0;
  } else if (typeof secrets.geminiApiKey === 'string') {
    nextKeys = parseApiKeyList(secrets.geminiApiKey);
    nextActiveIdx = 0;
  }

  if (Number.isInteger(secrets.activeGeminiKeyIndex) && nextKeys.length > 0) {
    nextActiveIdx = ((secrets.activeGeminiKeyIndex % nextKeys.length) + nextKeys.length) % nextKeys.length;
  } else if (nextKeys.length === 0) {
    nextActiveIdx = 0;
  } else if (nextActiveIdx >= nextKeys.length) {
    nextActiveIdx = 0;
  }

  const nextRiotKey =
    typeof secrets.riotApiKey === 'string' ? secrets.riotApiKey.trim() : current.riotApiKey;

  const next = {
    geminiApiKey: nextKeys[nextActiveIdx] || '',
    geminiApiKeys: nextKeys,
    activeGeminiKeyIndex: nextActiveIdx,
    riotApiKey: nextRiotKey,
  };
  writeJson(FILES.secrets, next);
  return next;
}

function maskApiKey(key) {
  if (!key || typeof key !== 'string') return '';
  const trimmed = key.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••••••••••${trimmed.slice(-4)}`;
}

function buildPublicGeminiKeyInfo(secrets) {
  const s = secrets || getSecrets();
  const keys = Array.isArray(s.geminiApiKeys) ? s.geminiApiKeys : parseApiKeyList(s.geminiApiKey || '');
  const activeIdx = keys.length > 0 ? Math.min(Math.max(0, Number(s.activeGeminiKeyIndex) || 0), keys.length - 1) : 0;
  return {
    hasGeminiKey: keys.length > 0,
    geminiKeyCount: keys.length,
    activeGeminiKeyIndex: activeIdx,
    maskedGeminiKey: keys[activeIdx] ? maskApiKey(keys[activeIdx]) : '',
    maskedGeminiKeys: keys.map((k) => maskApiKey(k)),
  };
}

function getChatHistory() {
  const raw = readJson(FILES.chatHistory, { messages: [], updatedAt: null });
  const messages = Array.isArray(raw?.messages)
    ? raw.messages
        .filter((m) => m && (m.role === 'user' || m.role === 'model') && typeof m.text === 'string' && m.text.trim())
        .slice(-80)
    : [];
  return {
    messages,
    updatedAt: raw?.updatedAt || null,
  };
}

function saveChatHistory(data) {
  const messages = Array.isArray(data?.messages) ? data.messages.slice(-80) : [];
  const next = {
    messages,
    updatedAt: new Date().toISOString(),
  };
  writeJson(FILES.chatHistory, next);
  return next;
}

function clearChatHistory() {
  const next = { messages: [], updatedAt: new Date().toISOString() };
  writeJson(FILES.chatHistory, next);
  return next;
}

function getGameData() {
  return readJson(FILES.gameData, null);
}

function saveGameData(data) {
  writeJson(FILES.gameData, data);
}

function getItemStats() {
  return readJson(FILES.itemStats, null);
}

function saveItemStats(data) {
  writeJson(FILES.itemStats, data);
}

function getUnitStats() {
  return readJson(FILES.unitStats, null);
}

function saveUnitStats(data) {
  writeJson(FILES.unitStats, data);
}

function getPatchReport() {
  return readJson(FILES.patchReport, null);
}

function savePatchReport(data) {
  writeJson(FILES.patchReport, data);
}

function getDefaultChallengerTrack() {
  return {
    updatedAt: null,
    patch: '',
    radarByRegion: {},
    watchlist: [],
    puuidToRiotId: {},
    keyStatus: {
      status: 'unknown',
      message: '',
      lastCheckedAt: null,
      retryAfterSec: 0,
    },
  };
}

function getChallengerTrack() {
  const raw = readJson(FILES.challengerTrack, null);
  const def = getDefaultChallengerTrack();
  if (!raw || typeof raw !== 'object') return def;
  return {
    updatedAt: raw.updatedAt || null,
    patch: typeof raw.patch === 'string' ? raw.patch : '',
    radarByRegion: raw.radarByRegion && typeof raw.radarByRegion === 'object' ? raw.radarByRegion : {},
    watchlist: Array.isArray(raw.watchlist) ? raw.watchlist : [],
    puuidToRiotId: raw.puuidToRiotId && typeof raw.puuidToRiotId === 'object' ? raw.puuidToRiotId : {},
    keyStatus:
      raw.keyStatus && typeof raw.keyStatus === 'object'
        ? {
            status: raw.keyStatus.status || 'unknown',
            message: raw.keyStatus.message || '',
            lastCheckedAt: raw.keyStatus.lastCheckedAt || null,
            retryAfterSec: Number(raw.keyStatus.retryAfterSec) || 0,
          }
        : def.keyStatus,
  };
}

function saveChallengerTrack(data) {
  const current = getChallengerTrack();
  const next = {
    updatedAt: data?.updatedAt !== undefined ? data.updatedAt : new Date().toISOString(),
    patch: typeof data?.patch === 'string' ? data.patch : current.patch,
    radarByRegion:
      data?.radarByRegion && typeof data.radarByRegion === 'object' ? data.radarByRegion : current.radarByRegion,
    watchlist: Array.isArray(data?.watchlist) ? data.watchlist : current.watchlist,
    puuidToRiotId:
      data?.puuidToRiotId && typeof data.puuidToRiotId === 'object' ? data.puuidToRiotId : current.puuidToRiotId,
    keyStatus:
      data?.keyStatus && typeof data.keyStatus === 'object'
        ? {
            status: data.keyStatus.status || 'unknown',
            message: data.keyStatus.message || '',
            lastCheckedAt: data.keyStatus.lastCheckedAt || null,
            retryAfterSec: Number(data.keyStatus.retryAfterSec) || 0,
          }
        : current.keyStatus,
  };
  writeJson(FILES.challengerTrack, next);
  return next;
}

function resolveMatchTimestampMs(entry) {
  if (!entry || typeof entry !== 'object') return 0;
  const gd = entry.gameDatetime ?? entry.game_datetime ?? entry.cachedAt ?? 0;
  if (typeof gd === 'number' && Number.isFinite(gd)) return gd;
  const parsed = Date.parse(String(gd));
  return Number.isFinite(parsed) ? parsed : 0;
}

function pruneMatchCacheMap(rawMatches) {
  const source = rawMatches && typeof rawMatches === 'object' ? rawMatches : {};
  const cutoff = Date.now() - MATCH_CACHE_MAX_AGE_MS;
  const entries = [];
  for (const [matchId, val] of Object.entries(source)) {
    if (!matchId || !val || typeof val !== 'object') continue;
    const ts = resolveMatchTimestampMs(val);
    if (ts > 0 && ts < cutoff) continue;
    entries.push([matchId, val, ts]);
  }
  entries.sort((a, b) => b[2] - a[2]);
  const kept = entries.slice(0, MATCH_CACHE_MAX_ENTRIES);
  const out = {};
  for (const [matchId, val] of kept) {
    out[matchId] = val;
  }
  return out;
}

function getMatchCache() {
  const raw = readJson(FILES.matchCache, null);
  if (!raw || typeof raw !== 'object') {
    return { updatedAt: null, matches: {} };
  }
  const rawMatches = raw.matches && typeof raw.matches === 'object' ? raw.matches : raw;
  const cleaned = {};
  for (const [k, v] of Object.entries(rawMatches)) {
    if (k === 'updatedAt' || k === 'matches') continue;
    if (v && typeof v === 'object') cleaned[k] = v;
  }
  return {
    updatedAt: raw.updatedAt || null,
    matches: cleaned,
  };
}

function saveMatchCache(cache) {
  const rawMatches =
    cache && typeof cache === 'object' && cache.matches && typeof cache.matches === 'object'
      ? cache.matches
      : cache;
  const pruned = pruneMatchCacheMap(rawMatches);
  const next = {
    updatedAt: new Date().toISOString(),
    matches: pruned,
  };
  writeJson(FILES.matchCache, next);
  return next;
}

function exportChallengerFallback(data) {
  if (IS_SERVERLESS) return false;
  const source = data && typeof data === 'object' ? data : getChallengerTrack();
  const snapshot = {
    updatedAt: source.updatedAt || new Date().toISOString(),
    patch: typeof source.patch === 'string' ? source.patch : '',
    radarByRegion:
      source.radarByRegion && typeof source.radarByRegion === 'object' ? source.radarByRegion : {},
    watchlist: Array.isArray(source.watchlist) ? source.watchlist : [],
  };
  fs.mkdirSync(path.dirname(CHALLENGER_FALLBACK_FILE), { recursive: true });
  writeJson(CHALLENGER_FALLBACK_FILE, snapshot);
  return true;
}

function saveScreenshot(dataUrl) {
  ensureDirs();
  if (typeof dataUrl !== 'string') {
    throw new Error('Dữ liệu ảnh không hợp lệ.');
  }
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    throw new Error('Chỉ hỗ trợ ảnh PNG, JPG hoặc WEBP.');
  }
  const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 10 * 1024 * 1024) {
    throw new Error('Ảnh quá lớn (tối đa 10MB).');
  }
  const filename = `shot_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(SCREENSHOTS_DIR, filename), buffer);
  return {
    filename,
    url: `/api/screenshots/${filename}`,
  };
}

function getScreenshotPath(filename) {
  if (!filename || typeof filename !== 'string') return null;
  const safe = path.basename(filename);
  if (safe !== filename || !/^shot_[a-zA-Z0-9_]+\.(png|jpg|webp)$/i.test(safe)) {
    return null;
  }
  const full = path.join(SCREENSHOTS_DIR, safe);
  return fs.existsSync(full) ? full : null;
}

function readScreenshotAsBase64(filename) {
  const full = getScreenshotPath(filename);
  if (!full) return null;
  const ext = path.extname(full).toLowerCase();
  const mimeType = ext === '.jpg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
  const data = fs.readFileSync(full).toString('base64');
  return { mimeType, data };
}

module.exports = {
  DATA_DIR,
  CDRAGON_DIR,
  ICONS_DIR,
  SCREENSHOTS_DIR,
  DEFAULT_ERROR_TAGS,
  ensureDirs,
  getComps,
  saveComps,
  getTiers,
  saveTiers,
  getMatches,
  saveMatches,
  getMistakes,
  saveMistakes,
  getSettings,
  saveSettings,
  getSecrets,
  saveSecrets,
  parseApiKeyList,
  maskApiKey,
  buildPublicGeminiKeyInfo,
  getChatHistory,
  saveChatHistory,
  clearChatHistory,
  getGameData,
  saveGameData,
  getItemStats,
  saveItemStats,
  getUnitStats,
  saveUnitStats,
  getPatchReport,
  savePatchReport,
  getChallengerTrack,
  saveChallengerTrack,
  getMatchCache,
  saveMatchCache,
  exportChallengerFallback,
  saveScreenshot,
  getScreenshotPath,
  readScreenshotAsBase64,
};
