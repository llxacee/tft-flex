const fs = require('fs');
const os = require('os');
const path = require('path');

const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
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
const FILES = {
  comps: path.join(DATA_DIR, 'user_comps.json'),
  settings: path.join(DATA_DIR, 'user_settings.json'),
  secrets: path.join(DATA_DIR, 'secrets.json'),
  chatHistory: path.join(DATA_DIR, 'chat_history.json'),
  gameData: path.join(CDRAGON_DIR, 'parsed_game_data.json'),
  itemStats: path.join(CDRAGON_DIR, 'item_stats.json'),
  unitStats: path.join(CDRAGON_DIR, 'unit_stats.json'),
  patchReport: path.join(CDRAGON_DIR, 'patch_report.json'),
  challengerTrack: path.join(DATA_DIR, 'challenger_track.json'),
};

const CHALLENGER_FALLBACK_FILE = path.join(__dirname, '..', 'public', 'fallback-data', 'challenger-track.json');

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
  for (const dir of [DATA_DIR, CDRAGON_DIR, ICONS_DIR]) {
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

function getSettings() {
  const raw = readJson(FILES.settings, {});
  return {
    samplesDismissed: Boolean(raw.samplesDismissed),
    preferredModel: raw.preferredModel || '',
    aiChatEnabled: Boolean(raw.aiChatEnabled),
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
  const raw = readJson(FILES.secrets, { geminiApiKey: '', geminiApiKeys: [], activeGeminiKeyIndex: 0 });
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

  const next = {
    geminiApiKey: nextKeys[nextActiveIdx] || '',
    geminiApiKeys: nextKeys,
    activeGeminiKeyIndex: nextActiveIdx,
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
    source: 'MetaTFT Public API',
    radarByRegion: {},
    augmentTiers: [],
    watchlist: [],
  };
}

function getChallengerTrack() {
  const raw = readJson(FILES.challengerTrack, null);
  const def = getDefaultChallengerTrack();
  if (!raw || typeof raw !== 'object') return def;
  return {
    updatedAt: raw.updatedAt || null,
    patch: typeof raw.patch === 'string' ? raw.patch : '',
    source: typeof raw.source === 'string' ? raw.source : 'MetaTFT Public API',
    radarByRegion: raw.radarByRegion && typeof raw.radarByRegion === 'object' ? raw.radarByRegion : {},
    augmentTiers: Array.isArray(raw.augmentTiers) ? raw.augmentTiers : [],
    watchlist: Array.isArray(raw.watchlist) ? raw.watchlist : [],
  };
}

function saveChallengerTrack(data) {
  const current = getChallengerTrack();
  const next = {
    updatedAt: data?.updatedAt !== undefined ? data.updatedAt : new Date().toISOString(),
    patch: typeof data?.patch === 'string' ? data.patch : current.patch,
    source: typeof data?.source === 'string' ? data.source : current.source,
    radarByRegion:
      data?.radarByRegion && typeof data.radarByRegion === 'object' ? data.radarByRegion : current.radarByRegion,
    augmentTiers: Array.isArray(data?.augmentTiers) ? data.augmentTiers : current.augmentTiers,
    watchlist: Array.isArray(data?.watchlist) ? data.watchlist : current.watchlist,
  };
  writeJson(FILES.challengerTrack, next);
  return next;
}

function exportChallengerFallback(data) {
  if (IS_SERVERLESS) return false;
  const source = data && typeof data === 'object' ? data : getChallengerTrack();
  const snapshot = {
    updatedAt: source.updatedAt || new Date().toISOString(),
    patch: typeof source.patch === 'string' ? source.patch : '',
    source: typeof source.source === 'string' ? source.source : 'MetaTFT Public API',
    radarByRegion:
      source.radarByRegion && typeof source.radarByRegion === 'object' ? source.radarByRegion : {},
    augmentTiers: Array.isArray(source.augmentTiers) ? source.augmentTiers : [],
    watchlist: Array.isArray(source.watchlist) ? source.watchlist : [],
  };
  fs.mkdirSync(path.dirname(CHALLENGER_FALLBACK_FILE), { recursive: true });
  writeJson(CHALLENGER_FALLBACK_FILE, snapshot);
  return true;
}

module.exports = {
  DATA_DIR,
  CDRAGON_DIR,
  ICONS_DIR,
  ensureDirs,
  getComps,
  saveComps,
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
  exportChallengerFallback,
};
