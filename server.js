const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const storage = require('./lib/storage');
const cdragon = require('./lib/cdragon');
const { readFallbackJson, readFallbackMetaComps } = require('./lib/fallbackLoader');
const gemini = require('./lib/gemini');
const traitSolver = require('./lib/traitSolver');
const metaSync = require('./lib/metaSync');
const riotApi = require('./lib/riotApi');
const itemStats = require('./lib/itemStats');
const unitStats = require('./lib/unitStats');
const qrSvg = require('./lib/qrSvg');
const patchAnalysis = require('./lib/patchAnalysis');
const appUpdater = require('./lib/appUpdater');
const challengerTrack = require('./lib/challengerTrack');
const liveState = require('./lib/liveState');
const iconIndexer = require('./lib/iconIndexer');

const challengerScanJob = {
  running: false,
  region: '',
  progress: null,
  lastError: '',
  startedAt: null,
  finishedAt: null,
};

const PORT = Number(process.env.PORT) || 3847;
const HOST = '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const HUD_STATE_PATH = liveState.HUD_STATE_PATH;
const SERVER_STARTED_AT_MS = Date.now();
let fallbackGameDataCache = null;
let fallbackItemStatsCache = null;
let fallbackLootTablesCache = null;

function getLiveContext() {
  let comps = storage.getComps();
  if (!Array.isArray(comps) || comps.length === 0) {
    comps = readFallbackMetaComps();
  }
  let gameData = storage.getGameData();
  if (!gameData || !gameData.synced) {
    if (!fallbackGameDataCache) {
      fallbackGameDataCache = readFallbackJson('game-data.json', {});
    }
    gameData = fallbackGameDataCache || {};
  }
  let cachedItemStats = storage.getItemStats();
  if (!cachedItemStats || !cachedItemStats.synced) {
    if (!fallbackItemStatsCache) {
      fallbackItemStatsCache = readFallbackJson('item-stats.json', null);
    }
    cachedItemStats = fallbackItemStatsCache;
  }
  return { comps, gameData, itemStats: cachedItemStats, lootTables: getLootTablesData() };
}

function getLootTablesData() {
  if (!fallbackLootTablesCache) {
    fallbackLootTablesCache = readFallbackJson('loot-tables.json', {
      setNumber: null,
      setName: 'TFT',
      patch: '',
      tables: [],
    });
  }
  return fallbackLootTablesCache;
}

function buildAndBroadcastLive() {
  const snapshot = liveState.buildSnapshot(getLiveContext());
  liveState.broadcast('live_update', snapshot);
  return snapshot;
}

function getLanInfo() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const [ifaceName, list] of Object.entries(nets)) {
    for (const info of list || []) {
      if (info.family !== 'IPv4' || info.internal) continue;
      const addr = info.address;
      const isVirtual = /vEthernet|WSL|VirtualBox|VMware|Hyper-V|Docker|Loopback|Tailscale/i.test(ifaceName);
      const isPrivate =
        addr.startsWith('192.168.') ||
        addr.startsWith('10.') ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(addr);
      let score = 0;
      if (!isVirtual) score += 100;
      if (isPrivate) score += 50;
      if (/Wi-?Fi|WLAN|Ethernet/i.test(ifaceName)) score += 20;
      candidates.push({ ifaceName, address: addr, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const primaryIp = candidates[0]?.address || '';
  const lanUrl = primaryIp ? `http://${primaryIp}:${PORT}` : '';
  let qr = '';
  if (lanUrl) {
    try {
      qr = qrSvg.renderQrSvg(lanUrl, 176);
    } catch {
      qr = '';
    }
  }
  return {
    lanIp: primaryIp,
    lanUrl,
    allLanUrls: candidates.map((c) => `http://${c.address}:${PORT}`),
    qrSvg: qr,
  };
}

function readHudState() {
  return liveState.readHudState();
}

function writeHudState(patch) {
  return liveState.writeHudState(patch);
}

function findAppBrowserExe() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ];
  return candidates.find((p) => fs.existsSync(p)) || '';
}

function launchOverlayStackIfAvailable({ showHud = true } = {}) {
  if (process.platform !== 'win32') return false;
  const overlayHostExe = path.join(__dirname, 'lib', 'TftOverlayHost.exe');
  if (!fs.existsSync(overlayHostExe)) return false;

  try {
    const probe = spawnSync(overlayHostExe, ['--check'], { windowsHide: true, timeout: 2500 });
    if (probe.status !== 0) return false;
  } catch {
    return false;
  }

  writeHudState({});
  const hostProc = spawn(overlayHostExe, showHud ? ['--show-hud'] : [], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  hostProc.unref();

  const visionExe = path.join(__dirname, 'lib', 'TftVisionEngine.exe');
  if (fs.existsSync(visionExe)) {
    try {
      const visionProc = spawn(visionExe, [], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      visionProc.unref();
    } catch {}
  }
  return true;
}

function launchMiniHudWindow({ showHud = true } = {}) {
  if (process.platform !== 'win32') {
    throw new Error('Tính năng tự mở cửa sổ nổi chỉ hỗ trợ trên Windows.');
  }
  if (launchOverlayStackIfAvailable({ showHud })) {
    return { mode: 'overlay-v2' };
  }
  const browserExe = findAppBrowserExe();
  if (!browserExe) {
    throw new Error('Không tìm thấy trình duyệt Edge hoặc Chrome trên máy để mở cửa sổ nổi.');
  }
  const hudUrl = `http://127.0.0.1:${PORT}/?hud=1`;
  const hudProfile = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'TFT_Tryhard_HUD_Profile');
  writeHudState({});

  const nativeHelper = path.join(__dirname, 'lib', 'TftHudHelper.exe');
  const helperScript = path.join(__dirname, 'lib', 'overlayHelper.ps1');
  let reusedExisting = false;
  if (fs.existsSync(nativeHelper)) {
    try {
      const probe = spawnSync(nativeHelper, ['--show-existing'], { windowsHide: true, timeout: 1500 });
      reusedExisting = probe.status === 0;
    } catch {}
  }

  if (!reusedExisting && showHud) {
    const browserProc = spawn(
      browserExe,
      [`--app=${hudUrl}`, `--user-data-dir=${hudProfile}`, '--window-size=1080,640'],
      { detached: true, stdio: 'ignore' }
    );
    browserProc.unref();
  }

  if (fs.existsSync(nativeHelper)) {
    const hudProc = spawn(nativeHelper, [], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    hudProc.unref();
  } else if (fs.existsSync(helperScript)) {
    const psProc = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', helperScript, '-StateFile', HUD_STATE_PATH],
      { detached: true, stdio: 'ignore', windowsHide: true }
    );
    psProc.unref();
  }
  return { mode: 'mini-hud-fallback' };
}

function syncAutoLaunchWatcher(settings) {
  if (process.platform !== 'win32') return;
  const watcherExe = path.join(__dirname, 'lib', 'TftGameWatcher.exe');
  if (!fs.existsSync(watcherExe)) return;
  if (settings.autoLaunchEnabled) {
    try {
      spawnSync(watcherExe, ['--install-startup'], { windowsHide: true, timeout: 3000 });
    } catch {}
    try {
      const proc = spawn(watcherExe, [], { detached: true, stdio: 'ignore', windowsHide: true });
      proc.unref();
    } catch {}
  } else {
    try {
      spawnSync(watcherExe, ['--remove-startup'], { windowsHide: true, timeout: 3000 });
    } catch {}
    try {
      spawnSync(watcherExe, ['--stop'], { windowsHide: true, timeout: 3000 });
    } catch {}
  }
}

function resolveGeminiAuth(body, secrets) {
  const hasBodyKeys =
    (Array.isArray(body?.geminiApiKeys) && body.geminiApiKeys.length > 0) ||
    (typeof body?.geminiApiKey === 'string' && body.geminiApiKey.trim().length > 0);
  if (body?.webStateless) {
    const keys = storage.parseApiKeyList(
      Array.isArray(body.geminiApiKeys) && body.geminiApiKeys.length ? body.geminiApiKeys : body.geminiApiKey || ''
    );
    const activeKeyIndex = Number.isInteger(body.activeGeminiKeyIndex) ? body.activeGeminiKeyIndex : 0;
    return { apiKeys: keys, activeKeyIndex, isCustomOverride: true };
  }
  if (hasBodyKeys) {
    const keys = storage.parseApiKeyList(
      Array.isArray(body.geminiApiKeys) && body.geminiApiKeys.length ? body.geminiApiKeys : body.geminiApiKey || ''
    );
    return { apiKeys: keys, activeKeyIndex: 0, isCustomOverride: true };
  }
  return {
    apiKeys: secrets.geminiApiKeys || [],
    activeKeyIndex: secrets.activeGeminiKeyIndex || 0,
    isCustomOverride: false,
  };
}

function persistRotatedKeyIndex(result, secrets, isCustomOverride, isWebStateless) {
  if (isWebStateless || isCustomOverride) return;
  if (Number.isInteger(result?.usedKeyIndex) && result.usedKeyIndex !== secrets.activeGeminiKeyIndex) {
    storage.saveSecrets({ activeGeminiKeyIndex: result.usedKeyIndex });
  }
}

function buildPublicSettingsResponse(settings, secrets) {
  return {
    ...settings,
    ...storage.buildPublicGeminiKeyInfo(secrets),
    hasRiotKey: Boolean(secrets.riotApiKey && secrets.riotApiKey.trim()),
    maskedRiotKey: storage.maskApiKey(secrets.riotApiKey),
  };
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, maxBytes = 15 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Dữ liệu gửi lên vượt quá giới hạn cho phép.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Định dạng dữ liệu không hợp lệ.'));
      }
    });
    req.on('error', reject);
  });
}

async function ensureSamplesIfNeeded(gameData) {
  const settings = storage.getSettings();
  const comps = storage.getComps();
  if (settings.samplesDismissed || !gameData?.champions?.length) {
    return comps;
  }
  const validChampIds = new Set(gameData.champions.map((c) => c.apiName));
  const hasPlannerCodes = gameData.champions.some((c) => Boolean(c.plannerCode));
  const needsLiveUpgrade =
    comps.length === 0 ||
    comps.every((c) => c.isSample && !c.isMetaSynced) ||
    comps.some((c) => c.isSample && (c.board || []).some((u) => !validChampIds.has(u.championApiName))) ||
    (hasPlannerCodes && comps.some((c) => c.isMetaSynced && !c.teamPlannerCode)) ||
    comps.some((c) => c.isMetaSynced && (!c.powerCondition || !Array.isArray(c.rerollTargets)));

  if (!needsLiveUpgrade) {
    return comps;
  }

  const userComps = comps.filter((c) => !c.isSample && !c.isMetaSynced);
  let freshMeta = [];
  try {
    freshMeta = await metaSync.fetchLiveMetaComps(gameData);
  } catch {
    freshMeta = readFallbackMetaComps();
  }
  const userIds = new Set(userComps.map((c) => c.id));
  const merged = [...userComps, ...freshMeta.filter((c) => !userIds.has(c.id))];
  storage.saveComps(merged);
  return merged;
}

async function ensureItemStats(gameData, force = false) {
  if (!gameData || !gameData.synced) {
    return { synced: false, items: [] };
  }
  const cached = storage.getItemStats();
  const expectedSet = gameData.setMutator || `TFTSet${gameData.setNumber || 19}`;
  const isFresh =
    cached?.synced &&
    Array.isArray(cached.items) &&
    cached.items.length > 0 &&
    cached.setMutator === expectedSet &&
    cached.fetchedAt &&
    Date.now() - new Date(cached.fetchedAt).getTime() < 6 * 3600 * 1000;

  if (!force && isFresh) {
    return cached;
  }

  try {
    const fresh = await itemStats.fetchLiveItemStats(gameData);
    storage.saveItemStats(fresh);
    return fresh;
  } catch (err) {
    if (!force && cached?.synced) {
      return cached;
    }
    if (force) throw err;
    return { synced: false, items: [] };
  }
}

const unitDetailCache = new Map();

async function ensureUnitStats(gameData, force = false) {
  if (!gameData || !gameData.synced) {
    return { synced: false, units: [] };
  }
  const cached = storage.getUnitStats();
  const expectedSet = gameData.setMutator || `TFTSet${gameData.setNumber || 19}`;
  const isFresh =
    cached?.synced &&
    Array.isArray(cached.units) &&
    cached.units.length > 0 &&
    cached.setMutator === expectedSet &&
    cached.fetchedAt &&
    Date.now() - new Date(cached.fetchedAt).getTime() < 6 * 3600 * 1000;

  if (!force && isFresh) {
    return cached;
  }

  try {
    const fresh = await unitStats.fetchLiveUnitStats(gameData);
    storage.saveUnitStats(fresh);
    return fresh;
  } catch (err) {
    if (!force && cached?.synced) {
      return cached;
    }
    if (force) throw err;
    return { synced: false, units: [] };
  }
}

async function getUnitDetailCached(gameData, unitApiName, force = false) {
  if (!gameData || !gameData.synced) {
    throw new Error('Chưa có dữ liệu game. Vui lòng cập nhật phiên bản mới trước.');
  }
  const expectedSet = gameData.setMutator || `TFTSet${gameData.setNumber || 19}`;
  const key = `${expectedSet}|${unitApiName}`;
  const entry = unitDetailCache.get(key);
  if (!force && entry && Date.now() - entry.at < 6 * 3600 * 1000) {
    return entry.data;
  }
  const detail = await unitStats.fetchLiveUnitDetail(gameData, unitApiName);
  unitDetailCache.set(key, { at: Date.now(), data: detail });
  return detail;
}

async function ensurePatchReport(gameData, force = false) {
  if (!gameData || !gameData.synced) {
    return { synced: false };
  }
  const cached = storage.getPatchReport();
  const expectedSet = gameData.setMutator || `TFTSet${gameData.setNumber || 19}`;
  const isFresh =
    cached?.synced &&
    cached.setMutator === expectedSet &&
    cached.fetchedAt &&
    Date.now() - new Date(cached.fetchedAt).getTime() < 6 * 3600 * 1000;

  if (!force && isFresh) {
    return cached;
  }

  try {
    const fresh = await patchAnalysis.buildLivePatchReport(gameData, storage.getComps());
    if (cached?.aiSummary && cached.patchNotes?.title === fresh.patchNotes?.title) {
      fresh.aiSummary = cached.aiSummary;
      fresh.aiUpdatedAt = cached.aiUpdatedAt || null;
    }
    storage.savePatchReport(fresh);
    return fresh;
  } catch (err) {
    if (!force && cached?.synced) return cached;
    if (force) throw err;
    return { synced: false };
  }
}

const AUTO_REFRESH_TTL_MS = 6 * 3600 * 1000;
const AUTO_CHECK_COOLDOWN_MS = 30 * 60 * 1000;
let lastAutoCheckAt = 0;
let autoUpdateInFlight = null;

async function refreshMetaCompsIfNeeded(gameData, force = false) {
  const settings = storage.getSettings();
  const comps = storage.getComps();
  if (settings.samplesDismissed || !gameData?.champions?.length) {
    return { updated: false, comps };
  }

  const syncedComps = comps.filter((c) => c.isMetaSynced);
  let latestSyncedAt = 0;
  for (const c of syncedComps) {
    const ts = c.updatedAt ? new Date(c.updatedAt).getTime() : 0;
    if (ts > latestSyncedAt) latestSyncedAt = ts;
  }

  const staleByAge = !latestSyncedAt || Date.now() - latestSyncedAt >= AUTO_REFRESH_TTL_MS;
  const needsRefresh = force || !syncedComps.length || staleByAge;
  if (!needsRefresh) {
    return { updated: false, comps };
  }

  try {
    const freshMeta = await metaSync.fetchLiveMetaComps(gameData);
    const userComps = comps.filter((c) => !c.isSample && !c.isMetaSynced);
    const userIds = new Set(userComps.map((c) => c.id));
    const merged = [...userComps, ...freshMeta.filter((c) => !userIds.has(c.id))];
    storage.saveComps(merged);
    return { updated: true, comps: merged };
  } catch {
    return { updated: false, comps };
  }
}

async function runAutoUpdateCheck({ force = false } = {}) {
  if (autoUpdateInFlight) return autoUpdateInFlight;
  if (!force && lastAutoCheckAt && Date.now() - lastAutoCheckAt < AUTO_CHECK_COOLDOWN_MS) {
    const gd = storage.getGameData();
    return {
      ok: true,
      updated: false,
      patchChanged: false,
      skippedCooldown: true,
      patch: gd?.patch || '',
      setName: gd?.setName || '',
    };
  }

  autoUpdateInFlight = (async () => {
    let gameData = storage.getGameData();
    const prevPatch = gameData?.patch || '';
    const prevMutator = gameData?.setMutator || '';
    const prevDdVer = gameData?.ddragonVersion || '';
    const prevItemFetched = storage.getItemStats()?.fetchedAt || '';
    const prevUnitFetched = storage.getUnitStats()?.fetchedAt || '';

    const latestDdVer = await cdragon.fetchLatestDdragonVersion().catch(() => null);
    let patchChanged = Boolean(latestDdVer && prevDdVer && latestDdVer !== prevDdVer);
    const syncedAtMs = gameData?.syncedAt ? new Date(gameData.syncedAt).getTime() : 0;
    const gameDataStale =
      !gameData?.synced || !prevDdVer || !syncedAtMs || Date.now() - syncedAtMs >= AUTO_REFRESH_TTL_MS;

    let gameDataUpdated = false;
    if (force || patchChanged || gameDataStale) {
      try {
        const freshGd = await cdragon.syncGameData();
        if (freshGd?.synced) {
          gameData = freshGd;
          gameDataUpdated = true;
          if ((prevMutator && freshGd.setMutator !== prevMutator) || (prevPatch && freshGd.patch !== prevPatch)) {
            patchChanged = true;
          }
        }
      } catch {}
    }

    if (!gameData?.synced) {
      lastAutoCheckAt = Date.now();
      return { ok: true, updated: false, patchChanged: false, offline: true, patch: '', setName: '' };
    }

    const metaRes = await refreshMetaCompsIfNeeded(gameData, force || patchChanged);
    const forceStats = force || patchChanged;
    if (forceStats) unitDetailCache.clear();

    const [itemRes, unitRes] = await Promise.all([
      ensureItemStats(gameData, forceStats).catch(() => null),
      ensureUnitStats(gameData, forceStats).catch(() => null),
      ensurePatchReport(gameData, forceStats).catch(() => null),
    ]);

    const itemUpdated = Boolean(itemRes?.fetchedAt && itemRes.fetchedAt !== prevItemFetched);
    const unitUpdated = Boolean(unitRes?.fetchedAt && unitRes.fetchedAt !== prevUnitFetched);
    if (unitUpdated) unitDetailCache.clear();

    lastAutoCheckAt = Date.now();
    return {
      ok: true,
      checkedAt: new Date().toISOString(),
      updated: Boolean(patchChanged || gameDataUpdated || metaRes.updated || itemUpdated || unitUpdated),
      patchChanged,
      gameDataUpdated,
      metaUpdated: Boolean(metaRes.updated),
      statsUpdated: Boolean(itemUpdated || unitUpdated),
      patch: gameData.patch || '',
      setName: gameData.setName || '',
    };
  })().finally(() => {
    autoUpdateInFlight = null;
  });

  return autoUpdateInFlight;
}

function serveStatic(reqPath, res) {
  const cleanPath = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, cleanPath);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    const fallback = path.join(PUBLIC_DIR, 'index.html');
    if (fs.existsSync(fallback)) {
      res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'] });
      fs.createReadStream(fallback).pipe(res);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(resolved).pipe(res);
}

async function handleApi(req, res, parsedUrl) {
  const pathname = parsedUrl.pathname;
  const method = req.method.toUpperCase();

  if (pathname === '/api/health' && method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      mode: 'local',
      version: appUpdater.getCurrentVersion(),
      dataDir: storage.DATA_DIR,
      startedAtMs: SERVER_STARTED_AT_MS,
      pid: process.pid,
    });
  }

  if (pathname === '/api/app-update/check' && method === 'GET') {
    const force = parsedUrl.searchParams.get('force') === '1';
    const result = await appUpdater.checkForAppUpdate({ force });
    return sendJson(res, 200, result);
  }

  if (pathname === '/api/app-update/apply' && method === 'POST') {
    const addr = String(req.socket?.remoteAddress || '');
    const isLoopback = addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
    if (!isLoopback) {
      return sendJson(res, 403, { error: 'Chỉ cho phép cập nhật trực tiếp từ máy tính đang chạy ứng dụng.' });
    }
    try {
      const result = await appUpdater.prepareAndLaunchPatchUpdate({
        appDir: __dirname,
        serverPid: process.pid,
      });
      sendJson(res, 200, result);
      setTimeout(() => {
        try {
          server.close(() => process.exit(0));
        } catch {
          process.exit(0);
        }
        setTimeout(() => process.exit(0), 250).unref();
      }, 150).unref();
      return;
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err?.message || 'Không thể cập nhật ứng dụng.' });
    }
  }

  if (pathname === '/api/internal/shutdown' && method === 'POST') {
    const addr = String(req.socket?.remoteAddress || '');
    const isLoopback = addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
    if (!isLoopback) {
      return sendJson(res, 403, { error: 'Forbidden' });
    }
    sendJson(res, 200, { ok: true, shuttingDown: true });
    setTimeout(() => {
      try {
        server.close(() => process.exit(0));
      } catch {
        process.exit(0);
      }
      setTimeout(() => process.exit(0), 250).unref();
    }, 60).unref();
    return;
  }

  // In-game Mini HUD & Phone LAN QR
  if (pathname === '/api/ingame-info' && method === 'GET') {
    const customUrl = String(parsedUrl.searchParams.get('url') || '').trim();
    if (/^https?:\/\//i.test(customUrl)) {
      let qr = '';
      try {
        qr = qrSvg.renderQrSvg(customUrl, 176);
      } catch {
        qr = '';
      }
      return sendJson(res, 200, {
        ok: true,
        mode: 'web',
        localUrl: customUrl,
        lanUrl: customUrl,
        allLanUrls: [customUrl],
        qrSvg: qr,
        hudState: readHudState(),
      });
    }
    const lan = getLanInfo();
    return sendJson(res, 200, {
      ok: true,
      mode: 'local',
      localUrl: `http://127.0.0.1:${PORT}`,
      hudUrl: `http://127.0.0.1:${PORT}/?hud=1`,
      ...lan,
      hudState: readHudState(),
    });
  }

  if (pathname === '/api/hud/stream' && method === 'GET') {
    const initial = liveState.buildSnapshot(getLiveContext());
    liveState.attachSseClient(req, res, initial);
    return;
  }

  if (pathname === '/api/live/state' && method === 'GET') {
    const snapshot = liveState.buildSnapshot(getLiveContext());
    return sendJson(res, 200, { ok: true, ...snapshot });
  }

  if (pathname === '/api/live/pin' && method === 'POST') {
    const body = await readBody(req).catch(() => ({}));
    const compId = body.pinnedCompId !== undefined ? body.pinnedCompId : body.compId;
    liveState.setPinnedComp(compId);
    const snapshot = buildAndBroadcastLive();
    return sendJson(res, 200, { ok: true, ...snapshot });
  }

  if (pathname === '/api/live/items' && method === 'POST') {
    const body = await readBody(req).catch(() => ({}));
    liveState.setOwnedState(body || {});
    const snapshot = buildAndBroadcastLive();
    return sendJson(res, 200, { ok: true, ...snapshot });
  }

  if (pathname === '/api/live/cv-event' && method === 'POST') {
    const body = await readBody(req).catch(() => ({}));
    liveState.applyCvEvent(body || {}, getLiveContext());
    const snapshot = buildAndBroadcastLive();
    return sendJson(res, 200, { ok: true, ...snapshot });
  }

  if (pathname === '/api/vision/reindex' && method === 'POST') {
    const ctx = getLiveContext();
    const result = await iconIndexer.buildIconIndex({ gameData: ctx.gameData });
    return sendJson(res, 200, result);
  }

  if (pathname === '/api/overlay/reset-calibration' && method === 'POST') {
    const addr = String(req.socket?.remoteAddress || '');
    const isLoopback = addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
    if (!isLoopback) return sendJson(res, 403, { error: 'Forbidden' });
    const calibPath = path.join(storage.DATA_DIR, 'vision_calibration.json');
    let existed = false;
    if (fs.existsSync(calibPath)) {
      existed = true;
      try { fs.unlinkSync(calibPath); } catch {}
    }
    if (process.platform === 'win32') {
      const hostExe = path.join(__dirname, 'lib', 'TftOverlayHost.exe');
      const visionExe = path.join(__dirname, 'lib', 'TftVisionEngine.exe');
      try {
        spawnSync('taskkill', ['/F', '/IM', 'TftOverlayHost.exe'], { windowsHide: true, timeout: 3000 });
        spawnSync('taskkill', ['/F', '/IM', 'TftVisionEngine.exe'], { windowsHide: true, timeout: 3000 });
      } catch {}
      setTimeout(() => {
        try {
          if (fs.existsSync(hostExe)) spawn(hostExe, [], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
          if (fs.existsSync(visionExe)) spawn(visionExe, [], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
        } catch {}
      }, 300).unref();
    }
    return sendJson(res, 200, { ok: true, existed, resetTo: '16:9' });
  }

  if (pathname === '/api/loot-tables' && method === 'GET') {
    return sendJson(res, 200, { ok: true, ...getLootTablesData() });
  }

  if (pathname === '/api/hud/state' && method === 'POST') {
    const body = await readBody(req);
    const hudState = writeHudState(body || {});
    const snapshot = buildAndBroadcastLive();
    return sendJson(res, 200, { ok: true, hudState, version: snapshot.version });
  }

  if (pathname === '/api/hud/launch' && method === 'POST') {
    try {
      const body = await readBody(req).catch(() => ({}));
      launchMiniHudWindow({ showHud: body?.ensureHostOnly !== true });
      return sendJson(res, 200, {
        ok: true,
        message: 'Đã mở Cửa Sổ Nổi Mini HUD! Nhấn phím F8 bất cứ lúc nào để ẩn hoặc hiện.',
      });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname === '/api/auto-launch/test' && method === 'POST') {
    const body = await readBody(req).catch(() => ({}));
    const settings = storage.getSettings();
    const target = body.target === 'app' || (body.target === undefined && settings.autoLaunchTarget === 'app') ? 'app' : 'hud';
    if (target === 'app') {
      const launcherExe = path.join(__dirname, 'TFT FLEX.exe');
      if (process.platform === 'win32' && fs.existsSync(launcherExe)) {
        const proc = spawn(launcherExe, [], { detached: true, stdio: 'ignore' });
        proc.unref();
        return sendJson(res, 200, { ok: true, message: 'Đã mở thử cửa sổ chính TFT RACE!' });
      }
      const browserExe = findAppBrowserExe();
      if (browserExe) {
        const proc = spawn(browserExe, [`--app=http://127.0.0.1:${PORT}`], { detached: true, stdio: 'ignore' });
        proc.unref();
      }
      return sendJson(res, 200, { ok: true, message: 'Đã mở thử cửa sổ chính TFT RACE!' });
    }
    try {
      launchMiniHudWindow();
      return sendJson(res, 200, { ok: true, message: 'Đã mở thử Cửa Sổ Nổi Mini HUD (sẵn phím F8)!' });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname === '/api/auto-update/check' && method === 'GET') {
    const force = parsedUrl.searchParams.get('force') === '1';
    const result = await runAutoUpdateCheck({ force });
    return sendJson(res, 200, result);
  }

  // Game data & sync
  if (pathname === '/api/game-data' && method === 'GET') {
    let data = storage.getGameData();
    if (!data || !data.synced) {
      return sendJson(res, 200, { synced: false });
    }
    await ensureSamplesIfNeeded(data);
    return sendJson(res, 200, data);
  }

  if (pathname === '/api/game-data/sync' && method === 'POST') {
    const data = await cdragon.syncGameData();
    await ensureSamplesIfNeeded(data);
    ensureItemStats(data, true).catch(() => {});
    ensureUnitStats(data, true).catch(() => {});
    if (process.platform === 'win32') {
      iconIndexer.buildIconIndex({ gameData: data }).catch(() => {});
    }
    unitDetailCache.clear();
    return sendJson(res, 200, data);
  }

  if (pathname === '/api/item-stats' && method === 'GET') {
    const stats = await ensureItemStats(storage.getGameData(), false);
    return sendJson(res, 200, stats);
  }

  if (pathname === '/api/item-stats/sync' && method === 'POST') {
    const gameData = storage.getGameData();
    if (!gameData || !gameData.synced) {
      return sendJson(res, 400, { error: 'Chưa có dữ liệu game. Vui lòng cập nhật phiên bản mới trước.' });
    }
    try {
      const stats = await ensureItemStats(gameData, true);
      return sendJson(res, 200, stats);
    } catch (err) {
      return sendJson(res, 502, { error: err.message || 'Không thể tải chỉ số mới nhất.' });
    }
  }

  if (pathname === '/api/unit-stats' && method === 'GET') {
    const stats = await ensureUnitStats(storage.getGameData(), false);
    return sendJson(res, 200, stats);
  }

  if (pathname === '/api/unit-stats/sync' && method === 'POST') {
    const gameData = storage.getGameData();
    if (!gameData || !gameData.synced) {
      return sendJson(res, 400, { error: 'Chưa có dữ liệu game. Vui lòng cập nhật phiên bản mới trước.' });
    }
    try {
      unitDetailCache.clear();
      const stats = await ensureUnitStats(gameData, true);
      return sendJson(res, 200, stats);
    } catch (err) {
      return sendJson(res, 502, { error: err.message || 'Không thể tải chỉ số tướng mới nhất.' });
    }
  }

  if (pathname === '/api/unit-stats/detail' && method === 'GET') {
    const unitApiName = parsedUrl.searchParams.get('unit') || '';
    if (!unitApiName) {
      return sendJson(res, 400, { error: 'Thiếu mã tướng cần tra cứu.' });
    }
    try {
      const detail = await getUnitDetailCached(storage.getGameData(), unitApiName, false);
      return sendJson(res, 200, detail);
    } catch (err) {
      return sendJson(res, 502, { error: err.message || 'Không thể tải chi tiết đồ của tướng.' });
    }
  }

  // Patch analysis & AI patch notes reader
  if (pathname === '/api/patch-analysis' && method === 'GET') {
    const report = await ensurePatchReport(storage.getGameData(), false);
    return sendJson(res, 200, report);
  }

  if (pathname === '/api/patch-analysis/sync' && method === 'POST') {
    const gameData = storage.getGameData();
    if (!gameData || !gameData.synced) {
      return sendJson(res, 400, { error: 'Chưa có dữ liệu game. Vui lòng cập nhật phiên bản mới trước.' });
    }
    try {
      const report = await ensurePatchReport(gameData, true);
      return sendJson(res, 200, report);
    } catch (err) {
      return sendJson(res, 502, { error: err.message || 'Không thể tải phân tích phiên bản.' });
    }
  }

  if (pathname === '/api/patch-analysis/ai' && method === 'POST') {
    const body = await readBody(req);
    const gameData = storage.getGameData();
    if (!gameData || !gameData.synced) {
      return sendJson(res, 400, { error: 'Chưa có dữ liệu game. Vui lòng cập nhật phiên bản mới trước.' });
    }
    const secrets = storage.getSecrets();
    const settings = storage.getSettings();
    let report = await ensurePatchReport(gameData, false);
    if (!report?.synced) {
      report = await ensurePatchReport(gameData, true);
    }
    const customText = String(body.customPatchText || '').trim();
    const patchNotesText = customText || report.patchNotes?.fullText || '';
    const patchTitle = customText ? 'Ghi chú bản cập nhật người chơi dán vào' : report.patchNotes?.title || '';
    const auth = resolveGeminiAuth(body, secrets);

    const aiSummary = await gemini.analyzePatchNotes({
      apiKeys: auth.apiKeys,
      activeKeyIndex: auth.activeKeyIndex,
      preferredModel: body.preferredModel || settings.preferredModel,
      patchNotesText,
      patchTitle,
      liveReport: report,
      gameContext: {
        setName: gameData.setName || 'TFT',
        patch: report.patch || gameData.patch || 'mới nhất',
      },
    });
    persistRotatedKeyIndex(aiSummary, secrets, auth.isCustomOverride, body.webStateless);
    if (body.webStateless) {
      return sendJson(res, 200, {
        ok: true,
        aiSummary,
        report: { ...report, aiSummary, aiUpdatedAt: new Date().toISOString() },
      });
    }
    report.aiSummary = aiSummary;
    report.aiUpdatedAt = new Date().toISOString();
    storage.savePatchReport(report);
    return sendJson(res, 200, { ok: true, aiSummary, report });
  }

  if (pathname === '/api/icon' && method === 'GET') {
    const iconPath = parsedUrl.searchParams.get('path') || '';
    const label = parsedUrl.searchParams.get('label') || '?';
    const { contentType, buffer } = await cdragon.getIconBuffer(iconPath, label);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=604800',
    });
    res.end(buffer);
    return;
  }

  // Comps
  if (pathname === '/api/comps/meta' && method === 'GET') {
    let data = storage.getGameData();
    if (!data || !data.synced) {
      data = await cdragon.syncGameData();
    }
    const allComps = await ensureSamplesIfNeeded(data);
    const metaOnly = allComps.filter((c) => c.isMetaSynced || c.isSample);
    if (metaOnly.length) {
      return sendJson(res, 200, metaOnly);
    }
    const freshMeta = await metaSync.fetchLiveMetaComps(data).catch(() => readFallbackMetaComps());
    return sendJson(res, 200, freshMeta);
  }

  if (pathname === '/api/comps' && method === 'GET') {
    return sendJson(res, 200, storage.getComps());
  }

  if (pathname === '/api/comps' && method === 'POST') {
    const body = await readBody(req);
    const comps = storage.getComps();
    const newComp = {
      id: body.id || `comp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      name: String(body.name || 'Đội hình mới').trim(),
      tag: body.tag === 'Anti-Meta' ? 'Anti-Meta' : 'Hot Meta',
      isSample: Boolean(body.isSample),
      condition: String(body.condition || '').trim(),
      powerCondition:
        body.powerCondition && typeof body.powerCondition === 'object'
          ? {
              type: ['units', 'items', 'both', 'emblem'].includes(body.powerCondition.type)
                ? body.powerCondition.type
                : 'both',
              note: String(body.powerCondition.note || '').trim(),
            }
          : { type: 'both', note: '' },
      rerollTargets: Array.isArray(body.rerollTargets) ? body.rerollTargets.filter(Boolean) : [],
      angleTriggers: {
        emblems: Array.isArray(body.angleTriggers?.emblems) ? body.angleTriggers.emblems : [],
        artifacts: Array.isArray(body.angleTriggers?.artifacts) ? body.angleTriggers.artifacts : [],
        augments: Array.isArray(body.angleTriggers?.augments) ? body.angleTriggers.augments : [],
        components: Array.isArray(body.angleTriggers?.components) ? body.angleTriggers.components : [],
      },
      carries: Array.isArray(body.carries) ? body.carries : [],
      earlyMidFrame: String(body.earlyMidFrame || '').trim(),
      board: Array.isArray(body.board) ? body.board : [],
      bisItems: Array.isArray(body.bisItems) ? body.bisItems : [],
      slamItems: Array.isArray(body.slamItems) ? body.slamItems : [],
      positioningTips: String(body.positioningTips || '').trim(),
      teamPlannerCode: String(body.teamPlannerCode || '').trim(),
      updatedAt: new Date().toISOString(),
    };
    comps.unshift(newComp);
    storage.saveComps(comps);
    return sendJson(res, 201, newComp);
  }

  if (pathname === '/api/comps/samples' && method === 'DELETE') {
    const remaining = storage.getComps().filter((c) => !c.isSample);
    storage.saveComps(remaining);
    storage.saveSettings({ samplesDismissed: true });
    return sendJson(res, 200, { ok: true, comps: remaining });
  }

  if (pathname === '/api/comps/sync-meta' && method === 'POST') {
    const body = await readBody(req).catch(() => ({}));
    const gameData = storage.getGameData();
    if (!gameData || !gameData.synced) {
      return sendJson(res, 400, { error: 'Chưa có dữ liệu game để cập nhật Meta.' });
    }
    const freshMeta = await metaSync.fetchLiveMetaComps(gameData);
    if (body.webStateless) {
      return sendJson(res, 200, { ok: true, count: freshMeta.length, comps: freshMeta });
    }
    const userComps = storage.getComps().filter((c) => !c.isSample && !c.isMetaSynced);
    const userIds = new Set(userComps.map((c) => c.id));
    const merged = [...userComps, ...freshMeta.filter((c) => !userIds.has(c.id))];
    storage.saveComps(merged);
    storage.saveSettings({ samplesDismissed: false });
    return sendJson(res, 200, { ok: true, count: freshMeta.length, comps: merged });
  }

  const compMatch = pathname.match(/^\/api\/comps\/([^/]+)$/);
  if (compMatch) {
    const id = decodeURIComponent(compMatch[1]);
    if (method === 'PUT') {
      const body = await readBody(req);
      const comps = storage.getComps();
      const idx = comps.findIndex((c) => c.id === id);
      if (idx === -1) return sendJson(res, 404, { error: 'Không tìm thấy đội hình.' });
      comps[idx] = {
        ...comps[idx],
        ...body,
        id,
        isSample: Boolean(body.isSample ?? comps[idx].isSample),
        updatedAt: new Date().toISOString(),
      };
      storage.saveComps(comps);
      return sendJson(res, 200, comps[idx]);
    }
    if (method === 'DELETE') {
      const comps = storage.getComps();
      const target = comps.find((c) => c.id === id);
      const next = comps.filter((c) => c.id !== id);
      storage.saveComps(next);
      if (target?.isSample && !next.some((c) => c.isSample)) {
        storage.saveSettings({ samplesDismissed: true });
      }
      return sendJson(res, 200, { ok: true, comps: next });
    }
  }

  // Tiers
  if (pathname === '/api/tiers' && method === 'GET') {
    return sendJson(res, 200, storage.getTiers());
  }

  if (pathname === '/api/tiers' && method === 'PUT') {
    const body = await readBody(req);
    const current = storage.getTiers();
    const updated = {
      champions: body.champions ?? current.champions,
      items: body.items ?? current.items,
      augments: body.augments ?? current.augments,
      emblems: body.emblems ?? current.emblems,
      artifacts: body.artifacts ?? current.artifacts,
    };
    storage.saveTiers(updated);
    return sendJson(res, 200, updated);
  }

  // Matches
  if (pathname === '/api/matches' && method === 'GET') {
    return sendJson(res, 200, storage.getMatches());
  }

  if (pathname === '/api/matches' && method === 'POST') {
    const body = await readBody(req);
    const matches = storage.getMatches();
    const newMatch = {
      id: body.id || `match_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      rank: Number(body.rank) || 4,
      compName: String(body.compName || '').trim(),
      augments: Array.isArray(body.augments) ? body.augments.slice(0, 3) : [],
      mode: ['Rank', 'Scrim', 'Giải', 'Thường', 'Cặp Đôi'].includes(body.mode) ? body.mode : 'Rank',
      errorTagIds: Array.isArray(body.errorTagIds) ? body.errorTagIds : [],
      description: String(body.description || '').trim(),
      screenshots: Array.isArray(body.screenshots) ? body.screenshots : [],
      aiAnalysis: body.aiAnalysis || null,
      matchReview: body.matchReview || null,
      riotData: body.riotData || null,
      createdAt: body.createdAt || new Date().toISOString(),
    };
    matches.unshift(newMatch);
    storage.saveMatches(matches);

    const recentTwo = matches.slice(0, 2);
    const cooldownTriggered =
      recentTwo.length === 2 &&
      recentTwo.every((m) => Number(m.rank) >= 7) &&
      Number(newMatch.rank) >= 7;

    return sendJson(res, 201, { match: newMatch, matches, cooldownTriggered });
  }

  const matchRoute = pathname.match(/^\/api\/matches\/([^/]+)$/);
  if (matchRoute) {
    const id = decodeURIComponent(matchRoute[1]);
    if (method === 'PUT') {
      const body = await readBody(req);
      const matches = storage.getMatches();
      const idx = matches.findIndex((m) => m.id === id);
      if (idx === -1) return sendJson(res, 404, { error: 'Không tìm thấy trận đấu.' });
      matches[idx] = { ...matches[idx], ...body, id };
      storage.saveMatches(matches);
      return sendJson(res, 200, matches[idx]);
    }
    if (method === 'DELETE') {
      const next = storage.getMatches().filter((m) => m.id !== id);
      storage.saveMatches(next);
      return sendJson(res, 200, { ok: true, matches: next });
    }
  }

  // Screenshots
  if (pathname === '/api/screenshots' && method === 'POST') {
    const body = await readBody(req);
    const saved = storage.saveScreenshot(body.dataUrl);
    return sendJson(res, 201, saved);
  }

  const shotRoute = pathname.match(/^\/api\/screenshots\/([^/]+)$/);
  if (shotRoute && method === 'GET') {
    const full = storage.getScreenshotPath(decodeURIComponent(shotRoute[1]));
    if (!full) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'image/png' });
    fs.createReadStream(full).pipe(res);
    return;
  }

  // Mistakes & pinned rules
  if (pathname === '/api/mistakes' && method === 'GET') {
    return sendJson(res, 200, storage.getMistakes());
  }

  if (pathname === '/api/mistakes' && method === 'PUT') {
    const body = await readBody(req);
    const current = storage.getMistakes();
    const next = {
      errorTags: Array.isArray(body.errorTags) ? body.errorTags : current.errorTags,
      pinnedRules: Array.isArray(body.pinnedRules) ? body.pinnedRules : current.pinnedRules,
    };
    storage.saveMistakes(next);
    return sendJson(res, 200, next);
  }

  // Settings & Secrets (never return raw API key)
  if (pathname === '/api/settings' && method === 'GET') {
    const settings = storage.getSettings();
    const secrets = storage.getSecrets();
    return sendJson(res, 200, buildPublicSettingsResponse(settings, secrets));
  }

  if (pathname === '/api/settings' && method === 'PUT') {
    const body = await readBody(req);
    const secretPatch = {};
    if (body.clearGeminiKeys === true) {
      secretPatch.geminiApiKeys = [];
      secretPatch.activeGeminiKeyIndex = 0;
    } else if (Array.isArray(body.geminiApiKeys)) {
      secretPatch.geminiApiKeys = body.geminiApiKeys;
    } else if (typeof body.geminiApiKeys === 'string') {
      secretPatch.geminiApiKeys = body.geminiApiKeys;
    } else if (typeof body.geminiApiKey === 'string') {
      secretPatch.geminiApiKeys = body.geminiApiKey;
    }
    if (Number.isInteger(body.activeGeminiKeyIndex)) {
      secretPatch.activeGeminiKeyIndex = body.activeGeminiKeyIndex;
    }
    if (typeof body.riotApiKey === 'string') secretPatch.riotApiKey = body.riotApiKey.trim();
    if (Object.keys(secretPatch).length) storage.saveSecrets(secretPatch);

    const patch = {};
    if (typeof body.preferredModel === 'string') patch.preferredModel = body.preferredModel.trim();
    if (typeof body.samplesDismissed === 'boolean') patch.samplesDismissed = body.samplesDismissed;
    if (typeof body.riotId === 'string') patch.riotId = body.riotId.trim();
    if (typeof body.riotRegion === 'string') patch.riotRegion = body.riotRegion.trim().toUpperCase() || 'VN2';
    if (typeof body.autoLaunchEnabled === 'boolean') patch.autoLaunchEnabled = body.autoLaunchEnabled;
    if (body.autoLaunchTrigger === 'client' || body.autoLaunchTrigger === 'match') {
      patch.autoLaunchTrigger = body.autoLaunchTrigger;
    }
    if (body.autoLaunchTarget === 'hud' || body.autoLaunchTarget === 'app') {
      patch.autoLaunchTarget = body.autoLaunchTarget;
    }
    if (Object.keys(patch).length) storage.saveSettings(patch);

    const settings = storage.getSettings();
    if (
      typeof body.autoLaunchEnabled === 'boolean' ||
      body.autoLaunchTrigger !== undefined ||
      body.autoLaunchTarget !== undefined
    ) {
      syncAutoLaunchWatcher(settings);
    }
    const secrets = storage.getSecrets();
    return sendJson(res, 200, buildPublicSettingsResponse(settings, secrets));
  }

  // Riot ID Profile & Match History Sync
  if (pathname === '/api/riot/test' && method === 'POST') {
    const body = await readBody(req);
    const settings = storage.getSettings();
    const secrets = storage.getSecrets();
    const apiKey = body.webStateless
      ? String(body.riotApiKey || '').trim()
      : typeof body.riotApiKey === 'string' && body.riotApiKey.trim()
        ? body.riotApiKey.trim()
        : secrets.riotApiKey;
    const riotId = body.webStateless
      ? String(body.riotId || '').trim()
      : typeof body.riotId === 'string' && body.riotId.trim()
        ? body.riotId.trim()
        : settings.riotId;
    const region = typeof body.riotRegion === 'string' && body.riotRegion.trim() ? body.riotRegion.trim().toUpperCase() : settings.riotRegion || 'VN2';
    try {
      const profile = await riotApi.lookupRiotProfile({ apiKey, riotId, region });
      if (body.save && !body.webStateless) {
        if (typeof body.riotApiKey === 'string' && body.riotApiKey.trim()) {
          storage.saveSecrets({ riotApiKey: body.riotApiKey.trim() });
        }
        storage.saveSettings({
          riotId: profile.riotId,
          riotRegion: region,
          riotProfile: { ...profile, lastCheckedAt: new Date().toISOString() },
        });
      }
      return sendJson(res, 200, { ok: true, message: 'Kết nối tài khoản Riot thành công!', profile });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (pathname === '/api/riot/sync' && method === 'POST') {
    const body = await readBody(req);
    const settings = storage.getSettings();
    const secrets = storage.getSecrets();
    const apiKey = body.webStateless
      ? String(body.riotApiKey || '').trim()
      : typeof body.riotApiKey === 'string' && body.riotApiKey.trim()
        ? body.riotApiKey.trim()
        : secrets.riotApiKey;
    const riotId = body.webStateless
      ? String(body.riotId || '').trim()
      : typeof body.riotId === 'string' && body.riotId.trim()
        ? body.riotId.trim()
        : settings.riotId;
    const region = typeof body.riotRegion === 'string' && body.riotRegion.trim() ? body.riotRegion.trim().toUpperCase() : settings.riotRegion || 'VN2';
    const count = Number(body.count) || 10;

    if (!apiKey || !apiKey.trim()) {
      return sendJson(res, 400, { error: 'Bạn chưa nhập mã kết nối Riot (RGAPI-...).' });
    }
    if (!riotId || !riotId.trim()) {
      return sendJson(res, 400, { error: 'Bạn chưa nhập Riot ID (dạng Tên#Tag).' });
    }

    const gameData = storage.getGameData();
    const comps = Array.isArray(body.comps) && body.comps.length ? body.comps : storage.getComps();
    const existingMatches = body.webStateless
      ? Array.isArray(body.existingMatches)
        ? body.existingMatches
        : []
      : storage.getMatches();

    try {
      const result = await riotApi.syncRecentMatches({
        apiKey,
        riotId,
        region,
        count,
        gameData,
        comps,
        existingMatches,
      });

      if (body.webStateless) {
        return sendJson(res, 200, {
          ok: true,
          importedCount: result.importedCount,
          skippedCount: result.skippedCount,
          totalFetched: result.totalFetched,
          profile: result.profile,
          newMatches: result.newMatches,
        });
      }

      if (typeof body.riotApiKey === 'string' && body.riotApiKey.trim()) {
        storage.saveSecrets({ riotApiKey: body.riotApiKey.trim() });
      }

      const merged = [...result.newMatches, ...existingMatches].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      storage.saveMatches(merged);
      storage.saveSettings({
        riotId: result.profile.riotId,
        riotRegion: region,
        riotProfile: result.profile,
      });

      const updatedSettings = storage.getSettings();
      const updatedSecrets = storage.getSecrets();
      const recentTwo = merged.slice(0, 2);
      const cooldownTriggered =
        result.importedCount > 0 && recentTwo.length === 2 && recentTwo.every((m) => Number(m.rank) >= 7);

      return sendJson(res, 200, {
        ok: true,
        importedCount: result.importedCount,
        skippedCount: result.skippedCount,
        totalFetched: result.totalFetched,
        profile: result.profile,
        matches: merged,
        cooldownTriggered,
        settings: buildPublicSettingsResponse(updatedSettings, updatedSecrets),
      });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Challenger Radar & Watchlist Tracking
  if (pathname === '/api/challenger/state' && method === 'GET') {
    const track = storage.getChallengerTrack();
    const matchCache = storage.getMatchCache();
    const secrets = storage.getSecrets();
    const hasRiotKey = Boolean(secrets.riotApiKey && secrets.riotApiKey.trim());
    const keyStatus = !hasRiotKey
      ? {
          status: 'missing',
          message: 'Chưa nhập mã kết nối Riot (RGAPI-...).',
          lastCheckedAt: track.keyStatus?.lastCheckedAt || null,
          retryAfterSec: 0,
        }
      : track.keyStatus;
    return sendJson(res, 200, {
      ok: true,
      updatedAt: track.updatedAt,
      patch: track.patch || storage.getGameData()?.patch || '',
      radarByRegion: track.radarByRegion || {},
      watchlist: track.watchlist || [],
      cachedMatchCount: Object.keys(matchCache.matches || {}).length,
      hasRiotKey,
      maskedRiotKey: storage.maskApiKey(secrets.riotApiKey),
      keyStatus,
      scanJob: { ...challengerScanJob },
    });
  }

  if (pathname === '/api/challenger/status' && method === 'GET') {
    const track = storage.getChallengerTrack();
    const matchCache = storage.getMatchCache();
    return sendJson(res, 200, {
      ok: true,
      scanJob: { ...challengerScanJob },
      keyStatus: track.keyStatus,
      cachedMatchCount: Object.keys(matchCache.matches || {}).length,
    });
  }

  if (pathname === '/api/challenger/key' && method === 'POST') {
    const body = await readBody(req);
    const settings = storage.getSettings();
    const region = challengerTrack.normalizeRegion(body.region || settings.riotRegion || 'VN2');
    let apiKey = '';
    if (typeof body.riotApiKey === 'string') {
      apiKey = body.riotApiKey.trim();
      if (!body.webStateless) {
        storage.saveSecrets({ riotApiKey: apiKey });
      }
    } else {
      apiKey = storage.getSecrets().riotApiKey;
    }

    const keyStatus = await riotApi.checkRiotKeyStatus({ apiKey, region });
    if (!body.webStateless) {
      const track = storage.getChallengerTrack();
      track.keyStatus = {
        status: keyStatus.status,
        message: keyStatus.message,
        lastCheckedAt: keyStatus.checkedAt,
        retryAfterSec: keyStatus.retryAfterSec || 0,
      };
      storage.saveChallengerTrack(track);
    }

    const updatedSecrets = storage.getSecrets();
    const updatedSettings = storage.getSettings();
    return sendJson(res, 200, {
      ok: keyStatus.ok,
      keyStatus,
      hasRiotKey: Boolean(updatedSecrets.riotApiKey),
      maskedRiotKey: storage.maskApiKey(updatedSecrets.riotApiKey),
      settings: buildPublicSettingsResponse(updatedSettings, updatedSecrets),
    });
  }

  if (pathname === '/api/challenger/radar/scan' && method === 'POST') {
    const body = await readBody(req);
    if (challengerScanJob.running) {
      return sendJson(res, 409, {
        ok: false,
        error: 'Đang có tiến trình quét Radar đang chạy, vui lòng đợi hoàn tất.',
        scanJob: { ...challengerScanJob },
      });
    }

    const secrets = storage.getSecrets();
    const settings = storage.getSettings();
    const region = challengerTrack.normalizeRegion(body.region || settings.riotRegion || 'VN2');
    const apiKey =
      typeof body.riotApiKey === 'string' && body.riotApiKey.trim()
        ? body.riotApiKey.trim()
        : secrets.riotApiKey;

    if (!apiKey) {
      return sendJson(res, 400, {
        ok: false,
        code: 'missing_key',
        error: 'Bạn chưa nhập mã kết nối Riot (RGAPI-...).',
      });
    }

    if (typeof body.riotApiKey === 'string' && body.riotApiKey.trim() && !body.webStateless) {
      storage.saveSecrets({ riotApiKey: apiKey });
    }

    const gameData = storage.getGameData();
    const comps = storage.getComps();
    const topCount = Number(body.topCount) || 15;
    const windowHours = Number(body.windowHours) || 48;
    const matchesPerPlayer = Number(body.matchesPerPlayer) || 6;

    const runScan = async () => {
      challengerScanJob.running = true;
      challengerScanJob.cancelRequested = false;
      challengerScanJob.region = region;
      challengerScanJob.lastError = '';
      challengerScanJob.startedAt = new Date().toISOString();
      challengerScanJob.finishedAt = null;
      challengerScanJob.progress = {
        region,
        stage: 'starting',
        message: `Đang chuẩn bị quét Top ${topCount} (${region})...`,
        done: 0,
        total: topCount,
        apiCalls: 0,
        cachedHits: 0,
      };
      try {
        const result = await challengerTrack.scanChallengerRadar({
          apiKey,
          region,
          topCount,
          windowHours,
          matchesPerPlayer,
          gameData,
          comps,
          onProgress: (prog) => {
            challengerScanJob.progress = prog;
          },
          shouldCancel: () => Boolean(challengerScanJob.cancelRequested),
        });
        challengerScanJob.finishedAt = new Date().toISOString();
        return result;
      } catch (err) {
        if (err?.code === 'scan_cancelled') {
          challengerScanJob.lastError = '';
          challengerScanJob.progress = {
            ...(challengerScanJob.progress || {}),
            stage: 'cancelled',
            message: 'Đã dừng quét Radar theo yêu cầu.',
          };
        } else {
          challengerScanJob.lastError = err?.message || 'Lỗi quét Radar Thách Đấu.';
        }
        challengerScanJob.finishedAt = new Date().toISOString();
        throw err;
      } finally {
        challengerScanJob.running = false;
        challengerScanJob.cancelRequested = false;
      }
    };

    if (body.wait === true) {
      try {
        const result = await runScan();
        return sendJson(res, 200, result);
      } catch (err) {
        return sendJson(res, err?.status === 401 || err?.status === 403 ? 401 : err?.status === 429 ? 429 : 400, {
          ok: false,
          code: err?.code || 'scan_error',
          error: err?.message || 'Không thể quét Radar Thách Đấu.',
        });
      }
    }

    runScan().catch((err) => {
      console.warn('[Challenger Radar] Scan stopped:', err?.message || err);
    });
    return sendJson(res, 202, {
      ok: true,
      async: true,
      scanJob: { ...challengerScanJob },
    });
  }

  if (pathname === '/api/challenger/radar/cancel' && method === 'POST') {
    if (challengerScanJob.running) {
      challengerScanJob.cancelRequested = true;
      challengerScanJob.progress = {
        ...(challengerScanJob.progress || {}),
        stage: 'cancelling',
        message: 'Đang dừng tiến trình quét Radar...',
      };
    }
    return sendJson(res, 200, {
      ok: true,
      cancelled: true,
      scanJob: { ...challengerScanJob },
    });
  }

  if (pathname === '/api/challenger/watchlist/add' && method === 'POST') {
    const body = await readBody(req);
    const secrets = storage.getSecrets();
    const settings = storage.getSettings();
    const riotId = String(body.riotId || '').trim();
    const region = challengerTrack.normalizeRegion(body.region || settings.riotRegion || 'VN2');
    const count = Number(body.count) || 15;
    const apiKey =
      typeof body.riotApiKey === 'string' && body.riotApiKey.trim()
        ? body.riotApiKey.trim()
        : secrets.riotApiKey;

    if (!apiKey) {
      return sendJson(res, 400, { ok: false, code: 'missing_key', error: 'Bạn chưa nhập mã kết nối Riot (RGAPI-...).' });
    }
    if (!riotId) {
      return sendJson(res, 400, { ok: false, error: 'Vui lòng nhập Riot ID dạng TênInGame#Tag.' });
    }
    if (typeof body.riotApiKey === 'string' && body.riotApiKey.trim() && !body.webStateless) {
      storage.saveSecrets({ riotApiKey: apiKey });
    }

    const gameData = storage.getGameData();
    const comps = storage.getComps();
    try {
      const result = await challengerTrack.syncWatchlistPlayer({
        apiKey,
        riotId,
        region,
        count,
        gameData,
        comps,
      });
      return sendJson(res, 200, result);
    } catch (err) {
      const st = err?.status === 401 || err?.status === 403 ? 401 : err?.status === 429 ? 429 : 400;
      return sendJson(res, st, {
        ok: false,
        code: err?.code || 'watchlist_error',
        error: err?.message || 'Không thể thêm tuyển thủ vào Watchlist.',
        keyStatus: storage.getChallengerTrack().keyStatus,
      });
    }
  }

  if (pathname === '/api/challenger/watchlist/sync' && method === 'POST') {
    const body = await readBody(req);
    const secrets = storage.getSecrets();
    const settings = storage.getSettings();
    const apiKey =
      typeof body.riotApiKey === 'string' && body.riotApiKey.trim()
        ? body.riotApiKey.trim()
        : secrets.riotApiKey;

    if (!apiKey) {
      return sendJson(res, 400, { ok: false, code: 'missing_key', error: 'Bạn chưa nhập mã kết nối Riot (RGAPI-...).' });
    }
    if (typeof body.riotApiKey === 'string' && body.riotApiKey.trim() && !body.webStateless) {
      storage.saveSecrets({ riotApiKey: apiKey });
    }

    const gameData = storage.getGameData();
    const comps = storage.getComps();
    const count = Number(body.count) || 15;
    try {
      if (body.syncAll) {
        const result = await challengerTrack.syncAllWatchlist({ apiKey, count, gameData, comps });
        return sendJson(res, 200, result);
      }
      const riotId = String(body.riotId || '').trim();
      if (!riotId) {
        return sendJson(res, 400, { ok: false, error: 'Thiếu Riot ID cần đồng bộ.' });
      }
      const region = challengerTrack.normalizeRegion(body.region || settings.riotRegion || 'VN2');
      const result = await challengerTrack.syncWatchlistPlayer({
        apiKey,
        riotId,
        region,
        count,
        gameData,
        comps,
      });
      return sendJson(res, 200, result);
    } catch (err) {
      const st = err?.status === 401 || err?.status === 403 ? 401 : err?.status === 429 ? 429 : 400;
      return sendJson(res, st, {
        ok: false,
        code: err?.code || 'watchlist_error',
        error: err?.message || 'Không thể đồng bộ Watchlist.',
        keyStatus: storage.getChallengerTrack().keyStatus,
      });
    }
  }

  if (pathname.startsWith('/api/challenger/watchlist/') && method === 'DELETE') {
    const rawId = pathname.slice('/api/challenger/watchlist/'.length);
    let targetId = rawId;
    try {
      targetId = decodeURIComponent(rawId);
    } catch {}
    const result = challengerTrack.removeWatchlistPlayer(targetId);
    return sendJson(res, 200, result);
  }

  // Gemini AI Chat Coach (persistent independent history + key rotation)
  if (pathname === '/api/chat/history' && method === 'GET') {
    const history = storage.getChatHistory();
    const secrets = storage.getSecrets();
    return sendJson(res, 200, {
      ...history,
      ...storage.buildPublicGeminiKeyInfo(secrets),
    });
  }

  if (pathname === '/api/chat/history' && method === 'DELETE') {
    const cleared = storage.clearChatHistory();
    return sendJson(res, 200, { ok: true, ...cleared });
  }

  if (pathname === '/api/chat/send' && method === 'POST') {
    const body = await readBody(req);
    const userText = String(body.message || '').trim();
    if (!userText) {
      return sendJson(res, 400, { error: 'Vui lòng nhập câu hỏi trước khi gửi.' });
    }
    const secrets = storage.getSecrets();
    const settings = storage.getSettings();
    const auth = resolveGeminiAuth(body, secrets);
    if (!auth.apiKeys.length) {
      return sendJson(res, 400, { error: 'Bạn chưa nhập Gemini API Key trong mục Cài đặt (⚙️).' });
    }

    const existingHistory = body.webStateless
      ? { messages: Array.isArray(body.history) ? body.history : [] }
      : storage.getChatHistory();

    const seasonContext =
      typeof body.seasonContext === 'string' && body.seasonContext.trim()
        ? body.seasonContext.trim()
        : gemini.buildSeasonContextSummary({
            gameData: storage.getGameData(),
            comps: storage.getComps(),
            unitStats: storage.getUnitStats(),
            itemStats: storage.getItemStats(),
            patchReport: storage.getPatchReport(),
            mistakes: storage.getMistakes(),
          });

    const aiRes = await gemini.chatWithCoach({
      apiKeys: auth.apiKeys,
      activeKeyIndex: auth.activeKeyIndex,
      preferredModel: body.preferredModel || settings.preferredModel,
      history: existingHistory.messages,
      message: userText,
      seasonContext,
    });

    persistRotatedKeyIndex(aiRes, secrets, auth.isCustomOverride, body.webStateless);

    const now = new Date().toISOString();
    const userMessage = {
      id: `msg_u_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      role: 'user',
      text: userText,
      createdAt: now,
    };
    const assistantMessage = {
      id: `msg_a_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      role: 'model',
      text: aiRes.reply,
      createdAt: new Date().toISOString(),
      model: aiRes.model,
      notice: aiRes.notice || '',
    };

    let savedHistory = { messages: [...existingHistory.messages, userMessage, assistantMessage], updatedAt: now };
    if (!body.webStateless) {
      savedHistory = storage.saveChatHistory({
        messages: [...existingHistory.messages, userMessage, assistantMessage],
      });
    }

    const refreshedSecrets = body.webStateless ? secrets : storage.getSecrets();
    return sendJson(res, 200, {
      ok: true,
      reply: aiRes.reply,
      model: aiRes.model,
      usedKeyIndex: aiRes.usedKeyIndex,
      totalKeys: aiRes.totalKeys,
      notice: aiRes.notice || '',
      userMessage,
      assistantMessage,
      history: savedHistory,
      settings: body.webStateless ? undefined : buildPublicSettingsResponse(settings, refreshedSecrets),
    });
  }

  // Gemini AI endpoints
  if (pathname === '/api/ai/test' && method === 'POST') {
    const body = await readBody(req);
    const secrets = storage.getSecrets();
    const settings = storage.getSettings();
    const auth = resolveGeminiAuth(body, secrets);
    const result = await gemini.testConnection(
      auth.apiKeys,
      body.preferredModel || settings.preferredModel,
      auth.activeKeyIndex
    );
    if (result.ok) {
      persistRotatedKeyIndex(result, secrets, auth.isCustomOverride, body.webStateless);
    }
    return sendJson(res, result.ok ? 200 : 400, result);
  }

  if (pathname === '/api/ai/analyze-match' && method === 'POST') {
    const body = await readBody(req);
    const secrets = storage.getSecrets();
    const settings = storage.getSettings();
    const mistakes = storage.getMistakes();
    const gameData = storage.getGameData();

    const selectedTags = Array.isArray(body.errorTags)
      ? body.errorTags
      : (body.errorTagIds || []).map((id) => new Map(mistakes.errorTags.map((t) => [t.id, t])).get(id)).filter(Boolean);

    const imagesBase64 = Array.isArray(body.imagesBase64) ? [...body.imagesBase64] : [];
    if (!imagesBase64.length) {
      for (const shot of body.screenshots || []) {
        const fname = typeof shot === 'string' ? shot : shot?.filename;
        if (fname) {
          const img = storage.readScreenshotAsBase64(fname);
          if (img) imagesBase64.push(img);
        }
      }
    }

    const auth = resolveGeminiAuth(body, secrets);

    const analysis = await gemini.analyzeBot4Match({
      apiKeys: auth.apiKeys,
      activeKeyIndex: auth.activeKeyIndex,
      preferredModel: body.preferredModel || settings.preferredModel,
      match: {
        rank: body.rank,
        mode: body.mode,
        compName: body.compName,
        augments: body.augments,
        matchReview: body.matchReview || null,
        riotData: body.riotData || null,
      },
      description: body.description,
      imagesBase64,
      errorTags: selectedTags,
      gameContext: {
        setName: gameData?.setName || 'TFT',
        patch: gameData?.patch || 'mới nhất',
      },
    });
    persistRotatedKeyIndex(analysis, secrets, auth.isCustomOverride, body.webStateless);

    return sendJson(res, 200, analysis);
  }

  if (pathname === '/api/ai/summarize-bot4' && method === 'POST') {
    const body = await readBody(req).catch(() => ({}));
    const secrets = storage.getSecrets();
    const settings = storage.getSettings();
    const mistakes = storage.getMistakes();
    const gameData = storage.getGameData();
    const bot4Matches = Array.isArray(body.matches)
      ? body.matches.filter((m) => Number(m.rank) >= 6)
      : storage.getMatches().filter((m) => Number(m.rank) >= 6);
    const allErrorTags = Array.isArray(body.allErrorTags) ? body.allErrorTags : mistakes.errorTags;
    const auth = resolveGeminiAuth(body, secrets);

    const summary = await gemini.summarizeLast10Bot4({
      apiKeys: auth.apiKeys,
      activeKeyIndex: auth.activeKeyIndex,
      preferredModel: body.preferredModel || settings.preferredModel,
      matches: bot4Matches,
      allErrorTags,
      gameContext: {
        setName: gameData?.setName || 'TFT',
        patch: gameData?.patch || 'mới nhất',
      },
    });
    persistRotatedKeyIndex(summary, secrets, auth.isCustomOverride, body.webStateless);

    return sendJson(res, 200, summary);
  }

  if (pathname === '/api/trait-solver' && method === 'POST') {
    const body = await readBody(req);
    const gameData = storage.getGameData();
    if (!gameData || !gameData.synced) {
      return sendJson(res, 400, { error: 'Chưa có dữ liệu game. Vui lòng cập nhật phiên bản mới trước.' });
    }
    const result = traitSolver.solve(gameData, body);
    return sendJson(res, 200, result);
  }

  sendJson(res, 404, { error: 'Không tìm thấy đường dẫn yêu cầu.' });
}

const server = http.createServer(async (req, res) => {
  try {
    const parsedUrl = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (parsedUrl.pathname.startsWith('/api/')) {
      await handleApi(req, res, parsedUrl);
    } else {
      serveStatic(parsedUrl.pathname, res);
    }
  } catch (err) {
    console.error('Server error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: err?.message || 'Đã xảy ra lỗi xử lý.' });
    }
  }
});

storage.ensureDirs();
const SERVER_ERR_LOG = path.join(storage.DATA_DIR, 'server_errors.log');
function logServerFatal(kind, err) {
  try {
    const line = `[${new Date().toISOString()}] ${kind}: ${err?.stack || err}\n`;
    fs.appendFileSync(SERVER_ERR_LOG, line, 'utf8');
  } catch {}
}
process.on('uncaughtException', (err) => {
  logServerFatal('UNCAUGHT_EXCEPTION', err);
});
process.on('unhandledRejection', (reason) => {
  logServerFatal('UNHANDLED_REJECTION', reason);
});
server.listen(PORT, HOST, () => {
  const lan = getLanInfo();
  console.log(`TFT RACE running at http://127.0.0.1:${PORT}${lan.lanUrl ? ` | LAN: ${lan.lanUrl}` : ''}`);
  setTimeout(() => runAutoUpdateCheck({ force: false }).catch(() => {}), 1500).unref();
  setInterval(() => runAutoUpdateCheck({ force: false }).catch(() => {}), 4 * 3600 * 1000).unref();
});
